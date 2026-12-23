/**
 * 四階撞球 AI 引擎：業餘 / 職業 / 大師 / 世界之巔（球王級準度＋真實斯諾克藏球防守＋跳球／弧線解球）
 * 支援美式九號球、中式黑八（含報袋）、司諾克（6紅／15紅，含 Miss 重打與 Free Ball 決策）。
 * 完全使用與人類玩家相同的 240Hz 3D 物理引擎，絕不作弊！
 */
import { getTableGeometry } from '../shared/constants.js';
import {
  applyCueShot,
  advanceFrame,
  areBallsMoving,
  isValidCuePlacement
} from '../shared/physics.js';
import { getLowestNineBall } from '../shared/rules.js';

export const AI_LEVELS = {
  amateur: {
    id: 'amateur',
    name: 'AI · 業餘球手',
    shortName: '業餘',
    angleJitter: 0.042,     // ±2.4° 業餘自然手感
    powerJitter: 0.12,
    useSpin: false,
    useRollout: false,
    useSafety: false,
    useThrowComp: false,
    useBankCombo: false,
    rolloutCandidates: 0,
    positionWeight: 0.0
  },
  pro: {
    id: 'pro',
    name: 'AI · 職業選手',
    shortName: '職業',
    angleJitter: 0.0105,    // ±0.60° 職業俱樂部好手：中近台穩準＋基本物理驗證與一庫解球
    powerJitter: 0.045,
    useSpin: true,
    useRollout: true,
    useSafety: false,
    useThrowComp: false,
    useBankCombo: false,
    rolloutCandidates: 4,
    positionWeight: 0.35
  },
  master: {
    id: 'master',
    name: 'AI · 大師',
    shortName: '大師',
    angleJitter: 0.0030,    // ±0.17° 賽級大師：CIT 偏移補償＋走位精算＋斯諾克防守與一庫解球
    powerJitter: 0.020,
    useSpin: true,
    useRollout: true,
    useSafety: true,
    useThrowComp: true,
    useBankCombo: false,
    rolloutCandidates: 9,
    positionWeight: 0.85
  },
  apex: {
    id: 'apex',
    name: 'AI · 世界之巔',
    shortName: '世界之巔',
    angleJitter: 0.00008,   // ±0.0045° 終極 99%+ 球王雷射準度＋袋心雙向校準＋翻袋／傳球＋鎖死斯諾克防守＋兩庫／跳球／弧線反做解球！
    powerJitter: 0.002,
    useSpin: true,
    useRollout: true,
    useSafety: true,
    useThrowComp: true,
    useBankCombo: true,
    rolloutCandidates: 18,
    positionWeight: 1.45
  }
};

function gaussianRandom() {
  const u = Math.max(1e-6, Math.random());
  const v = Math.random();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.max(-2.1, Math.min(2.1, z));
}

function getLegalTargets(match, aiPlayerId) {
  const balls = match.balls.filter(b => b.id !== 0 && !b.pocketed);

  if (match.modeId === 'nineball') {
    const low = getLowestNineBall(match.balls);
    return low ? [low] : [];
  }

  if (match.modeId === 'eightball') {
    if (match.eightBallOpen) return balls.filter(b => b.id !== 8);
    const grp = match.eightBallGroups[aiPlayerId];
    const own = balls.filter(b => (grp === 'solids' ? b.id <= 7 : b.id >= 9));
    return own.length > 0 ? own : balls.filter(b => b.id === 8);
  }

  // 司諾克
  if (match.snookerFreeBallActive) {
    return balls;
  }
  const t = match.snookerTarget;
  if (t === 'red') return balls.filter(b => b.kind === 'red');
  if (t === 'any_color') return balls.filter(b => b.kind !== 'red').sort((a, b) => b.value - a.value);
  return balls.filter(b => b.kind === t);
}

function isPathClear(balls, x1, z1, x2, z2, R, ignoreIds) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return true;
  const blockR = 2 * R * 1.03;
  const blockRSq = blockR * blockR;

  for (const b of balls) {
    if (b.pocketed || ignoreIds.has(b.id)) continue;
    const t = ((b.x - x1) * dx + (b.z - z1) * dz) / lenSq;
    if (t <= 0.02 || t >= 0.98) continue;
    const px = x1 + dx * t;
    const pz = z1 + dz * t;
    const dSq = (b.x - px) ** 2 + (b.z - pz) ** 2;
    if (dSq < blockRSq) return false;
  }
  return true;
}

/**
 * 評估某個停球局面下「對手有多難打」（供世界之巔／大師設計斯諾克藏球防守！）
 */
