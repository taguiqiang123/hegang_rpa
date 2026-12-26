import * as THREE from 'three';

/** 固定噪声图在显卡上分层采样，云层与反射环境共享同一片天空。 */
function makeCloudNoise(): THREE.DataTexture {
  const pixels = new Uint8Array(256 * 256);
  let seed = 541;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const noise = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  return noise;
}

/** 按视线投影到云层，在地平线压缩云纹，避免天空随相机平移。 */
export function createCitySky(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      noiseMap: { value: makeCloudNoise() },
      sun: { value: new THREE.Vector3() },
      horizon: { value: new THREE.Color() },
      zenith: { value: new THREE.Color() },
      cloud: { value: new THREE.Color() },
      glow: { value: new THREE.Color() },
      daylight: { value: 1 },
      drift: { value: 0 },
    },
    vertexShader: `
      varying vec3 vRay;
      // 天空始终位于远裁剪面，平移不参与投影。
      void main() {
        vRay = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww;
      }`,
    fragmentShader: `
      varying vec3 vRay;
      uniform sampler2D noiseMap;
      uniform vec3 sun, horizon, zenith, cloud, glow;
      uniform float daylight, drift;

      // 多尺度噪声叠加产生云块和细碎边缘。
      float cloudCover(vec2 p) {
        float n = 0.;
        float weight = .52;
        for (int i = 0; i < 6; i++) {
          n += texture2D(noiseMap, p).r * weight;
          p = mat2(1.62, 1.25, -1.25, 1.62) * p;
          weight *= .5;
        }
        return smoothstep(.48, .69, n);
      }

      // 混合天空散射、受光云边和日轮，夜间只保留微弱的地平线亮度。
      void main() {
        vec3 ray = normalize(vRay);
        float y = max(0., ray.y);
        float cosine = clamp(dot(ray, sun), 0., 1.);
        vec3 sky = mix(horizon, zenith, 1. - exp(-y * 4.2));
        sky += glow * (.40 * pow(cosine, 9.) + .60 * pow(cosine, 60.));
        vec2 uv = ray.xz * .009 / (y + .072) + vec2(drift, .13);
        float cover = cloudCover(uv) * smoothstep(.012, .14, y);
        vec3 lit = cloud * (.65 + .5 * cosine) + glow * (1. - cover) * .53;
        sky = mix(sky, lit, cover * .9);
        sky += daylight * vec3(1., .63, .25) * .75 * pow(cosine, 370.);
        sky = mix(sky, vec3(1., .97, .88), daylight * smoothstep(.99966, .99982, cosine));
        gl_FragColor = vec4(sky, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = 1000;
  return sky;
}
