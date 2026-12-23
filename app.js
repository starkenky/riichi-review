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

  /* --------------------------------------------------------------- views */
  function showView(name){
    if (name === 'review' && !activeGame()) name = 'library';
    currentView = name;
    $$('#mainNav button').forEach(function(b){ b.classList.toggle('active', b.dataset.view === name); });
    $$('.view').forEach(function(v){ v.classList.toggle('active', v.id === 'view-' + name); });
    if (name === 'library') renderLibrary();
    else if (name === 'review') renderReview();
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
      return '<article class="game-ticket" data-gid="' + esc(g.id) + '" tabindex="0" role="button">'
        + '<button class="ticket-delete" data-delete-gid="' + esc(g.id) + '" type="button">刪除</button>'
        + '<div class="ticket-top"><span>' + esc(fmtDate(g.date)) + '</span><span>·</span><span>' + esc(g.source || '本地牌譜') + '</span></div>'
        + '<div class="ticket-title">' + esc(g.title || '未命名牌譜') + '</div>'
        + '<div class="ticket-people">' + g.players.map(function(n){ return '<span class="person-pill">' + esc(n) + '</span>'; }).join('') + '</div>'
        + '<div class="ticket-stats"><span><b>' + (g.hands || []).length + '</b> 局</span><span><b>' + decisions + '</b> 個決策</span><span>→ 開始復盤</span></div>'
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

    $('#handTabs').innerHTML = rv.map(function(h, i){
      var ds = summaryFor(h);
      return '<button type="button" class="hand-tab' + (i === activeHandIndex ? ' active' : '') + '" data-hand="' + i + '">' + esc(h.label)
        + '<small>' + esc(game.players[h.dealer]) + '莊 · ' + ds.discardCount + ' 捨牌檢討</small></button>';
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
    var dora = (h.doraIndicators || []).map(function(t){ return tileHtml(t, 'mini'); }).join('') || '<span class="muted">—</span>';
    var doraTiles = (h.doraTiles || []).map(function(t){ return tileHtml(t, 'mini'); }).join('') || '<span class="muted">—</span>';
    var html = '<div class="review-hand-head"><h3>' + esc(h.label) + '</h3>'
      + '<span class="pill">莊 ' + esc(playerName(game, dealer)) + '</span>'
      + '<span class="pill">本場 ' + h.honba + '</span>'
      + '<span class="pill">供託 ' + h.riichiSticks + '</span>'
      + '<span class="pill">' + sum.discardCount + ' 個捨牌檢討</span>'
      + (sum.callCount ? '<span class="pill">' + sum.callCount + ' 個鳴牌檢討</span>' : '')
      + '</div>'
      + (h.error ? '<div class="error-box">重播錯誤：' + esc(h.error) + '</div>' : '')
      + '<div class="dora-line"><b>寶牌指示牌</b>' + dora + '<span>→ 寶牌</span>' + doraTiles + '</div>';
    if (h.finalState && h.finalState.result){
      var r = h.finalState.result;
      html += '<div class="result-line">和了：' + esc(playerName(game, r.player)) + (r.from == null ? '（自摸' : '（榮和，放銃 ' + esc(playerName(game, r.from))) + (r.tile != null ? ' ' + E.tileDisplay(r.tile) : '') + '）</div>';
    } else {
      html += '<div class="result-line" style="color:var(--muted)">本局沒有和牌記錄（可用於流局或未完成的牌譜）</div>';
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
  function addGamesFromObject(obj){
    var candidates;
    if (Array.isArray(obj)) candidates = obj;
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
      if (added.length === 1) openReview(added[0].id);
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
    if (activeGameId === id){ activeGameId = null; activeHandIndex = 0; if (currentView === 'review') showView('library'); }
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
    $('#libraryList').addEventListener('click', function(e){
      var del = e.target.closest('[data-delete-gid]');
      if (del){ e.stopPropagation(); deleteGame(del.dataset.deleteGid); return; }
      var card = e.target.closest('[data-gid]');
      if (card) openReview(card.dataset.gid);
    });
    $('#libraryList').addEventListener('keydown', function(e){
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('[data-gid]');
      if (card && !e.target.closest('button')){ e.preventDefault(); openReview(card.dataset.gid); }
    });
    $('#btnBackLibrary').addEventListener('click', function(){ showView('library'); });
    $('#handTabs').addEventListener('click', function(e){
      var b = e.target.closest('[data-hand]'); if (!b) return;
      activeHandIndex = +b.dataset.hand; playerFilter = 'all'; renderReview();
    });
    $('#reviewBody').addEventListener('click', function(e){
      var b = e.target.closest('[data-filter-player]'); if (!b) return;
      playerFilter = b.dataset.filterPlayer; renderReview();
    });
    $('#btnImportApply').addEventListener('click', function(){ importFromText($('#importText').value); });
    $('#btnImportSample').addEventListener('click', function(){ $('#importText').value = JSON.stringify(window.REVIEW_SAMPLE, null, 2); message('已填入範例 JSON；可按「驗證並加入」。', 'ok'); });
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
