import * as THREE from 'three';
import type { GameAssets } from '../core/AssetLoader';
import { CollisionBits, WORLD_SOLID_MASK, packCollisionGroups } from '../physics/CollisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  LANDMARKS,
  ROAD_COORDS,
  ROAD_WIDTH,
  SIDEWALK_MARGIN,
  WORLD_HALF_SIZE,
  generateCityBuildings,
} from './CityBlueprint';
import { addFlowerBorders, createLampGlow, createStorefronts } from './StreetDetails';
import { createLeafyTreeAsset } from './SummerTrees';
import { createSignTexture } from './ProceduralTextures';
import { createEnhancedRoadMaterials, upgradeLoadedAssetMaterials } from './MaterialUpgrader';
import { createHorizonBackdrop, type HorizonBackdropHandle } from './HorizonBackdrop';
import { buildUrbanClutter } from './UrbanClutter';
import { createBathhouseComplex, type BathhouseBuildResult } from './BathhouseComplex';
import { createCornerBlock } from './CornerBlock';
import { createHealthBlock } from './HealthBlock';

export interface CityNightControls {
  lampBulbMat: THREE.MeshStandardMaterial;
  lampGlow: THREE.MeshBasicMaterial;
  signMats: THREE.MeshStandardMaterial[];
  nightWindowMats: THREE.MeshStandardMaterial[];
  updateWetness: (nightFactor: number) => void;
  horizon: HorizonBackdropHandle;
}

export interface CityBuildResult {
  group: THREE.Group;
  nightControls: CityNightControls;
  bathhouse: BathhouseBuildResult;
  trafficLights: Array<{ x: number; z: number; nsMat: THREE.MeshBasicMaterial; ewMat: THREE.MeshBasicMaterial }>;
  updateEffects: (dt: number, playerX: number, playerZ: number, nightFactor: number) => void;
  dispose: () => void;
}

interface PrimitivePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
}

/** Extracts renderable meshes and their world transforms for instanced placement. */
function extractPrimitives(root: THREE.Object3D): PrimitivePart[] {
  const parts: PrimitivePart[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    parts.push({
      geometry: mesh.geometry,
      material: mesh.material,
      localMatrix: mesh.matrixWorld.clone(),
    });
  });
  return parts;
}

/** Adds tiled arch frames and blue glass panes to the landmark's local front facade. */
function createArchedGlassFacade(
  facadeZ: number,
  trimMaterial: THREE.Material,
  glassMaterial: THREE.Material,
  register: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const facade = new THREE.Group();
  const barGeometry = register(new THREE.BoxGeometry(0.12, 1, 0.09));

  /** Creates a closed arch profile with a straight sill and semicircular crown. */
  const createArchShape = (width: number, baseY: number, stemHeight: number): THREE.Shape => {
    const radius = width / 2;
    const springY = baseY + stemHeight;
    const shape = new THREE.Shape();
    shape.moveTo(-radius, baseY);
    shape.lineTo(-radius, springY);
    shape.absarc(0, springY, radius, Math.PI, 0, true);
    shape.lineTo(radius, baseY);
    shape.closePath();
    return shape;
  };

  /** Adds one glass arch with a raised tile border and restrained mullions. */
  const addArch = (
    centerX: number,
    baseY: number,
    width: number,
    stemHeight: number,
    withCrossbar: boolean
  ): void => {
    const radius = width / 2;
    const glassShape = createArchShape(width, baseY, stemHeight);
    const trimShape = createArchShape(width + 0.64, baseY, stemHeight);
    trimShape.holes.push(createArchShape(width, baseY, stemHeight));

    const glass = new THREE.Mesh(register(new THREE.ShapeGeometry(glassShape)), glassMaterial);
    glass.position.set(centerX, 0, facadeZ + 0.035);
    facade.add(glass);

    const trim = new THREE.Mesh(register(new THREE.ShapeGeometry(trimShape)), trimMaterial);
    trim.position.set(centerX, 0, facadeZ + 0.075);
    facade.add(trim);

    const divider = new THREE.Mesh(barGeometry, trimMaterial);
    divider.scale.set(1, stemHeight + radius * 0.82, 1);
    divider.position.set(centerX, baseY + (stemHeight + radius * 0.82) / 2, facadeZ + 0.13);
    facade.add(divider);

    if (withCrossbar) {
      const crossbar = new THREE.Mesh(barGeometry, trimMaterial);
      crossbar.scale.set(width, 0.11, 1);
      crossbar.position.set(centerX, baseY + stemHeight * 0.48, facadeZ + 0.135);
      facade.add(crossbar);
    }
  };

  addArch(0, 6.3, 6.7, 8.4, true);
  addArch(-6.15, 7.1, 2.8, 7.2, true);
  addArch(6.15, 7.1, 2.8, 7.2, true);
  addArch(0, 0.55, 4.2, 3.3, false);

  const pilasterGeometry = register(new THREE.BoxGeometry(0.26, 18.6, 0.34));
  for (const x of [-8.55, 8.55]) {
    const pilaster = new THREE.Mesh(pilasterGeometry, trimMaterial);
    pilaster.position.set(x, 9.3, facadeZ + 0.11);
    facade.add(pilaster);
  }

  return facade;
}

/** Creates a dry summer grass texture with fine color variation for lawns and verges. */
function createSummerGrassTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#79864a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let seed = 28471;
  /** 固定种子，避免重新进入时产生不同的地表或墙体斑点。 */
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 15000; i++) {
    const x = random() * canvas.width;
    const y = random() * canvas.height;
    const shade = Math.floor(random() * 56);
    ctx.strokeStyle = i % 3 === 0 ? `rgba(161, ${shade + 92}, 71, 0.32)` : `rgba(29, ${shade + 67}, 33, 0.28)`;
    ctx.lineWidth = 1 + random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (random() - 0.5) * 3, y - 2 - random() * 5);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(70, 70);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Creates the blue hospital sign face, large black display, and rooftop title panel. */
