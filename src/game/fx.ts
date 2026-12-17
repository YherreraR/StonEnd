export interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; color: string; g: number; shape: 'dot' | 'spark';
}
export interface Ring { x: number; y: number; t: number; max: number; color: string; r: number; }
export interface SphereAnim { start: number; dur: number; kind: 'drop' | 'lift' | 'pop'; }
export interface FloatText { x: number; y: number; t: number; text: string; color: string; }
export interface Flight {
  fromX: number; fromY: number; toX: number; toY: number;
  r: number; color: 'W' | 'B'; t: number; max: number;
}

export class FX {
  particles: Particle[] = [];
  rings: Ring[] = [];
  texts: FloatText[] = [];
  anims = new Map<string, SphereAnim>();
  flights: Flight[] = [];
  private hiddenUntil = new Map<string, number>();
  shake = 0;
  shakeX = 0; shakeY = 0;
  flash = 0;

  burst(x: number, y: number, color: string, n = 18, speed = 220, g = 500) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3,
        life: 0, max: 0.5 + Math.random() * 0.5, size: 2 + Math.random() * 4,
        color, g, shape: Math.random() < 0.3 ? 'spark' : 'dot',
      });
    }
  }
  confetti(w: number, h: number, colors: string[]) {
    for (let i = 0; i < 120; i++) {
      this.particles.push({
        x: Math.random() * w, y: -20 - Math.random() * h * 0.5,
        vx: (Math.random() - 0.5) * 120, vy: 80 + Math.random() * 160,
        life: 0, max: 2.5 + Math.random() * 2, size: 4 + Math.random() * 5,
        color: colors[i % colors.length], g: 60, shape: 'spark',
      });
    }
  }
  ring(x: number, y: number, r: number, color: string, max = 0.6) {
    this.rings.push({ x, y, t: 0, max, color, r });
  }
  text(x: number, y: number, text: string, color: string) {
    this.texts.push({ x, y, t: 0, text, color });
  }
  addShake(v: number) { this.shake = Math.min(24, this.shake + v); }
  anim(key: string, kind: SphereAnim['kind'], dur = 320) {
    this.anims.set(key, { start: performance.now(), dur, kind });
  }

  /** Launch a sphere that travels along an arc from one screen point to another. */
  fly(fromX: number, fromY: number, toX: number, toY: number, r: number, color: 'W' | 'B', max = 0.42) {
    this.flights.push({ fromX, fromY, toX, toY, r, color, t: 0, max });
  }
  /** Keep a board position's sphere hidden for `ms` so the flight reads instead of a teleport. */
  hide(key: string, ms: number) { this.hiddenUntil.set(key, performance.now() + ms); }
  isHidden(key: string) {
    const until = this.hiddenUntil.get(key);
    if (until === undefined) return false;
    if (performance.now() > until) { this.hiddenUntil.delete(key); return false; }
    return true;
  }

  update(dt: number) {
    for (const p of this.particles) {
      p.life += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.985;
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.max);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < 1);
    for (const f of this.flights) f.t += dt;
    this.flights = this.flights.filter((f) => f.t < f.max);
    if (this.shake > 0.1) {
      this.shakeX = (Math.random() - 0.5) * this.shake * 2;
      this.shakeY = (Math.random() - 0.5) * this.shake * 2;
      this.shake *= Math.pow(0.02, dt);
    } else { this.shake = 0; this.shakeX = 0; this.shakeY = 0; }
    this.flash = Math.max(0, this.flash - dt * 3);
    const now = performance.now();
    for (const [k, a] of this.anims) if (now - a.start > a.dur) this.anims.delete(k);
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const r of this.rings) {
      const k = r.t / r.max;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r * (0.6 + k * 1.6), 0, Math.PI * 2);
      ctx.strokeStyle = r.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.stroke();
    }
    for (const p of this.particles) {
      const k = 1 - p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.fillStyle = p.color;
      if (p.shape === 'dot') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * k, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 6 + p.x);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      const k = t.t;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `bold ${18 + 8 * (1 - k)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(t.text, t.x, t.y - k * 50);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y - k * 50);
    }
    ctx.globalAlpha = 1;
  }
}

export const easeOutBack = (t: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
