# Obstacles and how to beat them

A reference for adding or tuning obstacles. All timing and tuning values live in
[`src/app/game/config.ts`](../src/app/game/config.ts).

## Stage 1: "The Old Way" (0–32 s, on foot)

Defined in `KINDS` in [`stage1-ground.ts`](../src/app/game/scenes/stage1-ground.ts). The colour of the
sign tells you what to do: **amber = tap (smash)**, **red = swipe ← → (dodge)**, **blue = swipe ↑ (jump)**.
Each one represents a real pain of working without the right tools.

| Obstacle | Looks like | Stands for | How to beat it | Tutorial |
| --- | --- | --- | --- | --- |
| **BUG** | A wiggling beetle on the floor | A bug in your code | **Tap** once to squash it (+100 × momentum). You can also jump it. | Lesson 1 (smash) |
| **MANUAL TESTS** | A perforated dot-matrix printout | Running tests by hand | **Tap** twice to smash (+100 × momentum). You can also jump it. | Lesson 1 (smash) |
| **MERGE CONFLICT** | Two filing cabinets jammed into each other across 2 lanes, papers flying | Two branches changing the same code | **Swipe ← →** into the free lane | Lesson 2 (dodge) |
| **LEGACY CODE** | A tall stack of old machines | Old code nobody dares to touch | **Swipe ← →** to another lane. Too big to smash or jump. | Lesson 2 (dodge) |
| **NULL** | A black hole in the floor | A null pointer, falling into nothing | **Swipe ↑** to jump over it (or change lane) | Lesson 3 (jump) |
| **SPAGHETTI CODE** | A tangle of red cables across 2 lanes | Tangled, unreadable code | **Swipe ↑** to jump over it (or take the free lane) | Lesson 3 (jump) |
| **BOILERPLATE** | A pile of taped copy-paste boxes | Code you write again and again | **Tap** twice to smash, or jump it | Not taught. It first appears in the mixed part. |
| **MEETING** | A flip chart on an easel | A meeting that breaks your flow | **Swipe ← →** to another lane. You can't smash or jump it. | **Never.** Players figure it out alone. |

**When you hit an obstacle:** the developer trips, the coffee splashes (it counts toward
COFFEE SPILLED), momentum drops, and the giant bug behind you gets closer. Passing an obstacle
gives +40 × momentum.

**Timeline:**
- **0–2 s:** boot screen ("READY. RUN").
- **2–5.6 s:** "THE OLD WAY" title with the controls line.
- **5.6–22.4 s:** tutorial, three lessons of 5.6 s each. Each lesson shows its card over empty lanes for about 2 s, then sends two slow practice obstacles down your lane, one after the other, each with a floor hint.
- **22.4–29 s:** "ALL TOGETHER!". All 8 kinds come at random, faster and faster (speed 17 → 24), sometimes two at once. One lane always stays free.
- **24.6 s:** Kodee: "THAT'S THE DRIVE TO DEVELOP!"
- **30–32 s:** runway. The exit doors with the Air sign open.
- **32–35.5 s:** takeoff transition (the AIR logo).

**To add an obstacle:**
1. Add it to `ObstacleKind`, `KINDS` and `DEBRIS`.
2. Draw it in `drawObstacle`, using a sprite in `retro/actors.ts`.
3. To teach it, add it to a `TUTORIAL` step. Otherwise it only appears in the mixed part. Add it to `LATE_KINDS` if it should first come down the player's lane.

## Stage 2: "In the Air" (35.5–100 s, flying with agents)

Defined in [`stage2-air.ts`](../src/app/game/scenes/stage2-air.ts). The squadron fires on its own.
You **drag** to steer and **tap** epics.

| Obstacle / event | Looks like | Stands for | How to handle it | Reward / penalty |
| --- | --- | --- | --- | --- |
| **Bug** | Small flying beetles | Everyday bugs | Shot down automatically. Keep the squadron in their path, but don't touch them. | +50 each. A hit costs −20 % stability. |
| **Lint** | Yellow zig-zag squiggles | Style and lint warnings | Shot down automatically. Don't touch them. | +30 each. A hit costs −20 %. |
| **Refactor** | Stacked tilted blocks; tougher, and more common from peak traffic | Big refactors | Focus fire on them. Don't touch them. | +120. A hit costs −20 %. |
| **Epic** | A big card named after a Stage 1 obstacle: first LEGACY CODE, then MANUAL TESTS, then BOILERPLATE, MERGE CONFLICT, SPAGHETTI CODE, BIG MIGRATION, FLAKY TESTS | A big task you hand off to an agent | **Tap directly on it** to delegate it to an agent. | +1500. If it reaches the bottom: −15 % (MISSED EPIC). |
| **Code review** | Everything else clears. The 5 lanes light up **green (APPROVE)** or **red (REVERT)**, a card pinned at the top shows a code change, and a review line sweeps down. | Reviewing an agent's change | Read the change. **Safe → fly into a green lane. Risky → fly into a red lane.** | See the four outcomes below the table. |
| **Agent pod** | A badge with the agent's logo (Claude, Codex, Copilot) | Another agent joining your workspace | Fly through it to add that agent as a wingman. A missed pod comes back. | +250 and more firepower |
| **Feature core** | A glowing core (from ~50 s) | A finished feature | Fly through it | +500, +5 % stability |
| **Production release** | The final big gate (89 → 98.5 s) | Shipping to production | Tap it like an epic to ship | RELEASE SHIPPED +5000. Missed: RELEASE BLOCKED. |

**Code review outcomes:**
- **Approve a safe change:** CLEAN MERGE, +1000, +10 % stability, combo goes up.
- **Revert a risky change:** SHARP REVIEWER, +1200.
- **Approve a risky change:** TURBULENCE, −25 % stability, combo halved.
- **Revert a safe change:** no points, combo reset.

**Code changes shown at a review:**
- **Safe, so approve:** `+ user?.name ?: "guest"`, `+ tests pass ✓`, `~ refactor: extract fn`, `+ null check added`, `- unused import`, `+ docs: update README`, `~ rename: clearer var`, `+ retry with backoff`.
- **Risky, so revert:** `rm -rf /`, `null.run()`, `API_KEY leaked`, `- if (!auth) return`, `DROP TABLE users;`, `while (true) {}`, `catch (e) {}`, `@Disabled all tests`.

**Timeline:**
- **35.5 s:** SQUADRON ONLINE (Junie is your first wingman).
- **37.5 / 40.5 / 50.5 s:** agent pods (Claude, Codex, Copilot).
- **43.5 / 55 / 66.5 / 78 s:** code reviews. A review waits while an epic or a pod is still on screen.
- **49.5 s:** epics start, every ~7 s, kept away from reviews.
- **50 s:** feature cores start.
- **61.5 s:** PEAK TRAFFIC.
- **62.5 s:** Kodee: "GET SOME AIR!"
- **88 s:** sprint.
- **89 → 98.5 s:** production release.
- **100 s:** the end.

**To add something:**
- **A code change:** add it to `CLEAN_DIFFS` or `RISKY_DIFFS`.
- **An epic name:** add it to `EPIC_LABELS`.
- **A hazard:** add its HP to `hazardHp` in the config, then add a draw branch and an entry in the wave spawner's pool.
