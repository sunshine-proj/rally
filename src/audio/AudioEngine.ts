/**
 * Fully synthesized audio (WebAudio, no samples): engine, surface rumble,
 * tyre skid, impacts, backfires, UI beeps and a generative synthwave menu
 * loop. The AudioContext is created lazily on the first user gesture.
 */
import { clamp } from '../core/math';
import type { SurfaceKind } from '../game/maps/types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineGain!: GainNode;
  private oscA!: OscillatorNode;
  private oscB!: OscillatorNode;
  private oscSub!: OscillatorNode;
  private engineFilter!: BiquadFilterNode;
  private surfGain!: GainNode;
  private surfFilter!: BiquadFilterNode;
  private skidGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private musicGain!: GainNode;
  private musicTimer: number | null = null;
  private volume = 0.7;
  private engineOn = false;

  /** Must be called from a user gesture handler (click/keydown/touch). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // Noise buffer shared by surface/skid/impacts.
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Engine: two detuned saws + square sub through drive + lowpass.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 4;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / curve.length) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'sawtooth';
    this.oscB.detune.value = 14;
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.oscA.connect(shaper);
    this.oscB.connect(shaper);
    this.oscSub.connect(subGain).connect(shaper);
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    for (const o of [this.oscA, this.oscB, this.oscSub]) o.start();

    // Surface rumble (gravel crunch / snow hiss / tarmac roar).
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuf;
    surfSrc.loop = true;
    this.surfFilter = ctx.createBiquadFilter();
    this.surfFilter.type = 'bandpass';
    this.surfFilter.Q.value = 0.8;
    this.surfGain = ctx.createGain();
    this.surfGain.gain.value = 0;
    surfSrc.connect(this.surfFilter).connect(this.surfGain).connect(this.master);
    surfSrc.start();

    // Tyre skid.
    const skidSrc = ctx.createBufferSource();
    skidSrc.buffer = this.noiseBuf;
    skidSrc.loop = true;
    const skidF = ctx.createBiquadFilter();
    skidF.type = 'bandpass';
    skidF.frequency.value = 1700;
    skidF.Q.value = 6;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(skidF).connect(this.skidGain).connect(this.master);
    skidSrc.start();

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);
  }

  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    if (this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  setEngineOn(on: boolean): void {
    this.engineOn = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.1);
      this.surfGain.gain.setTargetAtTime(0, t, 0.1);
      this.skidGain.gain.setTargetAtTime(0, t, 0.1);
    }
  }

  /** Per-frame engine/tyre parameters. */
  updateCar(rpm: number, throttle: number, speed: number, slip: number, surface: SurfaceKind, onRoad: boolean): void {
    if (!this.ctx || !this.engineOn) return;
    const t = this.ctx.currentTime;
    const f = (rpm / 60) * 2; // 4-cylinder: 2 firing pulses per revolution
    this.oscA.frequency.setTargetAtTime(f, t, 0.03);
    this.oscB.frequency.setTargetAtTime(f * 1.002, t, 0.03);
    this.oscSub.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(500 + throttle * 2200 + rpm * 0.25, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.09 + throttle * 0.12, t, 0.05);

    const loose = surface === 'gravel' || surface === 'dirt' || !onRoad;
    const surfFreq = surface === 'snow' ? 3200 : loose ? 900 : 350;
    this.surfFilter.frequency.setTargetAtTime(surfFreq, t, 0.1);
    this.surfGain.gain.setTargetAtTime(clamp(speed / 40, 0, 1) * (loose ? 0.32 : surface === 'snow' ? 0.18 : 0.1), t, 0.08);
    const skid = surface === 'tarmac' || surface === 'asphalt' ? clamp((slip - 0.25) * 1.5, 0, 1) * clamp(speed / 10, 0, 1) : 0;
    this.skidGain.gain.setTargetAtTime(skid * 0.25, t, 0.05);
  }

  private burst(freq: number, q: number, dur: number, gain: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur);
  }

  impact(strength: number): void {
    this.burst(400, 1, 0.35, clamp(strength / 15, 0.1, 1));
  }

  backfire(): void {
    this.burst(900, 3, 0.12, 0.5);
  }

  beep(high = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = high ? 1320 : 660;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.6 : 0.25));
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.7);
  }

  /** Short UI tick for menu navigation. */
  tick(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1800, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.05);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.08);
  }

  /** Generative synthwave loop for menus: pad chords + arpeggio. */
  setMusic(on: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicGain.gain.setTargetAtTime(on ? 0.22 : 0, t, 0.6);
    if (on && this.musicTimer === null) {
      const chords = [
        [57, 60, 64], // Am
        [53, 57, 60], // F
        [48, 52, 55], // C
        [55, 59, 62], // G
      ];
      let step = 0;
      const stepDur = 0.22;
      const playStep = () => {
        const ctx = this.ctx!;
        const now = ctx.currentTime + 0.05;
        const chord = chords[Math.floor(step / 16) % chords.length];
        const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
        if (step % 16 === 0) {
          for (const n of chord) this.note(midi(n - 12), now, stepDur * 16, 'sawtooth', 0.05, 900);
          this.note(midi(chord[0] - 24), now, stepDur * 16, 'triangle', 0.12, 400);
        }
        const arp = chord[[0, 1, 2, 1, 0, 2, 1, 2][step % 8]] + (step % 16 >= 8 ? 12 : 0);
        this.note(midi(arp), now, stepDur * 0.9, 'square', 0.035, 2400);
        step++;
      };
      playStep();
      this.musicTimer = window.setInterval(playStep, stepDur * 1000);
    } else if (!on && this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private note(freq: number, at: number, dur: number, type: OscillatorType, gain: number, cutoff: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + Math.min(0.05, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(f).connect(g).connect(this.musicGain);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}
