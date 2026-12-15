import {FIGHT_DELAY, guessLetter, makeRound, publicRound} from './round.mjs';
import {startScene} from './scene.mjs';
import {cast} from '../mortal-contig/fighters.mjs';

const arena = document.querySelector('#mortalContig');
const rules = arena.querySelector('.contig-rules');
const confirm = arena.querySelector('.contig-ok');
const signal = arena.querySelector('.contig-signal');
const panel = arena.querySelector('.contig-panel');
const hint = arena.querySelector('.contig-hint');
const word = arena.querySelector('.contig-word');
const keyboard = arena.querySelector('.contig-keyboard');
const labels = [...arena.querySelectorAll('[data-name]')];
const apiPath = 'api/contig/rooms';
const waitText = 'Ожидание второго игрока…';
const readyWaitText = 'Ожидание готовности соперника…';
const roomKey = id => `mortal-contig:${id}`;

let session;
let scene;
let audio;
let lastSignal;
let renderedRound;

function endpoint(suffix = '') {
  return new URL(apiPath + suffix, document.baseURI);
}

async function request(url, {method = 'GET', token, data} = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw Object.assign(new Error('Room request failed'), {status: response.status});
  return response.json();
}

async function createRoom(name) {
  const {id, token} = await request(endpoint(), {method: 'POST', data: {name}});
  sessionStorage.setItem(roomKey(id), token);
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('contig', id);
  return {id, token, url: url.href};
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function showArena() {
  if (session) {
    clearTimeout(session.pollTimer);
    cancelAnimationFrame(session.animation);
  }
  goTo('mortalContig');
  scene ??= startScene(arena, cast);
  panel.hidden = keyboard.hidden = true;
  renderedRound = undefined;
  labels.forEach(label => { label.textContent = ''; });
  if (rules.open) rules.close();
  confirm.disabled = false;
  lastSignal = undefined;
  setSignal('');
}

function unlockSound() {
  if (!window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch {
    // The animation is also usable when the browser blocks audio.
  }
}

function cueSound(fight) {
  if (audio?.state !== 'running') return;
  const start = audio.currentTime;
  const duration = fight ? .38 : .16;
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  oscillator.type = fight ? 'triangle' : 'sine';
  oscillator.frequency.setValueAtTime(fight ? 182 : 118, start);
  oscillator.frequency.exponentialRampToValueAtTime(fight ? 42 : 62, start + duration);
  volume.gain.setValueAtTime(.001, start);
  volume.gain.exponentialRampToValueAtTime(fight ? .32 : .19, start + .019);
  volume.gain.exponentialRampToValueAtTime(.001, start + duration);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function setSignal(text, phase = '') {
  if (text === lastSignal) return;
  lastSignal = text;
  signal.textContent = text;
  signal.dataset.phase = phase;
  if (!phase) return;
  cueSound(phase === 'fight');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  signal.animate([
    {opacity: 0, transform: 'scale(1.13)'},
    {opacity: 1, transform: 'scale(1)', offset: .19},
    {opacity: 1, transform: 'scale(1)'},
  ], {duration: 240, easing: 'ease-out'});
}

function useRules(visible) {
  if (visible && !rules.open) rules.showModal();
  else if (!visible && rules.open) rules.close();
}

function setNames(players) {
  labels.forEach((element, index) => {
    const name = players[index]?.name ?? '';
    if (element.textContent !== name) element.textContent = name;
  });
}

function updateKeyboard(keys) {
  const rows = keys.map(row => {
    const container = document.createElement('div');
    container.className = 'contig-key-row';
    for (const letter of row) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.key = button.textContent = letter;
      container.append(button);
    }
    return container;
  });
  keyboard.replaceChildren(...rows);
}

function updatePanel(data) {
  if (renderedRound?.hint !== data.hint) {
    hint.textContent = data.hint;
    updateKeyboard(data.keys);
  }
  if (JSON.stringify(renderedRound?.cells) !== JSON.stringify(data.cells)) {
    const fragments = data.cells.map(cell => {
      const element = document.createElement('span');
      element.className = cell.separator ? 'contig-separator' : 'contig-cell';
      element.textContent = cell.separator ?? cell.letter;
      element.setAttribute('aria-hidden', 'true');
      return element;
    });
    word.replaceChildren(...fragments);
    word.setAttribute('aria-label', data.cells.map(cell => cell.separator ?? (cell.letter || 'пусто')).join(' '));
  }
  renderedRound = data;
  keyboard.querySelectorAll('button').forEach(button => { button.disabled = session.guesses.has(button.dataset.key); });
  panel.hidden = keyboard.hidden = false;
}

function clock(current) {
  if (session !== current) return;
  const elapsed = current.online ?
    Date.now() + current.offset - current.startAt :
    performance.now() - current.startAt;
  if (elapsed < 0) setSignal('');
  else if (elapsed < FIGHT_DELAY) setSignal(String(3 - Math.floor(elapsed / 1000)), 'count');
  else if (elapsed < FIGHT_DELAY + 900) setSignal('FIGHT!', 'fight');
  else setSignal('');

  if (elapsed >= FIGHT_DELAY) {
    if (!current.online && !current.round) {
      current.round = publicRound(current.localRound, current.guesses);
      updatePanel(current.round);
    } else if (current.online && current.round && panel.hidden) {
      updatePanel(current.round);
    }
  }

  if (elapsed < FIGHT_DELAY + 900 || (current.online && !current.round)) {
    current.animation = requestAnimationFrame(() => clock(current));
  }
}

function accept(current, data, sentAt) {
  if (session !== current || data.serverNow < current.lastState) return;
  const arrivedAt = Date.now();
  const latency = arrivedAt - sentAt;
  if (latency < current.bestLatency) {
    current.bestLatency = latency;
    current.offset = data.serverNow - (arrivedAt + sentAt) / 2;
  }
  current.lastState = data.serverNow;
  setNames(data.players);
  const self = data.players[data.slot];
  if (data.startAt !== null) {
    useRules(false);
    if (data.round) {
      current.round = data.round;
      if (!panel.hidden) updatePanel(data.round);
    }
    if (current.startAt === null) {
      current.startAt = data.startAt;
      clock(current);
    }
    return;
  }
  const bothConnected = data.players.length === 2 && data.players.every(player => player.connected);
  useRules(bothConnected && !self.ready);
  setSignal(!bothConnected ? waitText : self.ready ? readyWaitText : '');
}

async function sync(current, action = '', data) {
  const sentAt = Date.now();
  const url = endpoint(`/${current.id}${action ? '/' + action : ''}`);
  const result = await request(url, {token: current.token, method: action ? 'POST' : 'GET', data});
  accept(current, result, sentAt);
}

function reportUnavailable(current, error) {
  if (session !== current) return;
  useRules(false);
  if (error.status === 404 || error.status === 403 || error.status === 409) {
    current.closed = true;
    setSignal(error.status === 409 ? 'В комнате уже два игрока.' : 'Комната недоступна.');
  } else if (current.startAt === null) {
    setSignal('Связь с сервером прервана. Подключение…');
  }
}

async function poll(current) {
  if (session !== current || current.closed) return;
  try {
    await sync(current, current.needsJoin ? 'join' : '');
    current.needsJoin = false;
  } catch (error) {
    reportUnavailable(current, error);
  }
  if (session === current && !current.closed) current.pollTimer = setTimeout(() => poll(current), 380);
}

function openOnline(id, token, name, needsJoin) {
  showArena();
  session = {
    online: true, id, token, needsJoin, guesses: new Set(), startAt: null,
    offset: 0, bestLatency: Infinity, lastState: -Infinity,
  };
  if (name) setNames([{name}]);
  setSignal(waitText);
  poll(session);
}

function open({playType, playerName, room}) {
  if (playType === 'friend' && room) {
    openOnline(room.id, room.token, playerName, false);
    return;
  }
  showArena();
  session = {online: false, guesses: new Set(), startAt: null};
  if (playType === 'friend') {
    setNames([{name: playerName}]);
    setSignal('Сервер Mortal Contig недоступен.');
    return;
  }
  setNames([{name: playerName || 'Игрок'}, {name: 'Компьютер'}]);
  session.localRound = makeRound(bank[Math.floor(Math.random() * bank.length)]);
  useRules(true);
}

confirm.addEventListener('click', async () => {
  const current = session;
  unlockSound();
  confirm.disabled = true;
  if (!current.online) {
    useRules(false);
    current.startAt = performance.now() + 200;
    clock(current);
    return;
  }
  let failed = false;
  try {
    await sync(current, 'ready');
  } catch {
    failed = true;
  }
  if (session !== current) return;
  confirm.disabled = false;
  if (failed && rules.open) confirm.focus();
});

rules.addEventListener('cancel', event => event.preventDefault());

async function enterLetter(raw) {
  const current = session;
  if (!renderedRound || panel.hidden || !current?.round || raw.length !== 1) return;
  const letter = raw.toUpperCase();
  if (!renderedRound.keys.some(row => row.includes(letter)) || current.guesses.has(letter)) return;
  current.guesses.add(letter);
  if (!current.online) {
    current.round = guessLetter(current.localRound, current.guesses, letter);
    updatePanel(current.round);
    return;
  }
  try {
    await sync(current, 'letter', {letter});
  } catch {
    current.guesses.delete(letter);
    if (session === current && !panel.hidden) updatePanel(current.round);
  }
}

keyboard.addEventListener('click', event => {
  const button = event.target.closest('[data-key]');
  if (button) enterLetter(button.dataset.key);
});

document.addEventListener('keydown', event => {
  if (!arena.classList.contains('active') || event.repeat || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
  enterLetter(event.key);
});

window.mortalContig = {createRoom, open, setFighter: (...args) => scene?.setFighter(...args)};

const invitation = new URLSearchParams(location.search).get('contig');
if (invitation && /^[a-f0-9-]{36}$/.test(invitation)) {
  const token = sessionStorage.getItem(roomKey(invitation)) ?? randomToken();
  sessionStorage.setItem(roomKey(invitation), token);
  openOnline(invitation, token, '', true);
}
