import * as THREE from 'three';
import {
  WORLD_SIZE, WORLD_HALF, LOCATIONS, NPC_SPOTS, HERB_SPOTS,
  terrainHeight, riverZ, rand, lerp, smoothstep,
} from './config.js';

export const BRIDGE = { x: 0, z0: 8, z1: 37, y: 0.62, halfWidth: 3.4 };

export function groundHeight(x, z) {
  if (Math.abs(x - BRIDGE.x) < BRIDGE.halfWidth && z > BRIDGE.z0 && z < BRIDGE.z1) return BRIDGE.y;
  return terrainHeight(x, z);
}

/* 材质按颜色+参数缓存复用：同色物件共享材质，减少 GPU 状态切换与显存占用 */
const matCache = new Map();
function mat(color, extra = {}) {
  const col = (color && color.isColor) ? color.getHex() : color;
  const key = `${col}|${JSON.stringify(extra)}`;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: col, ...extra }); matCache.set(key, m); }
  return m;
}
/* 盒体几何按尺寸缓存 */
const boxGeoCache = new Map();
function boxGeo(w, h, d) {
  const key = `${w}x${h}x${d}`;
  let g = boxGeoCache.get(key);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); boxGeoCache.set(key, g); }
  return g;
}
const WOOD = 0x5b4430, DARK_WOOD = 0x3a2b1f, ROOF = 0x4a5f5a, PAPER = 0xe8dcc0;

function box(w, h, d, color, x, y, z, parent, extra = {}) {
  const m = new THREE.Mesh(boxGeo(w, h, d), mat(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

function roof(w, d, h, color, x, y, z, parent) {
  const hw = w / 2, hd = d / 2, lift = h * 0.2;
  const A = [-hw * 0.22, h, 0], B = [hw * 0.22, h, 0];
  const FL = [-hw, lift, hd], FM = [0, 0, hd + 0.12], FR = [hw, lift, hd];
  const BL = [-hw, lift, -hd], BM = [0, 0, -hd - 0.12], BR = [hw, lift, -hd];
  const tris = [
    A, FL, FM, A, FM, B, B, FM, FR,
    A, BM, BL, A, B, BM, B, BR, BM,
    A, BL, FL, B, FR, BR,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, flatShading: true }));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  // 屋脊与檐口
  const ridge = box(hw * 0.6 + 0.3, 0.22, 0.34, 0x2f3b38, x, y + h + 0.04, z, parent);
  ridge.castShadow = true;
  for (const s of [-1, 1]) {
    const eave = box(w + 0.2, 0.14, 0.2, 0x2f3b38, x, y + lift * 0.45, z + s * (hd + 0.1), parent);
    eave.rotation.x = s * 0.08;
  }
  return m;
}

function lantern(x, y, z, parent, withLight = false) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.6, 6), mat(DARK_WOOD));
  post.position.y = 1.3; g.add(post);
  const arm = box(0.9, 0.1, 0.1, DARK_WOOD, 0.35, 2.5, 0, g);
  arm.rotation.z = -0.12;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mat(0xffc266, { emissive: 0xd8792c, emissiveIntensity: 0.8 }));
  lamp.position.set(0.72, 2.28, 0); lamp.scale.y = 1.25; g.add(lamp);
  if (withLight) {
    const l = new THREE.PointLight(0xffb45e, 1.1, 16, 2);
    l.position.set(0.72, 2.28, 0); g.add(l);
  }
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function house(scene, colliders, x, z, w, d, h, rot = 0, roofColor = ROOF) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  box(w, h, d, 0xd8c9a8, 0, h / 2, 0, g);
  box(w + 0.4, 0.22, d + 0.4, WOOD, 0, 0.11, 0, g);
  // 木柱
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0.3, h + 0.1, 0.3, DARK_WOOD, sx * (w / 2 - 0.1), (h + 0.1) / 2, sz * (d / 2 - 0.1), g);
  }
  // 门与窗
  box(1.8, 2.8, 0.12, DARK_WOOD, 0, 1.4, d / 2 + 0.06, g);
  for (const sx of [-1, 1]) {
    box(1.5, 0.9, 0.12, PAPER, sx * w * 0.3, 2.1, d / 2 + 0.07, g);
    for (let k = -1; k <= 1; k++) box(0.06, 0.92, 0.16, DARK_WOOD, sx * w * 0.3 + k * 0.48, 2.1, d / 2 + 0.14, g);
    box(1.58, 0.07, 0.16, DARK_WOOD, sx * w * 0.3, 2.1, d / 2 + 0.14, g);
    box(1.58, 0.07, 0.16, DARK_WOOD, sx * w * 0.3, 2.52, d / 2 + 0.14, g);
    // 屋檐斗拱
    box(0.24, 0.4, 0.8, WOOD, sx * (w / 2 - 0.3), h - 0.15, 0, g);
  }
  box(0.11, 0.11, 0.08, 0xc9a65c, 0.55, 1.4, d / 2 + 0.14, g);
  roof(w + 1.5, d + 1.5, 2.1, roofColor, 0, h, 0, g);
  g.rotation.y = rot; g.position.set(x, y, z);
  scene.add(g);
  colliders.push({ x, z, r: Math.max(w, d) * 0.52 });
  return g;
}

