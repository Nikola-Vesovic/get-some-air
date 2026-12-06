# Obstacles: what they mean, how they look, how to beat them

The game tells one story: the same developer living through two eras of software development.

- **Stage 1, "the old way":** he does everything by hand, alone, in an 80s office.
- **Stage 2, "the new era with Air":** he commands a squadron of AI agents.

Every obstacle is a real developer pain. The way you beat it is chosen to match what it means.
All timing and tuning values live in [`src/app/game/config.ts`](../src/app/game/config.ts).

---

## Stage 1: "The Old Way" (0–42 s, on foot)

Code: `KINDS` in [`stage1-ground.ts`](../src/app/game/scenes/stage1-ground.ts); pixel art in
[`retro/actors.ts`](../src/app/game/retro/actors.ts).

**The world:**
- An 80s office corridor in chunky 8-bit pixels, with beige walls, wood panelling, a chequered floor and fluorescent lights.
- Old technology and old habits, before modern tools.
- Every obstacle carries a sign with its name. The colour of the sign's top bar tells you the action: **amber = tap**, **red = swipe ← →**, **blue = swipe ↑**.

### The characters

- **The developer:** glasses, mustache, sweater vest, a mug of coffee in one hand and a rolled-up printout in the other.
  - **Stands for:** the player, a regular developer doing everything himself.
  - **Detail:** the coffee is his energy and patience. Every time he trips, it splashes out. The Flight Log counts the spilled cups as the cost of the old way.
- **The giant bug:** a huge beetle with angry eyes and clacking jaws, filling the bottom of the screen.
  - **Stands for:** all the bugs, deadlines and technical debt piling up behind you. You're always running from it, never beating it.
  - **Detail:** every hit brings it closer. At the end it is right on his heels as he leaps through the exit doors.

### The obstacles

| Obstacle | How it looks | What it symbolizes | How to beat it | Why this action |
| --- | --- | --- | --- | --- |
| **BUG** | A small beetle wiggling on the floor | A single bug in your code | **Tap** once to squash it (+100 × momentum) | One bug is small enough to fix by hand, so you smash it. |
| **MANUAL TESTS** | A perforated dot-matrix printout | Testing by clicking through everything yourself | **Tap** once to smash it (+100 × momentum) | It's tedious busywork you push through by hand. |
| **MERGE CONFLICT** | Two filing cabinets jammed into each other across two lanes, papers flying | Two branches that changed the same code and now collide | **Swipe ← →** into the free lane | You can't smash or jump a collision. You step around it. |
| **LEGACY CODE** | A tower of three old wooden cabinets, taller than a jump | Old code nobody dares to touch | **Swipe ← →** to another lane | Too big to smash and too tall to jump: everyone works around it. |
| **NULL** | A black hole in the floor | A null reference: you expect something and there's nothing | **Swipe ↑** to jump over it (or change lane) | Step on "nothing" and you fall in. |
| **SPAGHETTI CODE** | A tangle of red cables across two lanes | Tangled, unreadable code | **Swipe ↑** to jump over it (or take the free lane) | You can't untangle it now, so you hop over and hope you don't trip. |
| **MEETING** | A flip chart on an easel with a bar chart | A meeting that breaks your focus | **Swipe ← →** to another lane | You can't smash a meeting or jump over it. The only way is to avoid it. |

**Notes:**
- **Hitting an obstacle:** the developer trips, the coffee splashes ("SPLASH!"), momentum drops and the giant bug gets closer. Passing one gives +40 × momentum.
- **Meeting:** never explained. Players figure it out alone, which makes it a small joke on its own.

### How Stage 1 unfolds

1. **0–2 s, boot screen:** a home computer types `RUN`. The game literally starts like an 80s program.
2. **2–3.6 s, "THE OLD WAY":** the title of the era.
3. **3.6–20.4 s, three lessons.** Each card shows only the action over empty lanes, then two slow practice obstacles come down your lane, one after the other:
   - **TAP TO SMASH** (+100 POINTS PER SMASH!): bug, then manual tests.
   - **SWIPE ← → TO DODGE:** merge conflict, then legacy code.
   - **SWIPE ↑ TO JUMP:** null, then spaghetti code.
