import { B, IS_SOLID } from './blocks';

// ===========================================================================
// World builder: the whole hand-made world is described by "brushes" –
// axis-aligned boxes on the 0.125 m mini-voxel grid (8 mini-voxels per metre).
// Later brushes override earlier ones. Repeated decorative objects are
// "props" (instanced micro-voxel models) with optional colliders and lights.
// ===========================================================================

export const VS = 8; // mini-voxels per metre
export const m2v = (m: number) => Math.round(m * VS);

export interface Brush { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; m: number }
export interface PropInst { type: string; x: number; y: number; z: number; rot: number; s: number; light?: number; anim?: 'banner' }
export interface LightDef { x: number; y: number; z: number; r: number; c: number } // c: 0 warm, 1 cold/crystal, 2 red
export interface Collider { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
export interface NpcDef { id: string; x: number; y: number; z: number; rot: number; wander?: number }

export type Side = 'n' | 's' | 'e' | 'w';
export interface HouseOpts {
  x0: number; z0: number; x1: number; z1: number; h: number;
  wall: number; band?: number; beams?: boolean; floor: number; roof: number; ceiling?: number;
  door: { side: Side; at: number; w: number };
  windows: { side: Side; at: number; w?: number; y?: number; hgt?: number }[];
  ridge: 'x' | 'z';
}

const MODEL_PROPS: Record<number, [string, number, number?]> = {
  // block id -> [prop type, scale, light radius]
  [B.LANTERN]: ['lantern', 0.7, 9],
  [B.TORCH]: ['torch', 1, 7],
  [B.CANDLE]: ['candle', 1, 5],
  [B.CRYSTAL]: ['crystal', 1.6, 11],
  [B.FLOWERPOT]: ['flowerpot', 1, 0],
  [B.SHIP]: ['ship', 1, 0],
  [B.BARREL]: ['barrel', 1, 0],
  [B.FLOWER_RED]: ['flower_red', 1, 0],
  [B.FLOWER_YELLOW]: ['flower_yellow', 1, 0],
  [B.TUFT]: ['tuft', 1, 0],
};

export class WB {
  brushes: Brush[] = [];
  props: PropInst[] = [];
  lights: LightDef[] = [];
  colliders: Collider[] = [];
  npcs: NpcDef[] = [];
  private counters: [number, number, number][] = [];

