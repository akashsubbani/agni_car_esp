'use strict';
const { pace, parseLocal, planWire, addressed, isStop } = window.CarParser;
const CarAnswers = window.CarAnswers, CarScenes = window.CarScenes;
const $ = id => document.getElementById(id);

/* ---------- Settings (kept on this tablet) ---------- */
const DEFAULTS = { lang: 'en-IN', driveS: 2, turnMs: 400, cm2s: 60, needName: true, sayOk: true, obs: true, dark: false };
let cfg = Object.assign({}, DEFAULTS), carNames = ['Buddy'];
try { Object.assign(cfg, JSON.parse(localStorage.getItem('talkingcar') || '{}')); } catch (e) { /* use defaults */ }
function showSettings() {
  Object.keys(DEFAULTS).forEach(k => { const el = $(k); if (el.type === 'checkbox') el.checked = cfg[k]; else el.value = cfg[k]; });
}
function showTheme() {
  document.documentElement.dataset.theme = cfg.dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = cfg.dark ? '#0d0807' : '#fbf6f1';
}
function readSettings() {
  Object.keys(DEFAULTS).forEach(k => { const el = $(k); cfg[k] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
  cfg.driveS = Math.min(10, Math.max(0.5, Number(cfg.driveS) || DEFAULTS.driveS));
  cfg.turnMs = Math.min(3000, Math.max(100, Number(cfg.turnMs) || DEFAULTS.turnMs));
  cfg.cm2s = Math.min(600, Math.max(4, Number(cfg.cm2s) || DEFAULTS.cm2s));
  try { localStorage.setItem('talkingcar', JSON.stringify(cfg)); } catch (e) { /* private mode */ }
  showSettings(); showTheme();
}
showSettings(); showTheme();

const state = { speed: 70, lights: false, dist: -1, moving: 'STOP' };

/* ---------- Conversation on screen ---------- */
function log(text, who) {
  const d = document.createElement('div');
  d.className = 'msg ' + (who || 'sys');
  d.textContent = text;
  $('log').appendChild(d);
  while ($('log').children.length > 80) $('log').firstChild.remove();
  $('log').scrollTop = $('log').scrollHeight;
}
// The small drawing beside the car, shown only while it is talking about that thing.
function hideScene() { document.querySelector('.stage').classList.remove('showing'); }
function showScene(id, label) {
  const scene = CarScenes.art[id];
  if (!scene || !speaking) return;
  $('show').firstElementChild.innerHTML = scene[1];
  $('show').lastElementChild.textContent = label || scene[0];
  document.querySelector('.stage').classList.add('showing');
}
let hintText = 'Tap to talk';
let face = '';
function mood(m, hint) {
  const f = { idle: 'I', listening: 'L', speaking: 'T' }[m];
  if (f !== face) { face = f; send('FACE ' + f); }  // the car's screen shows the same mood
  $('face').dataset.mood = m;
  if (m !== 'speaking') hideScene();
  hintText = hint || { idle: 'Tap to talk', listening: 'Listening', speaking: 'Tap to interrupt' }[m];
  $('faceHint').textContent = hintText;
}

/* ---------- The fire car on screen ---------- */
const stage = document.querySelector('.stage');
const SOS = {
  off: "I'm out of spark. Please connect me!",
  lighting: 'Looking for my spark',
  seeking: 'Oh no, I lost my spark! Trying to find it',
  lost: 'I lost my spark! Please connect me',
};
let quiet = null;
function flash(name, ms) {
  stage.classList.remove(name); void stage.offsetWidth;  // restart it if it is already playing
  stage.classList.add(name);
  setTimeout(() => stage.classList.remove(name), ms);
}
function showCar(link) {
  if (link === 'on' && stage.dataset.link !== 'on') flash('lit', 1500);
  stage.dataset.link = link === 'lighting' ? 'seeking' : link;
  if (link !== 'on') showDrive('STOP');
  $('sosText').textContent = SOS[link] || '';
}
// Called only with what the car reports, so the picture never moves on its own.
function showDrive(move, speed) {
  clearTimeout(quiet);
  if (move !== 'STOP') {
    quiet = setTimeout(() => showDrive('STOP'), 1600);  // reports come twice a second
    stage.style.setProperty('--roll', (1.1 - Math.min(100, speed || 70) * 0.008).toFixed(2) + 's');
  }
  stage.dataset.drive = move;
}

/* ---------- Bluetooth (Nordic UART Service on the ESP32) ---------- */
const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const enc = new TextEncoder(), dec = new TextDecoder();
let device = null, rx = null, chain = Promise.resolve(), wantLink = false, wasLinked = false, beat = null;

async function openLink() {
  const server = await device.gatt.connect();
  const svc = await server.getPrimaryService(NUS);
  const tx = await svc.getCharacteristic(NUS_TX);
  await tx.startNotifications();
  tx.addEventListener('characteristicvaluechanged', e => fromCar(dec.decode(e.target.value)));
  rx = await svc.getCharacteristic(NUS_RX);
  chain = Promise.resolve();
  send('V ' + state.speed);
  send('OBS ' + (cfg.obs ? 1 : 0));
  send('LED ' + (state.lights ? 1 : 0));
  send('FACE ' + (face || 'I'));
  clearInterval(beat);
  beat = setInterval(() => send('HB'), 700);  // the car stops if this goes quiet
  wasLinked = true;
  showLink();
  keepAwake();
}
async function connect() {
  if (!navigator.bluetooth) { log('This browser has no Bluetooth. Open this page in Chrome on the Android tablet.'); return; }
  $('relight').disabled = true;
  try {
    const picked = await navigator.bluetooth.requestDevice({ filters: [{ services: [NUS] }, { namePrefix: 'AI-Car' }], optionalServices: [NUS] });
    if (picked !== device) picked.addEventListener('gattserverdisconnected', linkLost);
    device = picked;
    wantLink = true;
    $('stats').textContent = 'Connecting';
    showCar('lighting');
    await openLink();
    log('Connected to ' + (device.name || 'the car') + '.');
  } catch (err) {
    if (!rx) wantLink = false;
    if (err.name !== 'NotFoundError') log("Couldn't connect: " + err.message + '. Check that the car is switched on, then try again.');
  }
  $('relight').disabled = false;
  showLink();
}
async function linkLost() {
  rx = null; clearInterval(beat); showLink();
  if (!wantLink) return;
  log('Lost the car. It has stopped. Trying to reconnect.');
  for (let i = 0; i < 6 && wantLink && !rx; i++) {
    await new Promise(r => setTimeout(r, 1000 + i * 1000));
    if (!wantLink || rx) return;
    try { await openLink(); log('Connected again.'); return; } catch (e) { /* try again */ }
  }
  if (!rx && wantLink) { wantLink = false; log('Still no car. Switch it on and tap Connect car.'); showLink(); }
}
function showLink() {
  $('connectBtn').hidden = !rx;
  showCar(rx ? 'on' : wantLink ? 'seeking' : wasLinked ? 'lost' : 'off');
  if (!rx) { $('stats').textContent = wantLink ? 'Reconnecting' : 'Car not connected'; $('stats').className = ''; }
}
function send(cmd) {
  if (!cmd || !rx) return;
  const ch = rx;
  chain = chain.then(() => { if (ch === rx) return ch.writeValueWithoutResponse(enc.encode(cmd)); }).catch(() => {});
}
const WORDS = { STOP: 'Stopped', F: 'Forward', B: 'Back', L: 'Turning left', R: 'Turning right', FL: 'Forward left', FR: 'Forward right' };
function fromCar(raw) {
  const p = raw.trim().split(' ');
  if (p[0] === 'STAT') {
    showDrive(WORDS[p[1]] ? p[1] : 'STOP', parseInt(p[2], 10));
    state.moving = p[1]; state.dist = parseInt(p[3], 10);
    $('stats').textContent = (WORDS[p[1]] || p[1]) + (state.dist > 0 ? ', ' + state.dist + ' cm clear ahead' : '');
    $('stats').className = state.dist > 0 && state.dist < 20 ? 'warn' : '';
  } else if (p[0] === 'OBSTACLE') {
    log('Obstacle at ' + p[1] + ' cm. Stopped.');
    speak('Something is in my way, so I stopped.');
    showScene('sensor', p[1] + ' cm');
  } else if (p[0] === 'OK' && p[1] === 'DANCE') flash('party', 3400);
}
// Without Bluetooth the car does nothing except ask to be connected.
function needCar() {
  if (rx) return true;
  const text = wantLink ? 'I lost my Bluetooth connection. I am trying to reconnect, please wait.'
    : 'My Bluetooth is not connected. Please tap Connect car first.';
  log(text, 'car');
  speak(text);
  return false;
}
// The horn sounds from this tablet, not from the car.
let audio = null;
function honk() {
  flash('honk-on', 600);
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    const t = audio.currentTime + 0.02, vol = audio.createGain(), soft = audio.createBiquadFilter();
    soft.type = 'lowpass'; soft.frequency.value = 2400;
    vol.gain.setValueAtTime(0, t);
    vol.gain.linearRampToValueAtTime(0.35, t + 0.02);
    vol.gain.setValueAtTime(0.35, t + 0.45);
    vol.gain.linearRampToValueAtTime(0, t + 0.55);
    soft.connect(vol); vol.connect(audio.destination);
    [420, 525].forEach(hz => {  // two notes together, like a real car horn
      const o = audio.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = hz;
      o.connect(soft); o.start(t); o.stop(t + 0.6);
    });
  } catch (e) { log('This browser could not play the horn.'); }
}
const isHorn = a => a.cmd === 'H';
function run(actions) {
  if (!actions || !actions.length || !needCar()) return;
  if (actions.some(isHorn)) honk();
  actions = actions.filter(a => !isHorn(a));
  if (!actions.length) return;
  const wires = planWire(actions, state);
  wires.forEach(send);
  showControls();
}
function showControls() {
  $('speed').value = state.speed; $('speedVal').textContent = state.speed + '%';
  $('lightBtn').setAttribute('aria-pressed', String(state.lights));
}

/* ---------- Voice (kept on this tablet) ---------- */
const STYLES = { Normal: [1, 1], Deep: [0.5, 0.9], Kid: [1.7, 1.1], Robot: [0.1, 0.8], Storyteller: [0.9, 0.7], Excited: [1.4, 1.4] };
let tone = { style: 'Normal', pitch: 1, rate: 1, voice: '' };
try { Object.assign(tone, JSON.parse(localStorage.getItem('talkingcar-voice') || '{}')); } catch (e) { /* use the normal voice */ }
const langOf = v => v.lang.replace('_', '-');
const voices = () => (window.speechSynthesis ? speechSynthesis.getVoices() : []);
const findVoice = () => tone.voice && voices().find(v => v.voiceURI === tone.voice);
function showVoice() {
  const styles = Object.keys(STYLES).concat(tone.style === 'My own' ? 'My own' : []);
  $('voiceStyle').replaceChildren(...styles.map(n => new Option(n)));
  $('voiceStyle').value = tone.style;
  $('pitch').value = tone.pitch; $('rate').value = tone.rate;
  // Android may load its voices late, or offer only one.
  const usable = voices().filter(v => /^(en|hi)/.test(v.lang)), seen = {};
  $('voicePick').replaceChildren(new Option("The tablet's usual voice", ''), ...usable.map(v => {
    let label = v.name.replace(/^(Google|Microsoft) /, '');
    if (!/[ (]/.test(label)) label += ' (' + langOf(v) + ')';
    seen[label] = (seen[label] || 0) + 1;
    return new Option(label + (seen[label] > 1 ? ' ' + seen[label] : ''), v.voiceURI);
  }));
  $('voicePick').value = findVoice() ? tone.voice : '';
}
function setVoice(change) {
  Object.assign(tone, change);
  try { localStorage.setItem('talkingcar-voice', JSON.stringify(tone)); } catch (e) { /* private mode */ }
  showVoice();
  shutUp(); hush();
  speak('Hello, I am ' + carNames[0] + '. This is how I sound.');
}
$('voiceStyle').onchange = () => { const s = $('voiceStyle').value; if (STYLES[s]) setVoice({ style: s, pitch: STYLES[s][0], rate: STYLES[s][1] }); };
$('voicePick').onchange = () => setVoice({ voice: $('voicePick').value });
$('pitch').onchange = $('rate').onchange = () => setVoice({ style: 'My own', pitch: +$('pitch').value, rate: +$('rate').value });
$('tryVoice').onclick = () => setVoice({});
$('tuneBtn').onclick = () => { showVoice(); $('voiceBox').showModal(); };
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = showVoice;

/* ---------- Speaking ---------- */
let speaking = false, sayId = 0, sayTimer = null;
function speak(text) {
  if (!text || !window.speechSynthesis) return resume();
  const id = ++sayId;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[\u0900-\u097f]/.test(text) ? 'hi-IN' : (cfg.lang.startsWith('hi') ? 'en-IN' : cfg.lang);
  const chosen = findVoice(), hindi = u.lang === 'hi-IN';
  const voice = chosen && (!hindi || langOf(chosen).startsWith('hi')) ? chosen : speechSynthesis.getVoices().find(v => langOf(v) === u.lang);
  if (voice) { u.voice = voice; u.lang = langOf(voice); }
  u.pitch = tone.pitch; u.rate = tone.rate;
  speaking = true;
  hush();               // don't let the car hear itself
  mood('speaking');
  const done = () => { if (id !== sayId) return; clearTimeout(sayTimer); speaking = false; resume(); };
  u.onend = done; u.onerror = done;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(done, 4000 + text.length * 110 / Math.min(1, tone.rate));  // Android sometimes never reports the end
  speechSynthesis.speak(u);
}
function shutUp() { sayId++; clearTimeout(sayTimer); speaking = false; if (window.speechSynthesis) speechSynthesis.cancel(); }

/* ---------- Listening ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
const handsFree = () => $('handsFree').checked;

function listen() {
  if (!SR) { log('This browser has no speech recognition. Open this page in Chrome on the Android tablet.'); $('handsFree').checked = false; return; }
  if (rec || speaking || document.hidden) return;
  const r = new SR();
  let heard = '', stopped = false;
  r.lang = cfg.lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) heard += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
    }
    mood('listening', heard || interim);
    if (!stopped && isStop(heard || interim)) { stopped = true; send('S'); }  // don't wait for the sentence to end
  };
  r.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { $('handsFree').checked = false; log('The microphone is blocked. Allow it from the icon beside the web address.'); }
    else if (e.error === 'network') { $('handsFree').checked = false; log('Speech recognition needs the internet. Check the tablet\'s Wi-Fi.'); }
    else if (e.error === 'audio-capture') { $('handsFree').checked = false; log('No microphone found, or another app is using it.'); }
  };
  r.onend = () => {
    if (rec !== r) return;
    rec = null;
    mood('idle');
    if (heard.trim()) handle(heard, true); else resume();
  };
  try { r.start(); rec = r; mood('listening'); } catch (e) { rec = null; }
}
function hush() { const r = rec; rec = null; if (r) { try { r.abort(); } catch (e) { /* already closed */ } } }
function resume() {
  if (speaking) return;
  if (!rec) mood('idle');
  if (handsFree()) setTimeout(listen, 300);
}

