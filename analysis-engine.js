/* 牌譜復盤室 —— 連線對局嘅賽後 AI 檢討（本機規則引擎；無 DOM、無網絡）。
 *
 * 分析只使用當時玩家可見嘅資料：自己手牌、牌河、副露、寶牌指示牌、
 * 立直狀況；唔會用其餘三家暗牌或未來事件去計有效牌／危險度。
 */
(function(root){
  'use strict';
  var T = root.TableEngine || (typeof require !== 'undefined' ? require('./table-engine.js') : null);
  var E = root.ReviewEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  var CALL_LABEL = { pon: '碰', chi: '上（吃）', kan: '明槓' };

  function visibleCounts(state){
    var out = new Array(34).fill(0);
    for (var p = 0; p < 4; p++){
      (state.rivers[p] || []).forEach(function(r){ out[E.tileIndex(r.tile)]++; });
      (state.melds[p] || []).forEach(function(m){ (m.tiles || []).forEach(function(t){ out[E.tileIndex(t)]++; }); });
    }
    (state.doraIndicators || []).forEach(function(t){ out[E.tileIndex(t)]++; });
    return out;
  }
  function riverIndices(state){
    return state.rivers.map(function(r){ return r.map(function(x){ return E.tileIndex(x.tile); }); });
  }
  function seenWithHand(counts, visible){
    return counts.map(function(v, i){ return v + (visible[i] || 0); });
  }
  function countDoraInTiles(tiles, doraSet){
    var n = 0;
    tiles.forEach(function(t){ if (doraSet.has(t)) n++; });
    return n;
  }
  function nextDiscardAfter(events, fromIndex, player){
    for (var j = fromIndex + 1; j < events.length; j++){
      var e = events[j];
      if (e.type === 'win' || e.type === 'drawEnd' || e.type === 'chombo') return -1;
      if (e.type === 'discard' && Number(e.player) === Number(player)) return j;
    }
    return -1;
  }

  /* 由莊家嘅一打開始計一個「莊家循環」；每個循環只會喺四家都至少捨過一次牌
   * 之後，先算係一個完整嘅「第 N 巡」。有鳴牌而有人被跳過，就唔會當完整一巡。 */
  function tourMap(hand){
    var events = hand.events || [], dealer = Number(hand.dealer);
    var map = new Array(events.length), tour = 0, active = false, seats = {};
    for (var i = 0; i < events.length; i++){
      var ev = events[i];
      if (ev.type === 'discard'){
        var p = Number(ev.player);
        if (!active || p === dealer){ tour++; active = true; seats = {}; }
        seats[p] = true;
      }
      map[i] = tour;
    }
    return map;
  }

  /* Returns [{label, upto}] for the replay's turn selector. Only complete tours get
   * a 第 N 巡 step; the initial hand and the ending/latest state are always present. */
  function buildReviewSteps(hand){
    var events = hand.events || [], dealer = Number(hand.dealer);
    var steps = [{ label: '配牌', upto: 0, kind: 'deal' }];
    var tour = 0, active = false, seats = {}, complete = false, completeCount = 0;
    events.forEach(function(ev, i){
      if (ev.type !== 'discard') return;
      var p = Number(ev.player);
      if (!active || p === dealer){ tour++; active = true; seats = {}; complete = false; }
      seats[p] = true;
      if (!complete && Object.keys(seats).length === 4){
        completeCount++;
        steps.push({ label: '第 ' + completeCount + ' 巡', upto: i + 1, kind: 'tour', cycle: tour });
        complete = true;
      }
    });
    if (events.length && steps[steps.length - 1].upto !== events.length){
      var label = hand.result
        ? (hand.result.type === 'win' ? '和了' : (hand.result.type === 'chombo' ? '錯和' : '流局'))
        : '最新';
      steps.push({ label: label, upto: events.length, kind: 'final' });
    }
    return steps;
  }

  function analyzeDiscard(hand, config, events, i, hi, label, names, tours){
    var ev = events[i], p = Number(ev.player);
    var st = T.deriveHand(hand, config, i);
    if (!st.setupComplete) return null;
    var base = {
      type: 'discard', handIndex: hi, handLabel: label, eventIndex: i, player: p,
      playerName: names[p], cycle: tours[i] || 0, actualTile: E.tileIndex(ev.tile),
      tsumogiri: !!ev.tsumogiri, priority: 0
    };
    if (st.riichi[p]){
      return Object.assign(base, {
        forced: true, tone: 'neutral', verdict: '立直摸切', verdictText: '立直後固定摸切',
        facts: '已立直 · 只可以打摸到嘅牌',
        why: ['已立直，依例只可以摸切；呢次捨牌唔計入決策評分。'],
        actual: null, best: null, safest: null, candidates: []
      });
    }
    var counts = E.countsFromTiles(st.hands[p]);
    var open = st.melds[p].length;
    var visible = visibleCounts(st);
    var rivers = riverIndices(st);
    var doraSet = E.doraFromIndicators(st.doraIndicators);
    var a = E.analyzeDiscard(p, counts, open, visible, rivers, st.riichi, doraSet, base.actualTile);
    var toneMap = { '最佳': 'good', '可接受': 'ok', '可改善': 'warn' };
    var tone = toneMap[a.verdict] || 'neutral';
    var actual = a.actualCandidate, best = a.best;
    var why = a.why.slice();
    if (actual && actual.dora > 0) why.push('實際捨牌後自己手上仍有 ' + actual.dora + ' 張寶牌。');
    var priority = 0;
    if (a.verdict === '可改善'){
      priority = Math.max(1, (actual.shanten - best.shanten) * 100 + Math.max(0, best.ukeire - actual.ukeire));
    }
    return Object.assign(base, {
      tone: tone, verdict: a.verdict, verdictText: a.verdictText,
      facts: actual.shanten + ' 向聽 · 有效牌 ' + actual.ukeire + ' 張 · 危險度 ' + actual.dangerLabel,
      handBefore: a.handBefore, openMelds: open,
      actual: actual, best: best, safest: a.safest, candidates: a.candidates.slice(0, 6),
      shantenBefore: a.shantenBefore, why: why, priority: priority
    });
  }

  function analyzeCall(hand, config, events, i, hi, label, names, tours){
    var ev = events[i], p = Number(ev.player);
    var st = T.deriveHand(hand, config, i);
    if (!st.setupComplete) return null;
    var beforeCounts = E.countsFromTiles(st.hands[p]);
    var beforeOpen = st.melds[p].length;
    var beforeVisible = visibleCounts(st);
    var beforeUke = E.ukeireFor(beforeCounts, beforeOpen, seenWithHand(beforeCounts, beforeVisible));
    var beforeSh = E.shanten(beforeCounts, beforeOpen);
    var nextIdx = nextDiscardAfter(events, i, p);
    var evalState = T.deriveHand(hand, config, nextIdx >= 0 ? nextIdx : i + 1);
    var afterCounts = E.countsFromTiles(evalState.hands[p]);
    var afterOpen = evalState.melds[p].length;
    var afterVisible = visibleCounts(evalState);
    var afterSh, afterUke, bestAfter = null, actualAfter = null;
    if (nextIdx >= 0){
      var a = E.analyzeDiscard(p, afterCounts, afterOpen, afterVisible, riverIndices(evalState), evalState.riichi,
        E.doraFromIndicators(evalState.doraIndicators), events[nextIdx].tile);
      bestAfter = a.best; actualAfter = a.actualCandidate;
      afterSh = a.best.shanten; afterUke = a.best.ukeire;
    } else {
      afterSh = E.shanten(afterCounts, afterOpen);
      afterUke = E.ukeireFor(afterCounts, afterOpen, seenWithHand(afterCounts, afterVisible)).total;
    }
    var callLabel = CALL_LABEL[ev.call] || ev.call || '鳴牌';
    var ld = st.lastDiscard || { player: ev.from, tile: null };
    var verdict, tone, priority = 0;
    if (afterSh < beforeSh || (afterSh === beforeSh && afterUke > beforeUke.total)){
      verdict = '有助效率'; tone = 'good';
    } else if (afterSh > beforeSh){
      verdict = '可能令向聽倒退'; tone = 'warn'; priority = 80 + (afterSh - beforeSh) * 20;
    } else if (afterUke < beforeUke.total){
      verdict = '需權衡'; tone = 'neutral'; priority = 30 + Math.max(0, beforeUke.total - afterUke);
    } else {
      verdict = '影響中性'; tone = 'neutral';
    }
    var why = [];
    why.push('鳴牌前：' + beforeSh + ' 向聽、有效牌 ' + beforeUke.total + ' 張（' + beforeUke.types + ' 種）。');
    if (bestAfter){
      why.push('鳴牌後最佳捨牌：打 ' + E.tileDisplay(bestAfter.tile) + '，' + afterSh + ' 向聽、有效牌 ' + afterUke + ' 張（' + bestAfter.ukeireTypes + ' 種）。');
      if (actualAfter && actualAfter.tile !== bestAfter.tile){
        why.push('實戰之後打 ' + E.tileDisplay(actualAfter.tile) + '：' + actualAfter.shanten + ' 向聽、有效牌 ' + actualAfter.ukeire + ' 張；可同最佳捨牌比較。');
      }
    } else {
      why.push('鳴牌後：' + afterSh + ' 向聽、有效牌 ' + afterUke + ' 張。');
    }
    why.push('副露後不再門清、唔可以立直，亦要確保有役；呢個評估只比較向聽同有效牌，未計役種及打點。');
    if (ev.call === 'kan') why.push('明槓後要補摸，並多翻一張寶牌指示牌。');
    if (st.riichi.filter(Boolean).length) why.push('場上已有 ' + st.riichi.filter(Boolean).length + ' 家立直；鳴牌後手牌更短，之後嘅防守選擇會更少。');
    return {
      type: 'call', handIndex: hi, handLabel: label, eventIndex: i, player: p, playerName: names[p],
      cycle: tours[i] || 0, call: ev.call, callLabel: callLabel,
      calledTile: st.lastDiscard ? E.tileIndex(st.lastDiscard.tile) : null,
      ownTiles: (ev.tiles || []).map(E.tileIndex), from: ld.player, fromName: names[ld.player] || '',
      beforeShanten: beforeSh, afterShanten: afterSh,
      beforeUkeire: beforeUke.total, afterUkeire: afterUke,
      beforeUkeireTypes: beforeUke.types, afterUkeireTypes: bestAfter ? bestAfter.ukeireTypes : null,
      bestAfter: bestAfter, actualAfter: actualAfter,
      riichiOpponents: st.riichi.filter(Boolean).length,
      tone: tone, verdict: verdict,
      verdictText: '向聽 ' + beforeSh + ' → ' + afterSh + '；有效牌 ' + beforeUke.total + ' → ' + afterUke + ' 張',
      facts: '向聽 ' + beforeSh + ' → ' + afterSh + ' · 有效牌 ' + beforeUke.total + ' → ' + afterUke + ' 張',
      why: why, priority: priority
    };
  }

  function analyzeRiichi(hand, config, events, i, hi, label, names, tours){
    var ev = events[i], p = Number(ev.player);
    var st = T.deriveHand(hand, config, i);
    if (!st.setupComplete) return null;
    var nextIdx = nextDiscardAfter(events, i, p);
    var shAfter = null, waits = null, doraCount = null, afterDiscard = null;
    if (nextIdx >= 0){
      afterDiscard = E.tileIndex(events[nextIdx].tile);
      var stAfter = T.deriveHand(hand, config, nextIdx + 1);
      var counts = E.countsFromTiles(stAfter.hands[p]);
      var open = stAfter.melds[p].length;
      shAfter = E.shanten(counts, open);
      var visible = visibleCounts(stAfter);
      var uk = E.ukeireFor(counts, open, seenWithHand(counts, visible));
      if (shAfter === 0) waits = uk;
      else waits = { total: 0, types: 0, tiles: [], baseShanten: shAfter };
      doraCount = countDoraInTiles(E.tilesFromCounts(counts), E.doraFromIndicators(stAfter.doraIndicators));
    }
    var riichiOpponents = st.riichi.filter(Boolean).length;
    var verdict, tone, priority = 0;
    if (shAfter == null){
      verdict = '未能判定'; tone = 'neutral';
    } else if (shAfter > 0){
      verdict = '未聽牌立直'; tone = 'warn'; priority = 300 + shAfter * 20;
    } else if (waits.total === 0){
      verdict = '無剩餘待牌'; tone = 'warn'; priority = 200;
    } else if (waits.total <= 2){
      verdict = '待牌偏少'; tone = 'neutral'; priority = 40 + (2 - waits.total) * 10;
    } else if (waits.total >= 5){
      verdict = '立直合理'; tone = 'good';
    } else {
      verdict = '可接受'; tone = 'good';
    }
    var why = [];
    if (shAfter == null){
      why.push('牌譜喺立直宣言後冇搵到對應嘅捨牌，未能完成立直評估。');
    } else {
      why.push('立直後打 ' + E.tileDisplay(afterDiscard) + '，手牌為 ' + shAfter + ' 向聽。');
      if (waits && waits.total){
        why.push('待牌 ' + waits.types + ' 種 ' + waits.total + ' 張（已扣除場上可見牌）。');
      } else if (shAfter === 0){
        why.push('待牌已被場上可見牌耗盡，冇剩餘有效和牌張。');
      }
      if (shAfter > 0) why.push('立直時未聽牌，違反一般立直需要聽牌嘅規則；請檢查呢次紀錄。');
      if (doraCount != null) why.push('立直後手牌有 ' + doraCount + ' 張寶牌；立直提供 1 番同裡寶牌機會，但要先付 1,000 點，之後只可摸切。');
      if (riichiOpponents) why.push('立直時場上已有 ' + riichiOpponents + ' 家立直，屬於對攻；待牌少或點數落後時要再衡量。');
      if (shAfter === 0 && waits.total && waits.total <= 2) why.push('待牌只剩 ' + waits.total + ' 張，立直風險偏高；可以考慮默聽或改變方向。');
    }
    return {
      type: 'riichi', handIndex: hi, handLabel: label, eventIndex: i, player: p, playerName: names[p],
      cycle: tours[i] || 0, afterDiscard: afterDiscard,
      afterShanten: shAfter, waits: waits ? waits.tiles.slice() : [], waitTypes: waits ? waits.types : 0,
      waitTotal: waits ? waits.total : 0, doraCount: doraCount, riichiOpponents: riichiOpponents,
      tone: tone, verdict: verdict,
      verdictText: shAfter == null ? '' : (shAfter + ' 向聽；待牌 ' + (waits ? waits.total : 0) + ' 張'),
      facts: shAfter == null ? '未能判定' : (shAfter + ' 向聽 · 待牌 ' + waits.types + ' 種 ' + waits.total + ' 張'),
      why: why, priority: priority
    };
  }

  function blankSummary(){
    return {
      total: 0,
      discard: { total: 0, best: 0, ok: 0, improve: 0, forced: 0 },
      call: { total: 0, good: 0, neutral: 0, warn: 0 },
      riichi: { total: 0, good: 0, neutral: 0, warn: 0 }
    };
  }
  function addToSummary(s, ds){
    ds.forEach(function(d){
      if (d.type === 'discard'){
        if (d.forced){ s.discard.forced++; return; }
        s.total++; s.discard.total++;
        if (d.verdict === '最佳') s.discard.best++;
        else if (d.verdict === '可接受') s.discard.ok++;
        else s.discard.improve++;
      } else if (d.type === 'call'){
        s.total++; s.call.total++;
        if (d.tone === 'good') s.call.good++;
        else if (d.tone === 'warn') s.call.warn++;
        else s.call.neutral++;
      } else if (d.type === 'riichi'){
        s.total++; s.riichi.total++;
        if (d.tone === 'good') s.riichi.good++;
        else if (d.tone === 'warn') s.riichi.warn++;
        else s.riichi.neutral++;
      }
    });
  }

  function analyzeMatch(match){
    var handsOut = [], totals = blankSummary();
    if (!match || !Array.isArray(match.hands)) return { hands: [], totals: totals };
    match.hands.forEach(function(hand, hi){
      var ds = [];
      if (T.setupComplete(hand) && hand.events && hand.events.length){
        var events = hand.events, tours = tourMap(hand);
        var names = match.names || [];
        events.forEach(function(ev, i){
          var d = null;
          if (ev.type === 'discard') d = analyzeDiscard(hand, match.config, events, i, hi, hand.label, names, tours);
          else if (ev.type === 'call') d = analyzeCall(hand, match.config, events, i, hi, hand.label, names, tours);
          else if (ev.type === 'riichi') d = analyzeRiichi(hand, match.config, events, i, hi, hand.label, names, tours);
          if (d) ds.push(d);
        });
      }
      var handSummary = blankSummary();
      addToSummary(handSummary, ds);
      addToSummary(totals, ds);
      handsOut.push({ handIndex: hi, label: hand.label, decisions: ds, summary: handSummary });
    });
    return { hands: handsOut, totals: totals };
  }

  var api = {
    visibleCounts: visibleCounts, riverIndices: riverIndices, tourMap: tourMap,
    buildReviewSteps: buildReviewSteps, analyzeMatch: analyzeMatch,
    analyzeDiscard: analyzeDiscard, analyzeCall: analyzeCall, analyzeRiichi: analyzeRiichi
  };
  root.AnalysisEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.AnalysisEngine;
