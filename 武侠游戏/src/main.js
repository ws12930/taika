import * as THREE from 'three';
import {
  WORLD_SIZE, LOCATIONS, NPC_SPOTS, HERB_SPOTS, ENEMY_SPOTS, CHEST_SPOTS,
  MANUALS, ELIXIRS, xpNeed, heroMaxHp, heroMaxMp, heroAtk, heroRunSpeed,
  terrainHeight, clamp, lerp, dist2, riverZ, insideBounds,
} from './config.js';
import { buildWorld, groundHeight, BRIDGE } from './world.js';
import {
  HEROES, createHumanoid, createHeroRigs, createEnemy, createNpc, createHerb, createChest, createQuestMarker,
} from './actors.js';
import { Effects } from './effects.js';
import { regenOnline, settleAllOffline } from './regen.js';
import { NetClient } from './net.js';
import { RemoteInterpolator } from './interp.js';
import { AdaptiveQuality, prewarmShaders } from './quality.js';

/* ---------------- 基础设置 ---------------- */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
// 自适应 DPR：从设备上限起步，按真实帧时 hill-climbing 调整，并观测 renderer.info
const quality = new AdaptiveQuality(renderer);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
const world = buildWorld(scene);
const effects = new Effects(scene);

const heroRigs = createHeroRigs(scene);
const enemies = ENEMY_SPOTS.map(s => createEnemy(scene, s));
const npcs = NPC_SPOTS.map(s => createNpc(scene, s));
const herbs = HERB_SPOTS.map(s => createHerb(scene, s));
const chests = CHEST_SPOTS.map(s => createChest(scene, s));

/* ---------------- 游戏状态 ---------------- */
const profile = { coins: 0, bonusHp: 0 };                   // 全局：钱与永久增益
const heroStates = HEROES.map(h => ({                       // 每侠独立等级、经验与奥义
  hp: h.hp, mp: h.mp, cd: [0, 0], energy: 0, level: 1, xp: 0,
}));
const elixirs = { jinchuang: 2, xiaohuan: 0, dahuan: 0, jiuzhuan: 0, peiyuan: 0 };
const manuals = new Set();
let currentHero = 0;
let started = false;
let paused = false;
let bagOpen = false;
let hitStop = 0;
let shake = 0;
let touchMove = { x: 0, z: 0 };
const SAVE_KEY = 'jianghu-jinyong-save-v3';
let lastWall = Date.now(); // 上次活跃帧墙钟：用于挂起/切标签后的离线补算（暂停期间不累计）
const sideQuest = { stage: 0, kills: 0, active: false, done: false, marker: null };

const player = {
  x: 0, z: 5, y: groundHeight(0, 5),
  vy: 0, onGround: true, facing: Math.PI,
  attackT: 0, attackHit: false, jumpT: 0, jumpSpin: 0, jumpCount: 0,
  dodgeT: 0, dodgeX: 0, dodgeZ: 0, invuln: 0, hurtT: 0,
  speed: 0, mode: 'idle',
  slamPending: false, // 仅萧峰主动跳跃置位，落地消费一次；走路/下坡/切角色绝不冒震地光圈
};

const quest = {
  stage: 0, herbs: 0, kills: 0, bossDead: false, marker: null,
  defs: [
    { title: '初入江湖', obj: '前往牛家村，与村长打听《九阴真经》残卷失窃之事', target: () => npcs.find(n => n.id === 'elder') },
    { title: '采药济世', obj: '采集三株天山雪莲（采药人阿禾知道它们的去处）', target: () => npcs.find(n => n.id === 'herbalist') },
    { title: '白驼山的阴谋', obj: '赶赴白驼山，击退四名白驼山弟子', target: () => ({ x: LOCATIONS.camp.x, z: LOCATIONS.camp.z }) },
    { title: '西毒之怒', obj: '击败西毒欧阳锋，夺回残卷线索', target: () => enemies.find(e => e.type === 'boss') },
    { title: '真经归位', obj: '前往少林藏经阁，将线索交给扫地僧', target: () => npcs.find(n => n.id === 'master') },
    { title: '名动江湖', obj: '主线已完成，继续自由探索江湖吧', target: () => null },
  ],
};

const cam = { yaw: 0, pitch: 0.42, dist: 13, target: new THREE.Vector3() };

/* ---------------- 音效 ---------------- */
let audioCtx = null;
function initAudio() {
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; }
}
function tone(freq, dur, type = 'sine', gain = 0.06, slide = 0) {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, audioCtx.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audioCtx.currentTime + dur);
  g.gain.setValueAtTime(gain, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + dur);
}
const sfx = {
  slash: () => tone(620, 0.14, 'sawtooth', 0.045, -420),
  hit: () => tone(150, 0.16, 'square', 0.055, -80),
  skill: () => { tone(340, 0.35, 'triangle', 0.06, 520); tone(680, 0.25, 'sine', 0.035, 300); },
  pickup: () => { tone(760, 0.12, 'sine', 0.05, 260); setTimeout(() => tone(1020, 0.14, 'sine', 0.04, 180), 80); },
  jump: () => tone(300, 0.12, 'sine', 0.03, 180),
  level: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sine', 0.05), i * 90)); },
  hurt: () => tone(110, 0.25, 'sawtooth', 0.05, -50),
  noise(dur = 0.12, gain = 0.05) {
    if (!audioCtx) return;
    const len = Math.floor(audioCtx.sampleRate * dur);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = audioCtx.createBufferSource(), g = audioCtx.createGain();
    src.buffer = buf; g.gain.value = gain;
    src.connect(g); g.connect(audioCtx.destination); src.start();
  },
  impact: () => { tone(70, 0.3, 'sine', 0.08, -30); tone(180, 0.18, 'square', 0.04, -100); sfx.noise(0.18, 0.055); },
  ultimate: () => { [220, 330, 440, 660, 880].forEach((f, i) => setTimeout(() => tone(f, 0.5, 'triangle', 0.055, 220), i * 70)); sfx.noise(0.35, 0.04); },
  potion: () => tone(520, 0.35, 'sine', 0.05, 380),
};

/* ---------------- 工具 ---------------- */
const $ = id => document.getElementById(id);
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('toast-stack').appendChild(el);
  setTimeout(() => el.remove(), 3300);
}
function angleDiff(a, b) { return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); }
function curLevel() { return heroStates[currentHero].level; }

/* 已习秘籍的被动加成：对所有侠士生效 */
function manualBonus() {
  const b = { hp: profile.bonusHp || 0, mp: 0, atk: 0, speed: 0, energyGain: 0 };
  for (const id of manuals) {
    const m = MANUALS[id]; if (!m) continue;
    for (const k of Object.keys(b)) b[k] += m.bonus[k] || 0;
  }
  return b;
}
function maxHp(i = currentHero) { return heroMaxHp(HEROES[i], heroStates[i].level, manualBonus()); }
function maxMp(i = currentHero) { return heroMaxMp(HEROES[i], heroStates[i].level, manualBonus()); }
function atk(i = currentHero) { return heroAtk(HEROES[i], heroStates[i].level, manualBonus()); }
function runSpeed(i = currentHero) { return heroRunSpeed(HEROES[i], manualBonus()); }
function energyGainMul() { return 1 + manualBonus().energyGain; }

function addEnergy(n) {
  const st = heroStates[currentHero];
  st.energy = clamp(st.energy + n * energyGainMul(), 0, 100);
  updateHud();
}
function hitFeedback(strength = 1) {
  hitStop = Math.max(hitStop, 0.045 * strength);
  shake = Math.max(shake, 0.22 * strength);
  const el = $('hit-flash');
  el.classList.add('on');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('on'), 90);
}
function checkEnrage(e) {
  if (!e || e.enraged || e.type !== 'boss' || !e.alive) return;
  if (e.hp > e.maxHp * 0.5) return;
  e.enraged = true;
  e.speed *= 1.32;
  e.atk = Math.round(e.atk * 1.28);
  if (e.aura) e.aura.visible = true;
  effects.ring(e.x, e.z, 8, 0xff5b3c, 0.9);
  effects.burst(e.x, terrainHeight(e.x, e.z) + 1.4, e.z, 0xff6a45, 24, 5);
  toast('西毒欧阳锋狂暴！蛤蟆功威势更盛，小心应对', 'bad');
  sfx.impact();
  shake = Math.max(shake, 0.5);
}

