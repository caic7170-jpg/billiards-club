/**
 * 三大撞球規則引擎：美式九號球、中式黑八、司諾克（6紅／15紅）
 * 純淨撞球競技規則，完整處理擺球、犯規、自由球、回位球、記分與勝負判定
 */
import {
  GAME_MODES,
  POOL_BALL_COLORS,
  SNOOKER_COLORS,
  SNOOKER_COLOR_ORDER,
  POCKET_LABELS,
  getSnookerSpots
} from './constants.js';
import { createBall, findAvailableSpot, isValidCuePlacement } from './physics.js';

/**
 * 根據模式擺設初始球局
 */
export function setupRack(modeId) {
  const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
  const t = mode.table;
  const R = t.ballRadius;
  const gap = 0.0012; // 極微小縫隙避免剛開始完全重疊
  const stepX = Math.sqrt(3) * (R + gap * 0.5);
  const stepZ = 2 * R + gap;

  const balls = [];

  if (modeId === 'nineball') {
    // 母球放開球線後
    balls.push(createBall({
      id: 0, kind: 'cue', ...POOL_BALL_COLORS[0],
      x: t.headStringX - 0.12, z: 0
    }));

    // 菱形擺球：1號在頂點，9號在正中，其餘隨機洗牌
    const others = [2, 3, 4, 5, 6, 7, 8].sort(() => Math.random() - 0.5);
    const diamondOffsets = [
      [0, 0, 1],
      [1, -0.5, others[0]], [1, 0.5, others[1]],
      [2, -1, others[2]], [2, 0, 9], [2, 1, others[3]],
      [3, -0.5, others[4]], [3, 0.5, others[5]],
      [4, 0, others[6]]
    ];

    for (const [col, row, num] of diamondOffsets) {
      balls.push(createBall({
        id: num,
        kind: 'pool',
        ...POOL_BALL_COLORS[num],
        x: t.footSpotX + col * stepX,
        z: row * stepZ
      }));
    }
  } else if (modeId === 'eightball') {
    balls.push(createBall({
      id: 0, kind: 'cue', ...POOL_BALL_COLORS[0],
      x: t.headStringX - 0.12, z: 0
    }));

    // 15 顆三角形擺球：8 號正中（第 3 排中間），底角一全色一花色
    const solids = [1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5);
    const stripes = [9, 10, 11, 12, 13, 14, 15].sort(() => Math.random() - 0.5);

    const cornerSolid = solids.pop();
    const cornerStripe = stripes.pop();
    const poolRest = [...solids, ...stripes].sort(() => Math.random() - 0.5);

    let idx = 0;
    for (let col = 0; col < 5; col++) {
      for (let i = 0; i <= col; i++) {
        const z = (i - col / 2) * stepZ;
        let num;
        if (col === 2 && i === 1) num = 8;
        else if (col === 4 && i === 0) num = cornerSolid;
        else if (col === 4 && i === 4) num = cornerStripe;
        else num = poolRest[idx++];

        balls.push(createBall({
          id: num,
          kind: 'pool',
          ...POOL_BALL_COLORS[num],
          x: t.footSpotX + col * stepX,
          z
        }));
      }
    }
  } else if (modeId === 'snooker6' || modeId === 'snooker15') {
    const spots = getSnookerSpots(modeId);

    // 母球放 D 區偏右側（經典司諾克開球位置）
    balls.push(createBall({
      id: 0, kind: 'cue', color: '#f7f5ee', stripe: false, label: '母球',
      x: t.baulkD.x - t.baulkD.radius * 0.42,
      z: t.baulkD.radius * 0.45
    }));

    // 六色彩球
    for (const key of SNOOKER_COLOR_ORDER) {
      const def = SNOOKER_COLORS[key];
      const sp = spots[key];
      balls.push(createBall({
        id: def.id,
        kind: key,
        color: def.color,
        value: def.value,
        label: def.label,
        x: sp.x,
        z: sp.z
      }));
    }

    // 紅球三角形擺在粉球後方緊鄰處
    const rows = modeId === 'snooker15' ? 5 : 3;
    const apexX = spots.pink.x + 2 * R + 0.008;
    let redId = 101;
    for (let col = 0; col < rows; col++) {
      for (let i = 0; i <= col; i++) {
        const z = (i - col / 2) * stepZ;
        balls.push(createBall({
          id: redId++,
          kind: 'red',
          color: SNOOKER_COLORS.red.color,
          value: 1,
          label: '紅球',
          x: apexX + col * stepX,
          z
        }));
      }
    }
  }

  return balls;
}

/**
 * 建立一局新的規則狀態
 * @param {string} modeId
 * @param {Array<{id:string, name:string}>} activePlayers 參與本局的玩家清單
 */
