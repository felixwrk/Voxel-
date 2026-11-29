import * as THREE from 'three';
import type { VoxWorld } from './voxworld';

// AABB physics against the 0.125 m mini-voxel grid + prop colliders + doors.
// Small steps (≤ 0.5 m) are climbed automatically.

export interface Body {
  pos: THREE.Vector3; // feet centre
  vel: THREE.Vector3;
  hw: number;
  h: number;
  onGround: boolean;
}

const Q = 8;
function collides(w: VoxWorld, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  if (w.boxBlocked(x0, y0, z0, x1, y1, z1)) return true;
  const ax = Math.floor(x0 * Q), bx = Math.floor(x1 * Q);
  const ay = Math.floor(y0 * Q), by = Math.floor(y1 * Q);
  const az = Math.floor(z0 * Q), bz = Math.floor(z1 * Q);
  for (let y = ay; y <= by; y++)
    for (let z = az; z <= bz; z++)
      for (let x = ax; x <= bx; x++) if (w.isSolidMini(x, y, z)) return true;
  return false;
}

const STEPS_SMALL = [0.125, 0.25, 0.375, 0.5];
export function moveBody(w: VoxWorld, b: Body, dt: number, stepUp = true): { blocked: boolean; landedVel: number } {
  const e = 0.001;
  let blocked = false;
  let landedVel = 0;
  const p = b.pos;
  const steps = Math.ceil(((Math.abs(b.vel.x) + Math.abs(b.vel.y) + Math.abs(b.vel.z)) * dt) / 0.1) || 1;
  const sdt = dt / steps;
  const box = (x: number, y: number, z: number) => collides(w, x - b.hw + e, y + e, z - b.hw + e, x + b.hw - e, y + b.h - e, z + b.hw - e);
  const tryStep = (nx: number, nz: number): boolean => {
    if (!b.onGround || !stepUp) return false;
    for (const s of STEPS_SMALL) if (!box(nx, p.y + s, nz) && !box(p.x, p.y + s, p.z)) { p.y += s; return true; }
    return false;
  };
  for (let s = 0; s < steps; s++) {
    const ny = p.y + b.vel.y * sdt;
    if (box(p.x, ny, p.z)) {
      if (b.vel.y < 0) {
        let y = ny;
        for (let k = 0; k < 16 && box(p.x, y, p.z); k++) y = Math.floor(y * Q + 1) / Q;
        p.y = y;
        if (!b.onGround) landedVel = b.vel.y;
        b.onGround = true;
      }
      b.vel.y = 0;
    } else {
      p.y = ny;
      b.onGround = b.vel.y <= 0 && box(p.x, p.y - 0.03, p.z);
    }
    const nx = p.x + b.vel.x * sdt;
    if (box(nx, p.y, p.z)) { if (tryStep(nx, p.z)) p.x = nx; else { b.vel.x = 0; blocked = true; } }
    else p.x = nx;
    const nz = p.z + b.vel.z * sdt;
    if (box(p.x, p.y, nz)) { if (tryStep(p.x, nz)) p.z = nz; else { b.vel.z = 0; blocked = true; } }
    else p.z = nz;
  }
  return { blocked, landedVel };
}