/* ---------------- 存档 ---------------- */
function saveGame() {
  if (!started) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 3,
      savedAt: Date.now(), // 墙钟时间戳：用于离线结算，读取时校验异常
      profile,
      heroStates: heroStates.map(s => ({ hp: s.hp, mp: s.mp, cd: s.cd, energy: s.energy, level: s.level, xp: s.xp })),
      currentHero, elixirs, manuals: [...manuals],
      player: { x: player.x, y: player.y, z: player.z, facing: player.facing },
      quest: { stage: quest.stage, herbs: quest.herbs, kills: quest.kills, bossDead: quest.bossDead },
      sideQuest: { stage: sideQuest.stage, kills: sideQuest.kills, active: sideQuest.active, done: sideQuest.done },
      herbs: herbs.map(h => h.collected),
      chests: chests.map(c => c.opened),
      enemies: enemies.map(e => ({
        alive: e.alive, hp: e.hp, x: e.x, z: e.z, rewarded: !!e.rewarded,
        enraged: e.enraged, atk: e.atk, speed: e.speed,
      })),
    }));
  } catch { /* 隐私模式下忽略 */ }
}
function loadGame() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!d || typeof d !== 'object') return false;
    // 版本兼容：v<=3 均尝试载入，缺失字段逐项兜底；更高版本不猜结构
    if (!Number.isFinite(d.v) || d.v > 3) return false;
    Object.assign(profile, d.profile || {});
    if (Array.isArray(d.heroStates)) d.heroStates.forEach((s, i) => {
      if (heroStates[i] && s) Object.assign(heroStates[i], s);
    });
    currentHero = clamp(d.currentHero || 0, 0, HEROES.length - 1);
    Object.assign(elixirs, d.elixirs || {});
    manuals.clear();
    if (Array.isArray(d.manuals)) d.manuals.forEach(id => manuals.add(id));
    Object.assign(player, d.player || {});
    Object.assign(quest, d.quest || {});
    Object.assign(sideQuest, d.sideQuest || {});
    // 坐标兜底：旧档/异常值不让角色掉出世界
    player.x = clamp(Number.isFinite(player.x) ? player.x : 0, -WORLD_SIZE / 2, WORLD_SIZE / 2);
    player.z = clamp(Number.isFinite(player.z) ? player.z : 5, -WORLD_SIZE / 2, WORLD_SIZE / 2);
    player.y = groundHeight(player.x, player.z);
    herbs.forEach((h, i) => { h.collected = !!d.herbs?.[i]; h.group.visible = !h.collected; });
    chests.forEach((c, i) => { if (d.chests?.[i]) c.open(); });
    enemies.forEach((e, i) => {
      const s = d.enemies?.[i]; if (!s) return;
      e.alive = s.alive; e.hp = s.hp; e.x = s.x; e.z = s.z;
      e.rewarded = !!s.rewarded; e.enraged = !!s.enraged;
      e.atk = s.atk; e.speed = s.speed;
      e.deadT = e.alive ? 0 : 3;
      if (e.aura) e.aura.visible = e.enraged;
      e.rig.group.visible = e.alive;
      e.bar.fg.scale.x = 2 * clamp(e.hp / e.maxHp, 0, 1);
      e.rig.group.position.set(e.x, terrainHeight(e.x, e.z), e.z);
    });
    // 数值一致性：先按当前上限夹取（防止旧存档/异常值越界），再做离线内力结算
    heroStates.forEach((s, i) => {
      s.hp = clamp(Number.isFinite(s.hp) ? s.hp : maxHp(i), 0, maxHp(i));
      s.energy = clamp(Number.isFinite(s.energy) ? s.energy : 0, 0, 100);
      s.xp = Math.max(0, Number.isFinite(s.xp) ? s.xp : 0);
      s.mp = clamp(Number.isFinite(s.mp) ? s.mp : maxMp(i), 0, maxMp(i));
    });
    const settle = settleAllOffline(heroStates, i => maxMp(i), d.savedAt);
    // 结算后立即写回存档：把 savedAt 固化到当前时刻，避免反复读档重复结算
    try {
      const fresh = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (fresh && Number.isFinite(fresh.v) && fresh.v <= 3) {
        fresh.v = 3;                        // 旧档读一次即升级为当前格式
        fresh.savedAt = Date.now();
        fresh.heroStates = heroStates.map(s => ({ hp: s.hp, mp: s.mp, cd: s.cd, energy: s.energy, level: s.level, xp: s.xp }));
        localStorage.setItem(SAVE_KEY, JSON.stringify(fresh));
      }
    } catch { /* 忽略 */ }
    offlineReport = settle;
    legacyLoaded = d.v < 3;
    return true;
  } catch { return false; }
}
let offlineReport = null; // 最近一次读档的离线结算结果，供 begin 提示
let legacyLoaded = false; // 是否由旧版本存档兼容载入

function damageNumber(x, y, z, value, kind = '') {
  const v = new THREE.Vector3(x, y, z).project(camera);
  if (v.z > 1) return;
  const el = document.createElement('div');
  el.className = `dmg-num ${kind}`;
  el.textContent = kind === 'heal' ? `+${value}` : `${value}`;
  el.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth}px`;
  el.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight}px`;
  $('damage-layer').appendChild(el);
  setTimeout(() => el.remove(), 900);
}

/* 经验与升级：每位侠士独立成长 */
function gainXp(n) {
  const st = heroStates[currentHero];
  st.xp += n;
  let ups = 0;
  while (st.xp >= xpNeed(st.level)) { st.xp -= xpNeed(st.level); st.level++; ups++; }
  if (ups) {
    st.hp = maxHp(); st.mp = maxMp();
    toast(`${HEROES[currentHero].name} 修为精进！连升 ${ups} 级至 Lv.${st.level}`, 'good');
    sfx.level(); effects.levelUp(player.x, player.y, player.z);
  }
  updateHud();
  if (bagOpen) renderBag();
  saveGame();
}

/* ---------------- 输入 ---------------- */
const keys = {};
let mouseDown = false, dragging = false, lastX = 0, lastY = 0;
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'escape') { if (bagOpen) toggleBag(); else toggleHelp(); return; }
  if (!started || paused) return;
  if (k === 'b') { toggleBag(); return; }
  keys[k] = true;
  if (dialogOpen || bagOpen) return;
  if (k === ' ') { e.preventDefault(); tryJump(); }
  if (k === 'j') castSkill(0);
  if (k === 'k') castSkill(1);
  if (k === 'l') castUltimate();
  if (k === 'r') useElixir('jinchuang');
  if (k === 'f') useElixir('xiaohuan');
  if (k === 'q') dodge();
  if (k === 'e') interact();
  if (k === '1' || k === '2' || k === '3') switchHero(+k - 1);
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousedown', e => {
  if (!started || paused || dialogOpen || bagOpen) return;
  if (e.button === 0) { mouseDown = true; basicAttack(); }
  if (e.button === 2) { dragging = true; lastX = e.clientX; lastY = e.clientY; }
});
window.addEventListener('mouseup', e => { if (e.button === 0) mouseDown = false; if (e.button === 2) dragging = false; });
window.addEventListener('mousemove', e => {
  if (!dragging) return;
  cam.yaw -= (e.clientX - lastX) * 0.005;
  cam.pitch = clamp(cam.pitch + (e.clientY - lastY) * 0.004, -0.08, 0.95);
  lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener('wheel', e => { cam.dist = clamp(cam.dist + e.deltaY * 0.012, 6, 24); }, { passive: true });
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function setupTouch() {
  const joy = $('joystick'), stick = $('stick');
  let active = false;
  const move = e => {
    const r = joy.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 44) { dx = dx / len * 44; dy = dy / len * 44; }
    stick.style.transform = `translate(${dx}px, ${dy}px)`;
    touchMove = { x: dx / 44, z: -dy / 44 };
  };
  joy.addEventListener('pointerdown', e => { active = true; joy.setPointerCapture(e.pointerId); move(e); });
  joy.addEventListener('pointermove', e => { if (active) move(e); });
  const end = () => { active = false; touchMove = { x: 0, z: 0 }; stick.style.transform = ''; };
  joy.addEventListener('pointerup', end);
  joy.addEventListener('pointercancel', end);
  document.querySelectorAll('.touch-actions button').forEach(b => {
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (!started || paused || dialogOpen || bagOpen) return;
      const a = b.dataset.act;
      if (a === 'jump') tryJump();
      else if (a === 'attack') basicAttack();
      else if (a === 'skill0') castSkill(0);
      else if (a === 'skill1') castSkill(1);
      else if (a === 'ultimate') castUltimate();
      else if (a === 'potion') useElixir('jinchuang');
      else if (a === 'interact') interact();
      else if (a === 'bag') toggleBag();
      else if (a === 'switch') switchHero((currentHero + 1) % HEROES.length);
    });
  });
}

/* ---------------- 动作与战斗 ---------------- */
function tryJump() {
  const def = HEROES[currentHero];
  if (!player.onGround && !(def.style === 'shadow' && player.jumpCount < 2)) return;
  player.vy = def.jumpPower;
  player.onGround = false;
  player.jumpCount++;
  player.jumpT = 0;
  player.jumpSpin = 0;
  player.slamPending = def.style === 'brute'; // 标记本次为主动跃击，落地时才可触发震地
  sfx.jump();
  if (def.style === 'shadow' && player.jumpCount === 2) {
    effects.afterimage(player.x, player.y, player.z, player.facing, 0xe7a9d0);
    effects.fluteNotes(player.x, player.y, player.z, 0xf0c8e8);
  }
}

function dodge() {
  const st = heroStates[currentHero];
  if (player.dodgeT > 0 || st.mp < 10) { if (st.mp < 10) toast('内力不足', 'bad'); return; }
  st.mp -= 10;
  const f = { x: Math.sin(player.facing), z: Math.cos(player.facing) };
  if (player.speed > 0.5 && moveDir) { f.x = moveDir.x; f.z = moveDir.z; }
  player.dodgeX = f.x; player.dodgeZ = f.z;
  player.dodgeT = 0.32; player.invuln = 0.42;
  effects.afterimage(player.x, player.y, player.z, player.facing, HEROES[currentHero].colors.robe);
  updateHud();
}

/* 普攻：三侠出手形态各异 */
function basicAttack() {
  const def = HEROES[currentHero];
  if (player.attackT > 0 || player.dodgeT > 0) return;
  player.attackT = def.attackDuration || 0.42;
  player.attackHit = false;
  effects.slash(player.x, player.y, player.z, player.facing, def.attackColor || 0xffedb0, def.weapon === 'staff' ? 1.22 : 1);
  if (def.id === 'xiaofeng') effects.palmWave(player.x, player.y, player.z, player.facing, 0xffd08a);
  if (def.id === 'huangrong') effects.fluteNotes(player.x, player.y, player.z, 0xf0c8e8);
  sfx.slash();
}

