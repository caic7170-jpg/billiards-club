/**
 * 撞球俱樂部 - 共用常數與三種模式球桌規格
 * 單位：公尺 (m)，桌面中心為 (0, 0)，X 軸為球桌長邊，Z 軸為球桌短邊
 */

export const GAME_MODES = {
  nineball: {
    id: 'nineball',
    name: '美式九號球',
    shortName: '九號球',
    description: '依序擊打 1～9 號球，合法打進 9 號球即獲勝，支援 2～6 人輪流對戰。',
    minPlayers: 1,
    maxPlayers: 6,
    multiplayerStyle: 'rotation', // 多人輪流制
    table: {
      length: 2.54,
      width: 1.27,
      ballRadius: 0.028575,
      cornerGap: 0.088,        // 真實美式球桌 4.92" (~125mm) 寬敞底袋開度（約 2.2 顆球寬）
      sideGap: 0.070,          // 真實美式球桌 5.51" (~140mm) 中袋開度（比底袋更寬！）
      cornerOffset: 0.018,
      sideOffset: 0.028,
      cornerCaptureR: 0.072,
      sideCaptureR: 0.062,
      feltColor: '#195d8a',
      feltAccent: '#13496d',
      railWood: '#3a2216',
      cushionColor: '#144c72',
      pocketStyle: 'american',
      headStringX: -2.54 / 4,
      footSpotX: 2.54 / 4,
      baulkD: null
    }
  },
  eightball: {
    id: 'eightball',
    name: '中式黑八',
    shortName: '中式黑八',
    description: '真實喬氏／星牌中式球桌，圓弧袋角比美式略收、講究走位與準度；3 人以上採 1v1 擂台輪換制。',
    minPlayers: 1,
    maxPlayers: 6,
    multiplayerStyle: 'arena', // 1v1 擂台輪換
    table: {
      length: 2.54,
      width: 1.27,
      ballRadius: 0.028575,
      cornerGap: 0.071,        // 真實中式黑八賽台 ~100mm 外袋口（圓弧收窄至 ~88mm）
      sideGap: 0.058,          // 真實中式黑八中袋 ~116mm
      cornerOffset: 0.016,
      sideOffset: 0.026,
      cornerCaptureR: 0.061,
      sideCaptureR: 0.052,
      feltColor: '#1a6b40',
      feltAccent: '#135331',
      railWood: '#2b1b14',
      cushionColor: '#145834',
      pocketStyle: 'chinese',
      headStringX: -2.54 / 4,
      footSpotX: 2.54 / 4,
      baulkD: null
    }
  },
  snooker6: {
    id: 'snooker6',
    name: '司諾克（6紅球快節奏）',
    shortName: '司諾克 6紅',
    description: '快節奏 6 顆紅球司諾克，紅彩交替計分與清彩決勝，適合快速來一局；3 人以上採 1v1 擂台制。',
    minPlayers: 1,
    maxPlayers: 6,
    multiplayerStyle: 'arena',
    redCount: 6,
    table: {
      length: 2.90,
      width: 1.45,
      ballRadius: 0.02625,
      cornerGap: 0.068,        // 真實司諾克 96mm 外袋口（對應 52.5mm 司諾克球）
      sideGap: 0.054,          // 真實司諾克 108mm 中袋
      cornerOffset: 0.015,
      sideOffset: 0.026,
      cornerCaptureR: 0.057,
      sideCaptureR: 0.049,
      feltColor: '#186935',
      feltAccent: '#125228',
      railWood: '#472515',
      cushionColor: '#13562b',
      pocketStyle: 'snooker',
      headStringX: -2.90 / 2 + 0.60,
      footSpotX: 2.90 / 4,
      baulkD: {
        x: -2.90 / 2 + 0.60,
        radius: 0.24
      }
    }
  },
  snooker15: {
    id: 'snooker15',
    name: '司諾克（15紅球標準）',
    shortName: '司諾克 15紅',
    description: '12 呎標準司諾克大球桌、15 顆紅球與完整六色彩球規則，體驗純粹的司諾克走位與單桿清台。',
    minPlayers: 1,
    maxPlayers: 6,
    multiplayerStyle: 'arena',
    redCount: 15,
    table: {
      length: 3.569,
      width: 1.778,
      ballRadius: 0.02625,
      cornerGap: 0.068,
      sideGap: 0.054,
      cornerOffset: 0.015,
      sideOffset: 0.026,
      cornerCaptureR: 0.057,
      sideCaptureR: 0.049,
      feltColor: '#186935',
      feltAccent: '#125228',
      railWood: '#472515',
      cushionColor: '#13562b',
      pocketStyle: 'snooker',
      headStringX: -3.569 / 2 + 0.737,
      footSpotX: 3.569 / 4,
      baulkD: {
        x: -3.569 / 2 + 0.737,
        radius: 0.292
      }
    }
  }
};

