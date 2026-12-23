/**
 * Pacenotes — the co-driver's calls, derived from track curvature.
 *
 * Uses the conventional 1–6 severity scale (6 = flat-out kink, 1 = very slow)
 * plus "hairpin". Pure logic, unit tested.
 */
import type { TrackPath } from './TrackPath';

export type CornerDir = 'left' | 'right';

export interface Pacenote {
  /** Distance along the track where the corner begins. */
  at: number;
  length: number;
  dir: CornerDir;
  /** 0 = hairpin, 1 (slowest) … 6 (fastest). */
  severity: number;
  long: boolean;
  crest: boolean;
  text: string;
}

/** Map minimum corner radius (m) to rally severity. Returns -1 for "straight". */
export function severityForRadius(radius: number): number {
  if (radius < 16) return 0;
  if (radius < 30) return 1;
  if (radius < 50) return 2;
  if (radius < 80) return 3;
  if (radius < 120) return 4;
  if (radius < 180) return 5;
  if (radius < 260) return 6;
  return -1;
}

export function noteText(n: Pick<Pacenote, 'dir' | 'severity' | 'long' | 'crest'>): string {
  const dir = n.dir === 'left' ? 'Left' : 'Right';
  const sev = n.severity === 0 ? 'Hairpin' : String(n.severity);
  let t = n.severity === 0 ? `${sev} ${dir}` : `${dir} ${sev}`;
  if (n.long) t += ' long';
  if (n.crest) t += ' over crest';
  return t;
}

export function buildPacenotes(track: TrackPath): Pacenote[] {
  const n = track.n;
  const sp = track.spacing;
  // Smooth curvature over ~20 m so small wiggles do not generate calls.
  const w = Math.max(1, Math.round(10 / sp));
  const k = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -w; j <= w; j++) s += track.curvature[(i + j + n) % n];
    k[i] = s / (2 * w + 1);
  }
  // Crest detection: strongly negative second derivative of elevation.
  const cw = Math.max(2, Math.round(16 / sp));
  const crest = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const y0 = track.ys[(i - cw + n) % n];
    const y1 = track.ys[i];
    const y2 = track.ys[(i + cw) % n];
    const d2 = (y0 - 2 * y1 + y2) / (cw * sp) ** 2;
    crest[i] = d2 < -0.0016 ? 1 : 0;
  }

  const threshold = 1 / 260;
  // Start scanning from a straight sample so no corner wraps across index 0 unnoticed.
  let start = 0;
  while (start < n && Math.abs(k[start]) >= threshold) start++;
  if (start >= n) return [];

  const raw: { s: number; e: number; dir: CornerDir; maxK: number; crest: boolean }[] = [];
  let cur: (typeof raw)[number] | null = null;
  for (let c = 0; c < n; c++) {
    const i = (start + c) % n;
    const kv = k[i];
    const dir: CornerDir = kv > 0 ? 'left' : 'right';
    if (Math.abs(kv) >= threshold) {
      if (cur && cur.dir === dir) {
        cur.e = start + c;
        cur.maxK = Math.max(cur.maxK, Math.abs(kv));
        cur.crest ||= crest[i] === 1;
      } else {
        if (cur) raw.push(cur);
        cur = { s: start + c, e: start + c, dir, maxK: Math.abs(kv), crest: crest[i] === 1 };
      }
    } else if (cur) {
      raw.push(cur);
      cur = null;
    }
  }
  if (cur) raw.push(cur);

  // Merge same-direction corners separated by a tiny gap.
  const merged: typeof raw = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && last.dir === r.dir && (r.s - last.e) * sp < 14) {
      last.e = r.e;
      last.maxK = Math.max(last.maxK, r.maxK);
      last.crest ||= r.crest;
    } else merged.push({ ...r });
  }

  const notes: Pacenote[] = [];
  for (const r of merged) {
    const severity = severityForRadius(1 / r.maxK);
    if (severity < 0) continue;
    const length = (r.e - r.s + 1) * sp;
    if (length < 8) continue;
    const at = ((r.s % n) * sp) % track.length;
    const note: Pacenote = { at, length, dir: r.dir, severity, long: length > 90, crest: r.crest, text: '' };
    note.text = noteText(note);
    notes.push(note);
  }
  notes.sort((a, b) => a.at - b.at);
  return notes;
}

/** The next note at or ahead of `along` (wrapping), and the distance to it. */
export function nextNote(notes: Pacenote[], along: number, trackLength: number): { note: Pacenote; distance: number } | null {
  if (notes.length === 0) return null;
  for (const note of notes) {
    if (note.at + note.length * 0.3 >= along) return { note, distance: Math.max(0, note.at - along) };
  }
  const note = notes[0];
  return { note, distance: note.at + trackLength - along };
}
