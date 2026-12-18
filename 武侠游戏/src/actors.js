import * as THREE from 'three';
import { terrainHeight, clamp, lerp, angleLerp } from './config.js';

/* ---- 共享缓存：材质与几何按 key 复用，显著降低 draw call 状态切换与 GPU 上传 ---- */
const matCache = new Map();
function lam(c, e = {}) {
  const col = (c && c.isColor) ? c.getHex() : c;
  const key = `${col}|${JSON.stringify(e)}`;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: col, ...e }); matCache.set(key, m); }
  return m;
}
const geoCache = {};
function G(key, make) { if (!geoCache[key]) geoCache[key] = make(); return geoCache[key]; }

/* shadow=false 用于眼睛/纹饰/流苏等小件：只让主体投影，减少阴影贴图绘制 */
function mesh(geo, mat, parent, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = shadow; parent.add(m); return m;
}

function makeWeapon(kind, hand, colors) {
  const metal = lam(0xe2e7ea, { emissive: 0x2c3840, emissiveIntensity: 0.32 });
  const dark = lam(0x332a22);
  const gold = lam(0xcaa75c);
  if (kind === 'sword' || kind === 'saber') {
    const w = kind === 'saber' ? 0.17 : 0.1;
    const blade = mesh(new THREE.CylinderGeometry(0.012, w, 1.5, 4), metal, hand, 0, 0.75, 0);
    blade.rotation.y = Math.PI / 4;
    blade.scale.z = 0.42;
    mesh(new THREE.BoxGeometry(0.025, 1.05, 0.02), lam(0x9fb0b8), hand, 0, 0.72, 0.055);
    const guard = mesh(new THREE.TorusGeometry(0.2, 0.035, 5, 12, Math.PI), gold, hand, 0, 0.08, 0);
    guard.rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.38, 7), dark, hand, 0, -0.14, 0);
    for (const y of [-0.06, -0.2]) mesh(new THREE.TorusGeometry(0.062, 0.012, 4, 8), gold, hand, 0, y, 0).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.09, 8, 6), gold, hand, 0, -0.35, 0);
    const tassel = mesh(new THREE.ConeGeometry(0.07, 0.34, 5), lam(0xa53f36), hand, 0, -0.55, 0);
    tassel.rotation.x = Math.PI;
  } else if (kind === 'staff') {
    mesh(new THREE.CylinderGeometry(0.075, 0.085, 2.7, 9), lam(colors.weapon || 0x7a5637), hand, 0, 0.65, 0);
    for (const y of [-0.55, 1.85]) mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 9), gold, hand, 0, y, 0);
    for (let i = 0; i < 5; i++) {
      const wrap = mesh(new THREE.TorusGeometry(0.086, 0.018, 4, 10), lam(0x3f3327), hand, 0, 0.1 + i * 0.13, 0);
      wrap.rotation.x = Math.PI / 2;
    }
    const head = mesh(new THREE.TorusGeometry(0.22, 0.045, 5, 12), gold, hand, 0, 1.92, 0);
    head.rotation.y = Math.PI / 2;
  } else if (kind === 'fan') {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(-0.68, 0.5); shape.quadraticCurveTo(0, 0.24, 0.68, 0.5); shape.lineTo(0, 0);
    const fan = mesh(new THREE.ShapeGeometry(shape, 12), lam(0xeadcb4, { side: THREE.DoubleSide }), hand, 0, 0.25, 0);
    fan.rotation.x = -0.25;
    for (let i = -3; i <= 3; i++) {
      const rib = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.68, 4), gold, hand, i * 0.09, 0.42, 0.03);
      rib.rotation.z = i * 0.26;
    }
    mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), lam(0x6b4a74), hand, 0, 0.05, 0);
    mesh(new THREE.SphereGeometry(0.06, 7, 5), gold, hand, 0, -0.2, 0);
  } else if (kind === 'sickle') {
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), dark, hand, 0, 0.5, 0);
    const blade = mesh(new THREE.TorusGeometry(0.42, 0.07, 5, 12, Math.PI * 1.15), metal, hand, 0.3, 1.2, 0);
    blade.rotation.z = -0.4;
  } else if (kind === 'claw') {
    // 九阴白骨爪：手腕护具 + 三缕银爪
    mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.32, 7), lam(0xb9c4c9, { emissive: 0x33474f, emissiveIntensity: 0.4 }), hand, 0, -0.12, 0);
    for (let i = -1; i <= 1; i++) {
      const claw = mesh(new THREE.ConeGeometry(0.035, 0.62, 4), lam(0xdfeaee, { emissive: 0x6f8f9c, emissiveIntensity: 0.5 }), hand, i * 0.09, -0.55, 0.04);
      claw.rotation.x = 0.22;
      claw.rotation.z = i * 0.12;
    }
  } else if (kind === 'flute') {
    // 玉箫
    const jade = lam(0xd8e8d2, { emissive: 0x4f7d68, emissiveIntensity: 0.35 });
    mesh(new THREE.CylinderGeometry(0.055, 0.052, 1.25, 10), jade, hand, 0, 0.42, 0).rotation.z = 0.28;
    for (let i = 0; i < 6; i++) mesh(new THREE.SphereGeometry(0.028, 5, 4), lam(0x2f4a3a), hand, -0.02 + i * 0.008, 0.12 + i * 0.13, 0.055).rotation.z = 0.28;
    mesh(new THREE.TorusGeometry(0.075, 0.018, 5, 10), gold, hand, 0.07, 0.95, 0).rotation.y = Math.PI / 2;
  }
}

