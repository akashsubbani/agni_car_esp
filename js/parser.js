// Turns short spoken commands into car moves on the tablet itself, with no AI
// call, so driving is instant and free. Anything it does not fully understand
// returns null and goes to the assistant instead.
// No browser code in here, so tests/run_tests.js can load it in Node.
(function (root) {
  'use strict';

  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5,
    ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5 };

  // Hindi speech arrives in Devanagari; common words become the romanised forms used below.
  const HINDI = {
    'आगे': 'aage', 'पीछे': 'peeche', 'बाएं': 'baaye', 'बायें': 'baaye', 'बाये': 'baaye', 'बाईं': 'baaye', 'दाएं': 'daaye', 'दायें': 'daaye', 'दाये': 'daaye', 'दाईं': 'daaye',
    'रुको': 'ruko', 'रुक': 'ruk', 'रोको': 'ruko', 'बस': 'bas', 'जाओ': 'jao', 'जा': 'jao', 'तेज': 'tez', 'तेजी': 'tez', 'धीरे': 'dheere', 'नाचो': 'nacho', 'नाच': 'naach',
    'हॉर्न': 'horn', 'हार्न': 'horn', 'लाइट': 'light', 'लाइटें': 'lights', 'बत्ती': 'batti', 'चालू': 'chalu', 'जलाओ': 'jalao', 'बंद': 'band', 'बुझाओ': 'bujhao', 'बजाओ': 'bajao',
    'सेकंड': 'second', 'सेकेंड': 'second', 'घूम': 'ghoom', 'घूमो': 'ghoom', 'सीधा': 'seedha', 'सीधे': 'seedha', 'चलो': 'chalo', 'चल': 'chal',
    'स्टॉप': 'stop', 'स्टाप': 'stop', 'लेफ्ट': 'left', 'राइट': 'right', 'फॉरवर्ड': 'forward', 'बैक': 'back', 'स्पीड': 'speed', 'डांस': 'dance', 'गो': 'go', 'टर्न': 'turn',
    'क्या': 'kya', 'कौन': 'kaun', 'कैसे': 'kaise', 'क्यों': 'kyon', 'कब': 'kab', 'कहाँ': 'kahan', 'कहां': 'kahan',
    'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'char', 'पांच': 'paanch', 'करो': 'karo', 'मुड़ो': 'mudo', 'मुड़': 'mud',
    'फिर': 'phir', 'और': 'aur', 'थोड़ा': 'thoda', 'मत': 'mat', 'तक': 'tak', 'की': 'ki', 'तरफ': 'taraf', 'से': 'se', 'गाड़ी': 'car', 'कार': 'car',
  };
  const strip = w => w.replace(/\u093c/g, '').replace(/\u0901/g, '\u0902').normalize('NFC');
  const HINDI_KEYS = {};
  Object.keys(HINDI).forEach(k => { HINDI_KEYS[strip(k.normalize('NFD'))] = HINDI[k]; });

  function normalise(text) {
    return String(text || '').toLowerCase()
      .replace(/[\u0966-\u096f]/g, d => String(d.charCodeAt(0) - 0x0966))
      .replace(/(\d)\.(\d)/g, '$1_$2')
      .replace(/%/g, ' percent ').replace(/°/g, ' degrees ')
      .replace(/[^a-z0-9_\u0900-\u097f ]+/g, ' ').replace(/_/g, '.')
      .replace(/(\d)(s|sec|secs|seconds?)\b/g, '$1 seconds')
      .replace(/(\d)(cms?|m|ft)\b/g, '$1 $2')
      .replace(/\s+/g, ' ').trim()
      .split(' ').map(w => HINDI_KEYS[strip(w.normalize('NFD'))] || w).join(' ');
  }

  const STOP = /\b(stop|halt|freeze|brake|ruko|ruk|bas)\b/;
  const DONT = /\b(do not|don t|dont|mat)\b.*\b(move|go|drive|turn|chalo|jao|karo)\b|\b(jao|chalo) mat\b/;
  const QUESTION = /^(what|why|how|who|when|where|which|whose|is|are|does|did|can you tell|tell me|explain|kya|kaun|kyon|kyu|kaise|kab|kahan)\b/;
  const DURATION = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|half|ek|do|teen|char|paanch|panch)( a)? (seconds?|secs?)\b/;
  const LENGTH = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|half|a|ek|do|teen|char|paanch|panch)( a)? (centimet(?:er|re)s?|cms?|met(?:er|re)s?|m|feet|foot|ft|inch|inches)\b/;
  const CM = u => (/^c/.test(u) ? 1 : /^m/.test(u) ? 100 : /^f/.test(u) ? 30.48 : 2.54);
  // Wheel speed roughly follows motor power, which the firmware maps from 90/255 up to 255/255.
  // Times are calibrated at 70 % speed and stretched or shortened for other speeds.
  const power = s => 90 + Math.max(0, s - 1) / 99 * 165;
  const pace = s => power(70) / power(Math.max(20, Number(s) || 70));
  const LIGHTS = /\b(lights?|headlights?|batti)\b/;

  // A phrase only counts as a command if EVERY word in it is known. "Go forward
  // please" drives; "I have to go to school" does not.
  const KNOWN = new Set(('turn go move drive take make spin rotate come run start forward forwards ahead straight front back backward backwards reverse left right around '
    + 'light lights headlight headlights on off switch horn honk beep hooter dance speed faster fast slower slow up down set to at by for a an the and please now car robot '
    + 'keep going moving continuous continuously nonstop non little bit seconds second sec secs cm cms centimeter centimeters centimetre centimetres meter meters metre metres m feet foot ft inch inches percent degree degrees u uturn your can you could will hey ok okay hello '
    + 'aage aagey peeche piche pichhe baaye baye bayen baen daaye daye dayen daen seedha sidha chalo chal jao ja karo kar mudo mud ghoom gaadi '
    + 'tez jaldi dheere dhire thoda taraf ki ko se tak batti chalu jalao band bujhao bajao nacho naach naacho lagatar').split(' ').concat(Object.keys(NUM)));
  const known = t => t.split(' ').every(w => KNOWN.has(w) || /^\d+(\.\d+)?$/.test(w));

  function parseOne(t, o) {
    if (!t || !known(t)) return null;
    const act = (cmd, ms, say) => ({ actions: [{ cmd, ms: ms || 0 }], say: say || '' });
    if (LIGHTS.test(t)) {
      if (/\b(off|band|bujhao)\b/.test(t)) return act('LED_OFF', 0, 'Lights off');
      if (/\b(on|chalu|jalao)\b/.test(t)) return act('LED_ON', 0, 'Lights on');
      return null;
    }
    if (/\b(dance|naach|nacho|naacho)\b/.test(t)) return act('DANCE', 0, 'Watch my moves!');
    if (/\b(honk|horn|beep|hooter)\b/.test(t)) return act('H', 400);
    const sp = t.match(/\bspeed (?:to |at )?(\d{1,3})\b/) || t.match(/\b(\d{1,3}) percent\b/);
    if (sp) { const v = Math.min(100, parseInt(sp[1], 10)); return act('SPEED', v, 'Speed ' + v + ' percent'); }

    const back = /\b(back|backward|backwards|reverse|peeche|piche|pichhe)\b/.test(t);
    const ahead = /\b(forward|forwards|ahead|straight|front|aage|aagey|seedha|sidha)\b/.test(t);
    const left = /\b(left|baaye|baye|bayen|baen)\b/.test(t);
    const right = /\b(right|daaye|daye|dayen|daen)\b/.test(t);
    const around = /\b(around|u turn|uturn|ghoom|spin|rotate)\b/.test(t);
    if (!back && !ahead && !left && !right && !around) {
      if (/\b(faster|fast|speed up|tez|jaldi)\b/.test(t)) return act('FASTER', 0, 'Faster');
      if (/\b(slower|slow|dheere|dhire)\b/.test(t)) return act('SLOWER', 0, 'Slowing down');
    }
    if (left && right) return null;

    let ms = null;
    const quarter = o.turnMs * pace(o.speed);
    const len = t.match(LENGTH);
    if (len && (left || right || around) && !ahead && !back) return null;  // "turn left 50 cm" is unclear
    if (len) {
      const n = len[1] === 'a' ? 1 : NUM[len[1]] !== undefined ? NUM[len[1]] : parseFloat(len[1]);
      ms = Math.max(50, Math.round(n * CM(len[3]) / o.cmPerSec * 1000 * pace(o.speed)));
    }
    const d = t.match(DURATION);
    if (d) { const n = NUM[d[1]] !== undefined ? NUM[d[1]] : parseFloat(d[1]); ms = Math.round(Math.min(10, n) * 1000); }
    const deg = t.match(/\b(\d{1,3}) degrees?\b/);
    if (deg && (left || right || around)) ms = Math.max(50, Math.min(10000, Math.round(parseInt(deg[1], 10) / 90 * quarter)));
    if (/\b(keep|continuous|continuously|nonstop|non|lagatar)\b/.test(t)) ms = 0;
    const small = /\b(little|bit|thoda)\b/.test(t) ? 0.5 : 1;
    const drive = ms !== null ? ms : Math.round(o.driveMs * small);
    const turn = ms !== null ? ms : Math.round(quarter * small);

    if (around && !left && !right && !ahead) return act('R', ms !== null ? ms : Math.round(quarter * 2), 'Turning around');
    if (back) return act('B', drive, 'Going back');
    if (ahead && left) return act('FL', drive, 'Forward left');
    if (ahead && right) return act('FR', drive, 'Forward right');
    if (left) return act('L', turn, 'Turning left');
    if (right) return act('R', turn, 'Turning right');
    if (ahead || /\b(go|move|drive|run|start|chalo|chal)\b/.test(t)) return act('F', drive, 'Going forward');
    return null;
  }

  function wakePattern(name) {
    // name can be one name or a list; longer names are tried first.
    const own = (Array.isArray(name) ? name : [name]).map(n => normalise(n)).filter(Boolean).sort((a, b) => b.length - a.length);
    return new RegExp('^(?:(?:hey|hi|ok|okay|hello) )?(?:' + own.concat('car', 'robot').join('|') + ')(?: |$)');
  }

  // opts: { driveMs, turnMs, cmPerSec, speed, name } -> null or { actions: [{cmd, ms}], say }
  function parseLocal(raw, opts) {
    const o = Object.assign({ driveMs: 2000, turnMs: 400, cmPerSec: 30, speed: 70, name: '' }, opts || {});
    let t = normalise(raw).replace(wakePattern(o.name), '').trim();
    if (!t) return null;
    const until = /\b(until|till) (i|you) (say|hear) (stop|ruko)\b/;
    const forever = until.test(t);
    t = t.replace(until, '').replace(/\s+/g, ' ').trim();
    if (STOP.test(t) || DONT.test(t)) return { actions: [{ cmd: 'S', ms: 0 }], say: 'Stopping' };
    if (QUESTION.test(t)) return null;

    const actions = [], says = [];
    for (const part of t.split(/\b(?:and then|then|after that|and|phir|aur)\b/)) {
      const p = part.replace(/\s+/g, ' ').trim();
      if (!p) continue;
      const one = parseOne(p, o);
      if (!one) return null;
      // The car takes at most 10 seconds per step, so long distances become several steps.
      const a = one.actions[0];
      let left = MOVES.includes(a.cmd) ? Math.min(30000, a.ms) : 0;
      while (left > 10000) { actions.push({ cmd: a.cmd, ms: 10000 }); left -= 10000; }
      actions.push(left ? { cmd: a.cmd, ms: left } : a);
      if (one.say) says.push(one.say);
    }
    if (!actions.length) return null;
    if (forever) actions[actions.length - 1].ms = 0;
    return { actions, say: says.length > 2 ? 'Okay, here I go' : says.join(', then ').replace(/, then (.)/, (m, c) => ', then ' + c.toLowerCase()) };
  }

  // Did the person call the car? Used by hands-free mode so it ignores other talk.
  function addressed(raw, name) { return wakePattern(name).test(normalise(raw)); }
  function isStop(raw) { return STOP.test(normalise(raw)); }

  const MOVES = ['F', 'B', 'L', 'R', 'FL', 'FR'];
  function actionToWire(a, state) {
    const ms = Math.max(0, Math.min(10000, Math.round(Number(a.ms) || 0)));
    if (MOVES.includes(a.cmd)) return ms ? a.cmd + ' ' + Math.max(50, ms) : a.cmd;
    switch (a.cmd) {
      case 'S': return 'S';
      case 'H': return 'H ' + (ms || 300);
      case 'DANCE': return 'DANCE';
      case 'LED_ON': state.lights = true; return 'LED 1';
      case 'LED_OFF': state.lights = false; return 'LED 0';
      case 'FASTER': state.speed = Math.min(100, state.speed + 20); return 'V ' + state.speed;
      case 'SLOWER': state.speed = Math.max(20, state.speed - 20); return 'V ' + state.speed;
      case 'SPEED': state.speed = Math.min(100, ms); return 'V ' + state.speed;
      default: return null;
    }
  }
  // Moves replace whatever the car is doing now, so a new command acts at once.
  function planWire(actions, state) {
    const wires = (actions || []).map(a => actionToWire(a, state)).filter(Boolean);
    return (actions || []).some(a => MOVES.includes(a.cmd)) ? ['S'].concat(wires) : wires;
  }

  const api = { pace, parseLocal, actionToWire, planWire, addressed, isStop, normalise, MOVES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CarParser = api;
})(typeof self !== 'undefined' ? self : this);
