import * as THREE from 'three';
import { B, BLOCKS, IS_OPAQUE, IS_SOLID, IS_MODEL, LIGHT_EMIT, TILE, IS_TRANSPARENT, IS_CUTOUT } from './blocks';
import { CS, H, idx as macroIdx, WorldGen, GenColumn } from './worldgen';
import { getModelGeometry } from './models';
import { TownData } from './town';
import { hash3 } from './noise';
import { makeModelMaterial, makeTerrainMaterial, makeWaterMaterial } from './lighting';

// ===========================================================================
// MINI-VOXEL WORLD
// Every block is a 4×4×4 grid of mini-voxels (0.25 units). Chunks hold
// 16×16×16 blocks = 64×64×64 mini-voxels in a Uint8Array (1 byte = material).
// Chunks that consist of one material only are stored as a single value.
// Meshing: face culling + greedy meshing (faces with identical material,
// ambient occlusion and light are merged into large quads).
// Decorative "model blocks" (lanterns, counters, flowers …) are even finer
// 16³ micro models stored per block cell.
// ===========================================================================

export const S = 4;              // mini-voxels per block edge
export const CM = 64;            // mini-voxels per chunk edge
export const VCH = H / CS;       // vertical chunks per column (6)
export const HM = H * S;         // world height in mini-voxels
const P = CM + 2;                // padded edge
const PP = P * P;

const LEAFY = new Uint8Array(256);
LEAFY[B.LEAVES] = LEAFY[B.PINE_LEAVES] = LEAFY[B.SNOW_LEAVES] = 1;
const HIDES = new Uint8Array(256); // neighbour hides the face of an opaque voxel
for (let i = 0; i < 256; i++) HIDES[i] = IS_OPAQUE[i] && !IS_CUTOUT[i] ? 1 : 0;
const SMOOTH = new Uint8Array(256);
for (const b of [B.GRASS, B.SAND, B.SNOW, B.DIRT, B.GRAVEL, B.SANDSTONE, B.STONE]) SMOOTH[b] = 1;

const FACE_LAYER = new Int16Array(256 * 6);
for (const d of BLOCKS) {
  if (!d || !d.tiles) continue;
  const [top, bottom, side] = d.tiles;
  for (let f = 0; f < 6; f++) FACE_LAYER[d.id * 6 + f] = TILE[f === 2 ? top : f === 3 ? bottom : side];
}

export interface Light { x: number; y: number; z: number; r: number }

export class Chunk {
  data: Uint8Array | null = null;
  uniform = 0;
  group = new THREE.Group();
  meshed = false;
  dirty = true;
  constructor(public cx: number, public cy: number, public cz: number) {
    this.group.position.set(cx * CS, cy * CS, cz * CS);
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
  }
  get key() { return `${this.cx},${this.cy},${this.cz}`; }
  materialize() {
    if (!this.data) this.data = new Uint8Array(CM * CM * CM).fill(this.uniform);
    return this.data;
  }
  compress() {
    const d = this.data;
    if (!d) return;
    const v = d[0];
    for (let i = 1; i < d.length; i++) if (d[i] !== v) return;
    this.uniform = v;
    this.data = null;
  }
}

export class Column {
  chunks: Chunk[] = [];
  models = new Map<number, number>(); // macro local index (x + z*16 + y*256) -> model block id
  topAny = new Int16Array(CM * CM).fill(-1);   // highest opaque mini (incl. leaves)
  topSolid = new Int16Array(CM * CM).fill(-1); // highest opaque mini (excl. leaves)
  lights: Light[] = [];
  constructor(public cx: number, public cz: number) {
    for (let cy = 0; cy < VCH; cy++) this.chunks.push(new Chunk(cx, cy, cz));
  }
  get key() { return this.cx + ',' + this.cz; }
  get ready() { return this.chunks.every((c) => c.meshed); }

  computeHeights(lx0 = 0, lz0 = 0, lx1 = CM - 1, lz1 = CM - 1) {
    for (let z = lz0; z <= lz1; z++)
      for (let x = lx0; x <= lx1; x++) {
        let any = -1, sol = -1;
        outer: for (let cy = VCH - 1; cy >= 0; cy--) {
          const ch = this.chunks[cy];
          if (!ch.data) {
            const u = ch.uniform;
            if (!u || !IS_OPAQUE[u]) continue;
            if (any < 0) any = cy * CM + CM - 1;
            if (!LEAFY[u]) { sol = cy * CM + CM - 1; break; }
            continue;
          }
          const d = ch.data;
          const base = x + z * CM;
          for (let y = CM - 1; y >= 0; y--) {
            const m = d[base + y * CM * CM];
            if (!m || !IS_OPAQUE[m]) continue;
            if (any < 0) any = cy * CM + y;
            if (!LEAFY[m]) { sol = cy * CM + y; break outer; }
          }
        }
        this.topAny[x + z * CM] = Math.max(any, sol);
        this.topSolid[x + z * CM] = sol;
      }
  }
  computeLights() {
    this.lights = [];
    for (const [k, id] of this.models) {
      if (!LIGHT_EMIT[id]) continue;
      const x = k & 15, z = (k >> 4) & 15, y = k >> 8;
      this.lights.push({ x: this.cx * CS + x + 0.5, y: y + 0.5, z: this.cz * CS + z + 0.5, r: LIGHT_EMIT[id] });
    }
  }
}

