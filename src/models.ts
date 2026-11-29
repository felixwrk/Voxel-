import * as THREE from 'three';
import { VoxelModel, C, EMISSIVE, noisy, buildGreedy, downsample } from './voxelmodel';
import { hash3 } from './noise';

// ---------------------------------------------------------------------------
// Library of micro-voxel models (16 micro-voxels = 1 block unless noted).
// ---------------------------------------------------------------------------

type Factory = () => { m: VoxelModel; scale?: number; pivot?: [number, number, number]; greedy?: boolean };
const F: Record<string, Factory> = {};

// ------------------------------------------------------------ light sources
F.lantern = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(4, 0, 4, 11, 1, 11, C.ironDark);
  m.box(5, 2, 5, 10, 9, 10, C.glow);
  m.box(7, 3, 7, 8, 6, 8, C.glowHot);
  for (const [x, z] of [[4, 4], [11, 4], [4, 11], [11, 11]]) m.box(x, 2, z, x, 9, z, C.iron);
  m.box(4, 10, 4, 11, 10, 11, C.ironDark);
  m.box(5, 11, 5, 10, 11, 10, C.iron);
  m.box(6, 12, 6, 9, 12, 9, C.ironDark);
  m.box(7, 13, 7, 8, 13, 8, C.iron);
  m.box(6, 14, 7, 9, 14, 8, C.ironDark);
  return { m };
};
F.lantern_table = () => {
  const m = new VoxelModel(10, 14, 10);
  m.box(1, 0, 1, 8, 1, 8, 0x3f5a3a);
  m.box(2, 2, 2, 7, 8, 7, C.glow);
  m.box(4, 3, 4, 5, 6, 5, C.glowHot);
  for (const [x, z] of [[1, 1], [8, 1], [1, 8], [8, 8]]) m.box(x, 2, z, x, 8, z, 0x3f5a3a);
  m.box(1, 9, 1, 8, 9, 8, 0x2f4a2c);
  m.box(2, 10, 2, 7, 10, 7, 0x3f5a3a);
  m.box(3, 11, 3, 6, 11, 6, 0x2f4a2c);
  m.box(3, 12, 4, 6, 13, 5, C.ironDark);
  return { m };
};
F.torch = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(7, 0, 7, 8, 9, 8, C.woodDark);
  m.box(6, 9, 6, 9, 10, 9, C.ironDark);
  m.box(6, 11, 6, 9, 12, 9, C.flame);
  m.box(7, 13, 7, 8, 14, 8, C.glowHot);
  return { m };
};
F.candle = () => {
  const m = new VoxelModel(16, 16, 16);
  m.cylY(8, 8, 3.2, 0, 0, C.gold);
  m.box(7, 1, 7, 8, 6, 8, C.white);
  m.box(7, 7, 7, 8, 8, 8, C.flame);
  m.box(7, 9, 7, 7, 9, 7, C.glowHot);
  return { m };
};
F.candle_small = () => {
  const m = new VoxelModel(6, 10, 6);
  m.box(1, 0, 1, 4, 0, 4, C.goldDark);
  m.box(2, 1, 2, 3, 5, 3, C.white);
  m.box(2, 6, 2, 3, 7, 3, C.flame);
  m.box(2, 8, 2, 2, 8, 2, C.glowHot);
  return { m };
};
F.campfire = () => {
  const m = new VoxelModel(16, 14, 16);
  m.cylY(8, 8, 7.5, 0, 0, noisy(0x6c6a66, 0.15));
  m.box(2, 1, 6, 13, 2, 9, C.woodDark);
  m.box(6, 1, 2, 9, 2, 13, C.wood);
  m.box(5, 3, 5, 10, 4, 10, C.flame);
  m.box(6, 5, 6, 9, 7, 9, 0xffb347 | EMISSIVE);
  m.box(7, 8, 7, 8, 10, 8, C.glowHot);
  m.box(5, 5, 8, 5, 6, 8, C.flame);
  m.box(10, 5, 7, 10, 7, 7, C.flame);
  return { m };
};
F.crystal = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(3, 0, 3, 12, 1, 12, noisy(0x8e8e9a, 0.12));
  m.box(5, 2, 5, 10, 2, 10, 0x6a6a78);
  const cyan = 0x8fe8ff | EMISSIVE, deep = 0x4fa8ff | EMISSIVE;
  for (let y = 4; y <= 15; y++) {
    const r = y < 10 ? (y - 3) * 0.6 : (16 - y) * 0.75;
    m.cylY(8, 8, r, y, y, (x, yy, z) => ((x + yy + z) % 3 === 0 ? deep : cyan));
  }
  return { m };
};

