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

const P: Partial<Record<TileName, Painter>> = {};

P.brick = (x, y, s) => {
  const row = Math.floor(y / 4);
  const off = row % 2 ? 4 : 0;
  const col = Math.floor((x + off) / 8);
  if (y % 4 === 3 || (x + off) % 8 === 7) return { c: mix(hex(0xc9bfae), hex(0xa79d8e), r(x, y, s)), g: -1 };
  const id = row * 3 + col;
  const base = [hex(0xb5604a), hex(0xc2704f), hex(0xa85543), hex(0xc97c5d), hex(0xb86a55)][Math.floor(r(id, 9, s) * 5)];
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
  const base = mix(hex(0xc08a52), hex(0xa9733f), r(id, 4, s));
  const grain = Math.sin((x + r(row, 5, s) * 10) * 1.3 + y * 0.4) * 0.05 + (r(x, y, s) - 0.5) * 0.08;
  return { c: shade(base, 1 + grain), g: id };
};
P.beam = (x, y, s) => {
  const base = mix(hex(0x6a452a), hex(0x573722), r(x, 0, s));
  const g = Math.sin(y * 0.7 + x * 2.1) * 0.06 + (r(x, y, s) - 0.5) * 0.1;
  if (x === 0 || x === 15) return { c: hex(0x3d2614), g: -1 };
  return { c: shade(base, 1 + g), g: Math.floor(x / 5) };
};
P.stone = (x, y, s) => {
  const [id, e] = voronoi(x, y, 6, s);
  const base = mix(hex(0x8e8e8e), hex(0x7a7a7d), r(id, 0, s));
  if (e < 0.7) return { c: shade(base, 0.78), g: -1 };
  return { c: shade(base, 0.93 + r(x, y, s) * 0.12), g: id };
};
P.cobble = (x, y, s) => {
  const [id, e] = voronoi(x, y, 9, s + 7);
  if (e < 1.0) return { c: hex(0x5c5853), g: -1 };
  const base = [hex(0x9d9991), hex(0x8a8781), hex(0xa8a39a), hex(0x7f7c78)][Math.floor(r(id, 1, s) * 4)];
  return { c: shade(base, 0.92 + r(x, y, s) * 0.14), g: id };
};
P.mossy = (x, y, s) => {
  const c = P.cobble!(x, y, s);
  const m = r(Math.floor(x / 2), Math.floor(y / 2), s + 3) + (y > 9 ? 0.3 : 0);
  return m > 0.85 && c.g >= 0 ? { c: shade(hex(0x5d7a3a), 0.9 + r(x, y, s) * 0.2), g: c.g } : c;
};
P.floor = (x, y, s) => {
  if (x % 8 === 7 || y % 8 === 7) return { c: hex(0x7b7266), g: -1 };
  const id = Math.floor(x / 8) + Math.floor(y / 8) * 2;
  const base = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? hex(0xc2b8a5) : hex(0xa89c86);
  return { c: shade(base, 0.94 + r(x, y, s) * 0.1), g: id };
};
P.dirt = (x, y, s) => {
  const v = r(x, y, s);
  const base = v > 0.85 ? hex(0x6e4a2f) : v < 0.1 ? hex(0x9c6d47) : hex(0x8a5d3b);
  return { c: shade(base, 0.92 + r(x, y, s + 1) * 0.12), g: 0 };
};
P.grass_top = (x, y, s) => {
  const v = r(x, y, s);
  const base = v > 0.8 ? hex(0x64a03e) : v < 0.15 ? hex(0x467e2a) : hex(0x568f36);
  return { c: shade(base, 0.9 + r(x, y, s + 2) * 0.15), g: 0 };
};
P.grass_side = (x, y, s) => {
  const depth = 3 + Math.floor(r(x, 0, s) * 3);
  if (y < depth) return P.grass_top!(x, y, s);
  if (y === depth) return { c: hex(0x4b7a2a), g: -1 };
  return P.dirt!(x, y, s);
};
P.snow = (x, y, s) => ({ c: shade(hex(0xf1f5fa), 0.95 + r(x, y, s) * 0.06), g: 0 });
P.snow_side = (x, y, s) => {
  const depth = 4 + Math.floor(r(x, 0, s) * 3);
  if (y < depth) return P.snow!(x, y, s);
  return P.dirt!(x, y, s);
};
P.sand = (x, y, s) => {
  const v = r(x, y, s);
  return { c: v > 0.9 ? hex(0xc9b47c) : shade(hex(0xe2d29b), 0.95 + v * 0.08), g: 0 };
};
P.sandstone = (x, y, s) => {
  const band = Math.floor(y / 4);
  if (y % 4 === 0) return { c: hex(0xc4a96d), g: -1 };
  return { c: shade(mix(hex(0xdcc58e), hex(0xd3b97c), r(band, 0, s)), 0.95 + r(x, y, s) * 0.08), g: band };
};
P.sandstone_top = (x, y, s) => ({ c: shade(hex(0xdcc58e), 0.95 + r(x, y, s) * 0.08), g: 0 });
P.gravel = (x, y, s) => {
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
  const cx = Math.floor(x / 2), cy = Math.floor(y / 2);
  const v = r(cx, cy, s);
  if (v < holes) return { c: [0, 0, 0, 0], g: -1 };
  if (snowy && r(cx, cy, s + 9) > 0.55) return { c: shade(hex(0xeef4f6), 0.95 + r(x, y, s) * 0.05), g: cx + cy * 8 };
  const base = mix(hex(light), hex(dark), r(cx, cy, s + 4));
  return { c: shade(base, 0.85 + r(x, y, s) * 0.25), g: cx + cy * 8 };
};
P.leaves = leafPainter(0x4f9334, 0x2f6a22, 0.14);
P.pine_leaves = leafPainter(0x2f6b3e, 0x1f4a2c, 0.1);
P.snow_leaves = leafPainter(0x2f6b3e, 0x1f4a2c, 0.1, true);
P.glass = (x, y) => {
  // window with wooden frame + muntins (4 panes)
  if (x === 0 || y === 0 || x === 15 || y === 15) return { c: hex(0x6a4428), g: -1 };
  if (x === 7 || x === 8 || y === 7 || y === 8) return { c: hex(0x7d5231), g: 5 };
  const streak = (x + y) % 11 === 0 || (x + y) % 11 === 1;
  return { c: streak ? hex(0xffffff, 120) : hex(0xbfe3f2, 55), g: 1 };
};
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
  return { c: shade(mix(hex(0xeae0ca), hex(0xd9cdb3), p * 0.6), 0.96 + r(x, y, s) * 0.06), g: 0 };
};
const ore = (col: number): Painter => (x, y, s) => {
  const st = P.stone!(x, y, s);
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