export interface RayHit {
  mx: number; my: number; mz: number; // mini voxel
  x: number; y: number; z: number;    // block cell
  nx: number; ny: number; nz: number;
  id: number; model: boolean; dist: number;
}

const mkey = (x: number, y: number, z: number) => x + z * CS + y * CS * CS;

export class World {
  columns = new Map<string, Column>();
  miniMods = new Map<string, Map<number, number>>();
  modelMods = new Map<string, Map<number, number>>();
  gen: WorldGen;
  renderDistance = 6;
  root = new THREE.Group();
  matOpaque: THREE.ShaderMaterial;
  matGlass: THREE.ShaderMaterial;
  matWater: THREE.ShaderMaterial;
  matModel: THREE.ShaderMaterial;
  private townLightsByChunk = new Map<string, Light[]>();
  lastMeshMs = 0;
  onEdit?: (op: EditOp) => void;

  constructor(seed: number, public town: TownData, tex: THREE.DataArrayTexture) {
    this.gen = new WorldGen(seed, town);
    this.matOpaque = makeTerrainMaterial(tex, 'opaque');
    this.matGlass = makeTerrainMaterial(tex, 'glass');
    this.matWater = makeWaterMaterial(tex, TILE.water);
    this.matModel = makeModelMaterial(true);
    this.matModel.vertexShader = this.matModel.vertexShader.replace('mat4 m = modelMatrix * instanceMatrix;', 'mat4 m = modelMatrix;');
    for (const l of town.lights) {
      const k = Math.floor(l.x / CS) + ',' + Math.floor(l.z / CS);
      const arr = this.townLightsByChunk.get(k) ?? [];
      arr.push(l);
      this.townLightsByChunk.set(k, arr);
    }
  }
  setTexture(tex: THREE.DataArrayTexture) {
    for (const m of [this.matOpaque, this.matGlass, this.matWater]) m.uniforms.uTex.value = tex;
  }

  // ------------------------------------------------------------------ access
  columnAt(x: number, z: number) {
    return this.columns.get(Math.floor(x / CS) + ',' + Math.floor(z / CS));
  }
  getMini(mx: number, my: number, mz: number): number {
    if (my < 0) return B.BEDROCK;
    if (my >= HM) return B.AIR;
    const col = this.columns.get((mx >> 6) + ',' + (mz >> 6));
    if (!col) return my < 26 * S ? B.STONE : B.AIR;
    const ch = col.chunks[my >> 6];
    if (!ch.data) return ch.uniform;
    return ch.data[(mx & 63) + (mz & 63) * CM + (my & 63) * CM * CM];
  }
  modelAt(x: number, y: number, z: number): number {
    if (y < 0 || y >= H) return 0;
    const col = this.columns.get((x >> 4) + ',' + (z >> 4));
    return col?.models.get(mkey(x & 15, y, z & 15)) ?? 0;
  }
  /** Block-level id: model id, or the material inside the cell */
  getBlock(x: number, y: number, z: number): number {
    const m = this.modelAt(x, y, z);
    if (m) return m;
    return this.getMini(x * S + 1, y * S + 1, z * S + 1);
  }
  materialAt(x: number, y: number, z: number) {
    return this.getMini(Math.floor(x * S), Math.floor(y * S), Math.floor(z * S));
  }
  isSolid(x: number, y: number, z: number) {
    const mx = Math.floor(x * S), my = Math.floor(y * S), mz = Math.floor(z * S);
    if (IS_SOLID[this.getMini(mx, my, mz)]) return true;
    const m = this.modelAt(mx >> 2, my >> 2, mz >> 2);
    return m !== 0 && IS_SOLID[m] === 1;
  }
  isSolidMini(mx: number, my: number, mz: number) {
    if (IS_SOLID[this.getMini(mx, my, mz)]) return true;
    const m = this.modelAt(mx >> 2, my >> 2, mz >> 2);
    return m !== 0 && IS_SOLID[m] === 1;
  }
  isLoaded(x: number, z: number) {
    const c = this.columnAt(x, z);
    return !!c && c.ready;
  }
  /** top of the terrain (incl. leaves) in block units, and its material */
  surfaceAt(x: number, z: number): { y: number; id: number } | null {
    const col = this.columnAt(x, z);
    if (!col) return null;
    const mx = Math.floor(x * S) & 63, mz = Math.floor(z * S) & 63;
    const t = col.topAny[mx + mz * CM];
    return { y: (t + 1) / S, id: t >= 0 ? this.getMini(Math.floor(x * S), t, Math.floor(z * S)) : B.AIR };
  }
  groundY(x: number, z: number) {
    const s = this.surfaceAt(x, z);
    return s ? s.y : -1e9;
  }

