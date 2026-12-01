import * as THREE from 'three';
import { createTextures } from '../utils/textures.js';
import { PhysicsWorld } from './Physics.js';
import { Navigation } from './Navigation.js';
import { GameMap } from './Map.js';
import { FPSCamera } from './Camera.js';
import { Input } from './Input.js';
import { Player } from './Player.js';
import { Bot } from './Enemy.js';
import { BotBrain } from './EnemyAI.js';
import { WeaponSystem, WEAPONS } from './Weapon.js';
import { Effects } from './Effects.js';
import { PostFX } from './PostFX.js';
import { TEAM_NAMES } from './Entity.js';
import { pick, rand, angleDiff, DEG } from '../utils/helpers.js';

const BOT_NAMES = ['Jackal', 'Mako', 'Kestrel', 'Brick', 'Tango', 'Raven', 'Saber', 'Onyx', 'Flint', 'Havoc', 'Echo', 'Viper', 'Cobalt', 'Drift'];

export const MODES = {
  dm: { id: 'dm', label: 'DEATHMATCH', respawn: 2.0, teams: false },
  tdm: { id: 'tdm', label: 'TEAM DEATHMATCH', respawn: 3.0, teams: true },
  practice: { id: 'practice', label: 'PRACTICE', respawn: 1.5, teams: false },
};

// pixelRatio: cap on devicePixelRatio · shadowEvery: re-render the shadow map every N frames
// post: HDR composer + colour grade · msaa: samples · bloom · ao: screen-space ambient occlusion
// flashLight: dynamic muzzle-flash point light (costs a light in every shader)
const QUALITY = {
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 512, shadowEvery: 2, shadowRange: 40, decals: 50, fogFar: 260, post: false, msaa: 0, bloom: false, ao: null, motes: 0, flashLight: false },
  medium: { pixelRatio: 1, shadows: true, shadowSize: 1024, shadowType: THREE.PCFShadowMap, shadowEvery: 2, shadowRange: 42, decals: 100, fogFar: 320, post: true, msaa: 2, bloom: true, ao: null, motes: 120, flashLight: false },
  high: { pixelRatio: 1, shadows: true, shadowSize: 2048, shadowType: THREE.PCFSoftShadowMap, shadowEvery: 1, shadowRange: 50, decals: 140, fogFar: 380, post: true, msaa: 4, bloom: true, ao: { scale: 0.5, samples: 10 }, motes: 220, flashLight: true },
  ultra: { pixelRatio: 1.5, shadows: true, shadowSize: 4096, shadowType: THREE.PCFSoftShadowMap, shadowEvery: 1, shadowRange: 60, decals: 160, fogFar: 420, post: true, msaa: 4, bloom: true, ao: { scale: 0.75, samples: 16 }, motes: 360, flashLight: true },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;
