import * as THREE from 'three';
import { rand } from '../utils/helpers.js';

const PARTICLE_VERT = /* glsl */ `
  attribute float size;
  attribute vec4 pcolor;
  varying vec4 vColor;
  uniform float scale;
  void main() {
    vColor = vec4(pow(pcolor.rgb, vec3(2.2)), pcolor.a); // authored in sRGB, lit in linear
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const PARTICLE_FRAG = /* glsl */ `
  uniform sampler2D map;
  varying vec4 vColor;
  void main() {
    float a = texture2D(map, gl_PointCoord).a * vColor.a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A pool of CPU-simulated particles rendered as one Points draw call. */
class ParticlePool {
  constructor(max, texture, blending) {
    this.max = max;
    this.items = [];
    for (let i = 0; i < max; i++) {
      this.items.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, r: 1, g: 1, b: 1, a: 1, gravity: 0, drag: 0 });
    }
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.color = new Float32Array(max * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, scale: { value: 500 } },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(o) {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    Object.assign(p, { gravity: 0, drag: 1.5, grow: 0, a: 1 }, o);
    p.life = p.max;
    p.a0 = p.a;
    return p;
  }

  update(dt) {
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.life <= 0) { this.size[i] = 0; continue; }
      alive++;
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      const t = Math.max(0, p.life / p.max);
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.size[i] = p.life > 0 ? p.size : 0;
      this.color[i * 4] = p.r; this.color[i * 4 + 1] = p.g; this.color[i * 4 + 2] = p.b;
      this.color[i * 4 + 3] = p.a0 * t;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
    g.attributes.pcolor.needsUpdate = true;
    this.points.visible = alive > 0;
  }
}

const SURFACE_COLORS = {
  sand: [0.78, 0.66, 0.47],
  plaster: [0.82, 0.74, 0.6],
  concrete: [0.6, 0.58, 0.55],
  wood: [0.5, 0.34, 0.18],
  metal: [0.5, 0.5, 0.5],
};

