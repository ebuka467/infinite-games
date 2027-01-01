/**
 * The post-processing stack: what turns a flat forward render into a graded frame.
 *
 *   scene ─► ambient occlusion (N8AO: contact shadows under cars, in doorways, between kerb and wall)
 *         ─► god rays: the sun disc (Sky.sunMesh) scattered in screen space, so low sun streams between the towers
 *         ─► bloom on anything brighter than white (neon, lit windows, the sun on car paint, headlights)
 *         ─► filmic tone mapping (AgX — soft highlights, no clipped skies) and a light vignette
 *         ─► SMAA edge anti-aliasing
 *
 * The frame buffers are half-float so the bloom threshold is real HDR luminance rather than an 8-bit clip.
 * Quality 'low' skips the stack entirely (Game renders straight to the canvas with the renderer's own ACES curve);
 * 'medium' runs the occlusion at half resolution; 'high' at full. Everything is tuned from `setQuality`, and
 * `setMood` lets the day/night cycle breathe into the grade (more glow after dark, a touch more vignette).
 */
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, ShaderPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, SMAAEffect, SMAAPreset, BlendFunction, HueSaturationEffect, BrightnessContrastEffect, GodRaysEffect, KernelSize } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { Quality } from '../core/Settings';

/** A NaN / Inf guard between the scene and the bloom. One bad fragment — a degenerate sliver of far geometry whose
 *  derivative normal comes out NaN, a specular spike past the half-float range — would otherwise be smeared by the bloom's
 *  mip chain into a black rectangle a third of the screen wide. Bad texels become black; anything brighter than 64 is clamped. */
function nanGuard() {
  return new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { inputBuffer: { value: null } }, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: 'uniform sampler2D inputBuffer; varying vec2 vUv; void main() { vec4 c = texture2D(inputBuffer, vUv); gl_FragColor = (any(isnan(c)) || any(isinf(c))) ? vec4(0.0, 0.0, 0.0, 1.0) : clamp(c, vec4(0.0), vec4(64.0)); }',
  }), 'inputBuffer');
}