function applyBasicDamage() {
  const def = HEROES[currentHero];
  const range = def.attackRange || 3.2;
  let hit = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - player.x, e.z - player.z);
    const a = Math.atan2(e.x - player.x, e.z - player.z);
    if (d < range && angleDiff(a, player.facing) < 1.05) {
      const dmg = e.takeDamage(atk(), player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
      effects.burst(e.x, terrainHeight(e.x, e.z) + 1.5, e.z, def.attackColor || 0xffcf80, 7, 2.5);
      effects.hitSpark(e.x, terrainHeight(e.x, e.z) + 1.6, e.z, player.facing, def.attackColor || 0xffe6a6);
      addEnergy(dmg * 0.22);
      checkEnrage(e);
      hit = true;
      onEnemyKilled(e);
    }
  }
  if (hit) { sfx.hit(); hitFeedback(0.7); }
}

function castSkill(idx) {
  const def = HEROES[currentHero];
  const st = heroStates[currentHero];
  const sk = def.skills[idx];
  const lv = st.level;
  if (st.cd[idx] > 0) { toast(`${sk.name} 尚在调息（${st.cd[idx].toFixed(1)}秒）`, 'bad'); return; }
  if (st.mp < sk.mp) { toast('内力不足', 'bad'); return; }
  st.mp -= sk.mp; st.cd[idx] = sk.cd;
  player.attackT = 0.45; player.attackHit = true;
  sfx.skill();
  const key = def.id + idx;
  const hitEnemies = (radius, mult, inFront, arc = 0.65) => {
    let any = false;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - player.x, e.z - player.z);
      if (d > radius) continue;
      if (inFront) {
        const a = Math.atan2(e.x - player.x, e.z - player.z);
        if (angleDiff(a, player.facing) > arc) continue;
      }
      const dmg = e.takeDamage(atk() * mult + lv * 2, player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 2.9, e.z, dmg, mult > 2.5 ? 'crit' : '');
      effects.burst(e.x, terrainHeight(e.x, e.z) + 1.5, e.z, def.attackColor || 0xffe39a, 10, 3.4);
      effects.hitSpark(e.x, terrainHeight(e.x, e.z) + 1.6, e.z, player.facing, def.attackColor || 0xffe6a6);
      addEnergy(dmg * 0.16);
      checkEnrage(e);
      any = true;
      onEnemyKilled(e);
    }
    if (any) { sfx.hit(); hitFeedback(1.1); }
  };

  if (key === 'linghu0') {
    effects.wave(player.x, player.y, player.z, player.facing, 0xa9ecff, { speed: 22, range: 20 });
    hitEnemies(19, 2.1, true, 0.5);
  } else if (key === 'linghu1') {
    effects.swordBurst(player.x, player.y, player.z);
    effects.ring(player.x, player.z, 11, 0xbfe9ff, 0.75);
    hitEnemies(11, 3.4, false);
  } else if (key === 'xiaofeng0') {
    effects.palmWave(player.x, player.y, player.z, player.facing, 0xffc27a);
    effects.ring(player.x, player.z, 9, 0xe8c27a, 0.55);
    hitEnemies(9, 2.1, false);
    for (const e of enemies) if (e.alive && Math.hypot(e.x - player.x, e.z - player.z) < 9) e.cooldown = 1.2;
  } else if (key === 'xiaofeng1') {
    effects.ring(player.x, player.z, 13, 0xff9d55, 0.85);
    effects.burst(player.x, player.y + 0.2, player.z, 0xffb45e, 26, 6);
    hitEnemies(13, 3.2, false);
    for (const e of enemies) if (e.alive && Math.hypot(e.x - player.x, e.z - player.z) < 13) e.cooldown = 1.8;
  } else if (key === 'huangrong0') {
    const targets = enemies.filter(e => e.alive && dist2(e.x, e.z, player.x, player.z) < 24 * 24)
      .sort((a, b) => dist2(a.x, a.z, player.x, player.z) - dist2(b.x, b.z, player.x, player.z)).slice(0, 5);
    if (!targets.length) toast('附近没有目标', 'bad');
    targets.forEach((e, i) => setTimeout(() => {
      if (!e.alive) return;
      effects.needle(new THREE.Vector3(player.x, player.y + 1.5, player.z), e, 0xf0c8e8, () => {
        const dmg = e.takeDamage(atk() * 1.35 + lv, player.x, player.z);
        damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
        effects.burst(e.x, terrainHeight(e.x, e.z) + 1.4, e.z, 0xf3d0e8, 8, 2.5);
        addEnergy(dmg * 0.16);
        checkEnrage(e);
        onEnemyKilled(e);
      });
    }, i * 90));
  } else if (key === 'huangrong1') {
    const dx = Math.sin(player.facing), dz = Math.cos(player.facing);
    for (let i = 1; i <= 5; i++) {
      const px = player.x + dx * i * 1.6, pz = player.z + dz * i * 1.6;
      setTimeout(() => effects.afterimage(px, groundHeight(px, pz), pz, player.facing, 0xe7a9d0), i * 35);
    }
    const nx = player.x + dx * 8, nz = player.z + dz * 8;
    const fixed = world.resolveCollision(nx, nz, 0.8);
    player.x = fixed.x; player.z = fixed.z; player.y = groundHeight(fixed.x, fixed.z);
    player.invuln = 0.6;
    effects.fluteNotes(player.x, player.y, player.z, 0xf0c8e8);
    for (const e of enemies) {
      if (!e.alive) continue;
      const t = clamp(((e.x - player.x) * dx + (e.z - player.z) * dz) / 8, 0, 1);
      const cx = player.x - dx * 8 + dx * 8 * t, cz = player.z - dz * 8 + dz * 8 * t;
      if (Math.hypot(e.x - cx, e.z - cz) < 2.8) {
        const dmg = e.takeDamage(atk() * 2.8 + lv * 2, player.x, player.z);
        damageNumber(e.x, terrainHeight(e.x, e.z) + 2.9, e.z, dmg, 'crit');
        addEnergy(dmg * 0.16);
        checkEnrage(e);
        onEnemyKilled(e);
      }
    }
    effects.burst(player.x, player.y + 1.3, player.z, 0xf0c8e8, 18, 4);
  }
  updateHud();
}

/* 灵丹妙药 */
function grantElixir(id, n = 1, quiet = false) {
  elixirs[id] = (elixirs[id] || 0) + n;
  if (!quiet) toast(`获得 ${ELIXIRS[id].name} ×${n}`, 'good');
}
function useElixir(id) {
  if (!started) return;
  const e = ELIXIRS[id];
  const n = elixirs[id] || 0;
  if (!e || n <= 0) { toast('包袱中没有此丹药', 'bad'); return; }
  const st = heroStates[currentHero];
  if (e.kind === 'permanent') {
    elixirs[id]--;
    profile.bonusHp = (profile.bonusHp || 0) + e.hp;
    st.hp += e.hp;
    toast(`服下${e.name}，气血上限永久 +${e.hp}`, 'good');
  } else {
    const fullHp = st.hp >= maxHp() - 0.5, fullMp = st.mp >= maxMp() - 0.5;
    if ((e.kind === 'hp' && fullHp) || (e.kind !== 'hp' && fullHp && fullMp)) {
      toast('气血内力充盈，无须服药', 'bad'); return;
    }
    elixirs[id]--;
    let label = '';
    if (e.kind === 'hp' || e.kind === 'both' || e.kind === 'full') {
      const ratio = e.kind === 'full' ? 1 : e.value;
      const heal = Math.ceil(maxHp() * ratio);
      st.hp = Math.min(maxHp(), st.hp + heal); label += `气血 +${heal}　`;
    }
    if (e.kind === 'both' || e.kind === 'full') {
      const ratio = e.kind === 'full' ? 1 : e.value;
      const gain = Math.ceil(maxMp() * ratio);
      st.mp = Math.min(maxMp(), st.mp + gain); label += `内力 +${gain}`;
    }
    toast(`服下${e.name}，${label.trim()}`, 'good');
  }
  effects.heal(player.x, player.y, player.z);
  sfx.potion();
  updateHud();
  if (bagOpen) renderBag();
  saveGame();
}
function usePotion() { useElixir('jinchuang'); }

function castUltimate() {
  if (!started || paused || dialogOpen || bagOpen) return;
  const def = HEROES[currentHero];
  const st = heroStates[currentHero];
  if (st.energy < 100) { toast(`奥义尚未蓄满（${Math.floor(st.energy)}/100）`, 'bad'); return; }
  st.energy = 0;
  sfx.ultimate();
  hitFeedback(2.2);
  player.invuln = Math.max(player.invuln, 1.3);
  effects.beam(player.x, player.y, player.z, def.id === 'huangrong' ? 0xf0b6e0 : 0xffe6a6);
  const hitAll = (radius, mult, stun = 0.8) => {
    for (const e of enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.x - player.x, e.z - player.z) > radius) continue;
      const dmg = e.takeDamage(atk() * mult + st.level * 3, player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 3.1, e.z, dmg, 'crit');
      e.cooldown = Math.max(e.cooldown, stun);
      checkEnrage(e);
      onEnemyKilled(e);
    }
  };
  if (def.id === 'linghu') {
    effects.swordRain(player.x, player.y, player.z, 15);
    effects.ring(player.x, player.z, 15, 0xbfe9ff, 1.1);
    hitAll(15, 5.2, 1.4);
  } else if (def.id === 'xiaofeng') {
    effects.quake(player.x, player.y, player.z, 17);
    hitAll(17, 4.6, 2.2);
  } else {
    effects.petalStorm(player.x, player.y, player.z, 14);
    effects.ring(player.x, player.z, 14, 0xf0b6e0, 1);
    for (let i = 0; i < 12; i++) {
      setTimeout(() => {
        for (const e of enemies) {
          if (!e.alive || Math.hypot(e.x - player.x, e.z - player.z) > 14) continue;
          const dmg = e.takeDamage(atk() * 0.9 + 6, player.x, player.z);
          damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
          checkEnrage(e); onEnemyKilled(e);
        }
        effects.afterimage(player.x, player.y, player.z, player.facing, 0xe7a9d0);
      }, i * 80);
    }
  }
  toast(`奥义 · ${def.ultimate.name}！`, 'good');
  updateHud();
  saveGame();
}

