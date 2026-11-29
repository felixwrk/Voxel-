import { B } from './blocks';

// ---------------------------------------------------------------------------
// The harbour town "Brisenhafen" around the world origin.
// +X = east (harbour/sea), -Z = north (mountains), +Z = south (desert), -X = west (forest)
// ---------------------------------------------------------------------------

export const GY = 26; // ground surface block
export const F0 = 27; // first air layer (feet level)
export const TOWN_R = 58;

export interface PropPlacement { type: string; x: number; y: number; z: number; rot: number; light?: number; anim?: 'banner' | 'spin' }
export interface NpcSpawn { id: string; x: number; y: number; z: number; rot: number; wander?: number }
export interface TownData {
  blocks: Map<number, number>;
  props: PropPlacement[];
  npcs: NpcSpawn[];
  oozeSpawns: [number, number][];
  lights: { x: number; y: number; z: number; r: number }[];
  landmarks: Record<string, [number, number, number]>;
}

export const tkey = (x: number, y: number, z: number) => (x + 4096) * 1048576 + (z + 4096) * 128 + y;
export const tkeyDecode = (k: number): [number, number, number] => {
  const y = k % 128;
  const rest = (k - y) / 128;
  const z = (rest % 8192) - 4096;
  const x = Math.floor(rest / 8192) - 4096;
  return [x, y, z];
};

type Side = 'n' | 's' | 'e' | 'w';
interface HouseOpts {
  x0: number; z0: number; x1: number; z1: number; h: number;
  wall: B; band?: B; beams?: boolean; floor: B; roof: B; ceiling?: B;
  door: { side: Side; at: number; w: number };
  windows: { side: Side; at: number; w?: number; y?: number; hgt?: number }[];
  ridge: 'x' | 'z';
}

class Builder {
  blocks = new Map<number, number>();
  props: PropPlacement[] = [];
  npcs: NpcSpawn[] = [];
  lights: { x: number; y: number; z: number; r: number }[] = [];
  set(x: number, y: number, z: number, id: B) {
    this.blocks.set(tkey(x, y, z), id);
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: B) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, id);
  }
  prop(type: string, x: number, y: number, z: number, rot = 0, light?: number, anim?: PropPlacement['anim']) {
    this.props.push({ type, x, y, z, rot, light, anim });
    if (light) this.lights.push({ x, y: y + 0.4, z, r: light });
  }
  /** wall cell coordinates for side/offset */
  wallCell(o: HouseOpts, side: Side, at: number): [number, number] {
    if (side === 'n') return [at, o.z0];
    if (side === 's') return [at, o.z1];
    if (side === 'w') return [o.x0, at];
    return [o.x1, at];
  }
  house(o: HouseOpts) {
    const top = F0 + o.h - 1;
    // floor
    this.fill(o.x0, GY, o.z0, o.x1, GY, o.z1, o.floor);
    this.fill(o.x0, GY - 1, o.z0, o.x1, GY - 1, o.z1, B.COBBLE);
    // clear interior
    this.fill(o.x0 + 1, F0, o.z0 + 1, o.x1 - 1, top, o.z1 - 1, B.AIR);
    // walls
    for (let y = F0; y <= top; y++) {
      const mat = o.band && y === top - 1 ? o.band : o.wall;
      for (let x = o.x0; x <= o.x1; x++) {
        this.set(x, y, o.z0, mat);
        this.set(x, y, o.z1, mat);
      }
      for (let z = o.z0; z <= o.z1; z++) {
        this.set(o.x0, y, z, mat);
        this.set(o.x1, y, z, mat);
      }
    }
    // timber framing
    for (let y = F0; y <= top; y++) for (const [x, z] of [[o.x0, o.z0], [o.x1, o.z0], [o.x0, o.z1], [o.x1, o.z1]]) this.set(x, y, z, B.BEAM);
    if (o.beams) {
      for (let x = o.x0; x <= o.x1; x++) { this.set(x, top, o.z0, B.BEAM); this.set(x, top, o.z1, B.BEAM); this.set(x, F0, o.z0, B.BEAM); this.set(x, F0, o.z1, B.BEAM); }
      for (let z = o.z0; z <= o.z1; z++) { this.set(o.x0, top, z, B.BEAM); this.set(o.x1, top, z, B.BEAM); this.set(o.x0, F0, z, B.BEAM); this.set(o.x1, F0, z, B.BEAM); }
      for (let x = o.x0 + 4; x < o.x1; x += 4) for (let y = F0; y <= top; y++) { this.set(x, y, o.z0, B.BEAM); this.set(x, y, o.z1, B.BEAM); }
      for (let z = o.z0 + 4; z < o.z1; z += 4) for (let y = F0; y <= top; y++) { this.set(o.x0, y, z, B.BEAM); this.set(o.x1, y, z, B.BEAM); }
    }
    // ceiling
    this.fill(o.x0, top + 1, o.z0, o.x1, top + 1, o.z1, o.ceiling ?? B.BEAM);
    // gable roof
    if (o.ridge === 'x') {
      for (let k = 0; ; k++) {
        const za = o.z0 - 1 + k, zb = o.z1 + 1 - k, y = top + 2 + k;
        if (za > zb) break;
        for (let x = o.x0 - 1; x <= o.x1 + 1; x++) { this.set(x, y, za, B.ROOF); this.set(x, y, zb, B.ROOF); }
        if (k > 0) for (let z = za + 1; z < zb; z++) { this.set(o.x0, y, z, o.wall === B.BRICK ? B.BRICK : B.PLASTER); this.set(o.x1, y, z, o.wall === B.BRICK ? B.BRICK : B.PLASTER); }
        if (zb - za <= 1) break;
      }
    } else {
      for (let k = 0; ; k++) {
        const xa = o.x0 - 1 + k, xb = o.x1 + 1 - k, y = top + 2 + k;
        if (xa > xb) break;
        for (let z = o.z0 - 1; z <= o.z1 + 1; z++) { this.set(xa, y, z, B.ROOF); this.set(xb, y, z, B.ROOF); }
        if (k > 0) for (let x = xa + 1; x < xb; x++) { this.set(x, y, o.z0, o.wall === B.BRICK ? B.BRICK : B.PLASTER); this.set(x, y, o.z1, o.wall === B.BRICK ? B.BRICK : B.PLASTER); }
        if (xb - xa <= 1) break;
      }
    }
    // windows
    for (const w of o.windows) {
      const ww = w.w ?? 2, wy = w.y ?? F0 + 1, wh = w.hgt ?? 2;
      for (let i = 0; i < ww; i++) {
        const [x, z] = this.wallCell(o, w.side, w.at + i);
        for (let y = wy; y < wy + wh; y++) this.set(x, y, z, B.GLASS);
      }
    }
    // door
    for (let i = 0; i < o.door.w; i++) {
      const [x, z] = this.wallCell(o, o.door.side, o.door.at + i);
      this.set(x, F0, z, B.AIR);
      this.set(x, F0 + 1, z, B.AIR);
      this.set(x, F0 + 2, z, B.BEAM);
    }
  }
  lanternPost(x: number, z: number) {
    this.set(x, F0, z, B.BEAM);
    this.set(x, F0 + 1, z, B.BEAM);
    this.set(x, F0 + 2, z, B.LANTERN);
  }
  tree(x: number, z: number, h = 5) {
    for (let y = F0; y < F0 + h; y++) this.set(x, y, z, B.LOG);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        for (let dz = -2; dz <= 2; dz++) {
          if (dx * dx + dy * dy * 1.4 + dz * dz > 6.5) continue;
          const k = tkey(x + dx, F0 + h + dy, z + dz);
          if (!this.blocks.has(k)) this.blocks.set(k, B.LEAVES);
        }
  }
}

