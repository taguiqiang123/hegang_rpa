import * as THREE from 'three';
import type { GameAssets } from '../core/AssetLoader';
import type { BathZoneKind } from '../core/types';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

type Tracker = <T extends { dispose: () => void }>(item: T) => T;

export interface BathhouseZones {
  reception: THREE.Vector3;
  pool: THREE.Vector3;
  poolSeat: THREE.Vector3;
  scrub: THREE.Vector3;
  sauna: THREE.Vector3;
  poolWaterY: number;
}

export interface BathhouseBuildResult {
  group: THREE.Group;
  signMats: THREE.MeshStandardMaterial[];
  zones: BathhouseZones;
  getActiveZone(px: number, pz: number): BathZoneKind | null;
  isInside(px: number, pz: number): boolean;
  update(dt: number, elapsed: number, nightFactor: number): void;
  dispose(): void;
}

interface BoxColliderSpec {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  group: number;
}

const FLOOR_Y = 0.24;
const FORECOURT_Y = 0.04;
const POOL_BOTTOM_Y = -0.52;
const POOL_WATER_Y = 0.20;
const CEILING_Y = 5.84;
const ROOF_Y = 9.60;

/** Creates a 2D canvas and returns both canvas and 2D context. */
function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/** Wraps a canvas into a repeating sRGB CanvasTexture tracked for disposal. */
function toTexture(
  track: Tracker,
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = track(new THREE.CanvasTexture(canvas));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a stone-paving texture for the Gongjiao Road forecourt apron. */
function createForecourtTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#8b9096';
  ctx.fillRect(0, 0, 512, 512);
  const cols = 8;
  const rows = 8;
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const n = ((r * 17 + col * 31) % 13) - 6;
      const base = 138 + n * 2;
      ctx.fillStyle = `rgb(${base}, ${base + 2}, ${base + 5})`;
      ctx.fillRect(col * cw + 2, r * ch + 2, cw - 4, ch - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(col * cw + 3, r * ch + 3, cw - 6, 2);
    }
  }
  ctx.strokeStyle = 'rgba(42, 46, 54, 0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cols; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cw, 0);
    ctx.lineTo(i * cw, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * ch);
    ctx.lineTo(512, i * ch);
    ctx.stroke();
  }
  return toTexture(track, c, 9, 9);
}

/** Builds warm checkered lobby stone tiles or humid bathhouse porcelain tiles. */
function createFloorTileTexture(track: Tracker, variant: 'lobby' | 'bath'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const count = variant === 'lobby' ? 8 : 12;
  const size = 512 / count;
  ctx.fillStyle = variant === 'lobby' ? '#cbb89d' : '#d6dfe4';
  ctx.fillRect(0, 0, 512, 512);

  for (let r = 0; r < count; r++) {
    for (let col = 0; col < count; col++) {
      const checker = (r + col) % 2 === 0;
      const jitter = ((r * 23 + col * 19) % 11) - 5;
      if (variant === 'lobby') {
        ctx.fillStyle = checker
          ? `rgb(${216 + jitter}, ${196 + jitter}, ${166 + jitter})`
          : `rgb(${182 + jitter}, ${155 + jitter}, ${126 + jitter})`;
      } else {
        ctx.fillStyle = checker
          ? `rgb(${214 + jitter}, ${225 + jitter}, ${230 + jitter})`
          : `rgb(${194 + jitter}, ${212 + jitter}, ${220 + jitter})`;
      }
      ctx.fillRect(col * size + 2, r * size + 2, size - 4, size - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(col * size + 4, r * size + 4, size - 10, 3);
    }
  }
  return toTexture(track, c, variant === 'lobby' ? 3.5 : 5.5, variant === 'lobby' ? 6 : 6.5);
}

/** Builds classic blue-cyan 2x2cm ceramic mosaic tiles for the sunken hot bath pool. */
function createPoolMosaicTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#cbe4ea';
  ctx.fillRect(0, 0, 512, 512);
  const grid = 24;
  const cell = 512 / grid;
  const palette = ['#2a88a8', '#3ba3c2', '#52bbd4', '#86d6e6', '#217393'];
  for (let r = 0; r < grid; r++) {
    for (let col = 0; col < grid; col++) {
      const idx = Math.abs((r * 37 + col * 53 + r * col) % 17);
      const color = idx < 2 ? palette[3] : idx < 6 ? palette[2] : idx < 12 ? palette[1] : idx < 15 ? palette[0] : palette[4];
      ctx.fillStyle = color;
      ctx.fillRect(col * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(col * cell + 2.5, r * cell + 2.5, cell - 6, 2.5);
    }
  }
  return toTexture(track, c, 3.2, 2.6);
}

/** Builds interior tiled wall cladding with decorative warm bathhouse border band. */
function createWallTileTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#eae2d3';
  ctx.fillRect(0, 0, 512, 512);
  const cols = 10;
  const rows = 14;
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const isDado = r >= 9;
    const isTrim = r === 8;
    for (let col = 0; col < cols; col++) {
      const j = ((r * 13 + col * 29) % 9) - 4;
      if (isTrim) {
        ctx.fillStyle = `rgb(${180 + j}, ${92 + j}, ${58 + j})`;
      } else if (isDado) {
        ctx.fillStyle = `rgb(${170 + j}, ${156 + j}, ${136 + j})`;
      } else {
        ctx.fillStyle = `rgb(${232 + j}, ${225 + j}, ${212 + j})`;
      }
      ctx.fillRect(col * cw + 1.5, r * ch + 1.5, cw - 3, ch - 3);
    }
  }
  return toTexture(track, c, 4, 2);
}

/** Builds exterior ceramic bathhouse cladding with warm granite plinth and 2F band. */
function createExteriorWallTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#d7cab6';
  ctx.fillRect(0, 0, 512, 512);
  // Dark stone base plinth at bottom
  ctx.fillStyle = '#4e555e';
  ctx.fillRect(0, 445, 512, 67);
  // Terracotta cornice & 2F accent stripes
  ctx.fillStyle = '#9c3d32';
  ctx.fillRect(0, 195, 512, 34);
  ctx.fillRect(0, 0, 512, 24);
  // Porcelain tile seams
  ctx.strokeStyle = 'rgba(70, 58, 48, 0.25)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  return toTexture(track, c, 3, 1);
}

/** Builds warm aromatic vertical cedar wood plank texture for the sauna alcove. */
function createCedarTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#9c6234';
  ctx.fillRect(0, 0, 512, 512);
  const planks = 12;
  const pw = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const shade = ((i * 29) % 24) - 12;
    ctx.fillStyle = `rgb(${164 + shade}, ${103 + Math.round(shade * 0.7)}, ${52 + Math.round(shade * 0.5)})`;
    ctx.fillRect(i * pw + 2, 0, pw - 4, 512);
    ctx.fillStyle = 'rgba(65, 32, 12, 0.22)';
    for (let g = 0; g < 18; g++) {
      const gx = i * pw + 5 + ((g * 17 + i * 7) % (pw - 10));
      ctx.fillRect(gx, 0, 1.5, 512);
    }
    ctx.fillStyle = '#4c2b14';
    ctx.fillRect(i * pw, 0, 2, 512);
  }
  return toTexture(track, c, 2, 1.5);
}

/** Builds glowing amber Himalayan salt-brick texture for the sauna heater wall. */
function createSaltBrickTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#5c260c';
  ctx.fillRect(0, 0, 512, 512);
  const rows = 10;
  const cols = 5;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + off;
      const y = r * rh;
      const grad = ctx.createRadialGradient(x + cw * 0.5, y + rh * 0.5, 4, x + cw * 0.5, y + rh * 0.5, cw * 0.65);
      grad.addColorStop(0, '#ffd89a');
      grad.addColorStop(0.55, '#f28c38');
      grad.addColorStop(1, '#b64317');
      ctx.fillStyle = grad;
      ctx.fillRect(x + 3, y + 3, cw - 6, rh - 6);
    }
  }
  return toTexture(track, c, 1.5, 1.5);
}

/** Builds the horizontal marquee neon signboard texture. */
function createMarqueeSignTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 224);
  const grad = ctx.createLinearGradient(0, 0, 0, 224);
  grad.addColorStop(0, '#8d1420');
  grad.addColorStop(0.55, '#590c17');
  grad.addColorStop(1, '#181020');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 224);

  ctx.strokeStyle = '#ffcf5c';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 1000, 200);
  ctx.strokeStyle = '#ff6b4a';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 980, 180);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff7b29';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fff5cf';
  ctx.font = 'bold 78px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('禧龙大众浴池', 512, 84);

  ctx.shadowColor = '#4de2ff';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#9befff';
  ctx.font = 'bold 40px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('桑拿  ·  搓澡  ·  汗蒸', 512, 162);
  return toTexture(track, c);
}

