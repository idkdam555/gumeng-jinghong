// 《故梦惊鸿》前端逻辑
const socket = io();

const S = {
  code: null, pid: null, isHost: false, started: false,
  phaseIndex: 0, role: null, spectator: false, rolesSummary: [], players: [],
  foundClues: new Set(), myVote: null
};

const $ = id => document.getElementById(id);
const lobby = $('lobby'), game = $('game');

function showLobbyMsg(t) { $('lobbyMsg').textContent = t || ''; }

// ---------- 大厅 ----------
$('createBtn').onclick = () => {
  const name = $('nameInput').value.trim() || '玩家';
  socket.emit('createRoom', { name }, res => {
    if (!res || !res.ok) return showLobbyMsg((res && res.msg) || '创建失败');
    S.code = res.code; S.pid = res.pid; S.isHost = res.isHost;
    enterGame();
  });
};
$('joinBtn').onclick = () => {
  const name = $('nameInput').value.trim() || '玩家';
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 5) return showLobbyMsg('请输入 5 位房间号');
  socket.emit('joinRoom', { code, name }, res => {
    if (!res || !res.ok) return showLobbyMsg((res && res.msg) || '加入失败');
    S.code = res.code; S.pid = res.pid; S.isHost = res.isHost;
    enterGame();
  });
};

function enterGame() {
  lobby.classList.add('hidden');
  game.classList.remove('hidden');
  $('roomCode').textContent = S.code;
}

// ---------- 服务端事件 ----------
socket.on('room', r => {
  S.started = r.started; S.phaseIndex = r.phaseIndex; S.revealed = r.revealed;
  S.players = r.players;
  const me = r.players.find(p => p.pid === S.pid);
  if (me) { S.isHost = me.isHost; }
  renderRoom(r);
});

socket.on('yourRole', d => {
  if (d.spectator) { S.spectator = true; S.role = null; $('meRole').textContent = '旁观者'; }
  else if (d.role) {
    S.role = d.role; S.spectator = false;
    $('meRole').textContent = d.role.name;
    renderRole(d.role);
    renderBook(d.role);
  }
});

socket.on('phase', p => {
  S.phaseIndex = p.phaseIndex; S.rolesSummary = p.rolesSummary || S.rolesSummary;
  S.revealed = p.revealed;
  renderPhase(p);
});

socket.on('publicClueFound', d => {
  S.foundClues.add(d.clue.id);
  renderClue(d.clue, d.byName);
  // 刷新搜证按钮状态
  if (S.phaseIndex === 2) refreshSearchButtons();
});

socket.on('privateClue', d => showPrivate(d.clue));
socket.on('chat', m => addChat(m));
socket.on('voteUpdate', v => { $('voteStat').textContent = `已投 ${v.voted} / ${v.total} 人`; });
socket.on('dmReply', d => {
  $('dmReply').classList.remove('hint');
  $('dmReply').textContent = d.answer;
});
socket.on('reveal', r => showReveal(r));

