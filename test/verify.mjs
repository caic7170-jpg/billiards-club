/**
 * 自動化驗證腳本：測試物理引擎、九號球／中式黑八／司諾克三大規則、與 Socket.IO 多人房間同步
 */
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { GAME_MODES } from '../shared/constants.js';
import {
  applyCueShot,
  advanceFrame,
  areBallsMoving,
  computeAimPreview,
  isValidCuePlacement
} from '../shared/physics.js';
import {
  setupRack,
  createMatchState,
  capturePreShotSnapshot,
  resolveShot
} from '../shared/rules.js';
import { createServer } from '../server/index.js';
import { computeAIShot } from '../server/aiEngine.js';

function simulateUntilStop(balls, modeId, maxSec = 15) {
  const summary = {
    firstCueContactId: null,
    pocketedOrder: [],
    pocketedMap: {},
    railsAfterContact: new Set(),
    railsTotal: new Set(),
    jumpedOver: false
  };
  let elapsed = 0;
  let maxCueY = 0;
  while (areBallsMoving(balls) && elapsed < maxSec) {
    advanceFrame(balls, modeId, 1 / 60, summary);
    const cue = balls.find(b => b.id === 0);
    if (cue && cue.y > maxCueY) maxCueY = cue.y;
    elapsed += 1 / 60;
  }
  summary.maxCueY = maxCueY;
  return summary;
}

console.log('=== 1. 測試擺球與無重疊檢查 ===');
for (const modeId of ['nineball', 'eightball', 'snooker6', 'snooker15']) {
  const balls = setupRack(modeId);
  const R = GAME_MODES[modeId].table.ballRadius;
  const expectedCount = modeId === 'nineball' ? 10 : modeId === 'eightball' ? 16 : modeId === 'snooker6' ? 13 : 22;
  assert.equal(balls.length, expectedCount, `${modeId} 球數應為 ${expectedCount}`);

  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const d = Math.hypot(balls[i].x - balls[j].x, balls[i].z - balls[j].z);
      assert.ok(d >= 2 * R * 0.99, `${modeId} 球 ${balls[i].id} 與 ${balls[j].id} 重疊 (d=${d})`);
    }
  }
  console.log(`  ✓ ${modeId}: ${balls.length} 顆球擺位正確且無重疊`);
}

