/**
 * CarPhysics — arcade rally handling on the XZ plane.
 *
 * Pure logic (no Three.js). A kinematic bicycle model for yaw plus a
 * velocity vector whose lateral component bleeds off according to surface
 * grip. Low grip (snow, gravel, handbrake) lets heading and velocity
 * diverge → controllable drifts. Height/pitch/roll are applied by the
 * caller from the terrain; this class only knows about the ground plane.
 *
 * Heading convention: forward = (sin h, cos h).
 */
import { clamp, damp } from '../../core/math';

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse when stopped)
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export interface SurfaceSample {
  /** Lateral grip multiplier (1 = dry tarmac). */
  grip: number;
  /** Extra linear drag (1/s). */
  drag: number;
  /** Is the car on the road ribbon? */
  onRoad: boolean;
}

export interface CarSpec {
  maxSpeed: number; // m/s
  accel: number; // m/s^2 at low speed
  brake: number; // m/s^2
  reverseSpeed: number;
  wheelBase: number;
  maxSteer: number; // rad
  lateralGrip: number; // 1/s on grip 1
  aeroDrag: number;
  rollingDrag: number;
}

export const DEFAULT_SPEC: CarSpec = {
  maxSpeed: 58,
  accel: 15,
  brake: 30,
  reverseSpeed: 12,
  wheelBase: 2.55,
  maxSteer: 0.62,
  lateralGrip: 9,
  aeroDrag: 0.0011,
  rollingDrag: 0.25,
};

/** Speeds (m/s) at which each gear tops out. */
const GEAR_TOPS = [13, 22, 31, 40, 49, 60];

export class CarPhysics {
  x = 0;
  z = 0;
  heading = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;
  steerAngle = 0;
  /** Signed longitudinal speed (m/s). */
  forwardSpeed = 0;
  /** Lateral (sideways) speed (m/s, + = sliding right). */
  lateralSpeed = 0;
  /** Slip angle (rad) — how sideways the car is. */
  slip = 0;
  /** Longitudinal acceleration (m/s^2) for body pitch. */
  accelLong = 0;
  /** Lateral acceleration (m/s^2) for body roll. */
  accelLat = 0;
  gear = 1;
  rpm = 900;
  /** 0..1 how much the wheels are spinning/sliding — drives particles & audio. */
  wheelSlip = 0;

  constructor(public spec: CarSpec = DEFAULT_SPEC) {}

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  reset(x: number, z: number, heading: number): void {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = this.vz = this.yawRate = this.steerAngle = 0;
    this.forwardSpeed = this.lateralSpeed = this.slip = 0;
    this.accelLat = this.accelLong = 0;
    this.gear = 1;
    this.rpm = 900;
    this.wheelSlip = 0;
  }

