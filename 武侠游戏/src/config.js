export const WORLD_SIZE = 260;
export const WORLD_HALF = WORLD_SIZE / 2;

/* ===================== 金庸武侠世界观 ===================== */
export const LOCATIONS = {
  village: { x: 0, z: 0, r: 30, name: '牛家村' },
  camp: { x: 78, z: -62, r: 24, name: '白驼山' },
  tower: { x: -72, z: 70, r: 22, name: '少林藏经阁' },
  valley: { x: 58, z: 58, r: 26, name: '桃花岛' },
};

export const NPC_SPOTS = [
  { id: 'elder', name: '牛家村长', title: '牛家村村长', glyph: '村', x: -4, z: -11, color: 0x8b6f4e },
  { id: 'herbalist', name: '阿禾', title: '采药人', glyph: '药', x: -27, z: 15, color: 0x5f8052 },
  { id: 'guard', name: '胡斐', title: '雪山飞狐', glyph: '斐', x: 27, z: -4, color: 0x4e6f8b },
  { id: 'master', name: '扫地僧', title: '少林藏经阁守阁人', glyph: '僧', x: -66, z: 62, color: 0x77659a },
  { id: 'qin', name: '任盈盈', title: '绿竹巷琴娘', glyph: '盈', x: 54, z: 52, color: 0x8b5b70 },
];

export const HERB_SPOTS = [
  { id: 'h1', x: -31, z: 22 }, { id: 'h2', x: -43, z: 35 },
  { id: 'h3', x: 24, z: 33 }, { id: 'h4', x: -17, z: 46 },
  { id: 'h5', x: 39, z: 10 }, { id: 'h6', x: 12, z: -37 },
  { id: 'h7', x: 48, z: 50 }, { id: 'h8', x: 68, z: 64 },
];

export const ENEMY_SPOTS = [
  { id: 'b1', type: 'bandit', x: 68, z: -53 },
  { id: 'b2', type: 'bandit', x: 84, z: -49 },
  { id: 'b3', type: 'bandit', x: 90, z: -63 },
  { id: 'b4', type: 'bandit', x: 72, z: -72 },
  { id: 'b5', type: 'bandit', x: 54, z: -30 },
  { id: 'b6', type: 'bandit', x: 100, z: -55 },
  { id: 'monk', type: 'monk', x: -55, z: 58 },
  { id: 'boss', type: 'boss', x: 82, z: -68 },
  { id: 'r1', type: 'rogue', x: 48, z: 46 },
  { id: 'r2', type: 'rogue', x: 63, z: 47 },
  { id: 'r3', type: 'rogue', x: 69, z: 61 },
  { id: 'elite', type: 'elite', x: 58, z: 66 },
];

/* 场内可开启宝箱 */
export const CHEST_SPOTS = [
  { id: 'ch1', x: 24, z: -14, tier: 'normal' },
  { id: 'ch2', x: -34, z: -2, tier: 'normal' },
  { id: 'ch3', x: 44, z: -36, tier: 'rare' },
  { id: 'ch4', x: 96, z: -44, tier: 'rare' },
  { id: 'ch5', x: -86, z: 44, tier: 'rare' },
  { id: 'ch6', x: 66, z: 50, tier: 'normal' },
  { id: 'ch7', x: -12, z: 40, tier: 'normal' },
  { id: 'ch8', x: 36, z: 20, tier: 'normal' },
];

