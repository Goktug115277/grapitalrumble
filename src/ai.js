// Fair, Authentic Battle Royale AI Bot Brain
// Distributes bots evenly across ALL 8 districts of the 1.36km map,
// enforces an Early Loot Phase ("ilk bi kasılırsın"), strict attack cooldowns (NO spam!),
// 1v1 Aggro Director (NO dogpiling!), and gradual 6-8 minute Battle Royale pacing!

import * as THREE from 'three';
import { WORLD, BOT_DIFFICULTIES } from './config.js';

export class BotController {
  constructor(fighter, world, loot, difficultyId = 'normal', slotIndex = 0, totalBots = 29) {
    this.f = fighter;
    this.world = world;
    this.loot = loot;
    this.diff = BOT_DIFFICULTIES[difficultyId] || BOT_DIFFICULTIES.normal;
    this.f.botDamageScalar = this.diff.dmgMult;

    // Staggered Battle Barge launch & EVEN Fibonacci/ring distribution across the entire 1.36km island!
    this.launchDelay = 0.8 + (slotIndex / Math.max(1, totalBots)) * 7.5 + Math.random() * 1.2;
    const goldenAngle = 2.39996323;
    const ang = slotIndex * goldenAngle + (Math.random() - 0.5) * 0.25;
    const frac = Math.sqrt((slotIndex + 0.5) / Math.max(1, totalBots));
    const dropDist = 85 + frac * (WORLD.ISLAND_RADIUS - 165);
    this.dropZone = new THREE.Vector3(Math.cos(ang) * dropDist, 0, Math.sin(ang) * dropDist);

    // Tactical state & strict anti-spam cooldowns!
    this.decisionTimer = Math.random() * 0.5;
    this.aiState = 'loot';
    this.targetEnemy = null;
    this.targetCrate = null;
    this.targetPickup = null;
    this.waypoint = this.dropZone.clone();
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;

    this.attackCooldown = 1.0 + Math.random() * 1.2;
    this.specialCooldown = 3.5 + Math.random() * 3.0;
    this.grabCooldown = 3.0 + Math.random() * 2.5;
    this.blockTimer = 0;
    this.comboBurstLeft = 0;
    this.comboBurstTimer = 0;
    this.lastReactedMoveKey = '';
    this.moveInput = new THREE.Vector3();
    this.retaliateTarget = null;
    this.retaliateTimer = 0;

    // Anti-stuck & obstacle avoidance steering state!
    this.lastCheckPos = new THREE.Vector3();
    this.stuckCheckTimer = 0.4;
    this.stuckCount = 0;
    this.avoidTimer = 0;
    this.avoidDir = new THREE.Vector3();
    this._skipAccum = 0;
    this._frameCounter = slotIndex & 1;
  }

  update(dt, matchElapsed, allFighters, humanTargetOrList, activePlayerAggroCount, onKO, onHitStop, camFwd = null) {
    const f = this.f;
    if (!f.alive) return null;

    const humans = Array.isArray(humanTargetOrList)
      ? humanTargetOrList.filter((h) => h && h.alive)
      : (humanTargetOrList && humanTargetOrList.alive ? [humanTargetOrList] : []);

    let nearestHuman = null;
    let minHumanD2 = Infinity;
    for (const h of humans) {
      const dx = h.pos.x - f.pos.x;
      const dz = h.pos.z - f.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minHumanD2) {
        minHumanD2 = d2;
        nearestHuman = h;
      }
    }
    const player = nearestHuman;
    const playerPos = player ? player.pos : null;

    // 80-bot performance throttling: tick very distant ground bots every 2nd frame!
    if (!f.inBarge && !f.skydiving && minHumanD2 > 165 * 165) {
      this._frameCounter++;
      this._skipAccum += dt;
      if ((this._frameCounter & 1) === 1 && this._skipAccum < 0.09) {
        return this.aiState === 'combat' && this.targetEnemy?.teamId === 'humans' ? this.targetEnemy : null;
      }
      dt = Math.min(0.095, this._skipAccum);
      this._skipAccum = 0;
    } else {
      this._skipAccum = 0;
    }

