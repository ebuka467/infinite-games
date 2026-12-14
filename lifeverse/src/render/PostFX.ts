/**
 * The post-processing stack: what turns a flat forward render into a graded frame.
 *
 *   scene ─► ambient occlusion (N8AO: contact shadows under cars, in doorways, between kerb and wall)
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
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, SMAAEffect, SMAAPreset, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { Quality } from '../core/Settings';

export class PostFX {
  readonly composer: EffectComposer;
  private renderPass: RenderPass;
  private ao: N8AOPostPass | null = null;
  private bloom: BloomEffect | null = null;
  private vignette: VignetteEffect | null = null;
  private tone: ToneMappingEffect | null = null;
  private passes: EffectPass[] = [];
  quality: Quality = 'medium';
  /** true while the stack is drawing (false on 'low', where the caller renders directly) */
  get active() { return this.quality !== 'low'; }

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, quality: Quality) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.setQuality(quality);
  }

  /** (Re)builds the passes for a quality tier. The renderer's own tone mapping is switched off while the stack runs (the ToneMappingEffect does it in HDR) and restored for 'low'. */
  setQuality(q: Quality) {
    this.quality = q;
    for (const p of this.passes) { this.composer.removePass(p); p.dispose(); }
    this.passes = [];
    if (this.ao) { this.composer.removePass(this.ao); this.ao.dispose(); this.ao = null; }
    this.bloom = null; this.vignette = null; this.tone = null;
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
    this.composer.addPass(ao); this.ao = ao;
    // bloom: only HDR values (lit emissives, specular sun hits) glow; mipmap blur keeps it soft and cheap
    this.bloom = new BloomEffect({ blendFunction: BlendFunction.ADD, luminanceThreshold: 1.0, luminanceSmoothing: 0.15, mipmapBlur: true, intensity: 0.55, radius: 0.72, levels: q === 'high' ? 8 : 6 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.38 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }); // matches the low-quality renderer path; AgX read washed-out on the pastel city
    const grade = new EffectPass(this.camera, this.bloom, this.vignette, this.tone);
    const aa = new EffectPass(this.camera, new SMAAEffect({ preset: q === 'high' ? SMAAPreset.ULTRA : SMAAPreset.MEDIUM }));
    this.composer.addPass(grade); this.composer.addPass(aa); this.passes.push(grade, aa);
    this.resize();
  }

  /** day/night and weather feed the grade: more glow and a heavier vignette after dark, a flatter look in overcast */
  setMood(night: number, overcast: number) {
    if (this.bloom) this.bloom.intensity = 0.45 + 0.7 * night + 0.1 * overcast;
    if (this.vignette) this.vignette.darkness = 0.34 + 0.18 * night;
    if (this.ao) this.ao.configuration.intensity = (this.quality === 'high' ? 2.6 : 2.2) * (1 - 0.35 * night);
  }
  /** call after the renderer's size or pixel ratio changed (the composer re-reads the drawing buffer size) */
  resize() { const s = this.renderer.getSize(new THREE.Vector2()); this.composer.setSize(s.x, s.y, false); }
  render(dt: number) { this.composer.render(dt); }
  dispose() { this.composer.dispose(); }
}
