/**
 * Procedural scenery per PropSet. Everything is low-poly, vertex-coloured
 * and drawn with InstancedMesh (or one merged mesh) so thousands of objects
 * cost a handful of draw calls. Solid objects register circle colliders.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, type Rng } from '../../core/math';
import { Noise2D } from '../../core/noise';
import type { MapDef } from '../maps/types';
import type { Colliders } from '../track/Colliders';
import type { TerrainField } from '../track/TerrainField';
import type { TrackPath } from '../track/TrackPath';
import { windowsTexture } from './textures';

type Geo = THREE.BufferGeometry;

function tint(g: Geo, color: string | THREE.Color): Geo {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  geo.deleteAttribute('uv');
  return geo;
}

function jitter(src: Geo, amount: number, rng: Rng): Geo {
  // Weld vertices first so displaced faces stay connected (polyhedra are non-indexed).
  src.deleteAttribute('uv');
  src.deleteAttribute('normal');
  const g = mergeVertices(src);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) + (rng() - 0.5) * amount, p.getY(i) + (rng() - 0.5) * amount, p.getZ(i) + (rng() - 0.5) * amount);
  }
  g.computeVertexNormals();
  return g;
}

const merge = (parts: Geo[]): Geo => {
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  return g;
};

// ---------- Prop geometry builders (unit-ish size, origin at ground) ----------

function pine(snowy: boolean, rng: Rng): Geo {
  const parts: Geo[] = [tint(new THREE.CylinderGeometry(0.18, 0.28, 2.2, 6).translate(0, 1.1, 0), '#4a3423')];
  const green = snowy ? '#24443a' : '#1f4d2b';
  for (let i = 0; i < 4; i++) {
    const r = 2.1 - i * 0.45;
    const y = 1.6 + i * 1.55;
    parts.push(tint(jitter(new THREE.ConeGeometry(r, 2.6, 7).translate(0, y + 1.3, 0), 0.18, rng), green));
    if (snowy) parts.push(tint(new THREE.ConeGeometry(r * 0.62, 1.1, 7).translate(0, y + 2.05, 0), '#eef4ff'));
  }
  return merge(parts);
}

function birch(rng: Rng): Geo {
  return merge([
    tint(new THREE.CylinderGeometry(0.12, 0.18, 5, 6).translate(0, 2.5, 0), '#e9e6dc'),
    tint(new THREE.CylinderGeometry(0.125, 0.125, 0.25, 6).translate(0, 1.6, 0), '#2a2a2a'),
    tint(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 6).translate(0, 3.1, 0), '#2a2a2a'),
    tint(jitter(new THREE.IcosahedronGeometry(1.9, 1).scale(0.9, 1.3, 0.9).translate(0, 5.6, 0), 0.5, rng), '#7fae3a'),
    tint(jitter(new THREE.IcosahedronGeometry(1.2, 1).translate(0.8, 4.6, 0.3), 0.4, rng), '#8fbf45'),
  ]);
}

function oak(rng: Rng): Geo {
  return merge([
    tint(new THREE.CylinderGeometry(0.3, 0.45, 3.2, 7).translate(0, 1.6, 0), '#4b3a29'),
    tint(jitter(new THREE.IcosahedronGeometry(3, 1).scale(1, 0.8, 1).translate(0, 5, 0), 0.9, rng), '#3f6d2a'),
    tint(jitter(new THREE.IcosahedronGeometry(2, 1).translate(1.6, 4.3, -0.8), 0.6, rng), '#4c7d30'),
  ]);
}

function acacia(rng: Rng): Geo {
  return merge([
    tint(new THREE.CylinderGeometry(0.15, 0.28, 4, 6).translate(0, 2, 0), '#5a4330'),
    tint(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 5).rotateZ(0.7).translate(0.8, 4.2, 0), '#5a4330'),
    tint(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 5).rotateZ(-0.7).translate(-0.8, 4.2, 0), '#5a4330'),
    tint(jitter(new THREE.CylinderGeometry(4.2, 3.4, 1.1, 9).translate(0, 5.6, 0), 0.5, rng), '#5d6b2b'),
    tint(jitter(new THREE.CylinderGeometry(2.6, 2.2, 0.8, 8).translate(1.2, 6.2, 0.6), 0.4, rng), '#6b7a33'),
  ]);
}

function baobab(rng: Rng): Geo {
  const parts: Geo[] = [tint(new THREE.CylinderGeometry(1.1, 1.8, 7, 9).translate(0, 3.5, 0), '#8d7564')];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(tint(new THREE.CylinderGeometry(0.15, 0.35, 3, 5).rotateZ(0.9).rotateY(a).translate(Math.cos(a) * 1.2, 8, Math.sin(a) * 1.2), '#806a5a'));
    parts.push(tint(jitter(new THREE.IcosahedronGeometry(0.9, 0).translate(Math.cos(a) * 2.4, 9.3, Math.sin(a) * 2.4), 0.3, rng), '#58642c'));
  }
  return merge(parts);
}

function palm(rng: Rng): Geo {
  const parts: Geo[] = [];
  let x = 0;
  for (let i = 0; i < 6; i++) {
    const nx = x + 0.12 + rng() * 0.05;
    parts.push(tint(new THREE.CylinderGeometry(0.2 - i * 0.012, 0.24 - i * 0.012, 2.2, 6).translate(x, 1.1 + i * 2.1, 0), '#6d5a45'));
    x = nx;
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push(
      tint(new THREE.ConeGeometry(0.5, 4.2, 4).scale(1, 1, 0.15).rotateX(Math.PI / 2).translate(0, 0, 2).rotateX(0.5).rotateY(a).translate(x, 13, 0), '#2f5e2b'),
    );
  }
  return merge(parts);
}

function rock(rng: Rng, color: string): Geo {
  return tint(jitter(new THREE.DodecahedronGeometry(1, 0).scale(1.3, 0.8, 1), 0.35, rng), color);
}

function grassTuft(color: string): Geo {
  return merge([
    tint(new THREE.ConeGeometry(0.35, 1.1, 4).translate(0, 0.55, 0), color),
    tint(new THREE.ConeGeometry(0.25, 0.9, 4).translate(0.35, 0.45, 0.1), color),
    tint(new THREE.ConeGeometry(0.25, 0.8, 4).translate(-0.3, 0.4, -0.15), color),
  ]);
}

function hayBale(): Geo {
  return tint(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 12).rotateZ(Math.PI / 2).translate(0, 0.72, 0), '#d8b458');
}

function barn(): Geo {
  const roof = new THREE.CylinderGeometry(4.6, 4.6, 12, 3, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 6);
  roof.scale(1, 0.6, 1.05).translate(0, 6.2, 0);
  return merge([
    tint(new THREE.BoxGeometry(12, 5, 8).translate(0, 2.5, 0), '#7a3b2a'),
    tint(roof, '#3a3a3e'),
    tint(new THREE.BoxGeometry(2.6, 3.4, 0.2).translate(0, 1.7, 4.05), '#e8e2d0'),
  ]);
}

function snowBank(rng: Rng): Geo {
  return tint(jitter(new THREE.SphereGeometry(1, 7, 5).scale(2.4, 0.7, 1.3), 0.3, rng), '#f3f7ff');
}

function spectator(): Geo {
  return merge([new THREE.CapsuleGeometry(0.25, 0.9, 3, 6).translate(0, 0.75, 0), new THREE.SphereGeometry(0.2, 6, 5).translate(0, 1.6, 0)]);
}

function streetLamp(): Geo {
  return merge([
    tint(new THREE.CylinderGeometry(0.08, 0.12, 7, 6).translate(0, 3.5, 0), '#2a2c33'),
    tint(new THREE.BoxGeometry(0.1, 0.1, 2.2).translate(0, 7, 1.0), '#2a2c33'),
  ]);
}

// ---------- Placement ----------

interface Placement {
  geo: Geo;
  count: number;
  minDist: number;
  maxDist: number;
  scale: [number, number];
  collider?: number; // radius at scale 1
  /** 0..1 clustering: higher = denser forests with clearings. */
  cluster?: number;
  castShadow?: boolean;
  /** Bias placement toward the road (0 = uniform). */
  nearBias?: number;
}

