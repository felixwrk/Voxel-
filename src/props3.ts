import { VoxelModel, C, EMISSIVE } from './voxelmodel';
import { registerModel } from './models';
import { hash3 } from './noise';

// ---------------------------------------------------------------------------
// Story-world props on the 0.125 m grid (scale 1/8) and finer details (1/16).
// Large models use greedy meshing.
// ---------------------------------------------------------------------------
const pick = (arr: number[], x: number, y: number, z: number, s: number) => arr[Math.floor(hash3(x, y, z, s) * arr.length)];

function canopy(m: VoxelModel, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, pal: number[], salt: number) {
  for (let y = 0; y < m.sy; y++)
    for (let z = 0; z < m.sz; z++)
      for (let x = 0; x < m.sx; x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 + ((z + 0.5 - cz) / rz) ** 2;
        if (d > 1) continue;
        if (d > 0.8 && hash3(x >> 1, y >> 1, z >> 1, salt) < 0.35) continue; // ragged outline (2×2×2 tufts)
        // colours in 4×4×4 clusters so greedy meshing can merge large faces
        const c = pick(pal, x >> 2, y >> 2, z >> 2, salt);
        m.set(x, y, z, y > cy + ry * 0.4 ? brighten(c) : c);
      }
}
const brighten = (c: number) => { const r = Math.min(255, ((c >> 16) & 255) * 1.15), g = Math.min(255, ((c >> 8) & 255) * 1.15), b = Math.min(255, (c & 255) * 1.1); return (r << 16) | (g << 8) | b; };
function trunk(m: VoxelModel, cx: number, cz: number, r: number, h: number, col: number) {
  for (let y = 0; y < h; y++) m.cylY(cx, cz, r + (y < 2 ? 1 : 0), y, y, (x, yy, z) => ((x + z) % 3 === 0 ? 0x4a3220 : col));
}

