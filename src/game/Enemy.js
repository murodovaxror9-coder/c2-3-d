import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Combatant, STAND_HEIGHT } from './Entity.js';
import { buildWeaponModel, roundedBox, WEAPONS } from './Weapon.js';
import { damp, lerp } from '../utils/helpers.js';

const LOOKS = {
  0: { shirt: 0x9a7b55, pants: 0x4d4234, vest: 0x5b5638, head: 0x1f1d1b, helmet: null },
  1: { shirt: 0x34425b, pants: 0x2a3140, vest: 0x1f262e, head: 0xc49a7c, helmet: 0x4b5547 },
};
const matCache = new Map();
function mat(color, rough = 0.85) {
  const key = `${color}-${rough}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough }));
  return matCache.get(key);
}

// One shared vertex-coloured material for every bot: each body part collapses into a single mesh.
const BOT_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 });

/**
 * Merge every mesh of a group into ONE mesh, baking each part's material colour into vertex colours.
 * A bot is then 4 draw calls (2 legs, torso, arms+gun) instead of ~16.
 */
function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const parts = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const c = o.material.color;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  });
  const out = new THREE.Group();
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), BOT_MATERIAL);
  mesh.castShadow = true;
  out.add(mesh);
  return out;
}

function part(parent, geom, material, x, y, z) {
  const m = new THREE.Mesh(geom, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A bot combatant with a low-poly soldier model and procedural animation. */
export class Bot extends Combatant {
  constructor({ name, team, weaponId, difficulty }) {
    super({ name, team, isPlayer: false });
    this.weaponId = weaponId;
    this.difficulty = difficulty;
    this.mag = WEAPONS[weaponId].mag;
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.walkPhase = Math.random() * 10;
    this.deathT = 0;
    this.stepDist = 0;
    this.moveSpeed = 0;
    this.buildModel();
  }

  buildModel() {
    const look = LOOKS[this.team];
    const root = new THREE.Group();
    root.name = `bot-${this.name}`;
    root.rotation.order = 'YXZ';

    // legs (separately animated)
    this.legs = [];
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.12, 0.88, 0);
      const leg = new THREE.Group();
      part(leg, roundedBox(0.17, 0.82, 0.19), mat(look.pants), 0, -0.41, 0);
      part(leg, roundedBox(0.18, 0.12, 0.28), mat(0x1b1a18), 0, -0.82, -0.04);
      const merged = mergeByMaterial(leg);
      pivot.add(merged);
      root.add(pivot);
      this.legs.push(pivot);
    }

    // upper body (torso + head) merged
    const upper = new THREE.Group();
    part(upper, roundedBox(0.44, 0.6, 0.25), mat(look.shirt), 0, 1.18, 0);
    part(upper, roundedBox(0.47, 0.42, 0.3), mat(look.vest), 0, 1.24, 0);
    part(upper, roundedBox(0.4, 0.1, 0.27), mat(0x2b2620), 0, 0.92, 0);
    for (let i = -1; i <= 1; i++) part(upper, roundedBox(0.1, 0.12, 0.05), mat(0x3a382c), i * 0.13, 1.16, -0.17);
    part(upper, roundedBox(0.12, 0.1, 0.12), mat(look.head === 0x1f1d1b ? 0x1f1d1b : 0xb48a6c), 0, 1.52, 0);
    part(upper, new THREE.SphereGeometry(0.135, 12, 10), mat(look.head), 0, 1.65, 0);
    if (look.helmet) {
      const helmet = new THREE.SphereGeometry(0.155, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      part(upper, helmet, mat(look.helmet, 0.6), 0, 1.67, 0);
      part(upper, roundedBox(0.2, 0.04, 0.02), mat(0x111111, 0.2), 0, 1.66, -0.13);
    } else {
      // balaclava eye slit + goggles band
      part(upper, roundedBox(0.17, 0.035, 0.03), mat(0xc49a7c), 0, 1.67, -0.125);
      part(upper, roundedBox(0.29, 0.05, 0.27), mat(0x6b5b3f), 0, 1.73, 0);
    }
    this.upper = mergeByMaterial(upper);
    root.add(this.upper);

    // arms + weapon, pivoting at the shoulders with aim pitch
    const aim = new THREE.Group();
    aim.position.set(0, 1.38, 0);
    const armsGroup = new THREE.Group();
    const sleeve = mat(look.shirt);
    const glove = mat(0x232120);
    const gun = buildWeaponModel(this.weaponId);
    gun.group.position.set(0.1, -0.08, -0.32);
    armsGroup.add(gun.group);
    const limb = (from, to, t, m) => {
      const len = from.distanceTo(to);
      const mesh = new THREE.Mesh(roundedBox(t, t, len), m);
      mesh.position.copy(from).add(to).multiplyScalar(0.5);
      mesh.lookAt(to);
      armsGroup.add(mesh);
    };
    limb(new THREE.Vector3(0.22, 0, 0.02), new THREE.Vector3(0.12, -0.13, -0.28), 0.1, sleeve);
    limb(new THREE.Vector3(-0.22, 0, 0.02), new THREE.Vector3(0.05, -0.1, -0.55), 0.1, sleeve);
    part(armsGroup, roundedBox(0.08, 0.08, 0.08), glove, 0.11, -0.14, -0.3);
    part(armsGroup, roundedBox(0.08, 0.08, 0.08), glove, 0.06, -0.1, -0.6);
    const merged = mergeByMaterial(armsGroup);
    aim.add(merged);
    // muzzle reference
    this.muzzle = new THREE.Object3D();
    gun.group.updateMatrixWorld(true);
    const mp = new THREE.Vector3();
    gun.muzzle.getWorldPosition(mp);
    armsGroup.updateMatrixWorld(true);
    this.muzzle.position.copy(mp);
    aim.add(this.muzzle);
    root.add(aim);
    this.aimGroup = aim;

    // teammate marker (only shown in team modes for allies)
    const markerMat = new THREE.SpriteMaterial({ color: 0x5fa8ff, depthTest: false, transparent: true, opacity: 0.85 });
    this.marker = new THREE.Sprite(markerMat);
    this.marker.scale.set(0.22, 0.22, 1);
    this.marker.position.y = 2.15;
    this.marker.visible = false;
    this.marker.renderOrder = 10;
    this.marker.userData.noAO = true;
    root.add(this.marker);

    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    this.model = root;
  }

  muzzleWorld(out = new THREE.Vector3()) {
    this.model.updateMatrixWorld(true);
    return this.muzzle.getWorldPosition(out);
  }

  /** Visual update: position, facing, walk cycle, crouch, death. */
  animate(dt) {
    const m = this.model;
    if (!this.alive) {
      this.deathT = Math.min(1, this.deathT + dt * 2.6);
      const e = 1 - (1 - this.deathT) ** 3;
      m.rotation.x = lerp(0, -Math.PI / 2 * 0.96, e) * this.deathDir;
      m.position.y = this.pos.y + 0.12 * e;
      return;
    }
    m.position.copy(this.pos);
    m.rotation.set(0, this.yaw, 0);
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.walkPhase += dt * speed * 2.2;
    const swing = Math.sin(this.walkPhase) * Math.min(1, speed / 4) * 0.6;
    const crouch = STAND_HEIGHT - this.height; // 0..0.6
    this.legs[0].rotation.x = swing - crouch * 1.2;
    this.legs[1].rotation.x = -swing - crouch * 0.3;
    this.legs[0].position.y = 0.88 - crouch * 0.55;
    this.legs[1].position.y = 0.88 - crouch * 0.55;
    this.upper.position.y = -crouch;
    this.aimGroup.position.y = 1.38 - crouch;
    this.aimGroup.rotation.x = damp(this.aimGroup.rotation.x, this.pitch, 12, dt);
    this.upper.rotation.y = Math.sin(this.walkPhase) * 0.04 * Math.min(1, speed / 4);
  }

  die(fromDir) {
    this.alive = false;
    this.deathT = 0;
    this.deathDir = fromDir;
    this.model.rotation.set(0, this.yaw, 0);
  }
}
