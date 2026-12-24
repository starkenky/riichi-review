#!/usr/bin/env node
/* 牌譜復盤室 —— 四人連線對局後端（零第三方依賴；Node 18+）。
 * 啟動：node server.js       （預設 http://0.0.0.0:8787/）
 * 環境變數：PORT、HOST、DATA_FILE（可選；保存已建立房間，重啟後仍可翻看牌譜）
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const TableEngine = require('./table-engine.js');
const BotEngine = require('./bot-engine.js');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = process.env.DATA_FILE || '';
const rooms = new Map();

/* Optional persistence: room snapshots are small JSON. */
function loadRooms(){
  if (!DATA_FILE) return;
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && raw.rooms) Object.keys(raw.rooms).forEach(function(code){ rooms.set(code, raw.rooms[code]); });
  } catch(e){ /* fresh start */ }
}
let saveTimer = null;
function persistSoon(){
  if (!DATA_FILE) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function(){
    try {
      const obj = { v: 1, savedAt: Date.now(), rooms: {} };
      rooms.forEach(function(room, code){ obj.rooms[code] = room; });
      fs.writeFileSync(DATA_FILE, JSON.stringify(obj));
    } catch(e){ console.error('persist failed:', e.message); }
  }, 150);
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(){
  for (let tries = 0; tries < 20; tries++){
    let s = '';
    for (let i = 0; i < 6; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
    if (!rooms.has(s)) return s;
  }
  throw new Error('無法建立房號');
}
function cleanClientId(v){
  const s = String(v == null ? '' : v).trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(s)) throw new Error('用戶識別碼格式錯誤');
  return s;
}
function cleanName(v, fallback){
  let s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return s || fallback || '玩家';
}
function seatOf(room, clientId){
  for (let i = 0; i < 4; i++) if (room.seats[i] && room.seats[i].clientId === clientId) return i;
  return -1;
}
function newRoom(ownerId, name){
  const code = newCode();
  const room = {
    code: code, createdAt: Date.now(), updatedAt: Date.now(),
    ownerId: ownerId, status: 'lobby',
    names: {}, seats: [null, null, null, null],
    config: TableEngine.normalizeConfig({}), match: null
  };
  room.names[ownerId] = cleanName(name, '房主');
  rooms.set(code, room);
  return room;
}
function touch(room){ room.updatedAt = Date.now(); persistSoon(); }

function scrubbedResult(r){
  return r ? JSON.parse(JSON.stringify(r)) : null;
}
function buildLive(match, hand, seat, config){
  const st = TableEngine.deriveHand(hand, config);
  const submitted = hand.initialHands.map(function(h){ return Array.isArray(h) && h.length === 13; });
  const players = [0, 1, 2, 3].map(function(i){
    const isMe = i === seat;
    let handTiles = null;
    if (st.phase === 'setup') handTiles = isMe && hand.initialHands[i] ? hand.initialHands[i].slice() : null;
    else handTiles = isMe ? st.hands[i].slice() : null;
    return {
      seat: i, name: match.names[i], score: st.scores[i],
      handCount: st.phase === 'setup' ? (submitted[i] ? 13 : 0) : st.hands[i].length,
      hand: handTiles,
      melds: st.melds[i].map(function(m){ return { kind: m.kind, tiles: m.tiles.slice(), closed: !!m.closed, added: !!m.added, called: m.called || null, from: m.from == null ? null : m.from }; }),
      rivers: st.rivers[i].map(function(r){ return { tile: r.tile, tsumogiri: !!r.tsumogiri, riichi: !!r.riichi }; }),
      riichi: !!st.riichi[i]
    };
  });
  const live = {
    handIndex: hand.index, label: hand.label, dealer: hand.dealer, honba: hand.honba,
    kyoutaku: hand.kyoutaku, phase: st.phase, turn: st.turn,
    doraIndicators: st.doraIndicators.slice(),
    doraSet: !!hand.initialDora,
    submitted: submitted,
    setup: {
      submitted: submitted.slice(), doraSet: !!hand.initialDora,
      dora: hand.initialDora || null
    },
    scores: st.scores.slice(),
    kyoutakuNow: st.kyoutaku,
    players: players,
    lastDiscard: st.lastDiscard ? { player: st.lastDiscard.player, tile: st.lastDiscard.tile, tsumogiri: !!st.lastDiscard.tsumogiri, riichi: !!st.lastDiscard.riichi } : null,
    drawnTile: seat >= 0 && st.phase === 'discard' && st.turn === seat ? (st.drawnTile || null) : null,
    riichiPlayers: st.riichiPlayers.slice()
  };
  if (hand.result) live.result = scrubbedResult(hand.result);
  const prev = match.hands.length >= 2 ? match.hands[match.hands.length - 2] : null;
  if (prev && prev.result) live.lastResult = scrubbedResult(prev.result);
  return live;
}
function botSeatsOf(room){
  const out = [];
  for (let i = 0; i < 4; i++) if (room.seats[i] && room.seats[i].isBot) out.push(i);
  return out;
}
function buildView(room, clientId){
  const seat = seatOf(room, clientId);
  const bots = botSeatsOf(room);
  const view = {
    ok: true, code: room.code, status: room.status,
    isOwner: room.ownerId === clientId,
    youSeat: seat,
    youName: room.names[clientId] || '',
    ownerSeat: seatOf(room, room.ownerId),
    seats: room.seats.map(function(s){ return s ? { name: s.name, occupied: true, isBot: !!s.isBot, isOwner: s.clientId === room.ownerId, isYou: s.clientId === clientId } : null; }),
    config: room.config,
    names: room.match ? room.match.names : room.seats.map(function(s){ return s ? s.name : null; }),
    serverTime: Date.now()
  };
  view.bot = { enabled: bots.length > 0, canDrive: room.ownerId === clientId && bots.length > 0 && room.status === 'playing', pending: false };
  if (room.status === 'lobby'){
    view.lobby = true;
    return view;
  }
  view.matchInfo = {
    round: room.match.round, dealer: room.match.dealer, honba: room.match.honba,
    kyoutaku: room.match.kyoutaku, scores: room.match.scores.slice(),
    handCount: room.match.hands.length, ended: !!room.match.ended
  };
  if (room.status === 'ended'){
    view.ended = true;
    view.match = room.match;
    view.final = room.match.final || TableEngine.finalResult(room.match);
    return view;
  }
  const hand = TableEngine.currentHand(room.match);
  view.live = buildLive(room.match, hand, seat, room.match.config);
  if (bots.length){
    try { view.bot.pending = !!BotEngine.nextBotAction(room.match, bots, room.code); }
    catch(e){ view.bot.error = e.message; }
  }
  view.match = null;
  return view;
}