    // 1. Launch from Battle Barge across all 8 neighborhoods!
    if (f.inBarge) {
      if (matchElapsed > 0.2) {
        this.launchDelay -= dt;
        if (this.launchDelay <= 0) {
          const ang = Math.atan2(this.dropZone.z, this.dropZone.x);
          const origin = new THREE.Vector3(Math.cos(ang) * 18, WORLD.BARGE_HEIGHT + 3, Math.sin(ang) * 18);
          const flightT = 5.2;
          const launchVel = new THREE.Vector3(
            (this.dropZone.x - origin.x) / flightT,
            10 + Math.random() * 5,
            (this.dropZone.z - origin.z) / flightT
          );
          f.launchFromCannon(origin, launchVel);
        }
      }
      f.update(dt, null, false, false, allFighters, onKO, onHitStop, playerPos, camFwd);
      return false;
    }

    // 2. Steer cleanly into assigned district while skydiving!
    if (f.skydiving) {
      const dx = this.dropZone.x - f.pos.x;
      const dz = this.dropZone.z - f.pos.z;
      if (dx * dx + dz * dz > 40) {
        this.moveInput.set(dx, 0, dz).normalize();
      } else {
        this.moveInput.set(0, 0, 0);
      }
      f.update(dt, this.moveInput, false, false, allFighters, onKO, onHitStop, playerPos, camFwd);
      return false;
    }

