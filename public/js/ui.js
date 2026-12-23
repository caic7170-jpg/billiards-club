/**
 * 介面 HUD、大廳、母球打點盤、計分板、聊天室與規則說明控制
 */
import { GAME_MODES, POOL_BALL_COLORS, SNOOKER_COLORS, QUICK_EMOTES, getTableGeometry } from '/shared/constants.js';

export class UIController {
  constructor(callbacks) {
    this.cb = callbacks;
    this.el = {
      // 大廳畫面
      homeOverlay: document.getElementById('home-overlay'),
      playerNameInput: document.getElementById('player-name-input'),
      player2NameInput: document.getElementById('player2-name-input'),
      player2Row: document.getElementById('player2-row'),
      modeCards: document.querySelectorAll('.mode-card'),
      aimGuideSelect: document.getElementById('aim-guide-select'),
      feltThemeSelect: document.getElementById('felt-theme-select'),
      cueSkinSelect: document.getElementById('cue-skin-select'),
      hatStyleSelect: document.getElementById('hat-style-select'),
      accentColorSelect: document.getElementById('accent-color-select'),
      callPocketCheck: document.getElementById('call-pocket-check'),
      btnCreateOnline: document.getElementById('btn-create-online'),
      aiLevelSelect: document.getElementById('ai-level-select'),
      btnStartAI: document.getElementById('btn-start-ai'),
      btnStartSolo: document.getElementById('btn-start-solo'),
      btnStartLocal2p: document.getElementById('btn-start-local2p'),
      joinCodeInput: document.getElementById('join-code-input'),
      btnJoinRoom: document.getElementById('btn-join-room'),
      homeError: document.getElementById('home-error'),

      // 房間等候大廳
      lobbyOverlay: document.getElementById('lobby-overlay'),
      lobbyRoomCode: document.getElementById('lobby-room-code'),
      btnCopyInvite: document.getElementById('btn-copy-invite'),
      lobbyModeSelect: document.getElementById('lobby-mode-select'),
      lobbyAimSelect: document.getElementById('lobby-aim-select'),
      lobbyModeDesc: document.getElementById('lobby-mode-desc'),
      lobbyMembers: document.getElementById('lobby-members'),
      btnToggleRole: document.getElementById('btn-toggle-role'),
      btnStartMatch: document.getElementById('btn-start-match'),
      btnLeaveLobby: document.getElementById('btn-leave-lobby'),

      // 遊戲內 HUD
      hudRoot: document.getElementById('hud-root'),
      hudRoomBadge: document.getElementById('hud-room-badge'),
      hudModeBadge: document.getElementById('hud-mode-badge'),
      btnToggleMinimap: document.getElementById('btn-toggle-minimap'),
      minimapBox: document.getElementById('minimap-box'),
      minimapCanvas: document.getElementById('minimap-canvas'),
      hudScoreboard: document.getElementById('hud-scoreboard'),
      hudTargetHint: document.getElementById('hud-target-hint'),
      hudEventBanner: document.getElementById('hud-event-banner'),
      callPocketBar: document.getElementById('call-pocket-bar'),
      callPocketBtns: document.querySelectorAll('#call-pocket-bar .pro-chip'),
      snookerFoulBar: document.getElementById('snooker-foul-bar'),
      btnSnookerPlay: document.getElementById('btn-snooker-play'),
      btnSnookerReplay: document.getElementById('btn-snooker-replay'),
      btnSnookerFreeball: document.getElementById('btn-snooker-freeball'),
      hudBallRack: document.getElementById('hud-ball-rack'),

      // 右上工具列
      btnCamFp: document.getElementById('btn-cam-fp'),
      btnCamWalk: document.getElementById('btn-cam-walk'),
      btnCamOrbit: document.getElementById('btn-cam-orbit'),
      btnCamTop: document.getElementById('btn-cam-top'),
      controlsHint: document.getElementById('controls-hint'),
      btnTaunt: document.getElementById('btn-taunt'),
      tauntPopover: document.getElementById('taunt-popover'),
      tauntOptBtns: document.querySelectorAll('.taunt-opt'),
      btnChalkToss: document.getElementById('btn-chalk-toss'),
      btnUndo: document.getElementById('btn-undo'),
      btnPlaceCue: document.getElementById('btn-place-cue'),
      btnAimGuide: document.getElementById('btn-aim-guide'),
      btnFeltTheme: document.getElementById('btn-felt-theme'),
      btnCueSkin: document.getElementById('btn-cue-skin'),
      btnReplay: document.getElementById('btn-replay'),
      btnConcede: document.getElementById('btn-concede'),
      btnRulesModal: document.getElementById('btn-rules-modal'),
      btnBgm: document.getElementById('btn-bgm'),
      btnMute: document.getElementById('btn-mute'),
      btnBackLobby: document.getElementById('btn-back-lobby'),
      btnExitRoom: document.getElementById('btn-exit-room'),

      // 擊球控制面板（力道桿＋母球旋轉盤）
      shotControls: document.getElementById('shot-controls'),
      powerTrack: document.getElementById('power-track'),
      powerFill: document.getElementById('power-fill'),
      powerValue: document.getElementById('power-value'),
      btnFireShot: document.getElementById('btn-fire-shot'),
      spinPad: document.getElementById('spin-pad'),
      spinDot: document.getElementById('spin-dot'),
      btnResetSpin: document.getElementById('btn-reset-spin'),
      elevSlider: document.getElementById('elev-slider'),
      elevDeg: document.getElementById('elev-deg'),
      btnResetElev: document.getElementById('btn-reset-elev'),
      replayBanner: document.getElementById('replay-banner'),
      btnSkipReplay: document.getElementById('btn-skip-replay'),

      // 本局結束浮窗
      frameOverModal: document.getElementById('frame-over-modal'),
      frameOverTitle: document.getElementById('frame-over-title'),
      frameOverDesc: document.getElementById('frame-over-desc'),
      frameOverStats: document.getElementById('frame-over-stats'),
      btnNextFrame: document.getElementById('btn-next-frame'),
      btnFrameBackLobby: document.getElementById('btn-frame-back-lobby'),

      // 聊天室
      chatPanel: document.getElementById('chat-panel'),
      chatMessages: document.getElementById('chat-messages'),
      chatEmotes: document.getElementById('chat-emotes'),
      chatForm: document.getElementById('chat-form'),
      chatInput: document.getElementById('chat-input'),
      btnToggleChat: document.getElementById('btn-toggle-chat'),

      // 規則彈窗
      rulesModal: document.getElementById('rules-modal'),
      btnCloseRules: document.getElementById('btn-close-rules'),

      toast: document.getElementById('toast')
    };

    this.selectedMode = 'nineball';
    this.spinX = 0;
    this.spinY = 0;
    this.toastTimer = null;

    this.bindEvents();
    this.renderQuickEmotes();
  }