function sendJson(res, status, obj){
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}
function readJson(req){
  return new Promise(function(resolve, reject){
    let size = 0; const chunks = [];
    req.on('data', function(c){ size += c.length; if (size > 1024 * 1024){ reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', function(){ try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch(e){ reject(new Error('JSON 格式錯誤')); } });
    req.on('error', reject);
  });
}
function doAction(room, clientId, action){
  if (!action || typeof action.type !== 'string') throw new Error('動作格式錯誤');
  const type = action.type;
  touch(room);
  if (type === 'sit'){
    if (room.status !== 'lobby') throw new Error('對局已開始，不能更改座位');
    const seat = Number(action.seat);
    if (!(seat >= 0 && seat < 4)) throw new Error('座位錯誤');
    if (room.seats[seat] && room.seats[seat].clientId !== clientId) throw new Error('這個座位已有人');
    const name = cleanName(action.name, room.names[clientId] || ('玩家' + (seat + 1)));
    room.names[clientId] = name;
    const old = seatOf(room, clientId);
    if (old >= 0) room.seats[old] = null;
    room.seats[seat] = { clientId: clientId, name: name };
    return;
  }
  if (type === 'unsit'){
    if (room.status !== 'lobby') throw new Error('對局已開始，不能離座');
    const old = seatOf(room, clientId);
    if (old >= 0) room.seats[old] = null;
    return;
  }
  if (type === 'setConfig'){
    if (room.ownerId !== clientId) throw new Error('只有房主可以更改規則');
    if (room.status !== 'lobby') throw new Error('對局已開始，不能更改規則');
    room.config = TableEngine.normalizeConfig(action.config || {});
    return;
  }
  if (type === 'addBots'){
    if (room.ownerId !== clientId) throw new Error('只有房主可以加入電腦玩家');
    if (room.status !== 'lobby') throw new Error('對局已開始，不能加入電腦玩家');
    let ownSeat = seatOf(room, clientId);
    if (ownSeat < 0){
      let empty = -1;
      for (let i = 0; i < 4; i++) if (!room.seats[i]){ empty = i; break; }
      if (empty < 0) throw new Error('座位已滿');
      const ownName = cleanName(room.names[clientId], '房主');
      room.names[clientId] = ownName;
      room.seats[empty] = { clientId: clientId, name: ownName };
      ownSeat = empty;
    }
    const botNames = ['電腦一', '電腦二', '電腦三'];
    const existing = room.seats.filter(function(s){ return s && s.isBot; }).length;
    let added = 0;
    for (let i = 0; i < 4; i++){
      if (room.seats[i]) continue;
      if (existing + added >= 3) break;
      room.seats[i] = { clientId: 'bot-' + room.code + '-' + i, name: botNames[existing + added] || ('電腦' + (existing + added + 1)), isBot: true };
      added++;
    }
    if (!added) throw new Error('已經有三張電腦玩家座位或沒有空位');
    return;
  }
  if (type === 'start'){
    if (room.ownerId !== clientId) throw new Error('只有房主可以開始對局');
    if (room.status !== 'lobby') throw new Error('對局已開始');
    if (!room.seats.every(Boolean)) throw new Error('四位玩家都入座後才可開始');
    room.match = TableEngine.createMatch(room.config, room.seats.map(function(s){ return s.name; }));
    room.status = 'playing';
    return;
  }
  if (type === 'setHand'){
    const seat = seatOf(room, clientId);
    if (seat < 0) throw new Error('請先入座');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    TableEngine.applyAction(room.match, seat, { type: 'setHand', tiles: action.tiles });
    return;
  }
  if (type === 'setDora'){
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    const seat = seatOf(room, clientId);
    const hand = TableEngine.currentHand(room.match);
    if (room.ownerId !== clientId && seat !== hand.dealer) throw new Error('只有房主或莊家可以設定寶牌指示牌');
    TableEngine.applyAction(room.match, 0, { type: 'setDora', tile: action.tile });
    return;
  }
  if (type === 'event'){
    const seat = seatOf(room, clientId);
    if (seat < 0) throw new Error('請先入座');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    TableEngine.applyAction(room.match, seat, { type: 'event', event: action.event || {} });
    if (room.match.ended) room.status = 'ended';
    return;
  }
  if (type === 'botStep'){
    if (room.ownerId !== clientId) throw new Error('只有房主可以推動電腦玩家');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    const bots = botSeatsOf(room);
    if (!bots.length) return;
    const botAct = BotEngine.nextBotAction(room.match, bots, room.code);
    if (!botAct) return;
    if (botAct.type === 'setupHand'){
      TableEngine.applyAction(room.match, botAct.seat, { type: 'setHand', tiles: botAct.tiles });
    } else if (botAct.type === 'setupDora'){
      TableEngine.applyAction(room.match, 0, { type: 'setDora', tile: botAct.tile });
    } else if (botAct.type === 'event'){
      TableEngine.applyAction(room.match, botAct.seat, { type: 'event', event: botAct.event });
      if (room.match.ended) room.status = 'ended';
    }
    return;
  }
  if (type === 'endMatch'){
    if (room.ownerId !== clientId) throw new Error('只有房主可以結束對局');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    room.match.ended = true;
    room.match.endedAt = Date.now();
    room.match.endReason = 'host';
    room.match.final = TableEngine.finalResult(room.match);
    room.status = 'ended';
    return;
  }
  throw new Error('不支援的動作：' + type);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.zip': 'application/zip'
};
function serveStatic(req, res, pathname){
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(ROOT, rel));
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, 'index.html')){ res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(filePath, function(err, stat){
    if (err || !stat.isFile()){ res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('找不到檔案'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(filePath).pipe(res);
  });
}

async function handleApi(req, res, url){
  try {
    if (req.method === 'OPTIONS'){
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Max-Age': '86400'
      });
      res.end(); return;
    }
    if (req.method === 'GET' && url.pathname === '/api/health'){
      sendJson(res, 200, { ok: true, service: 'riichi-review-room', rooms: rooms.size, time: Date.now() }); return;
    }
    if (req.method === 'GET' && url.pathname === '/api/state'){
      const code = String(url.searchParams.get('code') || '').toUpperCase();
      const room = rooms.get(code);
      if (!room){ sendJson(res, 404, { ok: false, error: '找不到房間 ' + code }); return; }
      const clientId = cleanClientId(url.searchParams.get('clientId'));
      sendJson(res, 200, buildView(room, clientId)); return;
    }
    if (req.method !== 'POST'){ sendJson(res, 405, { ok: false, error: 'Method not allowed' }); return; }
    const body = await readJson(req);
    if (url.pathname === '/api/create'){
      const clientId = cleanClientId(body.clientId);
      const room = newRoom(clientId, body.name);
      if (body.config) room.config = TableEngine.normalizeConfig(body.config);
      sendJson(res, 200, buildView(room, clientId)); return;
    }
    if (url.pathname === '/api/join'){
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) throw new Error('找不到房間 ' + code);
      const clientId = cleanClientId(body.clientId);
      if (body.name) room.names[clientId] = cleanName(body.name, room.names[clientId] || '玩家');
      if (room.status === 'lobby' && room.ownerId !== clientId && !seatOf(room, clientId) && room.seats.every(Boolean)){
        // 座位已滿仍容許先連線看大廳；入座時會再檢查
      }
      sendJson(res, 200, buildView(room, clientId)); return;
    }
    if (url.pathname === '/api/action'){
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) throw new Error('找不到房間 ' + code);
      const clientId = cleanClientId(body.clientId);
      try { doAction(room, clientId, body.action || {}); }
      catch(e){ sendJson(res, 400, Object.assign({ ok: false, error: e.message }, buildView(room, clientId))); return; }
      sendJson(res, 200, buildView(room, clientId)); return;
    }
    sendJson(res, 404, { ok: false, error: '找不到 API' });
  } catch(e){
    sendJson(res, 400, { ok: false, error: e.message });
  }
}

const server = http.createServer(function(req, res){
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch(e){ res.writeHead(400); res.end('Bad request'); return; }
  if (url.pathname.startsWith('/api/')) { handleApi(req, res, url); return; }
  if (req.method === 'GET' || req.method === 'HEAD') { serveStatic(req, res, url.pathname); return; }
  res.writeHead(405); res.end('Method not allowed');
});

loadRooms();
if (require.main === module){
  server.listen(PORT, HOST, function(){
    console.log('牌譜復盤室連線伺服器運行中： http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT + '/room.html');
  });
}
module.exports = { server: server, rooms: rooms, buildView: buildView, doAction: doAction };
