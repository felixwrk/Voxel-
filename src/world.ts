import * as THREE from 'three';
import { B, BLOCKS, IS_OPAQUE, IS_SOLID, IS_MODEL, LIGHT_EMIT, TILE } from './blocks';
import { CS, H, idx, WorldGen } from './worldgen';
import { FACE_N, FACE_V, aoSides } from './voxelmodel';
import { getModelGeometry } from './models';
import { TownData } from './town';
import { hash3 } from './noise';
import { makeModelMaterial, makeTerrainMaterial, makeWaterMaterial } from './lighting';

const IS_CUTOUT = new Uint8Array(256);
const IS_GLASS = new Uint8Array(256);
for (const d of BLOCKS) if (d) { IS_CUTOUT[d.id] = d.cutout ? 1 : 0; IS_GLASS[d.id] = d.id === B.GLASS ? 1 : 0; }
const HIDES = (nb: number) => IS_OPAQUE[nb] && !IS_CUTOUT[nb];
const LEAFY = (id: number) => id === B.LEAVES || id === B.PINE_LEAVES || id === B.SNOW_LEAVES;

// per block & face: texture layer
const FACE_LAYER = new Int16Array(256 * 6).fill(0);
for (const d of BLOCKS) {
  if (!d || !d.tiles) continue;
  const [top, bottom, side] = d.tiles;
  for (let f = 0; f < 6; f++) FACE_LAYER[d.id * 6 + f] = TILE[f === 2 ? top : f === 3 ? bottom : side];
}

interface Light { x: number; y: number; z: number; r: number }

export class Chunk {
  data!: Uint8Array;
  topAny = new Uint8Array(CS * CS);   // highest opaque block incl. leaves
  topSolid = new Uint8Array(CS * CS); // highest opaque block excl. leaves
  lights: Light[] = [];
  group = new THREE.Group();
  meshed = false;
  dirty = true;
  maxY = 0;
  constructor(public cx: number, public cz: number) {
    this.group.position.set(cx * CS, 0, cz * CS);
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
  }
  get key() { return this.cx + ',' + this.cz; }

  computeColumns() {
    this.maxY = 0;
    this.lights = [];
    for (let z = 0; z < CS; z++)
      for (let x = 0; x < CS; x++) {
        let ta = 0, ts = 0;
        for (let y = H - 1; y >= 0; y--) {
          const b = this.data[idx(x, y, z)];
          if (!b) continue;
          if (y > this.maxY) this.maxY = y;
          if (LIGHT_EMIT[b]) this.lights.push({ x: this.cx * CS + x + 0.5, y: y + 0.5, z: this.cz * CS + z + 0.5, r: LIGHT_EMIT[b] });
          if (IS_OPAQUE[b]) {
            if (!ta) ta = y;
            if (!LEAFY(b)) { ts = y; break; }
          }
        }
        // continue scan for lights below the first solid (caves / interiors)
        for (let y = ts - 1; y >= 0; y--) {
          const b = this.data[idx(x, y, z)];
          if (LIGHT_EMIT[b]) this.lights.push({ x: this.cx * CS + x + 0.5, y: y + 0.5, z: this.cz * CS + z + 0.5, r: LIGHT_EMIT[b] });
        }
        this.topAny[x + z * CS] = Math.max(ta, ts);
        this.topSolid[x + z * CS] = ts;
      }
  }
}

export interface RayHit { x: number; y: number; z: number; nx: number; ny: number; nz: number; id: number; dist: number }

export class World {
  chunks = new Map<string, Chunk>();
  mods = new Map<string, Map<number, number>>();
  gen: WorldGen;
  renderDistance = 6;
  root = new THREE.Group();
  matOpaque: THREE.ShaderMaterial;
  matGlass: THREE.ShaderMaterial;
  matWater: THREE.ShaderMaterial;
  matModel: THREE.ShaderMaterial;
  private townLightsByChunk = new Map<string, Light[]>();
  private genQueue: [number, number][] = [];
  onBlockChanged?: (x: number, y: number, z: number, oldId: number, newId: number) => void;

