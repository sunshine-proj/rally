/** Chase / far / hood cameras with speed-reactive FOV and terrain-aware shake. */
import * as THREE from 'three';
import { damp } from '../core/math';
import type { CameraMode } from '../core/storage';

const PRESETS: Record<CameraMode, { dist: number; height: number; look: number; fov: number }> = {
  chase: { dist: 6.4, height: 2.3, look: 1.2, fov: 62 },
  far: { dist: 9.5, height: 3.4, look: 1.0, fov: 58 },
  hood: { dist: -0.6, height: 1.35, look: 1.2, fov: 72 },
};

export class ChaseCamera {
  mode: CameraMode = 'chase';
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private yaw = 0;
  private initialized = false;
  private shake = 0;
  private orbit = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  snap(): void {
    this.initialized = false;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** Follow the car. `heading` uses forward = (sin h, cos h). */
  update(dt: number, target: THREE.Vector3, heading: number, velHeading: number, speed: number, groundAt: (x: number, z: number) => number): void {
    const p = PRESETS[this.mode];
    // Blend toward velocity direction when sliding so the camera shows the drift.
    let desiredYaw = speed > 3 ? velHeading * 0.35 + heading * 0.65 : heading;
    if (Math.abs(velHeading - heading) > Math.PI) desiredYaw = heading;
    if (!this.initialized) this.yaw = desiredYaw;
    let dy = desiredYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-(this.mode === 'hood' ? 30 : 5) * dt));

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const speedPull = this.mode === 'hood' ? 0 : Math.min(1.4, speed * 0.025);
    const want = new THREE.Vector3(target.x - fx * (p.dist + speedPull), target.y + p.height, target.z - fz * (p.dist + speedPull));
    // Keep above terrain.
    const g = groundAt(want.x, want.z) + 0.8;
    if (want.y < g) want.y = g;
    const lookAt = new THREE.Vector3(target.x + fx * 6, target.y + p.look, target.z + fz * 6);

    if (!this.initialized) {
      this.pos.copy(want);
      this.look.copy(lookAt);
      this.initialized = true;
    }
    const lam = this.mode === 'hood' ? 40 : 9;
    this.pos.set(damp(this.pos.x, want.x, lam, dt), damp(this.pos.y, want.y, lam * 0.6, dt), damp(this.pos.z, want.z, lam, dt));
    this.look.set(damp(this.look.x, lookAt.x, 14, dt), damp(this.look.y, lookAt.y, 10, dt), damp(this.look.z, lookAt.z, 14, dt));

    this.shake = Math.max(0, this.shake - dt * 2.5);
    const s = this.shake * 0.12 + Math.min(speed / 60, 1) * 0.008;
    const t = performance.now() * 0.001;
    this.camera.position.set(this.pos.x + Math.sin(t * 47) * s, this.pos.y + Math.sin(t * 61) * s, this.pos.z + Math.cos(t * 53) * s);
    this.camera.lookAt(this.look);
    const fov = p.fov + Math.min(speed, 60) * 0.22;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = damp(this.camera.fov, fov, 4, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  /** Slow cinematic orbit used behind the menus. */
  showroom(dt: number, target: THREE.Vector3, groundAt: (x: number, z: number) => number): void {
    this.orbit += dt * 0.12;
    const r = 8.5;
    const x = target.x + Math.cos(this.orbit) * r;
    const z = target.z + Math.sin(this.orbit) * r;
    const y = Math.max(target.y + 2.2, groundAt(x, z) + 1.2);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(target.x, target.y + 0.8, target.z);
    if (this.camera.fov !== 45) {
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
    }
    this.initialized = false;
  }
}
