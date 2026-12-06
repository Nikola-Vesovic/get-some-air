# Ground to Air: Squadron Command

A booth game of about two minutes (125 s max) for JetBrains career-fair stands. Visitors scan a QR code on the
booth monitor and play on their own phones, in portrait. One developer lives through two eras of
software development:

1. **The old way (0–42 s):** after a 2-second "READY. / RUN" home-computer boot screen, an 80s office drawn in real 8-bit pixels. A funny developer
   (glasses, mustache, sweater vest, coffee mug) runs from a giant bug and handles every
   obstacle by hand.
   - Every obstacle carries a sign naming a real developer problem: BUG, MANUAL TESTS,
     MERGE CONFLICT, LEGACY CODE, NULL, SPAGHETTI CODE, MEETING.
   - The sign's colour tells you what to do: amber = tap, red = swipe, blue = jump.
   - **Tutorial (3.6–20.4 s):** three lessons: tap to smash (bugs and manual tests, for
     points), swipe to dodge (merge conflicts and legacy code), swipe up to jump (nulls and
     spaghetti code). Each lesson card shows just the action over empty lanes, then sends two
     slow practice obstacles. Meetings are never explained.
   - **All together (20.4–36.4 s):** everything mixed, faster and faster.
   - Every hit spills his coffee; the Flight Log counts the cups.
   - After the last obstacle (about 39 s) the corridor clears, the developer sprints with the
     giant bug right behind him and leaps through the exit doors under the Air sign.
   - Every obstacle, what it means and how to beat it: [docs/OBSTACLES.md](docs/OBSTACLES.md).
2. **The remaster (42–45.3 s):** the corridor ends at exit doors under an amber dot-matrix
   Air sign.
   - The 8-bit office shatters into pixel tiles.
   - The sign's LED dots fly up and lock into a giant AIR logo, with a flash, light rays and
     shockwaves.
   - The sky sharpens from chunky pixels into HD and the music switches to the modern version.
   - The logo's dots stream down into your jet plus Junie: *"WE'RE UP IN THE AIR NOW!"*
3. **The new era, with Air (45.3–125 s):**
   - Fly a squadron of agents; Claude, Codex and Copilot join as pickups.
   - Code reviews take over the screen one at a time: everything else clears, the lanes light
     up green (approve) or red (revert), and you read the change and fly into the right colour.
   - Tap directly on epics to break them: every tap cracks them (3 taps; the final release gate takes 6). The first ones are the same LEGACY CODE and MANUAL TESTS you
     fought by hand.
   - Keep Production Stability above zero, then ship the release.
   - Around 81 s, Kodee (the only time it appears) cheers from a corner: *"GET SOME AIR!"*
   - The same developer is now the pilot (portrait in the HUD), and his coffee finally stays
     in the mug.

Crashing production ends the run early with an **Emergency Landing**. Each finished run gets a
Flight Log with:

- the player's booth rank;
- a pilot archetype, such as Squadron Leader or Eagle-Eyed Reviewer;
- a 1080×1350 flight card they can share;
- a challenge link for friends.

The booth monitor runs `/tv`, a live dashboard with:

- a radar of pilots in the air;
- takeoff banners and finish toasts;
- the top-10 leaderboard and airline (IDE) standings;
- the QR code.

## Requirements

- Node.js 20 or later (developed on Node 22) and npm.

## Quick start (development)

```bash
npm install
npm run dev
```

This starts two processes:

- **API and WebSocket server** on `:8787`, via `tsx watch server/index.ts`.
- **Angular dev server** on `:4200`, bound to `0.0.0.0` and proxying `/api` and `/ws` to `:8787`.

| What | URL |
| --- | --- |
| Game (phone) | `http://<laptop-LAN-IP>:4200/` |
| Booth dashboard | `http://localhost:4200/tv` |

The server prints its LAN address on startup. In dev, the TV QR code points phones at the LAN IP
on port 4200.

## Running the booth (production)

```bash
npm run build                               # Angular app + bundled server (dist/server/index.mjs)
PUBLIC_URL=https://your-booth-url npm start # serves game, /tv, /api and /ws on one port
```

Open `http://localhost:8787/tv` full-screen on the booth monitor.

**Prefer a public HTTPS URL** over the LAN address:

- Venue Wi-Fi often isolates devices from each other, or players are on mobile data.
- HTTPS enables the native share sheet and the clipboard.

A quick way is a tunnel running on the same laptop, for example
`cloudflared tunnel --url http://localhost:8787`. Put the HTTPS URL it prints into `PUBLIC_URL`;
the TV QR code and challenge links use it.

To override the QR target without restarting, open `/tv?url=https://…`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP + WebSocket port |
| `PUBLIC_URL` | unset | Public base URL for the TV QR code and challenge links |
| `DATA_FILE` | `data/leaderboard.json` | Leaderboard storage, saved within 0.5 s and on shutdown |
| `STATIC_DIR` | `dist/first-version/browser` | Built Angular app to serve |
| `TRUST_PROXY` | loopback only | Number of proxy hops to trust when hosted behind a cloud proxy (e.g. `1`), so rate limits see real client IPs |

### Booth operations

- **Reset or moderate the leaderboard.**
  1. Stop the server with Ctrl+C; it saves first.
  2. Edit or delete the entry in `data/leaderboard.json`, or delete the file.
  3. Restart.

  Editing the file while the server runs doesn't work, because the next save overwrites it.
  Names are sanitised (letters, digits, space, `_ . -`, at most 16 characters) but **not**
  profanity-filtered, so keep an eye on the TV.
- **Before the event:** delete `data/leaderboard.json` (with the server stopped), so practice
  runs don't show on the TV.
