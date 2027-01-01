// Multi-Phase Keyframe Combat & Wrestling Skeletal Animator
// Drives expressive fighting stances, anticipation/strike/follow-through curves,
// pro-wrestling slams, lobby flex emotes, and glowing 3D motion slash arcs on Mixamo rigs!

import * as THREE from 'three';

const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _q = new THREE.Quaternion();

// Smooth hermite envelope for anticipation -> explosive snap -> recovery
function attackCurve(t, peak = 0.42) {
  if (t < peak) {
    const u = t / peak;
    return u * u * (3 - 2 * u);
  }
  const u = (t - peak) / Math.max(0.01, 1 - peak);
  return Math.max(0, 1 - u * u);
}

export class FighterAnimator {
  constructor(fighter) {
    this.f = fighter;
    this.time = Math.random() * 10;

    // Create 3D glowing combat slash arc mesh (shows punch/kick/special swing trails!)
    const arcGeo = new THREE.RingGeometry(0.9, 1.55, 22, 1, -Math.PI * 0.45, Math.PI * 0.9);
    arcGeo.rotateX(Math.PI / 2);
    this.slashMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.slashMesh = new THREE.Mesh(arcGeo, this.slashMat);
    this.slashMesh.position.set(0, 1.25, 0.45);
    this.slashMesh.visible = false;
    fighter.modelPivot.add(this.slashMesh);
  }

  _rot(boneKey, rx, ry, rz, weight = 1.0) {
    const b = this.f.bones[boneKey];
    if (!b) return;
    _e.set(rx * weight, ry * weight, rz * weight, 'XYZ');
    _q.setFromEuler(_e);
    b.quaternion.multiply(_q);
  }

