import * as THREE from 'three';
import type { World } from './world';

// AABB physics against the mini-voxel grid (0.25 units). Small steps of up to
// half a block are climbed automatically so smooth mini-voxel slopes feel natural.

export interface Body {
  pos: THREE.Vector3; // feet centre
  vel: THREE.Vector3;
  hw: number;
  h: number;
  onGround: boolean;
}

const Q = 4;
function collides(w: World, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const ax = Math.floor(x0 * Q), bx = Math.floor(x1 * Q);
  const ay = Math.floor(y0 * Q), by = Math.floor(y1 * Q);
  const az = Math.floor(z0 * Q), bz = Math.floor(z1 * Q);
  for (let y = ay; y <= by; y++)
    for (let z = az; z <= bz; z++)
      for (let x = ax; x <= bx; x++) if (w.isSolidMini(x, y, z)) return true;
  return false;
}

export function moveBody(w: World, b: Body, dt: number, autoStep = false): { blocked: boolean; landedVel: number } {
  const e = 0.001;
  let blocked = false;
  let landedVel = 0;
  const p = b.pos;
  const steps = Math.ceil(((Math.abs(b.vel.x) + Math.abs(b.vel.y) + Math.abs(b.vel.z)) * dt) / 0.2) || 1;
  const sdt = dt / steps;
  const box = (x: number, y: number, z: number) => collides(w, x - b.hw + e, y + e, z - b.hw + e, x + b.hw - e, y + b.h - e, z + b.hw - e);
  const tryStep = (nx: number, nz: number): boolean => {
    if (!b.onGround) return false;
    for (const s of autoStep ? [0.25, 0.5, 0.75, 1.0] : [0.25, 0.5]) {
      if (!box(nx, p.y + s, nz) && !box(p.x, p.y + s, p.z)) {
        p.y += s;
        return true;
      }
    }
    return false;
  };
  for (let s = 0; s < steps; s++) {
    // Y
    const ny = p.y + b.vel.y * sdt;
    if (box(p.x, ny, p.z)) {
      if (b.vel.y < 0) {
        p.y = Math.floor(ny * Q + 1) / Q;
        if (box(p.x, p.y, p.z)) p.y = Math.ceil(ny * Q) / Q;
        if (!b.onGround) landedVel = b.vel.y;
        b.onGround = true;
      } else {
        p.y = Math.ceil((ny + b.h) * Q - 1) / Q - b.h - e;
      }
      b.vel.y = 0;
    } else {
      p.y = ny;
      b.onGround = false;
      if (b.vel.y <= 0 && box(p.x, p.y - 0.02, p.z)) b.onGround = true;
    }
    // X
    const nx = p.x + b.vel.x * sdt;
    if (box(nx, p.y, p.z)) {
      if (tryStep(nx, p.z)) p.x = nx;
      else { b.vel.x = 0; blocked = true; }
    } else p.x = nx;
    // Z
    const nz = p.z + b.vel.z * sdt;
    if (box(p.x, p.y, nz)) {
      if (tryStep(p.x, nz)) p.z = nz;
      else { b.vel.z = 0; blocked = true; }
    } else p.z = nz;
  }
  return { blocked, landedVel };
}