console.log('=== 2. 測試物理：高桿推桿、低桿拉桿、直線進袋 ===');
{
  // 低桿拉桿測試：母球直撞 1 號球，加上低桿應向負 X 拉回（且不撞庫反彈過頭）
  const balls = setupRack('nineball').filter(b => b.id === 0 || b.id === 1);
  balls[0].x = -0.35; balls[0].z = 0;
  balls[1].x = 0.0;   balls[1].z = 0;
  applyCueShot(balls[0], 0, 0.45, 0, -1.0); // 強低桿
  let minCueXAfterHit = 0;
  const summary = { firstCueContactId: null, pocketedOrder: [], railsAfterContact: new Set(), railsTotal: new Set() };
  for (let f = 0; f < 400 && areBallsMoving(balls); f++) {
    advanceFrame(balls, 'nineball', 1 / 60, summary);
    if (summary.firstCueContactId === 1 && balls[0].x < minCueXAfterHit) {
      minCueXAfterHit = balls[0].x;
    }
  }
  assert.equal(summary.firstCueContactId, 1, '母球應先撞到 1 號球');
  assert.ok(minCueXAfterHit < -0.35, `低桿拉桿後母球應往負 X 大幅拉回，實際最遠拉至 x=${minCueXAfterHit.toFixed(3)}`);
  console.log(`  ✓ 低桿拉桿驗證成功（母球拉回至 x=${minCueXAfterHit.toFixed(3)}m）`);

  // 高桿推桿測試：母球應大幅跟進超過撞擊點 x=0（在 1 號球反彈撞回之前）
  const balls2 = setupRack('nineball').filter(b => b.id === 0 || b.id === 1);
  balls2[0].x = -0.4; balls2[0].z = 0;
  balls2[1].x = 0.0;  balls2[1].z = 0;
  applyCueShot(balls2[0], 0, 0.5, 0, 1.0); // 強高桿
  let maxCueXAfterHit = -1;
  const sum2 = { firstCueContactId: null, pocketedOrder: [], railsAfterContact: new Set(), railsTotal: new Set() };
  for (let f = 0; f < 400 && areBallsMoving(balls2); f++) {
    advanceFrame(balls2, 'nineball', 1 / 60, sum2);
    if (sum2.firstCueContactId === 1 && balls2[0].x > maxCueXAfterHit) {
      maxCueXAfterHit = balls2[0].x;
    }
  }
  assert.ok(maxCueXAfterHit > 0.35, `高桿跟進後母球應超越 x=0.35，實際最遠推進至 x=${maxCueXAfterHit.toFixed(3)}`);
  console.log(`  ✓ 高桿推桿驗證成功（母球跟進至 x=${maxCueXAfterHit.toFixed(3)}m）`);

  // 底袋直射進袋測試
  const balls3 = setupRack('nineball').filter(b => b.id === 0 || b.id === 9);
  const halfL = GAME_MODES.nineball.table.length / 2;
  const halfW = GAME_MODES.nineball.table.width / 2;
  balls3[1].x = halfL - 0.16;
  balls3[1].z = halfW - 0.16;
  balls3[0].x = balls3[1].x - 0.25;
  balls3[0].z = balls3[1].z - 0.25;
  const angle = Math.atan2(balls3[1].z - balls3[0].z, balls3[1].x - balls3[0].x);
  const preview = computeAimPreview(balls3, 'nineball', angle);
  assert.equal(preview.hitBallId, 9, '瞄準輔助線應命中 9 號球');
  applyCueShot(balls3[0], angle, 0.45, 0, 0);
  const potSum = simulateUntilStop(balls3, 'nineball');
  assert.ok(potSum.pocketedOrder.includes(9), '9 號球應順利落入底袋');
  console.log('  ✓ 底袋進球與瞄準輔助線驗證成功');

  // 3D 跳球（Jump Shot）測試：2 號球擋在正中間，母球高仰角躍過 2 號球並先撞擊後方 1 號球！
  const ballsJump = setupRack('nineball').filter(b => b.id === 0 || b.id === 1 || b.id === 2);
  ballsJump[0].x = -0.55; ballsJump[0].z = 0; // 母球
  ballsJump[2].x = -0.18; ballsJump[2].z = 0; // 障礙球 2 號
  ballsJump[1].x =  0.42; ballsJump[1].z = 0; // 目標球 1 號
  applyCueShot(ballsJump[0], 0, 0.72, 0, 0.12, 0.74);
  const jumpSum = simulateUntilStop(ballsJump, 'nineball');
  assert.ok(jumpSum.maxCueY > 0.055, `跳球最高點應超過一顆球高，實際 maxY=${jumpSum.maxCueY.toFixed(3)}m`);
  assert.equal(jumpSum.jumpedOver, true, '應記錄成功跳越障礙球');
  assert.equal(jumpSum.firstCueContactId, 1, `母球應跳過 2 號球直接先撞 1 號球，實際先撞 ${jumpSum.firstCueContactId}`);
  console.log(`  ✓ 3D 跳球驗證成功（騰空最高 y=${jumpSum.maxCueY.toFixed(3)}m，完美越過 2 號球擊中 1 號球！）`);

  // 大弧線扎桿（Massé Curve）測試：高仰角＋強右塞沿 +X 出桿，應走出顯著弧線橫移
  const ballsMasse = setupRack('nineball').filter(b => b.id === 0);
  ballsMasse[0].x = -0.5; ballsMasse[0].z = 0;
  applyCueShot(ballsMasse[0], 0, 0.58, 0.95, -0.15, 0.68);
  simulateUntilStop(ballsMasse, 'nineball');
  assert.ok(Math.abs(ballsMasse[0].z) > 0.14, `扎桿大弧線橫移應 > 0.14m，實際 z=${ballsMasse[0].z.toFixed(3)}m`);
  console.log(`  ✓ 大弧線扎桿（Massé）驗證成功（側向弧線彎曲 z=${ballsMasse[0].z.toFixed(3)}m）`);
}