function scoreOpponentDifficulty(simBalls, match, aiPlayerId) {
  const geom = getTableGeometry(match.modeId);
  const R = geom.table.ballRadius;
  const cue = simBalls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return -500;

  // 找出對手的合法目標球
  let oppTargets;
  const remaining = simBalls.filter(b => b.id !== 0 && !b.pocketed);
  if (match.modeId === 'nineball') {
    const low = getLowestNineBall(simBalls);
    oppTargets = low ? [low] : [];
  } else if (match.modeId === 'eightball') {
    const aiGrp = match.eightBallGroups[aiPlayerId];
    if (match.eightBallOpen || !aiGrp) {
      oppTargets = remaining.filter(b => b.id !== 8);
    } else {
      const oppGrp = aiGrp === 'solids' ? 'stripes' : 'solids';
      const own = remaining.filter(b => (oppGrp === 'solids' ? b.id <= 7 : b.id >= 9));
      oppTargets = own.length > 0 ? own : remaining.filter(b => b.id === 8);
    }
  } else {
    const reds = remaining.filter(b => b.kind === 'red');
    oppTargets = reds.length > 0 ? reds : [remaining[0]].filter(Boolean);
  }

  if (oppTargets.length === 0) return 0;

  let visibleCount = 0;
  let easyPotScore = 0;
  let minTargetDist = Infinity;

  for (const tgt of oppTargets) {
    const d = Math.hypot(tgt.x - cue.x, tgt.z - cue.z);
    if (d < minTargetDist) minTargetDist = d;

    if (isPathClear(simBalls, cue.x, cue.z, tgt.x, tgt.z, R, new Set([0, tgt.id]))) {
      visibleCount += 1;
      // 檢查對手是否有簡單進球袋口
      for (const p of geom.pockets) {
        const tpX = p.x - tgt.x;
        const tpZ = p.z - tgt.z;
        const dTP = Math.hypot(tpX, tpZ) || 1;
        const gx = tgt.x - (tpX / dTP) * 2 * R;
        const gz = tgt.z - (tpZ / dTP) * 2 * R;
        const cgX = gx - cue.x;
        const cgZ = gz - cue.z;
        const dCG = Math.hypot(cgX, cgZ) || 1;
        const cutCos = (cgX * tpX + cgZ * tpZ) / (dCG * dTP);
        if (cutCos > 0.35 &&
            isPathClear(simBalls, cue.x, cue.z, gx, gz, R, new Set([0, tgt.id])) &&
            isPathClear(simBalls, tgt.x, tgt.z, p.x, p.z, R, new Set([0, tgt.id]))) {
          easyPotScore += cutCos * 65 / Math.max(0.5, dCG + dTP);
        }
      }
    }
  }

  // 貼庫防守加分（母球緊貼庫邊讓對手極難出桿加塞）
  const railDist = Math.min(geom.halfL - Math.abs(cue.x), geom.halfW - Math.abs(cue.z));
  const frozenRailBonus = railDist < 0.08 ? 28 : (railDist < 0.16 ? 12 : 0);

  // 完全藏死斯諾克（對手一顆合法目標球都看不到！）給予最高額防守獎勵！
  const snookerBonus = visibleCount === 0 ? 155 : 0;
  const longDistBonus = Math.min(55, (Number.isFinite(minTargetDist) ? minTargetDist : 1) * 24);

  return snookerBonus + longDistBonus + frozenRailBonus - easyPotScore * 1.6 - visibleCount * 8;
}

/**
 * 自由球最佳擺位（世界之巔會考慮擺出最順的下一球走位角度！）
 */
export function chooseAICuePlacement(match, aiPlayerId, levelId = 'pro') {
  const geom = getTableGeometry(match.modeId);
  const t = geom.table;
  const R = t.ballRadius;
  const restriction = match.placementRestriction || 'anywhere';
  const targets = getLegalTargets(match, aiPlayerId);

  if (match.isBreakShot) {
    const bx = restriction === 'dzone' && t.baulkD
      ? t.baulkD.x - t.baulkD.radius * 0.40
      : t.headStringX - 0.05;
    const bz = restriction === 'dzone' && t.baulkD ? t.baulkD.radius * 0.42 : (levelId === 'apex' ? 0.02 : (Math.random() - 0.5) * 0.14);
    if (isValidCuePlacement(match.balls, match.modeId, bx, bz, restriction)) {
      return { x: bx, z: bz };
    }
  }

  let bestPos = null;
  let bestScore = -Infinity;

  for (const target of targets) {
    for (const p of geom.pockets) {
      const dx = p.x - target.x;
      const dz = p.z - target.z;
      const distTP = Math.hypot(dx, dz);
      if (distTP < 0.05) continue;
      const ux = dx / distTP;
      const uz = dz / distTP;
      if (!isPathClear(match.balls, target.x, target.z, p.x, p.z, R, new Set([0, target.id]))) continue;

      for (const backD of [0.30, 0.44, 0.62, 0.22]) {
        const cx = target.x - ux * backD;
        const cz = target.z - uz * backD;
        if (!isValidCuePlacement(match.balls, match.modeId, cx, cz, restriction)) continue;
        if (!isPathClear(match.balls, cx, cz, target.x, target.z, R, new Set([0, target.id]))) continue;

        const score = 110 - distTP * 28 - backD * 8 + (target.value || 1) * 5;
        if (score > bestScore) {
          bestScore = score;
          bestPos = { x: cx, z: cz };
        }
      }
    }
  }

  if (bestPos) return bestPos;

  const minX = -geom.halfL + R * 2;
  const maxX = restriction === 'kitchen' ? t.headStringX : (restriction === 'dzone' && t.baulkD ? t.baulkD.x : geom.halfL - R * 2);
  const minZ = restriction === 'dzone' && t.baulkD ? -t.baulkD.radius : -geom.halfW + R * 2;
  const maxZ = restriction === 'dzone' && t.baulkD ? t.baulkD.radius : geom.halfW - R * 2;

  for (let i = 0; i < 60; i++) {
    const cx = minX + Math.random() * (maxX - minX);
    const cz = minZ + Math.random() * (maxZ - minZ);
    if (!isValidCuePlacement(match.balls, match.modeId, cx, cz, restriction)) continue;
    const anyTarget = targets[0];
    const clear = anyTarget && isPathClear(match.balls, cx, cz, anyTarget.x, anyTarget.z, R, new Set([0, anyTarget.id]));
    const sc = (clear ? 35 : 0) - (anyTarget ? Math.hypot(cx - anyTarget.x, cz - anyTarget.z) : 0);
    if (sc > bestScore) {
      bestScore = sc;
      bestPos = { x: cx, z: cz };
    }
  }

  const curCue = match.balls.find(b => b.id === 0);
  return bestPos || { x: curCue?.x ?? -0.5, z: curCue?.z ?? 0 };
}

