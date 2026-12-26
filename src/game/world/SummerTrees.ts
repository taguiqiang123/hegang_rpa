import * as THREE from 'three';

type ResourceTracker = <T extends { dispose: () => void }>(item: T) => T;

interface GeometryBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

interface CylinderSegment {
  start: [number, number, number];
  end: [number, number, number];
  startRadius: number;
  endRadius: number;
  sides: number;
}

/** Creates a deterministic pseudo-random stream so every tree instance shares a stable authored silhouette. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Creates a transparent atlas of individually shaded leaflets with anti-aliased edges. */
function createLeafTexture(
  track: ResourceTracker,
  seed: number,
  color: [number, number, number]
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create summer leaf canvas');

  const random = createSeededRandom(seed);
  context.clearRect(0, 0, canvas.width, canvas.height);
  // 叶簇中心密、边缘稀，缩小时仍保留完整的剪影。
  for (let index = 0; index < 270; index++) {
    const angle = random() * Math.PI * 2;
    const r = 107 * Math.pow(random(), 0.65);
    const x = 128 + Math.cos(angle) * r;
    const y = 128 + Math.sin(angle) * r;
    const width = 6 + random() * 11;
    const height = width * (0.42 + random() * 0.25);
    const rotation = (random() - 0.5) * Math.PI;
    const shade = 0.74 + random() * 0.34;
    const leafColor = color.map((channel) => Math.min(255, Math.round(channel * shade))) as [number, number, number];

    context.save();
    context.translate(x, y);
    context.rotate(rotation);
    context.scale(width, height);
    context.fillStyle = `rgba(${leafColor[0]}, ${leafColor[1]}, ${leafColor[2]}, 0.93)`;
    context.beginPath();
    context.moveTo(-1, 0);
    context.quadraticCurveTo(-0.45, -0.86, 0.65, -0.38);
    context.quadraticCurveTo(1.08, 0.04, 0.45, 0.48);
    context.quadraticCurveTo(-0.48, 0.9, -1, 0);
    context.closePath();
    context.fill();
    context.strokeStyle = `rgba(${Math.min(255, leafColor[0] + 24)}, ${Math.min(255, leafColor[1] + 30)}, ${Math.min(255, leafColor[2] + 18)}, 0.52)`;
    context.lineWidth = 0.07;
    context.beginPath();
    context.moveTo(-0.78, 0.02);
    context.lineTo(0.73, -0.02);
    context.stroke();
    context.restore();
  }

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/** Appends one tapered low-poly cylinder between two world-space points to a reusable geometry buffer. */
function appendCylinderSegment(buffer: GeometryBuffers, segment: CylinderSegment): void {
  const start = new THREE.Vector3(...segment.start);
  const end = new THREE.Vector3(...segment.end);
  const axis = end.clone().sub(start).normalize();
  const basisA = new THREE.Vector3(0, 1, 0).cross(axis).normalize();
  if (basisA.lengthSq() < 0.5) basisA.set(1, 0, 0).cross(axis).normalize();
  const basisB = axis.clone().cross(basisA).normalize();
  const baseIndex = buffer.positions.length / 3;
  const sides = Math.max(5, segment.sides);

  for (let ring = 0; ring < 2; ring++) {
    const center = ring === 0 ? start : end;
    const radius = ring === 0 ? segment.startRadius : segment.endRadius;
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const offset = basisA.clone().multiplyScalar(cosine * radius).add(basisB.clone().multiplyScalar(sine * radius));
      const point = center.clone().add(offset);
      buffer.positions.push(point.x, point.y, point.z);
      const normal = basisA.clone().multiplyScalar(cosine).add(basisB.clone().multiplyScalar(sine)).normalize();
      buffer.normals.push(normal.x, normal.y, normal.z);
      buffer.uvs.push(side / sides, ring);
    }
  }

  for (let side = 0; side < sides; side++) {
    const lower = baseIndex + side;
    const upper = baseIndex + sides + 1 + side;
    buffer.indices.push(lower, upper + 1, upper, lower, lower + 1, upper + 1);
  }
}

