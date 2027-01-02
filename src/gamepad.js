// PlayStation (DualSense / DualShock 4 / Generic) Gamepad Controller
// - W3C HTML5 Gamepad API for zero-driver analog/button input & Dual-Rumble haptics
// - WebHID API (navigator.hid) for real DualSense (PS5) & DualShock 4 (PS4) RGB Lightbar LED control
// - Spatial 2D Analog + D-Pad UI Navigation across all menus, Locker (50 champions) & modals

const DEADZONE = 0.16;
const TRIGGER_THRESHOLD = 0.30;

// Sony PlayStation USB/BT Vendor & Product IDs
const SONY_VID = 0x054c;
const DS5_PIDS = new Set([0x0ce6, 0x0df2]); // DualSense & DualSense Edge
const DS4_PIDS = new Set([0x05c4, 0x09cc, 0x0ba0]); // DualShock 4 v1, v2, Wireless Adapter

// Precomputed CRC-32 table for DualSense / DualShock 4 Bluetooth HID output reports
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function applyRadialDeadzone(x, y, dz = DEADZONE) {
  const mag = Math.hypot(x, y);
  if (mag <= dz) return { x: 0, y: 0, mag: 0 };
  const scaled = Math.min(1, (mag - dz) / (1 - dz));
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
    mag: scaled,
  };
}