  bindEvents() {
    // 模式卡片選擇
    this.el.modeCards.forEach((card) => {
      card.addEventListener('click', () => {
        this.el.modeCards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        this.selectedMode = card.dataset.mode;
      });
    });

    this.el.feltThemeSelect.addEventListener('change', () => {
      this.cb.onFeltThemeChange(this.el.feltThemeSelect.value);
    });
    this.el.cueSkinSelect.addEventListener('change', () => {
      this.cb.onCueSkinChange(this.el.cueSkinSelect.value);
    });

    const getCustomOpts = () => ({
      cueSkin: this.el.cueSkinSelect.value,
      hatStyle: this.el.hatStyleSelect.value,
      colorIndex: Number(this.el.accentColorSelect.value) || 0,
      callPocket8: this.el.callPocketCheck.checked
    });

    // 首頁按鈕
    this.el.btnCreateOnline.addEventListener('click', () => {
      this.cb.onCreateRoom({
        roomType: 'online',
        modeId: this.selectedMode,
        playerName: this.el.playerNameInput.value,
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });

    this.el.btnStartAI.addEventListener('click', () => {
      this.cb.onCreateRoom({
        roomType: 'vs_ai',
        modeId: this.selectedMode,
        aiLevel: this.el.aiLevelSelect.value,
        playerName: this.el.playerNameInput.value || '球手 1',
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });

    this.el.btnStartSolo.addEventListener('click', () => {
      this.cb.onCreateRoom({
        roomType: 'solo',
        modeId: this.selectedMode,
        playerName: this.el.playerNameInput.value || '練習模式',
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });

    this.el.btnStartLocal2p.addEventListener('click', () => {
      this.cb.onCreateRoom({
        roomType: 'local2p',
        modeId: this.selectedMode,
        playerName: this.el.playerNameInput.value || '玩家 1',
        player2Name: this.el.player2NameInput.value || '玩家 2',
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });

    this.el.btnJoinRoom.addEventListener('click', () => {
      this.cb.onJoinRoom({
        code: this.el.joinCodeInput.value,
        playerName: this.el.playerNameInput.value,
        ...getCustomOpts()
      });
    });
    this.el.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.el.btnJoinRoom.click();
    });

    // 等候大廳操作
    this.el.btnCopyInvite.addEventListener('click', () => this.cb.onCopyInvite());
    this.el.lobbyModeSelect.addEventListener('change', () => {
      this.cb.onUpdateSettings({ modeId: this.el.lobbyModeSelect.value });
    });
    this.el.lobbyAimSelect.addEventListener('change', () => {
      this.cb.onUpdateSettings({ aimGuide: this.el.lobbyAimSelect.value });
    });
    this.el.btnToggleRole.addEventListener('click', () => this.cb.onToggleRole());
    this.el.btnStartMatch.addEventListener('click', () => this.cb.onStartMatch());
    this.el.btnLeaveLobby.addEventListener('click', () => this.cb.onLeaveRoom());

    // 遊戲內工具列
    this.el.btnCamFp.addEventListener('click', () => this.cb.onCameraMode('fp'));
    this.el.btnCamWalk.addEventListener('click', () => this.cb.onCameraMode('walk'));
    this.el.btnCamOrbit.addEventListener('click', () => this.cb.onCameraMode('orbit'));
    this.el.btnCamTop.addEventListener('click', () => this.cb.onCameraMode('top'));
    this.el.btnTaunt.addEventListener('click', (e) => {
      e.stopPropagation();
      this.el.tauntPopover.classList.toggle('hidden');
      this.el.btnTaunt.blur();
    });
    this.el.tauntOptBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.el.tauntPopover.classList.add('hidden');
        this.cb.onTaunt(btn.dataset.taunt);
        btn.blur();
      });
    });
    document.addEventListener('click', (e) => {
      if (!this.el.tauntPopover.classList.contains('hidden') && !e.target.closest('.taunt-menu-wrap')) {
        this.el.tauntPopover.classList.add('hidden');
      }
    });
    this.el.btnChalkToss.addEventListener('click', () => this.cb.onChalkToss());
    this.el.btnUndo.addEventListener('click', () => this.cb.onUndo());
    this.el.btnPlaceCue.addEventListener('click', () => this.cb.onTogglePlacing());
    this.el.btnAimGuide.addEventListener('click', () => this.cb.onCycleAimGuide());
    this.el.btnFeltTheme.addEventListener('click', () => this.cb.onCycleFeltTheme());
    this.el.btnCueSkin.addEventListener('click', () => this.cb.onCycleCueSkin());
    this.el.btnReplay.addEventListener('click', () => this.cb.onRequestReplay());
    this.el.btnConcede.addEventListener('click', () => this.cb.onConcede());
    this.el.btnBgm.addEventListener('click', () => this.cb.onToggleBGM());
    this.el.btnMute.addEventListener('click', () => this.cb.onToggleMute());
    this.el.btnToggleMinimap.addEventListener('click', () => this.toggleMinimap());
    this.el.btnSkipReplay.addEventListener('click', () => this.cb.onSkipReplay());

    this.el.callPocketBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onCallPocket(btn.dataset.pocket));
    });
    this.el.btnSnookerPlay.addEventListener('click', () => this.cb.onSnookerChoice('play'));
    this.el.btnSnookerReplay.addEventListener('click', () => this.cb.onSnookerChoice('replay'));
    this.el.btnSnookerFreeball.addEventListener('click', () => this.cb.onSnookerChoice('freeball'));

