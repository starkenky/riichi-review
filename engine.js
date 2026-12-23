/* Riichi Review Room — local post-game review engine.
 * Pure JS; no network, no external libraries.
 * It deliberately evaluates decisions using only the acting player's hand and
 * public table information at that moment (not the other three concealed hands).
 */
(function(root){
  'use strict';

  var TILE_TEXT = ['1m','2m','3m','4m','5m','6m','7m','8m','9m',
    '1p','2p','3p','4p','5p','6p','7p','8p','9p',
    '1s','2s','3s','4s','5s','6s','7s','8s','9s',
    'E','S','W','N','P','F','C'];
  var HONOR_TEXT = {'E':'東','S':'南','W':'西','N':'北','P':'白','F':'發','C':'中'};
  var HONOR_ALIASES = {'東':'E','南':'S','西':'W','北':'N','白':'P','發':'F','中':'C','東風':'E','南風':'S','西風':'W','北風':'N'};
  var SEATS = ['東','南','西','北'];
  var DORA_NEXT = (function(){
    var arr = [];
    for (var i=0;i<34;i++){
      if (i < 27){ arr[i] = (Math.floor(i/9)*9) + ((i%9 + 1)%9); }
      else if (i < 31){ arr[i] = 27 + ((i-27+1)%4); }
      else if (i < 34){ arr[i] = 31 + ((i-31+1)%3); }
    }
    return arr;
  })();

  function tileIndex(tok){
    if (typeof tok === 'number' && tok >= 0 && tok < 34) return tok;
    var s = String(tok == null ? '' : tok).trim();
    if (HONOR_ALIASES[s]) s = HONOR_ALIASES[s];
    if (/^[0-9][mpsMPS]$/.test(s)){
      var suit = s[1].toLowerCase();
      var n = parseInt(s[0], 10);
      if (n === 0) n = 5; // red five normalises to 5
      if (n >= 1 && n <= 9) return (suit === 'm' ? 0 : suit === 'p' ? 9 : 18) + n - 1;
    }
    if (/^[1-7]z$/.test(s)) return 27 + parseInt(s[0], 10) - 1;
    var hi = TILE_TEXT.indexOf(s.toUpperCase());
    if (hi >= 0) return hi;
    if (s === 'e' || s === 's' || s === 'w' || s === 'n' || s === 'p' || s === 'f' || s === 'c') return TILE_TEXT.indexOf(s.toUpperCase());
    throw new Error('未知牌：' + tok + '（可用 1m–9m、1p–9p、1s–9s、E/S/W/N/P/F/C）');
  }

  function parseTiles(value){
    if (Array.isArray(value)){
      return value.map(tileIndex);
    }
    var s = String(value == null ? '' : value).trim();
    var out = [];
    if (!s) return out;
    // allow "123m456p789s12345z" compact notation; 1-7z = E,S,W,N,P,F,C
    var compact = s.replace(/\s+/g,'').toLowerCase();
    if (/^[0-9].*[mpsz]/.test(compact) && !/[a-z]/.test(compact.replace(/[mpsz]/g,''))){
      var re = /(\d+)([mpsz])/g, m;
      var covered = 0;
      while ((m = re.exec(compact))){
        covered += m[0].length;
        var digits = m[1], suit = m[2];
        for (var j=0;j<digits.length;j++){
          var digit = digits[j];
          if (suit === 'z'){
            var zi = parseInt(digit,10); if (zi < 1 || zi > 7) throw new Error('無效字牌：' + digit + 'z');
            out.push(27 + zi -1);
          } else {
            out.push(tileIndex(digit + suit));
          }
        }
      }
      if (covered !== compact.length) throw new Error('無法解析手牌：' + value);
      return out;
    }
    s.split(/[\s,]+/).filter(Boolean).forEach(function(tok){ out.push(tileIndex(tok)); });
    return out;
  }

  function tileText(i){ return TILE_TEXT[i]; }
  function tileDisplay(i){
    if (i < 27){
      var n = (i % 9) + 1, suit = Math.floor(i / 9);
      return n + ['萬','筒','索'][suit];
    }
    return {E:'東',S:'南',W:'西',N:'北',P:'白',F:'發',C:'中'}[TILE_TEXT[i]];
  }
  function displayTiles(list){ return list.map(tileDisplay).join(' '); }

  function countsFromTiles(list){
    var c = new Array(34).fill(0);
    list.forEach(function(t){ c[tileIndex(t)]++; });
    return c;
  }
  function tilesFromCounts(c){
    var out=[];
    for (var i=0;i<34;i++) for (var j=0;j<c[i];j++) out.push(i);
    return out;
  }
  function sortTiles(list){ return list.slice().sort(function(a,b){ return tileIndex(a)-tileIndex(b); }); }

  function standardShanten(counts, openMelds){
    var c = counts.slice();
    var bestScore = -1;
    var open = Math.max(0, Math.min(4, openMelds || 0));

    function dfs(i, m, t, pair){
      while (i < 34 && c[i] === 0) i++;
      if (i >= 34){
        var score = 2 * Math.min(m,4) + Math.min(t, Math.max(0, 4 - Math.min(m,4))) + (pair ? 1 : 0);
        if (score > bestScore) bestScore = score;
        return;
      }
      // A quick upper bound: remaining tiles can complete at most this many groups.
      // (Not required for correctness; keeps the tree small.)
      // Try triplet.
      if (c[i] >= 3 && m < 4){
        c[i] -= 3; dfs(i, m+1, t, pair); c[i] += 3;
      }
      // Try sequence.
      if (i < 27 && i % 9 <= 6 && c[i+1] > 0 && c[i+2] > 0 && m < 4){
        c[i]--; c[i+1]--; c[i+2]--; dfs(i, m+1, t, pair); c[i]++; c[i+1]++; c[i+2]++;
      }
      // Pair: either the head or a taatsu.
      if (c[i] >= 2){
        if (!pair){
          c[i] -= 2; dfs(i, m, t, true); c[i] += 2;
        }
        if (m + t < 4){
          c[i] -= 2; dfs(i, m, t+1, pair); c[i] += 2;
        }
      }
      // Ryanmen / penchan style taatsu.
      if (m + t < 4 && i < 27 && i % 9 <= 7 && c[i+1] > 0){
        c[i]--; c[i+1]--; dfs(i, m, t+1, pair); c[i]++; c[i+1]++;
      }
      // Kanchan taatsu.
      if (m + t < 4 && i < 27 && i % 9 <= 6 && c[i+2] > 0){
        c[i]--; c[i+2]--; dfs(i, m, t+1, pair); c[i]++; c[i+2]++;
      }
      // Leave this tile unused.
      c[i]--; dfs(i, m, t, pair); c[i]++;
    }

    dfs(0, open, 0, false);
    return 8 - bestScore;
  }

  function chiitoiShanten(counts, openMelds){
    if (openMelds > 0) return 99;
    var pairs = 0, kinds = 0;
    for (var i=0;i<34;i++){
      if (counts[i] > 0){ kinds++; if (counts[i] >= 2) pairs++; }
    }
    return 6 - Math.min(7, pairs) + Math.max(0, 7 - kinds);
  }

  var TERMINALS_HONORS = [0,8,9,17,18,26,27,28,29,30,31,32,33];
  function kokushiShanten(counts, openMelds){
    if (openMelds > 0) return 99;
    var kinds = 0, pair = 0;
    TERMINALS_HONORS.forEach(function(i){
      if (counts[i] > 0) kinds++;
      if (counts[i] >= 2) pair = 1;
    });
    return 13 - kinds - pair;
  }

  function shanten(counts, openMelds){
    var o = Math.max(0, Math.min(4, openMelds || 0));
    return Math.min(standardShanten(counts, o), chiitoiShanten(counts, o), kokushiShanten(counts, o));
  }

  function doraFromIndicators(indicators){
    var d = new Set();
    (indicators || []).forEach(function(t){ d.add(DORA_NEXT[tileIndex(t)]); });
    return d;
  }
  function countDora(tiles, doraSet){
    var n = 0;
    tiles.forEach(function(t){ if (doraSet.has(tileIndex(t))) n++; });
    return n;
  }

  function ukeireFor(counts, openMelds, seenCounts){
    var base = shanten(counts, openMelds);
    var total = 0, types = 0, tiles = [];
    for (var t=0;t<34;t++){
      var remaining = 4 - (seenCounts[t] || 0);
      if (remaining <= 0) continue;
      var c = counts.slice(); c[t]++;
      if (shanten(c, openMelds) < base){
        total += remaining; types++; tiles.push({tile:t, remaining:remaining});
      }
    }
    return {total:total, types:types, tiles:tiles, baseShanten:base};
  }

  function isDora(tile, doraSet){ return doraSet.has(tile); }

  function dangerFor(tile, riichiFlags, rivers, visibleCounts, doraSet){
    var danger = 0;
    var riichiCount = 0;
    var owner = null;
    for (var p=0;p<4;p++){
      if (!riichiFlags[p]) continue;
      riichiCount++;
      if (rivers[p].indexOf(tile) >= 0){ owner = owner || p; continue; }
      var d;
      var num = tile < 27 ? (tile % 9) + 1 : null;
      var suit = tile < 27 ? Math.floor(tile/9) : -1;
      if (num == null){
        d = 3;
        if ((visibleCounts[tile] || 0) >= 2) d -= 1;
      } else {
        if (num === 1 || num === 9) d = 1;
        else if (num === 2 || num === 8) d = 2;
        else d = 3;
        var hasSuji = false;
        if (num <= 6 && rivers[p].indexOf(suit*9 + (num-1) + 3) >= 0) hasSuji = true;
        if (num >= 4 && rivers[p].indexOf(suit*9 + (num-1) - 3) >= 0) hasSuji = true;
        if (hasSuji) d = Math.max(0, d - 2);
        if ((visibleCounts[tile] || 0) >= 4) d = 0;
      }
      if (isDora(tile, doraSet)) d += 1;
      danger += d;
    }
    return {
      value: danger,
      riichiCount: riichiCount,
      genbutsu: danger === 0 && riichiCount > 0,
      label: riichiCount === 0 ? '無立直壓力' : danger === 0 ? '安全（現物）' : danger <= 2 ? '低' : danger <= 4 ? '中' : '高'
    };
  }

  /* Analyse a 14-tile (or call-modified) hand immediately before a discard.
   * counts = player's concealed counts before discard (includes the drawn tile)
   * openMelds = number of existing open melds
   * visibleCounts = tiles visible in rivers / melds / dora indicators (not own hand)
   */
  function analyzeDiscard(player, counts, openMelds, visibleCounts, rivers, riichiFlags, doraSet, actualTile){
    var n = counts.reduce(function(a,b){ return a+b; },0);
    var seen = counts.map(function(v,i){ return v + (visibleCounts[i] || 0); });
    var candidates = [];
    for (var t=0;t<34;t++){
      if (!counts[t]) continue;
      var c = counts.slice(); c[t]--;
      var sh = shanten(c, openMelds);
      var uk = ukeireFor(c, openMelds, seen);
      var dg = dangerFor(t, riichiFlags, rivers, seen, doraSet);
      var doraCount = countDora(tilesFromCounts(c), doraSet);
      candidates.push({
        tile:t, shanten:sh, ukeire:uk.total, ukeireTypes:uk.types,
        ukeireTiles:uk.tiles, danger:dg.value, dangerLabel:dg.label,
        genbutsu:dg.genbutsu, dora:doraCount, openMelds:openMelds
      });
    }
    candidates.sort(function(a,b){
      return (a.shanten - b.shanten) || (b.ukeire - a.ukeire) || (a.danger - b.danger) || (a.tile - b.tile);
    });
    var best = candidates[0];
    var safest = candidates.slice().sort(function(a,b){
      return (a.danger - b.danger) || (a.shanten - b.shanten) || (b.ukeire - a.ukeire) || (a.tile - b.tile);
    })[0];
    var actual = candidates.filter(function(c){ return c.tile === tileIndex(actualTile); })[0] || null;
    var beforeShanten = shanten(counts, openMelds);
    var verdict = '可改善';
    var verdictText = '可再比較';
    if (actual){
      if (actual.tile === best.tile){ verdict = '最佳'; verdictText = '與效率首選一致'; }
      else if (actual.tile === safest.tile && safest.danger < best.danger){ verdict = '最佳'; verdictText = '防守選擇'; }
      else if (actual.shanten > best.shanten){ verdict = '可改善'; verdictText = '向聽落後'; }
      else if (actual.ukeire < best.ukeire){
        verdict = actual.ukeire < Math.ceil(best.ukeire * 0.7) ? '可改善' : '可接受';
        verdictText = '有效牌較少';
      }
      else if (actual.danger < best.danger){ verdict = '可接受'; verdictText = '較偏防守'; }
      else { verdict = '可接受'; verdictText = '可再比較'; }
    }
    var why = [];
    if (actual){
      why.push('實際打 ' + tileDisplay(actual.tile) + '：' + actual.shanten + ' 向聽，有效牌 ' + actual.ukeire + ' 張（' + actual.ukeireTypes + ' 種），危險度 ' + actual.dangerLabel + '。');
      if (actual.tile === best.tile) why.push('與效率首選一致。');
      else {
        why.push('效率首選 ' + tileDisplay(best.tile) + '：' + best.shanten + ' 向聽，有效牌 ' + best.ukeire + ' 張（' + best.ukeireTypes + ' 種），危險度 ' + best.dangerLabel + '。');
        if (actual.danger < best.danger) why.push('實際牌的危險度較低，可能是偏向防守的取捨；AI 只能依場面指標推測，不能知道當時真正想法。');
        else if (actual.dora > best.dora) why.push('實際選擇保留較多寶牌，可能是打點取向。');
      }
      if (safest.tile !== best.tile) why.push('安全首選 ' + tileDisplay(safest.tile) + '：危險度 ' + safest.dangerLabel + '，' + safest.shanten + ' 向聽、有效牌 ' + safest.ukeire + ' 張。');
    }
    return {
      type:'discard', player:player, actual:actual ? actual.tile : tileIndex(actualTile),
      handBefore:tilesFromCounts(counts), openMelds:openMelds, shantenBefore:beforeShanten,
      candidates:candidates, best:best, safest:safest, actualCandidate:actual,
      verdict:verdict, verdictText:verdictText, why:why,
      riichiOpponents:riichiFlags.filter(Boolean).length,
      nHand:n
    };
  }

  function makeRoomState(game, hand){
    var n = 4;
    return {
      counts: hand.initialHands.map(function(list){ return countsFromTiles(list); }),
      rivers: [[],[],[],[]],
      melds: [[],[],[],[]],
      riichi: [false,false,false,false],
      doraIndicators: (hand.doraIndicators || []).map(tileIndex),
      result: null,
      turn: hand.dealer || 0,
      phase: 'draw',
      lastDiscard: null
    };
  }

  function replayHand(game, hand, handIndex){
    var st = makeRoomState(game, hand);
    var doraSet = doraFromIndicators(st.doraIndicators);
    var publicCounts = new Array(34).fill(0);
    st.doraIndicators.forEach(function(t){ publicCounts[t]++; });
    var decisions = [];
    var events = hand.events || [];
    var error = null;

    function fail(msg){ error = msg; }
    function next(p){ return (p + 1) % 4; }

    for (var ei=0; ei<events.length; ei++){
      var e = events[ei];
      try {
        if (e.type === 'draw'){
          var dp = +e.player;
          if ((st.phase !== 'draw' && st.phase !== 'call') || dp !== st.turn) throw new Error('摸牌次序不符：預期 ' + st.turn + ' 摸牌');
          st.lastDiscard = null; // no one called the previous discard
          st.counts[dp][tileIndex(e.tile)]++;
          st.phase = 'discard';
        } else if (e.type === 'discard'){
          var dpp = +e.player;
          if (st.phase !== 'discard' || dpp !== st.turn) throw new Error('捨牌次序不符：預期 ' + st.turn + ' 捨牌');
          var ti = tileIndex(e.tile);
          if (st.counts[dpp][ti] <= 0) throw new Error('玩家沒有 ' + tileDisplay(ti));
          var openM = st.melds[dpp].length;
          var analysis = analyzeDiscard(dpp, st.counts[dpp], openM, publicCounts, st.rivers, st.riichi, doraSet, ti);
          analysis.id = 'd-' + handIndex + '-' + ei;
          analysis.eventIndex = ei;
          analysis.label = e.label || '';
          analysis.tsumogiri = !!e.tsumogiri;
          analysis.handIndex = handIndex;
          decisions.push(analysis);
          st.counts[dpp][ti]--;
          st.rivers[dpp].push(ti);
          publicCounts[ti]++;
          st.lastDiscard = {player:dpp, tile:ti};
          st.phase = 'call';
          st.turn = next(dpp);
        } else if (e.type === 'call'){
          if (st.phase !== 'call' || !st.lastDiscard) throw new Error('沒有可鳴的捨牌');
          var cp = +e.player;
          var from = e.from != null ? +e.from : st.lastDiscard.player;
          if (from !== st.lastDiscard.player) throw new Error('鳴牌來源不符');
          var called = st.lastDiscard.tile;
          var own = parseTiles(e.tiles || []);
          var callKind = e.call || 'pon';
          var needOwn = callKind === 'kan' ? 3 : 2;
          if (own.length !== needOwn) throw new Error('鳴牌用牌數不符');
          own.forEach(function(t){ if (st.counts[cp][t] <= 0) throw new Error('鳴牌手牌不足：' + tileDisplay(t)); });
          var callBeforeCounts = st.counts[cp].slice();
          var beforeSh = shanten(st.counts[cp], st.melds[cp].length);
          var seenBeforeCall = callBeforeCounts.map(function(v,i){ return v + (publicCounts[i]||0); });
          var ukBefore = ukeireFor(callBeforeCounts, st.melds[cp].length, seenBeforeCall);
          own.forEach(function(t){ st.counts[cp][t]--; });
          st.melds[cp].push({type:callKind, from:from, tiles:own.concat([called])});
          // The called tile stays visible in the meld; it was already counted
          // in publicCounts when it was discarded, so do not count it twice.
          // remove the called tile from the discarder's river (it is now in the meld)
          for (var ri=st.rivers[from].length-1; ri>=0; ri--){
            if (st.rivers[from][ri] === called){ st.rivers[from].splice(ri,1); break; }
          }
          var afterSh = shanten(st.counts[cp], st.melds[cp].length);
          var afterSeen = st.counts[cp].map(function(v,i){ return v + (publicCounts[i]||0); });
          var ukAfter = ukeireFor(st.counts[cp], st.melds[cp].length, afterSeen);
          var cAnalysis = {
            type:'call', player:cp, call:callKind, from:from, tiles:own.concat([called]),
            calledTile:called, ownTiles:own,
            shantenBefore:beforeSh, shantenAfter:afterSh,
            ukeireBefore:ukBefore.total, ukeireAfter:ukAfter.total,
            riichiOpponents:st.riichi.filter(Boolean).length,
            verdict: afterSh < beforeSh || (afterSh === beforeSh && ukAfter.total > ukBefore.total) ? '有助效率' : '需權衡',
            note: callKind === 'kan'
              ? '槓牌後要補摸；副露會失去門清，需確保役種。'
              : '鳴牌後不能再門清／立直，需確保役種及留意防守。'
          };
          cAnalysis.why = [
            '鳴牌前 ' + beforeSh + ' 向聽（有效牌 ' + ukBefore.total + ' 張），鳴牌後 ' + afterSh + ' 向聽（有效牌 ' + ukAfter.total + ' 張）。',
            cAnalysis.note
          ];
          cAnalysis.handIndex = handIndex; cAnalysis.eventIndex=ei;
          decisions.push(cAnalysis);
          st.lastDiscard = null;
          st.turn = cp;
          st.phase = callKind === 'kan' ? 'draw' : 'discard';
        } else if (e.type === 'riichi'){
          st.riichi[+e.player] = true;
        } else if (e.type === 'win'){
          var wp = +e.player;
          var wt = e.tile != null ? tileIndex(e.tile) : null;
          if (wt != null){
            // Tsumo: the winning tile came from the immediately preceding draw
            // and is already in the hand. Ron: add the winning tile to the
            // displayed hand (it came from the discarder, not from a draw).
            if (e.from != null){ st.counts[wp][wt]++; }
            else if (st.counts[wp][wt] <= 0){ st.counts[wp][wt]++; }
          }
          st.result = {player:wp, from: e.from != null ? +e.from : null, tile:wt};
          st.phase = 'end';
          break;
        } else {
          throw new Error('不支援的事件類型：' + e.type);
        }
      } catch (err) {
        fail('第 ' + (ei+1) + ' 個事件：' + err.message);
        break;
      }
    }

    var finalState = {
      counts: st.counts,
      tiles: st.counts.map(tilesFromCounts),
      rivers: st.rivers,
      melds: st.melds,
      riichi: st.riichi,
      doraIndicators: st.doraIndicators,
      result: st.result,
      phase: st.phase,
      turn: st.turn
    };
    return {
      index: handIndex,
      label: hand.label || ('第 ' + (handIndex+1) + ' 局'),
      dealer: hand.dealer || 0,
      honba: hand.honba || 0,
      riichiSticks: hand.riichiSticks || 0,
      doraIndicators: finalState.doraIndicators,
      doraTiles: Array.from(doraSet),
      initialState: {tiles: hand.initialHands.map(function(list){ return sortTiles(parseTiles(list)); })},
      finalState: finalState,
      decisions: decisions,
      error: error,
      players: game.players
    };
  }

  function reviewGame(game){
    var normalized = normalizeGame(game);
    return normalized.hands.map(function(h,i){ return replayHand(normalized, h, i); });
  }

  function normalizeGame(raw){
    if (!raw || typeof raw !== 'object') throw new Error('牌譜資料格式錯誤');
    var players = (raw.players || []).map(function(p){
      if (typeof p === 'string') return p.trim() || '玩家';
      return String(p && p.name || p || '玩家');
    });
    if (players.length !== 4) throw new Error('目前只支援 4 人牌譜（players 需要 4 位）');
    var hands = (raw.hands || []).map(function(h, hi){
      if (!h || !Array.isArray(h.initialHands) || h.initialHands.length !== 4) throw new Error('第 ' + (hi+1) + ' 局 initialHands 需要 4 組手牌');
      var hand = {
        label: h.label || ('第 ' + (hi+1) + ' 局'),
        dealer: Math.max(0, Math.min(3, Number(h.dealer) || 0)),
        honba: Math.max(0, Number(h.honba) || 0),
        riichiSticks: Math.max(0, Number(h.riichiSticks) || 0),
        doraIndicators: (h.doraIndicators || []).map(function(t){ return tileText(tileIndex(t)); }),
        initialHands: h.initialHands.map(function(list){ return parseTiles(list).map(tileText); }),
        events: Array.isArray(h.events) ? h.events : []
      };
      return hand;
    });
    return { id: raw.id || ('review-' + Date.now().toString(36)), title: raw.title || '未命名牌譜', date: raw.date || new Date().toISOString(), players: players, hands: hands, source: raw.source || '' };
  }

  root.ReviewEngine = {
    TILE_TEXT: TILE_TEXT, SEATS: SEATS,
    tileIndex: tileIndex, parseTiles: parseTiles, tileText: tileText, tileDisplay: tileDisplay, displayTiles: displayTiles,
    countsFromTiles: countsFromTiles, tilesFromCounts: tilesFromCounts, sortTiles: sortTiles,
    shanten: shanten, ukeireFor: ukeireFor, doraFromIndicators: doraFromIndicators,
    dangerFor: dangerFor, analyzeDiscard: analyzeDiscard,
    normalizeGame: normalizeGame, replayHand: replayHand, reviewGame: reviewGame
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.ReviewEngine;
