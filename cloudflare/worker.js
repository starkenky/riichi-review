/* 牌譜復盤室 —— Cloudflare Workers + Durable Objects 版（免費 plan 友善）
 * 每個房號對應一個 RoomDO；房狀態持久化在 Durable Object storage。
 * HTTP：/api/create /api/join /api/action /api/state
 * 即時更新：/api/ws?code=...&clientId=...（WebSocket，取代 450ms 輪詢）
 * 前端仍是 GitHub Pages 的 room.html；到首頁「連線伺服器」填 Workers URL 即可。
 */
import '../engine.js';
import '../table-engine.js';
import '../bot-engine.js';

const TableEngine = globalThis.TableEngine;
const BotEngine = globalThis.BotEngine;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Max-Age': '86400'
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS)
  });
}
function randomCode(len = 6) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}
function cleanClientId(v) {
  const s = String(v == null ? '' : v).trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(s)) throw new Error('用戶識別碼格式錯誤');
  return s;
}
function cleanName(v, fallback) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return s || fallback || '玩家';
}
function seatOf(room, clientId) {
  for (let i = 0; i < 4; i++) if (room.seats[i] && room.seats[i].clientId === clientId) return i;
  return -1;
}

/* ---- Same room logic as server.js. buildLive/buildView redact other hands until ended. ---- */
function scrubbedResult(r) { return r ? JSON.parse(JSON.stringify(r)) : null; }
function buildLive(match, hand, seat, config) {
  const st = TableEngine.deriveHand(hand, config);
  const submitted = hand.initialHands.map(h => Array.isArray(h) && h.length === 13);
  const players = [0, 1, 2, 3].map(function (i) {
    const isMe = i === seat;
    let handTiles = null;
    if (st.phase === 'setup') handTiles = isMe && hand.initialHands[i] ? hand.initialHands[i].slice() : null;
    else handTiles = isMe ? st.hands[i].slice() : null;
    return {
      seat: i, name: match.names[i], score: st.scores[i],
      handCount: st.phase === 'setup' ? (submitted[i] ? 13 : 0) : st.hands[i].length,
      hand: handTiles,
      melds: st.melds[i].map(m => ({ kind: m.kind, tiles: m.tiles.slice(), closed: !!m.closed, added: !!m.added, called: m.called || null, from: m.from == null ? null : m.from })),
      rivers: st.rivers[i].map(r => ({ tile: r.tile, tsumogiri: !!r.tsumogiri, riichi: !!r.riichi })),
      riichi: !!st.riichi[i]
    };
  });
  const live = {
    handIndex: hand.index, label: hand.label, dealer: hand.dealer, honba: hand.honba,
    kyoutaku: hand.kyoutaku, phase: st.phase, turn: st.turn,
    doraIndicators: st.doraIndicators.slice(),
    doraSet: !!hand.initialDora, submitted: submitted,
    setup: { submitted: submitted.slice(), doraSet: !!hand.initialDora, dora: hand.initialDora || null },
    scores: st.scores.slice(), kyoutakuNow: st.kyoutaku, players: players,
    lastDiscard: st.lastDiscard ? { player: st.lastDiscard.player, tile: st.lastDiscard.tile, tsumogiri: !!st.lastDiscard.tsumogiri, riichi: !!st.lastDiscard.riichi } : null,
    drawnTile: seat >= 0 && st.phase === 'discard' && st.turn === seat ? (st.drawnTile || null) : null,
    riichiPlayers: st.riichiPlayers.slice()
  };
  if (hand.result) live.result = scrubbedResult(hand.result);
  const prev = match.hands.length >= 2 ? match.hands[match.hands.length - 2] : null;
  if (prev && prev.result) live.lastResult = scrubbedResult(prev.result);
  return live;
}
function botSeatsOf(room) {
  const out = [];
  for (let i = 0; i < 4; i++) if (room.seats[i] && room.seats[i].isBot) out.push(i);
  return out;
}
function buildView(room, clientId) {
  const seat = seatOf(room, clientId);
  const bots = botSeatsOf(room);
  const view = {
    ok: true, code: room.code, status: room.status,
    isOwner: room.ownerId === clientId, youSeat: seat, youName: room.names[clientId] || '',
    ownerSeat: seatOf(room, room.ownerId),
    seats: room.seats.map(s => s ? { name: s.name, occupied: true, isBot: !!s.isBot, isOwner: s.clientId === room.ownerId, isYou: s.clientId === clientId } : null),
    config: room.config,
    names: room.match ? room.match.names : room.seats.map(s => s ? s.name : null),
    serverTime: Date.now()
  };
  view.bot = { enabled: bots.length > 0, canDrive: room.ownerId === clientId && bots.length > 0 && room.status === 'playing', pending: false };
  if (room.status === 'lobby') { view.lobby = true; return view; }
  view.matchInfo = {
    round: room.match.round, dealer: room.match.dealer, honba: room.match.honba,
    kyoutaku: room.match.kyoutaku, scores: room.match.scores.slice(),
    handCount: room.match.hands.length, ended: !!room.match.ended
  };
  if (room.status === 'ended') {
    view.ended = true; view.match = room.match;
    view.final = room.match.final || TableEngine.finalResult(room.match);
    return view;
  }
  const hand = TableEngine.currentHand(room.match);
  view.live = buildLive(room.match, hand, seat, room.match.config);
  if (bots.length) {
    try { view.bot.pending = !!BotEngine.nextBotAction(room.match, bots, room.code); }
    catch (e) { view.bot.error = e.message; }
  }
  view.match = null;
  return view;
}
function touch(room) { room.updatedAt = Date.now(); }
function doAction(room, clientId, action) {
  if (!action || typeof action.type !== 'string') throw new Error('動作格式錯誤');
  const type = action.type;
  touch(room);
  if (type === 'sit') {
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
  if (type === 'unsit') {
    if (room.status !== 'lobby') throw new Error('對局已開始，不能離座');
    const old = seatOf(room, clientId);
    if (old >= 0) room.seats[old] = null;
    return;
  }
  if (type === 'setConfig') {
    if (room.ownerId !== clientId) throw new Error('只有房主可以更改規則');
    if (room.status !== 'lobby') throw new Error('對局已開始，不能更改規則');
    room.config = TableEngine.normalizeConfig(action.config || {});
    return;
  }
  if (type === 'addBots') {
    if (room.ownerId !== clientId) throw new Error('只有房主可以加入電腦玩家');
    if (room.status !== 'lobby') throw new Error('對局已開始，不能加入電腦玩家');
    let ownSeat = seatOf(room, clientId);
    if (ownSeat < 0) {
      let empty = -1;
      for (let i = 0; i < 4; i++) if (!room.seats[i]) { empty = i; break; }
      if (empty < 0) throw new Error('座位已滿');
      const ownName = cleanName(room.names[clientId], '房主');
      room.names[clientId] = ownName;
      room.seats[empty] = { clientId: clientId, name: ownName };
      ownSeat = empty;
    }
    const botNames = ['電腦一', '電腦二', '電腦三'];
    const existing = room.seats.filter(s => s && s.isBot).length;
    let added = 0;
    for (let i = 0; i < 4; i++) {
      if (room.seats[i]) continue;
      if (existing + added >= 3) break;
      room.seats[i] = { clientId: 'bot-' + room.code + '-' + i, name: botNames[existing + added] || ('電腦' + (existing + added + 1)), isBot: true };
      added++;
    }
    if (!added) throw new Error('已經有三張電腦玩家座位或沒有空位');
    return;
  }
  if (type === 'start') {
    if (room.ownerId !== clientId) throw new Error('只有房主可以開始對局');
    if (room.status !== 'lobby') throw new Error('對局已開始');
    if (!room.seats.every(Boolean)) throw new Error('四位玩家都入座後才可開始');
    room.match = TableEngine.createMatch(room.config, room.seats.map(s => s.name));
    room.status = 'playing';
    return;
  }
  if (type === 'setHand') {
    const seat = seatOf(room, clientId);
    if (seat < 0) throw new Error('請先入座');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    TableEngine.applyAction(room.match, seat, { type: 'setHand', tiles: action.tiles });
    return;
  }
  if (type === 'setDora') {
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    const seat = seatOf(room, clientId);
    const hand = TableEngine.currentHand(room.match);
    if (room.ownerId !== clientId && seat !== hand.dealer) throw new Error('只有房主或莊家可以設定寶牌指示牌');
    TableEngine.applyAction(room.match, 0, { type: 'setDora', tile: action.tile });
    return;
  }
  if (type === 'event') {
    const seat = seatOf(room, clientId);
    if (seat < 0) throw new Error('請先入座');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    TableEngine.applyAction(room.match, seat, { type: 'event', event: action.event || {} });
    if (room.match.ended) room.status = 'ended';
    return;
  }
  if (type === 'botStep') {
    if (room.ownerId !== clientId) throw new Error('只有房主可以推動電腦玩家');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    const bots = botSeatsOf(room);
    if (!bots.length) return;
    const botAct = BotEngine.nextBotAction(room.match, bots, room.code);
    if (!botAct) return;
    if (botAct.type === 'setupHand') {
      TableEngine.applyAction(room.match, botAct.seat, { type: 'setHand', tiles: botAct.tiles });
    } else if (botAct.type === 'setupDora') {
      TableEngine.applyAction(room.match, 0, { type: 'setDora', tile: botAct.tile });
    } else if (botAct.type === 'event') {
      TableEngine.applyAction(room.match, botAct.seat, { type: 'event', event: botAct.event });
      if (room.match.ended) room.status = 'ended';
    }
    return;
  }
  if (type === 'endMatch') {
    if (room.ownerId !== clientId) throw new Error('只有房主可以結束對局');
    if (room.status !== 'playing') throw new Error('對局不在進行中');
    room.match.ended = true; room.match.endedAt = Date.now(); room.match.endReason = 'host';
    room.match.final = TableEngine.finalResult(room.match);
    room.status = 'ended';
    return;
  }
  throw new Error('不支援的動作：' + type);
}

export class RoomDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = null;
  }
  async getRoom() {
    if (this.room) return this.room;
    this.room = (await this.ctx.storage.get('room')) || null;
    return this.room;
  }
  async putRoom() { await this.ctx.storage.put('room', this.room); }
  view(clientId) { const v = buildView(this.room, clientId); v.ws = true; return v; }
  broadcast() {
    if (!this.room) return;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = ws.deserializeAttachment();
        const cid = att && att.clientId;
        if (!cid) continue;
        ws.send(JSON.stringify({ type: 'view', view: this.view(cid) }));
      } catch (e) { /* closed socket */ }
    }
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/api/__create') {
      let body;
      try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'JSON 格式錯誤' }, 400); }
      if (await this.getRoom()) return json({ ok: false, error: '房號碰撞，請重試' }, 409);
      try {
        const clientId = cleanClientId(body.clientId);
        const code = String(body.code || '').toUpperCase();
        if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error('房號格式錯誤');
        this.room = {
          code: code, createdAt: Date.now(), updatedAt: Date.now(),
          ownerId: clientId, status: 'lobby', names: {}, seats: [null, null, null, null],
          config: TableEngine.normalizeConfig(body.config || {}), match: null
        };
        this.room.names[clientId] = cleanName(body.name, '房主');
        await this.putRoom();
        return json(this.view(clientId));
      } catch (e) { return json({ ok: false, error: e.message }, 400); }
    }
    const room = await this.getRoom();
    if (!room) return json({ ok: false, error: '找不到房間' }, 404);
    if (url.pathname === '/api/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: '需要 WebSocket' }, 426);
      let clientId;
      try { clientId = cleanClientId(url.searchParams.get('clientId')); }
      catch (e) { return json({ ok: false, error: e.message }, 400); }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ clientId: clientId });
      server.send(JSON.stringify({ type: 'view', view: this.view(clientId) }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/api/state') {
      let clientId;
      try { clientId = cleanClientId(url.searchParams.get('clientId')); }
      catch (e) { return json({ ok: false, error: e.message }, 400); }
      return json(this.view(clientId));
    }
    if (request.method === 'POST' && (url.pathname === '/api/join' || url.pathname === '/api/action')) {
      let body;
      try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'JSON 格式錯誤' }, 400); }
      let clientId;
      try { clientId = cleanClientId(body.clientId); }
      catch (e) { return json({ ok: false, error: e.message }, 400); }
      if (url.pathname === '/api/join') {
        if (body.name) room.names[clientId] = cleanName(body.name, room.names[clientId] || '玩家');
        room.updatedAt = Date.now();
        await this.putRoom();
        this.broadcast();
        return json(this.view(clientId));
      }
      try { doAction(room, clientId, body.action || {}); }
      catch (e) {
        const v = this.view(clientId); v.ok = false; v.error = e.message;
        return json(v, 400);
      }
      await this.putRoom();
      this.broadcast();
      return json(this.view(clientId));
    }
    return json({ ok: false, error: '找不到 API' }, 404);
  }
  async webSocketMessage(ws, message) {
    let data;
    try { data = JSON.parse(message); } catch (e) { return; }
    if (data && data.type === 'ping') {
      try { ws.send(JSON.stringify({ type: 'pong' })); } catch (e) { /* ignore */ }
    }
  }
  async webSocketClose(ws, code, reason) {
    try { ws.close(code || 1000, reason || 'bye'); } catch (e) { /* already closed */ }
  }
  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch (e) { /* ignore */ }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/api/health') {
      return json({ ok: true, service: 'riichi-review-room-do', ws: true, time: Date.now() });
    }
    if (!url.pathname.startsWith('/api/')) {
      return json({ ok: true, service: 'riichi-review-room-do', hint: 'Use the GitHub Pages room.html and set this Worker URL as API base.' });
    }
    if (request.method === 'POST' && url.pathname === '/api/create') {
      let body;
      try { body = await request.clone().json(); } catch (e) { return json({ ok: false, error: 'JSON 格式錯誤' }, 400); }
      try { cleanClientId(body.clientId); } catch (e) { return json({ ok: false, error: e.message }, 400); }
      for (let tries = 0; tries < 8; tries++) {
        const code = randomCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const resp = await stub.fetch('https://room.internal/api/__create', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({}, body, { code: code }))
        });
        if (resp.status !== 409) return resp;
      }
      return json({ ok: false, error: '未能建立房間，請重試' }, 500);
    }
    if (request.method === 'POST' && (url.pathname === '/api/join' || url.pathname === '/api/action')) {
      let body;
      try { body = await request.clone().json(); } catch (e) { return json({ ok: false, error: 'JSON 格式錯誤' }, 400); }
      const code = String(body.code || '').trim().toUpperCase();
      if (!code) return json({ ok: false, error: '缺少房號' }, 400);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    }
    if (url.pathname === '/api/state' || url.pathname === '/api/ws') {
      const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
      if (!code) return json({ ok: false, error: '缺少房號' }, 400);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    }
    return json({ ok: false, error: '找不到 API' }, 404);
  }
};