/**
 * 精準物理前瞻模擬（支援跳球、大弧線扎桿、報袋檢核與停球後雙方局面評分！）
 */
function rolloutShot(match, aiPlayerId, targetId, expectedPocketId, angle, power, spinX, spinY, elevation = 0) {
  const simBalls = match.balls.map(b => ({ ...b }));
  const cue = simBalls.find(b => b.id === 0);
  if (!cue || cue.pocketed) return null;

  applyCueShot(cue, angle, power, spinX, spinY, elevation);

  const summary = {
    firstCueContactId: null,
    pocketedOrder: [],
    pocketedMap: {},
    railsAfterContact: new Set(),
    railsTotal: new Set(),
    jumpedOver: false
  };

  let t = 0;
  while (areBallsMoving(simBalls) && t < 10.5) {
    advanceFrame(simBalls, match.modeId, 1 / 30, summary);
    t += 1 / 30;
  }

  const scratched = summary.pocketedOrder.includes(0);
  const pottedTarget = targetId !== null && summary.pocketedOrder.includes(targetId);
  const pottedInExpected = !expectedPocketId || summary.pocketedMap[targetId] === expectedPocketId;
  const hitLegal = match.modeId === 'nineball'
    ? summary.firstCueContactId === targetId
    : (summary.firstCueContactId !== null && (
      targetId === null ||
      match.snookerFreeBallActive ||
      summary.firstCueContactId === targetId ||
      (match.modeId.startsWith('snooker') && match.snookerTarget === 'red' &&
        match.balls.find(b => b.id === summary.firstCueContactId)?.kind === 'red')
    ));

  const legalRail = summary.pocketedOrder.filter(id => id !== 0).length > 0 || summary.railsAfterContact.size > 0;
  const railRequired = !match.modeId.startsWith('snooker');

  let badPot = false;
  if (match.modeId === 'eightball' && summary.pocketedOrder.includes(8) && targetId !== 8) badPot = true;
  if (match.modeId === 'eightball' && targetId === 8 && pottedTarget && match.callPocket8 && !pottedInExpected) badPot = true;
  if (match.modeId.startsWith('snooker') && !match.snookerFreeBallActive) {
    for (const pid of summary.pocketedOrder) {
      if (pid === 0) continue;
      const pb = match.balls.find(b => b.id === pid);
      if (!pb) continue;
      if (match.snookerTarget === 'red' && pb.kind !== 'red') badPot = true;
      if (match.snookerTarget === 'any_color' && (pb.kind === 'red' || pid !== targetId)) badPot = true;
      if (match.snookerTarget !== 'red' && match.snookerTarget !== 'any_color' && pb.kind !== match.snookerTarget) badPot = true;
    }
  }

  // 評估進球後的下一球走位品質
  let posScore = 0;
  if (!scratched && !badPot && pottedTarget) {
    const geom = getTableGeometry(match.modeId);
    const nextCandidates = simBalls.filter(b => b.id !== 0 && !b.pocketed);
    let nextTarget = null;
    if (match.modeId === 'nineball') {
      nextTarget = getLowestNineBall(simBalls);
    } else if (match.modeId.startsWith('snooker')) {
      if (match.snookerTarget === 'red') {
        nextTarget = nextCandidates.find(b => b.kind === 'black')
          || nextCandidates.find(b => b.kind === 'pink')
          || nextCandidates.find(b => b.kind !== 'red');
      } else {
        nextTarget = nextCandidates.find(b => b.kind === 'red') || nextCandidates[0];
      }
    } else {
      const grp = match.eightBallGroups[aiPlayerId];
      nextTarget = nextCandidates.find(b => grp ? (grp === 'solids' ? b.id <= 7 : b.id >= 9) : b.id !== 8)
        || nextCandidates.find(b => b.id === 8)
        || nextCandidates[0];
    }

    if (nextTarget) {
      const dNext = Math.hypot(cue.x - nextTarget.x, cue.z - nextTarget.z);
      const clearNext = isPathClear(simBalls, cue.x, cue.z, nextTarget.x, nextTarget.z, geom.table.ballRadius, new Set([0, nextTarget.id]));
      // 進一步檢查下一球是否順手可下袋！
      let nextPotAngleBonus = 0;
      if (clearNext) {
        for (const p of geom.pockets) {
          const tpX = p.x - nextTarget.x;
          const tpZ = p.z - nextTarget.z;
          const dTP = Math.hypot(tpX, tpZ) || 1;
          const cutCos = ((nextTarget.x - cue.x) * tpX + (nextTarget.z - cue.z) * tpZ) / (Math.max(0.05, dNext) * dTP);
          if (cutCos > 0.5 && isPathClear(simBalls, nextTarget.x, nextTarget.z, p.x, p.z, geom.table.ballRadius, new Set([0, nextTarget.id]))) {
            nextPotAngleBonus = Math.max(nextPotAngleBonus, cutCos * 42);
          }
        }
      }
      const distPenalty = Math.abs(dNext - 0.56) * 22;
      const railMargin = Math.min(geom.halfL - Math.abs(cue.x), geom.halfW - Math.abs(cue.z));
      const railBonus = railMargin > 0.14 ? 14 : -18;
      posScore = (clearNext ? 38 : -28) + nextPotAngleBonus - distPenalty + railBonus;
    }
  }

  return {
    simBalls,
    scratched,
    badPot,
    hitLegal,
    legalShot: !scratched && !badPot && hitLegal && (!railRequired || legalRail),
    pottedTarget: pottedTarget && pottedInExpected,
    posScore,
    pottedCount: summary.pocketedOrder.filter(id => id !== 0).length,
    jumpedOver: summary.jumpedOver
  };
}

