import * as THREE from 'three';
import { VoxelModel, C, EMISSIVE, noisy } from './voxelmodel';
import { makeModelMaterial } from './lighting';

// ---------------------------------------------------------------------------
// Micro-voxel characters: humanoid NPCs built from animated parts and
// bouncy Ooze monsters. Scale: 20 micro-voxels = 1 block.
// ---------------------------------------------------------------------------

export const CH_SCALE = 1 / 17.5;

export interface CharSpec {
  skin: number; hair: number; shirt: number; pants: number; shoes: number;
  paint?: (p: { head: VoxelModel; torso: VoxelModel; armL: VoxelModel; armR: VoxelModel; legL: VoxelModel; legR: VoxelModel }) => void;
  held?: 'staff' | 'spear' | 'hammer' | 'map' | 'mug' | 'blade';
}

export interface Humanoid {
  group: THREE.Group;
  hand: THREE.Group;
  head: THREE.Object3D; torso: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D; legL: THREE.Object3D; legR: THREE.Object3D;
  material: THREE.Material & { uniforms?: Record<string, THREE.IUniform> };
  height: number;
}

function face(head: VoxelModel, skin: number, eye = 0x2a2a3a) {
  // front face at z = 9
  const z = 9;
  head.box(2, 4, z, 3, 5, z, 0xffffff).set(3, 4, z, eye).set(3, 5, z, eye);
  head.box(6, 4, z, 7, 5, z, 0xffffff).set(6, 4, z, eye).set(6, 5, z, eye);
  head.box(2, 6, z, 3, 6, z, 0x5a3a2a).box(6, 6, z, 7, 6, z, 0x5a3a2a);
  head.box(4, 3, z, 5, 4, z, shadeHex(skin, 0.85)); // nose
  head.box(4, 3, z + 0, 5, 3, z, shadeHex(skin, 0.8));
  head.box(3, 1, z, 6, 1, z, 0x9a4a3a);
}
export function shadeHex(c: number, f: number) {
  const r = Math.min(255, ((c >> 16) & 255) * f), g = Math.min(255, ((c >> 8) & 255) * f), b = Math.min(255, (c & 255) * f);
  return (r << 16) | (g << 8) | b;
}

export function buildHumanoid(spec: CharSpec, mat: THREE.Material = makeModelMaterial(false), skinned = false): Humanoid {
  const head = new VoxelModel(10, 12, 10);
  const torso = new VoxelModel(10, 12, 6);
  const armL = new VoxelModel(4, 12, 4);
  const armR = new VoxelModel(4, 12, 4);
  const legL = new VoxelModel(5, 12, 5);
  const legR = new VoxelModel(5, 12, 5);
  head.box(0, 0, 0, 9, 9, 9, noisy(spec.skin, 0.03));
  head.box(0, 7, 0, 9, 9, 9, spec.hair); // hair top
  head.box(0, 3, 0, 9, 9, 2, spec.hair); // back
  head.box(0, 5, 0, 0, 9, 6, spec.hair);
  head.box(9, 5, 0, 9, 9, 6, spec.hair);
  face(head, spec.skin);
  head.box(-1, 4, 4, -1, 5, 5, spec.skin); // ears (clipped)
  torso.box(0, 0, 0, 9, 11, 5, noisy(spec.shirt, 0.05));
  torso.box(0, 0, 0, 9, 1, 5, shadeHex(spec.pants, 0.8)); // belt line
  torso.box(4, 1, 5, 5, 1, 5, C.gold);
  for (const a of [armL, armR]) {
    a.box(0, 0, 0, 3, 11, 3, noisy(spec.shirt, 0.05));
    a.box(0, 0, 0, 3, 2, 3, noisy(spec.skin, 0.03));
  }
  for (const l of [legL, legR]) {
    l.box(0, 0, 0, 4, 11, 4, noisy(spec.pants, 0.05));
    l.box(0, 0, 0, 4, 2, 4, spec.shoes);
    l.box(0, 0, 4, 4, 1, 4, spec.shoes);
  }
  spec.paint?.({ head, torso, armL, armR, legL, legR });

  const s = CH_SCALE;
  if (skinned) return buildSkinned(spec, mat, { head, torso, armL, armR, legL, legR });
  const mk = (m: VoxelModel, pivot: [number, number, number]) => new THREE.Mesh(m.build(s, pivot, 0.05), mat);
  const group = new THREE.Group();
  const legLm = mk(legL, [2.5, 12, 2.5]);
  const legRm = mk(legR, [2.5, 12, 2.5]);
  legLm.position.set(-2.5 * s, 12 * s, 0);
  legRm.position.set(2.5 * s, 12 * s, 0);
  const torsoM = new THREE.Group();
  torsoM.position.set(0, 12 * s, 0);
  const torsoMesh = mk(torso, [5, 0, 3]);
  torsoM.add(torsoMesh);
  const headM = mk(head, [5, 0, 5]);
  headM.position.set(0, 12 * s, 0);
  torsoM.add(headM);
  const armLm = mk(armL, [2, 12, 2]);
  const armRm = mk(armR, [2, 12, 2]);
  armLm.position.set(-7 * s, 12 * s, 0);
  armRm.position.set(7 * s, 12 * s, 0);
  torsoM.add(armLm, armRm);
  group.add(legLm, legRm, torsoM);
  const hand = new THREE.Group();
  hand.position.set(0, -11 * s, 1 * s);
  armRm.add(hand);
  if (spec.held) {
    const hm = heldItem(spec.held);
    const held = new THREE.Mesh(hm.build(s, [1, 6, 1]), mat);
    held.position.set(0, -11 * s, 2 * s);
    held.rotation.x = spec.held === 'staff' || spec.held === 'spear' ? 0 : -1.2;
    armRm.add(held);
  }
  return { group, hand, head: headM, torso: torsoM, armL: armLm, armR: armRm, legL: legLm, legR: legRm, material: mat, height: 34 * s };
}

