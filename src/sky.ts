import * as THREE from 'three';
import { LU } from './lighting';
import { VoxelModel, EMISSIVE } from './voxelmodel';
import { Simplex, lerp, smoothstep, clamp } from './noise';
import type { World } from './world';

export type Weather = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';
export const WEATHER_NAMES: Record<Weather, string> = { clear: 'Klar', cloudy: 'Bewölkt', fog: 'Neblig', rain: 'Regen', storm: 'Gewitter', snow: 'Schnee' };
const WEATHER_PARAMS: Record<Weather, { cloud: number; rain: number; snow: number; fog: number; dark: number; rays: number }> = {
  clear: { cloud: 0.28, rain: 0, snow: 0, fog: 0, dark: 0, rays: 1 },
  cloudy: { cloud: 0.62, rain: 0, snow: 0, fog: 0.12, dark: 0.25, rays: 0.9 },
  fog: { cloud: 0.5, rain: 0, snow: 0, fog: 1, dark: 0.25, rays: 0.5 },
  rain: { cloud: 0.78, rain: 1, snow: 0, fog: 0.45, dark: 0.5, rays: 0.35 },
  storm: { cloud: 0.92, rain: 1.6, snow: 0, fog: 0.55, dark: 0.78, rays: 0.15 },
  snow: { cloud: 0.7, rain: 0, snow: 1, fog: 0.55, dark: 0.35, rays: 0.4 },
};

