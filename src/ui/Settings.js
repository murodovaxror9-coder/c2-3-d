import { storage } from '../utils/helpers.js';

const KEY = 'dunefire.settings.v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 2.0,
  fov: 100,
  invertY: false,
  quality: 'medium',
  dynamicRes: true,
  resolution: 'native',
  fullscreen: false,
  showFps: true,
  volume: 0.7,
  crosshairColor: '#4cff7a',
  crosshairSize: 7,
  touchSensitivity: 1,
};

const FIELDS = [
  { key: 'sensitivity', label: 'Mouse sensitivity', type: 'range', min: 0.2, max: 8, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: 'touchSensitivity', label: 'Touch look sensitivity', type: 'range', min: 0.3, max: 3, step: 0.05, fmt: (v) => v.toFixed(2), touchOnly: true },
  { key: 'fov', label: 'Field of view (horizontal)', type: 'range', min: 80, max: 115, step: 1, fmt: (v) => `${v}°` },
  { key: 'quality', label: 'Graphics quality', type: 'select', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']] },
  {
    key: 'resolution', label: 'Render resolution', type: 'select',
    options: [['native', 'Native (window)'], ['1080', '1080p'], ['900', '900p'], ['720', '720p'], ['540', '540p']],
  },
  { key: 'volume', label: 'Master volume', type: 'range', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'crosshairSize', label: 'Crosshair size', type: 'range', min: 3, max: 14, step: 1, fmt: (v) => `${v}px` },
  {
    key: 'crosshairColor', label: 'Crosshair colour', type: 'select',
    options: [['#4cff7a', 'Green'], ['#ffffff', 'White'], ['#ffe14c', 'Yellow'], ['#4cd8ff', 'Cyan'], ['#ff4cf0', 'Magenta']],
  },
  { key: 'dynamicRes', label: 'Dynamic resolution (keeps ~60 FPS)', type: 'toggle' },
  { key: 'fullscreen', label: 'Fullscreen', type: 'toggle' },
  { key: 'showFps', label: 'Show FPS counter', type: 'toggle' },
  { key: 'invertY', label: 'Invert mouse Y', type: 'toggle' },
];

/** Persistent settings model + the settings form UI. */
export class Settings {
  constructor(onChange, { touch = false } = {}) {
    this.onChange = onChange;
    this.touch = touch;
    // phones start on Low; anything the player saved still wins
    this.defaults = { ...DEFAULT_SETTINGS, ...(touch ? { quality: 'low' } : {}) };
    this.values = { ...this.defaults, ...storage.get(KEY, {}) };
    this.values.fullscreen = !!document.fullscreenElement;
    this.form = document.getElementById('settings-form');
    this.inputs = {};
    this._build();
    document.addEventListener('fullscreenchange', () => {
      const fs = !!document.fullscreenElement;
      this.values.fullscreen = fs;
      if (this.inputs.fullscreen) this.inputs.fullscreen.checked = fs;
      if (fs && navigator.keyboard?.lock) {
        // Lets Ctrl+W / Ctrl+D etc. reach the game in fullscreen (Chromium browsers).
        navigator.keyboard.lock(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyR', 'KeyQ', 'Tab', 'Space',
          'ControlLeft', 'ControlRight', 'ShiftLeft', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']).catch(() => {});
      }
    });
  }

  _build() {
    this.form.innerHTML = '';
    for (const f of FIELDS) {
      if (f.touchOnly && !this.touch) continue;
      const v = this.values[f.key];
      if (f.type === 'toggle') {
        const label = document.createElement('label');
        label.className = 'toggle';
        label.innerHTML = `<span>${f.label}</span>`;
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!v;
        input.addEventListener('change', () => this.set(f.key, input.checked));
        label.appendChild(input);
        this.form.appendChild(label);
        this.inputs[f.key] = input;
        continue;
      }
      const row = document.createElement('div');
      row.className = 'row';
      const head = document.createElement('div');
      head.className = 'row-head';
      head.innerHTML = `<span>${f.label}</span><b></b>`;
      const out = head.querySelector('b');
      row.appendChild(head);
      let input;
      if (f.type === 'range') {
        input = document.createElement('input');
        input.type = 'range';
        input.min = f.min;
        input.max = f.max;
        input.step = f.step;
        input.value = v;
        out.textContent = f.fmt(Number(v));
        input.addEventListener('input', () => {
          const n = Number(input.value);
          out.textContent = f.fmt(n);
          this.set(f.key, n);
        });
      } else {
        input = document.createElement('select');
        for (const [val, text] of f.options) {
          const o = document.createElement('option');
          o.value = val;
          o.textContent = text;
          input.appendChild(o);
        }
        input.value = v;
        input.addEventListener('change', () => this.set(f.key, input.value));
      }
      row.appendChild(input);
      this.form.appendChild(row);
      this.inputs[f.key] = input;
    }
  }

  set(key, value) {
    this.values[key] = value;
    if (key === 'fullscreen') this._fullscreen(value);
    storage.set(KEY, { ...this.values, fullscreen: false });
    this.onChange(this.values, key);
  }

  _fullscreen(on) {
    try {
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => { this.inputs.fullscreen.checked = false; });
      else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch {
      this.inputs.fullscreen.checked = false;
    }
  }

  reset() {
    const fs = this.values.fullscreen;
    this.values = { ...this.defaults, fullscreen: fs };
    storage.set(KEY, { ...this.values, fullscreen: false });
    this._build();
    this.onChange(this.values, 'reset');
  }
}
