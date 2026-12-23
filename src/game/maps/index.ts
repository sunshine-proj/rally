import type { MapDef } from './types';
import { alpine } from './alpine';
import { nordic } from './nordic';
import { africa } from './africa';
import { losAngeles } from './losangeles';
import { latvia } from './latvia';

/** Registry of all playable stages, in menu order. */
export const MAPS: readonly MapDef[] = [alpine, nordic, africa, losAngeles, latvia];

export function getMap(id: string): MapDef {
  return MAPS.find((m) => m.id === id) ?? MAPS[0];
}

export type { MapDef } from './types';
