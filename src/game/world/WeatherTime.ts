import * as THREE from 'three';
import type { CityNightControls } from './CityBuilder';
import { createCitySky } from './CitySky';

/** 不同时间段的雾色与天空共用，避免地平线出现色带。 */
const colors = {
  horizon: [0x1e344e, 0xd5e7e7, 0xffc08a],
  zenith: [0x050e22, 0x2674b8, 0x3d638e],
  cloud: [0x24314b, 0xfffcf3, 0xffb676],
  glow: [0x000000, 0xfff3bd, 0xff9950],
  sun: [0xacc9ff, 0xfff0d9, 0xffac65],
  sky: [0x899ecd, 0xc8e2ff, 0xc7cdea],
  ground: [0x626a83, 0xb5aa98, 0xbb8c75],
};
const palette = Object.fromEntries(Object.entries(colors).map(([name, stops]) =>
  [name, stops.map((value) => new THREE.Color(value))]
)) as Record<keyof typeof colors, THREE.Color[]>;

/** 统一管理天空、雾、建筑灯光与车辆反射。 */
export class WeatherTimeSystem {
  public timeHours = 16.75;
  public autoAdvance = true;
  private sunLight = new THREE.DirectionalLight();
  private hemiLight = new THREE.HemisphereLight();
  private fog = new THREE.FogExp2(0xd5e7e7);
  private sky = createCitySky();
  private skyScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private currentEnvTarget: THREE.WebGLRenderTarget | null = null;
  private lastEnvUpdateHours = -999;
  private sunVec = new THREE.Vector3();
  private lastDaylight = 0.7;
  private lastDt = 0.016;

  /** 反射场景只含天空，复用材质和几何体，避免生成一份额外的云图。 */
  constructor(
    private scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private nightControls: CityNightControls
  ) {
    scene.add(this.sky, this.hemiLight, this.sunLight, this.sunLight.target);
    this.skyScene.add(this.sky.clone());
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sunLight.castShadow = true;
    const shadow = this.sunLight.shadow;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, { left: -54, right: 54, top: 54, bottom: -54, near: 2, far: 190 });
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -0.0001;
    shadow.normalBias = 0.012;
    this.scene.fog = this.fog;
    this.applyLighting(0, 0);
  }

  /** 预设与界面分段一致，夜间依次回到晨间。 */
  cyclePreset(): string {
    const h = this.timeHours;
    this.timeHours = h < 5.5 || h >= 19.5 ? 7.2 : h < 9 ? 13.5 : h < 16.5 ? 17.15 : 22;
    const target = this.sunLight.target.position;
    this.applyLighting(target.x, target.z);
    return this.getTimeLabel();
  }

  /** 返回当前时钟对应的菜单名称。 */
  getTimeLabel(): string {
    const h = this.timeHours;
    if (h >= 5.5 && h < 9) return '晴朗清晨';
    if (h >= 9 && h < 16.5) return '夏日白昼';
    if (h >= 16.5 && h < 19.5) return '东北黄昏';
    return '霓虹长夜';
  }

  /** 日落前提前点亮车灯。 */
  isNight(): boolean {
    return this.timeHours < 6.5 || this.timeHours >= 18.2;
  }

  /** 返回当前日光强度 (0 夜晚 ~ 1 正午) 及夜晚因子。 */
  getDaylight(): number {
    return this.lastDaylight;
  }

  getNightFactor(): number {
    return 1 - this.lastDaylight;
  }

  /** 每 520 秒走完一天，影子跟随玩家移动。 */
  update(dt: number, focusX: number, focusZ: number): void {
    this.lastDt = dt;
    if (this.autoAdvance) this.timeHours = (this.timeHours + dt * (24 / 520)) % 24;
    this.applyLighting(focusX, focusZ);
  }

  /** 日光按太阳高度平滑衰减，暖色只在日出和日落附近叠加。 */
  private applyLighting(x: number, z: number): void {
    const h = this.timeHours;
    const offset = Math.abs(h - 12.2);
    const daylight = 1 - THREE.MathUtils.smoothstep(offset, 5, 7.25);
    const warm = THREE.MathUtils.smoothstep(offset, 2.5, 5.3) * daylight;
    const elevation = THREE.MathUtils.degToRad(57 * Math.cos((h - 12.2) * Math.PI / 12.4));
    const azimuth = THREE.MathUtils.degToRad(163 + (h - 12) * 13.5);
    this.sunVec.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    const u = this.sky.material.uniforms;
    u.sun.value.copy(this.sunVec);
    u.daylight.value = daylight;
    u.drift.value = h * 0.002;
    this.mixLight(u.zenith.value, 'zenith', daylight, warm);
    this.mixLight(u.horizon.value, 'horizon', daylight, warm);
    this.mixLight(u.cloud.value, 'cloud', daylight, warm);
    this.mixLight(u.glow.value, 'glow', daylight, warm);
    this.fog.color.copy(u.horizon.value);
    this.fog.density = 0.0046 + (1 - daylight) * 0.0018;

    this.sunLight.target.position.set(x, 0, z);
    this.sunLight.position.copy(this.sunVec);
    this.sunLight.position.y = Math.max(0.25, this.sunVec.y);
    this.sunLight.position.setLength(86).add(this.sunLight.target.position);
    this.sunLight.intensity = 0.74 + daylight * 2.59;
    this.mixLight(this.sunLight.color, 'sun', daylight, warm);
    this.hemiLight.intensity = 1.12 - daylight * 0.04;
    this.mixLight(this.hemiLight.color, 'sky', daylight, warm);
    this.mixLight(this.hemiLight.groundColor, 'ground', daylight, warm);

    // 反射贴图只在时段显著变化时重烘，避免逐帧渲染六个方向。
    if (Math.abs(h - this.lastEnvUpdateHours) > 0.45) {
      this.lastEnvUpdateHours = h;
      const old = this.currentEnvTarget;
      this.currentEnvTarget = this.pmrem.fromScene(this.skyScene, 0.03);
      this.scene.environment = this.currentEnvTarget.texture;
      old?.dispose();
    }
    this.lastDaylight = daylight;
    this.scene.environmentIntensity = 0.42 + daylight * 0.22;
    const night = 1 - daylight;
    this.nightControls.lampGlow.opacity = night * 0.36;
    this.nightControls.lampBulbMat.emissiveIntensity = 0.1 + night * 4.2;
    for (const mat of this.nightControls.signMats) mat.emissiveIntensity = 0.18 + night * 1.65;
    for (const wmat of this.nightControls.nightWindowMats) wmat.emissiveIntensity = 0.05 + night * 1.45;
    this.nightControls.updateWetness(night);
    this.nightControls.horizon.update(this.lastDt, daylight, this.fog.color, this.sunVec);
  }

  /** 在预分配颜色上插值，避免逐帧为每个光源创建颜色实例。 */
  private mixLight(out: THREE.Color, key: keyof typeof palette, day: number, warmth: number): void {
    const [night, noon, sunset] = palette[key];
    out.copy(night).lerp(noon, day).lerp(sunset, warmth);
  }

  /** 两个天空网格共用同一组 GPU 资源，只释放一次。 */
  dispose(): void {
    this.currentEnvTarget?.dispose();
    this.pmrem.dispose();
    this.sunLight.shadow.dispose();
    this.sky.geometry.dispose();
    this.sky.material.uniforms.noiseMap.value.dispose();
    this.sky.material.dispose();
  }
}
