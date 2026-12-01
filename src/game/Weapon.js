import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, damp, lerp, DEG } from '../utils/helpers.js';

// ---------------------------------------------------------------------------
// Weapon definitions
// spread values are cone half-angles in radians. recoil pattern values in degrees.
// ---------------------------------------------------------------------------

function pattern({ shots, up, upMax, plateau, side, freq, drift = 0 }) {
  const out = [];
  let pitch = 0;
  for (let i = 0; i < shots; i++) {
    pitch += i < upMax ? up * (1 - i / (upMax * 2.2)) : plateau;
    const sway = i > upMax - 2 ? Math.sin((i - upMax + 2) * freq) * side * Math.min(1, (i - upMax + 2) / 4) : (i % 2 ? 0.08 : -0.08) * side * 0.4;
    out.push([sway + drift * i, pitch]);
  }
  return out;
}

export const WEAPONS = {
  ak47: {
    id: 'ak47', name: 'AK-47', slot: 1, kind: 'rifle', damage: 36, headMult: 4, armorPen: 0.775, rangeMod: 0.98,
    rpm: 600, auto: true, mag: 30, reserve: 90, reload: 2.45, draw: 0.75, spread: 0.0028, moveInacc: 0.11, airInacc: 0.32,
    crouchMul: 0.75, speedMul: 0.86, adsZoom: 0.8, kick: 0.55, viewRatio: 0.5, recover: 11,
    recoil: pattern({ shots: 30, up: 0.95, upMax: 9, plateau: 0.1, side: 2.3, freq: 0.42, drift: -0.02 }),
  },
  m4a1: {
    id: 'm4a1', name: 'M4A1', slot: 2, kind: 'rifle', damage: 33, headMult: 4, armorPen: 0.7, rangeMod: 0.97,
    rpm: 666, auto: true, mag: 30, reserve: 90, reload: 3.0, draw: 0.75, spread: 0.0024, moveInacc: 0.095, airInacc: 0.3,
    crouchMul: 0.75, speedMul: 0.9, adsZoom: 0.8, kick: 0.4, viewRatio: 0.5, recover: 12,
    recoil: pattern({ shots: 30, up: 0.75, upMax: 9, plateau: 0.07, side: 1.7, freq: 0.38, drift: 0.015 }),
  },
  awp: {
    id: 'awp', name: 'AWP', slot: 3, kind: 'sniper', damage: 115, headMult: 4, armorPen: 0.975, rangeMod: 0.99,
    rpm: 41, auto: false, mag: 5, reserve: 30, reload: 3.6, draw: 1.0, spread: 0.0006, unscopedSpread: 0.09, moveInacc: 0.22, airInacc: 0.45,
    crouchMul: 0.8, speedMul: 0.8, zoomLevels: [40, 14], kick: 1.3, viewRatio: 1, recover: 5,
    recoil: [[0, 3.2]],
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', slot: 4, kind: 'pistol', damage: 53, headMult: 4, armorPen: 0.93, rangeMod: 0.81,
    rpm: 267, auto: false, mag: 7, reserve: 35, reload: 2.2, draw: 0.55, spread: 0.004, moveInacc: 0.07, airInacc: 0.25,
    crouchMul: 0.8, speedMul: 0.92, adsZoom: 0.85, kick: 1.0, viewRatio: 0.6, recover: 4.2,
    recoil: pattern({ shots: 7, up: 3.2, upMax: 7, plateau: 0, side: 0.8, freq: 1.3 }),
  },
  glock: {
    id: 'glock', name: 'Glock-18', slot: 5, kind: 'pistol', damage: 30, headMult: 4, armorPen: 0.47, rangeMod: 0.85,
    rpm: 400, auto: false, mag: 20, reserve: 120, reload: 2.2, draw: 0.5, spread: 0.005, moveInacc: 0.045, airInacc: 0.2,
    crouchMul: 0.85, speedMul: 1.0, adsZoom: 0.85, kick: 0.35, viewRatio: 0.55, recover: 9,
    recoil: pattern({ shots: 20, up: 0.9, upMax: 6, plateau: 0.2, side: 0.9, freq: 0.9 }),
  },
};

