import * as THREE from 'three';

const basic = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });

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
        it.obj.traverse?.(o => { if (o.material && o.material.dispose && !o.userData.shared) o.material.dispose(); });
        this.items.splice(i, 1);
      } else it.update(k, dt);
    }
  }

  slash(x, y, z, facing, color = 0xffedb0, scale = 1) {
    const g = new THREE.Group();
    const glow = new THREE.Mesh(new THREE.TorusGeometry(1.22 * scale, 0.16, 6, 18, Math.PI * 1.05), basic(color));
    glow.material.opacity = 0.32;
    const core = new THREE.Mesh(new THREE.TorusGeometry(1.15 * scale, 0.06, 6, 18, Math.PI * 1.05), basic(0xffffff));
    g.add(glow, core);
    g.position.set(x + Math.sin(facing) * 1.1, y + 1.2, z + Math.cos(facing) * 1.1);
    g.rotation.set(0, facing, -0.6);
    return this.add(g, 0.34, k => {
      g.scale.setScalar(0.8 + k * 0.75);
      glow.material.opacity = 0.32 * (1 - k);
      core.material.opacity = 0.95 * (1 - k);
      g.rotation.z = -0.6 + k * 1.9;
    });
  }

  wave(x, y, z, facing, color, opts = {}) {
    const speed = opts.speed || 19;
    const range = opts.range || 22;
    const g = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.2, 7, 22, Math.PI * 1.15), basic(color));
    outer.material.opacity = 0.35;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.09, 7, 22, Math.PI * 1.15), basic(0xffffff));
    g.add(outer, inner);
    g.position.set(x + Math.sin(facing) * 1.4, y + 1.35, z + Math.cos(facing) * 1.4);
    g.rotation.set(0, facing, 0.2);
    const dx = Math.sin(facing), dz = Math.cos(facing);
    let travelled = 0;
    return this.add(g, range / speed, (k, dt) => {
      const step = Math.min(speed * dt, range - travelled);
      g.position.x += dx * step; g.position.z += dz * step; travelled += step;
      g.scale.setScalar(1 + travelled * 0.045);
      g.rotation.z += dt * 5;
      outer.material.opacity = 0.35 * (1 - k * 0.8);
      inner.material.opacity = 0.95 * (1 - k * 0.7);
    });
  }

  ring(x, z, radius, color = 0xf4cf7a, duration = 0.6, yOffset = 0.14) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 6, 34), basic(color));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, yOffset, z);
    return this.add(m, duration, k => {
      const r = 0.4 + radius * k;
      m.scale.set(r, r, r);
      m.material.opacity = 0.9 * (1 - k);
    });
  }

  burst(x, y, z, color = 0xffd27a, count = 14, spread = 4) {
    const pos = new Float32Array(count * 3);
    const vel = [];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, p = Math.random() * Math.PI - Math.PI / 2;
      const s = spread * (0.4 + Math.random() * 0.8);
      vel.push(new THREE.Vector3(Math.cos(a) * Math.cos(p) * s, Math.sin(p) * s + 2.5, Math.sin(a) * Math.cos(p) * s));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.2, transparent: true, opacity: 1, depthWrite: false }));
    return this.add(pts, 0.8, (k, dt) => {
      const arr = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        vel[i].y -= 9 * dt;
        arr[i * 3] += vel[i].x * dt; arr[i * 3 + 1] += vel[i].y * dt; arr[i * 3 + 2] += vel[i].z * dt;
      }
      geo.attributes.position.needsUpdate = true;
      pts.material.opacity = 1 - k;
    });
  }

  needle(from, target, color = 0xd8f0ff, onHit) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.7, 5), basic(color));
    m.position.copy(from);
    const vel = new THREE.Vector3();
    let life = 0;
    return this.add(m, 1.4, (k, dt) => {
      life += dt;
      if (target && target.alive && life < 0.9) {
        const tp = new THREE.Vector3(target.x, 1.8, target.z);
        vel.lerp(tp.clone().sub(m.position).normalize().multiplyScalar(21), 0.22);
      } else if (vel.lengthSq() === 0) vel.set(0, 0, 0);
      m.position.addScaledVector(vel, dt);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vel.clone().normalize());
      m.material.opacity = 1 - Math.max(0, (k - 0.7) / 0.3);
      if (target && target.alive && m.position.distanceTo(new THREE.Vector3(target.x, 1.8, target.z)) < 1.3 && !m.userData.hit) {
        m.userData.hit = true;
        onHit?.();
        this.scene.remove(m);
      }
    });
  }

  afterimage(x, y, z, facing, color) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, depthWrite: false });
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
      mat.opacity = 0.42 * (1 - k);
      g.scale.setScalar(1 + k * 0.16);
    });
  }

  swordBurst(x, y, z, color = 0xbfe9ff) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.5, 4), basic(color));
      m.position.set(x + Math.cos(a) * 0.6, y + 1.4, z + Math.sin(a) * 0.6);
      m.rotation.set(Math.PI / 2, a, 0);
      this.add(m, 0.7, k => {
        const r = 0.6 + k * 5.5;
        m.position.set(x + Math.cos(a) * r, y + 1.4 + Math.sin(k * Math.PI) * 0.8, z + Math.sin(a) * r);
        m.material.opacity = 0.9 * (1 - k);
        m.rotation.z = a + k * 2;
      });
    }
  }

  beam(x, y, z, color = 0xffe6a6) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.6, 22, 12, 1, true), basic(color));
    m.material.opacity = 0.32;
    m.position.set(x, y + 11, z);
    return this.add(m, 0.9, k => {
      m.material.opacity = 0.32 * (1 - k);
      m.scale.set(1 + k * 1.4, 1, 1 + k * 1.4);
      m.rotation.y += 0.04;
    });
  }

  swordRain(x, y, z, radius = 14, color = 0xbfe9ff) {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.13, 3.1, 4), basic(color));
      blade.rotation.set(Math.PI, a, 0.08);
      const startY = y + 10 + Math.random() * 7;
      blade.position.set(px, startY, pz);
      this.add(blade, 1.05, k => {
        blade.position.y = startY - k * (startY - y + 0.5);
        blade.material.opacity = 0.9 * (1 - Math.max(0, (k - 0.72) / 0.28));
        blade.rotation.y += 0.03;
      });
      if (i % 3 === 0) setTimeout(() => this.burst(px, y + 0.4, pz, color, 6, 2.2), 420 + i * 18);
    }
  }

  quake(x, y, z, radius = 14, color = 0xffb35e) {
    for (let i = 0; i < 3; i++) this.ring(x, z, radius * (0.45 + i * 0.28), color, 0.75 + i * 0.22, y + 0.15);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, radius * 0.62), basic(0xffd9a0));
      crack.position.set(x + Math.cos(a) * radius * 0.28, y + 0.12, z + Math.sin(a) * radius * 0.28);
      crack.rotation.y = a + Math.PI / 2;
      this.add(crack, 0.85, k => {
        crack.scale.z = 0.2 + k * 1.1;
        crack.material.opacity = 0.9 * (1 - k);
      });
    }
    this.burst(x, y + 0.5, z, 0xd9b98a, 32, 7);
  }

  petalStorm(x, y, z, radius = 12) {
    const colors = [0xf3b7cf, 0xffd6e4, 0xe8a0c4, 0xfff0f5];
    for (let i = 0; i < 38; i++) {
      const petal = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.18), basic(colors[i % colors.length]));
      const a = Math.random() * Math.PI * 2;
      const r = 1 + Math.random() * radius;
      const h = 0.8 + Math.random() * 4.2;
      this.add(petal, 1.5, (k) => {
        const ang = a + k * Math.PI * 2.2;
        const rr = r * (1 - k * 0.55);
        petal.position.set(x + Math.cos(ang) * rr, y + h + Math.sin(k * Math.PI * 3 + a) * 0.7, z + Math.sin(ang) * rr);
        petal.rotation.set(k * 9, ang, k * 7);
        petal.material.opacity = 0.95 * (1 - Math.max(0, (k - 0.7) / 0.3));
      });
    }
  }

  heal(x, y, z) {
    this.burst(x, y + 0.8, z, 0x8ce6a5, 10, 2.2);
  }
}