// ------------------------------------------------------------ deco blocks
F.flower_red = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(7, 0, 7, 7, 6, 7, 0x3f7f2a);
  m.box(5, 2, 7, 6, 2, 7, 0x4f9334);
  m.box(8, 3, 7, 9, 3, 7, 0x4f9334);
  m.box(5, 7, 6, 9, 9, 8, 0xd8342c);
  m.box(6, 10, 7, 8, 10, 7, 0xd8342c);
  m.box(7, 8, 7, 7, 8, 7, 0x2a1a10);
  return { m };
};
F.flower_yellow = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(8, 0, 8, 8, 5, 8, 0x3f7f2a);
  m.box(9, 2, 8, 10, 2, 8, 0x4f9334);
  m.box(7, 6, 7, 9, 7, 9, 0xf3d23a);
  m.box(8, 8, 8, 8, 8, 8, 0xf3d23a);
  m.box(8, 6, 8, 8, 6, 8, 0xc98a12);
  return { m };
};
F.tuft = () => {
  const m = new VoxelModel(16, 16, 16);
  for (let i = 0; i < 9; i++) {
    const x = 2 + Math.floor(hash3(i, 1, 2) * 12), z = 2 + Math.floor(hash3(i, 3, 4) * 12);
    const h = 2 + Math.floor(hash3(i, 5, 6) * 6);
    m.box(x, 0, z, x, h, z, i % 2 ? 0x5f9e3a : 0x4b8a2e);
  }
  return { m };
};
F.ship = () => {
  const m = new VoxelModel(16, 16, 16);
  // stand
  m.box(6, 0, 7, 9, 0, 8, C.woodDark);
  m.box(7, 1, 7, 8, 1, 8, C.woodDark);
  // hull
  for (let y = 2; y <= 4; y++) {
    const inset = 4 - y + 2;
    m.box(1 + Math.max(0, inset - 1), y, 6, 14 - Math.max(0, inset - 2), y, 9, y === 4 ? C.woodLight : C.wood);
  }
  m.box(0, 4, 7, 0, 5, 8, C.wood);
  m.box(15, 5, 7, 15, 5, 8, C.woodLight);
  m.box(1, 5, 6, 14, 5, 6, 0xd6b07a);
  m.box(1, 5, 9, 14, 5, 9, 0xd6b07a);
  // mast
  m.box(7, 5, 7, 7, 15, 7, C.woodDark);
  // sails
  m.box(3, 7, 8, 11, 12, 8, C.white);
  m.box(4, 13, 8, 10, 13, 8, C.white);
  m.box(9, 6, 7, 13, 10, 7, 0xe9e2d3);
  m.box(8, 15, 7, 9, 15, 7, C.red);
  return { m };
};
F.barrel = () => {
  const m = new VoxelModel(16, 16, 16);
  for (let y = 0; y < 15; y++) {
    const r = 6 + Math.sin((y / 14) * Math.PI) * 1.4;
    m.cylY(8, 8, r, y, y, (x, yy, z) => (yy === 2 || yy === 12 ? C.ironDark : (Math.floor(Math.atan2(z - 8, x - 8) * 3) % 2 ? C.wood : 0x96653a)));
  }
  m.cylY(8, 8, 5.5, 15, 15, C.woodDark);
  return { m };
};
F.flowerpot = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(5, 0, 5, 10, 4, 10, 0xb5653d);
  m.box(4, 4, 4, 11, 5, 11, 0xc5754a);
  m.box(6, 5, 6, 9, 5, 9, 0x5a3a22);
  m.sphere(8, 9, 8, 3.6, noisy(0x4f9334, 0.15));
  m.set(7, 12, 8, 0xe85a8a).set(9, 10, 6, 0xe85a8a).set(6, 9, 10, 0xf3d23a);
  return { m };
};