export const WEAPON_ORDER = ['ak47', 'm4a1', 'awp', 'deagle', 'glock'];
export const RUN_SPEED = 6.2;

/** Sample the recoil pattern at a fractional shot index. Returns [yawDeg, pitchDeg]. */
export function samplePattern(def, idx) {
  const p = def.recoil;
  if (idx <= 0) return [0, 0];
  const i = Math.min(Math.floor(idx), p.length - 1);
  const f = idx - Math.floor(idx);
  const a = i === 0 ? [0, 0] : p[i - 1];
  const b = p[i];
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
}

/** Random direction within a cone around `dir` (in place). Center-biased like most shooters. */
export function applySpread(dir, spread) {
  if (spread <= 0) return dir;
  const r = spread * Math.random();
  const a = Math.random() * Math.PI * 2;
  const up = Math.abs(dir.y) > 0.99 ? _x.set(1, 0, 0) : _y.set(0, 1, 0);
  _right.crossVectors(dir, up).normalize();
  _up.crossVectors(_right, dir).normalize();
  dir.addScaledVector(_right, Math.cos(a) * r).addScaledVector(_up, Math.sin(a) * r).normalize();
  return dir;
}
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Procedural weapon models (also used, simplified, on bots)
// ---------------------------------------------------------------------------

const M = {};
function materials() {
  if (M.ready) return M;
  M.steel = new THREE.MeshStandardMaterial({ color: 0x45484d, roughness: 0.36, metalness: 0.7 });
  M.black = new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.62, metalness: 0.3 });
  M.wood = new THREE.MeshStandardMaterial({ color: 0x8a4a22, roughness: 0.42, metalness: 0.05 });
  M.green = new THREE.MeshStandardMaterial({ color: 0x56644a, roughness: 0.6, metalness: 0.15 });
  M.silver = new THREE.MeshStandardMaterial({ color: 0xc8c8c4, roughness: 0.28, metalness: 0.85 });
  M.glove = new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 0.9 });
  M.lens = new THREE.MeshStandardMaterial({ color: 0x223a55, roughness: 0.1, metalness: 0.6, emissive: 0x0a1a2a });
  M.ready = true;
  return M;
}

/** Bevelled box: rounded edges catch highlights and read far less "blocky" than hard boxes. */
export function roundedBox(w, h, d, bevel = 0.22) {
  return new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * bevel);
}

