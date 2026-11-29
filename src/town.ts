import { B } from './blocks';
import { WB, HouseOpts } from './wb';

// ---------------------------------------------------------------------------
// The harbour town "Brisenhafen" (start area). Layout in 1 m cells, built
// with fine 0.125 m mini-voxel detail by the WB builder.
// +X = east (harbour), -X = west (path to the forest, ruins and dungeons)
// ---------------------------------------------------------------------------

export const GY = 7; // ground cell (top surface at y = 8)
export const F0 = 8; // floor level
export const TOWN_R = 58;

export function buildTown(t: WB) {

  // ---------------- roads & plaza
  for (let x = -56; x <= 54; x++) for (let z = -2; z <= 2; z++) t.set(x, GY, z, (x + z) % 7 === 0 ? B.GRAVEL : B.COBBLE);
  for (let z = -56; z <= 56; z++) for (let x = -2; x <= 2; x++) t.set(x, GY, z, (x * 3 + z) % 7 === 0 ? B.GRAVEL : B.COBBLE);
  for (let x = -10; x <= 10; x++)
    for (let z = -10; z <= 10; z++) {
      const d = Math.hypot(x, z);
      if (d <= 9.5) t.set(x, GY, z, (Math.floor(d) % 3 === 0 ? B.COBBLE : B.FLOOR));
    }
  // sidewalks to doors
  t.fill(14, GY, -5, 17, GY, -3, B.COBBLE);
  t.fill(-13, GY, -5, -10, GY, -3, B.COBBLE);
  t.fill(42, GY, -4, 45, GY, -3, B.COBBLE);
  // well
  t.fill(-1, F0, -1, 1, F0, 1, B.COBBLE);
  t.set(0, F0, 0, B.WATER);
  t.set(0, GY, 0, B.WATER);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { t.set(x, F0 + 1, z, B.BEAM); t.set(x, F0 + 2, z, B.BEAM); }
  t.fill(-2, F0 + 3, -1, 2, F0 + 3, 1, B.ROOF);
  t.fill(-1, F0 + 4, 0, 1, F0 + 4, 0, B.ROOF);

  // lantern posts along roads
  for (let x = -50; x <= 50; x += 10) if (Math.abs(x) > 11) { t.lanternPost(x, -3); t.lanternPost(x + 5, 3); }
  for (let z = -50; z <= 50; z += 10) if (Math.abs(z) > 11 && z < 22) { t.lanternPost(-3, z); t.lanternPost(3, z + 5); }
  for (const [x, z] of [[-7, -7], [7, 7], [7, -7], [-7, 7]]) t.lanternPost(x, z);

  // ---------------- market stalls on the plaza
  const stall = (x0: number, z0: number, cloth: B) => {
    for (const [x, z] of [[x0, z0], [x0 + 3, z0], [x0, z0 + 2], [x0 + 3, z0 + 2]]) for (let y = F0; y < F0 + 3; y++) t.set(x, y, z, B.BEAM);
    t.fill(x0 - 1, F0 + 3, z0 - 1, x0 + 4, F0 + 3, z0 + 3, cloth);
    t.fill(x0 + 1, F0, z0 + 2, x0 + 2, F0, z0 + 2, B.PLANKS);
  };
  stall(-6, 3, B.CLOTH);
  stall(3, 3, B.HAY);
  t.prop('fishbasket', -4.5, F0 + 1, 5.5, 0);
  t.prop('crate_small', -5.4, F0, 4.2, 0.3);
  t.prop('sack', 5, F0 + 1, 5.5, 0);
  t.prop('jar_set', 4.4, F0 + 1, 5.5, 0);
  t.prop('barrel', 7.5, F0, 2.5, 0);

  // ======================================================== GUSTAV'S SHOP
  const shop: HouseOpts = {
    x0: 6, z0: -19, x1: 19, z1: -6, h: 6, wall: B.BRICK, band: B.PLASTER, floor: B.PLANKS, roof: B.ROOF, ridge: 'x',
    door: { side: 's', at: 15, w: 2 },
    windows: [
      { side: 's', at: 8, w: 2 }, { side: 's', at: 11, w: 2 },
      { side: 'w', at: -10, w: 2 }, { side: 'w', at: -14, w: 2 },
      { side: 'e', at: -13, w: 2 },
      { side: 'n', at: 9, w: 1, y: F0 + 4, hgt: 1 }, { side: 'n', at: 16, w: 1, y: F0 + 4, hgt: 1 },
      { side: 's', at: 9, w: 1, y: F0 + 4, hgt: 1 }, { side: 's', at: 12, w: 1, y: F0 + 4, hgt: 1 },
    ],
  };
  t.house(shop);
  // ceiling beams visible
  for (let x = 7; x <= 18; x += 3) t.fill(x, F0 + 5, -18, x, F0 + 5, -7, B.BEAM);
  // main counter (L-shaped) + window counter
  for (let x = 9; x <= 17; x++) t.set(x, F0, -15, B.COUNTER);
  t.set(9, F0, -16, B.COUNTER);
  for (let z = -14; z <= -8; z++) t.set(7, F0, z, B.COUNTER);
  // goods on counters
  t.prop('lantern_table', 10.5, F0 + 1, -14.6, 0, 8);
  t.prop('plates', 12, F0 + 1, -14.6, 0);
  t.prop('scale', 16.1, F0 + 1, -14.5, 0);
  t.prop('cake', 14.9, F0 + 1, -14.6, 0);
  t.prop('bread', 16.8, F0 + 1, -14.6, 0.4);
  t.prop('pot', 9.5, F0 + 1, -15.8, 0);
  t.prop('ship', 7.5, F0 + 1, -11.5, Math.PI / 2);
  t.prop('lantern_table', 7.5, F0 + 1, -9.0, 0, 8);
  t.prop('bread', 7.6, F0 + 1, -13.5, 1.2);
  t.prop('apple', 7.4, F0 + 1, -8.0, 0);
  t.prop('apple', 7.7, F0 + 1, -8.35, 0);
  t.prop('jar_set', 7.5, F0 + 1, -14.2, Math.PI / 2);
  // shelves along the back wall
  for (let x = 8.5; x <= 17.5; x += 1.0) t.prop('shelf', x, F0, -17.76, 0);
  t.prop('bottle_rack', 18.62, F0 + 1, -10.5, -Math.PI / 2);
  t.prop('weapon_rack', 18.7, F0 + 1, -16.5, -Math.PI / 2);
  // barrels & crates
  t.set(18, F0, -7, B.BARREL);
  t.set(17, F0, -7, B.BARREL);
  t.set(18, F0, -8, B.CRATE);
  t.prop('crate_small', 18.2, F0 + 1, -8, 0.2);
  t.prop('sack', 16.5, F0, -8, 0.5);
  t.prop('chest', 8, F0, -17.6, 0);
  t.prop('rug', 13, F0 + 0.01, -11, 0);
  t.prop('globe', 18.3, F0, -14.5, 0);
  // wall decor
  t.prop('banner_skull', 13, F0 + 5, -16.2, 0, undefined, 'banner');
  t.prop('banner_guild', 7.12, F0 + 4.6, -11.9, Math.PI / 2, undefined, 'banner');
  t.prop('picture_fish', 10.5, F0 + 3.0, -17.92, 0);
  t.prop('picture_ship', 15.5, F0 + 3.0, -17.92, 0);
  t.prop('picture_map', 18.85, F0 + 2.2, -8.6, -Math.PI / 2);
  t.prop('candle_small', 17.6, F0 + 1, -14.7, 0, 4);
  t.prop('sign_shop', 15.9, F0 + 3.8, -4.85, 0, undefined, 'banner');
  t.npcs.push({ id: 'gustav', x: 13.5, y: F0, z: -16.8, rot: 0 });

  // ======================================================== TAVERN
  const tav: HouseOpts = {
    x0: -22, z0: -20, x1: -7, z1: -6, h: 5, wall: B.PLASTER, beams: true, floor: B.PLANKS, roof: B.ROOF, ridge: 'x',
    door: { side: 's', at: -12, w: 2 },
    windows: [{ side: 's', at: -20, w: 2 }, { side: 's', at: -17, w: 2 }, { side: 's', at: -9, w: 2 }, { side: 'w', at: -16, w: 2 }, { side: 'w', at: -11, w: 2 }, { side: 'n', at: -11, w: 2 }],
  };
  t.house(tav);
  for (let x = -20; x <= -15; x++) t.set(x, F0, -16, B.COUNTER);
  t.prop('bottle_rack', -19, F0 + 1, -18.75, 0);
  t.prop('bottle_rack', -16.5, F0 + 1, -18.75, 0);
  t.set(-21, F0, -19, B.BARREL); t.set(-21, F0, -18, B.BARREL); t.set(-21, F0 + 1, -19, B.BARREL);
  t.prop('lantern_table', -17.5, F0 + 1, -15.7, 0, 8);
  t.prop('plates', -19.5, F0 + 1, -15.7, 0);
  // fireplace on the east wall
  t.fill(-8, F0, -15, -8, F0 + 3, -11, B.COBBLE);
  t.fill(-9, F0, -14, -9, F0, -12, B.AIR);
  t.fill(-9, F0 + 2, -15, -9, F0 + 3, -11, B.COBBLE);
  t.fill(-9, F0, -15, -9, F0 + 1, -15, B.COBBLE);
  t.fill(-9, F0, -11, -9, F0 + 1, -11, B.COBBLE);
  t.prop('campfire', -9.5, F0, -12.5, 0, 11);
  for (const [x, z] of [[-17, -10.5], [-12.5, -12]]) {
    t.prop('table', x, F0, z, 0);
    t.prop('candle_small', x, F0 + 0.8, z, 0, 5);
    t.prop('stool', x - 1.1, F0, z, 0);
    t.prop('stool', x + 1.1, F0, z, 0);
    t.prop('chair', x, F0, z + 1.1, Math.PI);
    t.prop('bread', x + 0.3, F0 + 0.8, z + 0.25, 0.5);
    t.prop('plates', x - 0.35, F0 + 0.8, z - 0.2, 0);
  }
  t.prop('rug', -14.5, F0 + 0.01, -12, Math.PI / 2);
  t.prop('picture_ship', -20.92, F0 + 2.5, -13.5, Math.PI / 2);
  t.prop('banner_guild', -14.5, F0 + 4, -18.88, 0, undefined, 'banner');
  t.prop('sign_shop', -11.1, F0 + 3.6, -4.85, 0, undefined, 'banner');
  t.npcs.push({ id: 'marla', x: -17.5, y: F0, z: -18, rot: 0 });

  // ======================================================== WORKSHOP (Bruno)
  t.house({
    x0: 6, z0: 7, x1: 18, z1: 17, h: 5, wall: B.PLANKS, beams: true, floor: B.PLANKS, roof: B.ROOF, ridge: 'z',
    door: { side: 'n', at: 9, w: 4 },
    windows: [{ side: 'e', at: 10, w: 3 }, { side: 'w', at: 10, w: 3 }, { side: 's', at: 10, w: 3 }],
  });
  t.prop('workbench', 12, F0, 15.6, Math.PI);
  t.prop('anvil', 9, F0, 14.5, 0.3);
  t.prop('toolbox', 15.5, F0, 9, 0);
  t.prop('lantern_table', 12.5, F0 + 0.85, 15.4, 0, 8);
  t.fill(16, F0, 13, 17, F0, 16, B.LOG);
  t.fill(17, F0 + 1, 14, 17, F0 + 1, 16, B.LOG);
  t.set(7, F0, 16, B.CRATE); t.set(8, F0, 16, B.CRATE); t.set(7, F0 + 1, 16, B.CRATE);
  t.set(7, F0, 8, B.HAY);
  t.prop('crate_small', 13.5, F0, 9.5, 0.4);
  t.npcs.push({ id: 'bruno', x: 12.5, y: F0, z: 4.5, rot: Math.PI });
  // construction site next to workshop: unfinished wall to "repair"
  t.fill(21, F0, 8, 21, F0 + 1, 14, B.COBBLE);
  t.set(21, F0 + 1, 10, B.AIR); t.set(21, F0 + 1, 11, B.AIR);
  t.set(22, F0, 9, B.CRATE);

  // ======================================================== GUARD TOWER (Erin)
  for (let y = F0; y < F0 + 13; y++)
    for (let x = -17; x <= -12; x++)
      for (let z = 7; z <= 12; z++) {
        const edge = x === -17 || x === -12 || z === 7 || z === 12;
        if (edge) t.set(x, y, z, (y - F0) % 4 === 3 ? B.MOSSY : B.COBBLE);
        else t.set(x, y, z, B.AIR);
      }
  t.fill(-17, GY, 7, -12, GY, 12, B.FLOOR);
  t.fill(-17, F0 + 12, 7, -12, F0 + 12, 12, B.PLANKS);
  for (let x = -18; x <= -11; x++) for (const z of [6, 13]) if ((x + z) % 2) t.set(x, F0 + 13, z, B.COBBLE);
  for (let z = 6; z <= 13; z++) for (const x of [-18, -11]) if ((x + z) % 2) t.set(x, F0 + 13, z, B.COBBLE);
  t.set(-14, F0, 7, B.AIR); t.set(-14, F0 + 1, 7, B.AIR); t.set(-15, F0, 7, B.AIR); t.set(-15, F0 + 1, 7, B.AIR);
  for (const y of [F0 + 4, F0 + 8]) { t.window('x', -17, 9.125, 9.875, y, y + 1, 1); t.window('x', -12, 10.125, 10.875, y, y + 1, 1); }
  t.set(-12, F0 + 13, 12, B.LANTERN);
  t.prop('banner_guild', -14.5, F0 + 6, 6.85, Math.PI, undefined, 'banner');
  t.prop('weapon_rack', -10.9, F0 + 1, 10, Math.PI / 2);
  t.prop('chest', -15, F0, 11.2, Math.PI);
  t.npcs.push({ id: 'erin', x: -9.5, y: F0, z: 5.5, rot: 0.4 });

  // ======================================================== WEATHER SHRINE (Nimbus)
  const SZ = 32;
  for (let x = -6; x <= 6; x++)
    for (let z = SZ - 6; z <= SZ + 6; z++) {
      const d = Math.hypot(x, z - SZ);
      if (d <= 5.8) t.set(x, GY, z, B.FLOOR);
      if (d <= 3.6) t.set(x, F0, z, d < 1.5 ? B.MOSSY : B.FLOOR);
    }
  t.set(0, F0 + 1, SZ, B.CRYSTAL);
  for (const [x, z] of [[-4, SZ - 4], [4, SZ - 4], [-4, SZ + 4], [4, SZ + 4]]) {
    for (let y = F0; y < F0 + 4; y++) t.set(x, y, z, y === F0 + 3 ? B.COBBLE : B.MOSSY);
    t.set(x, F0 + 4, z, B.LANTERN);
  }
  t.npcs.push({ id: 'nimbus', x: 2.5, y: F0 + 1, z: SZ - 1.5, rot: -2.4 });

  // ======================================================== HARBOUR
  // quay wall
  for (let z = -46; z <= 46; z++) {
    for (let y = -5; y <= GY; y++) t.set(55, y, z, B.COBBLE);
    for (let x = 50; x <= 54; x++) t.set(x, GY, z, (x + z) % 5 === 0 ? B.GRAVEL : B.COBBLE);
  }
  t.house({
    x0: 38, z0: -15, x1: 49, z1: -5, h: 5, wall: B.PLASTER, beams: true, floor: B.PLANKS, roof: B.ROOF, ridge: 'z',
    door: { side: 's', at: 43, w: 2 },
    windows: [{ side: 's', at: 40, w: 2 }, { side: 's', at: 46, w: 2 }, { side: 'e', at: -12, w: 2 }, { side: 'e', at: -9, w: 2 }],
  });
  t.prop('table', 43.5, F0, -10.5, 0);
  t.prop('picture_map', 43.5, F0 + 2.2, -13.92, 0);
  t.prop('globe', 43.2, F0 + 0.8, -10.6, 0);
  t.prop('lantern_table', 44.2, F0 + 0.8, -10.3, 0, 8);
  t.prop('anchor', 48.85, F0 + 1, -7.5, -Math.PI / 2);
  t.prop('rope', 40, F0, -13, 0);
  t.prop('fishbasket', 47.5, F0, -13.5, 0.3);
  t.prop('bed', 40, F0, -9.5, Math.PI / 2);
  t.set(48, F0, -14, B.BARREL);
  // pier
  t.box(56, 6.5, -2, 83, 6.75, 3, B.PLANKS);
  for (let x = 56; x <= 82; x++) t.box(x + 0.9375 - 0.0625, 6.625, -2, x + 1, 6.75, 3, B.BEAM);
  for (let x = 56; x <= 82; x += 4) for (const z of [-2, 2]) { t.box(x + 0.25, -5, z + 0.25, x + 0.75, 7.5, z + 0.75, B.BEAM); }
  t.box(56, 7.25, -1.875, 83, 7.375, -1.625, B.BEAM); t.box(56, 7.25, 2.625, 83, 7.375, 2.875, B.BEAM);
  for (const [x, z] of [[82.5, -1.5], [82.5, 2.5], [68.5, 2.5]]) t.prop('lantern', x, 6.75, z, 0, 9, undefined, 0.7);
  t.prop('rope', 60, 6.75, 1.4, 0);
  t.prop('barrel', 78, 6.75, -1.3, 0);
  t.prop('crate_small', 77, 6.75, -1.5, 0.3);
  t.prop('fishbasket', 64, 6.75, -1.3, 1.1);
  // small sail boat
  for (let x = 66; x <= 74; x++) {
    const w = x === 66 || x === 74 ? 0 : 1;
    t.box(x, 4.625, 5 - w, x + 1, 5, 6 + w, B.PLANKS);
    t.box(x, 5, 5 - w, x + 1, 5.625, 5 - w + 0.25, B.BEAM);
    t.box(x, 5, 6 + w - 0.25, x + 1, 5.625, 6 + w, B.BEAM);
  }
  t.box(70.375, 5, 5.375, 70.625, 13, 5.625, B.LOG);
  t.box(67, 7.5, 5.4375 + 0.0625, 70.25, 12.5, 5.625, B.PLASTER);
  t.box(70.75, 8, 5.5, 73, 12.5, 5.625, B.PLASTER);
  t.npcs.push({ id: 'kira', x: 63.5, y: 6.75, z: 0.5, rot: -Math.PI / 2 });

  // ======================================================== HOUSES
  t.house({ x0: 24, z0: -21, x1: 32, z1: -12, h: 4, wall: B.BRICK, floor: B.PLANKS, roof: B.ROOF, ridge: 'x', door: { side: 's', at: 27, w: 2 }, windows: [{ side: 's', at: 25, w: 1 }, { side: 's', at: 30, w: 2 }, { side: 'e', at: -18, w: 2 }] });
  t.house({ x0: -34, z0: 6, x1: -26, z1: 15, h: 4, wall: B.PLASTER, beams: true, floor: B.PLANKS, roof: B.ROOF, ridge: 'z', door: { side: 'n', at: -31, w: 2 }, windows: [{ side: 'n', at: -28, w: 1 }, { side: 'w', at: 9, w: 2 }, { side: 's', at: -31, w: 2 }] });
  t.house({ x0: 24, z0: 12, x1: 32, z1: 21, h: 4, wall: B.PLASTER, beams: true, floor: B.PLANKS, roof: B.ROOF, ridge: 'x', door: { side: 'n', at: 27, w: 2 }, windows: [{ side: 'n', at: 30, w: 1 }, { side: 'e', at: 15, w: 2 }] });
  t.house({ x0: -37, z0: -19, x1: -28, z1: -10, h: 4, wall: B.BRICK, floor: B.PLANKS, roof: B.ROOF, ridge: 'z', door: { side: 's', at: -33, w: 2 }, windows: [{ side: 's', at: -30, w: 1 }, { side: 'w', at: -16, w: 2 }] });
  t.house({ x0: 24, z0: 28, x1: 33, z1: 36, h: 4, wall: B.DARK_BRICK, floor: B.PLANKS, roof: B.ROOF, ridge: 'x', door: { side: 'n', at: 28, w: 2 }, windows: [{ side: 'n', at: 25, w: 2 }, { side: 'w', at: 31, w: 2 }] });
  for (const [x, z, r] of [[26, -18.5, 0], [-29, 12, Math.PI], [26, 18.5, 0], [-35, -17, 0], [26, 33.5, 0]] as const) {
    t.prop('bed', x, F0, z, r);
    t.prop('table', x + 4, F0, z - (r ? -1 : 1) * 0.5, 0);
    t.prop('candle_small', x + 4, F0 + 0.8, z - (r ? -1 : 1) * 0.5, 0, 5);
    t.prop('chair', x + 4, F0, z + (r ? -1 : 1) * 0.6, r);
    t.prop('chest', x + 1.5, F0, z - (r ? -1 : 1) * 2.2, r);
  }

  // ======================================================== TOWN WALL
  for (let x = -60; x <= 60; x++)
    for (let z = -60; z <= 60; z++) {
      const d = Math.hypot(x, z);
      if (d < 56 || d >= 57.6) continue;
      if (x > 49) continue;
      if (Math.abs(x) <= 3 || Math.abs(z) <= 3) continue;
      for (let y = F0; y < F0 + 4; y++) t.set(x, y, z, y === F0 + 3 && (x + z) % 2 ? B.AIR : (y === F0 ? B.MOSSY : B.COBBLE));
    }
  for (const [x, z] of [[-57, -4], [-57, 4], [-4, -57], [4, -57], [-4, 57], [4, 57]]) t.lanternPost(x, z);

  // decorative trees & flowers inside the walls
  for (const [x, z] of [[-42, 28], [38, 40], [-44, -34], [36, -36], [-20, 40], [16, -40], [-48, 0 + 12], [20, 46]]) t.tree(x, z, 5 + ((x + z) & 1));
  for (const [x, z] of [[-6, -12], [6, 12], [-5, 14], [20, -4], [-24, 4], [34, 4]]) t.set(x, F0, z, B.FLOWERPOT);
  t.prop('bench', -5, F0, -8.6, 0);
  t.prop('bench', 5, F0, 8.6, Math.PI);

  const oozeSpawns: [number, number][] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = 14 + (i % 5) * 8;
    oozeSpawns.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]);
  }

  t.finishCounters();
  return {
    oozeSpawns,
    landmarks: {
      shopInterior: [12.5, F0, -9.5] as [number, number, number],
      shrine: [0, F0, SZ] as [number, number, number],
      pier: [70, 7, 0] as [number, number, number],
      plaza: [0, F0, 6] as [number, number, number],
      tavern: [-14, F0, -9] as [number, number, number],
      westGate: [-57, F0, 0] as [number, number, number],
    },
  };
}
