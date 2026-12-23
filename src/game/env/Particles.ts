/** GPU-cheap particle systems: wheel spray/dust/snow and ambient weather around the camera. */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import type { WeatherKind } from '../maps/types';
import { softDot } from './textures';

const vertex = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  uniform float uScale;
  uniform float uNear;
  uniform float uMaxSize;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = -mv.z;
    // Fade out particles right at the lens and cap sprite size so nothing covers the screen.
    vAlpha = aAlpha * smoothstep(uNear, uNear * 3.0, depth);
    gl_PointSize = min(aSize * uScale / max(0.1, depth), uMaxSize);
    gl_Position = projectionMatrix * mv;
  }`;

const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    gl_FragColor = vec4(uColor, t.a * vAlpha);
    if (gl_FragColor.a < 0.01) discard;
  }`;

function pointsMaterial(color: string, additive: boolean, near = 1.2, maxSize = 90): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: softDot() },
      uColor: { value: new THREE.Color(color) },
      uScale: { value: 400 },
      uNear: { value: near },
      uMaxSize: { value: maxSize },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Pool of short-lived particles kicked up by the wheels. */
export class SprayParticles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private next = 0;
  private rng = mulberry32(99);

  constructor(color: string, private capacity = 700) {
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, pointsMaterial(color, false));
    this.points.frustumCulled = false;
  }

  setScale(viewportHeight: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = viewportHeight * 0.9;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    const r = this.rng;
    this.pos[i * 3] = x + (r() - 0.5) * 0.4;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z + (r() - 0.5) * 0.4;
    this.vel[i * 3] = vx + (r() - 0.5) * 2.5;
    this.vel[i * 3 + 1] = vy + r() * 1.5;
    this.vel[i * 3 + 2] = vz + (r() - 0.5) * 2.5;
    this.life[i] = life * (0.7 + r() * 0.6);
    this.maxLife[i] = this.life[i];
    this.size[i] = size * (0.7 + r() * 0.6);
  }

  update(dt: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.vel[i * 3] *= 1 - 1.8 * dt;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * (1 - 1.2 * dt) - 1.2 * dt;
      this.vel[i * 3 + 2] *= 1 - 1.8 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += dt * 2.6;
      this.alpha[i] = Math.sin(Math.min(1, t * 1.4) * Math.PI) * 0.55;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }
}

/** Ambient weather particles wrapped in a box that follows the camera. */
export class Weather {
  readonly points: THREE.Points | null = null;
  private pos!: Float32Array;
  private seeds!: Float32Array;
  private box = 90;
  private kind: WeatherKind;

  constructor(kind: WeatherKind, density: number) {
    this.kind = kind;
    if (kind === 'none') return;
    const count = Math.round((kind === 'snow' ? 4500 : kind === 'rain' ? 5000 : 1400) * density);
    this.pos = new Float32Array(count * 3);
    this.seeds = new Float32Array(count);
    const size = new Float32Array(count);
    const alpha = new Float32Array(count);
    const rng = mulberry32(7);
    for (let i = 0; i < count; i++) {
      this.pos[i * 3] = (rng() - 0.5) * this.box;
      this.pos[i * 3 + 1] = rng() * 40;
      this.pos[i * 3 + 2] = (rng() - 0.5) * this.box;
      this.seeds[i] = rng() * 100;
      size[i] = kind === 'snow' ? 0.18 + rng() * 0.2 : kind === 'dust' ? 0.3 + rng() * 0.6 : 0.08 + rng() * 0.08;
      alpha[i] = kind === 'snow' ? 0.9 : kind === 'dust' ? 0.08 + rng() * 0.1 : 0.7;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const color = kind === 'snow' ? '#ffffff' : kind === 'dust' ? '#e0a46a' : kind === 'pollen' ? '#fff6c8' : '#aab4c4';
    const p = new THREE.Points(g, pointsMaterial(color, kind === 'pollen', kind === 'dust' ? 6 : 2.5, kind === 'dust' ? 22 : 14));
    p.frustumCulled = false;
    (this as { points: THREE.Points }).points = p;
  }

  setScale(viewportHeight: number): void {
    if (this.points) (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = viewportHeight * 0.9;
  }

  update(dt: number, t: number, cam: THREE.Vector3): void {
    if (!this.points) return;
    const p = this.pos;
    const b = this.box;
    const half = b / 2;
    const fall = this.kind === 'snow' ? 2.6 : this.kind === 'rain' ? 18 : 0.15;
    for (let i = 0; i < p.length / 3; i++) {
      const s = this.seeds[i];
      p[i * 3] += Math.sin(t * 0.7 + s) * (this.kind === 'dust' ? 1.6 : 0.6) * dt;
      p[i * 3 + 1] -= fall * dt * (0.7 + (s % 1) * 0.6) - (this.kind === 'pollen' ? Math.sin(t + s) * 0.3 * dt : 0);
      p[i * 3 + 2] += Math.cos(t * 0.5 + s) * (this.kind === 'dust' ? 1.6 : 0.6) * dt;
      // Wrap relative to the camera.
      let dx = p[i * 3] - cam.x;
      let dz = p[i * 3 + 2] - cam.z;
      if (dx > half) dx -= b;
      else if (dx < -half) dx += b;
      if (dz > half) dz -= b;
      else if (dz < -half) dz += b;
      p[i * 3] = cam.x + dx;
      p[i * 3 + 2] = cam.z + dz;
      if (p[i * 3 + 1] < cam.y - 10) p[i * 3 + 1] += 40;
      else if (p[i * 3 + 1] > cam.y + 30) p[i * 3 + 1] -= 40;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
