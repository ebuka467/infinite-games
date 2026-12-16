/** Sea + lake surfaces: faceted animated near plane and a flat far plane. */
import * as THREE from 'three';
import { LAKES, SEA_LEVEL } from '../world/WorldMap';
import { guardFlat } from './Materials';

export class Water {
  readonly group = new THREE.Group();
  private near: THREE.Mesh; private far: THREE.Mesh;
  private uniforms = { uTime: { value: 0 }, uAmp: { value: 0.35 } };
  private material: THREE.MeshStandardMaterial;

  constructor() {
    this.material = new THREE.MeshStandardMaterial({ color: 0x2f7fb6, flatShading: true, roughness: 0.25, metalness: 0.15, transparent: true, opacity: 0.86, side: THREE.DoubleSide });
    this.material.userData.shared = true;
    const uniforms = this.uniforms;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uAmp = uniforms.uAmp;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uAmp;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float w = sin(wp.x * 0.11 + uTime * 1.1) * 0.5 + sin(wp.z * 0.09 - uTime * 0.9) * 0.4 + sin((wp.x + wp.z) * 0.05 + uTime * 0.6) * 0.6;
          transformed.y += w * uAmp;`);
    };
    guardFlat(this.material);
    const nearGeo = new THREE.PlaneGeometry(1400, 1400, 110, 110); nearGeo.rotateX(-Math.PI / 2);
    this.near = new THREE.Mesh(nearGeo, this.material); this.near.receiveShadow = true; this.near.renderOrder = 2;
    const farGeo = new THREE.PlaneGeometry(26000, 26000, 1, 1); farGeo.rotateX(-Math.PI / 2);
    this.far = new THREE.Mesh(farGeo, new THREE.MeshStandardMaterial({ color: 0x2b78ae, roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.9 })); this.far.renderOrder = 1;
    this.far.position.y = SEA_LEVEL - 0.45;
    this.group.add(this.near, this.far);
    for (const lake of LAKES) {
      const g = new THREE.CircleGeometry(lake.r + 24, 40); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, guardFlat(new THREE.MeshStandardMaterial({ color: 0x3a8ab8, flatShading: true, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 })));
      m.position.set(lake.x, lake.level - 0.05, lake.z); m.renderOrder = 2;
      this.group.add(m);
    }
  }
  update(dt: number, focus: THREE.Vector3, reduceMotion: boolean, storm: number) {
    if (!reduceMotion) this.uniforms.uTime.value += dt;
    this.uniforms.uAmp.value = 0.3 + storm * 0.6;
    this.near.position.set(Math.round(focus.x / 20) * 20, SEA_LEVEL, Math.round(focus.z / 20) * 20);
    this.far.position.x = focus.x; this.far.position.z = focus.z;
  }
  setNightTint(night: number) { this.material.color.set(0x2f7fb6).lerp(new THREE.Color(0x0d1a2a), night * 0.8); }
}
