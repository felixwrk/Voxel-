import * as THREE from 'three';
import { TILE } from './blocks';

// Shared lighting model for terrain, micro-voxel props, characters and
// first-person items: sky light (sun/moon + ambient), warm block light from
// lanterns (flickering), player-held light, lightning flash and fog.

export const LU = {
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  uSunColor: { value: new THREE.Color(1.0, 0.92, 0.78) },
  uSkyAmb: { value: new THREE.Color(0.45, 0.52, 0.62) },
  uLampColor: { value: new THREE.Color(1.0, 0.62, 0.28) },
  uLampStrength: { value: 1.0 },
  uTime: { value: 0 },
  uFlicker: { value: 1 },
  uFogColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uFogNear: { value: 40 },
  uFogFar: { value: 110 },
  uFlash: { value: 0 },
  uPlayerLight: { value: new THREE.Vector4(0, -100, 0, 0) },
  uWetness: { value: 0 },
};

export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uLampColor;
uniform float uLampStrength;
uniform float uTime;
uniform float uFlicker;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFlash;
uniform vec4 uPlayerLight;
uniform float uWetness;

vec3 voxelLight(vec3 n, float sky, float block, vec3 wpos) {
  // directional "voxel" face shading so blocks read clearly
  float face = n.y > 0.5 ? 1.0 : (n.y < -0.5 ? 0.55 : (abs(n.x) > 0.5 ? 0.82 : 0.72));
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 skyL = sky * (uSkyAmb * face + uSunColor * ndl * 0.95);
  float fl = 1.0 + uFlicker * 0.12 * sin(uTime * 9.0 + wpos.x * 2.3 + wpos.z * 1.7) * sin(uTime * 5.7 + wpos.y * 3.1);
  float b = block * block;
  vec3 lampL = uLampColor * b * fl * uLampStrength * (0.75 + 0.25 * face);
  float pd = distance(wpos, uPlayerLight.xyz);
  float pl = uPlayerLight.w * pow(max(0.0, 1.0 - pd / 10.0), 2.0);
  vec3 L = skyL + lampL + uLampColor * pl * (0.7 + 0.3 * face) + vec3(0.028, 0.03, 0.04) * face;
  L += uFlash * sky * vec3(0.9, 0.95, 1.2) * face;
  return L;
}

vec3 applyFog(vec3 col, vec3 wpos) {
  float d = distance(wpos, cameraPosition);
  float f = smoothstep(uFogNear, uFogFar, d);
  return mix(col, uFogColor, f);
}
`;

// ------------------------------------------------------------------ terrain
export function makeTerrainMaterial(tex: THREE.DataArrayTexture, mode: 'opaque' | 'glass'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...LU, uTex: { value: tex } },
    transparent: mode === 'glass',
    depthWrite: mode !== 'glass',
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      in float layer;
      in vec3 light;   // ao, sky, block
      out vec2 vUv;
      flat out float vLayer;
      out vec3 vLight;
      out vec3 vN;
      out vec3 vW;
      uniform float uTime;
      void main() {
        vLayer = layer;
        vLight = light;
        vN = normal;
        vec3 p = position;
        vec4 w0 = modelMatrix * vec4(p, 1.0);
        // world-space texture coordinates: one texture tile per block, 4×4 mini cells
        vUv = abs(normal.x) > 0.5 ? vec2(w0.z * sign(normal.x), -w0.y) : abs(normal.y) > 0.5 ? vec2(w0.x, w0.z) : vec2(-w0.x * sign(normal.z), -w0.y);
        if (layer == ${TILE.leaves}.0 || layer == ${TILE.pine_leaves}.0) {
          p.x += sin(uTime * 1.7 + w0.z * 0.7 + w0.y) * 0.03;
          p.z += cos(uTime * 1.3 + w0.x * 0.6) * 0.025;
        }
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler2DArray;
      uniform sampler2DArray uTex;
      ${LIGHT_GLSL}
      in vec2 vUv;
      flat in float vLayer;
      in vec3 vLight;
      in vec3 vN;
      in vec3 vW;
      out vec4 outColor;
      void main() {
        // nudge inside the face so fract() never lands exactly on a tile seam
        vec2 uv = vUv;
        vec4 t = textureGrad(uTex, vec3(fract(uv), vLayer), dFdx(uv), dFdy(uv));
        ${mode === 'opaque' ? 'if (t.a < 0.5) discard;' : 'if (t.a < 0.02) discard;'}
        vec3 base = t.rgb;
        float ao = vLight.x;
        vec3 L = voxelLight(normalize(vN), vLight.y, vLight.z, vW);
        // wet streets get a subtle sheen
        float wet = uWetness * vLight.y * step(0.5, vN.y);
        vec3 col = base * L * ao;
        col = mix(col, col * 0.75 + uSkyAmb * 0.12, wet * 0.5);
        col = applyFog(col, vW);
        outColor = vec4(col, ${mode === 'glass' ? 't.a' : '1.0'});
      }`,
  });
}

