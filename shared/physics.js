/**
 * 極致擬真 480Hz 確定性 3D 撞球剛體物理引擎（伺服器與前端共用）
 * 支援：連續碰撞回溯（CCD）、統一接觸面庫侖摩擦（CIT 碰撞偏移＋SIT 齒輪效應）、
 *      高低桿對吃庫反彈角影響、低偏移讓點與弧線回復（Squirt＋Swerve）、
 *      3D 跳球（Jump）與固定軸拋物線大弧線扎桿（Massé）、袋口石板斜坡跌落與袋角震出。
 */
import { PHYSICS_PARAMS, getTableGeometry } from './constants.js';

/**
 * 建立一顆球的初始物理物件
 */
export function createBall({ id, kind, number = null, color, stripe = false, value = 0, label = '', x = 0, z = 0 }) {
  return {
    id,
    kind,       // 'cue' | 'pool' | 'red' | 'yellow' | 'green' | 'brown' | 'blue' | 'pink' | 'black'
    number,     // 1..15 or null
    color,
    stripe,
    value,      // snooker point value
    label,
    x,
    y: 0,       // 離桌面高度 (m)，跳球時 > 0
    z,
    vx: 0,
    vy: 0,      // 垂直速度 (m/s)，支援真實 3D 跳球拋物線！
    vz: 0,
    ux: 0,      // 表面接觸點滾動等效速度（控制高桿／低桿與斜角吃庫反應）
    uz: 0,
    wz: 0,      // 垂直軸自旋（左右塞 English，正＝右塞逆時針、負＝左塞順時針）
    masseAx: 0, // 固定世界座標軸扎桿大弧線加速度分量 X（真實 Massé 拋物線甚至可回勾！）
    masseAz: 0, // 固定世界座標軸扎桿大弧線加速度分量 Z
    pocketed: false,
    pocketId: null
  };
}

/**
 * 對母球施加擊球衝量（支援高桿、低桿、左右塞讓點與弧線、高仰角跳球 Jump 與拋物線大弧線扎桿 Massé！）
 * @param {object} cueBall
 * @param {number} angle 擊球方向弧度（0 = +X，PI/2 = +Z）
 * @param {number} power 0..1 力道
 * @param {number} spinX -1..1 左右塞（負＝左塞，正＝右塞）
 * @param {number} spinY -1..1 高低桿（正＝高桿推桿，負＝低桿拉桿）
 * @param {number} elevation 0..1 額外抬高球桿仰角（0 = 正常平桿，0.35~1.0 = 跳球／大弧線扎桿！）
 */
export function applyCueShot(cueBall, angle, power, spinX = 0, spinY = 0, elevation = 0) {
  const clampedPower = Math.max(0.02, Math.min(1, power));
  const clampedSpinX = Math.max(-1, Math.min(1, spinX));
  const clampedSpinY = Math.max(-1, Math.min(1, spinY));
  const clampedElev = Math.max(0, Math.min(1, elevation));
  const elevRad = clampedElev * 1.12; // 最高約 64° 專業跳球／扎桿仰角

  // 非線性力道曲線讓輕推細膩好控，全力開球也爆發力十足
  const curvedPower = Math.pow(clampedPower, 1.35);
  const rawSpeed = PHYSICS_PARAMS.MIN_SHOT_SPEED +
    (PHYSICS_PARAMS.MAX_SHOT_SPEED - PHYSICS_PARAMS.MIN_SHOT_SPEED) * curvedPower;

  // 高仰角扎桿時水平速度隨 cos(elev) 遞減，多餘動能轉為跳起或劇烈斜軸旋轉
  const horizFactor = Math.max(0.30, Math.cos(elevRad * 0.85));
  const speed = rawSpeed * horizFactor;

  // 低偏移前節真實微讓點（Squirt / Cue Ball Deflection）：加右塞微往左偏，隨後由球呢弧線（Swerve）拉回
  const squirtOffset = -clampedSpinX * (PHYSICS_PARAMS.SQUIRT_FACTOR || 0) * (1 - clampedElev * 0.45);
  const launchAngle = angle + squirtOffset;
  const dx = Math.cos(launchAngle);
  const dz = Math.sin(launchAngle);

  cueBall.vx = dx * speed;
  cueBall.vz = dz * speed;
  cueBall.y = 0;
  cueBall.vy = 0;

  // 真實跳球（Jump Shot）：高仰角 (> 22°) ＋ 中偏上擊點 ＋ 足夠力道 → 擠壓石板反彈騰空越球！
  const isJumpAttempt = clampedElev >= 0.34 && clampedSpinY >= -0.25 && Math.abs(clampedSpinX) < 0.45 && clampedPower >= 0.35;
  if (isJumpAttempt) {
    const jumpStrength = Math.sin(elevRad) * rawSpeed * 0.50 * (1 - Math.abs(clampedSpinX) * 0.55);
    cueBall.vy = Math.min(2.75, Math.max(0.68, jumpStrength));
  }

  // spinY = 0 時為自然微滑動定桿；+1 為強高桿跟進，-1 為職業級低桿拉桿
  const rollFactor = 0.2 + clampedSpinY * 1.42;
  cueBall.ux = dx * speed * rollFactor;
  cueBall.uz = dz * speed * rollFactor;

  // 左右塞與真實固定軸拋物線扎桿（Massé）：沿垂直初始桿線的固定軸持續作用，可繞障甚至回勾！
  cueBall.wz = clampedSpinX * rawSpeed * (1.92 + clampedElev * 1.75);
  if (clampedElev > 0.16 && Math.abs(clampedSpinX) > 0.10) {
    const mMag = Math.sin(elevRad) * clampedSpinX * rawSpeed * 1.42;
    const origDx = Math.cos(angle);
    const origDz = Math.sin(angle);
    // 垂直於原始桿線的右側方向 (-origDz, origDx)
    cueBall.masseAx = -origDz * mMag;
    cueBall.masseAz = origDx * mMag;
  } else {
    cueBall.masseAx = 0;
    cueBall.masseAz = 0;
  }
}

