// On-screen controls for phones and tablets. They write into the same Input state the
// keyboard and mouse use, so the game logic doesn't care which device is playing.

/** Touch-first device (phones/tablets). `?touch=1` / `?touch=0` in the URL forces it on/off. */
export function detectTouch() {
  const param = new URLSearchParams(window.location.search).get('touch');
  if (param === '1') return true;
  if (param === '0') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const fine = window.matchMedia?.('(pointer: fine)').matches;
  return !!coarse || (navigator.maxTouchPoints > 0 && !fine);
}

const LOOK_SCALE = 4.5; // touch pixels → mouse counts
const STICK_RADIUS = 56;

const BUTTONS = [
  { id: 'fire', label: 'FIRE', cls: 'tc-fire' },
  { id: 'fire2', label: 'FIRE', cls: 'tc-fire2' },
  { id: 'aim', label: 'AIM', cls: 'tc-aim' },
  { id: 'reload', label: 'R', cls: 'tc-reload' },
  { id: 'jump', label: 'JUMP', cls: 'tc-jump' },
  { id: 'crouch', label: 'DUCK', cls: 'tc-crouch' },
  { id: 'score', label: '☰', cls: 'tc-score' },
  { id: 'pause', label: 'II', cls: 'tc-pause' },
];

export class TouchControls {
  constructor(input, { onPause }) {
    this.input = input;
    this.onPause = onPause;
    this.sensitivity = 1;
    this.touches = new Map(); // touch id → { kind, ... }
    this.adsOn = false;
    this.crouchOn = false;

    const root = document.createElement('div');
    root.id = 'touch-controls';
    root.className = 'hidden';
    root.innerHTML = `
      <div class="tc-stick hidden"><div class="tc-knob"></div></div>
      <div class="tc-stick-hint">MOVE</div>
      ${BUTTONS.map((b) => `<button class="tc-btn ${b.cls}" data-btn="${b.id}">${b.label}</button>`).join('')}
    `;
    document.getElementById('app').appendChild(root);
    this.root = root;
    this.stick = root.querySelector('.tc-stick');
    this.knob = root.querySelector('.tc-knob');
    this.btn = Object.fromEntries(BUTTONS.map((b) => [b.id, root.querySelector(`[data-btn="${b.id}"]`)]));

    const opts = { passive: false };
    // iOS Safari: block pinch-zoom gestures while playing
    document.addEventListener('gesturestart', (e) => { if (e.cancelable) e.preventDefault(); }, opts);
    root.addEventListener('touchstart', (e) => this._start(e), opts);
    root.addEventListener('touchmove', (e) => this._move(e), opts);
    root.addEventListener('touchend', (e) => this._end(e), opts);
    root.addEventListener('touchcancel', (e) => this._end(e), opts);

    // weapon slots in the HUD become tappable
    document.getElementById('weapon-slots').addEventListener('touchstart', (e) => {
      const slot = e.target.closest('.slot');
      if (!slot || !this._active()) return;
      if (e.cancelable) e.preventDefault();
      this.input.pressed.add(`Digit${slot.querySelector('b').textContent}`);
      this._setAds(false);
    }, opts);
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
    this.reset();
  }

  reset() {
    this.touches.clear();
    this.stick.classList.add('hidden');
    this.input.analog.active = false;
    this.input.analog.x = this.input.analog.y = 0;
    this._setAds(false);
    this._setCrouch(false);
    for (const b of Object.values(this.btn)) b.classList.remove('down');
    this.input.buttons.delete(0);
    this.input.keys.delete('Tab');
  }

  setSensitivity(v) { this.sensitivity = v; }

  _active() { return this.input.enabled && this.input.locked; }

  _setAds(on) {
    this.adsOn = on;
    if (on) this.input.buttons.add(2); else this.input.buttons.delete(2);
    this.btn.aim.classList.toggle('on', on);
  }

  _setCrouch(on) {
    this.crouchOn = on;
    if (on) this.input.keys.add('KeyC'); else this.input.keys.delete('KeyC');
    this.btn.crouch.classList.toggle('on', on);
  }

  _start(e) {
    if (e.cancelable) e.preventDefault();
    const active = this._active();
    for (const t of e.changedTouches) {
      const btnEl = t.target.closest?.('[data-btn]');
      if (btnEl) {
        const id = btnEl.dataset.btn;
        btnEl.classList.add('down');
        this.touches.set(t.identifier, { kind: 'btn', id, el: btnEl, x: t.clientX, y: t.clientY });
        if (id === 'pause') { this.onPause(); continue; }
        if (!active) continue;
        if (id === 'fire' || id === 'fire2') this.input.buttons.add(0);
        else if (id === 'aim') { this.input.buttonsPressed.add(2); this._setAds(!this.adsOn); }
        else if (id === 'reload') this.input.pressed.add('KeyR');
        else if (id === 'jump') this.input.pressed.add('Space');
        else if (id === 'crouch') this._setCrouch(!this.crouchOn);
        else if (id === 'score') this.input.keys.add('Tab');
        continue;
      }
      const usingStick = [...this.touches.values()].some((s) => s.kind === 'stick');
      if (t.clientX < window.innerWidth * 0.42 && !usingStick) {
        this.touches.set(t.identifier, { kind: 'stick', ox: t.clientX, oy: t.clientY });
        this.stick.style.left = `${t.clientX}px`;
        this.stick.style.top = `${t.clientY}px`;
        this.knob.style.transform = 'translate(-50%, -50%)';
        this.stick.classList.remove('hidden');
        this.input.analog.active = true;
      } else {
        this.touches.set(t.identifier, { kind: 'look', x: t.clientX, y: t.clientY });
      }
    }
  }

  _move(e) {
    if (e.cancelable) e.preventDefault();
    if (!this._active()) return;
    for (const t of e.changedTouches) {
      const s = this.touches.get(t.identifier);
      if (!s) continue;
      if (s.kind === 'stick') {
        let dx = t.clientX - s.ox, dy = t.clientY - s.oy;
        const len = Math.hypot(dx, dy);
        if (len > STICK_RADIUS) { dx *= STICK_RADIUS / len; dy *= STICK_RADIUS / len; }
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.input.analog.x = dx / STICK_RADIUS;
        this.input.analog.y = dy / STICK_RADIUS;
      } else if (s.kind === 'look' || (s.kind === 'btn' && (s.id === 'fire' || s.id === 'fire2'))) {
        // dragging on the right side (or on a fire button) turns the camera
        const k = LOOK_SCALE * this.sensitivity;
        this.input.mouseDX += (t.clientX - s.x) * k;
        this.input.mouseDY += (t.clientY - s.y) * k;
        s.x = t.clientX;
        s.y = t.clientY;
      }
    }
  }

  _end(e) {
    if (e.cancelable) e.preventDefault();
    for (const t of e.changedTouches) {
      const s = this.touches.get(t.identifier);
      if (!s) continue;
      this.touches.delete(t.identifier);
      if (s.kind === 'stick') {
        this.stick.classList.add('hidden');
        this.input.analog.active = false;
        this.input.analog.x = this.input.analog.y = 0;
      } else if (s.kind === 'btn') {
        s.el.classList.remove('down');
        if (s.id === 'fire' || s.id === 'fire2') {
          const stillFiring = [...this.touches.values()].some((o) => o.kind === 'btn' && (o.id === 'fire' || o.id === 'fire2'));
          if (!stillFiring) this.input.buttons.delete(0);
        } else if (s.id === 'score') this.input.keys.delete('Tab');
      }
    }
  }
}
