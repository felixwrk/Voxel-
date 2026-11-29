import * as THREE from 'three';
import { IS_SOLID, B } from './blocks';
import { getWorld, fillChunk, CH, ZONE, VS, WX0, WX1, WZ0, WZ1, WY0, WY1, WorldDef, areaAt } from './worlddef';
import { meshZone, ZoneResult, PassData } from './mesher';
import { makeVoxelMaterial, makePropMaterial, makeWaterMaterial } from './lighting';
import { getModelGeometry, hasModel } from './models';
import type { LightDef } from './wb';

// ===========================================================================
// Static mini-voxel world on the main thread:
//  * zones (32 m × 32 m) are meshed in Web Workers → 1 draw call per pass
//  * distance + frustum culling of zones, props and grass
//  * collision / ray queries use an LRU cache of generated chunks
//  * repeated props are THREE.InstancedMesh (one draw call per type & region)
// ===========================================================================

// repeated props drawn with InstancedMesh; everything else is merged per cell
const INSTANCED = new Set(['lantern', 'torch', 'torch_wall', 'torch_stand', 'barrel', 'crate_small', 'bush', 'rock', 'pebbles', 'grass', 'tuft', 'flower_red', 'flower_yellow']);
const SHADOW = new Set(['barrel', 'crate_small', 'bush', 'rock', 'torch_stand']);
const ZM = ZONE * CH;       // minis per zone edge
const ZW = ZM / VS;         // metres per zone edge (32)
export const ZX0 = Math.floor(WX0 / ZW), ZX1 = Math.ceil(WX1 / ZW);
export const ZZ0 = Math.floor(WZ0 / ZW), ZZ1 = Math.ceil(WZ1 / ZW);

export interface Zone { zx: number; zz: number; group: THREE.Group; state: 0 | 1 | 2; top: Int16Array | null; dist: number; hasUnder: boolean }

export class VoxWorld {
  def: WorldDef;
  root = new THREE.Group();
  zones = new Map<string, Zone>();
  private zoneN = new Map<number, Zone>();
  matOpaque: THREE.MeshLambertMaterial;
  matGlass: THREE.MeshLambertMaterial;
  matWater: THREE.ShaderMaterial;
  viewDist = 96;
  private workers: Worker[] = [];
  private busy: boolean[] = [];
  private queue: Zone[] = [];
  private nextId = 1;
  private pending = new Map<number, Zone>();
  private chunkCache = new Map<number, Uint8Array | null>();
  private colliderGrid = new Map<number, number[]>();
  propMeshes: THREE.InstancedMesh[] = [];
  private propLightTargets: { mesh: THREE.InstancedMesh; attr: THREE.InstancedBufferAttribute; list: { x: number; y: number; z: number; i: number }[] }[] = [];
  mapCanvas = document.createElement('canvas');
  onZoneReady?: (z: Zone) => void;
  zonesDone = 0;
  totalMs = 0;
  shadowCasters: THREE.Object3D[] = [];

  constructor(tex: THREE.DataArrayTexture) {
    this.def = getWorld();
    this.matOpaque = makeVoxelMaterial(tex, 'opaque');
    this.matGlass = makeVoxelMaterial(tex, 'glass');
    this.matWater = makeWaterMaterial(tex, 8);
    this.mapCanvas.width = (WX1 - WX0);
    this.mapCanvas.height = (WZ1 - WZ0);
    const ctx = this.mapCanvas.getContext('2d')!;
    ctx.fillStyle = '#1a1612';
    ctx.fillRect(0, 0, this.mapCanvas.width, this.mapCanvas.height);
    for (let zx = ZX0; zx < ZX1; zx++) for (let zz = ZZ0; zz < ZZ1; zz++) {
      const g = new THREE.Group();
      g.position.set(zx * ZW, 0, zz * ZW);
      g.matrixAutoUpdate = false;
      g.updateMatrix();
      const x0 = zx * ZW, z0 = zz * ZW;
      const hasUnder = this.def.areas.some((a) => a.under && a.box[0] < x0 + ZW && a.box[3] > x0 && a.box[2] < z0 + ZW && a.box[5] > z0);
      const zn: Zone = { zx, zz, group: g, state: 0, top: null, dist: 1e9, hasUnder };
      this.zones.set(zx + ',' + zz, zn);
      this.zoneN.set(zx * 1000 + zz, zn);
    }
    // colliders → 8 m grid
    this.def.colliders.forEach((c, i) => {
      for (let gx = Math.floor(c.x0 / 8); gx <= Math.floor(c.x1 / 8); gx++)
        for (let gz = Math.floor(c.z0 / 8); gz <= Math.floor(c.z1 / 8); gz++) {
          const k = gx * 4096 + gz;
          const a = this.colliderGrid.get(k) ?? [];
          a.push(i);
          this.colliderGrid.set(k, a);
        }
    });
    // workers
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(new URL('./mesher.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e) => this.onResult(i, e.data.id, e.data.result);
        w.onerror = () => { this.workers[i] = null as unknown as Worker; };
        this.workers.push(w);
        this.busy.push(false);
      } catch { /* fallback below */ }
    }
  }
  setTexture(tex: THREE.DataArrayTexture) {
    for (const m of [this.matOpaque, this.matGlass]) {
      const sh = (m.userData as { shader?: { uniforms: Record<string, { value: unknown }> } }).shader;
      if (sh) sh.uniforms.uTexArr.value = tex;
    }
    this.matWater.uniforms.uTex.value = tex;
  }