/**
 * 檢查場上是否仍有球在移動、旋轉或騰空
 */
export function areBallsMoving(balls) {
  const eps = PHYSICS_PARAMS.STOP_SPEED;
  const epsSq = eps * eps;
  for (const b of balls) {
    if (b.pocketed) continue;
    if (b.y > 0.001 || Math.abs(b.vy || 0) > 0.02) return true;
    if (b.vx * b.vx + b.vz * b.vz > epsSq) return true;
    if (b.ux * b.ux + b.uz * b.uz > epsSq * 2) return true;
    if (Math.hypot(b.masseAx || 0, b.masseAz || 0) > 0.06) return true;
  }
  return false;
}

/**
 * 單次 480Hz 物理步進（回傳這一小步產生的事件，用於音效與規則判定）
 */
export function stepPhysics(balls, modeId, dt = PHYSICS_PARAMS.FIXED_DT) {
  const geom = getTableGeometry(modeId);
  const R = geom.table.ballRadius;
  const twoR = 2 * R;
  const twoRSq = twoR * twoR;
  const {
    GRAVITY,
    MU_SLIDE,
    MU_ROLL,
    MU_SPIN_DECAY,
    MU_BALL_BALL,
    MU_CUSHION,
    RESTITUTION_BALL,
    RESTITUTION_RAIL,
    RESTITUTION_BED,
    ENGLISH_RAIL_FACTOR,
    SWERVE_FACTOR,
    MASSE_FACTOR,
    STOP_SPEED
  } = PHYSICS_PARAMS;

  // 司諾克與中式球呢速度微調（司諾克 Strachan 精紡絨呢滾距更長）
  const clothRollMul = modeId.startsWith('snooker') ? 0.85 : (modeId === 'nineball' ? 0.93 : 1.0);

  const events = {
    firstCueContactId: null,
    ballCollisions: [],   // { a, b, intensity }
    railHits: [],         // { ballId, railId, intensity }
    pocketed: [],         // { ballId, pocketId, speed }
    jumpedOver: false
  };

  // 1. 推進 3D 位置、3D 跳球重力彈跳、固定軸拋物線 Massé 與滑動→純滾動過渡
  for (const b of balls) {
    if (b.pocketed) continue;

    b.x += b.vx * dt;
    b.z += b.vz * dt;

    // 3D 垂直跳球物理（騰空時僅受重力，無球呢摩擦，落地反彈石板產生逼真跳動感）
    const airborne = (b.y || 0) > 0.0005 || (b.vy || 0) > 0.0005;
    if (airborne) {
      b.y = (b.y || 0) + (b.vy || 0) * dt;
      b.vy = (b.vy || 0) - GRAVITY * dt;
      if (b.y <= 0) {
        b.y = 0;
        if (Math.abs(b.vy) > 0.26) {
          b.vy = -b.vy * RESTITUTION_BED;
          events.railHits.push({ ballId: b.id, railId: 'bed', intensity: Math.abs(b.vy) * 0.72 });
        } else {
          b.vy = 0;
        }
      }
      continue;
    }

    // 固定世界軸大弧線扎桿（True Parabolic Massé）：依真實傾軸自旋持續拉出平滑拋物線弧度！
    const mMag = Math.hypot(b.masseAx || 0, b.masseAz || 0);
    if (mMag > 0.04) {
      const accelScale = MASSE_FACTOR * dt;
      b.vx += b.masseAx * accelScale;
      b.vz += b.masseAz * accelScale;
      b.ux += b.masseAx * accelScale * 0.35;
      b.uz += b.masseAz * accelScale * 0.35;
      const decay = 2.05 * dt;
      if (mMag <= decay) {
        b.masseAx = 0;
        b.masseAz = 0;
      } else {
        const keep = (mMag - decay) / mMag;
        b.masseAx *= keep;
        b.masseAz *= keep;
      }
    } else {
      b.masseAx = 0;
      b.masseAz = 0;
    }

    // 計算滑動速度差 v_slip = v - u
    const slipX = b.vx - b.ux;
    const slipZ = b.vz - b.uz;
    const slipSpeed = Math.hypot(slipX, slipZ);

    if (slipSpeed > 0.014) {
      // 處於滑動狀態：摩擦同時拉近 v 與 u（高桿跟進、定桿停球、低桿拉回）
      const dv = MU_SLIDE * GRAVITY * dt;
      const du = 2.5 * dv; // 實心球轉動慣量因子 5/2
      const invSlip = 1 / slipSpeed;
      const nx = slipX * invSlip;
      const nz = slipZ * invSlip;

      if (dv + du >= slipSpeed) {
        const rollX = (2.5 * b.vx + b.ux) / 3.5;
        const rollZ = (2.5 * b.vz + b.uz) / 3.5;
        b.vx = b.ux = rollX;
        b.vz = b.uz = rollZ;
      } else {
        b.vx -= nx * dv;
        b.vz -= nz * dv;
        b.ux += nx * du;
        b.uz += nz * du;
      }

      // 滑動期帶有左右塞時產生真實微弧線偏移（Swerve）
      if (Math.abs(b.wz) > 0.25) {
        const spd = Math.hypot(b.vx, b.vz);
        if (spd > 0.25) {
          const sx = -b.vz / spd;
          const sz = b.vx / spd;
          const swerveAccel = b.wz * SWERVE_FACTOR * Math.min(1, slipSpeed * 0.4) * dt;
          b.vx += sx * swerveAccel;
          b.vz += sz * swerveAccel;
        }
      }
    } else {
      // 純滾動狀態：施加精紡球呢滾動摩擦
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > STOP_SPEED) {
        const decel = MU_ROLL * clothRollMul * GRAVITY * dt;
        const newSpeed = Math.max(0, speed - decel);
        const ratio = newSpeed / speed;
        b.vx *= ratio;
        b.vz *= ratio;
        b.ux = b.vx;
        b.uz = b.vz;
      } else {
        b.vx = 0;
        b.vz = 0;
        b.ux = 0;
        b.uz = 0;
      }
    }

    // 袋口石板斜坡引力：進入袋口沿的球會自然順著圓弧石板坡道加速滾入袋心（真實進袋滾落感）
    for (const p of geom.pockets) {
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const distSq = dx * dx + dz * dz;
      const lipOuter = p.r * 1.18 + R * 0.28;
      if (distSq < lipOuter * lipOuter && distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const ratio = 1 - Math.max(0, (dist - p.r * 0.72) / (lipOuter - p.r * 0.72));
        const pullAccel = (0.75 + ratio * 3.2) * dt;
        b.vx += (dx / dist) * pullAccel;
        b.vz += (dz / dist) * pullAccel;
        break;
      }
    }

    // 左右塞衰減
    if (Math.abs(b.wz) > 0.01) {
      const decay = MU_SPIN_DECAY * dt;
      if (Math.abs(b.wz) <= decay) b.wz = 0;
      else b.wz -= Math.sign(b.wz) * decay;
    } else {
      b.wz = 0;
    }
  }

  // 2. 進袋偵測（等球心真正越過石板袋沿滾入洞內再觸發進袋，避免在洞口外提前消失！）
  for (const b of balls) {
    if (b.pocketed) continue;
    for (const p of geom.pockets) {
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const captureR = p.r * 0.88;
      if (dx * dx + dz * dz < captureR * captureR) {
        const speed = Math.hypot(b.vx, b.vz);
        b.pocketed = true;
        b.pocketId = p.id;
        b.vx = 0;
        b.vz = 0;
        b.ux = 0;
        b.uz = 0;
        b.wz = 0;
        b.masseAx = 0;
        b.masseAz = 0;
        b.x = p.x;
        b.z = p.z;
        events.pocketed.push({ ballId: b.id, pocketId: p.id, speed });
        break;
      }
    }
  }

  // 3. 球與庫邊（含美式 141°/102° 斜切袋喉與中式／司諾克圓弧袋角端點）碰撞
  const allRails = geom.jaws && geom.jaws.length > 0 ? [...geom.rails, ...geom.jaws] : geom.rails;
  for (const b of balls) {
    if (b.pocketed) continue;
    for (const rail of allRails) {
      const abx = rail.x2 - rail.x1;
      const abz = rail.z2 - rail.z1;
      const abLenSq = abx * abx + abz * abz;
      let t = ((b.x - rail.x1) * abx + (b.z - rail.z1) * abz) / abLenSq;
      t = Math.max(0, Math.min(1, t));

      const cx = rail.x1 + abx * t;
      const cz = rail.z1 + abz * t;
      let nx = b.x - cx;
      let nz = b.z - cz;
      const distSq = nx * nx + nz * nz;

      if (distSq < R * R && distSq > 1e-12) {
        const dist = Math.sqrt(distSq);
        nx /= dist;
        nz /= dist;

        // 推回避免穿模
        const overlap = R - dist;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          // 切線方向（面向庫邊的右側）
          const tx = -nz;
          const tz = nx;
          const vt = b.vx * tx + b.vz * tz;
          const isMainRail = !rail.isJaw && t > 0.01 && t < 0.99;

          // 真實 Mathavan / Han K-55 庫邊動力學：
          // 1. 高速撞擊橡膠壓縮吸能略高；袋角／袋喉墊片略軟（高速偏打真實雙側晃袋 Jaw Rattle！）
          const impactSpeed = Math.abs(vn);
          // 2. 高桿吃庫回彈更有勁且略縮角，低桿咬呢吃庫回彈略緩且開角！
          const spinIntoRail = (b.ux - b.vx) * nx + (b.uz - b.vz) * nz; // 負值=高桿朝庫推進，正值=低桿反旋
          const topBackRestDelta = Math.max(-0.06, Math.min(0.05, -spinIntoRail * 0.028));
          const dynamicRest = isMainRail
            ? Math.max(0.68, Math.min(0.88, RESTITUTION_RAIL + topBackRestDelta - Math.min(4.5, impactSpeed) * 0.017))
            : Math.max(0.56, RESTITUTION_RAIL - (rail.isJaw ? 0.11 : (modeId === 'nineball' ? 0.06 : 0.095)) - Math.min(3.5, impactSpeed) * 0.016);
          const newVn = -vn * dynamicRest;

          // 3. 左右塞＋庫邊橡膠切向庫侖摩擦（順塞加速拉開角度、逆塞煞車縮角、斜角吃庫自然產生順塞！）
          const normalImpulse = newVn - vn;
          const vtSurface = vt + b.wz * ENGLISH_RAIL_FACTOR * 1.45;
          const maxRailFric = (MU_CUSHION || 0.14) * normalImpulse;
          const railFricImpulse = Math.max(
            -maxRailFric,
            Math.min(maxRailFric, -vtSurface * (isMainRail ? 0.42 : 0.24))
          );
          const englishKick = isMainRail ? b.wz * ENGLISH_RAIL_FACTOR * 0.72 : b.wz * ENGLISH_RAIL_FACTOR * 0.22;
          const newVt = vt * (isMainRail ? 0.97 : 0.89) + railFricImpulse - englishKick;

          b.vx = nx * newVn + tx * newVt;
          b.vz = nz * newVn + tz * newVt;

          // 吃庫保留切向滾動趨勢、削減部分法向拉桿，並依切向摩擦轉化為新左右塞
          const oldUt = b.ux * tx + b.uz * tz;
          const newUn = newVn * 0.74;
          const newUt = oldUt * 0.62 + newVt * 0.34;
          b.ux = nx * newUn + tx * newUt;
          b.uz = nz * newUn + tz * newUt;
          b.wz = b.wz * 0.44 + (isMainRail ? (vt - newVt) * 0.42 : 0);
          // 撞庫會消耗大部分殘餘扎桿傾軸旋轉
          b.masseAx *= 0.25;
          b.masseAz *= 0.25;

          if (impactSpeed > 0.04) {
            events.railHits.push({ ballId: b.id, railId: rail.id, intensity: impactSpeed });
          }
        }
      }
    }

    // 額外邊界防護（防止極端高速穿出袋口後方）
    const maxX = geom.halfL + 0.065;
    const maxZ = geom.halfW + 0.065;
    if (Math.abs(b.x) > maxX || Math.abs(b.z) > maxZ) {
      // 離最近袋口判定進袋
      let nearest = geom.pockets[0];
      let bestD = Infinity;
      for (const p of geom.pockets) {
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < bestD) { bestD = d; nearest = p; }
      }
      if (bestD < 0.16) {
        b.pocketed = true;
        b.pocketId = nearest.id;
        b.vx = b.vz = b.ux = b.uz = b.wz = 0;
        b.x = nearest.x;
        b.z = nearest.z;
        events.pocketed.push({ ballId: b.id, pocketId: nearest.id, speed: 1 });
      } else {
        b.x = Math.max(-geom.halfL + R, Math.min(geom.halfL - R, b.x));
        b.z = Math.max(-geom.halfW + R, Math.min(geom.halfW - R, b.z));
      }
    }
  }

  // 4. 球與球彈性碰撞（4 輪連續鬆弛求解，大幅提升 10/15 顆緊密開球堆的炸裂動量傳遞，無碰撞時提前結束零開銷！）
  const n = balls.length;
  for (let pass = 0; pass < 4; pass++) {
    let hadContactInPass = false;
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = (b.y || 0) - (a.y || 0);
        const dz = b.z - a.z;
        const distSq2D = dx * dx + dz * dz;
        const distSq = distSq2D + dy * dy;

        // 若騰空球從障礙球正上方越過（3D 球心距離 >= 2R），則成功跳越不發生碰撞！
        if (distSq2D < twoRSq && distSq >= twoRSq && (a.id === 0 || b.id === 0)) {
          events.jumpedOver = true;
        }

        if (distSq < twoRSq && distSq > 1e-12) {
          hadContactInPass = true;
          const rvxPre = b.vx - a.vx;
          const rvzPre = b.vz - a.vz;
          const relSpeedSq = rvxPre * rvxPre + rvzPre * rvzPre;
          const dotPre = dx * rvxPre + dz * rvzPre;

          // 精準連續碰撞回溯（CCD）：在高速切球時回推至兩球相切瞬間 (|r - rv*tau| = 2R)，
          // 徹底消除離散步進穿模造成的高速切球隨機偏角，讓所有力道的進球角度 100% 貼近真實物理！
          let ccdTau = 0;
          let nx, nz;
          if (Math.abs(dy) < 0.002 && relSpeedSq > 1e-8 && dotPre < 0) {
            const D = -dotPre; // > 0
            const C = distSq2D - twoRSq; // < 0
            const disc = D * D - relSpeedSq * C;
            if (disc >= 0) {
              const rawTau = (-D + Math.sqrt(disc)) / relSpeedSq;
              if (rawTau > 0 && rawTau <= dt * 1.05) {
                ccdTau = Math.min(dt, rawTau);
                // 回推兩球到精確相切點
                a.x -= a.vx * ccdTau;
                a.z -= a.vz * ccdTau;
                b.x -= b.vx * ccdTau;
                b.z -= b.vz * ccdTau;
                const hx = b.x - a.x;
                const hz = b.z - a.z;
                const hDist = Math.hypot(hx, hz) || twoR;
                nx = hx / hDist;
                nz = hz / hDist;
              }
            }
          }

          if (nx === undefined) {
            const dist = Math.sqrt(distSq);
            const dist2D = Math.sqrt(distSq2D);
            nx = dist2D > 1e-6 ? dx / dist2D : 1;
            nz = dist2D > 1e-6 ? dz / dist2D : 0;

            // 位置分離（靜態緊貼或跳球剛好落於球頂時輕微分離）
            const overlap = (twoR - dist) * 0.502;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;
            if (Math.abs(dy) > R * 0.6) {
              if (a.y > b.y) a.vy = Math.max(a.vy || 0, 0.35);
              else b.vy = Math.max(b.vy || 0, 0.35);
            }
          }

          // 相對法向速度（含 3D 跳球擦撞球頂的垂直分量！）
          const rvx = b.vx - a.vx;
          const rvy = (b.vy || 0) - (a.vy || 0);
          const rvz = b.vz - a.vz;
          const has3D = Math.abs(dy) > 0.002;
          let ny = 0;
          if (has3D) {
            const dist3 = Math.sqrt(distSq) || twoR;
            nx = dx / dist3;
            ny = dy / dist3;
            nz = dz / dist3;
          }
          const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

          if (velAlongNormal < 0) {
            const impulse = -(1 + RESTITUTION_BALL) * velAlongNormal * 0.5;
            a.vx -= impulse * nx;
            a.vz -= impulse * nz;
            b.vx += impulse * nx;
            b.vz += impulse * nz;
            if (has3D) {
              a.vy = (a.vy || 0) - impulse * ny;
              b.vy = (b.vy || 0) + impulse * ny;
              if (a.y <= 0.0005 && a.vy < 0) a.vy = 0;
              if (b.y <= 0.0005 && b.vy < 0) b.vy = 0;
            }

            // 統一接觸面庫侖摩擦（完美融合 CIT 碰撞偏移 ＋ SIT 左右塞齒輪抵消效應！）：
            // 外塞（Gearing Outside English）可精準抵消薄球切向相對滑動，做到零偏移；內塞則放大偏移！
            const hNorm = Math.hypot(nx, nz) || 1;
            const tx = -nz / hNorm;
            const tz = nx / hNorm;
            const relVt = (b.vx - a.vx) * tx + (b.vz - a.vz) * tz;
            const spinSurfaceVt = (a.wz + b.wz) * R * 1.48;
            const relSurfaceVt = relVt - spinSurfaceVt;

            const maxFrictionImpulse = MU_BALL_BALL * Math.abs(impulse);
            const throwImpulse = Math.max(
              -maxFrictionImpulse,
              Math.min(maxFrictionImpulse, -relSurfaceVt * 0.16)
            );
            a.vx -= throwImpulse * tx;
            a.vz -= throwImpulse * tz;
            b.vx += throwImpulse * tx;
            b.vz += throwImpulse * tz;

            // 齒輪自旋傳遞（Spin Transfer）：摩擦衝量同時在兩球之間傳遞反向垂直自旋
            const deltaWz = (throwImpulse / Math.max(0.015, R)) * 0.32;
            a.wz += deltaWz;
            b.wz += deltaWz;
            a.wz *= 0.92;
            b.wz *= 0.92;

            // 微量高低桿表面滾動傳遞（真實酚醛樹脂撞擊會帶出 ~5% 反向垂直自旋）
            const relSlipN = ((a.ux - a.vx) - (b.ux - b.vx)) * nx + ((a.uz - a.vz) - (b.uz - b.vz)) * nz;
            if (Math.abs(relSlipN) > 0.05) {
              const vTransfer = relSlipN * 0.045;
              b.ux -= nx * vTransfer;
              b.uz -= nz * vTransfer;
            }

            // 碰撞後保留部分殘餘扎桿傾軸旋轉（但主撞擊會顯著衰減）
            a.masseAx *= 0.35; a.masseAz *= 0.35;
            b.masseAx *= 0.35; b.masseAz *= 0.35;

            // 以碰撞後的新速度補完該步剩餘時間 ccdTau
            if (ccdTau > 0) {
              a.x += a.vx * ccdTau;
              a.z += a.vz * ccdTau;
              b.x += b.vx * ccdTau;
              b.z += b.vz * ccdTau;
            }

            if (events.firstCueContactId === null) {
              if (a.id === 0) events.firstCueContactId = b.id;
              else if (b.id === 0) events.firstCueContactId = a.id;
            }

            const intensity = Math.abs(velAlongNormal);
            if (intensity > 0.02) {
              events.ballCollisions.push({ a: a.id, b: b.id, intensity });
            }
          }
        }
      }
    }
    if (!hadContactInPass) break;
  }

  return events;
}