/** Bullet tracers, impact particles, blood, bullet hole decals and the muzzle light. */
export class Effects {
  constructor(scene, textures) {
    this.scene = scene;
    this.dust = new ParticlePool(600, textures.particle, THREE.NormalBlending);
    this.sparks = new ParticlePool(300, textures.particle, THREE.AdditiveBlending);
    scene.add(this.dust.points, this.sparks.points);

    // Tracers: instanced stretched quads (additive, faded via instance colour)
    this.maxTracers = 48;
    const tg = new THREE.BoxGeometry(0.018, 0.018, 1);
    tg.translate(0, 0, -0.5);
    this.tracerMesh = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }), this.maxTracers);
    this.tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracerMesh.frustumCulled = false;
    this.tracers = [];
    for (let i = 0; i < this.maxTracers; i++) {
      this.tracers.push({ t: 1, len: 0, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0 });
      this.tracerMesh.setColorAt(i, new THREE.Color(0, 0, 0));
    }
    this.tracerCursor = 0;
    this.tracerMesh.userData.noAO = true;
    scene.add(this.tracerMesh);

    // Bullet holes: instanced decals in a ring buffer
    this.maxDecals = 160;
    const dg = new THREE.PlaneGeometry(0.14, 0.14);
    this.decalMesh = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({
      map: textures.bulletHole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1,
    }), this.maxDecals);
    this.decalMesh.count = 0;
    this.decalMesh.frustumCulled = false;
    this.decalMesh.receiveShadow = true;
    this.decalCursor = 0;
    this.decalMesh.userData.noAO = true;
    scene.add(this.decalMesh);

    // Floating dust motes catching the sun around the player
    this.maxMotes = 400;
    this.motePos = new Float32Array(this.maxMotes * 3);
    this.moteVel = new Float32Array(this.maxMotes * 3);
    const mSize = new Float32Array(this.maxMotes);
    const mCol = new Float32Array(this.maxMotes * 4);
    for (let i = 0; i < this.maxMotes; i++) {
      this.motePos[i * 3] = rand(-20, 20);
      this.motePos[i * 3 + 1] = rand(0, 8);
      this.motePos[i * 3 + 2] = rand(-20, 20);
      this.moteVel[i * 3] = rand(0.1, 0.45);
      this.moteVel[i * 3 + 1] = rand(-0.05, 0.08);
      this.moteVel[i * 3 + 2] = rand(-0.1, 0.25);
      mSize[i] = rand(0.012, 0.035);
      mCol[i * 4] = 1; mCol[i * 4 + 1] = 0.93; mCol[i * 4 + 2] = 0.8; mCol[i * 4 + 3] = rand(0.25, 0.6);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxMotes * 3), 3).setUsage(THREE.DynamicDrawUsage));
    mg.setAttribute('size', new THREE.BufferAttribute(mSize, 1));
    mg.setAttribute('pcolor', new THREE.BufferAttribute(mCol, 4));
    this.motes = new THREE.Points(mg, new THREE.ShaderMaterial({
      uniforms: { map: { value: textures.particle }, scale: { value: 500 } },
      vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 4;
    scene.add(this.motes);
    this.setMotes(0);

    // A single reused point light for muzzle flashes (always present → no shader recompiles)
    this.flashLight = new THREE.PointLight(0xffb060, 0, 10, 2);
    scene.add(this.flashLight);
    this.flashTime = 0;

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._z = new THREE.Vector3(0, 0, 1);
    this._c = new THREE.Color();
  }

  setViewport(heightPx, fovDeg) {
    const scale = heightPx / 2 / Math.tan((fovDeg * Math.PI) / 360);
    this.dust.material.uniforms.scale.value = scale;
    this.sparks.material.uniforms.scale.value = scale;
    this.motes.material.uniforms.scale.value = scale;
  }

  setMotes(n) {
    this.moteCount = Math.min(this.maxMotes, n);
    this.motes.geometry.setDrawRange(0, this.moteCount);
    this.motes.visible = this.moteCount > 0;
  }

  /** Drift the motes and wrap them inside a box around the camera. */
  updateMotes(dt, cam) {
    if (!this.moteCount) return;
    const out = this.motes.geometry.attributes.position.array;
    const P = this.motePos, V = this.moteVel;
    const t = performance.now() * 0.001;
    for (let i = 0; i < this.moteCount; i++) {
      const k = i * 3;
      P[k] += (V[k] + Math.sin(t * 0.7 + i) * 0.05) * dt;
      P[k + 1] += (V[k + 1] + Math.cos(t * 0.5 + i * 1.3) * 0.03) * dt;
      P[k + 2] += V[k + 2] * dt;
      // wrap relative to the camera (20m half-extent box, 0–8m high)
      let x = P[k] - cam.x, z = P[k + 2] - cam.z;
      x = ((x + 20) % 40 + 40) % 40 - 20;
      z = ((z + 20) % 40 + 40) % 40 - 20;
      P[k] = cam.x + x;
      P[k + 2] = cam.z + z;
      if (P[k + 1] > 8) P[k + 1] = 0.2; else if (P[k + 1] < 0.1) P[k + 1] = 7.9;
      out[k] = P[k]; out[k + 1] = P[k + 1]; out[k + 2] = P[k + 2];
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
  }

  setDecalLimit(n) {
    this.decalLimit = Math.min(this.maxDecals, n);
  }

  clear() {
    this.decalMesh.count = 0;
    this.decalCursor = 0;
    for (const p of this.dust.items) p.life = 0;
    for (const p of this.sparks.items) p.life = 0;
    for (const t of this.tracers) t.t = 1;
  }

  tracer(from, to) {
    const tr = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.maxTracers;
    tr.from.copy(from);
    tr.dir.subVectors(to, from);
    tr.dist = tr.dir.length();
    if (tr.dist < 0.5) { tr.t = 1; return; }
    tr.dir.divideScalar(tr.dist);
    tr.t = 0;
    tr.speed = 320;
    tr.len = Math.min(4, tr.dist * 0.5);
  }

  muzzleLight(pos) {
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 26;
    this.flashTime = 0.05;
  }

  impact(point, normal, surface) {
    const [r, g, b] = SURFACE_COLORS[surface] || SURFACE_COLORS.plaster;
    for (let i = 0; i < 6; i++) {
      this.dust.spawn({
        x: point.x + normal.x * 0.05, y: point.y + normal.y * 0.05, z: point.z + normal.z * 0.05,
        vx: normal.x * rand(0.6, 2.2) + rand(-0.6, 0.6), vy: normal.y * rand(0.6, 2) + rand(0, 1.2), vz: normal.z * rand(0.6, 2.2) + rand(-0.6, 0.6),
        size: rand(0.08, 0.2), grow: rand(0.3, 0.7), max: rand(0.5, 1.0), r: r * rand(0.85, 1.05), g: g * rand(0.85, 1.05), b: b * rand(0.85, 1.05), a: 0.55, gravity: 0.6, drag: 3,
      });
    }
    if (surface === 'metal' || surface === 'concrete' || Math.random() < 0.3) {
      for (let i = 0; i < 4; i++) {
        this.sparks.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: normal.x * 3 + rand(-3, 3), vy: normal.y * 3 + rand(0, 3), vz: normal.z * 3 + rand(-3, 3),
          size: rand(0.03, 0.06), max: rand(0.12, 0.3), r: 1, g: 0.75, b: 0.35, a: 1, gravity: 9, drag: 1,
        });
      }
    }
    this._decal(point, normal);
  }

  blood(point, dir, headshot) {
    const n = headshot ? 14 : 8;
    for (let i = 0; i < n; i++) {
      this.dust.spawn({
        x: point.x, y: point.y, z: point.z,
        vx: dir.x * rand(0.5, 2.5) + rand(-0.8, 0.8), vy: rand(-0.3, 1.4), vz: dir.z * rand(0.5, 2.5) + rand(-0.8, 0.8),
        size: rand(0.06, 0.16), grow: 0.25, max: rand(0.35, 0.7), r: 0.55, g: 0.03, b: 0.02, a: 0.85, gravity: 5, drag: 2,
      });
    }
  }

  _decal(point, normal) {
    const limit = this.decalLimit || this.maxDecals;
    const i = this.decalCursor % limit;
    this.decalCursor = (this.decalCursor + 1) % limit;
    this._q.setFromUnitVectors(this._z, normal);
    const roll = new THREE.Quaternion().setFromAxisAngle(normal, Math.random() * Math.PI * 2);
    this._q.premultiply(roll);
    const s = rand(0.8, 1.2);
    this._s.set(s, s, s);
    const p = point.clone().addScaledVector(normal, 0.012);
    this._m.compose(p, this._q, this._s);
    this.decalMesh.setMatrixAt(i, this._m);
    this.decalMesh.count = Math.max(this.decalMesh.count, i + 1);
    this.decalMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    this.dust.update(dt);
    this.sparks.update(dt);

    // tracers
    let any = false;
    for (let i = 0; i < this.maxTracers; i++) {
      const tr = this.tracers[i];
      if (tr.t >= 1) {
        this._s.set(0, 0, 0);
        this._m.compose(tr.from, this._q.identity(), this._s);
        this.tracerMesh.setMatrixAt(i, this._m);
        continue;
      }
      any = true;
      const travel = tr.t * tr.dist + tr.speed * dt;
      tr.t = Math.min(1, travel / tr.dist);
      const head = Math.min(tr.dist, travel);
      const len = Math.min(tr.len, head);
      const pos = tr.from.clone().addScaledVector(tr.dir, head);
      this._q.setFromUnitVectors(this._z, tr.dir); // box spans local z∈[-1,0] → trails behind the head
      this._s.set(1, 1, len);
      this._m.compose(pos, this._q, this._s);
      this.tracerMesh.setMatrixAt(i, this._m);
      const fade = 1 - tr.t * 0.6;
      this.tracerMesh.setColorAt(i, this._c.setRGB(3.2 * fade, 2.5 * fade, 1.4 * fade));
    }
    this.tracerMesh.instanceMatrix.needsUpdate = true;
    if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true;
    this.tracerMesh.visible = any;

    this.flashTime -= dt;
    if (this.flashTime <= 0) this.flashLight.intensity = 0;
  }
}