registerModel('tree_oak', () => {
  const m = new VoxelModel(36, 48, 36);
  trunk(m, 18, 18, 2.2, 28, 0x6b4a2b);
  m.box(17, 20, 18, 26, 21, 19, 0x5d4026); // branch
  canopy(m, 18, 30, 18, 15, 11, 15, [0x4f8a30, 0x5f9a36, 0x447a28, 0x6aa83c], 3);
  canopy(m, 26, 26, 20, 7, 6, 7, [0x4f8a30, 0x5a9634], 4);
  return { m, scale: 1 / 8, pivot: [18, 0, 18], greedy: true };
});
registerModel('tree_oak_big', () => {
  const m = new VoxelModel(48, 60, 48);
  trunk(m, 24, 24, 3, 34, 0x6b4a2b);
  canopy(m, 24, 40, 24, 21, 15, 21, [0x4f8a30, 0x5f9a36, 0x447a28, 0x6aa83c, 0x3e7226], 5);
  canopy(m, 14, 34, 30, 9, 7, 9, [0x5f9a36, 0x447a28], 6);
  return { m, scale: 1 / 8, pivot: [24, 0, 24], greedy: true };
});
registerModel('tree_pine', () => {
  const m = new VoxelModel(28, 64, 28);
  trunk(m, 14, 14, 1.6, 20, 0x5a3a22);
  for (let y = 10; y < 62; y++) {
    const r = Math.max(1, ((62 - y) / 52) * 12 + ((y % 8) < 3 ? 1.5 : 0));
    m.cylY(14, 14, r, y, y, (x, yy, z) => (hash3(x >> 1, yy >> 1, z >> 1, 7) < 0.12 && r > 3 ? 0 : pick([0x2f5a36, 0x264c2e, 0x37663e], x >> 1, yy >> 1, z >> 1, 8)));
  }
  return { m, scale: 1 / 8, pivot: [14, 0, 14], greedy: true };
});
registerModel('tree_dark', () => {
  const m = new VoxelModel(40, 56, 40);
  trunk(m, 20, 20, 2.6, 34, 0x3e2c20);
  m.box(20, 24, 19, 34, 26, 21, 0x3e2c20);
  m.box(6, 28, 19, 20, 30, 21, 0x3e2c20);
  canopy(m, 20, 40, 20, 17, 10, 17, [0x2e4a2a, 0x263e24, 0x34522e, 0x3a4a26], 9);
  canopy(m, 33, 30, 20, 6, 5, 6, [0x2e4a2a, 0x263e24], 10);
  canopy(m, 7, 33, 20, 6, 5, 6, [0x2e4a2a, 0x34522e], 11);
  // hanging moss
  for (let i = 0; i < 18; i++) { const x = 6 + Math.floor(hash3(i, 1, 2) * 28), z = 6 + Math.floor(hash3(i, 3, 4) * 28); m.box(x, 26 + Math.floor(hash3(i, 5, 6) * 4), z, x, 31, z, 0x5a7a3a); }
  return { m, scale: 1 / 8, pivot: [20, 0, 20], greedy: true };
});
registerModel('bush', () => {
  const m = new VoxelModel(16, 10, 16);
  canopy(m, 8, 3, 8, 7.5, 6, 7.5, [0x4f8a30, 0x5f9a36, 0x447a28], 12);
  for (let i = 0; i < 5; i++) m.set(Math.floor(3 + hash3(i, 1, 1) * 10), 6 + (i % 2), Math.floor(3 + hash3(i, 2, 1) * 10), i % 2 ? 0xe05a5a : 0xf0e060);
  return { m, scale: 1 / 8, greedy: true };
});
registerModel('rock', () => {
  const m = new VoxelModel(14, 9, 12);
  for (let y = 0; y < 9; y++) for (let z = 0; z < 12; z++) for (let x = 0; x < 14; x++) {
    const d = ((x - 7) / 7) ** 2 + ((y + 1) / 8) ** 2 + ((z - 6) / 6) ** 2;
    if (d <= 1 && hash3(x, y, z, 13) > (d > 0.8 ? 0.4 : 0)) m.set(x, y, z, y > 6 ? 0x6f7d5a : pick([0x8a8a8f, 0x7a7a80, 0x95959a], x >> 1, y >> 1, z >> 1, 14));
  }
  return { m, scale: 1 / 8, greedy: true };
});
registerModel('pebbles', () => {
  const m = new VoxelModel(16, 2, 16);
  for (let i = 0; i < 7; i++) { const x = Math.floor(hash3(i, 1, 9) * 14), z = Math.floor(hash3(i, 2, 9) * 14); m.box(x, 0, z, x + 1, i % 2, z + 1, pick([0x9a9a9e, 0xb0aaa0, 0x808088], i, 0, 0, 2)); }
  return { m };
});
registerModel('mushroom', () => {
  const m = new VoxelModel(10, 8, 10);
  m.box(4, 0, 4, 5, 3, 5, 0xeee6d0);
  m.cylY(4.5, 4.5, 3.6, 4, 5, (x, y, z) => ((x * 3 + z * 5) % 7 === 0 ? 0xffffff : 0xc0302a));
  m.box(7, 0, 2, 7, 1, 2, 0xeee6d0); m.box(6, 2, 1, 8, 2, 3, 0x8fe8ff | EMISSIVE);
  return { m };
});
registerModel('torch_wall', () => {
  const m = new VoxelModel(8, 16, 8);
  m.box(3, 0, 0, 4, 1, 3, C.ironDark);
  m.box(3, 1, 2, 4, 9, 3, C.woodDark);
  m.box(2, 9, 1, 5, 10, 4, C.ironDark);
  m.box(2, 11, 1, 5, 12, 4, C.flame);
  m.box(3, 13, 2, 4, 14, 3, C.glowHot);
  m.box(3, 15, 2, 3, 15, 2, 0xffd27a | EMISSIVE);
  return { m, pivot: [4, 8, 0] };
});
registerModel('torch_stand', () => {
  const m = new VoxelModel(8, 26, 8);
  m.box(2, 0, 2, 5, 1, 5, C.ironDark);
  m.box(3, 2, 3, 4, 19, 4, C.ironDark);
  m.box(1, 19, 1, 6, 20, 6, C.ironDark);
  m.box(2, 21, 2, 5, 22, 5, C.flame);
  m.box(3, 23, 3, 4, 25, 4, C.glowHot);
  return { m, scale: 1 / 12 };
});
registerModel('brazier', () => {
  const m = new VoxelModel(16, 20, 16);
  m.box(6, 0, 6, 9, 10, 9, C.ironDark);
  m.box(4, 0, 4, 11, 1, 11, C.iron);
  m.cylY(8, 8, 7, 11, 13, C.ironDark);
  m.cylY(8, 8, 6, 13, 13, 0xff5a20 | EMISSIVE);
  m.cylY(8, 8, 4.5, 14, 15, 0xff8a30 | EMISSIVE);
  m.cylY(8, 8, 2.5, 16, 18, 0xffd060 | EMISSIVE);
  return { m, scale: 1 / 12, greedy: true };
});
registerModel('crystal_cluster', () => {
  const m = new VoxelModel(16, 22, 16);
  const shards: [number, number, number, number][] = [[8, 8, 20, 2.6], [4, 6, 12, 1.8], [12, 9, 14, 2], [7, 12, 10, 1.6], [11, 4, 9, 1.4]];
  for (const [cx, cz, h, r] of shards)
    for (let y = 0; y < h; y++) {
      const rr = y < h * 0.7 ? r : r * (1 - (y - h * 0.7) / (h * 0.3));
      m.cylY(cx, cz, Math.max(0.6, rr), y, y, (x, yy, z) => ((x + yy + z) % 4 === 0 ? 0xcff6ff | EMISSIVE : 0x6ac8ff | EMISSIVE));
    }
  m.cylY(8, 8, 5, 0, 0, 0x3a4a6a);
  return { m, scale: 1 / 12, greedy: true };
});
registerModel('bones', () => {
  const m = new VoxelModel(16, 4, 12);
  m.box(1, 0, 5, 12, 0, 6, 0xe8e0c8); m.box(0, 0, 4, 1, 1, 7, 0xe8e0c8); m.box(12, 0, 4, 13, 1, 7, 0xe8e0c8);
  m.box(4, 0, 1, 7, 2, 4, 0xece6d4); m.set(5, 1, 1, 0x2a2a2a); m.set(6, 1, 1, 0x2a2a2a);
  m.box(9, 0, 8, 10, 0, 11, 0xd8ceb2);
  return { m };
});
registerModel('gate', () => {
  // 3 m wide, 3.5 m high iron bar gate (scale 1/8 → 24 × 28)
  const m = new VoxelModel(24, 28, 2);
  for (let x = 1; x < 24; x += 3) m.box(x, 0, 0, x, 27, 1, x % 2 ? C.ironDark : 0x4a4e56);
  for (const y of [2, 13, 25]) m.box(0, y, 0, 23, y + 1, 1, C.iron);
  for (let x = 1; x < 24; x += 3) m.box(x, 27, 0, x, 27, 1, 0x8a939c);
  m.box(10, 11, 1, 13, 15, 1, C.gold); m.box(11, 12, 1, 12, 13, 1, 0x222222);
  return { m, scale: 1 / 8, pivot: [12, 0, 1], greedy: true };
});
registerModel('portal', () => {
  const m = new VoxelModel(24, 32, 4);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 24; x++) {
    const d = Math.hypot((x - 11.5) / 11.5, (y - 15.5) / 15.5);
    if (d < 1 && d > 0.8) m.box(x, y, 0, x, y, 3, 0x9fe8ff | EMISSIVE);
    else if (d <= 0.8) m.box(x, y, 1, x, y, 2, ((x + y) % 5 === 0 ? 0xffffff : 0x6ab0ff) | EMISSIVE);
  }
  return { m, scale: 1 / 8, pivot: [12, 0, 2], greedy: true };
});
registerModel('rusty_key', () => {
  const m = new VoxelModel(12, 4, 2);
  m.box(0, 0, 0, 3, 3, 1, 0x9a6a3a); m.box(1, 1, 0, 2, 2, 1, 0); m.box(4, 1, 0, 11, 2, 1, 0x8a5a2e); m.box(9, 0, 0, 9, 0, 1, 0x8a5a2e); m.box(11, 0, 0, 11, 0, 1, 0x8a5a2e);
  return { m, pivot: [6, 2, 1] };
});
registerModel('crystal_key', () => {
  const m = new VoxelModel(12, 4, 2);
  m.box(0, 0, 0, 3, 3, 1, 0x8fe8ff | EMISSIVE); m.box(4, 1, 0, 11, 2, 1, 0xc8d0d8); m.box(9, 0, 0, 9, 0, 1, 0xc8d0d8); m.box(11, 0, 0, 11, 0, 1, 0xc8d0d8);
  return { m, pivot: [6, 2, 1] };
});
registerModel('seal', () => {
  const m = new VoxelModel(10, 10, 2);
  m.cylY(5, 5, 4.8, 0, 0, 0);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) { const d = Math.hypot(x - 4.5, y - 4.5); if (d < 4.8) m.box(x, y, 0, x, y, 1, d < 2 ? 0xff5a3a | EMISSIVE : d < 3.6 ? 0x3a2a4a : C.gold); }
  return { m, pivot: [5, 5, 1] };
});
registerModel('grass', () => {
  const m = new VoxelModel(16, 10, 16);
  for (let i = 0; i < 16; i++) {
    const x = Math.floor(hash3(i, 1, 3) * 15), z = Math.floor(hash3(i, 2, 3) * 15);
    const h = 3 + Math.floor(hash3(i, 3, 3) * 7);
    const c = pick([0x5f9a32, 0x72ad3a, 0x86b844, 0x66a034, 0x9ab848], i, 0, 0, 4);
    m.box(x, 0, z, x, h - 2, z, c);
    m.box(x, h - 1, z, x, h - 1, z, brighten(c));
  }
  return { m, scale: 1 / 16 };
});
