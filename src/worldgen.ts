import { B } from './blocks';
import { Simplex, hash2, hash3, smoothstep, lerp, clamp } from './noise';
import { TownData, tkeyDecode, GY } from './town';

export const CS = 16;   // chunk size (x/z)
export const H = 96;    // world height
export const SEA = 24;  // water surface level (inclusive)
export const idx = (x: number, y: number, z: number) => x + z * CS + y * CS * CS;

export type Biome = 'plains' | 'forest' | 'desert' | 'snow' | 'mountain' | 'beach' | 'ocean' | 'town';
export const BIOME_NAMES: Record<Biome, string> = {
  plains: 'Grasland', forest: 'Wald', desert: 'Wüste', snow: 'Schneegebirge', mountain: 'Gebirge', beach: 'Küste', ocean: 'Meer', town: 'Brisenhafen',
};

export const RUINS = { x: -196, z: 64 };
export interface GenColumn { data: Uint8Array; hs: Int16Array; margin: number; natural: Uint8Array }

export class WorldGen {
  n: Simplex;
  n2: Simplex;
  private townChunks = new Map<string, number[]>(); // chunk -> flat [lx,y,lz,id,...]

  constructor(public seed: number, public town: TownData) {
    this.n = new Simplex(seed);
    this.n2 = new Simplex(seed ^ 0x5bd1e995);
    for (const [k, id] of town.blocks) {
      const [x, y, z] = tkeyDecode(k);
      const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
      const key = cx + ',' + cz;
      let arr = this.townChunks.get(key);
      if (!arr) this.townChunks.set(key, (arr = []));
      arr.push(x - cx * CS, y, z - cz * CS, id);
    }
  }

  private eastSea(x: number, z: number) {
    return smoothstep(55.5, 66, x) * (1 - smoothstep(170, 280, Math.abs(z)));
  }

  townFactor(x: number, z: number) {
    const d = Math.hypot(x, z);
    return 1 - smoothstep(60, 100, d);
  }

  /** Surface height (top solid block y) */
  heightAt(x: number, z: number): number {
    const n = this.n;
    const cont = n.fbm2(x * 0.0016, z * 0.0016, 3);
    const hills = n.fbm2(x * 0.008 + 11, z * 0.008 - 7, 4);
    const detail = n.noise2(x * 0.045, z * 0.045);
    const north = smoothstep(90, 420, -z);
    const mmask = clamp(smoothstep(0.15, 0.55, n.noise2(x * 0.0021 + 50, z * 0.0021 - 30)) + north * 0.85, 0, 1);
    const ridge = n.ridged2(x * 0.0065, z * 0.0065, 4);
    let h = 30 + cont * 9 + hills * 7 + detail * 1.4 + mmask * ridge * ridge * 56;
    // oases: shallow depressions in the desert
    const T = this.temperature(x, z);
    if (T > 0.42) {
      const o = n.noise2(x * 0.018 + 300, z * 0.018 - 300);
      if (o > 0.62) h = lerp(h, SEA - 2, smoothstep(0.62, 0.75, o));
    }
    const ocean = smoothstep(-0.38, -0.62, cont);
    h = lerp(h, 13 + detail * 2, ocean);
    const east = this.eastSea(x, z);
    h = lerp(h, 12 + detail * 2, east);
    const tf = this.townFactor(x, z) * (1 - east);
    h = lerp(h, GY, tf);
    if (Math.hypot(x, z) < 60 && x < 56) h = GY;
    return Math.max(4, Math.min(H - 8, Math.floor(h)));
  }

  temperature(x: number, z: number) {
    let t = this.n2.noise2(x * 0.0024 + 300, z * 0.0024) * 0.55 + clamp(z / 520, -1.2, 1.2) * 0.85;
    const d = Math.hypot(x, z);
    t = lerp(0, t, smoothstep(80, 200, d));
    return t;
  }
  moisture(x: number, z: number) {
    let m = this.n2.noise2(x * 0.003 - 200, z * 0.003 + 100) * 0.8 + clamp(-x / 500, -0.6, 0.8) * 0.6;
    const d = Math.hypot(x, z);
    m = lerp(0.1, m, smoothstep(70, 160, d));
    return m;
  }

