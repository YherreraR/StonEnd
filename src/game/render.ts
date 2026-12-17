import { FX, easeOutBack, easeOutCubic } from './fx';
import { allPositions, get, interactables, key, moveTargets, same, type Color, type GameState, type Pos } from './pylos';
import { BOARD_HALF, SPHERE_RADIUS, center, project, type Layout, type Point3, type ScreenPoint } from './camera';

export { center, hitTest, layout, radius } from './camera';
export type { Layout, OrbitView } from './camera';

export const PALETTE = {
  W: { glow: '#ffd27a' },
  B: { glow: '#b48cff' },
  accent: '#ffb347',
  target: '#7ef0c0',
};

const ALL = allPositions();
const sprites: Partial<Record<Color, HTMLCanvasElement>> = {};

function sphereSprite(color: Color): HTMLCanvasElement {
  if (sprites[color]) return sprites[color];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(55, 48, 6, 81, 84, 79);
  if (color === 'W') {
    g.addColorStop(0, '#fffdf4'); g.addColorStop(0.3, '#f8edda');
    g.addColorStop(0.67, '#e4ccaa'); g.addColorStop(1, '#986d46');
  } else {
    g.addColorStop(0, '#a184b7'); g.addColorStop(0.34, '#61426f');
    g.addColorStop(0.7, '#3d2b4b'); g.addColorStop(1, '#140c1e');
  }
  ctx.beginPath(); ctx.arc(80, 80, 78, 0, Math.PI * 2);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = color === 'W' ? 'rgba(255,250,231,0.35)' : 'rgba(233,196,255,0.24)';
  ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(53, 46, 15, 7, -0.65, 0, Math.PI * 2);
  ctx.fillStyle = color === 'W' ? 'rgba(255,255,255,0.8)' : 'rgba(255,236,255,0.53)';
  ctx.fill();
  sprites[color] = canvas;
  return canvas;
}

function polygon(ctx: CanvasRenderingContext2D, points: Pick<ScreenPoint, 'x' | 'y'>[]) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
}

function board(ctx: CanvasRenderingContext2D, L: Layout) {
  const h = BOARD_HALF;
  const corners: Point3[] = [
    { x: -h, y: 0, z: -h }, { x: h, y: 0, z: -h },
    { x: h, y: 0, z: h }, { x: -h, y: 0, z: h },
  ];
  const top = corners.map((p) => project(L, p));
  const bottom = corners.map((p) => project(L, { ...p, y: -0.31 }));

  ctx.save();
  polygon(ctx, bottom);
  ctx.fillStyle = '#140d13';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 16;
  ctx.fill(); ctx.restore();

  const faces = [
    { edge: 0, facing: -L.cosYaw, color: '#50321f' },
    { edge: 1, facing: L.sinYaw, color: '#523525' },
    { edge: 2, facing: L.cosYaw, color: '#382319' },
    { edge: 3, facing: -L.sinYaw, color: '#3e271b' },
  ];
  for (const face of faces) {
    if (face.facing <= 0) continue;
    const n = (face.edge + 1) % 4;
    polygon(ctx, [top[face.edge], top[n], bottom[n], bottom[face.edge]]);
    ctx.fillStyle = face.color; ctx.fill();
    ctx.strokeStyle = 'rgba(15,8,9,0.4)'; ctx.lineWidth = 1; ctx.stroke();
  }

  polygon(ctx, top);
  const grain = ctx.createLinearGradient(top[0].x, top[0].y, top[2].x, top[2].y);
  grain.addColorStop(0, '#895c38'); grain.addColorStop(0.48, '#684529'); grain.addColorStop(1, '#51331f');
  ctx.fillStyle = grain; ctx.fill();

  ctx.save(); polygon(ctx, top); ctx.clip();
  ctx.strokeStyle = 'rgba(20,11,12,0.16)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 11; i++) {
    const z = -h + (i + 0.25) * (2 * h / 11);
    const a = project(L, { x: -h, y: 0.006, z });
    const b = project(L, { x: 0, y: 0.006, z: z + 0.035 });
    const c = project(L, { x: h, y: 0.006, z });
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(b.x, b.y, c.x, c.y); ctx.stroke();
  }
  ctx.restore();

  const edge = h - 0.09;
  polygon(ctx, [
    project(L, { x: -edge, y: 0.012, z: -edge }),
    project(L, { x: edge, y: 0.012, z: -edge }),
    project(L, { x: edge, y: 0.012, z: edge }),
    project(L, { x: -edge, y: 0.012, z: edge }),
  ]);
  ctx.strokeStyle = 'rgba(244,190,109,0.38)'; ctx.lineWidth = 1.5; ctx.stroke();
  polygon(ctx, top);
  ctx.strokeStyle = 'rgba(255,205,129,0.34)'; ctx.lineWidth = 2; ctx.stroke();

  // Projected circles read as carved sockets from any azimuth or elevation.
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const x = c - 1.5, z = r - 1.5;
    const ring: ScreenPoint[] = [];
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ring.push(project(L, { x: x + Math.cos(a) * 0.4, y: 0.018, z: z + Math.sin(a) * 0.4 }));
    }
    polygon(ctx, ring);
    ctx.fillStyle = 'rgba(25,14,17,0.64)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,208,145,0.18)'; ctx.lineWidth = 1.6; ctx.stroke();
    const dot = project(L, { x, y: 0.02, z });
    ctx.beginPath(); ctx.arc(dot.x, dot.y, Math.max(1.2, dot.scale * 0.035), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(234,171,99,0.16)'; ctx.fill();
  }
}

