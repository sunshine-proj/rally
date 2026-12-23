---
description: Iterate on car handling with tests as guard rails
argument-hint: <what feels wrong, e.g. "snow is too twitchy at high speed">
---

Handling feedback: $ARGUMENTS

1. Read `src/game/car/CarPhysics.ts` and the relevant map `surface` values in `src/game/maps/`.
2. Decide whether this is global (spec/constants) or per-surface (map `grip`, `offroadGrip`, `offroadDrag`).
3. Write or adjust a test in `tests/physics.test.ts` that captures the desired behaviour numerically
   (e.g. slip angle after N seconds of full lock at X m/s stays below Y).
4. Make the smallest change that satisfies it; keep all existing physics tests green (`npx vitest run tests/physics.test.ts`).
5. Run `npm run check`. Explain the change in driving terms (what the player will feel).
