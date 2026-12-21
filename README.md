# Wavelength (local)

A local version of the party game Wavelength. A laptop on the projector shows the public scale, the needle, and the scores. Each team's leader uses their own phone to see the secret target, move the needle, and lock in.

## Run it

```bash
cd "AI Projects/wavelength"
npm install
npm start
```

1. Open `http://localhost:3000/` on the laptop and put it on the projector.
2. The projector shows a QR code. Each team leader scans it with their phone. Phones and laptop must be on the same Wi-Fi.
3. Once 2 to 4 phones are connected, press **Start game**.

## How a round works

- The projector shows a card (for example, "Cold ↔ Hot") on a fan-shaped dial, and the team whose turn it is.
- When it's a team's turn, its phone asks the holder to confirm they are the clue-giver. Only after that tap is the secret target sent to the phone, so the position can't leak to whoever held the phone before.
- The clue-giver sees the target and speaks the clue aloud. Nothing is typed, and the clue-giver can't move the needle.
- The clue-giver taps **Hide target & hand phone over** (tap twice). The target is hidden for good, and the phone goes to a teammate.
- The teammate moves the needle as the team discusses, then taps **Lock in** (tap twice).
- The projector reveals the target and scores the round: bullseye 4, near 3, outer 2, miss 0.
- After about 7 seconds the next team's clue starts automatically.
- The first team to 20 points wins. **Quit game** on the host screen returns to the lobby at any time (tap twice to confirm).

The game has no timer and no browser popups.

## Solo game

If only one phone connects, the host can press **Start solo game**. Scores are hidden on the host and on the phone, there is no winner, and the game runs until someone presses Quit.

## Drinking mode

Turn on **Drinking mode** with the toggle at the top of the host screen. It can be changed at any time and applies from the next reveal.

- A team that scores nothing in a round takes a sip. The message shows on the host screen.
- Everybody takes a sip whenever any team reaches a milestone: every multiple of 5 (5, 10, 15, 20, ...). This applies to the team that crosses it, whichever team it is.
- Solo games have no scores, so only the "scored nothing" sip applies.

## Editing the deck

Cards live in `data/cards.json` as `{ "left": "...", "right": "..." }`. Restart the server after editing.

## Tuning

Scoring zones, the target range, and the team limits are constants at the top of `lib/game.js`.

## Tests

```bash
npm test
```