  // ------------------------------------------------------------------ light
  skyMini(mx: number, my: number, mz: number): number {
    const col = this.columns.get((mx >> 6) + ',' + (mz >> 6));
    if (!col) return 1;
    const i = (mx & 63) + (mz & 63) * CM;
    if (my > col.topAny[i]) return 1;
    if (my > col.topSolid[i]) return 0.55;
    return 0;
  }
  /** sky visibility of a block cell (feet/head level) */
  skyCell(x: number, y: number, z: number) {
    return this.skyMini(x * S + 2, y * S + 1, z * S + 2);
  }
  lightsNear(x: number, z: number, rad: number): Light[] {
    const out: Light[] = [];
    const c0x = Math.floor((x - rad) / CS), c1x = Math.floor((x + rad) / CS);
    const c0z = Math.floor((z - rad) / CS), c1z = Math.floor((z + rad) / CS);
    for (let cx = c0x; cx <= c1x; cx++)
      for (let cz = c0z; cz <= c1z; cz++) {
        const k = cx + ',' + cz;
        const c = this.columns.get(k);
        if (c) for (const l of c.lights) out.push(l);
        const tl = this.townLightsByChunk.get(k);
        if (tl) for (const l of tl) out.push(l);
      }
    return out;
  }
  blockLightAt(x: number, y: number, z: number, lights?: Light[]): number {
    const ls = lights ?? this.lightsNear(x, z, 12);
    let s = 0;
    for (const l of ls) {
      const d = Math.hypot(l.x - x, l.y - y, l.z - z);
      if (d < l.r) s += 1 - d / l.r;
    }
    return Math.min(1.25, s);
  }
  lightAt(x: number, y: number, z: number): [number, number] {
    const mx = Math.floor(x * S), my = Math.floor((y + 1) * S), mz = Math.floor(z * S);
    let sky = 0;
    for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) sky += this.skyMini(mx + dx, my, mz + dz);
    return [sky / 5, this.blockLightAt(x, y + 0.6, z)];
  }

  // ------------------------------------------------------------------ raycast (mini DDA)
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number, pickWater = false): RayHit | null {
    const ox = o.x * S, oy = o.y * S, oz = o.z * S;
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
    const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
    let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity;
    let tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity;
    let tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
    let nx = 0, ny = 0, nz = 0, t = 0;
    const max = maxDist * S;
    for (let i = 0; i < 400 && t <= max; i++) {
      const m = this.modelAt(x >> 2, y >> 2, z >> 2);
      if (m) return { mx: x, my: y, mz: z, x: x >> 2, y: y >> 2, z: z >> 2, nx, ny, nz, id: m, model: true, dist: t / S };
      const id = this.getMini(x, y, z);
      if (id !== B.AIR && (id !== B.WATER || pickWater)) return { mx: x, my: y, mz: z, x: x >> 2, y: y >> 2, z: z >> 2, nx, ny, nz, id, model: false, dist: t / S };
      if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
    }
    return null;
  }

  // ------------------------------------------------------------------ editing
  private markDirty(col: Column, cy: number) {
    if (cy >= 0 && cy < VCH) col.chunks[cy].dirty = true;
  }
  private writeMini(mx: number, my: number, mz: number, id: number, record: boolean): number {
    if (my <= 0 || my >= HM) return -1;
    const col = this.columns.get((mx >> 6) + ',' + (mz >> 6));
    if (!col) return -1;
    const ch = col.chunks[my >> 6];
    const i = (mx & 63) + (mz & 63) * CM + (my & 63) * CM * CM;
    const cur = ch.data ? ch.data[i] : ch.uniform;
    if (cur === id) return -1;
    ch.materialize()[i] = id;
    if (record) {
      let m = this.miniMods.get(ch.key);
      if (!m) this.miniMods.set(ch.key, (m = new Map()));
      m.set(i, id);
    }
    ch.dirty = true;
    const lx = mx & 63, ly = my & 63, lz = mz & 63;
    if (ly === 0) this.markDirty(col, ch.cy - 1);
    if (ly === 63) this.markDirty(col, ch.cy + 1);
    const nb = (dx: number, dz: number) => { const c = this.columns.get(col.cx + dx + ',' + (col.cz + dz)); if (c) c.chunks[ch.cy].dirty = true; };
    if (lx === 0) nb(-1, 0);
    if (lx === 63) nb(1, 0);
    if (lz === 0) nb(0, -1);
    if (lz === 63) nb(0, 1);
    return cur;
  }
  private afterColumnEdit(col: Column, lx0: number, lz0: number, lx1: number, lz1: number, cyMax: number) {
    const before = col.topAny.slice();
    col.computeHeights(lx0, lz0, lx1, lz1);
    let changed = false;
    for (let z = lz0; z <= lz1 && !changed; z++) for (let x = lx0; x <= lx1; x++) if (before[x + z * CM] !== col.topAny[x + z * CM]) { changed = true; break; }
    if (changed) for (let cy = 0; cy <= cyMax; cy++) if (col.chunks[cy].meshed && (col.chunks[cy].data || col.chunks[cy].uniform)) col.chunks[cy].dirty = true;
  }

  /** set one mini-voxel */
  setMini(mx: number, my: number, mz: number, id: number, record = true, broadcast = true): boolean {
    const old = this.writeMini(mx, my, mz, id, record);
    if (old < 0) return false;
    const col = this.columns.get((mx >> 6) + ',' + (mz >> 6))!;
    this.afterColumnEdit(col, mx & 63, mz & 63, mx & 63, mz & 63, my >> 6);
    if (broadcast) this.onEdit?.({ k: 'm', p: [mx, my, mz], id });
    return true;
  }

  /** set a whole block cell (4×4×4 minis) or a model block */
  setBlock(x: number, y: number, z: number, id: number, record = true, broadcast = true): boolean {
    if (y <= 0 || y >= H) return false;
    const col = this.columns.get((x >> 4) + ',' + (z >> 4));
    if (!col) return false;
    const k = mkey(x & 15, y, z & 15);
    const hadModel = col.models.get(k) ?? 0;
    let changed = false;
    if (IS_MODEL[id]) {
      if (hadModel === id) return false;
      col.models.set(k, id);
      changed = true;
    } else {
      if (hadModel) { col.models.delete(k); changed = true; }
      const tpl = id === B.GLASS ? this.windowTemplate(x, y, z) : null;
      for (let ly = 0; ly < S; ly++)
        for (let lz = 0; lz < S; lz++)
          for (let lx = 0; lx < S; lx++) {
            const m = tpl ? tpl[lx + lz * 4 + ly * 16] : id;
            if (this.writeMini(x * S + lx, y * S + ly, z * S + lz, m, record) >= 0) changed = true;
          }
    }
    if (!changed) return false;
    if (record) {
      let mm = this.modelMods.get(col.key);
      if (!mm) this.modelMods.set(col.key, (mm = new Map()));
      mm.set(k, IS_MODEL[id] ? id : 0);
    }
    col.computeLights();
    const lx = (x & 15) * S, lz = (z & 15) * S;
    this.afterColumnEdit(col, lx, lz, lx + 3, lz + 3, y >> 4);
    col.chunks[y >> 4].dirty = true;
    // lights changed → neighbouring columns need new light values
    if (LIGHT_EMIT[id] || LIGHT_EMIT[hadModel]) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const c = this.columns.get(col.cx + dx + ',' + (col.cz + dz));
        if (c) for (const ch of c.chunks) if (ch.meshed && Math.abs(ch.cy - (y >> 4)) <= 1) ch.dirty = true;
      }
    }
    if (broadcast) this.onEdit?.({ k: 'b', p: [x, y, z], id });
    return true;
  }

  /** window: frame mini-voxels around a 2×2 glass pane, recessed in the wall */
  private windowTemplate(x: number, y: number, z: number, macro?: (x: number, y: number, z: number) => number): Uint8Array {
    const get = macro ?? ((a: number, b: number, c: number) => this.getBlock(a, b, c));
    const solidX = (get(x - 1, y, z) ? 1 : 0) + (get(x + 1, y, z) ? 1 : 0);
    const solidZ = (get(x, y, z - 1) ? 1 : 0) + (get(x, y, z + 1) ? 1 : 0);
    const alongX = solidX >= solidZ;
    const nextU = alongX ? get(x + 1, y, z) : get(x, y, z + 1);
    const above = get(x, y + 1, z), below = get(x, y - 1, z);
    const t = new Uint8Array(64);
    for (let ly = 0; ly < 4; ly++)
      for (let lz = 0; lz < 4; lz++)
        for (let lx = 0; lx < 4; lx++) {
          const u = alongX ? lx : lz, d = alongX ? lz : lx;
          let m = 0;
          const frame = u === 0 || ly === 0 || (u === 3 && nextU !== B.GLASS) || (ly === 3 && above !== B.GLASS);
          if (ly === 0 && below !== B.GLASS) m = B.FRAME; // sill
          else if (d === 1 || d === 2) m = frame ? B.FRAME : B.GLASS;
          t[lx + lz * 4 + ly * 16] = m;
        }
    return t;
  }

  applyOp(op: EditOp) {
    if (op.k === 'm') this.setMini(op.p[0], op.p[1], op.p[2], op.id, true, false);
    else this.setBlock(op.p[0], op.p[1], op.p[2], op.id, true, false);
  }

  // ------------------------------------------------------------------ generation
  private buildColumn(cx: number, cz: number): Column {
    const col = new Column(cx, cz);
    const g = this.gen.generateChunk(cx, cz);
    this.expand(col, g);
    // persistent modifications
    for (const ch of col.chunks) {
      const m = this.miniMods.get(ch.key);
      if (m) { const d = ch.materialize(); for (const [i, id] of m) d[i] = id; }
    }
    const mm = this.modelMods.get(col.key);
    if (mm) for (const [k, id] of mm) { if (id) col.models.set(k, id); else col.models.delete(k); }
    for (const ch of col.chunks) ch.compress();
    col.computeHeights();
    col.computeLights();
    return col;
  }

  private expand(col: Column, g: GenColumn) {
    const { data, hs, margin: M, natural } = g;
    const W = CS + 2 * M;
    const arrays = col.chunks.map((c) => c.materialize());
    const macro = (x: number, y: number, z: number) => (x < 0 || z < 0 || x >= CS || z >= CS || y < 0 || y >= H ? 0 : data[macroIdx(x, y, z)]);
    const put = (mx: number, my: number, mz: number, id: number) => { arrays[my >> 6][mx + mz * CM + (my & 63) * CM * CM] = id; };
    const getm = (mx: number, my: number, mz: number) => arrays[my >> 6][mx + mz * CM + (my & 63) * CM * CM];
    const wx0 = col.cx * CS, wz0 = col.cz * CS;
    for (let y = 0; y < H; y++)
      for (let z = 0; z < CS; z++)
        for (let x = 0; x < CS; x++) {
          const id = data[macroIdx(x, y, z)];
          if (!id) continue;
          if (IS_MODEL[id]) { col.models.set(mkey(x, y, z), id); continue; }
          const leafy = LEAFY[id] === 1;
          const tpl = id === B.GLASS ? this.windowTemplate(x, y, z, macro) : null;
          for (let ly = 0; ly < S; ly++)
            for (let lz = 0; lz < S; lz++)
              for (let lx = 0; lx < S; lx++) {
                const mx = x * S + lx, my = y * S + ly, mz = z * S + lz;
                let m = tpl ? tpl[lx + lz * 4 + ly * 16] : id;
                if (leafy && hash3(wx0 * S + mx, my, wz0 * S + mz, 17) < 0.17) m = 0;
                if (id === B.SNOW_LEAVES && ly === 3 && m) m = B.SNOW;
                if (m) put(mx, my, mz, m);
              }
        }
    // ---- smooth natural terrain surfaces on the 0.25 grid
    const hAt = (x: number, z: number) => hs[x + M + (z + M) * W];
    const blades: number[] = []; // grass mini columns: mx, top my, mz
    for (let z = 0; z < CS; z++)
      for (let x = 0; x < CS; x++) {
        if (!natural[x + z * CS]) continue;
        const h = hAt(x, z);
        if (h < 2 || h >= H - 3) continue;
        const top = data[macroIdx(x, h, z)];
        if (!SMOOTH[top]) continue;
        const above = data[macroIdx(x, h + 1, z)];
        if (above && above !== B.WATER && !IS_MODEL[above]) continue;
        let cliff = false;
        for (let dz = -1; dz <= 1 && !cliff; dz++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(hAt(x + dx, z + dz) - h) > 1) { cliff = true; break; }
        if (cliff) continue;
        const sub = top === B.GRASS || top === B.SNOW ? B.DIRT : top;
        const fill = above === B.WATER ? B.WATER : B.AIR;
        const base = h * S;
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            const px = x + (i + 0.5) / S - 0.5, pz = z + (j + 0.5) / S - 0.5;
            const x0 = Math.floor(px), z0 = Math.floor(pz);
            const tx = px - x0, tz = pz - z0;
            const s00 = hAt(x0, z0), s10 = hAt(x0 + 1, z0), s01 = hAt(x0, z0 + 1), s11 = hAt(x0 + 1, z0 + 1);
            const s = (s00 * (1 - tx) + s10 * tx) * (1 - tz) + (s01 * (1 - tx) + s11 * tx) * tz + 1;
            const t = Math.max(base + 1, Math.min(base + 7, Math.round(s * S)));
            const mx = x * S + i, mz = z * S + j;
            if (top === B.GRASS) blades.push(mx, t, mz);
            for (let my = base; my < base + 8; my++) {
              if (my >= t) {
                if (my < base + 4) put(mx, my, mz, fill);
              } else if (my >= base + 4) {
                const cur = getm(mx, my, mz);
                if (cur === B.AIR || cur === B.WATER) put(mx, my, mz, my === t - 1 ? top : sub);
              } else put(mx, my, mz, my === t - 1 ? top : sub);
            }
          }
      }
    this.growGrass(col, data, blades, natural, arrays);
  }

  /** dense tall grass made of mini-voxel blades (like the reference look) */
  private growGrass(col: Column, data: Uint8Array, blades: number[], natural: Uint8Array, arrays: Uint8Array[]) {
    const wx0 = col.cx * CS * S, wz0 = col.cz * CS * S;
    const seen = new Uint8Array(CM * CM);
    for (let i = 0; i < blades.length; i += 3) seen[blades[i] + blades[i + 2] * CM] = 1;
    // flat grass blocks (town lawns, cliffs) that were not smoothed
    for (let z = 0; z < CS; z++)
      for (let x = 0; x < CS; x++) {
        for (let y = H - 2; y > 1; y--) {
          const id = data[macroIdx(x, y, z)];
          if (!id || IS_MODEL[id]) continue;
          if (id === B.GRASS && !data[macroIdx(x, y + 1, z)]) {
            for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) if (!seen[x * S + i + (z * S + j) * CM]) blades.push(x * S + i, (y + 1) * S, z * S + j);
          }
          break;
        }
      }
    for (let k = 0; k < blades.length; k += 3) {
      const mx = blades[k], my = blades[k + 1], mz = blades[k + 2];
      const gx = wx0 + mx, gz = wz0 + mz;
      const isNat = natural[(mx >> 2) + (mz >> 2) * CS] === 1;
      const patch = hash3(Math.floor(gx / 22), 0, Math.floor(gz / 22), 5);
      const dens = isNat ? 0.22 + patch * 0.45 : 0.1;
      const r = hash3(gx, 7, gz, 31);
      if (r > dens || my + 3 >= HM) continue;
      const hgt = 1 + Math.floor(hash3(gx, 9, gz, 33) * (isNat ? 3.4 : 2));
      const mat = hash3(Math.floor(gx / 9), 1, Math.floor(gz / 9), 8) > 0.82 ? B.DRYGRASS : B.TALLGRASS;
      for (let h = 0; h < hgt; h++) {
        const y = my + h;
        const a = arrays[y >> 6];
        const ii = mx + mz * CM + (y & 63) * CM * CM;
        if (a[ii] !== B.AIR) break;
        if (IS_MODEL[data[macroIdx(mx >> 2, y >> 2, mz >> 2)]] && h === 0) break;
        a[ii] = mat;
      }
    }
  }

  // ------------------------------------------------------------------ streaming
  private ensureColumn(cx: number, cz: number) {
    const k = cx + ',' + cz;
    let c = this.columns.get(k);
    if (c) return c;
    c = this.buildColumn(cx, cz);
    this.columns.set(k, c);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.columns.get(cx + dx + ',' + (cz + dz));
      if (n) for (const ch of n.chunks) if (ch.meshed) ch.dirty = true;
    }
    return c;
  }
  private neighboursReady(cx: number, cz: number) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!this.columns.has(cx + dx + ',' + (cz + dz))) return false;
    return true;
  }

  preload(x: number, z: number, r: number) {
    const pcx = Math.floor(x / CS), pcz = Math.floor(z / CS);
    for (let dx = -r - 1; dx <= r + 1; dx++) for (let dz = -r - 1; dz <= r + 1; dz++) this.ensureColumn(pcx + dx, pcz + dz);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      const c = this.columns.get(pcx + dx + ',' + (pcz + dz))!;
      for (const ch of c.chunks) if (ch.dirty) this.meshChunk(c, ch);
    }
  }

  update(px: number, pz: number, budgetMs = 7) {
    const t0 = performance.now();
    const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
    const R = this.renderDistance;
    const cand: [number, number, number][] = [];
    for (let dx = -R - 1; dx <= R + 1; dx++)
      for (let dz = -R - 1; dz <= R + 1; dz++) {
        const d = dx * dx + dz * dz;
        if (d > (R + 1.5) * (R + 1.5)) continue;
        cand.push([d, pcx + dx, pcz + dz]);
      }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz] of cand) {
      if (performance.now() - t0 > budgetMs * 0.4) break;
      if (!this.columns.has(cx + ',' + cz)) this.ensureColumn(cx, cz);
    }
    let meshed = 0;
    for (const [d, cx, cz] of cand) {
      if (performance.now() - t0 > budgetMs && meshed > 0) break;
      if (d > (R + 0.5) * (R + 0.5)) continue;
      const c = this.columns.get(cx + ',' + cz);
      if (!c || !this.neighboursReady(cx, cz)) continue;
      for (const ch of c.chunks) {
        if (!ch.dirty) continue;
        this.meshChunk(c, ch);
        meshed++;
        if (performance.now() - t0 > budgetMs) break;
      }
    }
    for (const [k, c] of this.columns) {
      const dx = c.cx - pcx, dz = c.cz - pcz;
      if (dx * dx + dz * dz > (R + 3) * (R + 3)) {
        for (const ch of c.chunks) this.disposeChunk(ch);
        this.columns.delete(k);
      }
    }
  }
  pendingCount(px: number, pz: number) {
    const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
    let n = 0;
    const R = Math.min(this.renderDistance, 3);
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) { const c = this.columns.get(pcx + dx + ',' + (pcz + dz)); if (!c || !c.ready) n++; }
    return n;
  }
  private disposeChunk(ch: Chunk) {
    for (const m of ch.group.children) (m as THREE.Mesh).geometry.dispose();
    ch.group.clear();
    this.root.remove(ch.group);
  }
  remeshAll() {
    for (const c of this.columns.values()) for (const ch of c.chunks) ch.dirty = true;
  }

  // ------------------------------------------------------------------ meshing
  meshChunk(col: Column, ch: Chunk) {
    const t0 = performance.now();
    ch.dirty = false;
    ch.meshed = true;
    for (const m of ch.group.children) (m as THREE.Mesh).geometry.dispose();
    ch.group.clear();
    const y0 = ch.cy * CS, y1 = y0 + CS;
    const hasModels = [...col.models.keys()].some((k) => (k >> 8) >= y0 && (k >> 8) < y1);
    // empty / fully hidden chunks
    if (!ch.data && !ch.uniform && !hasModels) return;
    if (!ch.data && HIDES[ch.uniform] && !hasModels) {
      let hidden = true;
      const ns: (Chunk | undefined)[] = [col.chunks[ch.cy + 1], col.chunks[ch.cy - 1]];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ns.push(this.columns.get(col.cx + dx + ',' + (col.cz + dz))?.chunks[ch.cy]);
      for (const n of ns) if (n && (n.data || !HIDES[n.uniform])) { hidden = false; break; }
      if (hidden) return;
    }

    // padded copy (66³)
    const pad = new Uint8Array(P * P * P);
    const bx = ch.cx * CM, by = ch.cy * CM, bz = ch.cz * CM;
    const d = ch.data;
    for (let y = 0; y < CM; y++)
      for (let z = 0; z < CM; z++) {
        const o = 1 + (z + 1) * P + (y + 1) * PP;
        if (d) pad.set(d.subarray(z * CM + y * CM * CM, z * CM + y * CM * CM + CM), o);
        else pad.fill(ch.uniform, o, o + CM);
      }
    for (let y = -1; y <= CM; y++)
      for (let z = -1; z <= CM; z++)
        for (let x = -1; x <= CM; x++) {
          if (x >= 0 && x < CM && y >= 0 && y < CM && z >= 0 && z < CM) { x = CM - 1; continue; }
          pad[x + 1 + (z + 1) * P + (y + 1) * PP] = this.getMini(bx + x, by + y, bz + z);
        }

    const lights = this.lightsNear(ch.cx * CS + 8, ch.cz * CS + 8, 8 + 12).filter((l) => l.y > y0 - 12 && l.y < y1 + 12);
    const O = new QuadBuf(), G = new QuadBuf(), Wt = new QuadBuf();
    const st = [1, PP, P]; // strides for x, y, z
    const mask = new Int32Array(CM * CM);
    const wpos = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const u = (a + 1) % 3, v = (a + 2) % 3;
      const sa = st[a], su = st[u], sv = st[v];
      for (const s of [1, -1]) {
        const f = a * 2 + (s > 0 ? 0 : 1);
        const ns = s * sa;
        for (let i = 0; i < CM; i++) {
          let any = false;
          for (let vv = 0; vv < CM; vv++) {
            for (let uu = 0; uu < CM; uu++) {
              const p = 1 + PP + P + i * sa + uu * su + vv * sv;
              const b = pad[p];
              let key = 0;
              if (b) {
                const nb = pad[p + ns];
                let vis: boolean;
                if (b === B.WATER) vis = nb === B.AIR && !(a === 1 && s < 0);
                else if (IS_TRANSPARENT[b]) vis = nb !== b && !HIDES[nb];
                else vis = !HIDES[nb] && !(IS_CUTOUT[b] && nb === b);
                if (vis) {
                  const q = p + ns;
                  const o1 = IS_OPAQUE[pad[q - su]], o2 = IS_OPAQUE[pad[q + su]], o3 = IS_OPAQUE[pad[q - sv]], o4 = IS_OPAQUE[pad[q + sv]];
                  const ao = (s1: number, s2: number, c: number) => (s1 && s2 ? 0 : 3 - (s1 + s2 + c));
                  const aA = ao(o1, o3, IS_OPAQUE[pad[q - su - sv]]);
                  const aB = ao(o2, o3, IS_OPAQUE[pad[q + su - sv]]);
                  const aC = ao(o2, o4, IS_OPAQUE[pad[q + su + sv]]);
                  const aD = ao(o1, o4, IS_OPAQUE[pad[q - su + sv]]);
                  // world mini coords of the air cell in front
                  wpos[a] = i + s; wpos[u] = uu; wpos[v] = vv;
                  const sky = this.skyMini(bx + wpos[0], by + wpos[1], bz + wpos[2]);
                  const skyQ = sky >= 1 ? 2 : sky > 0 ? 1 : 0;
                  let blQ = 0;
                  if (lights.length) {
                    const cxw = ch.cx * CS + (wpos[0] + 0.5) / S, cyw = y0 + (wpos[1] + 0.5) / S, czw = ch.cz * CS + (wpos[2] + 0.5) / S;
                    let bl = 0;
                    for (const l of lights) {
                      const lx = l.x - cxw, ly = l.y - cyw, lz = l.z - czw;
                      const dd = Math.sqrt(lx * lx + ly * ly + lz * lz);
                      if (dd >= l.r) continue;
                      const comp = a === 0 ? lx : a === 1 ? ly : lz;
                      const facing = (comp * s) / (dd + 0.001);
                      if (facing < -0.25) continue;
                      bl += (1 - dd / l.r) * (0.55 + 0.45 * Math.max(0, facing));
                    }
                    blQ = Math.min(15, Math.round(Math.min(1.2, bl) * 12.5));
                  }
                  key = b | (aA << 8) | (aB << 10) | (aC << 12) | (aD << 14) | (skyQ << 16) | (blQ << 18) | (1 << 23);
                  any = true;
                }
              }
              mask[uu + vv * CM] = key;
            }
          }
          if (!any) continue;
          // greedy merge
          for (let vv = 0; vv < CM; vv++)
            for (let uu = 0; uu < CM; ) {
              const k = mask[uu + vv * CM];
              if (!k) { uu++; continue; }
              let w = 1;
              while (uu + w < CM && mask[uu + w + vv * CM] === k) w++;
              let h = 1;
              outer: while (vv + h < CM) {
                for (let t = 0; t < w; t++) if (mask[uu + t + (vv + h) * CM] !== k) break outer;
                h++;
              }
              for (let hh = 0; hh < h; hh++) mask.fill(0, uu + (vv + hh) * CM, uu + w + (vv + hh) * CM);
              const mat = k & 255;
              const aoV = [(k >> 8) & 3, (k >> 10) & 3, (k >> 12) & 3, (k >> 14) & 3];
              const sky = [0, 0.55, 1][(k >> 16) & 3];
              const bl = ((k >> 18) & 15) / 12.5;
              const buf = mat === B.WATER ? Wt : IS_TRANSPARENT[mat] ? G : O;
              const plane = (i + (s > 0 ? 1 : 0)) / S;
              const cu = [uu / S, (uu + w) / S, (uu + w) / S, uu / S];
              const cv = [vv / S, vv / S, (vv + h) / S, (vv + h) / S];
              const order = s > 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
              const base = buf.count;
              const pos = [0, 0, 0];
              for (const c of order) {
                pos[a] = plane; pos[u] = cu[c]; pos[v] = cv[c];
                buf.push(pos[0], pos[1], pos[2], a, s, FACE_LAYER[mat * 6 + f], 0.5 + aoV[c] * 0.1667, sky, bl);
              }
              const o0 = aoV[order[0]], o1 = aoV[order[1]], o2 = aoV[order[2]], o3 = aoV[order[3]];
              if (o0 + o2 < o1 + o3) buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
              else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
              uu += w;
            }
        }
      }
    }

    // model blocks (micro-voxel props) living in this chunk
    const Mb = new ModelBuf();
    if (hasModels) {
      for (const [k, id] of col.models) {
        const y = k >> 8;
        if (y < y0 || y >= y1) continue;
        const x = k & 15, z = (k >> 4) & 15;
        const g = getModelGeometry(BLOCKS[id].model!);
        const wx = col.cx * CS + x, wz = col.cz * CS + z;
        let rot = 0;
        if (id === B.COUNTER) rot = this.modelAt(wx, y, wz - 1) === B.COUNTER || this.modelAt(wx, y, wz + 1) === B.COUNTER ? 1 : 0;
        else if (id !== B.LANTERN && id !== B.CRYSTAL) rot = Math.floor(hash3(wx, y, wz, 3) * 4);
        // rest on the mini-voxel surface inside / below the cell
        let off = 0;
        const cmx = wx * S + 2, cmz = wz * S + 2;
        for (let my = y * S + 3; my >= y * S - 4; my--) if (IS_SOLID[this.getMini(cmx, my, cmz)]) { off = (my + 1) / S - y; break; }
        if (off >= 1) off = 0;
        const sky = this.skyMini(cmx, y * S + 4, cmz);
        const bl = this.blockLightAt(wx + 0.5, y + 0.5, wz + 0.5, lights);
        Mb.add(g, x + 0.5, y - y0 + off, z + 0.5, rot, sky, Math.min(1, bl * 0.8 + (LIGHT_EMIT[id] ? 0.3 : 0)));
      }
    }

    const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, order: number) => {
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      ch.group.add(mesh);
    };
    add(O.build(), this.matOpaque, 0);
    add(Mb.build(), this.matModel, 0);
    add(G.build(), this.matGlass, 2);
    add(Wt.build(), this.matWater, 3);
    if (!ch.group.parent) this.root.add(ch.group);
    this.lastMeshMs = performance.now() - t0;
  }

  // ------------------------------------------------------------------ persistence
  serializeMods() {
    const minis: Record<string, [number, number][]> = {};
    for (const [k, m] of this.miniMods) minis[k] = [...m.entries()];
    const models: Record<string, [number, number][]> = {};
    for (const [k, m] of this.modelMods) models[k] = [...m.entries()];
    return { minis, models };
  }
  loadMods(d: { minis?: Record<string, [number, number][]>; models?: Record<string, [number, number][]> } | undefined) {
    this.miniMods.clear();
    this.modelMods.clear();
    if (!d) return;
    for (const k of Object.keys(d.minis ?? {})) this.miniMods.set(k, new Map(d.minis![k]));
    for (const k of Object.keys(d.models ?? {})) this.modelMods.set(k, new Map(d.models![k]));
  }
}