function onEnemyKilled(e) {
  if (e.alive || e.rewarded) return;
  e.rewarded = true;
  profile.coins += e.coin;
  gainXp(e.xp);
  effects.burst(e.x, terrainHeight(e.x, e.z) + 1.2, e.z, 0xffd98a, 16, 4);
  toast(`击败${e.name}，获得 ${e.xp} 修为 · ${e.coin} 文钱`, 'good');
  const big = e.type === 'boss' || e.type === 'elite';
  if (Math.random() < (big ? 0.85 : 0.32)) grantElixir('jinchuang', 1);
  if (Math.random() < (big ? 0.55 : 0.1)) grantElixir('xiaohuan', 1);
  if (e.type === 'boss' && Math.random() < 0.8) grantElixir('dahuan', 1);
  if (sideQuest.active && !sideQuest.done && e.type === 'rogue') {
    sideQuest.kills++;
    if (sideQuest.kills >= 3) toast('桃花岛弃徒已除，去找任盈盈复命', 'good');
    updateQuestUi();
  }
  if (sideQuest.active && !sideQuest.done && e.type === 'elite') {
    sideQuest.done = true;
    sideQuest.stage = 2;
    profile.coins += 200; gainXp(160);
    toast('支线完成 · 桃花岛重归安宁，获得 200 文钱', 'good');
    if (sideQuest.marker) sideQuest.marker.dispose();
    updateQuestUi();
  }
  if (quest.stage === 3 && e.type === 'boss') {
    quest.bossDead = true;
    toast('夺回《九阴真经》残卷线索！前往少林藏经阁', 'good');
    advanceQuest(4);
  } else if (quest.stage === 2 && e.type === 'bandit') {
    quest.kills++;
    updateQuestUi();
    if (quest.kills >= 4) {
      toast('白驼山弟子已退，欧阳锋现身！', 'good');
      advanceQuest(3);
    }
  }
}

function enemyAttack(e) {
  if (player.invuln > 0 || !started || paused) return;
  const dmg = Math.round(e.atk * (1 - (curLevel() - 1) * 0.015));
  const st = heroStates[currentHero];
  st.hp = Math.max(0, st.hp - dmg);
  player.invuln = 0.65; player.hurtT = 0.35;
  const dx = player.x - e.x, dz = player.z - e.z, d = Math.hypot(dx, dz) || 1;
  const fixed = world.resolveCollision(player.x + dx / d * 1.4, player.z + dz / d * 1.4, 0.7);
  player.x = fixed.x; player.z = fixed.z;
  damageNumber(player.x, player.y + 2.6, player.z, dmg, 'crit');
  effects.burst(player.x, player.y + 1.2, player.z, 0xff6d5e, 9, 2.5);
  sfx.hurt();
  updateHud();
  if (st.hp <= 0) {
    st.hp = Math.ceil(maxHp() * 0.5); st.mp = maxMp();
    const home = world.resolveCollision(0, 8, 0.7);
    player.x = home.x; player.z = home.z; player.y = groundHeight(home.x, home.z);
    player.vy = 0; player.invuln = 2;
    toast('你被击倒，幸得村人相救，已在牛家村醒来', 'bad');
  }
}

/* ---------------- 宝箱、秘籍、任务与对话 ---------------- */
function learnManual(id, quiet = false) {
  if (!id || !MANUALS[id] || manuals.has(id)) return false;
  manuals.add(id);
  const m = MANUALS[id];
  if (!quiet) {
    toast(`习得武学秘籍 · 《${m.name}》：${m.desc}`, 'good');
    sfx.level(); effects.levelUp(player.x, player.y, player.z);
  }
  updateHud(); if (bagOpen) renderBag();
  return true;
}
function openChest(ch) {
  if (ch.opened) return;
  ch.open();
  const rare = ch.tier === 'rare';
  const color = rare ? 0xffd98a : 0xa8e6c0;
  effects.chestGlow(ch.x, terrainHeight(ch.x, ch.z), ch.z, color);
  sfx.pickup();
  const rewards = [];
  if (rare) {
    const pool = Object.keys(MANUALS).filter(id => !manuals.has(id));
    if (pool.length) {
      const id = pool[Math.floor(Math.random() * pool.length)];
      learnManual(id, true);
      rewards.push(`《${MANUALS[id].name}》`);
    }
    const rarePool = ['dahuan', 'jiuzhuan', 'peiyuan'];
    const pick = rarePool[Math.floor(Math.random() * rarePool.length)];
    grantElixir(pick, 1, true); rewards.push(`${ELIXIRS[pick].name}×1`);
    profile.coins += 120; rewards.push('文钱×120');
    gainXp(80);
  } else {
    profile.coins += 45; rewards.push('文钱×45');
    grantElixir('jinchuang', 2, true); rewards.push('金疮药×2');
    if (Math.random() < 0.4) { grantElixir('xiaohuan', 1, true); rewards.push('小还丹×1'); }
    gainXp(30);
  }
  toast(`开启${rare ? '珍稀' : ''}宝箱：${rewards.join('、')}`, 'good');
  saveGame();
}

function refreshMarker() {
  if (quest.marker) quest.marker.dispose();
  quest.marker = null;
  const t = quest.defs[quest.stage].target();
  if (!t || t.alive === false) return;
  quest.marker = createQuestMarker(scene, t.x, t.z, quest.stage === 3 ? 0xe87a5c : 0xf2cf72);
}
function refreshSideMarker() {
  if (sideQuest.marker) sideQuest.marker.dispose();
  sideQuest.marker = null;
  if (!sideQuest.active || sideQuest.done) return;
  const t = sideQuest.kills >= 3
    ? npcs.find(n => n.id === 'qin')
    : { x: LOCATIONS.valley.x, z: LOCATIONS.valley.z };
  if (t) sideQuest.marker = createQuestMarker(scene, t.x, t.z, 0x9fd3b0);
}
function advanceQuest(stage) {
  quest.stage = stage;
  toast(`主线更新 · ${quest.defs[stage].title}`, 'good');
  updateQuestUi();
  refreshMarker();
  saveGame();
}
function updateQuestUi() {
  const d = quest.defs[quest.stage];
  $('quest-title').textContent = d.title;
  let extra = '';
  if (quest.stage === 1) extra = `${quest.herbs} / 3`;
  if (quest.stage === 2) extra = `${Math.min(quest.kills, 4)} / 4`;
  $('quest-obj').textContent = d.obj;
  $('quest-progress').textContent = extra;
  let side = '';
  if (!sideQuest.active) side = '支线 · 桃花岛的琴声（找雪山飞狐胡斐打听）';
  else if (sideQuest.done) side = '支线已完成 · 桃花岛的琴声';
  else if (sideQuest.kills >= 3) side = '支线 · 回去找任盈盈复命';
  else side = `支线 · 清除桃花岛弃徒 ${sideQuest.kills}/3`;
  $('side-quest').textContent = side;
}

let dialogOpen = false;
function openDialog(npc, text, options) {
  dialogOpen = true;
  $('dialog-wrap').classList.add('show');
  $('dialog-portrait').textContent = npc.glyph;
  $('dialog-name').textContent = `${npc.name} · ${npc.title}`;
  $('dialog-text').textContent = text;
  const box = $('dialog-options');
  box.innerHTML = '';
  options.forEach(o => {
    const b = document.createElement('button');
    b.textContent = o.label;
    b.onclick = () => { closeDialog(); o.action?.(); };
    box.appendChild(b);
  });
}
function closeDialog() {
  dialogOpen = false;
  $('dialog-wrap').classList.remove('show');
}

