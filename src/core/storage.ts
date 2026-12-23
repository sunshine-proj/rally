/** Versioned localStorage persistence for settings, best times and ghosts. */
import type { BestRecord } from '../game/RaceManager';

const PREFIX = 'driftline.v1.';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type CameraMode = 'chase' | 'far' | 'hood';
export type Units = 'kmh' | 'mph';

export interface Settings {
  quality: Quality;
  volume: number; // 0..1
  /** Keyboard/arrow-key steering sensitivity 0.1..1. */
  steerSensitivity: number;
  music: boolean;
  codriverVoice: boolean;
  units: Units;
  camera: CameraMode;
  ghost: boolean;
  lastMap: string;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high',
  volume: 0.7,
  steerSensitivity: 0.5,
  music: true,
  codriverVoice: true,
  units: 'kmh',
  camera: 'chase',
  ghost: true,
  lastMap: 'alpine',
};

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota or private mode — non-fatal */
  }
}

export function loadSettings(): Settings {
  return { ...DEFAULT_SETTINGS, ...(read<Partial<Settings>>('settings') ?? {}) };
}

export function saveSettings(s: Settings): void {
  write('settings', s);
}

export function loadBest(mapId: string): BestRecord | null {
  return read<BestRecord>('best.' + mapId);
}

export function saveBest(mapId: string, rec: BestRecord): void {
  write('best.' + mapId, rec);
}

/** Ghost = flattened [x, y, z, heading] samples at GHOST_HZ for the best lap. */
export const GHOST_HZ = 15;

export function loadGhost(mapId: string): number[] | null {
  return read<number[]>('ghost.' + mapId);
}

export function saveGhost(mapId: string, frames: number[]): void {
  write('ghost.' + mapId, frames.map((v) => Math.round(v * 100) / 100));
}
