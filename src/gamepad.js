// PlayStation (DualSense / DualShock 4 / Generic) Gamepad Controller
// Uses the W3C HTML5 Gamepad API (zero external drivers; works in Chrome/Edge/Firefox, Linux RPM, Windows EXE & Web).

const DEADZONE = 0.16;
const TRIGGER_THRESHOLD = 0.30;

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

    // Optional hooks set by main.js
    this.onConnectionChange = null;

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', (e) => this._handleConnect(e.gamepad));
      window.addEventListener('gamepaddisconnected', (e) => this._handleDisconnect(e.gamepad));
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
    if (low.includes('dualsense') || low.includes('0ce6') || low.includes('ps5')) {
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

  rumble(durationMs = 110, weak = 0.35, strong = 0.55) {
    const gp = this._getActivePad();
    const act = gp?.vibrationActuator;
    if (!act || typeof act.playEffect !== 'function') return;
    try {
      act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(600, durationMs)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
      }).catch?.(() => {});
    } catch (_) {}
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