export function createHumanoid(cfg = {}) {
  const colors = Object.assign({
    robe: 0x4e6d5f, trim: 0xd8c99e, skin: 0xe7c6a4, hair: 0x241f1c, weapon: 0x7a5637,
  }, cfg.colors || {});
  const style = cfg.style || 'sword';
  const weaponKind = cfg.weapon || 'none';
  const scale = cfg.scale || 1;

  const group = new THREE.Group();
  const spin = new THREE.Group();       // 跳跃旋转专用
  group.add(spin);
  const body = new THREE.Group();
  body.position.y = 1.55;
  spin.add(body);

  const robeMat = lam(colors.robe), trimMat = lam(colors.trim), skinMat = lam(colors.skin), hairMat = lam(colors.hair);
  const darkRobe = lam(new THREE.Color(colors.robe).multiplyScalar(0.72));
  // 束腰长袍：上窄下宽
  const torso = mesh(new THREE.CylinderGeometry(0.42, 0.56, 1.12, 8), robeMat, body, 0, 0, 0);
  torso.scale.z = 0.64;
  const belt = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.17, 10), trimMat, body, 0, -0.3, 0);
  belt.scale.z = 0.66;
  mesh(new THREE.BoxGeometry(0.2, 0.22, 0.12), lam(0xa88045), body, 0, -0.3, 0.34);
  // 交领
  for (const s of [-1, 1]) {
    const lapel = mesh(new THREE.BoxGeometry(0.17, 0.78, 0.07), trimMat, body, s * 0.14, 0.12, 0.29);
    lapel.rotation.z = s * 0.26;
    const skirt = mesh(new THREE.BoxGeometry(0.4, 0.62, 0.13), s < 0 ? robeMat : darkRobe, body, s * 0.22, -0.72, 0.2);
    skirt.rotation.z = s * 0.09;
    mesh(new THREE.BoxGeometry(0.34, 0.2, 0.68), trimMat, body, s * 0.55, 0.44, 0);
  }
  // 披风
  const cape = new THREE.Group();
  cape.position.set(0, 0.48, -0.3); body.add(cape);
  const capeMesh = mesh(new THREE.PlaneGeometry(1.15, 1.5, 3, 3),
    new THREE.MeshLambertMaterial({ color: darkRobe.color, side: THREE.DoubleSide }), cape, 0, -0.72, 0);
  capeMesh.rotation.x = -0.16;

  // 腰间佩玉与衣带：武林人士的随身玉佩
  const jadeMat = lam(0x8fd3c2, { emissive: 0x2c6d5d, emissiveIntensity: 0.35 });
  mesh(new THREE.OctahedronGeometry(0.13, 0), jadeMat, body, 0, -0.36, 0.42);
  for (const s of [-1, 1]) {
    const ribbon = mesh(new THREE.PlaneGeometry(0.16, 0.95), lam(colors.trim, { side: THREE.DoubleSide }), body, s * 0.17, -0.86, 0.35);
    ribbon.rotation.z = s * 0.12; ribbon.rotation.x = 0.1;
  }
  // 力士肩甲
  if (style === 'brute') {
    for (const s of [-1, 1]) {
      const pad = mesh(new THREE.SphereGeometry(0.26, 8, 6), lam(0x7a6248, { emissive: 0x30261a, emissiveIntensity: 0.25 }), body, s * 0.6, 0.5, 0);
      pad.scale.set(1.1, 0.55, 1.05);
      mesh(new THREE.TorusGeometry(0.2, 0.03, 4, 10), lam(0xcaa75c), body, s * 0.6, 0.38, 0).rotation.x = Math.PI / 2;
    }
  }

  // 脖颈 + 缩小的头部：头身比从约 4.7 拉长到接近 5.6，武侠身形更挺拔
  const neck = mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 8), skinMat, body, 0, 0.67, 0);
  const head = new THREE.Group();
  head.position.y = 0.98; head.scale.setScalar(0.9); body.add(head);
  mesh(G('head', () => new THREE.SphereGeometry(0.31, 16, 12)), skinMat, head);
  // 下颌：让脸型由纯圆球变为略带棱角的鹅蛋脸
  const jaw = mesh(G('jaw', () => new THREE.SphereGeometry(0.27, 12, 9)), skinMat, head, 0, -0.09, 0.05);
  jaw.scale.set(0.92, 0.82, 0.95);
  mesh(G('haircap', () => new THREE.SphereGeometry(0.325, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), hairMat, head, 0, 0.05, 0);
  if (cfg.bun !== false) {
    mesh(G('bun', () => new THREE.SphereGeometry(0.16, 10, 8)), hairMat, head, 0, 0.36, -0.05);
    for (const s of [-1, 1]) {
      const strand = mesh(G('strand', () => new THREE.CylinderGeometry(0.035, 0.02, 0.5, 5)), hairMat, head, s * 0.24, 0.02, -0.18, false);
      strand.rotation.z = s * 0.18;
      // 鬓角：垂至颊侧的发丝，强化脸型轮廓
      const sideburn = mesh(G('sideburn', () => new THREE.BoxGeometry(0.05, 0.26, 0.08)), hairMat, head, s * 0.27, -0.09, 0.02, false);
      sideburn.rotation.z = s * 0.08;
    }
  }
  // 五官：瞳孔带高光点，眉形按流派微调，鼻梁立体
  const eyeMat = lam(0x1a1714);
  const eyeGlint = lam(0xf4f0e2, { emissive: 0x554e3a, emissiveIntensity: 0.3 });
  for (const s of [-1, 1]) {
    mesh(G('eye', () => new THREE.SphereGeometry(0.037, 7, 6)), eyeMat, head, s * 0.11, 0.02, 0.28, false);
    mesh(G('glint', () => new THREE.SphereGeometry(0.011, 5, 4)), eyeGlint, head, s * 0.098, 0.032, 0.312, false);
    const brow = mesh(G('brow', () => new THREE.BoxGeometry(0.14, 0.026, 0.02)), hairMat, head, s * 0.11, 0.115, 0.285, false);
    brow.rotation.z = -s * (style === 'brute' ? 0.22 : 0.12);
  }
  mesh(G('nose', () => new THREE.ConeGeometry(0.035, 0.11, 4)), skinMat, head, 0, -0.04, 0.305, false).rotation.x = Math.PI / 2;
  mesh(G('mouth', () => new THREE.BoxGeometry(0.1, 0.016, 0.02)), lam(0x8b5a55), head, 0, -0.145, 0.285, false);
  // 力士（萧峰）加络腮胡，刺客流派蒙面，剑客无须——流派辨识度
  if (style === 'brute') {
    for (const s of [-1, 1]) {
      const whisker = mesh(G('whisker', () => new THREE.BoxGeometry(0.09, 0.2, 0.07)), hairMat, head, s * 0.25, -0.12, 0.06, false);
      whisker.rotation.z = s * 0.2;
    }
  } else if (style === 'shadow') {
    const mask = mesh(G('mask', () => new THREE.BoxGeometry(0.42, 0.14, 0.1)), lam(0x3a3040), head, 0, -0.13, 0.26, false);
    mask.scale.z = 0.8;
  }
  // 发冠与玉簪：按门派区分色泽
  if (cfg.bun !== false) {
    const crownColor = style === 'sword' ? 0xe3d9b6 : style === 'shadow' ? 0xc9aede : 0x8f7a52;
    const crown = mesh(G('crown', () => new THREE.CylinderGeometry(0.14, 0.16, 0.13, 8)), lam(crownColor, { emissive: 0x4a3f28, emissiveIntensity: 0.3 }), head, 0, 0.4, -0.04, false);
    crown.scale.z = 0.85;
    const pin = mesh(G('pin', () => new THREE.CylinderGeometry(0.018, 0.018, 0.5, 5)), lam(0xd4b46a), head, 0, 0.4, -0.04, false);
    pin.rotation.x = Math.PI / 2;
  }

  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.58, 0.42, 0); body.add(pivot);
    // 宽袖：上臂袖口呈喇叭形，增加衣袂层次
    mesh(G('armUpper', () => new THREE.CylinderGeometry(0.15, 0.19, 0.52, 8)), robeMat, pivot, 0, -0.26, 0);
    const cuff = mesh(G('cuff', () => new THREE.CylinderGeometry(0.19, 0.2, 0.1, 8)), trimMat, pivot, 0, -0.5, 0);
    const lower = new THREE.Group(); lower.position.y = -0.52; pivot.add(lower);
    mesh(G('armLower', () => new THREE.CylinderGeometry(0.12, 0.1, 0.48, 7)), robeMat, lower, 0, -0.24, 0);
    // 护腕：力士镶金属，其余布护腕
    mesh(G('brace', () => new THREE.CylinderGeometry(0.115, 0.115, 0.14, 8)),
      style === 'brute' ? lam(0x8a7350, { emissive: 0x2e2416, emissiveIntensity: 0.3 }) : trimMat,
      lower, 0, -0.4, 0);
    mesh(G('hand', () => new THREE.SphereGeometry(0.12, 7, 6)), skinMat, lower, 0, -0.5, 0);
    const hand = new THREE.Group(); hand.position.y = -0.54; lower.add(hand);
    return { pivot, lower, hand, cuff };
  }
  const armL = makeArm(-1), armR = makeArm(1);

  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.24, -0.54, 0); body.add(pivot);
    mesh(G('thigh', () => new THREE.CylinderGeometry(0.19, 0.16, 0.56, 8)), lam(0x373b36), pivot, 0, -0.28, 0);
    const shin = new THREE.Group(); shin.position.y = -0.56; pivot.add(shin);
    mesh(G('shin', () => new THREE.CylinderGeometry(0.15, 0.13, 0.5, 8)), lam(0x2f3330), shin, 0, -0.25, 0);
    // 靴筒 + 翘头履：古装层次，脚不投影
    mesh(G('boot', () => new THREE.CylinderGeometry(0.16, 0.15, 0.2, 8)), darkRobe, shin, 0, -0.42, 0);
    mesh(G('shoe', () => new THREE.BoxGeometry(0.3, 0.14, 0.5)), lam(0x2a2722), shin, 0, -0.52, 0.09, false);
    mesh(G('shoeTip', () => new THREE.ConeGeometry(0.06, 0.16, 4)), trimMat, shin, 0, -0.49, 0.34, false).rotation.x = Math.PI / 2;
    return { pivot, shin };
  }
  const legL = makeLeg(-1), legR = makeLeg(1);

  if (weaponKind !== 'none') makeWeapon(weaponKind, armR.hand, colors);

  // 影子
  const shadow = new THREE.Mesh(
    G('shadow', () => new THREE.CircleGeometry(0.75, 16)),
    new THREE.MeshBasicMaterial({ color: 0x14201a, transparent: true, opacity: 0.26, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; group.add(shadow);

  group.scale.setScalar(scale);

  const baseBodyY = body.position.y;
  const h = {
    group, spin, body, head, armL, armR, legL, legR, shadow, cape, style, weaponKind, colors,
    facing: 0,
    setFacing(a, dt = 1, immediate = false) {
      this.facing = immediate ? a : angleLerp(this.facing, a, clamp(dt * 12, 0, 1));
      group.rotation.y = this.facing;
    },
    update(state, t, dt) {
      const mode = state.mode || 'idle';
      const speed = state.speed || 0;
      const runSpeed = state.runSpeed || 8;
      const s01 = clamp(speed / runSpeed, 0, 1);
      body.rotation.set(0, 0, 0); body.position.set(0, baseBodyY, 0);
      spin.rotation.set(0, 0, 0);
      armL.pivot.rotation.set(0, 0, 0); armR.pivot.rotation.set(0, 0, 0);
      armL.lower.rotation.set(0, 0, 0); armR.lower.rotation.set(0, 0, 0);
      legL.pivot.rotation.set(0, 0, 0); legR.pivot.rotation.set(0, 0, 0);
      legL.shin.rotation.set(0, 0, 0); legR.shin.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);

      if (mode === 'run') {
        const cfgRun = {
          sword: { f: 9.2, a: 0.78, arm: 0.46, bob: 0.055, lean: 0.11 },
          brute: { f: 6.4, a: 0.52, arm: 0.3, bob: 0.115, lean: 0.05 },
          shadow: { f: 12.5, a: 0.98, arm: 0.22, bob: 0.035, lean: 0.2 },
          common: { f: 8, a: 0.6, arm: 0.34, bob: 0.06, lean: 0.08 },
        }[style] || { f: 8, a: 0.6, arm: 0.34, bob: 0.06, lean: 0.08 };
        const ph = t * cfgRun.f * (0.55 + s01 * 0.75);
        const s = Math.sin(ph), c = Math.cos(ph);
        legL.pivot.rotation.x = s * cfgRun.a;
        legR.pivot.rotation.x = -s * cfgRun.a;
        legL.shin.rotation.x = Math.max(0, -s) * 0.72;
        legR.shin.rotation.x = Math.max(0, s) * 0.72;
        armL.pivot.rotation.x = -s * cfgRun.arm;
        armR.pivot.rotation.x = s * cfgRun.arm * (style === 'shadow' ? 0.5 : 1);
        if (style === 'brute') { armL.pivot.rotation.z = 0.28; armR.pivot.rotation.z = -0.28; }
        if (style === 'shadow') { armL.pivot.rotation.z = -0.18; armR.pivot.rotation.z = 0.18; }
        body.position.y = baseBodyY + Math.abs(c) * cfgRun.bob * s01;
        body.rotation.x = cfgRun.lean * s01;
        body.rotation.z = s * 0.045;
        head.rotation.x = -cfgRun.lean * 0.5;
        shadow.scale.setScalar(1 - Math.abs(c) * 0.12);
      } else if (mode === 'jump') {
        const jp = state.jumpPhase || 0; // 0..1
        const rising = jp < 0.5;
        if (style === 'sword') {
          spin.rotation.y = state.jumpSpin || 0;
          legL.pivot.rotation.x = -0.85; legR.pivot.rotation.x = 0.45;
          legL.shin.rotation.x = 1.0;
          armR.pivot.rotation.x = -2.2; armL.pivot.rotation.x = 0.6;
          body.rotation.x = -0.16;
        } else if (style === 'brute') {
          const sq = rising ? 0.28 : 0.45;
          body.position.y = baseBodyY - sq * (1 - Math.abs(jp - 0.5) * 2);
          legL.pivot.rotation.x = -0.55; legR.pivot.rotation.x = 0.55;
          legL.shin.rotation.x = 0.9; legR.shin.rotation.x = 0.9;
          armL.pivot.rotation.z = 0.9; armR.pivot.rotation.z = -0.9;
          armL.pivot.rotation.x = -0.4; armR.pivot.rotation.x = -0.4;
          body.rotation.x = 0.12;
        } else if (style === 'shadow') {
          spin.rotation.x = -Math.PI * 2 * (state.jumpSpin || 0);
          legL.pivot.rotation.x = -1.1; legR.pivot.rotation.x = -0.9;
          legL.shin.rotation.x = 1.35; legR.shin.rotation.x = 1.35;
          armL.pivot.rotation.z = 1.1; armR.pivot.rotation.z = -1.1;
          armL.pivot.rotation.x = 0.5; armR.pivot.rotation.x = 0.5;
        } else {
          legL.pivot.rotation.x = -0.5; legR.pivot.rotation.x = 0.35;
          armL.pivot.rotation.x = -0.7; armR.pivot.rotation.x = 0.5;
        }
        shadow.scale.setScalar(0.65);
      } else if (mode === 'attack') {
        const p = clamp(state.attackPhase || 0, 0, 1);
        const e = Math.sin(p * Math.PI);
        if (weaponKind === 'staff' || style === 'brute') {
          body.rotation.y = (p - 0.5) * 1.9;
          armR.pivot.rotation.x = -2.5 + p * 3.6;
          armL.pivot.rotation.x = -0.6;
          body.rotation.x = 0.2 * e;
        } else if (weaponKind === 'fan' || style === 'shadow') {
          armR.pivot.rotation.x = -1.1 - e * 0.9;
          armR.pivot.rotation.z = -0.5 + e * 1.2;
          body.rotation.y = -0.4 + p * 0.9;
          legL.pivot.rotation.x = 0.4 * e;
        } else {
          armR.pivot.rotation.x = -1.5 - e * 1.4;
          armR.pivot.rotation.z = -0.8 + p * 1.9;
          armL.pivot.rotation.x = 0.7;
          body.rotation.y = -0.45 + p * 1.15;
          legR.pivot.rotation.x = -0.3 * e;
        }
        body.rotation.x += 0.08 * e;
      } else if (mode === 'hurt') {
        body.rotation.x = -0.32 * (1 - (state.hurtPhase || 0));
        head.rotation.x = 0.3;
        armL.pivot.rotation.z = 0.5; armR.pivot.rotation.z = -0.5;
      } else if (mode === 'dead') {
        body.rotation.x = -1.35;
        body.position.y = baseBodyY - 0.75;
        armL.pivot.rotation.z = 1.1; armR.pivot.rotation.z = -1.1;
        shadow.material.opacity = 0.1;
      } else {
        const b = Math.sin(t * 2.1) * 0.022;
        body.position.y = baseBodyY + b;
        body.rotation.z = Math.sin(t * 0.9) * 0.018;
        head.rotation.y = Math.sin(t * 0.7) * 0.16;
        armL.pivot.rotation.z = -0.06; armR.pivot.rotation.z = 0.06;
        armL.pivot.rotation.x = Math.sin(t * 1.3) * 0.04;
        armR.pivot.rotation.x = -Math.sin(t * 1.3) * 0.04;
        shadow.material.opacity = 0.26;
      }
      // 披风随动作飘动
      cape.rotation.x = -0.12 - s01 * 0.42 + Math.sin(t * 5.5) * 0.06;
      cape.rotation.z = Math.sin(t * 3.2) * 0.07 + (mode === 'run' ? Math.sin(t * 9) * 0.08 : 0);
      cape.scale.x = 1 + s01 * 0.12;
    },
  };
  return h;
}

function textSprite(text, { color = '#f5e5b8', bg = 'rgba(16,26,21,.82)', size = 42, width = 512 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 8, width - 8, 78, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(217,183,106,.75)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.font = `bold ${size}px "Noto Serif SC", serif`;
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, 48);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(3.4, 0.64, 1);
  return sp;
}

export const HEROES = [
  {
    id: 'linghu', name: '令狐冲', glyph: '令', title: '华山派 · 剑客',
    style: 'sword', weapon: 'sword', runSpeed: 9.4, jumpPower: 10.4, hp: 132, mp: 115, atk: 17,
    attackRange: 3.5, attackColor: 0xbfe9ff, attackDuration: 0.40,
    trait: '独孤九剑 · 剑气凌厉，攻守无双',
    colors: { robe: 0x2f6670, trim: 0xe9dfc4, skin: 0xe8c9a6, hair: 0x201c1a },
    skills: [
      { name: '破剑式', glyph: '破', cd: 3.4, mp: 16, hint: '一剑破敌，向前斩出凌厉剑气' },
      { name: '总诀式', glyph: '诀', cd: 9.5, mp: 42, hint: '九剑归元，剑气四散横扫群敌' },
    ],
    ultimate: { name: '独孤九剑 · 无招', glyph: '无', cost: 100, hint: '无招胜有招，漫天剑意自天而降' },
  },
  {
    id: 'xiaofeng', name: '萧峰', glyph: '萧', title: '丐帮 · 战神',
    style: 'brute', weapon: 'staff', runSpeed: 7.4, jumpPower: 12.4, hp: 196, mp: 82, atk: 23,
    attackRange: 4.0, attackColor: 0xffd08a, attackDuration: 0.52,
    trait: '降龙十八掌 · 刚猛无俦，以一敌众',
    colors: { robe: 0x7a4c33, trim: 0xd0b279, skin: 0xd9ae86, hair: 0x1d1916 },
    skills: [
      { name: '亢龙有悔', glyph: '龙', cd: 4.2, mp: 15, hint: '掌风成环，震退周身敌人' },
      { name: '打狗棒法', glyph: '棒', cd: 10, mp: 38, hint: '棒影如山，大范围击晕来敌' },
    ],
    ultimate: { name: '降龙十八掌 · 龙战于野', glyph: '掌', cost: 100, hint: '掌力摧城，震荡并碾压全场' },
  },
  {
    id: 'huangrong', name: '黄蓉', glyph: '黄', title: '桃花岛 · 奇门',
    style: 'shadow', weapon: 'flute', runSpeed: 10.2, jumpPower: 11, hp: 136, mp: 132, atk: 16,
    attackRange: 3.1, attackColor: 0xf3c9e8, attackDuration: 0.34,
    trait: '玉箫剑法 · 身法如影，奇门多变',
    colors: { robe: 0x9b5b78, trim: 0xe8d6b0, skin: 0xf0d3b5, hair: 0x241d22 },
    skills: [
      { name: '落英神剑掌', glyph: '英', cd: 2.8, mp: 12, hint: '落英纷飞，数道剑气追踪敌人' },
      { name: '玉箫剑法', glyph: '箫', cd: 7.5, mp: 30, hint: '箫影穿花，化作残影连斩' },
    ],
    ultimate: { name: '桃花岛 · 落英缤纷', glyph: '桃', cost: 100, hint: '漫天桃花十二连击，身形不灭' },
  },
];

export function createHeroRigs(scene) {
  return HEROES.map(def => {
    const rig = createHumanoid({ ...def, scale: 1 });
    scene.add(rig.group);
    rig.group.visible = false;
    return rig;
  });
}

const ENEMY_TYPES = {
  bandit: { name: '白驼山弟子', hp: 60, atk: 9, speed: 3.1, aggro: 17, xp: 22, coin: 12,
    colors: { robe: 0x5c6b3f, trim: 0xb0a173, skin: 0xd9b08c, hair: 0x1c1815 }, weapon: 'saber', scale: 0.96 },
  monk: { name: '狂僧 · 鸠摩智', hp: 95, atk: 12, speed: 3.4, aggro: 20, xp: 35, coin: 20,
    colors: { robe: 0x9a6a35, trim: 0xd0b06b, skin: 0xdcb18d, hair: 0x2a211b }, weapon: 'staff', style: 'brute', scale: 1.05 },
  boss: { name: '西毒 · 欧阳锋', hp: 360, atk: 18, speed: 3.6, aggro: 26, xp: 180, coin: 120,
    colors: { robe: 0x4a2630, trim: 0xc9a35a, skin: 0xd6a97f, hair: 0x181412, weapon: 0x4d6b3a }, weapon: 'staff', style: 'brute', scale: 1.35 },
  rogue: { name: '桃花岛弃徒', hp: 115, atk: 12, speed: 3.6, aggro: 18, xp: 55, coin: 28,
    colors: { robe: 0x8b4e6b, trim: 0xd8c0d8, skin: 0xe1bc9c, hair: 0x1e1c26 }, weapon: 'saber', style: 'shadow', scale: 1 },
  elite: { name: '梅超风 · 九阴白骨爪', hp: 240, atk: 16, speed: 4.1, aggro: 24, xp: 140, coin: 90,
    colors: { robe: 0x6b3b57, trim: 0xe0c9a0, skin: 0xe8c4a2, hair: 0xdcd5c8 }, weapon: 'claw', style: 'shadow', scale: 1.12 },
};

function healthBar(color = 0xd9564a) {
  const g = new THREE.Group();
  const mk = (c, w, h, y) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: c, depthTest: false }));
    s.scale.set(w, h, 1); s.position.y = y; g.add(s); return s;
  };
  const bg = mk(0x17201b, 2.1, 0.24, 0);
  const fg = mk(color, 2.0, 0.17, 0);
  return { group: g, fg, bg };
}

