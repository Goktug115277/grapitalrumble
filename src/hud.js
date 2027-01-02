// Authentic Rumbleverse Lobby, Locker (Dolap), Move Guide, Broadcast HUD,
// Compass + District Banner, 1.36km Full-Island Radar Minimap & Rumbler Report

import { PERKS, WORLD, DISTRICTS, SPECIAL_MOVE_LIST, RANK_TIERS } from './config.js';

export class HUDManager {
  constructor() {
    this.el = {
      loading: document.getElementById('loading-screen'),
      loadBar: document.getElementById('load-bar-fill'),
      loadText: document.getElementById('load-text'),

      lobby: document.getElementById('rv-lobby'),
      hud: document.getElementById('hud'),
      cannonOverlay: document.getElementById('cannon-overlay'),
      ringWarning: document.getElementById('ring-warning'),
      ringCountdown: document.getElementById('ring-countdown'),
      interactPrompt: document.getElementById('interact-prompt'),
      chargeBarWrap: document.getElementById('charge-bar-wrap'),
      chargeBarLabel: document.getElementById('charge-bar-label'),
      chargeBarFill: document.getElementById('charge-bar-fill'),
      pointerHint: document.getElementById('pointer-hint'),
      districtBanner: document.getElementById('district-banner'),
      compassDir: document.getElementById('compass-dir'),
      compassDistrict: document.getElementById('compass-district'),

      hpFill: document.getElementById('hp-fill'),
      hpText: document.getElementById('hp-text'),
      stamFill: document.getElementById('stam-fill'),
      superFill: document.getElementById('super-fill'),
      superText: document.getElementById('super-text'),
      superBtnHint: document.getElementById('super-hint'),
      podsRow: document.getElementById('pods-row'),
      podsSummary: document.getElementById('pods-summary'),
      perksRow: document.getElementById('perks-row'),

      specQCard: document.getElementById('spec-q-card'),
      specQName: document.getElementById('spec-q-name'),
      specQTag: document.getElementById('spec-q-tag'),
      specECard: document.getElementById('spec-e-card'),
      specEName: document.getElementById('spec-e-name'),
      specETag: document.getElementById('spec-e-tag'),
      grabCdBadge: document.getElementById('grab-cd-badge'),
      weaponBadge: document.getElementById('weapon-badge'),
      pocketsRow: document.getElementById('pockets-row'),

      slotPicker: document.getElementById('slot-picker'),
      spNewBadge: document.getElementById('sp-new-badge'),
      spNewName: document.getElementById('sp-new-name'),
      spNewDesc: document.getElementById('sp-new-desc'),
      spNewStats: document.getElementById('sp-new-stats'),
      spCurQ: document.getElementById('sp-cur-q'),
      spCurE: document.getElementById('sp-cur-e'),

      aliveCount: document.getElementById('alive-count'),
      koCount: document.getElementById('ko-count'),
      dmgCount: document.getElementById('dmg-count'),
      ringStatus: document.getElementById('ring-status'),
      killFeed: document.getElementById('kill-feed'),
      squadHud: document.getElementById('squad-hud'),
      minimap: document.getElementById('minimap-canvas'),
      tacMapOverlay: document.getElementById('tac-map-overlay'),
      tacMapCanvas: document.getElementById('tacmap-canvas'),

      fxVignette: document.getElementById('fx-vignette'),
      fxSuperstar: document.getElementById('fx-superstar'),
      fxSpeedlines: document.getElementById('fx-speedlines'),
      fxImpactFlash: document.getElementById('fx-impact-flash'),
      fxHitDir: document.getElementById('fx-hit-dir'),
      fpsBadge: document.getElementById('fps-badge'),
      lobbyRankBadge: document.getElementById('lobby-rank-badge'),
      announcerBanner: document.getElementById('announcer-banner'),
      announcerTitle: document.getElementById('announcer-title'),
      announcerSub: document.getElementById('announcer-sub'),
      targetFocus: document.getElementById('target-focus'),
      tfName: document.getElementById('tf-name'),
      tfHpNum: document.getElementById('tf-hp-num'),
      tfHpFill: document.getElementById('tf-hp-fill'),
      comboWidget: document.getElementById('combo-widget'),
      comboCount: document.getElementById('combo-count'),
      comboDmg: document.getElementById('combo-dmg'),
      careerStats: document.getElementById('career-stats'),

      pauseModal: document.getElementById('pause-modal'),
      endScreen: document.getElementById('end-screen'),
      endBanner: document.getElementById('end-banner'),
      endSub: document.getElementById('end-sub'),
      endRank: document.getElementById('end-rank'),
      endKOs: document.getElementById('end-kos'),
      endDmg: document.getElementById('end-dmg'),
      endPods: document.getElementById('end-pods'),
      endTime: document.getElementById('end-time'),
    };

    this.mmCtx = this.el.minimap ? this.el.minimap.getContext('2d') : null;
    this.tmCtx = this.el.tacMapCanvas ? this.el.tacMapCanvas.getContext('2d') : null;
    this.tacMapOpen = false;
    this.feedItems = [];
    this.lastDistrictId = '';
    this.districtBannerTimeout = null;
    this.announcerTimeout = null;
    this.hitFlashTimeout = null;
    this.impactFlashTimeout = null;
    this.hitDirTimeout = null;

    // Performance caches: zero redundant DOM mutations + offscreen static map cache!
    this._cache = {};
    this._staticMapCache = new Map(); // size -> offscreen Canvas
    this._lastMapDrawMs = 0;
    this._lastFeedRenderMs = 0;
    this.gamepadMode = false;
    this._populateMoveGuide();
  }

