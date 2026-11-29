// Zone mesher (runs inside a Web Worker; pure, no three.js).
// One zone = 4×4 chunk columns (32 m × 32 m). Output: one greedy-meshed
// geometry per pass (opaque, glass, water) + heightmap + colour map.
import { BLOCKS, IS_OPAQUE, IS_TRANSPARENT, IS_CUTOUT, TILE, B } from './blocks';
import { getWorld, fillChunk, CH, ZONE, VS, WY0, WY1, SEA_Y, areaAt } from './worlddef';

const HIDES = new Uint8Array(256);
for (let i = 0; i < 256; i++) HIDES[i] = IS_OPAQUE[i] && !IS_CUTOUT[i] ? 1 : 0;
const FACE_LAYER = new Uint8Array(256 * 6);
for (const d of BLOCKS) {
  if (!d || !d.tiles) continue;
  const [top, bottom, side] = d.tiles;
  for (let f = 0; f < 6; f++) FACE_LAYER[d.id * 6 + f] = TILE[f === 2 ? top : f === 3 ? bottom : side];
}
const CY0 = WY0 / 8, CY1 = WY1 / 8; // chunk y range
const ZM = ZONE * CH;               // zone edge in minis (256)
const P = CH + 2, PP = P * P;

export interface PassData { pos: Float32Array; nor: Int8Array; layer: Uint8Array; light: Uint8Array; idx: Uint32Array }
export interface ZoneResult { zx: number; zz: number; passes: (PassData | null)[]; top: Int16Array; colors: Uint8Array; ms: number; quads: number }

class Buf {
  pos: number[] = []; nor: number[] = []; layer: number[] = []; light: number[] = []; idx: number[] = []; n = 0;
  build(): PassData | null {
    if (!this.n) return null;
    return { pos: new Float32Array(this.pos), nor: new Int8Array(this.nor), layer: new Uint8Array(this.layer), light: new Uint8Array(this.light), idx: new Uint32Array(this.idx) };
  }
}