function interact() {
  // 优先开启身边的宝箱
  let chest = null, cd = 3.2;
  for (const c of chests) {
    if (c.opened) continue;
    const d = Math.hypot(c.x - player.x, c.z - player.z);
    if (d < cd) { cd = d; chest = c; }
  }
  if (chest) { openChest(chest); return; }

  let nearest = null, nd = 4.2;
  for (const n of npcs) {
    const d = Math.hypot(n.x - player.x, n.z - player.z);
    if (d < nd) { nd = d; nearest = n; }
  }
  if (!nearest) return;
  const s = heroStates[currentHero];
  if (nearest.id === 'elder') {
    if (quest.stage === 0) {
      openDialog(nearest,
        '少侠，牛家村世代守护的《九阴真经》残卷，昨夜被白驼山欧阳锋的人夺走了。老朽深知三位身负绝学，却不知可愿替全村百姓走这一遭？',
        [{ label: '接过托付', action: () => { advanceQuest(1); toast('目标：采集三株天山雪莲，先去问问采药人阿禾', 'good'); } }, { label: '再想想' }]);
    } else if (quest.stage >= 5) {
      openDialog(nearest, '真经归位，牛家村得以安宁。江湖路远，少侠日后务必保重！', [{ label: '告辞' }]);
    } else {
      openDialog(nearest, '白驼山弟子凶悍，少侠千万小心。村西采药人阿禾常年在林中采药，或许能帮你辨明天山雪莲。', [{ label: '知道了' }]);
    }
  } else if (nearest.id === 'herbalist') {
    openDialog(nearest,
      '天山雪莲喜欢长在阴湿的林边。村西、北坡、溪畔都有，叶片泛着淡淡的银光，走近便能采到。',
      [{ label: '多谢指点', action: () => { if (quest.stage === 1) toast('已标出雪莲大致方位', 'good'); } }, { label: '顺便聊两句' }]);
  } else if (nearest.id === 'guard') {
    openDialog(nearest,
      '江湖争斗，靠的不只是蛮力。令狐冲剑法无双，萧峰掌力刚猛，黄蓉奇门多变——切换同伴、活用绝学，才可立于不败。',
      [{ label: '劳烦疗伤', action: () => {
        const heal = Math.ceil(maxHp() * 0.35);
        s.hp = Math.min(maxHp(), s.hp + heal); s.mp = maxMp();
        effects.heal(player.x, player.y, player.z);
        damageNumber(player.x, player.y + 2.6, player.z, heal, 'heal');
        toast(`伤势已愈，恢复 ${heal} 点气血`, 'good'); sfx.pickup(); updateHud();
      } }, { label: '桃花岛的琴声', action: () => {
        if (!sideQuest.active) {
          sideQuest.active = true; sideQuest.stage = 1;
          toast('支线开启 · 前往桃花岛清除三名弃徒', 'good');
          refreshSideMarker(); updateQuestUi(); saveGame();
        } else toast('你已接下这桩委托', '');
      } }, { label: '后会有期' }]);
  } else if (nearest.id === 'qin') {
    if (!sideQuest.active) {
      openDialog(nearest, '岛外邪徒扰民，琴声也乱了。若有人肯替我驱散他们，我愿以一曲相赠。', [{ label: '我来处理', action: () => {
        sideQuest.active = true; sideQuest.stage = 1;
        toast('支线开启 · 清除桃花岛弃徒', 'good');
        refreshSideMarker(); updateQuestUi(); saveGame();
      } }, { label: '告辞' }]);
    } else if (sideQuest.kills >= 3 && !sideQuest.done) {
      openDialog(nearest, '弃徒已退，岛中重归清静。这一曲《笑傲江湖》，便赠予少侠。', [{ label: '收下琴音', action: () => {
        sideQuest.done = true; sideQuest.stage = 2;
        profile.coins += 120; gainXp(90);
        if (sideQuest.marker) sideQuest.marker.dispose();
        updateQuestUi(); saveGame();
      } }]);
    } else if (sideQuest.done) {
      openDialog(nearest, '琴音常在，江湖路长。愿少侠每次听曲，都能想起这一方桃花岛。', [{ label: '告辞' }]);
    } else {
      openDialog(nearest, '岛中弃徒尚未肃清，还请少侠留意。', [{ label: '知道了' }]);
    }
  } else if (nearest.id === 'master') {
    if (quest.stage === 4 && quest.bossDead) {
      openDialog(nearest,
        '残卷既归，老朽便将守了半生的真经心法补全赠你。江湖风云，从此有你一席之地。',
        [{ label: '接过真经', action: () => {
          advanceQuest(5);
          profile.coins += 300; gainXp(220);
          learnManual('jiuyin');
          toast('主线完成！获得《九阴真经》与 300 文钱', 'good');
        } }, { label: '容我准备' }]);
    } else {
      openDialog(nearest, '藏经阁典籍万千，皆有缘者得之。想取真经，先问过自己的武学之心。', [{ label: '领教' }]);
    }
  }
}

function collectHerb(h) {
  if (h.collected) return;
  h.collected = true;
  h.group.visible = false;
  effects.burst(h.x, terrainHeight(h.x, h.z) + 0.8, h.z, 0x9ff0a0, 14, 3);
  sfx.pickup();
  gainXp(10);
  if (quest.stage === 1) {
    quest.herbs++;
    toast(`采得天山雪莲（${quest.herbs}/3）`, 'good');
    updateQuestUi();
    if (quest.herbs >= 3) {
      toast('雪莲已齐，赶往白驼山！', 'good');
      advanceQuest(2);
    }
  } else toast('采得一株天山雪莲', 'good');
}

/* ---------------- UI ---------------- */
function switchHero(i) {
  if (i === currentHero || i < 0 || i >= HEROES.length) return;
  heroRigs[currentHero].group.visible = false;
  currentHero = i;
  heroRigs[i].group.visible = true;
  heroRigs[i].group.position.set(player.x, player.y, player.z);
  heroRigs[i].setFacing(player.facing, 1, true);
  player.attackT = 0; player.dodgeT = 0;
  player.slamPending = false; // 切换角色时清除跃击标记，杜绝切人后误冒光圈
  toast(`切换侠士 · ${HEROES[i].name}（奥义 ${Math.floor(heroStates[i].energy)}/100）`, '');
  updateHud(); if (bagOpen) renderBag();
}
function updateHud() {
  const def = HEROES[currentHero], st = heroStates[currentHero];
  $('portrait').textContent = def.glyph;
  $('hero-name').textContent = def.name;
  $('hero-title').textContent = def.title;
  $('level').textContent = `Lv.${st.level}`;
  $('exp').textContent = `${st.xp} / ${xpNeed(st.level)}`;
  $('hp-fill').style.width = `${clamp(st.hp / maxHp(), 0, 1) * 100}%`;
  $('mp-fill').style.width = `${clamp(st.mp / maxMp(), 0, 1) * 100}%`;
  $('hp-text').textContent = `${Math.ceil(st.hp)} / ${maxHp()}`;
  $('mp-text').textContent = `${Math.ceil(st.mp)} / ${maxMp()}`;
  $('energy-fill').style.width = `${clamp(st.energy / 100, 0, 1) * 100}%`;
  $('energy-text').textContent = `${def.name} 奥义 ${Math.floor(st.energy)} / 100`;
  $('potion-count').textContent = elixirs.jinchuang || 0;
  document.querySelectorAll('.hero-btn').forEach(b => b.classList.toggle('active', +b.dataset.hero === currentHero));
  def.skills.forEach((s, i) => {
    $(`skill-icon-${i}`).textContent = s.glyph;
    $(`skill-name-${i}`).textContent = s.name;
  });
  $('skill-icon-2').textContent = def.ultimate.glyph;
  $('skill-name-2').textContent = def.ultimate.name;
  $('skill-2').classList.toggle('ready', st.energy >= 100);
}
function updateSkillCds(dt) {
  const st = heroStates[currentHero];
  for (let i = 0; i < 2; i++) {
    const slot = $(`skill-${i}`), v = st.cd[i];
    if (v > 0) { slot.classList.add('cooling'); $(`cd-${i}`).textContent = v.toFixed(1); }
    else slot.classList.remove('cooling');
  }
  $('cd-2').textContent = st.energy >= 100 ? '' : `${Math.floor(st.energy)}%`;
}

function renderBag() {
  const def = HEROES[currentHero], st = heroStates[currentHero];
  const b = manualBonus();
  $('bag-hero').innerHTML = `
    <div class="bag-portrait">${def.glyph}</div>
    <div>
      <em>${def.name} · ${def.title}</em>
      <span>等级 Lv.${st.level}　修为 ${st.xp}/${xpNeed(st.level)}　文钱 ${profile.coins}</span>
      <span>门派绝学：${def.trait}</span>
      <span>气血 ${Math.ceil(st.hp)}/${maxHp()}　内力 ${Math.ceil(st.mp)}/${maxMp()}　攻击 ${atk()}</span>
      <span>奥义 ${Math.floor(st.energy)}/100　身法 ${runSpeed().toFixed(1)}　秘籍 ${manuals.size} 卷</span>
    </div>`;
  const ml = $('manual-list'); ml.innerHTML = '';
  const owned = Object.keys(MANUALS).filter(id => manuals.has(id));
  if (!owned.length) ml.innerHTML = '<div class="empty">尚未习得武学秘籍，开启场内宝箱可得</div>';
  else owned.forEach(id => {
    const m = MANUALS[id];
    const d = document.createElement('div'); d.className = 'manual-item';
    d.innerHTML = `<b>${m.glyph}</b><span><em>${m.name}</em><small>${m.desc}</small></span>`;
    ml.appendChild(d);
  });
  const el = $('elixir-list'); el.innerHTML = '';
  Object.values(ELIXIRS).forEach(e => {
    const n = elixirs[e.id] || 0;
    const btn = document.createElement('button');
    btn.className = 'elixir-item' + (n ? '' : ' disabled');
    btn.innerHTML = `<b>${e.glyph}</b><span><em>${e.name} ×${n}</em><small>${e.desc}</small></span>`;
    btn.onclick = () => useElixir(e.id);
    el.appendChild(btn);
  });
}
function toggleBag() {
  if (!started) return;
  bagOpen = !bagOpen;
  paused = bagOpen;
  $('bag').classList.toggle('hidden', !bagOpen);
  if (bagOpen) renderBag();
}

