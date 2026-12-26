import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface PostPipelineOptions {
  daylight: number;
  isNight: boolean;
  bathSteam: number;
}

export interface PostPipeline {
  setSize: (width: number, height: number, pixelRatio: number) => void;
  update: (opts: PostPipelineOptions) => void;
  render: () => void;
  dispose: () => void;
}

/**
 * GTA-inspired linear-HDR color grading shader applied prior to OutputPass
 * ACESFilmic tone mapping and sRGB transfer.
 */
export const FilmicGradingShader = {
  name: 'FilmicGradingShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunsetWarmth: { value: 0.0 },
    uNightMix: { value: 0.0 },
    uBathSteam: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSunsetWarmth;
    uniform float uNightMix;
    uniform float uBathSteam;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(texel.rgb, vec3(0.0));

      // Subtle contrast S-curve in Reinhard-compressed luminance space so HDR highlights stay unclipped.
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float compressed = lum / (1.0 + lum);
      float sCurve = compressed * compressed * (3.0 - 2.0 * compressed);
      float curved = mix(compressed, sCurve, 0.16);
      float scale = lum > 1e-5 ? (curved / max(1e-5, compressed)) : 1.0;
      col *= scale;

      // Shadow / highlight split-tone grading across midday, golden sunset, and night.
      float shadowW = pow(1.0 - clamp(compressed, 0.0, 1.0), 2.0);
      float highW = clamp(compressed, 0.0, 1.0);

      vec3 dayShadow = vec3(0.97, 0.99, 1.03);
      vec3 sunsetShadow = vec3(0.96, 0.94, 1.04);
      vec3 nightShadow = vec3(0.86, 0.94, 1.12);
      vec3 shadowTint = mix(dayShadow, sunsetShadow, uSunsetWarmth);
      shadowTint = mix(shadowTint, nightShadow, uNightMix);

      vec3 dayHigh = vec3(1.02, 1.01, 0.98);
      vec3 sunsetHigh = vec3(1.11, 1.01, 0.87);
      vec3 nightHigh = vec3(1.03, 1.00, 0.96);
      vec3 highTint = mix(dayHigh, sunsetHigh, uSunsetWarmth);
      highTint = mix(highTint, nightHigh, uNightMix);

      col *= mix(vec3(1.0), shadowTint, shadowW * 0.85);
      col *= mix(vec3(1.0), highTint, highW * 0.75);

      // Subtle radial edge vignette (~0.16 attenuation in corners).
      vec2 centered = vUv - 0.5;
      float distSq = dot(centered, centered);
      float vignette = 1.0 - smoothstep(0.14, 0.52, distSq) * 0.16;
      col *= vignette;

      // Warm humid bathhouse steam dreaminess & soft perimeter mist glow.
      if (uBathSteam > 0.001) {
        float steamHalo = smoothstep(0.10, 0.50, distSq);
        vec3 warmSteamColor = vec3(0.96, 0.86, 0.74);
        vec3 dreamLift = col * vec3(1.05, 1.01, 0.95) + vec3(0.055, 0.045, 0.036);
        col = mix(col, dreamLift, uBathSteam * 0.40);
        col = mix(col, warmSteamColor * 0.65 + col * 0.55, uBathSteam * steamHalo * 0.38);
      }

      gl_FragColor = vec4(max(col, vec3(0.0)), texel.a);
    }
  `,
};

/**
 * Creates a multi-pass HDR post-processing pipeline with MSAA HalfFloat target,
 * time-of-day adaptive UnrealBloom, GTA-style filmic color grading, and OutputPass.
 */
export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): PostPipeline {
  const sizeVec = renderer.getSize(new THREE.Vector2());
  let currentW = Math.max(1, Math.round(sizeVec.x));
  let currentH = Math.max(1, Math.round(sizeVec.y));
  let currentPR = Math.max(0.1, renderer.getPixelRatio());

  const maxSamples = renderer.capabilities.isWebGL2 ? renderer.capabilities.maxSamples : 0;
  const samples = maxSamples >= 4 ? 4 : maxSamples >= 2 ? 2 : 0;

  const renderTarget = new THREE.WebGLRenderTarget(currentW, currentH, {
    type: THREE.HalfFloatType,
    samples,
  });
  renderTarget.texture.name = 'PostPipeline.HDRTarget';

  const composer = new EffectComposer(renderer, renderTarget);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(currentW, currentH),
    0.2,
    0.52,
    0.94
  );
  const gradingPass = new ShaderPass(FilmicGradingShader);
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(gradingPass);
  composer.addPass(outputPass);
  composer.setPixelRatio(currentPR);

  const setSize = (width: number, height: number, pixelRatio: number): void => {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const safePR = Math.max(0.1, pixelRatio);

    if (safePR !== currentPR) {
      currentPR = safePR;
      if (safeW !== currentW || safeH !== currentH) {
        currentW = safeW;
        currentH = safeH;
        composer.setSize(safeW, safeH);
      }
      composer.setPixelRatio(safePR);
      return;
    }

    if (safeW !== currentW || safeH !== currentH) {
      currentW = safeW;
      currentH = safeH;
      composer.setSize(safeW, safeH);
    }
  };

  const update = (opts: PostPipelineOptions): void => {
    const d = THREE.MathUtils.clamp(opts.daylight, 0, 1);
    const steam = THREE.MathUtils.clamp(opts.bathSteam, 0, 1);
    const twilight = 4 * d * (1 - d);

    const sunsetWarmth = opts.isNight ? twilight * 0.45 : twilight;
    const nightMix = opts.isNight
      ? THREE.MathUtils.clamp(1 - d * 0.65, 0.35, 1)
      : THREE.MathUtils.smoothstep(1 - d, 0.45, 1);

    let bloomStrength = 0.4 - 0.25 * d + 0.04 * twilight;
    if (opts.isNight && d > 0.35) {
      bloomStrength = Math.max(bloomStrength, 0.32 + 0.08 * (1 - d));
    }
    bloomPass.strength = bloomStrength + steam * 0.12;
    bloomPass.threshold = 0.88 - steam * 0.06;

    gradingPass.uniforms.uSunsetWarmth.value = sunsetWarmth;
    gradingPass.uniforms.uNightMix.value = nightMix;
    gradingPass.uniforms.uBathSteam.value = steam;
  };

  const render = (): void => {
    composer.render();
  };

  const dispose = (): void => {
    renderPass.dispose();
    bloomPass.dispose();
    gradingPass.dispose();
    outputPass.dispose();
    composer.dispose();
  };

  return { setSize, update, render, dispose };
}