/* ---------- Questions and answers (questions.txt, plus those added on this tablet) ---------- */
let builtIn = CarAnswers.parseFile(''), book = builtIn, mine = [], editing = -1;
try { mine = JSON.parse(localStorage.getItem('talkingcar-mine') || '[]'); } catch (e) { /* none yet */ }
function useQuestions() {
  book = CarAnswers.merge(builtIn, mine);
  $('pick').length = 1;
  book.items.forEach(it => $('pick').add(new Option(it.q[0])));
}
async function loadQuestions() {
  let text = '';
  try {
    const res = await fetch('/questions.txt', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    text = await res.text();
    try { localStorage.setItem('talkingcar-questions', text); } catch (e) { /* private mode */ }
  } catch (e) { try { text = localStorage.getItem('talkingcar-questions') || ''; } catch (e2) { /* none saved */ } }
  builtIn = CarAnswers.parseFile(text);
  useQuestions();
  carNames = book.names;
  $('title').textContent = $('plate').textContent = book.name;
  document.title = book.name;
  if (!book.items.length) log('No questions loaded. Check questions.txt.');
  book.problems.forEach(p => log('questions.txt: ' + p + '.'));
}
function ask(text) {
  const a = CarAnswers.answer(book, text, { name: carNames, lang: cfg.lang });
  log(a.text, 'car');
  hideScene();
  speak(a.text);
  showScene(CarScenes.pick(a.item));
}

/* ---------- Adding questions on the tablet ---------- */
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
const oneLine = t => t.replace(/\s+/g, ' ').trim();
const note = t => { $('mineNote').textContent = t; };
function keepMine() {
  let kept = true;
  try { localStorage.setItem('talkingcar-mine', JSON.stringify(mine)); } catch (e) { kept = false; }
  useQuestions(); showMine();
  return kept;
}
function edit(i) {
  editing = i;
  const it = mine[i] || { q: [], a: [] };
  $('mineQ').value = it.q[0] || ''; $('mineAlso').value = it.q.slice(1).join('\n'); $('mineA').value = it.a.join(' ');
  $('mineSave').textContent = i < 0 ? 'Add' : 'Save changes';
}
function showMine() {
  $('mineList').replaceChildren(...mine.map((it, i) => {
    const li = document.createElement('li'), row = document.createElement('div'), q = document.createElement('b');
    q.textContent = it.q[0]; row.className = 'row';
    [['Edit', () => { edit(i); note(''); $('mineQ').focus(); }], ['Delete', () => { mine.splice(i, 1); edit(-1); keepMine(); note('Deleted "' + it.q[0] + '".'); }]].forEach(([t, fn]) => {
      const b = document.createElement('button'); b.textContent = t; b.onclick = fn; b.setAttribute('aria-label', t + ': ' + it.q[0]); row.append(b);
    });
    li.append(q, it.a.join(' / '), row);
    return li;
  }));
  if (!mine.length) { const li = document.createElement('li'); li.textContent = 'Nothing added yet.'; $('mineList').append(li); }
}
$('mineForm').onsubmit = e => {
  e.preventDefault();
  const q = [oneLine($('mineQ').value), ...lines($('mineAlso').value)], a = oneLine($('mineA').value);
  if (!q[0] || !a) return note('Fill in the question and the answer.');
  const drives = q.find(t => parseLocal(t, { name: carNames }));
  if (drives) return note('"' + drives + '" sounds like a driving command. Please word it differently.');
  const old = mine[editing], item = { q, a: old && old.a.join(' ') === a ? old.a : [a] };
  if (old) mine[editing] = item; else mine.unshift(item);
  edit(-1);
  note(keepMine() ? 'Saved. Ask me now!' : 'Works now, but this browser could not store it, so it will be gone after a reload.');
};
$('mineTry').onclick = () => { const a = oneLine($('mineA').value); shutUp(); hush(); if (a) speak(a); else note('Type an answer first.'); };
$('mineBtn').onclick = () => { edit(-1); note(''); showMine(); $('mineBox').showModal(); };
$('mineClose').onclick = () => $('mineBox').close();
$('mineExport').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([CarAnswers.toText(book)], { type: 'text/plain' }));
  link.download = 'questions.txt'; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
