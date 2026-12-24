'use strict';
const assert = require('assert');
require('../engine.js');
require('../table-engine.js');
const B = require('../bot-engine.js');
const E = globalThis.ReviewEngine;
const T = globalThis.TableEngine;

for (let i = 0; i < B.TEMPLATES.length; i++) {
  const tiles = E.parseTiles(B.TEMPLATES[i]);
  assert.strictEqual(tiles.length, 13, 'template ' + i + ' should have 13 tiles');
  assert.strictEqual(E.shanten(E.countsFromTiles(tiles), 0), 0, 'template ' + i + ' should be tenpai');
  assert(tiles.every((t, idx) => tiles.indexOf(t) < 0 || idx === tiles.indexOf(t) || tiles.filter(x => E.tileIndex(x) === E.tileIndex(t)).length <= 4));
}

function applyBot(m, a) {
  if (a.type === 'setupHand') return T.applyAction(m, a.seat, { type: 'setHand', tiles: a.tiles });
  if (a.type === 'setupDora') return T.applyAction(m, 0, { type: 'setDora', tile: a.tile });
  return T.applyAction(m, a.seat, { type: 'event', event: a.event });
}

let m = T.createMatch({ length: 'tonpuu' }, ['甲', '乙', '丙', '丁']);
const first = B.nextBotAction(m, [0, 1, 2, 3], 'SEED0');
const first2 = B.nextBotAction(m, [0, 1, 2, 3], 'SEED0');
assert.deepStrictEqual(first, first2, 'bot decision must be deterministic');
assert.strictEqual(first.type, 'setupHand');

const counts = { draw: 0, discard: 0, riichi: 0, win: 0, call: 0, drawEnd: 0 };
let actions = 0;
while (!m.ended && actions < 4000) {
  const a = B.nextBotAction(m, [0, 1, 2, 3], 'SEED0');
  assert(a, 'bot should always have an action while all four seats are bots; actions=' + actions);
  if (a.type === 'event') {
    if (a.event.type === 'call') counts.call++;
    else counts[a.event.type] = (counts[a.event.type] || 0) + 1;
  }
  applyBot(m, a);
  actions++;
}
assert.strictEqual(m.ended, true, 'bot-only tonpuu match should finish');
assert(actions > 40, 'bots should actually play many actions');
assert(counts.draw > 0 && counts.discard > 0 && counts.win > 0, 'bots should draw, discard and win');
assert(counts.call > 0, 'bots should exercise call operations');
assert(m.hands.length >= 4, 'tonpuu should span at least four hands');
assert(m.final && m.final.length === 4, 'final ranking should be calculated');
assert(m.hands.every(h => h.result || h === m.hands[m.hands.length - 1]), 'completed hands should have a result');
for (const h of m.hands) {
  assert(h.events.length <= 500, 'sanity limit on events per hand');
  assert(h.initialHands.every(arr => Array.isArray(arr) && arr.length === 13), 'bots should fill all starting hands');
}
console.log('PASS bot engine simulation: actions=' + actions + ' hands=' + m.hands.length + ' wins=' + counts.win + ' riichi=' + counts.riichi + ' calls=' + counts.call);