/* 功法秘籍：拾取后永久提供被动加成 */
export const MANUALS = {
  jiuyin: { id: 'jiuyin', name: '九阴真经', glyph: '阴', desc: '内力上限 +30，攻击 +4', bonus: { mp: 30, atk: 4 } },
  dugu: { id: 'dugu', name: '独孤九剑', glyph: '独', desc: '攻击 +7，奥义积累 +15%', bonus: { atk: 7, energyGain: 0.15 } },
  xianglong: { id: 'xianglong', name: '降龙十八掌', glyph: '龙', desc: '气血上限 +45，攻击 +5', bonus: { hp: 45, atk: 5 } },
  yuxiao: { id: 'yuxiao', name: '玉箫剑法', glyph: '箫', desc: '身法 +0.8，内力 +20', bonus: { speed: 0.8, mp: 20 } },
  lingbo: { id: 'lingbo', name: '凌波微步', glyph: '波', desc: '身法 +1.6，闪避更迅捷', bonus: { speed: 1.6 } },
  yijin: { id: 'yijin', name: '易筋经', glyph: '易', desc: '气血上限 +80，内力 +20', bonus: { hp: 80, mp: 20 } },
};

/* 灵丹妙药 */
export const ELIXIRS = {
  jinchuang: { id: 'jinchuang', name: '金疮药', glyph: '疮', desc: '恢复 45% 气血', kind: 'hp', value: 0.45 },
  xiaohuan: { id: 'xiaohuan', name: '小还丹', glyph: '还', desc: '恢复 30% 气血与内力', kind: 'both', value: 0.3 },
  dahuan: { id: 'dahuan', name: '大还丹', glyph: '丹', desc: '恢复 70% 气血与内力', kind: 'both', value: 0.7 },
  jiuzhuan: { id: 'jiuzhuan', name: '九转还魂丹', glyph: '魂', desc: '气血与内力尽数复原', kind: 'full' },
  peiyuan: { id: 'peiyuan', name: '培元丹', glyph: '培', desc: '气血上限永久 +20', kind: 'permanent', hp: 20 },
};

/* 角色成长：每名侠士独立等级与经验 */
export function xpNeed(level) { return 100 + (level - 1) * 60; }
export function heroMaxHp(def, level, bonus = {}) { return def.hp + (level - 1) * 16 + (bonus.hp || 0); }
export function heroMaxMp(def, level, bonus = {}) { return def.mp + (level - 1) * 9 + (bonus.mp || 0); }
export function heroAtk(def, level, bonus = {}) { return def.atk + (level - 1) * 3 + (bonus.atk || 0); }
export function heroRunSpeed(def, bonus = {}) { return def.runSpeed + (bonus.speed || 0); }

/* ===================== 工具函数 ===================== */
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export function dist2(ax, az, bx, bz) {
  return (ax - bx) ** 2 + (az - bz) ** 2;
}
export function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function riverZ(x) { return 22 + 13 * Math.sin(x * 0.023); }

export function terrainHeight(x, z) {
  let h = Math.sin(x * 0.036) * 2.5 + Math.cos(z * 0.033) * 2.1
        + Math.sin((x + z) * 0.019) * 1.7 + Math.sin(x * 0.087 + z * 0.071) * 0.38;

  // 村落平地
  const dv = Math.hypot(x - LOCATIONS.village.x, z - LOCATIONS.village.z);
  h = lerp(0.1, h, smoothstep(20, 38, dv));
  // 白驼山高地
  const dc = Math.hypot(x - LOCATIONS.camp.x, z - LOCATIONS.camp.z);
  h = lerp(1.6, h, smoothstep(17, 32, dc));
  // 藏经阁台地
  const dt = Math.hypot(x - LOCATIONS.tower.x, z - LOCATIONS.tower.z);
  h = lerp(2.3, h, smoothstep(15, 29, dt));
  // 桃花岛花坡
  const dy = Math.hypot(x - LOCATIONS.valley.x, z - LOCATIONS.valley.z);
  h = lerp(1.0 + Math.sin(x * 0.08) * 0.35, h, smoothstep(17, 30, dy));

  // 河谷下切
  const rd = Math.abs(z - riverZ(x));
  const river = 1 - smoothstep(4, 15, rd);
  h = lerp(h, -1.9, river * 0.94);
  return h;
}

export function insideBounds(x, z) {
  return Math.abs(x) < WORLD_HALF - 4 && Math.abs(z) < WORLD_HALF - 4;
}
