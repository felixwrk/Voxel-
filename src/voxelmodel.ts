import * as THREE from 'three';
import { hash3 } from './noise';

// ---------------------------------------------------------------------------
// Micro-voxel model builder. Models are authored on a fine grid
// (default 16 micro-voxels per block) and baked into a single BufferGeometry
// with internal face culling, per-vertex ambient occlusion, subtle per-voxel
// colour jitter and an "emissive" channel (for lantern glass, flames …).
// ---------------------------------------------------------------------------

export const EMISSIVE = 0x1000000;

export type ColorFn = (x: number, y: number, z: number) => number;

export class VoxelModel {
  readonly data: Int32Array; // 0 = empty, otherwise 0xRRGGBB (+EMISSIVE flag)
  constructor(public sx: number, public sy: number, public sz: number) {
    this.data = new Int32Array(sx * sy * sz);
  }
  private idx(x: number, y: number, z: number) {
    return x + z * this.sx + y * this.sx * this.sz;
  }
  inside(x: number, y: number, z: number) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }
  get(x: number, y: number, z: number) {
    return this.inside(x, y, z) ? this.data[this.idx(x, y, z)] : 0;
  }
  set(x: number, y: number, z: number, c: number) {
    if (this.inside(x, y, z)) this.data[this.idx(x, y, z)] = c;
    return this;
  }
  /** Fill inclusive box */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number | ColorFn) {
    for (let y = Math.max(0, y0); y <= Math.min(this.sy - 1, y1); y++)
      for (let z = Math.max(0, z0); z <= Math.min(this.sz - 1, z1); z++)
        for (let x = Math.max(0, x0); x <= Math.min(this.sx - 1, x1); x++)
          this.data[this.idx(x, y, z)] = typeof c === 'number' ? c : c(x, y, z);
    return this;
  }
  clear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    return this.box(x0, y0, z0, x1, y1, z1, 0);
  }
  /** Cylinder along Y axis centred at (cx,cz) */
  cylY(cx: number, cz: number, rad: number, y0: number, y1: number, c: number | ColorFn) {
    for (let y = y0; y <= y1; y++)
      for (let z = 0; z < this.sz; z++)
        for (let x = 0; x < this.sx; x++) {
          const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
          if (d <= rad) this.set(x, y, z, typeof c === 'number' ? c : c(x, y, z));
        }
    return this;
  }
  sphere(cx: number, cy: number, cz: number, rad: number, c: number | ColorFn) {
    for (let y = 0; y < this.sy; y++)
      for (let z = 0; z < this.sz; z++)
        for (let x = 0; x < this.sx; x++)
          if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy, z + 0.5 - cz) <= rad) this.set(x, y, z, typeof c === 'number' ? c : c(x, y, z));
    return this;
  }
  /** Draw a 2D pixel pattern on a plane. rows top->bottom, chars map to colors. */
  pattern(rows: string[], palette: Record<string, number>, place: (px: number, py: number) => [number, number, number]) {
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        const ch = row[rx];
        if (ch === ' ' || ch === '.') continue;
        const col = palette[ch];
        if (col === undefined) continue;
        const [x, y, z] = place(rx, rows.length - 1 - ry);
        this.set(x, y, z, col);
      }
    });
    return this;
  }

  /**
   * Bake into geometry. `scale` = world size of one micro-voxel.
   * Origin: bottom-centre of the model (x,z centred, y = 0) unless pivot given.
   */
  build(scale = 1 / 16, pivot?: [number, number, number], jitter = 0.06): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], emi: number[] = [], ind: number[] = [];
    const px = pivot ? pivot[0] : this.sx / 2, py = pivot ? pivot[1] : 0, pz = pivot ? pivot[2] : this.sz / 2;
    const tmp = new THREE.Color();
    const solid = (x: number, y: number, z: number) => this.get(x, y, z) !== 0;
    for (let y = 0; y < this.sy; y++)
      for (let z = 0; z < this.sz; z++)
        for (let x = 0; x < this.sx; x++) {
          const v = this.get(x, y, z);
          if (!v) continue;
          const emissive = (v & EMISSIVE) !== 0 ? 1 : 0;
          tmp.setHex(v & 0xffffff);
          const j = 1 + (hash3(x, y, z, 7) - 0.5) * jitter * 2;
          tmp.convertSRGBToLinear();
          for (let f = 0; f < 6; f++) {
            const [nx, ny, nz] = FACE_N[f];
            if (solid(x + nx, y + ny, z + nz)) continue;
            const base = pos.length / 3;
            const corners = FACE_V[f];
            const aos: number[] = [];
            for (let c = 0; c < 4; c++) {
              const [cx, cy, cz] = corners[c];
              pos.push((x + cx - px) * scale, (y + cy - py) * scale, (z + cz - pz) * scale);
              nor.push(nx, ny, nz);
              // AO
              const [s1, s2] = aoSides(f, cx, cy, cz);
              const a = solid(x + nx + s1[0], y + ny + s1[1], z + nz + s1[2]) ? 1 : 0;
              const b = solid(x + nx + s2[0], y + ny + s2[1], z + nz + s2[2]) ? 1 : 0;
              const cc = solid(x + nx + s1[0] + s2[0], y + ny + s1[1] + s2[1], z + nz + s1[2] + s2[2]) ? 1 : 0;
              const ao = a && b ? 0 : 3 - (a + b + cc);
              const aof = emissive ? 1 : 0.55 + ao * 0.15;
              aos.push(ao);
              col.push(tmp.r * j * aof, tmp.g * j * aof, tmp.b * j * aof);
              emi.push(emissive);
            }
            if (aos[0] + aos[2] < aos[1] + aos[3]) ind.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
            else ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
          }
        }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('emissive', new THREE.Float32BufferAttribute(emi, 1));
    g.setIndex(ind);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Face order: +X, -X, +Y, -Y, +Z, -Z  (corners CCW seen from outside)