const mapCtx = $('minimap').getContext('2d');
function drawMinimap() {
  const S = 190, scale = S / WORLD_SIZE, cx = S / 2, cy = S / 2;
  const px = x => cx + x * scale, py = z => cy + z * scale;
  mapCtx.clearRect(0, 0, S, S);
  const grad = mapCtx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#385344'); grad.addColorStop(1, '#2b4035');
  mapCtx.fillStyle = grad; mapCtx.fillRect(0, 0, S, S);
  // 河流
  mapCtx.strokeStyle = '#4c93ad'; mapCtx.lineWidth = 4; mapCtx.beginPath();
  for (let x = -130; x <= 130; x += 5) {
    const X = px(x), Y = py(riverZ(x));
    if (x === -130) mapCtx.moveTo(X, Y); else mapCtx.lineTo(X, Y);
  }
  mapCtx.stroke();
  // 区域
  for (const [key, L] of Object.entries(LOCATIONS)) {
    mapCtx.beginPath(); mapCtx.arc(px(L.x), py(L.z), L.r * scale, 0, 7);
    mapCtx.fillStyle = key === 'camp' ? 'rgba(160,60,50,.22)' : 'rgba(222,190,110,.12)';
    mapCtx.fill();
    mapCtx.fillStyle = '#e6d7a8'; mapCtx.font = '10px serif'; mapCtx.textAlign = 'center';
    mapCtx.fillText(L.name, px(L.x), py(L.z) - L.r * scale - 3);
  }
  // 药草
  for (const h of herbs) if (!h.collected) {
    mapCtx.fillStyle = '#8ee6a0'; mapCtx.beginPath(); mapCtx.arc(px(h.x), py(h.z), 2, 0, 7); mapCtx.fill();
  }
  // 宝箱
  for (const c of chests) if (!c.opened) {
    mapCtx.fillStyle = c.tier === 'rare' ? '#ffd98a' : '#b8e6c0';
    mapCtx.fillRect(px(c.x) - 2.5, py(c.z) - 2.5, 5, 5);
  }
  // NPC
  for (const n of npcs) {
    mapCtx.fillStyle = '#f2cf72'; mapCtx.beginPath(); mapCtx.arc(px(n.x), py(n.z), 2.6, 0, 7); mapCtx.fill();
  }
  // 敌人
  for (const e of enemies) if (e.alive) {
    mapCtx.fillStyle = e.type === 'boss' ? '#ff9c4a' : '#e05e52';
    mapCtx.beginPath(); mapCtx.arc(px(e.x), py(e.z), e.type === 'boss' ? 4 : 2.4, 0, 7); mapCtx.fill();
  }
  // 任务目标
  const t = quest.defs[quest.stage].target();
  if (t) {
    mapCtx.strokeStyle = '#ffe08a'; mapCtx.lineWidth = 2;
    mapCtx.beginPath(); mapCtx.arc(px(t.x), py(t.z), 6 + Math.sin(performance.now() / 250) * 1.5, 0, 7); mapCtx.stroke();
  }
  if (sideQuest.active && !sideQuest.done) {
    const st = sideQuest.kills >= 3 ? npcs.find(n => n.id === 'qin') : LOCATIONS.valley;
    mapCtx.strokeStyle = '#9fd3b0'; mapCtx.lineWidth = 1.5;
    mapCtx.beginPath(); mapCtx.arc(px(st.x), py(st.z), 5 + Math.sin(performance.now() / 300) * 1.2, 0, 7); mapCtx.stroke();
  }
  // 同场侠士（联机）：取插值后的实际渲染坐标，与小地图和画面保持一致
  if (remotePlayers.size) {
    for (const rp of remotePlayers.values()) {
      if (!rp.rig.group.visible) continue;   // AOI 区域外不画小地图点
      const p = rp.rig.group.position;
      mapCtx.fillStyle = '#7fd7ff'; mapCtx.strokeStyle = '#153643'; mapCtx.lineWidth = 1;
      mapCtx.beginPath(); mapCtx.arc(px(p.x), py(p.z), 3.2, 0, 7); mapCtx.fill(); mapCtx.stroke();
    }
  }
  // 玩家
  mapCtx.save();
  mapCtx.translate(px(player.x), py(player.z));
  mapCtx.rotate(-player.facing + Math.PI);
  mapCtx.fillStyle = '#ffffff'; mapCtx.strokeStyle = '#1c2a22'; mapCtx.lineWidth = 1;
  mapCtx.beginPath(); mapCtx.moveTo(0, -6); mapCtx.lineTo(4.5, 5); mapCtx.lineTo(0, 2.5); mapCtx.lineTo(-4.5, 5); mapCtx.closePath();
  mapCtx.fill(); mapCtx.stroke();
  mapCtx.restore();
}

/* ---------------- 主循环 ---------------- */
let moveDir = null;
let last = performance.now(), elapsed = 0, saveTimer = 0;
let interactCandidates = [];

/* 在线内力恢复：每位侠士独立回复，上限按各自 maxMp（含秘籍加成）夹取 */
let mpDirty = false;
function tickRegen(seconds) {
  if (!(seconds > 0)) return;
  mpDirty = false;
  for (let i = 0; i < heroStates.length; i++) {
    const r = regenOnline(heroStates[i].mp, maxMp(i), seconds);
    if (r.changed) { heroStates[i].mp = r.value; if (i === currentHero) mpDirty = true; }
  }
}

/* 页面隐藏/切标签：按墙钟离线结算，回来后固化时间戳，避免后台被降帧导致漏算 */
function handleVisibility() {
  const hidden = document.hidden;
  if (!hidden) {
    last = performance.now();
    if (started && !paused) settleVisibleGap();
  } else if (started) {
    hiddenAt = Date.now(); // 记录离开关卡时刻
    saveGame(); // 离开前先固化存档时间戳
  }
}
/* 轻量刷新：仅内力条，避免每帧重绘整个 HUD */
function updateMpBar() {
  const st = heroStates[currentHero];
  $('mp-fill').style.width = `${clamp(st.mp / maxMp(), 0, 1) * 100}%`;
  $('mp-text').textContent = `${Math.ceil(st.mp)} / ${maxMp()}`;
}
let hiddenAt = 0;
function settleVisibleGap() {
  const now = Date.now();
  if (!hiddenAt) { hiddenAt = now; return; }
  const settle = settleAllOffline(heroStates, i => maxMp(i), hiddenAt, now);
  hiddenAt = 0;
  if (settle.restored > 0) { updateHud(); saveGame(); }
}

function updatePlayer(dt) {
  const def = HEROES[currentHero], st = heroStates[currentHero];
  st.cd[0] = Math.max(0, st.cd[0] - dt);
  st.cd[1] = Math.max(0, st.cd[1] - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  player.hurtT = Math.max(0, player.hurtT - dt);
  if (player.attackT > 0) {
    player.attackT -= dt;
    if (!player.attackHit && player.attackT < (def.attackDuration || 0.42) * 0.55) { player.attackHit = true; applyBasicDamage(); }
  }

  let fwd = clamp((keys.w ? 1 : 0) - (keys.s ? 1 : 0) + touchMove.z, -1, 1);
  let side = clamp((keys.d ? 1 : 0) - (keys.a ? 1 : 0) + touchMove.x, -1, 1);
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  let mx = fx * fwd + rx * side, mz = fz * fwd + rz * side;
  const ml = Math.hypot(mx, mz);
  if (ml > 0.001) { mx /= ml; mz /= ml; moveDir = { x: mx, z: mz }; } else moveDir = null;

  if (player.dodgeT > 0) {
    player.dodgeT -= dt;
    const nx = player.x + player.dodgeX * 19 * dt;
    const nz = player.z + player.dodgeZ * 19 * dt;
    const fixed = world.resolveCollision(nx, nz, 0.7);
    player.x = fixed.x; player.z = fixed.z;
    player.speed = 19;
  } else {
    let spd = runSpeed() * (keys.shift ? 1.35 : 1);
    if (player.attackT > 0) spd *= 0.42;
    if (moveDir) {
      const nx = player.x + mx * spd * dt;
      const nz = player.z + mz * spd * dt;
      const fixed = world.resolveCollision(nx, nz, 0.7);
      player.x = fixed.x; player.z = fixed.z;
      player.speed = spd;
      player.facing = Math.atan2(mx, mz);
    } else player.speed = lerp(player.speed, 0, clamp(dt * 12, 0, 1));
  }

  const gy = groundHeight(player.x, player.z);
  // 记录本帧开始前是否真正腾空：走过起伏地面时 onGround 仍为 true，只是 y>gy，
  // 不应被当作“落地”。萧峰的震地只在真正跳跃/滞空落地时触发。
  const wasAirborne = !player.onGround;
  if (!player.onGround || player.y > gy) {
    player.vy -= 25 * dt;
    player.y += player.vy * dt;
    player.jumpT += dt;
    if (def.style === 'sword') player.jumpSpin += dt * 7.5;
    if (def.style === 'shadow') player.jumpSpin += dt * 2.6;
    if (player.y <= gy) {
      player.y = gy; player.vy = 0; player.onGround = true;
      player.jumpCount = 0;
      // 震地：必须同时满足「本帧前真正腾空」+「本次是萧峰主动跃击」才触发。
      // 走路下坡、地形起伏、切换角色残留标记都不会误冒光圈。
      if (def.style === 'brute' && wasAirborne && player.slamPending) {
        effects.landImpact(player.x, player.y, player.z, 0xe8c27a);
        for (const e of enemies) {
          if (e.alive && Math.hypot(e.x - player.x, e.z - player.z) < 5) {
            const dmg = e.takeDamage(8 + st.level * 2, player.x, player.z);
            damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
            addEnergy(dmg * 0.2); checkEnrage(e);
            onEnemyKilled(e);
          }
        }
      }
      player.slamPending = false; // 落地即消费，避免残留到下一次走路
      player.jumpT = 0;
    }
  } else { player.y = gy; player.onGround = true; player.slamPending = false; }

  const rig = heroRigs[currentHero];
  rig.group.position.set(player.x, player.y, player.z);
  rig.setFacing(player.facing, dt);
  if (player.attackT > 0) {
    player.mode = 'attack';
    rig.update({ mode: 'attack', attackPhase: 1 - player.attackT / (def.attackDuration || 0.42) }, elapsed, dt);
  } else if (!player.onGround) {
    player.mode = 'jump';
    const jp = clamp(1 - player.vy / def.jumpPower, 0, 1);
    rig.update({ mode: 'jump', jumpPhase: jp, jumpSpin: player.jumpSpin, runSpeed: def.runSpeed, speed: 0 }, elapsed, dt);
  } else if (player.speed > 0.6) {
    player.mode = 'run';
    rig.update({ mode: 'run', speed: player.speed, runSpeed: def.runSpeed }, elapsed, dt);
  } else {
    player.mode = 'idle';
    rig.update({ mode: 'idle' }, elapsed, dt);
  }
  rig.shadow.position.y = Math.max(0.03, gy - player.y + 0.03);

  // 药草拾取
  for (const h of herbs) {
    if (!h.collected && dist2(h.x, h.z, player.x, player.z) < 2.4 * 2.4 && quest.stage === 1) collectHerb(h);
  }

  // 交互提示：宝箱优先
  interactCandidates = npcs.filter(n => Math.hypot(n.x - player.x, n.z - player.z) < 4.2);
  const hint = $('interact-hint');
  const nearChest = chests.find(c => !c.opened && Math.hypot(c.x - player.x, c.z - player.z) < 3.2);
  if (nearChest && !dialogOpen) {
    hint.classList.add('show');
    hint.innerHTML = `按 <b>E</b> 开启${nearChest.tier === 'rare' ? '珍稀' : ''}宝箱`;
  } else if (interactCandidates.length && !dialogOpen) {
    hint.classList.add('show');
    hint.innerHTML = `按 <b>E</b> 与 ${interactCandidates[0].name} 交谈`;
  } else hint.classList.remove('show');
}

function updateCamera(dt) {
  const focus = new THREE.Vector3(player.x, player.y + 1.9, player.z);
  let allowed = cam.dist;
  const dx = Math.sin(cam.yaw), dz = Math.cos(cam.yaw);
  for (let s = 0.3; s <= 1.01; s += 0.1) {
    const px = focus.x + dx * Math.cos(cam.pitch) * cam.dist * s;
    const pz = focus.z + dz * Math.cos(cam.pitch) * cam.dist * s;
    const py = focus.y + Math.sin(cam.pitch) * cam.dist * s;
    let blocked = false;
    for (const c of world.colliders) {
      if (c.r < 2.2) continue;
      if (py < terrainHeight(c.x, c.z) + 9 && Math.hypot(px - c.x, pz - c.z) < c.r + 0.9) { blocked = true; break; }
    }
    if (blocked) { allowed = Math.max(4.5, cam.dist * (s - 0.12)); break; }
  }
  const horiz = Math.cos(cam.pitch) * allowed;
  const desired = new THREE.Vector3(
    focus.x + dx * horiz,
    focus.y + Math.sin(cam.pitch) * allowed + 0.8,
    focus.z + dz * horiz
  );
  camera.position.lerp(desired, clamp(dt * 6, 0, 1));
  cam.target.lerp(focus, clamp(dt * 8, 0, 1));
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake * 0.7;
    camera.position.z += (Math.random() - 0.5) * shake;
    shake = Math.max(0, shake - dt * 1.9);
  }
  camera.lookAt(cam.target);
}

