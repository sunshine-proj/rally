# Driftline Rally

A procedural **3D rally time-attack game** that runs in the browser and installs as a **PWA**.
Built with Three.js, TypeScript and Vite — every track, tree, car, texture and sound is generated in code.

**Stages:** Alpine Pass · Nordic Winter · Savanna Run (Kenya) · LA Nightfall · Latvian Countryside

## Features

- Seeded procedural loops with elevation, crests and co-driver **pacenotes** (HUD + voice)
- Arcade rally handling: grip per surface, handbrake drifts, power-oversteer, airtime, collisions
- Time attack with sectors, live delta and a **ghost** of your best lap; records saved locally
- Modern visuals: physically based sky with volumetric clouds, aurora, neon city at night, bloom,
  speed-reactive lens effects, weather and wheel-spray particles, dynamic resolution
- Synthesized engine, surface, skid and backfire audio; generative synthwave menu music
- Keyboard, gamepad and touch controls; installable and fully **offline**

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # typecheck + tests + production build
npm run preview    # serve dist/ (service worker active)
```

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Throttle / brake | W / S, ↑ / ↓ | RT / LT | GAS / BRAKE |
| Steer | A / D, ← / → | Left stick | ◀ ▶ |
| Handbrake | Space | A / B | HAND |
| Reset car | R | Y | — |
| Camera | C | X | — |
| Pause | Esc / P | Start | ❚❚ |

## Docs

- [AGENTS.md](AGENTS.md) — conventions and workflow for AI agents and contributors (start here)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — frame loop, generation pipeline, persistence, PWA
- [docs/ADDING_A_MAP.md](docs/ADDING_A_MAP.md) — add a stage in one data file
- [docs/AGENT_TESTING.md](docs/AGENT_TESTING.md) — unit, type and headless visual testing
- [docs/ROADMAP.md](docs/ROADMAP.md)
