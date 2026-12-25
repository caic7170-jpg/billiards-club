/**
 * 🏆 俱樂部錦標賽模組（8 強單敗淘汰賽制：八強 → 四強 → 總決賽，高倍段位加分與冠軍獎盃！）
 */

export const TOURNAMENT_TIERS = {
  open: {
    id: 'open',
    name: '俱樂部公開賽',
    icon: '🥉',
    multiplierLabel: '2.0× 高分',
    roundAiLevels: ['amateur', 'pro', 'pro'],
    roundBonus: 95,
    championBonus: 240,
    consolationByRound: [30, 75, 130], // 八強止步 / 四強殿軍 / 亞軍
    desc: '適合衝段熱身：八強業餘 → 四強與決賽職業好手，奪冠直領 +525 額外積分！'
  },
  masters: {
    id: 'masters',
    name: '菁英大師邀請賽',
    icon: '🥇',
    multiplierLabel: '2.5× 超高分',
    roundAiLevels: ['pro', 'master', 'master'],
    roundBonus: 155,
    championBonus: 390,
    consolationByRound: [45, 110, 200],
    desc: '俱樂部精銳齊聚：八強職業 → 四強與決賽大師防守，奪冠直領 +855 額外積分！'
  },
  world: {
    id: 'world',
    name: '世界之巔冠軍賽',
    icon: '👑',
    multiplierLabel: '3.5× 爆分',
    roundAiLevels: ['pro', 'master', 'apex'],
    roundBonus: 225,
    championBonus: 650,
    consolationByRound: [60, 150, 290],
    desc: '最高殿堂終極試煉：一路過關斬將，決賽正面對決「世界之巔」，奪冠直領 +1,325 巨額積分！'
  }
};

export const TOURNAMENT_ROUND_NAMES = [
  { full: '八強淘汰賽（Quarterfinals）', short: '八強戰', num: 1 },
  { full: '四強準決賽（Semifinals）', short: '四強戰', num: 2 },
  { full: '冠軍總決賽（Grand Final）', short: '總決賽', num: 3 }
];

const CLUB_RIVALS = [
  { id: 'rival_1', name: 'Daniel · 倫敦老紳士', characterId: 'daniel', cueSkin: 'snooker', hatStyle: 'flatcap', glasses: 'off', colorIndex: 2 },
  { id: 'rival_2', name: 'Olivia · 名媛狙擊手', characterId: 'olivia', cueSkin: 'classic', hatStyle: 'none', glasses: 'off', colorIndex: 3 },
  { id: 'rival_3', name: 'Kenji · 東京快槍俠', characterId: 'kenji', cueSkin: 'carbon', hatStyle: 'none', glasses: 'off', colorIndex: 0 },
  { id: 'rival_4', name: 'Sophia · 條紋女王', characterId: 'sophia', cueSkin: 'royal', hatStyle: 'none', glasses: 'off', colorIndex: 5 },
  { id: 'rival_5', name: 'Marcus · 雪茄教父', characterId: 'marcus', cueSkin: 'royal', hatStyle: 'fedora', glasses: 'off', colorIndex: 1 },
  { id: 'rival_6', name: 'James · 黑桃精英', characterId: 'james', cueSkin: 'carbon', hatStyle: 'none', glasses: 'noir', colorIndex: 4 },
  { id: 'rival_boss', name: '👑 衛冕球王 · 傳奇之巔', characterId: 'marcus', cueSkin: 'gold_legend', hatStyle: 'gold_tophat', glasses: 'noir', colorIndex: 1 }
];

/**
 * 建立 8 強單敗淘汰賽程樹
 */
export function createTournamentBracket({ tierId = 'masters', modeId = 'nineball', playerId = 'p1', playerName = '球手 1', playerCharId = 'james' } = {}) {
  const tier = TOURNAMENT_TIERS[tierId] || TOURNAMENT_TIERS.masters;

  // 洗牌前 6 位俱樂部好手，第 7 位「衛冕球王」固定安排在另一半區（總決賽宿命對決！）
  const pool = CLUB_RIVALS.slice(0, 6).map(r => ({ ...r }));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const boss = { ...CLUB_RIVALS[6] };
  if (boss.characterId === playerCharId) boss.characterId = 'daniel';

  const humanSeed = {
    id: playerId,
    name: playerName,
    isHuman: true,
    seed: 1,
    characterId: playerCharId
  };

  const r1 = [
    { ...pool[0], seed: 8, aiLevel: tier.roundAiLevels[0] },
    { ...pool[1], seed: 4, aiLevel: tier.roundAiLevels[1] },
    { ...pool[2], seed: 5, aiLevel: tier.roundAiLevels[1] },
    { ...pool[3], seed: 3, aiLevel: tier.roundAiLevels[1] },
    { ...pool[4], seed: 6, aiLevel: tier.roundAiLevels[1] },
    { ...pool[5], seed: 7, aiLevel: tier.roundAiLevels[2] },
    { ...boss,    seed: 2, aiLevel: tier.roundAiLevels[2] }
  ];

  const rounds = [
    {
      name: TOURNAMENT_ROUND_NAMES[0].full,
      short: TOURNAMENT_ROUND_NAMES[0].short,
      matches: [
        { id: 'qf1', a: humanSeed, b: r1[0], winnerId: null, scoreText: '' },
        { id: 'qf2', a: r1[1],     b: r1[2], winnerId: null, scoreText: '' },
        { id: 'qf3', a: r1[3],     b: r1[4], winnerId: null, scoreText: '' },
        { id: 'qf4', a: r1[5],     b: r1[6], winnerId: null, scoreText: '' }
      ]
    },
    {
      name: TOURNAMENT_ROUND_NAMES[1].full,
      short: TOURNAMENT_ROUND_NAMES[1].short,
      matches: [
        { id: 'sf1', a: null, b: null, winnerId: null, scoreText: '' },
        { id: 'sf2', a: null, b: null, winnerId: null, scoreText: '' }
      ]
    },
    {
      name: TOURNAMENT_ROUND_NAMES[2].full,
      short: TOURNAMENT_ROUND_NAMES[2].short,
      matches: [
        { id: 'gf1', a: null, b: null, winnerId: null, scoreText: '' }
      ]
    }
  ];

  return {
    tierId: tier.id,
    tierName: tier.name,
    tierIcon: tier.icon,
    multiplierLabel: tier.multiplierLabel,
    modeId,
    roundIndex: 0, // 0=八強, 1=四強, 2=總決賽
    roundName: TOURNAMENT_ROUND_NAMES[0].short,
    status: 'active', // 'active' | 'between_rounds' | 'champion' | 'eliminated'
    playerId,
    playerName,
    earnedBonusPts: 0,
    lastRoundBonusPts: 0,
    placementLabel: '八強出賽中',
    currentOpponent: { ...r1[0], aiLevel: tier.roundAiLevels[0] },
    rounds
  };
}

