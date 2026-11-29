import { B } from './blocks';
import { Simplex, hash2, smoothstep, lerp, clamp } from './noise';
import { WB, VS, m2v, Brush, PropInst, LightDef, Collider, NpcDef } from './wb';
import { buildTown } from './town';

// ===========================================================================
// THE HAND-MADE STORY WORLD (static, no terrain editing)
//   Brisenhafen (harbour town) → path, bridge & dark forest → ruins →
//   Catacombs (level 1) → Crystal vault (level 2) → Arena of the Guardian
// Everything is made of 0.125 m mini-voxels (8 per metre).
// ===========================================================================

export { VS };
export const CH = 64;                 // chunk edge in mini-voxels (8 m)
export const ZONE = 4;                // chunks per zone edge (32 m)
export const WX0 = -256, WX1 = 128;   // world bounds in metres
export const WZ0 = -112, WZ1 = 112;
export const WY0 = -40, WY1 = 40;
export const SEA_Y = 5;
export const GROUND = 8;

export interface MonsterDef { kind: 'slime' | 'crystal' | 'skeleton' | 'boss'; x: number; y: number; z: number; area: string }
export interface ChestDef { id: string; x: number; y: number; z: number; rot: number; loot: [string, number][] }
export interface DoorDef { id: string; x: number; y: number; z: number; w: number; h: number; axis: 'x' | 'z'; key: string; label: string }
export interface Area { id: string; name: string; box: [number, number, number, number, number, number]; fog: number; fogNear: number; fogFar: number; amb: number; under: boolean }
export interface Room { x0: number; z0: number; x1: number; z1: number; y: number; level: number }

export interface WorldDef {
  brushes: Brush[];
  index: Map<number, Int32Array>; // chunk key -> brush indices
  props: PropInst[];
  lights: LightDef[];
  colliders: Collider[];
  npcs: NpcDef[];
  monsters: MonsterDef[];
  chests: ChestDef[];
  doors: DoorDef[];
  rooms: Room[];
  areas: Area[];
  landmarks: Record<string, [number, number, number]>;
  path: [number, number][];
}

export const ckey = (cx: number, cy: number, cz: number) => ((cx + 512) * 1024 + (cz + 512)) * 64 + (cy + 32);

