import * as THREE from 'three';
import { getModelGeometry } from './models';
import { makeModelMaterial } from './lighting';
import { ITEMS, itemModelId } from './items';
import { VoxelModel, EMISSIVE } from './voxelmodel';

// ---------------------------------------------------------------------------
// First-person view model. Rendered in its own scene/camera after the world
// with a cleared depth buffer, so items never clip into walls.
// Every item has a calibrated grip (position + ordered rotations + scale) so
// sword blade, pickaxe tip and pistol barrel point toward the crosshair.
// ---------------------------------------------------------------------------

type Anim = 'swing' | 'swing2' | 'swing3' | 'shoot' | 'reload' | 'mine' | 'place' | 'eat' | 'equip' | null;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
type Rot = ['x' | 'y' | 'z', number];
interface Grip { pos: [number, number, number]; rot: Rot[]; scale: number; muzzle?: [number, number, number] }

const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
function quat(rots: Rot[]) {
  // rotations are applied to the model in list order (first = innermost)
  const q = new THREE.Quaternion();
  const t = new THREE.Quaternion();
  for (const [a, ang] of rots) { t.setFromAxisAngle(AX[a], ang); q.premultiply(t); }
  return q;
}

// Grip calibration (view space: x right, y up, -z forward)
const GRIPS: Record<string, Grip> = {
  // blade (+y in model) tilted forward/up toward the crosshair
  melee: { pos: [0.34, -0.36, -0.62], rot: [['y', 0.35], ['x', -0.95], ['y', 0.32], ['z', 0.08]], scale: 0.5 },
  // pickaxe/axe: head points forward, tip (+x in model) toward the crosshair
  pick: { pos: [0.36, -0.42, -0.62], rot: [['y', Math.PI / 2], ['x', -0.55], ['y', 0.38]], scale: 0.48 },
  axe: { pos: [0.36, -0.42, -0.62], rot: [['y', Math.PI / 2], ['x', -0.55], ['y', 0.38]], scale: 0.48 },
  // pistol: barrel (+z in model) → -z, slightly angled toward the screen centre
  gun: { pos: [0.27, -0.27, -0.5], rot: [['y', Math.PI], ['y', 0.12], ['x', 0.04]], scale: 0.46, muzzle: [0, 0.17, -0.5] },
  lantern: { pos: [0.3, -0.3, -0.55], rot: [['y', 0.5]], scale: 0.26 },
  block: { pos: [0.32, -0.3, -0.58], rot: [['y', 0.6], ['x', 0.25]], scale: 0.2 },
  food: { pos: [0.3, -0.29, -0.55], rot: [['y', 0.6], ['x', 0.3]], scale: 0.36 },
  hand: { pos: [0.34, -0.34, -0.6], rot: [], scale: 1 },
};

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private root = new THREE.Group();   // animation offsets
  private holder = new THREE.Group(); // grip transform
  private arm: THREE.Mesh;
  private itemMesh: THREE.Mesh | null = null;
  private mat = makeModelMaterial(false, { emissiveBoost: 2.4 });
  private flash: THREE.Mesh;
  private current = '\u0000';
  private grip: Grip = GRIPS.hand;
  anim: Anim = null;
  private t = 0;
  private dur = 1;
  private sway = new THREE.Vector2();
  private flashT = 0;
  mining = false;
  blockHold = 0; // 0..1 shield/parry pose
  private portrait = false;

  constructor() {
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.holder);
    // forearm: comes from the lower right edge and holds the item
    this.arm = new THREE.Mesh(getModelGeometry('arm'), this.mat);
    this.root.add(this.arm);
    const fm = new VoxelModel(6, 6, 6);
    fm.sphere(3, 3, 3, 3, 0xffd27a | EMISSIVE);
    fm.sphere(3, 3, 3, 1.6, 0xffffff | EMISSIVE);
    this.flash = new THREE.Mesh(fm.build(1 / 40, [3, 3, 3], 0), new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(4, 3, 2) }));
    this.flash.visible = false;
    this.root.add(this.flash);
  }

  setAspect(a: number) {
    this.portrait = a < 1;
    this.camera.aspect = a;
    this.camera.fov = this.portrait ? 72 : 60;
    this.camera.updateProjectionMatrix();
    this.current = '\u0000';
  }

  setItem(item: string | null) {
    const key = item ?? '';
    if (key === this.current) return;
    this.current = key;
    if (this.itemMesh) this.holder.remove(this.itemMesh);
    this.itemMesh = null;
    const def = item ? ITEMS[item] : null;
    let g: Grip = GRIPS.hand;
    if (def) {
      if (def.kind === 'melee') g = GRIPS.melee;
      else if (def.kind === 'pick') g = GRIPS.pick;
      else if (def.kind === 'axe') g = GRIPS.axe;
      else if (def.kind === 'gun') g = GRIPS.gun;
      else if (item === 'lantern' || item === 'torch' || item === 'candle') g = GRIPS.lantern;
      else if (def.kind === 'block') g = GRIPS.block;
      else g = GRIPS.food;
      const mesh = new THREE.Mesh(getModelGeometry(itemModelId(item!)), this.mat);
      mesh.quaternion.copy(quat(g.rot));
      mesh.scale.setScalar(g.scale * (this.portrait ? 0.78 : 1));
      this.itemMesh = mesh;
      this.holder.add(mesh);
    }
    this.grip = g;
    const px = this.portrait ? g.pos[0] * 0.55 : g.pos[0];
    this.holder.position.set(px, g.pos[1], g.pos[2]);
    // forearm reaches from the screen corner to the grip
    this.arm.position.set(px + 0.07, g.pos[1] - 0.08, g.pos[2] + 0.2);
    this.arm.quaternion.copy(quat([['y', Math.PI], ['x', 0.42], ['y', 0.38]]));
    this.arm.scale.setScalar(0.62);
    if (g.muzzle) this.flash.position.set(px + g.muzzle[0], g.pos[1] + g.muzzle[1], g.pos[2] + g.muzzle[2]);
    this.play('equip', 0.3);
  }

  play(a: Anim, dur: number) {
    this.anim = a;
    this.t = 0;
    this.dur = dur;
    if (a === 'shoot') this.flashT = 0.07;
  }
  get busy() {
    return this.anim === 'reload' || this.anim === 'eat';
  }

  update(dt: number, o: { bob: number; speed: number; lookDX: number; lookDY: number; sky: number; block: number; time: number; sprint: boolean }) {
    this.t += dt;
    const k = Math.min(1, this.t / this.dur);
    let px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0;
    // idle breathing
    const br = Math.sin(o.time * 1.6);
    py += br * 0.006;
    rx += br * 0.008;
    // walk sway (figure eight) + sprint tilt
    const move = Math.min(1, o.speed / 5);
    px += Math.sin(o.time * 0) + o.bob * 0.016 * move;
    py += -Math.abs(o.bob) * 0.02 * move;
    rz += o.bob * 0.03 * move;
    if (o.sprint) { rx += -0.12; ry += 0.25; px += 0.04; py -= 0.04; }
    // mouse sway (lags behind the camera)
    this.sway.x += (THREE.MathUtils.clamp(o.lookDX * 3, -0.3, 0.3) - this.sway.x) * Math.min(1, dt * 7);
    this.sway.y += (THREE.MathUtils.clamp(o.lookDY * 3, -0.3, 0.3) - this.sway.y) * Math.min(1, dt * 7);
    px -= this.sway.x * 0.12; py += this.sway.y * 0.1; ry -= this.sway.x * 0.4;

    const sn = Math.sin(k * Math.PI);
    switch (this.anim) {
      case 'swing': {
        // wind up to the right, then slash across toward the crosshair
        const wind = k < 0.22 ? k / 0.22 : 1 - Math.min(1, (k - 0.22) / 0.4);
        const slash = k < 0.22 ? 0 : Math.sin(Math.min(1, (k - 0.22) / 0.78) * Math.PI);
        rz += 0.35 * wind - 0.9 * slash;
        rx += 0.25 * wind - 0.55 * slash;
        ry += 0.3 * slash;
        px += 0.05 * wind - 0.2 * slash;
        pz += -0.1 * slash;
        break;
      }
      case 'swing2': {
        // backhand: left → right
        const wind = k < 0.2 ? k / 0.2 : 1 - Math.min(1, (k - 0.2) / 0.4);
        const slash = k < 0.2 ? 0 : Math.sin(Math.min(1, (k - 0.2) / 0.8) * Math.PI);
        rz += -0.45 * wind + 0.9 * slash;
        ry += -0.4 * wind + 0.2 * slash;
        px += -0.18 * wind + 0.1 * slash;
        rx += -0.3 * slash;
        pz += -0.1 * slash;
        break;
      }
      case 'swing3': {
        // overhead finisher
        const wind = k < 0.3 ? k / 0.3 : 1 - Math.min(1, (k - 0.3) / 0.3);
        const slam = k < 0.3 ? 0 : Math.sin(Math.min(1, (k - 0.3) / 0.7) * Math.PI);
        rx += 0.8 * wind - 1.25 * slam;
        py += 0.12 * wind - 0.08 * slam;
        pz += -0.16 * slam;
        px += -0.08 * slam;
        break;
      }
      case 'mine':
      case 'place': {
        rx += -0.75 * sn;
        pz += -0.08 * sn;
        py += -0.05 * sn;
        break;
      }
      case 'shoot':
        rx += 0.3 * Math.exp(-k * 7);
        pz += 0.08 * Math.exp(-k * 9);
        py += 0.02 * Math.exp(-k * 7);
        break;
      case 'reload':
        rx += 0.8 * sn;
        rz += -0.5 * sn;
        py += -0.1 * sn;
        if (k > 0.4 && k < 0.65) ry += Math.sin((k - 0.4) * 40) * 0.12;
        break;
      case 'eat': {
        const s = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (k > 0.85 ? (1 - k) / 0.15 : 1);
        px += -0.22 * s; py += 0.12 * s + Math.sin(k * 40) * 0.015 * s; pz += 0.15 * s; rx += 0.3 * s;
        break;
      }
      case 'equip':
        py += -0.35 * (1 - k) * (1 - k);
        rx += 0.5 * (1 - k);
        break;
    }
    if (this.blockHold > 0) {
      const b = this.blockHold;
      rz += 1.25 * b; rx += 0.25 * b; px += -0.2 * b; py += 0.1 * b; ry += -0.35 * b;
    }
    if (k >= 1 && this.anim) {
      if (this.anim === 'mine' && this.mining) this.play('mine', 0.32);
      else this.anim = null;
    }
    // rotate around the grip so animations pivot at the hand
    const gp = this.holder.position;
    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, ry, rz);
    this.root.position.add(_a.copy(gp).sub(_b.copy(gp).applyEuler(this.root.rotation)));
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) this.flash.rotation.z = Math.random() * 6;
    this.mat.uniforms.uLocalLight.value.set(Math.max(0.22, o.sky), Math.min(1, Math.sqrt(o.block) + 0.15 + (this.flashT > 0 ? 1 : 0)));
  }
}
