import * as THREE from 'three';
import { TILE_NAMES, TileName } from './blocks';
import { hash2, hash3 } from './noise';

// ---------------------------------------------------------------------------
// HD Micro-Voxel texture pack: every tile is designed on a 16x16 grid of
// "micro voxels" (cells). Each cell gets its own colour, groups of cells
// (bricks, planks, stones) get bevelled edges so the surface reads like
// many tiny voxels. Rendered at 32, 64 or 128 px with fine per-pixel grain.
// ---------------------------------------------------------------------------

type RGBA = [number, number, number, number];
interface Cell { c: RGBA; g: number; /* group id for bevel, -1 = groove */ }
type Painter = (x: number, y: number, seed: number) => Cell;

const G = 16;
const hex = (h: number, a = 255): RGBA => [(h >> 16) & 255, (h >> 8) & 255, h & 255, a];
const mix = (a: RGBA, b: RGBA, t: number): RGBA => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
const shade = (a: RGBA, f: number): RGBA => [a[0] * f, a[1] * f, a[2] * f, a[3]];
const r = (x: number, y: number, s: number) => hash2(x, y, s);

function voronoi(x: number, y: number, n: number, seed: number) {
  // returns [nearest id, edge distance]
  let best = 1e9, second = 1e9, id = 0;
  for (let i = 0; i < n; i++) {
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const px = r(i, 1, seed) * G + ox * G;
      const py = r(i, 2, seed) * G + oy * G;
      const d = Math.hypot(px - x, py - y);
      if (d < best) { second = best; best = d; id = i; } else if (d < second) second = d;
    }
  }
  return [id, second - best] as const;
}

const P: Record<string, Painter> = {};

/** Mosaic painter: one cell per mini-voxel (4×4 per block), each with its own shade + bevel */
const mosaic = (pal: number[], salt: number, grain = 0.05): Painter => (x, y, s) => {
  const cx = x >> 2, cy = y >> 2;
  const r0 = r(cx, cy, s + salt);
  const base = hex(pal[Math.floor(r0 * pal.length)]);
  return { c: shade(base, 1 - grain + r(x, y, s + salt + 1) * grain * 2), g: cx + cy * 4 };
};


