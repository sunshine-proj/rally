# AGENTS.md — Driftline Rally

Guide for AI coding agents (Claude Code, Codex, Cursor, Copilot…) and humans working on this repo.
`CLAUDE.md` imports this file; keep this one canonical.

## What this is

A **3D car-rally time-attack PWA** built with **Three.js + TypeScript + Vite**. Five stages ship in v0.1:
Alpine Pass, Nordic Winter, Savanna Run (Kenya), LA Nightfall, Latvian Countryside.

**Everything is procedural** — tracks, terrain, scenery, car, textures, audio and music are generated in code
from a seeded `MapDef`. There are no binary game assets (only app icons in `public/icons`). Keep it that way
unless the user explicitly asks for assets.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server (no service worker in dev) |
| `npm run typecheck` | `tsc --noEmit`, strict mode |
| `npm test` | Vitest unit tests (pure logic, Node env, no browser) |
| `npm run build` | typecheck → Vite build → inject precache list into `dist/sw.js` |
| `npm run smoke [-- mapId…]` | Headless Chromium: loads each map, drives, saves screenshots to `smoke-out/`, fails on console errors. Needs `npm run build` first |
| `npm run check` | typecheck + test + build — **run before declaring work done** |

## Definition of done

1. `npm run check` passes.
2. For anything visual (rendering, lighting, materials, UI, a new map): `npm run build && npm run smoke -- <map>`
   and **look at the screenshots** in `smoke-out/`. Headless uses SwiftShader, so it is slow (low FPS) and
   timers advance slowly, but colours, exposure, layout and geometry are faithful.
3. New pure logic gets unit tests in `tests/`.

## Architecture (one-screen map)

```
src/
  main.ts               boot: settings → UI → Game wiring, SW registration, window.__driftline debug handle
  core/                 pure helpers: math (clamp/damp/rng/format), seeded noise, localStorage persistence
  game/
    Game.ts             renderer, state machine, fixed-step loop, race flow, HUD feed (talks to UI only via GameUI)
    World.ts            builds one stage from a MapDef; QUALITY profiles live here
    RaceManager.ts      PURE lap/sector timing, live delta, best records
    ChaseCamera.ts      chase/far/hood cams + menu showroom orbit
    PostFX.ts           composer: render(MSAA) → HDR clamp → bloom → lens (CA/vignette/grain/speed blur) → output
    car/CarPhysics.ts   PURE arcade rally handling (bicycle-model yaw + lateral grip decay = drifts)
    car/CarModel.ts     procedural car mesh, visual suspension, backfire flame, headlight
    track/TrackPath.ts  PURE seeded closed-loop spline, nearest-point queries, curvature
    track/TerrainField.ts PURE height grid — single source of truth for ground height (mesh + physics)
    track/Pacenotes.ts  PURE co-driver calls (1–6 + hairpin, long, over crest)
    track/Colliders.ts  PURE spatial hash of circle obstacles
    track/TrackMesh.ts  road ribbon, shoulders, terrain mesh, start gantry, chevrons, marker posts
    env/Atmosphere.ts   r188 Sky (Preetham + clouds), env map, sun/hemi light, fog, mountain ring, stars, aurora
    env/Props.ts        instanced scenery per PropSet (forests, savanna, city blocks, countryside)
    env/Particles.ts    wheel spray + ambient weather (snow/dust/pollen) point sprites
    env/textures.ts     CanvasTexture generators (road, detail, windows, banners, chevrons)
    maps/               MapDef data: one file per stage + index.ts registry
  audio/                WebAudio synth engine/skid/surface/music, Web Speech co-driver
  input/Input.ts        keyboard + gamepad + touch → CarInput, edge-triggered actions
  ui/                   DOM UI (menu, HUD, modals, touch controls), styles.css, icons
  pwa/registerSW.ts     production-only SW registration
public/                 manifest, sw.js template, icons
scripts/                build-sw.mjs (precache injection), smoke.mjs (headless visual test)
tests/                  vitest suites for pure modules
docs/                   ARCHITECTURE, ADDING_A_MAP, AGENT_TESTING, ROADMAP
```