    // Cooldowns tick down smoothly
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.specialCooldown > 0) this.specialCooldown -= dt;
    if (this.grabCooldown > 0) this.grabCooldown -= dt;
    if (this.retaliateTimer > 0) this.retaliateTimer -= dt;
    if (this.comboBurstTimer > 0) this.comboBurstTimer -= dt;

    // Remember if someone just hit us so we can fight back fairly!
    if (f.lastAttacker && f.lastAttacker.alive && (f.state === 'stun' || f.state === 'knockdown')) {
      this.retaliateTarget = f.lastAttacker;
      this.retaliateTimer = 10.0;
    }

    // Eat Chicken when hurt (scales with difficulty smartHealPct!)
    if (f.hp < f.maxHp * (this.diff.smartHealPct || 0.48)) {
      const cIdx = f.pockets.findIndex((p) => p && p.id === 'chicken');
      if (cIdx !== -1) f.usePocket(cIdx);
    }

    // Activate Superstar Mode only in late fights & sparingly!
    if (f.superMeter >= 100 && !f.superstarActive && this.targetEnemy && f.pos.distanceTo(this.targetEnemy.pos) < 12) {
      f.activateSuperstar();
    }

    // Pick up nearby loot (ignore recently dropped own magazines!)
    const nearPick = this.loot.findNearestPickup(f.pos, 2.6, f.id);
    if (nearPick) f.pickupItem(nearPick);

    // Periodic AI decision update
    this.decisionTimer -= dt;
    if (this.decisionTimer <= 0) {
      this.decisionTimer = 0.35 + Math.random() * 0.3;
      this._chooseBehavior(matchElapsed, allFighters, player, activePlayerAggroCount);
    }

    this.moveInput.set(0, 0, 0);
    let sprint = false;
    let climb = false;

    if (this.blockTimer > 0) {
      this.blockTimer -= dt;
      f.setBlocking(true);
      if (this.blockTimer <= 0) f.setBlocking(false);
      f.update(dt, this.moveInput, false, false, allFighters, onKO, onHitStop, playerPos, camFwd);
      return this.targetEnemy?.teamId === 'humans' ? this.targetEnemy : null;
    } else {
      f.setBlocking(false);
    }

    if (this.aiState === 'seek_ring') {
      const dx = this.world.ringCenter.x - f.pos.x;
      const dz = this.world.ringCenter.y - f.pos.z;
      this.moveInput.set(dx, 0, dz).normalize();
      sprint = true;
      climb = true;
    } else if (this.aiState === 'combat' && this.targetEnemy && this.targetEnemy.alive) {
      const e = this.targetEnemy;
      const dx = e.pos.x - f.pos.x;
      const dz = e.pos.z - f.pos.z;
      const dy = e.pos.y - f.pos.y;
      const dist = Math.hypot(dx, dz) || 0.01;
      const nx = dx / dist;
      const nz = dz / dist;

      // Stay safe from ocean edge
      if (Math.hypot(f.pos.x, f.pos.z) > WORLD.ISLAND_RADIUS - 20) {
        this.moveInput.set(-f.pos.x, 0, -f.pos.z).normalize();
        sprint = true;
      } else if (dist > 3.6) {
        this.moveInput.set(nx, 0, nz);
        sprint = dist > 9.0;
        if (dy > 2.5) climb = true;
      } else {
        // Close-quarters Rumbleverse dueling with anti-grab counterplay & combo chaining!
        f.facingYaw = Math.atan2(nx, nz);

        // 1. Reactive Counterplay against telegraphed enemy moves (especially Right-Click Grab spam!)
        if (e.state === 'attack' && e.currentMove && f.canAct()) {
          const moveKey = `${e.id}_${e.moveSerial}`;
          if (this.lastReactedMoveKey !== moveKey) {
            this.lastReactedMoveKey = moveKey;
            const m = e.currentMove;
            if (m.isGrab && m.type !== 'super') {
              // Counter red Vicious Grabs cleanly: Strike beats Grab (Priority 3 > 1) OR Dodge-roll out!
              if (Math.random() < (this.diff.counterGrabChance || 0.35)) {
                if (Math.random() < 0.62) {
                  f.startBasicStrike(false, allFighters);
                  this.attackCooldown = this.diff.attackCdMin * 0.85;
                } else if (f.stamina >= 20) {
                  const evadeDir = new THREE.Vector3(-nz * this.strafeDir - nx * 0.4, 0, nx * this.strafeDir - nz * 0.4);
                  f.startDodge(evadeDir);
                  this.attackCooldown = 0.28; // Ready to punish whiffed grab!
                }
              }
            } else if (m.type === 'strike') {
              const rDef = Math.random();
              if (rDef < this.diff.blockChance * 0.55 && f.stamina > 35) {
                this.blockTimer = 0.48;
                f.setBlocking(true);
              } else if (rDef < (this.diff.blockChance * 0.55 + this.diff.dodgeChance * 0.42) && f.stamina > 24) {
                const evadeDir = new THREE.Vector3(-nz * this.strafeDir, 0, nx * this.strafeDir);
                f.startDodge(evadeDir);
              }
            }
          }
        }

        // 2. Follow-up combo chain hits (makes Hard & Ultra bots feel genuinely skilled!)
        if (this.comboBurstLeft > 0 && this.comboBurstTimer <= 0 && f.state === 'attack' && f.currentMove?.isCombo) {
          if (f.startBasicStrike(false, allFighters)) {
            this.comboBurstLeft--;
            this.comboBurstTimer = 0.24;
          }
        }

        // 3. Punish opponent whiffing a Vicious Grab during recovery window on Hard/Ultra!
        const enemyWhiffedGrab = e.state === 'attack' && e.currentMove?.isGrab && e.stateTimer > (e.currentMove.startup + e.currentMove.active);
        if (enemyWhiffedGrab && this.diff.id === 'ultra' && f.canAct() && this.attackCooldown > 0.12) {
          this.attackCooldown = 0.08;
        }

        if (this.attackCooldown > 0) {
          this.moveInput.set(-nz * this.strafeDir * 0.72, 0, nx * this.strafeDir * 0.72);
        } else if (f.canAct()) {
          // Distant bot-vs-bot fights pace slower so match lasts 6-8 exciting Battle Royale minutes!
          const farFromPlayer = playerPos && f.pos.distanceToSquared(playerPos) > 150 * 150;
          const baseCd = this.diff.attackCdMin + Math.random() * (this.diff.attackCdMax - this.diff.attackCdMin);
          this.attackCooldown = farFromPlayer ? baseCd * 2.4 : baseCd;

          const r = Math.random();
          const grabCdVal = this.diff.grabCd || 4.5;
          if (e.state === 'block' && this.grabCooldown <= 0 && r < 0.65) {
            if (f.startViciousGrab(allFighters)) this.grabCooldown = grabCdVal;
          } else if (this.specialCooldown <= 0 && f.specials[0] && r < 0.28) {
            if (f.startSpecialMove(0, allFighters)) this.specialCooldown = this.diff.specialCd;
          } else if (this.specialCooldown <= 0 && f.specials[1] && r < 0.50) {
            if (f.startSpecialMove(1, allFighters)) this.specialCooldown = this.diff.specialCd;
          } else if (this.grabCooldown <= 0 && e.grabImmuneTimer <= 0 && r < 0.62) {
            if (f.startViciousGrab(allFighters)) this.grabCooldown = grabCdVal;
          } else {
            if (f.startBasicStrike(false, allFighters)) {
              // Queue 2nd/3rd combo strikes based on difficulty!
              if (Math.random() < (this.diff.comboChainChance || 0.35)) {
                this.comboBurstLeft = Math.random() < (this.diff.comboChainChance || 0.35) ? 2 : 1;
                this.comboBurstTimer = 0.23;
              } else {
                this.comboBurstLeft = 0;
              }
            }
          }

          if (Math.random() < 0.4) this.strafeDir = -this.strafeDir;
        }
      }
    } else if (this.aiState === 'loot') {
      if (this.targetPickup && !this.targetPickup.taken) {
        this.moveInput.set(this.targetPickup.pos.x - f.pos.x, 0, this.targetPickup.pos.z - f.pos.z).normalize();
        sprint = true;
      } else if (this.targetCrate && !this.targetCrate.broken) {
        const dx = this.targetCrate.pos.x - f.pos.x;
        const dz = this.targetCrate.pos.z - f.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.8) {
          f.facingYaw = Math.atan2(dx, dz);
          if (this.attackCooldown <= 0) {
            f.startBasicStrike(false);
            this.attackCooldown = 0.7;
          }
        } else {
          this.moveInput.set(dx, 0, dz).normalize();
          sprint = dist > 7;
          if (this.targetCrate.pos.y - f.pos.y > 2.2) climb = true;
        }
      } else {
        this.aiState = 'roam';
      }
    } else {
      const dx = this.waypoint.x - f.pos.x;
      const dz = this.waypoint.z - f.pos.z;
      if (dx * dx + dz * dz < 36) {
        this._pickRoamWaypoint();
      } else {
        this.moveInput.set(dx, 0, dz).normalize();
        sprint = true;
      }
    }

    if (this.avoidTimer > 0) this.avoidTimer -= dt;

    // Smart Anti-Stuck & Wall-Avoidance Detector (prevents bots from standing still or running into buildings!)
    const wantsToMove = this.moveInput.lengthSq() > 0.04 && f.state === 'idle';
    if (wantsToMove) {
      // Immediate tangent slide if touching a wall while NOT intentionally climbing it!
      if (f.lastWallHit && !climb && this.avoidTimer <= 0) {
        const wn = f.lastWallNormal;
        const side = this.strafeDir;
        this.avoidDir.set(-wn.z * side + wn.x * 0.35, 0, wn.x * side + wn.z * 0.35).normalize();
        this.avoidTimer = 0.85;
        if (f.grounded && Math.random() < 0.45) f.jump();
      }
      this.stuckCheckTimer -= dt;
      if (this.stuckCheckTimer <= 0) {
        this.stuckCheckTimer = 0.45;
        const movedSq = (f.pos.x - this.lastCheckPos.x) ** 2 + (f.pos.z - this.lastCheckPos.z) ** 2;
        this.lastCheckPos.copy(f.pos);
        if (movedSq < 0.38) {
          this.stuckCount++;
          this.strafeDir = -this.strafeDir;
          const a = Math.atan2(this.moveInput.x, this.moveInput.z) + (Math.PI * 0.55) * this.strafeDir;
          this.avoidDir.set(Math.sin(a), 0, Math.cos(a));
          this.avoidTimer = 1.05;
          if (f.grounded) f.jump();
          // If stuck twice on an unreachable crate/waypoint, immediately pick an open street waypoint!
          if (this.stuckCount >= 2) {
            this.stuckCount = 0;
            this.targetCrate = null;
            this.targetPickup = null;
            if (this.aiState !== 'combat') {
              this.aiState = 'roam';
              this._pickRoamWaypoint();
            }
          }
        } else {
          this.stuckCount = 0;
        }
      }
    } else {
      this.lastCheckPos.copy(f.pos);
    }

    if (this.avoidTimer > 0 && this.aiState !== 'combat') {
      this.moveInput.copy(this.avoidDir);
      sprint = true;
    }

    f.update(dt, this.moveInput, sprint, climb, allFighters, onKO, onHitStop, playerPos, camFwd);
    return this.aiState === 'combat' && this.targetEnemy?.teamId === 'humans' ? this.targetEnemy : null;
  }

  _chooseBehavior(matchElapsed, allFighters, player, activePlayerAggroCount) {
    const f = this.f;
    // 1. Always stay inside the shrinking Storm Ring!
    const distFromRingCenter = Math.hypot(f.pos.x - this.world.ringCenter.x, f.pos.z - this.world.ringCenter.y);
    if (f.outsideRing || distFromRingCenter > this.world.ringRadius - 22) {
      this.aiState = 'seek_ring';
      this.targetEnemy = null;
      return;
    }

    // 2. Retaliate if someone just punched us!
    if (this.retaliateTimer > 0 && this.retaliateTarget && this.retaliateTarget.alive && f.pos.distanceTo(this.retaliateTarget.pos) < 32) {
      this.targetEnemy = this.retaliateTarget;
      this.aiState = 'combat';
      return;
    }

    // 3. Early Battle Royale Loot Phase ("ilk bi kasılırsın"): prioritize crates & pods!
    const inLootPhase = matchElapsed < this.diff.lootPhaseSec && (f.pods.length < 4 || !f.specials[0]);
    if (inLootPhase) {
      const pick = this.loot.findNearestPickup(f.pos, 22, f.id);
      if (pick) {
        this.targetPickup = pick;
        this.aiState = 'loot';
        this.targetEnemy = null;
        return;
      }
      const crate = this.loot.findNearestCrate(f.pos, 65);
      if (crate && this.world.isInsideRing(crate.pos.x, crate.pos.z)) {
        this.targetCrate = crate;
        this.aiState = 'loot';
        this.targetEnemy = null;
        return;
      }
    }

    // 4. Scan for a nearby opponent (respecting 1v1 / max-2 Aggro Director on player!)
    let bestEnemy = null;
    let bestDist = this.world.ringRadius < 120 ? 55 : 34;
    for (const other of allFighters) {
      if (other === f || !other.alive || other.inBarge || other.skydiving || other.teamId === f.teamId) continue;
      // Don't dogpile any human squad member if maxAggro bots are already dueling them!
      const aggroOnOther = activePlayerAggroCount instanceof Map
        ? (activePlayerAggroCount.get(other.id) || 0)
        : (other === player ? activePlayerAggroCount : 0);
      if (other.teamId === 'humans' && this.targetEnemy !== other && aggroOnOther >= this.diff.maxAggro) {
        continue;
      }
      // Also give newly-landed human players 18s safe looting breathing room unless very close (<10m)
      if (other.teamId === 'humans' && matchElapsed < 22 && f.pos.distanceTo(other.pos) > 10) {
        continue;
      }
      const d = f.pos.distanceTo(other.pos);
      if (d < bestDist) {
        bestDist = d;
        bestEnemy = other;
      }
    }

    if (bestEnemy) {
      this.targetEnemy = bestEnemy;
      this.aiState = 'combat';
      return;
    }

    // 5. Loot if not maxed out yet
    if (f.pods.length < 7 || !f.specials[1]) {
      const pick = this.loot.findNearestPickup(f.pos, 20, f.id);
      if (pick) { this.targetPickup = pick; this.aiState = 'loot'; return; }
      const crate = this.loot.findNearestCrate(f.pos, 60);
      if (crate && this.world.isInsideRing(crate.pos.x, crate.pos.z)) {
        this.targetCrate = crate;
        this.aiState = 'loot';
        return;
      }
    }

    this.targetEnemy = null;
    this.aiState = 'roam';
    if (this.waypoint.lengthSq() < 1) this._pickRoamWaypoint();
  }

  _pickRoamWaypoint() {
    // Prefer open curated street points inside the Storm Ring so bots NEVER target inside buildings!
    const pts = this.world.streetPoints || [];
    if (pts.length > 0) {
      for (let tries = 0; tries < 8; tries++) {
        const p = pts[Math.floor(Math.random() * pts.length)];
        const d = Math.hypot(p.x - this.world.ringCenter.x, p.z - this.world.ringCenter.y);
        if (d < Math.max(24, this.world.ringRadius - 24)) {
          this.waypoint.set(p.x + (Math.random() - 0.5) * 14, 0.25, p.z + (Math.random() - 0.5) * 14);
          return;
        }
      }
    }
    const rad = Math.max(15, this.world.ringRadius * 0.72);
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * rad;
    this.waypoint.set(
      this.world.ringCenter.x + Math.cos(a) * d,
      0.25,
      this.world.ringCenter.y + Math.sin(a) * d
    );
  }
}
