import * as THREE from 'three';
import { rayAABB, raySphere } from '../utils/helpers.js';

export const TEAM_NAMES = ['Nomads', 'Sentinels'];
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.2;

let nextId = 1;

/** Anything that can move, shoot and be shot: the player and every bot. */
export class Combatant {
  constructor({ name, team = 0, isPlayer = false }) {
    this.id = nextId++;
    this.name = name;
    this.team = team;
    this.isPlayer = isPlayer;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.radius = 0.32;
    this.height = STAND_HEIGHT;
    this.stepHeight = 0.45;
    this.grounded = false;
    this.crouching = false;
    this.health = 100;
    this.armor = 100;
    this.alive = true;
    this.kills = 0;
    this.deaths = 0;
    this.headshots = 0;
    this.respawnTimer = 0;
    this.protectTimer = 0; // spawn protection
    this.lastFiredAt = -10; // for radar visibility
    this.lastHitBy = null;
  }

  eyePosition(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + this.height - 0.14, this.pos.z);
  }

  chestPosition(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + this.height * 0.68, this.pos.z);
  }

  headPosition(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + this.height - 0.16, this.pos.z);
  }

  resetForSpawn(position, yaw) {
    this.pos.copy(position);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.health = 100;
    this.armor = 100;
    this.alive = true;
    this.height = STAND_HEIGHT;
    this.crouching = false;
    this.grounded = true;
    this.protectTimer = 1.5;
    this.lastHitBy = null;
  }

  /**
   * Hitscan test against this combatant's hitboxes.
   * Returns { distance, part } with part = 'head' | 'chest' | 'stomach' | 'legs', or null.
   */
  hitTest(o, d, maxDist) {
    if (!this.alive) return null;
    const p = this.pos;
    const h = this.height;
    // quick reject with a bounding sphere
    const cx = p.x - o.x, cy = p.y + h / 2 - o.y, cz = p.z - o.z;
    const t = cx * d.x + cy * d.y + cz * d.z;
    if (t < -1 || t > maxDist + 1) return null;
    const px = cx - d.x * t, py = cy - d.y * t, pz = cz - d.z * t;
    if (px * px + py * py + pz * pz > (h / 2 + 0.5) ** 2) return null;

    let best = maxDist;
    let part = null;
    const headR = 0.15;
    const headY = p.y + h - 0.16;
    const th = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, p.x, headY, p.z, headR, best);
    if (th >= 0) { best = th; part = 'head'; }

    const neck = headY - headR;
    const chestBottom = p.y + h * 0.55;
    const waist = p.y + h * 0.42;
    const w = 0.26;
    let tb = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - w, chestBottom, p.z - w, p.x + w, neck, p.z + w, best, null);
    if (tb >= 0 && tb < best) { best = tb; part = 'chest'; }
    tb = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - w, waist, p.z - w, p.x + w, chestBottom, p.z + w, best, null);
    if (tb >= 0 && tb < best) { best = tb; part = 'stomach'; }
    const lw = 0.22;
    tb = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - lw, p.y, p.z - lw, p.x + lw, waist, p.z + lw, best, null);
    if (tb >= 0 && tb < best) { best = tb; part = 'legs'; }
    return part ? { distance: best, part } : null;
  }
}
