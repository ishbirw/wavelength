'use strict';

const $ = (id) => document.getElementById(id);
let socket = null;
let lastState = null;

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${proto}://${location.host}/ws?role=host`);
  socket.onopen = () => showError('');
  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'state') render(msg.state);
    if (msg.type === 'error') showError(msg.error, 4000);
  };
  socket.onclose = () => {
    showError('Connection lost. Reconnecting, the game is still running.');
    setTimeout(connect, 1000);
  };
}

function send(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

// Shown over whichever screen is up. With no duration it stays until cleared.
let errorTimer = null;
function showError(text, duration) {
  clearTimeout(errorTimer);
  $('banner').textContent = text;
  $('banner').classList.toggle('hidden', !text);
  if (duration) errorTimer = setTimeout(() => showError(''), duration);
}

// Two-tap button: the first tap arms it, the second tap runs the action.
// This replaces browser confirm() popups.
function twoTap(button, armedLabel, action) {
  const label = button.dataset.label || button.textContent;
  button.dataset.label = label;
  let timer = null;
  button.addEventListener('click', () => {
    if (button.dataset.armed === '1') {
      clearTimeout(timer);
      button.dataset.armed = '';
      button.classList.remove('armed');
      button.textContent = label;
      action();
      return;
    }
    button.dataset.armed = '1';
    button.classList.add('armed');
    button.textContent = armedLabel;
    timer = setTimeout(() => {
      button.dataset.armed = '';
      button.classList.remove('armed');
      button.textContent = label;
    }, 3000);
  });
}

function renderScoreboard(state, activeIndex) {
  const board = $('scoreboard');
  board.innerHTML = '';
  // Solo games hide the scoreboard entirely
  if (state.mode === 'solo') {
    board.classList.add('hidden');
    return;
  }
  board.classList.remove('hidden');
  state.teams.forEach((team, i) => {
    const box = document.createElement('div');
    box.className = 'panel score' + (i === activeIndex ? ' active' : '');
    box.style.borderTop = `10px solid ${team.color}`;
    box.innerHTML = `<div class="name"></div><div class="pts"></div><div class="goal"></div>`;
    box.querySelector('.name').textContent = `${team.icon} ${team.name}` + (team.connected ? '' : ' (offline)');
    box.querySelector('.pts').textContent = team.score;
    box.querySelector('.goal').textContent = state.length.mode === 'points'
      ? `first to ${state.length.value}`
      : `round ${Math.min(state.round, state.length.value)} of ${state.length.value}`;
    board.appendChild(box);
  });
}

// Length controls: the value list depends on the chosen mode, so rebuild it only when the mode changes.
function renderLengthControls(state) {
  const modeSel = $('lengthMode');
  const valueSel = $('lengthValue');
  modeSel.value = state.length.mode;
  if (valueSel.dataset.mode !== state.length.mode) {
    valueSel.innerHTML = '';
    for (const v of state.lengthOptions[state.length.mode]) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = state.length.mode === 'points' ? `${v} points` : `${v} rounds`;
      valueSel.appendChild(opt);
    }
    valueSel.dataset.mode = state.length.mode;
  }
  valueSel.value = state.length.value;
}

function renderLobby(state) {
  renderLengthControls(state);
  $('lobby').classList.remove('hidden');
  $('game').classList.add('hidden');
  $('ended').classList.add('hidden');

  const list = $('teamList');
  list.innerHTML = '';
  if (state.teams.length === 0) {
    const li = document.createElement('li');
    li.className = 'off';
    li.textContent = 'No phones connected yet';
    list.appendChild(li);
  }
  state.teams.forEach((team) => {
    const li = document.createElement('li');
    li.textContent = `${team.icon} ${team.name}${team.connected ? '' : ' (offline)'}`;
    li.style.borderLeftColor = team.color;
    list.appendChild(li);
  });

  const start = $('startBtn');
  const count = state.teams.length;
  if (count === 0) {
    start.disabled = true;
    start.textContent = 'Start game';
    $('lobbyNote').textContent = '';
  } else if (count === 1) {
    start.disabled = false;
    start.textContent = 'Start solo game';
    $('lobbyNote').textContent = 'One phone connected. A solo game hides the scores and has no winner.';
  } else {
    start.disabled = false;
    start.textContent = 'Start game';
    $('lobbyNote').textContent = '';
  }
}

// Text for each drinking event in the last round
function drinkLines(state) {
  const r = state.lastResult;
  if (!r || !r.drinks) return [];
  return r.drinks.map((d) => {
    const name = state.teams[d.team] ? state.teams[d.team].name : 'A team';
    if (d.kind === 'team') return `${name} scored nothing. ${name} all take a sip.`;
    return `${name} reached ${d.milestone}. Everybody takes a sip!`;
  });
}

