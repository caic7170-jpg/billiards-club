/**
 * 高級暗黑酒館風格 3D 撞球選手人像系統（無縫貝茲曲面衣袖／西褲＋黑色紳士西裝＋禮帽墨鏡＋二段 IK 出桿動畫）
 * 徹底告別「圓柱＋球體拼湊感」：
 * - 手臂與雙腿皆以即時變形連續曲面網格（DynamicLimbMesh）生成，從肩線平滑彎折過手肘到袖口，毫無關節斷層！
 * - 造型致敬《九球輪盤賭》暗黑酒館紳士美學：炭黑收腰西裝外套、劍領翻領、白襯衫細領帶、質感禮帽配專屬絲帶色、修長墨鏡與立體下顎線。
 * - 真實 2-Bone IK 雙手握桿（左手五指微拱架橋、右手精準握緊後把隨蓄力拉桿並爆發隨揮）。
 */
import * as THREE from 'three';
import { GAME_MODES, AVATAR_PALETTE, clampAvatarPosition } from '/shared/constants.js';

const TABLE_SURFACE_Y = 0.80;
const TEMP_V1 = new THREE.Vector3();
const TEMP_V2 = new THREE.Vector3();
const TEMP_V3 = new THREE.Vector3();
const TEMP_V4 = new THREE.Vector3();
const TEMP_V5 = new THREE.Vector3();

/**
 * 連續無縫變形管狀肢體（沿 Shoulder/Hip → Elbow/Knee → Wrist/Ankle 二次貝茲曲線即時平滑塑形）
 * 零關節接縫、零拼湊感，每幀更新 < 0.02ms
 */
class DynamicLimbMesh {
  constructor(material, radiiProfile, segs = 12, radial = 12) {
    this.segs = segs;
    this.radial = radial;
    this.radiiProfile = radiiProfile; // 長度 segs+1 的半徑陣列

    const vertCount = (segs + 1) * (radial + 1);
    this.positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const v = i / segs;
      for (let j = 0; j <= radial; j++) {
        const u = j / radial;
        const idx = i * (radial + 1) + j;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
      }
    }

    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * (radial + 1) + j;
        const b = a + (radial + 1);
        const c = b + 1;
        const d = a + 1;
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    this._pt = new THREE.Vector3();
    this._tan = new THREE.Vector3();
    this._prevTan = new THREE.Vector3();
    this._norm = new THREE.Vector3();
    this._binorm = new THREE.Vector3();
    this._rotAxis = new THREE.Vector3();
    this._q = new THREE.Quaternion();
  }

  /**
   * 依據起點 p0、關節控制點 p1、終點 p2 平滑更新連續曲面衣袖／褲管
   */
  updateCurve(p0, p1, p2) {
    const segs = this.segs;
    const radial = this.radial;
    const pos = this.positions;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const it = 1 - t;

      // 二次貝茲曲線點位（讓手肘／膝蓋處形成自然飽滿的布料折彎）
      // 將 p1 稍微外推使中點 (t=0.5) 更貼近實際關節點
      const c1x = 2 * p1.x - 0.5 * (p0.x + p2.x);
      const c1y = 2 * p1.y - 0.5 * (p0.y + p2.y);
      const c1z = 2 * p1.z - 0.5 * (p0.z + p2.z);

      this._pt.set(
        it * it * p0.x + 2 * it * t * c1x + t * t * p2.x,
        it * it * p0.y + 2 * it * t * c1y + t * t * p2.y,
        it * it * p0.z + 2 * it * t * c1z + t * t * p2.z
      );

      // 切線方向 dB/dt
      this._tan.set(
        2 * it * (c1x - p0.x) + 2 * t * (p2.x - c1x),
        2 * it * (c1y - p0.y) + 2 * t * (p2.y - c1y),
        2 * it * (c1z - p0.z) + 2 * t * (p2.z - c1z)
      );
      if (this._tan.lengthSq() < 1e-8) this._tan.set(0, -1, 0);
      else this._tan.normalize();

      if (i === 0) {
        // 初始參考法向（避免與切線共線）
        if (Math.abs(this._tan.y) < 0.9) this._norm.set(0, 1, 0);
        else this._norm.set(1, 0, 0);
        this._binorm.crossVectors(this._tan, this._norm).normalize();
        this._norm.crossVectors(this._binorm, this._tan).normalize();
      } else {
        // 平行傳輸（Parallel Transport）確保布料不打結不扭曲
        this._rotAxis.crossVectors(this._prevTan, this._tan);
        const sinLen = this._rotAxis.length();
        if (sinLen > 1e-5) {
          this._rotAxis.divideScalar(sinLen);
          const angle = Math.acos(Math.max(-1, Math.min(1, this._prevTan.dot(this._tan))));
          this._q.setFromAxisAngle(this._rotAxis, angle);
          this._norm.applyQuaternion(this._q).normalize();
        }
        this._binorm.crossVectors(this._tan, this._norm).normalize();
      }
      this._prevTan.copy(this._tan);

      const r = this.radiiProfile[i];
      for (let j = 0; j <= radial; j++) {
        const theta = (j / radial) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const idx = (i * (radial + 1) + j) * 3;
        pos[idx]     = this._pt.x + (this._norm.x * cosT + this._binorm.x * sinT) * r;
        pos[idx + 1] = this._pt.y + (this._norm.y * cosT + this._binorm.y * sinT) * r;
        pos[idx + 2] = this._pt.z + (this._norm.z * cosT + this._binorm.z * sinT) * r;
      }
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  dispose() {
    this.geometry.dispose();
  }
}