  // ------------------------------------------------------------------ streaming
  /** request zones near the point; returns number of zones still missing within `near` m */
  update(px: number, pz: number, camera?: THREE.Camera) {
    const vd = this.viewDist;
    for (const z of this.zones.values()) {
      const cx = (z.zx + 0.5) * ZW, cz = (z.zz + 0.5) * ZW;
      z.dist = Math.max(0, Math.hypot(cx - px, cz - pz) - ZW * 0.7);
      const want = z.dist < vd;
      if (want && z.state === 0) { z.state = 1; this.queue.push(z); }
      z.group.visible = z.state === 2 && z.dist < vd;
    }
    this.queue.sort((a, b) => a.dist - b.dist);
    this.pump();
    void camera;
  }
  missingNear(px: number, pz: number, near: number) {
    let n = 0;
    for (const z of this.zones.values()) {
      const cx = (z.zx + 0.5) * ZW, cz = (z.zz + 0.5) * ZW;
      if (Math.hypot(cx - px, cz - pz) - ZW * 0.7 < near && z.state !== 2) n++;
    }
    return n;
  }
  private pump() {
    for (let i = 0; i < this.workers.length; i++) {
      if (!this.workers[i] || this.busy[i] || !this.queue.length) continue;
      const z = this.queue.shift()!;
      const id = this.nextId++;
      this.pending.set(id, z);
      this.busy[i] = true;
      this.workers[i].postMessage({ zx: z.zx, zz: z.zz, id });
    }
    if (!this.workers.some(Boolean) && this.queue.length) {
      // no worker support: mesh one zone synchronously per call
      const z = this.queue.shift()!;
      this.applyResult(z, meshZone(z.zx, z.zz));
    }
  }
  private onResult(wi: number, id: number, r: ZoneResult) {
    this.busy[wi] = false;
    const z = this.pending.get(id);
    this.pending.delete(id);
    if (z) this.applyResult(z, r);
    this.pump();
  }
  private applyResult(z: Zone, r: ZoneResult) {
    this.totalMs += r.ms;
    const mk = (p: PassData | null, mat: THREE.Material, order: number, shadow: boolean) => {
      if (!p) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3));
      g.setAttribute('layer', new THREE.BufferAttribute(p.layer, 1));
      g.setAttribute('light', new THREE.BufferAttribute(p.light, 4, true));
      g.setIndex(new THREE.BufferAttribute(p.idx, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = order < 3;
      z.group.add(mesh);
      if (shadow) this.shadowCasters.push(mesh);
    };
    mk(r.passes[0], this.matOpaque, 0, true);
    mk(r.passes[1], this.matGlass, 2, false);
    mk(r.passes[2], this.matWater, 3, false);
    z.top = r.top;
    z.state = 2;
    if (!z.group.parent) this.root.add(z.group);
    // minimap colours
    const ctx = this.mapCanvas.getContext('2d')!;
    const img = ctx.createImageData(32, 32);
    for (let i = 0; i < 1024; i++) { img.data[i * 4] = r.colors[i * 3]; img.data[i * 4 + 1] = r.colors[i * 3 + 1]; img.data[i * 4 + 2] = r.colors[i * 3 + 2]; img.data[i * 4 + 3] = 255; }
    ctx.putImageData(img, z.zx * 32 - WX0, z.zz * 32 - WZ0);
    this.zonesDone++;
    this.updatePropLights(z);
    this.onZoneReady?.(z);
  }