export const FACE_N: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const FACE_V: [number, number, number][][] = [
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]],
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
];
/** For a corner of a face, return the two tangent offsets used for AO */
export function aoSides(f: number, cx: number, cy: number, cz: number): [[number, number, number], [number, number, number]] {
  const sx = cx ? 1 : -1, sy = cy ? 1 : -1, sz = cz ? 1 : -1;
  if (f < 2) return [[0, sy, 0], [0, 0, sz]];
  if (f < 4) return [[sx, 0, 0], [0, 0, sz]];
  return [[sx, 0, 0], [0, sy, 0]];
}

// Colour helpers -------------------------------------------------------------
export const C = {
  wood: 0xa8743f, woodDark: 0x6b4426, woodLight: 0xc99a5b, plank: 0xb98249,
  iron: 0x5d6168, ironDark: 0x3b3e44, steel: 0xc8d0d8, steelDark: 0x8a939c, gold: 0xe7b53c, goldDark: 0xb07f22,
  glow: 0xffd27a | EMISSIVE, glowHot: 0xfff1b8 | EMISSIVE, flame: 0xff9a2e | EMISSIVE,
  white: 0xf3efe6, cloth: 0xefe6d2, red: 0xb33a32, darkRed: 0x7a2420, blue: 0x3a5f9e, green: 0x4f8a3a,
  black: 0x1e1e22, skin: 0xe8b48c, skinDark: 0xc98d68, rope: 0xc9a46a, ceramic: 0xdfe5ee, ceramicBlue: 0x3d5fa8,
};

export function noisy(base: number, amt = 0.08, salt = 1): ColorFn {
  return (x, y, z) => {
    const f = 1 + (hash3(x, y, z, salt) - 0.5) * amt * 2;
    const r = Math.min(255, ((base >> 16) & 255) * f), g = Math.min(255, ((base >> 8) & 255) * f), b = Math.min(255, (base & 255) * f);
    return (base & EMISSIVE) | (r << 16) | (g << 8) | b;
  };
}

/**
 * Greedy-meshed bake for large models (trees, boss …): faces with the same
 * colour and AO pattern are merged into larger quads.
 */