/**
 * 推進一個顯示幀（例如 1/60s），自動以 FIXED_DT 細分步進並彙整事件
 */
export function advanceFrame(balls, modeId, frameDt, shotSummary = null) {
  const stepDt = PHYSICS_PARAMS.FIXED_DT;
  const substeps = Math.max(1, Math.round(frameDt / stepDt));
  const actualDt = frameDt / substeps;

  const frameAudioEvents = {
    maxBallHit: 0,
    maxRailHit: 0,
    pocketed: []
  };

  for (let s = 0; s < substeps; s++) {
    const ev = stepPhysics(balls, modeId, actualDt);

    if (shotSummary) {
      if (shotSummary.firstCueContactId === null && ev.firstCueContactId !== null) {
        shotSummary.firstCueContactId = ev.firstCueContactId;
      }
      for (const rh of ev.railHits) {
        if (rh.railId === 'bed') continue; // 跳球落地撞擊石板不計入吃庫數
        if (shotSummary.firstCueContactId !== null) {
          shotSummary.railsAfterContact.add(rh.ballId);
        }
        shotSummary.railsTotal.add(rh.ballId);
        if (shotSummary.objectRailHits && rh.ballId !== 0 && !String(rh.railId).startsWith('jaw_')) {
          shotSummary.objectRailHits.add(rh.ballId);
        }
      }
      for (const p of ev.pocketed) {
        shotSummary.pocketedOrder.push(p.ballId);
        if (shotSummary.pocketedMap) {
          shotSummary.pocketedMap[p.ballId] = p.pocketId;
        }
      }
      if (ev.jumpedOver) {
        shotSummary.jumpedOver = true;
      }
    }

    for (const bc of ev.ballCollisions) {
      if (bc.intensity > frameAudioEvents.maxBallHit) frameAudioEvents.maxBallHit = bc.intensity;
    }
    for (const rh of ev.railHits) {
      if (rh.intensity > frameAudioEvents.maxRailHit) frameAudioEvents.maxRailHit = rh.intensity;
    }
    for (const p of ev.pocketed) {
      frameAudioEvents.pocketed.push(p);
    }

    if (!areBallsMoving(balls)) break;
  }

  return frameAudioEvents;
}