console.log('=== 3. 測試三大規則引擎 ===');
{
  // (a) 九號球：先撞最小球犯規 → 下家全場自由球；合法進 9 號球獲勝
  const st9 = createMatchState('nineball', [{ id: 'p1', name: '甲' }, { id: 'p2', name: '乙' }]);
  st9.isBreakShot = false;
  const snap1 = capturePreShotSnapshot(st9);
  resolveShot(st9, { firstCueContactId: 5, pocketedOrder: [], railsAfterContact: new Set([5]), railsTotal: new Set([5]) }, snap1);
  assert.equal(st9.currentTurnIndex, 1, '打錯球應換乙');
  assert.equal(st9.ballInHand, true, '乙應獲自由球');

  const snap2 = capturePreShotSnapshot(st9);
  st9.balls.find(b => b.id === 9).pocketed = true;
  resolveShot(st9, { firstCueContactId: 1, pocketedOrder: [9], railsAfterContact: new Set([1]), railsTotal: new Set([1]) }, snap2);
  assert.equal(st9.phase, 'frame_over', '合法傳進 9 號應直接結束本局');
  assert.equal(st9.winnerId, 'p2', '乙應獲勝');
  console.log('  ✓ 九號球規則驗證成功');

  // (b) 中式黑八：開球進球保持開放 → 單進全色鎖定分組 → 提前進黑八判負
  const st8 = createMatchState('eightball', [{ id: 'p1', name: '甲' }, { id: 'p2', name: '乙' }]);
  st8.balls.find(b => b.id === 2).pocketed = true;
  resolveShot(st8, { firstCueContactId: 2, pocketedOrder: [2], railsAfterContact: new Set([2, 3, 4]), railsTotal: new Set([2, 3, 4]) }, {});
  assert.equal(st8.eightBallOpen, true, '中式黑八開球進球應保持開放球局');
  assert.equal(st8.currentTurnIndex, 0, '甲開球進球應繼續擊球');

  st8.balls.find(b => b.id === 3).pocketed = true;
  resolveShot(st8, { firstCueContactId: 3, pocketedOrder: [3], railsAfterContact: new Set([3]), railsTotal: new Set([3]) }, {});
  assert.equal(st8.eightBallOpen, false, '合法單進全色球應鎖定分組');
  assert.equal(st8.eightBallGroups.p1, 'solids');
  assert.equal(st8.eightBallGroups.p2, 'stripes');

  // 提前誤進 8 號球判負
  st8.balls.find(b => b.id === 8).pocketed = true;
  resolveShot(st8, { firstCueContactId: 4, pocketedOrder: [8], pocketedMap: { 8: 'tr' }, railsAfterContact: new Set([4]), railsTotal: new Set([4]) }, {});
  assert.equal(st8.phase, 'frame_over');
  assert.equal(st8.winnerId, 'p2', '未清組誤進黑八應判對手獲勝');

  // 中式黑八報袋（Call Pocket）測試：清組後指定進 tr 卻進 br → 判負；指定進 tr 且進 tr → 獲勝！
  const st8CallWrong = createMatchState('eightball', [{ id: 'p1', name: '甲' }, { id: 'p2', name: '乙' }], { callPocket8: true });
  st8CallWrong.isBreakShot = false;
  st8CallWrong.eightBallOpen = false;
  st8CallWrong.eightBallGroups = { p1: 'solids', p2: 'stripes' };
  for (const b of st8CallWrong.balls) { if (b.id >= 1 && b.id <= 7) b.pocketed = true; }
  st8CallWrong.calledPocketId = 'tr';
  st8CallWrong.balls.find(b => b.id === 8).pocketed = true;
  resolveShot(st8CallWrong, { firstCueContactId: 8, pocketedOrder: [8], pocketedMap: { 8: 'br' }, railsAfterContact: new Set(), railsTotal: new Set() }, {});
  assert.equal(st8CallWrong.phase, 'frame_over');
  assert.equal(st8CallWrong.winnerId, 'p2', '黑八未進指定袋口應判負');

  const st8CallRight = createMatchState('eightball', [{ id: 'p1', name: '甲' }, { id: 'p2', name: '乙' }], { callPocket8: true });
  st8CallRight.isBreakShot = false;
  st8CallRight.eightBallOpen = false;
  st8CallRight.eightBallGroups = { p1: 'solids', p2: 'stripes' };
  for (const b of st8CallRight.balls) { if (b.id >= 1 && b.id <= 7) b.pocketed = true; }
  st8CallRight.calledPocketId = 'tr';
  st8CallRight.balls.find(b => b.id === 8).pocketed = true;
  resolveShot(st8CallRight, { firstCueContactId: 8, pocketedOrder: [8], pocketedMap: { 8: 'tr' }, railsAfterContact: new Set(), railsTotal: new Set() }, {});
  assert.equal(st8CallRight.phase, 'frame_over');
  assert.equal(st8CallRight.winnerId, 'p1', '黑八進指定袋口應立即獲勝');
  console.log('  ✓ 中式黑八規則與報袋（Call Pocket）驗證成功');

  // (c) 司諾克：紅球(+1) → 黑球(+7並回位) → 犯規送分與 Miss/Free Ball 決策
  const stS = createMatchState('snooker6', [{ id: 'p1', name: '甲' }, { id: 'p2', name: '乙' }]);
  const dZoneOk = isValidCuePlacement(stS.balls, 'snooker6', GAME_MODES.snooker6.table.baulkD.x - 0.1, 0, 'dzone');
  const outsideDOk = isValidCuePlacement(stS.balls, 'snooker6', 0.2, 0, 'dzone');
  assert.equal(dZoneOk, true, 'D 區內應允許擺放');
  assert.equal(outsideDOk, false, 'D 區外不應允許擺放');

  const red1 = stS.balls.find(b => b.kind === 'red');
  red1.pocketed = true;
  resolveShot(stS, { firstCueContactId: red1.id, pocketedOrder: [red1.id], pocketedMap: {}, railsAfterContact: new Set(), railsTotal: new Set() }, {});
  assert.equal(stS.scores.p1, 1);
  assert.equal(stS.snookerTarget, 'any_color', '進紅球後下一步應打彩球');

  const black = stS.balls.find(b => b.kind === 'black');
  black.pocketed = true;
  resolveShot(stS, { firstCueContactId: black.id, pocketedOrder: [black.id], pocketedMap: {}, railsAfterContact: new Set(), railsTotal: new Set() }, {});
  assert.equal(stS.scores.p1, 8, '1+7 應得 8 分');
  assert.equal(stS.breaks.p1, 8, '單桿應為 8 分');
  assert.equal(black.pocketed, false, '紅球未清完前，打進黑球必須回位！');
  assert.equal(stS.snookerTarget, 'red');

  // 犯規：目標紅球卻先撞黑球 → 乙加 7 分，並觸發 Miss 重打 / Free Ball 選擇權
  const preFoulSnap = capturePreShotSnapshot(stS);
  resolveShot(stS, { firstCueContactId: black.id, pocketedOrder: [], pocketedMap: {}, railsAfterContact: new Set(), railsTotal: new Set() }, preFoulSnap);
  assert.equal(stS.scores.p2, 7, '目標紅球撞黑球犯規應給對手 7 分');
  assert.equal(stS.currentTurnIndex, 1);
  assert.ok(stS.snookerFoulChoice && stS.snookerFoulChoice.canReplay && stS.snookerFoulChoice.canFreeBall, '司諾克犯規後應提供 Miss 重打與 Free Ball 選項');

  // 驗證 Free Ball 自由球合法打進黃球得 1 分且黃球回位、下一步打彩球
  stS.snookerFreeBallActive = true;
  const yellow = stS.balls.find(b => b.kind === 'yellow');
  yellow.pocketed = true;
  resolveShot(stS, { firstCueContactId: yellow.id, pocketedOrder: [yellow.id], pocketedMap: {}, railsAfterContact: new Set(), railsTotal: new Set() }, {});
  assert.equal(stS.scores.p2, 8, 'Free Ball 進黃球應得 1 分（7+1=8）');
  assert.equal(yellow.pocketed, false, 'Free Ball 打進的彩球應回位');
  assert.equal(stS.snookerTarget, 'any_color', 'Free Ball 得分後下一步應打彩球');
  console.log('  ✓ 司諾克規則、彩球回位與 Miss/Free Ball 決策驗證成功');
}