function createHospitalFacade(
  facadeZ: number,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const facade = new THREE.Group();
  const blueMaterial = track(new THREE.MeshStandardMaterial({ color: 0x07539a, roughness: 0.62 }));
  const borderMaterial = track(new THREE.MeshStandardMaterial({ color: 0xd7e1ea, roughness: 0.48, metalness: 0.22 }));
  const screenMaterial = track(new THREE.MeshBasicMaterial({ color: 0x08111c }));

  /** Renders a high-contrast Chinese title board texture for the hospital facade. */
  const createHospitalTitleTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const context = canvas.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, '#0c64b6');
    gradient.addColorStop(1, '#04356e');
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#b9d7ef';
    context.lineWidth = 9;
    context.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);
    context.fillStyle = '#f4f7fb';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = 'bold 76px "Microsoft YaHei", sans-serif';
    context.fillText('鹤岗医药健康城', canvas.width / 2, 88);
    context.font = 'bold 38px "Microsoft YaHei", sans-serif';
    context.fillText('鹤岗市人民医院  ·  医院', canvas.width / 2, 178);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  };

  /** Renders the large hospital name over the blue facade panel above its display. */
  const createHospitalPanelTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 960;
    const context = canvas.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#0a68b8');
    gradient.addColorStop(1, '#06427e');
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#c6dcf0';
    context.lineWidth = 10;
    context.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#fff9df';
    context.font = 'bold 62px "Microsoft YaHei", sans-serif';
    context.fillText('鹤岗市人民医院', canvas.width / 2, 165);
    context.fillStyle = '#fffdf5';
    context.font = 'bold 150px "Microsoft YaHei", sans-serif';
    context.fillText('医院', canvas.width / 2, 335);
    context.fillStyle = '#e8c96c';
    context.fillRect(90, 438, canvas.width - 180, 8);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  };

  const titleMaterial = track(
    new THREE.MeshStandardMaterial({
      map: track(createHospitalTitleTexture()),
      emissive: new THREE.Color(0x123050),
      emissiveIntensity: 0.16,
      roughness: 0.48,
    })
  );
  const panelMaterial = track(
    new THREE.MeshStandardMaterial({
      map: track(createHospitalPanelTexture()),
      roughness: 0.55,
      metalness: 0.06,
    })
  );
  const mainBoard = new THREE.Mesh(track(new THREE.BoxGeometry(11.8, 14.8, 0.26)), blueMaterial);
  mainBoard.position.set(0, 15.8, facadeZ + 0.2);
  facade.add(mainBoard);

  const printedPanel = new THREE.Mesh(track(new THREE.BoxGeometry(11.2, 14.2, 0.12)), panelMaterial);
  printedPanel.position.set(0, 15.8, facadeZ + 0.39);
  facade.add(printedPanel);

  const titleBoard = new THREE.Mesh(track(new THREE.BoxGeometry(13.2, 3.6, 0.36)), titleMaterial);
  titleBoard.position.set(0, 26.7, facadeZ + 0.34);
  facade.add(titleBoard);

  for (const x of [-6.35, 6.35]) {
    const verticalPanel = new THREE.Mesh(track(new THREE.BoxGeometry(1.35, 14.8, 0.32)), blueMaterial);
    verticalPanel.position.set(x, 15.8, facadeZ + 0.28);
    facade.add(verticalPanel);
  }

  const screenFrame = new THREE.Mesh(track(new THREE.BoxGeometry(7.4, 5.1, 0.42)), borderMaterial);
  screenFrame.position.set(0, 10.1, facadeZ + 0.42);
  const screen = new THREE.Mesh(track(new THREE.BoxGeometry(6.9, 4.55, 0.12)), screenMaterial);
  screen.position.set(0, 10.1, facadeZ + 0.69);
  facade.add(screenFrame, screen);
  return facade;
}

/** Creates a tiled grey facade with burgundy window panels for the avenue mid-rise. */
function createRedWindowFacade(
  width: number,
  height: number,
  depth: number,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const facade = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#c2c3c0';
  context.fillRect(0, 0, canvas.width, canvas.height);

  let seed = 7711;
  /** 固定种子，避免重新进入时产生不同的地表或墙体斑点。 */
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 9500; i++) {
    const shade = random() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(46,51,56,0.07)';
    context.fillStyle = shade;
    context.fillRect(random() * canvas.width, random() * canvas.height, 2 + random() * 3, 2 + random() * 2);
  }

  const columns = 7;
  const rows = 6;
  const cellWidth = canvas.width / columns;
  const cellHeight = canvas.height / rows;
  context.strokeStyle = 'rgba(100, 104, 108, 0.64)';
  context.lineWidth = 4;
  for (let row = 0; row <= rows; row++) {
    const y = row * cellHeight;
    context.fillStyle = '#d0d0cd';
    context.fillRect(0, y - 5, canvas.width, 10);
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(canvas.width, y);
    context.stroke();
  }
  for (let column = 0; column <= columns; column++) {
    const x = column * cellWidth;
    context.fillStyle = '#d0d0cd';
    context.fillRect(x - 6, 0, 12, canvas.height);
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, canvas.height);
    context.stroke();
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const windowWidth = cellWidth * 0.58;
      const windowHeight = cellHeight * 0.58;
      const x = column * cellWidth + (cellWidth - windowWidth) / 2;
      const y = row * cellHeight + (cellHeight - windowHeight) / 2;
      context.fillStyle = '#5c6267';
      context.fillRect(x - 7, y - 7, windowWidth + 14, windowHeight + 14);
      const glass = context.createLinearGradient(x, y, x + windowWidth, y + windowHeight);
      glass.addColorStop(0, '#87959a');
      glass.addColorStop(1, '#3d505a');
      context.fillStyle = glass;
      context.fillRect(x, y, windowWidth, windowHeight);
      context.fillStyle = '#753c3b';
      context.fillRect(x, y, windowWidth, windowHeight * 0.38);
      context.fillStyle = 'rgba(222, 228, 228, 0.76)';
      context.fillRect(x + windowWidth * 0.49, y, 3, windowHeight);
      context.fillRect(x, y + windowHeight * 0.68, windowWidth, 3);
      context.fillStyle = '#dddcd5';
      context.fillRect(x - 10, y + windowHeight + 8, windowWidth + 20, 6);
    }
  }

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = track(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.88 }));
  const plane = new THREE.Mesh(track(new THREE.PlaneGeometry(width * 0.98, height * 0.88)), material);
  plane.position.set(0, height * 0.47, depth / 2 + 0.16);
  plane.receiveShadow = true;
  facade.add(plane);
  return facade;
}

