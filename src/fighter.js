// Rigged 3D Humanoid Fighter — 4 Mixamo Rigs (Soldier, HVGirl, Michelle, Xbot),
// Bone-Attached Wrestling Gloves & Championship Belt, FighterAnimator Keyframe Moves,
// Soft-Lock Target Tracking Lunge, Authentic Priority Combat & Battle Royale Progression

import * as THREE from 'three';
import * as SkeletonUtils from '../vendor/three/addons/utils/SkeletonUtils.js';
import {
  WORLD,
  BASE_HP,
  PRIORITY,
  MOVE_TYPE,
  PERKS,
  ITEM_TYPES,
} from './config.js';
import { FighterAnimator } from './animator.js';

// Shared GPU geometries reused across all 30 fighters (cuts ~250 duplicate GPU buffers!)
const SHARED_SHIELD_GEO = new THREE.IcosahedronGeometry(1.18, 1);
const SHARED_VICIOUS_GEO = new THREE.TorusGeometry(0.98, 0.09, 8, 24);
const SHARED_SUPERRING_GEO = new THREE.RingGeometry(0.65, 1.38, 24);
const SHARED_SUPERCOL_GEO = new THREE.CylinderGeometry(0.85, 1.05, 2.25, 16, 1, true);
const SHARED_STAR_GEO = new THREE.OctahedronGeometry(0.11, 0);
const SHARED_SHADOW_GEO = new THREE.CircleGeometry(0.75, 16);
SHARED_SHADOW_GEO.rotateX(-Math.PI / 2);
const SHARED_LOCKRING_GEO = new THREE.RingGeometry(0.95, 1.25, 20);
SHARED_LOCKRING_GEO.rotateX(-Math.PI / 2);
const SHARED_CHARGE_GEO = new THREE.TorusGeometry(0.95, 0.085, 8, 28);
const SHARED_CHARGECOL_GEO = new THREE.CylinderGeometry(0.7, 1.15, 1.9, 16, 1, true);

export class Fighter {
  constructor(id, profile, isPlayer, scene, assets, world, vfx, audio, loot) {
    this.id = id;
    this.name = profile.name || (isPlayer ? 'SEN' : 'BOT');
    this.teamId = isPlayer ? 'humans' : `bot_${id}`;
    this.isRemotePlayer = false;
    this.remoteTargetPos = null;
    this.remoteTargetYaw = 0;
    this.profile = { ...profile };
    this.isPlayer = isPlayer;
    this.scene = scene;
    this.assets = assets;
    this.world = world;
    this.vfx = vfx;
    this.audio = audio;
    this.loot = loot;

    // Spatial state
    this.pos = new THREE.Vector3(0, WORLD.BARGE_HEIGHT + 3, 0);
    this.vel = new THREE.Vector3();
    this.facingYaw = 0;
    this.grounded = false;
    this.alive = true;
    this.inBarge = true;
    this.skydiving = false;
    this.isLobbyShowcase = false;

    // Combat stats (High-HP tactical Battle Royale duels!)
    this.maxHp = BASE_HP;
    this.hp = BASE_HP;
    this.maxStamina = 100;
    this.stamina = 100;
    this.damageMult = 1.0;
    this.botDamageScalar = 1.0; // tuned by Bot Difficulty!
    this.pods = [];
    this.grabCooldown = 0;      // Prevents right-click grab spam!
    this.grabImmuneTimer = 0;   // Anti-chain-grab protection after being slammed!
    this.magPickupCooldown = 0; // Prevents bots from re-picking up dropped skill magazines!
    this.chargeTime = 0;        // Left-Click charged heavy strike timer
    this._chargeSparkTimer = 0;
    this.blockStartTime = 0;    // Perfect Parry timing window (0.23s!)
    this.moveSerial = 0;        // Increments per started attack for AI reaction tracking
    this.airDodgeUsed = false;  // Allows 1 authentic Rumbleverse mid-air dodge per jump!
    this.emoteCooldown = 0;
    this.lobbyEmoteTimer = 0;
    this.trailTimer = 0;
    this._animAccumDt = 0;
    this.onCombatEvent = null;  // Hooked by main.js for Combo HUD, FOV punch & Announcer Banners!

    // Superstar & Perks
    this.superMeter = 0;
    this.superstarActive = false;
    this.superstarTimer = 0;
    this.damageDealt = 0;
    this.kos = 0;
    this.unlockedPerks = new Set();

    // Start EMPTY Q & E Special Slots (authentic Battle Royale: smash crates to learn specials!)
    this.specials = [null, null];
    this.pockets = [ITEM_TYPES.CHICKEN, null, null, null];
    this.heldWeapon = null;

    // Combat Action State Machine
    this.state = 'idle';
    this.stateTimer = 0;
    this.stateDuration = 0;
    this.comboStep = 0;
    this.comboWindow = 0;
    this.currentMove = null;
    this.hitTargets = new Set();
    this.multiHitCount = 0;
    this.iFrames = 0;
    this.grabTarget = null;
    this.grabber = null;
    this.fallStartY = 0;
    this.peakAirY = 0;
    this.lastAttacker = null;
    this.lastHitMoveName = '';
    this.idleStillTimer = 0;
    this.landedTime = 0;

    // Climbing & wall-avoidance memory
    this.climbNormal = new THREE.Vector3();
    this.climbPhase = 0;
    this.climbStepSoundTimer = 0;
    this.lastWallHit = false;
    this.lastWallNormal = new THREE.Vector3();

    // Ring-Out 10s DQ timer
    this.ringOutTimer = WORLD.RING_OUT_LIMIT;
    this.outsideRing = false;
    this.ringWarnTick = 0;

    // 3D Hierarchy
    this.root = new THREE.Group();
    this.modelPivot = new THREE.Group();
    this.root.add(this.modelPivot);

    this.modelClone = null;
    this.modelKey = 'Soldier';
    this.bones = {};
    this.mixer = null;
    this.actions = {};
    this.activeAction = null;
    this.animator = new FighterAnimator(this);

    this.shieldMesh = null;
    this.viciousRing = null;
    this.superAura = null;
    this.chargeAura = null;
    this.dizzyGroup = null;
    this.contactShadow = null;
    this.diveReticle = null;
    this.lockRing = null;
    this.weaponAttachMesh = null;
    this.beltGroup = null;
    this.gloveMeshes = [];
    this.nameplate = null;
    this.hpBarCanvas = null;
    this.hpBarTex = null;

    this._buildRiggedMesh();
    this._buildStatusVisuals();
    this.scene.add(this.root);
  }

