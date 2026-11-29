import * as THREE from 'three';
import { getModelGeometry } from './models';
import { makeModelMaterial, LU } from './lighting';
import { ITEMS, itemModelId } from './items';
import { VoxelModel, EMISSIVE } from './voxelmodel';

type Anim = 'swing' | 'shoot' | 'reload' | 'mine' | 'place' | 'eat' | 'equip' | null;

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  private root = new THREE.Group();
  private hand = new THREE.Group();
  private arm: THREE.Mesh;
  private itemHolder = new THREE.Group();
  private itemMesh: THREE.Mesh | null = null;
  private mat = makeModelMaterial(false, { emissiveBoost: 2.4 });
  private flash: THREE.Mesh;
  private current = '';
  anim: Anim = null;
  private t = 0;
  private dur = 1;
  private swayX = 0;
  private swayY = 0;
  private flashT = 0;
  mining = false;
  private mineT = 0;

  constructor() {
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.hand);
    this.arm = new THREE.Mesh(getModelGeometry('arm'), this.mat);
    this.arm.rotation.set(0.1, Math.PI - 0.25, 0.1);
    this.arm.position.set(0.04, -0.03, 0.06);
    this.hand.add(this.arm, this.itemHolder);
    this.hand.position.set(0.3, -0.3, -0.58);
    this.hand.scale.setScalar(0.62);
    const fm = new VoxelModel(6, 6, 6);
    fm.sphere(3, 3, 3, 3, 0xffd27a | EMISSIVE);
    fm.sphere(3, 3, 3, 1.6, 0xffffff | EMISSIVE);
    this.flash = new THREE.Mesh(fm.build(1 / 40, [3, 3, 3], 0), new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(4, 3, 2) }));
    this.flash.visible = false;
    this.itemHolder.add(this.flash);
  }

  setAspect(a: number) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    // keep the hand in the lower right corner on portrait phones
    const portrait = a < 1;
    this.hand.position.set(portrait ? 0.16 : 0.3, portrait ? -0.36 : -0.3, portrait ? -0.7 : -0.58);
  }

  setItem(item: string | null) {
    const key = item ?? '';
    if (key === this.current) return;
    this.current = key;
    if (this.itemMesh) this.itemHolder.remove(this.itemMesh);
    this.itemMesh = null;
    this.flash.visible = false;
    this.itemHolder.rotation.set(0, 0, 0);
    this.itemHolder.position.set(0, 0, 0);
    this.itemHolder.scale.setScalar(1);
    if (item) {
      const def = ITEMS[item];
      const mesh = new THREE.Mesh(getModelGeometry(itemModelId(item)), this.mat);
      this.itemMesh = mesh;
      this.itemHolder.add(mesh);
      switch (def?.kind) {
        case 'melee':
          mesh.rotation.set(-0.95, 0.25, -0.35);
          mesh.scale.setScalar(0.72);
          break;
        case 'gun':
          mesh.rotation.set(0.08, Math.PI + 0.55, -0.1);
          mesh.scale.setScalar(0.8);
          mesh.position.set(0.02, 0.04, 0.02);
          this.flash.position.set(-0.32, 0.12, -0.55);
          break;
        case 'pick':
        case 'axe':
          mesh.rotation.set(-0.55, 0.35, 0.55);
          mesh.scale.setScalar(0.7);
          mesh.position.set(0.02, -0.05, 0);
          break;
        default: {
          const isLantern = item === 'lantern' || item === 'torch' || item === 'candle';
          mesh.scale.setScalar(isLantern ? 0.3 : def?.kind === 'block' ? 0.22 : 0.42);
          mesh.rotation.set(0, 0.5, 0);
          mesh.position.set(-0.04, isLantern ? -0.02 : 0.04, -0.06);
        }
      }
    }
    this.play('equip', 0.28);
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

  update(dt: number, opts: { bob: number; speed: number; lookDX: number; lookDY: number; sky: number; block: number; time: number }) {
    this.t += dt;
    const k = Math.min(1, this.t / this.dur);
    let px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0;
    // idle sway & bob
    this.swayX += (opts.lookDX * 2 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (opts.lookDY * 2 - this.swayY) * Math.min(1, dt * 8);
    const b = opts.bob * Math.min(1, opts.speed / 5);
    px += Math.sin(opts.time * 1.3) * 0.004 + b * 0.018 - this.swayX * 0.4;
    py += Math.abs(b) * -0.022 + Math.sin(opts.time * 1.7) * 0.004 + this.swayY * 0.3;
    switch (this.anim) {
      case 'swing': {
        const s = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
        const sweep = k < 0.25 ? -k / 0.25 * 0.3 : Math.sin(((k - 0.25) / 0.75) * Math.PI) * 1;
        rz = 0.6 * s - sweep * 1.2;
        rx = -0.9 * Math.sin(k * Math.PI);
        px += -0.22 * Math.sin(k * Math.PI);
        py += 0.06 * Math.sin(k * Math.PI);
        pz += -0.12 * Math.sin(k * Math.PI);
        break;
      }
      case 'shoot':
        rx = 0.35 * Math.exp(-k * 6);
        pz = 0.09 * Math.exp(-k * 7);
        py += 0.03 * Math.exp(-k * 6);
        break;
      case 'reload': {
        const s = Math.sin(k * Math.PI);
        rx = 0.9 * s;
        rz = -0.6 * s;
        py += -0.12 * s;
        px += -0.08 * s;
        if (k > 0.4 && k < 0.6) ry = Math.sin((k - 0.4) * 30) * 0.15;
        break;
      }
      case 'mine':
      case 'place': {
        const s = Math.sin(k * Math.PI);
        rx = -0.9 * s;
        pz = -0.1 * s;
        py += -0.04 * s;
        break;
      }
      case 'eat': {
        const s = Math.sin(Math.min(1, k * 1.5) * Math.PI * 0.5) * (k > 0.85 ? (1 - k) / 0.15 : 1);
        px += -0.3 * s;
        py += 0.12 * s + Math.sin(k * 40) * 0.02 * s;
        pz += 0.2 * s;
        rx = 0.4 * s;
        break;
      }
      case 'equip':
        py += -0.4 * (1 - k) * (1 - k);
        rx = 0.6 * (1 - k);
        break;
    }
    if (k >= 1 && this.anim) {
      if (this.anim === 'mine' && this.mining) this.play('mine', 0.3);
      else this.anim = null;
    }
    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, ry, rz);
    // muzzle flash
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) this.flash.rotation.z = Math.random() * 6;
    this.mat.uniforms.uLocalLight.value.set(Math.max(0.62, opts.sky), Math.min(1, Math.sqrt(opts.block) + 0.15 + (this.flashT > 0 ? 1 : 0)));
    void LU;
  }
}
