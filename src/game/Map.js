import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, LAYOUT, KEY_POINTS, STALLS } from './mapLayout.js';
import { hash2, seededRandom } from '../utils/helpers.js';

const WALL = '#';
const TUNNEL_ROOF = 3.6;
const DOOR_HEIGHT = 3.0;
const PLATFORM_H = { s: 0.4, p: 0.8, A: 0.8 };
const ROOFED = new Set(['t', 'C', 'K']);
const PROP_OF = { c: 'c', k: 'k', b: 'b', C: 'c', K: 'k' };

/**
 * Builds the Sandvale map: static geometry merged per material (few draw calls),
 * box colliders for the physics world, spawn points and the minimap image.
 */
export class GameMap {
  constructor(textures) {
    this.tex = textures;
    this.rows = LAYOUT.length;
    this.cols = LAYOUT[0].length;
    this.size = this.cols * CELL;
    this.half = this.size / 2;
    this.geo = {}; // material key -> geometry list
    this.wallHeight = new Float32Array(this.rows * this.cols);
    this.spawnPoints = { 0: [], 1: [] };
    this.keyPoints = [];
    this.group = new THREE.Group();
    this.group.name = 'map';
    this._createMaterials();
  }

  ch(cx, cz) {
    if (cz < 0 || cz >= this.rows || cx < 0 || cx >= this.cols) return WALL;
    return LAYOUT[cz][cx];
  }
  x0(cx) { return cx * CELL - this.half; }
  z0(cz) { return cz * CELL - this.half; }

