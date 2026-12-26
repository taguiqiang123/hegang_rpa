import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { BuildingCatalogEntry, BuildingModelKey, VehicleSpecEntry } from './types';

export interface LoadedAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface RoadTextureMaps {
  asphaltDiffuse: THREE.Texture;
  asphaltNormal: THREE.Texture;
  asphaltRough: THREE.Texture;
  sidewalkDiffuse: THREE.Texture;
  sidewalkNormal: THREE.Texture;
  sidewalkRough: THREE.Texture;
}

const BUILDING_KEYS: BuildingModelKey[] = [
  'bld_hg_bank',
  'bld_hg_hospital',
  'bld_hg_blue_hotel',
  'bld_hg_curtain',
  'bld_hg_cupola',
  'bld_hg_shop_row',
  'bld_hg_old_brick',
  'bld_hg_heating',
];

/**
 * Strips horizontal XZ root motion from Hips.position so AnimationMixer drives in-place cycles
 * while Rapier KinematicCharacterController drives real world translation.
 */
function toInPlaceClip(clip: THREE.AnimationClip, rename: string): THREE.AnimationClip {
  const cloned = clip.clone();
  cloned.name = rename;
  for (const track of cloned.tracks) {
    if (track.name === 'Hips.position' || track.name.endsWith('.Hips.position')) {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0;
        vals[i + 2] = 0;
      }
    }
  }
  return cloned;
}

export class GameAssets {
  public player!: LoadedAsset;
  public pedestrians: Array<{ asset: LoadedAsset; isFemale: boolean }> = [];
  public maleClips!: { idle: THREE.AnimationClip; walk: THREE.AnimationClip; run: THREE.AnimationClip };
  public femaleClips!: { idle: THREE.AnimationClip; walk: THREE.AnimationClip };

  public buildings = {} as Record<BuildingModelKey, LoadedAsset>;
  public buildingCatalog = {} as Record<BuildingModelKey, BuildingCatalogEntry>;
  public vehicleCatalog = {} as Record<string, VehicleSpecEntry>;

  public wheel!: LoadedAsset;
  public wheelSuv!: LoadedAsset;
  public wheelE30!: LoadedAsset;
  public taxi!: LoadedAsset;
  public van!: LoadedAsset;
  public trafficSedan!: LoadedAsset;
  public trafficModern!: LoadedAsset;
  public firTree!: LoadedAsset;
  public birchTree!: LoadedAsset;
  public plazaMonument!: LoadedAsset;
  public guardrail!: LoadedAsset;
  public streetlamp!: LoadedAsset;
  public busStop!: LoadedAsset;
  public bench!: LoadedAsset;
  public trashcan!: LoadedAsset;
  public pbrMaps!: RoadTextureMaps;

  private cache: GLTF[] = [];

  /** 根据实际模型和材质的加载数报告进度，内嵌 GLB 资源仍由同一管理器计数。 */
  async loadAll(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_url, loaded, total) => onProgress?.(loaded, total);
    const loader = new GLTFLoader(manager);
    const texLoader = new THREE.TextureLoader(manager);

    /** 为实体和可复用的静态模型配置投影。 */
    const loadOne = async (url: string): Promise<LoadedAsset> => {
      const gltf = await loader.loadAsync(url);
      this.cache.push(gltf);
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      return { scene: gltf.scene, animations: gltf.animations };
    };

    /** 颜色图走 sRGB，粗糙度和法线保留线性数据。 */
    const loadTex = async (url: string, repX: number, repY: number, isColor: boolean): Promise<THREE.Texture> => {
      const tex = await texLoader.loadAsync(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repX, repY);
      tex.anisotropy = 8;
      if (isColor) {
        tex.colorSpace = THREE.SRGBColorSpace;
      }
      return tex;
    };

    const catalogPromise = fetch('/models/buildings_catalog.json').then(
      (r) => r.json() as Promise<Record<BuildingModelKey, BuildingCatalogEntry>>
    );
    const vehicleCatalogPromise = fetch('/models/vehicles_catalog.json').then(
      (r) => r.json() as Promise<Record<string, VehicleSpecEntry>>
    );