/**
 * 司諾克對方犯規後，AI 決定要「繼續打 / Miss 復位重打 / 指定自由球」
 */
export function chooseAISnookerFoulDecision(match, aiPlayerId, levelId = 'pro') {
  const choice = match.snookerFoulChoice;
  if (!choice) return 'play';
  const cfg = AI_LEVELS[levelId] || AI_LEVELS.pro;
  if (!cfg.useSafety) return 'play';

  // 檢查 AI 目前是否有容易進攻的球
  const geom = getTableGeometry(match.modeId);
  const R = geom.table.ballRadius;
  const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
  const targets = getLegalTargets(match, aiPlayerId);
  let hasClearTarget = false;
  if (cue) {
    for (const t of targets) {
      if (isPathClear(match.balls, cue.x, cue.z, t.x, t.z, R, new Set([0, t.id]))) {
        hasClearTarget = true;
        break;
      }
    }
  }
  if (!hasClearTarget && choice.canFreeBall) return 'freeball';
  if (!hasClearTarget && choice.canReplay) return 'replay';
  return 'play';
}

/**
 * 計算 AI 最佳擊球決策：{ angle, power, spinX, spinY, elevation, calledPocketId }
 */
export function computeAIShot(match, aiPlayerId, levelId = 'pro') {
  const cfg = AI_LEVELS[levelId] || AI_LEVELS.pro;
  const geom = getTableGeometry(match.modeId);
  const R = geom.table.ballRadius;
  const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return { angle: 0, power: 0.4, spinX: 0, spinY: 0, elevation: 0, calledPocketId: null };

  const targets = getLegalTargets(match, aiPlayerId);
  if (targets.length === 0) return { angle: 0, power: 0.35, spinX: 0, spinY: 0, elevation: 0, calledPocketId: null };

  // 1. 開球策略
  if (match.isBreakShot) {
    const apex = match.modeId === 'nineball'
      ? match.balls.find(b => b.id === 1)
      : targets.reduce((best, b) => (b.x < best.x ? b : best), targets[0]);
    if (apex) {
      if (match.modeId.startsWith('snooker')) {
        // 職業司諾克標準貼邊安全開球：擦擊紅球最側邊，母球吃兩庫回到頂庫防守！
        const edgeZ = apex.z + (cue.z >= 0 ? 0.115 : -0.115);
        const ang = Math.atan2(edgeZ - cue.z, apex.x + 0.12 - cue.x) + gaussianRandom() * cfg.angleJitter;
        return {
          angle: ang,
          power: 0.48 + (Math.random() - 0.5) * cfg.powerJitter,
          spinX: cue.z >= 0 ? 0.35 : -0.35,
          spinY: -0.15,
          elevation: 0,
          calledPocketId: null
        };
      }
      const ang = Math.atan2(apex.z - cue.z, apex.x - cue.x) + gaussianRandom() * cfg.angleJitter * 0.4;
      const pwr = Math.min(0.99, Math.max(0.80, 0.92 + (Math.random() - 0.5) * cfg.powerJitter));
      return { angle: ang, power: pwr, spinX: 0, spinY: cfg.useSpin ? 0.12 : 0, elevation: 0, calledPocketId: null };
    }
  }

  // 2. 列舉所有「合法目標球 × 6 個袋口」的候選進攻球
  const candidates = [];
  for (const target of targets) {
    for (const p of geom.pockets) {
      // 沿 45° 底袋對角線（或中袋垂直線）精準內縮對準袋口正中心，徹底避免 2:1 桌比縮放偏向長庫袋角！
      const inset = p.type === 'corner' ? 0.015 : 0.014;
      const aimPx = p.type === 'corner' ? p.x - Math.sign(p.x) * inset : p.x;
      const aimPz = p.z - Math.sign(p.z) * inset;
      const tpX = aimPx - target.x;
      const tpZ = aimPz - target.z;
      const distTP = Math.hypot(tpX, tpZ);
      if (distTP < 0.03) continue;
      const uTPx = tpX / distTP;
      const uTPz = tpZ / distTP;

      const ghostX = target.x - uTPx * (2 * R);
      const ghostZ = target.z - uTPz * (2 * R);
      const cgX = ghostX - cue.x;
      const cgZ = ghostZ - cue.z;
      const distCG = Math.hypot(cgX, cgZ);
      if (distCG < 0.02) continue;
      const uCGx = cgX / distCG;
      const uCGz = cgZ / distCG;

      const cutCos = uCGx * uTPx + uCGz * uTPz;
      if (cutCos < 0.16) continue;

      const cueClear = isPathClear(match.balls, cue.x, cue.z, ghostX, ghostZ, R, new Set([0, target.id]));
      const objClear = isPathClear(match.balls, target.x, target.z, aimPx, aimPz, R, new Set([0, target.id]));
      if (!cueClear || !objClear) continue;

      const angle = Math.atan2(cgZ, cgX);
      const narrowPocket = match.modeId !== 'nineball';
      const rawPower = 0.21 + (distCG + distTP) * (narrowPocket ? 0.145 : 0.175) + (1 - cutCos) * (narrowPocket ? 0.16 : 0.24);
      const basePower = Math.max(0.24, Math.min(0.84, rawPower));
      const valueBonus = match.modeId.startsWith('snooker') && match.snookerTarget === 'any_color'
        ? target.value * 9 : 0;
      const geoScore = cutCos * 78 - distCG * 15 - distTP * 21 + valueBonus;

      candidates.push({
        targetId: target.id,
        pocketId: p.id,
        angle,
        power: basePower,
        cutCos,
        distCG,
        distTP,
        geoScore
      });
    }
  }
  candidates.sort((a, b) => b.geoScore - a.geoScore);

  // 3. 進攻推演（世界之巔含碰撞偏轉 CIT 微角校準＋高／中／低／左右塞多桿法走位精算！）
  let bestOffense = null;
  let bestOffenseScore = -Infinity;

  if (candidates.length > 0) {
    if (cfg.useRollout) {
      const topN = candidates.slice(0, cfg.rolloutCandidates);
      const spinOptions = cfg.id === 'apex'
        ? [
            { sx: 0, sy: 0 },
            { sx: 0, sy: 0.65 },
            { sx: 0, sy: -0.68 },
            { sx: 0.42, sy: 0.2 },
            { sx: -0.42, sy: 0.2 }
          ]
        : [{ sx: 0, sy: 0 }, { sx: 0, sy: 0.35 }, { sx: 0, sy: -0.35 }];

      for (const cand of topN) {
        // 針對薄球進行細粒度 CIT 碰撞偏轉多段微角修正，世界之巔更會自動測試柔和／標準兩種力道確保 99%+ 進球率！
        const angleOffsets = cfg.useThrowComp && cand.cutCos < 0.96
          ? (cfg.id === 'apex'
              ? [0, 0.0018, -0.0018, 0.0036, -0.0036, 0.006, -0.006, 0.0095, -0.0095]
              : [0, 0.0022, -0.0022, 0.005, -0.005])
          : [0];
        const powerTries = cfg.id === 'apex'
          ? [cand.power, Math.max(0.24, cand.power * 0.80)]
          : [cand.power];

        let foundForCand = false;
        for (const tryPower of powerTries) {
          for (const aOff of angleOffsets) {
            const testAng = cand.angle + aOff;
            const probe = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, testAng, tryPower, 0, 0, 0);
            if (!probe || !probe.legalShot || !probe.pottedTarget) continue;

            // 世界之巔與大師專屬【袋心雙向校準（Dead-Center Bisection）】：
            // 針對每一次選用的實際桿法 (spinX, spinY) 掃描完整左右袋角容錯區間 [lowAng, highAng]，
            // 完美補償拉桿／推桿 CIT 偏轉與左右塞弧線（Swerve），永遠鎖定正袋心出桿！
            const centerForSpin = (seedAng, sx, sy, seedRes) => {
              if (cfg.id !== 'apex' && cfg.id !== 'master') return { angle: seedAng, res: seedRes, width: 0.002 };
              const steps = cfg.id === 'apex'
                ? [0.0006, 0.0012, 0.0020, 0.0032, 0.0048, 0.0072, 0.0105]
                : [0.0012, 0.0028, 0.0052];
              let lowAng = seedAng;
              let highAng = seedAng;
              for (const step of steps) {
                const rL = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, seedAng - step, tryPower, sx, sy, 0);
                if (rL && rL.legalShot && rL.pottedTarget) lowAng = seedAng - step;
                else break;
              }
              for (const step of steps) {
                const rH = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, seedAng + step, tryPower, sx, sy, 0);
                if (rH && rH.legalShot && rH.pottedTarget) highAng = seedAng + step;
                else break;
              }
              const midAng = (lowAng + highAng) * 0.5;
              if (Math.abs(midAng - seedAng) > 1e-5) {
                const midRes = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, midAng, tryPower, sx, sy, 0);
                if (midRes && midRes.legalShot && midRes.pottedTarget) {
                  return { angle: midAng, res: midRes, width: highAng - lowAng };
                }
              }
              return { angle: seedAng, res: seedRes, width: highAng - lowAng };
            };

            const baseCentered = centerForSpin(testAng, 0, 0, probe);

            // 確認正袋心必進球後，精算各種桿法走位，並對採用的旋轉再做一次正袋心校準！
            for (const sp of spinOptions) {
              let chosen;
              if (sp.sx === 0 && sp.sy === 0) {
                chosen = baseCentered;
              } else {
                const rawRes = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, baseCentered.angle, tryPower, sp.sx, sp.sy, 0);
                if (!rawRes || !rawRes.legalShot || !rawRes.pottedTarget) continue;
                chosen = centerForSpin(baseCentered.angle, sp.sx, sp.sy, rawRes);
              }
              if (!chosen?.res || !chosen.res.legalShot || !chosen.res.pottedTarget) continue;
              const marginBonus = Math.min(62, chosen.width * 6200);
              const total = 260 + cand.geoScore + marginBonus + chosen.res.posScore * cfg.positionWeight + (chosen.res.pottedCount > 1 ? 20 : 0);
              if (total > bestOffenseScore) {
                bestOffenseScore = total;
                bestOffense = {
                  angle: chosen.angle,
                  power: tryPower,
                  spinX: sp.sx,
                  spinY: sp.sy,
                  elevation: 0,
                  calledPocketId: cand.pocketId,
                  verifiedPot: true,
                  marginWidth: chosen.width
                };
              }
            }
            foundForCand = true;
            break;
          }
          if (foundForCand) break;
        }
      }
    } else {
      const pickIdx = cfg.id === 'amateur' && candidates.length > 1 && Math.random() < 0.35 ? 1 : 0;
      const c = candidates[pickIdx];
      bestOffense = {
        angle: c.angle,
        power: c.power,
        spinX: 0,
        spinY: cfg.useSpin ? (c.cutCos > 0.78 ? 0.18 : 0) : 0,
        elevation: 0,
        calledPocketId: c.pocketId,
        verifiedPot: false
      };
      bestOffenseScore = 100 + c.geoScore;
    }
  }

  // 3.5 世界之巔專屬：當無直接高把握進攻球時，先搜尋「一庫翻袋（Bank Shot）」與「借力傳球（Combo）」！
  if (cfg.useBankCombo && !bestOffense) {
    const visibleForBank = targets.filter(t => isPathClear(match.balls, cue.x, cue.z, t.x, t.z, R, new Set([0, t.id])));
    for (const target of visibleForBank.slice(0, 3)) {
      for (const p of geom.pockets) {
        const bankMirrors = [
          { mx: p.x, mz: -2 * geom.halfW - p.z },
          { mx: p.x, mz:  2 * geom.halfW - p.z }
        ];
        for (const bm of bankMirrors) {
          const tpX = bm.mx - target.x;
          const tpZ = bm.mz - target.z;
          const dTP = Math.hypot(tpX, tpZ);
          if (dTP < 0.35 || dTP > 2.8) continue;
          const uTPx = tpX / dTP;
          const uTPz = tpZ / dTP;
          const gx = target.x - uTPx * (2 * R);
          const gz = target.z - uTPz * (2 * R);
          const cgX = gx - cue.x;
          const cgZ = gz - cue.z;
          const dCG = Math.hypot(cgX, cgZ);
          if (dCG < 0.04) continue;
          const cutCos = (cgX * uTPx + cgZ * uTPz) / dCG;
          if (cutCos < 0.38) continue;
          if (!isPathClear(match.balls, cue.x, cue.z, gx, gz, R, new Set([0, target.id]))) continue;

          const baseAng = Math.atan2(cgZ, cgX);
          const pwr = Math.max(0.45, Math.min(0.78, 0.36 + dTP * 0.16));
          for (const aOff of [0, 0.008, -0.008]) {
            const res = rolloutShot(match, aiPlayerId, target.id, p.id, baseAng + aOff, pwr, 0, 0, 0);
            if (res && res.legalShot && res.pottedTarget) {
              // 確認翻袋不是極端僥倖擦邊球
              const rL = rolloutShot(match, aiPlayerId, target.id, p.id, baseAng + aOff - 0.0012, pwr, 0, 0, 0);
              const rR = rolloutShot(match, aiPlayerId, target.id, p.id, baseAng + aOff + 0.0012, pwr, 0, 0, 0);
              if (rL?.pottedTarget || rR?.pottedTarget) {
                const sc = 235 + res.posScore * cfg.positionWeight;
                if (sc > bestOffenseScore) {
                  bestOffenseScore = sc;
                  bestOffense = {
                    angle: baseAng + aOff,
                    power: pwr,
                    spinX: 0,
                    spinY: 0,
                    elevation: 0,
                    calledPocketId: p.id,
                    verifiedPot: true,
                    marginWidth: 0.0024
                  };
                }
                break;
              }
            }
          }
        }
      }
    }
  }

  // 若找到了高把握必進球直接進攻（世界之巔若僅有極低容錯僥倖球，會先比較斯諾克鎖死防守再做決定！）
  if (bestOffense && (!cfg.useSafety || (bestOffense.verifiedPot && (cfg.id !== 'apex' || (bestOffense.marginWidth ?? 0.004) >= 0.0012)))) {
    return applyJitter(bestOffense, cfg);
  }

  // 4. 職業級防守／做球（Safety & Snooker Engine）：當沒好進攻球時，主動做斯諾克把母球藏到對手死角！
  if (cfg.useSafety || (cfg.id === 'pro')) {
    let bestSafety = null;
    let bestSafetyScore = -Infinity;

    const visibleTargets = targets.filter(t => isPathClear(match.balls, cue.x, cue.z, t.x, t.z, R, new Set([0, t.id])));

    // (A) 貼邊輕碰／斯諾克藏母球候選（世界之巔掃描 15 組貼庫／藏球障礙路線，專門把對手徹底鎖死！）
    if (cfg.useSafety) {
      for (const target of visibleTargets.slice(0, 5)) {
        const baseAng = Math.atan2(target.z - cue.z, target.x - cue.x);
        const dist = Math.hypot(target.x - cue.x, target.z - cue.z);
        const halfSpan = Math.asin(Math.min(0.95, (1.84 * R) / Math.max(2 * R, dist)));

        const safetyVariations = cfg.id === 'apex'
          ? [
              { aOff: -halfSpan * 0.90, p: 0.24, sy: 0 },
              { aOff:  halfSpan * 0.90, p: 0.24, sy: 0 },
              { aOff: -halfSpan * 0.80, p: 0.34, sy: 0.25 },
              { aOff:  halfSpan * 0.80, p: 0.34, sy: 0.25 },
              { aOff: -halfSpan * 0.60, p: 0.42, sy: -0.55 },
              { aOff:  halfSpan * 0.60, p: 0.42, sy: -0.55 },
              { aOff: -halfSpan * 0.40, p: 0.56, sy: 0.45 },
              { aOff:  halfSpan * 0.40, p: 0.56, sy: 0.45 },
              { aOff: -halfSpan * 0.22, p: 0.46, sy: -0.82 },
              { aOff:  halfSpan * 0.22, p: 0.46, sy: -0.82 },
              { aOff: 0, p: 0.34, sy: -0.85 },
              { aOff: 0, p: 0.48, sy: 0.0 },
              { aOff: -halfSpan * 0.72, p: 0.50, sy: -0.35 },
              { aOff:  halfSpan * 0.72, p: 0.50, sy: -0.35 }
            ]
          : [
              { aOff: -halfSpan * 0.85, p: 0.30, sy: 0 },
              { aOff:  halfSpan * 0.85, p: 0.30, sy: 0 },
              { aOff: -halfSpan * 0.55, p: 0.44, sy: -0.5 },
              { aOff:  halfSpan * 0.55, p: 0.44, sy: -0.5 },
              { aOff: 0, p: 0.36, sy: -0.75 },
              { aOff: -halfSpan * 0.35, p: 0.58, sy: 0.4 },
              { aOff:  halfSpan * 0.35, p: 0.58, sy: 0.4 }
            ];

        for (const v of safetyVariations) {
          const testAng = baseAng + v.aOff;
          const res = rolloutShot(match, aiPlayerId, target.id, null, testAng, v.p, 0, v.sy, 0);
          if (!res || !res.legalShot) continue;
          const diffScore = scoreOpponentDifficulty(res.simBalls, match, aiPlayerId) + (res.pottedTarget ? 120 : 0);
          if (diffScore > bestSafetyScore) {
            bestSafetyScore = diffScore;
            bestSafety = {
              angle: testAng,
              power: v.p,
              spinX: 0,
              spinY: v.sy,
              elevation: 0,
              calledPocketId: null
            };
          }
        }
      }
    }

    // (B) 若完全被障礙球做成斯諾克（visibleTargets 為空）：一庫細掃（含順逆塞繞障）＋兩庫 Z 字解球＋3D 跳球＋大弧線扎桿！
    if (visibleTargets.length === 0) {
      const target = targets[0];
      const escapeAttempts = [];

      // 1) 四面庫邊一庫鏡像細掃（世界之巔含 ±0.015/±0.038 微角與左右塞吃庫變角！）
      const mirrors = [
        { mx: target.x, mz: -2 * geom.halfW - target.z },
        { mx: target.x, mz:  2 * geom.halfW - target.z },
        { mx: -2 * geom.halfL - target.x, mz: target.z },
        { mx:  2 * geom.halfL - target.x, mz: target.z }
      ];
      const kickOffsets = cfg.id === 'apex' ? [0, 0.016, -0.016, 0.036, -0.036] : [0, 0.025, -0.025];
      for (const w of mirrors) {
        const ang = Math.atan2(w.mz - cue.z, w.mx - cue.x);
        for (const off of kickOffsets) {
          escapeAttempts.push({ angle: ang + off, power: 0.52, spinX: 0, spinY: 0, elevation: 0 });
        }
        if (cfg.id === 'apex') {
          escapeAttempts.push({ angle: ang + 0.055, power: 0.58, spinX: -0.60, spinY: 0, elevation: 0 });
          escapeAttempts.push({ angle: ang - 0.055, power: 0.58, spinX:  0.60, spinY: 0, elevation: 0 });
        }
      }

      // 2) 世界之巔專屬：兩庫折線解球（雙面鏡像 2-Rail Kick，一庫全封死也能解出來！）
      if (cfg.id === 'apex') {
        const twoRailMirrors = [
          { mx: -2 * geom.halfL - target.x, mz: -2 * geom.halfW - target.z },
          { mx:  2 * geom.halfL - target.x, mz: -2 * geom.halfW - target.z },
          { mx: -2 * geom.halfL - target.x, mz:  2 * geom.halfW - target.z },
          { mx:  2 * geom.halfL - target.x, mz:  2 * geom.halfW - target.z }
        ];
        for (const m2 of twoRailMirrors) {
          const ang2 = Math.atan2(m2.mz - cue.z, m2.mx - cue.x);
          escapeAttempts.push({ angle: ang2, power: 0.68, spinX: 0, spinY: 0.1, elevation: 0 });
          escapeAttempts.push({ angle: ang2 + 0.022, power: 0.70, spinX: 0, spinY: 0.1, elevation: 0 });
          escapeAttempts.push({ angle: ang2 - 0.022, power: 0.70, spinX: 0, spinY: 0.1, elevation: 0 });
        }
      }

      // 3) 世界之巔專屬：3D 跳球（Jump Shot）直飛越過障礙球（微定桿落地穩停，避免跳球洗袋）！
      const directAng = Math.atan2(target.z - cue.z, target.x - cue.x);
      if (cfg.id === 'apex' && !match.modeId.startsWith('snooker')) {
        escapeAttempts.push({ angle: directAng, power: 0.64, spinX: 0, spinY: -0.05, elevation: 0.64 });
        escapeAttempts.push({ angle: directAng, power: 0.74, spinX: 0, spinY: -0.08, elevation: 0.76 });
        escapeAttempts.push({ angle: directAng, power: 0.82, spinX: 0, spinY: -0.10, elevation: 0.86 });
      }

      // 4) 世界之巔專屬：大弧線扎桿（Parabolic Massé Curve）繞過障礙球！
      if (cfg.id === 'apex') {
        for (const curveOff of [0.20, 0.34]) {
          escapeAttempts.push({ angle: directAng - curveOff, power: 0.56, spinX:  0.94, spinY: -0.22, elevation: 0.66 });
          escapeAttempts.push({ angle: directAng + curveOff, power: 0.56, spinX: -0.94, spinY: -0.22, elevation: 0.66 });
        }
      }

      for (const att of escapeAttempts) {
        const res = rolloutShot(match, aiPlayerId, target.id, null, att.angle, att.power, att.spinX, att.spinY, att.elevation);
        if (!res || !res.legalShot) continue;
        // 世界之巔額外確認微幅誤差下也不會意外洗袋，並優先選擇能「解球兼反做斯諾克」的神級解球！
        if (cfg.id === 'apex') {
          const rL = rolloutShot(match, aiPlayerId, target.id, null, att.angle - 0.0025, att.power, att.spinX, att.spinY, att.elevation);
          const rR = rolloutShot(match, aiPlayerId, target.id, null, att.angle + 0.0025, att.power, att.spinX, att.spinY, att.elevation);
          if (rL?.scratched || rR?.scratched) continue;
        }
        const sc = 80 + scoreOpponentDifficulty(res.simBalls, match, aiPlayerId) + (res.pottedTarget ? 210 : 0) + (res.jumpedOver ? 32 : 0);
        if (sc > bestSafetyScore) {
          bestSafetyScore = sc;
          bestSafety = { ...att, calledPocketId: null };
        }
      }
    }

    // 若世界之巔有一個鎖死對手的超神防守（> 135 分）且唯一的進攻只是極低容錯僥倖球，果斷轉防守！
    if (bestOffense && bestOffense.verifiedPot && (!bestSafety || bestSafetyScore < 135)) {
      return applyJitter(bestOffense, cfg);
    }
    if (bestSafety) {
      return applyJitter(bestSafety, cfg);
    }
  }
  if (bestOffense && bestOffense.verifiedPot) {
    return applyJitter(bestOffense, cfg);
  }

  // 5. 保底策略：擊打最近可見目標球或單庫解球
  for (const target of targets) {
    if (isPathClear(match.balls, cue.x, cue.z, target.x, target.z, R, new Set([0, target.id]))) {
      const ang = Math.atan2(target.z - cue.z, target.x - cue.x);
      return applyJitter({ angle: ang, power: 0.42, spinX: 0, spinY: 0, elevation: 0, calledPocketId: null }, cfg);
    }
  }

  const target = targets[0];
  const kickAng = Math.atan2((-2 * geom.halfW - target.z) - cue.z, target.x - cue.x);
  return applyJitter({ angle: kickAng, power: 0.56, spinX: 0, spinY: 0, elevation: 0, calledPocketId: null }, cfg);
}

