/**
 * Unified input: keyboard + mouse, touch (virtual sticks/buttons rendered by the HUD),
 * and gamepad. Actions are remappable; bindings persist in settings.
 */
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'jump' | 'crouch' | 'interact' | 'secondary'
  | 'enterVehicle' | 'brake' | 'horn' | 'lights' | 'camera' | 'map' | 'phone' | 'inventory' | 'pause'
  | 'talk' | 'skip' | 'choice1' | 'choice2' | 'choice3' | 'choice4' | 'pitchUp' | 'pitchDown' | 'liftUp' | 'liftDown' | 'waypointCycle' | 'radio' | 'weapon' | 'attack' | 'aim' | 'wave' | 'signalLeft' | 'signalRight' | 'hazards' | 'gearbox' | 'shiftUp' | 'shiftDown';

export const DEFAULT_BINDINGS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], crouch: ['ControlLeft', 'KeyC'], interact: ['KeyE'], secondary: ['KeyQ'],
  enterVehicle: ['KeyF'], brake: ['Space'], horn: ['KeyH'], lights: ['KeyL'], camera: ['KeyV'], map: ['KeyM'], phone: ['KeyP'],
  inventory: ['KeyI', 'Tab'], pause: ['Escape'], talk: ['KeyT'], skip: ['Enter'], choice1: ['Digit1'], choice2: ['Digit2'], choice3: ['Digit3'], choice4: ['Digit4'],
  pitchUp: ['KeyR'], pitchDown: ['KeyF'], liftUp: ['KeyR'], liftDown: ['KeyG'], waypointCycle: ['KeyN'], radio: ['KeyK'],
  weapon: ['KeyX'], attack: ['Mouse0'], aim: ['Mouse2'], wave: ['KeyG'],
  signalLeft: ['Comma'], signalRight: ['Period'], hazards: ['KeyB'], gearbox: ['KeyU'], shiftUp: ['BracketRight'], shiftDown: ['BracketLeft']
};

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', sprint: 'Sprint', jump: 'Jump', crouch: 'Crouch / sneak',
  interact: 'Interact', secondary: 'Secondary action', enterVehicle: 'Enter / exit vehicle', brake: 'Brake / handbrake', horn: 'Horn', lights: 'Headlights',
  camera: 'Change camera', map: 'Atlas map', phone: 'Phone', inventory: 'Inventory', pause: 'Pause menu', talk: 'Talk', skip: 'Skip scene (hold)',
  choice1: 'Choice 1', choice2: 'Choice 2', choice3: 'Choice 3', choice4: 'Choice 4', pitchUp: 'Aircraft pitch up', pitchDown: 'Aircraft pitch down',
  liftUp: 'Forklift raise', liftDown: 'Forklift lower', waypointCycle: 'Cycle waypoint', radio: 'Car radio: next station',
  weapon: 'Draw / next weapon', attack: 'Attack / fire', aim: 'Aim (hold)', wave: 'Wave / greet (on foot)',
  signalLeft: 'Indicator left', signalRight: 'Indicator right', hazards: 'Hazard lights', gearbox: 'Gearbox: auto / manual', shiftUp: 'Shift up (manual)', shiftDown: 'Shift down (manual)'
};

export interface InputFrame {
  /** -1..1 strafe (right positive) */ x: number;
  /** -1..1 forward positive */ y: number;
  sprint: boolean; jump: boolean; crouch: boolean; brake: boolean;
  /** camera look delta for this frame, radians */ lookX: number; lookY: number;
  /** aircraft pitch -1..1 */ pitch: number;
}

export class Input {
  bindings: Record<Action, string[]> = structuredClone(DEFAULT_BINDINGS);
  private down = new Set<string>();
  private pressed = new Set<string>();
  private virtualDown = new Set<Action>();
  private virtualPressed = new Set<Action>();
  private lookDelta = { x: 0, y: 0 };
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private touchStick = { x: 0, y: 0, active: false };
  blocked = false;
  pointerLocked = false;
  sensitivity = 0.0022;
  invertY = false;
  readonly isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  private gamepadPrev: boolean[] = [];
  gamepadLook = { x: 0, y: 0 };
  gamepadMove = { x: 0, y: 0 };