function well(scene, colliders, x, z) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 1.1, 14, 1, true), mat(0x9b9b8c));
  ring.position.y = 0.55; g.add(ring);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.35, 16), mat(0x2d697f, { transparent: true, opacity: 0.85 }));
  water.rotation.x = -Math.PI / 2; water.position.y = 0.82; g.add(water);
  for (const s of [-1, 1]) box(0.15, 2.8, 0.15, WOOD, s * 1.3, 1.4, 0, g);
  box(3.3, 0.18, 0.18, WOOD, 0, 2.75, 0, g);
  roof(3.8, 2, 0.9, 0x6b4f39, 0, 2.8, 0, g);
  g.position.set(x, y, z); scene.add(g);
  colliders.push({ x, z, r: 1.9 });
}

function makePath(scene, points, width = 3.4, color = 0xb6a582) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p.x, terrainHeight(p.x, p.z) + 0.09, p.z)));
  const N = 90;
  const pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    const nx = -tan.z, nz = tan.x;
    pos.push(p.x + nx * width / 2, p.y, p.z + nz * width / 2);
    pos.push(p.x - nx * width / 2, p.y, p.z - nz * width / 2);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide }));
  m.receiveShadow = true;
  scene.add(m);
}

function createTerrain(scene) {
  const seg = 130;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  const cLow = new THREE.Color(0x6f8a5d), cHigh = new THREE.Color(0x788a66);
  const cRock = new THREE.Color(0x8a8878), cSand = new THREE.Color(0xa9a083);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    const c = cLow.clone().lerp(cHigh, smoothstep(-1, 6, y));
    if (y > 5.5) c.lerp(cRock, smoothstep(5.5, 10, y) * 0.7);
    if (Math.abs(z - riverZ(x)) < 13) c.lerp(cSand, (1 - smoothstep(6, 15, Math.abs(z - riverZ(x)))) * 0.55);
    const n = 0.92 + 0.16 * (Math.sin(x * 0.8) * Math.cos(z * 0.7)) * 0.5;
    colors.push(c.r * n, c.g * n, c.b * n);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function createWater(scene) {
  const N = 90, half = 6.2;
  const pos = [], idx = [], base = [];
  for (let i = 0; i <= N; i++) {
    const x = -WORLD_HALF + (i / N) * WORLD_SIZE;
    const z = riverZ(x);
    pos.push(x, -1.52, z - half, x, -1.52, z + half);
    base.push(x, z - half, x, z + half);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
    color: 0x4b95aa, transparent: true, opacity: 0.78, shininess: 110,
    side: THREE.DoubleSide, flatShading: false,
  }));
  scene.add(mesh);
  return (t) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = base[i * 2], bz = base[i * 2 + 1];
      p.setY(i, -1.52 + Math.sin(bx * 0.14 + t * 1.7) * 0.07 + Math.cos(bz * 0.2 + t * 1.2) * 0.05);
    }
    p.needsUpdate = true;
  };
}

function createBridge(scene) {
  const g = new THREE.Group();
  const y = BRIDGE.y;
  for (let i = 0; i < 20; i++) {
    const z = BRIDGE.z0 + (i / 19) * (BRIDGE.z1 - BRIDGE.z0);
    box(7.2, 0.16, 1.25, i % 2 ? 0x7a5c3d : 0x846744, 0, y, z, g);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const z = BRIDGE.z0 + 2 + i * 6;
      box(0.22, 1.3, 0.22, DARK_WOOD, s * 3.4, y + 0.65, z, g);
    }
    box(0.16, 0.16, BRIDGE.z1 - BRIDGE.z0, WOOD, s * 3.4, y + 1.25, (BRIDGE.z0 + BRIDGE.z1) / 2, g);
  }
  scene.add(g);
}

