/** Touch controls: virtual joystick + context buttons. */
import { el } from './dom';
import type { Input, Action } from '../core/Input';

export class TouchControls {
  readonly root: HTMLElement;
  private stick: HTMLElement; private knob: HTMLElement; private stickId: number | null = null; private stickCentre = { x: 0, y: 0 };
  private buttons = new Map<string, HTMLElement>();
  private buttonsWrap: HTMLElement; private topWrap: HTMLElement;
  constructor(parent: HTMLElement, readonly input: Input) {
    this.knob = el('div', { class: 'knob' }); this.stick = el('div', { class: 'stick ui' }, [this.knob]);
    this.buttonsWrap = el('div', { class: 'touch-buttons' }); this.topWrap = el('div', { class: 'touch-top' });
    this.root = el('div', { class: 'touch' }, [this.stick, this.buttonsWrap, this.topWrap]);
    parent.append(this.root);
    const r = 55;
    this.stick.addEventListener('pointerdown', (e) => { if (this.stickId !== null) return; this.stickId = e.pointerId; this.stick.setPointerCapture(e.pointerId); const rect = this.stick.getBoundingClientRect(); this.stickCentre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; this.moveStick(e.clientX, e.clientY, r); e.stopPropagation(); });
    this.stick.addEventListener('pointermove', (e) => { if (e.pointerId !== this.stickId) return; this.moveStick(e.clientX, e.clientY, r); e.stopPropagation(); });
    const end = (e: PointerEvent) => { if (e.pointerId !== this.stickId) return; this.stickId = null; this.knob.style.transform = ''; this.input.setTouchStick(0, 0, false); };
    this.stick.addEventListener('pointerup', end); this.stick.addEventListener('pointercancel', end);
    this.setMode('walk');
  }
  private moveStick(cx: number, cy: number, r: number) {
    let dx = cx - this.stickCentre.x, dy = cy - this.stickCentre.y; const d = Math.hypot(dx, dy); if (d > r) { dx *= r / d; dy *= r / d; }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`; this.input.setTouchStick(dx / r, -dy / r, true);
  }
  private button(label: string, action: Action, hold = true): HTMLElement {
    const b = el('div', { class: 'tbtn ui' }, [label]);
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); b.classList.add('active'); if (hold) this.input.virtualPress(action); else this.input.virtualTap(action); });
    const up = (e: Event) => { e.stopPropagation(); b.classList.remove('active'); this.input.virtualRelease(action); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    this.buttons.set(label, b); return b;
  }
  setMode(mode: 'walk' | 'armed' | 'vehicle' | 'aircraft' | 'scene' | 'forklift') {
    this.buttonsWrap.replaceChildren(); this.topWrap.replaceChildren();
    if (mode === 'walk') { this.buttonsWrap.append(this.button('JUMP', 'jump'), this.button('USE', 'interact', false), this.button('RUN', 'sprint'), this.button('CROUCH', 'crouch'), this.button('TALK', 'talk', false), this.button('WAVE', 'wave', false), this.button('CAR', 'enterVehicle', false), this.button('GUN', 'weapon', false)); }
    else if (mode === 'armed') { this.buttonsWrap.append(this.button('FIRE', 'attack'), this.button('AIM', 'aim'), this.button('RUN', 'sprint'), this.button('USE', 'interact', false), this.button('GUN', 'weapon', false), this.button('JUMP', 'jump')); }
    else if (mode === 'vehicle') { this.buttonsWrap.append(this.button('GAS', 'forward'), this.button('BRAKE', 'brake'), this.button('REV', 'back'), this.button('HORN', 'horn'), this.button('EXIT', 'enterVehicle', false), this.button('CAM', 'camera', false)); }
    else if (mode === 'aircraft') { this.buttonsWrap.append(this.button('THR+', 'forward'), this.button('THR-', 'back'), this.button('UP', 'pitchUp'), this.button('DOWN', 'pitchDown'), this.button('EXIT', 'enterVehicle', false), this.button('CAM', 'camera', false)); }
    else if (mode === 'forklift') { this.buttonsWrap.append(this.button('GAS', 'forward'), this.button('REV', 'back'), this.button('LIFT', 'liftUp'), this.button('LOWER', 'liftDown'), this.button('EXIT', 'enterVehicle', false), this.button('USE', 'interact', false)); }
    else { this.buttonsWrap.append(this.button('SKIP', 'skip'), this.button('USE', 'interact', false)); }
    this.topWrap.append(this.button('MAP', 'map', false), this.button('PHONE', 'phone', false), this.button('MENU', 'pause', false));
    this.stick.classList.toggle('hidden', mode === 'scene');
  }
  setVisible(v: boolean) { this.root.classList.toggle('hidden', !v); }
}
