/** Character customizer with a live, rotating 3D preview. Used for new games, wardrobes and the mirror. */
import * as THREE from 'three';
import { el, clear, fmtMoney } from './dom';
import { buildCharacter, type Appearance, type CharacterModel, SKIN_TONES, HAIR_COLORS, EYE_COLORS, type HairStyle, type HeadShape, type FacialHair } from '../characters/Rig';
import { Animator, applyPose } from '../characters/Animations';
import { WARDROBE, itemById, type ClothingItem, type Slot } from '../characters/Wardrobe';
import { MAT } from '../render/Materials';

export interface CustomizerOptions {
  title: string; appearance: Appearance; name?: string; askName?: boolean;
  /** when set, clothing is restricted to owned items + shop items (purchasable with money) */
  owned?: Set<string>; money?: number; shopSlots?: Slot[] | null; shopMarkup?: number;
  onDone: (app: Appearance, name: string, purchases: ClothingItem[]) => void; onCancel?: () => void;
}

const HAIRS: HairStyle[] = ['none', 'buzz', 'short', 'side-part', 'undercut', 'curly', 'wavy', 'afro', 'locs', 'braids', 'bob', 'long', 'ponytail', 'bun', 'pigtails', 'mohawk'];
const HEADS: HeadShape[] = ['oval', 'square', 'round', 'long', 'heart', 'diamond'];
const BEARDS: FacialHair[] = ['none', 'stubble', 'moustache', 'goatee', 'beard', 'full-beard'];
const PRESETS: { name: string; app: Partial<Appearance> }[] = [
  { name: 'Classic', app: { hair: 'short', hairColor: '#2e211b', skin: '#e8b58b', top: 'tee-teal', bottom: 'jeans-indigo', shoes: 'sneakers-white' } },
  { name: 'Smart', app: { hair: 'side-part', hairColor: '#1a1412', skin: '#d9a06f', top: 'shirt-white', bottom: 'chinos-navy', shoes: 'oxfords-brown' } },
  { name: 'Coastal', app: { hair: 'wavy', hairColor: '#d4a35a', skin: '#f1c9a5', top: 'dress-coral', bottom: undefined, shoes: 'sandals-tan', hat: 'straw-natural' } },
  { name: 'Street', app: { hair: 'undercut', hairColor: '#1a1412', skin: '#8d5a3b', top: 'hoodie-charcoal', bottom: 'joggers-black', shoes: 'runners-volt', accessory: 'headphones-black' } },
  { name: 'Braids', app: { hair: 'braids', hairColor: '#1a1412', skin: '#6f4530', top: 'graphic-sunset', bottom: 'skirt-mustard', shoes: 'sneakers-red' } },
  { name: 'Farmer', app: { hair: 'bun', hairColor: '#8c5a3a', skin: '#c4875a', top: 'farm-red-check', bottom: 'jeans-stonewash', shoes: 'wellies-green', hat: 'cowboy-straw' } }
];

