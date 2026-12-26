import * as THREE from 'three';

type Tracker = <T extends { dispose: () => void }>(item: T) => T;

/** Builds the fine porcelain-tile texture used across the Hegang health-supervision block. */
function createTileTexture(track: Tracker): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#e6e7e3';
  context.fillRect(0, 0, canvas.width, canvas.height);

  const columns = 24;
  const rows = 16;
  const tileWidth = canvas.width / columns;
  const tileHeight = canvas.height / rows;
  let seed = 18731;
  /** Returns a deterministic value for subtle tile-to-tile color variation. */
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const shade = 224 + Math.floor(random() * 18);
      const x = column * tileWidth + 2;
      const y = row * tileHeight + 2;
      context.fillStyle = `rgb(${shade}, ${shade + 1}, ${shade - 1})`;
      context.fillRect(x, y, tileWidth - 4, tileHeight - 4);
      context.fillStyle = 'rgba(255,255,255,0.24)';
      context.fillRect(x + 4, y + 3, tileWidth - 12, 2);
      context.fillStyle = 'rgba(93,102,106,0.11)';
      context.fillRect(x + tileWidth - 8, y + 4, 2, tileHeight - 12);
    }
  }

  context.strokeStyle = 'rgba(101,109,111,0.58)';
  context.lineWidth = 3;
  for (let column = 0; column <= columns; column += 1) {
    const x = column * tileWidth;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, canvas.height);
    context.stroke();
  }
  for (let row = 0; row <= rows; row += 1) {
    const y = row * tileHeight;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(canvas.width, y);
    context.stroke();
  }

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.55, 1.15);
  texture.anisotropy = 8;
  return texture;
}

/** Builds a cool blue glass texture with reflection bands and a visible mullion grid. */
function createBlueGlassTexture(track: Tracker): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 768;
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, '#7ed7e5');
  gradient.addColorStop(0.36, '#1c9db8');
  gradient.addColorStop(0.68, '#0a5e86');
  gradient.addColorStop(1, '#123d64');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.save();
  context.globalAlpha = 0.28;
  context.fillStyle = '#d8fbff';
  context.rotate(-0.22);
  for (let index = -2; index < 12; index += 1) {
    context.fillRect(index * 92, -160, 28, 1100);
  }
  context.restore();

  context.strokeStyle = 'rgba(222,250,255,0.52)';
  context.lineWidth = 5;
  for (let index = 1; index < 9; index += 1) {
    const offset = (canvas.width / 9) * index;
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset, canvas.height);
    context.stroke();
  }
  for (let index = 1; index < 11; index += 1) {
    const offset = (canvas.height / 11) * index;
    context.beginPath();
    context.moveTo(0, offset);
    context.lineTo(canvas.width, offset);
    context.stroke();
  }

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Creates a shop fascia texture with a readable Chinese name and a restrained border. */
function createSignTexture(track: Tracker, color: string, title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 176;
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, '#321e25');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = 'rgba(255,241,198,0.9)';
  context.lineWidth = 7;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#fff9d8';
  context.font = 'bold 70px "Microsoft YaHei", sans-serif';
  context.fillText(title, canvas.width / 2, 74);
  context.font = 'bold 24px "Microsoft YaHei", sans-serif';
  context.fillStyle = '#ffd7ad';
  context.fillText(subtitle, canvas.width / 2, 140);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Creates the vertical title panel placed over the blue medical-glass bay. */
function createVerticalTitleTexture(track: Tracker): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 672;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#07527e';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#d2eef2';
  context.lineWidth = 9;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#f8f7d7';
  context.font = 'bold 55px "Microsoft YaHei", sans-serif';
  ['卫', '生', '监', '督', '所'].forEach((character, index) => {
    context.fillText(character, canvas.width / 2, 100 + index * 105);
  });
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Creates a closed arch profile in the local XY plane. */
function createArchShape(width: number, baseY: number, stemHeight: number): THREE.Shape {
  const radius = width / 2;
  const springY = baseY + stemHeight;
  const shape = new THREE.Shape();
  shape.moveTo(-radius, baseY);
  shape.lineTo(-radius, springY);
  shape.absarc(0, springY, radius, Math.PI, 0, true);
  shape.lineTo(radius, baseY);
  shape.closePath();
  return shape;
}