function applyJitter(shot, cfg) {
  return {
    angle: shot.angle + gaussianRandom() * cfg.angleJitter,
    power: Math.max(0.14, Math.min(0.98, shot.power + (Math.random() - 0.5) * cfg.powerJitter)),
    spinX: shot.spinX || 0,
    spinY: shot.spinY || 0,
    elevation: shot.elevation || 0,
    calledPocketId: shot.calledPocketId || null
  };
}

/**
 * 美式九號球對手推球（Push-Out）後的 AI 戰術抉擇：'play'（自己接打）或 'pass'（讓推進方自己打！）
 */
export function chooseAINineBallPushDecision(match, aiPlayerId, level = 'pro') {
  const cfg = AI_LEVELS[level] || AI_LEVELS.pro;
  if (cfg.id === 'amateur') return Math.random() < 0.7 ? 'play' : 'pass';
  const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return 'play';
  const geom = getTableGeometry(match.modeId);
  const R = geom.table.ballRadius;
  const targets = getLegalTargets(match, aiPlayerId);
  const low = targets[0];
  if (!low) return 'play';

  // 若連最小目標球都被障礙球封死，果斷讓對手自己處理剛才的爛推球！
  const visible = isPathClear(match.balls, cue.x, cue.z, low.x, low.z, R, new Set([0, low.id]));
  if (!visible) return 'pass';

  // 檢查是否至少有一條高勝率直接進袋路線（用物理模擬 rolloutShot 驗證！）
  for (const p of geom.pockets) {
    const inset = p.type === 'corner' ? 0.012 : 0.010;
    const ax = p.x - Math.sign(p.x || 0) * inset;
    const az = p.z - Math.sign(p.z || 0) * inset;
    const toPx = ax - low.x;
    const toPz = az - low.z;
    const distTP = Math.hypot(toPx, toPz);
    if (distTP < 1e-4) continue;
    const ux = toPx / distTP;
    const uz = toPz / distTP;
    const gx = low.x - ux * (2 * R);
    const gz = low.z - uz * (2 * R);
    const cgX = gx - cue.x;
    const cgZ = gz - cue.z;
    const distCG = Math.hypot(cgX, cgZ);
    if (distCG < 1e-4) continue;
    const cutCos = (cgX * ux + cgZ * uz) / distCG;
    if (cutCos < 0.35) continue;
    if (!isPathClear(match.balls, cue.x, cue.z, gx, gz, R, new Set([0, low.id]))) continue;
    if (!isPathClear(match.balls, low.x, low.z, ax, az, R, new Set([0, low.id]))) continue;
    const ang = Math.atan2(cgZ, cgX);
    const pwr = Math.max(0.28, Math.min(0.75, 0.24 + (distCG + distTP) * 0.16));
    const res = rolloutShot(match, aiPlayerId, low.id, p.id, ang, pwr, 0, 0, 0);
    if (res && res.legalShot && res.pottedTarget) return 'play';
  }
  return 'pass';
}