P.brick = (x, y, s) => {
  const row = Math.floor(y / 4);
  const off = row % 2 ? 4 : 0;
  const col = Math.floor((x + off) / 8);
  if (y % 4 === 3 || (x + off) % 8 === 7) return { c: mix(hex(0xeadfce), hex(0xd8cab4), r(x, y, s)), g: -1 };
  const id = row * 3 + col;
  const base = [hex(0xd8765a), hex(0xe2876a), hex(0xcc6a50), hex(0xe89878), hex(0xd27258), hex(0xc96650)][Math.floor(r(id, 9, s) * 6)];
  return { c: shade(base, 0.9 + r(x, y, s + 1) * 0.16), g: id };
};
P.dark_brick = (x, y, s) => {
  const c = P.brick!(x, y, s);
  return { c: c.g < 0 ? hex(0x4a3f3a) : shade(mix(c.c, hex(0x5a3a33), 0.6), 0.85), g: c.g };
};
P.planks = (x, y, s) => {
  const row = Math.floor(y / 4);
  const seam = Math.floor(r(row, 3, s) * 16);
  if (y % 4 === 3) return { c: hex(0x6e4526), g: -1 };
  if (x === seam) return { c: hex(0x7a4e2c), g: -1 };
  const id = row * 2 + (x > seam ? 1 : 0);
  const base = mix(hex(0xd29a5e), hex(0xbb8248), r(id, 4, s));
  const grain = Math.sin((x + r(row, 5, s) * 10) * 1.3 + y * 0.4) * 0.05 + (r(x, y, s) - 0.5) * 0.08;
  return { c: shade(base, 1 + grain), g: id };
};
P.beam = (x, y, s) => {
  const base = mix(hex(0x6a452a), hex(0x573722), r(x, 0, s));
  const g = Math.sin(y * 0.7 + x * 2.1) * 0.06 + (r(x, y, s) - 0.5) * 0.1;
  if (x === 0 || x === 15) return { c: hex(0x3d2614), g: -1 };
  return { c: shade(base, 1 + g), g: Math.floor(x / 5) };
};
P.stone = mosaic([0xb4b3ae, 0xa5a49f, 0xc2c1bb, 0x9a9994, 0xaeada7], 11, 0.05);
P.stone_old = (x, y, s) => {
  const [id, e] = voronoi(x, y, 6, s);
  const base = mix(hex(0x8e8e8e), hex(0x7a7a7d), r(id, 0, s));
  if (e < 0.7) return { c: shade(base, 0.78), g: -1 };
  return { c: shade(base, 0.93 + r(x, y, s) * 0.12), g: id };
};
P.cobble = (x, y, s) => {
  const row = Math.floor(y / 4);
  const off = Math.floor(r(row, 31, s) * 6);
  const xx = (x + off) % 16;
  // variable stone lengths per row (4–8 cells)
  let start = 0, k = 0;
  while (true) { const w = 4 + Math.floor(r(row, k, s + 5) * 5); if (xx < start + w || start + w >= 16) break; start += w; k++; }
  const edge = xx === start && k > 0;
  if (y % 4 === 3 || edge) return { c: mix(hex(0xc2ab88), hex(0xb09676), r(x, y, s)), g: -1 };
  const id = row * 8 + k;
  const base = [hex(0xf2e7d3), hex(0xe9dcc4), hex(0xf6eedf), hex(0xe0cfb2), hex(0xeee0c6), hex(0xd9c6a6)][Math.floor(r(id, 9, s) * 6)];
  return { c: shade(base, 0.95 + r(x, y, s + 2) * 0.08), g: id };
};
P.mossy = (x, y, s) => {
  const c = P.cobble!(x, y, s);
  const m = r(Math.floor(x / 2), Math.floor(y / 2), s + 3) + (y > 9 ? 0.3 : 0);
  return m > 0.85 && c.g >= 0 ? { c: shade(hex(0x5d7a3a), 0.9 + r(x, y, s) * 0.2), g: c.g } : c;
};
P.floor = (x, y, s) => {
  if (x % 8 === 7 || y % 8 === 7) return { c: hex(0xb8a688), g: -1 };
  const id = Math.floor(x / 8) + Math.floor(y / 8) * 2;
  const base = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? hex(0xe4d8c2) : hex(0xd2c3a8);
  return { c: shade(base, 0.94 + r(x, y, s) * 0.1), g: id };
};
P.dirt_old = (x, y, s) => {
  const v = r(x, y, s);
  const base = v > 0.85 ? hex(0x6e4a2f) : v < 0.1 ? hex(0x9c6d47) : hex(0x8a5d3b);
  return { c: shade(base, 0.92 + r(x, y, s + 1) * 0.12), g: 0 };
};
P.grass_old = (x, y, s) => {
  const v = r(x, y, s);
  const base = v > 0.8 ? hex(0x64a03e) : v < 0.15 ? hex(0x467e2a) : hex(0x568f36);
  return { c: shade(base, 0.9 + r(x, y, s + 2) * 0.15), g: 0 };
};
P.grass_top = mosaic([0x8cc63f, 0x7cb836, 0x9fd14a, 0x72b030, 0xaed656, 0x86c03c, 0x98cc44, 0xaccf52], 3, 0.04);
P.tallgrass = (x, y, s) => {
  const cx = x >> 2;
  const base = [0x5f9a32, 0x72ad3a, 0x52892a, 0x86b844, 0x66a034][Math.floor(r(cx, 1, s + 21) * 5)];
  const tip = y < 5 ? 1.08 : y > 11 ? 0.84 : 1;
  return { c: shade(hex(base), tip * (0.95 + r(x, y >> 1, s) * 0.1)), g: cx };
};
P.drygrass = (x, y, s) => {
  const cx = x >> 2;
  const base = [0xb8c058, 0xa8b44c, 0xc8c868, 0x98a844][Math.floor(r(cx, 1, s + 23) * 4)];
  return { c: shade(hex(base), (y < 5 ? 1.15 : y > 11 ? 0.85 : 1) * (0.95 + r(x, y >> 1, s) * 0.1)), g: cx };
};
P.dirt = mosaic([0xc8803e, 0xb86e32, 0xd8924c, 0xa9622c, 0xe0a058, 0xbe7838], 5, 0.05);
P.sand = mosaic([0xf0dca0, 0xe6cf8e, 0xf5e4b0, 0xdcc382, 0xeedb9a], 7, 0.03);
P.snow = mosaic([0xf6f9fc, 0xeaf1f7, 0xffffff, 0xe0eaf2], 9, 0.02);
P.grass_side = (x, y, s) => {
  const depth = 3 + Math.floor(r(x, 0, s) * 3);
  if (y < depth) return P.grass_top!(x, y, s);
  if (y === depth) return { c: hex(0x6c9a30), g: -1 };
  return P.dirt!(x, y, s);
};
P.snow_old = (x, y, s) => ({ c: shade(hex(0xf1f5fa), 0.95 + r(x, y, s) * 0.06), g: 0 });
P.snow_side = (x, y, s) => {
  const depth = 4 + Math.floor(r(x, 0, s) * 3);
  if (y < depth) return P.snow!(x, y, s);
  return P.dirt!(x, y, s);
};
P.sand_old = (x, y, s) => {
  const v = r(x, y, s);
  return { c: v > 0.9 ? hex(0xc9b47c) : shade(hex(0xe2d29b), 0.95 + v * 0.08), g: 0 };
};
P.sandstone = (x, y, s) => {
  const band = Math.floor(y / 4);
  if (y % 4 === 0) return { c: hex(0xc4a96d), g: -1 };
  return { c: shade(mix(hex(0xdcc58e), hex(0xd3b97c), r(band, 0, s)), 0.95 + r(x, y, s) * 0.08), g: band };
};
P.sandstone_top = (x, y, s) => ({ c: shade(hex(0xdcc58e), 0.95 + r(x, y, s) * 0.08), g: 0 });
P.gravel = mosaic([0x9a8f86, 0x857a71, 0xaaa096, 0x766c64], 13, 0.06);
P.gravel_old = (x, y, s) => {
  const [id, e] = voronoi(x, y, 14, s + 5);
  if (e < 0.6) return { c: hex(0x6b625c), g: -1 };
  return { c: shade([hex(0x8c8079), hex(0x9e958c), hex(0x786e66)][id % 3], 0.95 + r(x, y, s) * 0.1), g: id };
};
P.water = (x, y, s) => {
  const w = Math.sin(x * 0.8 + Math.sin(y * 0.5) * 2) * 0.5 + 0.5;
  return { c: mix(hex(0x2d6fb7, 200), hex(0x5ea7e0, 200), w * 0.5 + r(x, y, s) * 0.15), g: 0 };
};
P.log_top = (x, y, s) => {
  const d = Math.hypot(x - 7.5, y - 7.5);
  if (d > 7) return { c: hex(0x5a3c22), g: -1 };
  const ring = Math.floor(d * 0.9) % 2;
  return { c: shade(ring ? hex(0xc49a62) : hex(0xb08550), 0.95 + r(x, y, s) * 0.08), g: 1 };
};
P.log_side = (x, y, s) => {
  const strip = x % 4 === 0;
  const base = strip ? hex(0x4e3420) : mix(hex(0x6b4a2b), hex(0x5d4026), r(x, Math.floor(y / 3), s));
  return { c: shade(base, 0.92 + r(x, y, s) * 0.12), g: Math.floor(x / 4) };
};
const leafPainter = (light: number, dark: number, holes: number, snowy = false): Painter => (x, y, s) => {
  const cx = Math.floor(x / 4) * 2 + (((x >> 1) & 1) && ((y >> 1) & 1) ? 1 : 0), cy = Math.floor(y / 4);
  const v = r(cx, cy, s);
  if (v < holes) return { c: [0, 0, 0, 0], g: -1 };
  if (snowy && r(cx, cy, s + 9) > 0.55) return { c: shade(hex(0xeef4f6), 0.95 + r(x, y, s) * 0.05), g: cx + cy * 8 };
  const base = mix(hex(light), hex(dark), r(cx, cy, s + 4));
  return { c: shade(base, 0.85 + r(x, y, s) * 0.25), g: cx + cy * 8 };
};
P.leaves = leafPainter(0x5aa83a, 0x2f7a2a, 0.04);
P.pine_leaves = leafPainter(0x2f6b3e, 0x1f4a2c, 0.05);
P.snow_leaves = leafPainter(0x2f6b3e, 0x1f4a2c, 0.05, true);
P.glass = (x, y) => {
  // window with wooden frame + muntins (4 panes)
  if (x === 0 || y === 0 || x === 15 || y === 15) return { c: hex(0x6a4428), g: -1 };
  if (x === 7 || x === 8 || y === 7 || y === 8) return { c: hex(0x7d5231), g: 5 };
  const streak = (x + y) % 11 === 0 || (x + y) % 11 === 1;
  return { c: streak ? hex(0xffffff, 120) : hex(0xbfe3f2, 55), g: 1 };
};
P.glass_pane = (x, y) => {
  const streak = (x + y) % 9 === 0 || (x + y) % 9 === 1;
  return { c: streak ? hex(0xffffff, 110) : hex(0xc8e8f5, 60), g: 1 };
};
P.metal = (x, y, s) => {
  const rivet = (x % 8 === 2 && y % 8 === 2);
  return { c: rivet ? hex(0x9aa0a8) : shade(hex(0x4a4e56), 0.9 + r(x, y, s) * 0.18), g: rivet ? 1 : 0 };
};
P.crystalrock = (x, y, s) => {
  const v = Math.sin(x * 0.9 + y * 0.6 + r(x >> 2, y >> 2, s) * 3);
  if (v > 0.82) return { c: hex(0x9fe8ff), g: 2 };
  return { c: shade(mix(hex(0x2e3a5a), hex(0x3a4a78), r(x >> 1, y >> 1, s)), 0.9 + r(x, y, s) * 0.2), g: 0 };
};
P.path = mosaic([0xd9be8c, 0xcdb07c, 0xe4caa0, 0xc4a670, 0xd6ba88, 0xcbb89a], 15, 0.05);
P.bone = mosaic([0xe8e0c8, 0xd8ceb2, 0xf0e8d4], 17, 0.04);
P.roof = (x, y, s) => {
  const row = Math.floor(y / 4);
  const off = row % 2 ? 2 : 0;
  const id = row * 5 + Math.floor((x + off) / 4);
  if (y % 4 === 3) return { c: hex(0x4b221a), g: -1 };
  if ((x + off) % 4 === 3) return { c: hex(0x5c2a20), g: -1 };
  const base = mix(hex(0x8e4130), hex(0x7a3628), r(id, 0, s));
  return { c: shade(base, 0.9 + (y % 4) * 0.05 + r(x, y, s) * 0.08), g: id };
};
P.plaster = (x, y, s) => {
  const p = r(Math.floor(x / 3), Math.floor(y / 3), s);
  return { c: shade(mix(hex(0xf4ead6), hex(0xe6d8bc), p * 0.6), 0.96 + r(x, y, s) * 0.06), g: 0 };
};
const ore = (col: number): Painter => (x, y, s) => {
  const st = P.stone!(x, y, s);
  void 0;
  const blob = r(Math.floor(x / 3), Math.floor(y / 3), s + 77);
  if (blob > 0.72 && st.g >= 0) return { c: shade(hex(col), 0.85 + r(x, y, s) * 0.3), g: 100 + Math.floor(x / 3) + Math.floor(y / 3) * 6 };
  return st;
};
P.iron_ore = ore(0xd3a07a);
P.gold_ore = ore(0xf2cf3e);
P.coal_ore = ore(0x2a2a2a);
P.cactus_side = (x, y, s) => {
  if (x % 5 === 2 && y % 3 === 1) return { c: hex(0xe8e0a0), g: -1 };
  return { c: shade(x % 5 === 0 ? hex(0x3f7a30) : hex(0x55963f), 0.92 + r(x, y, s) * 0.12), g: Math.floor(x / 5) };
};
P.cactus_top = (x, y, s) => ({ c: shade(Math.hypot(x - 7.5, y - 7.5) < 3 ? hex(0x7bb860) : hex(0x55963f), 0.92 + r(x, y, s) * 0.1), g: 0 });
P.bedrock = (x, y, s) => ({ c: shade(r(x, y, s) > 0.5 ? hex(0x3a3a3a) : hex(0x555555), 0.9 + r(x, y, s + 1) * 0.2), g: Math.floor(r(Math.floor(x / 3), Math.floor(y / 3), s) * 9) });
P.cloth = (x, y, s) => ({ c: shade(hex(0x9b2c2c), (x + y) % 2 ? 0.92 : 1.02 + r(x, y, s) * 0.04), g: 0 });
P.crate = (x, y, s) => {
  if (x <= 1 || y <= 1 || x >= 14 || y >= 14) return { c: shade(hex(0x7d5231), 0.95 + r(x, y, s) * 0.08), g: 1 };
  if (Math.abs(x - y) <= 1) return { c: hex(0x8f6038), g: 2 };
  const pl = P.planks!(x, y, s + 3);
  return { c: shade(pl.c, 0.92), g: pl.g + 10 };
};
P.bookshelf = (x, y, s) => {
  if (y <= 1 || y === 7 || y === 8 || y >= 14 || x === 0 || x === 15) return { c: hex(0x8a5c34), g: -1 };
  const book = Math.floor(x / 2) + (y > 8 ? 20 : 0);
  const cols = [0x7a2a2a, 0x2a4a7a, 0x2f6a3a, 0x8a6a2a, 0x5a2a6a, 0x9a4a2a];
  const top = (y > 8 ? 9 : 2) + Math.floor(r(book, 1, s) * 2);
  if (y < top) return { c: hex(0x3a2412), g: -1 };
  return { c: shade(hex(cols[Math.floor(r(book, 0, s) * cols.length)]), 0.9 + (x % 2) * 0.12), g: book };
};
P.hay = (x, y, s) => {
  if (y === 3 || y === 12) return { c: hex(0x8a6a2a), g: -1 };
  return { c: shade(mix(hex(0xd8b64c), hex(0xc19a35), r(x, Math.floor(y / 2), s)), 0.95 + r(x, y, s) * 0.08), g: 0 };
};
P.hay_top = (x, y, s) => ({ c: shade(mix(hex(0xd8b64c), hex(0xb38b2e), r(x, y, s)), 1), g: 0 });

