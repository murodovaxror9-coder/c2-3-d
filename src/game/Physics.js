import * as THREE from 'three';
import { rayAABB } from '../utils/helpers.js';

const EPS = 0.001;
const GRID = 8; // broadphase cell size in meters

/**
 * Static collision world made of axis aligned boxes, plus an infinite ground plane at y = 0.
 * Bodies are vertical boxes (feet position + radius + height) resolved axis by axis,
 * with step-up for small ledges and snap-down when walking off them.
 */
export class PhysicsWorld {
  constructor() {
    this.boxes = [];
    this.grid = new Map();
    this._stamp = 0;
    this._tmpNormal = new THREE.Vector3();
    this._candidates = [];
  }

  addBox(minX, minY, minZ, maxX, maxY, maxZ, surface = 'plaster') {
    const box = { minX, minY, minZ, maxX, maxY, maxZ, surface, stamp: 0, id: this.boxes.length };
    this.boxes.push(box);
    const x0 = Math.floor(minX / GRID);
    const x1 = Math.floor(maxX / GRID);
    const z0 = Math.floor(minZ / GRID);
    const z1 = Math.floor(maxZ / GRID);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const key = x * 1000 + z;
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(box);
    }
    return box;
  }

  /** Collect boxes whose broadphase cells touch the XZ rectangle. */
  _query(minX, minZ, maxX, maxZ) {
    const out = this._candidates;
    out.length = 0;
    const stamp = ++this._stamp;
    const x0 = Math.floor(minX / GRID);
    const x1 = Math.floor(maxX / GRID);
    const z0 = Math.floor(minZ / GRID);
    const z1 = Math.floor(maxZ / GRID);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const list = this.grid.get(x * 1000 + z);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.stamp === stamp) continue;
        b.stamp = stamp;
        out.push(b);
      }
    }
    return out;
  }

  /** First box overlapping the given AABB (strict, so touching faces don't count). */
  overlap(minX, minY, minZ, maxX, maxY, maxZ) {
    const list = this._query(minX, minZ, maxX, maxZ);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (minX < b.maxX - EPS && maxX > b.minX + EPS &&
          minY < b.maxY - EPS && maxY > b.minY + EPS &&
          minZ < b.maxZ - EPS && maxZ > b.minZ + EPS) return b;
    }
    return null;
  }

  bodyOverlap(body, y = body.pos.y, height = body.height) {
    const p = body.pos;
    const r = body.radius;
    return this.overlap(p.x - r, y, p.z - r, p.x + r, y + height, p.z + r);
  }

  /**
   * Move a body by (dx, dy, dz), resolving collisions.
   * body: { pos: Vector3 (feet), radius, height, stepHeight, grounded }
   */
  move(body, dx, dy, dz) {
    const p = body.pos;
    const wasGrounded = body.grounded;
    const result = { hitX: false, hitZ: false, hitCeiling: false, landed: false };
    body.grounded = false;

    const maxComp = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    const steps = Math.max(1, Math.ceil(maxComp / 0.2));
    const sx = dx / steps;
    const sy = dy / steps;
    const sz = dz / steps;

    for (let s = 0; s < steps; s++) {
      const stepH = wasGrounded || body.grounded ? body.stepHeight : 0.2;
      if (sx && this._moveAxis(body, 'x', sx, stepH)) result.hitX = true;
      if (sz && this._moveAxis(body, 'z', sz, stepH)) result.hitZ = true;

      if (sy) {
        p.y += sy;
        if (p.y <= 0) {
          p.y = 0;
          if (sy < 0) body.grounded = true;
        }
        const b = this.bodyOverlap(body);
        if (b) {
          if (sy < 0) {
            p.y = b.maxY;
            body.grounded = true;
          } else {
            p.y = b.minY - body.height - EPS;
            result.hitCeiling = true;
          }
        }
      }
    }

    // Snap down onto steps when walking off a small ledge.
    if (!body.grounded && wasGrounded && dy <= 0 && p.y > 0) {
      const r = body.radius;
      const probe = this._query(p.x - r, p.z - r, p.x + r, p.z + r);
      let top = 0;
      for (const b of probe) {
        if (p.x - r < b.maxX && p.x + r > b.minX && p.z - r < b.maxZ && p.z + r > b.minZ &&
            b.maxY <= p.y + EPS && b.maxY > top) top = b.maxY;
      }
      if (p.y - top <= body.stepHeight + 0.05) {
        p.y = top;
        body.grounded = true;
      }
    }

    if (!wasGrounded && body.grounded) result.landed = true;
    return result;
  }

  _moveAxis(body, axis, d, stepHeight) {
    const p = body.pos;
    const r = body.radius;
    p[axis] += d;
    let hit = false;
    for (let iter = 0; iter < 4; iter++) {
      const b = this.bodyOverlap(body);
      if (!b) return hit;
      // Try stepping up onto low obstacles.
      const rise = b.maxY - p.y;
      if (rise > 0 && rise <= stepHeight) {
        const oldY = p.y;
        p.y = b.maxY + EPS;
        if (!this.bodyOverlap(body)) {
          body.grounded = true;
          continue;
        }
        p.y = oldY;
      }
      hit = true;
      if (axis === 'x') p.x = d > 0 ? b.minX - r - EPS : b.maxX + r + EPS;
      else p.z = d > 0 ? b.minZ - r - EPS : b.maxZ + r + EPS;
    }
    return hit;
  }

  /**
   * Raycast against static geometry and the ground plane.
   * Returns { distance, point, normal, surface } or null.
   */
  raycast(origin, dir, maxDist, out = {}) {
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = dir.x, dy = dir.y, dz = dir.z;
    let best = maxDist;
    let bestBox = null;
    const n = this._tmpNormal;
    let nx = 0, ny = 0, nz = 0;

    // Broadphase over the ray's XZ bounding rectangle (limited to the map, which is small).
    const ex = ox + dx * maxDist;
    const ez = oz + dz * maxDist;
    const list = this._query(Math.min(ox, ex), Math.min(oz, ez), Math.max(ox, ex), Math.max(oz, ez));
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const t = rayAABB(ox, oy, oz, dx, dy, dz, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, best, n);
      if (t >= 0 && t < best) {
        best = t;
        bestBox = b;
        nx = n.x; ny = n.y; nz = n.z;
      }
    }
    // ground plane
    let surface = bestBox ? bestBox.surface : null;
    if (dy < -1e-6) {
      const t = -oy / dy;
      if (t >= 0 && t < best) {
        best = t;
        bestBox = null;
        nx = 0; ny = 1; nz = 0;
        surface = 'sand';
      }
    }
    if (!surface) return null;
    out.distance = best;
    out.point = (out.point || new THREE.Vector3()).set(ox + dx * best, oy + dy * best, oz + dz * best);
    out.normal = (out.normal || new THREE.Vector3()).set(nx, ny, nz);
    out.surface = surface;
    return out;
  }

  /** True if the segment between a and b is unobstructed. */
  lineOfSight(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    const ix = dx / len, iy = dy / len, iz = dz / len;
    const list = this._query(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z));
    for (let i = 0; i < list.length; i++) {
      const bx = list[i];
      if (rayAABB(a.x, a.y, a.z, ix, iy, iz, bx.minX, bx.minY, bx.minZ, bx.maxX, bx.maxY, bx.maxZ, len, null) >= 0) return false;
    }
    return true;
  }
}
