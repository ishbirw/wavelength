'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Game,
  scoreFor,
  clampNeedle,
  randomTarget,
  WIN_SCORE,
  TARGET_MIN,
  TARGET_MAX,
} = require('../lib/game');

const CARDS = [
  { left: 'A', right: 'B' },
  { left: 'C', right: 'D' },
  { left: 'E', right: 'F' },
];

// Deterministic rng so tests are repeatable. With a constant 0.5 the target is 50.
function seq(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

function startedGame(teamCount = 2, rng = seq([0.5]), drinking = false) {
  const game = new Game(CARDS, { rng });
  for (let i = 0; i < teamCount; i++) game.join(`token-${i}`);
  game.setDrinking(drinking);
  assert.equal(game.start().ok, true);
  return game;
}

// Plays one full round for the current clue-giver: ready, hide, move, lock.
function playRound(game, needle) {
  const team = game.turn;
  assert.equal(game.ready(team).ok, true);
  assert.equal(game.hideTarget(team).ok, true);
  assert.equal(game.moveNeedle(team, needle).ok, true);
  assert.equal(game.lock(team).ok, true);
}

test('win score is 20', () => {
  assert.equal(WIN_SCORE, 20);
});

test('scoring uses official 4/3/2/0 zones', () => {
  assert.deepEqual(scoreFor(50, 50), { zone: 'bullseye', points: 4 });
  assert.deepEqual(scoreFor(50, 52), { zone: 'bullseye', points: 4 });
  assert.deepEqual(scoreFor(50, 53), { zone: 'near', points: 3 });
  assert.deepEqual(scoreFor(50, 56), { zone: 'near', points: 3 });
  assert.deepEqual(scoreFor(50, 57), { zone: 'outer', points: 2 });
  assert.deepEqual(scoreFor(50, 60), { zone: 'outer', points: 2 });
  assert.deepEqual(scoreFor(50, 61), { zone: 'miss', points: 0 });
  assert.deepEqual(scoreFor(50, 40), { zone: 'outer', points: 2 });
  assert.deepEqual(scoreFor(50, 39), { zone: 'miss', points: 0 });
  assert.deepEqual(scoreFor(50, 0), { zone: 'miss', points: 0 });
});

test('needle values are clamped and rounded to the scale', () => {
  assert.equal(clampNeedle(-5), 0);
  assert.equal(clampNeedle(105), 100);
  assert.equal(clampNeedle(42.6), 43);
  assert.equal(clampNeedle('abc'), null);
});

test('random target always stays inside the safe range', () => {
  for (let i = 0; i < 1000; i++) {
    const t = randomTarget(Math.random);
    assert.ok(t >= TARGET_MIN && t <= TARGET_MAX, `target ${t} out of range`);
  }
  assert.equal(randomTarget(() => 0), TARGET_MIN);
  assert.equal(randomTarget(() => 0.9999999), TARGET_MAX);
});

test('joining assigns team slots and reconnects reuse them', () => {
  const game = new Game(CARDS);
  assert.deepEqual(game.join('a'), { ok: true, team: 0 });
  assert.deepEqual(game.join('b'), { ok: true, team: 1 });
  game.disconnect('a');
  assert.equal(game.teams.length, 1);
  assert.deepEqual(game.join('a'), { ok: true, team: 1 });
  assert.equal(game.teams[1].connected, true);
});

test('a phone that leaves the lobby frees its slot and names are renumbered', () => {
  const game = new Game(CARDS);
  game.join('a');
  game.join('b');
  game.join('c');
  game.disconnect('a');
  assert.deepEqual(game.teams.map((t) => t.name), ['Team 1', 'Team 2']);
  assert.equal(game.teamIndexFor('b'), 0);
  assert.equal(game.teamIndexFor('c'), 1);
  assert.equal(game.join('d').team, 2);
});

test('team can set a custom name that survives renumbering', () => {
  const game = new Game(CARDS);
  game.join('a');
  game.join('b');
  game.join('c');
  assert.equal(game.rename(1, '  The   Quokkas  ').ok, true);
  assert.equal(game.viewFor({ role: 'host' }).teams[1].name, 'The Quokkas');
  game.disconnect('a');
  assert.equal(game.viewFor({ role: 'host' }).teams[0].name, 'The Quokkas');
  assert.equal(game.viewFor({ role: 'host' }).teams[1].name, 'Team 2');
});

test('empty or long team names are cleaned up', () => {
  const game = new Game(CARDS);
  game.join('a');
  game.rename(0, '   ');
  assert.equal(game.viewFor({ role: 'host' }).teams[0].name, 'Team 1');
  game.rename(0, 'x'.repeat(50));
  assert.equal(game.viewFor({ role: 'host' }).teams[0].name.length, 24);
  assert.equal(game.rename(5, 'nope').ok, false);
});

test('after play starts a disconnected team keeps its slot', () => {
  const game = startedGame(2);
  game.disconnect('token-1');
  assert.equal(game.teams.length, 2);
  assert.equal(game.teams[1].connected, false);
});

test('no more than four teams can join', () => {
  const game = new Game(CARDS);
  for (let i = 0; i < 4; i++) game.join(`t${i}`);
  assert.equal(game.join('t5').ok, false);
});

test('cannot start with no phones connected', () => {
  const game = new Game(CARDS);
  assert.equal(game.start().ok, false);
});

test('one phone can start a solo game with scores hidden', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  game.join('a');
  assert.equal(game.start().ok, true);
  const view = game.viewFor({ role: 'host' });
  assert.equal(view.mode, 'solo');
  assert.equal(view.teams[0].score, null);
});

