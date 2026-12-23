/**
 * Post-processing chain: MSAA scene render → bloom → speed-reactive
 * vignette / chromatic aberration / grain → ACES tone mapping + sRGB output.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const LensShader = {
  name: 'LensShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeed: { value: 0 },
    uTime: { value: 0 },
    uVignette: { value: 0.9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed;
    uniform float uTime;
    uniform float uVignette;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // Chromatic aberration grows toward the edges and with speed.
      float ca = (0.0012 + uSpeed * 0.0045) * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ca).b;
      // Radial speed blur on the periphery.
      if (uSpeed > 0.05) {
        vec3 acc = col;
        float s = uSpeed * 0.035 * smoothstep(0.04, 0.3, r2);
        for (int i = 1; i <= 4; i++) acc += texture2D(tDiffuse, vUv - c * s * float(i)).rgb;
        col = acc / 5.0;
      }
      float vig = smoothstep(0.85, 0.15, r2 * uVignette * (1.0 + uSpeed * 0.35));
      col *= mix(0.55, 1.0, vig);
      col += (rand(vUv + fract(uTime)) - 0.5) * 0.018;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** Clamp HDR radiance before bloom so the Preetham sun disc/halo glows instead of whiting out the frame. */
const ClampShader = {
  name: 'ClampShader',
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uMax: { value: 3.0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMax;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float m = max(max(c.r, c.g), c.b);
      gl_FragColor = vec4(c.rgb * min(1.0, uMax / max(m, 1e-4)), c.a);
    }`,
};

export class PostFX {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private lens: ShaderPass;
  private renderPass: RenderPass;
  enabled = true;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    msaa: number,
  ) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: msaa });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(new ShaderPass(ClampShader));
    // High threshold: only emissive lights/neon/sun glints bloom, not sunlit ground.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.4, 0.4, 1.4);
    this.composer.addPass(this.bloom);
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
    this.composer.addPass(new OutputPass());
  }

  setCamera(camera: THREE.Camera): void {
    this.renderPass.camera = camera;
  }

  setSize(w: number, h: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  setBloom(strength: number): void {
    this.bloom.strength = strength;
    this.bloom.enabled = strength > 0;
  }

  render(dt: number, speed01: number, t: number): void {
    this.lens.uniforms.uSpeed.value = speed01;
    this.lens.uniforms.uTime.value = t;
    this.composer.render(dt);
  }
}
