import * as THREE from 'three';

type ResourceTracker = <T extends { dispose: () => void }>(item: T) => T;

interface MonumentMaterials {
  bronze: THREE.MeshStandardMaterial;
  bronzeDark: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  silver: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  greenMetal: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
}

/** Creates a two-tone sign texture for the service kiosk while keeping all text baked into one draw call. */
function createServiceSignTexture(track: ResourceTracker): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create service kiosk sign canvas');

  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, '#a32820');
  gradient.addColorStop(0.5, '#d54832');
  gradient.addColorStop(1, '#8e211d');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#f3d694';
  context.lineWidth = 8;
  context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  context.fillStyle = '#fff6d6';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 58px "Microsoft YaHei", sans-serif';
  context.fillText('新世纪广场 · 服务亭', canvas.width / 2, canvas.height / 2 + 4);

  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Creates a compact material palette matching the dark copper globe, silver supports, and red-roof kiosk. */
function createMonumentMaterials(track: ResourceTracker): MonumentMaterials {
  return {
    bronze: track(
      new THREE.MeshStandardMaterial({ color: 0x665546, roughness: 0.48, metalness: 0.7 })
    ),
    bronzeDark: track(
      new THREE.MeshStandardMaterial({ color: 0x332f2b, roughness: 0.5, metalness: 0.78 })
    ),
    stone: track(
      new THREE.MeshStandardMaterial({ color: 0xb8b4a7, roughness: 0.72, metalness: 0.04 })
    ),
    silver: track(
      new THREE.MeshStandardMaterial({ color: 0xb9c0c2, roughness: 0.3, metalness: 0.74 })
    ),
    red: track(
      new THREE.MeshStandardMaterial({ color: 0x9c3029, roughness: 0.62, metalness: 0.08 })
    ),
    wall: track(
      new THREE.MeshStandardMaterial({ color: 0xd8d5ca, roughness: 0.82, metalness: 0.02 })
    ),
    glass: track(
      new THREE.MeshStandardMaterial({
        color: 0x243641,
        roughness: 0.2,
        metalness: 0.35,
        transparent: true,
        opacity: 0.78,
      })
    ),
    greenMetal: track(
      new THREE.MeshStandardMaterial({ color: 0x17634c, roughness: 0.42, metalness: 0.56 })
    ),
    lamp: track(
      new THREE.MeshStandardMaterial({
        color: 0xf4d58a,
        emissive: new THREE.Color(0xffb52c),
        emissiveIntensity: 0.75,
        roughness: 0.28,
        metalness: 0.08,
      })
    ),
  };
}

/** Creates the faceted globe geometry and assigns restrained dark-copper variation per triangular panel. */
function createFacetedGlobe(track: ResourceTracker, materials: MonumentMaterials): THREE.Group {
  const globeGroup = new THREE.Group();
  const indexed = new THREE.IcosahedronGeometry(3.65, 3);
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.clearGroups();

  const facetMaterials = [
    materials.bronzeDark,
    materials.bronze,
    track(new THREE.MeshStandardMaterial({ color: 0x79634f, roughness: 0.46, metalness: 0.68 })),
    track(new THREE.MeshStandardMaterial({ color: 0x4b4a43, roughness: 0.52, metalness: 0.64 })),
    track(new THREE.MeshStandardMaterial({ color: 0x89735b, roughness: 0.5, metalness: 0.66 })),
  ];
  const triangleCount = geometry.getAttribute('position').count / 3;
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    geometry.addGroup(triangle * 3, 3, (triangle * 7 + 3) % facetMaterials.length);
  }
  const globe = new THREE.Mesh(track(geometry), facetMaterials);
  globe.castShadow = true;
  globe.receiveShadow = true;
  globe.position.y = 7.35;
  globeGroup.add(globe);

  const edgeGeometry = track(new THREE.EdgesGeometry(geometry, 1));
  const edgeMaterial = track(
    new THREE.LineBasicMaterial({ color: 0x241f1d, transparent: true, opacity: 0.68 })
  );
  const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
  edges.position.copy(globe.position);
  globeGroup.add(edges);
  return globeGroup;
}

/** Creates one gently arcing silver support tube from the pedestal up into a globe side socket. */
function createSupportArc(track: ResourceTracker, side: number, depth: number, material: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 2.95, 1.08, depth),
    new THREE.Vector3(side * 2.88, 2.12, depth * 0.94),
    new THREE.Vector3(side * 2.12, 3.78, depth * 0.72),
    new THREE.Vector3(side * 1.42, 5.02, depth * 0.43),
    new THREE.Vector3(side * 1.18, 5.65, depth * 0.2),
  ]);
  const geometry = track(new THREE.TubeGeometry(curve, 20, 0.135, 7, false));
  const support = new THREE.Mesh(geometry, material);
  support.castShadow = true;
  support.receiveShadow = true;
  return support;
}

/** Builds the stepped stone-and-copper pedestal below the globe and leaves room for the kiosk sightline. */
function createGlobePedestal(track: ResourceTracker, materials: MonumentMaterials): THREE.Group {
  const pedestal = new THREE.Group();
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(5.0, 5.15, 0.42, 64)), materials.stone);
  base.position.y = 0.21;
  base.receiveShadow = true;
  pedestal.add(base);

  const lowerTrim = new THREE.Mesh(track(new THREE.TorusGeometry(4.48, 0.11, 8, 64)), materials.bronzeDark);
  lowerTrim.position.y = 0.48;
  pedestal.add(lowerTrim);
  const step = new THREE.Mesh(track(new THREE.CylinderGeometry(4.35, 4.48, 0.36, 64)), materials.stone);
  step.position.y = 0.62;
  step.receiveShadow = true;
  pedestal.add(step);
  const upperTrim = new THREE.Mesh(track(new THREE.TorusGeometry(3.82, 0.085, 8, 64)), materials.silver);
  upperTrim.position.y = 0.83;
  pedestal.add(upperTrim);
  const collar = new THREE.Mesh(track(new THREE.CylinderGeometry(3.48, 3.7, 0.28, 64)), materials.bronze);
  collar.position.y = 0.94;
  collar.receiveShadow = true;
  pedestal.add(collar);
  return pedestal;
}

