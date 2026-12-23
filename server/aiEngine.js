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
    angleJitter: 0.050,     // ±2.8° 業餘手感誤差
    powerJitter: 0.14,
    useSpin: false,
    useRollout: false,
    useSafety: false,
    useThrowComp: false,
    rolloutCandidates: 0,
    positionWeight: 0.0
  },
  pro: {
    id: 'pro',
    name: 'AI · 職業選手',
    shortName: '職業',
    angleJitter: 0.016,     // ±0.9° 穩定中近台準度
    powerJitter: 0.065,
    useSpin: true,
    useRollout: false,
    useSafety: false,
    useThrowComp: false,
    rolloutCandidates: 0,
    positionWeight: 0.25
  },
  master: {
    id: 'master',
    name: 'AI · 大師',
    shortName: '大師',
    angleJitter: 0.0052,    // ±0.30° 高準度＋物理驗證＋基礎防守
    powerJitter: 0.028,
    useSpin: true,
    useRollout: true,
    useSafety: true,
    useThrowComp: true,
    rolloutCandidates: 6,
    positionWeight: 0.7
  },
  apex: {
    id: 'apex',
    name: 'AI · 世界之巔',
    shortName: '世界之巔',
    angleJitter: 0.00035,   // ±0.02° 雷射級職業球王準度＋碰撞偏轉補償＋頂級做球藏母球防守＋跳球／扎桿解球！
    powerJitter: 0.005,
    useSpin: true,
    useRollout: true,
    useSafety: true,
    useThrowComp: true,
    rolloutCandidates: 14,
    positionWeight: 1.2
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
        // 針對薄球進行細粒度 CIT 碰撞偏轉多段微角修正，實現世界之巔雷射級準度！
        const angleOffsets = cfg.useThrowComp && cand.cutCos < 0.96
          ? (cfg.id === 'apex'
              ? [0, 0.0018, -0.0018, 0.0036, -0.0036, 0.006, -0.006, 0.0095, -0.0095]
              : [0, 0.0022, -0.0022, 0.005, -0.005])
          : [0];

        for (const aOff of angleOffsets) {
          const testAng = cand.angle + aOff;
          // 先用中桿快速驗證這條角度能不能穩穩下袋
          const probe = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, testAng, cand.power, 0, 0, 0);
          if (!probe || !probe.legalShot || !probe.pottedTarget) continue;

          // 世界之巔專屬【袋心雙向校準（Dead-Center Bisection）】：
          // 針對每一次選用的實際桿法 (spinX, spinY) 掃描完整左右袋角容錯區間 [lowAng, highAng]，
          // 完美補償拉桿／推桿 CIT 偏轉與左右塞弧線（Swerve），永遠鎖定正袋心出桿！
          const centerForSpin = (seedAng, sx, sy, seedRes) => {
            if (cfg.id !== 'apex') return { angle: seedAng, res: seedRes, width: 0.002 };
            let lowAng = seedAng;
            let highAng = seedAng;
            for (const step of [0.0007, 0.0014, 0.0024, 0.0038, 0.0056, 0.0082]) {
              const rL = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, seedAng - step, cand.power, sx, sy, 0);
              if (rL && rL.legalShot && rL.pottedTarget) lowAng = seedAng - step;
              else break;
            }
            for (const step of [0.0007, 0.0014, 0.0024, 0.0038, 0.0056, 0.0082]) {
              const rH = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, seedAng + step, cand.power, sx, sy, 0);
              if (rH && rH.legalShot && rH.pottedTarget) highAng = seedAng + step;
              else break;
            }
            const midAng = (lowAng + highAng) * 0.5;
            if (Math.abs(midAng - seedAng) > 1e-5) {
              const midRes = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, midAng, cand.power, sx, sy, 0);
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
              const rawRes = rolloutShot(match, aiPlayerId, cand.targetId, cand.pocketId, baseCentered.angle, cand.power, sp.sx, sp.sy, 0);
              if (!rawRes || !rawRes.legalShot || !rawRes.pottedTarget) continue;
              chosen = centerForSpin(baseCentered.angle, sp.sx, sp.sy, rawRes);
            }
            if (!chosen?.res || !chosen.res.legalShot || !chosen.res.pottedTarget) continue;
            // 世界之巔拒絕極端擦袋角僥倖球（容錯寬度至少需能承受微幅手感誤差）
            const marginBonus = Math.min(52, chosen.width * 5500);
            const total = 260 + cand.geoScore + marginBonus + chosen.res.posScore * cfg.positionWeight + (chosen.res.pottedCount > 1 ? 18 : 0);
            if (total > bestOffenseScore) {
              bestOffenseScore = total;
              bestOffense = {
                angle: chosen.angle,
                power: cand.power,
                spinX: sp.sx,
                spinY: sp.sy,
                elevation: 0,
                calledPocketId: cand.pocketId,
                verifiedPot: true
              };
            }
          }
          break; // 這個候選球已找到正袋心必進角，進下一個候選球比較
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

  // 若世界之巔／大師找到了高把握必進球（評分高），直接執行精準進攻！
  if (bestOffense && (!cfg.useSafety || bestOffense.verifiedPot)) {
    return applyJitter(bestOffense, cfg);
  }

  // 4. 職業級防守／做球（Safety & Snooker Engine）：當沒好進攻球時，主動做斯諾克把母球藏到對手死角！
  if (cfg.useSafety) {
    let bestSafety = null;
    let bestSafetyScore = -Infinity;

    const visibleTargets = targets.filter(t => isPathClear(match.balls, cue.x, cue.z, t.x, t.z, R, new Set([0, t.id])));

    // (A) 貼邊輕碰／斯諾克藏母球候選（針對可見目標球嘗試左右薄切、厚球定桿與拉回頂庫）
    for (const target of visibleTargets.slice(0, 4)) {
      const baseAng = Math.atan2(target.z - cue.z, target.x - cue.x);
      const dist = Math.hypot(target.x - cue.x, target.z - cue.z);
      const halfSpan = Math.asin(Math.min(0.95, (1.82 * R) / Math.max(2 * R, dist)));

      const safetyVariations = [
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

    // (B) 若完全被障礙球做成斯諾克（visibleTargets 為空）：嘗試一庫解球、3D 跳球越障與大弧線扎桿解球！
    if (visibleTargets.length === 0) {
      const target = targets[0];
      const escapeAttempts = [];

      // 1) 四面庫邊一庫鏡像解球
      const mirrors = [
        { mx: target.x, mz: -2 * geom.halfW - target.z },
        { mx: target.x, mz:  2 * geom.halfW - target.z },
        { mx: -2 * geom.halfL - target.x, mz: target.z },
        { mx:  2 * geom.halfL - target.x, mz: target.z }
      ];
      for (const w of mirrors) {
        const ang = Math.atan2(w.mz - cue.z, w.mx - cue.x);
        escapeAttempts.push({ angle: ang, power: 0.52, spinX: 0, spinY: 0, elevation: 0 });
        escapeAttempts.push({ angle: ang + 0.03, power: 0.56, spinX: 0, spinY: 0, elevation: 0 });
        escapeAttempts.push({ angle: ang - 0.03, power: 0.56, spinX: 0, spinY: 0, elevation: 0 });
      }

      // 2) 世界之巔專屬：3D 跳球（Jump Shot）直飛越過障礙球（微定桿落地穩停，避免跳球洗袋）！
      const directAng = Math.atan2(target.z - cue.z, target.x - cue.x);
      if (cfg.id === 'apex' && !match.modeId.startsWith('snooker')) {
        escapeAttempts.push({ angle: directAng, power: 0.66, spinX: 0, spinY: -0.05, elevation: 0.68 });
        escapeAttempts.push({ angle: directAng, power: 0.76, spinX: 0, spinY: -0.08, elevation: 0.78 });
      }

      // 3) 大弧線扎桿（Massé Curve）繞過障礙球！
      if (cfg.id === 'apex') {
        escapeAttempts.push({ angle: directAng - 0.24, power: 0.60, spinX:  0.92, spinY: -0.2, elevation: 0.62 });
        escapeAttempts.push({ angle: directAng + 0.24, power: 0.60, spinX: -0.92, spinY: -0.2, elevation: 0.62 });
      }

      for (const att of escapeAttempts) {
        const res = rolloutShot(match, aiPlayerId, target.id, null, att.angle, att.power, att.spinX, att.spinY, att.elevation);
        if (!res || !res.legalShot) continue;
        // 世界之巔額外確認微幅誤差下也不會意外洗袋（避免貼袋口邊緣自殺式解球！）
        if (cfg.id === 'apex') {
          const rL = rolloutShot(match, aiPlayerId, target.id, null, att.angle - 0.003, att.power, att.spinX, att.spinY, att.elevation);
          const rR = rolloutShot(match, aiPlayerId, target.id, null, att.angle + 0.003, att.power, att.spinX, att.spinY, att.elevation);
          if (rL?.scratched || rR?.scratched) continue;
        }
        const sc = 80 + scoreOpponentDifficulty(res.simBalls, match, aiPlayerId) + (res.pottedTarget ? 180 : 0) + (res.jumpedOver ? 30 : 0);
        if (sc > bestSafetyScore) {
          bestSafetyScore = sc;
          bestSafety = { ...att, calledPocketId: null };
        }
      }
    }

    if (bestSafety) {
      return applyJitter(bestSafety, cfg);
    }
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
