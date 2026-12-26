import * as THREE from 'three';

let cachedShadowTexture: THREE.CanvasTexture | null = null;

/**
 * Returns a cached 128x128 radial soft shadow gradient texture with a dark
 * ambient-occlusion core that fades smoothly to transparent edges.
 */
export function getSharedContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTexture) return cachedShadowTexture;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half - 2);
  gradient.addColorStop(0.0, 'rgba(6, 8, 14, 0.96)');
  gradient.addColorStop(0.28, 'rgba(6, 8, 14, 0.82)');
  gradient.addColorStop(0.55, 'rgba(8, 10, 18, 0.44)');
  gradient.addColorStop(0.8, 'rgba(10, 12, 20, 0.14)');
  gradient.addColorStop(1.0, 'rgba(10, 12, 20, 0.0)');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  cachedShadowTexture = texture;
  return texture;
}

/**
 * Creates a grounded soft ambient-occlusion contact shadow decal oriented flat
 * on the XZ plane without z-fighting.
 */
export function createContactShadow(
  radiusX: number,
  radiusZ: number,
  opacity = 0.58
): THREE.Mesh {
  const safeRadiusX = Math.max(0.05, radiusX);
  const safeRadiusZ = Math.max(0.05, radiusZ);

  const geometry = new THREE.PlaneGeometry(safeRadiusX * 2, safeRadiusZ * 2);
  const material = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTexture(),
    transparent: true,
    opacity: THREE.MathUtils.clamp(opacity, 0, 1),
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * Creates an elongated undercarriage contact shadow tailored to a vehicle's
 * width and length footprint.
 */
export function createVehicleContactShadow(width: number, length: number): THREE.Mesh {
  return createContactShadow(width * 0.62, length * 0.58, 0.64);
}
