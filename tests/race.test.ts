import { describe, expect, it } from 'vitest';
import { RaceManager, type RaceEvent } from '../src/game/RaceManager';
import { formatDelta, formatTime, wrapAngle } from '../src/core/math';

/** Drive a constant speed around a loop of length L, collecting events. */
function drive(rm: RaceManager, speed: number, seconds: number, startAlong: number) {
  const events: RaceEvent[] = [];
  const dt = 1 / 60;
  let along = startAlong;
  for (let t = 0; t < seconds && !rm.finished; t += dt) {
    along = (along + speed * dt) % rm.trackLength;
    events.push(...rm.update(dt, along));
  }
  return events;
}

describe('RaceManager', () => {
  it('ignores the standing-start crossing and counts full laps', () => {
    const rm = new RaceManager(1000, 2);
    const events = drive(rm, 50, 60, 990);
    const laps = events.filter((e) => e.type === 'lap');
    expect(laps).toHaveLength(2);
    // first lap includes 10 m run-up: (1000 + 10) / 50
    expect(laps[0].type === 'lap' && laps[0].time).toBeCloseTo(20.2, 0);
    expect(events.some((e) => e.type === 'finish')).toBe(true);
    expect(events.filter((e) => e.type === 'sector')).toHaveLength(4);
  });

  it('tracks a best lap and computes live delta', () => {
    const rm = new RaceManager(1000, 3);
    drive(rm, 50, 21, 0.5);
    expect(rm.best?.lapTime).toBeCloseTo(20, 0);
    rm.update(0, 1);
    const d = rm.liveDelta(500);
    expect(d).not.toBeNull();
  });

  it('does not count a lap when reversing over the line', () => {
    const rm = new RaceManager(1000, 2);
    rm.update(0.1, 5);
    rm.update(0.1, 995);
    rm.update(0.1, 5);
    expect(rm.lapTimes).toHaveLength(0);
  });
});

describe('math helpers', () => {
  it('formats times', () => {
    expect(formatTime(83.456)).toBe('1:23.456');
    expect(formatTime(9.5, true)).toBe('9.500');
    expect(formatDelta(-0.25)).toBe('-0.250');
  });
  it('wraps angles', () => {
    expect(wrapAngle(Math.PI * 2.5)).toBeCloseTo(Math.PI * 0.5, 5);
    expect(wrapAngle(-Math.PI * 0.5)).toBeCloseTo(-Math.PI * 0.5, 5);
  });
});
