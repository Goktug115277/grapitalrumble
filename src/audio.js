// Rumbleverse-Style Funk-Brass Soundtrack Sequencer & Pro-Wrestling Stadium Audio Engine
// Original multi-track Web Audio funk-brass music (Lobby, Battle Barge, Final Ring)
// + layered wrestling foley (ring bell, chair clang, crowd cheers, suplex slams, clash chimes)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.enabled = true;
    this.sfxVolume = 0.72;
    this.musicVolume = 0.42;
    this.trackGain = { lobby: 1.0, barge: 1.45, battle: 1.45, final: 1.15 };
    this.noiseBuffer = null;

    // Adaptive Music Sequencer State + Local OST Audio Engine
    this.musicMode = 'none'; // 'lobby' | 'barge' | 'battle' | 'final' | 'none'
    this.stepIdx = 0;
    this.seqTimer = null;
    this.customTracks = {};          // slot -> URL (from /api/music or user file picker)
    this.userOverriddenSlots = new Set();
    this.trackEls = {};              // preloaded slot -> HTMLAudioElement
    this.activeAudioEl = null;
    this.activeCustomSlot = null;
    this.fadingTimers = new Map();
    this.bargeDropPendingBattle = false;

    // Bulletproof loop & transition watchdog (guarantees tracks NEVER stop at the end!)
    this._loopWatchdog = setInterval(() => {
      if (!this.enabled || this.musicMode === 'none' || !this.activeAudioEl) return;
      const el = this.activeAudioEl;
      if (this.bargeDropPendingBattle) {
        if (el.ended || (el.duration > 0 && el.currentTime >= el.duration - 0.15)) {
          this.bargeDropPendingBattle = false;
          this.setMusicMode('battle');
        }
      } else if (el.loop && el.ended) {
        try { el.currentTime = 0; } catch (_) {}
        el.play().catch(() => {});
      }
    }, 600);
  }

  async discoverLocalMusic() {
    let data = null;
    try {
      const r = await fetch('/api/music');
      if (r.ok) {
        const ct = r.headers.get('content-type') || '';
        if (ct.includes('json')) data = await r.json();
      }
    } catch (_) {}

    // Fallback to static manifest for Vercel / static web deployments!
    if (!data || Object.keys(data).length === 0) {
      try {
        const r2 = await fetch('./assets/music/manifest.json');
        if (r2.ok) data = await r2.json();
      } catch (_) {}
    }

    if (data) {
      for (const [slot, url] of Object.entries(data)) {
        if (!this.userOverriddenSlots.has(slot)) {
          this.customTracks[slot] = url;
          this._preloadTrack(slot, url);
        }
      }
      if (this.musicMode !== 'none') this._syncCustomTrack();
    }
    return { ...this.customTracks };
  }

  _preloadTrack(slot, url) {
    const old = this.trackEls[slot];
    if (old && old.dataset.srcUrl === url) return old;
    if (old) {
      this._cancelFade(old);
      old.pause();
    }
    const el = new Audio();
    el.preload = (slot === 'lobby' || slot === 'barge' || slot === 'battle') ? 'auto' : 'metadata';
    el.loop = true;
    el.volume = 0;
    el.src = url;
    el.dataset.srcUrl = url;
    el.addEventListener('ended', () => {
      if (el.loop && this.activeAudioEl === el && this.enabled) {
        try { el.currentTime = 0; } catch (_) {}
        el.play().catch(() => {});
      }
    });
    this.trackEls[slot] = el;
    return el;
  }

  setCustomTrack(slot, objectUrl) {
    this.userOverriddenSlots.add(slot);
    this.customTracks[slot] = objectUrl;
    this._preloadTrack(slot, objectUrl);
    if (this.musicMode === slot) {
      this._syncCustomTrack(true);
    }
  }

  _cancelFade(el) {
    const tid = this.fadingTimers.get(el);
    if (tid) {
      clearInterval(tid);
      this.fadingTimers.delete(el);
    }
  }

  _fadeTo(el, targetVol, durationMs = 420, pauseOnZero = false) {
    if (!el) return;
    this._cancelFade(el);
    const startVol = el.volume;
    const steps = Math.max(1, Math.round(durationMs / 25));
    let i = 0;
    const tid = setInterval(() => {
      i++;
      const t = Math.min(1, i / steps);
      el.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      if (t >= 1) {
        this._cancelFade(el);
        if (pauseOnZero && targetVol <= 0.001) {
          el.pause();
        }
      }
    }, 25);
    this.fadingTimers.set(el, tid);
  }

  _getTrackVolume(slot = this.musicMode) {
    if (!this.enabled) return 0;
    const mult = this.trackGain[slot] ?? 1.0;
    return Math.max(0, Math.min(1, this.musicVolume * mult));
  }

  _syncCustomTrack(forceRestart = false) {
    const url = this.customTracks[this.musicMode];
    const targetVol = this._getTrackVolume(this.musicMode);

    if (!url) {
      if (this.activeAudioEl) {
        this._fadeTo(this.activeAudioEl, 0, 320, true);
        this.activeAudioEl = null;
        this.activeCustomSlot = null;
      }
      return false;
    }

    const el = this._preloadTrack(this.musicMode, url);

    if (!forceRestart && this.activeCustomSlot === this.musicMode && this.activeAudioEl === el) {
      this._cancelFade(el);
      el.volume = targetVol;
      if (el.paused && this.enabled) {
        el.play().catch(() => {});
      }
      return true;
    }

    // Smoothly crossfade out any previous track
    if (this.activeAudioEl && this.activeAudioEl !== el) {
      this.activeAudioEl.onended = null;
      this._fadeTo(this.activeAudioEl, 0, 420, true);
    }

    el.onended = null;
    el.loop = true;
    if (forceRestart || this.musicMode === 'barge') {
      try { el.currentTime = 0; } catch (_) {}
    }
    el.volume = 0;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (this.activeAudioEl === el) {
          this._fadeTo(el, this._getTrackVolume(this.musicMode), 380, false);
        }
      }).catch(() => {});
    } else {
      this._fadeTo(el, targetVol, 380, false);
    }

    this.activeAudioEl = el;
    this.activeCustomSlot = this.musicMode;
    return true;
  }

  // Trigger the iconic "LET'S GO!" Battle Barge cannon drop on launch,
  // then smoothly hand off to the main Grapital City battle theme once the drop outro finishes!
  triggerCannonDrop() {
    this.bargeDropPendingBattle = false;
    const bargeUrl = this.customTracks.barge;
    const el = this.trackEls.barge;
    if (!bargeUrl || !el || this.userOverriddenSlots.has('barge')) {
      this.setMusicMode('battle');
      return;
    }

    // Keep barge.mp3 as active track through the explosive "LET'S GO!" skydive drop
    this.musicMode = 'barge';
    this.activeAudioEl = el;
    this.activeCustomSlot = 'barge';
    this.bargeDropPendingBattle = true;
    this._cancelFade(el);
    el.loop = false;
    el.volume = this._getTrackVolume('barge');

    // Seek directly to the 17.52s "LET'S GO!" drop cue if we haven't hit it yet
    const seekToDrop = () => {
      try {
        if (el.currentTime < 17.35 || el.currentTime > 26.0) {
          el.currentTime = 17.52;
        }
      } catch (_) {}
    };
    if (el.readyState >= 1) seekToDrop();
    else el.addEventListener('loadedmetadata', seekToDrop, { once: true });

    el.onended = () => {
      if (this.bargeDropPendingBattle && this.musicMode === 'barge') {
        this.bargeDropPendingBattle = false;
        this.setMusicMode('battle');
      }
    };
    if (el.paused) el.play().catch(() => {});
  }

  isUnlocked() {
    const ctxOk = Boolean(this.ctx && this.ctx.state === 'running');
    const trackOk = !this.activeAudioEl || !this.activeAudioEl.paused;
    return ctxOk && trackOk;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();

        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? 1.0 : 0.0;
        this.master.connect(this.ctx.destination);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxVolume;
        this.sfxGain.connect(this.master);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicVolume;
        this.musicGain.connect(this.master);

        // Pre-generate 2.5s noise buffer for punch impacts, crowd roars & snare drums
        const sr = this.ctx.sampleRate;
        const buf = this.ctx.createBuffer(1, Math.floor(sr * 2.5), sr);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buf;
      }
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.musicMode !== 'none') {
      this._syncCustomTrack();
      if (this.ctx && !this.seqTimer) this._startSequencer();
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxGain) this.sfxGain.gain.value = this.sfxVolume;
  }

  setMusicVolume(v) {
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
    if (this.activeAudioEl) {
      this._cancelFade(this.activeAudioEl);
      this.activeAudioEl.volume = this._getTrackVolume(this.activeCustomSlot || this.musicMode);
    }
  }

  toggleMute() {
    this.enabled = !this.enabled;
    if (this.master) this.master.gain.value = this.enabled ? 1.0 : 0.0;
    if (this.activeAudioEl) {
      this._cancelFade(this.activeAudioEl);
      this.activeAudioEl.volume = this._getTrackVolume(this.activeCustomSlot || this.musicMode);
      if (this.enabled && this.activeAudioEl.paused) {
        this.activeAudioEl.play().catch(() => {});
      }
    }
    return this.enabled;
  }

  setMusicMode(mode) {
    this.bargeDropPendingBattle = false;
    if (this.musicMode === mode && this.activeCustomSlot === mode && this.activeAudioEl && !this.activeAudioEl.paused) return;
    this.musicMode = mode;
    this.stepIdx = 0;
    if (mode === 'none') {
      if (this.activeAudioEl) {
        this.activeAudioEl.onended = null;
        this._fadeTo(this.activeAudioEl, 0, 250, true);
        this.activeAudioEl = null;
        this.activeCustomSlot = null;
      }
      if (this.seqTimer) { clearInterval(this.seqTimer); this.seqTimer = null; }
      return;
    }
    this._syncCustomTrack();
    if (this.ctx && !this.seqTimer) {
      this._startSequencer();
    }
  }

  // ===================== ADAPTIVE FUNK-BRASS SOUNDTRACK SEQUENCER =====================
  // Captures the upbeat pro-wrestling funk-brass & stadium hype vibe of Grapital City!
  _startSequencer() {
    if (this.seqTimer) clearInterval(this.seqTimer);
    // 16th-note step at ~118 BPM (~127ms per step)
    const stepMs = 127;
    const bassLobby = [82.41, 0, 82.41, 98.0, 110.0, 0, 123.47, 0, 82.41, 0, 110.0, 0, 146.83, 130.81, 110.0, 98.0];
    const brassLobby = [
      [329.63, 392.0, 493.88], null, null, [329.63, 392.0, 493.88],
      null, null, [392.0, 493.88, 587.33], null,
      [329.63, 440.0, 523.25], null, null, null,
      [293.66, 369.99, 440.0], null, [329.63, 392.0, 493.88], null,
    ];
    const bassFinal = [92.5, 92.5, 0, 110.0, 123.47, 0, 138.59, 123.47, 92.5, 0, 146.83, 0, 164.81, 146.83, 123.47, 110.0];

    this.seqTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.enabled || this.musicVolume <= 0.01) return;
      // If user loaded a local audio track for this mode, let that audio play cleanly instead of synth!
      if (this.customTracks[this.musicMode]) return;
      const mode = this.musicMode;
      if (mode === 'none') return;

      const s = this.stepIdx % 16;
      const bar = Math.floor(this.stepIdx / 16) % 4;
      const now = this.ctx.currentTime + 0.02;

      if (mode === 'lobby') {
        // Funky Wrestling Big-Band Groove!
        if (s === 0 || s === 6 || s === 8 || s === 14) this._musicKick(now, 0.34);
        if (s === 4 || s === 12) this._musicSnare(now, 0.22);
        if (s % 2 === 0) this._musicHat(now, s % 4 === 2 ? 0.09 : 0.045);

        const bf = bassLobby[s];
        if (bf) this._musicBass(now, bf * (bar === 3 ? 1.122 : 1.0), 0.16, 0.22);

        const chord = brassLobby[s];
        if (chord) {
          chord.forEach((f) => this._musicBrass(now, f * (bar === 2 ? 1.059 : 1.0), 0.19, 0.075));
        }
      } else if (mode === 'barge') {
        // Stadium Battle Barge Tension Drumroll & Horn Fanfare!
        if (s % 2 === 0) this._musicKick(now, 0.28);
        this._musicSnare(now, s % 4 === 0 ? 0.18 : 0.08);
        if (s === 0) {
          [220, 329.63, 440].forEach((f) => this._musicBrass(now, f * (1 + bar * 0.06), 0.45, 0.08));
        }
      } else if (mode === 'battle') {
        // Subtle rhythmic coastal action pulse (leaves space for crisp combat foley!)
        if (s === 0 || s === 10) this._musicKick(now, 0.18);
        if (s === 4 || s === 12) this._musicHat(now, 0.05);
        if (s === 0 || s === 8) this._musicBass(now, bassLobby[s] || 82.41, 0.18, 0.11);
      } else if (mode === 'final') {
        // High-Energy Final Ring Championship Showdown!
        if (s % 4 === 0 || s === 10 || s === 14) this._musicKick(now, 0.36);
        if (s === 4 || s === 12) this._musicSnare(now, 0.26);
        this._musicHat(now, s % 2 === 0 ? 0.08 : 0.04);
        const bf = bassFinal[s];
        if (bf) this._musicBass(now, bf, 0.14, 0.22);
        if (s === 0 || s === 6 || s === 12) {
          [369.99, 440, 554.37].forEach((f) => this._musicBrass(now, f, 0.18, 0.085));
        }
      }

      this.stepIdx++;
    }, stepMs);
  }

  _musicKick(t, vol) {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g); g.connect(this.musicGain);
    osc.start(t); osc.stop(t + 0.14);
  }

  _musicSnare(t, vol) {
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.setValueAtTime(1100, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(flt); flt.connect(g); g.connect(this.musicGain);
    src.start(t, Math.random(), 0.12);
  }

  _musicHat(t, vol) {
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.setValueAtTime(6500, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(flt); flt.connect(g); g.connect(this.musicGain);
    src.start(t, Math.random(), 0.05);
  }

  _musicBass(t, freq, dur, vol) {
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(520, t);
    flt.frequency.exponentialRampToValueAtTime(180, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(flt); flt.connect(g); g.connect(this.musicGain);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  _musicBrass(t, freq, dur, vol) {
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(700, t);
    flt.frequency.linearRampToValueAtTime(2400, t + 0.04);
    flt.frequency.exponentialRampToValueAtTime(900, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(flt); flt.connect(g); g.connect(this.musicGain);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  // ===================== WRESTLING & COMBAT SFX SUITE =====================

  _canPlay() {
    return this.enabled && this.ctx && this.ctx.state === 'running';
  }

  _playNoise(duration, filterType, freqStart, freqEnd, gainPeak, delay = 0) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freqStart, now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(flt); flt.connect(g); g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.8, duration);
  }

  _playTone(type, freqStart, freqEnd, duration, gainPeak, delay = 0) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g); g.connect(this.sfxGain);
    osc.start(now); osc.stop(now + duration + 0.02);
  }

  playUIClick() {
    this._playTone('triangle', 640, 880, 0.06, 0.18);
  }

  // Authentic Pro-Wrestling Ring Bell (DING-DING-DING!)
  playRingBell(rings = 3) {
    for (let i = 0; i < rings; i++) {
      const d = i * 0.22;
      this._playTone('sine', 1318, 1310, 0.45, 0.28, d);
      this._playTone('triangle', 2645, 2620, 0.32, 0.18, d);
      this._playTone('sine', 3920, 3890, 0.18, 0.10, d);
    }
  }

  // Stadium Wrestling Crowd "OOOOOH!" Swell on Sky Slams & Suplexes!
  playCrowdOoh() {
    this._playNoise(0.95, 'bandpass', 520, 1150, 0.26, 0.04);
    this._playNoise(1.1, 'bandpass', 900, 620, 0.18, 0.18);
  }

  // Classic Metallic Wrestling Chair CLANG!
  playChairClang() {
    this._playTone('square', 680, 310, 0.24, 0.32);
    this._playTone('triangle', 1240, 960, 0.36, 0.30);
    this._playNoise(0.20, 'bandpass', 2400, 800, 0.45);
  }

  playSwing(pitch = 1.0) {
    this._playNoise(0.14, 'bandpass', 950 * pitch, 280 * pitch, 0.22);
  }

  playHit(heavy = false, distScale = 1.0) {
    if (distScale <= 0.05) return;
    const v = Math.min(1, distScale);
    if (heavy) {
      this._playTone('sine', 175, 36, 0.26, 0.78 * v);
      this._playTone('triangle', 340, 72, 0.14, 0.45 * v);
      this._playNoise(0.22, 'lowpass', 2500, 180, 0.58 * v);
    } else {
      this._playTone('sine', 220, 58, 0.14, 0.52 * v);
      this._playNoise(0.11, 'bandpass', 1900, 360, 0.38 * v);
    }
  }

  playSlam(heightMult = 1.0, distScale = 1.0) {
    if (distScale <= 0.05) return;
    const v = Math.min(1.2, distScale * (0.85 + heightMult * 0.25));
    this._playTone('sine', 135 * Math.min(1.4, heightMult), 22, 0.55, 0.90 * v);
    this._playTone('sawtooth', 98, 28, 0.36, 0.34 * v);
    this._playNoise(0.48, 'lowpass', 2900, 110, 0.72 * v);
    if (heightMult >= 1.55) {
      this._playTone('triangle', 540, 140, 0.35, 0.30 * v, 0.03);
    }
  }

  playClash() {
    this._playTone('square', 960, 640, 0.18, 0.30);
    this._playTone('triangle', 1540, 1160, 0.26, 0.34);
    this._playNoise(0.16, 'highpass', 3000, 1200, 0.34);
  }

  playViciousCue() {
    // Unmistakable Rumbleverse red unblockable warning sting!
    this._playTone('sawtooth', 440, 760, 0.15, 0.25);
    this._playTone('triangle', 880, 1180, 0.13, 0.22, 0.04);
  }

  playBlock() {
    this._playTone('triangle', 480, 260, 0.12, 0.34);
    this._playNoise(0.09, 'bandpass', 1400, 600, 0.24);
  }

  playGuardBreak() {
    this._playTone('sawtooth', 640, 110, 0.42, 0.44);
    this._playNoise(0.32, 'highpass', 2200, 400, 0.48);
  }

  playBounce() {
    this._playTone('sine', 160, 580, 0.22, 0.50);
    this._playTone('triangle', 240, 760, 0.18, 0.28, 0.03);
  }

  playCrateBreak() {
    this._playNoise(0.24, 'bandpass', 1400, 260, 0.52);
    this._playTone('square', 220, 75, 0.13, 0.24);
    this._playTone('triangle', 580, 880, 0.15, 0.20, 0.06);
  }

  playPickup(special = false) {
    if (special) {
      this._playTone('triangle', 523, 659, 0.12, 0.28, 0);
      this._playTone('triangle', 659, 784, 0.12, 0.28, 0.08);
      this._playTone('triangle', 784, 1046, 0.22, 0.32, 0.16);
    } else {
      this._playTone('sine', 440, 680, 0.11, 0.24);
      this._playTone('sine', 680, 880, 0.12, 0.24, 0.06);
    }
  }

  playDrink() {
    this._playTone('sine', 280, 440, 0.10, 0.26, 0);
    this._playTone('sine', 340, 540, 0.10, 0.26, 0.12);
    this._playTone('triangle', 520, 900, 0.20, 0.30, 0.24);
  }

  playEat() {
    this._playNoise(0.08, 'bandpass', 1800, 700, 0.28, 0);
    this._playNoise(0.08, 'bandpass', 1600, 600, 0.28, 0.13);
    this._playTone('sine', 520, 780, 0.18, 0.26, 0.24);
  }

  playCannon() {
    this._playTone('sine', 125, 22, 0.68, 0.92);
    this._playNoise(0.62, 'lowpass', 1800, 90, 0.85);
    this._playNoise(1.0, 'bandpass', 600, 1400, 0.26, 0.15);
    this.playRingBell(2);
  }

  playSuperstar() {
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._playTone('sawtooth', f, f * 1.02, 0.24, 0.22, i * 0.055);
      this._playTone('triangle', f * 0.5, f * 0.5, 0.32, 0.28, i * 0.055);
    });
    this.playCrowdOoh();
  }

  playKO() {
    this._playTone('sawtooth', 260, 55, 0.45, 0.46);
    this._playTone('triangle', 523, 784, 0.28, 0.30, 0.08);
    this._playTone('triangle', 784, 1046, 0.36, 0.32, 0.20);
    this.playCrowdOoh();
  }

  playVictory() {
    this.playRingBell(3);
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const times = [0.1, 0.22, 0.34, 0.46, 0.64, 0.78];
    fanfare.forEach((f, i) => {
      this._playTone('triangle', f, f, 0.34, 0.34, times[i]);
      this._playTone('sawtooth', f * 0.5, f * 0.5, 0.34, 0.16, times[i]);
    });
    this.playCrowdOoh();
  }

  playRingWarning() {
    this._playTone('square', 660, 520, 0.14, 0.18);
  }

  playJump() {
    this._playTone('sine', 180, 400, 0.12, 0.20);
  }

  playDodge() {
    this._playNoise(0.16, 'bandpass', 1100, 340, 0.24);
  }

  playAirDash() {
    this._playNoise(0.22, 'bandpass', 1800, 480, 0.30);
    this._playTone('sine', 420, 760, 0.14, 0.22);
  }

  // Iconic Stadium Air-Horn Fanfare for Golden Supply Drops & Champion Moments!
  playSupplyHorn() {
    const notes = [392.0, 493.88, 587.33];
    notes.forEach((f, i) => {
      this._playTone('sawtooth', f, f * 1.01, 0.55, 0.16, i * 0.04);
      this._playTone('triangle', f * 0.5, f * 0.5, 0.62, 0.20, i * 0.04);
    });
    this.playRingBell(1);
  }

  // Pro-Wrestling Taunt Crowd Pop!
  playTauntCheer() {
    this._playTone('triangle', 523.25, 659.25, 0.16, 0.24, 0);
    this._playTone('triangle', 659.25, 1046.5, 0.26, 0.26, 0.1);
    this.playCrowdOoh();
  }

  playClimb() {
    this._playNoise(0.06, 'bandpass', 900, 420, 0.15);
  }

  // Rising electric hum while charging Left-Click Heavy Strike!
  playChargeHum() {
    this._playTone('sawtooth', 120, 420, 0.48, 0.12);
    this._playTone('triangle', 240, 840, 0.48, 0.10);
  }

  // Explosive release blast for Charged Heavy Strike!
  playChargedBlast() {
    this._playTone('sine', 210, 32, 0.42, 0.85);
    this._playTone('sawtooth', 420, 95, 0.28, 0.42);
    this._playNoise(0.32, 'lowpass', 3200, 180, 0.72);
    this._playTone('triangle', 880, 440, 0.22, 0.25, 0.02);
  }

  // Crisp metallic ring-parry chime on Perfect Block!
  playParry() {
    this._playTone('triangle', 1480, 2220, 0.18, 0.36);
    this._playTone('sine', 2960, 2400, 0.34, 0.28, 0.03);
    this._playNoise(0.14, 'highpass', 2800, 1200, 0.32);
  }

  // Escalating Stadium Brass Fanfare on Multi-KO Kill Streaks!
  playStreakFanfare(streak = 2) {
    const pitch = 1 + Math.min(4, Math.max(0, streak - 2)) * 0.09;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      this._playTone('sawtooth', f * pitch, f * pitch * 1.01, 0.22, 0.20, i * 0.06);
      this._playTone('triangle', f * 0.5 * pitch, f * 0.5 * pitch, 0.26, 0.24, i * 0.06);
    });
    this.playCrowdOoh();
  }

  // Seismic thunderous boom for Meteor Slam!
  playMeteorImpact() {
    this._playTone('sine', 165, 20, 0.65, 0.95);
    this._playTone('sawtooth', 120, 26, 0.45, 0.42);
    this._playNoise(0.55, 'lowpass', 2600, 90, 0.85);
    this.playCrowdOoh();
  }
}