export const POOL_BALL_COLORS = {
  0:  { color: '#f7f5ee', stripe: false, label: '母球', number: null },
  1:  { color: '#f2c324', stripe: false, label: '1號球', number: 1 },
  2:  { color: '#1b55b8', stripe: false, label: '2號球', number: 2 },
  3:  { color: '#d42c24', stripe: false, label: '3號球', number: 3 },
  4:  { color: '#61288a', stripe: false, label: '4號球', number: 4 },
  5:  { color: '#eb6c1c', stripe: false, label: '5號球', number: 5 },
  6:  { color: '#1a7d3c', stripe: false, label: '6號球', number: 6 },
  7:  { color: '#7d1e24', stripe: false, label: '7號球', number: 7 },
  8:  { color: '#141518', stripe: false, label: '8號黑球', number: 8 },
  9:  { color: '#f2c324', stripe: true,  label: '9號球', number: 9 },
  10: { color: '#1b55b8', stripe: true,  label: '10號球', number: 10 },
  11: { color: '#d42c24', stripe: true,  label: '11號球', number: 11 },
  12: { color: '#61288a', stripe: true,  label: '12號球', number: 12 },
  13: { color: '#eb6c1c', stripe: true,  label: '13號球', number: 13 },
  14: { color: '#1a7d3c', stripe: true,  label: '14號球', number: 14 },
  15: { color: '#7d1e24', stripe: true,  label: '15號球', number: 15 }
};

export const SNOOKER_COLORS = {
  red:    { color: '#bf1720', value: 1, label: '紅球' },
  yellow: { id: 2, color: '#e8c420', value: 2, label: '黃球' },
  green:  { id: 3, color: '#197837', value: 3, label: '綠球' },
  brown:  { id: 4, color: '#7c451e', value: 4, label: '棕球' },
  blue:   { id: 5, color: '#1854b0', value: 5, label: '藍球' },
  pink:   { id: 6, color: '#eb7da0', value: 6, label: '粉球' },
  black:  { id: 7, color: '#151619', value: 7, label: '黑球' }
};

export const SNOOKER_COLOR_ORDER = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];