// ------------------------------------------------------------ furniture
F.table = () => {
  const m = new VoxelModel(16, 13, 16);
  m.box(0, 11, 0, 15, 12, 15, noisy(C.plank, 0.06));
  m.box(0, 11, 0, 15, 11, 0, C.woodDark);
  for (const [x, z] of [[1, 1], [13, 1], [1, 13], [13, 13]]) m.box(x, 0, z, x + 1, 10, z + 1, C.woodDark);
  m.box(2, 3, 2, 13, 3, 2, C.woodDark);
  m.box(2, 3, 13, 13, 3, 13, C.woodDark);
  return { m };
};
F.chair = () => {
  const m = new VoxelModel(12, 20, 12);
  m.box(0, 7, 0, 11, 8, 11, C.plank);
  for (const [x, z] of [[0, 0], [10, 0], [0, 10], [10, 10]]) m.box(x, 0, z, x + 1, 6, z + 1, C.woodDark);
  m.box(0, 9, 0, 1, 19, 1, C.woodDark);
  m.box(10, 9, 0, 11, 19, 1, C.woodDark);
  m.box(2, 12, 0, 9, 13, 1, C.plank);
  m.box(2, 16, 0, 9, 18, 1, C.plank);
  return { m };
};
F.bench = () => {
  const m = new VoxelModel(32, 8, 8);
  m.box(0, 6, 0, 31, 7, 7, noisy(C.plank, 0.06));
  for (const x of [1, 29]) m.box(x, 0, 1, x + 1, 5, 6, C.woodDark);
  return { m };
};
F.stool = () => {
  const m = new VoxelModel(10, 9, 10);
  m.cylY(5, 5, 4.6, 7, 8, C.plank);
  for (const [x, z] of [[1, 1], [7, 1], [1, 7], [7, 7]]) m.box(x, 0, z, x + 1, 6, z + 1, C.woodDark);
  return { m };
};
F.counter = () => {
  const m = new VoxelModel(16, 16, 16);
  m.box(0, 0, 1, 15, 14, 15, noisy(0x8a5a32, 0.05));
  for (let x = 1; x < 15; x += 5) m.box(x, 2, 0, x + 3, 12, 0, 0x7a4e2c);
  m.box(0, 0, 0, 15, 1, 0, C.woodDark);
  m.box(0, 15, 0, 15, 15, 15, noisy(C.woodLight, 0.05));
  return { m };
};
F.shelf = () => {
  const m = new VoxelModel(16, 32, 7);
  m.box(0, 0, 0, 15, 31, 0, C.woodDark);
  m.box(0, 0, 0, 0, 31, 6, 0x5a3a22);
  m.box(15, 0, 0, 15, 31, 6, 0x5a3a22);
  for (const y of [0, 10, 20, 31]) m.box(0, y, 0, 15, y, 6, C.plank);
  // goods
  const goods = [C.ceramic, C.ceramicBlue, 0x9a5a3a, 0x3d7a4a, 0xd8b04a, 0xe8e0d0];
  for (const y0 of [1, 11, 21]) {
    let x = 1;
    let k = 0;
    while (x < 14) {
      const w = 2 + Math.floor(hash3(x, y0, k, 3) * 3);
      const h = 3 + Math.floor(hash3(x, y0, k, 4) * 5);
      const col = goods[Math.floor(hash3(x, y0, k, 5) * goods.length)];
      if (x + w > 14) break;
      m.box(x, y0, 2, x + w - 1, y0 + h - 1, 5, col);
      if (col === C.ceramic) m.box(x, y0 + 1, 2, x + w - 1, y0 + 1, 2, C.ceramicBlue);
      m.box(x, y0 + h - 1, 2, x + w - 1, y0 + h - 1, 5, col === C.ceramic ? 0xc8ccd5 : col);
      x += w + 1;
      k++;
    }
  }
  return { m };
};
F.jar_set = () => {
  const m = new VoxelModel(16, 10, 8);
  m.cylY(3, 4, 2.6, 0, 6, (x, y) => (y === 3 ? C.ceramicBlue : C.ceramic));
  m.box(2, 7, 3, 3, 7, 4, 0x8a6a4a);
  m.cylY(8.5, 4, 2.2, 0, 4, 0xa85a3a);
  m.cylY(13, 4, 2.6, 0, 8, (x, y) => (y % 3 === 0 ? 0x2a4a8a : C.ceramic));
  return { m };
};
F.pot = () => {
  const m = new VoxelModel(12, 14, 12);
  for (let y = 0; y < 13; y++) {
    const r = 3 + Math.sin((y / 12) * Math.PI) * 2.8;
    m.cylY(6, 6, r, y, y, (x, yy) => (yy === 5 || yy === 9 ? C.ceramicBlue : C.ceramic));
  }
  m.cylY(6, 6, 2.5, 13, 13, C.ceramicBlue);
  return { m };
};
F.plates = () => {
  const m = new VoxelModel(10, 6, 10);
  for (let y = 0; y < 5; y++) m.cylY(5, 5, 4.6, y, y, y % 2 ? C.ceramicBlue : C.ceramic);
  return { m };
};
F.crate_small = () => {
  const m = new VoxelModel(12, 12, 12);
  m.box(0, 0, 0, 11, 11, 11, noisy(0x9c6b3a, 0.07));
  for (const e of [0, 11]) {
    m.box(e, 0, 0, e, 11, 0, C.woodDark).box(e, 0, 11, e, 11, 11, C.woodDark);
    m.box(0, e, 0, 11, e, 0, C.woodDark).box(0, e, 11, 11, e, 11, C.woodDark);
    m.box(0, e, 0, 0, e, 11, C.woodDark).box(11, e, 0, 11, e, 11, C.woodDark);
  }
  return { m };
};
F.chest = () => {
  const m = new VoxelModel(16, 12, 11);
  m.box(0, 0, 0, 15, 7, 10, noisy(0x8a5a32, 0.06));
  m.box(0, 8, 0, 15, 11, 10, noisy(0x9c6b3a, 0.06));
  m.box(0, 7, 0, 15, 7, 10, C.ironDark);
  for (const x of [2, 13]) m.box(x, 0, 0, x, 11, 10, C.ironDark);
  m.box(7, 5, 0, 8, 8, 0, C.gold);
  return { m };
};
F.bed = () => {
  const m = new VoxelModel(16, 12, 32);
  m.box(0, 0, 0, 15, 5, 31, C.woodDark);
  m.box(1, 6, 1, 14, 7, 30, C.white);
  m.box(1, 8, 9, 14, 8, 30, 0x9b2c2c);
  m.box(2, 8, 2, 13, 10, 7, 0xf0ead8);
  m.box(0, 6, 0, 15, 11, 0, C.wood);
  return { m };
};
F.rug = () => {
  const m = new VoxelModel(32, 1, 48);
  m.box(0, 0, 0, 31, 0, 47, (x, y, z) => {
    const b = x < 2 || z < 2 || x > 29 || z > 45;
    const d = (Math.abs(x - 15.5) + Math.abs(z - 23.5)) % 8 < 2;
    return b ? 0xd8b04a : d ? 0x2a3a6a : 0x8e2a2a;
  });
  return { m };
};
F.anvil = () => {
  const m = new VoxelModel(16, 12, 10);
  m.box(4, 0, 1, 11, 2, 8, C.ironDark);
  m.box(6, 3, 3, 9, 6, 6, C.iron);
  m.box(1, 7, 2, 14, 10, 7, C.iron);
  m.box(0, 9, 3, 0, 10, 6, C.iron);
  m.box(1, 11, 2, 14, 11, 7, 0x7a7f88);
  return { m };
};
F.workbench = () => {
  const m = new VoxelModel(32, 16, 16);
  m.box(0, 12, 0, 31, 13, 15, noisy(C.plank, 0.06));
  for (const [x, z] of [[1, 1], [29, 1], [1, 13], [29, 13]]) m.box(x, 0, z, x + 1, 11, z + 1, C.woodDark);
  m.box(2, 4, 2, 29, 4, 13, C.woodDark);
  // tools
  m.box(4, 14, 4, 12, 14, 6, 0xc8d0d8);
  m.box(13, 14, 4, 16, 14, 6, C.woodDark);
  m.box(20, 14, 9, 21, 14, 14, C.woodDark);
  m.box(19, 14, 8, 22, 15, 9, C.iron);
  m.box(24, 14, 3, 28, 16, 7, 0xb33a32);
  return { m };
};
F.toolbox = () => {
  const m = new VoxelModel(12, 8, 7);
  m.box(0, 0, 0, 11, 5, 6, 0xb33a32);
  m.box(0, 5, 0, 11, 5, 6, 0x8a2a24);
  m.box(4, 6, 3, 7, 7, 3, C.ironDark);
  m.box(4, 7, 2, 7, 7, 4, C.ironDark);
  m.box(5, 3, 0, 6, 4, 0, C.gold);
  return { m };
};
F.anchor = () => {
  const m = new VoxelModel(16, 20, 4);
  m.box(7, 2, 1, 8, 17, 2, C.ironDark);
  m.box(4, 15, 1, 11, 15, 2, C.ironDark);
  m.box(6, 18, 1, 9, 19, 2, C.ironDark);
  m.box(2, 2, 1, 13, 3, 2, C.ironDark);
  m.box(1, 3, 1, 2, 6, 2, C.ironDark);
  m.box(13, 3, 1, 14, 6, 2, C.ironDark);
  m.box(0, 6, 1, 1, 7, 2, C.iron);
  m.box(14, 6, 1, 15, 7, 2, C.iron);
  return { m };
};
F.rope = () => {
  const m = new VoxelModel(12, 5, 12);
  for (let y = 0; y < 5; y++) m.cylY(6, 6, 5.6 - y * 0.4, y, y, (x, yy, z) => (Math.hypot(x - 6, z - 6) < 2.5 ? 0 : (x + z + yy) % 2 ? C.rope : 0xa8844a));
  return { m };
};
F.fishbasket = () => {
  const m = new VoxelModel(14, 8, 10);
  m.box(0, 0, 0, 13, 5, 9, (x, y, z) => ((x + y) % 2 ? 0xb08a4a : 0x8a6a3a));
  m.clear(1, 2, 1, 12, 5, 8);
  m.box(1, 2, 1, 12, 3, 8, 0x8a6a3a);
  m.box(2, 4, 2, 9, 5, 4, 0x8fa8b8);
  m.box(4, 4, 5, 11, 5, 7, 0x9ab0c0);
  m.box(10, 5, 2, 11, 6, 3, 0x6f8898);
  return { m };
};
F.sack = () => {
  const m = new VoxelModel(10, 12, 9);
  for (let y = 0; y < 10; y++) m.box(1 - (y < 6 ? 1 : 0), y, 1 - (y < 6 ? 1 : 0), 8 + (y < 6 ? 1 : 0), y, 7 + (y < 6 ? 1 : 0), noisy(0xc8ad7a, 0.08));
  m.box(3, 10, 3, 6, 10, 5, 0x8a6a3a);
  m.box(4, 11, 3, 5, 11, 5, 0xc8ad7a);
  return { m };
};
F.scale = () => {
  const m = new VoxelModel(14, 12, 6);
  m.box(5, 0, 1, 8, 1, 4, C.goldDark);
  m.box(6, 2, 2, 7, 9, 3, C.gold);
  m.box(1, 9, 2, 12, 9, 3, C.gold);
  m.box(0, 5, 1, 3, 5, 4, C.gold);
  m.box(10, 5, 1, 13, 5, 4, C.gold);
  m.box(1, 6, 2, 1, 8, 3, C.goldDark);
  m.box(12, 6, 2, 12, 8, 3, C.goldDark);
  return { m };
};
F.globe = () => {
  const m = new VoxelModel(10, 16, 10);
  m.box(3, 0, 3, 6, 1, 6, C.woodDark);
  m.box(4, 2, 4, 5, 5, 5, C.gold);
  m.sphere(5, 10, 5, 4.4, (x, y, z) => (hash3(Math.floor(x / 2), Math.floor(y / 2), Math.floor(z / 2), 9) > 0.55 ? 0x5f9e3a : 0x3b6fb0));
  return { m };
};
F.bottle_rack = () => {
  const m = new VoxelModel(16, 16, 6);
  m.box(0, 0, 0, 15, 15, 5, C.woodDark);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const x = 1 + c * 4, y = 1 + r * 5;
    m.box(x, y, 1, x + 2, y + 3, 5, 0x2a1a10);
    m.box(x, y + 1, 4, x + 2, y + 2, 5, [0x3a6a3a, 0x6a2a3a, 0x8a6a2a][(r + c) % 3]);
  }
  return { m };
};

