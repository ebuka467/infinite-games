/**
 * Sky dome, sun/moon lighting, fog, faceted clouds and precipitation. Driven by the
 * clock (time of day) and the weather state each frame.
 */
import * as THREE from 'three';
import { lerp, clamp } from '../core/Random';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';

const skyVert = `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const skyFrag = `
uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform float night; uniform float haze;
varying vec3 vWorld;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
void main(){
  vec3 d = normalize(vWorld - cameraPosition);
  float h = clamp(d.y, -0.1, 1.0);
  vec3 col = mix(horizon, top, pow(max(h,0.0), 0.55));
  float sunAmt = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(sunAmt, 420.0) * 1.6 + pow(sunAmt, 6.0) * 0.18 * (1.0-night));
  // moon
  vec3 moonDir = -sunDir; float m = max(dot(d, moonDir), 0.0);
  col += vec3(0.85,0.9,1.0) * pow(m, 900.0) * night * 1.2;
  // stars
  if (night > 0.02 && d.y > 0.0) { vec3 cell = floor(d * 160.0); float s = hash(cell); if (s > 0.995) col += vec3(0.9) * night * (s-0.995)*160.0 * smoothstep(0.0,0.3,d.y); }
  col = mix(col, horizon, haze * (1.0 - smoothstep(0.0, 0.35, h)));
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.2);
  readonly hemi = new THREE.HemisphereLight(0xbfd9ff, 0x6b7a55, 0.9);
  readonly ambient = new THREE.AmbientLight(0xffffff, 0.12);
  private dome: THREE.Mesh;
  private uniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() }, night: { value: 0 }, haze: { value: 0 } };
  private clouds: THREE.InstancedMesh;
  private cloudSeeds: { x: number; z: number; y: number; s: number; v: number }[] = [];
  private rain: THREE.Points; private rainPositions: Float32Array; private rainMat: THREE.PointsMaterial;
  private tmp = new THREE.Object3D();
  weather: WeatherKind = 'clear';
  private weatherBlend = 0; // 0 clear .. 1 fully overcast
  wind = 0.6;
  lightning = 0;
  private lightningTimer = 0;
  private shadowsEnabled = true;

  constructor(readonly scene: THREE.Scene) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 24, 12), new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    this.group.add(this.dome);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera; cam.left = -90; cam.right = 90; cam.top = 90; cam.bottom = -90; cam.near = 1; cam.far = 600;
    this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.6;
    this.group.add(this.sun, this.sun.target, this.hemi, this.ambient);
    // faceted clouds
    const cloudGeo = new THREE.IcosahedronGeometry(1, 0);
    this.clouds = new THREE.InstancedMesh(cloudGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 1, transparent: true, opacity: 0.92 }), 160);
    this.clouds.castShadow = false; this.clouds.frustumCulled = false;
    for (let i = 0; i < 160; i++) this.cloudSeeds.push({ x: (Math.random() - 0.5) * 9000, z: (Math.random() - 0.5) * 9000, y: 380 + Math.random() * 260, s: 40 + Math.random() * 90, v: 0.6 + Math.random() * 0.8 });
    this.group.add(this.clouds);
    // precipitation
    const count = 2500; this.rainPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.rainPositions.set([(Math.random() - 0.5) * 60, Math.random() * 30, (Math.random() - 0.5) * 60], i * 3);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.PointsMaterial({ color: 0xcfe3ff, size: 0.12, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
    this.rain = new THREE.Points(rg, this.rainMat); this.rain.frustumCulled = false; this.group.add(this.rain);
    scene.fog = new THREE.FogExp2(0xbfd3e6, 0.00045);
    scene.add(this.group);
  }

  /** pre-filtered sky for reflections (see buildEnvironment); null until a renderer has baked it */
  environment: THREE.Texture | null = null;
  /** how bright the reflections should be right now: 1 by day, a sliver by night (set in update) */
  environmentIntensity = 1;
  /**
   * Bake a small, fixed reflection environment: a blue-to-haze sky gradient, a warm ground and a sun. Car paint, chrome
   * and glass pick it up through Mint.reflectSky. One bake per renderer (a few ms on a real GPU); time of day only scales
   * the intensity, which is cheap and close enough for reflections glimpsed on a moving car.
   */
  buildEnvironment(renderer: THREE.WebGLRenderer) {
    if (this.environment) return this.environment;
    try {
      const scene = new THREE.Scene();
      const dome = new THREE.SphereGeometry(50, 32, 16); const col = new Float32Array(dome.attributes.position.count * 3);
      const zenith = new THREE.Color(0x3d7fd9), horizon = new THREE.Color(0xd4e6f7), ground = new THREE.Color(0x707a5a), deep = new THREE.Color(0x3f4536), c = new THREE.Color();
      for (let i = 0; i < col.length / 3; i++) { const y = dome.attributes.position.getY(i) / 50; if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(y, 0.6)); else c.copy(ground).lerp(deep, Math.min(1, -y * 2)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      dome.setAttribute('color', new THREE.BufferAttribute(col, 3));
      scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      const sun = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 15, 13) })); sun.position.set(18, 26, -30); scene.add(sun); // hdr-bright
      const glow = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.3), transparent: true, opacity: 0.35 })); glow.position.copy(sun.position); scene.add(glow);
      const pmrem = new THREE.PMREMGenerator(renderer); const rt = pmrem.fromScene(scene, 0.04, 0.1, 200); pmrem.dispose(); dome.dispose();
      this.environment = rt.texture;
    } catch { this.environment = null; }
    return this.environment;
  }
  setShadows(on: boolean) { this.shadowsEnabled = on; this.sun.castShadow = on; }
  setShadowQuality(size: number) { this.sun.shadow.mapSize.set(size, size); (this.sun.shadow.map as any)?.dispose?.(); (this.sun.shadow as any).map = null; }

  /** @param hour 0..24, @param focus camera/player position, @param fogScale 1 = default distance */
  update(dt: number, hour: number, focus: THREE.Vector3, fogScale: number, reduceMotion: boolean) {
    const targetBlend = this.weather === 'clear' ? 0 : this.weather === 'cloudy' ? 0.55 : this.weather === 'fog' ? 0.7 : this.weather === 'snow' ? 0.8 : this.weather === 'rain' ? 0.85 : 1;
    this.weatherBlend = lerp(this.weatherBlend, targetBlend, 1 - Math.exp(-dt * 0.4));
    const t = (hour - 6) / 12; // 0 sunrise .. 1 sunset
    const elev = Math.sin(t * Math.PI); // -1..1
    const azimuth = t * Math.PI; // east→west
    const sunDir = new THREE.Vector3(Math.cos(azimuth), Math.max(elev, -0.35) + 0.08, Math.sin(azimuth) * 0.35).normalize();
    const daylight = clamp((elev + 0.12) / 0.4, 0, 1);
    const night = 1 - daylight;
    const dusk = clamp(1 - Math.abs(elev) / 0.25, 0, 1) * daylight;
    const over = this.weatherBlend;
    // colours
    const topDay = new THREE.Color(0x2f6fd1).lerp(new THREE.Color(0x7d8ea3), over);
    const horDay = new THREE.Color(0xa9d3f5).lerp(new THREE.Color(0xa7adb6), over);
    const topNight = new THREE.Color(0x05080f), horNight = new THREE.Color(0x141c2b).lerp(new THREE.Color(0x1b1d22), over);
    const duskTint = new THREE.Color(0xff9a5c);
    const top = topNight.clone().lerp(topDay, daylight);
    const horizon = horNight.clone().lerp(horDay, daylight).lerp(duskTint, dusk * 0.55 * (1 - over));
    this.uniforms.top.value.copy(top); this.uniforms.horizon.value.copy(horizon);
    this.uniforms.sunDir.value.copy(sunDir); this.uniforms.night.value = night;
    this.uniforms.sunColor.value.set(0xfff1d6).lerp(new THREE.Color(0xff7a3a), dusk);
    this.uniforms.haze.value = 0.25 + 0.5 * over + (this.weather === 'fog' ? 0.5 : 0);
    // lights
    const sunStrength = (0.15 + 2.3 * daylight) * (1 - 0.72 * over);
    this.sun.intensity = sunStrength; this.sun.color.set(0xfff5e4).lerp(new THREE.Color(0xff9d63), dusk).lerp(new THREE.Color(0x9fb4d8), over * 0.6);
    if (night > 0.6) { this.sun.color.set(0x8fa4cc); this.sun.intensity = 0.18 * (1 - over * 0.5); }
    const lightDir = night > 0.6 ? sunDir.clone().multiplyScalar(-1).setY(Math.abs(sunDir.y) + 0.5).normalize() : sunDir;
    this.sun.position.copy(focus).addScaledVector(lightDir, 260); this.sun.target.position.copy(focus);
    this.sun.castShadow = this.shadowsEnabled && (daylight > 0.05 || night > 0.6);
    this.hemi.intensity = 0.25 + 0.75 * daylight * (1 - 0.3 * over); this.hemi.color.copy(horizon).lerp(new THREE.Color(0xffffff), 0.3); this.hemi.groundColor.set(0x5b6a45).lerp(new THREE.Color(0x1a1d22), night);
    this.ambient.intensity = 0.08 + 0.1 * night + 0.1 * over;
    this.environmentIntensity = (0.1 + 0.9 * daylight) * (1 - 0.45 * over);
    // fog
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(horizon);
    const base = 0.00038 / fogScale;
    fog.density = base * (1 + over * 1.3) * (this.weather === 'fog' ? 4.5 : 1) * (night > 0.5 ? 0.85 : 1);
    // clouds
    const cloudCount = Math.round(lerp(28, 160, over));
    this.clouds.count = cloudCount;
    for (let i = 0; i < cloudCount; i++) {
      const c = this.cloudSeeds[i];
      if (!reduceMotion) { c.x += this.wind * c.v * dt * 6; if (c.x > 4600) c.x = -4600; }
      this.tmp.position.set(c.x, c.y, c.z); this.tmp.scale.set(c.s * 1.6, c.s * 0.45, c.s); this.tmp.rotation.set(0, i * 0.7, 0); this.tmp.updateMatrix();
      this.clouds.setMatrixAt(i, this.tmp.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    const cm = this.clouds.material as THREE.MeshStandardMaterial; cm.color.setScalar(lerp(0.98, 0.42, over)).lerp(new THREE.Color(0x303642), night * 0.8); cm.emissive.set(0xffffff).multiplyScalar(0.05 * daylight);
    // precipitation
    const precip = this.weather === 'rain' ? 0.75 : this.weather === 'storm' ? 1 : this.weather === 'snow' ? 0.6 : 0;
    this.rainMat.opacity = lerp(this.rainMat.opacity, precip * 0.7, 1 - Math.exp(-dt * 2));
    this.rainMat.size = this.weather === 'snow' ? 0.22 : 0.1; this.rainMat.color.set(this.weather === 'snow' ? 0xffffff : 0xcfe3ff);
    if (this.rainMat.opacity > 0.01) {
      this.rain.position.copy(focus);
      const speed = this.weather === 'snow' ? 1.6 : 22; const n = this.rainPositions.length / 3;
      for (let i = 0; i < n; i++) { let y = this.rainPositions[i * 3 + 1] - speed * dt; if (y < -2) y += 30; this.rainPositions[i * 3 + 1] = y; this.rainPositions[i * 3] += (this.weather === 'snow' ? Math.sin(y + i) * 0.4 : this.wind * 2) * dt; if (this.rainPositions[i * 3] > 30) this.rainPositions[i * 3] -= 60; }
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    // lightning
    if (this.weather === 'storm') { this.lightningTimer -= dt; if (this.lightningTimer <= 0) { this.lightning = 1; this.lightningTimer = 4 + Math.random() * 9; } }
    if (this.lightning > 0) { this.ambient.intensity += this.lightning * 1.8; this.lightning = Math.max(0, this.lightning - dt * 6); }
  }
  get daylightFactor(): number { return 1 - this.uniforms.night.value; }
  get nightFactor(): number { return this.uniforms.night.value; }
}
