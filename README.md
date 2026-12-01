# DUNEFIRE — Tactical Ops

A browser-based tactical first-person shooter built with **Three.js**, **Vite** and plain **ES6 JavaScript** (no frameworks).
Fight bots on **Sandvale**, an original 160 m × 160 m desert map: two bomb-site plazas, Long A, A short, a market
plaza with stalls, Mid with double doors, a roofed warehouse hall, the B tunnel, B yard and a large spawn courtyard,
plus crates, barrels, low walls and raised platforms.

All textures, weapon/character models and sounds are generated procedurally at runtime: there are no binary assets to download.

## Quick start

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL (default `http://localhost:5173`) in a desktop browser (Chrome, Edge or Firefox), choose **PLAY** or
**PRACTICE**, and click the game view if the mouse isn't captured.

### Playing on a phone or tablet

`npm run dev` also prints a **Network** URL (for example `http://192.168.1.20:5173`). With the phone on the same Wi-Fi
as your computer, open that URL in Chrome (Android) or Safari (iOS) and hold the phone in landscape. Touch controls
switch on automatically. Add `?touch=1` or `?touch=0` to the URL to force touch mode on or off.

### Android app (APK)

`mobile/` is an Expo (React Native) app that runs the game full-screen in a WebView. The web build is inlined into
the app, so it works offline. It runs immersive (no status or navigation bars), locked to landscape, keeps the
screen awake, pauses on the back button, and closes the app from the main menu's EXIT.

Build a release APK locally (needs JDK 17+ and the Android SDK with `ANDROID_HOME` set):

```bash
cd mobile && npm install && npm run apk
```

The APK is written to `mobile/android/app/build/outputs/apk/release/app-release.apk`. That APK is signed with the
debug key, which is fine for installing directly on your own phone.

**Or build in the cloud with EAS** (Expo account `axroroooos-team`, no Android SDK needed):

```bash
cd mobile
npm install
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build -p android --profile preview
```

The `preview` profile produces an installable `.apk`, and `production` an `.aab` for Google Play. The game bundle
`mobile/game/gameHtml.js` is committed so cloud builds include it. After changing the game, run `npm run build:game` in
`mobile/` and commit the result.

Production build:

```bash
npm run build
```

```bash
npm run preview
```

## Game modes

| Mode | Description |
| --- | --- |
| **Deathmatch** | Free-for-all against 4–10 bots. Highest kills when the timer ends, or first to the kill limit, wins. Respawns are picked far from enemies. |
| **Team Deathmatch** | Sentinels (north) vs Nomads (south) with bot teammates (blue markers above their heads). The first team to the kill limit wins. |
| **Practice** | Six passive bots patrol the map, you have infinite reserve ammo, and an on-screen panel tracks kills, accuracy and headshot rate. |