const col = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export class Sky {
  group = new THREE.Group();
  time = 0.36; // 0..1, 0 = midnight
  dayLength = 20 * 60;
  weather: Weather = 'clear';
  autoWeather = true;
  private nextWeatherChange = 240;
  w = { ...WEATHER_PARAMS.clear };
  sunDir = new THREE.Vector3();
  lightDir = new THREE.Vector3(); // sun or moon (for rays)
  rayStrength = 1;
  rayColor = new THREE.Color();
  horizon = new THREE.Color();
  zenith = new THREE.Color();
  isNight = false;
  private dome: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;
  private sun: THREE.Mesh;
  private moon: THREE.Mesh;
  private stars: THREE.Points;
  private clouds: THREE.InstancedMesh;
  private cloudMat: THREE.ShaderMaterial;
  private cloudNoise = new Simplex(99);
  private cloudTimer = 0;
  private wind = 0;
  private rain: THREE.InstancedMesh;
  private rainPos: Float32Array;
  private rainCount: number;
  private dummy = new THREE.Object3D();
  private bolt: THREE.Mesh;
  private boltTimer = 0;
  private nextLightning = 6;
  flash = 0;
  onThunder?: (dist: number) => void;
  onSplash?: (x: number, y: number, z: number) => void;
  inColdBiome = false;

  constructor(private world: World, quality: number) {
    // sky dome
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: LU.uSunDir, uSunCol: { value: new THREE.Color() }, uGlow: { value: 1 } },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow; varying vec3 vD;
        void main(){ float h = clamp(vD.y, -0.2, 1.0); vec3 c = mix(uHorizon, uZenith, pow(max(h,0.0), 0.55));
          if (h < 0.0) c = mix(uHorizon, uHorizon*0.6, -h*5.0);
          float s = max(dot(vD, uSunDir), 0.0); c += uSunCol * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 0.6) * uGlow;
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), this.domeMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    // voxel sun & moon
    const sunM = new VoxelModel(8, 8, 8);
    sunM.box(0, 0, 0, 7, 7, 7, 0xffe9a0 | EMISSIVE);
    sunM.box(2, 2, 0, 5, 5, 7, 0xffffff | EMISSIVE);
    this.sun = new THREE.Mesh(sunM.build(4, [4, 4, 4], 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.2, 3), depthWrite: false, fog: false }));
    const moonM = new VoxelModel(8, 8, 8);
    moonM.box(0, 0, 0, 7, 7, 7, 0xdfe6f2);
    for (const [x, y] of [[2, 2], [5, 4], [3, 5], [6, 1]]) moonM.box(x, y, 7, x, y, 7, 0xa8b0c0);
    this.moon = new THREE.Mesh(moonM.build(3, [4, 4, 4], 0.1), new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, fog: false }));
    (this.moon.material as THREE.MeshBasicMaterial).color.setScalar(1.6);
    this.sun.renderOrder = this.moon.renderOrder = -9;
    this.sun.frustumCulled = this.moon.frustumCulled = false;
    this.group.add(this.sun, this.moon);

    // stars
    const sp: number[] = [];
    for (let i = 0; i < 900; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.05, Math.random() - 0.5).normalize().multiplyScalar(450);
      sp.push(v.x, v.y, v.z);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    // clouds (instanced voxel boxes, they occlude the sun → god rays through gaps)
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: { ...LU, uCloudCol: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `uniform vec3 uFogColor; varying vec3 vN; varying vec3 vW; void main(){ vN = normal; vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uCloudCol; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyAmb; uniform vec3 uFogColor; uniform float uFlash; varying vec3 vN; varying vec3 vW;
        void main(){ float f = vN.y > 0.5 ? 1.0 : (vN.y < -0.5 ? 0.62 : 0.82);
          vec3 c = uCloudCol * (uSkyAmb * 1.2 + uSunColor * max(dot(vN, uSunDir), 0.0) * 0.6 + 0.1) * f + uFlash * 0.6;
          float d = length(vW.xz - cameraPosition.xz); c = mix(c, uFogColor, smoothstep(150.0, 330.0, d)*0.85);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.cloudMat, 900);
    this.clouds.frustumCulled = false;
    this.clouds.count = 0;
    this.group.add(this.clouds);

    // rain / snow particles
    this.rainCount = Math.floor(400 + quality * 500);
    this.rain = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.55, 0.03), new THREE.MeshBasicMaterial({ color: 0x9fb6d0, transparent: true, opacity: 0.55, depthWrite: false }), this.rainCount);
    this.rain.frustumCulled = false;
    this.rain.count = 0;
    this.rainPos = new Float32Array(this.rainCount * 4);
    for (let i = 0; i < this.rainCount; i++) this.resetDrop(i, new THREE.Vector3(), true);
    this.group.add(this.rain);

    // lightning bolt (voxel zig-zag)
    const bm = new VoxelModel(24, 128, 24);
    let x = 12, z = 12;
    for (let y = 127; y >= 0; y--) {
      if (y % 6 === 0) { x = clamp(x + Math.round((Math.random() - 0.5) * 6), 1, 22); z = clamp(z + Math.round((Math.random() - 0.5) * 6), 1, 22); }
      bm.set(x, y, z, 0xffffff | EMISSIVE);
      if (y % 3 === 0) bm.set(x + 1, y, z, 0xcfe0ff | EMISSIVE);
    }
    this.bolt = new THREE.Mesh(bm.build(1, [12, 0, 12], 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 8), fog: false }));
    this.bolt.visible = false;
    this.group.add(this.bolt);
  }

  setWeather(w: Weather, auto = this.autoWeather) {
    this.weather = w;
    this.autoWeather = auto;
    this.nextWeatherChange = 180 + Math.random() * 240;
  }

  private resetDrop(i: number, cam: THREE.Vector3, randomY: boolean) {
    const p = this.rainPos;
    p[i * 4] = cam.x + (Math.random() - 0.5) * 36;
    p[i * 4 + 2] = cam.z + (Math.random() - 0.5) * 36;
    p[i * 4 + 1] = cam.y + (randomY ? Math.random() * 30 - 10 : 18 + Math.random() * 6);
    p[i * 4 + 3] = Math.random();
  }

  get daylight() {
    return smoothstep(-0.12, 0.2, this.sunDir.y);
  }

  update(dt: number, camera: THREE.Camera) {
    this.time = (this.time + dt / this.dayLength) % 1;
    const cam = camera.position;
    this.group.position.set(0, 0, 0);

    // auto weather cycle
    if (this.autoWeather) {
      this.nextWeatherChange -= dt;
      if (this.nextWeatherChange <= 0) {
        const opts: Weather[] = ['clear', 'clear', 'cloudy', 'rain', 'storm', 'fog', 'clear', 'snow'];
        let w = opts[Math.floor(Math.random() * opts.length)];
        if (w === 'snow' && !this.inColdBiome) w = 'cloudy';
        this.setWeather(w, true);
      }
    }
    let target = WEATHER_PARAMS[this.weather];
    if (this.inColdBiome && this.weather === 'rain') target = WEATHER_PARAMS.snow;
    const k = 1 - Math.exp(-dt * 0.35);
    for (const key of Object.keys(this.w) as (keyof typeof this.w)[]) this.w[key] = lerp(this.w[key], target[key], k);

    // sun path
    const a = (this.time - 0.25) * Math.PI * 2;
    this.sunDir.set(Math.cos(a), Math.sin(a), 0.28).normalize();
    const e = this.sunDir.y;
    const day = smoothstep(-0.1, 0.25, e);
    const golden = smoothstep(0.35, 0.02, e) * smoothstep(-0.15, 0.02, e);
    const night = 1 - smoothstep(-0.2, 0.02, e);
    const dark = this.w.dark;

    // colours
    const zDay = col(0.1, 0.27, 0.72), hDay = col(0.48, 0.64, 0.88);
    const zNight = col(0.01, 0.015, 0.05), hNight = col(0.035, 0.05, 0.1);
    const hGold = col(1.0, 0.55, 0.3);
    this.zenith.copy(zNight).lerp(zDay, day);
    this.horizon.copy(hNight).lerp(hDay, day).lerp(hGold, golden * 0.75);
    const grey = col(0.5, 0.53, 0.58).multiplyScalar(0.25 + day * 0.75);
    this.zenith.lerp(grey, dark * 0.85);
    this.horizon.lerp(grey.clone().multiplyScalar(1.1), dark * 0.8);
    if (this.w.snow > 0.1) this.horizon.lerp(col(0.78, 0.8, 0.85).multiplyScalar(0.3 + day * 0.7), this.w.snow * 0.4);

    const sunCol = col(1.05, 0.92, 0.76).lerp(col(1.1, 0.55, 0.25), golden).multiplyScalar(day * (1 - dark * 0.75));
    const moonCol = col(0.16, 0.2, 0.32).multiplyScalar(night * (1 - dark * 0.6));
    const isMoon = e < -0.05;
    this.isNight = isMoon;
    this.lightDir.copy(isMoon ? this.sunDir.clone().negate() : this.sunDir);
    LU.uSunDir.value.copy(this.lightDir);
    LU.uSunColor.value.copy(isMoon ? moonCol : sunCol);
    const amb = col(0.42, 0.48, 0.62).multiplyScalar(0.22 + day * 0.95).lerp(col(0.06, 0.08, 0.14), night * 0.85);
    amb.lerp(col(0.5, 0.42, 0.42), golden * 0.35);
    amb.multiplyScalar(1 - dark * 0.25);
    LU.uSkyAmb.value.copy(amb);
    LU.uLampStrength.value = 1.0 + night * 0.25;

    // fog
    const fogC = this.horizon.clone().lerp(this.zenith, 0.25);
    LU.uFogColor.value.copy(fogC);
    const fogAmt = this.w.fog;
    const far = this.world.renderDistance * 16;
    LU.uFogFar.value = lerp(far * 0.98, 30, fogAmt * 0.85);
    LU.uFogNear.value = lerp(far * 0.45, 4, fogAmt * 0.85);
    LU.uWetness.value = clamp(this.w.rain, 0, 1);

    this.domeMat.uniforms.uZenith.value.copy(this.zenith);
    this.domeMat.uniforms.uHorizon.value.copy(this.horizon);
    this.domeMat.uniforms.uSunCol.value.copy(sunCol).multiplyScalar(1 - this.w.cloud * 0.6);
    this.dome.position.copy(cam);

    // sun & moon meshes
    this.sun.position.copy(cam).addScaledVector(this.sunDir, 380);
    this.sun.lookAt(cam);
    this.sun.rotation.z += this.time * 20;
    this.sun.visible = e > -0.15;
    (this.sun.material as THREE.MeshBasicMaterial).color.copy(col(5, 4.2, 3).lerp(col(5, 2.6, 1.2), golden)).multiplyScalar(1 - dark * 0.7);
    this.moon.position.copy(cam).addScaledVector(this.sunDir, -380);
    this.moon.lookAt(cam);
    this.moon.visible = e < 0.15;
    (this.stars.material as THREE.PointsMaterial).opacity = night * (1 - this.w.cloud * 0.8);
    this.stars.position.copy(cam);

    // god-ray strength & colour
    this.rayStrength = (isMoon ? 0.25 * night : 1) * this.w.rays * (isMoon ? 1 : smoothstep(-0.08, 0.1, e));
    this.rayColor.copy(isMoon ? col(0.55, 0.65, 0.9) : col(1.0, 0.85, 0.6).lerp(col(1.0, 0.6, 0.3), golden));

    // clouds
    this.wind += dt * (2 + dark * 6);
    this.cloudTimer -= dt;
    this.cloudMat.uniforms.uCloudCol.value.setScalar(1 - dark * 0.55);
    if (this.cloudTimer <= 0) {
      this.cloudTimer = 0.5;
      this.rebuildClouds(cam);
    }

    // precipitation
    this.updatePrecip(dt, cam);

    // lightning
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.boltTimer > 0) {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) this.bolt.visible = false;
    }
    if (this.w.rain > 1.2 && this.weather === 'storm') {
      this.nextLightning -= dt;
      if (this.nextLightning <= 0) {
        this.nextLightning = 4 + Math.random() * 9;
        this.strike(cam);
      }
    }
    LU.uFlash.value = this.flash;
  }

  strike(cam: THREE.Vector3) {
    this.flash = 1.6;
    const ang = Math.random() * Math.PI * 2;
    const dist = 40 + Math.random() * 110;
    const x = cam.x + Math.cos(ang) * dist, z = cam.z + Math.sin(ang) * dist;
    this.bolt.position.set(x, 20, z);
    this.bolt.rotation.y = Math.random() * 6;
    this.bolt.visible = true;
    this.boltTimer = 0.22;
    setTimeout(() => (this.flash = Math.max(this.flash, 1.1)), 120);
    this.onThunder?.(dist);
  }

  private rebuildClouds(cam: THREE.Vector3) {
    const S = 12; // cell size
    const cov = this.w.cloud;
    const R = 26;
    const ox = Math.floor((cam.x + this.wind) / S), oz = Math.floor(cam.z / S);
    let n = 0;
    const m = this.dummy;
    for (let i = -R; i <= R && n < 900; i++)
      for (let j = -R; j <= R && n < 900; j++) {
        if (i * i + j * j > R * R) continue;
        const cx = ox + i, cz = oz + j;
        const v = this.cloudNoise.fbm2(cx * 0.09, cz * 0.09, 3) * 0.5 + 0.5;
        if (v < 1 - cov * 0.82) continue;
        const thick = 3 + Math.floor((v - (1 - cov * 0.82)) * 18);
        m.position.set(cx * S - this.wind + S / 2, 122 + thick / 2, cz * S + S / 2);
        m.scale.set(S, thick, S);
        m.updateMatrix();
        this.clouds.setMatrixAt(n++, m.matrix);
      }
    this.clouds.count = n;
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private updatePrecip(dt: number, cam: THREE.Vector3) {
    const rain = clamp(this.w.rain, 0, 1.6);
    const snow = this.w.snow;
    const amount = Math.max(rain / 1.6, snow);
    const active = Math.floor(this.rainCount * clamp(amount * 1.2, 0, 1));
    this.rain.count = active;
    if (!active) return;
    const isSnow = snow > rain;
    const mat = this.rain.material as THREE.MeshBasicMaterial;
    mat.color.set(isSnow ? 0xffffff : 0x9fb6d0);
    mat.opacity = isSnow ? 0.9 : 0.5;
    const m = this.dummy;
    const p = this.rainPos;
    const speed = isSnow ? 2.6 : 24 + rain * 6;
    for (let i = 0; i < active; i++) {
      let x = p[i * 4], y = p[i * 4 + 1], z = p[i * 4 + 2];
      const ph = p[i * 4 + 3];
      y -= speed * dt * (0.8 + ph * 0.4);
      if (isSnow) { x += Math.sin(y * 0.7 + ph * 10) * dt * 0.8; z += Math.cos(y * 0.6 + ph * 7) * dt * 0.6; }
      else x += dt * 2 * this.w.dark;
      const top = this.world.chunkAt(x, z);
      let ground = -1e9;
      if (top) {
        const ci = Math.floor(x) - top.cx * 16 + (Math.floor(z) - top.cz * 16) * 16;
        ground = Math.max(top.topAny[ci], 0) + 1;
      }
      if (y < ground || y < cam.y - 14 || Math.abs(x - cam.x) > 20 || Math.abs(z - cam.z) > 20) {
        if (y < ground && !isSnow && Math.random() < 0.15 && Math.abs(x - cam.x) < 9 && Math.abs(z - cam.z) < 9) this.onSplash?.(x, ground, z);
        this.resetDrop(i, cam, false);
        x = p[i * 4]; y = p[i * 4 + 1]; z = p[i * 4 + 2];
      }
      p[i * 4] = x; p[i * 4 + 1] = y; p[i * 4 + 2] = z;
      m.position.set(x, y, z);
      m.rotation.set(isSnow ? ph * 3 : 0, isSnow ? y : 0, isSnow ? 0 : -0.08 * this.w.dark);
      const s = isSnow ? 2.6 : 1;
      m.scale.set(s, isSnow ? 0.15 : 1, s);
      m.updateMatrix();
      this.rain.setMatrixAt(i, m.matrix);
    }
    this.rain.instanceMatrix.needsUpdate = true;
  }

  clock(): string {
    const h = Math.floor(this.time * 24), mi = Math.floor((this.time * 24 - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  }
}