$('mineImport').onclick = () => $('mineFile').click();
$('mineFile').onchange = async () => {
  const file = $('mineFile').files[0];
  if (!file) return;
  const has = (list, it) => list.some(b => b.q[0] === it.q[0] && b.a.join() === it.a.join());
  const fresh = CarAnswers.parseFile(await file.text()).items.filter(it => !has(builtIn.items, it) && !has(mine, it)).map(it => ({ q: it.q, a: it.a }));
  $('mineFile').value = '';
  mine = fresh.concat(mine.filter(m => !fresh.some(f => f.q[0] === m.q[0])));
  keepMine();
  note(fresh.length ? 'Added from the file: ' + fresh.length + '.' : 'Nothing new in that file.');
};

function handle(text, spoken) {
  text = String(text || '').trim();
  if (!text) return;
  const cmd = parseLocal(text, { driveMs: cfg.driveS * 1000, turnMs: cfg.turnMs, cmPerSec: cfg.cm2s / 2, speed: state.speed, name: carNames });
  if (!cmd && spoken && handsFree() && cfg.needName && !addressed(text, carNames)) return resume();  // people talking nearby
  log(text, 'me');
  if (!needCar()) return;
  if (!cmd) return ask(text);
  run(cmd.actions);
  const last = cmd.actions[cmd.actions.length - 1];
  const endless = window.CarParser.MOVES.includes(last.cmd) && !last.ms;
  // While driving with no end time, listen at once instead of talking, so "stop" is heard.
  if (cfg.sayOk && cmd.say && !endless && rx) speak(cmd.say); else if (endless && spoken) listen();
  else if (cmd.actions.some(isHorn)) setTimeout(resume, 700);  // don't listen to the horn
  else resume();
}
function stopNow() { send('S'); shutUp(); resume(); }