Mode options: bot count (4–12), difficulty (Easy / Normal / Hard), time limit, kill limit and team.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` | Move |
| Mouse | Look |
| Left click | Shoot |
| Right click | Aim down sights (AWP: cycle 2 scope zoom levels) |
| `R` | Reload |
| `Space` | Jump |
| `Shift` | Walk (silent footsteps, better accuracy) |
| `Ctrl` / `C` | Crouch |
| `1`–`5`, mouse wheel | AK-47, M4A1, AWP, Desert Eagle, Glock-18 |
| `Q` | Last weapon |
| `Tab` | Scoreboard |
| `Esc` | Pause menu |

### Touch controls (phones/tablets)

| Control | Action |
| --- | --- |
| Left thumb (anywhere on the left side) | Virtual joystick: a light push walks quietly, a full push runs |
| Right thumb drag | Look around |
| **FIRE** (right, plus a second one on the left) | Hold to shoot; drag while holding to aim |
| **AIM** | Toggle aim down sights (AWP: cycles the scope zoom) |
| **R** / **JUMP** / **DUCK** | Reload / jump / crouch (toggle) |
| Weapon bar (bottom) | Tap to switch weapons |
| **☰** / **II** | Scoreboard (hold) / pause |

On phones the game starts on **Low** graphics with dynamic resolution, goes fullscreen and locks to landscape where the
browser allows it, asks you to rotate in portrait, and pauses when you switch apps.

> Browsers reserve **Ctrl+W** (close tab) in windowed mode. In fullscreen the game requests a keyboard lock (Chromium) so
> Ctrl works normally. Otherwise use **C** to crouch while moving forward. A "leave site?" prompt also guards against
> accidental closes mid-match.

## Features

- **Movement:** ground acceleration with friction, air control, jumping, walking, crouching (blocked under low ceilings),
  step-up onto small ledges and snap-down, landing dip, and footsteps that you and the bots can hear.
- **Weapons:** five hitscan weapons with per-weapon damage, armor penetration, range falloff, fire rate, magazine/reserve ammo
  and reload time. Learnable spray patterns, movement/air/crouch inaccuracy, a dynamic crosshair, muzzle flash with light,
  tracers, bullet-hole decals, impact dust and sparks, and blood. Head, chest, stomach and leg hitboxes.
- **Viewmodels:** procedural weapons and arms with bob, sway, kick, draw, magazine-swap reload animations and an AWP bolt
  cycle. The AWP has a scope overlay.
- **Bot AI:** a state machine (patrol, engage, chase) with A* pathfinding on the map grid. Bots have field-of-view and
  line-of-sight perception, reaction time, aim error that shrinks while tracking, strafing and counter-strafing, burst
  fire, crouch-spraying and reloading. They react to gunfire, footsteps and taking damage, and get unstuck by re-pathing.
  Difficulty scales all of these.
- **HUD:** health and armor, ammo, weapon list, rotating radar minimap (enemies appear when spotted or firing), match timer,
  team or leader scores, kill feed with headshot markers, hit markers, damage direction indicators, a death screen,
  scoreboard and FPS counter.
- **Audio:** Web Audio synthesis for gunshots (per weapon, spatialized, distance-filtered, with a reverb tail), reload foley,
  footsteps, impacts, hit and kill confirmations, UI sounds and ambient wind.
- **Graphics:**
  - An HDR post-processing pipeline: 4× MSAA, screen-space ambient occlusion (GTAO) on High and Ultra, bloom on the sun,
    lamps, tracers and muzzle flashes, ACES tone mapping, and a filmic colour grade with vignette.
  - Image-based lighting baked from the sky (with drifting clouds) into a PMREM environment map.
  - Normal maps generated from 1024² procedural textures, so plaster cracks, tile grout, sand and crate planks show relief.
  - Baked contact shadows and grime where walls meet the ground, blob shadows under props, sunlit dust motes, and
    rounded-edge weapon and soldier models.
- **Settings** (saved in localStorage): mouse sensitivity, horizontal FOV, invert Y, graphics quality (Low/Medium/High/Ultra:
  pixel ratio, shadows, shadow-map resolution, tunnel lights, decal budget, fog distance), render resolution
  (native, 1080p, 900p, 720p, 540p), master volume, crosshair size and colour, fullscreen and FPS display.

  | Preset | What you get |
  | --- | --- |
  | Low | No shadows or post-processing, 0.75× resolution (weak integrated GPUs) |
  | Medium (default) | Shadows (refreshed at half rate), 2× MSAA, bloom, colour grade, dust motes |
  | High | Soft 2048 shadows, 4× MSAA, half-resolution ambient occlusion, muzzle-flash light |
  | Ultra | 4096 shadow map, higher-resolution ambient occlusion, up to 1.5× pixel ratio |

  **Dynamic resolution** (on by default) lowers the render scale when FPS drops below about 50 and raises it again
  once it's stable. The FPS counter shows the current scale.

## Performance

- Static map geometry is merged into one mesh per material (about 20 draw calls for the whole map).
- Each bot is 4 draw calls: its parts are merged with vertex colours into one shared material.
- Tunnel and hall lamps use baked additive light pools instead of real point lights, so no per-pixel light loops.
- The sun's shadow camera follows the player, snapped to texels so shadows don't shimmer, and refreshes at the preset's rate.
- Pathfinding is A* with a binary heap on the 40×40 grid (about 1 ms corner to corner). Particles use a single `Points` draw call per blend mode, and tracers and decals are
  `InstancedMesh` ring buffers.
- Collision uses axis-aligned boxes with a uniform-grid broadphase, and raycasts use slab tests, so no physics engine is needed.
- Graphics presets scale resolution, shadows and post-processing, and dynamic resolution keeps the frame rate up.
  On a weak laptop use **Low**; on a gaming GPU try **High** or **Ultra**.

## Project structure

```
src/
  main.js              boot + wiring of game, menus and settings
  styles.css           menu + HUD styling
  game/
    Game.js            renderer, scene, match rules, hitscan, damage, spawning, main loop
    Player.js          player movement controller
    Camera.js          FPS camera: look, recoil, zoom, landing/death effects
    Physics.js         AABB collision world, body movement, raycasts, line of sight
    Input.js           keyboard/mouse + Pointer Lock
    Weapon.js          weapon stats, recoil patterns, procedural models, viewmodel + firing logic
    Enemy.js           bot soldier model + animation
    EnemyAI.js         bot brain (perception, combat, navigation)
    Navigation.js      grid A* pathfinding with path smoothing
    Map.js             Sandvale builder (geometry, colliders, props, minimap)
    mapLayout.js       ASCII layout of the map
    Effects.js         particles, tracers, decals, dust motes, muzzle light
    PostFX.js          post-processing chain (MSAA, GTAO, bloom, tone mapping, colour grade)
    HUD.js             heads-up display + radar
    Audio.js           procedural Web Audio engine
    Entity.js          shared combatant (health, armor, hitboxes)
  ui/
    Menu.js            main/pause/end menus and mode selection
    Settings.js        settings model + form
    TouchControls.js   mobile joystick, look-drag and on-screen buttons
  utils/
    helpers.js         math, storage, ray tests
    textures.js        procedural canvas textures
mobile/                Expo Android/iOS wrapper (App.js, app.json, icons)
scripts/build-mobile.mjs  inlines the web build into mobile/game/gameHtml.js
public/                static files (favicon; models/textures/sounds folders for future assets)
```

## Editing the map

`src/game/mapLayout.js` is a 40×40 grid of 4 m cells (`KEY_POINTS` are bot patrol spots, `STALLS` are market stalls). Change the characters (see the legend in that file) and the
geometry, colliders, navigation grid and minimap all rebuild from it automatically.
