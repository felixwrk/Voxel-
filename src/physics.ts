import * as THREE from 'three';
import type { World } from './world';

export interface Body {
  pos: THREE.Vector3; // feet centre
  vel: THREE.Vector3;
  hw: number; // half width
  h: number;  // height
  onGround: boolean;
}

function collides(w: World, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  for (let x = Math.floor(x0); x <= Math.floor(x1); x++)
    for (let y = Math.floor(y0); y <= Math.floor(y1); y++)
      for (let z = Math.floor(z0); z <= Math.floor(z1); z++) if (w.isSolid(x, y, z)) return true;
  return false;
}

/** Axis separated AABB movement against voxel grid. Returns horizontal blocked flag. */
export function moveBody(w: World, b: Body, dt: number, autoStep = false): { blocked: boolean; landedVel: number } {
  const e = 0.001;
  let blocked = false;
  let landedVel = 0;
  const p = b.pos;
  const steps = Math.ceil((Math.abs(b.vel.x) + Math.abs(b.vel.y) + Math.abs(b.vel.z)) * dt / 0.4) || 1;
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    // Y
    let ny = p.y + b.vel.y * sdt;
    if (collides(w, p.x - b.hw + e, ny, p.z - b.hw + e, p.x + b.hw - e, ny + b.h - e, p.z + b.hw - e)) {
      if (b.vel.y < 0) {
        ny = Math.floor(ny) + 1;
        if (!b.onGround) landedVel = b.vel.y;
        b.onGround = true;
      } else ny = Math.ceil(ny + b.h) - 1 - b.h - e;
      b.vel.y = 0;
    } else b.onGround = false;
    p.y = ny;
    // X
    const nx = p.x + b.vel.x * sdt;
    if (collides(w, nx - b.hw, p.y + e, p.z - b.hw + e, nx + b.hw, p.y + b.h - e, p.z + b.hw - e)) {
      if (autoStep && b.onGround && !collides(w, nx - b.hw, p.y + 1 + e, p.z - b.hw + e, nx + b.hw, p.y + 1 + b.h - e, p.z + b.hw - e)) {
        p.y += 1;
        p.x = nx;
      } else { b.vel.x = 0; blocked = true; }
    } else p.x = nx;
    // Z
    const nz = p.z + b.vel.z * sdt;
    if (collides(w, p.x - b.hw + e, p.y + e, nz - b.hw, p.x + b.hw - e, p.y + b.h - e, nz + b.hw)) {
      if (autoStep && b.onGround && !collides(w, p.x - b.hw + e, p.y + 1 + e, nz - b.hw, p.x + b.hw - e, p.y + 1 + b.h - e, nz + b.hw)) {
        p.y += 1;
        p.z = nz;
      } else { b.vel.z = 0; blocked = true; }
    } else p.z = nz;
  }
  return { blocked, landedVel };
}

export function overlapsBlock(b: Body, x: number, y: number, z: number) {
  return x + 1 > b.pos.x - b.hw && x < b.pos.x + b.hw && y + 1 > b.pos.y && y < b.pos.y + b.h && z + 1 > b.pos.z - b.hw && z < b.pos.z + b.hw;
}