/**
 * One SkinnedMesh per character (rigid skinning, 1 bone per body part) →
 * a single draw call instead of 6–7, while the animation code keeps rotating
 * the same head/torso/arm/leg nodes (now THREE.Bone objects).
 */
function buildSkinned(spec: CharSpec, mat: THREE.Material, parts: Record<'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR', VoxelModel>): Humanoid {
  const s = CH_SCALE;
  const root = new THREE.Bone();
  const legL = new THREE.Bone(), legR = new THREE.Bone(), torso = new THREE.Bone(), head = new THREE.Bone(), armL = new THREE.Bone(), armR = new THREE.Bone(), held = new THREE.Bone();
  legL.position.set(-2.5 * s, 12 * s, 0);
  legR.position.set(2.5 * s, 12 * s, 0);
  torso.position.set(0, 12 * s, 0);
  head.position.set(0, 12 * s, 0);
  armL.position.set(-7 * s, 12 * s, 0);
  armR.position.set(7 * s, 12 * s, 0);
  held.position.set(0, -11 * s, 2 * s);
  held.rotation.x = spec.held === 'staff' || spec.held === 'spear' ? 0 : -1.2;
  root.add(legL, legR, torso);
  torso.add(head, armL, armR);
  armR.add(held);
  const bones = [root, legL, legR, torso, head, armL, armR, held];
  root.updateMatrixWorld(true);
  const list: [VoxelModel, [number, number, number], THREE.Bone][] = [
    [parts.legL, [2.5, 12, 2.5], legL], [parts.legR, [2.5, 12, 2.5], legR], [parts.torso, [5, 0, 3], torso],
    [parts.head, [5, 0, 5], head], [parts.armL, [2, 12, 2], armL], [parts.armR, [2, 12, 2], armR],
  ];
  if (spec.held) list.push([heldItem(spec.held), [1, 6, 1], held]);
  const geos = list.map(([m, pv, bone]) => {
    const g = m.build(s, pv, 0.05);
    g.applyMatrix4(bone.matrixWorld);
    const n = g.attributes.position.count, bi = bones.indexOf(bone);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? bi : 0)), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    return g;
  });
  const merged = mergeGeos(geos);
  const mesh = new THREE.SkinnedMesh(merged, mat);
  mesh.add(root);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.add(mesh);
  const hand = new THREE.Group();
  hand.position.set(0, -11 * s, 1 * s);
  armR.add(hand);
  return { group, hand, head, torso, armL, armR, legL, legR, material: mat, height: 34 * s };
}
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = Object.keys(geos[0].attributes);
  const out = new THREE.BufferGeometry();
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  for (const nm of names) {
    const a0 = geos[0].attributes[nm] as THREE.BufferAttribute;
    const Arr = a0.array.constructor as unknown as new (n: number) => THREE.TypedArray;
    const arr = new Arr(total * a0.itemSize);
    let o = 0;
    for (const g of geos) { const a = g.attributes[nm] as THREE.BufferAttribute; arr.set(a.array as ArrayLike<number>, o); o += a.array.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(arr, a0.itemSize, a0.normalized));
  }
  const idx: number[] = [];
  let base = 0;
  for (const g of geos) {
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + base);
    base += g.attributes.position.count;
  }
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function heldItem(kind: NonNullable<CharSpec['held']>): VoxelModel {
  if (kind === 'staff') {
    const m = new VoxelModel(3, 34, 3);
    m.box(1, 0, 1, 1, 27, 1, C.woodDark);
    m.box(0, 28, 0, 2, 31, 2, 0x8fe8ff | EMISSIVE);
    m.box(1, 32, 1, 1, 33, 1, 0xffffff | EMISSIVE);
    return m;
  }
  if (kind === 'spear') {
    const m = new VoxelModel(3, 36, 3);
    m.box(1, 0, 1, 1, 30, 1, C.woodDark);
    m.box(0, 30, 1, 2, 31, 1, C.steelDark);
    m.box(1, 31, 1, 1, 35, 1, C.steel);
    return m;
  }
  if (kind === 'hammer') {
    const m = new VoxelModel(6, 14, 3);
    m.box(2, 0, 1, 3, 10, 1, C.woodDark);
    m.box(0, 10, 0, 5, 13, 2, C.iron);
    return m;
  }
  if (kind === 'blade') {
    const m = new VoxelModel(3, 26, 3);
    m.box(1, 0, 1, 1, 5, 1, 0x4a3a2a);
    m.box(0, 5, 0, 2, 5, 2, 0x6a6a70);
    m.box(1, 6, 1, 1, 25, 1, (x, y) => (y % 5 === 0 ? 0x8a8a80 : 0xb8b8b0));
    return m;
  }
  if (kind === 'mug') {
    const m = new VoxelModel(4, 5, 4);
    m.box(0, 0, 0, 3, 4, 3, C.wood);
    m.box(0, 4, 0, 3, 4, 3, 0xfff4d0);
    return m;
  }
  const m = new VoxelModel(6, 8, 1);
  m.box(0, 0, 0, 5, 7, 0, 0xe8d8a8);
  m.box(1, 2, 0, 3, 3, 0, 0x6f9e5a);
  return m;
}

