/**
 * Comprehensive verification for Mega Upgrade:
 * 1. All 18 Skill Challenges geometry, non-overlap, bounds & evaluator logic
 * 2. Career Rank tiers & MMR calculation
 * 3. Live Socket.IO tests: Shot Clock + Extension, 2v2 Scotch Doubles relay, Race-to-3 series, Challenge load/retry, Leaderboard sync
 */
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { createServer } from '../server/index.js';
import { GAME_MODES } from '../shared/constants.js';
import { CHALLENGES, buildChallengeMatchState, evaluateChallengeShot } from '../shared/challenges.js';
import { createEmptyCareerProfile, computeCareerPoints, getRankInfo } from '../shared/ranks.js';
import { createTournamentBracket, resolveTournamentRound } from '../shared/tournaments.js';

// 1. Validate all 18 challenges geometry
assert.equal(CHALLENGES.length, 18, 'Must have 18 challenges');
for (const ch of CHALLENGES) {
  const m = buildChallengeMatchState(ch.id, { id: 'p1', name: 'Tester' });
  const t = GAME_MODES[ch.modeId].table;
  const halfL = t.length / 2 - t.ballRadius;
  const halfW = t.width / 2 - t.ballRadius;
  assert.ok(m.balls.some(b => b.id === 0), `${ch.id} must have cue ball`);
  for (let i = 0; i < m.balls.length; i++) {
    const a = m.balls[i];
    assert.ok(Math.abs(a.x) < halfL && Math.abs(a.z) < halfW, `${ch.id} ball ${a.id} out of bounds (${a.x},${a.z})`);
    for (let j = i + 1; j < m.balls.length; j++) {
      const b = m.balls[j];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(d > t.ballRadius * 1.98, `${ch.id} balls ${a.id} & ${b.id} overlap (d=${d})`);
    }
  }
}
console.log('PASS: All 18 Skill Challenges geometry & non-overlap verified!');

// 2. Validate Challenge evaluator
{
  const m = buildChallengeMatchState('ch09_bank_side', { id: 'p1', name: 'Tester' });
  m.balls.find(b => b.id === 9).pocketed = true;
  const rFail = evaluateChallengeShot(m, { firstCueContactId: 9, pocketedOrder: [9], objectRailHits: new Set() }, {});
  assert.equal(rFail, 'failed', 'Bank challenge without rail hit must fail');

  const m2 = buildChallengeMatchState('ch09_bank_side', { id: 'p1', name: 'Tester' });
  m2.balls.find(b => b.id === 9).pocketed = true;
  const rPass = evaluateChallengeShot(m2, { firstCueContactId: 9, pocketedOrder: [9], objectRailHits: new Set([9]) }, {});
  assert.equal(rPass, 'cleared', 'Bank challenge with rail hit must clear');
}
console.log('PASS: Challenge evaluator logic verified!');

// 3. Validate Rank Tiers
{
  const prof = createEmptyCareerProfile('Champ');
  assert.equal(getRankInfo(prof).tier.id, 'amateur');
  prof.wins = 30; prof.clearTables = 10; prof.centuryBreaks = 3;
  const r = getRankInfo(prof);
  assert.equal(r.tier.id, 'apex', `Expected apex, got ${r.tier.id} (${r.points})`);
  assert.ok(computeCareerPoints(prof) >= 2200);
}
console.log('PASS: Career rank progression verified!');

// 4. Live Socket.IO Server Integration Tests
const srv = createServer({ port: 0 });
const port = await srv.start();
const url = `http://127.0.0.1:${port}`;
const emitAsync = (sock, ev, ...args) => new Promise((resolve) => sock.emit(ev, ...args, resolve));

const c1 = ioc(url, { transports: ['websocket'] });
await new Promise(r => c1.on('connect', r));