const SKY_FRAG = /* glsl */ `
  uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.5)) : mix(horizon, ground, clamp(-h * 4.0, 0.0, 1.0));
    float s = max(dot(d, sunDir), 0.0);
    // high thin clouds projected on a dome
    if (h > 0.0) {
      vec2 cp = d.xz / (h + 0.12) * 1.6;
      float c = smoothstep(0.5, 0.85, fbm(cp + vec2(3.0, 1.0)));
      c *= smoothstep(0.0, 0.18, h);
      vec3 cloudCol = mix(vec3(0.92, 0.9, 0.86), vec3(1.25, 1.1, 0.9), pow(s, 6.0));
      col = mix(col, cloudCol, c * 0.75);
    }
    col += vec3(1.0, 0.9, 0.7) * pow(s, 900.0) * 6.0;
    col += vec3(1.0, 0.78, 0.5) * pow(s, 12.0) * 0.28;
    // warm haze near the horizon
    col = mix(col, horizon * 1.05, (1.0 - smoothstep(0.0, 0.12, abs(h))) * 0.35);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Game {
  constructor(container, { audio, hud, onMatchEnd, onPause, onResume, onLockFailed }) {
    this.container = container;
    this.audio = audio;
    this.hud = hud;
    this.onMatchEnd = onMatchEnd;
    this.onPause = onPause;
    this.onLockFailed = onLockFailed;
    this.onResume = onResume;
    this.time = 0;
    this.running = false; // a match is loaded
    this.paused = true;
    this.ended = false;
    this.settings = null;
    this.combatants = [];
    this.bots = [];
    this.brains = new Map();
    this.teamScores = [0, 0];
    this.dynScale = 1; // dynamic resolution multiplier

    this._initRenderer();
    this.textures = createTextures(this.renderer.capabilities.getMaxAnisotropy());
    this._initScene();

    this.physics = new PhysicsWorld();
    this.map = new GameMap(this.textures);
    this.map.build(this.scene, this.physics);
    this.nav = new Navigation();
    this.effects = new Effects(this.scene, this.textures);

    this.fpsCam = new FPSCamera(window.innerWidth / window.innerHeight);
    this.camera = this.fpsCam.camera;
    this.scene.add(this.camera);
    this.input = new Input(this.renderer.domElement);
    this.input.onLockChange = (locked) => this._onLockChange(locked);

    this.player = new Player('You', 1);
    this.weapons = new WeaponSystem(this);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, this.weapons.vmScene, this.weapons.vmCamera);

    this._fpsFrames = 0;
    this._fpsTime = 0;
    this._spotTimer = 0;
    this._shadeTimer = 0;
    this._shade = 1;
    this._minimapTick = 0;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();

    window.addEventListener('resize', () => this._resize());
    this._resize();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this._frame());
    // idle camera for the menu backdrop
    this._menuCam(0);
  }

  // ------------------------------------------------------------------ setup
  _initRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = false;
    this.container.appendChild(r.domElement);
    r.domElement.tabIndex = 0;
    r.domElement.addEventListener('click', () => {
      if (this.running && !this.ended && !this.input.locked) this.requestLock();
    });
    this.renderer = r;
  }

  _initScene() {
    const s = new THREE.Scene();
    this.scene = s;
    const horizon = new THREE.Color(0xdcc9a6);
    s.background = horizon.clone();
    s.fog = new THREE.Fog(0xd5c3a2, 60, 320);

    const sunDir = new THREE.Vector3(-0.45, 0.85, 0.32).normalize();
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: {
          top: { value: new THREE.Color(0x4f86c6) },
          horizon: { value: new THREE.Color(0xe6d6b8) },
          ground: { value: new THREE.Color(0xc8b08a) },
          sunDir: { value: sunDir },
        },
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.sky.userData.noAO = true;
    s.add(this.sky);

    // Image-based lighting: bake the sky (with its sun) into a PMREM environment map so every
    // PBR surface gets soft sky ambient and subtle reflections.
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.sky.material));
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(envScene, 0.035).texture;
    pmrem.dispose();
    s.environment = this.envMap;
    s.environmentIntensity = 0.55;

    this.hemi = new THREE.HemisphereLight(0xcfe0ff, 0xa88a5e, 0.55);
    s.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffeccc, 2.8);
    sun.position.copy(sunDir).multiplyScalar(120);
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.near = 20; sc.far = 260;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    s.add(sun, sun.target);
    this.sun = sun;
    this.sunDir = sunDir;
    // light-space axes used to snap the moving shadow camera to whole texels (no shimmering)
    this._sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
    this._sunUp = new THREE.Vector3().crossVectors(sunDir, this._sunRight).normalize();
    this._shadowFrame = 0;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const aspect = w / h;
    const st = this.settings;
    const q = QUALITY[st?.quality || 'high'];
    if (st && st.resolution !== 'native') {
      const rh = Math.round(parseInt(st.resolution, 10) * this.dynScale);
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(Math.round(rh * aspect), rh, false);
    } else {
      const dpr = window.devicePixelRatio || 1;
      const base = q.pixelRatio < 1 ? q.pixelRatio : Math.min(dpr, q.pixelRatio);
      this.renderer.setPixelRatio(base * this.dynScale);
      this.renderer.setSize(w, h, false);
    }
    this.fpsCam.setAspect(aspect);
    this.weapons.vmCamera.aspect = aspect;
    this.weapons.vmCamera.updateProjectionMatrix();
    const buf = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.effects.setViewport(buf.y, this.camera.fov);
    if (this.postfx) this.postfx.setSize(buf.x, buf.y);
  }

  applySettings(st) {
    const prevQuality = this.settings?.quality;
    this.settings = { ...st };
    const q = QUALITY[st.quality] || QUALITY.high;
    const r = this.renderer;
    const shadowChanged = r.shadowMap.enabled !== q.shadows || (q.shadows && r.shadowMap.type !== q.shadowType);
    r.shadowMap.enabled = q.shadows;
    if (q.shadowType) r.shadowMap.type = q.shadowType;
    this.sun.castShadow = q.shadows;
    if (this.sun.shadow.mapSize.x !== q.shadowSize) {
      this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    if (shadowChanged || prevQuality !== st.quality) {
      this.scene.traverse((o) => {
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; });
      });
    }
    this.scene.fog.far = q.fogFar;
    this.effects.setDecalLimit(q.decals);
    this.effects.setMotes(q.motes);
    this.postfx.configure(q);
    this.effects.flashLight.visible = q.flashLight;
    this.quality = q;
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -q.shadowRange;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = q.shadowRange;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    if (!st.dynamicRes) this.dynScale = 1;
    this.fpsCam.horizontalFov = st.fov;
    this.audio.setVolume(st.volume);
    this.hud.showFps(st.showFps);
    this.hud.setCrosshairStyle(st.crosshairColor, st.crosshairSize);
    this._resize();
  }

  // ------------------------------------------------------------------ match lifecycle
  startMatch(config) {
    this.config = { ...config };
    this.mode = MODES[config.mode];
    this.ended = false;
    this.running = true;
    this.paused = true; // unpaused once the pointer is locked
    this.time = 0;
    this.matchTime = config.mode === 'practice' ? Infinity : config.timeLimit;
    this.teamScores = [0, 0];
    this.effects.clear();
    this.hud.clearKillfeed();
    this.hud.clearCenter();
    this.hud.clearDamage();

    // remove old bots
    for (const b of this.bots) this.scene.remove(b.model);
    this.bots = [];
    this.brains.clear();

    const p = this.player;
    p.team = config.mode === 'tdm' ? config.playerTeam : 1;
    p.kills = p.deaths = p.headshots = 0;
    this.weapons.setSleeveColor(p.team);
    this.weapons.reset(config.mode === 'practice');

    // create bots
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const count = config.bots;
    for (let i = 0; i < count; i++) {
      let team;
      if (config.mode === 'tdm') {
        // player's team gets one fewer bot so teams are even
        team = i < Math.floor((count + 1) / 2) ? 1 - p.team : p.team;
      } else team = i % 2;
      const weaponId = this._botWeapon(config.mode, team, i);
      const bot = new Bot({ name: names[i % names.length], team, weaponId, difficulty: config.difficulty });
      bot.marker.visible = config.mode === 'tdm' && team === p.team;
      this.scene.add(bot.model);
      this.bots.push(bot);
      this.brains.set(bot, new BotBrain(bot, config.difficulty, config.mode === 'practice'));
    }
    this.combatants = [p, ...this.bots];
    for (const c of this.combatants) this._spawn(c, true);

    this.hud.setModeLabel(this.mode.label + (config.mode === 'practice' ? ' · BOTS DO NOT SHOOT · INFINITE AMMO' : ''));
    this.hud.setPractice(config.mode === 'practice' ? '' : null);
    this.hud.show();
    this._updateScoresHud();
    this.audio.startAmbient();
  }

  _botWeapon(mode, team, i) {
    if (mode === 'practice') return pick(['ak47', 'm4a1', 'deagle']);
    if (i % 5 === 3) return 'awp';
    if (i % 7 === 5) return 'deagle';
    if (mode === 'tdm') return team === 0 ? 'ak47' : 'm4a1';
    return pick(['ak47', 'm4a1', 'ak47', 'm4a1', 'deagle']);
  }

  restart() {
    if (this.config) this.startMatch(this.config);
  }

  quit() {
    this.running = false;
    this.paused = true;
    this.ended = false;
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.hide();
    this.hud.setScope(false);
    this.audio.stopAmbient();
    for (const b of this.bots) this.scene.remove(b.model);
    this.bots = [];
    this.combatants = [];
    this.brains.clear();
  }

  requestLock() {
    this.input.enabled = true;
    this.audio.unlock();
    this.input.requestLock();
    // if the browser refuses (e.g. immediately after ESC), let the UI show "click to play"
    clearTimeout(this._lockTimer);
    this._lockTimer = setTimeout(() => {
      if (!this.input.locked && this.running && !this.ended && this.onLockFailed) this.onLockFailed();
    }, 600);
  }

  _onLockChange(locked) {
    if (!this.running || this.ended) return;
    if (locked) {
      this.paused = false;
      this.input.enabled = true;
      this.clock.getDelta();
      clearTimeout(this._lockTimer);
      if (this.onResume) this.onResume();
    } else {
      this.paused = true;
      if (this.onPause) this.onPause();
    }
  }

  pause() {
    this.paused = true;
    this.input.exitLock();
  }

  // ------------------------------------------------------------------ rules
  isHostile(a, b) {
    if (a === b) return false;
    if (this.mode.id === 'practice') return a.isPlayer || b.isPlayer;
    if (this.mode.teams) return a.team !== b.team;
    return true;
  }

  _spawn(c, initial = false) {
    let pos;
    if (this.mode.teams || (initial && c.isPlayer)) {
      const pts = this.map.spawnPoints[c.team];
      pos = this._freeSpot(pts);
    } else {
      // pick the candidate farthest from hostiles (with randomness)
      let best = null;
      let bestScore = -Infinity;
      for (let i = 0; i < 14; i++) {
        const cand = this.nav.randomWalkablePoint(new THREE.Vector3(), (ch) => ch !== 't' && ch !== 'd');
        let minD = 80;
        for (const o of this.combatants) {
          if (o === c || !o.alive || !this.isHostile(c, o)) continue;
          minD = Math.min(minD, o.pos.distanceTo(cand));
        }
        const score = Math.min(minD, 35) + Math.random() * 8;
        if (score > bestScore) { bestScore = score; best = cand; }
      }
      pos = this._jitter(best);
    }
    // face toward the map centre so you look at the action
    const yaw = Math.atan2(-(0 - pos.x), -(0 - pos.z)) + rand(-0.5, 0.5);
    c.resetForSpawn(pos, yaw);
    if (c.isPlayer) {
      this.fpsCam.yaw = yaw;
      this.fpsCam.pitch = 0;
      this.fpsCam.deathTilt = 0;
      this.weapons.refill();
      this.hud.clearCenter();
      this.hud.clearDamage();
    } else {
      c.mag = WEAPONS[c.weaponId].mag;
      c.reloadTimer = 0;
      c.cooldown = 0;
      c.deathT = 0;
      c.model.visible = true;
      c.model.rotation.set(0, yaw, 0);
      c.animate(0);
      const brain = this.brains.get(c);
      brain.reset();
      brain.desiredYaw = undefined;
    }
  }

  _freeSpot(points) {
    for (let tries = 0; tries < 20; tries++) {
      const p = this._jitter(pick(points));
      const crowded = this.combatants.some((o) => o.alive && o.pos.distanceTo(p) < 1.2);
      if (!crowded) return p;
    }
    return this._jitter(pick(points));
  }

  _jitter(p) {
    const out = p.clone();
    for (let i = 0; i < 6; i++) {
      out.set(p.x + rand(-1.2, 1.2), p.y, p.z + rand(-1.2, 1.2));
      const [cx, cz] = this.nav.worldToCell(out.x, out.z);
      out.y = this.nav.height[cz * this.nav.cols + cx] || 0;
      if (!this.physics.overlap(out.x - 0.35, out.y + 0.05, out.z - 0.35, out.x + 0.35, out.y + 1.8, out.z + 0.35)) return out;
    }
    return p.clone();
  }

  // ------------------------------------------------------------------ combat
  /** Hitscan shot. Returns { target, part, point } */
  fireHitscan(shooter, origin, dir, def, muzzlePos) {
    shooter.protectTimer = 0;
    shooter.lastFiredAt = this.time;
    const maxDist = 300;
    const worldHit = this.physics.raycast(origin, dir, maxDist);
    const wallDist = worldHit ? worldHit.distance : maxDist;

    let target = null;
    let part = null;
    let best = wallDist;
    for (const c of this.combatants) {
      if (c === shooter || !c.alive) continue;
      const h = c.hitTest(origin, dir, best);
      if (h && h.distance < best) { best = h.distance; target = c; part = h.part; }
    }
    const end = origin.clone().addScaledVector(dir, best);

    if (target) {
      if (this.isHostile(shooter, target)) {
        this.effects.blood(end, dir, part === 'head');
        this._damage(target, shooter, def, part, best, dir);
      }
    } else if (worldHit) {
      this.effects.impact(worldHit.point, worldHit.normal, worldHit.surface);
      this.audio.impact(worldHit.point, worldHit.surface);
    }

    if (!shooter.isPlayer || Math.random() < 0.7) this.effects.tracer(muzzlePos || origin, end);
    if (!shooter.isPlayer) {
      this.audio.gunshot(def.id, origin);
      this.effects.muzzleLight(muzzlePos || origin);
    }
    // gunfire is loud: nearby bots investigate
    for (const [bot, brain] of this.brains) {
      if (bot === shooter || !bot.alive) continue;
      if (bot.pos.distanceTo(origin) < (def.id === 'm4a1' ? 22 : 45)) brain.hearNoise(origin, shooter, this, true);
    }
    return { target, part, point: end };
  }

  _damage(target, attacker, def, part, dist, dir) {
    if (!target.alive || target.protectTimer > 0) return;
    let dmg = def.damage * Math.pow(def.rangeMod, dist / 12.7);
    const mult = part === 'head' ? def.headMult : part === 'stomach' ? 1.25 : part === 'legs' ? 0.75 : 1;
    dmg *= mult;
    let healthDmg = dmg;
    if (target.armor > 0 && part !== 'legs') {
      healthDmg = dmg * def.armorPen;
      const armorDmg = (dmg - healthDmg) * 0.5;
      target.armor = Math.max(0, target.armor - armorDmg);
    }
    target.health -= healthDmg;
    target.lastHitBy = attacker;
    const killed = target.health <= 0;

    if (target.isPlayer) {
      // direction indicator relative to view
      const a = Math.atan2(-(attacker.pos.x - target.pos.x), -(attacker.pos.z - target.pos.z));
      this.hud.damage(healthDmg, -angleDiff(this.fpsCam.yaw, a));
      this.audio.hurt();
      this.fpsCam.addPunch(rand(0.6, 1.4) * DEG * Math.min(2, healthDmg / 25), rand(-0.6, 0.6) * DEG);
    } else {
      const brain = this.brains.get(target);
      if (brain) brain.onDamaged(attacker, this);
    }
    if (attacker.isPlayer) {
      this.hud.hitmarker(part === 'head', killed);
      this.audio.hitmarker(part === 'head');
    }
    if (killed) this._kill(target, attacker, def, part === 'head', dir);
  }

  _kill(victim, killer, def, headshot, dir) {
    victim.alive = false;
    victim.health = 0;
    victim.deaths++;
    victim.respawnTimer = this.mode.respawn;
    if (killer && killer !== victim && this.isHostile(killer, victim)) {
      killer.kills++;
      if (headshot) killer.headshots++;
      if (this.mode.teams) this.teamScores[killer.team]++;
    }
    this.hud.killfeed(killer, victim, def.name, headshot, killer?.isPlayer || victim.isPlayer);

    if (victim.isPlayer) {
      this.hud.setScope(false);
      this.hud.centerMessage(`ELIMINATED<small>by ${killer.name} · ${def.name}${headshot ? ' · HEADSHOT' : ''}</small>`);
      this.audio.death(null);
      this.killerOfPlayer = killer;
    } else {
      const facing = new THREE.Vector3(-Math.sin(victim.yaw), 0, -Math.cos(victim.yaw));
      victim.die(facing.dot(dir) > 0 ? 1 : -1);
      if (this.audioNear(victim.pos, 40)) this.audio.death(victim.pos);
    }
    if (killer?.isPlayer) this.audio.killConfirm();
    this._updateScoresHud();
    this._checkLimits();
  }

  audioNear(pos, r) {
    return this.camera.position.distanceTo(pos) < r;
  }

  onFootstep(bot) {
    if (this.audioNear(bot.pos, 32)) this.audio.footstep(bot.pos, 'sand', 1);
    // footsteps alert hostile bots nearby
    for (const [other, brain] of this.brains) {
      if (other === bot || !other.alive) continue;
      if (other.pos.distanceTo(bot.pos) < 10) brain.hearNoise(bot.pos, bot, this, false);
    }
  }

  // ------------------------------------------------------------------ scores
  _updateScoresHud() {
    const p = this.player;
    this.hud.setKD(p.kills, p.deaths);
    if (this.mode.teams) {
      this.hud.setScores(TEAM_NAMES[p.team].toUpperCase(), this.teamScores[p.team], TEAM_NAMES[1 - p.team].toUpperCase(), this.teamScores[1 - p.team]);
    } else if (this.mode.id === 'dm') {
      const leader = this._leader(true);
      this.hud.setScores('YOU', p.kills, leader ? leader.name.toUpperCase() : 'LEADER', leader ? leader.kills : 0);
    } else {
      this.hud.setScores('KILLS', p.kills, 'BOTS', this.bots.length);
    }
  }

  _leader(excludePlayer = false) {
    let best = null;
    for (const c of this.combatants) {
      if (excludePlayer && c.isPlayer) continue;
      if (!best || c.kills > best.kills) best = c;
    }
    return best;
  }

  _checkLimits() {
    if (this.ended || this.mode.id === 'practice') return;
    const limit = this.config.killLimit;
    if (this.mode.teams) {
      if (this.teamScores[0] >= limit || this.teamScores[1] >= limit) this._endMatch();
    } else if (this.combatants.some((c) => c.kills >= limit)) this._endMatch();
  }

  _endMatch() {
    this.ended = true;
    this.paused = true;
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.setScope(false);
    const p = this.player;
    let title, sub, win;
    if (this.mode.teams) {
      const mine = this.teamScores[p.team], theirs = this.teamScores[1 - p.team];
      win = mine > theirs;
      title = mine === theirs ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT';
      sub = `${TEAM_NAMES[p.team]} ${mine} — ${theirs} ${TEAM_NAMES[1 - p.team]}`;
    } else {
      const sorted = [...this.combatants].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      win = sorted[0] === p;
      title = win ? 'VICTORY' : 'MATCH OVER';
      sub = win ? `You won with ${p.kills} kills.` : `${sorted[0].name} won with ${sorted[0].kills} kills. You placed #${sorted.indexOf(p) + 1}.`;
    }
    this.audio.matchEnd(win);
    if (this.onMatchEnd) this.onMatchEnd({ title, sub, rows: this.scoreRows() });
  }

  scoreRows() {
    return [...this.combatants]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map((c) => ({ name: c.name, team: c.team, teamLabel: this.mode.teams ? TEAM_NAMES[c.team] : '—', kills: c.kills, deaths: c.deaths, headshots: c.headshots, isPlayer: c.isPlayer }));
  }

  // ------------------------------------------------------------------ main loop
  _frame() {
    const raw = this.clock.getDelta();
    const dt = Math.min(0.05, raw);
    this._fpsFrames++;
    this._fpsTime += raw;
    if (this._fpsTime >= 0.5) {
      const fps = this._fpsFrames / this._fpsTime;
      this.hud.setFps(Math.round(fps), this.dynScale);
      this._adaptResolution(fps);
      this._fpsFrames = 0;
      this._fpsTime = 0;
    }

    if (!this.running) {
      this._menuCam(dt);
    } else if (!this.paused && !this.ended) {
      this._update(dt);
    }
    this.sky.position.copy(this.camera.position);
    this._updateShadows(this.running ? this.player.pos : this.camera.position);
    this.effects.updateMotes(dt, this.camera.position);
    this._render(dt);
    this.input.endFrame();
  }

  /**
   * Dynamic resolution: lower the render scale when the frame rate drops below ~50 FPS and
   * slowly raise it again while the game holds a steady ~60 (or the monitor's refresh rate).
   */
  _adaptResolution(fps) {
    if (!this.settings?.dynamicRes || !this.running || this.paused) { this._goodSamples = 0; return; }
    let next = this.dynScale;
    if (fps < 50) {
      next = Math.max(0.5, this.dynScale * Math.max(0.75, fps / 58));
      this._goodSamples = 0;
    } else if (fps >= 57) {
      this._goodSamples = (this._goodSamples || 0) + 1;
      if (this._goodSamples >= 8 && this.dynScale < 1) { next = Math.min(1, this.dynScale + 0.05); this._goodSamples = 0; }
    }
    next = Math.round(next * 20) / 20;
    if (next !== this.dynScale) {
      this.dynScale = next;
      this._resize();
    }
  }

  /** Keep the shadow camera centred on the player, snapped to texels, and refresh it at the preset's rate. */
  _updateShadows(center) {
    if (!this.renderer.shadowMap.enabled) return;
    const q = this.quality;
    this._shadowFrame++;
    if (this._shadowFrame % (q?.shadowEvery || 1) !== 0) return;
    const texel = (2 * (q?.shadowRange || 50)) / this.sun.shadow.mapSize.x;
    const r = Math.round(center.dot(this._sunRight) / texel) * texel;
    const u = Math.round(center.dot(this._sunUp) / texel) * texel;
    const d = center.dot(this.sunDir);
    const t = this.sun.target.position;
    t.copy(this._sunRight).multiplyScalar(r).addScaledVector(this._sunUp, u).addScaledVector(this.sunDir, d);
    this.sun.position.copy(t).addScaledVector(this.sunDir, 120);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
  }

  _menuCam(dt) {
    this._menuT = (this._menuT || 0) + dt * 0.04;
    const t = this._menuT;
    this.camera.position.set(Math.sin(t) * 30, 9 + Math.sin(t * 2.3) * 1.5, Math.cos(t) * 30 + 10);
    this.camera.lookAt(Math.sin(t + 1.2) * 10, 2, Math.cos(t + 1.2) * 10);
    if (this.camera.fov !== 65) { this.camera.fov = 65; this.camera.updateProjectionMatrix(); }
    this.effects.update(dt);
  }

  _update(dt) {
    this.time += dt;
    const p = this.player;
    const input = this.input;
    const cam = this.fpsCam;
    const st = this.settings;

    // ---- look ----
    const [mdx, mdy] = input.consumeMouse();
    if (p.alive) cam.look(mdx, mdy, st.sensitivity, st.invertY);
    this.weapons.mouseDelta = [mdx, mdy];

    // ---- player ----
    if (p.alive) {
      p.protectTimer = Math.max(0, p.protectTimer - dt);
      const ev = p.update(dt, input, this.physics, cam.yaw, this.weapons.def, this.weapons.ads, this.audio);
      if (ev.landed) {
        cam.landOffset = Math.min(0.12, p.fallSpeed * 0.012);
        this.audio.land();
      }
      if (ev.footstep) {
        for (const [bot, brain] of this.brains) if (bot.alive && bot.pos.distanceTo(p.pos) < 14) brain.hearNoise(p.pos, p, this, false);
      }
      p.pitch = cam.pitch;
    } else {
      p.respawnTimer -= dt;
      cam.deathTilt = Math.min(0.45, cam.deathTilt + dt * 1.2);
      p.height = Math.max(0.5, p.height - dt * 3);
      if (this.killerOfPlayer?.alive) {
        // turn toward the killer (killcam-lite)
        const k = this.killerOfPlayer.pos;
        const yaw = Math.atan2(-(k.x - p.pos.x), -(k.z - p.pos.z));
        cam.yaw += angleDiff(cam.yaw, yaw) * Math.min(1, dt * 3);
      }
      this.hud.centerMessage(`ELIMINATED<small>by ${this.killerOfPlayer?.name ?? '—'} · respawning in ${Math.max(0, p.respawnTimer).toFixed(1)}s</small>`);
      if (p.respawnTimer <= 0) this._spawn(p);
    }
    this.weapons.update(dt, input, p, cam);

    // ---- bots ----
    for (const bot of this.bots) {
      if (bot.alive) {
        bot.protectTimer = Math.max(0, bot.protectTimer - dt);
        this.brains.get(bot).update(dt, this);
      } else {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) this._spawn(bot);
        else if (bot.respawnTimer < 0.6) bot.model.visible = false;
      }
      bot.animate(dt);
    }

    // ---- camera / audio ----
    cam.update(dt, p.eyePosition(this._tmp));
    this.audio.setListener(this.camera.position, cam.aimDirection(this._tmp2));
    this.effects.update(dt);

    // viewmodel shading in tunnels/shadow
    this._shadeTimer -= dt;
    if (this._shadeTimer <= 0) {
      this._shadeTimer = 0.2;
      const up = this.physics.raycast(this.camera.position, new THREE.Vector3(0, 1, 0), 12);
      const toSun = this.physics.raycast(this.camera.position, this.sun.position.clone().normalize(), 60);
      this._shadeTarget = up ? 0.3 : toSun ? 0.62 : 1;
    }
    this._shade += ((this._shadeTarget ?? 1) - this._shade) * Math.min(1, dt * 5);
    this.weapons.setShade(this._shade);

    // ---- radar spotting ----
    this._spotTimer -= dt;
    if (this._spotTimer <= 0) {
      this._spotTimer = 0.2;
      this._updateSpotting();
    }

    // ---- HUD ----
    this.hud.setHealth(p.health, p.armor);
    if (this.matchTime !== Infinity) {
      this.matchTime -= dt;
      this.hud.setTimer(this.matchTime);
      if (this.matchTime <= 0) this._endMatch();
    } else this.hud.setTimer(0, true);
    if (++this._minimapTick % 2 === 0) {
      this.hud.drawMinimap(this.map, p, this.combatants, (c) => this.mode.id === 'practice' || c.spottedUntil > this.time, (c) => this.mode.teams && c.team === p.team);
    }
    this.hud.scoreboard(input.isDown('Tab'), input.isDown('Tab') ? this.scoreRows() : [], `${this.mode.label} · ${this.mode.teams ? `${this.teamScores[1]} : ${this.teamScores[0]}` : `FIRST TO ${this.config.killLimit}`}`);
    if (this.mode.id === 'practice') {
      const w = this.weapons;
      const acc = w.shotsFired ? Math.round((w.shotsHit / w.shotsFired) * 100) : 0;
      const hs = p.kills ? Math.round((p.headshots / p.kills) * 100) : 0;
      this.hud.setPractice(`PRACTICE STATS<br>Kills: <b>${p.kills}</b><br>Shots: ${w.shotsFired} · Hits: ${w.shotsHit}<br>Accuracy: <b>${acc}%</b><br>Headshot kills: <b>${hs}%</b>`);
    }
  }

  _updateSpotting() {
    const p = this.player;
    const eye = p.eyePosition(new THREE.Vector3());
    const fwd = this.fpsCam.aimDirection(new THREE.Vector3());
    const head = new THREE.Vector3();
    for (const c of this.bots) {
      if (!c.alive || !this.isHostile(p, c)) continue;
      let seen = this.time - c.lastFiredAt < 1.2 && c.pos.distanceTo(p.pos) < 55;
      if (!seen && p.alive) {
        c.chestPosition(head);
        const to = head.clone().sub(eye);
        const d = to.length();
        if (to.normalize().dot(fwd) > Math.cos(55 * DEG) && d < 120 && this.physics.lineOfSight(eye, head)) seen = true;
      }
      if (!seen && this.mode.teams) {
        for (const [ally, brain] of this.brains) {
          if (ally.team === p.team && ally.alive && brain.target === c && brain.state === 'engage') { seen = true; break; }
        }
      }
      if (seen) c.spottedUntil = this.time + 1;
    }
  }

  _render(dt = 0.016) {
    const r = this.renderer;
    const showVm = this.running && this.player.alive && this.weapons.root.visible;
    if (this.postfx.enabled) {
      this.postfx.render(dt, showVm);
      return;
    }
    r.clear();
    r.render(this.scene, this.camera);
    if (showVm) {
      r.clearDepth();
      r.render(this.weapons.vmScene, this.weapons.vmCamera);
    }
  }
}