// ---------------------------------------------------------------- NPC looks
/** the player's adventurer (also used for other players in multiplayer) */
export const PLAYER_COLORS = [0x2f6aa8, 0xa83a32, 0x3a8a4a, 0x8a4ab0, 0xd08a2a, 0x2a9a9a, 0xc04a8a, 0x5a5a6a];
export function playerSpec(color: number): CharSpec {
  return {
    skin: 0xf0c09a, hair: 0x5a3a22, shirt: color, pants: 0x5a4632, shoes: 0x2e2016,
    paint: ({ head, torso, armL, armR }) => {
      head.box(0, 8, 0, 9, 9, 9, 0x5a3a22);
      head.box(0, 4, 0, 9, 9, 2, 0x5a3a22);
      head.box(1, 9, 1, 8, 9, 8, 0x6a4a2a);
      torso.box(0, 1, 0, 9, 2, 5, 0x6b4426); // belt
      torso.box(4, 1, 5, 5, 2, 5, C.gold);
      torso.box(1, 3, 0, 2, 11, 0, 0x6b4426); // strap
      torso.box(3, 9, 5, 6, 11, 5, shadeHex(color, 0.7));
      for (const a of [armL, armR]) a.box(0, 2, 0, 3, 3, 3, 0x6b4426);
    },
  };
}

const BONE = 0xe6dfc8, BONE_D = 0xb8ae94;
export const SKELETON_SPEC: CharSpec = {
  skin: BONE, hair: BONE, shirt: 0x2a2420, pants: 0x2a2420, shoes: BONE_D, held: 'blade',
  paint: ({ head, torso, armL, armR, legL, legR }) => {
    head.box(0, 0, 0, 9, 9, 9, BONE);
    head.box(1, 4, 9, 3, 6, 9, 0x111111).box(6, 4, 9, 8, 6, 9, 0x111111);
    head.set(2, 5, 9, 0xff4a2a | EMISSIVE).set(7, 5, 9, 0xff4a2a | EMISSIVE);
    head.box(4, 2, 9, 5, 3, 9, 0x222222);
    head.box(1, 0, 9, 8, 1, 9, BONE_D);
    for (let x = 1; x < 9; x += 2) head.set(x, 1, 9, 0x222222);
    torso.clear(0, 0, 0, 9, 11, 5);
    torso.box(4, 0, 2, 5, 11, 3, BONE);
    for (let y = 4; y <= 10; y += 2) torso.box(1, y, 1, 8, y, 4, BONE);
    torso.box(2, 0, 1, 7, 2, 4, BONE_D);
    torso.box(0, 9, 0, 9, 11, 5, 0x5a3a2a); // rusty shoulder plate
    for (const a of [armL, armR]) { a.clear(0, 0, 0, 3, 11, 3); a.box(1, 0, 1, 2, 11, 2, BONE); a.box(0, 0, 0, 3, 2, 3, BONE_D); }
    for (const l of [legL, legR]) { l.clear(0, 0, 0, 4, 11, 4); l.box(1, 0, 1, 3, 11, 3, BONE); l.box(0, 0, 0, 4, 1, 4, BONE_D); }
  },
};

