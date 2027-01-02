// Grapital Rumble — Master Engine: Live 3D Rumbleverse Lobby & Locker Showcase,
// 1.36km Battle Royale Match Director, Soft-Lock Combat Input, Adaptive Funk-Brass Soundtrack,
// Dynamic Follow-Player Shadows, HDRI + Bloom Pipeline & Collision-Aware 3rd-Person Camera

import * as THREE from 'three';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';

import {
  WORLD,
  FIGHTER_PROFILES,
  LOCKER_MODELS,
  LOCKER_OUTFITS,
} from './config.js';
import { SoundEngine } from './audio.js';
import { AssetManager } from './assets.js';
import { VFXManager } from './vfx.js';
import { GrapitalWorld } from './world.js';
import { LootManager } from './loot.js';
import { Fighter } from './fighter.js';
import { BotController } from './ai.js';
import { HUDManager } from './hud.js';
import { SquadNetwork, MAX_SQUAD } from './network.js';
import { GamepadManager, PS } from './gamepad.js';

class RumbleverseGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.vfxOverlay = document.getElementById('vfx-overlay');

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7fd0ff);
    this.scene.fog = new THREE.FogExp2(0xb8e2fc, 0.00044);

    // Far plane 2400m so the entire 1.36km metropolis & ocean horizon render cleanly!
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 2400);
    this.camera.position.set(0, WORLD.BARGE_HEIGHT + 5.2, 6.2);

    this.composer = null;
    this.bloomPass = null;
    this.useComposer = true;
    this.quality = 'high';
    this.mouseSens = 0.0028;

    this.sunLight = null;
    this.hemiLight = null;
    this._setupLighting();
    this._setupPostProcessing();

    this.audio = new SoundEngine();
    this.assets = new AssetManager(this.renderer);
    this.vfx = new VFXManager(this.scene, this.camera, this.vfxOverlay);
    this.hud = new HUDManager();
    this.world = null;
    this.loot = null;

    // Career Persistence & Locker Config (restores ALL saved settings, nick, character & stats!)
    this._hasDiskSaveApi = false;
    this.career = this._loadCareer();
    this.mode = 'loading'; // 'loading' | 'menu' | 'cannon' | 'playing' | 'ended'
    this.activeTab = 'play'; // 'play' | 'locker' | 'moves' | 'settings'
    this.gameMode = this.career.gameMode || 'solo';  // 'solo' | 'playground'
    this.botDifficulty = this.career.botDifficulty || 'normal';
    this.selectedBotCount = [20, 30, 40, 60, 80].includes(this.career.botCount) ? this.career.botCount : 30;
    this.quality = ['medium', 'high', 'ultra'].includes(this.career.quality) ? this.career.quality : 'high';
    this.timeOfDay = ['noon', 'sunset', 'night'].includes(this.career.timeOfDay) ? this.career.timeOfDay : 'noon';
    this.mouseSens = typeof this.career.mouseSens === 'number' ? this.career.mouseSens : 0.0028;
    this.selectedCharId = this._resolveCharDef(this.career.charId || this.career.modelId).id;
    this.selectedModelId = this._resolveCharDef(this.selectedCharId).model;
    this.selectedOutfit = this.career.outfitId
      ? (LOCKER_OUTFITS.find((o) => o.id === this.career.outfitId) || null)
      : null;
    this.lockerFilter = 'all';
    this.myNick = (this.career.nick || 'OYUNCU').trim().slice(0, 14) || 'OYUNCU';

    // Restore saved audio preferences immediately
    this.audio.setMusicVolume(typeof this.career.musicVolume === 'number' ? this.career.musicVolume : 0.42);
    this.audio.setSfxVolume(typeof this.career.sfxVolume === 'number' ? this.career.sfxVolume : 0.72);
    this.audio.enabled = this.career.soundEnabled !== false;

    // Co-op Squad Multiplayer (1-4 human friends on same team vs bots!)
    this.net = new SquadNetwork();
    this.remotePlayers = new Map(); // peerId -> Fighter
    this.botMap = new Map();        // botId -> Fighter
    this.spectateTarget = null;
    this.netSendTimer = 0;
    this.snapSendTimer = 0;

    // Live 3D Lobby Showcase Fighter + Dynamic Friend Lobby Avatars on Golden Pedestals!
    this.lobbyFighter = null;
    this.lobbyMateFighters = new Map(); // peerId -> Fighter
    this.lobbyYaw = 0.25;
    this.lobbyDragging = false;
    this.lobbyLastX = 0;

    // Match Runtime State + Combat Juice Directors
    this.paused = false;
    this.matchElapsed = 0;
    this.fighters = [];
    this.bots = [];
    this.projectiles = [];
    this.player = null;
    this.pendingMagazinePickup = null; // Active Skill Magazine awaiting Q/E slot selection!
    this.nextSupplyDropAt = 32;
    this.finalRingAnnounced = false;
    this.comboCount = 0;
    this.comboDmg = 0;
    this.comboTimer = 0;
    this.killStreak = 0;
    this.killStreakTimer = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 0.30;
    this._fpsFrames = 0;
    this._fpsTimer = 0;
    this.lockedTarget = null;
    this.fovPunch = 0;

    // Cannon Aiming
    this.cannonAimX = 0;
    this.cannonAimZ = 0;
    this.cannonReticle = null;

    // 3rd-Person Spring Camera
    this.camYaw = 0;
    this.camPitch = 0.32;
    this.camDist = 7.2;
    this.camCurrentPos = new THREE.Vector3();
    this.camCurrentLook = new THREE.Vector3();
    this._camFocus = new THREE.Vector3();
    this._camDesired = new THREE.Vector3();
    this._camFwd = new THREE.Vector3();
    this.camShake = 0;
    this.hitStopTimer = 0;
    this.pointerLocked = false;

    this.keys = new Set();
    this.mouseDown = { left: false, right: false };
    this.leftPressTime = 0;
    this.leftCharging = false;
    this.gamepad = new GamepadManager();
    this.gpSquareDown = false;
    this.gpSquarePressTime = 0;
    this.gpSquareCharging = false;
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._buildLockerUI();
    this._bindNetworkEvents();
    this._bindGamepadEvents();
    this._applySavedSettingsToUI();
    this.hud.updateCareerBadge(this.career);
    this._bindEvents();
    this._boot();
  }

  _applySavedSettingsToUI() {
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === this.gameMode);
    });
    document.querySelectorAll('.bot-btn').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.bots, 10) === this.selectedBotCount);
    });
    document.querySelectorAll('.diff-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === this.botDifficulty);
    });
    document.querySelectorAll('.gfx-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.gfx === this.quality);
    });
    document.querySelectorAll('.atmo-btn, .atmo-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === this.timeOfDay);
    });
    const mSlider = document.getElementById('slider-music');
    if (mSlider) mSlider.value = String(this.audio.musicVolume);
    const sSlider = document.getElementById('slider-sfx');
    if (sSlider) sSlider.value = String(this.audio.sfxVolume);
    const sensSlider = document.getElementById('slider-sens');
    if (sensSlider) sensSlider.value = String(this.mouseSens);
    const mBtn = document.getElementById('btn-mute');
    if (mBtn) mBtn.textContent = this.audio.enabled ? '🔊 SES AÇIK' : '🔇 SESSİZ';
    const sqNick = document.getElementById('squad-nick');
    if (sqNick) sqNick.value = this.myNick;
    const setNick = document.getElementById('settings-nick');
    if (setNick) setNick.value = this.myNick;
    this.setQuality(this.quality);
    this._refreshLobbyNameplate();
  }

  _resolveCharDef(idOrModel) {
    if (!idOrModel) return LOCKER_MODELS[0];
    return (
      LOCKER_MODELS.find((c) => c.id === idOrModel) ||
      LOCKER_MODELS.find((c) => c.model === idOrModel) ||
      LOCKER_MODELS[0]
    );
  }

  _buildFighterProfile(charId, outfitId, displayName) {
    const ch = this._resolveCharDef(charId);
    const out = outfitId ? LOCKER_OUTFITS.find((o) => o.id === outfitId) : null;
    return {
      name: displayName || ch.name,
      model: ch.model,
      accessory: ch.accessory || 'none',
      scale: ch.scale || [1, 1, 1],
      primary: out ? out.primary : ch.primary,
      accent: out ? out.accent : ch.accent,
      gloves: out ? out.gloves : ch.gloves,
      belt: out ? out.belt : ch.belt,
    };
  }

  _refreshLobbyNameplate() {
    const ch = this._resolveCharDef(this.selectedCharId);
    const nameEl = document.getElementById('lobby-hero-name');
    const roleEl = document.getElementById('lobby-hero-role');
    if (nameEl) nameEl.textContent = this.myNick || ch.name;
    if (roleEl) {
      const outfitLabel = this.selectedOutfit ? this.selectedOutfit.name : ch.role;
      roleEl.textContent = `${ch.name} · ${outfitLabel}`;
    }
  }

  _setNickname(rawVal, sourceEl = null) {
    const cleaned = String(rawVal || '').trim().slice(0, 14) || 'OYUNCU';
    this.myNick = cleaned;
    const sqNick = document.getElementById('squad-nick');
    const setNick = document.getElementById('settings-nick');
    if (sqNick && sqNick !== sourceEl) sqNick.value = rawVal.slice(0, 14);
    if (setNick && setNick !== sourceEl) setNick.value = rawVal.slice(0, 14);
    if (this.player) this.player.name = cleaned;
    this._refreshLobbyNameplate();
    this._saveCareer();
    this.net.updateProfile(this._getMyNetProfile());
  }

  _getMyNetProfile() {
    return {
      name: (this.myNick || 'OYUNCU').trim().slice(0, 14) || 'OYUNCU',
      charId: this.selectedCharId,
      modelId: this.selectedModelId,
      outfitId: this.selectedOutfit ? this.selectedOutfit.id : '',
    };
  }

  _getHumanFighters() {
    const arr = [];
    if (this.player) arr.push(this.player);
    for (const rp of this.remotePlayers.values()) arr.push(rp);
    return arr;
  }

  _bindNetworkEvents() {
    const statusEl = document.getElementById('squad-status');
    const countEl = document.getElementById('squad-count-badge');
    const rosterEl = document.getElementById('squad-roster');
    const codeBox = document.getElementById('squad-code-box');
    const codeText = document.getElementById('squad-code-text');
    const joinRow = document.getElementById('squad-join-row');
    const btnCreate = document.getElementById('btn-create-room');
    const btnLeave = document.getElementById('btn-leave-room');
    const btnPlay = document.getElementById('btn-play');
    const nickInp = document.getElementById('squad-nick');
    if (nickInp) nickInp.value = this.myNick;

    this.net.onStatus = (text, tone = 'info') => {
      if (statusEl) {
        statusEl.textContent = text;
        statusEl.className = `sq-status ${tone}`;
      }
    };

    this.net.onRosterChange = (members) => {
      const n = Math.max(1, members.length || 1);
      if (countEl) countEl.textContent = `${n} / ${MAX_SQUAD}`;
      if (rosterEl) {
        rosterEl.innerHTML = members.map((m) =>
          `<div class="sq-member ${m.isHost ? 'host' : ''}">
            <span>${m.isHost ? '👑' : '🛡️'} ${m.name}</span>
            <span>${m.peerId === this.net.getMyPeerId() ? 'SEN' : 'HAZIR'}</span>
          </div>`
        ).join('');
      }
      const inRoom = this.net.role !== 'solo';
      if (codeBox) codeBox.classList.toggle('hidden', !this.net.isHost() || !this.net.getRoomCode());
      if (codeText) codeText.textContent = this.net.getRoomCode() || '------';
      if (joinRow) joinRow.classList.toggle('hidden', inRoom);
      if (btnCreate) btnCreate.classList.toggle('hidden', inRoom);
      if (btnLeave) btnLeave.classList.toggle('hidden', !inRoom);
      if (btnPlay) {
        if (this.net.isClient()) {
          btnPlay.disabled = true;
          btnPlay.textContent = '⏳ LİDER BAŞLATMASI BEKLENİYOR';
        } else {
          btnPlay.disabled = false;
          btnPlay.textContent = members.length > 1
            ? `🔥 TAKIMLA GİR (${members.length}/${MAX_SQUAD})`
            : '🔥 MAÇA GİR (OYNA)';
        }
      }
      this._syncLobbySquadShowcase(members);
    };

    this.net.onStartMatch = (config) => {
      this.startMatch(config);
    };

    this.net.onPlayerState = (peerId, data) => {
      const mate = this.remotePlayers.get(peerId);
      if (mate) mate._pendingNetState = data;
    };

    this.net.onPlayerAction = (peerId, action) => {
      if (!this.net.isHost() || !action) return;
      if (action.kind === 'hit_bot') {
        const bot = this.botMap.get(action.botId);
        if (!bot || !bot.alive) return;
        const attacker = this.remotePlayers.get(peerId) || null;
        const kb = new THREE.Vector3(action.kbX || 0, 0, action.kbZ || 0);
        bot.takeHit(attacker, action.dmg || 60, kb, action.ly || 4, action.moveName || 'Vuruş', false, this._onKO, this._onHitStop);
      }
    };

    this.net.onWorldSnap = (snap) => {
      if (!this.net.isClient() || !snap) return;
      if (snap.ring && this.world) {
        this.world.ringCenter.set(snap.ring.cx, snap.ring.cz);
        this.world.ringRadius = snap.ring.r;
        this.world.nextRingCenter.set(snap.ring.ncx, snap.ring.ncz);
        this.world.nextRingRadius = snap.ring.nr;
        this.world.ringPhaseIndex = snap.ring.pi;
        this.world.ringPhaseTimer = snap.ring.pt;
        this.world.ringShrinking = Boolean(snap.ring.sh);
        this.world._syncRingVisuals();
      }
      if (Array.isArray(snap.humans)) {
        for (const hs of snap.humans) {
          if (hs.id === this.net.getMyPeerId()) continue;
          const mate = this.remotePlayers.get(hs.id);
          if (mate) mate._pendingNetState = hs;
        }
      }
      if (Array.isArray(snap.bots)) {
        for (const b of snap.bots) {
          const bf = this.botMap.get(`bot_${b[0]}`);
          if (!bf) continue;
          bf._pendingNetState = {
            x: b[1], y: b[2], z: b[3], yaw: b[4],
            hp: b[5], alive: b[6] === 1, inBarge: b[7] === 1,
            skydiving: b[8] === 1, super: b[9] === 1, state: b[10] || 'idle',
          };
        }
      }
    };

    this.net.onHostEvent = (evt) => {
      if (!evt) return;
      if (evt.kind === 'peer_left') {
        const mate = this.remotePlayers.get(evt.peerId);
        if (mate) {
          mate.alive = false;
          mate.root.visible = false;
          if (mate.contactShadow) mate.contactShadow.visible = false;
        }
        this.hud.pushKillFeed(evt.name || 'Oyuncu', null, 'Bağlantı Koptu', true);
      } else if (evt.kind === 'ko') {
        this.hud.pushKillFeed(evt.victimName, evt.killerName, evt.reason, evt.involved);
      } else if (evt.kind === 'player_damaged' && evt.peerId === this.net.getMyPeerId() && this.player?.alive) {
        this.player.takeHit(null, evt.dmg || 45, new THREE.Vector3(0, 0, 0), 3.0, evt.moveName || 'Vuruş', false, this._onKO, this._onHitStop);
      } else if (evt.kind === 'match_end') {
        this._endMatch(Boolean(evt.victory), evt.rank || 1);
      }
    };
  }

  _loadCareer() {
    const defaults = {
      wins: 0,
      matches: 0,
      kos: 0,
      totalDmg: 0,
      bestDmg: 0,
      charId: 'komando_kaya',
      modelId: 'Soldier',
      outfitId: '',
      nick: 'OYUNCU',
      gameMode: 'solo',
      botCount: 30,
      botDifficulty: 'normal',
      quality: 'high',
      timeOfDay: 'noon',
      musicVolume: 0.42,
      sfxVolume: 0.72,
      soundEnabled: true,
      mouseSens: 0.0028,
    };
    try {
      const raw = localStorage.getItem('grapital_rumble_career_v1');
      if (raw) return { ...defaults, ...JSON.parse(raw) };
    } catch (_) {}
    return defaults;
  }

  _saveCareer() {
    try {
      this.career.charId = this.selectedCharId;
      this.career.modelId = this.selectedModelId;
      this.career.outfitId = this.selectedOutfit ? this.selectedOutfit.id : '';
      this.career.nick = this.myNick;
      this.career.gameMode = this.gameMode;
      this.career.botCount = this.selectedBotCount;
      this.career.botDifficulty = this.botDifficulty;
      this.career.quality = this.quality;
      this.career.timeOfDay = this.timeOfDay;
      this.career.musicVolume = this.audio.musicVolume;
      this.career.sfxVolume = this.audio.sfxVolume;
      this.career.soundEnabled = this.audio.enabled;
      this.career.mouseSens = this.mouseSens;
      const json = JSON.stringify(this.career);
      localStorage.setItem('grapital_rumble_career_v1', json);
      this.hud.updateCareerBadge(this.career);
      if (this._hasDiskSaveApi) {
        fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: json,
          keepalive: true,
        }).catch(() => {});
      }
    } catch (_) {}
  }

  async _syncDiskSaveOnBoot() {
    const host = window.location.hostname;
    if (host !== '127.0.0.1' && host !== 'localhost') return;
    try {
      const resp = await fetch('/api/save', { cache: 'no-store' });
      if (!resp.ok) return;
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('json')) return;
      this._hasDiskSaveApi = true;
      const disk = await resp.json();
      if (disk && typeof disk === 'object' && Object.keys(disk).length > 0) {
        this.career = { ...this.career, ...disk };
        this.gameMode = this.career.gameMode || 'solo';
        this.botDifficulty = this.career.botDifficulty || 'normal';
        this.selectedBotCount = [20, 30, 40, 60, 80].includes(this.career.botCount) ? this.career.botCount : 30;
        this.quality = ['medium', 'high', 'ultra'].includes(this.career.quality) ? this.career.quality : 'high';
        this.timeOfDay = ['noon', 'sunset', 'night'].includes(this.career.timeOfDay) ? this.career.timeOfDay : 'noon';
        this.mouseSens = typeof this.career.mouseSens === 'number' ? this.career.mouseSens : 0.0028;
        this.selectedCharId = this._resolveCharDef(this.career.charId || this.career.modelId).id;
        this.selectedModelId = this._resolveCharDef(this.selectedCharId).model;
        this.selectedOutfit = this.career.outfitId
          ? (LOCKER_OUTFITS.find((o) => o.id === this.career.outfitId) || null)
          : null;
        this.myNick = (this.career.nick || 'OYUNCU').trim().slice(0, 14) || 'OYUNCU';
        this.audio.setMusicVolume(typeof this.career.musicVolume === 'number' ? this.career.musicVolume : 0.42);
        this.audio.setSfxVolume(typeof this.career.sfxVolume === 'number' ? this.career.sfxVolume : 0.72);
        this.audio.enabled = this.career.soundEnabled !== false;
        localStorage.setItem('grapital_rumble_career_v1', JSON.stringify(this.career));
        this._buildLockerUI();
        this._applySavedSettingsToUI();
        this.hud.updateCareerBadge(this.career);
      } else {
        // Seed disk save file from current localStorage if file didn't exist yet
        this._saveCareer();
      }
    } catch (_) {}
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xeef9ff, 0x8f7d6a, 0.94);
    this.scene.add(hemi);
    this.hemiLight = hemi;

    const sun = new THREE.DirectionalLight(0xfff5d9, 2.48);
    sun.position.set(110, 165, 80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 52;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;
  }

  _setupPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Half-resolution Bloom blur chain: 100% identical glow quality, 4x faster GPU fill-rate!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth / 2)), Math.max(1, Math.floor(window.innerHeight / 2))),
      0.22,
      0.34,
      1.15
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  setQuality(q) {
    this.quality = q;
    if (q === 'ultra') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
      this.useComposer = true;
      this.bloomPass.strength = 0.28;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
      this.useComposer = true;
      this.bloomPass.strength = 0.22;
      this.sunLight.shadow.mapSize.set(2048, 2048);
    } else {
      this.renderer.setPixelRatio(1.0);
      this.useComposer = false;
      this.sunLight.shadow.mapSize.set(1024, 1024);
    }
    this.sunLight.shadow.map?.dispose();
    this.sunLight.shadow.map = null;
    this._onResize();
  }

  async _boot() {
    await this._syncDiskSaveOnBoot();
    await this.assets.loadAll((pct, label) => this.hud.setLoading(pct, label));

    if (this.assets.envMap) {
      this.scene.environment = this.assets.envMap;
      this.scene.environmentIntensity = 0.88;
    }
    if (this.assets.skyTex) {
      this.scene.background = this.assets.skyTex;
      this.scene.backgroundBlurriness = 0.015;
    }

    this.world = new GrapitalWorld(this.scene, this.assets);
    this.world.build();
    this.setTimeOfDay(this.timeOfDay, false);
    this.loot = new LootManager(this.scene, this.assets, this.world, this.vfx, this.audio);
    this.loot.spawnAllCrates();

    this._buildCannonReticle();
    this._spawnLobbyShowcase();

    this.hud.hideLoading();
    this.mode = 'menu';
    this.hud.showLobby();
    const discovered = await this.audio.discoverLocalMusic();
    this._refreshMusicLabels(discovered);
    this.audio.setMusicMode('lobby');
    this._loop();
  }

  _refreshMusicLabels(tracks) {
    const slotNames = {
      lobby: 'Lobi',
      barge: 'Gemi',
      battle: 'Maç',
      final: 'Final',
    };
    document.querySelectorAll('.music-file-input').forEach((inp) => {
      const slot = inp.dataset.slot;
      const url = tracks?.[slot];
      if (!url) return;
      const fn = url.split('/').pop();
      const lbl = inp.parentElement;
      if (lbl) {
        lbl.classList.add('active');
        lbl.childNodes[0].textContent = `✅ ${slotNames[slot] || slot}: ${fn}`;
      }
    });
  }

  setTimeOfDay(mode, save = true) {
    this.timeOfDay = ['noon', 'sunset', 'night'].includes(mode) ? mode : 'noon';
    document.querySelectorAll('.atmo-btn, .atmo-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === this.timeOfDay);
    });
    if (this.world) {
      this.world.setAtmosphere(this.timeOfDay, this.scene, this.sunLight, this.hemiLight, this.bloomPass);
    }
    if (save) this._saveCareer();
  }

  triggerSlowMo(duration = 0.30, scale = 0.30) {
    this.slowMoTimer = Math.max(this.slowMoTimer, duration);
    this.slowMoScale = Math.min(this.slowMoScale, scale);
  }

  // Spawn or swap the live 3D fighter standing on the Battle Barge Sky-Prow Championship Stage!
  _spawnLobbyShowcase() {
    if (this.lobbyFighter) {
      this.lobbyFighter.dispose();
      this.lobbyFighter = null;
    }
    const prof = this._buildFighterProfile(
      this.selectedCharId,
      this.selectedOutfit ? this.selectedOutfit.id : '',
      this.myNick || 'SEN'
    );
    const f = new Fighter('lobby_hero', prof, true, this.scene, this.assets, this.world, this.vfx, this.audio, this.loot);
    f.isLobbyShowcase = true;
    f.inBarge = false;
    f.pos.set(0, WORLD.BARGE_HEIGHT + 4.06, -17.0);
    f.facingYaw = this.lobbyYaw;
    f.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.lobbyFighter = f;

    // Update Lobby Hero Nameplate
    this._refreshLobbyNameplate();
    this._syncLobbySquadShowcase(this.net.members);
  }

  // Dynamically spawn/update joined Squad Friends on their own Golden Pedestals beside us in the Lobby!
  _syncLobbySquadShowcase(members = []) {
    if (!this.world || !this.assets?.models?.Soldier) return;
    const myPeerId = this.net.getMyPeerId();
    const mates = (members || []).filter((m) => m && m.peerId && m.peerId !== myPeerId).slice(0, 3);
    this.world.setLobbySquadCount(mates.length);

    const activeIds = new Set(mates.map((m) => m.peerId));
    for (const [pid, f] of this.lobbyMateFighters.entries()) {
      if (!activeIds.has(pid)) {
        f.dispose();
        this.lobbyMateFighters.delete(pid);
      }
    }

    mates.forEach((m, idx) => {
      const charId = m.charId || m.modelId || 'komando_kaya';
      const sig = `${m.name}|${charId}|${m.outfitId || ''}`;
      let mf = this.lobbyMateFighters.get(m.peerId);
      if (!mf || mf._lobbySig !== sig) {
        if (mf) mf.dispose();
        const prof = this._buildFighterProfile(charId, m.outfitId || '', m.name || 'TAKIM');
        mf = new Fighter(`lobby_mate_${m.peerId}`, prof, false, this.scene, this.assets, this.world, this.vfx, this.audio, this.loot);
        mf.isLobbyShowcase = true;
        mf.inBarge = false;
        mf.teamId = 'humans';
        mf.isRemotePlayer = true;
        mf._redrawNameplate();
        mf._lobbySig = sig;
        this.lobbyMateFighters.set(m.peerId, mf);
      }
      const sp = this.world.getLobbySquadSlotPos(idx);
      mf.pos.set(sp.x, sp.y, sp.z);
      mf.facingYaw = this.lobbyYaw * 0.65 + (idx === 1 ? -0.18 : 0.18);
      mf.root.visible = this.mode === 'menu';
      if (mf.contactShadow) mf.contactShadow.visible = this.mode === 'menu';
    });
  }

  _buildLockerUI() {
    const accIcons = {
      crown: '👑', horns: '😈', visor: '🕶️', mohawk: '⚡', halo: '😇',
      mask: '🎭', cape: '🦸', wings: '🪽', bandana: '🥋', none: '🥊',
    };
    const renderChars = () => {
      const modelGrid = document.getElementById('locker-models');
      if (!modelGrid) return;
      const flt = this.lockerFilter || 'all';
      const list = LOCKER_MODELS.filter((m) => {
        if (flt === 'all') return true;
        if (flt === 'legendary' || flt === 'epic') return m.rarity === flt;
        return m.model === flt;
      });
      modelGrid.innerHTML = list.map((m) => `
        <button class="locker-card rar-${m.rarity || 'common'} ${m.id === this.selectedCharId ? 'active' : ''}" data-char="${m.id}">
          <div class="lc-meta"><span>${accIcons[m.accessory] || '🥊'} ${(m.rarity || 'common').toUpperCase()}</span></div>
          <div class="lc-title">${m.name}</div>
          <div class="lc-sub">${m.role}</div>
        </button>
      `).join('');
      modelGrid.querySelectorAll('.locker-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.audio.init();
          this.audio.playUIClick();
          modelGrid.querySelectorAll('.locker-card').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.selectedCharId = btn.dataset.char;
          this.selectedModelId = this._resolveCharDef(this.selectedCharId).model;
          this.selectedOutfit = null; // Show the chosen champion's signature colors!
          document.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('active'));
          this._spawnLobbyShowcase();
          this._saveCareer();
          this.net.updateProfile(this._getMyNetProfile());
        });
      });
    };

    document.querySelectorAll('.lf-btn').forEach((btn) => {
      btn.onclick = () => {
        this.audio.playUIClick();
        document.querySelectorAll('.lf-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.lockerFilter = btn.dataset.filter || 'all';
        renderChars();
      };
    });
    renderChars();

    const outfitGrid = document.getElementById('locker-outfits');
    if (outfitGrid) {
      outfitGrid.innerHTML = LOCKER_OUTFITS.map((o) => {
        const hex1 = '#' + o.primary.toString(16).padStart(6, '0');
        const hex2 = '#' + o.accent.toString(16).padStart(6, '0');
        return `
          <button class="swatch-btn ${this.selectedOutfit && o.id === this.selectedOutfit.id ? 'active' : ''}" data-outfit="${o.id}">
            <span class="sw-dot" style="background: linear-gradient(135deg, ${hex1} 50%, ${hex2} 50%);"></span>
            <span>${o.name}</span>
          </button>
        `;
      }).join('');
      outfitGrid.querySelectorAll('.swatch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.audio.init();
          this.audio.playUIClick();
          outfitGrid.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.selectedOutfit = LOCKER_OUTFITS.find((o) => o.id === btn.dataset.outfit) || LOCKER_OUTFITS[0];
          if (this.lobbyFighter) {
            this.lobbyFighter.applyOutfit(this.selectedOutfit);
            this._refreshLobbyNameplate();
            this._saveCareer();
            this.net.updateProfile(this._getMyNetProfile());
          }
        });
      });
    }
  }

  _buildCannonReticle() {
    const grp = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(11, 13.5, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    outer.rotation.x = -Math.PI / 2;
    grp.add(outer);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(2.5, 4.0, 24),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    inner.rotation.x = -Math.PI / 2;
    grp.add(inner);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 6.0, 120, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    beam.position.y = 60;
    grp.add(beam);

    grp.visible = false;
    this.scene.add(grp);
    this.cannonReticle = grp;
  }

  startMatch(remoteConfig = null) {
    if (!remoteConfig && this.net.isClient()) return;
    this.audio.init();
    this.audio.playUIClick();
    this._clearMatch();
    this.gamepad.clearUIFocus();
    this.gamepad.setLightbarState('match');
    if (this.lobbyFighter) this.lobbyFighter.root.visible = false;
    for (const mf of this.lobbyMateFighters.values()) {
      mf.root.visible = false;
      if (mf.contactShadow) mf.contactShadow.visible = false;
    }

    // Broadcast match configuration to squad friends when Host launches!
    const squadMembers = remoteConfig?.squadMembers
      ? remoteConfig.squadMembers
      : (this.net.role !== 'solo' ? [...this.net.members] : []);

    const isClientStart = Boolean(remoteConfig);
    if (isClientStart) {
      this.gameMode = remoteConfig.gameMode || 'solo';
      this.selectedBotCount = remoteConfig.botCount || 30;
      this.botDifficulty = remoteConfig.diff || 'normal';
    } else if (this.net.isHost() && this.net.members.length > 1) {
      this.net.broadcastStartMatch({
        botCount: this.gameMode === 'playground' ? 12 : this.selectedBotCount,
        diff: this.gameMode === 'playground' ? 'easy' : this.botDifficulty,
        gameMode: this.gameMode,
        squadMembers,
      });
    }

    this.world.resetRing();
    this.loot.spawnAllCrates();
    this.matchElapsed = 0;
    this.nextSupplyDropAt = 30;
    this.finalRingAnnounced = false;
    this.comboCount = 0;
    this.comboDmg = 0;
    this.comboTimer = 0;
    this.killStreak = 0;
    this.killStreakTimer = 0;
    this.slowMoTimer = 0;
    this.lockedTarget = null;
    this.spectateTarget = null;
    this.fovPunch = 0;

    // Create Local Human Player (teamId = 'humans')
    const playerProfile = this._buildFighterProfile(
      this.selectedCharId,
      this.selectedOutfit ? this.selectedOutfit.id : '',
      (this.myNick || 'SEN').trim().slice(0, 14) || 'SEN'
    );
    this.player = new Fighter('player', playerProfile, true, this.scene, this.assets, this.world, this.vfx, this.audio, this.loot);
    this.player.teamId = 'humans';
    this.player.onCombatEvent = this._onPlayerCombatEvent;
    this.player.pos.set(0, WORLD.BARGE_HEIGHT + 3.0, 16);
    this.fighters.push(this.player);

    // Spawn Human Squad Teammates (zero friendly fire, cyan nameplates, exact chosen champion!)
    const myPeerId = this.net.getMyPeerId();
    let mateSlot = 1;
    for (const m of squadMembers) {
      if (!m || m.peerId === myPeerId) continue;
      const mateProf = this._buildFighterProfile(m.charId || m.modelId, m.outfitId || '', m.name || 'TAKIM');
      const mate = new Fighter(
        m.peerId,
        mateProf,
        false,
        this.scene, this.assets, this.world, this.vfx, this.audio, this.loot
      );
      mate.teamId = 'humans';
      mate.isRemotePlayer = true;
      mate.pos.set((mateSlot - 1.5) * 4.5, WORLD.BARGE_HEIGHT + 3.0, 16);
      mate._redrawNameplate();
      this.remotePlayers.set(m.peerId, mate);
      this.fighters.push(mate);
      mateSlot++;
    }

    // Spawn AI Enemy Bots (20 / 30 / 40 / 60 / 80!)
    const botCount = remoteConfig ? remoteConfig.botCount : (this.gameMode === 'playground' ? 12 : this.selectedBotCount);
    const diff = remoteConfig ? remoteConfig.diff : (this.gameMode === 'playground' ? 'easy' : this.botDifficulty);
    for (let i = 0; i < botCount; i++) {
      const base = FIGHTER_PROFILES[i % FIGHTER_PROFILES.length];
      const suffix = i >= FIGHTER_PROFILES.length ? ` ${Math.floor(i / FIGHTER_PROFILES.length) + 1}` : '';
      const prof = { ...base, name: base.name + suffix };
      const botF = new Fighter(`bot_${i}`, prof, false, this.scene, this.assets, this.world, this.vfx, this.audio, this.loot);
      botF.teamId = `bot_${i}`;
      const a = (i / botCount) * Math.PI * 2;
      botF.pos.set(Math.cos(a) * 14, WORLD.BARGE_HEIGHT + 3.0, Math.sin(a) * 14);
      this.botMap.set(botF.id, botF);
      this.fighters.push(botF);
      if (!this.net.isClient()) {
        this.bots.push(new BotController(botF, this.world, this.loot, diff, i, botCount));
      }
    }

    this.mode = 'cannon';
    this.paused = false;
    this.cannonAimX = 0;
    this.cannonAimZ = -180; // Default aim slightly into Downtown/Arena skyline!
    this.cannonReticle.visible = true;
    this.hud.showGameplay(true);
    this.hud.setPointerHint(false);
    this.audio.setMusicMode('barge');
  }

  firePlayerCannon() {
    if (this.mode !== 'cannon' || !this.player) return;
    this.cannonReticle.visible = false;
    this.hud.setCannonMode(false);
    this.mode = 'playing';

    const origin = new THREE.Vector3(0, WORLD.BARGE_HEIGHT + 3.0, 0);
    // Exact ballistic arc matching skydiving descent duration (~3.95s) so you land right on the cyan beacon!
    const flightTime = 3.95;
    const vx = (this.cannonAimX - origin.x) / flightTime;
    const vz = (this.cannonAimZ - origin.z) / flightTime;
    this.player.launchFromCannon(origin, new THREE.Vector3(vx, 8.0, vz));

    this.camYaw = Math.atan2(-vx, -vz);
    this.camPitch = 0.42;
    this.camCurrentPos.copy(origin).add(new THREE.Vector3(0, 12, 16));
    this.audio.triggerCannonDrop();
    this._requestPointerLock();
  }

  returnToLobby() {
    this.paused = false;
    this._clearMatch();
    this.mode = 'menu';
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (this.lobbyFighter) this.lobbyFighter.root.visible = true;
    this._syncLobbySquadShowcase(this.net.members);
    this.hud.showLobby();
    this.audio.setMusicMode('lobby');
    this.gamepad.setLightbarState('lobby');
  }

  _clearMatch() {
    this.closeSkillSlotPicker();
    for (const f of this.fighters) f.dispose();
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    this.fighters = [];
    this.bots = [];
    this.remotePlayers.clear();
    this.botMap.clear();
    this.spectateTarget = null;
    this.player = null;
    this.vfx.clear();
    if (this.cannonReticle) this.cannonReticle.visible = false;
  }

  openSkillSlotPicker(pickup) {
    if (!pickup || pickup.taken || pickup.kind !== 'magazine' || !this.player) return;
    this.pendingMagazinePickup = pickup;
    this.hud.showSlotPicker(pickup.moveDef, this.player.specials);
    this.audio.playUIClick();
  }

  confirmSkillSlot(slotIndex) {
    if (!this.pendingMagazinePickup || !this.player) return;
    const pick = this.pendingMagazinePickup;
    this.closeSkillSlotPicker();
    if (!pick.taken) {
      this.player.equipMagazineToSlot(pick, slotIndex);
    }
  }

  closeSkillSlotPicker() {
    this.pendingMagazinePickup = null;
    this.hud.hideSlotPicker();
  }

  _requestPointerLock() {
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch (_) {}
    }
  }

  getCameraForwardYaw() {
    return Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
  }

  _onPlayerCombatEvent = (type, data) => {
    if (type === 'hit_dealt') {
      this.comboCount++;
      this.comboDmg += data.dmg || 0;
      this.comboTimer = 3.4;
      this.hud.updateCombo(this.comboCount, this.comboDmg);
      if (data.heavy) {
        this.fovPunch = Math.min(this.fovPunch, -5.5);
        this.gamepad.rumble(175, 0.60, 0.90);
      } else {
        this.gamepad.rumble(85, 0.35, 0.55);
      }
      // Co-op client reports hits on bots to Host authoritatively
      if (this.net.isClient() && data.target && data.target.teamId !== 'humans') {
        const dx = data.target.pos.x - this.player.pos.x;
        const dz = data.target.pos.z - this.player.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const kb = data.heavy ? 16 : 5;
        this.net.sendPlayerAction({
          kind: 'hit_bot',
          botId: data.target.id,
          dmg: data.dmg || 60,
          kbX: (dx / d) * kb,
          kbZ: (dz / d) * kb,
          ly: data.heavy ? 7 : 2,
          moveName: data.moveName || 'Vuruş',
        });
      }
    } else if (type === 'hit_taken') {
      this.hud.triggerHitFlash();
      if (data.heavy || (data.dmg || 0) >= 140) {
        this.fovPunch = Math.min(this.fovPunch, -4.0);
        this.gamepad.rumble(210, 0.70, 0.95);
      } else {
        this.gamepad.rumble(115, 0.45, 0.65);
      }
      if (data.attacker && this.player) {
        const dx = data.attacker.pos.x - this.player.pos.x;
        const dz = data.attacker.pos.z - this.player.pos.z;
        const worldAng = Math.atan2(dx, -dz);
        this.hud.triggerHitDirection(worldAng + this.camYaw);
      }
    } else if (type === 'perfect_parry') {
      this.hud.showAnnouncer('🛡️ MÜKEMMEL PARRY!', 'Rakip sersemledi — şimdi karşı saldırı yap!', '#22d3ee', 2000);
      this.hud.triggerImpactFlash('rgba(34, 211, 238, 0.36)');
      this.triggerSlowMo(0.24, 0.32);
      this.fovPunch = -7.5;
      this.gamepad.rumblePattern([
        { duration: 70, weak: 0.9, strong: 0.4, gap: 45 },
        { duration: 135, weak: 0.5, strong: 0.95 },
      ]);
    } else if (type === 'clash') {
      this.hud.showAnnouncer('⚡ ÇARPIŞMA! (CLASH)', 'Eşit öncelikli hamleler havada patladı!', '#38bdf8', 1800);
      this.hud.triggerImpactFlash('rgba(56, 189, 248, 0.30)');
      this.fovPunch = -6.0;
      this.gamepad.rumble(150, 0.85, 0.75);
    } else if (type === 'guard_break') {
      this.hud.showAnnouncer('💥 BLOK KIRILDI!', 'Rakip sersemledi — şimdi bitirici vur!', '#f87171', 2100);
      this.hud.triggerImpactFlash('rgba(248, 113, 113, 0.32)');
      this.fovPunch = -7.0;
      this.gamepad.rumble(220, 0.65, 1.0);
    } else if (type === 'sky_slam') {
      this.hud.showAnnouncer(`☄️ GÖKYÜZÜNDEN ÇAKIŞ x${data.mult.toFixed(1)}!`, `${data.move} ile yere krater açtın!`, '#fb923c', 2400);
      this.hud.triggerImpactFlash('rgba(251, 146, 60, 0.38)');
      this.triggerSlowMo(0.26, 0.34);
      this.fovPunch = -9.5;
      this.gamepad.rumble(280, 0.80, 1.0);
    } else if (type === 'heavy_slam') {
      this.fovPunch = data.isSuper ? -11.0 : -7.0;
      this.gamepad.rumble(data.isSuper ? 320 : 210, 0.75, 1.0);
      if (data.isSuper) {
        this.hud.triggerImpactFlash('rgba(250, 204, 21, 0.42)');
        this.triggerSlowMo(0.32, 0.28);
      }
    } else if (type === 'charged_blast') {
      this.fovPunch = data.isFull ? -9.0 : -4.5;
      this.gamepad.rumble(data.isFull ? 250 : 140, 0.65, 0.95);
      if (data.isFull) {
        this.hud.triggerImpactFlash('rgba(255, 77, 0, 0.36)');
        this.triggerSlowMo(0.20, 0.35);
      }
    } else if (type === 'wall_splat') {
      this.comboCount++;
      this.comboDmg += 65;
      this.comboTimer = 3.4;
      this.hud.updateCombo(this.comboCount, this.comboDmg);
      this.gamepad.rumble(140, 0.55, 0.80);
    }
  };

  _onKO = (victim, killer, reason) => {
    const involved = victim.teamId === 'humans' || killer?.teamId === 'humans';
    this.hud.pushKillFeed(victim.name, killer?.name || null, reason, involved);
    if (this.net.isHost() && this.remotePlayers.size > 0) {
      this.net.broadcastHostEvent({
        kind: 'ko', victimName: victim.name, killerName: killer?.name || null, reason, involved,
      });
    }

    if (killer?.isPlayer && !victim.isPlayer) {
      this.fovPunch = -10.5;
      this.killStreak++;
      this.killStreakTimer = 15.0;
      this.hud.triggerImpactFlash('rgba(250, 204, 21, 0.38)');
      this.triggerSlowMo(0.32, 0.28);
      this.gamepad.rumblePattern([
        { duration: 140, weak: 0.7, strong: 0.95, gap: 55 },
        { duration: 200, weak: 0.9, strong: 1.0 },
      ]);
      if (this.killStreak >= 2) {
        const streakTitles = {
          2: '🔥 2x ÇİFTE NAKAVT!',
          3: '⚡ 3x ÜÇLÜ YIKIM!',
          4: '☄️ 4x DURDURULAMAZ!',
        };
        const title = streakTitles[this.killStreak] || `👑 ${this.killStreak}x EFSANEVİ ŞAMPİYON!`;
        this.hud.showAnnouncer(title, `${victim.name} · ${reason || 'KO'} (+10% SÜPER!)`, '#fb923c', 2900);
        if (!killer.superstarActive) killer.superMeter = Math.min(100, killer.superMeter + 10);
        this.vfx.spawnConfetti(killer.pos, 26);
        this.audio.playStreakFanfare(this.killStreak);
      } else {
        this.hud.showAnnouncer(`💥 NAKAVT! (${killer.kos}. K.O.)`, `${victim.name} · ${reason || 'KO'} ile elendi!`, '#facc15', 2600);
      }
    }

    if (this.gameMode === 'playground' && victim.isPlayer) {
      // Respawn instantly in Playground mode!
      victim.alive = true;
      victim.hp = victim.maxHp;
      victim.root.visible = true;
      victim.pos.set(0, 6, -32);
      victim.iFrames = 2.0;
      return;
    }

    // Clients let the Host decide authoritative team Victory / Defeat
    if (this.net.isClient()) {
      if (victim.isPlayer) {
        const mate = [...this.remotePlayers.values()].find((m) => m.alive);
        if (mate) {
          this.spectateTarget = mate;
          this.hud.showAnnouncer('👁️ TAKIM ARKADAŞINI İZLİYORSUN', `${mate.name} hâlâ savaşıyor!`, '#38bdf8', 3500);
        }
      }
      return;
    }

    const alive = this.fighters.filter((f) => f.alive);
    const aliveHumans = alive.filter((f) => f.teamId === 'humans');
    const aliveBots = alive.filter((f) => f.teamId !== 'humans');

    if (alive.length <= 5 && this.mode === 'playing') {
      this.audio.setMusicMode('final');
      this.gamepad.setLightbarState('final');
      if (!this.finalRingAnnounced) {
        this.finalRingAnnounced = true;
        this.hud.showAnnouncer('🔥 SON 5 — FİNAL RİNG!', 'Şampiyonluk için herkes burada!', '#f43f5e', 3200);
        this.audio.playRingBell(3);
        this.gamepad.rumble(260, 0.6, 0.9);
      }
    }

    if (aliveBots.length === 0 && aliveHumans.length > 0) {
      if (this.net.isHost() && this.remotePlayers.size > 0) {
        this.net.broadcastHostEvent({ kind: 'match_end', victory: true, rank: 1 });
      }
      this._endMatch(true, 1);
    } else if (aliveHumans.length === 0) {
      const rank = aliveBots.length + 1;
      if (this.net.isHost() && this.remotePlayers.size > 0) {
        this.net.broadcastHostEvent({ kind: 'match_end', victory: false, rank });
      }
      this._endMatch(false, rank);
    } else if (victim.isPlayer && aliveHumans.length > 0) {
      this.spectateTarget = aliveHumans[0];
      this.hud.showAnnouncer('👁️ TAKIM ARKADAŞINI İZLİYORSUN', `${aliveHumans[0].name} hâlâ savaşıyor!`, '#38bdf8', 3500);
    }
  };

  _onHitStop = (duration, shakeAmt) => {
    this.hitStopTimer = Math.max(this.hitStopTimer, duration);
    this.camShake = Math.max(this.camShake, shakeAmt);
  };

  _endMatch(victory, rank) {
    if (this.mode === 'ended') return;
    this.mode = 'ended';
    this.hud.setTacMapOpen(false);
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (this.player) {
      this.career.matches = (this.career.matches || 0) + 1;
      if (victory) this.career.wins = (this.career.wins || 0) + 1;
      this.career.kos = (this.career.kos || 0) + this.player.kos;
      this.career.totalDmg = (this.career.totalDmg || 0) + Math.round(this.player.damageDealt);
      this.career.bestDmg = Math.max(this.career.bestDmg || 0, Math.round(this.player.damageDealt));
      this._saveCareer();
      if (victory) this.vfx.spawnConfetti(this.player.pos, 48);
    }
    if (victory) {
      this.audio.playVictory();
      this.gamepad.setLightbarState('win');
      this.gamepad.rumblePattern([
        { duration: 160, weak: 0.65, strong: 0.9, gap: 70 },
        { duration: 160, weak: 0.75, strong: 0.95, gap: 70 },
        { duration: 300, weak: 0.95, strong: 1.0 },
      ]);
    } else {
      this.gamepad.setLightbarState('final');
      this.gamepad.rumble(320, 0.6, 1.0);
    }
    this.audio.setMusicMode('lobby');
    this.hud.showEndScreen(victory, rank, this.fighters.length, this.player, this.matchElapsed, this.remotePlayers.size > 0);
  }

  // ===================== EVENT BINDINGS =====================

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('beforeunload', () => {
      if (this._hasDiskSaveApi && navigator.sendBeacon) {
        try {
          navigator.sendBeacon('/api/save', new Blob([JSON.stringify(this.career)], { type: 'application/json' }));
        } catch (_) {}
      }
    });

    // Start Rumbleverse OST automatically on first user gesture anywhere!
    const unlockAudio = () => {
      this.audio.init();
      if (this.audio.isUnlocked()) {
        window.removeEventListener('pointerdown', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
      }
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.mode === 'playing' && !this.paused) {
        this.hud.setPointerHint(!this.pointerLocked && !this.gamepad.connected);
      } else {
        this.hud.setPointerHint(false);
      }
    });

    // Lobby 360° character spin drag + in-game camera + cannon aim
    window.addEventListener('mousedown', (e) => {
      if (this.mode === 'menu' && e.target === this.canvas) {
        this.lobbyDragging = true;
        this.lobbyLastX = e.clientX;
      }
    });
    window.addEventListener('mouseup', (e) => {
      this.lobbyDragging = false;
      if (e.button === 0) {
        if (this.mode === 'playing' && !this.paused && this.player && this.mouseDown.left) {
          const heldMs = performance.now() - this.leftPressTime;
          const aimYaw = this.getCameraForwardYaw();
          if (this.leftCharging || this.player.state === 'charge_strike') {
            this.player.releaseChargeStrike(this.fighters, aimYaw);
          } else if (this.leftPressTime > 0 && heldMs < 350) {
            const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
            this.player.startBasicStrike(sprinting, this.fighters, aimYaw);
          }
        }
        this.mouseDown.left = false;
        this.leftCharging = false;
        this.leftPressTime = 0;
      }
      if (e.button === 2) this.mouseDown.right = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.mode === 'menu' && this.lobbyDragging) {
        this.lobbyYaw += (e.clientX - this.lobbyLastX) * 0.01;
        this.lobbyLastX = e.clientX;
        return;
      }
      if (this.mode === 'playing' && !this.paused && (this.pointerLocked || (e.buttons & 4))) {
        this.camYaw -= e.movementX * this.mouseSens;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + e.movementY * (this.mouseSens * 0.88), -0.22, 1.15);
      } else if (this.mode === 'cannon') {
        // Never yank aim south when moving the mouse over the bottom Fire Cannon UI panel!
        if (e.target && e.target.closest && e.target.closest('#cannon-overlay')) return;
        const nx = (e.clientX / window.innerWidth) * 2 - 1;
        const ny = (e.clientY / window.innerHeight) * 2 - 1;
        this.cannonAimX = THREE.MathUtils.clamp(nx * 520, -520, 520);
        this.cannonAimZ = THREE.MathUtils.clamp(ny * 520, -520, 520);
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.init();
      if (this.mode === 'cannon') {
        if (e.button === 0) this.firePlayerCannon();
        return;
      }
      if (this.mode !== 'playing' || this.paused) return;
      if (!this.pointerLocked) this._requestPointerLock();

      const aimYaw = this.getCameraForwardYaw();
      if (e.button === 0) {
        this.mouseDown.left = true;
        const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
        if (this.player && (!this.player.grounded || sprinting || this.player.state === 'attack')) {
          this.leftPressTime = 0;
          this.leftCharging = false;
          this.player.startBasicStrike(sprinting, this.fighters, aimYaw);
        } else {
          this.leftPressTime = performance.now();
          this.leftCharging = false;
        }
      } else if (e.button === 2) {
        this.mouseDown.right = true;
        this.player?.startViciousGrab(this.fighters, aimYaw);
      }
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.mode === 'playing' || this.mode === 'cannon') e.preventDefault();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat && ['Space', 'KeyQ', 'KeyE', 'KeyF', 'KeyG', 'KeyV'].includes(e.code)) return;
      this.keys.add(e.code);

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.hud.tacMapOpen) {
          this.hud.setTacMapOpen(false);
          return;
        }
        if (this.pendingMagazinePickup) {
          this.closeSkillSlotPicker();
          return;
        }
        if (this.mode === 'playing') {
          this.paused = !this.paused;
          this.hud.setPauseVisible(this.paused);
          if (this.paused && document.pointerLockElement) document.exitPointerLock?.();
        }
        return;
      }

      if (e.code === 'Tab' && this.mode === 'playing' && !this.paused) {
        e.preventDefault();
        if (this.pendingMagazinePickup) {
          this.closeSkillSlotPicker();
        } else {
          this.hud.setTacMapOpen(!this.hud.tacMapOpen);
          this.audio.playUIClick();
        }
        return;
      }

      if (this.mode === 'cannon') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.firePlayerCannon();
        }
        return;
      }

      if (this.mode !== 'playing' || this.paused || !this.player) return;

      // When Skill Magazine Slot Picker is open, Q / E immediately assigns the book to that slot!
      if (this.pendingMagazinePickup) {
        if (e.code === 'KeyQ' || e.code === 'Digit1') {
          this.confirmSkillSlot(0);
          return;
        }
        if (e.code === 'KeyE' || e.code === 'Digit2') {
          this.confirmSkillSlot(1);
          return;
        }
        if (e.code === 'KeyF' || e.code === 'Tab') {
          e.preventDefault();
          this.closeSkillSlotPicker();
          return;
        }
      }

      const aimYaw = this.getCameraForwardYaw();
      if (e.code === 'Space') {
        e.preventDefault();
        this.player.jump();
      } else if (e.code === 'KeyQ') {
        this.player.startSpecialMove(0, this.fighters, aimYaw);
      } else if (e.code === 'KeyE') {
        this.player.startSpecialMove(1, this.fighters, aimYaw);
      } else if (e.code === 'KeyV' || e.code === 'KeyX') {
        this.player.startDodge(this._getPlayerMoveVec());
      } else if (e.code === 'KeyG') {
        if (this.player.superMeter >= 100 && !this.player.superstarActive) {
          this.gamepad.rumblePattern([
            { duration: 130, weak: 0.6, strong: 0.85, gap: 35 },
            { duration: 240, weak: 0.9, strong: 1.0 },
          ]);
        }
        this.player.activateSuperstar();
      } else if (e.code === 'KeyR') {
        const proj = this.player.throwHeldWeapon(this.fighters, aimYaw);
        if (proj) this.projectiles.push(proj);
      } else if (e.code === 'KeyT') {
        this.player.startEmote();
      } else if (e.code === 'KeyF') {
        const pick = this.loot.findNearestPickup(this.player.pos, 3.8);
        if (pick) {
          if (pick.kind === 'magazine') {
            this.openSkillSlotPicker(pick);
          } else {
            this.player.pickupItem(pick);
          }
        }
      } else if (e.code === 'Digit1') {
        this.player.usePocket(0);
      } else if (e.code === 'Digit2') {
        this.player.usePocket(1);
      } else if (e.code === 'Digit3') {
        this.player.usePocket(2);
      } else if (e.code === 'Digit4') {
        this.player.usePocket(3);
      } else if (e.code === 'KeyM') {
        const on = this.audio.toggleMute();
        const mBtn = document.getElementById('btn-mute');
        if (mBtn) mBtn.textContent = on ? '🔊 SES AÇIK' : '🔇 SESSİZ';
        this._saveCareer();
      }
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    // Top Navigation Tabs (OYNA / DOLAP / HAREKETLER / AYARLAR)
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.init();
        this.audio.playUIClick();
        this.activeTab = tab.dataset.tab;
        document.querySelectorAll('.nav-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
        document.getElementById(`tab-${this.activeTab}`)?.classList.remove('hidden');
      });
    });

    document.getElementById('btn-mute')?.addEventListener('click', (e) => {
      this.audio.init();
      const on = this.audio.toggleMute();
      e.target.textContent = on ? '🔊 SES AÇIK' : '🔇 SESSİZ';
      this._saveCareer();
    });

    const fsBtn = document.getElementById('btn-fullscreen');
    const syncFsBtn = () => {
      if (!fsBtn) return;
      fsBtn.textContent = document.fullscreenElement ? '🗗 PENCERE' : '⛶ TAM EKRAN';
    };
    fsBtn?.addEventListener('click', () => {
      this.audio.init();
      this.audio.playUIClick();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });
    document.addEventListener('fullscreenchange', syncFsBtn);

    // Mode, Bot Count, Difficulty & Settings buttons (all auto-saved!)
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUIClick();
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.gameMode = btn.dataset.mode;
        this._saveCareer();
      });
    });
    document.querySelectorAll('.bot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUIClick();
        document.querySelectorAll('.bot-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedBotCount = parseInt(btn.dataset.bots, 10);
        this._saveCareer();
      });
    });
    document.querySelectorAll('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUIClick();
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.botDifficulty = btn.dataset.diff;
        this._saveCareer();
      });
    });
    document.querySelectorAll('.gfx-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUIClick();
        document.querySelectorAll('.gfx-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.setQuality(btn.dataset.gfx);
        this._saveCareer();
      });
    });
    document.querySelectorAll('.atmo-btn, .atmo-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this.audio.playUIClick();
        this.setTimeOfDay(btn.dataset.time);
      });
    });

    document.getElementById('slider-music')?.addEventListener('input', (e) => {
      this.audio.setMusicVolume(parseFloat(e.target.value));
      this._saveCareer();
    });
    document.getElementById('slider-sfx')?.addEventListener('input', (e) => {
      this.audio.setSfxVolume(parseFloat(e.target.value));
      this._saveCareer();
    });
    document.getElementById('slider-sens')?.addEventListener('input', (e) => {
      this.mouseSens = parseFloat(e.target.value);
      this._saveCareer();
    });

    // Local Custom Music File Picker (MP3 / OGG / WAV per phase!)
    document.querySelectorAll('.music-file-input').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        this.audio.init();
        const url = URL.createObjectURL(file);
        this.audio.setCustomTrack(inp.dataset.slot, url);
        const lbl = inp.parentElement;
        if (lbl) {
          lbl.classList.add('active');
          lbl.childNodes[0].textContent = `✅ ${file.name.slice(0, 14)}`;
        }
      });
    });

    document.getElementById('btn-play')?.addEventListener('click', () => this.startMatch());
    document.getElementById('btn-lobby-emote')?.addEventListener('click', () => {
      this.audio.init();
      this.lobbyFighter?.triggerLobbyEmote();
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => this.startMatch());
    document.getElementById('btn-back-menu')?.addEventListener('click', () => this.returnToLobby());
    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.paused = false;
      this.hud.setPauseVisible(false);
      this._requestPointerLock();
    });
    document.getElementById('btn-pause-menu')?.addEventListener('click', () => this.returnToLobby());
    document.getElementById('btn-fire-cannon')?.addEventListener('click', () => this.firePlayerCannon());
    document.getElementById('btn-slot-q')?.addEventListener('click', () => this.confirmSkillSlot(0));
    document.getElementById('btn-slot-e')?.addEventListener('click', () => this.confirmSkillSlot(1));
    document.getElementById('btn-slot-cancel')?.addEventListener('click', () => this.closeSkillSlotPicker());

    // Co-op Squad Lobby Controls + Synced Permanent Nickname!
    document.getElementById('squad-nick')?.addEventListener('input', (e) => {
      this._setNickname(e.target.value, e.target);
    });
    document.getElementById('settings-nick')?.addEventListener('input', (e) => {
      this._setNickname(e.target.value, e.target);
    });
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      this.audio.init();
      this.audio.playUIClick();
      this.net.createRoom(this._getMyNetProfile());
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      this.audio.init();
      this.audio.playUIClick();
      const inp = document.getElementById('squad-code-input');
      this.net.joinRoom(inp?.value || '', this._getMyNetProfile());
    });
    document.getElementById('btn-copy-code')?.addEventListener('click', () => {
      const code = this.net.getRoomCode();
      if (!code) return;
      navigator.clipboard?.writeText(code).catch(() => {});
      this.net.onStatus?.(`Oda kodu kopyalandı: ${code}`, 'ok');
    });
    document.getElementById('btn-leave-room')?.addEventListener('click', () => {
      this.audio.playUIClick();
      this.net.leaveRoom();
    });
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
      if (this.bloomPass) {
        this.bloomPass.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      }
    }
  }

  _getPlayerMoveVec() {
    const fwd = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    const move = new THREE.Vector3();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(fwd);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(fwd);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right);
    if (this.gamepad.connected && this.gamepad.leftStick.mag > 0) {
      move.addScaledVector(right, this.gamepad.leftStick.x);
      move.addScaledVector(fwd, -this.gamepad.leftStick.y);
    }
    if (move.lengthSq() > 1) move.normalize();
    return move;
  }

  _bindGamepadEvents() {
    const badge = document.getElementById('gamepad-badge');
    const renderBadge = (connected, label, rgb, hidReady) => {
      if (!badge) return;
      badge.classList.toggle('hidden', !connected);
      if (!connected) return;
      const [r, g, b] = rgb || this.gamepad.lightbarColor;
      const dotStyle = `background:rgb(${r},${g},${b});box-shadow:0 0 8px rgb(${r},${g},${b});`;
      const hidSuffix = !hidReady && this.gamepad.supportsWebHID() && this.gamepad.isPlayStation
        ? ' · 💡 LED BAĞLA'
        : '';
      badge.innerHTML = `<span class="gp-led-dot" style="${dotStyle}"></span>🎮 ${label.toUpperCase()}${hidSuffix}`;
      badge.title = hidReady
        ? 'PlayStation Kontrolcü & RGB LED Işık Çubuğu Aktif (Maç: Yeşil · Final Ring: Kırmızı · Zafer: Sarı)'
        : 'PlayStation RGB LED ışığını (Yeşil/Kırmızı/Sarı) etkinleştirmek için tıkla';
    };

    badge?.addEventListener('click', async () => {
      const ok = await this.gamepad.connectHID(true);
      if (ok) {
        this.gamepad.rumble(130, 0.4, 0.6);
        renderBadge(true, this.gamepad.controllerName, this.gamepad.lightbarColor, true);
      }
    });

    this.gamepad.onLightbarChange = (r, g, b, _state, hidReady) => {
      if (this.gamepad.connected) {
        renderBadge(true, this.gamepad.controllerName, [r, g, b], hidReady);
      }
    };

    this.gamepad.onConnectionChange = (connected, label) => {
      this.hud.setGamepadMode(connected);
      renderBadge(connected, label, this.gamepad.lightbarColor, this.gamepad.hidReady);
      if (connected) {
        this.gamepad.rumble(140, 0.35, 0.45);
        // Sync current lightbar state immediately
        if (this.mode === 'menu') this.gamepad.setLightbarState('lobby');
        else if (this.mode === 'playing' || this.mode === 'cannon') {
          this.gamepad.setLightbarState(this.finalRingAnnounced || (this.world?.ringPhaseIndex >= 3) ? 'final' : 'match');
        }
        if (this.mode === 'playing' || this.mode === 'cannon') {
          this.hud.showAnnouncer(`🎮 ${label.toUpperCase()} BAĞLANDI!`, 'Ekran tuşları PlayStation düzenine geçti · L1/R1 Özel · □ Vur · △ Kap', '#38bdf8', 3200);
        }
      } else if (this.mode === 'playing') {
        this.hud.showAnnouncer('🎮 KONTROLCÜ BAĞLANTISI KESİLDİ', 'Klavye ve fare ile devam edebilirsin', '#f59e0b', 2400);
      }
      if (this.mode === 'playing' && !this.paused) {
        this.hud.setPointerHint(!this.pointerLocked && !connected);
      }
    };
  }

  _pollGamepad(rawDt) {
    if (!this.gamepad.poll()) {
      this.gpSquareDown = false;
      this.gpSquareCharging = false;
      this.gpSquarePressTime = 0;
      return;
    }

    if (this.gamepad.anyButtonJustPressed()) {
      this.audio.init();
    }

    // 1. LOBBY MENU CONTROLS (Full Left-Stick / D-Pad UI Navigation + Right-Stick 360° Hero Spin!)
    if (this.mode === 'menu') {
      if (Math.abs(this.gamepad.rightStick.x) > 0.05) {
        this.lobbyYaw += this.gamepad.rightStick.x * 2.8 * rawDt;
      }
      const tabs = ['play', 'locker', 'moves', 'settings'];
      if (this.gamepad.justPressed(PS.L1) || this.gamepad.justPressed(PS.R1)) {
        const cur = Math.max(0, tabs.indexOf(this.activeTab));
        const dir = this.gamepad.justPressed(PS.R1) ? 1 : -1;
        const nextTab = tabs[(cur + dir + tabs.length) % tabs.length];
        document.querySelector(`.nav-tab[data-tab="${nextTab}"]`)?.click();
        this.gamepad.clearUIFocus();
      }
      const activePanel = document.getElementById(`tab-${this.activeTab}`);
      this.gamepad.navigateUI(activePanel, rawDt);

      if (this.gamepad.justPressed(PS.TRIANGLE)) {
        this.lobbyFighter?.triggerLobbyEmote();
        this.gamepad.rumble(80, 0.3, 0.35);
      }
      if (this.gamepad.justPressed(PS.CROSS)) {
        if (!this.gamepad.activateFocused() && this.activeTab === 'play') {
          this.startMatch();
        }
      }
      if (this.gamepad.justPressed(PS.CIRCLE) && this.activeTab !== 'play') {
        document.querySelector('.nav-tab[data-tab="play"]')?.click();
        this.gamepad.clearUIFocus();
      }
      return;
    }

    // 2. END SCREEN CONTROLS (Analog UI Nav + ✕ Confirm / ○ Lobby)
    if (this.mode === 'ended') {
      this.gamepad.navigateUI(document.getElementById('end-screen'), rawDt);
      if (this.gamepad.justPressed(PS.CROSS)) {
        if (!this.gamepad.activateFocused()) this.startMatch();
      } else if (this.gamepad.justPressed(PS.CIRCLE)) {
        this.returnToLobby();
      }
      return;
    }

    // 3. PAUSE MODAL CONTROLS (Analog UI Nav + ✕ Select / ○ or Options Resume)
    if (this.paused) {
      this.gamepad.navigateUI(document.getElementById('pause-modal'), rawDt);
      if (this.gamepad.justPressed(PS.OPTIONS) || this.gamepad.justPressed(PS.CIRCLE)) {
        this.paused = false;
        this.gamepad.clearUIFocus();
        this.hud.setPauseVisible(false);
      } else if (this.gamepad.justPressed(PS.CROSS)) {
        if (!this.gamepad.activateFocused()) {
          this.paused = false;
          this.gamepad.clearUIFocus();
          this.hud.setPauseVisible(false);
        }
      }
      return;
    }

    // 4. BATTLE BARGE CANNON AIMING
    if (this.mode === 'cannon') {
      const aimSpeed = 420 * rawDt;
      const sx = Math.abs(this.gamepad.leftStick.x) > Math.abs(this.gamepad.rightStick.x)
        ? this.gamepad.leftStick.x : this.gamepad.rightStick.x;
      const sy = Math.abs(this.gamepad.leftStick.y) > Math.abs(this.gamepad.rightStick.y)
        ? this.gamepad.leftStick.y : this.gamepad.rightStick.y;
      if (Math.abs(sx) > 0.01) this.cannonAimX += sx * aimSpeed;
      if (Math.abs(sy) > 0.01) this.cannonAimZ += sy * aimSpeed;
      if (this.gamepad.justPressed(PS.CROSS) || this.gamepad.justPressed(PS.R2)) {
        this.gamepad.rumble(240, 0.65, 0.95);
        this.firePlayerCannon();
      }
      return;
    }

    // 5. LIVE BATTLE ROYALE GAMEPLAY!
    if (this.mode !== 'playing' || !this.player || !this.player.alive) return;

    // Auto-sync controller LED lightbar: Green during match -> Red in Final Ring!
    if (this.world) {
      const isFinal = this.finalRingAnnounced || this.world.ringPhaseIndex >= 3;
      this.gamepad.setLightbarState(isFinal ? 'final' : 'match');
    }

    // Pause / Back
    if (this.gamepad.justPressed(PS.OPTIONS)) {
      if (this.hud.tacMapOpen) {
        this.hud.setTacMapOpen(false);
      } else if (this.pendingMagazinePickup) {
        this.closeSkillSlotPicker();
      } else {
        this.paused = true;
        this.hud.setPauseVisible(true);
        if (document.pointerLockElement) document.exitPointerLock?.();
      }
      return;
    }

    // Tactical Map (Share or Touchpad)
    if (this.gamepad.justPressed(PS.SHARE) || this.gamepad.justPressed(PS.TOUCHPAD)) {
      if (this.pendingMagazinePickup) {
        this.closeSkillSlotPicker();
      } else {
        this.hud.setTacMapOpen(!this.hud.tacMapOpen);
        this.audio.playUIClick();
      }
      return;
    }

    // Skill Magazine Slot Picker (L1 = Q Left Slot, R1 = E Right Slot, ○ = Cancel)
    if (this.pendingMagazinePickup) {
      if (this.gamepad.justPressed(PS.L1)) {
        this.confirmSkillSlot(0);
        return;
      }
      if (this.gamepad.justPressed(PS.R1)) {
        this.confirmSkillSlot(1);
        return;
      }
      if (this.gamepad.justPressed(PS.CIRCLE)) {
        this.closeSkillSlotPicker();
        return;
      }
    }

    // Right Stick 360° Smooth Camera (scales with user sensitivity)
    if (this.gamepad.rightStick.mag > 0) {
      const sensScale = this.mouseSens / 0.0028;
      this.camYaw -= this.gamepad.rightStick.x * 2.9 * sensScale * rawDt;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + this.gamepad.rightStick.y * 2.15 * sensScale * rawDt,
        -0.22,
        1.15
      );
    }

    const aimYaw = this.getCameraForwardYaw();
    const gpSprinting = this.gamepad.isDown(PS.R2) || this.gamepad.isDown(PS.L3) || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // ✕ (Cross): Jump (Hold = Wall Climb!)
    if (this.gamepad.justPressed(PS.CROSS)) {
      this.player.jump();
    }

    // ○ (Circle): Dodge / Air-Dodge (or close TacMap)
    if (this.gamepad.justPressed(PS.CIRCLE)) {
      if (this.hud.tacMapOpen) {
        this.hud.setTacMapOpen(false);
      } else {
        this.player.startDodge(this._getPlayerMoveVec());
      }
    }

    // □ (Square): 3-Hit Combo on tap, Hold >= 150ms = Charged Heavy Strike!
    if (this.gamepad.justPressed(PS.SQUARE)) {
      this.gpSquareDown = true;
      if (!this.player.grounded || gpSprinting || this.player.state === 'attack') {
        this.gpSquarePressTime = 0;
        this.gpSquareCharging = false;
        this.player.startBasicStrike(gpSprinting, this.fighters, aimYaw);
        this.gamepad.rumble(70, 0.25, 0.35);
      } else {
        this.gpSquarePressTime = performance.now();
        this.gpSquareCharging = false;
      }
    }
    if (
      this.gpSquareDown &&
      !this.gpSquareCharging &&
      this.gpSquarePressTime > 0 &&
      performance.now() - this.gpSquarePressTime >= 150
    ) {
      if (this.player.canAct() && this.player.grounded && this.player.state === 'idle') {
        this.player.startChargeStrike();
        this.gpSquareCharging = true;
        this.gamepad.rumble(90, 0.2, 0.3);
      }
    }
    if (this.gamepad.justReleased(PS.SQUARE) && this.gpSquareDown) {
      const heldMs = performance.now() - this.gpSquarePressTime;
      if (this.gpSquareCharging || this.player.state === 'charge_strike') {
        this.player.releaseChargeStrike(this.fighters, aimYaw);
        this.gamepad.rumble(180, 0.55, 0.85);
      } else if (this.gpSquarePressTime > 0 && heldMs < 350) {
        this.player.startBasicStrike(gpSprinting, this.fighters, aimYaw);
        this.gamepad.rumble(65, 0.22, 0.30);
      }
      this.gpSquareDown = false;
      this.gpSquareCharging = false;
      this.gpSquarePressTime = 0;
    }

    // △ (Triangle): Red Unblockable Vicious Grab / Suplex
    if (this.gamepad.justPressed(PS.TRIANGLE)) {
      this.player.startViciousGrab(this.fighters, aimYaw);
      this.gamepad.rumble(110, 0.35, 0.55);
    }

    // L1 + R1 together: Activate Superstar Mode!
    if (this.gamepad.justPressedL1R1()) {
      if (this.player.superMeter >= 100 && !this.player.superstarActive) {
        this.gamepad.rumblePattern([
          { duration: 130, weak: 0.6, strong: 0.85, gap: 35 },
          { duration: 240, weak: 0.9, strong: 1.0 },
        ]);
      }
      this.player.activateSuperstar();
    } else {
      // L1: Special Move 1 (Q Slot) | R1: Special Move 2 (E Slot)
      if (this.gamepad.justPressed(PS.L1)) {
        this.player.startSpecialMove(0, this.fighters, aimYaw);
        this.gamepad.rumble(120, 0.4, 0.6);
      }
      if (this.gamepad.justPressed(PS.R1)) {
        this.player.startSpecialMove(1, this.fighters, aimYaw);
        this.gamepad.rumble(120, 0.4, 0.6);
      }
    }

    // R3 or D-Pad Left: Pickup / Interact (F)
    if (this.gamepad.justPressed(PS.R3) || this.gamepad.justPressed(PS.DPAD_LEFT)) {
      const pick = this.loot.findNearestPickup(this.player.pos, 3.8);
      if (pick) {
        if (pick.kind === 'magazine') {
          this.openSkillSlotPicker(pick);
        } else {
          this.player.pickupItem(pick);
          this.gamepad.rumble(75, 0.25, 0.25);
        }
      }
    }

    // D-Pad Right: Throw Held Weapon (R)
    if (this.gamepad.justPressed(PS.DPAD_RIGHT)) {
      const proj = this.player.throwHeldWeapon(this.fighters, aimYaw);
      if (proj) {
        this.projectiles.push(proj);
        this.gamepad.rumble(110, 0.4, 0.5);
      }
    }

    // D-Pad Down: Use first non-empty Pocket item (Roasted Chicken, etc.)
    if (this.gamepad.justPressed(PS.DPAD_DOWN)) {
      const idx = this.player.pockets?.findIndex((p) => Boolean(p)) ?? -1;
      if (idx >= 0) {
        this.player.usePocket(idx);
        this.gamepad.rumble(80, 0.2, 0.25);
      }
    }

    // D-Pad Up: Superstar if ready, otherwise Champion Emote!
    if (this.gamepad.justPressed(PS.DPAD_UP)) {
      if (this.player.superMeter >= 100 && !this.player.superstarActive) {
        this.gamepad.rumblePattern([
          { duration: 130, weak: 0.6, strong: 0.85, gap: 35 },
          { duration: 240, weak: 0.9, strong: 1.0 },
        ]);
        this.player.activateSuperstar();
      } else {
        this.player.startEmote();
      }
    }
  }

  // ===================== MASTER LOOP =====================

  _loop = () => {
    requestAnimationFrame(this._loop);
    const rawDt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += rawDt;

    // Lightweight FPS tracker (updates every 0.4s)
    this._fpsFrames++;
    this._fpsTimer += rawDt;
    if (this._fpsTimer >= 0.4) {
      this.hud.updateFPS(this._fpsFrames / this._fpsTimer);
      this._fpsFrames = 0;
      this._fpsTimer = 0;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      this._renderScene();
      return;
    }

    // Poll PlayStation (DualSense / DualShock) & Standard Gamepad if connected
    this._pollGamepad(rawDt);

    // 1. LIVE 3D RUMBLEVERSE BATTLE BARGE SKY-PROW LOBBY!
    if (this.mode === 'menu') {
      this.world.update(rawDt, this.elapsed, true, null);
      this.vfx.update(rawDt);
      if (this.lobbyFighter) {
        const bargeY = this.world.bargeGroup ? this.world.bargeGroup.position.y : WORLD.BARGE_HEIGHT;
        this.lobbyFighter.pos.set(0, bargeY + 4.06, -17.0);
        if (!this.lobbyDragging) this.lobbyYaw += rawDt * 0.14;
        this.lobbyFighter.facingYaw = this.lobbyYaw;
        this.lobbyFighter.updateLobbyShowcase(rawDt);

        // Panoramic Hero Framing (smoothly pulls wider when 2-4 squad friends stand on Golden Pedestals!)
        const mateCount = this.lobbyMateFighters.size;
        let mIdx = 0;
        for (const mf of this.lobbyMateFighters.values()) {
          const sp = this.world.getLobbySquadSlotPos(mIdx++);
          mf.pos.set(sp.x, sp.y, sp.z);
          mf.facingYaw = this.lobbyYaw * 0.55 + (mIdx === 2 ? -0.22 : 0.22);
          mf.updateLobbyShowcase(rawDt);
        }
        const offsetX = this.activeTab === 'locker' ? -1.15 : (mateCount === 1 ? -1.2 : mateCount === 3 ? -1.1 : 0.0);
        const camZ = (this.activeTab === 'locker' ? -12.6 : -11.4) + mateCount * 1.15;
        const desiredCam = new THREE.Vector3(offsetX, bargeY + 6.45 + mateCount * 0.25, camZ);
        const desiredLook = new THREE.Vector3(offsetX * 0.85, bargeY + 4.72, -22.5);
        this.camera.position.lerp(desiredCam, Math.min(1, rawDt * 6));
        this.camera.lookAt(desiredLook);

        // Focus sun shadows crisply onto the Sky-Prow Lobby Hero!
        this.sunLight.position.set(16, bargeY + 28, -2);
        this.sunLight.target.position.set(0, bargeY + 4.5, -17.0);
        this.sunLight.target.updateMatrixWorld();
      }
      this._renderScene();
      return;
    }

    if (this.paused) {
      this._renderScene();
      return;
    }

    // Cinematic Bullet-Time Slow-Mo on KOs, Perfect Parries & Heavy Slams!
    let simDt = rawDt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      simDt = rawDt * this.slowMoScale;
      if (this.slowMoTimer <= 0) this.slowMoScale = 0.30;
    }
    if (this.killStreakTimer > 0) {
      this.killStreakTimer -= rawDt;
      if (this.killStreakTimer <= 0) this.killStreak = 0;
    }

    this.matchElapsed += simDt;
    const isPlayground = this.gameMode === 'playground';
    this.world.update(simDt, this.elapsed, isPlayground, this.player?.pos || null);
    this.loot.update(simDt, this.player?.pos || null);
    this.vfx.update(simDt);

    // 2. BATTLE BARGE CANNON AIMING OVER 1.36KM GRAPITAL CITY!
    if (this.mode === 'cannon') {
      const aimSpeed = 340 * rawDt;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.cannonAimZ -= aimSpeed;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.cannonAimZ += aimSpeed;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.cannonAimX -= aimSpeed;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.cannonAimX += aimSpeed;
      const dist = Math.hypot(this.cannonAimX, this.cannonAimZ);
      if (dist > WORLD.ISLAND_RADIUS - 135) {
        this.cannonAimX = (this.cannonAimX / dist) * (WORLD.ISLAND_RADIUS - 135);
        this.cannonAimZ = (this.cannonAimZ / dist) * (WORLD.ISLAND_RADIUS - 135);
      }

      const landY = this.world.getSurfaceHeightAt(this.cannonAimX, this.cannonAimZ);
      this.cannonReticle.position.set(this.cannonAimX, landY + 0.5, this.cannonAimZ);
      this.cannonReticle.rotation.y = this.elapsed * 2.2;

      // Show targeted district name live on the cannon bar!
      const targetDist = this.world.getDistrictAt(this.cannonAimX, this.cannonAimZ);
      const cdEl = document.getElementById('cannon-target-district');
      if (cdEl) {
        cdEl.textContent = `HEDEF BÖLGE: ${targetDist.name}`;
        cdEl.style.color = targetDist.color;
      }

      for (const bot of this.bots) {
        bot.update(rawDt, this.matchElapsed, this.fighters, this._getHumanFighters(), 0, this._onKO, this._onHitStop);
      }
      this._updateNetworkSync(rawDt);

      // Panoramic Battle Barge aiming view overlooking the massive island!
      const desiredCam = new THREE.Vector3(this.cannonAimX * 0.35, WORLD.BARGE_HEIGHT + 165, this.cannonAimZ * 0.35 + 240);
      this.camera.position.lerp(desiredCam, Math.min(1, rawDt * 4));
      this.camera.lookAt(this.cannonAimX * 0.72, landY + 12, this.cannonAimZ * 0.72);

      this.hud.update(this.player, this.fighters, this.world, this.loot, null, this.camYaw, isPlayground);
      this.hud.updateSquadHUD(this._getHumanFighters(), this.player);
      this._renderScene();
      return;
    }

    // 3. LIVE BATTLE ROYALE GAMEPLAY!
    if (this.player && this.player.alive && this.mode === 'playing') {
      const moveVec = this._getPlayerMoveVec();
      const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.gamepad.isDown(PS.R2) || this.gamepad.isDown(PS.L3);
      const blocking = this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.gamepad.isDown(PS.L2);
      const holdClimb = this.keys.has('Space') || this.gamepad.isDown(PS.CROSS);

      if (this.keys.has('KeyJ')) this.camYaw += 2.3 * rawDt;
      if (this.keys.has('KeyL')) this.camYaw -= 2.3 * rawDt;

      // Hold-to-Charge Left-Click Heavy Strike after 150ms hold!
      if (
        this.mouseDown.left &&
        !this.leftCharging &&
        this.leftPressTime > 0 &&
        performance.now() - this.leftPressTime >= 150
      ) {
        if (this.player.canAct() && this.player.grounded && this.player.state === 'idle') {
          this.player.startChargeStrike();
          this.leftCharging = true;
        }
      }

      this.player.setBlocking(blocking);
      this.player.update(simDt, moveVec, sprinting, holdClimb, this.fighters, this._onKO, this._onHitStop, this.player.pos);
      this.hud.updateScreenFX(this.player, sprinting);

      // Tick Combo Counter Decay
      if (this.comboTimer > 0) {
        this.comboTimer -= rawDt;
        if (this.comboTimer <= 0) {
          this.comboCount = 0;
          this.comboDmg = 0;
          this.hud.updateCombo(0, 0);
        }
      }

      // Live Golden Championship Supply Drop Director!
      if (this.matchElapsed >= this.nextSupplyDropAt) {
        this.nextSupplyDropAt = this.matchElapsed + 52;
        const rad = Math.min(this.world.nextRingRadius * 0.72, WORLD.ISLAND_RADIUS - 120);
        const a = Math.random() * Math.PI * 2;
        const sx = this.world.nextRingCenter.x + Math.cos(a) * Math.random() * rad;
        const sz = this.world.nextRingCenter.y + Math.sin(a) * Math.random() * rad;
        this.loot.spawnSupplyDrop(sx, sz);
        const dist = this.world.getDistrictAt(sx, sz);
        this.audio.playSupplyHorn();
        this.hud.showAnnouncer('📦 ALTIN HAVA YARDIMI İNİYOR!', `${dist.name} bölgesine Süper Ganimet Sandığı düşüyor!`, '#facc15', 3600);
      }

      // Soft-Lock Enemy Target Focus Tracker!
      this._updateTargetFocus();
    }

    // Run Bots with per-human Aggro Director + camera-frustum skinning culling!
    this._camFwd.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const humanList = this._getHumanFighters();
    if (!this.net.isClient()) {
      // Snapshot remote human HP so Host relays authoritative bot damage to Clients
      const prevRemoteHp = new Map();
      for (const [pid, rf] of this.remotePlayers.entries()) {
        prevRemoteHp.set(pid, rf.hp);
      }
      const aggroMap = new Map();
      for (const bot of this.bots) {
        const targetHuman = bot.update(simDt, this.matchElapsed, this.fighters, humanList, aggroMap, this._onKO, this._onHitStop, this._camFwd);
        if (targetHuman) aggroMap.set(targetHuman.id, (aggroMap.get(targetHuman.id) || 0) + 1);
      }
      if (this.net.isHost() && this.remotePlayers.size > 0) {
        for (const [pid, rf] of this.remotePlayers.entries()) {
          const prev = prevRemoteHp.get(pid);
          if (typeof prev === 'number' && rf.hp < prev) {
            const dmg = prev - rf.hp;
            rf.hp = prev; // Client owns its actual HP and replies via p_state
            this.net.broadcastHostEvent({
              kind: 'player_damaged', peerId: pid, dmg, moveName: rf.lastHitMoveName || 'Bot Vuruşu',
            });
          }
        }
      }
    }

    this._updateNetworkSync(simDt);
    this._updateProjectiles(simDt);

    // Follow-Player Crisp Sun Shadows
    const focusActor = this.player?.alive ? this.player : (this.spectateTarget?.alive ? this.spectateTarget : this.player);
    if (focusActor && this.sunLight) {
      const px = focusActor.pos.x, py = focusActor.pos.y, pz = focusActor.pos.z;
      this.sunLight.position.set(px + 68, py + 98, pz + 52);
      this.sunLight.target.position.set(px, py, pz);
      this.sunLight.target.updateMatrixWorld();
    }

    this._updateThirdPersonCamera(rawDt);

    // Auto-close Skill Magazine Slot Picker if player walked away or pickup was taken
    if (this.pendingMagazinePickup) {
      const p = this.pendingMagazinePickup;
      if (p.taken || !this.player?.alive || this.player.pos.distanceTo(p.pos) > 7.5) {
        this.closeSkillSlotPicker();
      }
    }

    const nearPick = this.player?.alive ? this.loot.findNearestPickup(this.player.pos, 3.8) : null;
    this.hud.update(this.player, this.fighters, this.world, this.loot, nearPick, this.camYaw, isPlayground);
    this.hud.updateSquadHUD(humanList, this.player);

    this._renderScene();
  };

  _updateNetworkSync(dt) {
    // Interpolate remote human teammates smoothly on both Host & Client
    for (const mate of this.remotePlayers.values()) {
      if (mate._pendingNetState) {
        mate.applyRemoteState(mate._pendingNetState, dt);
      }
    }
    // On Client, smoothly apply Host's bot snapshots
    if (this.net.isClient()) {
      for (const bf of this.botMap.values()) {
        if (bf._pendingNetState) {
          bf.applyRemoteState(bf._pendingNetState, dt);
        }
      }
      this.netSendTimer -= dt;
      if (this.netSendTimer <= 0 && this.player) {
        this.netSendTimer = 0.05; // 20Hz state uplink
        this.net.sendPlayerState({
          x: +this.player.pos.x.toFixed(2),
          y: +this.player.pos.y.toFixed(2),
          z: +this.player.pos.z.toFixed(2),
          yaw: +this.player.facingYaw.toFixed(2),
          hp: Math.round(this.player.hp),
          maxHp: this.player.maxHp,
          state: this.player.state,
          inBarge: this.player.inBarge,
          skydiving: this.player.skydiving,
          super: this.player.superstarActive,
          alive: this.player.alive,
          kos: this.player.kos,
          dmg: Math.round(this.player.damageDealt),
        });
      }
    } else if (this.net.isHost() && this.remotePlayers.size > 0) {
      this.snapSendTimer -= dt;
      if (this.snapSendTimer <= 0) {
        this.snapSendTimer = 0.067; // 15Hz world snapshot
        const humans = [];
        if (this.player) {
          humans.push({
            id: this.net.getMyPeerId(),
            x: +this.player.pos.x.toFixed(2),
            y: +this.player.pos.y.toFixed(2),
            z: +this.player.pos.z.toFixed(2),
            yaw: +this.player.facingYaw.toFixed(2),
            hp: Math.round(this.player.hp),
            maxHp: this.player.maxHp,
            state: this.player.state,
            inBarge: this.player.inBarge,
            skydiving: this.player.skydiving,
            super: this.player.superstarActive,
            alive: this.player.alive,
            kos: this.player.kos,
            dmg: Math.round(this.player.damageDealt),
          });
        }
        for (const [pid, rp] of this.remotePlayers.entries()) {
          humans.push({
            id: pid,
            x: +rp.pos.x.toFixed(2),
            y: +rp.pos.y.toFixed(2),
            z: +rp.pos.z.toFixed(2),
            yaw: +rp.facingYaw.toFixed(2),
            hp: Math.round(rp.hp),
            maxHp: rp.maxHp,
            state: rp.state,
            inBarge: rp.inBarge,
            skydiving: rp.skydiving,
            super: rp.superstarActive,
            alive: rp.alive,
            kos: rp.kos,
            dmg: Math.round(rp.damageDealt),
          });
        }
        const bots = [];
        let idx = 0;
        for (const bf of this.botMap.values()) {
          bots.push([
            idx++,
            +bf.pos.x.toFixed(1), +bf.pos.y.toFixed(1), +bf.pos.z.toFixed(1),
            +bf.facingYaw.toFixed(2), Math.round(bf.hp),
            bf.alive ? 1 : 0, bf.inBarge ? 1 : 0, bf.skydiving ? 1 : 0,
            bf.superstarActive ? 1 : 0, bf.state,
          ]);
        }
        this.net.broadcastWorldSnap({
          ring: {
            cx: +this.world.ringCenter.x.toFixed(1),
            cz: +this.world.ringCenter.y.toFixed(1),
            r: +this.world.ringRadius.toFixed(1),
            ncx: +this.world.nextRingCenter.x.toFixed(1),
            ncz: +this.world.nextRingCenter.y.toFixed(1),
            nr: +this.world.nextRingRadius.toFixed(1),
            pi: this.world.ringPhaseIndex,
            pt: +this.world.ringPhaseTimer.toFixed(1),
            sh: this.world.ringShrinking ? 1 : 0,
          },
          humans,
          bots,
        });
      }
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vel.y -= 16.0 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 13.0;
      p.mesh.rotation.y += dt * 9.0;

      let remove = p.age >= p.life;

      // Fighter collision check
      if (!remove) {
        for (const other of this.fighters) {
          if (other === p.owner || !other.alive || other.inBarge || other.skydiving || other.teamId === p.owner?.teamId) continue;
          const dx = other.pos.x - p.pos.x;
          const dz = other.pos.z - p.pos.z;
          const dy = Math.abs((other.pos.y + 1.0) - p.pos.y);
          if (dx * dx + dz * dz < 1.65 * 1.65 && dy < 1.8) {
            const dmg = p.def.damage * 1.25 * (p.owner?.damageMult || 1.0);
            const dir = new THREE.Vector3(p.vel.x, 0, p.vel.z).normalize();
            other.takeHit(
              p.owner,
              dmg,
              dir.multiplyScalar((p.def.knockback || 20) * 1.15),
              9.5,
              `${p.def.short} (Fırlatma)`,
              true,
              this._onKO,
              this._onHitStop,
              true
            );
            this.vfx.spawnHitSparks(p.pos, 0xfacc15, 18, 10);
            this.vfx.spawnCrateSplinters(p.pos, new THREE.Color(p.def.color).getHex());
            this.vfx.spawnFloatingText(other.pos, '🎯 FIRLATMA İSABETİ!', '#facc15', true);
            remove = true;
            break;
          }
        }
      }

      // Crate smash check
      if (!remove && this.loot.checkCrateHit(p.pos, 1.5, p.owner)) {
        this.vfx.spawnCrateSplinters(p.pos, new THREE.Color(p.def.color).getHex());
        remove = true;
      }

      // Ground / building roof impact check
      if (!remove) {
        const surfY = this.world.getSurfaceHeightAt(p.pos.x, p.pos.z);
        if (p.pos.y <= surfY + 0.25) {
          this.vfx.spawnHitSparks(p.pos, 0xe2e8f0, 8, 5);
          this.vfx.spawnCrateSplinters(p.pos, new THREE.Color(p.def.color).getHex());
          if (p.owner?.isPlayer) this.audio.playChairClang();
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  _updateTargetFocus() {
    const p = this.player;
    if (!p || !p.alive || p.skydiving) {
      if (this.lockedTarget?.lockRing) this.lockedTarget.lockRing.visible = false;
      this.lockedTarget = null;
      this.hud.updateTargetBar(null);
      return;
    }
    const camFwdX = -Math.sin(this.camYaw);
    const camFwdZ = -Math.cos(this.camYaw);
    let best = null;
    let bestScore = Infinity;
    for (const f of this.fighters) {
      if (f === p || !f.alive || f.inBarge || f.skydiving || f.teamId === p.teamId) {
        if (f.lockRing) f.lockRing.visible = false;
        continue;
      }
      const dx = f.pos.x - p.pos.x;
      const dz = f.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 22 || Math.abs(f.pos.y - p.pos.y) > 8) {
        if (f.lockRing) f.lockRing.visible = false;
        continue;
      }
      const dot = d > 0.1 ? (dx * camFwdX + dz * camFwdZ) / d : 1;
      if (dot < 0.15 && d > 5.5) {
        if (f.lockRing) f.lockRing.visible = false;
        continue;
      }
      const score = d * (1.35 - dot * 0.5);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    if (this.lockedTarget && this.lockedTarget !== best && this.lockedTarget.lockRing) {
      this.lockedTarget.lockRing.visible = false;
    }
    this.lockedTarget = best;
    if (best?.lockRing) {
      best.lockRing.visible = true;
      best.lockRing.rotation.y += 0.04;
    }
    this.hud.updateTargetBar(best);
  }

  _updateThirdPersonCamera(dt) {
    const target = this.player?.alive ? this.player : (this.spectateTarget?.alive ? this.spectateTarget : this.player);
    if (!target) return;

    // Dynamic AAA FOV Juice (sprinting, skydiving, heavy slam punch!)
    const speed = Math.hypot(target.vel.x, target.vel.z);
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const baseFov = target.skydiving ? 74 : (sprinting && speed > 12 ? 66.5 : 60);
    this.fovPunch = THREE.MathUtils.lerp(this.fovPunch, 0, Math.min(1, dt * 11));
    const targetFov = THREE.MathUtils.clamp(baseFov + this.fovPunch, 48, 78);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 9));
      this.camera.updateProjectionMatrix();
    }

    this._camFocus.set(target.pos.x, target.pos.y + (target.skydiving ? 0.5 : 1.72), target.pos.z);
    const dist = target.skydiving ? 12.5 : this.camDist;

    const horiz = Math.cos(this.camPitch) * dist;
    const vert = Math.sin(this.camPitch) * dist;
    this._camDesired.set(
      this._camFocus.x + Math.sin(this.camYaw) * horiz,
      this._camFocus.y + vert,
      this._camFocus.z + Math.cos(this.camYaw) * horiz
    );

    const clipped = target.skydiving ? this._camDesired : this.world.clipCamera(this._camFocus, this._camDesired);
    this.camCurrentPos.lerp(clipped, Math.min(1, dt * 14));
    this.camCurrentLook.lerp(this._camFocus, Math.min(1, dt * 16));

    let sx = 0, sy = 0;
    if (this.camShake > 0.01) {
      sx = (Math.random() - 0.5) * this.camShake * 0.85;
      sy = (Math.random() - 0.5) * this.camShake * 0.85;
      this.camShake = Math.max(0, this.camShake - dt * 3.8);
    }

    this.camera.position.set(this.camCurrentPos.x + sx, this.camCurrentPos.y + sy, this.camCurrentPos.z);
    this.camera.lookAt(this.camCurrentLook);
  }

  _renderScene() {
    if (this.useComposer && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__rumbleGame = new RumbleverseGame();
});
