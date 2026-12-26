export class InputManager {
  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private wheelDelta = 0;
  private targetEl: HTMLElement;
  private pointerLocked = false;
  private isMouseDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private onPointerLockChangeCb?: (locked: boolean, exitedLock: boolean) => void;

  /** 将键盘移动、指针锁定和拖拽视角统一接入游戏画布。 */
  constructor(targetEl: HTMLElement, private readonly paused: () => boolean, onPointerLockChange?: (locked: boolean, exitedLock: boolean) => void) {
    this.targetEl = targetEl;
    this.onPointerLockChangeCb = onPointerLockChange;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    this.targetEl.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.targetEl.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  /** 菜单使用原生焦点导航，游玩中保留 Tab 暂停和方向键移动。 */
  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (e.defaultPrevented || this.paused()) return;
    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      if (this.pointerLocked || code === 'Tab') {
        e.preventDefault();
      }
    }
    if (!this.keysDown.has(code)) {
      this.keysJustPressed.add(code);
    }
    this.keysDown.add(code);
  };

  /** 在暂停期间也清除抬起的按键，避免恢复后继续移动。 */
  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  /** 窗口失焦时丢弃持续输入。 */
  private handleBlur = (): void => {
    this.keysDown.clear();
    this.keysJustPressed.clear();
    this.isMouseDragging = false;
  };

  /** 未锁定指针时记录拖拽起点。 */
  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked) {
      this.isMouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  /** 鼠标松开后停止拖拽视角。 */
  private handleMouseUp = (): void => {
    this.isMouseDragging = false;
  };

  /** 兼容浏览器的相对位移和拖拽坐标。 */
  private handleMouseMove = (e: MouseEvent): void => {
    if (this.pointerLocked) {
      this.mouseDeltaX += e.movementX;
      this.mouseDeltaY += e.movementY;
    } else if (this.isMouseDragging) {
      const dx = e.movementX || e.clientX - this.lastMouseX;
      const dy = e.movementY || e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.mouseDeltaX += dx;
      this.mouseDeltaY += dy;
    }
  };

  /** 归一化不同设备的单次滚轮步长。 */
  private handleWheel = (e: WheelEvent): void => {
    this.wheelDelta += Math.sign(e.deltaY);
  };

  /** 区分主动释放指针和首次申请锁定失败。 */
  private handlePointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.targetEl;
    if (!this.pointerLocked) {
      this.keysDown.clear();
    }
    this.onPointerLockChangeCb?.(this.pointerLocked, wasLocked && !this.pointerLocked);
  };

  /** 申请锁定，受限浏览器自动保留拖拽操作。 */
  requestPointerLock(): void {
    try {
      if (document.pointerLockElement !== this.targetEl && this.targetEl.requestPointerLock) {
        const res = this.targetEl.requestPointerLock() as unknown;
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {
            // Pointer lock may be blocked in embedded webviews/iframes; drag-look fallback handles camera
          });
        }
      }
    } catch {
      // Ignore pointer lock errors and rely on mouse drag fallback
    }
  }

  /** 打开菜单时只释放本游戏占用的指针锁。 */
  exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.targetEl) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  /** 返回当前输入设备的锁定状态。 */
  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  /** 读取连续移动使用的按住状态。 */
  isDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  /** 仅在按下首帧触发交互。 */
  wasPressed(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  /** 合并两套键位为横向和纵向输入。 */
  getMoveAxes(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) y += 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) y -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    return { x, y };
  }

  /** 读取并清空当前帧累计的鼠标增量。 */
  consumeMouseDelta(): { dx: number; dy: number; wheel: number } {
    const res = {
      dx: this.mouseDeltaX,
      dy: this.mouseDeltaY,
      wheel: this.wheelDelta,
    };
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    return res;
  }

  /** 保留持续输入，清空单次触发记录。 */
  endFrame(): void {
    this.keysJustPressed.clear();
  }

  /** 解除窗口、文档及画布上的输入监听。 */
  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('mousemove', this.handleMouseMove);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.targetEl.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.targetEl.removeEventListener('wheel', this.handleWheel);
  }
}
