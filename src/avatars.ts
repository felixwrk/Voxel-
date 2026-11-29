import * as THREE from 'three';
import { buildHumanoid, Humanoid, playerSpec, CH_SCALE } from './characters';
import { getModelGeometry } from './models';
import { ITEMS, itemModelId } from './items';
import type { PlayerState } from './net';
import { makePropMaterial } from './lighting';
const _l: [number, number] = [0, 0];

/** attach the equipped item to a humanoid's right hand */
export function setHeldItem(h: Humanoid, item: string | null) {
  const cur = h.hand.userData.item ?? null;
  if (cur === item) return;
  h.hand.userData.item = item;
  h.hand.clear();
  if (!item || !ITEMS[item]) return;
  const kind = ITEMS[item].kind;
  const mesh = new THREE.Mesh(getModelGeometry(itemModelId(item)), h.material);
  if (kind === 'melee' || kind === 'pick' || kind === 'axe') { mesh.rotation.x = Math.PI / 2; mesh.scale.setScalar(0.62); }
  else if (kind === 'gun') { mesh.scale.setScalar(0.7); mesh.position.y = -0.02; }
  else { mesh.scale.setScalar(kind === 'block' ? 0.22 : 0.3); mesh.position.set(0, -0.08, 0.06); }
  h.hand.add(mesh);
}

export function nameplate(name: string, color = '#ffd27a'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px Trebuchet MS, sans-serif';
  const w = Math.min(250, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(20,12,6,0.72)';
  g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 46, 12); g.fill();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, color: new THREE.Color(1.5, 1.5, 1.5) }));
  s.scale.set(1.4, 0.35, 1);
  s.renderOrder = 11;
  return s;
}

/** animate a humanoid from movement speed / action timer */
export function animateHumanoid(h: Humanoid, t: number, walkPhase: number, speed: number, act: number, lookPitch = 0) {
  const sw = Math.min(1, speed / 4) * Math.sin(walkPhase) * 0.7;
  h.legL.rotation.x = sw;
  h.legR.rotation.x = -sw;
  h.armL.rotation.x = -sw * 0.8;
  h.torso.position.y = 12 * CH_SCALE + Math.abs(Math.sin(walkPhase)) * 0.03 * Math.min(1, speed / 4) + Math.sin(t * 1.8) * 0.006;
  h.head.rotation.x = -lookPitch * 0.6 + Math.sin(t * 0.8) * 0.03;
  if (act > 0) {
    const k = 1 - act; // 0..1
    h.armR.rotation.x = -1.9 * Math.sin(k * Math.PI) - 0.3;
    h.armR.rotation.z = 0.25 * Math.sin(k * Math.PI);
  } else {
    h.armR.rotation.x = speed > 0.5 ? sw * 0.8 - 0.25 : -0.35 + Math.sin(t * 1.2) * 0.04;
    h.armR.rotation.z = 0;
  }
}

export class RemoteAvatar {
  body: Humanoid;
  plate: THREE.Sprite;
  target = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  speed = 0;
  act = 0;
  walk = 0;
  t = Math.random() * 5;
  lastSeen = performance.now();
  constructor(public id: string, public name: string, color: number) {
    this.body = buildHumanoid(playerSpec(color), makePropMaterial(false, true), true);
    this.body.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.plate = nameplate(name);
    this.plate.position.y = this.body.height + 0.45;
    this.body.group.add(this.plate);
  }
  apply(s: PlayerState) {
    this.target.set(s.x, s.y, s.z);
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.speed = s.speed;
    if (s.act > 0 && this.act <= 0) this.act = 1;
    setHeldItem(this.body, s.item || null);
    this.lastSeen = performance.now();
    if (this.body.group.position.lengthSq() === 0) this.body.group.position.copy(this.target);
  }
  update(dt: number, world: { lightAt(x: number, y: number, z: number, o: [number, number]): [number, number] }) {
    this.t += dt;
    const g = this.body.group;
    g.position.lerp(this.target, Math.min(1, dt * 10));
    if (g.position.distanceTo(this.target) > 8) g.position.copy(this.target);
    let d = this.yaw + Math.PI - g.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    g.rotation.y += d * Math.min(1, dt * 10);
    this.walk += dt * this.speed * 2.2;
    this.act = Math.max(0, this.act - dt * 3);
    animateHumanoid(this.body, this.t, this.walk, this.speed, this.act, this.pitch);
    const [sky, bl] = world.lightAt(g.position.x, g.position.y, g.position.z, _l);
    this.body.material.userData.local.value.set(Math.max(sky, 0.18), Math.min(1, Math.sqrt(bl)));
  }
}