export function createMatchState(modeId, activePlayers, options = {}) {
  const balls = setupRack(modeId);
  const mode = GAME_MODES[modeId] || GAME_MODES.nineball;

  const scores = {};
  const consecutiveFouls = {};
  const breaks = {};
  const highestBreaks = {};
  const potStreaks = {};
  const highestStreaks = {};
  const shotsTaken = {};
  const potsMade = {};
  for (const p of activePlayers) {
    scores[p.id] = 0;
    consecutiveFouls[p.id] = 0;
    breaks[p.id] = 0;
    highestBreaks[p.id] = 0;
    potStreaks[p.id] = 0;
    highestStreaks[p.id] = 0;
    shotsTaken[p.id] = 0;
    potsMade[p.id] = 0;
  }

  return {
    modeId,
    modeName: mode.name,
    balls,
    players: activePlayers.map(p => ({ id: p.id, name: p.name })),
    currentTurnIndex: 0,
    isBreakShot: true,
    ballInHand: true,
    placementRestriction: (modeId === 'snooker6' || modeId === 'snooker15') ? 'dzone' : 'kitchen',
    phase: 'placing', // 'placing' | 'aiming' | 'simulating' | 'frame_over'

    // 美式九號球專屬 WPA 推球（Push-Out）規則狀態
    nineBallPushAvailable: false,
    nineBallPushActive: false,
    nineBallPushChoice: null, // { pusherId, pusherName, deciderId }

    // 中式黑八分組與進階報袋規則
    eightBallGroups: {},
    eightBallOpen: true,
    callPocket8: Boolean(options.callPocket8 ?? true),
    calledPocketId: null, // 'tl'|'tr'|'bl'|'br'|'tm'|'bm'

    // 司諾克專屬狀態（含職業 Miss 重打與 Free Ball 自由球）
    snookerTarget: 'red',
    snookerClearance: false,
    snookerRespotBlack: false,
    snookerFoulChoice: null, // { offenderId, canReplay: true, canFreeBall: boolean }
    snookerFreeBallActive: false,
    snookerPreFoulSnapshot: null,
    scores,
    breaks,
    highestBreaks,
    consecutiveFouls,
    potStreaks,
    highestStreaks,
    shotsTaken,
    potsMade,

    // 精彩擊球標記與特技徽章（連進／跳球／翻袋／單桿破50／破百）
    lastShotHighlight: false,
    lastShotBadge: null,

    // 局內訊息
    lastEvent: '開球！請先在開球區擺放母球，準備就緒即可出桿。',
    lastEventType: 'info', // 'info' | 'good' | 'foul' | 'win'
    winnerId: null,
    loserId: null,
    shotCount: 0
  };
}

/**
 * 取得目前九號球最小號碼目標球
 */
export function getLowestNineBall(balls) {
  let lowest = null;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    if (lowest === null || b.id < lowest.id) lowest = b;
  }
  return lowest;
}

/**
 * 取得司諾克職業轉播即時資訊：檯面剩餘最高分、分差與所需斯諾克桿數（超分計算）
 */
export function getSnookerTelemetry(state) {
  if (!state || !state.modeId?.startsWith('snooker')) return null;
  const redsLeft = state.balls.filter(b => b.kind === 'red' && !b.pocketed).length;
  let pointsRemaining = 0;
  if (redsLeft > 0) {
    pointsRemaining = redsLeft * 8 + (state.snookerTarget === 'any_color' ? 7 : 0) + 27;
  } else {
    for (const key of SNOOKER_COLOR_ORDER) {
      const b = state.balls.find(ball => ball.kind === key && !ball.pocketed);
      if (b) pointsRemaining += b.value;
    }
    if (state.snookerTarget === 'any_color') pointsRemaining += 7;
  }

  let leadDiff = 0;
  let leaderId = null;
  let trailerId = null;
  let snookersRequired = 0;
  if (state.players.length === 2) {
    const p0 = state.players[0];
    const p1 = state.players[1];
    const s0 = state.scores[p0.id] || 0;
    const s1 = state.scores[p1.id] || 0;
    leadDiff = Math.abs(s0 - s1);
    if (s0 > s1) { leaderId = p0.id; trailerId = p1.id; }
    else if (s1 > s0) { leaderId = p1.id; trailerId = p0.id; }
    if (leadDiff > pointsRemaining) {
      snookersRequired = Math.ceil((leadDiff - pointsRemaining) / 4);
    }
  }
  return {
    redsLeft,
    pointsRemaining,
    leadDiff,
    leaderId,
    trailerId,
    snookersRequired,
    isOverScore: snookersRequired > 0
  };
}

/**
 * 取得目前輪到玩家的目標提示文字
 */
export function getTargetHint(state) {
  const player = state.players[state.currentTurnIndex];
  if (!player) return '';

  if (state.modeId === 'nineball') {
    if (state.nineBallPushActive) {
      return '⚡ 推球模式（Push-Out）：可將母球推至任意安全位，免先撞最小球！';
    }
    const low = getLowestNineBall(state.balls);
    const fouls = state.consecutiveFouls?.[player.id] || 0;
    const warn = (state.players.length === 2 && fouls >= 2) ? ' · ⚠️ 已連犯 2 次（再犯判負！）' : '';
    return low ? `目標：先撞擊 ${low.id} 號球${warn}` : '球局結束';
  }

  if (state.modeId === 'eightball') {
    if (state.eightBallOpen) return '開放球局：可擊打全色（1–7）或花色（9–15）';
    const grp = state.eightBallGroups[player.id];
    const remaining = state.balls.filter(b => !b.pocketed && isBallInGroup(b.id, grp));
    if (remaining.length === 0) {
      if (state.callPocket8) {
        const pLabel = state.calledPocketId ? `已指定【${POCKET_LABELS[state.calledPocketId]}】` : '請先指定黑八進球袋口！';
        return `已清組！目標：8 號黑球（${pLabel}）`;
      }
      return '已清組！目標：8 號黑球';
    }
    return grp === 'solids'
      ? `你的球組：全色球（1–7，剩 ${remaining.length} 顆）`
      : `你的球組：花色球（9–15，剩 ${remaining.length} 顆）`;
  }

  // 司諾克
  if (state.snookerFreeBallActive) {
    return '自由球（Free Ball）：可指定任一彩球當作額外紅球擊打（+1 分）！';
  }
  if (state.snookerTarget === 'red') {
    const redsLeft = state.balls.filter(b => b.kind === 'red' && !b.pocketed).length;
    return `目標：紅球（1 分，剩 ${redsLeft} 顆）`;
  }
  if (state.snookerTarget === 'any_color') {
    return '目標：任意彩球（黃2 / 綠3 / 棕4 / 藍5 / 粉6 / 黑7）';
  }
  const colorDef = SNOOKER_COLORS[state.snookerTarget];
  return colorDef ? `清彩階段 → 目標：${colorDef.label}（${colorDef.value} 分）` : '';
}

