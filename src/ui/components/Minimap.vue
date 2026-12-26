<template>
  <div class="radar">
    <canvas ref="canvasRef" width="384" height="384" role="img" :aria-label="mapLabel"></canvas>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { GameSnapshot } from '../../game/core/types';
import { generateCityBuildings, ROAD_COORDS, ROAD_WIDTH, WORLD_HALF_SIZE } from '../../game/world/CityBlueprint';

const props = defineProps<{ snapshot: GameSnapshot }>();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const mapLabel = computed(() => props.snapshot.mission
  ? `距${props.snapshot.mission.targetName}还有 ${props.snapshot.mission.distance} 米`
  : '街区地图，金色房屋为房产中介，蓝色车辆可驾驶');
const radius = 96;
const scale = 0.87;
const tau = Math.PI * 2;
const amber = '#ffc044';
let atlas: HTMLCanvasElement;

/** 用静态地块和同一份道路数据预绘底图，每次更新只平移旋转图像。 */
function buildAtlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = WORLD_HALF_SIZE * 4;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.translate(WORLD_HALF_SIZE, WORLD_HALF_SIZE);
  ctx.fillStyle = '#172733';
  ctx.fillRect(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE, WORLD_HALF_SIZE * 2, WORLD_HALF_SIZE * 2);
  ctx.fillStyle = '#314655';
  for (const b of generateCityBuildings()) {
    ctx.save();
    ctx.translate(b.x, b.z);
    ctx.rotate(-b.rotY);
    ctx.fillRect(-10, -7, 20, 14);
    ctx.restore();
  }
  ctx.fillStyle = '#42635b';
  ctx.beginPath();
  ctx.ellipse(-40, -40, 32, 30, 0, 0, tau);
  ctx.fill();
  ctx.strokeStyle = '#7a8f98';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = '#92ab9a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-40, -40, 12, 0, tau);
  ctx.stroke();
  for (const [width, color] of [[ROAD_WIDTH + 1, '#0a151f'], [ROAD_WIDTH - 2, '#768b96'], [0.85, '#a3b3b7']] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const c of ROAD_COORDS) {
      ctx.moveTo(c, -WORLD_HALF_SIZE);
      ctx.lineTo(c, WORLD_HALF_SIZE);
      ctx.moveTo(-WORLD_HALF_SIZE, c);
      ctx.lineTo(WORLD_HALF_SIZE, c);
    }
    ctx.stroke();
  }
  return canvas;
}

/** 地图随视角转动，标记保留正向；超出范围的订单吸附在圆周内侧。 */
function drawRadar(): void {
  const ctx = canvasRef.value?.getContext('2d');
  if (!ctx || !atlas) return;
  const { playerX, playerZ, cameraYaw, headingYaw, mission, vehicles, landmarks } = props.snapshot;
  const cos = Math.cos(cameraYaw);
  const sin = Math.sin(cameraYaw);
  ctx.setTransform(2, 0, 0, 2, radius * 2, radius * 2);
  ctx.clearRect(-radius, -radius, 192, 192);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 92, 0, tau);
  ctx.clip();
  ctx.fillStyle = '#0c151d';
  ctx.fillRect(-radius, -radius, 192, 192);
  ctx.save();
  ctx.rotate(cameraYaw);
  ctx.scale(scale, scale);
  ctx.drawImage(atlas, -WORLD_HALF_SIZE - playerX, -WORLD_HALF_SIZE - playerZ,
    WORLD_HALF_SIZE * 2, WORLD_HALF_SIZE * 2);
  ctx.restore();

  /** 将世界坐标投影到雷达坐标，图标不随底图倾斜。 */
  function point(x: number, z: number): [number, number] {
    const dx = (x - playerX) * scale;
    const dz = (z - playerZ) * scale;
    return [dx * cos - dz * sin, dx * sin + dz * cos];
  }

  /** 用深色描边隔开道路与前景标记。 */
  const marker = (x: number, y: number, r: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0c151d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
    ctx.stroke();
  };

  for (const lm of landmarks) {
    const [x, y] = point(lm.pickupX, lm.pickupZ);
    if (lm.type === 'agency') {
      marker(x, y, 9, amber);
      ctx.fillStyle = '#0c151d';
      ctx.beginPath();
      ctx.moveTo(x - 5.7, y);
      ctx.lineTo(x, y - 5.2);
      ctx.lineTo(x + 5.7, y);
      ctx.fill();
      ctx.fillRect(x - 3.6, y - 0.5, 7.2, 4.8);
    } else if (lm.type === 'bathhouse') {
      marker(x, y, 8.8, '#4be2d8');
      ctx.fillStyle = '#0c151d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
      ctx.fillText('浴', x, y + 0.5);
    } else marker(x, y, 3.1, '#fff6db');
  }
  for (const v of vehicles) {
    if (v.isCurrent) continue;
    const [x, y] = point(v.x, v.z);
    marker(x, y, 6.4, '#91d7fa');
    ctx.fillStyle = '#0c151d';
    ctx.fillRect(x - 3.8, y - .7, 7.6, 3);
    ctx.fillRect(x - 2.5, y - 3, 5, 2);
  }
  if (mission) {
    const [x, y] = point(mission.targetX, mission.targetZ);
    const k = Math.min(1, 77 / Math.max(1, Math.hypot(x, y)));
    ctx.strokeStyle = amber;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(x * k, y * k);
    ctx.stroke();
    ctx.setLineDash([]);
    marker(x * k, y * k, 7.5, amber);
    marker(x * k, y * k, 2.2, '#fff7e3');
  }

  ctx.rotate(cameraYaw + Math.PI - headingYaw);
  ctx.strokeStyle = '#0c151d';
  ctx.fillStyle = '#fff7e3';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(7, 8);
  ctx.lineTo(0, 4);
  ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const x = sin * 86;
  const y = -cos * 86;
  marker(x, y, 9.4, '#0c151d');
  ctx.fillStyle = amber;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 11px Bahnschrift, sans-serif';
  ctx.fillText('N', x, y + 1);
}

/** 组件挂载时只生成一次地理底图。 */
onMounted(() => {
  atlas = buildAtlas();
  drawRadar();
});
// 引擎每次发布新对象，不必深度遍历所有地标。
watch(() => props.snapshot, drawRadar);
</script>

<style scoped>
.radar {
  width: clamp(136px, 22vh, 210px);
  aspect-ratio: 1;
  position: relative;
  filter: drop-shadow(0 3px 12px #040d1666);
}
canvas { width: 100%; height: 100%; }
.radar::after { position: absolute; content: ''; inset: 1%; border-radius: 50%; border: 2px solid #fff7e3cc; }
@media (max-width: 620px), (max-height: 490px) {
  .radar { width: clamp(100px, 19vh, 132px); }
}
</style>
