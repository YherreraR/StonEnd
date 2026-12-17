let ctx: AudioContext | null = null;
let muted = false;
export const setMuted = (m: boolean) => { muted = m; };
export const isMuted = () => muted;

function ac() {
  if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, slide = 0) {
  if (muted) return;
  try {
    const a = ac();
    const o = a.createOscillator(); const g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), a.currentTime + dur);
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start(); o.stop(a.currentTime + dur);
  } catch { /* ignore */ }
}

export const sfx = {
  place: () => { tone(220, 0.12, 'triangle', 0.2, -80); tone(880, 0.05, 'sine', 0.08); },
  select: () => tone(660, 0.08, 'sine', 0.1, 200),
  move: () => { tone(330, 0.15, 'triangle', 0.15, 300); },
  win: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.14), i * 110)); },
  error: () => tone(120, 0.15, 'sawtooth', 0.08, -40),
  ui: () => tone(500, 0.06, 'sine', 0.06),
  connect: () => {
    tone(440, 0.1, 'sine', 0.12, 100);
    setTimeout(() => tone(659, 0.15, 'triangle', 0.12, 120), 100);
    setTimeout(() => tone(880, 0.25, 'sine', 0.15, 0), 220);
  },
  reaction: () => {
    tone(600, 0.07, 'sine', 0.1, 200);
    setTimeout(() => tone(800, 0.09, 'sine', 0.12, -100), 70);
  },
};