export type EditOp = { k: 'm' | 'b'; p: [number, number, number]; id: number };

class QuadBuf {
  pos: number[] = []; nor: number[] = []; layer: number[] = []; light: number[] = []; idx: number[] = [];
  count = 0;
  push(x: number, y: number, z: number, axis: number, s: number, layer: number, ao: number, sky: number, bl: number) {
    this.pos.push(x, y, z);
    this.nor.push(axis === 0 ? s : 0, axis === 1 ? s : 0, axis === 2 ? s : 0);
    this.layer.push(layer);
    this.light.push(ao, sky, bl);
    this.count++;
  }
  build() {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Int8BufferAttribute(this.nor, 3));
    g.setAttribute('layer', new THREE.Float32BufferAttribute(this.layer, 1));
    g.setAttribute('light', new THREE.Float32BufferAttribute(this.light, 3));
    g.setIndex(this.count > 65000 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

class ModelBuf {
  pos: number[] = []; nor: number[] = []; col: number[] = []; emi: number[] = []; light: number[] = []; idx: number[] = [];
  count = 0;
  add(g: THREE.BufferGeometry, ox: number, oy: number, oz: number, rot: number, sky: number, bl: number) {
    const p = g.getAttribute('position').array as Float32Array;
    const n = g.getAttribute('normal').array as Float32Array;
    const c = g.getAttribute('color').array as Float32Array;
    const e = g.getAttribute('emissive').array as Float32Array;
    const ix = g.getIndex()!.array;
    const cs = [1, 0, -1, 0][rot], sn = [0, 1, 0, -1][rot];
    const base = this.count;
    for (let i = 0; i < p.length / 3; i++) {
      const x = p[i * 3], z = p[i * 3 + 2];
      this.pos.push(ox + x * cs - z * sn, oy + p[i * 3 + 1], oz + x * sn + z * cs);
      const nx = n[i * 3], nz = n[i * 3 + 2];
      this.nor.push(nx * cs - nz * sn, n[i * 3 + 1], nx * sn + nz * cs);
      this.col.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      this.emi.push(e[i]);
      this.light.push(sky, bl);
    }
    for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
    this.count += p.length / 3;
  }
  build() {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('emissive', new THREE.Float32BufferAttribute(this.emi, 1));
    g.setAttribute('iLight', new THREE.Float32BufferAttribute(this.light, 2));
    g.setIndex(this.count > 65000 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