  attach(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (this.isTypingTarget(e.target)) return;
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
    window.addEventListener('blur', () => { this.down.clear(); this.dragging = false; });
    target.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest?.('.ui, button, input, select, textarea, a')) return;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      if (e.pointerType === 'mouse') { const code = `Mouse${e.button}`; if (!this.down.has(code)) this.pressed.add(code); this.down.add(code); } // the buttons double as actions (fire, aim)
      this.dragging = true; this.lastPointer = { x: e.clientX, y: e.clientY };
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    });
    target.addEventListener('pointermove', (e) => {
      if (this.pointerLocked) { this.lookDelta.x += e.movementX * this.sensitivity; this.lookDelta.y += e.movementY * this.sensitivity; return; }
      if (!this.dragging) return;
      // Ignore drags that started on the touch stick region (the stick handles them).
      this.lookDelta.x += (e.clientX - this.lastPointer.x) * this.sensitivity * (e.pointerType === 'touch' ? 1.6 : 1);
      this.lookDelta.y += (e.clientY - this.lastPointer.y) * this.sensitivity * (e.pointerType === 'touch' ? 1.6 : 1);
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });
    const up = (e: PointerEvent) => { this.dragging = false; if (e.pointerType === 'mouse') this.down.delete(`Mouse${e.button}`); };
    target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === target; });
  }
  private isTypingTarget(t: EventTarget | null) {
    const el = t as HTMLElement | null; if (!el) return false;
    const tag = el.tagName; return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }
  requestPointerLock(target: HTMLElement) { if (!this.isTouch) target.requestPointerLock?.(); }

  /** Called by the HUD's virtual joystick. */
  setTouchStick(x: number, y: number, active: boolean) { this.touchStick = { x, y, active }; }
  virtualPress(action: Action) { this.virtualPressed.add(action); this.virtualDown.add(action); }
  virtualRelease(action: Action) { this.virtualDown.delete(action); }
  virtualTap(action: Action) { this.virtualPressed.add(action); }

  isDown(action: Action): boolean {
    if (this.blocked && !['pause', 'skip', 'interact', 'choice1', 'choice2', 'choice3', 'choice4'].includes(action)) return false;
    if (this.virtualDown.has(action)) return true;
    const codes = this.bindings[action]; if (!codes) return false;
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }
  /** True once per press. */
  consume(action: Action): boolean {
    if (this.blocked && !['pause', 'skip', 'interact', 'choice1', 'choice2', 'choice3', 'choice4', 'map', 'phone', 'inventory', 'talk'].includes(action)) return false;
    if (this.virtualPressed.has(action)) { this.virtualPressed.delete(action); return true; }
    for (const c of this.bindings[action] ?? []) if (this.pressed.has(c)) { this.pressed.delete(c); return true; }
    return false;
  }
  /** Returns the raw key code pressed this frame, for remapping UI. */
  bindingFor(action: Action): string | undefined { return this.bindings[action]?.[0]; }
  anyPressedCode(): string | null { const it = this.pressed.values().next(); return it.done ? null : it.value; }
  rebind(action: Action, code: string, slot = 0) {
    const list = [...(this.bindings[action] ?? [])]; list[slot] = code; this.bindings[action] = list;
  }
  resetBindings() { this.bindings = structuredClone(DEFAULT_BINDINGS); }

  pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const gp = navigator.getGamepads()[0]; if (!gp) { this.gamepadMove = { x: 0, y: 0 }; this.gamepadLook = { x: 0, y: 0 }; return; }
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    this.gamepadMove = { x: dz(gp.axes[0] ?? 0), y: -dz(gp.axes[1] ?? 0) };
    this.gamepadLook = { x: dz(gp.axes[2] ?? 0) * 0.05, y: dz(gp.axes[3] ?? 0) * 0.05 };
    const map: [number, Action][] = [[0, 'jump'], [1, 'secondary'], [2, 'interact'], [3, 'enterVehicle'], [9, 'pause'], [8, 'map'], [4, 'talk'], [5, 'sprint'], [7, 'brake'], [6, 'horn'], [12, 'camera'], [13, 'phone'], [11, 'crouch']];
    for (const [i, action] of map) {
      const b = gp.buttons[i]; const isDown = !!b && (b.pressed || b.value > 0.5);
      if (isDown && !this.gamepadPrev[i]) this.virtualPressed.add(action);
      if (isDown) this.virtualDown.add(action); else if (this.gamepadPrev[i]) this.virtualDown.delete(action);
      this.gamepadPrev[i] = isDown;
    }
  }

  /** the most recent frame() result (systems that run inside the fixed step read this instead of re-polling) */
  lastFrame: InputFrame = { x: 0, y: 0, sprint: false, jump: false, crouch: false, brake: false, lookX: 0, lookY: 0, pitch: 0 };
  frame(): InputFrame { const f = this.computeFrame(); this.lastFrame = f; return f; }
  private computeFrame(): InputFrame {
    this.pollGamepad();
    let x = (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
    let y = (this.isDown('forward') ? 1 : 0) - (this.isDown('back') ? 1 : 0);
    if (this.touchStick.active) { x = this.touchStick.x; y = this.touchStick.y; }
    if (this.gamepadMove.x || this.gamepadMove.y) { x = this.gamepadMove.x; y = this.gamepadMove.y; }
    const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
    const look = { x: this.lookDelta.x + this.gamepadLook.x, y: (this.lookDelta.y + this.gamepadLook.y) * (this.invertY ? -1 : 1) };
    this.lookDelta = { x: 0, y: 0 };
    const pitch = (this.isDown('pitchUp') ? 1 : 0) - (this.isDown('pitchDown') ? 1 : 0);
    if (this.blocked) return { x: 0, y: 0, sprint: false, jump: false, crouch: false, brake: false, lookX: 0, lookY: 0, pitch: 0 };
    return { x, y, sprint: this.isDown('sprint') || (this.touchStick.active && len > 0.92), jump: this.isDown('jump'), crouch: this.isDown('crouch'), brake: this.isDown('brake'), lookX: look.x, lookY: look.y, pitch };
  }
  /** Drop queued presses (used when a panel opens so clicks don't leak into gameplay). */
  clearPressed() { this.pressed.clear(); this.virtualPressed.clear(); }
}
