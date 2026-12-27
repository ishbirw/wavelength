'use strict';

// Pure game logic for Wavelength. No I/O and no timers here, so it can be unit
// tested. The server owns the reveal timer and calls nextRound() when it fires.
//
// Round flow:
//   clue   -> the clue-giver sees the secret target and moves the needle
//   guess  -> the clue-giver has hidden the target and handed the phone over;
//             the team discusses, moves the needle and locks in
//   reveal -> the result is shown for REVEAL_MS, then the next team's clue starts

const SCALE_MIN = 0;
const SCALE_MAX = 100;
const START_NEEDLE = 50;

// Target centers are kept far enough from the edges that the outer zone
// always stays on the scale.
const TARGET_MIN = 10;
const TARGET_MAX = 90;

// Half-widths of each zone around the target. Tune these to change difficulty.
const ZONES = [
  { name: 'bullseye', halfWidth: 2, points: 4 },
  { name: 'near', halfWidth: 6, points: 3 },
  { name: 'outer', halfWidth: 10, points: 2 },
];

// Each team gets a colour from this list, in join order. Shown as a band on
// the host scoreboard and the phone score panels.
const TEAM_COLORS = ['#e8673c', '#f6c453', '#8fd0bf', '#b9a2f0'];
// A matching animal per team, so teams can be told apart without reading colour.
const TEAM_ICONS = ['🦊', '🐸', '🐙', '🦉'];

const WIN_SCORE = 20;
// Game length choices the host can pick in the lobby.
//  - points: first team to this score wins
//  - rounds: the game ends after this many rounds; the highest score wins
const POINT_TARGETS = [10, 20, 30];
const ROUND_TARGETS = [5, 10, 15, 20];
const DEFAULT_LENGTH = { mode: 'points', value: WIN_SCORE };
const MIN_TEAMS = 1; // one phone is a solo game
const MAX_TEAMS = 4;
const REVEAL_MS = 7000;
const DRINK_EXTRA_MS = 8000; // extra reveal time when someone has to sip
const MAX_NAME_LENGTH = 24;
// Drinking mode: everybody sips at each multiple of this score.
const MILESTONE_STEP = 5;

function scoreFor(target, needle) {
  const distance = Math.abs(needle - target);
  for (const zone of ZONES) {
    if (distance <= zone.halfWidth) {
      return { zone: zone.name, points: zone.points };
    }
  }
  return { zone: 'miss', points: 0 };
}

function clampNeedle(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n));
}

function randomTarget(rng) {
  return TARGET_MIN + Math.floor(rng() * (TARGET_MAX - TARGET_MIN + 1));
}

