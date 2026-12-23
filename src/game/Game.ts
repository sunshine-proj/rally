/**
 * Game — owns the renderer, the active World and the race state machine.
 *
 *   loading → menu (showroom orbit) → countdown → racing ⇄ paused → finished → menu
 *
 * Physics runs at a fixed 120 Hz; rendering runs at display rate.
 * The UI is decoupled through the GameUI interface (see src/ui/UI.ts).
 */
import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { CoDriver } from '../audio/CoDriver';
import { clamp, damp, wrapAngle } from '../core/math';
import { GHOST_HZ, loadBest, loadGhost, saveBest, saveGhost, type Settings } from '../core/storage';
import { Input } from '../input/Input';
import { CarModel } from './car/CarModel';
import { CarPhysics, type CarInput } from './car/CarPhysics';
import { ChaseCamera } from './ChaseCamera';
import { getMap } from './maps';
import type { MapDef } from './maps/types';
import { PostFX } from './PostFX';
import { RaceManager, type RaceEvent } from './RaceManager';
import type { Pacenote } from './track/Pacenotes';
import { nextNote } from './track/Pacenotes';
import type { NearestResult, TrackPath } from './track/TrackPath';
import { QUALITY, World } from './World';

export type GameState = 'loading' | 'menu' | 'countdown' | 'racing' | 'paused' | 'finished';

export interface HudData {
  speed: number;
  units: string;
  gear: number;
  rpm01: number;
  lap: number;
  laps: number;
  lapTime: number;
  totalTime: number;
  delta: number | null;
  sector: number;
  /** 0..1 progress through the current lap. */
  progress: number;
  note: { note: Pacenote; distance: number } | null;
  offroad: boolean;
  wrongWay: boolean;
  airborne: boolean;
  car: { x: number; z: number; heading: number };
  ghost: { x: number; z: number } | null;
  bestLap: number | null;
}

export interface FinishResult {
  map: MapDef;
  total: number;
  laps: number[];
  bestLap: number;
  newBestLap: boolean;
  newBestStage: boolean;
  bestStage: number | null;
}

export interface GameUI {
  setLoading(on: boolean, label?: string): void;
  setTrack(track: TrackPath, map: MapDef): void;
  hud(data: HudData): void;
  countdown(value: string | null): void;
  toast(text: string, kind?: 'good' | 'bad' | 'info'): void;
  finished(result: FinishResult): void;
  paused(on: boolean): void;
  stateChanged(state: GameState): void;
}

