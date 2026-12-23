# Testing guide (for agents and humans)

## Layers

1. **Unit tests** (`npm test`, Vitest, Node): `TrackPath`, `TerrainField`, `Pacenotes`, `CarPhysics`,
   `RaceManager`, math helpers. Fast (<1 s). Every registered map is automatically tested for determinism,
   non-self-intersection, length sanity, nearest-point round-trip and pacenote generation.
2. **Type check** (`npm run typecheck`): strict TS incl. `noUnusedLocals/Parameters`.
3. **Smoke / visual** (`npm run build && npm run smoke [-- ids]`): `scripts/smoke.mjs` serves `dist/`, launches
   headless Chromium with SwiftShader WebGL, waits for the menu, then for each map: load → screenshot menu →
   start race → hold throttle, steer briefly → screenshot race. Fails on any `pageerror` or console error.

Screenshots: `smoke-out/<id>-menu.png`, `smoke-out/<id>-race.png` (override dir with `SMOKE_OUT`).
Browser: `$CHROME_PATH`, else Playwright's cached Chromium (`~/.cache/ms-playwright`), else system Chrome.
If none exists: `npx playwright install chromium`.

SwiftShader is software rendering: expect 2–10 FPS and slow in-game timers. Judge colour, exposure, layout,
geometry — not performance.

## Debug handle

`window.__driftline = { game, ui }` (always present). Useful from DevTools or `page.evaluate`:

```js
__driftline.game.loadMap('nordic')       // returns a Promise
__driftline.game.startRace()
__driftline.game.currentState            // 'loading' | 'menu' | 'countdown' | 'racing' | 'paused' | 'finished'
__driftline.game.world.spray.points.visible = false   // isolate layers when debugging visuals
__driftline.game.post.setBloom(0)
```

(`world`/`post` are TS-private but reachable in JS — fine for debugging, don't use them from app code.)

## Manual checklist before a release

- Keyboard, gamepad and touch (Chrome DevTools device mode) all drive the car.
- Every stage: finish 2 laps; results modal shows; best lap & ghost persist after reload.
- Pause via Esc and via tab switch; resume works; audio stops while paused.
- `npm run preview`: install prompt appears (Chromium), app works offline after one load.
- Quality presets switch without errors; `low` renders without post-processing.
