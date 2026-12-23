/** Physically based sky, sun & ambient light, fog, distant mountains, stars and aurora. */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mulberry32 } from '../../core/math';
import { Noise2D } from '../../core/noise';
import type { MapDef } from '../maps/types';
import type { TerrainField } from '../track/TerrainField';

export interface Atmosphere {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  envMap: THREE.Texture;
  update(t: number, focus: THREE.Vector3): void;
  dispose(): void;
}

export function buildAtmosphere(
  map: MapDef,
  field: TerrainField,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  shadowSize: number,
  cloudsEnabled: boolean,
): Atmosphere {
  const a = map.atmosphere;
  const cloudCoverage = cloudsEnabled ? a.clouds : 0;
  const group = new THREE.Group();

  // --- Sky dome (r188 Sky: Preetham model + raymarched clouds)
  const phi = THREE.MathUtils.degToRad(90 - a.sunElevation);
  const theta = THREE.MathUtils.degToRad(a.sunAzimuth);
  const sunPos = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
  const makeSky = (clouds: number): Sky => {
    const s = new Sky();
    s.scale.setScalar(9000);
    const u = s.material.uniforms;
    u.rayleigh.value = a.rayleigh;
    u.mieCoefficient.value = a.mieCoefficient * (a.turbidity / 2);
    u.mieDirectionalG.value = a.mieDirectionalG;
    u.sunPosition.value.copy(sunPos);
    u.cloudCoverage.value = clouds;
    return s;
  };
  const sky = makeSky(cloudCoverage);
  group.add(sky);

  // --- Environment map from the sky (reflections on paint, wet asphalt, snow).
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyClone = makeSky(0);
  skyClone.material.uniforms.showSunDisc.value = 0;
  envScene.add(skyClone);
  if (a.night) {
    // Lift the night environment so cars still read as glossy.
    const glow = new THREE.Mesh(new THREE.SphereGeometry(4000, 16, 8), new THREE.MeshBasicMaterial({ color: a.hemiSky, side: THREE.BackSide, transparent: true, opacity: 0.35 }));
    envScene.add(glow);
  }
  const envMap = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  skyClone.dispose();

  // --- Lights
  const lightElev = Math.max(a.sunElevation, a.night ? 25 : 6);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - lightElev), theta);
  const sun = new THREE.DirectionalLight(a.sunColor, a.sunIntensity);
  sun.castShadow = shadowSize > 0;
  if (sun.castShadow) {
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const c = sun.shadow.camera;
    c.left = c.bottom = -70;
    c.right = c.top = 70;
    c.near = 1;
    c.far = 500;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
  }
  group.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(a.hemiSky, a.hemiGround, a.hemiIntensity);
  group.add(hemi);

  scene.fog = new THREE.FogExp2(a.fogColor, a.fogDensity);

  // --- Distant mountain ring (fog-free, pre-tinted for aerial perspective).
  const noise = new Noise2D(map.seed + 777);
  const inner = field.size * 0.42;
  const outer = inner + 2600;
  const segA = 220;
  const segR = 14;
  const ringPos: number[] = [];
  const ringCol: number[] = [];
  const mc = new THREE.Color(a.mountainColor);
  const fogC = new THREE.Color(a.fogColor);
  const snow = new THREE.Color(map.terrain.colors.peak ?? a.mountainColor);
  const cx = field.minX + field.size / 2;
  const cz = field.minZ + field.size / 2;
  const height = Math.max(a.mountains, 60);
  const base = field.heightAt(cx + inner, cz) - 30;
  const tmp = new THREE.Color();
  for (let r = 0; r <= segR; r++) {
    const rt = r / segR;
    const rad = inner + (outer - inner) * rt * rt;
    for (let s = 0; s <= segA; s++) {
      const ang = (s / segA) * Math.PI * 2;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const rid = noise.ridged(nx * 3 + rt * 2.2, nz * 3 + rt * 2.2, 5);
      const rise = THREE.MathUtils.smoothstep(rt, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(rt, 0.75, 1) * 0.6);
      const h = base + rise * height * (0.35 + rid * 1.1);
      ringPos.push(cx + nx * rad, h, cz + nz * rad);
      const snowT = map.terrain.peakLine !== undefined && a.mountains > 300 ? THREE.MathUtils.smoothstep(h - base, height * 0.55, height * 0.8) : 0;
      tmp.copy(mc).lerp(snow, snowT).lerp(fogC, 0.25 + rt * 0.45);
      ringCol.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const ringIdx: number[] = [];
  for (let r = 0; r < segR; r++)
    for (let s = 0; s < segA; s++) {
      const i0 = r * (segA + 1) + s;
      const i1 = i0 + segA + 1;
      ringIdx.push(i0, i0 + 1, i1, i0 + 1, i1 + 1, i1);
    }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPos, 3));
  ringGeo.setAttribute('color', new THREE.Float32BufferAttribute(ringCol, 3));
  ringGeo.setIndex(ringIdx);
  ringGeo.computeVertexNormals();
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, flatShading: true }));
  group.add(ring);

  // Ground disc below everything so no void shows at the horizon.
  const disc = new THREE.Mesh(new THREE.CircleGeometry(9000, 48), new THREE.MeshBasicMaterial({ color: tmp.copy(mc).lerp(fogC, 0.7), fog: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(cx, base - 5, cz);
  group.add(disc);

  // --- Stars
  let stars: THREE.Points | null = null;
  if (a.stars) {
    const rng = mulberry32(map.seed + 3);
    const sp: number[] = [];
    for (let i = 0; i < 2500; i++) {
      const v = new THREE.Vector3(rng() * 2 - 1, rng() * 0.9 + 0.08, rng() * 2 - 1).normalize().multiplyScalar(5000);
      sp.push(v.x, v.y, v.z);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
    group.add(stars);
  }

  // --- Aurora curtains
  const auroraMats: THREE.ShaderMaterial[] = [];
  if (a.aurora) {
    for (let k = 0; k < 3; k++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSeed: { value: k * 13.7 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime; uniform float uSeed;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(uv.x * 9.0 + uTime * 0.25 + uSeed) * 160.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime; uniform float uSeed;
          float h(float n){ return fract(sin(n) * 43758.5453); }
          float n1(float x){ float i = floor(x); float f = fract(x); return mix(h(i), h(i + 1.0), f * f * (3.0 - 2.0 * f)); }
          void main() {
            float bands = n1(vUv.x * 40.0 + uTime * 0.6 + uSeed) * 0.6 + n1(vUv.x * 13.0 - uTime * 0.2) * 0.6;
            float vert = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
            float edge = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
            vec3 col = mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.3, 1.0), smoothstep(0.25, 0.95, vUv.y));
            float a = bands * vert * edge * 0.55;
            gl_FragColor = vec4(col * a * 1.6, a);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      });
      auroraMats.push(mat);
      const g = new THREE.PlaneGeometry(5200, 1100, 120, 1);
      const m = new THREE.Mesh(g, mat);
      m.position.set(cx + Math.cos(2.4 + k * 0.5) * 3200, 1300 + k * 160, cz + Math.sin(2.4 + k * 0.5) * 3200);
      m.lookAt(cx, 1300, cz);
      m.rotateX(-0.35);
      group.add(m);
    }
  }

  return {
    group,
    sun,
    sunDir,
    envMap,
    update(t, focus) {
      sun.position.copy(focus).addScaledVector(sunDir, 200);
      sun.target.position.copy(focus);
      for (const m of auroraMats) m.uniforms.uTime.value = t;
      sky.material.uniforms.time.value = t;
      if (stars) stars.position.copy(focus);
    },
    dispose() {
      envMap.dispose();
      sky.dispose();
    },
  };
}