  _setHTML(key, el, html) {
    if (!el || this._cache[key] === html) return;
    this._cache[key] = html;
    el.innerHTML = html;
  }

  _setText(key, el, text) {
    if (!el || this._cache[key] === text) return;
    this._cache[key] = text;
    el.textContent = text;
  }

  updateCareerBadge(stats) {
    if (!stats) return;
    if (this.el.careerStats) {
      this.el.careerStats.textContent = `🏆 ${stats.wins || 0} Galibiyet · 🎮 ${stats.matches || 0} Maç · ⚡ ${stats.kos || 0} K.O. · 💥 En İyi: ${Math.round(stats.bestDmg || 0)}`;
    }
    if (this.el.lobbyRankBadge) {
      const score = (stats.wins || 0) * 5 + (stats.kos || 0) + Math.floor((stats.matches || 0) * 0.5);
      let tier = RANK_TIERS[0];
      for (const t of RANK_TIERS) {
        if (score >= t.minScore) tier = t;
      }
      this.el.lobbyRankBadge.textContent = tier.title;
      this.el.lobbyRankBadge.style.color = tier.color;
      this.el.lobbyRankBadge.style.borderColor = tier.color;
    }
  }

  triggerImpactFlash(color = 'rgba(250, 204, 21, 0.34)') {
    const el = this.el.fxImpactFlash;
    if (!el) return;
    el.style.background = `radial-gradient(circle at 50% 50%, ${color} 0%, transparent 72%)`;
    el.style.opacity = '1';
    clearTimeout(this.impactFlashTimeout);
    this.impactFlashTimeout = setTimeout(() => {
      if (this.el.fxImpactFlash) this.el.fxImpactFlash.style.opacity = '0';
    }, 150);
  }

  triggerHitDirection(angleRad) {
    const el = this.el.fxHitDir;
    if (!el) return;
    const deg = (angleRad * 180) / Math.PI;
    el.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
    el.style.opacity = '1';
    clearTimeout(this.hitDirTimeout);
    this.hitDirTimeout = setTimeout(() => {
      if (this.el.fxHitDir) this.el.fxHitDir.style.opacity = '0';
    }, 620);
  }

  updateFPS(fps) {
    if (!this.el.fpsBadge) return;
    this._setText('fps', this.el.fpsBadge, `${Math.round(fps)} FPS`);
  }

