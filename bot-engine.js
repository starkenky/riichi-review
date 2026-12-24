/* 牌譜復盤室 —— 電腦玩家（測試用；純規則、無 DOM）。
 * 三位測試電腦會自動配牌、摸牌、捨牌、立直，並在有真正成和形時榮和／自摸；
 * 亦會隨機（以房號及事件數決定，可重現）碰、上、明槓，讓房主可以單人測試完整對局操作。
 * 所有動作仍然是經過 TableEngine 的同一套驗證後才寫入牌譜。
 */
(function(root){
  'use strict';
  var T = root.TableEngine || (typeof require !== 'undefined' ? require('./table-engine.js') : null);
  var E = root.ReviewEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  /* 13 張、已經聽牌的測試配牌（每副牌都是 3 面子 + 一對 + 一搭）。 */
  var TEMPLATES = [
    '123m456m789m12p55s',
    '234m345p678s99m78p',
    '123p456p789p45m77s',
    '123s456s789s67p22m',
    '234m567m789p11s67s'
  ];
  var MAX_DISCARDS = 60;

  function hashStr(s){
    var h = 2166136261;
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function unit(seed){
    var h = hashStr(seed);
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function pick(seed, arr){ return arr[Math.floor(unit(seed) * arr.length) % arr.length]; }
  function sort(list){ return T.sortCodes(list); }
  function isBot(seat, botSeats){ return botSeats.indexOf(seat) >= 0; }
  function templateFor(seat, hand){
    return sort(E.parseTiles(TEMPLATES[(seat + (hand.index || 0)) % TEMPLATES.length]));
  }
  function countOf(list, tile){
    var idx = E.tileIndex(tile), n = 0;
    for (var i = 0; i < list.length; i++) if (E.tileIndex(list[i]) === idx) n++;
    return n;
  }
  function chiPairs(hand, called){
    var idx = E.tileIndex(called);
    if (idx >= 27) return [];
    var num = idx % 9, suit = Math.floor(idx / 9), out = [];
    for (var s = Math.max(0, num - 2); s <= Math.min(num, 6); s++){
      var arr = [E.tileText(suit * 9 + s), E.tileText(suit * 9 + s + 1), E.tileText(suit * 9 + s + 2)];
      var need = arr.filter(function(t){ return E.tileIndex(t) !== idx; });
      if (countOf(hand, need[0]) > 0 && countOf(hand, need[1]) > 0) out.push(need);
    }
    return out;
  }
  function usedTiles(state){
    var used = new Array(34).fill(0);
    function add(t){ try { used[E.tileIndex(t)]++; } catch(e){} }
    for (var s = 0; s < 4; s++){
      state.hands[s].forEach(add);
      (state.melds[s] || []).forEach(function(m){ (m.tiles || []).forEach(add); });
      (state.rivers[s] || []).forEach(function(r){ add(r.tile || r); });
    }
    (state.doraIndicators || []).forEach(add);
    return used;
  }
  function chooseDraw(state, seed){
    var used = usedTiles(state), remain = [];
    for (var i = 0; i < 34; i++){
      var n = 4 - (used[i] || 0);
      for (var k = 0; k < n; k++) remain.push(E.tileText(i));
    }
    if (!remain.length) return null;
    return pick(seed, remain);
  }
  function isAgari(state, seat, extra){
    var tiles = state.hands[seat].slice();
    if (extra != null) tiles.push(T.canonical(extra));
    try { return E.shanten(E.countsFromTiles(tiles), state.melds[seat].length) < 0; }
    catch(e){ return false; }
  }
  function canBotRiichi(state, seat){
    if (state.phase !== 'discard' || state.turn !== seat) return false;
    if (state.riichi[seat]) return false;
    if (state.melds[seat].some(function(m){ return !m.closed; })) return false;
    if (state.scores[seat] < 1000) return false;
    return E.shanten(E.countsFromTiles(state.hands[seat]), state.melds[seat].length) === 0;
  }
  function chooseDiscard(state, seat, hand, seed){
    if (state.drawnTile) return state.drawnTile; // 摸切：保留原本的聽牌形
    var uniq = [], seen = {};
    state.hands[seat].forEach(function(t){
      var c = T.canonical(t);
      if (!seen[c]){ seen[c] = true; uniq.push(c); }
    });
    if (!uniq.length) return null;
    var best = [], bestSh = 99;
    uniq.forEach(function(t){
      var c = E.countsFromTiles(state.hands[seat]);
      c[E.tileIndex(t)]--;
      var sh = E.shanten(c, state.melds[seat].length);
      if (sh < bestSh){ bestSh = sh; best = [t]; }
      else if (sh === bestSh) best.push(t);
    });
    return pick(seed, best);
  }
  function uraFor(state, seat, seed){
    var out = [];
    for (var i = 0; i < state.doraIndicators.length; i++) out.push(E.tileText(hashStr(seed + '|ura|' + i) % 34));
    return out;
  }
  function winEvent(state, seat, from, seed){
    var ev = {
      type: 'win', from: from == null ? null : from,
      han: 1, fu: 30, yakuman: 0,
      yaku: [state.riichi[seat] ? '立直' : '電腦和牌']
    };
    if (state.riichi[seat]) ev.uraIndicators = uraFor(state, seat, seed);
    return ev;
  }
  function makeDrawEvent(st, seat, hand, seed){
    var tile = null;
    for (var attempt = 0; attempt < 8 && !tile; attempt++) tile = chooseDraw(st, seed + '|draw|' + attempt);
    return tile ? { type: 'event', seat: seat, event: { type: 'draw', tile: tile } } : null;
  }
  function callAction(st, hand, botSeats, seed){
    var ld = st.lastDiscard;
    if (!ld) return null;
    for (var bi = 0; bi < botSeats.length; bi++){
      var b = botSeats[bi];
      if (b === ld.player || st.riichi[b]) continue;
      var h = st.hands[b];
      var c = countOf(h, ld.tile);
      if (c >= 3){
        return { type: 'event', seat: b, event: {
          type: 'call', call: 'kan', tiles: [ld.tile, ld.tile, ld.tile],
          doraIndicator: E.tileText(hashStr(seed + '|kandora|' + b) % 34)
        } };
      }
      if (c >= 2){
        return { type: 'event', seat: b, event: { type: 'call', call: 'pon', tiles: [ld.tile, ld.tile] } };
      }
      if (b === st.turn){
        var pairs = chiPairs(h, ld.tile);
        if (pairs.length){
          var pair = pairs[hashStr(seed + '|chi|' + b) % pairs.length];
          return { type: 'event', seat: b, event: { type: 'call', call: 'chi', tiles: pair } };
        }
      }
    }
    return null;
  }
  function tenpaiSeats(st){
    var out = [];
    for (var s = 0; s < 4; s++){
      try {
        if (E.shanten(E.countsFromTiles(st.hands[s]), st.melds[s].length) <= 0) out.push(s);
      } catch(e){}
    }
    return out;
  }

  /* Returns the next bot action based only on the current match state. */
  function nextBotAction(match, botSeats, seed){
    if (!match || match.ended || !botSeats || !botSeats.length) return null;
    var hand = T.currentHand(match);
    if (!hand) return null;
    seed = String(seed || 'room');

    if (!T.setupComplete(hand)){
      for (var bi = 0; bi < botSeats.length; bi++){
        var sb = botSeats[bi];
        if (!Array.isArray(hand.initialHands[sb])){
          return { type: 'setupHand', seat: sb, tiles: templateFor(sb, hand) };
        }
      }
      if (!hand.initialDora && isBot(hand.dealer, botSeats)){
        return { type: 'setupDora', tile: E.tileText(hashStr(seed + '|dora|' + hand.index) % 34) };
      }
      return null;
    }
    var st = T.deriveHand(hand, match.config);
    if (st.result) return null;
    var stepSeed = seed + '|' + hand.index + '|' + (hand.events ? hand.events.length : 0);
    var discardCount = (hand.events || []).filter(function(e){ return e.type === 'discard'; }).length;

    /* 流局 insurance：打完 60 次捨牌後由輪到的電腦宣告流局。 */
    if ((st.phase === 'draw' || st.phase === 'discard') && isBot(st.turn, botSeats) && discardCount >= MAX_DISCARDS){
      return { type: 'event', seat: st.turn, event: { type: 'drawEnd', tenpai: tenpaiSeats(st) } };
    }

    if (st.phase === 'draw' && st.lastDiscard){
      var ld = st.lastDiscard;
      for (var r = 0; r < 4; r++){
        if (isBot(r, botSeats) && r !== ld.player && isAgari(st, r, ld.tile)){
          return { type: 'event', seat: r, event: winEvent(st, r, ld.player, stepSeed) };
        }
      }
      var call = callAction(st, null, botSeats, stepSeed);
      if (call) return call;
    }

    if (st.phase === 'draw' && isBot(st.turn, botSeats)){
      return makeDrawEvent(st, st.turn, hand, stepSeed);
    }

    if (st.phase === 'discard' && isBot(st.turn, botSeats)){
      var b = st.turn;
      if (st.drawnTile && isAgari(st, b, null)){
        return { type: 'event', seat: b, event: winEvent(st, b, null, stepSeed) };
      }
      if (discardCount >= 3 && canBotRiichi(st, b)) return { type: 'event', seat: b, event: { type: 'riichi' } };
      var tile = chooseDiscard(st, b, hand, stepSeed);
      if (tile) return { type: 'event', seat: b, event: { type: 'discard', tile: tile } };
    }
    return null;
  }

  var api = {
    TEMPLATES: TEMPLATES, MAX_DISCARDS: MAX_DISCARDS,
    nextBotAction: nextBotAction, peek: nextBotAction,
    isAgari: isAgari, chooseDraw: chooseDraw
  };
  root.BotEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.BotEngine;
