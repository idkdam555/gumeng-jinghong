// 《故梦惊鸿》多人实时剧本杀 —— 服务端
// Express 提供静态前端 + Socket.IO 做房间/阶段实时同步

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const script = require('./data/script');

const { phases, deathReport, publicClues, roles, reveal } = script;
const KILLER_ID = 'luqingye';
const ROLE_NAME = Object.fromEntries(roles.map(r => [r.id, r.name]));
const ROLES_SUMMARY = roles.map(r => ({ id: r.id, name: r.name }));

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.json({ ok: true, title: script.meta.title }));

const PORT = process.env.PORT || 3000;
const rooms = new Map();

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function newPid() {
  return Math.random().toString(36).slice(2, 10);
}

function roomState(room) {
  return {
    code: room.code,
    hostPid: room.hostPid,
    started: room.started,
    phaseIndex: room.phaseIndex,
    revealed: room.revealed,
    players: room.players.map(p => ({
      pid: p.pid, name: p.name, roleId: p.roleId,
      roleName: p.roleId ? ROLE_NAME[p.roleId] : null,
      connected: p.connected, isHost: p.pid === room.hostPid
    })),
    publicCluesFound: [...room.publicCluesFound].map(id => publicClues.find(c => c.id === id))
  };
}

function emitPhase(room) {
  const idx = room.phaseIndex;
  const ph = phases[idx];
  const payload = {
    phaseIndex: idx,
    phase: ph,
    dmText: ph.dmText,
    revealed: room.revealed,
    canVote: idx === phases.length - 1 && !room.revealed,
    rolesSummary: ROLES_SUMMARY
  };
  if (idx === 1) payload.deathReport = deathReport;
  if (idx === 2) payload.publicCluePoints = publicClues.map(c => ({ id: c.id, point: c.point }));
  io.to(room.code).emit('phase', payload);

  if (idx === 3) {
    room.players.forEach(p => {
      if (!p.roleId) return;
      const role = roles.find(r => r.id === p.roleId);
      if (role && role.privateClue) io.to(p.socketId).emit('privateClue', { clue: role.privateClue });
    });
  }
}

async function askDM(question, room) {
  if (!process.env.LLM_API_KEY) {
    return `（主持人暂未接通 AI。）当前阶段：${phases[room.phaseIndex].name}。请按剧本推进：搜证、讨论、指认凶手，最终由主持人公布真相。`;
  }
  const sys = `你是剧本杀《故梦惊鸿》的主持人(DM)。背景：1943年秋上海法租界宋公馆，死者宋云裳，真凶陆清野。你负责引导玩家推理，但绝不要在玩家投票前主动剧透真凶身份与核心诡计（延时丝线密室、伪动机误会）。只基于剧本已知事实回答，语气沉稳、有民国韵味。当前阶段：${phases[room.phaseIndex].name}。`;
  try {
    const res = await fetch(process.env.LLM_BASE_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.LLM_API_KEY },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'system', content: sys }, { role: 'user', content: question }],
        max_tokens: 400
      })
    });
    const j = await res.json();
    return (j.choices && j.choices[0] && j.choices[0].message.content || '').trim() || '（AI 暂无回应）';
  } catch (e) {
    return '（AI 生成失败，请稍后再试）';
  }
}