/**
 * 計算職業級瞄準輔助線（Ray-Circle 精準交點 + 3D 幽靈球 + 接觸點 + 目標球進袋偵測延伸線 +
 * 真實高低桿母球弧線走位預覽 + 一庫解球帶塞反彈線）
 */
export function computeAimPreview(balls, modeId, angle, spinY = 0, spinX = 0) {
  const geom = getTableGeometry(modeId);
  const R = geom.table.ballRadius;
  const cue = balls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return null;

  const dx = Math.cos(angle);
  const dz = Math.sin(angle);

  let bestT = Infinity;
  let hitBall = null;
  let hitNormal = null;

  // 1. 檢查與其他球的碰撞（Ray vs 2R 圓）
  const twoR = 2 * R;
  const twoRSq = twoR * twoR;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const ocx = b.x - cue.x;
    const ocz = b.z - cue.z;
    const proj = ocx * dx + ocz * dz;
    if (proj <= 0) continue;
    const perpSq = (ocx * ocx + ocz * ocz) - proj * proj;
    if (perpSq >= twoRSq) continue;
    const thc = Math.sqrt(twoRSq - perpSq);
    const t = proj - thc;
    if (t > 0.0001 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  // 2. 檢查與內縮 R 的球桌邊界交點
  const minX = -geom.halfL + R;
  const maxX =  geom.halfL - R;
  const minZ = -geom.halfW + R;
  const maxZ =  geom.halfW - R;

  const checkWall = (t, nx, nz) => {
    if (t > 0.0001 && t < bestT) {
      bestT = t;
      hitBall = null;
      hitNormal = { x: nx, z: nz };
    }
  };
  if (dx > 1e-6) checkWall((maxX - cue.x) / dx, -1, 0);
  if (dx < -1e-6) checkWall((minX - cue.x) / dx, 1, 0);
  if (dz > 1e-6) checkWall((maxZ - cue.z) / dz, 0, -1);
  if (dz < -1e-6) checkWall((minZ - cue.z) / dz, 0, 1);

  if (!Number.isFinite(bestT)) return null;

  const ghostX = cue.x + dx * bestT;
  const ghostZ = cue.z + dz * bestT;

  let targetDir = null;
  let contactX = null;
  let contactZ = null;
  let targetEndX = null;
  let targetEndZ = null;
  let targetPocketId = null;
  let cueDeflectDir = null;
  let cueCurvePoints = null;
  let railBounceEndX = null;
  let railBounceEndZ = null;

  if (hitBall) {
    const nx = hitBall.x - ghostX;
    const nz = hitBall.z - ghostZ;
    const len = Math.hypot(nx, nz) || 1;
    targetDir = { x: nx / len, z: nz / len };
    contactX = (ghostX + hitBall.x) * 0.5;
    contactZ = (ghostZ + hitBall.z) * 0.5;

    // 計算目標球前進路徑直到第一個袋口、阻擋球或庫邊（上限 1.45m），精準鎖定是否對準進袋！
    let tObjMax = 1.45;
    if (targetDir.x > 1e-6) tObjMax = Math.min(tObjMax, (geom.halfL - hitBall.x) / targetDir.x);
    if (targetDir.x < -1e-6) tObjMax = Math.min(tObjMax, (-geom.halfL - hitBall.x) / targetDir.x);
    if (targetDir.z > 1e-6) tObjMax = Math.min(tObjMax, (geom.halfW - hitBall.z) / targetDir.z);
    if (targetDir.z < -1e-6) tObjMax = Math.min(tObjMax, (-geom.halfW - hitBall.z) / targetDir.z);

    // 檢查目標球前進路線是否先撞到另一顆球
    for (const ob of balls) {
      if (ob.id === 0 || ob.id === hitBall.id || ob.pocketed) continue;
      const ox = ob.x - hitBall.x;
      const oz = ob.z - hitBall.z;
      const proj = ox * targetDir.x + oz * targetDir.z;
      if (proj <= 0 || proj >= tObjMax) continue;
      const perpSq = (ox * ox + oz * oz) - proj * proj;
      if (perpSq < twoRSq) {
        const hitT = proj - Math.sqrt(twoRSq - perpSq);
        if (hitT > 0.001 && hitT < tObjMax) tObjMax = hitT;
      }
    }

    // 檢查目標球延伸線是否直接落入任一袋口捕捉範圍！
    for (const pk of geom.pockets) {
      const px = pk.x - hitBall.x;
      const pz = pk.z - hitBall.z;
      const proj = px * targetDir.x + pz * targetDir.z;
      if (proj <= 0 || proj > tObjMax + pk.r * 1.1) continue;
      const perp = Math.abs(px * targetDir.z - pz * targetDir.x);
      if (perp <= pk.r * 0.72) {
        targetPocketId = pk.id;
        tObjMax = Math.min(tObjMax + pk.r * 0.6, proj);
        break;
      }
    }

    targetEndX = hitBall.x + targetDir.x * Math.max(0.12, tObjMax);
    targetEndZ = hitBall.z + targetDir.z * Math.max(0.12, tObjMax);

    // 母球撞擊後的 90 度切線分離方向 ＋ 依高低桿 (spinY) 即時彎曲的真實跟進／拉桿走位弧線！
    const dot = dx * targetDir.x + dz * targetDir.z;
    const cx = dx - dot * targetDir.x;
    const cz = dz - dot * targetDir.z;
    const clen = Math.hypot(cx, cz);
    if (clen > 0.05) {
      cueDeflectDir = { x: cx / clen, z: cz / clen };
    }

    const clampedSY = Math.max(-1, Math.min(1, spinY || 0));
    const spinPull = clampedSY * dot * 0.28;
    if (clen > 0.04 || Math.abs(spinPull) > 0.025) {
      cueCurvePoints = [];
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const bend = u * u;
        const px = ghostX + cx * 0.26 * u + dx * spinPull * bend;
        const pz = ghostZ + cz * 0.26 * u + dz * spinPull * bend;
        cueCurvePoints.push({
          x: Math.max(-geom.halfL + R, Math.min(geom.halfL - R, px)),
          z: Math.max(-geom.halfW + R, Math.min(geom.halfW - R, pz))
        });
      }
    }
  } else if (hitNormal) {
    // 瞄準庫邊一庫解球：依入射反射角＋左右塞 (spinX) 即時預判吃庫後的真實反彈路線！
    const dot = dx * hitNormal.x + dz * hitNormal.z;
    let rx = dx - 2 * dot * hitNormal.x;
    let rz = dz - 2 * dot * hitNormal.z;
    const clampedSX = Math.max(-1, Math.min(1, spinX || 0));
    if (Math.abs(clampedSX) > 0.03) {
      // 庫邊切線方向加入左右塞偏移角（約 ±14°）
      const tx = -hitNormal.z;
      const tz = hitNormal.x;
      const shift = -clampedSX * 0.25;
      rx += tx * shift;
      rz += tz * shift;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;
    }
    cueDeflectDir = { x: rx, z: rz };

    let tBounce = 0.92;
    if (rx > 1e-6) tBounce = Math.min(tBounce, (maxX - ghostX) / rx);
    if (rx < -1e-6) tBounce = Math.min(tBounce, (minX - ghostX) / rx);
    if (rz > 1e-6) tBounce = Math.min(tBounce, (maxZ - ghostZ) / rz);
    if (rz < -1e-6) tBounce = Math.min(tBounce, (minZ - ghostZ) / rz);
    for (const ob of balls) {
      if (ob.id === 0 || ob.pocketed) continue;
      const ox = ob.x - ghostX;
      const oz = ob.z - ghostZ;
      const proj = ox * rx + oz * rz;
      if (proj <= 0 || proj >= tBounce) continue;
      const perpSq = (ox * ox + oz * oz) - proj * proj;
      if (perpSq < twoRSq) {
        const hitT = proj - Math.sqrt(twoRSq - perpSq);
        if (hitT > 0.001 && hitT < tBounce) tBounce = hitT;
      }
    }
    railBounceEndX = ghostX + rx * Math.max(0.08, tBounce);
    railBounceEndZ = ghostZ + rz * Math.max(0.08, tBounce);
  }

  return {
    startX: cue.x,
    startZ: cue.z,
    ghostX,
    ghostZ,
    hitBallId: hitBall ? hitBall.id : null,
    hitBallX: hitBall ? hitBall.x : null,
    hitBallZ: hitBall ? hitBall.z : null,
    contactX,
    contactZ,
    targetDir,
    targetEndX,
    targetEndZ,
    targetPocketId,
    cueDeflectDir,
    cueCurvePoints,
    railBounceEndX,
    railBounceEndZ
  };
}