export function makeWaterMaterial(tex: THREE.DataArrayTexture, waterLayer: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...LU, uTex: { value: tex } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      in vec3 light;
      out vec3 vLight;
      out vec3 vW;
      out vec3 vN;
      uniform float uTime;
      void main() {
        vec3 p = position;
        vLight = light;
        vN = normal;
        vec4 w = modelMatrix * vec4(p, 1.0);
        if (normal.y > 0.5) w.y += sin(uTime * 1.6 + w.x * 0.8) * 0.04 + cos(uTime * 1.2 + w.z * 0.7) * 0.04 - 0.1;
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler2DArray;
      uniform sampler2DArray uTex;
      ${LIGHT_GLSL}
      in vec3 vLight;
      in vec3 vW;
      in vec3 vN;
      out vec4 outColor;
      void main() {
        vec2 uv = fract(vW.xz * 0.5 + vec2(uTime * 0.03, uTime * 0.02));
        vec4 t = texture(uTex, vec3(uv, ${waterLayer}.0));
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(V, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
        vec3 L = voxelLight(vec3(0.0, 1.0, 0.0), vLight.y, vLight.z, vW);
        vec3 deep = vec3(0.05, 0.22, 0.38);
        vec3 col = mix(deep, t.rgb, 0.55) * L;
        // sky reflection + sun glint
        vec3 R = reflect(-V, vec3(sin(vW.x * 2.0 + uTime) * 0.03, 1.0, cos(vW.z * 2.0 + uTime * 1.3) * 0.03));
        float spec = pow(max(dot(R, uSunDir), 0.0), 80.0) * vLight.y;
        col = mix(col, uFogColor * 0.9 * (0.4 + vLight.y * 0.6), fres * 0.6) + uSunColor * spec * 1.5;
        col = applyFog(col, vW);
        outColor = vec4(col, mix(0.72, 0.92, fres));
      }`,
  });
}

// --------------------------------------------- micro-voxel models (props)
/**
 * Material for micro-voxel geometries. If instanced, per-instance light comes
 * from attribute `iLight` (sky, block). Otherwise from uniform uLocalLight.
 */
export function makeModelMaterial(instanced: boolean, opts: { emissiveBoost?: number; transparent?: boolean; opacity?: number } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...LU, uLocalLight: { value: new THREE.Vector2(1, 0) }, uEmBoost: { value: opts.emissiveBoost ?? 2.2 }, uOpacity: { value: opts.opacity ?? 1 }, uHit: { value: 0 }, uHitColor: { value: new THREE.Color(1.6, 0.4, 0.35) }, uGamma: { value: 0 } },
    transparent: !!opts.transparent,
    depthWrite: !opts.transparent,
    vertexShader: /* glsl */ `
      in vec3 color;
      in float emissive;
      ${instanced ? 'in vec2 iLight;' : ''}
      uniform vec2 uLocalLight;
      out vec3 vC;
      out float vE;
      out vec3 vN;
      out vec3 vW;
      out vec2 vL;
      void main() {
        vC = color;
        vE = emissive;
        ${instanced ? 'mat4 m = modelMatrix * instanceMatrix; vL = iLight;' : 'mat4 m = modelMatrix; vL = uLocalLight;'}
        vN = normalize(mat3(m) * normal);
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${LIGHT_GLSL}
      uniform float uEmBoost;
      uniform float uOpacity;
      uniform float uHit;
      uniform float uGamma;
      uniform vec3 uHitColor;
      in vec3 vC;
      in float vE;
      in vec3 vN;
      in vec3 vW;
      in vec2 vL;
      out vec4 outColor;
      void main() {
        vec3 L = voxelLight(vN, vL.x, vL.y, vW);
        float fl = 1.0 + uFlicker * 0.15 * sin(uTime * 11.0 + vW.x * 5.0) * sin(uTime * 7.0 + vW.z * 3.0);
        vec3 col = mix(vC * L, vC * uEmBoost * fl, vE);
        col = mix(col, uHitColor, uHit);
        col = applyFog(col, vW);
        col = mix(col, pow(max(col, 0.0) * 1.1, vec3(1.0 / 2.2)), uGamma);
        outColor = vec4(col, uOpacity);
      }`,
  });
}

// ===========================================================================
// v3 materials: MeshLambertMaterial + onBeforeCompile
//  * real sun/moon shadow map (one DirectionalLight)
//  * baked voxel AO + sky visibility + warm lantern light (vertex attributes)
//  * texture array with world-space UVs + per-mini-voxel micro noise
//  * subtle rim light (fresnel) and warm/cold contrast
// ===========================================================================
export const V3 = {
  uLamp: { value: new THREE.Color(1.0, 0.58, 0.26) },
  uCold: { value: new THREE.Color(0.55, 0.75, 1.15) },
  uRed: { value: new THREE.Color(1.2, 0.35, 0.18) },
  uTime: LU.uTime,
  uFlick: LU.uFlicker,
  uRim: { value: new THREE.Color(0.35, 0.38, 0.45) },
  uUnder: { value: 0 }, // 1 inside dungeons: no sky light
  uSkyTint: { value: new THREE.Color(1, 1, 1) },
};

const MICRO = /* glsl */ `
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
`;

export function makeVoxelMaterial(tex: THREE.DataArrayTexture, mode: 'opaque' | 'glass'): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: mode === 'glass', depthWrite: mode !== 'glass', side: THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTexArr = { value: tex };
    Object.assign(sh.uniforms, V3);
    (m.userData as { shader?: unknown }).shader = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float layer;
        attribute vec4 light;
        varying vec3 vW;
        varying vec3 vNw;
        flat varying float vLayer;
        varying vec4 vLight;
        uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLayer = layer; vLight = light;
        vec4 wq = modelMatrix * vec4(transformed, 1.0);
        vW = wq.xyz; vNw = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray uTexArr;
        uniform vec3 uLamp; uniform vec3 uCold; uniform float uTime; uniform float uFlick; uniform float uUnder;
        varying vec3 vW; varying vec3 vNw; flat varying float vLayer; varying vec4 vLight;
        ${MICRO}`)
      .replace('#include <map_fragment>', `
        vec3 an = abs(vNw);
        vec2 uv = an.x > 0.5 ? vec2(vW.z * sign(vNw.x), -vW.y) : an.y > 0.5 ? vec2(vW.x, vW.z) : vec2(-vW.x * sign(vNw.z), -vW.y);
        vec4 texel = textureGrad(uTexArr, vec3(fract(uv), vLayer), dFdx(uv), dFdy(uv));
        ${mode === 'opaque' ? 'if (texel.a < 0.5) discard;' : 'if (texel.a < 0.03) discard;'}
        // micro detail: every 0.125 m mini-voxel gets its own subtle shade
        vec3 cell = floor(vW * 8.0 - vNw * 0.01);
        float micro = 0.93 + 0.14 * h3(cell);
        diffuseColor.rgb *= texel.rgb * micro;
        ${mode === 'glass' ? 'diffuseColor.a *= texel.a;' : ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float ao = 0.45 + 0.55 * vLight.x;
        float skyV = vLight.y * (1.0 - uUnder);
        reflectedLight.indirectDiffuse *= ao * (0.12 + 0.88 * skyV);
        reflectedLight.directDiffuse *= (1.0 - uUnder) * (0.55 + 0.45 * ao);
        float bl = vLight.z * 1.2;
        float fl = 1.0 + uFlick * 0.12 * sin(uTime * 9.0 + vW.x * 2.3 + vW.z * 1.7) * sin(uTime * 5.7 + vW.y * 3.1);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uLamp * bl * bl * fl * (0.6 + 0.4 * ao) * 1.15;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.012, 0.014, 0.02);
        // crystal rock glows faintly
        if (vLayer == ${TILE.crystalrock}.0) reflectedLight.indirectDiffuse += texel.rgb * smoothstep(0.75, 0.95, texel.b) * uCold * 0.9;`);
  };
  m.customProgramCacheKey = () => 'vox-' + mode;
  return m;
}

/** props / characters: vertex colours + emissive channel + baked light + rim light */
export function makePropMaterial(instanced: boolean, skinned = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.userData.local = { value: new THREE.Vector2(1, 0) };
  m.userData.hit = { value: 0 };
  m.userData.hitColor = { value: new THREE.Color(1.6, 0.35, 0.3) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, V3);
    sh.uniforms.uLocal = m.userData.local;
    sh.uniforms.uHit = m.userData.hit;
    sh.uniforms.uHitColor = m.userData.hitColor;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float emissive;
        ${instanced ? 'attribute vec2 iLight;' : ''}
        uniform vec2 uLocal;
        varying float vEm; varying vec2 vL; varying vec3 vWp; varying vec3 vNn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vEm = emissive; vL = ${instanced ? 'iLight' : 'uLocal'};`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wpp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wpp = instanceMatrix * wpp;
        #endif
        wpp = modelMatrix * wpp; vWp = wpp.xyz;
        vec3 nn0 = objectNormal;
        #ifdef USE_INSTANCING
        nn0 = mat3(instanceMatrix) * nn0;
        #endif
        vNn = normalize(mat3(modelMatrix) * nn0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uLamp; uniform vec3 uRim; uniform float uTime; uniform float uFlick; uniform float uUnder; uniform float uHit; uniform vec3 uHitColor;
        varying float vEm; varying vec2 vL; varying vec3 vWp; varying vec3 vNn;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float skyV = vL.x * (1.0 - uUnder);
        reflectedLight.indirectDiffuse *= 0.16 + 0.84 * skyV;
        reflectedLight.directDiffuse *= 1.0 - uUnder;
        float bl = vL.y * 1.1;
        float fl = 1.0 + uFlick * 0.12 * sin(uTime * 9.0 + vWp.x * 2.3) * sin(uTime * 5.7 + vWp.z);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uLamp * bl * bl * fl * 1.3 + diffuseColor.rgb * vec3(0.015, 0.017, 0.022);
        // rim / fresnel light
        vec3 V = normalize(cameraPosition - vWp);
        float rim = pow(1.0 - max(dot(normalize(vNn), V), 0.0), 3.0);
        reflectedLight.indirectDiffuse += rim * (uRim * (0.25 + 0.75 * skyV) + uLamp * bl * 0.6) * (0.08 + diffuseColor.rgb) * 0.9;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vEm * 2.2 * (1.0 + uFlick * 0.15 * sin(uTime * 11.0 + vWp.x * 5.0));`)
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, uHitColor, uHit);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'prop-' + instanced + skinned;
  return m;
}
