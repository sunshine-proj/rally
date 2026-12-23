/**
 * RaceManager — lap timing, sector splits and live delta for a time attack.
 *
 * Pure logic, driven by `update(dt, along)` where `along` is the car's
 * distance along the track. A lap only counts when both intermediate
 * sectors were passed in order, which also ignores the standing-start
 * run-up across the line and shortcuts/reversing.
 */

export const PROFILE_STEP = 10; // metres between live-delta reference points

export interface BestRecord {
  lapTime: number;
  /** Lap time at every PROFILE_STEP metres of the best lap. */
  profile: number[];
  /** Sector split times (cumulative within the lap) of the best lap. */
  splits: number[];
  /** Best full stage time. */
  stageTime?: number;
}

export type RaceEvent =
  | { type: 'sector'; sector: number; time: number; delta: number | null }
  | { type: 'lap'; lap: number; time: number; best: boolean; delta: number | null }
  | { type: 'finish'; total: number; bestLap: number; newBestLap: boolean; newBestStage: boolean };

export class RaceManager {
  readonly sectorFractions = [1 / 3, 2 / 3];
  lap = 1;
  lapTime = 0;
  totalTime = 0;
  lapTimes: number[] = [];
  finished = false;
  /** Number of intermediate sectors passed in the current lap. */
  private sectorsPassed = 0;
  private splits: number[] = [];
  private profile: number[] = [];
  private lastAlong = -1;
  private bestLapThisRun = Infinity;
  private newBestLap = false;

  constructor(
    readonly trackLength: number,
    readonly laps: number,
    public best: BestRecord | null = null,
  ) {}

  /** Live delta vs best lap at the current position (null when no reference). */
  liveDelta(along: number): number | null {
    if (!this.best || this.sectorsPassed === 0 && along > this.trackLength * 0.5) return null;
    const p = this.best.profile;
    const f = along / PROFILE_STEP;
    const i = Math.floor(f);
    if (i + 1 >= p.length) return null;
    const ref = p[i] + (p[i + 1] - p[i]) * (f - i);
    return this.lapTime - ref;
  }

  update(dt: number, along: number): RaceEvent[] {
    const events: RaceEvent[] = [];
    if (this.finished) return events;
    this.lapTime += dt;
    this.totalTime += dt;
    const L = this.trackLength;

    if (this.lastAlong >= 0) {
      // Sector checks (forward only, in order).
      if (this.sectorsPassed < this.sectorFractions.length) {
        const target = this.sectorFractions[this.sectorsPassed] * L;
        if (this.lastAlong < target && along >= target && along - this.lastAlong < L * 0.5) {
          this.splits.push(this.lapTime);
          this.sectorsPassed++;
          const ref = this.best?.splits[this.sectorsPassed - 1];
          events.push({ type: 'sector', sector: this.sectorsPassed, time: this.lapTime, delta: ref != null ? this.lapTime - ref : null });
        }
      }
      // Profile recording for live delta.
      if (this.sectorsPassed > 0 || along < L * 0.5) {
        const idx = Math.floor(along / PROFILE_STEP);
        while (this.profile.length <= idx && this.profile.length <= Math.ceil(L / PROFILE_STEP)) this.profile.push(this.lapTime);
      }
      // Finish line crossing (forward wrap).
      const crossedForward = this.lastAlong > L * 0.85 && along < L * 0.15;
      if (crossedForward) {
        if (this.sectorsPassed === this.sectorFractions.length) events.push(...this.completeLap());
        else this.resetLapTracking();
      }
      // Reversing across the line invalidates progress.
      if (this.lastAlong < L * 0.15 && along > L * 0.85) this.sectorsPassed = 0;
    }
    this.lastAlong = along;
    return events;
  }

  private resetLapTracking(): void {
    this.sectorsPassed = 0;
    this.splits = [];
    this.profile = [this.lapTime];
  }

  private completeLap(): RaceEvent[] {
    const events: RaceEvent[] = [];
    const time = this.lapTime;
    this.lapTimes.push(time);
    const prevBest = this.best?.lapTime ?? Infinity;
    const isBest = time < prevBest;
    events.push({ type: 'lap', lap: this.lap, time, best: isBest, delta: Number.isFinite(prevBest) ? time - prevBest : null });
    if (isBest) {
      while (this.profile.length <= Math.ceil(this.trackLength / PROFILE_STEP)) this.profile.push(time);
      this.best = { ...(this.best ?? {}), lapTime: time, profile: this.profile.slice(), splits: this.splits.slice() };
      this.newBestLap = true;
    }
    this.bestLapThisRun = Math.min(this.bestLapThisRun, time);
    this.lap++;
    this.lapTime = 0;
    this.sectorsPassed = 0;
    this.splits = [];
    this.profile = [0];
    if (this.lap > this.laps) {
      this.finished = true;
      this.lap = this.laps;
      const prevStage = this.best?.stageTime ?? Infinity;
      const newBestStage = this.totalTime < prevStage;
      if (this.best && newBestStage) this.best.stageTime = this.totalTime;
      events.push({ type: 'finish', total: this.totalTime, bestLap: this.bestLapThisRun, newBestLap: this.newBestLap, newBestStage });
    }
    return events;
  }

  /** Which sector (1-based) the car is currently in. */
  get sector(): number {
    return this.sectorsPassed + 1;
  }
}
