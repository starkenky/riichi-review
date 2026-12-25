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
  /* 本地牌理模型嘅「打出每張牌機率」：按向聽、有效牌、寶牌同立直危險度
   * 計分再 softmax 歸一化。呢個係可解釋嘅規則模型估算，唔係大數據訓練；
   * 所有候選牌嘅百分比相加為 100%。 */
  function discardProbabilities(candidates, riichiOpponents){
    if (!candidates || !candidates.length) return [];
    var TEMP = 3.2;
    var scored = candidates.map(function(c){
      var score = -12 * c.shanten + Math.log1p(c.ukeire) * 5.5 + Math.min(c.dora || 0, 6) * 0.35;
      if (riichiOpponents) score -= (c.danger || 0) * 0.9;
      return { c: c, score: score };
    });
    var max = Math.max.apply(null, scored.map(function(s){ return s.score; }));
    var total = 0;
    scored.forEach(function(s){ s.weight = Math.exp((s.score - max) / TEMP); total += s.weight; });
    var list = scored.map(function(s){
      return Object.assign({}, s.c, { probability: total ? s.weight / total * 100 : 0 });
    });
    var sum = 0;
    list.forEach(function(c){ c.probability = Math.round(c.probability * 10) / 10; sum += c.probability; });
    if (list.length){
      var top = list.slice().sort(function(a, b){ return b.probability - a.probability; })[0];
      top.probability = Math.round((top.probability + (100 - sum)) * 10) / 10;
    }
    list.sort(function(a, b){ return (b.probability - a.probability) || (a.tile - b.tile); });
    return list;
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
    var probs = discardProbabilities(a.candidates, st.riichi.filter(Boolean).length);
    var actualProb = 0;
    probs.forEach(function(c){ if (actual && c.tile === actual.tile) actualProb = c.probability; });
    var why = a.why.slice();
    if (actual && actual.dora > 0) why.push('實際捨牌後自己手上仍有 ' + actual.dora + ' 張寶牌。');
    var priority = 0;
    if (a.verdict === '可改善'){
      priority = Math.max(1, (actual.shanten - best.shanten) * 100 + Math.max(0, best.ukeire - actual.ukeire));
    }
    return Object.assign(base, {
      tone: tone, verdict: a.verdict, verdictText: a.verdictText,
      facts: actual.shanten + ' 向聽 · 有效牌 ' + actual.ukeire + ' 張 · 危險度 ' + actual.dangerLabel + ' · 模型機率 ' + actualProb.toFixed(1) + '%',
      handBefore: a.handBefore, openMelds: open,
      actual: actual, best: best, safest: a.safest, candidates: a.candidates.slice(0, 6),
      probabilities: probs, actualProbability: actualProb,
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

  function chiOptionTiles(handCounts, called){
    var out = [];
    if (called >= 27) return out;
    var n = called % 9, suit = Math.floor(called / 9);
    for (var s = Math.max(0, n - 2); s <= Math.min(n, 6); s++){
      var three = [suit * 9 + s, suit * 9 + s + 1, suit * 9 + s + 2];
      var need = three.filter(function(t){ return t !== called; });
      if (handCounts[need[0]] > 0 && handCounts[need[1]] > 0) out.push(need);
    }
    return out;
  }
  function evaluatePotentialCall(beforeCounts, beforeOpen, visible, p, option){
    var afterCounts = beforeCounts.slice();
    option.ownTiles.forEach(function(t){ afterCounts[t]--; });
    var afterOpen = beforeOpen + 1;
    var afterSh, afterUk, afterTypes, bestDiscard = null;
    if (option.call === 'kan'){
      afterSh = E.shanten(afterCounts, afterOpen);
      var u = E.ukeireFor(afterCounts, afterOpen, seenWithHand(afterCounts, visible));
      afterUk = u.total; afterTypes = u.types;
    } else {
      var bestSh = 99, bestUk = -1, bestTypes = 0, bestTile = -1;
      for (var t = 0; t < 34; t++){
        if (!afterCounts[t]) continue;
        var c = afterCounts.slice(); c[t]--;
        var sh = E.shanten(c, afterOpen);
        var uk = E.ukeireFor(c, afterOpen, seenWithHand(c, visible));
        if (sh < bestSh || (sh === bestSh && (uk.total > bestUk || (uk.total === bestUk && (bestTile < 0 || t < bestTile))))){ 
          bestSh = sh; bestUk = uk.total; bestTypes = uk.types; bestTile = t;
        }
      }
      afterSh = bestSh; afterUk = bestUk; afterTypes = bestTypes; bestDiscard = bestTile >= 0 ? bestTile : null;
    }
    return {
      call: option.call, label: option.label, ownTiles: option.ownTiles,
      afterShanten: afterSh, afterUkeire: afterUk, afterUkeireTypes: afterTypes, bestDiscard: bestDiscard
    };
  }

  /* 對每一張別家捨牌，看看其他玩家當時「有得碰／上／明槓但冇鳴」嘅決定。
   * 只會喺實際事件中冇用呢張牌鳴牌嘅玩家度產生；如果佢真係鳴咗，就會由
   * analyzeCall 分析該次鳴牌。呢度唔包榮和見逃。 */
  function analyzePassOpportunities(hand, config, events, i, hi, label, names, tours){
    var ev = events[i];
    if (!ev || ev.type !== 'discard') return [];
    var discarder = Number(ev.player), called = E.tileIndex(ev.tile);
    var st = T.deriveHand(hand, config, i + 1);
    if (!st.setupComplete || st.phase !== 'draw' || !st.lastDiscard) return [];
    var actualCaller = -1;
    for (var k = i + 1; k < events.length; k++){
      var e = events[k];
      if (e.type === 'call'){ actualCaller = Number(e.player); break; }
      if (e.type === 'draw' || e.type === 'win' || e.type === 'drawEnd' || e.type === 'chombo' || e.type === 'riichi') break;
    }
    var out = [];
    for (var p = 0; p < 4; p++){
      if (p === discarder || st.riichi[p] || p === actualCaller) continue;
      var counts = E.countsFromTiles(st.hands[p]);
      var options = [];
      if (counts[called] >= 2) options.push({ call: 'pon', label: '碰', ownTiles: [called, called] });
      if (counts[called] >= 3) options.push({ call: 'kan', label: '明槓', ownTiles: [called, called, called] });
      if (p === st.turn){
        chiOptionTiles(counts, called).forEach(function(pair){
          options.push({ call: 'chi', label: '上（吃）', ownTiles: pair });
        });
      }
      if (!options.length) continue;
      var open = st.melds[p].length;
      var visible = visibleCounts(st);
      var beforeUke = E.ukeireFor(counts, open, seenWithHand(counts, visible));
      var beforeSh = E.shanten(counts, open);
      var evaluated = options.map(function(o){ return evaluatePotentialCall(counts, open, visible, p, o); });
      evaluated.sort(function(a, b){
        return (a.afterShanten - b.afterShanten) || (b.afterUkeire - a.afterUkeire) || (a.label < b.label ? -1 : 1);
      });
      var best = evaluated[0];
      var improves = best.afterShanten < beforeSh || (best.afterShanten === beforeSh && best.afterUkeire > beforeUke.total);
      var labels = options.map(function(o){ return o.label; }).filter(function(x, idx, a){ return a.indexOf(x) === idx; }).join('／');
      var verdict, tone, priority = 0;
      if (improves){
        verdict = '可考慮鳴牌'; tone = 'warn';
        priority = 40 + (beforeSh - best.afterShanten) * 100 + Math.max(0, best.afterUkeire - beforeUke.total);
      } else {
        verdict = '唔鳴合理'; tone = 'good';
      }
      var why = [];
      why.push(names[discarder] + ' 打出 ' + E.tileDisplay(called) + '：你手牌可以 ' + labels + '。');
      why.push('實戰你冇鳴。');
      why.push('唔鳴：' + beforeSh + ' 向聽、有效牌 ' + beforeUke.total + ' 張（' + beforeUke.types + ' 種）。');
      if (best.call === 'kan'){
        why.push('若明槓：' + best.afterShanten + ' 向聽、有效牌 ' + best.afterUkeire + ' 張（' + best.afterUkeireTypes + ' 種）；明槓後會補摸，實際新牌未知。');
      } else {
        why.push('若' + best.label + '：最佳捨牌' + (best.bestDiscard != null ? '打 ' + E.tileDisplay(best.bestDiscard) : '') + '，' + best.afterShanten + ' 向聽、有效牌 ' + best.afterUkeire + ' 張（' + best.afterUkeireTypes + ' 種）。');
      }
      if (improves) why.push('鳴牌後向聽／有效牌有改善，可以考慮；但要先確保鳴牌後有役，亦會失去門清同立直資格。');
      else why.push('鳴牌後向聽／有效牌冇改善（甚至較差），所以唔鳴合理；只比較向聽及有效牌，未計役種、打點及場況。');
      if (st.riichi.filter(Boolean).length) why.push('場上已有 ' + st.riichi.filter(Boolean).length + ' 家立直，鳴牌前要考慮防守風險。');
      out.push({
        type: 'pass', handIndex: hi, handLabel: label, eventIndex: i, player: p, playerName: names[p],
        cycle: tours[i] || 0, calledTile: called, from: discarder, fromName: names[discarder] || '',
        availableLabels: labels, options: evaluated,
        bestOption: best, beforeShanten: beforeSh, beforeUkeire: beforeUke.total,
        afterShanten: best.afterShanten, afterUkeire: best.afterUkeire,
        beforeUkeireTypes: beforeUke.types, afterUkeireTypes: best.afterUkeireTypes,
        riichiOpponents: st.riichi.filter(Boolean).length,
        tone: tone, verdict: verdict,
        verdictText: '唔鳴 ' + beforeSh + ' 向聽/' + beforeUke.total + ' 張；若鳴 ' + best.afterShanten + ' 向聽/' + best.afterUkeire + ' 張',
        facts: '可' + labels + ' · 唔鳴 ' + beforeSh + ' 向聽/' + beforeUke.total + ' 張 → 若鳴 ' + best.afterShanten + ' 向聽/' + best.afterUkeire + ' 張',
        why: why, priority: priority
      });
    }
    return out;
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
      pass: { total: 0, good: 0, neutral: 0, warn: 0 },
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
      } else if (d.type === 'pass'){
        s.total++; s.pass.total++;
        if (d.tone === 'good') s.pass.good++;
        else if (d.tone === 'warn') s.pass.warn++;
        else s.pass.neutral++;
      } else if (d.type === 'riichi'){
        s.total++; s.riichi.total++;
        if (d.tone === 'good') s.riichi.good++;
        else if (d.tone === 'warn') s.riichi.warn++;
        else s.riichi.neutral++;
      }
    });
  }
  function summarize(decisions){
    var s = blankSummary();
    addToSummary(s, decisions || []);
    return s;
  }

  function analyzeMatch(match){
    var handsOut = [], totals = blankSummary();
    if (!match || !Array.isArray(match.hands)) return { hands: [], totals: totals, players: [] };
    match.hands.forEach(function(hand, hi){
      var ds = [];
      if (T.setupComplete(hand) && hand.events && hand.events.length){
        var events = hand.events, tours = tourMap(hand);
        var names = match.names || [];
        events.forEach(function(ev, i){
          var d = null;
          if (ev.type === 'discard'){
            d = analyzeDiscard(hand, match.config, events, i, hi, hand.label, names, tours);
            if (d) ds.push(d);
            analyzePassOpportunities(hand, match.config, events, i, hi, hand.label, names, tours).forEach(function(pd){ ds.push(pd); });
          }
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
    var allDecisions = handsOut.reduce(function(a, h){ return a.concat(h.decisions); }, []);
    var playersOut = [];
    for (var s = 0; s < 4; s++){
      var pds = allDecisions.filter(function(d){ return d.player === s; });
      playersOut.push({ seat: s, name: (match.names || [])[s] || ('玩家' + (s + 1)), summary: summarize(pds) });
    }
    return { hands: handsOut, totals: totals, players: playersOut };
  }

  var api = {
    visibleCounts: visibleCounts, riverIndices: riverIndices, tourMap: tourMap,
    buildReviewSteps: buildReviewSteps, analyzeMatch: analyzeMatch,
    summarize: summarize, discardProbabilities: discardProbabilities,
    analyzeDiscard: analyzeDiscard, analyzeCall: analyzeCall, analyzePassOpportunities: analyzePassOpportunities,
    analyzeRiichi: analyzeRiichi
  };
  root.AnalysisEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.AnalysisEngine;