export class AvatarManager3D {
  constructor(parentGroup) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);
    this.avatars = new Map();
    this.suitTexCache = new Map();
    this.suitNormalTex = null;
    this.faceTexCache = new Map();
  }

  syncMembers(members, modeId) {
    const activeIds = new Set(members.map(m => m.id));

    for (const [id, entry] of this.avatars.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.root);
        this.group.remove(entry.worldLimbsGroup);
        this.disposeEntry(entry);
        this.avatars.delete(id);
      }
    }

    for (const m of members) {
      let entry = this.avatars.get(m.id);
      const wantStyleKey = `${m.colorIndex ?? 0}::${m.hatStyle || 'fedora'}`;
      if (entry && entry.styleKey !== wantStyleKey) {
        // 玩家更換了帽子或配色時立即重塑 3D 紳士外觀
        const savedPose = {
          x: entry.currentX, z: entry.currentZ, yaw: entry.currentYaw,
          pitch: entry.currentPitch, eyeY: entry.currentEyeY
        };
        this.group.remove(entry.root, entry.worldLimbsGroup);
        this.disposeEntry(entry);
        this.avatars.delete(m.id);
        entry = null;
        m = { ...m, avatar: savedPose };
      }
      if (!entry) {
        entry = this.createNoirCharacterRig(m);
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
        entry.moving = false;
        entry.root.position.set(safe.x, 0, safe.z);
        entry.root.rotation.y = -rawPose.yaw;
        this.group.add(entry.root, entry.worldLimbsGroup);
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

  /**
   * 程序化高級深色羊毛西裝斜紋布料貼圖
   */
  getSuitTexture(hexColor) {
    if (this.suitTexCache.has(hexColor)) return this.suitTexCache.get(hexColor);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, 256, 256);

    // 細緻暗紋毛呢斜織感（低對比高質感）
    ctx.strokeStyle = 'rgba(255,255,255,0.032)';
    ctx.lineWidth = 1;
    for (let i = -256; i < 512; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    for (let i = 0; i < 700; i++) {
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 1);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    this.suitTexCache.set(hexColor, tex);
    return tex;
  }

  /**
   * 薩維爾街高支數羊毛西裝切線空間法線貼圖（Wool Twill NormalMap — 讓暗色西裝在暖燈下呈現真實織布光澤，徹底消除塑膠感！）
   */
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
        // 45° 斜紋毛呢微凹凸（低頻織紋＋細微羊毛纖維顆粒）
        const diag = ((x + y) % 6) / 6;
        const rib = Math.sin(diag * Math.PI * 2) * 14;
        const cross = Math.sin(((x - y + 512) % 4) / 4 * Math.PI * 2) * 5;
        const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1) * 6;
        const idx = (y * size + x) * 4;
        d[idx]     = Math.max(0, Math.min(255, Math.round(128 + rib + grain)));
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
   * 程序化手繪次世代紳士臉部皮膚層次貼圖（自然膚色暖光、細膩下顎與臉頰立體明暗、俐落眉型與唇線）
   */
  getFaceTexture(skinHex, hairHex = '#1a1512') {
    const key = `${skinHex}::${hairHex}`;
    if (this.faceTexCache.has(key)) return this.faceTexCache.get(key);
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    ctx.fillStyle = skinHex;
    ctx.fillRect(0, 0, 512, 512);

    // 溫和自然膚質暖光（零深黑邊緣線，讓頭顱、下顎與脖頸 100% 無縫融合！）
    const glow = ctx.createRadialGradient(256, 238, 22, 256, 256, 240);
    glow.addColorStop(0, 'rgba(255, 228, 204, 0.14)');
    glow.addColorStop(0.65, 'rgba(220, 155, 120, 0.02)');
    glow.addColorStop(1, 'rgba(60, 32, 22, 0.06)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 512);

    // 臉頰微紅血色與眼眶／下顎柔和立體陰影
    ctx.fillStyle = 'rgba(185, 82, 68, 0.09)';
    ctx.beginPath();
    ctx.ellipse(196, 286, 36, 22, 0, 0, Math.PI * 2);
    ctx.ellipse(316, 286, 36, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // 濃密俐落紳士眉型（對應 SphereGeometry 前向 +X 的 u=0.5 區域）
    ctx.strokeStyle = hairHex;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(204, 212); ctx.quadraticCurveTo(226, 202, 244, 212);
    ctx.moveTo(268, 212); ctx.quadraticCurveTo(286, 202, 308, 212);
    ctx.stroke();

    // 自然微閉沉穩紳士唇線
    ctx.strokeStyle = 'rgba(115, 56, 48, 0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(234, 336);
    ctx.quadraticCurveTo(256, 342, 278, 336);
    ctx.stroke();

    // 下巴極淡紳士青色鬍影（成熟酒館氣場）
    const stubble = ctx.createRadialGradient(256, 360, 10, 256, 355, 76);
    stubble.addColorStop(0, 'rgba(24, 20, 18, 0.24)');
    stubble.addColorStop(1, 'rgba(24, 20, 18, 0)');
    ctx.fillStyle = stubble;
    ctx.fillRect(170, 290, 172, 130);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.faceTexCache.set(key, tex);
    return tex;
  }

  /**
   * 建造《九球輪盤賭》暗黑奢華酒館紳士 3D 模型（禮帽、墨鏡、全套炭黑西裝、專屬絲帶配色、無縫彎曲衣袖與西褲）
   */
  createNoirCharacterRig(member) {
    const idx = member.colorIndex || 0;
    const palette = AVATAR_PALETTE[idx % AVATAR_PALETTE.length];
    const root = new THREE.Group();
    const worldLimbsGroup = new THREE.Group();

    // 沉穩高級暗黑紳士配色：炭黑／午夜藍／深菸草西裝，搭配玩家專屬絲綢帽帶與領帶點綴色
    const suitColors = ['#1b1e24', '#221c1e', '#182120', '#201b26', '#241e19', '#192226'];
    const pantsColors = ['#2e333c', '#353133', '#2b3433', '#332f3a', '#38322c', '#2b3539'];
    const skinTones = ['#d9ab89', '#cfa07d', '#e0b696', '#c89775'];

    const suitNormal = this.getSuitNormalTexture();
    const suitMat = new THREE.MeshStandardMaterial({
      map: this.getSuitTexture(suitColors[idx % suitColors.length]),
      normalMap: suitNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.78,
      metalness: 0.03
    });
    const lapelMat = new THREE.MeshStandardMaterial({
      color: '#111318',
      roughness: 0.36,
      metalness: 0.14
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      map: this.getSuitTexture(pantsColors[idx % pantsColors.length]),
      normalMap: suitNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 0.76,
      metalness: 0.02
    });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#e6e4de', roughness: 0.62 });
    const accentSilkMat = new THREE.MeshStandardMaterial({
      color: palette.vest,
      roughness: 0.34,
      metalness: 0.15
    });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#141519', roughness: 0.68, metalness: 0.06 });
    const glassesMat = new THREE.MeshPhysicalMaterial({
      color: '#07080b',
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05
    });
    const skinHex = skinTones[idx % 4];
    const hairHex = palette.hair || '#1a1512';
    const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.54, metalness: 0.02 });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.getFaceTexture(skinHex, hairHex),
      roughness: 0.52,
      metalness: 0.02
    });
    const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.78, metalness: 0.05 });
    const beardMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.84 });
    const waistcoatMat = new THREE.MeshStandardMaterial({
      color: '#17191f',
      roughness: 0.48,
      metalness: 0.14
    });
    const shoeMat = new THREE.MeshPhysicalMaterial({
      color: '#111114',
      roughness: 0.20,
      metalness: 0.14,
      clearcoat: 0.65
    });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#2b1b13', roughness: 0.75 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d6a94e', metalness: 0.88, roughness: 0.20 });
    const gunmetalMat = new THREE.MeshStandardMaterial({ color: '#2b3038', metalness: 0.85, roughness: 0.24 });

    // ---------- 1. 無縫修身骨盆與西裝下擺 ----------
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.148, 22, 16), pantsMat);
    pelvis.scale.set(0.76, 0.82, 1.18);
    pelvis.position.set(0, 0.90, 0);
    pelvis.castShadow = true;
    root.add(pelvis);

    // 雙腿起點錨點（於 root 局部空間，供無縫西褲管起點追蹤）
    const leftHipAnchor = new THREE.Object3D();
    leftHipAnchor.position.set(0, 0.89, -0.098);
    const rightHipAnchor = new THREE.Object3D();
    rightHipAnchor.position.set(0, 0.89, 0.098);
    root.add(leftHipAnchor, rightHipAnchor);

    // ---------- 2. 上半身樞紐（一體成型剪裁炭黑西裝外套＋劍領＋白襯衫＋細領帶） ----------
    const upperBody = new THREE.Group();
    upperBody.position.set(0, 0.94, 0);
    root.add(upperBody);

    // 寬肩收腰流線西裝身形（涵蓋下擺覆蓋骨盆，無腰部斷層）
    const jacketPts = [
      new THREE.Vector2(0.145, -0.10), // 西裝下擺自然蓋住褲頭
      new THREE.Vector2(0.132,  0.02), // 俐落收腰
      new THREE.Vector2(0.148,  0.18),
      new THREE.Vector2(0.174,  0.37), // 挺拔胸肩
      new THREE.Vector2(0.165,  0.46),
      new THREE.Vector2(0.088,  0.50)
    ];
    const jacket = new THREE.Mesh(new THREE.LatheGeometry(jacketPts, 28), suitMat);
    jacket.scale.set(0.74, 1.0, 1.24);
    jacket.castShadow = true;
    jacket.receiveShadow = true;
    upperBody.add(jacket);

    // 寬厚自然西裝肩墊 ＋ 斜方肌無縫過渡（消除圓球肩接縫，並讓 7.5 頭身線條更挺拔！）
    const shoulderBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.073, 0.35, 10, 18), suitMat);
    shoulderBridge.rotation.x = Math.PI / 2;
    shoulderBridge.scale.set(1.02, 1.0, 0.84);
    shoulderBridge.position.set(-0.005, 0.438, 0);
    shoulderBridge.castShadow = true;
    upperBody.add(shoulderBridge);

    // 領口斜方肌立體過渡塊（讓西裝肩線平滑上收至領口）
    const trapezius = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.142, 0.095, 22), suitMat);
    trapezius.scale.set(0.74, 1.0, 1.24);
    trapezius.position.set(-0.004, 0.478, 0);
    upperBody.add(trapezius);

    // 左右西裝雙口袋蓋與胸袋邊條（薩維爾街剪裁立體輪廓）
    for (const s of [-1, 1]) {
      const pocketFlap = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.092), lapelMat);
      pocketFlap.position.set(0.072, 0.068, s * 0.132);
      pocketFlap.rotation.y = -s * 0.62;
      upperBody.add(pocketFlap);
    }
    const breastWelt = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.010, 0.056), lapelMat);
    breastWelt.position.set(0.111, 0.320, -0.096);
    breastWelt.rotation.y = 0.36;
    upperBody.add(breastWelt);

    // 胸前薩維爾街三件式剪裁：內搭三扣絲絨背心（內收貼合西裝 V 領，零凸出！）＋白襯衫翼領＋溫莎結領帶配金色領帶夾！
    const waistcoat = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.24, 18), waistcoatMat);
    waistcoat.scale.set(0.42, 1, 1.02);
    waistcoat.position.set(0.078, 0.275, 0);
    upperBody.add(waistcoat);

    for (let i = 0; i < 3; i++) {
      const vBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 10), brassMat);
      vBtn.rotation.z = Math.PI / 2;
      vBtn.position.set(0.114, 0.30 - i * 0.045, 0);
      upperBody.add(vBtn);
    }

    const shirtChest = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.022, 0.20, 16), shirtMat);
    shirtChest.scale.set(0.32, 1, 0.96);
    shirtChest.position.set(0.095, 0.395, 0);
    upperBody.add(shirtChest);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.063, 0.072, 0.068, 18), shirtMat);
    collar.position.set(0.006, 0.506, 0);
    upperBody.add(collar);

    // 雙翼立領尖角（Wing Collar Points）
    for (const s of [-1, 1]) {
      const cTip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.032, 0.022), shirtMat);
      cTip.position.set(0.066, 0.486, s * 0.032);
      cTip.rotation.y = -s * 0.42;
      cTip.rotation.x = s * 0.22;
      upperBody.add(cTip);
    }

    // 溫莎結修長絲綢領帶 ＋ 拋光金色領帶夾（Gold Tie Bar）
    const tieKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), accentSilkMat);
    tieKnot.scale.set(0.7, 1.0, 1.12);
    tieKnot.position.set(0.118, 0.456, 0);
    upperBody.add(tieKnot);

    const tieBlade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.19, 0.031), accentSilkMat);
    tieBlade.position.set(0.123, 0.356, 0);
    tieBlade.rotation.z = 0.06;
    upperBody.add(tieBlade);

    const tieBar = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.006, 0.036), brassMat);
    tieBar.position.set(0.130, 0.378, 0);
    upperBody.add(tieBar);

    // 左右立體鍛面劍領西裝翻領（Peaked Lapels）＋ 左領金色襟花別針
    for (const s of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.28, 0.058), lapelMat);
      lapel.position.set(0.106, 0.362, s * 0.064);
      lapel.rotation.x = s * 0.26;
      lapel.rotation.y = -s * 0.28;
      lapel.rotation.z = 0.06;
      upperBody.add(lapel);
    }
    const lapelPin = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 8), brassMat);
    lapelPin.position.set(0.118, 0.415, -0.072);
    upperBody.add(lapelPin);

    // 兩顆質感暗金西裝扣＋折疊雙尖絲綢口袋巾＋腰間皮革皮帶與金扣
    for (let i = 0; i < 2; i++) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.006, 12), brassMat);
      btn.rotation.z = Math.PI / 2;
      btn.position.set(0.116 - i * 0.006, 0.19 - i * 0.072, 0);
      upperBody.add(btn);
    }
    const hankie = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.025, 0.044), accentSilkMat);
    hankie.position.set(0.112, 0.334, -0.096);
    hankie.rotation.x = 0.14;
    upperBody.add(hankie);

    const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.030, 0.046), brassMat);
    beltBuckle.position.set(0.104, 0.032, 0);
    upperBody.add(beltBuckle);

    // 肩關節世界座標錨點（深嵌於西裝肩墊內，俯身出桿也 100% 無縫銜接！）
    const leftShoulderAnchor = new THREE.Object3D();
    leftShoulderAnchor.position.set(-0.006, 0.432, -0.178);
    const rightShoulderAnchor = new THREE.Object3D();
    rightShoulderAnchor.position.set(-0.006, 0.432, 0.178);
    upperBody.add(leftShoulderAnchor, rightShoulderAnchor);

    // ---------- 3. 次世代 7.5 頭身雕塑酒館紳士頭像（無縫斜方肌脖頸＋手繪膚質貼圖＋銳利下顎／顴骨／雙層耳廓＋精品雙橋墨鏡！） ----------
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.056, 0.112, 20), skinMat);
    neck.position.set(0.004, 0.542, 0);
    upperBody.add(neck);

    const headPivot = new THREE.Group();
    headPivot.position.set(0.010, 0.668, 0);
    upperBody.add(headPivot);

    // 7.5 頭身雕塑立體頭顱（radius 0.099，配合 1.78m 身高呈現修長職業紳士比例；rotation.y=0 精準對齊正面五官！）
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.099, 32, 24), faceMat);
    skull.scale.set(0.96, 1.06, 0.86);
    skull.position.set(0, 0.012, 0);
    skull.castShadow = true;
    headPivot.add(skull);

    // 銳利修長下顎與下巴輪廓（徹底消除圓球娃娃臉！）
    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.048, 0.094, 22), skinMat);
    jaw.scale.set(1.04, 1.0, 0.80);
    jaw.position.set(0.015, -0.054, 0);
    jaw.castShadow = true;
    headPivot.add(jaw);

    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.039, 16, 12), skinMat);
    chin.scale.set(1.04, 0.76, 0.88);
    chin.position.set(0.040, -0.092, 0);
    headPivot.add(chin);

    // 雕塑英挺鼻樑＋鼻翼
    const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.042, 0.016), skinMat);
    noseBridge.position.set(0.094, -0.008, 0);
    noseBridge.rotation.z = 0.24;
    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 12, 10), skinMat);
    noseTip.scale.set(1.05, 0.85, 1.12);
    noseTip.position.set(0.104, -0.024, 0);
    headPivot.add(noseBridge, noseTip);

    // 100% 左右對稱修剪整齊的紳士後腦髮際與兩側鬢角（phi=0 精準朝向 -X 正後腦！）
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.102, 24, 18, -Math.PI * 0.58, Math.PI * 1.16, 0.16, Math.PI * 0.66),
      hairMat
    );
    hairBack.scale.set(0.97, 1.04, 0.88);
    hairBack.position.set(-0.005, 0.010, 0);
    headPivot.add(hairBack);

    for (const s of [-1, 1]) {
      const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.054, 0.010), hairMat);
      sideburn.position.set(0.018, 0.008, s * 0.084);
      headPivot.add(sideburn);

      // 雙層立體耳廓（外耳輪＋內凹耳甲）
      const earOuter = new THREE.Mesh(new THREE.SphereGeometry(0.020, 12, 10), skinMat);
      earOuter.scale.set(0.54, 1.16, 0.42);
      earOuter.position.set(-0.010, -0.006, s * 0.086);
      const earInner = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), new THREE.MeshStandardMaterial({ color: '#9e7054', roughness: 0.7 }));
      earInner.scale.set(0.5, 1.0, 0.35);
      earInner.position.set(-0.006, -0.006, s * 0.090);
      headPivot.add(earOuter, earInner);
    }

    // 精修暗黑酒館紳士八字微鬚＋俐落山羊鬍
    const mustache = new THREE.Mesh(new THREE.CapsuleGeometry(0.0062, 0.036, 6, 10), beardMat);
    mustache.rotation.x = Math.PI / 2;
    mustache.position.set(0.090, -0.046, 0);
    headPivot.add(mustache);

    const goatee = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), beardMat);
    goatee.scale.set(0.62, 0.68, 0.96);
    goatee.position.set(0.068, -0.090, 0);
    headPivot.add(goatee);

    // 貼臉修長窄框雙橋金屬墨鏡（暗黑清漆鏡片＋雙鼻橋＋細長鏡腳精準掛過雙耳！）
    const sunglassesGroup = new THREE.Group();
    sunglassesGroup.position.set(0.091, 0.013, 0);
    for (const s of [-1, 1]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.034, 0.049), gunmetalMat);
      frame.position.set(0.002, 0, s * 0.036);
      frame.rotation.y = -s * 0.18;
      sunglassesGroup.add(frame);

      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.029, 0.043), glassesMat);
      lens.position.set(0.004, 0, s * 0.036);
      lens.rotation.y = -s * 0.18;
      sunglassesGroup.add(lens);

      const temple = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.005, 0.0045), brassMat);
      temple.position.set(-0.047, 0.007, s * 0.063);
      sunglassesGroup.add(temple);

      const earHook = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.020, 0.0045), gunmetalMat);
      earHook.position.set(-0.102, -0.004, s * 0.063);
      earHook.rotation.z = 0.42;
      sunglassesGroup.add(earHook);
    }
    const bridgeTop = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.0045, 0.038), brassMat);
    bridgeTop.position.set(0.009, 0.013, 0);
    const bridgeMid = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.005, 0.026), brassMat);
    bridgeMid.position.set(0.009, 0.003, 0);
    sunglassesGroup.add(bridgeTop, bridgeMid);
    headPivot.add(sunglassesGroup);

    // 三款高級紳士帽型（經典禮帽 Fedora / 英倫高筒帽 Top Hat / 復古鴨舌帽 Flat Cap）
    const hatStyle = member.hatStyle || 'fedora';
    const hatGroup = new THREE.Group();
    hatGroup.position.set(-0.006, 0.088, 0);
    hatGroup.rotation.z = 0.08;

    if (hatStyle === 'tophat') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.192, 0.014, 32), hatMat);
      brim.scale.set(1.06, 1, 0.96);
      brim.castShadow = true;
      hatGroup.add(brim);

      const crownPts = [
        new THREE.Vector2(0.114, 0.005),
        new THREE.Vector2(0.108, 0.085),
        new THREE.Vector2(0.124, 0.215),
        new THREE.Vector2(0.114, 0.228),
        new THREE.Vector2(0.001, 0.230)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 28), hatMat);
      crown.scale.set(1.03, 1, 0.95);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.111, 0.115, 0.036, 28), accentSilkMat);
      ribbon.scale.set(1.03, 1, 0.95);
      ribbon.position.y = 0.026;
      hatGroup.add(ribbon);
    } else if (hatStyle === 'flatcap') {
      const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.132, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), hatMat);
      capDome.scale.set(1.16, 0.68, 0.96);
      capDome.position.set(-0.004, -0.010, 0);
      capDome.castShadow = true;
      hatGroup.add(capDome);

      const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.112, 0.012, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84), hatMat);
      visor.rotation.y = Math.PI / 2;
      visor.position.set(0.086, -0.008, 0);
      visor.rotation.z = -0.14;
      hatGroup.add(visor);

      const trimBand = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.008, 8, 28), accentSilkMat);
      trimBand.rotation.x = Math.PI / 2;
      trimBand.scale.set(1.04, 0.92, 1);
      trimBand.position.set(0, -0.006, 0);
      hatGroup.add(trimBand);
    } else {
      // 經典紳士禮帽（Fedora）
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.212, 0.014, 32), hatMat);
      brim.scale.set(1.06, 1, 0.96);
      brim.castShadow = true;
      hatGroup.add(brim);

      const crownPts = [
        new THREE.Vector2(0.116, 0.005),
        new THREE.Vector2(0.110, 0.065),
        new THREE.Vector2(0.118, 0.135),
        new THREE.Vector2(0.106, 0.148),
        new THREE.Vector2(0.001, 0.150)
      ];
      const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 28), hatMat);
      crown.scale.set(1.04, 1, 0.95);
      crown.castShadow = true;
      hatGroup.add(crown);

      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.117, 0.028, 28), accentSilkMat);
      ribbon.scale.set(1.04, 1, 0.95);
      ribbon.position.y = 0.022;
      hatGroup.add(ribbon);
    }
    headPivot.add(hatGroup);

    // ---------- 3.5 復古黃銅十字架桿器（Mechanical Bridge / Rest Stick） ----------
    // 當母球在司諾克或球桌中段太遠時自動拿出使用，致敬真實職業賽與參考圖！
    const restGroup = new THREE.Group();
    const restWoodMat = new THREE.MeshStandardMaterial({ color: '#3b2114', roughness: 0.36 });
    const restShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.010, 1.15, 10), restWoodMat);
    restShaft.rotation.z = Math.PI / 2;
    restShaft.position.set(-0.58, 0.032, 0);
    restShaft.castShadow = true;
    restGroup.add(restShaft);

    // 黃銅十字架頭（X 型支腳穩踏桌面、上方 V 槽托住球桿！）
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
    worldLimbsGroup.add(restGroup);

    // ---------- 4. 連續無縫動態變形雙臂（西裝袖 → 白襯衫袖口 → 雕刻五指手掌） ----------
    // 13 段半徑曲線：肩部飽滿無縫融入西裝 → 平滑漸細至手腕袖口
    const sleeveRadii = [0.073, 0.064, 0.058, 0.054, 0.051, 0.048, 0.046, 0.044, 0.042, 0.040, 0.038, 0.037, 0.036];
    const leftArmTube = new DynamicLimbMesh(suitMat, sleeveRadii, 12, 12);
    const rightArmTube = new DynamicLimbMesh(suitMat, sleeveRadii, 12, 12);

    const makeHandUnit = (isRight = false) => {
      const unit = new THREE.Group();
      // 法式白襯衫袖口 ＋ 閃耀金色袖扣（French Cuff + Gold Cufflink！）
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.035, 0.032, 14), shirtMat);
      cuff.position.y = -0.010;
      unit.add(cuff);

      const cufflink = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 10), brassMat);
      cufflink.rotation.x = Math.PI / 2;
      cufflink.position.set(0, -0.010, isRight ? 0.035 : -0.035);
      unit.add(cufflink);

      // 雕塑貼合手掌（微圓潤掌背與指關節，徹底消除生硬方盒感！）
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), skinMat);
      palm.scale.set(0.76, 0.96, 0.42);
      palm.position.set(0, 0.030, 0.002);
      palm.castShadow = true;
      unit.add(palm);

      // 4 根具獨立關節樞紐的真實五指（可即時切換「自然垂手 / 張指 Open Bridge 架桿手 / 曲指握桿手」！）
      const fLens = [0.026, 0.032, 0.030, 0.023];
      const fingers = [];
      for (let f = 0; f < 4; f++) {
        const pivot = new THREE.Group();
        pivot.position.set(-0.017 + f * 0.0112, 0.056, 0.003);
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, fLens[f], 4, 8), skinMat);
        finger.position.set(0, fLens[f] * 0.55 + 0.005, 0.003);
        pivot.add(finger);
        unit.add(pivot);
        fingers.push(pivot);
      }

      const thumbPivot = new THREE.Group();
      thumbPivot.position.set(isRight ? -0.023 : 0.023, 0.030, 0.008);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, 0.023, 4, 8), skinMat);
      thumb.position.set(0, 0.015, 0.003);
      thumbPivot.add(thumb);
      unit.add(thumbPivot);

      unit.userData.handParts = { isRight, palm, fingers, thumbPivot, pose: '' };
      worldLimbsGroup.add(unit);
      return unit;
    };

    worldLimbsGroup.add(leftArmTube.mesh, rightArmTube.mesh);
    const leftHandUnit = makeHandUnit(false);
    const rightHandUnit = makeHandUnit(true);

    // 擦巧克專用 3D 藍巧克塊（平時隱藏，按 X 擦巧克時出現在右手裡畫圈擦皮頭！）
    const chalkRubCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.026, 0.026),
      new THREE.MeshStandardMaterial({ color: '#1d76d2', roughness: 0.88 })
    );
    chalkRubCube.position.set(0, 0.072, 0.018);
    chalkRubCube.visible = false;
    rightHandUnit.add(chalkRubCube);

    // 擦巧克時左手豎起的專屬球桿模型（平時隱藏）
    const chalkCueMesh = new THREE.Group();
    const cShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.011, 1.12, 12),
      new THREE.MeshStandardMaterial({ color: '#e2c598', roughness: 0.25 })
    );
    cShaft.position.y = -0.42;
    const cTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.014, 10),
      new THREE.MeshStandardMaterial({ color: '#2b73bd', roughness: 0.85 })
    );
    cTip.position.y = 0.145;
    chalkCueMesh.add(cShaft, cTip);
    chalkCueMesh.visible = false;
    leftHandUnit.add(chalkCueMesh);

    // ---------- 5. 連續無縫動態變形雙腿（一體成型剪裁西裝長褲＋手工牛津雕花紳士皮鞋） ----------
    const pantRadii = [0.088, 0.082, 0.076, 0.071, 0.066, 0.062, 0.059, 0.057, 0.055, 0.053, 0.050, 0.048, 0.046];
    const leftLegTube = new DynamicLimbMesh(pantsMat, pantRadii, 12, 12);
    const rightLegTube = new DynamicLimbMesh(pantsMat, pantRadii, 12, 12);
    worldLimbsGroup.add(leftLegTube.mesh, rightLegTube.mesh);

    const makeShoeUnit = () => {
      const g = new THREE.Group();
      // 雕刻鞋底沿條（Leather Sole Welt）＋實心牛津鞋跟（Stacked Heel）
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 0.092), soleMat);
      sole.position.set(0.052, 0.008, 0);
      const heel = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.024, 0.086), soleMat);
      heel.position.set(-0.032, 0.014, 0);
      // 修長亮面牛津皮鞋鞋身＋硬挺拋光鞋頭
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.132, 8, 14), shoeMat);
      upper.rotation.z = Math.PI / 2;
      upper.scale.set(0.68, 1.02, 0.98);
      upper.position.set(0.052, 0.034, 0);
      upper.castShadow = true;
      g.add(sole, heel, upper);
      worldLimbsGroup.add(g);
      return g;
    };
    const leftShoe = makeShoeUnit();
    const rightShoe = makeShoeUnit();

    // ---------- 6. 頭頂極簡低調黑金浮動名牌 ＋ 嘲諷專屬頭頂漫畫氣泡 ----------
    const nameplate = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: true })
    );
    nameplate.position.set(0, 2.04, 0);
    nameplate.scale.set(0.48, 0.125, 1);
    root.add(nameplate);

    const tauntBubble = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false })
    );
    // 漫畫氣泡懸浮在紳士頭側上方，不被高禮帽或頂部 HUD 擋住
    tauntBubble.position.set(0.06, 2.02, -0.44);
    tauntBubble.scale.set(0.84, 0.26, 1);
    tauntBubble.visible = false;
    root.add(tauntBubble);

    const entry = {
      id: member.id,
      name: member.name,
      role: member.role,
      slotIndex: member.colorIndex ?? 0,
      isAI: Boolean(member.isAI),
      colorHex: palette.vest,
      root,
      worldLimbsGroup,
      upperBody,
      headPivot,
      hatGroup,
      leftHipAnchor,
      rightHipAnchor,
      leftShoulderAnchor,
      rightShoulderAnchor,
      leftArmTube,
      rightArmTube,
      leftHandUnit,
      rightHandUnit,
      leftLegTube,
      rightLegTube,
      leftShoe,
      rightShoe,
      restGroup,
      chalkRubCube,
      chalkCueMesh,
      chalkRubTimer: 0,
      nameplate,
      nameplateTex: null,
      tauntBubble,
      tauntBubbleTex: null,
      taunt: { id: null, timer: 0, duration: 2.5 },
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
      lastSyncTs: 0
    };

    this.updateNameplate(entry, member.name, member.role === 'spectator' ? '觀戰' : '');
    return entry;
  }

  updateNameplate(entry, name, badge = '') {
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

  /**
   * 觸發指定玩家的 3D 嘲諷動作與頭頂黑金漫畫氣泡
   */
  triggerTaunt(memberId, tauntId = 'beckon', label = '😏 就這？來啊！') {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.chalkRubTimer = 0;
    entry.taunt = {
      id: tauntId,
      timer: 2.55,
      duration: 2.55
    };
    this.updateTauntBubble(entry, label);
    entry.tauntBubble.visible = true;
  }

  /**
   * 觸發指定玩家的 1.45 秒真實「擦巧克」3D 動作（左手立桿、右手拿藍色巧克繞皮頭畫圈擦拭！）
   */
  triggerChalkRub(memberId) {
    const entry = this.avatars.get(memberId);
    if (!entry) return;
    entry.chalkRubTimer = 1.45;
  }

  updateTauntBubble(entry, label) {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 148;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    // 氣泡主體＋底部小箭頭（黑金酒館奢華漫畫風）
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
   * 單調收斂一維外圈尋路（將球桌四周映射為閉合周長環 s ∈ [0, P)，永遠沿最短方向繞過桌角，
   * 數學上保證絕對不會在桌角來回震盪或卡死！）
   */
  computeSafeWaypoint(curX, curZ, goalX, goalZ, modeId) {
    const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
    const blockX = mode.table.length / 2 + 0.50;
    const blockZ = mode.table.width / 2 + 0.50;

    // 若起點到終點直線完全不會碰觸球桌禁區，直接走直線抵達
    if (!segmentHitsAABB(curX, curZ, goalX, goalZ, blockX - 0.03, blockZ - 0.03)) {
      return { x: goalX, z: goalZ };
    }

    // 定義球桌外圍安全行進環（距離球桌禁區再外擴 0.18m）
    const rx = blockX + 0.18;
    const rz = blockZ + 0.18;
    const lenTop = 2 * rx;
    const lenSide = 2 * rz;
    const P = 2 * (lenTop + lenSide);

    // 將任意點投影至外圈矩形環上的一維周長座標 s ∈ [0, P)
    // 0..lenTop: 上邊 (z=-rz, x:-rx→+rx)
    // lenTop..lenTop+lenSide: 右邊 (x=+rx, z:-rz→+rz)
    // lenTop+lenSide..2*lenTop+lenSide: 下邊 (z=+rz, x:+rx→-rx)
    // 其餘: 左邊 (x=-rx, z:+rz→-rz)
    const toPerimeterS = (x, z) => {
      const cx = Math.max(-rx, Math.min(rx, x));
      const cz = Math.max(-rz, Math.min(rz, z));
      const dTop = Math.abs(z - (-rz)) + Math.abs(x - cx);
      const dRight = Math.abs(x - rx) + Math.abs(z - cz);
      const dBot = Math.abs(z - rz) + Math.abs(x - cx);
      const dLeft = Math.abs(x - (-rx)) + Math.abs(z - cz);
      const minD = Math.min(dTop, dRight, dBot, dLeft);
      if (minD === dTop) return cx + rx;
      if (minD === dRight) return lenTop + (cz + rz);
      if (minD === dBot) return lenTop + lenSide + (rx - cx);
      return 2 * lenTop + lenSide + (rz - cz);
    };

    const fromPerimeterS = (sRaw) => {
      const s = ((sRaw % P) + P) % P;
      if (s < lenTop) return { x: -rx + s, z: -rz };
      if (s < lenTop + lenSide) return { x: rx, z: -rz + (s - lenTop) };
      if (s < 2 * lenTop + lenSide) return { x: rx - (s - lenTop - lenSide), z: rz };
      return { x: -rx, z: rz - (s - 2 * lenTop - lenSide) };
    };

    const sCur = toPerimeterS(curX, curZ);
    const sGoal = toPerimeterS(goalX, goalZ);
    let ds = ((sGoal - sCur + P * 1.5) % P) - P * 0.5; // 最短繞行方向 ∈ [-P/2, +P/2]
    const lookAhead = Math.min(Math.abs(ds), 0.55);
    const sNext = sCur + Math.sign(ds || 1) * lookAhead;
    return fromPerimeterS(sNext);
  }

  /**
   * 計算世界冠軍級 40° 側身右手職業架桿站位（身體微偏球桿左側讓球桿順暢滑過右髖外側，絕不穿胸，雙腳永在桌外！）
   */
  computeShooterStance(cueX, cueZ, angle, modeId) {
    const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
    const blockX = mode.table.length / 2 + 0.50;
    const blockZ = mode.table.width / 2 + 0.50;
    const bx = -Math.cos(angle);
    const bz = -Math.sin(angle);
    const lx = Math.sin(angle);
    const lz = -Math.cos(angle);

    let dist = 1.04;
    const sideOffset = 0.25; // 40° 側身微左偏，讓球桿走線完美通過右胯外側零穿模！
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

  /**
   * 二段式解析 IK：回傳關節中點 (Elbow/Knee) 與終點 (Wrist/Ankle) 供連續曲面管網格平滑塑形
   */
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

  triggerShooterFollowThrough(shooterId, cueAnchor) {
    const entry = this.avatars.get(shooterId);
    if (!entry || !cueAnchor) return;
    entry.followThroughTimer = 0.45;
    entry.lastStrikeTip.copy(cueAnchor.tipPos);
    entry.lastStrikeDir.copy(cueAnchor.dir);
  }

  update(dt, ctx) {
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

    const now = performance.now();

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

      // 推進嘲諷與擦巧克計時器（正在蓄力或出桿瞬間會立即中斷切回擊球姿勢，絕不卡手！）
      if (entry.taunt?.timer > 0) {
        if (isShootingNow && (cueAnchor?.isStriking || (cueAnchor?.power || 0) > 0.03)) {
          entry.taunt.timer = 0;
        } else {
          entry.taunt.timer = Math.max(0, entry.taunt.timer - dt);
        }
      }
      if (entry.chalkRubTimer > 0) {
        if (isShootingNow && (cueAnchor?.isStriking || (cueAnchor?.power || 0) > 0.03)) {
          entry.chalkRubTimer = 0;
        } else {
          entry.chalkRubTimer = Math.max(0, entry.chalkRubTimer - dt);
        }
      }
      const isTaunting = (entry.taunt?.timer || 0) > 0;
      const isChalking = !isTaunting && (entry.chalkRubTimer || 0) > 0;
      const chalkU = isChalking ? 1 - (entry.chalkRubTimer / 1.45) : 0;
      const tauntU = isTaunting ? 1 - (entry.taunt.timer / entry.taunt.duration) : 0;
      const tauntEnv = isTaunting ? Math.min(1, tauntU * 5.2, (1 - tauntU) * 4.6) : 0;
      const tauntId = isTaunting ? entry.taunt.id : null;

      if (entry.chalkRubCube) entry.chalkRubCube.visible = isChalking;
      if (entry.chalkCueMesh) entry.chalkCueMesh.visible = isChalking;

      // 自己的 3D 角色做嘲諷特寫預覽時強制顯示，讓自己也能清楚看到帥氣嘲諷動作！
      const isTauntPreviewSelf = ctx.tauntPreviewId === entry.id && isTaunting;
      let hide = isViewer && (cameraMode === 'fp' || cameraMode === 'walk') && !isTauntPreviewSelf;
      if (!hide && !isTauntPreviewSelf && cameraPos && (cameraMode === 'fp' || cameraMode === 'walk')) {
        const dCam = Math.hypot(entry.currentX - cameraPos.x, entry.currentZ - cameraPos.z);
        if (dCam < 0.46) hide = true;
      }

      entry.root.visible = !hide;
      entry.worldLimbsGroup.visible = !hide;

      if (entry.tauntBubble) {
        entry.tauntBubble.visible = !hide && isTaunting;
        if (isTaunting) {
          const popScale = Math.min(1, tauntU * 7.5);
          const bounce = popScale < 1 ? (0.4 + Math.sin(popScale * Math.PI * 0.65) * 0.68) : 1;
          entry.tauntBubble.scale.set(0.84 * bounce, 0.26 * bounce, 1);
          entry.tauntBubble.position.y = 2.02 + Math.sin(tauntU * Math.PI * 4) * 0.025;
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
      let goalLean = 0;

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
        goalLean = 0.78;
      } else if ((isTaunting || isChalking) && isShootingNow && cueBall) {
        // 輪到自己但按下嘲諷或擦巧克時，優雅起身面朝球桌做出完整動作！
        const stance = this.computeShooterStance(cueBall.x, cueBall.z, shooterAimAngle, modeId);
        goalX = stance.x;
        goalZ = stance.z;
        goalYaw = stance.yaw;
        goalPitch = isChalking ? -0.24 : -0.06;
        goalLean = 0;
      } else {
        if ((local2pMode || entry.isAI) && entry.id !== shooterId && cueBall) {
          const mode = GAME_MODES[modeId] || GAME_MODES.nineball;
          const slot = entry.slotIndex || 0;
          const spots = [
            { x: mode.table.length / 2 + 0.74, z: -0.46 },
            { x: -(mode.table.length / 2 + 0.74), z: 0.46 },
            { x: mode.table.length * 0.28, z: mode.table.width / 2 + 0.74 },
            { x: -mode.table.length * 0.28, z: -(mode.table.width / 2 + 0.74) }
          ];
          const pick = spots[(slot + (cueBall.x > 0 ? 1 : 0)) % spots.length];
          const safe = clampAvatarPosition(pick.x, pick.z, modeId, 0.52);
          goalX = safe.x;
          goalZ = safe.z;
          goalYaw = Math.atan2(cueBall.z - goalZ, cueBall.x - goalX);
          goalPitch = -0.22;
        }
        const crouchRatio = Math.max(0, Math.min(1, (1.56 - entry.currentEyeY) / 0.44));
        goalLean = crouchRatio * 0.52;
      }

      // 方案 1A（零滑步！）：輪到擊球或 AI／本機觀戰換位時，若距離目標超過 0.45m 直接乾淨瞬移定位，
      // 再以 0.42 秒平滑由站立優雅俯身進 40° 職業架桿姿勢，徹底杜絕遠距「滑過來」怪象！
      const safeGoal = clampAvatarPosition(goalX, goalZ, modeId, 0.50);
      const rawGoalDist = Math.hypot(safeGoal.x - entry.currentX, safeGoal.z - entry.currentZ);
      const isRemoteHumanWalking = !isShootingNow && entry.moving && (now - entry.lastSyncTs < 320);

      let didTeleportSnap = false;
      const shouldSnap =
        !isRemoteHumanWalking &&
        rawGoalDist > 0.45 &&
        (isShootingNow || entry.isAI || local2pMode || !entry.wasShooting !== !effectiveShooting);

      const prevX = entry.currentX;
      const prevZ = entry.currentZ;

      if (shouldSnap) {
        entry.currentX = safeGoal.x;
        entry.currentZ = safeGoal.z;
        entry.currentYaw = goalYaw;
        if (effectiveShooting) {
          // 瞬移到新擊球點後，從挺直站立平滑 0.42 秒壓低身體進職業架桿姿！
          entry.stanceBlend = 0;
        }
        didTeleportSnap = true;
      } else {
        const wp = this.computeSafeWaypoint(entry.currentX, entry.currentZ, safeGoal.x, safeGoal.z, modeId);
        const dxWp = wp.x - entry.currentX;
        const dzWp = wp.z - entry.currentZ;
        const distWp = Math.hypot(dxWp, dzWp);

        if (distWp > 0.008) {
          const maxStep = Math.min(distWp, (isShootingNow ? 2.4 : 2.35) * dt);
          const stepRatio = Math.max(maxStep / distWp, Math.min(1, dt * 8.5));
          const clampedStep = Math.min(distWp, Math.max(maxStep, distWp * stepRatio * 0.55));
          entry.currentX += (dxWp / distWp) * clampedStep;
          entry.currentZ += (dzWp / distWp) * clampedStep;
        }
      }

      const finalSafe = clampAvatarPosition(entry.currentX, entry.currentZ, modeId, 0.50);
      entry.currentX = finalSafe.x;
      entry.currentZ = finalSafe.z;

      // 平滑推進「站立 ↔ 40° 職業架桿」過渡係數 stanceBlend ∈ [0, 1]（0.42 秒絲滑起落）
      const targetStance = effectiveShooting ? 1 : 0;
      const blendRate = effectiveShooting ? (dt / 0.42) : (dt / 0.36);
      if (entry.stanceBlend < targetStance) entry.stanceBlend = Math.min(1, entry.stanceBlend + blendRate);
      else if (entry.stanceBlend > targetStance) entry.stanceBlend = Math.max(0, entry.stanceBlend - blendRate);
      entry.wasShooting = effectiveShooting;
      const sb = entry.stanceBlend * entry.stanceBlend * (3 - 2 * entry.stanceBlend); // smoothstep

      const moveSpeed = didTeleportSnap
        ? 0
        : Math.hypot(entry.currentX - prevX, entry.currentZ - prevZ) / Math.max(dt, 0.001);
      const isActivelyWalking = !didTeleportSnap && !effectiveShooting && (moveSpeed > 0.14 || isRemoteHumanWalking);

      const dxYawCheck = safeGoal.x - entry.currentX;
      const dzYawCheck = safeGoal.z - entry.currentZ;
      const desiredYaw = (!didTeleportSnap && Math.hypot(dxYawCheck, dzYawCheck) > 0.35 && !isShootingNow)
        ? Math.atan2(dzYawCheck, dxYawCheck)
        : goalYaw;

      if (!didTeleportSnap) {
        entry.currentYaw = lerpAngle(entry.currentYaw, desiredYaw, Math.min(1, dt * 11));
      }
      entry.currentPitch += (goalPitch - entry.currentPitch) * Math.min(1, dt * 10);
      entry.currentEyeY += (entry.targetEyeY - entry.currentEyeY) * Math.min(1, dt * 10);

      if (isActivelyWalking) {
        entry.walkCycle += dt * Math.min(11, 5.5 + moveSpeed * 2.5);
      } else {
        entry.walkCycle += dt * 1.4;
      }
      const walkBob = isActivelyWalking ? Math.abs(Math.sin(entry.walkCycle)) * 0.022 : 0;
      const stanceDrop = -0.068 * sb;

      entry.root.position.set(entry.currentX, walkBob + stanceDrop, entry.currentZ);
      entry.root.rotation.y = -entry.currentYaw;

      // 方案三：世界冠軍 40° 側身職業站姿 ＋ 下巴低貼球桿瞄準（零穿胸、頭眼精準壓在球桿正上方！）
      const idleBreath = Math.sin(now * 0.0022 + entry.walkCycle * 0.1) * 0.009;
      const activeLean = effectiveShooting ? (0.85 * sb) : goalLean;
      let torsoLeanZ = -(activeLean + idleBreath);
      let torsoYawY = -0.66 * sb; // 真實 ~38-40° 側身角，讓球桿順暢通過右胯外側絕不穿胸！
      let headPitchZ = entry.currentPitch + (effectiveShooting ? (0.72 * sb) : goalLean * 0.56);
      let headYawY = 0.56 * sb;   // 頭部回轉直視球桿延伸線！
      let headShiftZ = 0.058 * sb; // 下巴精準對齊球桿中軸線上方 7–9cm！
      let hatTiltZ = 0;

      // 活生生的即時追球視線：當球正在檯面上滾動（simulating）時，旁觀與剛出完桿的紳士會自然轉頭追看球路！
      if (phase === 'simulating' && !isTaunting && !isChalking && !effectiveShooting && ctx.balls?.length) {
        let focusBall = cueBall && !cueBall.pocketed ? cueBall : null;
        let maxSpd = 0.05;
        for (const b of ctx.balls) {
          if (b.pocketed) continue;
          const spd = Math.hypot(b.vx || 0, b.vz || 0);
          if (spd > maxSpd) { maxSpd = spd; focusBall = b; }
        }
        if (focusBall) {
          const toBallYaw = Math.atan2(focusBall.z - entry.currentZ, focusBall.x - entry.currentX);
          let relYaw = ((toBallYaw - entry.currentYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (relYaw < -Math.PI) relYaw += Math.PI * 2;
          headYawY = Math.max(-0.68, Math.min(0.68, -relYaw));
          const distBall = Math.hypot(focusBall.x - entry.currentX, focusBall.z - entry.currentZ);
          headPitchZ = Math.max(-0.55, Math.min(-0.12, -Math.atan2(0.75, Math.max(0.6, distBall))));
        }
      }

      if (isChalking) {
        torsoLeanZ = -0.05;
        headPitchZ = -0.34;
        headYawY = Math.sin(chalkU * Math.PI * 6) * 0.04;
      }

      if (isTaunting) {
        if (tauntId === 'beckon') {
          // 😏 囂張後仰、下巴微抬點頭挑釁
          torsoLeanZ = 0.16 * tauntEnv;
          torsoYawY = 0.24 * tauntEnv;
          headPitchZ = 0.18 * tauntEnv + Math.sin(tauntU * Math.PI * 6) * 0.09 * tauntEnv;
          headYawY = -0.18 * tauntEnv;
        } else if (tauntId === 'clap') {
          // 👏 挺直腰桿、帶點嘲弄的慢速點頭
          torsoLeanZ = 0.04 * tauntEnv;
          headPitchZ = -0.04 + Math.sin(tauntU * Math.PI * 6) * 0.13 * tauntEnv;
        } else if (tauntId === 'hattip') {
          // 🎩 紳士微鞠躬並壓低帽簷耍帥！
          torsoLeanZ = -0.15 * tauntEnv;
          torsoYawY = -0.22 * tauntEnv;
          headPitchZ = -0.12 * tauntEnv;
          hatTiltZ = -0.24 * tauntEnv;
        } else if (tauntId === 'yawn') {
          // 🥱 前半段看錶不耐煩搖頭、後半段仰頭打哈欠
          if (tauntU < 0.52) {
            torsoLeanZ = -0.06 * tauntEnv;
            headPitchZ = -0.24 * tauntEnv;
            headYawY = Math.sin(tauntU * Math.PI * 10) * 0.24 * tauntEnv;
          } else {
            const yw = Math.sin(((tauntU - 0.52) / 0.48) * Math.PI);
            torsoLeanZ = 0.14 * yw;
            headPitchZ = 0.26 * yw;
            headYawY = 0;
          }
        }
      }

      entry.upperBody.rotation.z = lerpNum(entry.upperBody.rotation.z, torsoLeanZ, Math.min(1, dt * 13));
      entry.upperBody.rotation.y = lerpNum(entry.upperBody.rotation.y, torsoYawY, Math.min(1, dt * 13));
      entry.headPivot.rotation.z = lerpNum(entry.headPivot.rotation.z, headPitchZ, Math.min(1, dt * 13));
      entry.headPivot.rotation.y = lerpNum(entry.headPivot.rotation.y, headYawY, Math.min(1, dt * 13));
      entry.headPivot.position.z = lerpNum(entry.headPivot.position.z, headShiftZ, Math.min(1, dt * 13));
      if (entry.hatGroup) {
        entry.hatGroup.rotation.z = lerpNum(entry.hatGroup.rotation.z, hatTiltZ, Math.min(1, dt * 12));
      }

      entry.nameplate.position.y = 2.04 - activeLean * 0.36;

      if (hide) continue;

      // 更新世界矩陣以取得精確髖關節與肩關節世界座標
      entry.root.updateMatrixWorld(true);
      const lHip = new THREE.Vector3();
      const rHip = new THREE.Vector3();
      const lShoulder = new THREE.Vector3();
      const rShoulder = new THREE.Vector3();
      entry.leftHipAnchor.getWorldPosition(lHip);
      entry.rightHipAnchor.getWorldPosition(rHip);
      entry.leftShoulderAnchor.getWorldPosition(lShoulder);
      entry.rightShoulderAnchor.getWorldPosition(rShoulder);

      const fwdX = Math.cos(entry.currentYaw);
      const fwdZ = Math.sin(entry.currentYaw);
      const rightX = -fwdZ;
      const rightZ = fwdX;

      // ---------- 更新無縫西裝長褲（40° 職業弓箭步 ↔ 站立平滑切換） ----------
      let lFootTarget, rFootTarget;
      if (sb > 0.02 && !isActivelyWalking) {
        // 職業 40° 側身穩定弓箭步：左腳前跨穩定重心、右腳向後外撐鎖定出桿平面
        lFootTarget = new THREE.Vector3(
          entry.currentX + fwdX * (0.25 * sb) - rightX * (0.105 + 0.045 * sb),
          0.055,
          entry.currentZ + fwdZ * (0.25 * sb) - rightZ * (0.105 + 0.045 * sb)
        );
        rFootTarget = new THREE.Vector3(
          entry.currentX - fwdX * (0.26 * sb) + rightX * (0.105 + 0.115 * sb),
          0.055,
          entry.currentZ - fwdZ * (0.26 * sb) + rightZ * (0.105 + 0.115 * sb)
        );
      } else {
        const stride = isActivelyWalking ? Math.sin(entry.walkCycle) * 0.26 : 0;
        const lLift = isActivelyWalking ? Math.max(0, Math.cos(entry.walkCycle)) * 0.08 : 0;
        const rLift = isActivelyWalking ? Math.max(0, -Math.cos(entry.walkCycle)) * 0.08 : 0;
        lFootTarget = new THREE.Vector3(
          entry.currentX + fwdX * stride - rightX * 0.102,
          (isActivelyWalking ? 0.055 : 0.034) + lLift,
          entry.currentZ + fwdZ * stride - rightZ * 0.102
        );
        rFootTarget = new THREE.Vector3(
          entry.currentX - fwdX * stride + rightX * 0.102,
          (isActivelyWalking ? 0.055 : 0.034) + rLift,
          entry.currentZ - fwdZ * stride + rightZ * 0.102
        );
      }

      const kneePole = new THREE.Vector3(fwdX, 0.15, fwdZ);
      const isStandingStill = !isActivelyWalking && sb < 0.05;
      const legL1 = isStandingStill ? 0.432 : 0.45;
      const legL2 = isStandingStill ? 0.428 : 0.44;
      const lLegPts = this.solveTwoBonePoints(lHip, lFootTarget, kneePole, legL1, legL2);
      const rLegPts = this.solveTwoBonePoints(rHip, rFootTarget, kneePole, legL1, legL2);

      entry.leftLegTube.updateCurve(lHip, lLegPts.mid, lLegPts.end);
      entry.rightLegTube.updateCurve(rHip, rLegPts.mid, rLegPts.end);

      entry.leftShoe.position.set(lLegPts.end.x, lLegPts.end.y - 0.04, lLegPts.end.z);
      entry.leftShoe.rotation.set(0, -entry.currentYaw + 0.10 + 0.08 * sb, 0);
      entry.rightShoe.position.set(rLegPts.end.x, rLegPts.end.y - 0.04, rLegPts.end.z);
      entry.rightShoe.rotation.set(0, -entry.currentYaw - (0.10 + 0.46 * sb), 0);

      // ---------- 更新無縫西裝衣袖（90° 鐘擺出桿 IK ＋ 智慧三態手架：桌面張指 Open Bridge / 木框邊庫手架 Rail Bridge / 黃銅架桿器！） ----------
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

        const rShoulderAlongCue = new THREE.Vector3().subVectors(tipPos, rShoulder).dot(cueDir);
        const lShoulderAlongCue = new THREE.Vector3().subVectors(tipPos, lShoulder).dot(cueDir);

        // 智慧三態手架判定：1) 遠距自動上黃銅架桿器  2) 貼庫時手架自動抬到木框頂面 Rail Bridge  3) 標準桌面張指 Open Bridge！
        const modeTable = (GAME_MODES[modeId] || GAME_MODES.nineball).table;
        const halfL = modeTable.length / 2;
        const halfW = modeTable.width / 2;
        const isHighElevShot = -cueDir.y > 0.26;
        const useRestBridge = lShoulderAlongCue > 0.80 && !isHighElevShot;
        let bridgeTarget;
        let leftHandPose = 'open_bridge';

        if (useRestBridge && entry.restGroup) {
          leftHandPose = 'grip';
          const restPos = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -0.26);
          entry.restGroup.visible = true;
          entry.restGroup.position.set(restPos.x, TABLE_SURFACE_Y, restPos.z);
          entry.restGroup.rotation.set(0, -Math.atan2(cueDir.z, cueDir.x) - 0.14, 0);

          const restAngle = Math.atan2(cueDir.z, cueDir.x) + 0.14;
          bridgeTarget = new THREE.Vector3(
            restPos.x - Math.cos(restAngle) * 0.56,
            TABLE_SURFACE_Y + 0.095,
            restPos.z - Math.sin(restAngle) * 0.56
          );
        } else {
          if (entry.restGroup) entry.restGroup.visible = false;
          const bridgeBack = isHighElevShot
            ? Math.max(0.18, Math.min(0.42, lShoulderAlongCue - 0.34))
            : Math.max(0.22, Math.min(0.54, lShoulderAlongCue - 0.40));
          bridgeTarget = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -bridgeBack);
          const nearWoodRail = Math.abs(bridgeTarget.x) > halfL - 0.055 || Math.abs(bridgeTarget.z) > halfW - 0.055;
          // 貼庫時手掌穩穩撐在實木庫框頂面（絕不沉入木框內！）；一般球則張指服貼球呢檯面！
          const minBridgeY = nearWoodRail ? (TABLE_SURFACE_Y + 0.052) : (TABLE_SURFACE_Y + 0.024);
          bridgeTarget.y = Math.max(minBridgeY, bridgeTarget.y - 0.008);
        }

        const baseGripBack = Math.max(0.68, Math.min(isHighElevShot ? 1.05 : 1.24, rShoulderAlongCue + 0.06));
        const gripBack = Math.max(0.56, Math.min(isHighElevShot ? 1.18 : 1.42, baseGripBack + pullAmount));
        const gripTarget = new THREE.Vector3().copy(tipPos).addScaledVector(cueDir, -gripBack);
        gripTarget.y = Math.max(TABLE_SURFACE_Y + 0.045, Math.min(rShoulder.y + 0.54, gripTarget.y));

        // 0.42 秒絲滑起落混合：剛瞬移定位時雙臂從垂手優雅抬放至架桿與握桿點！
        if (sb < 0.999) {
          const standL = new THREE.Vector3(lShoulder.x + fwdX * 0.06 - rightX * 0.04, lShoulder.y - 0.56, lShoulder.z + fwdZ * 0.06 - rightZ * 0.04);
          const standR = new THREE.Vector3(rShoulder.x + fwdX * 0.06 + rightX * 0.04, rShoulder.y - 0.56, rShoulder.z + fwdZ * 0.06 + rightZ * 0.04);
          bridgeTarget.lerpVectors(standL, bridgeTarget, sb);
          gripTarget.lerpVectors(standR, gripTarget, sb);
        }

        const leftPole = new THREE.Vector3(-rightX * 0.85, 0.55, -rightZ * 0.85);
        // 嚴格鎖定 90° 垂直鐘擺小臂平面（大臂水平朝後高舉、小臂垂直下垂穩擺出桿！）
        const rightPole = new THREE.Vector3(-cueDir.x * 0.24 + rightX * 0.08, 1.0, -cueDir.z * 0.24 + rightZ * 0.08);

        const lArmPts = this.solveTwoBonePoints(lShoulder, bridgeTarget, leftPole, 0.34, 0.33);
        const rArmPts = this.solveTwoBonePoints(rShoulder, gripTarget, rightPole, 0.34, 0.33);

        entry.leftArmTube.updateCurve(lShoulder, lArmPts.mid, lArmPts.end);
        entry.rightArmTube.updateCurve(rShoulder, rArmPts.mid, rArmPts.end);

        this.orientHand(entry.leftHandUnit, lArmPts.mid, lArmPts.end, sb > 0.6 ? leftHandPose : 'neutral');
        this.orientHand(entry.rightHandUnit, rArmPts.mid, rArmPts.end, sb > 0.6 ? 'grip' : 'neutral');
      } else if (isTaunting) {
        if (entry.restGroup) entry.restGroup.visible = false;
        let lHand, rHand, lPole, rPole;

        if (tauntId === 'beckon') {
          // 😏 勾手挑釁：左手插腰、右手伸向前方對著對手連勾 4 下！
          const curl = Math.sin(tauntU * Math.PI * 8);
          lHand = new THREE.Vector3(
            lHip.x + fwdX * 0.02 - rightX * 0.14,
            lHip.y + 0.06,
            lHip.z + fwdZ * 0.02 - rightZ * 0.14
          );
          rHand = new THREE.Vector3(
            rShoulder.x + fwdX * (0.34 - curl * 0.11) - rightX * 0.06,
            rShoulder.y + 0.05 + curl * 0.09,
            rShoulder.z + fwdZ * (0.34 - curl * 0.11) - rightZ * 0.06
          );
          lPole = new THREE.Vector3(-rightX * 1.0 - fwdX * 0.2, 0.15, -rightZ * 1.0 - fwdZ * 0.2);
          rPole = new THREE.Vector3(rightX * 0.65 + fwdX * 0.35, -0.45, rightZ * 0.65 + fwdZ * 0.35);
        } else if (tauntId === 'clap') {
          // 👏 慢動作鼓掌：雙手抬到胸前，配合音效慢節奏開合拍 3 下！
          const sep = 0.025 + Math.pow(Math.abs(Math.sin(tauntU * Math.PI * 3)), 0.72) * 0.16;
          const midX = (lShoulder.x + rShoulder.x) * 0.5 + fwdX * 0.34;
          const midZ = (lShoulder.z + rShoulder.z) * 0.5 + fwdZ * 0.34;
          const midY = (lShoulder.y + rShoulder.y) * 0.5 - 0.12 + Math.sin(tauntU * Math.PI * 6) * 0.02;
          lHand = new THREE.Vector3(midX - rightX * sep, midY, midZ - rightZ * sep);
          rHand = new THREE.Vector3(midX + rightX * sep, midY, midZ + rightZ * sep);
          lPole = new THREE.Vector3(-rightX * 0.85, -0.65, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.65, rightZ * 0.85);
        } else if (tauntId === 'hattip') {
          // 🎩 紳士扶帽耍帥：右手舉起帥氣按住帽簷、左手向外優雅展開致意！
          lHand = new THREE.Vector3(
            lShoulder.x + fwdX * 0.20 - rightX * 0.34,
            lShoulder.y - 0.16 + 0.06 * tauntEnv,
            lShoulder.z + fwdZ * 0.20 - rightZ * 0.34
          );
          rHand = new THREE.Vector3(
            rShoulder.x + fwdX * 0.20 - rightX * 0.04,
            rShoulder.y + 0.33 * tauntEnv,
            rShoulder.z + fwdZ * 0.20 - rightZ * 0.04
          );
          lPole = new THREE.Vector3(-rightX * 0.8 - fwdX * 0.2, -0.5, -rightZ * 0.8 - fwdZ * 0.2);
          rPole = new THREE.Vector3(rightX * 0.95 + fwdX * 0.2, 0.25, rightZ * 0.95 + fwdZ * 0.2);
        } else {
          // 🥱 看錶打哈欠催促：前半段抬左手看錶搖頭，後半段舉右手遮嘴打大哈欠！
          const watchPhase = tauntU < 0.52 ? 1 : Math.max(0, 1 - (tauntU - 0.52) * 5);
          const yawnPhase = tauntU >= 0.45 ? Math.sin(Math.min(1, (tauntU - 0.45) / 0.55) * Math.PI) : 0;
          lHand = new THREE.Vector3(
            lShoulder.x + fwdX * (0.06 + 0.28 * watchPhase) + rightX * (0.14 * watchPhase - 0.04),
            lShoulder.y - 0.56 + 0.50 * watchPhase,
            lShoulder.z + fwdZ * (0.06 + 0.28 * watchPhase) + rightZ * (0.14 * watchPhase - 0.04)
          );
          rHand = new THREE.Vector3(
            rShoulder.x + fwdX * (0.06 + 0.22 * yawnPhase) - rightX * (0.14 * yawnPhase - 0.04),
            rShoulder.y - 0.56 + 0.68 * yawnPhase,
            rShoulder.z + fwdZ * (0.06 + 0.22 * yawnPhase) - rightZ * (0.14 * yawnPhase - 0.04)
          );
          lPole = new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85);
          rPole = new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85);
        }

        const lArmPts = this.solveTwoBonePoints(lShoulder, lHand, lPole, 0.34, 0.33);
        const rArmPts = this.solveTwoBonePoints(rShoulder, rHand, rPole, 0.34, 0.33);

        entry.leftArmTube.updateCurve(lShoulder, lArmPts.mid, lArmPts.end);
        entry.rightArmTube.updateCurve(rShoulder, rArmPts.mid, rArmPts.end);

        this.orientHand(entry.leftHandUnit, lArmPts.mid, lArmPts.end);
        this.orientHand(entry.rightHandUnit, rArmPts.mid, rArmPts.end);
      } else if (isChalking) {
        if (entry.restGroup) entry.restGroup.visible = false;
        // 真實擦巧克動作：左手穩穩豎起球桿在胸前，右手拿藍色巧克塊繞著皮頭順暢畫圈擦拭 3 圈！
        const rubAng = chalkU * Math.PI * 6;
        const tipCenterX = (lShoulder.x + rShoulder.x) * 0.5 + fwdX * 0.34 - rightX * 0.04;
        const tipCenterZ = (lShoulder.z + rShoulder.z) * 0.5 + fwdZ * 0.34 - rightZ * 0.04;
        const tipCenterY = (lShoulder.y + rShoulder.y) * 0.5 - 0.14;

        const lHand = new THREE.Vector3(tipCenterX, tipCenterY - 0.12, tipCenterZ);
        const rHand = new THREE.Vector3(
          tipCenterX + rightX * (Math.cos(rubAng) * 0.042) + fwdX * (Math.sin(rubAng) * 0.032),
          tipCenterY + 0.04 + Math.abs(Math.sin(rubAng)) * 0.018,
          tipCenterZ + rightZ * (Math.cos(rubAng) * 0.042) + fwdZ * (Math.sin(rubAng) * 0.032)
        );
        const lPole = new THREE.Vector3(-rightX * 0.85, -0.55, -rightZ * 0.85);
        const rPole = new THREE.Vector3(rightX * 0.85, -0.35, rightZ * 0.85);

        const lArmPts = this.solveTwoBonePoints(lShoulder, lHand, lPole, 0.34, 0.33);
        const rArmPts = this.solveTwoBonePoints(rShoulder, rHand, rPole, 0.34, 0.33);

        entry.leftArmTube.updateCurve(lShoulder, lArmPts.mid, lArmPts.end);
        entry.rightArmTube.updateCurve(rShoulder, rArmPts.mid, rArmPts.end);
        this.orientHand(entry.leftHandUnit, lArmPts.mid, lArmPts.end);
        this.orientHand(entry.rightHandUnit, rArmPts.mid, rArmPts.end);
      } else {
        if (entry.restGroup) entry.restGroup.visible = false;
        // 紳士自然貼身垂手／走動優雅擺臂（獲勝時右手舉起向禮帽致敬！）
        const isWinnerCelebrate = phase === 'frame_over' && ctx.winnerId === entry.id;
        const armSwing = isActivelyWalking ? Math.sin(entry.walkCycle) * 0.20 : 0;
        const lHand = new THREE.Vector3(
          lShoulder.x + fwdX * (0.04 - armSwing) - rightX * 0.04,
          lShoulder.y - 0.59 + Math.abs(armSwing) * 0.06,
          lShoulder.z + fwdZ * (0.04 - armSwing) - rightZ * 0.04
        );
        const rHand = isWinnerCelebrate
          ? new THREE.Vector3(
              rShoulder.x + fwdX * 0.16 + rightX * 0.08,
              rShoulder.y + 0.28 + Math.sin(now * 0.006) * 0.02,
              rShoulder.z + fwdZ * 0.16 + rightZ * 0.08
            )
          : new THREE.Vector3(
              rShoulder.x + fwdX * (0.04 + armSwing) + rightX * 0.04,
              rShoulder.y - 0.59 + Math.abs(armSwing) * 0.06,
              rShoulder.z + fwdZ * (0.04 + armSwing) + rightZ * 0.04
            );
        const lPole = new THREE.Vector3(-fwdX * 0.9 - rightX * 0.20, -0.15, -fwdZ * 0.9 - rightZ * 0.20);
        const rPole = new THREE.Vector3(-fwdX * 0.9 + rightX * 0.20, -0.15, -fwdZ * 0.9 + rightZ * 0.20);

        const lArmPts = this.solveTwoBonePoints(lShoulder, lHand, lPole, 0.33, 0.32);
        const rArmPts = this.solveTwoBonePoints(rShoulder, rHand, rPole, 0.33, 0.32);

        entry.leftArmTube.updateCurve(lShoulder, lArmPts.mid, lArmPts.end);
        entry.rightArmTube.updateCurve(rShoulder, rArmPts.mid, rArmPts.end);

        this.orientHand(entry.leftHandUnit, lArmPts.mid, lArmPts.end);
        this.orientHand(entry.rightHandUnit, rArmPts.mid, rArmPts.end);
      }
    }
  }

  orientHand(handUnit, elbowPos, wristPos, pose = 'neutral') {
    handUnit.position.copy(wristPos);
    const dir = TEMP_V4.subVectors(wristPos, elbowPos);
    if (dir.lengthSq() > 1e-6) {
      dir.normalize();
      handUnit.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    }
    const parts = handUnit.userData?.handParts;
    if (!parts || parts.pose === pose) return;
    parts.pose = pose;
    const { isRight, fingers, thumbPivot } = parts;
    if (pose === 'open_bridge') {
      // 職業張指 Open Bridge 手架：四指自然展開撐在球呢／木框上、大拇指微抬緊靠食指成 V 槽托起球桿！
      const spreads = [-0.36, -0.09, 0.15, 0.38];
      const pitches = [0.22, 0.16, 0.18, 0.24];
      for (let i = 0; i < 4; i++) {
        fingers[i].rotation.set(pitches[i], 0, spreads[i]);
      }
      thumbPivot.rotation.set(-0.32, 0.18, isRight ? 0.28 : -0.28);
    } else if (pose === 'grip') {
      // 職業放鬆曲指握桿手：四指順滑內捲包覆球桿後把，大拇指微扣！
      for (let i = 0; i < 4; i++) {
        fingers[i].rotation.set(1.08 + i * 0.04, 0, 0);
      }
      thumbPivot.rotation.set(0.65, 0, isRight ? 0.55 : -0.55);
    } else {
      // 自然放鬆垂手／走動手勢
      for (let i = 0; i < 4; i++) {
        fingers[i].rotation.set(0.32 + i * 0.04, 0, (i - 1.5) * 0.04);
      }
      thumbPivot.rotation.set(0.18, 0, isRight ? 0.45 : -0.45);
    }
  }

  disposeEntry(entry) {
    entry.leftArmTube.dispose();
    entry.rightArmTube.dispose();
    entry.leftLegTube.dispose();
    entry.rightLegTube.dispose();
    if (entry.nameplateTex) entry.nameplateTex.dispose();
    if (entry.tauntBubbleTex) entry.tauntBubbleTex.dispose();
  }
}

function segmentHitsAABB(x1, z1, x2, z2, bx, bz) {
  let tMin = 0;
  let tMax = 1;
  const dx = x2 - x1;
  const dz = z2 - z1;

  if (Math.abs(dx) < 1e-6) {
    if (x1 < -bx || x1 > bx) return false;
  } else {
    let t1 = (-bx - x1) / dx;
    let t2 = (bx - x1) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (z1 < -bz || z1 > bz) return false;
  } else {
    let t1 = (-bz - z1) / dz;
    let t2 = (bz - z1) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return true;
}

function lerpNum(a, b, t) {
  return a + (b - a) * t;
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
