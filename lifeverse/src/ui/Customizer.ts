/**
 * Character customizer with a live, rotating 3D preview. Used for new games, wardrobes and the mirror.
 *
 * Built to be bullet-proof on phones: the preview sizes from its container (never from the canvas itself),
 * runs at a capped pixel ratio / 30 fps on touch devices, survives WebGL context loss (or no WebGL at all —
 * the controls still work and Done still works), the option list keeps its scroll position when it re-renders,
 * sliders rebuild the model at most once per frame, and the Done button lives in a footer that is always on screen.
 */
import * as THREE from 'three';
import { el, clear, fmtMoney } from './dom';
import { randomAppearance, type Appearance, type CharacterModel, SKIN_TONES, HAIR_COLORS, EYE_COLORS, EYE_SHAPES, BROW_SHAPES, type HairStyle, type HeadShape, type FacialHair } from '../characters/Rig';
import { buildBody, onPackReady, packsEnabled, playerBodyStyle, setPlayerBodyStyle, type BodyStyle } from '../characters/Packs';
import { Animator, poseModel } from '../characters/Animations';
import type { Expression } from '../characters/Face';
import { WARDROBE, type ClothingItem, type Slot } from '../characters/Wardrobe';
import { Rng } from '../core/Random';

export interface CustomizerOptions {
  title: string; appearance: Appearance; name?: string; askName?: boolean;
  /** when set, clothing is restricted to owned items + shop items (purchasable with money) */
  owned?: Set<string>; money?: number; shopSlots?: Slot[] | null; shopMarkup?: number;
  /** a shop's range: only these items are offered for sale (owned items always show) */
  stock?: (it: ClothingItem) => boolean;
  onDone: (app: Appearance, name: string, purchases: ClothingItem[]) => void; onCancel?: () => void;
}

const HAIRS: HairStyle[] = ['braids', 'box-braids', 'cornrows', 'twists', 'locs', 'afro', 'high-top', 'waves', 'frohawk', 'bantu-knots', 'puff', 'bun', 'ponytail', 'buzz', 'fade', 'none', 'short', 'pixie', 'curly', 'long', 'bob', 'wavy', 'side-part', 'undercut', 'pigtails', 'mohawk'];
const MOODS: Expression[] = ['neutral', 'happy', 'smiling', 'laughing', 'sad', 'angry', 'surprised', 'tired'];
const HEADS: HeadShape[] = ['oval', 'square', 'round', 'long', 'heart', 'diamond'];
const BEARDS: FacialHair[] = ['none', 'stubble', 'moustache', 'goatee', 'beard', 'full-beard'];
const PRESETS: { name: string; app: Partial<Appearance> }[] = [
  { name: 'Yaba', app: { hair: 'fade', hairColor: '#141010', skin: '#4a2c1d', top: 'tee-orange', bottom: 'shorts-navy', shoes: 'sneakers-white' } },
  { name: 'Braids', app: { hair: 'box-braids', hairColor: '#1a1412', skin: '#5a3a28', top: 'ankara-royal-gold', bottom: 'jeans-indigo', shoes: 'sandals-tan' } },
  { name: 'Owambe', app: { hair: 'bun', hairColor: '#141010', skin: '#6b4530', top: 'ankaradress-fuchsia-white', bottom: undefined, shoes: 'heels-gold', hat: 'gele-gold', accessory: 'beads-coral' } },
  { name: 'Senator', app: { hair: 'buzz', hairColor: '#141010', skin: '#3f2418', top: 'kaftan-white', bottom: undefined, shoes: 'oxfords-black', hat: 'fila-navy', accessory: 'watch-gold' } },
  { name: 'Street', app: { hair: 'twists', hairColor: '#1a1412', skin: '#7a4e34', top: 'hoodie-black', bottom: 'joggers-black', shoes: 'runners-volt', accessory: 'headphones-black' } },
  { name: 'Market', app: { hair: 'cornrows', hairColor: '#1a1412', skin: '#55351f', top: 'buba-orange-navy', bottom: 'wrapper-orange-navy', shoes: 'slides-black', hat: 'headscarf-terracotta' } },
  { name: 'Smart', app: { hair: 'short', hairColor: '#1f1715', skin: '#8a5a3c', top: 'shirt-white', bottom: 'chinos-navy', shoes: 'oxfords-brown' } },
  { name: 'Coastal', app: { hair: 'wavy', hairColor: '#4a3222', skin: '#c99370', top: 'dress-coral', bottom: undefined, shoes: 'sandals-tan', hat: 'straw-natural' } }
];
type Tab = 'body' | 'face' | 'hair' | 'clothes';

