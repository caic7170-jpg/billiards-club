/**
 * 前端主程式：串接 Socket.IO、3D 場景、音效引擎、輸入控制與 HUD 介面
 */
import { BilliardsScene3D, FELT_THEMES } from './scene3d.js';
import { SoundEngine } from './audio.js';
import { UIController } from './ui.js';
import { CUE_SKINS, getTableGeometry, clampAvatarPosition, getDefaultAvatarPose } from '/shared/constants.js';
import { isValidCuePlacement } from '/shared/physics.js';
import { getLowestNineBall } from '/shared/rules.js';
import { createEmptyCareerProfile, getRankInfo } from '/shared/ranks.js';

const socket = window.io();
const sound = new SoundEngine();
const scene3d = new BilliardsScene3D(document.getElementById('canvas-container'));

let mySocketId = null;
let roomState = null;
let lastRenderedMatchTurnKey = '';
let lastChatRoomCode = '';
let localAimGuideOverride = null; // 玩家於局中自由切換的輔助線模式（null 時跟隨房間預設）
let preferredCameraMode = 'fp';   // 玩家在球局中的偏好視角（'fp' | 'walk' | 'orbit' | 'top'）
let myWalkPose = getDefaultAvatarPose(0, 'nineball');
let walkInitializedRoom = '';
let lastAvatarSyncTs = 0;
let wasMyTurnLastState = null;
let wasWalkingLastFrame = false;
let lastSelectedTaunt = 'beckon';
let crouchStandReturning = false;
let focusZoomToggled = false;
let nudgeHoldDir = 0;
let targetCycleIdx = 0;
let hawkEyeOpen = false;
let mouseStrokeLeftMode = false;
let mouseStrokeStartY = 0;
let mouseStrokeMaxPull = 0;

// 完整持久化玩家偏好設定（自動記憶於 localStorage，重開頁面一樣順手！）
const PREFS_KEY = 'billiards_club_prefs_v3';
const DEFAULT_PREFS = {
  qualityMode: 'cinema',
  venueTheme: 'whiskey',
  bridgeStyle: 'auto',
  feltTheme: 'default',
  cueSkin: 'classic',
  hatStyle: 'none',
  glasses: 'off',
  characterId: 'james',
  bodyType: 'male',
  cueBallStyle: 'pro_dots',
  colorIndex: 0,
  aimGuide: 'full',
  mouseSens: 1.0,
  keySens: 1.0,
  shiftFactor: 0.12,
  chargeSpeed: 1.0,
  sfxVolume: 90,
  bgmVolume: 65,
  bgmEnabled: false,
  refereeVoice: true,
  chalkWear: true,
  mouseStroke: true,
  autoReplay: true,
  showMinimap: true,
  showFps: true,
  showHint: true,
  playerName: ''
};