// ------------------------------------------------------------------ terrain
const N = new Simplex(4242);
export const PATH_PTS: [number, number][] = [[-56, 0], [-66, 3], [-78, -2], [-88, 0], [-104, 0], [-116, 4], [-130, -3], [-146, 3], [-162, -2], [-176, 1], [-186, 0]];
function pathDist(x: number, z: number) {
  let best = 1e9;
  for (let i = 0; i < PATH_PTS.length - 1; i++) {
    const [ax, az] = PATH_PTS[i], [bx, bz] = PATH_PTS[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
export const riverX = (z: number) => -96 + Math.sin(z * 0.06) * 2.5;

/** terrain surface height in metres */
export function heightM(x: number, z: number): number {
  const dt = Math.hypot(x, z);
  if (dt < 57 && x < 55) return GROUND;
  let h = GROUND + 0.4 + N.fbm2(x * 0.025, z * 0.025, 3) * 1.8 + N.noise2(x * 0.18, z * 0.18) * 0.18;
  // forest: rougher hills
  const forest = smoothstep(-108, -125, x) * (1 - smoothstep(-178, -186, x));
  h += forest * (N.fbm2(x * 0.05 + 7, z * 0.05, 3) * 2.2);
  h = lerp(GROUND, h, smoothstep(57, 72, dt));
  // path is flattened a bit
  const pd = pathDist(x, z);
  if (pd < 4) h = lerp(GROUND + 0.4 + N.fbm2(x * 0.025, z * 0.025, 2) * 0.6, h, smoothstep(1.2, 4, pd));
  // river
  const rd = Math.abs(x - riverX(z));
  if (rd < 10) h = lerp(1.8 + N.noise2(z * 0.2, 3) * 0.3, h, smoothstep(3, 10, rd));
  // sea in the east
  const east = smoothstep(55.5, 64, x) * (1 - smoothstep(150, 200, Math.abs(z)));
  h = lerp(h, 1 + N.noise2(x * 0.05, z * 0.05) * 0.6, east);
  // ruins plateau
  const ruin = 1 - smoothstep(14, 22, Math.hypot(x + 196, z));
  h = lerp(h, GROUND + 1, ruin);
  // enclosing mountains
  const edge = Math.max(smoothstep(62, 98, Math.abs(z)) * (x < 60 ? 1 : 1 - smoothstep(60, 70, x)), smoothstep(-214, -248, x));
  h += edge * (14 + N.ridged2(x * 0.03, z * 0.03, 3) * 16);
  return h;
}
export type Surface = 'grass' | 'sand' | 'path' | 'stone' | 'forest';
export function surfaceAt(x: number, z: number, h: number): number {
  if (h < SEA_Y + 0.6 && Math.hypot(x, z) > 50) return B.SAND;
  if (pathDist(x, z) < 1.4 + N.noise2(x * 0.4, z * 0.4) * 0.35) return B.PATH;
  if (h > GROUND + 9) return h > GROUND + 22 ? B.SNOW : B.STONE;
  return B.GRASS;
}

// ------------------------------------------------------------------ build
let cached: WorldDef | null = null;
export function getWorld(): WorldDef {
  if (cached) return cached;
  const t = new WB();
  const monsters: MonsterDef[] = [];
  const chests: ChestDef[] = [];
  const doors: DoorDef[] = [];
  const rooms: Room[] = [];

  // ---------------- town
  const town = buildTown(t);

  // ---------------- path decoration: fence posts, lanterns, signs
  for (let i = 0; i < PATH_PTS.length - 1; i++) {
    const [ax, az] = PATH_PTS[i], [bx, bz] = PATH_PTS[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 2; d < len; d += 6) {
      const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
      if (Math.abs(x - riverX(z)) < 9) continue;
      const nz = (bx - ax) / len, nx = -(bz - az) / len;
      const side = (i + Math.floor(d)) % 2 ? 1 : -1;
      const px = x + nx * 2.3 * side, pz = z + nz * 2.3 * side;
      const y = heightM(px, pz);
      if (x > -110 && (Math.floor(d) % 12 === 2)) {
        t.box(px - 0.125, y - 0.5, pz - 0.125, px + 0.125, y + 2.4, pz + 0.125, B.BEAM);
        t.box(px - 0.125, y + 2.25, pz - 0.125, px + 0.5, y + 2.4, pz + 0.125, B.BEAM);
        t.prop('lantern', px + 0.375, y + 1.4, pz, 0, 8, undefined, 0.5);
      } else {
        t.box(px - 0.125, y - 0.5, pz - 0.125, px + 0.125, y + 0.875, pz + 0.125, B.LOG);
      }
    }
  }
  // ---------------- bridge over the river
  {
    const z0 = -1.75, z1 = 1.75, x0 = riverX(0) - 9, x1 = riverX(0) + 9, deck = GROUND + 0.5;
    t.box(x0, deck - 0.25, z0, x1, deck, z1, B.PLANKS);
    for (let x = x0; x < x1; x += 0.5) t.box(x, deck - 0.125, z0, x + 0.125, deck, z1, B.BEAM); // plank seams
    for (let x = x0; x <= x1; x += 3) for (const z of [z0, z1 - 0.25]) {
      t.box(x, -1, z, x + 0.25, deck + 1.1, z + 0.25, B.LOG);
    }
    t.box(x0, deck + 0.875, z0, x1, deck + 1.0, z0 + 0.25, B.BEAM);
    t.box(x0, deck + 0.875, z1 - 0.25, x1, deck + 1.0, z1, B.BEAM);
    t.prop('lantern', x0 + 0.125, deck + 1.0, z0 + 0.125, 0, 8, undefined, 0.5);
    t.prop('lantern', x1 - 0.125, deck + 1.0, z1 - 0.125, 0, 8, undefined, 0.5);
  }

  // ---------------- forest (instanced trees, bushes, rocks, mushrooms)
  for (let gx = -180; gx < -40; gx += 3.2)
    for (let gz = -60; gz < 60; gz += 3.2) {
      const x = gx + hash2(gx * 3, gz * 3, 1) * 2.6, z = gz + hash2(gx * 3, gz * 3, 2) * 2.6;
      if (Math.hypot(x, z) < 62) continue;
      if (pathDist(x, z) < 3.2 || Math.abs(x - riverX(z)) < 6 || Math.hypot(x + 196, z) < 20) continue;
      const h = heightM(x, z);
      if (h > GROUND + 9 || h < SEA_Y + 0.5) continue;
      const forest = x < -110 ? 1 : 0.25;
      const r = hash2(Math.floor(x * 7), Math.floor(z * 7), 3);
      if (r < 0.42 * forest) {
        const dark = x < -118;
        const type = dark ? (r < 0.2 ? 'tree_dark' : 'tree_pine') : r < 0.15 ? 'tree_oak_big' : 'tree_oak';
        t.prop(type, x, h - 0.125, z, r * 40, undefined, undefined, 0.9 + hash2(x, z, 5) * 0.35);
        t.collider(x - 0.3, h, z - 0.3, x + 0.3, h + 3.5, z + 0.3);
      } else if (r < 0.55 * forest + 0.08) t.prop('bush', x, h - 0.125, z, r * 30, undefined, undefined, 0.8 + hash2(x, z, 6) * 0.5);
      else if (r < 0.6 * forest + 0.12) { t.prop('rock', x, h - 0.25, z, r * 20, undefined, undefined, 0.7 + hash2(x, z, 7) * 0.8); t.collider(x - 0.4, h, z - 0.4, x + 0.4, h + 0.6, z + 0.4); }
      else if (r < 0.64 * forest + 0.12 && x < -110) t.prop('mushroom', x, h - 0.0625, z, r * 9);
    }
  // flowers & stones along the meadows
  for (let i = 0; i < 900; i++) {
    const x = WX0 + 40 + hash2(i, 11, 9) * (WX1 - WX0 - 60), z = -60 + hash2(i, 12, 9) * 120;
    const h = heightM(x, z);
    if (Math.hypot(x, z) < 60 || h > GROUND + 6 || h < SEA_Y + 0.7 || pathDist(x, z) < 2) continue;
    t.prop(i % 3 ? (i % 2 ? 'flower_red' : 'flower_yellow') : 'pebbles', x, h - 0.0625, z, i);
  }

  // mini-voxel grass tufts (instanced)
  for (let i = 0; i < 1400; i++) {
    const x = WX0 + 30 + hash2(i, 21, 9) * (WX1 - WX0 - 40), z = -80 + hash2(i, 22, 9) * 160;
    const h = heightM(x, z);
    if (Math.hypot(x, z) < 58 || h > GROUND + 7 || h < SEA_Y + 0.7 || pathDist(x, z) < 1.6) continue;
    t.prop('grass', x, h - 0.0625, z, i * 1.7, undefined, undefined, 0.7 + hash2(i, 23, 9) * 0.45);
  }

  // ---------------- ruins
  const RX = -196, RY = GROUND + 1;
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2;
    if (Math.abs(Math.cos(ang)) > 0.97 && Math.cos(ang) > 0) continue; // gap toward the path (east)
    const x = RX + Math.cos(ang) * 11, z = Math.sin(ang) * 11;
    const hh = 0.75 + hash2(a, 3, 1) * 3.5;
    t.box(x - 1.1, RY - 0.5, z - 1.1, x + 1.1, RY + hh, z + 1.1, a % 3 ? B.MOSSY : B.COBBLE);
    if (hash2(a, 4, 1) > 0.5) t.box(x - 0.625, RY + hh, z - 0.625, x + 0.375, RY + hh + 0.5, z + 0.5, B.COBBLE);
  }
  for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
    t.box(RX + dx - 0.5, RY - 0.25, dz - 0.5, RX + dx + 0.5, RY + 4.5 + hash2(dx, dz, 2) * 2, dz + 0.5, B.MOSSY);
    t.box(RX + dx - 0.75, RY - 0.25, dz - 0.75, RX + dx + 0.75, RY + 0.375, dz + 0.75, B.COBBLE);
  }
  t.box(RX - 5.5, RY + 5.5, -5.5, RX - 4.5, RY + 6.25, 5.5, B.MOSSY); // fallen architrave
  t.box(RX - 9, RY - 0.25, -9, RX + 9, RY, 9, B.FLOOR);
  t.lights.push({ x: RX + 4.5, y: RY + 1, z: 0, r: 7, c: 0 });
  t.prop('torch_stand', RX + 4.5, RY, -2.5, 0, 7);
  t.prop('torch_stand', RX + 4.5, RY, 2.5, 0, 7);
  chests.push({ id: 'ruin_chest', x: RX - 3, y: RY, z: 6.5, rot: Math.PI, loot: [['rusty_key', 1], ['potion', 1], ['coin', 15]] });
  for (const [x, z] of [[RX - 2, 3], [RX + 2, -4], [RX - 6, -2], [RX + 1, 5]]) monsters.push({ kind: 'slime', x, y: RY, z, area: 'ruins' });

  // ---------------- dungeon helpers
  const room = (x0: number, z0: number, x1: number, z1: number, y: number, h: number, wall: number, floor: number, level: number, torches = true) => {
    t.box(x0 - 1, y - 1, z0 - 1, x1 + 1, y + h + 1, z1 + 1, wall);
    t.carve(x0, y, z0, x1, y + h, z1);
    t.box(x0, y - 0.25, z0, x1, y, z1, floor);
    // base trim and pilasters
    t.box(x0, y, z0, x1, y + 0.25, z0 + 0.125, wall); t.box(x0, y, z1 - 0.125, x1, y + 0.25, z1, wall);
    t.box(x0, y, z0, x0 + 0.125, y + 0.25, z1, wall); t.box(x1 - 0.125, y, z0, x1, y + 0.25, z1, wall);
    for (let x = x0 + 3; x < x1 - 1; x += 4) {
      t.box(x, y, z0, x + 0.75, y + h, z0 + 0.375, wall); t.box(x, y, z1 - 0.375, x + 0.75, y + h, z1, wall);
      // ceiling arch (stepped)
      for (let k = 0; k < 4; k++) t.box(x, y + h - 0.25 - k * 0.125, z0 + k * 0.25, x + 0.75, y + h, z0 + (k + 1) * 0.25, wall), t.box(x, y + h - 0.25 - k * 0.125, z1 - (k + 1) * 0.25, x + 0.75, y + h, z1 - k * 0.25, wall);
      t.box(x, y + h - 0.25, z0, x + 0.75, y + h, z1, wall);
      if (torches && ((x - x0) / 4) % 2 === 0) {
        t.prop('torch_wall', x + 0.375, y + 2.2, z0 + 0.5, 0, 7);
        t.prop('torch_wall', x + 0.375, y + 2.2, z1 - 0.5, Math.PI, 7);
      }
    }
    rooms.push({ x0, z0, x1, z1, y, level });
  };
  const corridor = (x0: number, z0: number, x1: number, z1: number, y: number, h: number, wall: number, floor: number, level: number) => {
    t.box(x0 - 0.75, y - 1, z0 - 0.75, x1 + 0.75, y + h + 0.75, z1 + 0.75, wall);
    t.carve(x0, y, z0, x1, y + h, z1);
    t.box(x0, y - 0.25, z0, x1, y, z1, floor);
    rooms.push({ x0, z0, x1, z1, y, level });
  };
  /** straight staircase along +x from (x0,y0) descending `drop` metres (0.25 rise / 0.4 run) */
  const stairsX = (x0: number, zc: number, y0: number, drop: number, wall: number, w = 3) => {
    const steps = Math.round(drop / 0.25);
    const run = 0.375;
    t.box(x0 - 0.5, y0 - drop - 1, zc - w / 2 - 0.75, x0 + steps * run + 0.5, y0 + 4.25, zc + w / 2 + 0.75, wall);
    for (let i = 0; i < steps; i++) {
      const xs = x0 + i * run, ys = y0 - i * 0.25;
      t.carve(xs, ys - 0.25, zc - w / 2, xs + run, ys + 3.75, zc + w / 2);
      t.box(xs, ys - 0.5, zc - w / 2, xs + run, ys - 0.25, zc + w / 2, B.COBBLE);
    }
    t.carve(x0 - 0.5, y0, zc - w / 2, x0, y0 + 3.75, zc + w / 2);
    return x0 + steps * run;
  };
  const gate = (id: string, x: number, y: number, z: number, axis: 'x' | 'z', key: string, label: string, w = 3, h = 3.5) => {
    doors.push({ id, x, y, z, w, h, axis, key, label });
    // stone frame around the gate
    if (axis === 'x') {
      t.box(x - 0.375, y, z - w / 2 - 0.5, x + 0.375, y + h + 0.5, z - w / 2, B.DARK_BRICK);
      t.box(x - 0.375, y, z + w / 2, x + 0.375, y + h + 0.5, z + w / 2 + 0.5, B.DARK_BRICK);
      t.box(x - 0.375, y + h, z - w / 2 - 0.5, x + 0.375, y + h + 0.5, z + w / 2 + 0.5, B.DARK_BRICK);
    } else {
      t.box(x - w / 2 - 0.5, y, z - 0.375, x - w / 2, y + h + 0.5, z + 0.375, B.DARK_BRICK);
      t.box(x + w / 2, y, z - 0.375, x + w / 2 + 0.5, y + h + 0.5, z + 0.375, B.DARK_BRICK);
      t.box(x - w / 2 - 0.5, y + h, z - 0.375, x + w / 2 + 0.5, y + h + 0.5, z + 0.375, B.DARK_BRICK);
    }
  };

  // ---------------- level 1: catacombs (floor y = -6)
  const L1 = -6;
  const stairEnd = stairsX(RX + 6, 0, RY, RY - L1, B.DARK_BRICK); // from the ruins down to the catacombs
  t.box(RX + 6 - 0.75, RY, -2.25, RX + 6, RY + 4.5, 2.25, B.MOSSY); // entrance arch
  t.box(RX + 6 - 0.75, RY + 3.75, -2.25, RX + 9, RY + 4.5, 2.25, B.MOSSY);
  t.carve(RX + 6, RY, -1.5, RX + 9, RY + 3.75, 1.5);
  const H1x0 = Math.ceil(stairEnd) + 2;
  corridor(stairEnd - 0.5, -1.5, H1x0, 1.5, L1, 3.75, B.DARK_BRICK, B.FLOOR, 1);
  gate('gate_a', H1x0 - 1, L1, 0, 'x', 'rusty_key', 'Rostiges Tor');
  room(H1x0, -7, H1x0 + 14, 7, L1, 5, B.DARK_BRICK, B.FLOOR, 1);
  const H1c = H1x0 + 7;
  for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) t.box(H1c + dx - 0.5, L1, dz - 0.5, H1c + dx + 0.5, L1 + 5, dz + 0.5, B.COBBLE);
  monsters.push({ kind: 'slime', x: H1c, y: L1, z: 2, area: 'l1' }, { kind: 'skeleton', x: H1c + 4, y: L1, z: -3, area: 'l1' });
  // north room (slime nest)
  corridor(H1c - 1.5, -20, H1c + 1.5, -7, L1, 3.5, B.DARK_BRICK, B.FLOOR, 1);
  room(H1c - 7, -32, H1c + 7, -20, L1, 4.5, B.DARK_BRICK, B.MOSSY, 1);
  chests.push({ id: 'l1_north', x: H1c + 5, y: L1, z: -30.5, rot: 0, loot: [['potion', 2], ['ammo', 10], ['coin', 20]] });
  for (const [dx, dz] of [[-3, -26], [2, -24], [4, -28], [-4, -29]]) monsters.push({ kind: 'slime', x: H1c + dx, y: L1, z: dz, area: 'l1' });
  // south room (skeleton guards + crystal key)
  corridor(H1c - 1.5, 7, H1c + 1.5, 20, L1, 3.5, B.DARK_BRICK, B.FLOOR, 1);
  room(H1c - 7, 20, H1c + 7, 32, L1, 4.5, B.DARK_BRICK, B.FLOOR, 1);
  chests.push({ id: 'l1_south', x: H1c, y: L1, z: 30.5, rot: Math.PI, loot: [['crystal_key', 1], ['potion', 1]] });
  monsters.push({ kind: 'skeleton', x: H1c - 3, y: L1, z: 26, area: 'l1' }, { kind: 'skeleton', x: H1c + 3, y: L1, z: 27, area: 'l1' });
  for (let i = 0; i < 6; i++) t.prop('bones', H1c - 6 + hash2(i, 1, 4) * 12, L1, 21 + hash2(i, 2, 4) * 10, i);
  // east crypt with sarcophagi
  const Cx0 = H1x0 + 14 + 12;
  corridor(H1x0 + 14, -1.5, Cx0, 1.5, L1, 3.5, B.DARK_BRICK, B.FLOOR, 1);
  room(Cx0, -10, Cx0 + 18, 10, L1, 6, B.DARK_BRICK, B.FLOOR, 1);
  for (const sx of [Cx0 + 4, Cx0 + 9, Cx0 + 14]) for (const sz of [-6, 6]) {
    t.box(sx - 0.875, L1, sz - 1.5, sx + 0.875, L1 + 0.875, sz + 1.5, B.COBBLE);
    t.box(sx - 1, L1 + 0.875, sz - 1.625, sx + 1, L1 + 1.125, sz + 1.625, B.MOSSY);
    t.box(sx - 0.375, L1 + 1.125, sz - 1, sx + 0.375, L1 + 1.25, sz + 1, B.COBBLE);
    t.collider(sx - 1, L1, sz - 1.625, sx + 1, L1 + 1.25, sz + 1.625);
  }
  monsters.push({ kind: 'skeleton', x: Cx0 + 7, y: L1, z: 0, area: 'l1' }, { kind: 'skeleton', x: Cx0 + 12, y: L1, z: 2, area: 'l1' }, { kind: 'slime', x: Cx0 + 10, y: L1, z: -2, area: 'l1' });
  // ---------------- level 2: crystal vault (floor y = -18)
  const L2 = -18;
  gate('gate_b', Cx0 + 18, L1, 0, 'x', 'crystal_key', 'Kristalltor');
  const st2 = stairsX(Cx0 + 18.5, 0, L1, L1 - L2, B.DARK_BRICK);
  corridor(st2 - 0.5, -1.5, st2 + 2, 1.5, L2, 3.75, B.CRYSTALROCK, B.FLOOR, 2);
  const V1 = st2 + 2;
  room(V1, -12, V1 + 20, 12, L2, 8, B.CRYSTALROCK, B.FLOOR, 2, false);
  for (let i = 0; i < 14; i++) {
    const x = V1 + 1 + hash2(i, 1, 8) * 18, z = (hash2(i, 2, 8) > 0.5 ? 1 : -1) * (8 + hash2(i, 3, 8) * 3.5);
    t.prop('crystal_cluster', x, L2, z, i, i % 3 === 0 ? 8 : undefined, undefined, 0.8 + hash2(i, 4, 8) * 1.4);
  }
  for (let i = 0; i < 6; i++) t.prop('crystal_cluster', V1 + 2 + i * 3.2, L2 + 7.9, (i % 2 ? 1 : -1) * 4, i + Math.PI, 8, undefined, 1.1);
  monsters.push({ kind: 'crystal', x: V1 + 6, y: L2, z: 3, area: 'l2' }, { kind: 'crystal', x: V1 + 12, y: L2, z: -4, area: 'l2' }, { kind: 'crystal', x: V1 + 15, y: L2, z: 5, area: 'l2' }, { kind: 'skeleton', x: V1 + 10, y: L2, z: 0, area: 'l2' });
  // vault 2 (north) – seal of the deep
  corridor(V1 + 8.5, -24, V1 + 11.5, -12, L2, 3.5, B.CRYSTALROCK, B.FLOOR, 2);
  room(V1 + 2, -36, V1 + 18, -24, L2, 6, B.CRYSTALROCK, B.FLOOR, 2, false);
  for (let i = 0; i < 8; i++) t.prop('crystal_cluster', V1 + 3 + i * 2, L2, -35 + (i % 2) * 0.5, i, i % 2 ? 8 : undefined, undefined, 1.2);
  chests.push({ id: 'l2_seal', x: V1 + 10, y: L2, z: -33.5, rot: 0, loot: [['seal', 1], ['potion', 2], ['ammo', 14]] });
  monsters.push({ kind: 'skeleton', x: V1 + 7, y: L2, z: -29, area: 'l2' }, { kind: 'skeleton', x: V1 + 13, y: L2, z: -29, area: 'l2' }, { kind: 'crystal', x: V1 + 10, y: L2, z: -27, area: 'l2' });
  // ---------------- the arena of the Guardian of the Deep
  const AY = -20, AX = V1 + 20 + 14 + 18, AR = 18;
  gate('gate_c', V1 + 20, L2, 0, 'x', 'seal', 'Tor der Tiefe', 3, 3.75);
  corridor(V1 + 20, -2, AX - AR + 1, 2, L2, 4, B.DARK_BRICK, B.FLOOR, 2);
  // ramp from L2 (-18) down to arena floor (-20)
  for (let i = 0; i < 8; i++) { const x = V1 + 26 + i * 0.5; t.carve(x, L2 - 0.25 - i * 0.25, -2, x + 0.5, L2 + 4, 2); t.box(x, L2 - 0.5 - i * 0.25, -2, x + 0.5, L2 - 0.25 - i * 0.25, 2, B.FLOOR); }
  t.box(V1 + 30, AY - 0.25, -2, AX - AR + 2, AY, 2, B.FLOOR);
  t.carve(V1 + 30, AY, -2, AX - AR + 2, AY + 4, 2);
  t.box(AX - AR - 2, AY - 2, -AR - 2, AX + AR + 2, AY + 16, AR + 2, B.DARK_BRICK);
  for (let z = -AR; z < AR; z += 0.5)
    for (let x = -AR; x < AR; x += 0.5) {
      const d = Math.hypot(x + 0.25, z + 0.25);
      if (d < AR) t.carve(AX + x, AY, z, AX + x + 0.5, AY + 14 - Math.max(0, d - 10) * 0.8, z + 0.5);
    }
  t.box(AX - AR, AY - 0.25, -AR, AX + AR, AY, AR, B.FLOOR);
  for (let r = 0; r < 3; r++) for (let a = 0; a < 48; a++) { // concentric floor rings
    const ang = (a / 48) * Math.PI * 2, rr = 5 + r * 4.5;
    t.box(AX + Math.cos(ang) * rr - 0.25, AY - 0.25, Math.sin(ang) * rr - 0.25, AX + Math.cos(ang) * rr + 0.25, AY, Math.sin(ang) * rr + 0.25, B.DARK_BRICK);
  }
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2 + Math.PI / 8;
    const x = AX + Math.cos(ang) * (AR - 3), z = Math.sin(ang) * (AR - 3);
    t.box(x - 0.75, AY, z - 0.75, x + 0.75, AY + 10, z + 0.75, B.DARK_BRICK);
    t.box(x - 1, AY, z - 1, x + 1, AY + 0.5, z + 1, B.COBBLE);
    t.collider(x - 0.75, AY, z - 0.75, x + 0.75, AY + 10, z + 0.75);
    t.prop('brazier', AX + Math.cos(ang) * (AR - 5), AY, Math.sin(ang) * (AR - 5), 0, 10);
  }
  t.lights.forEach((l) => { if (l.y < AY + 3 && Math.hypot(l.x - AX, l.z) < AR) l.c = 2; });
  monsters.push({ kind: 'boss', x: AX + 6, y: AY, z: 0, area: 'arena' });

  // ---------------- areas (fog, atmosphere, map level)
  const areas: Area[] = [
    { id: 'arena', name: 'Arena des Wächters', box: [AX - AR - 6, AY - 3, -AR - 3, AX + AR + 3, AY + 16, AR + 3], fog: 0x2a0c0a, fogNear: 4, fogFar: 45, amb: 0.35, under: true },
    { id: 'l2', name: 'Kristallgewölbe', box: [Cx0 + 18, L2 - 3, -40, V1 + 34, L2 + 9, 16], fog: 0x0c1a30, fogNear: 3, fogFar: 32, amb: 0.4, under: true },
    { id: 'l1', name: 'Alte Katakomben', box: [RX + 6, L1 - 9, -36, Cx0 + 19, L1 + 5.5, 36], fog: 0x0e0c10, fogNear: 2, fogFar: 26, amb: 0.3, under: true },
    { id: 'ruins', name: 'Ruinen von Altfels', box: [RX - 22, -40, -22, RX + 22, 60, 22], fog: 0x8a9aa8, fogNear: 10, fogFar: 90, amb: 1, under: false },
    { id: 'forest', name: 'Düsterwald', box: [-178, -40, -100, -112, 60, 100], fog: 0x3e5a46, fogNear: 6, fogFar: 70, amb: 0.9, under: false },
    { id: 'path', name: 'Der alte Pfad', box: [-112, -40, -100, -56, 60, 100], fog: 0xa8c0d8, fogNear: 30, fogFar: 150, amb: 1, under: false },
    { id: 'town', name: 'Brisenhafen', box: [-56, -40, -100, 128, 60, 100], fog: 0xb8cce0, fogNear: 40, fogFar: 170, amb: 1, under: false },
  ];

  // ---------------- spatial index of brushes per chunk
  const index = new Map<number, number[]>();
  t.brushes.forEach((b, i) => {
    for (let cx = Math.floor(b.x0 / CH); cx <= Math.floor((b.x1 - 1) / CH); cx++)
      for (let cy = Math.floor(b.y0 / CH); cy <= Math.floor((b.y1 - 1) / CH); cy++)
        for (let cz = Math.floor(b.z0 / CH); cz <= Math.floor((b.z1 - 1) / CH); cz++) {
          const k = ckey(cx, cy, cz);
          let a = index.get(k);
          if (!a) index.set(k, (a = []));
          a.push(i);
        }
  });
  const idx = new Map<number, Int32Array>();
  for (const [k, a] of index) idx.set(k, Int32Array.from(a));

  cached = {
    brushes: t.brushes, index: idx, props: t.props, lights: t.lights, colliders: t.colliders, npcs: t.npcs,
    monsters, chests, doors, rooms, areas, path: PATH_PTS,
    landmarks: { ...town.landmarks, ruins: [RX, RY, 0], gateA: [H1x0 - 1, L1, 0], crypt: [Cx0 + 9, L1, 0], vault: [V1 + 10, L2, 0], arena: [AX, AY, 0], spawn: [-12.5, 8, -9.5] },
  };
  void m2v;
  return cached;
}

