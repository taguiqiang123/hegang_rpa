import * as THREE from 'three';

export interface HorizonBackdropHandle {
  group: THREE.Group;
  update: (
    dt: number,
    daylight: number,
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3
  ) => void;
  dispose: () => void;
}

interface SharedAtmosphereUniforms {
  uHorizonColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uDaylight: { value: number };
  uTime: { value: number };
}

interface SteamPuffState {
  originX: number;
  originY: number;
  originZ: number;
  age: number;
  speed: number;
  baseScale: number;
  maxScale: number;
  riseHeight: number;
  driftX: number;
  driftZ: number;
  swirlPhase: number;
  isCoolingTower: boolean;
}

const POWER_PLANT_X = -140;
const POWER_PLANT_Z = -315;
const PLANT_TERRACE_Y = 8.5;

/** Deterministic 2D integer hash returning [0, 1). */
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Smooth 2D value noise with cubic Hermite interpolation. */
function valueNoise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Multi-octave deterministic FBM returning [0, 1]. */
function fbm2(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ridged FBM for rolling northeastern mountain crests. */
function ridgedFbm2(x: number, z: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 4; i++) {
    const n = valueNoise2(x * freq, z * freq);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.08;
  }
  return sum / norm;
}

/**
 * Expands circular radii softly toward the corners of the [-250, 250] playable
 * square so all perimeter silhouettes stay outside the boundary walls.
 */
function perimeterScale(angle: number): number {
  const maxAxis = Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)), 0.001);
  const boxScale = 1 / maxAxis;
  return THREE.MathUtils.lerp(1.0, boxScale, 0.85);
}

/**
 * Evaluates mountain elevation with deterministic FBM variation and carves a
 * terraced hillside saddle beneath the Hegang thermal power plant.
 */
function sampleMountainHeight(
  x: number,
  z: number,
  radialT: number,
  minPeak: number,
  maxPeak: number,
  seedOffset: number
): number {
  const envelope = Math.pow(Math.sin(Math.PI * THREE.MathUtils.clamp(radialT, 0, 1)), 1.25);
  const nx = x * 0.0085 + seedOffset;
  const nz = z * 0.0085 - seedOffset * 0.7;
  const rolling = fbm2(nx, nz, 4);
  const ridge = ridgedFbm2(nx * 1.45 + 11.3, nz * 1.45 - 7.1);
  const peak = THREE.MathUtils.lerp(minPeak, maxPeak, rolling * 0.58 + ridge * 0.42);
  let height = -1.2 + (peak + 1.2) * envelope;

  // Carve an industrial hillside bench around the power plant site (-140, -315).
  if (seedOffset < 10) {
    const dPlant = Math.hypot(x - POWER_PLANT_X, z - POWER_PLANT_Z);
    if (dPlant < 76) {
      const benchBlend = 1 - THREE.MathUtils.smoothstep(dPlant, 44, 76);
      height = THREE.MathUtils.lerp(height, PLANT_TERRACE_Y, benchBlend);
    }
  }
  return height;
}

/**
 * Creates a procedural 256x256 window grid texture encoding warm lit apartment
 * panes and dark masonry mullions for the distant Hegang skyline.
 */
function createSkylineWindowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#06070a';
  ctx.fillRect(0, 0, size, size);

  const cols = 16;
  const rows = 16;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h1 = hash2(c * 3.1 + 17, r * 5.7 + 29);
      const h2 = hash2(c * 7.3 + 41, r * 2.9 + 13);
      if (h1 > 0.34) {
        const warm = h2 > 0.22;
        const lum = 0.45 + h1 * 0.55;
        const cr = Math.round((warm ? 255 : 210) * lum);
        const cg = Math.round((warm ? 202 : 225) * lum);
        const cb = Math.round((warm ? 108 : 245) * lum);
        ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
        ctx.fillRect(c * cellW + 3, r * cellH + 3.5, cellW - 6, cellH - 7);
      } else {
        ctx.fillStyle = 'rgb(28, 34, 46)';
        ctx.fillRect(c * cellW + 3, r * cellH + 3.5, cellW - 6, cellH - 7);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a procedural red-and-white banded texture for the twin industrial
 * smokestacks of the Hegang thermal power plant.
 */
function createSmokestackBandTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bands = 10;
  const bandH = canvas.height / bands;
  for (let i = 0; i < bands; i++) {
    const isRed = i < 4 ? i % 2 === 0 : i === bands - 1 ? false : i % 2 === 0;
    ctx.fillStyle = isRed ? '#c83b30' : '#e7e2d8';
    ctx.fillRect(0, i * bandH, canvas.width, bandH + 1);
  }

  // Subtle concrete weathering gradient from base soot to upper sky-washed paint.
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, 'rgba(35, 32, 30, 0.28)');
  grad.addColorStop(0.25, 'rgba(0, 0, 0, 0.0)');
  grad.addColorStop(1, 'rgba(20, 18, 18, 0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a ShaderMaterial that blends mountain/industrial silhouettes smoothly
 * into WeatherTime's horizonColor with directional sun rim lighting.
 */
function createAtmosphericMeshMaterial(
  shared: SharedAtmosphereUniforms,
  opts: {
    baseColor?: number;
    useVertexColors?: boolean;
    map?: THREE.Texture | null;
    hazeMin: number;
    hazeMax: number;
    groundMistHeight: number;
    emissiveBoost?: number;
  }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHorizonColor: shared.uHorizonColor,
      uSunDir: shared.uSunDir,
      uDaylight: shared.uDaylight,
      uBaseColor: { value: new THREE.Color(opts.baseColor ?? 0xffffff) },
      uMap: { value: opts.map ?? null },
      uHasMap: { value: opts.map ? 1 : 0 },
      uUseVertexColors: { value: opts.useVertexColors ? 1 : 0 },
      uHazeMin: { value: opts.hazeMin },
      uHazeMax: { value: opts.hazeMax },
      uGroundMistHeight: { value: opts.groundMistHeight },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 0 },
    },
    vertexShader: /* glsl */ `
      #ifdef USE_COLOR
        varying vec3 vColor;
      #endif
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        #ifdef USE_COLOR
          vColor = color;
        #endif
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform float uDaylight;
      uniform vec3 uBaseColor;
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uUseVertexColors;
      uniform float uHazeMin;
      uniform float uHazeMax;
      uniform float uGroundMistHeight;
      uniform float uEmissiveBoost;

      #ifdef USE_COLOR
        varying vec3 vColor;
      #endif
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;

      void main() {
        vec3 albedo = uBaseColor;
        #ifdef USE_COLOR
          if (uUseVertexColors > 0.5) {
            albedo *= vColor;
          }
        #endif
        if (uHasMap > 0.5) {
          albedo *= texture2D(uMap, vUv).rgb;
        }

        vec3 n = normalize(vWorldNormal);
        vec3 sun = normalize(uSunDir);
        float ndl = clamp(dot(n, sun) * 0.65 + 0.35, 0.0, 1.0);
        float skyAmb = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);

        float sunsetWarmth = 4.0 * uDaylight * (1.0 - uDaylight);
        vec3 sunLight = mix(vec3(0.28, 0.34, 0.48), vec3(1.12, 1.06, 0.94), uDaylight);
        sunLight = mix(sunLight, vec3(1.22, 0.78, 0.45), sunsetWarmth * 0.7);
        vec3 ambLight = mix(vec3(0.16, 0.22, 0.34), vec3(0.55, 0.64, 0.76), uDaylight);

        vec3 lit = albedo * (ambLight * (0.65 + 0.35 * skyAmb) + sunLight * ndl * (0.35 + 0.65 * uDaylight));

        // Subtle golden backlight scatter around sun azimuth.
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunForward = pow(clamp(dot(viewDir, sun), 0.0, 1.0), 4.0);
        lit += uHorizonColor * sunForward * sunsetWarmth * 0.22;

        // Distance aerial haze + soft ground mist matching WeatherTime horizonColor.
        float camDist = length(vWorldPos.xz - cameraPosition.xz);
        float distHaze = mix(uHazeMin, uHazeMax, smoothstep(170.0, 560.0, camDist));
        float groundMist = exp(-max(0.0, vWorldPos.y) / max(0.5, uGroundMistHeight)) * 0.65;
        float haze = clamp(max(distHaze, groundMist), 0.0, 0.96);

        vec3 finalColor = mix(lit, uHorizonColor, haze);
        if (uEmissiveBoost > 0.001) {
          finalColor += albedo * uEmissiveBoost * (1.0 - haze * 0.4);
        }

        gl_FragColor = vec4(finalColor, 1.0);
      }
    `,
    vertexColors: Boolean(opts.useVertexColors),
    fog: false,
  });
}

/**
 * Generates an organic radial mountain ring BufferGeometry with deterministic
 * FBM ridge height and biome vertex coloring (pine forest to high granite).
 */