function drawSphere(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: Color, alpha = 1, lift = 0) {
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.13, y + r * 0.79, r * 0.84, r * 0.35, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15,9,15,0.4)'; ctx.fill();
  ctx.drawImage(sphereSprite(color), x - r, y - r - lift, r * 2, r * 2);
  ctx.restore();
}

export interface RenderOpts { cursor: Pos | null; hover: Pos | null; time: number; paused: boolean; }

export function render(ctx: CanvasRenderingContext2D, L: Layout, s: GameState, fx: FX, o: RenderOpts) {
  ctx.clearRect(0, 0, L.w, L.h);
  ctx.save(); ctx.translate(fx.shakeX, fx.shakeY);
  board(ctx, L);

  const legal = new Set(interactables(s).map(key));
  const targets = s.selected ? new Set(moveTargets(s.board, s.selected).map(key)) : null;
  const pulse = 0.5 + 0.5 * Math.sin(o.time / 210);
  const items = ALL.map((p) => ({ p, spot: center(L, p), color: get(s.board, p) }))
    .filter(({ p, color }) => color || legal.has(key(p)) || same(o.cursor, p))
    .sort((a, b) => b.spot.depth - a.spot.depth);

  for (const { p, spot, color } of items) {
    const k = key(p);
    const r = spot.scale * SPHERE_RADIUS;
    const selectable = legal.has(k);
    const selected = same(s.selected, p);

    if (color) {
      let scale = 1, lift = 0;
      const anim = fx.anims.get(k);
      if (anim) {
        const t = Math.min(1, (o.time - anim.start) / anim.dur);
        if (anim.kind === 'drop') {
          scale = 0.64 + 0.36 * easeOutBack(t);
          lift = (1 - easeOutCubic(t)) * r * 2.2;
        }
      }
      if (selected) lift += r * 0.22 + Math.sin(o.time / 145) * 2;
      if (!fx.isHidden(k)) drawSphere(ctx, spot.x, spot.y, r * scale, color, 1, lift);

      if (same(s.lastPlaced, p) && !selected) {
        ctx.beginPath(); ctx.arc(spot.x, spot.y, r * 1.04, 0, Math.PI * 2);
        ctx.strokeStyle = PALETTE.accent;
        ctx.globalAlpha = 0.38 + 0.27 * pulse; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (selectable && !selected && !o.paused) {
        ctx.beginPath(); ctx.arc(spot.x, spot.y, r * 1.08, 0, Math.PI * 2);
        ctx.strokeStyle = PALETTE.target; ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 5]); ctx.lineDashOffset = -o.time / 40;
        ctx.globalAlpha = 0.58 + 0.32 * pulse; ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      if (selected) {
        ctx.beginPath(); ctx.arc(spot.x, spot.y - lift, r * 1.17, 0, Math.PI * 2);
        ctx.strokeStyle = PALETTE.target; ctx.lineWidth = 3; ctx.stroke();
      }
    } else if (selectable && !o.paused) {
      const glow = targets?.has(k) ? PALETTE.target : PALETTE[s.turn].glow;
      ctx.beginPath(); ctx.arc(spot.x, spot.y, r * (0.7 + 0.08 * pulse), 0, Math.PI * 2);
      ctx.fillStyle = glow; ctx.globalAlpha = 0.11 + 0.08 * pulse; ctx.fill();
      ctx.strokeStyle = glow; ctx.globalAlpha = 0.58 + 0.3 * pulse;
      ctx.lineWidth = Math.max(1.7, r * 0.08); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(spot.x, spot.y, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = glow; ctx.globalAlpha = 0.65; ctx.fill(); ctx.globalAlpha = 1;

      if (same(o.hover, p)) drawSphere(ctx, spot.x, spot.y, r, s.turn, 0.48, r * 0.1);
    }

    if (same(o.cursor, p) && !o.paused) {
      ctx.save(); ctx.translate(spot.x, spot.y); ctx.rotate(o.time / 1100);
      ctx.strokeStyle = selectable ? '#fff8e8' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2.5;
      const rr = r * 1.23 + pulse * 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(0, 0, rr, i * Math.PI / 2 + 0.27, (i + 1) * Math.PI / 2 - 0.27); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Flying spheres for lifted moves: arc from source to destination.
  for (const f of fx.flights) {
    const k = Math.min(1, f.t / f.max);
    const e = easeOutCubic(k);
    const x = f.fromX + (f.toX - f.fromX) * e;
    const baseY = f.fromY + (f.toY - f.fromY) * e;
    const arc = Math.sin(k * Math.PI) * (70 + Math.abs(f.toY - f.fromY) * 0.25);
    const scale = 1 + Math.sin(k * Math.PI) * 0.14;
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.beginPath(); ctx.arc(x, baseY + 6, f.r * 0.9, 0, Math.PI * 2);
    ctx.fillStyle = '#000'; ctx.fill();
    ctx.restore();
    drawSphere(ctx, x, baseY - arc, f.r * scale, f.color, 1, 0);
  }

  fx.draw(ctx);
  ctx.restore();
  if (fx.flash > 0) {
    ctx.fillStyle = `rgba(255,220,150,${fx.flash * 0.35})`;
    ctx.fillRect(0, 0, L.w, L.h);
  }
}