console.log('=== 4. 測試 Socket.IO 伺服器與雙人線上房間同步 ===');
{
  const srv = createServer({ port: 0 });
  const port = await srv.start();
  const url = `http://127.0.0.1:${port}`;

  const c1 = ioClient(url, { transports: ['websocket'] });
  const c2 = ioClient(url, { transports: ['websocket'] });

  await Promise.all([
    new Promise(r => c1.once('connect', r)),
    new Promise(r => c2.once('connect', r))
  ]);

  const created = await new Promise(r => c1.emit('create_room', { playerName: '房主小明', modeId: 'nineball', roomType: 'online' }, r));
  assert.equal(created.ok, true);
  assert.equal(created.code.length, 4);

  const joined = await new Promise(r => c2.emit('join_room', { code: created.code, playerName: '朋友阿華' }, r));
  assert.equal(joined.ok, true);
  assert.equal(joined.room.members.length, 2);

  // 房主開局
  const started = await new Promise(r => c1.emit('start_match', r));
  assert.equal(started.ok, true);

  // 測試 3D 人像走動同步與防穿桌碰撞修正：c2 故意試圖走進球桌正中央 (0, 0)
  const avatarSyncPromise = new Promise((resolve) => {
    c1.once('avatar_sync', resolve);
  });
  c2.emit('avatar_move', { x: 0, z: 0, yaw: 1.2, pitch: -0.3, eyeY: 1.35, moving: true });
  const syncedAvatar = await avatarSyncPromise;
  assert.equal(syncedAvatar.id, c2.id, '房主應收到對方的 avatar_sync');
  const halfL = GAME_MODES.nineball.table.length / 2;
  const halfW = GAME_MODES.nineball.table.width / 2;
  assert.ok(
    Math.abs(syncedAvatar.x) >= halfL + 0.43 || Math.abs(syncedAvatar.z) >= halfW + 0.43,
    `伺服器必須將穿桌座標推出球桌外側，實際 (${syncedAvatar.x}, ${syncedAvatar.z})`
  );
  console.log(`  ✓ 3D 人像即時同步與防穿桌修正通過（推出至 x=${syncedAvatar.x.toFixed(2)}, z=${syncedAvatar.z.toFixed(2)}）`);

  // c2 監聽物理快照並確認 c1 出桿後能同步收到 physics_frame 與 room_state
  let gotPhysics = false;
  c2.on('physics_frame', (frame) => {
    if (frame?.balls?.length === 10) gotPhysics = true;
  });

  const postShotStatePromise = new Promise((resolve) => {
    const handler = (room) => {
      if (room.match && room.match.shotCount >= 1) {
        c2.off('room_state', handler);
        resolve(room);
      }
    };
    c2.on('room_state', handler);
  });

  const shotRes = await new Promise(r => c1.emit('shoot', { angle: 0, power: 0.65, spinX: 0, spinY: 0 }, r));
  assert.equal(shotRes.ok, true);

  const syncedRoom = await postShotStatePromise;
  assert.equal(gotPhysics, true, '朋友端必須收到即時物理幀同步');
  assert.equal(syncedRoom.match.shotCount, 1, '回合結算應同步至朋友端');
  console.log(`  ✓ 雙人房間 (${created.code}) 開房、加入、出桿、物理同步與結算驗證通過！`);

  c1.disconnect();
  c2.disconnect();

  // 5. 測試四階 AI 對戰（業餘／職業／大師／世界之巔）：驗證 AI 自動擺球、瞄準並執行擊球
  console.log('=== 5. 測試四階 AI 電腦對戰（含世界之巔物理推演） ===');
  const cAI = ioClient(url, { transports: ['websocket'] });
  await new Promise(r => cAI.once('connect', r));
  const aiRoom = await new Promise(r => cAI.emit('create_room', {
    playerName: '挑戰者',
    modeId: 'nineball',
    roomType: 'vs_ai',
    aiLevel: 'apex'
  }, r));
  assert.equal(aiRoom.ok, true);
  assert.equal(aiRoom.room.members.length, 2);
  assert.equal(aiRoom.room.members[1].name, 'AI · 世界之巔');

  // 玩家輕輕往反方向空打（快速停球觸發犯規），把回合與全場自由球交給 AI · 世界之巔
  const aiShotPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AI 未在預期時間內出桿')), 12000);
    cAI.on('shot_fired', (ev) => {
      if (ev.shooterId.endsWith('::ai')) {
        clearTimeout(timer);
        resolve(ev);
      }
    });
  });
  await new Promise(r => cAI.emit('shoot', { angle: Math.PI, power: 0.05, spinX: 0, spinY: 0 }, r));
  const aiShot = await aiShotPromise;
  assert.ok(Number.isFinite(aiShot.angle) && aiShot.power > 0.1, 'AI 應計算出合法角度與力道並自動出桿');
  console.log(`  ✓ AI · 世界之巔接手自由球並自動完成瞄準蓄力出桿（angle=${aiShot.angle.toFixed(2)}, power=${aiShot.power.toFixed(2)}）！`);

  cAI.disconnect();
  await new Promise(r => srv.httpServer.close(r));
}