export const PHYSICS_PARAMS = {
  GRAVITY: 9.81,
  MU_SLIDE: 0.20,           // Simonis 860 / Strachan 精紡球呢滑動摩擦
  MU_ROLL: 0.0142,          // 職業賽級球呢滾動摩擦
  MU_SPIN_DECAY: 1.38,      // 左右塞（English）在球呢上的自然衰減
  MU_BALL_BALL: 0.024,      // 清潔 Aramith 酚醛樹脂球間庫侖摩擦（統一驅動 CIT + SIT 齒輪效應！）
  MU_CUSHION: 0.14,         // K-55 庫邊橡膠與球呢切向咬合力（影響高低桿與斜角吃庫反彈角）
  RESTITUTION_BALL: 0.955,  // 職業 Aramith 酚醛樹脂球彈性恢復係數
  RESTITUTION_RAIL: 0.83,   // K-55 / Northern Rubber 橡膠庫邊基礎回彈係數
  RESTITUTION_BED: 0.48,    // 跳球落地 50mm 石板回彈係數
  ENGLISH_RAIL_FACTOR: 0.29,// 左右塞吃庫切向順／逆塞效應
  SQUIRT_FACTOR: 0.011,     // 低偏移碳纖／楓木前節加塞微讓點效應（Squirt / Deflection）
  SWERVE_FACTOR: 0.026,     // 平桿加塞球呢微弧線偏移（Swerve）
  MASSE_FACTOR: 0.88,       // 高仰角扎桿固定軸拋物線大彎係數（真實 Massé 甚至可回勾！）
  STOP_SPEED: 0.0072,       // 判定靜止的速度閾值 (m/s)
  MAX_SHOT_SPEED: 6.8,      // 最大職業大力開球速度 (m/s)
  MIN_SHOT_SPEED: 0.22,     // 最小細膩輕推速度 (m/s)
  FIXED_DT: 1 / 480,        // 480Hz 超高精度剛體步進（搭配連續碰撞回溯 CCD）
  MAX_SIM_SECONDS: 24       // 單次擊球模擬上限（安全保護）
};

export const CUE_SKINS = {
  classic: {
    id: 'classic',
    name: '經典硬楓黑檀桿',
    shaftColor: '#e8cba0',
    buttColor: '#1f1410',
    wrapColor: '#171514',
    inlayColor: '#d4a64a',
    ferruleColor: '#f3f0e6',
    metalness: 0.12
  },
  carbon: {
    id: 'carbon',
    name: '黑科技碳纖維桿',
    shaftColor: '#1b1f26',
    buttColor: '#0e1116',
    wrapColor: '#151920',
    inlayColor: '#38bdf8',
    ferruleColor: '#94a3b8',
    metalness: 0.38
  },
  royal: {
    id: 'royal',
    name: '黑檀鑲金王冠桿',
    shaftColor: '#ebd2a8',
    buttColor: '#2a0f12',
    wrapColor: '#1a0c0e',
    inlayColor: '#f5c542',
    ferruleColor: '#faf5e4',
    metalness: 0.22
  },
  snooker: {
    id: 'snooker',
    name: '英式梣木手工桿',
    shaftColor: '#dfc090',
    buttColor: '#2e1a10',
    wrapColor: '#22130b',
    inlayColor: '#c9973e',
    ferruleColor: '#d4a64a',
    metalness: 0.18
  },
  gold_legend: {
    id: 'gold_legend',
    name: '👑 24K 純金鑲鑽傳奇桿',
    shaftColor: '#f3dfb0',
    buttColor: '#23170b',
    wrapColor: '#1a120a',
    inlayColor: '#ffd740',
    ferruleColor: '#fffbeb',
    metalness: 0.72,
    unlockRank: 'master'
  }
};

export const CHARACTER_IDS = ['james', 'kenji', 'daniel', 'sophia', 'olivia', 'marcus'];

export const HAT_STYLES = {
  none:        { id: 'none',        name: '俐落真髮（不戴帽）' },
  fedora:      { id: 'fedora',      name: '紳士禮帽' },
  tophat:      { id: 'tophat',      name: '英倫高筒帽' },
  flatcap:     { id: 'flatcap',     name: '復古鴨舌帽' },
  gold_tophat: { id: 'gold_tophat', name: '👑 金邊傳奇高帽', unlockRank: 'apex' }
};

export const POCKET_LABELS = {
  tl: '左上底袋',
  tr: '右上底袋',
  bl: '左下底袋',
  br: '右下底袋',
  tm: '上側中袋',
  bm: '下側中袋'
};

export const QUICK_EMOTES = [
  '漂亮的一桿！👏',
  '這也能進？！😱',
  '做球高手 🎯',
  '洗袋了 😂',
  '好球！🔥',
  '手滑了 😅'
];