function isBallInGroup(ballId, group) {
  if (group === 'solids') return ballId >= 1 && ballId <= 7;
  if (group === 'stripes') return ballId >= 9 && ballId <= 15;
  return false;
}

/**
 * 將母球復位到安全區域並開啟自由球擺放
 */
function resetCueBallForPlacement(state, restriction) {
  const cue = state.balls.find(b => b.id === 0);
  const mode = GAME_MODES[state.modeId];
  const t = mode.table;
  cue.pocketed = false;
  cue.pocketId = null;
  cue.vx = cue.vz = cue.ux = cue.uz = cue.wz = 0;

  let defaultX = t.headStringX - 0.12;
  let defaultZ = 0;
  if (restriction === 'dzone' && t.baulkD) {
    defaultX = t.baulkD.x - t.baulkD.radius * 0.4;
    defaultZ = 0;
  }

  if (isValidCuePlacement(state.balls, state.modeId, defaultX, defaultZ, restriction)) {
    cue.x = defaultX;
    cue.z = defaultZ;
  } else {
    const free = findAvailableSpot(state.balls, state.modeId, defaultX, defaultZ, -1);
    cue.x = free.x;
    cue.z = free.z;
  }

  state.ballInHand = true;
  state.placementRestriction = restriction;
  state.phase = 'placing';
}

/**
 * 單桿結束後依模式規則結算本桿結果
 * @param {object} state 遊戲狀態（會直接就地更新）
 * @param {object} summary { firstCueContactId, pocketedOrder: number[], railsAfterContact: Set, railsTotal: Set }
 * @param {object} preShotSnapshot 擊球前資訊（例如九號球原本最小的球）
 */
export function capturePreShotSnapshot(state) {
  const lowest = state.modeId === 'nineball' ? getLowestNineBall(state.balls) : null;
  return {
    lowestNineBallId: lowest ? lowest.id : null,
    wasBreak: state.isBreakShot,
    preBalls: state.balls.map(b => ({ ...b })),
    preTurnIndex: state.currentTurnIndex,
    preSnookerTarget: state.snookerTarget,
    preSnookerClearance: state.snookerClearance
  };
}

/**
 * 檢查中式黑八當前選手是否已進入「打 8 號黑球」階段
 */
export function isPlayerOnEightBall(state, playerId) {
  if (state.modeId !== 'eightball' || state.eightBallOpen) return false;
  const grp = state.eightBallGroups[playerId];
  if (!grp) return false;
  return state.balls.filter(b => !b.pocketed && isBallInGroup(b.id, grp)).length === 0;
}

function recordShotStats(state, shooterId, madePot) {
  if (!state.shotsTaken) state.shotsTaken = {};
  if (!state.potsMade) state.potsMade = {};
  if (!state.potStreaks) state.potStreaks = {};
  if (!state.highestStreaks) state.highestStreaks = {};
  state.shotsTaken[shooterId] = (state.shotsTaken[shooterId] || 0) + 1;
  if (madePot) {
    state.potsMade[shooterId] = (state.potsMade[shooterId] || 0) + 1;
    state.potStreaks[shooterId] = (state.potStreaks[shooterId] || 0) + 1;
    if (state.potStreaks[shooterId] > (state.highestStreaks[shooterId] || 0)) {
      state.highestStreaks[shooterId] = state.potStreaks[shooterId];
    }
  } else {
    state.potStreaks[shooterId] = 0;
  }
}

function classifyTrickBadge(state, shooterId, summary, objectPotted) {
  const streak = state.potStreaks?.[shooterId] || 0;
  const hasBank = Boolean(summary.objectRailHits && objectPotted.some(id => summary.objectRailHits.has(id)));
  const hasCombo = state.modeId === 'nineball' && summary.firstCueContactId !== null &&
    objectPotted.some(id => id !== summary.firstCueContactId);
  if (summary.jumpedOver) return { text: '🚀 神仙跳球進袋！', kind: 'gold' };
  if (hasBank) return { text: '⚡ 銀行翻袋進球！', kind: 'gold' };
  if (hasCombo) return { text: '🎯 借力傳球進袋！', kind: 'accent' };
  if (objectPotted.length >= 2) return { text: `💥 一桿雙響（連進 ${objectPotted.length} 球）`, kind: 'gold' };
  if (streak >= 3) return { text: `🔥 連進 ${streak} 桿！手感火燙`, kind: 'fire' };
  return null;
}

export function resolveShot(state, summary, preShotSnapshot) {
  state.shotCount += 1;
  state.lastShotHighlight = false;
  state.lastShotBadge = null;
  state.snookerFoulChoice = null;
  state.nineBallPushChoice = null;

  if (state.modeId === 'nineball') {
    return resolveNineBallShot(state, summary, preShotSnapshot);
  }
  if (state.modeId === 'eightball') {
    return resolveEightBallShot(state, summary);
  }
  return resolveSnookerShot(state, summary, preShotSnapshot);
}