console.log('=== 6. 測試 AI · 世界之巔（球王級薄球準度、防守藏球與跳球／一庫解球） ===');
{
  // (a) 球王薄切準度測試（中式黑八窄袋口斜切進球）
  const stCut = createMatchState('eightball', [{ id: 'human', name: '挑戰者' }, { id: 'ai', name: 'AI · 世界之巔' }]);
  stCut.isBreakShot = false;
  stCut.eightBallOpen = false;
  stCut.eightBallGroups = { human: 'stripes', ai: 'solids' };
  stCut.currentTurnIndex = 1;
  for (const b of stCut.balls) {
    if (b.id !== 0 && b.id !== 1 && b.id !== 8) b.pocketed = true;
  }
  const cue = stCut.balls.find(b => b.id === 0);
  const b1 = stCut.balls.find(b => b.id === 1);
  const b8 = stCut.balls.find(b => b.id === 8);
  cue.x = -0.35; cue.z = 0.25;
  b1.x = 0.52;   b1.z = 0.14; // 切往右上底袋 (tr) 的中遠台薄球
  b8.x = -0.75;  b8.z = -0.35;
  const shotCut = computeAIShot(stCut, 'ai', 'apex');
  const simCutBalls = stCut.balls.map(b => ({ ...b }));
  applyCueShot(simCutBalls.find(b => b.id === 0), shotCut.angle, shotCut.power, shotCut.spinX, shotCut.spinY, shotCut.elevation);
  const cutSum = simulateUntilStop(simCutBalls, 'eightball');
  assert.equal(cutSum.firstCueContactId, 1, '世界之巔必須準確擊中 1 號目標球');
  assert.ok(cutSum.pocketedOrder.includes(1), '世界之巔應穩穩打進中遠台薄球 1 號');
  assert.ok(!cutSum.pocketedOrder.includes(0), '世界之巔不應母球洗袋');
  console.log(`  ✓ 世界之巔薄球準度驗證成功（中式黑八窄袋口一桿必進，spinY=${shotCut.spinY.toFixed(2)}）`);

  // (b) 球王斯諾克解球測試（九號球 1 號被 5 號正面擋死，驗證 AI 透過一庫或跳球／弧線合法解到 1 號球！）
  const stEsc = createMatchState('nineball', [{ id: 'human', name: '挑戰者' }, { id: 'ai', name: 'AI · 世界之巔' }]);
  stEsc.isBreakShot = false;
  stEsc.currentTurnIndex = 1;
  for (const b of stEsc.balls) {
    if (b.id !== 0 && b.id !== 1 && b.id !== 5 && b.id !== 9) b.pocketed = true;
  }
  stEsc.balls.find(b => b.id === 0).x = -0.60; stEsc.balls.find(b => b.id === 0).z = 0.0;
  stEsc.balls.find(b => b.id === 5).x = -0.22; stEsc.balls.find(b => b.id === 5).z = 0.0; // 正面障礙球
  stEsc.balls.find(b => b.id === 1).x =  0.42; stEsc.balls.find(b => b.id === 1).z = 0.0; // 目標 1 號球
  stEsc.balls.find(b => b.id === 9).x =  0.80; stEsc.balls.find(b => b.id === 9).z = -0.40;
  const shotEsc = computeAIShot(stEsc, 'ai', 'apex');
  const simEscBalls = stEsc.balls.map(b => ({ ...b }));
  applyCueShot(simEscBalls.find(b => b.id === 0), shotEsc.angle, shotEsc.power, shotEsc.spinX, shotEsc.spinY, shotEsc.elevation);
  const escSum = simulateUntilStop(simEscBalls, 'nineball');
  assert.equal(escSum.firstCueContactId, 1, `世界之巔應解球成功先撞 1 號球，實際先撞 ${escSum.firstCueContactId}`);
  assert.ok(!escSum.pocketedOrder.includes(0), '解球不應洗袋');
  const method = escSum.jumpedOver ? '3D跳球越障' : (Math.abs(shotEsc.spinX) > 0.5 && shotEsc.elevation > 0.3 ? '大弧線扎桿' : '一庫反彈解球');
  console.log(`  ✓ 世界之巔斯諾克解球驗證成功（採用【${method}】，精準命中 1 號球！）`);
}

console.log('\n🎉 所有物理、跳球/扎桿、三大進階規則、多人連線與世界之巔 AI 測試全部通過！');
process.exit(0);