export function areaAt(x: number, y: number, z: number): Area {
  const w = getWorld();
  for (const a of w.areas) {
    const b = a.box;
    if (x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5]) return a;
  }
  return w.areas[w.areas.length - 1];
}

// ------------------------------------------------------------------ chunk sampling
/**
 * Fill a 64³ chunk with materials (terrain + brushes).
 * Returns 0 = empty, 1 = mixed, 2 = full solid with one material (array still filled).
 */
const colCache = new Map<number, { h: Float32Array; top: Uint8Array; min: number; max: number }>();
function column(cx: number, cz: number) {
  const k = (cx + 512) * 1024 + cz + 512;
  let c = colCache.get(k);
  if (c) return c;
  const h = new Float32Array(CH * CH), top = new Uint8Array(CH * CH);
  let min = 1e9, max = -1e9;
  for (let z = 0; z < CH; z++)
    for (let x = 0; x < CH; x++) {
      const wx = (cx * CH + x + 0.5) / VS, wz = (cz * CH + z + 0.5) / VS;
      const hh = heightM(wx, wz);
      h[x + z * CH] = hh;
      top[x + z * CH] = surfaceAt(wx, wz, hh);
      if (hh < min) min = hh;
      if (hh > max) max = hh;
    }
  c = { h, top, min, max };
  if (colCache.size > 400) colCache.delete(colCache.keys().next().value!);
  colCache.set(k, c);
  return c;
}

