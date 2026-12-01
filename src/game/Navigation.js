import * as THREE from 'three';
import { CELL, LAYOUT } from './mapLayout.js';

const WALKABLE = new Set(['.', ',', 't', 'd', 's', 'p', 'A', 'B', 'N', 'S']);
const HEIGHTS = { s: 0.4, p: 0.8, A: 0.8 };
const MAX_RISE = 0.45;

/** Grid navigation built from the ASCII layout. Bots path-find on 4m cells (8-way, no corner cutting). */
export class Navigation {
  constructor() {
    this.rows = LAYOUT.length;
    this.cols = LAYOUT[0].length;
    this.half = (this.cols * CELL) / 2;
    this.walk = new Uint8Array(this.rows * this.cols);
    this.height = new Float32Array(this.rows * this.cols);
    this.walkableCells = [];
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      const ch = LAYOUT[z][x];
      const i = z * this.cols + x;
      if (WALKABLE.has(ch)) {
        this.walk[i] = 1;
        this.walkableCells.push(i);
      }
      this.height[i] = HEIGHTS[ch] || 0;
    }
  }

  charAt(cx, cz) {
    if (cz < 0 || cz >= this.rows || cx < 0 || cx >= this.cols) return '#';
    return LAYOUT[cz][cx];
  }

  isWalkable(cx, cz) {
    if (cz < 0 || cz >= this.rows || cx < 0 || cx >= this.cols) return false;
    return this.walk[cz * this.cols + cx] === 1;
  }

  worldToCell(x, z) {
    return [Math.floor((x + this.half) / CELL), Math.floor((z + this.half) / CELL)];
  }

  cellCenter(cx, cz, out = new THREE.Vector3()) {
    return out.set(cx * CELL - this.half + CELL / 2, this.height[cz * this.cols + cx] || 0, cz * CELL - this.half + CELL / 2);
  }

  randomWalkablePoint(out = new THREE.Vector3(), filter) {
    for (let tries = 0; tries < 50; tries++) {
      const i = this.walkableCells[Math.floor(Math.random() * this.walkableCells.length)];
      const cx = i % this.cols;
      const cz = Math.floor(i / this.cols);
      if (filter && !filter(LAYOUT[cz][cx], cx, cz)) continue;
      return this.cellCenter(cx, cz, out);
    }
    const i = this.walkableCells[0];
    return this.cellCenter(i % this.cols, Math.floor(i / this.cols), out);
  }

  /** Nearest walkable cell to a world position (handles bodies standing next to crates). */
  nearestWalkableCell(x, z) {
    const [cx, cz] = this.worldToCell(x, z);
    if (this.isWalkable(cx, cz)) return [cx, cz];
    let best = null;
    let bestD = Infinity;
    for (let r = 1; r <= 3 && !best; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx, nz = cz + dz;
        if (!this.isWalkable(nx, nz)) continue;
        const c = this.cellCenter(nx, nz);
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < bestD) { bestD = d; best = [nx, nz]; }
      }
    }
    return best || [cx, cz];
  }

  _canStep(a, b) {
    return Math.abs(this.height[a] - this.height[b]) <= MAX_RISE;
  }

  /** A* from world position to world position. Returns array of Vector3 waypoints (or [] if no path). */
  findPath(from, to) {
    const [sx, sz] = this.nearestWalkableCell(from.x, from.z);
    const [gx, gz] = this.nearestWalkableCell(to.x, to.z);
    const cols = this.cols;
    const start = sz * cols + sx;
    const goal = gz * cols + gx;
    if (start === goal) return [to.clone()];

    const n = this.rows * cols;
    const g = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const f = new Float32Array(n).fill(Infinity);
    g[start] = 0;
    f[start] = this._h(sx, sz, gx, gz);
    const open = new MinHeap(f);
    open.push(start);

    while (open.size) {
      const cur = open.pop();
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % cols;
      const cz = (cur - cx) / cols;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (!this.isWalkable(nx, nz)) continue;
        if (dx && dz && (!this.isWalkable(cx + dx, cz) || !this.isWalkable(cx, cz + dz))) continue;
        const ni = nz * cols + nx;
        if (closed[ni] || !this._canStep(cur, ni)) continue;
        const cost = g[cur] + (dx && dz ? 1.4142 : 1);
        if (cost < g[ni]) {
          g[ni] = cost;
          f[ni] = cost + this._h(nx, nz, gx, gz);
          came[ni] = cur;
          open.push(ni); // lazy insert: stale entries are skipped via `closed`
        }
      }
    }
    if (came[goal] === -1) return [];

    const cells = [];
    for (let c = goal; c !== -1 && c !== start; c = came[c]) cells.push(c);
    cells.reverse();
    const pts = cells.map((c) => this.cellCenter(c % cols, Math.floor(c / cols)));
    // final point is the exact target when it lies in the goal cell
    const last = pts[pts.length - 1];
    if (last && this.isWalkable(...this.worldToCell(to.x, to.z))) { last.x = to.x; last.z = to.z; }
    return this._smooth(from, pts);
  }

  _h(ax, az, bx, bz) {
    const dx = Math.abs(ax - bx), dz = Math.abs(az - bz);
    return dx + dz + (1.4142 - 2) * Math.min(dx, dz);
  }

  /** Remove intermediate waypoints when a straight walkable corridor exists. */
  _smooth(from, pts) {
    if (pts.length < 3) return pts;
    const out = [];
    let anchor = from;
    let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this._clearLine(anchor, pts[j])) j--;
      out.push(pts[j]);
      anchor = pts[j];
      i = j + 1;
    }
    return out;
  }

  _clearLine(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / 0.8);
    let prev = -1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = a.x + dx * t, z = a.z + dz * t;
      // sample with a margin so bots don't scrape walls
      for (const [ox, oz] of [[0, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) {
        const [cx, cz] = this.worldToCell(x + ox, z + oz);
        if (!this.isWalkable(cx, cz)) return false;
        const ci = cz * this.cols + cx;
        if (prev !== -1 && ci !== prev && !this._canStep(prev, ci)) return false;
        if (ox === 0) prev = ci;
      }
    }
    return true;
  }
}

/** Binary min-heap of cell indices; each entry keeps the score it was inserted with. */
class MinHeap {
  constructor(score) {
    this.score = score;
    this.items = [];
    this.keys = [];
  }

  get size() { return this.items.length; }

  _swap(i, j) {
    const a = this.items, k = this.keys;
    [a[i], a[j]] = [a[j], a[i]];
    [k[i], k[j]] = [k[j], k[i]];
  }

  push(v) {
    const k = this.keys;
    this.items.push(v);
    k.push(this.score[v]);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      this._swap(p, i);
      i = p;
    }
  }

  pop() {
    const a = this.items, k = this.keys;
    const top = a[0];
    const lastV = a.pop(), lastK = k.pop();
    if (a.length) {
      a[0] = lastV;
      k[0] = lastK;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        this._swap(m, i);
        i = m;
      }
    }
    return top;
  }
}
