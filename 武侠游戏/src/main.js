import * as THREE from 'three';
import {
  WORLD_SIZE, LOCATIONS, NPC_SPOTS, HERB_SPOTS, ENEMY_SPOTS,
  terrainHeight, clamp, lerp, dist2, riverZ, insideBounds,
} from './config.js';
import { buildWorld, groundHeight, BRIDGE } from './world.js';
import {
  HEROES, createHeroRigs, createEnemy, createNpc, createHerb, createQuestMarker,
} from './actors.js';
import { Effects } from './effects.js';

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

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
const world = buildWorld(scene);
const effects = new Effects(scene);

const heroRigs = createHeroRigs(scene);
const enemies = ENEMY_SPOTS.map(s => createEnemy(scene, s));
const npcs = NPC_SPOTS.map(s => createNpc(scene, s));
const herbs = HERB_SPOTS.map(s => createHerb(scene, s));

/* ---------------- 游戏状态 ---------------- */
const profile = { level: 1, xp: 0, coins: 0 };
const heroStates = HEROES.map(h => ({ hp: h.hp, mp: h.mp, cd: [0, 0] }));
let currentHero = 0;
let started = false;
let paused = false;
let energy = 0;
let potions = 2;
let hitStop = 0;
let shake = 0;
let touchMove = { x: 0, z: 0 };
const SAVE_KEY = 'jianghu-fengyun-save-v2';
const sideQuest = { stage: 0, kills: 0, active: false, done: false, marker: null };

const player = {
  x: 0, z: 5, y: groundHeight(0, 5),
  vy: 0, onGround: true, facing: Math.PI,
  attackT: 0, attackHit: false, jumpT: 0, jumpSpin: 0, jumpCount: 0,
  dodgeT: 0, dodgeX: 0, dodgeZ: 0, invuln: 0, hurtT: 0,
  speed: 0, mode: 'idle',
};

const quest = {
  stage: 0, herbs: 0, kills: 0, bossDead: false, marker: null,
  defs: [
    { title: '初入江湖', obj: '前往青溪村，与村长打听失窃剑谱之事', target: () => npcs.find(n => n.id === 'elder') },
    { title: '采药济世', obj: '采集三株云雾草（药农阿禾知道它们在何处）', target: () => npcs.find(n => n.id === 'herbalist') },
    { title: '黑风寨的阴谋', obj: '赶赴黑风寨，击退四名山贼', target: () => ({ x: LOCATIONS.camp.x, z: LOCATIONS.camp.z }) },
    { title: '寨主之怒', obj: '击败黑风寨主萧烈，夺回残卷线索', target: () => enemies.find(e => e.type === 'boss') },
    { title: '剑谱归位', obj: '前往藏经阁，将线索交给守阁老人', target: () => npcs.find(n => n.id === 'master') },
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
function maxHp(i = currentHero) { return HEROES[i].hp + (profile.level - 1) * 16; }
function maxMp(i = currentHero) { return HEROES[i].mp + (profile.level - 1) * 9; }
function atk() { return HEROES[currentHero].atk + (profile.level - 1) * 3; }

function addEnergy(n) {
  energy = clamp(energy + n, 0, 100);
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
  toast('黑风寨主狂暴！攻势更猛，小心应对', 'bad');
  sfx.impact();
  shake = Math.max(shake, 0.5);
}

function saveGame() {
  if (!started) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 2,
      profile,
      heroStates: heroStates.map(s => ({ hp: s.hp, mp: s.mp, cd: s.cd })),
      currentHero, energy, potions,
      player: { x: player.x, y: player.y, z: player.z, facing: player.facing },
      quest: { stage: quest.stage, herbs: quest.herbs, kills: quest.kills, bossDead: quest.bossDead },
      sideQuest: { stage: sideQuest.stage, kills: sideQuest.kills, active: sideQuest.active, done: sideQuest.done },
      herbs: herbs.map(h => h.collected),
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
    if (!d || d.v !== 2) return false;
    Object.assign(profile, d.profile);
    d.heroStates.forEach((s, i) => Object.assign(heroStates[i], s));
    currentHero = clamp(d.currentHero || 0, 0, HEROES.length - 1);
    energy = d.energy || 0;
    potions = d.potions ?? 2;
    Object.assign(player, d.player);
    Object.assign(quest, d.quest);
    Object.assign(sideQuest, d.sideQuest);
    herbs.forEach((h, i) => { h.collected = !!d.herbs?.[i]; h.group.visible = !h.collected; });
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
    return true;
  } catch { return false; }
}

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

function gainXp(n) {
  profile.xp += n;
  const need = 100 + (profile.level - 1) * 60;
  if (profile.xp >= need) {
    profile.xp -= need;
    profile.level++;
    heroStates.forEach((s, i) => { s.hp = Math.min(maxHp(i), s.hp + 45); s.mp = Math.min(maxMp(i), s.mp + 30); });
    toast(`修为精进！升至 Lv.${profile.level}，气血内力回复`, 'good');
    sfx.level();
  }
  updateHud();
  saveGame();
}

/* ---------------- 输入 ---------------- */
const keys = {};
let mouseDown = false, dragging = false, lastX = 0, lastY = 0;
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'escape') { toggleHelp(); return; }
  if (!started || paused) return;
  keys[k] = true;
  if (dialogOpen) return;
  if (k === ' ') { e.preventDefault(); tryJump(); }
  if (k === 'j') castSkill(0);
  if (k === 'k') castSkill(1);
  if (k === 'l') castUltimate();
  if (k === 'r') usePotion();
  if (k === 'q') dodge();
  if (k === 'e') interact();
  if (k === '1' || k === '2' || k === '3') switchHero(+k - 1);
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousedown', e => {
  if (!started || paused || dialogOpen) return;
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
      if (!started || paused || dialogOpen) return;
      const a = b.dataset.act;
      if (a === 'jump') tryJump();
      else if (a === 'attack') basicAttack();
      else if (a === 'skill0') castSkill(0);
      else if (a === 'skill1') castSkill(1);
      else if (a === 'ultimate') castUltimate();
      else if (a === 'potion') usePotion();
      else if (a === 'interact') interact();
      else if (a === 'switch') switchHero((currentHero + 1) % HEROES.length);
    });
  });
}