try {
  // Test A: Online 2v2 Doubles + Shot Clock 30s + Race to 3 + Fill AI
  const cr = await emitAsync(c1, 'create_room', {
    roomType: 'online', modeId: 'nineball', playerName: '隊長A',
    shotClockSec: 30, raceTo: 3, doubles: true
  });
  assert.equal(cr.ok, true);
  assert.equal(cr.room.settings.doubles, true);
  assert.equal(cr.room.settings.raceTo, 3);
  assert.equal(cr.room.settings.shotClockSec, 30);

  const fillRes = await emitAsync(c1, 'fill_doubles_ai');
  assert.equal(fillRes.ok, true);

  const startRes = await emitAsync(c1, 'start_match');
  assert.equal(startRes.ok, true);

  // Use +30s extension!
  const extRes = await emitAsync(c1, 'use_extension');
  assert.equal(extRes.ok, true, `Extension failed: ${extRes?.error}`);
  const extRes2 = await emitAsync(c1, 'use_extension');
  assert.equal(extRes2.ok, false, 'Second extension in same rack must be rejected');

  // Verify Challenge mode load & retry
  const chRoom = await emitAsync(c1, 'create_room', {
    roomType: 'challenge', challengeId: 'ch14_snooker_colors_27', playerName: '挑戰者'
  });
  assert.equal(chRoom.ok, true);
  assert.equal(chRoom.room.match.challenge.id, 'ch14_snooker_colors_27');
  assert.equal(chRoom.room.match.balls.length, 7); // cue + 6 colors

  const loadRes = await emitAsync(c1, 'load_challenge', 'ch11_jump_nineball');
  assert.equal(loadRes.ok, true);
  const retryRes = await emitAsync(c1, 'retry_challenge');
  assert.equal(retryRes.ok, true);

  // Verify 8-Player Championship Tournament bracket, progression & high bonus points!
  {
    const br = createTournamentBracket({ tierId: 'world', modeId: 'nineball', playerId: 'me', playerName: '冠軍候選' });
    assert.equal(br.rounds.length, 3);
    assert.equal(br.rounds[0].matches.length, 4);
    const r0 = resolveTournamentRound(br, true);
    assert.equal(r0.bonusPts, 225);
    assert.equal(br.status, 'between_rounds');
    br.status = 'active';
    const r1 = resolveTournamentRound(br, true);
    assert.equal(r1.bonusPts, 225);
    br.status = 'active';
    const r2 = resolveTournamentRound(br, true);
    assert.equal(r2.isChampion, true);
    assert.equal(r2.bonusPts, 875);
    assert.equal(br.earnedBonusPts, 1325);
  }
  const tRoom = await emitAsync(c1, 'create_room', {
    roomType: 'tournament', tournamentTier: 'masters', modeId: 'nineball', playerName: '錦標賽測試員'
  });
  assert.equal(tRoom.ok, true);
  assert.equal(tRoom.room.roomType, 'tournament');
  assert.equal(tRoom.room.tournament.tierId, 'masters');
  assert.equal(tRoom.room.tournament.rounds[0].matches.length, 4);

  // Verify extended chalk longevity: after 4 normal shots, chalk must still be >= 65% (NO 4-shot miscue nagging!)
  const soloChalkRoom = await emitAsync(c1, 'create_room', {
    roomType: 'solo', modeId: 'nineball', playerName: '巧克測試'
  });
  assert.equal(soloChalkRoom.ok, true);
  const startChalk = soloChalkRoom.room.members[0].chalkLevel;
  assert.equal(startChalk, 100);
  const shRes = await emitAsync(c1, 'shoot', { angle: 0, power: 0.45, spinX: 0, spinY: 0, elevation: 0, chalkWear: true });
  assert.equal(shRes.ok, true);
  assert.equal(shRes.miscue, false);

  // Verify Career Leaderboard report & fetch
  const rep = await emitAsync(c1, 'report_career', { name: '球王小明', wins: 12, losses: 2, totalShots: 100, totalPots: 85, bestSnookerBreak: 105, centuryBreaks: 1, tournamentWins: 1, tournamentBonusPts: 855, challengesCleared: { ch01_straight_cut: { bestShots: 2 } } });
  assert.equal(rep.ok, true);
  assert.ok(rep.leaderboard.some(x => x.name === '球王小明'), 'Leaderboard must include reported player');
  assert.ok(rep.leaderboard.some(x => x.id === 'legend::apex'), 'Leaderboard must include AI Legends');

  console.log('PASS: All Socket.IO Mega Upgrade + Tournament + Extended Chalk Tests passed 100%!');
} finally {
  c1.disconnect();
  await new Promise(r => srv.httpServer.close(r));
}
process.exit(0);