// =========================================================================
// 1. 美式九號球規則結算（含 WPA 推球 Push-Out、連犯警告、跳球／翻袋／傳球特技標記）
// =========================================================================
function resolveNineBallShot(state, summary, snap) {
  const shooter = state.players[state.currentTurnIndex];
  const nextIndex = (state.currentTurnIndex + 1) % state.players.length;
  const nextPlayer = state.players[nextIndex];
  const mode = GAME_MODES[state.modeId];

  const wasPushOut = Boolean(state.nineBallPushActive);
  state.nineBallPushActive = false;
  state.nineBallPushAvailable = false;

  const potted = summary.pocketedOrder;
  const cueScratched = potted.includes(0);
  const ninePotted = potted.includes(9);
  const objectPotted = potted.filter(id => id !== 0);

  // WPA 推球（Push-Out）結算：只要母球不洗袋皆合法（9號進袋須復位），隨後由對手決定接打或讓原推球者打！
  if (wasPushOut) {
    if (ninePotted) {
      const nineBall = state.balls.find(b => b.id === 9);
      const pos = findAvailableSpot(state.balls, state.modeId, mode.table.footSpotX, 0, 1);
      nineBall.pocketed = false;
      nineBall.pocketId = null;
      nineBall.x = pos.x;
      nineBall.z = pos.z;
    }
    if (cueScratched) {
      recordShotStats(state, shooter.id, false);
      state.consecutiveFouls[shooter.id] = (state.consecutiveFouls[shooter.id] || 0) + 1;
      state.currentTurnIndex = nextIndex;
      resetCueBallForPlacement(state, 'anywhere');
      state.lastEvent = `推球犯規（母球洗袋）！換 ${nextPlayer.name} 獲得全場自由球。`;
      state.lastEventType = 'foul';
      return;
    }
    state.consecutiveFouls[shooter.id] = 0;
    state.currentTurnIndex = nextIndex;
    state.ballInHand = false;
    state.phase = 'aiming';
    if (state.players.length >= 2) {
      state.nineBallPushChoice = {
        pusherId: shooter.id,
        pusherName: shooter.name,
        deciderId: nextPlayer.id
      };
    }
    state.lastEvent = `${shooter.name} 執行推球（Push-Out）！請 ${nextPlayer.name} 決定【直接接打】或【讓對手打】。`;
    state.lastEventType = 'info';
    return;
  }

  let foulReason = null;

  if (cueScratched) {
    foulReason = '母球洗袋';
  } else if (summary.firstCueContactId === null) {
    foulReason = '母球未碰到任何目標球';
  } else if (summary.firstCueContactId !== snap.lowestNineBallId) {
    foulReason = `未先撞擊最小號碼 ${snap.lowestNineBallId} 號球`;
  } else if (snap.wasBreak) {
    // 開球：需進球或至少 3 顆不同球吃庫（略為親民以避免休閒玩家反覆重開）
    if (objectPotted.length === 0 && summary.railsAfterContact.size < 3) {
      foulReason = '開球力道不足（未進球且少於 3 顆球觸庫）';
    }
  } else {
    // 一般球：撞到最小球後需有進球或任一球觸庫
    if (objectPotted.length === 0 && summary.railsAfterContact.size === 0) {
      foulReason = '擊中目標球後未進球也無任何球觸庫';
    }
  }

  state.isBreakShot = false;

  if (foulReason) {
    recordShotStats(state, shooter.id, false);
    state.consecutiveFouls[shooter.id] = (state.consecutiveFouls[shooter.id] || 0) + 1;

    // 犯規進 9 號球須將 9 號球擺回置球點
    if (ninePotted) {
      const nineBall = state.balls.find(b => b.id === 9);
      const pos = findAvailableSpot(state.balls, state.modeId, mode.table.footSpotX, 0, 1);
      nineBall.pocketed = false;
      nineBall.pocketId = null;
      nineBall.x = pos.x;
      nineBall.z = pos.z;
    }

    // 2 人局連續三次犯規直接判負
    if (state.players.length === 2 && state.consecutiveFouls[shooter.id] >= 3) {
      state.phase = 'frame_over';
      state.winnerId = nextPlayer.id;
      state.loserId = shooter.id;
      state.lastEvent = `${shooter.name} 連續 3 次犯規（${foulReason}）！由 ${nextPlayer.name} 獲勝！`;
      state.lastEventType = 'win';
      return;
    }

    state.currentTurnIndex = nextIndex;
    resetCueBallForPlacement(state, 'anywhere');
    const fCount = state.consecutiveFouls[shooter.id];
    const warnSuffix = (state.players.length === 2 && fCount === 2) ? `（⚠️ ${shooter.name} 已連犯 2 次！）` : '';
    state.lastEvent = `犯規（${foulReason}）！換 ${nextPlayer.name} 獲得全場自由球。${warnSuffix}`;
    state.lastEventType = 'foul';
    return;
  }

  // 合法擊球，清除該玩家連續犯規紀錄
  state.consecutiveFouls[shooter.id] = 0;

  // 合法打進 9 號球 → 獲勝！
  if (ninePotted) {
    recordShotStats(state, shooter.id, true);
    state.phase = 'frame_over';
    state.winnerId = shooter.id;
    state.loserId = state.players.length === 2 ? nextPlayer.id : null;
    state.lastShotHighlight = true;
    state.lastShotBadge = snap.wasBreak
      ? { text: '👑 黃金開球絕殺！', kind: 'gold' }
      : (classifyTrickBadge(state, shooter.id, summary, objectPotted) || { text: '🏆 絕殺 9 號球！', kind: 'gold' });
    state.lastEvent = snap.wasBreak
      ? `黃金開球！${shooter.name} 一桿開進 9 號球直接獲勝！🏆`
      : (summary.jumpedOver
        ? `神仙跳球絕殺！${shooter.name} 跳球打進 9 號球贏得本局！🏆`
        : `${shooter.name} 合法打進 9 號球，贏得本局！🏆`);
    state.lastEventType = 'win';
    return;
  }

  // 合法開球後的下一桿開啟 WPA 推球權（Push-Out）
  if (snap.wasBreak && state.players.length >= 2) {
    state.nineBallPushAvailable = true;
  }

  // 有合法進球 → 繼續擊球
  if (objectPotted.length > 0) {
    recordShotStats(state, shooter.id, true);
    state.ballInHand = false;
    state.phase = 'aiming';
    const badge = classifyTrickBadge(state, shooter.id, summary, objectPotted);
    state.lastShotBadge = badge;
    if (summary.jumpedOver || objectPotted.length >= 2 || (badge && badge.kind === 'gold')) {
      state.lastShotHighlight = true;
    }
    const prefix = badge ? `${badge.text} ` : '';
    state.lastEvent = `${prefix}${shooter.name} 打進 ${objectPotted.map(n => `${n}號`).join('、')}，繼續擊球！`;
    state.lastEventType = 'good';
    return;
  }

  // 安全球 / 未進球 → 換下一位
  recordShotStats(state, shooter.id, false);
  state.currentTurnIndex = nextIndex;
  state.ballInHand = false;
  state.phase = 'aiming';
  const pushTip = state.nineBallPushAvailable ? '（本桿可選擇「⚡ 推球 Push-Out」）' : '';
  state.lastEvent = `${shooter.name} 未進球，換 ${nextPlayer.name} 擊球${pushTip}。`;
  state.lastEventType = 'info';
}

