/**
 * TerrainField — a height grid around the track.
 *
 * Pure logic. The grid is the single source of truth for ground height: the
 * terrain mesh is built from exactly these values and physics samples them
 * bilinearly, so wheels never float above or sink into the visible ground.
 *
 * Height model:
 *   natural = IDW(road heights) + rolling fBm + valley walls rising with distance
 *   height  = lerp(roadY - 0.3, natural, smoothstep(edge, edge + 26, |lateral|))
 * IDW (inverse distance weighting) keeps the surface continuous even where two
 * parts of the loop at different elevations come close to each other.
 */
import { smoothstep } from '../../core/math';
import { Noise2D } from '../../core/noise';
import type { TerrainDef } from '../maps/types';
import type { TrackPath } from './TrackPath';

export class TerrainField {
  readonly size: number;
  readonly segments: number;
  readonly minX: number;
  readonly minZ: number;
  readonly cell: number;
  readonly heights: Float32Array;
  /** Absolute distance from each vertex to the road centre line. */
  readonly roadDistance: Float32Array;
  readonly maxHeight: number;

  constructor(track: TrackPath, def: TerrainDef, seed: number, segments = 256, margin = 420) {
    const b = track.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    this.size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + margin * 2;
    this.segments = segments;
    this.cell = this.size / segments;
    this.minX = cx - this.size / 2;
    this.minZ = cz - this.size / 2;
    const vn = segments + 1;
    this.heights = new Float32Array(vn * vn);
    this.roadDistance = new Float32Array(vn * vn);

    const noise = new Noise2D(seed * 31 + 7);
    const stride = 3;
    const cxs: number[] = [];
    const czs: number[] = [];
    const cys: number[] = [];
    for (let i = 0; i < track.n; i += stride) {
      cxs.push(track.xs[i]);
      czs.push(track.zs[i]);
      cys.push(track.ys[i]);
    }
    const m = cxs.length;
    const edge = track.halfWidth + 1.6;
    let maxH = -Infinity;
    const near = { index: 0, lateral: 0, along: 0, y: 0 };

    for (let zi = 0; zi < vn; zi++) {
      const z = this.minZ + zi * this.cell;
      for (let xi = 0; xi < vn; xi++) {
        const x = this.minX + xi * this.cell;
        let wSum = 0;
        let hSum = 0;
        let bestD = Infinity;
        let bestI = 0;
        for (let k = 0; k < m; k++) {
          const d2 = (x - cxs[k]) ** 2 + (z - czs[k]) ** 2;
          if (d2 < bestD) {
            bestD = d2;
            bestI = k;
          }
          const w = 1 / ((d2 + 400) * (d2 + 400));
          wSum += w;
          hSum += w * cys[k];
        }
        const idw = hSum / wSum;
        let dist = Math.sqrt(bestD);
        let roadY = cys[bestI];
        if (dist < 80) {
          track.nearest(x, z, bestI * stride, near);
          dist = Math.abs(near.lateral);
          roadY = near.y;
        }
        const rolling = def.amplitude * noise.fbm(x * def.frequency, z * def.frequency, 5);
        const ridge = 0.55 + 0.45 * noise.ridged(x * 0.0021 + 3.7, z * 0.0021 - 1.3, 4);
        const valley = def.valley * smoothstep(40, 520, dist) * ridge;
        const natural = idw + rolling * smoothstep(edge, edge + 60, dist) + valley;
        const h = roadY - 0.3 + (natural - (roadY - 0.3)) * smoothstep(edge, edge + 26, dist);
        const idx = zi * vn + xi;
        this.heights[idx] = h;
        this.roadDistance[idx] = dist;
        if (h > maxH) maxH = h;
      }
    }
    this.maxHeight = maxH;
  }

  /** Bilinear height at world (x, z). Outside the grid returns the nearest edge value. */
  heightAt(x: number, z: number): number {
    const vn = this.segments + 1;
    let fx = (x - this.minX) / this.cell;
    let fz = (z - this.minZ) / this.cell;
    fx = Math.min(this.segments - 1e-4, Math.max(0, fx));
    fz = Math.min(this.segments - 1e-4, Math.max(0, fz));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const i = iz * vn + ix;
    const h = this.heights;
    const a = h[i] + (h[i + 1] - h[i]) * tx;
    const c = h[i + vn] + (h[i + vn + 1] - h[i + vn]) * tx;
    return a + (c - a) * tz;
  }

  /** Distance-from-road at (x, z) (bilinear), handy for prop placement. */
  roadDistanceAt(x: number, z: number): number {
    const vn = this.segments + 1;
    const fx = Math.min(this.segments - 1e-4, Math.max(0, (x - this.minX) / this.cell));
    const fz = Math.min(this.segments - 1e-4, Math.max(0, (z - this.minZ) / this.cell));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const i = iz * vn + ix;
    const d = this.roadDistance;
    const a = d[i] + (d[i + 1] - d[i]) * tx;
    const c = d[i + vn] + (d[i + vn + 1] - d[i + vn]) * tx;
    return a + (c - a) * tz;
  }
}
