---
description: Scaffold, register, test and visually verify a new rally stage
argument-hint: <stage name and vibe, e.g. "Scottish Highlands, wet gravel, misty dusk">
---

Add a new stage to Driftline Rally: $ARGUMENTS

Follow `docs/ADDING_A_MAP.md` exactly:

1. Create `src/game/maps/<id>.ts` exporting a `MapDef`. Start from the closest existing map, pick a fresh `seed`,
   and choose surface grip, track shape, terrain palette, atmosphere and weather that match the brief.
   Respect the lighting budget in AGENTS.md (exposure / sun / mie limits).
2. Reuse an existing `PropSet` if it fits. Only if the brief needs new scenery, add a PropSet case in
   `src/game/env/Props.ts` (instanced, vertex-coloured, density-scaled, colliders for solid props).
3. Register it in `src/game/maps/index.ts` (menu order).
4. `npm run check` — the track tests automatically cover every registered map (determinism,
   no self-intersection, pacenotes). If the loop self-intersects, lower `wobble` or change `seed`.
5. `npm run build && npm run smoke -- <id>` and Read `smoke-out/<id>-menu.png` and `smoke-out/<id>-race.png`.
   Iterate on colours/exposure/fog until it looks intentional and readable (car clearly visible, no whiteout,
   road distinguishable from terrain).
6. Report what you built with the two screenshots' observations.
