/**
 * 生涯數據、段位徽章與積分計算模組（前後端共用）
 * 五大段位：🥉 業餘新手 → 🥈 俱樂部好手 → 🥇 職業選手 → 💎 撞球大師 → 👑 世界之巔
 */

export const RANK_TIERS = [
  { id: 'amateur', name: '業餘新手', icon: '🥉', minPts: 0,    color: '#cd7f32', desc: '剛踏入撞球俱樂部的新銳球手' },
  { id: 'club',    name: '俱樂部好手', icon: '🥈', minPts: 160,  color: '#cbd5e1', desc: '穩定控球與進袋的資深會員' },
  { id: 'pro',     name: '職業選手', icon: '🥇', minPts: 480,  color: '#facc15', desc: '具備高命中率與精準走位的職業好手' },
  { id: 'master',  name: '撞球大師', icon: '💎', minPts: 1100, color: '#38bdf8', desc: '攻守兼備、擅長清台與解球的殿堂大師' },
  { id: 'apex',    name: '世界之巔', icon: '👑', minPts: 2200, color: '#f59e0b', desc: '制霸九球、黑八與司諾克的傳奇球王' }
];

export function createEmptyCareerProfile(name = '球手 1') {
  return {
    name,
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    totalShots: 0,
    totalPots: 0,
    bestStreak: 0,
    bestSnookerBreak: 0,
    centuryBreaks: 0,
    max147Count: 0,
    clearTables: 0,
    bankShots: 0,
    jumpShots: 0,
    masseShots: 0,
    snookerEscapes: 0,
    raceTrophies: 0,
    tournamentWins: 0,
    tournamentMatchWins: 0,
    tournamentBonusPts: 0,
    doublesWins: 0,
    bestBreakSpeedKmh: 0,
    modeStats: {
      nineball:  { played: 0, wins: 0 },
      eightball: { played: 0, wins: 0 },
      snooker6:  { played: 0, wins: 0 },
      snooker15: { played: 0, wins: 0 }
    },
    challengesCleared: {} // { [challengeId]: { bestShots, clearedAt } }
  };
}

export function computeCareerPoints(profile) {
  if (!profile) return 0;
  const challengeCount = Object.keys(profile.challengesCleared || {}).length;
  const pts =
    (profile.wins || 0) * 55 +
    (profile.losses || 0) * 12 +
    challengeCount * 40 +
    (profile.clearTables || 0) * 65 +
    (profile.bankShots || 0) * 20 +
    (profile.jumpShots || 0) * 25 +
    (profile.masseShots || 0) * 25 +
    (profile.snookerEscapes || 0) * 15 +
    (profile.centuryBreaks || 0) * 120 +
    (profile.max147Count || 0) * 500 +
    (profile.raceTrophies || 0) * 90 +
    (profile.tournamentWins || 0) * 120 +
    (profile.tournamentBonusPts || 0) +
    (profile.doublesWins || 0) * 30 +
    Math.min(200, Math.floor((profile.totalPots || 0) * 1.5));
  return Math.max(0, Math.round(pts));
}

export function getRankInfo(profile) {
  const pts = typeof profile === 'number' ? profile : computeCareerPoints(profile);
  let current = RANK_TIERS[0];
  let next = RANK_TIERS[1];
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (pts >= RANK_TIERS[i].minPts) {
      current = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] || null;
    }
  }
  const progress = next
    ? Math.max(0, Math.min(1, (pts - current.minPts) / (next.minPts - current.minPts)))
    : 1;
  return {
    points: pts,
    tier: current,
    nextTier: next,
    progress,
    pointsToNext: next ? Math.max(0, next.minPts - pts) : 0
  };
}

export const AI_LEGEND_PROFILES = [
  {
    id: 'legend::apex',
    name: '👑 AI · 世界之巔',
    isAI: true,
    wins: 48,
    losses: 1,
    totalShots: 620,
    totalPots: 608,
    bestSnookerBreak: 147,
    clearTables: 31,
    challengesCount: 18,
    points: 4680
  },
  {
    id: 'legend::master',
    name: '💎 AI · 俱樂部大師',
    isAI: true,
    wins: 26,
    losses: 6,
    totalShots: 410,
    totalPots: 356,
    bestSnookerBreak: 112,
    clearTables: 12,
    challengesCount: 15,
    points: 1820
  },
  {
    id: 'legend::pro',
    name: '🥇 AI · 職業常客',
    isAI: true,
    wins: 14,
    losses: 9,
    totalShots: 280,
    totalPots: 215,
    bestSnookerBreak: 64,
    clearTables: 4,
    challengesCount: 10,
    points: 780
  },
  {
    id: 'legend::amateur',
    name: '🥉 AI · 業餘熱身員',
    isAI: true,
    wins: 4,
    losses: 12,
    totalShots: 160,
    totalPots: 82,
    bestSnookerBreak: 18,
    clearTables: 0,
    challengesCount: 4,
    points: 210
  }
];
