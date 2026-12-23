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

  /* ------------------------------------------------------------ scoring
   * Per-hand score details use the same payment rules as 立直麻雀計分機:
   * kiriage mangan is on by default, kazoe yakuman is off by default.
   * Points are rounded up to the nearest 100 as usual.
   */
  var FU_OPTIONS = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

  function ceil100(n){ return Math.ceil(n / 100) * 100; }

  function basePoints(han, fu, opts){
    opts = opts || {};
    han = Math.floor(han);
    if (han >= 13){
      if (opts.kazoeYakuman === false) return 6000;
      return 8000 * Math.floor(han / 13);
    }
    if (han >= 11) return 6000;
    if (han >= 8) return 4000;
    if (han >= 6) return 3000;
    if (han >= 5) return 2000;
    if (opts.kiriage && ((han === 4 && fu >= 30) || (han === 3 && fu >= 60))) return 2000;
    return Math.min(2000, fu * Math.pow(2, han + 2));
  }

  function limitName(han, fu, opts){
    opts = opts || {};
    if (opts.kazoeYakuman !== false){
      if (han >= 26) return '役滿 ×' + Math.floor(han / 13);
      if (han >= 13) return '役滿';
    }
    if (han >= 11) return '三倍滿';
    if (han >= 8) return '倍滿';
    if (han >= 6) return '跳滿';
    if (han >= 5) return '滿貫';
    if (opts.kiriage && ((han === 4 && fu >= 30) || (han === 3 && fu >= 60))) return '滿貫';
    return '';
  }

  function winPayments(opts){
    var n = opts.players || 4;
    var deltas = new Array(n).fill(0);
    var dealer = opts.dealer;
    var total = 0;
    if (opts.mode === 'ron'){
      if (opts.discarder === opts.winner) return { deltas: deltas, total: 0, base: basePoints(opts.han, opts.fu, opts) };
      var hand = ceil100((opts.winner === dealer ? 6 : 4) * basePoints(opts.han, opts.fu, opts)) + 300 * (opts.honba || 0);
      total = hand + 1000 * (opts.sticks || 0);
      deltas[opts.winner] += total;
      deltas[opts.discarder] -= hand;
    } else {
      var b = basePoints(opts.han, opts.fu, opts);
      var dealerPay = ceil100(2 * b) + 100 * (opts.honba || 0);
      var otherPay = ceil100(b) + 100 * (opts.honba || 0);
      for (var i = 0; i < n; i++){
        if (i === opts.winner) continue;
        var pay = (i === dealer || opts.winner === dealer) ? dealerPay : otherPay;
        deltas[i] -= pay;
        deltas[opts.winner] += pay;
      }
      deltas[opts.winner] += 1000 * (opts.sticks || 0);
      total = deltas[opts.winner];
    }
    return { deltas: deltas, total: total, base: basePoints(opts.han, opts.fu, opts) };
  }

  function drawPayments(players, tenpai){
    var deltas = new Array(players).fill(0);
    var t = tenpai.length;
    if (!t || t === players) return deltas;
    var noten = players - t;
    var share = 3000 / t;
    var pay = 3000 / noten;
    for (var i = 0; i < players; i++){
      deltas[i] = tenpai.indexOf(i) >= 0 ? share : -pay;
    }
    return deltas;
  }

  function chomboPayments(players, offender){
    var total = 12000;
    var share = total / (players - 1);
    var deltas = new Array(players).fill(0);
    deltas[offender] -= total;
    for (var i = 0; i < players; i++){
      if (i !== offender) deltas[i] += share;
    }
    return { deltas: deltas, total: total, share: share };
  }

  function cleanPlayer(v, field, optional){
    if (optional && (v === null || v === undefined || v === '')) return null;
    var n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 3) throw new Error((field || '玩家') + ' 必須是 0–3 的玩家索引');
    return n;
  }
  function uniquePlayers(list){
    var out = [];
    (list || []).forEach(function(v){
      var n = cleanPlayer(v, '玩家');
      if (out.indexOf(n) < 0) out.push(n);
    });
    out.sort(function(a,b){ return a-b; });
    return out;
  }

  /* Normalise the optional `settlement` block stored on a hand.
   * The acting hand's riichi declarations may be given explicitly, or are
   * derived from its riichi events when omitted. */
  function normalizeSettlement(raw, hand){
    if (raw == null) return null;
    if (typeof raw !== 'object') throw new Error('settlement 格式錯誤');
    var t = raw.type;
    if (t !== 'win' && t !== 'draw' && t !== 'chombo') throw new Error('settlement.type 必須是 win、draw 或 chombo');
    var out = { type: t };

    if (Array.isArray(raw.riichiPlayers)) out.riichiPlayers = uniquePlayers(raw.riichiPlayers);
    else if (Array.isArray(raw.states)) out.riichiPlayers = uniquePlayers(raw.states.map(function(s, i){ return s === 'riichi' ? i : -1; }).filter(function(i){ return i >= 0; }));
    else {
      var rp = [];
      if (hand && Array.isArray(hand.events)){
        hand.events.forEach(function(e){
          if (e && e.type === 'riichi'){
            var p = Number(e.player);
            if (Number.isInteger(p) && p >= 0 && p < 4 && rp.indexOf(p) < 0) rp.push(p);
          }
        });
      }
      out.riichiPlayers = rp.sort(function(a,b){ return a-b; });
    }

    if (t === 'win'){
      out.winner = cleanPlayer(raw.winner != null ? raw.winner : raw.player, '和了者');
      var mode = raw.mode === 'ron' || raw.mode === 'tsumo' ? raw.mode : (raw.from != null ? 'ron' : 'tsumo');
      out.mode = mode;
      if (mode === 'ron'){
        out.discarder = cleanPlayer(raw.discarder != null ? raw.discarder : raw.from, '放銃者');
        if (out.discarder === out.winner) throw new Error('放銃者不能與和了者相同');
      } else {
        out.discarder = null;
      }
      var yak = raw.yakuman == null || raw.yakuman === '' ? 0 : Number(raw.yakuman);
      if (!Number.isInteger(yak) || yak < 0 || yak > 20) throw new Error('役滿倍數需為 0 或以上整數');
      out.yakuman = yak;
      var han;
      if (yak > 0) han = 13 * yak;
      else {
        han = raw.han == null || raw.han === '' ? 1 : Number(raw.han);
        if (!Number.isInteger(han) || han < 1 || han > 99) throw new Error('番數需為 1 或以上的整數');
      }
      out.han = han;
      var fu;
      if (yak > 0) fu = 30;
      else {
        fu = raw.fu == null || raw.fu === '' ? 30 : Number(raw.fu);
        if (FU_OPTIONS.indexOf(fu) < 0) throw new Error('符數格式錯誤');
      }
      out.fu = fu;
      var yaku = [];
      if (Array.isArray(raw.yaku)){
        yaku = raw.yaku.map(function(s){ return String(s == null ? '' : s).trim(); }).filter(Boolean);
      } else if (typeof raw.yaku === 'string'){
        yaku = raw.yaku.split(/[、,，/／;；\n]+/).map(function(s){ return s.trim(); }).filter(Boolean);
      }
      out.yaku = yaku.slice(0, 40);
    } else if (t === 'draw'){
      out.tenpai = Array.isArray(raw.tenpai) ? uniquePlayers(raw.tenpai) : [];
    } else {
      out.offender = cleanPlayer(raw.offender, '犯規者');
    }
    return out;
  }

  /* Replay the recorded results and return a running score line for every hand
   * that has a settlement. Hands without one are passed through untouched.
   *
   * The record format mirrors 立直麻雀計分機's "各局記錄":
   *   h.riichiSticks  = kyoutaku (立直棒 on the table) at the START of the hand
   *   s.riichiPlayers = players who declared riichi during this hand
   * Each declarer pays 1,000; the pot goes to a winner, stays on the table
   * after a draw, and only this hand's declarations are refunded on chombo.
   * Riichi sticks on the table are therefore never counted twice. */
  function scoreGame(game){
    var hands = (game && game.hands) || [];
    var start = Number(game && game.startScore);
    if (!(start > 0)) start = 25000;
    var rules = {
      kiriage: !(game && game.kiriage === false),
      kazoeYakuman: !!(game && game.kazoeYakuman === true)
    };
    var scores = [start, start, start, start];
    var any = false;
    var lastPot = 0;
    var result = { startScore: start, hasScoring: false, hands: [], finalScores: scores, pot: 0 };

    for (var i = 0; i < hands.length; i++){
      var h = hands[i] || {};
      var before = scores.slice();
      var potStart = Math.floor(Number(h.riichiSticks));
      if (!isFinite(potStart) || potStart < 0) potStart = 0;
      if (h.settlement == null){
        lastPot = potStart;
        result.hands.push({ recorded: false, index: i, scoresBefore: before, scoresAfter: before.slice(), deltas: [0,0,0,0], potBefore: potStart, potAfter: potStart });
        continue;
      }
      var s;
      try { s = normalizeSettlement(h.settlement, h); }
      catch (e){
        lastPot = potStart;
        result.hands.push({ recorded: false, index: i, error: e.message, scoresBefore: before, scoresAfter: before.slice(), deltas: [0,0,0,0], potBefore: potStart, potAfter: potStart });
        continue;
      }
      any = true;
      var dealer = Math.max(0, Math.min(3, Number(h.dealer) || 0));
      var honba = Math.max(0, Math.floor(Number(h.honba) || 0));
      var riichi = s.riichiPlayers || [];
      var afterRiichi = before.slice();
      riichi.forEach(function(p){ afterRiichi[p] -= 1000; });
      var potAvailable = potStart + riichi.length;
      var deltas = [0,0,0,0];
      var potAfter = potStart;
      var info = {
        recorded: true, index: i, type: s.type, settlement: s,
        dealer: dealer, honba: honba, riichiPlayers: riichi.slice(),
        potBefore: potStart, potAvailable: potAvailable,
        scoresBefore: before, afterRiichi: afterRiichi
      };
      if (s.type === 'win'){
        var han = s.yakuman > 0 ? 13 * s.yakuman : s.han;
        var fu = s.yakuman > 0 ? 30 : s.fu;
        var payOpts = { kiriage: rules.kiriage, kazoeYakuman: s.yakuman > 0 ? true : rules.kazoeYakuman };
        var res = winPayments({
          han: han, fu: fu, winner: s.winner, mode: s.mode, discarder: s.discarder,
          honba: honba, sticks: potAvailable, dealer: dealer, players: 4,
          kiriage: rules.kiriage, kazoeYakuman: payOpts.kazoeYakuman
        });
        deltas = res.deltas;
        info.handPoints = res.total - 1000 * potAvailable;
        info.total = res.total;
        info.limit = limitName(han, fu, payOpts);
        info.effectiveHan = han;
        info.effectiveFu = fu;
        info.payments = [0,0,0,0];
        if (s.mode === 'ron') info.payments[s.discarder] = info.handPoints;
        else {
          for (var q = 0; q < 4; q++) if (q !== s.winner) info.payments[q] = -deltas[q];
        }
        info.potWon = potAvailable;
        potAfter = 0;
      } else if (s.type === 'draw'){
        deltas = drawPayments(4, s.tenpai);
        potAfter = potAvailable;
      } else {
        var ch = chomboPayments(4, s.offender);
        deltas = ch.deltas.slice();
        info.refunds = riichi.slice();
        riichi.forEach(function(p){ deltas[p] += 1000; });
        info.penalty = ch.total;
        /* chombo only refunds this hand's declarations; older sticks stay. */
        potAfter = potStart;
      }
      var after = afterRiichi.map(function(v, j){ return v + deltas[j]; });
      info.deltas = deltas;
      info.scoresAfter = after;
      info.potAfter = potAfter;
      scores = after;
      lastPot = potAfter;
      result.hands.push(info);
    }
    result.hasScoring = any;
    result.finalScores = scores;
    result.pot = lastPot;
    return result;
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
    if (!hand.initialHands || !hand.initialHands.length){
      return {
        index: handIndex,
        label: hand.label || ('第 ' + (handIndex+1) + ' 局'),
        dealer: hand.dealer || 0,
        honba: hand.honba || 0,
        riichiSticks: hand.riichiSticks || 0,
        doraIndicators: [],
        doraTiles: [],
        initialState: null,
        finalState: null,
        decisions: [],
        error: null,
        summaryOnly: true,
        settlement: hand.settlement || null,
        players: game.players
      };
    }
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
      summaryOnly: false,
      settlement: hand.settlement || null,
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
      if (!h) throw new Error('第 ' + (hi+1) + ' 局資料格式錯誤');
      var tileless = h.initialHands == null;
      if (tileless && h.settlement == null) throw new Error('第 ' + (hi+1) + ' 局需要 initialHands（4 組手牌）或 settlement（每局結果）');
      if (!tileless && (!Array.isArray(h.initialHands) || h.initialHands.length !== 4 || h.initialHands.some(function(list){ return list == null || String(list).trim() === ''; }))){
        throw new Error('第 ' + (hi+1) + ' 局 initialHands 需要 4 組手牌');
      }
      var settlement = null;
      try { settlement = normalizeSettlement(h.settlement, h); }
      catch (err) { throw new Error('第 ' + (hi+1) + ' 局：' + err.message); }
      var hand = {
        label: h.label || ('第 ' + (hi+1) + ' 局'),
        dealer: Math.max(0, Math.min(3, Number(h.dealer) || 0)),
        honba: Math.max(0, Number(h.honba) || 0),
        riichiSticks: Math.max(0, Number(h.riichiSticks) || 0),
        doraIndicators: tileless ? [] : (h.doraIndicators || []).map(function(t){ return tileText(tileIndex(t)); }),
        initialHands: tileless ? null : h.initialHands.map(function(list){ return parseTiles(list).map(tileText); }),
        events: Array.isArray(h.events) ? h.events : [],
        settlement: settlement
      };
      return hand;
    });
    return {
      id: raw.id || ('review-' + Date.now().toString(36)),
      title: raw.title || '未命名牌譜',
      date: raw.date || new Date().toISOString(),
      players: players,
      hands: hands,
      source: raw.source || '',
      startScore: Number(raw.startScore) > 0 ? Number(raw.startScore) : 25000,
      kiriage: raw.kiriage !== false,
      kazoeYakuman: raw.kazoeYakuman === true
    };
  }

  root.ReviewEngine = {
    TILE_TEXT: TILE_TEXT, SEATS: SEATS,
    tileIndex: tileIndex, parseTiles: parseTiles, tileText: tileText, tileDisplay: tileDisplay, displayTiles: displayTiles,
    countsFromTiles: countsFromTiles, tilesFromCounts: tilesFromCounts, sortTiles: sortTiles,
    shanten: shanten, ukeireFor: ukeireFor, doraFromIndicators: doraFromIndicators,
    dangerFor: dangerFor, analyzeDiscard: analyzeDiscard,
    FU_OPTIONS: FU_OPTIONS, basePoints: basePoints, limitName: limitName, winPayments: winPayments,
    drawPayments: drawPayments, chomboPayments: chomboPayments,
    normalizeSettlement: normalizeSettlement, scoreGame: scoreGame,
    normalizeGame: normalizeGame, replayHand: replayHand, reviewGame: reviewGame
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.ReviewEngine;