io.on('connection', socket => {
  let code = null;
  let pid = null;

  socket.on('createRoom', ({ name } = {}, cb) => {
    code = genCode();
    pid = newPid();
    const room = {
      code, players: [{ pid, name: (name || '玩家').slice(0, 12), roleId: null, socketId: socket.id, searchCount: 0, connected: true }],
      hostPid: pid, phaseIndex: 0, started: false, publicCluesFound: new Set(), votes: {}, revealed: false
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data = { code, pid };
    if (cb) cb({ ok: true, code, pid, isHost: true });
  });

  socket.on('joinRoom', ({ code: c, name } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在，请检查房号' });
    pid = newPid();
    const player = { pid, name: (name || '玩家').slice(0, 12), roleId: null, socketId: socket.id, searchCount: 0, connected: true };
    room.players.push(player);
    code = c;
    socket.join(c);
    socket.data = { code, pid };
    // 若已开局，新加入者作为旁观（无角色）
    if (room.started) {
      socket.emit('yourRole', { spectator: true });
      socket.emit('phase', buildRejoinPhase(room, player));
    }
    io.to(c).emit('room', roomState(room));
    if (cb) cb({ ok: true, code: c, pid, isHost: false, started: room.started });
  });

  function buildRejoinPhase(room, player) {
    const idx = room.phaseIndex;
    const ph = phases[idx];
    const payload = { phaseIndex: idx, phase: ph, dmText: ph.dmText, revealed: room.revealed, canVote: idx === phases.length - 1 && !room.revealed, rolesSummary: ROLES_SUMMARY };
    if (idx === 1) payload.deathReport = deathReport;
    if (idx === 2) payload.publicCluePoints = publicClues.map(c => ({ id: c.id, point: c.point }));
    if (player.roleId) {
      const role = roles.find(r => r.id === player.roleId);
      if (role) payload.yourRole = role;
    }
    if (idx >= 3 && player.roleId) {
      const role = roles.find(r => r.id === player.roleId);
      if (role && role.privateClue) payload.privateClue = role.privateClue;
    }
    return payload;
  }

  socket.on('startGame', ({ code: c } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    if (room.hostPid !== pid) return cb && cb({ ok: false, msg: '只有房主能开始游戏' });
    if (room.started) return cb && cb({ ok: false, msg: '游戏已开始' });
    room.started = true;
    const ids = shuffle(roles.map(r => r.id));
    room.players.forEach((p, i) => { p.roleId = ids[i] || null; });
    room.players.forEach(p => {
      const role = p.roleId ? roles.find(r => r.id === p.roleId) : null;
      io.to(p.socketId).emit('yourRole', role ? { role } : { spectator: true });
    });
    io.to(c).emit('room', roomState(room));
    emitPhase(room);
    if (cb) cb({ ok: true });
  });

  socket.on('advancePhase', ({ code: c } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    if (room.hostPid !== pid) return cb && cb({ ok: false, msg: '只有房主能推进流程' });
    if (room.revealed) return cb && cb({ ok: false, msg: '已公布真相，流程结束' });
    if (room.phaseIndex >= phases.length - 1) return cb && cb({ ok: false, msg: '已是最后一幕' });
    room.phaseIndex += 1;
    emitPhase(room);
    if (cb) cb({ ok: true });
  });

  socket.on('searchPublic', ({ code: c, clueId } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    const player = room.players.find(p => p.pid === pid);
    if (!player) return cb && cb({ ok: false, msg: '不在房间内' });
    if (room.phaseIndex !== 2) return cb && cb({ ok: false, msg: '当前阶段不可搜证' });
    if (player.searchCount >= 2) return cb && cb({ ok: false, msg: '本幕你已搜满 2 个公共点位' });
    if (room.publicCluesFound.has(clueId)) return cb && cb({ ok: false, msg: '该线索已被搜出' });
    const clue = publicClues.find(c => c.id === clueId);
    if (!clue) return cb && cb({ ok: false, msg: '线索不存在' });
    room.publicCluesFound.add(clueId);
    player.searchCount += 1;
    io.to(c).emit('publicClueFound', { clue, byName: player.name, left: 2 - player.searchCount });
    io.to(c).emit('room', roomState(room));
    if (cb) cb({ ok: true });
  });

  socket.on('chat', ({ code: c, text, toPid } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    const player = room.players.find(p => p.pid === pid);
    if (!player) return cb && cb({ ok: false, msg: '不在房间内' });
    const clean = (text || '').toString().trim().slice(0, 500);
    if (!clean) return cb && cb({ ok: false, msg: '消息为空' });
    const msg = { fromPid: pid, fromName: player.name, text: clean, private: false };
    if (toPid && toPid !== pid) {
      const target = room.players.find(p => p.pid === toPid);
      if (target) {
        msg.private = true; msg.toPid = toPid; msg.toName = target.name;
        io.to(target.socketId).emit('chat', msg);
        socket.emit('chat', msg);
        if (cb) cb({ ok: true });
        return;
      }
    }
    io.to(c).emit('chat', msg);
    if (cb) cb({ ok: true });
  });

  socket.on('vote', ({ code: c, target } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    if (room.phaseIndex !== phases.length - 1 || room.revealed) return cb && cb({ ok: false, msg: '当前不可投票' });
    const player = room.players.find(p => p.pid === pid);
    if (!player) return cb && cb({ ok: false, msg: '不在房间内' });
    room.votes[pid] = target;
    const voted = Object.keys(room.votes).length;
    io.to(c).emit('voteUpdate', { voted, total: room.players.filter(p => p.roleId).length });
    if (cb) cb({ ok: true });
  });

  socket.on('reveal', ({ code: c } = {}, cb) => {
    const room = rooms.get(c);
    if (!room) return cb && cb({ ok: false, msg: '房间不存在' });
    if (room.hostPid !== pid) return cb && cb({ ok: false, msg: '只有房主能公布真相' });
    if (room.revealed) return cb && cb({ ok: false, msg: '已公布' });
    room.revealed = true;
    const tally = {};
    Object.values(room.votes).forEach(t => { tally[t] = (tally[t] || 0) + 1; });
    io.to(c).emit('reveal', {
      tally: Object.entries(tally).map(([id, n]) => ({ roleId: id, name: ROLE_NAME[id] || id, count: n })),
      killerName: ROLE_NAME[KILLER_ID],
      reveal
    });
    io.to(c).emit('room', roomState(room));
    if (cb) cb({ ok: true });
  });

  socket.on('askDM', async ({ code: c, text } = {}) => {
    const room = rooms.get(c);
    if (!room) return;
    const player = room.players.find(p => p.pid === pid);
    const name = player ? player.name : '玩家';
    const answer = await askDM((text || '').toString().slice(0, 300), room);
    socket.emit('dmReply', { fromName: name, text, answer });
  });

  socket.on('disconnect', () => {
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const player = room.players.find(p => p.pid === pid);
    if (player) player.connected = false;
    if (room.hostPid === pid) {
      const next = room.players.find(p => p.connected);
      if (next) room.hostPid = next.pid;
    }
    io.to(code).emit('room', roomState(room));
  });
});

server.listen(PORT, () => {
  console.log(`《故梦惊鸿》服务已启动： http://localhost:${PORT}`);
});