function stoneLantern(scene, x, z) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 0.32, 6), mat(0x8e8d7e));
  base.position.y = 0.16; g.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 1.35, 6), mat(0x9a9989));
  post.position.y = 0.98; g.add(post);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.66, 0.72), mat(0xffd894, { emissive: 0xc58735, emissiveIntensity: 0.7 }));
  lamp.position.y = 1.95; g.add(lamp);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.78, 0.52, 6), mat(0x6f7064));
  cap.position.y = 2.5; g.add(cap);
  g.position.set(x, y, z); scene.add(g);
}

function willow(scene, x, z, s = 1) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 5.2, 7), mat(0x6b5236));
  trunk.position.y = 2.6; g.add(trunk);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(2.7, 10, 7), mat(0x5e9a5c));
  canopy.scale.set(1.3, 0.62, 1.3); canopy.position.y = 5.4; g.add(canopy);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const br = box(0.08, 2.6, 0.08, 0x6ba561, Math.cos(a) * 2.7, 4.5, Math.sin(a) * 2.7, g);
    br.rotation.z = Math.cos(a) * 0.42;
    br.rotation.x = -Math.sin(a) * 0.42;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.2, 5), mat(0x74b46b));
    tip.position.set(Math.cos(a) * 3.5, 3.3, Math.sin(a) * 3.5);
    tip.rotation.x = Math.PI; g.add(tip);
  }
  g.position.set(x, y, z); g.scale.setScalar(s); scene.add(g);
}

/* 金庸地标牌坊与题字 */
function signboard(text, x, y, z, parent, width = 4.2) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2b2018'; ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#d9b76a'; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 500, 116);
  ctx.font = 'bold 74px "Noto Serif SC", serif';
  ctx.fillStyle = '#f3dfa8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  m.position.set(x, y, z); parent.add(m); return m;
}

function archway(scene, x, z, text, color = 0x7a4234) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  for (const s of [-1, 1]) {
    box(0.5, 5.2, 0.5, color, s * 3.2, 2.6, 0, g);
    box(0.8, 0.4, 0.8, 0x9a9280, s * 3.2, 0.2, 0, g);
  }
  box(7.6, 0.55, 0.7, color, 0, 4.5, 0, g);
  box(8.2, 0.3, 1.0, 0x2f3b38, 0, 5.0, 0, g);
  roof(8.6, 2.4, 1.1, 0x4a5f5a, 0, 5.1, 0, g);
  signboard(text, 0, 4.5, 0.42, g, 3.2);
  g.position.set(x, y, z); scene.add(g); return g;
}

/* 桃花树：桃花岛的标志性植被 */
function peachTree(scene, x, z, s = 1) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 3.6, 7), mat(0x6b4f3a));
  trunk.position.y = 1.8; g.add(trunk);
  const colors = [0xe89ab6, 0xf2b8cc, 0xdc86a8];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), mat(colors[i % 3]));
    canopy.position.set(Math.cos(a) * 1.1, 3.6 + Math.sin(i) * 0.4, Math.sin(a) * 1.1);
    canopy.scale.set(1.1, 0.8, 1.1); g.add(canopy);
  }
  g.position.set(x, y, z); g.scale.setScalar(s); scene.add(g);
}

/* 远景群山：强化江湖山川的气势 */
function createMountains(scene) {
  const rng = rand(4477);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const r = 150 + rng() * 25;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 26 + rng() * 24;
    const m = new THREE.Mesh(new THREE.ConeGeometry(16 + rng() * 10, h, 5), mat(0x7d8b86, { flatShading: true }));
    m.position.set(x, h / 2 - 4, z); m.rotation.y = rng() * 6.28; scene.add(m);
  }
}

function flowerPatch(scene, cx, cz, count, color, rng) {
  const inst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.16, 5, 4),
    mat(color, { emissive: color, emissiveIntensity: 0.12 }), count
  );
  const d = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = cx + (rng() - 0.5) * 20, z = cz + (rng() - 0.5) * 20;
    d.position.set(x, terrainHeight(x, z) + 0.12, z);
    d.rotation.set(0, rng() * 6.28, 0);
    d.scale.setScalar(0.6 + rng() * 0.9);
    d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
  }
  inst.instanceMatrix.needsUpdate = true; scene.add(inst);
}

