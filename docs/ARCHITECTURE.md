# Architecture

## Frame lifecycle

```
requestAnimationFrame (renderer.setAnimationLoop)
 └─ Game.frame()
     ├─ edge actions (pause / camera)
     ├─ Input.update(dt)               keyboard + gamepad + touch → CarInput
     ├─ state machine
     │   countdown → racing → finished    (paused freezes simulation, still renders)
     ├─ fixed-step physics @120 Hz  (Game.physicsStep)
     │   ├─ TrackPath.nearest (windowed, O(60))   → lateral / along / road height
     │   ├─ World.surfaceAt                       → grip/drag (road vs off-road, airborne)
     │   ├─ CarPhysics.step                       → XZ motion, yaw, slip, rpm/gear
     │   ├─ Colliders.query + collideCircle       → trees, rocks, buildings, lamps
     │   ├─ soft boundary (halfWidth + 48 m)
     │   └─ vertical: follow ground / airborne parabola / landing shake
     ├─ syncCarTransform: 4 wheel ground samples → pitch & roll
     ├─ updateRace: RaceManager events, ghost record/playback, wrong-way, co-driver, HUD feed
     ├─ updateEffects: CarModel.animate, audio params, wheel spray emission
     ├─ ChaseCamera.update / showroom orbit
     ├─ Atmosphere/Weather/Spray updates
     └─ PostFX.render (or plain render on "low")
```

## Stage generation pipeline (World constructor)

1. `TrackPath.generate(def.track, seed)` — random control points on a perturbed ellipse → centripetal
   Catmull-Rom → ~2 m spaced samples. Elevation from periodic noise on a circle (seamless loop), smoothed.
   Retries with derived seeds until `minSeparation() ≥ 2·halfWidth + 14`. Start line rotated to the straightest
   window.
2. `TerrainField` — grid (160–320² by quality). Per vertex: nearest road sample + IDW of road heights +
   fBm + ridged "valley walls" rising with distance, blended down to `roadY − 0.3` near the road.
3. `buildPacenotes` — smoothed curvature → corner segments → severity by min radius; crest flag from elevation
   second derivative.
4. Meshes: terrain (vertex colours by slope/noise/height + tiling detail map), road ribbon + shoulders,
   start gantry, chevrons on corners ≤ 3, marker posts.
5. `buildProps` — instanced scatter per `PropSet`, colliders registered for solid objects; city = merged
   building mesh with world-scaled window UVs + neon + lamps.
6. `buildAtmosphere` — Sky + PMREM env map, sun (shadow camera follows the car), hemisphere, FogExp2,
   fog-free distant mountain ring + ground disc, optional stars/aurora.
7. `Weather` and `SprayParticles` point systems.

Generation is synchronous (~0.3–1 s on desktop); `Game.loadMap` shows the loading overlay first and uses a
token to drop stale loads when the player flips through stages quickly.

## Persistence (`core/storage.ts`)

`localStorage` keys prefixed `driftline.v1.`:
- `settings` — quality, volume, music, co-driver voice, units, camera, ghost, last map
- `best.<mapId>` — `BestRecord` (best lap, live-delta profile every 10 m, sector splits, best stage time)
- `ghost.<mapId>` — best-lap ghost frames `[x, y, z, heading]` at 15 Hz

Bump the prefix if the formats change incompatibly.

## PWA

- `public/manifest.webmanifest` — fullscreen landscape, SVG + PNG + maskable icons.
- `public/sw.js` — template; `scripts/build-sw.mjs` injects every file in `dist/` plus a content hash as the
  cache version. Install precaches the full app → fully offline after first load. Navigations are
  network-first (fresh deploys), assets cache-first. Old caches are deleted on activate.
- Registered only in production (`import.meta.env.PROD`).

## Quality profiles (`World.ts`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| max pixel ratio | 1 | 1.25 | 1.75 | 2 |
| shadow map | off | 1024 | 2048 | 4096 |
| MSAA samples | 0 | 2 | 4 | 4 |
| post FX / bloom | off | on | on | on |
| prop density | 0.35 | 0.65 | 1 | 1.4 |
| volumetric clouds | off | on | on | on |
| terrain grid | 160 | 200 | 256 | 320 |

Dynamic resolution (`Game.adaptResolution`) further scales pixel ratio between 0.6 and the profile max.