/** Creates a raised arch surround by subtracting the inner profile from an outer profile. */
function createArchRingGeometry(
  track: Tracker,
  outerWidth: number,
  innerWidth: number,
  baseY: number,
  stemHeight: number
): THREE.ShapeGeometry {
  const outer = createArchShape(outerWidth, baseY, stemHeight);
  outer.holes.push(createArchShape(innerWidth, baseY, stemHeight));
  return track(new THREE.ShapeGeometry(outer));
}

/** Adds a mesh to a group while applying the shared shadow policy for this landmark. */
function addMesh(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: THREE.Vector3,
  castShadow = false,
  receiveShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  return mesh;
}

/** Creates the complete high-detail health-supervision building and its connected storefront row. */
export function createHealthBlock(track: Tracker): THREE.Group {
  const root = new THREE.Group();
  root.name = 'hegang-health-supervision-block';
  root.userData.dimensions = { width: 38, depth: 14, height: 20.3 };

  const tileMaterial = track(
    new THREE.MeshStandardMaterial({
      map: createTileTexture(track),
      color: 0xf0f0eb,
      roughness: 0.82,
      metalness: 0.03,
    })
  );
  const blueGlassMaterial = track(
    new THREE.MeshStandardMaterial({
      map: createBlueGlassTexture(track),
      color: 0x73d6e6,
      roughness: 0.22,
      metalness: 0.24,
      emissive: new THREE.Color(0x06334a),
      emissiveIntensity: 0.12,
    })
  );
  const darkGlassMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x243f4a,
      roughness: 0.25,
      metalness: 0.2,
      emissive: new THREE.Color(0x07151b),
      emissiveIntensity: 0.08,
    })
  );
  const windowFrameMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0xdfe3df, roughness: 0.55, metalness: 0.12 })
  );
  const whiteTrimMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0xf6f5ef, roughness: 0.48, metalness: 0.18 })
  );
  const greyStoneMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0x8b9090, roughness: 0.86, metalness: 0.04 })
  );
  const stepMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0xb6b8b1, roughness: 0.92, metalness: 0.02 })
  );
  const roofMaterial = track(
    new THREE.MeshStandardMaterial({ color: 0x596873, roughness: 0.65, metalness: 0.26 })
  );
  const bluePanelMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x096d99,
      roughness: 0.48,
      metalness: 0.12,
      emissive: new THREE.Color(0x062d42),
      emissiveIntensity: 0.1,
    })
  );
  const brassMaterial = track(new THREE.MeshStandardMaterial({ color: 0xc99538, roughness: 0.4, metalness: 0.5 }));
  const blackMaterial = track(new THREE.MeshStandardMaterial({ color: 0x171a1c, roughness: 0.72, metalness: 0.05 }));

  const bodyGeometry = track(new THREE.BoxGeometry(38, 17.8, 14));
  const blueBayGeometry = track(new THREE.BoxGeometry(8.7, 16.9, 0.32));
  const tileTopGeometry = track(new THREE.BoxGeometry(38.3, 0.28, 14.3));
  addMesh(root, bodyGeometry, tileMaterial, new THREE.Vector3(0, 8.9, 0), true);
  addMesh(root, tileTopGeometry, whiteTrimMaterial, new THREE.Vector3(0, 17.84, 0), false);
  addMesh(root, blueBayGeometry, bluePanelMaterial, new THREE.Vector3(-14.5, 8.55, 7.08), false);

  const archGlassGeometry = track(new THREE.ShapeGeometry(createArchShape(7.2, 4.1, 9.25)));
  const archTrimGeometry = createArchRingGeometry(track, 7.82, 7.2, 4.1, 9.25);
  const archGlass = addMesh(root, archGlassGeometry, blueGlassMaterial, new THREE.Vector3(-14.5, 0, 7.29), false);
  archGlass.renderOrder = 2;
  addMesh(root, archTrimGeometry, whiteTrimMaterial, new THREE.Vector3(-14.5, 0, 7.38), false);

  const mullionGeometry = track(new THREE.BoxGeometry(0.11, 12.8, 0.1));
  const crossbarGeometry = track(new THREE.BoxGeometry(6.9, 0.11, 0.1));
  for (const x of [-16.9, -14.5, -12.1]) {
    addMesh(root, mullionGeometry, windowFrameMaterial, new THREE.Vector3(x, 10.2, 7.47));
  }
  for (const y of [7.8, 10.3, 12.8, 15.2]) {
    addMesh(root, crossbarGeometry, windowFrameMaterial, new THREE.Vector3(-14.5, y, 7.47));
  }

  const columnGeometry = track(new THREE.CylinderGeometry(0.29, 0.38, 13.9, 16));
  const capitalGeometry = track(new THREE.CylinderGeometry(0.47, 0.42, 0.24, 16));
  const baseGeometry = track(new THREE.CylinderGeometry(0.47, 0.54, 0.2, 16));
  for (const x of [-18.4, -16.9, -12.1, -10.6]) {
    addMesh(root, columnGeometry, whiteTrimMaterial, new THREE.Vector3(x, 9.1, 7.6), true);
    addMesh(root, capitalGeometry, whiteTrimMaterial, new THREE.Vector3(x, 16.13, 7.6), false);
    addMesh(root, baseGeometry, whiteTrimMaterial, new THREE.Vector3(x, 2.1, 7.6), false);
  }

  const verticalTitleGeometry = track(new THREE.BoxGeometry(1.35, 5.9, 0.08));
  const verticalTitleMaterial = track(
    new THREE.MeshStandardMaterial({ map: createVerticalTitleTexture(track), roughness: 0.5, metalness: 0.08 })
  );
  addMesh(root, verticalTitleGeometry, verticalTitleMaterial, new THREE.Vector3(-14.5, 11.55, 7.54), false);

  const upperWindowGeometry = track(new THREE.BoxGeometry(1.58, 2.05, 0.14));
  const upperFrameGeometry = track(new THREE.BoxGeometry(1.92, 2.39, 0.1));
  const windowPositions: THREE.Matrix4[] = [];
  const framePositions: THREE.Matrix4[] = [];
  for (const y of [6.35, 9.55, 12.75, 15.72]) {
    for (const x of [-7.3, -2.55, 2.2, 6.95, 11.7, 16.45]) {
      const transform = new THREE.Matrix4().makeTranslation(x, y, 7.28);
      const frameTransform = new THREE.Matrix4().makeTranslation(x, y, 7.23);
      windowPositions.push(transform);
      framePositions.push(frameTransform);
    }
  }
  const windowInstances = new THREE.InstancedMesh(upperWindowGeometry, darkGlassMaterial, windowPositions.length);
  const frameInstances = new THREE.InstancedMesh(upperFrameGeometry, windowFrameMaterial, framePositions.length);
  windowPositions.forEach((matrix, index) => windowInstances.setMatrixAt(index, matrix));
  framePositions.forEach((matrix, index) => frameInstances.setMatrixAt(index, matrix));
  windowInstances.instanceMatrix.needsUpdate = true;
  frameInstances.instanceMatrix.needsUpdate = true;
  windowInstances.receiveShadow = true;
  frameInstances.receiveShadow = true;
  root.add(frameInstances, windowInstances);

  const archedUpperGeometry = track(new THREE.ShapeGeometry(createArchShape(3.05, 14.1, 1.6)));
  const archedUpperTrimGeometry = createArchRingGeometry(track, 3.34, 3.05, 14.1, 1.6);
  for (const x of [-2.1, 5.1]) {
    addMesh(root, archedUpperTrimGeometry, windowFrameMaterial, new THREE.Vector3(x, 0, 7.38), false);
    addMesh(root, archedUpperGeometry, darkGlassMaterial, new THREE.Vector3(x, 0, 7.43), false);
  }

  const shopGlassGeometry = track(new THREE.BoxGeometry(4.32, 2.02, 0.18));
  const shopFrameGeometry = track(new THREE.BoxGeometry(4.62, 2.31, 0.1));
  const shopWindowInstances = new THREE.InstancedMesh(shopGlassGeometry, darkGlassMaterial, 6);
  const shopFrameInstances = new THREE.InstancedMesh(shopFrameGeometry, windowFrameMaterial, 6);
  const shopCenters = [-7.25, -2.55, 2.15, 6.85, 11.55, 16.25];
  shopCenters.forEach((x, index) => {
    shopWindowInstances.setMatrixAt(index, new THREE.Matrix4().makeTranslation(x, 1.62, 7.34));
    shopFrameInstances.setMatrixAt(index, new THREE.Matrix4().makeTranslation(x, 1.62, 7.29));
  });
  shopWindowInstances.instanceMatrix.needsUpdate = true;
  shopFrameInstances.instanceMatrix.needsUpdate = true;
  root.add(shopFrameInstances, shopWindowInstances);

  const signGeometry = track(new THREE.BoxGeometry(4.48, 0.92, 0.2));
  const signTrimGeometry = track(new THREE.BoxGeometry(4.72, 1.12, 0.1));
  const awningGeometry = track(new THREE.BoxGeometry(4.7, 0.12, 0.72));
  const signData: Array<[string, string, string]> = [
    ['#ba2634', '佳音美语', '教育咨询'],
    ['#db2d2e', '家福快餐', '早餐 · 盒饭'],
    ['#8f1d29', '一品香熟食', '现卤现卖'],
    ['#d24971', '南北汇', '鲜果 · 零食'],
    ['#bf3b27', '老地方烧烤', '鹤岗小串'],
    ['#a91d28', '美得很', '家居生活馆'],
  ];
  signData.forEach(([color, title, subtitle], index) => {
    const signMaterial = track(
      new THREE.MeshStandardMaterial({
        map: createSignTexture(track, color, title, subtitle),
        roughness: 0.48,
        metalness: 0.08,
        emissive: new THREE.Color(color),
        emissiveIntensity: 0.05,
      })
    );
    const x = shopCenters[index];
    addMesh(root, signTrimGeometry, whiteTrimMaterial, new THREE.Vector3(x, 4.35, 7.33), false);
    addMesh(root, signGeometry, signMaterial, new THREE.Vector3(x, 4.35, 7.46), false);
    const awning = addMesh(root, awningGeometry, signMaterial, new THREE.Vector3(x, 3.78, 7.72), false);
    awning.rotation.x = -0.11;
  });

  const entranceGlassGeometry = track(new THREE.ShapeGeometry(createArchShape(5.2, 1.65, 2.2)));
  const entranceTrimGeometry = createArchRingGeometry(track, 5.8, 5.2, 1.65, 2.2);
  addMesh(root, entranceTrimGeometry, whiteTrimMaterial, new THREE.Vector3(-6.35, 0, 7.45), false);
  addMesh(root, entranceGlassGeometry, darkGlassMaterial, new THREE.Vector3(-6.35, 0, 7.54), false);
  const doorMullionGeometry = track(new THREE.BoxGeometry(0.11, 4.0, 0.12));
  addMesh(root, doorMullionGeometry, windowFrameMaterial, new THREE.Vector3(-6.35, 3.0, 7.66), false);
  const doorwayStepGeometry = track(new THREE.BoxGeometry(6.9, 0.22, 0.7));
  for (let index = 0; index < 5; index += 1) {
    const y = 1.62 - index * 0.33;
    const z = 7.34 + index * 0.56;
    const step = addMesh(root, doorwayStepGeometry, stepMaterial, new THREE.Vector3(-6.35, y, z), false);
    step.scale.x = 1 - index * 0.035;
  }

  const acBodyGeometry = track(new THREE.BoxGeometry(0.9, 0.58, 0.34));
  const acFanGeometry = track(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16));
  const acGrilleGeometry = track(new THREE.TorusGeometry(0.2, 0.025, 6, 16));
  for (const [x, y] of [
    [-5.7, 6.25],
    [1.4, 9.45],
    [10.8, 9.45],
    [16.2, 12.65],
    [2.2, 15.62],
    [13.7, 15.62],
  ]) {
    addMesh(root, acBodyGeometry, whiteTrimMaterial, new THREE.Vector3(x, y, 7.52), false);
    const fan = addMesh(root, acFanGeometry, blackMaterial, new THREE.Vector3(x, y, 7.72), false);
    fan.rotation.x = Math.PI / 2;
    const grille = addMesh(root, acGrilleGeometry, blackMaterial, new THREE.Vector3(x, y, 7.77), false);
    grille.rotation.x = Math.PI / 2;
  }

  const rooftopBaseGeometry = track(new THREE.BoxGeometry(7.2, 0.46, 4.8));
  const rooftopRailGeometry = track(new THREE.BoxGeometry(0.12, 1.8, 0.12));
  const rooftopBeamGeometry = track(new THREE.BoxGeometry(7.0, 0.16, 0.14));
  addMesh(root, rooftopBaseGeometry, roofMaterial, new THREE.Vector3(-14.5, 18.08, 0), true);
  const towerColumnGeometry = track(new THREE.CylinderGeometry(0.16, 0.2, 1.8, 12));
  for (const x of [-17.2, -11.8]) {
    for (const z of [-1.5, 1.5]) {
      addMesh(root, towerColumnGeometry, whiteTrimMaterial, new THREE.Vector3(x, 19.02, z), false);
    }
  }
  addMesh(root, rooftopBeamGeometry, whiteTrimMaterial, new THREE.Vector3(-14.5, 19.88, 1.52), false);
  addMesh(root, rooftopBeamGeometry, whiteTrimMaterial, new THREE.Vector3(-14.5, 19.88, -1.52), false);
  for (const x of [-17.2, -11.8]) {
    addMesh(root, rooftopRailGeometry, whiteTrimMaterial, new THREE.Vector3(x, 19.02, 1.5), false);
    addMesh(root, rooftopRailGeometry, whiteTrimMaterial, new THREE.Vector3(x, 19.02, -1.5), false);
  }
  const domeGeometry = track(new THREE.SphereGeometry(1.55, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2));
  const dome = addMesh(root, domeGeometry, bluePanelMaterial, new THREE.Vector3(-14.5, 19.02, 0), false);
  dome.scale.set(1.12, 0.78, 0.92);
  const emblemGeometry = track(new THREE.CylinderGeometry(0.52, 0.52, 0.1, 24));
  const emblem = addMesh(root, emblemGeometry, brassMaterial, new THREE.Vector3(-14.5, 19.96, 2.03), false);
  emblem.rotation.x = Math.PI / 2;

  const sideWindowGeometry = track(new THREE.BoxGeometry(0.16, 1.86, 1.52));
  const sideFrameGeometry = track(new THREE.BoxGeometry(0.1, 2.18, 1.84));
  const sideWindowInstances = new THREE.InstancedMesh(sideWindowGeometry, darkGlassMaterial, 16);
  const sideFrameInstances = new THREE.InstancedMesh(sideFrameGeometry, windowFrameMaterial, 16);
  let sideIndex = 0;
  for (const y of [6.25, 9.45, 12.65, 15.62]) {
    for (const z of [-4.4, -0.8, 2.8, 5.0]) {
      sideWindowInstances.setMatrixAt(sideIndex, new THREE.Matrix4().makeTranslation(19.12, y, z));
      sideFrameInstances.setMatrixAt(sideIndex, new THREE.Matrix4().makeTranslation(19.08, y, z));
      sideIndex += 1;
    }
  }
  sideWindowInstances.instanceMatrix.needsUpdate = true;
  sideFrameInstances.instanceMatrix.needsUpdate = true;
  root.add(sideFrameInstances, sideWindowInstances);

  const sidePipeGeometry = track(new THREE.CylinderGeometry(0.055, 0.055, 10.8, 8));
  for (const z of [-5.7, 3.3]) {
    addMesh(root, sidePipeGeometry, blackMaterial, new THREE.Vector3(19.25, 9.2, z), false);
  }
  const roofEdgeGeometry = track(new THREE.BoxGeometry(38.5, 0.2, 0.24));
  addMesh(root, roofEdgeGeometry, greyStoneMaterial, new THREE.Vector3(0, 18.04, 6.98), false);
  addMesh(root, roofEdgeGeometry, greyStoneMaterial, new THREE.Vector3(0, 18.04, -6.98), false);

  return root;
}
