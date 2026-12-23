/**
 * 🎯 18 關經典殘局挑戰／特技球訓練關卡（Skill Challenges）
 * 涵蓋：基礎準度走位、低桿／高桿拉推、美式九號球一桿清台、翻袋・跳球・弧線神技、司諾克清彩 27 分與三庫解斯諾克！
 */
import { GAME_MODES, POOL_BALL_COLORS, SNOOKER_COLORS, SNOOKER_COLOR_ORDER, getSnookerSpots } from './constants.js';
import { createBall } from './physics.js';
import { createMatchState, getLowestNineBall } from './rules.js';

export const CHALLENGE_CATEGORIES = [
  { id: 'all',      label: '全部 18 關' },
  { id: 'basics',   label: '基礎與走位' },
  { id: 'nineball', label: '九球殘局清台' },
  { id: 'trick',    label: '翻袋・跳球・弧線' },
  { id: 'snooker',  label: '司諾克殿堂' }
];

export const CHALLENGES = [
  // =========================================================================
  // 1. 基礎準度與拉推走位（4 關）
  // =========================================================================
  {
    id: 'ch01_straight_cut',
    index: 1,
    category: 'basics',
    categoryLabel: '基礎與走位',
    title: '熱身入門：中袋直球與底袋薄切',
    difficulty: 1,
    modeId: 'nineball',
    maxShots: 2,
    goalType: 'pot_all',
    description: '在 2 桿內依序清掉場上最後 2 顆球（8 號 → 9 號）且不可犯規。',
    tip: '輕推中低桿收住母球，讓 9 號球自然留在右上底袋甜位！',
    balls: [
      { id: 0, x: -0.42, z:  0.14 },
      { id: 8, x:  0.04, z: -0.26 },
      { id: 9, x:  0.84, z: -0.34 }
    ]
  },
  {
    id: 'ch02_draw_position',
    index: 2,
    category: 'basics',
    categoryLabel: '基礎與走位',
    title: '精準低桿拉回走位（Draw Shot）',
    difficulty: 2,
    modeId: 'nineball',
    maxShots: 2,
    goalType: 'pot_all',
    description: '先打進右上角的 7 號球，同時用低桿把母球拉回左半台，順手收掉左下底袋的 9 號球！',
    tip: '母球打點拉到最下方，62% 力道乾淨出桿，拉回左半區就能輕鬆切進 9 號！',
    balls: [
      { id: 0, x:  0.32, z: -0.18 },
      { id: 7, x:  0.94, z: -0.44 },
      { id: 9, x: -0.88, z:  0.38 }
    ]
  },
  {
    id: 'ch03_follow_run',
    index: 3,
    category: 'basics',
    categoryLabel: '基礎與走位',
    title: '高桿跟球穿越叫位（Follow Shot）',
    difficulty: 2,
    modeId: 'nineball',
    maxShots: 2,
    goalType: 'pot_all',
    description: '打進中袋旁的 5 號球後，靠高桿向前滾進右側區域，一桿收下底袋 9 號球！',
    tip: '母球打點推到正上方，約 48% 力道即可讓母球溫順向前走出絕佳角度。',
    balls: [
      { id: 0, x: -0.70, z: -0.10 },
      { id: 5, x: -0.04, z: -0.42 },
      { id: 9, x:  0.92, z:  0.34 }
    ]
  },
  {
    id: 'ch04_rail_english',
    index: 4,
    category: 'basics',
    categoryLabel: '基礎與走位',
    title: '左右加塞走位：絲滑彈庫叫 8 號',
    difficulty: 3,
    modeId: 'eightball',
    maxShots: 2,
    goalType: 'pot_all',
    description: '2 桿內依序打進 3 號與 8 號黑球，體會中式黑八較窄袋口的精準度與吃庫走位！',
    tip: '先打左下角 3 號球，帶一點順塞彈底庫走回中場叫 8 號中袋或底袋。',
    balls: [
      { id: 0, x: -0.38, z:  0.02 },
      { id: 3, x: -0.96, z:  0.42 },
      { id: 8, x:  0.12, z: -0.44 }
    ]
  },

  // =========================================================================
  // 2. 九號球一桿清台殘局（4 關）
  // =========================================================================
  {
    id: 'ch05_9ball_3run',
    index: 5,
    category: 'nineball',
    categoryLabel: '九球殘局清台',
    title: '九球關鍵三球清台（7-8-9）',
    difficulty: 2,
    modeId: 'nineball',
    maxShots: 3,
    goalType: 'pot_all',
    description: '經典職業賽收尾球型！3 桿內一桿清光 7 → 8 → 9 號球！',
    tip: '7 號輕推叫 8 號中袋，8 號定桿即直接直指 9 號底袋。',
    balls: [
      { id: 0, x: -0.68, z:  0.22 },
      { id: 7, x: -0.98, z: -0.36 },
      { id: 8, x: -0.06, z: -0.34 },
      { id: 9, x:  0.88, z:  0.34 }
    ]
  },
  {
    id: 'ch06_9ball_combo',
    index: 6,
    category: 'nineball',
    categoryLabel: '九球殘局清台',
    title: '一桿絕殺：2 傳 9 黃金借力球！',
    difficulty: 2,
    modeId: 'nineball',
    maxShots: 1,
    goalType: 'pot_target',
    targetBallId: 9,
    description: '只給你 1 桿！必須先撞擊 2 號球，精準借力把袋口的 9 號球傳進右上底袋！',
    tip: '按住 Shift＋Ctrl 放大瞄準，對準 2 號球與 9 號球延伸線中心，中力乾淨推出！',
    balls: [
      { id: 0, x: -0.58, z:  0.08 },
      { id: 2, x:  0.34, z: -0.14 },
      { id: 9, x:  0.96, z: -0.44 }
    ]
  },
  {
    id: 'ch07_9ball_4run',
    index: 7,
    category: 'nineball',
    categoryLabel: '九球殘局清台',
    title: '大師四球走位清台（6-7-8-9）',
    difficulty: 3,
    modeId: 'nineball',
    maxShots: 4,
    goalType: 'pot_all',
    description: '4 桿零失誤依序清完 6 → 7 → 8 → 9 號球，考驗全場節奏控制！',
    tip: '每一桿只用 35%–55% 溫和力道控走位，切忌大力盲打。',
    balls: [
      { id: 0, x: -0.72, z:  0.06 },
      { id: 6, x: -0.18, z: -0.34 },
      { id: 7, x:  0.42, z:  0.28 },
      { id: 8, x:  0.88, z: -0.26 },
      { id: 9, x: -0.82, z:  0.40 }
    ]
  },
  {
    id: 'ch08_9ball_5run_pro',
    index: 8,
    category: 'nineball',
    categoryLabel: '九球殘局清台',
    title: '世界冠軍五球殘局（5-6-7-8-9）',
    difficulty: 4,
    modeId: 'nineball',
    maxShots: 5,
    goalType: 'pot_all',
    description: '真正考驗職業走位功力！5 桿內一口氣清光 5～9 號球！',
    tip: '5 號打左下底袋、順勢叫 6 號上中袋，步步為營清到底。',
    balls: [
      { id: 0, x: -0.22, z: -0.10 },
      { id: 5, x: -0.86, z:  0.34 },
      { id: 6, x: -0.02, z: -0.36 },
      { id: 7, x:  0.64, z: -0.38 },
      { id: 8, x:  0.76, z:  0.32 },
      { id: 9, x: -0.88, z: -0.38 }
    ]
  },

  // =========================================================================
  // 3. 翻袋・跳球・大弧線特技神技（5 關）
  // =========================================================================
  {
    id: 'ch09_bank_side',
    index: 9,
    category: 'trick',
    categoryLabel: '翻袋・跳球・弧線',
    title: '銀行翻袋：反彈中袋絕殺 9 號！',
    difficulty: 3,
    modeId: 'nineball',
    maxShots: 1,
    goalType: 'bank_shot',
    targetBallId: 9,
    description: '只有 1 桿機會！讓 9 號球撞擊下庫邊後精準翻進正對面的上中袋！',
    tip: '使用對稱鏡像點瞄準上中袋，力道約 58%（中力最不易吃庫變角）。',
    balls: [
      { id: 0, x: -0.58, z: -0.16 },
      { id: 9, x: -0.16, z:  0.22 }
    ]
  },
  {
    id: 'ch10_bank_corner',
    index: 10,
    category: 'trick',
    categoryLabel: '翻袋・跳球・弧線',
    title: '高難度底袋翻袋絕殺黑八',
    difficulty: 4,
    modeId: 'eightball',
    maxShots: 1,
    goalType: 'bank_shot',
    targetBallId: 8,
    description: '1 桿內將 8 號黑球撞擊右短庫後翻回左下或左上底袋，不可洗袋！',
    tip: '中輕力推打，配合完整輔助線觀察分離線與入庫反彈入射角。',
    balls: [
      { id: 0, x: -0.56, z:  0.04 },
      { id: 8, x:  0.46, z: -0.18 }
    ]
  },
  {
    id: 'ch11_jump_nineball',
    index: 11,
    category: 'trick',
    categoryLabel: '翻袋・跳球・弧線',
    title: '🚀 跳球絕殺 9 號球（Jump Shot）',
    difficulty: 4,
    modeId: 'nineball',
    maxShots: 1,
    goalType: 'jump_shot',
    targetBallId: 9,
    description: '4 號障礙球死死擋住路線！抬高球桿仰角，直接飛越 4 號球把袋口 9 號轟進袋中！',
    tip: '按 Q 把仰角調至 44°–54°，打點維持中心偏上，力道 68%–82% 乾脆出桿起飛！',
    balls: [
      { id: 0, x: -0.52, z:  0.00 },
      { id: 4, x: -0.12, z:  0.00 },
      { id: 9, x:  0.86, z:  0.00 }
    ]
  },
  {
    id: 'ch12_masse_curve',
    index: 12,
    category: 'trick',
    categoryLabel: '翻袋・跳球・弧線',
    title: '🌀 Massé 大弧線繞球進袋',
    difficulty: 5,
    modeId: 'nineball',
    maxShots: 1,
    goalType: 'masse_shot',
    targetBallId: 9,
    description: '3 號球擋在半路！利用高仰角＋極限左右塞打出弧線扎桿，繞過障礙球絕殺 9 號！',
    tip: '按 Q 抬高仰角至 40°–56°，母球打點往左或右拉滿，瞄準障礙球外側用 52%–65% 力道扎出彎道！',
    balls: [
      { id: 0, x: -0.62, z:  0.12 },
      { id: 3, x: -0.05, z:  0.04 },
      { id: 9, x:  0.86, z: -0.34 }
    ]
  },
  {
    id: 'ch13_one_rail_kick',
    index: 13,
    category: 'trick',
    categoryLabel: '翻袋・跳球・弧線',
    title: '單庫解球絕殺（Kick Shot）',
    difficulty: 4,
    modeId: 'nineball',
    maxShots: 1,
    goalType: 'escape_hit',
    targetBallId: 9,
    description: '6 號與 7 號球封死正面球路！利用上庫反彈一庫精準解到 9 號球（若順勢進袋更帥）！',
    tip: '運用菱形鑽石點系統，瞄準上庫中段對稱反彈點，中力平推。',
    balls: [
      { id: 0, x: -0.78, z:  0.22 },
      { id: 6, x: -0.12, z:  0.14 },
      { id: 7, x: -0.06, z:  0.26 },
      { id: 9, x:  0.72, z:  0.22 }
    ]
  },

  // =========================================================================
  // 4. 司諾克清彩與解斯諾克殿堂（5 關）
  // =========================================================================
  {
    id: 'ch14_snooker_colors_27',
    index: 14,
    category: 'snooker',
    categoryLabel: '司諾克殿堂',
    title: '🏆 司諾克經典清彩 27 分（黃→黑）',
    difficulty: 4,
    modeId: 'snooker6',
    maxShots: 6,
    goalType: 'snooker_clear',
    snookerTarget: 'yellow',
    snookerClearance: true,
    description: '司諾克最考驗基本功的終極試煉！6 桿內依序清光 黃(2) → 綠(3) → 棕(4) → 藍(5) → 粉(6) → 黑(7)！',
    tip: '黃球打左下底袋順拉叫綠球，棕球溫柔定桿切入叫藍球，保持流暢節奏！',
    useSnookerSpots: true,
    cuePos: { x: -0.58, z: 0.44 }
  },
  {
    id: 'ch15_snooker_pink_black',
    index: 15,
    category: 'snooker',
    categoryLabel: '司諾克殿堂',
    title: '決勝局點：藍→粉→黑三彩逆轉',
    difficulty: 2,
    modeId: 'snooker6',
    maxShots: 3,
    goalType: 'snooker_clear',
    snookerTarget: 'blue',
    snookerClearance: true,
    description: '只剩藍、粉、黑三顆高分彩球！3 桿內完美收尾奪下決勝局！',
    tip: '打藍球進上中袋時帶一點微高桿，母球自然停在粉球絕佳進攻角度。',
    balls: [
      { id: 0, kind: 'cue',   x: -0.34, z:  0.26 },
      { id: 5, kind: 'blue',  x:  0.00, z:  0.00 },
      { id: 6, kind: 'pink',  x:  0.72, z:  0.00 },
      { id: 7, kind: 'black', x:  1.16, z:  0.00 }
    ]
  },
  {
    id: 'ch16_snooker_escape_1',
    index: 16,
    category: 'snooker',
    categoryLabel: '司諾克殿堂',
    title: '職業解斯諾克：庫邊反彈化解死局',
    difficulty: 3,
    modeId: 'snooker6',
    maxShots: 1,
    goalType: 'escape_hit',
    targetBallId: 101,
    snookerTarget: 'red',
    description: '你被對手完美藏在藍球後方做死斯諾克！1 桿內透過庫邊反彈合法撞擊紅球且不犯規！',
    tip: '向左右長庫反彈繞過藍球直奔紅球，注意切勿先碰到藍球！',
    balls: [
      { id: 0,   kind: 'cue',  x: -0.68, z:  0.00 },
      { id: 5,   kind: 'blue', x:  0.00, z:  0.00 },
      { id: 101, kind: 'red',  x:  0.88, z:  0.00 }
    ]
  },
  {
    id: 'ch17_snooker_2rail_escape',
    index: 17,
    category: 'snooker',
    categoryLabel: '司諾克殿堂',
    title: '大師二庫 Z 字解斯諾克',
    difficulty: 5,
    modeId: 'snooker6',
    maxShots: 1,
    goalType: 'escape_hit',
    targetBallId: 101,
    snookerTarget: 'red',
    description: '粉球與黑球築成銅牆鐵壁！運用兩庫反彈（或加塞折線）精準撞到躲在角落的紅球！',
    tip: '先彈頂庫再彈右短庫繞入右下角，或搭配右側旋轉修正反彈角度！',
    balls: [
      { id: 0,   kind: 'cue',   x: -0.82, z:  0.22 },
      { id: 6,   kind: 'pink',  x:  0.10, z:  0.24 },
      { id: 7,   kind: 'black', x:  0.22, z:  0.42 },
      { id: 101, kind: 'red',   x:  1.12, z:  0.44 }
    ]
  },
  {
    id: 'ch18_147_final_black',
    index: 18,
    category: 'snooker',
    categoryLabel: '司諾克殿堂',
    title: '👑 147 殿堂最終黑球（12 呎大桌長檯）',
    difficulty: 5,
    modeId: 'snooker15',
    maxShots: 2,
    goalType: 'snooker_clear',
    snookerTarget: 'pink',
    snookerClearance: true,
    description: '12 呎標準司諾克賽台！全場屏息的最後 13 分（粉球 → 頂點黑球），頂住壓力收下歷史性清台！',
    tip: '善用 Alt 極細微調與 Ctrl 放大鏡，在 12 呎超長檯面穩穩推進粉球與最終黑球！',
    balls: [
      { id: 0, kind: 'cue',   x: -0.45, z:  0.22 },
      { id: 6, kind: 'pink',  x:  0.88, z: -0.06 },
      { id: 7, kind: 'black', x:  1.45, z:  0.00 }
    ]
  }
];

