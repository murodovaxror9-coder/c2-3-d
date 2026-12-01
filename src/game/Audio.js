// Procedural sound engine built on the Web Audio API. No audio files are needed:
// gunshots, reloads, footsteps and UI sounds are synthesized from noise and oscillators.

const GUN_PROFILES = {
  ak47: { len: 0.34, lp: 3200, q: 0.8, thump: 95, thumpGain: 1.0, crack: 0.75, gain: 0.85, tail: 0.5 },
  m4a1: { len: 0.2, lp: 1500, q: 0.6, thump: 120, thumpGain: 0.55, crack: 0.12, gain: 0.55, tail: 0.25 },
  awp: { len: 0.85, lp: 4200, q: 0.9, thump: 62, thumpGain: 1.4, crack: 1.0, gain: 1.1, tail: 1.0 },
  deagle: { len: 0.45, lp: 2800, q: 0.9, thump: 85, thumpGain: 1.2, crack: 0.9, gain: 0.95, tail: 0.7 },
  glock: { len: 0.18, lp: 4600, q: 0.7, thump: 150, thumpGain: 0.5, crack: 0.6, gain: 0.6, tail: 0.3 },
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.listener = { x: 0, y: 0, z: 0 };
    this._ambient = null;
  }

  /** Must be called from a user gesture (click / key). Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.ratio.value = 4;
      this.master.connect(this.compressor).connect(this.ctx.destination);
      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = this._impulse(1.6, 2.6);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.35;
      this.reverbSend.connect(this.reverb).connect(this.master);
      this.noise = this._noiseBuffer(2);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  _noiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _impulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  setListener(position, forward) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    this.listener.x = position.x; this.listener.y = position.y; this.listener.z = position.z;
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(position.x, t);
      l.positionY.setValueAtTime(position.y, t);
      l.positionZ.setValueAtTime(position.z, t);
      l.forwardX.setValueAtTime(forward.x, t);
      l.forwardY.setValueAtTime(forward.y, t);
      l.forwardZ.setValueAtTime(forward.z, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(position.x, position.y, position.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  /** Output node: spatial panner when a world position is given, otherwise direct to master. */
  _out(pos, { ref = 3, rolloff = 1.1, reverb = 0 } = {}) {
    const g = this.ctx.createGain();
    let node = g;
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = ref;
      p.rolloffFactor = rolloff;
      p.maxDistance = 200;
      if (p.positionX) {
        p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      } else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(p);
      p.connect(this.master);
      node = g;
    } else {
      g.connect(this.master);
    }
    if (reverb > 0) {
      const s = this.ctx.createGain();
      s.gain.value = reverb;
      g.connect(s).connect(this.reverbSend);
    }
    return node;
  }

  _distance(pos) {
    if (!pos) return 0;
    return Math.hypot(pos.x - this.listener.x, pos.y - this.listener.y, pos.z - this.listener.z);
  }

  _noiseBurst(dest, t, dur, type, freq, q, gain, attack = 0.002) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5, dur + 0.05);
    return f;
  }

  _tone(dest, t, dur, f0, f1, gain, type = 'sine') {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  gunshot(weaponId, pos = null) {
    if (!this.ctx) return;
    const pr = GUN_PROFILES[weaponId] || GUN_PROFILES.ak47;
    const t = this.ctx.currentTime;
    const dist = this._distance(pos);
    // distant shots lose their high end
    const lpMul = pos ? Math.max(0.18, 1 - dist / 90) : 1;
    const out = this._out(pos, { ref: 6, rolloff: 0.9, reverb: pr.tail * (pos ? 1.3 : 0.8) });
    out.gain.value = pr.gain;
    this._noiseBurst(out, t, pr.len, 'lowpass', pr.lp * lpMul, pr.q, 0.9);
    if (pr.crack > 0) this._noiseBurst(out, t, 0.045, 'highpass', 2500 * lpMul + 400, 0.7, pr.crack * 0.7, 0.001);
    this._tone(out, t, 0.16, pr.thump * 1.8, pr.thump * 0.5, pr.thumpGain * 0.8);
    // mechanical click
    if (!pos) this._noiseBurst(out, t + 0.01, 0.03, 'bandpass', 3800, 4, 0.15);
  }

  dryFire() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    this._noiseBurst(out, t, 0.04, 'bandpass', 2600, 6, 0.35);
  }

  /** Reload foley: 'magOut' | 'magIn' | 'bolt' | 'switch' */
  foley(kind, pos = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(pos, { ref: 2, rolloff: 1.6 });
    if (kind === 'magOut') {
      this._noiseBurst(out, t, 0.06, 'bandpass', 1800, 3, 0.5);
      this._noiseBurst(out, t + 0.05, 0.08, 'bandpass', 900, 2, 0.3);
    } else if (kind === 'magIn') {
      this._noiseBurst(out, t, 0.05, 'bandpass', 2200, 4, 0.6);
      this._noiseBurst(out, t + 0.06, 0.04, 'bandpass', 3200, 6, 0.55);
    } else if (kind === 'bolt') {
      this._noiseBurst(out, t, 0.05, 'bandpass', 2600, 5, 0.6);
      this._noiseBurst(out, t + 0.12, 0.06, 'bandpass', 1900, 5, 0.65);
    } else if (kind === 'switch') {
      this._noiseBurst(out, t, 0.05, 'bandpass', 1500, 3, 0.35);
      this._noiseBurst(out, t + 0.08, 0.04, 'bandpass', 2800, 5, 0.25);
    }
  }

  footstep(pos = null, surface = 'sand', loud = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(pos, { ref: 2.5, rolloff: 1.4 });
    out.gain.value = (pos ? 0.9 : 0.35) * loud;
    const f = surface === 'hard' ? 900 : 420;
    this._noiseBurst(out, t, 0.08, 'bandpass', f + Math.random() * 200, 1.2, 0.8);
    this._noiseBurst(out, t + 0.03, 0.06, 'lowpass', 300, 1, 0.5);
  }

  land() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = 0.5;
    this._noiseBurst(out, t, 0.12, 'lowpass', 400, 1, 0.9);
  }

  hitmarker(headshot = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = 0.35;
    if (headshot) {
      this._tone(out, t, 0.18, 2400, 1800, 0.6, 'triangle');
      this._noiseBurst(out, t, 0.05, 'highpass', 5000, 1, 0.5);
    } else {
      this._noiseBurst(out, t, 0.05, 'bandpass', 1400, 2, 0.8);
    }
  }

  impact(pos, surface) {
    if (!this.ctx) return;
    if (this._distance(pos) > 40) return;
    const t = this.ctx.currentTime;
    const out = this._out(pos, { ref: 1.5, rolloff: 1.8 });
    out.gain.value = 0.4;
    const f = surface === 'metal' ? 3500 : surface === 'wood' ? 1200 : 2000;
    this._noiseBurst(out, t, surface === 'metal' ? 0.12 : 0.05, 'bandpass', f, surface === 'metal' ? 8 : 2, 0.6);
  }

  hurt() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = 0.5;
    this._tone(out, t, 0.12, 180, 90, 0.7, 'triangle');
    this._noiseBurst(out, t, 0.1, 'lowpass', 700, 1, 0.6);
  }

  death(pos = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(pos, { ref: 2, rolloff: 1.4 });
    out.gain.value = 0.5;
    this._tone(out, t, 0.35, 220, 70, 0.5, 'sawtooth');
    this._noiseBurst(out, t + 0.15, 0.2, 'lowpass', 300, 1, 0.8);
  }

  killConfirm() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = 0.25;
    this._tone(out, t, 0.09, 880, 880, 0.5, 'square');
    this._tone(out, t + 0.08, 0.14, 1320, 1320, 0.45, 'square');
  }

  ui(kind = 'click') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = kind === 'hover' ? 0.06 : 0.16;
    this._tone(out, t, kind === 'hover' ? 0.04 : 0.08, kind === 'hover' ? 1800 : 1100, kind === 'hover' ? 1700 : 700, 0.5, 'triangle');
  }

  matchEnd(win) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const out = this._out(null);
    out.gain.value = 0.25;
    const notes = win ? [523, 659, 784, 1046] : [392, 349, 311, 262];
    notes.forEach((n, i) => this._tone(out, t + i * 0.16, 0.3, n, n, 0.5, 'triangle'));
  }

  startAmbient() {
    if (!this.ctx || this._ambient) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    // slow gusts
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.03;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(f).connect(g).connect(this.master);
    src.start();
    lfo.start();
    this._ambient = { src, lfo };
  }

  stopAmbient() {
    if (!this._ambient) return;
    this._ambient.src.stop();
    this._ambient.lfo.stop();
    this._ambient = null;
  }
}