/**
 * 檢查某個位置是否可以合法放置母球（無重疊且在限定區域內）
 */
export function isValidCuePlacement(balls, modeId, x, z, restriction = 'anywhere') {
  const geom = getTableGeometry(modeId);
  const t = geom.table;
  const R = t.ballRadius;

  // 基本桌面邊界內（稍微留縫避免直接貼庫邊）
  const margin = R + 0.004;
  if (x < -geom.halfL + margin || x > geom.halfL - margin) return false;
  if (z < -geom.halfW + margin || z > geom.halfW - margin) return false;

  // 避開袋口
  for (const p of geom.pockets) {
    if (Math.hypot(x - p.x, z - p.z) < p.r + R * 0.6) return false;
  }

  // 區域限制
  if (restriction === 'kitchen') {
    if (x > t.headStringX) return false;
  } else if (restriction === 'dzone' && t.baulkD) {
    if (x > t.baulkD.x) return false;
    const dist = Math.hypot(x - t.baulkD.x, z);
    if (dist > t.baulkD.radius + 0.002) return false;
  }

  // 不與其他未進袋球重疊
  const minDist = 2 * R + 0.003;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    if (Math.hypot(x - b.x, z - b.z) < minDist) return false;
  }

  return true;
}

/**
 * 尋找一個無重疊的重置球位（供司諾克彩球回位或九號球回位使用）
 */