function cart(scene, x, z, rot = 0) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  box(3, 1.1, 1.8, WOOD, 0, 1.15, 0, g);
  box(3.2, 0.12, 2, DARK_WOOD, 0, 1.75, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.13, 6, 14), mat(DARK_WOOD));
    wheel.position.set(sx * 1.05, 0.72, sz * 1.0); g.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.16, 6), mat(0x8a744e));
    hub.rotation.x = Math.PI / 2; hub.position.copy(wheel.position); g.add(hub);
  }
  box(2.4, 0.12, 0.12, WOOD, 2.2, 0.85, -0.6, g);
  box(2.4, 0.12, 0.12, WOOD, 2.2, 0.85, 0.6, g);
  g.position.set(x, y, z); g.rotation.y = rot; scene.add(g);
}

function crate(scene, x, z, s = 1) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  box(1.2 * s, 1.2 * s, 1.2 * s, 0x8a6a43, 0, 0.6 * s, 0, g);
  for (const sy of [-1, 1]) box(1.26 * s, 0.1 * s, 1.26 * s, DARK_WOOD, 0, (0.6 + sy * 0.45) * s, 0, g);
  g.position.set(x, y, z); g.rotation.y = x * 0.3; scene.add(g);
}

function pavilion(scene, colliders, x, z) {
  const g = new THREE.Group();
  const y = terrainHeight(x, z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.6, 0.6, 12), mat(0xa8a293));
  base.position.y = 0.3; g.add(base);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = Math.cos(a) * 4.6, pz = Math.sin(a) * 4.6;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.6, 8), mat(0x7a4234));
    pillar.position.set(px, 2.7, pz); g.add(pillar);
    const rail = box(9.1, 0.16, 0.16, 0x9c6b4a, 0, 1.5, pz, g);
    rail.rotation.y = -a;
  }
  roof(14, 14, 3.2, 0x4e6f68, 0, 5, 0, g);
  const seat = box(3, 0.3, 1.2, WOOD, 0, 0.75, 0, g);
  g.position.set(x, y, z); scene.add(g);
  colliders.push({ x, z, r: 5.8 });
}

function createValley(scene, colliders) {
  const V = LOCATIONS.valley;
  archway(scene, V.x + 12, V.z - 16, '桃花岛', 0x8b5b70);
  for (const [dx, dz, s] of [[-18, -8, 1.05], [-14, 10, 0.95], [18, 12, 1.1], [8, -14, 0.9], [-21, 2, 1]]) {
    peachTree(scene, V.x + dx, V.z + dz, s);
  }
  pavilion(scene, colliders, V.x, V.z);
  // 琴娘石台
  const px = 54, pz = 52;
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.3, 0.35, 12), mat(0xb5ab96));
  stage.position.set(px, terrainHeight(px, pz) + 0.18, pz); scene.add(stage);
  // 荷塘
  const pond = new THREE.Mesh(new THREE.CircleGeometry(7, 24), mat(0x3f8490, { transparent: true, opacity: 0.82, side: THREE.DoubleSide }));
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(V.x + 9, terrainHeight(V.x + 9, V.z - 4) + 0.08, V.z - 4);
  pond.scale.z = 0.65; scene.add(pond);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const lx = V.x + 9 + Math.cos(a) * 5.2, lz = V.z - 4 + Math.sin(a) * 3.2;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.55 + (i % 3) * 0.12, 8), mat(0x57955c, { side: THREE.DoubleSide }));
    pad.rotation.x = -Math.PI / 2; pad.position.set(lx, terrainHeight(V.x + 9, V.z - 4) + 0.12, lz); scene.add(pad);
  }
  const rng = rand(7721);
  flowerPatch(scene, V.x, V.z, 220, 0xe6a5bd, rng);
  flowerPatch(scene, V.x - 12, V.z + 8, 140, 0xf0d98a, rng);
  willow(scene, V.x - 11, V.z - 6, 1.05);
  willow(scene, V.x + 12, V.z + 8, 0.95);
  willow(scene, V.x - 4, V.z + 13, 0.9);
  stoneLantern(scene, V.x - 7, V.z + 6);
  stoneLantern(scene, V.x + 7, V.z + 6);
}

