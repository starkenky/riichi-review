/* 完整立直麻雀牌譜 —— 四人對局狀態機（無 DOM、無網絡；瀏覽器及 Node 共用）。
 * 規則及支付沿用 ReviewEngine（與立直麻雀計分機相同）：
 *   - 四人、東風戰／東南戰、起點／返點／馬
 *   - 切上滿貫、數え役滿、負分即結束（可設定）
 *   - 莊家連莊／過莊、本場、立直棒供託
 *   - 榮和只接受單一放銃者；由和牌者本人記錄。
 */
(function(root){
  'use strict';
  var T = root.ReviewEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  var WINDS = ['東', '南', '西', '北'];

  function cfgNumber(v, d, lo, hi){
    v = Number(v);
    if (!isFinite(v)) return d;
    v = Math.round(v);
    if (lo != null && v < lo) v = lo;
    if (hi != null && v > hi) v = hi;
    return v;
  }
  function normalizeConfig(raw){
    raw = raw || {};
    var length = raw.length === 'tonpuu' ? 'tonpuu' : 'hanchan';
    var uma = Array.isArray(raw.uma) && raw.uma.length === 4 ? raw.uma.map(Number) : [50, 10, -10, -30];
    uma = uma.map(function(v){ return isFinite(v) ? v : 0; });
    return {
      length: length,
      startScore: cfgNumber(raw.startScore, 25000, 1000, 1000000),
      returnScore: cfgNumber(raw.returnScore, 30000, 0, 1000000),
      uma: uma,
      kiriage: raw.kiriage !== false,
      kazoeYakuman: raw.kazoeYakuman === true,
      tobiEnd: raw.tobiEnd === true
    };
  }
  function totalRounds(config){
    return normalizeConfig(config).length === 'tonpuu' ? 4 : 8;
  }
  function roundLabel(round, players){
    players = players || 4;
    var w = Math.floor((round - 1) / players);
    var n = ((round - 1) % players) + 1;
    return (WINDS[w] || '北') + n + '局';
  }
  function nextSeat(p){ return (p + 1) % 4; }
  function canonical(tile){
    return T.tileText(T.tileIndex(tile));
  }
  function sameTile(a, b){ return T.tileIndex(a) === T.tileIndex(b); }
  function sortCodes(list){
    return list.slice().sort(function(a, b){ return T.tileIndex(a) - T.tileIndex(b); });
  }
  function countOf(list, tile){
    var idx = T.tileIndex(tile), n = 0;
    for (var i = 0; i < list.length; i++) if (T.tileIndex(list[i]) === idx) n++;
    return n;
  }
  function takeTile(list, tile){
    var idx = T.tileIndex(tile);
    for (var i = 0; i < list.length; i++){
      if (T.tileIndex(list[i]) === idx){ list.splice(i, 1); return true; }
    }
    return false;
  }
  function validCodes(list, need){
    if (!Array.isArray(list)) return null;
    if (need != null && list.length !== need) return null;
    var out = [];
    try { out = list.map(canonical); } catch(e){ return null; }
    return out;
  }

  /* ------------------------------------------------------------------ hand */
  function newHandRecord(match){
    return {
      index: match.hands.length,
      label: roundLabel(match.round, 4),
      dealer: match.dealer,
      honba: match.honba,
      kyoutaku: match.kyoutaku,
      scoresBefore: match.scores.slice(),
      initialHands: [null, null, null, null],
      initialDora: null,
      events: [],
      result: null,
      startedAt: null,
      endedAt: null
    };
  }
  function setupComplete(hand){
    if (!hand || !hand.initialDora) return false;
    if (!Array.isArray(hand.initialHands) || hand.initialHands.length !== 4) return false;
    for (var i = 0; i < 4; i++){
      if (!Array.isArray(hand.initialHands[i]) || hand.initialHands[i].length !== 13) return false;
    }
    return true;
  }
  function createMatch(rawConfig, names){
    if (!Array.isArray(names) || names.length !== 4) throw new Error('需要四位玩家');
    var config = normalizeConfig(rawConfig);
    var match = {
      config: config,
      names: names.map(function(n){ return String(n || '玩家').slice(0, 24); }),
      scores: [config.startScore, config.startScore, config.startScore, config.startScore],
      dealer: 0,
      round: 1,
      honba: 0,
      kyoutaku: 0,
      startedAt: Date.now(),
      endedAt: null,
      ended: false,
      hands: []
    };
    match.hands.push(newHandRecord(match));
    return match;
  }

  /* -------------------------------------------------------- derive from log */
  function initialHandState(hand){
    return {
      setupComplete: false,
      hands: (hand.initialHands || []).map(function(list){ return Array.isArray(list) ? list.slice() : []; }),
      melds: [[], [], [], []],
      rivers: [[], [], [], []],
      riichi: [false, false, false, false],
      riichiPlayers: [],
      scores: hand.scoresBefore.slice(),
      kyoutaku: hand.kyoutaku || 0,
      dealer: hand.dealer,
      turn: hand.dealer,
      phase: 'setup',
      lastDiscard: null,
      drawnTile: null,
      kanDoraIndicators: [],
      doraIndicators: [],
      kanCount: 0,
      result: null
    };
  }
  function addDora(state, event){
    if (!event.doraIndicator) throw new Error('槓牌需要新的寶牌指示牌');
    var ind = canonical(event.doraIndicator);
    state.doraIndicators.push(ind);
    state.kanDoraIndicators.push(ind);
    state.kanCount++;
  }
  function computeWinResult(state, event, config, hand){
    var mode = event.from == null ? 'tsumo' : 'ron';
    var raw = {
      type: 'win', winner: event.player, mode: 'tsumo',
      han: event.han, fu: event.fu, yakuman: event.yakuman,
      yaku: event.yaku, riichiPlayers: state.riichiPlayers.slice()
    };
    if (mode === 'ron'){ raw.mode = 'ron'; raw.discarder = event.from; }
    var s;
    try { s = T.normalizeSettlement(raw, { events: hand.events || [] }); }
    catch(e){ throw new Error(e.message); }
    if (mode === 'ron' && s.discarder === s.winner) throw new Error('放銃者不能與和牌者相同');
    var yak = s.yakuman || 0;
    var effectiveHan = yak > 0 ? 13 * yak : s.han;
    var effectiveFu = yak > 0 ? 30 : s.fu;
    var kazoe = yak > 0 ? true : config.kazoeYakuman;
    var payOpts = { kiriage: config.kiriage !== false, kazoeYakuman: kazoe };
    var res = T.winPayments({
      han: effectiveHan, fu: effectiveFu, winner: s.winner, mode: s.mode,
      discarder: s.discarder, honba: hand.honba, sticks: state.kyoutaku,
      dealer: hand.dealer, players: 4, kiriage: config.kiriage !== false, kazoeYakuman: kazoe
    });
    var scoresAfter = state.scores.map(function(v, i){ return v + res.deltas[i]; });
    var payments = [0, 0, 0, 0];
    if (s.mode === 'ron') payments[s.discarder] = res.total - 1000 * state.kyoutaku;
    else for (var i = 0; i < 4; i++) if (i !== s.winner) payments[i] = -res.deltas[i];
    var limit = T.limitName(effectiveHan, effectiveFu, payOpts);
    var winningTile = s.mode === 'ron' ? (state.lastDiscard && state.lastDiscard.tile) : state.drawnTile;
    var ura = [];
    if (state.riichi[s.winner]) ura = validCodes(event.uraIndicators || [], state.doraIndicators.length) || [];
    return {
      type: 'win',
      settlement: s,
      winner: s.winner,
      from: s.mode === 'ron' ? s.discarder : null,
      tile: winningTile || null,
      han: effectiveHan,
      fu: effectiveFu,
      yakuman: yak,
      yaku: s.yaku || [],
      limit: limit,
      handPoints: res.total - 1000 * state.kyoutaku,
      total: res.total,
      payments: payments,
      deltas: res.deltas.slice(),
      scoresAfter: scoresAfter,
      potBefore: state.kyoutaku,
      potWon: state.kyoutaku,
      potAfter: 0,
      riichiPlayers: state.riichiPlayers.slice(),
      uraIndicators: ura,
      dealer: hand.dealer,
      honba: hand.honba
    };
  }
  function computeDrawResult(state, event){
    var tenpai = [];
    (event.tenpai || []).forEach(function(n){
      n = Number(n);
      if (Number.isInteger(n) && n >= 0 && n < 4 && tenpai.indexOf(n) < 0) tenpai.push(n);
    });
    tenpai.sort(function(a, b){ return a - b; });
    var deltas = T.drawPayments(4, tenpai);
    return {
      type: 'draw', tenpai: tenpai, deltas: deltas.slice(),
      scoresAfter: state.scores.map(function(v, i){ return v + deltas[i]; }),
      potBefore: state.kyoutaku, potAfter: state.kyoutaku,
      riichiPlayers: state.riichiPlayers.slice()
    };
  }
  /* Apply one already-validated event to a state object. Shared by derive and apply. */
  function reduceEvent(state, event, config, hand){
    var p = Number(event.player);
    if (event.type === 'draw'){
      state.hands[p].push(canonical(event.tile));
      state.drawnTile = canonical(event.tile);
      state.phase = 'discard';
      state.lastDiscard = null;
    } else if (event.type === 'discard'){
      var dt = canonical(event.tile);
      takeTile(state.hands[p], dt);
      var riichiDiscard = !!state.riichi[p];
      state.rivers[p].push({ tile: dt, tsumogiri: !!event.tsumogiri, riichi: riichiDiscard });
      state.lastDiscard = { player: p, tile: dt, tsumogiri: !!event.tsumogiri, riichi: riichiDiscard };
      state.drawnTile = null;
      state.turn = nextSeat(p);
      state.phase = 'draw';
    } else if (event.type === 'riichi'){
      state.riichi[p] = true;
      state.riichiPlayers.push(p);
      state.scores[p] -= 1000;
      state.kyoutaku += 1;
    } else if (event.type === 'call'){
      var from = event.from != null ? Number(event.from) : state.lastDiscard.player;
      var called = state.lastDiscard.tile;
      var own = validCodes(event.tiles, event.call === 'kan' ? 3 : 2) || [];
      own.forEach(function(t){ takeTile(state.hands[p], t); });
      state.rivers[from].pop(); // 被鳴的牌由牌河移到副露
      state.melds[p].push({
        kind: event.call, tiles: own.concat([called]), called: called, from: from,
        closed: false, added: false
      });
      if (event.call === 'kan') addDora(state, event);
      state.turn = p;
      state.phase = event.call === 'kan' ? 'draw' : 'discard';
      state.lastDiscard = null;
      state.drawnTile = null;
      if (event.call !== 'kan') state.drawnTile = null;
    } else if (event.type === 'ankan'){
      var at = canonical(event.tile);
      for (var a = 0; a < 4; a++) takeTile(state.hands[p], at);
      state.melds[p].push({ kind: 'kan', tiles: [at, at, at, at], called: null, from: null, closed: true, added: false });
      addDora(state, event);
      state.turn = p;
      state.phase = 'draw';
      state.lastDiscard = null;
      state.drawnTile = null;
    } else if (event.type === 'kakan'){
      var kt = canonical(event.tile);
      takeTile(state.hands[p], kt);
      for (var mi = 0; mi < state.melds[p].length; mi++){
        var m = state.melds[p][mi];
        if (m.kind === 'pon' && sameTile(m.tiles[0], kt)){
          m.kind = 'kan'; m.added = true; m.tiles.push(kt);
          break;
        }
      }
      addDora(state, event);
      state.turn = p;
      state.phase = 'draw';
      state.lastDiscard = null;
      state.drawnTile = null;
    } else if (event.type === 'win'){
      var wr = computeWinResult(state, event, config, hand);
      state.result = wr;
      state.scores = wr.scoresAfter.slice();
      state.kyoutaku = 0;
      state.turn = wr.winner;
      state.phase = 'ended';
      state.drawnTile = null;
      state.lastDiscard = null;
    } else if (event.type === 'drawEnd'){
      var dr = computeDrawResult(state, event);
      state.result = dr;
      state.scores = dr.scoresAfter.slice();
      state.phase = 'ended';
      state.drawnTile = null;
      state.lastDiscard = null;
    } else if (event.type === 'chombo'){
      var offender = Number(event.offender);
      var ch = T.chomboPayments(4, offender);
      var cd = ch.deltas.slice();
      var refunds = state.riichiPlayers.slice();
      refunds.forEach(function(x){ cd[x] += 1000; });
      var potBefore = state.kyoutaku;
      state.scores = state.scores.map(function(v, i){ return v + cd[i]; });
      state.kyoutaku = Math.max(0, state.kyoutaku - refunds.length);
      state.result = {
        type: 'chombo', offender: offender, penalty: ch.total, deltas: cd,
        scoresAfter: state.scores.slice(), potBefore: potBefore, potAfter: state.kyoutaku,
        refunds: refunds, riichiPlayers: refunds.slice(),
        dealer: hand.dealer, honba: hand.honba
      };
      state.phase = 'ended';
      state.drawnTile = null;
      state.lastDiscard = null;
    } else {
      throw new Error('不支援的事件：' + event.type);
    }
    return state;
  }
  function deriveHand(hand, config, upto){
    if (!hand) return null;
    var st = initialHandState(hand);
    if (!setupComplete(hand)){
      st.setupComplete = false;
      st.phase = 'setup';
      return st;
    }
    st.setupComplete = true;
    st.phase = 'draw';
    st.doraIndicators = [canonical(hand.initialDora)];
    var events = hand.events || [];
    var limit = upto == null ? events.length : Math.max(0, Math.min(events.length, upto));
    for (var i = 0; i < limit; i++) reduceEvent(st, events[i], config, hand);
    return st;
  }

  /* --------------------------------------------------------------- validate */
  function canChi(called, a, b){
    var ia, ib, ic;
    try { ia = T.tileIndex(called); ib = T.tileIndex(a); ic = T.tileIndex(b); }
    catch(e){ return false; }
    if (ia >= 27 || ib >= 27 || ic >= 27) return false;
    if (Math.floor(ia / 9) !== Math.floor(ib / 9) || Math.floor(ia / 9) !== Math.floor(ic / 9)) return false;
    var arr = [ia, ib, ic].sort(function(x, y){ return x - y; });
    return arr[1] === arr[0] + 1 && arr[2] === arr[1] + 1;
  }
  function validateEvent(hand, config, state, actor, event){
    if (!setupComplete(hand)) throw new Error('四家配牌及寶牌指示牌尚未設定完成');
    if (!event || typeof event.type !== 'string') throw new Error('事件格式錯誤');
    if (state.result) throw new Error('本局已結束');
    var p = Number(event.player);
    if (event.type === 'drawEnd'){
      if (state.phase !== 'draw' && state.phase !== 'discard') throw new Error('現時不可以宣告流局');
      if (actor !== state.turn) throw new Error('只有輪到摸打者可宣告流局');
      return;
    }
    if (event.type === 'win'){
      var mode = event.from == null ? 'tsumo' : 'ron';
      if (mode === 'tsumo'){
        if (state.phase !== 'discard' || state.turn !== actor) throw new Error('只可在自己摸牌後自摸和牌');
      } else {
        if (state.phase !== 'draw' || !state.lastDiscard) throw new Error('現時沒有可榮和的捨牌');
        if (state.lastDiscard.player === actor) throw new Error('不能榮和自己的捨牌');
        if (Number(event.from) !== state.lastDiscard.player) throw new Error('出銃者與最後一張捨牌不符');
      }
      var raw = { type: 'win', winner: actor, mode: 'tsumo', han: event.han, fu: event.fu, yakuman: event.yakuman, yaku: event.yaku, riichiPlayers: state.riichiPlayers.slice() };
      if (mode === 'ron'){ raw.mode = 'ron'; raw.discarder = Number(event.from); }
      var s;
      try { s = T.normalizeSettlement(raw, { events: hand.events || [] }); }
      catch(e){ throw new Error(e.message); }
      if (state.riichi[actor]){
        var need = state.doraIndicators.length;
        var ura = Array.isArray(event.uraIndicators) ? event.uraIndicators : [];
        if (ura.length !== need) throw new Error('立直和牌需要記錄 ' + need + ' 張裡寶牌指示牌');
        try { ura.forEach(function(t){ T.tileIndex(t); }); }
        catch(e){ throw new Error('裡寶牌指示牌格式錯誤：' + e.message); }
      }
      return;
    }
    if (event.type === 'chombo'){
      if (state.phase !== 'draw' && state.phase !== 'discard') throw new Error('現時不可以記錄錯和');
      if (actor !== state.turn) throw new Error('只有輪到摸打者可記錄錯和');
      if (event.offender == null) throw new Error('請選擇犯規玩家');
      var offender = Number(event.offender);
      if (!Number.isInteger(offender) || offender < 0 || offender > 3) throw new Error('犯規玩家格式錯誤');
      return;
    }
    if (p !== actor) throw new Error('只能以自己的身分記錄');
    if (event.type === 'draw'){
      if (state.phase !== 'draw') throw new Error('現時不是摸牌階段');
      if (state.turn !== actor) throw new Error('未輪到你摸牌');
      var tile;
      try { tile = canonical(event.tile); } catch(e){ throw new Error('摸牌格式錯誤：' + e.message); }
      if (countOf(state.hands[actor], tile) >= 4) throw new Error('手上已有四張同款牌，不能再摸該牌');
      return;
    }
    if (event.type === 'discard'){
      if (state.phase !== 'discard') throw new Error('現時不是捨牌階段');
      if (state.turn !== actor) throw new Error('未輪到你捨牌');
      var d;
      try { d = canonical(event.tile); } catch(e){ throw new Error('捨牌格式錯誤：' + e.message); }
      if (countOf(state.hands[actor], d) <= 0) throw new Error('你手上沒有 ' + T.tileDisplay(T.tileIndex(d)));
      return;
    }
    if (event.type === 'riichi'){
      if (state.phase !== 'discard' || state.turn !== actor) throw new Error('只可在自己摸牌後宣告立直');
      if (state.riichi[actor]) throw new Error('你已經宣告立直');
      if (state.melds[actor].some(function(m){ return !m.closed; })) throw new Error('門清才可立直');
      if (state.scores[actor] < 1000) throw new Error('點數不足 1,000，不能立直');
      return;
    }
    if (event.type === 'call'){
      if (state.phase !== 'draw' || !state.lastDiscard) throw new Error('現時沒有可鳴的捨牌');
      var ld = state.lastDiscard;
      if (actor === ld.player) throw new Error('不能鳴自己的捨牌');
      if (state.riichi[actor]) throw new Error('立直後不能鳴牌');
      var call = event.call;
      if (call !== 'pon' && call !== 'chi' && call !== 'kan') throw new Error('鳴牌類型錯誤');
      if (call === 'chi' && actor !== nextSeat(ld.player)) throw new Error('只有下家可以上牌');
      var needOwn = call === 'kan' ? 3 : 2;
      var own = [];
      try { own = event.tiles.map(canonical); } catch(e){ throw new Error('鳴牌的用牌格式錯誤'); }
      if (own.length !== needOwn) throw new Error('鳴牌用牌數量不符');
      own.forEach(function(t){ if (countOf(state.hands[actor], t) <= 0) throw new Error('手牌不足，不能鳴這張牌'); });
      if (call === 'pon' || call === 'kan'){
        own.forEach(function(t){ if (!sameTile(t, ld.tile)) throw new Error('碰／槓的牌要與捨牌相同'); });
        if (countOf(state.hands[actor], ld.tile) < needOwn) throw new Error('手牌不足，不能鳴這張牌');
        if (call === 'kan' && state.riichi[actor]) throw new Error('立直後不能明槓');
        if (call === 'pon' && state.riichi[actor]) throw new Error('立直後不能碰牌');
      } else {
        if (!canChi(ld.tile, own[0], own[1])) throw new Error('所選的兩張牌不能與捨牌組成順子');
      }
      if (call === 'kan'){
        if (!event.doraIndicator) throw new Error('槓牌要記錄新的寶牌指示牌');
        try { canonical(event.doraIndicator); } catch(e){ throw new Error('寶牌指示牌格式錯誤'); }
      }
      return;
    }
    if (event.type === 'ankan'){
      if (state.phase !== 'discard' || state.turn !== actor) throw new Error('只可在自己摸牌後暗槓');
      var at;
      try { at = canonical(event.tile); } catch(e){ throw new Error('暗槓牌格式錯誤'); }
      if (countOf(state.hands[actor], at) < 4) throw new Error('手牌不足四張相同牌，不能暗槓');
      if (!event.doraIndicator) throw new Error('槓牌要記錄新的寶牌指示牌');
      try { canonical(event.doraIndicator); } catch(e){ throw new Error('寶牌指示牌格式錯誤'); }
      return;
    }
    if (event.type === 'kakan'){
      if (state.phase !== 'discard' || state.turn !== actor) throw new Error('只可在自己摸牌後加槓');
      var kt;
      try { kt = canonical(event.tile); } catch(e){ throw new Error('加槓牌格式錯誤'); }
      if (countOf(state.hands[actor], kt) <= 0) throw new Error('手上沒有可加槓的牌');
      if (!state.melds[actor].some(function(m){ return m.kind === 'pon' && sameTile(m.tiles[0], kt); })) throw new Error('沒有可加槓的碰牌');
      if (!event.doraIndicator) throw new Error('槓牌要記錄新的寶牌指示牌');
      try { canonical(event.doraIndicator); } catch(e){ throw new Error('寶牌指示牌格式錯誤'); }
      return;
    }
    throw new Error('不支援的事件：' + event.type);
  }

  /* ------------------------------------------------------------ finalise */
  function finalResult(match){
    var c = normalizeConfig(match.config);
    var order = [0, 1, 2, 3].sort(function(a, b){ return (match.scores[b] - match.scores[a]) || (a - b); });
    var rows = [];
    order.forEach(function(seat, pos){
      var rank = pos + 1;
      var pt = Math.round(((match.scores[seat] - c.returnScore) / 1000 + c.uma[rank - 1]) * 10) / 10;
      rows.push({ seat: seat, name: match.names[seat], rank: rank, score: match.scores[seat], pt: pt });
    });
    return rows;
  }
  function finalizeHand(match, hand, state){
    if (hand.result) return;
    var res = state.result;
    if (!res) return;
    hand.result = res;
    hand.endedAt = Date.now();
    match.scores = state.scores.slice();
    match.kyoutaku = state.kyoutaku;
    if (res.type === 'win'){
      if (res.winner === hand.dealer){
        match.honba = hand.honba + 1;
      } else {
        match.honba = 0;
        match.dealer = nextSeat(match.dealer);
        match.round += 1;
      }
    } else if (res.type === 'draw'){
      match.honba = hand.honba + 1;
      if (res.tenpai.indexOf(hand.dealer) < 0){
        match.dealer = nextSeat(match.dealer);
        match.round += 1;
      }
    } else if (res.type === 'chombo'){
      match.honba = hand.honba + 1;
    }
    var ended = match.round > totalRounds(match.config) || (match.config.tobiEnd && match.scores.some(function(s){ return s < 0; }));
    if (ended){
      match.ended = true;
      match.endedAt = Date.now();
      match.final = finalResult(match);
    } else {
      var nh = newHandRecord(match);
      match.hands.push(nh);
      // 新一局需重新輸入配牌及寶牌；在此之前 deriveHand 為 setup
    }
  }

  /* ------------------------------------------------------------- actions */
  function currentHand(match){
    return match.hands.length ? match.hands[match.hands.length - 1] : null;
  }
  function applyAction(match, actor, action){
    if (!match || match.ended) throw new Error('對局已結束');
    if (!action || typeof action !== 'object') throw new Error('動作格式錯誤');
    var seat = Number(actor);
    if (!Number.isInteger(seat) || seat < 0 || seat > 3) throw new Error('請先入座');
    var hand = currentHand(match);
    if (!hand) throw new Error('尚未開始對局');
    if (action.type === 'setHand'){
      if (hand.events.length) throw new Error('對局已開始，不能改配牌');
      var tiles = validCodes(action.tiles, 13);
      if (!tiles) throw new Error('配牌需要正好 13 張有效牌');
      if (tiles.some(function(t){ return countOf(tiles, t) > 4; })) throw new Error('同一款牌不可超過四張');
      hand.initialHands[seat] = sortCodes(tiles);
      return { hand: hand, state: deriveHand(hand, match.config) };
    }
    if (action.type === 'setDora'){
      if (hand.events.length) throw new Error('對局已開始，不能改寶牌指示牌');
      try { hand.initialDora = canonical(action.tile); } catch(e){ throw new Error('寶牌指示牌格式錯誤'); }
      return { hand: hand, state: deriveHand(hand, match.config) };
    }
    if (action.type !== 'event') throw new Error('不支援的動作：' + action.type);
    var event = JSON.parse(JSON.stringify(action.event || {}));
    if (event.type !== 'drawEnd') event.player = seat;
    var state = deriveHand(hand, match.config);
    validateEvent(hand, match.config, state, seat, event);
    // Normalise fields written to the log.
    if (event.type === 'draw') event.tile = canonical(event.tile);
    if (event.type === 'discard'){
      event.tile = canonical(event.tile);
      event.tsumogiri = !!(state.drawnTile && sameTile(state.drawnTile, event.tile));
    }
    if (event.type === 'call'){
      event.from = state.lastDiscard.player;
      event.tiles = event.tiles.map(canonical);
      if (event.doraIndicator) event.doraIndicator = canonical(event.doraIndicator);
    }
    if (event.type === 'ankan' || event.type === 'kakan'){
      event.tile = canonical(event.tile);
      event.doraIndicator = canonical(event.doraIndicator);
      event.player = seat;
    }
    if (event.type === 'win'){
      event.player = seat;
      event.han = event.han == null ? undefined : Number(event.han);
      event.fu = event.fu == null ? undefined : Number(event.fu);
      event.yakuman = event.yakuman == null ? 0 : Number(event.yakuman);
      event.from = event.from == null ? null : Number(event.from);
      if (event.yakuman > 0){ event.han = 13 * event.yakuman; event.fu = 30; }
      if (state.riichi[seat]) event.uraIndicators = (event.uraIndicators || []).map(canonical);
      else delete event.uraIndicators;
      event.tile = event.from == null
        ? (state.drawnTile || null)
        : (state.lastDiscard ? state.lastDiscard.tile : null);
    }
    if (event.type === 'drawEnd'){
      event.tenpai = (event.tenpai || []).map(Number).filter(function(n, i, a){ return Number.isInteger(n) && n >= 0 && n < 4 && a.indexOf(n) === i; }).sort(function(a, b){ return a - b; });
    }
    hand.events.push(event);
    var nextState = deriveHand(hand, match.config);
    match.scores = nextState.scores.slice();
    match.kyoutaku = nextState.kyoutaku;
    if (nextState.result && !hand.result) finalizeHand(match, hand, nextState);
    return { hand: hand, state: nextState, event: event };
  }

  var api = {
    WINDS: WINDS, normalizeConfig: normalizeConfig, totalRounds: totalRounds, roundLabel: roundLabel,
    nextSeat: nextSeat, canonical: canonical, sameTile: sameTile, sortCodes: sortCodes, countOf: countOf,
    setupComplete: setupComplete, createMatch: createMatch, newHandRecord: newHandRecord,
    deriveHand: deriveHand, computeWinResult: computeWinResult, computeDrawResult: computeDrawResult,
    validateEvent: validateEvent, applyAction: applyAction, currentHand: currentHand, finalizeHand: finalizeHand,
    finalResult: finalResult
  };
  root.TableEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.TableEngine;
