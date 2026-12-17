import mqtt, { type MqttClient } from 'mqtt';
import type { Color, GameState, Pos } from './pylos';

/**
 * Rematch rule in one place: the player who lost proposes the next game and
 * only the player who won can accept. A finished board has exactly one loser.
 */
export function rematchRoles(state: GameState, myColor: Color) {
  const loser: Color | null = state.winner ? (state.winner === 'W' ? 'B' : 'W') : null;
  const finished = !!state.winner;
  return {
    loser,
    canPropose: finished && state.winner !== myColor,
    canAccept: finished && state.winner === myColor,
  };
}

/* ------------------------------------------------------------------ *
 * Presence layer: every client keeps a websocket open on ALL relays
 * at once and publishes each packet to every live one. The first relay
 * that both phones happen to reach carries the session, so a flaky or
 * geo-blocked public broker can no longer split a pair across rooms.
 * ------------------------------------------------------------------ */
export const RELAYS = [
  { id: 'emqx', url: 'wss://broker.emqx.io:8084/mqtt' },
  { id: 'hivemq', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { id: 'mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' },
];

const TOPIC_PREFIX = 'pylos3d/v2/room-';

export type MessageType =
  | 'announce'
  | 'start'
  | 'ready'
  | 'action'
  | 'sync'
  | 'sync-request'
  | 'reaction'
  | 'rematch-request'
  | 'rematch-accept'
  | 'rematch-decline'
  | 'leave'
  | 'ping'
  | 'pong';

export interface Packet {
  t: MessageType;
  from: string;
  seq: number;
  name?: string;
  role?: 'host' | 'guest';
  ts: number;
  p?: unknown;
}

export interface ActionPayload {
  action: 'place' | 'move';
  color: Color;
  pos?: Pos;
  from?: Pos;
  to?: Pos;
  moveCount: number;
}

export interface StartPayload {
  state: GameState;
}

export interface ReactionPayload {
  emoji: string;
  text: string;
}

export type ConnectionStatus =
  | 'offline'
  | 'connecting'
  | 'waiting'
  | 'connected'
  | 'reconnecting';

export interface OnlineListeners {
  status?: (s: ConnectionStatus) => void;
  relays?: (count: number, total: number) => void;
  latency?: (ms: number) => void;
  peerFound?: (name: string) => void;
  peerLeft?: () => void;
  start?: (state: GameState, hostName: string) => void;
  action?: (payload: ActionPayload) => void;
  sync?: (state: GameState) => void;
  syncRequest?: () => void;
  reaction?: (payload: ReactionPayload, from: string) => void;
  rematchRequest?: (from: string) => void;
  rematchAccept?: () => void;
  rematchDecline?: (from: string) => void;
}

const now = () => Date.now();

export class OnlineManager {
  readonly myId = 'p' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  private clients = new Map<string, MqttClient>();
  private topic = '';
  private seq = 0;
  private seen = new Set<string>();
  private seenOrder: string[] = [];
  private timers: number[] = [];
  private lastHeard = 0;
  private announceUntil = 0;
  private startUntil = 0;
  private lastStartState: GameState | null = null;
  private closing = false;

  roomCode = '';
  role: 'host' | 'guest' = 'host';
  status: ConnectionStatus = 'offline';
  connected = false;
  peerId = '';
  peerName = '';
  latency = 0;
  liveRelays = 0;

  constructor(public name: string, private L: OnlineListeners = {}) {}

  setListeners(listeners: OnlineListeners) {
    this.L = { ...this.L, ...listeners };
  }

  setName(name: string) {
    this.name = name;
  }

  /* ------------------------------ lifecycle ------------------------------ */

  connect(roomCode: string, role: 'host' | 'guest') {
    this.teardown();
    this.closing = false;
    this.roomCode = roomCode.trim().toUpperCase();
    this.role = role;
    this.topic = TOPIC_PREFIX + this.roomCode;
    this.status = 'connecting';
    this.L.status?.(this.status);
    this.lastHeard = now();
    this.announceUntil = now() + 120000; // keep probing for a partner for 2 min

    for (const relay of RELAYS) {
      try {
        const client = mqtt.connect(relay.url, {
          clientId: `${this.myId}-${relay.id}`,
          clean: true,
          connectTimeout: 8000,
          reconnectPeriod: 2500,
          keepalive: 30,
        });
        client.on('connect', () => {
          client.subscribe(this.topic, { qos: 1 });
          this.updateRelays();
        });
        client.on('message', (_topic, payload) => this.receive(payload));
        client.on('close', () => this.updateRelays());
        client.on('offline', () => this.updateRelays());
        client.on('error', () => this.updateRelays());
        this.clients.set(relay.id, client);
      } catch {
        /* ignore a single relay failure, the others keep working */
      }
    }

    this.timers.push(
      window.setInterval(() => this.tick(), 400),
      window.setInterval(() => this.beat(), 4000),
    );
  }

  /**
   * Say goodbye before hanging up. end(false) flushes the in-flight packet, so the
   * rival hears about the exit at once instead of waiting for the silence timeout.
   */
  disconnect() {
    if (this.closing) return;
    this.closing = true;
    this.publish({ t: 'leave' });
    for (const [id, client] of [...this.clients]) {
      this.clients.delete(id);
      try {
        client.end(false);
      } catch {
        /* ignore */
      }
    }
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    this.connected = false;
    this.peerId = '';
    this.peerName = '';
    this.latency = 0;
    this.announceUntil = 0;
    this.startUntil = 0;
    this.liveRelays = 0;
    this.L.latency?.(0);
    this.L.relays?.(0, RELAYS.length);
    this.setStatus('offline');
    window.setTimeout(() => {
      this.closing = false;
    }, 500);
  }

  destroy() {
    this.disconnect();
  }

  private teardown() {
    for (const id of this.timers) {
      clearInterval(id);
      clearTimeout(id);
    }
    this.timers = [];
    for (const client of this.clients.values()) {
      try {
        client.end(true);
      } catch {
        /* ignore */
      }
    }
    this.clients.clear();
    this.liveRelays = 0;
    this.seen.clear();
    this.seenOrder = [];
  }

  private updateRelays() {
    let live = 0;
    for (const client of this.clients.values()) if (client.connected) live++;
    this.liveRelays = live;
    this.L.relays?.(live, RELAYS.length);
    if (live === 0 && this.status !== 'offline') this.setStatus('reconnecting');
    else if (live > 0 && this.status === 'reconnecting' && !this.connected) this.setStatus(this.peerId ? 'connected' : 'waiting');
  }

  private setStatus(s: ConnectionStatus) {
    if (this.status === s) return;
    this.status = s;
    this.L.status?.(s);
  }

  /* ------------------------------ transport ------------------------------ */

  private publish(extra: Omit<Packet, 'from' | 'seq' | 'ts' | 'role' | 'name'>) {
    if (!this.topic) return;
    const packet: Packet = {
      t: extra.t,
      from: this.myId,
      seq: ++this.seq,
      ts: now(),
      name: this.name,
      role: this.role,
      p: extra.p,
    };
    const body = JSON.stringify(packet);
    for (const client of this.clients.values()) {
      if (!client.connected) continue;
      try {
        client.publish(this.topic, body, { qos: 1 });
      } catch {
        /* ignore */
      }
    }
  }

  private receive(payload: Uint8Array) {
    // Browsers have no Buffer; TextDecoder works in phones and in Node alike.
    let msg: Packet;
    try {
      const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
      msg = JSON.parse(text) as Packet;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || !msg.t) return;
    if (msg.from === this.myId) return;

    // The same packet arrives once per shared relay: deduplicate.
    const uid = `${msg.from}:${msg.seq}`;
    if (this.seen.has(uid)) return;
    this.seen.add(uid);
    this.seenOrder.push(uid);
    if (this.seenOrder.length > 400) {
      const cut = this.seenOrder.splice(0, 200);
      for (const k of cut) this.seen.delete(k);
    }

    this.lastHeard = now();
    if (msg.t !== 'leave' && msg.t !== 'announce') this.setNameIfNew(msg.from, msg.name);

    switch (msg.t) {
      case 'announce': {
        const peerRole = msg.role;
        if (peerRole === this.role) break; // ignore rivals playing on the other seat
        const isNew = this.peerId !== msg.from;
        this.peerId = msg.from;
        this.peerName = msg.name || this.peerName || 'Rival';
        this.L.peerFound?.(this.peerName);
        if (this.role === 'host') {
          this.connected = true;
          this.setStatus('connected');
          this.startUntil = now() + 8000; // re-send the snapshot until they say ready
          this.publishStart();
        } else if (isNew) {
          this.publish({ t: 'ready' });
        }
        break;
      }

      case 'start': {
        if (this.role !== 'guest') break;
        this.peerId = msg.from;
        this.peerName = msg.name || this.peerName || 'Rival';
        this.connected = true;
        this.setStatus('connected');
        this.announceUntil = 0;
        const state = (msg.p as StartPayload | undefined)?.state;
        if (state) this.L.start?.(state, this.peerName);
        this.publish({ t: 'ready' });
        break;
      }

      case 'ready':
        if (this.role === 'host') {
          this.startUntil = 0;
          this.announceUntil = 0;
          this.connected = true;
          this.setStatus('connected');
        }
        break;

      case 'action': {
        const p = msg.p as ActionPayload | undefined;
        if (p) this.L.action?.(p);
        break;
      }

      case 'sync': {
        const p = msg.p as StartPayload | undefined;
        if (p?.state) this.L.sync?.(p.state);
        break;
      }

      case 'sync-request':
        this.L.syncRequest?.();
        break;

      case 'reaction': {
        const p = msg.p as ReactionPayload | undefined;
        if (p) this.L.reaction?.(p, msg.name || 'Rival');
        break;
      }

      case 'rematch-request':
        this.L.rematchRequest?.(msg.name || 'Rival');
        break;

      case 'rematch-accept':
        this.L.rematchAccept?.();
        break;

      case 'rematch-decline':
        this.L.rematchDecline?.(msg.name || 'Rival');
        break;

      case 'leave':
        if (this.peerId && this.peerId === msg.from) this.dropPeer();
        break;

      case 'ping':
        this.publish({ t: 'pong', p: { echo: msg.ts } });
        break;

      case 'pong': {
        const echo = (msg.p as { echo?: number } | undefined)?.echo;
        if (typeof echo === 'number') {
          const ms = Math.max(1, Math.round(now() - echo));
          this.latency = this.latency ? Math.round(this.latency * 0.6 + ms * 0.4) : ms;
          this.L.latency?.(this.latency);
        }
        break;
      }
    }
  }

  private setNameIfNew(id: string, name?: string) {
    if (name && (!this.peerName || this.peerId !== id)) {
      this.peerId = id;
      this.peerName = name;
    } else if (!this.peerId) {
      this.peerId = id;
    }
  }

  private dropPeer() {
    this.peerId = '';
    this.peerName = '';
    this.connected = false;
    this.latency = 0;
    this.L.latency?.(0);
    this.announceUntil = now() + 60000; // wait for them to come back
    this.setStatus('waiting');
    this.L.peerLeft?.();
  }

  /* ------------------------------ loops ------------------------------ */

  private tick() {
    const t = now();

    // Keep announcing until a partner answers, then keep the start snapshot warm.
    if (!this.connected && t < this.announceUntil) {
      this.publish({ t: 'announce' });
      this.setStatus(this.peerId ? 'waiting' : 'connecting');
    }
    if (this.role === 'host' && t < this.startUntil) this.publishStart();

    if (this.connected && t - this.lastHeard > 14000) {
      this.connected = false;
      this.setStatus('reconnecting');
      this.announceUntil = t + 60000;
    }
  }

  private beat() {
    if (this.connected) this.publish({ t: 'ping' });
  }

  private publishStart() {
    if (!this.lastStartState) return;
    this.publish({ t: 'start', p: { state: this.lastStartState } satisfies StartPayload });
  }

  /* ------------------------------ public api ------------------------------ */

  /** Host only: broadcast the board a guest must mirror. */
  broadcastStart(state: GameState) {
    this.lastStartState = state;
    this.startUntil = now() + 8000;
    this.publishStart();
  }

  /** Kept in sync so a reconnect resends the live board, not the opening one. */
  updateState(state: GameState) {
    this.lastStartState = state;
  }

  sendAction(payload: ActionPayload) {
    this.publish({ t: 'action', p: payload });
  }

  sendSync(state: GameState) {
    this.lastStartState = state;
    this.publish({ t: 'sync', p: { state } satisfies StartPayload });
  }

  requestSync() {
    this.publish({ t: 'sync-request' });
  }

  sendReaction(emoji: string, text: string) {
    this.publish({ t: 'reaction', p: { emoji, text } satisfies ReactionPayload });
  }

  sendRematchRequest() {
    this.publish({ t: 'rematch-request' });
  }

  sendRematchAccept(state?: GameState) {
    if (state) this.lastStartState = state;
    this.publish({ t: 'rematch-accept' });
  }

  sendRematchDecline() {
    this.publish({ t: 'rematch-decline' });
  }

  get hasLink() {
    return this.liveRelays > 0;
  }

  get shareUrl() {
    // Opened from a local file, the origin is "null" and a link would be dead on the other phone.
    // In that case share the bare code, which still works on any hosted copy of the game.
    if (!window.location.origin || window.location.origin === 'null' || window.location.protocol === 'file:') {
      return this.roomCode;
    }
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?sala=${encodeURIComponent(this.roomCode)}`;
  }
}

/** Clipboard with a manual fallback: public preview origins are often not secure contexts. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand?.('copy');
    document.body.removeChild(ta);
    return !!ok;
  } catch {
    return false;
  }
}

export function makeRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint32Array(5);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 4294967295);
  for (let i = 0; i < 5; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}