export const NPC_SPECS: Record<string, CharSpec> = {
  gustav: {
    skin: 0xe6a77c, hair: 0xe6a77c, shirt: 0xd9b23a, pants: 0x5a3a22, shoes: 0x2e1e12,
    paint: ({ head, torso }) => {
      head.box(0, 7, 0, 9, 9, 9, 0xe6a77c); // bald
      head.box(0, 4, 0, 0, 7, 4, 0x8a4a2a).box(9, 4, 0, 9, 7, 4, 0x8a4a2a);
      head.box(1, 0, 9, 8, 2, 9, 0xa0522d); // beard
      head.box(1, 0, 8, 8, 0, 9, 0xa0522d);
      head.box(2, 2, 9, 7, 3, 9, 0x8a3e1e); // mustache
      head.box(1, 3, 9, 1, 3, 9, 0x8a3e1e).box(8, 3, 9, 8, 3, 9, 0x8a3e1e);
      torso.box(2, 2, 5, 3, 11, 5, 0x6b3a1e).box(6, 2, 5, 7, 11, 5, 0x6b3a1e); // suspenders
      torso.box(2, 2, 0, 3, 11, 0, 0x6b3a1e).box(6, 2, 0, 7, 11, 0, 0x6b3a1e);
      torso.box(4, 9, 5, 5, 11, 5, 0xf3efe6);
    },
  },
  erin: {
    skin: 0xf0c09a, hair: 0x7a4a2a, shirt: 0x9aa2ac, pants: 0x3a4a6a, shoes: 0x2a2a2a, held: 'spear',
    paint: ({ head, torso, armL, armR }) => {
      head.box(0, 8, 0, 9, 11, 9, C.steelDark); // helmet
      head.box(0, 7, 0, 9, 7, 9, C.steel);
      head.box(4, 10, 2, 5, 11, 8, 0xc0302a); // plume
      head.box(4, 11, 1, 5, 11, 3, 0xc0302a);
      head.box(0, 2, 0, 9, 6, 1, 0x7a4a2a); // ponytail-ish
      head.box(4, 0, -1, 5, 4, 0, 0x7a4a2a);
      torso.box(2, 2, 5, 7, 10, 5, 0x2f5aa8); // tabard
      torso.box(4, 6, 5, 5, 8, 5, C.gold);
      torso.box(0, 10, 0, 9, 11, 5, C.steel);
      for (const a of [armL, armR]) a.box(0, 8, 0, 3, 11, 3, C.steel);
    },
  },
  bruno: {
    skin: 0xd99a70, hair: 0x3a2a1a, shirt: 0xb85a32, pants: 0x4a3a2a, shoes: 0x2a1e12, held: 'hammer',
    paint: ({ head, torso }) => {
      head.box(0, 8, 0, 9, 9, 9, 0xe8a030); // cap
      head.box(0, 8, 9, 9, 8, 10, 0xe8a030);
      head.box(1, 0, 9, 8, 2, 9, 0x3a2a1a);
      head.box(2, 2, 9, 7, 2, 9, 0x2a1e12);
      torso.box(1, 0, 5, 8, 9, 5, 0x8a6a4a); // apron
      torso.box(2, 3, 5, 3, 5, 5, C.iron);
      torso.box(0, 1, 0, 9, 1, 5, 0x4a2e1a);
    },
  },
  nimbus: {
    skin: 0xf2c8a8, hair: 0xdfe6f2, shirt: 0x5a3a9a, pants: 0x4a2e88, shoes: 0x2a1a4a, held: 'staff',
    paint: ({ head, torso, legL, legR }) => {
      head.box(-1, 9, -1, 10, 9, 10, 0x3a2470); // hat brim (clipped)
      head.box(1, 10, 1, 8, 11, 8, 0x4a2e88);
      head.box(0, 0, 0, 0, 7, 8, 0xdfe6f2).box(9, 0, 0, 9, 7, 8, 0xdfe6f2);
      head.set(3, 11, 4, 0xffe36a | EMISSIVE);
      torso.box(0, 0, 0, 9, 11, 5, (x, y) => ((x * 7 + y * 3) % 11 === 0 ? 0xbfd8ff : 0x5a3a9a));
      torso.box(3, 0, 5, 6, 11, 5, 0x7a5ac0);
      for (const l of [legL, legR]) l.box(0, 2, 0, 4, 11, 4, (x, y) => ((x + y * 2) % 9 === 0 ? 0xbfd8ff : 0x4a2e88));
    },
  },
  kira: {
    skin: 0xc98d68, hair: 0x2a1a12, shirt: 0x4a7a3a, pants: 0x6a4a2e, shoes: 0x3a2a1a, held: 'map',
    paint: ({ head, torso }) => {
      head.box(0, 7, 0, 9, 9, 9, 0x3a6a2e); // hood
      head.box(0, 2, 0, 0, 9, 8, 0x3a6a2e).box(9, 2, 0, 9, 9, 8, 0x3a6a2e);
      head.box(0, 2, 0, 9, 9, 1, 0x3a6a2e);
      head.box(1, 7, 9, 8, 7, 9, 0x2a1a12);
      head.box(2, 8, 9, 3, 8, 9, 0xd0a040).box(6, 8, 9, 7, 8, 9, 0xd0a040); // goggles
      torso.box(1, 2, -1, 8, 10, -1, 0x7a5a32); // backpack (clipped) -> draw on back face
      torso.box(1, 2, 0, 8, 10, 0, 0x8a6a3a);
      torso.box(0, 3, 5, 9, 3, 5, 0x5a3a22);
      torso.box(7, 3, 5, 8, 11, 5, 0x5a3a22);
    },
  },
  marla: {
    skin: 0xf0c4a0, hair: 0xb8401e, shirt: 0x3a7a5a, pants: 0x3a7a5a, shoes: 0x3a2a1a, held: 'mug',
    paint: ({ head, torso, legL, legR }) => {
      head.box(3, 9, 2, 6, 11, 6, 0xb8401e); // bun
      head.box(0, 2, 0, 9, 9, 2, 0xb8401e);
      torso.box(2, 0, 5, 7, 9, 5, 0xf3efe6); // apron
      for (const l of [legL, legR]) l.box(0, 3, 0, 4, 11, 4, 0x3a7a5a);
    },
  },
  lene: {
    skin: 0xf2c8a8, hair: 0xe0c070, shirt: 0xc85a7a, pants: 0x5a4a7a, shoes: 0x3a2a1a,
    paint: ({ head }) => head.box(0, 1, 0, 9, 9, 2, 0xe0c070),
  },
  ole: {
    skin: 0xd8a080, hair: 0x9a9a9a, shirt: 0x3a5a8a, pants: 0x3a3a3a, shoes: 0x1e1e1e,
    paint: ({ head }) => {
      head.box(0, 8, 0, 9, 9, 9, 0xe8d050); // fisher hat
      head.box(1, 0, 9, 8, 2, 9, 0xbababa);
    },
  },
};