/**
 * Fill a 64³ chunk with materials (terrain + brushes).
 * Returns 0 = empty (array untouched), 1 = filled.
 */
export function fillChunk(cx: number, cy: number, cz: number, out: Uint8Array): number {
  const w = getWorld();
  const mx0 = cx * CH, my0 = cy * CH, mz0 = cz * CH;
  const list = w.index.get(ckey(cx, cy, cz));
  const col = column(cx, cz);
  const seaTop = SEA_Y * VS;
  if (!list && my0 >= Math.max(col.max * VS + 1, seaTop)) return 0;
  if (!list && my0 + CH <= col.min * VS - 6) { out.fill(B.STONE); return 1; }
  for (let z = 0; z < CH; z++)
    for (let x = 0; x < CH; x++) {
      const ci = x + z * CH;
      const hm = Math.floor(col.h[ci] * VS);
      const top = col.top[ci];
      const sub = top === B.GRASS || top === B.SNOW || top === B.PATH ? B.DIRT : top;
      let o = x + z * CH;
      for (let y = 0; y < CH; y++, o += CH * CH) {
        const my = my0 + y;
        out[o] = my < hm ? (my === hm - 1 ? top : my >= hm - 5 ? sub : B.STONE) : my < seaTop && hm < seaTop ? B.WATER : 0;
      }
    }
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const b = w.brushes[list[i]];
      const x0 = Math.max(b.x0 - mx0, 0), x1 = Math.min(b.x1 - mx0, CH);
      const y0 = Math.max(b.y0 - my0, 0), y1 = Math.min(b.y1 - my0, CH);
      const z0 = Math.max(b.z0 - mz0, 0), z1 = Math.min(b.z1 - mz0, CH);
      const m = b.m;
      for (let y = y0; y < y1; y++)
        for (let z = z0; z < z1; z++) {
          const o = z * CH + y * CH * CH;
          out.fill(m, o + x0, o + x1);
        }
    }
  }
  return 1;
}
