export type Color = 'W' | 'B';
export type Cell = Color | null;
export interface Pos { l: number; r: number; c: number; }

export type GameEvent =
  | { type: 'place'; pos: Pos; color: Color }
  | { type: 'move'; from: Pos; to: Pos; color: Color }
  | { type: 'win'; color: Color };

export interface GameState {
  board: Cell[][][];
  reserves: Record<Color, number>;
  turn: Color;
  skipped: Color | null;
  selected: Pos | null;
  lastPlaced: Pos | null;
  winner: Color | null;
  scores: Record<Color, number>;
  moveCount: number;
}

export const LAYERS = 4;
export const size = (l: number) => LAYERS - l;
export const other = (c: Color): Color => (c === 'W' ? 'B' : 'W');
export const key = (p: Pos) => `${p.l}-${p.r}-${p.c}`;
export const same = (a: Pos | null, b: Pos | null) =>
  !!a && !!b && a.l === b.l && a.r === b.r && a.c === b.c;

export function newGame(): GameState {
  const board: Cell[][][] = [];
  for (let l = 0; l < LAYERS; l++) {
    const n = size(l);
    board.push(Array.from({ length: n }, () => Array<Cell>(n).fill(null)));
  }
  return {
    board,
    reserves: { W: 15, B: 15 },
    turn: 'W',
    skipped: null,
    selected: null,
    lastPlaced: null,
    winner: null,
    scores: { W: 0, B: 0 },
    moveCount: 0,
  };
}

export const inBounds = (p: Pos) =>
  p.l >= 0 && p.l < LAYERS && p.r >= 0 && p.c >= 0 && p.r < size(p.l) && p.c < size(p.l);

export const get = (b: Cell[][][], p: Pos): Cell => (inBounds(p) ? b[p.l][p.r][p.c] : null);

/** positions on layer l-1 that hold up p */
export function below(p: Pos): Pos[] {
  if (p.l === 0) return [];
  const l = p.l - 1;
  return [
    { l, r: p.r, c: p.c },
    { l, r: p.r + 1, c: p.c },
    { l, r: p.r, c: p.c + 1 },
    { l, r: p.r + 1, c: p.c + 1 },
  ];
}

/** positions on layer l+1 that rest on p */
export function above(p: Pos): Pos[] {
  const l = p.l + 1;
  if (l >= LAYERS) return [];
  const out: Pos[] = [];
  for (const dr of [-1, 0]) for (const dc of [-1, 0]) {
    const q = { l, r: p.r + dr, c: p.c + dc };
    if (inBounds(q)) out.push(q);
  }
  return out;
}

export const isSupported = (b: Cell[][][], p: Pos) =>
  p.l === 0 || below(p).every((q) => get(b, q) !== null);

export const isFree = (b: Cell[][][], p: Pos) =>
  get(b, p) !== null && above(p).every((q) => get(b, q) === null);

export function allPositions(): Pos[] {
  const out: Pos[] = [];
  for (let l = 0; l < LAYERS; l++)
    for (let r = 0; r < size(l); r++) for (let c = 0; c < size(l); c++) out.push({ l, r, c });
  return out;
}
const ALL = allPositions();

export const emptySupported = (b: Cell[][][]) =>
  ALL.filter((p) => get(b, p) === null && isSupported(b, p));

export const freeOwn = (b: Cell[][][], color: Color) =>
  ALL.filter((p) => get(b, p) === color && isFree(b, p));

/** legal destinations when lifting sphere `from` to a higher layer */
export function moveTargets(b: Cell[][][], from: Pos): Pos[] {
  if (!isFree(b, from)) return [];
  return ALL.filter(
    (p) =>
      p.l > from.l &&
      get(b, p) === null &&
      isSupported(b, p) &&
      !below(p).some((q) => same(q, from)),
  );
}

export function movableOwn(b: Cell[][][], color: Color): Pos[] {
  return freeOwn(b, color).filter((p) => moveTargets(b, p).length > 0);
}

export function hasAnyMove(s: GameState, color: Color): boolean {
  if (s.reserves[color] > 0 && emptySupported(s.board).length > 0) return true;
  return movableOwn(s.board, color).length > 0;
}

const clone = (b: Cell[][][]) => b.map((L) => L.map((row) => row.slice()));

function finishTurn(s: GameState, events: GameEvent[]): GameState {
  const top = s.board[LAYERS - 1][0][0];
  if (top) {
    events.push({ type: 'win', color: top });
    return {
      ...s,
      winner: top,
      selected: null,
      skipped: null,
      scores: { ...s.scores, [top]: s.scores[top] + 100 + s.reserves[top] * 20 },
    };
  }
  const next = other(s.turn);
  // Without sphere retrieval, a player can run out of moves before the apex is filled.
  // Skip that turn instead of declaring a winner: only the sphere on top can win.
  return hasAnyMove(s, next)
    ? { ...s, turn: next, selected: null, skipped: null }
    : { ...s, selected: null, skipped: next };
}

export function place(s: GameState, p: Pos): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  if (s.winner || s.reserves[s.turn] <= 0) return { state: s, events };
  if (get(s.board, p) !== null || !isSupported(s.board, p)) return { state: s, events };
  const board = clone(s.board);
  board[p.l][p.r][p.c] = s.turn;
  events.push({ type: 'place', pos: p, color: s.turn });
  const ns: GameState = {
    ...s,
    board,
    reserves: { ...s.reserves, [s.turn]: s.reserves[s.turn] - 1 },
    scores: { ...s.scores, [s.turn]: s.scores[s.turn] + 10 + p.l * 5 },
    lastPlaced: p,
    moveCount: s.moveCount + 1,
  };
  return { state: finishTurn(ns, events), events };
}

export function move(s: GameState, from: Pos, to: Pos): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  if (s.winner || get(s.board, from) !== s.turn) return { state: s, events };
  if (!moveTargets(s.board, from).some((t) => same(t, to))) return { state: s, events };
  const board = clone(s.board);
  board[from.l][from.r][from.c] = null;
  board[to.l][to.r][to.c] = s.turn;
  events.push({ type: 'move', from, to, color: s.turn });
  const ns: GameState = {
    ...s,
    board,
    scores: { ...s.scores, [s.turn]: s.scores[s.turn] + 15 + (to.l - from.l) * 10 },
    lastPlaced: to,
    moveCount: s.moveCount + 1,
  };
  return { state: finishTurn(ns, events), events };
}

export function select(s: GameState, p: Pos | null): GameState {
  if (s.winner) return s;
  if (p && (get(s.board, p) !== s.turn || moveTargets(s.board, p).length === 0)) return s;
  return { ...s, selected: p, skipped: null };
}

/** Everything that can currently be tapped, for hit-testing and keyboard cycling. */
export function interactables(s: GameState): Pos[] {
  if (s.winner) return [];
  if (s.selected) return [s.selected, ...moveTargets(s.board, s.selected)];
  const out: Pos[] = [];
  if (s.reserves[s.turn] > 0) out.push(...emptySupported(s.board));
  out.push(...movableOwn(s.board, s.turn));
  return out;
}