export function buildGreedy(m: VoxelModel, scale: number, pivot?: [number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], emi: number[] = [], ind: number[] = [];
  const px = pivot ? pivot[0] : m.sx / 2, py = pivot ? pivot[1] : 0, pz = pivot ? pivot[2] : m.sz / 2;
  const dims = [m.sx, m.sy, m.sz];
  const solid = (x: number, y: number, z: number) => m.get(x, y, z) !== 0;
  const tmp = new THREE.Color();
  const p = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3;
    const mask = new Float64Array(dims[u] * dims[v]);
    for (const s of [1, -1]) {
      for (let i = 0; i < dims[a]; i++) {
        mask.fill(0);
        for (let vv = 0; vv < dims[v]; vv++)
          for (let uu = 0; uu < dims[u]; uu++) {
            p[a] = i; p[u] = uu; p[v] = vv;
            const c = m.get(p[0], p[1], p[2]);
            if (!c) continue;
            p[a] = i + s;
            if (solid(p[0], p[1], p[2])) continue;
            // AO of the 4 corners in the air layer
            const q = [p[0], p[1], p[2]];
            const occ = (du: number, dv: number) => { const r = [...q]; r[u] += du; r[v] += dv; return solid(r[0], r[1], r[2]) ? 1 : 0; };
            const ao = (s1: number, s2: number, cc: number) => (s1 && s2 ? 0 : 3 - (s1 + s2 + cc));
            const A = ao(occ(-1, 0), occ(0, -1), occ(-1, -1)), Bq = ao(occ(1, 0), occ(0, -1), occ(1, -1));
            const Cq = ao(occ(1, 0), occ(0, 1), occ(1, 1)), D = ao(occ(-1, 0), occ(0, 1), occ(-1, 1));
            mask[uu + vv * dims[u]] = (c & 0x1ffffff) * 256 + (A | (Bq << 2) | (Cq << 4) | (D << 6)) + 1;
          }
        for (let vv = 0; vv < dims[v]; vv++)
          for (let uu = 0; uu < dims[u]; ) {
            const k = mask[uu + vv * dims[u]];
            if (!k) { uu++; continue; }
            let w = 1;
            while (uu + w < dims[u] && mask[uu + w + vv * dims[u]] === k) w++;
            let h = 1;
            outer: while (vv + h < dims[v]) {
              for (let t = 0; t < w; t++) if (mask[uu + t + (vv + h) * dims[u]] !== k) break outer;
              h++;
            }
            for (let hh = 0; hh < h; hh++) for (let t = 0; t < w; t++) mask[uu + t + (vv + hh) * dims[u]] = 0;
            const kk = k - 1;
            const c = Math.floor(kk / 256), aoBits = kk % 256;
            const aos = [aoBits & 3, (aoBits >> 2) & 3, (aoBits >> 4) & 3, (aoBits >> 6) & 3];
            const em = (c & EMISSIVE) !== 0 ? 1 : 0;
            tmp.setHex(c & 0xffffff).convertSRGBToLinear();
            const plane = i + (s > 0 ? 1 : 0);
            const cu = [uu, uu + w, uu + w, uu], cv = [vv, vv, vv + h, vv + h];
            const order = s > 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
            const base = pos.length / 3;
            for (const ci of order) {
              p[a] = plane; p[u] = cu[ci]; p[v] = cv[ci];
              pos.push((p[0] - px) * scale, (p[1] - py) * scale, (p[2] - pz) * scale);
              nor.push(a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0);
              const f = em ? 1 : 0.55 + aos[ci] * 0.15;
              col.push(tmp.r * f, tmp.g * f, tmp.b * f);
              emi.push(em);
            }
            const o = order.map((ci) => aos[ci]);
            if (o[0] + o[2] < o[1] + o[3]) ind.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
            else ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
            uu += w;
          }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('emissive', new THREE.Float32BufferAttribute(emi, 1));
  g.setIndex(ind);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** coarse copy for distant LODs: a cell is filled if enough of its children are */
export function downsample(m: VoxelModel, f: number): VoxelModel {
  const o = new VoxelModel(Math.ceil(m.sx / f), Math.ceil(m.sy / f), Math.ceil(m.sz / f));
  const need = Math.max(1, Math.floor((f * f * f) / 4));
  for (let y = 0; y < o.sy; y++)
    for (let z = 0; z < o.sz; z++)
      for (let x = 0; x < o.sx; x++) {
        let n = 0, c = 0;
        for (let k = 0; k < f * f * f; k++) {
          const v = m.get(x * f + (k % f), y * f + Math.floor(k / (f * f)), z * f + (Math.floor(k / f) % f));
          if (v) { n++; if (!c) c = v; }
        }
        if (n >= need) o.set(x, y, z, c);
      }
  return o;
}
