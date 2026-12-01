import { Combatant, STAND_HEIGHT, CROUCH_HEIGHT } from './Entity.js';
import { RUN_SPEED } from './Weapon.js';

const GRAVITY = 20;
const JUMP_VELOCITY = 6.6; // ~1.09m apex: enough to hop onto small crates
const GROUND_ACCEL = 7.5;
const AIR_ACCEL = 14;
const AIR_MAX = 0.9;
const FRICTION = 6.5;
const STOP_SPEED = 1.6;
const WALK_MUL = 0.52;
const CROUCH_MUL = 0.36;
const CROUCH_SPEED = 6; // m/s of height change

/** The human player: CS-style ground acceleration/friction movement, jumping, walking and crouching. */
export class Player extends Combatant {
  constructor(name = 'You', team = 1) {
    super({ name, team, isPlayer: true });
    this.walking = false;
    this.stepDist = 0;
    this.fallSpeed = 0;
  }

  /**
   * @param dt seconds
   * @param input Input
   * @param physics PhysicsWorld
   * @param yaw camera yaw
   * @param weaponDef current weapon (speed multiplier)
   * @param ads aim amount 0..1
   */
  update(dt, input, physics, yaw, weaponDef, ads, audio) {
    const events = { landed: false, jumped: false, footstep: false };
    if (!this.alive) return events;
    this.yaw = yaw;

    // ---- crouch (height changes from the top; blocked by ceilings) ----
    const wantCrouch = input.isDown('ControlLeft') || input.isDown('ControlRight') || input.isDown('KeyC');
    const targetH = wantCrouch ? CROUCH_HEIGHT : STAND_HEIGHT;
    if (targetH > this.height) {
      const next = Math.min(targetH, this.height + CROUCH_SPEED * dt);
      if (!physics.bodyOverlap(this, this.pos.y, next)) this.height = next;
    } else if (targetH < this.height) {
      this.height = Math.max(targetH, this.height - CROUCH_SPEED * dt);
    }
    this.crouching = this.height < STAND_HEIGHT - 0.2;
    this.walking = input.isDown('ShiftLeft') || input.isDown('ShiftRight');

    // ---- wish direction (keyboard, or the touch joystick) ----
    let fwd = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    let side = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const a = input.analog;
    if (a.active) {
      const mag = Math.min(1, Math.hypot(a.x, a.y));
      if (mag > 0.15) {
        fwd = -a.y / mag;
        side = a.x / mag;
        // a gentle push on the stick walks (quiet, accurate); a full push runs
        if (mag < 0.6) this.walking = true;
      }
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let wx = -sin * fwd + cos * side;
    let wz = -cos * fwd - sin * side;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    let maxSpeed = RUN_SPEED * weaponDef.speedMul;
    if (this.walking) maxSpeed *= WALK_MUL;
    if (this.crouching) maxSpeed *= CROUCH_MUL;
    if (ads > 0.5) maxSpeed *= weaponDef.kind === 'sniper' ? 0.55 : 0.8;

    const v = this.vel;
    if (this.grounded) {
      // friction
      const speed = Math.hypot(v.x, v.z);
      if (speed > 0) {
        const drop = Math.max(speed, STOP_SPEED) * FRICTION * dt;
        const ns = Math.max(0, speed - drop) / speed;
        v.x *= ns;
        v.z *= ns;
      }
      if (wl > 0) this._accelerate(wx, wz, maxSpeed, GROUND_ACCEL * maxSpeed, dt);
      // jump
      if (input.wasPressed('Space')) {
        v.y = JUMP_VELOCITY;
        this.grounded = false;
        events.jumped = true;
      }
    } else if (wl > 0) {
      this._accelerate(wx, wz, Math.min(maxSpeed, AIR_MAX), AIR_ACCEL * maxSpeed, dt);
    }

    v.y -= GRAVITY * dt;
    const prevVy = v.y;
    const res = physics.move(this, v.x * dt, v.y * dt, v.z * dt);
    if (res.hitX) v.x = 0;
    if (res.hitZ) v.z = 0;
    if (res.hitCeiling && v.y > 0) v.y = 0;
    if (this.grounded) {
      if (res.landed && prevVy < -4) {
        events.landed = true;
        this.fallSpeed = -prevVy;
      }
      v.y = 0;
    }

    // ---- footsteps (silent when walking or crouching, like the classics) ----
    const hs = Math.hypot(v.x, v.z);
    if (this.grounded && hs > RUN_SPEED * 0.6 && !this.walking && !this.crouching) {
      this.stepDist += hs * dt;
      if (this.stepDist > 2.3) {
        this.stepDist = 0;
        events.footstep = true;
        if (audio) audio.footstep(null, 'sand');
      }
    }
    return events;
  }

  _accelerate(wx, wz, wishSpeed, accel, dt) {
    const v = this.vel;
    const current = v.x * wx + v.z * wz;
    const add = wishSpeed - current;
    if (add <= 0) return;
    const a = Math.min(accel * dt, add);
    v.x += wx * a;
    v.z += wz * a;
  }
}
