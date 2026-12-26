<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" :fill="name === 'play' ? 'currentColor' : 'none'" />
  </svg>
</template>

<script setup lang="ts">
/** 共用 24 单位的图标坐标系，描边继承菜单和小地图的交互颜色。 */
const paths = {
  play: 'M6 3.8 20 12 6 20.2Z',
  keyboard: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15.4h8',
  settings: 'M10 2h4l.6 2.6 2.3 1.3 2.5-.8 2 3.5-1.9 1.9v3l1.9 1.9-2 3.5-2.5-.8-2.3 1.3L14 22h-4l-.6-2.6-2.3-1.3-2.5.8-2-3.5 1.9-1.9v-3L2.6 8.6l2-3.5 2.5.8 2.3-1.3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  save: 'M4 3h13l4 4v13q0 1-1 1H4q-1 0-1-1V4q0-1 1-1Zm3 0v6h9V3M7 21v-7h10v7',
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 9a4 4 0 0 1 0 6M18.5 5.5a8.8 8.8 0 0 1 0 13',
  muted: 'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  shrink: 'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  back: 'M20 12H4m7-7-7 7 7 7',
  close: 'M5 5l14 14M5 19 19 5',
  enter: 'M20 5v10H4m5-5-5 5 5 5',
  pin: 'M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10A7.5 7.5 0 1 1 19.5 10ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  clock: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM12 6.5V12l3.5 2',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  moon: 'M20.8 15.4A9.4 9.4 0 0 1 8.6 3.2a9.4 9.4 0 1 0 12.2 12.2Z',
  home: 'M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9',
  pause: 'M8 5v14M16 5v14',
  car: 'M3 11l2.5-6h13l2.5 6v7H3Zm0 0h18M6 14.5h2m8 0h2M5 18v2m14-2v2',
  box: 'm3 7 9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  check: 'm4 12 5 5L20 6',
  right: 'm9 5 7 7-7 7',
  warning: 'M12 3 1.5 21h21L12 3Zm0 6v5m0 3v.1',
  info: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM12 11v5m0-9v.2',
  bath: 'M3 16c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M3 20c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M8 11c-1-1.6-1-3.2 0-4.8M12 11c-1-1.6-1-3.2 0-4.8M16 11c-1-1.6-1-3.2 0-4.8',
  flame: 'M12 2.5c2.2 2.8 4.8 5.2 4.8 9A4.8 4.8 0 1 1 7.2 11.5c0-2 1-3.8 2.4-5.4.1 1.6 1 2.7 2.2 3.1-.4-2.2-.2-4.6.2-6.7Z',
};

withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), { size: 22 });
</script>