- **Demo mode:** the button on the TV adds ambient radar traffic when the booth is quiet. It
  stays on by default, and the setting is remembered per browser.
- **Rate limits:** 60 score submissions per minute per IP, which is generous because venue NAT
  puts many phones behind one address. WebSocket messages are limited to 20 per 10 s per
  connection.
- **Offline scores:** phones keep unsent scores and retry them every 20 s and when the
  connection returns.

## Controls

| Stage | Touch | Keyboard |
| --- | --- | --- |
| Ground | Swipe ← → to change lane, swipe ↑ to jump, tap to smash | Arrows / WASD, Space |
| Air | Drag to steer into a green (approve) or red (revert) lane at reviews, tap directly on an epic (3×) to break it | Arrows / A D, E or Space |
| Any time | Pause button (top right); while paused, tap anywhere to continue | Escape |

Pausing freezes the game without dimming or blurring it, so players can study the screen. While
paused, the sound toggle appears next to the play button.

Phones held sideways see a "rotate to portrait" prompt, and the run pauses until they turn back.
Leaving the tab mid-run pauses it too.

**Sound on iPhone:** browsers only allow sound after a tap, so the music starts when the player
taps TAKE OFF. The game asks iOS to play sound even with the silent switch on, the way videos do
(newer iOS versions only). If there is still no sound, flip the side switch off silent and turn
the volume up.

## Development aids

URL parameters (combine as needed):

- `?debug=1`:
  - Shows an FPS and state overlay and exposes `window.g2a`.
  - Enables debug keys:
    - `T` / `2`: skip to the runway.
    - `P`: skip to the final sprint.
    - `N`: skip forward 10 s.
    - `K`: force an emergency landing.
    - `G`: toggle god mode.
- `?god=1`: Production Stability never drops.
- `?speed=N`: run the game clock at 0.25–8× speed.
- `?challenge=NAME:SCORE`: what a challenge link opens. It shows a rival banner and a live pace
  marker.

All gameplay tuning lives in [`src/app/game/config.ts`](src/app/game/config.ts):

- the timeline;
- speeds and spawn schedules, including the Stage 1 tutorial;
- Kodee's appearance;
- scoring, combo and stability.

```bash
npm test             # Angular/Vitest unit tests (game logic, challenge links, app shell)
npm run test:server  # leaderboard + persistence tests
npm run typecheck    # app + server TypeScript
```

## Project layout

```
docs/OBSTACLES.md    every obstacle in both stages: what it means, how it looks, how to beat it
shared/              protocol types + validators, IDE airlines, Air wordmark dot geometry
server/              Express + ws: scores API, leaderboard persistence, live TV events, static hosting
src/app/game/        canvas engine, scenes (ground, takeoff, air), procedural audio, haptics, network
src/app/game/retro/  Stage 1 pixel renderer: 80s corridor, developer, giant bug, obstacles, props
src/app/screens/     Angular UI: start screen, flight log, game page shell (pause, mute, rotate)
src/app/tv/          booth dashboard (/tv): radar canvas, leaderboard, QR code
src/app/graphics/    dot-matrix font, brand helpers, palette
public/kodee/        official Kodee artwork (unchanged, from the Kotlin brand kit)
```

All game graphics are drawn by code, with no image files or generated art. The exceptions are
the official Kodee artwork and the Air logo's dot positions, taken from the official logo file.
Music and sound effects are synthesised in the browser. Stage 1 uses an 8-bit chiptune; Stage 2
plays the same melody as a modern track.

## Brand and accuracy notes

This is a hackathon prototype and not an official JetBrains product. Before showing it publicly:

- **Air logo:** the in-game wordmark is drawn from the official Air logo geometry. Confirm usage
  with the JetBrains brand team.
- **Kodee:** Kodee is the official **Kotlin** mascot (© JetBrains). It is used under the public
  [Kotlin mascot guidelines](https://kotlinlang.org/docs/kotlin-brand-assets.html#kotlin-mascot):
  - the official artwork is unchanged;
  - it always sits on a white card;
  - its proportions are not altered and it is never placed over busy backgrounds.

  It is not an Air mascot, so check with the JetBrains organizers that they're happy to see it
  in an Air game.
- **Third-party agent names:** wingmen and pods show only logos, but the "+ CLAUDE JOINED"
  pickup callouts still name Junie, Claude, Codex and Copilot. Air does
  run GitHub Copilot, Claude and Codex agents, but the names still need brand approval, or
  should be renamed in `src/app/game/craft.ts`.
- **Agent logos:** the wingman badges show the Junie, Claude, OpenAI (for Codex) and GitHub
  Copilot marks (`src/app/game/agent-logos.ts`). They are trademarks of their owners, used only
  to identify the agents Air supports. Claude, Copilot and OpenAI paths are from simple-icons
  (CC0); Junie is the official mark from `junie-agent/junie-assets`. OpenAI was removed from
  simple-icons v16 pending brand permission, so confirm it before showing the game publicly.
- **Product claims:** the game describes Air as running agents in parallel, delegating work to
  them and reviewing their changes. Re-check the copy against current Air documentation.
  - The parallel-agent stat says **"WORKSPACES"**, after Air's own wording ("parallel
    workspaces").
  - The earlier "Air Context radar" and "automations" mechanics were removed.
- **Slogans:** Kodee's "GET SOME AIR!" and the end-screen line "get some air" use Air's
  tagline.
- **Flight Log offer:** the footer mentions the free Student Pack and free Junie Lite. Junie
  Lite's free availability is time-limited (documented until 31 Dec 2026), so update the copy
  when that changes.
