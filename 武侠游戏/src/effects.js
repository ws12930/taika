import * as THREE from 'three';

/* =========================================================
   特效资源管理 · VFX 手法
   1) 柔边径向渐变贴图 + 加法混合(AdditiveBlending)，光晕不呈方块；
   2) 顶点色渐变：刀光「白芯→门派色→两端渐隐」，粒子「亮→暗」；
   3) 分层：闪光(短亮) + 主体(气劲) + 火花(受重力) + 烟(普通混合)；
   4) 粒子落地反弹、阻力，命中闪光核心，让打击更有重量感。
   ========================================================= */

let _glowTex = null;
// 柔光贴图：中心亮、边缘平滑衰减（0→1, 0.35→0.6, 1→0），粒子与光晕共用
function glowTexture() {
  if (_glowTex) return _glowTex;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  _glowTex = new THREE.CanvasTexture(canvas);
  return _glowTex;
}

// 普通材质（实体色块，如花瓣、烟雾）
const basic = (c, opacity = 0.9) => new THREE.MeshBasicMaterial({
  color: c, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
});
// 发光材质（加法混合，用于气劲/光环）
const glow = (c, opacity = 0.9) => new THREE.MeshBasicMaterial({
  color: c, transparent: true, opacity, side: THREE.DoubleSide,
  depthWrite: false, blending: THREE.AdditiveBlending,
});
// 顶点色发光材质（带 color attribute 的几何体）
const glowVC = (opacity = 1) => new THREE.MeshBasicMaterial({
  vertexColors: true, transparent: true, opacity, side: THREE.DoubleSide,
  depthWrite: false, blending: THREE.AdditiveBlending,
});
// 柔光精灵：光点、火花、光晕
function spark(color, size = 0.5, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  s.scale.set(size, size, 1);
  return s;
}

/* 顶点色弧形刀光带：刀尖偏白、内缘门派色、两端渐隐。
   用 TorusGeometry 的顶点到圆心距离区分内外缘，用极角做两端淡出。 */
