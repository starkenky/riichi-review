'use strict';
const assert = require('assert');
require('../engine.js');
const TE = require('../table-engine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n' + (e.stack || e)); process.exitCode = 1; }
}
function expectThrow(fn, re) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert(err, 'expected an error');
  if (re) assert(re.test(err.message), 'unexpected error: ' + err.message);
}
const NAMES = ['甲', '乙', '丙', '丁'];
const HANDS = [
  ['1m','1m','1m','2m','3m','4m','5m','6m','7m','8m','9m','E','E'],
  ['2p','2p','3p','3p','4p','4p','5p','5p','6p','6p','7p','7p','8p'],
  ['1s','1s','1s','2s','3s','4s','5s','6s','7s','8s','9s','N','N'],
  ['2m','2m','3m','3m','4m','4m','5s','5s','6s','6s','7s','7s','W']
];
function setup(match, hands, dora) {
  (hands || HANDS).forEach((h, seat) => TE.applyAction(match, seat, { type: 'setHand', tiles: h }));
  TE.applyAction(match, 0, { type: 'setDora', tile: dora || '9p' });
}
function startMatch(config, hands, dora) {
  const m = TE.createMatch(config || {}, NAMES);
  setup(m, hands, dora);
  return m;
}
function ev(m, seat, event) {
  return TE.applyAction(m, seat, { type: 'event', event });
}
function drawDiscard(m, seat, tile) {
  ev(m, seat, { type: 'draw', tile });
  ev(m, seat, { type: 'discard', tile });
}

test('round labels and config defaults', () => {
  assert.strictEqual(TE.roundLabel(1), '東1局');
  assert.strictEqual(TE.roundLabel(4), '東4局');
  assert.strictEqual(TE.roundLabel(5), '南1局');
  assert.strictEqual(TE.roundLabel(8), '南4局');
  const m = TE.createMatch({}, NAMES);
  assert.strictEqual(m.scores.reduce((a, b) => a + b), 100000);
  assert.strictEqual(m.hands.length, 1);
  assert.strictEqual(TE.deriveHand(m.hands[0], m.config).phase, 'setup');
});

test('setup requires all four 13-tile hands and a dora indicator', () => {
  const m = TE.createMatch({}, NAMES);
  expectThrow(() => ev(m, 0, { type: 'draw', tile: '1m' }), /尚未設定完成/);
  expectThrow(() => TE.applyAction(m, 0, { type: 'setHand', tiles: ['1m'] }), /正好 13 張/);
  HANDS.forEach((h, i) => TE.applyAction(m, i, { type: 'setHand', tiles: h }));
  assert.strictEqual(TE.deriveHand(m.hands[0], m.config).phase, 'setup');
  TE.applyAction(m, 0, { type: 'setDora', tile: '9p' });
  const st = TE.deriveHand(m.hands[0], m.config);
  assert.strictEqual(st.phase, 'draw');
  assert.strictEqual(st.turn, 0);
  assert.deepStrictEqual(st.doraIndicators, ['9p']);
});

test('draw and discard are restricted to the current seat', () => {
  const m = startMatch();
  expectThrow(() => ev(m, 1, { type: 'draw', tile: '9m' }), /未輪到你摸牌/);
  ev(m, 0, { type: 'draw', tile: '9m' });
  let st = TE.deriveHand(m.hands[0], m.config);
  assert.strictEqual(st.phase, 'discard');
  assert.strictEqual(st.hands[0].length, 14);
  expectThrow(() => ev(m, 1, { type: 'discard', tile: '9m' }), /未輪到你捨牌/);
  expectThrow(() => ev(m, 0, { type: 'discard', tile: '1p' }), /你手上沒有/);
  ev(m, 0, { type: 'discard', tile: '9m' });
  st = TE.deriveHand(m.hands[0], m.config);
  assert.strictEqual(st.turn, 1);
  assert.strictEqual(st.phase, 'draw');
  assert.strictEqual(st.hands[0].length, 13);
  assert.strictEqual(st.rivers[0][0].tile, '9m');
  assert.strictEqual(st.rivers[0][0].tsumogiri, true);
  expectThrow(() => ev(m, 0, { type: 'draw', tile: '1m' }), /未輪到你摸牌/);
});