  /** box in metres (any corner order), snapped to the 0.125 grid */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: number) {
    const a = [m2v(Math.min(x0, x1)), m2v(Math.min(y0, y1)), m2v(Math.min(z0, z1))];
    const b = [m2v(Math.max(x0, x1)), m2v(Math.max(y0, y1)), m2v(Math.max(z0, z1))];
    if (a[0] === b[0] || a[1] === b[1] || a[2] === b[2]) return;
    this.brushes.push({ x0: a[0], y0: a[1], z0: a[2], x1: b[0], y1: b[1], z1: b[2], m });
  }
  carve(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.box(x0, y0, z0, x1, y1, z1, B.AIR);
  }
  prop(type: string, x: number, y: number, z: number, rot = 0, light?: number, anim?: 'banner', s = 1) {
    this.props.push({ type, x, y, z, rot, s, light, anim });
    if (light) this.lights.push({ x, y: y + 0.45 * s, z, r: light, c: type === 'crystal' ? 1 : 0 });
  }
  collider(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.colliders.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1) });
  }

  // ------------------------------------------------ block-cell compatible API
  /** one 1 m cell. Decorative ids become props / detailed geometry. */
  set(x: number, y: number, z: number, id: number) {
    const mp = MODEL_PROPS[id];
    if (mp) {
      const [type, s, light] = mp;
      this.prop(type, x + 0.5, y, z + 0.5, type === 'barrel' ? (x * 7 + z) % 6 : 0, light || undefined, undefined, s);
      if (type === 'barrel') this.collider(x + 0.1, y, z + 0.1, x + 0.9, y + 0.95, z + 0.9);
      if (type === 'crystal') this.collider(x + 0.2, y, z + 0.2, x + 0.8, y + 1.6, z + 0.8);
      return;
    }
    if (id === B.COUNTER) { this.counters.push([x, y, z]); return; }
    if (id === B.CRATE) {
      this.box(x + 0.0625 * 2, y, z + 0.125, x + 0.875, y + 0.875, z + 0.875, B.CRATE);
      this.box(x + 0.125, y + 0.875, z + 0.125, x + 0.875, y + 1, z + 0.875, B.BEAM);
      return;
    }
    this.box(x, y, z, x + 1, y + 1, z + 1, id);
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number) {
    if (MODEL_PROPS[id] || id === B.COUNTER || id === B.CRATE) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
        for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
          for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, id);
      return;
    }
    this.box(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1) + 1, Math.max(y0, y1) + 1, Math.max(z0, z1) + 1, id);
  }

  /** shop/tavern counters: dark wooden body with panels, light top that overhangs */
  finishCounters() {
    const has = new Set(this.counters.map((c) => c.join(',')));
    for (const [x, y, z] of this.counters) {
      const alongX = has.has(`${x - 1},${y},${z}`) || has.has(`${x + 1},${y},${z}`) || !(has.has(`${x},${y},${z - 1}`) || has.has(`${x},${y},${z + 1}`));
      if (alongX) {
        this.box(x, y, z + 0.125, x + 1, y + 0.875, z + 0.875, B.BEAM);
        this.box(x + 0.125, y + 0.125, z + 0.0, x + 0.875, y + 0.75, z + 0.125, B.PLANKS); // front panel
        this.box(x, y + 0.875, z, x + 1, y + 1, z + 1, B.PLANKS);
      } else {
        this.box(x + 0.125, y, z, x + 0.875, y + 0.875, z + 1, B.BEAM);
        this.box(x + 0.875, y + 0.125, z + 0.125, x + 1, y + 0.75, z + 0.875, B.PLANKS);
        this.box(x, y + 0.875, z, x + 1, y + 1, z + 1, B.PLANKS);
      }
    }
    this.counters = [];
  }

  /** window with 0.125 frame, muntins, recessed glass, sill. Opening [u0,u1]×[y0,y1] in a wall plane. */
  window(axis: 'x' | 'z', plane: number, u0: number, u1: number, y0: number, y1: number, thick = 0.5) {
    // plane = outer coordinate of the wall band (band = plane .. plane+thick)
    const W = (a0: number, a1: number, b0: number, b1: number, d0: number, d1: number, m: number) => {
      if (axis === 'z') this.box(a0, b0, plane + d0, a1, b1, plane + d1, m);
      else this.box(plane + d0, b0, a0, plane + d1, b1, a1, m);
    };
    const c0 = thick / 2 - 0.125, c1 = thick / 2 + 0.125; // frame depth (0.25)
    W(u0, u1, y0, y1, -0.01, thick + 0.01, B.AIR);
    W(u0, u1, y0 + 0.125, y1 - 0.125, thick / 2, thick / 2 + 0.125, B.GLASS);
    W(u0, u0 + 0.125, y0, y1, c0, c1, B.FRAME);
    W(u1 - 0.125, u1, y0, y1, c0, c1, B.FRAME);
    W(u0, u1, y1 - 0.125, y1, c0, c1, B.FRAME);
    // muntins every 0.5 m + horizontal bar
    for (let u = u0 + 0.5; u < u1 - 0.2; u += 0.5) W(u - 0.0625 * 0 - 0.0, u + 0.125, y0, y1, c0 + 0.0, c1, B.FRAME);
    W(u0, u1, (y0 + y1) / 2, (y0 + y1) / 2 + 0.125, c0, c1, B.FRAME);
    // sill (protrudes on both sides) and lintel
    W(u0 - 0.125, u1 + 0.125, y0 - 0.125, y0 + 0.125, -0.125, thick + 0.125, B.FRAME);
    W(u0 - 0.125, u1 + 0.125, y1, y1 + 0.125, -0.0, thick, B.BEAM);
  }

  /** detailed half-timbered / brick house on the old block layout (cells x0..x1, z0..z1) */
  house(o: HouseOpts) {
    const F = 8, top = F + o.h;
    const X0 = o.x0 + 0.5, X1 = o.x1 + 0.5, Z0 = o.z0 + 0.5, Z1 = o.z1 + 0.5; // outer wall faces
    const T = 0.5; // wall thickness
    // foundation plinth + floor
    this.box(X0 - 0.25, F - 0.25, Z0 - 0.25, X1 + 0.25, F + 0.375, Z1 + 0.25, B.COBBLE);
    this.box(X0 + T, F - 0.25, Z0 + T, X1 - T, F, Z1 - T, o.floor);
    this.carve(X0 + T, F, Z0 + T, X1 - T, top, Z1 - T);
    // walls
    const wall = (y0: number, y1: number, m: number) => {
      this.box(X0, y0, Z0, X1, y1, Z0 + T, m);
      this.box(X0, y0, Z1 - T, X1, y1, Z1, m);
      this.box(X0, y0, Z0, X0 + T, y1, Z1, m);
      this.box(X1 - T, y0, Z0, X1, y1, Z1, m);
    };
    wall(F + 0.375, top, o.wall);
    if (o.band) wall(top - 1, top - 0.75, o.band);
    // timber framing (protrudes 0.125 from the wall)
    const P = 0.125;
    const vbeam = (x: number, z: number) => this.box(x - 0.125, F + 0.375, z - 0.125, x + 0.125, top, z + 0.125, B.BEAM);
    for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) this.box(x - 0.25, F + 0.375, z - 0.25, x + 0.25, top + 0.125, z + 0.25, B.BEAM);
    const hbeams = (y: number) => {
      this.box(X0 - P, y, Z0 - P, X1 + P, y + 0.25, Z0 + 0.125, B.BEAM);
      this.box(X0 - P, y, Z1 - 0.125, X1 + P, y + 0.25, Z1 + P, B.BEAM);
      this.box(X0 - P, y, Z0 - P, X0 + 0.125, y + 0.25, Z1 + P, B.BEAM);
      this.box(X1 - 0.125, y, Z0 - P, X1 + P, y + 0.25, Z1 + P, B.BEAM);
    };
    hbeams(top - 0.25);
    if (o.beams) {
      hbeams(F + 0.375);
      hbeams(F + Math.round(o.h / 2 * 8) / 8);
      for (let x = X0 + 2; x < X1 - 1; x += 2) { vbeam(x, Z0 - P + 0.125); vbeam(x, Z1 + P - 0.125); }
      for (let z = Z0 + 2; z < Z1 - 1; z += 2) { vbeam(X0 - P + 0.125, z); vbeam(X1 + P - 0.125, z); }
      // diagonal braces in the lower panels (stepped mini-voxels)
      const mid = F + Math.round(o.h / 2 * 8) / 8;
      for (let x = X0 + 2; x < X1 - 2.5; x += 4)
        for (let k = 0; k < 14; k++) {
          const y = F + 0.625 + k * ((mid - F - 0.75) / 14);
          if (y > mid - 0.125) break;
          this.box(x + 0.25 + k * 0.125, y, Z0 - 0.125, x + 0.5 + k * 0.125, y + 0.25, Z0 + 0.125, B.BEAM);
          this.box(x + 0.25 + k * 0.125, y, Z1 - 0.125, x + 0.5 + k * 0.125, y + 0.25, Z1 + 0.125, B.BEAM);
        }
    }
    // ceiling with visible joists
    this.box(X0, top, Z0, X1, top + 0.25, Z1, o.ceiling ?? B.PLANKS);
    if (o.ridge === 'x') for (let x = X0 + 1.5; x < X1 - 0.5; x += 2) this.box(x, top - 0.25, Z0 + T, x + 0.25, top, Z1 - T, B.BEAM);
    else for (let z = Z0 + 1.5; z < Z1 - 0.5; z += 2) this.box(X0 + T, top - 0.25, z, X1 - T, top, z + 0.25, B.BEAM);
    // gable roof in 0.125 steps (45°), 0.25 thick tiles, 0.5 overhang
    const base = top + 0.25, s = 0.125, ov = 0.5;
    if (o.ridge === 'x') {
      const za = Z0 - ov, zb = Z1 + ov, half = (zb - za) / 2;
      const n = Math.floor(half / s);
      for (let k = 0; k < n; k++) {
        const y = base + k * s - ov;
        this.box(X0 - 0.375, y, za + k * s, X1 + 0.375, y + 0.25, za + (k + 1) * s, o.roof);
        this.box(X0 - 0.375, y, zb - (k + 1) * s, X1 + 0.375, y + 0.25, zb - k * s, o.roof);
        const g0 = Z0 + k * s, g1 = Z1 - k * s;
        if (g1 > g0 && y + ov >= base) {
          this.box(X0, y + ov - s, g0, X0 + T, y + ov, g1, o.wall === B.BRICK ? B.BRICK : B.PLASTER);
          this.box(X1 - T, y + ov - s, g0, X1, y + ov, g1, o.wall === B.BRICK ? B.BRICK : B.PLASTER);
        }
      }
      this.box(X0 - 0.5, base + half - ov - 0.125, (za + zb) / 2 - 0.25, X1 + 0.5, base + half - ov + 0.25, (za + zb) / 2 + 0.25, B.BEAM);
      // gable timber
      this.box(X0 - P, base - 0.125, Z0, X0 + 0.125, base + 0.125, Z1, B.BEAM);
      this.box(X1 - 0.125, base - 0.125, Z0, X1 + P, base + 0.125, Z1, B.BEAM);
    } else {
      const xa = X0 - ov, xb = X1 + ov, half = (xb - xa) / 2;
      const n = Math.floor(half / s);
      for (let k = 0; k < n; k++) {
        const y = base + k * s - ov;
        this.box(xa + k * s, y, Z0 - 0.375, xa + (k + 1) * s, y + 0.25, Z1 + 0.375, o.roof);
        this.box(xb - (k + 1) * s, y, Z0 - 0.375, xb - k * s, y + 0.25, Z1 + 0.375, o.roof);
        const g0 = X0 + k * s, g1 = X1 - k * s;
        if (g1 > g0 && y + ov >= base) {
          this.box(g0, y + ov - s, Z0, g1, y + ov, Z0 + T, o.wall === B.BRICK ? B.BRICK : B.PLASTER);
          this.box(g0, y + ov - s, Z1 - T, g1, y + ov, Z1, o.wall === B.BRICK ? B.BRICK : B.PLASTER);
        }
      }
      this.box((xa + xb) / 2 - 0.25, base + half - ov - 0.125, Z0 - 0.5, (xa + xb) / 2 + 0.25, base + half - ov + 0.25, Z1 + 0.5, B.BEAM);
    }
    // chimney
    const cx = o.ridge === 'x' ? X1 - 2 : (X0 + X1) / 2 + 1, cz = o.ridge === 'x' ? (Z0 + Z1) / 2 + 1 : Z1 - 2;
    this.box(cx - 0.375, top, cz - 0.375, cx + 0.375, top + Math.min(8, Math.max(3, (o.ridge === 'x' ? Z1 - Z0 : X1 - X0) / 2 + 1)), cz + 0.375, B.DARK_BRICK);
    // windows
    for (const w of o.windows) {
      const ww = w.w ?? 2, wy = (w.y ?? F + 1), wh = w.hgt ?? 2;
      const u0 = w.at + 0.125, u1 = w.at + ww - 0.125;
      if (w.side === 'n') this.window('z', Z0, u0, u1, wy, wy + wh);
      if (w.side === 's') this.window('z', Z1 - T, u0, u1, wy, wy + wh);
      if (w.side === 'w') this.window('x', X0, u0, u1, wy, wy + wh);
      if (w.side === 'e') this.window('x', X1 - T, u0, u1, wy, wy + wh);
    }
    // door: opening with frame, step and an open door leaf
    const d = o.door;
    const dx0 = d.at + 0.125, dx1 = d.at + d.w - 0.125, dTop = F + 2.375;
    const doorBox = (a0: number, a1: number, b0: number, b1: number, c0: number, c1: number, m: number) => {
      if (d.side === 'n' || d.side === 's') {
        const zp = d.side === 'n' ? Z0 : Z1 - T;
        this.box(a0, b0, zp + c0, a1, b1, zp + c1, m);
      } else {
        const xp = d.side === 'w' ? X0 : X1 - T;
        this.box(xp + c0, b0, a0, xp + c1, b1, a1, m);
      }
    };
    doorBox(dx0, dx1, F, dTop, -0.2, T + 0.2, B.AIR);
    doorBox(dx0 - 0.125, dx0, F, dTop + 0.125, -0.125, T + 0.125, B.BEAM);
    doorBox(dx1, dx1 + 0.125, F, dTop + 0.125, -0.125, T + 0.125, B.BEAM);
    doorBox(dx0 - 0.125, dx1 + 0.125, dTop, dTop + 0.25, -0.125, T + 0.125, B.BEAM);
    const out = d.side === 'n' || d.side === 'w' ? -1 : 1;
    doorBox(dx0 - 0.25, dx1 + 0.25, F, F + 0.125, out > 0 ? T : -0.5, out > 0 ? T + 0.5 : 0, B.COBBLE);
    doorBox(dx0, dx0 + 0.125, F + 0.125, dTop - 0.125, out > 0 ? -0.9 : T, out > 0 ? 0 : T + 0.9, B.PLANKS);
  }

  lanternPost(x: number, z: number) {
    const cx = x + 0.5, cz = z + 0.5;
    this.box(cx - 0.375, 8, cz - 0.375, cx + 0.375, 8.25, cz + 0.375, B.COBBLE);
    this.box(cx - 0.125, 8.25, cz - 0.125, cx + 0.125, 10.75, cz + 0.125, B.BEAM);
    this.box(cx - 0.125, 10.5, cz - 0.125, cx + 0.625, 10.75, cz + 0.125, B.BEAM);
    this.box(cx + 0.375, 10.25, cz - 0.0625 * 0, cx + 0.5, 10.5, cz + 0.125, B.METAL);
    this.prop('lantern', cx + 0.4375, 9.68, cz + 0.0625, 0, 9, undefined, 0.55);
    this.collider(cx - 0.2, 8, cz - 0.2, cx + 0.2, 10.8, cz + 0.2);
  }
  tree(x: number, z: number, h = 5, y = 8) {
    this.prop(h > 5 ? 'tree_oak_big' : 'tree_oak', x + 0.5, y, z + 0.5, (x * 13 + z * 7) % 6, undefined, undefined, 1);
    this.collider(x + 0.2, y, z + 0.2, x + 0.8, y + 3, z + 0.8);
  }
}

export const isSolidMat = (m: number) => IS_SOLID[m] === 1;
