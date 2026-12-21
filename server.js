'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { Game, REVEAL_MS } = require('./lib/game');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CARDS_PATH = path.join(__dirname, 'data', 'cards.json');

const cards = JSON.parse(fs.readFileSync(CARDS_PATH, 'utf8'));
const game = new Game(cards);

// Connected clients: { ws, role, token }. A controller's team index is looked
// up by token each time, because lobby disconnects can shift the indexes.
const clients = new Set();

function viewerFor(client) {
  if (client.role === 'host') return { role: 'host', team: null };
  const index = client.token ? game.teamIndexFor(client.token) : -1;
  return { role: 'controller', team: index === -1 ? null : index };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function lanAddress() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      // Always fetch the latest page files, so phones don't run stale code
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/') return serveFile(res, path.join(PUBLIC_DIR, 'host.html'));
  if (url.pathname === '/controller') return serveFile(res, path.join(PUBLIC_DIR, 'controller.html'));

  if (url.pathname === '/api/join') {
    const base = `http://${lanAddress()}:${PORT}`;
    const joinUrl = `${base}/controller`;
    try {
      const qr = await QRCode.toDataURL(joinUrl, { margin: 1, width: 320 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: joinUrl, hostUrl: `${base}/`, qr }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Could not create QR code' }));
    }
    return;
  }

  // Static files under /public only.
  const safe = path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safe);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end();
    return;
  }
  serveFile(res, filePath);
});

const wss = new WebSocketServer({ server, path: '/ws' });

function sendTo(client, payload) {
  if (client.ws.readyState === client.ws.OPEN) {
    client.ws.send(JSON.stringify(payload));
  }
}

function broadcast() {
  for (const client of clients) {
    sendTo(client, { type: 'state', state: game.viewFor(viewerFor(client)) });
  }
}

// After a reveal the next team's round starts automatically.
let revealTimer = null;

function clearRevealTimer() {
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
  }
}

function scheduleNextRound() {
  clearRevealTimer();
  revealTimer = setTimeout(() => {
    revealTimer = null;
    game.nextRound();
    broadcast();
  }, REVEAL_MS);
}

function handleHostMessage(msg) {
  switch (msg.type) {
    case 'start':
      return game.start();
    case 'setDrinking':
      return game.setDrinking(msg.on);
    case 'setLength':
      return game.setLength(msg.mode, msg.value);
    case 'restart': // Quit: stop everything and return to the lobby
      clearRevealTimer();
      return game.restart();
    default:
      return { ok: false, error: 'Unknown host action' };
  }
}

function handleControllerMessage(team, msg) {
  if (team === null) return { ok: false, error: 'Your phone is not in a team' };
  switch (msg.type) {
    case 'move':
      return game.moveNeedle(team, msg.value);
    case 'ready':
      return game.ready(team);
    case 'hide':
      return game.hideTarget(team);
    case 'rename':
      return game.rename(team, msg.name);
    case 'lock': {
      const result = game.lock(team);
      if (result.ok && game.phase === 'reveal') scheduleNextRound();
      return result;
    }
    default:
      return { ok: false, error: 'Unknown controller action' };
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const role = url.searchParams.get('role');
  const client = { ws, role: null, token: null };

  if (role === 'host') {
    client.role = 'host';
  } else if (role === 'controller') {
    const token = url.searchParams.get('token') || crypto.randomUUID();
    const joined = game.join(token);
    if (!joined.ok) {
      sendTo(client, { type: 'error', error: joined.error });
      ws.close();
      return;
    }
    client.role = 'controller';
    client.token = token;
    sendTo(client, { type: 'joined', token, team: joined.team });
  } else {
    sendTo(client, { type: 'error', error: 'Unknown role' });
    ws.close();
    return;
  }

  clients.add(client);
  broadcast();

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const result =
      client.role === 'host'
        ? handleHostMessage(msg)
        : handleControllerMessage(viewerFor(client).team, msg);
    if (result && result.ok === false) {
      sendTo(client, { type: 'error', error: result.error });
    }
    broadcast();
  });

  ws.on('close', () => {
    clients.delete(client);
    if (client.token) game.disconnect(client.token);
    broadcast();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Wavelength running on port ${PORT}`);
  console.log(`Host screen:      http://localhost:${PORT}/`);
  console.log(`Phones join at:   http://${lanAddress()}:${PORT}/controller`);
});
