/**
 * Unified input: keyboard, gamepad and on-screen touch controls are merged
 * into one analog CarInput each frame, plus edge-triggered actions.
 */
import { clamp } from '../core/math';
import type { CarInput } from '../game/car/CarPhysics';

export type Action = 'pause' | 'reset' | 'camera' | 'confirm';

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<Action>();
  private steerSmoothed = 0;
  /** Keyboard/arrow-key steering sensitivity 0.1..1 (max lock and ramp speed). */
  keyboardSensitivity = 0.5;
  /** Written by TouchControls. */
  touch = { steer: 0, throttle: 0, brake: 0, handbrake: false, active: false };
  readonly state: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private padPrev: boolean[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      const a = this.actionFor(e.code);
      if (a) this.pressed.add(a);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  private actionFor(code: string): Action | null {
    switch (code) {
      case 'Escape':
      case 'KeyP':
        return 'pause';
      case 'KeyR':
        return 'reset';
      case 'KeyC':
        return 'camera';
      case 'Enter':
        return 'confirm';
      default:
        return null;
    }
  }

  /** Consume an edge-triggered action. */
  take(a: Action): boolean {
    const had = this.pressed.has(a);
    this.pressed.delete(a);
    return had;
  }

  /** Trigger an action from UI (e.g. touch pause button). */
  push(a: Action): void {
    this.pressed.add(a);
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  update(dt: number): CarInput {
    let throttle = this.down('KeyW', 'ArrowUp') ? 1 : 0;
    let brake = this.down('KeyS', 'ArrowDown') ? 1 : 0;
    const kSteer = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    let handbrake = this.down('Space');
    // Keyboard steering ramps linearly toward a sensitivity-scaled lock so taps make small
    // corrections; return to centre is always quick.
    const s = clamp(this.keyboardSensitivity, 0.1, 1);
    const target = kSteer * (0.3 + 0.7 * s);
    const returning = kSteer === 0 || Math.sign(kSteer) !== Math.sign(this.steerSmoothed);
    const rate = returning ? 6 : 0.8 + 4.2 * s; // full-lock units per second
    const diff = target - this.steerSmoothed;
    this.steerSmoothed += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
    let steer = this.steerSmoothed;

    // Gamepad (standard mapping).
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      const ax = pad.axes[0] ?? 0;
      if (Math.abs(ax) > 0.12) steer = clamp(Math.sign(ax) * ((Math.abs(ax) - 0.12) / 0.88) ** 1.4, -1, 1);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      throttle = Math.max(throttle, rt);
      brake = Math.max(brake, lt);
      handbrake ||= !!(pad.buttons[0]?.pressed || pad.buttons[1]?.pressed);
      const edge = (i: number, a: Action) => {
        const p = !!pad.buttons[i]?.pressed;
        if (p && !this.padPrev[i]) this.pressed.add(a);
        this.padPrev[i] = p;
      };
      edge(9, 'pause');
      edge(3, 'reset');
      edge(2, 'camera');
      break;
    }

    if (this.touch.active) {
      steer = Math.abs(this.touch.steer) > Math.abs(steer) ? this.touch.steer : steer;
      throttle = Math.max(throttle, this.touch.throttle);
      brake = Math.max(brake, this.touch.brake);
      handbrake ||= this.touch.handbrake;
    }

    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = clamp(steer, -1, 1);
    this.state.handbrake = handbrake;
    return this.state;
  }
}
