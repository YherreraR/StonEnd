import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from 'react';
import { FX } from '../game/fx';
import { layout, render, hitTest, center, radius, PALETTE } from '../game/render';
import { DEFAULT_VIEW, SIDE_VIEW, TOP_VIEW, clamp, clampZoom, wrapYaw, type OrbitView } from '../game/camera';
import {
  GameState, GameEvent, Pos, inBounds, size, LAYERS, interactables, same, key,
  place, move, select, get,
} from '../game/pylos';
import { sfx } from '../game/sound';
import { copy, type Language } from '../game/i18n';

export interface ActionMeta {
  action: 'place' | 'move';
  pos?: Pos;
  from?: Pos;
  to?: Pos;
}

export interface BoardHandle {
  playEvents: (events: GameEvent[]) => void;
  floatingText: (text: string, color?: string) => void;
  resetView: () => void;
}

interface Props {
  state: GameState;
  language: Language;
  paused: boolean;
  dialogOpen: boolean;
  isOnline?: boolean;
  myTurn?: boolean;
  onBlockedClick?: () => void;
  onChange: (s: GameState, action?: ActionMeta) => void;
  onPause: () => void;
  cursor: Pos | null;
  setCursor: (p: Pos | null) => void;
}

interface TrackedPointer {
  x: number; y: number; startX: number; startY: number; dragged: boolean;
}