4. **20.4–36.4 s, "ALL TOGETHER!":** everything mixed, faster and faster. The meeting shows up here for the first time.
5. **About 39–42 s, the escape:** the corridor clears. The giant bug lunges and roars, the developer looks back and sprints. The exit doors with an amber dot-matrix **Air** sign open, and he leaps through.
6. **42–45.3 s, the remaster:**
   - The pixel office shatters into tiles.
   - The Air sign's LED dots fly up and form a giant AIR logo.
   - The world sharpens from pixels into HD and the music turns from chiptune into a modern track.
   - The logo's dots pour down into a jet and the first agent, Junie: *"WE'RE UP IN THE AIR NOW!"*
   - **Symbolism:** Air is the door out of the old way of working.

---

## Stage 2: "In the Air" (45.3–125 s, flying with agents)

Code: [`stage2-air.ts`](../src/app/game/scenes/stage2-air.ts); craft and agent badges in
[`craft.ts`](../src/app/game/craft.ts) and [`agent-logos.ts`](../src/app/game/agent-logos.ts).

**The world:**
- A bright, clean HD sky with soft clouds and five lanes.
- The same developer is now the pilot (his portrait is in the HUD, coffee safely in the mug). He leads and the agents do the heavy lifting.
- Small problems are shot down automatically by the squadron. The player makes the decisions: where to fly, what to approve, what to hand off.

### Your side

| Element | How it looks | What it symbolizes |
| --- | --- | --- |
| **Lead jet** | A black jet in your IDE's colour (chosen on the start screen) | You, the developer, piloting with Air |
| **Wingmen** | Round badges with the agent's logo: Junie, Claude, Codex, Copilot | The AI agents running in Air, working in parallel next to you |
| **Bolts** | Thin coloured lines, one colour per agent | The agents working on their own, clearing small problems without being asked |
| **Production Stability** | The bar at the top | The health of your product. If it reaches zero, it's an Emergency Landing. |
| **Combo** | The pink "x2 / x4 / x8" pill | A streak of good decisions |

### The obstacles and events

| Obstacle / event | How it looks | What it symbolizes | How to handle it | Reward / penalty |
| --- | --- | --- | --- | --- |
| **Bug** | Small red beetles flying down | Everyday bugs, now small: the giant one from Stage 1 broken into pieces the agents can handle | Shot down automatically. Steer so the squadron covers them, but don't fly into one. | +50. A collision costs −20 % stability. |
| **Lint** | Yellow zig-zag squiggles, like an editor's underline | Style warnings and code smells | Shot down automatically. Don't touch them. | +30. A collision costs −20 %. |
| **Refactor** | A stack of tilted purple cards with `{ }` (tougher; more common from peak traffic) | A big refactoring job | Keep the squadron on it until it breaks. Don't touch it. | +120. A collision costs −20 %. |
| **Epic** | A big black card with amber hazard stripes and a name from Stage 1 (first LEGACY CODE, then MANUAL TESTS, then BOILERPLATE, MERGE CONFLICT, SPAGHETTI CODE, BIG MIGRATION, FLAKY TESTS) | A big task that used to block you on foot | **Tap directly on it 3 times.** Every tap cracks it where your finger lands and the squadron beams it. The dots show the taps left. | +1500. If it reaches you: −15 % (MISSED EPIC). |
| **Code review** | Everything else clears. The 5 lanes light up green (**APPROVE**) or red (**REVERT**), a card at the top shows an agent's code change, and a review line sweeps down. | Reviewing what an agent wrote. The agents do the work, but you stay in charge of what ships. | Read the change. **Safe → fly into a green lane. Risky → fly into a red lane.** | See "Review outcomes" below. |
| **Agent pod** | A big badge with only the agent's logo and a "+" | Adding another agent to your workspace | Fly through it. The agent joins as a wingman ("+ CLAUDE JOINED"). A missed pod comes back. | +250 and more firepower |
| **Feature core** | A teal gem | A finished feature delivered to users | Fly through it | +500, +5 % stability |
| **Production release gate** | A huge black panel across the screen with hazard stripes and server-rack bars. Traffic keeps flying down over it. | Shipping to production, the final boss | **Tap it 6 times.** Each tap spreads long cracks across the gate until it breaks. | RELEASE SHIPPED +5000. If it reaches you: RELEASE BLOCKED. |
| **Kodee** (~81 s) | Kodee, the Kotlin mascot, on a white card: *"GET SOME AIR!"* | JetBrains cheering you on | Nothing to do. A fresh swarm comes right after. | — |

