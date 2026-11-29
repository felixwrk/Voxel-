import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Render pipeline: HDR scene → (sun/moon occlusion mask → radial blur = god rays)
// → composite (rays, ACES tonemap, gamma, vignette, grading).
// Sky pixels (depth = 1) seen through windows/gaps/clouds become light shafts.
// ---------------------------------------------------------------------------

const FS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Pipeline {
  rt: THREE.WebGLRenderTarget;
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private fsScene = new THREE.Scene();
  private fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private occMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  raysQuality: 0 | 1 | 2 = 2;
  exposure = 1.0;

  constructor(private renderer: THREE.WebGLRenderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    this.rt.depthTexture!.type = THREE.UnsignedIntType;
    this.rtA = new THREE.WebGLRenderTarget(size.x >> 1, size.y >> 1, { type: THREE.HalfFloatType });
    this.rtB = new THREE.WebGLRenderTarget(size.x >> 1, size.y >> 1, { type: THREE.HalfFloatType });
    this.occMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, tColor: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tDepth; uniform sampler2D tColor; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
        void main(){ float d = texture2D(tDepth, vUv).r; vec3 c = texture2D(tColor, vUv).rgb;
          vec2 dv = (vUv - uSun) * vec2(uAspect, 1.0); float r = length(dv);
          float m = d >= 0.99999 ? 1.0 : 0.0;
          float glow = exp(-r * 6.0) * 0.5 + exp(-r * 16.0) * 2.4;
          gl_FragColor = vec4(min(c, vec3(3.0)) * m * glow * 0.3 + vec3(m * glow * 0.12), 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: null }, uSun: { value: new THREE.Vector2() }, uSamples: { value: 60 }, uDensity: { value: 1.0 }, uDecay: { value: 0.986 }, uWeight: { value: 0.04 } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tInput; uniform vec2 uSun; uniform float uSamples; uniform float uDensity; uniform float uDecay; uniform float uWeight; varying vec2 vUv;
        void main(){ vec2 tc = vUv; vec2 delta = (tc - uSun) * (1.0 / uSamples) * uDensity; float illum = 1.0; vec3 acc = vec3(0.0);
          for (int i = 0; i < 100; i++) { if (float(i) >= uSamples) break; tc -= delta; vec3 s = texture2D(tInput, clamp(tc, 0.0, 1.0)).rgb; acc += s * illum * uWeight; illum *= uDecay; }
          gl_FragColor = vec4(acc, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tRays: { value: null }, uRays: { value: 0 }, uRayCol: { value: new THREE.Color() }, uExposure: { value: 1 }, uVignette: { value: 0.35 }, uTint: { value: new THREE.Color(1, 1, 1) }, uHurt: { value: 0 } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tScene; uniform sampler2D tRays; uniform float uRays; uniform vec3 uRayCol; uniform float uExposure; uniform float uVignette; uniform vec3 uTint; uniform float uHurt; varying vec2 vUv;
        vec3 aces(vec3 x){ const float a=2.51; const float b=0.03; const float c=2.43; const float d=0.59; const float e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0); }
        void main(){ vec3 c = texture2D(tScene, vUv).rgb;
          if (uRays > 0.001) c += texture2D(tRays, vUv).rgb * uRayCol * uRays;
          c *= uExposure * uTint;
          c = aces(c * 1.05);
          float l = dot(c, vec3(0.299,0.587,0.114)); c = mix(vec3(l), c, 1.06);
          vec2 q = vUv - 0.5; c *= 1.0 - dot(q,q) * uVignette * 1.6;
          c = mix(c, vec3(0.6,0.0,0.0), uHurt * smoothstep(0.15, 0.75, length(q)));
          c = pow(max(c, 0.0), vec3(1.0/2.2));
          gl_FragColor = vec4(c, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compMat);
    this.quad.frustumCulled = false;
    this.fsScene.add(this.quad);
  }

  setSize(w: number, h: number) {
    this.rt.setSize(w, h);
    this.rtA.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.rtB.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, vmScene: THREE.Scene, vmCamera: THREE.Camera, lightDir: THREE.Vector3, rayStrength: number, rayColor: THREE.Color, hurt: number, tint: THREE.Color) {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.clear(true, true, true);
    r.render(scene, camera);
    r.clearDepth();
    r.render(vmScene, vmCamera);

    // project light source
    const p = camera.position.clone().addScaledVector(lightDir, 1000).project(camera);
    const toCam = lightDir.dot(camera.getWorldDirection(new THREE.Vector3()));
    const sun = new THREE.Vector2(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    const edge = Math.max(Math.abs(p.x), Math.abs(p.y));
    let rays = this.raysQuality === 0 ? 0 : rayStrength * THREE.MathUtils.smoothstep(toCam, -0.05, 0.35) * (1 - THREE.MathUtils.smoothstep(edge, 1.3, 2.4));

    if (rays > 0.01) {
      this.occMat.uniforms.tDepth.value = this.rt.depthTexture;
      this.occMat.uniforms.tColor.value = this.rt.texture;
      this.occMat.uniforms.uSun.value.copy(sun);
      this.occMat.uniforms.uAspect.value = camera.aspect;
      this.pass(this.occMat, this.rtA);
      this.blurMat.uniforms.uSun.value.copy(sun);
      this.blurMat.uniforms.uSamples.value = this.raysQuality === 2 ? 96 : 48;
      this.blurMat.uniforms.uWeight.value = this.raysQuality === 2 ? 0.038 : 0.06;
      this.blurMat.uniforms.tInput.value = this.rtA.texture;
      this.pass(this.blurMat, this.rtB);
      this.compMat.uniforms.tRays.value = this.rtB.texture;
    } else rays = 0;

    this.compMat.uniforms.tScene.value = this.rt.texture;
    this.compMat.uniforms.uRays.value = rays * 0.9;
    this.compMat.uniforms.uRayCol.value.copy(rayColor);
    this.compMat.uniforms.uExposure.value = this.exposure;
    this.compMat.uniforms.uHurt.value = hurt;
    this.compMat.uniforms.uTint.value.copy(tint);
    this.pass(this.compMat, null);
  }
}