test('solo game has no winner, so it keeps going past 20 points', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  game.join('a');
  game.start();
  game.teams[0].score = 18;
  playRound(game, 50); // bullseye, +4 -> 22
  assert.equal(game.phase, 'reveal');
  assert.equal(game.nextRound().ok, true);
  assert.equal(game.phase, 'clue');
});

test('solo reveal does not show points to the host or phones', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  game.join('a');
  game.start();
  playRound(game, 50);
  assert.equal(game.viewFor({ role: 'host' }).lastResult.points, null);
  assert.equal(game.viewFor({ role: 'host' }).lastResult.zone, 'bullseye');
});

test('drinking mode is off by default and can be toggled by the host', () => {
  const game = new Game(CARDS);
  assert.equal(game.viewFor({ role: 'host' }).drinking, false);
  game.setDrinking(true);
  assert.equal(game.viewFor({ role: 'host' }).drinking, true);
});

test('drinking mode can only be changed in the lobby', () => {
  const game = startedGame(2);
  assert.equal(game.setDrinking(true).ok, false);
  assert.equal(game.viewFor({ role: 'host' }).drinking, false);
});

test('a round with a sip stays on screen longer', () => {
  const game = startedGame(2, seq([0.5]), true);
  game.ready(0);
  game.hideTarget(0);
  game.moveNeedle(0, 70); // miss -> sip
  game.lock(0);
  const sipWait = game.revealUntil - Date.now();
  game.nextRound();
  game.ready(1);
  game.hideTarget(1);
  game.moveNeedle(1, 50);
  game.lock(1); // bullseye, no sip
  const plainWait = game.revealUntil - Date.now();
  assert.ok(sipWait > plainWait + 4000);
});

test('drinking: the team that scores nothing takes a sip', () => {
  const game = startedGame(2, seq([0.5]), true);
  playRound(game, 70); // miss
  assert.deepEqual(game.lastResult.drinks, [{ kind: 'team', team: 0 }]);
});

test('drinking off: nothing triggers', () => {
  const game = startedGame(2, seq([0.5]));
  playRound(game, 70); // miss
  assert.deepEqual(game.lastResult.drinks, []);
});

test('drinking: everybody sips when any team crosses a multiple of 5', () => {
  const game = startedGame(2, seq([0.5]), true);
  game.teams[1].score = 13;
  game.turn = 1;
  playRound(game, 50); // bullseye +4 -> 17, crosses 15
  assert.deepEqual(game.lastResult.drinks, [{ kind: 'everyone', team: 1, milestone: 15 }]);
});

test('drinking: a team that scores 5 crossing 5 sips for everyone', () => {
  const game = startedGame(2, seq([0.5]), true);
  game.teams[0].score = 1;
  playRound(game, 50); // bullseye +4 -> 5
  assert.deepEqual(game.lastResult.drinks, [{ kind: 'everyone', team: 0, milestone: 5 }]);
});

test('drinking: no milestone sip when nothing is crossed', () => {
  const game = startedGame(2, seq([0.5]), true);
  game.teams[0].score = 6;
  playRound(game, 60); // outer +2 -> 8, no multiple of 5 crossed
  assert.deepEqual(game.lastResult.drinks, []);
});

test('drinking: reaching 20 gives a milestone sip and wins the game', () => {
  const game = startedGame(2, seq([0.5]), true);
  game.teams[0].score = 18;
  playRound(game, 60); // outer +2 -> 20
  assert.equal(game.phase, 'ended');
  assert.deepEqual(game.lastResult.drinks, [{ kind: 'everyone', team: 0, milestone: 20 }]);
});