export class Customizer {
  readonly root: HTMLElement;
  private app: Appearance; private name: string;
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam: THREE.PerspectiveCamera;
  private model: CharacterModel | null = null; private animator = new Animator(); private raf = 0; private last = performance.now();
  private previewCanvas: HTMLCanvasElement; private controls: HTMLElement; private cart = new Map<string, ClothingItem>();
  private spin = 0; private dragging = false; private lastX = 0; private tab: 'body' | 'face' | 'hair' | 'clothes' = 'body';
  private previewAnim = 'idle';
  constructor(parent: HTMLElement, readonly opts: CustomizerOptions) {
    this.app = structuredClone(opts.appearance); this.name = opts.name ?? 'Alex';
    this.previewCanvas = el('canvas');
    this.controls = el('div', { class: 'controls ui' });
    const preview = el('div', { class: 'preview' }, [this.previewCanvas]);
    this.root = el('div', { class: 'customizer ui' }, [preview, this.controls]);
    parent.append(this.root);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.previewCanvas, antialias: true, alpha: true }); this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.shadowMap.enabled = true;
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50); this.cam.position.set(0, 1.25, 4.2); this.cam.lookAt(0, 0.95, 0);
    this.scene.background = new THREE.Color(0x182238);
    const key = new THREE.DirectionalLight(0xfff1dd, 2.6); key.position.set(2, 4, 3); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x404a60, 1.1));
    const rim = new THREE.DirectionalLight(0x4cc9f0, 1.2); rim.position.set(-3, 3, -2); this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x2a3550, flatShading: true })); floor.position.y = -0.06; floor.receiveShadow = true; this.scene.add(floor);
    preview.addEventListener('pointerdown', (e) => { this.dragging = true; this.lastX = e.clientX; });
    window.addEventListener('pointermove', (e) => { if (this.dragging) { this.spin += (e.clientX - this.lastX) * 0.01; this.lastX = e.clientX; } });
    window.addEventListener('pointerup', () => { this.dragging = false; });
    this.rebuild(); this.renderControls();
    const loop = () => { this.raf = requestAnimationFrame(loop); this.tick(); }; loop();
  }
  private rebuild() {
    if (this.model) { this.scene.remove(this.model.root); this.model.dispose(); }
    this.model = buildCharacter(this.app); this.scene.add(this.model.root); this.model.mesh.material = MAT.character;
  }
  private tick() {
    const now = performance.now(); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    // size from the container, never from the canvas itself: a canvas without CSS size reports its own pixel size,
    // which on a high-DPR phone fed back into setSize and grew the preview until it covered the whole screen
    const box = this.previewCanvas.parentElement!; const w = Math.max(1, box.clientWidth || 300), h = Math.max(1, box.clientHeight || 300); const pr = Math.min(2, window.devicePixelRatio || 1);
    if (this.previewCanvas.width !== Math.floor(w * pr) || this.previewCanvas.height !== Math.floor(h * pr)) { this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (!this.dragging) this.spin += dt * 0.35;
    if (this.model) { this.animator.play(this.previewAnim, 0.3); this.animator.update(dt); applyPose(this.model.bones, this.animator.pose); this.model.root.rotation.y = this.spin; }
    this.renderer.render(this.scene, this.cam);
  }
  private renderControls() {
    const c = this.controls; clear(c);
    c.append(el('h2', {}, [this.opts.title]));
    if (this.opts.askName) c.append(el('div', { class: 'row' }, [el('label', {}, ['Name']), el('div', { class: 'ctl' }, [el('input', { type: 'text', value: this.name, maxlength: 18, oninput: (e) => { this.name = (e.target as HTMLInputElement).value.slice(0, 18); } })])]));
    const tabs = el('div', { class: 'tabs' }, (['body', 'face', 'hair', 'clothes'] as const).map((t) => el('button', { class: t === this.tab ? 'on' : '', onclick: () => { this.tab = t; this.renderControls(); } }, [t[0].toUpperCase() + t.slice(1)])));
    c.append(tabs);
    const section = (title: string, ...nodes: HTMLElement[]) => c.append(el('h3', {}, [title]), ...nodes);
    const swatches = (colors: string[], current: string, set: (v: string) => void) => el('div', { class: 'swatches' }, colors.map((col) => el('button', { class: `swatch-btn ${col === current ? 'on' : ''}`, style: `background:${col}`, title: col, onclick: () => { set(col); this.rebuild(); this.renderControls(); } })));
    const options = <T extends string>(list: T[], current: T, set: (v: T) => void) => el('div', { class: 'opt-row' }, list.map((v) => el('button', { class: v === current ? 'on' : '', onclick: () => { set(v); this.rebuild(); this.renderControls(); } }, [v])));
    const slider = (label: string, min: number, max: number, step: number, value: number, set: (v: number) => void) => el('div', { class: 'row' }, [el('label', {}, [label]), el('div', { class: 'ctl' }, [el('input', { type: 'range', min, max, step, value, oninput: (e) => { set(parseFloat((e.target as HTMLInputElement).value)); this.rebuild(); } })])]);
    if (this.tab === 'body') {
      section('Presets', el('div', { class: 'opt-row' }, PRESETS.map((p) => el('button', { onclick: () => { Object.assign(this.app, p.app); this.rebuild(); this.renderControls(); } }, [p.name]))));
      section('Skin tone', swatches(SKIN_TONES, this.app.skin, (v) => (this.app.skin = v)));
      section('Build', slider('Height', 0.88, 1.12, 0.01, this.app.height, (v) => (this.app.height = v)), slider('Build', 0.85, 1.25, 0.01, this.app.build, (v) => (this.app.build = v)));
      section('Preview pose', options(['idle', 'walk', 'wave', 'dance-1', 'sit', 'cheer'], this.previewAnim, (v) => (this.previewAnim = v)));
      c.append(el('button', { onclick: () => { const { randomAppearance } = rigModule(); this.app = randomAppearance(rngLite(), 'adult', 'casual'); this.rebuild(); this.renderControls(); } }, ['🎲 Randomise']));
    } else if (this.tab === 'face') {
      section('Head shape', options(HEADS, this.app.head, (v) => (this.app.head = v)));
      section('Eyes', swatches(EYE_COLORS, this.app.eyeColor, (v) => (this.app.eyeColor = v)), options(['wide', 'narrow', 'almond'] as const, this.app.eyeShape ?? 'almond', (v) => (this.app.eyeShape = v)));
      section('Brows', slider('Brow weight', 0, 1, 0.05, this.app.browWeight, (v) => (this.app.browWeight = v)));
      section('Lips', swatches(['#b5675a', '#c1121f', '#e5989b', '#8d3b4a', '#a4746a', '#6d3b3b'], this.app.lips, (v) => (this.app.lips = v)));
      section('Facial hair', options(BEARDS, this.app.facialHair, (v) => (this.app.facialHair = v)));
    } else if (this.tab === 'hair') {
      section('Style', options(HAIRS, this.app.hair, (v) => (this.app.hair = v)));
      section('Colour', swatches(HAIR_COLORS, this.app.hairColor, (v) => (this.app.hairColor = v)));
    } else {
      const slots: Slot[] = this.opts.shopSlots ?? ['top', 'bottom', 'shoes', 'hat', 'glasses', 'accessory'];
      for (const slot of slots) {
        const items = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(this.app.age === 'toddler' ? 'child' : this.app.age) && (!this.opts.owned || this.opts.owned.has(i.id) || this.cart.has(i.id) || this.opts.shopSlots));
        const current = this.app[slot];
        const grid = el('div', { class: 'grid' });
        if (slot !== 'top' && slot !== 'shoes') grid.append(el('div', { class: `card ${!current ? 'on' : ''}`, onclick: () => { this.app[slot] = undefined; this.rebuild(); this.renderControls(); } }, [el('div', { class: 'swatch', style: 'background:rgba(255,255,255,0.08)' }), 'None']));
        for (const it of items) {
          const owned = !this.opts.owned || this.opts.owned.has(it.id) || this.cart.has(it.id);
          const price = Math.round(it.price * (this.opts.shopMarkup ?? 1));
          grid.append(el('div', { class: `card ${current === it.id ? 'on' : ''}`, onclick: () => { if (!owned) { if ((this.opts.money ?? 0) - this.cartTotal() < price) { this.flash('Not enough money'); return; } this.cart.set(it.id, it); } this.app[slot] = it.id; if (slot === 'top' && (it.length === 'dress' || it.length === 'long')) this.app.bottom = undefined; this.rebuild(); this.renderControls(); } }, [
            el('div', { class: 'swatch', style: `background:linear-gradient(135deg, ${it.primary} 60%, ${it.secondary})` }), el('div', {}, [it.name]), owned ? el('div', { class: 'muted' }, [this.opts.owned ? 'Owned' : '']) : el('div', { class: 'price' }, [fmtMoney(price)])
          ]));
        }
        section(slot[0].toUpperCase() + slot.slice(1), grid);
      }
    }
    const foot = el('div', { class: 'row', style: 'margin-top:14px;border:0' }, [
      this.opts.onCancel ? el('button', { onclick: () => { this.opts.onCancel?.(); } }, ['Cancel']) : el('span'),
      el('div', { class: 'ctl' }, [this.cart.size ? el('span', { class: 'muted' }, [`Cart ${fmtMoney(this.cartTotal())}`]) : el('span'), el('button', { class: 'primary', onclick: () => { if (this.opts.askName && !this.name.trim()) { this.flash('Pick a name'); return; } this.opts.onDone(structuredClone(this.app), this.name.trim() || 'Alex', [...this.cart.values()]); } }, [this.cart.size ? 'Buy & wear' : 'Done'])])
    ]);
    c.append(foot);
  }
  private cartTotal() { let t = 0; for (const i of this.cart.values()) t += Math.round(i.price * (this.opts.shopMarkup ?? 1)); return t; }
  private flash(msg: string) { const n = el('div', { class: 'toast warn', style: 'position:absolute;left:50%;top:12px;transform:translateX(-50%)' }, [msg]); this.root.append(n); setTimeout(() => n.remove(), 1600); }
  dispose() { cancelAnimationFrame(this.raf); this.model?.dispose(); this.renderer.dispose(); this.root.remove(); }
}

import * as RigMod from '../characters/Rig';
import { Rng } from '../core/Random';
function rigModule() { return RigMod; }
function rngLite() { return new Rng(Math.floor(Math.random() * 1e9)); }
void itemById;