/** 广场蓝金地球仪、环形题字和多级石座，共享昼夜照明控制。 */
function createGlobeMonument(
  track: <T extends { dispose: () => void }>(item: T) => T,
  signMats: THREE.MeshStandardMaterial[]
): THREE.Group {
  const monument = new THREE.Group();
  const supportMaterial = track(new THREE.MeshStandardMaterial({ color: 0xb3a58e, roughness: 0.66, metalness: 0.08 }));
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = 1024;
  mapCanvas.height = 512;
  const mapContext = mapCanvas.getContext('2d')!;
  mapContext.fillStyle = '#125683';
  mapContext.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
  mapContext.fillStyle = '#e4ab4c';
  const continents: number[][][] = [
    [[105, 118], [145, 82], [204, 68], [246, 96], [235, 132], [270, 157], [250, 190], [213, 205], [194, 248], [158, 226], [142, 184], [110, 167]],
    [[236, 240], [272, 256], [294, 300], [284, 344], [265, 389], [242, 358], [228, 315], [214, 273]],
    [[420, 126], [466, 96], [518, 103], [548, 84], [615, 100], [680, 118], [716, 153], [688, 184], [628, 188], [610, 220], [558, 207], [526, 228], [483, 190], [442, 176]],
    [[510, 231], [550, 217], [590, 234], [604, 270], [583, 309], [566, 359], [538, 382], [518, 338], [502, 288]],
    [[737, 249], [777, 235], [802, 258], [796, 288], [768, 297], [748, 277]],
  ];
  for (const polygon of continents) {
    mapContext.beginPath();
    polygon.forEach(([x, y], index) => (index === 0 ? mapContext.moveTo(x, y) : mapContext.lineTo(x, y)));
    mapContext.closePath();
    mapContext.fill();
  }
  const globeTexture = track(new THREE.CanvasTexture(mapCanvas));
  globeTexture.colorSpace = THREE.SRGBColorSpace;
  globeTexture.anisotropy = 8;
  const blueMaterial = track(
    new THREE.MeshStandardMaterial({
      map: globeTexture, emissiveMap: globeTexture, emissive: 0x90b4dc, roughness: 0.34, metalness: 0.28,
    })
  );
  const gridMaterial = track(new THREE.MeshStandardMaterial({ color: 0xf0be54, metalness: 0.8, roughness: 0.24 }));
  const support = new THREE.Mesh(track(new THREE.CylinderGeometry(1.35, 2.8, 3.2, 48)), supportMaterial);
  support.position.y = 1.6;
  const plaque = track(createSignTexture('新 世 纪 广 场', '#613c29', '#ffe096'));
  plaque.repeat.x = 3;
  const bronze = track(new THREE.MeshStandardMaterial({
    map: plaque, emissiveMap: plaque, emissive: 0xffdb91, roughness: .48, metalness: .2,
  }));
  signMats.push(blueMaterial, bronze);
  const band = new THREE.Mesh(track(new THREE.CylinderGeometry(1.73, 2.15, 0.92, 48, 1, true)), bronze);
  band.position.y = 1.96;
  band.rotation.y = -0.12;
  monument.add(band);
  for (const [r, y] of [[5.4, 0.18], [4.6, 0.54], [3.8, 0.9], [1.8, 3.08]]) {
    const tier = new THREE.Mesh(track(new THREE.CylinderGeometry(r, r + 0.1, 0.36, 32)), supportMaterial);
    tier.position.y = y;
    tier.receiveShadow = true;
    tier.castShadow = true;
    monument.add(tier);
  }
  support.castShadow = true;
  monument.add(support);

  const globeRadius = 3.65;
  const globeCenterY = 6.75;
  const globe = new THREE.Mesh(track(new THREE.SphereGeometry(globeRadius, 48, 32)), blueMaterial);
  globe.position.y = globeCenterY;
  globe.rotation.y = -0.8;
  globe.castShadow = true;
  globe.receiveShadow = true;
  monument.add(globe);

  // 3D metallic brass latitude & longitude rings replace 1px wireframe lines for solid PBR reflections & shadows.
  for (const latitude of [-60, -40, -20, 0, 20, 40, 60]) {
    const angle = THREE.MathUtils.degToRad(latitude);
    const ringRadius = globeRadius * Math.cos(angle) * 1.006;
    const y = globeRadius * Math.sin(angle);
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(ringRadius, 0.042, 8, 56)), gridMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = globeCenterY + y;
    ring.castShadow = true;
    monument.add(ring);
  }

  const meridianGeo = track(new THREE.TorusGeometry(globeRadius * 1.008, 0.04, 8, 56));
  for (let longitude = 0; longitude < 8; longitude++) {
    const meridian = new THREE.Mesh(meridianGeo, gridMaterial);
    meridian.position.y = globeCenterY;
    meridian.rotation.y = (longitude / 8) * Math.PI;
    meridian.castShadow = true;
    monument.add(meridian);
  }

  return monument;
}

/** Creates a flat ellipse in the XZ plane for the plaza lawn and paved island. */
function createEllipseGeometry(radiusX: number, radiusZ: number, segments = 96): THREE.BufferGeometry {
  const positions: number[] = [0, 0, 0];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(angle) * radiusX, 0, Math.sin(angle) * radiusZ);
    if (i > 0) indices.push(0, i + 1, i);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  // 环路和广场共用世界尺度的 UV，接缝两侧采样同一块路面。
  const uv: number[] = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 8, -positions[i + 2] / 8);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Creates an annular ellipse strip for the plaza road, paths, and raised borders. */