/* ---------- Buttons ---------- */
$('connectBtn').onclick = () => { if (rx) { wantLink = wasLinked = false; send('S'); chain.then(() => device.gatt.disconnect()); } };
$('relight').onclick = () => { wantLink = false; shutUp(); resume(); connect(); };
$('face').onclick = () => {
  if (!rx) {
    flash('poke', 600); hush();
    if (speaking) { shutUp(); resume(); } else needCar();
    return;
  }
  if (rec) { $('handsFree').checked = false; hush(); mood('idle'); return; }
  shutUp(); listen();
};
$('handsFree').onchange = () => { if (handsFree() && !rx) { $('handsFree').checked = false; needCar(); } else if (handsFree()) listen(); else { hush(); if (!speaking) mood('idle'); } };
$('typeForm').onsubmit = e => { e.preventDefault(); const t = $('typeBox').value; $('typeBox').value = ''; shutUp(); handle(t, false); };
$('pick').onchange = () => { const q = $('pick').value; $('pick').selectedIndex = 0; shutUp(); hush(); log(q, 'me'); if (needCar()) ask(q); };
$('stopBtn').onpointerdown = stopNow;
$('stopBtn').onclick = e => { if (e.detail === 0) stopNow(); };  // keyboard
document.querySelectorAll('[data-hold]').forEach(b => {
  const go = () => { if (!needCar()) return; b.classList.add('held'); send('S'); send(b.dataset.hold); };
  const halt = () => { if (b.classList.contains('held')) { b.classList.remove('held'); send('S'); } };
  b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); go(); });
  ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup'].forEach(n => b.addEventListener(n, halt));
  b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) go(); });
  b.addEventListener('contextmenu', e => e.preventDefault());
});
document.querySelectorAll('[data-cmd]').forEach(b => { b.onclick = () => { if (needCar()) send(b.dataset.cmd); }; });
$('hornBtn').onclick = () => { if (needCar()) honk(); };
$('lightBtn').onclick = () => run([{ cmd: state.lights ? 'LED_OFF' : 'LED_ON', ms: 0 }]);
$('speed').oninput = () => { state.speed = +$('speed').value; showControls(); };
$('speed').onchange = () => send('V ' + state.speed);
$('settingsBtn').onclick = () => { showSettings(); $('settings').showModal(); };
$('dark').onchange = () => { cfg.dark = $('dark').checked; showTheme(); };
$('settings').onclose = () => { readSettings(); send('OBS ' + (cfg.obs ? 1 : 0)); };
// Calibration runs at 70 % speed; other speeds are worked out from that.
function calibrate(wire) {
  if (!rx) { $('calNote').textContent = 'Connect the car first.'; return; }
  state.speed = 70; showControls(); send('S'); send('V 70'); send(wire);
}
$('testDrive').onclick = () => calibrate('F 2000');
$('testTurn').onclick = () => calibrate('L ' + Math.min(3000, Math.max(100, Number($('turnMs').value) || 400)));
$('forget').onclick = () => { $('log').textContent = ''; };

/* ---------- Tablet housekeeping ---------- */
let lock = null;
async function keepAwake() { try { if (rx && !document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ } }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { send('S'); hush(); } else { keepAwake(); resume(); }
});
showVoice();
addEventListener('resize', () => { $('log').scrollTop = $('log').scrollHeight; });
showLink(); showControls(); loadQuestions();
log('Switch the car on and tap Connect car. Then tap my face and say "go forward", "turn left", "dance" or "stop", or ask me one of my questions. The list below shows them, and you can add your own.');