function createMountainRingGeometry(
  innerRadius: number,
  outerRadius: number,
  angularSegs: number,
  radialSegs: number,
  minPeak: number,
  maxPeak: number,
  seedOffset: number
): THREE.BufferGeometry {
  const ringVerts = angularSegs + 1;
  const totalVerts = ringVerts * (radialSegs + 1);
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  const forestDark = new THREE.Color(0x283e2a);
  const forestMid = new THREE.Color(0x3b5336);
  const slopeOlive = new THREE.Color(0x4b5c3e);
  const rockGrey = new THREE.Color(0x636a6e);
  const tmpColor = new THREE.Color();

  for (let r = 0; r <= radialSegs; r++) {
    const radialT = r / radialSegs;
    const baseRadius = THREE.MathUtils.lerp(innerRadius, outerRadius, radialT);
    for (let a = 0; a <= angularSegs; a++) {
      const u = a / angularSegs;
      const theta = u * Math.PI * 2;
      const scale = perimeterScale(theta);
      const radius = baseRadius * scale;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;

      const y = sampleMountainHeight(x, z, radialT, minPeak, maxPeak, seedOffset);
      const idx = r * ringVerts + a;

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u * 8;
      uvs[idx * 2 + 1] = radialT;

      const heightNorm = THREE.MathUtils.clamp((y - 2) / Math.max(12, maxPeak - 4), 0, 1);
      const patch = fbm2(x * 0.025 + seedOffset, z * 0.025, 2);

      tmpColor.copy(forestDark).lerp(forestMid, THREE.MathUtils.smoothstep(heightNorm, 0.05, 0.52));
      tmpColor.lerp(slopeOlive, patch * 0.42);
      if (heightNorm > 0.62) {
        tmpColor.lerp(rockGrey, THREE.MathUtils.smoothstep(heightNorm, 0.62, 0.96) * 0.85);
      }

      colors[idx * 3] = tmpColor.r;
      colors[idx * 3 + 1] = tmpColor.g;
      colors[idx * 3 + 2] = tmpColor.b;
    }
  }

  for (let r = 0; r < radialSegs; r++) {
    for (let a = 0; a < angularSegs; a++) {
      const i0 = r * ringVerts + a;
      const i1 = i0 + 1;
      const i2 = i0 + ringVerts;
      const i3 = i2 + 1;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an earth/sage terrain apron extending from under the city boundary
 * out beneath the foothills so there is never an open void around [-250, 250].
 */
function createGroundSkirtGeometry(): THREE.BufferGeometry {
  const angularSegs = 128;
  const radialSegs = 4;
  const ringVerts = angularSegs + 1;
  const totalVerts = ringVerts * (radialSegs + 1);
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  const innerColor = new THREE.Color(0x636c4e);
  const midColor = new THREE.Color(0x49583e);
  const outerColor = new THREE.Color(0x31432e);
  const tmpColor = new THREE.Color();

  const radii = [245, 278, 314, 370, 480];
  const heights = [-0.24, -0.14, -0.06, -0.18, -1.6];

  for (let r = 0; r <= radialSegs; r++) {
    const baseRadius = radii[r];
    const y = heights[r];
    const t = r / radialSegs;
    for (let a = 0; a <= angularSegs; a++) {
      const u = a / angularSegs;
      const theta = u * Math.PI * 2;
      const radius = baseRadius * perimeterScale(theta);
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;

      const idx = r * ringVerts + a;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = t;

      tmpColor.copy(innerColor).lerp(midColor, THREE.MathUtils.smoothstep(t, 0, 0.55));
      tmpColor.lerp(outerColor, THREE.MathUtils.smoothstep(t, 0.45, 1));
      colors[idx * 3] = tmpColor.r;
      colors[idx * 3 + 1] = tmpColor.g;
      colors[idx * 3 + 2] = tmpColor.b;
    }
  }

  for (let r = 0; r < radialSegs; r++) {
    for (let a = 0; a < angularSegs; a++) {
      const i0 = r * ringVerts + a;
      const i1 = i0 + 1;
      const i2 = i0 + ringVerts;
      const i3 = i2 + 1;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a hyperbolic concrete cooling tower LatheGeometry centered at y=0.
 */
function createCoolingTowerGeometry(height: number, baseR: number, throatR: number, topR: number): THREE.LatheGeometry {
  const points: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * height;
    // Smooth hyperbolic curve pinched around 72% height.
    const d = (t - 0.72) / 0.72;
    const radius = throatR + (baseR - throatR) * (d * d * 0.92);
    const flared = t > 0.72 ? THREE.MathUtils.lerp(radius, topR, (t - 0.72) / 0.28) : radius;
    points.push(new THREE.Vector2(flared, y));
  }
  points.push(new THREE.Vector2(topR - 0.65, height - 0.3));
  points.push(new THREE.Vector2(topR - 0.85, height - 4.0));
  return new THREE.LatheGeometry(points, 20);
}

/**
 * Creates the 360-degree distant Hegang landscape: layered Xiao Hinggan mountain
 * ridges, ~114 instanced outer-city skyline blocks with dusk/night window glow,
 * and the N/NW thermal power plant & coal-mine complex with animated steam plumes.
 */
export function createHorizonBackdrop(): HorizonBackdropHandle {
  const group = new THREE.Group();
  group.name = 'HegangHorizonBackdrop';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const shared: SharedAtmosphereUniforms = {
    uHorizonColor: { value: new THREE.Color(0xd5e7e7) },
    uSunDir: { value: new THREE.Vector3(0.42, 0.45, -0.78).normalize() },
    uDaylight: { value: 1.0 },
    uTime: { value: 0.0 },
  };

  // 1. Ground Skirt + Rolling Northeastern Mountain Rings (Near & Far)
  const skirtGeo = trackGeo(createGroundSkirtGeometry());
  const skirtMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      useVertexColors: true,
      hazeMin: 0.28,
      hazeMax: 0.86,
      groundMistHeight: 2.2,
    })
  );
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.frustumCulled = false;
  group.add(skirtMesh);

  const nearMountainGeo = trackGeo(createMountainRingGeometry(304, 392, 180, 10, 18, 48, 3.1));
  const nearMountainMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      useVertexColors: true,
      hazeMin: 0.34,
      hazeMax: 0.64,
      groundMistHeight: 9.0,
    })
  );
  const nearMountainMesh = new THREE.Mesh(nearMountainGeo, nearMountainMat);
  nearMountainMesh.frustumCulled = false;
  group.add(nearMountainMesh);

  const farMountainGeo = trackGeo(createMountainRingGeometry(366, 474, 180, 10, 34, 68, 27.4));
  const farMountainMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      useVertexColors: true,
      hazeMin: 0.56,
      hazeMax: 0.84,
      groundMistHeight: 14.0,
    })
  );
  const farMountainMesh = new THREE.Mesh(farMountainGeo, farMountainMat);
  farMountainMesh.frustumCulled = false;
  group.add(farMountainMesh);

  // 2. Distant Hegang City Skyline Silhouettes (~114 instanced mid-rise blocks)
  const windowTex = trackTex(createSkylineWindowTexture());
  const skylineGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const skylineMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uHorizonColor: shared.uHorizonColor,
        uSunDir: shared.uSunDir,
        uDaylight: shared.uDaylight,
        uWindowMap: { value: windowTex },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vInstColor;

        void main() {
          vec4 localPos = vec4(position, 1.0);
          vec3 localNormal = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            localNormal = mat3(instanceMatrix) * localNormal;
          #endif
          vec4 worldPos = modelMatrix * localPos;
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
          #ifdef USE_INSTANCING_COLOR
            vInstColor = instanceColor;
          #else
            vInstColor = vec3(0.54, 0.56, 0.60);
          #endif
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uDaylight;
        uniform sampler2D uWindowMap;

        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vInstColor;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 sun = normalize(uSunDir);
          float ndl = clamp(dot(n, sun) * 0.65 + 0.35, 0.0, 1.0);

          float sunsetWarmth = 4.0 * uDaylight * (1.0 - uDaylight);
          vec3 sunLight = mix(vec3(0.26, 0.32, 0.45), vec3(1.06, 1.01, 0.90), uDaylight);
          sunLight = mix(sunLight, vec3(1.18, 0.76, 0.44), sunsetWarmth * 0.68);
          vec3 ambLight = mix(vec3(0.14, 0.18, 0.28), vec3(0.52, 0.60, 0.70), uDaylight);

          float isRoof = step(0.7, abs(n.y));
          float uFacade = abs(n.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
          vec2 winUv = vec2(uFacade * 0.055, vWorldPos.y * 0.068);
          vec3 winSample = texture2D(uWindowMap, winUv).rgb;

          vec3 facadeColor = vInstColor * (0.86 + 0.14 * winSample.b);
          facadeColor = mix(facadeColor, vInstColor * 0.62, isRoof);

          vec3 lit = facadeColor * (ambLight * 0.62 + sunLight * ndl * (0.35 + 0.65 * uDaylight));

          float camDist = length(vWorldPos.xz - cameraPosition.xz);
          float distHaze = mix(0.24, 0.58, smoothstep(150.0, 480.0, camDist));
          float groundMist = exp(-max(0.0, vWorldPos.y) / 5.5) * 0.55;
          float haze = clamp(max(distHaze, groundMist), 0.0, 0.92);

          vec3 finalColor = mix(lit, uHorizonColor, haze);

          // Dusk/night warm yellow-amber apartment window glow when daylight < 0.45.
          float nightGlow = smoothstep(0.45, 0.06, uDaylight);
          float litMask = smoothstep(0.28, 0.65, winSample.r);
          vec3 warmGlow = vec3(1.0, 0.76, 0.34) * winSample * litMask * nightGlow * (1.0 - isRoof) * 1.45;
          finalColor += warmGlow * (1.0 - haze * 0.42);

          gl_FragColor = vec4(finalColor, 1.0);
        }
      `,
      fog: false,
    })
  );

  interface SkylinePlacement {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    rotY: number;
    color: THREE.Color;
  }

  const skylinePlacements: SkylinePlacement[] = [];
  const blockPalette = [
    new THREE.Color(0x887f74),
    new THREE.Color(0x9a7567),
    new THREE.Color(0x7c858e),
    new THREE.Color(0x938d82),
    new THREE.Color(0x6f7782),
    new THREE.Color(0xa18e78),
  ];

  const plantSightAngle = Math.atan2(POWER_PLANT_Z + 40, POWER_PLANT_X + 40);
  const candidateSlots = 124;
  for (let i = 0; i < candidateSlots; i++) {
    const baseAngle = (i / candidateSlots) * Math.PI * 2;
    const jitterAngle = baseAngle + (hash2(i, 11) - 0.5) * 0.025;
    const ringBand = i % 2 === 0 ? 273 + hash2(i, 23) * 13 : 289 + hash2(i, 37) * 16;
    const r = ringBand * perimeterScale(jitterAngle);
    const x = Math.cos(jitterAngle) * r;
    const z = Math.sin(jitterAngle) * r;

    // Avoid overlapping the Hegang Thermal Power Plant site.
    if (Math.hypot(x - POWER_PLANT_X, z - POWER_PLANT_Z) < 58) continue;

    // Keep buildings along the Plaza-to-Power-Plant sightline lower so the twin stacks shine.
    const angleDiff = Math.abs(Math.atan2(Math.sin(jitterAngle - plantSightAngle), Math.cos(jitterAngle - plantSightAngle)));
    const inSightCorridor = angleDiff < 0.16 && z < -220;

    const h = inSightCorridor
      ? 10 + hash2(i, 53) * 5.5
      : 10 + Math.pow(hash2(i, 53), 0.82) * 28;
    const w = 11 + hash2(i, 67) * 12;
    const d = 10 + hash2(i, 79) * 9;
    const rotY = -jitterAngle + (hash2(i, 97) - 0.5) * 0.25;
    const color = blockPalette[Math.floor(hash2(i, 109) * blockPalette.length)];

    skylinePlacements.push({ x, z, w, h, d, rotY, color });
  }

  const skylineMesh = new THREE.InstancedMesh(skylineGeo, skylineMat, skylinePlacements.length);
  skylineMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < skylinePlacements.length; i++) {
    const p = skylinePlacements[i];
    dummy.position.set(p.x, p.h * 0.5 - 0.2, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.w, p.h, p.d);
    dummy.updateMatrix();
    skylineMesh.setMatrixAt(i, dummy.matrix);
    skylineMesh.setColorAt(i, p.color);
  }
  skylineMesh.instanceMatrix.needsUpdate = true;
  if (skylineMesh.instanceColor) skylineMesh.instanceColor.needsUpdate = true;
  group.add(skylineMesh);

  // 3. Hegang Thermal Power Plant & Coal Mine Silhouette (x: -140, z: -315)
  const plantGroup = new THREE.Group();
  plantGroup.position.set(POWER_PLANT_X, 0, POWER_PLANT_Z);
  // Orient local +X perpendicular to the New Century Plaza vista ray for clean silhouette separation.
  plantGroup.rotation.y = 0.34;
  group.add(plantGroup);

  const plinthGeo = trackGeo(new THREE.CylinderGeometry(52, 68, 10.5, 28));
  const plinthMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      baseColor: 0x3b4b36,
      hazeMin: 0.34,
      hazeMax: 0.60,
      groundMistHeight: 7.0,
    })
  );
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = PLANT_TERRACE_Y - 5.25;
  plantGroup.add(plinth);

  const concreteMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      baseColor: 0x888f96,
      hazeMin: 0.28,
      hazeMax: 0.52,
      groundMistHeight: 6.5,
    })
  );
  const darkMetalMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      baseColor: 0x434a54,
      hazeMin: 0.28,
      hazeMax: 0.52,
      groundMistHeight: 6.5,
    })
  );
  const hallMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      baseColor: 0x5c646e,
      hazeMin: 0.28,
      hazeMax: 0.52,
      groundMistHeight: 6.5,
    })
  );

  // Two hyperbolic concrete cooling towers
  const towerGeo = trackGeo(createCoolingTowerGeometry(34, 12.2, 7.3, 8.7));
  const towerInteriorGeo = trackGeo(new THREE.CircleGeometry(7.9, 18));
  towerInteriorGeo.rotateX(-Math.PI / 2);
  const towerPositions: Array<[number, number]> = [
    [13, -9],
    [32, -4],
  ];
  for (const [tx, tz] of towerPositions) {
    const tower = new THREE.Mesh(towerGeo, concreteMat);
    tower.position.set(tx, PLANT_TERRACE_Y, tz);
    plantGroup.add(tower);

    const interior = new THREE.Mesh(towerInteriorGeo, darkMetalMat);
    interior.position.set(tx, PLANT_TERRACE_Y + 30.2, tz);
    plantGroup.add(interior);
  }

  // Two tall red-and-white banded industrial smokestacks
  const stackTex = trackTex(createSmokestackBandTexture());
  const stackMat = trackMat(
    createAtmosphericMeshMaterial(shared, {
      baseColor: 0xffffff,
      map: stackTex,
      hazeMin: 0.24,
      hazeMax: 0.48,
      groundMistHeight: 6.0,
    })
  );

  const stackSpecs: Array<{ x: number; z: number; h: number }> = [
    { x: -24, z: -5, h: 56 },
    { x: -12, z: -2, h: 51 },
  ];
  const beaconMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff3b24, fog: false })
  );
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.65, 8, 8));
  const beacons: THREE.Mesh[] = [];

  for (const s of stackSpecs) {
    const stackGeo = trackGeo(new THREE.CylinderGeometry(1.32, 2.55, s.h, 16, 1));
    const stack = new THREE.Mesh(stackGeo, stackMat);
    stack.position.set(s.x, PLANT_TERRACE_Y + s.h * 0.5, s.z);
    plantGroup.add(stack);

    const lipGeo = trackGeo(new THREE.CylinderGeometry(1.52, 1.38, 1.4, 16));
    const lip = new THREE.Mesh(lipGeo, darkMetalMat);
    lip.position.set(s.x, PLANT_TERRACE_Y + s.h - 0.5, s.z);
    plantGroup.add(lip);

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(s.x, PLANT_TERRACE_Y + s.h + 0.5, s.z);
    plantGroup.add(beacon);
    beacons.push(beacon);
  }

  // Boiler hall, turbine annex, coal bunkers, and inclined conveyor bridge
  const boilerGeo = trackGeo(new THREE.BoxGeometry(34, 21, 18));
  const boilerHall = new THREE.Mesh(boilerGeo, hallMat);
  boilerHall.position.set(-4, PLANT_TERRACE_Y + 10.5, 9);
  plantGroup.add(boilerHall);

  const clerestoryGeo = trackGeo(new THREE.BoxGeometry(28, 3.8, 7));
  const clerestory = new THREE.Mesh(clerestoryGeo, darkMetalMat);
  clerestory.position.set(-4, PLANT_TERRACE_Y + 22.8, 9);
  plantGroup.add(clerestory);

  const turbineGeo = trackGeo(new THREE.BoxGeometry(24, 15, 14));
  const turbineHall = new THREE.Mesh(turbineGeo, concreteMat);
  turbineHall.position.set(22, PLANT_TERRACE_Y + 7.5, 12);
  plantGroup.add(turbineHall);

  const siloGeo = trackGeo(new THREE.CylinderGeometry(3.4, 3.4, 18, 14));
  for (const sx of [-26, -19]) {
    const silo = new THREE.Mesh(siloGeo, darkMetalMat);
    silo.position.set(sx, PLANT_TERRACE_Y + 9, 10);
    plantGroup.add(silo);
  }

  const headframeBaseX = -41;
  const headframeBaseZ = -10;
  const convStart = new THREE.Vector3(headframeBaseX, PLANT_TERRACE_Y + 5, headframeBaseZ);
  const convEnd = new THREE.Vector3(-19, PLANT_TERRACE_Y + 16, 8);
  const convLen = convStart.distanceTo(convEnd);
  const conveyorGeo = trackGeo(new THREE.BoxGeometry(2.4, 2.2, convLen));
  const conveyor = new THREE.Mesh(conveyorGeo, darkMetalMat);
  conveyor.position.copy(convStart).lerp(convEnd, 0.5);
  conveyor.lookAt(convEnd);
  plantGroup.add(conveyor);

  // Coal-mine headframe truss (4-leg steel A-frame + cross-bracing + twin sheave wheels)
  const headframeGroup = new THREE.Group();
  headframeGroup.position.set(headframeBaseX, PLANT_TERRACE_Y, headframeBaseZ);
  plantGroup.add(headframeGroup);

  const hfHeight = 27;
  const baseSpread = 5.4;
  const topSpread = 1.9;
  const legGeo = trackGeo(new THREE.BoxGeometry(0.75, 1, 0.75));
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const legLength = Math.hypot(hfHeight, baseSpread - topSpread);
  const legTilt = Math.atan2(baseSpread - topSpread, hfHeight);

  for (const [cx, cz] of corners) {
    const leg = new THREE.Mesh(legGeo, darkMetalMat);
    leg.scale.set(1, legLength, 1);
    leg.position.set(
      cx * (baseSpread + topSpread) * 0.5,
      hfHeight * 0.5,
      cz * (baseSpread + topSpread) * 0.5
    );
    leg.rotation.set(-cz * legTilt, 0, cx * legTilt);
    headframeGroup.add(leg);
  }

  // Horizontal truss tiers and diagonal struts
  const beamGeo = trackGeo(new THREE.BoxGeometry(1, 0.55, 0.55));
  for (const level of [0.28, 0.56, 0.84, 0.99]) {
    const span = THREE.MathUtils.lerp(baseSpread, topSpread, level) * 2;
    const y = hfHeight * level;
    for (const side of [-1, 1]) {
      const xBeam = new THREE.Mesh(beamGeo, darkMetalMat);
      xBeam.scale.set(span, 1, 1);
      xBeam.position.set(0, y, side * span * 0.5);
      headframeGroup.add(xBeam);

      const zBeam = new THREE.Mesh(beamGeo, darkMetalMat);
      zBeam.scale.set(span, 1, 1);
      zBeam.rotation.y = Math.PI / 2;
      zBeam.position.set(side * span * 0.5, y, 0);
      headframeGroup.add(zBeam);
    }
  }

  const crownGeo = trackGeo(new THREE.BoxGeometry(4.8, 1.4, 4.8));
  const crown = new THREE.Mesh(crownGeo, darkMetalMat);
  crown.position.set(0, hfHeight + 0.5, 0);
  headframeGroup.add(crown);

  const sheaveGeo = trackGeo(new THREE.TorusGeometry(2.2, 0.28, 8, 18));
  for (const wx of [-1.0, 1.0]) {
    const wheel = new THREE.Mesh(sheaveGeo, darkMetalMat);
    wheel.position.set(wx, hfHeight + 2.6, 0);
    wheel.rotation.y = Math.PI / 2;
    headframeGroup.add(wheel);
  }

  const hoistHouseGeo = trackGeo(new THREE.BoxGeometry(11, 6.5, 8));
  const hoistHouse = new THREE.Mesh(hoistHouseGeo, hallMat);
  hoistHouse.position.set(7, 3.25, -5);
  headframeGroup.add(hoistHouse);

  // 4. 18 Animated Rising 3D Soft Steam / Smoke Puffs
  const puffCount = 18;
  const puffGeo = trackGeo(new THREE.IcosahedronGeometry(1, 2));
  const puffOpacities = new Float32Array(puffCount);
  const opacityAttr = new THREE.InstancedBufferAttribute(puffOpacities, 1);
  opacityAttr.setUsage(THREE.DynamicDrawUsage);
  puffGeo.setAttribute('aOpacity', opacityAttr);

  const puffMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uHorizonColor: shared.uHorizonColor,
        uSunDir: shared.uSunDir,
        uDaylight: shared.uDaylight,
      },
      vertexShader: /* glsl */ `
        attribute float aOpacity;
        varying float vOpacity;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        void main() {
          vOpacity = aOpacity;
          vec4 localPos = vec4(position, 1.0);
          vec3 localNormal = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            localNormal = mat3(instanceMatrix) * localNormal;
          #endif
          vec4 worldPos = modelMatrix * localPos;
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uDaylight;

        varying float vOpacity;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        void main() {
          vec3 n = normalize(vWorldNormal);
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          // Soft Fresnel-faded sphere silhouette so 3D puffs dissolve without sharp edges.
          float fresnel = pow(clamp(dot(n, viewDir), 0.0, 1.0), 1.65);

          vec3 sun = normalize(uSunDir);
          float sunLit = clamp(dot(n, sun) * 0.5 + 0.5, 0.0, 1.0);
          float sunsetWarmth = 4.0 * uDaylight * (1.0 - uDaylight);

          vec3 shadowTone = mix(vec3(0.24, 0.28, 0.36), vec3(0.68, 0.72, 0.76), uDaylight);
          vec3 litTone = mix(vec3(0.38, 0.42, 0.50), vec3(0.98, 0.96, 0.92), uDaylight);
          litTone = mix(litTone, vec3(1.08, 0.84, 0.62), sunsetWarmth * 0.85);

          vec3 steamCol = mix(shadowTone, litTone, sunLit);
          steamCol = mix(steamCol, uHorizonColor, 0.32);

          float alpha = fresnel * vOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(steamCol, alpha);
        }
      `,
      fog: false,
    })
  );

  const steamMesh = new THREE.InstancedMesh(puffGeo, puffMat, puffCount);
  steamMesh.frustumCulled = false;
  steamMesh.renderOrder = 2;
  plantGroup.add(steamMesh);

  const puffs: SteamPuffState[] = [];
  // 6 rising puffs per smokestack (12 total)
  for (let sIdx = 0; sIdx < stackSpecs.length; sIdx++) {
    const s = stackSpecs[sIdx];
    for (let k = 0; k < 6; k++) {
      puffs.push({
        originX: s.x,
        originY: PLANT_TERRACE_Y + s.h + 0.8,
        originZ: s.z,
        age: k / 6 + sIdx * 0.08,
        speed: 0.072 + hash2(sIdx, k + 3) * 0.02,
        baseScale: 1.9,
        maxScale: 8.6,
        riseHeight: 34,
        driftX: 28,
        driftZ: 9,
        swirlPhase: k * 1.4 + sIdx * 2.1,
        isCoolingTower: false,
      });
    }
  }
  // 3 softer broad steam puffs per cooling tower (6 total)
  for (let tIdx = 0; tIdx < towerPositions.length; tIdx++) {
    const [tx, tz] = towerPositions[tIdx];
    for (let k = 0; k < 3; k++) {
      puffs.push({
        originX: tx,
        originY: PLANT_TERRACE_Y + 33.8,
        originZ: tz,
        age: k / 3 + tIdx * 0.16,
        speed: 0.065 + hash2(tIdx + 9, k) * 0.015,
        baseScale: 5.2,
        maxScale: 11.4,
        riseHeight: 19,
        driftX: 18,
        driftZ: 6,
        swirlPhase: k * 2.0 + tIdx * 1.3,
        isCoolingTower: true,
      });
    }
  }

  const updateSteam = (dt: number): void => {
    const elapsed = shared.uTime.value;
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      p.age = (p.age + dt * p.speed) % 1;
      const t = p.age;
      const easeOut = 1 - Math.pow(1 - t, 1.5);

      const swirlX = Math.sin(elapsed * 0.85 + p.swirlPhase + t * 4.5) * (1.2 + t * 2.4);
      const swirlZ = Math.cos(elapsed * 0.72 + p.swirlPhase + t * 3.8) * (1.0 + t * 2.0);

      dummy.position.set(
        p.originX + p.driftX * Math.pow(t, 1.15) + swirlX,
        p.originY + p.riseHeight * easeOut,
        p.originZ + p.driftZ * t + swirlZ
      );
      const s = THREE.MathUtils.lerp(p.baseScale, p.maxScale, easeOut);
      dummy.scale.set(s * 1.15, s * (p.isCoolingTower ? 0.72 : 0.88), s);
      dummy.rotation.set(t * 0.6, p.swirlPhase + t * 0.8, 0);
      dummy.updateMatrix();
      steamMesh.setMatrixAt(i, dummy.matrix);

      const fadeIn = THREE.MathUtils.smoothstep(t, 0.0, 0.16);
      const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.38, 1.0);
      const maxAlpha = p.isCoolingTower ? 0.34 : 0.56;
      puffOpacities[i] = fadeIn * fadeOut * maxAlpha;
    }
    steamMesh.instanceMatrix.needsUpdate = true;
    opacityAttr.needsUpdate = true;
  };

  // Seed initial puff matrices before the first rendered frame.
  updateSteam(0);

  const update = (
    dt: number,
    daylight: number,
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3
  ): void => {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    shared.uTime.value += safeDt;
    shared.uDaylight.value = THREE.MathUtils.clamp(daylight, 0, 1);
    shared.uHorizonColor.value.copy(horizonColor);
    if (sunDir.lengthSq() > 1e-6) {
      shared.uSunDir.value.copy(sunDir).normalize();
    }

    const duskFactor = THREE.MathUtils.smoothstep(1 - shared.uDaylight.value, 0.4, 0.85);
    const pulse = 0.55 + 0.45 * Math.sin(shared.uTime.value * 3.1);
    beaconMat.color.setRGB(
      0.35 + duskFactor * pulse * 1.45,
      0.06 + duskFactor * pulse * 0.14,
      0.04
    );
    for (const beacon of beacons) {
      beacon.visible = duskFactor > 0.05;
    }

    updateSteam(safeDt);
  };

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return { group, update, dispose };
}