export interface PropsResult {
  group: THREE.Group;
  /** Materials that should glow more at night (for quality toggles). */
  update?: (t: number) => void;
}

export function buildProps(map: MapDef, track: TrackPath, field: TerrainField, colliders: Colliders, density: number): PropsResult {
  const rng = mulberry32(map.seed * 13 + 1);
  const noise = new Noise2D(map.seed + 404);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const hw = track.halfWidth;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const s3 = new THREE.Vector3();
  const p3 = new THREE.Vector3();

  const scatter = (pl: Placement) => {
    const count = Math.round(pl.count * density);
    if (count <= 0) return;
    const inst = new THREE.InstancedMesh(pl.geo, mat, count);
    let placed = 0;
    let tries = 0;
    while (placed < count && tries < count * 30) {
      tries++;
      // Pick a point near a random spot of the track so props concentrate where they are visible.
      const along = rng() * track.length;
      const dist = pl.minDist + Math.pow(rng(), 1 + (pl.nearBias ?? 1)) * (pl.maxDist - pl.minDist);
      const side = rng() < 0.5 ? -1 : 1;
      const base = track.pointAt(along, side * dist);
      const x = base.x + (rng() - 0.5) * 20;
      const z = base.z + (rng() - 0.5) * 20;
      const d = field.roadDistanceAt(x, z);
      if (d < pl.minDist) continue;
      if (pl.cluster && noise.fbm(x * 0.012, z * 0.012, 3) < pl.cluster - 0.5) continue;
      const s = pl.scale[0] + rng() * (pl.scale[1] - pl.scale[0]);
      q.setFromAxisAngle(up, rng() * Math.PI * 2);
      p3.set(x, field.heightAt(x, z) - 0.1, z);
      s3.set(s, s * (0.85 + rng() * 0.3), s);
      m4.compose(p3, q, s3);
      inst.setMatrixAt(placed++, m4);
      if (pl.collider) colliders.add(x, z, pl.collider * s);
    }
    inst.count = placed;
    inst.castShadow = pl.castShadow ?? true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };

  const spectators = () => {
    const geo = spectator();
    const count = Math.round(140 * Math.max(0.5, density));
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), count);
    const colors = ['#e11d48', '#2563eb', '#f59e0b', '#10b981', '#f5f5f5', '#111827', '#a855f7', '#f97316'];
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const along = -70 + rng() * 140;
      const side = rng() < 0.5 ? -1 : 1;
      const p = track.pointAt(along, side * (hw + 7 + rng() * 6));
      q.setFromAxisAngle(up, p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (rng() - 0.5));
      p3.set(p.x, field.heightAt(p.x, p.z), p.z);
      s3.setScalar(0.9 + rng() * 0.25);
      m4.compose(p3, q, s3);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, c.set(colors[Math.floor(rng() * colors.length)]));
    }
    inst.castShadow = true;
    group.add(inst);
    // Tape barrier
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let a = -75; a <= 75; a += 5) {
        const p = track.pointAt(a, side * (hw + 5.5));
        pts.push(new THREE.Vector3(p.x, field.heightAt(p.x, p.z) + 1, p.z));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.05, 4),
        new THREE.MeshStandardMaterial({ color: map.accent[0], emissive: map.accent[0], emissiveIntensity: 0.8 }),
      );
      group.add(tube);
    }
  };

  switch (map.props) {
    case 'alpine':
      scatter({ geo: pine(false, rng), count: 2200, minDist: hw + 9, maxDist: 320, scale: [0.8, 1.6], collider: 0.5, cluster: 0.45 });
      scatter({ geo: rock(rng, '#8a8a85'), count: 380, minDist: hw + 5, maxDist: 260, scale: [0.6, 3.2], collider: 1.0, castShadow: true });
      scatter({ geo: grassTuft('#6f8f3a'), count: 900, minDist: hw + 2.5, maxDist: 80, scale: [0.6, 1.2], castShadow: false, nearBias: 2 });
      break;
    case 'nordic':
      scatter({ geo: pine(true, rng), count: 2800, minDist: hw + 7, maxDist: 300, scale: [0.8, 1.5], collider: 0.5, cluster: 0.35 });
      scatter({ geo: snowBank(rng), count: 700, minDist: hw + 2.3, maxDist: hw + 6, scale: [0.6, 1.3], castShadow: false, nearBias: 0 });
      scatter({ geo: rock(rng, '#9aa6b8'), count: 150, minDist: hw + 6, maxDist: 200, scale: [0.6, 2], collider: 1 });
      break;
    case 'savanna':
      scatter({ geo: acacia(rng), count: 420, minDist: hw + 10, maxDist: 420, scale: [0.8, 1.5], collider: 0.4, nearBias: 0.5 });
      scatter({ geo: baobab(rng), count: 60, minDist: hw + 18, maxDist: 380, scale: [0.9, 1.5], collider: 1.6, nearBias: 0.3 });
      scatter({ geo: grassTuft('#cfae62'), count: 2600, minDist: hw + 2.2, maxDist: 160, scale: [0.6, 1.6], castShadow: false, nearBias: 1.5 });
      scatter({ geo: rock(rng, '#8d5a3b'), count: 220, minDist: hw + 6, maxDist: 300, scale: [0.6, 2.5], collider: 1 });
      break;
    case 'countryside':
      scatter({ geo: birch(rng), count: 1300, minDist: hw + 6, maxDist: 260, scale: [0.85, 1.4], collider: 0.35, cluster: 0.55 });
      scatter({ geo: oak(rng), count: 380, minDist: hw + 10, maxDist: 300, scale: [0.8, 1.4], collider: 0.6, cluster: 0.5 });
      scatter({ geo: pine(false, rng), count: 700, minDist: hw + 12, maxDist: 320, scale: [0.9, 1.5], collider: 0.5, cluster: 0.6 });
      scatter({ geo: hayBale(), count: 160, minDist: hw + 14, maxDist: 200, scale: [0.9, 1.1], collider: 0.8, castShadow: true, nearBias: 0.3 });
      scatter({ geo: barn(), count: 14, minDist: hw + 30, maxDist: 220, scale: [0.9, 1.2], collider: 6, nearBias: 0.2 });
      scatter({ geo: grassTuft('#7aa043'), count: 1200, minDist: hw + 2.2, maxDist: 60, scale: [0.5, 1.1], castShadow: false, nearBias: 2 });
      break;
    case 'city':
      buildCity(map, track, field, colliders, group, rng, density);
      scatter({ geo: palm(rng), count: 260, minDist: hw + 4.5, maxDist: hw + 9, scale: [0.85, 1.2], collider: 0.35, nearBias: 0 });
      break;
  }
  spectators();
  return { group };
}