export function createEnemy(scene, spot) {
  const def = ENEMY_TYPES[spot.type] || ENEMY_TYPES.bandit;
  const rig = createHumanoid({ ...def, style: def.style || 'common' });
  const y = terrainHeight(spot.x, spot.z);
  rig.group.position.set(spot.x, y, spot.z);
  scene.add(rig.group);
  const bar = healthBar(spot.type === 'boss' ? 0xe8b24a : 0xd9564a);
  bar.group.position.y = 3.15;
  rig.group.add(bar.group);
  const label = textSprite(def.name, { size: 38, width: 560 });
  label.scale.set(3.8, 0.7, 1);
  label.position.y = 3.75;
  rig.group.add(label);
  let aura = null;
  if (spot.type === 'boss' || spot.type === 'elite') {
    aura = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.09, 6, 28),
      new THREE.MeshBasicMaterial({ color: spot.type === 'boss' ? 0xff5b3c : 0xd19cff, transparent: true, opacity: 0.75 })
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.2;
    aura.visible = false;
    rig.group.add(aura);
  }

  const e = {
    id: spot.id, type: spot.type, name: def.name, rig, bar, label, aura,
    x: spot.x, z: spot.z, homeX: spot.x, homeZ: spot.z,
    hp: def.hp, maxHp: def.hp, atk: def.atk, speed: def.speed, aggro: def.aggro,
    xp: def.xp, coin: def.coin, radius: 0.9 * (def.scale || 1),
    alive: true, enraged: false, attacking: 0, cooldown: 0, hurt: 0, deadT: 0,
    takeDamage(dmg, srcX, srcZ) {
      if (!this.alive) return 0;
      const actual = Math.max(1, Math.round(dmg));
      this.hp -= actual; this.hurt = 0.28;
      const dx = this.x - srcX, dz = this.z - srcZ;
      const d = Math.hypot(dx, dz) || 1;
      this.x += dx / d * 0.5; this.z += dz / d * 0.5;
      this.bar.fg.scale.x = 2.0 * clamp(this.hp / this.maxHp, 0, 1);
      if (this.hp <= 0) { this.alive = false; this.deadT = 0; }
      return actual;
    },
    update(dt, t, player, game) {
      if (!this.alive) {
        this.deadT += dt;
        this.rig.update({ mode: 'dead' }, t, dt);
        this.bar.group.visible = false;
        this.label.visible = this.deadT < 1.2;
        if (this.deadT > 2.6) this.rig.group.visible = false;
        return;
      }
      if (this.aura && this.aura.visible) {
        this.aura.rotation.z = t * 1.3;
        this.aura.material.opacity = 0.55 + Math.sin(t * 4.5) * 0.22;
      }
      const pdx = player.x - this.x, pdz = player.z - this.z;
      const pd = Math.hypot(pdx, pdz);
      let moving = false;
      this.cooldown -= dt;
      this.hurt -= dt;
      if (this.hurt > 0) {
        this.rig.update({ mode: 'hurt', hurtPhase: 1 - this.hurt / 0.28 }, t, dt);
      } else if (pd < this.aggro || (Math.hypot(this.x - this.homeX, this.z - this.homeZ) > 8 && pd < 26)) {
        this.rig.setFacing(Math.atan2(pdx, pdz), dt);
        if (pd > 2.1) {
          const step = this.speed * dt;
          this.x += pdx / pd * step; this.z += pdz / pd * step;
          moving = true;
        } else if (this.cooldown <= 0) {
          this.attacking = 0.42; this.cooldown = 1.45;
          game.enemyAttack(this);
        }
      } else {
        const hdx = this.homeX - this.x, hdz = this.homeZ - this.z;
        const hd = Math.hypot(hdx, hdz);
        if (hd > 1.5) {
          this.x += hdx / hd * this.speed * 0.5 * dt;
          this.z += hdz / hd * this.speed * 0.5 * dt;
          this.rig.setFacing(Math.atan2(hdx, hdz), dt);
          moving = true;
        } else this.rig.update({ mode: 'idle' }, t, dt);
      }
      if (this.attacking > 0) {
        this.attacking -= dt;
        this.rig.update({ mode: 'attack', attackPhase: 1 - this.attacking / 0.42 }, t, dt);
      } else if (moving) {
        this.rig.update({ mode: 'run', speed: this.speed, runSpeed: this.speed }, t, dt);
      }
      const gy = terrainHeight(this.x, this.z);
      this.rig.group.position.set(this.x, gy, this.z);
      this.bar.fg.scale.x = 2.0 * clamp(this.hp / this.maxHp, 0, 1);
      this.bar.group.lookAt(game.camera.position);
    },
  };
  return e;
}