test('riichi deducts 1,000 into kyoutaku and is only allowed on own discard turn', () => {
  const m = startMatch();
  ev(m, 0, { type: 'draw', tile: '9m' });
  expectThrow(() => ev(m, 1, { type: 'riichi' }), /只可在自己摸牌後/);
  ev(m, 0, { type: 'riichi' });
  let st = TE.deriveHand(m.hands[0], m.config);
  assert.strictEqual(st.riichi[0], true);
  assert.strictEqual(st.scores[0], 24000);
  assert.strictEqual(st.kyoutaku, 1);
  expectThrow(() => ev(m, 0, { type: 'riichi' }), /已經宣告立直/);
  ev(m, 0, { type: 'discard', tile: '9m' });
  assert.strictEqual(TE.deriveHand(m.hands[0], m.config).rivers[0][0].riichi, true);
});

test('ron is recorded by the winning seat and uses the last discarder', () => {
  const m = startMatch();
  drawDiscard(m, 0, '9m');
  const r = ev(m, 1, { type: 'win', from: 0, han: 1, fu: 30 });
  assert.strictEqual(r.hand.result.type, 'win');
  assert.strictEqual(r.hand.result.winner, 1);
  assert.strictEqual(r.hand.result.from, 0);
  assert.strictEqual(r.hand.result.handPoints, 1000);
  assert.deepStrictEqual(m.scores, [24000, 26000, 25000, 25000]);
  assert.strictEqual(m.dealer, 1);
  assert.strictEqual(m.round, 2);
  assert.strictEqual(m.hands.length, 2);
  assert.strictEqual(m.hands[1].label, '東2局');
  assert.strictEqual(m.hands[1].dealer, 1);
  assert.strictEqual(TE.deriveHand(m.hands[1], m.config).phase, 'setup');
});

test('tsumo only after own draw; scores and dealer rotation follow calculator', () => {
  const m = startMatch();
  ev(m, 0, { type: 'draw', tile: '9m' });
  expectThrow(() => ev(m, 1, { type: 'win', han: 1, fu: 30 }), /只可在自己摸牌後自摸/);
  const r = ev(m, 0, { type: 'win', han: 1, fu: 30 });
  // dealer tsumo 1 han 30 fu: 500 all -> winner +1500
  assert.deepStrictEqual(r.hand.result.scoresAfter, [26500, 24500, 24500, 24500]);
  assert.strictEqual(m.dealer, 0);
  assert.strictEqual(m.round, 1);
  assert.strictEqual(m.honba, 1);
  assert.strictEqual(m.hands.length, 2);
  assert.strictEqual(m.hands[1].label, '東1局');
  assert.strictEqual(m.hands[1].honba, 1);
  assert.strictEqual(m.hands[1].dealer, 0);
});

test('riichi winner must provide ura indicators; non-riichi winner must not', () => {
  const m = startMatch();
  // quick tsumo by dealer without riichi should still work without ura
  ev(m, 0, { type: 'draw', tile: '9m' });
  ev(m, 0, { type: 'win', han: 1, fu: 30 });
  assert.strictEqual(m.hands[0].result.uraIndicators.length, 0);

  const m2 = startMatch();
  drawDiscard(m2, 0, '9m');
  drawDiscard(m2, 1, '9p');
  drawDiscard(m2, 2, '1m');
  drawDiscard(m2, 3, '2m');
  // seat 0 draws, seat 1 gets a draw to declare riichi
  drawDiscard(m2, 0, '3m');
  ev(m2, 1, { type: 'draw', tile: '9s' });
  ev(m2, 1, { type: 'riichi' });
  ev(m2, 1, { type: 'discard', tile: '9s' });
  drawDiscard(m2, 2, '3s');
  drawDiscard(m2, 3, '4s');
  drawDiscard(m2, 0, '4m');
  ev(m2, 1, { type: 'draw', tile: '8s' });
  expectThrow(() => ev(m2, 1, { type: 'win', han: 2, fu: 30 }), /裡寶牌指示牌/);
  expectThrow(() => ev(m2, 1, { type: 'win', han: 2, fu: 30, uraIndicators: [] }), /裡寶牌指示牌/);
  const r = ev(m2, 1, { type: 'win', han: 2, fu: 30, uraIndicators: ['2m'] });
  assert.deepStrictEqual(r.hand.result.uraIndicators, ['2m']);
  assert.strictEqual(r.hand.result.riichiPlayers[0], 1);
  // winner 1 had 24000 after riichi. Non-dealer tsumo 2han30: dealer 1000, others 500 -> +2000; +1000 kyoutaku = total 3000 -> 27000.
  assert.strictEqual(r.hand.result.scoresAfter[1], 27000);
  assert.strictEqual(r.hand.result.potWon, 1);
  assert.strictEqual(m2.kyoutaku, 0);
});