  biomeAt(x: number, z: number, h = this.heightAt(x, z)): Biome {
    if (Math.hypot(x, z) < 58 && x < 56) return 'town';
    if (h < SEA - 2) return 'ocean';
    const T = this.temperature(x, z);
    if (h >= 60 || T < -0.5) return 'snow';
    if (h >= 50) return 'mountain';
    if (T > 0.42) return 'desert';
    if (h <= SEA + 1) return 'beach';
    if (this.moisture(x, z) > 0.18) return 'forest';
    return 'plains';
  }

  generateChunk(cx: number, cz: number): GenColumn {
    const data = new Uint8Array(CS * CS * H);
    const x0 = cx * CS, z0 = cz * CS;
    // heights with margin for trees
    const M = 3, W = CS + M * 2;
    const hs = new Int16Array(W * W);
    const bs: Biome[] = new Array(W * W);
    for (let lz = -M; lz < CS + M; lz++)
      for (let lx = -M; lx < CS + M; lx++) {
        const h = this.heightAt(x0 + lx, z0 + lz);
        hs[lx + M + (lz + M) * W] = h;
        bs[lx + M + (lz + M) * W] = this.biomeAt(x0 + lx, z0 + lz, h);
      }
    const nearTown = Math.hypot(x0 + 8, z0 + 8) < 90;

    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        const wx = x0 + lx, wz = z0 + lz;
        const h = hs[lx + M + (lz + M) * W];
        const biome = bs[lx + M + (lz + M) * W];
        for (let y = 0; y <= h; y++) {
          let id: number = B.STONE;
          const depth = h - y;
          if (y === 0) id = B.BEDROCK;
          else if (biome === 'desert') id = depth < 4 ? B.SAND : depth < 7 ? B.SANDSTONE : B.STONE;
          else if (biome === 'beach' || biome === 'ocean') id = depth < 3 ? (biome === 'ocean' && hash2(wx, wz, 5) > 0.7 ? B.GRAVEL : B.SAND) : B.STONE;
          else if (biome === 'snow') id = depth === 0 ? (h > 66 && hash2(wx, wz, 9) > 0.6 ? B.STONE : B.SNOW) : depth < 3 && h < 60 ? B.DIRT : B.STONE;
          else if (biome === 'mountain') id = depth === 0 ? (hash2(wx, wz, 3) > 0.35 ? B.STONE : B.GRASS) : depth < 2 ? B.DIRT : B.STONE;
          else id = depth === 0 ? (h <= SEA ? B.SAND : B.GRASS) : depth < 4 ? B.DIRT : B.STONE;
          // ores
          if (id === B.STONE && depth > 3) {
            const r = hash3(wx >> 1, y >> 1, wz >> 1, 41);
            if (r < 0.03 && y < 60) id = B.COAL_ORE;
            else if (r > 0.975 && y < 44) id = B.IRON_ORE;
            else if (r > 0.966 && r <= 0.975 && y < 24) id = B.GOLD_ORE;
          }
          data[idx(lx, y, lz)] = id;
        }
        // caves
        if (!nearTown) {
          for (let y = 3; y < h - 3; y++) {
            const a = this.n.noise3(wx * 0.04, y * 0.065, wz * 0.04);
            if (Math.abs(a) > 0.09) continue;
            const b = this.n2.noise3(wx * 0.04 + 50, y * 0.065, wz * 0.04 - 50);
            if (Math.abs(b) < 0.11) data[idx(lx, y, lz)] = y < 8 ? B.AIR : B.AIR;
          }
        }
        // water
        for (let y = h + 1; y <= SEA; y++) data[idx(lx, y, lz)] = B.WATER;
        // ground plants
        if (h > SEA && h < H - 2 && biome !== 'town') {
          const top = data[idx(lx, h, lz)];
          const r = hash2(wx, wz, 77);
          if (top === B.GRASS) {
            if (r < 0.012) data[idx(lx, h + 1, lz)] = B.FLOWER_RED;
            else if (r < 0.024) data[idx(lx, h + 1, lz)] = B.FLOWER_YELLOW;
            else if (r < 0.035) data[idx(lx, h + 1, lz)] = B.TUFT;
          } else if (top === B.SAND && biome === 'desert' && r < 0.006) {
            const ch = 2 + Math.floor(hash2(wx, wz, 78) * 3);
            for (let y = h + 1; y <= h + ch; y++) data[idx(lx, y, lz)] = B.CACTUS;
          }
        } else if (biome === 'town' && h === GY) {
          const r = hash2(wx, wz, 77);
          if (r < 0.015) data[idx(lx, h + 1, lz)] = B.TUFT;
          else if (r < 0.075) data[idx(lx, h + 1, lz)] = r < 0.068 ? B.FLOWER_RED : B.FLOWER_YELLOW;
        }
      }