**Review outcomes:**
- **Approve a safe change:** CLEAN MERGE, +1000, +10 % stability, combo goes up, and a shockwave clears nearby hazards.
- **Revert a risky change:** SHARP REVIEWER, +1200.
- **Approve a risky change:** TURBULENCE, −25 % stability, combo halved, screen shake.
- **Revert a safe change:** no points, combo reset.

**Code changes shown at a review:**
- **Safe, so approve:** `+ user?.name ?: "guest"`, `+ tests pass ✓`, `~ refactor: extract fn`, `+ null check added`, `- unused import`, `+ docs: update README`, `~ rename: clearer var`, `+ retry with backoff`.
- **Risky, so revert:** `rm -rf /`, `null.run()`, `API_KEY leaked`, `- if (!auth) return`, `DROP TABLE users;`, `while (true) {}`, `catch (e) {}`, `@Disabled all tests`.

### How the two stages mirror each other

| On foot (old way) | In the air (with Air) |
| --- | --- |
| One giant bug chasing you | Many small bugs the agents shoot down automatically |
| You smash every obstacle by hand | Agents work in parallel; you only decide and delegate |
| LEGACY CODE, MANUAL TESTS, MERGE CONFLICT, SPAGHETTI CODE block your path | The same names come back as epics you crack open with a few taps |
| You run alone | Junie, Claude, Codex and Copilot fly with you |
| Coffee spills on every mistake | The pilot's coffee stays in the mug |
| Survive the corridor | Ship the release |

### How Stage 2 unfolds

| Time | What happens |
| --- | --- |
| 45.3 s | SQUADRON ONLINE. Junie is your first wingman, with a short grace shield. |
| 47.3 / 50.3 / 60.3 s | Agent pods (Claude, Codex, Copilot) |
| 54.8 / 66.5 / 78 / 90 / 101.5 s | Code reviews (1 s warning, then a 2.9 s sweep). A review waits while an epic or a pod is still on screen. |
| 59.3 s | Epics start, about every 6 s, kept away from reviews |
| 60 s | Feature cores start |
| 80 s | PEAK TRAFFIC |
| 81 s | Kodee: "GET SOME AIR!" |
| 111 s | Sprint |
| 112 → 123.5 s | Production release gate |
| 125 s | The end, then the Flight Log |

---

## Adding something new

- **A Stage 1 obstacle:**
  1. Add it to `ObstacleKind`, `KINDS` and `DEBRIS` in `stage1-ground.ts`.
  2. Draw it in `drawObstacle`, with a sprite in `retro/actors.ts`.
  3. To teach it, add it to a `TUTORIAL` step. Otherwise it only appears in the mixed part. Add it to `LATE_KINDS` if it should first come down the player's lane.
- **A code change for reviews:** add it to `CLEAN_DIFFS` or `RISKY_DIFFS`.
- **An epic name:** add it to `EPIC_LABELS`.
- **A Stage 2 hazard:** add its HP to `hazardHp` in the config and its size to `HAZARD_SIZE`, then add a draw branch and an entry in the wave spawner's pool.
