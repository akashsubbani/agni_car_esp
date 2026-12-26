// Small drawings of the parts and topics Agni talks about. One appears beside the car
// while a matching answer is spoken. Each is drawn in a 120 x 90 box; the classes
// (flow, spin, pulse, slide, rock, blink) are animated in styles.css.
(function (root) {
  'use strict';
  const gear = (x, y, r, n) => {
    let d = '';
    for (let i = 0; i < n * 4; i++) {
      const a = (i - 0.5) * Math.PI / (n * 2), q = i % 4 < 2 ? r : r * 0.78;
      d += (i ? 'L' : 'M') + (x + q * Math.cos(a)).toFixed(1) + ' ' + (y + q * Math.sin(a)).toFixed(1);
    }
    return '<g class="spin"><path d="' + d + 'Z"/><circle cx="' + x + '" cy="' + y + '" r="' + r * 0.32 + '"/></g>';
  };
  const wheel = (x, y, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"/><g class="spin"><circle cx="' + x + '" cy="' + y + '" r="' + (r - 5) + '" stroke-dasharray="6 5"/><path d="M' + (x - 4) + ' ' + y + 'h8M' + x + ' ' + (y - 4) + 'v8"/></g>';
  const art = {
    inside: ['Inside me', '<path d="M18 22H80Q108 22 112 45Q108 68 80 68H18Q10 68 10 60V30Q10 22 18 22Z"/><rect x="22" y="8" width="26" height="10" rx="4"/><rect x="22" y="72" width="26" height="10" rx="4"/><rect x="18" y="38" width="22" height="14" rx="3"/><rect x="52" y="28" width="16" height="12" rx="2"/><rect x="52" y="50" width="16" height="12" rx="2"/><rect x="82" y="38" width="16" height="14" rx="2"/><path class="flow" d="M40 42H46V34H52M40 48H46V56H52M68 56H76V48H82M60 28V13H48"/>'],
    chip: ['ESP32', '<rect x="38" y="23" width="44" height="44" rx="5"/><path d="M49 23v-8M60 23v-8M71 23v-8M49 67v8M60 67v8M71 67v8M38 34h-8M38 45h-8M38 56h-8"/><rect class="pulse on" x="49" y="34" width="22" height="22" rx="3"/><path class="flow" d="M82 34H94L102 26H114M82 45H114M82 56H94L102 64H114"/>'],
    driver: ['L298N driver', '<rect x="36" y="20" width="48" height="50" rx="5"/><rect class="pulse on" x="50" y="36" width="20" height="18" rx="2"/><path d="M44 27h.1M52 27h.1M60 27h.1M68 27h.1M76 27h.1M44 63h.1M52 63h.1M60 63h.1M68 63h.1M76 63h.1"/><path class="flow" d="M8 45H36M84 34H112M84 56H112"/>'],
    motor: ['BO motor', '<rect x="8" y="33" width="42" height="24" rx="5"/><rect x="50" y="29" width="18" height="32" rx="2"/><path d="M56 29v32M62 29v32M68 45h12"/>' + wheel(94, 45, 17)],
    castor: ['Castor wheel', '<path d="M36 18h48M60 18v10M46 28h28M46 28l6 28M74 28l-6 28"/>' + wheel(60, 58, 14) + '<path class="flow" d="M16 74H104"/>'],
    battery: ['Li-ion batteries', '<rect x="14" y="16" width="92" height="58" rx="6"/><rect x="24" y="23" width="68" height="19" rx="5"/><path d="M92 28h5v9h-5"/><rect x="28" y="48" width="68" height="19" rx="5"/><path d="M28 53h-5v9h5"/><g class="on"><rect class="pulse" x="31" y="27" width="22" height="11" rx="2"/><rect class="pulse" x="61" y="27" width="22" height="11" rx="2"/><rect class="pulse" x="36" y="52" width="22" height="11" rx="2"/><rect class="pulse" x="66" y="52" width="22" height="11" rx="2"/></g>'],
    regulator: ['5 V regulator', '<path d="M42 40h34v26H42ZM46 40V24H72V40M50 66v10M59 66v10M68 66v10"/><circle cx="59" cy="32" r="3"/><rect class="pulse on" x="51" y="47" width="16" height="12" rx="2"/><path class="flow" d="M6 44H42M76 56H114"/><text x="20" y="37">7.4 V</text><text x="98" y="49">5 V</text>'],
    oled: ['OLED face', '<rect x="22" y="14" width="76" height="56" rx="6"/><rect x="29" y="21" width="62" height="36" rx="2"/><g class="on blink"><rect x="42" y="30" width="11" height="17" rx="4"/><rect x="67" y="30" width="11" height="17" rx="4"/></g><path d="M50 64h.1M57 64h.1M64 64h.1M71 64h.1"/>'],
    sensor: ['Distance sensor', '<rect x="8" y="26" width="20" height="38" rx="4"/><circle cx="18" cy="37" r="5"/><circle cx="18" cy="53" r="5"/><path class="pulse" d="M38 37q7 8 0 16"/><path class="pulse" d="M50 31q12 14 0 28"/><path class="pulse" d="M62 25q17 20 0 40"/><path d="M88 14h24v62H88ZM88 30h24M88 45h24M88 60h24M100 14v16M94 30v15M106 30v15M100 45v15M94 60v16M106 60v16"/>'],
    print: ['3D printing', '<path d="M24 78V12H96V78M24 26H96M34 74H86"/><path class="grow" d="M48 70H72M49 65H71M50 60H70M51 55H69M50 50H70"/><g class="slide"><rect x="53" y="20" width="14" height="13" rx="2"/><path d="M57 33l3 6l3-6"/></g>'],
    laser: ['Laser cutting', '<path d="M12 76L28 56H108L92 76Z"/><path class="flow" d="M34 67H88"/><g class="slide"><rect x="50" y="10" width="20" height="14" rx="3"/><path class="hot" d="M60 24V66M60 66l-7-5M60 66l7-5M60 66l-9 1M60 66l9 1"/></g>'],
    gears: ['Making things', gear(44, 50, 24, 8) + gear(82, 30, 17, 6)],
    think: ['Design thinking', '<path class="flow" d="M14 56L37 32L60 56L83 32L106 56"/><g class="on"><circle class="pulse" cx="14" cy="56" r="8"/><circle class="pulse" cx="37" cy="32" r="8"/><circle class="pulse" cx="60" cy="56" r="8"/><circle class="pulse" cx="83" cy="32" r="8"/><circle class="pulse" cx="106" cy="56" r="8"/></g>'],
    idea: ['Ideas', '<path d="M50 64V58C40 51 38 42 40 35C43 24 51 20 60 20S77 24 80 35C82 42 80 51 70 58V64ZM52 70H68M55 76H65M53 42l7 7l7-7M60 49V64"/><path class="pulse on" d="M60 12V5M34 20l-6-5M86 20l6-5M30 42h-9M90 42h9"/>'],
    arm: ['Robotics', '<rect x="22" y="70" width="42" height="9" rx="3"/><circle cx="43" cy="66" r="6"/><g class="rock"><path d="M41 61L52 34M47 63L58 36M56 28L86 18M58 35L88 25"/><circle cx="55" cy="32" r="6"/><circle cx="88" cy="21" r="5"/><path d="M88 26v8M80 46V34h16v12"/></g>'],
    ble: ['Bluetooth', '<path d="M48 31L72 57L60 70V20L72 33L48 59"/><path class="pulse" d="M84 35q7 10 0 20M36 35q-7 10 0 20"/><path class="pulse" d="M94 28q12 17 0 34M26 28q-12 17 0 34"/>'],
    wifi: ['Internet', '<path class="pulse" d="M50 56q10-9 20 0"/><path class="pulse" d="M38 44q22-20 44 0"/><path class="pulse" d="M26 32q34-31 68 0"/><circle class="on" cx="60" cy="67" r="4"/>'],
    ai: ['AI', '<path class="flow" d="M26 25L60 16M26 25L60 45M26 45L60 16M26 45L60 45M26 45L60 74M26 65L60 45M26 65L60 74M60 16L94 34M60 45L94 34M60 45L94 56M60 74L94 56"/><g class="on"><circle class="pulse" cx="26" cy="25" r="5"/><circle class="pulse" cx="26" cy="45" r="5"/><circle class="pulse" cx="26" cy="65" r="5"/><circle class="pulse" cx="60" cy="16" r="5"/><circle class="pulse" cx="60" cy="45" r="5"/><circle class="pulse" cx="60" cy="74" r="5"/><circle class="pulse" cx="94" cy="34" r="5"/><circle class="pulse" cx="94" cy="56" r="5"/></g>'],
    solder: ['Soldering', '<path d="M10 74H98M22 74v-5h18v5"/><g class="rock"><path d="M50 68L62 52L66 56ZM62 52L70 40L82 50L66 56M70 40L98 10L110 21L82 50"/></g><path class="pulse" d="M44 58q-6-7 0-14t0-14"/>'],
    code: ['Coding', '<rect x="14" y="14" width="92" height="62" rx="7"/><path d="M14 28H106M46 40L34 51L46 62M74 40L86 51L74 62"/><path class="pulse" d="M65 38L55 64"/>'],
    cad: ['3D design', '<path d="M60 14L90 30V62L60 78L30 62V30Z"/><path class="flow" d="M60 46V78M60 46L30 30M60 46L90 30"/>'],
    tools: ['Makerspace', '<g class="rock"><path d="M28 74L62 40M36 80L69 47M62 40Q56 22 74 14L82 16L74 26L78 34L88 36L96 27Q100 44 84 50Q76 53 69 47M28 74q-4 8 4 9l4-3"/></g>'],
    goggles: ['Safety first', '<path d="M22 34H98Q106 34 106 46Q104 62 86 62Q70 62 66 50Q60 42 54 50Q50 62 34 62Q16 62 14 46Q14 34 22 34ZM14 42L6 36M106 42L114 36"/><path class="pulse" d="M30 44l8-5M78 44l8-5"/>'],
  };
  // The first line that fits the question decides.
  const topics = [
    [/contain|parts work together|how were you made|how do you work/i, 'inside'],
    [/motor driver|l ?298/i, 'driver'], [/regulator|5 volts/i, 'regulator'], [/batter|lithium|li-?ion/i, 'battery'],
    [/castor|caster/i, 'castor'], [/oled|display/i, 'oled'], [/sensor|ultrasonic/i, 'sensor'],
    [/3d print|chassis|your body/i, 'print'], [/laser/i, 'laser'], [/solder/i, 'solder'], [/\bcad\b/i, 'cad'],
    [/design thinking|empathy/i, 'think'], [/brainstorm|prototype|idea/i, 'idea'],
    [/bluetooth|tablet/i, 'ble'], [/internet|wi-?fi|router/i, 'wifi'], [/artificial intelligence|\bai\b/i, 'ai'],
    [/arduino|esp32/i, 'chip'], [/coding|program/i, 'code'], [/safety/i, 'goggles'],
    [/makerspace|maker space|fab ?lab|\bdiy\b/i, 'tools'], [/motor|left and right/i, 'motor'],
    [/manufactur|cnc|assembly|technology|stem\b/i, 'gears'], [/robot(s|ics)?\b/i, 'arm'],
  ];
  function pick(item) {
    if (!item || /joke|alive/i.test(item.q[0])) return '';
    const text = [item.q[0]].concat(item.k || []).join(' ');
    return (topics.find(t => t[0].test(text)) || [0, ''])[1];
  }
  const api = { art, pick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CarScenes = api;
})(typeof self !== 'undefined' ? self : this);
