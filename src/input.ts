// Keyboard / mouse / touch → abstract actions
export class Input {
  keys = new Set<string>();
  moveX = 0;
  moveZ = 0;
  jump = false;
  sprint = false;
  lookDX = 0;
  lookDY = 0;
  attackHeld = false;
  useHeld = false;
  // edge-triggered actions
  pressed = new Set<string>();
  touchMove = { x: 0, z: 0, active: false };
  touchJump = false;
  touchSprint = false;
  sensitivity = 1;
  touchSensitivity = 1;
  locked = false;
  enabled = false;
  onWheel?: (d: number) => void;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code) && this.enabled) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.attackHeld = this.useHeld = false; });
    document.addEventListener('pointerlockchange', () => (this.locked = document.pointerLockElement === canvas));
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked) { this.requestLock(); return; }
      if (e.button === 0) { this.attackHeld = true; this.pressed.add('Mouse0'); }
      if (e.button === 2) { this.useHeld = true; this.pressed.add('Mouse2'); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.attackHeld = false;
      if (e.button === 2) this.useHeld = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.lookDX += e.movementX * 0.0022 * this.sensitivity;
      this.lookDY += e.movementY * 0.0022 * this.sensitivity;
    });
    window.addEventListener('wheel', (e) => { if (this.enabled && this.locked) this.onWheel?.(Math.sign(e.deltaY)); }, { passive: true });
  }

  requestLock() {
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch { /* ignore */ }
  }
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  update() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let z = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (this.touchMove.active) { x = this.touchMove.x; z = this.touchMove.z; }
    this.moveX = x;
    this.moveZ = z;
    this.jump = k.has('Space') || this.touchJump;
    this.sprint = k.has('ShiftLeft') || k.has('ShiftRight') || this.touchSprint || (this.touchMove.active && Math.hypot(this.touchMove.x, this.touchMove.z) > 0.97 && this.touchMove.z > 0.7);
  }
  consume(code: string) {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }
  endFrame() {
    this.pressed.clear();
  }
}
