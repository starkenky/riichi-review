/* 四人連線牌譜記錄室 —— 大廳／摸打記錄／完整牌譜檢視。
 * 這個檔案只做 UI 及網絡；對局規則、權限及計分在 table-engine.js 及 server.js。 */
(function(){
  'use strict';
  var T = window.TableEngine, E = window.ReviewEngine, MT = window.MahjongTiles;
  var $ = function(sel, root){ return (root || document).querySelector(sel); };
  var $$ = function(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function fmt(n){ return Number(n || 0).toLocaleString('en-US'); }
  function signed(n){ var v = Number(n) || 0; return (v > 0 ? '+' : '') + fmt(v); }
  function countIn(list, tile){
    var idx = E.tileIndex(tile), n = 0;
    for (var i = 0; i < (list || []).length; i++) if (E.tileIndex(list[i]) === idx) n++;
    return n;
  }
  function uniqueTiles(list){
    var out = [];
    (list || []).forEach(function(t){
      var i = E.tileIndex(t);
      if (out.every(function(x){ return E.tileIndex(x) !== i; })) out.push(E.tileText(i));
    });
    return T.sortCodes(out);
  }

  /* ------------------------------------------------------------- state */
  var LS_ID = 'riichi-room-client-id', LS_NAME = 'riichi-room-name', LS_API = 'riichi-room-api';
  var DEFAULT_WORKER_API = 'https://riichi-review-room.riichi-review-room-7gyz.workers.dev';
  var LEGACY_WORKER_API = 'https://riichi-review-room.supreme-cupboard.workers.dev';
  var qs = new URLSearchParams(location.search);
  if (qs.get('api')) {
    try { localStorage.setItem(LS_API, qs.get('api').replace(/\/+$/, '')); } catch(e){}
  }
  var API_BASE = '';
  try { API_BASE = (localStorage.getItem(LS_API) || window.RIICHI_API_BASE || '').replace(/\/+$/, ''); } catch(e){ API_BASE = ''; }
  if (/(^|\.)github\.io$/i.test(location.hostname) && API_BASE === LEGACY_WORKER_API) {
    API_BASE = DEFAULT_WORKER_API;
    try { localStorage.setItem(LS_API, API_BASE); } catch(e){}
  }
  if (!API_BASE && /(^|\.)github\.io$/i.test(location.hostname)) API_BASE = DEFAULT_WORKER_API;
  var CLIENT_ID = '';
  try {
    CLIENT_ID = localStorage.getItem(LS_ID) || '';
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(CLIENT_ID)) {
      CLIENT_ID = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
      localStorage.setItem(LS_ID, CLIENT_ID);
    }
  } catch(e){ CLIENT_ID = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
  var S = {
    view: null, code: null, busy: false, lastHash: '', pollTimer: null, pollBusy: false,
    review: null, toastTimer: null, modalSeq: 0, ws: null, wsRetry: null,
    botTimer: null, botBusy: false, ai: null, aiFilter: 'all', aiPlayer: 'all'
  };
  var modalCancel = null;

  function api(path, body){
    var url = API_BASE + path;
    if (!API_BASE && /(^|\.)github\.io$/i.test(location.hostname)){
      return Promise.reject(new Error('這是靜態 GitHub Pages，沒有後端 API。請在自己電腦執行 node server.js，或到首頁「連線伺服器」設定已部署的 API URL。'));
    }
    var opts = body != null ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' }
                            : { cache: 'no-store' };
    return fetch(url, opts).catch(function(){ throw new Error('連不到對局伺服器。請確認 server.js 已啟動，或到主頁設定正確的 API URL。'); })
      .then(function(res){
        return res.text().then(function(text){
          var data;
          try { data = JSON.parse(text); } catch(e){ throw new Error('伺服器回應格式錯誤（請確認 API URL 是同一個 server.js）'); }
          if (!res.ok || data.ok === false){
            var err = new Error(data.error || ('伺服器錯誤 ' + res.status));
            err.data = data;
            throw err;
          }
          return data;
        });
      });
  }
  function toast(msg){
    var el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(function(){ el.hidden = true; }, 2800);
  }
  function notice(text){
    var el = $('#apiNotice');
    if (!text){ el.hidden = true; el.textContent = ''; return; }
    el.textContent = text; el.hidden = false;
  }

  /* ------------------------------------------------------------- modal */
  function modalCard(title, bodyHtml, footHtml, eyebrow){
    return '<div class="modal-card" role="dialog" aria-modal="true">'
      + '<div class="modal-head"><div><span class="eyebrow">' + esc(eyebrow || 'SELECT') + '</span><h3>' + esc(title) + '</h3></div>'
      + '<button type="button" class="modal-close" data-modal-close aria-label="關閉">✕</button></div>'
      + '<div class="modal-body">' + bodyHtml + '</div>'
      + '<div class="modal-foot">' + (footHtml || '<button type="button" class="room-btn" data-modal-close>取消</button>') + '</div></div>';
  }
  function showModal(html, onClick){
    $('#modalContent').innerHTML = html;
    $('#modal').hidden = false;
    document.body.classList.add('modal-open');
    $('#modalContent').onclick = onClick || null;
  }
  function hideModal(){
    $('#modal').hidden = true;
    $('#modalContent').innerHTML = '';
    $('#modalContent').onclick = null;
    document.body.classList.remove('modal-open');
    modalCancel = null;
  }
  function paletteHtml(){
    return '<div class="tile-palette">' + MT.all().map(function(t){
      return '<button type="button" class="palette-btn" data-tile="' + t.code + '" title="' + esc(t.name) + '">' + MT.html(t.code, 'palette-tile') + '</button>';
    }).join('') + '</div>';
  }
  function pickOne(title, hint, eyebrow){
    return new Promise(function(resolve){
      var token = ++S.modalSeq, settled = false;
      function finish(v){ if (settled) return; settled = true; hideModal(); resolve(v); }
      modalCancel = function(){ finish(null); };
      var html = modalCard(title,
        '<p class="room-fine">' + esc(hint || '選一張牌。') + '</p>' + paletteHtml(),
        '<button type="button" class="room-btn" data-modal-close>取消</button>', eyebrow || 'TILE PICKER');
      showModal(html, function(e){
        var tileBtn = e.target.closest('[data-tile]');
        if (tileBtn){ finish(tileBtn.dataset.tile); return; }
        if (e.target.closest('[data-modal-close]')) finish(null);
      });
    });
  }
  function pickMany(title, count, initial, hint){
    return new Promise(function(resolve){
      var settled = false;
      var selected = (initial || []).slice(0, count);
      function finish(v){ if (settled) return; settled = true; hideModal(); resolve(v); }
      modalCancel = function(){ finish(null); };
      function paint(){
        var selectedHtml = selected.map(function(t, i){
          return '<button type="button" class="selected-tile" data-remove-tile="' + i + '" title="點擊移除">' + MT.html(t, '') + '</button>';
        }).join('') || '<span class="room-fine">尚未選牌</span>';
        var pal = MT.all().map(function(t){
          var full = countIn(selected, t.code) >= 4 || selected.length >= count;
          return '<button type="button" class="palette-btn" data-tile-add="' + t.code + '" title="' + esc(t.name) + '"' + (full ? ' disabled' : '') + '>' + MT.html(t.code, 'palette-tile') + '</button>';
        }).join('');
        var body = '<p class="room-fine">' + esc(hint || ('請選 ' + count + ' 張牌；點上方已選的牌可移除。')) + '</p>'
          + '<div class="picker-selected" id="pickerSelected">' + selectedHtml + '</div>'
          + '<div class="picker-count" id="pickerCount">已選 <b>' + selected.length + '</b> / ' + count + ' 張</div>'
          + '<div class="tile-palette">' + pal + '</div>'
          + '<p class="modal-error" id="pickerError"></p>';
        var foot = '<button type="button" class="room-btn" data-modal-close>取消</button>'
          + '<button type="button" class="room-btn primary" id="pickerOk"' + (selected.length === count ? '' : ' disabled') + '>完成（' + selected.length + '/' + count + '）</button>';
        showModal(modalCard(title, body, foot, 'TILE PICKER'), null);
        $('#modalContent').onclick = onClick;
      }
      function onClick(e){
        var add = e.target.closest('[data-tile-add]');
        if (add){ if (selected.length < count && countIn(selected, add.dataset.tileAdd) < 4) selected.push(add.dataset.tileAdd); paint(); return; }
        var rem = e.target.closest('[data-remove-tile]');
        if (rem){ selected.splice(Number(rem.dataset.removeTile), 1); paint(); return; }
        if (e.target.closest('#pickerOk')){ if (selected.length === count) finish(selected.slice()); return; }
        if (e.target.closest('[data-modal-close]')) finish(null);
      }
      paint();
      $('#modalContent').onclick = onClick;
      modalCancel = function(){ finish(null); };
    });
  }
  function chooseOption(title, options, hint){
    if (!options || !options.length) return Promise.resolve(null);
    if (options.length === 1) return Promise.resolve(options[0].value);
    return new Promise(function(resolve){
      var settled = false;
      function finish(v){ if (settled) return; settled = true; hideModal(); resolve(v); }
      modalCancel = function(){ finish(null); };
      var body = (hint ? '<p class="room-fine">' + esc(hint) + '</p>' : '')
        + '<div class="choice-grid">' + options.map(function(o, i){
          return '<button type="button" class="choice-btn" data-choice-index="' + i + '">' + o.html + '</button>';
        }).join('') + '</div>';
      showModal(modalCard(title, body, '<button type="button" class="room-btn" data-modal-close>取消</button>', 'CHOOSE'), function(e){
        var btn = e.target.closest('[data-choice-index]');
        if (btn){ finish(options[Number(btn.dataset.choiceIndex)].value); return; }
        if (e.target.closest('[data-modal-close]')) finish(null);
      });
    });
  }
  function openWinForm(mode){
    return new Promise(function(resolve){
      var v = S.view, L = v.live, me = v.youSeat;
      var from = mode === 'ron' && L.lastDiscard ? L.lastDiscard.player : null;
      var settled = false;
      function finish(val){ if (settled) return; settled = true; hideModal(); resolve(val); }
      modalCancel = function(){ finish(null); };
      var fuOpts = E.FU_OPTIONS.map(function(f){ return '<option value="' + f + '"' + (f === 30 ? ' selected' : '') + '>' + f + ' 符</option>'; }).join('');
      var body = '<div class="win-meta">和牌者：<b>' + esc(L.players[me].name) + '</b> · ' + (mode === 'ron' ? '榮和 · 出銃者：<b>' + esc(L.players[from].name) + '</b>' : '自摸') + '</div>'
        + '<div class="win-form"><div class="grid">'
        + '<label>番數<input id="winHan" type="number" inputmode="numeric" min="1" max="26" value="1"></label>'
        + '<label>符數<select id="winFu">' + fuOpts + '</select></label>'
        + '<label>役滿倍數<input id="winYakuman" type="number" inputmode="numeric" min="0" max="20" value="0"></label>'
        + '<label class="wide">役（選填，以逗號分隔）<input id="winYaku" type="text" maxlength="200" placeholder="立直、自摸、平和…"></label>'
        + '</div></div>'
        + '<p class="room-fine" style="margin-top:10px">役滿倍數大於 0 時，番數／符數按役滿計算。' + (L.players[me].riichi ? '你已立直：下一步要選 ' + L.doraIndicators.length + ' 張裡寶牌指示牌。' : '') + '</p>'
        + '<p class="modal-error" id="winError"></p>';
      showModal(modalCard(mode === 'ron' ? '記錄榮和' : '記錄自摸', body,
        '<button type="button" class="room-btn" data-modal-close>取消</button><button type="button" class="room-btn primary" id="winSubmit">確認和牌</button>', 'WIN'), function(e){
        if (e.target.closest('[data-modal-close]')){ finish(null); return; }
        if (e.target.closest('#winSubmit')){
          var yak = parseInt($('#winYakuman').value, 10);
          if (!isFinite(yak) || yak < 0 || yak > 20){ $('#winError').textContent = '役滿倍數需為 0–20'; return; }
          var han = parseInt($('#winHan').value, 10);
          var fu = parseInt($('#winFu').value, 10);
          if (yak === 0 && (!(han >= 1 && han <= 26))){ $('#winError').textContent = '番數需為 1–26'; return; }
          try {
            E.normalizeSettlement({ type: 'win', winner: me, mode: mode === 'ron' ? 'ron' : 'tsumo', discarder: mode === 'ron' ? from : undefined, han: han, fu: fu, yakuman: yak, riichiPlayers: [] });
          } catch(err){ $('#winError').textContent = err.message; return; }
          var yaku = String($('#winYaku').value || '').split(/[、,，\/／;；\n]+/).map(function(s){ return s.trim(); }).filter(Boolean);
          finish({ han: isNaN(han) ? 1 : han, fu: fu, yakuman: yak, yaku: yaku });
        }
      });
    });
  }
  function pickTenpai(L){
    return new Promise(function(resolve){
      var settled = false;
      function finish(val){ if (settled) return; settled = true; hideModal(); resolve(val); }
      modalCancel = function(){ finish(null); };
      var body = '<p class="room-fine">請選出本局聽牌的玩家；全部不選＝全員未聽；全部選取＝全員聽牌。</p><div class="tenpai-grid">'
        + [0, 1, 2, 3].map(function(i){
          var p = L.players[i];
          return '<label class="tenpai-opt"><input type="checkbox" data-tenpai="' + i + '"><span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span><span>' + esc(p.name) + '</span></label>';
        }).join('') + '</div>';
      showModal(modalCard('宣告流局', body,
        '<button type="button" class="room-btn" data-modal-close>取消</button><button type="button" class="room-btn primary" id="tenpaiOk">記錄流局</button>', 'DRAW'), function(e){
        if (e.target.closest('[data-modal-close]')){ finish(null); return; }
        if (e.target.closest('#tenpaiOk')){
          finish($$('#modalContent [data-tenpai]:checked').map(function(cb){ return Number(cb.dataset.tenpai); }));
        }
      });
    });
  }
  function closeModalFromOutside(){
    if (modalCancel) modalCancel();
  }

  /* -------------------------------------------------------------- render */
  function renderAll(v){
    var screen = !v ? 'home' : (v.status === 'lobby' ? 'lobby' : (v.status === 'playing' ? 'table' : 'review'));
    $('#screenHome').hidden = screen !== 'home';
    $('#screenLobby').hidden = screen !== 'lobby';
    $('#screenTable').hidden = screen !== 'table';
    $('#screenReview').hidden = screen !== 'review';
    $('#headRoom').textContent = v ? '房號 ' + v.code : '';
    $('#headYou').textContent = v ? (v.youSeat >= 0 ? T.WINDS[v.youSeat] + '家 · ' + ((v.names && v.names[v.youSeat]) || '你') : '尚未入座') : '';
    if (screen === 'home') return;
    if (screen === 'lobby') $('#lobbyContent').innerHTML = renderLobbyHtml(v);
    else if (screen === 'table') $('#tableContent').innerHTML = renderTableHtml(v);
    else $('#reviewContent').innerHTML = renderReviewHtml(v);
  }
  function applyView(v, force){
    if (!v || !v.code) return;
    S.view = v; S.code = v.code;
    var copy = Object.assign({}, v); delete copy.serverTime;
    var hash = JSON.stringify(copy);
    if (!force && hash === S.lastHash){ maybeBotStep(v); return; }
    S.lastHash = hash;
    if (v.status === 'ended'){
      clearTimeout(S.pollTimer); S.pollTimer = null;
      disconnectSocket();
    } else if (v.ws && !S.ws){
      connectSocket();
    }
    renderAll(v);
    maybeBotStep(v);
  }
  function maybeBotStep(v){
    if (v && v.status === 'playing' && v.bot && v.bot.canDrive && v.bot.pending){
      if (!S.botTimer) S.botTimer = setTimeout(runBotStep, 550);
    } else if (S.botTimer){
      clearTimeout(S.botTimer); S.botTimer = null;
    }
  }
  async function runBotStep(){
    S.botTimer = null;
    var v = S.view;
    if (!v || v.status !== 'playing' || !v.bot || !v.bot.canDrive || !v.bot.pending) return;
    if (S.busy || S.botBusy){
      S.botTimer = setTimeout(runBotStep, 250);
      return;
    }
    S.botBusy = true;
    try {
      var nv = await api('/api/action', { code: S.code, clientId: CLIENT_ID, action: { type: 'botStep' } });
      notice('');
      S.botBusy = false;
      applyView(nv, true);
    } catch(e){
      S.botBusy = false;
      notice('電腦玩家錯誤：' + e.message);
    }
  }
  function disconnectSocket(){
    if (S.wsRetry){ clearTimeout(S.wsRetry); S.wsRetry = null; }
    var ws = S.ws;
    S.ws = null;
    if (ws){
      ws.onclose = null; ws.onmessage = null; ws.onerror = null; ws.onopen = null;
      try { ws.close(); } catch(e){}
    }
  }
  function wsUrlFor(){
    var u;
    try {
      u = new URL(API_BASE || location.origin, location.href);
      if (API_BASE && API_BASE.charAt(0) !== '/') u = new URL(API_BASE);
    } catch(e){ return null; }
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = u.pathname.replace(/\/+$/, '') + '/api/ws';
    u.search = '?code=' + encodeURIComponent(S.code || '') + '&clientId=' + encodeURIComponent(CLIENT_ID);
    return u.toString();
  }
  function connectSocket(){
    if (!S.code || !('WebSocket' in window) || S.ws) return;
    var url = wsUrlFor();
    if (!url) return;
    var ws;
    try { ws = new WebSocket(url); }
    catch(e){ schedulePoll(); return; }
    S.ws = ws;
    ws.onopen = function(){
      if (S.ws !== ws) return;
      clearTimeout(S.pollTimer); S.pollTimer = null;
      notice('');
    };
    ws.onmessage = function(ev){
      if (S.ws !== ws) return;
      var msg;
      try { msg = JSON.parse(ev.data); } catch(e){ return; }
      if (msg && msg.type === 'view' && msg.view) applyView(msg.view, false);
      else if (msg && msg.code) applyView(msg, false);
    };
    ws.onerror = function(){ try { ws.close(); } catch(e){} };
    ws.onclose = function(){
      if (S.ws !== ws) return;
      S.ws = null;
      if (!S.view || S.view.status === 'ended') return;
      schedulePoll();
      if (S.wsRetry) clearTimeout(S.wsRetry);
      S.wsRetry = setTimeout(function(){
        S.wsRetry = null;
        if (S.view && S.view.ws && S.view.status !== 'ended' && !S.ws) connectSocket();
      }, 1500);
    };
  }
  function schedulePoll(){
    clearTimeout(S.pollTimer);
    S.pollTimer = null;
    if (!S.code) return;
    if (S.view && S.view.status === 'ended') return;
    if (S.ws && S.ws.readyState === 1) return;
    S.pollTimer = setTimeout(pollOnce, 450);
  }
  async function pollOnce(){
    if (!S.code || S.pollBusy) return;
    S.pollBusy = true;
    try {
      var v = await api('/api/state?code=' + encodeURIComponent(S.code) + '&clientId=' + encodeURIComponent(CLIENT_ID));
      notice('');
      applyView(v, false);
    } catch(e){
      notice(e.message || '連線中斷，正在重試…');
    }
    S.pollBusy = false;
    schedulePoll();
  }
  function setRoom(v){
    S.code = v.code;
    S.lastHash = '';
    applyView(v, true);
    var u = new URL(location.href);
    u.searchParams.set('room', v.code);
    history.replaceState(null, '', u.toString());
    schedulePoll();
  }
  async function sendAction(action){
    if (S.busy) return null;
    S.busy = true;
    try {
      var v = await api('/api/action', { code: S.code, clientId: CLIENT_ID, action: action });
      notice('');
      applyView(v, true);
      return v;
    } catch(e){
      if (e.data && e.data.code){
        var v2 = Object.assign({}, e.data); if (v2.ok === false) v2.ok = true;
        applyView(v2, true);
      }
      toast(e.message || '操作失敗');
      return null;
    } finally {
      S.busy = false;
      schedulePoll();
    }
  }
  function seatName(v){
    return S.name || v.youName || (v.seats && v.seats[v.youSeat] && v.seats[v.youSeat].name) || '玩家';
  }

  /* ---------------------------------------------------------------- home */
  function initHome(){
    var saved = '';
    try { saved = localStorage.getItem(LS_NAME) || ''; } catch(e){}
    $('#homeName').value = saved;
    $('#apiBaseInput').value = API_BASE;
    $('#apiStatus').textContent = '目前：' + (API_BASE || (/(^|\.)github\.io$/i.test(location.hostname) ? '未設定後端 API（此 GitHub Pages 只是靜態前端）' : '同源（本機 node server.js）'));
    var qcode = qs.get('room') || '';
    if (qcode) $('#joinCode').value = qcode.toUpperCase();
    $('#btnCreate').addEventListener('click', async function(){
      var name = $('#homeName').value.trim();
      if (!name){ $('#homeMessage').textContent = '請先輸入你的名稱。'; $('#homeMessage').className = 'room-message error'; $('#homeName').focus(); return; }
      try { localStorage.setItem(LS_NAME, name); S.name = name; } catch(e){}
      try {
        $('#homeMessage').textContent = '建立房間中…'; $('#homeMessage').className = 'room-message';
        var v = await api('/api/create', { clientId: CLIENT_ID, name: name });
        notice(''); $('#homeMessage').textContent = '';
        setRoom(v);
      } catch(e){ $('#homeMessage').textContent = e.message; $('#homeMessage').className = 'room-message error'; }
    });
    $('#btnJoin').addEventListener('click', async function(){
      var name = $('#homeName').value.trim();
      var code = $('#joinCode').value.trim().toUpperCase();
      if (!name){ $('#homeMessage').textContent = '請先輸入你的名稱。'; $('#homeMessage').className = 'room-message error'; $('#homeName').focus(); return; }
      if (!code){ $('#homeMessage').textContent = '請輸入房號。'; $('#homeMessage').className = 'room-message error'; $('#joinCode').focus(); return; }
      try { localStorage.setItem(LS_NAME, name); S.name = name; } catch(e){}
      await joinRoom(code, name);
    });
    $('#btnSaveApi').addEventListener('click', function(){
      var v = $('#apiBaseInput').value.trim().replace(/\/+$/, '');
      try { if (v) localStorage.setItem(LS_API, v); else localStorage.removeItem(LS_API); } catch(e){}
      var u = new URL(location.href); u.searchParams.delete('api'); location.href = u.toString();
    });
  }
  async function joinRoom(code, name){
    try {
      $('#homeMessage').textContent = '加入房間中…'; $('#homeMessage').className = 'room-message';
      var v = await api('/api/join', { code: code, clientId: CLIENT_ID, name: name });
      notice(''); $('#homeMessage').textContent = '';
      setRoom(v);
      return true;
    } catch(e){
      $('#homeMessage').textContent = e.message; $('#homeMessage').className = 'room-message error';
      return false;
    }
  }

  /* --------------------------------------------------------------- lobby */
  function renderLobbyHtml(v){
    var owner = v.isOwner, all = v.seats.every(Boolean), cfg = v.config;
    var botCount = v.seats.filter(function(s){ return s && s.isBot; }).length;
    var emptyCount = v.seats.filter(function(s){ return !s; }).length;
    var botsReady = !!(v.bot && typeof v.bot.enabled === 'boolean');
    var html = '<div class="lobby-head"><div><span class="eyebrow">LOBBY</span><h1>等候四位玩家入座</h1><p>房號 <button class="code-chip" id="btnCopyCode" type="button" title="複製房號">' + esc(v.code) + '</button> · 把邀請連結傳給另外三位朋友。</p></div><button class="room-btn" id="btnCopyInvite" type="button">複製邀請連結</button></div>';
    html += '<div class="seat-grid">';
    for (var i = 0; i < 4; i++){
      var s = v.seats[i];
      html += '<div class="lobby-seat' + (s ? ' occupied' : '') + (s && s.isYou ? ' mine' : '') + '">'
        + '<div class="seat-wind">' + T.WINDS[i] + '</div>'
        + '<div class="seat-who">' + (s ? esc(s.name) : '空位') + '</div>'
        + '<div class="seat-note">' + (s ? (s.isBot ? '電腦玩家 · 自動測試' : ((s.isYou ? '你已入座' : '已入座') + (s.isOwner ? ' · 房主' : ''))) : '尚未有人入座') + '</div>'
        + '<div class="seat-actions">'
        + (!s ? '<button class="room-btn small" data-lobby-sit="' + i + '" type="button">入座</button>' : '')
        + (s && s.isYou ? '<button class="room-btn small ghost" data-lobby-unsit type="button">離座</button>' : '')
        + '</div></div>';
    }
    html += '</div>';

    html += '<div class="lobby-grid">';
    html += '<div class="room-panel subtle"><h3>入座名單</h3><div class="lobby-seat-list">';
    for (i = 0; i < 4; i++){
      s = v.seats[i];
      html += '<div><span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span>'
        + (s ? '<b>' + esc(s.name) + '</b>' + (s.isBot ? '<span class="tag">電腦</span>' : '') + (s.isOwner ? '<span class="tag dealer">房主</span>' : '') + (s.isYou ? '<span class="tag you">你</span>' : '') : '<span class="empty-dash">空位</span>')
        + '</div>';
    }
    html += '</div><p class="room-fine" style="margin-top:10px">' + (v.youSeat < 0 ? '你尚未入座：請按左上其中一個空位的「入座」。' : '你坐在 ' + T.WINDS[v.youSeat] + '位。開始前可按其他空位搬位。') + '</p></div>';

    html += '<div class="room-panel lobby-rules"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><h3>對局規則</h3><span class="room-fine">' + (owner ? '你可以修改，按「儲存規則」生效' : '只有房主可以修改') + '</span></div>';
    var dis = owner ? '' : ' disabled';
    html += '<div class="config-grid">'
      + '<label>對局長度<select id="lobbyLength"' + dis + '><option value="hanchan"' + (cfg.length === 'hanchan' ? ' selected' : '') + '>東南戰</option><option value="tonpuu"' + (cfg.length === 'tonpuu' ? ' selected' : '') + '>東風戰</option></select></label>'
      + '<label>起點<input id="lobbyStart" type="number" min="1000" step="1000" value="' + cfg.startScore + '"' + dis + '></label>'
      + '<label>返點<input id="lobbyReturn" type="number" min="0" step="1000" value="' + cfg.returnScore + '"' + dis + '></label>'
      + '<label class="config-wide">馬（四位，以逗號分隔）<input id="lobbyUma" type="text" value="' + esc(cfg.uma.join(', ')) + '"' + dis + '></label>'
      + '</div>';
    html += '<div class="config-checks">'
      + '<label class="config-check"><input id="lobbyKiriage" type="checkbox"' + (cfg.kiriage !== false ? ' checked' : '') + dis + '><span><b>切上滿貫</b><small>4 番 30 符、3 番 60 符以滿貫計算。</small></span></label>'
      + '<label class="config-check"><input id="lobbyKazoe" type="checkbox"' + (cfg.kazoeYakuman === true ? ' checked' : '') + dis + '><span><b>數え役滿</b><small>13 番以上按役滿結算。</small></span></label>'
      + '<label class="config-check"><input id="lobbyTobi" type="checkbox"' + (cfg.tobiEnd === true ? ' checked' : '') + dis + '><span><b>負分即結束</b><small>有人低於 0 點即完場；M-League 預設無飛び。</small></span></label>'
      + '</div>';
    if (owner) html += '<button class="room-btn" id="btnLobbySaveConfig" type="button">儲存規則</button>';
    html += '<div class="lobby-start-row">'
      + (owner && emptyCount > 0 && botsReady ? '<button class="room-btn" id="btnAddBots" type="button">' + (emptyCount >= 3 ? '加入三位電腦玩家（測試）' : '補入電腦玩家（測試）') + '</button>' : '')
      + (owner ? '<button class="room-btn primary" id="btnStartMatch" type="button"' + (all ? '' : ' disabled') + '>開始對局</button>' : '')
      + '<span class="room-fine">' + (all ? (owner ? (botCount ? '已加入 ' + botCount + ' 位電腦玩家；開始後會自動配牌及行動。' : '四位已入座。') : '等待房主按「開始對局」。') : ((owner && botsReady && emptyCount >= 3 ? '未齊人？可加入三位電腦玩家自己測試。' : '還差 ' + emptyCount + ' 位玩家入座。'))) + '</span></div>';
    html += '</div></div>';
    html += '<p class="room-fine" style="margin-top:12px">房號 <b>' + esc(v.code) + '</b>。所有玩家看到同一個牌桌；對局開始後不能改座位或規則。</p>';
    return html;
  }
  function copyText(text, okMsg){
    if (navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(function(){ toast(okMsg); }, function(){ window.prompt('請複製：', text); });
    } else window.prompt('請複製：', text);
  }
  async function handleLobbyClick(e){
    var v = S.view; if (!v || v.status !== 'lobby') return;
    var sit = e.target.closest('[data-lobby-sit]');
    if (sit){ await sendAction({ type: 'sit', seat: Number(sit.dataset.lobbySit), name: seatName(v) }); return; }
    if (e.target.closest('[data-lobby-unsit]')){ await sendAction({ type: 'unsit' }); return; }
    if (e.target.closest('#btnCopyInvite')){
      copyText(location.origin + location.pathname + '?room=' + encodeURIComponent(v.code), '已複製邀請連結'); return;
    }
    if (e.target.closest('#btnCopyCode')){ copyText(v.code, '已複製房號'); return; }
    if (e.target.closest('#btnAddBots')){ await sendAction({ type: 'addBots' }); return; }
    if (e.target.closest('#btnLobbySaveConfig')){
      var uma = String($('#lobbyUma').value || '').split(/[,，\s]+/).filter(Boolean).map(Number);
      if (uma.length !== 4 || uma.some(function(n){ return !isFinite(n); })){ toast('馬需要四位數字，以逗號分隔'); return; }
      await sendAction({ type: 'setConfig', config: {
        length: $('#lobbyLength').value, startScore: Number($('#lobbyStart').value), returnScore: Number($('#lobbyReturn').value),
        uma: uma, kiriage: $('#lobbyKiriage').checked, kazoeYakuman: $('#lobbyKazoe').checked, tobiEnd: $('#lobbyTobi').checked
      } });
      return;
    }
    if (e.target.closest('#btnStartMatch')){ await sendAction({ type: 'start' }); }
  }

  /* --------------------------------------------------------------- table */
  function resultSentence(result, names){
    if (!result) return '';
    if (result.type === 'win'){
      var out = '<b>' + esc(names[result.winner]) + '</b> ' + (result.from == null ? '自摸' : '榮和');
      if (result.from != null) out += '（出銃：' + esc(names[result.from]) + '）';
      var val = result.yakuman > 0 ? ('役滿' + (result.yakuman > 1 ? ' × ' + result.yakuman : '')) : (result.han + ' 番 ' + result.fu + ' 符');
      if (result.limit) val += ' · ' + result.limit;
      out += ' · ' + esc(val) + ' · 手牌點 ' + fmt(result.handPoints);
      return out;
    }
    if (result.type === 'draw'){
      var tp = result.tenpai && result.tenpai.length ? result.tenpai.map(function(i){ return esc(names[i]); }).join('、') : '無';
      return '<b>流局</b> · 聽牌：' + tp;
    }
    if (result.type === 'chombo'){
      return '<b>錯和</b> · 犯規者：' + esc(names[result.offender]) + ' · 罰符 12,000 點，其餘三家均分';
    }
    return '';
  }
  function deltasHtml(result, names){
    if (!result || !result.deltas) return '';
    return result.deltas.map(function(d, i){
      if (!d) return '';
      return '<span class="delta ' + (d > 0 ? 'up' : 'down') + '">' + esc(names[i]) + ' ' + esc(signed(d)) + '</span>';
    }).filter(Boolean).join('');
  }
  function lastResultBanner(result, names){
    return '<div class="result-banner">上一局：' + resultSentence(result, names) + '<br>' + deltasHtml(result, names) + '</div>';
  }
  function riverHtml(rivers){
    if (!rivers || !rivers.length) return '<span class="river-empty">—</span>';
    return rivers.map(function(r){
      var label = E.tileDisplay(E.tileIndex(r.tile)) + (r.tsumogiri ? '（摸切）' : '') + (r.riichi ? '（立直）' : '');
      return '<span class="river-tile' + (r.riichi ? ' is-riichi' : '') + (r.tsumogiri ? ' is-tsumogiri' : '') + '" title="' + esc(label) + '">' + MT.html(r.tile, '') + '</span>';
    }).join('');
  }
  function meldHtml(m){
    var kind = m.kind === 'chi' ? '上' : (m.kind === 'pon' ? '碰' : (m.closed ? '暗槓' : (m.added ? '加槓' : '明槓')));
    return '<span class="meld"><span class="meld-kind">' + kind + '</span>' + T.sortCodes(m.tiles).map(function(t){ return MT.html(t, ''); }).join('') + '</span>';
  }
  function chiCandidates(hand, called){
    var idx = E.tileIndex(called);
    if (idx >= 27) return [];
    var num = idx % 9, suit = Math.floor(idx / 9), out = [];
    for (var s = Math.max(0, num - 2); s <= Math.min(num, 6); s++){
      var arr = [E.tileText(suit * 9 + s), E.tileText(suit * 9 + s + 1), E.tileText(suit * 9 + s + 2)];
      var need = arr.filter(function(t){ return E.tileIndex(t) !== idx; });
      if (countIn(hand, need[0]) > 0 && countIn(hand, need[1]) > 0) out.push(need);
    }
    return out;
  }
  function ankanCandidates(hand){
    var map = {};
    hand.forEach(function(t){ var c = T.canonical(t); map[c] = (map[c] || 0) + 1; });
    return Object.keys(map).filter(function(k){ return map[k] >= 4; });
  }
  function kakanCandidates(hand, melds){
    var out = [];
    melds.forEach(function(m){
      if (m.kind === 'pon' && m.tiles && m.tiles.length && countIn(hand, m.tiles[0]) > 0){
        var c = T.canonical(m.tiles[0]);
        if (out.indexOf(c) < 0) out.push(c);
      }
    });
    return out;
  }
  function canRiichi(v){
    var L = v.live, me = v.youSeat;
    if (me < 0 || L.phase !== 'discard' || L.turn !== me) return false;
    var p = L.players[me];
    if (p.riichi || p.score < 1000) return false;
    if (p.melds.some(function(m){ return !m.closed; })) return false;
    return true;
  }
  function renderLiveHand(v, i){
    var L = v.live, p = L.players[i], me = v.youSeat;
    if (!p.hand){
      var n = p.handCount || 0, s = '';
      for (var k = 0; k < n; k++) s += '<span class="tile-btn">' + MT.back('back-tile') + '</span>';
      return s || '<span class="room-fine">—</span>';
    }
    var canDiscard = me === i && L.phase === 'discard' && L.turn === i;
    var arr = p.hand.slice(), drawn = null;
    if (me === i && L.drawnTile){
      for (var d = 0; d < arr.length; d++) if (T.sameTile(arr[d], L.drawnTile)){ drawn = arr[d]; arr.splice(d, 1); break; }
    }
    arr = T.sortCodes(arr);
    function tileEl(t, extra){
      if (canDiscard) return '<button type="button" class="tile-btn discardable ' + (extra || '') + '" data-discard="' + esc(t) + '" title="打出 ' + esc(E.tileDisplay(E.tileIndex(t))) + '">' + MT.html(t, 'hand-tile') + '</button>';
      return '<span class="tile-btn ' + (extra || '') + '">' + MT.html(t, 'hand-tile') + '</span>';
    }
    var out = arr.map(function(t){ return tileEl(t); }).join('');
    if (drawn) out += '<span class="draw-gap"></span>' + tileEl(drawn, 'just-drawn');
    return out;
  }
  function renderLiveSeatHtml(v, i){
    var L = v.live, p = L.players[i], me = v.youSeat;
    var isTurn = L.turn === i && (L.phase === 'draw' || L.phase === 'discard');
    var isWinner = L.result && L.result.type === 'win' && L.result.winner === i;
    var html = '<article class="live-seat' + (me === i ? ' is-me' : '') + (isTurn ? ' current' : '') + (isWinner ? ' is-winner' : '') + '">';
    html += '<div class="live-left"><div class="live-seat-head"><span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span><span class="seat-name">' + esc(p.name) + '</span>'
      + (me === i ? '<span class="tag you">你</span>' : '') + (i === L.dealer ? '<span class="tag dealer">莊</span>' : '')
      + (p.riichi ? '<span class="tag riichi">立直</span>' : '') + (isWinner ? '<span class="tag win">和了</span>' : '')
      + (isTurn ? '<span class="tag turn">輪到</span>' : '') + '<span class="seat-score">' + fmt(p.score) + '</span></div>'
      + '<div class="live-river-wrap"><span class="mini-label">牌河</span><div class="river-grid">' + riverHtml(p.rivers) + '</div></div></div>';
    html += '<div class="live-right"><span class="mini-label">手牌</span><div class="live-hand">' + renderLiveHand(v, i) + '</div>';
    if (p.melds && p.melds.length) html += '<div class="melds">' + p.melds.map(meldHtml).join('') + '</div>';
    html += '</div></article>';
    return html;
  }
  function actionPanelHtml(v){
    var L = v.live, me = v.youSeat;
    if (me < 0) return '<div class="act-prompt">你尚未入座，只能觀看。請在大廳重新加入。</div>';
    var p = L.players[me], hand = p.hand || [], ld = L.lastDiscard;
    var drawTurn = L.phase === 'draw' && L.turn === me;
    var discardTurn = L.phase === 'discard' && L.turn === me;
    var react = !!ld && ld.player !== me && L.phase === 'draw';
    var acts = [], prompt = '';
    if (drawTurn){
      acts.push('<button class="act-btn primary" data-act="draw" type="button">摸牌</button>');
      acts.push('<button class="act-btn" data-act="chombo" type="button">錯和</button>');
    }
    if (react){
      acts.push('<button class="act-btn danger" data-act="ron" type="button">榮和</button>');
      var c = countIn(hand, ld.tile);
      if (c >= 2) acts.push('<button class="act-btn warm" data-act="pon" type="button">碰</button>');
      if (c >= 3) acts.push('<button class="act-btn warm" data-act="kan" type="button">明槓</button>');
      if (me === T.nextSeat(ld.player) && chiCandidates(hand, ld.tile).length) acts.push('<button class="act-btn warm" data-act="chi" type="button">上</button>');
    }
    if (discardTurn){
      prompt = '<b>輪到你捨牌</b>' + (L.drawnTile ? ' · 你摸到 ' + MT.html(L.drawnTile, '') + '：' : '：') + '點選上方自己的手牌。';
      if (canRiichi(v)) acts.push('<button class="act-btn warm" data-act="riichi" type="button">立直</button>');
      acts.push('<button class="act-btn primary" data-act="tsumo" type="button">自摸和牌</button>');
      if (ankanCandidates(hand).length) acts.push('<button class="act-btn warm" data-act="ankan" type="button">暗槓</button>');
      if (kakanCandidates(hand, p.melds || []).length) acts.push('<button class="act-btn warm" data-act="kakan" type="button">加槓</button>');
      acts.push('<button class="act-btn" data-act="drawEnd" type="button">宣告流局</button>');
      acts.push('<button class="act-btn" data-act="chombo" type="button">錯和</button>');
    }
    if (!prompt){
      if (drawTurn) prompt = '<b>輪到你摸牌</b>。<span class="room-fine">如要鳴牌或榮和，可按下面按鈕。</span>';
      else if (react) prompt = '<b>' + esc(L.players[ld.player].name) + '</b> 打出 ' + MT.html(ld.tile, '') + '。你可以榮和／碰／上／槓，或者等下一家摸牌。';
      else if (L.phase === 'ended') prompt = '本局已結束。';
      else prompt = '輪到 <b>' + esc(L.players[L.turn].name) + '</b> ' + (L.phase === 'draw' ? '摸牌' : '捨牌') + '。';
    }
    var html = '<div class="act-prompt">' + prompt + '</div>';
    if (acts.length) html += '<div class="act-buttons">' + acts.join('') + '</div>';
    return html;
  }
  function renderSetupHtml(v){
    var L = v.live, me = v.youSeat;
    var html = '<div class="room-panel setup-panel"><span class="eyebrow">DEAL</span><h2>配牌</h2>'
      + '<p class="room-fine">每位玩家輸入自己的 13 張配牌；房主或莊家設定本局寶牌指示牌。四家配牌及寶牌齊全後，由莊家開始摸牌。</p><div class="setup-seats">';
    L.players.forEach(function(p, i){
      var ok = L.setup.submitted[i], mine = i === me;
      html += '<div class="setup-seat' + (mine ? ' mine' : '') + '"><div class="who-line"><span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span><b>' + esc(p.name) + '</b>'
        + (i === L.dealer ? '<span class="tag dealer">莊</span>' : '') + (mine ? '<span class="tag you">你</span>' : '') + '</div>'
        + '<div class="setup-state' + (ok ? ' done' : '') + '">' + (ok ? '✓ 已提交配牌' : '等待配牌…') + '</div>'
        + (mine ? '<div class="setup-actions"><button class="room-btn small" type="button" data-setup-hand>' + (ok ? '查看／修改我的配牌' : '輸入我的配牌（13 張）') + '</button>'
          + ((v.bot && v.bot.enabled) ? '<button class="room-btn small" type="button" data-setup-random>隨機配牌（測試）</button>' : '') + '</div>' : '')
        + '</div>';
    });
    html += '</div>';
    var canDora = v.isOwner || me === L.dealer;
    html += '<div class="dora-setup"><span class="dora-title">寶牌指示牌</span>'
      + (L.setup.dora ? MT.html(L.setup.dora, '') : '<span class="room-fine">尚未設定</span>')
      + (canDora ? '<button class="room-btn small" type="button" data-setup-dora>' + (L.setup.dora ? '更改寶牌指示牌' : '設定寶牌指示牌') + '</button>' : '')
      + '</div>';
    if (L.lastResult) html += '<div style="margin-top:12px">' + lastResultBanner(L.lastResult, v.names) + '</div>';
    html += '</div>';
    return html;
  }
  function renderTableHtml(v){
    var L = v.live;
    if (!L) return '<div class="room-panel">載入中…</div>';
    var html = '<div class="game-topline"><div class="round-where"><span class="round-name">' + esc(L.label) + '</span>'
      + '<span class="meta-chip">本場 ' + L.honba + '</span><span class="meta-chip">供託 ' + L.kyoutakuNow + '</span>'
      + '<span class="meta-chip">' + (L.phase === 'setup' ? '配牌階段' : (L.phase === 'discard' ? '捨牌階段' : '摸牌階段')) + '</span>'
      + '<span class="meta-chip">' + esc(v.names[L.dealer]) + ' 莊</span></div>'
      + (v.bot && v.bot.enabled ? '<span class="meta-chip">電腦玩家 ' + v.seats.filter(function(s){ return s && s.isBot; }).length + ' 位（自動）</span>' : '')
      + '<div class="top-actions">' + (v.isOwner ? '<button class="room-btn danger" id="btnOwnerEnd" type="button">結束對局</button>' : '') + '</div></div>';
    if (L.phase === 'setup') return html + (L.lastResult ? '' : '') + renderSetupHtml(v);
    html += '<div class="live-table">';
    for (var i = 0; i < 4; i++) html += renderLiveSeatHtml(v, i);
    html += '</div><div class="action-panel" id="actionPanel">' + actionPanelHtml(v) + '</div>';
    if (L.lastResult) html += '<div style="margin-top:12px">' + lastResultBanner(L.lastResult, v.names) + '</div>';
    return html;
  }
  async function handleAct(act){
    if (S.busy) return;
    var v = S.view, L = v && v.live, me = v ? v.youSeat : -1;
    if (!L || me < 0) return;
    var hand = L.players[me].hand || [], ld = L.lastDiscard;
    if (act === 'draw'){
      var tile = await pickOne('選擇你摸到的牌', '請選你剛剛從牌山摸到的牌。');
      if (tile) await sendAction({ type: 'event', event: { type: 'draw', tile: tile } });
    } else if (act === 'riichi'){
      await sendAction({ type: 'event', event: { type: 'riichi' } });
    } else if (act === 'tsumo'){
      await handleWin('tsumo');
    } else if (act === 'ron'){
      await handleWin('ron');
    } else if (act === 'pon'){
      if (ld) await sendAction({ type: 'event', event: { type: 'call', call: 'pon', tiles: [ld.tile, ld.tile] } });
    } else if (act === 'kan'){
      if (!ld) return;
      var ind = await pickOne('新寶牌指示牌（明槓）', '請選明槓後新翻開的寶牌指示牌。');
      if (ind) await sendAction({ type: 'event', event: { type: 'call', call: 'kan', tiles: [ld.tile, ld.tile, ld.tile], doraIndicator: ind } });
    } else if (act === 'chi'){
      if (!ld) return;
      var opts = chiCandidates(hand, ld.tile);
      var choice = await chooseOption('選擇「上」的兩張手牌', opts.map(function(pair){
        return { value: pair, html: MT.html(ld.tile, '') + '<span class="log-tag">＋</span>' + pair.map(function(t){ return MT.html(t, ''); }).join('') };
      }), '選一組可以與 ' + E.tileDisplay(E.tileIndex(ld.tile)) + ' 組成順子的兩張手牌。');
      if (choice) await sendAction({ type: 'event', event: { type: 'call', call: 'chi', tiles: choice } });
    } else if (act === 'ankan'){
      var cands = ankanCandidates(hand);
      var pick = await chooseOption('選擇要暗槓的四張牌', cands.map(function(t){ return { value: t, html: MT.html(t, '') + '<span class="log-tag">× 4</span>' }; }));
      if (!pick) return;
      var di = await pickOne('新寶牌指示牌（暗槓）', '請選暗槓後新翻開的寶牌指示牌。');
      if (di) await sendAction({ type: 'event', event: { type: 'ankan', tile: pick, doraIndicator: di } });
    } else if (act === 'kakan'){
      var kc = kakanCandidates(hand, L.players[me].melds || []);
      var kp = await chooseOption('選擇要加槓的牌', kc.map(function(t){ return { value: t, html: MT.html(t, '') + '<span class="log-tag">加槓</span>' }; }));
      if (!kp) return;
      var ki = await pickOne('新寶牌指示牌（加槓）', '請選加槓後新翻開的寶牌指示牌。');
      if (ki) await sendAction({ type: 'event', event: { type: 'kakan', tile: kp, doraIndicator: ki } });
    } else if (act === 'drawEnd'){
      var tenpai = await pickTenpai(L);
      if (tenpai) await sendAction({ type: 'event', event: { type: 'drawEnd', tenpai: tenpai } });
    } else if (act === 'chombo'){
      var offender = await chooseOption('記錄錯和 — 選擇犯規玩家', L.players.map(function(p, i){
        return { value: i, html: '<span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span><span>' + esc(p.name) + '</span>' };
      }), '錯和罰符 12,000 點由其餘玩家均分，本局立直棒會退還。');
      if (offender !== null) await sendAction({ type: 'event', event: { type: 'chombo', offender: offender } });
    }
  }
  async function handleWin(mode){
    var v = S.view, L = v && v.live, me = v ? v.youSeat : -1;
    if (!L || me < 0) return;
    if (mode === 'ron' && (!L.lastDiscard || L.lastDiscard.player === me)) return;
    var data = await openWinForm(mode);
    if (!data) return;
    var event = { type: 'win', from: mode === 'ron' ? L.lastDiscard.player : null, han: data.han, fu: data.fu, yakuman: data.yakuman, yaku: data.yaku };
    if (L.players[me].riichi){
      var n = L.doraIndicators.length;
      var ura = await pickMany('選擇 ' + n + ' 張裡寶牌指示牌', n, [], '你已立直和牌：請輸入相對應的 ' + n + ' 張裡寶牌指示牌。');
      if (!ura) return;
      event.uraIndicators = ura;
    }
    await sendAction({ type: 'event', event: event });
  }
  async function handleTableClick(e){
    if (S.busy) return;
    var v = S.view; if (!v || v.status !== 'playing') return;
    var disc = e.target.closest('[data-discard]');
    if (disc){ await sendAction({ type: 'event', event: { type: 'discard', tile: disc.dataset.discard } }); return; }
    var act = e.target.closest('[data-act]');
    if (act){ await handleAct(act.dataset.act); return; }
    if (e.target.closest('[data-setup-hand]')){
      var me = v.youSeat, L = v.live;
      if (me < 0) return;
      var existing = L.players[me].hand || [];
      var tiles = await pickMany('輸入你的 13 張配牌', 13, existing, '請輸入你的 13 張手牌；可以點選或點已選的牌移除。');
      if (tiles) await sendAction({ type: 'setHand', tiles: tiles });
      return;
    }
    if (e.target.closest('[data-setup-random]')){
      var rme = v.youSeat;
      if (rme < 0) return;
      var rt = window.BotEngine && window.BotEngine.TEMPLATES;
      if (!rt || !rt.length) return;
      var rtiles = E.parseTiles(rt[Math.floor(Math.random() * rt.length)]);
      await sendAction({ type: 'setHand', tiles: rtiles });
      return;
    }
    if (e.target.closest('[data-setup-dora]')){
      var d = await pickOne('選擇本局寶牌指示牌', '請選本局開局時翻開的寶牌指示牌（不是寶牌本身）。');
      if (d) await sendAction({ type: 'setDora', tile: d });
      return;
    }
    if (e.target.closest('#btnOwnerEnd')){
      if (window.confirm('確定要結束整場對局？完結後所有人仍可查看現有牌譜。')) await sendAction({ type: 'endMatch' });
    }
  }

  /* -------------------------------------------------------------- review */
  function doraGroupHtml(label, indicators){
    if (!indicators || !indicators.length) return '';
    var doraTiles = indicators.map(function(ind){ return MT.html(MT.doraCode(ind), ''); }).join('');
    var indTiles = indicators.map(function(ind){ return MT.html(ind, ''); }).join('');
    return '<div class="dora-group"><div class="dora-head">' + label + '<small>指示牌 ' + indTiles + '</small></div><div class="dora-tiles">' + doraTiles + '</div></div>';
  }
  function handResultLabel(hand){
    if (!hand.result) return '未完成';
    return hand.result.type === 'win' ? '和了' : (hand.result.type === 'chombo' ? '錯和' : '流局');
  }
  function buildReviewSteps(hand){
    return AnalysisEngine.buildReviewSteps(hand);
  }
  function aiKeyFor(v){
    var M = v.match || {};
    return v.code + '|' + (M.hands ? M.hands.length : 0) + '|' + (M.endedAt || 0);
  }
  function ensureAiState(v){
    var key = aiKeyFor(v);
    if (!S.ai || S.ai.key !== key){
      S.ai = { key: key, data: null, loading: false, error: null };
      S.aiFilter = 'all'; S.aiPlayer = 'all';
    }
  }
  function aiTileHtml(tileIdx){
    if (tileIdx == null) return '';
    try { return MT.html(E.tileText(tileIdx), ''); } catch(e){ return ''; }
  }
  function aiDecisionTitle(d){
    if (d.type === 'discard') return esc(d.playerName) + ' 打 ' + aiTileHtml(d.actualTile);
    if (d.type === 'call') return esc(d.playerName) + ' ' + esc(d.callLabel) + ' ' + aiTileHtml(d.calledTile);
    if (d.type === 'pass') return esc(d.playerName) + ' 冇鳴 ' + aiTileHtml(d.calledTile);
    return esc(d.playerName) + ' 宣告立直';
  }
  function runAiAnalysis(){
    var v = S.view;
    if (!v || v.status !== 'ended' || !v.match || !v.match.ended) return;
    ensureAiState(v);
    if (S.ai.loading || S.ai.data) return;
    var key = S.ai.key, match = v.match;
    S.ai.loading = true; S.ai.error = null;
    rerenderReview();
    setTimeout(function(){
      if (!S.ai || S.ai.key !== key) return;
      try { S.ai.data = AnalysisEngine.analyzeMatch(match); }
      catch(e){ S.ai.error = e.message || String(e); if (window.console && console.error) console.error(e); }
      S.ai.loading = false;
      rerenderReview();
    }, 30);
  }
  function aiOverviewText(t){
    if (!t.total) return '呢場牌譜冇可以分析嘅決策。';
    var out = [];
    if (t.discard.total) out.push('捨牌 ' + t.discard.total + ' 次：最佳 ' + t.discard.best + '、可接受 ' + t.discard.ok + '、可改善 ' + t.discard.improve + '。');
    if (t.discard.forced) out.push('另有 ' + t.discard.forced + ' 次立直後摸切（固定動作，不評分）。');
    if (t.call.total) out.push('鳴牌 ' + t.call.total + ' 次：有助效率 ' + t.call.good + '、需要權衡 ' + t.call.neutral + '、可能倒退 ' + t.call.warn + '。');
    if (t.pass && t.pass.total) out.push('可鳴（碰／上）但冇鳴 ' + t.pass.total + ' 次：唔鳴合理 ' + t.pass.good + '、可考慮鳴牌 ' + t.pass.warn + '、未能判斷 ' + t.pass.neutral + '。');
    if (t.riichi.total) out.push('立直 ' + t.riichi.total + ' 次：合理／可接受 ' + t.riichi.good + '、待牌偏少 ' + t.riichi.neutral + '、未聽牌／無待牌 ' + t.riichi.warn + '。');
    return out.join(' ');
  }
  function renderAiDecision(d){
    var title = aiDecisionTitle(d);
    var body = '';
    if (d.type === 'discard'){
      if (d.handBefore && d.handBefore.length){
        body += '<div class="ai-hand-line"><span class="rr-label">當時手牌</span><span class="ai-tiles">' + d.handBefore.map(aiTileHtml).join('') + '</span></div>';
      }
      if (d.actual){
        body += '<div class="ai-compare">'
          + '<div class="ai-compare-box"><span>實際</span><b>' + aiTileHtml(d.actual.tile) + ' ' + d.actual.shanten + ' 向聽 · 有效牌 ' + d.actual.ukeire + ' 張</b><small>危險度：' + esc(d.actual.dangerLabel) + ' · 寶牌 ' + d.actual.dora + '</small></div>'
          + '<div class="ai-compare-box ai-good"><span>效率首選</span><b>' + aiTileHtml(d.best.tile) + ' ' + d.best.shanten + ' 向聽 · 有效牌 ' + d.best.ukeire + ' 張</b><small>危險度：' + esc(d.best.dangerLabel) + '</small></div>';
        if (d.safest && d.safest.tile !== d.best.tile){
          body += '<div class="ai-compare-box"><span>安全首選</span><b>' + aiTileHtml(d.safest.tile) + ' ' + d.safest.shanten + ' 向聽 · 有效牌 ' + d.safest.ukeire + ' 張</b><small>危險度：' + esc(d.safest.dangerLabel) + '</small></div>';
        }
        body += '</div>';
        if (d.probabilities && d.probabilities.length){
          body += '<div class="ai-probs-head"><span class="rr-label">打出每張牌嘅模型機率</span><span class="room-fine">本地規則模型估算；合計 100%</span></div><div class="ai-probs">'
            + d.probabilities.map(function(c){
              var isActual = c.tile === d.actual.tile;
              return '<div class="ai-prob-row' + (isActual ? ' is-actual' : '') + '">'
                + '<span class="ai-prob-tile">' + aiTileHtml(c.tile) + (isActual ? '<small>實際</small>' : '') + '</span>'
                + '<span class="ai-prob-track"><span class="ai-prob-fill" style="width:' + Math.max(0, Math.min(100, c.probability)).toFixed(1) + '%"></span></span>'
                + '<b class="ai-prob-pct">' + c.probability.toFixed(1) + '%</b>'
                + '<span class="ai-prob-meta">' + c.shanten + ' 向聽 · 有效牌 ' + c.ukeire + ' 張 · 危險 ' + esc(c.dangerLabel) + '</span></div>';
            }).join('') + '</div>';
        }
      }
      body += '<ul class="ai-why">' + (d.why || []).map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    } else if (d.type === 'call'){
      body += '<div class="ai-hand-line"><span class="rr-label">鳴牌</span><span class="ai-tiles">' + aiTileHtml(d.calledTile) + ' ← ' + (d.ownTiles || []).map(aiTileHtml).join('') + '</span><span class="room-fine">' + esc(d.fromName || '') + ' 打出</span></div>';
      body += '<div class="ai-compare">'
        + '<div class="ai-compare-box"><span>鳴牌前</span><b>' + d.beforeShanten + ' 向聽 · 有效牌 ' + d.beforeUkeire + ' 張</b><small>' + d.beforeUkeireTypes + ' 種</small></div>'
        + '<div class="ai-compare-box' + (d.tone === 'good' ? ' ai-good' : '') + '"><span>鳴牌後（最佳捨牌）</span><b>' + d.afterShanten + ' 向聽 · 有效牌 ' + d.afterUkeire + ' 張</b><small>' + (d.afterUkeireTypes == null ? '' : d.afterUkeireTypes + ' 種') + '</small></div>'
        + '</div>';
      body += '<ul class="ai-why">' + (d.why || []).map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    } else if (d.type === 'pass'){
      body += '<div class="ai-hand-line"><span class="rr-label">別家打出</span><span class="ai-tiles">' + aiTileHtml(d.calledTile) + '</span><span class="room-fine">' + esc(d.fromName || '') + ' 打出 · 可鳴：' + esc(d.availableLabels || '') + '</span></div>';
      body += '<div class="ai-compare">'
        + '<div class="ai-compare-box ai-good"><span>實際：唔鳴</span><b>' + d.beforeShanten + ' 向聽 · 有效牌 ' + d.beforeUkeire + ' 張</b><small>' + d.beforeUkeireTypes + ' 種</small></div>'
        + '<div class="ai-compare-box"><span>若' + esc(d.bestOption.label) + '（最佳捨牌）</span><b>' + d.afterShanten + ' 向聽 · 有效牌 ' + d.afterUkeire + ' 張</b><small>' + (d.afterUkeireTypes == null ? '' : d.afterUkeireTypes + ' 種') + '</small></div>'
        + '</div>';
      body += '<ul class="ai-why">' + (d.why || []).map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    } else if (d.type === 'riichi'){
      body += '<div class="ai-hand-line"><span class="rr-label">立直後打</span><span class="ai-tiles">' + aiTileHtml(d.afterDiscard) + '</span>'
        + (d.waits && d.waits.length ? '<span class="room-fine">待牌：</span><span class="ai-tiles">' + d.waits.map(function(w){ return '<span class="ai-wait">' + aiTileHtml(w.tile) + '<small>×' + w.remaining + '</small></span>'; }).join('') + '</span>' : '')
        + '</div>';
      body += '<ul class="ai-why">' + (d.why || []).map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    }
    return '<details class="ai-decision ai-tone-' + esc(d.tone || 'neutral') + '"><summary>'
      + '<span class="ai-badge ai-badge-' + esc(d.tone || 'neutral') + '">' + esc(d.verdict) + '</span>'
      + '<span class="ai-dec-title">' + title + '</span>'
      + '<span class="ai-dec-facts">' + esc(d.facts || '') + '</span>'
      + (d.verdictText && d.type !== 'discard' ? '<span class="ai-dec-sub">' + esc(d.verdictText) + '</span>' : '')
      + '</summary><div class="ai-dec-body">' + body + '</div></details>';
  }
  function aiReviewHtml(v){
    ensureAiState(v);
    var ai = S.ai;
    var html = '<section class="ai-review" id="aiReview"><div class="ai-review-head"><div><span class="eyebrow">AI REVIEW</span><h2>每位玩家 · AI 檢討</h2>'
      + '<p class="room-fine">對局完結後先出現：逐位玩家檢討每次捨牌、碰／上／明槓、立直，以及別家捨牌時能碰／上但冇鳴嘅決定；捨牌附每張牌嘅模型機率。</p></div></div>';
    if (ai.loading){
      return html + '<div class="ai-loading">AI 正在分析全場牌譜…</div></section>';
    }
    if (ai.error){
      return html + '<div class="ai-error">AI 分析失敗：' + esc(ai.error) + ' <button class="room-btn small" id="btnRunAi" type="button">再試一次</button></div></section>';
    }
    if (!ai.data){
      return html + '<button class="room-btn primary" id="btnRunAi" type="button">開始 AI 分析</button>'
        + '<p class="room-fine ai-note">用本地牌理引擎分析整場牌譜：向聽、有效牌、危險度、立直代價及每次可鳴牌機會。無需上傳，唔會呼叫外部 AI 服務。</p></section>';
    }
    var data = ai.data, tAll = data.totals;
    var playerSel = S.aiPlayer;
    if (playerSel !== 'all' && !(data.players && data.players[Number(playerSel)])) playerSel = 'all';
    var t = playerSel === 'all' ? tAll : data.players[Number(playerSel)].summary;
    function matchesPlayer(d){ return playerSel === 'all' || d.player === Number(playerSel); }
    function matchesFilter(d){
      if (S.aiFilter === 'all') return true;
      return d.type === S.aiFilter;
    }
    html += '<div class="ai-players">'
      + '<button type="button" class="ai-player' + (playerSel === 'all' ? ' active' : '') + '" data-ai-player="all">全場 <small>' + tAll.total + '</small></button>'
      + (data.players || []).map(function(pl){
        return '<button type="button" class="ai-player' + (playerSel === String(pl.seat) ? ' active' : '') + '" data-ai-player="' + pl.seat + '">' + esc(pl.name) + ' <small>' + pl.summary.total + '</small></button>';
      }).join('') + '</div>';
    html += '<p class="ai-overview">' + esc((playerSel === 'all' ? '' : data.players[Number(playerSel)].name + '：') + aiOverviewText(t)) + '</p>';
    html += '<div class="ai-stats">'
      + '<div class="ai-stat"><b>' + t.discard.total + '</b><span>捨牌</span><small>最佳 ' + t.discard.best + ' · 可接受 ' + t.discard.ok + ' · 可改善 ' + t.discard.improve + '</small></div>'
      + '<div class="ai-stat"><b>' + t.call.total + '</b><span>副露</span><small>有助 ' + t.call.good + ' · 需權衡 ' + t.call.neutral + ' · 倒退 ' + t.call.warn + '</small></div>'
      + '<div class="ai-stat"><b>' + (t.pass ? t.pass.total : 0) + '</b><span>可鳴冇鳴</span><small>唔鳴合理 ' + (t.pass ? t.pass.good : 0) + ' · 可考慮 ' + (t.pass ? t.pass.warn : 0) + '</small></div>'
      + '<div class="ai-stat"><b>' + t.riichi.total + '</b><span>立直</span><small>合理 ' + t.riichi.good + ' · 待牌少 ' + t.riichi.neutral + ' · 有問題 ' + t.riichi.warn + '</small></div>'
      + '</div>';

    var warns = [];
    data.hands.forEach(function(h){ h.decisions.forEach(function(d){ if (matchesPlayer(d) && (d.tone === 'warn' || (d.tone === 'neutral' && d.priority > 0))) warns.push(d); }); });
    warns.sort(function(a, b){ return (b.priority || 0) - (a.priority || 0); });
    if (warns.length){
      html += '<div class="ai-focus"><h3>優先留意</h3><ul>'
        + warns.slice(0, 5).map(function(d){
          return '<li><b>' + esc(d.handLabel) + '</b> · ' + aiDecisionTitle(d) + ' <span class="ai-badge ai-badge-' + esc(d.tone) + '">' + esc(d.verdict) + '</span></li>';
        }).join('') + '</ul></div>';
    }

    var filters = [['all', '全部'], ['discard', '捨牌'], ['call', '副露'], ['pass', '可鳴冇鳴'], ['riichi', '立直']];
    html += '<div class="ai-filters">' + filters.map(function(f){
      var count = f[0] === 'all' ? t.total : (f[0] === 'call' ? t.call.total : (f[0] === 'pass' ? (t.pass ? t.pass.total : 0) : (f[0] === 'riichi' ? t.riichi.total : t.discard.total)));
      return '<button type="button" class="ai-filter' + (S.aiFilter === f[0] ? ' active' : '') + '" data-ai-filter="' + f[0] + '">' + f[1] + ' <small>' + count + '</small></button>';
    }).join('') + '</div>';

    var shown = 0;
    data.hands.forEach(function(h){
      var list = h.decisions.filter(function(d){ return matchesPlayer(d) && matchesFilter(d); });
      if (!list.length) return;
      shown += list.length;
      var open = h.handIndex === S.review.handIndex || S.aiFilter !== 'all' || playerSel !== 'all' ? ' open' : '';
      html += '<details class="ai-hand"' + open + '><summary><b>' + esc(h.label) + '</b> <span class="room-fine">' + list.length + ' 個決策</span></summary><div class="ai-decisions">' + list.map(renderAiDecision).join('') + '</div></details>';
    });
    if (!shown) html += '<div class="rev-empty">呢個篩選冇可分析嘅決策。</div>';
    html += '<p class="room-fine ai-note">本機牌理 AI：只使用當時玩家可見嘅資料；「最佳／可改善」係資訊集下嘅啟發式評估，唔知玩家當時諗法，亦唔代表實際結果優劣。未包含完整役種、符數及點數期望值；可鳴冇鳴只計碰／上／明槓，唔包見逃榮和。「打出每張牌機率」係本機規則模型 softmax 估算（合計 100%），唔係公開牌譜大數據訓練結果。</p></section>';
    return html;
  }
  function ensureReviewState(v){
    var M = v.match;
    if (!S.review || S.review.code !== v.code || S.review.handIndex == null || !M.hands[S.review.handIndex]){
      S.review = { code: v.code, handIndex: M.hands.length - 1, stepIndex: null };
    }
  }
  function renderReviewHtml(v){
    var M = v.match;
    if (!M) return '<div class="room-panel">載入牌譜中…</div>';
    ensureReviewState(v);
    var hi = S.review.handIndex, hand = M.hands[hi];
    var steps = buildReviewSteps(hand);
    if (S.review.stepIndex == null || S.review.stepIndex >= steps.length) S.review.stepIndex = steps.length - 1;
    var step = steps[S.review.stepIndex];
    var st = T.deriveHand(hand, M.config, step.upto);
    var html = '';

    html += '<div class="rev-final"><span class="rr-label">最終成績</span>' + (v.final || []).map(function(r){
      return '<span class="final-chip"><b>' + r.rank + '</b>' + esc(r.name) + ' ' + fmt(r.score) + ' <small>' + (r.pt > 0 ? '+' : '') + r.pt.toFixed(1) + ' pt</small></span>';
    }).join('') + '</div>';

    var doraHtml = '';
    if (hand.initialDora) doraHtml += doraGroupHtml('本局寶牌', [hand.initialDora]);
    if (st.kanDoraIndicators && st.kanDoraIndicators.length) doraHtml += doraGroupHtml('槓寶牌', st.kanDoraIndicators);
    if (st.result && st.result.type === 'win' && st.result.uraIndicators && st.result.uraIndicators.length) doraHtml += doraGroupHtml('裡寶牌', st.result.uraIndicators);
    html += '<div class="rev-top"><div class="rev-title"><span class="eyebrow">ROUND RECORD</span><h1>' + esc(hand.label) + '</h1>'
      + '<div class="rev-meta"><span class="meta-chip">本場 ' + hand.honba + '</span><span class="meta-chip">供託 ' + hand.kyoutaku + '</span><span class="meta-chip">莊 ' + esc(M.names[hand.dealer]) + '</span></div></div>'
      + (doraHtml ? '<div class="rev-dora">' + doraHtml + '</div>' : '') + '</div>';

    html += aiReviewHtml(v);

    var tabs = M.hands.map(function(h, i){
      return '<button type="button" class="rev-hand-tab' + (i === hi ? ' active' : '') + '" data-rev-hand="' + i + '">' + esc(h.label) + '<small>' + esc(handResultLabel(h)) + '</small></button>';
    }).join('');
    var opts = steps.map(function(s, i){ return '<option value="' + i + '"' + (i === S.review.stepIndex ? ' selected' : '') + '>' + esc(s.label) + '</option>'; }).join('');
    html += '<div class="rev-controls"><div class="rev-hand-tabs">' + tabs + '</div>'
      + '<div class="rev-turnbar"><button type="button" class="arrow" id="revPrevStep"' + (S.review.stepIndex <= 0 ? ' disabled' : '') + ' aria-label="上一巡">‹</button>'
      + '<label class="turn-pick">第幾巡 <select id="revTurnSelect" aria-label="選擇第幾巡">' + opts + '</select></label>'
      + '<button type="button" class="arrow" id="revNextStep"' + (S.review.stepIndex >= steps.length - 1 ? ' disabled' : '') + ' aria-label="下一巡">›</button>'
      + '<span class="turn-hint">一巡＝莊家先捨，四家各捨一次；「配牌」為開局</span>'
      + '<span class="hand-pos">第 ' + (hi + 1) + ' / ' + M.hands.length + ' 局</span></div></div>';

    if (st.result){
      html += '<div class="rev-result-banner">' + resultSentence(st.result, M.names)
        + (st.result.uraIndicators && st.result.uraIndicators.length ? ' · 裡寶牌已列於右上' : '')
        + '<br>' + deltasHtml(st.result, M.names) + '</div>';
    }

    if (!st.setupComplete){
      html += '<div class="rev-empty">這個牌譜尚未完成配牌／設定寶牌指示牌。<br>可按上面其他局數查看已完成的牌譜。</div>';
      return html;
    }

    for (var i = 0; i < 4; i++){
      var pname = M.names[i];
      var arr = (st.hands[i] || []).slice(), drawn = null;
      if (st.turn === i && st.phase === 'discard' && st.drawnTile){
        for (var di = 0; di < arr.length; di++) if (T.sameTile(arr[di], st.drawnTile)){ drawn = arr[di]; arr.splice(di, 1); break; }
      }
      arr = T.sortCodes(arr);
      var handHtml = arr.map(function(t){ return MT.html(t, ''); }).join('')
        + (drawn ? '<span class="draw-gap"></span>' + MT.html(drawn, '') : '');
      var isWinner = st.result && st.result.type === 'win' && st.result.winner === i;
      var tags = i === hand.dealer ? '<span class="tag dealer">莊</span>' : '';
      if (st.riichi[i]) tags += '<span class="tag riichi">立直</span>';
      if (isWinner) tags += '<span class="tag win">和了</span>';
      if (st.result && st.result.type === 'draw' && st.result.tenpai.indexOf(i) >= 0) tags += '<span class="tag">聽牌</span>';

      var logHtml = '';
      (hand.events || []).slice(0, step.upto).forEach(function(ev){
        if (ev.type === 'draw' && ev.player === i){
          logHtml += '<span class="log-item">' + MT.html(ev.tile, '') + '<span class="log-tag">摸</span></span>';
        } else if (ev.type === 'discard' && ev.player === i){
          logHtml += '<span class="log-item">' + MT.html(ev.tile, '') + '<span class="log-tag">打</span></span>';
        } else if (ev.type === 'riichi' && ev.player === i){
          logHtml += '<span class="log-item riichi"><span class="log-tag">立直</span></span>';
        }
      });
      if (!logHtml) logHtml = '<span class="room-fine">—</span>';

      html += '<article class="rev-seat' + (isWinner ? ' is-winner' : '') + '">'
        + '<div class="rev-seat-head"><div class="rev-who"><span class="wind-badge w' + i + '">' + T.WINDS[i] + '</span><span class="rev-name">' + esc(pname) + '</span>' + tags + '<span class="rev-score">' + fmt(st.scores[i]) + '</span></div>'
        + '<div class="rev-river-wrap"><span class="rr-label">牌河</span><div class="rev-river">' + riverHtml(st.rivers[i]) + '</div></div></div>'
        + '<div class="rev-hand-wrap"><div class="rr-label">手牌</div><div class="rev-hand">' + handHtml + '</div>'
        + (st.melds[i].length ? '<div class="rev-melds">' + st.melds[i].map(meldHtml).join('') + '</div>' : '')
        + '<div class="rev-log"><span class="rr-label">摸打紀錄</span><div class="rev-log-tiles">' + logHtml + '</div></div>'
        + '</div></article>';
    }
    return html;
  }
  function rerenderReview(){
    if (S.view && S.view.match) $('#reviewContent').innerHTML = renderReviewHtml(S.view);
  }
  function reviewStepCount(){
    var M = S.view && S.view.match; if (!M) return 1;
    return buildReviewSteps(M.hands[S.review.handIndex]).length;
  }
  function handleReviewClick(e){
    if (!S.review || !S.view || !S.view.match) return;
    if (e.target.closest('#btnRunAi')){ runAiAnalysis(); return; }
    var ap = e.target.closest('[data-ai-player]');
    if (ap){ S.aiPlayer = ap.dataset.aiPlayer || 'all'; rerenderReview(); return; }
    var af = e.target.closest('[data-ai-filter]');
    if (af){ S.aiFilter = af.dataset.aiFilter || 'all'; rerenderReview(); return; }
    var hb = e.target.closest('[data-rev-hand]');
    if (hb){ S.review.handIndex = Number(hb.dataset.revHand); S.review.stepIndex = null; rerenderReview(); return; }
    if (e.target.closest('#revPrevStep')){ if (S.review.stepIndex > 0){ S.review.stepIndex--; rerenderReview(); } return; }
    if (e.target.closest('#revNextStep')){ if (S.review.stepIndex < reviewStepCount() - 1){ S.review.stepIndex++; rerenderReview(); } return; }
  }
  function handleReviewChange(e){
    if (!e.target || e.target.id !== 'revTurnSelect' || !S.review) return;
    S.review.stepIndex = Number(e.target.value);
    rerenderReview();
  }

  /* --------------------------------------------------------------- init */
  async function init(){
    initHome();
    if (!API_BASE && /(^|\.)github\.io$/i.test(location.hostname)){
      notice('四人連線需要後端：請在自己電腦執行 node server.js（預設 http://localhost:8787/room.html），或部署 server.js 後在下面「連線伺服器」填 API URL。');
    }
    $('#lobbyContent').addEventListener('click', handleLobbyClick);
    $('#tableContent').addEventListener('click', handleTableClick);
    $('#reviewContent').addEventListener('click', handleReviewClick);
    $('#reviewContent').addEventListener('change', handleReviewChange);
    $('#modal').addEventListener('click', function(e){ if (e.target === this) closeModalFromOutside(); });
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && modalCancel) closeModalFromOutside(); });
    window.addEventListener('beforeunload', function(){ disconnectSocket(); });
    var room = qs.get('room');
    var savedName = '';
    try { savedName = localStorage.getItem(LS_NAME) || ''; } catch(e){}
    if (room && savedName){
      S.name = savedName;
      await joinRoom(room.toUpperCase(), savedName);
    }
  }
  init();
})();