/** Downtown blocks: one merged mesh with world-scaled window UVs, neon signs and street lamps. */
function buildCity(map: MapDef, track: TrackPath, field: TerrainField, colliders: Colliders, group: THREE.Group, rng: Rng, density: number): void {
  const hw = track.halfWidth;
  const night = map.atmosphere.night;
  const tex = windowsTexture(map.seed, night);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const signs: { x: number; y: number; z: number; rot: number; w: number; color: string }[] = [];
  const neon = ['#ff2bd6', '#22d3ee', '#a3e635', '#f97316', '#8b5cf6'];

  const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3, uw: number, vh: number) => {
    for (const [p, u, v] of [
      [a, 0, 0], [b, uw, 0], [c, uw, vh],
      [a, 0, 0], [c, uw, vh], [d, 0, vh],
    ] as const) {
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      uvs.push(u, v);
    }
  };

  const target = Math.round(340 * density);
  let placed = 0;
  for (let tries = 0; tries < target * 20 && placed < target; tries++) {
    const along = rng() * track.length;
    const side = rng() < 0.5 ? -1 : 1;
    const dist = hw + 14 + Math.pow(rng(), 1.5) * 260;
    const p = track.pointAt(along, side * dist);
    const w = 10 + rng() * 22;
    const dpt = 10 + rng() * 22;
    const h = 12 + Math.pow(rng(), 2.2) * (dist > 120 ? 140 : 70);
    const r = Math.hypot(w, dpt) / 2;
    if (field.roadDistanceAt(p.x, p.z) < r + hw + 6) continue;
    let clash = false;
    colliders.query(p.x, p.z, r + 2, (ox, oz, or) => {
      if (Math.hypot(ox - p.x, oz - p.z) < or + r + 2) clash = true;
    });
    if (clash) continue;
    colliders.add(p.x, p.z, r * 0.92);
    placed++;
    const rot = p.heading;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const y0 = field.heightAt(p.x, p.z) - 1;
    const corner = (lx: number, ly: number, lz: number) => new THREE.Vector3(p.x + lx * cos + lz * sin, y0 + ly, p.z - lx * sin + lz * cos);
    const hx = w / 2;
    const hz = dpt / 2;
    const faces: [number, number, number, number, number][] = [
      // lx0, lz0, lx1, lz1 , face width
      [-hx, hz, hx, hz, w],
      [hx, hz, hx, -hz, dpt],
      [hx, -hz, -hx, -hz, w],
      [-hx, -hz, -hx, hz, dpt],
    ];
    for (const [ax, az, bx, bz, fw] of faces) {
      const a = corner(ax, 0, az);
      const b = corner(bx, 0, bz);
      const c = corner(bx, h, bz);
      const d = corner(ax, h, az);
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3(0, 1, 0)).normalize();
      pushQuad(a, b, c, d, n, fw / 12.8, h / 25.6);
    }
    const t0 = corner(-hx, h, hz);
    const t1 = corner(hx, h, hz);
    const t2 = corner(hx, h, -hz);
    const t3 = corner(-hx, h, -hz);
    pushQuad(t0, t1, t2, t3, new THREE.Vector3(0, 1, 0), 0.01, 0.01);
    if (night && rng() < 0.45) {
      // Local +x points toward the road for buildings on the right (side > 0).
      const sc = corner(side * (hx + 0.3), 0, 0);
      signs.push({ x: sc.x, y: y0 + 6 + rng() * Math.min(20, h - 8), z: sc.z, rot: rot + Math.PI / 2, w: Math.min(dpt * 0.7, 4 + rng() * 8), color: neon[Math.floor(rng() * neon.length)] });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    emissiveMap: tex.emissive,
    emissive: '#ffffff',
    emissiveIntensity: night ? 1.4 : 0,
    roughness: 0.55,
    metalness: 0.3,
  });
  const city = new THREE.Mesh(g, mat);
  city.castShadow = true;
  city.receiveShadow = true;
  group.add(city);

  // Neon signs
  const signGeo = new THREE.BoxGeometry(1, 1.2, 0.2);
  for (const s of signs) {
    const m = new THREE.Mesh(signGeo, new THREE.MeshStandardMaterial({ color: '#000', emissive: s.color, emissiveIntensity: 3.2 }));
    m.position.set(s.x, s.y, s.z);
    m.rotation.y = s.rot;
    m.scale.x = s.w;
    group.add(m);
  }

  // Street lamps along both sides with glowing heads.
  const lampGeo = streetLamp();
  const spacing = 34;
  const count = Math.floor(track.length / spacing) * 2;
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), count);
  const heads = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.5, 0.15, 0.9).translate(0, 6.9, 1.9),
    new THREE.MeshStandardMaterial({ color: '#000', emissive: '#ffd7a0', emissiveIntensity: night ? 6 : 0.2 }),
    count,
  );
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let i = 0;
  for (let along = 10; along < track.length && i < count; along += spacing) {
    for (const side of [-1, 1]) {
      const p = track.pointAt(along, side * (hw + 2.8));
      // Arm points toward the road: local +z must face -side*right.
      q.setFromAxisAngle(up, p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI);
      m4.compose(new THREE.Vector3(p.x, field.heightAt(p.x, p.z), p.z), q, new THREE.Vector3(1, 1, 1));
      lamps.setMatrixAt(i, m4);
      heads.setMatrixAt(i, m4);
      colliders.add(p.x, p.z, 0.25);
      i++;
    }
  }
  lamps.count = heads.count = i;
  lamps.castShadow = true;
  group.add(lamps, heads);
}