/** Converts tapered trunk or branch segments into a single indexed geometry for instancing. */
function createCylinderGeometry(track: ResourceTracker, segments: CylinderSegment[]): THREE.BufferGeometry {
  const buffer: GeometryBuffers = { positions: [], normals: [], uvs: [], indices: [] };
  segments.forEach((segment) => appendCylinderSegment(buffer, segment));
  const geometry = track(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buffer.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buffer.normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buffer.uvs, 2));
  geometry.setIndex(buffer.indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Appends an irregular leaf card with a tilted local frame to the canopy geometry buffer. */
function appendLeafCard(
  buffer: GeometryBuffers,
  center: THREE.Vector3,
  width: number,
  height: number,
  yaw: number,
  pitch: number
): void {
  const right = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const up = new THREE.Vector3(-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)).normalize();
  // 让叶片跟随树冠朝外采光，避免每张贴片都出现独立的明暗边界。
  const normal = center.clone().sub(new THREE.Vector3(0, 5.25, 0)).normalize();
  if (normal.dot(right.clone().cross(up)) < 0) normal.negate();
  const bottom = center.clone().addScaledVector(up, -height * 0.5);
  const top = center.clone().addScaledVector(up, height * 0.5);
  const corners = [
    bottom.clone().addScaledVector(right, -width * 0.5),
    bottom.clone().addScaledVector(right, width * 0.5),
    top.clone().addScaledVector(right, width * 0.38),
    top.clone().addScaledVector(right, -width * 0.42),
  ];
  const baseIndex = buffer.positions.length / 3;
  corners.forEach((corner, index) => {
    buffer.positions.push(corner.x, corner.y, corner.z);
    buffer.normals.push(normal.x, normal.y, normal.z);
    const uv: [number, number] = index === 0 ? [0, 0] : index === 1 ? [1, 0] : index === 2 ? [1, 1] : [0, 1];
    buffer.uvs.push(...uv);
  });
  buffer.indices.push(baseIndex, baseIndex + 1, baseIndex + 2, baseIndex, baseIndex + 2, baseIndex + 3);
}