    const [
      catalog,
      vehicleCatalog,
      player,
      ped1,
      ped2,
      ped3,
      ped4,
      animMIdle,
      animMWalk,
      animMRun,
      animFIdle,
      animFWalk,
      wheel,
      wheelSuv,
      wheelE30,
      taxi,
      van,
      trafficSedan,
      trafficModern,
      firTree,
      birchTree,
      plazaMonument,
      guardrail,
      streetlamp,
      busStop,
      bench,
      trashcan,
      asphaltDiffuse,
      asphaltNormal,
      asphaltRough,
      sidewalkDiffuse,
      sidewalkNormal,
      sidewalkRough,
      ...loadedBuildings
    ] = await Promise.all([
      catalogPromise,
      vehicleCatalogPromise,
      loadOne('/models/player.glb'),
      loadOne('/models/ped_1.glb'),
      loadOne('/models/ped_2.glb'),
      loadOne('/models/ped_3.glb'),
      loadOne('/models/ped_4.glb'),
      loadOne('/models/anim_m_idle.glb'),
      loadOne('/models/anim_m_walk.glb'),
      loadOne('/models/anim_m_run.glb'),
      loadOne('/models/anim_f_idle.glb'),
      loadOne('/models/anim_f_walk.glb'),
      loadOne('/models/wheel.glb'),
      loadOne('/models/wheel_suv.glb'),
      loadOne('/models/wheel_e30.glb'),
      loadOne('/models/taxi.glb'),
      loadOne('/models/van.glb'),
      loadOne('/models/traffic_sedan.glb'),
      loadOne('/models/traffic_modern.glb'),
      loadOne('/models/fir_tree.glb'),
      loadOne('/models/birch_tree.glb'),
      loadOne('/models/plaza_monument.glb'),
      loadOne('/models/guardrail.glb'),
      loadOne('/models/streetlamp.glb'),
      loadOne('/models/bus_stop.glb'),
      loadOne('/models/bench.glb'),
      loadOne('/models/trashcan.glb'),
      loadTex('/textures/asphalt_snow/Diffuse.jpg', 1, 1, true),
      loadTex('/textures/asphalt_snow/nor_gl.jpg', 1, 1, false),
      loadTex('/textures/asphalt_snow/Rough.jpg', 1, 1, false),
      loadTex('/textures/sidewalk/Diffuse.jpg', 2, 2, true),
      loadTex('/textures/sidewalk/nor_gl.jpg', 2, 2, false),
      loadTex('/textures/sidewalk/Rough.jpg', 2, 2, false),
      ...BUILDING_KEYS.map((k) => loadOne(`/models/${k}.glb`)),
    ]);

    this.buildingCatalog = catalog;
    this.vehicleCatalog = vehicleCatalog;
    BUILDING_KEYS.forEach((k, idx) => {
      this.buildings[k] = loadedBuildings[idx];
    });

    this.player = player;
    this.pedestrians = [
      { asset: ped1, isFemale: false },
      { asset: ped2, isFemale: true },
      { asset: ped3, isFemale: false },
      { asset: ped4, isFemale: true },
    ];

    this.maleClips = {
      idle: toInPlaceClip(animMIdle.animations[0], 'Idle'),
      walk: toInPlaceClip(animMWalk.animations[0], 'Walk'),
      run: toInPlaceClip(animMRun.animations[0], 'Run'),
    };
    this.femaleClips = {
      idle: toInPlaceClip(animFIdle.animations[0], 'Idle'),
      walk: toInPlaceClip(animFWalk.animations[0], 'Walk'),
    };

    this.wheel = wheel;
    this.wheelSuv = wheelSuv;
    this.wheelE30 = wheelE30;
    this.taxi = taxi;
    this.van = van;
    this.trafficSedan = trafficSedan;
    this.trafficModern = trafficModern;
    this.firTree = firTree;
    this.birchTree = birchTree;
    this.plazaMonument = plazaMonument;
    this.guardrail = guardrail;
    this.streetlamp = streetlamp;
    this.busStop = busStop;
    this.bench = bench;
    this.trashcan = trashcan;

    this.pbrMaps = {
      asphaltDiffuse,
      asphaltNormal,
      asphaltRough,
      sidewalkDiffuse,
      sidewalkNormal,
      sidewalkRough,
    };
  }

  /** 每名行人使用独立骨架，避免动画相互覆盖。 */
  cloneSkinned(asset: LoadedAsset): THREE.Group {
    const cloned = SkeletonUtils.clone(asset.scene) as THREE.Group;
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return cloned;
  }

  /** 静态物件复用网格和材质，仅复制变换层级。 */
  cloneStatic(asset: LoadedAsset): THREE.Group {
    const cloned = asset.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return cloned;
  }
}
