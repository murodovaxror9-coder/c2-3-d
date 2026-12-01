import * as THREE from 'three';
import { WEAPONS, RUN_SPEED, applySpread } from './Weapon.js';
import { STAND_HEIGHT, CROUCH_HEIGHT } from './Entity.js';
import { angleDiff, clamp, rand, randInt, pick, DEG } from '../utils/helpers.js';

export const DIFFICULTY = {
  easy: { reaction: 0.75, turn: 3.2, aimErr: 4.5, spreadMul: 2.4, fov: 100, range: 45, burst: [2, 4], headChance: 0.08, strafe: 0.45, crouch: 0.05 },
  normal: { reaction: 0.42, turn: 6.0, aimErr: 2.4, spreadMul: 1.5, fov: 120, range: 65, burst: [3, 6], headChance: 0.22, strafe: 0.75, crouch: 0.2 },
  hard: { reaction: 0.24, turn: 9.5, aimErr: 1.2, spreadMul: 1.05, fov: 140, range: 90, burst: [4, 8], headChance: 0.42, strafe: 1.0, crouch: 0.35 },
};

const GRAVITY = 20;
const _v = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _head = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _dir = new THREE.Vector3();

/**
 * Bot brain – a small state machine:
 *   patrol  → walk between key points of the map along A* paths
 *   engage  → visible hostile: react, track, strafe, shoot in bursts, reload
 *   chase   → lost sight / heard a noise / got shot: move to the last known position
 */
export class BotBrain {
  constructor(bot, difficulty = 'normal', passive = false) {
    this.bot = bot;
    this.p = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.passive = passive;
    this.reset();
  }

  reset() {
    this.state = 'patrol';
    this.target = null;
    this.path = [];
    this.pathIdx = 0;
    this.goal = null;
    this.lastKnown = new THREE.Vector3();
    this.lastSeen = -10;
    this.reactionLeft = 0;
    this.trackTime = 0;
    this.errYaw = 0;
    this.errPitch = 0;
    this.errTimer = 0;
    this.perceiveTimer = Math.random() * 0.2;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 0;
    this.shotsInBurst = 0;
    this.burstSize = randInt(...this.p.burst);
    this.chaseTimer = 0;
    this.stuckTimer = 0;
    this.stuckPos = new THREE.Vector3();
    this.alerted = false;
    this.wantCrouch = false;
    this.lookAroundTimer = 0;
    this.aimHead = false;
  }

  // ---------------------------------------------------------------- events
  onDamaged(attacker, game) {
    if (!attacker || this.passive) return;
    this.alerted = true;
    if (this.state !== 'engage' || !this.target || !this.target.alive) {
      this.lastKnown.copy(attacker.pos);
      this._setState('chase', game);
      // snap attention toward the shooter
      const dx = attacker.pos.x - this.bot.pos.x, dz = attacker.pos.z - this.bot.pos.z;
      this.desiredYaw = Math.atan2(-dx, -dz);
    }
  }

  hearNoise(pos, source, game, loud = true) {
    if (this.passive || this.state === 'engage') return;
    if (!game.isHostile(this.bot, source)) return;
    if (loud && Math.random() > 0.65) return;
    // already investigating (roughly) this spot – no need to re-path
    if (this.state === 'chase' && this.lastKnown.distanceTo(pos) < 5) return;
    this.lastKnown.copy(pos);
    this._setState('chase', game);
  }

  _setState(s, game) {
    this.state = s;
    if (s === 'chase') {
      this.chaseTimer = 8;
      this._pathTo(this.lastKnown, game);
    } else if (s === 'patrol') {
      this.target = null;
      this._newPatrolGoal(game);
    } else if (s === 'engage') {
      this.strafeTimer = 0;
    }
  }

  _newPatrolGoal(game) {
    const pts = game.map.keyPoints;
    const goal = Math.random() < 0.7 && pts.length ? pick(pts).clone() : game.nav.randomWalkablePoint();
    goal.x += rand(-1.2, 1.2);
    goal.z += rand(-1.2, 1.2);
    this._pathTo(goal, game);
  }

