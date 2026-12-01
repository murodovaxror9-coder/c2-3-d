// Keyboard + mouse input with Pointer Lock.

const BLOCKED_KEYS = new Set([
  'Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyC', 'KeyQ', 'KeyF',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'ControlLeft', 'ControlRight', 'AltLeft',
]);

export class Input {
  constructor(element) {
    this.element = element;
    this.keys = new Set();
    this.pressed = new Set();
    this.buttons = new Set();
    this.buttonsPressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.locked = false;
    this.enabled = false; // only gather game input while playing
    this.onLockChange = null;
    this._lockPending = false;
    this.touchMode = false; // phones/tablets: no pointer lock, input comes from TouchControls
    this.analog = { x: 0, y: 0, active: false }; // virtual joystick (-1..1, y down = backwards)

    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      // Keep the browser from scrolling, bookmarking (Ctrl+D), saving (Ctrl+S) etc. while playing.
      if (BLOCKED_KEYS.has(e.code) || e.ctrlKey) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
      if (this.enabled && BLOCKED_KEYS.has(e.code)) e.preventDefault();
    };
    this._onMouseDown = (e) => {
      if (!this.enabled || !this.locked) return;
      e.preventDefault();
      this.buttons.add(e.button);
      this.buttonsPressed.add(e.button);
    };
    this._onMouseUp = (e) => this.buttons.delete(e.button);
    this._onMouseMove = (e) => {
      if (!this.locked) return;
      // Some browsers emit a large spurious jump right after locking; ignore it.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    };
    this._onWheel = (e) => {
      if (!this.enabled || !this.locked) return;
      this.wheel += Math.sign(e.deltaY);
    };
    this._onLockChange = () => {
      if (this.touchMode) return;
      this.locked = document.pointerLockElement === this.element;
      this._lockPending = false;
      if (!this.locked) this.clear();
      if (this.onLockChange) this.onLockChange(this.locked);
    };
    this._onBlur = () => this.clear();
    this._onContext = (e) => { if (this.enabled) e.preventDefault(); };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('contextmenu', this._onContext);
    document.addEventListener('pointerlockchange', this._onLockChange);
    document.addEventListener('pointerlockerror', () => { this._lockPending = false; });
  }

  async requestLock() {
    if (this.touchMode) {
      // there is no mouse to capture: "locked" just means the game has input focus
      if (!this.locked) {
        this.locked = true;
        if (this.onLockChange) this.onLockChange(true);
      }
      return;
    }
    if (this.locked || this._lockPending) return;
    this._lockPending = true;
    try {
      // unadjustedMovement disables OS mouse acceleration where supported (raw input)
      await this.element.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try {
        await this.element.requestPointerLock();
      } catch {
        // Browser refused (e.g. too soon after ESC) – the caller shows "click to play".
        this._lockPending = false;
      }
    }
  }

  exitLock() {
    if (this.touchMode) {
      if (this.locked) {
        this.locked = false;
        this.clear();
        if (this.onLockChange) this.onLockChange(false);
      }
      return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code) { return this.keys.has(code); }
  wasPressed(code) { return this.pressed.has(code); }
  isButtonDown(b) { return this.buttons.has(b); }
  wasButtonPressed(b) { return this.buttonsPressed.has(b); }

  consumeMouse() {
    const d = [this.mouseDX, this.mouseDY];
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  consumeWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  endFrame() {
    this.pressed.clear();
    this.buttonsPressed.clear();
  }

  clear() {
    this.keys.clear();
    this.pressed.clear();
    this.buttons.clear();
    this.buttonsPressed.clear();
    this.mouseDX = this.mouseDY = 0;
    this.wheel = 0;
    this.analog.active = false;
    this.analog.x = this.analog.y = 0;
  }
}
