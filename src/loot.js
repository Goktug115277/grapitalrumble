// Spatial-Hashed Loot & Crate Manager for Massive 1.36km Grapital City
// Spawns 180+ smashable Gold/Rare/Common crates across ALL 8 neighborhoods & rooftops!

import * as THREE from 'three';
import { ITEM_TYPES, SPECIAL_MOVE_LIST, WORLD } from './config.js';

const LOOT_CELL = 44;

export class LootManager {
  constructor(scene, assets, world, vfx, audio) {
    this.scene = scene;
    this.assets = assets;
    this.world = world;
    this.vfx = vfx;
    this.audio = audio;

    this.crates = [];
    this.crateGrid = new Map();
    this.pickups = [];
    this.supplyDrops = []; // Live parachuting Golden Championship Supply Drops!
    this.crateTemplate = null;
    this.crateScale = 1;
    this.crateYOffset = 0;
    this._cullTimer = 0;

    // Shared crate ring geometry & tier materials (eliminates 180+ duplicate crate GPU materials!)
    this._crateRingGeo = new THREE.RingGeometry(0.78, 1.05, 16);
    this._crateRingGeo.rotateX(-Math.PI / 2);
    this._crateRingMats = {
      common: new THREE.MeshBasicMaterial({ color: 0xd97706, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
      rare: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      gold: new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    };
    this._crateTierTemplates = {};

    if (assets.models.crate) {
      const box = new THREE.Box3().setFromObject(assets.models.crate.scene);
      const sz = box.getSize(new THREE.Vector3());
      this.crateScale = 1.42 / Math.max(0.1, sz.y);
      this.crateYOffset = -box.min.y * this.crateScale;
      this.crateTemplate = assets.models.crate.scene;

      // Build 3 shared templates (common / rare / gold) so all 180 crates share only 3 materials!
      for (const tier of ['common', 'rare', 'gold']) {
        const tmpl = this.crateTemplate.clone(true);
        const glowColor = tier === 'gold' ? 0xfbbf24 : tier === 'rare' ? 0x38bdf8 : 0xd97706;
        tmpl.scale.setScalar(this.crateScale);
        tmpl.position.y = this.crateYOffset;
        tmpl.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            if (tier !== 'common' && o.material) {
              o.material = o.material.clone();
              o.material.color.lerp(new THREE.Color(glowColor), tier === 'gold' ? 0.48 : 0.25);
              o.material.emissive = new THREE.Color(glowColor);
              o.material.emissiveIntensity = tier === 'gold' ? 0.28 : 0.14;
            }
          }
        });
        this._crateTierTemplates[tier] = tmpl;
      }
    }
  }

  _gridKey(x, z) {
    return `${Math.floor(x / LOOT_CELL)},${Math.floor(z / LOOT_CELL)}`;
  }

  spawnAllCrates() {
    this.clear();

    // 1. Central Wrestling Arena Gold Vault Crates!
    for (const [gx, gz] of [[-6, -6], [6, 6], [-6, 6], [6, -6]]) {
      this._createCrate(new THREE.Vector3(gx, 1.9, gz), 'gold');
    }

    // 2. Rooftop Crates across skyscrapers (tallest towers get Gold Legendary crates!)
    for (let i = 0; i < this.world.rooftops.length; i++) {
      if (i % 2 !== 0) continue; // ~80+ rooftop crates distributed generously
      const r = this.world.rooftops[i];
      if (r.y < 5) continue;
      const tier = r.y > 58 ? 'gold' : r.y > 36 ? 'rare' : 'common';
      this._createCrate(r.clone().add(new THREE.Vector3((i % 3 - 1) * 2.5, 0, ((i + 1) % 3 - 1) * 2.5)), tier);
    }

    // 3. Street, Alley, Park, Beach, Docks & Construction Crates (~120 crates across the 1.36km map!)
    const ringRadii = [58, 125, 210, 310, 420, 540];
    ringRadii.forEach((rad, rIdx) => {
      const count = 12 + rIdx * 4;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rIdx * 0.23;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad;
        if (!this.world.isOverIsland(x, z)) continue;
        const y = this.world.getSurfaceHeightAt(x, z);
        const tier = i % 7 === 0 ? 'gold' : i % 3 === 0 ? 'rare' : 'common';
        this._createCrate(new THREE.Vector3(x, y, z), tier);
      }
    });

    // Ready-to-grab Wrestling Chairs, Metal Trash Cans, Stop Signs & Gold Golf Clubs across Districts!
    const weaponSpots = [
      [-15, -15], [15, 15], [-15, 15], [15, -15],
      [-235, 235], [235, -235], [-235, -235], [235, 235],
      [0, 455], [0, -420], [-450, 0], [450, 0],
    ];
    const wPool = [ITEM_TYPES.WEAPON_CHAIR, ITEM_TYPES.WEAPON_TRASH, ITEM_TYPES.WEAPON_SIGN, ITEM_TYPES.WEAPON_GOLF];
    weaponSpots.forEach(([wx, wz], idx) => {
      const y = this.world.getSurfaceHeightAt(wx, wz);
      this._spawnPickup(
        new THREE.Vector3(wx, y + 0.3, wz),
        'item',
        wPool[idx % wPool.length],
        null
      );
    });
  }

  // Spawn an iconic Parachuting Golden Championship Supply Drop inside the Safe Zone!
  spawnSupplyDrop(x, z) {
    const targetY = this.world.getSurfaceHeightAt(x, z);
    const startY = Math.max(targetY + 115, 130);

    const grp = new THREE.Group();
    // Oversized Radiant Gold Vault Crate
    const vault = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 2.1, 2.1),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.45, roughness: 0.24, metalness: 0.82,
      })
    );
    vault.position.y = 1.05;
    grp.add(vault);

    // Parachute Canopy & Suspension Rigging (detaches upon touchdown!)
    const chute = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.2, side: THREE.DoubleSide, roughness: 0.55 })
    );
    dome.position.y = 7.2;
    chute.add(dome);
    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(4.15, 0.22, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 7.2;
    chute.add(trim);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    for (const [lx, lz] of [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 6.2, 5), lineMat);
      rope.position.set(lx * 0.5, 4.4, lz * 0.5);
      rope.lookAt(lx, 7.2, lz);
      chute.add(rope);
    }
    grp.add(chute);

    // Soaring Golden Sky Beacon visible across the entire 1.36km map!
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.3, 180, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    beacon.position.y = 90;
    grp.add(beacon);

    grp.position.set(x, startY, z);
    this.scene.add(grp);

    const drop = {
      mesh: grp,
      chute,
      beacon,
      pos: new THREE.Vector3(x, startY, z),
      targetY,
      landed: false,
      opened: false,
      crateRef: null,
    };
    this.supplyDrops.push(drop);
    return drop;
  }

  _createCrate(pos, tier = 'common') {
    const grp = new THREE.Group();
    const glowColor = tier === 'gold' ? 0xfbbf24 : tier === 'rare' ? 0x38bdf8 : 0xd97706;

    if (this._crateTierTemplates[tier]) {
      grp.add(this._crateTierTemplates[tier].clone(true));
    } else {
      const fb = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 1.3, 1.3),
        new THREE.MeshStandardMaterial({ color: glowColor, roughness: 0.7 })
      );
      fb.position.y = 0.65;
      grp.add(fb);
    }

    const ring = new THREE.Mesh(this._crateRingGeo, this._crateRingMats[tier] || this._crateRingMats.common);
    ring.position.y = 0.08;
    grp.add(ring);

    grp.position.set(pos.x, pos.y, pos.z);
    grp.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(grp);

    const crate = {
      mesh: grp,
      pos: new THREE.Vector3(pos.x, pos.y, pos.z),
      tier,
      broken: false,
      radius: 1.2,
    };
    this.crates.push(crate);

    const k = this._gridKey(pos.x, pos.z);
    let arr = this.crateGrid.get(k);
    if (!arr) { arr = []; this.crateGrid.set(k, arr); }
    arr.push(crate);
  }

  smashCrate(crate, attacker) {
    if (crate.broken) return;
    crate.broken = true;
    this.scene.remove(crate.mesh);

    const splColor = crate.tier === 'gold' ? 0xf59e0b : crate.tier === 'rare' ? 0x60a5fa : 0x9a6b3e;
    this.vfx.spawnCrateSplinters(crate.pos, splColor);
    this.vfx.spawnShockwave(crate.pos, splColor, 3.0, 0.26);
    if (attacker?.isPlayer) this.audio.playCrateBreak();

    if (crate.tier === 'supply') {
      this.vfx.spawnConfetti(crate.pos, 32);
      this.vfx.spawnShockwave(crate.pos, 0xfacc15, 7.5, 0.55);
      // Super-Gold Supply Vault Jackpot: 2 Epic Magazines + 2 Pods + Golden Chicken + Epic Weapon!
      const epicMoves = SPECIAL_MOVE_LIST.filter((m) => m.rarity === 'epic');
      const items = [
        { k: 'magazine', m: epicMoves[Math.floor(Math.random() * epicMoves.length)] },
        { k: 'magazine', m: epicMoves[(Math.floor(Math.random() * epicMoves.length) + 1) % epicMoves.length] },
        { k: 'item', it: ITEM_TYPES.GOLD_CHICKEN },
        { k: 'item', it: ITEM_TYPES.PROTEIN_CORE },
        { k: 'item', it: ITEM_TYPES.PROTEIN_ARMS },
        { k: 'item', it: Math.random() < 0.5 ? ITEM_TYPES.WEAPON_SIGN : ITEM_TYPES.WEAPON_GOLF },
      ];
      items.forEach((entry, idx) => {
        const ang = (idx / items.length) * Math.PI * 2;
        const dropPos = crate.pos.clone().add(new THREE.Vector3(Math.cos(ang) * 2.0, 0.6, Math.sin(ang) * 2.0));
        this._spawnPickup(dropPos, entry.k, entry.it || null, entry.m || null);
      });
      if (crate.supplyDropRef) crate.supplyDropRef.opened = true;
      return;
    }

    // Generous Battle Royale crate loot: 2-4 glowing pickups!
    const dropCount = crate.tier === 'gold' ? 4 : crate.tier === 'rare' ? 3 : 2;
    const weaponChoices = [ITEM_TYPES.WEAPON_CHAIR, ITEM_TYPES.WEAPON_TRASH, ITEM_TYPES.WEAPON_SIGN, ITEM_TYPES.WEAPON_GOLF];
    for (let i = 0; i < dropCount; i++) {
      const ang = (i / dropCount) * Math.PI * 2 + Math.random();
      const dropPos = crate.pos.clone().add(new THREE.Vector3(Math.cos(ang) * 1.35, 0.5, Math.sin(ang) * 1.35));
      const roll = Math.random();

      if (i === 0 && (crate.tier === 'gold' || crate.tier === 'rare' || roll < 0.88)) {
        const pool = crate.tier === 'gold'
          ? SPECIAL_MOVE_LIST.filter((m) => m.rarity === 'epic' || m.rarity === 'rare')
          : SPECIAL_MOVE_LIST;
        const move = pool[Math.floor(Math.random() * pool.length)];
        this._spawnPickup(dropPos, 'magazine', null, move);
      } else if (i === 1 || roll < 0.52) {
        const pods = [ITEM_TYPES.PROTEIN_CORE, ITEM_TYPES.PROTEIN_ARMS, ITEM_TYPES.PROTEIN_LEGS];
        this._spawnPickup(dropPos, 'item', pods[Math.floor(Math.random() * pods.length)], null);
      } else if (roll < 0.78) {
        this._spawnPickup(dropPos, 'item', ITEM_TYPES.CHICKEN, null);
      } else {
        const w = weaponChoices[Math.floor(Math.random() * weaponChoices.length)];
        this._spawnPickup(dropPos, 'item', w, null);
      }
    }
  }

  spawnMagazine(pos, moveDef, droppedBy = null) {
    if (!moveDef) return;
    this._spawnPickup(pos, 'magazine', null, moveDef, {
      droppedBy,
      dropIgnoreUntil: droppedBy ? performance.now() + 4000 : 0,
    });
  }

  _spawnPickup(pos, kind, itemDef, moveDef, meta = {}) {
    const grp = new THREE.Group();
    const color = kind === 'magazine'
      ? new THREE.Color(moveDef.color).getHex()
      : new THREE.Color(itemDef.color).getHex();

    if (kind === 'magazine') {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.96, 0.16),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.25 })
      );
      book.rotation.x = -0.25;
      grp.add(book);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.19), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      stripe.position.y = 0.2;
      stripe.rotation.x = -0.25;
      grp.add(stripe);
      // Tall glowing Rumbleverse vertical loot beacon so Skill Magazines are unmistakable!
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.28, 3.2, 10, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      beam.position.y = 1.25;
      grp.add(beam);
    } else if (itemDef.id === 'chair' && this.assets.models.chair) {
      const m = this.assets.models.chair.scene.clone(true);
      const box = new THREE.Box3().setFromObject(m);
      const sc = 0.98 / Math.max(0.1, box.getSize(new THREE.Vector3()).y);
      m.scale.setScalar(sc);
      m.position.y = -box.min.y * sc - 0.3;
      grp.add(m);
    } else if (itemDef.id === 'trashcan' && this.assets.models.trash_can) {
      const m = this.assets.models.trash_can.scene.clone(true);
      const box = new THREE.Box3().setFromObject(m);
      const sc = 0.88 / Math.max(0.1, box.getSize(new THREE.Vector3()).y);
      m.scale.setScalar(sc);
      m.position.y = -box.min.y * sc - 0.3;
      grp.add(m);
    } else if (itemDef.id === 'stopsign') {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 8), this.assets.materials.chrome);
      grp.add(pole);
      const oct = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.06, 8),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x991b1b, emissiveIntensity: 0.35, roughness: 0.35 })
      );
      oct.rotation.x = Math.PI / 2;
      oct.position.y = 0.52;
      grp.add(oct);
    } else if (itemDef.id === 'golfclub') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.25, 8), this.assets.materials.chrome);
      shaft.rotation.z = 0.35;
      grp.add(shaft);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.10), this.assets.materials.gold);
      head.position.set(0.22, -0.52, 0);
      grp.add(head);
    } else if (itemDef.id === 'chicken' || itemDef.id === 'gold_chicken') {
      const isGold = itemDef.id === 'gold_chicken';
      const meat = new THREE.Mesh(
        new THREE.SphereGeometry(isGold ? 0.34 : 0.28, 12, 10),
        new THREE.MeshStandardMaterial({
          color: isGold ? 0xfacc15 : 0xc2691e,
          emissive: isGold ? 0xf59e0b : 0x000000,
          emissiveIntensity: isGold ? 0.65 : 0,
          metalness: isGold ? 0.78 : 0.05,
          roughness: isGold ? 0.22 : 0.42,
        })
      );
      meat.scale.set(1.25, 0.95, 0.95);
      grp.add(meat);
      const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.48, 8), new THREE.MeshStandardMaterial({ color: 0xfef9c3 }));
      bone.rotation.z = Math.PI / 2;
      bone.position.x = -0.34;
      grp.add(bone);
    } else {
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.16, 0.62, 14),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.42, roughness: 0.25, metalness: 0.35 })
      );
      grp.add(bottle);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.13, 14), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
      cap.position.y = 0.35;
      grp.add(cap);
    }

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.62, 18),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.45;
    grp.add(halo);

    const floorY = this.world.getSurfaceHeightAt(pos.x, pos.z);
    grp.position.set(pos.x, floorY + 0.72, pos.z);
    this.scene.add(grp);

    this.pickups.push({
      mesh: grp,
      pos: new THREE.Vector3(pos.x, floorY + 0.72, pos.z),
      baseY: floorY + 0.72,
      kind,
      itemDef,
      moveDef,
      droppedBy: meta.droppedBy || null,
      dropIgnoreUntil: meta.dropIgnoreUntil || 0,
      taken: false,
      age: Math.random() * 6,
    });
  }

  checkCrateHit(attackPos, range, attacker) {
    let hitAny = false;
    const cx0 = Math.floor((attackPos.x - range - 2) / LOOT_CELL);
    const cx1 = Math.floor((attackPos.x + range + 2) / LOOT_CELL);
    const cz0 = Math.floor((attackPos.z - range - 2) / LOOT_CELL);
    const cz1 = Math.floor((attackPos.z + range + 2) / LOOT_CELL);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.crateGrid.get(`${cx},${cz}`);
        if (!list) continue;
        for (const c of list) {
          if (c.broken) continue;
          const dx = c.pos.x - attackPos.x;
          const dz = c.pos.z - attackPos.z;
          const dy = Math.abs(c.pos.y - attackPos.y);
          if (dx * dx + dz * dz <= (range + c.radius) * (range + c.radius) && dy < 2.6) {
            this.smashCrate(c, attacker);
            hitAny = true;
          }
        }
      }
    }
    return hitAny;
  }

  findNearestCrate(pos, maxDist = 55) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    const rCells = Math.ceil(maxDist / LOOT_CELL);
    const cx0 = Math.floor(pos.x / LOOT_CELL);
    const cz0 = Math.floor(pos.z / LOOT_CELL);
    for (let dx = -rCells; dx <= rCells; dx++) {
      for (let dz = -rCells; dz <= rCells; dz++) {
        const list = this.crateGrid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!list) continue;
        for (const c of list) {
          if (c.broken) continue;
          const d2 = (c.pos.x - pos.x) ** 2 + (c.pos.z - pos.z) ** 2;
          if (d2 < bestD2 && Math.abs(c.pos.y - pos.y) < 16) {
            bestD2 = d2;
            best = c;
          }
        }
      }
    }
    return best;
  }

  findNearestPickup(pos, maxDist = 3.2, ignoreFighterId = null) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    const now = performance.now();
    for (const p of this.pickups) {
      if (p.taken) continue;
      if (ignoreFighterId && p.droppedBy === ignoreFighterId && now < p.dropIgnoreUntil) continue;
      const dx = p.pos.x - pos.x;
      const dz = p.pos.z - pos.z;
      const dy = Math.abs(p.pos.y - (pos.y + 0.8));
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2 && dy < 2.5) {
        bestD2 = d2;
        best = p;
      }
    }
    return best;
  }

  consumePickup(pickup) {
    if (!pickup || pickup.taken) return;
    pickup.taken = true;
    this.scene.remove(pickup.mesh);
  }

  update(dt, playerPos = null) {
    // Animate descending Golden Championship Supply Drops!
    for (const d of this.supplyDrops) {
      if (d.opened) continue;
      if (!d.landed) {
        d.pos.y -= 13.5 * dt;
        d.mesh.position.y = d.pos.y;
        d.mesh.rotation.y += dt * 0.6;
        d.chute.rotation.z = Math.sin(performance.now() * 0.0025) * 0.08;
        if (d.pos.y <= d.targetY) {
          d.pos.y = d.targetY;
          d.mesh.position.y = d.targetY;
          d.landed = true;
          d.mesh.remove(d.chute);
          this.vfx.spawnShockwave(d.pos, 0xfacc15, 9.5, 0.6);
          this.vfx.spawnCrater(d.pos, 4.5, 0xfacc15);

          // Register landed Supply Vault directly in the smashable crate grid!
          const crate = {
            mesh: d.mesh,
            pos: d.pos.clone(),
            tier: 'supply',
            broken: false,
            radius: 1.65,
            supplyDropRef: d,
          };
          d.crateRef = crate;
          this.crates.push(crate);
          const k = this._gridKey(d.pos.x, d.pos.z);
          let arr = this.crateGrid.get(k);
          if (!arr) { arr = []; this.crateGrid.set(k, arr); }
          arr.push(crate);
        }
      } else if (d.beacon) {
        d.beacon.material.opacity = 0.16 + Math.sin(performance.now() * 0.006) * 0.08;
      }
    }

    // Distance-cull off-area crates (>125m; gold >165m) & pickups (>115m) every 0.22s!
    // (Supply Drops keep full visibility from anywhere on the 1.36km map!)
    this._cullTimer -= dt;
    if (playerPos && this._cullTimer <= 0) {
      this._cullTimer = 0.22;
      const px = playerPos.x, pz = playerPos.z;
      for (const c of this.crates) {
        if (c.broken || c.tier === 'supply') continue;
        const dx = c.pos.x - px, dz = c.pos.z - pz;
        const maxD2 = c.tier === 'gold' ? 165 * 165 : 125 * 125;
        c.mesh.visible = (dx * dx + dz * dz) < maxD2;
      }
      for (const p of this.pickups) {
        if (p.taken) continue;
        const dx = p.pos.x - px, dz = p.pos.z - pz;
        p.mesh.visible = (dx * dx + dz * dz) < 115 * 115;
      }
    }

    for (const p of this.pickups) {
      if (p.taken || !p.mesh.visible) continue;
      p.age += dt;
      p.mesh.rotation.y = p.age * 1.8;
      p.mesh.position.y = p.baseY + Math.sin(p.age * 3.2) * 0.14;
    }
  }

  clear() {
    for (const c of this.crates) this.scene.remove(c.mesh);
    for (const d of this.supplyDrops) this.scene.remove(d.mesh);
    for (const p of this.pickups) this.scene.remove(p.mesh);
    this.crates = [];
    this.crateGrid.clear();
    this.supplyDrops = [];
    this.pickups = [];
  }
}