  _pathTo(goal, game) {
    this.goal = goal.clone();
    this.path = game.nav.findPath(this.bot.pos, goal);
    this.pathIdx = 0;
  }

  // ---------------------------------------------------------------- perception
  _perceive(game) {
    const bot = this.bot;
    if (this.passive) return;
    bot.eyePosition(_eye);
    let best = null;
    let bestScore = Infinity;
    const halfFov = (this.p.fov / 2) * DEG;
    for (const c of game.combatants) {
      if (c === bot || !c.alive || !game.isHostile(bot, c)) continue;
      const dx = c.pos.x - bot.pos.x, dz = c.pos.z - bot.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.p.range) continue;
      const ang = Math.abs(angleDiff(bot.yaw, Math.atan2(-dx, -dz)));
      const current = c === this.target && this.state === 'engage';
      if (!current && ang > halfFov && d > 3.5) continue;
      c.headPosition(_head);
      c.chestPosition(_chest);
      if (!game.physics.lineOfSight(_eye, _head) && !game.physics.lineOfSight(_eye, _chest)) continue;
      // prefer the current target, then closest
      const score = d - (current ? 15 : 0) - (c === bot.lastHitBy ? 8 : 0);
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best) {
      if (best !== this.target || this.state !== 'engage') {
        this.target = best;
        this.reactionLeft = this.p.reaction * rand(0.8, 1.3) * (this.alerted ? 0.6 : 1);
        this.trackTime = 0;
        this._resampleError(1);
        this.wantCrouch = Math.random() < this.p.crouch;
        this.aimHead = Math.random() < this.p.headChance;
        this._setState('engage', game);
      }
      this.lastSeen = game.time;
      this.lastKnown.copy(best.pos);
    }
  }

  _resampleError(scale) {
    const e = this.p.aimErr * DEG * scale;
    this.errYaw = rand(-e, e);
    this.errPitch = rand(-e, e) * 0.6;
  }

  // ---------------------------------------------------------------- main update
  update(dt, game) {
    const bot = this.bot;
    if (!bot.alive) return;
    const def = WEAPONS[bot.weaponId];

    this.perceiveTimer -= dt;
    if (this.perceiveTimer <= 0) {
      this.perceiveTimer = 0.1 + Math.random() * 0.08;
      this._perceive(game);
    }

    // weapon timers
    bot.cooldown = Math.max(0, bot.cooldown - dt);
    if (bot.reloadTimer > 0) {
      bot.reloadTimer -= dt;
      if (bot.reloadTimer <= 0) bot.mag = def.mag;
    }

    let moveX = 0, moveZ = 0;
    let speedMul = 0.85;
    let lookYaw = null;
    let lookPitch = 0;

    if (this.state === 'engage') {
      const t = this.target;
      if (!t || !t.alive || !game.isHostile(bot, t)) {
        this.alerted = false;
        this._setState('patrol', game);
      } else if (game.time - this.lastSeen > 0.7) {
        this._setState('chase', game);
      } else {
        this.trackTime += dt;
        this.reactionLeft -= dt;
        // aim point
        if (this.aimHead) t.headPosition(_v); else t.chestPosition(_v);
        bot.eyePosition(_eye);
        const dx = _v.x - _eye.x, dy = _v.y - _eye.y, dz = _v.z - _eye.z;
        const horiz = Math.hypot(dx, dz);
        // aim error shrinks while tracking, with a little wobble
        this.errTimer -= dt;
        if (this.errTimer <= 0) {
          this.errTimer = 0.35;
          this._resampleError(0.35 + 1.6 * Math.exp(-this.trackTime * 1.3));
        }
        lookYaw = Math.atan2(-dx, -dz) + this.errYaw;
        lookPitch = Math.atan2(dy, horiz) + this.errPitch;

        // movement: strafe, keep distance
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
          this.strafeTimer = rand(0.35, 1.1);
          this.strafeDir = Math.random() < 0.5 ? -1 : 1;
          if (Math.random() > this.p.strafe) this.strafeDir = 0;
        }
        const yawTo = Math.atan2(-dx, -dz);
        const fx = -Math.sin(yawTo), fz = -Math.cos(yawTo);
        const rx = Math.cos(yawTo), rz = -Math.sin(yawTo);
        let approach = 0;
        if (def.kind !== 'sniper' && horiz > 32) approach = 1;
        if (horiz < 5) approach = -1;
        moveX = rx * this.strafeDir + fx * approach;
        moveZ = rz * this.strafeDir + fz * approach;
        speedMul = def.kind === 'sniper' ? 0.35 : 0.7;

        // firing
        const aimErr = Math.abs(angleDiff(bot.yaw, lookYaw)) + Math.abs(bot.pitch - lookPitch);
        const tolerance = Math.max(2.2 * DEG, Math.atan2(0.5, horiz));
        const canFire = this.reactionLeft <= 0 && bot.cooldown <= 0 && bot.reloadTimer <= 0 && aimErr < tolerance;
        if (bot.mag <= 0 && bot.reloadTimer <= 0) this._reload(game);
        else if (canFire) {
          // good bots stop to shoot accurately (counter-strafe)
          if (this.p.strafe >= 0.75 || def.kind === 'sniper') { moveX *= 0.2; moveZ *= 0.2; }
          this._fire(game, def);
        }
      }
    }

    if (this.state === 'chase') {
      this.chaseTimer -= dt;
      const moving = this._followPath(dt);
      if (moving) { moveX = moving.x; moveZ = moving.z; speedMul = 1; }
      else {
        // arrived – look around for a bit
        this.lookAroundTimer += dt;
        lookYaw = bot.yaw + dt * 2.2;
        if (this.lookAroundTimer > 1.5) { this.lookAroundTimer = 0; this._setState('patrol', game); }
      }
      if (this.chaseTimer <= 0) this._setState('patrol', game);
      if (bot.mag < def.mag * 0.5 && bot.reloadTimer <= 0) this._reload(game);
    } else if (this.state === 'patrol') {
      const moving = this._followPath(dt);
      if (moving) { moveX = moving.x; moveZ = moving.z; speedMul = this.passive ? 0.55 : 0.85; }
      else this._newPatrolGoal(game);
      if (bot.mag < def.mag && bot.reloadTimer <= 0) this._reload(game);
    }

    // ---- turning ----
    if (lookYaw === null) {
      if (Math.hypot(moveX, moveZ) > 0.1) lookYaw = Math.atan2(-moveX, -moveZ);
      else if (this.desiredYaw !== undefined) lookYaw = this.desiredYaw;
      else lookYaw = bot.yaw;
      lookPitch = 0;
    }
    if (this.state !== 'engage' && this.desiredYaw !== undefined && this.state === 'chase' && this.chaseTimer > 7.3) {
      lookYaw = this.desiredYaw; // just got shot: whip around first
    }
    const diff = angleDiff(bot.yaw, lookYaw);
    const turn = this.p.turn * (this.state === 'engage' ? 1 : 0.7) * (1 + Math.abs(diff));
    bot.yaw += clamp(diff, -turn * dt, turn * dt);
    bot.pitch += clamp(lookPitch - bot.pitch, -turn * dt, turn * dt);

    // ---- crouch ----
    const crouch = this.state === 'engage' && this.wantCrouch && this.reactionLeft <= 0;
    bot.height = crouch ? Math.max(CROUCH_HEIGHT, bot.height - dt * 5) : Math.min(STAND_HEIGHT, bot.height + dt * 5);
    bot.crouching = bot.height < STAND_HEIGHT - 0.2;

    this._move(dt, game, moveX, moveZ, speedMul * (bot.crouching ? 0.4 : 1) * def.speedMul);
  }

  _followPath(dt) {
    const bot = this.bot;
    if (!this.path || this.pathIdx >= this.path.length) return null;
    const wp = this.path[this.pathIdx];
    const dx = wp.x - bot.pos.x, dz = wp.z - bot.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.8) {
      this.pathIdx++;
      return this.pathIdx < this.path.length ? this._followPath(dt) : null;
    }
    return _dir.set(dx / d, 0, dz / d);
  }

  _move(dt, game, mx, mz, speedMul) {
    const bot = this.bot;
    const len = Math.hypot(mx, mz);
    let tx = 0, tz = 0;
    if (len > 0.01) {
      const s = RUN_SPEED * speedMul;
      tx = (mx / len) * s;
      tz = (mz / len) * s;
    }
    // separation from other bodies
    for (const c of game.combatants) {
      if (c === bot || !c.alive) continue;
      const dx = bot.pos.x - c.pos.x, dz = bot.pos.z - c.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 1.0 && d2 > 1e-4) {
        const d = Math.sqrt(d2);
        tx += (dx / d) * 2.5 * (1 - d);
        tz += (dz / d) * 2.5 * (1 - d);
      }
    }
    const a = Math.min(1, dt * 9);
    bot.vel.x += (tx - bot.vel.x) * a;
    bot.vel.z += (tz - bot.vel.z) * a;
    bot.vel.y -= GRAVITY * dt;
    const res = game.physics.move(bot, bot.vel.x * dt, bot.vel.y * dt, bot.vel.z * dt);
    if (bot.grounded) bot.vel.y = 0;
    if (res.hitX || res.hitZ) {
      if (this.state === 'engage') this.strafeDir *= -1;
    }

    // stuck detection → repath
    this.stuckTimer += dt;
    if (this.stuckTimer > 1.2) {
      const moved = bot.pos.distanceTo(this.stuckPos);
      if (len > 0.01 && moved < 0.5 && this.state !== 'engage') {
        if (this.state === 'chase') this._setState('patrol', game);
        else this._newPatrolGoal(game);
      }
      this.stuckPos.copy(bot.pos);
      this.stuckTimer = 0;
    }

    // footsteps (audible to the player)
    const hs = Math.hypot(bot.vel.x, bot.vel.z);
    if (bot.grounded && hs > RUN_SPEED * 0.6) {
      bot.stepDist += hs * dt;
      if (bot.stepDist > 2.4) {
        bot.stepDist = 0;
        game.onFootstep(bot);
      }
    }
  }

  _reload(game) {
    const bot = this.bot;
    const def = WEAPONS[bot.weaponId];
    if (bot.reloadTimer > 0 || bot.mag >= def.mag) return;
    bot.reloadTimer = def.reload;
    if (game.audioNear(bot.pos, 15)) game.audio.foley('magOut', bot.pos);
  }

  _fire(game, def) {
    const bot = this.bot;
    bot.mag--;
    const semi = def.auto ? 0 : def.kind === 'sniper' ? 0 : 0.18;
    bot.cooldown = Math.max(60 / def.rpm, semi);
    this.shotsInBurst++;
    if (def.auto && this.shotsInBurst >= this.burstSize) {
      bot.cooldown += rand(0.25, 0.55);
      this.shotsInBurst = 0;
      this.burstSize = randInt(...this.p.burst);
    }
    if (!def.auto) bot.cooldown += rand(0.05, 0.25) * this.p.spreadMul;

    bot.eyePosition(_eye);
    const cp = Math.cos(bot.pitch);
    const dir = new THREE.Vector3(-Math.sin(bot.yaw) * cp, Math.sin(bot.pitch), -Math.cos(bot.yaw) * cp);
    const speed = Math.hypot(bot.vel.x, bot.vel.z);
    let spread = def.spread * this.p.spreadMul;
    spread += def.moveInacc * clamp((speed - 2) / 4, 0, 1) * 0.6;
    if (def.auto) spread += Math.min(this.shotsInBurst, 10) * 0.004 * this.p.spreadMul;
    if (bot.crouching) spread *= def.crouchMul;
    applySpread(dir, spread);
    bot.lastFiredAt = game.time;
    game.fireHitscan(bot, _eye.clone(), dir, def, bot.muzzleWorld());
  }
}