// =========================================================================
// 2. 中式黑八規則結算
// =========================================================================
function resolveEightBallShot(state, summary) {
  const shooter = state.players[state.currentTurnIndex];
  const nextIndex = (state.currentTurnIndex + 1) % state.players.length;
  const opponent = state.players[nextIndex];
  const mode = GAME_MODES[state.modeId];

  const potted = summary.pocketedOrder;
  const cueScratched = potted.includes(0);
  const eightPotted = potted.includes(8);
  const solidsPotted = potted.filter(id => id >= 1 && id <= 7);
  const stripesPotted = potted.filter(id => id >= 9 && id <= 15);
  const objectPotted = potted.filter(id => id !== 0);
  const wasBreak = state.isBreakShot;

  const myGroup = state.eightBallGroups[shooter.id] || null;
  const myGroupLeftBefore = myGroup
    ? state.balls.filter(b => isBallInGroup(b.id, myGroup) && (!b.pocketed || potted.includes(b.id))).length
    : 7;
  const onEightBall = !state.eightBallOpen && myGroup && myGroupLeftBefore === 0;

  let foulReason = null;

  if (cueScratched) {
    foulReason = '母球洗袋';
  } else if (summary.firstCueContactId === null) {
    foulReason = '母球未碰到任何球';
  } else if (wasBreak) {
    if (objectPotted.length === 0 && summary.railsAfterContact.size < 3) {
      foulReason = '開球未進球且少於 3 顆球觸庫';
    }
  } else if (state.eightBallOpen) {
    if (summary.firstCueContactId === 8) {
      foulReason = '尚未分組前不可先撞擊 8 號黑球';
    } else if (objectPotted.length === 0 && summary.railsAfterContact.size === 0) {
      foulReason = '撞球後未進球且無任何球觸庫';
    }
  } else if (onEightBall) {
    if (summary.firstCueContactId !== 8) {
      foulReason = '已清組，必須先撞擊 8 號黑球';
    } else if (objectPotted.length === 0 && summary.railsAfterContact.size === 0) {
      foulReason = '撞球後未進球且無任何球觸庫';
    }
  } else {
    if (!isBallInGroup(summary.firstCueContactId, myGroup)) {
      foulReason = `必須先撞擊自己的${myGroup === 'solids' ? '全色球' : '花色球'}`;
    } else if (objectPotted.length === 0 && summary.railsAfterContact.size === 0) {
      foulReason = '撞球後未進球且無任何球觸庫';
    }
  }

  state.isBreakShot = false;

  // 處理 8 號黑球進袋
  if (eightPotted) {
    if (wasBreak) {
      // 開球直接進 8 號：將 8 號球擺回置球點（若無犯規可繼續）
      const eightBall = state.balls.find(b => b.id === 8);
      const pos = findAvailableSpot(state.balls, state.modeId, mode.table.footSpotX, 0, 1);
      eightBall.pocketed = false;
      eightBall.pocketId = null;
      eightBall.x = pos.x;
      eightBall.z = pos.z;
    } else if (!onEightBall || foulReason) {
      // 提前進 8 號球或打 8 號球時犯規 → 直接判負！
      state.phase = 'frame_over';
      state.winnerId = opponent.id;
      state.loserId = shooter.id;
      const reason = !onEightBall ? '尚未清完己方球組就打進 8 號黑球' : `打進 8 號黑球同時犯規（${foulReason}）`;
      state.calledPocketId = null;
      state.lastEvent = `${shooter.name} ${reason}！由 ${opponent.name} 獲勝！🏆`;
      state.lastEventType = 'win';
      return;
    } else {
      // 中式黑八報袋檢查（若開啟打黑八指定袋口）
      const eightPocketId = summary.pocketedMap ? summary.pocketedMap[8] : null;
      if (state.callPocket8 && state.calledPocketId && eightPocketId && eightPocketId !== state.calledPocketId) {
        state.phase = 'frame_over';
        state.winnerId = opponent.id;
        state.loserId = shooter.id;
        const calledName = POCKET_LABELS[state.calledPocketId] || state.calledPocketId;
        const actualName = POCKET_LABELS[eightPocketId] || eightPocketId;
        state.calledPocketId = null;
        state.lastEvent = `${shooter.name} 報袋【${calledName}】卻誤進【${actualName}】！由 ${opponent.name} 獲勝！🏆`;
        state.lastEventType = 'win';
        return;
      }
      // 合法清台打進 8 號黑球 → 獲勝！
      recordShotStats(state, shooter.id, true);
      state.phase = 'frame_over';
      state.winnerId = shooter.id;
      state.loserId = opponent.id;
      state.lastShotHighlight = true;
      state.lastShotBadge = classifyTrickBadge(state, shooter.id, summary, [8]) || { text: '🏆 黑八絕殺清台！', kind: 'gold' };
      state.calledPocketId = null;
      state.lastEvent = `${shooter.name} 漂亮打進 8 號黑球，贏得本局！🏆`;
      state.lastEventType = 'win';
      return;
    }
  }
  state.calledPocketId = null;

  if (foulReason) {
    recordShotStats(state, shooter.id, false);
    state.currentTurnIndex = nextIndex;
    resetCueBallForPlacement(state, wasBreak ? 'kitchen' : 'anywhere');
    state.lastEvent = `犯規（${foulReason}）！換 ${opponent.name} 獲得${wasBreak ? '開球線後' : '全場'}自由球。`;
    state.lastEventType = 'foul';
    return;
  }

  // 中式黑八規則：開球進球不決定分組，球局保持開放，進球者繼續
  if (wasBreak) {
    if (solidsPotted.length > 0 || stripesPotted.length > 0) {
      recordShotStats(state, shooter.id, true);
      state.ballInHand = false;
      state.phase = 'aiming';
      state.lastShotBadge = { text: '💥 完美開球進袋！', kind: 'gold' };
      state.lastEvent = `${shooter.name} 開球進球！球局仍為開放（尚未分組），請繼續選球。`;
      state.lastEventType = 'good';
      return;
    }
    recordShotStats(state, shooter.id, false);
    state.currentTurnIndex = nextIndex;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `開球未進，球局開放，換 ${opponent.name} 擊球。`;
    state.lastEventType = 'info';
    return;
  }

  // 開放球局分組判定
  if (state.eightBallOpen) {
    if (solidsPotted.length > 0 && stripesPotted.length === 0) {
      recordShotStats(state, shooter.id, true);
      state.eightBallOpen = false;
      state.eightBallGroups[shooter.id] = 'solids';
      if (opponent.id !== shooter.id) state.eightBallGroups[opponent.id] = 'stripes';
      state.ballInHand = false;
      state.phase = 'aiming';
      state.lastShotBadge = classifyTrickBadge(state, shooter.id, summary, solidsPotted);
      state.lastEvent = `${shooter.name} 確立選擇【全色球（1–7）】，繼續擊球！`;
      state.lastEventType = 'good';
      return;
    }
    if (stripesPotted.length > 0 && solidsPotted.length === 0) {
      recordShotStats(state, shooter.id, true);
      state.eightBallOpen = false;
      state.eightBallGroups[shooter.id] = 'stripes';
      if (opponent.id !== shooter.id) state.eightBallGroups[opponent.id] = 'solids';
      state.ballInHand = false;
      state.phase = 'aiming';
      state.lastShotBadge = classifyTrickBadge(state, shooter.id, summary, stripesPotted);
      state.lastEvent = `${shooter.name} 確立選擇【花色球（9–15）】，繼續擊球！`;
      state.lastEventType = 'good';
      return;
    }
    if (solidsPotted.length > 0 && stripesPotted.length > 0) {
      // 同時進全色和花色，球局維持開放並繼續
      recordShotStats(state, shooter.id, true);
      state.ballInHand = false;
      state.phase = 'aiming';
      state.lastShotBadge = { text: '💥 雙花進袋！', kind: 'gold' };
      state.lastEvent = `${shooter.name} 同時進全色與花色球，球局維持開放，請繼續擊球！`;
      state.lastEventType = 'good';
      return;
    }
    recordShotStats(state, shooter.id, false);
    state.currentTurnIndex = nextIndex;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `${shooter.name} 未進球，換 ${opponent.name} 擊球。`;
    state.lastEventType = 'info';
    return;
  }

  // 已分組狀態：檢查是否打進自己的球
  const pottedOwn = myGroup === 'solids' ? solidsPotted.length > 0 : stripesPotted.length > 0;
  if (pottedOwn) {
    recordShotStats(state, shooter.id, true);
    const ownList = myGroup === 'solids' ? solidsPotted : stripesPotted;
    const badge = classifyTrickBadge(state, shooter.id, summary, ownList);
    state.lastShotBadge = badge;
    if (badge && badge.kind === 'gold') state.lastShotHighlight = true;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `${badge ? `${badge.text} ` : ''}${shooter.name} 打進己方球組，繼續擊球！`;
    state.lastEventType = 'good';
  } else {
    recordShotStats(state, shooter.id, false);
    state.currentTurnIndex = nextIndex;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `${shooter.name} 未進己方目標球，換 ${opponent.name} 擊球。`;
    state.lastEventType = 'info';
  }
}

