# Adding a stage

A stage is **pure data** (`MapDef`, see `src/game/maps/types.ts`). In most cases no other code changes.

## 1. Create the file

`src/game/maps/<id>.ts`:

```ts
import type { MapDef } from './types';

export const highlands: MapDef = {
  id: 'highlands',               // stable! used for best-time/ghost storage keys
  name: 'Highland Moor',         // first word is rendered with the accent gradient in the menu
  region: 'Cairngorms · Scotland',
  tagline: 'Wet gravel across heather moors under racing clouds.',
  accent: ['#22d3ee', '#a3e635'], // UI gradient + gantry/tape colour
  difficulty: 3,
  laps: 2,
  seed: 5150,                    // change → completely different layout
  surface: { kind: 'gravel', grip: 0.66, offroadGrip: 0.45, offroadDrag: 1.0, spray: '#8f8a7a' },
  track: { radius: 350, controlPoints: 14, wobble: 0.36, stretch: [1.1, 1], halfWidth: 5, elevation: 30, hills: 4 },
  terrain: { amplitude: 9, frequency: 0.007, valley: 120, colors: { low: '#5b6b3a', high: '#6e5a6b', accent: '#8a6f9a' } },
  atmosphere: { /* copy from the closest existing map and adjust */ },
  road: { base: '#7c776a', grain: '#9c9686', roughness: 0.95 },
  props: 'countryside',
  weather: 'none',
  carColor: '#0ea5e9',
};
```

## 2. Register

Add it to `MAPS` in `src/game/maps/index.ts`. The menu, cards (with track-outline SVG), records and tests pick it
up automatically.

## 3. Guidelines

- **Track**: `wobble` 0.25–0.4 and 11–16 control points give good rally variety. Higher wobble → tighter
  hairpins but more retries/self-intersection. `halfWidth` 5 (narrow gravel) – 7 (city boulevards).
- **Grip**: tarmac 1.0, asphalt 1.05, dirt ~0.74, gravel ~0.7, snow ~0.56. Off-road grip/drag punish cutting.
- **Lighting budget**: day exposure 0.55–0.65, `sunIntensity` 2–2.6, `hemiIntensity` 0.5–0.6,
  `mieCoefficient × turbidity / 2` ≤ ~0.03. Night maps: negative `sunElevation`, `night: true`
  (car headlight + stronger emissives), bloom 0.7–1.1.
- **Fog**: `fogDensity` 0.001–0.0022. It hides the terrain edge; the distant mountain ring is fog-free and
  pre-tinted toward `fogColor`.
- **Mountains**: `atmosphere.mountains` is the ring height (m); `terrain.peakLine` + `colors.peak` adds snow caps.
- **Weather**: `snow`, `dust`, `pollen` (and `rain`, which has particles but no wet-road shading yet).

## 4. New scenery style (optional)

Add a value to `PropSet` in `types.ts` and a `case` in `buildProps` (`src/game/env/Props.ts`). Build geometry
from primitives with `tint()`/`jitter()`/`merge()`, then `scatter({...})` with a `collider` radius for anything
solid. Scale counts with `density`.

## 5. Verify

```bash
npm run check                      # determinism, no self-intersection, pacenotes for every map
npm run build && npm run smoke -- highlands
```

Open `smoke-out/highlands-menu.png` and `smoke-out/highlands-race.png`. The car must be clearly visible, the road
readable, no whiteout.