const Board = forwardRef<BoardHandle, Props>(function Board(
  {
    state,
    language,
    paused,
    dialogOpen,
    isOnline = false,
    myTurn = true,
    onBlockedClick,
    onChange,
    onPause,
    cursor,
    setCursor,
  }: Props,
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fx = useRef(new FX()).current;
  const stateRef = useRef(state); stateRef.current = state;
  const pausedRef = useRef(paused); pausedRef.current = paused;
  const dialogRef = useRef(dialogOpen); dialogRef.current = dialogOpen;
  const isOnlineRef = useRef(isOnline); isOnlineRef.current = isOnline;
  const myTurnRef = useRef(myTurn); myTurnRef.current = myTurn;
  const cursorRef = useRef(cursor); cursorRef.current = cursor;
  const hover = useRef<Pos | null>(null);
  const sizeRef = useRef({ w: 300, h: 300, dpr: 1 });
  const viewRef = useRef<OrbitView>({ ...DEFAULT_VIEW });
  const targetRef = useRef<OrbitView>({ ...DEFAULT_VIEW });
  const pointers = useRef(new Map<number, TrackedPointer>());
  const pinchDistance = useRef(0);
  const [dragging, setDragging] = useState(false);

  const setView = useCallback((preset: OrbitView) => {
    targetRef.current = { ...preset };
    hover.current = null;
    sfx.ui();
  }, []);

  const rotateBy = useCallback((deltaYaw: number) => {
    targetRef.current.yaw = wrapYaw(targetRef.current.yaw + deltaYaw);
    hover.current = null;
    sfx.ui();
  }, []);

  const zoomBy = useCallback((factor: number) => {
    targetRef.current.zoom = clampZoom(targetRef.current.zoom * factor);
    sfx.ui();
  }, []);

  const applyEvents = useCallback((events: GameEvent[]) => {
    const L = layout(sizeRef.current.w, sizeRef.current.h, viewRef.current);
    for (const e of events) {
      if (e.type === 'place') {
        fx.anim(key(e.pos), 'drop');
        const c = center(L, e.pos);
        const rr = radius(L, e.pos);
        setTimeout(() => {
          fx.burst(c.x, c.y + 6, PALETTE[e.color].glow, 14, 150, 320);
          fx.burst(c.x, c.y, '#fff6dd', 6, 95, 200);
          fx.ring(c.x, c.y, rr * 1.05, PALETTE[e.color].glow, 0.5);
          fx.addShake(3 + e.pos.l * 1.5);
        }, 120);
        sfx.place();
      } else if (e.type === 'move') {
        const from = center(L, e.from);
        const to = center(L, e.to);
        const rr = radius(L, e.to);
        fx.fly(from.x, from.y, to.x, to.y, rr, e.color, 0.44);
        fx.hide(key(e.to), 440);
        setTimeout(() => {
          fx.burst(to.x, to.y + 4, PALETTE.target, 10, 130, 300);
          fx.ring(to.x, to.y, rr, PALETTE.target);
          fx.addShake(4);
          sfx.move();
          fx.text(to.x, to.y - 30, '+' + (15 + (e.to.l - e.from.l) * 10), PALETTE.target);
        }, 440);
      } else if (e.type === 'win') {
        const top = { l: LAYERS - 1, r: 0, c: 0 };
        const apex = center(L, top);
        fx.ring(apex.x, apex.y, radius(L, top) * 1.5, PALETTE.accent, 0.9);
        fx.burst(apex.x, apex.y, PALETTE[e.color].glow, 64, 380, 380);
        fx.burst(apex.x, apex.y, PALETTE.accent, 36, 300, 320);
        fx.addShake(18); fx.flash = 1; sfx.win();
        const colors = [PALETTE.accent, PALETTE[e.color].glow, '#fff', PALETTE.target, '#ff6b9d', '#7ef0c0'];
        fx.confetti(L.w, L.h, colors);
        setTimeout(() => fx.confetti(L.w, L.h, colors), 350);
        setTimeout(() => fx.confetti(L.w, L.h, colors), 750);
      }
    }
  }, [fx]);

  useImperativeHandle(
    ref,
    () => ({
      playEvents: (events: GameEvent[]) => applyEvents(events),
      floatingText: (text: string, color = PALETTE.accent) => {
        const top = center(layout(sizeRef.current.w, sizeRef.current.h, viewRef.current), { l: 2, r: 0, c: 0 });
        fx.text(top.x, top.y - 20, text, color);
      },
      resetView: () => setView(DEFAULT_VIEW),
    }),
    [applyEvents, fx, setView],
  );

  const act = useCallback((p: Pos) => {
    const s = stateRef.current;
    if (s.winner || pausedRef.current) return;
    if (isOnlineRef.current && !myTurnRef.current) {
      sfx.error();
      fx.addShake(2);
      onBlockedClick?.();
      return;
    }
    const legal = interactables(s).some((q) => same(q, p));
    if (!legal) { sfx.error(); fx.addShake(2); return; }
    let result: { state: GameState; events: GameEvent[] } | null = null;
    let actionMeta: ActionMeta | undefined = undefined;
    if (s.selected) {
      if (same(s.selected, p)) { sfx.ui(); onChange(select(s, null)); return; }
      result = move(s, s.selected, p);
      actionMeta = { action: 'move', from: s.selected, to: p };
    } else if (get(s.board, p) === s.turn) {
      const L = layout(sizeRef.current.w, sizeRef.current.h, viewRef.current);
      const c = center(L, p);
      fx.ring(c.x, c.y, radius(L, p) * 0.9, PALETTE.target, 0.35);
      sfx.select(); onChange(select(s, p)); return;
    } else {
      result = place(s, p);
      actionMeta = { action: 'place', pos: p };
    }
    if (result) {
      applyEvents(result.events);
      onChange(result.state, actionMeta);
    }
  }, [applyEvents, isOnline, myTurn, onBlockedClick, onChange, fx]);

  const toPos = useCallback((clientX: number, clientY: number, touch = false) => {
    const cv = canvasRef.current; if (!cv) return null;
    const r = cv.getBoundingClientRect();
    const L = layout(sizeRef.current.w, sizeRef.current.h, viewRef.current);
    return hitTest(L, stateRef.current, clientX - r.left - fx.shakeX, clientY - r.top - fx.shakeY, touch);
  }, [fx]);

  // A short press plays; a drag or a two-finger gesture only moves the camera.
  useEffect(() => {
    const cv = canvasRef.current; if (!cv) return;
    const down = (e: PointerEvent) => {
      if (pausedRef.current || dialogRef.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      cv.focus({ preventScroll: true });
      cv.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, {
        x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, dragged: false,
      });
      if (pointers.current.size > 1) {
        for (const p of pointers.current.values()) p.dragged = true;
        setDragging(true);
        const [a, b] = [...pointers.current.values()];
        pinchDistance.current = Math.hypot(a.x - b.x, a.y - b.y);
      }
      hover.current = null;
    };
    const canPlayNow = () => !pausedRef.current && (!isOnlineRef.current || myTurnRef.current);
    const mv = (e: PointerEvent) => {
      const p = pointers.current.get(e.pointerId);
      if (!p) {
        hover.current = e.pointerType === 'mouse' && canPlayNow() ? toPos(e.clientX, e.clientY) : null;
        return;
      }
      e.preventDefault();
      if (pausedRef.current || dialogRef.current) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.current.size > 1) {
        const [a, b] = [...pointers.current.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDistance.current > 0 && distance > 0) {
          targetRef.current.zoom = clampZoom(targetRef.current.zoom * distance / pinchDistance.current);
        }
        pinchDistance.current = distance;
        return;
      }
      if (!p.dragged && Math.hypot(p.x - p.startX, p.y - p.startY) > (e.pointerType === 'touch' ? 9 : 6)) {
        p.dragged = true;
        setDragging(true);
      }
      if (p.dragged) {
        targetRef.current.yaw = wrapYaw(targetRef.current.yaw + dx * 0.009);
        targetRef.current.pitch = clamp(targetRef.current.pitch - dy * 0.007, 0.27, 1.54);
        hover.current = null;
      } else if (e.pointerType === 'mouse') hover.current = canPlayNow() ? toPos(e.clientX, e.clientY) : null;
    };
    const finish = (e: PointerEvent, cancelled = false) => {
      const p = pointers.current.get(e.pointerId);
      if (!p) return;
      e.preventDefault();
      const tap = !cancelled && !p.dragged && pointers.current.size === 1 &&
        Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 12;
      pointers.current.delete(e.pointerId);
      if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
      if (pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        pinchDistance.current = Math.hypot(a.x - b.x, a.y - b.y);
      } else pinchDistance.current = 0;
      if (pointers.current.size === 0) setDragging(false);
      if (e.pointerType === 'mouse') hover.current = canPlayNow() ? toPos(e.clientX, e.clientY) : null;
      if (tap && !pausedRef.current && !dialogRef.current) {
        if (isOnlineRef.current && !myTurnRef.current) {
          // Only notify if they actually tapped a sphere/spot while waiting.
          const hit = toPos(e.clientX, e.clientY, e.pointerType !== 'mouse');
          if (hit) act(hit);
          return;
        }
        const spot = toPos(e.clientX, e.clientY, e.pointerType !== 'mouse');
        if (spot) { setCursor(spot); act(spot); }
        else if (stateRef.current.selected) onChange(select(stateRef.current, null));
      }
    };
    const wheel = (e: WheelEvent) => {
      if (pausedRef.current || dialogRef.current) return;
      e.preventDefault();
      targetRef.current.zoom = clampZoom(targetRef.current.zoom * Math.exp(-e.deltaY * 0.0012));
      hover.current = null;
    };
    const leave = () => { hover.current = null; };
    const contextMenu = (e: MouseEvent) => e.preventDefault();
    const cancel = (e: PointerEvent) => finish(e, true);
    const up = (e: PointerEvent) => finish(e);
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', mv);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', cancel);
    cv.addEventListener('pointerleave', leave);
    cv.addEventListener('contextmenu', contextMenu);
    cv.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', mv);
      cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', cancel);
      cv.removeEventListener('pointerleave', leave); cv.removeEventListener('contextmenu', contextMenu);
      cv.removeEventListener('wheel', wheel);
      pointers.current.clear();
    };
  }, [act, toPos, setCursor, onChange]);

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogRef.current) return;
      if ((e.target as HTMLElement).closest('button, input, textarea, select, [contenteditable="true"]')) return;
      const s = stateRef.current;
      const k = e.key;
      if (k === 'Escape' || k === 'p' || k === 'P') {
        if (s.selected && !pausedRef.current && k === 'Escape') { onChange(select(s, null)); }
        else onPause();
        e.preventDefault(); return;
      }
      if (pausedRef.current || s.winner) return;
      const waitingRival = isOnlineRef.current && !myTurnRef.current;
      const orbitKey = e.shiftKey || waitingRival;
      if (orbitKey && (k.startsWith('Arrow') || 'wasdWASD'.includes(k))) {
        if (k === 'ArrowLeft' || k === 'a' || k === 'A') targetRef.current.yaw = wrapYaw(targetRef.current.yaw - Math.PI / 8);
        if (k === 'ArrowRight' || k === 'd' || k === 'D') targetRef.current.yaw = wrapYaw(targetRef.current.yaw + Math.PI / 8);
        if (k === 'ArrowUp' || k === 'w' || k === 'W') targetRef.current.pitch = clamp(targetRef.current.pitch + 0.18, 0.27, 1.54);
        if (k === 'ArrowDown' || k === 's' || k === 'S') targetRef.current.pitch = clamp(targetRef.current.pitch - 0.18, 0.27, 1.54);
        hover.current = null;
        e.preventDefault(); return;
      }
      if (orbitKey && (k.toLowerCase() === 'q' || k.toLowerCase() === 'e')) {
        targetRef.current.zoom = clampZoom(targetRef.current.zoom * (k.toLowerCase() === 'e' ? 1.2 : 1 / 1.2));
        e.preventDefault(); return;
      }
      if (k === 'v' || k === 'V') { setView(DEFAULT_VIEW); e.preventDefault(); return; }
      if (k === 't' || k === 'T') { setView(TOP_VIEW); e.preventDefault(); return; }
      if (waitingRival) return;
      const cur = cursorRef.current ?? { l: 0, r: 1, c: 1 };
      const mv = (dr: number, dc: number, dl: number) => {
        let n: Pos = { l: cur.l + dl, r: cur.r + dr, c: cur.c + dc };
        if (dl !== 0) {
          if (n.l < 0 || n.l >= LAYERS) return;
          const m = size(n.l) - 1;
          n = { l: n.l, r: Math.min(m, Math.max(0, n.r)), c: Math.min(m, Math.max(0, n.c)) };
        }
        if (inBounds(n)) { setCursor(n); sfx.ui(); }
        e.preventDefault();
      };
      switch (k) {
        case 'ArrowUp': case 'w': case 'W': mv(-1, 0, 0); break;
        case 'ArrowDown': case 's': case 'S': mv(1, 0, 0); break;
        case 'ArrowLeft': case 'a': case 'A': mv(0, -1, 0); break;
        case 'ArrowRight': case 'd': case 'D': mv(0, 1, 0); break;
        case 'q': case 'Q': case 'PageDown': case '-': mv(0, 0, -1); break;
        case 'e': case 'E': case 'PageUp': case '+': case '=': mv(0, 0, 1); break;
        case 'Tab': {
          e.preventDefault();
          const list = interactables(s);
          if (!list.length) break;
          const idx = list.findIndex((p) => same(p, cur));
          const step = e.shiftKey ? -1 : 1;
          const next = list[(idx + step + list.length) % list.length];
          setCursor(next); sfx.ui();
          break;
        }
        case 'Enter': case ' ': e.preventDefault(); act(cur); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, onChange, onPause, setCursor, setView]);

  // resize + loop
  useEffect(() => {
    const cv = canvasRef.current!; const wrap = wrapRef.current!;
    const ctx = cv.getContext('2d')!;
    const resize = () => {
      const w = wrap.clientWidth, h = wrap.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      sizeRef.current = { w, h, dpr };
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(wrap);
    let raf = 0; let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const v = viewRef.current, target = targetRef.current;
      const ease = 1 - Math.exp(-18 * dt);
      v.yaw = wrapYaw(v.yaw + wrapYaw(target.yaw - v.yaw) * ease);
      v.pitch += (target.pitch - v.pitch) * ease;
      v.zoom += (target.zoom - v.zoom) * ease;
      fx.update(dt);
      const { w, h, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const viewOnly = pausedRef.current || (isOnlineRef.current && !myTurnRef.current);
      render(ctx, layout(w, h, v), stateRef.current, fx, { cursor: cursorRef.current, hover: viewOnly ? null : hover.current, time: t, paused: viewOnly });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [fx]);

  const t = copy[language];
  const exploring = isOnline && !myTurn && !state.winner;
  return (
    <div ref={wrapRef} className="relative h-full w-full touch-none select-none">
      <canvas ref={canvasRef} tabIndex={0} className={`block touch-none focus-visible:outline-2 focus-visible:outline-amber-300 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`} aria-label={t.boardLabel} />
      <div className="pointer-events-none absolute left-3 top-3 max-w-[205px] sm:left-5 sm:top-5 sm:max-w-none">
        <p className={`text-[10px] font-black uppercase tracking-[0.22em] ${exploring ? 'text-emerald-300/90' : 'text-amber-300/85'}`}>{t.view3d}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-amber-100/60">{exploring ? t.exploreHint : t.orbitHint}</p>
      </div>
      <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-xl bg-[#211626]/90 p-1 shadow-lg ring-1 ring-white/15 backdrop-blur-md sm:bottom-5 sm:right-5" role="group" aria-label={t.viewControls}>
        <ViewButton label={t.rotateLeft} onClick={() => rotateBy(-Math.PI / 2)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true">
            <path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
          </svg>
        </ViewButton>
        <ViewButton label={t.rotateRight} onClick={() => rotateBy(Math.PI / 2)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true">
            <path d="m15 14 5-5-5-5" /><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13" />
          </svg>
        </ViewButton>
        <ViewButton label={t.sideView} onClick={() => setView({ ...SIDE_VIEW, yaw: viewRef.current.yaw })}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true">
            <path d="M12 4 3 19h18L12 4Z" /><path d="M6.8 14h10.4" />
          </svg>
        </ViewButton>
        <ViewButton label={t.topView} onClick={() => setView(TOP_VIEW)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true">
            <rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M12 3.5v17M3.5 12h17" />
          </svg>
        </ViewButton>
        <ViewButton label={t.zoomOut} onClick={() => zoomBy(1 / 1.2)}><span className="text-lg leading-none sm:text-xl" aria-hidden="true">-</span></ViewButton>
        <ViewButton label={t.zoomIn} onClick={() => zoomBy(1.2)}><span className="text-lg leading-none sm:text-xl" aria-hidden="true">+</span></ViewButton>
        <ViewButton label={t.resetView} onClick={() => setView(DEFAULT_VIEW)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true">
            <path d="M3.5 11a8.5 8.5 0 1 1 2.5 6" /><path d="M3.5 4.5V11H10" />
          </svg>
        </ViewButton>
      </div>
    </div>
  );
});

export default Board;

function ViewButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label}
      onClick={(e) => { onClick(); e.currentTarget.blur(); }}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-amber-100/80 transition hover:bg-white/15 hover:text-white active:scale-90 focus-visible:outline-2 focus-visible:outline-amber-300 sm:h-10 sm:w-10">
      {children}
    </button>
  );
}