  step(dt: number, input: CarInput, surface: SurfaceSample): void {
    const s = this.spec;
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    // right = (-fz, fx)
    let vLong = this.vx * fx + this.vz * fz;
    let vLat = this.vx * -fz + this.vz * fx;
    const prevLong = vLong;
    const prevLat = vLat;
    const absLong = Math.abs(vLong);

    // --- Steering: less lock at speed, smooth actuation.
    const steerLimit = s.maxSteer / (1 + absLong * 0.045);
    this.steerAngle = damp(this.steerAngle, input.steer * steerLimit, 10, dt);

    // --- Longitudinal forces.
    const looseness = 1 - clamp(surface.grip, 0, 1); // 0 on tarmac
    const traction = 0.75 + 0.25 * clamp(surface.grip, 0, 1);
    let a = 0;
    if (input.throttle > 0) {
      if (vLong < -0.5) a += s.brake * input.throttle; // throttle while reversing = brake
      else a += input.throttle * s.accel * traction * Math.max(0, 1 - (vLong / s.maxSpeed) ** 2);
    }
    if (input.brake > 0) {
      if (vLong > 0.5) a -= s.brake * input.brake * (0.7 + 0.3 * traction);
      else a -= input.brake * s.accel * 0.6 * Math.max(0, 1 + vLong / s.reverseSpeed);
    }
    if (input.handbrake) a -= Math.sign(vLong) * Math.min(absLong / dt, 6);
    a -= vLong * Math.abs(vLong) * s.aeroDrag * 4;
    a -= vLong * (s.rollingDrag * 0.1 + surface.drag);
    vLong += a * dt;
    if (input.throttle === 0 && input.brake === 0 && Math.abs(vLong) < 0.3) vLong = 0;

    // --- Yaw: bicycle model target, reached faster with more grip.
    const targetYaw = (vLong * Math.tan(this.steerAngle)) / s.wheelBase;
    let yawGrip = 6 + 8 * surface.grip;
    // Handbrake: rear steps out, so the nose rotates harder into the corner.
    let yawBoost = 1;
    if (input.handbrake && absLong > 3) {
      yawGrip *= 0.6;
      yawBoost = 1.7;
    }
    // Power-oversteer on loose surfaces.
    const powerOver = input.throttle * looseness * clamp(absLong / 20, 0, 1);
    this.yawRate = damp(this.yawRate, targetYaw * yawBoost * (1 + powerOver * 0.35), yawGrip, dt);
    this.heading -= this.yawRate * dt; // steer right (+) => heading decreases (right turn)

    // --- Lateral grip: sideways velocity decays toward zero.
    let latGrip = s.lateralGrip * surface.grip;
    if (input.handbrake) latGrip *= 0.22;
    latGrip *= 1 - powerOver * 0.45;
    vLat *= Math.exp(-latGrip * dt);

    // Rebuild world velocity in the NEW heading frame: this is what makes the
    // car carry momentum sideways when the nose rotates faster than grip allows.
    const nfx = Math.sin(this.heading);
    const nfz = Math.cos(this.heading);
    // Velocity direction lags heading: re-project old world velocity components.
    const wvx = fx * vLong + -fz * vLat;
    const wvz = fz * vLong + fx * vLat;
    vLong = wvx * nfx + wvz * nfz;
    vLat = wvx * -nfz + wvz * nfx;
    this.vx = nfx * vLong + -nfz * vLat;
    this.vz = nfz * vLong + nfx * vLat;

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.forwardSpeed = vLong;
    this.lateralSpeed = vLat;
    this.accelLong = damp(this.accelLong, (vLong - prevLong) / dt, 8, dt);
    this.accelLat = damp(this.accelLat, (vLat - prevLat) / dt + vLong * this.yawRate, 8, dt);
    this.slip = Math.abs(vLong) > 1 ? Math.atan2(vLat, Math.abs(vLong)) : 0;

    // --- Gearbox / rpm (automatic, for audio + HUD).
    const sp = Math.abs(vLong);
    if (vLong < -0.5) this.gear = -1;
    else {
      let g = 1;
      while (g < GEAR_TOPS.length && sp > GEAR_TOPS[g - 1] * 0.97) g++;
      this.gear = g;
    }
    const gi = Math.max(1, this.gear) - 1;
    const lo = gi === 0 ? 0 : GEAR_TOPS[gi - 1] * 0.6;
    const hi = GEAR_TOPS[gi];
    const ratio = clamp((sp - lo) / (hi - lo), 0, 1);
    const spinUp = input.throttle * (looseness * 0.25 + (sp < 4 ? 0.3 : 0));
    const targetRpm = 900 + clamp(ratio + spinUp, 0, 1.05) * 6800;
    this.rpm = damp(this.rpm, targetRpm, 9, dt);
    this.wheelSlip = clamp(Math.abs(this.slip) * 2.2 + spinUp * 1.4 + (input.handbrake && sp > 3 ? 0.6 : 0), 0, 1);
  }

  /** Resolve a circular collision against a static obstacle. Returns impact speed. */
  collideCircle(ox: number, oz: number, radius: number, carRadius = 1.6): number {
    const dx = this.x - ox;
    const dz = this.z - oz;
    const minD = radius + carRadius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minD * minD || d2 === 0) return 0;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    this.x = ox + nx * minD;
    this.z = oz + nz * minD;
    const vn = this.vx * nx + this.vz * nz;
    if (vn >= 0) return 0;
    // Remove normal velocity with a little bounce, scrub tangential speed.
    this.vx -= (1.3 * vn) * nx;
    this.vz -= (1.3 * vn) * nz;
    this.vx *= 0.75;
    this.vz *= 0.75;
    this.yawRate *= 0.5;
    return -vn;
  }
}