/** Builds one canopy layer as a compact set of alpha-cut leaf cards spread through an uneven summer crown. */
function createLeafCardGeometry(track: ResourceTracker, layer: number): THREE.BufferGeometry {
  const buffer: GeometryBuffers = { positions: [], normals: [], uvs: [], indices: [] };
  const random = createSeededRandom(24731 + layer * 721);
  const tau = Math.PI * 2;
  // 沿分枝布置不等高的叶簇，外层较亮，中心层在枝杈上形成连续树荫。
  for (let n = 0; n < 10; n++) {
    const angle = n * 2.4;
    const radius = n < 7 ? 1.9 : 0.72;
    const crown = new THREE.Vector3(
      Math.cos(angle) * radius,
      (n < 7 ? 5.45 : 7.4) + random() * 0.85,
      Math.sin(angle) * radius
    );
    for (let i = 0; i < 8; i++) {
      const yaw = random() * tau;
      const height = random() * 1.65 - 1.05 + layer * 0.32;
      const distance = Math.sqrt(Math.max(0.1, 1.8 - height * height)) * Math.sqrt(random());
      const pos = crown.clone().add(new THREE.Vector3(Math.cos(yaw) * distance, height, Math.sin(yaw) * distance));
      const size = 1.3 + random() * 1.15;
      appendLeafCard(buffer, pos, size, size * 0.89, yaw + Math.PI * 0.5 + random() - 0.5, random() * 2.4 - 1.2);
    }
  }
  const geometry = track(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buffer.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buffer.normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buffer.uvs, 2));
  geometry.setIndex(buffer.indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Creates a cutout-aware leaf material that keeps the crown readable under lower overall scene exposure. */
function createLeafMaterial(
  track: ResourceTracker,
  texture: THREE.CanvasTexture,
  tint: number
): THREE.MeshStandardMaterial {
  return track(
    new THREE.MeshStandardMaterial({
      map: texture,
      color: tint,
      alphaTest: 0.38,
      alphaToCoverage: true,
      shadowSide: THREE.DoubleSide,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0,
    })
  );
}

/** Creates a rich dark organic loam/mulch texture for tree soil pits. */
function createTreeSoilTexture(track: ResourceTracker): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create tree soil canvas');

  const random = createSeededRandom(5519);
  ctx.fillStyle = '#33261b';
  ctx.fillRect(0, 0, 128, 128);

  // Subtle dark granite curb frame along outer 6px edge of tree pit
  ctx.strokeStyle = '#6e6c65';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 118, 118);

  for (let i = 0; i < 650; i++) {
    const x = 10 + random() * 108;
    const y = 10 + random() * 108;
    const tone = random();
    ctx.fillStyle = tone < 0.45 ? '#241a12' : tone < 0.8 ? '#423123' : '#53412f';
    ctx.fillRect(x, y, 1.5 + random() * 2.5, 1.5 + random() * 2.5);
  }

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Creates a nine-metre summer street tree with low-poly bark, grounded soil pit, and three vibrant leaf tones. */
export function createLeafyTreeAsset(track: ResourceTracker): THREE.Group {
  const tree = new THREE.Group();
  tree.name = 'summer-leafy-tree';

  const trunkMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0x563e2d, roughness: 0.93, metalness: 0.02 })
  );
  const branchMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0x694e36, roughness: 0.91, metalness: 0.01 })
  );
  const soilMaterial = track(
    new THREE.MeshStandardMaterial({ map: createTreeSoilTexture(track), roughness: 0.96, metalness: 0.0 })
  );

  // Ground every tree with a 1.8m x 1.8m dark soil/tree-pit square (top at y = 0.038)
  const soilPit = new THREE.Mesh(track(new THREE.BoxGeometry(1.8, 0.16, 1.8)), soilMaterial);
  soilPit.position.y = -0.042;
  soilPit.receiveShadow = true;
  tree.add(soilPit);

  const trunkSegments: CylinderSegment[] = [
    { start: [0, -0.22, 0], end: [0.02, 4.7, 0.02], startRadius: 0.42, endRadius: 0.17, sides: 8 },
    { start: [0, 0.28, 0], end: [-0.66, -0.18, 0.14], startRadius: 0.21, endRadius: 0.075, sides: 6 },
    { start: [0, 0.26, 0], end: [0.54, -0.18, -0.52], startRadius: 0.2, endRadius: 0.07, sides: 6 },
    { start: [0, 0.26, 0], end: [0.42, -0.18, 0.56], startRadius: 0.19, endRadius: 0.068, sides: 6 },
    { start: [0, 0.24, 0], end: [-0.46, -0.18, -0.48], startRadius: 0.18, endRadius: 0.065, sides: 6 },
  ];
  const branchSegments: CylinderSegment[] = [
    { start: [-0.02, 3.95, 0], end: [-1.78, 6.3, -0.16], startRadius: 0.19, endRadius: 0.065, sides: 7 },
    { start: [0.04, 4.18, 0.03], end: [1.9, 6.25, 0.14], startRadius: 0.18, endRadius: 0.06, sides: 7 },
    { start: [0, 4.45, 0.02], end: [-0.18, 6.02, 1.68], startRadius: 0.16, endRadius: 0.052, sides: 7 },
    { start: [0.02, 4.36, -0.02], end: [0.28, 6.12, -1.62], startRadius: 0.15, endRadius: 0.05, sides: 7 },
    { start: [-1.12, 5.48, -0.1], end: [-2.35, 6.62, 0.25], startRadius: 0.09, endRadius: 0.035, sides: 6 },
    { start: [1.18, 5.5, 0.1], end: [2.38, 6.55, -0.18], startRadius: 0.085, endRadius: 0.032, sides: 6 },
    { start: [-0.12, 5.45, 0.92], end: [0.3, 6.62, 2.08], startRadius: 0.07, endRadius: 0.028, sides: 6 },
    { start: [0.13, 5.52, -0.95], end: [-0.32, 6.58, -2.02], startRadius: 0.07, endRadius: 0.028, sides: 6 },
  ];

  const trunk = new THREE.Mesh(createCylinderGeometry(track, trunkSegments), trunkMaterial);
  const branches = new THREE.Mesh(createCylinderGeometry(track, branchSegments), branchMaterial);
  trunk.castShadow = true;
  branches.castShadow = true;
  tree.add(trunk, branches);

  // Enriched multi-tone summer foliage palette: deep inner shadow -> vibrant leaf green -> sunlit highlights
  const darkTexture = createLeafTexture(track, 1031, [34, 67, 36]);
  const midTexture = createLeafTexture(track, 2047, [64, 114, 48]);
  const lightTexture = createLeafTexture(track, 3181, [138, 174, 62]);
  const leafMaterials = [
    createLeafMaterial(track, darkTexture, 0xe8f2e4),
    createLeafMaterial(track, midTexture, 0xf6fbf0),
    createLeafMaterial(track, lightTexture, 0xfffce8),
  ];
  for (let layer = 0; layer < 3; layer++) {
    const leaves = new THREE.Mesh(createLeafCardGeometry(track, layer), leafMaterials[layer]);
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    tree.add(leaves);
  }

  tree.updateMatrixWorld(true);
  return tree;
}
