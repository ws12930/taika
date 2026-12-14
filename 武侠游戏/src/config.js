export const WORLD_SIZE = 260;
export const WORLD_HALF = WORLD_SIZE / 2;

export const LOCATIONS = {
  village: { x: 0, z: 0, r: 30, name: '青溪村' },
  camp: { x: 78, z: -62, r: 24, name: '黑风寨' },
  tower: { x: -72, z: 70, r: 22, name: '藏经阁' },
  valley: { x: 58, z: 58, r: 26, name: '听雨谷' },
};

export const NPC_SPOTS = [
  { id: 'elder', name: '村长', title: '青溪村村长', glyph: '村', x: -4, z: -11, color: 0x8b6f4e },
  { id: 'herbalist', name: '药农 阿禾', title: '采药人', glyph: '药', x: -27, z: 15, color: 0x5f8052 },
  { id: 'guard', name: '游侠 陆霜', title: '江湖游侠', glyph: '侠', x: 27, z: -4, color: 0x4e6f8b },
  { id: 'master', name: '守阁老人', title: '藏经阁守阁人', glyph: '翁', x: -66, z: 62, color: 0x77659a },
  { id: 'qin', name: '琴娘', title: '听雨谷琴师', glyph: '琴', x: 54, z: 52, color: 0x8b5b70 },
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
  // 黑风寨高地
  const dc = Math.hypot(x - LOCATIONS.camp.x, z - LOCATIONS.camp.z);
  h = lerp(1.6, h, smoothstep(17, 32, dc));
  // 藏经阁台地
  const dt = Math.hypot(x - LOCATIONS.tower.x, z - LOCATIONS.tower.z);
  h = lerp(2.3, h, smoothstep(15, 29, dt));
  // 听雨谷花坡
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