export interface TexturePackOptions {
  res: 32 | 64 | 128;
  pack: 'hd' | 'internet';
  baseUrl: string;
}

function renderTile(name: TileName, res: number, seed: number): Uint8ClampedArray {
  const painter = P[name] ?? P.stone!;
  const cells: Cell[] = [];
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) cells.push(painter(x, y, seed));
  const out = new Uint8ClampedArray(res * res * 4);
  const cs = res / G; // pixels per micro-voxel
  for (let py = 0; py < res; py++) {
    for (let px = 0; px < res; px++) {
      const cx = Math.floor(px / cs), cy = Math.floor(py / cs);
      const cell = cells[cy * G + cx];
      let [cr, cg, cb, ca] = cell.c;
      // bevel: compare with neighbour cells' group
      const lx = px - cx * cs, ly = py - cy * cs;
      const edge = Math.max(1, Math.floor(cs / 4));
      if (cell.g >= 0) {
        const up = cy > 0 ? cells[(cy - 1) * G + cx].g : cell.g;
        const left = cx > 0 ? cells[cy * G + cx - 1].g : cell.g;
        const down = cy < G - 1 ? cells[(cy + 1) * G + cx].g : cell.g;
        const right = cx < G - 1 ? cells[cy * G + cx + 1].g : cell.g;
        let f = 1;
        if (up !== cell.g && ly < edge) f *= 1.18;
        if (left !== cell.g && lx < edge) f *= 1.1;
        if (down !== cell.g && ly >= cs - edge) f *= 0.72;
        if (right !== cell.g && lx >= cs - edge) f *= 0.82;
        // micro-voxel relief inside each cell (very subtle)
        if (cs >= 4) {
          if (ly === 0) f *= 1.04;
          if (ly === cs - 1) f *= 0.96;
        }
        cr *= f; cg *= f; cb *= f;
      }
      // fine grain noise for HD
      const n = (hash3(px, py, name.length, seed) - 0.5) * (res >= 64 ? 14 : 8);
      const i = (py * res + px) * 4;
      out[i] = cr + n; out[i + 1] = cg + n; out[i + 2] = cb + n; out[i + 3] = ca;
    }
  }
  return out;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = url;
  });
}

