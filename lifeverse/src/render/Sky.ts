/**
 * Sky dome, sun/moon lighting, fog, soft billboard clouds and precipitation. Driven by the
 * clock (time of day) and the weather state each frame.
 *
 * The look is a clean, bright "sunny island" palette: a saturated blue zenith fading to a pale,
 * hazy horizon, a warm sun with a soft halo, long golden-hour ramps instead of a hard switch to
 * night, and a deep navy (never black) night with stars and moonlight. The pre-filtered
 * environment doubles as scene.environment so every material picks up a little sky light.
 */
import * as THREE from 'three';
import { lerp, clamp, smoothstep } from '../core/Random';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';

/** sunrise / sunset in clock hours (sun elevation 0) */
export const SUNRISE = 6.2, SUNSET = 18.8;

const skyVert = `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const skyFrag = `
uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 moonDir; uniform vec3 sunColor; uniform vec3 duskColor;
uniform float night; uniform float haze; uniform float dusk; uniform float sunGlow;
varying vec3 vWorld;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
void main(){
  vec3 d = normalize(vWorld - cameraPosition);
  float h = d.y;
  float up = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 col = mix(horizon, zenith, up);
  col = mix(col, ground, smoothstep(0.0, -0.06, h));
  // sun: broad forward scatter, a tighter halo and the disc itself (HDR bright so it blooms)
  float cosA = max(dot(d, sunDir), 0.0);
  float glow = pow(cosA, 2.5) * 0.10 + pow(cosA, 12.0) * 0.30 + pow(cosA, 90.0) * 0.5;
  col += sunColor * glow * sunGlow;
  // golden hour: warm band hugging the horizon, strongest towards the sun
  float band = exp(-abs(h) * 7.0);
  vec2 dh = normalize(d.xz + vec2(1e-4)); vec2 sh = normalize(sunDir.xz + vec2(1e-4));
  float sunSide = 0.5 + 0.5 * dot(dh, sh);
  col = mix(col, duskColor, dusk * band * (0.25 + 0.75 * sunSide));
  col += sunColor * smoothstep(0.99935, 0.99965, cosA) * 3.5 * (1.0 - night);
  // moon + stars
  float m = max(dot(d, moonDir), 0.0);
  col += vec3(0.86, 0.9, 1.0) * (smoothstep(0.99955, 0.99975, m) * 1.6 + pow(m, 40.0) * 0.10) * night;
  if (night > 0.02 && h > 0.0) {
    vec3 cell = floor(d * 240.0); float s = hash(cell);
    float star = smoothstep(0.9935, 1.0, s) * (0.45 + 0.55 * hash(cell + 3.1));
    col += vec3(0.78, 0.84, 0.95) * star * night * smoothstep(0.0, 0.2, h);
  }
  col = mix(col, horizon, haze * (1.0 - smoothstep(0.0, 0.28, h)));
  col += (hash(floor(d * 900.0)) - 0.5) / 200.0; // dither against banding
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** soft cumulus silhouette painted once into a canvas: a wide flat base with rounded tops */
function cloudTexture(seed: number): THREE.Texture {
  const w = 256, h = 128; const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    let s = seed * 9301 + 49297; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const puffs: [number, number, number][] = [];
    const n = 9 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) { const t = i / (n - 1); const x = 0.14 + t * 0.72 + (rnd() - 0.5) * 0.06; const r = (0.11 + rnd() * 0.08) * (1 - Math.abs(t - 0.5) * 0.9); const y = 0.66 - r * 0.9 - rnd() * 0.08; puffs.push([x * w, y * h, r * w]); }
    for (let i = 0; i < 5; i++) { const x = 0.2 + rnd() * 0.6; puffs.push([x * w, 0.62 * h, (0.1 + rnd() * 0.06) * w]); }
    for (const [x, y, r] of puffs) {
      const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.55, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // flatten the base: fade everything below the base line
    const grad = ctx.createLinearGradient(0, 0.62 * h, 0, 0.8 * h); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = grad; ctx.fillRect(0, 0.6 * h, w, 0.4 * h); ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 1; tex.needsUpdate = true;
  return tex;
}

export class Sky {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.4);
  readonly hemi = new THREE.HemisphereLight(0xcfe3ff, 0x8a8468, 0.8);
  readonly ambient = new THREE.AmbientLight(0xffffff, 0.1);
  private dome: THREE.Mesh;
  private uniforms = {
    zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonDir: { value: new THREE.Vector3(0, -1, 0) }, sunColor: { value: new THREE.Color() }, duskColor: { value: new THREE.Color(0xffa06a) },
    night: { value: 0 }, haze: { value: 0 }, dusk: { value: 0 }, sunGlow: { value: 1 }
  };
  private clouds: THREE.InstancedMesh[] = [];
  private cloudMats: THREE.MeshBasicMaterial[] = [];
  private cloudSeeds: { x: number; z: number; y: number; s: number; v: number; set: number; slot: number }[] = [];
  private rain: THREE.Points; private rainPositions: Float32Array; private rainMat: THREE.PointsMaterial;
  private tmp = new THREE.Object3D();
  weather: WeatherKind = 'clear';
  /** how soaked the ground is, 0..1: climbs over a minute of rain, dries over a few minutes after */ wetness = 0;
  private weatherBlend = 0; // 0 clear .. 1 fully overcast
  wind = 0.6;
  lightning = 0;
  private lightningTimer = 0;
  private shadowsEnabled = true;
  /** current sun elevation (sine of the angle above the horizon, -1..1) — read by anything that wants golden hour */
  elevation = 1;
  /** the sun as geometry: an HDR disc that follows the camera along the sun direction. The sky shader paints its own disc;
   *  this one exists for the post stack — the god-rays pass scatters whatever of it the buildings leave uncovered. */
  readonly sunMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** daylight 0..1 and how much of the sun the weather hides — read by the post stack each frame */
  daylight = 1; sunVisible = 1;

  constructor(readonly scene: THREE.Scene) {
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.4), fog: false, transparent: true, depthWrite: false, toneMapped: false }));
    this.sunMesh.scale.setScalar(78); this.sunMesh.frustumCulled = false; this.sunMesh.renderOrder = -9; // 1.7° across at 2600 m: just over the shader's own disc, so the two read as one sun
    this.group.add(this.sunMesh);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 16), new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    this.group.add(this.dome);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    // the shadow frustum is pushed ahead of the camera each frame (see update), so ±75 m covers what is on screen at street level
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera; cam.left = -75; cam.right = 75; cam.top = 75; cam.bottom = -75; cam.near = 1; cam.far = 600;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.35; this.sun.shadow.radius = 3;
    this.group.add(this.sun, this.sun.target, this.hemi, this.ambient);
    // soft billboard clouds: two silhouettes, each an instanced plane that turns to face the viewer
    const CLOUDS = 150;
    const geo = new THREE.PlaneGeometry(2, 1); geo.translate(0, 0.25, 0);
    for (let set = 0; set < 2; set++) {
      const mat = new THREE.MeshBasicMaterial({ map: cloudTexture(set + 1), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, opacity: 0.95 });
      mat.userData.shared = true;
      const im = new THREE.InstancedMesh(geo, mat, CLOUDS); im.frustumCulled = false; im.renderOrder = -5; im.castShadow = false; im.receiveShadow = false;
      this.clouds.push(im); this.cloudMats.push(mat); this.group.add(im);
    }
    for (let i = 0; i < CLOUDS * 2; i++) this.cloudSeeds.push({ x: (Math.random() - 0.5) * 9000, z: (Math.random() - 0.5) * 9000, y: 420 + Math.random() * 320, s: 160 + Math.random() * 260, v: 0.6 + Math.random() * 0.8, set: i % 2, slot: Math.floor(i / 2) });
    // precipitation
    const count = 2500; this.rainPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.rainPositions.set([(Math.random() - 0.5) * 60, Math.random() * 30, (Math.random() - 0.5) * 60], i * 3);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.PointsMaterial({ color: 0xcfe3ff, size: 0.12, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
    this.rain = new THREE.Points(rg, this.rainMat); this.rain.frustumCulled = false; this.group.add(this.rain);
    scene.fog = new THREE.FogExp2(0xcfe3f5, 0.00045);
    scene.add(this.group);
  }

  /** pre-filtered sky for reflections (see buildEnvironment); null until a renderer has baked it */
  environment: THREE.Texture | null = null;
  private renderer: THREE.WebGLRenderer | null = null; private pmrem: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene | null = null; private envSun: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null; private envTarget: THREE.WebGLRenderTarget | null = null;
  private envHour = -99; private envOver = -1; private envAt = -1e9; private envListeners: ((env: THREE.Texture | null) => void)[] = [];
  private lastHour = 12;
  /** called with every new bake (the first one too, if it has happened): hand the texture to the materials that mirror the sky */
  onEnvironment(fn: (env: THREE.Texture | null) => void) { this.envListeners.push(fn); if (this.environment) fn(this.environment); }
  /** how bright the reflections should be right now: 1 by day, a sliver by night (set in update) */
  environmentIntensity = 1;
  /**
   * The reflection environment is the sky itself: the sky dome's shader (same uniforms, so the same colours, sun and dusk
   * band as the one on screen) rendered into a small cube map and pre-filtered. Car paint, chrome and glass pick it up through
   * Mint.reflectSky / Materials.setSurfaceEnvironment, and the whole scene uses it as scene.environment, so every surface is
   * lit a little by the sky it stands under — blue at noon, amber at sunset, navy at night. Re-baked as the clock moves
   * (every quarter hour of game time, or when the weather turns), a couple of milliseconds each time on a real GPU.
   */
  buildEnvironment(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer; this.bakeEnvironment(true); return this.environment;
  }
  private bakeEnvironment(force: boolean) {
    const renderer = this.renderer; if (!renderer) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now(); const over = this.weatherBlend;
    const gap = Math.abs(this.envHour - this.lastHour); const hourGap = Math.min(gap, 24 - gap);
    if (!force && (now - this.envAt < 2500 || (hourGap < 0.25 && Math.abs(over - this.envOver) < 0.08))) return;
    try {
      if (!this.envScene) {
        this.envScene = new THREE.Scene();
        const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.dome.material); dome.frustumCulled = false; this.envScene.add(dome);
        // a fatter, brighter sun than the shader's pin-point disc, so the pre-filtered mips keep a proper highlight for car paint
        this.envSun = new THREE.Mesh(new THREE.SphereGeometry(4.5, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 13, 11), toneMapped: false })); this.envScene.add(this.envSun);
        const glow = new THREE.Mesh(new THREE.SphereGeometry(11, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.3, 1.1), transparent: true, opacity: 0.3, toneMapped: false })); this.envSun.add(glow);
      }
      const sunDir = this.uniforms.sunDir.value; const strength = this.daylight * (1 - 0.9 * over);
      this.envSun!.position.copy(sunDir).multiplyScalar(90); this.envSun!.visible = strength > 0.02;
      this.envSun!.material.color.copy(this.uniforms.sunColor.value).multiplyScalar(14 * strength);
      this.pmrem ??= new THREE.PMREMGenerator(renderer);
      const rt = this.pmrem.fromScene(this.envScene, 0.03, 0.1, 300, { size: 128 });
      const old = this.envTarget; this.envTarget = rt; this.environment = rt.texture;
      this.scene.environment = this.environment;
      for (const fn of this.envListeners) fn(this.environment);
      old?.dispose();
      this.envHour = this.lastHour; this.envOver = over; this.envAt = now;
    } catch { this.environment = null; }
  }
  /** where the camera looks (x/z): the shadow frustum is centred a little that way so the view ahead gets the detail */
  private shadowAhead = new THREE.Vector2();
  lookAhead(dirX: number, dirZ: number) { if (dirX || dirZ) this.shadowAhead.set(dirX, dirZ).normalize().multiplyScalar(30); }
  setShadows(on: boolean) { this.shadowsEnabled = on; this.sun.castShadow = on; }
  setShadowQuality(size: number) { this.sun.shadow.mapSize.set(size, size); (this.sun.shadow.map as any)?.dispose?.(); (this.sun.shadow as any).map = null; }

  /** sun elevation (sine) and the unit direction towards the sun for a clock hour */
  static solar(hour: number): { elev: number; dir: THREE.Vector3; t: number } {
    const dayLen = SUNSET - SUNRISE;
    const h = ((hour % 24) + 24) % 24;
    let t: number, elev: number;
    if (h >= SUNRISE && h <= SUNSET) { t = (h - SUNRISE) / dayLen; elev = Math.sin(t * Math.PI) * 0.93; }
    else { const nt = ((h - SUNSET + 24) % 24) / (24 - dayLen); t = 1 + nt; elev = -Math.sin(nt * Math.PI) * 0.9; }
    const az = Math.min(t, 1) * Math.PI; // east → west across the southern sky
    const dir = new THREE.Vector3(Math.cos(az), Math.max(elev, -0.25), 0.42 * Math.sin(az) + 0.12).normalize();
    return { elev, dir, t };
  }

  /** @param hour 0..24, @param focus camera/player position, @param fogScale 1 = default distance */
  update(dt: number, hour: number, focus: THREE.Vector3, fogScale: number, reduceMotion: boolean) {
    const targetBlend = this.weather === 'clear' ? 0 : this.weather === 'cloudy' ? 0.55 : this.weather === 'fog' ? 0.7 : this.weather === 'snow' ? 0.8 : this.weather === 'rain' ? 0.85 : 1;
    this.weatherBlend = lerp(this.weatherBlend, targetBlend, 1 - Math.exp(-dt * 0.4));
    const { elev, dir: sunDir, t } = Sky.solar(hour);
    this.elevation = elev; this.lastHour = hour;
    const daylight = smoothstep(-0.09, 0.16, elev); this.daylight = daylight;
    const night = 1 - daylight;
    const dusk = (1 - smoothstep(0, 0.32, Math.abs(elev))) * (0.35 + 0.65 * daylight);
    const over = this.weatherBlend;
    const low = 1 - smoothstep(0.1, 0.45, elev); // sun low in the sky → warmer light
    // moon: opposite side, its own gentle arc
    const moonDir = new THREE.Vector3(-sunDir.x, Math.max(0.25, -elev + 0.3), -sunDir.z * 0.6 + 0.3).normalize();
    // colours (sRGB → linear via Color)
    const zenDay = new THREE.Color(0x2f7fe0).lerp(new THREE.Color(0x8e9cab), over);
    const horDay = new THREE.Color(0xd6ebfa).lerp(new THREE.Color(0xb9c1c9), over);
    const gndDay = new THREE.Color(0xb7cbd9).lerp(new THREE.Color(0xa7adb3), over);
    const zenNight = new THREE.Color(0x060b1a).lerp(new THREE.Color(0x0b0d14), over), horNight = new THREE.Color(0x1b2743).lerp(new THREE.Color(0x1a1d24), over), gndNight = new THREE.Color(0x141a28);
    const zenith = zenNight.clone().lerp(zenDay, daylight);
    const horizon = horNight.clone().lerp(horDay, daylight).lerp(new THREE.Color(0xffc48a), dusk * 0.45 * (1 - over));
    const ground = gndNight.clone().lerp(gndDay, daylight);
    const u = this.uniforms;
    u.zenith.value.copy(zenith); u.horizon.value.copy(horizon); u.ground.value.copy(ground);
    u.sunDir.value.copy(sunDir); u.moonDir.value.copy(moonDir); u.night.value = night;
    u.sunColor.value.set(0xfff4e0).lerp(new THREE.Color(0xff8a3c), low * 0.8);
    u.duskColor.value.set(0xffa868).lerp(new THREE.Color(0xff6a7a), clamp(-elev * 4, 0, 1) * 0.5);
    u.dusk.value = dusk * (1 - over * 0.8);
    u.haze.value = 0.22 + 0.5 * over + (this.weather === 'fog' ? 0.5 : 0);
    u.sunGlow.value = (1 - over * 0.85) * daylight;
    // lights
    const sunStrength = (0.1 + 2.5 * daylight) * (1 - 0.7 * over) * (1 - low * 0.35);
    this.sun.intensity = sunStrength;
    this.sun.color.set(0xfff6e8).lerp(new THREE.Color(0xffa060), low * 0.75).lerp(new THREE.Color(0xa9bbd6), over * 0.6);
    if (night > 0.65) { this.sun.color.set(0x8fa6d6); this.sun.intensity = 0.22 * (1 - over * 0.5); }
    const lightDir = night > 0.65 ? moonDir : sunDir.clone().setY(Math.max(sunDir.y, 0.12)).normalize();
    // the shadow frustum follows the focus, slid a little along the view so more of what is in front of the camera is covered
    const ahead = this.shadowAhead; this.sun.position.set(focus.x + ahead.x, focus.y, focus.z + ahead.y).addScaledVector(lightDir, 260); this.sun.target.position.set(focus.x + ahead.x, focus.y, focus.z + ahead.y);
    this.sun.castShadow = this.shadowsEnabled && (daylight > 0.05 || night > 0.65);
    // the sun disc for the god-rays pass: along the sun direction, far out but inside the camera's range; hidden once it has set
    this.sunVisible = (1 - over * 0.85) * daylight;
    this.sunMesh.visible = elev > -0.08 && this.sunVisible > 0.02;
    this.sunMesh.position.copy(focus).addScaledVector(sunDir, 2600);
    this.sunMesh.material.color.copy(this.uniforms.sunColor.value).multiplyScalar(8 * this.sunVisible); this.sunMesh.material.opacity = Math.min(1, this.sunVisible * 1.5); // HDR enough to tone-map to white
    this.hemi.intensity = 0.3 + 0.55 * daylight * (1 - 0.25 * over);
    this.hemi.color.copy(horizon).lerp(new THREE.Color(0xffffff), 0.25); this.hemi.groundColor.set(0x8d8466).lerp(new THREE.Color(0x1c2230), night);
    this.ambient.intensity = 0.06 + 0.16 * night + 0.1 * over;
    // the baked environment already carries the time of day (see bakeEnvironment); only a gentle trim with the weather here
    this.environmentIntensity = (0.55 + 0.45 * daylight) * (1 - 0.3 * over);
    if (this.scene.environment) this.scene.environmentIntensity = 0.42 * (0.6 + 0.4 * daylight) * (1 - 0.3 * over);
    this.bakeEnvironment(false);
    // fog: a little of the sky, a little of the horizon haze
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(horizon).lerp(zenith, 0.12 * daylight);
    const base = 0.00038 / fogScale;
    fog.density = base * (1 + over * 1.3) * (this.weather === 'fog' ? 4.5 : 1) * (night > 0.5 ? 0.8 : 1);
    // clouds: count follows the weather; each sprite turns to face the viewer and drifts with the wind
    const perSet = Math.round(lerp(22, 150, over));
    const yaw = (x: number, z: number) => Math.atan2(focus.x - x, focus.z - z);
    for (const c of this.cloudSeeds) {
      if (c.slot >= perSet) continue;
      if (!reduceMotion) { c.x += this.wind * c.v * dt * 6; if (c.x > 4600) c.x = -4600; }
      this.tmp.position.set(c.x, c.y, c.z); this.tmp.scale.set(c.s, c.s * 0.5, 1); this.tmp.rotation.set(0, yaw(c.x, c.z), 0); this.tmp.updateMatrix();
      this.clouds[c.set].setMatrixAt(c.slot, this.tmp.matrix);
    }
    for (const im of this.clouds) { im.count = perSet; im.instanceMatrix.needsUpdate = true; }
    const cloudTint = new THREE.Color(0xffffff).lerp(new THREE.Color(0x6f7782), over * 0.8).lerp(new THREE.Color(0xffb493), dusk * 0.5 * (1 - over)).lerp(new THREE.Color(0x2a3140), night * 0.9);
    for (const m of this.cloudMats) { m.color.copy(cloudTint); m.opacity = 0.92 - over * 0.1; }
    // precipitation
    const precip = this.weather === 'rain' ? 0.75 : this.weather === 'storm' ? 1 : this.weather === 'snow' ? 0.6 : 0;
    { const target = this.weather === 'rain' ? 0.85 : this.weather === 'storm' ? 1 : 0; this.wetness = lerp(this.wetness, target, 1 - Math.exp(-dt * (target > this.wetness ? 1 / 40 : 1 / 150))); }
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
    void t;
  }
  get daylightFactor(): number { return 1 - this.uniforms.night.value; }
  get nightFactor(): number { return this.uniforms.night.value; }
}