export function getChallengeById(id) {
  return CHALLENGES.find(c => c.id === id) || CHALLENGES[0];
}

export function getNextChallenge(id) {
  const idx = CHALLENGES.findIndex(c => c.id === id);
  if (idx < 0 || idx >= CHALLENGES.length - 1) return null;
  return CHALLENGES[idx + 1];
}

/**
 * 依指定關卡建構專屬球局狀態（自動擺好精確球型、鎖定規則與剩餘桿數）
 */
export function buildChallengeMatchState(challengeId, player) {
  const ch = getChallengeById(challengeId);
  const state = createMatchState(ch.modeId, [player], { callPocket8: false });

  const balls = [];
  if (ch.useSnookerSpots) {
    const spots = getSnookerSpots(ch.modeId);
    balls.push(createBall({
      id: 0, kind: 'cue', color: '#f7f5ee', stripe: false, label: '母球',
      x: ch.cuePos.x, z: ch.cuePos.z
    }));
    for (const key of SNOOKER_COLOR_ORDER) {
      const def = SNOOKER_COLORS[key];
      const sp = spots[key];
      balls.push(createBall({
        id: def.id, kind: key, color: def.color, value: def.value, label: def.label,
        x: sp.x, z: sp.z
      }));
    }
  } else {
    for (const spec of ch.balls) {
      if (ch.modeId.startsWith('snooker')) {
        if (spec.kind === 'cue' || spec.id === 0) {
          balls.push(createBall({ id: 0, kind: 'cue', color: '#f7f5ee', stripe: false, label: '母球', x: spec.x, z: spec.z }));
        } else if (spec.kind === 'red') {
          balls.push(createBall({ id: spec.id, kind: 'red', color: SNOOKER_COLORS.red.color, value: 1, label: '紅球', x: spec.x, z: spec.z }));
        } else {
          const def = SNOOKER_COLORS[spec.kind];
          balls.push(createBall({ id: def.id, kind: spec.kind, color: def.color, value: def.value, label: def.label, x: spec.x, z: spec.z }));
        }
      } else {
        const def = POOL_BALL_COLORS[spec.id] || POOL_BALL_COLORS[9];
        balls.push(createBall({
          id: spec.id,
          kind: spec.id === 0 ? 'cue' : 'pool',
          ...def,
          x: spec.x,
          z: spec.z
        }));
      }
    }
  }

  state.balls = balls;
  state.isBreakShot = false;
  state.ballInHand = false;
  state.phase = 'aiming';
  state.eightBallOpen = true;
  if (ch.snookerTarget) state.snookerTarget = ch.snookerTarget;
  if (typeof ch.snookerClearance === 'boolean') state.snookerClearance = ch.snookerClearance;

  state.challenge = {
    id: ch.id,
    index: ch.index,
    title: ch.title,
    category: ch.category,
    categoryLabel: ch.categoryLabel,
    difficulty: ch.difficulty,
    description: ch.description,
    tip: ch.tip,
    goalType: ch.goalType,
    targetBallId: ch.targetBallId ?? null,
    maxShots: ch.maxShots,
    shotsUsed: 0,
    result: null // 'cleared' | 'failed'
  };

  state.lastEvent = `🎯 第 ${ch.index} 關【${ch.title}】— ${ch.description}`;
  state.lastEventType = 'info';
  return state;
}

