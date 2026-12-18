import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OnlineManager,
  copyText,
  makeRoomCode,
  normalizeRoomCode,
  rematchRoles,
  type ActionPayload,
  type ConnectionStatus,
} from './online';
import { move, newGame, place, type Color, type GameEvent, type GameState } from './pylos';
import { sfx } from './sound';
import { copy as i18nCopy, type Language } from './i18n';

export type NoticeKind = 'info' | 'warn' | 'good' | 'chat';
export interface Notice {
  kind: NoticeKind;
  text: string;
  emoji?: string;
}

interface Args {
  language: Language;
  stateRef: React.MutableRefObject<GameState>;
  setState: React.Dispatch<React.SetStateAction<GameState>>;
  playEvents: (events: GameEvent[]) => void;
  onMatchBegin: (names: Record<Color, string>) => void;
  onRematchStart: () => void;
  myName: string;
}

export function useOnline({ language, stateRef, setState, playEvents, onMatchBegin, onRematchStart, myName }: Args) {
  const mgrRef = useRef<OnlineManager | null>(null);
  const roleRef = useRef<'offline' | 'host' | 'guest'>('offline');
  const [role, setRoleState] = useState<'offline' | 'host' | 'guest'>('offline');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<ConnectionStatus>('offline');
  const [relays, setRelays] = useState(0);
  const [latency, setLatency] = useState(0);
  const [peerName, setPeerName] = useState('');
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [rematchFrom, setRematchFrom] = useState<string | null>(null);
  const [waitingRematch, setWaitingRematch] = useState(false);
  const noticeTimer = useRef(0);
  // Tells a first/rematch start packet apart from a duplicate still in flight.
  const hasStartedRef = useRef(false);

  const setRole = useCallback((next: 'offline' | 'host' | 'guest') => {
    roleRef.current = next;
    setRoleState(next);
  }, []);

  const flash = useCallback((text: string, kind: NoticeKind = 'info', emoji?: string) => {
    setNotice({ kind, text, emoji });
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), kind === 'chat' ? 3400 : 2800);
  }, []);

  const myColor: Color = role === 'guest' ? 'B' : 'W';

  /** Mirror the rival's move locally; fall back to a full resync on any mismatch. */
  /** The seat this phone is playing, once the room has a role. */
  const sideOf = useCallback((): Color => (roleRef.current === 'guest' ? 'B' : 'W'), []);

  /**
   * Host only: build a brand-new board, reset both UIs and push it to the guest.
   * broadcastStart repeats the snapshot until the guest acknowledges with "ready",
   * so a dropped packet can never leave one phone on the finished board.
   */
  const startFreshBoard = useCallback(() => {
    const mgr = mgrRef.current;
    const fresh = newGame();
    stateRef.current = fresh;
    setState(fresh);
    setRematchFrom(null);
    setWaitingRematch(false);
    setLobbyOpen(false);
    onRematchStart();
    if (mgr) {
      mgr.updateState(fresh);
      if (roleRef.current === 'host') mgr.broadcastStart(fresh);
    }
    sfx.connect();
  }, [onRematchStart, setLobbyOpen, setState, stateRef]);

  const applyRemote = useCallback(
    (p: ActionPayload) => {
      const mgr = mgrRef.current;
      const cur = stateRef.current;
      if (cur.winner) return;
      if (!mgr || p.color !== cur.turn) {
        mgr?.requestSync();
        return;
      }
      let res: { state: GameState; events: GameEvent[] } | null = null;
      if (p.action === 'place' && p.pos) res = place(cur, p.pos);
      else if (p.action === 'move' && p.from && p.to) res = move(cur, p.from, p.to);
      if (!res || res.events.length === 0 || (p.moveCount > 0 && res.state.moveCount !== p.moveCount)) {
        mgr.requestSync();
        return;
      }
      stateRef.current = res.state;
      setState(res.state);
      playEvents(res.events);
      mgr.updateState(res.state);
      navigator.vibrate?.(14);
    },
    [playEvents, setState, stateRef],
  );

  const buildManager = useCallback(
    (name: string) => {
      const mgr = new OnlineManager(name);
      mgr.setListeners({
        status: (s) => {
          setStatus(s);
          if (s === 'connected') {
            sfx.connect();
            navigator.vibrate?.([18, 40, 18]);
          }
        },
        relays: (live) => setRelays(live),
        latency: (ms) => setLatency(ms),
        peerFound: (found) => {
          setPeerName(found);
          flash(i18nCopy[language].connectedWith(found), 'good');
          if (roleRef.current === 'host') {
            // The host owns the board: hand the opening snapshot to the newcomer.
            onMatchBegin({ W: mgr.name, B: found });
            startFreshBoard();
          }
        },
        peerLeft: () => {
          setPeerName('');
          // Do not leave either phone stuck on "waiting for a rematch".
          setWaitingRematch(false);
          setRematchFrom(null);
          flash(i18nCopy[language].disconnected, 'warn');
          sfx.error();
        },
        start: (state, hostName) => {
          const cur = stateRef.current;
          // Never roll a live board back to the opening snapshot. The host repeats the
          // start packet until our "ready" lands, so a copy can arrive one move late.
          if (!cur.winner && cur.moveCount > 0) {
            mgr.updateState(cur);
            return;
          }
          // A duplicate opening snapshot must not restart the match clock.
          const duplicate = hasStartedRef.current && !cur.winner && cur.moveCount === 0 && state.moveCount === 0;
          hasStartedRef.current = true;
          setPeerName(hostName);
          stateRef.current = state;
          setState(state);
          mgr.updateState(state);
          setRematchFrom(null);
          setWaitingRematch(false);
          if (!duplicate) onMatchBegin({ W: hostName, B: mgr.name });
          setLobbyOpen(false);
        },
        action: applyRemote,
        sync: (state) => {
          stateRef.current = state;
          setState(state);
          mgr.updateState(state);
        },
        syncRequest: () => mgr.sendSync(stateRef.current),
        reaction: (payload, from) => {
          sfx.reaction();
          flash(`${from}: ${payload.text}`, 'chat', payload.emoji);
        },
        rematchRequest: (from) => {
          // Only the winner can accept a proposal; ignore anything else.
          const cur = stateRef.current;
          if (!rematchRoles(cur, sideOf()).canAccept) return;
          sfx.reaction();
          navigator.vibrate?.(30);
          setRematchFrom(from);
          flash(i18nCopy[language].rematchRequested(from), 'info');
        },
        rematchAccept: () => {
          // Ignore stale accepts once the new board is already live.
          if (!stateRef.current.winner) return;
          setWaitingRematch(false);
          setRematchFrom(null);
          if (roleRef.current === 'host') {
            // Host accepts, or the host lost and the winning guest just accepted.
            startFreshBoard();
          } else {
            // Guest: the host owns the new snapshot; wait for its start packet.
            flash(i18nCopy[language].rematchStarting, 'good');
          }
        },
        rematchDecline: () => {
          setWaitingRematch(false);
          sfx.error();
          flash(i18nCopy[language].rematchDeclinedByRival, 'warn');
        },
      });
      mgrRef.current = mgr;
      return mgr;
    },
    [applyRemote, flash, language, onMatchBegin, onRematchStart, setState, startFreshBoard, stateRef, sideOf],
  );

  const openHost = useCallback(
    (name: string) => {
      const mgr = buildManager(name || 'Player');
      const fresh = makeRoomCode();
      hasStartedRef.current = false;
      setRole('host');
      setCode(fresh);
      setStatus('connecting');
      setPeerName('');
      setLobbyOpen(true);
      mgr.updateState(stateRef.current);
      mgr.connect(fresh, 'host');
      try {
        window.history.replaceState({}, '', `${window.location.pathname}?sala=${fresh}`);
      } catch {
        /* ignore in restricted frames */
      }
    },
    [buildManager, setRole, stateRef],
  );

  const openGuest = useCallback(
    (raw: string, name: string) => {
      const clean = normalizeRoomCode(raw);
      if (clean.length < 3) return;
      const mgr = buildManager(name || 'Player');
      hasStartedRef.current = false;
      setRole('guest');
      setCode(clean);
      setStatus('connecting');
      setPeerName('');
      setLobbyOpen(true);
      mgr.connect(clean, 'guest');
    },
    [buildManager, setRole],
  );

  const leave = useCallback(() => {
    mgrRef.current?.disconnect();
    mgrRef.current = null;
    hasStartedRef.current = false;
    setRole('offline');
    setCode('');
    setStatus('offline');
    setLatency(0);
    setRelays(0);
    setPeerName('');
    setLobbyOpen(false);
    setRematchFrom(null);
    setWaitingRematch(false);
    try {
      if (window.location.search) window.history.replaceState({}, '', window.location.pathname);
    } catch {
      /* ignore */
    }
  }, [setRole]);

  const publishAction = useCallback((payload: Omit<ActionPayload, 'color'>) => {
    const mgr = mgrRef.current;
    if (!mgr || roleRef.current === 'offline') return;
    mgr.sendAction({ ...payload, color: roleRef.current === 'guest' ? 'B' : 'W' });
    mgr.updateState(stateRef.current);
  }, [stateRef]);

  const broadcastState = useCallback((state: GameState) => {
    mgrRef.current?.updateState(state);
    if (roleRef.current === 'host') mgrRef.current?.broadcastStart(state);
  }, []);

  const react = useCallback(
    (emoji: string, text: string) => {
      mgrRef.current?.sendReaction(emoji, text);
      sfx.reaction();
      flash(`${i18nCopy[language].youBadge}: ${text}`, 'chat', emoji);
    },
    [flash, language],
  );

  /** Loser only: propose the next game. The winner decides. */
  const askRematch = useCallback(() => {
    const cur = stateRef.current;
    const mgr = mgrRef.current;
    if (!mgr || !rematchRoles(cur, sideOf()).canPropose) return; // winners cannot propose
    mgr.sendRematchRequest();
    setWaitingRematch(true);
    flash(i18nCopy[language].rematchProposed, 'info');
    sfx.ui();
  }, [flash, language, sideOf, stateRef]);

  /** Winner only: accept the rival's proposal and start a clean board. */
  const acceptRematch = useCallback(() => {
    const cur = stateRef.current;
    if (!rematchRoles(cur, sideOf()).canAccept) return;
    setRematchFrom(null);
    setWaitingRematch(false);
    mgrRef.current?.sendRematchAccept();
    if (roleRef.current === 'host') {
      startFreshBoard();
    } else {
      // Guest winner: the host lost, so let the host create and broadcast the board.
      flash(i18nCopy[language].rematchStarting, 'good');
      sfx.connect();
    }
  }, [flash, language, sideOf, startFreshBoard, stateRef]);

  /** Winner only: politely pass on this one. The loser may propose again. */
  const declineRematch = useCallback(() => {
    const cur = stateRef.current;
    if (!rematchRoles(cur, sideOf()).canAccept) return;
    mgrRef.current?.sendRematchDecline();
    setRematchFrom(null);
    flash(i18nCopy[language].rematchDeclined, 'warn');
    sfx.ui();
  }, [flash, language, sideOf, stateRef]);

  /** Rename before the pair links up; both phones pick it up on the next packet. */
  const rename = useCallback((next: string) => {
    mgrRef.current?.setName(next.trim() || 'Player');
  }, []);

  const copy = useCallback(
    async (text: string, label: string) => {
      const ok = await copyText(text);
      flash(ok ? `${label} ✓` : i18nCopy[language].copyManual, ok ? 'good' : 'warn');
    },
    [flash, language],
  );

  const share = useCallback(async () => {
    const mgr = mgrRef.current;
    if (!mgr) return;
    const url = mgr.shareUrl;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'StonEnd', text: i18nCopy[language].joinDetected(mgr.roomCode), url });
        return;
      } catch {
        /* cancelled: fall back to copying */
      }
    }
    copy(url, i18nCopy[language].copyLink);
  }, [copy, language]);

  // Join straight from an invite link: ?sala=CODE
  const autoJoined = useRef(false);
  useEffect(() => {
    if (autoJoined.current) return;
    autoJoined.current = true;
    try {
      const clean = normalizeRoomCode(new URLSearchParams(window.location.search).get('sala') || '');
      if (clean.length >= 3) openGuest(clean, myName || 'Player');
    } catch {
      /* ignore */
    }
  }, [myName, openGuest]);

  // Let the rival know immediately when this tab goes away.
  useEffect(() => {
    const bye = () => mgrRef.current?.disconnect();
    window.addEventListener('pagehide', bye);
    return () => {
      window.removeEventListener('pagehide', bye);
      clearTimeout(noticeTimer.current);
    };
  }, []);

  return {
    role,
    isOnline: role !== 'offline',
    code,
    status,
    relays,
    latency,
    peerName,
    myColor,
    lobbyOpen,
    setLobbyOpen,
    notice,
    flash,
    rematchFrom,
    waitingRematch,
    rename,
    openHost,
    openGuest,
    leave,
    publishAction,
    broadcastState,
    react,
    askRematch,
    acceptRematch,
    declineRematch,
    copy,
    share,
    get shareUrl() {
      return mgrRef.current?.shareUrl ?? '';
    },
    get linkUp() {
      return !!mgrRef.current?.connected;
    },
  };
}
