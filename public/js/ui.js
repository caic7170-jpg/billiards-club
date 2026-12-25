/**
 * 介面 HUD、大廳、母球打點盤、計分板、聊天室與規則說明控制
 */
import { GAME_MODES, POOL_BALL_COLORS, SNOOKER_COLORS, QUICK_EMOTES, getTableGeometry } from '/shared/constants.js';
import { CHALLENGES, CHALLENGE_CATEGORIES, getNextChallenge } from '/shared/challenges.js';
import { getRankInfo, RANK_TIERS } from '/shared/ranks.js';
import { TOURNAMENT_TIERS } from '/shared/tournaments.js';

export class UIController {
  constructor(callbacks) {
    this.cb = callbacks;
    this.el = {
      // 大廳畫面（方案 A：Pure Pool 極簡電影左列導覽＋精簡聚焦子面板）
      homeOverlay: document.getElementById('home-overlay'),
      homeMainNav: document.getElementById('home-main-nav'),
      homeNavItems: document.querySelectorAll('.pure-nav-item[data-subpanel]'),
      navHomeCareer: document.getElementById('nav-home-career'),
      homeSubpanel: document.getElementById('home-subpanel'),
      btnSubpanelBack: document.getElementById('btn-subpanel-back'),
      subpanelTitle: document.getElementById('subpanel-title'),
      subMatchShared: document.getElementById('sub-match-shared'),
      subRulesStack: document.getElementById('sub-rules-stack'),
      subPaneAI: document.getElementById('sub-pane-ai'),
      subPaneTournament: document.getElementById('sub-pane-tournament'),
      segTournamentTier: document.getElementById('seg-tournament-tier'),
      tournamentTierDesc: document.getElementById('tournament-tier-desc'),
      btnStartTournament: document.getElementById('btn-start-tournament'),
      subPaneOnline: document.getElementById('sub-pane-online'),
      subPanePractice: document.getElementById('sub-pane-practice'),
      paneHomeWardrobe: document.getElementById('pane-home-wardrobe'),
      homeStageCaption: document.getElementById('home-stage-caption'),
      playerNameInput: document.getElementById('player-name-input'),
      player2NameInput: document.getElementById('player2-name-input'),
      player2Row: document.getElementById('player2-row'),
      modeCards: document.querySelectorAll('.mode-card'),
      aimGuideSelect: document.getElementById('aim-guide-select'),
      feltThemeSelect: document.getElementById('felt-theme-select'),
      cueSkinSelect: document.getElementById('cue-skin-select'),
      hatStyleSelect: document.getElementById('hat-style-select'),
      accentColorSelect: document.getElementById('accent-color-select'),
      raceToSelect: document.getElementById('race-to-select'),
      shotClockSelect: document.getElementById('shot-clock-select'),
      doublesSelect: document.getElementById('doubles-select'),
      segRaceTo: document.getElementById('seg-race-to'),
      segShotClock: document.getElementById('seg-shot-clock'),
      segDoubles: document.getElementById('seg-doubles'),
      segAimGuide: document.getElementById('seg-aim-guide'),
      segCharacterId: document.getElementById('seg-character-id'),
      segHatStyle: document.getElementById('seg-hat-style'),
      segGlasses: document.getElementById('seg-glasses'),
      swatchAccentColor: document.getElementById('swatch-accent-color'),
      segCueSkin: document.getElementById('seg-cue-skin'),
      segFeltTheme: document.getElementById('seg-felt-theme'),
      segVenueTheme: document.getElementById('seg-venue-theme'),
      segCueballStyle: document.getElementById('seg-cueball-style'),
      breakSpeedBadge: document.getElementById('break-speed-badge'),
      callPocketCheck: document.getElementById('call-pocket-check'),
      onlinePublicCheck: document.getElementById('online-public-check'),
      btnOpenPublicRooms: document.getElementById('btn-open-public-rooms'),
      publicRoomsCount: document.getElementById('public-rooms-count'),
      publicRoomsModal: document.getElementById('public-rooms-modal'),
      btnRefreshPublicRooms: document.getElementById('btn-refresh-public-rooms'),
      btnClosePublicRooms: document.getElementById('btn-close-public-rooms'),
      publicRoomsList: document.getElementById('public-rooms-list'),
      btnHomeCareer: document.getElementById('btn-home-career'),
      btnHomeChallenges: document.getElementById('btn-home-challenges'),
      btnOpenChallengesCard: document.getElementById('btn-open-challenges-card'),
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
      lobbyRaceSelect: document.getElementById('lobby-race-select'),
      lobbyClockSelect: document.getElementById('lobby-clock-select'),
      lobbyDoublesSelect: document.getElementById('lobby-doubles-select'),
      lobbyModeDesc: document.getElementById('lobby-mode-desc'),
      lobbyMembers: document.getElementById('lobby-members'),
      btnToggleRole: document.getElementById('btn-toggle-role'),
      btnSwitchTeam: document.getElementById('btn-switch-team'),
      btnFillDoublesAI: document.getElementById('btn-fill-doubles-ai'),
      btnStartMatch: document.getElementById('btn-start-match'),
      btnLeaveLobby: document.getElementById('btn-leave-lobby'),

      // 遊戲內 HUD
      hudRoot: document.getElementById('hud-root'),
      hudRoomBadge: document.getElementById('hud-room-badge'),
      hudModeBadge: document.getElementById('hud-mode-badge'),
      fpsBadge: document.getElementById('fps-badge'),
      btnToggleMinimap: document.getElementById('btn-toggle-minimap'),
      minimapBox: document.getElementById('minimap-box'),
      minimapCanvas: document.getElementById('minimap-canvas'),
      seriesHeader: document.getElementById('series-header'),
      tournamentHudBar: document.getElementById('tournament-hud-bar'),
      tournamentHudLabel: document.getElementById('tournament-hud-label'),
      btnOpenBracket: document.getElementById('btn-open-bracket'),
      tournamentModal: document.getElementById('tournament-modal'),
      tournamentModalTitle: document.getElementById('tournament-modal-title'),
      tournamentModalSub: document.getElementById('tournament-modal-sub'),
      tournamentBracketBody: document.getElementById('tournament-bracket-body'),
      tournamentEarnedBadge: document.getElementById('tournament-earned-badge'),
      btnCloseTournament: document.getElementById('btn-close-tournament'),
      btnTournamentNext: document.getElementById('btn-tournament-next'),
      btnTournamentRestart: document.getElementById('btn-tournament-restart'),
      hudScoreboard: document.getElementById('hud-scoreboard'),
      shotClockBar: document.getElementById('shot-clock-bar'),
      shotClockTime: document.getElementById('shot-clock-time'),
      btnUseExtension: document.getElementById('btn-use-extension'),
      challengeHudBar: document.getElementById('challenge-hud-bar'),
      challengeHudTitle: document.getElementById('challenge-hud-title'),
      challengeHudShots: document.getElementById('challenge-hud-shots'),
      btnRetryChallenge: document.getElementById('btn-retry-challenge'),
      btnSelectChallenge: document.getElementById('btn-select-challenge'),
      snookerTelemetryBar: document.getElementById('snooker-telemetry-bar'),
      hudTargetHint: document.getElementById('hud-target-hint'),
      hudEventBanner: document.getElementById('hud-event-banner'),
      shotBadgeBanner: document.getElementById('shot-badge-banner'),
      nineBallPushBar: document.getElementById('nineball-push-bar'),
      nineBallPushLabel: document.getElementById('nineball-push-label'),
      btnPushDeclare: document.getElementById('btn-push-declare'),
      btnPushPlay: document.getElementById('btn-push-play'),
      btnPushPass: document.getElementById('btn-push-pass'),
      callPocketBar: document.getElementById('call-pocket-bar'),
      callPocketBtns: document.querySelectorAll('#call-pocket-bar .pro-chip'),
      snookerFoulBar: document.getElementById('snooker-foul-bar'),
      btnSnookerPlay: document.getElementById('btn-snooker-play'),
      btnSnookerReplay: document.getElementById('btn-snooker-replay'),
      btnSnookerFreeball: document.getElementById('btn-snooker-freeball'),
      hudBallRack: document.getElementById('hud-ball-rack'),

      // 右上工具列（精簡兩排高質感控制列）
      btnCamFp: document.getElementById('btn-cam-fp'),
      btnCamWalk: document.getElementById('btn-cam-walk'),
      btnCamOrbit: document.getElementById('btn-cam-orbit'),
      btnCamTop: document.getElementById('btn-cam-top'),
      controlsHint: document.getElementById('controls-hint'),
      btnTaunt: document.getElementById('btn-taunt'),
      tauntPopover: document.getElementById('taunt-popover'),
      tauntOptBtns: document.querySelectorAll('.taunt-opt'),
      btnSmoke: document.getElementById('btn-smoke'),
      btnChalkRub: document.getElementById('btn-chalk-rub'),
      chalkPctPill: document.getElementById('chalk-pct-pill'),
      btnChalkToss: document.getElementById('btn-chalk-toss'),
      btnHawkeye: document.getElementById('btn-hawkeye'),
      btnUndo: document.getElementById('btn-undo'),
      btnPlaceCue: document.getElementById('btn-place-cue'),
      btnAimGuide: document.getElementById('btn-aim-guide'),
      btnReplay: document.getElementById('btn-replay'),
      btnMouseStroke: document.getElementById('btn-mouse-stroke'),
      spectatorCheerBar: document.getElementById('spectator-cheer-bar'),
      btnCheerLight: document.getElementById('btn-cheer-light'),
      btnCheerBig: document.getElementById('btn-cheer-big'),
      btnConcede: document.getElementById('btn-concede'),
      btnHudCareer: document.getElementById('btn-hud-career'),
      btnOpenSettings: document.getElementById('btn-open-settings'),
      btnHomeSettings: document.getElementById('btn-home-settings'),
      btnRulesModal: document.getElementById('btn-rules-modal'),
      btnMute: document.getElementById('btn-mute'),
      btnBackLobby: document.getElementById('btn-back-lobby'),
      btnExitRoom: document.getElementById('btn-exit-room'),

      // 完整設定彈窗（畫質、外觀、靈敏度微調、音量與偏好）
      settingsModal: document.getElementById('settings-modal'),
      btnCloseSettings: document.getElementById('btn-close-settings'),
      btnResetSettings: document.getElementById('btn-reset-settings'),
      setQuality: document.getElementById('set-quality'),
      setVenueTheme: document.getElementById('set-venue-theme'),
      setFeltTheme: document.getElementById('set-felt-theme'),
      setCueSkin: document.getElementById('set-cue-skin'),
      setHatStyle: document.getElementById('set-hat-style'),
      setAccentColor: document.getElementById('set-accent-color'),
      setBridgeStyle: document.getElementById('set-bridge-style'),
      setAimGuide: document.getElementById('set-aim-guide'),
      setMouseSens: document.getElementById('set-mouse-sens'),
      valMouseSens: document.getElementById('val-mouse-sens'),
      setKeySens: document.getElementById('set-key-sens'),
      valKeySens: document.getElementById('val-key-sens'),
      setShiftFactor: document.getElementById('set-shift-factor'),
      valShiftFactor: document.getElementById('val-shift-factor'),
      setChargeSpeed: document.getElementById('set-charge-speed'),
      valChargeSpeed: document.getElementById('val-charge-speed'),
      setSfxVol: document.getElementById('set-sfx-vol'),
      valSfxVol: document.getElementById('val-sfx-vol'),
      setBgmVol: document.getElementById('set-bgm-vol'),
      valBgmVol: document.getElementById('val-bgm-vol'),
      setBgmOn: document.getElementById('set-bgm-on'),
      setRefereeVoice: document.getElementById('set-referee-voice'),
      setChalkWear: document.getElementById('set-chalk-wear'),
      setMouseStroke: document.getElementById('set-mouse-stroke'),
      setAutoReplay: document.getElementById('set-auto-replay'),
      setShowMinimap: document.getElementById('set-show-minimap'),
      setShowFps: document.getElementById('set-show-fps'),
      setShowHint: document.getElementById('set-show-hint'),

      // 生涯與排行彈窗 & 殘局挑戰選單彈窗
      careerModal: document.getElementById('career-modal'),
      btnCloseCareer: document.getElementById('btn-close-career'),
      tabCareerMe: document.getElementById('tab-career-me'),
      tabCareerLb: document.getElementById('tab-career-lb'),
      careerMePane: document.getElementById('career-me-pane'),
      careerLbPane: document.getElementById('career-lb-pane'),
      challengesModal: document.getElementById('challenges-modal'),
      btnCloseChallenges: document.getElementById('btn-close-challenges'),
      challengesProgressText: document.getElementById('challenges-progress-text'),
      challengesCatTabs: document.getElementById('challenges-cat-tabs'),
      challengesGrid: document.getElementById('challenges-grid'),

      // 擊球控制面板（精密微調＋力道桿＋母球旋轉盤＋仰角）
      shotControls: document.getElementById('shot-controls'),
      btnNudgeLeft: document.getElementById('btn-nudge-left'),
      btnNudgeRight: document.getElementById('btn-nudge-right'),
      btnFocusZoom: document.getElementById('btn-focus-zoom'),
      btnNextTarget: document.getElementById('btn-next-target'),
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
    this.selectedTournamentTier = 'masters';
    this.latestTournament = null;
    this.selectedCharacterId = 'james';
    this.selectedGlasses = 'off';
    this.selectedChallengeCat = 'all';
    this.latestCareer = null;
    this.latestLeaderboard = [];
    this.breakSpeedTimer = null;
    this.spinX = 0;
    this.spinY = 0;
    this.toastTimer = null;

    this.bindEvents();
    this.renderQuickEmotes();
  }

  bindEvents() {
    // 方案 A：Pure Pool 極簡左列主選單 → 點擊任一項平滑展開精簡子面板，點返回或按 Esc 恢復純淨首頁！
    const SUB_TITLES = {
      ai: '▶ AI 單人對戰',
      tournament: '👑 俱樂部 8 強錦標賽',
      online: '🌐 線上多人連線',
      practice: '🎯 練習與 18 關殘局',
      wardrobe: '👔 紳士衣櫃與球館'
    };
    const openSubpanel = (key) => {
      this.activeSubpanel = key;
      this.el.homeNavItems.forEach(b => b.classList.toggle('active', b.dataset.subpanel === key));
      this.el.homeMainNav?.classList.add('hidden');
      this.el.homeSubpanel?.classList.remove('hidden');
      if (this.el.subpanelTitle) this.el.subpanelTitle.textContent = SUB_TITLES[key] || '';
      const isWardrobe = key === 'wardrobe';
      this.el.subMatchShared?.classList.toggle('hidden', isWardrobe);
      this.el.subRulesStack?.classList.toggle('hidden', isWardrobe || key === 'practice' || key === 'tournament');
      this.el.subPaneAI?.classList.toggle('hidden', key !== 'ai');
      this.el.subPaneTournament?.classList.toggle('hidden', key !== 'tournament');
      this.el.subPaneOnline?.classList.toggle('hidden', key !== 'online');
      this.el.subPanePractice?.classList.toggle('hidden', key !== 'practice');
      this.el.paneHomeWardrobe?.classList.toggle('hidden', !isWardrobe);
    };
    const closeSubpanel = () => {
      this.activeSubpanel = null;
      this.el.homeSubpanel?.classList.add('hidden');
      this.el.homeMainNav?.classList.remove('hidden');
    };
    this.openHomeSubpanel = openSubpanel;
    this.closeHomeSubpanel = closeSubpanel;

    this.el.homeNavItems.forEach((btn) => {
      btn.addEventListener('click', () => openSubpanel(btn.dataset.subpanel));
      btn.addEventListener('mouseenter', () => {
        this.el.homeNavItems.forEach(b => b.classList.toggle('active', b === btn));
      });
    });
    this.el.btnSubpanelBack?.addEventListener('click', closeSubpanel);
    this.el.navHomeCareer?.addEventListener('click', () => {
      this.cb.onOpenCareer?.();
      this.el.careerModal?.classList.remove('hidden');
    });
    this.el.playerNameInput?.addEventListener('input', () => {
      this.el.playerNameInput.dataset.edited = '1';
      this.refreshHomeStageCaption();
    });

    // 模式卡片選擇（點擊同時即時切換右側 3D 實景球桌與桌面擺球！）
    this.el.modeCards.forEach((card) => {
      card.addEventListener('click', () => {
        this.el.modeCards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        this.selectedMode = card.dataset.mode;
        this.refreshHomeStageCaption();
        this.cb.onHomeModePreview?.(this.selectedMode);
      });
    });

    // 綁定質感發光膠囊選擇器（同步隱藏 select ＋ 立即更新右側 3D 實景！）
    const bindSeg = (container, selectEl, onVal) => {
      if (!container) return;
      container.querySelectorAll('button[data-val]').forEach(btn => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.val;
          container.querySelectorAll('button[data-val]').forEach(b => b.classList.toggle('active', b === btn));
          if (selectEl) selectEl.value = val;
          onVal?.(val);
        });
      });
    };
    bindSeg(this.el.segRaceTo, this.el.raceToSelect);
    bindSeg(this.el.segShotClock, this.el.shotClockSelect);
    bindSeg(this.el.segDoubles, this.el.doublesSelect);
    bindSeg(this.el.segAimGuide, this.el.aimGuideSelect, (v) => this.cb.onUpdatePref?.({ aimGuide: v }));
    bindSeg(this.el.segCharacterId, null, (v) => {
      this.selectedCharacterId = v;
      this.cb.onUpdatePref?.({ characterId: v });
    });
    bindSeg(this.el.segHatStyle, this.el.hatStyleSelect, (v) => this.cb.onUpdatePref?.({ hatStyle: v }));
    bindSeg(this.el.segGlasses, null, (v) => {
      this.selectedGlasses = v;
      this.cb.onUpdatePref?.({ glasses: v });
    });
    bindSeg(this.el.swatchAccentColor, this.el.accentColorSelect, (v) => this.cb.onUpdatePref?.({ colorIndex: Number(v) || 0 }));
    bindSeg(this.el.segCueSkin, this.el.cueSkinSelect, (v) => this.cb.onUpdatePref?.({ cueSkin: v }));
    bindSeg(this.el.segFeltTheme, this.el.feltThemeSelect, (v) => this.cb.onUpdatePref?.({ feltTheme: v }));
    bindSeg(this.el.segVenueTheme, null, (v) => this.cb.onUpdatePref?.({ venueTheme: v }));
    bindSeg(this.el.segCueballStyle, null, (v) => this.cb.onUpdatePref?.({ cueBallStyle: v }));

    this.el.feltThemeSelect.addEventListener('change', () => {
      this.cb.onFeltThemeChange(this.el.feltThemeSelect.value);
    });
    this.el.cueSkinSelect.addEventListener('change', () => {
      this.cb.onCueSkinChange(this.el.cueSkinSelect.value);
    });

    const getCustomOpts = () => ({
      cueSkin: this.el.cueSkinSelect.value,
      hatStyle: this.el.hatStyleSelect.value,
      glasses: this.selectedGlasses || 'off',
      characterId: this.selectedCharacterId || 'james',
      bodyType: (this.selectedCharacterId === 'sophia' || this.selectedCharacterId === 'olivia') ? 'female' : 'male',
      colorIndex: Number(this.el.accentColorSelect.value) || 0,
      callPocket8: this.el.callPocketCheck.checked,
      raceTo: Number(this.el.raceToSelect?.value) || 1,
      shotClockSec: Number(this.el.shotClockSelect?.value) || 0,
      doubles: this.el.doublesSelect?.value === '1'
    });
    this.getCustomOpts = getCustomOpts;

    // 生涯與排行彈窗 & 殘局挑戰選單開啟按鈕
    const openCareer = () => {
      this.cb.onOpenCareer?.();
      this.el.careerModal?.classList.remove('hidden');
    };
    this.el.btnHomeCareer?.addEventListener('click', openCareer);
    this.el.btnHudCareer?.addEventListener('click', () => { openCareer(); this.el.btnHudCareer.blur(); });
    this.el.btnCloseCareer?.addEventListener('click', () => this.el.careerModal.classList.add('hidden'));
    this.el.careerModal?.addEventListener('click', (e) => {
      if (e.target === this.el.careerModal) this.el.careerModal.classList.add('hidden');
    });
    this.el.tabCareerMe?.addEventListener('click', () => {
      this.el.tabCareerMe.classList.add('active');
      this.el.tabCareerLb.classList.remove('active');
      this.el.careerMePane.classList.remove('hidden');
      this.el.careerLbPane.classList.add('hidden');
    });
    this.el.tabCareerLb?.addEventListener('click', () => {
      this.el.tabCareerLb.classList.add('active');
      this.el.tabCareerMe.classList.remove('active');
      this.el.careerLbPane.classList.remove('hidden');
      this.el.careerMePane.classList.add('hidden');
      this.cb.onOpenCareer?.();
    });

    const openChallenges = () => {
      this.renderChallengesModal();
      this.el.challengesModal?.classList.remove('hidden');
    };
    this.el.btnHomeChallenges?.addEventListener('click', openChallenges);
    this.el.btnOpenChallengesCard?.addEventListener('click', openChallenges);
    this.el.btnSelectChallenge?.addEventListener('click', () => { openChallenges(); this.el.btnSelectChallenge.blur(); });
    this.el.btnCloseChallenges?.addEventListener('click', () => this.el.challengesModal.classList.add('hidden'));
    this.el.challengesModal?.addEventListener('click', (e) => {
      if (e.target === this.el.challengesModal) this.el.challengesModal.classList.add('hidden');
    });
    this.el.btnRetryChallenge?.addEventListener('click', () => {
      this.cb.onRetryChallenge?.();
      this.el.btnRetryChallenge.blur();
    });
    this.el.btnUseExtension?.addEventListener('click', () => {
      this.cb.onUseExtension?.();
      this.el.btnUseExtension.blur();
    });

    // 👑 俱樂部錦標賽等級選擇卡片與報名按鈕
    this.el.segTournamentTier?.querySelectorAll('button[data-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTournamentTier = btn.dataset.val;
        this.el.segTournamentTier.querySelectorAll('button[data-val]').forEach(b => b.classList.toggle('active', b === btn));
        const tier = TOURNAMENT_TIERS[this.selectedTournamentTier];
        if (this.el.tournamentTierDesc && tier) this.el.tournamentTierDesc.textContent = tier.desc;
      });
    });
    this.el.btnStartTournament?.addEventListener('click', () => {
      this.cb.onStartTournament?.({
        tournamentTier: this.selectedTournamentTier || 'masters',
        modeId: this.selectedMode,
        playerName: this.el.playerNameInput.value,
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });
    this.el.btnOpenBracket?.addEventListener('click', () => {
      if (this.latestTournament) this.renderTournamentModal(this.latestTournament);
      this.el.tournamentModal?.classList.remove('hidden');
      this.el.btnOpenBracket.blur();
    });
    this.el.btnCloseTournament?.addEventListener('click', () => this.el.tournamentModal?.classList.add('hidden'));
    this.el.tournamentModal?.addEventListener('click', (e) => {
      if (e.target === this.el.tournamentModal) this.el.tournamentModal.classList.add('hidden');
    });
    this.el.btnTournamentNext?.addEventListener('click', () => {
      this.el.tournamentModal?.classList.add('hidden');
      this.cb.onTournamentNextRound?.();
    });
    this.el.btnTournamentRestart?.addEventListener('click', () => {
      this.el.tournamentModal?.classList.add('hidden');
      this.cb.onStartTournament?.({
        tournamentTier: this.latestTournament?.tierId || this.selectedTournamentTier || 'masters',
        modeId: this.latestTournament?.modeId || this.selectedMode,
        playerName: this.el.playerNameInput.value,
        aimGuide: this.el.aimGuideSelect.value,
        ...getCustomOpts()
      });
    });

    // 首頁按鈕
    this.el.btnCreateOnline.addEventListener('click', () => {
      this.cb.onCreateRoom({
        roomType: 'online',
        modeId: this.selectedMode,
        playerName: this.el.playerNameInput.value,
        aimGuide: this.el.aimGuideSelect.value,
        isPublic: Boolean(this.el.onlinePublicCheck?.checked ?? true),
        ...getCustomOpts()
      });
    });

    // 🌐 線上公開對戰大廳
    const openPublicRooms = () => {
      this.cb.onRequestPublicRooms?.();
      this.el.publicRoomsModal?.classList.remove('hidden');
    };
    this.el.btnOpenPublicRooms?.addEventListener('click', openPublicRooms);
    this.el.btnRefreshPublicRooms?.addEventListener('click', () => {
      this.cb.onRequestPublicRooms?.();
      this.el.btnRefreshPublicRooms.blur();
    });
    this.el.btnClosePublicRooms?.addEventListener('click', () => {
      this.el.publicRoomsModal?.classList.add('hidden');
    });
    this.el.publicRoomsModal?.addEventListener('click', (e) => {
      if (e.target === this.el.publicRoomsModal) this.el.publicRoomsModal.classList.add('hidden');
    });
    this.getCustomOpts = getCustomOpts;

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
    this.el.lobbyRaceSelect?.addEventListener('change', () => {
      this.cb.onUpdateSettings({ raceTo: Number(this.el.lobbyRaceSelect.value) || 1 });
    });
    this.el.lobbyClockSelect?.addEventListener('change', () => {
      this.cb.onUpdateSettings({ shotClockSec: Number(this.el.lobbyClockSelect.value) || 0 });
    });
    this.el.lobbyDoublesSelect?.addEventListener('change', () => {
      this.cb.onUpdateSettings({ doubles: this.el.lobbyDoublesSelect.value === '1' });
    });
    this.el.btnToggleRole.addEventListener('click', () => this.cb.onToggleRole());
    this.el.btnSwitchTeam?.addEventListener('click', () => this.cb.onSwitchTeam?.());
    this.el.btnFillDoublesAI?.addEventListener('click', () => this.cb.onFillDoublesAI?.());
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
    this.el.btnSmoke?.addEventListener('click', () => {
      this.cb.onSmoke?.();
      this.el.btnSmoke.blur();
    });
    this.el.btnChalkRub.addEventListener('click', () => {
      this.cb.onChalkRub();
      this.el.btnChalkRub.blur();
    });
    this.el.btnChalkToss.addEventListener('click', () => {
      this.cb.onChalkToss();
      this.el.btnChalkToss.blur();
    });
    const openSettings = () => {
      this.el.settingsModal.classList.remove('hidden');
    };
    this.el.btnOpenSettings.addEventListener('click', () => {
      openSettings();
      this.el.btnOpenSettings.blur();
    });
    this.el.btnHomeSettings?.addEventListener('click', openSettings);
    this.el.btnCloseSettings.addEventListener('click', () => {
      this.el.settingsModal.classList.add('hidden');
      this.el.btnCloseSettings.blur();
    });
    this.el.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.el.settingsModal) this.el.settingsModal.classList.add('hidden');
    });
    this.el.btnResetSettings.addEventListener('click', () => {
      this.cb.onResetPrefs();
      this.el.btnResetSettings.blur();
    });

    // 綁定設定彈窗所有即時控制項（自動同步大廳選單與 localStorage！）
    const emitPref = (patch) => this.cb.onUpdatePref(patch);
    this.el.setQuality.addEventListener('change', () => emitPref({ qualityMode: this.el.setQuality.value }));
    this.el.setVenueTheme?.addEventListener('change', () => emitPref({ venueTheme: this.el.setVenueTheme.value }));
    this.el.setFeltTheme.addEventListener('change', () => emitPref({ feltTheme: this.el.setFeltTheme.value }));
    this.el.setCueSkin.addEventListener('change', () => emitPref({ cueSkin: this.el.setCueSkin.value }));
    this.el.setHatStyle.addEventListener('change', () => emitPref({ hatStyle: this.el.setHatStyle.value }));
    this.el.setAccentColor.addEventListener('change', () => emitPref({ colorIndex: Number(this.el.setAccentColor.value) || 0 }));
    this.el.setBridgeStyle?.addEventListener('change', () => emitPref({ bridgeStyle: this.el.setBridgeStyle.value }));
    this.el.setAimGuide.addEventListener('change', () => emitPref({ aimGuide: this.el.setAimGuide.value }));

    const bindSlider = (inputEl, labelEl, key, fmt) => {
      inputEl.addEventListener('input', () => {
        const val = Number(inputEl.value);
        labelEl.textContent = fmt(val);
        emitPref({ [key]: val });
      });
      const blurMe = () => inputEl.blur();
      inputEl.addEventListener('change', blurMe);
      inputEl.addEventListener('pointerup', blurMe);
    };
    bindSlider(this.el.setMouseSens, this.el.valMouseSens, 'mouseSens', v => `${v.toFixed(1)}×`);
    bindSlider(this.el.setKeySens, this.el.valKeySens, 'keySens', v => `${v.toFixed(1)}×`);
    bindSlider(this.el.setShiftFactor, this.el.valShiftFactor, 'shiftFactor', v => `${v.toFixed(2)}×`);
    bindSlider(this.el.setChargeSpeed, this.el.valChargeSpeed, 'chargeSpeed', v => `${v.toFixed(1)}×`);
    bindSlider(this.el.setSfxVol, this.el.valSfxVol, 'sfxVolume', v => `${Math.round(v)}%`);
    bindSlider(this.el.setBgmVol, this.el.valBgmVol, 'bgmVolume', v => `${Math.round(v)}%`);

    this.el.setBgmOn.addEventListener('change', () => emitPref({ bgmEnabled: this.el.setBgmOn.checked }));
    this.el.setRefereeVoice?.addEventListener('change', () => emitPref({ refereeVoice: this.el.setRefereeVoice.checked }));
    this.el.setChalkWear?.addEventListener('change', () => emitPref({ chalkWear: this.el.setChalkWear.checked }));
    this.el.setMouseStroke?.addEventListener('change', () => emitPref({ mouseStroke: this.el.setMouseStroke.checked }));
    this.el.setAutoReplay.addEventListener('change', () => emitPref({ autoReplay: this.el.setAutoReplay.checked }));
    this.el.setShowMinimap.addEventListener('change', () => emitPref({ showMinimap: this.el.setShowMinimap.checked }));
    this.el.setShowFps.addEventListener('change', () => emitPref({ showFps: this.el.setShowFps.checked }));
    this.el.setShowHint.addEventListener('change', () => emitPref({ showHint: this.el.setShowHint.checked }));

    this.el.btnPushDeclare.addEventListener('click', () => {
      this.cb.onNineBallPushDeclare();
      this.el.btnPushDeclare.blur();
    });
    this.el.btnPushPlay.addEventListener('click', () => {
      this.cb.onNineBallPushChoice('play');
      this.el.btnPushPlay.blur();
    });
    this.el.btnPushPass.addEventListener('click', () => {
      this.cb.onNineBallPushChoice('pass');
      this.el.btnPushPass.blur();
    });

    // 精密微調步進按鈕（單擊精準微移 0.10°，按住 180ms 以上自動超緩慢平滑移動！）
    const bindNudgeBtn = (btn, dir) => {
      let holdTimer = null;
      const stopHold = () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        this.cb.onNudgeHold(0);
        btn.blur();
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.cb.onNudgeStep(dir);
        holdTimer = setTimeout(() => this.cb.onNudgeHold(dir), 180);
      });
      btn.addEventListener('pointerup', stopHold);
      btn.addEventListener('pointerleave', stopHold);
      btn.addEventListener('pointercancel', stopHold);
    };
    bindNudgeBtn(this.el.btnNudgeLeft, -1);
    bindNudgeBtn(this.el.btnNudgeRight, 1);
    this.el.btnFocusZoom.addEventListener('click', () => {
      this.cb.onToggleFocusZoom();
      this.el.btnFocusZoom.blur();
    });
    this.el.btnNextTarget.addEventListener('click', () => {
      this.cb.onNextTarget();
      this.el.btnNextTarget.blur();
    });
    this.el.btnHawkeye?.addEventListener('click', () => { this.cb.onToggleHawkEye?.(); this.el.btnHawkeye.blur(); });
    this.el.btnMouseStroke?.addEventListener('click', () => { this.cb.onToggleMouseStrokeMode?.(); this.el.btnMouseStroke.blur(); });
    this.el.btnCheerLight?.addEventListener('click', () => { this.cb.onSpectatorCheer?.('light'); this.el.btnCheerLight.blur(); });
    this.el.btnCheerBig?.addEventListener('click', () => { this.cb.onSpectatorCheer?.('big'); this.el.btnCheerBig.blur(); });
    this.el.btnUndo.addEventListener('click', () => { this.cb.onUndo(); this.el.btnUndo.blur(); });
    this.el.btnPlaceCue.addEventListener('click', () => { this.cb.onTogglePlacing(); this.el.btnPlaceCue.blur(); });
    this.el.btnAimGuide.addEventListener('click', () => { this.cb.onCycleAimGuide(); this.el.btnAimGuide.blur(); });
    this.el.btnReplay.addEventListener('click', () => { this.cb.onRequestReplay(); this.el.btnReplay.blur(); });
    this.el.btnConcede.addEventListener('click', () => { this.cb.onConcede(); this.el.btnConcede.blur(); });
    this.el.btnMute.addEventListener('click', () => { this.cb.onToggleMute(); this.el.btnMute.blur(); });
    this.el.btnToggleMinimap.addEventListener('click', () => { this.toggleMinimap(); this.el.btnToggleMinimap.blur(); });
    this.el.btnSkipReplay.addEventListener('click', () => { this.cb.onSkipReplay(); this.el.btnSkipReplay.blur(); });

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

    // 勝敗結算視窗（支援殘局下一關／錦標賽晉級下一輪與多局搶勝推進！）
    this.el.btnNextFrame.addEventListener('click', () => {
      const nextChId = this.el.btnNextFrame.dataset.challengeNext;
      const tAction = this.el.btnNextFrame.dataset.tournamentAction;
      if (nextChId) {
        this.cb.onStartChallenge?.(nextChId);
      } else if (tAction === 'next') {
        this.cb.onTournamentNextRound?.();
      } else if (tAction === 'restart') {
        this.cb.onStartTournament?.({
          tournamentTier: this.latestTournament?.tierId || this.selectedTournamentTier || 'masters',
          modeId: this.latestTournament?.modeId || this.selectedMode,
          playerName: this.el.playerNameInput.value,
          aimGuide: this.el.aimGuideSelect.value,
          ...(this.getCustomOpts ? this.getCustomOpts() : {})
        });
      } else {
        this.cb.onStartMatch();
      }
    });
    this.el.btnFrameBackLobby.addEventListener('click', () => {
      if (this.el.btnFrameBackLobby.dataset.openChallenges) {
        this.renderChallengesModal();
        this.el.challengesModal?.classList.remove('hidden');
      } else if (this.el.btnFrameBackLobby.dataset.openBracket) {
        if (this.latestTournament) this.renderTournamentModal(this.latestTournament);
        this.el.tournamentModal?.classList.remove('hidden');
      } else {
        this.cb.onReturnToLobby();
      }
    });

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

    // 母球打點盤（高低桿／左右塞，支援按住 Shift 超精細微調！）
    let draggingSpin = false;
    let lastSpinClientX = 0;
    let lastSpinClientY = 0;
    const updateSpinFromPointer = (clientX, clientY, fine = false) => {
      const rect = this.el.spinPad.getBoundingClientRect();
      const maxR = rect.width * 0.42;
      let dx, dy;
      if (fine) {
        dx = this.spinX + ((clientX - lastSpinClientX) / maxR) * 0.30;
        dy = this.spinY - ((clientY - lastSpinClientY) / maxR) * 0.30;
      } else {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        dx = (clientX - cx) / maxR;
        dy = -(clientY - cy) / maxR; // 往上為高桿 (+Y)
      }
      lastSpinClientX = clientX;
      lastSpinClientY = clientY;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      this.setSpin(dx, dy);
    };
    this.el.spinPad.addEventListener('pointerdown', (e) => {
      draggingSpin = true;
      lastSpinClientX = e.clientX;
      lastSpinClientY = e.clientY;
      this.el.spinPad.setPointerCapture(e.pointerId);
      updateSpinFromPointer(e.clientX, e.clientY, false);
    });
    this.el.spinPad.addEventListener('pointermove', (e) => {
      if (draggingSpin) updateSpinFromPointer(e.clientX, e.clientY, e.shiftKey);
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
          '<span><b>Shift / Alt</b> 狙擊微調</span>' +
          '<span><b>右鍵推拉 / Space</b> 出桿</span>' +
          '<span><b>H</b> 鷹眼 · <b>X</b> 擦巧克 · <b>E</b> 走動</span>';
      }
    }
  }

  setFocusZoomButton(active) {
    this.el.btnFocusZoom?.classList.toggle('active', Boolean(active));
  }

  setHawkEyeButton(active) {
    if (!this.el.btnHawkeye) return;
    this.el.btnHawkeye.classList.toggle('active', Boolean(active));
    this.el.btnHawkeye.textContent = active ? '🔬 鷹眼：開' : '🔬 鷹眼';
  }

  setMouseStrokeButton(active) {
    if (!this.el.btnMouseStroke) return;
    this.el.btnMouseStroke.classList.toggle('active', Boolean(active));
    this.el.btnMouseStroke.textContent = active ? '🖱 推拉中' : '🖱 推拉桿';
  }

  setChalkLevelUI(pct = 100, wearEnabled = true) {
    const val = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if (this.el.chalkPctPill) {
      this.el.chalkPctPill.textContent = wearEnabled ? `${val}%` : '∞';
    }
    if (this.el.btnChalkRub) {
      this.el.btnChalkRub.classList.toggle('chalk-low', Boolean(wearEnabled && val < 20));
    }
  }

  renderPublicRooms(rooms = []) {
    const list = Array.isArray(rooms) ? rooms : [];
    if (this.el.publicRoomsCount) {
      this.el.publicRoomsCount.textContent = String(list.length);
    }
    if (!this.el.publicRoomsList) return;
    if (list.length === 0) {
      this.el.publicRoomsList.innerHTML = `
        <div class="public-empty-box">
          <div>目前大廳還沒有公開進行中的房間，成為第一位房主吧！</div>
          <button id="btn-create-public-from-modal" type="button" class="btn btn-primary btn-sm">＋ 立即建立公開對戰房</button>
        </div>
      `;
      document.getElementById('btn-create-public-from-modal')?.addEventListener('click', () => {
        this.el.publicRoomsModal?.classList.add('hidden');
        if (this.el.onlinePublicCheck) this.el.onlinePublicCheck.checked = true;
        this.el.btnCreateOnline?.click();
      });
      return;
    }

    this.el.publicRoomsList.innerHTML = list.map((r) => {
      const playing = r.status === 'playing';
      const statusHtml = playing
        ? '<span class="room-status-pill playing">對戰中</span>'
        : '<span class="room-status-pill">等候中</span>';
      const tags = [
        r.doubles ? '👥 2v2 雙打' : '1v1 / 輪流',
        r.raceTo > 1 ? `🏆 搶 ${r.raceTo} 局` : '單局',
        r.shotClockSec > 0 ? `🔥 ${r.shotClockSec}s 限時` : '不限時'
      ].join(' · ');
      const canPlay = !playing && r.playersCount < r.maxPlayers;
      return `
        <div class="public-room-row">
          <div class="public-room-info">
            <div class="public-room-title">
              <span>${escapeHtml(r.modeName)}</span>
              <span>#${escapeHtml(r.code)}</span>
              ${statusHtml}
            </div>
            <div class="public-room-meta">房主：${escapeHtml(r.hostName)} · 選手 ${r.playersCount}/${r.maxPlayers} · 觀戰 ${r.spectatorsCount} · ${tags}</div>
          </div>
          <div class="public-room-actions">
            ${canPlay ? `<button type="button" class="btn btn-primary btn-xs pub-join-btn" data-code="${escapeHtml(r.code)}" data-spec="0">加入對戰</button>` : ''}
            <button type="button" class="btn btn-accent btn-xs pub-join-btn" data-code="${escapeHtml(r.code)}" data-spec="1">👁 進場觀戰</button>
          </div>
        </div>
      `;
    }).join('');

    this.el.publicRoomsList.querySelectorAll('.pub-join-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.el.publicRoomsModal?.classList.add('hidden');
        this.cb.onJoinRoom({
          code: btn.dataset.code,
          asSpectator: btn.dataset.spec === '1',
          playerName: this.el.playerNameInput.value,
          ...(this.getCustomOpts ? this.getCustomOpts() : {})
        });
      });
    });
  }

  setQualityButton(high) {
    if (!this.el.btnQuality) return;
    this.el.btnQuality.classList.toggle('active', Boolean(high));
    this.el.btnQuality.textContent = high ? '✨ 電影畫質' : '⚡ 流暢畫質';
  }

  showShotBadge(badge) {
    if (!this.el.shotBadgeBanner) return;
    clearTimeout(this.shotBadgeTimer);
    if (!badge?.text) {
      this.el.shotBadgeBanner.classList.add('hidden');
      return;
    }
    this.el.shotBadgeBanner.textContent = badge.text;
    this.el.shotBadgeBanner.className = `shot-badge ${badge.kind || 'gold'}`;
    this.shotBadgeTimer = setTimeout(() => {
      this.el.shotBadgeBanner.classList.add('hidden');
    }, 3400);
  }

  setMutedButton(muted) {
    this.el.btnMute.textContent = muted ? '🔇' : '🔊';
    this.el.btnMute.title = muted ? '取消靜音 (M)' : '靜音 (M)';
  }

  setBgmButton(enabled) {
    if (this.el.setBgmOn) this.el.setBgmOn.checked = Boolean(enabled);
  }

  setFpsBadge(fps) {
    if (!this.el.fpsBadge) return;
    this.el.fpsBadge.textContent = `${Math.round(fps)} FPS`;
  }

  /**
   * 將記憶的完整玩家偏好同步套用到設定彈窗與首頁選單
   */
  syncPrefsUI(prefs) {
    if (!prefs) return;
    const qMode = prefs.qualityMode || (prefs.highQuality === false ? 'pro120' : 'cinema');
    this.el.setQuality.value = qMode;
    if (this.el.setVenueTheme) this.el.setVenueTheme.value = prefs.venueTheme || 'whiskey';
    this.el.setFeltTheme.value = prefs.feltTheme;
    this.el.feltThemeSelect.value = prefs.feltTheme;
    this.el.setCueSkin.value = prefs.cueSkin;
    this.el.cueSkinSelect.value = prefs.cueSkin;
    this.el.setHatStyle.value = prefs.hatStyle;
    this.el.hatStyleSelect.value = prefs.hatStyle;
    this.el.setAccentColor.value = String(prefs.colorIndex ?? 0);
    this.el.accentColorSelect.value = String(prefs.colorIndex ?? 0);
    if (this.el.setBridgeStyle) this.el.setBridgeStyle.value = prefs.bridgeStyle || 'auto';
    this.el.setAimGuide.value = prefs.aimGuide;
    this.el.aimGuideSelect.value = prefs.aimGuide;
    this.selectedCharacterId = prefs.characterId || (prefs.bodyType === 'female' ? 'sophia' : 'james');
    this.selectedGlasses = prefs.glasses === 'noir' ? 'noir' : 'off';

    // 同步首頁發光膠囊與色票選中態
    const syncSeg = (container, val) => {
      container?.querySelectorAll('button[data-val]').forEach(b => b.classList.toggle('active', b.dataset.val === String(val)));
    };
    syncSeg(this.el.segAimGuide, prefs.aimGuide);
    syncSeg(this.el.segCharacterId, this.selectedCharacterId);
    syncSeg(this.el.segHatStyle, prefs.hatStyle || 'none');
    syncSeg(this.el.segGlasses, this.selectedGlasses);
    syncSeg(this.el.swatchAccentColor, prefs.colorIndex ?? 0);
    syncSeg(this.el.segCueSkin, prefs.cueSkin);
    syncSeg(this.el.segFeltTheme, prefs.feltTheme);
    syncSeg(this.el.segVenueTheme, prefs.venueTheme || 'whiskey');
    syncSeg(this.el.segCueballStyle, prefs.cueBallStyle || 'pro_dots');
    this.selectedVenueTheme = prefs.venueTheme || 'whiskey';
    if (prefs.playerName && !this.el.playerNameInput.dataset.edited) {
      this.el.playerNameInput.value = prefs.playerName;
    }
    this.refreshHomeStageCaption();

    this.el.setMouseSens.value = String(prefs.mouseSens);
    this.el.valMouseSens.textContent = `${Number(prefs.mouseSens).toFixed(1)}×`;
    this.el.setKeySens.value = String(prefs.keySens);
    this.el.valKeySens.textContent = `${Number(prefs.keySens).toFixed(1)}×`;
    this.el.setShiftFactor.value = String(prefs.shiftFactor);
    this.el.valShiftFactor.textContent = `${Number(prefs.shiftFactor).toFixed(2)}×`;
    this.el.setChargeSpeed.value = String(prefs.chargeSpeed);
    this.el.valChargeSpeed.textContent = `${Number(prefs.chargeSpeed).toFixed(1)}×`;
    this.el.setSfxVol.value = String(prefs.sfxVolume);
    this.el.valSfxVol.textContent = `${Math.round(prefs.sfxVolume)}%`;
    this.el.setBgmVol.value = String(prefs.bgmVolume);
    this.el.valBgmVol.textContent = `${Math.round(prefs.bgmVolume)}%`;

    this.el.setBgmOn.checked = Boolean(prefs.bgmEnabled);
    if (this.el.setRefereeVoice) this.el.setRefereeVoice.checked = Boolean(prefs.refereeVoice ?? true);
    if (this.el.setChalkWear) this.el.setChalkWear.checked = Boolean(prefs.chalkWear ?? true);
    if (this.el.setMouseStroke) this.el.setMouseStroke.checked = Boolean(prefs.mouseStroke ?? true);
    this.el.setAutoReplay.checked = Boolean(prefs.autoReplay);
    this.el.setShowMinimap.checked = Boolean(prefs.showMinimap);
    if (this.el.setShowFps) this.el.setShowFps.checked = Boolean(prefs.showFps ?? true);
    this.el.setShowHint.checked = Boolean(prefs.showHint);

    this.el.minimapBox.classList.toggle('hidden', !prefs.showMinimap);
    this.el.fpsBadge?.classList.toggle('hidden', !(prefs.showFps ?? true));
    this.el.controlsHint.classList.toggle('hidden', !prefs.showHint);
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

  showBreakSpeed(kmh) {
    if (!this.el.breakSpeedBadge || !kmh) return;
    this.el.breakSpeedBadge.textContent = `⚡ 開球測速：${Number(kmh).toFixed(1)} km/h`;
    this.el.breakSpeedBadge.classList.remove('hidden');
    clearTimeout(this.breakSpeedTimer);
    this.breakSpeedTimer = setTimeout(() => {
      this.el.breakSpeedBadge.classList.add('hidden');
    }, 3400);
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
      if (this.el.lobbyRaceSelect) this.el.lobbyRaceSelect.value = String(room.settings.raceTo || 1);
      if (this.el.lobbyClockSelect) this.el.lobbyClockSelect.value = String(room.settings.shotClockSec || 0);
      if (this.el.lobbyDoublesSelect) this.el.lobbyDoublesSelect.value = room.settings.doubles ? '1' : '0';

      this.el.lobbyModeSelect.disabled = !isHost;
      this.el.lobbyAimSelect.disabled = !isHost;
      if (this.el.lobbyRaceSelect) this.el.lobbyRaceSelect.disabled = !isHost;
      if (this.el.lobbyClockSelect) this.el.lobbyClockSelect.disabled = !isHost;
      if (this.el.lobbyDoublesSelect) this.el.lobbyDoublesSelect.disabled = !isHost;
      this.el.lobbyModeDesc.textContent = room.settings.doubles
        ? '👥 2v2 雙打輪流制（Scotch Doubles）：紅隊 (A) 對決藍隊 (B)，同隊進球也要輪流接力出桿！'
        : mode.description;

      const me = room.members.find(m => m.id === mySocketId);
      this.el.btnToggleRole.textContent = me?.role === 'player' ? '切換至觀戰席' : '加入參賽席';
      this.el.btnSwitchTeam?.classList.toggle('hidden', !room.settings.doubles || me?.role !== 'player');
      const hasFillAI = room.members.some(m => m.isLobbyFillAI);
      if (this.el.btnFillDoublesAI) {
        this.el.btnFillDoublesAI.classList.toggle('hidden', !isHost || !room.settings.doubles);
        this.el.btnFillDoublesAI.textContent = hasFillAI ? '🧹 移除補位 AI' : '🤖 AI 補齊 2v2';
      }
      this.el.btnStartMatch.classList.toggle('hidden', !isHost);

      this.el.lobbyMembers.innerHTML = room.members.map((m, idx) => {
        const hostTag = m.id === room.hostId ? '<span class="tag host">房主</span>' : '';
        const teamTag = room.settings.doubles && m.role === 'player'
          ? (m.team === 'B' ? '<span class="tag team-b">🔵 藍隊</span>' : '<span class="tag team-a">🔴 紅隊</span>')
          : '';
        const rankTag = m.rankBadge ? `<span class="tag rank">${escapeHtml(m.rankBadge)}</span>` : '';
        const roleTag = m.role === 'player'
          ? '<span class="tag player">參賽席</span>'
          : '<span class="tag spec">觀戰席</span>';
        const winTag = `<span class="tag wins">${m.wins} 勝</span>`;
        return `
          <div class="member-row">
            <span class="member-name">${idx + 1}. ${escapeHtml(m.name)}</span>
            <div class="member-tags">${teamTag}${rankTag}${hostTag}${roleTag}${winTag}</div>
          </div>
        `;
      }).join('');
      return;
    }

    // 進入球局中 HUD
    this.el.lobbyOverlay.classList.add('hidden');
    this.el.hudRoot.classList.remove('hidden');

    const match = room.match;
    const isChallenge = room.roomType === 'challenge' && Boolean(match?.challenge);
    const isTournament = room.roomType === 'tournament' && Boolean(room.tournament);
    this.latestTournament = isTournament ? room.tournament : null;
    const aiLabels = { amateur: '業餘', pro: '職業', master: '大師', apex: '世界之巔' };
    this.el.hudRoomBadge.textContent = isChallenge
      ? `🎯 殘局第 ${match.challenge.index} 關`
      : (isTournament
        ? `${room.tournament.tierIcon} ${room.tournament.tierName}`
        : (room.roomType === 'online'
          ? `房號 ${room.code} 📋`
          : (room.roomType === 'vs_ai'
            ? `${room.settings.doubles ? '👥 2v2 AI' : 'vs AI'}（${aiLabels[room.settings.aiLevel] || '職業'}）`
            : (room.roomType === 'solo' ? '單人練習' : (room.settings.doubles ? '👥 本機 2v2' : '本機雙人')))));
    this.el.hudModeBadge.textContent = mode.shortName;

    // 👑 8 強俱樂部錦標賽即時賽程列
    if (this.el.tournamentHudBar) {
      this.el.tournamentHudBar.classList.toggle('hidden', !isTournament);
      if (isTournament) {
        const t = room.tournament;
        this.el.tournamentHudLabel.textContent = `${t.tierIcon} ${t.tierName} · ${t.roundName} (${t.roundIndex + 1}/3) · +${t.earnedBonusPts}分`;
      }
    }

    // 多局搶勝＆2v2 雙打賽制橫幅
    if (this.el.seriesHeader) {
      const raceTo = room.series?.raceTo || 1;
      const showSeries = !isChallenge && (raceTo > 1 || match?.doubles);
      this.el.seriesHeader.classList.toggle('hidden', !showSeries);
      if (showSeries) {
        const parts = [];
        if (match?.doubles) parts.push('👥 2v2 雙打');
        if (raceTo > 1) parts.push(`🏆 搶 ${raceTo} 局 · 第 ${room.series?.rackNumber || 1} 局`);
        if (match?.doubles && match?.activeShooterName && match.phase !== 'frame_over') {
          parts.push(`輪到：${escapeHtml(match.activeShooterName)}`);
        }
        this.el.seriesHeader.innerHTML = parts.map(p => `<span>${p}</span>`).join('<span class="sep">·</span>');
      }
    }

    // 殘局挑戰頂部專用列
    if (this.el.challengeHudBar) {
      this.el.challengeHudBar.classList.toggle('hidden', !isChallenge);
      if (isChallenge) {
        const ch = match.challenge;
        const stars = '★'.repeat(ch.difficulty) + '☆'.repeat(5 - ch.difficulty);
        this.el.challengeHudTitle.textContent = `第 ${ch.index} 關 · ${ch.title} (${stars})`;
        const left = Math.max(0, ch.maxShots - ch.shotsUsed);
        this.el.challengeHudShots.textContent = `剩餘桿數：${left} / ${ch.maxShots}`;
      }
    }

    // 同步限時出桿計時器 HUD
    this.updateShotClock(room.shotClock, canControlTurn && match?.phase !== 'frame_over');

    // 工具列權限與按鈕顯示
    this.el.btnUndo.classList.toggle('hidden', !room.canUndo);
    this.el.btnHawkeye?.classList.toggle('hidden', !room.lastShotHawkEye);
    this.el.btnReplay.classList.toggle('hidden', !room.hasReplay);
    this.el.btnBackLobby.classList.toggle('hidden', !isHost || room.roomType !== 'online');
    this.el.btnConcede.classList.toggle('hidden', !match || match.phase === 'frame_over');
    this.el.btnConcede.textContent = isChallenge ? '🔄 重試' : (room.roomType === 'solo' ? '🔄 重開' : '🏳 重開');
    this.el.btnChalkToss.classList.toggle('hidden', room.roomType === 'solo' || isChallenge);

    // 場邊互動鼓掌喝采條（觀戰或等待對手／AI 出桿時顯示，絕不干擾自己瞄準！）
    const showCheerBar = Boolean(
      match && match.phase !== 'frame_over' &&
      !canControlTurn &&
      room.roomType !== 'solo' && room.roomType !== 'challenge'
    );
    this.el.spectatorCheerBar?.classList.toggle('hidden', !showCheerBar);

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

    // 美式九號球 WPA 推球（Push-Out）宣告／對手接打或讓回決策條
    const pushChoice = match?.nineBallPushChoice;
    const canDeclarePush = Boolean(
      canControlTurn && match && match.modeId === 'nineball' &&
      match.nineBallPushAvailable && match.phase === 'aiming'
    );
    const showPushChoice = Boolean(
      canControlTurn && pushChoice && match.phase === 'aiming'
    );
    this.el.nineBallPushBar.classList.toggle('hidden', !(canDeclarePush || showPushChoice));
    if (showPushChoice) {
      this.el.nineBallPushLabel.textContent = `⚡ ${pushChoice.pusherName} 已推球，請選擇：`;
      this.el.btnPushDeclare.classList.add('hidden');
      this.el.btnPushPlay.classList.remove('hidden');
      this.el.btnPushPass.classList.remove('hidden');
    } else if (canDeclarePush) {
      this.el.nineBallPushLabel.textContent = '⚡ 開球後首桿特權：';
      this.el.btnPushDeclare.classList.remove('hidden');
      this.el.btnPushDeclare.classList.toggle('active', Boolean(match.nineBallPushActive));
      this.el.btnPushDeclare.textContent = match.nineBallPushActive ? '✓ 已宣告推球（再點取消）' : '宣告推球 (Push-Out)';
      this.el.btnPushPlay.classList.add('hidden');
      this.el.btnPushPass.classList.add('hidden');
    }

    // 司諾克 WST 職業轉播即時資訊條（剩餘最高分、分差與超分斯諾克桿數！）
    const st = match?.snookerTelemetry;
    if (st && match.modeId.startsWith('snooker') && match.phase !== 'frame_over') {
      const overHtml = st.isOverScore
        ? `<span class="over-warn">🔥 已超分！落後方需做 ${st.snookersRequired} 桿斯諾克</span>`
        : (match.players.length === 2 ? `<span>分差：${st.leadDiff}</span>` : '');
      this.el.snookerTelemetryBar.innerHTML = `<span>檯面剩餘最高：<b>${st.pointsRemaining}</b> 分</span>${overHtml}`;
      this.el.snookerTelemetryBar.classList.remove('hidden');
    } else {
      this.el.snookerTelemetryBar.classList.add('hidden');
    }

    const canPlace = Boolean(
      canControlTurn && match &&
      (match.ballInHand || room.roomType === 'solo') &&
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

    // 本局結束／殘局通關／錦標賽奪冠頒獎視窗
    if (match && match.phase === 'frame_over') {
      this.el.frameOverModal.classList.remove('hidden');
      const modalCard = this.el.frameOverModal.querySelector('.modal-card');
      const isChamp = Boolean(
        (match.isSeriesOver && (room.series?.raceTo || 1) > 1) ||
        (isTournament && room.tournament?.status === 'champion')
      );
      modalCard?.classList.toggle('champion-ceremony', isChamp);

      if (isChallenge) {
        delete this.el.btnNextFrame.dataset.tournamentAction;
        delete this.el.btnFrameBackLobby.dataset.openBracket;
        const ch = match.challenge;
        const passed = ch.result === 'cleared';
        const nextCh = getNextChallenge(ch.id);
        this.el.frameOverTitle.textContent = passed ? `🎉 第 ${ch.index} 關完美通關！` : `❌ 第 ${ch.index} 關挑戰未達成`;
        this.el.frameOverDesc.textContent = passed ? match.lastEvent : `${match.lastEvent} 提示：${ch.tip}`;
        this.el.frameOverStats.innerHTML = `
          <div class="stat-pill">
            <strong>${escapeHtml(ch.title)}</strong>
            <span>使用桿數：${ch.shotsUsed} / ${ch.maxShots} 桿</span>
            <span>難度：${'★'.repeat(ch.difficulty)}${'☆'.repeat(5 - ch.difficulty)}</span>
          </div>
        `;
        this.el.btnNextFrame.classList.remove('hidden');
        this.el.btnNextFrame.textContent = (passed && nextCh) ? `⏭ 挑戰第 ${nextCh.index} 關` : '🔄 再試一次本關';
        this.el.btnNextFrame.dataset.challengeNext = (passed && nextCh) ? nextCh.id : ch.id;
        this.el.btnFrameBackLobby.classList.remove('hidden');
        this.el.btnFrameBackLobby.textContent = '🎯 選其他關卡';
        this.el.btnFrameBackLobby.dataset.openChallenges = '1';
      } else if (isTournament) {
        delete this.el.btnNextFrame.dataset.challengeNext;
        delete this.el.btnFrameBackLobby.dataset.openChallenges;
        const t = room.tournament;
        if (t.status === 'champion') {
          this.el.frameOverTitle.textContent = `👑 ${t.tierName} 總冠軍誕生！`;
          this.el.frameOverDesc.textContent = `🏆 連勝 3 輪橫掃 8 強！本輪奪冠狂領 +${t.lastRoundBonusPts} 積分（本屆累計額外獎勵 +${t.earnedBonusPts} 分）！`;
          this.el.btnNextFrame.textContent = '🏆 再次報名挑戰錦標賽';
          this.el.btnNextFrame.dataset.tournamentAction = 'restart';
        } else if (t.status === 'between_rounds') {
          this.el.frameOverTitle.textContent = `🔥 ${t.placementLabel}（+${t.lastRoundBonusPts} 積分）`;
          this.el.frameOverDesc.textContent = `下一輪【${t.roundName}】將迎戰 ${t.currentOpponent?.name || '俱樂部強敵'}！`;
          this.el.btnNextFrame.textContent = `▶ 出戰【${t.roundName}】`;
          this.el.btnNextFrame.dataset.tournamentAction = 'next';
        } else {
          this.el.frameOverTitle.textContent = `🏁 錦標賽結算 · ${t.placementLabel}`;
          this.el.frameOverDesc.textContent = `雖敗猶榮！本屆獲得參賽獎勵 +${t.earnedBonusPts} 額外段位積分。`;
          this.el.btnNextFrame.textContent = '🏆 重新報名捲土重來';
          this.el.btnNextFrame.dataset.tournamentAction = 'restart';
        }
        this.el.frameOverStats.innerHTML = `
          <div class="stat-pill">
            <strong>${t.tierIcon} ${escapeHtml(t.tierName)}（${escapeHtml(t.multiplierLabel)}）</strong>
            <span>目前成績：${escapeHtml(t.placementLabel)}</span>
            <span>本屆錦標賽額外獎勵：+${t.earnedBonusPts} 段位積分</span>
          </div>
        `;
        this.el.btnNextFrame.classList.remove('hidden');
        this.el.btnFrameBackLobby.classList.remove('hidden');
        this.el.btnFrameBackLobby.textContent = '🏆 檢視 8 強賽程表';
        this.el.btnFrameBackLobby.dataset.openBracket = '1';
      } else {
        delete this.el.btnNextFrame.dataset.challengeNext;
        delete this.el.btnNextFrame.dataset.tournamentAction;
        delete this.el.btnFrameBackLobby.dataset.openChallenges;
        delete this.el.btnFrameBackLobby.dataset.openBracket;
        this.el.btnFrameBackLobby.textContent = '回大廳換模式';

        const winner = match.players.find(p => p.id === match.winnerId);
        const raceTo = room.series?.raceTo || 1;
        if (isChamp) {
          const sScores = match.players.map(p => `${p.name} ${room.series?.scores?.[p.id] || 0}`).join(' : ');
          this.el.frameOverTitle.textContent = `👑 錦標賽總冠軍 · ${room.series.championName}！`;
          this.el.frameOverDesc.textContent = `🏆 搶 ${raceTo} 局正式賽奪冠！（總比數 ${sScores}）`;
          this.el.btnNextFrame.textContent = `🏆 開啟全新搶 ${raceTo} 局系列賽`;
        } else if (raceTo > 1) {
          this.el.frameOverTitle.textContent = winner ? `🏆 第 ${room.series.rackNumber} 局：${winner.name} 拿下！` : '本局結束';
          this.el.frameOverDesc.textContent = match.lastEvent;
          this.el.btnNextFrame.textContent = `▶ 開始第 ${room.series.rackNumber + 1} 局（搶 ${raceTo} 局）`;
        } else {
          this.el.frameOverTitle.textContent = winner ? `🏆 ${winner.name} 獲勝！` : '本局結束';
          this.el.frameOverDesc.textContent = match.lastEvent;
          this.el.btnNextFrame.textContent = '🎱 再來一局';
        }

        if (match.modeId.startsWith('snooker')) {
          this.el.frameOverStats.innerHTML = match.players.map(p => {
            const shots = match.shotsTaken?.[p.id] || 0;
            const pots = match.potsMade?.[p.id] || 0;
            const acc = shots > 0 ? Math.round((pots / shots) * 100) : 0;
            const rackW = raceTo > 1 ? `<span>系列賽局數：${room.series?.scores?.[p.id] || 0} / ${raceTo}</span>` : '';
            return `
              <div class="stat-pill">
                <strong>${escapeHtml(p.name)}</strong>
                ${rackW}
                <span>得分：${match.scores[p.id] || 0} · 最高單桿：${match.highestBreaks[p.id] || 0}</span>
                <span>進球率：${acc}%（${pots}/${shots}）</span>
              </div>
            `;
          }).join('');
        } else {
          this.el.frameOverStats.innerHTML = match.players.map(p => {
            const member = room.members.find(m => m.id === p.id);
            const shots = match.shotsTaken?.[p.id] || 0;
            const pots = match.potsMade?.[p.id] || 0;
            const acc = shots > 0 ? Math.round((pots / shots) * 100) : 0;
            const streak = match.highestStreaks?.[p.id] || 0;
            const winLine = raceTo > 1
              ? `系列賽比數：${room.series?.scores?.[p.id] || 0} / ${raceTo} 勝`
              : `累計勝場：${member?.wins || 0}`;
            return `
              <div class="stat-pill">
                <strong>${escapeHtml(p.name)}</strong>
                <span>${winLine}</span>
                <span>進球率：${acc}% · 最高連進：${streak}</span>
              </div>
            `;
          }).join('');
        }

        this.el.btnNextFrame.classList.toggle('hidden', !isHost);
        this.el.btnFrameBackLobby.classList.toggle('hidden', !isHost || room.roomType !== 'online');
      }
    } else {
      this.el.frameOverModal.classList.add('hidden');
    }
  }

  /**
   * 🔥 更新限時出桿計時器 HUD（最後 5 秒紅光急促脈動，顯示每局 1 次 +30s 加時特權！）
   */
  updateShotClock(clock, showExtBtn = false) {
    if (!this.el.shotClockBar) return;
    if (!clock || !clock.enabled) {
      this.el.shotClockBar.classList.add('hidden');
      return;
    }
    this.el.shotClockBar.classList.remove('hidden');
    const sec = Math.max(0, Number(clock.remainingSec) || 0);
    this.el.shotClockTime.textContent = `${sec}s`;
    this.el.shotClockBar.classList.toggle('urgent', !clock.paused && sec <= 5 && sec > 0);
    this.el.shotClockBar.classList.toggle('warn', !clock.paused && sec <= 10 && sec > 5);
    this.el.shotClockBar.classList.toggle('paused', Boolean(clock.paused));

    const extLeft = clock.activeSlotId ? (clock.extensionsLeft?.[clock.activeSlotId] || 0) : 0;
    const canExt = Boolean(showExtBtn && !clock.paused && extLeft > 0);
    this.el.btnUseExtension?.classList.toggle('hidden', !canExt);
  }

  /**
   * 🏆 渲染個人生涯數據殿堂、段位進度與俱樂部勝率排行榜（本地＋線上即時合併！）
   */
  refreshHomeStageCaption() {
    if (!this.el.homeStageCaption) return;
    const venueNames = {
      whiskey: '🥃 暗黑威士忌俱樂部',
      crucible: '🏆 英國世錦賽劇院',
      loft: '☀️ 紐約午後陽光閣樓'
    };
    const modeNames = {
      nineball: '美式九號球',
      eightball: '中式黑八',
      snooker6: '司諾克 6 紅球',
      snooker15: '司諾克 15 紅球'
    };
    const vTxt = venueNames[this.selectedVenueTheme || 'whiskey'] || venueNames.whiskey;
    const mTxt = modeNames[this.selectedMode || 'nineball'] || '美式九號球';
    this.el.homeStageCaption.textContent = `${vTxt} · ${mTxt}`;
  }

  updateCareerUI(career, leaderboard = []) {
    this.latestCareer = career;
    this.latestLeaderboard = leaderboard;
    const rank = getRankInfo(career);

    if (this.el.btnHomeCareer) {
      const pName = this.el.playerNameInput?.value?.trim() || career?.name || '球手 1';
      this.el.btnHomeCareer.textContent = `${rank.tier.icon} ${rank.tier.name} · ${pName}`;
    }

    if (this.el.careerMePane && career) {
      const acc = career.totalShots > 0 ? Math.round((career.totalPots / career.totalShots) * 100) : 0;
      const winRate = career.matchesPlayed > 0 ? Math.round((career.wins / career.matchesPlayed) * 100) : 0;
      const chCleared = Object.keys(career.challengesCleared || {}).length;
      const pct = Math.round(rank.progress * 100);
      const nextText = rank.nextTier
        ? `距離 ${rank.nextTier.icon} ${rank.nextTier.name} 還差 <b>${rank.pointsToNext}</b> 積分`
        : '👑 已登上俱樂部最高榮譽「世界之巔」！';

      const modesList = [
        { id: 'nineball', label: '🟡 美式九號球' },
        { id: 'eightball', label: '🎱 中式黑八' },
        { id: 'snooker6', label: '🔴 司諾克 6紅' },
        { id: 'snooker15', label: '🏆 司諾克 15紅' }
      ];
      const modeBars = modesList.map(m => {
        const ms = career.modeStats?.[m.id] || { played: 0, wins: 0 };
        const mr = ms.played > 0 ? Math.round((ms.wins / ms.played) * 100) : 0;
        return `
          <div class="mode-stat-row">
            <span>${m.label}</span>
            <div class="mode-bar-track"><div class="mode-bar-fill" style="width:${mr}%"></div></div>
            <b>${ms.wins} 勝 / ${ms.played} 場 (${mr}%)</b>
          </div>
        `;
      }).join('');

      const tierStrip = RANK_TIERS.map(t => {
        const unlocked = rank.points >= t.minPts;
        return `<span class="tier-chip ${unlocked ? 'unlocked' : ''}" title="${t.desc}（${t.minPts} 分）">${t.icon} ${t.name}</span>`;
      }).join('');

      this.el.careerMePane.innerHTML = `
        <div class="rank-hero">
          <div class="rank-crest" style="border-color:${rank.tier.color}">
            <div class="rank-icon">${rank.tier.icon}</div>
            <div class="rank-title" style="color:${rank.tier.color}">${rank.tier.name}</div>
            <div class="rank-pts">${rank.points} 積分</div>
          </div>
          <div class="rank-meta">
            <div class="rank-player-name">${escapeHtml(career.name || '球手 1')}</div>
            <p class="rank-desc">${rank.tier.desc}</p>
            <div class="rank-progress-bar"><div class="rank-progress-fill" style="width:${pct}%;background:${rank.tier.color}"></div></div>
            <div class="rank-next">${nextText}</div>
            <div class="tier-strip">${tierStrip}</div>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-box"><span>總勝場 / 勝率</span><strong>${career.wins} 勝 · ${winRate}%</strong><small>共 ${career.matchesPlayed} 場對戰</small></div>
          <div class="kpi-box"><span>生涯總進球率</span><strong>${acc}%</strong><small>${career.totalPots} / ${career.totalShots} 桿 · 最高連進 ${career.bestStreak}</small></div>
          <div class="kpi-box gold"><span>司諾克單桿殿堂</span><strong>${career.bestSnookerBreak} 分</strong><small>破百 ${career.centuryBreaks} 次 · 147 滿分 ${career.max147Count} 次</small></div>
          <div class="kpi-box"><span>清台 / 錦標賽冠軍</span><strong>🏆 ${career.tournamentWins || 0} 冠 · ${career.clearTables} 清台</strong><small>錦標賽加分 +${career.tournamentBonusPts || 0} · 搶局 ${career.raceTrophies} 座</small></div>
          <div class="kpi-box"><span>特技神球＆最快開球</span><strong>⚡${career.bankShots} 翻 · 🚀${career.jumpShots} 跳</strong><small>最快開球 ${career.bestBreakSpeedKmh ? `${career.bestBreakSpeedKmh} km/h` : '--'} · 🌀${career.masseShots} 弧線</small></div>
          <div class="kpi-box accent"><span>殘局特技挑戰</span><strong>${chCleared} / ${CHALLENGES.length} 關</strong><small>完成每關 +40 段位積分</small></div>
        </div>

        <div class="mode-stats-box">
          <h4>各模式對戰勝率統計</h4>
          ${modeBars}
        </div>
      `;
    }

    if (this.el.careerLbPane) {
      const rows = (leaderboard || []).map((row, i) => {
        const medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : `#${i + 1}`));
        const total = (row.wins || 0) + (row.losses || 0);
        const wr = total > 0 ? Math.round((row.wins / total) * 100) : 0;
        const acc = row.totalShots > 0 ? Math.round((row.totalPots / row.totalShots) * 100) : 0;
        const r = row.rank || getRankInfo(row.points || 0);
        const isMe = !row.isAI && career && row.name === career.name;
        return `
          <tr class="${isMe ? 'me-row' : ''}">
            <td><b>${medal}</b></td>
            <td>${escapeHtml(row.name)} ${row.isAI ? '<span class="mini-tag ai">AI</span>' : '<span class="mini-tag live">玩家</span>'}</td>
            <td style="color:${r.tier.color}">${r.tier.icon} ${r.tier.name}</td>
            <td><b>${row.points}</b></td>
            <td>${row.wins}勝 / ${wr}%</td>
            <td>${acc}%</td>
            <td>${row.bestSnookerBreak || 0}</td>
          </tr>
        `;
      }).join('');
      this.el.careerLbPane.innerHTML = `
        <table class="lb-table">
          <thead>
            <tr><th>排名</th><th>選手</th><th>段位</th><th>積分</th><th>勝場／勝率</th><th>進球率</th><th>最高單桿</th></tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="7">尚無排行資料</td></tr>'}</tbody>
        </table>
      `;
    }
  }

  /**
   * 👑 渲染 8 強單敗淘汰錦標賽即時賽程樹（八強 → 四強 → 總決賽！）
   */
  renderTournamentModal(t) {
    if (!t || !this.el.tournamentBracketBody) return;
    this.latestTournament = t;
    if (this.el.tournamentModalTitle) {
      this.el.tournamentModalTitle.textContent = `${t.tierIcon} ${t.tierName}（${t.multiplierLabel}）`;
    }
    if (this.el.tournamentModalSub) {
      this.el.tournamentModalSub.textContent = `目前進度：${t.placementLabel} · 單敗淘汰制，每輪勝場與奪冠皆可獲巨額段位積分！`;
    }
    if (this.el.tournamentEarnedBadge) {
      this.el.tournamentEarnedBadge.textContent = `本屆累計錦標賽加分：+${t.earnedBonusPts || 0} 分`;
    }
    if (this.el.btnTournamentNext) {
      const canNext = t.status === 'between_rounds';
      this.el.btnTournamentNext.classList.toggle('hidden', !canNext);
      if (canNext) this.el.btnTournamentNext.textContent = `▶ 出戰【${t.roundName}】`;
    }
    if (this.el.btnTournamentRestart) {
      const ended = t.status === 'champion' || t.status === 'eliminated';
      this.el.btnTournamentRestart.classList.toggle('hidden', !ended);
    }

    const renderSlot = (player, winnerId) => {
      if (!player) return '<div class="bracket-slot"><span>待定...</span></div>';
      const isMe = Boolean(player.isHuman);
      const won = Boolean(winnerId && winnerId === player.id);
      const lost = Boolean(winnerId && winnerId !== player.id);
      const cls = `${isMe ? 'is-me' : ''} ${won ? 'won' : (lost ? 'lost' : '')}`.trim();
      const tag = won ? '✓' : (isMe ? '你' : '');
      return `<div class="bracket-slot ${cls}"><span>${escapeHtml(player.name)}</span><b>${tag}</b></div>`;
    };

    this.el.tournamentBracketBody.innerHTML = (t.rounds || []).map((round) => {
      const matchesHtml = (round.matches || []).map((m) => {
        const hasHuman = Boolean(m.a?.isHuman || m.b?.isHuman);
        return `
          <div class="bracket-match ${hasHuman ? 'is-human' : ''}">
            ${renderSlot(m.a, m.winnerId)}
            ${renderSlot(m.b, m.winnerId)}
          </div>
        `;
      }).join('');
      return `
        <div class="bracket-col">
          <div class="bracket-col-title">${escapeHtml(round.short)}</div>
          ${matchesHtml}
        </div>
      `;
    }).join('');
  }

  /**
   * 🎯 渲染 18 關經典殘局挑戰／特技球訓練營選單
   */
  renderChallengesModal() {
    if (!this.el.challengesGrid) return;
    const clearedMap = this.latestCareer?.challengesCleared || {};
    const clearedCount = Object.keys(clearedMap).length;
    if (this.el.challengesProgressText) {
      this.el.challengesProgressText.textContent = `已通關 ${clearedCount} / ${CHALLENGES.length} 關 · 每關皆自動擺好球型並計入生涯積分！`;
    }

    if (this.el.challengesCatTabs) {
      this.el.challengesCatTabs.innerHTML = CHALLENGE_CATEGORIES.map(cat => `
        <button type="button" class="tab-btn ${this.selectedChallengeCat === cat.id ? 'active' : ''}" data-cat="${cat.id}">${cat.label}</button>
      `).join('');
      this.el.challengesCatTabs.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.selectedChallengeCat = btn.dataset.cat;
          this.renderChallengesModal();
        });
      });
    }

    const list = this.selectedChallengeCat === 'all'
      ? CHALLENGES
      : CHALLENGES.filter(c => c.category === this.selectedChallengeCat);

    const modeTagMap = { nineball: '九號球', eightball: '黑八', snooker6: '司諾克 6紅', snooker15: '司諾克 15紅' };
    this.el.challengesGrid.innerHTML = list.map(ch => {
      const rec = clearedMap[ch.id];
      const stars = '★'.repeat(ch.difficulty) + '☆'.repeat(5 - ch.difficulty);
      return `
        <div class="challenge-card ${rec ? 'cleared' : ''}">
          <div class="ch-card-top">
            <span class="ch-num">第 ${ch.index} 關</span>
            <span class="ch-mode">${modeTagMap[ch.modeId] || ch.modeId}</span>
            <span class="ch-stars">${stars}</span>
          </div>
          <div class="ch-card-title">${rec ? '✅ ' : ''}${escapeHtml(ch.title)}</div>
          <p class="ch-card-desc">${escapeHtml(ch.description)}</p>
          <div class="ch-card-foot">
            <span class="ch-par">限 ${ch.maxShots} 桿${rec ? ` · 最佳 ${rec.bestShots} 桿` : ''}</span>
            <button type="button" class="btn btn-primary btn-xs ch-start-btn" data-ch-id="${ch.id}">${rec ? '再挑戰' : '開始挑戰'}</button>
          </div>
        </div>
      `;
    }).join('');

    this.el.challengesGrid.querySelectorAll('.ch-start-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.chId;
        this.el.challengesModal.classList.add('hidden');
        this.cb.onStartChallenge?.(id);
      });
    });
  }

  renderScoreboard(room, match) {
    if (!match) return;
    const isSnooker = match.modeId.startsWith('snooker');
    const isEight = match.modeId === 'eightball';
    const raceTo = room.series?.raceTo || 1;

    const html = match.players.map((p, idx) => {
      const isActive = idx === match.currentTurnIndex && match.phase !== 'frame_over';
      const member = room.members.find(m => m.id === p.id);
      const wins = raceTo > 1 ? (room.series?.scores?.[p.id] || 0) : (member ? member.wins : 0);

      let sub = raceTo > 1 ? `局數 ${wins} / ${raceTo}` : `勝 ${wins}`;
      if (isSnooker) {
        const sc = match.scores[p.id] || 0;
        const brk = match.breaks[p.id] || 0;
        sub = `${sc} 分${brk > 0 ? ` · 單桿 ${brk}` : ''}${raceTo > 1 ? ` · (${wins}/${raceTo})` : ''}`;
      } else if (isEight && !match.eightBallOpen) {
        const grp = match.eightBallGroups[p.id];
        if (grp === 'solids' || grp === 'stripes') {
          const left = match.balls.filter(b => !b.pocketed && (grp === 'solids' ? (b.id >= 1 && b.id <= 7) : (b.id >= 9 && b.id <= 15))).length;
          sub = left === 0
            ? `🎯 聽牌打 8 號 · ${raceTo > 1 ? `${wins}/${raceTo}` : `勝${wins}`}`
            : `${grp === 'solids' ? '全色' : '花色'} 剩${left} · ${raceTo > 1 ? `${wins}/${raceTo}` : `勝${wins}`}`;
        }
      } else if (match.modeId === 'nineball' && match.players.length === 2) {
        const fouls = match.consecutiveFouls?.[p.id] || 0;
        if (fouls >= 2) sub = `⚠️ 連犯2次 · ${sub}`;
        else if (fouls === 1) sub = `犯1 · ${sub}`;
      }

      // 多局搶勝發光勝局圓點（Race Pips！）
      let pipsHtml = '';
      if (raceTo > 1) {
        let dots = '';
        for (let i = 0; i < raceTo; i++) {
          dots += `<span class="race-pip ${i < wins ? 'won' : ''}"></span>`;
        }
        pipsHtml = `<div class="race-pips">${dots}</div>`;
      }

      // 2v2 雙打隊友名單與即時擊球箭頭
      let rosterHtml = '';
      if (match.doubles && p.roster?.length) {
        const activeSub = p.roster[p.activeSubIndex % p.roster.length];
        rosterHtml = `<div class="team-roster">${p.roster.map(r => {
          const shootingNow = isActive && activeSub?.id === r.id;
          return `<span class="roster-chip ${shootingNow ? 'shooting' : ''}">${shootingNow ? '▸ ' : ''}${escapeHtml(r.name)}</span>`;
        }).join('')}</div>`;
      }

      const teamCls = p.team === 'A' ? 'team-card-a' : (p.team === 'B' ? 'team-card-b' : '');
      return `
        <div class="score-card ${teamCls} ${isActive ? 'active' : ''}">
          <div class="score-name">${isActive ? '▸ ' : ''}${escapeHtml(p.name)}</div>
          <div class="score-sub">${sub}</div>
          ${pipsHtml}
          ${rosterHtml}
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