test('chi is only for next seat and validates a real sequence', () => {
  const hands = HANDS.map(h => h.slice());
  hands[1] = ['2p','3p','5p','5p','6p','6p','7p','7p','8p','8p','1s','1s','9s'];
  hands[0] = ['4p','1m','1m','1m','2m','3m','4m','5m','6m','7m','8m','9m','E'];
  const m = startMatch({}, hands, '9p');
  drawDiscard(m, 0, '4p');
  expectThrow(() => ev(m, 2, { type: 'call', call: 'chi', tiles: ['2p', '3p'] }), /只有下家可以上牌/);
  const r = ev(m, 1, { type: 'call', call: 'chi', tiles: ['2p', '3p'] });
  assert.strictEqual(r.state.turn, 1);
  assert.strictEqual(r.state.phase, 'discard');
  assert.strictEqual(r.state.melds[1].length, 1);
  assert.strictEqual(r.state.melds[1][0].tiles.join(' '), '2p 3p 4p');
  assert.strictEqual(r.state.rivers[0].length, 0);
  assert.strictEqual(r.state.hands[1].length, 11);
  ev(m, 1, { type: 'discard', tile: '9s' });
  assert.strictEqual(TE.deriveHand(m.hands[0], m.config).turn, 2);
  expectThrow(() => ev(m, 1, { type: 'call', call: 'chi', tiles: ['2p', '3p'] }), /不能鳴自己的捨牌/);
});

test('pon from any opponent and open kan reveals an extra dora', () => {
  const hands = HANDS.map(h => h.slice());
  hands[0] = ['4p','1m','1m','1m','2m','3m','4m','5m','6m','7m','8m','9m','E'];
  hands[2] = ['4p','4p','4p','2s','3s','4s','5s','6s','7s','8s','9s','N','N'];
  const m = startMatch({}, hands, '9p');
  drawDiscard(m, 0, '4p');
  const r = ev(m, 2, { type: 'call', call: 'kan', tiles: ['4p','4p','4p'], doraIndicator: '1s' });
  assert.strictEqual(r.state.phase, 'draw');
  assert.strictEqual(r.state.turn, 2);
  assert.strictEqual(r.state.kanCount, 1);
  assert.deepStrictEqual(r.state.doraIndicators, ['9p', '1s']);
  assert.deepStrictEqual(r.state.kanDoraIndicators, ['1s']);
  assert.strictEqual(r.state.rivers[0].length, 0);
  ev(m, 2, { type: 'draw', tile: '1p' });
  ev(m, 2, { type: 'discard', tile: '1p' });
  assert.strictEqual(TE.deriveHand(m.hands[0], m.config).turn, 3);
});

test('ankan reveals an extra dora and requires four copies', () => {
  const hands = HANDS.map(h => h.slice());
  hands[0] = ['9p','9p','9p','2m','3m','4m','5m','6m','7m','8m','9m','E','E'];
  const m = startMatch({}, hands, '1s');
  ev(m, 0, { type: 'draw', tile: '9p' });
  expectThrow(() => ev(m, 0, { type: 'ankan', tile: '1m', doraIndicator: '2s' }), /不足四張/);
  const r = ev(m, 0, { type: 'ankan', tile: '9p', doraIndicator: '2s' });
  assert.strictEqual(r.state.phase, 'draw');
  assert.strictEqual(r.state.turn, 0);
  assert.strictEqual(r.state.kanCount, 1);
  assert.deepStrictEqual(r.state.doraIndicators, ['1s', '2s']);
  assert.strictEqual(r.state.melds[0][0].closed, true);
  assert.strictEqual(r.state.hands[0].length, 10);
});

test('exhaustive draw advances honba and rotates dealer only when dealer is not tenpai', () => {
  const m = startMatch();
  ev(m, 0, { type: 'draw', tile: '9m' });
  const r = ev(m, 0, { type: 'drawEnd', tenpai: [1, 2] });
  assert.strictEqual(r.hand.result.type, 'draw');
  // tenpai 1,2 +1500 each; others -1500
  assert.deepStrictEqual(m.scores, [23500, 26500, 26500, 23500]);
  assert.strictEqual(m.honba, 1);
  assert.strictEqual(m.dealer, 1);
  assert.strictEqual(m.round, 2);
  assert.strictEqual(m.hands[1].label, '東2局');
  assert.strictEqual(m.hands[1].honba, 1);
});

