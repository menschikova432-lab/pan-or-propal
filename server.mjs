import {createServer} from 'node:http';
import {randomBytes, randomInt, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {extname, resolve, sep} from 'node:path';
import bank from './assets/terms.js';
import {FIGHT_DELAY, guessLetter, makeRound, publicRound} from './assets/contig/round.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const rooms = new Map();
const roomLifetime = 4 * 60 * 60 * 1000;
const presenceTimeout = 12_000;
const maxRooms = 500;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

setInterval(() => {
  const cutoff = Date.now() - roomLifetime;
  for (const [id, room] of rooms) {
    if (room.lastActivity < cutoff) rooms.delete(id);
  }
}, 60_000).unref();

function json(response, status, data) {
  response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(data));
}

async function body(request) {
  let payload = '';
  for await (const chunk of request) {
    payload += chunk;
    if (Buffer.byteLength(payload) > 1024) throw new Error('Request is too large');
  }
  const parsed = JSON.parse(payload || '{}');
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
  return parsed;
}

function player(name, token = randomBytes(32).toString('hex')) {
  return {name, token, ready: false, lastSeen: Date.now(), guesses: new Set()};
}

function state(room, participant, now) {
  const turn = room.startAt !== null && now >= room.startAt + FIGHT_DELAY;
  return {
    serverNow: now,
    startAt: room.startAt,
    players: room.players.map(({name, ready, lastSeen}) => ({name, ready, connected: now - lastSeen < presenceTimeout})),
    slot: room.players.indexOf(participant),
    round: turn ? publicRound(room.round, participant.guesses) : null,
  };
}

async function api(request, response, pathname) {
  if (request.method === 'POST' && pathname === '/api/contig/rooms') {
    const data = await body(request);
    if (rooms.size >= maxRooms) return json(response, 503, {error: 'Room capacity reached'});
    const name = typeof data.name === 'string' ? data.name.trim().slice(0, 28) : '';
    if (!name) return json(response, 400, {error: 'Name required'});
    const id = randomUUID();
    const host = player(name);
    rooms.set(id, {players: [host], round: makeRound(bank[randomInt(bank.length)]), startAt: null, lastActivity: Date.now()});
    return json(response, 201, {id, token: host.token});
  }

  const match = pathname.match(/^\/api\/contig\/rooms\/([a-f0-9-]{36})(?:\/(join|ready|letter))?$/);
  if (!match) return json(response, 404, {error: 'Unknown endpoint'});
  const [, id, action] = match;
  const room = rooms.get(id);
  if (!room) return json(response, 404, {error: 'Room not found'});
  const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  let participant = room.players.find(candidate => candidate.token === token);
  const now = Date.now();

  if (action === 'join' && request.method === 'POST') {
    if (!token) return json(response, 400, {error: 'A session token is required'});
    if (!participant) {
      if (room.players.length === 2) return json(response, 409, {error: 'Room is full'});
      participant = player('Игрок 2', token);
      room.players.push(participant);
    }
  } else {
    if (!participant) return json(response, 403, {error: 'Room membership required'});
    if (action === 'ready' && request.method === 'POST') {
      participant.ready = true;
      if (room.startAt === null && room.players.length === 2 &&
          room.players.every(candidate => candidate.ready)) room.startAt = now + 1600;
    } else if (action === 'letter' && request.method === 'POST') {
      const {letter} = await body(request);
      if (room.startAt === null || Date.now() < room.startAt + FIGHT_DELAY) {
        return json(response, 409, {error: 'Round has not started'});
      }
      guessLetter(room.round, participant.guesses, letter);
    } else if (action || request.method !== 'GET') {
      return json(response, 405, {error: 'Method not allowed'});
    }
  }

  participant.lastSeen = room.lastActivity = Date.now();
  return json(response, 200, state(room, participant, room.lastActivity));
}

async function asset(request, response, pathname) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json(response, 405, {error: 'Method not allowed'});
  }
  const path = resolve(root, pathname === '/' ? 'index.html' : '.' + pathname);
  const allowed = path === resolve(root, 'index.html') ||
    (path.startsWith(resolve(root, 'assets') + sep) && Object.hasOwn(mime, extname(path)));
  if (!allowed) return json(response, 404, {error: 'File not found'});
  try {
    const data = await readFile(path);
    response.writeHead(200, {
      'Content-Type': mime[extname(path)],
      'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : data);
  } catch {
    return json(response, 404, {error: 'File not found'});
  }
}

const server = createServer(async (request, response) => {
  try {
    const {pathname} = new URL(request.url, 'http://localhost');
    if (pathname.startsWith('/api/')) await api(request, response, pathname);
    else await asset(request, response, pathname);
  } catch {
    if (!response.headersSent) json(response, 400, {error: 'Invalid request'});
  }
});

const port = Number(process.env.CONTIG_PORT ?? 3000);
server.listen(port, '0.0.0.0', () => process.stdout.write(`Mortal Contig HTTP :${port}\n`));