function box(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(roundedBox(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
function cyl(parent, mat, r, len, x, y, z, seg = 10, r2 = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r2, len, seg), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/**
 * Build a weapon model. Gun points down -Z; origin is at the top of the pistol grip.
 * Returns { group, mag, muzzle, bolt, leftHand }
 */
export function buildWeaponModel(id) {
  const m = materials();
  const g = new THREE.Group();
  const mag = new THREE.Group();
  const muzzle = new THREE.Object3D();
  let bolt = null;
  const leftHand = new THREE.Vector3(0, -0.02, -0.32);
  g.add(mag);
  g.add(muzzle);

  if (id === 'ak47') {
    box(g, m.steel, 0.058, 0.07, 0.34, 0, 0.02, -0.09);
    box(g, m.steel, 0.052, 0.025, 0.3, 0, 0.065, -0.08);
    box(g, m.wood, 0.048, 0.085, 0.27, 0, 0.0, 0.2, -0.1);
    box(g, m.black, 0.05, 0.11, 0.025, 0, -0.01, 0.34, -0.1);
    box(g, m.wood, 0.036, 0.1, 0.05, 0, -0.07, 0.035, 0.32);
    box(g, m.wood, 0.066, 0.06, 0.2, 0, 0.015, -0.35);
    box(g, m.wood, 0.05, 0.034, 0.16, 0, 0.062, -0.34);
    cyl(g, m.steel, 0.011, 0.22, 0, 0.06, -0.52);
    cyl(g, m.steel, 0.012, 0.34, 0, 0.02, -0.6);
    box(g, m.steel, 0.012, 0.045, 0.02, 0, 0.055, -0.72);
    cyl(g, m.black, 0.017, 0.06, 0, 0.02, -0.79);
    box(g, m.steel, 0.012, 0.03, 0.04, 0, 0.09, -0.06);
    box(mag, m.steel, 0.034, 0.12, 0.07, 0, -0.07, -0.16, -0.22);
    box(mag, m.steel, 0.033, 0.1, 0.066, 0, -0.165, -0.125, -0.5);
    muzzle.position.set(0, 0.02, -0.83);
    bolt = box(g, m.steel, 0.03, 0.02, 0.04, 0.035, 0.04, -0.05);
    leftHand.set(0, -0.025, -0.33);
  } else if (id === 'm4a1') {
    box(g, m.black, 0.054, 0.075, 0.3, 0, 0.025, -0.08);
    box(g, m.black, 0.03, 0.03, 0.26, 0, 0.075, -0.1);
    box(g, m.black, 0.06, 0.07, 0.24, 0, 0.0, 0.2, -0.06);
    box(g, m.black, 0.022, 0.04, 0.17, 0, -0.04, 0.17);
    box(g, m.black, 0.036, 0.1, 0.05, 0, -0.07, 0.03, 0.3);
    box(g, m.steel, 0.068, 0.068, 0.24, 0, 0.022, -0.34);
    box(g, m.black, 0.02, 0.02, 0.22, 0, 0.065, -0.34);
    cyl(g, m.steel, 0.01, 0.16, 0, 0.022, -0.52);
    cyl(g, m.black, 0.021, 0.22, 0, 0.022, -0.69, 14);
    box(g, m.black, 0.02, 0.04, 0.03, 0, 0.09, 0.0);
    box(mag, m.steel, 0.03, 0.15, 0.062, 0, -0.08, -0.14, -0.1);
    muzzle.position.set(0, 0.022, -0.81);
    bolt = box(g, m.steel, 0.02, 0.015, 0.04, 0.03, 0.05, -0.02);
    leftHand.set(0, -0.015, -0.33);
  } else if (id === 'awp') {
    box(g, m.green, 0.07, 0.085, 0.5, 0, 0.0, -0.05);
    box(g, m.green, 0.06, 0.12, 0.2, 0, -0.01, 0.27);
    box(g, m.black, 0.065, 0.13, 0.03, 0, -0.02, 0.38);
    box(g, m.green, 0.038, 0.1, 0.05, 0, -0.07, 0.07, 0.28);
    box(g, m.green, 0.065, 0.06, 0.24, 0, 0.0, -0.4);
    cyl(g, m.steel, 0.013, 0.48, 0, 0.02, -0.74);
    cyl(g, m.black, 0.022, 0.08, 0, 0.02, -1.0);
    cyl(g, m.black, 0.026, 0.3, 0, 0.1, -0.06, 14);
    cyl(g, m.black, 0.034, 0.06, 0, 0.1, -0.23, 14, 0.028);
    cyl(g, m.black, 0.032, 0.05, 0, 0.1, 0.1, 14);
    const lens = cyl(g, m.lens, 0.03, 0.005, 0, 0.1, -0.262, 14);
    lens.rotation.x = Math.PI / 2;
    box(g, m.black, 0.02, 0.035, 0.03, 0, 0.065, -0.12);
    box(g, m.black, 0.02, 0.035, 0.03, 0, 0.065, 0.02);
    box(mag, m.black, 0.04, 0.07, 0.08, 0, -0.06, -0.12);
    bolt = new THREE.Group();
    bolt.position.set(0.04, 0.035, 0.08);
    box(bolt, m.steel, 0.07, 0.012, 0.012, 0.035, 0, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), m.steel);
    knob.position.set(0.07, 0, 0);
    bolt.add(knob);
    g.add(bolt);
    muzzle.position.set(0, 0.02, -1.05);
    leftHand.set(0, -0.03, -0.4);
  } else if (id === 'deagle') {
    box(g, m.silver, 0.034, 0.042, 0.22, 0, 0.055, -0.07);
    box(g, m.silver, 0.03, 0.03, 0.17, 0, 0.018, -0.07);
    box(g, m.black, 0.033, 0.11, 0.055, 0, -0.045, 0.02, 0.2);
    box(g, m.silver, 0.008, 0.012, 0.012, 0, 0.082, -0.17);
    box(g, m.silver, 0.03, 0.012, 0.02, 0, 0.082, 0.03);
    box(g, m.silver, 0.006, 0.03, 0.04, 0, -0.005, -0.02);
    box(mag, m.steel, 0.028, 0.025, 0.05, 0, -0.1, 0.04, 0.2);
    muzzle.position.set(0, 0.055, -0.19);
    bolt = box(g, m.silver, 0.035, 0.015, 0.06, 0, 0.08, 0.01);
    leftHand.set(0.0, -0.06, 0.02);
  } else if (id === 'glock') {
    box(g, m.black, 0.028, 0.035, 0.18, 0, 0.05, -0.05);
    box(g, m.black, 0.026, 0.028, 0.15, 0, 0.02, -0.06);
    box(g, m.black, 0.028, 0.1, 0.05, 0, -0.04, 0.02, 0.22);
    box(g, m.steel, 0.006, 0.01, 0.01, 0, 0.072, -0.13);
    box(g, m.steel, 0.004, 0.025, 0.035, 0, 0.0, -0.02);
    box(mag, m.steel, 0.024, 0.02, 0.045, 0, -0.095, 0.04, 0.22);
    muzzle.position.set(0, 0.05, -0.15);
    bolt = box(g, m.black, 0.029, 0.012, 0.07, 0, 0.068, 0.0);
    leftHand.set(0.0, -0.06, 0.02);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { group: g, mag, muzzle, bolt, leftHand };
}

/** Arms holding the gun (first person only). */
function buildArms(sleeveMat, weaponModel, kind) {
  const m = materials();
  const arms = new THREE.Group();
  const limb = (from, to, thickness, mat) => {
    const len = from.distanceTo(to);
    const mesh = new THREE.Mesh(roundedBox(thickness, thickness, len, 0.4), mat);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to);
    arms.add(mesh);
    return mesh;
  };
  // right hand on the grip
  const rHand = new THREE.Vector3(0, -0.06, 0.04);
  box(arms, m.glove, 0.06, 0.075, 0.09, rHand.x + 0.005, rHand.y, rHand.z, 0.3);
  limb(new THREE.Vector3(0.03, -0.09, 0.08), new THREE.Vector3(0.12, -0.2, 0.42), 0.075, sleeveMat);
  // left hand
  const lh = weaponModel.leftHand;
  if (kind === 'pistol') {
    box(arms, m.glove, 0.055, 0.07, 0.085, -0.03, lh.y, lh.z + 0.01, 0.3, 0, -0.3);
    limb(new THREE.Vector3(-0.05, -0.09, 0.07), new THREE.Vector3(-0.2, -0.22, 0.42), 0.072, sleeveMat);
  } else {
    box(arms, m.glove, 0.065, 0.05, 0.11, 0, lh.y - 0.02, lh.z, 0, 0, 0.2);
    limb(new THREE.Vector3(-0.02, lh.y - 0.05, lh.z + 0.03), new THREE.Vector3(-0.2, -0.24, lh.z + 0.42), 0.075, sleeveMat);
  }
  arms.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return arms;
}

// ---------------------------------------------------------------------------
// Player weapon system: inventory, firing, recoil, reload and viewmodel animation
// ---------------------------------------------------------------------------

// viewmodel is drawn at VM_SCALE so the gun sits naturally in the lower-right corner
const VM_SCALE = 0.56;
const HIP = {
  rifle: new THREE.Vector3(0.1, -0.102, -0.26),
  sniper: new THREE.Vector3(0.1, -0.104, -0.25),
  pistol: new THREE.Vector3(0.085, -0.088, -0.29),
};
const ADS = {
  rifle: new THREE.Vector3(0, -0.066, -0.19),
  sniper: new THREE.Vector3(0, -0.07, -0.19),
  pistol: new THREE.Vector3(0, -0.054, -0.25),
};

const smooth = (a, b, t) => {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.vmScene.add(this.vmCamera);
    this.vmHemi = new THREE.HemisphereLight(0xdfe8ff, 0x6b5a44, 1.6);
    this.vmSun = new THREE.DirectionalLight(0xfff1d8, 2.2);
    this.vmSun.position.set(-1, 2, 1);
    this.vmScene.add(this.vmHemi, this.vmSun);

    // soft studio reflections so metal parts read well without an HDR file
    const pmrem = new THREE.PMREMGenerator(game.renderer);
    this.vmScene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.vmScene.environmentIntensity = 0.55;
    pmrem.dispose();

    this.root = new THREE.Group();
    this.root.scale.setScalar(VM_SCALE);
    this.vmCamera.add(this.root);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: game.textures.flash, color: new THREE.Color(4, 3.2, 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.flash.visible = false;
    this.flash.scale.set(0.2, 0.2, 1);

    this.sleeveMat = new THREE.MeshStandardMaterial({ color: 0x33415a, roughness: 0.9 });
    this.models = {};
    for (const id of WEAPON_ORDER) {
      const model = buildWeaponModel(id);
      const holder = new THREE.Group();
      holder.add(model.group);
      holder.add(buildArms(this.sleeveMat, model, WEAPONS[id].kind));
      holder.visible = false;
      this.root.add(holder);
      this.models[id] = { ...model, holder };
    }
    this.state = {};
    this.reset();
  }

  setSleeveColor(team) {
    this.sleeveMat.color.set(team === 1 ? 0x33415a : 0x8a6f4b);
  }

  reset(infiniteReserve = false) {
    this.infinite = infiniteReserve;
    for (const id of WEAPON_ORDER) {
      const d = WEAPONS[id];
      this.state[id] = { mag: d.mag, reserve: d.reserve };
    }
    if (this.currentId) this.models[this.currentId].holder.visible = false;
    this.currentId = null;
    this.lastId = 'deagle';
    this.cooldown = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.recoilIdx = 0;
    this.lastShotTime = -1;
    this.triggerHeld = false;
    this.zoomLevel = 0;
    this.resumeZoom = 0;
    this.ads = 0;
    this.kick = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bobPhase = 0;
    this.flashTimer = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.headshotsHit = 0;
    this.autoReloadTimer = 0;
    this.equip('ak47', true);
  }

  /** Full ammo and a fresh draw after respawning (keeps stats and selected weapon). */
  refill() {
    for (const id of WEAPON_ORDER) {
      const d = WEAPONS[id];
      this.state[id] = { mag: d.mag, reserve: d.reserve };
    }
    this.reloading = false;
    this.recoilIdx = 0;
    this.zoomLevel = 0;
    this.resumeZoom = 0;
    this.cooldown = 0;
    this.autoReloadTimer = 0;
    this.drawT = 0;
    this.models[this.currentId].mag.position.set(0, 0, 0);
    this.models[this.currentId].mag.visible = true;
    this.game.hud.setWeapon(this.def, this.ammo, this.infinite);
  }

  get def() { return WEAPONS[this.currentId]; }
  get ammo() { return this.state[this.currentId]; }

  equip(id, instant = false) {
    if (id === this.currentId) return;
    if (this.currentId) {
      this.models[this.currentId].holder.visible = false;
      this.lastId = this.currentId;
    }
    this.currentId = id;
    const model = this.models[id];
    model.holder.visible = true;
    model.muzzle.add(this.flash);
    model.mag.position.set(0, 0, 0);
    this.reloading = false;
    this.zoomLevel = 0;
    this.resumeZoom = 0;
    this.recoilIdx = 0;
    this.drawT = instant ? 1 : 0;
    this.cooldown = Math.max(this.cooldown, instant ? 0 : this.def.draw * 0.6);
    if (!instant) this.game.audio.foley('switch');
    this.game.hud.setWeapon(this.def, this.ammo, this.infinite);
  }

  startReload() {
    const d = this.def;
    const a = this.ammo;
    if (this.reloading || a.mag >= d.mag || (a.reserve <= 0 && !this.infinite)) return;
    this.reloading = true;
    this.reloadT = 0;
    this.zoomLevel = 0;
    this.resumeZoom = 0;
    this._reloadSounds = { magOut: false, magIn: false, bolt: false };
  }

  _finishReload() {
    const d = this.def;
    const a = this.ammo;
    const need = d.mag - a.mag;
    const take = this.infinite ? need : Math.min(need, a.reserve);
    a.mag += take;
    if (!this.infinite) a.reserve -= take;
    this.reloading = false;
    this.game.hud.setAmmo(a, this.infinite);
  }

  /** Current inaccuracy (radians) based on movement state. */
  currentSpread(player) {
    const d = this.def;
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const maxSpeed = RUN_SPEED * d.speedMul;
    const moveFrac = clamp((speed - maxSpeed * 0.34) / (maxSpeed * 0.66), 0, 1);
    let s = d.kind === 'sniper' && this.zoomLevel === 0 ? d.unscopedSpread : d.spread;
    s += d.moveInacc * moveFrac * moveFrac;
    if (!player.grounded) s += d.airInacc;
    if (player.crouching && player.grounded) s *= d.crouchMul;
    if (this.ads > 0.5 && d.kind !== 'sniper') s *= 0.8;
    // sustained fire bloom for automatics
    if (d.auto) s += Math.min(this.recoilIdx, 12) * 0.0009;
    return s;
  }

  update(dt, input, player, camera) {
    const d = this.def;
    const a = this.ammo;
    const now = this.game.time;

    // ---- switching ----
    if (player.alive) {
      for (const id of WEAPON_ORDER) if (input.wasPressed(`Digit${WEAPONS[id].slot}`)) this.equip(id);
      if (input.wasPressed('KeyQ')) this.equip(this.lastId);
      const wheel = input.consumeWheel();
      if (wheel) {
        const i = WEAPON_ORDER.indexOf(this.currentId);
        this.equip(WEAPON_ORDER[(i + (wheel > 0 ? 1 : -1) + WEAPON_ORDER.length) % WEAPON_ORDER.length]);
      }
    }
    this.drawT = Math.min(1, this.drawT + dt / this.def.draw);
    this.cooldown = Math.max(0, this.cooldown - dt);

    // ---- reload ----
    if (player.alive && input.wasPressed('KeyR')) this.startReload();
    if (this.reloading) {
      this.reloadT += dt / d.reload;
      const s = this._reloadSounds;
      if (!s.magOut && this.reloadT > 0.22) { s.magOut = true; this.game.audio.foley('magOut'); }
      if (!s.magIn && this.reloadT > 0.62) { s.magIn = true; this.game.audio.foley('magIn'); }
      if (!s.bolt && this.reloadT > 0.84 && d.kind !== 'pistol') { s.bolt = true; this.game.audio.foley('bolt'); }
      if (this.reloadT >= 1) this._finishReload();
    }

    // ---- aim / scope ----
    if (player.alive && !this.reloading) {
      if (d.kind === 'sniper') {
        if (input.wasButtonPressed(2)) {
          this.zoomLevel = (this.zoomLevel + 1) % (d.zoomLevels.length + 1);
          this.resumeZoom = 0;
          this.game.audio.foley('switch');
        }
        if (this.resumeZoom && this.cooldown <= 0 && !this.reloading) {
          this.zoomLevel = this.resumeZoom;
          this.resumeZoom = 0;
        }
      } else {
        this.zoomLevel = input.isButtonDown(2) ? 1 : 0;
      }
    }
    if (!player.alive) this.zoomLevel = 0;
    this.ads = damp(this.ads, this.zoomLevel > 0 ? 1 : 0, 16, dt);
    if (d.kind === 'sniper') camera.zoomFov = this.zoomLevel ? d.zoomLevels[this.zoomLevel - 1] : null;
    else camera.zoomFov = this.zoomLevel ? camera.baseVerticalFov() * d.adsZoom : null;
    const scoped = d.kind === 'sniper' && this.zoomLevel > 0 && this.ads > 0.6;
    this.root.visible = !scoped && player.alive;
    this.game.hud.setScope(scoped);

    // ---- firing ----
    const trigger = player.alive && input.isButtonDown(0);
    if (!trigger) this.triggerHeld = false;
    if (trigger && !this.reloading && this.drawT >= 0.7 && this.cooldown <= 0) {
      if (a.mag <= 0) {
        if (!this.triggerHeld) {
          this.game.audio.dryFire();
          if (a.reserve > 0 || this.infinite) this.startReload();
        }
        this.triggerHeld = true;
      } else if (d.auto || !this.triggerHeld) {
        this._fire(player, camera);
        this.triggerHeld = true;
      }
    }

    // recoil recovery (after the shot interval passes)
    const sinceShot = now - this.lastShotTime;
    if (sinceShot > 60 / d.rpm + 0.02) this.recoilIdx = Math.max(0, this.recoilIdx - dt * d.recover);
    const [ry, rp] = samplePattern(d, this.recoilIdx);
    camera.recoilPitch = damp(camera.recoilPitch || 0, rp * DEG * d.viewRatio * (d.kind === 'sniper' ? 0 : 1), 30, dt);
    camera.recoilYaw = damp(camera.recoilYaw || 0, ry * DEG * d.viewRatio * (d.kind === 'sniper' ? 0 : 1), 30, dt);

    this.flashTimer -= dt;
    this.flash.visible = this.flashTimer > 0;

    this._animate(dt, input, player);
    this.game.hud.setCrosshairSpread(this.currentSpread(player), camera.camera.fov, d.kind === 'sniper' && !scoped);
  }

  _fire(player, camera) {
    const d = this.def;
    const a = this.ammo;
    a.mag--;
    this.cooldown = 60 / d.rpm;
    this.lastShotTime = this.game.time;
    this.shotsFired++;

    // aim + recoil pattern + random inaccuracy
    const [ry, rp] = samplePattern(d, this.recoilIdx);
    const dir = new THREE.Vector3();
    const pitch = camera.pitch + (d.kind === 'sniper' ? 0 : rp * DEG);
    const yaw = camera.yaw + (d.kind === 'sniper' ? 0 : ry * DEG);
    const cp = Math.cos(pitch);
    dir.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    applySpread(dir, this.currentSpread(player));
    this.recoilIdx = Math.min(this.recoilIdx + 1, d.recoil.length);

    const eye = player.eyePosition();
    // tracer starts near the barrel (bottom-right of the screen) when not aiming
    const muzzleWorld = eye.clone()
      .addScaledVector(camera.aimDirection(new THREE.Vector3()), 0.6)
      .add(new THREE.Vector3(Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)).multiplyScalar(this.ads > 0.5 ? 0 : 0.14))
      .add(new THREE.Vector3(0, this.ads > 0.5 ? -0.08 : -0.14, 0));
    const hit = this.game.fireHitscan(player, eye, dir, d, muzzleWorld);
    if (hit && hit.target) {
      this.shotsHit++;
      if (hit.part === 'head') this.headshotsHit++;
    }

    // visual punch, kick, flash, sound
    if (d.kind === 'sniper') {
      camera.addPunch(d.recoil[0][1] * DEG * 0.6, 0);
      this.resumeZoom = this.zoomLevel;
      this.zoomLevel = 0;
    } else if (d.kind === 'pistol') {
      camera.addPunch(rp * DEG * 0.15 + 0.6 * DEG, 0);
    }
    camera.shake += d.kind === 'sniper' ? 0.012 : 0.003;
    this.kick = Math.min(1.6, this.kick + d.kick);
    this.flashTimer = 0.05;
    this.flash.material.rotation = Math.random() * Math.PI;
    const s = (d.kind === 'pistol' ? 0.16 : 0.24) * (0.8 + Math.random() * 0.4);
    this.flash.scale.set(s, s, 1);
    this.game.audio.gunshot(d.id);
    this.game.effects.muzzleLight(muzzleWorld);
    this.game.hud.setAmmo(a, this.infinite);
    if (a.mag === 0 && (a.reserve > 0 || this.infinite)) this.autoReloadTimer = 0.25;
  }

  _animate(dt, input, player) {
    const d = this.def;
    const model = this.models[this.currentId];
    const [mdx, mdy] = this.mouseDelta || [0, 0];
    void input;

    // auto reload after emptying the magazine
    if (this.autoReloadTimer > 0) {
      this.autoReloadTimer -= dt;
      if (this.autoReloadTimer <= 0) this.startReload();
    }

    this.kick = damp(this.kick, 0, d.kind === 'sniper' ? 7 : 16, dt);
    this.swayX = damp(this.swayX, clamp(-mdx * 0.0005, -0.04, 0.04), 8, dt);
    this.swayY = damp(this.swayY, clamp(mdy * 0.0005, -0.04, 0.04), 8, dt);
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const speedFrac = clamp(speed / RUN_SPEED, 0, 1) * (player.grounded ? 1 : 0.2);
    this.bobPhase += dt * (4 + speed * 1.4) * (player.grounded ? 1 : 0.2);
    const bobAmt = speedFrac * (1 - this.ads * 0.85);

    const hip = HIP[d.kind];
    const ads = ADS[d.kind];
    const base = new THREE.Vector3().lerpVectors(hip, ads, this.ads);

    // draw animation
    const draw = 1 - smooth(0, 1, this.drawT);
    // reload animation envelope
    let rEnv = 0;
    let magY = 0;
    let magVisible = true;
    if (this.reloading) {
      const t = this.reloadT;
      rEnv = smooth(0, 0.16, t) * (1 - smooth(0.82, 1, t));
      if (t > 0.18 && t < 0.62) {
        const out = smooth(0.18, 0.36, t);
        const back = smooth(0.46, 0.62, t);
        magY = -0.35 * out * (1 - back);
        magVisible = !(t > 0.36 && t < 0.46);
      }
    }
    // AWP bolt cycle after a shot
    let boltEnv = 0;
    if (d.kind === 'sniper' && this.cooldown > 0) {
      const t = 1 - this.cooldown / (60 / d.rpm);
      boltEnv = smooth(0.15, 0.35, t) * (1 - smooth(0.65, 0.9, t));
    }

    const r = this.root;
    r.position.set(
      base.x + Math.sin(this.bobPhase) * 0.011 * bobAmt + this.swayX - rEnv * 0.02,
      base.y - Math.abs(Math.cos(this.bobPhase)) * 0.009 * bobAmt + this.swayY - draw * 0.25 - rEnv * 0.05 - boltEnv * 0.03 - (player.crouching ? 0.008 : 0),
      base.z + this.kick * 0.045,
    );
    r.rotation.set(
      this.kick * 0.07 + draw * -0.9 + rEnv * 0.25 + boltEnv * 0.1 + this.swayY * 2,
      this.swayX * 2 + rEnv * 0.15 + (1 - this.ads) * 0.035,
      rEnv * 0.55 + boltEnv * 0.35 - this.swayX * 1.5,
    );
    model.mag.position.y = magY;
    model.mag.visible = magVisible;
    if (model.bolt) {
      model.bolt.position.z = (model.bolt.userData.z0 ??= model.bolt.position.z) + (d.kind === 'sniper' ? boltEnv * 0.07 : this.kick * 0.03);
      if (d.kind === 'sniper') model.bolt.rotation.z = boltEnv * 1.2;
    }
  }

  /** Update lighting of the viewmodel so it darkens in tunnels / shade. */
  setShade(f) {
    this.vmHemi.intensity = 0.45 + 1.15 * f;
    this.vmSun.intensity = 0.25 + 1.95 * f;
  }
}