  constructor(seed: number, public town: TownData, tex: THREE.DataArrayTexture) {
    this.gen = new WorldGen(seed, town);
    this.matOpaque = makeTerrainMaterial(tex, 'opaque');
    this.matGlass = makeTerrainMaterial(tex, 'glass');
    this.matWater = makeWaterMaterial(tex, TILE.water);
    this.matModel = makeVertexLitModelMaterial();
    for (const l of town.lights) {
      const k = Math.floor(l.x / CS) + ',' + Math.floor(l.z / CS);
      const arr = this.townLightsByChunk.get(k) ?? [];
      arr.push(l);
      this.townLightsByChunk.set(k, arr);
    }
  }

  setTexture(tex: THREE.DataArrayTexture) {
    this.matOpaque.uniforms.uTex.value = tex;
    this.matGlass.uniforms.uTex.value = tex;
    this.matWater.uniforms.uTex.value = tex;
  }

  // ------------------------------------------------------------- access
  chunkAt(x: number, z: number) {
    return this.chunks.get(Math.floor(x / CS) + ',' + Math.floor(z / CS));
  }
  getBlock(x: number, y: number, z: number): number {
    if (y < 0) return B.BEDROCK;
    if (y >= H) return B.AIR;
    const c = this.chunkAt(x, z);
    if (!c) return y < 26 ? B.STONE : B.AIR;
    return c.data[idx(x - c.cx * CS, y, z - c.cz * CS)];
  }
  isSolid(x: number, y: number, z: number) {
    return IS_SOLID[this.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))] === 1;
  }
  isLoaded(x: number, z: number) {
    const c = this.chunkAt(x, z);
    return !!c && c.meshed;
  }
  setBlock(x: number, y: number, z: number, id: number, record = true) {
    if (y <= 0 || y >= H) return false;
    const c = this.chunkAt(x, z);
    if (!c) return false;
    const lx = x - c.cx * CS, lz = z - c.cz * CS;
    const i = idx(lx, y, lz);
    const old = c.data[i];
    if (old === id) return false;
    c.data[i] = id;
    if (record) {
      let m = this.mods.get(c.key);
      if (!m) this.mods.set(c.key, (m = new Map()));
      m.set(i, id);
    }
    c.computeColumns();
    c.dirty = true;
    // neighbours (faces, AO, light radius)
    const lightR = Math.max(LIGHT_EMIT[old], LIGHT_EMIT[id]);
    const R = lightR > 0 ? Math.ceil(lightR / CS) : 1;
    for (let dx = -R; dx <= R; dx++)
      for (let dz = -R; dz <= R; dz++) {
        if (!dx && !dz) continue;
        const n = this.chunks.get(c.cx + dx + ',' + (c.cz + dz));
        if (!n) continue;
        if (lightR > 0 || (dx === -1 && lx <= 1) || (dx === 1 && lx >= CS - 2) || (dz === -1 && lz <= 1) || (dz === 1 && lz >= CS - 2) || (dx && dz && (lx <= 1 || lx >= CS - 2) && (lz <= 1 || lz >= CS - 2))) n.dirty = true;
      }
    this.onBlockChanged?.(x, y, z, old, id);
    return true;
  }

  // ------------------------------------------------------------- lighting queries
  /** Sky visibility of an (air) cell: 1 open sky, 0.55 under leaves, 0 under roof */
  skyCell(x: number, y: number, z: number): number {
    const c = this.chunkAt(x, z);
    if (!c) return 1;
    const i = x - c.cx * CS + (z - c.cz * CS) * CS;
    if (y > c.topAny[i]) return 1;
    if (y > c.topSolid[i]) return 0.55;
    return 0;
  }
  lightsNear(x: number, z: number, rad: number): Light[] {
    const out: Light[] = [];
    const c0x = Math.floor((x - rad) / CS), c1x = Math.floor((x + rad) / CS);
    const c0z = Math.floor((z - rad) / CS), c1z = Math.floor((z + rad) / CS);
    for (let cx = c0x; cx <= c1x; cx++)
      for (let cz = c0z; cz <= c1z; cz++) {
        const k = cx + ',' + cz;
        const c = this.chunks.get(k);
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
  /** [sky, block] for an entity position */
  lightAt(x: number, y: number, z: number): [number, number] {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    let sky = 0;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) sky += this.skyCell(fx + dx, fy + 1, fz + dz);
    return [sky / 5, this.blockLightAt(x, y + 0.6, z)];
  }

  // ------------------------------------------------------------- raycast (DDA)
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number, pickWater = false): RayHit | null {
    let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
    const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
    const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
    let tmx = sx > 0 ? (x + 1 - o.x) * tdx : sx < 0 ? (o.x - x) * tdx : Infinity;
    let tmy = sy > 0 ? (y + 1 - o.y) * tdy : sy < 0 ? (o.y - y) * tdy : Infinity;
    let tmz = sz > 0 ? (z + 1 - o.z) * tdz : sz < 0 ? (o.z - z) * tdz : Infinity;
    let nx = 0, ny = 0, nz = 0, t = 0;
    for (let i = 0; i < 256 && t <= maxDist; i++) {
      const id = this.getBlock(x, y, z);
      if (id !== B.AIR && (id !== B.WATER || pickWater)) return { x, y, z, nx, ny, nz, id, dist: t };
      if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
    }
    return null;
  }

  // ------------------------------------------------------------- streaming
  private ensureChunk(cx: number, cz: number) {
    const k = cx + ',' + cz;
    let c = this.chunks.get(k);
    if (c) return c;
    c = new Chunk(cx, cz);
    c.data = this.gen.generateChunk(cx, cz);
    const m = this.mods.get(k);
    if (m) for (const [i, id] of m) c.data[i] = id;
    c.computeColumns();
    this.chunks.set(k, c);
    // neighbours need remesh at borders
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.chunks.get(cx + dx + ',' + (cz + dz));
      if (n && n.meshed) n.dirty = true;
    }
    return c;
  }

  /** Synchronously load + mesh an area (used at start / teleports). */
  preload(x: number, z: number, r: number) {
    const pcx = Math.floor(x / CS), pcz = Math.floor(z / CS);
    for (let dx = -r - 1; dx <= r + 1; dx++) for (let dz = -r - 1; dz <= r + 1; dz++) this.ensureChunk(pcx + dx, pcz + dz);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { const c = this.chunks.get(pcx + dx + ',' + (pcz + dz))!; this.meshChunk(c); }
  }

  /** Time-sliced streaming around the player */
  update(px: number, pz: number, budgetMs = 7) {
    const t0 = performance.now();
    const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
    const R = this.renderDistance;
    // generation candidates ordered by distance
    const cand: [number, number, number][] = [];
    for (let dx = -R - 1; dx <= R + 1; dx++)
      for (let dz = -R - 1; dz <= R + 1; dz++) {
        const d = dx * dx + dz * dz;
        if (d > (R + 1.5) * (R + 1.5)) continue;
        cand.push([d, pcx + dx, pcz + dz]);
      }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz] of cand) {
      if (performance.now() - t0 > budgetMs * 0.5) break;
      if (!this.chunks.has(cx + ',' + cz)) this.ensureChunk(cx, cz);
    }
    // meshing
    for (const [d, cx, cz] of cand) {
      if (performance.now() - t0 > budgetMs) break;
      if (d > (R + 0.5) * (R + 0.5)) continue;
      const c = this.chunks.get(cx + ',' + cz);
      if (!c || !c.dirty) continue;
      let ok = true;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (!this.chunks.has(cx + ox + ',' + (cz + oz))) { ok = false; break; }
      if (!ok) continue;
      this.meshChunk(c);
    }
    // unload far
    for (const [k, c] of this.chunks) {
      const dx = c.cx - pcx, dz = c.cz - pcz;
      if (dx * dx + dz * dz > (R + 3) * (R + 3)) {
        this.disposeChunk(c);
        this.chunks.delete(k);
      }
    }
  }
  pendingCount(px: number, pz: number) {
    const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
    let n = 0;
    const R = Math.min(this.renderDistance, 3);
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) { const c = this.chunks.get(pcx + dx + ',' + (pcz + dz)); if (!c || !c.meshed) n++; }
    return n;
  }

  private disposeChunk(c: Chunk) {
    for (const ch of c.group.children) (ch as THREE.Mesh).geometry.dispose();
    c.group.clear();
    this.root.remove(c.group);
  }

  remeshAll() {
    for (const c of this.chunks.values()) c.dirty = true;
  }

  // ------------------------------------------------------------- meshing
  meshChunk(c: Chunk) {
    const P = CS + 2;
    const maxY = Math.min(H - 1, Math.max(c.maxY + 2, 30));
    const pad = new Uint8Array(P * P * (maxY + 2));
    const pidx = (x: number, y: number, z: number) => x + 1 + (z + 1) * P + y * P * P;
    for (let z = -1; z <= CS; z++)
      for (let x = -1; x <= CS; x++) {
        const inside = x >= 0 && z >= 0 && x < CS && z < CS;
        for (let y = 0; y <= maxY + 1; y++) {
          pad[pidx(x, y, z)] = inside ? c.data[idx(x, y, z)] : this.getBlock(c.cx * CS + x, y, c.cz * CS + z);
        }
      }
    const get = (x: number, y: number, z: number) => (y < 0 ? B.BEDROCK : y > maxY + 1 ? B.AIR : pad[pidx(x, y, z)]);
    const wx0 = c.cx * CS, wz0 = c.cz * CS;
    const lights = this.lightsNear(wx0 + 8, wz0 + 8, 8 + 12).filter((l) => l.y < maxY + 12);

    const O = new GeoBuf(), G = new GeoBuf(), W = new GeoBuf(), M = new ModelBuf();
    const skyAt = (x: number, y: number, z: number) => this.skyCell(wx0 + x, y, wz0 + z);

    for (let y = 1; y <= maxY; y++)
      for (let z = 0; z < CS; z++)
        for (let x = 0; x < CS; x++) {
          const b = pad[pidx(x, y, z)];
          if (!b) continue;
          if (IS_MODEL[b]) {
            const g = getModelGeometry(BLOCKS[b].model!);
            let rot = 0;
            if (b === B.COUNTER) rot = get(x, y, z - 1) === B.COUNTER || get(x, y, z + 1) === B.COUNTER ? 1 : 0;
            else if (b !== B.LANTERN && b !== B.CRYSTAL) rot = Math.floor(hash3(wx0 + x, y, wz0 + z, 3) * 4);
            const sky = (skyAt(x, y + 1, z) * 2 + skyAt(x + 1, y, z) + skyAt(x - 1, y, z) + skyAt(x, y, z + 1) + skyAt(x, y, z - 1)) / 6;
            const bl = this.blockLightAt(wx0 + x + 0.5, y + 0.5, wz0 + z + 0.5, lights);
            M.add(g, x + 0.5, y, z + 0.5, rot, sky, Math.min(1, bl * 0.8 + (LIGHT_EMIT[b] ? 0.3 : 0)));
            continue;
          }
          const isWater = b === B.WATER;
          const isGlass = IS_GLASS[b] === 1;
          const buf = isWater ? W : isGlass ? G : O;
          for (let f = 0; f < 6; f++) {
            const [nx, ny, nz] = FACE_N[f];
            const nb = get(x + nx, y + ny, z + nz);
            if (isWater) {
              if (nb === B.WATER || HIDES(nb) || nb === B.GLASS) continue;
              if (ny < 0) continue;
            } else if (isGlass) {
              if (nb === B.GLASS || HIDES(nb)) continue;
            } else {
              if (HIDES(nb) || (IS_CUTOUT[b] && nb === b)) continue;
            }
            const layer = FACE_LAYER[b * 6 + f];
            const ax = x + nx, ay = y + ny, az = z + nz; // air cell in front
            const corners = FACE_V[f];
            const base = buf.count;
            const aos: number[] = [];
            const tintV = 0.94 + hash3(wx0 + x, y, wz0 + z, 11) * 0.1;
            for (let k = 0; k < 4; k++) {
              const [cx, cy, cz] = corners[k];
              const [s1, s2] = aoSides(f, cx, cy, cz);
              const o1 = get(ax + s1[0], ay + s1[1], az + s1[2]);
              const o2 = get(ax + s2[0], ay + s2[1], az + s2[2]);
              const o3 = get(ax + s1[0] + s2[0], ay + s1[1] + s2[1], az + s1[2] + s2[2]);
              const a = HIDES(o1) ? 1 : 0, bb = HIDES(o2) ? 1 : 0, cc = HIDES(o3) ? 1 : 0;
              const ao = a && bb ? 0 : 3 - (a + bb + cc);
              aos.push(ao);
              // smooth sky light: average the 4 cells around this vertex
              let sky = skyAt(ax, ay, az);
              let n = 1;
              if (!HIDES(o1)) { sky += skyAt(ax + s1[0], ay + s1[1], az + s1[2]); n++; }
              if (!HIDES(o2)) { sky += skyAt(ax + s2[0], ay + s2[1], az + s2[2]); n++; }
              if (!HIDES(o3) && (!a || !bb)) { sky += skyAt(ax + s1[0] + s2[0], ay + s1[1] + s2[1], az + s1[2] + s2[2]); n++; }
              sky /= n;
              // block light with facing check
              const vx = wx0 + x + cx, vy = y + cy, vz = wz0 + z + cz;
              const px = vx + nx * 0.3, py = vy + ny * 0.3, pz = vz + nz * 0.3;
              let bl = 0;
              for (const l of lights) {
                const lx = l.x - px, ly = l.y - py, lz = l.z - pz;
                const d = Math.sqrt(lx * lx + ly * ly + lz * lz);
                if (d >= l.r) continue;
                const facing = (lx * nx + ly * ny + lz * nz) / (d + 0.001);
                if (facing < -0.2) continue;
                bl += (1 - d / l.r) * (0.55 + 0.45 * Math.max(0, facing));
              }
              bl = Math.min(1.2, bl);
              const u = f === 2 || f === 3 ? cx : f < 2 ? cz : cx;
              const v = f === 2 || f === 3 ? cz : 1 - cy;
              const uu = f === 1 || f === 4 ? 1 - u : u;
              buf.push(x + cx, y + cy, z + cz, nx, ny, nz, uu, v, layer, 0.5 + ao * 0.1667, sky, bl, tintV);
            }
            if (aos[0] + aos[2] < aos[1] + aos[3]) buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
            else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }

    // replace meshes
    for (const ch of c.group.children) (ch as THREE.Mesh).geometry.dispose();
    c.group.clear();
    const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, order: number) => {
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      c.group.add(mesh);
    };
    add(O.build(), this.matOpaque, 0);
    add(M.build(), this.matModel, 0);
    add(G.build(), this.matGlass, 2);
    add(W.build(), this.matWater, 3);
    if (!c.group.parent) this.root.add(c.group);
    c.meshed = true;
    c.dirty = false;
  }
}

class GeoBuf {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; layer: number[] = []; light: number[] = []; tint: number[] = []; idx: number[] = [];
  count = 0;
  push(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, layer: number, ao: number, sky: number, bl: number, t: number) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.layer.push(layer);
    this.light.push(ao, sky, bl);
    this.tint.push(t, t, t);
    this.count++;
  }
  build() {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Int8BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('layer', new THREE.Float32BufferAttribute(this.layer, 1));
    g.setAttribute('light', new THREE.Float32BufferAttribute(this.light, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 3));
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

/** Model material whose light comes from a per-vertex attribute (iLight). */
function makeVertexLitModelMaterial() {
  const m = makeModelMaterial(true);
  // reuse the instanced shader but without instanceMatrix
  m.vertexShader = m.vertexShader.replace('mat4 m = modelMatrix * instanceMatrix;', 'mat4 m = modelMatrix;');
  return m;
}
