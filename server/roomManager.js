/**
 * 多人房間管理器與權威物理模擬排程
 * 負責：開房／進房、大廳座位與擂台輪換、單人練習與本機雙人、即時瞄準同步、權威物理運算與聊天互動
 */
import {
  GAME_MODES,
  PHYSICS_PARAMS,
  CUE_SKINS,
  HAT_STYLES,
  CHARACTER_IDS,
  POCKET_LABELS,
  clampAvatarPosition,
  getDefaultAvatarPose
} from '../shared/constants.js';
import {
  applyCueShot,
  areBallsMoving,
  advanceFrame,
  findAvailableSpot,
  isValidCuePlacement
} from '../shared/physics.js';
import {
  createMatchState,
  capturePreShotSnapshot,
  resolveShot,
  getTargetHint,
  getSnookerTelemetry,
  isPlayerOnEightBall
} from '../shared/rules.js';
import {
  TOURNAMENT_TIERS,
  createTournamentBracket,
  resolveTournamentRound
} from '../shared/tournaments.js';
import {
  CHALLENGES,
  buildChallengeMatchState,
  evaluateChallengeShot,
  getChallengeById
} from '../shared/challenges.js';
import {
  AI_LEGEND_PROFILES,
  computeCareerPoints,
  getRankInfo
} from '../shared/ranks.js';
import {
  AI_LEVELS,
  chooseAICuePlacement,
  chooseAISnookerFoulDecision,
  chooseAINineBallPushDecision,
  computeAIShot
} from './aiEngine.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function sanitizeName(name, fallback = '球友') {
  const clean = String(name || '').trim().slice(0, 14);
  return clean || fallback;
}

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketToRoom = new Map();
    this.leaderboard = new Map();
    for (const legend of AI_LEGEND_PROFILES) {
      this.leaderboard.set(legend.id, { ...legend, rank: getRankInfo(legend.points) });
    }
  }

  /**
   * 線上同步玩家生涯數據至俱樂部即時排行榜（並更新房內段位徽章）
   */
  reportCareerProfile(socket, profile = {}) {
    if (!profile || typeof profile !== 'object') return { ok: false };
    const name = sanitizeName(profile.name, '球手');
    const key = `player::${name.toLowerCase()}`;
    const pts = computeCareerPoints(profile);
    const rank = getRankInfo(pts);
    const entry = {
      id: key,
      socketId: socket.id,
      name,
      isAI: false,
      wins: Math.max(0, Number(profile.wins) || 0),
      losses: Math.max(0, Number(profile.losses) || 0),
      totalShots: Math.max(0, Number(profile.totalShots) || 0),
      totalPots: Math.max(0, Number(profile.totalPots) || 0),
      bestSnookerBreak: Math.max(0, Number(profile.bestSnookerBreak) || 0),
      clearTables: Math.max(0, Number(profile.clearTables) || 0),
      challengesCount: Object.keys(profile.challengesCleared || {}).length,
      points: pts,
      rank
    };
    this.leaderboard.set(key, entry);

    const room = this.getRoomBySocket(socket);
    if (room) {
      const m = room.members.find(x => x.id === socket.id);
      if (m) {
        m.rankBadge = `${rank.tier.icon} ${rank.tier.name}`;
        m.rankPoints = pts;
      }
    }
    return { ok: true, leaderboard: this.getLeaderboard() };
  }

  getLeaderboard() {
    return Array.from(this.leaderboard.values())
      .sort((a, b) => (b.points - a.points) || (b.wins - a.wins))
      .slice(0, 24);
  }

  /**
   * 建立新房間
   * @param {object} socket
   * @param {object} opts { playerName, modeId, roomType, aimGuide, shotClockSec, raceTo, doubles, challengeId }
   */
  createRoom(socket, opts = {}) {
    this.leaveCurrentRoom(socket);

    const code = generateRoomCode(this.rooms);
    const roomType = ['online', 'solo', 'local2p', 'vs_ai', 'challenge', 'tournament'].includes(opts.roomType) ? opts.roomType : 'online';
    const challengeDef = roomType === 'challenge' ? getChallengeById(opts.challengeId) : null;
    const tournamentTier = TOURNAMENT_TIERS[opts.tournamentTier] ? opts.tournamentTier : 'masters';
    const modeId = challengeDef ? challengeDef.modeId : (GAME_MODES[opts.modeId] ? opts.modeId : 'nineball');
    const aiLevel = roomType === 'tournament'
      ? (TOURNAMENT_TIERS[tournamentTier].roundAiLevels[0] || 'pro')
      : (AI_LEVELS[opts.aiLevel] ? opts.aiLevel : 'pro');
    const aimGuide = ['full', 'short', 'off'].includes(opts.aimGuide) ? opts.aimGuide : 'full';
    const shotClockSec = (roomType === 'solo' || roomType === 'challenge')
      ? 0
      : ([0, 30, 45].includes(Number(opts.shotClockSec)) ? Number(opts.shotClockSec) : 0);
    const raceTo = (roomType === 'solo' || roomType === 'challenge' || roomType === 'tournament')
      ? 1
      : ([1, 3, 5, 7].includes(Number(opts.raceTo)) ? Number(opts.raceTo) : 1);
    const doubles = (roomType !== 'solo' && roomType !== 'challenge' && roomType !== 'tournament') && Boolean(opts.doubles);
    const playerName = sanitizeName(opts.playerName, '房主');

    const validCharId = CHARACTER_IDS.includes(opts.characterId)
      ? opts.characterId
      : (opts.bodyType === 'female' ? 'sophia' : 'james');

    const hostMember = {
      id: socket.id,
      name: playerName,
      wins: 0,
      role: 'player', // 'player' | 'spectator'
      team: 'A',
      connected: true,
      colorIndex: Number.isInteger(opts.colorIndex) ? opts.colorIndex % 6 : 0,
      hatStyle: HAT_STYLES[opts.hatStyle] ? opts.hatStyle : 'none',
      glasses: opts.glasses === 'noir' ? 'noir' : 'off',
      cueSkin: CUE_SKINS[opts.cueSkin] ? opts.cueSkin : 'classic',
      characterId: validCharId,
      bodyType: (validCharId === 'sophia' || validCharId === 'olivia') ? 'female' : 'male',
      chalkLevel: 100,
      rankBadge: opts.rankBadge || '🥉 業餘新手',
      avatar: getDefaultAvatarPose(0, modeId)
    };

    const room = {
      code,
      roomType,
      tournament: null,
      isPublic: roomType === 'online' ? (opts.isPublic !== false) : false,
      aiLevel,
      hostId: socket.id,
      settings: {
        modeId,
        aimGuide,
        aiLevel,
        callPocket8: opts.callPocket8 !== false,
        shotClockSec,
        raceTo,
        doubles,
        challengeId: challengeDef ? challengeDef.id : null,
        maxPlayers: GAME_MODES[modeId].maxPlayers
      },
      status: 'lobby', // 'lobby' | 'playing'
      members: [hostMember],
      arenaQueue: [socket.id],
      series: {
        raceTo,
        rackNumber: 0,
        scores: {},
        championKey: null,
        championName: null,
        breakerIndex: 0
      },
      shotClock: {
        enabled: false,
        limitSec: shotClockSec,
        remainingSec: shotClockSec,
        deadlineMs: 0,
        paused: true,
        extensionsLeft: {}
      },
      shotClockTimer: null,
      lastClockBroadcastSec: -1,
      match: null,
      simTimer: null,
      aiTimers: [],
      simElapsed: 0,
      shotSummary: null,
      lastShotParams: null,
      preShotSnapshot: null,
      lastReplay: null,
      lastShotHawkEye: null,
      undoStack: [],
      aimState: {
        angle: 0,
        power: 0,
        spinX: 0,
        spinY: 0,
        elevation: 0,
        charging: false
      },
      chat: []
    };

    // 本機雙人模式（支援 1v1 或 2v2 本機四人輪流接力！）
    if (roomType === 'local2p') {
      if (doubles) {
        const names = [sanitizeName(opts.player2Name, '紅隊隊友'), '藍隊 1 號', '藍隊 2 號'];
        const teams = ['A', 'B', 'B'];
        const chars = ['sophia', 'kenji', 'olivia'];
        const cues = ['royal', 'carbon', 'snooker'];
        for (let i = 0; i < 3; i++) {
          const p = {
            id: `${socket.id}::p${i + 2}`,
            name: names[i],
            wins: 0,
            role: 'player',
            team: teams[i],
            isLocalPartner: true,
            ownerSocketId: socket.id,
            connected: true,
            colorIndex: (hostMember.colorIndex + i + 1) % 6,
            characterId: chars[i],
            hatStyle: 'none',
            glasses: 'off',
            cueSkin: cues[i],
            avatar: getDefaultAvatarPose(i + 1, modeId)
          };
          room.members.push(p);
          room.arenaQueue.push(p.id);
        }
      } else {
        const p2Name = sanitizeName(opts.player2Name, '玩家 2');
        const p2Char = hostMember.characterId === 'sophia' ? 'james' : 'sophia';
        const localP2 = {
          id: `${socket.id}::p2`,
          name: p2Name,
          wins: 0,
          role: 'player',
          team: 'B',
          isLocalPartner: true,
          ownerSocketId: socket.id,
          connected: true,
          colorIndex: (hostMember.colorIndex + 1) % 6,
          characterId: p2Char,
          hatStyle: 'none',
          glasses: 'off',
          cueSkin: 'royal',
          avatar: getDefaultAvatarPose(1, modeId)
        };
        room.members.push(localP2);
        room.arenaQueue.push(localP2.id);
      }
    }

    // 人機對戰模式（支援 1v1 AI 或 2v2 雙打：你＋AI 隊友 vs 2 位 AI 對手！）
    if (roomType === 'vs_ai') {
      const aiDef = AI_LEVELS[aiLevel];
      const aiCharMap = { amateur: 'daniel', pro: 'kenji', master: 'sophia', apex: 'marcus' };
      const pickAiChar = aiCharMap[aiLevel] === hostMember.characterId ? 'kenji' : (aiCharMap[aiLevel] || 'kenji');
      const aiHat = aiLevel === 'apex' ? 'fedora' : 'none';
      const aiGlasses = aiLevel === 'apex' ? 'noir' : 'off';
      const aiCue = aiLevel === 'apex' ? 'gold_legend' : (aiLevel === 'master' ? 'carbon' : 'classic');
      if (doubles) {
        const bots = [
          { suffix: 'ai_ally', name: `搭檔 ${aiDef.name}`, team: 'A', charId: 'olivia', hat: 'none', glasses: 'off', cue: 'snooker', slot: 1 },
          { suffix: 'ai_opp1', name: `對手 ${aiDef.name} 1`, team: 'B', charId: pickAiChar, hat: aiHat, glasses: aiGlasses, cue: aiCue, slot: 2 },
          { suffix: 'ai_opp2', name: `對手 ${aiDef.name} 2`, team: 'B', charId: 'daniel', hat: 'none', glasses: 'off', cue: 'carbon', slot: 3 }
        ];
        for (const b of bots) {
          const m = {
            id: `${socket.id}::${b.suffix}`,
            name: b.name,
            wins: 0,
            role: 'player',
            team: b.team,
            isAI: true,
            aiLevel,
            ownerSocketId: socket.id,
            connected: true,
            colorIndex: (hostMember.colorIndex + b.slot) % 6,
            characterId: b.charId,
            hatStyle: b.hat,
            glasses: b.glasses,
            cueSkin: b.cue,
            avatar: getDefaultAvatarPose(b.slot, modeId)
          };
          room.members.push(m);
          room.arenaQueue.push(m.id);
        }
      } else {
        const aiMember = {
          id: `${socket.id}::ai`,
          name: aiDef.name,
          wins: 0,
          role: 'player',
          team: 'B',
          isAI: true,
          aiLevel,
          ownerSocketId: socket.id,
          connected: true,
          colorIndex: (hostMember.colorIndex + 1) % 6,
          characterId: pickAiChar,
          hatStyle: aiHat,
          glasses: aiGlasses,
          cueSkin: aiCue,
          avatar: getDefaultAvatarPose(1, modeId)
        };
        room.members.push(aiMember);
        room.arenaQueue.push(aiMember.id);
      }
    }

    // 🏆 俱樂部 8 強單敗淘汰錦標賽（高倍段位加分！每輪自動換上不同專屬 3D 俱樂部對手！）
    if (roomType === 'tournament') {
      room.tournament = createTournamentBracket({
        tierId: tournamentTier,
        modeId,
        playerId: hostMember.id,
        playerName: hostMember.name,
        playerCharId: hostMember.characterId
      });
      this.spawnTournamentOpponent(room);
    }

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, code);
    socket.join(code);

    if (roomType === 'challenge') {
      this.startChallengeInternal(room, challengeDef.id);
    } else if (roomType === 'solo' || roomType === 'local2p' || roomType === 'vs_ai' || roomType === 'tournament') {
      this.startMatchInternal(room, { resetSeries: true });
    }

    this.broadcastRoomState(room);
    if (room.roomType === 'online') this.broadcastPublicRooms();
    return { ok: true, code, room: this.serializeRoom(room) };
  }

  /**
   * 取得目前所有開放加入／觀戰的線上公開對戰房間清單（🌐 公開大廳！）
   */
  getPublicRooms() {
    const list = [];
    for (const room of this.rooms.values()) {
      if (room.roomType !== 'online' || !room.isPublic) continue;
      const host = room.members.find(m => m.id === room.hostId) || room.members[0];
      const playersCount = room.members.filter(m => m.role === 'player').length;
      const spectatorsCount = room.members.filter(m => m.role === 'spectator').length;
      list.push({
        code: room.code,
        modeId: room.settings.modeId,
        modeName: GAME_MODES[room.settings.modeId]?.shortName || room.settings.modeId,
        hostName: host?.name || '房主',
        playersCount,
        maxPlayers: room.settings.doubles ? 4 : (room.settings.maxPlayers || 2),
        spectatorsCount,
        status: room.status,
        doubles: Boolean(room.settings.doubles),
        raceTo: room.settings.raceTo || 1,
        shotClockSec: room.settings.shotClockSec || 0
      });
    }
    return list;
  }

  broadcastPublicRooms() {
    this.io.emit('public_rooms_update', this.getPublicRooms());
  }

  /**
   * 透過房號加入線上房間
   */
  joinRoom(socket, { code, playerName, asSpectator = false, hatStyle = 'none', glasses = 'off', cueSkin = 'classic', characterId = 'james', bodyType = 'male', colorIndex = null } = {}) {
    const normalized = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(normalized);
    if (!room) {
      return { ok: false, error: `找不到房間代碼「${normalized}」，請確認房號是否正確。` };
    }
    if (room.roomType !== 'online') {
      return { ok: false, error: '此房間為本機／單人練習房，不開放外部加入。' };
    }

    this.leaveCurrentRoom(socket);

    const activePlayerCount = room.members.filter(m => m.role === 'player').length;
    const role = (asSpectator || activePlayerCount >= room.settings.maxPlayers)
      ? 'spectator'
      : 'player';

    const slotIdx = room.members.length;
    const countA = room.members.filter(m => m.role === 'player' && m.team === 'A').length;
    const countB = room.members.filter(m => m.role === 'player' && m.team === 'B').length;
    const validCharId = CHARACTER_IDS.includes(characterId)
      ? characterId
      : (bodyType === 'female' ? 'sophia' : CHARACTER_IDS[slotIdx % 5]);
    const member = {
      id: socket.id,
      name: sanitizeName(playerName, `球友${slotIdx + 1}`),
      wins: 0,
      role,
      team: countA <= countB ? 'A' : 'B',
      connected: true,
      colorIndex: Number.isInteger(colorIndex) ? colorIndex % 6 : slotIdx % 6,
      hatStyle: HAT_STYLES[hatStyle] ? hatStyle : 'none',
      glasses: glasses === 'noir' ? 'noir' : 'off',
      cueSkin: CUE_SKINS[cueSkin] ? cueSkin : 'classic',
      characterId: validCharId,
      bodyType: (validCharId === 'sophia' || validCharId === 'olivia') ? 'female' : 'male',
      chalkLevel: 100,
      rankBadge: '🥉 業餘新手',
      avatar: getDefaultAvatarPose(slotIdx, room.settings.modeId)
    };

    room.members.push(member);
    if (role === 'player') {
      room.arenaQueue.push(member.id);
    }

    this.socketToRoom.set(socket.id, room.code);
    socket.join(room.code);

    this.pushSystemChat(room, `${member.name} 加入了房間（${role === 'player' ? '參賽席' : '觀戰席'}）。`);
    this.broadcastRoomState(room);
    if (room.roomType === 'online') this.broadcastPublicRooms();
    return { ok: true, code: room.code, room: this.serializeRoom(room) };
  }

  /**
   * 離開目前房間
   */
  leaveCurrentRoom(socket) {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;

    const room = this.rooms.get(code);
    this.socketToRoom.delete(socket.id);
    socket.leave(code);
    if (!room) return;

    const leaving = room.members.find(m => m.id === socket.id);
    // 移除自己與本機夥伴／AI 對手
    room.members = room.members.filter(m => m.id !== socket.id && m.ownerSocketId !== socket.id);
    room.arenaQueue = room.arenaQueue.filter(id => room.members.some(m => m.id === id));

    if (room.members.length === 0 || !room.members.some(m => !m.isAI && !m.isLocalPartner)) {
      this.stopSimulation(room);
      this.stopShotClock(room);
      this.rooms.delete(code);
      if (room.roomType === 'online') this.broadcastPublicRooms();
      return;
    }

    if (room.hostId === socket.id) {
      const nextHuman = room.members.find(m => !m.isAI && !m.isLocalPartner) || room.members[0];
      room.hostId = nextHuman.id;
      this.pushSystemChat(room, `房主已轉交給 ${nextHuman.name}。`);
    }

    if (leaving) {
      this.pushSystemChat(room, `${leaving.name} 離開了房間。`);
    }

    // 若對局中有場上參賽者離開，妥善結束或調整回合
    if (room.status === 'playing' && room.match) {
      const stillActive = room.match.players.some(p => p.id === socket.id);
      if (stillActive) {
        this.stopSimulation(room);
        const remainingPlayers = room.match.players.filter(p => p.id !== socket.id);
        if (remainingPlayers.length === 0) {
          room.status = 'lobby';
          room.match = null;
        } else if (remainingPlayers.length === 1 && room.roomType === 'online') {
          room.match.phase = 'frame_over';
          room.match.winnerId = remainingPlayers[0].id;
          room.match.lastEvent = `${leaving?.name || '對手'} 已離線，由 ${remainingPlayers[0].name} 獲勝！`;
          room.match.lastEventType = 'win';
        } else {
          // 九號球多人局：移除離線者繼續打
          room.match.players = remainingPlayers;
          room.match.currentTurnIndex = room.match.currentTurnIndex % remainingPlayers.length;
          room.match.phase = 'aiming';
          room.match.lastEvent = `${leaving?.name || '玩家'} 已離線，繼續由 ${remainingPlayers[room.match.currentTurnIndex].name} 擊球。`;
        }
      }
    }

    this.broadcastRoomState(room);
    this.scheduleAITurnIfNeeded(room);
  }

  /**
   * 房主修改房間設定（模式、輔助線等）
   */
  updateSettings(socket, patch = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false, error: '尚未加入房間' };
    if (room.hostId !== socket.id) return { ok: false, error: '只有房主可以修改設定' };

    if (patch.modeId && GAME_MODES[patch.modeId]) {
      room.settings.modeId = patch.modeId;
      room.settings.maxPlayers = GAME_MODES[patch.modeId].maxPlayers;
      // 切換不同尺寸球桌（如換司諾克大桌）時重新校正所有玩家站位避免被新球桌包住
      for (const m of room.members) {
        if (m.avatar) {
          const clamped = clampAvatarPosition(m.avatar.x, m.avatar.z, patch.modeId);
          m.avatar.x = clamped.x;
          m.avatar.z = clamped.z;
        }
      }
    }
    if (patch.aimGuide && ['full', 'short', 'off'].includes(patch.aimGuide)) {
      room.settings.aimGuide = patch.aimGuide;
    }
    if (typeof patch.callPocket8 === 'boolean') {
      room.settings.callPocket8 = patch.callPocket8;
      if (room.match) room.match.callPocket8 = patch.callPocket8;
    }
    if ('shotClockSec' in patch && [0, 30, 45].includes(Number(patch.shotClockSec))) {
      room.settings.shotClockSec = Number(patch.shotClockSec);
      room.shotClock.limitSec = room.settings.shotClockSec;
    }
    if ('raceTo' in patch && [1, 3, 5, 7].includes(Number(patch.raceTo))) {
      room.settings.raceTo = Number(patch.raceTo);
      if (room.series) room.series.raceTo = room.settings.raceTo;
    }
    if (typeof patch.doubles === 'boolean') {
      room.settings.doubles = patch.doubles;
      if (!patch.doubles) {
        // 切回單打時移除大廳補位 AI
        room.members = room.members.filter(m => !m.isLobbyFillAI);
        room.arenaQueue = room.arenaQueue.filter(id => room.members.some(m => m.id === id));
      }
    }

    // 若為單人練習或本機雙人，切換模式可直接開新局
    if (room.roomType !== 'online' && patch.modeId) {
      this.startMatchInternal(room, { resetSeries: true });
    }

    this.broadcastRoomState(room);
    if (room.roomType === 'online') this.broadcastPublicRooms();
    return { ok: true };
  }

  /**
   * 線上大廳 2v2 雙打切換隊伍（紅金隊 A ↔ 藍銀隊 B）
   */
  switchTeam(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.status !== 'lobby') return { ok: false, error: '只可在大廳換隊' };
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return { ok: false };
    member.team = member.team === 'A' ? 'B' : 'A';
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 線上大廳 2v2 雙打：房主一鍵以 AI 補齊至 2v2 滿編 4 人（或再點一次清除 AI 補位）
   */
  fillDoublesAI(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') {
      return { ok: false, error: '只有房主可在大廳調整 AI 補位' };
    }
    const existingFill = room.members.filter(m => m.isLobbyFillAI);
    if (existingFill.length > 0) {
      room.members = room.members.filter(m => !m.isLobbyFillAI);
      room.arenaQueue = room.arenaQueue.filter(id => room.members.some(m => m.id === id));
      this.pushSystemChat(room, '已移除大廳補位 AI 隊員。');
      this.broadcastRoomState(room);
      return { ok: true };
    }

    room.settings.doubles = true;
    const teamA = room.members.filter(m => m.role === 'player' && m.team === 'A');
    const teamB = room.members.filter(m => m.role === 'player' && m.team === 'B');
    const needed = [];
    for (let i = teamA.length; i < 2; i++) needed.push('A');
    for (let i = teamB.length; i < 2; i++) needed.push('B');
    const aiLevel = room.settings.aiLevel || 'pro';
    const aiDef = AI_LEVELS[aiLevel] || AI_LEVELS.pro;
    const hats = ['fedora', 'tophat', 'flatcap'];
    const cues = ['classic', 'royal', 'carbon'];

    needed.forEach((team, idx) => {
      const slot = room.members.length;
      const bot = {
        id: `lobby_ai::${Date.now()}_${idx}`,
        name: `${team === 'A' ? '紅隊' : '藍隊'} ${aiDef.name}`,
        wins: 0,
        role: 'player',
        team,
        isAI: true,
        isLobbyFillAI: true,
        aiLevel,
        connected: true,
        colorIndex: slot % 6,
        hatStyle: hats[slot % hats.length],
        cueSkin: cues[slot % cues.length],
        avatar: getDefaultAvatarPose(slot, room.settings.modeId)
      };
      room.members.push(bot);
      room.arenaQueue.push(bot.id);
    });

    this.pushSystemChat(room, '🤖 已自動補齊 2v2 雙打陣容，隨時可以開局！');
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 切換參賽／觀戰席位
   */
  toggleRole(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.roomType !== 'online') return { ok: false, error: '無法切換席位' };
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return { ok: false, error: '找不到玩家' };

    if (room.status === 'playing' && room.match?.players.some(p => p.id === socket.id) && room.match.phase !== 'frame_over') {
      return { ok: false, error: '對局進行中無法離席，請等待本局結束。' };
    }

    if (member.role === 'player') {
      member.role = 'spectator';
      room.arenaQueue = room.arenaQueue.filter(id => id !== member.id);
    } else {
      const activeCount = room.members.filter(m => m.role === 'player').length;
      if (activeCount >= room.settings.maxPlayers) {
        return { ok: false, error: '參賽席位已滿' };
      }
      member.role = 'player';
      if (!room.arenaQueue.includes(member.id)) room.arenaQueue.push(member.id);
    }

    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 取得目前實際該出桿的個人成員（支援 2v2 雙打輪流制與一般 1v1／多人輪流！）
   */
  getActiveShooter(room) {
    const match = room?.match;
    if (!match) return null;
    const slot = match.players[match.currentTurnIndex];
    if (!slot) return null;
    if (slot.roster && slot.roster.length > 0) {
      return slot.roster[slot.activeSubIndex % slot.roster.length];
    }
    return slot;
  }

  /**
   * 開始對局／下一局（房主操作；若系列賽已決出冠軍則自動開新系列賽！）
   */
  startMatch(socket, opts = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false, error: '尚未加入房間' };
    if (room.hostId !== socket.id) return { ok: false, error: '只有房主可以開始球局' };

    if (room.roomType === 'challenge') {
      this.startChallengeInternal(room, opts.challengeId || room.settings.challengeId);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    const players = room.members.filter(m => m.role === 'player');
    if (players.length === 0) {
      return { ok: false, error: '至少需要 1 位參賽者才能開局' };
    }

    if (room.settings.doubles && room.roomType === 'online') {
      const teamA = players.filter(m => m.team === 'A');
      const teamB = players.filter(m => m.team === 'B');
      if (teamA.length === 0 || teamB.length === 0) {
        return { ok: false, error: '2v2 雙打模式需要紅金隊 (A) 與藍銀隊 (B) 雙方至少各有 1 名選手（可點擊「🤖 AI 補齊」）！' };
      }
    }

    const needReset = Boolean(opts.resetSeries || room.status === 'lobby' || room.series?.championKey);
    this.startMatchInternal(room, { resetSeries: needReset });
    this.broadcastRoomState(room);
    if (room.roomType === 'online') this.broadcastPublicRooms();
    return { ok: true };
  }

  /**
   * 🎯 載入或重試指定殘局挑戰關卡（18 關特技訓練）
   */
  startChallengeInternal(room, challengeId) {
    this.stopSimulation(room);
    this.stopShotClock(room);
    const ch = getChallengeById(challengeId);
    room.settings.challengeId = ch.id;
    room.settings.modeId = ch.modeId;
    room.settings.shotClockSec = 0;
    room.settings.raceTo = 1;
    room.settings.doubles = false;

    const host = room.members[0];
    for (const m of room.members) m.chalkLevel = 100;
    room.match = buildChallengeMatchState(ch.id, { id: host.id, name: host.name });
    room.status = 'playing';
    room.undoStack = [];
    room.lastReplay = null;
    room.lastShotHawkEye = null;
    room.aimState = { angle: 0, power: 0, spinX: 0, spinY: 0, elevation: 0, charging: false };
  }

  loadChallenge(socket, challengeId) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.roomType !== 'challenge') return { ok: false, error: '不在殘局挑戰模式中' };
    this.startChallengeInternal(room, challengeId);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  retryChallenge(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.roomType !== 'challenge') return { ok: false, error: '不在殘局挑戰模式中' };
    this.startChallengeInternal(room, room.settings.challengeId);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  startMatchInternal(room, { resetSeries = false } = {}) {
    this.stopSimulation(room);
    this.stopShotClock(room);

    const mode = GAME_MODES[room.settings.modeId] || GAME_MODES.nineball;
    const seatPlayers = room.members.filter(m => m.role === 'player');

    // 同步 arenaQueue，確保只包含目前參賽者
    const seatIds = new Set(seatPlayers.map(p => p.id));
    room.arenaQueue = room.arenaQueue.filter(id => seatIds.has(id));
    for (const p of seatPlayers) {
      if (!room.arenaQueue.includes(p.id)) room.arenaQueue.push(p.id);
    }

    // 決定本局上場選手／2v2 雙打隊伍
    let activePlayers;
    let isDoublesMatch = false;
    if (room.settings.doubles && room.roomType !== 'solo') {
      const teamA = seatPlayers.filter(m => m.team === 'A').slice(0, 2);
      const teamB = seatPlayers.filter(m => m.team === 'B').slice(0, 2);
      if (teamA.length >= 1 && teamB.length >= 1) {
        isDoublesMatch = true;
        activePlayers = [
          {
            id: 'team_A',
            name: '🔴 紅金隊 (A)',
            team: 'A',
            roster: teamA.map(m => ({ id: m.id, name: m.name })),
            activeSubIndex: 0
          },
          {
            id: 'team_B',
            name: '🔵 藍銀隊 (B)',
            team: 'B',
            roster: teamB.map(m => ({ id: m.id, name: m.name })),
            activeSubIndex: 0
          }
        ];
      }
    }

    if (!isDoublesMatch) {
      if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length >= 2) {
        const p1 = seatPlayers.find(p => p.id === room.arenaQueue[0]);
        const p2 = seatPlayers.find(p => p.id === room.arenaQueue[1]);
        activePlayers = [p1, p2].filter(Boolean);
      } else {
        activePlayers = room.arenaQueue
          .map(id => seatPlayers.find(p => p.id === id))
          .filter(Boolean);
      }
    }

    // 初始化或推進多局搶勝系列賽狀態（Race to 1 / 3 / 5 / 7）
    const raceTo = room.roomType === 'solo' ? 1 : (room.settings.raceTo || 1);
    if (resetSeries || !room.series || room.series.championKey || room.series.raceTo !== raceTo) {
      const initScores = {};
      for (const p of activePlayers) initScores[p.id] = 0;
      room.series = {
        raceTo,
        rackNumber: 0,
        scores: initScores,
        championKey: null,
        championName: null,
        breakerIndex: 0
      };
    } else {
      for (const p of activePlayers) {
        if (typeof room.series.scores[p.id] !== 'number') room.series.scores[p.id] = 0;
      }
    }
    room.series.rackNumber += 1;

    room.match = createMatchState(room.settings.modeId, activePlayers, {
      callPocket8: room.settings.callPocket8
    });
    // 保留 2v2 隊伍資訊於 match.players 上
    if (isDoublesMatch) {
      room.match.doubles = true;
      room.match.players = activePlayers.map(p => ({ ...p, roster: p.roster.map(r => ({ ...r })) }));
    } else {
      room.match.doubles = false;
    }

    // 多局搶勝輪流開球（交替開球公平競技！）
    const startIdx = (raceTo > 1 && activePlayers.length >= 2)
      ? ((room.series.rackNumber - 1) % activePlayers.length)
      : 0;
    room.match.currentTurnIndex = startIdx;
    room.match.isSeriesOver = false;
    room.match.phase = 'aiming';
    room.status = 'playing';
    room.undoStack = [];
    room.lastReplay = null;
    room.lastShotHawkEye = null;
    for (const m of room.members) m.chalkLevel = 100;
    room.aimState = { angle: 0, power: 0, spinX: 0, spinY: 0, elevation: 0, charging: false };

    // 重置本局 Shot Clock 加時次數（每方每局各 1 次 +30s 特權！）
    const extMap = {};
    for (const p of room.match.players) extMap[p.id] = 1;
    room.shotClock = {
      enabled: room.settings.shotClockSec > 0 && room.roomType !== 'solo',
      limitSec: room.settings.shotClockSec || 0,
      remainingSec: room.settings.shotClockSec || 0,
      deadlineMs: 0,
      paused: true,
      extensionsLeft: extMap
    };

    const activeShooter = this.getActiveShooter(room);
    const racePrefix = raceTo > 1 ? `【搶 ${raceTo} 局 · 第 ${room.series.rackNumber} 局】` : '';
    const doublesTag = isDoublesMatch ? '👥 2v2 雙打輪流制 · ' : '';
    room.match.lastEvent = `${racePrefix}${doublesTag}${mode.name} — 由 ${activeShooter.name} 開球（可按 B 調整開球線內母球位置）。`;
    room.match.lastEventType = 'info';

    this.startShotClockForCurrentTurn(room);
    this.scheduleAITurnIfNeeded(room);
  }

  /**
   * 🔥 限時出桿計時器（Shot Clock：30s / 45s ＋ 每局 1 次 +30s 加時特權）
   */
  startShotClockForCurrentTurn(room) {
    this.stopShotClock(room);
    if (!room?.match || !room.shotClock?.enabled) return;
    if (room.match.phase !== 'aiming' && room.match.phase !== 'placing') return;

    const limit = room.shotClock.limitSec || 30;
    room.shotClock.remainingSec = limit;
    room.shotClock.deadlineMs = Date.now() + limit * 1000;
    room.shotClock.paused = false;
    room.lastClockBroadcastSec = limit;

    this.emitShotClock(room);

    room.shotClockTimer = setInterval(() => {
      if (!room.match || room.shotClock.paused || (room.match.phase !== 'aiming' && room.match.phase !== 'placing')) {
        this.stopShotClock(room);
        return;
      }
      const remMs = Math.max(0, room.shotClock.deadlineMs - Date.now());
      const remSec = Math.ceil(remMs / 1000);
      room.shotClock.remainingSec = remSec;

      if (remSec !== room.lastClockBroadcastSec) {
        room.lastClockBroadcastSec = remSec;
        this.emitShotClock(room);
      }

      if (remMs <= 0) {
        this.stopShotClock(room);
        this.handleShotClockTimeout(room);
      }
    }, 220);
  }

  stopShotClock(room) {
    if (room?.shotClockTimer) {
      clearInterval(room.shotClockTimer);
      room.shotClockTimer = null;
    }
    if (room?.shotClock) {
      room.shotClock.paused = true;
    }
  }

  emitShotClock(room) {
    if (!room?.shotClock) return;
    const curSlot = room.match?.players?.[room.match.currentTurnIndex];
    this.io.to(room.code).emit('shot_clock', {
      enabled: room.shotClock.enabled,
      limitSec: room.shotClock.limitSec,
      remainingSec: room.shotClock.remainingSec,
      paused: room.shotClock.paused,
      activeSlotId: curSlot?.id || null,
      extensionsLeft: room.shotClock.extensionsLeft
    });
  }

  useExtension(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || !room.shotClock?.enabled || room.shotClock.paused) {
      return { ok: false, error: '目前沒有計時中的出桿倒數' };
    }
    if (!this.canControlCurrentTurn(room, socket.id)) {
      return { ok: false, error: '只有目前擊球方可以使用加時特權' };
    }
    const slot = room.match.players[room.match.currentTurnIndex];
    const left = room.shotClock.extensionsLeft[slot.id] || 0;
    if (left <= 0) {
      return { ok: false, error: '本局的「+30 秒加時特權」已經使用過了！' };
    }

    room.shotClock.extensionsLeft[slot.id] = left - 1;
    room.shotClock.deadlineMs += 30000;
    room.shotClock.remainingSec = Math.ceil((room.shotClock.deadlineMs - Date.now()) / 1000);
    room.lastClockBroadcastSec = room.shotClock.remainingSec;

    const shooter = this.getActiveShooter(room);
    this.io.to(room.code).emit('shot_clock_extension', {
      name: shooter?.name || slot.name,
      addedSec: 30
    });
    this.emitShotClock(room);
    return { ok: true };
  }

  handleShotClockTimeout(room) {
    const match = room?.match;
    if (!match || match.phase === 'simulating' || match.phase === 'frame_over') return;
    this.clearAITimers(room);

    const shooterSlot = match.players[match.currentTurnIndex];
    const shooter = this.getActiveShooter(room);
    const nextIdx = (match.currentTurnIndex + 1) % match.players.length;
    const nextSlot = match.players[nextIdx];

    if (match.doubles && shooterSlot?.roster?.length) {
      shooterSlot.activeSubIndex = (shooterSlot.activeSubIndex + 1) % shooterSlot.roster.length;
    }

    if (match.modeId.startsWith('snooker')) {
      if (nextSlot.id !== shooterSlot.id) {
        match.scores[nextSlot.id] = (match.scores[nextSlot.id] || 0) + 4;
      }
      match.breaks[shooterSlot.id] = 0;
      match.currentTurnIndex = nextIdx;
      match.ballInHand = false;
      match.phase = 'aiming';
      match.lastEvent = `⏰ ${shooter.name} 出桿超時犯規！${nextSlot.name} 獲得 +4 分並輪換球權！`;
      match.lastEventType = 'foul';
    } else {
      if (match.modeId === 'nineball') {
        match.consecutiveFouls[shooterSlot.id] = (match.consecutiveFouls[shooterSlot.id] || 0) + 1;
        if (match.players.length === 2 && match.consecutiveFouls[shooterSlot.id] >= 3) {
          match.phase = 'frame_over';
          match.winnerId = nextSlot.id;
          match.loserId = shooterSlot.id;
          match.lastEvent = `⏰ ${shooter.name} 超時達成連犯 3 次！由 ${nextSlot.name} 獲勝！🏆`;
          match.lastEventType = 'win';
          this.handleFrameOverSeries(room);
          this.broadcastRoomState(room);
          return;
        }
      }
      match.currentTurnIndex = nextIdx;
      match.ballInHand = true;
      match.placementRestriction = 'anywhere';
      match.phase = 'placing';
      match.lastEvent = `⏰ ${shooter.name} 出桿超時犯規！換 ${nextSlot.name} 獲得全場自由球！`;
      match.lastEventType = 'foul';
    }

    this.startShotClockForCurrentTurn(room);
    this.broadcastRoomState(room);
    this.scheduleAITurnIfNeeded(room);
  }

  /**
   * 檢查某 socket 是否有權控制目前回合玩家（支援 2v2 雙打與本機多人）
   */
  canControlCurrentTurn(room, socketId) {
    if (!room.match) return false;
    const active = this.getActiveShooter(room);
    if (!active) return false;
    if (active.id === socketId) return true;
    const member = room.members.find(m => m.id === active.id);
    return Boolean(member && member.isLocalPartner && member.ownerSocketId === socketId);
  }

  /**
   * 切換進入／離開擺放母球模式（自由球、開球階段，或單人練習隨時自由練球擺位！）
   */
  setPlacingMode(socket, enabled) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match) return { ok: false };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '還沒輪到你' };
    if (room.match.phase === 'simulating' || room.match.phase === 'frame_over') return { ok: false };

    // 單人練習模式：隨時可按 B 自由擺放母球練習切球／低桿／跳球／翻袋！
    if (room.roomType === 'solo' && enabled && !room.match.ballInHand) {
      room.match.ballInHand = true;
      room.match.placementRestriction = 'anywhere';
    }
    if (!room.match.ballInHand) return { ok: false, error: '目前不是自由球階段' };

    room.match.phase = enabled ? 'placing' : 'aiming';
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 擺放母球（開球區／D 區／全場自由球）
   */
  placeCueBall(socket, { x, z, confirm = true } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match) return { ok: false, error: '不在球局中' };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '還沒輪到你' };
    if (!room.match.ballInHand) return { ok: false, error: '目前不可移動母球' };
    if (room.match.phase === 'simulating' || room.match.phase === 'frame_over') return { ok: false };

    const nx = Number(x);
    const nz = Number(z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) return { ok: false, error: '座標無效' };

    if (!isValidCuePlacement(room.match.balls, room.match.modeId, nx, nz, room.match.placementRestriction)) {
      return { ok: false, error: '母球不可擺放在此位置（超出區域或與其他球重疊）' };
    }

    const cue = room.match.balls.find(b => b.id === 0);
    cue.x = nx;
    cue.z = nz;
    cue.pocketed = false;
    cue.vx = cue.vz = cue.ux = cue.uz = cue.wz = 0;

    if (confirm) {
      room.match.phase = 'aiming';
    }

    this.io.to(room.code).emit('cue_placed', {
      x: cue.x,
      z: cue.z,
      phase: room.match.phase
    });
    return { ok: true };
  }

  /**
   * 同步走動觀察中的玩家 3D 人像位置與視線方向
   */
  updateAvatar(socket, payload = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;

    const clamped = clampAvatarPosition(Number(payload.x), Number(payload.z), room.settings.modeId);
    const yaw = Number.isFinite(Number(payload.yaw)) ? Number(payload.yaw) : (member.avatar?.yaw || 0);
    const pitch = Math.max(-1.1, Math.min(0.65, Number(payload.pitch) || -0.22));
    const eyeY = Math.max(1.08, Math.min(1.66, Number(payload.eyeY) || 1.56));
    const moving = Boolean(payload.moving);

    member.avatar = {
      x: clamped.x,
      z: clamped.z,
      yaw,
      pitch,
      eyeY,
      moving
    };

    socket.to(room.code).emit('avatar_sync', {
      id: member.id,
      ...member.avatar
    });
  }

  /**
   * 玩家自訂外觀（球桿皮膚、禮帽款式、專屬絲帶配色）
   */
  updateAppearance(socket, { cueSkin, hatStyle, glasses, colorIndex, characterId, bodyType } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false };
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return { ok: false };
    if (CUE_SKINS[cueSkin]) member.cueSkin = cueSkin;
    if (HAT_STYLES[hatStyle]) member.hatStyle = hatStyle;
    if (glasses === 'noir' || glasses === 'off') member.glasses = glasses;
    if (CHARACTER_IDS.includes(characterId)) {
      member.characterId = characterId;
      member.bodyType = (characterId === 'sophia' || characterId === 'olivia') ? 'female' : 'male';
    } else if (bodyType === 'male' || bodyType === 'female') {
      member.bodyType = bodyType;
      member.characterId = bodyType === 'female' ? 'sophia' : 'james';
    }
    if (Number.isInteger(colorIndex)) member.colorIndex = ((colorIndex % 6) + 6) % 6;
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 中式黑八指定打 8 號黑球的目標袋口（Call Pocket）
   */
  callPocket(socket, pocketId) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || room.match.modeId !== 'eightball') return { ok: false };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '還沒輪到你' };
    if (!POCKET_LABELS[pocketId]) return { ok: false, error: '無效的袋口' };

    room.match.calledPocketId = pocketId;
    room.match.lastEvent = `${room.match.players[room.match.currentTurnIndex].name} 指定黑八進【${POCKET_LABELS[pocketId]}】！`;
    room.match.lastEventType = 'info';
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 職業司諾克犯規後決策：'play'（繼續打）| 'replay'（Miss 復位讓犯規者重打）| 'freeball'（指定自由球）
   */
  handleSnookerFoulChoice(socket, action) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || !room.match.snookerFoulChoice) return { ok: false };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '只有目前輪到方可以決定' };

    this.applySnookerFoulDecisionInternal(room, action);
    return { ok: true };
  }

  applySnookerFoulDecisionInternal(room, action) {
    const match = room.match;
    const choice = match?.snookerFoulChoice;
    if (!choice) return;

    if (action === 'replay' && choice.canReplay && match.snookerPreFoulSnapshot?.preBalls) {
      const snap = match.snookerPreFoulSnapshot;
      match.balls = snap.preBalls.map(b => ({ ...b, vx: 0, vy: 0, vz: 0, ux: 0, uz: 0, wz: 0, masseAx: 0, masseAz: 0 }));
      match.currentTurnIndex = snap.preTurnIndex;
      match.snookerTarget = snap.preSnookerTarget;
      match.snookerClearance = snap.preSnookerClearance;
      match.ballInHand = false;
      match.phase = 'aiming';
      match.snookerFoulChoice = null;
      match.snookerPreFoulSnapshot = null;
      match.lastEvent = `要求 Miss 復位重打！所有球已還原，由 ${choice.offenderName} 重新擊球。`;
      match.lastEventType = 'info';
      this.broadcastRoomState(room);
      this.scheduleAITurnIfNeeded(room);
      return;
    }

    if (action === 'freeball' && choice.canFreeBall) {
      match.snookerFreeBallActive = true;
      match.snookerFoulChoice = null;
      match.snookerPreFoulSnapshot = null;
      match.lastEvent = '已宣告【自由球 Free Ball】！本桿可擊打任一彩球代替紅球（+1 分）。';
      match.lastEventType = 'good';
      this.broadcastRoomState(room);
      return;
    }

    // 預設：繼續擊球
    match.snookerFoulChoice = null;
    match.snookerPreFoulSnapshot = null;
    this.broadcastRoomState(room);
  }

  /**
   * 美式九號球合法開球後宣告推球（Push-Out）切換
   */
  declareNineBallPush(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || room.match.modeId !== 'nineball') return { ok: false };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '還沒輪到你' };
    if (!room.match.nineBallPushAvailable || room.match.phase !== 'aiming') {
      return { ok: false, error: '只有合法開球後的下一桿可使用推球（Push-Out）' };
    }
    room.match.nineBallPushActive = !room.match.nineBallPushActive;
    const shooter = room.match.players[room.match.currentTurnIndex];
    room.match.lastEvent = room.match.nineBallPushActive
      ? `${shooter.name} 宣告【推球 Push-Out】！可將母球推至任意位置，對手隨後決定是否接打。`
      : `${shooter.name} 取消推球宣告，恢復正常擊球。`;
    room.match.lastEventType = 'info';
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 美式九號球對手推球後的決策：'play'（接打）| 'pass'（讓推球方打）
   */
  handleNineBallPushChoice(socket, action) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || !room.match.nineBallPushChoice) return { ok: false };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '只有目前輪到方可以決定' };
    this.applyNineBallPushChoiceInternal(room, action);
    return { ok: true };
  }

  applyNineBallPushChoiceInternal(room, action) {
    const match = room.match;
    const choice = match?.nineBallPushChoice;
    if (!choice) return;
    match.nineBallPushChoice = null;

    if (action === 'pass') {
      const pusherIdx = match.players.findIndex(p => p.id === choice.pusherId);
      if (pusherIdx >= 0) {
        match.currentTurnIndex = pusherIdx;
      }
      match.lastEvent = `對手選擇【讓回球權】！由 ${choice.pusherName} 親自處理剛才推球的球局。`;
      match.lastEventType = 'info';
      this.broadcastRoomState(room);
      this.scheduleAITurnIfNeeded(room);
      return;
    }

    match.lastEvent = `${match.players[match.currentTurnIndex].name} 選擇【直接接打】！`;
    match.lastEventType = 'info';
    this.broadcastRoomState(room);
  }

  /**
   * 請求回放上一桿慢動作
   */
  requestReplay(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.lastReplay) return { ok: false, error: '尚無可重播的擊球紀錄' };
    socket.emit('shot_replay', room.lastReplay);
    return { ok: true };
  }

  /**
   * 同步當前擊球者的瞄準角度、仰角與拉桿力道（給房間其他玩家即時觀看）
   */
  updateAim(socket, payload = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || room.match.phase !== 'aiming') return;
    if (!this.canControlCurrentTurn(room, socket.id)) return;

    room.aimState = {
      angle: Number(payload.angle) || 0,
      power: Math.max(0, Math.min(1, Number(payload.power) || 0)),
      spinX: Math.max(-1, Math.min(1, Number(payload.spinX) || 0)),
      spinY: Math.max(-1, Math.min(1, Number(payload.spinY) || 0)),
      elevation: Math.max(0, Math.min(1, Number(payload.elevation) || 0)),
      charging: Boolean(payload.charging)
    };

    socket.to(room.code).emit('aim_sync', room.aimState);
  }

  /**
   * 執行擊球！啟動權威物理模擬循環（支援仰角跳球與大弧線扎桿）
   */
  shoot(socket, { angle, power, spinX = 0, spinY = 0, elevation = 0, chalkWear = false } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match) return { ok: false, error: '不在球局中' };
    if (!this.canControlCurrentTurn(room, socket.id)) return { ok: false, error: '還沒輪到你擊球' };
    if (room.match.phase !== 'aiming' && room.match.phase !== 'placing') {
      return { ok: false, error: '目前無法出桿' };
    }

    // 中式黑八報袋檢查：若開啟打黑八報袋且尚未指定袋口，貼心提醒先點選袋口
    const shooter = room.match.players[room.match.currentTurnIndex];
    if (room.match.modeId === 'eightball' && room.match.callPocket8 &&
        isPlayerOnEightBall(room.match, shooter.id) && !room.match.calledPocketId) {
      return { ok: false, error: '請先點選你要打進 8 號黑球的目標袋口！' };
    }

    const a = Number(angle);
    const p = Math.max(0.02, Math.min(1, Number(power) || 0.2));
    const sx = Math.max(-1, Math.min(1, Number(spinX) || 0));
    const sy = Math.max(-1, Math.min(1, Number(spinY) || 0));
    const el = Math.max(0, Math.min(1, Number(elevation) || 0));
    if (!Number.isFinite(a)) return { ok: false, error: '角度無效' };

    return this.executeShotInternal(room, a, p, sx, sy, el, { chalkWear: Boolean(chalkWear), isHuman: true });
  }

  /**
   * 內部共用擊球執行（人類玩家與 AI 電腦共用同一套權威物理與事件廣播！支援真實巧克耗損與 3D 鷹眼軌跡採樣！）
   */
  executeShotInternal(room, a, p, sx = 0, sy = 0, el = 0, meta = {}) {
    const cue = room.match?.balls?.find(b => b.id === 0);
    if (!cue || cue.pocketed) return { ok: false, error: '母球尚未擺放' };

    this.clearAITimers(room);
    this.stopShotClock(room);
    room.match.snookerFoulChoice = null;

    if (room.roomType === 'solo') {
      room.undoStack.push(structuredClone(room.match));
      if (room.undoStack.length > 15) room.undoStack.shift();
    }

    const activeShooter = this.getActiveShooter(room) || room.match.players[room.match.currentTurnIndex];
    const activeMember = room.members.find(m => m.id === activeShooter?.id);

    // 🧱 真實巧克耗損與滑桿（Miscue）物理機制（加長耐久：滿巧克可安心打 12–16 桿！僅抓力 < 15% 又打大塞時才可能滑桿）
    let finalAngle = a;
    let finalPower = p;
    let finalSpinX = sx;
    let finalSpinY = sy;
    let isMiscue = false;
    if (meta.isHuman && activeMember) {
      const curChalk = activeMember.chalkLevel ?? 100;
      const spinMag = Math.hypot(sx, sy);
      if (meta.chalkWear && curChalk < 15 && spinMag > 0.68) {
        isMiscue = true;
        finalPower = Math.max(0.08, p * 0.42);
        finalAngle = a + (Math.random() - 0.5) * 0.24;
        finalSpinX = sx * 0.25;
        finalSpinY = sy * 0.25;
      }
      const wear = Math.max(4, Math.round(4 + spinMag * 4.5 + p * 1.8));
      activeMember.chalkLevel = Math.max(0, curChalk - wear);
    }

    room.lastShotParams = { angle: finalAngle, power: finalPower, spinX: finalSpinX, spinY: finalSpinY, elevation: el, miscue: isMiscue };
    room.preShotSnapshot = capturePreShotSnapshot(room.match);
    room.shotSummary = {
      firstCueContactId: null,
      pocketedOrder: [],
      pocketedMap: {},
      railsAfterContact: new Set(),
      railsTotal: new Set(),
      objectRailHits: new Set(),
      jumpedOver: false
    };

    room.currentReplayFrames = [
      room.match.balls.map(b => ({ id: b.id, x: b.x, y: b.y || 0, z: b.z, pocketed: b.pocketed }))
    ];
    room.currentReplayMeta = {
      modeId: room.match.modeId,
      shooterName: activeShooter.name,
      angle: finalAngle
    };
    // 🔬 3D 鷹眼軌跡紀錄器（記錄母球＋第一顆撞擊目標球行進軌跡與吃庫反彈點）
    room.currentHawkEye = {
      modeId: room.match.modeId,
      cuePath: [{ x: Number(cue.x.toFixed(3)), y: Number((cue.y || 0).toFixed(3)), z: Number(cue.z.toFixed(3)) }],
      objId: null,
      objPath: [],
      contactPoint: null,
      railPoints: []
    };

    room.match.phase = 'simulating';
    room.match.ballInHand = false;
    room.aimState = { angle: finalAngle, power: 0, spinX: finalSpinX, spinY: finalSpinY, elevation: el, charging: false };

    const wasBreakShot = Boolean(room.match.isBreakShot);
    applyCueShot(cue, finalAngle, finalPower, finalSpinX, finalSpinY, el);
    const launchSpeedMs = Math.hypot(cue.vx || 0, cue.vz || 0);
    // 真實世界職業開球測速（換算成真實 9 呎球桌 km/h：最大力 ~38.5 km/h！）
    const breakSpeedKmh = wasBreakShot ? Number((launchSpeedMs * 5.65).toFixed(1)) : 0;

    this.io.to(room.code).emit('shot_fired', {
      shooterId: activeShooter.id,
      angle: finalAngle,
      power: finalPower,
      spinX: finalSpinX,
      spinY: finalSpinY,
      elevation: el,
      breakSpeedKmh,
      wasBreakShot,
      miscue: isMiscue,
      chalkLevel: activeMember?.chalkLevel ?? 100
    });

    this.startSimulationLoop(room);
    return { ok: true, miscue: isMiscue };
  }

  /**
   * 檢查目前回合是否輪到 AI 電腦，並以擬真節奏演出：擺自由球 → 轉向瞄準 → 拉桿蓄力 → 出桿！
   */
  scheduleAITurnIfNeeded(room) {
    this.clearAITimers(room);
    if (!room || !room.match) return;
    if (room.match.phase === 'frame_over' || room.match.phase === 'simulating') return;

    const currentSlot = room.match.players[room.match.currentTurnIndex];
    const activeShooter = this.getActiveShooter(room);
    const member = room.members.find(m => m.id === activeShooter?.id);
    if (!member || !member.isAI) return;
    const ruleActorId = currentSlot.id; // 在規則狀態中記分/球組歸屬該隊伍或該玩家 ID

    const aiLevel = member.aiLevel || room.aiLevel || 'pro';
    const addTimer = (fn, ms) => {
      const id = setTimeout(() => {
        room.aiTimers = room.aiTimers.filter(t => t !== id);
        if (!room.match || room.match.phase === 'frame_over') return;
        fn();
      }, ms);
      room.aiTimers.push(id);
    };

    const runAimAndShoot = () => {
      if (!room.match || room.match.phase === 'simulating' || room.match.phase === 'frame_over') return;

      // 司諾克犯規後，AI 智慧決定要「繼續打 / Miss 重打 / 自由球」
      if (room.match.snookerFoulChoice && room.match.snookerFoulChoice.deciderId === ruleActorId) {
        const decision = chooseAISnookerFoulDecision(room.match, ruleActorId, aiLevel);
        this.applySnookerFoulDecisionInternal(room, decision);
        if (decision === 'replay') return; // 已交回給犯規者重打
      }

      // 美式九號球對手推球（Push-Out）後，AI 智慧決定「自己接打」或「讓回去給對手處理！」
      if (room.match.nineBallPushChoice && room.match.nineBallPushChoice.deciderId === ruleActorId) {
        const decision = chooseAINineBallPushDecision(room.match, ruleActorId, aiLevel);
        this.applyNineBallPushChoiceInternal(room, decision);
        if (decision === 'pass') return;
      }

      const shot = computeAIShot(room.match, ruleActorId, aiLevel);

      // 中式黑八報袋：若打 8 號黑球則自動公開指定袋口，讓玩家看見袋口金環亮起！
      if (room.match.modeId === 'eightball' && room.match.callPocket8 &&
          isPlayerOnEightBall(room.match, ruleActorId) && shot.calledPocketId) {
        room.match.calledPocketId = shot.calledPocketId;
        this.broadcastRoomState(room);
      }

      // 步驟 1：AI 轉向對準目標線（含跳球／弧線仰角）
      room.aimState = {
        angle: shot.angle,
        power: 0,
        spinX: shot.spinX,
        spinY: shot.spinY,
        elevation: shot.elevation || 0,
        charging: false
      };
      this.io.to(room.code).emit('aim_sync', room.aimState);

      // 步驟 2：平滑拉桿蓄力
      const steps = 6;
      const startChargeMs = 680;
      const chargeDurMs = 540;
      for (let s = 1; s <= steps; s++) {
        addTimer(() => {
          const frac = s / steps;
          room.aimState = {
            angle: shot.angle,
            power: shot.power * frac,
            spinX: shot.spinX,
            spinY: shot.spinY,
            elevation: shot.elevation || 0,
            charging: true
          };
          this.io.to(room.code).emit('aim_sync', room.aimState);
        }, startChargeMs + Math.round((chargeDurMs * s) / steps));
      }

      // 步驟 3：蓄力完畢，正式出桿！
      addTimer(() => {
        if (!room.match || room.match.phase !== 'aiming') return;
        this.executeShotInternal(room, shot.angle, shot.power, shot.spinX, shot.spinY, shot.elevation || 0);
      }, startChargeMs + chargeDurMs + 140);
    };

    // 若輪到 AI 且擁有自由球，先挑選最佳位置擺放母球
    if (room.match.ballInHand && (room.match.phase === 'placing' || room.match.isBreakShot)) {
      addTimer(() => {
        if (!room.match || room.match.phase === 'frame_over') return;
        const pos = chooseAICuePlacement(room.match, ruleActorId, aiLevel);
        const cue = room.match.balls.find(b => b.id === 0);
        if (cue) {
          cue.x = pos.x;
          cue.z = pos.z;
          cue.pocketed = false;
          cue.vx = cue.vz = cue.ux = cue.uz = cue.wz = 0;
        }
        room.match.phase = 'aiming';
        this.io.to(room.code).emit('cue_placed', { x: pos.x, z: pos.z, phase: 'aiming' });
        addTimer(runAimAndShoot, 420);
      }, 650);
    } else {
      addTimer(runAimAndShoot, 550);
    }
  }

  clearAITimers(room) {
    if (!room?.aiTimers) return;
    for (const id of room.aiTimers) clearTimeout(id);
    room.aiTimers = [];
  }

  /**
   * 伺服器端 60Hz 推進物理（內部 240Hz 子步）並以 30Hz 推送平滑快照
   */
  startSimulationLoop(room) {
    this.stopSimulation(room);
    room.simElapsed = 0;
    let tickCount = 0;

    let accAudio = { maxBallHit: 0, maxRailHit: 0, pocketed: [] };

    const TICK_MS = 1000 / 60;
    const TICK_DT = 1 / 60;

    room.simTimer = setInterval(() => {
      if (!room.match) {
        this.stopSimulation(room);
        return;
      }

      const ev = advanceFrame(room.match.balls, room.match.modeId, TICK_DT, room.shotSummary);
      room.simElapsed += TICK_DT;
      tickCount += 1;

      if (ev.maxBallHit > accAudio.maxBallHit) accAudio.maxBallHit = ev.maxBallHit;
      if (ev.maxRailHit > accAudio.maxRailHit) accAudio.maxRailHit = ev.maxRailHit;
      if (ev.pocketed.length > 0) accAudio.pocketed.push(...ev.pocketed);

      const moving = areBallsMoving(room.match.balls);
      const timedOut = room.simElapsed >= PHYSICS_PARAMS.MAX_SIM_SECONDS;

      // 以全 60Hz 高頻推送平滑快照（搭配前端 120Hz/144Hz/240Hz 速度預測推演，高更新率螢幕徹底絲滑！）；慢動作重播維持 30Hz 錄製
      if (true) {
        const snapBalls = room.match.balls.map(b => ({
          id: b.id,
          x: b.x,
          y: b.y || 0,
          z: b.z,
          vx: b.vx,
          vy: b.vy || 0,
          vz: b.vz,
          ux: b.ux,
          uz: b.uz,
          wz: b.wz,
          pocketed: b.pocketed,
          pocketId: b.pocketId
        }));
        if ((tickCount % 2 === 0 || !moving || timedOut) && room.currentReplayFrames && room.currentReplayFrames.length < 220) {
          room.currentReplayFrames.push(
            snapBalls.map(b => ({ id: b.id, x: b.x, y: b.y, z: b.z, pocketed: b.pocketed }))
          );
        }
        // 🔬 3D 鷹眼軌跡採樣（每 3 幀或停球時取點，精準畫出母球與首撞目標球走位曲線＋吃庫點！）
        if (room.currentHawkEye && (tickCount % 3 === 0 || ev.maxRailHit > 0.1 || !moving || timedOut)) {
          const hk = room.currentHawkEye;
          const cb = snapBalls.find(b => b.id === 0);
          if (cb && !cb.pocketed && hk.cuePath.length < 65) {
            const last = hk.cuePath[hk.cuePath.length - 1];
            if (!last || Math.hypot(cb.x - last.x, cb.z - last.z) > 0.032) {
              hk.cuePath.push({ x: Number(cb.x.toFixed(3)), y: Number((cb.y || 0).toFixed(3)), z: Number(cb.z.toFixed(3)) });
            }
            if (ev.maxRailHit > 0.18 && hk.railPoints.length < 10) {
              hk.railPoints.push({ x: Number(cb.x.toFixed(3)), z: Number(cb.z.toFixed(3)) });
            }
          }
          const fid = room.shotSummary?.firstCueContactId;
          if (fid !== null && fid !== undefined) {
            if (hk.objId === null) {
              hk.objId = fid;
              if (cb) hk.contactPoint = { x: Number(cb.x.toFixed(3)), z: Number(cb.z.toFixed(3)) };
            }
            const ob = snapBalls.find(b => b.id === hk.objId);
            if (ob && hk.objPath.length < 65) {
              const lastO = hk.objPath[hk.objPath.length - 1];
              if (!lastO || Math.hypot(ob.x - lastO.x, ob.z - lastO.z) > 0.032) {
                hk.objPath.push({ x: Number(ob.x.toFixed(3)), y: Number((ob.y || 0).toFixed(3)), z: Number(ob.z.toFixed(3)) });
              }
            }
          }
        }
        this.io.to(room.code).emit('physics_frame', {
          balls: snapBalls,
          audio: accAudio
        });
        accAudio = { maxBallHit: 0, maxRailHit: 0, pocketed: [] };
      }

      if (!moving || timedOut) {
        // 強制歸零殘留極微小速度
        for (const b of room.match.balls) {
          b.vx = b.vz = b.ux = b.uz = b.wz = 0;
        }
        this.stopSimulation(room);
        this.finishShot(room);
      }
    }, TICK_MS);
  }

  stopSimulation(room) {
    if (room.simTimer) {
      clearInterval(room.simTimer);
      room.simTimer = null;
    }
    this.clearAITimers(room);
  }

  finishShot(room) {
    if (!room.match) return;

    const preSlotIdx = room.match.currentTurnIndex;
    const preSlot = room.match.players[preSlotIdx];
    const preActive = this.getActiveShooter(room) || preSlot;
    const summary = room.shotSummary || {};
    const shotParams = room.lastShotParams || {};

    if (room.roomType === 'challenge') {
      evaluateChallengeShot(room.match, summary, shotParams);
    } else {
      resolveShot(room.match, summary, room.preShotSnapshot);
      // 👥 2v2 Scotch Doubles 輪流接力：剛剛出桿的那一隊，下一桿自動換另一位隊友上陣（就算進球連打也換隊友接棒！）
      if (room.match.doubles && room.match.phase !== 'frame_over' && preSlot?.roster?.length > 1) {
        preSlot.activeSubIndex = (preSlot.activeSubIndex + 1) % preSlot.roster.length;
        if (room.match.currentTurnIndex === preSlotIdx) {
          const nextTeammate = this.getActiveShooter(room);
          room.match.lastEvent = `${room.match.lastEvent}（👥 隊友接力 → 輪到 ${nextTeammate.name}！）`;
        }
      }
    }

    // 推送單桿生涯遙測事件（給前端精確累計進球率、翻袋、跳球、弧線、解球、單桿破百與殘局通關！）
    const objPotted = (summary.pocketedOrder || []).filter(id => id !== 0);
    const legalPot = objPotted.length > 0 && room.match.lastEventType !== 'foul';
    const isBank = legalPot && Boolean(summary.objectRailHits && objPotted.some(id => summary.objectRailHits.has(id)));
    const isJump = legalPot && Boolean(summary.jumpedOver);
    const isMasse = legalPot && (shotParams.elevation || 0) >= 0.30 && Math.abs(shotParams.spinX || 0) >= 0.25;
    const isEscape = room.match.lastEventType !== 'foul' && summary.firstCueContactId !== null && (summary.railsTotal?.size || 0) >= 1 && !legalPot;
    const curBreak = room.match.breaks?.[preSlot?.id] || 0;
    const curStreak = room.match.potStreaks?.[preSlot?.id] || 0;

    this.io.to(room.code).emit('career_shot', {
      shooterId: preActive?.id,
      slotId: preSlot?.id,
      modeId: room.match.modeId,
      roomType: room.roomType,
      doubles: Boolean(room.match.doubles),
      madePot: legalPot,
      isBank,
      isJump,
      isMasse,
      isEscape,
      snookerBreak: curBreak,
      potStreak: curStreak,
      frameOver: room.match.phase === 'frame_over',
      winnerId: room.match.winnerId,
      challengeId: room.match.challenge?.id || null,
      challengeResult: room.match.challenge?.result || null,
      challengeShots: room.match.challenge?.shotsUsed || 0,
      clearTable: room.match.phase === 'frame_over' && room.match.winnerId === preSlot?.id && (
        (room.match.modeId === 'nineball' && curStreak >= 4) ||
        (room.match.modeId === 'eightball' && curStreak >= 5) ||
        (room.match.modeId.startsWith('snooker') && curBreak >= 45)
      )
    });

    // 儲存本桿慢動作重播（只在最後一顆絕殺致勝球贏得本局時才自動推播慢動作，中途絕不打斷！）
    if (room.currentReplayFrames && room.currentReplayFrames.length > 6) {
      const isFinalWinningShot = Boolean(room.match.phase === 'frame_over' && room.match.winnerId && room.match.lastShotHighlight);
      room.lastReplay = {
        ...room.currentReplayMeta,
        highlight: isFinalWinningShot,
        pottedIds: objPotted,
        frames: room.currentReplayFrames
      };
      if (isFinalWinningShot) {
        this.io.to(room.code).emit('shot_replay', room.lastReplay);
      }
    }
    room.currentReplayFrames = null;
    if (room.currentHawkEye && room.currentHawkEye.cuePath.length >= 2) {
      room.lastShotHawkEye = room.currentHawkEye;
    }
    room.currentHawkEye = null;

    if (room.match.phase === 'frame_over') {
      this.stopShotClock(room);
      this.handleFrameOverSeries(room);
    } else {
      this.startShotClockForCurrentTurn(room);
    }

    this.broadcastRoomState(room);
    this.scheduleAITurnIfNeeded(room);
  }

  /**
   * 結算單局勝場、2v2 全隊勝場、擂台排隊輪換，以及多局搶勝系列賽（Race to 3 / 5 / 7）奪冠判定！
   */
  handleFrameOverSeries(room) {
    const match = room.match;
    if (!match || !match.winnerId || room.roomType === 'challenge') return;

    if (match.doubles) {
      const winSlot = match.players.find(p => p.id === match.winnerId);
      if (winSlot?.roster) {
        for (const r of winSlot.roster) {
          const m = room.members.find(x => x.id === r.id);
          if (m) m.wins += 1;
        }
      }
    } else {
      const winner = room.members.find(m => m.id === match.winnerId);
      if (winner) winner.wins += 1;

      const mode = GAME_MODES[match.modeId];
      if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length > 2 && match.loserId) {
        room.arenaQueue = room.arenaQueue.filter(id => id !== match.loserId);
        room.arenaQueue.push(match.loserId);
        room.arenaQueue = [
          match.winnerId,
          ...room.arenaQueue.filter(id => id !== match.winnerId)
        ];
      } else if (mode.multiplayerStyle === 'rotation' && room.arenaQueue.length >= 2) {
        room.arenaQueue = [
          match.winnerId,
          ...room.arenaQueue.filter(id => id !== match.winnerId)
        ];
      }
    }

    if (room.roomType === 'tournament' && room.tournament && room.tournament.status === 'active') {
      const playerWon = match.winnerId === room.hostId;
      const res = resolveTournamentRound(room.tournament, playerWon);
      if (res.isChampion) {
        match.isSeriesOver = true;
        match.lastEvent = `👑 恭喜奪冠！${room.tournament.playerName} 稱霸【${room.tournament.tierName}】狂拿 +${res.bonusPts} 額外積分！🏆`;
      } else if (res.isEliminated) {
        match.isSeriesOver = true;
        match.lastEvent = `🏁 錦標賽結束（${res.placementLabel}），仍獲得 +${res.bonusPts} 參賽獎勵積分！`;
      } else {
        match.isSeriesOver = false;
        match.lastEvent = `🔥 晉級成功（${res.placementLabel}）！獲得 +${res.bonusPts} 錦標賽加分，下一輪迎戰 ${res.nextOpponent?.name || '強敵'}！`;
      }
      this.io.to(room.code).emit('tournament_update', {
        tournament: room.tournament,
        roundResult: {
          ...res,
          playerWon
        }
      });
    } else if (room.series) {
      room.series.scores[match.winnerId] = (room.series.scores[match.winnerId] || 0) + 1;
      const winSlot = match.players.find(p => p.id === match.winnerId);
      if (room.series.scores[match.winnerId] >= room.series.raceTo) {
        room.series.championKey = match.winnerId;
        room.series.championName = winSlot?.name || '冠軍';
        match.isSeriesOver = true;
        if (room.series.raceTo > 1) {
          match.lastEvent = `👑 錦標賽總冠軍誕生！${room.series.championName} 率先搶下 ${room.series.raceTo} 勝奪冠！🏆`;
        }
      } else {
        match.isSeriesOver = false;
      }
    }
  }

  /**
   * 🏆 為錦標賽當前輪次部署對應的俱樂部 3D 對手（自動避開玩家造型、帶入專屬球桿與難度！）
   */
  spawnTournamentOpponent(room) {
    if (!room?.tournament?.currentOpponent) return;
    const host = room.members.find(m => m.id === room.hostId) || room.members[0];
    const opp = room.tournament.currentOpponent;
    // 移除上一輪 AI 對手
    room.members = room.members.filter(m => !m.isAI);
    const safeChar = opp.characterId === host?.characterId
      ? (opp.characterId === 'marcus' ? 'daniel' : 'marcus')
      : opp.characterId;
    const aiMember = {
      id: `${room.hostId}::t_ai_${room.tournament.roundIndex}`,
      name: opp.name,
      wins: 0,
      role: 'player',
      team: 'B',
      isAI: true,
      aiLevel: opp.aiLevel || 'pro',
      ownerSocketId: room.hostId,
      connected: true,
      colorIndex: opp.colorIndex ?? 1,
      characterId: safeChar || 'marcus',
      hatStyle: opp.hatStyle || 'none',
      glasses: opp.glasses || 'off',
      cueSkin: opp.cueSkin || 'royal',
      avatar: getDefaultAvatarPose(1, room.settings.modeId)
    };
    room.aiLevel = aiMember.aiLevel;
    room.settings.aiLevel = aiMember.aiLevel;
    room.members.push(aiMember);
    room.arenaQueue = [host.id, aiMember.id];
  }

  /**
   * 🏆 錦標賽晉級後點選「出戰下一輪」：載入下一輪對手並立刻開打！
   */
  advanceTournamentNextMatch(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.roomType !== 'tournament' || !room.tournament) {
      return { ok: false, error: '目前不在錦標賽中' };
    }
    if (room.tournament.status !== 'between_rounds') {
      return { ok: false, error: '本場錦標賽尚未進入下一輪或已結束' };
    }
    room.tournament.status = 'active';
    this.spawnTournamentOpponent(room);
    this.startMatchInternal(room, { resetSeries: true });
    this.broadcastRoomState(room);
    return { ok: true, tournament: room.tournament };
  }

  /**
   * 單人練習：復位回上一桿球型
   */
  undoShot(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || room.roomType !== 'solo' || !room.match) {
      return { ok: false, error: '只有單人練習模式可使用復位上一桿功能' };
    }
    if (room.undoStack.length === 0) {
      return { ok: false, error: '沒有可復位的上一桿紀錄' };
    }
    this.stopSimulation(room);
    room.match = room.undoStack.pop();
    room.match.phase = 'aiming';
    room.match.lastEvent = '已復位回上一桿球型，再試一次！';
    room.match.lastEventType = 'info';
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 認輸本局（適用於司諾克超分認輸或中式黑八重開）
   */
  concedeFrame(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match || room.match.phase === 'frame_over') {
      return { ok: false, error: '目前沒有進行中的球局' };
    }

    const activePlayer = room.match.players.find(p =>
      p.id === socket.id || (p.roster && p.roster.some(r => r.id === socket.id))
    ) || (room.roomType === 'local2p' ? room.match.players[room.match.currentTurnIndex] : null);
    if (!activePlayer) return { ok: false, error: '只有場上參賽者可以認輸' };

    this.stopSimulation(room);
    this.stopShotClock(room);

    if (room.roomType === 'challenge') {
      this.startChallengeInternal(room, room.settings.challengeId);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    if (room.match.players.length === 1) {
      this.startMatchInternal(room);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    const opponent = room.match.players.find(p => p.id !== activePlayer.id);
    room.match.phase = 'frame_over';
    room.match.winnerId = opponent.id;
    room.match.loserId = activePlayer.id;
    room.match.lastEvent = `${activePlayer.name} 選擇認輸本局，由 ${opponent.name} 獲勝！🏆`;
    room.match.lastEventType = 'win';

    this.handleFrameOverSeries(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 返回大廳（房主可隨時結束並回大廳換模式）
   */
  returnToLobby(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false };
    if (room.hostId !== socket.id) return { ok: false, error: '只有房主可以返回大廳' };
    this.stopSimulation(room);
    this.stopShotClock(room);
    room.status = 'lobby';
    room.match = null;
    this.broadcastRoomState(room);
    return { ok: true };
  }

  /**
   * 房間文字聊天與表情
   */
  sendChat(socket, text) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    const clean = String(text || '').trim().slice(0, 120);
    if (!clean || !member) return;

    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: member.name,
      senderId: member.id,
      text: clean,
      system: false,
      ts: Date.now()
    };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();

    this.io.to(room.code).emit('chat_message', msg);
  }

  /**
   * 趣味丟巧克粉（純視覺互動，絕不影響球局物理）
   */
  tossChalk(socket, { targetX = 0, targetZ = 0 } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room || !room.match) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;
    this.io.to(room.code).emit('chalk_toss', {
      sender: member.name,
      targetX: Math.max(-2, Math.min(2, Number(targetX) || 0)),
      targetZ: Math.max(-1.2, Math.min(1.2, Number(targetZ) || 0))
    });
  }

  /**
   * 3D 紳士真實擦巧克動作廣播（手持巧克在皮頭上畫圈擦拭＋補滿 100% 巧克抓力＋真實沙沙音效！）
   */
  triggerChalkRub(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;
    let actor = member;
    if (room.roomType === 'local2p' && room.match) {
      const curPlayer = room.match.players[room.match.currentTurnIndex];
      const curMember = room.members.find(m => m.id === curPlayer?.id);
      if (curMember) actor = curMember;
    }
    actor.chalkLevel = 100;
    this.io.to(room.code).emit('avatar_chalk_rub', { id: actor.id, name: actor.name, chalkLevel: 100 });
  }

  /**
   * 🚬 3D 紳士抽菸／抽雪茄動作廣播（舉菸至唇邊深吸、菸頭發光、仰頭吐出 3D 煙霧＋音效！）
   */
  triggerSmoke(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;
    const now = Date.now();
    if (member.lastSmokeTs && now - member.lastSmokeTs < 2400) return;
    member.lastSmokeTs = now;
    let actor = member;
    if (room.roomType === 'local2p' && room.match) {
      const curPlayer = room.match.players[room.match.currentTurnIndex];
      const curMember = room.members.find(m => m.id === curPlayer?.id);
      if (curMember) actor = curMember;
    }
    this.io.to(room.code).emit('avatar_smoke', { id: actor.id, name: actor.name });
  }

  /**
   * 👏 線上觀戰席／場邊玩家即時拍手喝采（連動全場 4 位坐姿 3D VIP 觀眾同步鼓掌＋立體現場掌聲！）
   */
  triggerSpectatorCheer(socket, { kind = 'light' } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;
    const now = Date.now();
    if (member.lastCheerTs && now - member.lastCheerTs < 1500) return;
    member.lastCheerTs = now;
    const safeKind = kind === 'big' ? 'big' : 'light';
    this.io.to(room.code).emit('spectator_cheer', {
      sender: member.name,
      kind: safeKind
    });
  }

  /**
   * 3D 紳士嘲諷／互動動作廣播（多人同步動作＋頭頂氣泡＋音效；對戰 AI 時 AI 還會反嘴！）
   */
  triggerTaunt(socket, { tauntId = 'beckon' } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return;
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return;

    const TAUNTS = {
      bird:   '🖕 吃我這根啦！',
      throat: '💀 準備被我清台吧！',
      cry:    '😭 哎呀打歪囉別哭～',
      shrug:  '🤷 這也能失誤？我傻眼',
      kiss:   '😘 謝謝招待，換我收尾',
      flex:   '💪 這叫職業級，懂嗎？',
      beckon: '😏 就這？來啊！',
      clap:   '👏 打得真好（棒讀）',
      hattip: '🎩 承讓了各位～',
      yawn:   '🥱 天都要亮了啦...'
    };
    const safeId = TAUNTS[tauntId] ? tauntId : 'beckon';
    const now = Date.now();
    if (member.lastTauntTs && now - member.lastTauntTs < 1700) return;
    member.lastTauntTs = now;

    // 本機雙人模式下讓正在擊球或對應的 3D 角色演出；線上與 AI 模式一律由發起者本人演出
    let actor = member;
    if (room.roomType === 'local2p' && room.match) {
      const curPlayer = room.match.players[room.match.currentTurnIndex];
      const curMember = room.members.find(m => m.id === curPlayer?.id);
      if (curMember) actor = curMember;
    }

    this.io.to(room.code).emit('avatar_taunt', {
      id: actor.id,
      name: actor.name,
      tauntId: safeId,
      label: TAUNTS[safeId]
    });

    // 彩蛋：在 AI 對戰模式嘲諷電腦時，AI 站在一旁有機會帥氣回嗆（你比中指它還可能回敬喔！）
    if (room.roomType === 'vs_ai' && room.match && room.match.phase !== 'simulating') {
      const aiMember = room.members.find(m => m.isAI);
      const curShooterId = room.match.players[room.match.currentTurnIndex]?.id;
      if (aiMember && curShooterId !== aiMember.id && Math.random() < 0.72) {
        const replies = safeId === 'bird'
          ? [
              { tauntId: 'bird',   label: '🖕 禮尚往來，這根還你！' },
              { tauntId: 'throat', label: '💀 等著看我一桿清台！' },
              { tauntId: 'kiss',   label: '😘 別生氣嘛，球技最重要' }
            ]
          : [
              { tauntId: 'hattip', label: '🎩 等會兒看我清台' },
              { tauntId: 'beckon', label: '😏 儘管放馬過來！' },
              { tauntId: 'shrug',  label: '🤷 嘴上功夫倒是很強' },
              { tauntId: 'flex',   label: '💪 等等讓你見識實力' },
              { tauntId: 'cry',    label: '😭 等等輸了別哭鼻子喔' }
            ];
        const pick = replies[Math.floor(Math.random() * replies.length)];
        setTimeout(() => {
          if (!this.rooms.has(room.code)) return;
          this.io.to(room.code).emit('avatar_taunt', {
            id: aiMember.id,
            name: aiMember.name,
            tauntId: pick.tauntId,
            label: pick.label
          });
        }, 1250);
      }
    }
  }

  pushSystemChat(room, text) {
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: '系統',
      text,
      system: true,
      ts: Date.now()
    };
    room.chat.push(msg);
    if (room.chat.length > 40) room.chat.shift();
    this.io.to(room.code).emit('chat_message', msg);
  }

  getRoomBySocket(socket) {
    const code = this.socketToRoom.get(socket.id);
    return code ? this.rooms.get(code) : null;
  }

  serializeRoom(room) {
    const activeShooter = room.match ? this.getActiveShooter(room) : null;
    return {
      code: room.code,
      roomType: room.roomType,
      tournament: room.tournament || null,
      hostId: room.hostId,
      settings: room.settings,
      status: room.status,
      series: room.series,
      shotClock: room.shotClock ? {
        enabled: room.shotClock.enabled,
        limitSec: room.shotClock.limitSec,
        remainingSec: room.shotClock.remainingSec,
        paused: room.shotClock.paused,
        activeSlotId: room.match?.players?.[room.match.currentTurnIndex]?.id || null,
        extensionsLeft: room.shotClock.extensionsLeft
      } : null,
      members: room.members.map(m => ({
        id: m.id,
        name: m.name,
        wins: m.wins,
        role: m.role,
        team: m.team || 'A',
        rankBadge: m.rankBadge || '',
        colorIndex: m.colorIndex ?? 0,
        hatStyle: m.hatStyle || 'none',
        glasses: m.glasses || 'off',
        cueSkin: m.cueSkin || 'classic',
        characterId: m.characterId || (m.bodyType === 'female' ? 'sophia' : 'james'),
        bodyType: m.bodyType || 'male',
        chalkLevel: m.chalkLevel ?? 100,
        avatar: m.avatar || getDefaultAvatarPose(m.colorIndex ?? 0, room.settings.modeId),
        isLocalPartner: Boolean(m.isLocalPartner),
        isAI: Boolean(m.isAI),
        isLobbyFillAI: Boolean(m.isLobbyFillAI),
        aiLevel: m.aiLevel || null
      })),
      arenaQueue: room.arenaQueue,
      canUndo: room.roomType === 'solo' && room.undoStack.length > 0,
      hasReplay: Boolean(room.lastReplay),
      lastShotHawkEye: room.lastShotHawkEye || null,
      isPublic: Boolean(room.isPublic),
      match: room.match
        ? {
            ...room.match,
            activeShooterId: activeShooter?.id || null,
            activeShooterName: activeShooter?.name || '',
            snookerPreFoulSnapshot: undefined,
            onEightBall: room.match.modeId === 'eightball'
              ? isPlayerOnEightBall(room.match, room.match.players[room.match.currentTurnIndex]?.id)
              : false,
            snookerTelemetry: getSnookerTelemetry(room.match),
            targetHint: room.match.challenge
              ? `🎯 關卡目標（剩 ${Math.max(0, room.match.challenge.maxShots - room.match.challenge.shotsUsed)} / ${room.match.challenge.maxShots} 桿）：${room.match.challenge.description}`
              : getTargetHint(room.match)
          }
        : null,
      chat: room.chat.slice(-20)
    };
  }

  broadcastRoomState(room) {
    this.io.to(room.code).emit('room_state', this.serializeRoom(room));
  }
}