export function meshZone(zx: number, zz: number): ZoneResult {
  const t0 = performance.now();
  const w = getWorld();
  const cx0 = zx * ZONE, cz0 = zz * ZONE;
  // ---- generate chunk arrays for the zone + 1 chunk ring (needed for borders)
  const cache = new Map<string, Uint8Array | null>();
  const get = (cx: number, cy: number, cz: number) => {
    if (cy < CY0 || cy >= CY1) return null;
    const k = cx + ',' + cy + ',' + cz;
    if (cache.has(k)) return cache.get(k)!;
    const a = new Uint8Array(CH * CH * CH);
    const r = fillChunk(cx, cy, cz, a);
    const v = r === 0 ? null : a;
    cache.set(k, v);
    return v;
  };
  const voxel = (mx: number, my: number, mz: number) => {
    const a = get(mx >> 6, my >> 6, mz >> 6);
    return a ? a[(mx & 63) + (mz & 63) * CH + (my & 63) * CH * CH] : 0;
  };

  // ---- heightmap of the zone (top opaque mini-voxel per column) + colour map (1 px / m)
  const top = new Int16Array(ZM * ZM).fill(-32768);
  const colors = new Uint8Array(32 * 32 * 3);
  for (let cy = CY1 - 1; cy >= CY0; cy--) {
    for (let cz = cz0; cz < cz0 + ZONE; cz++)
      for (let cx = cx0; cx < cx0 + ZONE; cx++) {
        const a = get(cx, cy, cz);
        if (!a) continue;
        for (let z = 0; z < CH; z++)
          for (let x = 0; x < CH; x++) {
            const ti = (cx - cx0) * CH + x + ((cz - cz0) * CH + z) * ZM;
            if (top[ti] !== -32768) continue;
            for (let y = CH - 1; y >= 0; y--) {
              const m = a[x + z * CH + y * CH * CH];
              if (m && IS_OPAQUE[m]) { top[ti] = cy * CH + y; break; }
            }
          }
      }
  }
  for (let z = 0; z < 32; z++)
    for (let x = 0; x < 32; x++) {
      const mx = zx * ZM + x * VS + 4, mz = zz * ZM + z * VS + 4;
      const ty = top[(x * VS + 4) + (z * VS + 4) * ZM];
      let m = ty > -32768 ? voxel(mx, ty, mz) : 0;
      if (ty < SEA_Y * VS - 1 && voxel(mx, SEA_Y * VS - 1, mz) === B.WATER) m = B.WATER;
      const c = m === B.WATER ? 0x3b77c9 : (BLOCKS[m]?.map ?? 0x223322);
      const sh = 0.85 + Math.max(-0.25, Math.min(0.25, (ty / VS - 8) * 0.03));
      colors[(x + z * 32) * 3] = ((c >> 16) & 255) * sh; colors[(x + z * 32) * 3 + 1] = ((c >> 8) & 255) * sh; colors[(x + z * 32) * 3 + 2] = (c & 255) * sh;
    }
  const sky = (mx: number, my: number, mz: number) => {
    const lx = mx - zx * ZM, lz = mz - zz * ZM;
    const ti = Math.max(0, Math.min(ZM - 1, lx)) + Math.max(0, Math.min(ZM - 1, lz)) * ZM;
    return my > top[ti] ? 1 : 0;
  };

  // ---- mesh every chunk of the zone into the zone buffers
  const O = new Buf(), G = new Buf(), Wt = new Buf();
  const pad = new Uint8Array(P * P * P);
  const boring = new Int16Array(P);
  const mask = new Int32Array(CH * CH);
  const st = [1, PP, P];
  const ox = zx * ZM, oz = zz * ZM; // zone origin in minis
  let quads = 0;
  const lightsAll = w.lights;
  const wpos = [0, 0, 0];
  const pos = [0, 0, 0];
  for (let cy = CY0; cy < CY1; cy++)
    for (let cz = cz0; cz < cz0 + ZONE; cz++)
      for (let cx = cx0; cx < cx0 + ZONE; cx++) {
        const a = get(cx, cy, cz);
        if (!a) continue;
        // fully hidden solid chunk?
        let uniform = a[0];
        for (let i = 1; i < a.length; i += 97) if (a[i] !== uniform) { uniform = -1; break; }
        if (uniform >= 0) { for (let i = 0; i < a.length; i++) if (a[i] !== uniform) { uniform = -1; break; } }
        if (uniform > 0 && HIDES[uniform]) {
          let hidden = true;
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            if (cy + dy < CY0) continue; // below the world counts as solid
            const n = get(cx + dx, cy + dy, cz + dz);
            if (!n) { hidden = false; break; }
            for (let i = 0; i < n.length; i += 61) if (!HIDES[n[i]]) { hidden = false; break; }
            if (!hidden) break;
          }
          if (hidden) continue;
        }
        const bx = cx * CH, by = cy * CH, bz = cz * CH;
        // padded copy
        for (let y = 0; y < CH; y++)
          for (let z = 0; z < CH; z++) pad.set(a.subarray(z * CH + y * CH * CH, z * CH + y * CH * CH + CH), 1 + (z + 1) * P + (y + 1) * PP);
        for (let y = -1; y <= CH; y++)
          for (let z = -1; z <= CH; z++)
            for (let x = -1; x <= CH; x++) {
              if (x >= 0 && x < CH && y >= 0 && y < CH && z >= 0 && z < CH) { x = CH - 1; continue; }
              pad[x + 1 + (z + 1) * P + (y + 1) * PP] = voxel(bx + x, by + y, bz + z);
            }
        // "boring" y-layers: every cell (incl. border) has the same material → no side faces
        for (let y = -1; y <= CH; y++) {
          const o = (y + 1) * PP;
          const v0 = pad[o];
          let same = 1;
          for (let k = 1; k < PP; k++) if (pad[o + k] !== v0) { same = 0; break; }
          boring[y + 1] = same ? v0 + 1 : 0;
        }
        // uniform layers per axis (skip slices with nothing to do)
        const lights = lightsAll.filter((l) => Math.abs(l.x * VS - (bx + 32)) < 32 + l.r * VS && Math.abs(l.y * VS - (by + 32)) < 32 + l.r * VS && Math.abs(l.z * VS - (bz + 32)) < 32 + l.r * VS);
        const under = areaAt((bx + 32) / VS, (by + 32) / VS, (bz + 32) / VS).under;
        for (let ax = 0; ax < 3; ax++) {
          const u = (ax + 1) % 3, v = (ax + 2) % 3;
          const sa = st[ax], su = st[u], sv = st[v];
          for (const s of [1, -1]) {
            const f = ax * 2 + (s > 0 ? 0 : 1);
            const ns = s * sa;
            for (let i = 0; i < CH; i++) {
              if (ax === 1 && boring[i + 1] && boring[i + 1 + s] === boring[i + 1]) continue;
              let any = false;
              const base0 = 1 + PP + P + i * sa;
              for (let vv = 0; vv < CH; vv++) {
                const rowBase = base0 + vv * sv;
                if (ax === 2 && boring[vv + 1]) { mask.fill(0, vv * CH, vv * CH + CH); continue; }
                for (let uu = 0; uu < CH; uu++) {
                  const p = rowBase + uu * su;
                  const b = pad[p];
                  let key = 0;
                  if (b && !(ax === 0 && boring[uu + 1])) {
                    const nb = pad[p + ns];
                    let vis: boolean;
                    if (b === B.WATER) vis = nb === 0 && !(ax === 1 && s < 0);
                    else if (IS_TRANSPARENT[b]) vis = nb !== b && !HIDES[nb];
                    else vis = !HIDES[nb] && !(IS_CUTOUT[b] && nb === b);
                    if (vis) {
                      const q = p + ns;
                      const o1 = IS_OPAQUE[pad[q - su]], o2 = IS_OPAQUE[pad[q + su]], o3 = IS_OPAQUE[pad[q - sv]], o4 = IS_OPAQUE[pad[q + sv]];
                      const aA = o1 && o3 ? 0 : 3 - (o1 + o3 + IS_OPAQUE[pad[q - su - sv]]);
                      const aB = o2 && o3 ? 0 : 3 - (o2 + o3 + IS_OPAQUE[pad[q + su - sv]]);
                      const aC = o2 && o4 ? 0 : 3 - (o2 + o4 + IS_OPAQUE[pad[q + su + sv]]);
                      const aD = o1 && o4 ? 0 : 3 - (o1 + o4 + IS_OPAQUE[pad[q - su + sv]]);
                      wpos[ax] = i + s; wpos[u] = uu; wpos[v] = vv;
                      const sk = under ? 0 : sky(bx + wpos[0], by + wpos[1], bz + wpos[2]);
                      let blQ = 0;
                      if (lights.length) {
                        const fx = (bx + wpos[0] + 0.5) / VS, fy = (by + wpos[1] + 0.5) / VS, fz = (bz + wpos[2] + 0.5) / VS;
                        let bl = 0;
                        for (const l of lights) {
                          const lx = l.x - fx, ly = l.y - fy, lz = l.z - fz;
                          const dd = Math.sqrt(lx * lx + ly * ly + lz * lz);
                          if (dd >= l.r) continue;
                          const comp = ax === 0 ? lx : ax === 1 ? ly : lz;
                          const facing = (comp * s) / (dd + 0.001);
                          if (facing < -0.2) continue;
                          bl += (1 - dd / l.r) * (0.55 + 0.45 * Math.max(0, facing)) * (l.c === 0 ? 1 : 1);
                        }
                        blQ = Math.min(15, Math.round(Math.min(1.2, bl) * 12.5));
                      }
                      key = b | (aA << 8) | (aB << 10) | (aC << 12) | (aD << 14) | (sk << 16) | (blQ << 18) | (1 << 23);
                      any = true;
                    }
                  }
                  mask[uu + vv * CH] = key;
                }
              }
              if (!any) continue;
              for (let vv = 0; vv < CH; vv++)
                for (let uu = 0; uu < CH; ) {
                  const k = mask[uu + vv * CH];
                  if (!k) { uu++; continue; }
                  let wd = 1;
                  while (uu + wd < CH && mask[uu + wd + vv * CH] === k) wd++;
                  let ht = 1;
                  outer: while (vv + ht < CH) {
                    for (let tt = 0; tt < wd; tt++) if (mask[uu + tt + (vv + ht) * CH] !== k) break outer;
                    ht++;
                  }
                  for (let hh = 0; hh < ht; hh++) mask.fill(0, uu + (vv + hh) * CH, uu + wd + (vv + hh) * CH);
                  const mat = k & 255;
                  const ao = [(k >> 8) & 3, (k >> 10) & 3, (k >> 12) & 3, (k >> 14) & 3];
                  const skv = (k >> 16) & 1;
                  const bl = (k >> 18) & 15;
                  const buf = mat === B.WATER ? Wt : IS_TRANSPARENT[mat] ? G : O;
                  const plane = i + (s > 0 ? 1 : 0);
                  const cu = [uu, uu + wd, uu + wd, uu], cv = [vv, vv, vv + ht, vv + ht];
                  const order = s > 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
                  const base = buf.n;
                  for (const c of order) {
                    pos[ax] = plane; pos[u] = cu[c]; pos[v] = cv[c];
                    buf.pos.push((bx + pos[0] - ox) / VS, (by + pos[1]) / VS, (bz + pos[2] - oz) / VS);
                    buf.nor.push(ax === 0 ? s : 0, ax === 1 ? s : 0, ax === 2 ? s : 0);
                    buf.layer.push(FACE_LAYER[mat * 6 + f]);
                    buf.light.push(ao[c] * 85, skv * 255, bl * 17, mat);
                    buf.n++;
                  }
                  const o0 = ao[order[0]], o1 = ao[order[1]], o2 = ao[order[2]], o3 = ao[order[3]];
                  if (o0 + o2 < o1 + o3) buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
                  else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
                  quads++;
                  uu += wd;
                }
            }
          }
        }
      }
  return { zx, zz, passes: [O.build(), G.build(), Wt.build()], top, colors, ms: performance.now() - t0, quads };
}