/** Creates the low red-roof service kiosk positioned at the requested positive-X frontage. */
function createServiceKiosk(track: ResourceTracker, materials: MonumentMaterials, signTexture: THREE.CanvasTexture): THREE.Group {
  const kiosk = new THREE.Group();
  const kioskX = 16;
  const kioskZ = -9;
  const body = new THREE.Mesh(track(new THREE.BoxGeometry(9, 3.1, 6)), materials.wall);
  body.position.set(kioskX, 1.75, kioskZ);
  body.castShadow = true;
  body.receiveShadow = true;
  kiosk.add(body);

  const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(9.35, 0.3, 6.35)), materials.stone);
  plinth.position.set(kioskX, 0.18, kioskZ);
  plinth.receiveShadow = true;
  kiosk.add(plinth);

  const roof = new THREE.Mesh(track(new THREE.BoxGeometry(9.65, 0.44, 6.62)), materials.red);
  roof.position.set(kioskX, 3.63, kioskZ);
  roof.castShadow = true;
  kiosk.add(roof);
  const roofCap = new THREE.Mesh(track(new THREE.BoxGeometry(9.35, 0.16, 6.3)), materials.bronzeDark);
  roofCap.position.set(kioskX, 3.91, kioskZ);
  kiosk.add(roofCap);

  const frontX = kioskX + 4.56;
  for (const z of [kioskZ - 2.42, kioskZ + 2.42]) {
    const pillar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.23, 3.12, 10)), materials.stone);
    pillar.position.set(frontX, 1.82, z);
    pillar.castShadow = true;
    kiosk.add(pillar);
  }

  for (const z of [kioskZ - 1.55, kioskZ + 1.55]) {
    const window = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 1.55, 1.28)), materials.glass);
    window.position.set(frontX + 0.04, 2.02, z);
    kiosk.add(window);
  }

  const sign = new THREE.Mesh(
    track(new THREE.PlaneGeometry(5.7, 0.78)),
    track(
      new THREE.MeshStandardMaterial({
        map: signTexture,
        emissiveMap: signTexture,
        emissive: new THREE.Color(0x4c120d),
        emissiveIntensity: 0.3,
        roughness: 0.45,
      })
    )
  );
  sign.rotation.y = Math.PI / 2;
  sign.position.set(frontX + 0.08, 3.25, kioskZ);
  kiosk.add(sign);
  return kiosk;
}

/** Creates the green twin-row spherical lamp tower beside the kiosk and varies tiers for a lively silhouette. */
function createLampTower(track: ResourceTracker, materials: MonumentMaterials): THREE.Group {
  const tower = new THREE.Group();
  const centerX = 20;
  const centerZ = -3;
  const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.28, 8.15, 12)), materials.greenMetal);
  pole.position.set(centerX, 4.18, centerZ);
  pole.castShadow = true;
  tower.add(pole);

  const sphereGeometry = track(new THREE.SphereGeometry(0.19, 10, 8));
  const armGeometry = track(new THREE.BoxGeometry(0.12, 0.1, 4.9));
  const tiers = [2.05, 3.45, 4.85, 6.25, 7.45];
  for (let tierIndex = 0; tierIndex < tiers.length; tierIndex++) {
    const y = tiers[tierIndex];
    for (const rowX of [centerX - 0.44, centerX + 0.44]) {
      const arm = new THREE.Mesh(armGeometry, materials.greenMetal);
      arm.position.set(rowX, y, centerZ);
      arm.castShadow = true;
      tower.add(arm);
      for (let bulbIndex = 0; bulbIndex < 5; bulbIndex++) {
        const z = centerZ - 2.0 + bulbIndex * 1.0;
        const bulb = new THREE.Mesh(sphereGeometry, materials.lamp);
        bulb.position.set(rowX, y + 0.08 * Math.sin((tierIndex + bulbIndex) * 1.7), z);
        bulb.castShadow = true;
        tower.add(bulb);
      }
    }
  }

  const crown = new THREE.Mesh(track(new THREE.SphereGeometry(0.31, 12, 8)), materials.lamp);
  crown.position.set(centerX, 8.38, centerZ);
  crown.castShadow = true;
  tower.add(crown);
  return tower;
}

/** Assembles the high-fidelity New Century Plaza globe, supports, service kiosk, and lamp tower at a ground origin. */
export function createPlazaMonument(track: ResourceTracker): THREE.Group {
  const monument = new THREE.Group();
  monument.name = 'new-century-plaza-monument';
  const signTexture = createServiceSignTexture(track);
  const materials = createMonumentMaterials(track);

  monument.add(createGlobePedestal(track, materials));
  const globe = createFacetedGlobe(track, materials);
  monument.add(globe);
  for (const depth of [-0.52, 0.52]) {
    monument.add(createSupportArc(track, -1, depth, materials.silver));
    monument.add(createSupportArc(track, 1, depth, materials.silver));
  }
  monument.add(createServiceKiosk(track, materials, signTexture));
  monument.add(createLampTower(track, materials));
  monument.updateMatrixWorld(true);
  return monument;
}