function createVillage(scene, colliders) {
  const V = LOCATIONS.village;
  archway(scene, V.x + 8, V.z + 6, '牛家村');
  house(scene, colliders, -12, -13, 13, 10, 5, 0, 0x546a5d);   // 村长家
  house(scene, colliders, 15, 8, 11, 9, 4.3, -0.4, 0x6a5546);
  house(scene, colliders, -17, 12, 10, 8, 4.1, 0.5, 0x5c6653);
  house(scene, colliders, 12, -20, 9, 7, 4, 0.2, 0x6b5849);
  house(scene, colliders, -23, -6, 8, 7, 3.8, -0.3, 0x5d6455);
  well(scene, colliders, 3, 5);
  lantern(-6, terrainHeight(-6, -2), -2, scene, true);
  lantern(8, terrainHeight(8, -4), -4, scene);
  // 练武桩
  const dummy = new THREE.Group();
  box(0.6, 3.2, 0.6, WOOD, 0, 1.6, 0, dummy);
  box(2.4, 0.35, 0.35, WOOD, 0, 2.3, 0, dummy);
  const y = terrainHeight(20, -10); dummy.position.set(20, y, -10); scene.add(dummy);
  colliders.push({ x: 20, z: -10, r: 1 });
  // 旗杆
  for (const [x, z] of [[-8, 4], [10, 2]]) {
    const gy = terrainHeight(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 7, 6), mat(DARK_WOOD));
    pole.position.set(x, gy + 3.5, z); scene.add(pole);
    const flag = box(2.2, 1.3, 0.06, 0x9b4238, x + 1.1, gy + 5.7, z, scene);
    flag.userData.flag = true;
  }
  stoneLantern(scene, -3, -4);
  stoneLantern(scene, 18, -3);
  cart(scene, 25, 3, 0.45);
  crate(scene, 22, 6, 1);
  crate(scene, 23.4, 5.2, 0.8);
  willow(scene, -30, 2, 1.1);
  willow(scene, 30, 14, 0.95);
  const rng = rand(3341);
  flowerPatch(scene, 6, 14, 110, 0xd8a0b6, rng);
  flowerPatch(scene, -20, 22, 90, 0xf0e0a0, rng);
}

function createCamp(scene, colliders) {
  const C = LOCATIONS.camp;
  const baseY = terrainHeight(C.x, C.z);
  // 木栅栏
  const count = 34;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (a > Math.PI * 0.72 && a < Math.PI * 1.12) continue; // 朝向村落的入口
    const x = C.x + Math.cos(a) * 21, z = C.z + Math.sin(a) * 21;
    const y = terrainHeight(x, z);
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 3.4 + Math.sin(i) * 0.3, 6), mat(0x4f3b2a));
    log.position.set(x, y + 1.7, z); log.rotation.z = 0.05 * Math.sin(i); scene.add(log);
    colliders.push({ x, z, r: 0.6 });
  }
  // 营火
  const fire = new THREE.Group();
  const stones = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.3, 6, 12), mat(0x6a6a60));
  stones.rotation.x = -Math.PI / 2; fire.add(stones);
  for (let i = 0; i < 5; i++) {
    const log = box(1.8, 0.22, 0.22, 0x4a3322, 0, 0.2, 0, fire);
    log.rotation.y = (i / 5) * Math.PI;
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 7), new THREE.MeshBasicMaterial({ color: 0xff9a3c }));
  flame.position.y = 1; fire.add(flame);
  const light = new THREE.PointLight(0xff7b33, 2.2, 26, 2); light.position.y = 1.6; fire.add(light);
  fire.position.set(C.x, baseY, C.z); scene.add(fire);
  fire.userData.flame = flame;
  // 哨塔
  const tw = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.45, 7, 0.45, WOOD, sx * 2, 3.5, sz * 2, tw);
  box(6, 0.4, 6, 0x6d5438, 0, 7, 0, tw);
  roof(7, 7, 2, 0x5b4032, 0, 7.2, 0, tw);
  const tx = C.x - 12, tz = C.z - 12;
  tw.position.set(tx, terrainHeight(tx, tz), tz); scene.add(tw);
  colliders.push({ x: tx, z: tz, r: 3 });
  // 帐篷
  for (const [dx, dz] of [[9, -5], [-4, 9], [12, 8]]) {
    const x = C.x + dx, z = C.z + dz;
    const tent = new THREE.Mesh(new THREE.ConeGeometry(3, 3.4, 4), mat(0x6d5b46));
    tent.rotation.y = Math.PI / 4; tent.scale.z = 0.8;
    tent.position.set(x, terrainHeight(x, z) + 1.7, z); scene.add(tent);
    colliders.push({ x, z, r: 2.4 });
  }
  // 寨门牌匾
  const gate = new THREE.Group();
  box(0.5, 6, 0.5, DARK_WOOD, -3, 3, 0, gate);
  box(0.5, 6, 0.5, DARK_WOOD, 3, 3, 0, gate);
  box(7, 1.2, 0.4, 0x4a6b3a, 0, 5.7, 0, gate);
  signboard('白驼山', 0, 5.7, 0.24, gate, 4.4);
  roof(8, 3, 1.4, 0x3b4a30, 0, 6.2, 0, gate);
  const gx = C.x - 20 * Math.cos(Math.PI * 0.9), gz = C.z - 20 * Math.sin(Math.PI * 0.9);
  gate.position.set(gx, terrainHeight(gx, gz), gz); gate.rotation.y = -Math.PI * 0.42; scene.add(gate);
  // 兵器架、木箱与血色旗幡
  for (const [dx, dz] of [[-8, 3], [6, -8]]) {
    const x = C.x + dx, z = C.z + dz;
    const rack = new THREE.Group();
    box(4, 0.2, 0.5, WOOD, 0, 1.5, 0, rack);
    for (const sx of [-1, 1]) box(0.2, 1.5, 0.2, DARK_WOOD, sx * 1.8, 0.75, 0, rack);
    for (let i = -1; i <= 1; i++) {
      const blade = box(0.07, 1.9, 0.03, 0x9aa1a2, i * 0.9, 2.4, 0, rack);
      blade.rotation.z = i * 0.16;
    }
    rack.position.set(x, terrainHeight(x, z), z); scene.add(rack);
  }
  crate(scene, C.x + 5, C.z + 3, 1.1);
  crate(scene, C.x + 6.3, C.z + 3.6, 0.85);
  crate(scene, C.x - 6, C.z - 4, 1);
  for (const [dx, dz] of [[-15, 8], [14, -10]]) {
    const x = C.x + dx, z = C.z + dz;
    const gy = terrainHeight(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 8, 6), mat(DARK_WOOD));
    pole.position.set(x, gy + 4, z); scene.add(pole);
    box(2.4, 2.4, 0.06, 0x4f7a3c, x + 1.2, gy + 5.8, z, scene);
  }
  return fire;
}

