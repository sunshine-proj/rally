/** Assembles a playable stage (track, terrain, scenery, atmosphere) from a MapDef. */
import * as THREE from 'three';
import type { Quality } from '../core/storage';
import type { SurfaceSample } from './car/CarPhysics';
import { buildAtmosphere, type Atmosphere } from './env/Atmosphere';
import { SprayParticles, Weather } from './env/Particles';
import { buildProps } from './env/Props';
import type { MapDef } from './maps/types';
import { Colliders } from './track/Colliders';
import { buildPacenotes, type Pacenote } from './track/Pacenotes';
import { TerrainField } from './track/TerrainField';
import { buildRoad, buildRoadside, buildStartGantry, buildTerrain } from './track/TrackMesh';
import { TrackPath, type NearestResult } from './track/TrackPath';

export interface QualityProfile {
  maxPixelRatio: number;
  shadowMap: number;
  msaa: number;
  bloom: boolean;
  density: number;
  clouds: boolean;
  terrainSegments: number;
  post: boolean;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  low: { maxPixelRatio: 1, shadowMap: 0, msaa: 0, bloom: false, density: 0.35, clouds: false, terrainSegments: 160, post: false },
  medium: { maxPixelRatio: 1.25, shadowMap: 1024, msaa: 2, bloom: true, density: 0.65, clouds: true, terrainSegments: 200, post: true },
  high: { maxPixelRatio: 1.75, shadowMap: 2048, msaa: 4, bloom: true, density: 1, clouds: true, terrainSegments: 256, post: true },
  ultra: { maxPixelRatio: 2, shadowMap: 4096, msaa: 4, bloom: true, density: 1.4, clouds: true, terrainSegments: 320, post: true },
};

export class World {
  readonly group = new THREE.Group();
  readonly track: TrackPath;
  readonly field: TerrainField;
  readonly notes: Pacenote[];
  readonly colliders = new Colliders();
  readonly atmosphere: Atmosphere;
  readonly weather: Weather;
  readonly spray: SprayParticles;

  constructor(
    readonly map: MapDef,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    q: QualityProfile,
  ) {
    this.track = TrackPath.generate(map.track, map.seed);
    this.field = new TerrainField(this.track, map.terrain, map.seed, q.terrainSegments);
    this.notes = buildPacenotes(this.track);

    this.group.add(buildTerrain(this.field, map));
    this.group.add(buildRoad(this.track, map));
    this.group.add(buildStartGantry(this.track, map));
    this.group.add(buildRoadside(this.track, this.field, map, this.notes));
    this.group.add(buildProps(map, this.track, this.field, this.colliders, q.density).group);

    this.atmosphere = buildAtmosphere(map, this.field, renderer, scene, q.shadowMap, q.clouds);
    this.group.add(this.atmosphere.group);
    scene.environment = this.atmosphere.envMap;
    // The Preetham sky is very bright in linear HDR; keep image-based light subtle.
    scene.environmentIntensity = map.atmosphere.night ? 0.6 : 0.45;

    this.weather = new Weather(map.weather, q.density);
    if (this.weather.points) this.group.add(this.weather.points);
    this.spray = new SprayParticles(map.surface.spray);
    this.group.add(this.spray.points);
  }

  /** Ground height under (x, z): road surface when on the ribbon, terrain grid otherwise. */
  groundHeight(x: number, z: number, near: NearestResult): number {
    const hw = this.track.halfWidth;
    const lat = Math.abs(near.lateral);
    if (lat <= hw) return near.y + 0.04;
    const terrain = this.field.heightAt(x, z);
    if (lat <= hw + 1.7) {
      // Shoulder: slopes from road edge down to terrain.
      const t = (lat - hw) / 1.7;
      return Math.max(terrain, near.y + 0.04 - t * 0.36);
    }
    return terrain;
  }

  surfaceAt(near: NearestResult): SurfaceSample {
    const s = this.map.surface;
    const onRoad = Math.abs(near.lateral) <= this.track.halfWidth + 0.4;
    return onRoad ? { grip: s.grip, drag: 0, onRoad } : { grip: s.offroadGrip, drag: s.offroadDrag, onRoad };
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    this.atmosphere.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    scene.environment = null;
    scene.fog = null;
  }
}