/** Build a texture-array (one layer per tile, mipmapped) */
export async function buildBlockTextures(opt: TexturePackOptions): Promise<THREE.DataArrayTexture> {
  const res = opt.res;
  const layers = TILE_NAMES.length;
  const data = new Uint8Array(res * res * 4 * layers);
  const seed = 1337;
  TILE_NAMES.forEach((name, i) => data.set(renderTile(name, res, seed + i * 13), i * res * res * 4));

  if (opt.pack === 'internet') {
    try {
      const mres = await fetch(`${opt.baseUrl}textures/programmerart/manifest.json`);
      const manifest = await mres.json();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = res;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingEnabled = false;
      await Promise.all(
        TILE_NAMES.map(async (name, i) => {
          if (!manifest.tiles?.[name]) return;
          try {
            const im = await loadImage(`${opt.baseUrl}textures/programmerart/${name}.png`);
            ctx.clearRect(0, 0, res, res);
            ctx.drawImage(im, 0, 0, 16, 16, 0, 0, res, res);
            const px = ctx.getImageData(0, 0, res, res).data;
            // keep window frames & leaf holes from our pack for glass/leaves
            data.set(px, i * res * res * 4);
          } catch { /* keep procedural tile */ }
        }),
      );
    } catch {
      console.warn('Internet texture pack not available – using HD Micro-Voxel pack');
    }
  }

  const tex = new THREE.DataArrayTexture(data, res, res, layers);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Small 2D canvas preview of a tile (for UI icons) */
export function tileToCanvas(name: TileName, size = 32): HTMLCanvasElement {
  const px = renderTile(name, 32, 1337 + TILE_NAMES.indexOf(name) * 13);
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const idata = ctx.createImageData(32, 32);
  idata.data.set(px);
  ctx.putImageData(idata, 0, 0);
  if (size !== 32) {
    const c2 = document.createElement('canvas');
    c2.width = c2.height = size;
    const ctx2 = c2.getContext('2d')!;
    ctx2.imageSmoothingEnabled = false;
    ctx2.drawImage(c, 0, 0, size, size);
    return c2;
  }
  return c;
}