function createEllipseRingGeometry(
  outerRadiusX: number,
  outerRadiusZ: number,
  innerRadiusX: number,
  innerRadiusZ: number,
  segments = 128
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    positions.push(cos * outerRadiusX, 0, sin * outerRadiusZ);
    positions.push(cos * innerRadiusX, 0, sin * innerRadiusZ);
    if (i < segments) {
      const outer = i * 2;
      const inner = outer + 1;
      indices.push(outer, inner, inner + 2, outer, inner + 2, outer + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  // 环路和广场共用世界尺度的 UV，接缝两侧采样同一块路面。
  const uv: number[] = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 8, -positions[i + 2] / 8);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Builds the Hegang block layout, landmarks, plaza, and street props. */
export function buildHegangCity(physics: PhysicsWorld, assets: GameAssets): CityBuildResult {
  const { rapier, world } = physics;
  const group = new THREE.Group();
  const textures = assets.pbrMaps;
  const disposables: Array<{ dispose: () => void }> = [];
  const signMats: THREE.MeshStandardMaterial[] = [];

  /** Registers a generated resource so the city can dispose it cleanly. */
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Upgrade GLB building/character materials (interior-depth reflective windows, night glow, summer roofs, realistic hair/fabric)
  const matUpgrade = track(upgradeLoadedAssetMaterials(assets));
  const nightWindowMats = matUpgrade.nightWindowMats;

  const summerGrassMap = track(createSummerGrassTexture());
  const gardenGrass = track(summerGrassMap.clone());
  gardenGrass.repeat.set(1, 1);

  const groundGroup = packCollisionGroups(CollisionBits.GROUND, WORLD_SOLID_MASK);
  const buildingGroup = packCollisionGroups(CollisionBits.BUILDING, WORLD_SOLID_MASK);

  // 1. Summer ground, physics floor, and world perimeter barriers
  const groundGeo = track(new THREE.PlaneGeometry(WORLD_HALF_SIZE * 2 + 60, WORLD_HALF_SIZE * 2 + 60));
  const groundMat = track(
    new THREE.MeshStandardMaterial({
      map: summerGrassMap,
      color: 0x747c55,
      roughness: 0.92,
      metalness: 0,
    })
  );
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  const groundBody = world.createRigidBody(rapier.RigidBodyDesc.fixed());
  world.createCollider(
    rapier.ColliderDesc.cuboid(WORLD_HALF_SIZE + 25, 0.5, WORLD_HALF_SIZE + 25)
      .setTranslation(0, -0.5, 0)
      .setFriction(0.85)
      .setCollisionGroups(groundGroup),
    groundBody
  );

  const wallDefs: Array<[number, number, number, number]> = [
    [0, -WORLD_HALF_SIZE - 2, WORLD_HALF_SIZE + 5, 2],
    [0, WORLD_HALF_SIZE + 2, WORLD_HALF_SIZE + 5, 2],
    [-WORLD_HALF_SIZE - 2, 0, 2, WORLD_HALF_SIZE + 5],
    [WORLD_HALF_SIZE + 2, 0, 2, WORLD_HALF_SIZE + 5],
  ];
  const wallMat = track(new THREE.MeshStandardMaterial({ color: 0x5c6670, roughness: 0.88 }));
  for (const [wx, wz, hx, hz] of wallDefs) {
    world.createCollider(
      rapier.ColliderDesc.cuboid(hx, 3, hz).setTranslation(wx, 1.5, wz).setCollisionGroups(buildingGroup),
      groundBody
    );
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(hx * 2, 1.6, hz * 2)), wallMat);
    mesh.position.set(wx, 0.8, wz);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 2. Enhanced wet-patched urban asphalt roads and weathered brick sidewalks
  const enhancedRoads = track(createEnhancedRoadMaterials(textures));
  const { roadMat, sidewalkMat } = enhancedRoads;

  /** 按真实边长平铺纹理，长街和短街使用相同大小的路砖和沥青颗粒。 */
  const tileSurface = (geometry: THREE.BufferGeometry, width: number, length: number): void => {
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width / 8, uv.getY(i) * length / 8);
  };
  const roadGeo = track(new THREE.PlaneGeometry(ROAD_WIDTH, WORLD_HALF_SIZE * 2));
  tileSurface(roadGeo, ROAD_WIDTH, WORLD_HALF_SIZE * 2);
  const segments = [-WORLD_HALF_SIZE, ...ROAD_COORDS, WORLD_HALF_SIZE];
  const sidewalkGeos = new Map<number, THREE.BoxGeometry>();
  const stripes: THREE.Matrix4[] = [];
  const centerLines: THREE.Matrix4[] = [];
  const white = track(new THREE.MeshStandardMaterial({ color: 0xd4d1c3, roughness: 0.86 }));
  const yellow = track(new THREE.MeshStandardMaterial({ color: 0xe7ac3e, roughness: 0.84 }));
  const stripeGeo = track(new THREE.PlaneGeometry(1, 1));

  /** 缓存标线矩阵，最后按颜色批量提交，路口留出斑马线空间。 */
  const mark = (x: number, z: number, w: number, d: number, gold = false): void => {
    const mat = new THREE.Matrix4().makeRotationX(-Math.PI * 0.5);
    mat.scale(new THREE.Vector3(w, d, 1)).setPosition(x, 0.054, z);
    (gold ? centerLines : stripes).push(mat);
  };

  for (const coord of ROAD_COORDS) {
    for (const ns of [true, false]) {
      const road = new THREE.Mesh(roadGeo, roadMat);
      road.rotation.x = -Math.PI / 2;
      road.rotation.z = ns ? 0 : Math.PI / 2;
      road.position.set(ns ? coord : 0, ns ? 0.02 : 0.024, ns ? 0 : coord);
      road.receiveShadow = true;
      group.add(road);
      for (let i = 1; i < segments.length; i++) {
        const length = segments[i] - segments[i - 1] - ROAD_WIDTH;
        const mid = (segments[i] + segments[i - 1]) / 2;
        let geo = sidewalkGeos.get(length);
        if (!geo) {
          geo = track(new THREE.BoxGeometry(3.2, 0.12, length));
          tileSurface(geo, 3.2, length);
          sidewalkGeos.set(length, geo);
        }

        /** 把沿街和横街的相对坐标换成世界坐标。 */
        const line = (offset: number, pos: number, width: number, span: number, gold = false): void => {
          if (ns) mark(coord + offset, pos, width, span, gold);
          else mark(pos, coord + offset, span, width, gold);
        };
        for (const side of [-1, 1]) {
          const loc = coord + side * (ROAD_WIDTH / 2 + 1.6);
          const walk = new THREE.Mesh(geo, sidewalkMat);
          walk.position.set(ns ? loc : mid, ns ? 0.03 : 0.028, ns ? mid : loc);
          walk.rotation.y = ns ? 0 : Math.PI / 2;
          walk.receiveShadow = true;
          group.add(walk);
          line(side * 6.64, mid, 0.14, length - 8);
          line(side * 0.14, mid, 0.12, length - 8, true);
          for (let n = -24; n <= 24; n += 6) line(side * 3.45, mid + n, 0.12, 2.6);
        }
      }
    }
  }

  // Intersections & Traffic Signals
  const trafficLights: Array<{
    x: number;
    z: number;
    nsMat: THREE.MeshBasicMaterial;
    ewMat: THREE.MeshBasicMaterial;
  }> = [];

  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x22272f, roughness: 0.5, metalness: 0.6 }));
  const lightPoleGeo = track(new THREE.CylinderGeometry(0.11, 0.15, 5.4, 10));
  const lightArmGeo = track(new THREE.BoxGeometry(2.6, 0.14, 0.14));
  const lightBoxGeo = track(new THREE.BoxGeometry(0.55, 0.74, 0.42));
  const lightOrbGeo = track(new THREE.SphereGeometry(0.18, 10, 10));

  for (const rx of ROAD_COORDS) {
    for (const rz of ROAD_COORDS) {
      if (Math.abs(rx) <= 80 && Math.abs(rz) <= 80) {
        for (let n = -6; n <= 6; n++) {
          for (const side of [-1, 1]) {
            mark(rx + n, rz + side * 9.1, 0.54, 3.1);
            mark(rx + side * 9.1, rz + n, 3.1, 0.54);
          }
        }

        const px = rx + ROAD_WIDTH / 2 + 1.2;
        const pz = rz + ROAD_WIDTH / 2 + 1.2;
        const pole = new THREE.Mesh(lightPoleGeo, poleMat);
        pole.position.set(px, 2.7, pz);
        pole.castShadow = true;
        const arm = new THREE.Mesh(lightArmGeo, poleMat);
        arm.position.set(px - 1.2, 5.2, pz);
        const housing = new THREE.Mesh(lightBoxGeo, poleMat);
        housing.position.set(px - 1.8, 5.05, pz);
        group.add(pole, arm, housing);

        const nsMat = track(new THREE.MeshBasicMaterial({ color: 0x22ee66 }));
        const ewMat = track(new THREE.MeshBasicMaterial({ color: 0xee3333 }));
        // 南北、东西两个相位各有独立朝向，避免一组信号灯同时显示红绿。
        const lateralArm = new THREE.Mesh(lightArmGeo, poleMat);
        lateralArm.rotation.y = Math.PI / 2;
        lateralArm.position.set(px, 5.2, pz - 1.2);
        const lateralBox = new THREE.Mesh(lightBoxGeo, poleMat);
        lateralBox.rotation.y = Math.PI / 2;
        lateralBox.position.set(px, 5.05, pz - 1.8);
        group.add(lateralArm, lateralBox);
        for (const side of [-1, 1]) {
          const ns = new THREE.Mesh(lightOrbGeo, nsMat);
          ns.position.set(px - 1.8, 5.05, pz + side * 0.21);
          const ew = new THREE.Mesh(lightOrbGeo, ewMat);
          ew.position.set(px + side * 0.21, 5.05, pz - 1.8);
          group.add(ns, ew);
        }
        trafficLights.push({ x: rx, z: rz, nsMat, ewMat });
      }
    }
  }

  // 3. New Century Plaza ellipse, annular access road, central garden, and globe monument
  const plazaCenterX = -40;
  const plazaCenterZ = -40;
  const plazaPavingMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.sidewalkDiffuse,
      normalMap: textures.sidewalkNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: new THREE.Color(2.25, 2.24, 2.2),
      roughness: 0.88,
    })
  );
  // 行人从街角到环路始终走在铺装面上，不会从半块草地中出发。
  const apronGeo = track(new THREE.PlaneGeometry(60, 60));
  tileSurface(apronGeo, 60, 60);
  const apron = new THREE.Mesh(apronGeo, sidewalkMat);
  apron.position.set(plazaCenterX, 0.016, plazaCenterZ);
  apron.rotation.x = -Math.PI / 2;
  apron.receiveShadow = true;
  group.add(apron);
  const plazaRoadRing = new THREE.Mesh(
    track(createEllipseRingGeometry(35, 33, 29, 26)),
    roadMat
  );
  plazaRoadRing.position.set(plazaCenterX, 0.035, plazaCenterZ);
  plazaRoadRing.receiveShadow = true;
  group.add(plazaRoadRing);

  const plazaCurbMat = track(
    new THREE.MeshStandardMaterial({ color: 0xb8c2c6, roughness: 0.82, metalness: 0.03 })
  );
  const innerPlazaCurb = new THREE.Mesh(
    track(createEllipseRingGeometry(29, 26, 28.55, 25.55)),
    plazaCurbMat
  );
  innerPlazaCurb.position.set(plazaCenterX, 0.15, plazaCenterZ);
  innerPlazaCurb.receiveShadow = true;
  group.add(innerPlazaCurb);

  const outerPlazaCurb = new THREE.Mesh(
    track(createEllipseRingGeometry(35, 33, 34.7, 32.7)),
    plazaCurbMat
  );
  outerPlazaCurb.position.set(plazaCenterX, 0.12, plazaCenterZ);
  outerPlazaCurb.receiveShadow = true;
  group.add(outerPlazaCurb);

  const plazaRoadDashMat = white;
  const plazaRoadDashGeo = track(new THREE.BoxGeometry(0.16, 0.035, 2.1));
  for (const [laneRadiusX, laneRadiusZ] of [
    [30.5, 27.5],
    [33.1, 30.4],
  ]) {
    for (let i = 0; i < 22; i++) {
      const angle = (i / 22) * Math.PI * 2;
      const dash = new THREE.Mesh(plazaRoadDashGeo, plazaRoadDashMat);
      dash.position.set(
        plazaCenterX + Math.cos(angle) * laneRadiusX,
        0.065,
        plazaCenterZ + Math.sin(angle) * laneRadiusZ
      );
      dash.rotation.y = Math.atan2(-laneRadiusX * Math.sin(angle), laneRadiusZ * Math.cos(angle));
      dash.receiveShadow = true;
      group.add(dash);
    }
  }

  // Connect the plaza ring to the avenue with a full-width pedestrian crossing.
  for (let n = -6; n <= 6; n++) mark(n, plazaCenterZ, 0.54, 3.3);
  for (const [mat, matrices] of [[white, stripes], [yellow, centerLines]] as const) {
    const lines = track(new THREE.InstancedMesh(stripeGeo, mat, matrices.length));
    matrices.forEach((matrix, i) => lines.setMatrixAt(i, matrix));
    lines.receiveShadow = true;
    group.add(lines);
  }

  const plazaIsland = new THREE.Mesh(track(createEllipseGeometry(29, 26)), plazaPavingMat);
  plazaIsland.position.set(plazaCenterX, 0.045, plazaCenterZ);
  plazaIsland.receiveShadow = true;
  group.add(plazaIsland);

  const gardenMat = track(
    new THREE.MeshStandardMaterial({
      map: gardenGrass,
      color: 0x9ca973,
      roughness: 0.95,
    })
  );
  const gardenBed = new THREE.Mesh(track(createEllipseGeometry(24, 19)), gardenMat);
  gardenBed.position.set(plazaCenterX, 0.075, plazaCenterZ);
  gardenBed.receiveShadow = true;
  group.add(gardenBed);

  const border = new THREE.Mesh(
    track(createEllipseRingGeometry(23.6, 18.6, 21.6, 16.6)),
    track(new THREE.MeshStandardMaterial({ color: 0x4a5c2a, roughness: 0.94 }))
  );
  border.position.set(plazaCenterX, 0.17, plazaCenterZ);
  border.receiveShadow = true;
  group.add(border);
  addFlowerBorders(group, track, plazaCenterX, plazaCenterZ);

  const outerWalk = new THREE.Mesh(
    track(createEllipseRingGeometry(28, 24, 25.6, 21.6)),
    plazaPavingMat
  );
  outerWalk.position.set(plazaCenterX, 0.095, plazaCenterZ);
  outerWalk.receiveShadow = true;
  group.add(outerWalk);

  const monumentPlinth = new THREE.Mesh(
    track(new THREE.CylinderGeometry(8.8, 9.1, 0.38, 64)),
    track(new THREE.MeshStandardMaterial({ color: 0x9a9691, roughness: 0.82 }))
  );
  monumentPlinth.position.set(plazaCenterX, 0.21, plazaCenterZ);
  monumentPlinth.receiveShadow = true;
  monumentPlinth.castShadow = true;
  group.add(monumentPlinth);

  const monumentWalk = new THREE.Mesh(
    track(createEllipseRingGeometry(14, 11, 10.2, 7.6)),
    plazaPavingMat
  );
  monumentWalk.position.set(plazaCenterX, 0.13, plazaCenterZ);
  monumentWalk.receiveShadow = true;
  group.add(monumentWalk);

  // 提供与可见的广场基台一致的碰撞面，角色在近景不会陷入石阶。
  world.createCollider(
    rapier.ColliderDesc.cylinder(0.20, 8.9)
      .setTranslation(plazaCenterX, 0.20, plazaCenterZ)
      .setCollisionGroups(groundGroup),
    groundBody
  );
  const monument = createGlobeMonument(track, signMats);
  monument.position.set(plazaCenterX, 0.40, plazaCenterZ);
  group.add(monument);

  world.createCollider(
    rapier.ColliderDesc.cylinder(4.5, 5.2)
      .setTranslation(plazaCenterX, 4.5, plazaCenterZ)
      .setCollisionGroups(buildingGroup),
    groundBody
  );

  const plazaTreeTransforms: THREE.Matrix4[] = [];
  for (let i = 0; i < 14; i++) {
    // 留出从广场入口望向地球仪的视线。
    if (i === 2) continue;
    const angle = (i / 14) * Math.PI * 2;
    const radiusX = 21.5;
    const radiusZ = 16.8;
    const treeScale = 0.68 + (i % 3) * 0.08;
    plazaTreeTransforms.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(
          plazaCenterX + Math.cos(angle) * radiusX,
          0,
          plazaCenterZ + Math.sin(angle) * radiusZ
        ),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
        new THREE.Vector3(treeScale, treeScale, treeScale)
      )
    );
  }

  // 4. Open-Source Architectural Buildings (Poly Haven Photogrammetry + Quaternius CC0)
  const signFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.45, metalness: 0.6 }));
  const archTrimMat = track(new THREE.MeshStandardMaterial({ color: 0xe3e0d9, roughness: 0.68 }));
  const archGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1688b3,
      emissive: new THREE.Color(0x073849),
      emissiveIntensity: 0.24,
      roughness: 0.22,
      metalness: 0.28,
    })
  );
  const buildings = generateCityBuildings();
  const addFront = createStorefronts(track, signMats);

  for (const b of buildings) {
    const asset = assets.buildings[b.model];
    const dims = assets.buildingCatalog[b.model];
    if (!asset || !dims) continue;

    const sc = b.scale ?? 1.0;
    const bMesh = assets.cloneStatic(asset);
    bMesh.position.set(b.x, 0, b.z);
    bMesh.rotation.y = b.rotY;
    bMesh.scale.setScalar(sc);
    addFront(bMesh, b, dims.width, dims.depth);
    if (b.id === 'b-lm-comp-lm-apt3') {
      bMesh.add(createArchedGlassFacade(dims.depth / 2, archTrimMat, archGlassMat, track));
    }
    if (b.id === 'b-lm-lm-apt3') {
      bMesh.add(createHospitalFacade(dims.depth / 2, track));
    }
    if (b.id === 'b-hg-red-window-front') {
      bMesh.add(createRedWindowFacade(dims.width, dims.height, dims.depth, track));
    }
    group.add(bMesh);

    // Mount glowing Chinese shopfront signboard onto front facade (+Z in local building coords)
    if (b.signText) {
      const signTex = track(createSignTexture(b.signText, b.signColor ?? '#b32424'));
      const signMat = track(
        new THREE.MeshStandardMaterial({
          map: signTex,
          emissiveMap: signTex,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.42,
          roughness: 0.3,
        })
      );
      signMats.push(signMat);

      const signW = Math.min(dims.width * sc * 0.72, 12.2);
      const localZ = (dims.depth * sc) / 2 + 0.12;

      const signGroup = new THREE.Group();
      signGroup.position.set(b.x, 0, b.z);
      signGroup.rotation.y = b.rotY;

      const frameMesh = new THREE.Mesh(track(new THREE.BoxGeometry(signW + 0.35, 2.45, 0.32)), signFrameMat);
      frameMesh.position.set(0, 4.75, localZ);
      const signMesh = new THREE.Mesh(track(new THREE.BoxGeometry(signW, 2.15, 0.38)), signMat);
      signMesh.position.set(0, 4.75, localZ);

      signGroup.add(frameMesh, signMesh);
      group.add(signGroup);
    }

    // Exact rotated Rapier static collision box matching real building dimensions
    const rotated90 = Math.abs(Math.sin(b.rotY)) > 0.7;
    const worldW = (rotated90 ? dims.depth : dims.width) * sc;
    const worldD = (rotated90 ? dims.width : dims.depth) * sc;
    const worldH = dims.height * sc;

    world.createCollider(
      rapier.ColliderDesc.cuboid(worldW / 2, worldH / 2 + 1.0, worldD / 2)
        .setTranslation(b.x, worldH / 2, b.z)
        .setCollisionGroups(buildingGroup),
      groundBody
    );
  }

  // 批量渲染路灯、行道树和街边设施。
  let lampBulbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 0.2,
      roughness: 0.25,
    })
  );

  /** Adds a model as batched instances using each source mesh's authored transform. */
  const spawnInstancedAsset = (
    assetRoot: THREE.Object3D,
    transforms: THREE.Matrix4[],
    isLamp = false,
    isTree = false,
    castShadow = true
  ) => {
    const prims = extractPrimitives(assetRoot);
    const composed = new THREE.Matrix4();
    for (const p of prims) {
      let partShadow = castShadow;
      if (isLamp) {
        const mats = Array.isArray(p.material) ? p.material : [p.material];
        for (const m of mats) {
          if (m.name === 'LampBulb') {
            lampBulbMat = m as THREE.MeshStandardMaterial;
          }
        }
      }
      if (isTree) {
        const mats = Array.isArray(p.material) ? p.material : [p.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm.map || sm.alphaMap || sm.name.toLowerCase().includes('twig')) {
            sm.alphaTest = 0.35;
            sm.transparent = false;
            sm.side = THREE.DoubleSide;
          }
        }
        // Keep evergreen canopy smooth and fast by avoiding expensive alpha-tested shadow passes per pine needle
        partShadow = false;
      }
      const inst = track(new THREE.InstancedMesh(p.geometry, p.material, transforms.length));
      inst.castShadow = partShadow;
      inst.receiveShadow = true;
      transforms.forEach((t, idx) => {
        composed.multiplyMatrices(t, p.localMatrix);
        inst.setMatrixAt(idx, composed);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }
  };

  const lampTransforms: THREE.Matrix4[] = [];
  for (const rx of ROAD_COORDS) {
    for (let z = -210; z <= 210; z += 40) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 2)) continue;
      lampTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx - ROAD_WIDTH / 2 - 2.4, 0, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0),
          new THREE.Vector3(1, 1, 1)
        ),
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx + ROAD_WIDTH / 2 + 2.4, 0, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
          new THREE.Vector3(1, 1, 1)
        )
      );
    }
  }
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    if (i === 1) continue;
    lampTransforms.push(new THREE.Matrix4().makeTranslation(
      plazaCenterX + Math.cos(angle) * 25.1, 0, plazaCenterZ + Math.sin(angle) * 20.4
    ));
  }
  spawnInstancedAsset(assets.streetlamp.scene, lampTransforms, true);
  const lampGlow = createLampGlow(group, track, lampTransforms);

  const treeTransforms: THREE.Matrix4[] = [];
  const birchTransforms: THREE.Matrix4[] = [];
  for (const rz of ROAD_COORDS) {
    for (let x = -200; x <= 200; x += 38) {
      if (ROAD_COORDS.some((rx) => Math.abs(x - rx) < SIDEWALK_MARGIN + 3.5)) continue;
      // Keep tree row cleanly along sidewalk outer berm so branches never clip cars
      treeTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, 0, rz - ROAD_WIDTH / 2 - 3.6),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((x * 13 + rz) % 628) / 100),
          new THREE.Vector3(0.95, 0.95 + (Math.abs(x) % 4) * 0.08, 0.95)
        )
      );
      birchTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x + 19, 0, rz + ROAD_WIDTH / 2 + 3.6),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((x * 7 + rz) % 628) / 100),
          new THREE.Vector3(1.0, 1.0 + (Math.abs(x + rz) % 4) * 0.08, 1.0)
        )
      );
    }
  }
  for (const rx of ROAD_COORDS) {
    for (let z = -200; z <= 200; z += 38) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 3.5)) continue;
      treeTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx - ROAD_WIDTH / 2 - 3.6, 0, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((rx * 11 + z) % 628) / 100),
          new THREE.Vector3(0.95, 0.95 + (Math.abs(z) % 4) * 0.08, 0.95)
        )
      );
      birchTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx + ROAD_WIDTH / 2 + 3.6, 0, z + 19),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ((rx * 7 + z) % 628) / 100),
          new THREE.Vector3(1.0, 1.0 + (Math.abs(rx + z) % 4) * 0.08, 1.0)
        )
      );
    }
  }
  const summerTree = createLeafyTreeAsset(track);
  spawnInstancedAsset(summerTree, [...treeTransforms, ...birchTransforms, ...plazaTreeTransforms]);

  // White municipal roadside pedestrian guardrails along Jiefang Road & Plaza edges
  const railTransforms: THREE.Matrix4[] = [];
  for (const rx of [-80, 0, 80]) {
    for (let z = -150; z <= 150; z += 3.0) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 2.5)) continue;
      // Leave boarding gap near starting Plaza taxi (-19..-10) and landmark pickup spots
      if (rx === 0 && z > -24 && z < -10) continue;
      if (rx === 0 && (Math.abs(z - 40) < 5 || Math.abs(z + 38) < 5)) continue;
      const rot90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5);
      for (const railX of [rx - ROAD_WIDTH / 2 - 0.15, rx + ROAD_WIDTH / 2 + 0.15]) {
        const cutsAcrossPlazaEdge = rx === 0 && railX < 0 && z > -73 && z < -7;
        if (cutsAcrossPlazaEdge) continue;
        railTransforms.push(
          new THREE.Matrix4().compose(new THREE.Vector3(railX, 0, z), rot90, new THREE.Vector3(1, 1, 1))
        );
      }
    }
  }
  spawnInstancedAsset(assets.guardrail.scene, railTransforms, false, false, false);

  const benchTransforms: THREE.Matrix4[] = [];
  for (const [bx, bz, ry] of [
    [-40, -56, 0],
    [-40, -24, Math.PI],
    [-56, -40, Math.PI * 0.5],
    [-24, -40, -Math.PI * 0.5],
    [-9.5, -12.5, Math.PI * 0.5],
    [9.5, -24, -Math.PI * 0.5],
    [9.5, 22, -Math.PI * 0.5],
    [-9.5, 26, Math.PI * 0.5],
  ]) {
    benchTransforms.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(bx, 0, bz),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
        new THREE.Vector3(1, 1, 1)
      )
    );
  }
  spawnInstancedAsset(assets.bench.scene, benchTransforms, false, false, true);

  const trashTransforms: THREE.Matrix4[] = [];
  for (const rx of [-80, 0, 80]) {
    for (let z = -140; z <= 140; z += 45) {
      if (ROAD_COORDS.some((rz) => Math.abs(z - rz) < SIDEWALK_MARGIN + 2)) continue;
      trashTransforms.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx - ROAD_WIDTH / 2 - 1.9, 0, z + 2.0),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        ),
        new THREE.Matrix4().compose(
          new THREE.Vector3(rx + ROAD_WIDTH / 2 + 1.9, 0, z - 2.0),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        )
      );
    }
  }
  spawnInstancedAsset(assets.trashcan.scene, trashTransforms, false, false, false);

  const busStopPlacements: Array<[number, number, number]> = [
    [-9.2, -32, Math.PI * 0.5],
    [9.2, 24, -Math.PI * 0.5],
    [-30, 9.2, 0],
    [32, -9.2, Math.PI],
    [-89.2, -26, Math.PI * 0.5],
    [89.2, 26, -Math.PI * 0.5],
  ];
  for (const [bx, bz, rotY] of busStopPlacements) {
    const bs = assets.cloneStatic(assets.busStop);
    bs.position.set(bx, 0, bz);
    bs.rotation.y = rotY;
    group.add(bs);
  }

  for (const lm of LANDMARKS) {
    if (lm.type === 'agency' || lm.type === 'station' || lm.type === 'bathhouse') {
      const col = lm.type === 'agency' ? 0xffd147 : lm.type === 'bathhouse' ? 0x4be2d8 : 0x44d2ff;
      const ring = new THREE.Mesh(
        track(new THREE.RingGeometry(2.6, 3.3, 32)),
        track(new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }))
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(lm.pickupX, 0.055, lm.pickupZ);
      group.add(ring);
    }
  }

  // 5. High-detail custom architectural blocks (CornerBlock at 40,120 & HealthBlock at -120,20)
  const cornerBlock = createCornerBlock(track);
  cornerBlock.position.set(40, 0, 120);
  group.add(cornerBlock);
  world.createCollider(
    rapier.ColliderDesc.cuboid(18, 10.5, 26).setTranslation(40, 10, 120).setCollisionGroups(buildingGroup),
    groundBody
  );

  const healthBlock = createHealthBlock(track);
  healthBlock.position.set(-120, 0, 20);
  healthBlock.rotation.y = Math.PI;
  group.add(healthBlock);
  world.createCollider(
    rapier.ColliderDesc.cuboid(19, 9.5, 7.2).setTranslation(-120, 9, 20).setCollisionGroups(buildingGroup),
    groundBody
  );

  // 6. Custom interactive 3D Xilong Public Bathhouse (禧龙大众浴池 · 洗浴汗蒸)
  const bathhouse = track(createBathhouseComplex(physics, assets, track));
  group.add(bathhouse.group);
  signMats.push(...bathhouse.signMats);

  // 7. Distant Xiaoxing'anling mountain horizon, Hegang skyline, and thermal power plant
  const horizon = track(createHorizonBackdrop());
  group.add(horizon.group);

  // 8. Urban clutter: courtyard concrete aprons, overhead utility lines, parked vehicles, shrubs, and dynamic streetlamp PointLights
  const urbanClutter = track(
    buildUrbanClutter(physics, group, assets, track, {
      skipCourtyardBlocks: new Set(['-40,40', '40,120']),
    })
  );

  let effectsTime = 0;
  const updateEffects = (dt: number, playerX: number, playerZ: number, nightFactor: number): void => {
    effectsTime += dt;
    bathhouse.update(dt, effectsTime, nightFactor);
    urbanClutter.update(dt, playerX, playerZ, nightFactor);
  };

  return {
    group,
    nightControls: {
      lampBulbMat,
      lampGlow,
      signMats,
      nightWindowMats,
      updateWetness: enhancedRoads.updateWetness,
      horizon,
    },
    bathhouse,
    trafficLights,
    updateEffects,
    /** Releases generated geometry, materials, and textures owned by the city build. */
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

