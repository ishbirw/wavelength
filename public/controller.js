'use strict';

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'wavelength-token';

let socket = null;
let myTeam = null;
let lastState = null;
let sliderFocused = false;
let rejection = ''; // why the server turned this phone away, if it did

// crypto.randomUUID() only exists on secure origins (HTTPS or localhost), and
// phones reach the game over plain http://192.168.x.x, so don't rely on it.
function makeToken() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
let token = localStorage.getItem(TOKEN_KEY);
if (!token) {
  token = makeToken();
  localStorage.setItem(TOKEN_KEY, token);
}

function setError(text) {
  $('error').textContent = text || '';
}

function send(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${proto}://${location.host}/ws?role=controller&token=${encodeURIComponent(token)}`);
  if (!rejection) $('statusBadge').textContent = 'connecting';

  socket.onopen = () => {
    $('statusBadge').textContent = 'connected';
  };
  socket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'joined') {
      myTeam = msg.team;
      rejection = '';
      setError('');
    } else if (msg.type === 'state') {
      lastState = msg.state;
      myTeam = msg.state.yourTeam;
      render(msg.state);
    } else if (msg.type === 'error') {
      // An error before joining means the phone was refused
      if (myTeam === null) rejection = msg.error;
      setError(msg.error);
    }
  };
  socket.onclose = () => {
    if (rejection) {
      $('statusBadge').textContent = 'not joined';
      $('teamName').textContent = 'Not in the game';
      setError(`${rejection}. This phone will keep trying.`);
    } else {
      $('statusBadge').textContent = 'reconnecting';
      setError('Connection lost. Reconnecting, your team keeps its place.');
    }
    setTimeout(connect, 1000);
  };
}

// Two-tap button: the first tap arms it, the second tap sends the action.
// Used instead of confirm() popups.
let armed = false;
let armTimer = null;
function disarm() {
  armed = false;
  clearTimeout(armTimer);
  $('actionBtn').classList.remove('armed');
}

function show(id) {
  ['lobby', 'waiting', 'ready', 'play', 'revealed', 'ended'].forEach((s) => {
    $(s).classList.toggle('hidden', s !== id);
  });
}

function renderScores(state) {
  const box = $('scores');
  box.innerHTML = '';
  // Solo games hide scores
  box.classList.toggle('hidden', state.mode === 'solo');
  if (state.mode === 'solo') return;
  state.teams.forEach((team, i) => {
    const el = document.createElement('div');
    el.className = 'panel';
    el.style.borderTop = `8px solid ${team.color}`;
    el.innerHTML = `<div class="name"></div><div class="pts"></div>`;
    el.querySelector('.name').textContent = `${team.icon} ${team.name}` + (i === myTeam ? ' (you)' : '');
    el.querySelector('.pts').textContent = team.score;
    box.appendChild(el);
  });
}

function render(state) {
  $('teamName').textContent =
    myTeam === null ? 'Joining…' : (state.teams[myTeam] ? state.teams[myTeam].name : 'Team');
  renderScores(state);

  if (state.phase === 'lobby') {
    disarm();
    show('lobby');
    return;
  }

  if (state.phase === 'ended') {
    disarm();
    const winner = state.teams[state.winner];
    if (state.tie) {
      $('winnerText').textContent = "It's a tie!";
    } else {
      $('winnerText').textContent = winner && state.winner === myTeam
        ? 'Your team wins!'
        : `${winner ? winner.name : 'A team'} wins the game.`;
    }
    show('ended');
    return;
  }

  if (state.phase === 'reveal') {
    disarm();
    const r = state.lastResult;
    const label = window.Dial.zoneLabel(r.zone);
    $('resultText').textContent = state.mode === 'solo' ? label : `${label}: ${r.points ? `+${r.points} points` : 'no points'}`;
    // Sip messages, shown to every phone so the whole room sees them
    const lines = (r.drinks || []).map((d) => {
      const name = state.teams[d.team] ? state.teams[d.team].name : 'A team';
      return d.kind === 'team'
        ? `${name} scored nothing. ${name} all take a sip.`
        : `${name} reached ${d.milestone}. Everybody takes a sip!`;
    });
    $('drinkText').innerHTML = lines.map((t) => `<div>${t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>`).join('');
    $('drinkText').classList.toggle('show', lines.length > 0);
    Dial.render($('revealDial'), {
      needle: state.needle,
      target: state.target,
      zones: state.zones,
      showTarget: true,
    });
    show('revealed');
    return;
  }

  const isMyTurn = state.turn === myTeam;
  if (!isMyTurn) {
    disarm();
    const teamName = state.teams[state.turn] ? state.teams[state.turn].name : 'Another team';
    $('waitingText').textContent = state.phase === 'clue'
      ? `${teamName} is giving the clue.`
      : `${teamName} is guessing.`;
    show('waiting');
    return;
  }

  // My team is up. Before the clue-giver confirms, show nothing secret.
  const clueMode = state.phase === 'clue';
  if (clueMode && !state.giverReady) {
    show('ready');
    return;
  }

  // Clue stage (I see the target, I cannot move the needle) or guess stage
  // (target hidden, the team moves the needle and locks in).
  show('play');
  const card = state.card || { left: '', right: '' };
  $('leftLabel').textContent = card.left;
  $('rightLabel').textContent = card.right;

  $('playHint').textContent = clueMode
    ? 'Say your clue out loud. Then hand the phone to your team.'
    : 'Discuss with your team. Move the needle, then lock in.';

  Dial.render($('playDial'), {
    needle: state.needle,
    target: state.target,
    zones: state.zones,
    showTarget: clueMode && state.target !== null,
  });

  $('sliderWrap').classList.toggle('hidden', clueMode);
  const slider = $('slider');
  if (!sliderFocused) slider.value = state.needle;

  const btn = $('actionBtn');
  if (clueMode) {
    btn.dataset.label = 'Hide target & hand phone over';
    btn.dataset.armedLabel = 'Tap again to hide the target';
  } else {
    btn.dataset.label = 'Lock in';
    btn.dataset.armedLabel = 'Tap again to lock in';
  }
  if (!armed) btn.textContent = btn.dataset.label;
}

$('slider').addEventListener('pointerdown', () => { sliderFocused = true; });
$('slider').addEventListener('pointerup', () => { sliderFocused = false; });
$('slider').addEventListener('pointercancel', () => { sliderFocused = false; });
$('slider').addEventListener('input', (e) => {
  const value = Number(e.target.value);
  send({ type: 'move', value });
});

$('readyBtn').addEventListener('click', () => {
  send({ type: 'ready' });
});

$('actionBtn').addEventListener('click', () => {
  const btn = $('actionBtn');
  if (!lastState || lastState.phase === 'reveal' || lastState.phase === 'ended') return;
  if (!armed) {
    armed = true;
    btn.classList.add('armed');
    btn.textContent = btn.dataset.armedLabel;
    armTimer = setTimeout(() => {
      disarm();
      btn.textContent = btn.dataset.label;
    }, 3000);
    return;
  }
  // Second tap: send the action for the current phase.
  disarm();
  send({ type: lastState.phase === 'clue' ? 'hide' : 'lock' });
});

$('renameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  send({ type: 'rename', name: $('nameInput').value });
  $('nameInput').blur();
});

connect();