test('dealer tenpai draw keeps dealer and round', () => {
  const m = startMatch();
  ev(m, 0, { type: 'draw', tile: '9m' });
  ev(m, 0, { type: 'drawEnd', tenpai: [0] });
  assert.strictEqual(m.dealer, 0);
  assert.strictEqual(m.round, 1);
  assert.strictEqual(m.honba, 1);
  assert.strictEqual(m.hands[1].label, '東1局');
});

test('chombo refunds this hand riichi sticks, keeps dealer and increments honba', () => {
  const m = startMatch();
  drawDiscard(m, 0, '9m');
  ev(m, 1, { type: 'draw', tile: '9p' });
  ev(m, 1, { type: 'riichi' });
  ev(m, 1, { type: 'discard', tile: '9p' });
  expectThrow(() => ev(m, 0, { type: 'chombo', offender: 3 }), /只有輪到摸打者/);
  const r = ev(m, 2, { type: 'chombo', offender: 3 });
  assert.strictEqual(r.hand.result.type, 'chombo');
  assert.strictEqual(r.hand.result.offender, 3);
  assert.deepStrictEqual(r.hand.result.scoresAfter, [29000, 29000, 29000, 13000]);
  assert.strictEqual(m.kyoutaku, 0);
  assert.strictEqual(m.dealer, 0);
  assert.strictEqual(m.round, 1);
  assert.strictEqual(m.honba, 1);
  assert.strictEqual(m.hands.length, 2);
  assert.strictEqual(m.hands[1].label, '東1局');
  assert.strictEqual(m.hands[1].honba, 1);
});

test('tonpuu ends after East 4 rotates', () => {
  const m = startMatch({ length: 'tonpuu' });
  for (let i = 0; i < 4; i++) {
    if (i > 0) setup(m);
    const d = m.dealer;
    ev(m, d, { type: 'draw', tile: '9m' });
    ev(m, d, { type: 'discard', tile: '9m' });
    // non-dealer ron; dealer rotates each time
    ev(m, TE.nextSeat(d), { type: 'win', from: d, han: 1, fu: 30 });
  }
  assert.strictEqual(m.ended, true);
  assert.strictEqual(m.hands.length, 4);
  assert.strictEqual(m.round, 5);
  assert(m.final && m.final.length === 4);
  assert(m.final.reduce((a, r) => a + r.pt, 0) === 0);
});

test('event log replay at any prefix reconstructs hands, rivers and dora', () => {
  const m = startMatch();
  ev(m, 0, { type: 'draw', tile: '9m' });
  ev(m, 0, { type: 'discard', tile: '9m' });
  ev(m, 1, { type: 'draw', tile: '1p' });
  ev(m, 1, { type: 'riichi' });
  ev(m, 1, { type: 'discard', tile: '1p' });
  const h = m.hands[0];
  assert.strictEqual(h.events.length, 5);
  const s0 = TE.deriveHand(h, m.config, 0);
  assert.strictEqual(s0.rivers[0].length, 0);
  assert.strictEqual(s0.turn, 0);
  const s1 = TE.deriveHand(h, m.config, 1);
  assert.strictEqual(s1.hands[0].length, 14);
  const s2 = TE.deriveHand(h, m.config, 2);
  assert.strictEqual(s2.rivers[0].length, 1);
  const s4 = TE.deriveHand(h, m.config, 4);
  assert.strictEqual(s4.riichi[1], true);
  assert.strictEqual(s4.scores[1], 24000);
  const s5 = TE.deriveHand(h, m.config, 5);
  assert.strictEqual(s5.turn, 2);
  assert.strictEqual(s5.rivers[1][0].riichi, true);
});

test('invalid actions never change the event log', () => {
  const m = startMatch();
  const before = JSON.stringify(m);
  try { ev(m, 1, { type: 'draw', tile: '9m' }); } catch (e) {}
  try { ev(m, 0, { type: 'discard', tile: '9m' }); } catch (e) {}
  assert.strictEqual(JSON.stringify(m), before);
});

console.log('\nTABLE ENGINE RESULT passed=' + passed);
