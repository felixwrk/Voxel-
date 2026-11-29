import * as THREE from 'three';
import type { Game } from './game';
import { moveBody, Body } from './physics';
import { B } from './blocks';
import { sfx } from './audio';

export class Player implements Body {
  pos = new THREE.Vector3(0, 27, 6);
  vel = new THREE.Vector3();
  hw = 0.3;
  h = 1.8;
  eye = 1.62;
  onGround = false;
  yaw = Math.PI;
  pitch = 0;
  hp = 100;
  maxHp = 100;
  food = 94;
  inWater = false;
  headInWater = false;
  sprinting = false;
  hurtFlash = 0;
  private bobT = 0;
  bob = 0;
  private landDip = 0;
  private stepT = 0;
  private foodT = 0;
  private regenT = 0;
  private starveT = 0;
  fovKick = 0;
  invuln = 0;

  constructor(private game: Game) {}

  get eyePos() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eye, this.pos.z);
  }
  lookDir(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  damage(amount: number, dir?: THREE.Vector3) {
    if (this.invuln > 0 || this.game.godMode) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtFlash = 1;
    this.invuln = 0.35;
    sfx.hurt();
    if (dir) { this.vel.x += dir.x * 7; this.vel.z += dir.z * 7; this.vel.y = Math.max(this.vel.y, 4); }
    if (this.hp <= 0) this.game.onDeath();
  }
  heal(n: number) { this.hp = Math.min(this.maxHp, this.hp + n); }
  feed(n: number) { this.food = Math.min(100, this.food + n); }

  update(dt: number) {
    const g = this.game;
    const inp = g.input;
    const w = g.world;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.8);

    this.yaw -= inp.lookDX;
    this.pitch = THREE.MathUtils.clamp(this.pitch - inp.lookDY, -1.55, 1.55);
    inp.lookDX = inp.lookDY = 0;

    this.inWater = w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.4), Math.floor(this.pos.z)) === B.WATER;
    this.headInWater = w.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + this.eye), Math.floor(this.pos.z)) === B.WATER;

    // movement
    let mx = inp.moveX, mz = inp.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    this.sprinting = inp.sprint && mz > 0.3 && this.food > 6;
    const speed = this.inWater ? 2.6 : this.sprinting ? 6.4 : 4.4;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const tvx = (fx * mz + rx * mx) * speed, tvz = (fz * mz + rz * mx) * speed;
    const acc = this.onGround ? 14 : this.inWater ? 6 : 4;
    this.vel.x += (tvx - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (tvz - this.vel.z) * Math.min(1, acc * dt);

    if (this.inWater) {
      this.vel.y -= 7 * dt;
      if (inp.jump) this.vel.y = Math.min(this.vel.y + 22 * dt, 3.6);
      this.vel.y = Math.max(this.vel.y, -3.5);
    } else {
      this.vel.y -= 27 * dt;
      if (inp.jump && this.onGround) { this.vel.y = 8.8; this.onGround = false; }
      this.vel.y = Math.max(this.vel.y, -50);
    }
    const res = moveBody(w, this, dt, g.settings.autoStep);
    if (res.landedVel < -4) this.landDip = Math.min(0.15, -res.landedVel * 0.01);
    if (res.landedVel < -15 && !this.inWater) this.damage(Math.round((-res.landedVel - 15) * 2.5));
    if (this.pos.y < -10) { this.pos.set(0, 30, 6); this.vel.set(0, 0, 0); }

    // head bob
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.5) {
      this.bobT += dt * hs * 1.85;
      this.stepT -= dt * hs;
      if (this.stepT <= 0) { this.stepT = 2.1; sfx.step(false); }
    } else this.bobT += (Math.round(this.bobT / Math.PI) * Math.PI - this.bobT) * Math.min(1, dt * 8);
    this.bob = g.settings.headBob ? Math.sin(this.bobT) : 0;
    this.landDip *= Math.exp(-dt * 8);
    this.fovKick += ((this.sprinting ? 8 : 0) - this.fovKick) * Math.min(1, dt * 6);

    // food / regeneration
    this.foodT += dt * (this.sprinting ? 3 : 1);
    if (this.foodT > 40) { this.foodT = 0; this.food = Math.max(0, this.food - 1); }
    if (this.food <= 0) { this.starveT += dt; if (this.starveT > 4) { this.starveT = 0; this.damage(2); } }
    if (this.food > 60 && this.hp < this.maxHp) { this.regenT += dt; if (this.regenT > 2.5) { this.regenT = 0; this.hp = Math.min(this.maxHp, this.hp + 1); this.food = Math.max(0, this.food - 0.25); } }

    // camera
    const cam = g.camera;
    const bobAmt = Math.min(1, hs / 5);
    cam.position.set(this.pos.x + Math.cos(this.yaw) * this.bob * 0.03 * bobAmt, this.pos.y + this.eye - this.landDip + Math.abs(this.bob) * 0.06 * bobAmt, this.pos.z - Math.sin(this.yaw) * this.bob * 0.03 * bobAmt);
    cam.rotation.set(this.pitch, this.yaw, Math.sin(this.bobT) * 0.004 * bobAmt * (g.settings.headBob ? 1 : 0), 'YXZ');
    const fov = g.settings.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  serialize() {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, hp: this.hp, food: this.food };
  }
  load(d: { x: number; y: number; z: number; yaw: number; pitch: number; hp: number; food: number }) {
    this.pos.set(d.x, d.y, d.z);
    this.yaw = d.yaw; this.pitch = d.pitch; this.hp = d.hp; this.food = d.food;
  }
}