/** Builds the tall vertical red-gold neon blade sign texture. */
function createBladeSignTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 1024);
  const grad = ctx.createLinearGradient(0, 0, 256, 1024);
  grad.addColorStop(0, '#a61722');
  grad.addColorStop(0.65, '#680d16');
  grad.addColorStop(1, '#260812');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1024);

  ctx.strokeStyle = '#ffcf54';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 232, 1000);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff9838';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fff2be';
  ctx.font = 'bold 124px "Microsoft YaHei", "PingFang SC", sans-serif';
  ['大', '众', '浴', '池'].forEach((ch, idx) => {
    ctx.fillText(ch, 128, 150 + idx * 170);
  });

  ctx.fillStyle = '#ffcf54';
  ctx.fillRect(28, 790, 200, 6);
  ctx.shadowColor = '#ff5a3c';
  ctx.fillStyle = '#9bf2ff';
  ctx.font = 'bold 44px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('24H营业', 128, 892);
  return toTexture(track, c);
}

/** Builds crisp interior menu / directional neon signage textures. */
function createBoardSignTexture(
  track: Tracker,
  title: string,
  subtitle: string,
  bgTop: string,
  bgBot: string,
  borderColor: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(768, 224);
  const grad = ctx.createLinearGradient(0, 0, 0, 224);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 224);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 748, 204);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff7d8';
  ctx.font = 'bold 48px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText(title, 384, subtitle ? 78 : 112);

  if (subtitle) {
    ctx.fillStyle = '#ffd573';
    ctx.font = 'bold 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(subtitle, 384, 152);
  }
  return toTexture(track, c);
}

/** Builds quilted Northeast China winter door curtain (门帘) texture. */
function createCurtainTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#6f2224';
  ctx.fillRect(0, 0, 256, 512);
  // Diamond quilting stitches
  ctx.strokeStyle = 'rgba(235, 195, 145, 0.35)';
  ctx.lineWidth = 2;
  for (let offset = -512; offset < 768; offset += 36) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + 256, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(offset + 256, 0);
    ctx.lineTo(offset, 512);
    ctx.stroke();
  }
  // Clear inset window square in upper-middle of curtain panel
  ctx.fillStyle = '#2d1a16';
  ctx.fillRect(54, 118, 148, 136);
  ctx.fillStyle = 'rgba(170, 215, 232, 0.72)';
  ctx.fillRect(64, 128, 128, 116);
  // Gold bottom trim band
  ctx.fillStyle = '#b48744';
  ctx.fillRect(0, 480, 256, 32);
  return toTexture(track, c);
}

/** Builds welcome mat texture for the vestibule landing. */
function createWelcomeMatTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#8b1b22';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#e5b95c';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);
  ctx.fillStyle = '#ffe9b0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('欢迎光临 · 禧龙浴池', 256, 128);
  return toTexture(track, c);
}

/** Builds soft radial cloud puff sprite texture for rising bath & chimney steam. */
function createSteamPuffTexture(track: Tracker): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const lobes: Array<[number, number, number, number]> = [
    [64, 64, 54, 0.52],
    [46, 56, 36, 0.35],
    [82, 58, 34, 0.35],
    [62, 42, 32, 0.32],
    [64, 78, 32, 0.28],
  ];
  for (const [cx, cy, r, alpha] of lobes) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(246, 252, 255, ${alpha})`);
    g.addColorStop(0.55, `rgba(232, 244, 252, ${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(225, 240, 250, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds animated shimmering turquoise-teal water shader with dual-scrolling caustics & Fresnel. */
function createPoolWaterMaterial(track: Tracker): THREE.ShaderMaterial {
  return track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uNight: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;

        float waveHeight(vec2 p, float t) {
          float w1 = sin(p.x * 2.1 + t * 1.9 + p.y * 0.8) * 0.008;
          float w2 = cos(p.y * 2.6 - t * 1.5 + p.x * 1.1) * 0.007;
          float w3 = sin((p.x - p.y) * 3.4 + t * 2.5) * 0.004;
          return w1 + w2 + w3;
        }

        void main() {
          vUv = uv;
          vec4 baseWorld = modelMatrix * vec4(position, 1.0);
          float edgeMask = smoothstep(-33.5, -33.1, baseWorld.x) * smoothstep(-24.6, -25.0, baseWorld.x)
                         * smoothstep(39.3, 39.7, baseWorld.z) * smoothstep(45.7, 45.3, baseWorld.z);
          float hRaw = waveHeight(baseWorld.xz, uTime);
          float h = hRaw * edgeMask;

          vec3 pos = position;
          pos.z += h;

          float eps = 0.08;
          float hx = (waveHeight(baseWorld.xz + vec2(eps, 0.0), uTime) - hRaw) * edgeMask;
          float hz = (waveHeight(baseWorld.xz + vec2(0.0, eps), uTime) - hRaw) * edgeMask;
          vec3 worldPos = vec3(baseWorld.x, baseWorld.y + h, baseWorld.z);
          vWorldPos = worldPos;
          vNormalW = normalize(vec3(-hx / eps * 2.2, 1.0, -hz / eps * 2.2));
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNight;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;

        float causticLayer(vec2 p, float t) {
          vec2 uv1 = p * 2.4 + vec2(t * 0.34, t * 0.22);
          vec2 uv2 = p * 3.1 + vec2(-t * 0.28, t * 0.31);
          float a = sin(uv1.x + sin(uv1.y * 1.7 + t)) * cos(uv1.y + cos(uv1.x * 1.4 - t));
          float b = sin(uv2.x * 1.3 - cos(uv2.y * 1.6)) * cos(uv2.y * 1.2 + sin(uv2.x * 1.5));
          return pow(clamp(1.0 - abs(a + b) * 0.55, 0.0, 1.0), 3.0);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float c1 = causticLayer(p, uTime);
          float c2 = causticLayer(p * 1.35 + 4.2, -uTime * 0.85);
          float caustics = clamp(c1 * 0.6 + c2 * 0.55, 0.0, 1.0);

          vec3 N = normalize(vNormalW + vec3(
            sin(p.x * 5.2 + uTime * 2.8) * 0.08 + cos(p.y * 4.4 - uTime * 2.1) * 0.06,
            0.0,
            cos(p.y * 5.6 + uTime * 2.4) * 0.08 - sin(p.x * 4.1 + uTime * 1.9) * 0.06
          ));
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

          vec3 deepTeal = vec3(0.08, 0.50, 0.58);
          vec3 brightTurquoise = vec3(0.24, 0.78, 0.82);
          vec3 warmReflect = mix(vec3(0.85, 0.92, 0.95), vec3(1.0, 0.84, 0.62), 0.45 + 0.35 * uNight);

          vec3 baseCol = mix(deepTeal, brightTurquoise, caustics * 0.75 + 0.15);
          vec3 L = normalize(vec3(0.25, 0.92, -0.25));
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.85;

          float dx = min(p.x - (-33.5), (-24.6) - p.x);
          float dz = min(p.y - 39.3, 45.7 - p.y);
          float edgeFoam = (1.0 - smoothstep(0.0, 0.25, min(dx, dz))) * 0.22;

          vec3 color = mix(baseCol, warmReflect, fresnel * 0.48) + vec3(0.88, 0.97, 1.0) * (spec + caustics * 0.18 + edgeFoam);
          float alpha = clamp(0.66 + fresnel * 0.26 + caustics * 0.08, 0.64, 0.92);
          gl_FragColor = vec4(color, alpha);
        }
      `,
    })
  );
}

/** Creates GPU-animated rising steam puff sprites for the hot bath pool, showers, and boiler chimney. */
function createSteamParticles(
  track: Tracker,
  steamTex: THREE.CanvasTexture
): { points: THREE.Points; material: THREE.ShaderMaterial } {
  interface ParticleDef {
    x: number;
    y: number;
    z: number;
    height: number;
    size: number;
    speed: number;
    phase: number;
    driftX: number;
    driftZ: number;
    opacity: number;
  }

  const list: ParticleDef[] = [];
  // Pool steam particles over x: -33.2..-25.8, z: 39.7..45.3
  for (let i = 0; i < 56; i++) {
    const rx = ((i * 73) % 100) / 100;
    const rz = ((i * 41 + 19) % 100) / 100;
    list.push({
      x: -33.2 + rx * 7.4,
      y: POOL_WATER_Y + 0.14,
      z: 39.7 + rz * 5.6,
      height: 2.5 + (i % 5) * 0.34,
      size: 2.1 + (i % 4) * 0.42,
      speed: 0.17 + (i % 6) * 0.03,
      phase: (i * 0.173) % 1,
      driftX: ((i % 3) - 1) * 0.28,
      driftZ: (((i * 7) % 3) - 1) * 0.24,
      opacity: 0.42,
    });
  }
  // Shower zone mist puffs
  for (let i = 0; i < 16; i++) {
    const stall = i % 3;
    list.push({
      x: -35.1 + stall * 2.8 + ((i % 5) - 2) * 0.18,
      y: FLOOR_Y + 0.4,
      z: 50.4 + ((i % 3) - 1) * 0.25,
      height: 1.9 + (i % 3) * 0.3,
      size: 1.2 + (i % 3) * 0.25,
      speed: 0.22 + (i % 4) * 0.03,
      phase: (i * 0.23) % 1,
      driftX: 0.12,
      driftZ: -0.22,
      opacity: 0.18,
    });
  }
  // Boiler chimney stack steam plume at (-37, 11.4, 30)
  for (let i = 0; i < 28; i++) {
    list.push({
      x: -37.0 + ((i % 5) - 2) * 0.08,
      y: 11.45,
      z: 30.0 + (((i * 3) % 5) - 2) * 0.08,
      height: 7.5 + (i % 4) * 0.9,
      size: 2.2 + (i % 4) * 0.45,
      speed: 0.14 + (i % 5) * 0.025,
      phase: (i / 28) % 1,
      driftX: -0.95 - (i % 3) * 0.2,
      driftZ: 0.65 + (i % 3) * 0.15,
      opacity: 0.34,
    });
  }

  const count = list.length;
  const positions = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4); // height, size, speed, phase
  const aDrift = new Float32Array(count * 3); // driftX, driftZ, opacity

  list.forEach((p, idx) => {
    positions[idx * 3] = p.x;
    positions[idx * 3 + 1] = p.y;
    positions[idx * 3 + 2] = p.z;
    aMeta[idx * 4] = p.height;
    aMeta[idx * 4 + 1] = p.size;
    aMeta[idx * 4 + 2] = p.speed;
    aMeta[idx * 4 + 3] = p.phase;
    aDrift[idx * 3] = p.driftX;
    aDrift[idx * 3 + 1] = p.driftZ;
    aDrift[idx * 3 + 2] = p.opacity;
  });

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(aMeta, 4));
  geo.setAttribute('aDrift', new THREE.BufferAttribute(aDrift, 3));

  const material = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uMap: { value: steamTex },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 aMeta;
        attribute vec3 aDrift;
        varying float vAlpha;
        varying float vSpin;

        void main() {
          float cycle = fract(aMeta.w + uTime * aMeta.z);
          vec3 pos = position;
          pos.y += cycle * aMeta.x;
          pos.x += aDrift.x * cycle + sin(uTime * 1.1 + aMeta.w * 12.0) * 0.22 * cycle;
          pos.z += aDrift.y * cycle + cos(uTime * 0.9 + aMeta.w * 9.0) * 0.22 * cycle;

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          float grow = mix(0.65, 1.65, cycle);
          gl_PointSize = clamp((aMeta.y * grow * 420.0) / max(1.2, -mvPos.z), 6.0, 210.0);
          vAlpha = aDrift.z * sin(cycle * 3.14159265) * (1.0 - cycle * 0.25);
          vSpin = aMeta.w * 6.28318 + uTime * 0.25;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uNight;
        varying float vAlpha;
        varying float vSpin;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float c = cos(vSpin);
          float s = sin(vSpin);
          vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
          vec4 tex = texture2D(uMap, ruv);
          float alpha = tex.a * vAlpha;
          if (alpha < 0.01) discard;
          vec3 tint = mix(vec3(0.95, 0.98, 1.0), vec3(0.82, 0.88, 0.96), uNight * 0.45);
          gl_FragColor = vec4(tex.rgb * tint, alpha);
        }
      `,
    })
  );

  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, material };
}