// =========================================================================
// 3. 司諾克規則結算（6 紅球與 15 紅球通用）
// =========================================================================
function respotSnookerColor(state, ball) {
  const spots = getSnookerSpots(state.modeId);
  const targetSpot = spots[ball.kind];
  const candidates = [ball.kind, 'black', 'pink', 'blue', 'brown', 'green', 'yellow'];

  // 先嘗試自身置球點，若被佔用依司諾克規則找最高分空點
  const geom = GAME_MODES[state.modeId].table;
  const R = geom.ballRadius;
  const minDist = 2 * R + 0.0025;
  const isExactFree = (x, z) => {
    for (const b of state.balls) {
      if (b.pocketed || b.id === ball.id) continue;
      if (Math.hypot(x - b.x, z - b.z) < minDist) return false;
    }
    return true;
  };

  let placed = null;
  for (const key of candidates) {
    const sp = spots[key];
    if (isExactFree(sp.x, sp.z)) {
      placed = sp;
      break;
    }
  }
  if (!placed) {
    placed = findAvailableSpot(state.balls, state.modeId, targetSpot.x, targetSpot.z, 1);
  }

  ball.pocketed = false;
  ball.pocketId = null;
  ball.vx = ball.vz = ball.ux = ball.uz = ball.wz = 0;
  ball.x = placed.x;
  ball.z = placed.z;
}

function getNextClearanceTarget(balls) {
  for (const key of SNOOKER_COLOR_ORDER) {
    const b = balls.find(ball => ball.kind === key && !ball.pocketed);
    if (b) return key;
  }
  return null;
}