function createTower(scene, colliders) {
  const T = LOCATIONS.tower;
  archway(scene, T.x + 10, T.z - 16, '少林寺', 0x7a3b30);
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(12, 13.5, 1.2, 12), mat(0xa8a293));
  base.position.y = 0.6; g.add(base);
  for (let tier = 0; tier < 3; tier++) {
    const s = 1 - tier * 0.22;
    const h = 5.2 * s;
    const y = 1.2 + (tier === 0 ? 0 : [0, 5.4, 9.6][tier - 1]);
    box(11 * s, h, 11 * s, 0xd6c8a6, 0, y + h / 2, 0, g);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.35, h, 0.35, 0x6e3b30, sx * 5 * s, y + h / 2, sz * 5 * s, g);
    roof(14 * s, 14 * s, 2.6 * s, 0x3f5c5c, 0, y + h, 0, g);
  }
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2, 8), mat(0xd9b76a, { emissive: 0x6a4d18, emissiveIntensity: 0.3 }));
  finial.position.y = 18.6; g.add(finial);
  g.position.set(T.x, terrainHeight(T.x, T.z), T.z); scene.add(g);
  colliders.push({ x: T.x, z: T.z, r: 9 });
  // 石阶与灯笼
  for (const [dx, dz] of [[-10, 6], [10, 6]]) {
    const x = T.x + dx, z = T.z + dz;
    lantern(x, terrainHeight(x, z), z, scene, true);
  }
}