/* ---------------- 动作与战斗 ---------------- */
function tryJump() {
  if (!player.onGround && !(HEROES[currentHero].style === 'shadow' && player.jumpCount < 2)) return;
  player.vy = HEROES[currentHero].jumpPower;
  player.onGround = false;
  player.jumpCount++;
  player.jumpT = 0;
  player.jumpSpin = 0;
  sfx.jump();
  if (HEROES[currentHero].style === 'shadow' && player.jumpCount === 2) {
    effects.afterimage(player.x, player.y, player.z, player.facing, 0x9b7fc4);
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

function basicAttack() {
  if (player.attackT > 0 || player.dodgeT > 0) return;
  player.attackT = 0.42; player.attackHit = false;
  effects.slash(player.x, player.y, player.z, player.facing, HEROES[currentHero].id === 'liu' ? 0xe3c9ff : 0xffedb0);
  sfx.slash();
}

function applyBasicDamage() {
  const range = HEROES[currentHero].weapon === 'staff' ? 3.8 : 3.2;
  let hit = false;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - player.x, e.z - player.z);
    const a = Math.atan2(e.x - player.x, e.z - player.z);
    if (d < range && angleDiff(a, player.facing) < 1.05) {
      const dmg = e.takeDamage(atk(), player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
      effects.burst(e.x, terrainHeight(e.x, e.z) + 1.5, e.z, 0xffcf80, 7, 2.5);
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
      const dmg = e.takeDamage(atk() * mult + profile.level * 2, player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 2.9, e.z, dmg, mult > 2.5 ? 'crit' : '');
      effects.burst(e.x, terrainHeight(e.x, e.z) + 1.5, e.z, 0xffe39a, 10, 3.4);
      addEnergy(dmg * 0.16);
      checkEnrage(e);
      any = true;
      onEnemyKilled(e);
    }
    if (any) { sfx.hit(); hitFeedback(1.1); }
  };

  if (key === 'shen0') {
    effects.wave(player.x, player.y, player.z, player.facing, 0xa9ecff, { speed: 22, range: 20 });
    hitEnemies(19, 2.1, true, 0.5);
  } else if (key === 'shen1') {
    effects.swordBurst(player.x, player.y, player.z);
    effects.ring(player.x, player.z, 11, 0xbfe9ff, 0.75);
    hitEnemies(11, 3.4, false);
  } else if (key === 'tie0') {
    effects.ring(player.x, player.z, 9, 0xe8c27a, 0.55);
    hitEnemies(9, 1.9, false);
  } else if (key === 'tie1') {
    effects.ring(player.x, player.z, 13, 0xff9d55, 0.85);
    effects.burst(player.x, player.y + 0.2, player.z, 0xffb45e, 26, 6);
    hitEnemies(13, 3.2, false);
    for (const e of enemies) if (e.alive && Math.hypot(e.x - player.x, e.z - player.z) < 13) e.cooldown = 1.8;
  } else if (key === 'liu0') {
    const targets = enemies.filter(e => e.alive && dist2(e.x, e.z, player.x, player.z) < 24 * 24)
      .sort((a, b) => dist2(a.x, a.z, player.x, player.z) - dist2(b.x, b.z, player.x, player.z)).slice(0, 5);
    if (!targets.length) toast('附近没有目标', 'bad');
    targets.forEach((e, i) => setTimeout(() => {
      if (!e.alive) return;
      effects.needle(new THREE.Vector3(player.x, player.y + 1.5, player.z), e, 0xdff4ff, () => {
        const dmg = e.takeDamage(atk() * 1.35 + profile.level, player.x, player.z);
        damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
        effects.burst(e.x, terrainHeight(e.x, e.z) + 1.4, e.z, 0xcfe9ff, 8, 2.5);
        addEnergy(dmg * 0.16);
        checkEnrage(e);
        onEnemyKilled(e);
      });
    }, i * 90));
  } else if (key === 'liu1') {
    const dx = Math.sin(player.facing), dz = Math.cos(player.facing);
    for (let i = 1; i <= 5; i++) {
      const px = player.x + dx * i * 1.6, pz = player.z + dz * i * 1.6;
      setTimeout(() => effects.afterimage(px, groundHeight(px, pz), pz, player.facing, 0x9b7fc4), i * 35);
    }
    const nx = player.x + dx * 8, nz = player.z + dz * 8;
    const fixed = world.resolveCollision(nx, nz, 0.8);
    player.x = fixed.x; player.z = fixed.z; player.y = groundHeight(fixed.x, fixed.z);
    player.invuln = 0.6;
    for (const e of enemies) {
      if (!e.alive) continue;
      const t = clamp(((e.x - player.x) * dx + (e.z - player.z) * dz) / 8, 0, 1);
      const cx = player.x - dx * 8 + dx * 8 * t, cz = player.z - dz * 8 + dz * 8 * t;
      if (Math.hypot(e.x - cx, e.z - cz) < 2.8) {
        const dmg = e.takeDamage(atk() * 2.8 + profile.level * 2, player.x, player.z);
        damageNumber(e.x, terrainHeight(e.x, e.z) + 2.9, e.z, dmg, 'crit');
        addEnergy(dmg * 0.16);
        checkEnrage(e);
        onEnemyKilled(e);
      }
    }
    effects.burst(player.x, player.y + 1.3, player.z, 0xc9a8ff, 18, 4);
  }
  updateHud();
}

function usePotion() {
  if (!started) return;
  if (potions <= 0) { toast('金疮药已用尽', 'bad'); return; }
  const st = heroStates[currentHero];
  if (st.hp >= maxHp()) { toast('气血充盈，无须服药', 'bad'); return; }
  potions--;
  const heal = Math.ceil(maxHp() * 0.45);
  st.hp = Math.min(maxHp(), st.hp + heal);
  effects.heal(player.x, player.y, player.z);
  damageNumber(player.x, player.y + 2.7, player.z, heal, 'heal');
  sfx.potion();
  toast(`服下金疮药，恢复 ${heal} 点气血`, 'good');
  updateHud();
}

function castUltimate() {
  if (!started || paused || dialogOpen) return;
  const def = HEROES[currentHero];
  if (energy < 100) { toast(`奥义尚未蓄满（${Math.floor(energy)}/100）`, 'bad'); return; }
  energy = 0;
  sfx.ultimate();
  hitFeedback(2.2);
  player.invuln = Math.max(player.invuln, 1.3);
  effects.beam(player.x, player.y, player.z, def.id === 'liu' ? 0xf0b6e0 : 0xffe6a6);
  const hitAll = (radius, mult, stun = 0.8) => {
    for (const e of enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.x - player.x, e.z - player.z) > radius) continue;
      const dmg = e.takeDamage(atk() * mult + profile.level * 3, player.x, player.z);
      damageNumber(e.x, terrainHeight(e.x, e.z) + 3.1, e.z, dmg, 'crit');
      e.cooldown = Math.max(e.cooldown, stun);
      checkEnrage(e);
      onEnemyKilled(e);
    }
  };
  if (def.id === 'shen') {
    effects.swordRain(player.x, player.y, player.z, 15);
    effects.ring(player.x, player.z, 15, 0xbfe9ff, 1.1);
    hitAll(15, 5.2, 1.4);
  } else if (def.id === 'tie') {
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
  if (Math.random() < (e.type === 'boss' || e.type === 'elite' ? 0.85 : 0.32)) {
    potions++;
    toast('拾得金疮药 ×1', 'good');
  }
  if (sideQuest.active && !sideQuest.done && e.type === 'rogue') {
    sideQuest.kills++;
    if (sideQuest.kills >= 3) toast('刀客已除，去找琴娘复命', 'good');
    updateQuestUi();
  }
  if (sideQuest.active && !sideQuest.done && e.type === 'elite') {
    sideQuest.done = true;
    sideQuest.stage = 2;
    profile.coins += 200; gainXp(160);
    toast('支线完成 · 听雨谷重归安宁，获得 200 文钱', 'good');
    if (sideQuest.marker) sideQuest.marker.dispose();
    updateQuestUi();
  }
  if (quest.stage === 3 && e.type === 'boss') {
    quest.bossDead = true;
    toast('夺回《玄天剑谱》残卷线索！前往藏经阁', 'good');
    advanceQuest(4);
  } else if (quest.stage === 2 && e.type === 'bandit') {
    quest.kills++;
    updateQuestUi();
    if (quest.kills >= 4) {
      toast('山贼已退，寨主萧烈现身！', 'good');
      advanceQuest(3);
    }
  }
}

