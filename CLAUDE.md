# CLAUDE.md — standing rules for The Missing

Read `DESIGN.md` before starting any milestone. When this file and DESIGN.md disagree, DESIGN.md §2 (Non-negotiable rules) wins.

## How we work

- Work **one milestone at a time** (DESIGN.md §9). Start each milestone in plan mode: propose a plan, wait for approval, then build.
- Every milestone ends with something runnable, passing tests, and a short summary of what was built and any open questions.
- Keep `docs/CASE_AUTHORING.md` up to date whenever you add a field, condition type, counter, behavior rule, generator or subsystem.
- If a requirement is unclear, ask. Don't invent game content.

## Engine rules

- **Cases are data only.** No character names, location names or case-specific logic in `engine/` or `ui/`. A case that needs new behavior means a new *generic* mechanism plus data.
- **Everything derives from the world event log.** No standalone clues.
- **Deterministic.** All randomness goes through the seeded RNG. Same seed + same actions = same state hash.
- **No hidden-field leaks.** The UI never reads `relevance`, `derivedFrom`, truth tables, counters or behavior rules. Enforce with types or lint.
- **Player state is separate from world state.**
- **Shared world rules.** Retention, request times, legal thresholds, travel times and reliability defaults live in `world-rules.json`. Cases override only with an in-world reason.
- **Namespaced ids** (`case-001:char.x`, `campaign:char.y`) from day one.
- **Volume, not contradiction.** Lots of accurate data; contradictions only from authored lies or honest mistakes, always resolvable.
- **The debrief hints, never spoils.** It names the kind of step the player missed, never the fact it would have revealed. No end-of-case story reveal.

## Case 001 bible

`docs/cases/case-001-bible.md` describes what the engine must eventually support. Read it to understand requirements.

- Don't put its characters, locations, events or text in `engine/`, `ui/` or engine test fixtures. Engine tests use the toy case in `cases/case-000/`.
- If a mechanism you're designing can't express something in the bible's evidence map, flag it as an engine gap and propose a generic fix.
- Exception: at milestone 3b, translate the bible's ground truth into `cases/case-001/` as data to stress-test the validators.

## Code style

- TypeScript strict mode. Zod schemas are the source of truth for data types.
- `engine/` has no DOM or React imports.
- Tests with Vitest: unit tests per module, plus consistency, solvability and determinism tests.