## Conventions & invariants (read before touching game code)

- **Coordinates**: Y up. Car/track heading `h` means forward = `(sin h, cos h)` in XZ. Right vector of forward
  `(tx, tz)` is `(-tz, tx)`. Positive lateral = right. Positive curvature = **left** turn. Steering `+1` = right,
  which *decreases* heading. Object `rotation.y = heading` maps local +Z to forward.
- **Determinism**: all generation is seeded (`mulberry32`, `Noise2D`). Same `MapDef.seed` ⇒ identical stage on
  every device. Best times and ghosts depend on this — changing a map's `seed`/`track` params invalidates saved
  records for that map (bump the storage key or accept it).
- **Pure vs. rendering**: `core/`, `RaceManager`, `CarPhysics`, `TrackPath`, `TerrainField`, `Pacenotes`,
  `Colliders` must not import DOM or WebGL-only APIs (they import `three` math only). They are unit-tested in Node.
- **Game ↔ UI boundary**: `Game` never touches the DOM; it calls the `GameUI` interface. UI calls back through
  `UIActions` wired in `main.ts`.
- **Ground height**: always via `World.groundHeight()` (road surface on the ribbon, `TerrainField` grid elsewhere)
  so wheels match the visible mesh.
- **Geometry winding**: ribbons/terrain must be counter-clockwise seen from above (normals up). The road was once
  invisible because of this — if a surface disappears from above, check the index order.
- **Physics** runs at fixed 120 Hz (`FIXED_DT` in Game.ts). Don't put frame-rate-dependent logic in `physicsStep`.
- **Lighting budget** (learned the hard way): the Preetham sky is very bright in linear HDR.
  Day maps use exposure ≈ 0.55–0.65, sun ≈ 2–2.6, `scene.environmentIntensity` 0.45. Bloom threshold is 1.4 and an
  HDR clamp pass precedes bloom — otherwise a low sun whites out the screen. Emissives meant to glow use
  intensity ≥ 2.
- **Sky (three r188)**: `turbidity` is deprecated — we fold it into `mieCoefficient * turbidity / 2`. Clouds are
  built into `Sky` (`cloudCoverage`, animated via `time`). Keep `mieCoefficient * turbidity/2` ≲ 0.03.
- **Particles**: point sprites must fade near the camera and clamp `gl_PointSize`, or one particle at the lens
  fills the screen.
- **Performance**: target 60 fps on mid-range phones at `medium`. Use `InstancedMesh`/merged geometry for
  repeated props; no per-frame allocations in hot loops; scale counts by `QualityProfile.density`.
  `Game.adaptResolution()` lowers pixel ratio automatically when frames are slow.
- **Style**: TypeScript strict, ES modules, 2-space indent, no default exports, small focused modules, JSDoc on
  module headers. UI is plain DOM + CSS variables (`--a1/--a2` accent per map) — no framework.

## Common tasks

- **Add a stage** → `docs/ADDING_A_MAP.md` (data-only in most cases; new scenery style = new `PropSet`).
- **Tune handling** → `src/game/car/CarPhysics.ts` (`DEFAULT_SPEC`, grip/yaw constants) + per-map `surface`.
  Keep `tests/physics.test.ts` green; add a test for any behaviour you rely on.
- **Debug in a browser** → `window.__driftline.game` / `.ui` (e.g. `__driftline.game.loadMap('nordic')`,
  `__driftline.game.startRace()`). See `docs/AGENT_TESTING.md`.
- **PWA** → the SW precache list is injected at build time; no manual versioning needed. Test offline with
  `npm run build && npm run preview`, load once, then go offline in DevTools.

## Don'ts

- Don't add runtime network dependencies (CDNs, web fonts, analytics) — the game must work fully offline.
- Don't commit `dist/`, `smoke-out/` or `node_modules/`.
- Don't recreate a specific existing commercial game's names, liveries, tracks or branding.
- Don't loosen `tsconfig` strictness to make errors go away.
