// Answers questions from questions.txt. Everything happens on the tablet: no AI
// service and no key. The spoken question does not have to match word for word.
// No browser code in here, so tests/run_tests.js can load it in Node.
(function (root) {
  'use strict';
  const DEFAULT_UNKNOWN = "Sorry, I don't know that one yet.";

  function parseFile(text) {
    const items = [], problems = [];
    let unknown = DEFAULT_UNKNOWN, called = ['Buddy'], cur = null;
    String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line[0] === '#') { if (!line) cur = null; return; }
      const m = line.match(/^(q|a|k|name|unknown)\s*[:：]\s*(.*)$/i);
      if (!m) { problems.push('Line ' + (i + 1) + ' does not start with Q: or A:'); return; }
      const kind = m[1].toLowerCase(), value = m[2].trim();
      if (!value) return;
      if (kind === 'unknown') { unknown = value; return; }
      if (kind === 'name') { called = value.split(',').map(n => n.trim()).filter(Boolean); return; }
      // A new Q after an A starts the next entry, even if the empty line was forgotten.
      if (!cur || (kind === 'q' && cur.a.length)) { cur = { q: [], a: [], k: [], turn: 0, line: i + 1 }; items.push(cur); }
      if (kind === 'k') cur.k.push(...value.split(',').map(k => k.trim()).filter(Boolean)); else cur[kind].push(value);
    });
    items.forEach(it => {
      if (!it.q.length) problems.push('The answer on line ' + it.line + ' has no question');
      else if (!it.a.length) problems.push('"' + it.q[0] + '" has no answer');
    });
    return { items: items.filter(it => it.q.length && it.a.length), unknown, name: called[0], names: called, problems };
  }

  const SAME = { whats: 'what', whos: 'who', hows: 'how', wheres: 'where', whens: 'when', your: 'you', yours: 'you', yourself: 'you', u: 'you', ur: 'you',
    made: 'make', built: 'make', build: 'make', create: 'make', created: 'make', creator: 'make', component: 'part', castor: 'caster', convertor: 'converter', maker: 'make',
    empathise: 'empathy', empathize: 'empathy', printer: 'print', printing: 'print', cutter: 'cut', cutting: 'cut', prototyping: 'prototype', used: 'use', using: 'use', found: 'use', stage: 'step', cars: 'car', hi: 'hello', hey: 'hello', namaste: 'hello', esp: 'esp32', '32': '' };
  // Words that carry little meaning. They count a little, never enough to decide.
  const SMALL = new Set(('a an the is are am was were be do does did can could will would shall should of to in on at for and or it this that there '
    + 'me my i we us our please tell say know about so now some any have has had doing going really all also exactly mean meaning define many there with by from give explain hai hain ka ki ke ko mujhe batao bataiye है हैं का की के को मुझे बताओ').split(' '));
  const QUESTION = new Set('today car use need what who how why when where which you kya kaun kaise kyon kab kahan क्या कौन कैसे क्यों कब कहां कहाँ'.split(' '));

  function words(text) {
    return String(text || '').toLowerCase().normalize('NFC').replace(/['’]s\b/g, ' is').replace(/['’]/g, '')
      .replace(/[-.]/g, ' ').replace(/esp ?32/g, 'esp32')
      // Speech recognition often splits these.
      .replace(/\b(a i|i o t|c n c|d i y|c a d|3 d|wi fi|fab lab|maker space|brain storming|micro controller)\b/g, m => m.replace(' ', '').replace(' ', '')).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ')
      .map(w => (/^[a-z]{5,}s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w))
      .map(w => (Object.prototype.hasOwnProperty.call(SAME, w) ? SAME[w] : w)).filter(Boolean);
  }
  function distance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return prev[b.length];
  }
  function alike(a, b) {  // 1 = same word, 0.8 = probably misheard, 0 = different
    if (a === b) return 1;
    const n = Math.min(a.length, b.length);
    if (n < 4 || /\d/.test(a + b)) return 0;
    return distance(a, b) <= (n >= 7 ? 2 : 1) ? 0.8 : 0;
  }
  const weight = w => (SMALL.has(w) ? 0.15 : QUESTION.has(w) ? 0.5 : 1.5);

  function score(said, known) {
    const left = said.slice();
    let hit = 0, missed = 0, extra = 0, missedKey = false, extraKey = false;
    for (const k of known) {
      let best = 0, at = -1;
      left.forEach((w, i) => { const s = alike(w, k); if (s > best) { best = s; at = i; } });
      if (at >= 0) { hit += weight(k) * best; left.splice(at, 1); }
      else { missed += weight(k); if (weight(k) > 1) missedKey = true; }
    }
    left.forEach(w => { extra += weight(w); if (weight(w) > 1) extraKey = true; });
    let s = hit / (hit + missed + extra * 0.6 || 1);
    if (missedKey && extraKey) s *= 0.7;  // "capital of France" must not get the answer for India
    return s;
  }

  // Is this name (one or more words, in order) somewhere in the question?
  function contains(said, key) {
    return key.length > 0 && said.some((_, i) => i + key.length <= said.length && key.every((k, j) => alike(said[i + j], k) > 0));
  }

  const names = name => (Array.isArray(name) ? name : [name || '']);

  const ENOUGH = 0.62;
  function find(book, raw, name) {
    const all = words(raw), own = words(names(name).join(' '));
    // The car may be called by name ("Buddy, how are you?"), so also try without the name.
    const tries = [all, all.filter(w => !own.includes(w)), /^(hello )?(car|robot)$/.test(all.slice(0, all[0] === 'hello' ? 2 : 1).join(' ')) ? all.slice(all[0] === 'hello' ? 2 : 1) : []];
    tries.slice().forEach(t => { if (t[0] === 'hello' && t.length > 2) tries.push(t.slice(1)); });
    let best = { score: 0, item: null };
    for (const said of tries) if (said.length) for (const item of book.items) for (const q of item.q) {
      const s = score(said, words(q));
      if (s > best.score) best = { score: s, item };
    }
    if (best.score >= ENOUGH) return best;
    // Nothing matched as a whole question, so look for a part's name; the longest name wins.
    let named = { length: 0, item: null };
    for (const item of book.items) for (const k of item.k) {
      const key = words(k), length = key.join('').length;
      if (length > named.length && contains(all, key)) named = { length, item };
    }
    return { score: best.score, item: named.item };
  }
  function answer(book, raw, opts) {
    const o = opts || {}, now = o.now || new Date(), lang = o.lang || 'en-IN';
    const { item } = find(book, raw, o.name);
    const text = item ? item.a[item.turn++ % item.a.length] : book.unknown;
    return { known: Boolean(item), item, text: text.replace(/\{(name|time|date)\}/gi, (m, k) => ({
      name: () => names(o.name)[0] || 'Buddy',
      time: () => now.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' }),
      date: () => now.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' }),
    })[k.toLowerCase()]()) };
  }
  // Questions added on the tablet. If one matches a built-in question, its answer
  // replaces the built-in answer for every way of asking it.
  const same = (a, b) => words(a).join(' ') === words(b).join(' ');
  function merge(book, added) {
    let rest = book.items.slice();
    const mine = added.map(it => {
      const old = rest.filter(b => b.q.some(x => it.q.some(y => same(x, y))));
      rest = rest.filter(b => !old.includes(b));
      const more = old.flatMap(b => b.q).filter(x => !it.q.some(y => same(x, y)));
      return { q: it.q.concat(more), a: it.a.slice(), k: old.flatMap(b => b.k), turn: 0 };
    });
    return Object.assign({}, book, { items: mine.concat(rest) });
  }
  function toText(book) {
    const line = t => String(t).replace(/\s+/g, ' ').trim();
    return ['# Saved from the tablet. Put this in place of questions.txt.', 'NAME: ' + book.names.join(', '), 'UNKNOWN: ' + line(book.unknown), ''].concat(
      book.items.map(it => it.q.map(x => 'Q: ' + line(x)).concat(it.k.length ? 'K: ' + it.k.join(', ') : [], it.a.map(x => 'A: ' + line(x)), '').join('\n'))).join('\n');
  }
  const api = { parseFile, find, answer, merge, toText, DEFAULT_UNKNOWN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CarAnswers = api;
})(typeof self !== 'undefined' ? self : this);
