# CLAUDE.md

@AGENTS.md

## Claude Code specifics

- Project slash commands live in `.claude/commands/`:
  - `/add-map <name and vibe>` — scaffold, register, test and visually verify a new stage.
  - `/smoke [mapId…]` — build, run the headless smoke test and review the screenshots.
  - `/tune-handling <what feels wrong>` — iterate on CarPhysics with tests.
- Subagent `visual-qa` (`.claude/agents/visual-qa.md`) builds, screenshots every map and reports visual
  regressions. Use it after rendering/lighting/UI changes when asked for a thorough check.
- Screenshots: read the PNGs in `smoke-out/` with the Read tool — they are the only way to see the game.
- `.claude/settings.json` pre-allows the routine npm/node/git read commands used here.