function enemyAttack(e) {
  if (player.invuln > 0 || !started || paused) return;
  const dmg = Math.round(e.atk * (1 - (profile.level - 1) * 0.015));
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
    toast('你被击倒，幸得村人相救，已在青溪村醒来', 'bad');
  }
}

/* ---------------- 任务与对话 ---------------- */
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
  if (!sideQuest.active) side = '支线 · 听雨谷的琴声（找游侠陆霜打听）';
  else if (sideQuest.done) side = '支线已完成 · 听雨谷的琴声';
  else if (sideQuest.kills >= 3) side = '支线 · 回去找琴娘复命';
  else side = `支线 · 清除听雨谷刀客 ${sideQuest.kills}/3`;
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
        '少侠，青溪村世代守护的《玄天剑谱》残卷，昨夜被黑风寨的人夺走了。老朽深知三位身怀绝技，却不知可愿替全村百姓走这一遭？',
        [{ label: '接过托付', action: () => { advanceQuest(1); toast('目标：采集三株云雾草，先去问问药农阿禾', 'good'); } }, { label: '再想想' }]);
    } else if (quest.stage >= 5) {
      openDialog(nearest, '剑谱归位，青溪村得以安宁。江湖路远，少侠日后务必保重！', [{ label: '告辞' }]);
    } else {
      openDialog(nearest, '山贼凶悍，少侠千万小心。村西药农阿禾常年在林中采药，或许能帮你辨明云雾草。', [{ label: '知道了' }]);
    }
  } else if (nearest.id === 'herbalist') {
    openDialog(nearest,
      '云雾草喜欢长在阴湿的林边。村西、北坡、溪畔都有，叶片泛着淡淡的青光，走近便能采到。',
      [{ label: '多谢指点', action: () => { if (quest.stage === 1) toast('已标出药草大致方位', 'good'); } }, { label: '顺便聊两句' }]);
  } else if (nearest.id === 'guard') {
    openDialog(nearest,
      '江湖争斗，靠的不只是蛮力。沈砚剑气凌厉，铁霸棍法刚猛，柳青影身法如影——切换同伴、活用绝学，才可立于不败。',
      [{ label: '劳烦疗伤', action: () => {
        const heal = Math.ceil(maxHp() * 0.35);
        s.hp = Math.min(maxHp(), s.hp + heal); s.mp = maxMp();
        effects.heal(player.x, player.y, player.z);
        damageNumber(player.x, player.y + 2.6, player.z, heal, 'heal');
        toast(`伤势已愈，恢复 ${heal} 点气血`, 'good'); sfx.pickup(); updateHud();
      } }, { label: '听雨谷的琴声', action: () => {
        if (!sideQuest.active) {
          sideQuest.active = true; sideQuest.stage = 1;
          toast('支线开启 · 前往听雨谷清除三名刀客', 'good');
          refreshSideMarker(); updateQuestUi(); saveGame();
        } else toast('你已接下这桩委托', '');
      } }, { label: '后会有期' }]);
  } else if (nearest.id === 'qin') {
    if (!sideQuest.active) {
      openDialog(nearest, '谷外刀客扰民，琴声也乱了。若有人肯替我驱散他们，我愿以一曲相赠。', [{ label: '我来处理', action: () => {
        sideQuest.active = true; sideQuest.stage = 1;
        toast('支线开启 · 清除听雨谷刀客', 'good');
        refreshSideMarker(); updateQuestUi(); saveGame();
      } }, { label: '告辞' }]);
    } else if (sideQuest.kills >= 3 && !sideQuest.done) {
      openDialog(nearest, '刀客已退，谷中重归清静。这一曲《听雨》，便赠予少侠。', [{ label: '收下琴音', action: () => {
        sideQuest.done = true; sideQuest.stage = 2;
        profile.coins += 120; gainXp(90);
        if (sideQuest.marker) sideQuest.marker.dispose();
        updateQuestUi(); saveGame();
      } }]);
    } else if (sideQuest.done) {
      openDialog(nearest, '琴音常在，江湖路长。愿少侠每次听雨，都能想起这一方山谷。', [{ label: '告辞' }]);
    } else {
      openDialog(nearest, '谷中刀客尚未肃清，还请少侠留意。', [{ label: '知道了' }]);
    }
  } else if (nearest.id === 'master') {
    if (quest.stage === 4 && quest.bossDead) {
      openDialog(nearest,
        '残卷既归，老朽便将守了半生的剑谱心法补全赠你。江湖风云，从此有你一席之地。',
        [{ label: '接过剑谱', action: () => {
          advanceQuest(5);
          profile.coins += 300; gainXp(220);
          toast('主线完成！获得《玄天剑谱》与 300 文钱', 'good');
        } }, { label: '容我准备' }]);
    } else {
      openDialog(nearest, '藏经阁典籍万千，皆有缘者得之。想取剑谱，先问过自己的剑心。', [{ label: '领教' }]);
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
    toast(`采得云雾草（${quest.herbs}/3）`, 'good');
    updateQuestUi();
    if (quest.herbs >= 3) {
      toast('药草已齐，赶往黑风寨！', 'good');
      advanceQuest(2);
    }
  } else toast('采得一株云雾草', 'good');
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
  toast(`切换同伴 · ${HEROES[i].name}`, '');
  updateHud();
}
function updateHud() {
  const def = HEROES[currentHero], st = heroStates[currentHero];
  $('portrait').textContent = def.glyph;
  $('hero-name').textContent = def.name;
  $('hero-title').textContent = def.title;
  $('level').textContent = `Lv.${profile.level}`;
  $('exp').textContent = `${profile.xp} / ${100 + (profile.level - 1) * 60}`;
  $('hp-fill').style.width = `${clamp(st.hp / maxHp(), 0, 1) * 100}%`;
  $('mp-fill').style.width = `${clamp(st.mp / maxMp(), 0, 1) * 100}%`;
  $('hp-text').textContent = `${Math.ceil(st.hp)} / ${maxHp()}`;
  $('mp-text').textContent = `${Math.ceil(st.mp)} / ${maxMp()}`;
  $('energy-fill').style.width = `${clamp(energy / 100, 0, 1) * 100}%`;
  $('energy-text').textContent = `奥义 ${Math.floor(energy)} / 100`;
  $('potion-count').textContent = potions;
  document.querySelectorAll('.hero-btn').forEach(b => b.classList.toggle('active', +b.dataset.hero === currentHero));
  def.skills.forEach((s, i) => {
    $(`skill-icon-${i}`).textContent = s.glyph;
    $(`skill-name-${i}`).textContent = s.name;
  });
  $('skill-icon-2').textContent = def.ultimate.glyph;
  $('skill-name-2').textContent = def.ultimate.name;
  $('skill-2').classList.toggle('ready', energy >= 100);
}
function updateSkillCds(dt) {
  const st = heroStates[currentHero];
  for (let i = 0; i < 2; i++) {
    const slot = $(`skill-${i}`), v = st.cd[i];
    if (v > 0) { slot.classList.add('cooling'); $(`cd-${i}`).textContent = v.toFixed(1); }
    else slot.classList.remove('cooling');
  }
  $('cd-2').textContent = energy >= 100 ? '' : `${Math.floor(energy)}%`;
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

function updatePlayer(dt) {
  const def = HEROES[currentHero], st = heroStates[currentHero];
  st.cd[0] = Math.max(0, st.cd[0] - dt);
  st.cd[1] = Math.max(0, st.cd[1] - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  player.hurtT = Math.max(0, player.hurtT - dt);
  if (player.attackT > 0) {
    player.attackT -= dt;
    if (!player.attackHit && player.attackT < 0.24) { player.attackHit = true; applyBasicDamage(); }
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
    let spd = def.runSpeed * (keys.shift ? 1.35 : 1);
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
  if (!player.onGround || player.y > gy) {
    player.vy -= 25 * dt;
    player.y += player.vy * dt;
    player.jumpT += dt;
    if (def.style === 'sword') player.jumpSpin += dt * 7.5;
    if (def.style === 'shadow') player.jumpSpin += dt * 2.6;
    if (player.y <= gy) {
      player.y = gy; player.vy = 0; player.onGround = true;
      player.jumpCount = 0;
      if (def.style === 'brute') {
        effects.ring(player.x, player.z, 6, 0xe8c27a, 0.45);
        for (const e of enemies) {
          if (e.alive && Math.hypot(e.x - player.x, e.z - player.z) < 5) {
            const dmg = e.takeDamage(8 + profile.level * 2, player.x, player.z);
            damageNumber(e.x, terrainHeight(e.x, e.z) + 2.8, e.z, dmg);
            addEnergy(dmg * 0.2); checkEnrage(e);
            onEnemyKilled(e);
          }
        }
      }
    }
  } else { player.y = gy; player.onGround = true; }

  const rig = heroRigs[currentHero];
  rig.group.position.set(player.x, player.y, player.z);
  rig.setFacing(player.facing, dt);
  if (player.attackT > 0) {
    player.mode = 'attack';
    rig.update({ mode: 'attack', attackPhase: 1 - player.attackT / 0.42 }, elapsed, dt);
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

  // 交互提示
  interactCandidates = npcs.filter(n => Math.hypot(n.x - player.x, n.z - player.z) < 4.2);
  const hint = $('interact-hint');
  if (interactCandidates.length && !dialogOpen) {
    hint.classList.add('show');
    hint.innerHTML = `按 <b>E</b> 与 ${interactCandidates[0].name} 交谈`;
  } else hint.classList.remove('show');
}

function updateCamera(dt) {
  const focus = new THREE.Vector3(player.x, player.y + 1.9, player.z);
  // 避免镜头穿进大型建筑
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
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!started || paused) {
    renderer.render(scene, camera);
    return;
  }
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
  quest.marker?.update(elapsed);
  sideQuest.marker?.update(elapsed);
  effects.update(gdt);
  world.update(elapsed);
  updateCamera(dt);
  updateSkillCds(dt);
  drawMinimap();
  renderer.render(scene, camera);
  saveTimer += dt;
  if (saveTimer > 20) { saveTimer = 0; saveGame(); }
}

function toggleHelp() {
  if (!started) return;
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
  } else {
    heroRigs.forEach((r, i) => { r.group.visible = i === 0; });
    toast('主线开启 · 前往村长家打听消息', 'good');
  }
  updateHud(); updateQuestUi();
  cam.target.set(player.x, player.y + 1.9, player.z);
  camera.position.set(player.x + Math.sin(cam.yaw) * 12, player.y + 7, player.z + Math.cos(cam.yaw) * 12);
  camera.lookAt(cam.target);
  $('intro').classList.add('hidden');
  started = true; paused = false;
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
    if (d && d.v === 2) $('continue-btn').classList.remove('hidden');
  } catch { /* 忽略 */ }
  document.querySelectorAll('.hero-btn').forEach(b => b.addEventListener('click', () => switchHero(+b.dataset.hero)));
  document.querySelectorAll('.skill-slot').forEach((s, i) => s.addEventListener('click', () => i === 2 ? castUltimate() : castSkill(i)));
  $('start-btn').addEventListener('click', () => begin(false));
  $('continue-btn').addEventListener('click', () => begin(true));
  $('resume-btn').addEventListener('click', toggleHelp);
  setupTouch();
  window.addEventListener('beforeunload', saveGame);
  window.__game = {
    player, quest, sideQuest, profile, heroStates, enemies, npcs, herbs, effects, world,
    switchHero, castSkill, castUltimate, usePotion, interact, collectHerb, saveGame, loadGame,
    onEnemyKilled, checkEnrage,
    get energy() { return energy; }, get potions() { return potions; },
    setEnergy(v) { energy = clamp(v, 0, 100); updateHud(); },
  };
  requestAnimationFrame(loop);
}
boot();