// ------------------------------------------------------------ wall decor (face +z)
const frame = (m: VoxelModel, w: number, h: number) => {
  m.box(0, 0, 0, w - 1, h - 1, 0, 0x7a4e2c);
  m.box(0, 0, 1, w - 1, 0, 1, C.woodLight).box(0, h - 1, 1, w - 1, h - 1, 1, C.woodLight);
  m.box(0, 0, 1, 0, h - 1, 1, C.woodLight).box(w - 1, 0, 1, w - 1, h - 1, 1, C.woodLight);
};
F.picture_fish = () => {
  const m = new VoxelModel(20, 14, 2);
  frame(m, 20, 14);
  m.box(1, 1, 1, 18, 12, 1, 0xe8e0c8);
  m.pattern(
    [
      '..................',
      '..................',
      '.......KKKK.......',
      '....KKKKKKKKK..K..',
      '..KKKKKWKKKKKKKK..',
      '.KKKKKKKKKKKKKKK..',
      '..KKKKKKKKKKKKKK..',
      '....KKKKKKKKK..K..',
      '.......KKKK.......',
      '..................',
    ],
    { K: 0x1e1e22, W: 0xf3efe6 },
    (px, py) => [px + 1, py + 2, 1],
  );
  return { m, pivot: [10, 0, 0] };
};
F.picture_ship = () => {
  const m = new VoxelModel(18, 16, 2);
  frame(m, 18, 16);
  m.box(1, 1, 1, 16, 14, 1, (x, y) => (y < 5 ? 0x3b6fb0 : 0x9fc8e8));
  m.pattern(
    ['.......R........', '.......W........', '.....WWWWW......', '....WWWWWWW.....', '....WWWWWWWW....', '.......B........', '..BBBBBBBBBBBB..', '...BBBBBBBBBB...'],
    { R: C.red, W: C.white, B: 0x5a3a22 },
    (px, py) => [px + 1, py + 3, 1],
  );
  return { m, pivot: [9, 0, 0] };
};
F.picture_map = () => {
  const m = new VoxelModel(22, 16, 2);
  frame(m, 22, 16);
  m.box(1, 1, 1, 20, 14, 1, (x, y) => (hash3(Math.floor(x / 3), Math.floor(y / 3), 0, 3) > 0.5 ? 0xd9c79a : 0x6f9e5a));
  m.box(14, 9, 1, 15, 10, 1, C.red);
  return { m, pivot: [11, 0, 0] };
};
F.banner_skull = () => {
  const m = new VoxelModel(18, 26, 2);
  m.box(0, 25, 0, 17, 25, 1, C.woodDark);
  m.box(1, 0, 0, 16, 24, 0, (x, y) => (y < 2 && (x % 4 === 1 || x % 4 === 2) ? 0 : 0x18181c));
  m.pattern(
    ['...WWWWWWWW...', '..WWWWWWWWWW..', '..WWWWWWWWWW..', '..WK..WW..KW..', '..W....W...W..', '..WK..WW..KW..', '..WWWW..WWWW..', '...WWWWWWWW...', '....W.WW.W....', '....WWWWWW....', '.....W.W.W....'],
    { W: 0xece8e0, K: 0x18181c },
    (px, py) => [px + 2, py + 9, 1],
  );
  m.pattern(['W............W', '.WW........WW.', '...WW....WW...', '.....WWWW.....', '...WW....WW...', '.WW........WW.'], { W: 0xece8e0 }, (px, py) => [px + 2, py + 2, 1]);
  return { m, pivot: [9, 26, 0] };
};
F.banner_guild = () => {
  const m = new VoxelModel(14, 24, 2);
  m.box(0, 23, 0, 13, 23, 1, C.goldDark);
  m.box(1, 2, 0, 12, 22, 0, 0x2a4a8a);
  m.box(3, 0, 0, 10, 1, 0, 0x2a4a8a);
  m.box(5, 0, 0, 8, 0, 0, 0);
  m.pattern(['..YY..', '.YYYY.', 'YYYYYY', '.YYYY.', '..YY..', '..YY..', '.YYYY.'], { Y: C.gold }, (px, py) => [px + 4, py + 9, 1]);
  return { m, pivot: [7, 24, 0] };
};
F.sign_shop = () => {
  const m = new VoxelModel(20, 14, 2);
  m.box(0, 13, 0, 19, 13, 1, C.ironDark);
  m.box(3, 11, 0, 3, 12, 0, C.ironDark).box(16, 11, 0, 16, 12, 0, C.ironDark);
  m.box(1, 0, 0, 18, 10, 1, C.wood);
  m.box(2, 1, 1, 17, 9, 1, 0x7a4e2c);
  m.pattern(['...KK.....', '..KYYK....', '.KYYYYK...', 'KYYYYYYK..', '.KYYYYK...', '..KKKK....'], { K: 0x3a2412, Y: C.gold }, (px, py) => [px + 6, py + 2, 1]);
  return { m, pivot: [10, 14, 0] };
};
F.weapon_rack = () => {
  const m = new VoxelModel(18, 22, 4);
  m.box(0, 2, 0, 17, 3, 1, C.woodDark).box(0, 16, 0, 17, 17, 1, C.woodDark);
  for (const x of [3, 8, 13]) {
    m.box(x, 4, 2, x + 1, 19, 2, C.steel);
    m.box(x - 1, 6, 2, x + 2, 6, 3, C.gold);
    m.box(x, 1, 2, x + 1, 5, 2, C.woodDark);
  }
  return { m, pivot: [9, 0, 0] };
};

