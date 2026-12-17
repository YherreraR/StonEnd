import { allPositions, get, interactables, key, size, type GameState, type Pos } from './pylos';

export interface OrbitView { yaw: number; pitch: number; zoom: number; }
export interface Point3 { x: number; y: number; z: number; }
export interface ScreenPoint { x: number; y: number; scale: number; depth: number; }
export interface Layout {
  w: number; h: number; cx: number; cy: number; focal: number; distance: number;
  sinYaw: number; cosYaw: number; sinPitch: number; cosPitch: number;
}

export const SPHERE_RADIUS = 0.48;
export const BOARD_HALF = 2.22;
export const DEFAULT_VIEW: OrbitView = { yaw: -0.7, pitch: 0.72, zoom: 1 };
export const TOP_VIEW: OrbitView = { yaw: 0, pitch: 1.54, zoom: 0.93 };
export const SIDE_VIEW: OrbitView = { yaw: 0, pitch: 0.34, zoom: 1.04 };
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const wrapYaw = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const clampZoom = (zoom: number) => clamp(zoom, 0.7, 1.65);

const TARGET_Y = 0.95;
const ALL = allPositions();

export function layout(w: number, h: number, view: OrbitView = DEFAULT_VIEW): Layout {
  return {
    w, h, cx: w / 2, cy: h * 0.465,
    focal: Math.min(w * 1.22, h * 1.08) * view.zoom,
    distance: 9.4,
    sinYaw: Math.sin(view.yaw), cosYaw: Math.cos(view.yaw),
    sinPitch: Math.sin(view.pitch), cosPitch: Math.cos(view.pitch),
  };
}

export function world(p: Pos): Point3 {
  const mid = (size(p.l) - 1) / 2;
  return { x: p.c - mid, y: SPHERE_RADIUS + p.l * 0.71, z: p.r - mid };
}

export function project(L: Layout, point: Point3): ScreenPoint {
  const y = point.y - TARGET_Y;
  const horizontal = point.x * L.sinYaw + point.z * L.cosYaw;
  const depth = L.distance - horizontal * L.cosPitch - y * L.sinPitch;
  const scale = L.focal / depth;
  return {
    x: L.cx + (point.x * L.cosYaw - point.z * L.sinYaw) * scale,
    y: L.cy - (y * L.cosPitch - horizontal * L.sinPitch) * scale,
    scale, depth,
  };
}

export const center = (L: Layout, p: Pos) => project(L, world(p));
export const radius = (L: Layout, p: Pos) => center(L, p).scale * SPHERE_RADIUS;

// Cast through both occupied spheres and legal ghost positions. An occluded target
// cannot be clicked until the player orbits to a side where it is visible.
export function hitTest(L: Layout, state: GameState, x: number, y: number, touch = false): Pos | null {
  if (state.winner) return null;
  const nx = (x - L.cx) / L.focal;
  const ny = (L.cy - y) / L.focal;
  const fx = L.sinYaw * L.cosPitch, fy = L.sinPitch, fz = L.cosYaw * L.cosPitch;
  const dirX = L.cosYaw * nx - L.sinYaw * L.sinPitch * ny - fx;
  const dirY = L.cosPitch * ny - fy;
  const dirZ = -L.sinYaw * nx - L.cosYaw * L.sinPitch * ny - fz;
  const length = Math.hypot(dirX, dirY, dirZ);
  const dx = dirX / length, dy = dirY / length, dz = dirZ / length;
  const cameraX = fx * L.distance;
  const cameraY = TARGET_Y + fy * L.distance;
  const cameraZ = fz * L.distance;

  const legal = new Set(interactables(state).map(key));
  let closest = Infinity;
  let picked: Pos | null = null;
  for (const p of ALL) {
    const occupied = get(state.board, p) !== null;
    const isLegal = legal.has(key(p));
    if (!occupied && !isLegal) continue;
    const ball = world(p);
    const ox = ball.x - cameraX, oy = ball.y - cameraY, oz = ball.z - cameraZ;
    const along = ox * dx + oy * dy + oz * dz;
    if (along <= 0) continue;
    const dist2 = ox * ox + oy * oy + oz * oz - along * along;
    const r = occupied ? SPHERE_RADIUS : touch ? SPHERE_RADIUS * 1.16 : SPHERE_RADIUS * 1.06;
    if (dist2 > r * r) continue;
    const surface = along - Math.sqrt(Math.max(0, r * r - dist2));
    if (surface < closest) { closest = surface; picked = isLegal ? p : null; }
  }
  return picked;
}