// 🏆 本地＋線上生涯戰績持久化（自動累計勝率、147 殿堂、翻袋跳球神球、殘局通關與段位稱號！）
const CAREER_KEY = 'billiards_club_career_v1';
function loadCareer() {
  try {
    const raw = localStorage.getItem(CAREER_KEY);
    const base = createEmptyCareerProfile(prefs?.playerName || '球手 1');
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      ...base,
      ...parsed,
      modeStats: { ...base.modeStats, ...(parsed.modeStats || {}) },
      challengesCleared: { ...(parsed.challengesCleared || {}) }
    };
  } catch {
    return createEmptyCareerProfile('球手 1');
  }
}
let careerProfile = null;
let latestLeaderboard = [];
function saveCareerAndSync() {
  if (!careerProfile) return;
  try { localStorage.setItem(CAREER_KEY, JSON.stringify(careerProfile)); } catch { /* ignore */ }
  ui.updateCareerUI(careerProfile, latestLeaderboard);
  if (socket.connected) {
    socket.emit('report_career', careerProfile, (res) => {
      if (res?.ok && res.leaderboard) {
        latestLeaderboard = res.leaderboard;
        ui.updateCareerUI(careerProfile, latestLeaderboard);
      }
    });
  }
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let prefs = loadPrefs();
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

// 本地瞄準與蓄力狀態
const aim = {
  angle: 0,
  power: 0,
  spinX: 0,
  spinY: 0,
  elevation: 0,
  charging: false
};
let remoteAim = { angle: 0, power: 0, spinX: 0, spinY: 0, elevation: 0, charging: false };

// 空白鍵連續蓄力狀態
let spaceCharging = false;
let spaceChargeDir = 1;
let spaceCanceled = false;
let hoverPlacePos = null;
let lastAimSyncTs = 0;

// 按鍵連按狀態（A/D/方向鍵平滑瞄準）
const keysDown = new Set();

function canControlCurrentTurn() {
  if (!roomState || !roomState.match) return false;
  const activeId = roomState.match.activeShooterId || roomState.match.players[roomState.match.currentTurnIndex]?.id;
  if (!activeId) return false;
  if (activeId === mySocketId) return true;
  // 本機雙人／本機 2v2 模式：本機夥伴皆由同一個 socket 控制
  return roomState.roomType === 'local2p';
}

function canShootNow() {
  return Boolean(
    canControlCurrentTurn() &&
    roomState?.match &&
    roomState.match.phase === 'aiming' &&
    preferredCameraMode !== 'walk'
  );
}

function setActiveCameraMode(mode) {
  const prev = preferredCameraMode;
  preferredCameraMode = mode;

  // 從「瞄準 (fp)」站起來走動時，讓人物從剛剛架桿的後方站起來面對母球，無縫銜接像真人一樣！
  if (mode === 'walk' && prev === 'fp' && roomState?.match) {
    const cue = roomState.match.balls.find(b => b.id === 0);
    if (cue) {
      const standX = cue.x - Math.cos(aim.angle) * 1.25;
      const standZ = cue.z - Math.sin(aim.angle) * 1.25;
      const clamped = clampAvatarPosition(standX, standZ, roomState.settings.modeId);
      myWalkPose.x = clamped.x;
      myWalkPose.z = clamped.z;
      myWalkPose.yaw = Math.atan2(cue.z - clamped.z, cue.x - clamped.x);
      myWalkPose.pitch = -0.26;
      myWalkPose.eyeY = 1.56;
      scene3d.setWalkPose(myWalkPose);
    }
  }

  scene3d.setCameraMode(mode);
  ui.setCameraButtons(mode);
  if (mode === 'walk') {
    syncAvatarToServer(true, false);
  }
  if (roomState) {
    ui.renderRoom(roomState, mySocketId, canControlCurrentTurn());
  }
}

const ui = new UIController({
  canShootNow,
  onCreateRoom(opts) {
    ui.showHomeError('');
    sound.ensureContext();
    if (opts.playerName) {
      applyPrefsPatch({ playerName: opts.playerName });
      if (careerProfile) {
        careerProfile.name = opts.playerName;
        saveCareerAndSync();
      }
    }
    const rank = getRankInfo(careerProfile);
    socket.emit('create_room', { ...opts, rankBadge: `${rank.tier.icon} ${rank.tier.name}` }, (res) => {
      if (!res?.ok) ui.showHomeError(res?.error || '建立房間失敗');
    });
  },
  onJoinRoom(opts) {
    ui.showHomeError('');
    sound.ensureContext();
    if (opts.playerName) {
      applyPrefsPatch({ playerName: opts.playerName });
      if (careerProfile) {
        careerProfile.name = opts.playerName;
        saveCareerAndSync();
      }
    }
    if (!opts.code || !opts.code.trim()) {
      ui.showHomeError('請先輸入 4 碼房間代碼');
      return;
    }
    socket.emit('join_room', opts, (res) => {
      if (!res?.ok) ui.showHomeError(res?.error || '加入房間失敗');
    });
  },
  onHomeModePreview(modeId) {
    if (!roomState) {
      scene3d.buildTable(modeId);
      scene3d.showHomeDisplayRack(modeId);
    }
  },
  onOpenCareer() {
    ui.updateCareerUI(careerProfile, latestLeaderboard);
    if (socket.connected) {
      socket.emit('report_career', careerProfile, (res) => {
        if (res?.ok && res.leaderboard) {
          latestLeaderboard = res.leaderboard;
          ui.updateCareerUI(careerProfile, latestLeaderboard);
        }
      });
    }
  },
  onStartChallenge(challengeId) {
    sound.ensureContext();
    if (roomState?.roomType === 'challenge') {
      socket.emit('load_challenge', challengeId, (res) => {
        if (!res?.ok && res?.error) ui.showToast(res.error);
      });
      return;
    }
    const rank = getRankInfo(careerProfile);
    socket.emit('create_room', {
      roomType: 'challenge',
      challengeId,
      playerName: prefs.playerName || ui.el.playerNameInput.value || '球手 1',
      aimGuide: prefs.aimGuide || 'full',
      cueSkin: prefs.cueSkin,
      hatStyle: prefs.hatStyle,
      bodyType: prefs.bodyType || 'male',
      colorIndex: prefs.colorIndex,
      rankBadge: `${rank.tier.icon} ${rank.tier.name}`
    }, (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onRetryChallenge() {
    socket.emit('retry_challenge', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onStartTournament(opts) {
    ui.showHomeError('');
    sound.ensureContext();
    if (opts.playerName) {
      applyPrefsPatch({ playerName: opts.playerName });
      if (careerProfile) {
        careerProfile.name = opts.playerName;
        saveCareerAndSync();
      }
    }
    const rank = getRankInfo(careerProfile);
    socket.emit('create_room', {
      roomType: 'tournament',
      ...opts,
      rankBadge: `${rank.tier.icon} ${rank.tier.name}`
    }, (res) => {
      if (!res?.ok) {
        ui.showHomeError(res?.error || '錦標賽報名失敗');
        if (res?.error) ui.showToast(res.error);
      } else {
        ui.showToast(`👑 已報名【${res.room?.tournament?.tierName || '俱樂部錦標賽'}】八強戰開打！`);
      }
    });
  },
  onTournamentNextRound() {
    sound.ensureContext();
    socket.emit('tournament_next_round', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
      else if (res?.tournament) {
        ui.showToast(`🔥 進入【${res.tournament.roundName}】迎戰 ${res.tournament.currentOpponent?.name || '強敵'}！`);
      }
    });
  },
  onUseExtension() {
    sound.ensureContext();
    socket.emit('use_extension', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onSwitchTeam() {
    socket.emit('switch_team', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onFillDoublesAI() {
    socket.emit('fill_doubles_ai', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onLeaveRoom() {
    socket.emit('leave_room', () => {
      roomState = null;
      lastChatRoomCode = '';
      walkInitializedRoom = '';
      wasMyTurnLastState = null;
      localAimGuideOverride = null;
      hawkEyeOpen = false;
      mouseStrokeLeftMode = false;
      scene3d.setHawkEyeVisible(false);
      scene3d.setHawkEyeData(null);
      ui.setHawkEyeButton(false);
      ui.setMouseStrokeButton(false);
      ui.renderRoom(null, mySocketId, false);
      scene3d.showHomeDisplayRack(ui.selectedMode || 'nineball');
      socket.emit('list_public_rooms', (res) => {
        if (res?.ok) ui.renderPublicRooms(res.rooms);
      });
    });
  },
  onRequestPublicRooms() {
    socket.emit('list_public_rooms', (res) => {
      if (res?.ok) ui.renderPublicRooms(res.rooms);
    });
  },
  onToggleHawkEye() {
    if (!roomState?.lastShotHawkEye) {
      ui.showToast('尚無上一桿軌跡紀錄，先打一桿再開啟鷹眼！');
      return;
    }
    hawkEyeOpen = !hawkEyeOpen;
    scene3d.setHawkEyeVisible(hawkEyeOpen);
    ui.setHawkEyeButton(hawkEyeOpen);
    ui.showToast(hawkEyeOpen ? '🔬 已開啟上一桿 3D 鷹眼軌跡（再按 H 隱藏）' : '已關閉 3D 鷹眼軌跡');
  },
  onToggleMouseStrokeMode() {
    mouseStrokeLeftMode = !mouseStrokeLeftMode;
    ui.setMouseStrokeButton(mouseStrokeLeftMode);
    ui.showToast(
      mouseStrokeLeftMode
        ? '🖱 已啟用左鍵推拉出桿（按住往下拉桿、放開或往前推即出桿！）'
        : '🎯 已切回左鍵瞄準（按住右鍵一樣可直接推拉出桿）'
    );
  },
  onSpectatorCheer(kind) {
    sound.ensureContext();
    socket.emit('spectator_cheer', { kind });
  },
  onUpdateSettings(patch) {
    socket.emit('update_settings', patch, (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onToggleRole() {
    socket.emit('toggle_role', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onStartMatch() {
    sound.ensureContext();
    socket.emit('start_match', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onReturnToLobby() {
    socket.emit('return_to_lobby', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onCopyInvite() {
    if (!roomState || roomState.roomType !== 'online') return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomState.code}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => ui.showToast(`已複製邀請連結（房號 ${roomState.code}）！`))
        .catch(() => ui.showToast(`房間代碼：${roomState.code}`));
    } else {
      ui.showToast(`房間代碼：${roomState.code}`);
    }
  },
  onCameraMode(mode) {
    scene3d.cancelTauntPreview();
    setActiveCameraMode(mode);
  },
  onTaunt(tauntId = 'beckon') {
    lastSelectedTaunt = tauntId || 'beckon';
    socket.emit('avatar_taunt', { tauntId: lastSelectedTaunt });
  },
  onChalkRub() {
    sound.ensureContext();
    socket.emit('chalk_rub');
  },
  onSmoke() {
    sound.ensureContext();
    socket.emit('avatar_smoke');
  },
  onUpdatePref(patch) {
    applyPrefsPatch(patch);
  },
  onResetPrefs() {
    prefs = { ...DEFAULT_PREFS };
    savePrefs();
    applyAllPrefs(true);
    ui.showToast('↺ 已恢復所有預設設定');
  },
  onNudgeStep(dir) {
    if (!canShootNow()) return;
    // 單擊超精密步進：精準微調 0.10° (0.001745 rad)！
    aim.angle += dir * (0.10 * Math.PI / 180);
    syncAimToServer(true);
  },
  onNudgeHold(dir) {
    nudgeHoldDir = dir;
  },
  onToggleFocusZoom() {
    focusZoomToggled = !focusZoomToggled;
    ui.setFocusZoomButton(focusZoomToggled);
  },
  onNextTarget() {
    cycleLegalTarget();
  },
  onNineBallPushDeclare() {
    socket.emit('nineball_push_declare', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onNineBallPushChoice(action) {
    socket.emit('nineball_push_choice', action, (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onChalkToss() {
    const rx = (Math.random() - 0.5) * 1.4;
    const rz = (Math.random() - 0.5) * 0.7;
    socket.emit('chalk_toss', { targetX: rx, targetZ: rz });
  },
  onUndo() {
    socket.emit('undo_shot', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onTogglePlacing() {
    if (!roomState?.match) return;
    const nextPlacing = roomState.match.phase !== 'placing';
    socket.emit('set_placing_mode', nextPlacing);
  },
  onCycleAimGuide() {
    cycleAimGuide();
  },
  onFeltThemeChange(themeId) {
    applyPrefsPatch({ feltTheme: themeId });
  },
  onCueSkinChange(skinId) {
    applyPrefsPatch({ cueSkin: skinId });
  },
  onCallPocket(pocketId) {
    socket.emit('call_pocket', pocketId, (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onSnookerChoice(action) {
    socket.emit('snooker_foul_choice', action, (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
    });
  },
  onRequestReplay() {
    window.__manualReplay = true;
    socket.emit('request_replay', (res) => {
      if (!res?.ok && res?.error) {
        window.__manualReplay = false;
        ui.showToast(res.error);
      }
    });
  },
  onSkipReplay() {
    scene3d.stopReplay();
    ui.setReplayBanner(false);
  },
  onToggleBGM() {
    sound.ensureContext();
    const on = sound.toggleBGM();
    ui.setBgmButton(on);
    ui.showToast(on ? '🎷 已開啟暗黑酒館爵士輕音樂' : '已關閉背景音樂');
  },
  onElevationChange(elev01) {
    aim.elevation = Math.max(0, Math.min(1, elev01));
    syncAimToServer(true);
  },
  onConcede() {
    if (!roomState?.match) return;
    const label = roomState.roomType === 'solo' ? '確定要重新擺球開新局嗎？' : '確定要認輸本局嗎？';
    if (!window.confirm(label)) return;
    socket.emit('concede_frame');
  },
  onToggleMute() {
    sound.setMuted(!sound.muted);
    ui.setMutedButton(sound.muted);
  },
  onSpinChange(sx, sy) {
    aim.spinX = sx;
    aim.spinY = sy;
    syncAimToServer(true);
  },
  onPowerDrag(power, charging) {
    if (!canShootNow()) return;
    aim.power = power;
    aim.charging = charging;
    ui.setPowerUI(power);
    syncAimToServer();
  },
  onPowerRelease(power) {
    aim.charging = false;
    if (power >= 0.04 && canShootNow()) {
      fireShot(power);
    } else {
      aim.power = 0;
      ui.setPowerUI(0);
      syncAimToServer(true);
    }
  },
  onQuickFire() {
    if (!canShootNow()) return;
    const p = aim.power >= 0.08 ? aim.power : 0.55;
    fireShot(p);
  },
  onSendChat(text) {
    socket.emit('chat_send', text);
  }
});

// 讀取網址邀請代碼 ?room=XXXX
const urlRoom = new URLSearchParams(window.location.search).get('room');
if (urlRoom) ui.prefillRoomCode(urlRoom);

ui.setCameraButtons(scene3d.cameraMode);
ui.setMutedButton(false);

function applyAllPrefs(syncAppearance = false, changedKeys = null) {
  // 零卡頓局部更新：只有實際變動的項目才會呼叫對應 3D／音效系統（調音量、靈敏度、開關勾選 0ms 零重繪！）
  const has = (k) => !changedKeys || changedKeys.has(k);

  if (has('qualityMode') || has('highQuality')) {
    const qMode = prefs.qualityMode || (prefs.highQuality === false ? 'pro120' : 'cinema');
    scene3d.setQualityMode(qMode);
  }
  if (has('venueTheme')) {
    scene3d.setVenueTheme(prefs.venueTheme || 'whiskey');
  }
  if (has('bridgeStyle')) {
    scene3d.setBridgeStyle(prefs.bridgeStyle || 'auto');
  }
  if (has('feltTheme')) {
    scene3d.setFeltTheme(prefs.feltTheme);
  }
  if (has('cueSkin')) {
    scene3d.setCueSkin(prefs.cueSkin);
  }
  if (has('cueBallStyle')) {
    scene3d.setCueBallStyle(prefs.cueBallStyle || 'pro_dots');
  }
  if (has('characterId') || has('bodyType') || has('hatStyle') || has('glasses') || has('cueSkin') || has('colorIndex')) {
    scene3d.setShowcaseAvatar({
      characterId: prefs.characterId || 'james',
      hatStyle: prefs.hatStyle || 'none',
      glasses: prefs.glasses || 'off',
      cueSkin: prefs.cueSkin || 'classic',
      colorIndex: prefs.colorIndex ?? 0
    });
  }
  if (has('sfxVolume')) {
    sound.setSfxVolume((prefs.sfxVolume ?? 90) / 100);
  }
  if (has('bgmVolume')) {
    sound.setBgmVolume((prefs.bgmVolume ?? 65) / 100);
  }
  if (has('refereeVoice')) {
    sound.setRefereeVoice(prefs.refereeVoice ?? true);
  }
  if (has('bgmEnabled')) {
    if (prefs.bgmEnabled) {
      sound.ensureContext();
      sound.setBGM(true);
    } else {
      sound.setBGM(false);
    }
  }
  if (roomState) {
    if (has('aimGuide')) {
      localAimGuideOverride = prefs.aimGuide;
      scene3d.setAimGuideMode(prefs.aimGuide);
      ui.setAimGuideButton(prefs.aimGuide);
    }
    if (has('chalkWear')) {
      const activeChalkOwner = getActiveLocalChalkOwner(roomState);
      ui.setChalkLevelUI(activeChalkOwner?.chalkLevel ?? 100, prefs.chalkWear !== false);
    }
    if (syncAppearance) {
      socket.emit('update_appearance', {
        cueSkin: prefs.cueSkin,
        hatStyle: prefs.hatStyle || 'none',
        glasses: prefs.glasses || 'off',
        characterId: prefs.characterId || 'james',
        colorIndex: prefs.colorIndex
      });
    }
  }
  ui.syncPrefsUI(prefs);
}

function getActiveLocalChalkOwner(room) {
  if (!room?.members) return null;
  if (room.roomType === 'local2p' && room.match) {
    const activeId = room.match.activeShooterId || room.match.players[room.match.currentTurnIndex]?.id;
    const activeM = room.members.find(m => m.id === activeId);
    if (activeM) return activeM;
  }
  return room.members.find(m => m.id === mySocketId) || room.members[0] || null;
}

function applyPrefsPatch(patch) {
  const changed = new Set();
  for (const [k, v] of Object.entries(patch || {})) {
    if (prefs[k] !== v) changed.add(k);
  }
  if (changed.size === 0) return;
  const appearanceChanged = changed.has('cueSkin') || changed.has('hatStyle') || changed.has('glasses') || changed.has('colorIndex') || changed.has('characterId') || changed.has('bodyType');
  prefs = { ...prefs, ...patch };
  savePrefs();
  applyAllPrefs(appearanceChanged, changed);
}

// 頁面啟動即自動套用玩家上次記憶的畫質、外觀、靈敏度與生涯資料！
careerProfile = loadCareer();
applyAllPrefs(false);
ui.updateCareerUI(careerProfile, latestLeaderboard);

// =========================================================================
// Socket.IO 事件監聽
// =========================================================================
socket.on('connect', () => {
  const wasDisconnected = mySocketId !== null && mySocketId !== socket.id;
  mySocketId = socket.id;
  saveCareerAndSync();
  socket.emit('list_public_rooms', (res) => {
    if (res?.ok) ui.renderPublicRooms(res.rooms);
  });
  if (wasDisconnected && roomState) {
    ui.showToast('已重新連上伺服器！若房間已重啟請重新開局。');
  }
  if (roomState) {
    ui.renderRoom(roomState, mySocketId, canControlCurrentTurn());
  }
});

socket.on('public_rooms_update', (rooms) => {
  ui.renderPublicRooms(rooms);
});

socket.on('spectator_cheer', ({ sender, kind }) => {
  sound.playAudienceReaction(kind === 'big' ? 'big' : 'light');
  scene3d.triggerAudienceCheer(kind === 'big' ? 'big' : 'light');
  ui.showToast(kind === 'big' ? `🔥 ${sender} 帶動全場熱烈喝采！` : `👏 ${sender} 拍手叫好！`);
});

socket.on('disconnect', () => {
  ui.showToast('⚠️ 與伺服器連線中斷！請確認伺服器是否正在執行。');
});

socket.on('room_state', (room) => {
  const prevEventType = roomState?.match?.lastEventType;
  const prevShotCount = roomState?.match?.shotCount;
  const prevPhase = roomState?.match?.phase;

  const prevRoomAimGuide = roomState?.settings?.aimGuide;
  roomState = room;
  // 若房主在大廳更改預設輔助線，或剛進新房間時同步重置本地覆寫
  if (room.code !== lastChatRoomCode || (prevRoomAimGuide && prevRoomAimGuide !== room.settings.aimGuide)) {
    localAimGuideOverride = null;
  }
  const activeAimGuide = localAimGuideOverride || room.settings.aimGuide;
  scene3d.setAimGuideMode(activeAimGuide);
  ui.setAimGuideButton(activeAimGuide);

  // 同步房間所有玩家的 3D 人像、巧克殘量與上一桿 3D 鷹眼軌跡資料（絕不自動開啟，保持玩家手動切換！）
  scene3d.syncMembers(room.members, room.settings.modeId);
  const chalkOwner = getActiveLocalChalkOwner(room);
  ui.setChalkLevelUI(chalkOwner?.chalkLevel ?? 100, prefs.chalkWear !== false);
  scene3d.setHawkEyeData(room.lastShotHawkEye || null);
  if (!room.lastShotHawkEye && hawkEyeOpen) {
    hawkEyeOpen = false;
    scene3d.setHawkEyeVisible(false);
    ui.setHawkEyeButton(false);
  }

  // 首次進房時載入伺服器指派給自己的預設桌邊站位
  if (room.code !== walkInitializedRoom) {
    walkInitializedRoom = room.code;
    const me = room.members.find(m => m.id === mySocketId);
    myWalkPose = me?.avatar
      ? { ...me.avatar }
      : getDefaultAvatarPose(me?.colorIndex || 0, room.settings.modeId);
    scene3d.setWalkPose(myWalkPose);
  } else {
    // 若換了球桌尺寸（如切換司諾克大桌），確保本地站位也不穿桌
    const c = clampAvatarPosition(myWalkPose.x, myWalkPose.z, room.settings.modeId);
    myWalkPose.x = c.x;
    myWalkPose.z = c.z;
    scene3d.setWalkPose(myWalkPose);
  }

  if (room.code !== lastChatRoomCode) {
    lastChatRoomCode = room.code;
    ui.renderChatHistory(room.chat);
  }

  if (room.match) {
    scene3d.syncBalls(room.match.balls, room.match.modeId, prevPhase !== 'simulating');
    scene3d.setCalledPocket(room.match.calledPocketId || null);

    // 依當前擊球選手的專屬球桿皮膚切換 3D 球桿質感！
    const activeShooterId = room.match.activeShooterId || room.match.players[room.match.currentTurnIndex]?.id;
    const shooterMember = room.members.find(m => m.id === activeShooterId);
    if (shooterMember?.cueSkin) {
      scene3d.setCueSkin(shooterMember.cueSkin);
    }

    // 播放回合結算音效與俱樂部現場觀眾反應（聲音掌聲＋4 位 3D 觀眾舉手鼓掌歡呼；徹底無語音廣播與進球干擾彈窗！）
    if (room.match.shotCount !== prevShotCount || room.match.phase !== prevPhase) {
      if (room.match.phase === 'frame_over' && prevPhase !== 'frame_over') {
        const isChamp = Boolean(room.match.isSeriesOver && (room.series?.raceTo || 1) > 1);
        const isChCleared = room.match.challenge?.result === 'cleared';
        const isChFailed = room.match.challenge?.result === 'failed';
        if (isChFailed) {
          sound.playFoulTone();
          sound.playAudienceReaction('ooh');
          scene3d.triggerAudienceCheer('ooh');
        } else if (isChamp || isChCleared) {
          sound.playChallengeClear();
          sound.playAudienceReaction('big');
          scene3d.triggerAudienceCheer('big');
        } else {
          sound.playWinFanfare();
          sound.playAudienceReaction('big');
          scene3d.triggerAudienceCheer('big');
        }
      } else if (room.match.lastEventType === 'foul' && prevEventType !== 'foul') {
        sound.playFoulTone();
        sound.playAudienceReaction('ooh');
        scene3d.triggerAudienceCheer('ooh');
      } else if (room.match.shotCount !== prevShotCount && room.match.lastShotAudience) {
        sound.playAudienceReaction(room.match.lastShotAudience);
        scene3d.triggerAudienceCheer(room.match.lastShotAudience);
      }
    }

    const myTurnNow = canControlCurrentTurn();
    // 線上房、人機對戰與錦標賽輪流切視角：輪到對手／AI 時自動退回「🚶 走動觀察」繞桌看對手打球；輪到自己時自動切回「瞄準」
    if ((room.roomType === 'online' || room.roomType === 'vs_ai' || room.roomType === 'tournament') && room.match.phase !== 'simulating' && room.match.phase !== 'frame_over') {
      if (wasMyTurnLastState !== myTurnNow) {
        if (myTurnNow && preferredCameraMode === 'walk') {
          preferredCameraMode = 'fp';
        } else if (!myTurnNow && (preferredCameraMode === 'fp' || wasMyTurnLastState === null)) {
          preferredCameraMode = 'walk';
          // 面向球桌母球站定位
          const cue = room.match.balls.find(b => b.id === 0);
          if (cue) {
            myWalkPose.yaw = Math.atan2(cue.z - myWalkPose.z, cue.x - myWalkPose.x);
            myWalkPose.pitch = -0.26;
            scene3d.setWalkPose(myWalkPose);
            syncAvatarToServer(true, false);
          }
        }
        wasMyTurnLastState = myTurnNow;
      }
    } else if (room.roomType !== 'online' && room.roomType !== 'vs_ai' && room.roomType !== 'tournament' && wasMyTurnLastState === null) {
      preferredCameraMode = 'fp';
      wasMyTurnLastState = true;
    }

    scene3d.setCameraMode(preferredCameraMode);
    ui.setCameraButtons(preferredCameraMode);

    // 輪到自己開始新的一桿時，自動把準心對向合理的目標球，並重置力道
    const turnKey = `${room.match.shotCount}-${room.match.currentTurnIndex}-${room.match.phase}`;
    if (turnKey !== lastRenderedMatchTurnKey) {
      lastRenderedMatchTurnKey = turnKey;
      if (myTurnNow && room.match.phase === 'aiming') {
        aim.angle = pickSmartInitialAngle(room.match);
        aim.power = 0;
        aim.elevation = 0;
        aim.charging = false;
        ui.setPowerUI(0);
        ui.setSpin(0, 0);
        ui.setElevationUI(0);
        syncAimToServer(true);
      }
    }
  } else {
    // 大廳背景預覽目前選定模式的 3D 球桌
    wasMyTurnLastState = null;
    scene3d.buildTable(room.settings.modeId);
  }

  ui.renderRoom(roomState, mySocketId, canControlCurrentTurn());
});

socket.on('cue_placed', ({ x, z, phase }) => {
  if (!roomState?.match) return;
  const cue = roomState.match.balls.find(b => b.id === 0);
  if (cue) {
    cue.x = x;
    cue.z = z;
    cue.pocketed = false;
  }
  roomState.match.phase = phase;
  scene3d.syncBalls(roomState.match.balls, roomState.match.modeId, true);
  if (canControlCurrentTurn() && phase === 'aiming') {
    aim.angle = pickSmartInitialAngle(roomState.match);
    syncAimToServer(true);
  }
  ui.renderRoom(roomState, mySocketId, canControlCurrentTurn());
});

socket.on('aim_sync', (data) => {
  remoteAim = { ...remoteAim, ...data };
});

socket.on('avatar_sync', (pose) => {
  if (!pose || pose.id === mySocketId) return;
  scene3d.applyRemoteAvatarPose(pose);
});

socket.on('shot_fired', ({ shooterId, angle, power, spinY = 0, elevation = 0, breakSpeedKmh = 0, wasBreakShot = false, miscue = false, chalkLevel = null }) => {
  if (roomState?.match) {
    roomState.match.phase = 'simulating';
  }
  focusZoomToggled = false;
  ui.setFocusZoomButton(false);
  // 擊球瞬間自動收起上一桿鷹眼軌跡避免殘影遮擋滾球（等這桿停球後隨時可按 H 開啟最新軌跡！）
  if (hawkEyeOpen) {
    hawkEyeOpen = false;
    scene3d.setHawkEyeVisible(false);
    ui.setHawkEyeButton(false);
  }
  if (miscue) {
    sound.playMiscueSound();
    ui.showToast('⚠️ 皮頭巧克不足滑桿了！按 X 擦巧克補滿 100% 抓力');
  } else {
    sound.playCueStrike(power);
    if (wasBreakShot && power >= 0.50) {
      sound.playBreakExplosion(power);
    }
  }
  if (chalkLevel !== null && (shooterId === mySocketId || roomState?.roomType === 'local2p')) {
    ui.setChalkLevelUI(chalkLevel, prefs.chalkWear !== false);
  }
  if (breakSpeedKmh > 0) {
    ui.showBreakSpeed(breakSpeedKmh);
    if (shooterId === mySocketId && careerProfile && breakSpeedKmh > (careerProfile.bestBreakSpeedKmh || 0)) {
      careerProfile.bestBreakSpeedKmh = breakSpeedKmh;
      saveCareerAndSync();
    }
  }
  scene3d.triggerCueStrike(angle, power, shooterId, elevation, spinY);
  ui.renderRoom(roomState, mySocketId, canControlCurrentTurn());
});

socket.on('shot_replay', (replayData) => {
  if (!replayData) return;
  const manual = Boolean(window.__manualReplay);
  window.__manualReplay = false;
  if (!manual && replayData.highlight && !prefs.autoReplay) return;
  ui.setReplayBanner(true);
  scene3d.startReplay(replayData, () => {
    ui.setReplayBanner(false);
  });
});

socket.on('physics_frame', ({ balls, audio }) => {
  if (!roomState?.match) return;
  let totalSpeed = 0;
  let fastestBall = null;
  let maxBallSpeed = 0;
  const map = new Map(balls.map(b => [b.id, b]));
  for (const b of roomState.match.balls) {
    const next = map.get(b.id);
    if (next) {
      Object.assign(b, next);
      if (!b.pocketed && (b.y || 0) < 0.002) {
        const spd = Math.hypot(b.vx || 0, b.vz || 0);
        totalSpeed += spd;
        if (spd > maxBallSpeed) { maxBallSpeed = spd; fastestBall = b; }
      }
    }
  }
  sound.updateRollingSound(totalSpeed);
  scene3d.syncBalls(roomState.match.balls, roomState.match.modeId, false);

  if (audio) {
    if (audio.maxBallHit > 0.04) {
      sound.playBallHit(audio.maxBallHit);
      if (audio.maxBallHit > 2.2 && fastestBall) {
        scene3d.spawnImpactSpark(fastestBall.x, fastestBall.z, audio.maxBallHit);
      }
    }
    if (audio.maxRailHit > 0.05) sound.playRailHit(audio.maxRailHit);
    if (audio.pocketed && audio.pocketed.length > 0) {
      const geom = getTableGeometry(roomState.match.modeId);
      for (const p of audio.pocketed) {
        const existingInPocket = roomState.match.balls.filter(
          b => b.pocketed && b.pocketId === p.pocketId && b.id !== p.ballId
        ).length;
        sound.playPocketDrop(p.speed ?? 1.4, existingInPocket);
        const pk = geom.pockets.find(k => k.id === p.pocketId);
        if (pk) scene3d.spawnPocketGlow(pk.x, pk.z);
      }
    }
  }
});

socket.on('avatar_chalk_rub', ({ id, chalkLevel = 100 }) => {
  scene3d.triggerAvatarChalkRub(id);
  sound.playChalkRub();
  if (id === mySocketId || roomState?.roomType === 'local2p') {
    ui.setChalkLevelUI(chalkLevel, prefs.chalkWear !== false);
  }
});

socket.on('avatar_smoke', ({ id, name }) => {
  const isSelf = id === mySocketId || (roomState?.roomType === 'local2p');
  scene3d.triggerAvatarSmoke(id, isSelf);
  sound.playSmokeSound();
  ui.showToast(isSelf ? '🚬 點了一支菸，吞雲吐霧放鬆一下～' : `🚬 ${name} 正在從容地抽菸思考球路...`);
});

// 👑 俱樂部 8 強錦標賽輪次結算與巨額段位獎勵積分入帳！
socket.on('tournament_update', ({ tournament, roundResult }) => {
  if (!tournament || !roundResult || !careerProfile) return;
  const prevRankId = getRankInfo(careerProfile).tier.id;
  if (roundResult.bonusPts > 0) {
    careerProfile.tournamentBonusPts = (careerProfile.tournamentBonusPts || 0) + roundResult.bonusPts;
  }
  if (roundResult.playerWon) {
    careerProfile.tournamentMatchWins = (careerProfile.tournamentMatchWins || 0) + 1;
  }
  if (roundResult.isChampion) {
    careerProfile.tournamentWins = (careerProfile.tournamentWins || 0) + 1;
    sound.playChallengeClear();
    sound.playAudienceReaction('big');
    scene3d.triggerAudienceCheer('big');
    ui.showToast(`👑 恭喜稱霸【${tournament.tierName}】！狂領 +${roundResult.bonusPts} 巨額獎勵積分！`);
  } else if (roundResult.playerWon) {
    ui.showToast(`🔥 錦標賽晉級（${roundResult.placementLabel}）！獲得 +${roundResult.bonusPts} 額外積分！`);
  } else if (roundResult.bonusPts > 0) {
    ui.showToast(`🏁 ${roundResult.placementLabel} · 獲得 +${roundResult.bonusPts} 錦標賽獎勵積分`);
  }
  const nextRank = getRankInfo(careerProfile);
  if (nextRank.tier.id !== prevRankId) {
    sound.playChallengeClear();
    ui.showToast(`🎉 段位晉升！解鎖【${nextRank.tier.icon} ${nextRank.tier.name}】稱號！`);
  }
  saveCareerAndSync();
  ui.renderTournamentModal(tournament);
});

socket.on('chat_message', (msg) => {
  ui.appendChatMessage(msg);
});

socket.on('chalk_toss', ({ sender, targetX, targetZ }) => {
  scene3d.spawnChalkToss(targetX, targetZ);
  ui.showToast(`${sender} 丟了一塊巧克粉！`);
});

socket.on('avatar_taunt', ({ id, name, tauntId, label }) => {
  const isSelf = id === mySocketId || (roomState?.roomType === 'local2p');
  scene3d.triggerAvatarTaunt(id, tauntId, label);
  sound.playTauntSound(tauntId);
  if (isSelf) {
    ui.showToast(`你對對手比出了：${label}`);
  } else {
    ui.showToast(`${name}：${label}`);
  }
});

// 🔥 限時出桿計時器即時倒數 ＋ 最後 5 秒心跳聲效
socket.on('shot_clock', (clock) => {
  if (roomState) roomState.shotClock = clock;
  const active = Boolean(roomState?.match && roomState.match.phase !== 'frame_over');
  ui.updateShotClock(clock, canControlCurrentTurn() && active);
  if (clock?.enabled && !clock.paused && clock.remainingSec > 0) {
    if (clock.remainingSec <= 5) {
      sound.playClockTick(true);
    } else if (clock.remainingSec <= 10) {
      sound.playClockTick(false);
    }
  }
});

socket.on('shot_clock_extension', ({ name, addedSec }) => {
  sound.playExtensionChime();
  sound.speakReferee(`${name} 使用加時，延長 ${addedSec} 秒！`);
  ui.showToast(`⏱ ${name} 啟動加時特權！+${addedSec} 秒！`);
});

// 🏆 接收伺服器單桿生涯遙測並自動升級個人生涯戰績、147 殿堂、特技統計與段位徽章！
socket.on('career_shot', (ev) => {
  if (!ev || !careerProfile) return;
  const prevRankId = getRankInfo(careerProfile).tier.id;
  const isMyShot = ev.shooterId === mySocketId;

  if (isMyShot) {
    careerProfile.totalShots += 1;
    if (ev.madePot) careerProfile.totalPots += 1;
    if (ev.potStreak > (careerProfile.bestStreak || 0)) careerProfile.bestStreak = ev.potStreak;
    if (ev.isBank) careerProfile.bankShots += 1;
    if (ev.isJump) careerProfile.jumpShots += 1;
    if (ev.isMasse) careerProfile.masseShots += 1;
    if (ev.isEscape) careerProfile.snookerEscapes += 1;
    if (ev.snookerBreak > (careerProfile.bestSnookerBreak || 0)) {
      careerProfile.bestSnookerBreak = ev.snookerBreak;
    }
    if (ev.snookerBreak >= 100 && ev.madePot && ev.snookerBreak - 7 < 100) {
      careerProfile.centuryBreaks += 1;
    }
    if (ev.snookerBreak >= 147 && ev.madePot) {
      careerProfile.max147Count += 1;
    }
    if (ev.clearTable) careerProfile.clearTables += 1;
  }

  // 殘局挑戰過關記錄
  if (ev.roomType === 'challenge' && ev.challengeResult === 'cleared' && ev.challengeId) {
    const prev = careerProfile.challengesCleared[ev.challengeId];
    if (!prev || ev.challengeShots < prev.bestShots) {
      careerProfile.challengesCleared[ev.challengeId] = {
        bestShots: ev.challengeShots,
        clearedAt: Date.now()
      };
    }
  }

  // 正式對戰勝負結算（排除單人練習與殘局挑戰）
  if (ev.frameOver && ev.roomType !== 'solo' && ev.roomType !== 'challenge' && roomState?.match) {
    const mySlot = roomState.match.players.find(p =>
      p.id === mySocketId || (p.roster && p.roster.some(r => r.id === mySocketId))
    );
    if (mySlot && ev.winnerId) {
      const won = ev.winnerId === mySlot.id;
      careerProfile.matchesPlayed += 1;
      if (won) {
        careerProfile.wins += 1;
        if (ev.doubles) careerProfile.doublesWins += 1;
      } else {
        careerProfile.losses += 1;
      }
      const mKey = ev.modeId || 'nineball';
      if (!careerProfile.modeStats[mKey]) careerProfile.modeStats[mKey] = { played: 0, wins: 0 };
      careerProfile.modeStats[mKey].played += 1;
      if (won) careerProfile.modeStats[mKey].wins += 1;
      if (won && (roomState.series?.raceTo || 1) > 1 && ((roomState.series?.scores?.[mySlot.id] || 0) + 1) >= roomState.series.raceTo) {
        careerProfile.raceTrophies += 1;
      }
    }
  }

  const nextRank = getRankInfo(careerProfile);
  if (nextRank.tier.id !== prevRankId) {
    sound.playChallengeClear();
    sound.speakReferee(`恭喜晉升全新段位：${nextRank.tier.name}！`);
    ui.showToast(`🎉 段位晉升！解鎖【${nextRank.tier.icon} ${nextRank.tier.name}】稱號！`);
  }
  saveCareerAndSync();
});

// =========================================================================
// 輔助功能：智慧初始瞄準方向、送出擊球、節流同步
// =========================================================================
function pickSmartInitialAngle(match) {
  const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return 0;

  let target = null;
  if (match.modeId === 'nineball') {
    target = getLowestNineBall(match.balls);
  } else if (match.modeId === 'eightball') {
    const me = match.players[match.currentTurnIndex];
    const grp = match.eightBallGroups[me?.id];
    const candidates = match.balls.filter(b => {
      if (b.id === 0 || b.pocketed) return false;
      if (match.eightBallOpen) return b.id !== 8;
      if (grp === 'solids') return b.id >= 1 && b.id <= 7;
      if (grp === 'stripes') return b.id >= 9 && b.id <= 15;
      return true;
    });
    target = pickClosestBall(cue, candidates) || match.balls.find(b => b.id === 8 && !b.pocketed);
  } else {
    // 司諾克
    const t = match.snookerTarget;
    const candidates = match.balls.filter(b => {
      if (b.id === 0 || b.pocketed) return false;
      if (t === 'red') return b.kind === 'red';
      if (t === 'any_color') return b.kind !== 'red';
      return b.kind === t;
    });
    target = pickClosestBall(cue, candidates);
  }

  if (!target) return 0;
  return Math.atan2(target.z - cue.z, target.x - cue.x);
}

function pickClosestBall(cue, list) {
  let best = null;
  let bestD = Infinity;
  for (const b of list) {
    const d = Math.hypot(b.x - cue.x, b.z - cue.z);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

/**
 * 按 N 或點「🎯 切球」時，依距離順序平滑循環切換瞄準到下一顆合法目標球（超適合黑八與 15 紅司諾克！）
 */
function cycleLegalTarget() {
  if (!canShootNow() || !roomState?.match) return;
  const match = roomState.match;
  const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
  if (!cue) return;
  let candidates = [];
  if (match.modeId === 'nineball') {
    const low = getLowestNineBall(match.balls);
    candidates = low ? [low] : [];
  } else if (match.modeId === 'eightball') {
    const me = match.players[match.currentTurnIndex];
    const grp = match.eightBallGroups[me?.id];
    candidates = match.balls.filter(b => {
      if (b.id === 0 || b.pocketed) return false;
      if (match.eightBallOpen) return b.id !== 8;
      if (grp === 'solids') return b.id >= 1 && b.id <= 7;
      if (grp === 'stripes') return b.id >= 9 && b.id <= 15;
      return true;
    });
    if (candidates.length === 0) {
      const eight = match.balls.find(b => b.id === 8 && !b.pocketed);
      if (eight) candidates = [eight];
    }
  } else {
    const t = match.snookerTarget;
    candidates = match.balls.filter(b => {
      if (b.id === 0 || b.pocketed) return false;
      if (match.snookerFreeBallActive) return true;
      if (t === 'red') return b.kind === 'red';
      if (t === 'any_color') return b.kind !== 'red';
      return b.kind === t;
    });
  }
  if (candidates.length === 0) return;
  candidates.sort((a, b) => Math.hypot(a.x - cue.x, a.z - cue.z) - Math.hypot(b.x - cue.x, b.z - cue.z));
  targetCycleIdx = (targetCycleIdx + 1) % candidates.length;
  const pick = candidates[targetCycleIdx];
  aim.angle = Math.atan2(pick.z - cue.z, pick.x - cue.x);
  syncAimToServer(true);
}

function syncAimToServer(force = false) {
  if (!canShootNow()) return;
  const now = performance.now();
  if (!force && now - lastAimSyncTs < 42) return;
  lastAimSyncTs = now;
  socket.emit('aim_update', {
    angle: aim.angle,
    power: aim.power,
    spinX: aim.spinX,
    spinY: aim.spinY,
    elevation: aim.elevation,
    charging: aim.charging
  });
}

function syncAvatarToServer(force = false, moving = false) {
  if (!roomState || roomState.roomType !== 'online') return;
  const now = performance.now();
  if (!force && now - lastAvatarSyncTs < 55) return;
  lastAvatarSyncTs = now;
  socket.emit('avatar_move', {
    x: myWalkPose.x,
    z: myWalkPose.z,
    yaw: myWalkPose.yaw,
    pitch: myWalkPose.pitch,
    eyeY: myWalkPose.eyeY,
    moving
  });
}

function cycleAimGuide() {
  if (!roomState) return;
  const order = ['full', 'short', 'off'];
  const current = localAimGuideOverride || roomState.settings.aimGuide || 'full';
  const next = order[(order.indexOf(current) + 1) % order.length];
  localAimGuideOverride = next;
  prefs.aimGuide = next;
  savePrefs();
  scene3d.setAimGuideMode(next);
  ui.setAimGuideButton(next);
  ui.syncPrefsUI(prefs);

  const labelMap = { full: '完整輔助線', short: '短輔助線', off: '已關閉輔助線' };
  ui.showToast(`🎯 ${labelMap[next]}`);
}

function fireShot(power) {
  if (!canShootNow()) return;
  if (!socket.connected) {
    ui.showToast('⚠️ 尚未連上伺服器，無法出桿！請啟動伺服器並重新整理頁面。');
    aim.power = 0;
    aim.charging = false;
    ui.setPowerUI(0);
    return;
  }
  sound.ensureContext();
  const p = Math.max(0.04, Math.min(1, power));
  const payload = {
    angle: aim.angle,
    power: p,
    spinX: aim.spinX,
    spinY: aim.spinY,
    elevation: aim.elevation,
    chalkWear: prefs.chalkWear !== false
  };
  aim.power = 0;
  aim.charging = false;
  ui.setPowerUI(0);
  socket.emit('shoot', payload, (res) => {
    if (!res?.ok && res?.error) ui.showToast(res.error);
  });
}

// =========================================================================
// 滑鼠與鍵盤互動控制
// =========================================================================
const canvas = scene3d.renderer.domElement;
let dragMode = null; // 'aim' | 'orbit' | null
let lastPointerX = 0;
let lastPointerY = 0;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  sound.ensureContext();
  // 點擊球桌畫面時取消工具列按鈕的鍵盤焦點，避免之後按空白鍵誤觸按鈕
  if (document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
  if (!roomState || roomState.status !== 'playing' || !roomState.match) return;

  // 若正處於擺放母球模式：左鍵直接擺放
  if (canControlCurrentTurn() && roomState.match.phase === 'placing' && e.button === 0) {
    const pt = scene3d.screenToTable(e.clientX, e.clientY);
    if (pt) {
      if (isValidCuePlacement(roomState.match.balls, roomState.match.modeId, pt.x, pt.z, roomState.match.placementRestriction)) {
        socket.emit('place_cue_ball', { x: pt.x, z: pt.z, confirm: true }, (res) => {
          if (!res?.ok && res?.error) ui.showToast(res.error);
        });
      } else {
        ui.showToast('請將母球擺放在藍色有效區域內的空位！');
      }
    }
    return;
  }

  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  canvas.setPointerCapture(e.pointerId);

  // 嚴格遵守玩家目前選擇的視角模式，絕不會因為滑一下滑鼠就擅自切去 3D 自由視角！
  if (preferredCameraMode === 'walk') {
    dragMode = 'walk_look';
  } else if (preferredCameraMode === 'orbit') {
    dragMode = (e.button === 0 && canShootNow()) ? 'aim' : 'orbit';
  } else if (preferredCameraMode === 'fp') {
    const startMouseStroke = canShootNow() && (
      (e.button === 2 && prefs.mouseStroke !== false) ||
      (e.button === 0 && mouseStrokeLeftMode)
    );
    if (startMouseStroke) {
      dragMode = 'mouse_stroke';
      mouseStrokeStartY = e.clientY;
      mouseStrokeMaxPull = 0;
      aim.charging = true;
      aim.power = 0;
      ui.setPowerUI(0);
    } else if (e.button === 0 && canShootNow()) {
      dragMode = 'aim';
    } else if (e.button === 2) {
      // 未啟用滑鼠推拉桿時，右鍵拖曳原地站起環顧（走動觀察），絕不跳去 3D 自由
      setActiveCameraMode('walk');
      dragMode = 'walk_look';
    } else {
      dragMode = null;
    }
  } else {
    // 俯視角只調整瞄準，不亂切視角
    dragMode = (e.button === 0 && canShootNow()) ? 'aim' : null;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (canControlCurrentTurn() && roomState?.match?.phase === 'placing') {
    hoverPlacePos = scene3d.screenToTable(e.clientX, e.clientY);
    return;
  }

  if (!dragMode) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;

  if (dragMode === 'mouse_stroke') {
    if (!canShootNow()) {
      dragMode = null;
      aim.charging = false;
      aim.power = 0;
      ui.setPowerUI(0);
      return;
    }
    const pullPx = Math.max(0, e.clientY - mouseStrokeStartY);
    const pullPower = Math.min(1, pullPx / 230);
    mouseStrokeMaxPull = Math.max(mouseStrokeMaxPull, pullPower);
    // 真實往前推進出桿偵測（往下拉後快速往前推即乾脆俐落出桿！）
    if (mouseStrokeMaxPull >= 0.12 && dy < -15 && pullPower < mouseStrokeMaxPull * 0.45) {
      const fireP = Math.max(0.06, Math.min(1, mouseStrokeMaxPull));
      dragMode = null;
      mouseStrokeMaxPull = 0;
      fireShot(fireP);
      return;
    }
    aim.power = pullPower;
    aim.charging = pullPower > 0.01;
    ui.setPowerUI(pullPower);
    syncAimToServer();
    return;
  }

  if (dragMode === 'walk_look') {
    myWalkPose.yaw += dx * 0.0055;
    myWalkPose.pitch = Math.max(-1.05, Math.min(0.58, myWalkPose.pitch - dy * 0.0045));
    scene3d.setWalkPose(myWalkPose);
    syncAvatarToServer(false, false);
  } else if (dragMode === 'aim') {
    // 三段精密滑鼠微調（結合玩家設定之滑鼠靈敏度與 Shift 狙擊倍率！）
    const fine = e.altKey ? 0.04 : (e.shiftKey ? (prefs.shiftFactor || 0.12) : 1.0);
    aim.angle += dx * 0.0044 * (prefs.mouseSens || 1.0) * fine;
    if (scene3d.cameraMode === 'fp') {
      scene3d.fpElevation = Math.max(0.16, Math.min(0.85, scene3d.fpElevation + dy * 0.0018));
    }
    syncAimToServer();
  } else if (dragMode === 'orbit' && preferredCameraMode === 'orbit') {
    scene3d.orbitYaw += dx * 0.0065;
    scene3d.orbitPitch = Math.max(0.18, Math.min(1.42, scene3d.orbitPitch + dy * 0.0055));
  }
});

canvas.addEventListener('pointerup', () => {
  if (dragMode === 'mouse_stroke') {
    dragMode = null;
    mouseStrokeMaxPull = 0;
    aim.charging = false;
    if (aim.power >= 0.06 && canShootNow()) {
      fireShot(aim.power);
    } else {
      aim.power = 0;
      ui.setPowerUI(0);
      syncAimToServer(true);
    }
    return;
  }
  dragMode = null;
});
canvas.addEventListener('pointercancel', () => {
  if (dragMode === 'mouse_stroke') {
    aim.charging = false;
    aim.power = 0;
    ui.setPowerUI(0);
  }
  dragMode = null;
});

canvas.addEventListener('wheel', (e) => {
  if (!roomState || roomState.status !== 'playing') return;
  e.preventDefault();
  if (preferredCameraMode === 'walk') {
    myWalkPose.eyeY = Math.max(1.10, Math.min(1.62, myWalkPose.eyeY - e.deltaY * 0.0005));
    scene3d.setWalkPose(myWalkPose);
    syncAvatarToServer(false, false);
  } else if (scene3d.cameraMode === 'orbit') {
    scene3d.orbitDist = Math.max(1.3, Math.min(5.2, scene3d.orbitDist + e.deltaY * 0.0015));
  } else if (scene3d.cameraMode === 'fp') {
    scene3d.fpElevation = Math.max(0.16, Math.min(0.85, scene3d.fpElevation + e.deltaY * 0.0004));
  }
}, { passive: false });

window.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  const tag = active?.tagName;
  // 僅在文字輸入框／下拉選單輸入時略過快捷鍵；仰角滑桿 (<input type="range">) 不應攔截空白鍵出桿！
  const isTextInput = tag === 'TEXTAREA' || tag === 'SELECT' ||
    (tag === 'INPUT' && active.type !== 'range' && active.type !== 'checkbox' && active.type !== 'button');
  if (isTextInput) return;
  if (tag === 'INPUT' && active.type === 'range') {
    active.blur();
  }

  keysDown.add(e.code);

  if (e.code === 'KeyE' && roomState?.status === 'playing') {
    // 像《九球輪盤賭》一樣：按 E 在「起身自由走動觀察」與「俯身瞄準出桿」之間快速切換！
    if (preferredCameraMode === 'walk') {
      if (canControlCurrentTurn()) {
        setActiveCameraMode('fp');
      } else {
        ui.showToast('目前輪到對手擊球，可自由走動圍觀！');
      }
    } else {
      setActiveCameraMode('walk');
    }
  } else if ((e.code === 'KeyW' || e.code === 'KeyS') && roomState?.status === 'playing' && preferredCameraMode === 'fp') {
    // 在第一人稱瞄準時按 W/S 直接起身進入自由走動觀察！
    setActiveCameraMode('walk');
  } else if (e.code === 'KeyV' && roomState?.status === 'playing') {
    const order = ['fp', 'walk', 'orbit', 'top'];
    const next = order[(order.indexOf(preferredCameraMode) + 1) % order.length];
    setActiveCameraMode(next);
  } else if (e.code === 'KeyB' && canControlCurrentTurn() && (roomState?.match?.ballInHand || roomState?.roomType === 'solo')) {
    const nextPlacing = roomState.match.phase !== 'placing';
    socket.emit('set_placing_mode', nextPlacing);
  } else if (e.code === 'KeyR' && roomState?.roomType === 'challenge' && roomState?.status === 'playing') {
    socket.emit('retry_challenge');
  } else if (e.code === 'KeyR' && roomState?.roomType === 'solo' && roomState?.canUndo && roomState?.status === 'playing') {
    socket.emit('undo_shot', (res) => {
      if (!res?.ok && res?.error) ui.showToast(res.error);
      else ui.showToast('🔁 已還原上一球位，可重新演練！');
    });
  } else if (e.code === 'KeyH' && roomState?.status === 'playing' && roomState?.lastShotHawkEye) {
    hawkEyeOpen = !hawkEyeOpen;
    scene3d.setHawkEyeVisible(hawkEyeOpen);
    ui.setHawkEyeButton(hawkEyeOpen);
    ui.showToast(hawkEyeOpen ? '🔬 已開啟 3D 鷹眼軌跡' : '已關閉 3D 鷹眼軌跡');
  } else if (e.code === 'KeyN' && canShootNow()) {
    cycleLegalTarget();
  } else if (e.code === 'KeyX' && roomState?.status === 'playing') {
    sound.ensureContext();
    socket.emit('chalk_rub');
  } else if (e.code === 'KeyK' && roomState?.status === 'playing') {
    sound.ensureContext();
    socket.emit('avatar_smoke');
  } else if (e.code === 'KeyF' && roomState?.status === 'playing') {
    // 一鍵快捷嘲諷（按 F 直接對著對手做出帥氣／欠揍的 3D 紳士嘲諷動作！）
    socket.emit('avatar_taunt', { tauntId: lastSelectedTaunt });
  } else if (e.code === 'KeyT' && roomState?.status === 'playing' && roomState.roomType !== 'solo') {
    socket.emit('chalk_toss', {
      targetX: (Math.random() - 0.5) * 1.4,
      targetZ: (Math.random() - 0.5) * 0.7
    });
  } else if (e.code === 'Tab' && roomState?.status === 'playing') {
    e.preventDefault();
    ui.toggleMinimap();
  } else if (e.code === 'KeyG' && roomState?.status === 'playing') {
    cycleAimGuide();
  } else if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    ui.setMutedButton(sound.muted);
  } else if (e.code === 'Space' || e.key === ' ') {
    if (roomState?.status === 'playing') {
      e.preventDefault();
      if (document.activeElement?.tagName === 'BUTTON') {
        document.activeElement.blur();
      }
      if (canShootNow()) {
        scene3d.cancelTauntPreview();
        if (!spaceCharging && !spaceCanceled) {
          spaceCharging = true;
          spaceChargeDir = 1;
          aim.power = 0.08;
          aim.charging = true;
          ui.setPowerUI(aim.power);
        }
      } else if (canControlCurrentTurn() && roomState?.match?.phase === 'placing') {
        ui.showToast('請先在藍色區域點擊擺放母球（或按 B 切回瞄準模式）！');
      } else if (canControlCurrentTurn() && preferredCameraMode === 'walk') {
        // 輪到自己但正在走動看球，按空白鍵時貼心提示切回瞄準
        setActiveCameraMode('fp');
        ui.showToast('已切回第一人稱瞄準，再按住空白鍵即可出桿！');
      }
    }
  } else if (e.code === 'Escape' && !roomState) {
    ui.closeHomeSubpanel?.();
  } else if (e.code === 'Escape' && (spaceCharging || dragMode === 'mouse_stroke')) {
    spaceCharging = false;
    spaceCanceled = true;
    if (dragMode === 'mouse_stroke') dragMode = null;
    mouseStrokeMaxPull = 0;
    aim.power = 0;
    aim.charging = false;
    ui.setPowerUI(0);
    syncAimToServer(true);
    ui.showToast('已取消出桿');
  }
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  if (e.code === 'KeyC' && preferredCameraMode === 'walk') {
    crouchStandReturning = true;
  }
  if (e.code === 'Space' || e.key === ' ') {
    if (spaceCharging) {
      e.preventDefault();
      spaceCharging = false;
      aim.charging = false;
      if (!spaceCanceled && canShootNow()) {
        fireShot(aim.power);
      } else {
        aim.power = 0;
        ui.setPowerUI(0);
      }
    }
    spaceCanceled = false;
  }
});

window.addEventListener('blur', () => {
  keysDown.clear();
  if (spaceCharging) {
    spaceCharging = false;
    spaceCanceled = false;
    aim.power = 0;
    aim.charging = false;
    ui.setPowerUI(0);
  }
});

window.addEventListener('resize', () => scene3d.resize());

// =========================================================================
// 主更新循環（60fps+ 渲染與鍵盤連按微調）
// =========================================================================
let lastTime = performance.now();
let fpsFrames = 0;
let fpsSampleStart = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // 即時 FPS 幀率量測（每 350ms 平滑更新，自動對應螢幕 60Hz / 120Hz / 144Hz / 240Hz！）
  fpsFrames += 1;
  const fpsElapsed = now - fpsSampleStart;
  if (fpsElapsed >= 350) {
    ui.setFpsBadge((fpsFrames * 1000) / fpsElapsed);
    fpsFrames = 0;
    fpsSampleStart = now;
  }

  // 自由走動觀察模式：WASD 繞著球桌走動、C 鍵彎腰低頭看球路
  if (roomState?.status === 'playing' && preferredCameraMode === 'walk') {
    let moveFwd = 0;
    let moveRight = 0;
    if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) moveFwd += 1;
    if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) moveFwd -= 1;
    if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) moveRight += 1;
    if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) moveRight -= 1;

    let eyeChanged = false;
    if (keysDown.has('KeyC')) {
      crouchStandReturning = false;
      if (Math.abs(myWalkPose.eyeY - 1.14) > 0.004) {
        myWalkPose.eyeY += (1.14 - myWalkPose.eyeY) * Math.min(1, dt * 8);
        eyeChanged = true;
      }
    } else if (crouchStandReturning) {
      if (Math.abs(myWalkPose.eyeY - 1.56) > 0.005) {
        myWalkPose.eyeY += (1.56 - myWalkPose.eyeY) * Math.min(1, dt * 8);
        eyeChanged = true;
      } else {
        myWalkPose.eyeY = 1.56;
        crouchStandReturning = false;
        eyeChanged = true;
      }
    }

    const isMoving = moveFwd !== 0 || moveRight !== 0;
    if (isMoving) {
      const len = Math.hypot(moveFwd, moveRight) || 1;
      const f = moveFwd / len;
      const r = moveRight / len;
      const walkSpeed = (keysDown.has('ShiftLeft') || keysDown.has('ShiftRight')) ? 1.15 : 2.15;
      const cosY = Math.cos(myWalkPose.yaw);
      const sinY = Math.sin(myWalkPose.yaw);
      const dx = (cosY * f - sinY * r) * walkSpeed * dt;
      const dz = (sinY * f + cosY * r) * walkSpeed * dt;

      const clamped = clampAvatarPosition(myWalkPose.x + dx, myWalkPose.z + dz, roomState.settings.modeId);
      myWalkPose.x = clamped.x;
      myWalkPose.z = clamped.z;
    }

    if (isMoving || eyeChanged) {
      scene3d.setWalkPose(myWalkPose);
      syncAvatarToServer(false, isMoving);
    } else if (wasWalkingLastFrame) {
      // 剛停下腳步時立即同步一次靜止狀態，讓對方看到雙腳立刻停住
      syncAvatarToServer(true, false);
    }
    wasWalkingLastFrame = isMoving;
  } else if (canShootNow()) {
    // 鍵盤三段超精密左右微調（套用玩家設定之鍵盤靈敏度與 Shift 狙擊倍率！）＋ 右側 ◀▶ 長按平滑微調！
    const isAlt = keysDown.has('AltLeft') || keysDown.has('AltRight');
    const isShift = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
    const fine = isAlt ? 0.04 : (isShift ? (prefs.shiftFactor || 0.12) : 1.0);
    const keySpd = 0.90 * (prefs.keySens || 1.0);
    let moved = false;
    if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) {
      aim.angle -= keySpd * fine * dt;
      moved = true;
    }
    if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) {
      aim.angle += keySpd * fine * dt;
      moved = true;
    }
    if (nudgeHoldDir !== 0) {
      aim.angle += nudgeHoldDir * 0.075 * dt;
      moved = true;
    }
    // Q 抬高球桿仰角（跳球／大弧線扎桿）、Z 放低仰角（搭配 Shift 可 1° 細調）
    const elevRate = isShift ? 0.16 : 0.65;
    if (keysDown.has('KeyQ')) {
      aim.elevation = Math.min(1, aim.elevation + elevRate * dt);
      ui.setElevationUI(aim.elevation);
      moved = true;
    }
    if (keysDown.has('KeyZ')) {
      aim.elevation = Math.max(0, aim.elevation - elevRate * dt);
      ui.setElevationUI(aim.elevation);
      moved = true;
    }
    if (moved) syncAimToServer();

    // 瞄準光學放大鏡（按住 Ctrl 或點擊放大鈕，純 FOV 平滑縮放，絕不運鏡！）
    const ctrlZoom = keysDown.has('ControlLeft') || keysDown.has('ControlRight');
    scene3d.setFocusZoom(ctrlZoom || focusZoomToggled);

    // 空白鍵精密控力蓄力條（套用玩家設定之蓄力速度；Shift+Space 超慢速精準鎖定百分比！）
    if (spaceCharging) {
      const baseCharge = isShift ? 0.22 : (aim.power < 0.35 ? 0.42 : 0.88);
      const chargeSpeed = baseCharge * (prefs.chargeSpeed || 1.0);
      aim.power += spaceChargeDir * chargeSpeed * dt;
      if (aim.power >= 1) {
        aim.power = 1;
        spaceChargeDir = -1;
      } else if (aim.power <= 0.06) {
        aim.power = 0.06;
        spaceChargeDir = 1;
      }
      ui.setPowerUI(aim.power);
      syncAimToServer();
    }
  } else {
    scene3d.setFocusZoom(false);
  }

  // 在首頁時啟動 3A 沉浸展示舞台（左 40% 毛玻璃選單 ＋ 右 60% 即時 3D 紳士與球桌！）；在大廳背景緩慢環繞
  if (!roomState || roomState.status !== 'playing') {
    if (!roomState) {
      scene3d.setCameraMode('home_showcase');
    } else {
      scene3d.setCameraMode('orbit');
      scene3d.orbitYaw += dt * 0.14;
      scene3d.orbitPitch = 0.56;
    }
    scene3d.setRenderState({
      phase: 'lobby',
      showCue: false,
      isPlacing: false,
      avatarContext: {
        viewerId: mySocketId,
        shooterId: null,
        phase: 'lobby',
        shooterAimAngle: 0,
        shooterInWalkMode: false,
        local2pMode: false
      }
    });
  } else if (roomState.match) {
    const myTurn = canControlCurrentTurn();
    const displayAim = myTurn ? aim : remoteAim;
    const placing = myTurn && roomState.match.phase === 'placing';
    const currentShooter = roomState.match.players[roomState.match.currentTurnIndex];
    // 當輪到自己且在走動模式時，將自己的本地走動位置即時反映到自己的 3D 人像上（給切換 3D 自由時觀看）
    const meEntry = scene3d.avatarManager.avatars.get(mySocketId);
    if (meEntry && preferredCameraMode === 'walk') {
      meEntry.targetX = myWalkPose.x;
      meEntry.targetZ = myWalkPose.z;
      meEntry.targetYaw = myWalkPose.yaw;
      meEntry.targetPitch = myWalkPose.pitch;
      meEntry.targetEyeY = myWalkPose.eyeY;
    }
    scene3d.setRenderState({
      phase: roomState.match.phase,
      aim: displayAim,
      showCue: roomState.match.phase === 'aiming' && !(myTurn && preferredCameraMode === 'walk'),
      isPlacing: placing,
      placementRestriction: roomState.match.placementRestriction,
      hoverPlacePos: placing ? hoverPlacePos : null,
      avatarContext: {
        viewerId: mySocketId,
        shooterId: roomState.match.activeShooterId || currentShooter?.id || null,
        winnerId: roomState.match.winnerId || null,
        phase: roomState.match.phase,
        shooterAimAngle: displayAim.angle,
        shooterInWalkMode: myTurn && preferredCameraMode === 'walk',
        local2pMode: roomState.roomType === 'local2p'
      }
    });
    // 即時繪製戰術俯視小地圖（同步自訂檯呢配色）
    const activeFelt = FELT_THEMES[scene3d.feltTheme]?.felt || null;
    ui.renderMinimap(roomState.match, displayAim.angle, roomState.match.phase === 'aiming', activeFelt);
  }

  scene3d.render(dt);
}

requestAnimationFrame(animate);