  // ------------------------------------------------------------------ voxel queries (collision, rays)
  private chunk(cx: number, cy: number, cz: number): Uint8Array | null {
    if (cy < WY0 / 8 || cy >= WY1 / 8) return null;
    const k = ((cx + 512) * 1024 + (cz + 512)) * 64 + cy + 32;
    let c = this.chunkCache.get(k);
    if (c !== undefined) { this.chunkCache.delete(k); this.chunkCache.set(k, c); return c; }
    const a = new Uint8Array(CH * CH * CH);
    c = fillChunk(cx, cy, cz, a) ? a : null;
    this.chunkCache.set(k, c);
    if (this.chunkCache.size > 72) this.chunkCache.delete(this.chunkCache.keys().next().value!);
    return c;
  }
  mini(mx: number, my: number, mz: number) {
    if (my < WY0 * VS) return B.BEDROCK;
    const a = this.chunk(mx >> 6, my >> 6, mz >> 6);
    return a ? a[(mx & 63) + (mz & 63) * CH + (my & 63) * CH * CH] : 0;
  }
  materialAt(x: number, y: number, z: number) {
    return this.mini(Math.floor(x * VS), Math.floor(y * VS), Math.floor(z * VS));
  }
  isSolidMini(mx: number, my: number, mz: number) {
    return IS_SOLID[this.mini(mx, my, mz)] === 1;
  }
  isSolid(x: number, y: number, z: number) {
    if (x < WX0 + 2 || x > WX1 - 2 || z < WZ0 + 2 || z > WZ1 - 2) return true;
    return IS_SOLID[this.materialAt(x, y, z)] === 1 || this.colliderAt(x, y, z);
  }
  colliderAt(x: number, y: number, z: number) {
    const a = this.colliderGrid.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8));
    if (!a) return false;
    const cs = this.def.colliders;
    for (const i of a) {
      const c = cs[i];
      if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1 && z >= c.z0 && z <= c.z1) return true;
    }
    return false;
  }
  /** extra dynamic blockers (doors, boss) registered by the game */
  dynamic: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; on: boolean }[] = [];
  boxBlocked(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    for (const d of this.dynamic) if (d.on && x1 > d.x0 && x0 < d.x1 && y1 > d.y0 && y0 < d.y1 && z1 > d.z0 && z0 < d.z1) return true;
    const a = this.colliderGrid.get(Math.floor((x0 + x1) / 16) * 4096 + Math.floor((z0 + z1) / 16));
    if (a) for (const i of a) {
      const c = this.def.colliders[i];
      if (x1 > c.x0 && x0 < c.x1 && y1 > c.y0 && y0 < c.y1 && z1 > c.z0 && z0 < c.z1) return true;
    }
    return false;
  }
  /** DDA ray against mini-voxels; returns distance in metres or -1 */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): number {
    const ox = o.x * VS, oy = o.y * VS, oz = o.z * VS;
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
    const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
    let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity;
    let tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity;
    let tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
    let t = 0;
    const max = maxDist * VS;
    for (let i = 0; i < 2000 && t <= max; i++) {
      const m = this.mini(x, y, z);
      if (m && m !== B.WATER && IS_SOLID[m]) return t / VS;
      if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; }
      else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; }
      else { z += sz; t = tmz; tmz += tdz; }
    }
    return -1;
  }

  // ------------------------------------------------------------------ light queries
  private zoneAt(x: number, z: number) {
    return this.zoneN.get(Math.floor(x / ZW) * 1000 + Math.floor(z / ZW));
  }
  /** height of the highest solid surface (from the zone heightmap) */
  groundY(x: number, z: number): number {
    const zn = this.zoneAt(x, z);
    if (!zn?.top) return -999;
    const lx = Math.floor((x - zn.zx * ZW) * VS), lz = Math.floor((z - zn.zz * ZW) * VS);
    return zn.top[Math.max(0, Math.min(ZM - 1, lx)) + Math.max(0, Math.min(ZM - 1, lz)) * ZM] / VS;
  }
  skyAt(x: number, y: number, z: number): number {
    if (areaAt(x, y, z).under) return 0;
    const zn = this.zoneAt(x, z);
    if (!zn?.top) return 1;
    const lx = Math.floor((x - zn.zx * ZW) * VS), lz = Math.floor((z - zn.zz * ZW) * VS);
    return y * VS > zn.top[Math.max(0, Math.min(ZM - 1, lx)) + Math.max(0, Math.min(ZM - 1, lz)) * ZM] ? 1 : 0;
  }
  private lightGrid: Map<number, LightDef[]> | null = null;
  lightsNear(x: number, z: number): LightDef[] {
    if (!this.lightGrid) {
      this.lightGrid = new Map();
      for (const l of this.def.lights) {
        for (let gx = Math.floor((l.x - l.r) / 16); gx <= Math.floor((l.x + l.r) / 16); gx++)
          for (let gz = Math.floor((l.z - l.r) / 16); gz <= Math.floor((l.z + l.r) / 16); gz++) {
            const k = gx * 4096 + gz;
            const a = this.lightGrid.get(k) ?? [];
            a.push(l);
            this.lightGrid.set(k, a);
          }
      }
    }
    return this.lightGrid.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)) ?? [];
  }
  blockLightAt(x: number, y: number, z: number) {
    let s = 0;
    for (const l of this.lightsNear(x, z)) {
      const dx = l.x - x, dy = l.y - y, dz = l.z - z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < l.r) s += 1 - d / l.r;
    }
    return Math.min(1.2, s);
  }
  /** [sky, block] for characters & props */
  lightAt(x: number, y: number, z: number, out: [number, number]): [number, number] {
    out[0] = this.skyAt(x, y + 1.6, z);
    out[1] = this.blockLightAt(x, y + 0.8, z);
    return out;
  }

  // ------------------------------------------------------------------ props
  //  * trees: instanced per 48 m cell, full 0.125 m model near, greedy 0.5 m LOD far
  //  * frequent props (lanterns, barrels, crates, …): InstancedMesh per type & 64 m cell
  //  * rare props (furniture, decoration): merged into one static mesh per 64 m cell
  private propCells: { mesh: THREE.Mesh; near?: THREE.Mesh[]; lod?: THREE.Mesh; cx: number; cz: number; r: number; under: boolean }[] = [];
  private shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private propMat: THREE.Material | null = null;
  buildProps(skip: (type: string) => boolean = () => false) {
    const list = this.def.props.filter((p) => p.anim !== 'banner' && !skip(p.type) && hasModel(p.type));
    const cellOf = (p: { x: number; y: number; z: number }, size: number) => `${Math.floor(p.x / size)},${Math.floor(p.z / size)},${p.y < 0 ? 'u' : 'o'}`;
    const counts = new Map<string, number>();
    for (const p of list) { const k = p.type + '|' + cellOf(p, 128); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const inst = new Map<string, typeof list>();
    const merged = new Map<string, typeof list>();
    const trees = new Map<string, typeof list>();
    for (const p of list) {
      if (p.type.startsWith('tree_')) push(trees, cellOf(p, 64), p);
      else if (INSTANCED.has(p.type) && (counts.get(p.type + '|' + cellOf(p, 128)) ?? 0) >= 4) push(inst, p.type + '|' + cellOf(p, 128), p);
      else push(merged, cellOf(p, 64), p);
    }
    const dummy = new THREE.Object3D();
    const lightOf = (p: { x: number; y: number; z: number; light?: number }) => Math.min(1, this.blockLightAt(p.x, p.y + 0.5, p.z) * 0.85 + (p.light ? 0.3 : 0));
    const matI = makePropMaterial(true);
    this.propMat = matI;
    const mkInst = (geoSrc: THREE.BufferGeometry, ps: typeof list, type: string) => {
      const geo = geoSrc.clone();
      const mesh = new THREE.InstancedMesh(geo, matI, ps.length);
      const lightArr = new Float32Array(ps.length * 2);
      const targets: { x: number; y: number; z: number; i: number }[] = [];
      ps.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.rot, 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        lightArr[i * 2] = p.y < 0 ? 0 : 1;
        lightArr[i * 2 + 1] = lightOf(p);
        targets.push({ x: p.x, y: p.y, z: p.z, i });
      });
      const attr = new THREE.InstancedBufferAttribute(lightArr, 2);
      geo.setAttribute('iLight', attr);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = SHADOW.has(type);
      mesh.receiveShadow = true;
      this.propMeshes.push(mesh);
      this.propLightTargets.push({ mesh, attr, list: targets });
      this.root.add(mesh);
      return mesh;
    };
    const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
    const mkMerged = (ps: typeof list, geoOf: (t: string) => THREE.BufferGeometry, shadow: boolean) => {
      let nv = 0, ni = 0;
      for (const p of ps) { const g = geoOf(p.type); nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), emi = new Float32Array(nv), il = new Float32Array(nv * 2);
      const idx = new Uint32Array(ni);
      const vlist: { x: number; y: number; z: number; i: number; n: number }[] = [];
      let ov = 0, oi = 0;
      for (const p of ps) {
        const g = geoOf(p.type);
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.rot, 0); dummy.scale.setScalar(p.s); dummy.updateMatrix();
        m4.copy(dummy.matrix); n3.getNormalMatrix(m4);
        const P = g.attributes.position, N = g.attributes.normal, Cc = g.attributes.color, E = g.attributes.emissive;
        const sky = p.y < 0 ? 0 : 1, bl = lightOf(p);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(m4); v.toArray(pos, (ov + i) * 3);
          v.fromBufferAttribute(N, i).applyMatrix3(n3).normalize(); v.toArray(nor, (ov + i) * 3);
          col[(ov + i) * 3] = Cc.getX(i); col[(ov + i) * 3 + 1] = Cc.getY(i); col[(ov + i) * 3 + 2] = Cc.getZ(i);
          emi[ov + i] = E ? E.getX(i) : 0;
          il[(ov + i) * 2] = sky; il[(ov + i) * 2 + 1] = bl;
        }
        if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi + i] = g.index.getX(i) + ov;
        else for (let i = 0; i < P.count; i++) idx[oi + i] = i + ov;
        vlist.push({ x: p.x, y: p.y, z: p.z, i: ov, n: P.count });
        oi += g.index ? g.index.count : P.count;
        ov += P.count;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('emissive', new THREE.BufferAttribute(emi, 1));
      const ilAttr = new THREE.BufferAttribute(il, 2);
      geo.setAttribute('iLight', ilAttr);
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, matI);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
      this.mergedLight.push({ attr: ilAttr, list: vlist });
      return mesh;
    };
    // frequent props → instancing
    for (const [k, ps] of inst) {
      const type = k.split('|')[0];
      const mesh = mkInst(getModelGeometry(type), ps, type);
      const s = mesh.boundingSphere!;
      this.propCells.push({ mesh, cx: s.center.x, cz: s.center.z, r: s.radius, under: ps[0].y < 0 });
    }
    // rare props → one merged mesh per 64 m cell
    for (const [, ps] of merged) {
      const mesh = mkMerged(ps, (t) => getModelGeometry(t), ps.some((p) => p.y < 0) ? false : true);
      const s = mesh.geometry.boundingSphere!;
      this.propCells.push({ mesh, cx: s.center.x, cz: s.center.z, r: s.radius, under: ps[0].y < 0 });
    }
    // trees: detailed instanced meshes near + one merged coarse LOD mesh per cell
    for (const [, ps] of trees) {
      const lod = mkMerged(ps, (t) => getModelGeometry(t + '@lod'), true);
      const near: THREE.Mesh[] = [];
      const byType = new Map<string, typeof list>();
      for (const p of ps) push(byType, p.type, p);
      for (const [type, tp] of byType) { const m = mkInst(getModelGeometry(type), tp, type); m.castShadow = false; near.push(m); }
      const s = lod.geometry.boundingSphere!;
      this.propCells.push({ mesh: near[0], near, lod, cx: s.center.x, cz: s.center.z, r: s.radius, under: false });
    }
  }
  private mergedLight: { attr: THREE.BufferAttribute; list: { x: number; y: number; z: number; i: number; n: number }[] }[] = [];
  private updatePropLights(z: Zone) {
    const x0 = z.zx * ZW, z0 = z.zz * ZW;
    const inZone = (p: { x: number; y: number; z: number }) => !(p.x < x0 || p.x >= x0 + ZW || p.z < z0 || p.z >= z0 + ZW || p.y < 0);
    for (const t of this.propLightTargets) {
      let dirty = false;
      for (const p of t.list) {
        if (!inZone(p)) continue;
        t.attr.setX(p.i, this.skyAt(p.x, p.y + 1.2, p.z));
        dirty = true;
      }
      if (dirty) t.attr.needsUpdate = true;
    }
    for (const t of this.mergedLight) {
      let dirty = false;
      for (const p of t.list) {
        if (!inZone(p)) continue;
        const sk = this.skyAt(p.x, p.y + 1.2, p.z);
        for (let i = 0; i < p.n; i++) t.attr.setX(p.i + i, sk);
        dirty = true;
      }
      if (dirty) t.attr.needsUpdate = true;
    }
  }
  /** distance culling + tree LOD switching; `under` hides the surface world in dungeons */
  cullProps(px: number, pz: number, under = false) {
    const vd = this.viewDist;
    for (const c of this.propCells) {
      const dc = Math.hypot(c.cx - px, c.cz - pz);
      const vis = dc - c.r < vd && (!under || c.under);
      if (c.lod && c.near) {
        const near = dc - c.r < 10;
        for (const m of c.near) m.visible = vis && near;
        c.lod.visible = vis;
        c.lod.material = near ? this.shadowOnly : this.propMat!;
      } else c.mesh.visible = vis;
    }
  }
}
function push<T>(m: Map<string, T[]>, k: string, v: T) {
  const a = m.get(k);
  if (a) a.push(v); else m.set(k, [v]);
}