/**
 * 結算玩家剛打完的錦標賽輪次，同時模擬另一半區 AI 對決、推進賽程並計算巨額段位加分！
 */
export function resolveTournamentRound(tournament, playerWon) {
  if (!tournament || tournament.status === 'champion' || tournament.status === 'eliminated') {
    return { bonusPts: 0, isChampion: false, isEliminated: false, placementLabel: tournament?.placementLabel || '', nextOpponent: null };
  }

  const tier = TOURNAMENT_TIERS[tournament.tierId] || TOURNAMENT_TIERS.masters;
  const rIdx = tournament.roundIndex;
  const round = tournament.rounds[rIdx];
  if (!round) return { bonusPts: 0, isChampion: false, isEliminated: false, placementLabel: '', nextOpponent: null };

  // 1. 寫入玩家本輪勝負
  const myMatch = round.matches[0];
  const winnerPlayer = playerWon ? myMatch.a : myMatch.b;
  myMatch.winnerId = winnerPlayer.id;
  myMatch.scoreText = playerWon ? 'WIN' : 'LOSE';

  // 2. 模擬同輪其餘 AI 對決（種子順位高者勝率略高，讓衛冕球王有很高機會殺進總決賽！）
  for (let i = 1; i < round.matches.length; i++) {
    const m = round.matches[i];
    if (!m.a || !m.b) continue;
    const aFav = (m.a.seed || 5) < (m.b.seed || 5) ? 0.68 : 0.32;
    const bossBias = m.b.id === 'rival_boss' ? 0.14 : (m.a.id === 'rival_boss' ? 0.86 : aFav);
    const aWins = Math.random() < bossBias;
    m.winnerId = aWins ? m.a.id : m.b.id;
    m.scoreText = aWins ? '晉級' : '晉級';
  }

  // 3. 填入下一輪對陣表
  if (rIdx + 1 < tournament.rounds.length) {
    const nextMatches = tournament.rounds[rIdx + 1].matches;
    for (let i = 0; i < nextMatches.length; i++) {
      const mA = round.matches[i * 2];
      const mB = round.matches[i * 2 + 1];
      const winA = mA ? (mA.winnerId === mA.a?.id ? mA.a : mA.b) : null;
      const winB = mB ? (mB.winnerId === mB.a?.id ? mB.a : mB.b) : null;
      nextMatches[i].a = winA;
      nextMatches[i].b = winB;
    }
  }

  let bonusPts = 0;
  let isChampion = false;
  let isEliminated = false;
  let nextOpponent = null;

  if (!playerWon) {
    isEliminated = true;
    bonusPts = tier.consolationByRound[rIdx] || 30;
    const placeMap = ['八強止步', '四強殿軍 🥉', '錦標賽亞軍 🥈'];
    tournament.placementLabel = placeMap[rIdx] || '八強止步';
    tournament.status = 'eliminated';
    tournament.lastRoundBonusPts = bonusPts;
    tournament.earnedBonusPts += bonusPts;
  } else if (rIdx >= tournament.rounds.length - 1) {
    isChampion = true;
    bonusPts = tier.roundBonus + tier.championBonus;
    tournament.placementLabel = `👑 ${tier.name} 總冠軍！`;
    tournament.status = 'champion';
    tournament.lastRoundBonusPts = bonusPts;
    tournament.earnedBonusPts += bonusPts;
  } else {
    bonusPts = tier.roundBonus;
    tournament.roundIndex = rIdx + 1;
    tournament.roundName = TOURNAMENT_ROUND_NAMES[tournament.roundIndex].short;
    tournament.status = 'between_rounds';
    tournament.placementLabel = rIdx === 0 ? '晉級四強！' : '挺進總決賽！';
    tournament.lastRoundBonusPts = bonusPts;
    tournament.earnedBonusPts += bonusPts;
    const nextMatch = tournament.rounds[tournament.roundIndex].matches[0];
    const oppRaw = nextMatch.b || CLUB_RIVALS[6];
    nextOpponent = { ...oppRaw, aiLevel: tier.roundAiLevels[tournament.roundIndex] || 'master' };
    tournament.currentOpponent = nextOpponent;
  }

  return {
    bonusPts,
    isChampion,
    isEliminated,
    placementLabel: tournament.placementLabel,
    nextOpponent
  };
}
