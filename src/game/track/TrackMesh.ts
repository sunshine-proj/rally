/** Builds the visible road, shoulders, terrain, start gantry and roadside furniture. */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import { Noise2D } from '../../core/noise';
import type { MapDef } from '../maps/types';
import { bannerTexture, chevronTexture, detailTexture, roadTexture } from '../env/textures';
import type { Pacenote } from './Pacenotes';
import type { TerrainField } from './TerrainField';
import type { TrackPath } from './TrackPath';

const V_TILE = 16; // metres per road texture repeat

/** Ribbon strip along the track between two lateral offsets. */
function ribbon(track: TrackPath, cols: { lat: number; dy: number; u: number }[]): THREE.BufferGeometry {
  const n = track.n;
  const nc = cols.length;
  const pos = new Float32Array((n + 1) * nc * 3);
  const uv = new Float32Array((n + 1) * nc * 2);
  for (let i = 0; i <= n; i++) {
    const k = i % n;
    const x = track.xs[k];
    const y = track.ys[k];
    const z = track.zs[k];
    const rx = -track.tzs[k];
    const rz = track.txs[k];
    for (let c = 0; c < nc; c++) {
      const o = (i * nc + c) * 3;
      pos[o] = x + rx * cols[c].lat;
      pos[o + 1] = y + cols[c].dy;
      pos[o + 2] = z + rz * cols[c].lat;
      const u = (i * nc + c) * 2;
      uv[u] = cols[c].u;
      uv[u + 1] = (i * track.spacing) / V_TILE;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc - 1; c++) {
      const a = i * nc + c;
      const b = (i + 1) * nc + c;
      // Counter-clockwise seen from above (normals up).
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildRoad(track: TrackPath, map: MapDef): THREE.Group {
  const group = new THREE.Group();
  const hw = track.halfWidth;
  const tex = roadTexture(map.road, map.surface.kind);
  const road = new THREE.Mesh(
    ribbon(track, [
      { lat: -hw, dy: 0.03, u: 0 },
      { lat: 0, dy: 0.05, u: 0.5 },
      { lat: hw, dy: 0.03, u: 1 },
    ]),
    new THREE.MeshStandardMaterial({ map: tex, roughness: map.road.roughness, metalness: 0, envMapIntensity: 0.6 }),
  );
  road.receiveShadow = true;
  road.name = 'road';
  group.add(road);

  const shoulderColor = new THREE.Color(map.terrain.colors.low).lerp(new THREE.Color(map.road.base), 0.55);
  const shoulderMat = new THREE.MeshStandardMaterial({ color: shoulderColor, map: detailTexture(3), roughness: 1 });
  for (const side of [-1, 1]) {
    const cols = [
      { lat: side * hw, dy: 0.03, u: 0 },
      { lat: side * (hw + 0.8), dy: -0.08, u: 0.5 },
      { lat: side * (hw + 1.7), dy: -0.32, u: 1 },
    ];
    const g = ribbon(track, side < 0 ? cols.reverse() : cols);
    const m = new THREE.Mesh(g, shoulderMat);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

export function buildTerrain(field: TerrainField, map: MapDef): THREE.Mesh {
  const seg = field.segments;
  const vn = seg + 1;
  const pos = new Float32Array(vn * vn * 3);
  const col = new Float32Array(vn * vn * 3);
  const uv = new Float32Array(vn * vn * 2);
  const noise = new Noise2D(map.seed + 99);
  const cLow = new THREE.Color(map.terrain.colors.low);
  const cHigh = new THREE.Color(map.terrain.colors.high);
  const cAcc = new THREE.Color(map.terrain.colors.accent);
  const cPeak = new THREE.Color(map.terrain.colors.peak ?? map.terrain.colors.high);
  const peakLine = map.terrain.peakLine ?? Infinity;
  const tmp = new THREE.Color();
  for (let zi = 0; zi < vn; zi++) {
    for (let xi = 0; xi < vn; xi++) {
      const i = zi * vn + xi;
      const x = field.minX + xi * field.cell;
      const z = field.minZ + zi * field.cell;
      const h = field.heights[i];
      pos[i * 3] = x;
      pos[i * 3 + 1] = h;
      pos[i * 3 + 2] = z;
      uv[i * 2] = x / 9;
      uv[i * 2 + 1] = z / 9;
      // slope from neighbours
      const hx = field.heights[zi * vn + Math.min(seg, xi + 1)] - field.heights[zi * vn + Math.max(0, xi - 1)];
      const hz = field.heights[Math.min(seg, zi + 1) * vn + xi] - field.heights[Math.max(0, zi - 1) * vn + xi];
      const slope = Math.min(1, Math.hypot(hx, hz) / (field.cell * 2) / 1.2);
      const n1 = noise.fbm(x * 0.01, z * 0.01, 3) * 0.5 + 0.5;
      const n2 = noise.fbm(x * 0.035 + 50, z * 0.035, 2) * 0.5 + 0.5;
      tmp.copy(cLow).lerp(cHigh, Math.min(1, slope * 1.4 + n1 * 0.35));
      if (n2 > 0.62) tmp.lerp(cAcc, Math.min(1, (n2 - 0.62) * 4));
      const peakT = Math.min(1, Math.max(0, (h - peakLine + n1 * 30) / 25)) * (1 - slope * 0.6);
      if (peakT > 0) tmp.lerp(cPeak, peakT);
      // Darken the verge near the road slightly for grounding.
      const rd = field.roadDistance[i];
      if (rd < field.cell * 2 + 8) tmp.multiplyScalar(0.88 + 0.12 * Math.min(1, rd / (field.cell * 2 + 8)));
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }
  }
  const idx = new Uint32Array(seg * seg * 6);
  let o = 0;
  for (let zi = 0; zi < seg; zi++)
    for (let xi = 0; xi < seg; xi++) {
      const a = zi * vn + xi;
      const b = a + vn;
      idx[o++] = a;
      idx[o++] = b;
      idx[o++] = a + 1;
      idx[o++] = a + 1;
      idx[o++] = b;
      idx[o++] = b + 1;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const snowy = map.surface.kind === 'snow';
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailTexture(map.seed),
    roughness: snowy ? 0.75 : 0.97,
    metalness: 0,
    envMapIntensity: snowy ? 0.8 : 0.35,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** Start/finish gantry with a glowing banner and a chequered line. */
export function buildStartGantry(track: TrackPath, map: MapDef): THREE.Group {
  const group = new THREE.Group();
  const p = track.pointAt(0);
  group.position.set(p.x, p.y, p.z);
  group.rotation.y = p.heading;
  const hw = track.halfWidth;
  const metal = new THREE.MeshStandardMaterial({ color: '#15171d', metalness: 0.8, roughness: 0.35 });
  const accent = new THREE.MeshStandardMaterial({ color: map.accent[0], emissive: map.accent[0], emissiveIntensity: 2.2 });
  for (const s of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7, 0.7), metal);
    pillar.position.set(s * (hw + 1.6), 3.5, 0);
    pillar.castShadow = true;
    group.add(pillar);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 6.4, 0.72), accent);
    strip.position.set(s * (hw + 1.6) - s * 0.36, 3.4, 0);
    group.add(strip);
  }
  const bw = hw * 2 + 4;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(bw, 1.5, 0.5),
    [metal, metal, metal, metal, null, null].map((m) =>
      m ?? new THREE.MeshStandardMaterial({ emissive: '#ffffff', emissiveMap: bannerTexture('DRIFTLINE  RALLY', map.accent[0], map.accent[1]), emissiveIntensity: 1.6, color: '#000' }),
    ),
  );
  banner.position.y = 7.2;
  banner.castShadow = true;
  group.add(banner);

  // Chequered start line.
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 16;
  const g2 = cv.getContext('2d')!;
  for (let x = 0; x < 16; x++)
    for (let y = 0; y < 2; y++) {
      g2.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5';
      g2.fillRect(x * 8, y * 8, 8, 8);
    }
  const lineTex = new THREE.CanvasTexture(cv);
  lineTex.colorSpace = THREE.SRGBColorSpace;
  lineTex.magFilter = THREE.NearestFilter;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 1.6), new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.09;
  line.receiveShadow = true;
  group.add(line);
  return group;
}

/** Chevron boards on the outside of tight corners and marker posts along the road. */
export function buildRoadside(track: TrackPath, field: TerrainField, map: MapDef, notes: Pacenote[]): THREE.Group {
  const group = new THREE.Group();
  const hw = track.halfWidth;
  const rng = mulberry32(map.seed + 5);

  // Chevrons
  const chevGeo = new THREE.PlaneGeometry(2.4, 1.2);
  const chevMat = new THREE.MeshStandardMaterial({ map: chevronTexture(), emissive: '#ffd400', emissiveIntensity: map.atmosphere.night ? 0.6 : 0.05, side: THREE.DoubleSide });
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6);
  const postMat = new THREE.MeshStandardMaterial({ color: '#333', metalness: 0.5, roughness: 0.5 });
  for (const note of notes) {
    if (note.severity > 3) continue;
    const side = note.dir === 'left' ? 1 : -1; // outside of the corner
    const count = Math.max(2, Math.round(note.length / 18));
    for (let k = 0; k < count; k++) {
      const along = note.at + (note.length * (k + 0.5)) / count;
      const p = track.pointAt(along, side * (hw + 3.2));
      const board = new THREE.Group();
      const b = new THREE.Mesh(chevGeo, chevMat);
      b.position.y = 1.5;
      // Arrow should point in the turn direction (texture points right).
      b.scale.x = note.dir === 'left' ? -1 : 1;
      board.add(b);
      for (const s of [-0.8, 0.8]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(s, 0.7, 0);
        board.add(post);
      }
      board.position.set(p.x, field.heightAt(p.x, p.z), p.z);
      board.rotation.y = p.heading + Math.PI;
      group.add(board);
    }
  }

  // Marker posts (snow poles in winter, reflector posts elsewhere).
  const tall = map.surface.kind === 'snow';
  const spacing = tall ? 22 : 40;
  const count = Math.floor(track.length / spacing) * 2;
  const pg = new THREE.CylinderGeometry(0.05, 0.06, tall ? 2.4 : 1.1, 6);
  pg.translate(0, tall ? 1.2 : 0.55, 0);
  const pm = new THREE.MeshStandardMaterial({ color: tall ? '#e23a2e' : '#f2f2f2', roughness: 0.6 });
  const posts = new THREE.InstancedMesh(pg, pm, count);
  const capG = new THREE.BoxGeometry(0.14, 0.18, 0.14);
  capG.translate(0, tall ? 2.35 : 1.0, 0);
  const caps = new THREE.InstancedMesh(capG, new THREE.MeshStandardMaterial({ color: '#ff9a1f', emissive: '#ff7a00', emissiveIntensity: map.atmosphere.night ? 2.5 : 0.2 }), count);
  const m = new THREE.Matrix4();
  let i = 0;
  for (let along = 5; along < track.length && i < count; along += spacing) {
    for (const side of [-1, 1]) {
      const p = track.pointAt(along + rng() * 3, side * (hw + 2.2 + rng() * 0.6));
      m.makeTranslation(p.x, field.heightAt(p.x, p.z), p.z);
      posts.setMatrixAt(i, m);
      caps.setMatrixAt(i, m);
      i++;
    }
  }
  posts.count = caps.count = i;
  posts.castShadow = true;
  group.add(posts, caps);
  return group;
}