function loop(now) {
  requestAnimationFrame(loop);
  // 墙钟与帧时钟分离：dt 仅驱动动画（clamp 防跳帧），真实间隔用于内力恢复
  const realDt = Math.min((now - last) / 1000, 0.5);
  const dt = Math.min(realDt, 0.05);
  last = now;
  quality.tick(realDt * 1000, now);
  if (!started || paused) {
    renderer.render(scene, camera);
    return;
  }
  // 在线调息：按真实经过时间恢复所有侠士内力；页面隐藏由 visibilitychange 单独结算
  tickRegen(realDt);
  const scale = hitStop > 0 ? 0.16 : 1;
  hitStop = Math.max(0, hitStop - dt);
  const gdt = dt * scale;
  elapsed += gdt;
  updatePlayer(gdt);
  for (const e of enemies) e.update(gdt, elapsed, player, { enemyAttack, camera });
  for (const n of npcs) {
    const active = quest.defs[quest.stage].target() === n;
    n.update(elapsed, active);
  }
  for (const h of herbs) h.update(elapsed);
  for (const c of chests) c.update(elapsed);
  quest.marker?.update(elapsed);
  sideQuest.marker?.update(elapsed);
  effects.update(gdt);
  world.update(elapsed, player);
  updateRemotes(dt);
  updateCamera(dt);
  updateSkillCds(dt);
  if (mpDirty) updateMpBar();
  drawMinimap();
  renderer.render(scene, camera);
  // 联机状态上报：100ms 节流，仅在联机且已加入房间时发送
  if (net.status === 'online' && net.roomId) {
    netSyncTimer += dt;
    if (netSyncTimer > 0.1) {
      netSyncTimer = 0;
      const st = heroStates[currentHero];
      net.updateState({
        heroIndex: currentHero, x: player.x, z: player.z,
        facing: player.facing, hp: Math.ceil(st.hp), mp: Math.ceil(st.mp),
        energy: Math.floor(st.energy), level: st.level, xp: st.xp,
        action: player.attackT > 0 ? 'attack' : player.mode,
      });
    }
  }
  saveTimer += dt;
  if (saveTimer > 20) { saveTimer = 0; saveGame(); }
}

/* ==================== 联机系统 ==================== */
const remotePlayers = new Map();   // playerId -> { rig, label, name, state, targetX, targetZ, facing, heroIndex }
let netSyncTimer = 0;

function remoteRigFor(heroIndex) {
  const def = HEROES[clamp(heroIndex || 0, 0, HEROES.length - 1)];
  const rig = createHumanoid({ ...def, scale: 0.98, bun: false });
  rig.group.traverse(o => { if (o.isMesh) o.castShadow = false; }); // 远端玩家不投影，省开销
  scene.add(rig.group);
  return rig;
}

function ensureRemote(playerId, state) {
  let rp = remotePlayers.get(playerId);
  if (!rp) {
    const hi = clamp(state?.heroIndex || 0, 0, HEROES.length - 1);
    rp = { rig: remoteRigFor(hi), heroIndex: hi, label: null, name: '', state: state || {},
      interp: new RemoteInterpolator(), facing: 0 };
    const label = document.createElement('div');
    label.className = 'remote-label';
    $('app').appendChild(label);
    rp.label = label;
    remotePlayers.set(playerId, rp);
  }
  return rp;
}

function removeRemote(playerId) {
  const rp = remotePlayers.get(playerId);
  if (!rp) return;
  scene.remove(rp.rig.group);
  rp.label?.remove();
  rp.interp?.reset();
  remotePlayers.delete(playerId);
}

function onPeerState(playerId, state) {
  if (!state) return;
  const rp = ensureRemote(playerId, state);
  // 切换侠士是离散事件，立即重建模型，不参与插值
  if (Number.isInteger(state.heroIndex) && state.heroIndex !== rp.heroIndex) {
    scene.remove(rp.rig.group);
    rp.rig = remoteRigFor(clamp(state.heroIndex, 0, HEROES.length - 1));
    rp.heroIndex = state.heroIndex;
  }
  if (state.hp != null) rp.state.hp = state.hp;
  // 只把有限数值写入快照缓冲（服务端合并后广播的是完整状态）
  const snap = {};
  for (const k of ['x', 'z', 'facing', 'hp', 'mp', 'energy', 'speed', 'heroIndex', 'level']) {
    if (Number.isFinite(state[k])) snap[k] = state[k];
  }
  if (!Object.keys(snap).length) return;
  const first = rp.interp.buffer.size === 0;
  rp.interp.push(snap, performance.now());
  if (first && Number.isFinite(snap.x) && Number.isFinite(snap.z)) {
    // 首个快照直接落位，避免从世界原点滑过去；同时对齐 renderTime
    rp.rig.group.position.set(snap.x, groundHeight(snap.x, snap.z), snap.z);
    if (Number.isFinite(snap.facing)) rp.facing = snap.facing;
    rp.interp.lastFrame = { x: snap.x, z: snap.z };
    rp.interp.renderTime = performance.now() - rp.interp.delay;
  }
}

function onRoster(peers) {
  const alive = new Set(peers.map(p => p.playerId));
  for (const id of [...remotePlayers.keys()]) if (!alive.has(id)) removeRemote(id);
  peers.forEach(p => {
    const rp = ensureRemote(p.playerId, p.state || {});
    rp.name = p.name || '侠士';
    rp.label.textContent = rp.name;
    if (p.state) onPeerState(p.playerId, p.state);
  });
  renderNetRoster(peers);
}

const AOI_RADIUS = 100; // 与服务端 AOI_RADIUS 一致：区域外不渲染远端模型（Net Forge 的兴趣区域思路）

