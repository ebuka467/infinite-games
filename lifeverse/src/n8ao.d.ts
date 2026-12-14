/** Minimal typings for n8ao's postprocessing-compatible pass (the package ships none). */
declare module 'n8ao' {
  import type * as THREE from 'three';
  import { Pass } from 'postprocessing';
  export interface N8AOConfiguration {
    aoRadius: number; distanceFalloff: number; intensity: number; color: THREE.Color; screenSpaceRadius: boolean; colorMultiply: boolean; aoTones: number;
    aoSamples: number; denoiseSamples: number; denoiseRadius: number; denoiseIterations: number; neuralDenoise: boolean; halfRes: boolean;
    accumulate: boolean; gammaCorrection: boolean; autoRenderBeauty: boolean; transparencyAware: boolean; stencil: boolean; biasOffset: number; biasMultiplier: number; depthMips: boolean; renderMode: number;
  }
  export class N8AOPostPass extends Pass {
    constructor(scene: THREE.Scene, camera: THREE.Camera, width?: number, height?: number);
    configuration: N8AOConfiguration;
    setQualityMode(mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra' | 'Neural-Performance' | 'Neural-Low' | 'Neural-Medium' | 'Neural-High'): void;
    setSize(width: number, height: number): void;
    dispose(): void;
  }
}
