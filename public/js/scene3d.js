/**
 * Three.js 3D 撞球俱樂部渲染引擎
 * 包含：三種規格實體 3D 球桌、程序化編號／Pro-Cup 球體貼圖、真實球體滾動自旋、
 * 3D 球桿拉桿動畫、瞄準輔助線、自由球區域高亮、三種視角平滑切換與巧克粉特效
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GAME_MODES, CUE_SKINS, getTableGeometry, getSnookerSpots } from '/shared/constants.js';
import { computeAimPreview, isValidCuePlacement } from '/shared/physics.js';
import { setupRack } from '/shared/rules.js';
import { AvatarManager3D } from './avatars3d.js';

const TABLE_SURFACE_Y = 0.80; // 球桌面距離地板高度 (m)

export const FELT_THEMES = {
  default:  { name: '模式預設', felt: null, accent: null, cushion: null },
  crimson:  { name: '酒館深紅', felt: '#c43b42', accent: '#8c2229', cushion: '#9e2b32' },
  emerald:  { name: '皇家翠綠', felt: '#1a6e42', accent: '#10492b', cushion: '#145834' },
  blue:     { name: '大師賽事藍', felt: '#1b608f', accent: '#103e5e', cushion: '#144c72' },
  obsidian: { name: '午夜黑金', felt: '#262c36', accent: '#171b22', cushion: '#1d222b' }
};

export const VENUE_THEMES = {
  whiskey: {
    name: '🥃 暗黑威士忌俱樂部',
    bg: '#120d0c',
    fog: '#120d0c',
    fogDensity: 0.032,
    exposure: 1.08,
    hemiSky: '#ffe2c2',
    hemiGround: '#1e1410',
    hemiInt: 0.48,
    hallColor: '#ffd4a0',
    hallInt: 0.84,
    rimWarmColor: '#ffdfb4',
    rimWarmInt: 0.82,
    rimCoolColor: '#8eb4e2',
    rimCoolInt: 0.28,
    lampColor: '#fff0d6',
    lampInt: 3.7,
    wallLightInt: 1.40,
    wallUpper: '#211715',
    floorTint: '#ffffff',
    wainscotTint: '#ffffff',
    ceilColor: '#140e0c',
    moteColor: '#ffe4b5',
    moteOpacity: 0.36
  },
  crucible: {
    name: '🏆 英國世錦賽劇院',
    bg: '#080b14',
    fog: '#080b14',
    fogDensity: 0.038,
    exposure: 1.16,
    hemiSky: '#d4e4ff',
    hemiGround: '#0d1222',
    hemiInt: 0.50,
    hallColor: '#dbeafe',
    hallInt: 0.95,
    rimWarmColor: '#fde68a',
    rimWarmInt: 0.95,
    rimCoolColor: '#60a5fa',
    rimCoolInt: 0.62,
    lampColor: '#f8fbff',
    lampInt: 4.5,
    wallLightInt: 0.55,
    wallUpper: '#0e1526',
    floorTint: '#6c758a',
    wainscotTint: '#635c6e',
    ceilColor: '#070a12',
    moteColor: '#bfdbfe',
    moteOpacity: 0.24
  },
  loft: {
    name: '☀️ 紐約午後陽光閣樓',
    bg: '#322923',
    fog: '#352b24',
    fogDensity: 0.016,
    exposure: 1.28,
    hemiSky: '#fff7e6',
    hemiGround: '#594230',
    hemiInt: 1.15,
    hallColor: '#fff0cf',
    hallInt: 1.75,
    rimWarmColor: '#ffe0a3',
    rimWarmInt: 1.55,
    rimCoolColor: '#cfe4ff',
    rimCoolInt: 0.58,
    lampColor: '#fff6e3',
    lampInt: 3.2,
    wallLightInt: 0.90,
    wallUpper: '#57483d',
    floorTint: '#edd7b8',
    wainscotTint: '#d8be9c',
    ceilColor: '#3a3028',
    moteColor: '#fff1cc',
    moteOpacity: 0.44
  }
};

export class BilliardsScene3D {
  constructor(container) {
    this.container = container;
    this.modeId = null;
    this.feltTheme = 'default';
    this.venueTheme = 'whiskey';

    // 渲染器與場景（深邃暖棕暗黑酒館基調）
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#120d0c');
    this.scene.fog = new THREE.FogExp2('#120d0c', 0.032);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.05, 40);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);

    // 視角狀態：'home_showcase' (首頁沉浸實景) | 'fp' (第一人稱瞄準) | 'walk' (第一人稱自由走動觀察) | 'orbit' (3D自由) | 'top' (高空俯視)
    this.cameraMode = 'home_showcase';
    this.orbitYaw = -Math.PI * 0.5;
    this.orbitPitch = 0.62;
    this.orbitDist = 2.65;
    this.fpElevation = 0.34;
    this.walkPose = { x: -0.45, z: 1.55, yaw: -Math.PI / 2, pitch: -0.26, eyeY: 1.56 };
    this.camPosCurrent = new THREE.Vector3(-1.22, TABLE_SURFACE_Y + 0.84, 2.68);
    this.camTargetCurrent = new THREE.Vector3(0.18, TABLE_SURFACE_Y + 0.36, -0.25);

    // 場景物件群組
    this.roomGroup = new THREE.Group();
    this.tableGroup = new THREE.Group();
    this.ballsGroup = new THREE.Group();
    this.pocketNetBallsGroup = new THREE.Group();
    this.avatarsGroup = new THREE.Group();
    this.overlayGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();

    this.scene.add(
      this.roomGroup,
      this.tableGroup,
      this.ballsGroup,
      this.pocketNetBallsGroup,
      this.avatarsGroup,
      this.overlayGroup,
      this.fxGroup
    );
    this.avatarManager = new AvatarManager3D(this.avatarsGroup);

    // 電影級後製光影（半解析度 UnrealBloomPass ＋ V5 暗黑酒館電影膠片色彩分級與柔邊暗角，維持 85-120FPS！）
    this.qualityMode = 'cinema'; // 'cinema' | 'pro120' | 'fast'
    this.highQuality = true;
    this.cueBallStyle = 'pro_dots'; // 'pro_dots' (六紅點轉播母球) | 'classic' (純象牙白)
    this.composer = null;
    this.bloomPass = null;
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(480, 320), 0.16, 0.36, 0.88);
      this.composer.addPass(this.bloomPass);
      // V5：極輕量暗黑酒館膠片分級著色器（香檳金高光＋溫潤暗部＋柔和電影暗角）
      const noirFilmPass = new ShaderPass({
        uniforms: { tDiffuse: { value: null } },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          varying vec2 vUv;
          void main() {
            vec4 col = texture2D(tDiffuse, vUv);
            // 輕微電影對比與微暖金高光層次
            vec3 c = col.rgb;
            float luma = dot(c, vec3(0.299, 0.587, 0.114));
            c = mix(c * vec3(0.98, 0.96, 1.02), c * vec3(1.03, 1.01, 0.96), smoothstep(0.18, 0.78, luma));
            // 柔和四周電影暗角（Vignette）讓球桌成為視覺絕對焦點
            vec2 d = vUv - vec2(0.5);
            float vig = 1.0 - dot(d, d) * 0.42;
            c *= clamp(vig, 0.74, 1.0);
            gl_FragColor = vec4(c, col.a);
          }
        `
      });
      this.composer.addPass(noirFilmPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
    }

    // 球體快取、球桌程序化貼圖快取（切換球類／桌布 < 3ms 零卡頓！）與球袋可視進球快取
    this.ballMeshes = new Map(); // id -> { mesh, shadow, radius, lastX, lastZ }
    this.ballTextureCache = new Map();
    this.tableTexCache = new Map();
    this.pocketNetMeshes = new Map(); // id -> { mesh, pocketId }
    this.ballShadowTexture = this.createSoftShadowTexture();

    // 球桿、瞄準輔助線、報袋金環、擺球預覽、焦距拉近（純 FOV 光學放大，無運鏡！）
    this.cueGroup = null;
    this.cueSkinId = 'classic';
    this.currentCueElev = 0.085;
    this.focusZoomActive = false;
    this.cueStrikeAnim = { active: false, t: 0, startPull: 0, angle: 0, x: 0, z: 0, elev: 0.085 };
    this.aimObjects = null;
    this.placementMesh = null;
    this.ghostCueMesh = null;
    this.calledPocketRing = null;
    this.calledPocketId = null;
    this.legalTargetIds = null;

    // 視覺打擊回饋特效（巧克粉拋射、粉塵微粒、進袋金環、桌布燒痕、高速撞球微閃、吊燈飄浮金色光塵、3D 抽菸煙霧！）
    this.chalkFxList = [];
    this.dustParticles = [];
    this.smokePuffs = [];
    this.smokeTextures = [0, 1, 2].map(v => this.createSmokeTexture(v));
    this.smokeTexture = this.smokeTextures[0];
    this.fpSmokeTimer = 0;
    this.fpSmokeEmitCooldown = 0;
    this.pocketGlowList = [];
    this.burnMarkList = [];
    this.impactSparkList = [];
    this.ambientMotes = null;
    this.ceilingGroup = null;
    this.replay = { active: false, data: null, cursor: 0, onEnd: null };
    this.tauntPreview = { active: false, memberId: null, timer: 0 };

    // 滑鼠射線
    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE_SURFACE_Y);

    // 最新渲染狀態
    this.latestBalls = [];
    this.latestPhase = 'aiming';
    this.latestAim = { angle: 0, power: 0, spinX: 0, spinY: 0, charging: false };
    this.aimGuideMode = 'full';
    this.showCue = true;
    this.isPlacing = false;
    this.placementRestriction = 'anywhere';
    this.hoverPlacePos = null;
    this.avatarContext = null;

    this.buildEnvironmentMap();
    this.buildClubRoom();
    this.buildCueStick();
    this.buildAimHelpers();
    this.buildHawkEyeGroup();
    this.buildTable('nineball');
    this.showHomeDisplayRack('nineball');
    this.setVenueTheme('whiskey');
    this.resize();
  }

  /**
   * V1：程序化烘培俱樂部 HDR 環境反射貼圖（三盞長條頂燈＋暖金吧檯光帶＋桌布反光，讓每顆撞球都有真實 3 燈箱鏡面反射！）
   */
  buildEnvironmentMap() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#161316');

    // 三盞高亮度暖白球桌頂燈長條（會在每顆 Aramith 球面映出超迷人的三條長高光！）
    const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff7e6').multiplyScalar(2.4) });
    for (const lx of [-2.3, 0, 2.3]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.62), lightMat);
      panel.position.set(lx, 3.8, 0);
      panel.rotation.x = Math.PI / 2;
      envScene.add(panel);
    }

    // 暖金酒館吧檯與壁燈光點反射
    const warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d9934c').multiplyScalar(1.6) });
    for (const [x, z, ry] of [[-4.8, -3.8, 0], [0, -4.4, 0], [4.8, -3.8, 0], [-4.8, 3.8, Math.PI], [4.8, 3.8, Math.PI]]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0), warmMat);
      s.position.set(x, 1.85, z);
      s.rotation.y = ry;
      envScene.add(s);
    }

    // 柔和底部檯呢反光
    const bounce = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({ color: '#1b4738' })
    );
    bounce.position.y = -2.8;
    bounce.rotation.x = -Math.PI / 2;
    envScene.add(bounce);

    const envRT = pmrem.fromScene(envScene, 0.032);
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const maxDpr = this.qualityMode === 'fast' ? 1.0 : (this.qualityMode === 'pro120' ? 1.5 : 2.0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      if (this.bloomPass) {
        // 半解析度 Bloom 泛光：畫質肉眼無差但 GPU 填滿率大幅減少 4 倍，輕鬆推上 120FPS！
        this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
    }
  }

  setQualityMode(mode = 'cinema') {
    const next = ['cinema', 'pro120', 'fast'].includes(mode) ? mode : 'cinema';
    if (this.qualityMode === next && this._qualityApplied) return;
    this._qualityApplied = true;
    this.qualityMode = next;
    this.highQuality = this.qualityMode === 'cinema';
    this.resize();
  }

  setHighQuality(enabled) {
    this.setQualityMode(enabled ? 'cinema' : 'pro120');
  }

  /**
   * 凍結完全靜止的建築／球桌網格矩陣，避免 120Hz 高幀率每幀重複計算上百個靜態世界矩陣
   */
  freezeStaticGroup(group, skipObjects = []) {
    const skipSet = new Set(skipObjects.filter(Boolean));
    group.updateMatrixWorld(true);
    group.traverse((obj) => {
      if (obj === group || skipSet.has(obj)) return;
      let p = obj.parent;
      while (p && p !== group) {
        if (skipSet.has(p)) return;
        p = p.parent;
      }
      if (obj.isMesh) {
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      }
    });
  }

  setFocusZoom(active) {
    this.focusZoomActive = Boolean(active);
  }

  setLegalTargetIds(ids) {
    this.legalTargetIds = ids ? new Set(ids) : null;
  }

  /**
   * 建造高級暗黑紳士酒館（雕花實木護牆板、復古酒館圓桌椅與威士忌酒杯、高櫃球桿牆與暖金壁燈光影）
   */
  buildClubRoom() {
    // 🎬 方案 B：倫勃朗電影三點式人像光影（壓低死白正面泛光、拉出五官鼻樑與下顎立體明暗、壁爐暖橘輪廓逆光！）
    const hemi = new THREE.HemisphereLight('#ffe2c2', '#1e1410', 0.48);
    this.scene.add(hemi);

    const hallGlow = new THREE.PointLight('#ffd4a0', 0.84, 18, 1.45);
    hallGlow.position.set(0, 3.15, 0);
    this.scene.add(hallGlow);

    // 主光：高側位暖琥珀鍵光（塑出真實立體臉頰陰影與眉骨高光，告別死白平面假人！）
    const charRimWarm = new THREE.DirectionalLight('#ffdfb4', 0.82);
    charRimWarm.position.set(-2.4, 3.1, 1.35);
    this.scene.add(charRimWarm);

    // 輔光：柔和冷藍側補光（輕柔托起暗部細節、不把陰影打平！）
    const charRimCool = new THREE.DirectionalLight('#8eb4e2', 0.28);
    charRimCool.position.set(3.8, 2.2, 2.2);
    this.scene.add(charRimCool);

    // 兩盞主吊燈聚光（呈現飽滿深邃賽用球呢色澤、銳利球體陰影與高光！）
    const makeLampLight = (x) => {
      const spot = new THREE.SpotLight('#fff0d6', 3.7, 13, Math.PI * 0.40, 0.56, 1.35);
      spot.position.set(x, 2.58, 0);
      spot.target.position.set(x * 0.55, TABLE_SURFACE_Y, 0);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0004;
      this.scene.add(spot);
      this.scene.add(spot.target);
      return spot;
    };
    this.lampLights = [makeLampLight(-0.85), makeLampLight(0.85)];
    this.roomLights = { hemi, hallGlow, charRimWarm, charRimCool, wallLights: [] };

    // 輪廓光：來自後方石砌壁爐方向的暖橘金背光（為主角髮絲、西裝肩線與翻領勾勒電影級金邊！）
    const rimFill = new THREE.DirectionalLight('#ff9e4a', 0.96);
    rimFill.position.set(2.8, 2.35, -3.8);
    this.scene.add(rimFill);

    // 桌身下半部暖木地板反光補光（讓精雕桌腳、編織球袋與黃銅護角在暗調酒館中依然清晰有層次）
    const underBounceA = new THREE.PointLight('#d9a36c', 0.95, 7.2, 1.5);
    underBounceA.position.set(-1.5, 0.55, 1.8);
    const underBounceB = new THREE.PointLight('#d9a36c', 0.95, 7.2, 1.5);
    underBounceB.position.set(1.5, 0.55, -1.8);
    this.scene.add(underBounceA, underBounceB);

    // 拋光深胡桃人字拼實木地板（含凹凸法線與清漆層次）
    const floorTex = this.createWoodFloorTexture();
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(8, 7);
    const floorBump = this.createFloorBumpTexture();
    floorBump.wrapS = THREE.RepeatWrapping;
    floorBump.wrapT = THREE.RepeatWrapping;
    floorBump.repeat.set(8, 7);
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: floorTex,
      bumpMap: floorBump,
      bumpScale: 0.004,
      roughness: 0.36,
      metalness: 0.06,
      clearcoat: 0.38,
      clearcoatRoughness: 0.28
    });
    this.floorMat = floorMat;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 14),
      floorMat
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // 四周奢華桃花心木雕花框格護牆板（Wainscoting）＋深酒棕灰泥上牆
    const wallUpperMat = new THREE.MeshStandardMaterial({ color: '#211715', roughness: 0.90 });
    this.wallUpperMat = wallUpperMat;
    this.wainscotMats = [];
    const wainscotTex = this.createWainscotingTexture();
    wainscotTex.wrapS = THREE.RepeatWrapping;
    wainscotTex.wrapT = THREE.ClampToEdgeWrapping;
    const moldingMat = new THREE.MeshPhysicalMaterial({
      color: '#341e14',
      roughness: 0.34,
      clearcoat: 0.45
    });

    const walls = [
      { pos: [0, 2.6, -5.6], rotY: 0, w: 15.2, repeatX: 11 },
      { pos: [0, 2.6,  5.6], rotY: Math.PI, w: 15.2, repeatX: 11 },
      { pos: [-7.0, 2.6, 0], rotY: Math.PI / 2, w: 11.6, repeatX: 8 },
      { pos: [ 7.0, 2.6, 0], rotY: -Math.PI / 2, w: 11.6, repeatX: 8 }
    ];

    for (const w of walls) {
      const upper = new THREE.Mesh(new THREE.PlaneGeometry(w.w, 5.4), wallUpperMat);
      upper.position.set(...w.pos);
      upper.rotation.y = w.rotY;
      this.roomGroup.add(upper);

      const panelTex = wainscotTex.clone();
      panelTex.needsUpdate = true;
      panelTex.repeat.set(w.repeatX, 1);
      const panelMat = new THREE.MeshPhysicalMaterial({
        map: panelTex,
        roughness: 0.42,
        clearcoat: 0.35
      });
      this.wainscotMats.push(panelMat);

      const panel = new THREE.Mesh(new THREE.BoxGeometry(w.w, 1.58, 0.07), panelMat);
      panel.position.set(w.pos[0], 0.79, w.pos[2]);
      panel.rotation.y = w.rotY;
      panel.receiveShadow = true;
      this.roomGroup.add(panel);

      // 立體護牆板頂部木腰線壓條（Chair Rail）
      const chairRail = new THREE.Mesh(new THREE.BoxGeometry(w.w, 0.075, 0.115), moldingMat);
      chairRail.position.set(w.pos[0], 1.60, w.pos[2]);
      chairRail.rotation.y = w.rotY;
      this.roomGroup.add(chairRail);
    }

    // 復古雙頭黃銅暖光壁燈（兩盞柔和奶白布罩＋暖金漫射光，1:1 還原英倫紳士俱樂部牆面光影！）
    const sconceBrass = new THREE.MeshStandardMaterial({ color: '#cfa24d', metalness: 0.85, roughness: 0.22 });
    const sconceGlow = new THREE.MeshBasicMaterial({ color: '#ffe5b4' });
    const sconceCoords = [
      [-2.85, -5.50], [0.22, -5.50], [2.88, -5.50],
      [-3.3, 5.50], [3.3, 5.50]
    ];
    for (const [sx, sz] of sconceCoords) {
      const zIn = sz < 0 ? 0.11 : -0.11;
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.06), sconceBrass);
      mount.position.set(sx, 2.08, sz);
      this.roomGroup.add(mount);

      for (const ox of [-0.095, 0.095]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 8), sconceBrass);
        arm.rotation.x = Math.PI / 2;
        arm.position.set(sx + ox, 2.10, sz + zIn * 0.55);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.072, 0.15, 14), sconceGlow);
        shade.position.set(sx + ox, 2.22, sz + zIn);
        this.roomGroup.add(arm, shade);
      }

      const wallLight = new THREE.PointLight('#ffbd70', 1.35, 7.2, 1.6);
      wallLight.position.set(sx, 2.26, sz + zIn * 3.4);
      this.roomLights.wallLights.push(wallLight);
      this.roomGroup.add(wallLight);
    }

    // 左側遠牆實木球桿陳列櫃（避開中右石砌壁爐與威士忌酒牆，空間協調大氣！）
    const cabMat = new THREE.MeshPhysicalMaterial({ color: '#2b1810', roughness: 0.38, clearcoat: 0.4 });
    const cabBack = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.65, 0.12), cabMat);
    cabBack.position.set(-4.45, 1.35, -5.48);
    this.roomGroup.add(cabBack);

    for (const px of [-5.12, -3.78]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.75, 0.22), moldingMat);
      pillar.position.set(px, 1.38, -5.44);
      this.roomGroup.add(pillar);
    }
    const cabTop = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.12, 0.26), moldingMat);
    cabTop.position.set(-4.45, 2.74, -5.42);
    this.roomGroup.add(cabTop);

    const spareShaftMat = new THREE.MeshStandardMaterial({ color: '#dfc196', roughness: 0.32 });
    const spareButtMat = new THREE.MeshStandardMaterial({ color: '#1b120e', roughness: 0.42 });
    for (let i = 0; i < 6; i++) {
      const cx = -4.95 + i * 0.20;
      const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.015, 0.68, 10), spareButtMat);
      butt.position.set(cx, 0.60, -5.40);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.011, 0.88, 10), spareShaftMat);
      shaft.position.set(cx, 1.36, -5.40);
      this.roomGroup.add(butt, shaft);
    }

    // 頂級私人紳士俱樂部酒館軟裝（首頁與實戰 100% 同場景，全數避開走動禁區！）
    this.buildPersianRug();
    this.buildBistroSet(-3.9, 3.95);
    this.buildWhiskeyBar();
    this.buildChesterfieldLounge();
    this.buildVipSpectatorSeats();
    this.buildWallDecorations();
    this.buildClubFireplace();
    this.buildCrucibleArenaDecor();
    this.buildSunlitLoftWindows();
    this.buildCofferedCeiling(moldingMat);

    // 球桌正上方三頭復古黃銅鍊條＋墨綠燈罩吊燈架（含燈絲暖光與光束內飄浮金色光塵！）
    const lampGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.20 });
    const shadeMat = new THREE.MeshPhysicalMaterial({
      color: '#11422a',
      roughness: 0.24,
      metalness: 0.22,
      clearcoat: 0.65,
      side: THREE.DoubleSide
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff7e0' });

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 2.02, 16), brassMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 2.34;
    lampGroup.add(bar);

    // 橫桿兩端黃銅雕花圓球收尾
    for (const bx of [-1.02, 1.02]) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.030, 12, 10), brassMat);
      finial.position.set(bx, 2.34, 0);
      lampGroup.add(finial);
    }

    // 雙條精雕黃銅鍊條垂掛至天花板座（降掛至標準球館高度 y = 2.23m，讓三頭經典墨綠黃銅吊燈霸氣冠頂入鏡！）
    for (const sx of [-0.72, 0.72]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.50, 8), brassMat);
      rod.position.set(sx, 3.09, 0);
      lampGroup.add(rod);
      for (let k = 0; k < 14; k++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0038, 6, 12), brassMat);
        link.position.set(sx, 2.40 + k * 0.102, 0);
        link.rotation.y = (k % 2) * (Math.PI / 2);
        lampGroup.add(link);
      }
      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.028, 0.05, 16), brassMat);
      canopy.position.set(sx, 3.82, 0);
      lampGroup.add(canopy);
    }

    // 製作平滑漸層羽化光束貼圖（頂部柔和微光、往下自然消散，徹底告別生硬三角光錐邊界！）
    const beamCanvas = document.createElement('canvas');
    beamCanvas.width = 64;
    beamCanvas.height = 256;
    const bctx = beamCanvas.getContext('2d');
    const bGrad = bctx.createLinearGradient(0, 0, 0, 256);
    bGrad.addColorStop(0, 'rgba(255, 232, 195, 0.34)');
    bGrad.addColorStop(0.28, 'rgba(255, 224, 180, 0.11)');
    bGrad.addColorStop(0.68, 'rgba(255, 215, 165, 0.02)');
    bGrad.addColorStop(1, 'rgba(255, 215, 165, 0.0)');
    bctx.fillStyle = bGrad;
    bctx.fillRect(0, 0, 64, 256);
    const beamTex = new THREE.CanvasTexture(beamCanvas);

    for (const lx of [-0.76, 0, 0.76]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.058, 0.058, 16), brassMat);
      cap.position.set(lx, 2.32, 0);
      lampGroup.add(cap);

      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.175, 32, 1, true), shadeMat);
      shade.position.set(lx, 2.23, 0);
      lampGroup.add(shade);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.010, 10, 32), brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(lx, 2.145, 0);
      lampGroup.add(rim);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 14), bulbMat);
      bulb.position.set(lx, 2.18, 0);
      lampGroup.add(bulb);

      // 極柔和羽化丁達爾暖光霧（無任何生硬幾何三角邊緣！）
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.84, 1.25, 28, 1, true),
        new THREE.MeshBasicMaterial({
          map: beamTex,
          color: '#ffebd0',
          transparent: true,
          opacity: 0.095,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      cone.position.set(lx, 1.54, 0);
      lampGroup.add(cone);
    }

    // 吊燈暖光束中緩緩飄浮的細緻金色空氣微塵（Dust Motes）
    const moteCount = 96;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSeeds = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const mx = (Math.random() - 0.5) * 3.1;
      const my = 1.02 + Math.random() * 1.48;
      const mz = (Math.random() - 0.5) * 1.6;
      motePositions[i * 3] = mx;
      motePositions[i * 3 + 1] = my;
      motePositions[i * 3 + 2] = mz;
      moteSeeds[i * 3] = mx;
      moteSeeds[i * 3 + 1] = my;
      moteSeeds[i * 3 + 2] = Math.random() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: '#ffe4b5',
      size: 0.014,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    motes.userData = { seeds: moteSeeds };
    this.ambientMotes = motes;
    lampGroup.add(motes);

    this.lampMeshGroup = lampGroup;
    this.roomGroup.add(lampGroup);
    this.freezeStaticGroup(this.roomGroup, [
      this.lampMeshGroup,
      this.ceilingGroup,
      this.whiskeyBarGroup,
      this.fireplaceGroup,
      this.crucibleGroup,
      this.loftGroup
    ]);
  }

  /**
   * 🏛 球桌下方古典暗紅金邊波斯織花地毯（與方案 A 俱樂部美學 1:1 呼應，讓實木地板層次更奢華！）
   */
  buildPersianRug() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 384;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#381515';
    ctx.fillRect(0, 0, 512, 384);

    // 外圍暗金與墨藍古典織框
    ctx.strokeStyle = '#9c783c';
    ctx.lineWidth = 10;
    ctx.strokeRect(16, 16, 480, 352);
    ctx.strokeStyle = '#1d1f2b';
    ctx.lineWidth = 14;
    ctx.strokeRect(32, 32, 448, 320);
    ctx.strokeStyle = '#c49b52';
    ctx.lineWidth = 3;
    ctx.strokeRect(46, 46, 420, 292);

    // 經典對稱波斯菱紋與中央徽章
    ctx.fillStyle = 'rgba(196, 155, 82, 0.24)';
    ctx.beginPath();
    ctx.moveTo(256, 78);
    ctx.lineTo(392, 192);
    ctx.lineTo(256, 306);
    ctx.lineTo(120, 192);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(218, 178, 98, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 細緻毛織紋理雜訊
    for (let y = 0; y < 384; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,220,170,0.03)';
      ctx.fillRect(0, y, 512, 1.5);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(5.15, 3.45),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0.0 })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.004, 0);
    rug.receiveShadow = true;
    this.roomGroup.add(rug);
  }

  createStoneFireplaceTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b1817';
    ctx.fillRect(0, 0, 256, 512);
    const tones = ['#3d3632', '#312b28', '#4a413b', '#282321', '#544a42', '#3a332e'];
    const rowH = 26;
    for (let row = 0; row < 20; row++) {
      let x = (row % 2) * -28;
      while (x < 256) {
        const w = 44 + ((row * 17 + x * 7) % 38);
        ctx.fillStyle = tones[(row * 5 + Math.abs(x)) % tones.length];
        ctx.fillRect(x + 2, row * rowH + 2, w - 4, rowH - 4);
        ctx.strokeStyle = 'rgba(255,225,185,0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 3, row * rowH + 3, w - 6, rowH - 6);
        x += w;
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  /**
   * 🔥 方案 A 頂天立地復古石砌煙囪壁爐（含胡桃木壁爐台、古董黃銅座鐘、雙燭台與動態搖曳旺火！）
   */
  buildClubFireplace() {
    const g = new THREE.Group();
    g.position.set(3.55, 0, -5.22);

    const walnutMat = new THREE.MeshPhysicalMaterial({ color: '#29150d', roughness: 0.30, clearcoat: 0.55 });
    const stoneTex = this.createStoneFireplaceTexture();
    const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.92, metalness: 0.04 });
    const marbleMat = new THREE.MeshPhysicalMaterial({ color: '#1b191a', roughness: 0.18, clearcoat: 0.85 });
    const brickMat = new THREE.MeshStandardMaterial({ color: '#3b1e16', roughness: 0.92 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#16171a', metalness: 0.85, roughness: 0.42 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.22 });
    const candleGlow = new THREE.MeshBasicMaterial({ color: '#ffdf88' });

    // 頂天立地復古毛石煙囪主體（從壁爐上方直抵天花板格子木樑！）
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.94, 2.52, 0.52), stoneMat);
    chimney.position.set(0, 2.74, -0.06);
    chimney.receiveShadow = true;
    g.add(chimney);

    // 大理石爐台底座
    const hearth = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.09, 0.68), marbleMat);
    hearth.position.set(0, 0.045, 0.16);
    hearth.receiveShadow = true;
    g.add(hearth);

    // 石砌＋雕花胡桃木壁爐左右立柱與厚實壁爐架（Mantel）
    for (const px of [-0.78, 0.78]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.42, 0.48), stoneMat);
      col.position.set(px, 0.75, 0);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.40, 0.52), walnutMat);
      trim.position.set(px + (px < 0 ? -0.15 : 0.15), 0.74, 0.02);
      g.add(col, trim);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.26, 0.50), walnutMat);
    header.position.set(0, 1.34, 0.01);
    const mantel = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.10, 0.60), walnutMat);
    mantel.position.set(0, 1.50, 0.05);
    const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.024, 0.025), brassMat);
    brassTrim.position.set(0, 1.21, 0.26);
    g.add(header, mantel, brassTrim);

    // 壁爐架上的英式古董拱頂座鐘 ＋ 左右黃銅蠟燭台（1:1 呼應方案 A 參考圖細節！）
    const clockBody = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.10, 16), walnutMat);
    clockBody.rotation.x = Math.PI / 2;
    clockBody.position.set(0, 1.66, 0.16);
    const clockFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.085, 18),
      new THREE.MeshBasicMaterial({ color: '#f4e6c8' })
    );
    clockFace.position.set(0, 1.66, 0.215);
    const clockRim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.008, 8, 20), brassMat);
    clockRim.position.set(0, 1.66, 0.215);
    g.add(clockBody, clockFace, clockRim);

    for (const cx of [-0.68, 0.68]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.045, 0.16, 12), brassMat);
      base.position.set(cx, 1.63, 0.16);
      const wax = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.015, 0.14, 10),
        new THREE.MeshStandardMaterial({ color: '#f3ebd8', roughness: 0.7 })
      );
      wax.position.set(cx, 1.77, 0.16);
      const wick = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.042, 8), candleGlow);
      wick.position.set(cx, 1.86, 0.16);
      g.add(base, wax, wick);
    }

    // 內部紅磚耐火爐膛與鑄鐵柴火架
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.15, 0.08), brickMat);
    backWall.position.set(0, 0.64, -0.18);
    const emberBed = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.06, 0.30),
      new THREE.MeshBasicMaterial({ color: '#ff5a1f' })
    );
    emberBed.position.set(0, 0.12, 0.02);
    g.add(backWall, emberBed);

    // 兩根炙紅原木柴薪＋鑄鐵爐柵
    const logMat = new THREE.MeshStandardMaterial({ color: '#24140d', roughness: 0.95, emissive: '#6e1e08', emissiveIntensity: 0.62 });
    for (const [lx, ry, rz] of [[-0.08, 0.22, 0.06], [0.10, -0.30, -0.05]]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.68, 10), logMat);
      log.rotation.z = Math.PI / 2 + rz;
      log.rotation.y = ry;
      log.position.set(lx, 0.22, 0.04);
      g.add(log);
    }
    for (let i = -3; i <= 3; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.38, 8), ironMat);
      bar.position.set(i * 0.135, 0.25, 0.23);
      g.add(bar);
    }
    const fenderRail = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.025, 0.025), brassMat);
    fenderRail.position.set(0, 0.44, 0.23);
    g.add(fenderRail);

    // 四層動態柔光旺盛爐火舌（在 render() 中搖曳生輝！）
    this.fireplaceFlames = [];
    const flameSpecs = [
      { x: -0.17, h: 0.40, r: 0.13, col: '#ff6a1a', phase: 0.0 },
      { x:  0.02, h: 0.52, r: 0.15, col: '#ff9d2e', phase: 1.7 },
      { x:  0.18, h: 0.36, r: 0.12, col: '#ff5214', phase: 3.1 },
      { x:  0.00, h: 0.30, r: 0.08, col: '#ffe582', phase: 0.9 }
    ];
    for (const f of flameSpecs) {
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(f.r, f.h, 10),
        new THREE.MeshBasicMaterial({
          color: f.col,
          transparent: true,
          opacity: 0.90,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      mesh.position.set(f.x, 0.23 + f.h * 0.5, 0.04);
      mesh.userData = { baseY: 0.23 + f.h * 0.5, baseX: f.x, phase: f.phase };
      this.fireplaceFlames.push(mesh);
      g.add(mesh);
    }

    // 壁爐暖橘點光源（隨火焰微閃，映照在主角西裝背緣、VIP 沙發與波斯地毯上！）
    this.fireplaceLight = new THREE.PointLight('#ff7e2e', 2.8, 9.2, 1.45);
    this.fireplaceLight.position.set(0, 0.72, 0.62);
    g.add(this.fireplaceLight);

    this.fireplaceGroup = g;
    this.roomGroup.add(g);
  }

  /**
   * 🏆 英國克魯斯堡世錦賽劇院專屬裝飾（發光賽事主背板、深海藍絨幕簾與劇院聚光燈陣，切至 crucible 主題時登場！）
   */
  buildCrucibleArenaDecor() {
    const g = new THREE.Group();
    g.visible = false;

    // 賽事高質感背光橫幅看板（掛於遠牆正中上方 y = 3.18）
    const bc = document.createElement('canvas');
    bc.width = 1024;
    bc.height = 180;
    const bctx = bc.getContext('2d');
    const bg = bctx.createLinearGradient(0, 0, 1024, 180);
    bg.addColorStop(0, '#091124');
    bg.addColorStop(0.5, '#132245');
    bg.addColorStop(1, '#091124');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, 1024, 180);
    bctx.strokeStyle = '#e5b95c';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 1008, 164);
    bctx.fillStyle = '#facc15';
    bctx.font = '800 44px Georgia, "Microsoft JhengHei", serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText('WORLD CHAMPIONSHIP · CRUCIBLE ARENA', 512, 74);
    bctx.fillStyle = '#93c5fd';
    bctx.font = '600 22px "Segoe UI", sans-serif';
    bctx.fillText('MASTER SERIES  ·  LIVE TELEVISION TABLE', 512, 130);
    const bTex = new THREE.CanvasTexture(bc);
    bTex.colorSpace = THREE.SRGBColorSpace;

    // 世錦賽劇院全寬皇家藍金電視轉播主背板（於 Crucible 主題取代酒吧牆，打造震撼世界錦標賽現場！）
    const stageWall = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.75, 0.16),
      new THREE.MeshPhysicalMaterial({ color: '#0c1833', roughness: 0.55, metalness: 0.25, clearcoat: 0.2 })
    );
    stageWall.position.set(2.35, 1.42, -5.36);
    g.add(stageWall);

    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(5.1, 0.92),
      new THREE.MeshBasicMaterial({ map: bTex })
    );
    banner.position.set(2.35, 2.18, -5.24);
    g.add(banner);

    // 左牆同步掛載世錦賽劇院發光副看板（首頁展示舞台與側拍都能一眼看到克魯斯堡藍金賽事氛圍！）
    const sideBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 0.78),
      new THREE.MeshBasicMaterial({ map: bTex })
    );
    sideBanner.position.set(-6.86, 2.32, -2.10);
    sideBanner.rotation.y = Math.PI / 2;
    g.add(sideBanner);

    // 劇院藍寶石天頂聚光補光
    const crucibleBlueGlow = new THREE.PointLight('#3b82f6', 2.8, 13.0, 1.35);
    crucibleBlueGlow.position.set(-2.2, 2.85, -3.4);
    g.add(crucibleBlueGlow);

    // 賽場四週高對比發光香檳金舞台地框（勾勒世錦賽電視轉播區！）
    const borderMat = new THREE.MeshBasicMaterial({ color: '#d4a64a', transparent: true, opacity: 0.42 });
    const stageW = 6.2;
    const stageD = 4.6;
    for (const sz of [-stageD / 2, stageD / 2]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(stageW, 0.04), borderMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.004, sz);
      g.add(strip);
    }
    for (const sx of [-stageW / 2, stageW / 2]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.04, stageD), borderMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(sx, 0.004, 0);
      g.add(strip);
    }

    // 兩側劇院深藍天鵝絨低調轉播光帶
    const ledMat = new THREE.MeshBasicMaterial({ color: '#3b82f6', transparent: true, opacity: 0.55 });
    for (const lx of [-6.86, 6.86]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 9.6), ledMat);
      strip.position.set(lx, 3.55, 0);
      g.add(strip);
    }

    this.crucibleGroup = g;
    this.roomGroup.add(g);
  }

  /**
   * ☀️ 紐約午後陽光閣樓專屬大面拱形工業風落地窗與金色斜射陽光束（切至 loft 主題時登場！）
   */
  buildSunlitLoftWindows() {
    const g = new THREE.Group();
    g.visible = false;

    const frameMat = new THREE.MeshStandardMaterial({ color: '#222428', metalness: 0.65, roughness: 0.42 });
    const glassMat = new THREE.MeshBasicMaterial({ color: '#fff3d6' });
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#ffe8b3',
      transparent: true,
      opacity: 0.085,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    const addLoftWindow = (x, z, rotY, addBeam) => {
      const wg = new THREE.Group();
      wg.position.set(x, 2.35, z);
      wg.rotation.y = rotY;

      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.10, 2.40), glassMat);
      wg.add(pane);

      // 黑色工業風鐵藝窗格（3×3 格線）
      for (const vx of [-1.05, -0.35, 0.35, 1.05]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.46, 0.06), frameMat);
        mullion.position.set(vx, 0, 0.03);
        wg.add(mullion);
      }
      for (const hy of [-1.20, -0.40, 0.40, 1.20]) {
        const transom = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.06, 0.06), frameMat);
        transom.position.set(0, hy, 0.03);
        wg.add(transom);
      }
      if (addBeam) {
        const shaft = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 5.2), beamMat);
        shaft.position.set(0, -1.0, 2.1);
        shaft.rotation.x = -0.62;
        wg.add(shaft);
      }
      g.add(wg);
    };

    // 左右牆各兩扇大型陽光工業風落地窗
    addLoftWindow(-6.88, -3.15, Math.PI / 2, true);
    addLoftWindow(-6.88,  3.15, Math.PI / 2, true);
    addLoftWindow( 6.88, -3.20, -Math.PI / 2, false);
    addLoftWindow( 6.88,  3.20, -Math.PI / 2, false);

    // 紐約午後暖金斜射陽光主光源
    const sun = new THREE.DirectionalLight('#ffe4ad', 1.45);
    sun.position.set(-6.5, 4.2, -1.8);
    g.add(sun);

    this.loftGroup = g;
    this.roomGroup.add(g);
  }

  /**
   * 🏛 即時無縫切換三套 3A 球館主題氛圍（whiskey / crucible / loft）
   */
  setVenueTheme(themeId = 'whiskey') {
    const key = VENUE_THEMES[themeId] ? themeId : 'whiskey';
    if (this.venueTheme === key && this._venueApplied) return;
    this._venueApplied = true;
    this.venueTheme = key;
    const cfg = VENUE_THEMES[key];

    this.scene.background.set(cfg.bg);
    if (this.scene.fog) {
      this.scene.fog.color.set(cfg.fog);
      this.scene.fog.density = cfg.fogDensity;
    }
    this.renderer.toneMappingExposure = cfg.exposure;

    if (this.roomLights) {
      this.roomLights.hemi.color.set(cfg.hemiSky);
      this.roomLights.hemi.groundColor.set(cfg.hemiGround);
      this.roomLights.hemi.intensity = cfg.hemiInt;
      this.roomLights.hallGlow.color.set(cfg.hallColor);
      this.roomLights.hallGlow.intensity = cfg.hallInt;
      this.roomLights.charRimWarm.color.set(cfg.rimWarmColor);
      this.roomLights.charRimWarm.intensity = cfg.rimWarmInt;
      this.roomLights.charRimCool.color.set(cfg.rimCoolColor);
      this.roomLights.charRimCool.intensity = cfg.rimCoolInt;
      for (const wl of this.roomLights.wallLights) {
        wl.intensity = cfg.wallLightInt;
      }
    }
    if (this.lampLights) {
      for (const sp of this.lampLights) {
        sp.color.set(cfg.lampColor);
        sp.intensity = cfg.lampInt;
      }
    }
    if (this.wallUpperMat) this.wallUpperMat.color.set(cfg.wallUpper);
    if (this.floorMat) this.floorMat.color.set(cfg.floorTint);
    if (this.wainscotMats) {
      for (const wm of this.wainscotMats) wm.color.set(cfg.wainscotTint);
    }
    if (this.ceilingPlaneMat) this.ceilingPlaneMat.color.set(cfg.ceilColor);
    if (this.ambientMotes?.material) {
      this.ambientMotes.material.color.set(cfg.moteColor);
      this.ambientMotes.material.opacity = cfg.moteOpacity;
    }

    if (this.whiskeyBarGroup) this.whiskeyBarGroup.visible = (key !== 'crucible');
    if (this.fireplaceGroup) this.fireplaceGroup.visible = (key === 'whiskey');
    if (this.crucibleGroup) this.crucibleGroup.visible = (key === 'crucible');
    if (this.loftGroup) this.loftGroup.visible = (key === 'loft');
  }

  /**
   * 建造深木雕花格子天花板（高空俯視時自動隱藏，不遮擋視野）
   */
  buildCofferedCeiling(moldingMat) {
    const cg = new THREE.Group();
    const ceilPlaneMat = new THREE.MeshStandardMaterial({ color: '#140e0c', roughness: 0.92 });
    this.ceilingPlaneMat = ceilPlaneMat;
    const ceilPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(15.6, 12.2),
      ceilPlaneMat
    );
    ceilPlane.rotation.x = Math.PI / 2;
    ceilPlane.position.y = 3.92;
    cg.add(ceilPlane);

    for (const bx of [-4.5, -1.5, 1.5, 4.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 11.6), moldingMat);
      beam.position.set(bx, 3.84, 0);
      cg.add(beam);
    }
    for (const bz of [-3.6, 0, 3.6]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.16, 0.18), moldingMat);
      beam.position.set(0, 3.84, bz);
      cg.add(beam);
    }
    this.ceilingGroup = cg;
    this.roomGroup.add(cg);
  }

  /**
   * 建造經典背光威士忌酒吧吧台、發光酒瓶陳列架與真皮高腳椅（緊貼遠側 -Z 牆，100% 在走動區外）
   */
  buildWhiskeyBar() {
    const g = new THREE.Group();
    // 沿右側 +X 牆面佈置（x = 6.56, z = -2.75，面向 -X），1:1 還原方案 A 右側 VIP 雅座後方發光琥珀威士忌酒牆！
    g.position.set(6.56, 0, -2.75);
    g.rotation.y = -Math.PI / 2;

    const barWoodMat = new THREE.MeshPhysicalMaterial({ color: '#29160e', roughness: 0.32, clearcoat: 0.55 });
    const counterTopMat = new THREE.MeshPhysicalMaterial({ color: '#3b2216', roughness: 0.18, clearcoat: 0.85 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.22 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: '#2b1410', roughness: 0.52 });

    // 後牆溫潤桃花心木背光酒櫃主體＋柔光琥珀背牆（搭配真實酒標與金箔瓶蓋玻璃酒瓶！）
    const backGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.45, 1.50),
      new THREE.MeshStandardMaterial({ color: '#3b2010', roughness: 0.45, emissive: '#3a1f0b', emissiveIntensity: 0.35 })
    );
    backGlow.position.set(0, 1.72, -0.34);
    g.add(backGlow);

    const barLight = new THREE.PointLight('#ffaa4c', 1.45, 5.4, 1.7);
    barLight.position.set(0, 1.85, 0.15);
    g.add(barLight);

    const cabinetFrame = new THREE.Mesh(new THREE.BoxGeometry(3.72, 2.65, 0.28), barWoodMat);
    cabinetFrame.position.set(0, 1.32, -0.46);
    g.add(cabinetFrame);
    // 酒櫃左右精雕立柱與頂冠線板
    for (const px of [-1.80, 1.80]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.65, 0.34), counterTopMat);
      col.position.set(px, 1.32, -0.34);
      g.add(col);
    }
    const crownBar = new THREE.Mesh(new THREE.BoxGeometry(3.88, 0.14, 0.38), counterTopMat);
    crownBar.position.set(0, 2.64, -0.32);
    g.add(crownBar);

    // 三層陳列酒架＋高擬真玻璃威士忌酒瓶（含米白紙酒標與暗金瓶頸箔紙！）
    const bottleColors = ['#8c4510', '#5e2b09', '#4a1212', '#133d20', '#7a3c0e', '#3c1f0a'];
    const labelMat = new THREE.MeshStandardMaterial({ color: '#e9dec8', roughness: 0.72 });
    for (let shelf = 0; shelf < 3; shelf++) {
      const sy = 1.18 + shelf * 0.42;
      const board = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.036, 0.28), counterTopMat);
      board.position.set(0, sy, -0.24);
      g.add(board);

      const led = new THREE.Mesh(
        new THREE.BoxGeometry(3.32, 0.008, 0.012),
        new THREE.MeshBasicMaterial({ color: '#ffd899' })
      );
      led.position.set(0, sy + 0.018, -0.33);
      g.add(led);

      for (let b = 0; b < 9; b++) {
        const bx = -1.40 + b * 0.35 + (shelf % 2) * 0.05;
        const bCol = bottleColors[(shelf * 5 + b) % bottleColors.length];
        const bMat = new THREE.MeshPhysicalMaterial({
          color: bCol,
          roughness: 0.10,
          metalness: 0.08,
          clearcoat: 1.0,
          emissive: bCol,
          emissiveIntensity: 0.08
        });
        const h = 0.19 + ((b + shelf) % 3) * 0.032;
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, h, 12), bMat);
        body.position.set(bx, sy + 0.018 + h / 2, -0.24);
        const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0365, 0.0365, h * 0.44, 12, 1, true, -0.9, 1.8), labelMat);
        label.position.set(bx, sy + 0.018 + h * 0.46, -0.24);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.068, 10), bMat);
        neck.position.set(bx, sy + 0.018 + h + 0.030, -0.24);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 10), brassMat);
        cap.position.set(bx, sy + 0.018 + h + 0.068, -0.24);
        g.add(body, label, neck, cap);
      }
    }

    // 前置實木吧台櫃檯＋黃銅腳踏桿＋3 張復古真皮吧台高腳椅（緊湊貼牆預留充裕 VIP 雅座走道）
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.02, 0.42), barWoodMat);
    counter.position.set(0, 0.51, 0.14);
    counter.castShadow = true;
    counter.receiveShadow = true;
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.055, 0.50), counterTopMat);
    counterTop.position.set(0, 1.045, 0.14);
    const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 3.5, 12), brassMat);
    footRail.rotation.z = Math.PI / 2;
    footRail.position.set(0, 0.18, 0.40);
    g.add(counter, counterTop, footRail);

    // 吧台水晶醒酒器與威士忌杯
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: '#f5b041', roughness: 0.06, clearcoat: 1.0, transparent: true, opacity: 0.85
    });
    const decanter = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.11), crystalMat);
    decanter.position.set(-0.6, 1.15, 0.16);
    g.add(decanter);

    for (const sx of [-1.15, 0, 1.15]) {
      const stool = new THREE.Group();
      stool.position.set(sx, 0, 0.56);
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.17, 0.075, 18), leatherMat);
      seat.position.y = 0.74;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.70, 10), brassMat);
      stem.position.y = 0.35;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.028, 18), brassMat);
      base.position.y = 0.014;
      stool.add(seat, stem, base);
      g.add(stool);
    }

    this.whiskeyBarGroup = g;
    this.roomGroup.add(g);
  }

  /**
   * 建造切斯特菲爾德英式鈕扣真皮沙發與黃銅落地閱讀燈（位於 -X 牆邊 x=-6.2，100% 避開走動區）
   */
  buildChesterfieldLounge() {
    const g = new THREE.Group();
    g.position.set(-6.18, 0, 0);

    const sofaLeather = new THREE.MeshPhysicalMaterial({
      color: '#3a1a14',
      roughness: 0.44,
      metalness: 0.06,
      clearcoat: 0.32
    });
    const darkWood = new THREE.MeshStandardMaterial({ color: '#24140d', roughness: 0.4 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.22 });

    // 沙發底座＋靠背＋雙側圓滾捲扶手
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 2.38), sofaLeather);
    base.position.set(0, 0.26, 0);
    base.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.68, 2.38), sofaLeather);
    back.position.set(-0.30, 0.64, 0);
    back.castShadow = true;
    g.add(base, back);

    // 經典拉扣鈕扣立體點綴
    for (let row = 0; row < 2; row++) {
      for (let col = -3; col <= 3; col++) {
        const btn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), darkWood);
        btn.position.set(-0.165, 0.56 + row * 0.20, col * 0.28);
        g.add(btn);
      }
    }

    for (const sz of [-1.14, 1.14]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.86, 16), sofaLeather);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(0.02, 0.62, sz);
      g.add(arm);
    }

    // 黃銅落地立燈（立於沙發旁散發柔和暖光）
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 1.72, 10), brassMat);
    pole.position.set(0.08, 0.86, -1.62);
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.032, 18), brassMat);
    lBase.position.set(0.08, 0.016, -1.62);
    const lShade = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.24, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: '#ffd99e', side: THREE.DoubleSide })
    );
    lShade.position.set(0.08, 1.74, -1.62);
    const floorGlow = new THREE.PointLight('#ffbe73', 1.35, 5.5, 1.6);
    floorGlow.position.set(0.28, 1.68, -1.62);
    g.add(pole, lBase, lShade, floorGlow);

    this.roomGroup.add(g);
  }

  /**
   * 建造 4 張頂級切斯特菲爾德真皮 VIP 觀賽單人沙發椅（1:1 還原方案 A 右後方酒館 VIP 雙人雅座＋中央壁爐旁沙發！）
   */
  buildVipSpectatorSeats() {
    const seats = [
      { x:  4.82, z: -2.25, yaw:  1.05, sideTable: false }, // Olivia（右後方 VIP 雅座，與 Marcus 圍坐酒桌並看球！）
      { x:  5.32, z: -1.18, yaw: -2.45, sideTable: false }, // Marcus（抽雪茄紳士 VIP，緊鄰共享酒桌與背光威士忌酒牆！）
      { x:  1.55, z: -3.55, yaw:  1.68, sideTable: true },  // Daniel（坐於後中石砌壁爐左側切斯特菲爾德真皮沙發！）
      { x: -3.35, z: -2.35, yaw:  0.72, sideTable: true }   // Kenji（左側包廂觀戰席！）
    ];

    const leatherMat = new THREE.MeshPhysicalMaterial({
      color: '#3c1b15',
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 0.35
    });
    const cushionMat = new THREE.MeshPhysicalMaterial({
      color: '#48221a',
      roughness: 0.46,
      metalness: 0.04,
      clearcoat: 0.28
    });
    const walnutMat = new THREE.MeshPhysicalMaterial({
      color: '#2a160e',
      roughness: 0.30,
      clearcoat: 0.55
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.22 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#f2b84b', roughness: 0.08, clearcoat: 1.0, transparent: true, opacity: 0.82
    });

    // 右側 VIP 雙人雅座共享胡桃木小圓酒桌（擺放兩杯琥珀威士忌與黃銅雪茄灰缸！）
    const loungeTbl = new THREE.Group();
    loungeTbl.position.set(4.78, 0, -1.48);
    const ltTop = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.036, 24), walnutMat);
    ltTop.position.y = 0.55;
    const ltRim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.008, 8, 28), brassMat);
    ltRim.rotation.x = Math.PI / 2;
    ltRim.position.y = 0.55;
    const ltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.53, 12), brassMat);
    ltStem.position.y = 0.27;
    const ltBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.028, 20), walnutMat);
    ltBase.position.y = 0.014;
    for (const [gx, gz] of [[-0.09, -0.07], [0.10, 0.08]]) {
      const drink = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.090, 14), glassMat);
      drink.position.set(gx, 0.615, gz);
      loungeTbl.add(drink);
    }
    const ashtray = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.022, 16), brassMat);
    ashtray.position.set(0.03, 0.58, -0.09);
    loungeTbl.add(ltTop, ltRim, ltStem, ltBase, ashtray);
    this.roomGroup.add(loungeTbl);

    for (const sp of seats) {
      const yaw = sp.yaw ?? Math.atan2(-sp.z, -sp.x);
      const chair = new THREE.Group();
      chair.position.set(sp.x, 0, sp.z);
      chair.rotation.y = -yaw;

      // 4 支錐形胡桃木椅腳＋黃銅腳套
      for (const lx of [-0.24, 0.24]) {
        for (const lz of [-0.27, 0.27]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.017, 0.26, 10), walnutMat);
          leg.position.set(lx, 0.13, lz);
          const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.017, 0.05, 10), brassMat);
          tip.position.set(lx, 0.025, lz);
          chair.add(leg, tip);
        }
      }

      // 實木底座框架與加厚真皮坐墊（座面頂高 Y = 0.45m，精準吻合坐姿大腿底面！）
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.09, 0.66), walnutMat);
      frame.position.set(0.02, 0.28, 0);
      frame.receiveShadow = true;
      const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.13, 0.58), cushionMat);
      seatCushion.position.set(0.04, 0.385, 0);
      seatCushion.receiveShadow = true;
      // 坐墊前緣圓潤包邊
      const frontRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.58, 14), cushionMat);
      frontRoll.rotation.x = Math.PI / 2;
      frontRoll.position.set(0.31, 0.386, 0);
      chair.add(frame, seatCushion, frontRoll);

      // 微後傾切斯特菲爾德拉扣真皮靠背（位於 X = -0.22m 後方）
      const backGroup = new THREE.Group();
      backGroup.position.set(-0.24, 0.42, 0);
      backGroup.rotation.z = 0.14; // 微向後仰 ~8°，坐姿極度舒適自然！
      const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.64), leatherMat);
      backrest.position.set(-0.04, 0.31, 0);
      backrest.castShadow = true;
      const topCrest = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.64, 14), leatherMat);
      topCrest.rotation.x = Math.PI / 2;
      topCrest.position.set(-0.04, 0.62, 0);
      backGroup.add(backrest, topCrest);

      // 經典黃銅拉扣點綴
      for (const rowY of [0.22, 0.42]) {
        for (const colZ of [-0.18, 0, 0.18]) {
          const stud = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), brassMat);
          stud.position.set(0.042, rowY, colZ);
          backGroup.add(stud);
        }
      }
      chair.add(backGroup);

      // 雙側真皮捲曲扶手（頂高 Y = 0.65m）＋低調復古青銅扶手飾扣（避免高光泛白！）
      const bronzeCapMat = new THREE.MeshStandardMaterial({ color: '#5c4120', metalness: 0.55, roughness: 0.52 });
      for (const sz of [-0.33, 0.33]) {
        const armSide = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.30, 0.10), leatherMat);
        armSide.position.set(0.02, 0.46, sz);
        const armRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.58, 14), leatherMat);
        armRoll.rotation.z = Math.PI / 2;
        armRoll.position.set(0.03, 0.61, sz);
        const armCap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.010, 14), bronzeCapMat);
        armCap.rotation.z = Math.PI / 2;
        armCap.position.set(0.32, 0.61, sz);
        chair.add(armSide, armRoll, armCap);
      }

      // 貴賓胡桃木黃銅圓形邊桌與威士忌酒杯（擺在座椅右側增添俱樂部包廂氛圍！）
      if (sp.sideTable) {
        const tbl = new THREE.Group();
        tbl.position.set(0.10, 0, 0.64);
        const tTop = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.032, 20), walnutMat);
        tTop.position.y = 0.56;
        const tRim = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.008, 8, 24), brassMat);
        tRim.rotation.x = Math.PI / 2;
        tRim.position.y = 0.56;
        const tStem = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.028, 0.54, 10), brassMat);
        tStem.position.y = 0.28;
        const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.024, 18), walnutMat);
        tBase.position.y = 0.012;
        const drink = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.085, 12), glassMat);
        drink.position.set(0.02, 0.615, -0.02);
        tbl.add(tTop, tRim, tStem, tBase, drink);
        chair.add(tbl);
      }

      this.roomGroup.add(chair);
    }
  }

  /**
   * 建造牆面裝飾：英式復古木質滑軌記分板、掛牆實木三角框與三幅金色畫框撞球古典油畫
   */
  buildWallDecorations() {
    const woodMat = new THREE.MeshPhysicalMaterial({ color: '#2e1910', roughness: 0.34, clearcoat: 0.45 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', metalness: 0.88, roughness: 0.22 });

    // 1. +X 牆面復古木質黃銅滑軌司諾克／撞球記分板（x = 6.88，避開右後背光威士忌酒牆！）
    const sb = new THREE.Group();
    sb.position.set(6.88, 1.98, 1.85);
    sb.rotation.y = -Math.PI / 2;
    const sbBack = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.58, 0.06), woodMat);
    sb.add(sbBack);
    for (const ry of [-0.12, 0.10]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.24, 8), brassMat);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, ry, 0.048);
      sb.add(rod);
      for (let m = 0; m < 4; m++) {
        const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10), brassMat);
        marker.rotation.z = Math.PI / 2;
        marker.position.set(-0.46 + m * 0.26, ry, 0.048);
        sb.add(marker);
      }
    }
    this.roomGroup.add(sb);

    // 2. +X 牆面懸掛式手工實木開球三角框
    const triGroup = new THREE.Group();
    triGroup.position.set(6.88, 1.88, 3.25);
    triGroup.rotation.y = -Math.PI / 2;
    const triPts = [
      new THREE.Vector3(0, 0.22, 0),
      new THREE.Vector3(-0.20, -0.14, 0),
      new THREE.Vector3(0.20, -0.14, 0)
    ];
    for (let i = 0; i < 3; i++) {
      const a = triPts[i];
      const b = triPts[(i + 1) % 3];
      const bar = new THREE.Mesh(new THREE.BoxGeometry(a.distanceTo(b), 0.026, 0.042), woodMat);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
      triGroup.add(bar);
    }
    this.roomGroup.add(triGroup);

    // 3. 復古鍍金畫框撞球古典畫作（擺在遠端牆面增添俱樂部藝廊感）
    const makeArtwork = (title, accentHex) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 192;
      const ctx = c.getContext('2d');
      const bg = ctx.createLinearGradient(0, 0, 256, 192);
      bg.addColorStop(0, '#1e1612');
      bg.addColorStop(1, '#0d0908');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 256, 192);
      ctx.strokeStyle = 'rgba(212,166,74,0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(14, 14, 228, 164);
      // 古典金線撞球徽章
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.arc(128, 86, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5eedc';
      ctx.beginPath();
      ctx.arc(128, 86, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141110';
      ctx.font = '800 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, 128, 87);
      ctx.fillStyle = '#d4a64a';
      ctx.font = '700 16px Georgia, serif';
      ctx.fillText('ROYAL BILLIARDS · 1928', 128, 150);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const paintings = [
      { pos: [-1.10, 2.32, -5.50], rotY: 0, label: '9', col: '#eab308' },
      { pos: [0, 2.38, 5.50], rotY: Math.PI, label: '8', col: '#1c1d22' },
      { pos: [-6.90, 2.38, 0], rotY: Math.PI / 2, label: '147', col: '#991b1b' }
    ];
    for (const p of paintings) {
      const pg = new THREE.Group();
      pg.position.set(...p.pos);
      pg.rotation.y = p.rotY;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.88, 0.045), brassMat);
      const canvasMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.06, 0.76),
        new THREE.MeshStandardMaterial({ map: makeArtwork(p.label, p.col), roughness: 0.55 })
      );
      canvasMesh.position.z = 0.025;
      pg.add(frame, canvasMesh);
      this.roomGroup.add(pg);
    }
  }

  /**
   * 建造酒館圓桌、雙曲木金屬椅與威士忌酒杯擺飾
   */
  buildBistroSet(x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const metalMat = new THREE.MeshStandardMaterial({ color: '#272422', metalness: 0.72, roughness: 0.36 });
    const topMat = new THREE.MeshPhysicalMaterial({ color: '#5c3d28', roughness: 0.32, clearcoat: 0.5 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#d99038',
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1.0
    });

    // 圓桌桌面＋鑄鐵底座
    const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.036, 28), topMat);
    tableTop.position.y = 0.76;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.74, 12), metalMat);
    pole.position.y = 0.37;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.03, 20), metalMat);
    base.position.y = 0.015;
    g.add(tableTop, pole, base);

    // 桌上兩杯威士忌與煙灰碟
    for (const [gx, gz] of [[-0.18, 0.12], [0.20, -0.10]]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.095, 14), glassMat);
      cup.position.set(gx, 0.825, gz);
      g.add(cup);
    }

    // 兩張復古酒館弧背椅
    for (const angle of [0.6, Math.PI + 0.4]) {
      const chair = new THREE.Group();
      chair.position.set(Math.cos(angle) * 0.74, 0, Math.sin(angle) * 0.74);
      chair.rotation.y = -angle + Math.PI;

      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 18), topMat);
      seat.position.y = 0.46;
      chair.add(seat);

      for (const [lx, lz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.010, 0.46, 8), metalMat);
        leg.position.set(lx, 0.23, lz);
        chair.add(leg);
      }

      const backLoop = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.013, 8, 20, Math.PI), metalMat);
      backLoop.position.set(-0.18, 0.66, 0);
      backLoop.rotation.y = Math.PI / 2;
      chair.add(backLoop);

      g.add(chair);
    }

    this.roomGroup.add(g);
  }

  /**
   * 製作程序化高級桃花心木框格護牆板貼圖（Wainscoting）
   */
  createWainscotingTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#2d1a11';
    ctx.fillRect(0, 0, 256, 512);

    // 木紋基底
    for (let x = 0; x < 256; x += 3) {
      ctx.fillStyle = x % 6 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,190,130,0.04)';
      ctx.fillRect(x, 0, 2, 512);
    }

    // 上下兩層立體凹槽雕花框格（高光＋陰影勾勒立體凹凸感）
    const drawFrame = (x, y, w, h) => {
      ctx.fillStyle = '#23130c';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(255, 200, 145, 0.18)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
      ctx.fillStyle = '#331d13';
      ctx.fillRect(x + 18, y + 18, w - 36, h - 36);
    };

    drawFrame(18, 28, 220, 310);
    drawFrame(18, 360, 220, 118);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setFeltTheme(themeId) {
    if (!FELT_THEMES[themeId] || this.feltTheme === themeId) return;
    this.feltTheme = themeId;
    if (this.modeId) {
      const curMode = this.modeId;
      this.modeId = null; // 強制以新球呢配色重建球桌
      this.buildTable(curMode);
    }
  }

  getActiveFeltPalette(modeId) {
    const t = GAME_MODES[modeId].table;
    const override = FELT_THEMES[this.feltTheme];
    if (override && override.felt) {
      return { feltColor: override.felt, feltAccent: override.accent, cushionColor: override.cushion };
    }
    return { feltColor: t.feltColor, feltAccent: t.feltAccent, cushionColor: t.cushionColor };
  }

  /**
   * 依現實職業賽事球桌結構動態建造寫實級 3D 球桌：
   * - 美式九號球：Brunswick Gold Crown / Diamond 旗艦雙柱大底座、141° 斜切袋角、拉絲銀鎳齊平鑄件護角、珍珠貝菱形瞄點
   * - 中式黑八：喬氏 Joy / 星牌賽台 6 根重型八角厚木腳、圓弧球呢袋角、拉絲黃銅護角、真皮護口＋編織球網、鑲金圓點瞄點
   * - 司諾克：Riley Aristocrat / 星牌 WST 6/8 根直溝雕花車床大腳、純黃銅護口板、手工真皮護擋＋白線編織網兜＋黃銅滑球軌
   */
  buildTable(modeId) {
    if (this.modeId === modeId) return;
    this.modeId = modeId;

    // 徹底釋放舊球桌物件與球袋靜置進球
    while (this.tableGroup.children.length > 0) {
      const child = this.tableGroup.children.pop();
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
    this.clearPocketNetBalls();

    const geom = getTableGeometry(modeId);
    const t = geom.table;
    const feltPal = this.getActiveFeltPalette(modeId);
    const halfL = geom.halfL;
    const halfW = geom.halfW;

    const isSnooker = modeId.startsWith('snooker');
    const isChinese = modeId === 'eightball';
    const isAmerican = modeId === 'nineball';

    // 真實 9 呎／12 呎賽台比例（Brunswick Gold Crown 實木頂框 6 吋寬）：庫邊布厚 4.2cm + 實木頂框 11.4cm = 外框總寬 15.6cm
    const cushionThick = 0.042;
    const woodRailW = 0.114;
    const borderW = cushionThick + woodRailW; // 0.156m
    const cushionHeight = 0.039;
    const railHeight = 0.048;                 // 頂框高度 4.8cm（精準匹配防穿桿架桿高度）
    const apronHeight = 0.185;
    const cornerCut = t.cornerGap + 0.056;    // 底袋護角在木框上的延伸接合距離
    const sideCut = t.sideGap + 0.056;        // 中袋護口在木框上的延伸接合距離

    // =========================================================================
    // 共用博物館級 PBR 擬真材質（全面快取 2K 實木、球呢法線、金屬粗糙度與真皮貼圖，切換球類／桌布 < 3ms 零卡頓！）
    // =========================================================================
    const cachedTex = (k, factory) => {
      if (this.tableTexCache.has(k)) return this.tableTexCache.get(k);
      const tx = factory();
      this.tableTexCache.set(k, tx);
      return tx;
    };
    const woodTex = cachedTex(`railWood::${t.railWood}`, () => {
      const tx = this.createRailWoodTexture(t.railWood);
      tx.wrapS = THREE.RepeatWrapping;
      tx.wrapT = THREE.RepeatWrapping;
      return tx;
    });
    const woodBumpTex = cachedTex('woodBump', () => this.createWoodBumpTexture());
    const feltNormalTex = cachedTex('feltNormal', () => this.createFeltNormalTexture());
    const metalRoughTex = cachedTex('metalRough', () => this.createBrushedMetalRoughnessTexture());
    const leatherBumpTex = cachedTex('leatherBump', () => this.createLeatherBumpTexture());
    const stitchedLeatherTex = cachedTex(`stitchedLeather::${isAmerican ? 'us' : 'uk'}`, () => this.createStitchedLeatherTexture(isAmerican));

    const woodMat = new THREE.MeshPhysicalMaterial({
      map: woodTex,
      bumpMap: woodBumpTex,
      bumpScale: 0.0028,
      roughness: 0.19,
      metalness: 0.04,
      clearcoat: 0.90,
      clearcoatRoughness: 0.11,
      envMapIntensity: 1.25
    });

    const woodDarkMat = new THREE.MeshPhysicalMaterial({
      map: woodTex,
      bumpMap: woodBumpTex,
      bumpScale: 0.0024,
      color: '#6e564b',
      roughness: 0.30,
      metalness: 0.05,
      clearcoat: 0.52
    });

    const steelMat = new THREE.MeshStandardMaterial({
      color: '#1f2329',
      metalness: 0.82,
      roughness: 0.42
    });

    const castingMetalMat = new THREE.MeshStandardMaterial({
      color: isAmerican ? '#b4bcc6' : '#d6a94e', // 美式霧面拉絲銀鎳 vs 中式／司諾克拋光實心黃銅
      roughnessMap: metalRoughTex,
      metalness: 0.90,
      roughness: isAmerican ? 0.30 : 0.21,
      envMapIntensity: 1.22
    });

    const trimAccentMat = new THREE.MeshStandardMaterial({
      color: isAmerican ? '#8b95a3' : '#c4963f',
      metalness: 0.86,
      roughness: 0.26
    });

    const sheenTint = new THREE.Color(feltPal.feltColor).lerp(new THREE.Color('#ffffff'), 0.08);
    const cushionMat = new THREE.MeshPhysicalMaterial({
      color: feltPal.cushionColor,
      normalMap: feltNormalTex,
      normalScale: new THREE.Vector2(0.26, 0.26),
      roughness: 0.86,
      metalness: 0.01,
      sheen: 0.24,
      sheenRoughness: 0.78,
      sheenColor: sheenTint
    });

    const shelfFeltMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(feltPal.feltAccent).multiplyScalar(0.62),
      roughness: 0.92,
      metalness: 0.0
    });

    const facingMat = new THREE.MeshStandardMaterial({
      color: '#15171c',
      roughness: 0.84,
      metalness: 0.05
    });

    const leatherMat = new THREE.MeshStandardMaterial({
      map: stitchedLeatherTex,
      bumpMap: leatherBumpTex,
      bumpScale: 0.0034,
      roughness: isAmerican ? 0.68 : 0.50,
      metalness: 0.06
    });

    const holeMat = new THREE.MeshBasicMaterial({ color: '#030406' });

    // =========================================================================
    // 1. 真實挖孔石板＋賽用 Simonis/Strachan 法線織紋球呢主桌面（6 個實體中空圓洞！）
    // =========================================================================
    const feltTex = cachedTex(`felt::${modeId}::${this.feltTheme}`, () => this.createFeltTexture(modeId));
    const feltMat = new THREE.MeshPhysicalMaterial({
      map: feltTex,
      normalMap: feltNormalTex,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.88,
      metalness: 0.01,
      sheen: 0.24,
      sheenRoughness: 0.78,
      sheenColor: sheenTint
    });
    const bedL = t.length + 0.22;
    const bedW = t.width + 0.22;
    const cornerHoleRPre = t.cornerCaptureR * 0.94;
    const sideHoleRPre = t.sideCaptureR * 0.94;

    const bedShape = new THREE.Shape();
    bedShape.moveTo(-bedL / 2, -bedW / 2);
    bedShape.lineTo( bedL / 2, -bedW / 2);
    bedShape.lineTo( bedL / 2,  bedW / 2);
    bedShape.lineTo(-bedL / 2,  bedW / 2);
    bedShape.closePath();

    // 在石板球呢上精準挖出 6 個實體中空落球洞（rotation.x = -PI/2 時 shapeY = -worldZ）
    for (const p of geom.pockets) {
      const hR = p.type === 'corner' ? cornerHoleRPre : sideHoleRPre;
      const holePath = new THREE.Path();
      holePath.absarc(p.x, -p.z, hR, 0, Math.PI * 2, true);
      bedShape.holes.push(holePath);
    }

    const bedGeo = new THREE.ShapeGeometry(bedShape, 24);
    // 重建精準平面 UV 映射，使開球線、D 區、點位貼紙與庫邊陰影像素級對齊
    const bPos = bedGeo.attributes.position;
    const bUv = bedGeo.attributes.uv;
    for (let i = 0; i < bPos.count; i++) {
      bUv.setXY(i, (bPos.getX(i) + bedL / 2) / bedL, (bPos.getY(i) + bedW / 2) / bedW);
    }
    bUv.needsUpdate = true;

    const bed = new THREE.Mesh(bedGeo, feltMat);
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(0, TABLE_SURFACE_Y, 0);
    bed.receiveShadow = true;
    this.tableGroup.add(bed);

    // =========================================================================
    // 2. 6 段精工 K-55 內傾斜切橡膠庫邊 ＋ 模式專屬袋角結構（美式 141° 斜切 vs 中式/司諾克圓弧袋角）
    // =========================================================================
    for (const r of geom.rails) {
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz);
      const midX = (r.x1 + r.x2) / 2;
      const midZ = (r.z1 + r.z2) / 2;

      // K-55 真實內傾鼻端截面（鼻尖高度約 0.63 × cushionHeight，下方內收拉出真實懸空陰影！）
      const profile = new THREE.Shape();
      profile.moveTo(-cushionThick / 2 + 0.011, 0);
      profile.lineTo(cushionThick / 2, 0);
      profile.lineTo(cushionThick / 2, cushionHeight);
      profile.lineTo(-cushionThick / 2 + 0.006, cushionHeight);
      profile.lineTo(-cushionThick / 2, cushionHeight * 0.64);
      profile.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(profile, {
        depth: len,
        bevelEnabled: true,
        bevelThickness: 0.0025,
        bevelSize: 0.002,
        bevelSegments: 2
      });
      extrudeGeo.center();

      const mesh = new THREE.Mesh(extrudeGeo, cushionMat);
      let ox = 0, oz = 0;
      if (r.id.startsWith('top')) {
        oz = -cushionThick / 2;
        mesh.rotation.y = -Math.PI / 2;
      } else if (r.id.startsWith('bottom')) {
        oz = cushionThick / 2;
        mesh.rotation.y = Math.PI / 2;
      } else if (r.id === 'left') {
        ox = -cushionThick / 2;
        mesh.rotation.y = Math.PI;
      } else if (r.id === 'right') {
        ox = cushionThick / 2;
        mesh.rotation.y = 0;
      }

      mesh.position.set(midX + ox, TABLE_SURFACE_Y + cushionHeight / 2 - 0.001, midZ + oz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.tableGroup.add(mesh);

      // 袋角平滑收尾：徹底移除原本外貼凸出的那兩根矩形方塊，全模式統一採用流暢齊平圓潤收邊順勢捲入袋口！
      const ends = [
        { x: r.x1, z: r.z1 },
        { x: r.x2, z: r.z2 }
      ];
      for (const end of ends) {
        const bullR = isAmerican ? cushionThick * 0.44 : cushionThick * 0.48;
        const bull = new THREE.Mesh(
          new THREE.CylinderGeometry(bullR, bullR * 0.90, cushionHeight - 0.001, 20),
          cushionMat
        );
        bull.position.set(
          end.x + ox * 0.54,
          TABLE_SURFACE_Y + cushionHeight / 2 - 0.001,
          end.z + oz * 0.54
        );
        bull.castShadow = true;
        bull.receiveShadow = true;
        this.tableGroup.add(bull);
      }
    }

    // =========================================================================
    // 3. 六段獨立斜切倒角實木頂框（真正避開 6 個袋口，無死板穿框木條！）
    // =========================================================================
    const buildWoodRailBar = (length) => {
      // 實木扶手橫截面（內側齊平庫邊，頂部微弧圓潤不刮手，外側立體倒角收邊）
      const s = new THREE.Shape();
      const hw = woodRailW / 2;
      const h = railHeight;
      s.moveTo(-hw, -0.006);
      s.lineTo(hw - 0.008, -0.006);
      s.lineTo(hw, 0.006);
      s.lineTo(hw, h - 0.010);
      s.quadraticCurveTo(hw, h, hw - 0.012, h);
      s.lineTo(-hw + 0.008, h);
      s.quadraticCurveTo(-hw, h, -hw, h - 0.008);
      s.closePath();

      const g = new THREE.ExtrudeGeometry(s, {
        depth: Math.max(0.1, length),
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.0018,
        bevelSegments: 2
      });
      g.center();
      return g;
    };

    const longSegLen = Math.max(0.1, halfL - cornerCut - sideCut);
    const shortSegLen = Math.max(0.1, 2 * (halfW - cornerCut));
    const longWoodGeo = buildWoodRailBar(longSegLen);
    const shortWoodGeo = buildWoodRailBar(shortSegLen);
    const railY = TABLE_SURFACE_Y + (railHeight - 0.006) / 2;

    // 4 段長邊實木頂框（上左、上右、下左、下右）＋ 庫邊與木框間細緻收邊木槽（Featherstrip Seam）
    const seamMat = new THREE.MeshStandardMaterial({ color: '#140c08', roughness: 0.72 });
    const longStripGeo = new THREE.BoxGeometry(longSegLen, 0.008, 0.004);
    const longSeamGeo = new THREE.BoxGeometry(longSegLen, 0.003, 0.005);
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const bar = new THREE.Mesh(longWoodGeo, woodMat);
        bar.rotation.y = sz > 0 ? Math.PI / 2 : -Math.PI / 2;
        bar.position.set(
          sx * (sideCut + longSegLen / 2),
          railY,
          sz * (halfW + cushionThick + woodRailW / 2)
        );
        bar.castShadow = true;
        bar.receiveShadow = true;
        this.tableGroup.add(bar);

        const seam = new THREE.Mesh(longSeamGeo, seamMat);
        seam.position.set(sx * (sideCut + longSegLen / 2), TABLE_SURFACE_Y + cushionHeight + 0.0005, sz * (halfW + cushionThick + 0.001));
        this.tableGroup.add(seam);

        // 外側木框細緻金屬嵌條（與護角鑄件無縫視覺串連）
        const strip = new THREE.Mesh(longStripGeo, trimAccentMat);
        strip.position.set(
          sx * (sideCut + longSegLen / 2),
          TABLE_SURFACE_Y + railHeight * 0.42,
          sz * (halfW + borderW + 0.001)
        );
        this.tableGroup.add(strip);
      }
    }

    // 2 段短邊實木頂框（左頂庫、右底庫）
    const shortStripGeo = new THREE.BoxGeometry(0.004, 0.008, shortSegLen);
    const shortSeamGeo = new THREE.BoxGeometry(0.005, 0.003, shortSegLen);
    for (const sx of [-1, 1]) {
      const bar = new THREE.Mesh(shortWoodGeo, woodMat);
      bar.rotation.y = sx > 0 ? 0 : Math.PI;
      bar.position.set(
        sx * (halfL + cushionThick + woodRailW / 2),
        railY,
        0
      );
      bar.castShadow = true;
      bar.receiveShadow = true;
      this.tableGroup.add(bar);

      const seam = new THREE.Mesh(shortSeamGeo, seamMat);
      seam.position.set(sx * (halfL + cushionThick + 0.001), TABLE_SURFACE_Y + cushionHeight + 0.0005, 0);
      this.tableGroup.add(seam);

      const strip = new THREE.Mesh(shortStripGeo, trimAccentMat);
      strip.position.set(
        sx * (halfL + borderW + 0.001),
        TABLE_SURFACE_Y + railHeight * 0.42,
        0
      );
      this.tableGroup.add(strip);
    }

    // 頂庫正中深蝕刻防過曝金屬賽事銘牌（Recessed Dark Engraved Nameplate — 高對比香檳金雕字絕不反光變白！）
    const plateTex = this.createNameplateTexture(modeId);
    const plateBezel = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.0022, 0.152), trimAccentMat);
    plateBezel.position.set(-(halfL + cushionThick + woodRailW * 0.52), TABLE_SURFACE_Y + railHeight + 0.0004, 0);
    const plateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.0026, 0.144),
      new THREE.MeshStandardMaterial({
        map: plateTex,
        metalness: 0.46,
        roughness: 0.44
      })
    );
    plateMesh.position.set(-(halfL + cushionThick + woodRailW * 0.52), TABLE_SURFACE_Y + railHeight + 0.0008, 0);
    this.tableGroup.add(plateBezel, plateMesh);

    // 美式九號球專屬：底庫木框正中內嵌 Brunswick Gold Crown 標誌性「四聯機械金屬計分撥輪（Score Counter Wheels）」！
    if (isAmerican) {
      const scX = halfL + cushionThick + woodRailW * 0.52;
      const scBase = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.003, 0.155), steelMat);
      scBase.position.set(scX, TABLE_SURFACE_Y + railHeight + 0.0006, 0);
      this.tableGroup.add(scBase);
      const wheelGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.018, 16);
      const wheelMat = new THREE.MeshStandardMaterial({ color: '#d8cfb8', roughness: 0.36, metalness: 0.25 });
      for (let w = 0; w < 4; w++) {
        const wz = -0.048 + w * 0.032;
        const wheel = new THREE.Mesh(wheelGeo, wheelMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(scX, TABLE_SURFACE_Y + railHeight + 0.0028, wz);
        this.tableGroup.add(wheel);
      }
    }

    // 方案 4 微細節：遠側頭庫木框上隨手放置一顆真實藍色 Master 巧克粉塊（含紙標與凹面粉頂，絕不影響球路！）
    const chalkGroup = new THREE.Group();
    chalkGroup.position.set(-(halfL + cushionThick + woodRailW * 0.54), TABLE_SURFACE_Y + railHeight + 0.012, -(halfW * 0.58));
    chalkGroup.rotation.y = 0.42;
    const chalkWrapper = new THREE.Mesh(
      new THREE.BoxGeometry(0.023, 0.023, 0.023),
      new THREE.MeshStandardMaterial({ color: '#1b3f7a', roughness: 0.65 })
    );
    const chalkBand = new THREE.Mesh(
      new THREE.BoxGeometry(0.0235, 0.011, 0.0235),
      new THREE.MeshStandardMaterial({ color: '#e6decb', roughness: 0.72 })
    );
    const chalkTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.007, 0.003, 12),
      new THREE.MeshStandardMaterial({ color: '#2b7bd6', roughness: 0.94 })
    );
    chalkTop.position.y = 0.0112;
    chalkGroup.add(chalkWrapper, chalkBand, chalkTop);
    this.tableGroup.add(chalkGroup);

    // 經典鑲嵌瞄點（美式九球：黑檀嵌邊虹彩珍珠貝菱形；中式黑八：金邊象牙圓點；司諾克依傳統保持純淨木紋）
    if (!isSnooker) {
      const pearlTex = this.createPearlSightTexture();
      const sightMat = new THREE.MeshPhysicalMaterial({
        map: pearlTex,
        metalness: 0.18,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08
      });
      const borderMat = new THREE.MeshStandardMaterial({ color: '#141110', roughness: 0.4 });
      const sightGeo = isAmerican
        ? new THREE.BoxGeometry(0.0105, 0.0018, 0.0105)
        : new THREE.CylinderGeometry(0.0062, 0.0062, 0.0018, 16);
      const borderGeo = isAmerican
        ? new THREE.BoxGeometry(0.0135, 0.0012, 0.0135)
        : new THREE.RingGeometry(0.0062, 0.0080, 16);
      const sightOffset = cushionThick + woodRailW * 0.50;

      const placeSight = (x, z) => {
        const s = new THREE.Mesh(sightGeo, sightMat);
        if (isAmerican) s.rotation.y = Math.PI / 4;
        s.position.set(x, TABLE_SURFACE_Y + railHeight + 0.0005, z);
        this.tableGroup.add(s);
        if (isAmerican) {
          const b = new THREE.Mesh(borderGeo, borderMat);
          b.rotation.y = Math.PI / 4;
          b.position.set(x, TABLE_SURFACE_Y + railHeight + 0.0002, z);
          this.tableGroup.add(b);
        } else if (isChinese) {
          const ring = new THREE.Mesh(borderGeo, castingMetalMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(x, TABLE_SURFACE_Y + railHeight + 0.0015, z);
          this.tableGroup.add(ring);
        }
      };

      for (let i = 1; i <= 7; i++) {
        if (i === 4) continue;
        const sx = -halfL + (t.length * i) / 8;
        placeSight(sx, -(halfW + sightOffset));
        placeSight(sx,  (halfW + sightOffset));
      }
      for (let i = 1; i <= 3; i++) {
        const sz = -halfW + (t.width * i) / 4;
        placeSight(-(halfL + sightOffset), sz);
        placeSight( (halfL + sightOffset), sz);
      }
    }

    // =========================================================================
    // 4. 齊平一體成型實心金屬護角與中袋鑄件（Flush Corner & Side Castings — 告別浮空圓管！）
    // =========================================================================
    const cornerHoleR = t.cornerCaptureR * 0.94;
    const cornerCutR = cornerHoleR + 0.005;
    const pcx = t.cornerOffset;
    const pcz = t.cornerOffset;
    const outerR = 0.082; // 優雅大圓弧外桌角

    const dzC = Math.min(cornerCutR * 0.85, cushionThick - pcz);
    const dxC = Math.sqrt(Math.max(1e-5, cornerCutR * cornerCutR - dzC * dzC));
    const lxEntry = pcx - dxC;
    const lzEntry = pcz - dxC;
    const aStartC = Math.atan2(lzEntry - pcz, cushionThick - pcx);
    const aEndC = Math.atan2(cushionThick - pcz, lxEntry - pcx);

    const cornerShape = new THREE.Shape();
    cornerShape.moveTo(-cornerCut, borderW);
    cornerShape.lineTo(borderW - outerR, borderW);
    cornerShape.absarc(borderW - outerR, borderW - outerR, outerR, Math.PI / 2, 0, true);
    cornerShape.lineTo(borderW, -cornerCut);
    cornerShape.lineTo(cushionThick, -cornerCut);
    cornerShape.lineTo(cushionThick, lzEntry);
    cornerShape.absarc(pcx, pcz, cornerCutR, aStartC, aEndC, false);
    cornerShape.lineTo(-cornerCut, cushionThick);
    cornerShape.closePath();

    const castingBevel = 0.0035;
    const cornerCastGeo = new THREE.ExtrudeGeometry(cornerShape, {
      depth: railHeight + 0.006 - castingBevel * 2,
      bevelEnabled: true,
      bevelThickness: castingBevel,
      bevelSize: 0.0025,
      bevelSegments: 3
    });

    const cornerSpecs = [
      { x:  halfL, z:  halfW, rotY: 0 },
      { x:  halfL, z: -halfW, rotY: Math.PI / 2 },
      { x: -halfL, z: -halfW, rotY: Math.PI },
      { x: -halfL, z:  halfW, rotY: -Math.PI / 2 }
    ];
    const rivetGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 12);
    for (const cs of cornerSpecs) {
      const holder = new THREE.Group();
      holder.position.set(cs.x, 0, cs.z);
      holder.rotation.y = cs.rotY;
      const castMesh = new THREE.Mesh(cornerCastGeo, castingMetalMat);
      castMesh.rotation.x = Math.PI / 2;
      castMesh.position.y = TABLE_SURFACE_Y + railHeight - castingBevel;
      castMesh.castShadow = true;
      castMesh.receiveShadow = true;
      holder.add(castMesh);
      // 護角鑄件頂部兩顆精緻齊平金屬鉚釘
      for (const [rx, rz] of [[-cornerCut * 0.65, cushionThick + woodRailW * 0.52], [cushionThick + woodRailW * 0.52, -cornerCut * 0.65]]) {
        const riv = new THREE.Mesh(rivetGeo, trimAccentMat);
        riv.position.set(rx, TABLE_SURFACE_Y + railHeight + 0.001, rz);
        holder.add(riv);
      }
      this.tableGroup.add(holder);
    }

    // 2 個中袋齊平金屬鑄件護口（Flush U-Shape Side Castings）
    const sideHoleR = t.sideCaptureR * 0.94;
    const sideCutR = sideHoleR + 0.005;
    const dzS = Math.min(sideCutR * 0.85, cushionThick - t.sideOffset);
    const dxS = Math.sqrt(Math.max(1e-5, sideCutR * sideCutR - dzS * dzS));
    const aRightS = Math.atan2(dzS, dxS);
    const aLeftS = Math.atan2(dzS, -dxS);

    const sideShape = new THREE.Shape();
    sideShape.moveTo(-sideCut, borderW);
    sideShape.lineTo(sideCut, borderW);
    sideShape.lineTo(sideCut, cushionThick);
    sideShape.lineTo(dxS, cushionThick);
    sideShape.absarc(0, t.sideOffset, sideCutR, aRightS, aLeftS, false);
    sideShape.lineTo(-sideCut, cushionThick);
    sideShape.closePath();

    const sideCastGeo = new THREE.ExtrudeGeometry(sideShape, {
      depth: railHeight + 0.006 - castingBevel * 2,
      bevelEnabled: true,
      bevelThickness: castingBevel,
      bevelSize: 0.0025,
      bevelSegments: 3
    });

    for (const [sz, rotY] of [[halfW, 0], [-halfW, Math.PI]]) {
      const holder = new THREE.Group();
      holder.position.set(0, 0, sz);
      holder.rotation.y = rotY;
      const castMesh = new THREE.Mesh(sideCastGeo, castingMetalMat);
      castMesh.rotation.x = Math.PI / 2;
      castMesh.position.y = TABLE_SURFACE_Y + railHeight - castingBevel;
      castMesh.castShadow = true;
      castMesh.receiveShadow = true;
      holder.add(castMesh);
      this.tableGroup.add(holder);
    }

    // =========================================================================
    // 5. 袋口深黑內膽、手縫真皮護口擋片 ＋ 編織棉線網兜／黃銅滑球軌（司諾克&黑八）或重型皮袋／回球盒（九球）
    // =========================================================================
    const netTex = (isSnooker || isChinese) ? this.createPocketNetTexture() : null;
    const netMat = netTex ? new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.14,
      roughness: 0.82,
      emissive: '#2c2419',
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide
    }) : null;

    for (const p of geom.pockets) {
      const holeR = p.type === 'corner' ? cornerHoleR : sideHoleR;
      const outAngle = p.type === 'corner'
        ? Math.atan2(Math.sign(p.z), Math.sign(p.x))
        : Math.atan2(p.z, 0);

      // 實體弧形包布石板袋沿（Curved Beveled Slate Pocket Shelf — 球沿圓弧布邊順勢滾落進洞！）
      const shelfLip = new THREE.Mesh(
        new THREE.TorusGeometry(holeR + 0.002, 0.0048, 10, 28),
        shelfFeltMat
      );
      shelfLip.rotation.x = Math.PI / 2;
      shelfLip.position.set(p.x, TABLE_SURFACE_Y - 0.0038, p.z);
      this.tableGroup.add(shelfLip);

      // 實體中空深黑落球井（上方敞開無封蓋！讓你完整看見球越過石板袋沿滾入洞內並自由落體墜下）
      const holeWell = new THREE.Mesh(
        new THREE.CylinderGeometry(holeR, holeR * 0.90, 0.16, 28, 1, true),
        new THREE.MeshBasicMaterial({ color: '#050608', side: THREE.BackSide })
      );
      holeWell.position.set(p.x, TABLE_SURFACE_Y - 0.08, p.z);
      this.tableGroup.add(holeWell);

      // 落球井底部深黑底板（在桌面下方 15.5cm 深處）
      const holeFloor = new THREE.Mesh(new THREE.CircleGeometry(holeR * 0.90, 24), holeMat);
      holeFloor.rotation.x = -Math.PI / 2;
      holeFloor.position.set(p.x, TABLE_SURFACE_Y - 0.155, p.z);
      this.tableGroup.add(holeFloor);

      // 內嵌於金屬鑄件內圈的手縫車線牛皮護擋（司諾克/黑八）或齊平霧黑橡膠防撞內襯（美式九球）
      const shieldArc = p.type === 'corner' ? Math.PI * 1.18 : Math.PI * 1.04;
      const shieldGeo = new THREE.CylinderGeometry(
        holeR + 0.002, holeR + 0.001, railHeight + 0.012, 24, 1, true,
        Math.PI / 2 - outAngle - shieldArc / 2, shieldArc
      );
      const shield = new THREE.Mesh(shieldGeo, leatherMat);
      shield.position.set(p.x, TABLE_SURFACE_Y + railHeight * 0.36, p.z);
      shield.material.side = THREE.DoubleSide;
      this.tableGroup.add(shield);

      // 護口內襯頂部圓弧收邊條（讓袋口內緣平滑圓潤，完全像實拍真桌！）
      const linerRim = new THREE.Mesh(
        new THREE.TorusGeometry(holeR + 0.0025, 0.0042, 8, 22, shieldArc),
        leatherMat
      );
      linerRim.rotation.x = Math.PI / 2;
      linerRim.rotation.z = -(outAngle - shieldArc / 2);
      linerRim.position.set(p.x, TABLE_SURFACE_Y + railHeight + 0.001, p.z);
      this.tableGroup.add(linerRim);

      if (isSnooker || isChinese) {
        // 司諾克／中式黑八：手工真皮袋口套環 ＋ 懸掛式編織白棉線球袋網兜 ＋ 標誌性彎曲黃銅滑球軌！
        const collar = new THREE.Mesh(
          new THREE.CylinderGeometry(holeR * 1.04, holeR * 0.96, 0.055, 20),
          leatherMat
        );
        collar.position.set(p.x, TABLE_SURFACE_Y - 0.085, p.z);
        this.tableGroup.add(collar);

        const netMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(holeR * 0.96, holeR * 0.64, 0.215, 22, 1, true),
          netMat
        );
        netMesh.position.set(p.x, TABLE_SURFACE_Y - 0.225, p.z);
        this.tableGroup.add(netMesh);

        const netBottom = new THREE.Mesh(
          new THREE.CylinderGeometry(holeR * 0.64, holeR * 0.46, 0.032, 16),
          leatherMat
        );
        netBottom.position.set(p.x, TABLE_SURFACE_Y - 0.34, p.z);
        this.tableGroup.add(netBottom);

        // 經典弧形雙條黃銅導球滑軌（Brass Ball Runner Track，從袋底向內斜滑）
        const inDirX = -Math.cos(outAngle);
        const inDirZ = -Math.sin(outAngle);
        const perpX = -inDirZ;
        const perpZ = inDirX;
        for (const side of [-0.014, 0.014]) {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(p.x + perpX * side, TABLE_SURFACE_Y - 0.11, p.z + perpZ * side),
            new THREE.Vector3(p.x + inDirX * 0.06 + perpX * side, TABLE_SURFACE_Y - 0.24, p.z + inDirZ * 0.06 + perpZ * side),
            new THREE.Vector3(p.x + inDirX * 0.16 + perpX * side, TABLE_SURFACE_Y - 0.285, p.z + inDirZ * 0.16 + perpZ * side)
          ]);
          const railTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0038, 8, false), castingMetalMat);
          this.tableGroup.add(railTube);
        }
      } else {
        // 美式九號球：深厚收腰模壓真皮落球筒（Drop Pocket Cup）
        const dropCup = new THREE.Mesh(
          new THREE.CylinderGeometry(holeR * 1.06, holeR * 0.74, 0.18, 20),
          leatherMat
        );
        dropCup.position.set(p.x, TABLE_SURFACE_Y - 0.15, p.z);
        dropCup.castShadow = true;
        this.tableGroup.add(dropCup);
      }
    }

    // =========================================================================
    // 6. 建築感中空四壁內縮圍板（Recessed Hollow Apron — 讓 6 個落球井完全中空暢通！）
    // =========================================================================
    const outerL = t.length + borderW * 2;
    const outerW = t.width + borderW * 2;
    const apronL = outerL - 0.076; // 頂框四周懸出 3.8cm，同時內壁 100% 避開 6 個落球洞！
    const apronW = outerW - 0.076;
    const wallT = 0.024;
    const apronCenterY = TABLE_SURFACE_Y - 0.034 - apronHeight / 2;

    // 頂框下方深色暗槽（四面空心邊條，不遮擋落球洞）
    const subMat = new THREE.MeshStandardMaterial({ color: '#140c09', roughness: 0.85 });
    for (const sz of [-1, 1]) {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(apronL + 0.016, 0.028, wallT), subMat);
      sb.position.set(0, TABLE_SURFACE_Y - 0.020, sz * (apronW / 2 - wallT / 2 + 0.008));
      this.tableGroup.add(sb);
    }
    for (const sx of [-1, 1]) {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(wallT, 0.028, apronW + 0.016), subMat);
      sb.position.set(sx * (apronL / 2 - wallT / 2 + 0.008), TABLE_SURFACE_Y - 0.020, 0);
      this.tableGroup.add(sb);
    }

    // 精雕框格＆內嵌螺栓飾蓋實木四面圍板
    const apronTex = this.createApronPanelTexture(t.railWood, isAmerican);
    apronTex.wrapS = THREE.RepeatWrapping;
    apronTex.wrapT = THREE.ClampToEdgeWrapping;
    const apronLongTex = apronTex.clone();
    apronLongTex.needsUpdate = true;
    apronLongTex.repeat.set(isSnooker ? 4 : 3, 1);
    const apronShortTex = apronTex.clone();
    apronShortTex.needsUpdate = true;
    apronShortTex.repeat.set(2, 1);

    const apronLongMat = new THREE.MeshPhysicalMaterial({
      map: apronLongTex, roughness: 0.34, metalness: 0.05, clearcoat: 0.48
    });
    const apronShortMat = new THREE.MeshPhysicalMaterial({
      map: apronShortTex, roughness: 0.34, metalness: 0.05, clearcoat: 0.48
    });

    for (const sz of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(apronL, apronHeight, wallT), apronLongMat);
      wall.position.set(0, apronCenterY, sz * (apronW / 2 - wallT / 2));
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.tableGroup.add(wall);
    }
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(wallT, apronHeight, apronW - wallT * 2), apronShortMat);
      wall.position.set(sx * (apronL / 2 - wallT / 2), apronCenterY, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.tableGroup.add(wall);
    }

    // 桌底封底木板（位於落球井底下方，從桌底仰望依然厚實完整）
    const underSlateBottom = new THREE.Mesh(
      new THREE.BoxGeometry(apronL - wallT * 2, 0.024, apronW - wallT * 2),
      woodDarkMat
    );
    underSlateBottom.position.set(0, TABLE_SURFACE_Y - 0.034 - apronHeight + 0.018, 0);
    this.tableGroup.add(underSlateBottom);

    // 圍板下緣立體收邊木線條 ＋ 細膩金屬裝飾線（Molding & Metallic Trim）
    const apronBottomY = TABLE_SURFACE_Y - 0.034 - apronHeight;
    const lowerLip = new THREE.Mesh(
      new THREE.BoxGeometry(apronL + 0.024, 0.026, apronW + 0.024),
      woodMat
    );
    lowerLip.position.set(0, apronBottomY + 0.014, 0);
    this.tableGroup.add(lowerLip);

    const metalTrim = new THREE.Mesh(
      new THREE.BoxGeometry(apronL + 0.030, 0.008, apronW + 0.030),
      trimAccentMat
    );
    metalTrim.position.set(0, apronBottomY + 0.028, 0);
    this.tableGroup.add(metalTrim);

    // 方案 3：全實體 3D 立體凸起雕花實木圍板框線 ＋ 3D 沉頭金屬庫邊螺栓飾蓋（真實高光與立體陰影！）
    const moldH = 0.016;
    const moldD = 0.012;
    const longStileGeo = new THREE.BoxGeometry(apronL - 0.04, moldH, moldD);
    const shortStileGeo = new THREE.BoxGeometry(moldD, moldH, apronW - 0.06);
    const vertPostGeo = new THREE.BoxGeometry(0.026, apronHeight - 0.02, moldD);
    const boltCapGeo = new THREE.CylinderGeometry(0.010, 0.011, 0.010, 14);
    const boltRingGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 14);
    const longPanels = isSnooker ? 4 : 3;

    for (const sz of [-1, 1]) {
      const zOut = sz * (apronW / 2 + moldD * 0.35);
      for (const dy of [apronHeight * 0.38, -apronHeight * 0.38]) {
        const railTrim = new THREE.Mesh(longStileGeo, woodMat);
        railTrim.position.set(0, apronCenterY + dy, zOut);
        this.tableGroup.add(railTrim);
      }
      for (let i = 0; i <= longPanels; i++) {
        const vx = -apronL * 0.46 + (apronL * 0.92 * i) / longPanels;
        const post = new THREE.Mesh(vertPostGeo, woodMat);
        post.position.set(vx, apronCenterY, zOut);
        this.tableGroup.add(post);
      }
      // 長邊 3D 外露沉頭金屬螺栓飾蓋（對齊真實石板固定孔！）
      for (let b = 0; b < longPanels * 2; b++) {
        const bx = -apronL * 0.40 + (apronL * 0.80 * b) / (longPanels * 2 - 1);
        const br = new THREE.Mesh(boltRingGeo, steelMat);
        br.rotation.x = Math.PI / 2;
        br.position.set(bx, apronCenterY, zOut + sz * 0.002);
        const bc = new THREE.Mesh(boltCapGeo, castingMetalMat);
        bc.rotation.x = Math.PI / 2;
        bc.position.set(bx, apronCenterY, zOut + sz * 0.004);
        this.tableGroup.add(br, bc);
      }
    }

    for (const sx of [-1, 1]) {
      const xOut = sx * (apronL / 2 + moldD * 0.35);
      for (const dy of [apronHeight * 0.38, -apronHeight * 0.38]) {
        const railTrim = new THREE.Mesh(shortStileGeo, woodMat);
        railTrim.position.set(xOut, apronCenterY + dy, 0);
        this.tableGroup.add(railTrim);
      }
      for (const bz of [-apronW * 0.28, apronW * 0.28]) {
        if (isAmerican && sx > 0 && Math.abs(bz) < 0.28) continue;
        const br = new THREE.Mesh(boltRingGeo, steelMat);
        br.rotation.z = Math.PI / 2;
        br.position.set(xOut + sx * 0.002, apronCenterY, bz);
        const bc = new THREE.Mesh(boltCapGeo, castingMetalMat);
        bc.rotation.z = Math.PI / 2;
        bc.position.set(xOut + sx * 0.004, apronCenterY, bz);
        this.tableGroup.add(br, bc);
      }
    }

    // 方案 4：桌底重型黑鋼石板調平 I 型鋼副車架 ＋ 黃銅水平墊塊（蹲低偷看桌底也是純職業工程細節！）
    for (const sz of [-apronW * 0.28, apronW * 0.28]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(apronL - 0.22, 0.068, 0.056), steelMat);
      beam.position.set(0, apronBottomY - 0.026, sz);
      this.tableGroup.add(beam);
    }
    for (const sx of [-apronL * 0.30, 0, apronL * 0.30]) {
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.058, apronW * 0.62), steelMat);
      crossBeam.position.set(sx, apronBottomY - 0.024, 0);
      this.tableGroup.add(crossBeam);
      for (const sz of [-apronW * 0.28, apronW * 0.28]) {
        const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.036), trimAccentMat);
        wedge.position.set(sx, apronBottomY + 0.006, sz);
        this.tableGroup.add(wedge);
      }
    }

    // 美式九號球專屬：底庫可視開放式「真皮內襯回球集球槽（Visible Ball Return Tray — 打進的球會整齊排在這裡看得到！）」
    if (isAmerican) {
      const trayX = apronL / 2 + 0.042;
      const trayY = apronBottomY + 0.064;
      const retHousing = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.132, 0.56), leatherMat);
      retHousing.position.set(apronL / 2 - 0.002, trayY, 0);
      const retBezel = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.148, 0.585), castingMetalMat);
      retBezel.position.set(trayX, trayY, 0);
      const retVoid = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.092, 0.505), holeMat);
      retVoid.position.set(trayX - 0.004, trayY + 0.005, 0);
      // 下方真皮接球托盤與前擋唇（球體穩穩停在上面，從底庫與側面一眼可見！）
      const retTrayFloor = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.016, 0.52), leatherMat);
      retTrayFloor.position.set(trayX + 0.024, trayY - 0.045, 0);
      const retLip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.024, 0.535), castingMetalMat);
      retLip.position.set(trayX + 0.068, trayY - 0.034, 0);
      // 桌底內部隱藏式雙條回球集球導槽（Ball Return Gullies）
      for (const gz of [-0.14, 0.14]) {
        const gully = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, apronL * 0.78, 12), steelMat);
        gully.rotation.z = Math.PI / 2 - 0.035;
        gully.position.set(0.04, apronBottomY - 0.018, gz);
        this.tableGroup.add(gully);
      }
      this.tableGroup.add(retHousing, retBezel, retVoid, retTrayFloor, retLip);
    }

    // =========================================================================
    // 方案 3：三種模式專屬旗艦級實體底座架構（Gold Crown 弧形拱門 / 喬氏八角雕花托架 / 司諾克車床腳＋側掛架桿器！）
    // =========================================================================
    const legTopY = apronBottomY + 0.004;

    if (isAmerican) {
      // 【美式九號球 — Brunswick Gold Crown VI 標誌性流線弧形拱門雙柱底座（Sculpted Sweeping Arch Pedestals）】
      const pedestalXs = [-halfL * 0.57, halfL * 0.57];
      const pedSpanZ = apronW * 0.86;
      const halfSpan = pedSpanZ * 0.5;

      // 用 ExtrudeGeometry 精雕真實平滑流線拱門側面輪廓（從厚實底梁優雅內弧上揚至石板托樑！）
      const archShape = new THREE.Shape();
      archShape.moveTo(-halfSpan, 0.042);
      archShape.lineTo( halfSpan, 0.042);
      archShape.lineTo( halfSpan * 0.94, 0.135);
      archShape.quadraticCurveTo(halfSpan * 0.78, legTopY * 0.54, halfSpan * 0.84, legTopY);
      archShape.lineTo(-halfSpan * 0.84, legTopY);
      archShape.quadraticCurveTo(-halfSpan * 0.78, legTopY * 0.54, -halfSpan * 0.94, 0.135);
      archShape.closePath();

      // 拱門中央優雅半圓鏤空洞（真正穿透可見後方人字木地板！）
      const archHole = new THREE.Path();
      archHole.moveTo(-halfSpan * 0.42, 0.145);
      archHole.lineTo( halfSpan * 0.42, 0.145);
      archHole.lineTo( halfSpan * 0.36, legTopY * 0.62);
      archHole.quadraticCurveTo(0, legTopY * 0.82, -halfSpan * 0.36, legTopY * 0.62);
      archHole.closePath();
      archShape.holes.push(archHole);

      const pedArchGeo = new THREE.ExtrudeGeometry(archShape, {
        depth: 0.17,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.010,
        bevelSegments: 3
      });
      pedArchGeo.center();

      const levDiscGeo = new THREE.CylinderGeometry(0.072, 0.086, 0.028, 24);
      const levRingGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.022, 20);

      for (const px of pedestalXs) {
        const ped = new THREE.Group();
        ped.position.set(px, 0, 0);

        const archMesh = new THREE.Mesh(pedArchGeo, woodMat);
        archMesh.rotation.y = Math.PI / 2;
        archMesh.position.y = (0.042 + legTopY) * 0.5;
        archMesh.castShadow = true;
        archMesh.receiveShadow = true;
        ped.add(archMesh);

        // 底座下緣拉絲銀鎳飾條＋雙側直條金屬嵌線
        const plinthTrim = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.018, pedSpanZ * 0.92), castingMetalMat);
        plinthTrim.position.y = 0.095;
        ped.add(plinthTrim);

        for (const side of [-1, 1]) {
          const accent = new THREE.Mesh(new THREE.BoxGeometry(0.202, legTopY * 0.58, 0.018), castingMetalMat);
          accent.position.set(0, 0.14 + legTopY * 0.34, side * (halfSpan * 0.64));
          ped.add(accent);

          // 雙層 CNC 精密金屬調平圓盤大腳
          const levDisc = new THREE.Mesh(levDiscGeo, castingMetalMat);
          levDisc.position.set(0, 0.014, side * (halfSpan * 0.74));
          const levStem = new THREE.Mesh(levRingGeo, steelMat);
          levStem.position.set(0, 0.036, side * (halfSpan * 0.74));
          ped.add(levDisc, levStem);
        }

        this.tableGroup.add(ped);
      }

      // 連接兩座弧形大底座的中央重型實木＋鋼骨縱向主樑
      const centerBeam = new THREE.Mesh(new THREE.BoxGeometry(halfL * 1.14, 0.088, 0.145), woodDarkMat);
      centerBeam.position.y = legTopY * 0.56;
      const centerBeamTrim = new THREE.Mesh(new THREE.BoxGeometry(halfL * 1.10, 0.016, 0.154), castingMetalMat);
      centerBeamTrim.position.y = legTopY * 0.56;
      this.tableGroup.add(centerBeam, centerBeamTrim);

    } else if (isChinese) {
      // 【中式黑八 — 喬氏 Joy / 星牌重型 6 腳八角雕柱賽台 ＋ 桌角弧形實木雕花托架！】
      const legH = legTopY - 0.036;
      const legXs = [-halfL + 0.22, 0, halfL - 0.22];
      const legZs = [-halfW + 0.06, halfW - 0.06];

      const octGeo = new THREE.CylinderGeometry(0.088, 0.064, legH, 8);
      const capGeo = new THREE.BoxGeometry(0.19, 0.085, 0.19);
      const waistGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.036, 8);
      const footGeo = new THREE.CylinderGeometry(0.072, 0.084, 0.036, 22);

      // 弧形實木桌角托架幾何（Corbel Bracket）
      const corbelShape = new THREE.Shape();
      corbelShape.moveTo(0, 0);
      corbelShape.lineTo(0.14, 0);
      corbelShape.quadraticCurveTo(0.04, -0.04, 0, -0.15);
      corbelShape.closePath();
      const corbelGeo = new THREE.ExtrudeGeometry(corbelShape, { depth: 0.038, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004 });
      corbelGeo.center();

      for (const lx of legXs) {
        for (const lz of legZs) {
          const g = new THREE.Group();
          g.position.set(lx, 0, lz);

          const shaft = new THREE.Mesh(octGeo, woodMat);
          shaft.position.y = 0.036 + legH / 2;
          shaft.rotation.y = Math.PI / 8;
          shaft.castShadow = true;
          g.add(shaft);

          const capital = new THREE.Mesh(capGeo, woodDarkMat);
          capital.position.y = legTopY - 0.042;
          g.add(capital);

          const waist = new THREE.Mesh(waistGeo, castingMetalMat);
          waist.position.y = 0.036 + legH * 0.62;
          waist.rotation.y = Math.PI / 8;
          g.add(waist);

          const foot = new THREE.Mesh(footGeo, castingMetalMat);
          foot.position.y = 0.018;
          g.add(foot);

          // 朝向球桌內側的經典中式雕花實木弧形托架
          const dirX = lx === 0 ? 1 : -Math.sign(lx);
          const corbel = new THREE.Mesh(corbelGeo, woodMat);
          corbel.position.set(dirX * 0.13, legTopY - 0.075, 0);
          if (dirX < 0) corbel.rotation.y = Math.PI;
          g.add(corbel);

          this.tableGroup.add(g);
        }
      }

    } else {
      // 【司諾克 — Riley Aristocrat / 星牌 WST 古典車床直條溝槽大腳 ＋ 桌側實心黃銅架桿器掛鉤與備用架桿器！】
      const legH = legTopY - 0.036;
      const lathePts = [
        new THREE.Vector2(0.058, 0),
        new THREE.Vector2(0.068, legH * 0.07),
        new THREE.Vector2(0.052, legH * 0.14),
        new THREE.Vector2(0.076, legH * 0.28),
        new THREE.Vector2(0.082, legH * 0.50),
        new THREE.Vector2(0.066, legH * 0.68),
        new THREE.Vector2(0.090, legH * 0.80),
        new THREE.Vector2(0.076, legH * 0.89),
        new THREE.Vector2(0.086, legH)
      ];
      const legGeo = new THREE.LatheGeometry(lathePts, 24);
      const capGeo = new THREE.BoxGeometry(0.185, 0.085, 0.185);
      const ferruleGeo = new THREE.CylinderGeometry(0.065, 0.078, 0.042, 22);
      const brassRingGeo = new THREE.TorusGeometry(0.083, 0.008, 10, 22);
      const ribGeo = new THREE.CylinderGeometry(0.0085, 0.007, legH * 0.44, 6);

      // 15 紅標準 12 呎司諾克桌配 8 根腳（左右各 4 根），6 紅配 6 根腳！
      const legXs = modeId === 'snooker15'
        ? [-halfL + 0.22, -halfL * 0.34, halfL * 0.34, halfL - 0.22]
        : [-halfL + 0.22, 0, halfL - 0.22];
      const legZs = [-halfW + 0.06, halfW - 0.06];

      for (const lx of legXs) {
        for (const lz of legZs) {
          const g = new THREE.Group();
          g.position.set(lx, 0, lz);

          const body = new THREE.Mesh(legGeo, woodMat);
          body.position.y = 0.036;
          body.castShadow = true;
          g.add(body);

          // 8 條古典直向浮雕溝槽線條（Fluted Column Ribs）
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            const rib = new THREE.Mesh(ribGeo, woodDarkMat);
            rib.position.set(Math.cos(a) * 0.074, 0.036 + legH * 0.44, Math.sin(a) * 0.074);
            g.add(rib);
          }

          const capital = new THREE.Mesh(capGeo, woodDarkMat);
          capital.position.y = legTopY - 0.042;
          g.add(capital);

          const brassCollar = new THREE.Mesh(brassRingGeo, castingMetalMat);
          brassCollar.rotation.x = Math.PI / 2;
          brassCollar.position.y = 0.036 + legH * 0.80;
          g.add(brassCollar);

          const ferrule = new THREE.Mesh(ferruleGeo, castingMetalMat);
          ferrule.position.y = 0.021;
          g.add(ferrule);

          this.tableGroup.add(g);
        }
      }

      // 司諾克職業賽台經典細節：桌側圍板外掛雙座實心黃銅架桿器掛鉤（Rest Hooks）＋ 懸掛備用十字黃銅架桿器！
      const hookZ = -(apronW / 2 + 0.036);
      const hookY = apronCenterY - 0.032;
      for (const hx of [-0.52, 0.52]) {
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.042, 0.036), castingMetalMat);
        stem.position.set(hx, hookY + 0.015, hookZ + 0.015);
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0045, 8, 14, Math.PI), castingMetalMat);
        hook.rotation.y = Math.PI / 2;
        hook.rotation.x = Math.PI;
        hook.position.set(hx, hookY - 0.005, hookZ);
        this.tableGroup.add(stem, hook);
      }
      const spareRest = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.010, 1.48, 10), woodMat);
      spareRest.rotation.z = Math.PI / 2;
      spareRest.position.set(0, hookY - 0.010, hookZ);
      const spareX1 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.068, 0.012), castingMetalMat);
      spareX1.position.set(-0.74, hookY - 0.010, hookZ);
      spareX1.rotation.x = 0.72;
      const spareX2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.068, 0.012), castingMetalMat);
      spareX2.position.set(-0.74, hookY - 0.010, hookZ);
      spareX2.rotation.x = -0.72;
      this.tableGroup.add(spareRest, spareX1, spareX2);
    }

    // 凍結球桌全部靜態網格矩陣（120Hz 高幀率零多餘矩陣重算！）
    this.freezeStaticGroup(this.tableGroup);

    // 重建擺球區域高亮網格
    this.rebuildPlacementOverlay();

    // 調整吊燈距離以適配球桌長度
    if (this.lampLights) {
      const span = Math.max(0.85, t.length * 0.31);
      this.lampLights[0].position.x = -span;
      this.lampLights[0].target.position.x = -span * 0.65;
      this.lampLights[1].position.x = span;
      this.lampLights[1].target.position.x = span * 0.65;
    }

    // 調整預設軌道距離
    this.orbitDist = Math.max(2.6, t.length * 1.05);
  }

  /**
   * 製作含開球線／司諾克 D 區／細微絨布紋理的球呢貼圖
   */
  createFeltTexture(modeId) {
    const mode = GAME_MODES[modeId];
    const t = mode.table;
    const feltPal = this.getActiveFeltPalette(modeId);
    const W = 1024;
    const H = 512;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 漸層底座（中心受光較亮，四邊稍暗，疊加三盞吊燈對應的柔和暖光橢圓落光！）
    const grad = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
    grad.addColorStop(0, feltPal.feltColor);
    grad.addColorStop(1, feltPal.feltAccent);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 球桌正上方三頭吊燈落於球呢的柔和橢圓暖光斑（模擬實拍賽台頂光層次！）
    for (const lx of [W * 0.25, W * 0.50, W * 0.75]) {
      const pool = ctx.createRadialGradient(lx, H * 0.5, 12, lx, H * 0.5, W * 0.22);
      pool.addColorStop(0, 'rgba(255, 245, 224, 0.075)');
      pool.addColorStop(0.55, 'rgba(255, 245, 224, 0.024)');
      pool.addColorStop(1, 'rgba(255, 245, 224, 0)');
      ctx.fillStyle = pool;
      ctx.fillRect(0, 0, W, H);
    }

    // 精紡球呢定向織紋（模擬職業賽台 Simonis / Strachan 呢絨手感）
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    for (let i = 0; i < 9500; i++) {
      ctx.fillRect(Math.random() * W, Math.random() * H, 3, 1);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.030)';
    for (let i = 0; i < 5500; i++) {
      ctx.fillRect(Math.random() * W, Math.random() * H, 2, 1);
    }

    // 世界座標轉貼圖座標（匹配 6 孔挖洞石板 bedL = length+0.22, bedW = width+0.22）
    const geom = getTableGeometry(modeId);
    const bedL = t.length + 0.22;
    const bedW = t.width + 0.22;
    const toU = (x) => ((x + bedL / 2) / bedL) * W;
    const toV = (z) => ((z + bedW / 2) / bedW) * H;

    // 沿真實四條 K-55 庫邊鼻端內側烘培雙層懸空暗影溝（Cushion Undercut AO — 實體感大爆發！）
    const edgeShade = 30;
    const vTop = toV(-t.width / 2);
    const vBot = toV(t.width / 2);
    const uLeft = toU(-t.length / 2);
    const uRight = toU(t.length / 2);

    const topG = ctx.createLinearGradient(0, vTop, 0, vTop + edgeShade);
    topG.addColorStop(0, 'rgba(0,0,0,0.62)');
    topG.addColorStop(0.32, 'rgba(0,0,0,0.26)');
    topG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topG;
    ctx.fillRect(uLeft, vTop, uRight - uLeft, edgeShade);

    const botG = ctx.createLinearGradient(0, vBot, 0, vBot - edgeShade);
    botG.addColorStop(0, 'rgba(0,0,0,0.62)');
    botG.addColorStop(0.32, 'rgba(0,0,0,0.26)');
    botG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = botG;
    ctx.fillRect(uLeft, vBot - edgeShade, uRight - uLeft, edgeShade);

    const leftG = ctx.createLinearGradient(uLeft, 0, uLeft + edgeShade, 0);
    leftG.addColorStop(0, 'rgba(0,0,0,0.62)');
    leftG.addColorStop(0.32, 'rgba(0,0,0,0.26)');
    leftG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = leftG;
    ctx.fillRect(uLeft, vTop, edgeShade, vBot - vTop);

    const rightG = ctx.createLinearGradient(uRight, 0, uRight - edgeShade, 0);
    rightG.addColorStop(0, 'rgba(0,0,0,0.62)');
    rightG.addColorStop(0.32, 'rgba(0,0,0,0.26)');
    rightG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rightG;
    ctx.fillRect(uRight - edgeShade, vTop, edgeShade, vBot - vTop);

    // 置球點與開球區極輕微巧克白痕（自然使用痕跡）
    ctx.fillStyle = 'rgba(215, 235, 255, 0.035)';
    for (let i = 0; i < 45; i++) {
      const rx = toU(t.footSpotX) + (Math.random() - 0.5) * 90;
      const rz = toV(0) + (Math.random() - 0.5) * 90;
      ctx.beginPath();
      ctx.arc(rx, rz, 2 + Math.random() * 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.lineWidth = 2;

    // 開球線（Head String / Baulk Line）
    const hx = toU(t.headStringX);
    ctx.beginPath();
    ctx.moveTo(hx, toV(-t.width / 2));
    ctx.lineTo(hx, toV(t.width / 2));
    ctx.stroke();

    // 司諾克專屬 D 區半圓與彩球點位
    if (t.baulkD) {
      const rPxX = (t.baulkD.radius / bedL) * W;
      const rPxY = (t.baulkD.radius / bedW) * H;
      ctx.beginPath();
      ctx.ellipse(toU(t.baulkD.x), toV(0), rPxX, rPxY, 0, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();

      const spots = getSnookerSpots(modeId);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      for (const sp of Object.values(spots)) {
        ctx.beginPath();
        ctx.arc(toU(sp.x), toV(sp.z), 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 職業美式九球／中式黑八：黑底白芯賽用置球點貼紙（Foot Spot Sticker）＋中點＋開球點
      const fx = toU(t.footSpotX);
      const fy = toV(0);
      ctx.fillStyle = 'rgba(12, 14, 18, 0.88)';
      ctx.beginPath();
      ctx.arc(fx, fy, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(245, 245, 240, 0.92)';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (const px of [0, t.headStringX]) {
        ctx.beginPath();
        ctx.arc(toU(px), toV(0), 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6 個石板落球口真實深黑開孔與斜切石板袋沿陰影（Pocket Shelf Drop Shading）
    for (const p of geom.pockets) {
      const pu = toU(p.x);
      const pv = toV(p.z);
      const rx = (p.r / bedL) * W;
      const ry = (p.r / bedW) * H;
      const shelfGrad = ctx.createRadialGradient(pu, pv, rx * 0.62, pu, pv, rx * 1.28);
      shelfGrad.addColorStop(0, 'rgba(3, 4, 6, 0.96)');
      shelfGrad.addColorStop(0.74, 'rgba(3, 4, 6, 0.92)');
      shelfGrad.addColorStop(0.90, 'rgba(0, 0, 0, 0.45)');
      shelfGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shelfGrad;
      ctx.beginPath();
      ctx.ellipse(pu, pv, rx * 1.28, ry * 1.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  /**
   * 製作深蝕刻防過曝頂庫賽事銘牌貼圖（深黑古銅底＋精緻香檳金雕字，在電影泛光下依然字字銳利！）
   */
  createNameplateTexture(modeId) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    const isAmerican = modeId === 'nineball';

    const bg = ctx.createLinearGradient(0, 0, 512, 128);
    bg.addColorStop(0, '#161310');
    bg.addColorStop(0.5, '#251f19');
    bg.addColorStop(1, '#120f0d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);

    const goldInk = isAmerican ? '#d6dde6' : '#e6c26c';
    ctx.strokeStyle = goldInk;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 492, 108);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 18, 476, 92);

    ctx.fillStyle = goldInk;
    ctx.font = '800 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const title = isAmerican ? 'GOLD CROWN VI · PRO' : (modeId === 'eightball' ? 'XINGPAI · JOY 8-BALL' : 'RILEY ARISTOCRAT · WST');
    ctx.fillText(title, 256, 66);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 製作手縫車線牛皮袋口護擋貼圖（中式黑八／司諾克含精緻雙行米白車縫線；美式九球為霧黑微壓紋橡膠）
   */
  createStitchedLeatherTexture(isAmerican = false) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = isAmerican ? '#15171b' : '#311a11';
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,210,170,0.04)';
      ctx.fillRect(Math.random() * 256, Math.random() * 128, 3, 2);
    }
    if (!isAmerican) {
      // 手工鞍縫米白棉線雙行車縫線（Hand-Stitched Saddle Seam）
      ctx.strokeStyle = 'rgba(226, 212, 184, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      for (const y of [16, 112]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  /**
   * 製作真珠貝虹彩菱形瞄點貼圖（Mother-of-Pearl Iridescent Inlay）
   */
  createPearlSightTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 64, 64);
    g.addColorStop(0, '#f5efe2');
    g.addColorStop(0.38, '#d9ecea');
    g.addColorStop(0.68, '#f3e1e8');
    g.addColorStop(1, '#ece3ce');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 製作真實切線空間球呢織紋法線貼圖（Tangent-Space Worsted Nap Normal Map）
   */
  createFeltNormalTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(256, 256);
    const d = img.data;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const idx = (y * 256 + x) * 4;
        const weaveX = Math.sin(x * 1.4 + y * 0.35) * 14 + (Math.random() - 0.5) * 20;
        const weaveY = Math.cos(y * 1.8) * 18 + (Math.random() - 0.5) * 22;
        d[idx]     = Math.max(0, Math.min(255, Math.round(128 + weaveX)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + weaveY)));
        d[idx + 2] = 248;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 8);
    return tex;
  }

  /**
   * 製作司諾克／中式黑八專用透明白棉線編織網兜貼圖（Braided Cotton Pocket Net）
   */
  createPocketNetTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);

    // 菱形交叉編織棉繩（含微陰影立體繩結）
    const step = 32;
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? 'rgba(28, 22, 16, 0.55)' : '#e8dec8';
      ctx.lineWidth = pass === 0 ? 7 : 4.2;
      const off = pass === 0 ? 2 : 0;
      for (let i = -256; i <= 512; i += step) {
        ctx.beginPath();
        ctx.moveTo(i + off, 0);
        ctx.lineTo(i + 256 + off, 256);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(i + off, 0);
        ctx.lineTo(i - 256 + off, 256);
        ctx.stroke();
      }
    }

    // 交會處棉繩繩結點
    ctx.fillStyle = '#f2e8d4';
    for (let y = 0; y <= 256; y += step / 2) {
      for (let x = 0; x <= 256; x += step / 2) {
        if (((x + y) / (step / 2)) % 2 === 0) {
          ctx.beginPath();
          ctx.arc(x, y, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1.5);
    return tex;
  }

  /**
   * 製作建築感實木圍板（Apron）內嵌雕花線板與金屬螺栓飾蓋貼圖
   */
  createApronPanelTexture(baseHex = '#3a2216', isAmerican = false) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 256);

    // 水平深木紋
    for (let y = 0; y < 256; y += 2) {
      const wave = Math.sin(y * 0.11) * 0.5 + 0.5;
      ctx.fillStyle = wave > 0.5
        ? `rgba(255, 200, 145, ${(wave - 0.5) * 0.10})`
        : `rgba(0, 0, 0, ${(0.5 - wave) * 0.24})`;
      ctx.fillRect(0, y, 512, 2);
    }

    // 經典內凹實木框格線板（Recessed Cabinet Panel Molding）
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(26, 36, 460, 184);
    ctx.strokeStyle = 'rgba(255, 212, 165, 0.22)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 38, 456, 180);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.lineWidth = 6;
    ctx.strokeRect(42, 52, 428, 152);
    ctx.fillStyle = baseHex;
    ctx.fillRect(48, 58, 416, 140);

    // 職業賽台標誌性外露金屬庫邊螺栓飾蓋（Rail Bolt Caps）
    const boltColor = isAmerican ? '#c4cbd4' : '#d6a94e';
    for (const bx of [118, 256, 394]) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.arc(bx, 128, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = boltColor;
      ctx.beginPath();
      ctx.arc(bx, 128, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(bx - 2.5, 125.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /**
   * 製作高解析 1024×512 山形年輪實木紋理貼圖（Cathedral-Grain Rosewood / Mahogany + 細緻開孔木紋）
   */
  createRailWoodTexture(baseHex = '#3a2216') {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 1024, 512);

    // 多重諧波有機山形年輪木紋（告別死板直線條紋！）
    for (let y = 0; y < 512; y += 2) {
      const n1 = Math.sin(y * 0.055) * 0.5 + 0.5;
      const n2 = Math.sin(y * 0.19 + 1.3) * 0.5 + 0.5;
      const mix = n1 * 0.65 + n2 * 0.35;
      ctx.fillStyle = mix > 0.52
        ? `rgba(255, 198, 138, ${(mix - 0.52) * 0.16})`
        : `rgba(0, 0, 0, ${(0.52 - mix) * 0.28})`;
      ctx.fillRect(0, y, 1024, 2);
    }

    // 優雅彎曲山形木紋波峰（Cathedral Arch Rings）
    for (let i = 0; i < 110; i++) {
      const y0 = Math.random() * 512;
      const arch = (Math.random() - 0.5) * 44;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 206, 152, 0.085)' : 'rgba(10, 5, 2, 0.22)';
      ctx.lineWidth = 1 + Math.random() * 2.6;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.bezierCurveTo(320, y0 + arch, 680, y0 - arch * 0.7, 1024, y0);
      ctx.stroke();
    }

    // 細緻深色天然木導管毛孔（Fine Hardwood Pores）
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    for (let i = 0; i < 1200; i++) {
      ctx.fillRect(Math.random() * 1024, Math.random() * 512, 8 + Math.random() * 18, 1);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  createWoodFloorTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#18110e';
    ctx.fillRect(0, 0, 256, 256);

    // 頂級英式人字拼胡桃實木拼花地板（Herringbone Parquet）
    const step = 32;
    const tones = ['#261b14', '#1f1610', '#2c1f17', '#1b130e'];
    for (let y = -64; y < 320; y += step) {
      for (let x = -64; x < 320; x += step * 2) {
        const idx = Math.abs(Math.floor((x + y) / step)) % tones.length;
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = tones[idx];
        ctx.fillRect(1, 1, step * 2 - 2, step - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0.5, 0.5, step * 2 - 1, step - 1);
        ctx.fillStyle = 'rgba(255,205,150,0.035)';
        ctx.fillRect(2, 4, step * 2 - 4, 2);
        ctx.restore();

        ctx.save();
        ctx.translate(x + step, y + step / 2);
        ctx.fillStyle = tones[(idx + 1) % tones.length];
        ctx.fillRect(1, 1, step - 2, step * 2 - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0.5, 0.5, step - 1, step * 2 - 1);
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  createFloorBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, 256, 256);
    const step = 32;
    ctx.strokeStyle = '#202020';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }
    for (let x = 0; x < 256; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  createWoodBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const v = Math.round(128 + Math.sin(y * 0.22) * 26 + (Math.random() - 0.5) * 18);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, 256, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
  }

  createFeltBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6500; i++) {
      const v = 104 + Math.floor(Math.random() * 48);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 7);
    return tex;
  }

  createBrushedMetalRoughnessTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#484848';
    ctx.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y++) {
      const v = 45 + Math.floor(Math.random() * 55);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, 256, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  createLeatherBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const v = 85 + Math.floor(Math.random() * 80);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath();
      ctx.arc(Math.random() * 128, Math.random() * 128, 1.5 + Math.random() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    return tex;
  }

  /**
   * 製作球體底部的自然柔邊接觸陰影貼圖（取代生硬黑圓片）
   */
  createSoftShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    g.addColorStop(0.48, 'rgba(0, 0, 0, 0.36)');
    g.addColorStop(0.82, 'rgba(0, 0, 0, 0.08)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  /**
   * 製作單顆球體的職業錦標賽級高清貼圖（象牙白樹脂底色、Aramith 雙環號碼圓框、Pro-Cup 六紅點母球）
   */
  getBallTexture(ball) {
    const cueStyle = ball.kind === 'cue' ? this.cueBallStyle : '';
    const key = `${ball.kind}-${ball.number ?? 'x'}-${ball.color}-${ball.stripe ? 1 : 0}-${cueStyle}`;
    if (this.ballTextureCache.has(key)) return this.ballTextureCache.get(key);

    const W = 1024;
    const H = 512;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    const ivory = '#f3ece0'; // 真實酚醛樹脂溫潤象牙白（非死白）

    if (ball.kind === 'cue') {
      ctx.fillStyle = ivory;
      ctx.fillRect(0, 0, W, H);

      // 極輕微樹脂珠光層次
      const sheen = ctx.createLinearGradient(0, 0, 0, H);
      sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
      sheen.addColorStop(0.5, 'rgba(240,230,210,0.0)');
      sheen.addColorStop(1, 'rgba(180,168,148,0.12)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, W, H);

      // Aramith Pro-Cup 職業電視轉播「六紅點母球」（可於衣櫃自由切換六紅點／純象牙白！）
      if (this.cueBallStyle !== 'classic') {
        ctx.fillStyle = '#c41e25';
        const dots = [
          [W * 0.25, H * 0.5], [W * 0.75, H * 0.5],
          [W * 0.5, H * 0.5],  [W * 0.0, H * 0.5],
          [W * 0.5, H * 0.16], [W * 0.5, H * 0.84]
        ];
        for (const [dx, dy] of dots) {
          ctx.beginPath();
          ctx.arc(dx, dy, 22, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (ball.kind === 'pool') {
      if (ball.stripe) {
        ctx.fillStyle = ivory;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = ball.color;
        ctx.fillRect(0, H * 0.23, W, H * 0.54);
        // 條紋邊緣極細陰影線增加立體烤漆層次
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(0, H * 0.23, W, 3);
        ctx.fillRect(0, H * 0.77 - 3, W, 3);
      } else {
        ctx.fillStyle = ball.color;
        ctx.fillRect(0, 0, W, H);
      }

      // 雙面 Aramith 經典象牙圓框＋細黑外圈＋清晰號碼
      for (const cx of [W * 0.25, W * 0.75]) {
        ctx.fillStyle = ivory;
        ctx.beginPath();
        ctx.arc(cx, H * 0.5, 84, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(18, 20, 24, 0.42)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, H * 0.5, 80, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#101216';
        ctx.font = '800 92px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(ball.number), cx, H * 0.515);

        if (ball.number === 6 || ball.number === 9) {
          ctx.fillRect(cx - 26, H * 0.5 + 45, 52, 7);
        }
      }
    } else {
      // 司諾克職業賽球：高飽和鏡面深色樹脂感
      ctx.fillStyle = ball.color;
      ctx.fillRect(0, 0, W, H);
      const subtle = ctx.createLinearGradient(0, 0, 0, H);
      subtle.addColorStop(0, 'rgba(255,255,255,0.08)');
      subtle.addColorStop(0.5, 'rgba(255,255,255,0)');
      subtle.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = subtle;
      ctx.fillRect(0, 0, W, H);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.ballTextureCache.set(key, tex);
    return tex;
  }

  /**
   * 製作程序化前節木紋／梣木箭紋／3K 碳纖維編織貼圖
   */
  createShaftTexture(skinId, skin) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = skin.shaftColor;
    ctx.fillRect(0, 0, 512, 128);

    if (skinId === 'carbon') {
      // 3K 斜紋編織碳纖維黑科技紋理
      for (let y = 0; y < 128; y += 6) {
        for (let x = 0; x < 512; x += 10) {
          const shift = ((y / 6) % 2) * 5;
          ctx.fillStyle = ((x + y) % 12 === 0) ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.35)';
          ctx.fillRect(x + shift, y, 5, 4);
        }
      }
    } else if (skinId === 'snooker') {
      // 英式司諾克頂級手工梣木箭頭年輪紋（Ash Chevrons）
      ctx.strokeStyle = 'rgba(92, 56, 28, 0.28)';
      ctx.lineWidth = 2.2;
      for (let x = 16; x < 512; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x + 18, 0);
        ctx.lineTo(x, 64);
        ctx.lineTo(x + 18, 128);
        ctx.stroke();
      }
    } else {
      // 加拿大鳥眼硬楓木細緻縱向木紋與細膩鳥眼斑點
      for (let y = 0; y < 128; y += 3) {
        ctx.fillStyle = y % 6 === 0 ? 'rgba(130, 82, 36, 0.08)' : 'rgba(255, 240, 215, 0.06)';
        ctx.fillRect(0, y, 512, 2);
      }
      ctx.fillStyle = 'rgba(110, 68, 28, 0.14)';
      for (let i = 0; i < 36; i++) {
        ctx.beginPath();
        ctx.ellipse(Math.random() * 512, Math.random() * 128, 4.5, 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  createLinenWrapBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 256, 64);
    for (let x = 0; x < 256; x += 3) {
      ctx.fillStyle = x % 6 === 0 ? '#b8b8b8' : '#404040';
      ctx.fillRect(x, 0, 1.5, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    return tex;
  }

  /**
   * 製作手工鑲嵌四叉工藝球桿後把貼圖（含母貝菱形鑲嵌、雙銀環與細緻亞麻握把）
   */
  createCueButtTexture(skin) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = skin.buttColor;
    ctx.fillRect(0, 0, 512, 128);

    // 纏線握把紋理（中段）
    ctx.fillStyle = skin.wrapColor;
    ctx.fillRect(156, 0, 204, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 156; x < 360; x += 3) {
      ctx.fillRect(x, 0, 1, 128);
    }

    // 四角經典手工尖叉鑲嵌（4-Point Splice Inlays + 珍珠母貝菱形點綴）
    for (let i = 0; i < 4; i++) {
      const yMid = 16 + i * 32;
      ctx.fillStyle = skin.inlayColor;
      ctx.beginPath();
      ctx.moveTo(154, yMid - 8.5);
      ctx.lineTo(30, yMid);
      ctx.lineTo(154, yMid + 8.5);
      ctx.closePath();
      ctx.fill();

      // 內嵌亮白珍珠母貝菱形（Mother-of-Pearl Diamond）
      ctx.fillStyle = '#f8f4ea';
      ctx.beginPath();
      ctx.moveTo(96, yMid - 4);
      ctx.lineTo(108, yMid);
      ctx.lineTo(96, yMid + 4);
      ctx.lineTo(84, yMid);
      ctx.closePath();
      ctx.fill();

      // 尾部袖套對應母貝菱形
      ctx.beginPath();
      ctx.moveTo(415, yMid - 5);
      ctx.lineTo(430, yMid);
      ctx.lineTo(415, yMid + 5);
      ctx.lineTo(400, yMid);
      ctx.closePath();
      ctx.fill();
    }

    // 棋盤格手工銀金飾環（Railroad Rings）
    for (const rx of [146, 360, 464]) {
      ctx.fillStyle = skin.inlayColor;
      ctx.fillRect(rx, 0, 9, 128);
      ctx.fillStyle = '#141210';
      for (let y = 0; y < 128; y += 16) {
        ctx.fillRect(rx + 2, y, 5, 8);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 建造 11 件手工訂製級 3D 球桿（藍巧克冠、多層 Kamui 皮頭、倒角先角、紋理前節、雙棋盤接牙環、四叉母貝鑲嵌後把與凹凸亞麻握把！）
   */
  buildCueStick(skinId = 'classic') {
    if (this.cueGroup) {
      this.overlayGroup.remove(this.cueGroup);
    }
    this.cueSkinId = CUE_SKINS[skinId] ? skinId : 'classic';
    const skin = CUE_SKINS[this.cueSkinId];
    const group = new THREE.Group();
    const cueLen = 1.46;

    // 1. 精細前節（鳥眼楓木／3K 碳纖維黑科技／英式箭紋梣木）
    const shaftTex = this.createShaftTexture(this.cueSkinId, skin);
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0060, 0.0106, cueLen * 0.58, 22),
      new THREE.MeshPhysicalMaterial({
        map: shaftTex,
        roughness: this.cueSkinId === 'carbon' ? 0.24 : 0.20,
        metalness: skin.metalness,
        clearcoat: this.cueSkinId === 'carbon' ? 0.42 : 0.78
      })
    );
    shaft.rotation.z = -Math.PI / 2;
    shaft.position.x = -(cueLen * 0.29 + 0.017);
    shaft.castShadow = true;
    group.add(shaft);

    // 2. 四叉母貝鑲嵌工藝後把與凹凸亞麻握把（第一人稱貼庫高架桿時自動淡出）
    const buttTex = this.createCueButtTexture(skin);
    const wrapBump = this.createLinenWrapBumpTexture();
    const buttMat = new THREE.MeshPhysicalMaterial({
      map: buttTex,
      bumpMap: wrapBump,
      bumpScale: 0.0014,
      roughness: 0.26,
      metalness: skin.metalness,
      clearcoat: 0.72,
      transparent: true,
      opacity: 1
    });
    const butt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0106, 0.0156, cueLen * 0.42, 22),
      buttMat
    );
    butt.rotation.z = -Math.PI / 2;
    butt.position.x = -(cueLen * 0.79 + 0.017);
    butt.castShadow = true;
    group.add(butt);

    // 3. 中輪拉絲金屬接牙環 ＋ 兩側精緻細銀飾環
    const ringMat = new THREE.MeshStandardMaterial({
      color: skin.inlayColor,
      metalness: 0.90,
      roughness: 0.20,
      transparent: true,
      opacity: 1
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: '#18181b',
      metalness: 0.35,
      roughness: 0.28,
      transparent: true,
      opacity: 1
    });
    const jointX = -(cueLen * 0.58 + 0.017);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0110, 0.0112, 0.020, 20), ringMat);
    ring.rotation.z = -Math.PI / 2;
    ring.position.x = jointX;
    group.add(ring);

    for (const off of [-0.014, 0.014]) {
      const subRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0113, 0.0113, 0.006, 20), collarMat);
      subRing.rotation.z = -Math.PI / 2;
      subRing.position.x = jointX + off;
      group.add(subRing);
    }

    // 4. 尾部象牙白底套＋斜切橡膠防撞尾墊
    const buttCapMat = new THREE.MeshPhysicalMaterial({
      color: '#f2eadb', roughness: 0.18, clearcoat: 0.85, transparent: true, opacity: 1
    });
    const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0154, 0.0157, 0.024, 18), buttCapMat);
    buttCap.rotation.z = -Math.PI / 2;
    buttCap.position.x = -(cueLen + 0.006);
    group.add(buttCap);

    const bumper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0155, 0.0132, 0.018, 18),
      new THREE.MeshStandardMaterial({ color: '#111214', roughness: 0.9, transparent: true, opacity: 1 })
    );
    bumper.rotation.z = -Math.PI / 2;
    bumper.position.x = -(cueLen + 0.025);
    group.add(bumper);

    this.cueButtMaterials = [buttMat, ringMat, collarMat, buttCapMat, bumper.material];

    // 5. 象牙／純黃銅倒角先角 ＋ Kamui 多層真皮皮頭 ＋ 頂端弧面藍巧克冠
    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0059, 0.0060, 0.016, 16),
      new THREE.MeshPhysicalMaterial({
        color: skin.ferruleColor,
        roughness: 0.18,
        metalness: this.cueSkinId === 'snooker' ? 0.85 : 0.06,
        clearcoat: 0.8
      })
    );
    ferrule.rotation.z = -Math.PI / 2;
    ferrule.position.x = -0.012;
    group.add(ferrule);

    const leatherTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0057, 0.0059, 0.0045, 16),
      new THREE.MeshStandardMaterial({ color: '#472a1d', roughness: 0.78 })
    );
    leatherTip.rotation.z = -Math.PI / 2;
    leatherTip.position.x = -0.003;
    group.add(leatherTip);

    const chalkCrown = new THREE.Mesh(
      new THREE.SphereGeometry(0.0056, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: '#2b78c7', roughness: 0.92 })
    );
    chalkCrown.rotation.z = -Math.PI / 2;
    chalkCrown.scale.set(0.45, 1, 1);
    chalkCrown.position.x = -0.001;
    group.add(chalkCrown);

    this.cueGroup = group;
    this.overlayGroup.add(group);
  }

  setCueSkin(skinId) {
    if (!CUE_SKINS[skinId] || this.cueSkinId === skinId) return;
    this.buildCueStick(skinId);
  }

  /**
   * 建造簡潔俐落且精準的瞄準輔助線（乾淨白色瞄準線、立體薄透幽靈環＋接觸點、目標球分離線與高低桿彎曲走位弧線）
   */
  buildAimHelpers() {
    const makeLine = (color, opacity = 0.85) => {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      return new THREE.Line(geo, mat);
    };

    const mainLine = makeLine('#ffffff', 0.80);
    const targetLine = makeLine('#45e6a8', 0.88);
    const deflectLine = makeLine('#ffd166', 0.68);

    const ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(0.0235, 0.0285, 36),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72, side: THREE.DoubleSide })
    );
    ghostRing.rotation.x = -Math.PI / 2;

    const contactDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.0052, 16),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.90, side: THREE.DoubleSide })
    );
    contactDot.rotation.x = -Math.PI / 2;
    contactDot.visible = false;

    this.aimObjects = { mainLine, targetLine, deflectLine, ghostRing, contactDot };
    this.overlayGroup.add(mainLine, targetLine, deflectLine, ghostRing, contactDot);

    // 中式黑八指定袋口（Call Pocket）發光金色信標環
    this.calledPocketRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.008, 10, 28),
      new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.9 })
    );
    this.calledPocketRing.rotation.x = Math.PI / 2;
    this.calledPocketRing.visible = false;
    this.overlayGroup.add(this.calledPocketRing);
  }

  /**
   * 🔬 3D 賽事鷹眼軌跡覆層（純手動按鈕開關，絕不自動彈出！展示上一桿母球走位弧線、第一顆目標球軌跡、撞擊點與吃庫反彈標記）
   */
  buildHawkEyeGroup() {
    this.hawkEyeGroup = new THREE.Group();
    this.hawkEyeGroup.visible = false;
    this.hawkEyeVisible = false;
    this.hawkEyeData = null;
    this.overlayGroup.add(this.hawkEyeGroup);
  }

  clearHawkEyeMeshes() {
    if (!this.hawkEyeGroup) return;
    while (this.hawkEyeGroup.children.length > 0) {
      const child = this.hawkEyeGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
  }

  setHawkEyeData(data) {
    this.hawkEyeData = data || null;
    this.clearHawkEyeMeshes();
    if (!data || !Array.isArray(data.cuePath) || data.cuePath.length < 2) {
      this.hawkEyeGroup.visible = false;
      return;
    }

    const baseY = TABLE_SURFACE_Y + 0.022;
    const addPathRibbon = (pts, colorHex, yOff = 0, radius = 0.0052) => {
      if (!pts || pts.length < 2) return;
      const vecs = [];
      for (const p of pts) {
        const v = new THREE.Vector3(p.x, baseY + yOff, p.z);
        if (vecs.length === 0 || vecs[vecs.length - 1].distanceToSquared(v) > 1e-6) {
          vecs.push(v);
        }
      }
      if (vecs.length < 2) return;
      const curve = new THREE.CatmullRomCurve3(vecs, false, 'centripetal', 0.12);
      const segs = Math.max(8, Math.min(180, vecs.length * 2));
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, segs, radius, 8, false),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.90 })
      );
      this.hawkEyeGroup.add(tube);

      // 起點與終點發光環
      const endV = vecs[vecs.length - 1];
      const endRing = new THREE.Mesh(
        new THREE.RingGeometry(0.015, 0.024, 24),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
      );
      endRing.rotation.x = -Math.PI / 2;
      endRing.position.set(endV.x, TABLE_SURFACE_Y + 0.008, endV.z);
      this.hawkEyeGroup.add(endRing);
    };

    // 母球走位軌跡（亮水藍）
    addPathRibbon(data.cuePath, '#38bdf8', 0.004, 0.0052);

    // 第一顆撞擊目標球軌跡（賽事暖金）
    if (Array.isArray(data.objPath) && data.objPath.length >= 2) {
      addPathRibbon(data.objPath, '#fbbf24', 0.008, 0.0052);
    }

    // 第一撞擊點雙層純白光環
    if (data.contactPoint) {
      const cp = new THREE.Mesh(
        new THREE.RingGeometry(0.018, 0.032, 28),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, side: THREE.DoubleSide })
      );
      cp.rotation.x = -Math.PI / 2;
      cp.position.set(data.contactPoint.x, TABLE_SURFACE_Y + 0.012, data.contactPoint.z);
      this.hawkEyeGroup.add(cp);
    }

    // 吃庫反彈鑽石節點（翠綠／琥珀標記）
    if (Array.isArray(data.cushions)) {
      for (const c of data.cushions) {
        const mark = new THREE.Mesh(
          new THREE.CircleGeometry(0.018, 4),
          new THREE.MeshBasicMaterial({ color: c.isCue ? '#34d399' : '#f59e0b', transparent: true, opacity: 0.92, side: THREE.DoubleSide })
        );
        mark.rotation.x = -Math.PI / 2;
        mark.position.set(c.x, TABLE_SURFACE_Y + 0.013, c.z);
        this.hawkEyeGroup.add(mark);
      }
    }

    this.hawkEyeGroup.visible = Boolean(this.hawkEyeVisible);
  }

  setHawkEyeVisible(visible) {
    this.hawkEyeVisible = Boolean(visible);
    if (this.hawkEyeGroup) {
      this.hawkEyeGroup.visible = Boolean(
        this.hawkEyeVisible && this.hawkEyeData && this.hawkEyeData.cuePath?.length >= 2
      );
    }
  }

  /**
   * 清空懸掛於中式黑八／司諾克白棉編織網兜內的靜置進球
   */
  clearPocketNetBalls() {
    for (const item of this.pocketNetMeshes.values()) {
      this.pocketNetBallsGroup.remove(item.mesh);
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
    }
    this.pocketNetMeshes.clear();
  }

  /**
   * 同步球桌可視進球：
   * - 美式九號球：進袋彩球會一顆顆整齊排在底庫下方的「可視回球集球槽（Ball Return Tray）」裡！
   * - 中式黑八／司諾克：進袋彩球會真實靜置於各袋口的「透明白棉線編織網兜」底部！
   */
  syncPocketNetBalls(balls) {
    if (!this.modeId) return;
    const geom = getTableGeometry(this.modeId);
    const t = geom.table;
    const R = t.ballRadius;
    const isAmerican = this.modeId === 'nineball';

    const pocketBuckets = new Map();
    const returnedList = [];
    const validIds = new Set();

    for (const b of balls) {
      if (!b.pocketed || b.id === 0) continue;
      const liveEntry = this.ballMeshes.get(b.id);
      if (liveEntry?.dropAnim?.active) continue; // 等進洞墜落動畫播完再安放
      validIds.add(b.id);
      if (isAmerican) {
        returnedList.push(b);
      } else if (b.pocketId) {
        if (!pocketBuckets.has(b.pocketId)) pocketBuckets.set(b.pocketId, []);
        pocketBuckets.get(b.pocketId).push(b);
      }
    }

    // 移除已被復位（司諾克彩球回位、犯規 9 號復位或新開局）的球
    for (const [id, item] of this.pocketNetMeshes.entries()) {
      if (!validIds.has(id)) {
        this.pocketNetBallsGroup.remove(item.mesh);
        item.mesh.geometry.dispose();
        item.mesh.material.dispose();
        this.pocketNetMeshes.delete(id);
      }
    }

    const ensureMesh = (b) => {
      let item = this.pocketNetMeshes.get(b.id);
      if (!item) {
        const tex = this.getBallTexture(b);
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(R * 0.96, 20, 16),
          new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.12, clearcoat: 0.92 })
        );
        this.pocketNetBallsGroup.add(mesh);
        item = { mesh, pocketId: b.pocketId || 'tray' };
        this.pocketNetMeshes.set(b.id, item);
      }
      return item.mesh;
    };

    if (isAmerican) {
      // 美式九號球底庫可視回球集球槽：橫向整齊排列（每顆球號碼清晰朝外！）
      const borderW = 0.156;
      const apronL = (t.length + borderW * 2) - 0.076;
      const apronBottomY = TABLE_SURFACE_Y - 0.034 - 0.185;
      const trayX = apronL / 2 + 0.068;
      const trayY = apronBottomY + 0.028 + R;
      returnedList.sort((a, b) => a.id - b.id);
      returnedList.slice(0, 9).forEach((b, idx) => {
        const mesh = ensureMesh(b);
        const z = -0.22 + idx * (R * 1.94);
        mesh.position.set(trayX, trayY, z);
      });
      return;
    }

    // 中式黑八／司諾克：各袋內進球依序整齊堆疊在透明棉線網兜底部
    for (const [pocketId, list] of pocketBuckets.entries()) {
      const pk = geom.pockets.find(p => p.id === pocketId);
      if (!pk) continue;
      list.slice(0, 6).forEach((b, idx) => {
        const mesh = ensureMesh(b);
        const layer = Math.floor(idx / 3);
        const slot = idx % 3;
        const spreadR = list.length === 1 ? 0 : R * 0.72;
        const ang = (slot / 3) * Math.PI * 2 + layer * 1.05;
        mesh.position.set(
          pk.x + Math.cos(ang) * spreadR,
          TABLE_SURFACE_Y - 0.298 + layer * (R * 1.48),
          pk.z + Math.sin(ang) * spreadR
        );
      });
    }
  }

  /**
   * 進袋瞬間在袋口綻放一圈低調暖金色微光漣漪（強化進球爽感，不刺眼不搶戲！）
   */
  spawnPocketGlow(x, z) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.036, 0.056, 28),
      new THREE.MeshBasicMaterial({
        color: '#f7d37c',
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, TABLE_SURFACE_Y + 0.005, z);
    this.fxGroup.add(ring);
    this.pocketGlowList.push({ mesh: ring, t: 0, life: 0.55 });
  }

  /**
   * 強力開球或低桿拉桿時，在球呢表面留下極寫實的淡白色巧克摩擦燒痕（Burn Mark，12 秒自然淡去）
   */
  spawnBurnMark(x, z, angle, power = 0.75) {
    if (this.burnMarkList.length >= 10) {
      const oldest = this.burnMarkList.shift();
      this.fxGroup.remove(oldest.mesh);
      oldest.mesh.geometry.dispose();
      oldest.mesh.material.dispose();
    }
    const len = 0.045 + power * 0.065;
    const mark = new THREE.Mesh(
      new THREE.PlaneGeometry(len, 0.018),
      new THREE.MeshBasicMaterial({
        color: '#e5f2ff',
        transparent: true,
        opacity: 0.16 + power * 0.12,
        depthWrite: false
      })
    );
    mark.rotation.x = -Math.PI / 2;
    mark.rotation.z = -angle;
    mark.position.set(x + Math.cos(angle) * (len * 0.35), TABLE_SURFACE_Y + 0.0014, z + Math.sin(angle) * (len * 0.35));
    this.fxGroup.add(mark);
    this.burnMarkList.push({ mesh: mark, t: 0, life: 12.0, baseOp: mark.material.opacity });
  }

  /**
   * 高速撞球接觸點極微高光閃點（強化清脆瓷球爆發打擊感！）
   */
  spawnImpactSpark(x, z, intensity = 2.0) {
    const size = Math.min(0.032, 0.014 + intensity * 0.004);
    const spark = new THREE.Mesh(
      new THREE.CircleGeometry(size, 14),
      new THREE.MeshBasicMaterial({
        color: '#fff6de',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    spark.rotation.x = -Math.PI / 2;
    spark.position.set(x, TABLE_SURFACE_Y + 0.030, z);
    this.fxGroup.add(spark);
    this.impactSparkList.push({ mesh: spark, t: 0, life: 0.14 });
  }

  setCalledPocket(pocketId) {
    this.calledPocketId = pocketId || null;
  }

  /**
   * 啟動精彩進球 0.4× 慢動作電影特寫重播！
   */
  startReplay(replayData, onEnd = null) {
    if (!replayData?.frames || replayData.frames.length < 4) return;
    this.replay = {
      active: true,
      data: replayData,
      cursor: 0,
      onEnd
    };
  }

  stopReplay() {
    if (!this.replay.active) return;
    const cb = this.replay.onEnd;
    this.replay = { active: false, data: null, cursor: 0, onEnd: null };
    // 立即還原真實球局最終位置
    if (this.latestBalls.length > 0) {
      this.syncBalls(this.latestBalls, this.modeId, true);
    }
    if (typeof cb === 'function') cb();
  }

  /**
   * 出桿瞬間噴出細緻真實巧克粉塵微粒（高力道開球／跳球時更有質感！）
   */
  spawnChalkDust(x, y, z, angle, power = 0.5) {
    const count = Math.round(7 + power * 11);
    const geo = new THREE.SphereGeometry(0.0042, 6, 6);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? '#bae6fd' : '#e2f1ff',
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      });
      const p = new THREE.Mesh(geo, mat);
      p.position.set(x, y, z);
      const spread = (Math.random() - 0.5) * 1.4;
      const spd = (0.12 + Math.random() * 0.35) * (0.5 + power);
      this.fxGroup.add(p);
      this.dustParticles.push({
        mesh: p,
        vx: Math.cos(angle + spread) * spd,
        vy: 0.08 + Math.random() * 0.28,
        vz: Math.sin(angle + spread) * spd,
        t: 0,
        life: 0.45 + Math.random() * 0.35
      });
    }
  }

  /**
   * 重建自由球擺放高亮區域與預覽母球
   */
  rebuildPlacementOverlay() {
    if (this.placementMesh) {
      this.overlayGroup.remove(this.placementMesh);
      this.placementMesh.geometry.dispose();
    }
    if (this.ghostCueMesh) {
      this.overlayGroup.remove(this.ghostCueMesh);
    }

    const mode = GAME_MODES[this.modeId];
    const t = mode.table;
    const R = t.ballRadius;

    // 預設以平面建立，依 restriction 動態調整形狀
    this.placementMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide
      })
    );
    this.placementMesh.rotation.x = -Math.PI / 2;
    this.placementMesh.position.y = TABLE_SURFACE_Y + 0.0025;
    this.placementMesh.visible = false;
    this.overlayGroup.add(this.placementMesh);

    this.ghostCueMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R, 24, 18),
      new THREE.MeshStandardMaterial({
        color: '#67e8f9',
        transparent: true,
        opacity: 0.65,
        roughness: 0.2
      })
    );
    this.ghostCueMesh.visible = false;
    this.overlayGroup.add(this.ghostCueMesh);
  }

  updatePlacementZoneGeometry(restriction) {
    if (!this.placementMesh || !this.modeId) return;
    const t = GAME_MODES[this.modeId].table;
    const halfL = t.length / 2;
    const halfW = t.width / 2;

    this.placementMesh.geometry.dispose();
    if (restriction === 'dzone' && t.baulkD) {
      // D 區半圓
      const shape = new THREE.Shape();
      shape.absarc(0, 0, t.baulkD.radius, Math.PI * 0.5, Math.PI * 1.5, false);
      shape.closePath();
      this.placementMesh.geometry = new THREE.ShapeGeometry(shape, 36);
      this.placementMesh.position.set(t.baulkD.x, TABLE_SURFACE_Y + 0.003, 0);
    } else if (restriction === 'kitchen') {
      const w = t.headStringX - (-halfL);
      this.placementMesh.geometry = new THREE.PlaneGeometry(w, t.width - 0.02);
      this.placementMesh.position.set(-halfL + w / 2, TABLE_SURFACE_Y + 0.003, 0);
    } else {
      this.placementMesh.geometry = new THREE.PlaneGeometry(t.length - 0.02, t.width - 0.02);
      this.placementMesh.position.set(0, TABLE_SURFACE_Y + 0.003, 0);
    }
  }

  /**
   * 同步完整球組狀態（開局或切換模式時會自動建立對應網格）
   */
  syncBalls(balls, modeId, snapImmediate = false) {
    if (modeId && modeId !== this.modeId) {
      this.buildTable(modeId);
      // 清除舊球體網格
      for (const entry of this.ballMeshes.values()) {
        this.ballsGroup.remove(entry.mesh);
        this.ballsGroup.remove(entry.shadow);
      }
      this.ballMeshes.clear();
    }

    const R = GAME_MODES[this.modeId].table.ballRadius;
    this.latestBalls = balls;

    // 清除不在列表中的舊球
    const activeIds = new Set(balls.map(b => b.id));
    for (const [id, entry] of this.ballMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.ballsGroup.remove(entry.mesh);
        this.ballsGroup.remove(entry.shadow);
        this.ballMeshes.delete(id);
      }
    }

    for (const b of balls) {
      let entry = this.ballMeshes.get(b.id);
      if (!entry) {
        const tex = this.getBallTexture(b);
        // 職業酚醛樹脂材質（真實折射率 IOR 1.56＋鏡面清漆＋環境燈箱反射）
        const mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.075,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          ior: 1.56,
          reflectivity: 0.96,
          envMapIntensity: 1.55
        });
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 30), mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // 柔邊漸層接觸陰影貼片（讓球體穩穩貼合球呢並帶出立體深度）
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(R * 2.65, R * 2.65),
          new THREE.MeshBasicMaterial({
            map: this.ballShadowTexture,
            transparent: true,
            depthWrite: false
          })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = TABLE_SURFACE_Y + 0.0012;

        this.ballsGroup.add(mesh, shadow);
        entry = {
          mesh,
          shadow,
          radius: R,
          targetX: b.x,
          targetY: b.y || 0,
          targetZ: b.z,
          currentY: b.y || 0,
          vx: 0,
          vz: 0,
          ux: 0,
          uz: 0,
          wz: 0,
          pocketed: b.pocketed
        };
        mesh.position.set(b.x, TABLE_SURFACE_Y + R + (b.y || 0), b.z);
        shadow.position.set(b.x, TABLE_SURFACE_Y + 0.0012, b.z);
        this.ballMeshes.set(b.id, entry);
      }

      const wasPocketed = entry.pocketed;
      const prevVx = entry.vx;
      const prevVz = entry.vz;

      entry.targetX = b.x;
      entry.targetY = b.y || 0;
      entry.targetZ = b.z;
      entry.vx = b.vx || 0;
      entry.vz = b.vz || 0;
      entry.ux = b.ux ?? (b.vx || 0);
      entry.uz = b.uz ?? (b.vz || 0);
      entry.wz = b.wz || 0;
      entry.pocketed = Boolean(b.pocketed);

      // 當這顆球剛從「在檯面上」轉為「進袋」時，保留它進袋瞬間的真實滾動動量，
      // 啟動流暢的「越過袋沿滾進洞心 → 輕碰真皮袋壁 → 重力弧線墜落洞底」3D 進球動畫！
      if (!wasPocketed && entry.pocketed && !snapImmediate) {
        const geom = getTableGeometry(this.modeId);
        const pk = geom.pockets.find(p => p.id === b.pocketId) || geom.pockets.reduce((best, p) => {
          const d = Math.hypot(p.x - b.x, p.z - b.z);
          return d < best.d ? { d, p } : best;
        }, { d: Infinity, p: geom.pockets[0] }).p;
        const holeR = (pk.type === 'corner' ? geom.table.cornerCaptureR : geom.table.sideCaptureR) * 0.94;
        const maxStartR = holeR + R * 0.85;
        let sx = entry.mesh.position.x;
        let sz = entry.mesh.position.z;
        const initDx = sx - pk.x;
        const initDz = sz - pk.z;
        const initDist = Math.hypot(initDx, initDz);
        if (initDist > maxStartR) {
          sx = pk.x + (initDx / initDist) * maxStartR;
          sz = pk.z + (initDz / initDist) * maxStartR;
          entry.mesh.position.x = sx;
          entry.mesh.position.z = sz;
        }

        const dxToP = pk.x - sx;
        const dzToP = pk.z - sz;
        const distToP = Math.hypot(dxToP, dzToP) || 0.001;
        const toPx = dxToP / distToP;
        const toPz = dzToP / distToP;

        // 限制進洞初速上限並引導對準袋心，高速強力進球也絕不會飛出袋口外！
        const inSpd = Math.hypot(prevVx, prevVz);
        const clampedSpd = Math.max(0.58, Math.min(1.85, inSpd));
        let dirX = toPx;
        let dirZ = toPz;
        if (inSpd > 0.20) {
          // 融合 45% 原本入射動量與 55% 袋心方向，保留自然入袋切角且保證必入洞井
          const bx = (prevVx / inSpd) * 0.45 + toPx * 0.55;
          const bz = (prevVz / inSpd) * 0.45 + toPz * 0.55;
          const bLen = Math.hypot(bx, bz) || 1;
          dirX = bx / bLen;
          dirZ = bz / bLen;
        }
        entry.dropAnim = {
          active: true,
          enteredHole: initDist <= holeR * 0.92,
          t: 0,
          pocketX: pk.x,
          pocketZ: pk.z,
          holeR,
          vx: dirX * clampedSpd,
          vy: 0,
          vz: dirZ * clampedSpd
        };
      } else if (!entry.pocketed) {
        entry.dropAnim = null;
      }

      if (snapImmediate) {
        if (entry.pocketed && entry.dropAnim?.active) {
          // 讓正在進袋下墜的球完整播完滾進洞底動畫，不被回合結算瞬間打斷消失！
        } else {
          entry.dropAnim = null;
          entry.currentY = b.y || 0;
          entry.mesh.position.set(b.x, TABLE_SURFACE_Y + R + entry.currentY, b.z);
          entry.shadow.position.set(b.x, TABLE_SURFACE_Y + 0.0012, b.z);
          entry.mesh.visible = !b.pocketed;
          entry.shadow.visible = !b.pocketed;
        }
      }
    }
    if (snapImmediate) {
      this.syncPocketNetBalls(balls);
    }
  }

  /**
   * 觸發球桿向前衝擊母球的出桿動畫（同步噴巧克霧、強桿桌布燒痕與選手出桿隨揮動作）
   */
  triggerCueStrike(angle, power, shooterId = null, elevation = 0, spinY = 0) {
    const cue = this.latestBalls.find(b => b.id === 0);
    if (!cue) return;
    const elev = Math.max(this.currentCueElev || 0.085, (elevation || 0) * 1.12);
    const R = GAME_MODES[this.modeId]?.table?.ballRadius || 0.028575;
    this.cueStrikeAnim = {
      active: true,
      t: 0,
      startPull: 0.04 + power * 0.36,
      angle,
      x: cue.x,
      z: cue.z,
      elev
    };
    // 擊球瞬間噴出細膩巧克粉霧，強開球或強低桿在球呢留下一抹自然白色燒痕！
    this.spawnChalkDust(cue.x, TABLE_SURFACE_Y + R, cue.z, angle, power);
    if (power > 0.62 || (spinY < -0.50 && power > 0.42)) {
      this.spawnBurnMark(cue.x, cue.z, angle, power);
    }
    if (shooterId) {
      const cosE = Math.cos(elev);
      const dir = new THREE.Vector3(Math.cos(angle) * cosE, -Math.sin(elev), Math.sin(angle) * cosE).normalize();
      const tipPos = new THREE.Vector3(cue.x, TABLE_SURFACE_Y + R, cue.z);
      this.avatarManager.triggerShooterFollowThrough(shooterId, { tipPos, dir });
    }
  }

  /**
   * 動態計算球桿架桿仰角：確保球桿後節一律高於木質桌框，絕不穿模進桌子或庫邊
   */
  computeCueElevation(cueX, cueZ, angle, R, spinY = 0) {
    const mode = GAME_MODES[this.modeId];
    if (!mode) return 0.085;
    const halfL = mode.table.length / 2;
    const halfW = mode.table.width / 2;

    // 沿球桿後方方向 (-cos, -sin) 計算母球到最近庫邊的水平距離
    const bx = -Math.cos(angle);
    const bz = -Math.sin(angle);
    let dCushion = Infinity;
    if (bx > 1e-5) dCushion = Math.min(dCushion, (halfL - cueX) / bx);
    if (bx < -1e-5) dCushion = Math.min(dCushion, (-halfL - cueX) / bx);
    if (bz > 1e-5) dCushion = Math.min(dCushion, (halfW - cueZ) / bz);
    if (bz < -1e-5) dCushion = Math.min(dCushion, (-halfW - cueZ) / bz);
    if (!Number.isFinite(dCushion) || dCushion < 0.05) dCushion = 0.05;

    // 木框頂部高度 0.052m，以實際細前節半徑 (0.009m) 計算精準越框仰角，貼庫架高不穿框也不誇張上翹
    const tipHeightAboveBed = R + spinY * R * 0.42;
    const neededRise = Math.max(0.026, (0.052 - tipHeightAboveBed) + 0.012);
    const rawElev = Math.atan2(neededRise, Math.max(0.14, dCushion));
    return Math.max(0.068, Math.min(0.28, rawElev));
  }

  /**
   * 觸發趣味巧克粉拋物線飛過桌面（純視覺特效）
   */
  spawnChalkToss(targetX, targetZ) {
    const startAngle = Math.random() * Math.PI * 2;
    const startPos = new THREE.Vector3(
      Math.cos(startAngle) * 2.1,
      TABLE_SURFACE_Y + 0.55,
      Math.sin(startAngle) * 1.4
    );
    const endPos = new THREE.Vector3(targetX, TABLE_SURFACE_Y + 0.012, targetZ);

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.025, 0.025),
      new THREE.MeshStandardMaterial({ color: '#1e78d6', roughness: 0.85 })
    );
    mesh.position.copy(startPos);
    this.fxGroup.add(mesh);

    this.chalkFxList.push({
      mesh,
      startPos,
      endPos,
      t: 0,
      duration: 0.65,
      lifeAfter: 2.2
    });
  }

  /**
   * 將螢幕座標投影到球桌面座標 (x, z)
   */
  screenToTable(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.tablePlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
  }

  setAimGuideMode(mode) {
    this.aimGuideMode = mode;
  }

  setWalkPose(pose) {
    if (!pose) return;
    this.walkPose = { ...this.walkPose, ...pose };
  }

  syncMembers(members, modeId) {
    this.avatarManager.syncMembers(members || [], modeId || this.modeId || 'nineball');
  }

  applyRemoteAvatarPose(pose) {
    this.avatarManager.applyRemotePose(pose, this.modeId || 'nineball');
  }

  /**
   * 觸發指定玩家的 3D 紳士嘲諷動作（絕不擅自把鏡頭轉向自己，讓對手與觀戰者／3D自由視角直接看到完整動作！）
   */
  triggerAvatarTaunt(memberId, tauntId, label) {
    this.avatarManager.triggerTaunt(memberId, tauntId, label);
  }

  cancelTauntPreview() {
    this.tauntPreview.active = false;
    this.tauntPreview.timer = 0;
  }

  setCueBallStyle(style = 'pro_dots') {
    const next = style === 'classic' ? 'classic' : 'pro_dots';
    if (this.cueBallStyle === next) return;
    this.cueBallStyle = next;
    const cueEntry = this.ballMeshes.get(0);
    const cueData = this.latestBalls.find(b => b.id === 0);
    if (cueEntry && cueData) {
      cueEntry.mesh.material.map = this.getBallTexture(cueData);
      cueEntry.mesh.material.needsUpdate = true;
    }
  }

  setShowcaseAvatar(opts) {
    this.avatarManager.setShowcaseAvatar(opts);
  }

  setBridgeStyle(style) {
    this.avatarManager.setBridgeStyle?.(style);
  }

  triggerAudienceCheer(kind = 'light') {
    this.avatarManager.triggerAudienceCheer?.(kind);
  }

  /**
   * 🚬 建立 3 款不規則有機捲曲煙絲貼圖（告別圓點感，呈現真實繚繞菸霧質感！）
   */
  createSmokeTexture(variant = 0) {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 192, 192);

    const patterns = [
      // 款 0：飄逸 S 型捲曲菸絲雲
      [
        [94, 96, 68, 46, 0.26, 0.35],
        [72, 76, 48, 30, 0.24, -0.55],
        [118, 86, 46, 32, 0.22, 0.72],
        [88, 122, 52, 28, 0.18, -0.25],
        [104, 62, 36, 22, 0.20, 0.40]
      ],
      // 款 1：擴散翻騰吐煙雲團
      [
        [96, 98, 72, 56, 0.24, -0.20],
        [68, 92, 42, 36, 0.22, 0.65],
        [124, 102, 44, 34, 0.22, -0.45],
        [96, 66, 46, 30, 0.20, 0.15],
        [82, 124, 38, 28, 0.16, 0.50]
      ],
      // 款 2：斜拉嫋嫋細煙帶
      [
        [96, 96, 76, 36, 0.26, -0.62],
        [74, 114, 44, 24, 0.22, -0.40],
        [116, 76, 46, 26, 0.22, -0.80],
        [98, 92, 34, 34, 0.18, 0.20]
      ]
    ];
    const blobs = patterns[variant % patterns.length];
    for (const [x, y, rx, ry, a, rot] of blobs) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
      g.addColorStop(0, `rgba(244, 248, 255, ${a})`);
      g.addColorStop(0.45, `rgba(224, 233, 246, ${a * 0.58})`);
      g.addColorStop(0.78, `rgba(202, 214, 232, ${a * 0.20})`);
      g.addColorStop(1, 'rgba(190, 204, 224, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  spawnSmokePuff(worldPos, dirVec = null, opts = {}) {
    if (this.smokePuffs.length > 110) return;
    const tex = this.smokeTextures[Math.floor(Math.random() * this.smokeTextures.length)] || this.smokeTexture;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      color: opts.color || '#e8eff8'
    });
    mat.rotation = Math.random() * Math.PI * 2;
    const sp = new THREE.Sprite(mat);
    sp.position.copy(worldPos);
    const startScale = opts.scale ?? 0.072;
    sp.scale.set(startScale, startScale, 1);
    this.fxGroup.add(sp);
    const d = dirVec || new THREE.Vector3(0, 1, 0);
    const spd = opts.speed ?? 0.28;
    this.smokePuffs.push({
      sprite: sp,
      vx: d.x * spd + (Math.random() - 0.5) * 0.06,
      vy: Math.max(0.08, d.y * spd + 0.14),
      vz: d.z * spd + (Math.random() - 0.5) * 0.06,
      t: 0,
      life: opts.life ?? 2.75,
      startScale,
      maxScale: opts.maxScale ?? 0.48,
      baseOp: opts.opacity ?? 0.42,
      swayPhase: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.72
    });
  }

  /**
   * 🎱 首頁實景舞台展示擺球（在首頁就呈現滿桌亮面彩球與白母球，1:1 還原方案 A 電影級首頁！）
   */
  showHomeDisplayRack(modeId = 'nineball') {
    const rackBalls = setupRack(modeId || 'nineball');
    this.syncBalls(rackBalls, modeId || 'nineball', true);
  }

  triggerAvatarSmoke(memberId, isLocalViewer = false) {
    this.avatarManager.triggerSmoke?.(memberId);
    // 第一人稱（瞄準／走動）抽菸時，鏡頭不亂轉但真實吐出 3D 白色捲曲煙霧從視野前方往吊燈飄升！
    if (isLocalViewer && (this.cameraMode === 'fp' || this.cameraMode === 'walk')) {
      this.fpSmokeTimer = 3.2;
      this.fpSmokeEmitCooldown = 0;
    }
  }

  triggerAvatarChalkRub(memberId) {
    this.avatarManager.triggerChalkRub?.(memberId);
  }

  setRenderState({ phase, aim, showCue, isPlacing, placementRestriction, hoverPlacePos, avatarContext }) {
    if (phase !== undefined) this.latestPhase = phase;
    if (aim !== undefined) this.latestAim = aim;
    if (showCue !== undefined) this.showCue = showCue;
    if (isPlacing !== undefined) {
      if (isPlacing && (!this.isPlacing || this.placementRestriction !== placementRestriction)) {
        this.updatePlacementZoneGeometry(placementRestriction);
      }
      this.isPlacing = isPlacing;
    }
    if (placementRestriction !== undefined) this.placementRestriction = placementRestriction;
    if (hoverPlacePos !== undefined) this.hoverPlacePos = hoverPlacePos;
    if (avatarContext !== undefined) this.avatarContext = avatarContext;
  }

  /**
   * 主渲染循環（每幀更新球體平滑插值、自轉、球桿、瞄準線與相機）
   */
  render(dt) {
    const clampedDt = Math.min(dt, 0.05);
    const mode = GAME_MODES[this.modeId];
    if (!mode) return;
    const R = mode.table.ballRadius;

    // 0. 若正在播放精彩慢動作重播（0.4× 電影特寫追蹤鏡頭）
    if (this.replay.active && this.replay.data) {
      const frames = this.replay.data.frames;
      this.replay.cursor += clampedDt * 30 * 0.40; // 0.4× 慢動作影格率
      const idx = Math.min(frames.length - 1, Math.floor(this.replay.cursor));
      const nextIdx = Math.min(frames.length - 1, idx + 1);
      const frac = this.replay.cursor - idx;
      const fA = frames[idx];
      const fB = frames[nextIdx];

      const focusPos = new THREE.Vector3(0, TABLE_SURFACE_Y, 0);
      const trackId = this.replay.data.pottedIds?.[0] ?? 0;

      for (const bA of fA) {
        const bB = fB.find(b => b.id === bA.id) || bA;
        const entry = this.ballMeshes.get(bA.id);
        if (!entry) continue;

        let bx = bA.x + (bB.x - bA.x) * frac;
        let by = (bA.y || 0) + ((bB.y || 0) - (bA.y || 0)) * frac;
        let bz = bA.z + (bB.z - bA.z) * frac;
        let vis = true;
        let showShadow = true;

        if (bA.pocketed || bB.pocketed) {
          // 找出該球第一次進袋的影格，播放流暢的 0.4× 慢動作滾進洞並重力墜落畫面！
          let potIdx = idx;
          while (potIdx > 0 && frames[potIdx - 1]?.find(x => x.id === bA.id)?.pocketed) {
            potIdx--;
          }
          const preFrameBall = potIdx > 0 ? frames[potIdx - 1]?.find(x => x.id === bA.id) : null;
          const elapsedSec = Math.max(0, (this.replay.cursor - potIdx) / 30);
          const rollT = Math.min(1, elapsedSec / 0.14);
          const startX = preFrameBall ? preFrameBall.x : bA.x;
          const startZ = preFrameBall ? preFrameBall.z : bA.z;
          bx = startX + (bA.x - startX) * rollT;
          bz = startZ + (bA.z - startZ) * rollT;
          by = -0.5 * 9.81 * elapsedSec * elapsedSec;
          showShadow = rollT < 0.55;
          vis = (TABLE_SURFACE_Y + R + by) > (TABLE_SURFACE_Y - 0.125);
        }

        entry.mesh.visible = vis;
        entry.shadow.visible = vis && showShadow;
        entry.mesh.position.set(bx, TABLE_SURFACE_Y + R + by, bz);
        entry.shadow.position.set(bx, TABLE_SURFACE_Y + 0.0012, bz);
        if (bA.id === trackId && vis) focusPos.set(bx, TABLE_SURFACE_Y + R + Math.max(-0.04, by), bz);
      }

      this.cueGroup.visible = false;
      const orbitA = this.replay.data.angle + 0.65 + (idx / Math.max(1, frames.length)) * 0.45;
      const camGoal = new THREE.Vector3(
        focusPos.x - Math.cos(orbitA) * 1.15,
        TABLE_SURFACE_Y + 0.52,
        focusPos.z - Math.sin(orbitA) * 1.15
      );
      this.camPosCurrent.lerp(camGoal, Math.min(1, clampedDt * 6));
      this.camTargetCurrent.lerp(focusPos, Math.min(1, clampedDt * 8));
      this.camera.position.copy(this.camPosCurrent);
      this.camera.lookAt(this.camTargetCurrent);
      if (this.highQuality && this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);

      if (this.replay.cursor >= frames.length + 12) {
        this.stopReplay();
      }
      return;
    }

    // 1. 更新球體位置插值（含 3D 跳球高度 y 與動態投影陰影）與真實 3D 滾動旋轉
    const rollAxis = new THREE.Vector3();
    const deltaQuat = new THREE.Quaternion();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const [id, entry] of this.ballMeshes.entries()) {
      const m = entry.mesh;
      if (entry.pocketed) {
        if (m.visible) {
          const da = entry.dropAnim;
          if (da && da.active) {
            da.t += clampedDt;
            const prevX = m.position.x;
            const prevZ = m.position.z;
            const maxWallR = Math.max(0.008, da.holeR - R * 0.72);

            // 分成小步推進，確保即使高速進球或畫面微卡頓也絕不可能單幀飛越袋口！
            const subSteps = 3;
            const subDt = clampedDt / subSteps;
            for (let s = 0; s < subSteps; s++) {
              const dxC = da.pocketX - m.position.x;
              const dzC = da.pocketZ - m.position.z;
              const distC = Math.hypot(dxC, dzC);

              if (!da.enteredHole) {
                // 尚未進洞前強力順著袋沿斜坡滾向袋心
                if (distC > 0.002) {
                  const pull = 7.5 * subDt;
                  da.vx += (dxC / distC) * pull;
                  da.vz += (dzC / distC) * pull;
                }
              } else {
                // 進洞後水平速度自然收斂至洞心
                da.vx *= Math.max(0, 1 - 3.2 * subDt);
                da.vz *= Math.max(0, 1 - 3.2 * subDt);
              }

              m.position.x += da.vx * subDt;
              m.position.z += da.vz * subDt;

              const relX = m.position.x - da.pocketX;
              const relZ = m.position.z - da.pocketZ;
              const relDist = Math.hypot(relX, relZ);
              const vOut = relDist > 1e-5 ? (relX * da.vx + relZ * da.vz) / relDist : 0;

              // 一旦進入洞內或任何試圖往袋外移動的趨勢，立即永久鎖進實體洞井內並啟動重力墜落！
              if (!da.enteredHole && (relDist <= da.holeR * 0.92 || vOut > 0)) {
                da.enteredHole = true;
              }

              if (da.enteredHole) {
                if (relDist > maxWallR) {
                  const nx = relX / relDist;
                  const nz = relZ / relDist;
                  m.position.x = da.pocketX + nx * maxWallR;
                  m.position.z = da.pocketZ + nz * maxWallR;
                  const vn = da.vx * nx + da.vz * nz;
                  if (vn > 0) {
                    da.vx -= 1.25 * vn * nx;
                    da.vz -= 1.25 * vn * nz;
                  }
                  da.vx *= 0.55;
                  da.vz *= 0.55;
                }
                da.vy -= 11.5 * subDt;
                m.position.y += da.vy * subDt;
                entry.shadow.visible = false;
              } else {
                // 正在越過袋沿的最後幾公分：微傾壓低並淡出陰影
                m.position.y = Math.min(m.position.y, TABLE_SURFACE_Y + R - Math.max(0, (da.holeR + R * 0.25 - relDist) * 0.14));
                entry.shadow.position.set(m.position.x, TABLE_SURFACE_Y + 0.0012, m.position.z);
                entry.shadow.material.opacity = Math.max(0, (relDist - da.holeR * 0.9) / (R * 0.5));
              }
            }

            // 滾進與墜落途中持續自轉，動作自然流暢
            const stepDx = m.position.x - prevX;
            const stepDz = m.position.z - prevZ;
            const stepDist = Math.hypot(stepDx, stepDz);
            if (stepDist > 0.0001) {
              rollAxis.set(stepDz / stepDist, 0, -stepDx / stepDist);
              deltaQuat.setFromAxisAngle(rollAxis, stepDist / R);
              m.quaternion.premultiply(deltaQuat);
            }

            if (m.position.y < TABLE_SURFACE_Y - 0.125 || da.t > 0.65) {
              da.active = false;
              m.visible = false;
              entry.shadow.visible = false;
              this.syncPocketNetBalls(this.latestBalls);
            }
          } else {
            // 無動態資料時的保守下墜收尾
            m.position.y -= clampedDt * 1.1;
            entry.shadow.visible = false;
            if (m.position.y < TABLE_SURFACE_Y - 0.11) {
              m.visible = false;
            }
          }
        }
        continue;
      }

      if (!m.visible) {
        m.visible = true;
        entry.shadow.visible = true;
        m.position.set(entry.targetX, TABLE_SURFACE_Y + R, entry.targetZ);
      }

      const prevX = m.position.x;
      const prevZ = m.position.z;

      // 120Hz/144Hz/240Hz 絲滑速度預測推演（在 60Hz 伺服器快照之間以真實物理速度連續推進，徹底消除高更新率螢幕微抖！）
      if (Math.abs(entry.vx) > 0.005 || Math.abs(entry.vz) > 0.005) {
        const halfL = mode.table.length / 2 - R;
        const halfW = mode.table.width / 2 - R;
        entry.targetX = Math.max(-halfL - 0.04, Math.min(halfL + 0.04, entry.targetX + entry.vx * clampedDt));
        entry.targetZ = Math.max(-halfW - 0.04, Math.min(halfW + 0.04, entry.targetZ + entry.vz * clampedDt));
      }

      // 幀率無關指數平滑（60Hz / 120Hz / 240Hz 體感速度 100% 一致！）
      const lerpAlpha = 1 - Math.exp(-34 * clampedDt);
      m.position.x += (entry.targetX - m.position.x) * lerpAlpha;
      m.position.z += (entry.targetZ - m.position.z) * lerpAlpha;
      entry.currentY += ((entry.targetY || 0) - (entry.currentY || 0)) * (1 - Math.exp(-38 * clampedDt));
      m.position.y = TABLE_SURFACE_Y + R + entry.currentY;

      entry.shadow.position.set(m.position.x, TABLE_SURFACE_Y + 0.0012, m.position.z);
      const liftScale = 1 + entry.currentY * 2.4;
      entry.shadow.scale.set(liftScale, liftScale, 1);
      entry.shadow.material.opacity = Math.max(0.18, 1.0 - entry.currentY * 3.0);

      // 依實際物理表面滾動速度 (ux, uz) 驅動四元數自轉（低桿拉桿時可見紅點劇烈倒轉！）
      const uSpd = Math.hypot(entry.ux, entry.uz);
      const dx = m.position.x - prevX;
      const dz = m.position.z - prevZ;
      const dist = Math.hypot(dx, dz);
      if (uSpd > 0.03) {
        const spinStep = uSpd * clampedDt;
        rollAxis.set(entry.uz / uSpd, 0, -entry.ux / uSpd);
        deltaQuat.setFromAxisAngle(rollAxis, spinStep / R);
        m.quaternion.premultiply(deltaQuat);
      } else if (dist > 0.0001) {
        rollAxis.set(dz / dist, 0, -dx / dist);
        deltaQuat.setFromAxisAngle(rollAxis, dist / R);
        m.quaternion.premultiply(deltaQuat);
      }
      if (Math.abs(entry.wz) > 0.05) {
        deltaQuat.setFromAxisAngle(upAxis, entry.wz * clampedDt * 1.5);
        m.quaternion.premultiply(deltaQuat);
      }
    }

    // 2. 更新球桿位置與拉桿／出桿動畫（同時計算 cueAnchor 供選手雙臂 IK 精準握桿！）
    const cueBall = this.latestBalls.find(b => b.id === 0);
    const cueMeshEntry = this.ballMeshes.get(0);
    const cueX = cueMeshEntry ? cueMeshEntry.mesh.position.x : (cueBall ? cueBall.x : 0);
    const cueZ = cueMeshEntry ? cueMeshEntry.mesh.position.z : (cueBall ? cueBall.z : 0);
    let cueAnchor = null;

    if (this.cueStrikeAnim.active) {
      this.cueStrikeAnim.t += clampedDt;
      const dur = 0.085;
      const p = Math.min(1, this.cueStrikeAnim.t / dur);
      // 爆發式前衝並延伸隨揮 14cm
      const easeOut = 1 - Math.pow(1 - p, 2);
      const pull = this.cueStrikeAnim.startPull * (1 - easeOut) - 0.14 * easeOut;
      const elev = this.cueStrikeAnim.elev || 0.085;
      const ang = this.cueStrikeAnim.angle;

      this.cueGroup.visible = true;
      this.cueGroup.position.set(this.cueStrikeAnim.x, TABLE_SURFACE_Y + R, this.cueStrikeAnim.z);
      // 注意：球桿沿 -X 延伸，rotation.z 須為負值才會讓球桿後把向上抬起避開桌框！
      this.cueGroup.rotation.set(0, -ang, -elev);
      this.cueGroup.translateX(-(R + 0.008 + pull));

      const cosE = Math.cos(elev);
      cueAnchor = {
        tipPos: new THREE.Vector3(this.cueStrikeAnim.x, TABLE_SURFACE_Y + R, this.cueStrikeAnim.z),
        dir: new THREE.Vector3(Math.cos(ang) * cosE, -Math.sin(elev), Math.sin(ang) * cosE).normalize(),
        pull,
        power: 1,
        isStriking: true
      };

      if (this.cueStrikeAnim.t >= dur + 0.30) {
        this.cueStrikeAnim.active = false;
      }
    } else if (this.showCue && this.latestPhase === 'aiming' && cueBall && !cueBall.pocketed) {
      // 當當前擊球選手正在站起身「擦巧克」或「嘲諷」時，自動收起桌面球桿避免重複浮空！
      const activeShooterAv = this.avatarContext?.shooterId
        ? this.avatarManager.avatars.get(this.avatarContext.shooterId)
        : null;
      const shooterBusyGesture = Boolean(
        activeShooterAv && (
          (activeShooterAv.taunt?.timer || 0) > 0 ||
          (activeShooterAv.chalkRubTimer || 0) > 0 ||
          (activeShooterAv.smokeTimer || 0) > 0
        )
      );
      if (shooterBusyGesture) {
        this.cueGroup.visible = false;
      } else {
      const pull = 0.025 + this.latestAim.power * 0.36;
      const ang = this.latestAim.angle;
      const baseElev = this.computeCueElevation(cueX, cueZ, ang, R, this.latestAim.spinY);
      const userElev = (this.latestAim.elevation || 0) * 1.12;
      const elev = Math.max(baseElev, userElev);
      this.currentCueElev = elev;

      // 依高低桿／左右塞微調皮頭落點（世界座標，避免與仰角互相干擾）
      const tipX = cueX - Math.sin(ang) * (this.latestAim.spinX * R * 0.42);
      const tipZ = cueZ + Math.cos(ang) * (this.latestAim.spinX * R * 0.42);
      const tipY = TABLE_SURFACE_Y + R + (this.latestAim.spinY * R * 0.42);

      this.cueGroup.visible = true;
      this.cueGroup.position.set(tipX, tipY, tipZ);
      // 球桿沿 -X 延伸，rotation.z = -elev 讓後節自然抬高越過桌框，再沿桿身軸線向後拉桿
      this.cueGroup.rotation.set(0, -ang, -elev);
      this.cueGroup.translateX(-(R + pull));

      const cosE = Math.cos(elev);
      cueAnchor = {
        tipPos: new THREE.Vector3(tipX, tipY, tipZ),
        dir: new THREE.Vector3(Math.cos(ang) * cosE, -Math.sin(elev), Math.sin(ang) * cosE).normalize(),
        pull,
        power: this.latestAim.power,
        isStriking: false
      };
      }
    } else {
      this.cueGroup.visible = false;
    }

    // 3. 更新瞄準輔助線
    this.updateAimLines(cueBall, R);

    // 4. 更新擺球高亮與預覽母球
    this.placementMesh.visible = this.isPlacing;
    if (this.isPlacing && this.hoverPlacePos) {
      const valid = isValidCuePlacement(
        this.latestBalls,
        this.modeId,
        this.hoverPlacePos.x,
        this.hoverPlacePos.z,
        this.placementRestriction
      );
      this.ghostCueMesh.visible = true;
      this.ghostCueMesh.position.set(this.hoverPlacePos.x, TABLE_SURFACE_Y + R, this.hoverPlacePos.z);
      this.ghostCueMesh.material.color.set(valid ? '#34d399' : '#f87171');
    } else {
      this.ghostCueMesh.visible = false;
    }

    // 5. 更新巧克粉飛舞特效
    for (let i = this.chalkFxList.length - 1; i >= 0; i--) {
      const fx = this.chalkFxList[i];
      fx.t += clampedDt;
      if (fx.t <= fx.duration) {
        const u = fx.t / fx.duration;
        fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, u);
        fx.mesh.position.y += Math.sin(u * Math.PI) * 0.55;
        fx.mesh.rotation.x += clampedDt * 8;
        fx.mesh.rotation.z += clampedDt * 6;
      } else if (fx.t > fx.duration + fx.lifeAfter) {
        this.fxGroup.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        this.chalkFxList.splice(i, 1);
      }
    }

    // 5.2 更新巧克粉塵微粒、進袋金環漣漪、球呢燒痕、撞擊微閃、吊燈光塵與報袋信標環
    for (let i = this.dustParticles.length - 1; i >= 0; i--) {
      const dp = this.dustParticles[i];
      dp.t += clampedDt;
      if (dp.t >= dp.life) {
        this.fxGroup.remove(dp.mesh);
        dp.mesh.material.dispose();
        this.dustParticles.splice(i, 1);
      } else {
        dp.mesh.position.x += dp.vx * clampedDt;
        dp.mesh.position.y += dp.vy * clampedDt;
        dp.mesh.position.z += dp.vz * clampedDt;
        dp.vy -= 0.45 * clampedDt;
        const u = dp.t / dp.life;
        dp.mesh.material.opacity = (1 - u) * 0.55;
        dp.mesh.scale.setScalar(1 + u * 2.2);
      }
    }

    for (let i = this.pocketGlowList.length - 1; i >= 0; i--) {
      const g = this.pocketGlowList[i];
      g.t += clampedDt;
      if (g.t >= g.life) {
        this.fxGroup.remove(g.mesh);
        g.mesh.geometry.dispose();
        g.mesh.material.dispose();
        this.pocketGlowList.splice(i, 1);
      } else {
        const u = g.t / g.life;
        g.mesh.scale.setScalar(1 + u * 1.45);
        g.mesh.material.opacity = (1 - u) * (1 - u) * 0.72;
      }
    }

    for (let i = this.burnMarkList.length - 1; i >= 0; i--) {
      const bm = this.burnMarkList[i];
      bm.t += clampedDt;
      if (bm.t >= bm.life) {
        this.fxGroup.remove(bm.mesh);
        bm.mesh.geometry.dispose();
        bm.mesh.material.dispose();
        this.burnMarkList.splice(i, 1);
      } else {
        const fade = Math.max(0, 1 - bm.t / bm.life);
        bm.mesh.material.opacity = bm.baseOp * fade;
      }
    }

    for (let i = this.impactSparkList.length - 1; i >= 0; i--) {
      const sp = this.impactSparkList[i];
      sp.t += clampedDt;
      if (sp.t >= sp.life) {
        this.fxGroup.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mesh.material.dispose();
        this.impactSparkList.splice(i, 1);
      } else {
        const u = sp.t / sp.life;
        sp.mesh.scale.setScalar(1 + u * 1.6);
        sp.mesh.material.opacity = (1 - u) * 0.72;
      }
    }

    if (this.ambientMotes) {
      const tNow = performance.now() * 0.00055;
      const posAttr = this.ambientMotes.geometry.attributes.position;
      const seeds = this.ambientMotes.userData.seeds;
      for (let i = 0; i < posAttr.count; i++) {
        const bx = seeds[i * 3];
        const by = seeds[i * 3 + 1];
        const ph = seeds[i * 3 + 2];
        posAttr.setXYZ(
          i,
          bx + Math.sin(tNow + ph) * 0.09,
          by + Math.cos(tNow * 0.8 + ph * 1.3) * 0.05,
          posAttr.getZ(i)
        );
      }
      posAttr.needsUpdate = true;
    }

    if (this.calledPocketRing) {
      if (this.calledPocketId && this.modeId === 'eightball') {
        const geom = getTableGeometry(this.modeId);
        const pk = geom.pockets.find(p => p.id === this.calledPocketId);
        if (pk) {
          this.calledPocketRing.visible = true;
          this.calledPocketRing.position.set(pk.x, TABLE_SURFACE_Y + 0.062, pk.z);
          const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.10;
          this.calledPocketRing.scale.set(pulse, pulse, 1);
        } else {
          this.calledPocketRing.visible = false;
        }
      } else {
        this.calledPocketRing.visible = false;
      }
    }

    // 5.24 第一人稱抽菸視野前方 3D 吐煙流（讓自己瞄準抽菸時眼前也有真實繚繞白煙往吊燈飄起！）
    if (this.fpSmokeTimer > 0) {
      this.fpSmokeTimer = Math.max(0, this.fpSmokeTimer - clampedDt);
      const uFp = 1 - this.fpSmokeTimer / 3.2;
      this.fpSmokeEmitCooldown = Math.max(0, (this.fpSmokeEmitCooldown || 0) - clampedDt);
      if (uFp >= 0.32 && uFp <= 0.80 && this.fpSmokeEmitCooldown <= 0 && (this.cameraMode === 'fp' || this.cameraMode === 'walk')) {
        this.fpSmokeEmitCooldown = 0.055;
        const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
        const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
        const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
        const origin = this.camera.position.clone()
          .addScaledVector(camFwd, 0.52)
          .addScaledVector(camUp, -0.16)
          .addScaledVector(camRight, (Math.random() - 0.5) * 0.08);
        const dir = camFwd.clone().multiplyScalar(0.75)
          .addScaledVector(camUp, 0.56 + Math.random() * 0.16)
          .addScaledVector(camRight, (Math.random() - 0.5) * 0.22)
          .normalize();
        this.spawnSmokePuff(origin, dir, {
          speed: 0.42 + Math.random() * 0.14,
          scale: 0.095,
          maxScale: 0.62,
          life: 2.8,
          opacity: 0.34,
          color: '#e6eef8'
        });
      }
    }

    // 5.25 更新 3D 抽菸／雪茄飄散煙霧粒子（真實翻滾捲曲、自然減速上升擴散消散！）
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const s = this.smokePuffs[i];
      s.t += clampedDt;
      if (s.t >= s.life) {
        this.fxGroup.remove(s.sprite);
        s.sprite.material.dispose();
        this.smokePuffs.splice(i, 1);
      } else {
        const u = s.t / s.life;
        s.vx *= Math.pow(0.24, clampedDt);
        s.vz *= Math.pow(0.24, clampedDt);
        s.vy = Math.min(0.32, s.vy + 0.045 * clampedDt);
        s.sprite.position.x += (s.vx + Math.sin(s.t * 2.1 + s.swayPhase) * 0.055) * clampedDt;
        s.sprite.position.y += s.vy * clampedDt;
        s.sprite.position.z += (s.vz + Math.cos(s.t * 1.9 + s.swayPhase) * 0.055) * clampedDt;
        s.sprite.material.rotation += (s.rotSpeed || 0) * clampedDt;
        const sc = s.startScale + (s.maxScale - s.startScale) * Math.pow(u, 0.68);
        s.sprite.scale.set(sc, sc, 1);
        const fadeIn = Math.min(1, u * 5.2);
        const fadeOut = Math.pow(1 - u, 1.45);
        s.sprite.material.opacity = s.baseOp * fadeIn * fadeOut;
      }
    }

    // 5.5 動態壁爐暖火搖曳動畫（僅在暗黑威士忌俱樂部開啟，呈現溫潤真實的爐火光影！）
    if (this.fireplaceGroup?.visible && this.fireplaceFlames) {
      const ft = performance.now() * 0.0085;
      for (const fl of this.fireplaceFlames) {
        const ph = fl.userData.phase;
        const sY = 0.84 + Math.sin(ft * 1.4 + ph) * 0.18 + Math.sin(ft * 3.1 + ph * 2.1) * 0.10;
        const sXZ = 0.90 + Math.cos(ft * 1.9 + ph) * 0.11;
        fl.scale.set(sXZ, sY, sXZ);
        fl.position.x = fl.userData.baseX + Math.sin(ft * 2.2 + ph) * 0.016;
      }
      if (this.fireplaceLight) {
        this.fireplaceLight.intensity = 2.15 + Math.sin(ft * 1.7) * 0.34 + Math.sin(ft * 4.3) * 0.16;
      }
    }

    // 6. 先更新嘲諷特寫計時器與相機位置，再更新全場 3D 人像
    if (this.tauntPreview.active) {
      this.tauntPreview.timer -= clampedDt;
      if (this.tauntPreview.timer <= 0 || this.latestPhase === 'simulating') {
        this.tauntPreview.active = false;
      }
    }
    this.updateCamera(clampedDt, cueX, cueZ);

    if (this.avatarContext) {
      this.avatarManager.update(clampedDt, {
        ...this.avatarContext,
        modeId: this.modeId,
        cameraMode: this.cameraMode,
        cueBall,
        balls: this.latestBalls,
        cueAnchor,
        hoverPlacePos: this.hoverPlacePos,
        cameraPos: this.camera.position,
        tauntPreviewId: this.tauntPreview.active ? this.tauntPreview.memberId : null,
        venueTheme: this.venueTheme,
        spawnSmoke: (pos, dir, opts) => this.spawnSmokePuff(pos, dir, opts)
      });
    }

    // 貼庫高架桿時在第一人稱瞄準視角自動淡化粗後把，讓球路與目標球 100% 清晰無遮擋（其他視角維持完全實體）
    if (this.cueButtMaterials) {
      const fadeButt = this.cameraMode === 'fp' && this.latestPhase === 'aiming' && (this.currentCueElev || 0) > 0.13;
      const targetOp = fadeButt ? 0.14 : 1.0;
      for (const m of this.cueButtMaterials) {
        m.opacity = targetOp;
      }
    }

    const hideOverhead = this.cameraMode === 'top' || this.isPlacing || this.camera.position.y > 2.25;
    if (this.lampMeshGroup) this.lampMeshGroup.visible = !hideOverhead;
    if (this.ceilingGroup) this.ceilingGroup.visible = !hideOverhead;

    // 瞄準光學放大鏡（按住 Ctrl 時僅平滑縮放鏡頭視野 FOV 46° ↔ 27°，絕不做運鏡晃動！）
    const wantFov = (this.focusZoomActive && this.cameraMode === 'fp' && this.latestPhase === 'aiming') ? 27 : 46;
    if (Math.abs(this.camera.fov - wantFov) > 0.05) {
      this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, clampedDt * 10);
      this.camera.updateProjectionMatrix();
    }

    if (this.highQuality && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  updateAimLines(cueBall, R) {
    const { mainLine, targetLine, deflectLine, ghostRing, contactDot } = this.aimObjects;
    const show = this.showCue && this.latestPhase === 'aiming' && cueBall && !cueBall.pocketed && this.aimGuideMode !== 'off';

    if (!show) {
      mainLine.visible = targetLine.visible = deflectLine.visible = ghostRing.visible = contactDot.visible = false;
      return;
    }

    const preview = computeAimPreview(
      this.latestBalls,
      this.modeId,
      this.latestAim.angle,
      this.latestAim.spinY || 0,
      this.latestAim.spinX || 0
    );
    if (!preview) {
      mainLine.visible = targetLine.visible = deflectLine.visible = ghostRing.visible = contactDot.visible = false;
      return;
    }

    const y = TABLE_SURFACE_Y + R * 0.55;
    let endX = preview.ghostX;
    let endZ = preview.ghostZ;

    if (this.aimGuideMode === 'short') {
      const dx = endX - preview.startX;
      const dz = endZ - preview.startZ;
      const dist = Math.hypot(dx, dz);
      const maxLen = 0.52;
      if (dist > maxLen) {
        endX = preview.startX + (dx / dist) * maxLen;
        endZ = preview.startZ + (dz / dist) * maxLen;
      }
    }

    mainLine.visible = true;
    mainLine.geometry.setFromPoints([
      new THREE.Vector3(preview.startX, y, preview.startZ),
      new THREE.Vector3(endX, y, endZ)
    ]);

    if (this.aimGuideMode === 'full') {
      ghostRing.visible = true;
      ghostRing.position.set(preview.ghostX, TABLE_SURFACE_Y + 0.004, preview.ghostZ);
      const scale = R / 0.028575;
      ghostRing.scale.set(scale, scale, 1);

      // 乾淨俐落的目標球分離方向線 ＋ 精確撞擊接觸白點（克制不浮誇！）
      if (preview.targetDir && preview.hitBallX !== null) {
        const tLen = 0.44;
        targetLine.visible = true;
        targetLine.geometry.setFromPoints([
          new THREE.Vector3(preview.hitBallX, y, preview.hitBallZ),
          new THREE.Vector3(
            preview.hitBallX + preview.targetDir.x * tLen,
            y,
            preview.hitBallZ + preview.targetDir.z * tLen
          )
        ]);
        if (preview.contactX !== null) {
          contactDot.visible = true;
          contactDot.position.set(preview.contactX, TABLE_SURFACE_Y + 0.0045, preview.contactZ);
        } else {
          contactDot.visible = false;
        }
      } else {
        targetLine.visible = false;
        contactDot.visible = false;
      }

      // 依高低桿 (spinY) 即時平滑彎曲的母球分離弧線；若瞄準庫邊則乾淨呈現短吃庫反彈線
      if (preview.cueCurvePoints && preview.cueCurvePoints.length >= 2) {
        deflectLine.visible = true;
        deflectLine.geometry.setFromPoints(
          preview.cueCurvePoints.map(pt => new THREE.Vector3(pt.x, y, pt.z))
        );
      } else if (preview.cueDeflectDir) {
        const dLen = 0.28;
        deflectLine.visible = true;
        deflectLine.geometry.setFromPoints([
          new THREE.Vector3(preview.ghostX, y, preview.ghostZ),
          new THREE.Vector3(
            preview.ghostX + preview.cueDeflectDir.x * dLen,
            y,
            preview.ghostZ + preview.cueDeflectDir.z * dLen
          )
        ]);
      } else {
        deflectLine.visible = false;
      }
    } else {
      ghostRing.visible = false;
      contactDot.visible = false;
      targetLine.visible = false;
      deflectLine.visible = false;
    }
  }

  updateCamera(dt, cueX, cueZ) {
    const t = GAME_MODES[this.modeId].table;
    const desiredPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();

    if (this.tauntPreview.active) {
      // 正面 3/4 電影特寫鏡頭（適度拉開距離讓禮帽、雙手動作與身側漫畫氣泡 100% 完整入鏡不被頂部計分板遮擋！）
      const av = this.avatarManager.avatars.get(this.tauntPreview.memberId);
      if (av) {
        const camYaw = av.currentYaw + 0.34;
        const dist = 2.15;
        desiredPos.set(
          av.currentX + Math.cos(camYaw) * dist,
          1.70,
          av.currentZ + Math.sin(camYaw) * dist
        );
        desiredTarget.set(av.currentX, 1.54, av.currentZ);
      } else {
        this.tauntPreview.active = false;
      }
    } else if (this.cameraMode === 'top' || this.isPlacing) {
      // 高空俯視角：依螢幕長寬比動態計算高度，確保 6 個袋口與整張球桌在任何視窗比例都能完整呈現
      const halfFovTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      const aspect = Math.max(0.5, this.camera.aspect);
      const hByW = (t.width + 0.72) / (2 * halfFovTan);
      const hByL = (t.length + 0.85) / (2 * halfFovTan * aspect);
      const height = Math.max(hByW, hByL);
      desiredPos.set(0, TABLE_SURFACE_Y + height, 0.001);
      desiredTarget.set(0, TABLE_SURFACE_Y, 0);
    } else if (this.cameraMode === 'walk') {
      // 第一人稱自由走動觀察模式（WASD 繞桌走動、滑鼠環顧、滾輪／C 鍵蹲低看球路）
      const wp = this.walkPose;
      desiredPos.set(wp.x, wp.eyeY, wp.z);
      const lookDist = 2.0;
      const cosP = Math.cos(wp.pitch);
      desiredTarget.set(
        wp.x + Math.cos(wp.yaw) * cosP * lookDist,
        wp.eyeY + Math.sin(wp.pitch) * lookDist,
        wp.z + Math.sin(wp.yaw) * cosP * lookDist
      );
    } else if (this.cameraMode === 'fp') {
      if (this.latestPhase === 'simulating') {
        // 球在滾動時拉高稍微退後，方便觀賞整場走位
        const backDist = Math.max(1.85, t.length * 0.65);
        desiredPos.set(
          cueX - Math.cos(this.latestAim.angle) * backDist,
          TABLE_SURFACE_Y + 1.12,
          cueZ - Math.sin(this.latestAim.angle) * backDist
        );
        desiredTarget.set(0, TABLE_SURFACE_Y, 0);
      } else {
        // 第一人稱低角度俯身瞄準視角：
        // 鏡頭固定維持在球桿後把之前 (dist ≈ 1.08~1.22m)，且視線俯角永遠大於球桿仰角，
        // 即使母球緊貼庫邊（貼庫球）高架桿，球桿也只會出現在畫面最下方，絕不遮擋母球與目標球！
        const elev = this.currentCueElev || 0.075;
        const elevForCam = Math.min(0.45, elev);
        const R = t.ballRadius;
        const dist = 1.08 + Math.min(0.18, this.fpElevation * 0.22);
        const cueHeightAtCam = R + (R + dist + 0.10) * Math.tan(elevForCam);
        const camElev = Math.max(this.fpElevation, cueHeightAtCam + 0.22);
        desiredPos.set(
          cueX - Math.cos(this.latestAim.angle) * dist,
          TABLE_SURFACE_Y + camElev,
          cueZ - Math.sin(this.latestAim.angle) * dist
        );
        desiredTarget.set(
          cueX + Math.cos(this.latestAim.angle) * 0.72,
          TABLE_SURFACE_Y + 0.02,
          cueZ + Math.sin(this.latestAim.angle) * 0.72
        );
      }
    } else if (this.cameraMode === 'home_showcase') {
      // 方案 A 1:1 電影級首頁構圖：完整冠頂呈現三頭墨綠黃銅吊燈、紅呢球桌與擺球、右側單手持桿帥氣紳士，背景盡收石砌壁爐、背光威士忌酒牆與抽雪茄 VIP 雅座！
      const sway = Math.sin(performance.now() * 0.00028);
      desiredPos.set(
        -1.22 + sway * 0.05,
        TABLE_SURFACE_Y + 0.84,
        2.68 + Math.cos(performance.now() * 0.00022) * 0.04
      );
      desiredTarget.set(0.18, TABLE_SURFACE_Y + 0.36, -0.25);
    } else {
      // 3D 自由軌道視角
      const clampedPitch = Math.max(0.18, Math.min(1.42, this.orbitPitch));
      const rH = Math.cos(clampedPitch) * this.orbitDist;
      desiredPos.set(
        Math.cos(this.orbitYaw) * rH,
        TABLE_SURFACE_Y + Math.sin(clampedPitch) * this.orbitDist,
        Math.sin(this.orbitYaw) * rH
      );
      desiredTarget.set(0, TABLE_SURFACE_Y, 0);
    }

    const alpha = Math.min(1, dt * 8.5);
    this.camPosCurrent.lerp(desiredPos, alpha);
    this.camTargetCurrent.lerp(desiredTarget, alpha);
    this.camera.position.copy(this.camPosCurrent);
    this.camera.lookAt(this.camTargetCurrent);
  }
}