    this.el.elevSlider.addEventListener('input', () => {
      const deg = Number(this.el.elevSlider.value) || 0;
      this.setElevationUI(deg / 64);
      this.cb.onElevationChange(deg / 64);
    });
    const blurElev = () => this.el.elevSlider.blur();
    this.el.elevSlider.addEventListener('change', blurElev);
    this.el.elevSlider.addEventListener('pointerup', blurElev);
    this.el.btnResetElev.addEventListener('click', () => {
      this.setElevationUI(0);
      this.cb.onElevationChange(0);
      this.el.btnResetElev.blur();
    });
    this.el.btnBackLobby.addEventListener('click', () => this.cb.onReturnToLobby());
    this.el.btnExitRoom.addEventListener('click', () => this.cb.onLeaveRoom());

    this.el.hudRoomBadge.addEventListener('click', () => this.cb.onCopyInvite());

    // 勝敗結算視窗
    this.el.btnNextFrame.addEventListener('click', () => this.cb.onStartMatch());
    this.el.btnFrameBackLobby.addEventListener('click', () => this.cb.onReturnToLobby());

    // 規則說明視窗
    this.el.btnRulesModal.addEventListener('click', () => {
      this.el.rulesModal.classList.remove('hidden');
    });
    this.el.btnCloseRules.addEventListener('click', () => {
      this.el.rulesModal.classList.add('hidden');
    });
    this.el.rulesModal.addEventListener('click', (e) => {
      if (e.target === this.el.rulesModal) this.el.rulesModal.classList.add('hidden');
    });

