import * as THREE from 'three';
import { VoxelModel, EMISSIVE, buildGreedy } from './voxelmodel';
import { hash3 } from './noise';

// ---------------------------------------------------------------------------
// "Der Wächter der Tiefe" – a 5 m mini-voxel stone colossus (0.125 m voxels)
// ---------------------------------------------------------------------------
const STONE = [0x7a7484, 0x8a8494, 0x6c6676, 0x958fa0];
const s = 1 / 8;
const stone = (x: number, y: number, z: number) => STONE[Math.floor(hash3(x >> 1, y >> 1, z >> 1, 31) * STONE.length)];

export interface BossRig {
  root: THREE.Group; body: THREE.Group; head: THREE.Mesh; armL: THREE.Group; armR: THREE.Group; legL: THREE.Mesh; legR: THREE.Mesh; core: THREE.Mesh;
  meshes: THREE.Mesh[];
}

export function buildBoss(mat: THREE.Material, coreMat: THREE.Material): BossRig {
  const mk = (m: VoxelModel, pivot: [number, number, number], material = mat) => new THREE.Mesh(buildGreedy(m, s, pivot), material);
  // torso 20 wide, 16 tall, 12 deep
  const torso = new VoxelModel(22, 18, 14);
  torso.box(1, 0, 1, 20, 17, 12, stone);
  torso.box(0, 10, 0, 21, 17, 13, stone);
  torso.clear(8, 6, 13, 13, 11, 13);
  for (let x = 0; x < 22; x += 3) torso.set(x, 17, 6, 0x6a6a78);
  // crystals on the shoulders
  for (const cx of [2, 19]) for (let y = 18; y < 18; y++) void cy(y, cx);
  const head = new VoxelModel(10, 9, 10);
  head.box(0, 0, 0, 9, 8, 9, stone);
  head.box(1, 4, 9, 3, 5, 9, 0xff5a2a | EMISSIVE).box(6, 4, 9, 8, 5, 9, 0xff5a2a | EMISSIVE);
  head.box(0, 7, 0, 9, 8, 9, 0x3a3644);
  head.box(-1, 6, 3, 0, 9, 6, 0x6ac8ff | EMISSIVE);
  const arm = () => {
    const a = new VoxelModel(8, 22, 8);
    a.box(1, 6, 1, 6, 21, 6, stone);
    a.box(0, 0, 0, 7, 7, 7, stone); // fist
    a.box(0, 3, 7, 7, 4, 7, 0x2e2a34);
    a.box(2, 16, 0, 5, 18, 0, 0x6ac8ff | EMISSIVE);
    return a;
  };
  const leg = new VoxelModel(8, 14, 8);
  leg.box(0, 0, 0, 7, 13, 7, stone);
  leg.box(0, 0, 7, 7, 1, 8, 0x3a3644);
  const coreM = new VoxelModel(6, 6, 2);
  coreM.box(0, 0, 0, 5, 5, 1, 0xff7a3a | EMISSIVE);
  coreM.box(1, 1, 1, 4, 4, 1, 0xffe0a0 | EMISSIVE);

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 14 * s;
  root.add(body);
  const torsoM = mk(torso, [11, 0, 7]);
  body.add(torsoM);
  const headM = mk(head, [5, 0, 5]);
  headM.position.y = 18 * s;
  body.add(headM);
  const core = new THREE.Mesh(coreM.build(s, [3, 3, 0], 0), coreMat);
  core.position.set(0, 8.5 * s, 6.6 * s);
  body.add(core);
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-12.5 * s, 16 * s, 0);
  armR.position.set(12.5 * s, 16 * s, 0);
  const aL = mk(arm(), [4, 21, 4]), aR = mk(arm(), [4, 21, 4]);
  armL.add(aL); armR.add(aR);
  body.add(armL, armR);
  const legL = mk(leg, [4, 14, 4]), legR = mk(leg, [4, 14, 4]);
  legL.position.set(-5 * s, 14 * s, 0);
  legR.position.set(5 * s, 14 * s, 0);
  root.add(legL, legR);
  // shoulder crystals
  for (const sx of [-1, 1]) {
    const c = new VoxelModel(6, 12, 6);
    for (let y = 0; y < 12; y++) c.cylY(3, 3, Math.max(0.6, 2.8 - y * 0.22), y, y, 0x6ac8ff | EMISSIVE);
    const cm = new THREE.Mesh(c.build(s, [3, 0, 3], 0), mat);
    cm.position.set(sx * 8 * s, 18 * s, -2 * s);
    cm.rotation.z = -sx * 0.35;
    body.add(cm);
  }
  return { root, body, head: headM, armL, armR, legL, legR, core, meshes: [torsoM, headM, aL, aR, legL, legR] };
}
function cy(_y: number, _x: number) { return 0; }