function renderGame(state) {
  $('lobby').classList.add('hidden');
  $('ended').classList.add('hidden');
  $('game').classList.remove('hidden');

  const team = state.teams[state.turn] ? state.teams[state.turn].name : '';
  renderScoreboard(state, state.turn);

  const card = state.card || { left: '', right: '' };
  $('leftLabel').textContent = card.left;
  $('rightLabel').textContent = card.right;

  const revealed = state.phase === 'reveal';
  Dial.render($('dial'), {
    needle: state.needle,
    target: state.target,
    zones: state.zones,
    showTarget: revealed,
  });

  if (state.phase === 'clue') {
    $('status').textContent = state.giverReady
      ? `${team} is giving the clue`
      : `${team} is up. Waiting for the clue-giver to confirm`;
    $('result').textContent = '';
    $('countdown').textContent = '';
  } else if (state.phase === 'guess') {
    $('status').textContent = `${team} is guessing. Discuss, then lock in`;
    $('result').textContent = '';
    $('countdown').textContent = '';
  } else if (revealed) {
    const r = state.lastResult;
    const label = window.Dial.zoneLabel(r.zone);
    $('status').textContent = `${team} locked in`;
    // Solo games never show points
    $('result').textContent = state.mode === 'solo'
      ? label
      : `${label}: ${r.points ? `+${r.points}` : 'no points'} for ${state.teams[r.team].name}`;
  }

  const lines = revealed ? drinkLines(state) : [];
  const drinks = $('drinks');
  drinks.innerHTML = '';
  lines.forEach((text) => {
    const div = document.createElement('div');
    div.textContent = text;
    drinks.appendChild(div);
  });
  drinks.classList.toggle('show', lines.length > 0);
}

function renderEnded(state) {
  $('lobby').classList.add('hidden');
  $('game').classList.add('hidden');
  $('ended').classList.remove('hidden');
  const winner = state.teams[state.winner];
  if (state.tie) $('winnerLine').textContent = "It's a tie!";
  else $('winnerLine').textContent = winner ? `${winner.name} wins!` : 'Game over';
  const board = $('finalScores');
  board.innerHTML = '';
  // Solo games have no scores to show
  board.classList.toggle('hidden', state.mode === 'solo');
  if (state.mode === 'solo') return;
  // Highest score first
  state.teams.slice().sort((a, b) => b.score - a.score).forEach((team) => {
    const box = document.createElement('div');
    box.className = 'panel score';
    box.style.borderTop = `10px solid ${team.color}`;
    box.innerHTML = `<div class="name"></div><div class="pts"></div>`;
    box.querySelector('.name').textContent = `${team.icon} ${team.name}`;
    box.querySelector('.pts').textContent = team.score;
    board.appendChild(box);
  });
}

// Play a sound when something changes, so the room hears the moment it happens.
// Only transitions are announced, so a reconnect does not replay old sounds.
function announce(prev, state) {
  if (!prev) return;
  if (state.phase === 'reveal' && prev.phase !== 'reveal' && state.lastResult) {
    window.Sound.play(state.lastResult.zone);
  } else if (state.phase === 'ended' && prev.phase !== 'ended') {
    window.Sound.play('win');
  } else if (state.phase === 'clue' && (prev.phase !== 'clue' || prev.turn !== state.turn)) {
    window.Sound.play('turn');
  }
}

function render(state) {
  const prev = lastState;
  announce(prev, state);
  lastState = state;
  // The drinking toggle is only used in the lobby; during play just show whether it's on
  $('drinkToggle').checked = Boolean(state.drinking);
  $('drinkBadge').classList.toggle('hidden', !state.drinking || state.phase === 'lobby');
  if (state.phase === 'lobby') renderLobby(state);
  else if (state.phase === 'ended') renderEnded(state);
  else renderGame(state);
}

// Countdown to the next team's turn while the result is on screen.
setInterval(() => {
  if (!lastState || lastState.phase !== 'reveal' || !lastState.revealUntil) {
    $('countdown').textContent = '';
    return;
  }
  const secs = Math.max(0, Math.ceil((lastState.revealUntil - Date.now()) / 1000));
  const nextTeam = lastState.teams[(lastState.turn + 1) % lastState.teams.length];
  $('countdown').textContent = `${nextTeam ? nextTeam.name : 'Next team'} is up in ${secs}s`;
}, 250);

async function loadJoinInfo() {
  const res = await fetch('/api/join');
  const info = await res.json();
  $('qr').src = info.qr;
  $('joinUrl').textContent = info.url;
  $('hostUrl').textContent = info.hostUrl;
}

// Keep a phone used as the host screen from sleeping. Browsers that don't
// support the Screen Wake Lock API just skip this.
async function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    $('wake').textContent = 'Screen will stay on while this page is open.';
    lock.addEventListener('release', () => { $('wake').textContent = ''; });
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible') {
        try { await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ }
      }
    });
  } catch (e) {
    // Not allowed here (for example, low battery mode); the screen may sleep.
  }
}

$('startBtn').addEventListener('click', () => send({ type: 'start' }));
$('drinkToggle').addEventListener('change', (e) => send({ type: 'setDrinking', on: e.target.checked }));
twoTap($('quitBtn'), 'Tap again to quit', () => send({ type: 'restart' }));
$('newGameBtn').addEventListener('click', () => send({ type: 'restart' }));

loadJoinInfo();
keepAwake();
connect();

// Mute button: remembers the choice on this device.
const muteBtn = $('muteBtn');
function paintMute() {
  const muted = window.Sound.isMuted();
  muteBtn.textContent = muted ? 'Sound: off' : 'Sound: on';
}
muteBtn.addEventListener('click', () => {
  window.Sound.setMuted(!window.Sound.isMuted());
  paintMute();
});
paintMute();

// Length controls send the whole choice each time. Changing the mode picks that mode's first value.
$('lengthMode').addEventListener('change', () => {
  const mode = $('lengthMode').value;
  const first = lastState ? lastState.lengthOptions[mode][0] : null;
  if (first !== null) send({ type: 'setLength', mode, value: first });
});
$('lengthValue').addEventListener('change', () => {
  send({ type: 'setLength', mode: $('lengthMode').value, value: Number($('lengthValue').value) });
});