// 玩家 3D 人像背心／領結配色
export const AVATAR_PALETTE = [
  { vest: '#1e40af', tie: '#f59e0b', hair: '#1e1b18' }, // 皇家藍
  { vest: '#991b1b', tie: '#fde68a', hair: '#2c1e16' }, // 酒紅
  { vest: '#065f46', tie: '#e2e8f0', hair: '#171717' }, // 墨綠
  { vest: '#6b21a8', tie: '#f472b6', hair: '#3b2416' }, // 紫羅蘭
  { vest: '#9a3412', tie: '#bae6fd', hair: '#26211d' }, // 焦糖橘
  { vest: '#0f766e', tie: '#fcd34d', hair: '#1f1d1a' }  // 孔雀青
];

/**
 * 將走動中的玩家座標限制在房間牆壁內，且滑順阻擋在球桌木框外側（防止穿桌或穿牆）
 */
export function clampAvatarPosition(x, z, modeId, extraMargin = 0.50) {
  const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
  const halfL = mode.table.length / 2;
  const halfW = mode.table.width / 2;
  const blockX = halfL + extraMargin;
  const blockZ = halfW + extraMargin;

  let nx = Number.isFinite(x) ? x : 0;
  let nz = Number.isFinite(z) ? z : blockZ + 0.55;

  // 限制在俱樂部房間牆面內
  nx = Math.max(-5.2, Math.min(5.2, nx));
  nz = Math.max(-4.1, Math.min(4.1, nz));

  // 若進入球桌禁區，沿最小穿透軸平順推出（可貼著球桌邊緣滑行）
  if (Math.abs(nx) < blockX && Math.abs(nz) < blockZ) {
    const penX = blockX - Math.abs(nx);
    const penZ = blockZ - Math.abs(nz);
    if (penX < penZ) {
      nx = (nx >= 0 ? 1 : -1) * blockX;
    } else {
      nz = (nz >= 0 ? 1 : -1) * blockZ;
    }
  }

  return { x: nx, z: nz };
}

/**
 * 計算新玩家加入時的預設站位（分佈於球桌四周且面朝桌面中心）
 */
export function getDefaultAvatarPose(slotIndex, modeId) {
  const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
  const halfL = mode.table.length / 2;
  const halfW = mode.table.width / 2;
  const sideZ = halfW + 0.78;
  const endX = halfL + 0.92;

  // 站位配置在球桌遠端桌尾與兩側，讓開球者第一人稱正面就能清楚看見對方全身在旁圍觀
  const spots = [
    { x: -halfL * 0.45, z:  sideZ },
    { x:  endX,         z: -0.42 },
    { x:  endX,         z:  0.42 },
    { x:  halfL * 0.65, z: -sideZ },
    { x:  halfL * 0.65, z:  sideZ },
    { x: -halfL * 0.45, z: -sideZ }
  ];
  const sp = spots[slotIndex % spots.length];
  const clamped = clampAvatarPosition(sp.x, sp.z, modeId);
  const yaw = Math.atan2(-clamped.z, -clamped.x); // 朝向球桌中心 (0, 0)
  return {
    x: clamped.x,
    z: clamped.z,
    yaw,
    pitch: -0.24,
    eyeY: 1.56,
    moving: false
  };
}

/**
 * 取得某模式球桌的 6 個袋口定義與 6 段庫邊線段
 */
