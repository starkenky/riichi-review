/* Riichi Review Room — standalone post-game review app. */
(function(){
  'use strict';
  var E = window.ReviewEngine;
  var KEY = 'riichi-review-room-v1';
  var $ = function(sel, root){ return (root || document).querySelector(sel); };
  var $$ = function(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  function nowId(){ return 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,6); }

  var library = loadLibrary();
  var currentView = 'library';
  var activeGameId = null;
  var activeHandIndex = 0;
  var playerFilter = 'all';
  var reviewCache = {};
  var messageTimer = null;
  var handEditor = null;
  var gameEditor = null;

  function blankLibrary(){ return {version:1, games:[]}; }
  function loadLibrary(){
    try {
      var raw = localStorage.getItem(KEY);
      if (raw == null){
        var first = blankLibrary();
        first.games.push(clone(window.REVIEW_SAMPLE));
        return first;
      }
      var obj = JSON.parse(raw);
      if (obj && Array.isArray(obj.games)) return {version:1, games:obj.games};
      if (obj && obj.players && obj.hands) return {version:1, games:[obj]};
      return blankLibrary();
    } catch (e){ return blankLibrary(); }
  }
  function saveLibrary(){
    try { localStorage.setItem(KEY, JSON.stringify({version:1, games:library.games})); }
    catch(e){ toast('儲存空間不足，請先匯出牌譜 JSON 備份。'); }
  }
  function reviewOf(game){
    if (!reviewCache[game.id]) reviewCache[game.id] = E.reviewGame(game);
    return reviewCache[game.id];
  }
  function touchLibrary(){ reviewCache = {}; saveLibrary(); }
  function toast(msg){
    var el = $('#toast');
    if (!el){
      el = document.createElement('div'); el.id = 'toast';
      el.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:80;padding:10px 15px;border-radius:12px;background:#d6fbed;color:#09251f;font-size:13px;font-weight:650;box-shadow:0 10px 28px rgba(0,0,0,.35);max-width:90vw;text-align:center';
      document.body.appendChild(el);
    }
    el.textContent = msg; el.hidden = false;
    clearTimeout(messageTimer); messageTimer = setTimeout(function(){ el.hidden = true; }, 2800);
  }

  function fmtDate(iso){
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '日期未設定';
    function p(n){ return ('0'+n).slice(-2); }
    return d.getFullYear() + '/' + p(d.getMonth()+1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtNum(n){ return Number(n || 0).toLocaleString('en-US'); }
  function signed(n){ var v = Number(n) || 0; return (v > 0 ? '+' : '') + fmtNum(v); }
  function roundInputValue(d){
    function p(n){ return ('0' + n).slice(-2); }
    return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function findGame(id){ return library.games.filter(function(g){ return g.id === id; })[0] || null; }
  function gameDecisions(game){
    return reviewOf(game).reduce(function(all,h){ return all.concat(h.decisions || []); }, []);
  }
  function summaryFor(h){
    var ds = (h.decisions || []).filter(function(d){ return d.type === 'discard'; });
    var calls = (h.decisions || []).filter(function(d){ return d.type === 'call'; });
    var count = {best:0, ok:0, improve:0};
    ds.forEach(function(d){ if (d.verdict === '最佳') count.best++; else if (d.verdict === '可改善') count.improve++; else count.ok++; });
    return {discardCount:ds.length, callCount:calls.length, best:count.best, ok:count.ok, improve:count.improve};
  }

  function tileHtml(t, extra){
    var cls = t < 27 ? ['m','p','s'][Math.floor(t/9)] : 'h';
    if (window.MahjongTiles){
      return window.MahjongTiles.html(t, 'tile ' + cls + (extra ? ' ' + extra : ''), E.tileDisplay(t));
    }
    return '<span class="tile ' + cls + (extra ? ' ' + extra : '') + '">' + esc(E.tileDisplay(t)) + '</span>';
  }
  function tilesHtml(list, extra, mini){
    return (list || []).map(function(t){ return tileHtml(t, (extra ? extra + ' ' : '') + (mini ? 'mini' : '')); }).join('');
  }
  function seatWind(i, dealer){ return E.SEATS[((i - dealer) % 4 + 4) % 4]; }
  function playerName(game, i){ return game.players[i] || ('玩家' + (i+1)); }
  function callName(c){ return c === 'pon' ? '碰' : c === 'chi' ? '吃' : c === 'kan' ? '槓' : c; }
  function verdictClass(v){ return v === '最佳' || v === '有助效率' ? 'best' : v === '可改善' ? 'improve' : 'ok'; }
  function verdictLabel(d){
    if (d.type === 'call') return d.verdict === '有助效率' ? '有助效率' : '需權衡';
    return d.verdict;
  }

  /* ------------------------------------------------------- score details */
  function resultKind(info){
    return info.type === 'win' ? '和了' : info.type === 'draw' ? '流局' : '錯和';
  }
  function resultSentence(game, info){
    var s = info.settlement;
    if (s.type === 'win'){
      var t = '<b>' + esc(playerName(game, s.winner)) + '</b> ' + (s.mode === 'tsumo' ? '自摸' : '榮和');
      if (s.mode === 'ron') t += ' <span class="muted">· 放銃 ' + esc(playerName(game, s.discarder)) + '</span>';
      return t;
    }
    if (s.type === 'draw'){
      if (!s.tenpai.length) return '<b>流局</b> <span class="muted">· 全員未聽</span>';
      if (s.tenpai.length === 4) return '<b>流局</b> <span class="muted">· 全員聽牌</span>';
      return '<b>流局</b> <span class="muted">· 聽牌：' + s.tenpai.map(function(i){ return esc(playerName(game, i)); }).join('、') + '</span>';
    }
    return '<b>錯和</b> <span class="muted">· 犯規：' + esc(playerName(game, s.offender)) + '</span>';
  }
  function valueText(info){
    var s = info.settlement;
    if (s.type !== 'win') return '';
    var t = s.yakuman > 0 ? '役滿' + (s.yakuman > 1 ? ' × ' + s.yakuman : '') : s.han + ' 番 ' + s.fu + ' 符';
    if (info.limit) t += ' · ' + info.limit;
    return t;
  }
  function deltasHtml(game, info){
    var parts = (info.deltas || []).map(function(d, i){
      if (!d) return '';
      return '<span class="delta ' + (d > 0 ? 'up' : 'down') + '">' + esc(playerName(game, i)) + ' ' + esc(signed(d)) + '</span>';
    }).filter(Boolean);
    return parts.length ? '<div class="delta-row">' + parts.join('') + '</div>' : '';
  }
  function scoreboardHtml(game, scores, dealer, pot, startScore){
    var max = Math.max.apply(null, scores);
    var base = startScore == null ? 25000 : startScore;
    var html = '<div class="scoreboard">';
    for (var i = 0; i < 4; i++){
      var d = scores[i] - base;
      html += '<div class="score-cell' + (scores[i] === max && max !== base ? ' is-lead' : '') + '">'
        + '<div class="sc-who"><span class="pc-wind">' + seatWind(i, dealer) + '</span><span class="sc-name">' + esc(playerName(game, i)) + '</span></div>'
        + '<b class="sc-score">' + fmtNum(scores[i]) + '</b>'
        + '<small class="sc-delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d === 0 ? '±0' : signed(d)) + '</small></div>';
    }
    html += '</div>';
    if (pot != null) html += '<div class="pot-line">桌上供託 <b>' + pot + '</b> 本' + (pot ? '（' + fmtNum(pot * 1000) + ' 點，和牌者全取）' : '') + '</div>';
    return html;
  }
  function scoringDetailHtml(game, info){
    var s = info.settlement;
    var html = '<div class="scoring-card">';
    html += '<div class="scoring-head"><span class="verdict ' + (s.type === 'win' ? 'best' : s.type === 'chombo' ? 'improve' : 'ok') + '">' + resultKind(info) + '</span>'
      + '<span class="scoring-result">' + resultSentence(game, info) + '</span>'
      + (s.type === 'win' ? '<span class="scoring-value">' + esc(valueText(info)) + '</span>' : '') + '</div>';
    if (s.type === 'win'){
      if (s.yaku && s.yaku.length) html += '<div class="yaku-line">' + s.yaku.map(function(y){ return '<span class="yaku-tag">' + esc(y) + '</span>'; }).join('') + '</div>';
      html += '<div class="scoring-grid">'
        + '<div><span>手牌點</span><b>' + fmtNum(info.handPoints) + '</b></div>'
        + '<div><span>供託收入</span><b>' + fmtNum((info.potWon || 0) * 1000) + '</b><small>（' + (info.potWon || 0) + ' 本）</small></div>'
        + '<div><span>總收入</span><b class="up">+' + fmtNum(info.total) + '</b></div>'
        + '</div>';
      var payParts = [];
      if (s.mode === 'ron') payParts.push(esc(playerName(game, s.discarder)) + ' 放銃付 ' + fmtNum(info.payments[s.discarder]));
      else {
        for (var pi = 0; pi < 4; pi++){
          if (pi !== s.winner) payParts.push(esc(playerName(game, pi)) + ' 付 ' + fmtNum(info.payments[pi]));
        }
      }
      html += '<div class="scoring-pay">' + (s.mode === 'tsumo' ? '自摸：' : '') + payParts.join(' · ')
        + (info.honba ? ' · 本場 ' + info.honba : '') + '</div>';
    } else if (s.type === 'draw'){
      html += '<div class="scoring-pay">本場 ' + info.honba + ' · 供託 ' + info.potAfter + ' 本留在桌上'
        + (s.tenpai.length && s.tenpai.length < 4 ? ' · 聽牌者共收 3,000 點，未聽者分擔' : ' · 沒有聽牌罰符') + '</div>';
    } else {
      html += '<div class="scoring-pay">罰符 ' + fmtNum(info.penalty) + ' 點，由其餘三家均分'
        + (info.refunds && info.refunds.length ? ' · 退還立直棒：' + info.refunds.map(function(i){ return esc(playerName(game, i)); }).join('、') : '') + '</div>';
    }
    if (info.riichiPlayers && info.riichiPlayers.length){
      html += '<div class="scoring-pay">本局立直：' + info.riichiPlayers.map(function(i){ return esc(playerName(game, i)); }).join('、') + '（各扣 1,000 點）</div>';
    }
    html += deltasHtml(game, info);
    if (info.scoresAfter){
      html += '<div class="scoring-after"><span>本局後點數</span><div class="after-scores">'
        + info.scoresAfter.map(function(sc, i){ return '<span>' + esc(playerName(game, i)) + ' <b>' + fmtNum(sc) + '</b></span>'; }).join('')
        + '</div></div>';
    }
    return html + '</div>';
  }

  /* ------------------------------------------------------- record details */
  function gameHasTiles(game){
    return !!(game && (game.hands || []).some(function(h){ return !!(h && h.initialHands && h.initialHands.length); }));
  }
  function scoreOf(game){
    try { return E.scoreGame(game); }
    catch(e){
      return { hasScoring:false, hands:[], finalScores:[0,0,0,0], startScore:Number(game && game.startScore) || 25000, pot:0, error:e.message };
    }
  }
  function rankedPlayers(scores){
    var order = [0,1,2,3].sort(function(a,b){ return (scores[b] - scores[a]) || (a - b); });
    var ranks = [0,0,0,0], lastScore = null, lastRank = 0;
    order.forEach(function(pi, pos){
      if (lastScore === null || scores[pi] !== lastScore){ lastRank = pos + 1; lastScore = scores[pi]; }
      ranks[pi] = lastRank;
    });
    return { order: order, ranks: ranks };
  }
  function finalSummaryHtml(game, sc){
    if (!sc.hasScoring){
      return '<div class="panel soft record-intro"><b>尚未記分</b><p>按下方「新增一局」，像計分機「對局詳情 → 各局記錄」一樣選和了／流局／錯和，就會逐局計算支付、本局後點數及最終排名。</p></div>';
    }
    var rk = rankedPlayers(sc.finalScores);
    var start = sc.startScore || 25000;
    var html = '<div class="panel final-panel"><div class="final-head"><span class="eyebrow">FINAL SCORE</span><span class="muted">起點 ' + fmtNum(start) + ' 點 · 桌上供託 ' + sc.pot + ' 本</span></div><div class="final-grid">';
    rk.order.forEach(function(pi){
      var d = sc.finalScores[pi] - start;
      html += '<div class="final-row' + (rk.ranks[pi] === 1 ? ' r1' : '') + '">'
        + '<span class="final-rank">' + rk.ranks[pi] + '</span>'
        + '<span class="final-name">' + esc(playerName(game, pi)) + '</span>'
        + '<span class="final-score">' + fmtNum(sc.finalScores[pi]) + '</span>'
        + '<span class="final-delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d === 0 ? '±0' : signed(d)) + '</span></div>';
    });
    html += '</div><p class="fine">分數由各局結果、本場及立直棒逐局重算；改任何一局，之後的點數即時跟着更新。</p></div>';
    return html;
  }
  function recordRoundHtml(game, sc, i){
    var h = game.hands[i] || {};
    var info = sc.hands[i] || { recorded:false };
    var html = '<article class="record-round' + (info.recorded ? '' : ' unrecorded') + '" data-round-index="' + i + '">';
    html += '<div class="record-round-head"><div class="record-round-title"><span class="round-badge">' + esc(h.label || ('第 ' + (i+1) + ' 局')) + '</span>'
      + '<span class="muted">' + esc(playerName(game, h.dealer || 0)) + ' 莊 · 本場 ' + (Number(h.honba) || 0) + ' · 供託 ' + (Number(h.riichiSticks) || 0) + ' 本</span></div>'
      + '<div class="round-actions">'
      + '<button class="btn ghost small" data-edit-hand="' + i + '" type="button">' + (info.recorded ? '修改本局' : '輸入本局結果') + '</button>'
      + '<button class="btn ghost small danger-text" data-delete-hand="' + i + '" type="button">刪除</button>'
      + '</div></div>';
    if (info.recorded) html += scoringDetailHtml(game, info);
    else if (info.error) html += '<div class="error-box">本局設定有誤：' + esc(info.error) + '</div>';
    else html += '<div class="unrecorded-note">本局尚未輸入結果' + (h.initialHands && h.initialHands.length ? '（已有的逐巡牌譜仍可作賽後復盤）' : '') + '。按「輸入本局結果」補上。</div>';
    return html + '</article>';
  }
  function renderRecord(){
    var game = activeGame();
    if (!game){
      $('#recordEmpty').hidden = false;
      $('#recordContent').hidden = true;
      return;
    }
    $('#recordEmpty').hidden = true;
    $('#recordContent').hidden = false;
    $('#recordTitle').textContent = game.title || '未命名牌譜';
    $('#recordMeta').textContent = fmtDate(game.date) + ' · ' + game.players.join(' / ');
    var sc = scoreOf(game);
    $('#recordSummary').innerHTML = finalSummaryHtml(game, sc);
    $('#recordRounds').innerHTML = (game.hands && game.hands.length)
      ? game.hands.map(function(_, i){ return recordRoundHtml(game, sc, i); }).join('')
      : '<div class="empty">還沒有任何一局。按右上的「新增一局」開始記錄。<br>也可以先按「修改對局」設定日期、玩家名稱及規則。</div>';
    $('#btnRecordOpenReview').hidden = !gameHasTiles(game);
  }

  /* ---------------------------------------------------------- hand editor */
  function playerSelect(id, game, selected, emptyLabel){
    var html = '<select id="' + id + '">';
    if (emptyLabel != null) html += '<option value="">' + esc(emptyLabel) + '</option>';
    for (var i = 0; i < game.players.length; i++){
      html += '<option value="' + i + '"' + ((selected != null && Number(selected) === i) ? ' selected' : '') + '>' + esc(playerName(game, i)) + '</option>';
    }
    return html + '</select>';
  }
  function handFormHtml(game, d){
    var i;
    var html = '<div class="form-grid two">'
      + '<label class="field">局數標籤<input id="hLabel" type="text" maxlength="24" value="' + esc(d.label) + '"></label>'
      + '<label class="field">類型<select id="hType">'
      + '<option value="win"' + (d.type === 'win' ? ' selected' : '') + '>和了</option>'
      + '<option value="draw"' + (d.type === 'draw' ? ' selected' : '') + '>流局</option>'
      + '<option value="chombo"' + (d.type === 'chombo' ? ' selected' : '') + '>錯和</option>'
      + '</select></label></div>'
      + '<div class="form-grid three">'
      + '<label class="field">莊家' + playerSelect('hDealer', game, d.dealer) + '</label>'
      + '<label class="field">本場<input id="hHonba" type="number" inputmode="numeric" min="0" max="99" value="' + d.honba + '"></label>'
      + '<label class="field">供託（本局開始時）<input id="hSticks" type="number" inputmode="numeric" min="0" max="99" value="' + d.sticks + '"></label>'
      + '</div>'
      + '<div class="field"><div class="field-label">本局立直者（每人扣 1,000 點，立直棒加入供託）</div><div class="check-chips">';
    for (i = 0; i < game.players.length; i++){
      html += '<label class="check-chip"><input type="checkbox" data-h-riichi="' + i + '"' + (d.riichiPlayers.indexOf(i) >= 0 ? ' checked' : '') + '>' + esc(playerName(game, i)) + '</label>';
    }
    html += '</div></div>';
    html += '<div id="hWinFields" class="conditional">'
      + '<div class="form-grid three"><label class="field">和牌者' + playerSelect('hWinner', game, d.winner) + '</label>'
      + '<label class="field">和牌方式<select id="hMode"><option value="tsumo"' + (d.mode === 'tsumo' ? ' selected' : '') + '>自摸</option><option value="ron"' + (d.mode === 'ron' ? ' selected' : '') + '>榮和</option></select></label>'
      + '<label class="field">放銃者（榮和）' + playerSelect('hDiscarder', game, d.discarder, '請選擇') + '</label></div>'
      + '<div class="form-grid three"><label class="field">番數<input id="hHan" type="number" inputmode="numeric" min="1" max="26" value="' + d.han + '"></label>'
      + '<label class="field">符數<select id="hFu">' + E.FU_OPTIONS.map(function(f){ return '<option value="' + f + '"' + (Number(d.fu) === f ? ' selected' : '') + '>' + f + ' 符</option>'; }).join('') + '</select></label>'
      + '<label class="field">役滿倍數<input id="hYakuman" type="number" inputmode="numeric" min="0" max="20" value="' + d.yakuman + '"></label></div>'
      + '<label class="field">役（選填，以逗號或頓號分隔）<input id="hYaku" type="text" maxlength="200" value="' + esc(d.yaku) + '" placeholder="立直、自摸、平和…"></label>'
      + '<p class="fine">役滿倍數大於 0 時，番數與符數會按役滿計算。規則跟隨對局設定：切上滿貫、數え役滿。</p>'
      + '</div>';
    html += '<div id="hDrawFields" class="conditional" hidden><div class="field"><div class="field-label">聽牌者（全部不選＝全員未聽；全選＝全員聽牌）</div><div class="check-chips">';
    for (i = 0; i < game.players.length; i++){
      html += '<label class="check-chip"><input type="checkbox" data-h-tenpai="' + i + '"' + (d.tenpai.indexOf(i) >= 0 ? ' checked' : '') + '>' + esc(playerName(game, i)) + '</label>';
    }
    html += '</div></div></div>';
    html += '<div id="hChomboFields" class="conditional" hidden><div class="field"><div class="field-label">犯規玩家</div>' + playerSelect('hOffender', game, d.offender) + '</div>'
      + '<p class="fine">錯和罰符 12,000 點，由其餘三家均分；本局立直棒退還給立直者。之前的供託會保留在桌上。</p></div>';
    html += '<p class="fine">儲存後會按莊家、本場、供託、立直者及結果重算本局，並由本局起重算之後所有局數的點數。新增一局時會自動帶入上一局完結後的供託，其後仍可自行修改。</p>';
    html += '<p class="message error" id="handFormMessage" role="alert"></p>';
    return html;
  }
  function handFormDefaults(game, hand, index, sc){
    var s = hand && hand.settlement ? hand.settlement : null;
    var prev = index == null && sc && sc.hands.length ? sc.hands[sc.hands.length - 1] : null;
    var prevHand = index == null && game.hands.length ? game.hands[game.hands.length - 1] : null;
    var d = {
      label: hand ? (hand.label || ('第 ' + (index + 1) + ' 局')) : ('第 ' + (game.hands.length + 1) + ' 局'),
      type: s ? s.type : 'win',
      dealer: hand && hand.dealer != null ? (Number(hand.dealer) || 0) : (prevHand ? (Number(prevHand.dealer) || 0) : 0),
      honba: hand ? (Number(hand.honba) || 0) : (prevHand ? (Number(prevHand.honba) || 0) : 0),
      sticks: hand ? (Number(hand.riichiSticks) || 0) : (prev ? prev.potAfter : 0),
      riichiPlayers: s && s.riichiPlayers ? s.riichiPlayers.slice() : [],
      winner: s && s.winner != null ? s.winner : 0,
      mode: s && s.mode ? s.mode : 'tsumo',
      discarder: s && s.discarder != null ? s.discarder : null,
      han: s && s.han != null ? s.han : 1,
      fu: s && s.fu != null ? s.fu : 30,
      yakuman: s && s.yakuman ? s.yakuman : 0,
      yaku: s && s.yaku && s.yaku.length ? s.yaku.join('、') : '',
      tenpai: s && s.tenpai ? s.tenpai.slice() : [],
      offender: s && s.offender != null ? s.offender : 0
    };
    if (d.mode === 'ron' && d.discarder == null){
      for (var i = 0; i < 4; i++){ if (i !== d.winner){ d.discarder = i; break; } }
    }
    return d;
  }
  function syncHandMode(){
    var m = $('#hMode'), s = $('#hDiscarder');
    if (!m || !s) return;
    if (m.value === 'tsumo'){
      if (s.value !== '') s.dataset.last = s.value;
      s.value = '';
      s.disabled = true;
    } else {
      s.disabled = false;
      if (s.value === '') s.value = s.dataset.last || '';
      if (s.value === ''){
        var winner = Number($('#hWinner').value);
        for (var i = 0; i < 4; i++){ if (i !== winner){ s.value = String(i); break; } }
      }
    }
  }
  function toggleHandFields(){
    var typeEl = $('#hType');
    if (!typeEl) return;
    var t = typeEl.value;
    if ($('#hWinFields')) $('#hWinFields').hidden = t !== 'win';
    if ($('#hDrawFields')) $('#hDrawFields').hidden = t !== 'draw';
    if ($('#hChomboFields')) $('#hChomboFields').hidden = t !== 'chombo';
    syncHandMode();
  }
  function closeHandEditor(){
    $('#handDialog').hidden = true;
    handEditor = null;
    var any = ($('#gameDialog') && !$('#gameDialog').hidden);
    document.body.classList.toggle('dialog-open', !!any);
  }
  function openHandEditor(index){
    var game = activeGame();
    if (!game) return;
    var hand = index == null ? null : game.hands[index];
    if (index != null && !hand) return;
    handEditor = { index: index == null ? null : index };
    var d = handFormDefaults(game, hand, index, scoreOf(game));
    $('#handDialogTitle').textContent = index == null ? '新增一局' : '修改本局';
    $('#handForm').innerHTML = handFormHtml(game, d);
    $('#handDialog').hidden = false;
    document.body.classList.add('dialog-open');
    toggleHandFields();
    var first = $('#hLabel');
    if (first) first.focus();
  }
  function saveHandEditor(){
    var game = activeGame();
    if (!game || !handEditor) return;
    function fail(msg){
      var el = $('#handFormMessage');
      if (el) el.textContent = msg;
    }
    var label = String(($('#hLabel') || {}).value || '').trim().slice(0, 24) || ('第 ' + ((handEditor.index == null ? game.hands.length : handEditor.index) + 1) + ' 局');
    var type = $('#hType').value;
    var dealer = parseInt($('#hDealer').value, 10);
    var honba = parseInt($('#hHonba').value, 10);
    var sticks = parseInt($('#hSticks').value, 10);
    if (!(dealer >= 0 && dealer < 4)) return fail('請選擇莊家。');
    if (!isFinite(honba) || honba < 0) return fail('本場需為 0 或以上。');
    if (!isFinite(sticks) || sticks < 0) return fail('供託需為 0 或以上。');
    var riichiPlayers = $$('#handForm [data-h-riichi]:checked').map(function(el){ return Number(el.getAttribute('data-h-riichi')); });
    var raw = { type:type, riichiPlayers:riichiPlayers };
    if (type === 'win'){
      var winner = parseInt($('#hWinner').value, 10);
      var mode = $('#hMode').value;
      if (!(winner >= 0 && winner < 4)) return fail('請選擇和牌者。');
      if (mode !== 'tsumo' && mode !== 'ron') return fail('和牌方式有誤。');
      var discarder = null;
      if (mode === 'ron'){
        if ($('#hDiscarder').value === '') return fail('榮和需要選擇放銃者。');
        discarder = parseInt($('#hDiscarder').value, 10);
        if (!(discarder >= 0 && discarder < 4)) return fail('放銃者設定有誤。');
        if (discarder === winner) return fail('放銃者不能與和了者相同。');
      }
      var yak = parseInt($('#hYakuman').value, 10);
      if (!isFinite(yak) || yak < 0 || yak > 20) return fail('役滿倍數需為 0 至 20。');
      var han = parseInt($('#hHan').value, 10);
      var fu = parseInt($('#hFu').value, 10);
      if (yak === 0){
        if (!(han >= 1 && han <= 26)) return fail('番數需為 1–26。');
        if (E.FU_OPTIONS.indexOf(fu) < 0) return fail('請選擇有效符數。');
      }
      raw.winner = winner; raw.mode = mode; raw.discarder = mode === 'ron' ? discarder : null;
      raw.yakuman = yak;
      raw.han = yak > 0 ? 13 * yak : han;
      raw.fu = yak > 0 ? 30 : fu;
      var yakuText = String(($('#hYaku') || {}).value || '').trim();
      raw.yaku = yakuText ? yakuText.split(/[、,，\/／;；\n]+/).map(function(x){ return x.trim(); }).filter(Boolean) : [];
    } else if (type === 'draw'){
      raw.tenpai = $$('#handForm [data-h-tenpai]:checked').map(function(el){ return Number(el.getAttribute('data-h-tenpai')); });
    } else if (type === 'chombo'){
      var offender = parseInt($('#hOffender').value, 10);
      if (!(offender >= 0 && offender < 4)) return fail('請選擇犯規玩家。');
      raw.offender = offender;
    } else return fail('類型有誤。');
    var settlement;
    try { settlement = E.normalizeSettlement(raw, handEditor.index == null ? {} : (game.hands[handEditor.index] || {})); }
    catch(err){ return fail(err.message); }
    var wasNew = handEditor.index == null;
    if (wasNew){
      game.hands = game.hands || [];
      game.hands.push({ label: label, dealer: dealer, honba: honba, riichiSticks: sticks, settlement: settlement });
    } else {
      var hand = game.hands[handEditor.index];
      hand.label = label; hand.dealer = dealer; hand.honba = honba; hand.riichiSticks = sticks; hand.settlement = settlement;
    }
    touchLibrary();
    closeHandEditor();
    renderRecord();
    toast(wasNew ? '已新增一局，分數已重算' : '已更新本局，之後分數已重算');
  }
  function deleteHandRecord(index){
    var game = activeGame();
    if (!game) return;
    var hand = game.hands[index];
    if (!hand) return;
    var extra = hand.initialHands && hand.initialHands.length ? '（包括該局逐巡牌譜）' : '';
    if (!window.confirm('刪除「' + (hand.label || ('第 ' + (index + 1) + ' 局')) + '」' + extra + '？此操作無法復原。')) return;
    game.hands.splice(index, 1);
    touchLibrary();
    renderRecord();
    toast('已刪除本局，之後分數已重算');
  }

  /* ---------------------------------------------------------- game editor */
  function closeGameEditor(){
    $('#gameDialog').hidden = true;
    gameEditor = null;
    var any = ($('#handDialog') && !$('#handDialog').hidden);
    document.body.classList.toggle('dialog-open', !!any);
  }
  function openGameEditor(isNew){
    var game = isNew ? null : activeGame();
    if (!isNew && !game) return;
    gameEditor = { id: game ? game.id : null };
    var dt = game && game.date ? new Date(game.date) : new Date();
    var dateVal = isNaN(dt.getTime()) ? roundInputValue(new Date()) : roundInputValue(dt);
    var names = game ? game.players.slice() : ['', '', '', ''];
    var html = '<label class="field">對局名稱<input id="gTitle" type="text" maxlength="60" value="' + esc(game ? (game.title || '') : '') + '" placeholder="例如：朋友場 12/23"></label>'
      + '<label class="field">日期與時間<input id="gDate" type="datetime-local" value="' + esc(dateVal) + '"></label>'
      + '<div class="field"><div class="field-label">玩家（東家 → 北家）</div><div class="form-grid two">';
    for (var i = 0; i < 4; i++){
      html += '<label>玩家 ' + (i + 1) + '<input type="text" maxlength="32" data-g-name="' + i + '" value="' + esc(names[i] || '') + '" placeholder="玩家' + (i + 1) + '"></label>';
    }
    html += '</div></div>'
      + '<label class="field">起始點數<input id="gStart" type="number" inputmode="numeric" min="1" step="1000" value="' + (game && Number(game.startScore) > 0 ? Number(game.startScore) : 25000) + '"></label>'
      + '<div class="toggle-list">'
      + '<label class="rule-toggle"><input id="gKiriage" type="checkbox"' + (!game || game.kiriage !== false ? ' checked' : '') + '><span><b>切上滿貫</b><small>4 番 30 符、3 番 60 符以滿貫計算。</small></span></label>'
      + '<label class="rule-toggle"><input id="gKazoe" type="checkbox"' + (game && game.kazoeYakuman === true ? ' checked' : '') + '><span><b>數え役滿</b><small>13 番以上按役滿結算。</small></span></label>'
      + '</div>'
      + '<p class="fine">' + (game ? '修改名稱、日期、玩家或規則後，所有已記錄局數會按新資料重算。' : '建立後可逐局輸入和了／流局／錯和；沒有逐巡牌譜也可以使用，資料同樣只存在此瀏覽器的 localStorage。') + '</p>'
      + '<p class="message error" id="gameFormMessage" role="alert"></p>';
    $('#gameDialogTitle').textContent = game ? '修改對局資料' : '新增對局記錄';
    $('#gameSave').textContent = game ? '儲存並重算' : '建立並開始記錄';
    $('#gameForm').innerHTML = html;
    $('#gameDialog').hidden = false;
    document.body.classList.add('dialog-open');
    var first = $('#gTitle');
    if (first) first.focus();
  }
  function saveGameEditor(){
    if (!gameEditor) return;
    function fail(msg){
      var el = $('#gameFormMessage');
      if (el) el.textContent = msg;
    }
    var isEdit = !!gameEditor.id;
    var game = isEdit ? findGame(gameEditor.id) : null;
    if (isEdit && !game) return;
    var title = String(($('#gTitle') || {}).value || '').trim() || '未命名對局';
    var dateRaw = $('#gDate').value;
    var dt = dateRaw ? new Date(dateRaw) : new Date();
    if (isNaN(dt.getTime())) return fail('日期時間格式有誤。');
    var names = $$('#gameForm [data-g-name]').map(function(inp, i){ return String(inp.value || '').trim().slice(0, 32) || ('玩家' + (i + 1)); });
    var start = parseInt($('#gStart').value, 10);
    if (!isFinite(start) || start <= 0) return fail('起始點數需為正整數。');
    var kiriage = $('#gKiriage').checked, kazoe = $('#gKazoe').checked;
    if (isEdit){
      game.title = title; game.date = dt.toISOString(); game.players = names;
      game.startScore = start; game.kiriage = kiriage; game.kazoeYakuman = kazoe;
      touchLibrary();
      closeGameEditor();
      if (currentView === 'review') renderReview(); else renderRecord();
      toast('已更新對局資料，分數已重算');
    } else {
      var g = E.normalizeGame({ id: nowId(), title: title, date: dt.toISOString(), source: '本地記錄', players: names, hands: [], startScore: start, kiriage: kiriage, kazoeYakuman: kazoe });
      library.games.unshift(g);
      activeGameId = g.id;
      touchLibrary();
      closeGameEditor();
      showView('record');
      toast('已建立對局，按「新增一局」開始記錄');
    }
  }

  /* --------------------------------------------------------------- views */
  function showView(name){
    if ((name === 'review' || name === 'record') && !activeGame()) name = 'library';
    currentView = name;
    var navName = name === 'record' ? 'library' : name;
    $$('#mainNav button').forEach(function(b){ b.classList.toggle('active', b.dataset.view === navName); });
    $$('.view').forEach(function(v){ v.classList.toggle('active', v.id === 'view-' + name); });
    if (name === 'library') renderLibrary();
    else if (name === 'review') renderReview();
    else if (name === 'record') renderRecord();
    else if (name === 'import') renderImport();
    window.scrollTo(0,0);
  }
  function activeGame(){
    if (!activeGameId) return null;
    return library.games.filter(function(g){ return g.id === activeGameId; })[0] || null;
  }

  function renderLibrary(){
    var list = $('#libraryList');
    var totalHands = library.games.reduce(function(n,g){ return n + ((g.hands && g.hands.length) || 0); }, 0);
    $('#libraryMeta').textContent = library.games.length + ' 份牌譜 · ' + totalHands + ' 局';
    $('#libraryEmpty').hidden = library.games.length > 0;
    list.innerHTML = library.games.map(function(g){
      var rv;
      try { rv = reviewOf(g); } catch(e){ rv = []; }
      var decisions = rv.reduce(function(n,h){ return n + (h.decisions || []).length; }, 0);
      var scored = false;
      try { scored = scoreOf(g).hasScoring; } catch(e2){ scored = false; }
      var replayable = gameHasTiles(g);
      return '<article class="game-ticket" data-gid="' + esc(g.id) + '" tabindex="0" role="button">'
        + '<button class="ticket-delete" data-delete-gid="' + esc(g.id) + '" type="button">刪除</button>'
        + '<div class="ticket-top"><span>' + esc(fmtDate(g.date)) + '</span><span>·</span><span>' + esc(g.source || '本地牌譜') + '</span></div>'
        + '<div class="ticket-title">' + esc(g.title || '未命名牌譜') + '</div>'
        + '<div class="ticket-people">' + g.players.map(function(n){ return '<span class="person-pill">' + esc(n) + '</span>'; }).join('') + '</div>'
        + '<div class="ticket-stats"><span><b>' + (g.hands || []).length + '</b> 局</span>'
        + (scored ? '<span class="ticket-scored">已記分</span>' : '')
        + (decisions ? '<span><b>' + decisions + '</b> 個決策</span>' : '')
        + '<span class="ticket-open">' + (replayable ? '開始復盤 →' : '查看對局詳情 →') + '</span>'
        + '<button class="ticket-record" data-record-gid="' + esc(g.id) + '" type="button">記錄／改局</button></div>'
        + '</article>';
    }).join('');
  }

  function upsertSample(){
    var existing = library.games.filter(function(g){ return g.id === window.REVIEW_SAMPLE.id; })[0];
    if (existing) return existing;
    var copy = clone(window.REVIEW_SAMPLE);
    library.games.unshift(copy);
    touchLibrary();
    return copy;
  }

  function renderImport(){
    // Keep textarea contents when switching tabs; fill only if empty and first time isn't required.
  }

  function openReview(id, handIndex){
    activeGameId = id;
    activeHandIndex = handIndex || 0;
    playerFilter = 'all';
    showView('review');
  }
  function openRecord(id){
    activeGameId = id;
    showView('record');
  }
  function openGame(id){
    var g = findGame(id);
    if (!g) return;
    if (gameHasTiles(g)) openReview(id); else openRecord(id);
  }

  function renderReview(){
    var game = activeGame();
    if (!game){
      $('#reviewEmpty').hidden = false;
      $('#reviewContent').hidden = true;
      return;
    }
    $('#reviewEmpty').hidden = true;
    $('#reviewContent').hidden = false;
    var rv;
    try { rv = reviewOf(game); }
    catch(e){
      $('#reviewTitle').textContent = game.title || '未命名牌譜';
      $('#reviewMeta').textContent = '牌譜資料有錯誤';
      $('#reviewBody').innerHTML = '<div class="error-box">' + esc(e.message) + '</div>';
      $('#handTabs').innerHTML = '';
      if ($('#reviewScoreStrip')) $('#reviewScoreStrip').innerHTML = '';
      return;
    }
    $('#reviewTitle').textContent = game.title || '未命名牌譜';
    $('#reviewMeta').textContent = fmtDate(game.date) + ' · ' + game.players.join(' / ');
    var allD = gameDecisions(game).filter(function(d){ return d.type === 'discard'; });
    var allBest = allD.filter(function(d){ return d.verdict === '最佳'; }).length;
    var allImprove = allD.filter(function(d){ return d.verdict === '可改善'; }).length;
    $('#reviewTotals').innerHTML = ''
      + '<div class="mini-stat"><span>局數</span><b>' + rv.length + '</b></div>'
      + '<div class="mini-stat"><span>捨牌檢討</span><b>' + allD.length + '</b></div>'
      + '<div class="mini-stat"><span>效率首選</span><b class="good">' + (allD.length ? Math.round(allBest / allD.length * 100) + '%' : '—') + '</b></div>'
      + '<div class="mini-stat"><span>可改善</span><b class="warn">' + allImprove + '</b></div>';

    var sc = scoreOf(game);
    if ($('#reviewScoreStrip')){
      if (sc.hasScoring){
        var rk = rankedPlayers(sc.finalScores);
        $('#reviewScoreStrip').innerHTML = '<div class="review-score-strip"><span class="rss-label">已記分</span>'
          + rk.order.map(function(pi){
              return '<span class="rss-item' + (rk.ranks[pi] === 1 ? ' top' : '') + '"><b>' + esc(playerName(game, pi)) + '</b><span>' + fmtNum(sc.finalScores[pi]) + '</span></span>';
            }).join('')
          + '<span class="rss-pot">桌上供託 ' + sc.pot + ' 本</span></div>';
      } else {
        $('#reviewScoreStrip').innerHTML = '';
      }
    }
    if (!rv.length){
      $('#handTabs').innerHTML = '';
      $('#reviewBody').innerHTML = '<div class="empty">這份對局還沒有任何一局記錄。<br>可按「記錄／改局」新增一局，像計分機一樣先輸入和了／流局／錯和。</div>';
      return;
    }
    $('#handTabs').innerHTML = rv.map(function(h, i){
      var ds = summaryFor(h);
      var info = sc.hands[i];
      var sub = '';
      if (info && info.recorded){
        if (info.type === 'win') sub = playerName(game, info.settlement.winner) + (info.settlement.mode === 'tsumo' ? ' 自摸' : ' 榮和');
        else if (info.type === 'draw') sub = '流局';
        else sub = '錯和';
      }
      if (ds.discardCount) sub += (sub ? ' · ' : '') + ds.discardCount + ' 捨牌檢討';
      if (!sub) sub = game.players[h.dealer] + '莊';
      return '<button type="button" class="hand-tab' + (i === activeHandIndex ? ' active' : '') + '" data-hand="' + i + '">' + esc(h.label)
        + '<small>' + esc(sub) + '</small></button>';
    }).join('');
    if (activeHandIndex >= rv.length) activeHandIndex = 0;
    var h = rv[activeHandIndex];
    $('#reviewBody').innerHTML = renderHand(game, h);
  }

  function renderHand(game, h){
    var sum = summaryFor(h);
    var dealer = h.dealer;
    var ds = h.decisions || [];
    var filtered = ds.filter(function(d){ return playerFilter === 'all' || String(d.player) === String(playerFilter); });
    var score = null;
    try { score = E.scoreGame(game).hands[h.index]; } catch(scoreErr){ score = null; }
    var hasScoreCard = !!(score && score.recorded);
    var html = '<div class="review-hand-head"><h3>' + esc(h.label) + '</h3>'
      + '<span class="pill">莊 ' + esc(playerName(game, dealer)) + '</span>'
      + '<span class="pill">本場 ' + h.honba + '</span>'
      + '<span class="pill">供託 ' + h.riichiSticks + '</span>'
      + (sum.discardCount ? '<span class="pill">' + sum.discardCount + ' 個捨牌檢討</span>' : '')
      + (sum.callCount ? '<span class="pill">' + sum.callCount + ' 個鳴牌檢討</span>' : '')
      + (h.summaryOnly ? '<span class="pill warn">只有結果記錄</span>' : '')
      + '</div>'
      + (h.error ? '<div class="error-box">重播錯誤：' + esc(h.error) + '</div>' : '');
    if (h.summaryOnly){
      html += hasScoreCard ? scoringDetailHtml(game, score) : '<div class="empty">本局只有牌譜摘要，沒有可用的結果記錄。</div>';
      html += '<p class="review-hand-note">此局只輸入了結果，沒有逐巡手牌及摸打事件，所以沒有捨牌檢討。</p>';
      html += '<div class="action-row"><button class="btn small" type="button" data-open-record="' + esc(game.id) + '">到「各局記錄」修改本局</button></div>';
      return html;
    }
    var dora = (h.doraIndicators || []).map(function(t){ return tileHtml(t, 'mini'); }).join('') || '<span class="muted">—</span>';
    var doraTiles = (h.doraTiles || []).map(function(t){ return tileHtml(t, 'mini'); }).join('') || '<span class="muted">—</span>';
    html += '<div class="dora-line"><b>寶牌指示牌</b>' + dora + '<span>→ 寶牌</span>' + doraTiles + '</div>';
    if (hasScoreCard){
      html += scoringDetailHtml(game, score);
    } else if (h.finalState && h.finalState.result){
      var r = h.finalState.result;
      html += '<div class="result-line">和了：' + esc(playerName(game, r.player)) + (r.from == null ? '（自摸' : '（榮和，放銃 ' + esc(playerName(game, r.from))) + (r.tile != null ? ' ' + E.tileDisplay(r.tile) : '') + '）</div>';
    } else {
      html += '<div class="result-line" style="color:var(--muted)">本局沒有和牌記錄（可用於流局或未完成的牌譜）</div>';
    }
    if (!hasScoreCard){
      html += '<p class="review-hand-note">此局尚未記分；可按右上「記錄／改局」補上和了／流局／錯和的結果。</p>';
    }
    html += '<p class="review-hand-note">賽後四家手牌已公開作答案對照；下面的效率／危險度評分只使用當事人當時可見的資訊。</p>';
    html += '<div class="players-grid">';
    for (var i=0; i<4; i++){
      var fs = h.finalState || {tiles:[[],[],[],[]],rivers:[[],[],[],[]],melds:[[],[],[],[]],riichi:[false,false,false,false]};
      var tiles = fs.tiles[i] || [];
      var isWinner = h.finalState && h.finalState.result && h.finalState.result.player === i;
      html += '<article class="player-card' + (isWinner ? ' is-winner' : '') + '">'
        + '<div class="pc-head"><span class="pc-wind">' + seatWind(i, dealer) + '</span><span class="pc-name">' + esc(playerName(game, i)) + '</span>'
        + (i === dealer ? '<span class="pill good">親</span>' : '')
        + (fs.riichi && fs.riichi[i] ? '<span class="pill riichi">立直</span>' : '')
        + ((fs.melds && fs.melds[i] && fs.melds[i].length) ? '<span class="pill warn">副露 ' + fs.melds[i].length + '</span>' : '')
        + (isWinner ? '<span class="pill good">和了</span>' : '')
        + '</div>'
        + '<div class="pc-block">手牌（賽後公開）</div><div class="tile-row">' + tilesHtml(tiles, '', false) + '</div>';
      if (fs.melds && fs.melds[i] && fs.melds[i].length){
        html += '<div class="pc-block">副露</div><div class="meld-line">' + fs.melds[i].map(function(m){
          return '<span class="meld-label">' + esc(callName(m.type)) + '</span>' + tilesHtml(E.parseTiles(m.tiles), 'mini');
        }).join('<br>') + '</div>';
      }
      html += '<div class="pc-block">牌河</div><div class="tile-row river">' + ((fs.rivers && fs.rivers[i] && fs.rivers[i].length) ? tilesHtml(fs.rivers[i], 'mini') : '<span class="muted">—</span>') + '</div>'
        + '</article>';
    }
    html += '</div>';

    html += '<section class="review-section"><h3>本局分析</h3><div class="summary-panel"><div class="summary-copy">'
      + '捨牌檢討 <b>' + sum.discardCount + '</b> 手 · 效率首選 <b>' + sum.best + '</b> · 可接受 <b>' + sum.ok + '</b> · 可改善 <b>' + sum.improve + '</b>'
      + (sum.callCount ? ' · 鳴牌 ' + sum.callCount + ' 次' : '')
      + '</div><p class="analysis-note">「最佳」代表實際捨牌符合效率首選或明確的防守首選；「可接受」代表方向合理但有取捨；「可改善」代表向聽較慢或有效牌明顯較少。這些是資訊集下的客觀指標，不是讀心。</p></div></section>';

    html += '<section class="review-section"><h3>決策時間線</h3>';
    if (!ds.length){
      html += '<div class="empty">這局未記錄任何捨牌或鳴牌事件。</div></section>';
      return html;
    }
    html += '<div class="filters"><button class="filter-btn' + (playerFilter === 'all' ? ' active' : '') + '" data-filter-player="all" type="button">全部玩家</button>';
    game.players.forEach(function(n, i){
      html += '<button class="filter-btn' + (String(playerFilter) === String(i) ? ' active' : '') + '" data-filter-player="' + i + '" type="button">' + esc(n) + '（' + seatWind(i, dealer) + '）</button>';
    });
    html += '</div>';
    if (!filtered.length){
      html += '<div class="empty">這個玩家在本局沒有被記錄的決策。</div>';
    } else {
      html += '<div class="decision-list">' + filtered.map(function(d){ return renderDecision(game, h, d); }).join('') + '</div>';
    }
    html += '</section>';
    return html;
  }

  function renderDecision(game, h, d){
    var title, facts, body;
    if (d.type === 'discard'){
      title = '第 ' + (d.eventIndex + 1) + ' 事件 · ' + playerName(game, d.player) + '（' + seatWind(d.player, h.dealer) + '家）打 ' + E.tileDisplay(d.actual);
      facts = '<span>實際：<b>' + d.actualCandidate.shanten + ' 向聽</b> · <b>' + d.actualCandidate.ukeire + ' 張</b>有效 · 危險度 <b>' + d.actualCandidate.dangerLabel + '</b></span>';
      var best = d.best;
      var actual = d.actualCandidate;
      var safe = d.safest;
      var candList = d.candidates.slice(0, 5);
      if (!candList.some(function(c){ return c.tile === actual.tile; })) candList.push(actual);
      if (!candList.some(function(c){ return c.tile === safe.tile; })) candList.push(safe);
      var rows = candList.map(function(c){
        var tags = '';
        if (c.tile === best.tile) tags += '<span class="tag">效率首選</span>';
        if (c.tile === safe.tile) tags += '<span class="tag">安全首選</span>';
        if (c.tile === actual.tile) tags += '<span class="tag">實際</span>';
        return '<tr class="' + (c.tile === actual.tile ? 'actual ' : '') + (c.tile === best.tile ? 'best' : '') + '"><td>' + tileHtml(c.tile, 'mini') + tags + '</td><td>' + c.shanten + '</td><td>' + c.ukeire + ' 張（' + c.ukeireTypes + ' 種）</td><td>' + esc(c.dangerLabel) + '</td></tr>';
      }).join('');
      body = '<div class="decision-hand">當時手牌（摸牌後）' + tilesHtml(d.handBefore) + '</div>'
        + '<div class="compare">'
        + '<div class="compare-box' + (d.verdict === '最佳' ? ' goodbox' : '') + '"><span>實際選擇</span><b>' + tileHtml(actual.tile, 'mini') + ' ' + actual.shanten + ' 向聽 · ' + actual.ukeire + ' 張</b><small>危險度 ' + esc(actual.dangerLabel) + (d.tsumogiri ? ' · 摸切' : '') + '</small></div>'
        + '<div class="compare-box goodbox"><span>效率首選</span><b>' + tileHtml(best.tile, 'mini') + ' ' + best.shanten + ' 向聽 · ' + best.ukeire + ' 張</b><small>危險度 ' + esc(best.dangerLabel) + '</small></div>'
        + '</div>'
        + '<table class="candidate-table"><thead><tr><th>候選捨牌</th><th>向聽</th><th>有效牌</th><th>危險度</th></tr></thead><tbody>' + rows + '</tbody></table>'
        + '<ul class="why-list">' + d.why.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    } else {
      var calledText = d.calledTile != null ? E.tileDisplay(d.calledTile) : E.displayTiles(d.tiles);
      title = '第 ' + (d.eventIndex + 1) + ' 事件 · ' + playerName(game, d.player) + '（' + seatWind(d.player, h.dealer) + '家）' + callName(d.call) + ' ' + calledText;
      facts = '<span>向聽 <b>' + d.shantenBefore + ' → ' + d.shantenAfter + '</b> · 有效牌 <b>' + d.ukeireBefore + ' → ' + d.ukeireAfter + ' 張</b></span>';
      body = '<div class="call-summary"><b>' + esc(playerName(game, d.player)) + ' ' + esc(callName(d.call)) + ' ' + esc(calledText) + '</b>（被鳴：' + esc(playerName(game, d.from)) + ' · 使用手牌：' + esc(E.displayTiles(d.ownTiles || [])) + '）</div>'
        + '<div class="compare">'
        + '<div class="compare-box"><span>鳴牌前</span><b>' + d.shantenBefore + ' 向聽 · ' + d.ukeireBefore + ' 張有效</b></div>'
        + '<div class="compare-box' + (d.verdict === '有助效率' ? ' goodbox' : ' badbox') + '"><span>鳴牌後</span><b>' + d.shantenAfter + ' 向聽 · ' + d.ukeireAfter + ' 張有效</b></div>'
        + '</div><ul class="why-list">' + d.why.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    }
    return '<details class="decision"><summary><span class="verdict ' + verdictClass(d.verdict) + '">' + esc(verdictLabel(d)) + '</span>'
      + '<span class="decision-title">' + esc(title) + '</span><span class="decision-facts">' + facts + '</span></summary>'
      + '<div class="decision-body">' + body + '</div></details>';
  }

  /* --------------------------------------------------------------- events */
  function isScoreAppGame(g){
    return !!(g && Array.isArray(g.names) && Array.isArray(g.rounds) && !Array.isArray(g.hands));
  }
  function scoreAppGamesFrom(obj){
    if (!obj) return null;
    if (Array.isArray(obj)) return (obj.length && obj.every(isScoreAppGame)) ? obj : null;
    if (Array.isArray(obj.games) && obj.games.length && obj.games.every(isScoreAppGame)) return obj.games;
    if (isScoreAppGame(obj)) return [obj];
    return null;
  }
  function convertScoreAppGame(src, index){
    var label = '計分機第 ' + (index + 1) + ' 場';
    if (src.names.length !== 4) throw new Error(label + '：目前只支援四人對局。');
    var hands = (src.rounds || []).map(function(r, ri){
      if (!r || typeof r !== 'object') throw new Error(label + ' 第 ' + (ri+1) + ' 局資料有誤。');
      var rp = [];
      if (Array.isArray(r.states)) r.states.forEach(function(st, i){ if (st === 'riichi') rp.push(i); });
      if (!rp.length && Array.isArray(r.refunds)) rp = r.refunds.slice();
      var sticksRaw = Number(r.sticks) || 0;
      var h = {
        label: r.label || ('第 ' + (ri+1) + ' 局'),
        dealer: Number(r.dealer) || 0,
        honba: Number(r.honba) || 0,
        riichiSticks: Math.max(0, sticksRaw - rp.length),
        settlement: null
      };
      if (r.t === 'win'){
        h.settlement = {
          type: 'win', winner: Number(r.winner) || 0,
          mode: r.mode === 'ron' ? 'ron' : 'tsumo',
          discarder: r.mode === 'ron' ? Number(r.discarder) : null,
          han: Number(r.han) || 1, fu: Number(r.fu) || 30, yakuman: Number(r.yakuman) || 0,
          riichiPlayers: rp
        };
      } else if (r.t === 'draw'){
        h.settlement = { type: 'draw', tenpai: Array.isArray(r.tenpai) ? r.tenpai.map(Number) : [], riichiPlayers: rp };
      } else if (r.t === 'chombo'){
        h.settlement = { type: 'chombo', offender: Number(r.offender) || 0, riichiPlayers: rp };
      } else {
        throw new Error(label + ' ' + (r.label || ('第 ' + (ri+1) + ' 局')) + ' 是舊版多人榮和記錄，復盤室的四人引擎暫不支援。');
      }
      return h;
    });
    return {
      id: 'score-app-' + (src.id || ('g' + index)),
      title: '計分機 · ' + src.names.join(' / '),
      date: src.date || new Date().toISOString(),
      source: '立直麻雀計分機',
      players: src.names.map(String),
      startScore: Number(src.start) > 0 ? Number(src.start) : 25000,
      kiriage: src.kiriage !== false,
      kazoeYakuman: src.kazoeYakuman === true,
      hands: hands
    };
  }
  function importFromScoreApp(){
    var raw = null;
    try { raw = window.localStorage.getItem('riichi-score-app-v1'); } catch(e){ raw = null; }
    if (!raw){
      message('找不到計分機的本機資料。計分機與復盤室需要在同一個網址（同一個 origin）開啟；或者到計分機匯出備份 JSON，再貼到上面的欄位。', 'error');
      return;
    }
    try {
      var st = JSON.parse(raw);
      var games = scoreAppGamesFrom(st) || [];
      if (!games.length){ message('計分機裏沒有已完成的對局記錄。', 'error'); return; }
      var fresh = games.filter(function(g){
        return !library.games.some(function(x){ return x.id === 'score-app-' + (g.id || ''); });
      });
      if (!fresh.length){ message('計分機的 ' + games.length + ' 場對局都已經在牌譜庫了。', 'ok'); return; }
      var added = addGamesFromObject({ games: fresh });
      message('已讀取計分機的 ' + added.length + ' 場對局（唯讀；不會改動計分機資料），並加入牌譜庫。', 'ok');
      if (added.length === 1) openRecord(added[0].id); else showView('library');
    } catch(e){
      message('讀取計分機對局失敗：' + e.message, 'error');
    }
  }
  function addGamesFromObject(obj){
    var candidates;
    var scoreApps = scoreAppGamesFrom(obj);
    if (scoreApps) candidates = scoreApps.map(convertScoreAppGame);
    else if (Array.isArray(obj)) candidates = obj;
    else if (obj && Array.isArray(obj.games)) candidates = obj.games;
    else if (obj && obj.players && Array.isArray(obj.hands)) candidates = [obj];
    else throw new Error('找不到 games 或單一牌譜（需要 players、hands）。');

    if (!candidates.length) throw new Error('沒有任何牌譜');
    var prepared = [];
    candidates.forEach(function(raw, idx){
      var g;
      try { g = E.normalizeGame(raw); }
      catch(e){ throw new Error('第 ' + (idx+1) + ' 份牌譜：' + e.message); }
      if (library.games.some(function(x){ return x.id === g.id; }) || prepared.some(function(x){ return x.id === g.id; })){
        g.id = g.id + '-' + Math.random().toString(36).slice(2,5);
      }
      var rv;
      try { rv = E.reviewGame(g); }
      catch(e){ throw new Error('「' + g.title + '」：' + e.message); }
      var err = rv.filter(function(h){ return h.error; })[0];
      if (err) throw new Error('「' + g.title + '」' + err.label + '：' + err.error);
      prepared.push(g);
    });
    prepared.forEach(function(g){ library.games.push(g); });
    touchLibrary();
    return prepared;
  }

  function message(text, kind){
    var el = $('#importMessage');
    el.textContent = text;
    el.className = 'message ' + (kind || '');
  }

  function importFromText(text){
    try {
      var obj;
      try { obj = JSON.parse(String(text || '')); }
      catch(parseError){ throw new Error('JSON 格式錯誤：' + parseError.message); }
      var added = addGamesFromObject(obj);
      message('已加入 ' + added.length + ' 份牌譜：' + added.map(function(g){ return g.title; }).join('、'), 'ok');
      if (added.length === 1) openGame(added[0].id);
      else showView('library');
    } catch(e){
      message('匯入失敗：' + e.message, 'error');
    }
  }

  function exportLibrary(){
    var data = JSON.stringify({version:1, games:library.games}, null, 2);
    var blob = new Blob([data], {type:'application/json'});
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'riichi-review-library.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1500);
    toast('已匯出牌譜庫');
  }

  function deleteGame(id){
    var g = library.games.filter(function(x){ return x.id === id; })[0];
    if (!g) return;
    if (!window.confirm('刪除「' + (g.title || '未命名牌譜') + '」？此操作無法復原。')) return;
    library.games = library.games.filter(function(x){ return x.id !== id; });
    delete reviewCache[id];
    if (activeGameId === id){ activeGameId = null; activeHandIndex = 0; if (currentView === 'review' || currentView === 'record') showView('library'); }
    saveLibrary(); renderLibrary(); toast('已刪除牌譜');
  }

  function showImportFromLibrary(){ showView('import'); if (!$('#importText').value) $('#importText').value = JSON.stringify(window.REVIEW_SAMPLE, null, 2); }

  function bind(){
    $('#mainNav').addEventListener('click', function(e){
      var b = e.target.closest('button[data-view]'); if (!b) return;
      if (b.dataset.view === 'review' && !activeGame()) { toast('請先到牌譜庫選擇一份牌譜'); showView('library'); return; }
      showView(b.dataset.view);
    });
    $('#btnLoadSample').addEventListener('click', function(){ var g = upsertSample(); openReview(g.id); });
    $('#btnGoImport').addEventListener('click', function(){ showView('import'); });
    $('#btnExportLibrary').addEventListener('click', exportLibrary);
    $('#btnNewRecord').addEventListener('click', function(){ openGameEditor(true); });
    $('#libraryList').addEventListener('click', function(e){
      var rec = e.target.closest('[data-record-gid]');
      if (rec){ e.stopPropagation(); openRecord(rec.dataset.recordGid); return; }
      var del = e.target.closest('[data-delete-gid]');
      if (del){ e.stopPropagation(); deleteGame(del.dataset.deleteGid); return; }
      var card = e.target.closest('[data-gid]');
      if (card) openGame(card.dataset.gid);
    });
    $('#libraryList').addEventListener('keydown', function(e){
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('[data-gid]');
      if (card && !e.target.closest('button')){ e.preventDefault(); openGame(card.dataset.gid); }
    });
    $('#btnBackLibrary').addEventListener('click', function(){ showView('library'); });
    $('#btnReviewRecord').addEventListener('click', function(){ if (activeGame()) openRecord(activeGameId); });
    $('#handTabs').addEventListener('click', function(e){
      var b = e.target.closest('[data-hand]'); if (!b) return;
      activeHandIndex = +b.dataset.hand; playerFilter = 'all'; renderReview();
    });
    $('#reviewBody').addEventListener('click', function(e){
      var b = e.target.closest('[data-filter-player]');
      if (b){ playerFilter = b.dataset.filterPlayer; renderReview(); return; }
      var rec = e.target.closest('[data-open-record]');
      if (rec){ openRecord(rec.dataset.openRecord); }
    });

    $('#btnRecordBack').addEventListener('click', function(){ showView('library'); });
    $('#btnRecordOpenReview').addEventListener('click', function(){ if (activeGame()) openReview(activeGameId); });
    $('#btnRecordEditGame').addEventListener('click', function(){ openGameEditor(false); });
    $('#btnAddHand').addEventListener('click', function(){ openHandEditor(null); });
    $('#recordRounds').addEventListener('click', function(e){
      var edit = e.target.closest('[data-edit-hand]');
      if (edit){ openHandEditor(Number(edit.dataset.editHand)); return; }
      var del = e.target.closest('[data-delete-hand]');
      if (del){ deleteHandRecord(Number(del.dataset.deleteHand)); }
    });

    $('#handDialogClose').addEventListener('click', closeHandEditor);
    $('#handDialogCancel').addEventListener('click', closeHandEditor);
    $('#handSave').addEventListener('click', saveHandEditor);
    $('#handDialog').addEventListener('click', function(e){ if (e.target === this) closeHandEditor(); });
    $('#handForm').addEventListener('change', function(e){
      var t = e.target;
      if (!t) return;
      if (t.id === 'hType') toggleHandFields();
      else if (t.id === 'hMode') syncHandMode();
      else if (t.id === 'hWinner' && $('#hMode').value === 'ron'){
        var s = $('#hDiscarder');
        if (s.value !== '' && s.value === t.value){
          var w = Number(t.value);
          for (var i = 0; i < 4; i++){ if (i !== w){ s.value = String(i); break; } }
        }
      }
    });
    $('#gameDialogClose').addEventListener('click', closeGameEditor);
    $('#gameDialogCancel').addEventListener('click', closeGameEditor);
    $('#gameSave').addEventListener('click', saveGameEditor);
    $('#gameDialog').addEventListener('click', function(e){ if (e.target === this) closeGameEditor(); });
    document.addEventListener('keydown', function(e){
      if (e.key !== 'Escape') return;
      if ($('#handDialog') && !$('#handDialog').hidden){ closeHandEditor(); return; }
      if ($('#gameDialog') && !$('#gameDialog').hidden) closeGameEditor();
    });

    $('#btnImportApply').addEventListener('click', function(){ importFromText($('#importText').value); });
    $('#btnImportSample').addEventListener('click', function(){ $('#importText').value = JSON.stringify(window.REVIEW_SAMPLE, null, 2); message('已填入範例 JSON；可按「驗證並加入」。', 'ok'); });
    $('#btnImportScoreApp').addEventListener('click', importFromScoreApp);
    $('#btnImportFile').addEventListener('click', function(){ $('#importFile').click(); });
    $('#importFile').addEventListener('change', function(){
      var f = this.files && this.files[0]; if (!f) return;
      var reader = new FileReader();
      reader.onload = function(){ $('#importText').value = String(reader.result || ''); message('已讀取檔案；按「驗證並加入」載入。', 'ok'); };
      reader.onerror = function(){ message('讀取檔案失敗。', 'error'); };
      reader.readAsText(f); this.value = '';
    });
  }

  bind();
  renderLibrary();

  if ('serviceWorker' in navigator){
    var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (secure) window.addEventListener('load', function(){ navigator.serviceWorker.register('./sw.js').catch(function(){}); });
  }
})();