/**
 * 殘局挑戰單桿結束結算（回傳 'ongoing' | 'cleared' | 'failed'）
 */
export function evaluateChallengeShot(state, summary, shotParams = {}) {
  const ch = state.challenge;
  if (!ch) return 'ongoing';

  state.shotCount += 1;
  ch.shotsUsed += 1;
  const player = state.players[0];

  const potted = summary.pocketedOrder || [];
  const cueScratched = potted.includes(0);
  const objectPotted = potted.filter(id => id !== 0);

  if (!state.shotsTaken) state.shotsTaken = {};
  if (!state.potsMade) state.potsMade = {};
  state.shotsTaken[player.id] = (state.shotsTaken[player.id] || 0) + 1;
  if (objectPotted.length > 0 && !cueScratched) {
    state.potsMade[player.id] = (state.potsMade[player.id] || 0) + 1;
  }

  const fail = (reason) => {
    ch.result = 'failed';
    state.phase = 'frame_over';
    state.winnerId = null;
    state.lastEvent = `❌ 挑戰失敗（${reason}）！按 R 可瞬間重試本關！`;
    state.lastEventType = 'foul';
    return 'failed';
  };

  const pass = (msg, badgeText = '🏆 關卡完美通關！') => {
    ch.result = 'cleared';
    state.phase = 'frame_over';
    state.winnerId = player.id;
    state.lastShotHighlight = true;
    state.lastShotBadge = { text: badgeText, kind: 'gold' };
    state.lastEvent = `🎉 ${msg}（使用 ${ch.shotsUsed} / ${ch.maxShots} 桿）🏆`;
    state.lastEventType = 'win';
    return 'cleared';
  };

  if (cueScratched) return fail('母球洗袋犯規');
  if (summary.firstCueContactId === null) return fail('母球未撞擊到目標球');

  if (ch.goalType === 'escape_hit') {
    if (summary.firstCueContactId !== ch.targetBallId) {
      return fail('未最先合法撞擊目標球，斯諾克解球失敗');
    }
    const bonus = objectPotted.includes(ch.targetBallId) ? '甚至直接神準進袋！' : '完美解開斯諾克！';
    return pass(`漂亮解球！${bonus}`, '🎯 神級解球通關！');
  }

  if (ch.goalType === 'bank_shot') {
    if (!objectPotted.includes(ch.targetBallId)) return fail('目標球未進袋');
    if (!summary.objectRailHits?.has(ch.targetBallId)) return fail('本關要求必須吃庫「翻袋」進球！');
    return pass('精彩絕倫的銀行翻袋絕殺！', '⚡ 翻袋神球通關！');
  }

  if (ch.goalType === 'jump_shot') {
    if (!objectPotted.includes(ch.targetBallId)) return fail('目標球未進袋');
    if (!summary.jumpedOver && (shotParams.elevation || 0) < 0.35) {
      return fail('本關需要抬高仰角（Q 鍵 ≥ 35°）跳越障礙球進袋！');
    }
    return pass('震撼全場的 3D 跳球絕殺！', '🚀 跳球神技通關！');
  }

  if (ch.goalType === 'masse_shot') {
    if (!objectPotted.includes(ch.targetBallId)) return fail('目標球未進袋');
    if ((shotParams.elevation || 0) < 0.28 || Math.abs(shotParams.spinX || 0) < 0.25) {
      return fail('本關需搭配仰角（Q 鍵）與左右大塞打出 Massé 弧線球！');
    }
    return pass('不可思議的 Massé 魔術弧線球！', '🌀 弧線神技通關！');
  }

  if (ch.goalType === 'pot_target') {
    if (state.modeId === 'nineball') {
      // 必須先撞到當下檯面最小球（允許傳球進 9 號！）
      const allNonCue = state.balls.filter(b => b.id !== 0);
      const minId = Math.min(...allNonCue.map(b => b.id));
      if (summary.firstCueContactId !== minId) return fail(`須先撞擊 ${minId} 號球借力傳球`);
    }
    if (objectPotted.includes(ch.targetBallId)) {
      return pass('精準一桿借力絕殺！', '🎯 黃金借力通關！');
    }
    if (ch.shotsUsed >= ch.maxShots) return fail('已用完本關限制桿數');
    return 'ongoing';
  }

  if (ch.goalType === 'snooker_clear') {
    const expectKey = state.snookerTarget;
    const firstBall = state.balls.find(b => b.id === summary.firstCueContactId);
    if (!firstBall || firstBall.kind !== expectKey) {
      return fail(`順序錯誤！本桿應先打${SNOOKER_COLORS[expectKey]?.label || expectKey}`);
    }
    const pottedBalls = objectPotted.map(id => state.balls.find(b => b.id === id)).filter(Boolean);
    const wrong = pottedBalls.find(b => b.kind !== expectKey);
    if (wrong) return fail(`誤進了${wrong.label}`);
    if (!pottedBalls.some(b => b.kind === expectKey)) {
      if (ch.shotsUsed >= ch.maxShots) return fail('未能進球且已用完限制桿數');
      state.lastEvent = `未進球，剩餘 ${ch.maxShots - ch.shotsUsed} 桿（可按 R 重試）`;
      state.lastEventType = 'info';
      return 'ongoing';
    }
    state.scores[player.id] = (state.scores[player.id] || 0) + (SNOOKER_COLORS[expectKey]?.value || 1);
    const nextColor = SNOOKER_COLOR_ORDER.find(k => state.balls.some(b => b.kind === k && !b.pocketed));
    if (!nextColor) {
      return pass(`完美清彩收尾！總得分 ${state.scores[player.id]} 分！`, '👑 司諾克清彩通關！');
    }
    state.snookerTarget = nextColor;
    if (ch.shotsUsed >= ch.maxShots) return fail('已用完限制桿數');
    state.lastEvent = `漂亮收掉${SNOOKER_COLORS[expectKey].label}！下一顆：${SNOOKER_COLORS[nextColor].label}（剩 ${ch.maxShots - ch.shotsUsed} 桿）`;
    state.lastEventType = 'good';
    return 'ongoing';
  }

  // 預設 pot_all（九球依序或黑八清台）
  if (state.modeId === 'nineball') {
    const remainingBefore = state.balls.filter(b => b.id !== 0 && (!b.pocketed || objectPotted.includes(b.id)));
    const minBefore = Math.min(...remainingBefore.map(b => b.id));
    if (summary.firstCueContactId !== minBefore) {
      return fail(`九號球規則須先撞擊最小號碼 ${minBefore} 號球`);
    }
  }

  const remainingNow = state.balls.filter(b => b.id !== 0 && !b.pocketed);
  if (remainingNow.length === 0) {
    return pass('一氣呵成清光全桌！', '🔥 一桿清台通關！');
  }
  if (ch.shotsUsed >= ch.maxShots) {
    return fail(`已用完 ${ch.maxShots} 桿上限，檯面仍剩 ${remainingNow.length} 顆球`);
  }
  if (objectPotted.length > 0) {
    const low = getLowestNineBall(state.balls);
    state.lastEvent = `進球！還剩 ${remainingNow.length} 顆（剩 ${ch.maxShots - ch.shotsUsed} 桿${low ? `，下顆 ${low.id} 號` : ''}）`;
    state.lastEventType = 'good';
  } else {
    state.lastEvent = `未進球，剩 ${ch.maxShots - ch.shotsUsed} 桿（按 R 可瞬間重試）`;
    state.lastEventType = 'info';
  }
  return 'ongoing';
}
