'use strict';
const assert = require('assert');
require('../engine.js');
require('../table-engine.js');
const T = globalThis.TableEngine;
const A = require('../analysis-engine.js');
const B = require('../bot-engine.js');

/* A complete 巡 starts with the dealer's discard and requires all four seats
 * to have discarded once. With dealer=2 the order is 2,3,0,1. */
const synthetic = {
  dealer: 2,
  result: { type: 'draw' },
  events: [
    { type: 'discard', player: 2 }, { type: 'discard', player: 3 },
    { type: 'discard', player: 0 }, { type: 'discard', player: 1 },
    { type: 'discard', player: 2 }, { type: 'discard', player: 3 },
    { type: 'drawEnd' }
  ]
};
const synthSteps = A.buildReviewSteps(synthetic);
assert.deepStrictEqual(synthSteps.map(s => s.label), ['配牌', '第 1 巡', '流局']);
assert.deepStrictEqual(synthSteps.map(s => s.upto), [0, 4, 7]);
assert.strictEqual(synthSteps[1].cycle, 1);

/* Three players discarding is not yet a complete 巡 (and a call can alter
 * who discards), so no 第 1 巡 step may exist yet. */
const partial = { dealer: 2, result: null, events: [
  { type: 'discard', player: 2 }, { type: 'discard', player: 3 },
  { type: 'discard', player: 0 }, { type: 'discard', player: 2 }
] };
assert.strictEqual(A.buildReviewSteps(partial).filter(s => s.kind === 'tour').length, 0);

// Generate a deterministic four-hand bot match (no network) for AI analysis.
const match = T.createMatch({ length: 'tonpuu' }, ['甲', '乙', '丙', '丁']);
let actions = 0;
while (!match.ended && actions < 3000) {
  const a = B.nextBotAction(match, [0, 1, 2, 3], 'SEED0');
  assert(a);
  if (a.type === 'setupHand') T.applyAction(match, a.seat, { type: 'setHand', tiles: a.tiles });
  else if (a.type === 'setupDora') T.applyAction(match, 0, { type: 'setDora', tile: a.tile });
  else T.applyAction(match, a.seat, { type: 'event', event: a.event });
  actions++;
}
assert.strictEqual(match.ended, true);
const r = A.analyzeMatch(match);
assert.strictEqual(r.hands.length, match.hands.length);
assert(r.totals.total > 20, 'full match should expose many decisions');
assert(r.totals.discard.total > 0 && r.totals.discard.forced > 0, 'both free and forced riichi discards counted');
assert(r.totals.call.total > 0, 'pon/chi/kan decisions analysed');
assert(r.totals.pass.total > 0, 'missed pon/chi opportunities analysed');
assert(r.totals.riichi.total > 0, 'riichi decisions analysed');
assert.strictEqual(r.players.length, 4, 'per-player summaries exist');
assert.strictEqual(r.players.reduce((n, p) => n + p.summary.total, 0), r.totals.total, 'player summaries cover every decision');
assert(r.players.every(p => p.name && p.summary.total > 0), 'every player has individual decisions');
const all = r.hands.flatMap(h => h.decisions);
for (const d of all) {
  assert(d.playerName, 'decision has player name');
  assert(Array.isArray(d.why) && d.why.length, 'decision has explanation');
  assert(['good', 'ok', 'warn', 'neutral'].includes(d.tone), 'tone known');
}
assert(all.some(d => d.type === 'discard' && d.handBefore && d.handBefore.length === 14), 'discard evidence has the 14-tile hand');
assert(all.some(d => d.type === 'call' && d.beforeShanten != null && d.afterShanten != null), 'call analysis compares before/after');
assert(all.some(d => d.type === 'pass' && d.calledTile != null && d.availableLabels && d.why.length), 'pass decision names the called tile and available call');
assert(all.some(d => d.type === 'pass' && d.verdict === '可考慮鳴牌'), 'pass decision can flag a missed improving call');
assert(all.some(d => d.type === 'riichi' && d.waitTotal >= 0 && d.waits), 'riichi analysis includes waits');
assert(r.hands.some(h => h.decisions.some(d => d.type === 'riichi' && d.verdict === '立直合理')), 'tenpai riichi is evaluated');
const ratedDiscards = all.filter(d => d.type === 'discard' && !d.forced);
for (const d of ratedDiscards) {
  assert(Array.isArray(d.probabilities) && d.probabilities.length === new Set(d.handBefore).size, 'probability for every distinct discard option');
  const sum = d.probabilities.reduce((n, c) => n + c.probability, 0);
  assert(Math.abs(sum - 100) < 0.11, 'discard probabilities sum to 100%: ' + sum);
  assert(d.probabilities.some(c => c.tile === d.actualTile && Math.abs(c.probability - d.actualProbability) < 0.001), 'actual discard has its model probability');
}

// On the long hand with calls, every complete-tour step must end on the
// discard that makes all four seats' rivers present for that tour.
const longHand = match.hands.find(h => h.events.length > 20);
const longSteps = A.buildReviewSteps(longHand).filter(s => s.kind === 'tour');
assert(longSteps.length >= 1, 'long hand has complete tours');
assert(longSteps.every((s, i) => s.label === '第 ' + (i + 1) + ' 巡'), 'tours numbered after completion');
console.log('PASS analysis engine: decisions=' + r.totals.total + ' discard=' + r.totals.discard.total + ' calls=' + r.totals.call.total + ' riichi=' + r.totals.riichi.total + ' tours=' + longSteps.length);