  // Called AFTER THREE.AnimationMixer.update(dt) every frame!
  applyPose(dt, moveSpeed, isLobby = false) {
    this.time += dt;
    const f = this.f;
    const pivot = f.modelPivot;

    pivot.rotation.set(0, f.facingYaw, 0);
    pivot.position.set(0, 0, 0);
    this.slashMesh.visible = false;

    // 0. Lobby / Locker Hero Champion Idle + Flex Emote Pose!
    if (isLobby) {
      if (f.lobbyEmoteTimer > 0) {
        const p = Math.sin(Math.min(1, f.lobbyEmoteTimer / 1.4) * Math.PI);
        const pulse = Math.sin(this.time * 18) * 0.06;
        this._rot('mixamorigspine1', -0.18 * p, 0, 0);
        this._rot('mixamorighead', -0.12 * p, Math.sin(this.time * 5) * 0.12, 0);
        this._rot('mixamorigleftarm', -0.45 * p, 0, (-1.15 - pulse) * p);
        this._rot('mixamorigleftforearm', -1.55 * p, 0, 0.25 * p);
        this._rot('mixamorigrightarm', -0.45 * p, 0, (1.15 + pulse) * p);
        this._rot('mixamorigrightforearm', -1.55 * p, 0, -0.25 * p);
        return;
      }
      const breathe = Math.sin(this.time * 2.2) * 0.035;
      this._rot('mixamorigspine1', 0.03 + breathe, Math.sin(this.time * 0.85) * 0.06, 0);
      this._rot('mixamorighead', -0.02, Math.sin(this.time * 0.65) * 0.09, 0);
      if (f.modelKey !== 'Soldier') {
        this._rot('mixamorigleftarm', -0.22, 0.12, -0.08);
        this._rot('mixamorigleftforearm', -0.45, 0, 0);
        this._rot('mixamorigrightarm', -0.22, -0.12, 0.08);
        this._rot('mixamorigrightforearm', -0.45, 0, 0);
      }
      return;
    }

    // 0b. In-Match Champion Flex Taunt Emote ('T' key!)
    if (f.state === 'emote') {
      const p = Math.sin(Math.min(1, f.stateTimer / Math.max(0.01, f.stateDuration)) * Math.PI);
      const pulse = Math.sin(this.time * 16) * 0.07;
      this._rot('mixamorigspine1', -0.22 * p, Math.sin(this.time * 4) * 0.14, 0);
      this._rot('mixamorigleftarm', -0.5 * p, 0, (-1.22 - pulse) * p);
      this._rot('mixamorigleftforearm', -1.6 * p, 0, 0.25 * p);
      this._rot('mixamorigrightarm', -0.5 * p, 0, (1.22 + pulse) * p);
      this._rot('mixamorigrightforearm', -1.6 * p, 0, -0.25 * p);
      return;
    }

    // 1. Skydiving Spread-Eagle Pose from Battle Barge
    if (f.skydiving) {
      const bank = THREE.MathUtils.clamp(-f.vel.x * 0.015, -0.4, 0.4);
      const flutter = Math.sin(this.time * 16) * 0.06;
      pivot.rotation.x = 1.08;
      pivot.rotation.z = bank;
      this._rot('mixamorigspine1', -0.25, 0, 0);
      this._rot('mixamorigleftarm', -0.4 + flutter, 0, -0.85);
      this._rot('mixamorigrightarm', -0.4 - flutter, 0, 0.85);
      this._rot('mixamorigleftupleg', 0.3 + flutter, 0, -0.28);
      this._rot('mixamorigrightupleg', 0.3 - flutter, 0, 0.28);
      return;
    }

    // 2. Block Shield Guard (tight crossed-forearms defensive brace!)
    if (f.state === 'block') {
      const brace = Math.sin(this.time * 6) * 0.03;
      this._rot('mixamorigspine1', 0.22 + brace, 0, 0);
      this._rot('mixamorighead', -0.14, 0, 0);
      this._rot('mixamorigleftarm', -1.25, 0.65, 0.25);
      this._rot('mixamorigleftforearm', -1.35, 0, -0.4);
      this._rot('mixamorigrightarm', -1.25, -0.65, -0.25);
      this._rot('mixamorigrightforearm', -1.35, 0, 0.4);
      this._rot('mixamorigleftupleg', -0.22, 0, 0);
      this._rot('mixamorigleftleg', 0.35, 0, 0);
      this._rot('mixamorigrightupleg', -0.22, 0, 0);
      this._rot('mixamorigrightleg', 0.35, 0, 0);
      return;
    }

    // 3. Athletic Combat Dodge Roll
    if (f.state === 'dodge') {
      const p = Math.min(1, f.stateTimer / Math.max(0.01, f.stateDuration));
      pivot.rotation.x = p * Math.PI * 2;
      pivot.position.y = Math.sin(p * Math.PI) * 0.55;
      this._rot('mixamorigspine1', 0.65, 0, 0);
      this._rot('mixamorigleftupleg', -0.95, 0, 0);
      this._rot('mixamorigrightupleg', -0.95, 0, 0);
      this._rot('mixamorigleftleg', 1.2, 0, 0);
      this._rot('mixamorigrightleg', 1.2, 0, 0);
      return;
    }

    // 4. Skyscraper Hand-Over-Hand Wall Climb!
    if (f.state === 'climb') {
      const s = Math.sin(f.climbPhase);
      const c = Math.cos(f.climbPhase);
      this._rot('mixamorigspine1', 0.14, s * 0.18, 0);
      this._rot('mixamorigleftarm', -2.25 + s * 0.72, 0, -0.18);
      this._rot('mixamorigleftforearm', -0.55 - Math.max(0, -s) * 0.5, 0, 0);
      this._rot('mixamorigrightarm', -2.25 - s * 0.72, 0, 0.18);
      this._rot('mixamorigrightforearm', -0.55 - Math.max(0, s) * 0.5, 0, 0);
      this._rot('mixamorigleftupleg', -0.68 - s * 0.55, 0, 0);
      this._rot('mixamorigleftleg', 0.85 + Math.max(0, s) * 0.45, 0, 0);
      this._rot('mixamorigrightupleg', -0.68 + s * 0.55, 0, 0);
      this._rot('mixamorigrightleg', 0.85 + Math.max(0, -s) * 0.45, 0, 0);
      pivot.position.y = Math.abs(c) * 0.08;
      return;
    }

    // 5. Knockdown / Wall Splat / Dizzy Stun
    if (f.state === 'knockdown' || f.state === 'wall_splat') {
      const t = Math.min(1, f.stateTimer / Math.max(0.01, f.stateDuration));
      if (f.state === 'wall_splat') {
        pivot.rotation.x = -0.35;
        this._rot('mixamorigleftarm', -0.5, 0, -1.1);
        this._rot('mixamorigrightarm', -0.5, 0, 1.1);
      } else {
        // Dramatic fall flat -> quick athletic kip-up at the end!
        const rise = t > 0.78 ? (t - 0.78) / 0.22 : 0;
        pivot.rotation.x = -1.35 * (1 - rise);
        pivot.position.y = 0.24 * (1 - rise);
        this._rot('mixamorigleftarm', -0.4, 0, -0.75 * (1 - rise));
        this._rot('mixamorigrightarm', -0.4, 0, 0.75 * (1 - rise));
      }
      return;
    }

    if (f.state === 'stun') {
      const wobble = Math.sin(f.stateTimer * 13) * 0.26;
      this._rot('mixamorigspine1', 0.32, wobble, wobble * 0.8);
      this._rot('mixamorighead', 0.2, -wobble, 0);
      this._rot('mixamorigleftarm', 0.15, 0, -0.25);
      this._rot('mixamorigrightarm', 0.15, 0, 0.25);
      return;
    }

    // 6. Active Wrestling Grab Hold (Suplex / Izuna Drop / Giant Swing / Chokeslam / Superstar Suplex!)
    if (f.state === 'grab_hold') {
      const t = Math.min(1, f.stateTimer / Math.max(0.01, f.stateDuration));
      const style = f.currentMove?.grabStyle || 'suplex';
      if (style === 'swing') {
        pivot.rotation.y = f.facingYaw + t * Math.PI * 6;
        this._rot('mixamorigspine1', -0.25, 0, 0);
        this._rot('mixamorigleftarm', -1.15, 0, -0.15);
        this._rot('mixamorigrightarm', -1.15, 0, 0.15);
      } else if (style === 'izuna' || style === 'super_suplex' || style === 'diamond') {
        pivot.rotation.y = f.facingYaw + t * Math.PI * (style === 'diamond' ? 4.5 : 7);
        pivot.rotation.x = Math.sin(t * Math.PI) * (style === 'diamond' ? -0.95 : 0.85);
        this._rot('mixamorigleftarm', -2.3, 0.25, 0);
        this._rot('mixamorigrightarm', -2.3, -0.25, 0);
        this._showSlash(style === 'super_suplex' ? 0xfacc15 : style === 'diamond' ? 0xec4899 : 0xef4444, 0.78, t * 12, 1.4);
      } else if (style === 'spear') {
        // Blazing horizontal Javelin Tackle Spear drive!
        pivot.rotation.x = 0.85;
        pivot.position.y = 0.35 * (1 - t);
        this._rot('mixamorigspine1', 0.35, 0, 0);
        this._rot('mixamorigleftarm', -1.45, 0.45, -0.15);
        this._rot('mixamorigrightarm', -1.45, -0.45, 0.15);
        this._showSlash(0xe11d48, 0.9, t * 10, 1.45, Math.PI * 0.4);
      } else {
        // Suplex / Chokeslam: dramatic lift high -> explosive downward slam!
        const lift = Math.sin(t * Math.PI);
        const slam = t > 0.65 ? (t - 0.65) / 0.35 : 0;
        this._rot('mixamorigspine1', -0.55 * lift + 0.95 * slam, 0, 0);
        this._rot('mixamorigleftarm', -2.5 * lift + 1.2 * slam, 0.15, 0);
        this._rot('mixamorigrightarm', -2.5 * lift + 1.2 * slam, -0.15, 0);
      }
      return;
    }

    // 6b. Left-Click Charged Heavy Strike Coil Windup!
    if (f.state === 'charge_strike') {
      const ratio = Math.min(1, f.chargeTime / 1.0);
      const vib = Math.sin(this.time * (26 + ratio * 30)) * (0.04 + ratio * 0.06);
      this._rot('mixamorigspine1', 0.18 * ratio, -0.68 * ratio + vib, 0);
      this._rot('mixamorighead', -0.1 * ratio, 0.45 * ratio, 0);
      this._rot('mixamorigrightarm', 0.55 * ratio + vib, 0.85 * ratio, 0.48 * ratio);
      this._rot('mixamorigrightforearm', -1.25 * ratio, 0, -0.2);
      this._rot('mixamorigleftarm', -1.05 * ratio, 0.45 * ratio, -0.25);
      this._rot('mixamorigleftforearm', -0.95 * ratio, 0, 0);
      this._rot('mixamorigleftupleg', -0.3 * ratio, 0, -0.12);
      this._rot('mixamorigleftleg', 0.45 * ratio, 0, 0);
      this._rot('mixamorigrightupleg', 0.15 * ratio, 0, 0.12);
      this._showSlash(ratio >= 0.75 ? 0xff4d00 : 0xfacc15, 0.35 + ratio * 0.5, -1.2 + ratio * 0.8, 0.75 + ratio * 0.55);
      return;
    }

    // 7. Multi-Phase Combat Attacks with Glowing Slash Arcs!
    if (f.state === 'attack' && f.currentMove) {
      const t = Math.min(1, f.stateTimer / Math.max(0.01, f.stateDuration));
      const m = f.currentMove;
      const anim = m.anim;
      const snap = attackCurve(t, 0.36);
      const windup = t < 0.22 ? Math.sin((t / 0.22) * Math.PI) : 0;
      const colHex = new THREE.Color(m.color || '#facc15').getHex();

      if (anim === 'jab') {
        this._rot('mixamorigspine1', 0.15 * snap, -0.55 * snap + 0.25 * windup, 0);
        this._rot('mixamorigleftarm', -1.55 * snap + 0.35 * windup, 0.15 * snap, -0.15);
        this._rot('mixamorigleftforearm', -0.25 * snap - 1.1 * windup, 0, 0);
        this._rot('mixamorigrightarm', -0.95, -0.45, 0.2);
        this._rot('mixamorigrightforearm', -1.35, 0, 0);
        if (t > 0.18 && t < 0.68) this._showSlash(colHex, 0.65 * snap, -0.5 + t * 2.5, 0.95);
      } else if (anim === 'cross') {
        this._rot('mixamorigspine1', 0.22 * snap, 0.72 * snap - 0.35 * windup, 0);
        this._rot('mixamorigrightarm', -1.65 * snap + 0.45 * windup, -0.15 * snap, 0.12);
        this._rot('mixamorigrightforearm', -0.18 * snap - 1.15 * windup, 0, 0);
        this._rot('mixamorigleftarm', -0.85, 0.45, -0.2);
        this._rot('mixamorigleftforearm', -1.3, 0, 0);
        if (t > 0.18 && t < 0.72) this._showSlash(colHex, 0.78 * snap, 0.6 - t * 2.8, 1.05);
      } else if (anim === 'haymaker') {
        // Big 360° spinning finisher Haymaker / Weapon Smash!
        pivot.rotation.y = f.facingYaw + t * Math.PI * 2;
        this._rot('mixamorigspine1', 0.25 * snap, 0.5 * snap, 0.15 * snap);
        this._rot('mixamorigrightarm', -1.35, 0.95 * snap, 0.55);
        this._rot('mixamorigleftarm', -0.6, 0, -0.75);
        if (t > 0.20 && t < 0.80) this._showSlash(colHex, 0.92 * snap, t * 8, 1.35);
      } else if (anim === 'uppercut') {
        // Iconic Rising Shoryuken Uppercut!
        pivot.rotation.y = f.facingYaw + t * Math.PI * 1.4;
        this._rot('mixamorigspine1', -0.32 * snap + 0.35 * windup, 0.6 * snap, 0);
        this._rot('mixamorigrightarm', -2.95 * snap + 0.6 * windup, 0, 0.18);
        this._rot('mixamorigrightforearm', -0.45 * snap - 1.2 * windup, 0, 0);
        this._rot('mixamorigrightupleg', -1.15 * snap, 0, 0);
        this._rot('mixamorigrightleg', 1.25 * snap, 0, 0);
        if (t > 0.14 && t < 0.75) this._showSlash(colHex, 0.92 * snap, t * 9, 1.3, Math.PI * 0.45);
      } else if (anim === 'cyclone') {
        pivot.rotation.y = f.facingYaw + t * Math.PI * 9;
        this._rot('mixamorigspine1', 0.15, 0, 0);
        this._rot('mixamorigleftarm', -0.1, 0, -1.42);
        this._rot('mixamorigrightarm', -0.1, 0, 1.42);
        this._showSlash(colHex, 0.85, t * 14, 1.55);
      } else if (anim === 'sumoslap') {
        const alt = Math.sin(t * Math.PI * 11);
        this._rot('mixamorigspine1', 0.24, alt * 0.45, 0);
        this._rot('mixamorigleftarm', -1.45 + alt * 0.55, 0.2, -0.2);
        this._rot('mixamorigrightarm', -1.45 - alt * 0.55, -0.2, 0.2);
        this._rot('mixamorigleftupleg', -0.32, 0, -0.18);
        this._rot('mixamorigrightupleg', -0.32, 0, 0.18);
        this._showSlash(colHex, 0.6, alt * 2.5, 1.1);
      } else if (anim === 'charged_chop') {
        // Explosive Charged Heavy Strike forward lunge slash with fiery arc!
        pivot.rotation.y = f.facingYaw + (1 - snap) * -0.55 + snap * 0.75;
        this._rot('mixamorigspine1', 0.34 * snap, 0.92 * snap - 0.55 * windup, 0);
        this._rot('mixamorigrightarm', -1.65 * snap + 0.75 * windup, -0.25 * snap, 0.25);
        this._rot('mixamorigrightforearm', -0.12 * snap - 1.25 * windup, 0, 0);
        this._rot('mixamorigleftarm', 0.45 * snap, 0, -0.55);
        if (t > 0.10 && t < 0.84) this._showSlash(colHex, 1.0 * snap, t * 7.5 - 1.2, 1.85);
      } else if (anim === 'meteor_slam') {
        // Epic leaping double-fist fiery Meteor Slam smash!
        const arc = Math.sin(t * Math.PI);
        pivot.position.y = arc * 0.85;
        pivot.rotation.x = t > 0.45 ? 0.42 * snap : -0.22 * windup;
        this._rot('mixamorigspine1', t < 0.4 ? -0.45 : 0.75 * snap, 0, 0);
        this._rot('mixamorigleftarm', t < 0.4 ? -2.7 : -1.15 * snap, 0.35, -0.2);
        this._rot('mixamorigrightarm', t < 0.4 ? -2.7 : -1.15 * snap, -0.35, 0.2);
        if (t > 0.22 && t < 0.88) this._showSlash(0xff4d00, 1.0 * snap, t * 10, 1.95, Math.PI * 0.25);
      } else if (anim === 'lariat') {
        // Blazing high-speed spinning electric Lightning Lariat clothesline!
        pivot.rotation.y = f.facingYaw + t * Math.PI * 2.5;
        this._rot('mixamorigspine1', 0.28 * snap, 0.5 * snap, 0.18);
        this._rot('mixamorigrightarm', -0.15, 0.2, 1.48);
        this._rot('mixamorigrightforearm', -0.1, 0, 0);
        this._rot('mixamorigleftarm', -0.8, 0.4, -0.5);
        if (t > 0.12 && t < 0.86) this._showSlash(0x38bdf8, 0.98 * snap, t * 12, 1.75);
      } else if (anim === 'atomic_punch') {
        this._rot('mixamorigspine1', 0.28 * snap, 0.95 * snap - 0.55 * windup, 0);
        this._rot('mixamorigrightarm', -1.72 * snap + 0.85 * windup, -0.1, 0.15);
        this._rot('mixamorigrightforearm', -0.15 * snap - 1.3 * windup, 0, 0);
        this._rot('mixamorigleftarm', 0.55 * snap, 0, -0.45);
        if (t > 0.22 && t < 0.78) this._showSlash(0xf97316, 1.0 * snap, t * 6, 1.5);
      } else if (anim === 'superkick') {
        // Sweet Chin Music leaning side-kick!
        pivot.rotation.x = -0.52 * snap;
        pivot.rotation.z = -0.25 * snap;
        this._rot('mixamorigrightupleg', -1.68 * snap, 0.25 * snap, 0.18 * snap);
        this._rot('mixamorigrightleg', 0.15 * snap, 0, 0);
        this._rot('mixamorigleftarm', -0.3, 0, -0.85 * snap);
        this._rot('mixamorigrightarm', -0.3, 0, 0.85 * snap);
        if (t > 0.16 && t < 0.72) this._showSlash(colHex, 0.9 * snap, t * 5, 1.35);
      } else if (anim === 'dropkick') {
        pivot.rotation.x = -0.95 * snap;
        pivot.position.y = 0.45 * snap;
        this._rot('mixamorigleftupleg', -1.45 * snap, 0, 0);
        this._rot('mixamorigrightupleg', -1.45 * snap, 0, 0);
        this._rot('mixamorigleftarm', -0.3, 0, -0.9 * snap);
        this._rot('mixamorigrightarm', -0.3, 0, 0.9 * snap);
        if (t > 0.15 && t < 0.75) this._showSlash(colHex, 0.85 * snap, 0, 1.25);
      } else if (anim === 'vicious_grab') {
        // Red unblockable double-arm lunge grab!
        this._rot('mixamorigspine1', 0.42 * snap - 0.2 * windup, 0, 0);
        this._rot('mixamorigleftarm', -1.65 * snap + 0.4 * windup, 0.42, -0.2);
        this._rot('mixamorigrightarm', -1.65 * snap + 0.4 * windup, -0.42, 0.2);
        this._rot('mixamorigleftforearm', -0.45 * snap, 0, 0);
        this._rot('mixamorigrightforearm', -0.45 * snap, 0, 0);
        if (t > 0.18 && t < 0.78) this._showSlash(colHex, 0.85 * snap, 0, 1.2);
      } else if (anim === 'spear_lunge') {
        // Explosive horizontal Javelin Tackle rocket spear!
        pivot.rotation.x = 0.72 * snap;
        pivot.position.y = 0.28 * snap;
        this._rot('mixamorigspine1', 0.45 * snap, 0, 0);
        this._rot('mixamorigleftarm', -1.7 * snap, 0.35, -0.25);
        this._rot('mixamorigrightarm', -1.7 * snap, -0.35, 0.25);
        if (t > 0.12 && t < 0.82) this._showSlash(0xe11d48, 0.96 * snap, t * 6, 1.45, Math.PI * 0.35);
      } else if (anim === 'dolphin_dive') {
        // High-velocity Dolphin Dive upper-launch tackle!
        pivot.rotation.x = 0.95 * snap;
        pivot.position.y = 0.45 * snap;
        this._rot('mixamorigspine1', -0.28 * snap, 0, 0);
        this._rot('mixamorigleftarm', -2.4 * snap, 0.2, -0.15);
        this._rot('mixamorigrightarm', -2.4 * snap, -0.2, 0.15);
        if (t > 0.12 && t < 0.80) this._showSlash(0x06b6d4, 0.92 * snap, t * 8, 1.4);
      } else if (anim === 'air_elbow') {
        // Iconic Skyscraper People's Elbow Dive!
        pivot.rotation.x = 0.78;
        pivot.rotation.z = 0.46;
        this._rot('mixamorigspine1', -0.22, 0.35, 0);
        this._rot('mixamorigrightarm', -1.35, 0, 0.85);
        this._rot('mixamorigrightforearm', -1.45, 0, 0);
        this._rot('mixamorigleftarm', -2.1, 0, -0.35);
        this._showSlash(0xf97316, 0.78, this.time * 10, 1.35, Math.PI * 0.5);
      }
      return;
    }

    // 8. Airborne Jump / Bounce Pose
    if (!f.grounded) {
      const rising = f.vel.y > 0;
      this._rot('mixamorigspine1', rising ? -0.14 : 0.16, 0, 0);
      this._rot('mixamorigleftarm', rising ? -1.1 : -0.55, 0, -0.45);
      this._rot('mixamorigrightarm', rising ? -1.1 : -0.55, 0, 0.45);
      this._rot('mixamorigleftupleg', rising ? -0.75 : -0.35, 0, 0);
      this._rot('mixamorigleftleg', rising ? 0.95 : 0.45, 0, 0);
      this._rot('mixamorigrightupleg', rising ? -0.2 : -0.5, 0, 0);
      this._rot('mixamorigrightleg', 0.4, 0, 0);
      return;
    }

    // 9. Grounded Brawler Stance Overlay (clean, natural fighting guard without distorting Soldier rig)
    if (moveSpeed < 0.75) {
      const bob = Math.sin(this.time * 3.6);
      this._rot('mixamorigspine1', 0.05 + bob * 0.025, 0.08, 0);
      if (f.modelKey !== 'Soldier') {
        this._rot('mixamorigleftarm', -0.32 + bob * 0.04, 0.18, -0.12);
        this._rot('mixamorigleftforearm', -0.75, 0, 0);
        this._rot('mixamorigrightarm', -0.36 - bob * 0.04, -0.2, 0.12);
        this._rot('mixamorigrightforearm', -0.82, 0, 0);
      }
    } else if (moveSpeed > 9.5) {
      this._rot('mixamorigspine1', 0.18, 0, 0);
    }
  }

  _showSlash(colorHex, opacity, rotY = 0, scale = 1.0, rotX = 0) {
    this.slashMesh.visible = true;
    this.slashMat.color.setHex(colorHex);
    this.slashMat.opacity = Math.min(0.95, Math.max(0, opacity));
    this.slashMesh.rotation.set(rotX, rotY, 0);
    this.slashMesh.scale.setScalar(scale);
  }
}