export function createNpc(scene, spot) {
  const cfg = {
    name: spot.name,
    colors: {
      robe: spot.color, trim: 0xe0d2aa,
      skin: 0xe3bd99, hair: spot.id === 'master' ? 0xd7d5cc : 0x27211d,
    },
    weapon: 'none', bun: spot.id !== 'master',
  };
  const rig = createHumanoid({ ...cfg, style: 'common' });
  rig.group.position.set(spot.x, terrainHeight(spot.x, spot.z), spot.z);
  rig.setFacing(Math.PI, 1, true);
  scene.add(rig.group);
  const label = textSprite(spot.name, { size: 40 });
  label.position.y = 3.15; rig.group.add(label);
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xf2cf72, depthTest: false }));
  marker.scale.set(0.35, 0.35, 1); marker.position.y = 3.75; rig.group.add(marker);
  return {
    id: spot.id, name: spot.name, title: spot.title, glyph: spot.glyph,
    x: spot.x, z: spot.z, rig, label, marker,
    update(t, active) {
      rig.update({ mode: 'idle' }, t + spot.x, 0.016);
      marker.visible = active;
      marker.position.y = 3.75 + Math.sin(t * 3) * 0.12;
    },
  };
}

export function createHerb(scene, spot) {
  const g = new THREE.Group();
  const stem = mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.85, 5), lam(0x4b7d45), g, 0, 0.42, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const leaf = mesh(new THREE.SphereGeometry(0.28, 7, 5), lam(0x8fd47d, { emissive: 0x2f7a35, emissiveIntensity: 0.45 }), g,
      Math.cos(a) * 0.28, 0.78 + Math.sin(a * 2) * 0.08, Math.sin(a) * 0.28);
    leaf.scale.set(1, 0.32, 0.6); leaf.rotation.y = a;
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xa7f0a0, transparent: true, opacity: 0.5, depthTest: false }));
  glow.scale.set(1.5, 1.5, 1); glow.position.y = 0.8; g.add(glow);
  g.position.set(spot.x, terrainHeight(spot.x, spot.z), spot.z);
  scene.add(g);
  return {
    id: spot.id, x: spot.x, z: spot.z, group: g, collected: false,
    update(t) {
      if (this.collected) return;
      g.rotation.y = t * 0.5;
      g.position.y = terrainHeight(spot.x, spot.z) + 0.1 + Math.sin(t * 2 + spot.x) * 0.1;
      glow.material.opacity = 0.35 + Math.sin(t * 3) * 0.15;
    },
  };
}

