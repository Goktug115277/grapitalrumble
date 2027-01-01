// AAA VFX System — High-impact 3D fighting-game shockwaves, cracked ground craters,
// radial dust billows, speed/energy trail streaks, splinters, clash bursts,
// Superstar shockwaves, and punchy screen-projected floating combat callouts!

import * as THREE from 'three';

export class VFXManager {
  constructor(scene, camera, overlayContainer) {
    this.scene = scene;
    this.camera = camera;
    this.overlay = overlayContainer;
    this.effects = [];
    this.particles = [];
    this.craters = [];
    this.floaters = [];

    // Reusable geometries
    this.ringGeo = new THREE.RingGeometry(0.45, 1.0, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.sphereGeo = new THREE.SphereGeometry(0.32, 10, 8);
    this.sparkGeo = new THREE.OctahedronGeometry(0.15, 0);
    this.plankGeo = new THREE.BoxGeometry(0.42, 0.08, 0.14);
    this.craterGeo = new THREE.PlaneGeometry(1, 1);
    this.craterGeo.rotateX(-Math.PI / 2);
    this.craterTex = this._makeCraterTexture();
    this.projVec = new THREE.Vector3();
    // Pooled shared particle materials by color/type -> ZERO per-hit material allocation / GC pauses!
    this.matPool = new Map();
  }

  _getPooledMat(kind, color) {
    const key = `${kind}_${color}`;
    let m = this.matPool.get(key);
    if (!m) {
      if (kind === 'spark') {
        m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
      } else if (kind === 'trail') {
        m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
      } else if (kind === 'confetti') {
        m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      } else {
        m = new THREE.MeshStandardMaterial({ color, roughness: 0.82 });
      }
      this.matPool.set(key, m);
    }
    return m;
  }

  _makeCraterTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
    g.addColorStop(0, 'rgba(12, 16, 24, 0.85)');
    g.addColorStop(0.48, 'rgba(24, 30, 42, 0.55)');
    g.addColorStop(0.75, 'rgba(251, 146, 60, 0.25)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Jagged radial asphalt cracks!
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.92)';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.12;
      ctx.lineWidth = i % 2 === 0 ? 4.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      const r1 = 42 + (i % 4) * 10;
      const r2 = 95 + (i % 3) * 12;
      ctx.lineTo(128 + Math.cos(a + 0.08) * r1, 128 + Math.sin(a + 0.08) * r1);
      ctx.lineTo(128 + Math.cos(a - 0.06) * r2, 128 + Math.sin(a - 0.06) * r2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // Cracked Ground Impact Crater + Radial Dust Ring on Heavy Slams & Sky Elbow Drops!
  spawnCrater(pos, radius = 5.5, tint = 0xf97316) {
    if (this.craters.length >= 16) {
      const old = this.craters.shift();
      this.scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.craterTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(this.craterGeo, mat);
    mesh.position.set(pos.x, pos.y + 0.09, pos.z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(radius * 1.45);
    this.scene.add(mesh);
    this.craters.push({ mesh, age: 0, life: 9.0 });

    // Billowing radial impact dust clouds!
    const dustCount = Math.min(18, Math.max(8, Math.round(radius * 2)));
    for (let i = 0; i < dustCount; i++) {
      const a = (i / dustCount) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 4.5 + Math.random() * (radius * 1.15);
      const dm = new THREE.MeshBasicMaterial({
        color: i % 4 === 0 ? tint : 0xe2e8f0,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.sphereGeo, dm);
      m.position.set(pos.x + Math.cos(a) * 0.8, pos.y + 0.35, pos.z + Math.sin(a) * 0.8);
      m.scale.setScalar(0.9 + Math.random() * 0.9);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * spd, 2.0 + Math.random() * 3.8, Math.sin(a) * spd),
        gravity: -4.5,
        rotVel: new THREE.Vector3(0, 0, 0),
        age: 0,
        life: 0.52 + Math.random() * 0.32,
        scaleGrow: true,
      });
    }
  }

  // Lightweight 3D Trail Streak (pooled material -> zero GC stutter!)
  spawnTrailPuff(pos, color = 0x38bdf8, scale = 0.65, life = 0.28) {
    if (this.particles.length > 160) return;
    const m = new THREE.Mesh(this.sphereGeo, this._getPooledMat('trail', color));
    m.position.set(
      pos.x + (Math.random() - 0.5) * 0.35,
      pos.y + (Math.random() - 0.5) * 0.35,
      pos.z + (Math.random() - 0.5) * 0.35
    );
    m.scale.setScalar(scale);
    this.scene.add(m);
    this.particles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 1.2),
      gravity: 0,
      rotVel: new THREE.Vector3(0, 0, 0),
      age: 0,
      life,
      baseScale: scale,
      scaleDecay: true,
      sharedMat: true,
    });
  }

  // Golden / Colored Confetti Burst (pooled materials -> zero GC stutter!)
  spawnConfetti(pos, count = 24) {
    const cols = [0xfacc15, 0x38bdf8, 0xf43f5e, 0x4ade80, 0xf97316, 0xc084fc];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.plankGeo, this._getPooledMat('confetti', cols[i % cols.length]));
      m.position.set(pos.x, pos.y + 1.4, pos.z);
      m.scale.setScalar(0.65);
      const a = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 7.5;
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * spd, 6.0 + Math.random() * 8.0, Math.sin(a) * spd),
        gravity: -11.0,
        rotVel: new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14),
        age: 0,
        life: 1.1 + Math.random() * 0.6,
        baseScale: 0.65,
        scaleDecay: true,
        sharedMat: true,
      });
    }
  }

  spawnShockwave(pos, color = 0xf97316, maxScale = 7.0, duration = 0.45) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(pos.x, pos.y + 0.14, pos.z);
    mesh.scale.setScalar(0.5);
    this.scene.add(mesh);

    const domeMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dome = new THREE.Mesh(this.sphereGeo, domeMat);
    dome.position.set(pos.x, pos.y + 0.3, pos.z);
    this.scene.add(dome);

    this.effects.push({ mesh, dome, age: 0, duration, maxScale });
  }

  spawnHitSparks(pos, color = 0xfacc15, count = 14, speed = 8.0) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this._getPooledMat('spark', i % 3 === 0 ? 0xffffff : color));
      m.position.copy(pos);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.25) * Math.PI;
      const spd = speed * (0.45 + Math.random() * 0.85);
      const vel = new THREE.Vector3(
        Math.cos(theta) * Math.cos(phi) * spd,
        Math.abs(Math.sin(phi)) * spd + 2.4,
        Math.sin(theta) * Math.cos(phi) * spd
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        gravity: -18,
        rotVel: new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14),
        age: 0,
        life: 0.28 + Math.random() * 0.26,
        baseScale: 1.0,
        scaleDecay: true,
        sharedMat: true,
      });
    }
  }

  spawnCrateSplinters(pos, color = 0x9a6b3e) {
    const mat = this._getPooledMat('splinter', color);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(this.plankGeo, mat);
      m.position.set(
        pos.x + (Math.random() - 0.5) * 0.8,
        pos.y + 0.5 + Math.random() * 0.6,
        pos.z + (Math.random() - 0.5) * 0.8
      );
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        4.5 + Math.random() * 7.5,
        (Math.random() - 0.5) * 10
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        gravity: -24,
        rotVel: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
        age: 0,
        life: 0.65 + Math.random() * 0.35,
        baseScale: 1.0,
        scaleDecay: true,
        sharedMat: true,
      });
    }
  }

  spawnCannonSmoke(pos) {
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i < 6 ? 0xfb923c : 0xe2e8f0,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.sphereGeo, mat);
      m.position.copy(pos);
      m.scale.setScalar(1.4 + Math.random() * 1.4);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.3) * 8,
        (Math.random() - 0.5) * 10
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel,
        gravity: 2.5,
        rotVel: new THREE.Vector3(0, 0, 0),
        age: 0,
        life: 0.72 + Math.random() * 0.5,
        scaleGrow: true,
      });
    }
  }

  spawnFloatingText(worldPos, text, color = '#facc15', big = false) {
    if (!this.overlay) return;
    if (this.floaters.length > 28) {
      const old = this.floaters.shift();
      old.el.remove();
    }
    const el = document.createElement('div');
    el.className = big ? 'floater floater-big' : 'floater';
    el.textContent = text;
    el.style.color = color;
    this.overlay.appendChild(el);
    this.floaters.push({
      el,
      pos: worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.75, 2.0, (Math.random() - 0.5) * 0.75)),
      age: 0,
      life: big ? 1.32 : 0.88,
      rise: big ? 2.8 : 2.0,
    });
  }

  update(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += dt;
      const t = fx.age / fx.duration;
      if (t >= 1) {
        this.scene.remove(fx.mesh);
        this.scene.remove(fx.dome);
        fx.mesh.material.dispose();
        fx.dome.material.dispose();
        this.effects.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      fx.mesh.scale.setScalar(0.5 + ease * fx.maxScale);
      fx.mesh.material.opacity = (1 - t) * 0.92;
      fx.dome.scale.setScalar(0.6 + ease * (fx.maxScale * 0.45));
      fx.dome.material.opacity = Math.max(0, (1 - t * 1.4) * 0.52);
    }

    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.age += dt;
      if (c.age >= c.life) {
        this.scene.remove(c.mesh);
        c.mesh.material.dispose();
        this.craters.splice(i, 1);
        continue;
      }
      if (c.age > c.life - 2.0) {
        c.mesh.material.opacity = Math.max(0, (c.life - c.age) / 2.0) * 0.9;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.scene.remove(p.mesh);
        if (!p.sharedMat) p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      if (p.scaleDecay) {
        p.mesh.scale.setScalar(Math.max(0.01, (1 - t) * (p.baseScale || 0.95)));
      } else if (p.scaleGrow) {
        p.mesh.scale.multiplyScalar(1 + dt * 1.35);
      }
      if (!p.sharedMat && p.mesh.material.transparent) {
        p.mesh.material.opacity = Math.max(0, (1 - t) * 0.85);
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.age += dt;
      const t = f.age / f.life;
      if (t >= 1) {
        f.el.remove();
        this.floaters.splice(i, 1);
        continue;
      }
      f.pos.y += f.rise * dt * (1 - t * 0.5);
      this.projVec.copy(f.pos).project(this.camera);
      if (this.projVec.z > 1) {
        f.el.style.opacity = '0';
        continue;
      }
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      const scale = t < 0.14 ? 0.65 + (t / 0.14) * 0.62 : 1.25 - t * 0.25;
      f.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
      f.el.style.opacity = t > 0.65 ? String((1 - t) / 0.35) : '1';
    }
  }

  clear() {
    for (const fx of this.effects) {
      this.scene.remove(fx.mesh);
      this.scene.remove(fx.dome);
      fx.mesh.material.dispose();
      fx.dome.material.dispose();
    }
    this.effects = [];
    for (const c of this.craters) {
      this.scene.remove(c.mesh);
      c.mesh.material.dispose();
    }
    this.craters = [];
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      if (!p.sharedMat) p.mesh.material.dispose();
    }
    this.particles = [];
    for (const f of this.floaters) f.el.remove();
    this.floaters = [];
  }
}
