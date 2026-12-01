import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * GTAO that skips helper objects (sky dome, decals, tracers, sprites…) flagged with userData.noAO,
 * and can run at a reduced internal resolution to save GPU time.
 */
class GameGTAOPass extends GTAOPass {
  setSize(width, height) {
    const s = this.resolutionScale ?? 0.5;
    super.setSize(Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s)));
  }

  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO) o.visible = false;
    });
  }
}

/** Filmic colour grade in display space: contrast, saturation, split toning and vignette. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    contrast: { value: 1.08 },
    saturation: { value: 1.08 },
    vignette: { value: 0.32 },
    shadowTint: { value: new THREE.Vector3(0.97, 0.99, 1.04) },
    highlightTint: { value: new THREE.Vector3(1.04, 1.0, 0.94) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float contrast, saturation, vignette;
    uniform vec3 shadowTint, highlightTint;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.5) * contrast + 0.5;
      col *= mix(shadowTint, highlightTint, smoothstep(0.15, 0.75, l));
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * Post-processing chain (High-dynamic-range, 4x MSAA):
 *   world → ambient occlusion → first-person weapon → bloom → tone mapping/sRGB → colour grade
 */
export class PostFX {
  constructor(renderer, scene, camera, vmScene, vmCamera) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(1);

    this.worldPass = new RenderPass(scene, camera);

    this.aoPass = new GameGTAOPass(scene, camera, size.x, size.y);
    this.aoPass.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
    this.aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.aoPass.blendIntensity = 0.9;

    // weapon drawn on top of the AO'd world, with its own depth
    this.vmPass = new RenderPass(vmScene, vmCamera);
    this.vmPass.clear = false;
    this.vmPass.clearDepth = true;

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 1.6);
    this.outputPass = new OutputPass();
    this.gradePass = new ShaderPass(GradeShader);

    for (const p of [this.worldPass, this.aoPass, this.vmPass, this.bloomPass, this.outputPass, this.gradePass]) this.composer.addPass(p);
    this.enabled = true;
  }

  /** Enable passes for a quality preset. */
  configure(q) {
    this.enabled = q.post;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== q.msaa) {
        rt.samples = q.msaa;
        rt.dispose(); // re-created with the new sample count on next use
      }
    }
    this.aoPass.enabled = !!q.ao;
    if (q.ao) {
      this.aoPass.resolutionScale = q.ao.scale;
      this.aoPass.updateGtaoMaterial({ samples: q.ao.samples });
    }
    this.bloomPass.enabled = !!q.bloom;
    this.gradePass.enabled = true;
  }

  setSize(width, height) {
    this.composer.setPixelRatio(1);
    this.composer.setSize(width, height); // bloom runs at half resolution internally
  }

  render(dt, showViewmodel) {
    this.vmPass.enabled = showViewmodel;
    this.composer.render(dt);
  }
}
