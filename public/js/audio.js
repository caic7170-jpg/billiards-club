/**
 * 程式化撞球音效引擎（Web Audio API）
 * 無須下載音檔即可合成逼真的：出桿皮頭撞擊聲、酚醛樹脂撞球清脆碰撞聲、庫邊低沉回彈聲、進袋滾落聲與勝場提示音
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.sfxVolume = 0.90;
    this.bgmVolume = 0.65;
    this.sfxBus = null;
    this.bgmBus = null;
    this.bgmEnabled = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.rollGain = null;
    this.lastBallHitTs = 0;
    this.lastRailHitTs = 0;
    this.refereeVoiceEnabled = true;
  }

  setRefereeVoice(enabled) {
    this.refereeVoiceEnabled = Boolean(enabled);
    if (!this.refereeVoiceEnabled && typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;
      this.sfxBus.connect(this.ctx.destination);
      this.bgmBus = this.ctx.createGain();
      this.bgmBus.gain.value = this.bgmVolume;
      this.bgmBus.connect(this.ctx.destination);
      this.initRollingNoise();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(v)));
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
  }

  setBgmVolume(v) {
    this.bgmVolume = Math.max(0, Math.min(1, Number(v)));
    if (this.bgmBus && this.ctx) {
      this.bgmBus.gain.setTargetAtTime(this.bgmVolume, this.ctx.currentTime, 0.03);
    }
  }

  setBGM(enabled) {
    const next = Boolean(enabled);
    if (this.bgmEnabled === next) return this.bgmEnabled;
    return this.toggleBGM();
  }

  /**
   * 建立球在精紡球呢上滾動的細膩低頻沙沙聲（依球速即時調整音量）
   */
  initRollingNoise() {
    if (!this.ctx || this.rollGain) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.35;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    bp.Q.value = 0.9;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(bp).connect(gain).connect(this.sfxBus || this.ctx.destination);
    src.start();
    this.rollGain = gain;
  }

  /**
   * 依當前場上滾動總速度平滑更新球呢摩擦聲
   */
  updateRollingSound(totalSpeed = 0) {
    if (!this.ctx || !this.rollGain) return;
    const target = this.muted ? 0 : Math.min(0.11, Math.max(0, (totalSpeed - 0.12) * 0.018));
    this.rollGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  /**
   * 切換微醺暗黑酒館爵士背景音樂（Web Audio 即時合成低音提琴 Walking Bass ＋ 電鋼琴和弦）
   */
  toggleBGM() {
    this.bgmEnabled = !this.bgmEnabled;
    if (this.bgmEnabled) {
      this.startJazzBGM();
    } else {
      this.stopJazzBGM();
    }
    return this.bgmEnabled;
  }

  startJazzBGM() {
    this.stopJazzBGM();
    if (!this.bgmEnabled || this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    // 經典 II-V-I-VI 暗黑酒館爵士進行：Dm9 → G13 → Cmaj9 → A7b13
    const progression = [
      { bass: [73.42, 87.31, 98.00, 110.00], chord: [293.66, 349.23, 440.00, 523.25, 659.25] }, // Dm9
      { bass: [98.00, 123.47, 146.83, 130.81], chord: [246.94, 329.63, 349.23, 440.00] },       // G13
      { bass: [65.41, 82.41, 98.00, 116.54], chord: [261.63, 329.63, 392.00, 493.88, 587.33] }, // Cmaj9
      { bass: [110.00, 98.00, 87.31, 82.41], chord: [277.18, 349.23, 392.00, 493.88] }          // A7alt
    ];

    const beatMs = 690; // 慵懶 ~87 BPM
    const playBeat = () => {
      if (!this.bgmEnabled || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const barIdx = Math.floor(this.bgmStep / 4) % progression.length;
      const beatInBar = this.bgmStep % 4;
      const bar = progression[barIdx];

      // 1. 撥弦低音提琴（Walking Double Bass）
      const bassFreq = bar.bass[beatInBar];
      const bOsc = this.ctx.createOscillator();
      bOsc.type = 'triangle';
      bOsc.frequency.setValueAtTime(bassFreq, now);
      const bLp = this.ctx.createBiquadFilter();
      bLp.type = 'lowpass';
      bLp.frequency.setValueAtTime(280, now);
      const bGain = this.ctx.createGain();
      bGain.gain.setValueAtTime(0.001, now);
      bGain.gain.linearRampToValueAtTime(0.085, now + 0.025);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      bOsc.connect(bLp).connect(bGain).connect(this.bgmBus || this.ctx.destination);
      bOsc.start(now);
      bOsc.stop(now + 0.65);

      // 2. 溫暖 Rhodes 電鋼琴和弦（每小節第 1 拍與偶爾第 3 拍切分輕點）
      if (beatInBar === 0 || (beatInBar === 2 && barIdx % 2 === 1)) {
        for (const freq of bar.chord) {
          const osc = this.ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.015, now + 0.04);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 1.85);
          osc.connect(g).connect(this.bgmBus || this.ctx.destination);
          osc.start(now);
          osc.stop(now + 1.9);
        }
      }

      // 3. 極輕爵士銅鈸刷奏點綴
      if (beatInBar === 1 || beatInBar === 3) {
        const dur = 0.08;
        const nBuf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
        const nd = nBuf.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.02));
        const nSrc = this.ctx.createBufferSource();
        nSrc.buffer = nBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 6200;
        const ng = this.ctx.createGain();
        ng.gain.value = 0.012;
        nSrc.connect(hp).connect(ng).connect(this.bgmBus || this.ctx.destination);
        nSrc.start(now);
      }

      this.bgmStep += 1;
    };

    playBeat();
    this.bgmTimer = setInterval(playBeat, beatMs);
  }

  stopJazzBGM() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stopJazzBGM();
      this.updateRollingSound(0);
    } else if (this.bgmEnabled) {
      this.startJazzBGM();
    }
  }

  /**
   * 球桿擊打母球的沉實「咚/噠」聲
   */
  playCueStrike(power = 0.5) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gainVal = Math.max(0.12, Math.min(0.65, 0.14 + power * 0.52));

    // 短促皮頭衝擊雜訊
    const dur = 0.045;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.exp(-i / (ctx.sampleRate * 0.008));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100 + power * 700, now);
    filter.Q.setValueAtTime(1.8, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(gainVal, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter).connect(g1).connect(this.sfxBus || ctx.destination);
    noise.start(now);

    // 木質球桿共振低頻
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220 + power * 90, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(gainVal * 0.7, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g2).connect(this.sfxBus || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /**
   * 酚醛樹脂球體清脆「喀！」撞擊聲
   */
  playBallHit(intensity = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBallHitTs < 10) return; // 10ms 細緻連擊間隔，開球炸裂聲層次感爆棚！
    this.lastBallHitTs = nowMs;

    const now = ctx.currentTime;
    const norm = Math.max(0.04, Math.min(1, intensity / 4.2));
    const vol = 0.06 + norm * 0.52;

    // 高頻雙共振峰模擬樹脂球清脆敲擊
    const freqs = [2680 + Math.random() * 240, 5120 + Math.random() * 400];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.86, now + 0.028);

      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * (i === 0 ? 0.65 : 0.35), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(now);
      osc.stop(now + 0.035);
    }

    // 微量瞬態敲擊聲
    const dur = 0.016;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.0025));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(vol * 0.55, now);
    src.connect(hp).connect(gn).connect(this.sfxBus || ctx.destination);
    src.start(now);
  }

  /**
   * 撞擊橡膠庫邊的低沉回彈聲
   */
  playRailHit(intensity = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastRailHitTs < 30) return;
    this.lastRailHitTs = nowMs;

    const now = ctx.currentTime;
    const norm = Math.max(0.05, Math.min(1, intensity / 3.8));
    const vol = 0.05 + norm * 0.38;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 + norm * 45, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(g).connect(this.sfxBus || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * 依進球速度分層的擬真落袋聲學：
   * - 輕推慢滾入袋：細膩棉網／皮革咕嚕落袋聲
   * - 大力灌袋：清脆真皮後壁「啪！」重擊＋沉厚袋底回響
   * - 若該袋網內已有先前的球：140ms 後補上真實「喀！」一聲進袋碰球聲！
   */
  playPocketDrop(speed = 1.4, existingInPocket = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hard = Math.max(0, Math.min(1, (speed - 0.6) / 2.8));

    // 1. 大力灌袋瞬間的真皮後壁「啪！」衝擊聲
    if (hard > 0.22) {
      const dur = 0.055;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.011));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(620 + hard * 480, now);
      lp.Q.setValueAtTime(1.1, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18 + hard * 0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp).connect(g).connect(this.sfxBus || ctx.destination);
      src.start(now);
    }

    // 2. 球體落入皮袋／球網的三段悶響滾動
    const times = hard > 0.45 ? [0.02, 0.085, 0.16] : [0.0, 0.08, 0.175];
    const freqs = hard > 0.45 ? [245, 162, 112] : [180, 128, 96];
    const gains = hard > 0.45 ? [0.30, 0.21, 0.14] : [0.16, 0.13, 0.09];

    for (let i = 0; i < times.length; i++) {
      const t = now + times[i];
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.54, t + 0.075);

      const g = ctx.createGain();
      g.gain.setValueAtTime(gains[i], t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.082);

      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.085);
    }

    // 3. 若該袋裡已經躺著先前進的球，補上一聲清脆悶響的袋底「喀！」碰球聲！
    if (existingInPocket > 0) {
      const tClack = now + 0.155;
      for (const freq of [2550 + Math.random() * 220, 4780]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, tClack);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.85, tClack + 0.025);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.14 + hard * 0.12, tClack);
        g.gain.exponentialRampToValueAtTime(0.001, tClack + 0.028);
        osc.connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(tClack);
        osc.stop(tClack + 0.032);
      }
    }

    // 4. 球落袋後沿桌底實木回球軌道滾動至集球盒的溫潤木軌滾球聲（0.34s 延遲！）
    this.playBallReturnRoll(0.34);
  }

  /**
   * 大力開球 10～15 顆球同時爆裂散開的多層次「炸球立體聲場」！
   */
  playBreakExplosion(power = 0.85) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const norm = Math.max(0.35, Math.min(1, power));

    const dur = 0.08;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.015));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400 + norm * 1200, now);
    bp.Q.setValueAtTime(0.9, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35 + norm * 0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
    src.start(now);

    const count = 5 + Math.round(norm * 4);
    for (let k = 0; k < count; k++) {
      const t = now + 0.012 + k * (0.008 + Math.random() * 0.014);
      const f = 2500 + Math.random() * 1400;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.82, t + 0.025);
      const og = ctx.createGain();
      const v = (0.28 - k * 0.025) * norm;
      og.gain.setValueAtTime(Math.max(0.04, v), t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.028);
      osc.connect(og).connect(this.sfxBus || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.032);
    }
  }

  /**
   * 進球後球沿桌底實木回球軌道滾進集球箱的溫潤低頻木軌聲＋輕脆入槽聲
   */
  playBallReturnRoll(delaySec = 0.34) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + delaySec;
    const dur = 0.42;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      lp = lp * 0.92 + (Math.random() * 2 - 1) * 0.08;
      const env = Math.sin((i / d.length) * Math.PI);
      d[i] = lp * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(210, start);
    filter.Q.setValueAtTime(1.6, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    src.connect(filter).connect(g).connect(this.sfxBus || ctx.destination);
    src.start(start);

    const endT = start + dur - 0.03;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, endT);
    osc.frequency.exponentialRampToValueAtTime(135, endT + 0.045);
    const eg = ctx.createGain();
    eg.gain.setValueAtTime(0.09, endT);
    eg.gain.exponentialRampToValueAtTime(0.001, endT + 0.05);
    osc.connect(eg).connect(this.sfxBus || ctx.destination);
    osc.start(endT);
    osc.stop(endT + 0.055);
  }

  /**
   * 巧克不足大塞球「滑桿（Miscue）」乾脆木頭打滑聲「咔！」
   */
  playMiscueSound() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 0.075;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.012));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3100, now);
    bp.Q.setValueAtTime(3.2, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
    src.start(now);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.05);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.18, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(og).connect(this.sfxBus || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /**
   * 🚬 3D 紳士抽菸專屬音效（清脆打火機點火咔噠聲 → 溫潤細膩吸氣燃紙聲 → 慵懶呼氣吐煙氣流聲！）
   */
  playSmokeSound() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 金屬打火機清脆咔噠聲
    const clickOsc = ctx.createOscillator();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(2600, now);
    clickOsc.frequency.exponentialRampToValueAtTime(980, now + 0.028);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.16, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    clickOsc.connect(cg).connect(this.sfxBus || ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.036);

    // 2. 細膩吸氣菸頭燃紙微嘶聲 (0.25s - 1.10s)
    const inhDur = 0.85;
    const inhBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * inhDur), ctx.sampleRate);
    const id = inhBuf.getChannelData(0);
    for (let i = 0; i < id.length; i++) {
      const u = i / id.length;
      const crackle = Math.random() < 0.012 ? 2.4 : 0.7;
      id[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI) * crackle;
    }
    const inhSrc = ctx.createBufferSource();
    inhSrc.buffer = inhBuf;
    const inhBp = ctx.createBiquadFilter();
    inhBp.type = 'bandpass';
    inhBp.frequency.setValueAtTime(2400, now + 0.25);
    inhBp.Q.setValueAtTime(1.8, now + 0.25);
    const inhG = ctx.createGain();
    inhG.gain.setValueAtTime(0.055, now + 0.25);
    inhG.gain.exponentialRampToValueAtTime(0.001, now + 0.25 + inhDur);
    inhSrc.connect(inhBp).connect(inhG).connect(this.sfxBus || ctx.destination);
    inhSrc.start(now + 0.25);

    // 3. 仰頭慵懶呼氣吐煙氣流聲 (1.75s - 3.05s)
    const exhDur = 1.25;
    const exhBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * exhDur), ctx.sampleRate);
    const ed = exhBuf.getChannelData(0);
    for (let i = 0; i < ed.length; i++) {
      const u = i / ed.length;
      ed[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI);
    }
    const exhSrc = ctx.createBufferSource();
    exhSrc.buffer = exhBuf;
    const exhLp = ctx.createBiquadFilter();
    exhLp.type = 'bandpass';
    exhLp.frequency.setValueAtTime(980, now + 1.75);
    exhLp.frequency.exponentialRampToValueAtTime(420, now + 1.75 + exhDur);
    exhLp.Q.setValueAtTime(1.1, now + 1.75);
    const exhG = ctx.createGain();
    exhG.gain.setValueAtTime(0.085, now + 1.75);
    exhG.gain.exponentialRampToValueAtTime(0.001, now + 1.75 + exhDur);
    exhSrc.connect(exhLp).connect(exhG).connect(this.sfxBus || ctx.destination);
    exhSrc.start(now + 1.75);
  }

  /**
   * 真實巧克粉擦拭皮頭「沙、沙、沙」細膩摩擦聲
   */
  playChalkRub() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const offset of [0.0, 0.19, 0.38]) {
      const t = now + offset;
      const dur = 0.13;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length;
        const env = Math.sin(u * Math.PI);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2900 + Math.random() * 450, t);
      bp.Q.setValueAtTime(2.6, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
      src.start(t);
    }
  }

  /**
   * 獲勝和弦音效
   */
  playWinFanfare() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /**
   * 犯規提示音
   */
  playFoulTone() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.linearRampToValueAtTime(140, now + 0.22);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(lp).connect(g).connect(this.sfxBus || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /**
   * 3D 紳士嘲諷專屬音效（勾手響指、三連慢鼓掌、爵士扶帽和弦、悶音長號打哈欠）
   */
  playTauntSound(tauntId = 'beckon') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (tauntId === 'bird') {
      // 🖕 綜藝消音「嗶——！」＋低音霸氣重拍！
      const bleep = ctx.createOscillator();
      bleep.type = 'sine';
      bleep.frequency.setValueAtTime(1000, now);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.14, now);
      bg.gain.setValueAtTime(0.14, now + 0.30);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      bleep.connect(bg).connect(this.sfxBus || ctx.destination);
      bleep.start(now);
      bleep.stop(now + 0.38);

      const bass = ctx.createOscillator();
      bass.type = 'triangle';
      bass.frequency.setValueAtTime(150, now);
      bass.frequency.exponentialRampToValueAtTime(52, now + 0.24);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.28, now);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      bass.connect(g2).connect(this.sfxBus || ctx.destination);
      bass.start(now);
      bass.stop(now + 0.28);
      return;
    }

    if (tauntId === 'throat') {
      // 💀 冷血拔刃「錚——！」金屬劃空音效
      const dur = 0.28;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length;
        d[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI) * 0.7;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.frequency.exponentialRampToValueAtTime(5600, now + dur);
      bp.Q.setValueAtTime(5.5, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
      src.start(now);
      return;
    }

    if (tauntId === 'cry') {
      // 😭 搞笑假哭「嗚哇～嗚哇～」滑音
      for (const off of [0.0, 0.34, 0.68]) {
        const t = now + off;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(580, t);
        osc.frequency.exponentialRampToValueAtTime(340, t + 0.26);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(t);
        osc.stop(t + 0.30);
      }
      return;
    }

    if (tauntId === 'shrug') {
      // 🤷 喜感上揚「欸～？」雙音撥弦
      for (const [off, f0, f1] of [[0.0, 290, 440], [0.16, 440, 620]]) {
        const t = now + off;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(f1, t + 0.13);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.16, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(t);
        osc.stop(t + 0.16);
      }
      return;
    }

    if (tauntId === 'kiss') {
      // 😘 清脆飛吻「啾！」＋亮金閃光音
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now + 0.12);
      osc.frequency.exponentialRampToValueAtTime(1480, now + 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(now + 0.12);
      osc.stop(now + 0.26);
      return;
    }

    if (tauntId === 'flex') {
      // 💪 冠軍亮肌銅管強力雙音和弦
      for (const f of [220, 329.63, 440, 554.37]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1200, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.06, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(lp).connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(now);
        osc.stop(now + 0.44);
      }
      return;
    }

    if (tauntId === 'clap') {
      // 3 下充滿嘲諷感的慢動作掌聲（與 3D 雙手拍合節拍精準同步！）
      for (const offset of [0.36, 1.08, 1.80]) {
        const t = now + offset;
        const dur = 0.085;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) {
          const env = Math.exp(-i / (ctx.sampleRate * 0.018));
          d[i] = (Math.random() * 2 - 1) * env;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1450 + Math.random() * 180, t);
        bp.Q.setValueAtTime(1.4, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
        src.start(t);
      }
      return;
    }

    if (tauntId === 'hattip') {
      // 優雅復古爵士大九和弦滑奏
      const chord = [440, 554.37, 659.25, 830.61, 987.77];
      chord.forEach((freq, i) => {
        const t = now + i * 0.045;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(t);
        osc.stop(t + 0.46);
      });
      return;
    }

    if (tauntId === 'yawn') {
      // 俏皮悶音長號「哇—哇—哇～～」催促音效
      const notes = [
        { f0: 330, f1: 311, t: 0.00, dur: 0.24 },
        { f0: 293, f1: 277, t: 0.28, dur: 0.24 },
        { f0: 261, f1: 196, t: 0.56, dur: 0.55 }
      ];
      for (const n of notes) {
        const t = now + n.t;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(n.f0, t);
        osc.frequency.exponentialRampToValueAtTime(n.f1, t + n.dur);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(680, t);
        lp.frequency.linearRampToValueAtTime(340, t + n.dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
        osc.connect(lp).connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.02);
      }
      return;
    }

    // 預設 beckon（勾手挑釁）：雙響指＋俏皮上揚挑釁滑音
    for (const offset of [0.06, 0.26]) {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(offset < 0.15 ? 420 : 540, t);
      osc.frequency.exponentialRampToValueAtTime(offset < 0.15 ? 640 : 880, t + 0.10);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }

  /**
   * 限時出桿計時器倒數心跳聲（最後 10 秒輕滴答，最後 5 秒緊迫雙拍心跳＋高音逼迫感！）
   */
  playClockTick(urgent = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (urgent) {
      // 緊迫低頻雙拍心跳（Lub-Dub）＋清脆競技提示音
      for (const [dt, f0, amp] of [[0, 118, 0.22], [0.14, 92, 0.16]]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f0, now + dt);
        osc.frequency.exponentialRampToValueAtTime(42, now + dt + 0.11);
        const g = ctx.createGain();
        g.gain.setValueAtTime(amp, now + dt);
        g.gain.exponentialRampToValueAtTime(0.001, now + dt + 0.12);
        osc.connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(now + dt);
        osc.stop(now + dt + 0.13);
      }
      const beep = ctx.createOscillator();
      beep.type = 'triangle';
      beep.frequency.setValueAtTime(980, now);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.11, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      beep.connect(bg).connect(this.sfxBus || ctx.destination);
      beep.start(now);
      beep.stop(now + 0.085);
    } else {
      const tick = ctx.createOscillator();
      tick.type = 'sine';
      tick.frequency.setValueAtTime(760, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      tick.connect(g).connect(this.sfxBus || ctx.destination);
      tick.start(now);
      tick.stop(now + 0.05);
    }
  }

  /**
   * 啟動「⏱ +30s 加時特權」奢華黃銅鐘響
   */
  playExtensionChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [dt, f] of [[0, 587.33], [0.09, 880.0]]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + dt);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now + dt);
      g.gain.exponentialRampToValueAtTime(0.001, now + dt + 0.34);
      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(now + dt);
      osc.stop(now + dt + 0.36);
    }
  }

  /**
   * 殘局通關／錦標賽奪冠盛大號角和弦
   */
  playChallengeClear() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5];
    chord.forEach((f, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g).connect(this.sfxBus || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  /**
   * 👏 俱樂部現場觀眾分層聲效反應（light 輕掌聲 / big 熱烈歡呼掌聲 / ooh 惋惜嘆氣；徹底零人聲機器人廣播！）
   */
  playAudienceReaction(kind = 'light') {
    if (!this.refereeVoiceEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === 'ooh') {
      // 差點進袋或犯規時，全場觀眾低沉柔和的「喔～」惋惜聲（雙共振峰暖聲模擬）
      const freqs = [245, 310];
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.76, now + 0.58);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(520, now);
        bp.Q.setValueAtTime(2.4, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.045, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
        osc.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
        osc.start(now);
        osc.stop(now + 0.65);
      }
      return;
    }

    const big = kind === 'big';
    const totalClaps = big ? 34 : 14;
    const spreadSec = big ? 1.85 : 0.95;

    for (let i = 0; i < totalClaps; i++) {
      const t = now + Math.random() * spreadSec;
      const dur = 0.052 + Math.random() * 0.036;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let j = 0; j < d.length; j++) {
        d[j] = (Math.random() * 2 - 1) * Math.exp(-j / (ctx.sampleRate * 0.011));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100 + Math.random() * 1500, t);
      bp.Q.setValueAtTime(1.15, t);
      const g = ctx.createGain();
      const env = Math.sin(((t - now) / Math.max(0.1, spreadSec)) * Math.PI);
      g.gain.setValueAtTime((big ? 0.15 : 0.085) * (0.45 + 0.55 * env), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
      src.start(t);
    }

    // 精彩神球／奪冠時加上柔和溫暖的觀眾歡呼聲浪
    if (big) {
      const dur = 1.45;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length;
        const env = Math.sin(u * Math.PI);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(840, now);
      bp.frequency.linearRampToValueAtTime(1120, now + 0.6);
      bp.frequency.linearRampToValueAtTime(720, now + dur);
      bp.Q.setValueAtTime(1.6, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(bp).connect(g).connect(this.sfxBus || ctx.destination);
      src.start(now);
    }
  }

  playAudienceApplause(big = false) {
    this.playAudienceReaction(big ? 'big' : 'light');
  }

  // 依玩家需求關閉進球語音廣播，保留純粹酒館觀眾現場掌聲與歡呼！
  speakReferee() {}
}