export function findAvailableSpot(balls, modeId, targetX, targetZ, searchDirX = 1) {
  const geom = getTableGeometry(modeId);
  const R = geom.table.ballRadius;
  const minDist = 2 * R + 0.0025;

  const isFree = (x, z) => {
    if (x < -geom.halfL + R + 0.005 || x > geom.halfL - R - 0.005) return false;
    if (z < -geom.halfW + R + 0.005 || z > geom.halfW - R - 0.005) return false;
    for (const b of balls) {
      if (b.pocketed) continue;
      if (Math.hypot(x - b.x, z - b.z) < minDist) return false;
    }
    return true;
  };

  if (isFree(targetX, targetZ)) return { x: targetX, z: targetZ };

  // 沿著球桌中線往底庫方向（或反方向）找最近空位
  const step = 0.008;
  for (let d = step; d < geom.table.length; d += step) {
    const x1 = targetX + searchDirX * d;
    if (isFree(x1, targetZ)) return { x: x1, z: targetZ };
    const x2 = targetX - searchDirX * d;
    if (isFree(x2, targetZ)) return { x: x2, z: targetZ };
  }

  // 極端保底：網格掃描
  for (let x = 0; x < geom.halfL - R * 2; x += R * 2.2) {
    for (let z = -geom.halfW + R * 2; z < geom.halfW - R * 2; z += R * 2.2) {
      if (isFree(x, z)) return { x, z };
    }
  }
  return { x: targetX, z: targetZ };
}
