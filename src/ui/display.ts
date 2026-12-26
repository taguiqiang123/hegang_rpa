import type { GameSnapshot } from '../game/core/types';

/** 菜单与实机使用同一游戏时钟，跨午夜时按 24 小时制显示。 */
export function formatClock(hours: number): string {
  const minutes = Math.floor(hours * 60 + 1e-8) % 1440;
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

/** 图标跟随实际的白昼、夜间预设。 */
export function isNight(snapshot: GameSnapshot): boolean {
  return snapshot.timeLabel === '霓虹长夜';
}