function createNature(scene, colliders) {
  const rng = rand(20261214);
  const pinePos = [], bambooPos = [], rockPos = [];
  const tooClose = (x, z, min) => {
    for (const L of Object.values(LOCATIONS)) if (Math.hypot(x - L.x, z - L.z) < L.r + min) return true;
    for (const n of NPC_SPOTS) if (Math.hypot(x - n.x, z - n.z) < 7) return true;
    for (const h of HERB_SPOTS) if (Math.hypot(x - h.x, z - h.z) < 5) return true;
    if (Math.abs(z - riverZ(x)) < 10) return true;
    if (Math.abs(x) < 4 && z > 6 && z < 39) return true;
    return false;
  };
  for (let i = 0; i < 155 && pinePos.length < 62; i++) {
    const x = (rng() - 0.5) * 230, z = (rng() - 0.5) * 230;
    if (tooClose(x, z, 4)) continue;
    pinePos.push({ x, z, s: 0.8 + rng() * 0.7, r: rng() * 6.28 });
    colliders.push({ x, z, r: 1.1 });
  }
  for (let i = 0; i < 220 && bambooPos.length < 110; i++) {
    const x = (rng() - 0.5) * 230, z = (rng() - 0.5) * 230;
    if (tooClose(x, z, 2)) continue;
    bambooPos.push({ x, z, s: 0.7 + rng() * 0.8, r: rng() * 6.28 });
  }
  for (let i = 0; i < 160 && rockPos.length < 48; i++) {
    const x = (rng() - 0.5) * 240, z = (rng() - 0.5) * 240;
    if (tooClose(x, z, 1)) continue;
    rockPos.push({ x, z, s: 0.5 + rng() * 1.4, r: rng() * 6.28 });
    colliders.push({ x, z, r: 0.8 * 0.5 + 0.4 });
  }

  const dummy = new THREE.Object3D();
  // 松树
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 4, 6), mat(0x5b4630), pinePos.length);
  const leafGeo = new THREE.ConeGeometry(2.5, 3.4, 7);
  const leaves = [0, 1, 2].map(() => new THREE.InstancedMesh(leafGeo, mat(0x3e6b4c), pinePos.length));
  pinePos.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z);
    dummy.position.set(p.x, y + 2 * p.s, p.z); dummy.rotation.set(0, p.r, 0); dummy.scale.setScalar(p.s);
    dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
    leaves.forEach((lm, k) => {
      dummy.position.set(p.x, y + (3.1 + k * 1.25) * p.s, p.z);
      dummy.rotation.set(0, p.r + k * 0.5, 0);
      dummy.scale.setScalar(p.s * (1 - k * 0.19));
      dummy.updateMatrix(); lm.setMatrixAt(i, dummy.matrix);
    });
  });
  trunk.instanceMatrix.needsUpdate = true; scene.add(trunk);
  leaves.forEach(l => { l.instanceMatrix.needsUpdate = true; l.castShadow = true; scene.add(l); });

  // 山野桃林
  const peachSpots = [];
  for (let i = 0; i < 90 && peachSpots.length < 14; i++) {
    const x = (rng() - 0.5) * 220, z = (rng() - 0.5) * 220;
    if (tooClose(x, z, 6)) continue;
    peachSpots.push({ x, z, s: 0.7 + rng() * 0.5 });
  }
  peachSpots.forEach(p => peachTree(scene, p.x, p.z, p.s));

  // 竹林
  const stalk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.17, 8, 5), mat(0x6f9a53), bambooPos.length);
  const blade = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 2.6, 5), mat(0x4e7d43), bambooPos.length);
  bambooPos.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z);
    dummy.position.set(p.x, y + 4 * p.s, p.z); dummy.rotation.set(0, p.r, 0); dummy.scale.setScalar(p.s);
    dummy.updateMatrix(); stalk.setMatrixAt(i, dummy.matrix);
    dummy.position.set(p.x, y + 8 * p.s, p.z);
    dummy.rotation.set(0, p.r, 0.2); dummy.scale.setScalar(p.s);
    dummy.updateMatrix(); blade.setMatrixAt(i, dummy.matrix);
  });
  stalk.instanceMatrix.needsUpdate = true; blade.instanceMatrix.needsUpdate = true;
  scene.add(stalk, blade);

  // 山石
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat(0x8b8b7d), rockPos.length);
  rockPos.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z);
    dummy.position.set(p.x, y + 0.45 * p.s, p.z);
    dummy.rotation.set(p.r * 0.3, p.r, p.r * 0.2);
    dummy.scale.set(p.s, p.s * 0.6, p.s * 0.85);
    dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix);
  });
  rocks.instanceMatrix.needsUpdate = true; scene.add(rocks);

  // 草丛
  const grassCount = 1400;
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(0.18, 0.75, 4), mat(0x87a86a), grassCount);
  for (let i = 0; i < grassCount; i++) {
    const x = (rng() - 0.5) * 244, z = (rng() - 0.5) * 244;
    if (Math.abs(z - riverZ(x)) < 6) { dummy.scale.setScalar(0.001); }
    else dummy.scale.setScalar(0.6 + rng() * 0.8);
    dummy.position.set(x, terrainHeight(x, z) + 0.3, z);
    dummy.rotation.set(0, rng() * 6.28, 0);
    dummy.updateMatrix(); grass.setMatrixAt(i, dummy.matrix);
  }
  grass.instanceMatrix.needsUpdate = true; scene.add(grass);
}