    // 聊天室
    this.el.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = this.el.chatInput.value.trim();
      if (!val) return;
      this.cb.onSendChat(val);
      this.el.chatInput.value = '';
    });
    this.el.btnToggleChat.addEventListener('click', () => {
      this.el.chatPanel.classList.toggle('collapsed');
    });

    // 母球打點盤（高低桿／左右塞）
    let draggingSpin = false;
    const updateSpinFromPointer = (clientX, clientY) => {
      const rect = this.el.spinPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.42;
      let dx = (clientX - cx) / maxR;
      let dy = -(clientY - cy) / maxR; // 往上為高桿 (+Y)
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      this.setSpin(dx, dy);
    };
    this.el.spinPad.addEventListener('pointerdown', (e) => {
      draggingSpin = true;
      this.el.spinPad.setPointerCapture(e.pointerId);
      updateSpinFromPointer(e.clientX, e.clientY);
    });
    this.el.spinPad.addEventListener('pointermove', (e) => {
      if (draggingSpin) updateSpinFromPointer(e.clientX, e.clientY);
    });
    this.el.spinPad.addEventListener('pointerup', () => { draggingSpin = false; });
    this.el.btnResetSpin.addEventListener('click', () => {
      this.setSpin(0, 0);
      this.el.btnResetSpin.blur();
    });

    // 拉桿力道條（拖曳下拉蓄力、放開擊球！）
    let draggingPower = false;
    let powerStartY = 0;
    let currentDragPower = 0;
    this.el.powerTrack.addEventListener('pointerdown', (e) => {
      if (!this.cb.canShootNow()) return;
      draggingPower = true;
      powerStartY = e.clientY;
      currentDragPower = 0.08;
      this.el.powerTrack.setPointerCapture(e.pointerId);
      this.cb.onPowerDrag(currentDragPower, true);
    });
    this.el.powerTrack.addEventListener('pointermove', (e) => {
      if (!draggingPower) return;
      const rect = this.el.powerTrack.getBoundingClientRect();
      const pullPx = Math.max(0, e.clientY - powerStartY);
      // 也支援直接點位置對應力道
      const relFromTop = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      currentDragPower = Math.max(0.05, Math.min(1, Math.max(pullPx / (rect.height * 0.85), relFromTop)));
      this.cb.onPowerDrag(currentDragPower, true);
    });
    const endPowerDrag = (fire) => {
      if (!draggingPower) return;
      draggingPower = false;
      this.cb.onPowerRelease(fire ? currentDragPower : 0);
    };
    this.el.powerTrack.addEventListener('pointerup', () => endPowerDrag(true));
    this.el.powerTrack.addEventListener('pointercancel', () => endPowerDrag(false));

    // 快速點擊擊球按鈕（適合觸控板或想要固定力道）
    this.el.btnFireShot.addEventListener('click', () => {
      this.cb.onQuickFire();
    });
  }

  renderQuickEmotes() {
    this.el.chatEmotes.innerHTML = '';
    for (const txt of QUICK_EMOTES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'emote-chip';
      btn.textContent = txt;
      btn.addEventListener('click', () => this.cb.onSendChat(txt));
      this.el.chatEmotes.appendChild(btn);
    }
  }

  setSpin(sx, sy) {
    this.spinX = Math.max(-1, Math.min(1, sx));
    this.spinY = Math.max(-1, Math.min(1, sy));
    this.el.spinDot.style.left = `${50 + this.spinX * 38}%`;
    this.el.spinDot.style.top = `${50 - this.spinY * 38}%`;
    this.cb.onSpinChange(this.spinX, this.spinY);
  }

  setPowerUI(power) {
    const pct = Math.round(Math.max(0, Math.min(1, power)) * 100);
    this.el.powerFill.style.height = `${pct}%`;
    this.el.powerValue.textContent = `${pct}%`;
  }

  setCameraButtons(mode) {
    this.el.btnCamFp.classList.toggle('active', mode === 'fp');
    this.el.btnCamWalk.classList.toggle('active', mode === 'walk');
    this.el.btnCamOrbit.classList.toggle('active', mode === 'orbit');
    this.el.btnCamTop.classList.toggle('active', mode === 'top');

    if (this.el.controlsHint) {
      if (mode === 'walk') {
        this.el.controlsHint.innerHTML =
          '<span><b>W A S D</b> 繞桌自由走動</span>' +
          '<span><b>滑鼠拖曳</b> 轉頭環顧</span>' +
          '<span><b>C / 滾輪</b> 彎腰看球</span>' +
          '<span><b>E</b> 俯身瞄準</span>';
      } else {
        this.el.controlsHint.innerHTML =
          '<span><b>左鍵拖曳 / A·D</b> 瞄準</span>' +
          '<span><b>Shift</b> 微調</span>' +
          '<span><b>按住 Space 或拉右側力道桿</b> 出桿</span>' +
          '<span><b>E / W·S</b> 起身走動</span>' +
          '<span><b>G</b> 開關輔助線</span>';
      }
    }
  }

  setMutedButton(muted) {
    this.el.btnMute.textContent = muted ? '🔇' : '🔊';
    this.el.btnMute.title = muted ? '取消靜音 (M)' : '靜音 (M)';
  }

  setBgmButton(enabled) {
    this.el.btnBgm.classList.toggle('active', enabled);
    this.el.btnBgm.textContent = enabled ? '🎷 爵士：開' : '🎷 爵士';
  }

  setElevationUI(elev01) {
    const clamped = Math.max(0, Math.min(1, elev01));
    const deg = Math.round(clamped * 64);
    this.el.elevSlider.value = String(deg);
    this.el.elevDeg.textContent = `${deg}°`;
  }

  setReplayBanner(active) {
    this.el.replayBanner.classList.toggle('hidden', !active);
  }

  toggleMinimap() {
    this.el.minimapBox.classList.toggle('hidden');
  }

  /**
   * 繪製即時 2D 戰術俯視小地圖（顯示所有球、號碼／彩球色、袋口與目前瞄準射線）
   */
  renderMinimap(match, aimAngle, showAimRay = false, feltColorOverride = null) {
    if (!match || this.el.minimapBox.classList.contains('hidden')) return;
    const canvas = this.el.minimapCanvas;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const geom = getTableGeometry(match.modeId);
    const t = geom.table;

    const pad = 10;
    const scale = Math.min((W - pad * 2) / t.length, (H - pad * 2) / t.width);
    const ox = W / 2;
    const oy = H / 2;
    const toX = (x) => ox + x * scale;
    const toY = (z) => oy + z * scale;

    ctx.clearRect(0, 0, W, H);
    // 木框
    ctx.fillStyle = '#331d13';
    ctx.fillRect(ox - (t.length * scale) / 2 - 5, oy - (t.width * scale) / 2 - 5, t.length * scale + 10, t.width * scale + 10);
    // 球呢（同步目前選擇的自訂檯呢配色！）
    ctx.fillStyle = feltColorOverride || t.feltColor;
    ctx.fillRect(ox - (t.length * scale) / 2, oy - (t.width * scale) / 2, t.length * scale, t.width * scale);

    // 開球線與司諾克 D 區
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(toX(t.headStringX), toY(-t.width / 2));
    ctx.lineTo(toX(t.headStringX), toY(t.width / 2));
    ctx.stroke();
    if (t.baulkD) {
      ctx.beginPath();
      ctx.arc(toX(t.baulkD.x), toY(0), t.baulkD.radius * scale, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
    }

    // 6 個袋口（報袋袋口標金圈）
    for (const p of geom.pockets) {
      ctx.fillStyle = '#07080a';
      ctx.beginPath();
      ctx.arc(toX(p.x), toY(p.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (match.calledPocketId === p.id) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // 瞄準方向虛線
    const cue = match.balls.find(b => b.id === 0 && !b.pocketed);
    if (showAimRay && cue) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(toX(cue.x), toY(cue.z));
      ctx.lineTo(toX(cue.x + Math.cos(aimAngle) * 1.4), toY(cue.z + Math.sin(aimAngle) * 1.4));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 繪製每一顆未進袋的球
    const rPx = Math.max(3.2, t.ballRadius * scale * 1.15);
    for (const b of match.balls) {
      if (b.pocketed) continue;
      ctx.fillStyle = b.color || '#fff';
      ctx.beginPath();
      ctx.arc(toX(b.x), toY(b.z), rPx, 0, Math.PI * 2);
      ctx.fill();
      if (b.stripe) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }
  }

  setAimGuideButton(mode) {
    const labels = {
      full: '🎯 輔助線：完整',
      short: '🎯 輔助線：短線',
      off: '🎯 輔助線：關閉'
    };
    this.el.btnAimGuide.textContent = labels[mode] || labels.full;
    this.el.btnAimGuide.classList.toggle('active', mode !== 'off');
  }

  showHomeError(msg) {
    this.el.homeError.textContent = msg || '';
    this.el.homeError.classList.toggle('hidden', !msg);
  }

  showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.el.toast.classList.add('hidden');
    }, 2600);
  }

  prefillRoomCode(code) {
    if (code) {
      this.el.joinCodeInput.value = code.toUpperCase();
    }
  }

  /**
   * 根據最新房間狀態更新整體介面（首頁 / 等候大廳 / 遊戲中 HUD）
   */
  renderRoom(room, mySocketId, canControlTurn) {
    if (!room) {
      this.el.homeOverlay.classList.remove('hidden');
      this.el.lobbyOverlay.classList.add('hidden');
      this.el.hudRoot.classList.add('hidden');
      this.el.frameOverModal.classList.add('hidden');
      return;
    }

    this.el.homeOverlay.classList.add('hidden');
    const isHost = room.hostId === mySocketId;
    const mode = GAME_MODES[room.settings.modeId] || GAME_MODES.nineball;

    if (room.status === 'lobby') {
      this.el.lobbyOverlay.classList.remove('hidden');
      this.el.hudRoot.classList.add('hidden');
      this.el.frameOverModal.classList.add('hidden');

      this.el.lobbyRoomCode.textContent = room.code;
      this.el.lobbyModeSelect.value = room.settings.modeId;
      this.el.lobbyAimSelect.value = room.settings.aimGuide;
      this.el.lobbyModeSelect.disabled = !isHost;
      this.el.lobbyAimSelect.disabled = !isHost;
      this.el.lobbyModeDesc.textContent = mode.description;

      const me = room.members.find(m => m.id === mySocketId);
      this.el.btnToggleRole.textContent = me?.role === 'player' ? '切換至觀戰席' : '加入參賽席';
      this.el.btnStartMatch.classList.toggle('hidden', !isHost);

      this.el.lobbyMembers.innerHTML = room.members.map((m, idx) => {
        const hostTag = m.id === room.hostId ? '<span class="tag host">房主</span>' : '';
        const roleTag = m.role === 'player'
          ? '<span class="tag player">參賽席</span>'
          : '<span class="tag spec">觀戰席</span>';
        const winTag = `<span class="tag wins">${m.wins} 勝</span>`;
        return `
          <div class="member-row">
            <span class="member-name">${idx + 1}. ${escapeHtml(m.name)}</span>
            <div class="member-tags">${hostTag}${roleTag}${winTag}</div>
          </div>
        `;
      }).join('');
      return;
    }

    // 進入球局中 HUD
    this.el.lobbyOverlay.classList.add('hidden');
    this.el.hudRoot.classList.remove('hidden');

    const match = room.match;
    const aiLabels = { amateur: '業餘', pro: '職業', master: '大師', apex: '世界之巔' };
    this.el.hudRoomBadge.textContent = room.roomType === 'online'
      ? `房號 ${room.code} 📋`
      : (room.roomType === 'vs_ai'
        ? `vs AI（${aiLabels[room.settings.aiLevel] || '職業'}）`
        : (room.roomType === 'solo' ? '單人練習' : '本機雙人'));
    this.el.hudModeBadge.textContent = mode.shortName;

    // 工具列權限與按鈕顯示
    this.el.btnUndo.classList.toggle('hidden', !room.canUndo);
    this.el.btnReplay.classList.toggle('hidden', !room.hasReplay);
    this.el.btnBackLobby.classList.toggle('hidden', !isHost || room.roomType !== 'online');
    this.el.btnConcede.classList.toggle('hidden', !match || match.phase === 'frame_over');
    this.el.btnChalkToss.classList.toggle('hidden', room.roomType === 'solo');

    // 中式黑八打 8 號黑球報袋條
    const showCallPocket = Boolean(
      canControlTurn && match && match.modeId === 'eightball' &&
      match.callPocket8 && match.onEightBall && match.phase === 'aiming'
    );
    this.el.callPocketBar.classList.toggle('hidden', !showCallPocket);
    this.el.callPocketBtns.forEach((b) => {
      b.classList.toggle('active', b.dataset.pocket === match?.calledPocketId);
    });

    // 司諾克職業犯規決策條（繼續打 / Miss 重打 / Free Ball 自由球）
    const foulChoice = match?.snookerFoulChoice;
    const showSnookerChoice = Boolean(
      canControlTurn && foulChoice && match.phase !== 'simulating' && match.phase !== 'frame_over'
    );
    this.el.snookerFoulBar.classList.toggle('hidden', !showSnookerChoice);
    if (showSnookerChoice) {
      this.el.btnSnookerReplay.classList.toggle('hidden', !foulChoice.canReplay);
      this.el.btnSnookerFreeball.classList.toggle('hidden', !foulChoice.canFreeBall);
    }

    const canPlace = Boolean(
      canControlTurn && match && match.ballInHand &&
      (match.phase === 'aiming' || match.phase === 'placing')
    );
    this.el.btnPlaceCue.classList.toggle('hidden', !canPlace);
    this.el.btnPlaceCue.classList.toggle('active', match?.phase === 'placing');
    this.el.btnPlaceCue.textContent = match?.phase === 'placing' ? '✓ 確認擺放' : '✋ 移動母球 (B)';

    // 計分板與回合顯示
    this.renderScoreboard(room, match);

    // 目標與事件橫幅
    this.el.hudTargetHint.textContent = match?.targetHint || '';
    this.el.hudEventBanner.textContent = match?.lastEvent || '';
    this.el.hudEventBanner.className = `event-banner ${match?.lastEventType || 'info'}`;

    // 剩餘球列指示器
    this.renderBallRack(match);

    // 擊球面板只在輪到自己且處於可出桿瞄準狀態時啟用（走動觀察時暫時停用避免誤觸）
    const myAiming = Boolean(this.cb.canShootNow());
    this.el.shotControls.classList.toggle('disabled', !myAiming);

    // 聊天室在線上房間才展開
    this.el.chatPanel.classList.toggle('hidden', room.roomType !== 'online');

    // 本局結束視窗
    if (match && match.phase === 'frame_over') {
      this.el.frameOverModal.classList.remove('hidden');
      const winner = match.players.find(p => p.id === match.winnerId);
      this.el.frameOverTitle.textContent = winner ? `🏆 ${winner.name} 獲勝！` : '本局結束';
      this.el.frameOverDesc.textContent = match.lastEvent;

      if (match.modeId.startsWith('snooker')) {
        this.el.frameOverStats.innerHTML = match.players.map(p => `
          <div class="stat-pill">
            <strong>${escapeHtml(p.name)}</strong>
            <span>得分：${match.scores[p.id] || 0}</span>
            <span>最高單桿：${match.highestBreaks[p.id] || 0}</span>
          </div>
        `).join('');
      } else {
        this.el.frameOverStats.innerHTML = room.members
          .filter(m => m.role === 'player')
          .map(m => `
            <div class="stat-pill">
              <strong>${escapeHtml(m.name)}</strong>
              <span>累計勝場：${m.wins}</span>
            </div>
          `).join('');
      }

      this.el.btnNextFrame.classList.toggle('hidden', !isHost);
      this.el.btnFrameBackLobby.classList.toggle('hidden', !isHost || room.roomType !== 'online');
    } else {
      this.el.frameOverModal.classList.add('hidden');
    }
  }

  renderScoreboard(room, match) {
    if (!match) return;
    const isSnooker = match.modeId.startsWith('snooker');
    const isEight = match.modeId === 'eightball';

    const html = match.players.map((p, idx) => {
      const isActive = idx === match.currentTurnIndex && match.phase !== 'frame_over';
      const member = room.members.find(m => m.id === p.id);
      const wins = member ? member.wins : 0;

      let sub = `勝 ${wins}`;
      if (isSnooker) {
        const sc = match.scores[p.id] || 0;
        const brk = match.breaks[p.id] || 0;
        sub = `${sc} 分${brk > 0 ? ` · 單桿 ${brk}` : ''}`;
      } else if (isEight && !match.eightBallOpen) {
        const grp = match.eightBallGroups[p.id];
        sub = grp === 'solids' ? `全色 (1-7) · 勝${wins}` : grp === 'stripes' ? `花色 (9-15) · 勝${wins}` : sub;
      }

      return `
        <div class="score-card ${isActive ? 'active' : ''}">
          <div class="score-name">${isActive ? '▸ ' : ''}${escapeHtml(p.name)}</div>
          <div class="score-sub">${sub}</div>
        </div>
      `;
    }).join('');

    // 若擂台制還有排隊觀戰者，顯示下一位挑戰者
    let queueHtml = '';
    const mode = GAME_MODES[match.modeId];
    if (mode.multiplayerStyle === 'arena' && room.arenaQueue.length > 2) {
      const nextId = room.arenaQueue[2];
      const nextM = room.members.find(m => m.id === nextId);
      if (nextM) {
        queueHtml = `<div class="queue-pill">待戰：${escapeHtml(nextM.name)}</div>`;
      }
    }

    this.el.hudScoreboard.innerHTML = html + queueHtml;
  }

  renderBallRack(match) {
    if (!match) return;
    if (match.modeId.startsWith('snooker')) {
      const redsLeft = match.balls.filter(b => b.kind === 'red' && !b.pocketed).length;
      const colorItems = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'].map((k) => {
        const b = match.balls.find(ball => ball.kind === k);
        const def = SNOOKER_COLORS[k];
        const faded = b?.pocketed ? 'pocketed' : '';
        return `<span class="rack-ball ${faded}" style="background:${def.color}" title="${def.label} (${def.value}分)">${def.value}</span>`;
      }).join('');
      this.el.hudBallRack.innerHTML = `
        <span class="rack-ball red-count" style="background:#bf1720" title="剩餘紅球">×${redsLeft}</span>
        ${colorItems}
      `;
      return;
    }

    const balls = match.balls.filter(b => b.id !== 0).sort((a, b) => a.id - b.id);
    this.el.hudBallRack.innerHTML = balls.map((b) => {
      const def = POOL_BALL_COLORS[b.id];
      const cls = `rack-ball ${b.stripe ? 'stripe' : ''} ${b.pocketed ? 'pocketed' : ''}`;
      return `<span class="${cls}" style="--ball-color:${def.color}" title="${def.label}">${b.id}</span>`;
    }).join('');
  }

  appendChatMessage(msg) {
    const div = document.createElement('div');
    div.className = `chat-line ${msg.system ? 'system' : ''}`;
    div.innerHTML = msg.system
      ? `<span>${escapeHtml(msg.text)}</span>`
      : `<strong>${escapeHtml(msg.sender)}：</strong><span>${escapeHtml(msg.text)}</span>`;
    this.el.chatMessages.appendChild(div);
    this.el.chatMessages.scrollTop = this.el.chatMessages.scrollHeight;
  }

  renderChatHistory(list) {
    this.el.chatMessages.innerHTML = '';
    for (const msg of list || []) {
      this.appendChatMessage(msg);
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