/** Builds a detailed vintage Chinese bicycle prop for the forecourt. */
function buildBicycle(track: Tracker, frameColor: number): THREE.Group {
  const bike = new THREE.Group();
  const metalMat = track(new THREE.MeshStandardMaterial({ color: frameColor, roughness: 0.4, metalness: 0.55 }));
  const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.88 }));
  const chromeMat = track(new THREE.MeshStandardMaterial({ color: 0xd4dbe0, roughness: 0.24, metalness: 0.88 }));
  const wheelGeo = track(new THREE.TorusGeometry(0.32, 0.035, 8, 22));
  const rimGeo = track(new THREE.TorusGeometry(0.28, 0.014, 6, 20));
  const tubeGeo = track(new THREE.CylinderGeometry(0.02, 0.02, 1, 8));

  for (const x of [-0.52, 0.52]) {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.position.set(x, 0.34, 0);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    rim.position.set(x, 0.34, 0);
    bike.add(tire, rim);
  }

  const addBar = (x1: number, y1: number, x2: number, y2: number, mat: THREE.Material): void => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const bar = new THREE.Mesh(tubeGeo, mat);
    bar.scale.set(1, len, 1);
    bar.position.set((x1 + x2) * 0.5, (y1 + y2) * 0.5, 0);
    bar.rotation.z = Math.atan2(dy, dx) - Math.PI * 0.5;
    bike.add(bar);
  };
  addBar(-0.52, 0.34, -0.05, 0.36, metalMat);
  addBar(-0.05, 0.36, 0.36, 0.72, metalMat);
  addBar(-0.05, 0.36, -0.18, 0.78, metalMat);
  addBar(-0.18, 0.74, 0.36, 0.72, metalMat);
  addBar(0.52, 0.34, 0.32, 0.92, chromeMat);

  const seat = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.07, 0.15)), tireMat);
  seat.position.set(-0.2, 0.82, 0);
  const handlebar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.52, 8)), chromeMat);
  handlebar.rotation.x = Math.PI * 0.5;
  handlebar.position.set(0.32, 0.94, 0);
  const basket = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.18, 0.28)), chromeMat);
  basket.position.set(0.46, 0.76, 0);
  bike.add(seat, handlebar, basket);
  return bike;
}

/**
 * Builds the complete interactive Hegang Xilong Public Bathhouse complex (禧龙大众浴池 · 洗浴汗蒸)
 * with seamless forecourt, walkable 1F lobby, sunken hot bath pool, scrub zone, showers, and cedar sauna.
 */
