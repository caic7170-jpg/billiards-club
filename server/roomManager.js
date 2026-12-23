/**
 * 多人房間管理器與權威物理模擬排程
 * 負責：開房／進房、大廳座位與擂台輪換、單人練習與本機雙人、即時瞄準同步、權威物理運算與聊天互動
 */
import {
  GAME_MODES,
  PHYSICS_PARAMS,
  CUE_SKINS,
  HAT_STYLES,
  POCKET_LABELS,
  clampAvatarPosition,
  getDefaultAvatarPose
} from '../shared/constants.js';
import {
  applyCueShot,
  areBallsMoving,
  advanceFrame,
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
  }

  /**
   * 建立新房間
   * @param {object} socket
   * @param {object} opts { playerName, modeId, roomType: 'online'|'solo'|'local2p', aimGuide: 'full'|'short'|'off' }
   */
  createRoom(socket, opts = {}) {
    this.leaveCurrentRoom(socket);

    const code = generateRoomCode(this.rooms);
    const modeId = GAME_MODES[opts.modeId] ? opts.modeId : 'nineball';
    const roomType = ['online', 'solo', 'local2p', 'vs_ai'].includes(opts.roomType) ? opts.roomType : 'online';
    const aiLevel = AI_LEVELS[opts.aiLevel] ? opts.aiLevel : 'pro';
    const aimGuide = ['full', 'short', 'off'].includes(opts.aimGuide) ? opts.aimGuide : 'full';
    const playerName = sanitizeName(opts.playerName, '房主');

    const hostMember = {
      id: socket.id,
      name: playerName,
      wins: 0,
      role: 'player', // 'player' | 'spectator'
      connected: true,
      colorIndex: Number.isInteger(opts.colorIndex) ? opts.colorIndex % 6 : 0,
      hatStyle: HAT_STYLES[opts.hatStyle] ? opts.hatStyle : 'fedora',
      cueSkin: CUE_SKINS[opts.cueSkin] ? opts.cueSkin : 'classic',
      avatar: getDefaultAvatarPose(0, modeId)
    };

    const room = {
      code,
      roomType,
      aiLevel,
      hostId: socket.id,
      settings: {
        modeId,
        aimGuide,
        aiLevel,
        callPocket8: opts.callPocket8 !== false,
        maxPlayers: GAME_MODES[modeId].maxPlayers
      },
      status: 'lobby', // 'lobby' | 'playing'
      members: [hostMember],
      arenaQueue: [socket.id], // 擂台排隊順序（8球／司諾克超過 2 人時輪換）
      match: null,
      simTimer: null,
      aiTimers: [],
      simElapsed: 0,
      shotSummary: null,
      preShotSnapshot: null,
      lastReplay: null, // 儲存上一桿的慢動作回放影格
      undoStack: [], // 單人練習復位紀錄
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

    // 本機雙人模式自動加入第二位本機角色（共用同一個 socket 控制）
    if (roomType === 'local2p') {
      const p2Name = sanitizeName(opts.player2Name, '玩家 2');
      const localP2 = {
        id: `${socket.id}::p2`,
        name: p2Name,
        wins: 0,
        role: 'player',
        isLocalPartner: true,
        ownerSocketId: socket.id,
        connected: true,
        colorIndex: (hostMember.colorIndex + 1) % 6,
        hatStyle: 'tophat',
        cueSkin: 'royal',
        avatar: getDefaultAvatarPose(1, modeId)
      };
      room.members.push(localP2);
      room.arenaQueue.push(localP2.id);
    }

    // 人機對戰模式：加入指定難度的 AI 電腦選手（業餘 / 職業 / 大師 / 世界之巔）
    if (roomType === 'vs_ai') {
      const aiDef = AI_LEVELS[aiLevel];
      const aiHat = aiLevel === 'apex' ? 'tophat' : (aiLevel === 'master' ? 'fedora' : 'flatcap');
      const aiCue = aiLevel === 'apex' ? 'royal' : (aiLevel === 'master' ? 'carbon' : 'classic');
      const aiMember = {
        id: `${socket.id}::ai`,
        name: aiDef.name,
        wins: 0,
        role: 'player',
        isAI: true,
        aiLevel,
        ownerSocketId: socket.id,
        connected: true,
        colorIndex: (hostMember.colorIndex + 1) % 6,
        hatStyle: aiHat,
        cueSkin: aiCue,
        avatar: getDefaultAvatarPose(1, modeId)
      };
      room.members.push(aiMember);
      room.arenaQueue.push(aiMember.id);
    }

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, code);
    socket.join(code);

    // 單人練習、本機雙人或人機對戰直接開局
    if (roomType === 'solo' || roomType === 'local2p' || roomType === 'vs_ai') {
      this.startMatchInternal(room);
    }

    this.broadcastRoomState(room);
    return { ok: true, code, room: this.serializeRoom(room) };
  }

  /**
   * 透過房號加入線上房間
   */
  joinRoom(socket, { code, playerName, asSpectator = false, hatStyle = 'fedora', cueSkin = 'classic', colorIndex = null } = {}) {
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
    const member = {
      id: socket.id,
      name: sanitizeName(playerName, `球友${slotIdx + 1}`),
      wins: 0,
      role,
      connected: true,
      colorIndex: Number.isInteger(colorIndex) ? colorIndex % 6 : slotIdx % 6,
      hatStyle: HAT_STYLES[hatStyle] ? hatStyle : 'fedora',
      cueSkin: CUE_SKINS[cueSkin] ? cueSkin : 'classic',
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
    room.arenaQueue = room.arenaQueue.filter(id => id !== socket.id && id !== `${socket.id}::p2` && id !== `${socket.id}::ai`);

    if (room.members.length === 0) {
      this.stopSimulation(room);
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === socket.id) {
      room.hostId = room.members[0].id;
      this.pushSystemChat(room, `房主已轉交給 ${room.members[0].name}。`);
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

    // 若為單人練習或本機雙人，切換模式可直接開新局
    if (room.roomType !== 'online' && patch.modeId) {
      this.startMatchInternal(room);
    }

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
   * 開始對局／下一局（房主操作）
   */
  startMatch(socket) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false, error: '尚未加入房間' };
    if (room.hostId !== socket.id) return { ok: false, error: '只有房主可以開始球局' };

    const players = room.members.filter(m => m.role === 'player');
    if (players.length === 0) {
      return { ok: false, error: '至少需要 1 位參賽者才能開局' };
    }

    this.startMatchInternal(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  startMatchInternal(room) {
    this.stopSimulation(room);

    const mode = GAME_MODES[room.settings.modeId] || GAME_MODES.nineball;
    const seatPlayers = room.members.filter(m => m.role === 'player');

    // 同步 arenaQueue，確保只包含目前參賽者
    const seatIds = new Set(seatPlayers.map(p => p.id));
    room.arenaQueue = room.arenaQueue.filter(id => seatIds.has(id));
    for (const p of seatPlayers) {
      if (!room.arenaQueue.includes(p.id)) room.arenaQueue.push(p.id);
    }

    // 根據模式決定本局上場玩家：
    // - nineball (rotation): 全部參賽席（1～6人）一起輪流打
    // - eightball / snooker (arena): 1v1 擂台制，取 queue 前 2 位（若僅 1 人則單人練習）
    let activePlayers;
    if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length >= 2) {
      const p1 = seatPlayers.find(p => p.id === room.arenaQueue[0]);
      const p2 = seatPlayers.find(p => p.id === room.arenaQueue[1]);
      activePlayers = [p1, p2].filter(Boolean);
    } else {
      activePlayers = room.arenaQueue
        .map(id => seatPlayers.find(p => p.id === id))
        .filter(Boolean);
    }

    room.match = createMatchState(room.settings.modeId, activePlayers, {
      callPocket8: room.settings.callPocket8
    });
    // 開球時預設已放好母球，直接進入 aiming 狀態，但保留 ballInHand=true 讓玩家可隨時按 B 調整開球位
    room.match.phase = 'aiming';
    room.status = 'playing';
    room.undoStack = [];
    room.lastReplay = null;
    room.aimState = { angle: 0, power: 0, spinX: 0, spinY: 0, elevation: 0, charging: false };
    room.match.lastEvent = `開局！${mode.name} — 由 ${activePlayers[0].name} 開球（可按 B 調整開球線內母球位置）。`;
    room.match.lastEventType = 'info';

    // 若本局首位輪到 AI 開球，自動排程 AI 回合
    this.scheduleAITurnIfNeeded(room);
  }

  /**
   * 檢查某 socket 是否有權控制目前回合玩家（支援本機雙人）
   */
  canControlCurrentTurn(room, socketId) {
    if (!room.match) return false;
    const currentPlayer = room.match.players[room.match.currentTurnIndex];
    if (!currentPlayer) return false;
    if (currentPlayer.id === socketId) return true;
    const member = room.members.find(m => m.id === currentPlayer.id);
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
  updateAppearance(socket, { cueSkin, hatStyle, colorIndex } = {}) {
    const room = this.getRoomBySocket(socket);
    if (!room) return { ok: false };
    const member = room.members.find(m => m.id === socket.id);
    if (!member) return { ok: false };
    if (CUE_SKINS[cueSkin]) member.cueSkin = cueSkin;
    if (HAT_STYLES[hatStyle]) member.hatStyle = hatStyle;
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
  shoot(socket, { angle, power, spinX = 0, spinY = 0, elevation = 0 } = {}) {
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

    return this.executeShotInternal(room, a, p, sx, sy, el);
  }

  /**
   * 內部共用擊球執行（人類玩家與 AI 電腦共用同一套權威物理與事件廣播！）
   */
  executeShotInternal(room, a, p, sx = 0, sy = 0, el = 0) {
    const cue = room.match?.balls?.find(b => b.id === 0);
    if (!cue || cue.pocketed) return { ok: false, error: '母球尚未擺放' };

    this.clearAITimers(room);
    room.match.snookerFoulChoice = null;

    if (room.roomType === 'solo') {
      room.undoStack.push(structuredClone(room.match));
      if (room.undoStack.length > 15) room.undoStack.shift();
    }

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
      shooterName: room.match.players[room.match.currentTurnIndex].name,
      angle: a
    };

    room.match.phase = 'simulating';
    room.match.ballInHand = false;
    room.aimState = { angle: a, power: 0, spinX: sx, spinY: sy, elevation: el, charging: false };

    applyCueShot(cue, a, p, sx, sy, el);

    this.io.to(room.code).emit('shot_fired', {
      shooterId: room.match.players[room.match.currentTurnIndex].id,
      angle: a,
      power: p,
      spinX: sx,
      spinY: sy,
      elevation: el
    });

    this.startSimulationLoop(room);
    return { ok: true };
  }

  /**
   * 檢查目前回合是否輪到 AI 電腦，並以擬真節奏演出：擺自由球 → 轉向瞄準 → 拉桿蓄力 → 出桿！
   */
  scheduleAITurnIfNeeded(room) {
    this.clearAITimers(room);
    if (!room || !room.match) return;
    if (room.match.phase === 'frame_over' || room.match.phase === 'simulating') return;

    const currentPlayer = room.match.players[room.match.currentTurnIndex];
    const member = room.members.find(m => m.id === currentPlayer?.id);
    if (!member || !member.isAI) return;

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
      if (room.match.snookerFoulChoice && room.match.snookerFoulChoice.deciderId === member.id) {
        const decision = chooseAISnookerFoulDecision(room.match, member.id, aiLevel);
        this.applySnookerFoulDecisionInternal(room, decision);
        if (decision === 'replay') return; // 已交回給犯規者重打
      }

      // 美式九號球對手推球（Push-Out）後，AI 智慧決定「自己接打」或「讓回去給對手處理！」
      if (room.match.nineBallPushChoice && room.match.nineBallPushChoice.deciderId === member.id) {
        const decision = chooseAINineBallPushDecision(room.match, member.id, aiLevel);
        this.applyNineBallPushChoiceInternal(room, decision);
        if (decision === 'pass') return;
      }

      const shot = computeAIShot(room.match, member.id, aiLevel);

      // 中式黑八報袋：若打 8 號黑球則自動公開指定袋口，讓玩家看見袋口金環亮起！
      if (room.match.modeId === 'eightball' && room.match.callPocket8 &&
          isPlayerOnEightBall(room.match, member.id) && shot.calledPocketId) {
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
        const pos = chooseAICuePlacement(room.match, member.id, aiLevel);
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

      // 每 2 幀（30Hz）或停球瞬間推送狀態（含 3D 跳球高度 y 與錄製慢動作回放影格）
      if (tickCount % 2 === 0 || !moving || timedOut) {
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
        if (room.currentReplayFrames && room.currentReplayFrames.length < 220) {
          room.currentReplayFrames.push(
            snapBalls.map(b => ({ id: b.id, x: b.x, y: b.y, z: b.z, pocketed: b.pocketed }))
          );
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

    resolveShot(room.match, room.shotSummary, room.preShotSnapshot);

    // 儲存本桿慢動作重播（若為致勝球／跳球進袋／多球連進，自動推播精彩慢動作特寫！）
    if (room.currentReplayFrames && room.currentReplayFrames.length > 6) {
      room.lastReplay = {
        ...room.currentReplayMeta,
        highlight: Boolean(room.match.lastShotHighlight),
        pottedIds: room.shotSummary.pocketedOrder.filter(id => id !== 0),
        frames: room.currentReplayFrames
      };
      if (room.match.lastShotHighlight) {
        this.io.to(room.code).emit('shot_replay', room.lastReplay);
      }
    }
    room.currentReplayFrames = null;

    // 若本局結束：更新勝場統計與擂台排隊輪換
    if (room.match.phase === 'frame_over' && room.match.winnerId) {
      const winner = room.members.find(m => m.id === room.match.winnerId);
      if (winner) winner.wins += 1;

      const mode = GAME_MODES[room.match.modeId];
      if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length > 2 && room.match.loserId) {
        // 擂台制：勝者留台（索引 0），敗者移至隊伍最後，下位挑戰者頂上
        room.arenaQueue = room.arenaQueue.filter(id => id !== room.match.loserId);
        room.arenaQueue.push(room.match.loserId);
        // 確保勝者在首位
        room.arenaQueue = [
          room.match.winnerId,
          ...room.arenaQueue.filter(id => id !== room.match.winnerId)
        ];
      } else if (mode.multiplayerStyle === 'rotation' && room.arenaQueue.length >= 2) {
        // 九號球多人輪流：勝者成為下一局開球首位
        room.arenaQueue = [
          room.match.winnerId,
          ...room.arenaQueue.filter(id => id !== room.match.winnerId)
        ];
      }
    }

    this.broadcastRoomState(room);
    this.scheduleAITurnIfNeeded(room);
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

    const activePlayer = room.match.players.find(p => p.id === socket.id)
      || (room.roomType === 'local2p' ? room.match.players[room.match.currentTurnIndex] : null);
    if (!activePlayer) return { ok: false, error: '只有場上參賽者可以認輸' };

    this.stopSimulation(room);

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

    const winnerMember = room.members.find(m => m.id === opponent.id);
    if (winnerMember) winnerMember.wins += 1;

    const mode = GAME_MODES[room.match.modeId];
    if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length > 2) {
      room.arenaQueue = [
        opponent.id,
        ...room.arenaQueue.filter(id => id !== opponent.id && id !== activePlayer.id),
        activePlayer.id
      ];
    }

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
   * 3D 紳士真實擦巧克動作廣播（手持巧克在皮頭上畫圈擦拭＋真實沙沙擦巧克音效！）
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
    this.io.to(room.code).emit('avatar_chalk_rub', { id: actor.id, name: actor.name });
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

    // 彩蛋：在 AI 對戰模式嘲諷電腦時，AI 站在一旁有機會帥氣回嗆！
    if (room.roomType === 'vs_ai' && room.match && room.match.phase !== 'simulating') {
      const aiMember = room.members.find(m => m.isAI);
      const curShooterId = room.match.players[room.match.currentTurnIndex]?.id;
      if (aiMember && curShooterId !== aiMember.id && Math.random() < 0.65) {
        const replies = [
          { tauntId: 'hattip', label: '🎩 等會兒看我清台' },
          { tauntId: 'beckon', label: '😏 儘管放馬過來！' },
          { tauntId: 'clap',   label: '👏 希望這桿別失誤喔' }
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
    return {
      code: room.code,
      roomType: room.roomType,
      hostId: room.hostId,
      settings: room.settings,
      status: room.status,
      members: room.members.map(m => ({
        id: m.id,
        name: m.name,
        wins: m.wins,
        role: m.role,
        colorIndex: m.colorIndex ?? 0,
        hatStyle: m.hatStyle || 'fedora',
        cueSkin: m.cueSkin || 'classic',
        avatar: m.avatar || getDefaultAvatarPose(m.colorIndex ?? 0, room.settings.modeId),
        isLocalPartner: Boolean(m.isLocalPartner),
        isAI: Boolean(m.isAI),
        aiLevel: m.aiLevel || null
      })),
      arenaQueue: room.arenaQueue,
      canUndo: room.roomType === 'solo' && room.undoStack.length > 0,
      hasReplay: Boolean(room.lastReplay),
      match: room.match
        ? {
            ...room.match,
            snookerPreFoulSnapshot: undefined, // 不需要傳龐大歷史球陣列給前端
            onEightBall: room.match.modeId === 'eightball'
              ? isPlayerOnEightBall(room.match, room.match.players[room.match.currentTurnIndex]?.id)
              : false,
            snookerTelemetry: getSnookerTelemetry(room.match),
            targetHint: getTargetHint(room.match)
          }
        : null,
      chat: room.chat.slice(-20)
    };
  }

  broadcastRoomState(room) {
    this.io.to(room.code).emit('room_state', this.serializeRoom(room));
  }
}