function createPetals(scene) {
  const rng = rand(9182);
  const count = 320;
  const base = [], phase = [], speed = [];
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const inValley = i % 3 === 0;
    const cx = inValley ? LOCATIONS.valley.x : LOCATIONS.village.x;
    const cz = inValley ? LOCATIONS.valley.z : LOCATIONS.village.z;
    const x = cx + (rng() - 0.5) * 60, z = cz + (rng() - 0.5) * 60;
    const y = terrainHeight(x, z) + 1 + rng() * 13;
    base.push(x, y, z); phase.push(rng() * 6.28); speed.push(0.5 + rng() * 0.9);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xf3c6d4, size: 0.24, transparent: true, opacity: 0.82, depthWrite: false,
  }));
  scene.add(pts);
  return t => {
    const arr = geo.attributes.position.array;
    for (let i = 0; i < count; i++) {
      const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2];
      const p = phase[i], sp = speed[i];
      arr[i * 3] = bx + Math.sin(t * 0.6 + p) * 1.6;
      arr[i * 3 + 1] = by - ((t * sp) % 14);
      if (arr[i * 3 + 1] < terrainHeight(arr[i * 3], arr[i * 3 + 2])) arr[i * 3 + 1] += 14;
      arr[i * 3 + 2] = bz + Math.cos(t * 0.45 + p) * 1.2;
    }
    geo.attributes.position.needsUpdate = true;
  };
}

export function buildWorld(scene) {
  const colliders = [];
  scene.background = new THREE.Color(0xc2d9e4);
  scene.fog = new THREE.FogExp2(0xc2d9e4, 0.0038);

  const hemi = new THREE.HemisphereLight(0xeaf4ff, 0x5a6b4a, 1.15);
  scene.add(hemi);
  // 阴影相机跟随玩家聚焦核心区域：范围更小→同样贴图分辨率更清晰，绘制量更低
  const SHADOW_SPAN = 55;
  const sun = new THREE.DirectionalLight(0xfff0cf, 1.35);
  sun.position.set(80, 130, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -SHADOW_SPAN; sun.shadow.camera.right = SHADOW_SPAN;
  sun.shadow.camera.top = SHADOW_SPAN; sun.shadow.camera.bottom = -SHADOW_SPAN;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 320;
  sun.shadow.bias = -0.0003;
  scene.add(sun);
  scene.add(sun.target);
  const sunOffset = new THREE.Vector3(80, 130, 40);

  createTerrain(scene);
  createMountains(scene);
  const updateWater = createWater(scene);
  createBridge(scene);
  makePath(scene, [{ x: 0, z: 2 }, { x: 18, z: -8 }, { x: 38, z: -22 }, { x: 57, z: -39 }, { x: 80, z: -62 }], 3.6);
  makePath(scene, [{ x: -4, z: 0 }, { x: -22, z: 14 }, { x: -20, z: 30 }, { x: 0, z: 38 }, { x: -25, z: 52 }, { x: -72, z: 70 }], 3.2);
  makePath(scene, [{ x: 0, z: 5 }, { x: -15, z: 18 }, { x: -30, z: 24 }], 2.4);
  makePath(scene, [{ x: 1, z: 36 }, { x: 18, z: 43 }, { x: 38, z: 49 }, { x: 54, z: 53 }, { x: 58, z: 58 }], 3.2);
  createVillage(scene, colliders);
  const fire = createCamp(scene, colliders);
  createTower(scene, colliders);
  createValley(scene, colliders);
  createNature(scene, colliders);
  const updatePetals = createPetals(scene);

  return {
    colliders,
    bridge: BRIDGE,
    update(t, focus) {
      updateWater(t);
      updatePetals(t);
      if (fire?.userData.flame) {
        const f = fire.userData.flame;
        f.scale.y = 0.85 + Math.sin(t * 9) * 0.16 + Math.sin(t * 17) * 0.07;
        f.rotation.y = t * 1.6;
      }
      // 阴影相机跟随焦点（玩家），量化到整数减少抖动
      if (focus) {
        const fx = Math.round(focus.x), fz = Math.round(focus.z);
        sun.target.position.set(fx, 0, fz);
        sun.position.set(fx + sunOffset.x, sunOffset.y, fz + sunOffset.z);
        sun.target.updateMatrixWorld();
      }
    },
    resolveCollision(x, z, radius = 0.7) {
      let nx = x, nz = z;
      for (const c of colliders) {
        const dx = nx - c.x, dz = nz - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + radius;
        if (d < min && d > 0.0001) {
          nx = c.x + (dx / d) * min;
          nz = c.z + (dz / d) * min;
        }
      }
      if (Math.abs(nx) > WORLD_HALF - 5) nx = Math.sign(nx) * (WORLD_HALF - 5);
      if (Math.abs(nz) > WORLD_HALF - 5) nz = Math.sign(nz) * (WORLD_HALF - 5);
      return { x: nx, z: nz };
    },
  };
}
