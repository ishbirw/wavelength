# Wavelength (local party game)

A free, local version of the party game Wavelength. The laptop on the projector is the **host screen**. Each team's leader uses a phone as a **controller** to see the secret target, move the needle and lock in. Everything runs in one Node process on the laptop; phones connect over the same Wi-Fi. There are no accounts, no database and no build step.

This is an unofficial fan project. Do not present it as affiliated with the Wavelength board game.

## Run and test

```bash
npm install
npm start          # http://localhost:3000/ (PORT env var overrides)
npm test           # node --test test/game.test.js
```

Node is the only runtime. Dependencies: `ws` (WebSocket server) and `qrcode` (join QR code).

## Layout

- `server.js`: HTTP + WebSocket server. Serves `public/`, `/controller`, `/api/join` (join URL + QR). Owns the reveal timer and the single in-memory `Game`. Routes messages by role and broadcasts state to every client after each message.
- `lib/game.js`: pure game logic, no I/O or timers (so it is unit-testable). Owns teams, phases, scoring, end conditions and the per-viewer state (`viewFor`). The constants at the top (zones, targets, team colours and icons, length options) are the tuning knobs.
- `public/host.html` + `host.js`: projector screen (lobby, play, end). Plays sounds on state changes and has the mute button.
- `public/controller.html` + `controller.js`: phone screen. Shows only what that team may see.
- `public/dial.js`: shared SVG dial (`window.Dial.render`, `window.Dial.zoneLabel`). Used by both screens.
- `public/sound.js`: Web Audio tones (`window.Sound`). Host only. No audio files.
- `public/style.css`: shared styles, including reduced-motion handling.
- `data/cards.json`: the card deck (`{ "left", "right" }`). Restart the server after editing.
- `test/game.test.js`: tests for `lib/game.js`.

## How a game works

- Phases: `lobby` → `clue` → `guess` → `reveal` → (next team's `clue`) … → `ended`.
- `clue`: the clue-giver confirms on their phone, then the secret target is sent to that phone only. They tap **Hide target & hand phone over**, which is one-way for that round.
- `guess`: the target is never sent to phones. The team moves the needle and taps **Lock in**.
- `reveal`: scores are applied. Score per round: bullseye 4, near 3, outer 2, miss 0. The next round starts after `REVEAL_MS` (7 s, plus 8 s if someone must drink) via a server timer.
- Game length (set in the lobby): `points` (first to 10/20/30) or `rounds` (5/10/15/20; highest score wins, equal top scores is a tie). Solo games (one phone) hide scores and have no winner.
- Drinking mode (lobby only): sips for a team that scores nothing and for every multiple of 5.
- Quit (`restart`) returns to the lobby and keeps connected controllers; disconnected teams are dropped.

## Messages

WebSocket at `/ws`. Clients connect with `?role=host` or `?role=controller[&token=…]`. The server replies with `state` messages (a per-viewer view from `game.viewFor`) and `error` messages.

- Host → server: `start`, `setDrinking {on}`, `setLength {mode, value}`, `restart`.
- Controller → server: `move {value}`, `ready`, `hide`, `rename {name}`, `lock`.

A controller's team is found by its token each time, because lobby disconnects shift team indexes. Reconnecting with the same token keeps the same team slot once play has started.

## Rules for changing this code

- **The secret target must never leak.** `viewFor` only includes `target` for the clue-giver during `clue` (after confirming) or after `reveal`. Any new field must be checked against this.
- **Keep `lib/game.js` free of I/O and timers.** The server owns timers; call `nextRound()` when they fire.
- **Settings change only in the lobby** (`setDrinking`, `setLength`). Both reject other phases.
- **Add a test for any game-rule change** in `test/game.test.js`. Helpers there: `seq`, `startedGame`, `playRound`.
- The public scripts are plain browser scripts with no bundler. Load order matters: `dial.js` before `host.js` / `controller.js`, and `sound.js` before `host.js`.
- Keep screen-reader support working: live regions on status/result text, a label on the phone slider, and the dial's `aria-label` updated on render.
- Respect `prefers-reduced-motion` for any new animation.
- The host play screen must fit one 1280×720 screen: the dial flexes to the leftover height. Narrow-screen overrides stay at the end of the `<style>` block so they win.
- Team colours and icons are assigned by join order from the arrays in `lib/game.js`.

## Known gaps (not yet done)

- The host screen has no authentication. Anyone on the same Wi-Fi who connects with `?role=host` can control the game. Fix before selling or using on a shared network.
- Games are in memory only; restarting the server ends the game.
- Remote play (over the internet) is not supported; phones must be on the same network.
- The card deck is placeholder content and resembles the original game's prompts. Replace it before any commercial use, and consider renaming the product.
- Layouts were checked in a desktop browser at 1280×720 and at an emulated phone size, not on a real projector or phone.

## Conventions

- Commit each logical change separately with a clear message, and push to `origin main`.
- Keep the README in step with user-visible features and settings.
