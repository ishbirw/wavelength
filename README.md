# Wavelength (local party game)

A local, free version of the party game Wavelength for one room. The laptop on the projector shows the scale, the needle and the scores. Each team's leader uses their own phone to see the secret target, move the needle and lock in.

No accounts, no install on phones, no internet needed: everything runs on your laptop and talks to phones over your Wi-Fi.

> This is an unofficial, fan-made game. It is not affiliated with or endorsed by the makers of the Wavelength board game.

## Features

- **Projector view:** a fan-shaped dial, the current card, each team's score, and a round result.
- **Phone view:** each team leader sees the target only when it's their turn, moves the needle and locks in.
- **Team colours and animal icons:** each team has its own colour band and icon (fox, frog, octopus, owl), so it's easy to tell teams apart from across the room.
- **Sound effects:** short tones for bullseye, near, outer, miss, a new turn and the win. A **Sound** button mutes them and remembers the choice on this device.
- **Solo game:** one phone plays on its own with no scores and no winner.
- **Drinking mode (optional):** a sip rule for groups that want one. Turn it on in the lobby.
- **Easy on the eyes and ears:** zones are shown by colour and by edge pattern, results and the needle position are announced to screen readers, pinch-zoom works on phones, and animations turn off for people who ask for less motion.
- **Recovers from dropped connections:** if a phone or the projector loses its connection, it reconnects and the game carries on.

## Run it

```bash
cd "AI Projects/wavelength"
npm install
npm start
```

1. Open `http://localhost:3000/` on the laptop and put it on the projector.
2. The projector shows a QR code. Each team leader scans it with their phone. Phones and laptop must be on the same Wi-Fi.
3. Once 2 to 4 phones are connected, press **Start game**. With one phone, press **Start solo game**.

## How a round works

- The projector shows a card (for example, "Cold ↔ Hot") on the dial, and the team whose turn it is.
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

## Game length

Pick the length in the lobby, before the game starts, under **Game length**:

- **Play to points:** the first team to 10, 20 or 30 points wins.
- **Fixed rounds:** the game ends after 5, 10, 15 or 20 rounds, and the highest score wins. Equal top scores is a tie.

Solo games with fixed rounds end after the set number of rounds with no winner.

## Drinking mode

Turn on **Drinking mode** in the lobby, before the game starts. It applies to the whole game.

- A team that scores nothing in a round takes a sip. The message shows on the host screen and on the phones.
- Everybody takes a sip whenever any team reaches a milestone: every multiple of 5 (5, 10, 15, 20, ...). This applies to the team that crosses it, whichever team it is.
- Solo games have no scores, so only the "scored nothing" sip applies.

Please drink responsibly, and don't play with anyone under the legal drinking age.

## Editing the deck

Cards live in `data/cards.json` as `{ "left": "...", "right": "..." }`. Restart the server after editing.

## Tuning

Scoring zones, the target range, the team limits and the team colours and icons are constants at the top of `lib/game.js`.

## Tests

```bash
npm test
```

## Contributing

Issues and pull requests are welcome. Please run `npm test` before opening a pull request.
