'use strict';
const assert = require('assert');
const P = require('../js/parser.js'), Q = require('../js/answers.js');
let n = 0;
const ok = (name, got, want) => { n++; try { assert.deepStrictEqual(got, want); } catch (e) { console.error('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); process.exitCode = 1; } };

/* ---- Voice commands ---- */
const wire = t => { const r = P.parseLocal(t, { driveMs: 2000, turnMs: 400, name: 'Buddy' }); return r && r.actions.map(a => P.actionToWire(a, { speed: 70, lights: false })).join(';'); };
const cases = [
  ['Go forward', 'F 2000'], ['hey car go forward', 'F 2000'], ['Buddy, go forward please', 'F 2000'], ['move ahead for 3 seconds', 'F 3000'], ['move for 2s', 'F 2000'],
  ['go back', 'B 2000'], ['reverse two seconds', 'B 2000'], ['turn left', 'L 400'], ['Turn right!', 'R 400'], ['take a left', 'L 400'],
  ['turn left for 1.5 seconds', 'L 1500'], ['turn left 90 degrees', 'L 400'], ['turn right 45°', 'R 200'], ['forward left', 'FL 2000'], ['go a little forward', 'F 1000'],
  ['go forward then turn left', 'F 2000;L 400'], ['go forward and then turn right and go back for 1 second', 'F 2000;R 400;B 1000'], ['aage chalo phir baaye mudo', 'F 2000;L 400'],
  ['go forward 60 cm', 'F 2000'], ['go forward 50cm', 'F 1667'], ['move back 1 metre', 'B 3333'], ['go half a meter forward', 'F 1667'], ['go forward 2 feet', 'F 2032'], ['go straight 6 metres', 'F 10000;F 10000'], ['go forward 30 cm then turn right', 'F 1000;R 400'], ['turn left 50 cm', null],
  ['STOP', 'S'], ['stop right now', 'S'], ['please stop the car immediately and wait', 'S'], ["don't move", 'S'], ['do not go forward', 'S'], ['mat jao', 'S'],
  ['keep going forward', 'F'], ['go forward until I say stop', 'F'], ['turn around', 'R 800'], ['spin around', 'R 800'],
  ['faster', 'V 90'], ['go faster', 'V 90'], ['slow down', 'V 50'], ['speed 40', 'V 40'], ['set speed to 55 percent', 'V 55'], ['speed 55%', 'V 55'],
  ['lights on', 'LED 1'], ['turn off the lights', 'LED 0'], ['batti band karo', 'LED 0'], ['honk', 'H 400'], ['do a dance', 'DANCE'], ['turn on the lights and dance', 'LED 1;DANCE'],
  ['aage chalo', 'F 2000'], ['peeche jao', 'B 2000'], ['ruko', 'S'], ['आगे चलो', 'F 2000'], ['पीछे जाओ', 'B 2000'], ['बाएं मुड़ो', 'L 400'], ['दाएं', 'R 400'], ['रुको', 'S'], ['तेज़', 'V 90'], ['तीन सेकंड आगे', 'F 3000'], ['नाचो', 'DANCE'], ['लाइट जलाओ', 'LED 1'],
  // Must go to the assistant, not drive the car
  ['what is on your left', null], ['tell me a joke', null], ['how are you', null], ['who made you', null], ['I have to go to school', null], ["that's right", null], ['20 percent of 50', null],
  ['can you draw a square by driving around for me please', null], ['क्या तुम मेरे दोस्त हो', null], ['hello', null], ['hey Buddy', null], ['go to the moon', null], ['move your story ahead', null], ['which planet is the fastest to spin', null], ['light travels fast', null], ['', null],
];
cases.forEach(([t, want]) => ok('"' + t + '"', wire(t), want));
ok('slower speed takes longer', P.parseLocal('go forward 60 cm', { cmPerSec: 30, speed: 40 }).actions[0].ms, Math.round(2000 * P.pace(40)));
ok('new moves replace old', P.planWire([{ cmd: 'F', ms: 500 }], { speed: 70 }), ['S', 'F 500']);
ok('lights do not stop the car', P.planWire([{ cmd: 'LED_ON', ms: 0 }], {}), ['LED 1']);
ok('called by name', [P.addressed('buddy what is the sun', 'Buddy'), P.addressed('Hey Buddy, hello', 'Buddy'), P.addressed('what is the sun', 'Buddy'), P.addressed('buddys lunch', 'Buddy')], [true, true, false, false]);

/* ---- Questions and answers ---- */
const file = require('fs').readFileSync(__dirname + '/sample_questions.txt', 'utf8');
const book = Q.parseFile(file);
ok('file has no mistakes', book.problems, []);
const about = t => { const r = Q.find(book, t, 'Buddy'); return r.item && r.item.q[0]; };
const NAME = 'What is your name?', MADE = 'Who made you?', WORK = 'How do you work?', DO = 'What can you do?', ESP = 'What is an ESP32?', INDIA = 'What is the capital of India?',
  TIME = 'What time is it?', DATE = 'What is the date today?', JOKE = 'Tell me a joke', ARE = 'How are you?', HI = 'Hello';
[
  ["what's your name", NAME], ['Buddy, tell me your name please', NAME], ['who are you', NAME], ['your name', NAME],
  ['who built you', MADE], ['who has made you', MADE], ['buddy who made this car', MADE], ['how do you work', WORK], ['tell me how you work', WORK],
  ['what can you do', DO], ['what all can you do', DO], ['what is ESP 32', ESP], ['what is an e s p', null], ['explain microcontroller', ESP], ['what is a micro controller', ESP], ['what is a microcontroler', ESP],
  ['capital of India', INDIA], ['what is the capitol of india', INDIA], ['tell me the capital city of India', INDIA], ['what is the capital of France', null], ['what is the population of India', null],
  ['what is the time', TIME], ['what time is it now', TIME], ['what is the date', DATE], ["what's today's date", DATE], ['which day is it today', DATE],
  ['joke', JOKE], ['can you tell me a joke', JOKE], ['how are you', ARE], ['how are you doing', ARE], ['hello buddy', HI], ['hi', HI], ['good morning', HI], ['good night', null],
  ['why is the sky blue', null], ['who is the prime minister', null], ['how old are you', null], ['what is your favourite colour', null], ['who won the match', null], ['', null],
  ['तुम्हारा नाम क्या है', 'तुम्हारा नाम क्या है?'], ['तुम्हारा रंग क्या है', null],
].forEach(([t, want]) => ok('ask "' + t + '"', about(t), want));
const now = new Date(2026, 11, 25, 15, 5), say = t => Q.answer(book, t, { name: 'Robo', now }).text;
ok('fills in the name', say('who are you'), 'I am Robo, your talking car!');
ok('fills in the time', /3:05/.test(say('what time is it')), true);
ok('fills in the date', /25 December/.test(say('what day is it')), true);
ok('takes turns', say('tell me a joke') !== say('tell me a joke'), true);
ok('unknown', say('why is the sky blue'), "Sorry, I don't know that one yet.");
const loose = Q.parseFile('\ufeffq: One?\r\nA: 1\r\nQ: Two?\r\nA: 2\r\nQ: Three?\r\n\r\nhello\r\nUnknown: Pass');
ok('forgiving about layout', [loose.items.length, loose.unknown, loose.problems.length], [2, 'Pass', 2]);
const parts = Q.parseFile('NAME: Zed\nQ: What is a motor driver?\nK: motor driver, DRV8833\nA: d\n\nQ: What is a motor?\nK: motor\nA: m');
ok('car name', parts.name, 'Zed');
ok('longest part name wins', ['why did you pick that motor driver yesterday', 'did you oil this motor yesterday', 'is the DRV8833 any good', 'did it rain yesterday'].map(t => Q.answer(parts, t).text), ['d', 'm', 'd', Q.DEFAULT_UNKNOWN]);
// The real questions.txt: every question must find its own answer.
const mine = Q.parseFile(require('fs').readFileSync(__dirname + '/../questions.txt', 'utf8'));
ok('questions.txt has no mistakes', mine.problems, []);
const drive = t => { const r = P.parseLocal(t, { name: mine.names }); return r && r.actions[0].cmd; };
ok('answers to its name', ['Agni go forward', 'hey Agnee go back', 'agnes turn right', 'अग्नि आगे चलो', 'अग्नी पीछे जाओ', 'agni'].map(drive), ['F', 'B', 'R', 'F', 'B', null]);
ok('called by its name', ['agni who made you', 'Acne, who made you?', 'अग्नि तुम कौन हो', 'who made you'].map(t => P.addressed(t, mine.names)), [true, true, true, false]);
ok('introduces itself', /^Hello! I am Agni, your talking car\./.test(Q.answer(mine, 'Agni introduce yourself', { name: mine.names }).text), true);
ok('credits its makers', /Laasya, Ananya and Kushaal/.test(Q.answer(mine, 'Agni who made you', { name: mine.names }).text), true);
mine.items.forEach(it => it.q.forEach(q => {
  ok('"' + q + '" finds its own answer', (Q.find(mine, q, mine.names).item || { q: [] }).q[0], it.q[0]);
  ok('"' + q + '" is not taken as a driving command', P.parseLocal(q, { name: mine.names }), null);
}));
ok('no question is listed twice', new Set(mine.items.flatMap(it => it.q.map(q => q.toLowerCase()))).size, mine.items.flatMap(it => it.q).length);
// Which small drawing goes with which answer
const S = require('../js/scenes.js'), drawn = t => S.pick(Q.find(mine, t, mine.names).item);
[['what do you contain', 'inside'], ['what is the esp32', 'chip'], ['what does the motor driver do', 'driver'], ['what are bo motors', 'motor'], ['what is the l298n', 'driver'], ['why do you have a castor wheel', 'castor'],
  ['what battery do you use', 'battery'], ['why do you have two batteries', 'battery'], ['what is a voltage regulator', 'regulator'], ['what is the oled for', 'oled'], ['what is a sensor', 'sensor'], ['what is 3d printing', 'print'], ['what is laser cutting', 'laser'],
  ['what is cnc', 'gears'], ['what is design thinking', 'think'], ['what is robotics', 'arm'], ['what is bluetooth', 'ble'], ['what is soldering', 'solder'], ['what is a makerspace', 'tools'],
  ['tell me a joke', ''], ['who made you', ''], ['what time is it', '']].forEach(([t, id]) => ok('drawing for "' + t + '"', drawn(t), id));
ok('every drawing exists', mine.items.every(it => !S.pick(it) || S.art[S.pick(it)]), true);

// Questions added on the tablet
const both = Q.merge(mine, [{ q: ['Who made you?'], a: ['A new answer'] }, { q: ['Where is your garage?'], a: ['Under the table'] }]);
const hear = (b, t) => Q.answer(b, t, { name: b.names }).text;
ok('an added answer wins, however it is asked', ['who made you', 'who built you', 'where is your garage'].map(t => hear(both, t)), ['A new answer', 'A new answer', 'Under the table']);
ok('other answers stay', hear(both, 'what is the oled for'), hear(Q.merge(mine, []), 'what is the oled for'));
const back = Q.parseFile(Q.toText(both)), plain = b => b.items.map(it => [it.q, it.a, it.k]);
ok('a saved file loads back the same', [back.problems, back.names, back.unknown, plain(back)], [[], both.names, both.unknown, plain(both)]);
console.log(process.exitCode ? 'Some tests FAILED' : 'All ' + n + ' tests passed');