  _buildRiggedMesh() {
    this.modelKey = this.assets.models[this.profile.model] ? this.profile.model : 'Soldier';
    const gltf = this.assets.models[this.modelKey];
    if (!gltf) return;

    const clone = SkeletonUtils.clone(gltf.scene);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = box.getSize(new THREE.Vector3());
    const scale = 1.88 / Math.max(0.2, sz.y);
    const [sx, sy, szMul] = Array.isArray(this.profile.scale) ? this.profile.scale : [1, 1, 1];
    clone.scale.set(clone.scale.x * scale * sx, clone.scale.y * scale * sy, clone.scale.z * scale * szMul);

    clone.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(clone);
    clone.position.y -= box2.min.y;

    // Normalize forward facing (+Z): Soldier faces -Z natively; HVGirl/Michelle/Xbot face +Z
    if (this.modelKey === 'Soldier') {
      clone.rotation.y = Math.PI;
    }

    this.bones = {};
    clone.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = this.isPlayer || this.isLobbyShowcase;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        if (obj.material) {
          obj.material = Array.isArray(obj.material)
            ? obj.material.map((m) => m.clone())
            : obj.material.clone();
        }
      }
      if (obj.isBone) {
        const clean = obj.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        this.bones[clean] = obj;
      }
    });

    this.modelClone = clone;
    this.modelPivot.add(clone);
    this._attachWrestlingGear();
    this._attachCharacterAccessory();
    this.applyOutfit(this.profile);

    // Setup real Mixamo AnimationMixer
    this.mixer = new THREE.AnimationMixer(clone);
    const clipSet = this.assets.animations[this.modelKey] || this.assets.animations.Xbot;
    if (clipSet) {
      for (const k of ['idle', 'walk', 'run']) {
        if (clipSet[k]) {
          this.actions[k] = this.mixer.clipAction(clipSet[k]);
        }
      }
      if (this.actions.idle) {
        this.actions.idle.play();
        this.activeAction = this.actions.idle;
      }
    }
  }

  _attachWrestlingGear() {
    // 1. Sleek Championship Belt (fitted directly to waist!)
    const beltGrp = new THREE.Group();
    const rad = this.modelKey === 'Soldier' ? 0.178 : this.modelKey === 'HVGirl' ? 0.145 : 0.15;
    const strap = new THREE.Mesh(
      new THREE.CylinderGeometry(rad, rad * 1.03, 0.082, 22, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide })
    );
    beltGrp.add(strap);
    const buckleMat = new THREE.MeshStandardMaterial({
      color: this.profile.belt || 0xffd700,
      metalness: 0.92,
      roughness: 0.18,
      emissive: 0x78350f,
      emissiveIntensity: 0.25,
    });
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.105, 0.028), buckleMat);
    buckle.position.set(0, 0, rad + 0.008);
    buckle.name = 'belt_plate';
    beltGrp.add(buckle);
    for (const sx of [-1, 1]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.072, 0.065), buckleMat);
      sp.position.set(sx * (rad + 0.005), 0, 0.04);
      sp.name = 'belt_plate';
      beltGrp.add(sp);
    }
    beltGrp.position.y = this.modelKey === 'Soldier' ? 1.03 : 0.99;
    this.modelPivot.add(beltGrp);
    this.beltGroup = beltGrp;

    // Clean articulated hands (zero cartoon sphere blobs!); keep sleek fitted Championship Belt!
    this.gloveMeshes = [];
  }

  // Signature 3D Character Accessories (Crown, Horns, Cyber Visor, Mohawk, Halo, Mask, Cape, Energy Wings, Bandana!)
  _attachCharacterAccessory() {
    const acc = this.profile.accessory;
    if (!acc || acc === 'none') return;
    const accentHex = this.profile.accent ?? 0xfacc15;
    const primHex = this.profile.primary ?? 0x2563eb;
    const sy = Array.isArray(this.profile.scale) ? this.profile.scale[1] : 1;
    const headY = 1.76 * sy;
    const backY = 1.38 * sy;

    const grp = new THREE.Group();
    const glowMat = new THREE.MeshBasicMaterial({ color: accentHex });
    const metalMat = new THREE.MeshStandardMaterial({ color: accentHex, metalness: 0.85, roughness: 0.2, emissive: accentHex, emissiveIntensity: 0.35 });

    if (acc === 'crown') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.11, 8), metalMat);
      base.position.y = headY + 0.12;
      grp.add(base);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.12, 5), metalMat);
        spike.position.set(Math.cos(a) * 0.12, headY + 0.21, Math.sin(a) * 0.12);
        grp.add(spike);
      }
    } else if (acc === 'horns') {
      for (const sx of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.28, 7), metalMat);
        horn.position.set(sx * 0.15, headY + 0.14, 0.02);
        horn.rotation.z = sx * -0.58;
        horn.rotation.x = 0.25;
        grp.add(horn);
      }
    } else if (acc === 'visor') {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.14), glowMat);
      v.position.set(0, headY - 0.02, 0.10);
      grp.add(v);
    } else if (acc === 'mohawk') {
      for (let i = 0; i < 4; i++) {
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.16, 5), glowMat);
        fin.position.set(0, headY + 0.14 - i * 0.015, 0.08 - i * 0.07);
        fin.rotation.x = -0.25 * i;
        grp.add(fin);
      }
    } else if (acc === 'halo') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 22), glowMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, headY + 0.26, 0);
      grp.add(ring);
    } else if (acc === 'mask') {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.24), metalMat);
      crest.position.set(0, headY + 0.12, 0.02);
      grp.add(crest);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.08), glowMat);
      brow.position.set(0, headY + 0.03, 0.11);
      grp.add(brow);
    } else if (acc === 'bandana') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.026, 6, 18), glowMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(0, headY + 0.04, 0);
      grp.add(band);
      for (const sx of [-0.04, 0.04]) {
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.28, 0.015), glowMat);
        tail.position.set(sx, headY - 0.08, -0.16);
        tail.rotation.x = 0.35;
        grp.add(tail);
      }
    } else if (acc === 'cape') {
      const capeMat = new THREE.MeshStandardMaterial({ color: primHex, emissive: accentHex, emissiveIntensity: 0.18, side: THREE.DoubleSide, roughness: 0.5 });
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.05), capeMat);
      cape.position.set(0, backY - 0.36, -0.24);
      cape.rotation.x = 0.18;
      grp.add(cape);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.06, 0.04), metalMat);
      trim.position.set(0, backY + 0.14, -0.14);
      grp.add(trim);
    } else if (acc === 'wings') {
      const wMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.72, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      for (const sx of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.42), wMat);
        wing.position.set(sx * 0.44, backY + 0.08, -0.22);
        wing.rotation.y = sx * -0.45;
        wing.rotation.z = sx * 0.25;
        grp.add(wing);
      }
    }
    this.modelPivot.add(grp);
  }

  applyOutfit(outfit) {
    this.profile = { ...this.profile, ...outfit };
    const primaryCol = new THREE.Color(this.profile.primary ?? 0x2563eb);
    const accentCol = new THREE.Color(this.profile.accent ?? 0xfacc15);
    const beltCol = new THREE.Color(this.profile.belt ?? 0xffd700);
    const gloveCol = new THREE.Color(this.profile.gloves ?? 0xef4444);

    if (this.modelClone) {
      this.modelClone.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          const mn = (mat.name || '').toLowerCase();
          if (this.modelKey === 'Xbot') {
            if (mn.includes('joint')) {
              mat.color.setHex(0x1e293b);
              mat.metalness = 0.55;
              mat.roughness = 0.4;
              mat.emissive.copy(accentCol);
              mat.emissiveIntensity = 0.16;
            } else {
              mat.color.copy(primaryCol).lerp(new THREE.Color(0x1e293b), 0.15);
              mat.metalness = 0.30;
              mat.roughness = 0.46;
            }
          } else if (this.modelKey === 'Soldier') {
            if (mn.includes('visor')) {
              mat.color.copy(accentCol);
              mat.emissive.copy(accentCol);
              mat.emissiveIntensity = 0.9;
              mat.roughness = 0.12;
              mat.metalness = 0.92;
            } else {
              mat.color.setHex(0xffffff).lerp(primaryCol, 0.32);
              mat.roughness = 0.55;
            }
          } else if (this.modelKey === 'Michelle' || this.modelKey === 'HVGirl') {
            // Subtle outfit accent tint preserving realistic skin & hair textures!
            if (!mn.includes('skin') && !mn.includes('face') && !mn.includes('hair') && !mn.includes('eye')) {
              mat.color.setHex(0xffffff).lerp(primaryCol, 0.18);
            }
            mat.roughness = 0.58;
          }
        }
      });
    }

    if (this.beltGroup) {
      this.beltGroup.traverse((o) => {
        if (o.isMesh && o.name === 'belt_plate') {
          o.material.color.copy(beltCol);
        }
      });
    }
    for (const g of this.gloveMeshes) {
      g.material.color.copy(gloveCol);
    }
  }

  _buildStatusVisuals() {
    // 1. Hexagonal Block Shield Bubble (shared geometry)
    this.shieldMesh = new THREE.Mesh(
      SHARED_SHIELD_GEO,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    this.shieldMesh.add(new THREE.Mesh(
      SHARED_SHIELD_GEO,
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true, transparent: true, opacity: 0.55 })
    ));
    this.shieldMesh.position.y = 1.05;
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    // 2. Red Vicious Unblockable Flash Aura (telegraphs RED unblockables clearly!)
    this.viciousRing = new THREE.Mesh(
      SHARED_VICIOUS_GEO,
      new THREE.MeshBasicMaterial({ color: 0xff1e3c, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending })
    );
    this.viciousRing.rotation.x = Math.PI / 2;
    this.viciousRing.position.y = 1.15;
    this.viciousRing.visible = false;
    this.root.add(this.viciousRing);

    // 3. Golden Superstar Aura
    this.superAura = new THREE.Group();
    const sRing = new THREE.Mesh(
      SHARED_SUPERRING_GEO,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sRing.rotation.x = -Math.PI / 2;
    sRing.position.y = 0.08;
    this.superAura.add(sRing);
    const sCol = new THREE.Mesh(
      SHARED_SUPERCOL_GEO,
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.26, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sCol.position.y = 1.12;
    this.superAura.add(sCol);
    this.superAura.visible = false;
    this.root.add(this.superAura);

    // 3b. Charged Heavy Strike Power Aura (gold -> fiery orange!)
    this.chargeAura = new THREE.Group();
    const cRing = new THREE.Mesh(
      SHARED_CHARGE_GEO,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    cRing.rotation.x = Math.PI / 2;
    cRing.position.y = 0.25;
    cRing.name = 'charge_ring';
    this.chargeAura.add(cRing);
    const cCol = new THREE.Mesh(
      SHARED_CHARGECOL_GEO,
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    cCol.position.y = 1.0;
    cCol.name = 'charge_col';
    this.chargeAura.add(cCol);
    this.chargeAura.visible = false;
    this.root.add(this.chargeAura);

    // 4. Stamina-Break Dizzy Stars
    this.dizzyGroup = new THREE.Group();
    this.dizzyGroup.position.y = 2.18;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const star = new THREE.Mesh(SHARED_STAR_GEO, starMat);
      star.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      this.dizzyGroup.add(star);
    }
    this.dizzyGroup.visible = false;
    this.root.add(this.dizzyGroup);

    // 5. Real Ground Contact Drop-Shadow Disc (shared geometry)
    this.contactShadow = new THREE.Mesh(
      SHARED_SHADOW_GEO,
      new THREE.MeshBasicMaterial({ color: 0x050810, transparent: true, opacity: 0.44, depthWrite: false })
    );
    this.contactShadow.position.y = 0.08;
    this.scene.add(this.contactShadow);

    // 6. Player-Only Glowing Dive / Air-Elbow Aiming Reticle on Ground!
    if (this.isPlayer) {
      const drGeo = new THREE.RingGeometry(1.1, 1.85, 28);
      drGeo.rotateX(-Math.PI / 2);
      this.diveReticle = new THREE.Mesh(
        drGeo,
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
      );
      this.diveReticle.visible = false;
      this.scene.add(this.diveReticle);
    }

    // 7. Soft-Lock Target Indicator Ring under targeted Bot!
    if (!this.isPlayer) {
      this.lockRing = new THREE.Mesh(
        SHARED_LOCKRING_GEO,
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
      );
      this.lockRing.position.y = 0.1;
      this.lockRing.visible = false;
      this.root.add(this.lockRing);
    }

    // 8. Overhead Nameplate & HP Bar for AI Bots
    if (!this.isPlayer) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      this.hpBarCanvas = c;
      this.hpBarTex = new THREE.CanvasTexture(c);
      this.hpBarTex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.hpBarTex, transparent: true, depthTest: true }));
      sp.scale.set(2.4, 0.6, 1);
      sp.position.y = 2.42;
      this.root.add(sp);
      this.nameplate = sp;
      this._redrawNameplate();
    }
  }

  _redrawNameplate() {
    if (!this.hpBarCanvas) return;
    const ctx = this.hpBarCanvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);

    const isMate = !this.isPlayer && this.teamId === 'humans';
    ctx.fillStyle = isMate ? 'rgba(6, 36, 66, 0.88)' : 'rgba(10, 15, 28, 0.78)';
    ctx.beginPath();
    ctx.roundRect(14, 4, 228, 26, 8);
    ctx.fill();
    if (isMate) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = this.superstarActive ? '#fde047' : isMate ? '#7dd3fc' : '#f8fafc';
    ctx.font = 'bold 17px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const label = isMate ? `🛡️ ${this.name}` : this.name;
    ctx.fillText(this.superstarActive ? `★ ${label} ★` : label, 128, 22);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(24, 35, 208, 17);
    const pct = Math.max(0, Math.min(1, this.hp / this.maxHp));
    ctx.fillStyle = isMate ? '#38bdf8' : pct > 0.5 ? '#22c55e' : pct > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(26, 37, Math.round(204 * pct), 13);
    ctx.strokeStyle = isMate ? 'rgba(125,211,252,0.85)' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 35, 208, 17);
    this.hpBarTex.needsUpdate = true;
  }

  applyRemoteState(s, dt) {
    if (!s) return;
    if (!this.remoteTargetPos) {
      this.remoteTargetPos = new THREE.Vector3(s.x, s.y, s.z);
      this.pos.set(s.x, s.y, s.z);
    } else {
      this.remoteTargetPos.set(s.x, s.y, s.z);
    }
    this.remoteTargetYaw = s.yaw || 0;
    const prevHp = this.hp;
    const prevSuper = this.superstarActive;
    const prevAlive = this.alive;
    if (typeof s.maxHp === 'number') this.maxHp = s.maxHp;
    if (typeof s.hp === 'number') this.hp = s.hp;
    if (typeof s.kos === 'number') this.kos = s.kos;
    if (typeof s.dmg === 'number') this.damageDealt = s.dmg;
    this.inBarge = Boolean(s.inBarge);
    this.skydiving = Boolean(s.skydiving);
    this.state = s.state || 'idle';
    this.superstarActive = Boolean(s.super);
    this.alive = s.alive !== false;

    const k = Math.min(1, dt * 14);
    const oldX = this.pos.x, oldZ = this.pos.z;
    this.pos.lerp(this.remoteTargetPos, k);
    let diff = this.remoteTargetYaw - this.facingYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facingYaw += diff * k;
    this.grounded = !this.skydiving && Math.abs(this.vel.y) < 0.5;
    const moveSpd = dt > 0.001 ? Math.hypot(this.pos.x - oldX, this.pos.z - oldZ) / dt : 0;

    if (prevAlive !== this.alive) {
      this.root.visible = this.alive;
      if (this.contactShadow) this.contactShadow.visible = this.alive;
    }
    if (prevHp !== this.hp || prevSuper !== this.superstarActive) {
      this._redrawNameplate();
    }
    if (this.alive) {
      this._syncTransformAndAnim(dt, moveSpd, null, null);
    }
  }

  _switchLocomotion(name, fade = 0.14) {
    const next = this.actions[name];
    if (!next || next === this.activeAction) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (this.activeAction) this.activeAction.fadeOut(fade);
    this.activeAction = next;
  }

  launchFromCannon(origin, launchVel) {
    this.inBarge = false;
    this.skydiving = true;
    this.state = 'skydive';
    this.pos.copy(origin);
    this.vel.copy(launchVel);
    this.facingYaw = Math.atan2(launchVel.x, launchVel.z);
    this.peakAirY = origin.y;
    this.vfx.spawnCannonSmoke(origin);
    if (this.isPlayer) this.audio.playCannon();
  }

  getForwardVec(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
  }

  canAct() {
    return this.alive && !this.inBarge && !this.skydiving && (this.state === 'idle' || this.state === 'block' || this.state === 'emote');
  }

  // ===================== SOFT-LOCK TARGET ASSIST + MELEE LUNGE =====================
  // Makes hitting bots feel crisp, snappy, and 100% reliable (just like authentic Rumbleverse!)
  _aimAndLunge(allFighters, aimYaw, baseLungeSpeed) {
    if (typeof aimYaw === 'number') {
      this.facingYaw = aimYaw;
    }
    const fwd = this.getForwardVec();
    let bestTarget = null;
    let bestScore = Infinity;

    if (allFighters) {
      for (const other of allFighters) {
        if (other === this || !other.alive || other.inBarge || other.skydiving || other.teamId === this.teamId) continue;
        const dx = other.pos.x - this.pos.x;
        const dz = other.pos.z - this.pos.z;
        const dy = Math.abs(other.pos.y - this.pos.y);
        const dist = Math.hypot(dx, dz);
        if (dist > 7.8 || dy > 3.2) continue;
        const dot = dist > 0.1 ? (dx * fwd.x + dz * fwd.z) / dist : 1;
        if (dot < -0.15) continue; // generous forward/side tracking cone!
        const score = dist * (1.45 - dot * 0.5);
        if (score < bestScore) {
          bestScore = score;
          bestTarget = other;
        }
      }
    }

    if (bestTarget) {
      const dx = bestTarget.pos.x - this.pos.x;
      const dz = bestTarget.pos.z - this.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      this.facingYaw = Math.atan2(dx, dz);
      // Close the gap smoothly to sweet-spot striking range (~1.4m) without overshooting!
      const closeSpd = dist > 1.7 ? Math.min(20.0, Math.max(baseLungeSpeed, dist * 3.4)) : baseLungeSpeed * 0.4;
      this.vel.x = (dx / dist) * closeSpd;
      this.vel.z = (dz / dist) * closeSpd;
    } else {
      this.vel.x = fwd.x * baseLungeSpeed;
      this.vel.z = fwd.z * baseLungeSpeed;
    }
  }

  // ===================== COMBAT ACTIONS =====================

  startBasicStrike(isSprinting = false, allFighters = null, aimYaw = null) {
    if (!this.alive || this.inBarge || this.skydiving) return false;

    // Mid-air LMB -> Iconic Rumbleverse AIR ELBOW DROP!
    if (!this.grounded && this.state === 'idle' && this.pos.y > 1.2) {
      this.state = 'attack';
      this.stateTimer = 0;
      this.stateDuration = 2.0;
      this.hitTargets.clear();
      this.vel.y = Math.min(this.vel.y, -27.0);
      this.fallStartY = Math.max(this.peakAirY, this.pos.y);
      this.currentMove = {
        id: 'air_elbow',
        name: 'Air Elbow Drop',
        trName: 'Gökyüzü Dirseği',
        type: MOVE_TYPE.STRIKE,
        priority: PRIORITY.BASIC_STRIKE,
        damage: 175,
        range: 4.5,
        startup: 0.04,
        active: 1.9,
        knockback: 11.5,
        launchY: 8.5,
        anim: 'air_elbow',
        isAirSlam: true,
        color: '#f97316',
      };
      if (this.isPlayer) this.audio.playSwing(0.75);
      return true;
    }

    const canCombo =
      this.state === 'attack' &&
      this.currentMove?.isCombo &&
      this.comboStep < 3 &&
      this.stateTimer >= (this.currentMove.startup + this.currentMove.active * 0.55);

    if (!this.canAct() && !canCombo) return false;

    // Sprint + LMB -> Flying Dropkick!
    if (isSprinting && !canCombo && this.stamina >= 14) {
      this.stamina -= 14;
      this.state = 'attack';
      this.stateTimer = 0;
      this.stateDuration = 0.54;
      this.hitTargets.clear();
      this._aimAndLunge(allFighters, aimYaw, 17.5);
      this.vel.y = 5.0;
      this.currentMove = {
        id: 'dropkick',
        name: 'Flying Dropkick',
        trName: 'Uçan Tekme',
        type: MOVE_TYPE.STRIKE,
        priority: PRIORITY.BASIC_STRIKE,
        damage: 155,
        range: 3.9,
        startup: 0.09,
        active: 0.26,
        knockback: 17.0,
        launchY: 7.5,
        wallSplat: true,
        anim: 'dropkick',
        color: '#38bdf8',
      };
      if (this.isPlayer) this.audio.playSwing(1.1);
      return true;
    }

    // Weapon Strike (Chair / Metal Trash Can!)
    if (this.heldWeapon && !canCombo) {
      this.state = 'attack';
      this.stateTimer = 0;
      this.stateDuration = 0.52;
      this.hitTargets.clear();
      this._aimAndLunge(allFighters, aimYaw, 10.5);
      this.currentMove = {
        id: 'weapon_hit',
        name: this.heldWeapon.def.short,
        trName: this.heldWeapon.def.name,
        type: MOVE_TYPE.STRIKE,
        priority: PRIORITY.WEAPON_STRIKE,
        damage: this.heldWeapon.def.damage,
        range: 4.3,
        startup: 0.11,
        active: 0.24,
        knockback: this.heldWeapon.def.knockback || 18.0,
        launchY: 8.5,
        wallSplat: true,
        isWeapon: true,
        anim: 'haymaker',
        color: '#f59e0b',
      };
      if (this.isPlayer) this.audio.playSwing(0.85);
      return true;
    }

    // Crisp 3-Hit Strike Combo with generous soft-lock tracking!
    this.comboStep = (this.comboWindow > 0 || canCombo) ? (this.comboStep % 3) + 1 : 1;
    this.comboWindow = 0.78;
    this.state = 'attack';
    this.stateTimer = 0;
    this.hitTargets.clear();

    const stepConfigs = [
      { dur: 0.34, dmg: 70, kb: 3.2, ly: 1.5, anim: 'jab', start: 0.07, act: 0.16, splat: false, tr: 'Sol Direk' },
      { dur: 0.38, dmg: 88, kb: 4.0, ly: 2.0, anim: 'cross', start: 0.08, act: 0.17, splat: false, tr: 'Sağ Kroşe' },
      { dur: 0.50, dmg: 142, kb: 17.0, ly: 7.8, anim: 'haymaker', start: 0.12, act: 0.20, splat: true, tr: 'Yıkıcı Bitiş' },
    ];
    const sc = stepConfigs[this.comboStep - 1];
    this.stateDuration = sc.dur;
    this.moveSerial++;
    this._aimAndLunge(allFighters, aimYaw, this.comboStep === 3 ? 11.5 : 8.0);

    this.currentMove = {
      id: `combo_${this.comboStep}`,
      name: `Combo ${this.comboStep}`,
      trName: sc.tr,
      type: MOVE_TYPE.STRIKE,
      priority: PRIORITY.BASIC_STRIKE,
      damage: sc.dmg,
      range: 3.7,
      startup: sc.start,
      active: sc.act,
      knockback: sc.kb,
      launchY: sc.ly,
      wallSplat: sc.splat,
      isCombo: true,
      anim: sc.anim,
      color: '#facc15',
    };
    if (this.isPlayer) this.audio.playSwing(0.95 + this.comboStep * 0.12);
    return true;
  }

  startChargeStrike() {
    if (!this.canAct() || !this.grounded) return false;
    this.state = 'charge_strike';
    this.stateTimer = 0;
    this.stateDuration = 1.25;
    this.chargeTime = 0;
    this._chargeSparkTimer = 0;
    this.currentMove = null;
    if (this.isPlayer) this.audio.playChargeHum();
    return true;
  }

  releaseChargeStrike(allFighters = null, aimYaw = null) {
    if (this.state !== 'charge_strike') return false;
    const ratio = Math.min(1, this.chargeTime / 1.0);
    this.chargeTime = 0;
    this.state = 'idle';

    // Quick release falls back cleanly to crisp basic strike combo!
    if (ratio < 0.22) {
      return this.startBasicStrike(false, allFighters, aimYaw);
    }

    const isFull = ratio >= 0.75;
    const dmg = Math.round(170 + ratio * 155); // 170 -> 325 dmg!
    const kb = 15 + ratio * 14;                // 15 -> 29 kb!
    const launchY = 6 + ratio * 6;             // 6 -> 12 launch!

    this.state = 'attack';
    this.stateTimer = 0;
    this.stateDuration = 0.56;
    this.moveSerial++;
    this.hitTargets.clear();
    this._aimAndLunge(allFighters, aimYaw, 13.5 + ratio * 7.5);

    this.currentMove = {
      id: 'charged_chop',
      name: isFull ? 'MEGA CHARGED STRIKE' : 'Charged Strike',
      trName: isFull ? '⚡ ŞARJLI YIKIM VURUŞU!' : 'Şarjlı Ağır Vuruş',
      type: MOVE_TYPE.STRIKE,
      priority: isFull ? PRIORITY.SPECIAL_STRIKE : PRIORITY.WEAPON_STRIKE,
      damage: dmg,
      range: 4.35 + ratio * 0.55,
      startup: 0.08,
      active: 0.26,
      knockback: kb,
      launchY,
      wallSplat: true,
      staminaDrain: 55,
      anim: 'charged_chop',
      color: isFull ? '#ff4d00' : '#f59e0b',
    };

    if (this.isPlayer) {
      this.audio.playChargedBlast();
      this.vfx.spawnShockwave(this.pos, isFull ? 0xff4d00 : 0xfacc15, 4.2 + ratio * 3.8, 0.36);
      this.vfx.spawnHitSparks(
        this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)),
        isFull ? 0xff4d00 : 0xfacc15,
        isFull ? 24 : 14,
        10
      );
      if (isFull) {
        this.vfx.spawnFloatingText(this.pos, '⚡ TAM ŞARJLI YIKIM!', '#fb923c', true);
      }
      this.onCombatEvent?.('charged_blast', { ratio, isFull });
    }
    return true;
  }

  startViciousGrab(allFighters = null, aimYaw = null) {
    if (!this.canAct()) return false;
    const isSuper = this.superstarActive;

    // Anti-spam cooldown & stamina gate on Right-Click Vicious Grab!
    if (this.grabCooldown > 0) {
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, `⏳ KAPMA HAZIRLANIYOR (${this.grabCooldown.toFixed(1)}s)`, '#f87171', false);
      }
      return false;
    }
    const stamCost = isSuper ? 0 : 26;
    if (this.stamina < stamCost) {
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, '⚡ YETERSİZ ENERJİ!', '#facc15', false);
      }
      return false;
    }
    if (stamCost > 0) this.stamina -= stamCost;

    this.state = 'attack';
    this.stateTimer = 0;
    // Clear telegraph startup (0.28s) + crisp active (0.20s) + punishable whiff recovery (0.46s) = 0.94s!
    this.stateDuration = isSuper ? 0.72 : 0.94;
    this.grabCooldown = isSuper ? 1.25 : 2.35; // Reduced on hit; full penalty on whiff!
    this.moveSerial++;
    this.hitTargets.clear();
    this._aimAndLunge(allFighters, aimYaw, isSuper ? 15.5 : 10.5);

    this.currentMove = {
      id: isSuper ? 'super_suplex' : 'vicious_crusher',
      name: isSuper ? 'SUPERSTAR SUPLEX' : 'Vicious Crusher',
      trName: isSuper ? 'SÜPERSTAR SUPLEX!' : 'Blok Kıran Kapma',
      type: isSuper ? MOVE_TYPE.SUPER : MOVE_TYPE.VICIOUS,
      priority: isSuper ? PRIORITY.SUPER_VICIOUS : PRIORITY.BASIC_VICIOUS,
      damage: isSuper ? 480 : 165,
      range: isSuper ? 4.3 : 3.45,
      startup: isSuper ? 0.18 : 0.28,
      active: isSuper ? 0.24 : 0.20,
      knockback: isSuper ? 14.0 : 8.5,
      launchY: isSuper ? 11.0 : 7.0,
      isGrab: true,
      grabStyle: isSuper ? 'super_suplex' : 'suplex',
      anim: 'vicious_grab',
      color: isSuper ? '#facc15' : '#ef4444',
    };

    if (this.isPlayer) this.audio.playViciousCue();
    return true;
  }

  startSpecialMove(slotIndex, allFighters = null, aimYaw = null) {
    const move = this.specials[slotIndex];
    if (!move || !this.canAct()) return false;
    if (move.isGrab && this.grabCooldown > 0) {
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, `⏳ KAPMA HAZIRLANIYOR (${this.grabCooldown.toFixed(1)}s)`, '#f87171', false);
      }
      return false;
    }
    if (this.stamina < move.staminaCost) return false;

    this.stamina -= move.staminaCost;
    this.state = 'attack';
    this.stateTimer = 0;
    this.stateDuration = move.startup + move.active + move.recovery;
    if (move.isGrab) this.grabCooldown = 2.1;
    this.moveSerial++;
    this.hitTargets.clear();
    this.multiHitCount = 0;

    this._aimAndLunge(
      allFighters,
      aimYaw,
      move.id === 'javelin_tackle' ? 21.0 : move.id === 'lightning_lariat' ? 19.5 : move.id === 'atomic_punch' || move.id === 'dolphin_dive' ? 17.5 : move.id === 'meteor_slam' ? 15.0 : move.isGrab ? 13.5 : 10.8
    );
    if (move.id === 'uppercut') this.vel.y = 13.5;
    else if (move.id === 'meteor_slam') this.vel.y = 11.5;
    else if (move.id === 'diamond_crusher') this.vel.y = 8.0;
    else if (move.id === 'dolphin_dive') this.vel.y = 4.2;
    else if (move.id === 'atomic_punch') this.vel.y = 2.2;

    this.currentMove = { ...move };
    if (this.isPlayer) {
      if (move.type === MOVE_TYPE.VICIOUS) this.audio.playViciousCue();
      else this.audio.playSwing(0.8);
    }
    return true;
  }

  // Throw held weapon (Chair / Trash Can / Stop Sign / Gold Golf Club) with soft-lock aim assist!
  throwHeldWeapon(allFighters = null, aimYaw = null) {
    if (!this.canAct() || !this.heldWeapon) return null;
    const def = this.heldWeapon.def;
    if (typeof aimYaw === 'number') this.facingYaw = aimYaw;

    // Soft-lock aim toward any enemy in a forward cone within 28m!
    const fwd = this.getForwardVec();
    let bestTarget = null;
    let bestScore = Infinity;
    if (allFighters) {
      for (const other of allFighters) {
        if (other === this || !other.alive || other.inBarge || other.skydiving || other.teamId === this.teamId) continue;
        const dx = other.pos.x - this.pos.x;
        const dz = other.pos.z - this.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 28 || Math.abs(other.pos.y - this.pos.y) > 9) continue;
        const dot = dist > 0.1 ? (dx * fwd.x + dz * fwd.z) / dist : 1;
        if (dot < 0.45) continue;
        const score = dist * (1.4 - dot * 0.5);
        if (score < bestScore) { bestScore = score; bestTarget = other; }
      }
    }

    const startPos = this.pos.clone().add(new THREE.Vector3(0, 1.45, 0));
    const throwSpeed = 34.0;
    const vel = new THREE.Vector3();
    if (bestTarget) {
      const targetPt = bestTarget.pos.clone().add(new THREE.Vector3(0, 1.15, 0));
      const toT = targetPt.sub(startPos);
      const tFlight = Math.max(0.12, toT.length() / throwSpeed);
      this.facingYaw = Math.atan2(toT.x, toT.z);
      vel.set(toT.x / tFlight, toT.y / tFlight + 0.5 * 16.0 * tFlight, toT.z / tFlight);
    } else {
      vel.set(fwd.x * throwSpeed, 4.2, fwd.z * throwSpeed);
    }

    // Detach the 3D weapon mesh into world space as a spinning projectile!
    let projMesh = this.weaponAttachMesh;
    if (projMesh) {
      this.modelPivot.remove(projMesh);
      this.weaponAttachMesh = null;
      projMesh.position.copy(startPos);
      this.scene.add(projMesh);
    } else {
      projMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 0.6, 0.6),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(def.color).getHex(), roughness: 0.4 })
      );
      projMesh.position.copy(startPos);
      this.scene.add(projMesh);
    }
    this.heldWeapon = null;

    // Crisp throw animation & audio
    this.state = 'attack';
    this.stateTimer = 0;
    this.stateDuration = 0.30;
    this.currentMove = { id: 'throw', anim: 'cross', color: def.color, priority: 0, startup: 9, active: 0 };
    if (this.isPlayer) {
      this.audio.playSwing(1.25);
      this.vfx.spawnFloatingText(this.pos, `🎯 ${def.short} FIRLATILDI!`, def.color, false);
    }

    return {
      mesh: projMesh,
      pos: startPos,
      vel,
      def,
      owner: this,
      age: 0,
      life: 2.2,
    };
  }

  startDodge(moveDir) {
    if (!this.canAct()) return false;
    const isAir = !this.grounded;
    if (isAir && this.airDodgeUsed) return false;
    const cost = isAir ? 22 : 18;
    if (this.stamina < cost) return false;
    this.stamina -= cost;
    if (isAir) this.airDodgeUsed = true;

    this.state = 'dodge';
    this.stateTimer = 0;
    this.stateDuration = 0.36;
    this.iFrames = 0.34;

    const dir = moveDir && moveDir.lengthSq() > 0.01 ? moveDir.clone().normalize() : this.getForwardVec();
    this.facingYaw = Math.atan2(dir.x, dir.z);
    const spd = isAir ? 18.5 : 16.0;
    this.vel.x = dir.x * spd;
    this.vel.z = dir.z * spd;
    if (isAir) {
      this.vel.y = Math.max(this.vel.y, 4.5);
      this.vfx.spawnShockwave(this.pos, 0x38bdf8, 3.2, 0.25);
      if (this.isPlayer) this.audio.playAirDash();
    } else if (this.isPlayer) {
      this.audio.playDodge();
    }
    return true;
  }

  startEmote() {
    if (!this.canAct() || !this.grounded) return false;
    this.state = 'emote';
    this.stateTimer = 0;
    this.stateDuration = 1.45;
    this.vfx.spawnConfetti(this.pos, 18);
    if (this.emoteCooldown <= 0) {
      this.emoteCooldown = 6.5;
      if (!this.superstarActive) this.superMeter = Math.min(100, this.superMeter + 6);
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, '💪 ŞAMPİYON POZU! (+6% SÜPER)', '#facc15', false);
        this.audio.playTauntCheer();
      }
    } else if (this.isPlayer) {
      this.audio.playUIClick();
    }
    return true;
  }

  triggerLobbyEmote() {
    this.lobbyEmoteTimer = 1.45;
    this.vfx.spawnConfetti(this.pos, 22);
    this.audio.playTauntCheer();
  }

  setBlocking(active) {
    if (!this.alive || this.inBarge || this.skydiving) return;
    if (active && (this.state === 'idle' || this.state === 'charge_strike') && this.grounded && this.stamina > 8) {
      this.chargeTime = 0;
      this.state = 'block';
      this.blockStartTime = performance.now();
    } else if (!active && this.state === 'block') {
      this.state = 'idle';
    }
  }

  jump() {
    if (!this.alive || this.inBarge || this.skydiving) return false;
    if (this.state === 'climb') {
      this.state = 'idle';
      this.vel.x = this.climbNormal.x * 9.5;
      this.vel.z = this.climbNormal.z * 9.5;
      this.vel.y = 14.8;
      this.facingYaw = Math.atan2(this.climbNormal.x, this.climbNormal.z);
      if (this.isPlayer) this.audio.playJump();
      return true;
    }
    if (!this.grounded || (this.state !== 'idle' && this.state !== 'block')) return false;
    this.state = 'idle';
    this.grounded = false;
    this.vel.y = 14.6;
    this.peakAirY = this.pos.y;
    if (this.isPlayer) this.audio.playJump();
    return true;
  }

  activateSuperstar() {
    if (!this.alive || this.superstarActive || this.superMeter < 100) return false;
    this.superstarActive = true;
    this.superstarTimer = 14.0;
    this.superMeter = 100;
    this.stamina = this.maxStamina;
    this.iFrames = 0.65;
    this.vfx.spawnShockwave(this.pos, 0xfacc15, 10.5, 0.55);
    this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xfacc15, 24, 11);
    this.vfx.spawnFloatingText(this.pos, '★ SÜPERSTAR MODU! ★', '#fde047', true);
    if (this.isPlayer) this.audio.playSuperstar();
    if (!this.isPlayer) this._redrawNameplate();
    return true;
  }

  equipMagazineToSlot(pickup, slotIndex) {
    if (!pickup || pickup.taken || pickup.kind !== 'magazine') return false;
    const idx = slotIndex === 1 ? 1 : 0;
    const prevMove = this.specials[idx];
    this.specials[idx] = pickup.moveDef;
    this.loot.consumePickup(pickup);

    // Drop replaced Skill Magazine neatly on the ground so nothing is wasted!
    if (prevMove && prevMove.id !== pickup.moveDef.id) {
      const fwd = this.getForwardVec();
      const dropPos = this.pos.clone().addScaledVector(fwd, 1.35);
      this.loot.spawnMagazine(dropPos, prevMove, this.id);
    }

    if (this.isPlayer) {
      this.vfx.spawnFloatingText(this.pos, `📖 ${pickup.moveDef.trName} [${idx === 0 ? 'Q' : 'E'}]!`, pickup.moveDef.color, true);
      this.audio.playPickup(true);
    }
    return true;
  }

  pickupItem(pickup) {
    if (!pickup || pickup.taken) return false;
    if (pickup.kind === 'magazine') {
      if (!this.isPlayer) {
        if (this.magPickupCooldown > 0) return false;
        if (pickup.droppedBy === this.id && performance.now() < pickup.dropIgnoreUntil) return false;
        if (this.specials[0]?.id === pickup.moveDef.id || this.specials[1]?.id === pickup.moveDef.id) return false;
        if (this.specials[0] && this.specials[1]) {
          if (pickup.moveDef.rarity !== 'epic') return false;
          const nonEpicSlot = this.specials[0].rarity !== 'epic' ? 0 : (this.specials[1].rarity !== 'epic' ? 1 : -1);
          if (nonEpicSlot === -1) return false;
          this.magPickupCooldown = 6.0;
          return this.equipMagazineToSlot(pickup, nonEpicSlot);
        }
        const emptySlot = !this.specials[0] ? 0 : 1;
        this.magPickupCooldown = 6.0;
        return this.equipMagazineToSlot(pickup, emptySlot);
      }
      let targetSlot = 0;
      if (!this.specials[0]) targetSlot = 0;
      else if (!this.specials[1] && this.specials[0].id !== pickup.moveDef.id) targetSlot = 1;
      else targetSlot = Math.random() < 0.5 ? 0 : 1;
      return this.equipMagazineToSlot(pickup, targetSlot);
    }

    const def = pickup.itemDef;
    if (def.id.startsWith('protein_')) {
      if (this.pods.length < 10) {
        this._consumeProtein(def);
        this.loot.consumePickup(pickup);
        return true;
      }
      return false;
    }

    if (def.id === 'chair' || def.id === 'trashcan' || def.id === 'stopsign' || def.id === 'golfclub') {
      this._equipWeapon(def);
      this.loot.consumePickup(pickup);
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, `${def.icon} ${def.short}!`, def.color, false);
        this.audio.playPickup(false);
      }
      return true;
    }

    if (def.id === 'gold_chicken') {
      this._eatChicken(def);
      this.loot.consumePickup(pickup);
      return true;
    }

    const emptyIdx = this.pockets.findIndex((p) => p === null);
    if (emptyIdx !== -1) {
      this.pockets[emptyIdx] = def;
      this.loot.consumePickup(pickup);
      if (this.isPlayer) {
        this.vfx.spawnFloatingText(this.pos, `${def.icon} ${def.short}`, def.color, false);
        this.audio.playPickup(false);
      }
      return true;
    } else if (def.id === 'chicken' && this.hp < this.maxHp * 0.85) {
      this._eatChicken(def);
      this.loot.consumePickup(pickup);
      return true;
    }
    return false;
  }

  usePocket(slotIndex) {
    const def = this.pockets[slotIndex];
    if (!def || !this.alive || this.inBarge) return false;
    if (def.id === 'chicken') {
      if (this.hp >= this.maxHp) return false;
      this._eatChicken(def);
      this.pockets[slotIndex] = null;
      return true;
    }
    if (def.id.startsWith('protein_') && this.pods.length < 10) {
      this._consumeProtein(def);
      this.pockets[slotIndex] = null;
      return true;
    }
    return false;
  }

  _consumeProtein(def) {
    if (def.id === 'protein_core') {
      this.pods.push('core');
      this.maxHp += def.maxHpBonus;
      this.hp = Math.min(this.maxHp, this.hp + def.maxHpBonus);
    } else if (def.id === 'protein_arms') {
      this.pods.push('arms');
      this.damageMult += def.dmgBonus;
    } else if (def.id === 'protein_legs') {
      this.pods.push('legs');
      this.maxStamina += def.stamBonus;
      this.stamina = Math.min(this.maxStamina, this.stamina + def.stamBonus);
    }
    if (this.isPlayer) {
      this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), new THREE.Color(def.color).getHex(), 10, 5);
      this.vfx.spawnFloatingText(this.pos, `${def.icon} ${def.short}`, def.color, false);
      this.audio.playDrink();
    }
  }

  _eatChicken(def) {
    const healed = Math.min(this.maxHp - this.hp, def.heal);
    this.hp += healed;
    if (def.superBonus && !this.superstarActive) {
      this.superMeter = Math.min(100, this.superMeter + def.superBonus);
    }
    if (this.isPlayer) {
      this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), def.id === 'gold_chicken' ? 0xfacc15 : 0x4ade80, 16, 6);
      if (def.id === 'gold_chicken') this.vfx.spawnConfetti(this.pos, 20);
      this.vfx.spawnFloatingText(
        this.pos,
        def.id === 'gold_chicken' ? '👑 ALTIN TAVUK! TAM CAN!' : `+${Math.round(healed)} CAN 🍗`,
        def.id === 'gold_chicken' ? '#fde047' : '#4ade80',
        def.id === 'gold_chicken'
      );
      this.audio.playEat();
    } else {
      this._redrawNameplate();
    }
  }

  _equipWeapon(def) {
    this._clearWeaponMesh();
    let mesh = null;
    if (def.id === 'stopsign') {
      mesh = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.55, 8), this.assets.materials.chrome);
      pole.position.y = 0.5;
      mesh.add(pole);
      const oct = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.38, 0.05, 8),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.45 })
      );
      oct.rotation.x = Math.PI / 2;
      oct.position.y = 1.28;
      mesh.add(oct);
      mesh.position.set(0.55, 0.85, 0.35);
      mesh.rotation.set(0.35, 0.2, -0.4);
      this.modelPivot.add(mesh);
    } else if (def.id === 'golfclub') {
      mesh = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.35, 8), this.assets.materials.chrome);
      shaft.position.y = 0.45;
      mesh.add(shaft);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.09), this.assets.materials.gold);
      head.position.set(0.08, 1.12, 0);
      mesh.add(head);
      mesh.position.set(0.54, 0.9, 0.35);
      mesh.rotation.set(0.4, 0.2, -0.42);
      this.modelPivot.add(mesh);
    } else {
      const key = def.id === 'chair' ? 'chair' : 'trash_can';
      if (this.assets.models[key]) {
        mesh = this.assets.models[key].scene.clone(true);
        const box = new THREE.Box3().setFromObject(mesh);
        const sc = (def.id === 'chair' ? 0.92 : 0.78) / Math.max(0.1, box.getSize(new THREE.Vector3()).y);
        mesh.scale.setScalar(sc);
        mesh.position.set(0.55, 1.15, 0.35);
        mesh.rotation.set(0.4, 0.2, -0.35);
        this.modelPivot.add(mesh);
      }
    }
    this.weaponAttachMesh = mesh;
    this.heldWeapon = { def, usesLeft: def.uses };
  }

  _clearWeaponMesh() {
    if (this.weaponAttachMesh) {
      this.modelPivot.remove(this.weaponAttachMesh);
      this.weaponAttachMesh = null;
    }
    this.heldWeapon = null;
  }

  getActivePriority() {
    if (this.state !== 'attack' || !this.currentMove) return PRIORITY.NONE;
    if (this.stateTimer >= this.currentMove.startup && this.stateTimer <= this.currentMove.startup + this.currentMove.active) {
      return this.currentMove.priority;
    }
    return PRIORITY.NONE;
  }

  checkCombatHits(allFighters, onKO, onHitStop) {
    if (this.state !== 'attack' || !this.currentMove) return;
    const m = this.currentMove;
    const inActive = this.stateTimer >= m.startup && this.stateTimer <= m.startup + m.active;
    if (!inActive) return;

    const fwd = this.getForwardVec();
    const hitCenter = this.pos.clone().addScaledVector(fwd, m.range * 0.5);
    this.loot.checkCrateHit(hitCenter, m.range * 0.75, this);

    if (m.multiHit && m.multiHit > 1) {
      const interval = m.active / m.multiHit;
      const expectedHits = Math.floor((this.stateTimer - m.startup) / interval) + 1;
      if (expectedHits > this.multiHitCount) {
        this.multiHitCount = expectedHits;
        this.hitTargets.clear();
      }
    }

    for (const target of allFighters) {
      if (target === this || !target.alive || target.inBarge || target.skydiving || target.teamId === this.teamId) continue;
      if (target.iFrames > 0 || target.state === 'grabbed') continue;
      if (this.hitTargets.has(target.id)) continue;

      const dx = target.pos.x - this.pos.x;
      const dz = target.pos.z - this.pos.z;
      const dy = Math.abs(target.pos.y - this.pos.y);
      const distSq = dx * dx + dz * dz;
      const hitRad = m.range;

      if (distSq > hitRad * hitRad || dy > 2.8) continue;

      // Generous wide melee hit cone so player punches & grabs ALWAYS feel reliable!
      if (m.id !== 'cyclone' && m.id !== 'air_elbow') {
        const dist = Math.sqrt(distSq) || 1;
        const dot = (dx * fwd.x + dz * fwd.z) / dist;
        if (dot < -0.22) continue;
      }

      // Priority Clash Check
      const myPrio = m.priority;
      const theirPrio = target.getActivePriority();
      if (theirPrio > PRIORITY.NONE) {
        if (theirPrio > myPrio) continue;
        if (theirPrio === myPrio) {
          this.hitTargets.add(target.id);
          target.hitTargets.add(this.id);
          const mid = this.pos.clone().lerp(target.pos, 0.5).add(new THREE.Vector3(0, 1.3, 0));
          const pushDir = new THREE.Vector3(dx, 0, dz).normalize();
          this.vel.set(-pushDir.x * 9, 3.5, -pushDir.z * 9);
          target.vel.set(pushDir.x * 9, 3.5, pushDir.z * 9);
          this.state = 'stun'; this.stateTimer = 0; this.stateDuration = 0.24;
          target.state = 'stun'; target.stateTimer = 0; target.stateDuration = 0.24;
          if (this.isPlayer || target.isPlayer) {
            this.vfx.spawnHitSparks(mid, 0x38bdf8, 20, 10);
            this.vfx.spawnShockwave(mid, 0x38bdf8, 4.5, 0.28);
            this.vfx.spawnFloatingText(mid, '⚡ ÇARPIŞMA! (CLASH)', '#38bdf8', true);
            this.audio.playClash();
            onHitStop(0.08, 0.6);
            this.onCombatEvent?.('clash', { target });
            target.onCombatEvent?.('clash', { target: this });
          }
          continue;
        }
      }

      this.hitTargets.add(target.id);

      // Block & PERFECT PARRY Check (blocking within 0.23s of a Strike counters & stuns attacker!)
      if (target.state === 'block' && m.type === MOVE_TYPE.STRIKE) {
        const parryAge = (performance.now() - (target.blockStartTime || 0)) / 1000;
        const pushDir = new THREE.Vector3(dx, 0, dz).normalize();
        if (parryAge <= 0.23) {
          this.vel.set(-pushDir.x * 11.5, 4.5, -pushDir.z * 11.5);
          this.state = 'stun';
          this.stateTimer = 0;
          this.stateDuration = 1.25;
          this.currentMove = null;
          if (!target.superstarActive) target.superMeter = Math.min(100, target.superMeter + 12);
          if (this.isPlayer || target.isPlayer) {
            const pPos = target.pos.clone().add(new THREE.Vector3(0, 1.25, 0));
            this.vfx.spawnShockwave(target.pos, 0x22d3ee, 5.8, 0.35);
            this.vfx.spawnHitSparks(pPos, 0x22d3ee, 24, 11);
            this.vfx.spawnFloatingText(target.pos, '🛡️ MÜKEMMEL PARRY! (+12% SÜPER)', '#22d3ee', true);
            this.audio.playParry();
            onHitStop(0.095, 0.82);
            target.onCombatEvent?.('perfect_parry', { attacker: this });
          }
          continue;
        }
        const stamDmg = m.staminaDrain || m.damage * 0.16;
        target.stamina = Math.max(0, target.stamina - stamDmg);
        target.vel.x = pushDir.x * 5.0;
        target.vel.z = pushDir.z * 5.0;
        if (this.isPlayer || target.isPlayer) {
          this.vfx.spawnHitSparks(target.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x38bdf8, 10, 7);
        }

        if (target.stamina <= 0) {
          target.state = 'stun';
          target.stateTimer = 0;
          target.stateDuration = 1.75;
          if (this.isPlayer || target.isPlayer) {
            this.vfx.spawnShockwave(target.pos, 0xef4444, 4.5, 0.35);
            this.vfx.spawnFloatingText(target.pos, '💥 BLOK KIRILDI!', '#f87171', true);
            this.audio.playGuardBreak();
            onHitStop(0.09, 0.75);
            if (this.isPlayer) this.onCombatEvent?.('guard_break', { target });
          }
        } else if (this.isPlayer || target.isPlayer) {
          this.vfx.spawnFloatingText(target.pos, '🛡️ BLOK', '#7dd3fc', false);
          this.audio.playBlock();
        }
        continue;
      }

      if (m.isGrab) {
        // Anti-chain-grab immunity right after a target wakes up from a previous slam!
        if (target.grabImmuneTimer > 0 && m.type !== MOVE_TYPE.SUPER) {
          if (this.isPlayer || target.isPlayer) {
            this.vfx.spawnFloatingText(target.pos, '🛡️ KAPMA DİRENCİ!', '#38bdf8', false);
            this.audio.playBlock();
          }
          continue;
        }
        // Connected grab gets standard 1.55s cooldown (whiff keeps full 2.35s penalty!)
        this.grabCooldown = m.type === MOVE_TYPE.SUPER ? 1.1 : 1.55;
        this._initiateGrabSlam(target, m, onHitStop);
        return;
      }

      // Direct Strike Hit (scaled fairly for bots vs player!)
      const hitDiv = m.multiHit ? m.multiHit : 1;
      const superBonus = this.superstarActive ? 1.35 : 1.0;
      const bombastic = this.unlockedPerks.has('bombastic') ? 1.25 : 1.0;
      const botScale = this.isPlayer ? 1.0 : this.botDamageScalar;
      const rawDmg = (m.damage / hitDiv) * this.damageMult * superBonus * botScale;

      const pushDir = new THREE.Vector3(dx, 0, dz).normalize();
      target.takeHit(
        this,
        rawDmg,
        pushDir.multiplyScalar(m.knockback * bombastic),
        m.launchY,
        m.trName || m.name,
        m.wallSplat,
        onKO,
        onHitStop,
        m.isWeapon
      );

      if (m.isCraterSlam && (this.isPlayer || target.isPlayer)) {
        this.vfx.spawnShockwave(target.pos, 0xff4d00, 7.8, 0.45);
        this.vfx.spawnCrater(target.pos, 5.2, 0xff4d00);
        this.audio.playMeteorImpact();
      }

      if (m.isWeapon && this.heldWeapon) {
        this.heldWeapon.usesLeft--;
        if (this.heldWeapon.usesLeft <= 0) {
          this.vfx.spawnCrateSplinters(target.pos, 0xd97706);
          this._clearWeaponMesh();
        }
      }
    }
  }

  _initiateGrabSlam(target, move, onHitStop) {
    this.state = 'grab_hold';
    this.stateTimer = 0;
    this.stateDuration = move.grabStyle === 'izuna' || move.grabStyle === 'super_suplex' ? 0.92 : 0.68;
    this.grabTarget = target;
    this.currentMove = move;
    this.iFrames = this.stateDuration;

    target.state = 'grabbed';
    target.grabber = this;
    target.stateTimer = 0;
    target.vel.set(0, 0, 0);

    if (move.grabStyle === 'super_suplex') {
      this.vel.y = 19.0;
      this.superstarTimer = Math.min(this.superstarTimer, 1.2);
    } else if (move.grabStyle === 'izuna') {
      this.vel.y = 16.5;
    } else if (move.grabStyle === 'diamond') {
      this.vel.y = 14.5;
    } else if (move.grabStyle === 'spear') {
      const fwd = this.getForwardVec();
      this.vel.set(fwd.x * 22.0, 5.5, fwd.z * 22.0);
    } else if (move.grabStyle === 'chokeslam') {
      this.vel.y = 6.5;
    } else if (move.grabStyle === 'suplex') {
      this.vel.y = 9.0;
    }

    this.fallStartY = Math.max(this.pos.y, this.peakAirY);
    if (this.isPlayer || target.isPlayer) {
      this.vfx.spawnHitSparks(target.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xef4444, 16, 8);
      this.audio.playHit(true, 1.0);
      onHitStop(0.055, 0.5);
    }
  }

  _finishGrabSlam(allFighters, onKO, onHitStop) {
    const target = this.grabTarget;
    const m = this.currentMove;
    this.grabTarget = null;
    this.state = 'idle';
    this.stateTimer = 0;

    if (!target || !target.alive) return;
    target.grabber = null;

    const dropHeight = Math.max(0, this.fallStartY - this.pos.y);
    const heightMult = Math.min(2.6, 1.0 + dropHeight * 0.045);
    const superBonus = this.superstarActive ? 1.35 : 1.0;
    const botScale = this.isPlayer ? 1.0 : this.botDamageScalar;
    const dmg = m.damage * this.damageMult * superBonus * heightMult * botScale;

    const fwd = this.getForwardVec();
    if (m.grabStyle === 'swing') {
      const throwVel = fwd.clone().multiplyScalar(28.0);
      target.pos.copy(this.pos).addScaledVector(fwd, 1.5).add(new THREE.Vector3(0, 0.8, 0));
      target.takeHit(this, dmg, throwVel, 12.5, m.trName, true, onKO, onHitStop);
      if (this.isPlayer || target.isPlayer) {
        this.vfx.spawnShockwave(this.pos, 0xf43f5e, 6.0, 0.35);
        this.audio.playSlam(1.4, 1.0);
      }
    } else {
      const shockColor = m.grabStyle === 'super_suplex' ? 0xfacc15 : 0xf97316;
      const shockSize = (m.grabStyle === 'super_suplex' ? 11.5 : 7.0) * Math.min(1.6, heightMult);
      if (this.isPlayer || target.isPlayer) {
        this.vfx.spawnShockwave(this.pos, shockColor, shockSize, 0.5);
        this.vfx.spawnCrater(this.pos, Math.min(7.0, 3.2 * heightMult), shockColor);
        this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), shockColor, 26, 12);
        if (heightMult >= 1.45) {
          this.vfx.spawnFloatingText(this.pos, `🔥 YÜKSEKLİK ÇAKIŞI x${heightMult.toFixed(1)}!`, '#fb923c', true);
          if (this.isPlayer) this.onCombatEvent?.('sky_slam', { mult: heightMult, move: m.trName });
        }
        this.audio.playSlam(heightMult, 1.0);
        if (m.grabStyle === 'super_suplex' || m.grabStyle === 'spear' || heightMult >= 1.5) this.audio.playCrowdOoh();
        onHitStop(0.10, m.grabStyle === 'super_suplex' ? 1.35 : 0.95);
        if (this.isPlayer) this.onCombatEvent?.('heavy_slam', { move: m.trName, isSuper: m.grabStyle === 'super_suplex' });
      }

      target.pos.set(this.pos.x + fwd.x * 1.1, this.pos.y + 0.2, this.pos.z + fwd.z * 1.1);
      target.grabImmuneTimer = 2.6; // Prevents consecutive chain-Suplex spam!
      target.takeHit(this, dmg, fwd.clone().multiplyScalar(m.knockback), m.launchY, m.trName, false, onKO, onHitStop);
    }
    if (m.grabStyle === 'swing') {
      target.grabImmuneTimer = 2.4;
    }
  }

  takeHit(attacker, damage, knockbackVec, launchY, moveName, canWallSplat, onKO, onHitStop, isWeapon = false) {
    if (!this.alive || this.iFrames > 0) return;

    const dmg = Math.round(damage);
    this.hp = Math.max(0, this.hp - dmg);
    this.lastAttacker = attacker;
    this.lastHitMoveName = moveName;
    this.vel.x = knockbackVec.x;
    this.vel.z = knockbackVec.z;
    this.vel.y = Math.max(this.vel.y, launchY);
    this.grounded = false;

    const heavy = dmg >= 135 || knockbackVec.length() >= 12;
    this.chargeTime = 0;
    this.state = heavy ? 'knockdown' : 'stun';
    this.stateTimer = 0;
    this.stateDuration = heavy ? 0.85 : 0.30;
    this.canWallSplat = Boolean(canWallSplat);

    if (attacker && attacker !== this) {
      attacker.damageDealt += dmg;
      if (!attacker.superstarActive) {
        const gainRate = attacker.isPlayer ? 0.095 : 0.035;
        attacker.superMeter = Math.min(100, attacker.superMeter + dmg * gainRate);
      }
      if (attacker.unlockedPerks.has('sadistic')) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + dmg * 0.12);
      }
      attacker._checkPerkUnlocks();
    }
    if (!this.superstarActive) {
      this.superMeter = Math.min(100, this.superMeter + dmg * (this.isPlayer ? 0.06 : 0.025));
    }

    if (this.isPlayer || attacker?.isPlayer) {
      this.vfx.spawnHitSparks(
        this.pos.clone().add(new THREE.Vector3(0, 1.25, 0)),
        heavy ? 0xf97316 : 0xfacc15,
        heavy ? 18 : 10,
        heavy ? 10 : 6
      );
      this.vfx.spawnFloatingText(this.pos, `-${dmg}`, heavy ? '#fb923c' : '#fde047', heavy);
      if (isWeapon) this.audio.playChairClang();
      else this.audio.playHit(heavy, 1.0);
      if (heavy) onHitStop(0.06, 0.68);
      else onHitStop(0.022, 0.25);
      if (attacker?.isPlayer) {
        attacker.onCombatEvent?.('hit_dealt', { target: this, dmg, heavy, moveName });
      }
      if (this.isPlayer) {
        this.onCombatEvent?.('hit_taken', { attacker, dmg, heavy });
      }
    }

    if (!this.isPlayer) this._redrawNameplate();
    if (this.hp <= 0) this.die(attacker, moveName, onKO);
  }

  _checkPerkUnlocks() {
    for (const p of PERKS) {
      if (this.damageDealt >= p.threshold && !this.unlockedPerks.has(p.id)) {
        this.unlockedPerks.add(p.id);
        if (this.isPlayer) {
          this.vfx.spawnFloatingText(this.pos, `✨ PERK AÇILDI: ${p.trName}!`, '#a78bfa', true);
          this.audio.playPickup(true);
        }
      }
    }
  }

  die(killer, reason, onKO) {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;

    if (this.grabTarget) {
      this.grabTarget.grabber = null;
      this.grabTarget.state = 'idle';
      this.grabTarget = null;
    }
    if (this.grabber) {
      this.grabber.grabTarget = null;
      this.grabber.state = 'idle';
      this.grabber = null;
    }

    if (this.isPlayer || killer?.isPlayer) {
      this.vfx.spawnShockwave(this.pos, 0xef4444, 8.5, 0.55);
      this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xef4444, 28, 12);
      this.vfx.spawnFloatingText(this.pos, '💀 K.O.!', '#ef4444', true);
      this.audio.playKO();
    }

    if (killer && killer !== this && killer.alive) {
      killer.kos++;
      if (!killer.superstarActive) killer.superMeter = Math.min(100, killer.superMeter + 32);
      if (killer.unlockedPerks.has('satisfaction')) {
        killer.hp = Math.min(killer.maxHp, killer.hp + 550);
        killer.stamina = killer.maxStamina;
      }
    }

    this.root.visible = false;
    if (this.contactShadow) this.contactShadow.visible = false;
    if (this.diveReticle) this.diveReticle.visible = false;
    if (onKO) onKO(this, killer, reason);
  }

  // Dedicated Lobby Hero Showcase update
  updateLobbyShowcase(dt) {
    if (this.lobbyEmoteTimer > 0) this.lobbyEmoteTimer = Math.max(0, this.lobbyEmoteTimer - dt);
    this.root.position.copy(this.pos);
    if (this.contactShadow) {
      this.contactShadow.visible = true;
      this.contactShadow.position.set(this.pos.x, this.pos.y + 0.04, this.pos.z);
      this.contactShadow.scale.setScalar(1.0);
    }
    if (this.mixer) {
      this._switchLocomotion('idle', 0.1);
      this.mixer.update(dt);
    }
    this.animator.applyPose(dt, 0, true);
  }

  update(dt, inputMove, isSprinting, holdClimb, allFighters, onKO, onHitStop, playerPos = null, camFwd = null) {
    if (!this.alive) return;

    if (this.inBarge) {
      this.root.position.copy(this.pos);
      if (this.contactShadow) this.contactShadow.visible = false;
      const showBargeBot = this.isPlayer || !playerPos || this.pos.distanceToSquared(playerPos) < 90 * 90;
      this.root.visible = showBargeBot;
      if (showBargeBot && this.mixer && (this.isPlayer || !playerPos || this.pos.distanceToSquared(playerPos) < 55 * 55)) {
        this.mixer.update(dt);
      }
      return;
    }

    this.stateTimer += dt;
    if (this.iFrames > 0) this.iFrames = Math.max(0, this.iFrames - dt);
    if (this.comboWindow > 0) this.comboWindow = Math.max(0, this.comboWindow - dt);
    if (this.grabCooldown > 0) this.grabCooldown = Math.max(0, this.grabCooldown - dt);
    if (this.grabImmuneTimer > 0) this.grabImmuneTimer = Math.max(0, this.grabImmuneTimer - dt);
    if (this.magPickupCooldown > 0) this.magPickupCooldown = Math.max(0, this.magPickupCooldown - dt);
    if (this.emoteCooldown > 0) this.emoteCooldown = Math.max(0, this.emoteCooldown - dt);
    if (this.trailTimer > 0) this.trailTimer -= dt;

    // Superstar Mode
    if (this.superstarActive) {
      this.superstarTimer -= dt;
      this.superMeter = Math.max(0, (this.superstarTimer / 14.0) * 100);
      this.hp = Math.min(this.maxHp, this.hp + 18 * dt);
      if (this.superstarTimer <= 0) {
        this.superstarActive = false;
        this.superMeter = 0;
        if (!this.isPlayer) this._redrawNameplate();
      }
    }

    // Ring-Out 10s DQ Check
    if (!this.skydiving) {
      const inside = this.world.isInsideRing(this.pos.x, this.pos.z);
      this.outsideRing = !inside;
      if (this.outsideRing) {
        this.ringOutTimer -= dt;
        this.ringWarnTick -= dt;
        if (this.isPlayer && this.ringWarnTick <= 0) {
          this.audio.playRingWarning();
          this.ringWarnTick = this.ringOutTimer < 3.5 ? 0.35 : 0.85;
        }
        if (this.ringOutTimer <= 0) {
          this.die(this.lastAttacker, 'Ring Dışı Diskalifiye', onKO);
          return;
        }
      } else {
        this.ringOutTimer = Math.min(WORLD.RING_OUT_LIMIT, this.ringOutTimer + dt * 2.2);
      }
    }

    // Attached to grabber
    if (this.state === 'grabbed' && this.grabber && this.grabber.alive) {
      const g = this.grabber;
      const t = Math.min(1, g.stateTimer / Math.max(0.01, g.stateDuration));
      const style = g.currentMove?.grabStyle || 'suplex';
      const fwd = g.getForwardVec();

      if (style === 'swing') {
        const ang = t * Math.PI * 6.0;
        this.pos.set(g.pos.x + Math.sin(ang) * 1.65, g.pos.y + 1.15, g.pos.z + Math.cos(ang) * 1.65);
        this.facingYaw = ang;
      } else if (style === 'izuna' || style === 'super_suplex') {
        this.pos.set(g.pos.x + fwd.x * 0.55, g.pos.y + 1.2 + Math.sin(t * Math.PI) * 0.85, g.pos.z + fwd.z * 0.55);
        this.facingYaw = g.facingYaw + t * Math.PI * 7;
      } else {
        this.pos.set(g.pos.x + fwd.x * (0.7 - t * 0.3), g.pos.y + 1.48 + Math.sin(t * Math.PI) * 0.9, g.pos.z + fwd.z * (0.7 - t * 0.3));
      }
      this.root.position.copy(this.pos);
      this.modelPivot.rotation.set(style === 'swing' ? Math.PI * 0.45 : Math.PI * t, this.facingYaw, 0);
      this._updateVisualOverlays(dt, playerPos);
      return;
    }

    // Skydiving from Battle Barge (fast steerable glide across 1.36km map!)
    if (this.skydiving) {
      const steerSpd = 46.0;
      if (inputMove && inputMove.lengthSq() > 0.01) {
        this.vel.x = THREE.MathUtils.lerp(this.vel.x, inputMove.x * steerSpd, dt * 2.8);
        this.vel.z = THREE.MathUtils.lerp(this.vel.z, inputMove.z * steerSpd, dt * 2.8);
        this.facingYaw = Math.atan2(this.vel.x, this.vel.z);
      }
      this.vel.y = Math.max(-44, this.vel.y + WORLD.GRAVITY * 0.52 * dt);
      this.pos.addScaledVector(this.vel, dt);
      const phys = this.world.resolvePhysics(this.pos, this.vel);
      if (phys.grounded || phys.bounced) {
        this.skydiving = false;
        this.state = 'idle';
        this.landedTime = performance.now();
        this.iFrames = this.isPlayer ? 2.5 : 1.0; // safe landing grace!
        this.vfx.spawnShockwave(this.pos, 0x38bdf8, 5.5, 0.4);
        if (this.isPlayer) this.audio.playSlam(1.15, 0.85);
      }
      this._syncTransformAndAnim(dt, 0, playerPos);
      return;
    }

    // Active Grab Slam progression
    if (this.state === 'grab_hold') {
      const style = this.currentMove?.grabStyle || 'suplex';
      this.vel.y += WORLD.GRAVITY * (style === 'izuna' || style === 'super_suplex' ? 1.25 : 1.0) * dt;
      this.pos.addScaledVector(this.vel, dt);
      const phys = this.world.resolvePhysics(this.pos, this.vel);
      if (this.stateTimer >= this.stateDuration || (this.stateTimer > 0.35 && phys.grounded)) {
        this._finishGrabSlam(allFighters, onKO, onHitStop);
      }
      this._syncTransformAndAnim(dt, 0, playerPos);
      return;
    }

    // Wall Climbing Mode
    if (this.state === 'climb') {
      const burnMult = this.unlockedPerks.has('burn') ? 1.18 : 1.0;
      const climbSpeed = (isSprinting ? 12.5 : 8.2) * burnMult;
      const stamDrain = isSprinting ? 18 : 10;

      const moveY = (inputMove && inputMove.lengthSq() > 0.05) || holdClimb ? 1 : 0;
      this.vel.set(-this.climbNormal.x * 2.5, moveY * climbSpeed, -this.climbNormal.z * 2.5);
      this.pos.addScaledVector(this.vel, dt);
      this.climbPhase += dt * (moveY ? 11.0 : 1.5);
      this.stamina = Math.max(0, this.stamina - stamDrain * dt);

      if (moveY) {
        this.climbStepSoundTimer -= dt;
        if (this.climbStepSoundTimer <= 0 && this.isPlayer) {
          this.audio.playClimb();
          this.climbStepSoundTimer = 0.24;
        }
      }

      const phys = this.world.resolvePhysics(this.pos, this.vel);
      if (!phys.climbableWall) {
        this.state = 'idle';
        this.vel.set(-this.climbNormal.x * 6.5, 9.5, -this.climbNormal.z * 6.5);
        this.pos.y += 0.45;
      } else if (!holdClimb || this.stamina <= 0) {
        this.state = 'idle';
        this.vel.set(this.climbNormal.x * 4.5, 2.0, this.climbNormal.z * 4.5);
      }
      this._syncTransformAndAnim(dt, 0, playerPos);
      return;
    }

    // Standard Movement / Combat / Stun / Dodge Physics
    const burnMult = this.unlockedPerks.has('burn') ? 1.18 : 1.0;
    const superSpeed = this.superstarActive ? 1.15 : 1.0;
    let moveSpeed = 0;

    if (this.state === 'idle') {
      const wantMove = inputMove && inputMove.lengthSq() > 0.01;
      if (wantMove) {
        const sprinting = isSprinting && this.stamina > 4;
        const speed = (sprinting ? 16.5 : 10.2) * burnMult * superSpeed; // snappy traversal for huge 1.36km map!
        if (sprinting && this.grounded) {
          this.stamina = Math.max(0, this.stamina - 7.5 * dt);
        }
        const len = Math.hypot(inputMove.x, inputMove.z) || 1;
        const accel = this.grounded ? 15.0 : 6.0;
        this.vel.x = THREE.MathUtils.lerp(this.vel.x, (inputMove.x / len) * speed, Math.min(1, accel * dt));
        this.vel.z = THREE.MathUtils.lerp(this.vel.z, (inputMove.z / len) * speed, Math.min(1, accel * dt));
        moveSpeed = Math.hypot(this.vel.x, this.vel.z);

        const targetYaw = Math.atan2(inputMove.x, inputMove.z);
        let diff = targetYaw - this.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingYaw += diff * Math.min(1, 15 * dt);
        this.idleStillTimer = 0;
      } else {
        const friction = this.grounded ? 14.0 : 2.2;
        this.vel.x = THREE.MathUtils.lerp(this.vel.x, 0, Math.min(1, friction * dt));
        this.vel.z = THREE.MathUtils.lerp(this.vel.z, 0, Math.min(1, friction * dt));
        this.idleStillTimer += dt;
        if (this.unlockedPerks.has('meditative') && this.idleStillTimer > 1.8 && this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + 60 * dt);
        }
      }
      if (!isSprinting || !wantMove) {
        this.stamina = Math.min(this.maxStamina, this.stamina + 28 * dt);
      }
    } else if (this.state === 'emote') {
      if ((inputMove && inputMove.lengthSq() > 0.05) || this.stateTimer >= this.stateDuration) {
        this.state = 'idle';
      }
      this.vel.x *= Math.max(0, 1 - 12 * dt);
      this.vel.z *= Math.max(0, 1 - 12 * dt);
    } else if (this.state === 'charge_strike') {
      this.chargeTime += dt;
      // Slow purposeful footwork while charging heavy strike (0.42x speed!)
      const wantMove = inputMove && inputMove.lengthSq() > 0.01;
      if (wantMove) {
        const speed = 10.2 * 0.42 * burnMult * superSpeed;
        const len = Math.hypot(inputMove.x, inputMove.z) || 1;
        this.vel.x = THREE.MathUtils.lerp(this.vel.x, (inputMove.x / len) * speed, Math.min(1, 10 * dt));
        this.vel.z = THREE.MathUtils.lerp(this.vel.z, (inputMove.z / len) * speed, Math.min(1, 10 * dt));
        moveSpeed = Math.hypot(this.vel.x, this.vel.z);
        const targetYaw = Math.atan2(inputMove.x, inputMove.z);
        let diff = targetYaw - this.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingYaw += diff * Math.min(1, 10 * dt);
      } else {
        this.vel.x = THREE.MathUtils.lerp(this.vel.x, 0, Math.min(1, 14 * dt));
        this.vel.z = THREE.MathUtils.lerp(this.vel.z, 0, Math.min(1, 14 * dt));
      }

      this._chargeSparkTimer -= dt;
      if (this._chargeSparkTimer <= 0 && this.isPlayer) {
        this._chargeSparkTimer = 0.08;
        const full = this.chargeTime >= 0.75;
        this.vfx.spawnHitSparks(
          this.pos.clone().add(new THREE.Vector3(0, 1.05, 0)),
          full ? 0xff4d00 : 0xfacc15,
          full ? 6 : 4,
          4.5
        );
      }

      if (this.chargeTime >= 1.25) {
        this.releaseChargeStrike(allFighters, this.facingYaw);
      }
    } else if (this.state === 'block') {
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, 0, Math.min(1, 16 * dt));
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, 0, Math.min(1, 16 * dt));
      this.stamina = Math.min(this.maxStamina, this.stamina + 9 * dt);
    } else if (this.state === 'attack') {
      if (!this.currentMove?.isAirSlam) {
        this.vel.x *= Math.max(0, 1 - 5.2 * dt);
        this.vel.z *= Math.max(0, 1 - 5.2 * dt);
      }
      this.checkCombatHits(allFighters, onKO, onHitStop);
      if (this.stateTimer >= this.stateDuration) {
        this.state = 'idle';
        this.currentMove = null;
      }
    } else if (this.state === 'dodge') {
      this.vel.x *= Math.max(0, 1 - 3.2 * dt);
      this.vel.z *= Math.max(0, 1 - 3.2 * dt);
      if (this.stateTimer >= this.stateDuration) this.state = 'idle';
    } else if (this.state === 'stun' || this.state === 'knockdown' || this.state === 'wall_splat') {
      const drag = this.grounded ? 7.5 : 1.1;
      this.vel.x *= Math.max(0, 1 - drag * dt);
      this.vel.z *= Math.max(0, 1 - drag * dt);
      if (this.stateTimer >= this.stateDuration) {
        const wasKnockdown = this.state === 'knockdown';
        this.state = 'idle';
        // Wakeup invulnerability for both player and bots so nobody gets chain-locked!
        this.iFrames = this.isPlayer ? (wasKnockdown ? 1.25 : 0.48) : (wasKnockdown ? 0.90 : 0.35);
        this.canWallSplat = false;
      }
    }

    this.vel.y += WORLD.GRAVITY * dt;
    this.pos.addScaledVector(this.vel, dt);
    if (!this.grounded && this.pos.y > this.peakAirY) this.peakAirY = this.pos.y;

    const phys = this.world.resolvePhysics(this.pos, this.vel);
    this.lastWallHit = phys.wallHit;
    if (phys.wallHit) this.lastWallNormal.copy(phys.wallNormal);
    const wasAir = !this.grounded;
    this.grounded = phys.grounded;
    if (this.grounded) this.airDodgeUsed = false;

    if (phys.bounced) {
      this.vel.y = phys.bouncePower;
      this.grounded = false;
      this.airDodgeUsed = false;
      this.peakAirY = this.pos.y;
      if (this.state === 'attack' && this.currentMove?.isAirSlam) {
        this.state = 'idle';
        this.currentMove = null;
      }
      if (this.isPlayer) {
        this.vfx.spawnShockwave(this.pos, 0x22d3ee, 4.0, 0.3);
        this.audio.playBounce();
      }
    }

    if (phys.ropeBounce && this.isPlayer) {
      this.vfx.spawnFloatingText(this.pos, '🪢 İPTEN SEKTİ!', '#38bdf8', false);
      this.audio.playBounce();
    }

    // Air Elbow Drop Ground Crater Impact!
    if (this.state === 'attack' && this.currentMove?.isAirSlam && this.grounded) {
      const dropH = Math.max(0, this.fallStartY - this.pos.y);
      const heightMult = Math.min(3.0, 1.0 + dropH * 0.05);
      const botScale = this.isPlayer ? 1.0 : this.botDamageScalar;
      const dmg = this.currentMove.damage * this.damageMult * (this.superstarActive ? 1.35 : 1.0) * heightMult * botScale;
      const rad = 4.6 + Math.min(5.0, dropH * 0.14);

      this.loot.checkCrateHit(this.pos, rad, this);
      if (this.isPlayer) {
        this.vfx.spawnShockwave(this.pos, 0xf97316, rad * 1.6, 0.52);
        this.vfx.spawnCrater(this.pos, rad * 0.95, 0xf97316);
        this.vfx.spawnHitSparks(this.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xf97316, 28, 12);
        if (heightMult >= 1.45) {
          this.vfx.spawnFloatingText(this.pos, `☄️ SKY SLAM x${heightMult.toFixed(1)}!`, '#fb923c', true);
          this.audio.playCrowdOoh();
          this.onCombatEvent?.('sky_slam', { mult: heightMult, move: 'Gökyüzü Dirseği' });
        }
        this.audio.playSlam(heightMult, 1.0);
        onHitStop(0.08, Math.min(1.3, 0.45 + heightMult * 0.28));
      }
      for (const other of allFighters) {
        if (other === this || !other.alive || other.inBarge || other.teamId === this.teamId) continue;
        if (other.pos.distanceTo(this.pos) <= rad) {
          const dir = other.pos.clone().sub(this.pos).setY(0).normalize();
          other.takeHit(this, dmg, dir.multiplyScalar(14 * Math.min(1.5, heightMult)), 9.5, 'Gökyüzü Dirseği', true, onKO, onHitStop);
        }
      }
      this.state = 'idle';
      this.currentMove = null;
    }

    // Wall-Splat Detection
    if (phys.wallHit && this.canWallSplat && (this.state === 'knockdown' || this.state === 'stun') && Math.hypot(this.vel.x, this.vel.z) > 8.0) {
      this.canWallSplat = false;
      this.state = 'wall_splat';
      this.stateTimer = 0;
      this.stateDuration = 1.05;
      this.vel.set(phys.wallNormal.x * 5.0, 4.5, phys.wallNormal.z * 5.0);
      this.hp = Math.max(1, this.hp - 65);
      if (this.isPlayer || this.lastAttacker?.isPlayer) {
        this.vfx.spawnShockwave(this.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0xfacc15, 3.8, 0.3);
        this.vfx.spawnFloatingText(this.pos, '🧱 DUVARA YAPIŞTI! -65', '#facc15', true);
        this.audio.playSlam(1.2, 0.9);
        if (this.lastAttacker?.isPlayer) this.lastAttacker.onCombatEvent?.('wall_splat', { target: this });
      }
      if (!this.isPlayer) this._redrawNameplate();
    }

    // Wall Climbing Entry
    if (phys.climbableWall && holdClimb && this.state === 'idle' && this.stamina > 12) {
      this.state = 'climb';
      this.climbNormal.copy(phys.wallNormal);
      this.facingYaw = Math.atan2(-phys.wallNormal.x, -phys.wallNormal.z);
      this.vel.set(0, 0, 0);
      this.grounded = false;
    }

    // Water KO Check!
    if (this.pos.y < WORLD.SEA_LEVEL + 0.6) {
      if (this.isPlayer || this.lastAttacker?.isPlayer) {
        this.vfx.spawnShockwave(new THREE.Vector3(this.pos.x, WORLD.SEA_LEVEL + 0.3, this.pos.z), 0x38bdf8, 8.5, 0.6);
      }
      this.die(this.lastAttacker, 'Denize Düştü (Water KO)', onKO);
      return;
    }

    if (wasAir && this.grounded) {
      const fallH = Math.max(0, this.peakAirY - this.pos.y);
      if (this.isPlayer && fallH > 2.2) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 0xe2e8f0, Math.min(1.1, 0.45 + fallH * 0.04), 0.32);
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0.35, 0.2, -0.35)), 0xfde047, 0.38, 0.24);
      }
      this.peakAirY = this.pos.y;
    }
    this._syncTransformAndAnim(dt, moveSpeed, playerPos, camFwd);
  }

  _syncTransformAndAnim(dt, moveSpeed, playerPos, camFwd = null) {
    this.root.position.copy(this.pos);

    // Zero-visual-loss Frustum + Distance GPU Skinning Culling!
    // Prevents GPU from skinning & rendering 28+ offscreen/distant high-poly Mixamo fighters!
    if (!this.isPlayer && playerPos && !this.isRemotePlayer) {
      const dx = this.pos.x - playerPos.x;
      const dz = this.pos.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      const maxVisD2 = 195 * 195;
      let visible = d2 < maxVisD2;
      if (visible && camFwd && d2 > 18 * 18) {
        const invD = 1 / Math.sqrt(d2);
        const dot = (dx * camFwd.x + dz * camFwd.z) * invD;
        if (dot < -0.35) visible = false; // Completely behind camera!
      }
      this.root.visible = visible;
      if (!visible) {
        if (this.contactShadow) this.contactShadow.visible = false;
        return;
      }

      // 30Hz smooth bone update beyond 68m (half CPU skinning cost, zero perceptible difference!)
      if (d2 > 68 * 68) {
        this._animAccumDt += dt;
        if (this._animAccumDt < 0.034) {
          this.modelPivot.rotation.set(0, this.facingYaw, 0);
          return;
        }
        dt = this._animAccumDt;
        this._animAccumDt = 0;
      } else {
        this._animAccumDt = 0;
      }
    } else {
      this.root.visible = this.alive;
    }

    if (this.mixer) {
      if (this.state === 'idle' && this.grounded) {
        if (moveSpeed > 11.5 && this.actions.run) {
          this._switchLocomotion('run');
          this.actions.run.timeScale = 1.2;
        } else if (moveSpeed > 0.8 && this.actions.walk) {
          this._switchLocomotion('walk');
          this.actions.walk.timeScale = Math.max(0.85, moveSpeed / 6.8);
        } else {
          this._switchLocomotion('idle');
        }
      } else {
        this._switchLocomotion('idle', 0.1);
      }
      this.mixer.update(dt);
    }

    this.animator.applyPose(dt, moveSpeed, false);
    this._updateVisualOverlays(dt, playerPos);
  }

  _updateVisualOverlays(dt, playerPos) {
    if (this.nameplate) {
      if (this.isRemotePlayer || this.teamId === 'humans') {
        this.nameplate.visible = !playerPos || this.pos.distanceToSquared(playerPos) < 180 * 180;
      } else if (playerPos) {
        this.nameplate.visible = this.pos.distanceToSquared(playerPos) < 62 * 62;
      }
    }
    if (this.shieldMesh) {
      this.shieldMesh.visible = this.state === 'block';
      if (this.shieldMesh.visible) {
        this.shieldMesh.rotation.y += dt * 1.8;
        this.shieldMesh.material.color.setHex(this.stamina / this.maxStamina < 0.28 ? 0xef4444 : 0x38bdf8);
      }
    }
    if (this.viciousRing) {
      const show = this.state === 'attack' && this.currentMove && (this.currentMove.type === MOVE_TYPE.VICIOUS || this.currentMove.type === MOVE_TYPE.SUPER);
      this.viciousRing.visible = Boolean(show);
      if (show) {
        this.viciousRing.material.color.setHex(this.currentMove.type === MOVE_TYPE.SUPER ? 0xfacc15 : 0xff1e3c);
        this.viciousRing.scale.setScalar(0.82 + Math.sin(this.stateTimer * 28) * 0.28);
      }
    }
    if (this.superAura) {
      this.superAura.visible = this.superstarActive;
      if (this.superstarActive) this.superAura.rotation.y += dt * 3.5;
    }
    if (this.chargeAura) {
      const charging = this.state === 'charge_strike';
      this.chargeAura.visible = charging;
      if (charging) {
        const ratio = Math.min(1, this.chargeTime / 1.0);
        const pulse = 1.0 + Math.sin(this.chargeTime * 22) * 0.12;
        const colHex = ratio >= 0.75 ? 0xff4d00 : 0xfacc15;
        this.chargeAura.rotation.y += dt * (4 + ratio * 8);
        this.chargeAura.scale.set(0.85 + ratio * 0.45 * pulse, 0.75 + ratio * 0.55, 0.85 + ratio * 0.45 * pulse);
        this.chargeAura.children.forEach((c) => {
          c.material.color.setHex(colHex);
          c.material.opacity = c.name === 'charge_ring' ? 0.65 + ratio * 0.35 : 0.15 + ratio * 0.25;
        });
      }
    }
    if (this.dizzyGroup) {
      this.dizzyGroup.visible = this.state === 'stun' && this.stateDuration > 0.8;
      if (this.dizzyGroup.visible) this.dizzyGroup.rotation.y += dt * 6.5;
    }

    // Dynamic Ground Contact Shadow (skip spatial query when grounded -> huge CPU win!)
    if (this.contactShadow) {
      const closeEnough = this.isPlayer || !playerPos || this.pos.distanceToSquared(playerPos) < 95 * 95;
      const showSh = this.alive && !this.inBarge && this.root.visible && closeEnough;
      this.contactShadow.visible = showSh;
      if (showSh) {
        const gY = this.grounded ? this.pos.y : this.world.getSurfaceHeightAt(this.pos.x, this.pos.z);
        const alt = Math.max(0, this.pos.y - gY);
        this.contactShadow.position.set(this.pos.x, gY + 0.08, this.pos.z);
        const sc = Math.max(0.32, 1.1 - alt * 0.028);
        this.contactShadow.scale.setScalar(sc);
        this.contactShadow.material.opacity = Math.max(0.12, 0.44 - alt * 0.01);
        if (this.diveReticle) {
          const showDive = this.skydiving || (this.state === 'attack' && this.currentMove?.isAirSlam);
          this.diveReticle.visible = Boolean(showDive);
          if (showDive) {
            this.diveReticle.position.set(this.pos.x, gY + 0.16, this.pos.z);
            this.diveReticle.rotation.y += dt * 5.0;
            const pulse = 1.0 + Math.sin(performance.now() * 0.015) * 0.18;
            this.diveReticle.scale.setScalar(pulse * (this.skydiving ? 2.4 : 1.55));
            this.diveReticle.material.color.setHex(this.skydiving ? 0x38bdf8 : 0xf97316);
          }
        }
      }
    }

    // Crisp 3D Speed / Energy Trails during high-velocity moves & Superstar mode!
    if (this.isPlayer && this.trailTimer <= 0) {
      const isDive = this.skydiving || (this.state === 'attack' && this.currentMove?.isAirSlam);
      const isPowerMove = this.state === 'attack' && (this.currentMove?.anim === 'spear_lunge' || this.currentMove?.anim === 'dolphin_dive' || this.currentMove?.anim === 'atomic_punch' || this.currentMove?.anim === 'uppercut' || this.currentMove?.anim === 'charged_chop' || this.currentMove?.anim === 'meteor_slam' || this.currentMove?.anim === 'lariat');
      const isFastAir = !this.grounded && this.vel.y > 14;
      if (isDive) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), this.skydiving ? 0x7dd3fc : 0xf97316, 0.72, 0.30);
        this.trailTimer = 0.045;
      } else if (isPowerMove) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), new THREE.Color(this.currentMove.color || '#facc15').getHex(), 0.65, 0.25);
        this.trailTimer = 0.04;
      } else if (this.superstarActive && Math.hypot(this.vel.x, this.vel.z) > 10) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xfacc15, 0.55, 0.24);
        this.trailTimer = 0.06;
      } else if (isFastAir) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0x22d3ee, 0.52, 0.22);
        this.trailTimer = 0.055;
      } else if (this.grounded && Math.hypot(this.vel.x, this.vel.z) > 13.5) {
        this.vfx.spawnTrailPuff(this.pos.clone().add(new THREE.Vector3(0, 0.18, 0)), 0xe2e8f0, 0.36, 0.24);
        this.trailTimer = 0.095;
      }
    }
  }

  dispose() {
    this.scene.remove(this.root);
    if (this.contactShadow) {
      this.scene.remove(this.contactShadow);
      this.contactShadow.material.dispose();
    }
    if (this.diveReticle) {
      this.scene.remove(this.diveReticle);
      this.diveReticle.geometry.dispose();
      this.diveReticle.material.dispose();
    }
    if (this.hpBarTex) this.hpBarTex.dispose();
  }
}