// ---------------------------------------------------------------- Ooze
export interface OozeLook { body: number; core: number; size: number }
export const OOZE_TYPES: Record<string, OozeLook> = {
  purple: { body: 0x9a5ad8, core: 0x6a2aa8, size: 1 },
  green: { body: 0x6ad84a, core: 0x3a9a2a, size: 1 },
  blue: { body: 0x6ab8e8, core: 0x2a78b8, size: 1 },
  sand: { body: 0xe0b858, core: 0xb08028, size: 1 },
  king: { body: 0xd84a5a, core: 0x982a3a, size: 1.8 },
};

export function buildOozeGeometry(look: OozeLook): THREE.BufferGeometry {
  const m = new VoxelModel(14, 12, 14);
  for (let y = 0; y < 12; y++) {
    const r = y < 9 ? 6.9 : 6.9 - (y - 8) * 1.4;
    m.cylY(7, 7, r, y, y, (x, yy, z) => (Math.hypot(x - 7, yy - 4, z - 7) < 3.5 ? look.core : yy < 1 ? shadeHex(look.body, 0.8) : look.body));
  }
  // eyes on +z face
  m.box(3, 5, 13, 5, 7, 13, 0x111111).set(4, 7, 13, 0xffffff);
  m.box(8, 5, 13, 10, 7, 13, 0x111111).set(9, 7, 13, 0xffffff);
  m.box(5, 2, 13, 8, 3, 13, shadeHex(look.core, 0.6));
  // glossy highlight
  m.box(2, 9, 3, 4, 10, 4, 0xffffff);
  return m.build(1 / 16, undefined, 0.05);
}