function resolveSnookerShot(state, summary, preSnap = null) {
  const shooter = state.players[state.currentTurnIndex];
  const nextIndex = (state.currentTurnIndex + 1) % state.players.length;
  const opponent = state.players[nextIndex];
  const wasFreeBall = Boolean(state.snookerFreeBallActive);
  state.snookerFreeBallActive = false;

  const pottedIds = summary.pocketedOrder;
  const cueScratched = pottedIds.includes(0);
  const pottedBalls = pottedIds
    .filter(id => id !== 0)
    .map(id => state.balls.find(b => b.id === id))
    .filter(Boolean);

  const firstHitBall = summary.firstCueContactId !== null
    ? state.balls.find(b => b.id === summary.firstCueContactId)
    : null;

  const target = state.snookerTarget; // 'red' | 'any_color' | colorKey
  const targetMinValue = target === 'red' ? 1 : (target === 'any_color' ? 4 : SNOOKER_COLORS[target].value);

  let foulReason = null;
  let foulPoints = Math.max(4, targetMinValue);

  const raiseFoulPoints = (val) => {
    if (val > foulPoints) foulPoints = val;
  };

  if (cueScratched) {
    foulReason = '母球洗袋';
  } else if (!firstHitBall) {
    foulReason = '未撞擊到任何球';
  } else if (wasFreeBall) {
    // 自由球（Free Ball）回合：可合法撞擊任何彩球或目標球當作額外目標
  } else {
    // 檢查第一撞擊是否合法
    if (target === 'red' && firstHitBall.kind !== 'red') {
      foulReason = `目標為紅球，卻先撞到${firstHitBall.label}`;
      raiseFoulPoints(firstHitBall.value);
    } else if (target === 'any_color' && firstHitBall.kind === 'red') {
      foulReason = '目標為彩球，卻先撞到紅球';
    } else if (target !== 'red' && target !== 'any_color' && firstHitBall.kind !== target) {
      foulReason = `清彩階段必須先撞${SNOOKER_COLORS[target].label}，卻先撞到${firstHitBall.label}`;
      raiseFoulPoints(firstHitBall.value);
    }
  }

  // 檢查進袋球是否合法
  if (!foulReason && pottedBalls.length > 0 && !wasFreeBall) {
    if (target === 'red') {
      const wrong = pottedBalls.find(b => b.kind !== 'red');
      if (wrong) {
        foulReason = `目標為紅球，卻誤進${wrong.label}`;
        raiseFoulPoints(wrong.value);
      }
    } else if (target === 'any_color') {
      const wrongRed = pottedBalls.find(b => b.kind === 'red');
      if (wrongRed) {
        foulReason = '彩球回合卻誤進紅球';
      } else if (pottedBalls.length > 1) {
        foulReason = '彩球回合不可同時打進多顆彩球';
        for (const b of pottedBalls) raiseFoulPoints(b.value);
      } else if (pottedBalls[0].id !== firstHitBall.id) {
        foulReason = `先撞${firstHitBall.label}卻誤進${pottedBalls[0].label}`;
        raiseFoulPoints(Math.max(firstHitBall.value, pottedBalls[0].value));
      }
    } else {
      const wrong = pottedBalls.find(b => b.kind !== target);
      if (wrong) {
        foulReason = `清彩階段目標${SNOOKER_COLORS[target].label}，卻誤進${wrong.label}`;
        raiseFoulPoints(wrong.value);
      }
    }
  }

  for (const b of pottedBalls) {
    if (foulReason) raiseFoulPoints(b.value);
  }

  state.isBreakShot = false;

  // 若犯規
  if (foulReason) {
    recordShotStats(state, shooter.id, false);
    const onlyBlackBefore = state.snookerClearance && target === 'black';
    for (const b of pottedBalls) {
      if (b.kind !== 'red') {
        respotSnookerColor(state, b);
      }
    }

    if (opponent.id !== shooter.id) {
      state.scores[opponent.id] = (state.scores[opponent.id] || 0) + foulPoints;
    }
    state.breaks[shooter.id] = 0;

    if (onlyBlackBefore || state.snookerRespotBlack) {
      return finishSnookerFrame(state, `${shooter.name} 在黑球階段犯規（${foulReason}），對手加 ${foulPoints} 分！`);
    }

    const redsLeft = state.balls.filter(b => b.kind === 'red' && !b.pocketed).length;
    if (redsLeft > 0) {
      state.snookerTarget = 'red';
      state.snookerClearance = false;
    } else {
      state.snookerClearance = true;
      state.snookerTarget = getNextClearanceTarget(state.balls) || 'black';
    }

    state.currentTurnIndex = nextIndex;
    if (cueScratched) {
      resetCueBallForPlacement(state, 'dzone');
    } else {
      state.ballInHand = false;
      state.phase = 'aiming';
    }

    // 職業司諾克規則：若為 2 人局且有保留擊球前快照，提供對手「繼續擊球 / Miss 復位重打 / Free Ball 自由球」決定權！
    if (state.players.length >= 2 && preSnap?.preBalls) {
      state.snookerPreFoulSnapshot = preSnap;
      state.snookerFoulChoice = {
        offenderId: shooter.id,
        offenderName: shooter.name,
        deciderId: opponent.id,
        canReplay: !cueScratched,
        canFreeBall: !cueScratched && redsLeft > 0
      };
    }

    state.lastEvent = `犯規（${foulReason}）！${opponent.name} 獲得 ${foulPoints} 分${cueScratched ? '與 D 區自由球' : '（可選繼續打／Miss 重打／自由球）'}。`;
    state.lastEventType = 'foul';
    return;
  }

  // 自由球（Free Ball）合法進彩球：計 1 分（比照紅球），彩球回位，下一步改打彩球！
  if (wasFreeBall && pottedBalls.length > 0) {
    recordShotStats(state, shooter.id, true);
    const gain = target === 'red' ? 1 : targetMinValue;
    for (const b of pottedBalls) {
      if (b.kind !== 'red') respotSnookerColor(state, b);
    }
    state.scores[shooter.id] = (state.scores[shooter.id] || 0) + gain;
    state.breaks[shooter.id] = (state.breaks[shooter.id] || 0) + gain;
    if (state.breaks[shooter.id] > (state.highestBreaks[shooter.id] || 0)) {
      state.highestBreaks[shooter.id] = state.breaks[shooter.id];
    }
    state.snookerTarget = target === 'red' ? 'any_color' : target;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastShotBadge = { text: '🎯 自由球得分！', kind: 'accent' };
    state.lastEvent = `${shooter.name} 自由球打進（+${gain} 分，單桿 ${state.breaks[shooter.id]}），請繼續擊打！`;
    state.lastEventType = 'good';
    return;
  }

  // 合法擊球但未進球
  if (pottedBalls.length === 0) {
    recordShotStats(state, shooter.id, false);
    state.breaks[shooter.id] = 0;
    const redsLeft = state.balls.filter(b => b.kind === 'red' && !b.pocketed).length;
    if (redsLeft > 0) {
      state.snookerTarget = 'red';
      state.snookerClearance = false;
    } else {
      state.snookerClearance = true;
      state.snookerTarget = getNextClearanceTarget(state.balls) || 'black';
    }

    state.currentTurnIndex = nextIndex;
    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `${shooter.name} 未進球，換 ${opponent.name} 擊球。`;
    state.lastEventType = 'info';
    return;
  }

  // 合法進球！計分並累積單桿 Break（偵測單桿破 50 / 破百 Century Break！）
  recordShotStats(state, shooter.id, true);
  const prevBreak = state.breaks[shooter.id] || 0;
  const gained = pottedBalls.reduce((sum, b) => sum + b.value, 0);
  state.scores[shooter.id] = (state.scores[shooter.id] || 0) + gained;
  state.breaks[shooter.id] = prevBreak + gained;
  if (state.breaks[shooter.id] > (state.highestBreaks[shooter.id] || 0)) {
    state.highestBreaks[shooter.id] = state.breaks[shooter.id];
  }

  const curBreak = state.breaks[shooter.id];
  if (prevBreak < 100 && curBreak >= 100) {
    state.lastShotBadge = { text: `👑 單桿破百 ${curBreak} 分！CENTURY!`, kind: 'gold' };
    state.lastShotHighlight = true;
  } else if (prevBreak < 50 && curBreak >= 50) {
    state.lastShotBadge = { text: `🔥 單桿破 50（${curBreak} 分）！`, kind: 'fire' };
    state.lastShotHighlight = true;
  } else {
    state.lastShotBadge = classifyTrickBadge(state, shooter.id, summary, pottedBalls.map(b => b.id));
  }

  const redsLeft = state.balls.filter(b => b.kind === 'red' && !b.pocketed).length;

  if (target === 'red') {
    state.snookerTarget = 'any_color';
    state.ballInHand = false;
    state.phase = 'aiming';
    if (summary.jumpedOver) state.lastShotHighlight = true;
    state.lastEvent = `${shooter.name} 打進 ${pottedBalls.length} 顆紅球（+${gained} 分，單桿 ${state.breaks[shooter.id]}），請接著打彩球！`;
    state.lastEventType = 'good';
    return;
  }

  if (target === 'any_color') {
    const pottedColor = pottedBalls[0];
    respotSnookerColor(state, pottedColor);
    if (pottedColor.value >= 6) state.lastShotHighlight = true;

    if (redsLeft > 0) {
      state.snookerTarget = 'red';
      state.snookerClearance = false;
    } else {
      state.snookerClearance = true;
      state.snookerTarget = getNextClearanceTarget(state.balls) || 'yellow';
    }

    state.ballInHand = false;
    state.phase = 'aiming';
    state.lastEvent = `${shooter.name} 打進${pottedColor.label}（+${gained} 分，單桿 ${state.breaks[shooter.id]}）！`;
    state.lastEventType = 'good';
    return;
  }

  // 清彩階段：進袋彩球不回位
  const nextColor = getNextClearanceTarget(state.balls);
  if (!nextColor) {
    state.lastShotHighlight = true;
    return finishSnookerFrame(state, `${shooter.name} 清台打進最後黑球（+${gained} 分）！`);
  }

  state.snookerTarget = nextColor;
  state.ballInHand = false;
  state.phase = 'aiming';
  state.lastEvent = `${shooter.name} 清掉${pottedBalls[0].label}（+${gained} 分，單桿 ${state.breaks[shooter.id]}），下一目標：${SNOOKER_COLORS[nextColor].label}！`;
  state.lastEventType = 'good';
}