export class GamepadManager {
  constructor() {
    this.connected = false;
    this.isPlayStation = false;
    this.controllerName = '';
    this.activeIndex = -1;

    this._prevButtons = new Array(20).fill(false);
    this._currButtons = new Array(20).fill(false);
    this._prevL1R1 = false;

    this.leftStick = { x: 0, y: 0, mag: 0 };
    this.rightStick = { x: 0, y: 0, mag: 0 };
    this.l2Value = 0;
    this.r2Value = 0;

    // WebHID RGB Lightbar State (DualSense & DualShock 4)
    this.hidDevice = null;
    this.hidReady = false;
    this.lightbarColor = [0, 140, 255]; // [r, g, b]
    this.lightbarState = 'lobby';       // 'lobby' | 'match' | 'final' | 'win' | 'superstar'
    this._lastSentRGB = '';

    // Spatial UI Navigation State
    this._focusedEl = null;
    this._navDir = '';
    this._navTimer = 0;
    this._rumbleTimeouts = [];

    // Hooks wired by main.js
    this.onConnectionChange = null;
    this.onLightbarChange = null;

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', (e) => this._handleConnect(e.gamepad));
      window.addEventListener('gamepaddisconnected', (e) => this._handleDisconnect(e.gamepad));
      if (navigator.hid) {
        navigator.hid.addEventListener('disconnect', (e) => {
          if (e.device === this.hidDevice) {
            this.hidDevice = null;
            this.hidReady = false;
            this._lastSentRGB = '';
            this.onLightbarChange?.(...this.lightbarColor, this.lightbarState, false);
          }
        });
      }
    }
  }

  _classify(id = '') {
    const low = String(id).toLowerCase();
    const isPS =
      low.includes('dualsense') ||
      low.includes('dualshock') ||
      low.includes('playstation') ||
      low.includes('sony') ||
      low.includes('054c') ||
      low.includes('ps5') ||
      low.includes('ps4') ||
      low.includes('wireless controller');
    let label = 'Kontrolcü';
    if (low.includes('dualsense') || low.includes('0ce6') || low.includes('0df2') || low.includes('ps5')) {
      label = 'PS5 DualSense';
    } else if (low.includes('dualshock') || low.includes('09cc') || low.includes('05c4') || low.includes('ps4')) {
      label = 'PS4 DualShock';
    } else if (isPS) {
      label = 'PlayStation';
    }
    return { isPS, label };
  }

  _handleConnect(gp) {
    if (!gp) return;
    this.activeIndex = gp.index;
    const { isPS, label } = this._classify(gp.id);
    this.connected = true;
    this.isPlayStation = isPS;
    this.controllerName = label;
    this._prevButtons.fill(false);
    this._currButtons.fill(false);
    this.onConnectionChange?.(true, label, isPS);
    // Silently reconnect previously authorized Sony WebHID device for RGB lightbar!
    this.connectHID(false);
  }

  _handleDisconnect(gp) {
    if (gp && gp.index !== this.activeIndex) return;
    const pads = this._getPads();
    const next = pads.find((p) => p && p.connected && (!gp || p.index !== gp.index));
    if (next) {
      this._handleConnect(next);
      return;
    }
    this.connected = false;
    this.isPlayStation = false;
    this.controllerName = '';
    this.activeIndex = -1;
    this._prevButtons.fill(false);
    this._currButtons.fill(false);
    this.leftStick = { x: 0, y: 0, mag: 0 };
    this.rightStick = { x: 0, y: 0, mag: 0 };
    this.l2Value = 0;
    this.r2Value = 0;
    this.clearUIFocus();
    this.onConnectionChange?.(false, '', false);
  }

  _getPads() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
    try {
      return Array.from(navigator.getGamepads() || []);
    } catch (_) {
      return [];
    }
  }

  _getActivePad() {
    const pads = this._getPads();
    if (this.activeIndex >= 0 && pads[this.activeIndex] && pads[this.activeIndex].connected) {
      return pads[this.activeIndex];
    }
    const found = pads.find((p) => p && p.connected);
    if (found) {
      if (!this.connected) this._handleConnect(found);
      return found;
    }
    if (this.connected) {
      this._handleDisconnect(null);
    }
    return null;
  }

  poll() {
    const gp = this._getActivePad();
    if (!gp) return false;

    for (let i = 0; i < this._currButtons.length; i++) {
      this._prevButtons[i] = this._currButtons[i];
      const b = gp.buttons[i];
      if (!b) {
        this._currButtons[i] = false;
      } else if (i === 6 || i === 7) {
        this._currButtons[i] = Boolean(b.pressed || (b.value || 0) >= TRIGGER_THRESHOLD);
      } else {
        this._currButtons[i] = Boolean(b.pressed || (b.value || 0) > 0.5);
      }
    }

    this.l2Value = gp.buttons[6]?.value ?? (this._currButtons[6] ? 1 : 0);
    this.r2Value = gp.buttons[7]?.value ?? (this._currButtons[7] ? 1 : 0);

    const ax = gp.axes || [];
    this.leftStick = applyRadialDeadzone(ax[0] || 0, ax[1] || 0, DEADZONE);
    this.rightStick = applyRadialDeadzone(ax[2] || 0, ax[3] || 0, DEADZONE);
    return true;
  }

  isDown(idx) {
    return Boolean(this._currButtons[idx]);
  }

  justPressed(idx) {
    return Boolean(this._currButtons[idx] && !this._prevButtons[idx]);
  }

  justReleased(idx) {
    return Boolean(!this._currButtons[idx] && this._prevButtons[idx]);
  }

  justPressedL1R1() {
    const both = Boolean(this._currButtons[4] && this._currButtons[5]);
    const fired = both && !this._prevL1R1;
    this._prevL1R1 = both;
    return fired;
  }

  anyButtonJustPressed() {
    for (let i = 0; i < this._currButtons.length; i++) {
      if (this._currButtons[i] && !this._prevButtons[i]) return true;
    }
    return false;
  }

  // ===================== HAPTIC DUAL-RUMBLE =====================

  rumble(durationMs = 110, weak = 0.35, strong = 0.55) {
    const gp = this._getActivePad();
    const act = gp?.vibrationActuator;
    if (!act || typeof act.playEffect !== 'function') return;
    try {
      act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(800, durationMs)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
      }).catch?.(() => {});
    } catch (_) {}
  }

  rumblePattern(steps = []) {
    for (const tid of this._rumbleTimeouts) clearTimeout(tid);
    this._rumbleTimeouts = [];
    let delay = 0;
    for (const step of steps) {
      const { duration = 90, weak = 0.4, strong = 0.6, gap = 40 } = step;
      if (delay === 0) {
        this.rumble(duration, weak, strong);
      } else {
        const tid = setTimeout(() => this.rumble(duration, weak, strong), delay);
        this._rumbleTimeouts.push(tid);
      }
      delay += duration + gap;
    }
  }

  // ===================== WEBHID RGB LIGHTBAR (PS5 DualSense / PS4 DualShock 4) =====================

  supportsWebHID() {
    return typeof navigator !== 'undefined' && Boolean(navigator.hid);
  }

  async connectHID(interactive = false) {
    if (!this.supportsWebHID()) return false;
    try {
      let devices = await navigator.hid.getDevices();
      let dev = devices.find((d) => d.vendorId === SONY_VID && (DS5_PIDS.has(d.productId) || DS4_PIDS.has(d.productId)));
      if (!dev && interactive) {
        const picked = await navigator.hid.requestDevice({
          filters: [
            { vendorId: SONY_VID, productId: 0x0ce6 },
            { vendorId: SONY_VID, productId: 0x0df2 },
            { vendorId: SONY_VID, productId: 0x05c4 },
            { vendorId: SONY_VID, productId: 0x09cc },
            { vendorId: SONY_VID },
          ],
        });
        dev = picked?.[0] || null;
      }
      if (!dev) return false;
      if (!dev.opened) await dev.open();
      this.hidDevice = dev;
      this.hidReady = true;
      this._lastSentRGB = '';
      await this._sendLightbarRGB(...this.lightbarColor);
      this.onLightbarChange?.(...this.lightbarColor, this.lightbarState, true);
      return true;
    } catch (_) {
      return false;
    }
  }

  setLightbarState(state) {
    const map = {
      lobby: [0, 145, 255],      // PlayStation Blue
      match: [0, 255, 45],       // Match Active: Bright Green!
      final: [255, 16, 16],      // Final Ring: Intense Red!
      win: [255, 215, 0],        // Victory: Champion Gold / Yellow!
      superstar: [255, 175, 0],  // Superstar Mode: Golden Orange
    };
    const rgb = map[state] || map.lobby;
    if (this.lightbarState === state && this._lastSentRGB === rgb.join(',')) return;
    this.lightbarState = state;
    this.lightbarColor = rgb;
    this._sendLightbarRGB(rgb[0], rgb[1], rgb[2]);
    this.onLightbarChange?.(rgb[0], rgb[1], rgb[2], state, this.hidReady);
  }

  async _sendLightbarRGB(r, g, b) {
    const key = `${r},${g},${b}`;
    if (!this.hidDevice || !this.hidDevice.opened) return;
    if (this._lastSentRGB === key) return;
    this._lastSentRGB = key;

    const pid = this.hidDevice.productId;
    const isDS5 = DS5_PIDS.has(pid);
    const isDS4 = DS4_PIDS.has(pid);
    const hasReport = (id) =>
      this.hidDevice.collections?.some((c) => c.outputReports?.some((rep) => rep.reportId === id));

    try {
      if (isDS5) {
        if (hasReport(0x02)) {
          // DualSense USB Output Report 0x02 (47-byte payload)
          const data = new Uint8Array(47);
          data[0] = 0x00;
          data[1] = 0x04; // valid_flag1: enable lightbar RGB
          data[44] = r;
          data[45] = g;
          data[46] = b;
          await this.hidDevice.sendReport(0x02, data);
        } else {
          // DualSense Bluetooth Output Report 0x31 (77-byte payload + CRC32)
          const data = new Uint8Array(77);
          data[0] = 0x02;
          data[1] = 0x00;
          data[2] = 0x04; // valid_flag1: enable lightbar RGB
          data[45] = r;
          data[46] = g;
          data[47] = b;
          const crcBuf = new Uint8Array(75);
          crcBuf[0] = 0xa2;
          crcBuf[1] = 0x31;
          crcBuf.set(data.subarray(0, 73), 2);
          const sum = crc32(crcBuf);
          data[73] = sum & 0xff;
          data[74] = (sum >>> 8) & 0xff;
          data[75] = (sum >>> 16) & 0xff;
          data[76] = (sum >>> 24) & 0xff;
          await this.hidDevice.sendReport(0x31, data);
        }
      } else if (isDS4) {
        if (hasReport(0x05)) {
          // DualShock 4 USB Output Report 0x05 (31-byte payload)
          const data = new Uint8Array(31);
          data[0] = 0xff;
          data[5] = r;
          data[6] = g;
          data[7] = b;
          await this.hidDevice.sendReport(0x05, data);
        } else {
          // DualShock 4 Bluetooth Output Report 0x11 (77-byte payload + CRC32)
          const data = new Uint8Array(77);
          data[0] = 0xc0;
          data[2] = 0xff;
          data[7] = r;
          data[8] = g;
          data[9] = b;
          const crcBuf = new Uint8Array(75);
          crcBuf[0] = 0xa2;
          crcBuf[1] = 0x11;
          crcBuf.set(data.subarray(0, 73), 2);
          const sum = crc32(crcBuf);
          data[73] = sum & 0xff;
          data[74] = (sum >>> 8) & 0xff;
          data[75] = (sum >>> 16) & 0xff;
          data[76] = (sum >>> 24) & 0xff;
          await this.hidDevice.sendReport(0x11, data);
        }
      }
    } catch (_) {
      this._lastSentRGB = '';
    }
  }

  // ===================== ANALOG & D-PAD SPATIAL UI NAVIGATION =====================

  clearUIFocus() {
    if (this._focusedEl) {
      this._focusedEl.classList.remove('gp-focus');
      this._focusedEl = null;
    }
  }

  _setUIFocus(el) {
    if (this._focusedEl && this._focusedEl !== el) {
      this._focusedEl.classList.remove('gp-focus');
    }
    this._focusedEl = el || null;
    if (this._focusedEl) {
      this._focusedEl.classList.add('gp-focus');
      try {
        this._focusedEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      } catch (_) {}
    }
  }

  _getFocusableElements(rootEl) {
    if (!rootEl) return [];
    const selector = 'button:not(:disabled), input[type="range"]:not(:disabled), .char-card, .swatch-btn, .lf-btn';
    const all = Array.from(rootEl.querySelectorAll(selector));
    return all.filter((el) => {
      if (el.closest('.hidden')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 4 && rect.height > 4;
    });
  }

  navigateUI(rootEl, rawDt) {
    const items = this._getFocusableElements(rootEl);
    if (items.length === 0) {
      this.clearUIFocus();
      return;
    }
    if (!this._focusedEl || !items.includes(this._focusedEl)) {
      const preferred =
        items.find((el) => el.id === 'btn-play' || el.id === 'btn-resume' || el.id === 'btn-rematch') ||
        items.find((el) => el.classList.contains('active')) ||
        items[0];
      this._setUIFocus(preferred);
    }

    // Determine navigation direction from Left Stick OR D-Pad
    let dir = '';
    if (this.isDown(PS.DPAD_UP) || this.leftStick.y < -0.52) dir = 'up';
    else if (this.isDown(PS.DPAD_DOWN) || this.leftStick.y > 0.52) dir = 'down';
    else if (this.isDown(PS.DPAD_LEFT) || this.leftStick.x < -0.52) dir = 'left';
    else if (this.isDown(PS.DPAD_RIGHT) || this.leftStick.x > 0.52) dir = 'right';

    if (!dir) {
      this._navDir = '';
      this._navTimer = 0;
      return;
    }

    let trigger = false;
    if (dir !== this._navDir) {
      this._navDir = dir;
      this._navTimer = 0.27;
      trigger = true;
    } else {
      this._navTimer -= rawDt;
      if (this._navTimer <= 0) {
        this._navTimer = 0.11;
        trigger = true;
      }
    }
    if (!trigger) return;

    // If focused on a range slider, Left / Right adjusts slider smoothly!
    if (this._focusedEl?.tagName === 'INPUT' && this._focusedEl.type === 'range' && (dir === 'left' || dir === 'right')) {
      const step = parseFloat(this._focusedEl.step) || 0.05;
      const min = parseFloat(this._focusedEl.min) || 0;
      const max = parseFloat(this._focusedEl.max) || 1;
      const cur = parseFloat(this._focusedEl.value) || 0;
      const next = Math.max(min, Math.min(max, cur + (dir === 'right' ? step : -step)));
      this._focusedEl.value = String(next);
      this._focusedEl.dispatchEvent(new Event('input', { bubbles: true }));
      this.rumble(28, 0.15, 0.10);
      return;
    }

    // Spatial 2D nearest-neighbor search in chosen direction
    const curRect = this._focusedEl.getBoundingClientRect();
    const cx = curRect.left + curRect.width * 0.5;
    const cy = curRect.top + curRect.height * 0.5;

    let best = null;
    let bestScore = Infinity;

    for (const cand of items) {
      if (cand === this._focusedEl) continue;
      const r = cand.getBoundingClientRect();
      const nx = r.left + r.width * 0.5;
      const ny = r.top + r.height * 0.5;
      const dx = nx - cx;
      const dy = ny - cy;

      let primary = 0;
      let secondary = 0;
      if (dir === 'right') {
        if (dx <= 6) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (dir === 'left') {
        if (dx >= -6) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (dir === 'down') {
        if (dy <= 6) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else if (dir === 'up') {
        if (dy >= -6) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      const score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    // Linear wrap fallback if at edge of a list/grid
    if (!best) {
      const idx = items.indexOf(this._focusedEl);
      if (dir === 'down' || dir === 'right') best = items[(idx + 1) % items.length];
      else best = items[(idx - 1 + items.length) % items.length];
    }

    if (best) {
      this._setUIFocus(best);
      this.rumble(25, 0.14, 0.08);
    }
  }

  activateFocused() {
    if (!this._focusedEl) return false;
    this.rumble(45, 0.25, 0.20);
    this._focusedEl.click();
    return true;
  }
}

// Standard W3C / PlayStation button indices
export const PS = {
  CROSS: 0,      // ✕
  CIRCLE: 1,     // ○
  SQUARE: 2,     // □
  TRIANGLE: 3,   // △
  L1: 4,
  R1: 5,
  L2: 6,
  R2: 7,
  SHARE: 8,      // Share / Create
  OPTIONS: 9,    // Options
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
  PS_HOME: 16,
  TOUCHPAD: 17,
};
