import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/game/maps';
import { TrackPath } from '../src/game/track/TrackPath';
import { TerrainField } from '../src/game/track/TerrainField';
import { buildPacenotes, nextNote, severityForRadius } from '../src/game/track/Pacenotes';

describe('TrackPath', () => {
  for (const map of MAPS) {
    describe(map.id, () => {
      const track = TrackPath.generate(map.track, map.seed);

      it('is deterministic', () => {
        const again = TrackPath.generate(map.track, map.seed);
        expect(again.n).toBe(track.n);
        expect(again.xs[10]).toBeCloseTo(track.xs[10], 5);
        expect(again.ys[77]).toBeCloseTo(track.ys[77], 5);
      });

      it('does not self-intersect', () => {
        expect(track.minSeparation()).toBeGreaterThanOrEqual(map.track.halfWidth * 2 + 14);
      });

      it('has a sensible length and elevation range', () => {
        expect(track.length).toBeGreaterThan(1200);
        expect(track.length).toBeLessThan(6000);
        const ys = Array.from(track.ys);
        expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(map.track.elevation + 1e-3);
      });

      it('nearest() round-trips pointAt()', () => {
        for (const along of [0, 123.4, track.length * 0.5, track.length - 5]) {
          const p = track.pointAt(along, 2.5);
          const r = track.nearest(p.x, p.z);
          expect(r.lateral).toBeCloseTo(2.5, 0);
          const diff = Math.abs(r.along - along);
          expect(Math.min(diff, track.length - diff)).toBeLessThan(2);
        }
      });

      it('starts on a near-straight section', () => {
        expect(Math.abs(track.curvature[0])).toBeLessThan(1 / 60);
      });
    });
  }
});

describe('TerrainField', () => {
  const map = MAPS[0];
  const track = TrackPath.generate(map.track, map.seed);
  const field = new TerrainField(track, map.terrain, map.seed, 96);

  it('sits just below the road surface on the centre line', () => {
    for (const along of [50, 700, 1300]) {
      const p = track.pointAt(along);
      const h = field.heightAt(p.x, p.z);
      expect(h).toBeLessThan(p.y + 0.5);
      expect(h).toBeGreaterThan(p.y - 4);
    }
  });

  it('reports finite heights everywhere', () => {
    expect(field.heights.every(Number.isFinite)).toBe(true);
  });
});

describe('Pacenotes', () => {
  it('maps radius to the 1-6 severity scale', () => {
    expect(severityForRadius(10)).toBe(0);
    expect(severityForRadius(25)).toBe(1);
    expect(severityForRadius(100)).toBe(4);
    expect(severityForRadius(500)).toBe(-1);
  });

  for (const map of MAPS) {
    it(`generates ordered calls for ${map.id}`, () => {
      const track = TrackPath.generate(map.track, map.seed);
      const notes = buildPacenotes(track);
      expect(notes.length).toBeGreaterThan(3);
      for (let i = 1; i < notes.length; i++) expect(notes[i].at).toBeGreaterThanOrEqual(notes[i - 1].at);
      const nx = nextNote(notes, track.length - 1, track.length);
      expect(nx).not.toBeNull();
      expect(nx!.distance).toBeGreaterThanOrEqual(0);
    });
  }
});