export function getTableGeometry(modeId) {
  const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
  const t = mode.table;
  const halfL = t.length / 2;
  const halfW = t.width / 2;

  const pockets = [
    { id: 'tl', x: -halfL - t.cornerOffset, z: -halfW - t.cornerOffset, r: t.cornerCaptureR, type: 'corner' },
    { id: 'tr', x:  halfL + t.cornerOffset, z: -halfW - t.cornerOffset, r: t.cornerCaptureR, type: 'corner' },
    { id: 'bl', x: -halfL - t.cornerOffset, z:  halfW + t.cornerOffset, r: t.cornerCaptureR, type: 'corner' },
    { id: 'br', x:  halfL + t.cornerOffset, z:  halfW + t.cornerOffset, r: t.cornerCaptureR, type: 'corner' },
    { id: 'tm', x: 0, z: -halfW - t.sideOffset, r: t.sideCaptureR, type: 'side' },
    { id: 'bm', x: 0, z:  halfW + t.sideOffset, r: t.sideCaptureR, type: 'side' }
  ];

  // 6 段直線庫邊（端點即為圓弧袋角）
  const rails = [
    // 上邊（z = -halfW）
    { x1: -halfL + t.cornerGap, z1: -halfW, x2: -t.sideGap, z2: -halfW, id: 'top-left' },
    { x1:  t.sideGap, z1: -halfW, x2:  halfL - t.cornerGap, z2: -halfW, id: 'top-right' },
    // 下邊（z = +halfW）
    { x1: -halfL + t.cornerGap, z1:  halfW, x2: -t.sideGap, z2:  halfW, id: 'bottom-left' },
    { x1:  t.sideGap, z1:  halfW, x2:  halfL - t.cornerGap, z2:  halfW, id: 'bottom-right' },
    // 左邊（x = -halfL）
    { x1: -halfL, z1: -halfW + t.cornerGap, x2: -halfL, z2:  halfW - t.cornerGap, id: 'left' },
    // 右邊（x = +halfL）
    { x1:  halfL, z1: -halfW + t.cornerGap, x2:  halfL, z2:  halfW - t.cornerGap, id: 'right' }
  ];

  // 美式九號球專屬：真實 141° 底袋與 102° 中袋斜切袋喉物理牆（呈現真實順暢導袋與高速偏打雙側晃袋 Jaw Rattle！）
  const jaws = [];
  if (t.pocketStyle === 'american') {
    const cLen = 0.044;
    const cCos = Math.cos(0.68); // 39° 外斜（與庫邊成 141°）
    const cSin = Math.sin(0.68);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * (halfL - t.cornerGap);
        const lz = sz * halfW;
        jaws.push({
          x1: lx, z1: lz,
          x2: lx + sx * cLen * cCos, z2: lz + sz * cLen * cSin,
          id: `jaw-c-${sx > 0 ? 'r' : 'l'}${sz > 0 ? 'b' : 't'}-h`,
          isJaw: true
        });
        const ex = sx * halfL;
        const ez = sz * (halfW - t.cornerGap);
        jaws.push({
          x1: ex, z1: ez,
          x2: ex + sx * cLen * cSin, z2: ez + sz * cLen * cCos,
          id: `jaw-c-${sx > 0 ? 'r' : 'l'}${sz > 0 ? 'b' : 't'}-v`,
          isJaw: true
        });
      }
    }
    const sLen = 0.036;
    const sSin = Math.sin(0.21); // 12° 內傾（與庫邊成 102°）
    const sCos = Math.cos(0.21);
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const jx = sx * t.sideGap;
        const jz = sz * halfW;
        jaws.push({
          x1: jx, z1: jz,
          x2: jx - sx * sLen * sSin, z2: jz + sz * sLen * sCos,
          id: `jaw-s-${sz > 0 ? 'b' : 't'}-${sx > 0 ? 'r' : 'l'}`,
          isJaw: true
        });
      }
    }
  }

  return { table: t, halfL, halfW, pockets, rails, jaws };
}

/**
 * 取得司諾克六色彩球的標準置球點
 */
export function getSnookerSpots(modeId) {
  const mode = GAME_MODES[modeId];
  const t = mode.table;
  const halfL = t.length / 2;
  const baulkX = t.baulkD.x;
  const dR = t.baulkD.radius;
  const blackOffset = modeId === 'snooker15' ? 0.324 : 0.26;

  return {
    yellow: { x: baulkX, z:  dR },
    green:  { x: baulkX, z: -dR },
    brown:  { x: baulkX, z: 0 },
    blue:   { x: 0, z: 0 },
    pink:   { x: halfL / 2, z: 0 },
    black:  { x: halfL - blackOffset, z: 0 }
  };
}