function updateRemotes(dt) {
  const now = performance.now();
  for (const rp of remotePlayers.values()) {
    // 快照插值：渲染在「过去」，用两个已到达快照之间插值，天然吸收抖动与乱序
    const s = rp.interp.sample(now);
    const moving = !!(s && s.moving);
    if (s && Number.isFinite(s.x) && Number.isFinite(s.z)) {
      rp.rig.group.position.set(s.x, groundHeight(s.x, s.z), s.z);
      if (Number.isFinite(s.facing)) rp.facing = s.facing;
    }
    // AOI：超出兴趣区域隐藏模型/名牌并跳过动画，靠近后服务端恢复转发即自动出现
    const inAoi = Math.hypot(rp.rig.group.position.x - player.x,
                             rp.rig.group.position.z - player.z) <= AOI_RADIUS;
    rp.rig.group.visible = inAoi;
    if (!inAoi) { rp.label.style.display = 'none'; continue; }
    rp.rig.setFacing(rp.facing, dt);
    rp.rig.update({ mode: moving ? 'run' : 'idle', speed: moving ? 6 : 0, runSpeed: 8 }, elapsed, dt);
    // 名牌跟随投影
    const v = new THREE.Vector3(rp.rig.group.position.x, groundHeight(rp.rig.group.position.x, rp.rig.group.position.z) + 2.9, rp.rig.group.position.z).project(camera);
    if (v.z > 1) { rp.label.style.display = 'none'; }
    else {
      rp.label.style.display = '';
      rp.label.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth}px`;
      rp.label.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  }
}

const net = new NetClient({
  onStatus(status) {
    const badge = $('net-badge');
    const statusText = { offline: '单机', connecting: '连接中…', online: '已联机', reconnecting: '重连中…', error: '单机模式' };
    badge.textContent = statusText[status] || status;
    badge.className = `panel net-badge ${status === 'online' ? 'online' : 'offline'} hidden`;
    if (status === 'online' || status === 'reconnecting') badge.classList.remove('hidden');
    $('net-status').textContent = statusText[status] || status;
    $('net-status').className = `net-status ${status}`;
    if (status === 'online') toast('已接入联机江湖', 'good');
  },
  onRooms(rooms) { renderNetRooms(rooms); },
  onRoster(peers) { onRoster(peers); },
  onPeerState(pid, state) { onPeerState(pid, state); },
  onPeerLeft(pid) { removeRemote(pid); },
  onWelcome(m) {
    $('net-self').textContent = `${m.playerId?.slice(0, 6) || ''}`;
  },
  onRoomJoined(rid) {
    toast(`已加入房间 ${rid.slice(0, 6)}`, 'good');
    $('net-current-room').textContent = rid.slice(0, 8);
    $('net-watch-tip').textContent = '';
  },
  onWatching(rid) {
    toast('已转为旁观，可查看同场侠士', 'good');
    $('net-current-room').textContent = rid.slice(0, 8);
    $('net-watch-tip').textContent = '（旁观中）';
  },
  onRoomFull(m) {
    // 借鉴 DISCBALL3D：满员不让进就自动转旁观，不把用户挡在门外
    net.watchRoom(m.roomId, $('net-password').value.trim());
  },
  onError(msg) { toast(msg, 'bad'); },
});

const escHtml = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function roomPassword(locked) {
  let pwd = $('net-password').value.trim();
  // 口令房优先用输入框；没填则弹窗询问，避免误入
  if (locked && !pwd) pwd = window.prompt('该房间设有口令，请输入', '') || '';
  return pwd;
}

function renderNetRooms(rooms) {
  const box = $('net-rooms');
  if (!rooms.length) { box.innerHTML = '<div class="room-item"><small>暂无房间，创建一个吧</small></div>'; return; }
  box.innerHTML = rooms.map(r => `
    <div class="room-item">
      <div class="grow"><b>${escHtml(r.name || '无名房间')}</b> <small>· ${r.count} 人 ${r.hasPassword ? '🔒 需口令' : ''}</small></div>
      <button data-room="${r.id}" data-lock="${r.hasPassword ? 1 : 0}">加入</button>
      <button data-watch="${r.id}" data-lock="${r.hasPassword ? 1 : 0}">旁观</button>
    </div>`).join('');
  box.querySelectorAll('button[data-room]').forEach(b => {
    b.addEventListener('click', () => net.joinRoom(b.dataset.room, roomPassword(b.dataset.lock === '1')));
  });
  box.querySelectorAll('button[data-watch]').forEach(b => {
    b.addEventListener('click', () => net.watchRoom(b.dataset.watch, roomPassword(b.dataset.lock === '1')));
  });
}

function renderNetRoster(peers) {
  const box = $('net-players');
  box.innerHTML = peers.length ? peers.map(p => {
    const st = p.state || {};
    const hi = clamp(st.heroIndex || 0, 0, HEROES.length - 1);
    return `<div class="player-item">
      <span class="player-glyph">${HEROES[hi].glyph}</span>
      <div class="grow"><b>${escHtml(p.name || '侠士')}</b> <small>Lv.${st.level || 1} · ${HEROES[hi].name}</small></div>
      <span class="player-dot ${p.online === false ? 'off' : ''}"></span>
    </div>`;
  }).join('') : '<div class="player-item"><small>房间内暂无其他侠士</small></div>';
}

function setupNetUi() {
  $('net-btn').addEventListener('click', () => $('net-panel').classList.remove('hidden'));
  $('net-close').addEventListener('click', () => $('net-panel').classList.add('hidden'));
  $('net-connect').addEventListener('click', () => {
    if (net.status === 'online' || net.status === 'connecting') return;
    net.connect();
  });
  $('net-create').addEventListener('click', () => {
    if (net.status !== 'online') { toast('请先连接联机服务', 'bad'); return; }
    net.createRoom('江湖客栈', $('net-password').value.trim());
  });
  $('net-refresh').addEventListener('click', () => net.refreshRooms());
  $('net-invite').addEventListener('click', () => {
    if (!net.roomId) { toast('请先加入或创建房间', 'bad'); return; }
    const u = new URL(location.href);
    u.searchParams.set('room', net.roomId);
    u.searchParams.delete('pwd');
    const link = u.toString();
    const fallback = () => { try { window.prompt('复制邀请链接发给同好', link); } catch {} };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link)
        .then(() => toast('邀请链接已复制，发给同好即可同场', 'good')).catch(fallback);
    } else fallback();
  });
  $('net-watch').addEventListener('click', () => {
    if (net.status !== 'online') { toast('请先连接联机服务', 'bad'); return; }
    if (!net.roomId) { toast('请先加入房间，或用列表中的「旁观」', 'bad'); return; }
    net.watchRoom(net.roomId, $('net-password').value.trim());
  });
  $('net-leave').addEventListener('click', () => {
    net.leaveRoom(); $('net-watch-tip').textContent = ''; toast('已离开房间');
  });
  $('net-badge').addEventListener('click', () => {
    $('net-panel').classList.remove('hidden');
    net.refreshRooms();
  });
}

function toggleHelp() {
  if (!started) return;
  if (bagOpen) toggleBag();
  paused = !paused;
  $('help').classList.toggle('hidden', !paused);
}

/* ---------------- 启动 ---------------- */
function begin(useSave) {
  if (useSave && loadGame()) {
    heroRigs.forEach((r, i) => { r.group.visible = i === currentHero; });
    const rig = heroRigs[currentHero];
    rig.group.position.set(player.x, player.y, player.z);
    rig.setFacing(player.facing, 1, true);
    refreshMarker(); refreshSideMarker();
    toast('已续上上次江湖进度', 'good');
    if (legacyLoaded) { legacyLoaded = false; setTimeout(() => toast('旧存档已兼容升级为当前版本', 'good'), 800); }
  } else {
    heroRigs.forEach((r, i) => { r.group.visible = i === 0; });
    toast('主线开启 · 前往牛家村村长家打听消息', 'good');
  }
  updateHud(); updateQuestUi();
  if (useSave && offlineReport && offlineReport.restored > 0.5) {
    const mins = Math.max(1, Math.round(offlineReport.seconds / 60));
    toast(`闭关调息 ${mins} 分钟，内力回复 ${Math.ceil(offlineReport.restored)} 点`, 'good');
  }
  offlineReport = null;
  cam.target.set(player.x, player.y + 1.9, player.z);
  camera.position.set(player.x + Math.sin(cam.yaw) * 12, player.y + 7, player.z + Math.cos(cam.yaw) * 12);
  camera.lookAt(cam.target);
  $('intro').classList.add('hidden');
  started = true; paused = false; bagOpen = false;
  $('bag').classList.add('hidden');
  $('help').classList.add('hidden');
  initAudio(); sfx.level();
  saveGame();
}

function boot() {
  heroRigs[0].group.visible = true;
  heroRigs[0].group.position.set(player.x, player.y, player.z);
  heroRigs[0].setFacing(player.facing, 1, true);
  updateHud(); updateQuestUi(); refreshMarker();
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (d && Number.isFinite(d.v) && d.v <= 3) $('continue-btn').classList.remove('hidden');
  } catch { /* 忽略 */ }
  document.querySelectorAll('.hero-btn').forEach(b => b.addEventListener('click', () => switchHero(+b.dataset.hero)));
  document.querySelectorAll('.skill-slot').forEach((s, i) => s.addEventListener('click', () => { if (!paused && !bagOpen) i === 2 ? castUltimate() : castSkill(i); }));
  $('start-btn').addEventListener('click', () => begin(false));
  $('continue-btn').addEventListener('click', () => begin(true));
  $('resume-btn').addEventListener('click', toggleHelp);
  $('bag-btn').addEventListener('click', toggleBag);
  $('bag-close').addEventListener('click', toggleBag);
  setupTouch();
  setupNetUi();
  // 邀请链接 ?room=xxx 自动接入（借鉴 DISCBALL3D「join a room from a link」）
  try {
    const params = new URLSearchParams(location.search);
    const inviteRoom = params.get('room');
    if (inviteRoom) {
      const pwd = params.get('pwd') || '';
      $('net-panel').classList.remove('hidden');
      $('net-password').value = pwd;
      toast('检测到邀请链接，正在接入江湖…', 'good');
      net.connect();
      let tries = 0;
      const tryJoin = () => {
        if (net.status === 'online') net.joinRoom(inviteRoom, pwd);
        else if (net.status !== 'error' && ++tries < 40) setTimeout(tryJoin, 200);
      };
      setTimeout(tryJoin, 200);
      history.replaceState(null, '', location.pathname);
    }
  } catch { /* 无 URL / history 能力时忽略 */ }
  window.addEventListener('beforeunload', () => { saveGame(); net.disconnect(); });
  document.addEventListener('visibilitychange', handleVisibility);
  window.__game = {
    player, quest, sideQuest, profile, heroStates, enemies, npcs, herbs, chests, manuals, elixirs, effects, world, net, remotePlayers, quality,
    switchHero, castSkill, castUltimate, useElixir, usePotion, interact, openChest, learnManual, collectHerb, saveGame, loadGame,
    onEnemyKilled, checkEnrage, toggleBag,
    get energy() { return heroStates[currentHero].energy; },
    setEnergy(v) { heroStates[currentHero].energy = clamp(v, 0, 100); updateHud(); },
    get qualityStats() { return quality.stats; },
  };
  // 预热着色器：开场前把材质编译掉，避免首次释放绝学/奥义特效时卡顿
  prewarmShaders(renderer, scene, camera);
  requestAnimationFrame(loop);
}
boot();