  _createMaterials() {
    const t = this.tex;
    const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, ...opts });
    const n = (v) => new THREE.Vector2(v, v);
    const overlay = (map, opacity, color = 0xffffff) => new THREE.MeshBasicMaterial({
      map, color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mats = {
      sand: std({ map: t.sand, normalMap: t.sandN, normalScale: n(0.9), color: 0xffffff }),
      plaster: std({ map: t.plaster, normalMap: t.plasterN, normalScale: n(1.1), color: 0xffffff }),
      plaster2: std({ map: t.plaster, normalMap: t.plasterN, normalScale: n(1.1), color: 0xf0d9c4 }),
      plaster3: std({ map: t.plaster, normalMap: t.plasterN, normalScale: n(1.1), color: 0xe2cfa9 }),
      concrete: std({ map: t.concrete, normalMap: t.concreteN, normalScale: n(0.9), color: 0xd8d0c4 }),
      tiles: std({ map: t.tiles, normalMap: t.tilesN, normalScale: n(1.0), color: 0xffffff, roughness: 0.78 }),
      crate: std({ map: t.crate, normalMap: t.crateN, normalScale: n(1.0), color: 0xffffff, roughness: 0.8 }),
      wood: std({ map: t.wood, normalMap: t.woodN, normalScale: n(1.0), color: 0xffffff, roughness: 0.85 }),
      metal: std({ map: t.metal, normalMap: t.metalN, normalScale: n(0.6), color: 0xffffff, roughness: 0.55, metalness: 0.4 }),
      barrelRed: std({ map: t.metal, normalMap: t.metalN, normalScale: n(0.6), color: 0xc8604a, roughness: 0.5, metalness: 0.35 }),
      window: std({ color: 0x15120f, roughness: 0.15, metalness: 0.4 }),
      awning: std({ map: t.awning, side: THREE.DoubleSide, roughness: 1 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd49a, emissiveIntensity: 6 }),
      palmTrunk: std({ color: 0x7a5b3a, roughness: 1 }),
      palmLeaf: std({ color: 0x4f7a32, roughness: 0.9, side: THREE.DoubleSide }),
      far: std({ map: t.plaster, color: 0xd8c3a0 }),
      aoStrip: overlay(t.aoRamp, 0.5),
      aoBlob: overlay(t.aoBlob, 0.55),
      grime: overlay(t.grimeRamp, 0.55),
      lightPool: new THREE.MeshBasicMaterial({
        map: t.lightPool, color: 0xffc98a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }),
    };
  }

  /** Box with UVs scaled in world units so textures don't stretch. */
  _box(key, w, h, d, cx, cy, cz, uvScale = 4, worldUV = true) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (worldUV) {
      const uv = g.attributes.uv;
      // faces: +x, -x, +y, -y, +z, -z (4 verts each)
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      const offs = [[cz, cy], [cz, cy], [cx, cz], [cx, cz], [cx, cy], [cx, cy]];
      for (let f = 0; f < 6; f++) {
        for (let v = 0; v < 4; v++) {
          const i = f * 4 + v;
          uv.setXY(i,
            (uv.getX(i) * dims[f][0] + offs[f][0]) / uvScale,
            (uv.getY(i) * dims[f][1] + (f === 2 || f === 3 ? offs[f][1] : cy - h / 2)) / uvScale);
        }
      }
    }
    g.translate(cx, cy, cz);
    this._add(key, g);
    return g;
  }

  _add(key, geometry) {
    (this.geo[key] ||= []).push(geometry);
  }

  /** Greedy merge of grid cells matching `pred` into rectangles. */
  _rects(pred) {
    const used = new Uint8Array(this.rows * this.cols);
    const rects = [];
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      if (used[z * this.cols + x] || !pred(this.ch(x, z), x, z)) continue;
      let w = 1;
      while (x + w < this.cols && !used[z * this.cols + x + w] && pred(this.ch(x + w, z), x + w, z)) w++;
      let h = 1;
      outer: while (z + h < this.rows) {
        for (let k = 0; k < w; k++) {
          if (used[(z + h) * this.cols + x + k] || !pred(this.ch(x + k, z + h), x + k, z + h)) break outer;
        }
        h++;
      }
      for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) used[(z + dz) * this.cols + x + dx] = 1;
      rects.push({ x, z, w, h });
    }
    return rects;
  }

  build(scene, physics) {
    this.physics = physics;
    this._buildGround();
    this._buildWalls();
    this._buildDoors();
    this._buildPlatforms();
    this._buildTunnels();
    this._buildLowWalls();
    this._buildProps();
    this._buildStalls();
    this._buildWindows();
    this._buildContactShadows();
    this._buildSkyline();
    this._buildMarkers();
    this._collectPoints();

    // Merge everything per material → one draw call per material.
    for (const [key, list] of Object.entries(this.geo)) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, this.mats[key]);
      mesh.name = `map-${key}`;
      const decal = key === 'aoStrip' || key === 'aoBlob' || key === 'grime' || key === 'lightPool';
      const noShadow = key === 'far' || key === 'lamp' || key === 'window' || decal;
      mesh.castShadow = !noShadow && key !== 'sand';
      mesh.receiveShadow = key !== 'lamp' && !decal;
      if (decal) {
        mesh.userData.noAO = true;
        mesh.renderOrder = 1;
      }
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    this.geo = {};
    scene.add(this.group);
    this._buildMinimap();
  }

  _buildGround() {
    const g = new THREE.PlaneGeometry(700, 700);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 700 / 7, uv.getY(i) * 700 / 7);
    this._add('sand', g);

    // paved areas and tunnel floors as thin overlays
    const paved = this._rects((c) => c === ',' || c === 'B' || c === 'N' || c === 'S' || c === 'd');
    for (const r of paved) {
      const w = r.w * CELL, d = r.h * CELL;
      this._box('tiles', w, 0.04, d, this.x0(r.x) + w / 2, 0.02, this.z0(r.z) + d / 2, 4);
    }
    const tunnel = this._rects((c) => ROOFED.has(c));
    for (const r of tunnel) {
      const w = r.w * CELL, d = r.h * CELL;
      this._box('concrete', w, 0.04, d, this.x0(r.x) + w / 2, 0.02, this.z0(r.z) + d / 2, 4);
    }
  }

  _buildWalls() {
    const rects = this._rects((c) => c === WALL);
    const rnd = seededRandom(1234);
    for (const r of rects) {
      const w = r.w * CELL, d = r.h * CELL;
      const isBorder = r.x === 0 || r.z === 0 || r.x + r.w === this.cols || r.z + r.h === this.rows;
      const height = isBorder ? 8.5 + Math.round(rnd() * 4) * 0.5 : 6.5 + Math.round(rnd() * 6) * 0.5;
      const cx = this.x0(r.x) + w / 2, cz = this.z0(r.z) + d / 2;
      const mat = ['plaster', 'plaster2', 'plaster3'][Math.floor(rnd() * 3)];
      this._box(mat, w, height, d, cx, height / 2, cz, 8);
      // cornice + base trim
      this._box('concrete', w + 0.3, 0.32, d + 0.3, cx, height + 0.16, cz, 2);
      this._box('concrete', w + 0.1, 0.5, d + 0.1, cx, 0.25, cz, 2);
      this.physics.addBox(cx - w / 2, 0, cz - d / 2, cx + w / 2, height + 0.32, cz + d / 2, 'plaster');
      for (let dz = 0; dz < r.h; dz++) for (let dx = 0; dx < r.w; dx++) this.wallHeight[(r.z + dz) * this.cols + r.x + dx] = height;

      // rooftop clutter for a varied skyline
      if (!isBorder && w * d >= 32 && rnd() < 0.8) {
        const n = 1 + Math.floor(rnd() * 3);
        for (let i = 0; i < n; i++) {
          const bw = 1.2 + rnd() * 2.5, bh = 0.8 + rnd() * 2.2, bd = 1.2 + rnd() * 2.5;
          const bx = cx + (rnd() - 0.5) * Math.max(0, w - bw - 1);
          const bz = cz + (rnd() - 0.5) * Math.max(0, d - bd - 1);
          this._box(rnd() < 0.5 ? 'concrete' : mat, bw, bh, bd, bx, height + 0.32 + bh / 2, bz, 2);
        }
      }
    }
  }

  _buildDoors() {
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      if (this.ch(x, z) !== 'd') continue;
      // the passage runs along Z when the cells north and south of it are open
      const alongZ = this.ch(x, z - 1) !== WALL && this.ch(x, z + 1) !== WALL;
      const x0 = this.x0(x), z0 = this.z0(z);
      // neighbouring wall height
      const nb = alongZ
        ? [this.wallHeight[z * this.cols + x - 1], this.wallHeight[z * this.cols + x + 1]]
        : [this.wallHeight[(z - 1) * this.cols + x], this.wallHeight[(z + 1) * this.cols + x]];
      const top = Math.max(6.5, Math.min(...nb.filter((v) => v > 0)) || 6.5);
      const jamb = 0.8;
      const open = CELL - jamb * 2;
      const lintelH = top - DOOR_HEIGHT;
      const mat = 'plaster2';
      if (alongZ) {
        // passage runs along Z; jambs on the west/east sides
        for (const jx of [x0 + jamb / 2, x0 + CELL - jamb / 2]) {
          this._box(mat, jamb, top, CELL, jx, top / 2, z0 + CELL / 2, 8);
          this.physics.addBox(jx - jamb / 2, 0, z0, jx + jamb / 2, top, z0 + CELL, 'plaster');
        }
        this._box(mat, open, lintelH, CELL, x0 + CELL / 2, DOOR_HEIGHT + lintelH / 2, z0 + CELL / 2, 8);
        this.physics.addBox(x0, DOOR_HEIGHT, z0, x0 + CELL, top, z0 + CELL, 'plaster');
        // wooden frame on both ends
        for (const fz of [z0 + 0.06, z0 + CELL - 0.06]) {
          this._box('wood', open + 0.3, 0.22, 0.14, x0 + CELL / 2, DOOR_HEIGHT - 0.11, fz, 1);
          this._box('wood', 0.16, DOOR_HEIGHT, 0.14, x0 + jamb + 0.08, DOOR_HEIGHT / 2, fz, 1);
          this._box('wood', 0.16, DOOR_HEIGHT, 0.14, x0 + CELL - jamb - 0.08, DOOR_HEIGHT / 2, fz, 1);
        }
        // open door leaves resting against the jambs
        const leafW = open / 2 - 0.05;
        for (const [lx] of [[x0 + jamb + 0.05], [x0 + CELL - jamb - 0.05]]) {
          this._box('wood', 0.08, DOOR_HEIGHT - 0.15, leafW, lx, (DOOR_HEIGHT - 0.15) / 2, z0 + 0.2 + leafW / 2, 1.2);
          this.physics.addBox(lx - 0.04, 0, z0 + 0.2, lx + 0.04, DOOR_HEIGHT - 0.15, z0 + 0.2 + leafW, 'wood');
        }
        this._doorExtras(x0 + CELL / 2, z0, 0, -1, open, z);
        this._doorExtras(x0 + CELL / 2, z0 + CELL, 0, 1, open, z);
      } else {
        for (const jz of [z0 + jamb / 2, z0 + CELL - jamb / 2]) {
          this._box(mat, CELL, top, jamb, x0 + CELL / 2, top / 2, jz, 8);
          this.physics.addBox(x0, 0, jz - jamb / 2, x0 + CELL, top, jz + jamb / 2, 'plaster');
        }
        this._box(mat, CELL, lintelH, open, x0 + CELL / 2, DOOR_HEIGHT + lintelH / 2, z0 + CELL / 2, 8);
        this.physics.addBox(x0, DOOR_HEIGHT, z0, x0 + CELL, top, z0 + CELL, 'plaster');
        for (const fx of [x0 + 0.06, x0 + CELL - 0.06]) {
          this._box('wood', 0.14, 0.22, open + 0.3, fx, DOOR_HEIGHT - 0.11, z0 + CELL / 2, 1);
          this._box('wood', 0.14, DOOR_HEIGHT, 0.16, fx, DOOR_HEIGHT / 2, z0 + jamb + 0.08, 1);
          this._box('wood', 0.14, DOOR_HEIGHT, 0.16, fx, DOOR_HEIGHT / 2, z0 + CELL - jamb - 0.08, 1);
        }
        const leafW = open / 2 - 0.05;
        for (const lz of [z0 + jamb + 0.05, z0 + CELL - jamb - 0.05]) {
          this._box('wood', leafW, DOOR_HEIGHT - 0.15, 0.08, x0 + CELL - 0.2 - leafW / 2, (DOOR_HEIGHT - 0.15) / 2, lz, 1.2);
          this.physics.addBox(x0 + CELL - 0.2 - leafW, 0, lz - 0.04, x0 + CELL - 0.2, DOOR_HEIGHT - 0.15, lz + 0.04, 'wood');
        }
        this._doorExtras(x0, z0 + CELL / 2, -1, 0, open, z);
        this._doorExtras(x0 + CELL, z0 + CELL / 2, 1, 0, open, z);
      }
    }
  }

  /** Awning + lamp above a door opening. (nx, nz) is the outward normal of that face. */
  _doorExtras(fx, fz, nx, nz, open, seed) {
    const [cx, cz] = [Math.floor((fx + nx * 1 + this.half) / CELL), Math.floor((fz + nz * 1 + this.half) / CELL)];
    const c = this.ch(cx, cz);
    if (c === WALL || c === 'd') return;
    // lamp
    this._box('lamp', 0.35, 0.18, 0.25, fx + nx * 0.15, DOOR_HEIGHT + 0.45, fz + nz * 0.15, 1, false);
    this._box('metal', 0.08, 0.08, 0.35, fx + nx * 0.12, DOOR_HEIGHT + 0.6, fz + nz * 0.12, 1, false);
    if (hash2(cx * 7 + seed, cz * 3) < 0.55) {
      const len = 1.5;
      const w = open + 0.8;
      const g = new THREE.PlaneGeometry(nx ? len : w, nx ? w : len);
      g.rotateX(-Math.PI / 2);
      // slope downward away from the wall
      const ang = 0.38;
      if (nx) g.rotateZ(-nx * ang); else g.rotateX(nz * ang);
      g.translate(fx + nx * len / 2, DOOR_HEIGHT + 0.85, fz + nz * len / 2);
      this._add('awning', g);
    }
  }

  _buildPlatforms() {
    for (const h of [0.4, 0.8]) {
      const rects = this._rects((c) => (PLATFORM_H[c] || 0) === h);
      for (const r of rects) {
        const w = r.w * CELL, d = r.h * CELL;
        const cx = this.x0(r.x) + w / 2, cz = this.z0(r.z) + d / 2;
        this._box('tiles', w, h, d, cx, h / 2, cz, 4);
        this.physics.addBox(cx - w / 2, 0, cz - d / 2, cx + w / 2, h, cz + d / 2, 'concrete');
      }
    }
  }

  _buildTunnels() {
    const rects = this._rects((c) => ROOFED.has(c));
    for (const r of rects) {
      const w = r.w * CELL, d = r.h * CELL;
      const cx = this.x0(r.x) + w / 2, cz = this.z0(r.z) + d / 2;
      const thick = 0.6;
      this._box('concrete', w, thick, d, cx, TUNNEL_ROOF + thick / 2, cz, 4);
      this.physics.addBox(cx - w / 2, TUNNEL_ROOF, cz - d / 2, cx + w / 2, TUNNEL_ROOF + thick, cz + d / 2, 'concrete');
      // support beams
      const alongZ = d >= w;
      const len = alongZ ? d : w;
      for (let s = 2; s < len; s += 4) {
        if (alongZ) this._box('wood', w, 0.3, 0.3, cx, TUNNEL_ROOF - 0.15, cz - d / 2 + s, 1);
        else this._box('wood', 0.3, 0.3, d, cx - w / 2 + s, TUNNEL_ROOF - 0.15, cz, 1);
      }
      // Ceiling lamps on an 8m grid. Instead of real point lights (which every pixel on screen
      // would have to evaluate) each lamp gets a soft additive light pool on the floor.
      for (let a = 4; a < w; a += 8) for (let b = 4; b < d; b += 8) {
        const lx = cx - w / 2 + a, lz = cz - d / 2 + b;
        this._box('lamp', 0.5, 0.1, 0.5, lx, TUNNEL_ROOF - 0.05, lz, 1, false);
        const g = new THREE.PlaneGeometry(7, 7);
        g.rotateX(-Math.PI / 2);
        g.translate(lx, 0.06, lz);
        this._add('lightPool', g);
      }
    }
  }

  _buildLowWalls() {
    const rects = this._rects((c) => c === 'H');
    for (const r of rects) {
      const horizontal = r.w >= r.h;
      const w = horizontal ? r.w * CELL : 0.8;
      const d = horizontal ? 0.8 : r.h * CELL;
      const cx = this.x0(r.x) + (r.w * CELL) / 2, cz = this.z0(r.z) + (r.h * CELL) / 2;
      const h = 1.15;
      this._box('plaster3', w, h, d, cx, h / 2, cz, 8);
      this._box('concrete', w + 0.12, 0.12, d + 0.12, cx, h + 0.06, cz, 2);
      this.physics.addBox(cx - w / 2, 0, cz - d / 2, cx + w / 2, h + 0.12, cz + d / 2, 'concrete');
    }
  }

  _crate(size, x, y, z) {
    this._box('crate', size, size, size, x, y + size / 2, z, 1, false);
    this.physics.addBox(x - size / 2, y, z - size / 2, x + size / 2, y + size, z + size / 2, 'wood');
  }

  _buildProps() {
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      const c = PROP_OF[this.ch(x, z)];
      const cx = this.x0(x) + CELL / 2, cz = this.z0(z) + CELL / 2;
      const h1 = hash2(x, z), h2 = hash2(z * 3, x * 5);
      const jx = (h1 - 0.5) * 0.8, jz = (h2 - 0.5) * 0.8;
      if (c === 'c') {
        this._crate(1.7, cx + jx, 0, cz + jz);
        // a smaller crate to climb on
        const dir = Math.floor(h1 * 4);
        const off = [[1.35, 0], [-1.35, 0], [0, 1.35], [0, -1.35]][dir];
        this._crate(0.9, cx + jx + off[0], 0, cz + jz + off[1]);
      } else if (c === 'k') {
        this._crate(1.9, cx + jx * 0.5, 0, cz + jz * 0.5);
        this._crate(1.25, cx + jx * 0.5 + (h2 - 0.5) * 0.4, 1.9, cz + jz * 0.5 + (h1 - 0.5) * 0.4);
      } else if (c === 'b') {
        const spots = [[-0.5, -0.4], [0.45, -0.3], [0, 0.5]];
        spots.forEach(([ox, oz], i) => {
          const bx = cx + ox + jx * 0.5, bz = cz + oz + jz * 0.5;
          const g = new THREE.CylinderGeometry(0.38, 0.38, 1.15, 14);
          g.translate(bx, 0.575, bz);
          this._add(i === 1 ? 'barrelRed' : 'metal', g);
          // rims
          for (const ry of [0.3, 0.85]) {
            const rg = new THREE.TorusGeometry(0.385, 0.03, 4, 14);
            rg.rotateX(Math.PI / 2);
            rg.translate(bx, ry, bz);
            this._add('metal', rg);
          }
          this.physics.addBox(bx - 0.38, 0, bz - 0.38, bx + 0.38, 1.15, bz + 0.38, 'metal');
        });
      }
    }
  }

  /** Market stalls: a table against the wall, two poles and a sloped striped canopy. */
  _buildStalls() {
    for (const [cx, cz, side] of STALLS) {
      const wallX = side < 0 ? this.x0(cx) : this.x0(cx) + CELL; // face of the wall it leans on
      const zc = this.z0(cz) + CELL / 2;
      const out = -side; // direction away from the wall
      const tx = wallX + out * 0.55;
      this._box('wood', 0.9, 0.9, 2.6, tx, 0.45, zc, 1);
      this.physics.addBox(tx - 0.45, 0, zc - 1.3, tx + 0.45, 0.9, zc + 1.3, 'wood');
      // goods on the table
      this._box('crate', 0.5, 0.35, 0.5, tx, 1.08, zc - 0.7, 1, false);
      this._box('crate', 0.4, 0.3, 0.4, tx + out * 0.1, 1.05, zc + 0.6, 1, false);
      // poles at the outer edge
      const px = wallX + out * 2.1;
      for (const pz of [zc - 1.5, zc + 1.5]) {
        this._box('wood', 0.1, 2.3, 0.1, px, 1.15, pz, 1);
        this.physics.addBox(px - 0.06, 0, pz - 0.06, px + 0.06, 2.3, pz + 0.06, 'wood');
      }
      // canopy sloping down from the wall to the poles
      const g = new THREE.PlaneGeometry(2.3, 3.4);
      g.rotateX(-Math.PI / 2);
      g.rotateZ(out * -0.2);
      g.translate(wallX + out * 1.1, 2.55, zc);
      this._add('awning', g);
      this.physics.addBox(Math.min(wallX, px) , 2.3, zc - 1.7, Math.max(wallX, px), 2.8, zc + 1.7, 'wood');
    }
  }

  _buildWindows() {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      if (this.ch(x, z) !== WALL) continue;
      const height = this.wallHeight[z * this.cols + x];
      if (height < 6) continue;
      for (const [nx, nz] of dirs) {
        const n = this.ch(x + nx, z + nz);
        if (n === WALL || n === 'd' || ROOFED.has(n) || n === 'H') continue;
        if (x + nx < 0 || z + nz < 0 || x + nx >= this.cols || z + nz >= this.rows) continue;
        if (hash2(x * 13 + nx * 5, z * 17 + nz * 7) > 0.32) continue;
        const fx = this.x0(x) + CELL / 2 + nx * (CELL / 2);
        const fz = this.z0(z) + CELL / 2 + nz * (CELL / 2);
        const wy = 4.3;
        const ww = 1.1, wh = 1.5;
        const across = nx !== 0; // face normal along x → window spans z
        const sx = across ? 0.12 : ww, sz = across ? ww : 0.12;
        this._box('window', sx, wh, sz, fx + nx * 0.03, wy, fz + nz * 0.03, 1, false);
        // frame & sill
        this._box('concrete', across ? 0.25 : ww + 0.4, 0.14, across ? ww + 0.4 : 0.25, fx + nx * 0.1, wy - wh / 2 - 0.07, fz + nz * 0.1, 1);
        this._box('wood', across ? 0.16 : ww + 0.16, 0.1, across ? ww + 0.16 : 0.16, fx + nx * 0.06, wy + wh / 2 + 0.05, fz + nz * 0.06, 1);
        // open shutters
        for (const side of [-1, 1]) {
          const ox = across ? 0 : side * (ww / 2 + 0.32);
          const oz = across ? side * (ww / 2 + 0.32) : 0;
          this._box('wood', across ? 0.06 : 0.6, wh, across ? 0.6 : 0.06, fx + nx * 0.06 + ox, wy, fz + nz * 0.06 + oz, 1);
        }
      }
    }
  }

  /** Flat quad on the ground (or a wall when `vertical`) spanning `width` outward from an edge. */
  _rampQuad(key, edgeX, edgeZ, nx, nz, length, width, y, vertical = false) {
    const g = new THREE.PlaneGeometry(width, length);
    if (vertical) {
      // stands against a wall face: u runs bottom → top
      g.rotateZ(Math.PI / 2);
      g.rotateY(Math.atan2(-nz, nx) + Math.PI / 2);
      g.translate(edgeX + nx * 0.07, y + width / 2, edgeZ + nz * 0.07);
    } else {
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.atan2(-nz, nx));
      g.translate(edgeX + nx * width / 2, y, edgeZ + nz * width / 2);
    }
    this._add(key, g);
  }

  _blob(x, z, size, y = 0.05) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateX(-Math.PI / 2);
    g.translate(x, y, z);
    this._add('aoBlob', g);
  }

  /**
   * Baked ambient occlusion: soft dark ramps where walls meet the ground, grime at the
   * bottom of exposed walls, and blob shadows under props. Cheap, and works on every quality level.
   */
  _buildContactShadows() {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      if (this.ch(x, z) !== WALL) continue;
      for (const [nx, nz] of dirs) {
        const ax = x + nx, az = z + nz;
        if (ax < 0 || az < 0 || ax >= this.cols || az >= this.rows) continue;
        const n = this.ch(ax, az);
        if (n === WALL || n === 'd') continue;
        const ex = this.x0(x) + CELL / 2 + nx * CELL / 2;
        const ez = this.z0(z) + CELL / 2 + nz * CELL / 2;
        const gy = (PLATFORM_H[n] || 0) + 0.05;
        this._rampQuad('aoStrip', ex, ez, nx, nz, CELL, ROOFED.has(n) ? 1.8 : 1.4, gy);
        this._rampQuad('grime', ex, ez, nx, nz, CELL, 1.7, PLATFORM_H[n] || 0, true);
      }
    }
    // low walls
    for (const r of this._rects((c) => c === 'H')) {
      const horizontal = r.w >= r.h;
      const cx = this.x0(r.x) + (r.w * CELL) / 2, cz = this.z0(r.z) + (r.h * CELL) / 2;
      const len = (horizontal ? r.w : r.h) * CELL;
      for (const s of [-1, 1]) {
        if (horizontal) this._rampQuad('aoStrip', cx, cz + s * 0.4, 0, s, len, 0.9, 0.05);
        else this._rampQuad('aoStrip', cx + s * 0.4, cz, s, 0, len, 0.9, 0.05);
      }
    }
    // props
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      const c = PROP_OF[this.ch(x, z)];
      if (!c) continue;
      const cx = this.x0(x) + CELL / 2, cz = this.z0(z) + CELL / 2;
      this._blob(cx, cz, c === 'b' ? 2.6 : 3.4);
    }
  }

  _buildSkyline() {
    // Distant buildings and palms outside the playable area, visible over the walls.
    const rnd = seededRandom(99);
    const ring = [];
    for (let a = 0; a < Math.PI * 2; a += 0.11) ring.push(a);
    for (const a of ring) {
      const dist = this.half + 14 + rnd() * 40;
      const x = Math.cos(a) * dist * 1.05, z = Math.sin(a) * dist * 1.05;
      const w = 8 + rnd() * 14, d = 8 + rnd() * 14, h = 9 + rnd() * 14;
      this._box('far', w, h, d, x, h / 2, z, 4);
      if (rnd() < 0.25) {
        const g = new THREE.SphereGeometry(Math.min(w, d) * 0.35, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        g.translate(x, h, z);
        this._add('far', g);
      }
    }
    // Palms
    const palmSpots = [[-70, -40], [-72, 20], [70, -10], [68, 45], [-20, 72], [30, 70], [10, -72], [-45, -70], [52, -68]];
    const k = this.half / 64; // spots were authored for a 128m map
    for (const [px, pz] of palmSpots) this._palm(px * k, pz * k, 10 + rnd() * 5, rnd);
  }

  _palm(x, z, h, rnd) {
    const trunk = new THREE.CylinderGeometry(0.22, 0.38, h, 8, 4);
    const pos = trunk.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / h + 0.5;
      pos.setX(i, pos.getX(i) + y * y * 1.2);
    }
    trunk.translate(x, h / 2, z);
    this._add('palmTrunk', trunk);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rnd() * 0.3;
      const leaf = new THREE.PlaneGeometry(1.1, 5, 1, 4);
      const lp = leaf.attributes.position;
      for (let k = 0; k < lp.count; k++) {
        const t = lp.getY(k) / 5 + 0.5;
        lp.setZ(k, -t * t * 2.2);
        lp.setX(k, lp.getX(k) * (1 - t * 0.7));
      }
      leaf.translate(0, 2.5, 0);
      leaf.rotateX(-1.15);
      leaf.rotateY(a);
      leaf.translate(x + 1.2, h, z);
      this._add('palmLeaf', leaf);
    }
  }

  _buildMarkers() {
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      const c = this.ch(x, z);
      if (c !== 'A' && c !== 'B') continue;
      // find the centre of the site marker block
      const same = (dx, dz) => this.ch(x + dx, z + dz) === c;
      if (same(-1, 0) || same(0, -1)) continue;
      let w = 1, h = 1;
      while (same(w, 0)) w++;
      while (same(0, h)) h++;
      const cx = this.x0(x) + (w * CELL) / 2, cz = this.z0(z) + (h * CELL) / 2;
      const y = (PLATFORM_H[c] || 0) + 0.05;
      const mat = new THREE.MeshStandardMaterial({ map: c === 'A' ? this.tex.siteA : this.tex.siteB, transparent: true, depthWrite: false, roughness: 1 });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w, h) * CELL * 0.9, Math.min(w, h) * CELL * 0.9), mat);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(cx, y, cz);
      plane.receiveShadow = true;
      plane.userData.noAO = true;
      this.group.add(plane);
      this.keyPoints.push(new THREE.Vector3(cx, y - 0.05, cz));
      if (c === 'A') this.siteA = new THREE.Vector3(cx, y, cz);
      else this.siteB = new THREE.Vector3(cx, y, cz);
    }
  }

  _collectPoints() {
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      const c = this.ch(x, z);
      const p = new THREE.Vector3(this.x0(x) + CELL / 2, 0, this.z0(z) + CELL / 2);
      if (c === 'S') this.spawnPoints[0].push(p);
      if (c === 'N') this.spawnPoints[1].push(p);
    }
    // patrol key points: middle of lanes / courtyards
    for (const [x, z] of KEY_POINTS) this.keyPoints.push(new THREE.Vector3(this.x0(x) + CELL / 2, PLATFORM_H[this.ch(x, z)] || 0, this.z0(z) + CELL / 2));
  }

  _buildMinimap() {
    const px = 8;
    const c = document.createElement('canvas');
    c.width = this.cols * px;
    c.height = this.rows * px;
    const ctx = c.getContext('2d');
    const colors = {
      '#': '#2b2925', H: '#6b665c', '.': '#8d7752', ',': '#a08e70', t: '#5b5246', d: '#a08e70',
      s: '#9b8a6c', p: '#a99878', A: '#a99878', B: '#a08e70', N: '#6f87a8', S: '#a8875a', c: '#6a4c2c', k: '#5a3e22', b: '#55605a',
      C: '#4a3a28', K: '#3e2e1c',
    };
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      ctx.fillStyle = colors[this.ch(x, z)] || '#8d7752';
      ctx.fillRect(x * px, z * px, px, px);
    }
    // outline walls for readability
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1;
    for (let z = 0; z < this.rows; z++) for (let x = 0; x < this.cols; x++) {
      if (this.ch(x, z) !== WALL) continue;
      if (this.ch(x + 1, z) !== WALL) { ctx.beginPath(); ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px); ctx.stroke(); }
      if (this.ch(x - 1, z) !== WALL) { ctx.beginPath(); ctx.moveTo(x * px, z * px); ctx.lineTo(x * px, (z + 1) * px); ctx.stroke(); }
      if (this.ch(x, z + 1) !== WALL) { ctx.beginPath(); ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px); ctx.stroke(); }
      if (this.ch(x, z - 1) !== WALL) { ctx.beginPath(); ctx.moveTo(x * px, z * px); ctx.lineTo((x + 1) * px, z * px); ctx.stroke(); }
    }
    ctx.font = 'bold 22px Rajdhani, sans-serif';
    ctx.fillStyle = '#ff5a3c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const toPx = (v) => ((v + this.half) / CELL) * px;
    if (this.siteA) ctx.fillText('A', toPx(this.siteA.x), toPx(this.siteA.z));
    if (this.siteB) ctx.fillText('B', toPx(this.siteB.x), toPx(this.siteB.z));
    this.minimapCanvas = c;
    this.minimapScale = px / CELL; // pixels per meter
  }
}