// ---------- 渲染 ----------
function renderRoom(r) {
  S.players = r.players;
  const me = r.players.find(p => p.pid === S.pid);
  if (me) { S.isHost = me.isHost; $('meRole').textContent = me.roleName || (S.spectator ? '旁观者' : '待分配'); }
  $('hostBadge').classList.toggle('hidden', !S.isHost);
  $('playerCount').textContent = r.players.length;

  // 玩家列表
  const ul = $('playerList'); ul.innerHTML = '';
  r.players.forEach(p => {
    const li = document.createElement('li');
    if (!p.connected) li.className = 'off';
    li.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="p-role">${p.roleName ? escapeHtml(p.roleName) : '—'}${p.isHost ? ' <span class="p-host">房主</span>' : ''}</span>`;
    ul.appendChild(li);
  });

  // 私聊目标
  const sel = $('chatTarget'); sel.innerHTML = '';
  r.players.filter(p => p.pid !== S.pid).forEach(p => {
    const o = document.createElement('option'); o.value = p.pid; o.textContent = p.name; sel.appendChild(o);
  });

  // 线索墙（重连时同步已搜出线索）
  if (r.publicCluesFound && r.publicCluesFound.length) {
    r.publicCluesFound.forEach(c => { if (!S.foundClues.has(c.id)) { S.foundClues.add(c.id); renderClue(c, '（此前）'); } });
  }

  // 房主控制条
  $('hostbar').classList.toggle('hidden', !S.isHost || !r.started);
  $('advanceBtn').classList.toggle('hidden', S.phaseIndex >= 5 || r.revealed);
  $('revealBtn').classList.toggle('hidden', !(S.phaseIndex === 5 && !r.revealed));
}

function renderRole(role) {
  $('roleBody').innerHTML = `
    <div class="r-name">${escapeHtml(role.name)}</div>
    <div class="r-title">${escapeHtml(role.title)}</div>
    <div class="r-appearance">${escapeHtml(role.appearance)}</div>
    <div class="r-position">定位：${escapeHtml(role.position)}</div>`;
}

function renderBook(role) {
  $('bookBody').innerHTML = `
    <section><h4>第一幕 · 过往记忆</h4><p>${escapeHtml(role.backstory)}</p></section>
    <section><h4>第二幕 · 今夜时间线</h4><p>${escapeHtml(role.tonight)}</p></section>
    <section><h4>核心秘密（切勿自爆）</h4>${role.secrets.map(s => `<p class="secret">· ${escapeHtml(s)}</p>`).join('')}</section>
    <section><h4>杀人动机</h4><p>${escapeHtml(role.motive)}</p></section>
    <section><h4>搜证话术（固定口径）</h4><p>${escapeHtml(role.statement)}</p></section>`;
}

function renderPhase(p) {
  $('phaseName').textContent = p.phase.name;
  $('phaseDur').textContent = p.phase.duration ? `（${p.phase.duration}）` : '';
  $('dmText').textContent = p.dmText;

  // 死亡报告（第二幕）
  const dr = $('deathReport');
  if (p.deathReport) { dr.textContent = '【死亡报告】' + p.deathReport; dr.classList.remove('hidden'); }
  else dr.classList.add('hidden');

  // 搜证（第三幕）
  const sa = $('searchArea');
  if (p.phaseIndex === 2 && p.publicCluePoints) {
    sa.classList.remove('hidden');
    sa.innerHTML = '<div style="grid-column:1/3;color:var(--ink-dim);font-size:12px;margin-bottom:2px;">公共区域 · 每人限搜 2 个点位</div>';
    p.publicCluePoints.forEach(c => {
      const b = document.createElement('button');
      b.className = 'search-btn'; b.dataset.id = c.id; b.textContent = '🔍 ' + c.point;
      if (S.foundClues.has(c.id)) { b.disabled = true; b.textContent = '✓ ' + c.point; }
      b.onclick = () => {
        socket.emit('searchPublic', { code: S.code, clueId: c.id }, res => {
          if (res && !res.ok) flash(res.msg);
        });
      };
      sa.appendChild(b);
    });
  } else sa.classList.add('hidden');

  // 私聊可用（第四幕起）
  $('privateModeLabel').classList.toggle('hidden', !(p.phaseIndex >= 3));
  if (p.phaseIndex < 3) { document.querySelector('input[value="public"]').checked = true; $('chatTarget').classList.add('hidden'); }

  // 投票（终章）
  const vc = $('voteCard');
  if (p.canVote) {
    vc.classList.remove('hidden');
    const vl = $('voteList'); vl.innerHTML = '';
    (p.rolesSummary || S.rolesSummary).forEach(r => {
      const lab = document.createElement('label'); lab.className = 'vote-opt';
      lab.innerHTML = `<input type="radio" name="vote" value="${r.id}" /> ${escapeHtml(r.name)}`;
      vl.appendChild(lab);
    });
  } else vc.classList.add('hidden');

  // 房主按钮
  $('advanceBtn').classList.toggle('hidden', S.phaseIndex >= 5 || S.revealed);
  $('revealBtn').classList.toggle('hidden', !(S.phaseIndex === 5 && !S.revealed));

  // 重连带过来的私有线索
  if (p.privateClue) showPrivate(p.privateClue);
  if (p.yourRole && !S.role) { S.role = p.yourRole; $('meRole').textContent = p.yourRole.name; renderRole(p.yourRole); renderBook(p.yourRole); }
}

function refreshSearchButtons() {
  document.querySelectorAll('.search-btn').forEach(b => {
    if (S.foundClues.has(b.dataset.id)) { b.disabled = true; b.textContent = '✓ ' + b.textContent.replace(/^[✓ ]+/, ''); }
  });
}

function renderClue(clue, by) {
  const wall = $('clueWall');
  const hint = wall.querySelector('.hint'); if (hint) hint.remove();
  const div = document.createElement('div'); div.className = 'clue-item';
  div.innerHTML = `<div class="c-point">${escapeHtml(clue.point)} <span style="color:var(--ink-dim)">（${escapeHtml(clue.id)}）</span></div>
    <div class="c-content">${escapeHtml(clue.content)}</div>
    <div class="c-to">指向：${escapeHtml(clue.pointsTo)} ｜ 搜出者：${escapeHtml(by || '—')}</div>`;
  wall.appendChild(div);
}

function showPrivate(clue) {
  $('privateCard').classList.remove('hidden');
  $('privateBody').innerHTML = `<div class="clue-item"><div class="c-point">${escapeHtml(clue.carrier)}</div><div class="c-content">${escapeHtml(clue.content)}</div></div>`;
}

function addChat(m) {
  const log = $('chatLog');
  const div = document.createElement('div');
  div.className = 'chat-msg' + (m.private ? ' private' : '');
  const prefix = m.private ? `（私聊→${escapeHtml(m.toName)}）` : '';
  div.innerHTML = `<span class="who">${escapeHtml(m.fromName)}：</span>${escapeHtml(m.text)}<span style="color:var(--ink-dim);font-size:12px"> ${prefix}</span>`;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function showReveal(r) {
  const ov = $('revealOverlay'); ov.classList.remove('hidden');
  const tally = $('revealTally'); tally.innerHTML = '';
  if (r.tally && r.tally.length) {
    r.tally.forEach(t => {
      const s = document.createElement('span'); s.className = 't';
      s.innerHTML = `${escapeHtml(t.name)} <b>${t.count}</b> 票`;
      tally.appendChild(s);
    });
  } else { tally.innerHTML = '<span class="t">无人投票</span>'; }
  $('revealText').textContent = `真凶：${r.killerName}\n\n${r.reveal}`;
}
$('revealClose').onclick = () => $('revealOverlay').classList.add('hidden');

// ---------- 交互 ----------
$('advanceBtn').onclick = () => socket.emit('advancePhase', { code: S.code }, res => { if (res && !res.ok) flash(res.msg); });
$('revealBtn').onclick = () => { if (confirm('确定公布真相？此操作不可撤销。')) socket.emit('reveal', { code: S.code }, res => { if (res && !res.ok) flash(res.msg); }); });

$('chatSend').onclick = sendChat;
$('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
function sendChat() {
  const text = $('chatInput').value.trim(); if (!text) return;
  const mode = document.querySelector('input[name="chatMode"]:checked').value;
  const toPid = mode === 'private' ? $('chatTarget').value : null;
  socket.emit('chat', { code: S.code, text, toPid }, res => { if (res && !res.ok) flash(res.msg); });
  $('chatInput').value = '';
}
document.querySelectorAll('input[name="chatMode"]').forEach(r => r.onchange = () => {
  $('chatTarget').classList.toggle('hidden', r.value !== 'private');
});

$('voteBtn').onclick = () => {
  const sel = document.querySelector('input[name="vote"]:checked');
  if (!sel) return flash('请先选择你指认的凶手');
  socket.emit('vote', { code: S.code, target: sel.value }, res => {
    if (res && !res.ok) return flash(res.msg);
    $('voteStat').textContent = '已投票，等待房主公布…';
  });
};

$('dmAsk').onclick = () => {
  const text = $('dmInput').value.trim(); if (!text) return;
  $('dmReply').textContent = '主持人正在思索…';
  socket.emit('askDM', { code: S.code, text });
  $('dmInput').value = '';
};
$('dmInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('dmAsk').click(); });

// ---------- 工具 ----------
function flash(t) { const m = $('voteStat'); m.textContent = t; setTimeout(() => { if (m.textContent === t) m.textContent = ''; }, 2500); }
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