export class PostFX {
  readonly composer: EffectComposer;
  private renderPass: RenderPass;
  private guard: ShaderPass | null = null;
  private ao: N8AOPostPass | null = null;
  private bloom: BloomEffect | null = null;
  private vignette: VignetteEffect | null = null;
  private tone: ToneMappingEffect | null = null;
  private godRays: GodRaysEffect | null = null;
  private sun: THREE.Mesh | null = null;
  private passes: EffectPass[] = [];
  quality: Quality = 'medium';
  /** scales the god rays (0 switches them off): a settings toggle and a diagnostics knob */
  godRaysScale = 1;
  /** the frame-rate governor switches the ambient occlusion off before it touches the resolution; the pass stays built so it comes back for free */
  private _aoOn = true;
  get aoOn() { return this._aoOn; }
  setAO(on: boolean) { this._aoOn = on; if (this.ao) this.ao.enabled = on; }
  /** true while the stack is drawing (false on 'low', where the caller renders directly) */
  get active() { return this.quality !== 'low'; }

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, quality: Quality, sun: THREE.Mesh | null = null) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.sun = sun;
    this.setQuality(quality);
  }

  /** (Re)builds the passes for a quality tier. The renderer's own tone mapping is switched off while the stack runs (the ToneMappingEffect does it in HDR) and restored for 'low'. */
  setQuality(q: Quality) {
    this.quality = q;
    for (const p of this.passes) { this.composer.removePass(p); p.dispose(); }
    this.passes = [];
    if (this.ao) { this.composer.removePass(this.ao); this.ao.dispose(); this.ao = null; }
    if (this.guard) { this.composer.removePass(this.guard); this.guard.dispose(); this.guard = null; }
    this.bloom = null; this.vignette = null; this.tone = null; this.godRays = null;
    if (q === 'low') { // back to drawing straight on the canvas: the renderer's own curve, full viewport, no scissor left behind by a pass
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.setRenderTarget(null); const s = this.renderer.getSize(new THREE.Vector2()); this.renderer.setViewport(0, 0, s.x, s.y); this.renderer.setScissorTest(false); return;
    }
    this.renderer.toneMapping = THREE.NoToneMapping;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    // ambient occlusion: a 1.6 m radius reads as contact shadow at street scale without smearing whole facades
    const ao = new N8AOPostPass(this.scene, this.camera, size.x, size.y);
    ao.configuration.aoRadius = 1.6; ao.configuration.distanceFalloff = 0.6; ao.configuration.intensity = q === 'high' ? 2.6 : 2.2;
    ao.configuration.color = new THREE.Color(0.02, 0.02, 0.04); ao.configuration.halfRes = q !== 'high'; ao.configuration.screenSpaceRadius = false;
    ao.setQualityMode(q === 'high' ? 'High' : 'Medium');
    ao.enabled = this._aoOn; this.composer.addPass(ao); this.ao = ao;
    this.guard = nanGuard(); this.composer.addPass(this.guard);
    // bloom: only HDR values (lit emissives, specular sun hits) glow; mipmap blur keeps it soft and cheap
    this.bloom = new BloomEffect({ blendFunction: BlendFunction.ADD, luminanceThreshold: 1.0, luminanceSmoothing: 0.15, mipmapBlur: true, intensity: 0.55, radius: 0.72, levels: q === 'high' ? 8 : 6 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.38 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }); // matches the low-quality renderer path; AgX read washed-out on the pastel city
    // a film grade after the tone curve: a touch more contrast and saturation so the city reads punchy rather than pastel
    const punch = new BrightnessContrastEffect({ brightness: 0.0, contrast: 0.07 }); const colour = new HueSaturationEffect({ saturation: 0.09 });
    // god rays: the sun disc is masked by the scene depth and smeared radially, so whatever the skyline leaves uncovered streams
    // through; half resolution and a small blur keep it a soft haze rather than a stripe pattern. Faded by setMood with the sun.
    if (this.sun) this.godRays = new GodRaysEffect(this.camera, this.sun as THREE.Mesh, { blendFunction: BlendFunction.SCREEN, samples: q === 'high' ? 60 : 36, density: 0.96, decay: 0.93, weight: 0.14, exposure: 0.35, clampMax: 0.9, resolutionScale: q === 'high' ? 0.5 : 0.35, kernelSize: KernelSize.SMALL, blur: true });
    const grade = new EffectPass(this.camera, ...(this.godRays ? [this.godRays] : []), this.bloom, this.vignette, this.tone, punch, colour);
    const aa = new EffectPass(this.camera, new SMAAEffect({ preset: q === 'high' ? SMAAPreset.ULTRA : SMAAPreset.MEDIUM }));
    this.composer.addPass(grade); this.composer.addPass(aa); this.passes.push(grade, aa);
    this.resize();
  }

  /** day/night and weather feed the grade: more glow and a heavier vignette after dark, a flatter look in overcast; the god
   *  rays follow how much sun there is (strongest low in a clear sky, gone at night and under cloud) */
  setMood(night: number, overcast: number, sun = 1 - night) {
    if (this.bloom) this.bloom.intensity = 0.45 + 0.7 * night + 0.1 * overcast;
    if (this.vignette) this.vignette.darkness = 0.34 + 0.18 * night;
    if (this.ao) this.ao.configuration.intensity = (this.quality === 'high' ? 2.6 : 2.2) * (1 - 0.35 * night);
    if (this.godRays) { const k = Math.max(0, Math.min(1, sun)) * this.godRaysScale; this.godRays.blendMode.opacity.value = k; this.godRays.blendMode.blendFunction = k > 0.01 ? BlendFunction.SCREEN : BlendFunction.SKIP; }
  }
  /** call after the renderer's size or pixel ratio changed (the composer re-reads the drawing buffer size) */
  resize() { const s = this.renderer.getSize(new THREE.Vector2()); this.composer.setSize(s.x, s.y, false); }
  render(dt: number) { this.composer.render(dt); }
  dispose() { this.composer.dispose(); }
}