    // trees (may cross chunk borders)
    for (let lz = -M; lz < CS + M; lz++)
      for (let lx = -M; lx < CS + M; lx++) {
        const wx = x0 + lx, wz = z0 + lz;
        const biome = bs[lx + M + (lz + M) * W];
        const h = hs[lx + M + (lz + M) * W];
        if (h <= SEA || biome === 'town' || biome === 'ocean' || biome === 'beach') {
          if (!(biome === 'desert')) continue;
        }
        const density = biome === 'forest' ? 0.045 : biome === 'plains' ? 0.006 : biome === 'snow' ? 0.02 : biome === 'mountain' ? 0.008 : biome === 'desert' ? 0.0 : 0;
        const r = hash2(wx, wz, 123);
        // palms around oases
        const isPalm = biome === 'desert' && h <= SEA + 2 && h > SEA && r < 0.05;
        if (r >= density && !isPalm) continue;
        if (this.townFactor(wx, wz) > 0.05) continue;
        const type = isPalm ? 'palm' : biome === 'snow' ? 'snowpine' : biome === 'mountain' || (biome === 'forest' && hash2(wx, wz, 5) > 0.6) ? 'pine' : 'oak';
        this.placeTree(data, lx, h + 1, lz, type, hash2(wx, wz, 9));
      }

    // ruins in the western forest
    if (Math.abs(x0 + 8 - RUINS.x) < 40 && Math.abs(z0 + 8 - RUINS.z) < 40) this.placeRuins(data, x0, z0);