// ------------------------------------------------------------ food & loot
F.bread = () => {
  const m = new VoxelModel(10, 5, 5);
  m.box(0, 0, 0, 9, 2, 4, 0xb8742e);
  m.box(1, 3, 1, 8, 3, 3, 0xc98a3e);
  for (const x of [2, 5, 8]) m.set(x, 3, 2, 0xe8c07a);
  return { m };
};
F.cake = () => {
  const m = new VoxelModel(12, 8, 12);
  m.cylY(6, 6, 5.6, 0, 4, (x, y) => (y === 2 ? 0xd85a8a : 0xf3d9a0));
  m.cylY(6, 6, 5.6, 5, 5, C.white);
  for (const [x, z] of [[3, 3], [8, 4], [5, 8], [9, 9]]) m.box(x, 6, z, x, 6, z, C.red);
  return { m };
};
F.apple = () => {
  const m = new VoxelModel(8, 9, 8);
  m.sphere(4, 4, 4, 3.6, (x, y) => (y > 5 ? 0xe85a4a : 0xc8302a));
  m.box(4, 7, 4, 4, 8, 4, C.woodDark);
  m.box(5, 8, 4, 6, 8, 4, 0x4f9334);
  return { m };
};
F.potion = () => {
  const m = new VoxelModel(8, 12, 8);
  m.sphere(4, 3.5, 4, 3.5, 0xe0304a | EMISSIVE);
  m.box(3, 6, 3, 4, 8, 4, 0xbfe3f2);
  m.box(3, 9, 3, 4, 10, 4, C.woodLight);
  return { m };
};
F.coin = () => {
  const m = new VoxelModel(8, 8, 2);
  m.box(0, 0, 0, 7, 7, 1, (x, y) => (Math.hypot(x - 3.5, y - 3.5) > 3.9 ? 0 : Math.hypot(x - 3.5, y - 3.5) > 2.9 ? C.goldDark : C.gold));
  m.box(3, 2, 1, 4, 5, 1, 0xfff0a0);
  return { m, pivot: [4, 4, 1] };
};
F.gel = () => {
  const m = new VoxelModel(8, 6, 8);
  m.sphere(4, 2.5, 4, 3.6, 0x8fd84a);
  m.box(2, 3, 2, 3, 4, 3, 0xd8ffb0);
  return { m };
};
F.ammo = () => {
  const m = new VoxelModel(14, 9, 10);
  m.box(0, 0, 0, 13, 6, 9, 0xc8302a);
  m.box(0, 6, 0, 13, 6, 9, 0x9a2420);
  m.box(1, 7, 1, 12, 8, 8, C.gold);
  m.pattern(['YY.Y.Y.YY.Y', 'Y..Y.Y.Y.YY', 'Y.YY.Y.Y..Y', 'YY..Y..Y..Y'], { Y: 0xf3d23a }, (px, py) => [px + 1, py + 1, 0]);
  return { m };
};
F.ore_chunk = () => {
  const m = new VoxelModel(8, 7, 8);
  m.sphere(4, 3, 4, 3.4, (x, y, z) => (hash3(x, y, z, 2) > 0.6 ? 0xd3a07a : 0x7a7a7d));
  return { m };
};