export function createBathhouseComplex(
  physics: PhysicsWorld,
  assets: GameAssets,
  track: Tracker
): BathhouseBuildResult {
  const { rapier, world } = physics;
  const group = new THREE.Group();
  group.name = 'hegang-xilong-bathhouse';

  const groundGroup = packCollisionGroups(CollisionBits.GROUND, WORLD_SOLID_MASK);
  const buildingGroup = packCollisionGroups(CollisionBits.BUILDING, WORLD_SOLID_MASK);
  const propGroup = packCollisionGroups(CollisionBits.PROP, WORLD_SOLID_MASK);

  const staticBody = world.createRigidBody(rapier.RigidBodyDesc.fixed());
  const addBoxCollider = (spec: BoxColliderSpec): void => {
    const hx = Math.max(0.02, (spec.maxX - spec.minX) * 0.5);
    const hy = Math.max(0.02, (spec.maxY - spec.minY) * 0.5);
    const hz = Math.max(0.02, (spec.maxZ - spec.minZ) * 0.5);
    world.createCollider(
      rapier.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation((spec.minX + spec.maxX) * 0.5, (spec.minY + spec.maxY) * 0.5, (spec.minZ + spec.maxZ) * 0.5)
        .setFriction(0.85)
        .setCollisionGroups(spec.group),
      staticBody
    );
  };

  const addBoxMesh = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = true
  ): THREE.Mesh => {
    const w = maxX - minX;
    const h = maxY - minY;
    const d = maxZ - minZ;
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
    return mesh;
  };

  const addSolidBox = (
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    mat: THREE.Material,
    colGroup: number,
    castShadow = true
  ): THREE.Mesh => {
    addBoxCollider({ minX, maxX, minY, maxY, minZ, maxZ, group: colGroup });
    return addBoxMesh(minX, maxX, minY, maxY, minZ, maxZ, mat, castShadow, true);
  };

  // Shared PBR Materials
  const signMats: THREE.MeshStandardMaterial[] = [];
  const forecourtMat = track(
    new THREE.MeshStandardMaterial({ map: createForecourtTexture(track), roughness: 0.9, metalness: 0.04 })
  );
  const graniteMat = track(new THREE.MeshStandardMaterial({ color: 0x777d84, roughness: 0.72, metalness: 0.08 }));
  const tactileMat = track(new THREE.MeshStandardMaterial({ color: 0xd9a83b, roughness: 0.85 }));
  const extWallMat = track(
    new THREE.MeshStandardMaterial({ map: createExteriorWallTexture(track), roughness: 0.75, metalness: 0.06 })
  );
  const lobbyFloorMat = track(
    new THREE.MeshStandardMaterial({
      map: createFloorTileTexture(track, 'lobby'),
      roughness: 0.42,
      metalness: 0.08,
      emissive: new THREE.Color(0x281e12),
      emissiveIntensity: 0.14,
    })
  );
  const bathFloorMat = track(
    new THREE.MeshStandardMaterial({
      map: createFloorTileTexture(track, 'bath'),
      roughness: 0.34,
      metalness: 0.08,
      emissive: new THREE.Color(0x16242a),
      emissiveIntensity: 0.14,
    })
  );
  const poolTileMat = track(
    new THREE.MeshStandardMaterial({
      map: createPoolMosaicTexture(track),
      roughness: 0.25,
      metalness: 0.1,
      emissive: new THREE.Color(0x0b3a4a),
      emissiveIntensity: 0.25,
    })
  );
  const wallTileMat = track(
    new THREE.MeshStandardMaterial({
      map: createWallTileTexture(track),
      roughness: 0.5,
      metalness: 0.06,
      emissive: new THREE.Color(0x292219),
      emissiveIntensity: 0.14,
    })
  );
  const trimStoneMat = track(new THREE.MeshStandardMaterial({ color: 0xdfd3be, roughness: 0.45, metalness: 0.1 }));
  const darkMetalMat = track(new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.46, metalness: 0.65 }));
  const chromeMat = track(new THREE.MeshStandardMaterial({ color: 0xe3eaef, roughness: 0.18, metalness: 0.92 }));
  const walnutMat = track(new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.58, metalness: 0.05 }));
  const cedarMat = track(
    new THREE.MeshStandardMaterial({
      map: createCedarTexture(track),
      roughness: 0.72,
      emissive: new THREE.Color(0x3a1c08),
      emissiveIntensity: 0.18,
    })
  );
  const saltBrickTex = createSaltBrickTexture(track);
  const saltBrickMat = track(
    new THREE.MeshStandardMaterial({
      map: saltBrickTex,
      emissiveMap: saltBrickTex,
      emissive: new THREE.Color(0xff943d),
      emissiveIntensity: 0.85,
      roughness: 0.45,
    })
  );
  const frostedGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd59c,
      emissive: new THREE.Color(0xffa952),
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.1,
    })
  );
  const clearGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xaad6e8,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.45,
    })
  );

  // 1. Paved Stone Forecourt & Gongjiao Road Entrance Apron (x: -41..-10.2, z: 24..56, y = 0.04)
  addSolidBox(-41.0, -10.2, -0.16, FORECOURT_Y, 24.0, 56.0, forecourtMat, groundGroup, false);
  // Flush granite apron edge + yellow tactile paving strip connecting seamlessly to Gongjiao sidewalk
  addBoxMesh(-10.42, -10.2, 0.0, 0.045, 24.0, 56.0, graniteMat, false, true);
  addBoxMesh(-11.0, -10.55, 0.04, 0.048, 25.0, 55.0, tactileMat, false, true);
  addBoxMesh(-13.2, -11.0, 0.04, 0.048, 39.75, 40.25, tactileMat, false, true);

  // Painted parking bay lines on North & South wings of forecourt
  const bayPaintMat = track(new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.85 }));
  for (const bz of [26.2, 29.4, 32.6, 47.4, 50.6, 53.8]) {
    addBoxMesh(-14.4, -11.3, 0.041, 0.046, bz - 0.05, bz + 0.05, bayPaintMat, false, true);
  }

  // Bollards flanking the main entry path (PROP group so camera never clips)
  const bollardGeo = track(new THREE.CylinderGeometry(0.11, 0.12, 0.78, 12));
  const bollardBandMat = track(new THREE.MeshStandardMaterial({ color: 0xe6b532, roughness: 0.45 }));
  for (const bz of [36.1, 43.9]) {
    const post = new THREE.Mesh(bollardGeo, darkMetalMat);
    post.position.set(-11.5, FORECOURT_Y + 0.39, bz);
    post.castShadow = true;
    group.add(post);
    const band = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 12)), bollardBandMat);
    band.position.set(-11.5, FORECOURT_Y + 0.64, bz);
    group.add(band);
    addBoxCollider({
      minX: -11.65,
      maxX: -11.35,
      minY: FORECOURT_Y,
      maxY: FORECOURT_Y + 0.8,
      minZ: bz - 0.15,
      maxZ: bz + 0.15,
      group: propGroup,
    });
  }

  // Two parked vintage bicycles outside near north facade
  const bike1 = buildBicycle(track, 0x1d5f47);
  bike1.position.set(-13.7, FORECOURT_Y, 33.4);
  bike1.rotation.y = 0.35;
  group.add(bike1);
  const bike2 = buildBicycle(track, 0x8b242c);
  bike2.position.set(-13.7, FORECOURT_Y, 34.7);
  bike2.rotation.y = -0.22;
  group.add(bike2);
  addBoxCollider({
    minX: -14.3,
    maxX: -13.1,
    minY: FORECOURT_Y,
    maxY: FORECOURT_Y + 1.0,
    minZ: 32.9,
    maxZ: 35.2,
    group: propGroup,
  });

  // Gentle 3-tier granite entry steps (x: -14.8..-13.2, z: 37..43, y: 0.04 -> 0.24)
  addSolidBox(-13.75, -13.2, -0.05, 0.105, 36.8, 43.2, graniteMat, groundGroup, true);
  addSolidBox(-14.35, -13.75, -0.05, 0.172, 36.8, 43.2, graniteMat, groundGroup, true);
  addSolidBox(-15.05, -14.35, -0.05, FLOOR_Y, 36.8, 43.2, graniteMat, groundGroup, true);
  // Flanking low step cheek curbs
  addSolidBox(-15.0, -13.2, FORECOURT_Y, 0.72, 36.45, 36.8, trimStoneMat, propGroup, true);
  addSolidBox(-15.0, -13.2, FORECOURT_Y, 0.72, 43.2, 43.55, trimStoneMat, propGroup, true);

  // Welcome mat at threshold
  const matMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.95, 0.015, 2.2)),
    track(new THREE.MeshStandardMaterial({ map: createWelcomeMatTexture(track), roughness: 0.92 }))
  );
  matMesh.position.set(-14.75, FLOOR_Y + 0.008, 40.0);
  matMesh.receiveShadow = true;
  group.add(matMesh);

  // 2. Main Building Shell (x: -39..-15, z: 28..52, height 9.6m, interior clear 1F ceiling y = 5.84)
  // West, North, South exterior walls
  addSolidBox(-39.0, -38.6, 0.0, ROOF_Y, 28.0, 52.0, extWallMat, buildingGroup);
  addSolidBox(-39.0, -15.0, 0.0, ROOF_Y, 28.0, 28.4, extWallMat, buildingGroup);
  addSolidBox(-39.0, -15.0, 0.0, ROOF_Y, 51.6, 52.0, extWallMat, buildingGroup);

  // East front wall with 6m vestibule (z: 37..43) & 4m wide open doorway (z: 38..42, y: 0.24..3.84)
  addSolidBox(-15.4, -15.0, 0.0, ROOF_Y, 28.0, 37.0, extWallMat, buildingGroup);
  addSolidBox(-15.4, -15.0, 0.0, ROOF_Y, 43.0, 52.0, extWallMat, buildingGroup);
  // Glass sidelights flanking the open doorway
  addSolidBox(-15.32, -15.08, FLOOR_Y, 3.84, 37.0, 38.0, clearGlassMat, buildingGroup, false);
  addSolidBox(-15.32, -15.08, FLOOR_Y, 3.84, 42.0, 43.0, clearGlassMat, buildingGroup, false);
  addBoxMesh(-15.38, -15.02, FLOOR_Y, 3.84, 36.96, 37.08, darkMetalMat);
  addBoxMesh(-15.38, -15.02, FLOOR_Y, 3.84, 37.94, 38.06, darkMetalMat);
  addBoxMesh(-15.38, -15.02, FLOOR_Y, 3.84, 41.94, 42.06, darkMetalMat);
  addBoxMesh(-15.38, -15.02, FLOOR_Y, 3.84, 42.92, 43.04, darkMetalMat);
  // Front wall header above vestibule
  addSolidBox(-15.4, -15.0, 3.84, ROOF_Y, 37.0, 43.0, extWallMat, buildingGroup);

  // Interior tiled cladding along inner walls (keeps interior warm ceramic even while exterior is sandstone)
  addBoxMesh(-38.58, -38.52, FLOOR_Y, CEILING_Y, 28.42, 51.58, wallTileMat, false, true);
  addBoxMesh(-38.55, -15.45, FLOOR_Y, CEILING_Y, 28.42, 28.48, wallTileMat, false, true);
  addBoxMesh(-38.55, -15.45, FLOOR_Y, CEILING_Y, 51.52, 51.58, wallTileMat, false, true);
  addBoxMesh(-15.48, -15.42, FLOOR_Y, CEILING_Y, 28.42, 36.98, wallTileMat, false, true);
  addBoxMesh(-15.48, -15.42, FLOOR_Y, CEILING_Y, 43.02, 51.58, wallTileMat, false, true);

  // 1F Ceiling / 2F Deck (5.6m clear height -> bottom at y = 5.84) + Roof Deck (y = 9.60)
  addSolidBox(-39.0, -15.0, CEILING_Y, CEILING_Y + 0.32, 28.0, 52.0, trimStoneMat, buildingGroup, true);
  addSolidBox(-39.0, -15.0, ROOF_Y - 0.25, ROOF_Y, 28.0, 52.0, graniteMat, buildingGroup, true);
  // Rooftop parapet trim
  addBoxMesh(-39.05, -14.95, ROOF_Y, ROOF_Y + 0.45, 27.95, 28.32, trimStoneMat);
  addBoxMesh(-39.05, -14.95, ROOF_Y, ROOF_Y + 0.45, 51.68, 52.05, trimStoneMat);
  addBoxMesh(-39.05, -38.68, ROOF_Y, ROOF_Y + 0.45, 28.0, 52.0, trimStoneMat);
  addBoxMesh(-15.32, -14.95, ROOF_Y, ROOF_Y + 0.45, 28.0, 52.0, trimStoneMat);

  // 2F Frosted Bathhouse Windows (East facade + North/South sides)
  for (const wz of [30.5, 34.5, 45.5, 49.5]) {
    addBoxMesh(-15.02, -14.9, 6.45, 8.25, wz - 1.15, wz + 1.15, darkMetalMat, false, false);
    addBoxMesh(-14.98, -14.88, 6.55, 8.15, wz - 1.05, wz + 1.05, frostedGlassMat, false, false);
  }
  for (const wx of [-33.5, -27.0, -20.5]) {
    addBoxMesh(wx - 1.2, wx + 1.2, 6.45, 8.25, 27.92, 28.04, darkMetalMat, false, false);
    addBoxMesh(wx - 1.1, wx + 1.1, 6.55, 8.15, 27.88, 28.0, frostedGlassMat, false, false);
    addBoxMesh(wx - 1.2, wx + 1.2, 6.45, 8.25, 51.96, 52.08, darkMetalMat, false, false);
    addBoxMesh(wx - 1.1, wx + 1.1, 6.55, 8.15, 52.0, 52.12, frostedGlassMat, false, false);
  }

  // Overhanging Glowing Marquee Canopy & Horizontal Signboard (visual-only above doorway for smooth camera)
  addBoxMesh(-15.0, -12.6, 3.88, 4.16, 36.4, 43.6, darkMetalMat, true, true);
  const marqueeTex = createMarqueeSignTexture(track);
  const marqueeMat = track(
    new THREE.MeshStandardMaterial({
      map: marqueeTex,
      emissiveMap: marqueeTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  signMats.push(marqueeMat);
  const marqueeMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 1.56, 8.6)), marqueeMat);
  marqueeMesh.position.set(-12.56, 4.66, 40.0);
  group.add(marqueeMesh);
  addBoxMesh(-12.76, -12.6, 3.82, 5.5, 35.58, 44.42, darkMetalMat, false, false);

  // Recessed canopy soffit downlights
  const puckMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: new THREE.Color(0xffc766),
      emissiveIntensity: 1.35,
      roughness: 0.2,
    })
  );
  const puckGeo = track(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 14));
  for (const pz of [37.8, 40.0, 42.2]) {
    const puck = new THREE.Mesh(puckGeo, puckMat);
    puck.position.set(-13.7, 3.87, pz);
    group.add(puck);
  }

  // Northeast Padded Winter Door Curtain (门帘) parted nicely on both sides — visual only, NO collider!
  const curtainMat = track(
    new THREE.MeshStandardMaterial({
      map: createCurtainTexture(track),
      roughness: 0.82,
      side: THREE.DoubleSide,
    })
  );
  addBoxMesh(-15.04, -14.94, 3.22, 3.82, 38.02, 41.98, curtainMat, true, true);
  for (const [zMin, zMax] of [
    [38.04, 38.82],
    [41.18, 41.96],
  ]) {
    addBoxMesh(-15.02, -14.92, FLOOR_Y + 0.04, 3.24, zMin, zMax, curtainMat, true, true);
  }

  // Flanking Warm Red Bathhouse Lanterns with gentle sway
  const lanternMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd92626,
      emissive: new THREE.Color(0xff421f),
      emissiveIntensity: 1.15,
      roughness: 0.35,
    })
  );
  const lanternCapMat = track(new THREE.MeshStandardMaterial({ color: 0xf4c44e, roughness: 0.35, metalness: 0.55 }));
  const lanterns: THREE.Group[] = [];
  for (const lz of [36.55, 43.45]) {
    addBoxMesh(-13.1, -12.6, 3.76, 3.84, lz - 0.04, lz + 0.04, darkMetalMat, false, false);
    const pivot = new THREE.Group();
    pivot.position.set(-12.75, 3.76, lz);
    const cord = new THREE.Mesh(track(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6)), darkMetalMat);
    cord.position.y = -0.14;
    const globe = new THREE.Mesh(track(new THREE.SphereGeometry(0.32, 16, 12)), lanternMat);
    globe.scale.set(1, 1.32, 1);
    globe.position.y = -0.55;
    const capTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.21, 0.08, 12)), lanternCapMat);
    capTop.position.y = -0.18;
    const capBot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.14, 0.09, 12)), lanternCapMat);
    capBot.position.y = -0.94;
    const tassel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.04, 0.08, 0.24, 8)), lanternCapMat);
    tassel.position.y = -1.08;
    pivot.add(cord, globe, capTop, capBot, tassel);
    group.add(pivot);
    lanterns.push(pivot);
  }

  // Tall Vertical Red-Gold Neon Blade Sign on front facade corner ("大众浴池 · 24H营业")
  const bladeTex = createBladeSignTexture(track);
  const bladeMat = track(
    new THREE.MeshStandardMaterial({
      map: bladeTex,
      emissiveMap: bladeTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.28,
    })
  );
  signMats.push(bladeMat);
  for (const sy of [4.1, 7.6]) {
    addBoxMesh(-15.0, -14.2, sy - 0.08, sy + 0.08, 30.82, 31.02, darkMetalMat, false, false);
  }
  const bladeFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 5.75, 0.24)), darkMetalMat);
  bladeFrame.position.set(-13.85, 5.85, 30.92);
  const bladeMesh = new THREE.Mesh(track(new THREE.BoxGeometry(1.06, 5.58, 0.28)), bladeMat);
  bladeMesh.position.set(-13.85, 5.85, 30.92);
  group.add(bladeFrame, bladeMesh);

  // Rooftop AC Chiller Units, Hot-Water Tank & Brick-and-Steel Boiler Chimney at (-37, 30)
  for (const az of [36.0, 41.5, 46.5]) {
    addBoxMesh(-23.2, -21.8, ROOF_Y, ROOF_Y + 1.05, az - 0.65, az + 0.65, trimStoneMat);
    const fan = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 16)), darkMetalMat);
    fan.position.set(-22.5, ROOF_Y + 1.08, az);
    group.add(fan);
  }
  // Thermal hot-water header tank
  const tank = new THREE.Mesh(track(new THREE.CylinderGeometry(0.85, 0.85, 3.6, 16)), chromeMat);
  tank.rotation.z = Math.PI * 0.5;
  tank.position.set(-28.5, ROOF_Y + 1.15, 48.0);
  tank.castShadow = true;
  group.add(tank);
  addBoxMesh(-29.8, -29.6, ROOF_Y, ROOF_Y + 0.8, 47.4, 48.6, darkMetalMat);
  addBoxMesh(-27.4, -27.2, ROOF_Y, ROOF_Y + 0.8, 47.4, 48.6, darkMetalMat);

  // Brick-and-steel boiler chimney stack at (-37, z = 30)
  const brickMat = track(new THREE.MeshStandardMaterial({ color: 0x8e4234, roughness: 0.88 }));
  const chimneyBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 2.2, 1.75)), brickMat);
  chimneyBase.position.set(-37.0, ROOF_Y + 1.1, 30.0);
  chimneyBase.castShadow = true;
  const chimneyFlue = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.52, 2.4, 16)), darkMetalMat);
  chimneyFlue.position.set(-37.0, ROOF_Y + 2.5, 30.0);
  chimneyFlue.castShadow = true;
  const chimneyCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.55, 0.14, 16)), chromeMat);
  chimneyCap.position.set(-37.0, ROOF_Y + 3.65, 30.0);
  group.add(chimneyBase, chimneyFlue, chimneyCap);

  // 3. Seamless Interior Floors & Sunken Hot Bath Pool (大池子 centered at x=-29.5, z=42.5)
  // Lobby floor (x: -21.5..-15.4, z: 28.4..51.6)
  addSolidBox(-21.5, -15.4, -0.05, FLOOR_Y, 28.4, 51.6, lobbyFloorMat, groundGroup, false);

  // Pool Hall floor slabs cleanly tiled around pool rim (-33.85..-25.15, 38.95..46.05) + East stairs (-25.15..-24.6, 40.5..44.5)
  addSolidBox(-38.6, -21.5, -0.05, FLOOR_Y, 28.4, 38.95, bathFloorMat, groundGroup, false); // North of pool
  addSolidBox(-38.6, -21.5, -0.05, FLOOR_Y, 46.05, 51.6, bathFloorMat, groundGroup, false); // South of pool
  addSolidBox(-38.6, -33.85, -0.05, FLOOR_Y, 38.95, 46.05, bathFloorMat, groundGroup, false); // West of pool
  addSolidBox(-24.6, -21.5, -0.05, FLOOR_Y, 38.95, 46.05, bathFloorMat, groundGroup, false); // East of stairs
  addSolidBox(-25.15, -24.6, -0.05, FLOOR_Y, 38.95, 40.5, bathFloorMat, groundGroup, false); // Stair shoulder N
  addSolidBox(-25.15, -24.6, -0.05, FLOOR_Y, 44.5, 46.05, bathFloorMat, groundGroup, false); // Stair shoulder S

  // Sunken Pool Basin Bottom (y = -0.52) & Pit Retaining Walls (N/W/S coping raised to 0.90 collider to prevent accidental side drop-ins; East stair entry z: 40.5..44.5 stays open)
  addSolidBox(-33.5, -25.5, -0.92, POOL_BOTTOM_Y, 39.3, 45.7, poolTileMat, groundGroup, false);
  addBoxMesh(-33.85, -33.5, -0.92, 0.44, 38.95, 46.05, poolTileMat, true, true); // West rim
  addBoxCollider({ minX: -33.85, maxX: -33.5, minY: -0.92, maxY: 0.92, minZ: 38.95, maxZ: 46.05, group: buildingGroup });
  addBoxMesh(-33.5, -25.15, -0.92, 0.44, 38.95, 39.3, poolTileMat, true, true); // North rim
  addBoxCollider({ minX: -33.5, maxX: -25.15, minY: -0.92, maxY: 0.92, minZ: 38.95, maxZ: 39.3, group: buildingGroup });
  addBoxMesh(-33.5, -25.15, -0.92, 0.44, 45.7, 46.05, poolTileMat, true, true); // South rim
  addBoxCollider({ minX: -33.5, maxX: -25.15, minY: -0.92, maxY: 0.92, minZ: 45.7, maxZ: 46.05, group: buildingGroup });
  addBoxMesh(-25.5, -25.15, -0.92, 0.44, 39.3, 40.5, poolTileMat, true, true); // East rim N shoulder
  addBoxCollider({ minX: -25.5, maxX: -25.15, minY: -0.92, maxY: 0.92, minZ: 39.3, maxZ: 40.5, group: buildingGroup });
  addBoxMesh(-25.5, -25.15, -0.92, 0.44, 44.5, 45.7, poolTileMat, true, true); // East rim S shoulder
  addBoxCollider({ minX: -25.5, maxX: -25.15, minY: -0.92, maxY: 0.92, minZ: 44.5, maxZ: 45.7, group: buildingGroup });

  // Brushed chrome perimeter splash rail along North, West & South pool rim
  const railPostGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 8));
  for (const [rx, rz] of [
    [-33.68, 39.12],
    [-29.5, 39.12],
    [-25.32, 39.12],
    [-33.68, 42.5],
    [-33.68, 45.88],
    [-29.5, 45.88],
    [-25.32, 45.88],
  ]) {
    const p = new THREE.Mesh(railPostGeo, chromeMat);
    p.position.set(rx, 0.65, rz);
    group.add(p);
  }
  addBoxMesh(-33.7, -25.3, 0.82, 0.87, 39.09, 39.15, chromeMat, false, false);
  addBoxMesh(-33.7, -25.3, 0.82, 0.87, 45.85, 45.91, chromeMat, false, false);
  addBoxMesh(-33.71, -33.65, 0.82, 0.87, 39.12, 45.88, chromeMat, false, false);
  // Clean tiled stair cheek walls under North/South stair shoulders
  addBoxMesh(-25.15, -24.6, -0.92, -0.05, 40.48, 40.52, poolTileMat, false, true);
  addBoxMesh(-25.15, -24.6, -0.92, -0.05, 44.48, 44.52, poolTileMat, false, true);

  // Wide Stepped Entry Stairs on East Side (x: -25.8..-24.6, z: 40.5..44.5) + submerged West tiled sitting bench
  addSolidBox(-25.0, -24.6, -0.92, 0.05, 40.5, 44.5, poolTileMat, groundGroup, true);
  addSolidBox(-25.4, -25.0, -0.92, -0.14, 40.5, 44.5, poolTileMat, groundGroup, true);
  addSolidBox(-25.8, -25.4, -0.92, -0.33, 40.5, 44.5, poolTileMat, groundGroup, true);
  addSolidBox(-33.5, -32.2, -0.52, -0.22, 39.3, 45.7, poolTileMat, groundGroup, true);
  // Subtle stair-entry guard barrier so players initiate soaking via [E] rather than wading in winter clothes
  addBoxCollider({ minX: -24.75, maxX: -24.55, minY: 0.05, maxY: 1.1, minZ: 40.5, maxZ: 44.5, group: propGroup });

  // Stainless-steel Chrome Pool Entry Handrails (z = 40.62 and z = 44.38)
  for (const hz of [40.62, 44.38]) {
    for (const [px, py] of [
      [-24.45, 0.68],
      [-25.65, 0.34],
    ]) {
      const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 0.88, 10)), chromeMat);
      post.position.set(px, py, hz);
      group.add(post);
    }
    const rail = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 1.48, 10)), chromeMat);
    rail.rotation.z = Math.PI * 0.5 - 0.36;
    rail.position.set(-25.05, 0.92, hz);
    group.add(rail);
  }

  // Animated Shimmering Water Mesh at y = 0.20 (main basin + submerged stair entry channel)
  const waterMat = createPoolWaterMaterial(track);
  const waterMain = new THREE.Mesh(track(new THREE.PlaneGeometry(8.0, 6.4, 32, 26)), waterMat);
  waterMain.rotation.x = -Math.PI * 0.5;
  waterMain.position.set(-29.5, POOL_WATER_Y, 42.5);
  const waterStairs = new THREE.Mesh(track(new THREE.PlaneGeometry(0.9, 4.0, 6, 16)), waterMat);
  waterStairs.rotation.x = -Math.PI * 0.5;
  waterStairs.position.set(-25.05, POOL_WATER_Y, 42.5);
  group.add(waterMain, waterStairs);

  // 4. Interior Partition Wall (x = -21.5) with 6.4m Main Archway & Sauna Passage Archway
  addSolidBox(-21.66, -21.34, FLOOR_Y, CEILING_Y, 28.4, 36.8, wallTileMat, buildingGroup);
  addSolidBox(-21.66, -21.34, FLOOR_Y, CEILING_Y, 43.2, 46.0, wallTileMat, buildingGroup);
  addSolidBox(-21.66, -21.34, FLOOR_Y, CEILING_Y, 49.0, 51.6, wallTileMat, buildingGroup);
  // Header above 6.4m central archway (z: 36.8..43.2, clear height 4.2m -> y = 4.44..5.84)
  addSolidBox(-21.66, -21.34, FLOOR_Y + 4.2, CEILING_Y, 36.8, 43.2, wallTileMat, buildingGroup);
  // Header above 3.0m sauna vestibule archway (z: 46.0..49.0, clear height 3.4m -> y = 3.64..5.84)
  addSolidBox(-21.66, -21.34, FLOOR_Y + 3.4, CEILING_Y, 46.0, 49.0, wallTileMat, buildingGroup);
  // Archway decorative stone pilasters & header fascia sign
  addBoxMesh(-21.74, -21.26, FLOOR_Y, FLOOR_Y + 4.2, 36.68, 36.92, trimStoneMat);
  addBoxMesh(-21.74, -21.26, FLOOR_Y, FLOOR_Y + 4.2, 43.08, 43.32, trimStoneMat);
  const archSignTex = createBoardSignTexture(track, '男宾浴区 · 大池 · 搓澡 · 淋浴', '', '#144c7a', '#0a2644', '#ffd86e');
  const archSignMat = track(
    new THREE.MeshStandardMaterial({
      map: archSignTex,
      emissiveMap: archSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.4,
      roughness: 0.35,
    })
  );
  signMats.push(archSignMat);
  const archSign = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.85, 4.4)), archSignMat);
  archSign.position.set(-21.26, FLOOR_Y + 4.72, 40.0);
  group.add(archSign);

  // 5. Lobby & Reception Area (x: -21..-15.4, z: 28.4..51.6)
  // Marble & wood Reception Counter at (-18.5, 0.24, 34.0), size 3.6m x 1.2m
  addSolidBox(-20.3, -16.7, FLOOR_Y, FLOOR_Y + 0.96, 33.4, 34.6, walnutMat, buildingGroup);
  addBoxMesh(-20.4, -16.6, FLOOR_Y + 0.96, FLOOR_Y + 1.06, 33.32, 34.68, trimStoneMat);
  // LED toe-kick under counter front
  addBoxMesh(-20.25, -16.75, FLOOR_Y + 0.02, FLOOR_Y + 0.1, 34.58, 34.66, frostedGlassMat, false, false);
  // Countertop POS terminal & folded towels
  addBoxMesh(-19.5, -19.05, FLOOR_Y + 1.06, FLOOR_Y + 1.38, 33.78, 34.15, darkMetalMat);
  const towelMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.9 }));
  addBoxMesh(-17.8, -17.15, FLOOR_Y + 1.06, FLOOR_Y + 1.32, 33.7, 34.2, towelMat);

  // Glowing Menu Board ("浴资 ¥18 · 搓澡 ¥48 · 汗蒸 ¥88") mounted cleanly on North lobby wall behind counter
  const menuTex = createBoardSignTexture(
    track,
    '禧龙价目表',
    '浴资 ¥18 · 搓澡 ¥48 · 汗蒸 ¥88',
    '#7c1c20',
    '#340a10',
    '#ffda6e'
  );
  const menuMat = track(
    new THREE.MeshStandardMaterial({
      map: menuTex,
      emissiveMap: menuTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.42,
      roughness: 0.3,
    })
  );
  signMats.push(menuMat);
  const menuBoard = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 0.96, 0.1)), menuMat);
  menuBoard.position.set(-18.5, 3.25, 28.58);
  group.add(menuBoard);

  // Wooden Locker Bank & Changing Bench along z = 29.2 + Framed Mirror
  addSolidBox(-21.0, -16.2, FLOOR_Y, FLOOR_Y + 2.05, 28.5, 29.25, walnutMat, buildingGroup);
  for (let i = 0; i < 8; i++) {
    const lx = -20.7 + i * 0.58;
    addBoxMesh(lx - 0.25, lx + 0.25, FLOOR_Y + 0.12, FLOOR_Y + 1.94, 29.25, 29.29, trimStoneMat, false, false);
    addBoxMesh(lx + 0.14, lx + 0.19, FLOOR_Y + 0.95, FLOOR_Y + 1.15, 29.29, 29.32, lanternCapMat, false, false);
  }
  addSolidBox(-20.4, -16.8, FLOOR_Y, FLOOR_Y + 0.46, 29.85, 30.35, cedarMat, propGroup);
  // Wall mirror on East Lobby wall
  const mirrorMat = track(new THREE.MeshStandardMaterial({ color: 0xcbe0eb, roughness: 0.06, metalness: 0.95 }));
  addBoxMesh(-15.52, -15.44, FLOOR_Y + 0.72, FLOOR_Y + 2.45, 31.1, 33.3, walnutMat, false, false);
  addBoxMesh(-15.54, -15.48, FLOOR_Y + 0.8, FLOOR_Y + 2.37, 31.2, 33.2, mirrorMat, false, false);

  // 6. Scrubbing Zone (搓澡区, x: -34..-26, z = 32.2) & Shower Stalls (淋浴区, x: -37..-28, z = 49.8)
  const scrubPadMat = track(new THREE.MeshStandardMaterial({ color: 0x1e7ab8, roughness: 0.42, metalness: 0.06 }));
  const heatLampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff9347,
      emissive: new THREE.Color(0xff521b),
      emissiveIntensity: 1.5,
      roughness: 0.25,
    })
  );
  const woodBucketMat = track(new THREE.MeshStandardMaterial({ color: 0xa46c36, roughness: 0.78 }));

  for (const tx of [-32.2, -27.8]) {
    // Scrub bed base + padded blue vinyl mattress + bolster
    addSolidBox(tx - 1.05, tx + 1.05, FLOOR_Y, FLOOR_Y + 0.64, 31.55, 32.45, trimStoneMat, propGroup);
    addBoxMesh(tx - 1.02, tx + 1.02, FLOOR_Y + 0.64, FLOOR_Y + 0.78, 31.58, 32.42, scrubPadMat);
    addBoxMesh(tx - 0.95, tx - 0.65, FLOOR_Y + 0.78, FLOOR_Y + 0.88, 31.65, 32.35, towelMat);
    // Overhead heat-lamp fixture (浴霸)
    addBoxMesh(tx - 0.04, tx + 0.04, 3.25, CEILING_Y, 31.96, 32.04, darkMetalMat, false, false);
    addBoxMesh(tx - 0.42, tx + 0.42, 3.12, 3.28, 31.72, 32.28, darkMetalMat, false, false);
    for (const hx of [tx - 0.22, tx + 0.22]) {
      const bulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 12, 10)), heatLampMat);
      bulb.position.set(hx, 3.12, 32.0);
      group.add(bulb);
    }
  }
  // Wooden massage bucket, plastic washbasin & stacked towels on small stool between beds
  addSolidBox(-30.35, -29.65, FLOOR_Y, FLOOR_Y + 0.44, 30.8, 31.4, trimStoneMat, propGroup);
  const bucket = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.18, 0.34, 14)), woodBucketMat);
  bucket.position.set(-30.0, FLOOR_Y + 0.61, 31.1);
  const basin = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.16, 0.13, 14)), scrubPadMat);
  basin.position.set(-28.9, FLOOR_Y + 0.07, 33.15);
  group.add(bucket, basin);

  // Shower Stalls along North-West / South-West edge (x: -37..-28, z = 49.8)
  for (const dx of [-36.5, -33.7, -30.9, -28.1]) {
    addSolidBox(dx - 0.08, dx + 0.08, FLOOR_Y, FLOOR_Y + 2.2, 49.55, 51.52, wallTileMat, buildingGroup);
  }
  for (let i = 0; i < 3; i++) {
    const sx = -35.1 + i * 2.8;
    const pipe = new THREE.Mesh(track(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 8)), chromeMat);
    pipe.position.set(sx, FLOOR_Y + 1.25, 51.35);
    const arm = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 8)), chromeMat);
    arm.rotation.x = Math.PI * 0.5;
    arm.position.set(sx, FLOOR_Y + 2.18, 51.16);
    const head = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.18, 0.05, 14)), chromeMat);
    head.position.set(sx, FLOOR_Y + 2.15, 50.98);
    group.add(pipe, arm, head);
  }

  // Lounge bench on West side of Pool Hall (x = -37.2, z = 42.5)
  addSolidBox(-37.7, -36.9, FLOOR_Y, FLOOR_Y + 0.46, 40.4, 44.6, cedarMat, propGroup);

  // 7. Cedar Sauna Alcove (汗蒸房, x: -20.5..-15.8, z: 44.5..51.0, open doorway facing West)
  addSolidBox(-20.5, -15.5, FLOOR_Y, FLOOR_Y + 3.4, 44.45, 44.7, cedarMat, buildingGroup); // North wall
  addBoxMesh(-15.72, -15.5, FLOOR_Y, FLOOR_Y + 3.4, 44.7, 51.3, cedarMat, false, true); // East cedar paneling
  addBoxMesh(-20.5, -15.5, FLOOR_Y, FLOOR_Y + 3.4, 51.15, 51.45, cedarMat, false, true); // South cedar paneling
  // West sauna wall with wide 3.6m open doorway (z: 45.8..49.4)
  addSolidBox(-20.55, -20.32, FLOOR_Y, FLOOR_Y + 3.4, 44.5, 45.8, cedarMat, buildingGroup);
  addSolidBox(-20.55, -20.32, FLOOR_Y, FLOOR_Y + 3.4, 49.4, 51.4, cedarMat, buildingGroup);
  addSolidBox(-20.55, -20.32, FLOOR_Y + 3.0, FLOOR_Y + 3.4, 45.8, 49.4, cedarMat, buildingGroup);
  // Decorative slatted cedar ceiling beams (no solid collider so camera never clips)
  for (let sz = 45.1; sz <= 50.6; sz += 0.9) {
    addBoxMesh(-20.35, -15.6, FLOOR_Y + 3.35, FLOOR_Y + 3.48, sz - 0.12, sz + 0.12, cedarMat, false, false);
  }
  // Glowing amber Himalayan salt-brick heater wall on South end + sauna stove with hot rocks
  addBoxMesh(-19.9, -16.1, FLOOR_Y + 0.2, FLOOR_Y + 2.75, 50.82, 51.12, saltBrickMat, false, false);
  addSolidBox(-19.65, -18.75, FLOOR_Y, FLOOR_Y + 0.72, 49.85, 50.6, darkMetalMat, propGroup);
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b2c26,
      emissive: new THREE.Color(0xff5a18),
      emissiveIntensity: 0.45,
      roughness: 0.9,
    })
  );
  for (let rx = -19.5; rx <= -18.9; rx += 0.18) {
    const rock = new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.1, 0)), rockMat);
    rock.position.set(rx, FLOOR_Y + 0.75, 50.22);
    group.add(rock);
  }
  // Cedar sauna seating benches along East & North walls
  addSolidBox(-16.65, -15.8, FLOOR_Y, FLOOR_Y + 0.48, 45.3, 50.3, cedarMat, propGroup);
  addSolidBox(-19.7, -16.65, FLOOR_Y, FLOOR_Y + 0.48, 44.75, 45.55, cedarMat, propGroup);
  // Sauna doorway sign
  const saunaSignTex = createBoardSignTexture(track, '远红外玉石汗蒸房', '温度 58°C', '#873812', '#3d1506', '#ffb454');
  const saunaSignMat = track(
    new THREE.MeshStandardMaterial({
      map: saunaSignTex,
      emissiveMap: saunaSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.5,
      roughness: 0.35,
    })
  );
  signMats.push(saunaSignMat);
  const saunaSign = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.55, 2.2)), saunaSignMat);
  saunaSign.position.set(-20.6, FLOOR_Y + 3.1, 47.6);
  group.add(saunaSign);

  // 8. Ceiling Beams, Downlights & 3 PointLights (2 warm interior + 1 underwater cyan pool light)
  for (let bx = -36.5; bx <= -17.5; bx += 4.5) {
    addBoxMesh(bx - 0.15, bx + 0.15, CEILING_Y - 0.24, CEILING_Y, 28.4, 51.6, trimStoneMat, false, false);
  }
  for (const lx of [-18.5, -26.5, -33.5]) {
    for (const lz of [34.0, 42.5, 48.0]) {
      const dl = new THREE.Mesh(puckGeo, puckMat);
      dl.position.set(lx, CEILING_Y - 0.03, lz);
      group.add(dl);
    }
  }

  const lobbyLight = track(new THREE.PointLight(0xffdfb0, 22, 22, 1.35));
  lobbyLight.position.set(-18.2, 4.4, 37.5);
  const hallLight = track(new THREE.PointLight(0xffd7a3, 24, 24, 1.35));
  hallLight.position.set(-29.5, 4.6, 39.5);
  const poolLight = track(new THREE.PointLight(0x38d9f0, 14, 12, 1.4));
  poolLight.position.set(-29.5, -0.1, 42.5);
  group.add(lobbyLight, hallLight, poolLight);

  // 9. Rising 3D Steam Vapor Particles (pool + showers + rooftop brick chimney)
  const steamTex = createSteamPuffTexture(track);
  const steam = createSteamParticles(track, steamTex);
  group.add(steam.points);

  // 10. Animated Idle Bathhouse Staff & Patron NPCs
  const mixers: THREE.AnimationMixer[] = [];
  const spawnNpc = (
    pedIndex: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    phaseOffset: number
  ): void => {
    const ped = assets.pedestrians[pedIndex % assets.pedestrians.length];
    if (!ped) return;
    const npc = assets.cloneSkinned(ped.asset);
    npc.position.set(x, y, z);
    npc.rotation.y = yaw;
    group.add(npc);

    const clip = ped.isFemale ? assets.femaleClips.idle : assets.maleClips.idle;
    const mixer = new THREE.AnimationMixer(npc);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.time = phaseOffset % Math.max(0.1, clip.duration);
    action.play();
    mixers.push(mixer);
  };

  // 老板娘 / 前台接待员 behind reception counter
  spawnNpc(1, -18.5, FLOOR_Y, 32.6, 0, 0.35);
  // 搓澡张大爷 standing beside the scrub tables
  spawnNpc(0, -30.0, FLOOR_Y, 32.2, 0.25, 1.1);
  // Lobby waiting guest (green suit patron kept in lobby instead of beside pool) & locker patron
  spawnNpc(2, -16.6, FLOOR_Y, 30.8, -Math.PI * 0.45, 2.0);
  spawnNpc(3, -17.4, FLOOR_Y, 30.4, 0.1, 0.85);

  const zones: BathhouseZones = {
    reception: new THREE.Vector3(-17.0, FLOOR_Y, 36.2),
    pool: new THREE.Vector3(-24.2, FLOOR_Y, 42.5),
    poolSeat: new THREE.Vector3(-32.65, -0.22, 42.5),
    scrub: new THREE.Vector3(-29.5, FLOOR_Y, 34.4),
    sauna: new THREE.Vector3(-18.2, FLOOR_Y, 47.6),
    poolWaterY: POOL_WATER_Y,
  };

  const isInside = (px: number, pz: number): boolean => {
    return px >= -38.8 && px <= -15.0 && pz >= 28.2 && pz <= 51.8;
  };

  const getActiveZone = (px: number, pz: number): BathZoneKind | null => {
    if (!isInside(px, pz)) return null;
    if (px >= -20.6 && px <= -15.6 && pz >= 44.5 && pz <= 51.2) return 'sauna';
    if (
      Math.hypot(px - zones.scrub.x, pz - zones.scrub.z) < 2.8 ||
      (px >= -35.0 && px <= -25.2 && pz >= 30.0 && pz <= 35.8)
    ) {
      return 'scrub';
    }
    if (
      Math.hypot(px - zones.pool.x, pz - zones.pool.z) < 2.6 ||
      (px >= -34.2 && px <= -24.0 && pz >= 38.6 && pz <= 46.5)
    ) {
      return 'pool';
    }
    if (
      Math.hypot(px - zones.reception.x, pz - zones.reception.z) < 3.0 ||
      (px >= -21.2 && px <= -15.2 && pz >= 31.5 && pz <= 38.0)
    ) {
      return 'reception';
    }
    return null;
  };

  const update = (dt: number, elapsed: number, nightFactor: number): void => {
    const safeDt = Math.min(dt, 0.05);
    const night = THREE.MathUtils.clamp(nightFactor, 0, 1);

    waterMat.uniforms.uTime.value = elapsed;
    waterMat.uniforms.uNight.value = night;
    steam.material.uniforms.uTime.value = elapsed;
    steam.material.uniforms.uNight.value = night;

    for (const mixer of mixers) {
      mixer.update(safeDt);
    }

    lanterns.forEach((lantern, idx) => {
      lantern.rotation.z = Math.sin(elapsed * 1.35 + idx * 1.1) * 0.035;
    });

    lanternMat.emissiveIntensity = 0.65 + night * 1.45;
    frostedGlassMat.emissiveIntensity = 0.2 + night * 0.95;
    saltBrickMat.emissiveIntensity = 0.78 + Math.sin(elapsed * 1.8) * 0.08 + night * 0.25;
    lobbyLight.intensity = 18 + night * 8;
    hallLight.intensity = 20 + night * 8;
    poolLight.intensity = 12 + Math.sin(elapsed * 2.3) * 1.5 + night * 5;

    for (const sm of signMats) {
      sm.emissiveIntensity = 0.24 + night * 1.5;
    }
  };

  const dispose = (): void => {
    for (const mixer of mixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
    mixers.length = 0;
  };

  return {
    group,
    signMats,
    zones,
    getActiveZone,
    isInside,
    update,
    dispose,
  };
}