test('drinking in a solo game: misses still sip, but there are no milestones', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  game.join('a');
  game.setDrinking(true);
  game.start();
  game.teams[0].score = 3;
  playRound(game, 50); // bullseye +4 -> 7, but solo has no milestones
  assert.deepEqual(game.lastResult.drinks, []);
  game.nextRound();
  playRound(game, 70); // miss
  assert.deepEqual(game.lastResult.drinks, [{ kind: 'team', team: 0 }]);
});

test('start begins in the clue stage with team 0 as clue-giver, not yet ready', () => {
  const game = startedGame(2);
  assert.equal(game.phase, 'clue');
  assert.equal(game.turn, 0);
  assert.equal(game.round, 1);
  assert.equal(game.giverReady, false);
  assert.ok(game.card);
});

test('the secret target is not sent to anyone until the clue-giver is ready', () => {
  const game = startedGame(2, seq([0.5]));
  assert.equal(game.viewFor({ role: 'controller', team: 0 }).target, null);
  assert.equal(game.viewFor({ role: 'host' }).target, null);

  assert.equal(game.ready(1).ok, false); // wrong team cannot confirm
  assert.equal(game.ready(0).ok, true);
  assert.equal(game.viewFor({ role: 'controller', team: 0 }).target, 50);
  assert.equal(game.viewFor({ role: 'controller', team: 1 }).target, null);
  assert.equal(game.viewFor({ role: 'host' }).target, null);
});

test('the clue-giver cannot move the needle during the clue stage', () => {
  const game = startedGame(2);
  game.ready(0);
  assert.equal(game.moveNeedle(0, 30).ok, false);
  assert.equal(game.needle, 50);
});

test('only the clue-giving team can ready up, hide, move, or lock', () => {
  const game = startedGame(2);
  assert.equal(game.ready(1).ok, false);
  game.ready(0);
  assert.equal(game.hideTarget(1).ok, false);
  game.hideTarget(0);
  assert.equal(game.moveNeedle(1, 30).ok, false);
  assert.equal(game.moveNeedle(0, 30).ok, true);
  assert.equal(game.lock(1).ok, false);
});

test('cannot hide the target before the clue-giver is ready', () => {
  const game = startedGame(2);
  assert.equal(game.hideTarget(0).ok, false);
  assert.equal(game.phase, 'clue');
});

test('cannot lock in before the target is hidden', () => {
  const game = startedGame(2);
  game.ready(0);
  assert.equal(game.lock(0).ok, false);
  assert.equal(game.phase, 'clue');
});

test('hiding the target moves the round to the guess stage', () => {
  const game = startedGame(2);
  game.ready(0);
  assert.equal(game.hideTarget(0).ok, true);
  assert.equal(game.phase, 'guess');
  assert.equal(game.hideTarget(0).ok, false);
});

test('once hidden, the clue-giver no longer receives the target', () => {
  const game = startedGame(2, seq([0.5]));
  game.ready(0);
  assert.equal(game.viewFor({ role: 'controller', team: 0 }).target, 50);
  game.hideTarget(0);
  assert.equal(game.viewFor({ role: 'controller', team: 0 }).target, null);
  assert.equal(game.viewFor({ role: 'host' }).target, null);
  assert.equal(game.viewFor({ role: 'controller', team: 1 }).target, null);
});

test('locking scores the team and moves to reveal with a reveal deadline', () => {
  const game = startedGame(2, seq([0.5]));
  assert.equal(game.target, 50);
  game.ready(0);
  game.hideTarget(0);
  game.moveNeedle(0, 52);
  const res = game.lock(0);
  assert.equal(res.result.points, 4);
  assert.equal(game.teams[0].score, 4);
  assert.equal(game.phase, 'reveal');
  assert.ok(game.revealUntil > Date.now());
  assert.equal(game.viewFor({ role: 'host' }).target, 50);
});

test('next round passes the turn to the next team and starts in clue stage', () => {
  const game = startedGame(2);
  playRound(game, 50);
  assert.equal(game.nextRound().ok, true);
  assert.equal(game.turn, 1);
  assert.equal(game.round, 2);
  assert.equal(game.phase, 'clue');
  assert.equal(game.giverReady, false);
});

test('cannot advance to the next round unless revealing', () => {
  const game = startedGame(2);
  assert.equal(game.nextRound().ok, false);
});

