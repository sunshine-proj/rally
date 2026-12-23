/**
 * Procedural rally hatchback. Origin on the ground between the axles, nose
 * toward +Z. `body` is a child that carries visual suspension (pitch/roll)
 * while wheels stay planted.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, damp } from '../../core/math';

interface Wheel {
  pivot: THREE.Group;
  spin: THREE.Group;
  front: boolean;
  radius: number;
}

function numberDecal(num: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f8fafc';
  g.beginPath();
  g.roundRect(4, 4, 248, 120, 22);
  g.fill();
  g.fillStyle = accent;
  g.fillRect(4, 96, 248, 28);
  g.fillStyle = '#0b0d12';
  g.font = 'italic 900 88px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(num, 128, 54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CarModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: Wheel[] = [];
  readonly paint: THREE.MeshPhysicalMaterial;
  private brakeMat: THREE.MeshStandardMaterial;
  private headMat: THREE.MeshStandardMaterial;
  private flame: THREE.Mesh;
  private pitch = 0;
  private roll = 0;
  private flameTimer = 0;
  private lastThrottle = 0;
  /** Spotlight for night stages (null on day maps). */
  headlight: THREE.SpotLight | null = null;

  constructor(color: string, accent: [string, string], opts: { ghost?: boolean } = {}) {
    this.paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0a0f18', metalness: 0.2, roughness: 0.05, clearcoat: 1, transmission: 0, envMapIntensity: 1.5 });
    const black = new THREE.MeshStandardMaterial({ color: '#0d0e11', roughness: 0.65, metalness: 0.2 });
    const tire = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.92 });
    const rim = new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.9, roughness: 0.25 });
    const stripeA = new THREE.MeshStandardMaterial({ color: accent[0], roughness: 0.4, metalness: 0.3 });
    const stripeB = new THREE.MeshStandardMaterial({ color: accent[1], roughness: 0.4, metalness: 0.3 });
    this.headMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf4ff', emissiveIntensity: 2.5 });
    this.brakeMat = new THREE.MeshStandardMaterial({ color: '#400', emissive: '#ff1a1a', emissiveIntensity: 1.2 });

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // Lower shell + tapered cabin.
    add(new RoundedBoxGeometry(1.84, 0.6, 4.05, 4, 0.2), this.paint, 0, 0.66, 0);
    const hood = new RoundedBoxGeometry(1.7, 0.2, 1.4, 3, 0.09);
    add(hood, this.paint, 0, 0.98, 1.2).rotation.x = 0.08;
    const cabinGeo = new RoundedBoxGeometry(1.62, 0.56, 2.15, 4, 0.18);
    const cp = cabinGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const y = cp.getY(i);
      if (y > 0) {
        cp.setX(i, cp.getX(i) * 0.86);
        cp.setZ(i, cp.getZ(i) * 0.8 - 0.08);
      }
    }
    cabinGeo.computeVertexNormals();
    add(cabinGeo, glass, 0, 1.22, -0.28);
    add(new RoundedBoxGeometry(1.3, 0.07, 1.55, 3, 0.03), this.paint, 0, 1.5, -0.38);
    // Roof scoop
    add(new RoundedBoxGeometry(0.42, 0.12, 0.5, 2, 0.05), black, 0, 1.58, 0.05);

    // Box flares over wheels.
    for (const z of [1.3, -1.3])
      for (const s of [-1, 1]) add(new RoundedBoxGeometry(0.3, 0.45, 1.05, 3, 0.12), this.paint, s * 0.88, 0.72, z);

    // Bumpers, skirts, splitter, diffuser.
    add(new RoundedBoxGeometry(1.9, 0.3, 0.35, 3, 0.1), black, 0, 0.42, 2.0);
    add(new RoundedBoxGeometry(1.9, 0.32, 0.3, 3, 0.1), black, 0, 0.44, -2.0);
    add(new THREE.BoxGeometry(1.7, 0.04, 0.4), black, 0, 0.26, 2.12);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.16, 2.2), black, s * 0.95, 0.38, 0);

    // Livery stripes over hood, roof and tailgate.
    for (const [dx, mat] of [[-0.16, stripeA], [0.16, stripeB]] as const) {
      add(new THREE.BoxGeometry(0.18, 0.02, 1.35), mat, dx, 1.09, 1.2).rotation.x = 0.08;
      add(new THREE.BoxGeometry(0.18, 0.02, 1.5), mat, dx, 1.545, -0.38);
    }
    // Side stripe + door numbers.
    const decal = new THREE.MeshStandardMaterial({ map: numberDecal('07', accent[0]), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1 });
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.02, 0.07, 3.6), stripeA, s * 0.925, 0.82, 0);
      const d = add(new THREE.PlaneGeometry(0.9, 0.45), decal, s * 0.926, 0.62, -0.05);
      d.rotation.y = s * Math.PI / 2;
    }

    // Rear wing.
    add(new RoundedBoxGeometry(1.75, 0.06, 0.42, 2, 0.02), black, 0, 1.62, -1.78);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.05, 0.2, 0.3), black, s * 0.6, 1.5, -1.72);
      add(new THREE.BoxGeometry(0.03, 0.22, 0.48), stripeA, s * 0.88, 1.64, -1.78);
    }

    // Lights.
    for (const s of [-1, 1]) {
      add(new RoundedBoxGeometry(0.42, 0.13, 0.08, 2, 0.04), this.headMat, s * 0.62, 0.78, 2.02);
      add(new RoundedBoxGeometry(0.38, 0.12, 0.06, 2, 0.04), this.brakeMat, s * 0.66, 0.86, -2.03);
    }
    // Rally light pod on the bonnet.
    add(new RoundedBoxGeometry(1.2, 0.08, 0.12, 2, 0.03), black, 0, 1.0, 1.95);
    for (let i = 0; i < 4; i++) {
      const lamp = add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16), this.headMat, -0.45 + i * 0.3, 1.12, 1.98);
      lamp.rotation.x = Math.PI / 2;
      add(new THREE.TorusGeometry(0.115, 0.022, 6, 16), black, -0.45 + i * 0.3, 1.12, 2.02);
    }

    // Exhaust + backfire flame.
    const ex = add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 10), new THREE.MeshStandardMaterial({ color: '#888', metalness: 1, roughness: 0.3 }), 0.55, 0.32, -2.12);
    ex.rotation.x = Math.PI / 2;
    this.flame = add(
      new THREE.ConeGeometry(0.1, 0.55, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#7fb3ff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      0.55,
      0.32,
      -2.45,
    );
    this.flame.castShadow = false;
    this.flame.visible = false;

    // Mud flaps.
    for (const z of [0.85, -1.75]) for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.34, 0.3, 0.02), black, s * 0.78, 0.3, z);

    // Wheels.
    const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 28).rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.3, 6).rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.32, 10).rotateZ(Math.PI / 2);
    for (const [x, z, front] of [
      [0.82, 1.3, true],
      [-0.82, 1.3, true],
      [0.82, -1.3, false],
      [-0.82, -1.3, false],
    ] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.36, z);
      const spin = new THREE.Group();
      pivot.add(spin);
      add(tireGeo, tire, 0, 0, 0, spin);
      add(rimGeo, rim, 0, 0, 0, spin);
      add(hubGeo, black, 0, 0, 0, spin);
      this.root.add(pivot);
      this.wheels.push({ pivot, spin, front, radius: 0.36 });
    }
    this.root.add(this.body);

    if (opts.ghost) this.makeGhost(accent[0]);
  }

  enableHeadlight(): void {
    if (this.headlight) return;
    const l = new THREE.SpotLight('#eef4ff', 260, 90, 0.6, 0.55, 1.6);
    l.position.set(0, 1.1, 2.0);
    l.target.position.set(0, 0, 25);
    this.body.add(l, l.target);
    this.headlight = l;
  }

  private makeGhost(color: string): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = mat;
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
  }

  /**
   * Update visual-only state.
   * @param speed signed forward speed (m/s)
   * @param steerAngle front wheel angle (rad, + = right)
   */
  animate(dt: number, speed: number, steerAngle: number, accelLong: number, accelLat: number, brake: number, throttle: number, rpm: number): void {
    for (const w of this.wheels) {
      w.spin.rotation.x += (speed / w.radius) * dt;
      if (w.front) w.pivot.rotation.y = -steerAngle;
    }
    this.pitch = damp(this.pitch, clamp(-accelLong * 0.006, -0.06, 0.06), 6, dt);
    this.roll = damp(this.roll, clamp(-accelLat * 0.008, -0.08, 0.08), 6, dt); // lean away from the turn
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;
    this.brakeMat.emissiveIntensity = brake > 0.05 ? 5 : 1.2;

    // Backfire: lifting off at high rpm pops the exhaust.
    if (this.lastThrottle > 0.6 && throttle < 0.2 && rpm > 5200) this.flameTimer = 0.12 + Math.random() * 0.1;
    this.lastThrottle = throttle;
    this.flameTimer -= dt;
    this.flame.visible = this.flameTimer > 0 && Math.random() > 0.25;
    if (this.flame.visible) this.flame.scale.setScalar(0.7 + Math.random() * 0.8);
  }

  /** True on the frame a backfire starts (for audio). */
  get backfiring(): boolean {
    return this.flame.visible;
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