export function buildTown(): TownData {
  const t = new Builder();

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
  for (const y of [F0 + 4, F0 + 8]) { t.set(-17, y, 9, B.GLASS); t.set(-12, y, 10, B.GLASS); }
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
    for (let y = 14; y <= GY; y++) t.set(55, y, z, B.COBBLE);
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
  for (let x = 56; x <= 82; x++) for (let z = -2; z <= 2; z++) t.set(x, 25, z, B.PLANKS);
  for (let x = 56; x <= 82; x += 4) for (const z of [-2, 2]) { for (let y = 14; y <= 24; y++) t.set(x, y, z, B.BEAM); t.set(x, 26, z, B.BEAM); }
  t.set(82, 27, -2, B.LANTERN); t.set(82, 27, 2, B.LANTERN); t.set(68, 27, 2, B.LANTERN);
  t.prop('rope', 60, 26, 1.4, 0);
  t.prop('barrel', 78, 26, -1.3, 0);
  t.prop('crate_small', 77, 26, -1.5, 0.3);
  t.prop('fishbasket', 64, 26, -1.3, 1.1);
  // small sail boat
  for (let x = 66; x <= 74; x++) {
    const w = x === 66 || x === 74 ? 0 : 1;
    for (let z = 5 - w; z <= 5 + w; z++) t.set(x, 24, z, B.PLANKS);
    t.set(x, 25, 5 - w, B.BEAM);
    t.set(x, 25, 5 + w, B.BEAM);
  }
  for (let y = 25; y <= 32; y++) t.set(70, y, 5, B.LOG);
  t.fill(67, 27, 5, 69, 31, 5, B.PLASTER);
  t.fill(71, 28, 5, 72, 31, 5, B.PLASTER);
  t.npcs.push({ id: 'kira', x: 63.5, y: 26, z: 0.5, rot: -Math.PI / 2 });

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

  return {
    blocks: t.blocks,
    props: t.props,
    npcs: t.npcs,
    oozeSpawns,
    lights: t.lights,
    landmarks: {
      shopInterior: [12.5, F0, -9.5],
      shrine: [0, F0, SZ],
      pier: [70, 26, 0],
      plaza: [0, F0, 6],
      workshop: [12.5, F0, 4],
      repairSite: [21, F0 + 1, 10.5],
    },
  };
}