    // town stamp
    const tc = this.townChunks.get(cx + ',' + cz);
    if (tc) {
      // clear plants/trees above ground in building zones handled by explicit air
      for (let i = 0; i < tc.length; i += 4) data[idx(tc[i], tc[i + 1], tc[i + 2])] = tc[i + 3];
    }
    // columns whose surface may be smoothed on the mini-voxel grid
    const natural = new Uint8Array(CS * CS);
    const ruins = Math.abs(x0 + 8 - RUINS.x) < 40 && Math.abs(z0 + 8 - RUINS.z) < 40;
    for (let lz = 0; lz < CS; lz++)
      for (let lx = 0; lx < CS; lx++) {
        const b = bs[lx + M + (lz + M) * W];
        if (b !== 'town' && !(ruins && Math.abs(x0 + lx - RUINS.x) <= 13 && Math.abs(z0 + lz - RUINS.z) <= 13) && this.townFactor(x0 + lx, z0 + lz) < 0.6) natural[lx + lz * CS] = 1;
      }
    return { data, hs, margin: M, natural };
  }

  private setIn(data: Uint8Array, x: number, y: number, z: number, id: number, overwrite = false) {
    if (x < 0 || z < 0 || x >= CS || z >= CS || y < 0 || y >= H) return;
    const i = idx(x, y, z);
    if (overwrite || data[i] === B.AIR || data[i] === B.TUFT) data[i] = id;
  }

  private placeTree(data: Uint8Array, x: number, y: number, z: number, type: string, r: number) {
    if (type === 'oak') {
      const h = 4 + Math.floor(r * 3);
      for (let i = 0; i < h; i++) this.setIn(data, x, y + i, z, B.LOG, true);
      const R = 2.6;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -3; dx <= 3; dx++)
          for (let dz = -3; dz <= 3; dz++) {
            const d = dx * dx + dz * dz + dy * dy * 1.6;
            if (d > R * R + hash3(x + dx, y + dy, z + dz, 4) * 2) continue;
            this.setIn(data, x + dx, y + h + dy - 1, z + dz, B.LEAVES);
          }
    } else if (type === 'pine' || type === 'snowpine') {
      const h = 6 + Math.floor(r * 4);
      for (let i = 0; i < h; i++) this.setIn(data, x, y + i, z, B.LOG, true);
      const leaf = type === 'snowpine' ? B.SNOW_LEAVES : B.PINE_LEAVES;
      for (let i = 2; i <= h + 1; i++) {
        const rad = Math.max(0, Math.round((h + 1 - i) * 0.45 + (i % 2) * 0.6));
        for (let dx = -rad; dx <= rad; dx++)
          for (let dz = -rad; dz <= rad; dz++) if (Math.abs(dx) + Math.abs(dz) <= rad + 0.5 && (dx || dz || i > h - 1)) this.setIn(data, x + dx, y + i, z + dz, leaf);
      }
    } else if (type === 'palm') {
      const h = 5 + Math.floor(r * 3);
      for (let i = 0; i < h; i++) this.setIn(data, x + (i > 3 ? 1 : 0), y + i, z, B.LOG, true);
      const tx = x + 1, ty = y + h;
      this.setIn(data, tx, ty, z, B.LEAVES);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let k = 1; k <= 3; k++) this.setIn(data, tx + dx * k, ty - (k === 3 ? 1 : 0), z + dz * k, B.LEAVES);
      }
    }
  }

  private placeRuins(data: Uint8Array, x0: number, z0: number) {
    const gh = this.heightAt(RUINS.x, RUINS.z);
    const R = RUINS;
    for (let wx = R.x - 12; wx <= R.x + 12; wx++)
      for (let wz = R.z - 12; wz <= R.z + 12; wz++) {
        const lx = wx - x0, lz = wz - z0;
        if (lx < 0 || lz < 0 || lx >= CS || lz >= CS) continue;
        const dx = wx - R.x, dz = wz - R.z;
        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        // floor
        for (let y = gh - 2; y <= gh; y++) data[idx(lx, y, lz)] = hash2(wx, wz, 3) > 0.3 ? B.MOSSY : B.COBBLE;
        for (let y = gh + 1; y < gh + 12; y++) data[idx(lx, y, lz)] = B.AIR;
        // broken walls
        if (ring === 10 || ring === 5) {
          const hh = Math.floor(hash2(wx, wz, 8) * (ring === 10 ? 5 : 7));
          if (!(Math.abs(dx) <= 1 || Math.abs(dz) <= 1)) for (let y = gh + 1; y <= gh + hh; y++) data[idx(lx, y, lz)] = hash3(wx, y, wz, 2) > 0.4 ? B.MOSSY : B.COBBLE;
        }
        // pillars
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) for (let y = gh + 1; y <= gh + 6; y++) data[idx(lx, y, lz)] = B.MOSSY;
        if (dx === 0 && dz === 0) { data[idx(lx, gh + 1, lz)] = B.GOLD_ORE; data[idx(lx, gh + 2, lz)] = B.TORCH; }
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) data[idx(lx, gh + 7, lz)] = B.TORCH;
      }
  }
}
