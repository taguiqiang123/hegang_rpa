import * as THREE from 'three';

/** Creates a procedural canvas texture for the blue rooftop insurance sign. */
function createInsuranceSignTexture(track: <T extends { dispose: () => void }>(item: T) => T): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#1165ab');
  gradient.addColorStop(1, '#07366d');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#d9efff';
  context.lineWidth = 10;
  context.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  context.fillStyle = '#f5fbff';
  context.font = 'bold 118px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = 'rgba(0, 20, 70, 0.55)';
  context.shadowBlur = 12;
  context.fillText('新华保险', canvas.width / 2, canvas.height / 2 + 4);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Creates one shared instanced box layer from world-space transforms. */
function addInstancedBoxes(
  group: THREE.Group,
  geometry: THREE.BoxGeometry,
  material: THREE.Material,
  transforms: THREE.Matrix4[],
  name: string
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  transforms.forEach((transform, index) => mesh.setMatrixAt(index, transform));
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return mesh;
}

/** Builds the high-detail gray and red corner block seen along west Jiefang Road. */
export function createCornerBlock(
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hegang-corner-block';

  /** Composes a translation, rotation, and scale for repeated facade parts. */
  const transformAt = (
    x: number,
    y: number,
    z: number,
    scaleX = 1,
    scaleY = 1,
    scaleZ = 1,
    rotationY = 0
  ): THREE.Matrix4 => {
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      rotation,
      new THREE.Vector3(scaleX, scaleY, scaleZ)
    );
  };

  /** Creates a shared physically based material for the facade layers. */
  const standardMaterial = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial =>
    track(new THREE.MeshStandardMaterial({ color, roughness, metalness }));

  const stoneMaterial = standardMaterial(0x5b626b, 0.84);
  const stoneLightMaterial = standardMaterial(0xa6abb0, 0.76);
  const columnMaterial = standardMaterial(0xd9dbda, 0.62);
  const redSpandrelMaterial = standardMaterial(0x923c43, 0.66);
  const redAccentMaterial = standardMaterial(0xb34a4c, 0.58);
  const windowMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x3d6877,
      emissive: new THREE.Color(0x102b36),
      emissiveIntensity: 0.22,
      roughness: 0.2,
      metalness: 0.24,
    })
  );
  const windowHighlightMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x89b5bc,
      emissive: new THREE.Color(0x173842),
      emissiveIntensity: 0.14,
      roughness: 0.25,
      metalness: 0.18,
    })
  );
  const frameMaterial = standardMaterial(0x343b42, 0.62, 0.18);
  const shopGlassMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x173943,
      emissive: new THREE.Color(0x08161b),
      emissiveIntensity: 0.2,
      roughness: 0.18,
      metalness: 0.34,
    })
  );
  const shopRedMaterial = standardMaterial(0xa7333f, 0.55);
  const shopGoldMaterial = standardMaterial(0xd7a944, 0.48, 0.2);
  const signBlueMaterial = standardMaterial(0x0d4f9b, 0.42, 0.1);
  const roofMetalMaterial = standardMaterial(0x2c333b, 0.48, 0.45);

  const bodyGeometry = track(new THREE.BoxGeometry(36, 20, 52));
  const body = new THREE.Mesh(bodyGeometry, stoneMaterial);
  body.position.set(0, 10, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const capGeometry = track(new THREE.BoxGeometry(36.34, 0.36, 52.34));
  const roofCap = new THREE.Mesh(capGeometry, stoneLightMaterial);
  roofCap.position.set(0, 19.78, 0);
  roofCap.castShadow = true;
  roofCap.receiveShadow = true;
  group.add(roofCap);

  const baseGeometry = track(new THREE.BoxGeometry(36.28, 0.42, 52.28));
  const baseBand = new THREE.Mesh(baseGeometry, frameMaterial);
  baseBand.position.set(0, 0.23, 0);
  baseBand.castShadow = true;
  baseBand.receiveShadow = true;
  group.add(baseBand);

  const frontRedPanelGeometry = track(new THREE.BoxGeometry(3.72, 2.56, 0.16));
  const frontGlassGeometry = track(new THREE.BoxGeometry(1.36, 1.64, 0.2));
  const frontFrameGeometry = track(new THREE.BoxGeometry(0.11, 2.3, 0.25));
  const frontHorizontalFrameGeometry = track(new THREE.BoxGeometry(3.44, 0.11, 0.25));
  const frontRedPanels: THREE.Matrix4[] = [];
  const frontGlass: THREE.Matrix4[] = [];
  const frontFrames: THREE.Matrix4[] = [];
  const frontHorizontalFrames: THREE.Matrix4[] = [];
  const frontWindowX = Array.from({ length: 8 }, (_, index) => -15.75 + index * 4.5);
  const floorCenters = [3.35, 6.7, 10.05, 13.4, 16.75];
  for (const y of floorCenters) {
    for (const x of frontWindowX) {
      frontRedPanels.push(transformAt(x, y, 26.12));
      frontGlass.push(transformAt(x - 0.77, y + 0.02, 26.23));
      frontGlass.push(transformAt(x + 0.77, y + 0.02, 26.23));
      frontFrames.push(transformAt(x - 1.63, y, 26.28));
      frontFrames.push(transformAt(x, y, 26.28));
      frontFrames.push(transformAt(x + 1.63, y, 26.28));
      frontHorizontalFrames.push(transformAt(x, y - 1.1, 26.29, 1, 1, 1));
    }
  }
  addInstancedBoxes(group, frontRedPanelGeometry, redSpandrelMaterial, frontRedPanels, 'corner-front-red-spandrels');
  addInstancedBoxes(group, frontGlassGeometry, windowMaterial, frontGlass, 'corner-front-glass');
  addInstancedBoxes(group, frontFrameGeometry, frameMaterial, frontFrames, 'corner-front-window-frames');
  addInstancedBoxes(
    group,
    frontHorizontalFrameGeometry,
    columnMaterial,
    frontHorizontalFrames,
    'corner-front-horizontal-frames'
  );

  const frontColumnGeometry = track(new THREE.BoxGeometry(0.34, 19.0, 0.32));
  const frontColumns: THREE.Matrix4[] = [];
  for (const x of [-17.15, -12.15, -7.65, -3.15, 1.35, 5.85, 10.35, 14.85, 17.15]) {
    frontColumns.push(transformAt(x, 10.0, 26.4));
  }
  addInstancedBoxes(group, frontColumnGeometry, columnMaterial, frontColumns, 'corner-front-vertical-columns');

  const sideRedPanelGeometry = track(new THREE.BoxGeometry(0.16, 2.56, 3.42));
  const sideGlassGeometry = track(new THREE.BoxGeometry(0.2, 1.64, 1.22));
  const sideFrameGeometry = track(new THREE.BoxGeometry(0.25, 2.3, 0.11));
  const sideRedPanels: THREE.Matrix4[] = [];
  const sideGlass: THREE.Matrix4[] = [];
  const sideFrames: THREE.Matrix4[] = [];
  const sideRedZ = [11.7, 15.8, 19.9, 24.0];
  for (const y of floorCenters) {
    for (const z of sideRedZ) {
      sideRedPanels.push(transformAt(-18.12, y, z));
      sideGlass.push(transformAt(-18.23, y + 0.02, z - 0.72));
      sideGlass.push(transformAt(-18.23, y + 0.02, z + 0.72));
      sideFrames.push(transformAt(-18.28, y, z - 1.52));
      sideFrames.push(transformAt(-18.28, y, z));
      sideFrames.push(transformAt(-18.28, y, z + 1.52));
    }
  }
  addInstancedBoxes(group, sideRedPanelGeometry, redAccentMaterial, sideRedPanels, 'corner-side-red-spandrels');
  addInstancedBoxes(group, sideGlassGeometry, windowHighlightMaterial, sideGlass, 'corner-side-red-glass');
  addInstancedBoxes(group, sideFrameGeometry, frameMaterial, sideFrames, 'corner-side-red-frames');

  const sideWhiteSurroundGeometry = track(new THREE.BoxGeometry(0.16, 2.96, 1.78));
  const sideWhiteGlassGeometry = track(new THREE.BoxGeometry(0.2, 2.26, 1.12));
  const sideWhiteFrameGeometry = track(new THREE.BoxGeometry(0.24, 2.72, 0.11));
  const sideWhiteSurrounds: THREE.Matrix4[] = [];
  const sideWhiteGlass: THREE.Matrix4[] = [];
  const sideWhiteFrames: THREE.Matrix4[] = [];
  const rearSideZ = Array.from({ length: 8 }, (_, index) => -21.4 + index * 4.15);
  for (const y of floorCenters) {
    for (const z of rearSideZ) {
      sideWhiteSurrounds.push(transformAt(-18.11, y, z));
      sideWhiteGlass.push(transformAt(-18.23, y, z));
      sideWhiteFrames.push(transformAt(-18.29, y, z - 0.78));
      sideWhiteFrames.push(transformAt(-18.29, y, z + 0.78));
    }
  }
  addInstancedBoxes(group, sideWhiteSurroundGeometry, columnMaterial, sideWhiteSurrounds, 'corner-side-white-window-surrounds');
  addInstancedBoxes(group, sideWhiteGlassGeometry, windowMaterial, sideWhiteGlass, 'corner-side-white-glass');
  addInstancedBoxes(group, sideWhiteFrameGeometry, frameMaterial, sideWhiteFrames, 'corner-side-white-window-frames');

  const sideColumnGeometry = track(new THREE.BoxGeometry(0.34, 19.0, 0.32));
  const sideColumns: THREE.Matrix4[] = [];
  for (const z of [-25.5, -17.2, -8.9, -0.6, 7.7, 16.0, 24.3]) {
    sideColumns.push(transformAt(-18.38, 10.0, z));
  }
  addInstancedBoxes(group, sideColumnGeometry, columnMaterial, sideColumns, 'corner-side-vertical-columns');

  const beltGeometry = track(new THREE.BoxGeometry(36.2, 0.22, 0.32));
  const beltTransforms = floorCenters.slice(0, 4).map((y) => transformAt(0, y - 1.48, 26.35));
  addInstancedBoxes(group, beltGeometry, columnMaterial, beltTransforms, 'corner-front-floor-bands');

  const sideShopGlassGeometry = track(new THREE.BoxGeometry(0.18, 3.2, 3.7));
  const frontShopGlassGeometry = track(new THREE.BoxGeometry(5.0, 3.2, 0.18));
  const shopDividerGeometry = track(new THREE.BoxGeometry(0.18, 3.25, 0.3));
  const sideShopGlass: THREE.Matrix4[] = [];
  const frontShopGlass: THREE.Matrix4[] = [];
  const shopDividers: THREE.Matrix4[] = [];
  for (const x of [-15, -9, -3, 3, 9, 15]) {
    frontShopGlass.push(transformAt(x, 2.0, 26.3));
    shopDividers.push(transformAt(x - 2.5, 2.0, 26.43));
  }
  for (const z of [11.6, 16.2, 20.8, 25.0]) {
    sideShopGlass.push(transformAt(-18.25, 2.0, z));
  }
  addInstancedBoxes(group, frontShopGlassGeometry, shopGlassMaterial, frontShopGlass, 'corner-front-shop-glass');
  addInstancedBoxes(group, sideShopGlassGeometry, shopGlassMaterial, sideShopGlass, 'corner-side-shop-glass');
  addInstancedBoxes(group, shopDividerGeometry, frameMaterial, shopDividers, 'corner-shop-dividers');

  const shopSignGeometry = track(new THREE.BoxGeometry(5.0, 0.72, 0.2));
  const shopSigns: THREE.Matrix4[] = [];
  for (const [index, x] of [-15, -9, -3, 3, 9, 15].entries()) {
    shopSigns.push(transformAt(x, 4.05, 26.42));
    const signColor = index % 2 === 0 ? shopRedMaterial : shopGoldMaterial;
    addInstancedBoxes(group, shopSignGeometry, signColor, [shopSigns[index]], `corner-shop-sign-${index}`);
  }
  const canopyGeometry = track(new THREE.BoxGeometry(35.6, 0.18, 1.0));
  const canopy = new THREE.Mesh(canopyGeometry, shopGoldMaterial);
  canopy.position.set(0, 4.55, 26.72);
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  group.add(canopy);

  const signTexture = createInsuranceSignTexture(track);
  const signPlaneGeometry = track(new THREE.PlaneGeometry(10.8, 3.15));
  const signPlaneMaterial = track(
    new THREE.MeshStandardMaterial({
      map: signTexture,
      emissiveMap: signTexture,
      emissive: new THREE.Color(0x356da6),
      emissiveIntensity: 0.18,
      roughness: 0.38,
      metalness: 0.12,
      side: THREE.DoubleSide,
    })
  );
  const roofSign = new THREE.Mesh(signPlaneGeometry, signPlaneMaterial);
  roofSign.position.set(-18.46, 22.0, 17.8);
  roofSign.rotation.y = -Math.PI / 2;
  roofSign.castShadow = true;
  roofSign.receiveShadow = true;
  group.add(roofSign);

  const signBackingGeometry = track(new THREE.BoxGeometry(0.34, 3.42, 11.08));
  const signBacking = new THREE.Mesh(signBackingGeometry, signBlueMaterial);
  signBacking.position.set(-18.31, 22.0, 17.8);
  signBacking.castShadow = true;
  signBacking.receiveShadow = true;
  group.add(signBacking);

  const signPostGeometry = track(new THREE.BoxGeometry(0.3, 2.25, 0.3));
  const signPosts: THREE.Matrix4[] = [
    transformAt(-18.26, 20.55, 13.3),
    transformAt(-18.26, 20.55, 22.3),
  ];
  addInstancedBoxes(group, signPostGeometry, roofMetalMaterial, signPosts, 'corner-insurance-sign-posts');

  const signBraceGeometry = track(new THREE.BoxGeometry(0.22, 0.22, 9.1));
  const signBrace = new THREE.Mesh(signBraceGeometry, roofMetalMaterial);
  signBrace.position.set(-18.24, 20.0, 17.8);
  signBrace.rotation.x = THREE.MathUtils.degToRad(-8);
  signBrace.castShadow = true;
  signBrace.receiveShadow = true;
  group.add(signBrace);

  const sideRearCanopyGeometry = track(new THREE.BoxGeometry(0.82, 0.18, 34.5));
  const sideRearCanopy = new THREE.Mesh(sideRearCanopyGeometry, stoneLightMaterial);
  sideRearCanopy.position.set(-18.53, 4.45, -8.0);
  sideRearCanopy.castShadow = true;
  sideRearCanopy.receiveShadow = true;
  group.add(sideRearCanopy);

  const roofRailGeometry = track(new THREE.BoxGeometry(0.16, 0.75, 52));
  const roofRail = new THREE.Mesh(roofRailGeometry, roofMetalMaterial);
  roofRail.position.set(-17.4, 20.28, 0);
  roofRail.castShadow = true;
  roofRail.receiveShadow = true;
  group.add(roofRail);

  return group;
}