function arcBand(radius, tube, arc, coreColor, edgeColor, seg = 24) {
  const geo = new THREE.TorusGeometry(radius, tube, 6, seg, arc);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const ci = new THREE.Color(coreColor), co = new THREE.Color(edgeColor), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const d = Math.hypot(x, y);
    const radial = THREE.MathUtils.clamp((d - (radius - tube)) / (2 * tube), 0, 1); // 0 内缘 1 外缘
    let ang = Math.atan2(y, x);
    if (ang < 0) ang += Math.PI * 2;
    const a = THREE.MathUtils.clamp(ang / arc, 0, 1);
    const fade = THREE.MathUtils.clamp(Math.sin(Math.PI * a) * 2.4, 0, 1); // 两端渐隐
    c.copy(co).lerp(ci, radial).multiplyScalar(fade);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }
  add(obj, duration, update) {
    this.scene.add(obj);
    this.items.push({ obj, duration, t: 0, update });
    return obj;
  }
  clear() {
    for (const it of this.items) this.scene.remove(it.obj);
    this.items.length = 0;
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.duration;
      if (k >= 1) {
        this.scene.remove(it.obj);
        it.obj.traverse?.(o => {
          if (o.geometry && !o.isSprite) o.geometry.dispose?.();
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose?.());
        });
        this.items.splice(i, 1);
      } else it.update(k, dt);
    }
  }

  /* ---------- 分层粒子爆发：闪光核心 + 顶点色主体(亮→暗) + 烟 ---------- */
  burst(x, y, z, color = 0xffd27a, count = 14, spread = 4, opts = {}) {
    const floorY = opts.floorY ?? (y - 1.6); // 近似地面，粒子触底反弹
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const vel = [];
    const c0 = new THREE.Color(color);
    const c1 = c0.clone().multiplyScalar(0.32); // 亮→暗，同色相
    for (let i = 0; i < count; i++) {
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      col[i * 3] = c0.r; col[i * 3 + 1] = c0.g; col[i * 3 + 2] = c0.b;
      const a = Math.random() * Math.PI * 2, p = Math.random() * Math.PI - Math.PI / 2;
      const s = spread * (0.4 + Math.random() * 0.8);
      vel.push(new THREE.Vector3(Math.cos(a) * Math.cos(p) * s, Math.sin(p) * s + 2.8, Math.sin(a) * Math.cos(p) * s));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.6, map: glowTexture(), vertexColors: true,
      transparent: true, opacity: 1, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    const tmp = new THREE.Color();

    // 闪光核心：短命、快速膨胀后消失，给爆发一个"起爆点"
    const flash = spark(0xfff4d6, spread * 0.9, 0.9);
    flash.position.set(x, y, z);
    this.add(flash, 0.16, k => {
      flash.material.opacity = 0.9 * (1 - k);
      flash.scale.setScalar(spread * (0.9 + k * 1.6));
    });

    // 少量烟：普通混合、慢速上升扩散，提供体积感（不做成加法避免过曝）
    if (opts.smoke !== false && count >= 14) {
      for (let i = 0; i < Math.min(6, Math.floor(count / 3)); i++) {
        const sm = spark(0x4a4138, spread * 0.55, 0.22);
        sm.material.blending = THREE.NormalBlending;
        sm.position.set(x + (Math.random() - 0.5) * 0.6, y + 0.2, z + (Math.random() - 0.5) * 0.6);
        this.add(sm, 0.9 + Math.random() * 0.5, k => {
          sm.position.y += 0.9 * (1 - k) * 0.016;
          sm.material.opacity = 0.22 * (1 - k);
          sm.scale.setScalar(spread * (0.55 + k * 0.9));
        });
      }
    }

    return this.add(pts, 0.8, (k, dt) => {
      const p = geo.attributes.position.array;
      const c = geo.attributes.color.array;
      tmp.copy(c0).lerp(c1, k);
      for (let i = 0; i < count; i++) {
        const v = vel[i];
        v.y -= 10 * dt;                       // 重力
        v.multiplyScalar(1 - 0.9 * dt);       // 空气阻力
        p[i * 3] += v.x * dt; p[i * 3 + 1] += v.y * dt; p[i * 3 + 2] += v.z * dt;
        if (p[i * 3 + 1] < floorY && v.y < 0) { // 落地反弹
          p[i * 3 + 1] = floorY; v.y *= -0.32; v.x *= 0.7; v.z *= 0.7;
        }
        c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      mat.opacity = 1 - k;
      mat.size = 0.6 * (1 - k * 0.55);
    });
  }

  /* ---------- 刀光：顶点色弧形带(白芯+门派色+两端渐隐) + 火花 ---------- */
  slash(x, y, z, facing, color = 0xffedb0, scale = 1) {
    const g = new THREE.Group();
    const halo = spark(color, 1.1 * scale, 0.3);           // 外柔光
    const main = new THREE.Mesh(arcBand(1.2 * scale, 0.2 * scale, Math.PI * 1.08, 0xffffff, color, 26), glowVC(0.95));
    const core = new THREE.Mesh(arcBand(1.16 * scale, 0.05 * scale, Math.PI * 1.08, 0xffffff, 0xffffff, 26), glowVC(1));
    g.add(halo, main, core);
    const sparks = [];
    for (let i = 0; i < 5; i++) {
      const s = spark(i % 2 ? 0xffffff : color, (0.26 + Math.random() * 0.2) * scale, 0.9);
      g.add(s); sparks.push(s);
    }
    g.position.set(x + Math.sin(facing) * 1.1, y + 1.2, z + Math.cos(facing) * 1.1);
    g.rotation.set(0, facing, -0.6);
    return this.add(g, 0.3, k => {
      g.scale.setScalar(0.75 + k * 0.9);
      g.rotation.z = -0.6 + k * 1.95;
      halo.material.opacity = 0.3 * (1 - k);
      main.material.opacity = 0.95 * (1 - k);
      core.material.opacity = 1 * (1 - Math.max(0, (k - 0.35) / 0.65)); // 白芯先收
      sparks.forEach((s, i) => {
        const a = (i / (sparks.length - 1)) * Math.PI * 1.08;
        s.position.set(Math.cos(a) * 1.2 * scale, Math.sin(a) * 1.2 * scale, 0);
        s.material.opacity = 0.9 * (1 - k);
      });
    });
  }

  /* ---------- 剑气/掌风推进波：顶点色弧 + 白芯 + 尾迹火花 ---------- */
  wave(x, y, z, facing, color, opts = {}) {
    const speed = opts.speed || 19, range = opts.range || 22;
    const g = new THREE.Group();
    const outer = new THREE.Mesh(arcBand(1.4, 0.24, Math.PI * 1.15, 0xffffff, color, 24), glowVC(0.55));
    const inner = new THREE.Mesh(arcBand(1.26, 0.08, Math.PI * 1.15, 0xffffff, 0xffffff, 24), glowVC(0.95));
    const halo = spark(color, 2.6, 0.32);
    g.add(outer, inner, halo);
    g.position.set(x + Math.sin(facing) * 1.4, y + 1.35, z + Math.cos(facing) * 1.4);
    g.rotation.set(0, facing, 0.2);
    const dx = Math.sin(facing), dz = Math.cos(facing);
    let travelled = 0;
    return this.add(g, range / speed, (k, dt) => {
      const step = Math.min(speed * dt, range - travelled);
      g.position.x += dx * step; g.position.z += dz * step; travelled += step;
      g.scale.setScalar(1 + travelled * 0.045);
      g.rotation.z += dt * 5;
      outer.material.opacity = 0.55 * (1 - k * 0.8);
      inner.material.opacity = 0.95 * (1 - k * 0.7);
      halo.material.opacity = 0.32 * (1 - k);
      if (Math.random() < 0.75) {
        const t = spark(color, 0.3 * (1 + travelled * 0.02), 0.6);
        t.position.copy(g.position);
        t.position.y += (Math.random() - 0.5) * 1.2;
        this.add(t, 0.3, kk => { t.material.opacity = 0.6 * (1 - kk); t.scale.multiplyScalar(1 + kk * 0.4); });
      }
    });
  }

  /* ---------- 地面冲击环：亮环 + 白芯 + 柔光晕 ---------- */
  ring(x, z, radius, color = 0xf4cf7a, duration = 0.6, yOffset = 0.14) {
    const g = new THREE.Group();
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 8, 44), glow(color, 0.9));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 44), glow(0xffffff, 0.9));
    const halo = spark(color, 2.4, 0.22);
    halo.rotation.x = -Math.PI / 2;
    g.add(ring1, ring2, halo);
    g.rotation.x = -Math.PI / 2;
    g.position.set(x, yOffset, z);
    return this.add(g, duration, k => {
      const r = 0.4 + radius * (1 - Math.pow(1 - k, 2)); // 先快后慢扩散
      g.scale.set(r, r, r);
      ring1.material.opacity = 0.9 * (1 - k);
      ring2.material.opacity = 0.9 * (1 - k);
      halo.material.opacity = 0.22 * (1 - k);
    });
  }

  /* ---------- 命中火花：白色闪光核心 + 定向喷射火花(带颜色渐变) ---------- */
  hitSpark(x, y, z, facing, color = 0xffe6a6) {
    const g = new THREE.Group();
    const flash = spark(0xffffff, 1.5, 1);
    g.add(flash);
    const c0 = new THREE.Color(color), c1 = new THREE.Color(0xd06a22), tmp = new THREE.Color();
    const rays = [];
    for (let i = 0; i < 14; i++) {
      const s = spark(i % 3 === 0 ? 0xffffff : color, 0.3 + Math.random() * 0.3, 1);
      g.add(s);
      rays.push({ s, a: facing + (Math.random() - 0.5) * 2.2, sp: 6 + Math.random() * 9, up: (Math.random() - 0.3) * 4.5 });
    }
    g.position.set(x, y, z);
    return this.add(g, 0.34, (k, dt) => {
      flash.material.opacity = 1 - Math.min(1, k * 4); // 前 1/4 快速消退
      flash.scale.setScalar(1.5 * (1 + k * 1.8));
      tmp.copy(c0).lerp(c1, k);
      rays.forEach(({ s, a, sp, up }) => {
        s.position.x += Math.sin(a) * sp * dt;
        s.position.z += Math.cos(a) * sp * dt;
        s.position.y += up * dt; up -= 12 * dt;
        s.material.opacity = 1 - k;
        s.material.color.copy(tmp);
      });
    });
  }

  needle(from, target, color = 0xd8f0ff, onHit) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.7, 5), glow(color, 1));
    const halo = spark(color, 0.7, 0.7);
    g.add(m, halo);
    g.position.copy(from);
    const vel = new THREE.Vector3();
    let life = 0;
    return this.add(g, 1.4, (k, dt) => {
      life += dt;
      if (target && target.alive && life < 0.9) {
        const tp = new THREE.Vector3(target.x, 1.8, target.z);
        vel.lerp(tp.clone().sub(g.position).normalize().multiplyScalar(21), 0.22);
      } else if (vel.lengthSq() === 0) vel.set(0, 0, 0);
      g.position.addScaledVector(vel, dt);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vel.clone().normalize());
      halo.material.opacity = 0.7 * (1 - Math.max(0, (k - 0.7) / 0.3));
      if (target && target.alive && g.position.distanceTo(new THREE.Vector3(target.x, 1.8, target.z)) < 1.3 && !g.userData.hit) {
        g.userData.hit = true;
        this.hitSpark(g.position.x, g.position.y, g.position.z, Math.atan2(vel.x, vel.z), color);
        onHit?.();
        this.scene.remove(g);
      }
    });
  }

  afterimage(x, y, z, facing, color) {
    const g = new THREE.Group();
    const mat = glow(color, 0.5);
    const add = (w, h, d, px, py, pz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py, pz); g.add(m);
    };
    add(0.8, 1.1, 0.45, 0, 1.55, 0);
    add(0.5, 0.5, 0.45, 0, 2.35, 0);
    add(0.18, 1.0, 0.18, -0.25, 0.55, 0);
    add(0.18, 1.0, 0.18, 0.25, 0.55, 0);
    g.position.set(x, y, z); g.rotation.y = facing;
    return this.add(g, 0.55, k => {
      mat.opacity = 0.5 * (1 - k);
      g.scale.setScalar(1 + k * 0.16);
    });
  }

  swordBurst(x, y, z, color = 0xbfe9ff) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.7, 4), glow(color, 0.95));
      const halo = spark(color, 0.7, 0.6);
      m.add(halo);
      halo.position.y = 0.3;
      m.position.set(x + Math.cos(a) * 0.6, y + 1.4, z + Math.sin(a) * 0.6);
      m.rotation.set(Math.PI / 2, a, 0);
      this.add(m, 0.7, k => {
        const r = 0.6 + k * 5.5;
        m.position.set(x + Math.cos(a) * r, y + 1.4 + Math.sin(k * Math.PI) * 0.8, z + Math.sin(a) * r);
        m.material.opacity = 0.95 * (1 - k);
        m.rotation.z = a + k * 2;
      });
    }
    this.ring(x, z, 5, color, 0.55, y + 0.12);
  }

  beam(x, y, z, color = 0xffe6a6) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.6, 22, 12, 1, true), glow(color, 0.3));
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 22, 10, 1, true), glow(0xffffff, 0.28));
    g.add(core, inner);
    g.position.set(x, y + 11, z);
    return this.add(g, 0.9, k => {
      core.material.opacity = 0.3 * (1 - k);
      inner.material.opacity = 0.28 * (1 - k);
      g.scale.set(1 + k * 1.4, 1, 1 + k * 1.4);
      g.rotation.y += 0.04;
    });
  }

  swordRain(x, y, z, radius = 14, color = 0xbfe9ff) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.13, 3.1, 4), glow(color, 0.95));
      blade.rotation.set(Math.PI, a, 0.08);
      const startY = y + 10 + Math.random() * 7;
      blade.position.set(px, startY, pz);
      this.add(blade, 1.05, k => {
        blade.position.y = startY - k * (startY - y + 0.5);
        blade.material.opacity = 0.95 * (1 - Math.max(0, (k - 0.72) / 0.28));
        blade.rotation.y += 0.03;
      });
      if (i % 3 === 0) {
        const delay = 420 + i * 18;
        setTimeout(() => { if (this.scene) this.burst(px, y + 0.4, pz, color, 7, 2.4, { smoke: false }); }, delay);
      }
    }
  }

  quake(x, y, z, radius = 14, color = 0xffb35e) {
    for (let i = 0; i < 3; i++) this.ring(x, z, radius * (0.45 + i * 0.28), color, 0.75 + i * 0.22, y + 0.15);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, radius * 0.62), glow(0xffd9a0, 0.9));
      crack.position.set(x + Math.cos(a) * radius * 0.28, y + 0.12, z + Math.sin(a) * radius * 0.28);
      crack.rotation.y = a + Math.PI / 2;
      this.add(crack, 0.85, k => {
        crack.scale.z = 0.2 + k * 1.1;
        crack.material.opacity = 0.9 * (1 - k);
      });
    }
    this.burst(x, y + 0.5, z, 0xd9b98a, 36, 7, { floorY: y });
  }

  petalStorm(x, y, z, radius = 12) {
    const colors = [0xf3b7cf, 0xffd6e4, 0xe8a0c4, 0xfff0f5];
    for (let i = 0; i < 42; i++) {
      const petal = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.2), basic(colors[i % colors.length], 0.95));
      const a = Math.random() * Math.PI * 2;
      const r = 1 + Math.random() * radius;
      const h = 0.8 + Math.random() * 4.2;
      this.add(petal, 1.5, k => {
        const ang = a + k * Math.PI * 2.2;
        const rr = r * (1 - k * 0.55);
        petal.position.set(x + Math.cos(ang) * rr, y + h + Math.sin(k * Math.PI * 3 + a) * 0.7, z + Math.sin(ang) * rr);
        petal.rotation.set(k * 9, ang, k * 7);
        petal.material.opacity = 0.95 * (1 - Math.max(0, (k - 0.7) / 0.3));
      });
    }
  }

  heal(x, y, z) {
    this.burst(x, y + 0.8, z, 0x8ce6a5, 14, 2.4, { smoke: false });
    for (let i = 0; i < 8; i++) {
      const s = spark(0xaaffc0, 0.3, 0.8);
      s.position.set(x + (Math.random() - 0.5) * 2, y + 0.2, z + (Math.random() - 0.5) * 2);
      this.add(s, 1, k => {
        s.position.y += 1.6 * (1 - k) * 0.016;
        s.material.opacity = 0.8 * (1 - k);
      });
    }
  }

  /* ---------- 降龙掌：顶点色掌风气浪 + 掌印光晕 + 尾迹 ---------- */
  palmWave(x, y, z, facing, color = 0xffc27a) {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(arcBand(1.5, 0.3, Math.PI * 1.4, 0xffffff, color, 26), glowVC(0.5));
    const core = new THREE.Mesh(arcBand(1.36, 0.1, Math.PI * 1.4, 0xffffff, 0xffffff, 26), glowVC(0.9));
    const palm = spark(color, 2.8, 0.5);
    g.add(outer, core, palm);
    g.position.set(x + Math.sin(facing) * 1.5, y + 1.2, z + Math.cos(facing) * 1.5);
    g.rotation.set(0, facing, 0);
    const dx = Math.sin(facing), dz = Math.cos(facing);
    let travelled = 0;
    return this.add(g, 0.7, (k, dt) => {
      const step = Math.min(18 * dt, 12 - travelled);
      g.position.x += dx * step; g.position.z += dz * step; travelled += step;
      g.scale.setScalar(1 + travelled * 0.06);
      g.rotation.z += dt * 2.4;
      outer.material.opacity = 0.5 * (1 - k);
      core.material.opacity = 0.9 * (1 - k);
      palm.material.opacity = 0.5 * (1 - k);
      if (Math.random() < 0.5) {
        const t = spark(color, 0.4, 0.5);
        t.position.copy(g.position);
        this.add(t, 0.3, kk => { t.material.opacity = 0.5 * (1 - kk); });
      }
    });
  }

  /* ---------- 玉箫音波：柔光环 + 浮动音符 + 层叠波纹 ---------- */
  fluteNotes(x, y, z, color = 0xe7b6dd) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 34), glow(color, 0.85));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 34), glow(0xffffff, 0.7));
    const halo = spark(color, 2.4, 0.25);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14;
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.14;
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.14;
    g.add(ring, ring2, halo);
    g.position.set(x, y, z);
    const notes = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const n = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), glow(i % 2 ? 0xffffff : color, 0.9));
      n.position.set(Math.cos(a) * 1.2, 1.2 + Math.sin(i) * 0.5, Math.sin(a) * 1.2);
      g.add(n); notes.push({ n, a });
    }
    return this.add(g, 0.8, k => {
      const r = 0.5 + k * 5;
      ring.scale.setScalar(r); ring.material.opacity = 0.85 * (1 - k);
      ring2.scale.setScalar(r * 0.82); ring2.material.opacity = 0.7 * (1 - k);
      halo.scale.setScalar(2.4 * r); halo.material.opacity = 0.25 * (1 - k);
      notes.forEach(({ n, a }, i) => {
        n.position.set(Math.cos(a + k * 2) * r, 1.2 + Math.sin(k * Math.PI * 2 + i) * 0.6, Math.sin(a + k * 2) * r);
        n.rotation.y += 0.1; n.material.opacity = 0.9 * (1 - k);
      });
    });
  }

  chestGlow(x, y, z, color = 0xffd98a) {
    this.burst(x, y + 0.9, z, color, 28, 4.6);
    this.ring(x, z, 3.2, color, 0.7, y + 0.16);
    const pillar = spark(color, 3.2, 0.6);
    pillar.position.set(x, y + 1.2, z);
    this.add(pillar, 0.6, k => { pillar.material.opacity = 0.6 * (1 - k); pillar.scale.setScalar(3.2 + k * 2); });
  }

  levelUp(x, y, z) {
    this.ring(x, z, 4.5, 0xffe6a6, 0.9, y + 0.16);
    this.ring(x, z, 3.2, 0xffffff, 0.7, y + 0.16);
    this.burst(x, y + 1.2, z, 0xffe6a6, 30, 5.2);
    this.beam(x, y, z, 0xffedc0);
    for (let i = 0; i < 12; i++) {
      const s = spark(0xfff0c0, 0.35, 0.9);
      const a = (i / 12) * Math.PI * 2;
      s.position.set(x + Math.cos(a) * 1.5, y + 0.3, z + Math.sin(a) * 1.5);
      this.add(s, 1.05, k => {
        s.position.y += 3.2 * (1 - k) * 0.016;
        s.material.opacity = 0.9 * (1 - k);
      });
    }
  }

  /* ---------- 萧峰跃击落地：尘环 + 冲击波（仅主动跃击触发，走路不冒） ---------- */
  landImpact(x, y, z, color = 0xe8c27a) {
    this.ring(x, z, 5, color, 0.45, y + 0.12);
    this.burst(x, y + 0.25, z, color, 18, 3.4, { floorY: y });
  }
}
