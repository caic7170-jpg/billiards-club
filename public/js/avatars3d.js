/**
 * 次世代 3A 電影級寫實西裝 3D 角色系統（80 骨 Mixamo 骨架 + 世界空間 2-Bone IK + 4 位獨立正裝 VIP 觀眾）
 * - 採用 AvatarStudio (MIT) 精修剝層後之 6 套頂級寫實正裝模型：
 *   James（黑西裝紅領帶）、Kenji（深藍亞裔精英）、Daniel（成熟雅痞灰西裝）、
 *   Sophia（直條紋西裝女王）、Olivia（黑西裝長髮名媛）、Marcus（暗格紋商務 VIP）。
 * - 支援 40° 職業側身俯身架桿（髖部外開零穿衣、下巴低貼球桿、左手五指 Open Bridge 浮貼桌布、
 *   右手 90° 垂直小臂鐘擺＋五指內扣緊握握把、超遠球自動黃銅架桿器）。
 * - 支援自由開關 5 款紳士帽（含「不戴帽展現真實髮型」與「👑 金邊傳奇帽」）與「光滑弧面金框雷朋墨鏡」。
 * - 方案 1A 零滑步瞬移定位 ＋ 0.42 秒平滑由站立壓低進架桿姿。
 * - 4 位獨立寫實正裝 VIP 現場觀眾於吧檯／沙發區即時追球觀賽、進球與絕殺時舉手鼓掌歡呼！
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { GAME_MODES, CUE_SKINS, AVATAR_PALETTE, clampAvatarPosition } from '/shared/constants.js';

const TABLE_SURFACE_Y = 0.80;
const TEMP_V1 = new THREE.Vector3();
const TEMP_V2 = new THREE.Vector3();
const TEMP_V3 = new THREE.Vector3();
const TEMP_V4 = new THREE.Vector3();
const TEMP_Q1 = new THREE.Quaternion();
const TEMP_Q2 = new THREE.Quaternion();
const TEMP_Q3 = new THREE.Quaternion();

export const CHARACTER_CATALOG = {
  james:  { id: 'james',  label: 'James · 黑西裝紳士',  url: '/models/avatar_james.glb',  height: 1.78, isFemale: false },
  kenji:  { id: 'kenji',  label: 'Kenji · 亞裔精英',    url: '/models/avatar_kenji.glb',  height: 1.77, isFemale: false },
  daniel: { id: 'daniel', label: 'Daniel · 雅痞灰西裝', url: '/models/avatar_daniel.glb', height: 1.79, isFemale: false },
  sophia: { id: 'sophia', label: 'Sophia · 條紋西裝女', url: '/models/avatar_sophia.glb', height: 1.68, isFemale: true  },
  olivia: { id: 'olivia', label: 'Olivia · 黑西裝名媛', url: '/models/avatar_olivia.glb', height: 1.68, isFemale: true  },
  marcus: { id: 'marcus', label: 'Marcus · 暗格紋 VIP', url: '/models/avatar_marcus.glb', height: 1.80, isFemale: false }
};

function resolveCharacterId(member) {
  if (member?.characterId && CHARACTER_CATALOG[member.characterId]) return member.characterId;
  if (member?.bodyType === 'female') return 'sophia';
  return 'james';
}

export class AvatarManager3D {
  constructor(parentGroup) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);

    this.avatars = new Map();
    this.audience = [];
    this.showcaseEntry = null;
    this.showcaseOpts = null;
    this.bridgeStylePref = 'auto'; // 'auto' | 'closed' | 'open'
    this.pendingMembers = [];
    this.pendingModeId = 'nineball';

    this.templates = {};
    this.loadingPromises = new Map();
    this.remasteredMapCache = new Map();
    this.loader = new GLTFLoader();

    this.preloadCoreModels();
  }

  /**
   * 🎬 方案 B：離屏 Canvas 一次快取精修角色臉部與西裝高解析貼圖（消除蠟像死白過曝、拉高五官眉眼與暖血色氣色、深邃精紡羊毛黑西裝！）
   */
  getRemasteredTexture(srcTex, kind, charId) {
    if (!srcTex || !srcTex.image) return srcTex;
    const key = `${charId}::${kind}::${srcTex.uuid}`;
    if (this.remasteredMapCache.has(key)) return this.remasteredMapCache.get(key);

    const img = srcTex.image;
    const w = Math.min(1024, img.width || 512);
    const h = Math.min(1024, img.height || 512);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    ctx.save();
    if (kind === 'head') {
      // 消除蠟像過曝發白：強化五官眉眼明暗立體度與暖血色飽和度！
      ctx.filter = 'contrast(1.18) saturate(1.18) brightness(0.87)';
      ctx.drawImage(img, 0, 0, w, h);
      ctx.filter = 'none';
      // 柔和自然暖血色次表面疊加
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgba(255, 230, 218, 0.94)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      // 薩維爾街高級深黑／深海藍訂製精紡西裝：壓深布料對比、讓紅領帶與翻領層次拉滿！
      const isDarkTux = charId === 'james' || charId === 'olivia';
      ctx.filter = isDarkTux
        ? 'contrast(1.34) saturate(1.18) brightness(0.72)'
        : 'contrast(1.24) saturate(1.14) brightness(0.80)';
      ctx.drawImage(img, 0, 0, w, h);
      ctx.filter = 'none';
      // 細膩斜紋羊毛精紡微紋理（近距離特寫也有真實布料織感！）
      ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
      for (let y = 0; y < h; y += 4) {
        ctx.fillRect(0, y, w, 1);
      }
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = srcTex.flipY;
    tex.wrapS = srcTex.wrapS;
    tex.wrapT = srcTex.wrapT;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.remasteredMapCache.set(key, tex);
    return tex;
  }

  /**
   * 🎬 方案 B：將 GLB 預設死霧材質昇華為 MeshPhysicalMaterial（皮膚法線微紋理＋暖血色 Sheen＋眼神濕潤 Clearcoat＋精紡羊毛光澤！）
   */
  remasterTemplateMaterials(template, charId) {
    if (!template || template.userData._remastered) return;
    template.userData._remastered = true;
    template.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const upgraded = mats.map((m) => {
        if (!m) return m;
        const mName = String(m.name || '').toLowerCase();
        if (/opacity|hair/.test(mName)) {
          m.color = new THREE.Color('#dbd4cc');
          m.roughness = 0.42;
          m.metalness = 0.06;
          m.alphaTest = 0.28;
          m.depthWrite = true;
          m.side = THREE.DoubleSide;
          m.envMapIntensity = 0.78;
          m.needsUpdate = true;
          return m;
        }
        const isHeadOrSkin = /head|skin/.test(mName);
        const remasteredMap = m.map ? this.getRemasteredTexture(m.map, isHeadOrSkin ? 'head' : 'body', charId) : null;
        return new THREE.MeshPhysicalMaterial({
          name: m.name,
          map: remasteredMap || m.map || null,
          normalMap: m.normalMap || null,
          normalScale: isHeadOrSkin ? new THREE.Vector2(1.48, 1.48) : new THREE.Vector2(1.38, 1.38),
          roughnessMap: m.roughnessMap || null,
          metalnessMap: m.metalnessMap || null,
          color: m.color ? m.color.clone() : new THREE.Color('#ffffff'),
          roughness: isHeadOrSkin ? 0.54 : 0.78,
          metalness: isHeadOrSkin ? 0.0 : 0.02,
          sheen: isHeadOrSkin ? 0.38 : 0.54,
          sheenRoughness: isHeadOrSkin ? 0.70 : 0.60,
          sheenColor: new THREE.Color(isHeadOrSkin ? '#cc6c55' : '#40485c'),
          clearcoat: isHeadOrSkin ? 0.16 : 0.0,
          clearcoatRoughness: isHeadOrSkin ? 0.26 : 0.6,
          envMapIntensity: isHeadOrSkin ? 0.72 : 0.54,
          side: THREE.FrontSide
        });
      });
      obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
    });
  }

  setBridgeStyle(style = 'auto') {
    this.bridgeStylePref = ['auto', 'closed', 'open'].includes(style) ? style : 'auto';
  }

  ensureModelLoaded(charId) {
    const id = CHARACTER_CATALOG[charId] ? charId : 'james';
    if (this.templates[id]) return Promise.resolve(this.templates[id]);
    if (this.loadingPromises.has(id)) return this.loadingPromises.get(id);

    const spec = CHARACTER_CATALOG[id];
    const p = new Promise((resolve) => {
      this.loader.load(
        spec.url,
        (gltf) => {
          this.remasterTemplateMaterials(gltf.scene, id);
          this.templates[id] = gltf.scene;
          this.onModelReady(id);
          resolve(gltf.scene);
        },
        undefined,
        (err) => {
          console.warn(`[AvatarManager3D] Failed to load ${spec.url}:`, err);
          resolve(null);
        }
      );
    });
    this.loadingPromises.set(id, p);
    return p;
  }

  preloadCoreModels() {
    // 優先極速載入首頁主角 James 與畫面內三位 VIP 觀眾（Olivia、Marcus、Daniel），開機 1 秒內全場全員到位！
    this.ensureModelLoaded('james');
    setTimeout(() => this.ensureModelLoaded('olivia'), 120);
    setTimeout(() => this.ensureModelLoaded('marcus'), 240);
    setTimeout(() => this.ensureModelLoaded('daniel'), 420);
    setTimeout(() => this.ensureModelLoaded('kenji'), 1200);
    setTimeout(() => this.ensureModelLoaded('sophia'), 1800);
  }

  onModelReady(charId) {
    if (this.showcaseOpts && resolveCharacterId(this.showcaseOpts) === charId) {
      this.setShowcaseAvatar(this.showcaseOpts, true);
    }
    if (this.pendingMembers.length > 0) {
      const needsUpgrade = this.pendingMembers.some(m => resolveCharacterId(m) === charId);
      if (needsUpgrade) this.syncMembers(this.pendingMembers, this.pendingModeId, true);
    }
    if (['marcus', 'olivia', 'daniel', 'kenji'].includes(charId)) {
      this.initClubAudience();
    }
  }

  /**
   * 建構真實 80 骨寫實正裝 3D 角色（含精準 Head 掛點：自由切換不戴帽／4 款紳士帽＋弧面金框雷朋墨鏡！）
   */
  createRiggedAvatar(member, isAudience = false) {
    const idx = member.colorIndex || 0;
    const charId = resolveCharacterId(member);
    const spec = CHARACTER_CATALOG[charId] || CHARACTER_CATALOG.james;
    const palette = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

    const root = new THREE.Group();
    const worldAuxGroup = new THREE.Group();

    const template = this.templates[charId] || null;
    if (!template) this.ensureModelLoaded(charId);

    const modelWrap = new THREE.Group();
    root.add(modelWrap);

    const bones = {};
    const bindQuats = new Map();
    const fingerBonesL = [];
    const fingerBonesR = [];
    let chalkRubCube = null;
    let chalkCueMesh = null;
    let cigarGroup = null;
    let cigarEmberMat = null;
    let cigarEmberTip = null;
    let baseGroundOffset = 0;

    const accentSilkMat = new THREE.MeshStandardMaterial({
      color: palette.vest,
      roughness: 0.34,
      metalness: 0.16
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#e6b84c', metalness: 0.90, roughness: 0.18 });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#181a20', roughness: 0.56, metalness: 0.08 });

    if (template) {
      const clone = SkeletonUtils.clone(template);
      const hideExtra = new Set(['Shoes', 'Skin_shirt', 'Skin_tee', 'Top_shirt', 'Top_tee', 'Trousers']);
      let hasFormal = false;
      clone.traverse((o) => { if (o.name === 'Outfit_formal') hasFormal = true; });
      if (hasFormal) {
        hideExtra.add('Outfit_original');
        hideExtra.add('Skin_original');
      }

      let headMeshRef = null;
      clone.traverse((obj) => {
        if (hideExtra.has(obj.name)) {
          obj.visible = false;
          return;
        }
        if (obj.isBone) {
          const clean = obj.name.replace(/^mixamorig:?/i, '').replace(/[._]/g, '');
          bones[obj.name] = obj;
          bones[clean] = obj;
          bindQuats.set(obj, obj.quaternion.clone());
          if (/^LeftHand(Thumb|Index|Middle|Ring|Pinky)[123]$/.test(clean)) fingerBonesL.push({ bone: obj, name: clean });
          if (/^RightHand(Thumb|Index|Middle|Ring|Pinky)[123]$/.test(clean)) fingerBonesR.push({ bone: obj, name: clean });
        }
        if (obj.isMesh) {
          if (obj.name === 'Body' || /head/i.test(obj.name)) headMeshRef = obj;
          obj.castShadow = !isAudience;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m) continue;
            if (m.name && /opacity|hair/i.test(m.name)) {
              m.alphaTest = 0.28;
              m.depthWrite = true;
              m.side = THREE.DoubleSide;
            } else {
              // 不透明西裝與皮膚改單面渲染（GPU 著色量直接減半、幀率翻倍且畫質 100% 不變！）
              m.side = THREE.FrontSide;
            }
          }
        }
      });

      // 標準化身高（男 ~1.78m、女 ~1.68m）、面向 +X 正前方、雙腳精準貼地 y = 0！
      clone.updateMatrixWorld(true);
      const rawBox = new THREE.Box3().setFromObject(clone);
      const rawH = Math.max(0.2, rawBox.max.y - rawBox.min.y);
      const sc = spec.height / rawH;
      clone.scale.setScalar(sc);
      clone.rotation.y = Math.PI / 2; // Mixamo +Z → 遊戲世界 +X 正前方！
      clone.updateMatrixWorld(true);

      const alignedBox = new THREE.Box3().setFromObject(clone);
      baseGroundOffset = -alignedBox.min.y;
      clone.position.y = baseGroundOffset;
      modelWrap.add(clone);
      root.updateMatrixWorld(true);

      // 透過 Three.js bones.Head.attach() 自動轉換至精準世界公尺座標，讓帽子與弧面雷朋墨鏡對齊每位角色的五官！
      if (bones.Head) {
        const headBox = headMeshRef ? new THREE.Box3().setFromObject(headMeshRef) : new THREE.Box3().setFromObject(clone);
        const skullTopY = Math.min(alignedBox.max.y + baseGroundOffset, headBox.max.y);
        const faceFrontX = headBox.max.x;
        const headCenterX = (headBox.min.x + headBox.max.x) * 0.5;
        const headCenterZ = (headBox.min.z + headBox.max.z) * 0.5;

        const hatStyle = isAudience ? 'none' : (member.hatStyle || 'none');
        const wantGlasses = !isAudience && member.glasses === 'noir';

        if (hatStyle !== 'none' || wantGlasses) {
          const headMount = new THREE.Group();
          // 在 root 空間（+X 正前、+Y 朝上、+Z 右側、1 單位 = 1 公尺）精準就位後直接 attach 到 Head 骨！
          headMount.position.set(headCenterX, skullTopY, headCenterZ);
          root.add(headMount);
          root.updateMatrixWorld(true);

          if (wantGlasses) {
            const shades = this.buildCurvedSunglasses();
            // 依據實測頭骨頂部至眼窩距離精準貼臉（面向 +X！）
            const eyeDrop = spec.isFemale ? 0.118 : 0.115;
            const frontOff = Math.max(0.068, (faceFrontX - headCenterX) - 0.012);
            shades.position.set(frontOff, -eyeDrop, 0);
            headMount.add(shades);
          }

          if (hatStyle !== 'none') {
            const hat = this.buildHatMesh(hatStyle, hatMat, accentSilkMat, brassMat);
            hat.position.set(0.005, spec.isFemale ? -0.042 : -0.046, 0);
            hat.rotation.z = 0.07; // 紳士帽微向前壓低帽簷，帥氣有型！
            headMount.add(hat);
          }

          bones.Head.attach(headMount);
        }
      }

      // 👔 方案 B：為紳士正裝左胸西裝口袋掛載立體雙峰「純白真絲折疊口袋巾」（與方案 A 電影海報細節 1:1 呼應！）
      if (!spec.isFemale && bones.Spine2) {
        const chestMeshes = [];
        clone.traverse((o) => { if (o.isMesh && o.visible) chestMeshes.push(o); });
        const sp2Pos = new THREE.Vector3();
        bones.Spine2.getWorldPosition(sp2Pos);
        // 在 root 空間（+X 正前、+Y 向上、-Z 左胸側）從正前方射線精準偵測西裝左胸布面位置！
        const rayOrigin = new THREE.Vector3(sp2Pos.x + 0.55, sp2Pos.y + 0.085, sp2Pos.z - 0.092);
        const rc = new THREE.Raycaster(rayOrigin, new THREE.Vector3(-1, 0, 0), 0.05, 0.9);
        const hits = rc.intersectObjects(chestMeshes, false);
        if (hits.length > 0) {
          const hitPt = hits[0].point;
          const psGroup = new THREE.Group();
          const silkMat = new THREE.MeshPhysicalMaterial({
            color: '#f7f3eb',
            roughness: 0.42,
            sheen: 0.72,
            sheenColor: new THREE.Color('#ffffff')
          });
          // 經典總統折＋雙尖折疊白絲口袋巾（薄而俐落、貼服胸口！）
          const foldShape = new THREE.Shape();
          foldShape.moveTo(-0.026, 0);
          foldShape.lineTo(-0.020, 0.015);
          foldShape.lineTo(-0.002, 0.009);
          foldShape.lineTo(0.012, 0.019);
          foldShape.lineTo(0.026, 0);
          foldShape.closePath();
          const psGeo = new THREE.ExtrudeGeometry(foldShape, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 2 });
          psGeo.center();
          const psMesh = new THREE.Mesh(psGeo, silkMat);
          // 平面法線原本面向 +Z，轉 90° 面向 +X（微向左胸弧度偏轉 16°！）
          psMesh.rotation.y = Math.PI / 2 - 0.24;
          psMesh.rotation.x = 0.08;
          psGroup.add(psMesh);
          psGroup.position.set(hitPt.x + 0.005, hitPt.y, hitPt.z);
          root.add(psGroup);
          root.updateMatrixWorld(true);
          bones.Spine2.attach(psGroup);
        }
      }

      // 擦巧克 3D 藍巧克塊（右手）＋ 🚬 3D 紳士香菸／俱樂部雪茄掛載（精準夾於右手食指與中指之間！）
      if (bones.RightHand) {
        chalkRubCube = new THREE.Mesh(
          new THREE.BoxGeometry(0.024, 0.024, 0.024),
          new THREE.MeshStandardMaterial({ color: '#1d76d2', roughness: 0.88 })
        );
        const rHandPos = new THREE.Vector3();
        bones.RightHand.getWorldPosition(rHandPos);
        chalkRubCube.position.copy(rHandPos).add(new THREE.Vector3(0, -0.04, 0));
        chalkRubCube.visible = false;
        root.add(chalkRubCube);
        root.updateMatrixWorld(true);
        bones.RightHand.attach(chalkRubCube);

        // 🚬 3D 精緻香菸（玩家抽菸動作）或熟成深棕雪茄（VIP 觀眾 Marcus）
        const isThickCigar = Boolean(member.isCigarVIP);
        const rRad = isThickCigar ? 0.0066 : 0.0042;
        const bodyLen = isThickCigar ? 0.072 : 0.060;
        const filtLen = isThickCigar ? 0.026 : 0.024;
        cigarGroup = new THREE.Group();

        const filtMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(rRad * 1.02, rRad * 1.02, filtLen, 10),
          new THREE.MeshStandardMaterial({ color: isThickCigar ? '#422212' : '#c98e4e', roughness: 0.72 })
        );
        filtMesh.position.y = -filtLen * 0.5;

        const bodyMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(rRad, rRad, bodyLen, 10),
          new THREE.MeshStandardMaterial({ color: isThickCigar ? '#562e18' : '#f3efe6', roughness: 0.64 })
        );
        bodyMesh.position.y = bodyLen * 0.5;

        const ashMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(rRad * 0.96, rRad, 0.011, 10),
          new THREE.MeshStandardMaterial({ color: '#78736c', roughness: 0.95 })
        );
        ashMesh.position.y = bodyLen + 0.005;

        cigarEmberMat = new THREE.MeshStandardMaterial({
          color: '#ff6b22',
          emissive: '#ff3c00',
          emissiveIntensity: 2.2,
          roughness: 0.45
        });
        const emberMesh = new THREE.Mesh(
          new THREE.SphereGeometry(rRad * 1.08, 10, 8),
          cigarEmberMat
        );
        emberMesh.position.y = bodyLen + 0.012;

        cigarEmberTip = new THREE.Object3D();
        cigarEmberTip.position.set(0, bodyLen + 0.016, 0);

        cigarGroup.add(filtMesh, bodyMesh, ashMesh, emberMesh, cigarEmberTip);
        if (isThickCigar) {
          const band = new THREE.Mesh(
            new THREE.CylinderGeometry(rRad * 1.06, rRad * 1.06, 0.010, 10),
            brassMat
          );
          band.position.y = 0.008;
          cigarGroup.add(band);
        }

        // 在 T-pose 中依據 RightHand 正交軸向（+X 指尖、+Y 掌心、+Z 拇指）與食中指第二指節精準對位！
        const handWQ = new THREE.Quaternion();
        bones.RightHand.getWorldQuaternion(handWQ);
        const fingerDir = new THREE.Vector3(1, 0, 0).applyQuaternion(handWQ).normalize();
        const palmDir = new THREE.Vector3(0, 1, 0).applyQuaternion(handWQ).normalize();
        const thumbDir = new THREE.Vector3(0, 0, 1).applyQuaternion(handWQ).normalize();

        const idxBone = bones.RightHandIndex2 || bones.RightHandIndex1;
        const midBone = bones.RightHandMiddle2 || bones.RightHandMiddle1;
        const pinchPos = new THREE.Vector3();
        if (idxBone && midBone) {
          const pI = new THREE.Vector3();
          const pM = new THREE.Vector3();
          idxBone.getWorldPosition(pI);
          midBone.getWorldPosition(pM);
          pinchPos.addVectors(pI, pM).multiplyScalar(0.5);
        } else {
          pinchPos.copy(rHandPos).addScaledVector(fingerDir, 0.088);
        }
        // 香菸由掌心側(+palmDir，濾嘴朝嘴)穿過指縫指向手背外側(-palmDir，火光清晰可見！)
        const cigarAxis = new THREE.Vector3()
          .addScaledVector(palmDir, -0.88)
          .addScaledVector(fingerDir, 0.30)
          .addScaledVector(thumbDir, 0.22)
          .normalize();
        cigarGroup.position.copy(pinchPos);
        cigarGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cigarAxis);
        cigarGroup.visible = isThickCigar;
        root.add(cigarGroup);
        root.updateMatrixWorld(true);
        bones.RightHand.attach(cigarGroup);
      }
      if (bones.LeftHand) {
        chalkCueMesh = new THREE.Group();
        const cShaft = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.011, 1.12, 12),
          new THREE.MeshStandardMaterial({ color: '#e2c598', roughness: 0.25 })
        );
        cShaft.position.y = -0.36;
        const cTip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.006, 0.014, 10),
          new THREE.MeshStandardMaterial({ color: '#2b73bd', roughness: 0.85 })
        );
        cTip.position.y = 0.205;
        chalkCueMesh.add(cShaft, cTip);
        const lHandPos = new THREE.Vector3();
        bones.LeftHand.getWorldPosition(lHandPos);
        chalkCueMesh.position.copy(lHandPos);
        chalkCueMesh.visible = false;
        root.add(chalkCueMesh);
        root.updateMatrixWorld(true);
        bones.LeftHand.attach(chalkCueMesh);
      }
    }

    // 復古黃銅十字架桿器（僅於超遠球路自動部署！）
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

    // 🧍‍♂️ 觀戰拄桿專屬個人球桿（沒輪到打球站在場邊觀戰時，單手帥氣拄著自己的球桿靠身側，零空手傻站！）
    let idleCueGroup = null;
    if (!isAudience) {
      const skin = CUE_SKINS[member.cueSkin] || CUE_SKINS.classic;
      idleCueGroup = new THREE.Group();
      const butt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0125, 0.0155, 0.72, 14),
        new THREE.MeshStandardMaterial({ color: skin.buttColor, roughness: 0.28, metalness: skin.metalness || 0.14 })
      );
      butt.position.y = 0.36;
      const wrap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0138, 0.0148, 0.32, 14),
        new THREE.MeshStandardMaterial({ color: skin.wrapColor, roughness: 0.70 })
      );
      wrap.position.y = 0.28;
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0128, 0.0128, 0.018, 14),
        new THREE.MeshStandardMaterial({ color: skin.inlayColor, metalness: 0.85, roughness: 0.2 })
      );
      ring.position.y = 0.72;
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0065, 0.0124, 0.72, 14),
        new THREE.MeshStandardMaterial({ color: skin.shaftColor, roughness: 0.24 })
      );
      shaft.position.y = 1.08;
      const ferrule = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0064, 0.0066, 0.022, 12),
        new THREE.MeshStandardMaterial({ color: skin.ferruleColor, roughness: 0.25 })
      );
      ferrule.position.y = 1.45;
      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0063, 0.0064, 0.010, 12),
        new THREE.MeshStandardMaterial({ color: '#2471c4', roughness: 0.85 })
      );
      tip.position.y = 1.465;
      idleCueGroup.add(butt, wrap, ring, shaft, ferrule, tip);
      idleCueGroup.visible = false;
      worldAuxGroup.add(idleCueGroup);
    }

    // 浮動名牌與嘲諷漫畫氣泡（場邊 VIP 觀眾不顯示名牌）
    let nameplate = null;
    let tauntBubble = null;
    if (!isAudience) {
      nameplate = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: true }));
      nameplate.position.set(0, 2.04, 0);
      nameplate.scale.set(0.48, 0.125, 1);
      root.add(nameplate);

      tauntBubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      tauntBubble.position.set(0.06, 2.02, -0.44);
      tauntBubble.scale.set(0.84, 0.26, 1);
      tauntBubble.visible = false;
      root.add(tauntBubble);
    }

    const entry = {
      id: member.id,
      name: member.name,
      role: member.role,
      charId,
      isFemale: spec.isFemale,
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
      restGroup,
      idleCueGroup,
      chalkRubCube,
      chalkCueMesh,
      chalkRubTimer: 0,
      cigarGroup,
      cigarEmberMat,
      cigarEmberTip,
      isCigarVIP: Boolean(member.isCigarVIP),
      smokeTimer: 0,
      smokeDuration: 3.8,
      smokeEmitCooldown: 0,
      vipSmokeEmitCooldown: 0,
      baseYaw: 0,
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

  /**
   * 圓滑金框弧面雷朋墨鏡（ExtrudeGeometry 柔角鏡片＋細金鏡架，徹底零方塊感，面向 +X！）
   */
  buildCurvedSunglasses() {
    const g = new THREE.Group();
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: '#080a0f', roughness: 0.05, metalness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.04
    });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#d4ae5a', metalness: 0.92, roughness: 0.16 });

    const shape = new THREE.Shape();
    shape.moveTo(-0.023, 0.011);
    shape.quadraticCurveTo(0, 0.015, 0.023, 0.010);
    shape.quadraticCurveTo(0.025, -0.004, 0.014, -0.014);
    shape.quadraticCurveTo(0, -0.017, -0.016, -0.012);
    shape.quadraticCurveTo(-0.025, -0.002, -0.023, 0.011);

    const lensGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0022, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 3
    });
    lensGeo.center();

    // 建於 +Z 局部座標，再旋轉 +90° 對準 headMount 的 +X 正前方！
    const inner = new THREE.Group();
    inner.rotation.y = Math.PI / 2;

    for (const s of [-1, 1]) {
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(s * 0.031, 0, 0.002);
      lens.rotation.y = s * -0.14;

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0015, 8, 28), rimMat);
      rim.scale.set(1.12, 0.72, 1);
      rim.position.set(s * 0.031, 0, 0.0015);
      rim.rotation.y = s * -0.14;

      const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 0.125, 8), rimMat);
      temple.rotation.x = Math.PI / 2;
      temple.position.set(s * 0.060, 0.004, -0.060);

      inner.add(lens, rim, temple);
    }

    const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0014, 6, 16, Math.PI), rimMat);
    bridge.position.set(0, 0.004, 0.005);
    inner.add(bridge);

    g.add(inner);
    return g;
  }

  /**
   * 4 款精品立體紳士帽（費多拉禮帽、英倫高筒帽、復古鴨舌帽、👑 金邊傳奇帽；朝向 +X！）
   */
  buildHatMesh(hatStyle, hatMat, accentSilkMat, brassMat) {
    const outer = new THREE.Group();
    const hatGroup = new THREE.Group();
    hatGroup.rotation.y = Math.PI / 2; // 內部以 +Z 為前方，轉至 +X！

    if (hatStyle === 'tophat' || hatStyle === 'gold_tophat') {
      const isGold = hatStyle === 'gold_tophat';
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.165, 0.011, 36), hatMat);
      brim.scale.set(0.95, 1, 1.08);
      brim.castShadow = true;
      hatGroup.add(brim);

      if (isGold) {
        const goldRim = new THREE.Mesh(new THREE.TorusGeometry(0.160, 0.0045, 10, 36), brassMat);
        goldRim.rotation.x = Math.PI / 2;
        goldRim.scale.set(0.95, 1.08, 1);
        goldRim.position.y = 0.003;
        hatGroup.add(goldRim);
      }

      const crownPts = [
        new THREE.Vector2(0.098, 0.004),
        new THREE.Vector2(0.094, 0.070),
        new THREE.Vector2(0.106, 0.168),
        new THREE.Vector2(0.098, 0.178),
        new THREE.Vector2(0.001, 0.180)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 32), hatMat);
      crown.scale.set(0.94, 1, 1.06);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.096, 0.099, 0.030, 32),
        isGold ? brassMat : accentSilkMat
      );
      ribbon.scale.set(0.94, 1, 1.06);
      ribbon.position.y = 0.022;
      hatGroup.add(ribbon);
    } else if (hatStyle === 'flatcap') {
      const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.114, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), hatMat);
      capDome.scale.set(0.95, 0.64, 1.15);
      capDome.position.set(0, -0.008, -0.004);
      capDome.castShadow = true;
      hatGroup.add(capDome);

      const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.090, 0.096, 0.009, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84), hatMat);
      visor.position.set(0, -0.006, 0.072);
      visor.rotation.x = 0.14;
      hatGroup.add(visor);

      const trimBand = new THREE.Mesh(new THREE.TorusGeometry(0.103, 0.0055, 8, 28), accentSilkMat);
      trimBand.rotation.x = Math.PI / 2;
      trimBand.scale.set(0.94, 1.06, 1);
      trimBand.position.set(0, -0.005, 0);
      hatGroup.add(trimBand);
    } else {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.175, 0.010, 36), hatMat);
      brim.scale.set(0.95, 1, 1.08);
      brim.castShadow = true;
      hatGroup.add(brim);

      const crownPts = [
        new THREE.Vector2(0.098, 0.004),
        new THREE.Vector2(0.094, 0.044),
        new THREE.Vector2(0.088, 0.084),
        new THREE.Vector2(0.072, 0.094),
        new THREE.Vector2(0.001, 0.095)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 32), hatMat);
      crown.scale.set(0.94, 1, 1.06);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.099, 0.022, 32), accentSilkMat);
      ribbon.scale.set(0.94, 1, 1.06);
      ribbon.position.y = 0.016;
      hatGroup.add(ribbon);
    }
    outer.add(hatGroup);
    return outer;
  }

  /**
   * 首頁右側 60% 即時換裝預覽角色（換 5 大寫實正裝角色／帽子／墨鏡當場即時變身！）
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
    const charId = resolveCharacterId(opts);
    const hasModel = Boolean(this.templates[charId]);
    const cueSkin = opts.cueSkin || 'classic';
    const key = `${charId}::${opts.hatStyle || 'none'}::${opts.glasses || 'off'}::${opts.colorIndex ?? 0}::${cueSkin}::${hasModel}`;
    if (!forceRebuild && this.showcaseEntry && this.showcaseEntry.styleKey === key) return;

    if (this.showcaseEntry) {
      this.group.remove(this.showcaseEntry.root, this.showcaseEntry.worldAuxGroup);
      this.showcaseEntry = null;
    }
    if (!hasModel) {
      this.ensureModelLoaded(charId);
      return;
    }
    const entry = this.createRiggedAvatar({
      id: '__showcase__',
      name: '',
      role: 'spectator',
      characterId: charId,
      hatStyle: opts.hatStyle || 'none',
      glasses: opts.glasses || 'off',
      cueSkin,
      colorIndex: opts.colorIndex ?? 0
    }, false);
    if (entry.nameplate) entry.nameplate.visible = false;
    entry.styleKey = key;
    // 方案 A 1:1 主角站位：立於球桌右端外側，面向鏡頭單手帥氣斜握球桿、右手插袋！
    entry.currentX = 1.54;
    entry.currentZ = -0.14;
    entry.currentYaw = 2.42;
    entry.root.position.set(entry.currentX, 0, entry.currentZ);
    entry.root.rotation.y = -entry.currentYaw;
    this.group.add(entry.root, entry.worldAuxGroup);
    this.showcaseEntry = entry;
  }

  /**
   * 在 4 張切斯特菲爾德真皮 VIP 觀賽單人沙發椅上部署 4 位寫實正裝觀眾（全程安坐觀戰、右座 VIP 雅座聊天抽雪茄、追球轉頭、進球鼓掌歡呼！）
   */
  initClubAudience() {
    const specs = [
      { id: 'aud_1', characterId: 'olivia', colorIndex: 3, x:  4.82, z: -2.25, yaw:  1.05, isCigarVIP: false },
      { id: 'aud_2', characterId: 'marcus', colorIndex: 1, x:  5.32, z: -1.18, yaw: -2.45, isCigarVIP: true  },
      { id: 'aud_3', characterId: 'daniel', colorIndex: 2, x:  1.55, z: -3.55, yaw:  1.68, isCigarVIP: false },
      { id: 'aud_4', characterId: 'kenji',  colorIndex: 4, x: -3.35, z: -2.35, yaw:  0.72, isCigarVIP: false }
    ];

    const existingIds = new Set(this.audience.map(a => a.id));
    for (const sp of specs) {
      if (existingIds.has(sp.id)) continue;
      if (!this.templates[sp.characterId]) continue;
      const entry = this.createRiggedAvatar({ ...sp, name: '', role: 'spectator', hatStyle: 'none', glasses: 'off' }, true);
      entry.isSeated = true;
      entry.currentX = sp.x;
      entry.currentZ = sp.z;
      entry.currentYaw = sp.yaw;
      entry.baseYaw = sp.yaw;
      entry.root.position.set(sp.x, 0, sp.z);
      entry.root.rotation.y = -entry.currentYaw;
      this.group.add(entry.root, entry.worldAuxGroup);
      this.audience.push(entry);
    }
  }

  triggerAudienceCheer(kind = 'light') {
    const dur = kind === 'big' ? 2.6 : (kind === 'ooh' ? 1.35 : 1.65);
    this.audience.forEach((a, i) => {
      if (kind === 'light' && i === 3) return;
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
      const charId = resolveCharacterId(m);
      const hasModel = Boolean(this.templates[charId]);
      const wantStyleKey = `${charId}::${m.colorIndex ?? 0}::${m.hatStyle || 'none'}::${m.glasses || 'off'}::${m.cueSkin || 'classic'}::${hasModel}`;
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
        const safe = clampAvatarPosition(rawPose.x, rawPose.z, modeId, 0.50);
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
          const safe = clampAvatarPosition(m.avatar.x, m.avatar.z, modeId, 0.50);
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
    const safe = clampAvatarPosition(pose.x, pose.z, modeId, 0.50);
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
    entry.smokeTimer = 0;
    entry.taunt = { id: tauntId, timer: 2.55, duration: 2.55 };
    this.updateTauntBubble(entry, label);
    if (entry.tauntBubble) entry.tauntBubble.visible = true;
  }

  triggerChalkRub(memberId) {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.smokeTimer = 0;
    entry.chalkRubTimer = 1.45;
  }

  /**
   * 🚬 觸發 3D 紳士抽菸動畫（抬手叼菸深吸火光變亮 → 仰頭優雅吐出 3D 上升白色煙霧 → 從容放手！）
   */
  triggerSmoke(memberId) {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.taunt.timer = 0;
    entry.chalkRubTimer = 0;
    entry.smokeDuration = 3.8;
    entry.smokeTimer = 3.8;
    entry.smokeEmitCooldown = 0;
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

  /**
   * 精算 40° 側身擊球站位：向左微讓 23cm 配合髖部外開，讓球桿 100% 順西裝右側外側滑過絕不穿衣！
   */
  computeShooterStance(cueX, cueZ, angle, modeId) {
    const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
    const blockX = mode.table.length / 2 + 0.44;
    const blockZ = mode.table.width / 2 + 0.44;
    const bx = -Math.cos(angle);
    const bz = -Math.sin(angle);
    const lx = Math.sin(angle);
    const lz = -Math.cos(angle);

    let dist = 0.96;
    const sideOffset = 0.23;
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
        dist = Math.min(tExit + 0.06, 2.35);
        px = ox + bx * dist;
        pz = oz + bz * dist;
      }
    }

    const clamped = clampAvatarPosition(px, pz, modeId, 0.44);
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

  aimBoneToWorld(bone, childBone, targetWorldPos) {
    if (!bone || !childBone || !bone.parent) return;
    bone.updateWorldMatrix(true, false);
    childBone.updateWorldMatrix(false, false);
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
    bone.updateWorldMatrix(false, true);
  }

  applyWorldAxisRotation(bone, axisWorld, angleRad) {
    if (!bone || !bone.parent || Math.abs(angleRad) < 1e-5) return;
    bone.updateWorldMatrix(true, false);
    TEMP_Q1.setFromAxisAngle(axisWorld, angleRad);
    bone.getWorldQuaternion(TEMP_Q2);
    bone.parent.getWorldQuaternion(TEMP_Q3);
    bone.quaternion.copy(TEMP_Q3.invert().multiply(TEMP_Q1).multiply(TEMP_Q2));
    bone.updateWorldMatrix(false, true);
  }

  /**
   * 精確將手掌骨骼對齊至指定的世界正交座標系 (wantX=腕→指尖, wantY=掌心法線, wantZ=左手小指/右手大拇指側)
   */
  orientBoneWorldBasis(bone, wantX, wantY, wantZ, blend = 1) {
    if (!bone || !bone.parent || blend <= 1e-4) return;
    bone.parent.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().makeBasis(wantX, wantY, wantZ);
    const targetWorldQ = TEMP_Q1.setFromRotationMatrix(m);
    const parentWorldQ = bone.parent.getWorldQuaternion(TEMP_Q2);
    const localQ = TEMP_Q3.copy(parentWorldQ).invert().multiply(targetWorldQ);
    if (blend >= 0.999) {
      bone.quaternion.copy(localQ);
    } else {
      bone.quaternion.slerp(localQ, blend);
    }
    bone.updateWorldMatrix(false, true);
  }

  resetEntryBindPose(entry) {
    for (const [bone, q] of entry.bindQuats.entries()) {
      bone.quaternion.copy(q);
    }
  }

  /**
   * 80 骨 Mixamo 雙臂 2-Bone IK ＋ 解剖級 30 根指節精雕（精準修正左右手皆以 +Z 向掌心內扣，支援開放 V 手架、鳳眼封閉手架與職業鬆握！）
   */
  solveArmIK(entry, side, targetWorld, poleWorld, fingerPose = 'neutral', twistRad = 0, wristLiftAxis = null, wristLiftRad = 0, handBasis = null) {
    const b = entry.bones;
    const prefix = side === 'L' ? 'Left' : 'Right';
    const upper = b[`${prefix}Arm`];
    const lower = b[`${prefix}ForeArm`];
    const hand = b[`${prefix}Hand`];
    if (!upper || !lower || !hand) return;

    upper.updateMatrixWorld(true);
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    upper.getWorldPosition(p0);
    lower.getWorldPosition(p1);
    hand.getWorldPosition(p2);

    const L1 = Math.max(0.14, p0.distanceTo(p1));
    const L2 = Math.max(0.14, p1.distanceTo(p2));
    const pts = this.solveTwoBonePoints(p0, targetWorld, poleWorld, L1, L2);

    this.aimBoneToWorld(upper, lower, pts.mid);
    this.aimBoneToWorld(lower, hand, pts.end);

    // 沿小臂軸線旋轉前臂（讓站立掌心自然貼大腿，或架桿前臂自然內旋！）
    if (Math.abs(twistRad) > 1e-4) {
      const foreDir = TEMP_V4.subVectors(pts.end, pts.mid);
      if (foreDir.lengthSq() > 1e-6) {
        foreDir.normalize();
        this.applyWorldAxisRotation(lower, foreDir, twistRad);
      }
    }

    if (handBasis && handBasis.x && handBasis.y && handBasis.z) {
      this.orientBoneWorldBasis(hand, handBasis.x, handBasis.y, handBasis.z, handBasis.blend ?? 1);
    } else if (wristLiftAxis && Math.abs(wristLiftRad) > 1e-4) {
      this.applyWorldAxisRotation(hand, wristLiftAxis, wristLiftRad);
    }

    // 實測驗證之 AvatarStudio 80 骨指節法則：左右手四指皆以 +Z 向掌心(+Y)內扣、-Z 向手背(-Y)拱起！
    // 大拇指：+Z 向食指內收；左手 +Y 向掌心／-Y 抬高成 V 槽壁，右手 -Y 向掌心包桿！
    const fingers = side === 'L' ? entry.fingerBonesL : entry.fingerBonesR;
    const isLeft = side === 'L';
    const thumbPalmSign = isLeft ? 1 : -1;

    for (const { bone: fb, name } of fingers) {
      const baseQ = entry.bindQuats.get(fb);
      if (!baseQ) continue;
      fb.quaternion.copy(baseQ);

      if (fingerPose === 'pro_grip') {
        // ✊ 世界冠軍標準鬆握球桿：食指＋中指穩穩托扣桿身下緣、大拇指服貼扣住內上側、無名指與小指自然漸鬆絕不死攥！
        if (name.includes('Thumb')) {
          if (name.endsWith('1')) { fb.rotateZ(0.55); fb.rotateY(thumbPalmSign * 0.48); }
          else if (name.endsWith('2')) { fb.rotateZ(0.42); fb.rotateY(thumbPalmSign * 0.28); }
          else { fb.rotateZ(0.32); }
        } else if (name.includes('Index')) {
          if (name.endsWith('1')) fb.rotateZ(0.82);
          else if (name.endsWith('2')) fb.rotateZ(1.18);
          else fb.rotateZ(0.86);
        } else if (name.includes('Middle')) {
          if (name.endsWith('1')) fb.rotateZ(0.76);
          else if (name.endsWith('2')) fb.rotateZ(1.12);
          else fb.rotateZ(0.80);
        } else if (name.includes('Ring')) {
          if (name.endsWith('1')) fb.rotateZ(0.54);
          else if (name.endsWith('2')) fb.rotateZ(0.82);
          else fb.rotateZ(0.52);
        } else {
          // 小指自然微捲放鬆，完美還原職業選手手腕柔順感！
          if (name.endsWith('1')) fb.rotateZ(0.38);
          else if (name.endsWith('2')) fb.rotateZ(0.60);
          else fb.rotateZ(0.38);
        }
      } else if (fingerPose === 'grip') {
        if (name.includes('Thumb')) {
          fb.rotateZ(0.48);
          fb.rotateY(thumbPalmSign * 0.36);
        } else {
          fb.rotateZ(0.92);
        }
      } else if (fingerPose === 'fist') {
        if (name.includes('Thumb')) {
          fb.rotateZ(0.62);
          fb.rotateY(thumbPalmSign * 0.52);
        } else {
          fb.rotateZ(1.44);
        }
      } else if (fingerPose === 'middle_finger') {
        // 🖕 30 骨極致精雕比中指：中指筆直擎天、食指／無名指／小指緊握成拳、大拇指緊壓於食指外側！
        if (name.includes('Middle')) {
          if (name.endsWith('1')) fb.rotateZ(-0.06);
        } else if (name.includes('Thumb')) {
          fb.rotateZ(0.72);
          fb.rotateY(thumbPalmSign * 0.56);
        } else {
          fb.rotateZ(1.56);
        }
      } else if (fingerPose === 'point') {
        if (name.includes('Index')) {
          if (name.endsWith('1')) fb.rotateZ(-0.05);
        } else if (name.includes('Thumb')) {
          fb.rotateZ(0.66);
          fb.rotateY(thumbPalmSign * 0.44);
        } else {
          fb.rotateZ(1.45);
        }
      } else if (fingerPose === 'knife_hand') {
        if (name.includes('Index') || name.includes('Middle')) {
          fb.rotateZ(0);
        } else if (name.includes('Thumb')) {
          fb.rotateZ(0.58);
          fb.rotateY(thumbPalmSign * 0.38);
        } else {
          fb.rotateZ(1.42);
        }
      } else if (fingerPose === 'smoke_hold') {
        // 🚬 紳士雙指夾菸手勢：食指與中指自然微伸夾穩香菸、無名指與小指輕鬆內捲、大拇指優雅微收！
        if (name.includes('Index') || name.includes('Middle')) {
          if (name.endsWith('1')) fb.rotateZ(0.10);
          else if (name.endsWith('2')) fb.rotateZ(0.16);
          else fb.rotateZ(0.10);
        } else if (name.includes('Thumb')) {
          fb.rotateZ(0.42);
          fb.rotateY(thumbPalmSign * 0.34);
        } else {
          if (name.endsWith('1')) fb.rotateZ(0.92);
          else if (name.endsWith('2')) fb.rotateZ(1.18);
          else fb.rotateZ(0.88);
        }
      } else if (fingerPose === 'open_palm') {
        if (name.includes('Thumb')) fb.rotateZ(-0.12);
        else fb.rotateZ(-0.06);
      } else if (fingerPose === 'open_bridge') {
        // 🖐 職業開放式 V 型手架（Snooker / 9-Ball Open V-Bridge）：
        // 大拇指緊緊內收並向上頂起緊貼食指關節形成 V 槽護壁；四指扇形外展拱成穩固帳篷腳撐住桌布！
        if (name.includes('Thumb')) {
          if (name.endsWith('1')) { fb.rotateZ(0.52); fb.rotateY(-thumbPalmSign * 0.48); }
          else if (name.endsWith('2')) { fb.rotateZ(0.24); fb.rotateY(-thumbPalmSign * 0.22); }
          else { fb.rotateZ(0.10); }
        } else if (name.includes('Index')) {
          if (name.endsWith('1')) { fb.rotateZ(-0.34); fb.rotateY(0.08); }
          else if (name.endsWith('2')) fb.rotateZ(0.66);
          else fb.rotateZ(0.42);
        } else if (name.includes('Middle')) {
          if (name.endsWith('1')) { fb.rotateZ(-0.28); fb.rotateY(-0.10); }
          else if (name.endsWith('2')) fb.rotateZ(0.68);
          else fb.rotateZ(0.42);
        } else if (name.includes('Ring')) {
          if (name.endsWith('1')) { fb.rotateZ(-0.20); fb.rotateY(-0.26); }
          else if (name.endsWith('2')) fb.rotateZ(0.62);
          else fb.rotateZ(0.38);
        } else {
          if (name.endsWith('1')) { fb.rotateZ(-0.14); fb.rotateY(-0.40); }
          else if (name.endsWith('2')) fb.rotateZ(0.56);
          else fb.rotateZ(0.34);
        }
      } else if (fingerPose === 'closed_bridge') {
        // 👌 職業鳳眼封閉式手架（Closed Loop Bridge）：
        // 食指拱圈緊扣球桿上方與內收的大拇指指腹合圍成「鳳眼指環」鎖死球桿；中指／無名指／小指寬幅扇形撐地穩如泰山！
        if (name.includes('Thumb')) {
          if (name.endsWith('1')) { fb.rotateZ(0.62); fb.rotateY(-thumbPalmSign * 0.14); }
          else if (name.endsWith('2')) { fb.rotateZ(0.34); fb.rotateY(thumbPalmSign * 0.22); }
          else { fb.rotateZ(0.22); }
        } else if (name.includes('Index')) {
          if (name.endsWith('1')) { fb.rotateZ(0.28); fb.rotateY(0.22); }
          else if (name.endsWith('2')) fb.rotateZ(1.26);
          else fb.rotateZ(1.04);
        } else if (name.includes('Middle')) {
          if (name.endsWith('1')) { fb.rotateZ(-0.32); fb.rotateY(-0.14); }
          else if (name.endsWith('2')) fb.rotateZ(0.56);
          else fb.rotateZ(0.34);
        } else if (name.includes('Ring')) {
          if (name.endsWith('1')) { fb.rotateZ(-0.24); fb.rotateY(-0.28); }
          else if (name.endsWith('2')) fb.rotateZ(0.52);
          else fb.rotateZ(0.32);
        } else {
          if (name.endsWith('1')) { fb.rotateZ(-0.16); fb.rotateY(-0.42); }
          else if (name.endsWith('2')) fb.rotateZ(0.46);
          else fb.rotateZ(0.28);
        }
      } else if (fingerPose === 'rail_bridge') {
        // 🪵 貼庫手架（Rail Bridge）：掌根穩靠木框、大拇指內貼成槽、食中指微勾扣住庫邊橡膠內緣！
        if (name.includes('Thumb')) {
          if (name.endsWith('1')) { fb.rotateZ(0.54); fb.rotateY(-thumbPalmSign * 0.42); }
          else { fb.rotateZ(0.20); }
        } else if (name.includes('Index')) {
          if (name.endsWith('1')) fb.rotateZ(0.22);
          else if (name.endsWith('2')) fb.rotateZ(0.88);
          else fb.rotateZ(0.68);
        } else {
          if (name.endsWith('1')) fb.rotateZ(0.14);
          else if (name.endsWith('2')) fb.rotateZ(0.76);
          else fb.rotateZ(0.55);
        }
      } else if (fingerPose === 'high_bridge') {
        // 🚀 高仰角跳球／大弧線高架三角架（Steeple Bridge）：五指陡立高拱成高塔支撐高架桿身！
        if (name.includes('Thumb')) {
          if (name.endsWith('1')) { fb.rotateZ(0.58); fb.rotateY(-thumbPalmSign * 0.32); }
          else { fb.rotateZ(0.26); }
        } else if (name.includes('Index')) {
          if (name.endsWith('1')) fb.rotateZ(0.18);
          else if (name.endsWith('2')) fb.rotateZ(0.84);
          else fb.rotateZ(0.56);
        } else {
          if (name.endsWith('1')) { fb.rotateZ(0.08); fb.rotateY(-0.18); }
          else if (name.endsWith('2')) fb.rotateZ(0.44);
          else fb.rotateZ(0.24);
        }
      } else {
        // 站立／走動：雙手五指皆自然微微向掌心內曲，徹底告別僵硬張掌！
        if (name.includes('Thumb')) {
          fb.rotateZ(0.16);
          fb.rotateY(thumbPalmSign * 0.14);
        } else {
          fb.rotateZ(0.24);
        }
      }
    }
  }

  solveLegIK(entry, side, footTargetWorld, kneePoleWorld) {
    const b = entry.bones;
    const prefix = side === 'L' ? 'Left' : 'Right';
    const upper = b[`${prefix}UpLeg`];
    const lower = b[`${prefix}Leg`];
    const foot = b[`${prefix}Foot`];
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
    // 職業選手最帥「出桿延伸＋定桿不抬頭」停頓 0.55 秒，再從容站起看球！
    entry.followThroughTimer = 0.55;
    entry.lastStrikeTip.copy(cueAnchor.tipPos);
    entry.lastStrikeDir.copy(cueAnchor.dir);
  }

  update(dt, ctx) {
    const now = performance.now();

    // 1. 首頁方案 A 1:1 即時 3D 主角展示（含左手斜握專屬球桿、右手帥氣插袋！）
    if (this.showcaseEntry) {
      const showShowcase = Boolean(ctx?.phase === 'lobby' && this.avatars.size === 0);
      this.showcaseEntry.root.visible = showShowcase;
      this.showcaseEntry.worldAuxGroup.visible = showShowcase;
      if (showShowcase && this.showcaseEntry.hasGLB) {
        this.updateIdleOrAudiencePose(this.showcaseEntry, dt, now, null, true, ctx);
      }
    }

    // 2. 切斯特菲爾德 VIP 雅座 4 位寫實正裝觀眾（抽雪茄 VIP 與互動歡呼皆流暢即時更新！）
    for (const aud of this.audience) {
      aud.root.visible = true;
      aud.worldAuxGroup.visible = false;
      if (!aud.hasGLB) continue;
      const busy = aud.cheerTimer > 0 || aud.isCigarVIP || ctx?.phase === 'simulating';
      if (!busy && aud._lastIdleTs && (now - aud._lastIdleTs) < 42) continue;
      aud._lastIdleTs = now;
      this.updateIdleOrAudiencePose(aud, dt, now, ctx?.balls, false, ctx);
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
      if (entry.smokeTimer > 0) {
        if (isShootingNow && (cueAnchor?.isStriking || (cueAnchor?.power || 0) > 0.03)) entry.smokeTimer = 0;
        else entry.smokeTimer = Math.max(0, entry.smokeTimer - dt);
      }

      const isTaunting = (entry.taunt?.timer || 0) > 0;
      const isChalking = !isTaunting && (entry.chalkRubTimer || 0) > 0;
      const isSmoking = !isTaunting && !isChalking && (entry.smokeTimer || 0) > 0;
      const chalkU = isChalking ? 1 - (entry.chalkRubTimer / 1.45) : 0;
      const smokeU = isSmoking ? 1 - (entry.smokeTimer / (entry.smokeDuration || 3.8)) : 0;
      const tauntU = isTaunting ? 1 - (entry.taunt.timer / entry.taunt.duration) : 0;
      const tauntEnv = isTaunting ? Math.min(1, tauntU * 5.2, (1 - tauntU) * 4.6) : 0;
      const tauntId = isTaunting ? entry.taunt.id : null;

      if (entry.chalkRubCube) entry.chalkRubCube.visible = isChalking;
      if (entry.chalkCueMesh) entry.chalkCueMesh.visible = isChalking;
      if (entry.cigarGroup) entry.cigarGroup.visible = isSmoking;

      const isTauntPreviewSelf = ctx.tauntPreviewId === entry.id && isTaunting;
      let hide = isViewer && (cameraMode === 'fp' || cameraMode === 'walk') && !isTauntPreviewSelf;
      if (!hide && !isTauntPreviewSelf && cameraPos && (cameraMode === 'fp' || cameraMode === 'walk')) {
        const dCam = Math.hypot(entry.currentX - cameraPos.x, entry.currentZ - cameraPos.z);
        if (dCam < 0.46) hide = true;
      }

      entry.root.visible = !hide;
      entry.worldAuxGroup.visible = !hide;

      if (entry.nameplate) {
        entry.nameplate.visible = !hide && !isTaunting;
      }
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
        : (isChalking ? '擦巧克中' : (isSmoking ? '抽菸中' : (isShootingNow ? '擊球中' : (entry.role === 'spectator' ? '觀戰' : ''))));
      this.updateNameplate(entry, entry.name, badge);

      const effectiveShooting = isShootingNow && !isTaunting && !isChalking && !isSmoking;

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
      } else if ((isTaunting || isChalking || isSmoking) && isShootingNow && cueBall) {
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

      // 方案 1A 零滑步：遠距直接瞬移定位 → 0.42 秒平滑由站立壓低進職業 40° 架桿！
      const safeGoal = clampAvatarPosition(goalX, goalZ, modeId, 0.44);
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

      const finalSafe = clampAvatarPosition(entry.currentX, entry.currentZ, modeId, 0.44);
      entry.currentX = finalSafe.x;
      entry.currentZ = finalSafe.z;

      const targetStance = effectiveShooting ? 1 : 0;
      const blendRate = effectiveShooting ? (dt / 0.42) : (dt / 0.48); // 出桿定格後從容 0.48 秒起身看球！
      if (entry.stanceBlend < targetStance) entry.stanceBlend = Math.min(1, entry.stanceBlend + blendRate);
      else if (entry.stanceBlend > targetStance) entry.stanceBlend = Math.max(0, entry.stanceBlend - blendRate);
      entry.wasShooting = effectiveShooting;
      const sb = entry.stanceBlend * entry.stanceBlend * (3 - 2 * entry.stanceBlend);

      const moveSpeed = didTeleportSnap ? 0 : Math.hypot(entry.currentX - prevX, entry.currentZ - prevZ) / Math.max(dt, 0.001);
      const isActivelyWalking = !didTeleportSnap && !effectiveShooting && (moveSpeed > 0.14 || isRemoteHumanWalking);

      // 動態感測球桿仰角（高仰角跳球／大弧線扎桿時，身體自然挺起、右肘高舉過肩往下戳擊！）
      const activeCueDir = isFollowingThrough ? entry.lastStrikeDir : cueAnchor?.dir;
      const elev01 = (effectiveShooting && activeCueDir)
        ? Math.max(0, Math.min(1, (-activeCueDir.y - 0.12) / 0.52))
        : 0;
      const isPlacingNow = entry.id === shooterId && phase === 'placing' && !isTaunting && !isChalking && !isSmoking;

      if (!didTeleportSnap) {
        entry.currentYaw = lerpAngle(entry.currentYaw, goalYaw, Math.min(1, dt * 11));
      }
      entry.currentPitch += (goalPitch - entry.currentPitch) * Math.min(1, dt * 10);
      entry.currentEyeY += (entry.targetEyeY - entry.currentEyeY) * Math.min(1, dt * 10);

      if (isActivelyWalking) entry.walkCycle += dt * Math.min(11, 5.5 + moveSpeed * 2.5);
      else entry.walkCycle += dt * 1.4;

      const walkBob = isActivelyWalking ? Math.abs(Math.sin(entry.walkCycle)) * 0.022 : 0;
      // 職業狙擊重心深度壓低（平桿 -17.5cm 讓下巴近貼球桿；高仰角跳球隨仰角平滑起身至 -4cm！）
      const stanceDrop = -(0.175 * (1 - elev01 * 0.76)) * sb;
      entry.root.position.set(entry.currentX, walkBob + stanceDrop, entry.currentZ);
      entry.root.rotation.y = -entry.currentYaw;
      if (entry.nameplate) entry.nameplate.position.y = 2.04 - 0.42 * sb * (1 - elev01 * 0.5);

      if (hide || !entry.hasGLB) continue;

      // ---------- 驅動 80 骨真實寫實 Mixamo 人體骨架！ ----------
      this.resetEntryBindPose(entry);
      entry.root.updateMatrixWorld(true);

      const fwdX = Math.cos(entry.currentYaw);
      const fwdZ = Math.sin(entry.currentYaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const rightAxis = new THREE.Vector3(rightX, 0, rightZ);
      const fwdAxis = new THREE.Vector3(fwdX, 0, fwdZ);
      const upAxis = new THREE.Vector3(0, 1, 0);

      const b = entry.bones;
      const idleBreath = Math.sin(now * 0.0022 + entry.walkCycle * 0.1) * 0.012;
      const crouchRatio = Math.max(0, Math.min(1, (1.56 - entry.currentEyeY) / 0.44));

      // 1) 職業冠軍級俯身＋髖部外開 40°（平桿深俯 71° 下巴近貼球桿、高仰角跳球自然挺起、擺自由球前傾放球！）
      let leanAngle = effectiveShooting
        ? ((1.24 - elev01 * 0.68) * sb)
        : (isPlacingNow ? 0.42 : (crouchRatio * 0.45));
      let twistAngle = -(0.50 - elev01 * 0.14) * sb;
      let hipOpenAngle = -(0.32 - elev01 * 0.10) * sb;
      let headPitchAdj = (1.10 - elev01 * 0.72) * sb;
      let headYawAdj = (0.78 - elev01 * 0.22) * sb;

      if (isTaunting) {
        hipOpenAngle = 0;
        if (tauntId === 'beckon') { leanAngle = -0.14 * tauntEnv; twistAngle = 0.22 * tauntEnv; }
        else if (tauntId === 'hattip') { leanAngle = 0.18 * tauntEnv; twistAngle = -0.18 * tauntEnv; }
        else if (tauntId === 'yawn' && tauntU >= 0.5) { leanAngle = -0.12 * Math.sin(((tauntU - 0.5) / 0.5) * Math.PI); }
        else if (tauntId === 'bird') {
          // 🖕 身體微後仰挑釁＋微微側頭盯住對手！
          leanAngle = -0.13 * tauntEnv;
          twistAngle = -0.16 * tauntEnv;
          headYawAdj = 0.18 * tauntEnv;
          headPitchAdj = 0.10 * tauntEnv;
        } else if (tauntId === 'throat') {
          leanAngle = 0.08 * tauntEnv;
          headPitchAdj = -0.08 * tauntEnv;
        } else if (tauntId === 'cry') {
          leanAngle = 0.14 * tauntEnv;
          headYawAdj = Math.sin(tauntU * Math.PI * 6) * 0.26 * tauntEnv;
        } else if (tauntId === 'shrug') {
          leanAngle = -0.06 * tauntEnv;
          headYawAdj = 0.22 * tauntEnv;
        } else if (tauntId === 'kiss') {
          leanAngle = (tauntU < 0.42 ? -0.06 : 0.14) * tauntEnv;
        } else if (tauntId === 'flex') {
          leanAngle = -0.16 * tauntEnv;
          headPitchAdj = 0.12 * tauntEnv;
        }
      } else if (isSmoking) {
        // 🚬 紳士抽菸上半身與頭部演出：深吸微點頭、隨後優雅微後仰並抬頭朝燈光吐出濃郁 3D 白色煙霧！
        hipOpenAngle = 0;
        if (smokeU < 0.46) {
          const inEnv = Math.min(1, smokeU / 0.20);
          leanAngle = -0.04 * inEnv;
          twistAngle = -0.08 * inEnv;
          headPitchAdj = -0.06 * inEnv;
          headYawAdj = 0.08 * inEnv;
        } else {
          const exU = Math.min(1, (smokeU - 0.46) / 0.42);
          const exEnv = Math.sin(exU * Math.PI);
          leanAngle = -0.10 * exEnv;
          twistAngle = 0.06 * exEnv;
          headPitchAdj = 0.28 * exEnv;
          headYawAdj = -0.08 * exEnv;
        }
      } else if (phase === 'simulating' && !isChalking && !effectiveShooting && ctx.balls?.length) {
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
      this.applyWorldAxisRotation(b.Hips, upAxis, hipOpenAngle);
      this.applyWorldAxisRotation(b.Spine, rightAxis, -totalLean * 0.34);
      this.applyWorldAxisRotation(b.Spine, upAxis, twistAngle * 0.30);
      this.applyWorldAxisRotation(b.Spine1, rightAxis, -totalLean * 0.36);
      this.applyWorldAxisRotation(b.Spine1, upAxis, twistAngle * 0.38);
      this.applyWorldAxisRotation(b.Spine2, rightAxis, -totalLean * 0.30);
      this.applyWorldAxisRotation(b.Spine2, upAxis, twistAngle * 0.32);

      // 2) 頸部與頭部抬頭回轉，下巴對準球桿軸線、專注眼神鎖死母球！
      this.applyWorldAxisRotation(b.Neck, upAxis, headYawAdj * 0.42);
      this.applyWorldAxisRotation(b.Neck, rightAxis, headPitchAdj * 0.45);
      this.applyWorldAxisRotation(b.Head, upAxis, headYawAdj * 0.58);
      this.applyWorldAxisRotation(b.Head, rightAxis, headPitchAdj * 0.55);

      entry.root.updateMatrixWorld(true);

      // 3) 雙腿 2-Bone IK（紮實職業弓箭步：前左腳微曲承重、後右腳直撐穩如磐石！）
      const kneePole = new THREE.Vector3(fwdX, 0.14, fwdZ);
      if (sb > 0.04 && !isActivelyWalking) {
        const lFoot = new THREE.Vector3(
          entry.currentX + fwdX * (0.25 * sb) - rightX * (0.11 + 0.11 * sb),
          0.075,
          entry.currentZ + fwdZ * (0.25 * sb) - rightZ * (0.11 + 0.11 * sb)
        );
        const rFoot = new THREE.Vector3(
          entry.currentX - fwdX * (0.28 * sb) + rightX * (0.11 + 0.13 * sb),
          0.075,
          entry.currentZ - fwdZ * (0.28 * sb) + rightZ * (0.11 + 0.13 * sb)
        );
        this.solveLegIK(entry, 'L', lFoot, kneePole);
        this.solveLegIK(entry, 'R', rFoot, kneePole);
      } else if (isActivelyWalking) {
        const stride = Math.sin(entry.walkCycle) * 0.25;
        const lLift = Math.max(0, Math.cos(entry.walkCycle)) * 0.08;
        const rLift = Math.max(0, -Math.cos(entry.walkCycle)) * 0.08;
        this.solveLegIK(entry, 'L', new THREE.Vector3(entry.currentX + fwdX * stride - rightX * 0.10, 0.08 + lLift, entry.currentZ + fwdZ * stride - rightZ * 0.10), kneePole);
        this.solveLegIK(entry, 'R', new THREE.Vector3(entry.currentX - fwdX * stride + rightX * 0.10, 0.08 + rLift, entry.currentZ - fwdZ * stride + rightZ * 0.10), kneePole);
      }

      // 4) 雙臂 2-Bone IK（四段職業節奏架桿 / 自由球擺球 / 嘲諷 / 擦巧克 / 觀戰帥氣拄球桿！）
      const lShoulderPos = new THREE.Vector3();
      const rShoulderPos = new THREE.Vector3();
      b.LeftArm?.getWorldPosition(lShoulderPos);
      b.RightArm?.getWorldPosition(rShoulderPos);
      if (entry.idleCueGroup) entry.idleCueGroup.visible = false;

      if (effectiveShooting && (cueAnchor || isFollowingThrough)) {
        const tipPos = isFollowingThrough ? entry.lastStrikeTip : cueAnchor.tipPos;
        const cueDir = isFollowingThrough ? entry.lastStrikeDir : cueAnchor.dir;

        // 四段職業出桿節奏：試桿預備（3 下試桿＋1 次短停頓瞄準）→ 比例拉弓蓄力 → 爆發延伸送桿定格 0.55 秒！
        let pullAmount;
        if (isFollowingThrough) {
          const ftProg = 1 - (entry.followThroughTimer / 0.55);
          const punch = Math.min(1, ftProg / 0.16); // 前 90ms 爆發穿透，接著穩穩定格！
          pullAmount = -0.18 * punch;
        } else if (cueAnchor.isStriking) {
          pullAmount = cueAnchor.pull;
        } else if (cueAnchor.power > 0.01) {
          pullAmount = cueAnchor.pull;
        } else {
          // 真實選手試桿節奏：週期 3.2 秒（前 2.2 秒輕柔來回試桿 2-3 次，後 1.0 秒於母球前短暫屏氣停頓！）
          const cyc = ((now * 0.001 + entry.featherPhase) % 3.2) / 3.2;
          if (cyc < 0.68) {
            const wave = Math.sin((cyc / 0.68) * Math.PI * 5);
            const env = Math.sin((cyc / 0.68) * Math.PI);
            pullAmount = 0.024 + (wave * 0.5 + 0.5) * 0.058 * env;
          } else {
            pullAmount = 0.018; // 屏氣停頓鎖定擊球點！
          }
        }

        const rAlong = new THREE.Vector3().subVectors(tipPos, rShoulderPos).dot(cueDir);
        const lAlong = new THREE.Vector3().subVectors(tipPos, lShoulderPos).dot(cueDir);
        const modeTable = (GAME_MODES[modeId] || GAME_MODES.nineball).table;
        const halfL = modeTable.length / 2;
        const halfW = modeTable.width / 2;
        const isHighElev = elev01 > 0.25;
        const useRest = lAlong > 1.08 && !isHighElev;
        let bridgeTarget;
        let lPose = 'open_bridge';
        let lHandBasis = null;

        // 計算球桿水平方向與世界基準向量，供左手手架與右手垂腕精準對齊！
        const cueHoriz = new THREE.Vector3(cueDir.x, 0, cueDir.z);
        if (cueHoriz.lengthSq() < 1e-6) cueHoriz.set(fwdX, 0, fwdZ);
        cueHoriz.normalize();
        const cueRight = new THREE.Vector3(-cueHoriz.z, 0, cueHoriz.x).normalize();

        if (useRest && entry.restGroup) {
          lPose = 'grip';
          const restPos = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -0.26);
          entry.restGroup.visible = true;
          entry.restGroup.position.set(restPos.x, TABLE_SURFACE_Y, restPos.z);
          entry.restGroup.rotation.set(0, -Math.atan2(cueDir.z, cueDir.x) - 0.14, 0);
          const restAng = Math.atan2(cueDir.z, cueDir.x) + 0.14;
          bridgeTarget = new THREE.Vector3(
            restPos.x - Math.cos(restAng) * 0.56,
            TABLE_SURFACE_Y + 0.10,
            restPos.z - Math.sin(restAng) * 0.56
          );
        } else {
          if (entry.restGroup) entry.restGroup.visible = false;
          const bridgeBack = isHighElev
            ? Math.max(0.18, Math.min(0.42, lAlong - 0.30))
            : Math.max(0.24, Math.min(0.56, lAlong - 0.33));
          const cueBridgePt = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -bridgeBack);
          const nearRail = Math.abs(cueBridgePt.x) > halfL - 0.055 || Math.abs(cueBridgePt.z) > halfW - 0.055;

          // 自動選擇最擬真的專業手架（九球／黑八預設「鳳眼封閉式手架」，司諾克預設「開放式 V 型手架」，貼庫／高仰角自動變形！）
          const prefBridge = this.bridgeStylePref || 'auto';
          const useClosed = prefBridge === 'closed' || (prefBridge === 'auto' && !String(modeId || '').startsWith('snooker'));
          lPose = isHighElev ? 'high_bridge' : (nearRail ? 'rail_bridge' : (useClosed ? 'closed_bridge' : 'open_bridge'));

          // 左手手掌正交對齊（local +X=腕→指尖沿球桿前傾微內斜, local +Y=掌心朝下貼布, local +Z=小指朝左外展！）
          const lX = new THREE.Vector3()
            .copy(cueHoriz).multiplyScalar(0.91)
            .addScaledVector(cueRight, useClosed ? 0.32 : 0.38)
            .addScaledVector(upAxis, isHighElev ? -0.34 : -0.14)
            .normalize();
          const lYRaw = new THREE.Vector3()
            .copy(upAxis).multiplyScalar(-0.96)
            .addScaledVector(cueRight, 0.24)
            .normalize();
          const lZ = new THREE.Vector3().crossVectors(lX, lYRaw).normalize();
          const lY = new THREE.Vector3().crossVectors(lZ, lX).normalize();
          lHandBasis = { x: lX, y: lY, z: lZ, blend: sb };

          // 精確反推手腕偏移量：讓「大拇指與食指 V 槽／鳳眼指環」精準套在 cueBridgePt 球桿軸心上，掌根穩落桌布！
          const wristBack = useClosed ? 0.072 : 0.068;
          const wristLeft = useClosed ? 0.022 : 0.036;
          const wristDrop = isHighElev ? 0.010 : (useClosed ? 0.016 : 0.017);
          bridgeTarget = new THREE.Vector3()
            .copy(cueBridgePt)
            .addScaledVector(lX, -wristBack)
            .addScaledVector(cueRight, -wristLeft)
            .addScaledVector(upAxis, -wristDrop);
          const minWristY = nearRail ? (TABLE_SURFACE_Y + 0.058) : (TABLE_SURFACE_Y + 0.026);
          bridgeTarget.y = Math.max(minWristY, bridgeTarget.y);
        }

        // 右手職業 90° 純鐘擺握桿（精準反推手腕高於球桿 ~7.4cm：讓「食指＋中指指槽」穩穩托住球桿後把而非手腕穿桿！）
        const baseGrip = Math.max(0.90, Math.min(isHighElev ? 1.06 : 1.24, rAlong + 0.02));
        const gripBack = Math.max(0.74, Math.min(isHighElev ? 1.20 : 1.40, baseGrip + pullAmount));
        const cueGripPt = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -gripBack);

        // 右手手掌正交對齊（local +Z=大拇指/食指精準沿 +cueDir 朝向母球, local +X=手腕垂墜直指下方, local +Y=掌心朝內包桿！）
        const rZ = new THREE.Vector3().copy(cueDir).normalize();
        const downPerp = new THREE.Vector3(0, -1, 0).addScaledVector(rZ, rZ.y);
        if (downPerp.lengthSq() < 1e-5) downPerp.set(0, -1, 0);
        const rX = downPerp.normalize();
        const rY = new THREE.Vector3().crossVectors(rZ, rX).normalize();
        const rHandBasis = { x: rX, y: rY, z: rZ, blend: sb };

        // 將 RightHand 腕骨置於球桿上方 7.4cm、微偏外側 2.2cm，讓自然垂落的食指／中指／拇指指環精準鎖死球桿後把！
        const gripTarget = new THREE.Vector3()
          .copy(cueGripPt)
          .addScaledVector(rX, -0.074)
          .addScaledVector(rY, -0.022);
        gripTarget.y = Math.max(TABLE_SURFACE_Y + 0.092, Math.min(rShoulderPos.y + 0.44, gripTarget.y));

        if (sb < 0.999) {
          const standL = new THREE.Vector3(lShoulderPos.x + fwdX * 0.04 - rightX * 0.05, lShoulderPos.y - 0.50, lShoulderPos.z + fwdZ * 0.04 - rightZ * 0.05);
          const standR = new THREE.Vector3(rShoulderPos.x + fwdX * 0.04 + rightX * 0.05, rShoulderPos.y - 0.50, rShoulderPos.z + fwdZ * 0.04 + rightZ * 0.05);
          bridgeTarget.lerpVectors(standL, bridgeTarget, sb);
          gripTarget.lerpVectors(standR, gripTarget, sb);
        }

        // 左肘自然微彎外展；右肘筆直高提指天，打造 90° 純垂直鐘擺前臂！
        const leftPole = new THREE.Vector3(-fwdX * 0.16 - rightX * 0.92, 0.38 + elev01 * 0.35, -fwdZ * 0.16 - rightZ * 0.92);
        const rightPole = new THREE.Vector3(-cueDir.x * 0.08 + rightX * (0.06 + elev01 * 0.20), 1.0, -cueDir.z * 0.08 + rightZ * (0.06 + elev01 * 0.20));

        this.solveArmIK(entry, 'L', bridgeTarget, leftPole, sb > 0.55 ? lPose : 'neutral', 0.36 * sb, null, 0, lHandBasis);
        this.solveArmIK(entry, 'R', gripTarget, rightPole, sb > 0.55 ? 'pro_grip' : 'neutral', 0, null, 0, rHandBasis);
      } else if (isPlacingNow && ctx.hoverPlacePos) {
        // 自由球擺球真人放球姿態：微傾身伸出右手將白球放上檯面！
        if (entry.restGroup) entry.restGroup.visible = false;
        const hp = ctx.hoverPlacePos;
        const placeR = new THREE.Vector3(hp.x, TABLE_SURFACE_Y + 0.08, hp.z);
        const lHand = new THREE.Vector3(lShoulderPos.x + fwdX * 0.06 - rightX * 0.10, lShoulderPos.y - 0.44, lShoulderPos.z + fwdZ * 0.06 - rightZ * 0.10);
        this.solveArmIK(entry, 'L', lHand, new THREE.Vector3(-fwdX * 0.7 - rightX * 0.5, -0.2, -fwdZ * 0.7 - rightZ * 0.5), 'neutral', -0.7);
        this.solveArmIK(entry, 'R', placeR, new THREE.Vector3(rightX * 0.6, 0.5, rightZ * 0.6), 'neutral', 0.3);
      } else if (isTaunting) {
        if (entry.restGroup) entry.restGroup.visible = false;
        let lHand, rHand, lPole, rPole;
        let lPose = 'neutral', rPose = 'neutral';
        let lTwist = 0, rTwist = 0;
        let lWristAxis = null, lWristRad = 0, rWristAxis = null, rWristRad = 0;

        if (tauntId === 'bird') {
          // 🖕 經典霸氣比中指：左手帥氣插腰、右手朝前外側高舉避開臉部、手背對準對手豎中指上下挑釁！
          const pump = Math.pow(Math.abs(Math.sin(tauntU * Math.PI * 3.0)), 0.75) * 0.085;
          const thrust = Math.min(1, tauntU * 4.5) * 0.44;
          lHand = new THREE.Vector3(
            lShoulderPos.x - fwdX * 0.04 - rightX * 0.14,
            lShoulderPos.y - 0.34,
            lShoulderPos.z - fwdZ * 0.04 - rightZ * 0.14
          );
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * thrust + rightX * 0.14,
            rShoulderPos.y + 0.03 + pump,
            rShoulderPos.z + fwdZ * thrust + rightZ * 0.14
          );
          lPole = new THREE.Vector3(-rightX * 1.0, 0.12, -rightZ * 1.0);
          // 右肘朝正下方微外展，前臂筆直朝天、中指直挺挺指向天空超清晰！
          rPole = new THREE.Vector3(rightX * 0.32 - fwdX * 0.10, -1.0, rightZ * 0.32 - fwdZ * 0.10);
          lPose = 'fist';
          rPose = 'middle_finger';
          lTwist = -0.55;
          rTwist = 0.68;
          rWristAxis = rightAxis;
          rWristRad = 0.14;
        } else if (tauntId === 'throat') {
          // 💀 割喉宣戰：前半段兩指手刀橫劃過咽喉 → 後半段猛然伸直食指指向對手！
          lHand = new THREE.Vector3(lShoulderPos.x - rightX * 0.06, lShoulderPos.y - 0.46, lShoulderPos.z - rightZ * 0.06);
          lPole = new THREE.Vector3(-fwdX * 0.5 - rightX * 0.7, -0.3, -fwdZ * 0.5 - rightZ * 0.7);
          lTwist = -0.8;
          if (tauntU < 0.52) {
            const su = Math.min(1, tauntU / 0.46);
            const across = -0.16 + su * 0.34;
            rHand = new THREE.Vector3(
              (lShoulderPos.x + rShoulderPos.x) * 0.5 + fwdX * 0.22 + rightX * across,
              rShoulderPos.y + 0.05,
              (lShoulderPos.z + rShoulderPos.z) * 0.5 + fwdZ * 0.22 + rightZ * across
            );
            rPole = new THREE.Vector3(rightX * 0.95, -0.35, rightZ * 0.95);
            rPose = 'knife_hand';
            rTwist = -0.5;
          } else {
            const pu = Math.min(1, (tauntU - 0.52) / 0.22);
            rHand = new THREE.Vector3(
              rShoulderPos.x + fwdX * (0.24 + pu * 0.30) - rightX * 0.02,
              rShoulderPos.y + 0.03,
              rShoulderPos.z + fwdZ * (0.24 + pu * 0.30) - rightZ * 0.02
            );
            rPole = new THREE.Vector3(rightX * 0.65, -0.65, rightZ * 0.65);
            rPose = 'point';
            rTwist = 0.15;
          }
        } else if (tauntId === 'cry') {
          // 😭 假哭抹淚嘲諷：雙手握拳舉在眼頰前交替轉圈揉眼，嘲諷值破表！
          const w1 = Math.sin(tauntU * Math.PI * 10);
          const w2 = Math.cos(tauntU * Math.PI * 10);
          lHand = new THREE.Vector3(
            lShoulderPos.x + fwdX * 0.24 + rightX * (0.04 + w2 * 0.025),
            lShoulderPos.y + 0.18 + w1 * 0.035,
            lShoulderPos.z + fwdZ * 0.24 + rightZ * (0.04 + w2 * 0.025)
          );
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * 0.24 - rightX * (0.04 + w2 * 0.025),
            rShoulderPos.y + 0.18 - w1 * 0.035,
            rShoulderPos.z + fwdZ * 0.24 - rightZ * (0.04 + w2 * 0.025)
          );
          lPole = new THREE.Vector3(-rightX * 0.85, -0.65, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.65, rightZ * 0.85);
          lPose = 'fist';
          rPose = 'fist';
          lTwist = 0.65;
          rTwist = -0.65;
        } else if (tauntId === 'shrug') {
          // 🤷 兩手一攤無奈傻眼：雙臂外展抬高、雙掌張開朝天！
          const lift = tauntEnv;
          this.applyWorldAxisRotation(b.LeftShoulder, fwdAxis, 0.24 * lift);
          this.applyWorldAxisRotation(b.RightShoulder, fwdAxis, -0.24 * lift);
          lHand = new THREE.Vector3(
            lShoulderPos.x + fwdX * (0.22 * lift) - rightX * (0.28 * lift + 0.08),
            lShoulderPos.y - 0.16 + 0.12 * lift,
            lShoulderPos.z + fwdZ * (0.22 * lift) - rightZ * (0.28 * lift + 0.08)
          );
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * (0.22 * lift) + rightX * (0.28 * lift + 0.08),
            rShoulderPos.y - 0.16 + 0.12 * lift,
            rShoulderPos.z + fwdZ * (0.22 * lift) + rightZ * (0.28 * lift + 0.08)
          );
          lPole = new THREE.Vector3(-fwdX * 0.35 - rightX * 0.45, -1.0, -fwdZ * 0.35 - rightZ * 0.45);
          rPole = new THREE.Vector3(-fwdX * 0.35 + rightX * 0.45, -1.0, -fwdZ * 0.35 + rightZ * 0.45);
          lPose = 'open_palm';
          rPose = 'open_palm';
          lTwist = -1.35;
          rTwist = 1.35;
        } else if (tauntId === 'kiss') {
          // 😘 紳士飛吻挑釁：右手輕貼嘴唇，隨即優雅向前揮掌送出飛吻！
          lHand = new THREE.Vector3(lShoulderPos.x - rightX * 0.08, lShoulderPos.y - 0.46, lShoulderPos.z - rightZ * 0.08);
          lPole = new THREE.Vector3(-fwdX * 0.6 - rightX * 0.6, -0.3, -fwdZ * 0.6 - rightZ * 0.6);
          lTwist = -0.8;
          const blow = tauntU < 0.42 ? 0 : Math.min(1, (tauntU - 0.42) / 0.32);
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * (0.22 + blow * 0.28) - rightX * (0.10 - blow * 0.14),
            rShoulderPos.y + 0.16 - blow * 0.06,
            rShoulderPos.z + fwdZ * (0.22 + blow * 0.28) - rightZ * (0.10 - blow * 0.14)
          );
          rPole = new THREE.Vector3(rightX * 0.85, -0.45, rightZ * 0.85);
          rPose = 'open_palm';
          rTwist = blow > 0.3 ? 1.1 : -0.4;
        } else if (tauntId === 'flex') {
          // 💪 經典對稱雙臂二頭肌炫耀：雙肘齊肩微收、雙拳對稱緊握內勾、霸氣十足！
          const pulse = Math.sin(tauntU * Math.PI * 5) * 0.022;
          lHand = new THREE.Vector3(
            lShoulderPos.x + fwdX * 0.10 - rightX * (0.21 - pulse),
            lShoulderPos.y + 0.19 + pulse,
            lShoulderPos.z + fwdZ * 0.10 - rightZ * (0.21 - pulse)
          );
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * 0.10 + rightX * (0.21 - pulse),
            rShoulderPos.y + 0.19 + pulse,
            rShoulderPos.z + fwdZ * 0.10 + rightZ * (0.21 - pulse)
          );
          lPole = new THREE.Vector3(-rightX * 1.0, -0.14, -rightZ * 1.0);
          rPole = new THREE.Vector3(rightX * 1.0, -0.14, rightZ * 1.0);
          lPose = 'fist';
          rPose = 'fist';
          lTwist = 0.72;
          rTwist = -0.72;
        } else if (tauntId === 'beckon') {
          const curl = Math.sin(tauntU * Math.PI * 8);
          lHand = new THREE.Vector3(lShoulderPos.x - rightX * 0.06, lShoulderPos.y - 0.48, lShoulderPos.z - rightZ * 0.06);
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
          lHand = new THREE.Vector3(lShoulderPos.x + fwdX * 0.18 - rightX * 0.30, lShoulderPos.y - 0.18, lShoulderPos.z + fwdZ * 0.18 - rightZ * 0.30);
          rHand = new THREE.Vector3(rShoulderPos.x + fwdX * 0.16 - rightX * 0.02, rShoulderPos.y + 0.28 * tauntEnv, rShoulderPos.z + fwdZ * 0.16 - rightZ * 0.02);
          lPole = new THREE.Vector3(-rightX * 0.8, -0.5, -rightZ * 0.8);
          rPole = new THREE.Vector3(rightX * 0.9, 0.25, rightZ * 0.9);
        } else {
          const watchPhase = tauntU < 0.52 ? 1 : Math.max(0, 1 - (tauntU - 0.52) * 5);
          const yawnPhase = tauntU >= 0.45 ? Math.sin(Math.min(1, (tauntU - 0.45) / 0.55) * Math.PI) : 0;
          lHand = new THREE.Vector3(lShoulderPos.x + fwdX * (0.06 + 0.28 * watchPhase) + rightX * (0.14 * watchPhase - 0.04), lShoulderPos.y - 0.50 + 0.42 * watchPhase, lShoulderPos.z + fwdZ * (0.06 + 0.28 * watchPhase) + rightZ * (0.14 * watchPhase - 0.04));
          rHand = new THREE.Vector3(rShoulderPos.x + fwdX * (0.06 + 0.20 * yawnPhase) - rightX * (0.12 * yawnPhase - 0.04), rShoulderPos.y - 0.50 + 0.58 * yawnPhase, rShoulderPos.z + fwdZ * (0.06 + 0.20 * yawnPhase) - rightZ * (0.12 * yawnPhase - 0.04));
          lPole = new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85);
        }
        this.solveArmIK(entry, 'L', lHand, lPole, lPose, lTwist, lWristAxis, lWristRad);
        this.solveArmIK(entry, 'R', rHand, rPole, rPose, rTwist, rWristAxis, rWristRad);
      } else if (isChalking) {
        if (entry.restGroup) entry.restGroup.visible = false;
        const rubAng = chalkU * Math.PI * 6;
        const tx = (lShoulderPos.x + rShoulderPos.x) * 0.5 + fwdX * 0.34 - rightX * 0.04;
        const tz = (lShoulderPos.z + rShoulderPos.z) * 0.5 + fwdZ * 0.34 - rightZ * 0.04;
        const ty = (lShoulderPos.y + rShoulderPos.y) * 0.5 - 0.14;
        this.solveArmIK(entry, 'L', new THREE.Vector3(tx, ty - 0.12, tz), new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85), 'grip');
        this.solveArmIK(entry, 'R', new THREE.Vector3(tx + rightX * Math.cos(rubAng) * 0.04, ty + 0.04, tz + rightZ * Math.cos(rubAng) * 0.04), new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85), 'grip');
      } else if (isSmoking) {
        // 🚬 四段電影級紳士抽菸動畫：抬手雙指夾菸就唇 → 深吸菸頭火光驟亮 → 放手微仰頭吐出 3D 白色上升煙霧 → 從容收回！
        if (entry.restGroup) entry.restGroup.visible = false;
        const headPos = new THREE.Vector3();
        if (b.Head) b.Head.getWorldPosition(headPos);
        else headPos.set((lShoulderPos.x + rShoulderPos.x) * 0.5, lShoulderPos.y + 0.22, (lShoulderPos.z + rShoulderPos.z) * 0.5);

        // 左手自然筆直垂放西褲側邊，展現從容不迫的紳士儀態！
        const lSide = new THREE.Vector3(
          lShoulderPos.x + fwdX * 0.025 - rightX * 0.038,
          lShoulderPos.y - (entry.isFemale ? 0.47 : 0.52),
          lShoulderPos.z + fwdZ * 0.025 - rightZ * 0.038
        );
        const lPole = new THREE.Vector3(-fwdX * 0.90 - rightX * 0.20, -0.18, -fwdZ * 0.90 - rightZ * 0.20);
        this.solveArmIK(entry, 'L', lSide, lPole, 'neutral', -0.90);

        const mouthHandPos = new THREE.Vector3()
          .copy(headPos)
          .addScaledVector(fwdAxis, 0.16)
          .addScaledVector(rightAxis, 0.055)
          .addScaledVector(upAxis, -0.055);
        const casualHandPos = new THREE.Vector3(
          rShoulderPos.x + fwdX * 0.24 + rightX * 0.16,
          rShoulderPos.y - 0.25,
          rShoulderPos.z + fwdZ * 0.24 + rightZ * 0.16
        );
        const dropY = entry.isFemale ? 0.48 : 0.52;
        const restHandPos = new THREE.Vector3(
          rShoulderPos.x + fwdX * 0.05 + rightX * 0.06,
          rShoulderPos.y - dropY,
          rShoulderPos.z + fwdZ * 0.05 + rightZ * 0.06
        );

        let rTarget = new THREE.Vector3();
        let handPhase = 0; // 1 = at mouth, 0 = casual hold
        let emberGlow = 1.6;
        if (smokeU < 0.22) {
          const t = smokeU / 0.22;
          const ease = t * t * (3 - 2 * t);
          rTarget.lerpVectors(casualHandPos, mouthHandPos, ease);
          handPhase = ease;
          emberGlow = 1.6 + ease * 1.0;
        } else if (smokeU < 0.46) {
          const t = (smokeU - 0.22) / 0.24;
          rTarget.copy(mouthHandPos);
          handPhase = 1;
          emberGlow = 2.6 + Math.sin(t * Math.PI) * 2.4;
        } else if (smokeU < 0.64) {
          const t = (smokeU - 0.46) / 0.18;
          const ease = t * t * (3 - 2 * t);
          rTarget.lerpVectors(mouthHandPos, casualHandPos, ease);
          handPhase = 1 - ease;
          emberGlow = 2.6 - ease * 1.1;
        } else if (smokeU < 0.86) {
          rTarget.copy(casualHandPos);
          handPhase = 0;
          emberGlow = 1.5;
        } else {
          const t = (smokeU - 0.86) / 0.14;
          const ease = t * t * (3 - 2 * t);
          rTarget.lerpVectors(casualHandPos, restHandPos, ease);
          handPhase = 0;
          emberGlow = 1.4 * (1 - ease);
        }
        if (entry.cigarEmberMat) entry.cigarEmberMat.emissiveIntensity = emberGlow;

        // 精算右手手掌正交座標：就唇時掌心朝嘴（濾嘴對嘴、火光朝前外露）；放下時輕鬆側持夾菸！
        const mX = new THREE.Vector3().addScaledVector(upAxis, 0.72).addScaledVector(rightAxis, -0.54).addScaledVector(fwdAxis, 0.30).normalize();
        const mYRaw = new THREE.Vector3().addScaledVector(fwdAxis, -0.84).addScaledVector(rightAxis, -0.42).addScaledVector(upAxis, -0.26).normalize();
        const cX = new THREE.Vector3().addScaledVector(fwdAxis, 0.74).addScaledVector(upAxis, 0.46).addScaledVector(rightAxis, 0.24).normalize();
        const cYRaw = new THREE.Vector3().addScaledVector(upAxis, 0.44).addScaledVector(rightAxis, -0.68).addScaledVector(fwdAxis, -0.40).normalize();

        const sX = new THREE.Vector3().lerpVectors(cX, mX, handPhase).normalize();
        const sYRaw = new THREE.Vector3().lerpVectors(cYRaw, mYRaw, handPhase).normalize();
        const sZ = new THREE.Vector3().crossVectors(sX, sYRaw).normalize();
        const sY = new THREE.Vector3().crossVectors(sZ, sX).normalize();
        const rPole = new THREE.Vector3(rightX * 0.82 - fwdX * 0.15, -0.58, rightZ * 0.82 - fwdZ * 0.15);
        this.solveArmIK(entry, 'R', rTarget, rPole, 'smoke_hold', 0, null, 0, { x: sX, y: sY, z: sZ, blend: 1 });

        // 🚬 多層次真實捲曲 3D 煙霧系統（大口吐出濃白主煙流＋外層飄散淡藍灰煙霧雲＋菸頭持續細煙絲！）
        if (ctx?.spawnSmoke) {
          entry.smokeEmitCooldown = Math.max(0, (entry.smokeEmitCooldown || 0) - dt);
          entry.tipSmokeCooldown = Math.max(0, (entry.tipSmokeCooldown || 0) - dt);
          if (smokeU >= 0.46 && smokeU <= 0.84 && entry.smokeEmitCooldown <= 0) {
            entry.smokeEmitCooldown = 0.044;
            const mouthWorld = new THREE.Vector3()
              .copy(headPos)
              .addScaledVector(fwdAxis, 0.13)
              .addScaledVector(upAxis, -0.035);
            const exhaleDir = new THREE.Vector3(
              fwdX * 0.78 + (Math.random() - 0.5) * 0.26,
              0.48 + Math.random() * 0.24,
              fwdZ * 0.78 + (Math.random() - 0.5) * 0.26
            ).normalize();
            // 內層濃郁乳白主煙流
            ctx.spawnSmoke(mouthWorld, exhaleDir, {
              speed: 0.46 + Math.random() * 0.18,
              scale: 0.078,
              maxScale: 0.46,
              life: 2.65,
              opacity: 0.56,
              color: '#eef3fa'
            });
            // 外層大面積柔霧捲曲白煙雲（隨燈光拉出真實煙霧繚繞感！）
            if (Math.random() < 0.72) {
              ctx.spawnSmoke(mouthWorld, exhaleDir, {
                speed: 0.30 + Math.random() * 0.14,
                scale: 0.115,
                maxScale: 0.74,
                life: 3.45,
                opacity: 0.32,
                color: '#d4dfec'
              });
            }
          }
          // 菸頭燃燒處持續嫋嫋上升細長青白煙絲
          if (entry.cigarEmberTip && entry.tipSmokeCooldown <= 0) {
            entry.tipSmokeCooldown = 0.13;
            const tipW = new THREE.Vector3();
            entry.cigarEmberTip.getWorldPosition(tipW);
            ctx.spawnSmoke(tipW, new THREE.Vector3((Math.random() - 0.5) * 0.12, 1, (Math.random() - 0.5) * 0.12).normalize(), {
              speed: 0.17,
              scale: 0.030,
              maxScale: 0.26,
              life: 2.1,
              opacity: 0.34,
              color: '#dde6f2'
            });
          }
        }
      } else {
        if (entry.restGroup) entry.restGroup.visible = false;
        // 雙肩放鬆下垂＋掌心自然向大腿內側旋轉，呈現高級西裝模特兒自然站姿！
        this.applyWorldAxisRotation(b.LeftShoulder, fwdAxis, -0.13);
        this.applyWorldAxisRotation(b.RightShoulder, fwdAxis, 0.13);
        entry.root.updateMatrixWorld(true);
        b.LeftArm?.getWorldPosition(lShoulderPos);
        b.RightArm?.getWorldPosition(rShoulderPos);

        const isWin = phase === 'frame_over' && ctx.winnerId === entry.id;
        const holdRestingCue = Boolean(
          entry.idleCueGroup &&
          !isWin &&
          !isActivelyWalking &&
          entry.role === 'player' &&
          entry.id !== shooterId
        );
        const armSwing = isActivelyWalking ? Math.sin(entry.walkCycle) * 0.18 : 0;
        const dropY = entry.isFemale ? 0.48 : 0.52;
        let lHand = new THREE.Vector3(
          lShoulderPos.x + fwdX * (0.04 - armSwing) - rightX * 0.045,
          lShoulderPos.y - dropY + Math.abs(armSwing) * 0.04,
          lShoulderPos.z + fwdZ * (0.04 - armSwing) - rightZ * 0.045
        );
        let lPole = new THREE.Vector3(-fwdX * 0.85 - rightX * 0.25, -0.15, -fwdZ * 0.85 - rightZ * 0.25);
        let lPose = 'neutral';
        let lTwist = -0.90;
        let rHand;
        let rPole;
        let rPose = 'neutral';
        let rTwist = isWin ? 0 : 0.90;

        let lHandBasis = null;
        if (holdRestingCue) {
          // 🧍‍♂️ 方案 A 1:1 紳士觀戰拄桿：左手五指緊扣斜靠球桿、右手自然筆直垂放西褲側邊（零外展雞翅手肘！）
          const gripPos = new THREE.Vector3(
            entry.currentX + fwdX * 0.17 - rightX * 0.22,
            entry.isFemale ? 0.98 : 1.04,
            entry.currentZ + fwdZ * 0.17 - rightZ * 0.22
          );
          const floorPos = new THREE.Vector3(
            entry.currentX + fwdX * 0.22 - rightX * 0.34,
            0.01,
            entry.currentZ + fwdZ * 0.22 - rightZ * 0.34
          );
          const cueUp = new THREE.Vector3().subVectors(gripPos, floorPos).normalize();
          entry.idleCueGroup.visible = true;
          entry.idleCueGroup.position.copy(floorPos);
          entry.idleCueGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cueUp);

          const cZ = cueUp.clone().negate();
          const cXRaw = new THREE.Vector3(rightX * 0.78 + fwdX * 0.62, 0, rightZ * 0.78 + fwdZ * 0.62).normalize();
          const cY = new THREE.Vector3().crossVectors(cZ, cXRaw).normalize();
          const cX = new THREE.Vector3().crossVectors(cY, cZ).normalize();
          lHandBasis = { x: cX, y: cY, z: cZ, blend: 1 };

          lHand = gripPos.clone().addScaledVector(cX, -0.068).addScaledVector(cY, -0.022);
          lPole = new THREE.Vector3(-fwdX * 0.55 - rightX * 0.68, -0.82, -fwdZ * 0.55 - rightZ * 0.68);
          lPose = 'grip';
          lTwist = 0;
          rHand = new THREE.Vector3(
            rShoulderPos.x + fwdX * 0.025 + rightX * 0.035,
            rShoulderPos.y - dropY,
            rShoulderPos.z + fwdZ * 0.025 + rightZ * 0.035
          );
          rPole = new THREE.Vector3(-fwdX * 0.92 + rightX * 0.18, -0.18, -fwdZ * 0.92 + rightZ * 0.18);
          rTwist = 0.90;
        } else {
          rHand = isWin
            ? new THREE.Vector3(rShoulderPos.x + fwdX * 0.14 + rightX * 0.08, rShoulderPos.y + 0.24 + Math.sin(now * 0.006) * 0.03, rShoulderPos.z + fwdZ * 0.14 + rightZ * 0.08)
            : new THREE.Vector3(
                rShoulderPos.x + fwdX * (0.04 + armSwing) + rightX * 0.045,
                rShoulderPos.y - dropY + Math.abs(armSwing) * 0.04,
                rShoulderPos.z + fwdZ * (0.04 + armSwing) + rightZ * 0.045
              );
          rPole = new THREE.Vector3(-fwdX * 0.85 + rightX * 0.25, -0.15, -fwdZ * 0.85 + rightZ * 0.25);
        }
        this.solveArmIK(entry, 'L', lHand, lPole, lPose, lTwist, null, 0, lHandBasis);
        this.solveArmIK(entry, 'R', rHand, rPole, rPose, rTwist);
      }
    }
  }

  /**
   * 驅動方案 A 首頁單手持桿主角 ＆ 4 位安坐於 VIP 沙發椅上的頂級俱樂部觀眾（抽雪茄吞雲吐霧、輕鬆交談、追球轉頭、進球鼓掌！）
   */
  updateIdleOrAudiencePose(entry, dt, now, balls, isShowcase, ctx = null) {
    if (entry.cheerTimer > 0) entry.cheerTimer = Math.max(0, entry.cheerTimer - dt);
    const cheering = entry.cheerTimer > 0;
    const seated = Boolean(entry.isSeated && !isShowcase);
    const showVipCigar = Boolean(entry.isCigarVIP && seated && (ctx?.venueTheme || 'whiskey') !== 'crucible' && !cheering);
    if (entry.cigarGroup) entry.cigarGroup.visible = showVipCigar;

    if (isShowcase) {
      entry.currentYaw = 2.42 + Math.sin(now * 0.00045) * 0.045;
    }

    const fwdX = Math.cos(entry.currentYaw);
    const fwdZ = Math.sin(entry.currentYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const rightAxis = new THREE.Vector3(rightX, 0, rightZ);
    const fwdAxis = new THREE.Vector3(fwdX, 0, fwdZ);
    const upAxis = new THREE.Vector3(0, 1, 0);

    // 坐姿：重心穩穩落於真皮沙發坐墊（座面 Y = 0.45m），絕不懸空也不站起穿椅！
    const seatDropY = seated ? (entry.isFemale ? -0.34 : -0.37) : 0;
    const seatFwdShift = seated ? 0.03 : 0;
    const rootX = entry.currentX + fwdX * seatFwdShift;
    const rootZ = entry.currentZ + fwdZ * seatFwdShift;

    entry.root.position.set(rootX, seatDropY, rootZ);
    entry.root.rotation.y = -entry.currentYaw;

    this.resetEntryBindPose(entry);
    entry.root.updateMatrixWorld(true);

    const b = entry.bones;
    const breath = Math.sin(now * 0.002 + entry.slotIndex * 1.4) * 0.014;

    // VIP 抽雪茄節奏（Marcus 每 8.4 秒從容舉起雪茄吸一口、接著緩緩吐出嫋嫋 3D 白煙！）
    let vipPuffLevel = 0;
    let vipExhale = false;
    if (showVipCigar) {
      const cyc = ((now * 0.001 + 2.2) % 8.4) / 8.4;
      if (cyc < 0.12) vipPuffLevel = cyc / 0.12;
      else if (cyc < 0.25) vipPuffLevel = 1;
      else if (cyc < 0.36) vipPuffLevel = 1 - (cyc - 0.25) / 0.11;
      else if (cyc < 0.56) vipExhale = true;
    }

    if (seated) {
      // 1) 坐姿上身姿態：依個人風格微靠真皮沙發，追球／歡呼自然前傾投入，抽雪茄吐煙時慵懶後靠！
      let spineTilt = entry.isFemale ? 0.05 : 0.09;
      if (cheering && entry.cheerKind === 'big') spineTilt = -0.15;
      else if (cheering && entry.cheerKind === 'light') spineTilt = -0.06;
      else if (cheering && entry.cheerKind === 'ooh') spineTilt = -0.12;
      else if (vipExhale) spineTilt = 0.13;
      this.applyWorldAxisRotation(b.Spine, rightAxis, (spineTilt - breath) * 0.45);
      this.applyWorldAxisRotation(b.Spine1, rightAxis, (spineTilt - breath) * 0.35);
      this.applyWorldAxisRotation(b.Spine2, rightAxis, (spineTilt - breath) * 0.20);

      // 2) 坐姿雙腿 2-Bone IK：大腿水平服貼真皮坐墊，Olivia 優雅微併膝、男士自然寬坐穩踩地板！
      entry.root.updateMatrixWorld(true);
      const footFwdL = entry.isFemale ? 0.45 : (entry.isCigarVIP ? 0.50 : 0.47);
      const footFwdR = entry.isFemale ? 0.40 : (entry.isCigarVIP ? 0.44 : 0.49);
      const footSide = entry.isFemale ? 0.085 : 0.135;
      const kneePole = new THREE.Vector3(fwdX * 0.65, 1.0, fwdZ * 0.65);
      const lFoot = new THREE.Vector3(
        entry.currentX + fwdX * footFwdL - rightX * footSide,
        0.075,
        entry.currentZ + fwdZ * footFwdL - rightZ * footSide
      );
      const rFoot = new THREE.Vector3(
        entry.currentX + fwdX * footFwdR + rightX * footSide,
        0.075,
        entry.currentZ + fwdZ * footFwdR + rightZ * footSide
      );
      this.solveLegIK(entry, 'L', lFoot, kneePole);
      this.solveLegIK(entry, 'R', rFoot, kneePole);
    } else {
      this.applyWorldAxisRotation(b.Spine2, rightAxis, -(breath + (cheering && entry.cheerKind === 'ooh' ? 0.12 : 0)));
      if (isShowcase) {
        // 方案 A 主角微側身＋自信微揚下巴注視前方球桌與鏡頭！
        this.applyWorldAxisRotation(b.Spine1, upAxis, 0.10);
        this.applyWorldAxisRotation(b.Head, upAxis, -0.12);
        this.applyWorldAxisRotation(b.Head, rightAxis, 0.03);
      }
      if (!cheering) {
        this.applyWorldAxisRotation(b.LeftShoulder, fwdAxis, -0.11);
        this.applyWorldAxisRotation(b.RightShoulder, fwdAxis, 0.11);
      }
    }

    // 3) 坐姿 VIP 頭頸演出：有球滾動時齊刷刷追球，空檔時 Olivia 與 Marcus 自然聊天互動、偶爾望向球桌！
    if (!isShowcase) {
      let trackedBall = false;
      if (balls?.length) {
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
          trackedBall = true;
        }
      }
      if (!trackedBall && seated) {
        const talkSway = Math.sin(now * 0.0009 + entry.slotIndex * 2.1);
        if (entry.id === 'aud_1') {
          // Olivia 在對聊與看球之間自然轉頭微笑
          this.applyWorldAxisRotation(b.Head, upAxis, 0.18 + talkSway * 0.24);
          this.applyWorldAxisRotation(b.Head, rightAxis, Math.sin(now * 0.0018) * 0.04);
        } else if (entry.isCigarVIP) {
          // Marcus 抽雪茄時偶爾望向 Olivia，吐煙時愜意微抬頭！
          this.applyWorldAxisRotation(b.Head, upAxis, -0.14 + talkSway * 0.20);
          if (vipExhale) this.applyWorldAxisRotation(b.Head, rightAxis, 0.16);
        } else {
          this.applyWorldAxisRotation(b.Head, upAxis, talkSway * 0.22);
        }
      }
    }

    entry.root.updateMatrixWorld(true);
    const lSh = new THREE.Vector3();
    const rSh = new THREE.Vector3();
    b.LeftArm?.getWorldPosition(lSh);
    b.RightArm?.getWorldPosition(rSh);
    if (entry.idleCueGroup) entry.idleCueGroup.visible = false;

    if (isShowcase) {
      // 🧍‍♂️ 方案 A 1:1 經典主視覺站姿：左手五指緊握斜倚專屬球桿（桿尾穩落地毯、桿頭優雅斜過左肩），右手筆直從容貼於右西褲側邊！
      const gripPos = new THREE.Vector3(
        entry.currentX + fwdX * 0.17 - rightX * 0.22,
        entry.isFemale ? 0.98 : 1.04,
        entry.currentZ + fwdZ * 0.17 - rightZ * 0.22
      );
      const floorPos = new THREE.Vector3(
        entry.currentX + fwdX * 0.22 - rightX * 0.34,
        0.01,
        entry.currentZ + fwdZ * 0.22 - rightZ * 0.34
      );
      const cueUp = new THREE.Vector3().subVectors(gripPos, floorPos).normalize();
      if (entry.idleCueGroup) {
        entry.idleCueGroup.visible = true;
        entry.idleCueGroup.position.copy(floorPos);
        entry.idleCueGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cueUp);
      }
      // 精準以 LeftHand 正交座標反推手腕偏移，讓左手五指 100% 緊貼包圍球桿木身絕不懸空！
      const cZ = cueUp.clone().negate();
      const cXRaw = new THREE.Vector3(rightX * 0.78 + fwdX * 0.62, 0, rightZ * 0.78 + fwdZ * 0.62).normalize();
      const cY = new THREE.Vector3().crossVectors(cZ, cXRaw).normalize();
      const cX = new THREE.Vector3().crossVectors(cY, cZ).normalize();
      const lWristTarget = gripPos.clone().addScaledVector(cX, -0.068).addScaledVector(cY, -0.022);
      const lPole = new THREE.Vector3(-fwdX * 0.55 - rightX * 0.68, -0.82, -fwdZ * 0.55 - rightZ * 0.68);

      const dropY = entry.isFemale ? 0.47 : 0.52;
      const rRelax = new THREE.Vector3(
        rSh.x + fwdX * 0.025 + rightX * 0.035,
        rSh.y - dropY,
        rSh.z + fwdZ * 0.025 + rightZ * 0.035
      );
      const rPole = new THREE.Vector3(-fwdX * 0.92 + rightX * 0.18, -0.18, -fwdZ * 0.92 + rightZ * 0.18);
      this.solveArmIK(entry, 'L', lWristTarget, lPole, 'grip', 0, null, 0, { x: cX, y: cY, z: cZ, blend: 1 });
      this.solveArmIK(entry, 'R', rRelax, rPole, 'neutral', 0.90);
    } else if (cheering && entry.cheerKind === 'big') {
      // 坐著熱烈鼓掌歡呼（進好球／清台／絕殺！）
      const clapWave = Math.abs(Math.sin(now * 0.017 + entry.slotIndex));
      const sep = 0.025 + clapWave * 0.15;
      const mx = (lSh.x + rSh.x) * 0.5 + fwdX * 0.30;
      const mz = (lSh.z + rSh.z) * 0.5 + fwdZ * 0.30;
      const my = (lSh.y + rSh.y) * 0.5 - (seated ? 0.02 : -0.16) + clapWave * 0.04;
      this.solveArmIK(entry, 'L', new THREE.Vector3(mx - rightX * sep, my, mz - rightZ * sep), new THREE.Vector3(-rightX * 0.9, -0.45, -rightZ * 0.9), 'neutral', 0.35);
      this.solveArmIK(entry, 'R', new THREE.Vector3(mx + rightX * sep, my, mz + rightZ * sep), new THREE.Vector3(rightX * 0.9, -0.45, rightZ * 0.9), 'neutral', -0.35);
    } else if (cheering && entry.cheerKind === 'light') {
      // 坐姿胸前優雅紳士鼓掌！
      const sep = 0.025 + Math.abs(Math.sin(now * 0.014 + entry.slotIndex)) * 0.12;
      const mx = (lSh.x + rSh.x) * 0.5 + fwdX * 0.31;
      const mz = (lSh.z + rSh.z) * 0.5 + fwdZ * 0.31;
      const my = (lSh.y + rSh.y) * 0.5 - 0.16;
      this.solveArmIK(entry, 'L', new THREE.Vector3(mx - rightX * sep, my, mz - rightZ * sep), new THREE.Vector3(-rightX * 0.85, -0.65, -rightZ * 0.85), 'neutral', 0.35);
      this.solveArmIK(entry, 'R', new THREE.Vector3(mx + rightX * sep, my, mz + rightZ * sep), new THREE.Vector3(rightX * 0.85, -0.65, rightZ * 0.85), 'neutral', -0.35);
    } else if (seated) {
      const lPole = new THREE.Vector3(-fwdX * 0.55 - rightX * 0.82, -0.55, -fwdZ * 0.55 - rightZ * 0.82);
      const rPole = new THREE.Vector3(-fwdX * 0.55 + rightX * 0.82, -0.55, -fwdZ * 0.55 + rightZ * 0.82);

      if (showVipCigar) {
        // 🚬 Marcus VIP 雅座抽雪茄演出：左手輕鬆放扶手、右手夾熟成古巴雪茄定時舉至唇邊吞雲吐霧！
        const lHand = new THREE.Vector3(
          entry.currentX + fwdX * 0.28 - rightX * 0.27,
          0.65,
          entry.currentZ + fwdZ * 0.28 - rightZ * 0.27
        );
        const headP = new THREE.Vector3();
        b.Head?.getWorldPosition(headP);
        const casualR = new THREE.Vector3(
          entry.currentX + fwdX * 0.34 + rightX * 0.22,
          0.74,
          entry.currentZ + fwdZ * 0.34 + rightZ * 0.22
        );
        const mouthR = new THREE.Vector3()
          .copy(headP)
          .addScaledVector(fwdAxis, 0.16)
          .addScaledVector(rightAxis, 0.05)
          .addScaledVector(upAxis, -0.055);
        const rHand = new THREE.Vector3().lerpVectors(casualR, mouthR, vipPuffLevel);
        if (entry.cigarEmberMat) entry.cigarEmberMat.emissiveIntensity = 1.5 + vipPuffLevel * 2.5;

        const mX = new THREE.Vector3().addScaledVector(upAxis, 0.70).addScaledVector(rightAxis, -0.54).addScaledVector(fwdAxis, 0.30).normalize();
        const mYRaw = new THREE.Vector3().addScaledVector(fwdAxis, -0.84).addScaledVector(rightAxis, -0.42).addScaledVector(upAxis, -0.26).normalize();
        const cX = new THREE.Vector3().addScaledVector(fwdAxis, 0.72).addScaledVector(upAxis, 0.45).addScaledVector(rightAxis, 0.26).normalize();
        const cYRaw = new THREE.Vector3().addScaledVector(upAxis, 0.42).addScaledVector(rightAxis, -0.68).addScaledVector(fwdAxis, -0.42).normalize();
        const sX = new THREE.Vector3().lerpVectors(cX, mX, vipPuffLevel).normalize();
        const sYRaw = new THREE.Vector3().lerpVectors(cYRaw, mYRaw, vipPuffLevel).normalize();
        const sZ = new THREE.Vector3().crossVectors(sX, sYRaw).normalize();
        const sY = new THREE.Vector3().crossVectors(sZ, sX).normalize();

        this.solveArmIK(entry, 'L', lHand, lPole, 'neutral', -0.45);
        this.solveArmIK(entry, 'R', rHand, rPole, 'smoke_hold', 0, null, 0, { x: sX, y: sY, z: sZ, blend: 1 });

        if (ctx?.spawnSmoke) {
          entry.vipSmokeEmitCooldown = Math.max(0, (entry.vipSmokeEmitCooldown || 0) - dt);
          if (vipExhale && entry.vipSmokeEmitCooldown <= 0) {
            entry.vipSmokeEmitCooldown = 0.11;
            const mW = new THREE.Vector3().copy(headP).addScaledVector(fwdAxis, 0.12).addScaledVector(upAxis, -0.03);
            ctx.spawnSmoke(mW, new THREE.Vector3(fwdX * 0.48 + (Math.random() - 0.5) * 0.2, 0.78, fwdZ * 0.48 + (Math.random() - 0.5) * 0.2).normalize(), {
              speed: 0.28, scale: 0.072, maxScale: 0.52, life: 2.9, opacity: 0.42, color: '#dde6f2'
            });
          } else if (entry.cigarEmberTip && entry.vipSmokeEmitCooldown <= 0) {
            entry.vipSmokeEmitCooldown = 0.36;
            const tW = new THREE.Vector3();
            entry.cigarEmberTip.getWorldPosition(tW);
            ctx.spawnSmoke(tW, new THREE.Vector3(0, 1, 0), {
              speed: 0.14, scale: 0.032, maxScale: 0.28, life: 2.1, opacity: 0.26, color: '#d8e2ef'
            });
          }
        }
      } else {
        // 優雅自然坐姿：依個人氣質微調手部位置（Olivia 雙手交疊膝前、紳士自然靠扶手輕鬆觀戰！）
        const lHand = new THREE.Vector3(
          entry.currentX + fwdX * (entry.isFemale ? 0.34 : 0.30) - rightX * (entry.isFemale ? 0.12 : 0.24),
          entry.isFemale ? 0.58 : 0.64,
          entry.currentZ + fwdZ * (entry.isFemale ? 0.34 : 0.30) - rightZ * (entry.isFemale ? 0.12 : 0.24)
        );
        const rHand = new THREE.Vector3(
          entry.currentX + fwdX * (entry.isFemale ? 0.36 : 0.33) + rightX * (entry.isFemale ? 0.14 : 0.22),
          entry.isFemale ? 0.59 : 0.63,
          entry.currentZ + fwdZ * (entry.isFemale ? 0.36 : 0.33) + rightZ * (entry.isFemale ? 0.14 : 0.22)
        );
        this.solveArmIK(entry, 'L', lHand, lPole, 'neutral', -0.45);
        this.solveArmIK(entry, 'R', rHand, rPole, 'neutral', 0.45);
      }
    } else {
      const dropY = entry.isFemale ? 0.48 : 0.52;
      const lHand = new THREE.Vector3(lSh.x + fwdX * 0.045 - rightX * 0.045, lSh.y - dropY, lSh.z + fwdZ * 0.045 - rightZ * 0.045);
      const rHand = new THREE.Vector3(rSh.x + fwdX * 0.045 + rightX * 0.045, rSh.y - dropY, rSh.z + fwdZ * 0.045 + rightZ * 0.045);
      this.solveArmIK(entry, 'L', lHand, new THREE.Vector3(-fwdX * 0.85 - rightX * 0.25, -0.15, -fwdZ * 0.85 - rightZ * 0.25), 'neutral', -0.90);
      this.solveArmIK(entry, 'R', rHand, new THREE.Vector3(-fwdX * 0.85 + rightX * 0.25, -0.15, -fwdZ * 0.85 + rightZ * 0.25), 'neutral', 0.90);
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
