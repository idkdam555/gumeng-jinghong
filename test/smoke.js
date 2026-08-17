// 冒烟测试：模拟两名客户端跑通 建房→进房→开始→搜证→投票→复盘
const { io } = require('socket.io-client');
const URL = 'http://localhost:' + (process.env.PORT || 3000);

const waitConnect = sc => new Promise(res => sc.on('connect', () => res()));
const emit = (sc, ev, data) => new Promise(res => sc.emit(ev, data, r => res(r)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const A = io(URL, { forceNew: true });
  const B = io(URL, { forceNew: true });
  await Promise.all([waitConnect(A), waitConnect(B)]);

  let revealData = null, privateB = null;
  A.on('reveal', d => { revealData = d; });
  B.on('privateClue', d => { privateB = d; });

  const rA = await emit(A, 'createRoom', { name: '房主' });
  assert(rA.ok, '创建房间');
  const code = rA.code;
  console.log('房间号:', code);

  const rB = await emit(B, 'joinRoom', { code, name: '玩家B' });
  assert(rB.ok, '加入房间');

  const st = await emit(A, 'startGame', { code });
  assert(st.ok, '开始游戏');
  await sleep(100);

  // 推进到 第三幕（搜证上）index 2
  await emit(A, 'advancePhase', { code });
  await emit(A, 'advancePhase', { code });
  await sleep(100);

  const s1 = await emit(B, 'searchPublic', { code, clueId: 'G-1' });
  assert(s1.ok, '搜证 G-1');
  const s2 = await emit(B, 'searchPublic', { code, clueId: 'G-2' });
  assert(s2.ok, '搜证 G-2');
  const s3 = await emit(B, 'searchPublic', { code, clueId: 'G-3' });
  assert(!s3.ok, '超过 2 次搜证被拒绝');

  // 推进到 第四幕 → 第五幕 → 第六幕
  await emit(A, 'advancePhase', { code });
  await sleep(100);
  assert(privateB, 'B 收到专属线索');
  await emit(A, 'advancePhase', { code });
  await emit(A, 'advancePhase', { code });
  await sleep(100);

  const v = await emit(B, 'vote', { code, target: 'luqingye' });
  assert(v.ok, '投票');

  const rev = await emit(A, 'reveal', { code });
  assert(rev.ok, '公布真相');
  await sleep(150);
  assert(revealData, '收到复盘');
  assert(revealData.killerName === '陆清野', '真凶为陆清野');
  assert(revealData.reveal.includes('惊鸿'), '复盘含反转台词');

  console.log('\n✅ 冒烟测试全部通过');
  A.close(); B.close();
  process.exit(0);

  function assert(cond, msg) {
    if (!cond) { console.error('❌ ' + msg + ' 失败'); A.close(); B.close(); process.exit(1); }
    else console.log('✓ ' + msg + ' 通过');
  }
})().catch(e => { console.error('测试异常:', e); process.exit(1); });
