import * as THREE from 'three';
import type { Game } from './game';
import { moveBody, Body } from './physics';
import { B } from './blocks';
import { sfx } from './audio';

export class Player implements Body {
  pos = new THREE.Vector3(-12.5, 8, -9.5);
  vel = new THREE.Vector3();
  hw = 0.3;
  h = 1.8;
  eye = 1.62;
  onGround = false;
  yaw = Math.PI;
  pitch = 0;
  hp = 100;
  maxHp = 100;
  stamina = 100;
  inWater = false;
  headInWater = false;
  sprinting = false;
  blocking = false;
  dead = false;
  hurtFlash = 0;
  blockFlash = 0;
  dodgeT = 0;
  private dodgeDir = new THREE.Vector3();
  private staminaDelay = 0;
  private bobT = 0;
  bob = 0;
  private landDip = 0;
  private stepT = 0;
  fovKick = 0;
  invuln = 0;
  private _eye = new THREE.Vector3();
  private _d = new THREE.Vector3();

  constructor(private game: Game) {}

  /** eye position (shared vector – copy if you keep it) */
  get eyePos() {
    return this._eye.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
  }
  lookDir(out = this._d) {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  useStamina(n: number) {
    if (this.stamina < n) return false;
    this.stamina -= n;
    this.staminaDelay = 0.9;
    return true;
  }

  /** dir = direction from the attacker towards the player (horizontal) */
  damage(amount: number, dir?: THREE.Vector3, _src = '') {
    if (this.dead || this.invuln > 0 || this.dodgeT > 0 || this.game.godMode) return;
    if (this.blocking && dir) {
      // blocked if the hit comes from the front
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      if (fx * -dir.x + fz * -dir.z > 0.35 && this.useStamina(amount * 1.1)) {
        this.blockFlash = 0.25;
        sfx.block();
        this.vel.x += dir.x * 3; this.vel.z += dir.z * 3;
        this.game.onBlocked();
        return;
      }
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hurtFlash = 1;
    this.invuln = 0.45;
    this.game.shakeCam(0.25);
    sfx.hurt();
    if (dir) { this.vel.x += dir.x * 7; this.vel.z += dir.z * 7; this.vel.y = Math.max(this.vel.y, 4); }
    if (this.hp <= 0) { this.dead = true; this.game.onDeath(); }
  }
  heal(n: number) { this.hp = Math.min(this.maxHp, this.hp + n); }

  dodge() {
    if (this.dodgeT > 0 || !this.onGround || this.dead) return false;
    if (!this.useStamina(22)) return false;
    const inp = this.game.input;
    let mx = inp.moveX, mz = inp.moveZ;
    if (Math.hypot(mx, mz) < 0.2) { mx = 0; mz = -1; } // backstep
    const l = Math.hypot(mx, mz);
    mx /= l; mz /= l;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    this.dodgeDir.set(fx * mz + rx * mx, 0, fz * mz + rz * mx);
    this.dodgeT = 0.32;
    this.vel.y = 3.2;
    this.onGround = false;
    sfx.swing();
    return true;
  }

  update(dt: number) {
    const g = this.game;
    const inp = g.input;
    const w = g.world;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.8);
    this.blockFlash = Math.max(0, this.blockFlash - dt);
    this.dodgeT = Math.max(0, this.dodgeT - dt);

    this.yaw -= inp.lookDX;
    this.pitch = THREE.MathUtils.clamp(this.pitch - inp.lookDY, -1.55, 1.55);
    inp.lookDX = inp.lookDY = 0;
    if (this.dead) { this.vel.x *= 0.9; this.vel.z *= 0.9; }

    this.inWater = w.materialAt(this.pos.x, this.pos.y + 0.4, this.pos.z) === B.WATER;
    this.headInWater = w.materialAt(this.pos.x, this.pos.y + this.eye, this.pos.z) === B.WATER;

    // movement
    let mx = this.dead ? 0 : inp.moveX, mz = this.dead ? 0 : inp.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    this.sprinting = inp.sprint && mz > 0.3 && this.stamina > 2 && !this.blocking;
    let speed = this.inWater ? 2.6 : this.sprinting ? 6.6 : 4.4;
    if (this.blocking) speed = 2.0;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let tvx = (fx * mz + rx * mx) * speed, tvz = (fz * mz + rz * mx) * speed;
    if (this.dodgeT > 0) { tvx = this.dodgeDir.x * 13; tvz = this.dodgeDir.z * 13; }
    const acc = this.dodgeT > 0 ? 30 : this.onGround ? 14 : this.inWater ? 6 : 4;
    this.vel.x += (tvx - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (tvz - this.vel.z) * Math.min(1, acc * dt);

    if (this.inWater) {
      this.vel.y -= 7 * dt;
      if (inp.jump) this.vel.y = Math.min(this.vel.y + 22 * dt, 3.6);
      this.vel.y = Math.max(this.vel.y, -3.5);
    } else {
      this.vel.y -= 27 * dt;
      if (inp.jump && this.onGround && !this.dead && this.dodgeT <= 0) { this.vel.y = 8.4; this.onGround = false; }
      this.vel.y = Math.max(this.vel.y, -50);
    }
    const res = moveBody(w, this, dt, g.settings.autoStep);
    if (res.landedVel < -4) this.landDip = Math.min(0.15, -res.landedVel * 0.01);
    if (res.landedVel < -17 && !this.inWater) this.damage(Math.round((-res.landedVel - 17) * 2.5));
    if (this.pos.y < -42) g.respawnAtCheckpoint();

    // stamina
    if (this.sprinting && Math.hypot(this.vel.x, this.vel.z) > 3) { this.stamina = Math.max(0, this.stamina - dt * 14); this.staminaDelay = 0.6; }
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0) this.stamina = Math.min(100, this.stamina + dt * (this.blocking ? 10 : 30));

    // head bob
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.5) {
      this.bobT += dt * hs * 1.85;
      this.stepT -= dt * hs;
      if (this.stepT <= 0) { this.stepT = 2.1; sfx.step(false); }
    } else this.bobT += (Math.round(this.bobT / Math.PI) * Math.PI - this.bobT) * Math.min(1, dt * 8);
    this.bob = g.settings.headBob ? Math.sin(this.bobT) : 0;
    this.landDip *= Math.exp(-dt * 8);
    this.fovKick += ((this.sprinting ? 8 : this.dodgeT > 0 ? 6 : 0) - this.fovKick) * Math.min(1, dt * 6);

    // camera
    const cam = g.camera;
    const bobAmt = Math.min(1, hs / 5);
    const sh = g.camShake;
    const sx = sh > 0 ? (Math.random() - 0.5) * sh * 0.25 : 0, sy = sh > 0 ? (Math.random() - 0.5) * sh * 0.25 : 0;
    const deadDrop = this.dead ? 1.1 : 0;
    cam.position.set(this.pos.x + Math.cos(this.yaw) * this.bob * 0.03 * bobAmt + sx, this.pos.y + this.eye - this.landDip + Math.abs(this.bob) * 0.06 * bobAmt + sy - deadDrop, this.pos.z - Math.sin(this.yaw) * this.bob * 0.03 * bobAmt);
    cam.rotation.set(this.pitch, this.yaw, Math.sin(this.bobT) * 0.004 * bobAmt * (g.settings.headBob ? 1 : 0) + (this.dead ? 0.5 : 0) + (this.dodgeT > 0 ? Math.sin(this.dodgeT * 10) * 0.04 : 0), 'YXZ');
    const fov = g.settings.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  serialize() {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, hp: this.hp };
  }
  load(d: { x: number; y: number; z: number; yaw: number; pitch: number; hp: number }) {
    this.pos.set(d.x, d.y, d.z);
    this.yaw = d.yaw; this.pitch = d.pitch; this.hp = Math.max(30, d.hp);
  }
}
