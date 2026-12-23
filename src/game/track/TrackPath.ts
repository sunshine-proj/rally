/**
 * TrackPath — the procedural centre line of a closed rally loop.
 *
 * Pure logic (no rendering). Generates a smooth, non-self-intersecting loop
 * from a TrackDef + seed and offers fast nearest-point queries used by
 * physics (ground height, on/off road), race timing (progress) and the HUD.
 *
 * Conventions:
 *  - heading h: forward = (sin h, cos h) in the XZ plane.
 *  - right vector of forward (tx, tz) is (-tz, tx).
 *  - positive curvature = left-hand turn.
 */
import { CatmullRomCurve3, Vector3 } from 'three';
import { TAU, mulberry32, wrapAngle } from '../../core/math';
import { Noise2D } from '../../core/noise';
import type { TrackDef } from '../maps/types';

export interface NearestResult {
  /** Index of the sample at or just before the projected point. */
  index: number;
  /** Signed lateral offset from the centre line (+ = right). */
  lateral: number;
  /** Distance along the track from the start line (0..length). */
  along: number;
  /** Interpolated road surface height. */
  y: number;
}

const SAMPLE_SPACING = 2;

export class TrackPath {
  readonly n: number;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly zs: Float32Array;
  readonly txs: Float32Array;
  readonly tzs: Float32Array;
  /** Signed curvature in rad/m (+ = left). */
  readonly curvature: Float32Array;
  readonly length: number;
  readonly spacing: number;
  readonly halfWidth: number;
  /** Axis-aligned bounds of the centre line. */
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };

  private constructor(points: Vector3[], halfWidth: number) {
    const n = points.length;
    this.n = n;
    this.halfWidth = halfWidth;
    this.xs = new Float32Array(n);
    this.ys = new Float32Array(n);
    this.zs = new Float32Array(n);
    this.txs = new Float32Array(n);
    this.tzs = new Float32Array(n);
    this.curvature = new Float32Array(n);
    let len = 0;
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let i = 0; i < n; i++) {
      const p = points[i];
      this.xs[i] = p.x;
      this.ys[i] = p.y;
      this.zs[i] = p.z;
      const q = points[(i + 1) % n];
      len += Math.hypot(q.x - p.x, q.z - p.z);
      b.minX = Math.min(b.minX, p.x);
      b.maxX = Math.max(b.maxX, p.x);
      b.minZ = Math.min(b.minZ, p.z);
      b.maxZ = Math.max(b.maxZ, p.z);
    }
    this.bounds = b;
    this.length = len;
    this.spacing = len / n;
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const c = (i + 1) % n;
      const dx = this.xs[c] - this.xs[a];
      const dz = this.zs[c] - this.zs[a];
      const l = Math.hypot(dx, dz) || 1;
      this.txs[i] = dx / l;
      this.tzs[i] = dz / l;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const c = (i + 1) % n;
      const ha = Math.atan2(this.txs[a], this.tzs[a]);
      const hc = Math.atan2(this.txs[c], this.tzs[c]);
      this.curvature[i] = wrapAngle(hc - ha) / (2 * this.spacing);
    }
  }

  /** Deterministically generate a loop. Retries with derived seeds until it does not self-intersect. */
  static generate(def: TrackDef, seed: number): TrackPath {
    let wobble = def.wobble;
    for (let attempt = 0; attempt < 40; attempt++) {
      const path = TrackPath.build(def, seed + attempt * 7919, wobble);
      if (path.minSeparation() >= def.halfWidth * 2 + 14) return path;
      if (attempt % 5 === 4) wobble *= 0.85;
    }
    // Fallback: a gentle ellipse always works.
    return TrackPath.build({ ...def, wobble: 0.05 }, seed, 0.05);
  }

  private static build(def: TrackDef, seed: number, wobble: number): TrackPath {
    const rng = mulberry32(seed);
    const noise = new Noise2D(seed ^ 0x5bd1e995);
    const ctrl: Vector3[] = [];
    const k = def.controlPoints;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * TAU + (rng() - 0.5) * (TAU / k) * 0.5;
      const r = def.radius * (1 + wobble * (rng() * 2 - 1));
      ctrl.push(new Vector3(Math.cos(a) * r * def.stretch[0], 0, Math.sin(a) * r * def.stretch[1]));
    }
    const curve = new CatmullRomCurve3(ctrl, true, 'centripetal', 0.5);
    const n = Math.max(64, Math.round(curve.getLength() / SAMPLE_SPACING));
    const pts = curve.getSpacedPoints(n).slice(0, n);

    // Periodic elevation: sample noise on a circle so the loop closes seamlessly.
    const raw = new Float32Array(n);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const r = def.hills * 0.35;
      raw[i] = noise.fbm(Math.cos(a) * r + 17.3, Math.sin(a) * r - 4.1, 3);
      lo = Math.min(lo, raw[i]);
      hi = Math.max(hi, raw[i]);
    }
    // Smooth (circular moving average) to keep crests drivable.
    const smooth = TrackPath.circularSmooth(raw, 6, 3);
    const span = hi - lo || 1;
    for (let i = 0; i < n; i++) pts[i].y = ((smooth[i] - lo) / span) * def.elevation;

    // Start line on a flat-ish, straight section: rotate samples so index 0 has the lowest curvature window.
    const tmp = new TrackPath(pts, def.halfWidth);
    let best = 0;
    let bestScore = Infinity;
    const win = Math.round(60 / tmp.spacing);
    for (let i = 0; i < n; i += 2) {
      let s = 0;
      for (let j = -win; j <= win; j++) s += Math.abs(tmp.curvature[(i + j + n) % n]);
      if (s < bestScore) {
        bestScore = s;
        best = i;
      }
    }
    const rotated = pts.slice(best).concat(pts.slice(0, best));
    return new TrackPath(rotated, def.halfWidth);
  }

  private static circularSmooth(src: Float32Array, radius: number, passes: number): Float32Array {
    let a = Float32Array.from(src);
    const n = a.length;
    for (let p = 0; p < passes; p++) {
      const b = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = -radius; j <= radius; j++) s += a[(i + j + n) % n];
        b[i] = s / (radius * 2 + 1);
      }
      a = b;
    }
    return a;
  }

  /** Smallest distance between two samples that are far apart along the track. */
  minSeparation(): number {
    const n = this.n;
    const skip = Math.ceil(80 / this.spacing);
    let min = Infinity;
    for (let i = 0; i < n; i += 2) {
      for (let j = i + skip; j < n; j += 2) {
        if (n - (j - i) < skip) continue;
        const d = (this.xs[i] - this.xs[j]) ** 2 + (this.zs[i] - this.zs[j]) ** 2;
        if (d < min) min = d;
      }
    }
    return Math.sqrt(min);
  }

  heading(i: number): number {
    const k = ((i % this.n) + this.n) % this.n;
    return Math.atan2(this.txs[k], this.tzs[k]);
  }

  /**
   * Nearest point on the centre line. Pass the previous result's index as
   * `hint` for an O(window) local search; omit for a global search.
   */
  nearest(x: number, z: number, hint = -1, out: NearestResult = { index: 0, lateral: 0, along: 0, y: 0 }): NearestResult {
    const n = this.n;
    let bestI = 0;
    let bestD = Infinity;
    if (hint < 0) {
      for (let i = 0; i < n; i += 4) {
        const d = (x - this.xs[i]) ** 2 + (z - this.zs[i]) ** 2;
        if (d < bestD) {
          bestD = d;
          bestI = i;
        }
      }
      hint = bestI;
    }
    const W = 30;
    bestD = Infinity;
    for (let j = -W; j <= W; j++) {
      const i = (hint + j + n) % n;
      const d = (x - this.xs[i]) ** 2 + (z - this.zs[i]) ** 2;
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    // Project onto the segment ahead or behind, whichever contains the point.
    let i0 = bestI;
    let i1 = (bestI + 1) % n;
    let sx = this.xs[i1] - this.xs[i0];
    let sz = this.zs[i1] - this.zs[i0];
    let t = ((x - this.xs[i0]) * sx + (z - this.zs[i0]) * sz) / (sx * sx + sz * sz || 1);
    if (t < 0) {
      i1 = i0;
      i0 = (bestI - 1 + n) % n;
      sx = this.xs[i1] - this.xs[i0];
      sz = this.zs[i1] - this.zs[i0];
      t = ((x - this.xs[i0]) * sx + (z - this.zs[i0]) * sz) / (sx * sx + sz * sz || 1);
    }
    t = Math.min(1, Math.max(0, t));
    const px = this.xs[i0] + sx * t;
    const pz = this.zs[i0] + sz * t;
    const tx = this.txs[i0] + (this.txs[i1] - this.txs[i0]) * t;
    const tz = this.tzs[i0] + (this.tzs[i1] - this.tzs[i0]) * t;
    // right = (-tz, tx)
    out.lateral = (x - px) * -tz + (z - pz) * tx;
    out.index = i0;
    out.along = (i0 + t) * this.spacing;
    out.y = this.ys[i0] + (this.ys[i1] - this.ys[i0]) * t;
    return out;
  }

  /** Position + heading at a distance along the track (wraps). */
  pointAt(along: number, lateral = 0): { x: number; y: number; z: number; heading: number } {
    const n = this.n;
    const f = (((along / this.spacing) % n) + n) % n;
    const i0 = Math.floor(f);
    const i1 = (i0 + 1) % n;
    const t = f - i0;
    const tx = this.txs[i0] + (this.txs[i1] - this.txs[i0]) * t;
    const tz = this.tzs[i0] + (this.tzs[i1] - this.tzs[i0]) * t;
    return {
      x: this.xs[i0] + (this.xs[i1] - this.xs[i0]) * t - tz * lateral,
      y: this.ys[i0] + (this.ys[i1] - this.ys[i0]) * t,
      z: this.zs[i0] + (this.zs[i1] - this.zs[i0]) * t + tx * lateral,
      heading: Math.atan2(tx, tz),
    };
  }
}
