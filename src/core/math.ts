/** Small, dependency-free math helpers shared by game logic and rendering. */

export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential smoothing toward a target. */
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

/** Deterministic PRNG (mulberry32). Returns a function producing floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rng = () => number;

export const randRange = (rng: Rng, lo: number, hi: number): number => lo + (hi - lo) * rng();

/** Format seconds as m:ss.mmm (or ss.mmm under a minute when `compact`). */
export function formatTime(seconds: number, compact = false): string {
  if (!Number.isFinite(seconds)) return '--:--.---';
  const neg = seconds < 0;
  const s = Math.abs(seconds);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  const secStr = sec.toFixed(3).padStart(6, '0');
  const body = compact && m === 0 ? sec.toFixed(3) : `${m}:${secStr}`;
  return (neg ? '-' : '') + body;
}

/** Format a split delta, e.g. "+0.412" / "-1.208". */
export function formatDelta(seconds: number): string {
  const sign = seconds >= 0 ? '+' : '-';
  return sign + Math.abs(seconds).toFixed(3);
}
