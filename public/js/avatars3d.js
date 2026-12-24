/**
 * 次世代真實 3D 骨骼西裝角色系統（GLB SkinnedMesh + 49/51 骨世界空間 2-Bone IK + 4 位 3D 現場圍觀鼓掌觀眾）
 * - 採用真正 3D 建模之一體成型西裝男（suit_men.glb）與西裝女（suit_women.glb），徹底告別球體／圓柱拼湊感！
 * - 支援 40° 職業側身架桿（下巴低貼球桿、90° 鐘擺小臂、張指 Open Bridge / 木框 Rail Bridge / 黃銅架桿器）。
 * - 方案 1A 零滑步瞬移定位 ＋ 0.42 秒平滑由站立俯身進職業架桿姿。
 * - 內建 4 位吧檯／沙發區 3D 俱樂部現場觀眾，隨時追球觀賽並在進球／絕殺時舉手鼓掌歡呼！
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { GAME_MODES, AVATAR_PALETTE, clampAvatarPosition } from '/shared/constants.js';

const TABLE_SURFACE_Y = 0.80;
const TEMP_V1 = new THREE.Vector3();
const TEMP_V2 = new THREE.Vector3();
const TEMP_V3 = new THREE.Vector3();
const TEMP_V4 = new THREE.Vector3();
const TEMP_Q1 = new THREE.Quaternion();
const TEMP_Q2 = new THREE.Quaternion();
const TEMP_Q3 = new THREE.Quaternion();

const SUIT_COLORS = ['#2e3542', '#3a2a2e', '#263934', '#332b42', '#3d3126', '#25373e'];
const SKIN_TONES = ['#e0b494', '#d6a684', '#e6be9f', '#cca07e'];

export class AvatarManager3D {
  constructor(parentGroup) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);

    this.avatars = new Map();
    this.audience = [];
    this.showcaseEntry = null;
    this.showcaseOpts = null;
    this.pendingMembers = [];
    this.pendingModeId = 'nineball';

    this.suitNormalTex = null;
    this.suitTexCache = new Map();
    this.templates = { male: null, female: null };
    this.modelsLoaded = false;

    this.preloadModels();
  }

  preloadModels() {
    const loader = new GLTFLoader();
    const loadOne = (key, url) => new Promise((resolve) => {
      loader.load(url, (gltf) => {
        this.templates[key] = gltf.scene;
        resolve(true);
      }, undefined, (err) => {
        console.warn(`[AvatarManager3D] Failed to load ${url}:`, err);
        resolve(false);
      });
    });

    Promise.all([
      loadOne('male', '/models/suit_men.glb'),
      loadOne('female', '/models/suit_women.glb')
    ]).then(() => {
      this.modelsLoaded = Boolean(this.templates.male || this.templates.female);
      if (this.modelsLoaded) {
        // 模型載入完成後立刻將場上選手、首頁預覽角色與 4 位現場觀眾全面升級為真實骨骼網格！
        if (this.pendingMembers.length > 0) {
          this.syncMembers(this.pendingMembers, this.pendingModeId, true);
        }
        if (this.showcaseOpts) {
          this.setShowcaseAvatar(this.showcaseOpts, true);
        }
        this.initClubAudience();
      }
    });
  }

  getSuitTexture(hexColor) {
    if (this.suitTexCache.has(hexColor)) return this.suitTexCache.get(hexColor);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let i = -256; i < 512; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    this.suitTexCache.set(hexColor, tex);
    return tex;
  }

  getSuitNormalTexture() {
    if (this.suitNormalTex) return this.suitNormalTex;
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const diag = ((x + y) % 6) / 6;
        const rib = Math.sin(diag * Math.PI * 2) * 14;
        const cross = Math.sin(((x - y + 512) % 4) / 4 * Math.PI * 2) * 5;
        const idx = (y * size + x) * 4;
        d[idx]     = Math.max(0, Math.min(255, Math.round(128 + rib)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round(128 - rib * 0.8 + cross)));
        d[idx + 2] = 248;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    this.suitNormalTex = tex;
    return tex;
  }

  /**
   * 建構真實 3D 骨骼西裝角色（支援男／女西裝、羊毛法線質感、領帶絲帶色、4 款禮帽與細框墨鏡！）
   */
  createRiggedAvatar(member, isAudience = false) {
    const idx = member.colorIndex || 0;
    const bodyType = member.bodyType === 'female' ? 'female' : 'male';
    const palette = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];
    const root = new THREE.Group();
    const worldAuxGroup = new THREE.Group();

    const template = this.templates[bodyType] || this.templates.male || this.templates.female;
    const modelWrap = new THREE.Group();
    // Quaternius GLB 預設面向 +Z，轉 +90° 後精準對齊本系統 +X 正前方！
    modelWrap.rotation.y = Math.PI / 2;
    const targetScale = bodyType === 'female' ? 0.94 : 0.98;
    modelWrap.scale.setScalar(targetScale);
    root.add(modelWrap);

    const bones = {};
    const bindQuats = new Map();
    const fingerBonesL = [];
    const fingerBonesR = [];
    let headAccessories = null;
    let hatGroup = null;
    let chalkRubCube = null;
    let chalkCueMesh = null;

    const suitHex = SUIT_COLORS[idx % SUIT_COLORS.length];
    const suitMat = new THREE.MeshStandardMaterial({
      map: this.getSuitTexture(suitHex),
      normalMap: this.getSuitNormalTexture(),
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.72,
      metalness: 0.06
    });
    const accentSilkMat = new THREE.MeshStandardMaterial({
      color: palette.vest,
      roughness: 0.34,
      metalness: 0.16
    });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#ece9e2', roughness: 0.58 });
    const skinMat = new THREE.MeshStandardMaterial({ color: SKIN_TONES[idx % SKIN_TONES.length], roughness: 0.50, metalness: 0.02 });
    const shoeMat = new THREE.MeshPhysicalMaterial({ color: '#141418', roughness: 0.22, metalness: 0.14, clearcoat: 0.65 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#e6b84c', metalness: 0.90, roughness: 0.18 });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#1a1c22', roughness: 0.62, metalness: 0.08 });
    const glassesMat = new THREE.MeshPhysicalMaterial({
      color: '#08090d', roughness: 0.08, metalness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.05
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({ color: '#333a45', metalness: 0.85, roughness: 0.22 });

    if (template) {
      const clone = SkeletonUtils.clone(template);
      clone.traverse((obj) => {
        if (obj.isBone) {
          bones[obj.name] = obj;
          // Three.js GLTFLoader 會自動把骨骼名稱的點號移除或轉底線（例：UpperArm.L -> UpperArmL / UpperArm_L）
          // 同時註冊原始名稱、無符號名稱與帶點名稱，確保所有左右臂／腿／手指 IK 100% 精準命中！
          const clean = obj.name.replace(/[._]/g, '');
          bones[clean] = obj;
          if (/([LR])$/.test(clean)) {
            bones[`${clean.slice(0, -1)}.${clean.slice(-1)}`] = obj;
          }
          bindQuats.set(obj, obj.quaternion.clone());
          if (/^(Index|Middle|Ring|Pinky|Thumb)\d+[._]?L$/.test(obj.name)) fingerBonesL.push(obj);
          if (/^(Index|Middle|Ring|Pinky|Thumb)\d+[._]?R$/.test(obj.name)) fingerBonesR.push(obj);
        }
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;

          const remapMat = (m) => {
            if (!m) return m;
            const n = (m.name || '').toLowerCase();
            if (n === 'suit' || (bodyType === 'female' && n === 'black')) return suitMat;
            if (n === 'tie') return accentSilkMat;
            if (n === 'white') return shirtMat;
            if (n === 'skin') return skinMat;
            if (n === 'black' || n === 'brown') return shoeMat;
            const clonedMat = m.clone();
            if (clonedMat.isMeshStandardMaterial) {
              clonedMat.roughness = Math.max(0.4, clonedMat.roughness);
            }
            return clonedMat;
          };

          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map(remapMat);
          } else {
            obj.material = remapMat(obj.material);
          }
        }
      });
      modelWrap.add(clone);

      // 綁定禮帽與窄框黑道墨鏡到真實 Head 骨骼上（縮放 0.01 抵銷 CharacterArmature 的 100 倍縮放！）
      if (bones.Head) {
        headAccessories = new THREE.Group();
        headAccessories.scale.setScalar(0.01);
        bones.Head.add(headAccessories);

        // 貼臉窄框雙橋黑道墨鏡（依據實機特寫校正至精準蓋住雙眼高度，絕不偏高在額頭！）
        if (!isAudience || idx % 2 === 0) {
          const glasses = new THREE.Group();
          glasses.position.set(
            0,
            bodyType === 'female' ? 0.124 : 0.128,
            bodyType === 'female' ? 0.166 : 0.180
          );
          const templeX = bodyType === 'female' ? 0.080 : 0.090;
          for (const s of [-1, 1]) {
            const frame = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.036, 0.012), gunmetalMat);
            frame.position.set(s * 0.045, 0, 0);
            frame.rotation.y = s * 0.14;
            const lens = new THREE.Mesh(new THREE.BoxGeometry(0.050, 0.029, 0.014), glassesMat);
            lens.position.set(s * 0.045, 0, 0.002);
            lens.rotation.y = s * 0.14;
            const temple = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.006, 0.145), brassMat);
            temple.position.set(s * templeX, 0.006, -0.070);
            glasses.add(frame, lens, temple);
          }
          const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.006, 0.010), brassMat);
          bridge.position.set(0, 0.008, 0.005);
          glasses.add(bridge);
          headAccessories.add(glasses);
        }

        // 四款可替換精品紳士帽（含👑 金邊傳奇高帽，精準貼合額頭與髮線中心！）
        const hatStyle = member.hatStyle || 'fedora';
        if (!isAudience || idx === 0) {
          hatGroup = this.buildHatMesh(hatStyle, hatMat, accentSilkMat, brassMat);
          hatGroup.position.set(
            0,
            bodyType === 'female' ? 0.228 : 0.240,
            bodyType === 'female' ? 0.030 : 0.038
          );
          hatGroup.rotation.x = -0.05;
          headAccessories.add(hatGroup);
        }
      }

      // 擦巧克 3D 藍巧克塊（綁定在右手骨）與左手豎立球桿（綁定在左手骨）
      if (bones['Hand.R']) {
        chalkRubCube = new THREE.Mesh(
          new THREE.BoxGeometry(0.00028, 0.00028, 0.00028),
          new THREE.MeshStandardMaterial({ color: '#1d76d2', roughness: 0.88 })
        );
        chalkRubCube.position.set(0, 0.0009, 0.0002);
        chalkRubCube.visible = false;
        bones['Hand.R'].add(chalkRubCube);
      }
      if (bones['Hand.L']) {
        chalkCueMesh = new THREE.Group();
        chalkCueMesh.scale.setScalar(0.01);
        const cShaft = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.011, 1.12, 12),
          new THREE.MeshStandardMaterial({ color: '#e2c598', roughness: 0.25 })
        );
        cShaft.position.y = -0.40;
        const cTip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.006, 0.014, 10),
          new THREE.MeshStandardMaterial({ color: '#2b73bd', roughness: 0.85 })
        );
        cTip.position.y = 0.165;
        chalkCueMesh.add(cShaft, cTip);
        chalkCueMesh.visible = false;
        bones['Hand.L'].add(chalkCueMesh);
      }
    }

    // 復古黃銅十字架桿器（遠球自動部署！）
    const restGroup = new THREE.Group();
    const restWoodMat = new THREE.MeshStandardMaterial({ color: '#3b2114', roughness: 0.36 });
    const restShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.010, 1.15, 10), restWoodMat);
    restShaft.rotation.z = Math.PI / 2;
    restShaft.position.set(-0.58, 0.032, 0);
    restShaft.castShadow = true;
    restGroup.add(restShaft);
    for (const s of [-1, 1]) {
      const legBar = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.072, 0.012), brassMat);
      legBar.position.set(0, 0.030, s * 0.018);
      legBar.rotation.x = s * 0.48;
      restGroup.add(legBar);
    }
    const restHub = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.022, 12), brassMat);
    restHub.rotation.z = Math.PI / 2;
    restHub.position.set(0, 0.036, 0);
    restGroup.add(restHub);
    restGroup.visible = false;
    worldAuxGroup.add(restGroup);

    // 浮動名牌與嘲諷漫畫氣泡（場邊觀眾不需要名牌）
    let nameplate = null;
    let tauntBubble = null;
    if (!isAudience) {
      nameplate = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: true }));
      nameplate.position.set(0, 2.08, 0);
      nameplate.scale.set(0.48, 0.125, 1);
      root.add(nameplate);

      tauntBubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      tauntBubble.position.set(0.06, 2.05, -0.44);
      tauntBubble.scale.set(0.84, 0.26, 1);
      tauntBubble.visible = false;
      root.add(tauntBubble);
    }

    const entry = {
      id: member.id,
      name: member.name,
      role: member.role,
      bodyType,
      slotIndex: idx,
      isAI: Boolean(member.isAI),
      isAudience,
      colorHex: palette.vest,
      root,
      worldAuxGroup,
      modelWrap,
      bones,
      bindQuats,
      fingerBonesL,
      fingerBonesR,
      hatGroup,
      restGroup,
      chalkRubCube,
      chalkCueMesh,
      chalkRubTimer: 0,
      nameplate,
      nameplateTex: null,
      tauntBubble,
      tauntBubbleTex: null,
      taunt: { id: null, timer: 0, duration: 2.5 },
      cheerTimer: 0,
      cheerKind: null,
      statusBadge: '',
      walkCycle: Math.random() * Math.PI * 2,
      featherPhase: Math.random() * Math.PI * 2,
      stanceBlend: 0,
      wasShooting: false,
      followThroughTimer: 0,
      lastStrikeDir: new THREE.Vector3(1, 0, 0),
      lastStrikeTip: new THREE.Vector3(0, TABLE_SURFACE_Y + 0.03, 0),
      currentX: 0,
      currentZ: 1.5,
      currentYaw: 0,
      currentPitch: -0.24,
      currentEyeY: 1.56,
      targetX: 0,
      targetZ: 1.5,
      targetYaw: 0,
      targetPitch: -0.24,
      targetEyeY: 1.56,
      moving: false,
      lastSyncTs: 0,
      hasGLB: Boolean(template)
    };

    if (!isAudience) {
      this.updateNameplate(entry, member.name, member.role === 'spectator' ? '觀戰' : '');
    }
    return entry;
  }

  buildHatMesh(hatStyle, hatMat, accentSilkMat, brassMat) {
    const hatGroup = new THREE.Group();
    if (hatStyle === 'tophat' || hatStyle === 'gold_tophat') {
      const isGold = hatStyle === 'gold_tophat';
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.192, 0.014, 32), hatMat);
      brim.scale.set(0.96, 1, 1.06);
      brim.castShadow = true;
      hatGroup.add(brim);

      if (isGold) {
        const goldRim = new THREE.Mesh(new THREE.TorusGeometry(0.186, 0.0055, 10, 36), brassMat);
        goldRim.rotation.x = Math.PI / 2;
        goldRim.scale.set(0.96, 1.06, 1);
        goldRim.position.y = 0.004;
        hatGroup.add(goldRim);
      }

      const crownPts = [
        new THREE.Vector2(0.112, 0.005),
        new THREE.Vector2(0.106, 0.085),
        new THREE.Vector2(0.122, 0.210),
        new THREE.Vector2(0.112, 0.222),
        new THREE.Vector2(0.001, 0.224)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 28), hatMat);
      crown.scale.set(0.95, 1, 1.04);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.110, 0.114, 0.038, 28),
        isGold ? brassMat : accentSilkMat
      );
      ribbon.scale.set(0.95, 1, 1.04);
      ribbon.position.y = 0.026;
      hatGroup.add(ribbon);
    } else if (hatStyle === 'flatcap') {
      const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.128, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), hatMat);
      capDome.scale.set(0.96, 0.66, 1.15);
      capDome.position.set(0, -0.012, -0.004);
      capDome.castShadow = true;
      hatGroup.add(capDome);

      const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.108, 0.011, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84), hatMat);
      visor.position.set(0, -0.010, 0.082);
      visor.rotation.x = 0.14;
      hatGroup.add(visor);

      const trimBand = new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.007, 8, 28), accentSilkMat);
      trimBand.rotation.x = Math.PI / 2;
      trimBand.scale.set(0.94, 1.04, 1);
      trimBand.position.set(0, -0.008, 0);
      hatGroup.add(trimBand);
    } else {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.200, 0.208, 0.013, 32), hatMat);
      brim.scale.set(0.96, 1, 1.06);
      brim.castShadow = true;
      hatGroup.add(brim);

      const crownPts = [
        new THREE.Vector2(0.114, 0.005),
        new THREE.Vector2(0.108, 0.062),
        new THREE.Vector2(0.115, 0.132),
        new THREE.Vector2(0.103, 0.144),
        new THREE.Vector2(0.001, 0.146)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 28), hatMat);
      crown.scale.set(0.95, 1, 1.04);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.115, 0.028, 28), accentSilkMat);
      ribbon.scale.set(0.95, 1, 1.04);
      ribbon.position.y = 0.022;
      hatGroup.add(ribbon);
    }
    return hatGroup;
  }

  /**
   * 3A 首頁右側 60% 即時換裝預覽角色（換男女西裝／禮帽／絲帶色當場即時變身！）
   */
  setShowcaseAvatar(opts, forceRebuild = false) {
    this.showcaseOpts = opts ? { ...opts } : null;
    if (!opts) {
      if (this.showcaseEntry) {
        this.group.remove(this.showcaseEntry.root, this.showcaseEntry.worldAuxGroup);
        this.showcaseEntry = null;
      }
      return;
    }
    const key = `${opts.bodyType || 'male'}::${opts.hatStyle || 'fedora'}::${opts.colorIndex ?? 0}::${this.modelsLoaded}`;
    if (!forceRebuild && this.showcaseEntry && this.showcaseEntry.styleKey === key) return;

    if (this.showcaseEntry) {
      this.group.remove(this.showcaseEntry.root, this.showcaseEntry.worldAuxGroup);
      this.showcaseEntry = null;
    }
    const entry = this.createRiggedAvatar({
      id: '__showcase__',
      name: '',
      role: 'spectator',
      bodyType: opts.bodyType || 'male',
      hatStyle: opts.hatStyle || 'fedora',
      colorIndex: opts.colorIndex ?? 0
    }, true);
    entry.styleKey = key;
    entry.currentX = 1.48;
    entry.currentZ = -1.06;
    entry.currentYaw = 0.88;
    entry.root.position.set(entry.currentX, 0, entry.currentZ);
    entry.root.rotation.y = -entry.currentYaw;
    this.group.add(entry.root, entry.worldAuxGroup);
    this.showcaseEntry = entry;
  }

  /**
   * 在酒館吧檯與真皮沙發旁部署 4 位 3D 俱樂部現場觀眾（追球觀賽＋進好球舉手鼓掌歡呼！）
   */
  initClubAudience() {
    for (const a of this.audience) {
      this.group.remove(a.root, a.worldAuxGroup);
    }
    this.audience = [];
    if (!this.modelsLoaded) return;

    const specs = [
      { id: 'aud_1', bodyType: 'male',   hatStyle: 'fedora',  colorIndex: 1, x: -3.25, z: -2.45 },
      { id: 'aud_2', bodyType: 'female', hatStyle: 'fedora',  colorIndex: 3, x: -1.15, z: -2.75 },
      { id: 'aud_3', bodyType: 'male',   hatStyle: 'flatcap', colorIndex: 2, x:  2.55, z: -2.65 },
      { id: 'aud_4', bodyType: 'female', hatStyle: 'fedora',  colorIndex: 4, x: -3.55, z:  1.75 }
    ];
    for (const sp of specs) {
      const entry = this.createRiggedAvatar({ ...sp, name: '', role: 'spectator' }, true);
      entry.currentX = sp.x;
      entry.currentZ = sp.z;
      entry.currentYaw = Math.atan2(-sp.z, -sp.x);
      entry.root.position.set(sp.x, 0, sp.z);
      entry.root.rotation.y = -entry.currentYaw;
      this.group.add(entry.root, entry.worldAuxGroup);
      this.audience.push(entry);
    }
  }

  /**
   * 觸發全場 4 位 3D 觀眾現場鼓掌歡呼或惋惜反應！
   */
  triggerAudienceCheer(kind = 'light') {
    const dur = kind === 'big' ? 2.6 : (kind === 'ooh' ? 1.35 : 1.65);
    this.audience.forEach((a, i) => {
      if (kind === 'light' && i === 3) return; // 普通進球 3 位優雅鼓掌，更自然真實！
      a.cheerKind = kind;
      a.cheerTimer = dur;
    });
  }

  syncMembers(members, modeId, forceRebuild = false) {
    this.pendingMembers = members;
    this.pendingModeId = modeId;
    const activeIds = new Set(members.map(m => m.id));

    for (const [id, entry] of this.avatars.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.root, entry.worldAuxGroup);
        this.disposeEntry(entry);
        this.avatars.delete(id);
      }
    }

    for (const m of members) {
      let entry = this.avatars.get(m.id);
      const wantStyleKey = `${m.bodyType || 'male'}::${m.colorIndex ?? 0}::${m.hatStyle || 'fedora'}::${this.modelsLoaded}`;
      if (entry && (forceRebuild || entry.styleKey !== wantStyleKey)) {
        const savedPose = {
          x: entry.currentX, z: entry.currentZ, yaw: entry.currentYaw,
          pitch: entry.currentPitch, eyeY: entry.currentEyeY
        };
        this.group.remove(entry.root, entry.worldAuxGroup);
        this.disposeEntry(entry);
        this.avatars.delete(m.id);
        entry = null;
        m = { ...m, avatar: savedPose };
      }
      if (!entry) {
        entry = this.createRiggedAvatar(m, false);
        entry.styleKey = wantStyleKey;
        const rawPose = m.avatar || { x: 0, z: 1.5, yaw: -Math.PI / 2, pitch: -0.24, eyeY: 1.56, moving: false };
        const safe = clampAvatarPosition(rawPose.x, rawPose.z, modeId, 0.52);
        entry.currentX = safe.x;
        entry.currentZ = safe.z;
        entry.currentYaw = rawPose.yaw;
        entry.currentPitch = rawPose.pitch;
        entry.currentEyeY = rawPose.eyeY;
        entry.targetX = safe.x;
        entry.targetZ = safe.z;
        entry.targetYaw = rawPose.yaw;
        entry.targetPitch = rawPose.pitch;
        entry.targetEyeY = rawPose.eyeY;
        entry.root.position.set(safe.x, 0, safe.z);
        entry.root.rotation.y = -rawPose.yaw;
        this.group.add(entry.root, entry.worldAuxGroup);
        this.avatars.set(m.id, entry);
      } else {
        if (m.avatar) {
          const safe = clampAvatarPosition(m.avatar.x, m.avatar.z, modeId, 0.52);
          entry.targetX = safe.x;
          entry.targetZ = safe.z;
          entry.targetYaw = m.avatar.yaw;
          entry.targetPitch = m.avatar.pitch;
          entry.targetEyeY = m.avatar.eyeY;
          entry.moving = Boolean(m.avatar.moving);
        }
        if (entry.name !== m.name || entry.role !== m.role) {
          entry.name = m.name;
          entry.role = m.role;
          this.updateNameplate(entry, m.name, m.role === 'spectator' ? '觀戰' : '');
        }
      }
    }
  }

  applyRemotePose(pose, modeId = 'nineball') {
    const entry = this.avatars.get(pose.id);
    if (!entry) return;
    const safe = clampAvatarPosition(pose.x, pose.z, modeId, 0.52);
    entry.targetX = safe.x;
    entry.targetZ = safe.z;
    entry.targetYaw = pose.yaw;
    entry.targetPitch = pose.pitch;
    entry.targetEyeY = pose.eyeY;
    entry.moving = Boolean(pose.moving);
    entry.lastSyncTs = performance.now();
  }

  updateNameplate(entry, name, badge = '') {
    if (!entry.nameplate) return;
    const statusKey = `${name}::${badge}`;
    if (entry.statusBadge === statusKey) return;
    entry.statusBadge = statusKey;

    const c = document.createElement('canvas');
    c.width = 360;
    c.height = 92;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.fillStyle = 'rgba(10, 12, 16, 0.78)';
    ctx.strokeStyle = badge === '擊球中' ? '#d4a64a' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    roundRect(ctx, 14, 14, c.width - 28, c.height - 28, 32);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = entry.colorHex;
    ctx.beginPath();
    ctx.arc(46, c.height / 2, 12, 0, Math.PI * 2);
    ctx.fill();

    const text = badge ? `${name} · ${badge}` : name;
    ctx.fillStyle = '#f4efe6';
    ctx.font = 'bold 26px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 16), 70, c.height / 2 + 1);

    if (entry.nameplateTex) entry.nameplateTex.dispose();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    entry.nameplateTex = tex;
    entry.nameplate.material.map = tex;
    entry.nameplate.material.needsUpdate = true;
  }

  triggerTaunt(memberId, tauntId = 'beckon', label = '😏 就這？來啊！') {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.chalkRubTimer = 0;
    entry.taunt = { id: tauntId, timer: 2.55, duration: 2.55 };
    this.updateTauntBubble(entry, label);
    if (entry.tauntBubble) entry.tauntBubble.visible = true;
  }

  triggerChalkRub(memberId) {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.chalkRubTimer = 1.45;
  }

  updateTauntBubble(entry, label) {
    if (!entry.tauntBubble) return;
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 148;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.fillStyle = 'rgba(14, 11, 10, 0.92)';
    ctx.strokeStyle = '#e5b95c';
    ctx.lineWidth = 4;
    roundRect(ctx, 18, 12, c.width - 36, 98, 28);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(c.width / 2 - 14, 108);
    ctx.lineTo(c.width / 2, 134);
    ctx.lineTo(c.width / 2 + 14, 108);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.font = '800 34px "Segoe UI", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(label || '').slice(0, 14), c.width / 2, 62);

    if (entry.tauntBubbleTex) entry.tauntBubbleTex.dispose();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    entry.tauntBubbleTex = tex;
    entry.tauntBubble.material.map = tex;
    entry.tauntBubble.material.opacity = 1;
    entry.tauntBubble.material.needsUpdate = true;
  }

  computeShooterStance(cueX, cueZ, angle, modeId) {
    const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
    const blockX = mode.table.length / 2 + 0.44;
    const blockZ = mode.table.width / 2 + 0.44;
    const bx = -Math.cos(angle);
    const bz = -Math.sin(angle);
    const lx = Math.sin(angle);
    const lz = -Math.cos(angle);

    let dist = 0.94;
    const sideOffset = 0.22;
    let px = cueX + bx * dist + lx * sideOffset;
    let pz = cueZ + bz * dist + lz * sideOffset;

    if (Math.abs(px) < blockX && Math.abs(pz) < blockZ) {
      let tExit = Infinity;
      const ox = cueX + lx * sideOffset;
      const oz = cueZ + lz * sideOffset;
      if (bx > 1e-5) tExit = Math.min(tExit, (blockX - ox) / bx);
      if (bx < -1e-5) tExit = Math.min(tExit, (-blockX - ox) / bx);
      if (bz > 1e-5) tExit = Math.min(tExit, (blockZ - oz) / bz);
      if (bz < -1e-5) tExit = Math.min(tExit, (-blockZ - oz) / bz);
      if (Number.isFinite(tExit) && tExit > dist) {
        dist = Math.min(tExit + 0.08, 2.35);
        px = ox + bx * dist;
        pz = oz + bz * dist;
      }
    }

    const clamped = clampAvatarPosition(px, pz, modeId, 0.50);
    return { x: clamped.x, z: clamped.z, yaw: angle };
  }

  solveTwoBonePoints(startWorld, targetWorld, poleHintWorld, L1, L2) {
    const toTarget = TEMP_V1.subVectors(targetWorld, startWorld);
    const rawDist = toTarget.length();
    const maxReach = L1 + L2 - 0.008;
    const dist = Math.max(0.06, Math.min(maxReach, rawDist));
    const dir = TEMP_V2.copy(toTarget).divideScalar(rawDist > 1e-5 ? rawDist : 1);

    const cosA = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    const bendDir = TEMP_V3.copy(poleHintWorld).addScaledVector(dir, -poleHintWorld.dot(dir));
    if (bendDir.lengthSq() < 1e-5) bendDir.set(0, 1, 0);
    bendDir.normalize();

    const mid = new THREE.Vector3()
      .copy(startWorld)
      .addScaledVector(dir, L1 * cosA)
      .addScaledVector(bendDir, L1 * sinA);

    const end = new THREE.Vector3()
      .copy(startWorld)
      .addScaledVector(dir, dist);

    return { mid, end };
  }

  /**
   * 世界空間骨骼精準對向工具：無視 Blender/Mixamo 局部軸向差異，將 bone → childBone 精準旋轉指向 targetWorldPos！
   */
  aimBoneToWorld(bone, childBone, targetWorldPos) {
    if (!bone || !childBone || !bone.parent) return;
    bone.updateMatrixWorld(true);
    const bPos = new THREE.Vector3();
    const cPos = new THREE.Vector3();
    bone.getWorldPosition(bPos);
    childBone.getWorldPosition(cPos);
    const curDir = cPos.sub(bPos);
    const wantDir = TEMP_V4.subVectors(targetWorldPos, bPos);
    if (curDir.lengthSq() < 1e-8 || wantDir.lengthSq() < 1e-8) return;
    curDir.normalize();
    wantDir.normalize();

    TEMP_Q1.setFromUnitVectors(curDir, wantDir);
    bone.getWorldQuaternion(TEMP_Q2);
    bone.parent.getWorldQuaternion(TEMP_Q3);
    bone.quaternion.copy(TEMP_Q3.invert().multiply(TEMP_Q1).multiply(TEMP_Q2));
    bone.updateMatrixWorld(true);
  }

  /**
   * 繞世界座標軸旋轉單一骨骼（於其初始綁定姿態之上平順疊加前傾、側身與轉頭！）
   */
  applyWorldAxisRotation(bone, axisWorld, angleRad) {
    if (!bone || !bone.parent || Math.abs(angleRad) < 1e-5) return;
    bone.updateMatrixWorld(true);
    TEMP_Q1.setFromAxisAngle(axisWorld, angleRad);
    bone.getWorldQuaternion(TEMP_Q2);
    bone.parent.getWorldQuaternion(TEMP_Q3);
    bone.quaternion.copy(TEMP_Q3.invert().multiply(TEMP_Q1).multiply(TEMP_Q2));
    bone.updateMatrixWorld(true);
  }

  resetEntryBindPose(entry) {
    for (const [bone, q] of entry.bindQuats.entries()) {
      bone.quaternion.copy(q);
    }
  }

  solveArmIK(entry, side, targetWorld, poleWorld, fingerPose = 'neutral') {
    const b = entry.bones;
    const upper = b[`UpperArm.${side}`];
    const lower = b[`LowerArm.${side}`];
    const hand = b[`Hand.${side}`];
    if (!upper || !lower || !hand) return;

    upper.updateMatrixWorld(true);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    upper.getWorldPosition(p0);
    lower.getWorldPosition(p1);
    hand.getWorldPosition(p2);

    const L1 = Math.max(0.12, p0.distanceTo(p1));
    const L2 = Math.max(0.12, p1.distanceTo(p2));
    const pts = this.solveTwoBonePoints(p0, targetWorld, poleWorld, L1, L2);

    this.aimBoneToWorld(upper, lower, pts.mid);
    this.aimBoneToWorld(lower, hand, pts.end);

    // 真實五指關節姿態（張指 Open Bridge / 曲指握桿 / 自然放鬆！）
    const fingers = side === 'L' ? entry.fingerBonesL : entry.fingerBonesR;
    for (const fb of fingers) {
      const baseQ = entry.bindQuats.get(fb);
      if (!baseQ) continue;
      fb.quaternion.copy(baseQ);
      if (fingerPose === 'grip') {
        fb.rotateX(0.72);
      } else if (fingerPose === 'open_bridge') {
        if (fb.name.startsWith('Thumb')) fb.rotateZ(side === 'L' ? -0.35 : 0.35);
        else fb.rotateX(-0.12);
      } else {
        fb.rotateX(0.18);
      }
    }
  }

  solveLegIK(entry, side, footTargetWorld, kneePoleWorld) {
    const b = entry.bones;
    const upper = b[`UpperLeg.${side}`];
    const lower = b[`LowerLeg.${side}`];
    const foot = b[`Foot.${side}`];
    if (!upper || !lower || !foot) return;

    upper.updateMatrixWorld(true);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    upper.getWorldPosition(p0);
    lower.getWorldPosition(p1);
    foot.getWorldPosition(p2);

    const L1 = Math.max(0.25, p0.distanceTo(p1));
    const L2 = Math.max(0.25, p1.distanceTo(p2));
    const pts = this.solveTwoBonePoints(p0, footTargetWorld, kneePoleWorld, L1, L2);

    this.aimBoneToWorld(upper, lower, pts.mid);
    this.aimBoneToWorld(lower, foot, pts.end);
  }

  triggerShooterFollowThrough(shooterId, cueAnchor) {
    const entry = this.avatars.get(shooterId);
    if (!entry || !cueAnchor) return;
    entry.followThroughTimer = 0.45;
    entry.lastStrikeTip.copy(cueAnchor.tipPos);
    entry.lastStrikeDir.copy(cueAnchor.dir);
  }

  update(dt, ctx) {
    const now = performance.now();

    // 1. 更新首頁預覽舞台 3D 西裝角色（僅於非球局大廳時顯示！）
    if (this.showcaseEntry) {
      const showShowcase = Boolean(ctx?.phase === 'lobby' && this.avatars.size === 0);
      this.showcaseEntry.root.visible = showShowcase;
      this.showcaseEntry.worldAuxGroup.visible = false;
      if (showShowcase && this.showcaseEntry.hasGLB) {
        this.updateIdleOrAudiencePose(this.showcaseEntry, dt, now, null, true);
      }
    }

    // 2. 更新 4 位吧檯／沙發區 3D 俱樂部現場觀眾（追球＋鼓掌歡呼！）
    for (const aud of this.audience) {
      aud.root.visible = true;
      aud.worldAuxGroup.visible = false;
      if (aud.hasGLB) {
        this.updateIdleOrAudiencePose(aud, dt, now, ctx?.balls, false);
      }
    }

    if (!ctx) return;
    const {
      modeId,
      viewerId,
      cameraMode,
      shooterId,
      phase,
      cueBall,
      shooterAimAngle,
      shooterInWalkMode,
      local2pMode,
      cueAnchor,
      cameraPos
    } = ctx;

    for (const entry of this.avatars.values()) {
      const effectiveViewerId = local2pMode ? shooterId : viewerId;
      const isViewer = entry.id === effectiveViewerId;

      if (entry.followThroughTimer > 0) {
        entry.followThroughTimer = Math.max(0, entry.followThroughTimer - dt);
      }

      const isFollowingThrough = entry.id === shooterId && entry.followThroughTimer > 0 && phase === 'simulating';
      const isShootingNow =
        entry.id === shooterId &&
        ((phase === 'aiming' && cueBall && !cueBall.pocketed && !(isViewer && shooterInWalkMode)) || isFollowingThrough);

      if (entry.taunt?.timer > 0) {
        if (isShootingNow && (cueAnchor?.isStriking || (cueAnchor?.power || 0) > 0.03)) entry.taunt.timer = 0;
        else entry.taunt.timer = Math.max(0, entry.taunt.timer - dt);
      }
      if (entry.chalkRubTimer > 0) {
        if (isShootingNow && (cueAnchor?.isStriking || (cueAnchor?.power || 0) > 0.03)) entry.chalkRubTimer = 0;
        else entry.chalkRubTimer = Math.max(0, entry.chalkRubTimer - dt);
      }

      const isTaunting = (entry.taunt?.timer || 0) > 0;
      const isChalking = !isTaunting && (entry.chalkRubTimer || 0) > 0;
      const chalkU = isChalking ? 1 - (entry.chalkRubTimer / 1.45) : 0;
      const tauntU = isTaunting ? 1 - (entry.taunt.timer / entry.taunt.duration) : 0;
      const tauntEnv = isTaunting ? Math.min(1, tauntU * 5.2, (1 - tauntU) * 4.6) : 0;
      const tauntId = isTaunting ? entry.taunt.id : null;

      if (entry.chalkRubCube) entry.chalkRubCube.visible = isChalking;
      if (entry.chalkCueMesh) entry.chalkCueMesh.visible = isChalking;

      const isTauntPreviewSelf = ctx.tauntPreviewId === entry.id && isTaunting;
      let hide = isViewer && (cameraMode === 'fp' || cameraMode === 'walk') && !isTauntPreviewSelf;
      if (!hide && !isTauntPreviewSelf && cameraPos && (cameraMode === 'fp' || cameraMode === 'walk')) {
        const dCam = Math.hypot(entry.currentX - cameraPos.x, entry.currentZ - cameraPos.z);
        if (dCam < 0.46) hide = true;
      }

      entry.root.visible = !hide;
      entry.worldAuxGroup.visible = !hide;

      if (entry.tauntBubble) {
        entry.tauntBubble.visible = !hide && isTaunting;
        if (isTaunting) {
          const popScale = Math.min(1, tauntU * 7.5);
          const bounce = popScale < 1 ? (0.4 + Math.sin(popScale * Math.PI * 0.65) * 0.68) : 1;
          entry.tauntBubble.scale.set(0.84 * bounce, 0.26 * bounce, 1);
          entry.tauntBubble.position.y = 2.04 + Math.sin(tauntU * Math.PI * 4) * 0.025;
          entry.tauntBubble.material.opacity = Math.min(1, (1 - tauntU) * 5.0);
        }
      }

      const badge = isTaunting
        ? '嘲諷中'
        : (isChalking ? '擦巧克中' : (isShootingNow ? '擊球中' : (entry.role === 'spectator' ? '觀戰' : '')));
      this.updateNameplate(entry, entry.name, badge);

      const effectiveShooting = isShootingNow && !isTaunting && !isChalking;

      let goalX = entry.targetX;
      let goalZ = entry.targetZ;
      let goalYaw = entry.targetYaw;
      let goalPitch = entry.targetPitch;

      if (effectiveShooting) {
        if (!isFollowingThrough && cueBall) {
          const stance = this.computeShooterStance(cueBall.x, cueBall.z, shooterAimAngle, modeId);
          goalX = stance.x;
          goalZ = stance.z;
          goalYaw = stance.yaw;
        } else {
          goalX = entry.currentX;
          goalZ = entry.currentZ;
          goalYaw = entry.currentYaw;
        }
        goalPitch = -0.26;
      } else if ((isTaunting || isChalking) && isShootingNow && cueBall) {
        const stance = this.computeShooterStance(cueBall.x, cueBall.z, shooterAimAngle, modeId);
        goalX = stance.x;
        goalZ = stance.z;
        goalYaw = stance.yaw;
        goalPitch = isChalking ? -0.24 : -0.06;
      } else if ((local2pMode || entry.isAI) && entry.id !== shooterId && cueBall) {
        const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
        const slot = entry.slotIndex || 0;
        const spots = [
          { x: mode.table.length / 2 + 0.78, z: -0.48 },
          { x: -(mode.table.length / 2 + 0.78), z: 0.48 },
          { x: mode.table.length * 0.28, z: mode.table.width / 2 + 0.78 },
          { x: -mode.table.length * 0.28, z: -(mode.table.width / 2 + 0.78) }
        ];
        // 讓觀戰中的對手永遠站在與擊球者保持優雅社交距離的另一側，絕不擠在擊球手旁邊！
        const shooterStance = this.computeShooterStance(cueBall.x, cueBall.z, shooterAimAngle, modeId);
        let pick = spots[slot % spots.length];
        let bestScore = -Infinity;
        for (let si = 0; si < spots.length; si++) {
          const sp = spots[(si + slot) % spots.length];
          const dShooter = Math.hypot(sp.x - shooterStance.x, sp.z - shooterStance.z);
          if (dShooter > bestScore) { bestScore = dShooter; pick = sp; }
        }
        const safe = clampAvatarPosition(pick.x, pick.z, modeId, 0.52);
        goalX = safe.x;
        goalZ = safe.z;
        goalYaw = Math.atan2(cueBall.z - goalZ, cueBall.x - goalX);
        goalPitch = -0.22;
      }

      // 方案 1A 零滑步：遠距直接瞬移定位 → 0.42 秒平滑壓低進 40° 職業架桿！
      const safeGoal = clampAvatarPosition(goalX, goalZ, modeId, 0.50);
      const rawGoalDist = Math.hypot(safeGoal.x - entry.currentX, safeGoal.z - entry.currentZ);
      const isRemoteHumanWalking = !isShootingNow && entry.moving && (now - entry.lastSyncTs < 320);

      let didTeleportSnap = false;
      const shouldSnap = !isRemoteHumanWalking && rawGoalDist > 0.45 && (isShootingNow || entry.isAI || local2pMode);
      const prevX = entry.currentX;
      const prevZ = entry.currentZ;

      if (shouldSnap) {
        entry.currentX = safeGoal.x;
        entry.currentZ = safeGoal.z;
        entry.currentYaw = goalYaw;
        if (effectiveShooting) entry.stanceBlend = 0;
        didTeleportSnap = true;
      } else if (rawGoalDist > 0.008) {
        const step = Math.min(rawGoalDist, (isShootingNow ? 2.4 : 2.35) * dt);
        entry.currentX += ((safeGoal.x - entry.currentX) / rawGoalDist) * step;
        entry.currentZ += ((safeGoal.z - entry.currentZ) / rawGoalDist) * step;
      }

      const finalSafe = clampAvatarPosition(entry.currentX, entry.currentZ, modeId, 0.50);
      entry.currentX = finalSafe.x;
      entry.currentZ = finalSafe.z;

      const targetStance = effectiveShooting ? 1 : 0;
      const blendRate = effectiveShooting ? (dt / 0.42) : (dt / 0.36);
      if (entry.stanceBlend < targetStance) entry.stanceBlend = Math.min(1, entry.stanceBlend + blendRate);
      else if (entry.stanceBlend > targetStance) entry.stanceBlend = Math.max(0, entry.stanceBlend - blendRate);
      entry.wasShooting = effectiveShooting;
      const sb = entry.stanceBlend * entry.stanceBlend * (3 - 2 * entry.stanceBlend);

      const moveSpeed = didTeleportSnap ? 0 : Math.hypot(entry.currentX - prevX, entry.currentZ - prevZ) / Math.max(dt, 0.001);
      const isActivelyWalking = !didTeleportSnap && !effectiveShooting && (moveSpeed > 0.14 || isRemoteHumanWalking);

      if (!didTeleportSnap) {
        entry.currentYaw = lerpAngle(entry.currentYaw, goalYaw, Math.min(1, dt * 11));
      }
      entry.currentPitch += (goalPitch - entry.currentPitch) * Math.min(1, dt * 10);
      entry.currentEyeY += (entry.targetEyeY - entry.currentEyeY) * Math.min(1, dt * 10);

      if (isActivelyWalking) entry.walkCycle += dt * Math.min(11, 5.5 + moveSpeed * 2.5);
      else entry.walkCycle += dt * 1.4;

      const walkBob = isActivelyWalking ? Math.abs(Math.sin(entry.walkCycle)) * 0.022 : 0;
      const stanceDrop = -0.075 * sb;
      entry.root.position.set(entry.currentX, walkBob + stanceDrop, entry.currentZ);
      entry.root.rotation.y = -entry.currentYaw;
      if (entry.nameplate) entry.nameplate.position.y = 2.08 - 0.36 * sb;

      if (hide || !entry.hasGLB) continue;

      // ---------- 驅動真實 49/51 骨人形骨架！ ----------
      this.resetEntryBindPose(entry);
      entry.root.updateMatrixWorld(true);

      const fwdX = Math.cos(entry.currentYaw);
      const fwdZ = Math.sin(entry.currentYaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const rightAxis = new THREE.Vector3(rightX, 0, rightZ);
      const upAxis = new THREE.Vector3(0, 1, 0);

      const b = entry.bones;
      const idleBreath = Math.sin(now * 0.0022 + entry.walkCycle * 0.1) * 0.012;
      const crouchRatio = Math.max(0, Math.min(1, (1.56 - entry.currentEyeY) / 0.44));

      // 1) 脊椎前傾＋40° 職業側身扭轉（Abdomen + Torso + Chest 分層平滑彎折，零折斷！）
      let leanAngle = effectiveShooting ? (0.92 * sb) : (crouchRatio * 0.45);
      let twistAngle = -0.68 * sb; // ~39° 職業側身角，球桿從右胯外側滑過絕不穿胸！
      let headPitchAdj = 0.74 * sb;
      let headYawAdj = 0.62 * sb;

      if (isTaunting) {
        if (tauntId === 'beckon') { leanAngle = -0.14 * tauntEnv; twistAngle = 0.22 * tauntEnv; }
        else if (tauntId === 'hattip') { leanAngle = 0.18 * tauntEnv; twistAngle = -0.18 * tauntEnv; }
        else if (tauntId === 'yawn' && tauntU >= 0.5) { leanAngle = -0.12 * Math.sin(((tauntU - 0.5) / 0.5) * Math.PI); }
      } else if (phase === 'simulating' && !isChalking && !effectiveShooting && ctx.balls?.length) {
        // 站在一旁即時轉頭追看球路！
        let focusBall = cueBall && !cueBall.pocketed ? cueBall : null;
        let maxSpd = 0.05;
        for (const ball of ctx.balls) {
          if (ball.pocketed) continue;
          const spd = Math.hypot(ball.vx || 0, ball.vz || 0);
          if (spd > maxSpd) { maxSpd = spd; focusBall = ball; }
        }
        if (focusBall) {
          const toYaw = Math.atan2(focusBall.z - entry.currentZ, focusBall.x - entry.currentX);
          let rel = ((toYaw - entry.currentYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (rel < -Math.PI) rel += Math.PI * 2;
          headYawAdj = Math.max(-0.65, Math.min(0.65, -rel));
          headPitchAdj = -0.22;
        }
      }

      const totalLean = leanAngle + idleBreath;
      // 右手定則：繞 rightAxis 負角度為「向前俯身」，正角度為「抬頭仰起」
      this.applyWorldAxisRotation(b.Abdomen, rightAxis, -totalLean * 0.34);
      this.applyWorldAxisRotation(b.Abdomen, upAxis, twistAngle * 0.30);
      this.applyWorldAxisRotation(b.Torso, rightAxis, -totalLean * 0.36);
      this.applyWorldAxisRotation(b.Torso, upAxis, twistAngle * 0.38);
      this.applyWorldAxisRotation(b.Chest, rightAxis, -totalLean * 0.30);
      this.applyWorldAxisRotation(b.Chest, upAxis, twistAngle * 0.32);

      // 2) 頸部與頭部：擊球時抬頭回轉、眼睛與下巴精準鎖在球桿正上方直視球路！
      this.applyWorldAxisRotation(b.Neck, upAxis, headYawAdj * 0.42);
      this.applyWorldAxisRotation(b.Neck, rightAxis, headPitchAdj * 0.45);
      this.applyWorldAxisRotation(b.Head, upAxis, headYawAdj * 0.58);
      this.applyWorldAxisRotation(b.Head, rightAxis, headPitchAdj * 0.55);

      entry.root.updateMatrixWorld(true);

      // 3) 雙腿 2-Bone IK（40° 弓箭步 / 走路步態 / 筆直站立！）
      const kneePole = new THREE.Vector3(fwdX, 0.12, fwdZ);
      if (sb > 0.04 && !isActivelyWalking) {
        const lFoot = new THREE.Vector3(
          entry.currentX + fwdX * (0.24 * sb) - rightX * (0.105 + 0.05 * sb),
          0.06,
          entry.currentZ + fwdZ * (0.24 * sb) - rightZ * (0.105 + 0.05 * sb)
        );
        const rFoot = new THREE.Vector3(
          entry.currentX - fwdX * (0.25 * sb) + rightX * (0.105 + 0.12 * sb),
          0.06,
          entry.currentZ - fwdZ * (0.25 * sb) + rightZ * (0.105 + 0.12 * sb)
        );
        this.solveLegIK(entry, 'L', lFoot, kneePole);
        this.solveLegIK(entry, 'R', rFoot, kneePole);
      } else if (isActivelyWalking) {
        const stride = Math.sin(entry.walkCycle) * 0.25;
        const lLift = Math.max(0, Math.cos(entry.walkCycle)) * 0.08;
        const rLift = Math.max(0, -Math.cos(entry.walkCycle)) * 0.08;
        this.solveLegIK(entry, 'L', new THREE.Vector3(entry.currentX + fwdX * stride - rightX * 0.10, 0.06 + lLift, entry.currentZ + fwdZ * stride - rightZ * 0.10), kneePole);
        this.solveLegIK(entry, 'R', new THREE.Vector3(entry.currentX - fwdX * stride + rightX * 0.10, 0.06 + rLift, entry.currentZ - fwdZ * stride + rightZ * 0.10), kneePole);
      }
      // 站立靜止時保持模型原裝筆直修長西裝褲！（零彎膝怪象！）

      // 4) 雙臂 2-Bone IK（40° 擊球＋90° 鐘擺＋智慧三態手架 / 嘲諷 / 擦巧克 / 自然垂手）
      const lShoulderPos = new THREE.Vector3();
      const rShoulderPos = new THREE.Vector3();
      b['UpperArm.L']?.getWorldPosition(lShoulderPos);
      b['UpperArm.R']?.getWorldPosition(rShoulderPos);

      if (effectiveShooting && (cueAnchor || isFollowingThrough)) {
        const tipPos = isFollowingThrough ? entry.lastStrikeTip : cueAnchor.tipPos;
        const cueDir = isFollowingThrough ? entry.lastStrikeDir : cueAnchor.dir;
        const pullAmount = isFollowingThrough
          ? -0.17
          : (cueAnchor.isStriking
            ? cueAnchor.pull
            : (cueAnchor.power > 0.01
              ? cueAnchor.pull
              : 0.025 + (Math.sin(now * 0.0044 + entry.featherPhase) * 0.5 + 0.5) * 0.055));

        const rAlong = new THREE.Vector3().subVectors(tipPos, rShoulderPos).dot(cueDir);
        const lAlong = new THREE.Vector3().subVectors(tipPos, lShoulderPos).dot(cueDir);
        const modeTable = (GAME_MODES[modeId] || GAME_MODES.nineball).table;
        const halfL = modeTable.length / 2;
        const halfW = modeTable.width / 2;
        const isHighElev = -cueDir.y > 0.26;
        // 僅於極遠無法徒手架桿的球位（> 1.05m）才自動部署黃銅架桿器，一般開球與常規球路直接以雙手緊握球桿與手架！
        const useRest = lAlong > 1.05 && !isHighElev;
        let bridgeTarget;
        let lPose = 'open_bridge';

        if (useRest && entry.restGroup) {
          lPose = 'grip';
          const restPos = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -0.26);
          entry.restGroup.visible = true;
          entry.restGroup.position.set(restPos.x, TABLE_SURFACE_Y, restPos.z);
          entry.restGroup.rotation.set(0, -Math.atan2(cueDir.z, cueDir.x) - 0.14, 0);
          const restAng = Math.atan2(cueDir.z, cueDir.x) + 0.14;
          bridgeTarget = new THREE.Vector3(
            restPos.x - Math.cos(restAng) * 0.56,
            TABLE_SURFACE_Y + 0.095,
            restPos.z - Math.sin(restAng) * 0.56
          );
        } else {
          if (entry.restGroup) entry.restGroup.visible = false;
          const bridgeBack = isHighElev
            ? Math.max(0.18, Math.min(0.45, lAlong - 0.34))
            : Math.max(0.22, Math.min(0.62, lAlong - 0.38));
          bridgeTarget = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -bridgeBack);
          const nearRail = Math.abs(bridgeTarget.x) > halfL - 0.055 || Math.abs(bridgeTarget.z) > halfW - 0.055;
          bridgeTarget.y = Math.max(nearRail ? (TABLE_SURFACE_Y + 0.052) : (TABLE_SURFACE_Y + 0.025), bridgeTarget.y - 0.004);
        }

        const baseGrip = Math.max(0.66, Math.min(isHighElev ? 1.04 : 1.24, rAlong + 0.05));
        const gripBack = Math.max(0.56, Math.min(isHighElev ? 1.18 : 1.40, baseGrip + pullAmount));
        const gripTarget = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -gripBack);
        gripTarget.y = Math.max(TABLE_SURFACE_Y + 0.045, Math.min(rShoulderPos.y + 0.54, gripTarget.y));

        if (sb < 0.999) {
          const standL = new THREE.Vector3(lShoulderPos.x + fwdX * 0.04 - rightX * 0.06, lShoulderPos.y - 0.38, lShoulderPos.z + fwdZ * 0.04 - rightZ * 0.06);
          const standR = new THREE.Vector3(rShoulderPos.x + fwdX * 0.04 + rightX * 0.06, rShoulderPos.y - 0.38, rShoulderPos.z + fwdZ * 0.04 + rightZ * 0.06);
          bridgeTarget.lerpVectors(standL, bridgeTarget, sb);
          gripTarget.lerpVectors(standR, gripTarget, sb);
        }

        const leftPole = new THREE.Vector3(-rightX * 0.85, 0.55, -rightZ * 0.85);
        const rightPole = new THREE.Vector3(-cueDir.x * 0.24 + rightX * 0.08, 1.0, -cueDir.z * 0.24 + rightZ * 0.08);

        this.solveArmIK(entry, 'L', bridgeTarget, leftPole, sb > 0.6 ? lPose : 'neutral');
        this.solveArmIK(entry, 'R', gripTarget, rightPole, sb > 0.6 ? 'grip' : 'neutral');
      } else if (isTaunting) {
        if (entry.restGroup) entry.restGroup.visible = false;
        let lHand, rHand, lPole, rPole;
        if (tauntId === 'beckon') {
          const curl = Math.sin(tauntU * Math.PI * 8);
          lHand = new THREE.Vector3(lShoulderPos.x - rightX * 0.08, lShoulderPos.y - 0.45, lShoulderPos.z - rightZ * 0.08);
          rHand = new THREE.Vector3(rShoulderPos.x + fwdX * (0.34 - curl * 0.10) - rightX * 0.04, rShoulderPos.y + 0.04 + curl * 0.08, rShoulderPos.z + fwdZ * (0.34 - curl * 0.10) - rightZ * 0.04);
          lPole = new THREE.Vector3(-rightX, -0.2, -rightZ);
          rPole = new THREE.Vector3(rightX * 0.65, -0.5, rightZ * 0.65);
        } else if (tauntId === 'clap') {
          const sep = 0.03 + Math.pow(Math.abs(Math.sin(tauntU * Math.PI * 3)), 0.72) * 0.16;
          const mx = (lShoulderPos.x + rShoulderPos.x) * 0.5 + fwdX * 0.34;
          const mz = (lShoulderPos.z + rShoulderPos.z) * 0.5 + fwdZ * 0.34;
          const my = (lShoulderPos.y + rShoulderPos.y) * 0.5 - 0.14;
          lHand = new THREE.Vector3(mx - rightX * sep, my, mz - rightZ * sep);
          rHand = new THREE.Vector3(mx + rightX * sep, my, mz + rightZ * sep);
          lPole = new THREE.Vector3(-rightX * 0.85, -0.65, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.65, rightZ * 0.85);
        } else if (tauntId === 'hattip') {
          lHand = new THREE.Vector3(lShoulderPos.x + fwdX * 0.18 - rightX * 0.32, lShoulderPos.y - 0.18, lShoulderPos.z + fwdZ * 0.18 - rightZ * 0.32);
          rHand = new THREE.Vector3(rShoulderPos.x + fwdX * 0.16 - rightX * 0.02, rShoulderPos.y + 0.30 * tauntEnv, rShoulderPos.z + fwdZ * 0.16 - rightZ * 0.02);
          lPole = new THREE.Vector3(-rightX * 0.8, -0.5, -rightZ * 0.8);
          rPole = new THREE.Vector3(rightX * 0.9, 0.25, rightZ * 0.9);
        } else {
          const watchPhase = tauntU < 0.52 ? 1 : Math.max(0, 1 - (tauntU - 0.52) * 5);
          const yawnPhase = tauntU >= 0.45 ? Math.sin(Math.min(1, (tauntU - 0.45) / 0.55) * Math.PI) : 0;
          lHand = new THREE.Vector3(lShoulderPos.x + fwdX * (0.06 + 0.28 * watchPhase) + rightX * (0.14 * watchPhase - 0.04), lShoulderPos.y - 0.54 + 0.46 * watchPhase, lShoulderPos.z + fwdZ * (0.06 + 0.28 * watchPhase) + rightZ * (0.14 * watchPhase - 0.04));
          rHand = new THREE.Vector3(rShoulderPos.x + fwdX * (0.06 + 0.20 * yawnPhase) - rightX * (0.12 * yawnPhase - 0.04), rShoulderPos.y - 0.54 + 0.62 * yawnPhase, rShoulderPos.z + fwdZ * (0.06 + 0.20 * yawnPhase) - rightZ * (0.12 * yawnPhase - 0.04));
          lPole = new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85);
        }
        this.solveArmIK(entry, 'L', lHand, lPole, 'neutral');
        this.solveArmIK(entry, 'R', rHand, rPole, 'neutral');
      } else if (isChalking) {
        if (entry.restGroup) entry.restGroup.visible = false;
        const rubAng = chalkU * Math.PI * 6;
        const tx = (lShoulderPos.x + rShoulderPos.x) * 0.5 + fwdX * 0.34 - rightX * 0.04;
        const tz = (lShoulderPos.z + rShoulderPos.z) * 0.5 + fwdZ * 0.34 - rightZ * 0.04;
        const ty = (lShoulderPos.y + rShoulderPos.y) * 0.5 - 0.14;
        this.solveArmIK(entry, 'L', new THREE.Vector3(tx, ty - 0.12, tz), new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85), 'grip');
        this.solveArmIK(entry, 'R', new THREE.Vector3(tx + rightX * Math.cos(rubAng) * 0.04, ty + 0.04, tz + rightZ * Math.cos(rubAng) * 0.04), new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85), 'grip');
      } else {
        if (entry.restGroup) entry.restGroup.visible = false;
        // 站立或走動時讓雙肩微微下垂更自然（告別僵硬 T-pose 平肩！）
        const fwdAxis = new THREE.Vector3(fwdX, 0, fwdZ);
        this.applyWorldAxisRotation(b['Shoulder.L'], fwdAxis, -0.15);
        this.applyWorldAxisRotation(b['Shoulder.R'], fwdAxis, 0.15);
        entry.root.updateMatrixWorld(true);
        b['UpperArm.L']?.getWorldPosition(lShoulderPos);
        b['UpperArm.R']?.getWorldPosition(rShoulderPos);

        const isWin = phase === 'frame_over' && ctx.winnerId === entry.id;
        const armSwing = isActivelyWalking ? Math.sin(entry.walkCycle) * 0.18 : 0;
        const lHand = new THREE.Vector3(
          lShoulderPos.x + fwdX * (0.04 - armSwing) - rightX * 0.05,
          lShoulderPos.y - 0.39 + Math.abs(armSwing) * 0.04,
          lShoulderPos.z + fwdZ * (0.04 - armSwing) - rightZ * 0.05
        );
        const rHand = isWin
          ? new THREE.Vector3(rShoulderPos.x + fwdX * 0.14 + rightX * 0.08, rShoulderPos.y + 0.24 + Math.sin(now * 0.006) * 0.03, rShoulderPos.z + fwdZ * 0.14 + rightZ * 0.08)
          : new THREE.Vector3(
              rShoulderPos.x + fwdX * (0.04 + armSwing) + rightX * 0.05,
              rShoulderPos.y - 0.39 + Math.abs(armSwing) * 0.04,
              rShoulderPos.z + fwdZ * (0.04 + armSwing) + rightZ * 0.05
            );
        const lPole = new THREE.Vector3(-fwdX * 0.85 - rightX * 0.25, -0.15, -fwdZ * 0.85 - rightZ * 0.25);
        const rPole = new THREE.Vector3(-fwdX * 0.85 + rightX * 0.25, -0.15, -fwdZ * 0.85 + rightZ * 0.25);
        this.solveArmIK(entry, 'L', lHand, lPole, 'neutral');
        this.solveArmIK(entry, 'R', rHand, rPole, 'neutral');
      }
    }
  }

  /**
   * 驅動首頁預覽角色＆4 位俱樂部現場觀眾（優雅呼吸、追球轉頭、進球舉手鼓掌歡呼！）
   */
  updateIdleOrAudiencePose(entry, dt, now, balls, isShowcase) {
    if (entry.cheerTimer > 0) entry.cheerTimer = Math.max(0, entry.cheerTimer - dt);
    const cheering = entry.cheerTimer > 0;
    const bounce = (cheering && entry.cheerKind === 'big') ? Math.abs(Math.sin(now * 0.011 + entry.slotIndex)) * 0.045 : 0;

    if (isShowcase) {
      entry.currentYaw = 0.88 + Math.sin(now * 0.0005) * 0.12;
    }
    entry.root.position.set(entry.currentX, bounce, entry.currentZ);
    entry.root.rotation.y = -entry.currentYaw;

    this.resetEntryBindPose(entry);
    entry.root.updateMatrixWorld(true);

    const b = entry.bones;
    const fwdX = Math.cos(entry.currentYaw);
    const fwdZ = Math.sin(entry.currentYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const rightAxis = new THREE.Vector3(rightX, 0, rightZ);
    const fwdAxis = new THREE.Vector3(fwdX, 0, fwdZ);
    const upAxis = new THREE.Vector3(0, 1, 0);

    const breath = Math.sin(now * 0.002 + entry.slotIndex * 1.4) * 0.015;
    this.applyWorldAxisRotation(b.Chest, rightAxis, -(breath + (cheering && entry.cheerKind === 'ooh' ? 0.12 : 0)));
    if (!cheering) {
      this.applyWorldAxisRotation(b['Shoulder.L'], fwdAxis, -0.15);
      this.applyWorldAxisRotation(b['Shoulder.R'], fwdAxis, 0.15);
    }

    // 場邊觀眾追球轉頭看比賽！
    if (!isShowcase && balls?.length) {
      let focus = null;
      let maxSpd = 0.06;
      for (const ball of balls) {
        if (ball.pocketed) continue;
        const spd = Math.hypot(ball.vx || 0, ball.vz || 0);
        if (spd > maxSpd) { maxSpd = spd; focus = ball; }
      }
      if (focus) {
        const toYaw = Math.atan2(focus.z - entry.currentZ, focus.x - entry.currentX);
        let rel = ((toYaw - entry.currentYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (rel < -Math.PI) rel += Math.PI * 2;
        this.applyWorldAxisRotation(b.Head, upAxis, Math.max(-0.55, Math.min(0.55, -rel)));
      }
    }

    entry.root.updateMatrixWorld(true);
    const lSh = new THREE.Vector3();
    const rSh = new THREE.Vector3();
    b['UpperArm.L']?.getWorldPosition(lSh);
    b['UpperArm.R']?.getWorldPosition(rSh);

    if (cheering && entry.cheerKind === 'big') {
      // 全場觀眾熱烈高舉雙手鼓掌歡呼！
      const clapWave = Math.abs(Math.sin(now * 0.016 + entry.slotIndex));
      const sep = 0.03 + clapWave * 0.17;
      const mx = (lSh.x + rSh.x) * 0.5 + fwdX * 0.28;
      const mz = (lSh.z + rSh.z) * 0.5 + fwdZ * 0.28;
      const my = (lSh.y + rSh.y) * 0.5 + 0.18 + clapWave * 0.06;
      this.solveArmIK(entry, 'L', new THREE.Vector3(mx - rightX * sep, my, mz - rightZ * sep), new THREE.Vector3(-rightX * 0.9, -0.35, -rightZ * 0.9), 'neutral');
      this.solveArmIK(entry, 'R', new THREE.Vector3(mx + rightX * sep, my, mz + rightZ * sep), new THREE.Vector3(rightX * 0.9, -0.35, rightZ * 0.9), 'neutral');
    } else if (cheering && entry.cheerKind === 'light') {
      // 胸前優雅紳士掌聲！
      const sep = 0.03 + Math.abs(Math.sin(now * 0.014 + entry.slotIndex)) * 0.13;
      const mx = (lSh.x + rSh.x) * 0.5 + fwdX * 0.30;
      const mz = (lSh.z + rSh.z) * 0.5 + fwdZ * 0.30;
      const my = (lSh.y + rSh.y) * 0.5 - 0.14;
      this.solveArmIK(entry, 'L', new THREE.Vector3(mx - rightX * sep, my, mz - rightZ * sep), new THREE.Vector3(-rightX * 0.85, -0.6, -rightZ * 0.85), 'neutral');
      this.solveArmIK(entry, 'R', new THREE.Vector3(mx + rightX * sep, my, mz + rightZ * sep), new THREE.Vector3(rightX * 0.85, -0.6, rightZ * 0.85), 'neutral');
    } else {
      // 優雅雙手自然垂放（真實 15° 微彎手肘、絕不僵硬 T-pose！）
      const lHand = new THREE.Vector3(lSh.x + fwdX * 0.05 - rightX * 0.05, lSh.y - 0.39, lSh.z + fwdZ * 0.05 - rightZ * 0.05);
      const rHand = new THREE.Vector3(rSh.x + fwdX * 0.05 + rightX * 0.05, rSh.y - 0.39, rSh.z + fwdZ * 0.05 + rightZ * 0.05);
      this.solveArmIK(entry, 'L', lHand, new THREE.Vector3(-fwdX * 0.8 - rightX * 0.25, -0.15, -fwdZ * 0.8 - rightZ * 0.25), 'neutral');
      this.solveArmIK(entry, 'R', rHand, new THREE.Vector3(-fwdX * 0.8 + rightX * 0.25, -0.15, -fwdZ * 0.8 + rightZ * 0.25), 'neutral');
    }
  }

  disposeEntry(entry) {
    if (entry.nameplateTex) entry.nameplateTex.dispose();
    if (entry.tauntBubbleTex) entry.tauntBubbleTex.dispose();
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
