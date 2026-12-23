---
description: Build, run the headless smoke test and review screenshots
argument-hint: "[mapId ...]"
---

1. Run `npm run build` then `npm run smoke -- $ARGUMENTS` (all maps when no arguments).
2. If it exits non-zero, report the console/page errors and fix the root cause.
3. Read every PNG it produced in `smoke-out/`. For each map check: car visible and correctly placed on the road,
   no whiteout/blackout, HUD readable and not overlapping, pacenote arrow direction matches the minimap,
   scenery present, no obvious z-fighting or missing surfaces.
4. Summarise findings per map; fix clear regressions you introduced.