function finishSnookerFrame(state, prefixMsg) {
  if (state.players.length === 1) {
    state.phase = 'frame_over';
    state.winnerId = state.players[0].id;
    state.lastEvent = `${prefixMsg} 本局總分 ${state.scores[state.players[0].id]} 分！🏆`;
    state.lastEventType = 'win';
    return;
  }

  const p0 = state.players[0];
  const p1 = state.players[1];
  const s0 = state.scores[p0.id] || 0;
  const s1 = state.scores[p1.id] || 0;

  if (s0 === s1) {
    // 司諾克平分：爭黑球（Re-spotted Black）！
    const black = state.balls.find(b => b.kind === 'black');
    respotSnookerColor(state, black);
    state.snookerRespotBlack = true;
    state.snookerClearance = true;
    state.snookerTarget = 'black';
    state.currentTurnIndex = (state.currentTurnIndex + 1) % state.players.length;
    resetCueBallForPlacement(state, 'dzone');
    state.lastEvent = `雙方 ${s0}:${s1} 平分！進入【爭黑球】決勝，請在 D 區擺放母球！`;
    state.lastEventType = 'info';
    return;
  }

  const winner = s0 > s1 ? p0 : p1;
  const loser = s0 > s1 ? p1 : p0;
  state.phase = 'frame_over';
  state.winnerId = winner.id;
  state.loserId = loser.id;
  state.lastEvent = `${prefixMsg} 最終比數 ${p0.name} ${s0} : ${s1} ${p1.name}，由 ${winner.name} 獲勝！🏆`;
  state.lastEventType = 'win';
}