test('reaching 20 points ends the game with that winner and no reveal timer', () => {
  const game = startedGame(2, seq([0.5]));
  game.teams[1].score = WIN_SCORE - 2;
  game.turn = 1;
  playRound(game, 50); // bullseye, +4
  assert.equal(game.phase, 'ended');
  assert.equal(game.winner, 1);
  assert.equal(game.revealUntil, null);
  assert.equal(game.nextRound().ok, false);
});

test('a team at 19 points still needs one more scoring round', () => {
  const game = startedGame(2, seq([0.5]));
  game.teams[0].score = 16;
  playRound(game, 60); // outer, +2 -> 18
  assert.equal(game.phase, 'reveal');
  assert.equal(game.teams[0].score, 18);
});

test('deck does not repeat cards within a game until exhausted', () => {
  const game = startedGame(2);
  const seen = [JSON.stringify(game.card)];
  for (let i = 0; i < CARDS.length - 1; i++) {
    playRound(game, 50);
    game.nextRound();
    seen.push(JSON.stringify(game.card));
  }
  assert.equal(new Set(seen).size, CARDS.length);
});

test('quit (restart) resets scores but keeps connected controller slots', () => {
  const game = startedGame(2, seq([0.5]));
  playRound(game, 50);
  game.restart();
  assert.equal(game.phase, 'lobby');
  assert.equal(game.teams.length, 2);
  assert.equal(game.teams[0].score, 0);
  assert.equal(game.join('token-0').team, 0);
});

test('each team gets its own colour in join order', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  for (const token of ['a', 'b', 'c']) game.join(token);
  const colors = game.viewFor({ role: 'host' }).teams.map((t) => t.color);
  assert.equal(new Set(colors).size, 3);
  assert.ok(colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
});

test('each team gets its own icon in join order', () => {
  const game = new Game(CARDS, { rng: seq([0.5]) });
  for (const token of ['a', 'b', 'c']) game.join(token);
  const icons = game.viewFor({ role: 'host' }).teams.map((t) => t.icon);
  assert.equal(new Set(icons).size, 3);
  assert.ok(icons.every((i) => typeof i === 'string' && i.length > 0));
});

test('lobby length defaults to 20 points and can be changed before the game starts', () => {
  const game = startedGame(2);
  game.restart();
  assert.deepEqual(game.viewFor({ role: 'host' }).length, { mode: 'points', value: WIN_SCORE });
  assert.equal(game.setLength('rounds', 10).ok, true);
  assert.deepEqual(game.viewFor({ role: 'host' }).length, { mode: 'rounds', value: 10 });
});

test('length choices are checked and cannot change mid-game', () => {
  const game = startedGame(2);
  game.restart();
  assert.equal(game.setLength('points', 99).ok, false);
  assert.equal(game.setLength('minutes', 10).ok, false);
  game.start();
  assert.equal(game.setLength('rounds', 5).ok, false);
});

test('rounds mode ends after the last round and the highest score wins', () => {
  const game = startedGame(2, seq([0.5]));
  game.restart();
  game.setLength('rounds', 5);
  game.start();
  game.round = 5; // the fifth and last round is being played
  game.teams[1].score = 9;
  playRound(game, 50); // round 5, team 0 +4
  assert.equal(game.phase, 'ended');
  assert.equal(game.winner, 1);
  assert.equal(game.tie, false);
  assert.equal(game.revealUntil, null);
});

test('rounds mode with equal top scores is a tie with no winner', () => {
  const game = startedGame(2, seq([0.5]));
  game.restart();
  game.setLength('rounds', 5);
  game.start();
  game.round = 5;
  game.teams[1].score = 4;
  playRound(game, 50); // team 0 gets +4 and ties team 1
  assert.equal(game.phase, 'ended');
  assert.equal(game.winner, null);
  assert.equal(game.tie, true);
});

test('solo rounds game ends after the set rounds with no winner', () => {
  const game = startedGame(1, seq([0.5]));
  game.restart();
  game.setLength('rounds', 5);
  game.start();
  game.round = 5;
  playRound(game, 50);
  assert.equal(game.phase, 'ended');
  assert.equal(game.winner, null);
  assert.equal(game.tie, false);
});

test('quitting drops teams whose phone disconnected during play', () => {
  const game = new Game([{ left: 'a', right: 'b' }]);
  game.join('one');
  game.join('two');
  game.join('three');
  game.start();
  game.disconnect('two');
  game.restart();
  assert.deepEqual(game.teams.map((t) => t.name), ['Team 1', 'Team 2']);
  assert.equal(game.teamIndexFor('three'), 1);
});