const FIXED_DT = 1 / 120;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
  readonly input = new Input();
  readonly audio = new AudioEngine();
  private codriver = new CoDriver();
  private post!: PostFX;
  private chase: ChaseCamera;
  private world: World | null = null;
  private phys = new CarPhysics();
  private car: CarModel | null = null;
  private ghostCar: CarModel | null = null;
  private near: NearestResult = { index: 0, lateral: 0, along: 0, y: 0 };
  private wheelNear: NearestResult = { index: 0, lateral: 0, along: 0, y: 0 };
  private carY = 0;
  private vy = 0;
  private airborne = false;
  private race: RaceManager | null = null;
  private state: GameState = 'loading';
  private countdownT = 0;
  private lastBeep = 4;
  private acc = 0;
  private time = 0;
  private lastFrame = performance.now();
  private wrongWayT = 0;
  private ghostRec: number[] = [];
  private ghostRecT = 0;
  private ghostPlay: number[] | null = null;
  private lastCalled: Pacenote | null = null;
  private pixelRatio = 1;
  private frameTimes: number[] = [];
  private noInput: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private finishInput: CarInput = { throttle: 0, brake: 0.35, steer: 0, handbrake: false };
  private loadToken = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private ui: GameUI,
    public settings: Settings,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.chase = new ChaseCamera(this.camera);
    this.chase.mode = settings.camera;
    this.applyQuality();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.audio.setVolume(settings.volume);
    this.input.keyboardSensitivity = settings.steerSensitivity;
    this.codriver.enabled = settings.codriverVoice;
    this.renderer.setAnimationLoop(() => this.frame());
  }

  get currentState(): GameState {
    return this.state;
  }

  get currentMap(): MapDef | null {
    return this.world?.map ?? null;
  }

  private setState(s: GameState): void {
    this.state = s;
    this.ui.stateChanged(s);
  }

  // ---------------------------------------------------------------- setup

  private applyQuality(): void {
    const q = QUALITY[this.settings.quality];
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = q.shadowMap > 0;
    this.post?.composer.dispose();
    this.post = new PostFX(this.renderer, this.scene, this.camera, q.msaa);
    this.resize();
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
    const vh = h * this.renderer.getPixelRatio();
    this.world?.spray.setScale(vh);
    this.world?.weather.setScale(vh);
  }

  updateSettings(s: Settings): void {
    const qualityChanged = s.quality !== this.settings.quality;
    this.settings = s;
    this.audio.setVolume(s.volume);
    this.input.keyboardSensitivity = s.steerSensitivity;
    this.codriver.enabled = s.codriverVoice;
    this.chase.mode = s.camera;
    if (this.ghostCar) this.ghostCar.root.visible = s.ghost && !!this.ghostPlay;
    if (qualityChanged) {
      this.applyQuality();
      if (this.world) void this.loadMap(this.world.map.id, true);
    }
  }

  async loadMap(id: string, force = false): Promise<void> {
    const map = getMap(id);
    if (!force && this.world?.map.id === map.id) return;
    const token = ++this.loadToken;
    this.setState('loading');
    this.ui.setLoading(true, `Generating ${map.name}`);
    // Let the loading overlay paint before the heavy synchronous generation.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    if (token !== this.loadToken) return;

    if (this.world) this.world.dispose(this.scene);
    this.car?.dispose();
    this.ghostCar?.dispose();
    if (this.car) this.scene.remove(this.car.root);
    if (this.ghostCar) this.scene.remove(this.ghostCar.root);

    const q = QUALITY[this.settings.quality];
    const world = new World(map, this.renderer, this.scene, q);
    this.world = world;
    this.scene.add(world.group);
    this.renderer.toneMappingExposure = map.atmosphere.exposure;
    this.post.setBloom(q.bloom ? map.atmosphere.bloom : 0);

    this.car = new CarModel(map.carColor, map.accent);
    this.car.root.rotation.order = 'YXZ';
    if (map.atmosphere.night) this.car.enableHeadlight();
    this.scene.add(this.car.root);
    this.ghostCar = new CarModel(map.carColor, map.accent, { ghost: true });
    this.ghostCar.root.rotation.order = 'YXZ';
    this.ghostCar.root.visible = false;
    this.scene.add(this.ghostCar.root);

    this.placeAtStart();
    this.resize();
    this.ui.setTrack(world.track, map);
    // Compile shaders up front so the first frames do not hitch.
    this.renderer.compile(this.scene, this.camera);
    this.ui.setLoading(false);
    this.setState('menu');
  }

  private placeAtStart(): void {
    const w = this.world!;
    const p = w.track.pointAt(w.track.length - 14, 0);
    this.phys.reset(p.x, p.z, p.heading);
    w.track.nearest(p.x, p.z, -1, this.near);
    this.carY = w.groundHeight(p.x, p.z, this.near);
    this.vy = 0;
    this.airborne = false;
    this.chase.snap();
    this.syncCarTransform(0);
  }

  // ---------------------------------------------------------------- race flow

  startRace(): void {
    if (!this.world || this.state === 'loading') return;
    this.audio.unlock();
    this.audio.setMusic(false);
    this.placeAtStart();
    const map = this.world.map;
    this.race = new RaceManager(this.world.track.length, map.laps, loadBest(map.id));
    this.ghostPlay = loadGhost(map.id);
    this.ghostRec = [];
    this.ghostRecT = 0;
    this.lastCalled = null;
    this.wrongWayT = 0;
    if (this.ghostCar) this.ghostCar.root.visible = this.settings.ghost && !!this.ghostPlay;
    this.countdownT = 3.6;
    this.lastBeep = 4;
    this.audio.setEngineOn(true);
    this.setState('countdown');
  }

  pause(on: boolean): void {
    if (on && (this.state === 'racing' || this.state === 'countdown')) {
      this.prevState = this.state;
      this.setState('paused');
      this.audio.setEngineOn(false);
      this.codriver.stop();
      this.ui.paused(true);
    } else if (!on && this.state === 'paused') {
      this.setState(this.prevState);
      this.audio.setEngineOn(true);
      this.ui.paused(false);
      this.lastFrame = performance.now();
    }
  }
  private prevState: GameState = 'racing';

  toMenu(): void {
    this.audio.setEngineOn(false);
    this.codriver.stop();
    this.ui.paused(false);
    this.ui.countdown(null);
    if (this.world) this.placeAtStart();
    if (this.ghostCar) this.ghostCar.root.visible = false;
    this.race = null;
    this.setState('menu');
    if (this.settings.music) this.audio.setMusic(true);
  }

  resetCar(): void {
    if (!this.world) return;
    const t = this.world.track;
    const p = t.pointAt(this.near.along, 0);
    this.phys.reset(p.x, p.z, p.heading);
    t.nearest(p.x, p.z, this.near.index, this.near);
    this.carY = this.world.groundHeight(p.x, p.z, this.near) + 0.5;
    this.vy = 0;
    this.chase.snap();
    this.ui.toast('Car reset', 'info');
  }

  // ---------------------------------------------------------------- loop

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;
    this.adaptResolution(dt);

    if (this.input.take('pause')) {
      if (this.state === 'paused') this.pause(false);
      else this.pause(true);
    }
    if (this.input.take('camera')) {
      const modes = ['chase', 'far', 'hood'] as const;
      this.chase.mode = modes[(modes.indexOf(this.chase.mode) + 1) % modes.length];
      this.settings.camera = this.chase.mode;
    }

    const w = this.world;
    if (!w || !this.car) return;

    const input = this.input.update(dt);
    if (this.state === 'racing' && this.input.take('reset')) this.resetCar();

    if (this.state === 'countdown') {
      this.countdownT -= dt;
      const n = Math.ceil(this.countdownT - 0.6);
      if (n < this.lastBeep && n >= 1 && n <= 3) {
        this.lastBeep = n;
        this.audio.beep(false);
        this.ui.countdown(String(n));
      }
      if (this.countdownT <= 0.6 && this.lastBeep > 0) {
        this.lastBeep = 0;
        this.audio.beep(true);
        this.ui.countdown('GO');
        this.setState('racing');
        setTimeout(() => this.ui.countdown(null), 700);
      }
    }

    if (this.state === 'racing' || this.state === 'finished' || this.state === 'countdown') {
      const ctl = this.state === 'racing' ? input : this.state === 'finished' ? this.finishInput : this.revInput(input);
      this.acc += dt;
      while (this.acc >= FIXED_DT) {
        this.physicsStep(FIXED_DT, ctl);
        this.acc -= FIXED_DT;
      }
      this.syncCarTransform(dt);
      this.updateRace(dt);
      this.updateEffects(dt, ctl);
      const velHeading = Math.atan2(this.phys.vx, this.phys.vz);
      this.chase.update(dt, this.car.root.position, this.phys.heading, velHeading, this.phys.speed, (x, z) => w.field.heightAt(x, z));
    } else if (this.state === 'menu' || this.state === 'loading') {
      this.chase.showroom(dt, this.car.root.position, (x, z) => w.field.heightAt(x, z));
      this.car.animate(dt, 0, 0, 0, 0, 0, 0, 900);
    }

    w.atmosphere.update(this.time, this.car.root.position);
    w.weather.update(dt, this.time, this.camera.position);
    w.spray.update(this.state === 'paused' ? 0 : dt);

    const speed01 = this.state === 'racing' || this.state === 'finished' ? clamp((this.phys.speed - 15) / 40, 0, 1) : 0;
    if (QUALITY[this.settings.quality].post) this.post.render(dt, speed01, this.time);
    else this.renderer.render(this.scene, this.camera);
  }

  /** During the countdown the car is held but the player can rev the engine. */
  private revInput(input: CarInput): CarInput {
    this.noInput.throttle = 0;
    this.revThrottle = input.throttle;
    return this.noInput;
  }
  private revThrottle = 0;

  private physicsStep(dt: number, ctl: CarInput): void {
    const w = this.world!;
    const t = w.track;
    t.nearest(this.phys.x, this.phys.z, this.near.index, this.near);
    const surf = w.surfaceAt(this.near);
    if (this.airborne) {
      surf.grip *= 0.15;
      surf.drag = 0;
    }
    const effective = this.airborne ? { ...ctl, throttle: 0, brake: 0 } : ctl;
    this.phys.step(dt, effective, surf);

    // Static obstacles.
    w.colliders.query(this.phys.x, this.phys.z, 3, (ox, oz, r) => {
      const impact = this.phys.collideCircle(ox, oz, r);
      if (impact > 2) {
        this.audio.impact(impact);
        this.chase.addShake(Math.min(1, impact / 15));
      }
    });

    // Soft world boundary far off the road.
    t.nearest(this.phys.x, this.phys.z, this.near.index, this.near);
    const limit = t.halfWidth + 48;
    if (Math.abs(this.near.lateral) > limit) {
      const i = this.near.index;
      const s = Math.sign(this.near.lateral);
      const rx = -t.tzs[i] * s;
      const rz = t.txs[i] * s;
      const over = Math.abs(this.near.lateral) - limit;
      this.phys.x -= rx * over;
      this.phys.z -= rz * over;
      const vn = this.phys.vx * rx + this.phys.vz * rz;
      if (vn > 0) {
        this.phys.vx -= vn * rx * 1.4;
        this.phys.vz -= vn * rz * 1.4;
      }
    }

    // Vertical: follow the ground, leave it over crests, land with a thump.
    const ground = w.groundHeight(this.phys.x, this.phys.z, this.near);
    if (this.carY <= ground + 0.02) {
      if (this.airborne && this.vy < -4) {
        this.chase.addShake(clamp(-this.vy / 12, 0.2, 1));
        this.audio.impact(-this.vy * 1.2);
      }
      const groundVy = (ground - this.carY) / dt;
      this.vy = this.airborne ? Math.max(0, groundVy * 0.2) : clamp(groundVy, -30, 30);
      this.carY = ground;
      this.airborne = false;
    } else {
      this.vy -= 9.81 * 1.7 * dt;
      this.carY += this.vy * dt;
      if (this.carY < ground) this.carY = ground;
      this.airborne = this.carY > ground + 0.15;
    }
    // Smooth slope following so the car does not jitter on terrain facets.
    if (!this.airborne) this.vy = damp(this.vy, 0, 2, dt);
  }

  private syncCarTransform(dt: number): void {
    const w = this.world!;
    const car = this.car!;
    const h = this.phys.heading;
    const cos = Math.cos(h);
    const sin = Math.sin(h);
    const sample = (lx: number, lz: number) => {
      const x = this.phys.x + lx * cos + lz * sin;
      const z = this.phys.z - lx * sin + lz * cos;
      w.track.nearest(x, z, this.near.index, this.wheelNear);
      return w.groundHeight(x, z, this.wheelNear);
    };
    const fl = sample(0.82, 1.3);
    const fr = sample(-0.82, 1.3);
    const rl = sample(0.82, -1.3);
    const rr = sample(-0.82, -1.3);
    const pitch = -Math.atan2((fl + fr) / 2 - (rl + rr) / 2, 2.6);
    const roll = Math.atan2((fl + rl) / 2 - (fr + rr) / 2, 1.64);
    const k = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
    car.root.position.set(this.phys.x, this.carY, this.phys.z);
    car.root.rotation.y = h;
    car.root.rotation.x += ((this.airborne ? car.root.rotation.x * 0.98 : pitch) - car.root.rotation.x) * k;
    car.root.rotation.z += ((this.airborne ? car.root.rotation.z : roll) - car.root.rotation.z) * k;
  }

  private updateRace(dt: number): void {
    const w = this.world!;
    const race = this.race;
    if (!race) return;
    if (this.state === 'racing' || this.state === 'finished') {
      const events = this.state === 'racing' ? race.update(dt, this.near.along) : [];
      for (const e of events) this.handleRaceEvent(e);
      // Ghost recording / playback.
      if (this.state === 'racing') {
        this.ghostRecT += dt;
        while (this.ghostRecT >= 1 / GHOST_HZ) {
          this.ghostRecT -= 1 / GHOST_HZ;
          this.ghostRec.push(this.phys.x, this.carY, this.phys.z, this.phys.heading);
        }
      }
    }
    if (this.ghostCar && this.ghostPlay && this.ghostCar.root.visible && this.state === 'racing') {
      const f = race.lapTime * GHOST_HZ;
      const i = Math.floor(f);
      const g = this.ghostPlay;
      if ((i + 1) * 4 + 3 < g.length) {
        const t = f - i;
        const a = i * 4;
        const b = a + 4;
        this.ghostCar.root.position.set(g[a] + (g[b] - g[a]) * t, g[a + 1] + (g[b + 1] - g[a + 1]) * t, g[a + 2] + (g[b + 2] - g[a + 2]) * t);
        this.ghostCar.root.rotation.y = g[a + 3] + wrapAngle(g[b + 3] - g[a + 3]) * t;
      }
    }

    // Wrong way detection.
    const i = this.near.index;
    const vAlong = this.phys.vx * w.track.txs[i] + this.phys.vz * w.track.tzs[i];
    this.wrongWayT = vAlong < -3 ? this.wrongWayT + dt : 0;

    // Co-driver.
    const nn = nextNote(w.notes, this.near.along, w.track.length);
    if (this.state === 'racing' && nn && nn.note !== this.lastCalled && nn.distance < 30 + this.phys.speed * 2.6) {
      this.lastCalled = nn.note;
      this.codriver.call(nn.note, nn.distance);
    }

    const unitsK = this.settings.units === 'kmh' ? 3.6 : 2.23694;
    this.ui.hud({
      speed: Math.abs(this.phys.forwardSpeed) * unitsK,
      units: this.settings.units === 'kmh' ? 'KM/H' : 'MPH',
      gear: this.phys.gear,
      rpm01: clamp((this.phys.rpm - 800) / 6900, 0, 1),
      lap: race.lap,
      laps: race.laps,
      lapTime: race.lapTime,
      totalTime: race.totalTime,
      delta: race.liveDelta(this.near.along),
      sector: race.sector,
      progress: race.sector === 1 && this.near.along > w.track.length * 0.9 ? 0 : this.near.along / w.track.length,
      note: nn,
      offroad: !w.surfaceAt(this.near).onRoad,
      wrongWay: this.wrongWayT > 1.2,
      airborne: this.airborne,
      car: { x: this.phys.x, z: this.phys.z, heading: this.phys.heading },
      ghost: this.ghostCar?.root.visible ? { x: this.ghostCar.root.position.x, z: this.ghostCar.root.position.z } : null,
      bestLap: race.best?.lapTime ?? null,
    });
  }

  private handleRaceEvent(e: RaceEvent): void {
    const map = this.world!.map;
    const race = this.race!;
    switch (e.type) {
      case 'sector':
        if (e.delta != null) this.ui.toast(`Split ${e.sector}  ${e.delta >= 0 ? '+' : '−'}${Math.abs(e.delta).toFixed(2)}`, e.delta <= 0 ? 'good' : 'bad');
        break;
      case 'lap':
        if (e.best) {
          saveGhost(map.id, this.ghostRec);
          this.ghostPlay = this.ghostRec.slice();
          if (race.best) saveBest(map.id, race.best);
          this.ui.toast(`Lap ${e.lap} · Personal best!`, 'good');
        } else this.ui.toast(`Lap ${e.lap} complete`, 'info');
        this.ghostRec = [];
        this.ghostRecT = 0;
        this.lastCalled = null;
        if (this.ghostCar) this.ghostCar.root.visible = this.settings.ghost && !!this.ghostPlay;
        break;
      case 'finish':
        if (race.best) saveBest(map.id, race.best);
        this.setState('finished');
        this.codriver.stop();
        if (this.ghostCar) this.ghostCar.root.visible = false;
        this.ui.finished({
          map,
          total: e.total,
          laps: race.lapTimes.slice(),
          bestLap: e.bestLap,
          newBestLap: e.newBestLap,
          newBestStage: e.newBestStage,
          bestStage: race.best?.stageTime ?? null,
        });
        break;
    }
  }

  private updateEffects(dt: number, ctl: CarInput): void {
    const w = this.world!;
    const car = this.car!;
    const p = this.phys;
    const throttle = this.state === 'countdown' ? this.revThrottle : ctl.throttle;
    car.animate(dt, p.forwardSpeed, p.steerAngle, p.accelLong, p.accelLat, ctl.brake, throttle, p.rpm);
    if (car.backfiring && Math.random() < 0.3) this.audio.backfire();
    const surface = w.surfaceAt(this.near);
    const rpm = this.state === 'countdown' ? 900 + throttle * 5200 : p.rpm;
    this.audio.updateCar(rpm, throttle, p.speed, Math.abs(p.slip), w.map.surface.kind, surface.onRoad);

    // Wheel spray: loose surfaces always, tarmac only when sliding (tyre smoke).
    const kind = w.map.surface.kind;
    const loose = kind !== 'tarmac' && kind !== 'asphalt';
    const intensity = this.airborne ? 0 : (loose || !surface.onRoad ? clamp(p.speed / 25, 0, 1) * 0.6 + p.wheelSlip * 0.8 : p.wheelSlip > 0.45 ? p.wheelSlip : 0);
    const emitCount = Math.floor(intensity * 70 * dt * 10);
    if (emitCount > 0) {
      const h = p.heading;
      const cos = Math.cos(h);
      const sin = Math.sin(h);
      for (let k = 0; k < emitCount; k++) {
        const lx = k % 2 ? 0.82 : -0.82;
        const lz = -1.4;
        const x = p.x + lx * cos + lz * sin;
        const z = p.z - lx * sin + lz * cos;
        w.spray.emit(x, this.carY + 0.25, z, -p.vx * 0.15, 1 + Math.random() * 1.5, -p.vz * 0.15, loose ? 1.2 : 0.9, loose ? 1.4 : 1.8);
      }
    }
  }

  /** Lower resolution when frames are consistently slow (mobile thermal throttling). */
  private adaptResolution(dt: number): void {
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    const max = Math.min(window.devicePixelRatio || 1, QUALITY[this.settings.quality].maxPixelRatio);
    let next = this.pixelRatio;
    if (avg > 1 / 40) next = Math.max(0.6, this.pixelRatio - 0.15);
    else if (avg < 1 / 58) next = Math.min(max, this.pixelRatio + 0.1);
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }
}