  updateSquadHUD(humanFighters, localPlayer) {
    const el = this.el.squadHud;
    if (!el) return;
    const mates = (humanFighters || []).filter((f) => f && f !== localPlayer);
    if (mates.length === 0) {
      el.classList.add('hidden');
      this._cache.squadHud = '';
      return;
    }
    el.classList.remove('hidden');
    const html = mates.map((m) => {
      const pct = m.alive ? Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100)) : 0;
      const statusTxt = m.alive ? `${Math.ceil(m.hp)} / ${m.maxHp}` : 'ELENDİ';
      return `<div class="sqh-row ${m.alive ? '' : 'dead'}">
        <div class="sqh-top"><span class="sqh-name">🛡️ ${m.name}</span><span class="sqh-hp">${statusTxt}</span></div>
        <div class="sqh-bar"><div class="sqh-fill" style="width:${pct.toFixed(1)}%"></div></div>
      </div>`;
    }).join('');
    this._setHTML('squadHud', el, html);
  }

  showAnnouncer(title, subtitle = '', accentColor = '#facc15', durationMs = 2600) {
    if (!this.el.announcerBanner) return;
    if (this.el.announcerTitle) {
      this.el.announcerTitle.textContent = title;
      this.el.announcerTitle.style.color = accentColor;
    }
    if (this.el.announcerSub) this.el.announcerSub.textContent = subtitle;
    this.el.announcerBanner.style.borderColor = accentColor;
    this.el.announcerBanner.classList.remove('hidden');
    // Retrigger pop animation smoothly
    this.el.announcerBanner.style.animation = 'none';
    void this.el.announcerBanner.offsetWidth;
    this.el.announcerBanner.style.animation = '';
    clearTimeout(this.announcerTimeout);
    this.announcerTimeout = setTimeout(() => {
      this.el.announcerBanner?.classList.add('hidden');
    }, durationMs);
  }

  triggerHitFlash() {
    if (!this.el.fxVignette) return;
    this.el.fxVignette.style.opacity = '0.92';
    clearTimeout(this.hitFlashTimeout);
    this.hitFlashTimeout = setTimeout(() => {
      if (this.el.fxVignette) this.el.fxVignette.style.opacity = '';
    }, 180);
  }

  updateScreenFX(player, isSprinting) {
    if (!player) return;
    const lowHp = player.alive && !player.inBarge && player.hp / player.maxHp < 0.28;
    this.el.fxVignette?.classList.toggle('low-hp', lowHp);
    this.el.fxSuperstar?.classList.toggle('active', Boolean(player.alive && player.superstarActive));
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const fast = player.alive && !player.inBarge && (
      player.skydiving ||
      (isSprinting && speed > 13.5) ||
      (player.state === 'attack' && (player.currentMove?.isAirSlam || player.currentMove?.anim === 'spear_lunge'))
    );
    this.el.fxSpeedlines?.classList.toggle('active', Boolean(fast));
  }

  updateCombo(count, totalDmg) {
    if (!this.el.comboWidget) return;
    if (count >= 2) {
      this.el.comboWidget.classList.remove('hidden');
      if (this.el.comboCount) this.el.comboCount.textContent = `${count}x`;
      if (this.el.comboDmg) this.el.comboDmg.textContent = `+${Math.round(totalDmg)} HASAR`;
      const scale = Math.min(1.25, 1.0 + count * 0.04);
      this.el.comboWidget.style.transform = `translateY(-50%) skewX(-10deg) scale(${scale.toFixed(2)})`;
    } else {
      this.el.comboWidget.classList.add('hidden');
    }
  }

  updateTargetBar(enemy) {
    if (!this.el.targetFocus) return;
    if (!enemy || !enemy.alive) {
      this.el.targetFocus.classList.add('hidden');
      return;
    }
    this.el.targetFocus.classList.remove('hidden');
    if (this.el.tfName) {
      this.el.tfName.textContent = enemy.superstarActive ? `★ ${enemy.name} ★` : enemy.name;
      this.el.tfName.style.color = enemy.superstarActive ? '#fde047' : '#fda4af';
    }
    if (this.el.tfHpNum) this.el.tfHpNum.textContent = `${Math.ceil(enemy.hp)} / ${enemy.maxHp}`;
    if (this.el.tfHpFill) {
      const pct = Math.max(0, Math.min(100, (enemy.hp / enemy.maxHp) * 100));
      this.el.tfHpFill.style.width = `${pct}%`;
    }
  }

  setTacMapOpen(open) {
    this.tacMapOpen = Boolean(open);
    if (this.el.tacMapOverlay) {
      this.el.tacMapOverlay.classList.toggle('hidden', !this.tacMapOpen);
    }
  }

  _populateMoveGuide() {
    const grid = document.getElementById('moves-guide-grid');
    if (!grid) return;
    grid.innerHTML = SPECIAL_MOVE_LIST.map((m) => `
      <div class="mg-card rarity-${m.rarity}">
        <div class="mg-top">
          <span class="mg-name">${m.trName}</span>
          <span class="mg-type ${m.type}">${m.type === 'vicious' ? 'BLOK KIRICI' : 'ÖZEL VURUŞ'}</span>
        </div>
        <div class="mg-desc">${m.desc}</div>
        <div class="mg-stats">Hasar: <b>${m.damage}</b> · Enerji: <b>${m.staminaCost}</b> · Öncelik: <b>${m.priority}</b></div>
      </div>
    `).join('');
  }

  setLoading(pct, label) {
    if (this.el.loadBar) this.el.loadBar.style.width = `${pct}%`;
    if (this.el.loadText) this.el.loadText.textContent = `${label} (${pct}%)`;
  }

  setGamepadMode(active) {
    const on = Boolean(active);
    if (this.gamepadMode === on) return;
    this.gamepadMode = on;
    // Force dirty-checked HUD slots to re-render with PS / Keyboard labels!
    this._cache.pockKey = '';
    this._cache.grabCd = '';
    this._cache.wpn = '';
    this._cache.interactPrompt = '';

    const setElText = (sel, txt) => {
      const el = document.querySelector(sel);
      if (el) el.textContent = txt;
    };
    setElText('#spec-q-card .keycap', on ? 'L1' : 'Q');
    setElText('#spec-e-card .keycap', on ? 'R1' : 'E');
    setElText('#btn-slot-q .keycap', on ? 'L1' : 'Q');
    setElText('#btn-slot-e .keycap', on ? 'R1' : 'E');
    setElText('#btn-slot-cancel', on ? 'İptal [○]' : 'İptal [ESC]');
    const spFoot = document.querySelector('#slot-picker .sp-footer span');
    if (spFoot) {
      spFoot.innerHTML = on
        ? '<b>L1</b> veya <b>R1</b> tuşuna bas — eski kitap yere düşer'
        : '<b>Q</b> veya <b>E</b> tuşuna bas — eski kitap yere düşer';
    }
    const cannonDesc = document.querySelector('#cannon-overlay .cannon-desc');
    if (cannonDesc) {
      cannonDesc.innerHTML = on
        ? '<b>Sol / Sağ Analog</b> ile istediğin bölgeye nişan al — <b>✕ veya R2</b> ile ateşle!'
        : 'Fare veya <b>WASD</b> ile istediğin bölgeye nişan al — <b>SOL TIK / SPACE</b> ile ateşle!';
    }
    setElText('#btn-fire-cannon', on ? '🔥 TOPU ATEŞLE! [✕]' : '🔥 TOPU ATEŞLE!');
    setElText('#btn-play', on ? '🔥 MAÇA GİR [✕]' : '🔥 MAÇA GİR (OYNA)');
    setElText('#btn-lobby-emote', on ? '💪 POZ VER [△]' : '💪 POZ VER');
    setElText('#btn-resume', on ? '▶ DEVAM ET [✕]' : '▶ DEVAM ET');
    setElText('#btn-rematch', on ? '🔥 YENİ MAÇ BAŞLAT [✕]' : '🔥 YENİ MAÇ BAŞLAT');
    setElText('#btn-back-menu', on ? '🏠 LOBİYE DÖN [○]' : '🏠 LOBİYE DÖN');
    const dragHints = document.querySelectorAll('.pl-drag-hint');
    dragHints.forEach((h) => {
      h.textContent = on
        ? '🎮 Sol Analog: Menüde Gez · ✕ Seç · L1/R1 Sekme · Sağ Analog: Karakteri 360° Döndür'
        : '🖱️ Karakteri 360° döndürmek için ekrana sürükle';
    });
    const tacHint = document.querySelector('#tac-map-overlay .tac-map-head span:last-child');
    if (tacHint) {
      tacHint.innerHTML = on
        ? 'Kapatmak için <b>Touchpad</b> veya <b>○</b>'
        : 'Kapatmak için <b>TAB</b> veya <b>ESC</b>';
    }
  }

  hideLoading() {
    this.el.loading?.classList.add('hidden');
  }

  showSlotPicker(moveDef, currentSpecials) {
    if (!this.el.slotPicker || !moveDef) return;
    if (this.el.spNewName) {
      this.el.spNewName.textContent = moveDef.trName;
      this.el.spNewName.style.color = moveDef.color;
    }
    if (this.el.spNewBadge) {
      this.el.spNewBadge.textContent = moveDef.type === 'vicious' ? 'BLOK KIRICI' : 'ÖZEL VURUŞ';
      this.el.spNewBadge.style.background = moveDef.color;
      this.el.spNewBadge.style.color = moveDef.type === 'vicious' ? '#fff' : '#090f1d';
    }
    if (this.el.spNewDesc) this.el.spNewDesc.textContent = moveDef.desc;
    if (this.el.spNewStats) {
      this.el.spNewStats.textContent = `Hasar: ${moveDef.damage} · Enerji: ${moveDef.staminaCost} · Öncelik: ${moveDef.priority}`;
    }
    if (this.el.spCurQ) {
      const m0 = currentSpecials?.[0];
      this.el.spCurQ.textContent = m0 ? `Değiştir: ${m0.trName}` : 'BOŞ SLOT (Ekle)';
      this.el.spCurQ.style.color = m0 ? '#fbbf24' : '#4ade80';
    }
    if (this.el.spCurE) {
      const m1 = currentSpecials?.[1];
      this.el.spCurE.textContent = m1 ? `Değiştir: ${m1.trName}` : 'BOŞ SLOT (Ekle)';
      this.el.spCurE.style.color = m1 ? '#fbbf24' : '#4ade80';
    }
    this.el.slotPicker.classList.remove('hidden');
  }

  hideSlotPicker() {
    this.el.slotPicker?.classList.add('hidden');
  }

  showLobby() {
    this.hideSlotPicker();
    this.setTacMapOpen(false);
    this.updateCombo(0, 0);
    this.updateTargetBar(null);
    this.el.fxVignette?.classList.remove('low-hp');
    this.el.fxSuperstar?.classList.remove('active');
    this.el.fxSpeedlines?.classList.remove('active');
    this.el.lobby?.classList.remove('hidden');
    this.el.hud?.classList.add('hidden');
    this.el.cannonOverlay?.classList.add('hidden');
    this.el.endScreen?.classList.add('hidden');
    this.el.pauseModal?.classList.add('hidden');
  }

  showGameplay(inCannon = false) {
    this.el.lobby?.classList.add('hidden');
    this.el.endScreen?.classList.add('hidden');
    this.el.pauseModal?.classList.add('hidden');
    this.el.hud?.classList.remove('hidden');
    this.setCannonMode(inCannon);
  }

  setCannonMode(active) {
    if (!this.el.cannonOverlay) return;
    if (active) {
      this.el.cannonOverlay.classList.remove('hidden');
      this.el.hud?.classList.add('cannon-mode');
    } else {
      this.el.cannonOverlay.classList.add('hidden');
      this.el.hud?.classList.remove('cannon-mode');
    }
  }

  setPointerHint(show) {
    if (!this.el.pointerHint) return;
    if (show) this.el.pointerHint.classList.remove('hidden');
    else this.el.pointerHint.classList.add('hidden');
  }

  setPauseVisible(show) {
    if (!this.el.pauseModal) return;
    if (show) this.el.pauseModal.classList.remove('hidden');
    else this.el.pauseModal.classList.add('hidden');
  }

  pushKillFeed(victimName, killerName, reason, isPlayerInvolved) {
    const text = killerName
      ? `<b>${killerName}</b> ⚡ ${reason || 'KO'} → <b>${victimName}</b>`
      : `<b>${victimName}</b> 💀 ${reason || 'Elendi'}`;
    this.feedItems.unshift({ text, isPlayerInvolved, time: performance.now() });
    if (this.feedItems.length > 5) this.feedItems.pop();
    this._renderKillFeed(true);
  }

  _renderKillFeed(force = false) {
    if (!this.el.killFeed) return;
    const now = performance.now();
    if (!force && now - this._lastFeedRenderMs < 350) return;
    this._lastFeedRenderMs = now;
    this.feedItems = this.feedItems.filter((it) => now - it.time < 9500);
    const html = this.feedItems
      .map((it) => `<div class="kf-item ${it.isPlayerInvolved ? 'kf-player' : ''}">${it.text}</div>`)
      .join('');
    this._setHTML('killFeed', this.el.killFeed, html);
  }

  showEndScreen(victory, rank, totalFighters, player, matchDurationSec = 0, isTeam = false) {
    this.el.cannonOverlay?.classList.add('hidden');
    this.el.ringWarning?.classList.add('hidden');
    this.el.endScreen?.classList.remove('hidden');

    if (this.el.endBanner) {
      this.el.endBanner.textContent = victory
        ? (isTeam ? '🏆 TAKIM ŞAMPİYONU!' : '🏆 ŞAMPİYON ROYALE!')
        : (isTeam ? '💥 TAKIM ELENDİ!' : '💥 NAKAVT OLDUN!');
      this.el.endBanner.className = victory ? 'end-banner victory' : 'end-banner defeat';
    }
    if (this.el.endSub) {
      this.el.endSub.textContent = victory
        ? 'Grapital City\'nin yeni şampiyonu sensin!'
        : `${player.lastAttacker ? player.lastAttacker.name + ' tarafından elendin' : 'Rumble mücadelesi sona erdi'}`;
    }
    if (this.el.endRank) this.el.endRank.textContent = `#${rank} / ${totalFighters}`;
    if (this.el.endKOs) this.el.endKOs.textContent = String(player.kos);
    if (this.el.endDmg) this.el.endDmg.textContent = String(Math.round(player.damageDealt));
    if (this.el.endPods) this.el.endPods.textContent = `${player.pods.length} / 10`;
    if (this.el.endTime) {
      const m = Math.floor(matchDurationSec / 60);
      const s = Math.floor(matchDurationSec % 60);
      this.el.endTime.textContent = `${m}:${String(s).padStart(2, '0')}`;
    }
  }

  _updateCompass(player, world, camYaw) {
    // Convert camera forward into Turkish compass heading
    const deg = (((-camYaw * 180) / Math.PI) % 360 + 360) % 360;
    const dirs = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
    const idx = Math.round(deg / 45) % 8;
    if (this.el.compassDir) this.el.compassDir.textContent = `${dirs[idx]} · ${Math.round(deg)}°`;

    const dist = world.getDistrictAt(player.pos.x, player.pos.z);
    if (this.el.compassDistrict) {
      this.el.compassDistrict.textContent = dist.name;
      this.el.compassDistrict.style.color = dist.color;
    }

    if (dist.id !== this.lastDistrictId && !player.inBarge && !player.skydiving) {
      this.lastDistrictId = dist.id;
      if (this.el.districtBanner) {
        this.el.districtBanner.textContent = `📍 ${dist.name}`;
        this.el.districtBanner.style.borderColor = dist.color;
        this.el.districtBanner.classList.remove('hidden');
        clearTimeout(this.districtBannerTimeout);
        this.districtBannerTimeout = setTimeout(() => {
          this.el.districtBanner?.classList.add('hidden');
        }, 2800);
      }
    }
  }

  update(player, allFighters, world, loot, nearestPickup, camYaw = 0, isPlayground = false) {
    if (!player) return;

    this._updateCompass(player, world, camYaw);

    // 1. HP & Stamina
    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    if (this.el.hpFill) {
      this.el.hpFill.style.width = `${hpPct}%`;
      this.el.hpFill.style.background =
        hpPct > 50 ? 'linear-gradient(90deg, #16a34a, #4ade80)'
          : hpPct > 25 ? 'linear-gradient(90deg, #d97706, #facc15)'
            : 'linear-gradient(90deg, #b91c1c, #f87171)';
    }
    if (this.el.hpText) this.el.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    const stamPct = Math.max(0, Math.min(100, (player.stamina / player.maxStamina) * 100));
    if (this.el.stamFill) {
      this.el.stamFill.style.width = `${stamPct}%`;
      this.el.stamFill.classList.toggle('low', stamPct < 22);
    }

    // 2. Superstar Meter
    if (this.el.superFill) this.el.superFill.style.width = `${Math.min(100, player.superMeter)}%`;
    if (this.el.superText) {
      this.el.superText.textContent = player.superstarActive
        ? `★ SÜPERSTAR AKTİF! (${player.superstarTimer.toFixed(1)}s)`
        : player.superMeter >= 100
          ? (this.gamepadMode ? '★ HAZIR! [L1+R1] BAS!' : '★ HAZIR! [G] BAS!')
          : `★ SÜPERSTAR ${Math.floor(player.superMeter)}%`;
    }
    this.el.superBtnHint?.classList.toggle('ready', player.superMeter >= 100 || player.superstarActive);

    // 3. 10-Slot Protein Pods & Stat Totals (dirty-checked -> 0 DOM churn when unchanged!)
    if (this.el.podsRow) {
      const podsKey = player.pods.join(',');
      if (this._cache.podsKey !== podsKey) {
        this._cache.podsKey = podsKey;
        let html = '';
        let cCore = 0, cArms = 0, cLegs = 0;
        for (let i = 0; i < 10; i++) {
          const p = player.pods[i];
          if (p === 'core') cCore++;
          else if (p === 'arms') cArms++;
          else if (p === 'legs') cLegs++;
          const cls = p === 'core' ? 'pod-core' : p === 'arms' ? 'pod-arms' : p === 'legs' ? 'pod-legs' : 'pod-empty';
          html += `<span class="pod-slot ${cls}"></span>`;
        }
        this.el.podsRow.innerHTML = html;
        if (this.el.podsSummary) {
          this.el.podsSummary.innerHTML = `<span class="ps-core">🧪${cCore}</span> <span class="ps-arms">💪${cArms}</span> <span class="ps-legs">⚡${cLegs}</span>`;
        }
      }
    }

    // 4. Unlocked Perks (dirty-checked!)
    if (this.el.perksRow) {
      const pkKey = String(player.unlockedPerks.size);
      if (this._cache.pkKey !== pkKey) {
        this._cache.pkKey = pkKey;
        let pHtml = '';
        for (const p of PERKS) {
          if (player.unlockedPerks.has(p.id)) {
            pHtml += `<span class="perk-pill" title="${p.desc}">${p.icon} ${p.trName}</span>`;
          }
        }
        this.el.perksRow.innerHTML = pHtml;
      }
    }

    // 5. Special Moves Q & E (dirty-checked!)
    const qId = player.specials[0]?.id || '';
    if (this._cache.specQ !== qId) {
      this._cache.specQ = qId;
      this._renderSpecialSlot(player.specials[0], this.el.specQCard, this.el.specQName, this.el.specQTag);
    }
    const eId = player.specials[1]?.id || '';
    if (this._cache.specE !== eId) {
      this._cache.specE = eId;
      this._renderSpecialSlot(player.specials[1], this.el.specECard, this.el.specEName, this.el.specETag);
    }

    if (this.el.grabCdBadge) {
      if (player.grabCooldown > 0.05) {
        this.el.grabCdBadge.classList.remove('ready');
        this.el.grabCdBadge.classList.add('cooling');
        this._setText('grabCd', this.el.grabCdBadge, `⏳ KAPMA: ${player.grabCooldown.toFixed(1)}s`);
      } else {
        this.el.grabCdBadge.classList.add('ready');
        this.el.grabCdBadge.classList.remove('cooling');
        const grabTxt = player.superstarActive
          ? (this.gamepadMode ? '★ SÜPER SUPLEX HAZIR! [△]' : '★ SÜPER SUPLEX HAZIR!')
          : (this.gamepadMode ? '🔴 △ KAPMA: HAZIR' : '🔴 SAĞ TIK KAPMA: HAZIR');
        this._setText('grabCd', this.el.grabCdBadge, grabTxt);
      }
    }

    if (this.el.weaponBadge) {
      if (player.heldWeapon) {
        this.el.weaponBadge.classList.remove('hidden');
        const throwKey = this.gamepadMode ? '[▶]' : '[R]';
        this._setText('wpn', this.el.weaponBadge, `${player.heldWeapon.def.icon} ${player.heldWeapon.def.short} (${player.heldWeapon.usesLeft}) · ${throwKey} FIRLAT`);
      } else {
        this.el.weaponBadge.classList.add('hidden');
      }
    }

    // 6. Pockets 1-4 (dirty-checked!)
    if (this.el.pocketsRow) {
      const pockKey = `${this.gamepadMode ? 'G:' : 'K:'}` + player.pockets.map((p) => (p ? p.id : '')).join('|');
      if (this._cache.pockKey !== pockKey) {
        this._cache.pockKey = pockKey;
        this.el.pocketsRow.innerHTML = player.pockets
          .map((item, idx) =>
            `<div class="pocket-slot ${item ? 'filled' : ''}">
              <span class="pk-key">${this.gamepadMode ? '▼' : idx + 1}</span>
              <span class="pk-icon">${item ? item.icon : '·'}</span>
              <span class="pk-lbl">${item ? item.short : ''}</span>
            </div>`
          )
          .join('');
      }
    }

    // 7. Match Stats & Ring Phase
    const alive = allFighters.filter((f) => f.alive).length;
    if (this.el.aliveCount) this.el.aliveCount.textContent = String(alive);
    if (this.el.koCount) this.el.koCount.textContent = String(player.kos);
    if (this.el.dmgCount) this.el.dmgCount.textContent = String(Math.round(player.damageDealt));

    if (this.el.ringStatus) {
      if (isPlayground) {
        this.el.ringStatus.textContent = '🏋️ EĞİTİM MODU (RİNG KAPALI)';
        this.el.ringStatus.classList.remove('shrinking');
      } else {
        const phase = WORLD.RING_PHASES[world.ringPhaseIndex] || { name: 'FİNAL' };
        const t = Math.max(0, Math.ceil(world.ringPhaseTimer));
        this.el.ringStatus.textContent = world.ringShrinking
          ? `🔥 ${phase.name} DARALIYOR (${t}s)`
          : `⏱️ ${phase.name} KAPANMA: ${t}s`;
        this.el.ringStatus.classList.toggle('shrinking', world.ringShrinking);
      }
    }

    // 8. Ring-Out 10s DQ Warning
    if (this.el.ringWarning) {
      if (!isPlayground && player.alive && player.outsideRing && !player.inBarge && !player.skydiving) {
        this.el.ringWarning.classList.remove('hidden');
        if (this.el.ringCountdown) this.el.ringCountdown.textContent = player.ringOutTimer.toFixed(1);
      } else {
        this.el.ringWarning.classList.add('hidden');
      }
    }

    // 9. Pickup Prompt (dirty-checked!)
    const slotPickerOpen = this.el.slotPicker && !this.el.slotPicker.classList.contains('hidden');
    if (this.el.interactPrompt) {
      if (!slotPickerOpen && nearestPickup && player.alive && !player.inBarge && !player.skydiving) {
        this.el.interactPrompt.classList.remove('hidden');
        const label = nearestPickup.kind === 'magazine'
          ? `📖 ${nearestPickup.moveDef.trName} (Slot Seç: ${this.gamepadMode ? 'L1 / R1' : 'Q / E'})`
          : `${nearestPickup.itemDef.icon} ${nearestPickup.itemDef.name} Al`;
        const pickKey = this.gamepadMode ? 'R3 / ◀' : 'F';
        this._setHTML('interactPrompt', this.el.interactPrompt, `<span class="keycap">${pickKey}</span> ${label}`);
      } else {
        this.el.interactPrompt.classList.add('hidden');
      }
    }

    // 10. Left-Click Charged Heavy Strike Power Bar!
    if (this.el.chargeBarWrap) {
      const charging = player.alive && player.state === 'charge_strike';
      this.el.chargeBarWrap.classList.toggle('hidden', !charging);
      if (charging) {
        const ratio = Math.min(1, player.chargeTime / 1.0);
        const pct = Math.round(ratio * 100);
        const isFull = ratio >= 0.75;
        this.el.chargeBarWrap.classList.toggle('full', isFull);
        this._setText('chargeLbl', this.el.chargeBarLabel, isFull ? `🔥 TAM ŞARJ! %${pct} — BIRAK!` : `⚡ ŞARJLI VURUŞ %${pct}`);
        if (this.el.chargeBarFill) {
          this.el.chargeBarFill.style.width = `${pct}%`;
          this.el.chargeBarFill.style.background = isFull
            ? 'linear-gradient(90deg, #f97316, #ef4444, #fde047)'
            : 'linear-gradient(90deg, #eab308, #facc15, #fb923c)';
        }
      }
    }

    // Throttle Radar Minimap redraw to ~15 FPS (silky smooth on radar, 4x faster CPU!)
    const nowMs = performance.now();
    if (nowMs - this._lastMapDrawMs >= 66) {
      this._lastMapDrawMs = nowMs;
      this._drawMinimap(player, allFighters, world, loot);
      if (this.tacMapOpen && this.tmCtx) {
        this._drawMapOnCtx(this.tmCtx, this.el.tacMapCanvas.width, player, allFighters, world, loot, true);
      }
    }
    this._renderKillFeed(false);
  }

  _renderSpecialSlot(move, cardEl, nameEl, tagEl) {
    if (!nameEl || !tagEl) return;
    if (!move) {
      nameEl.textContent = 'Sandık Kır / Dergi Bul';
      nameEl.style.color = '#94a3b8';
      tagEl.textContent = 'BOŞ';
      tagEl.style.background = '#475569';
      if (cardEl) {
        cardEl.style.borderColor = 'rgba(255,255,255,0.14)';
        cardEl.classList.remove('equipped');
      }
    } else {
      nameEl.textContent = move.trName;
      nameEl.style.color = '#f8fafc';
      tagEl.textContent = move.type === 'vicious' ? 'BLOK KIRICI' : 'ÖZEL VURUŞ';
      tagEl.style.background = move.color;
      if (cardEl) {
        cardEl.style.borderColor = move.color;
        cardEl.classList.add('equipped');
      }
    }
  }

  _drawMinimap(player, allFighters, world, loot) {
    if (!this.mmCtx || !this.el.minimap) return;
    this._drawMapOnCtx(this.mmCtx, this.el.minimap.width, player, allFighters, world, loot, false);
  }

  _getStaticMapCanvas(size, world, showDistrictNames) {
    const key = `${size}_${showDistrictNames ? 1 : 0}`;
    if (this._staticMapCache.has(key)) return this._staticMapCache.get(key);

    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const ctx = off.getContext('2d');
    const half = size / 2;
    const scale = (half - (showDistrictNames ? 18 : 8)) / (WORLD.ISLAND_RADIUS + 20);
    const toX = (wx) => half + wx * scale;
    const toY = (wz) => half + wz * scale;

    ctx.fillStyle = '#064070';
    ctx.fillRect(0, 0, size, size);

    ctx.beginPath();
    ctx.arc(half, half, WORLD.ISLAND_RADIUS * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#2d3b4e';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = showDistrictNames ? 2.5 : 1.6;
    ctx.stroke();

    ctx.fillStyle = '#2d6a41';
    ctx.fillRect(toX(-380), toY(105), 275 * scale, 275 * scale);
    ctx.fillStyle = '#dcb876';
    ctx.beginPath();
    ctx.arc(toX(0), toY(490), 170 * scale, 0, Math.PI);
    ctx.fill();

    ctx.fillStyle = '#1a2434';
    ctx.fillRect(toX(-24), toY(-WORLD.ISLAND_RADIUS), 48 * scale, WORLD.ISLAND_RADIUS * 2 * scale);
    ctx.fillRect(toX(-WORLD.ISLAND_RADIUS), toY(-24), WORLD.ISLAND_RADIUS * 2 * scale, 48 * scale);

    for (const b of world.buildingFootprints) {
      ctx.fillStyle = b.color || '#64748b';
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), Math.max(2, b.w * scale), Math.max(2, b.d * scale));
    }

    ctx.fillStyle = '#2563eb';
    ctx.fillRect(toX(-16), toY(-16), 32 * scale, 32 * scale);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = showDistrictNames ? 2.5 : 1.5;
    ctx.strokeRect(toX(-16), toY(-16), 32 * scale, 32 * scale);

    if (showDistrictNames) {
      ctx.font = 'bold 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const dist of DISTRICTS) {
        const lx = toX(dist.x);
        const ly = toY(dist.z);
        ctx.fillStyle = 'rgba(9, 15, 30, 0.72)';
        const wText = ctx.measureText(dist.name).width + 10;
        ctx.fillRect(lx - wText / 2, ly - 9, wText, 16);
        ctx.fillStyle = dist.color;
        ctx.fillText(dist.name, lx, ly + 3);
      }
    }

    this._staticMapCache.set(key, off);
    return off;
  }

  _drawMapOnCtx(ctx, size, player, allFighters, world, loot, showDistrictNames = false) {
    const half = size / 2;
    const scale = (half - (showDistrictNames ? 18 : 8)) / (WORLD.ISLAND_RADIUS + 20);
    const toX = (wx) => half + wx * scale;
    const toY = (wz) => half + wz * scale;

    // 1 single fast blit of the pre-rendered static Grapital City map!
    ctx.drawImage(this._getStaticMapCanvas(size, world, showDistrictNames), 0, 0);

    // Gold Crates
    ctx.fillStyle = '#facc15';
    const crateDot = showDistrictNames ? 4.5 : 3;
    for (const c of loot.crates) {
      if (c.broken || c.tier !== 'gold') continue;
      ctx.fillRect(toX(c.pos.x) - crateDot / 2, toY(c.pos.z) - crateDot / 2, crateDot, crateDot);
    }

    // Pulsing Golden Championship Supply Drops!
    const pulseR = (showDistrictNames ? 9 : 4.5) + Math.sin(performance.now() * 0.008) * (showDistrictNames ? 2.5 : 1.2);
    for (const d of (loot.supplyDrops || [])) {
      if (d.opened) continue;
      const dx = toX(d.pos.x);
      const dy = toY(d.pos.z);
      ctx.beginPath();
      ctx.arc(dx, dy, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(dx, dy, showDistrictNames ? 4.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Next Safe Zone (dashed white)
    ctx.save();
    ctx.setLineDash([showDistrictNames ? 8 : 4, showDistrictNames ? 6 : 4]);
    ctx.beginPath();
    ctx.arc(toX(world.nextRingCenter.x), toY(world.nextRingCenter.y), world.nextRingRadius * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = showDistrictNames ? 2.2 : 1.2;
    ctx.stroke();
    ctx.restore();

    // Current Storm Ring (crimson)
    ctx.beginPath();
    ctx.arc(toX(world.ringCenter.x), toY(world.ringCenter.y), world.ringRadius * scale, 0, Math.PI * 2);
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = showDistrictNames ? 3.5 : 2.4;
    ctx.stroke();

    // Nearby enemies & human squad teammates
    for (const f of allFighters) {
      if (!f.alive || f === player || f.inBarge) continue;
      const isMate = f.teamId === 'humans';
      const dist = Math.hypot(f.pos.x - player.pos.x, f.pos.z - player.pos.z);
      if (!isMate && !showDistrictNames && dist > 220 && world.ringRadius > 160) continue;
      const fx = toX(f.pos.x);
      const fy = toY(f.pos.z);
      ctx.beginPath();
      ctx.arc(fx, fy, isMate ? (showDistrictNames ? 6.0 : 4.0) : (showDistrictNames ? 4.2 : 2.5), 0, Math.PI * 2);
      ctx.fillStyle = isMate ? '#38bdf8' : (f.superstarActive ? '#facc15' : '#fb7185');
      ctx.fill();
      if (isMate) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = showDistrictNames ? 2 : 1.4;
        ctx.stroke();
      }
    }

    // Player Arrow
    if (player.alive) {
      const px = toX(player.pos.x);
      const py = toY(player.pos.z);
      const sc = showDistrictNames ? 1.55 : 1.0;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-player.facingYaw + Math.PI);
      ctx.beginPath();
      ctx.moveTo(0, -6.5 * sc);
      ctx.lineTo(4.5 * sc, 4.5 * sc);
      ctx.lineTo(0, 2.2 * sc);
      ctx.lineTo(-4.5 * sc, 4.5 * sc);
      ctx.closePath();
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }
}