function shuffle(items, rng) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class Game {
  constructor(cards, { rng = Math.random } = {}) {
    if (!Array.isArray(cards) || cards.length === 0) {
      throw new Error('Game needs at least one card');
    }
    this.cards = cards;
    this.rng = rng;
    this.teams = []; // { token, name, score, connected }
    this.drinking = false; // host preference, kept across games
    this.length = { ...DEFAULT_LENGTH }; // host preference, kept across games
    this.resetState();
  }

  // One phone means a solo game: scores are hidden and there is no winner.
  isSolo() {
    return this.teams.length === 1;
  }

  // Drinking mode is chosen in the lobby, before the game starts.
  setDrinking(on) {
    if (this.phase !== 'lobby') return { ok: false, error: 'Drinking mode can only be changed before the game starts' };
    this.drinking = Boolean(on);
    return { ok: true };
  }

  // Game length is chosen in the lobby, like drinking mode.
  setLength(mode, value) {
    if (this.phase !== 'lobby') return { ok: false, error: 'Game length can only be changed before the game starts' };
    const allowed = mode === 'points' ? POINT_TARGETS : mode === 'rounds' ? ROUND_TARGETS : null;
    if (!allowed) return { ok: false, error: 'Choose points or rounds' };
    const n = Number(value);
    if (!allowed.includes(n)) return { ok: false, error: 'That length is not one of the options' };
    this.length = { mode, value: n };
    return { ok: true };
  }

  resetState() {
    this.phase = 'lobby'; // lobby | clue | guess | reveal | ended
    this.turn = 0;
    this.round = 0;
    this.card = null;
    this.target = null;
    this.needle = START_NEEDLE;
    this.lastResult = null;
    this.revealUntil = null;
    this.giverReady = false;
    this.winner = null;
    this.tie = false;
    this.deck = [];
    for (const team of this.teams) team.score = 0;
  }

  // A controller joins. Reconnects reuse the team slot by token.
  join(token) {
    const existing = this.teams.find((t) => t.token === token);
    if (existing) {
      existing.connected = true;
      return { ok: true, team: this.teams.indexOf(existing) };
    }
    if (this.phase !== 'lobby') {
      return { ok: false, error: 'Game already in progress' };
    }
    if (this.teams.length >= MAX_TEAMS) {
      return { ok: false, error: 'All team slots are full' };
    }
    this.teams.push({
      token,
      name: `Team ${this.teams.length + 1}`, // default, renumbered when slots change
      customName: null,
      score: 0,
      connected: true,
    });
    return { ok: true, team: this.teams.length - 1 };
  }

  // In the lobby a disconnected phone frees its slot. Once play has started
  // the slot is kept so the same team can reconnect.
  disconnect(token) {
    const index = this.teams.findIndex((t) => t.token === token);
    if (index === -1) return;
    if (this.phase === 'lobby') {
      this.teams.splice(index, 1);
      this.teams.forEach((t, i) => {
        t.name = `Team ${i + 1}`;
      });
    } else {
      this.teams[index].connected = false;
    }
  }

  // Team leaders can name their team at any time. An empty name goes back to the default.
  rename(team, name) {
    const t = this.teams[team];
    if (!t) return { ok: false, error: 'That team does not exist' };
    const cleaned = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
    t.customName = cleaned || null;
    return { ok: true };
  }

  teamIndexFor(token) {
    return this.teams.findIndex((t) => t.token === token);
  }

  start() {
    if (this.phase !== 'lobby') return { ok: false, error: 'Game already started' };
    if (this.teams.length < MIN_TEAMS) {
      return { ok: false, error: 'Connect at least one phone first' };
    }
    this.deck = shuffle(this.cards, this.rng);
    this.turn = 0;
    this.round = 1;
    this.startRound();
    return { ok: true };
  }

  startRound() {
    if (this.deck.length === 0) this.deck = shuffle(this.cards, this.rng);
    this.card = this.deck.pop();
    this.target = randomTarget(this.rng);
    this.needle = START_NEEDLE;
    this.lastResult = null;
    this.revealUntil = null;
    this.giverReady = false;
    this.phase = 'clue';
  }

  // The person holding the phone confirms they are the clue-giver. Only then
  // is the secret target sent to the phone, so nobody else can see it.
  ready(team) {
    if (this.phase !== 'clue') return { ok: false, error: 'Not the clue stage' };
    if (team !== this.turn) return { ok: false, error: 'Not your turn' };
    this.giverReady = true;
    return { ok: true };
  }

  // The needle only moves in the guess stage. The clue-giver never moves it.
  moveNeedle(team, value) {
    if (this.phase !== 'guess') return { ok: false, error: 'The needle moves after the clue is hidden' };
    if (team !== this.turn) return { ok: false, error: 'Not your turn' };
    const n = clampNeedle(value);
    if (n === null) return { ok: false, error: 'Invalid position' };
    this.needle = n;
    return { ok: true };
  }

  // The clue-giver hides the target and hands the phone over. This is one-way.
  hideTarget(team) {
    if (this.phase !== 'clue' || !this.giverReady) return { ok: false, error: 'Nothing to hide' };
    if (team !== this.turn) return { ok: false, error: 'Not your turn' };
    this.phase = 'guess';
    return { ok: true };
  }

  lock(team) {
    if (this.phase !== 'guess') return { ok: false, error: 'Hide the target before locking in' };
    if (team !== this.turn) return { ok: false, error: 'Not your turn' };
    const { zone, points } = scoreFor(this.target, this.needle);
    const before = this.teams[team].score;
    this.teams[team].score += points;
    const drinks = this.drinking ? this.drinksFor(team, before, points) : [];
    this.lastResult = { team, zone, points, needle: this.needle, target: this.target, drinks };
    // Give people time to drink before the next team starts
    this.revealUntil = Date.now() + REVEAL_MS + (drinks.length > 0 ? DRINK_EXTRA_MS : 0);
    this.phase = 'reveal';
    this.checkEnd();
    return { ok: true, result: this.lastResult };
  }

  // Ends the game when the chosen length is reached.
  //  - points: the first team to the target wins (solo games never end this way)
  //  - rounds: after the last round the highest score wins; equal top scores is a tie
  //    (solo games have no winner, just the end)
  checkEnd() {
    const { mode, value } = this.length;
    if (mode === 'points') {
      if (this.isSolo()) return;
      const leader = this.teams.findIndex((t) => t.score >= value);
      if (leader !== -1) this.finish(leader);
      return;
    }
    if (this.round < value) return;
    if (this.isSolo()) return this.finish(null);
    const top = Math.max(...this.teams.map((t) => t.score));
    const leaders = this.teams.map((t, i) => (t.score === top ? i : -1)).filter((i) => i !== -1);
    if (leaders.length === 1) {
      this.finish(leaders[0]);
    } else {
      this.tie = true;
      this.finish(null);
    }
  }

  finish(winner) {
    this.winner = winner;
    this.phase = 'ended';
    this.revealUntil = null;
  }

  // Drinking rules for one round:
  //  - the team that scores nothing takes a sip
  //  - everybody sips when a team crosses a milestone (5, 10, 15, ...), whichever team crosses it
  // Solo games have no scores, so there are no milestones.
  drinksFor(team, before, points) {
    const drinks = [];
    if (points === 0) drinks.push({ kind: 'team', team });
    if (!this.isSolo()) {
      const after = before + points;
      for (let m = MILESTONE_STEP; m <= after; m += MILESTONE_STEP) {
        if (m > before) drinks.push({ kind: 'everyone', team, milestone: m });
      }
    }
    return drinks;
  }

  // Called by the server when the reveal timer fires.
  nextRound() {
    if (this.phase !== 'reveal') return { ok: false, error: 'Nothing to advance from' };
    this.turn = (this.turn + 1) % this.teams.length;
    this.round += 1;
    this.startRound();
    return { ok: true };
  }

  // Quit: back to the lobby, keeping connected controllers. Teams that dropped
  // during play lose their slot, as they would by disconnecting in the lobby.
  restart() {
    this.teams = this.teams.filter((t) => t.connected);
    this.teams.forEach((t, i) => {
      t.name = `Team ${i + 1}`;
    });
    this.resetState();
    return { ok: true };
  }

  // What a given viewer may see. The secret target is only sent to the
  // clue-giving team while they are in the clue phase, and to everyone after
  // the reveal. Once the target is hidden it is never sent during that round.
  viewFor(viewer) {
    const revealed = this.phase === 'reveal' || this.phase === 'ended';
    const isClueGiver =
      viewer.role === 'controller' &&
      viewer.team === this.turn &&
      this.phase === 'clue' &&
      this.giverReady;
    const showTarget = revealed || isClueGiver;
    const solo = this.isSolo();
    const lr = this.lastResult;
    return {
      phase: this.phase,
      mode: solo ? 'solo' : 'multi',
      drinking: this.drinking,
      round: this.round,
      turn: this.turn,
      teams: this.teams.map((t) => ({
        name: t.customName || t.name,
        color: TEAM_COLORS[this.teams.indexOf(t) % TEAM_COLORS.length],
        icon: TEAM_ICONS[this.teams.indexOf(t) % TEAM_ICONS.length],
        // Solo games hide scores completely
        score: solo ? null : t.score,
        connected: t.connected,
      })),
      card: this.phase === 'lobby' ? null : this.card,
      needle: this.needle,
      target: showTarget ? this.target : null,
      giverReady: this.phase === 'clue' ? this.giverReady : false,
      lastResult: lr ? { ...lr, points: solo ? null : lr.points } : null,
      revealUntil: this.revealUntil,
      winner: this.winner,
      length: this.length,
      lengthOptions: { points: POINT_TARGETS, rounds: ROUND_TARGETS },
      tie: this.tie,
      yourTeam: viewer.role === 'controller' ? viewer.team : null,
      zones: ZONES,
    };
  }
}

module.exports = {
  Game,
  scoreFor,
  clampNeedle,
  randomTarget,
  ZONES,
  WIN_SCORE,
  POINT_TARGETS,
  ROUND_TARGETS,
  MIN_TEAMS,
  MAX_TEAMS,
  REVEAL_MS,
  MAX_NAME_LENGTH,
  MILESTONE_STEP,
  SCALE_MIN,
  SCALE_MAX,
  TARGET_MIN,
  TARGET_MAX,
};