export function createChest(scene, spot) {
  const rare = spot.tier === 'rare';
  const g = new THREE.Group();
  const wood = lam(rare ? 0x6b4326 : 0x7a5a38);
  const metal = lam(rare ? 0xd8b45c : 0x9aa2a0, { emissive: rare ? 0x5a4118 : 0x1b2426, emissiveIntensity: 0.4 });
  // 箱体与包角
  mesh(new THREE.BoxGeometry(1.4, 0.85, 1.05), wood, g, 0, 0.45, 0);
  for (const y of [0.08, 0.82]) mesh(new THREE.BoxGeometry(1.46, 0.09, 1.11), metal, g, 0, y, 0);
  for (const x of [-0.66, 0.66]) mesh(new THREE.BoxGeometry(0.09, 0.9, 1.12), metal, g, x, 0.45, 0);
  // 可掀开的箱盖（以后沿为轴）
  const lid = new THREE.Group(); lid.position.set(0, 0.88, -0.52); g.add(lid);
  mesh(new THREE.BoxGeometry(1.46, 0.22, 1.12), wood, lid, 0, 0.1, 0.52);
  mesh(new THREE.BoxGeometry(1.5, 0.08, 1.16), metal, lid, 0, 0.22, 0.52);
  const lock = mesh(new THREE.BoxGeometry(0.24, 0.3, 0.1), metal, g, 0, 0.6, 0.58);
  // 光晕：提示可开启
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    color: rare ? 0xffd98a : 0xa8e6c0, transparent: true, opacity: 0.55, depthTest: false,
  }));
  glow.scale.set(rare ? 2.8 : 2.2, rare ? 2.8 : 2.2, 1); glow.position.y = 0.9; g.add(glow);
  g.position.set(spot.x, terrainHeight(spot.x, spot.z), spot.z);
  scene.add(g);
  return {
    id: spot.id, x: spot.x, z: spot.z, tier: spot.tier, group: g, opened: false, glow,
    open() {
      if (this.opened) return;
      this.opened = true;
      lid.rotation.x = -1.25; lock.visible = false; glow.visible = false;
    },
    update(t) {
      if (this.opened) return;
      g.position.y = terrainHeight(spot.x, spot.z) + 0.06 + Math.sin(t * 2 + spot.x) * 0.07;
      glow.material.opacity = 0.4 + Math.sin(t * 3 + spot.z) * 0.18;
    },
  };
}

export function createQuestMarker(scene, x, z, color = 0xf2cf72) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.07, 6, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }));
  ring.rotation.x = -Math.PI / 2; g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.55, 7, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 3.5; g.add(beam);
  g.position.set(x, terrainHeight(x, z) + 0.12, z);
  scene.add(g);
  return {
    group: g, x, z,
    update(t) {
      ring.rotation.z = t * 0.6;
      beam.material.opacity = 0.16 + Math.sin(t * 2.5) * 0.07;
    },
    dispose() { scene.remove(g); },
  };
}