const isCoarse = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

export class Customizer {
  readonly root: HTMLElement;
  private app: Appearance; private name: string;
  private renderer: THREE.WebGLRenderer | null = null; private scene = new THREE.Scene(); private cam: THREE.PerspectiveCamera;
  private model: CharacterModel | null = null; private animator = new Animator(); private raf = 0; private last = performance.now();
  private previewCanvas: HTMLCanvasElement; private previewBox: HTMLElement; private controls: HTMLElement; private head: HTMLElement; private body: HTMLElement; private foot: HTMLElement;
  private cart = new Map<string, ClothingItem>();
  private spin = 0; private dragId: number | null = null; private lastX = 0; private tab: Tab = 'body';
  private previewAnim = 'idle'; private previewMood: Expression = 'neutral'; private touch = isCoarse(); private frameParity = 0; private contextLost = false; private rebuildQueued = false; private disposed = false;
  private onVisibility = () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; } else if (!this.raf && !this.disposed) this.startLoop(); };

  constructor(parent: HTMLElement, readonly opts: CustomizerOptions) {
    this.app = cloneAppearance(opts.appearance); this.name = opts.name ?? 'Alex';
    this.previewCanvas = el('canvas', { 'aria-label': 'Character preview' }) as HTMLCanvasElement;
    this.previewBox = el('div', { class: 'preview' }, [this.previewCanvas, el('div', { class: 'preview-hint muted' }, [this.touch ? 'Drag to turn' : 'Drag to turn'])]);
    this.head = el('div', { class: 'chead' }); this.body = el('div', { class: 'cbody' }); this.foot = el('div', { class: 'cfoot' });
    this.controls = el('div', { class: 'controls ui' }, [this.head, this.body, this.foot]);
    this.root = el('div', { class: 'customizer ui' }, [this.previewBox, this.controls]);
    parent.append(this.root);

    this.cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50); this.cam.position.set(0, 1.25, 4.2); this.cam.lookAt(0, 0.95, 0);
    this.scene.background = new THREE.Color(0x182238);
    const key = new THREE.DirectionalLight(0xfff1dd, 2.6); key.position.set(2, 4, 3); key.castShadow = true; key.shadow.mapSize.set(this.touch ? 512 : 1024, this.touch ? 512 : 1024); this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x404a60, 1.1));
    const rim = new THREE.DirectionalLight(0x4cc9f0, 1.2); rim.position.set(-3, 3, -2); this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x2a3550, flatShading: true })); floor.position.y = -0.06; floor.receiveShadow = true; this.scene.add(floor);
    this.createRenderer();

    // turn the model by dragging on the preview (pointer capture so a drag that leaves the box still ends cleanly)
    const pv = this.previewBox;
    pv.addEventListener('pointerdown', (e) => { if (this.dragId !== null) return; this.dragId = e.pointerId; this.lastX = e.clientX; try { pv.setPointerCapture(e.pointerId); } catch { /* synthetic */ } e.preventDefault(); });
    pv.addEventListener('pointermove', (e) => { if (e.pointerId !== this.dragId) return; this.spin += (e.clientX - this.lastX) * 0.01; this.lastX = e.clientX; });
    const endDrag = (e: PointerEvent) => { if (e.pointerId === this.dragId) this.dragId = null; };
    pv.addEventListener('pointerup', endDrag); pv.addEventListener('pointercancel', endDrag); pv.addEventListener('lostpointercapture', endDrag);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.rebuild(); this.renderHead(); this.renderBody(); this.renderFoot();
    this.startLoop();
  }

  /* ───────── preview renderer ───────── */
  private createRenderer() {
    try {
      const r = new THREE.WebGLRenderer({ canvas: this.previewCanvas, antialias: !this.touch, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false });
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
      this.renderer = r;
      this.previewCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.previewBox.classList.add('lost'); });
      this.previewCanvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this.previewBox.classList.remove('lost'); });
    } catch (err) {
      console.warn('[customizer] 3D preview unavailable:', err);
      this.renderer = null; this.previewBox.classList.add('lost');
      this.previewBox.append(el('div', { class: 'preview-fallback' }, ['3D preview unavailable on this device — your choices are still saved.']));
    }
  }
  private startLoop() { const loop = () => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.tick(); }; this.raf = requestAnimationFrame(loop); }
  private rebuild() {
    this.rebuildQueued = false;
    if (this.model) { this.scene.remove(this.model.root); this.model.dispose(); }
    this.model = buildBody(this.app, undefined, 'player'); this.scene.add(this.model.root);
    // a tall character should still fit the frame
    const top = this.model.headTop * this.model.scale; this.cam.position.set(0, 0.62 + top * 0.38, 2.4 + top * 1.0); this.cam.lookAt(0, top * 0.53, 0);
  }
  /** Coalesces rapid changes (slider drags) into one rebuild per frame. */
  private scheduleRebuild() { this.rebuildQueued = true; }
  private offPack = onPackReady(() => this.scheduleRebuild()); // the preview wears the pack as soon as it has loaded
  private tick() {
    const now = performance.now(); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (this.rebuildQueued) this.rebuild();
    const r = this.renderer; if (!r || this.contextLost) return;
    // size from the container, never from the canvas itself: a canvas without CSS size reports its own pixel size,
    // which on a high-DPR phone fed back into setSize and grew the preview until it covered the whole screen
    const w = Math.max(1, this.previewBox.clientWidth || 300), h = Math.max(1, this.previewBox.clientHeight || 300); const pr = Math.min(this.touch ? 1.5 : 2, window.devicePixelRatio || 1);
    const pw = Math.floor(w * pr), ph = Math.floor(h * pr);
    if (this.previewCanvas.width !== pw || this.previewCanvas.height !== ph) { r.setPixelRatio(pr); r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    // phones: animate at 30 fps — plenty for a turntable and half the GPU work
    if (this.touch && this.dragId === null) { this.frameParity ^= 1; if (this.frameParity) return; }
    if (this.dragId === null) this.spin += dt * 0.35 * (this.touch ? 2 : 1);
    if (this.model) {
      const a = this.animator; a.play(this.previewAnim, 0.3); if (this.previewMood !== 'neutral') a.setExpression(this.previewMood, 1, 0.5);
      // look at the viewer while facing them
      const facing = Math.cos(this.spin); a.lookWeight = Math.max(0, facing) * 0.7; a.lookYaw = Math.max(-0.6, Math.min(0.6, -Math.sin(this.spin) * 0.8)); a.lookPitch = 0.05;
      a.update(this.touch ? dt * 2 : dt); poseModel(this.model, a.pose); this.model.face.apply(a.faceWeights); this.model.root.rotation.y = this.spin;
    }
    r.render(this.scene, this.cam);
  }

  /* ───────── controls ───────── */
  private renderHead() {
    const h = this.head; clear(h);
    h.append(el('h2', {}, [this.opts.title]));
    if (this.opts.askName) h.append(el('div', { class: 'row' }, [el('label', {}, ['Name']), el('div', { class: 'ctl' }, [el('input', { type: 'text', value: this.name, maxlength: 18, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done', 'aria-label': 'Character name', oninput: (e) => { this.name = (e.target as HTMLInputElement).value.slice(0, 18); }, onkeydown: (e) => { if ((e as KeyboardEvent).key === 'Enter') (e.target as HTMLInputElement).blur(); } })])]));
    h.append(el('div', { class: 'tabs' }, (['body', 'face', 'hair', 'clothes'] as const).map((t) => el('button', { class: t === this.tab ? 'on' : '', onclick: () => { if (this.tab === t) return; this.tab = t; this.renderHead(); this.renderBody(true); } }, [t[0].toUpperCase() + t.slice(1)]))));
  }
  /** Re-renders the option list for the current tab. Keeps the scroll position unless `toTop` is set (tab change). */
  private renderBody(toTop = false) {
    const c = this.body; const keep = toTop ? 0 : c.scrollTop; clear(c);
    const change = (fn: () => void) => { fn(); this.rebuild(); this.renderBody(); };
    const section = (title: string, ...nodes: HTMLElement[]) => c.append(el('h3', {}, [title]), ...nodes);
    const swatches = (colors: string[], current: string, set: (v: string) => void) => el('div', { class: 'swatches' }, colors.map((col) => el('button', { class: `swatch-btn ${col === current ? 'on' : ''}`, style: `background:${col || 'repeating-linear-gradient(45deg,#555 0 4px,#999 4px 8px)'}`, title: col || 'Match hair', 'aria-label': col || 'Match hair', onclick: () => change(() => set(col)) })));
    const options = <T extends string>(list: T[], current: T, set: (v: T) => void) => el('div', { class: 'opt-row' }, list.map((v) => el('button', { class: v === current ? 'on' : '', onclick: () => change(() => set(v)) }, [v])));
    const slider = (label: string, min: number, max: number, step: number, value: number, set: (v: number) => void) => el('div', { class: 'row' }, [el('label', {}, [label]), el('div', { class: 'ctl' }, [el('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: (e) => { set(parseFloat((e.target as HTMLInputElement).value)); this.scheduleRebuild(); } })])]);
    if (this.tab === 'body') {
      section('Presets', el('div', { class: 'opt-row' }, PRESETS.map((p) => el('button', { onclick: () => change(() => Object.assign(this.app, p.app)) }, [p.name]))));
      section('Skin tone', swatches(SKIN_TONES, this.app.skin, (v) => (this.app.skin = v)));
      if (packsEnabled()) section('Body style', options(['pack', 'classic'] as BodyStyle[], playerBodyStyle(), (v) => setPlayerBodyStyle(v)), el('p', { class: 'hint' }, [playerBodyStyle() === 'pack' ? 'The island\'s character pack: your outfit picks the figure, its hair and face are the pack\'s own.' : 'The sculpted classic body: every face, hair and build control applies.']));
      section('Build', slider('Height', 0.88, 1.12, 0.01, this.app.height, (v) => (this.app.height = v)), slider('Build', 0.85, 1.25, 0.01, this.app.build, (v) => (this.app.build = v)), slider('Frame', 0, 1, 0.02, this.app.frame ?? 0.5, (v) => (this.app.frame = v)));
      section('Preview pose', options(['idle', 'walk', 'run', 'wave', 'dance-1', 'sit', 'cheer', 'think'], this.previewAnim, (v) => (this.previewAnim = v)));
      section('Mood', options(MOODS, this.previewMood, (v) => (this.previewMood = v)));
      c.append(el('button', { style: 'margin-top:10px', onclick: () => change(() => { this.app = randomAppearance(new Rng(Math.floor(Math.random() * 1e9)), 'adult', 'casual'); }) }, ['🎲 Randomise']));
    } else if (this.tab === 'face') {
      section('Head shape', options(HEADS, this.app.head, (v) => (this.app.head = v)));
      section('Eyes', swatches(EYE_COLORS, this.app.eyeColor, (v) => (this.app.eyeColor = v)), options(EYE_SHAPES, this.app.eyeShape ?? 'almond', (v) => (this.app.eyeShape = v)), options(['no lashes', 'lashes'] as const, this.app.lashes ? 'lashes' : 'no lashes', (v) => (this.app.lashes = v === 'lashes')));
      section('Brows', options(BROW_SHAPES, this.app.browShape ?? 'soft', (v) => (this.app.browShape = v)), swatches(['', ...HAIR_COLORS.slice(0, 12)], this.app.browColor ?? '', (v) => (this.app.browColor = v || undefined)));
      section('Features', slider('Eye size', 0.85, 1.15, 0.01, this.app.eyeSize ?? 1, (v) => (this.app.eyeSize = v)), slider('Nose', 0.7, 1.3, 0.02, this.app.nose ?? 1, (v) => (this.app.nose = v)), slider('Brow weight', 0, 1, 0.05, this.app.browWeight, (v) => (this.app.browWeight = v)));
      section('Freckles', options(['no', 'yes'] as const, this.app.freckles ? 'yes' : 'no', (v) => (this.app.freckles = v === 'yes')));
      section('Lips', swatches(['#b5675a', '#c1121f', '#e5989b', '#8d3b4a', '#a4746a', '#6d3b3b'], this.app.lips, (v) => (this.app.lips = v)));
      section('Facial hair', options(BEARDS, this.app.facialHair, (v) => (this.app.facialHair = v)));
    } else if (this.tab === 'hair') {
      section('Style', options(HAIRS, this.app.hair, (v) => (this.app.hair = v)));
      section('Colour', swatches(HAIR_COLORS, this.app.hairColor, (v) => (this.app.hairColor = v)));
    } else {
      const slots: Slot[] = this.opts.shopSlots ?? ['top', 'bottom', 'shoes', 'hat', 'glasses', 'accessory'];
      for (const slot of slots) {
        const items = WARDROBE.filter((i) => i.slot === slot && i.ages.includes(this.app.age === 'toddler' ? 'child' : this.app.age) && (!this.opts.owned || this.opts.owned.has(i.id) || this.cart.has(i.id) || (this.opts.shopSlots && (!this.opts.stock || this.opts.stock(i)))));
        const current = this.app[slot];
        const grid = el('div', { class: 'grid' });
        if (slot !== 'top' && slot !== 'shoes') grid.append(el('div', { class: `card ${!current ? 'on' : ''}`, role: 'button', tabindex: 0, onclick: () => change(() => { this.app[slot] = undefined; }) }, [el('div', { class: 'swatch', style: 'background:rgba(255,255,255,0.08)' }), 'None']));
        for (const it of items) {
          const owned = !this.opts.owned || this.opts.owned.has(it.id) || this.cart.has(it.id);
          const price = Math.round(it.price * (this.opts.shopMarkup ?? 1));
          grid.append(el('div', { class: `card ${current === it.id ? 'on' : ''}`, role: 'button', tabindex: 0, onclick: () => {
            if (!owned) { if ((this.opts.money ?? 0) - this.cartTotal() < price) { this.flash('Not enough money'); return; } this.cart.set(it.id, it); this.renderFoot(); }
            change(() => { this.app[slot] = it.id; if (slot === 'top' && (it.length === 'dress' || it.length === 'long')) this.app.bottom = undefined; });
          } }, [
            el('div', { class: 'swatch', style: `background:linear-gradient(135deg, ${it.primary} 60%, ${it.secondary})` }), el('div', {}, [it.name]), owned ? el('div', { class: 'muted' }, [this.opts.owned ? 'Owned' : '']) : el('div', { class: 'price' }, [fmtMoney(price)])
          ]));
        }
        section(slot[0].toUpperCase() + slot.slice(1), grid);
      }
    }
    c.scrollTop = keep;
  }
  private renderFoot() {
    const f = this.foot; clear(f);
    f.append(
      this.opts.onCancel ? el('button', { onclick: () => { this.opts.onCancel?.(); } }, ['Cancel']) : el('span'),
      el('div', { class: 'ctl' }, [
        this.cart.size ? el('span', { class: 'muted' }, [`Cart ${fmtMoney(this.cartTotal())}`]) : el('span'),
        el('button', { class: 'primary', onclick: () => this.finish() }, [this.cart.size ? 'Buy & wear' : 'Done'])
      ])
    );
  }
  private finish() {
    if (this.opts.askName && !this.name.trim()) { this.flash('Pick a name'); return; }
    this.opts.onDone(cloneAppearance(this.app), this.name.trim() || 'Alex', [...this.cart.values()]);
  }
  private cartTotal() { let t = 0; for (const i of this.cart.values()) t += Math.round(i.price * (this.opts.shopMarkup ?? 1)); return t; }
  private flash(msg: string) { const n = el('div', { class: 'toast warn', style: 'position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:2' }, [msg]); this.root.append(n); setTimeout(() => n.remove(), 1600); }
  dispose() {
    this.offPack();
    if (this.disposed) return; this.disposed = true; cancelAnimationFrame(this.raf); document.removeEventListener('visibilitychange', this.onVisibility);
    this.model?.dispose();
    if (this.renderer) { this.renderer.dispose(); try { this.renderer.forceContextLoss(); } catch { /* already gone */ } }
    this.root.remove();
  }
}

/** structuredClone is missing on older phones (iOS < 15.4); appearances are plain JSON-safe data. */
function cloneAppearance(a: Appearance): Appearance { return JSON.parse(JSON.stringify(a)) as Appearance; }