// ------------------------------------------------------------ cache
const geoCache = new Map<string, THREE.BufferGeometry>();
const modelCache = new Map<string, VoxelModel>();

export function hasModel(id: string) {
  return id.replace('@lod', '') in F;
}
export function getVoxelModel(id: string): VoxelModel {
  let m = modelCache.get(id);
  if (!m) {
    m = F[id]().m;
    modelCache.set(id, m);
  }
  return m;
}
export function getModelGeometry(id: string, scale = 1 / 16): THREE.BufferGeometry {
  const key = id + '@' + scale;
  let g = geoCache.get(key);
  if (!g && id.endsWith('@lod')) {
    // distant LOD: 4× coarser voxels (0.5 m for 1/8 models), greedy meshed
    const f = F[id.slice(0, -4)]();
    const sc = (f.scale ?? scale) * 4;
    const pv = f.pivot ?? [f.m.sx / 2, 0, f.m.sz / 2];
    g = buildGreedy(downsample(f.m, 4), sc, [pv[0] / 4, pv[1] / 4, pv[2] / 4]);
    geoCache.set(key, g);
  }
  if (!g) {
    const f = F[id]();
    g = f.greedy ? buildGreedy(f.m, f.scale ?? scale, f.pivot) : f.m.build(f.scale ?? scale, f.pivot);
    geoCache.set(key, g);
  }
  return g;
}
export function registerModel(id: string, f: Factory) {
  F[id] = f;
}
