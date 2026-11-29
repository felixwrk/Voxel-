import * as THREE from 'three';
import type { Game } from './game';
import { buildHumanoid, Humanoid, NPC_SPECS, OOZE_TYPES, buildOozeGeometry, CH_SCALE, SKELETON_SPEC } from './characters';
import { getModelGeometry } from './models';
import { makePropMaterial } from './lighting';
import { moveBody, Body } from './physics';
import { itemModelId } from './items';
import { sfx } from './audio';
import { buildBoss, BossRig } from './boss';
import type { DoorDef, ChestDef, MonsterDef } from './worlddef';

// ============================================================ NPC data
export interface NpcInfo { name: string; role: string; pitch: number; greet: string[]; about: string; shop?: boolean }
export const NPC_INFO: Record<string, NpcInfo> = {
  gustav: { name: 'Gustav', role: 'Händler', pitch: 180, shop: true, greet: ['Willkommen im Handelskontor!', 'Heiltränke? Munition? Ich hab, was du brauchst.'], about: 'Seit das Beben begann, kommen keine Schiffe mehr. Wenn du den Wächter besiegst, segeln sie wieder!' },
  erin: { name: 'Hauptfrau Erin', role: 'Stadtwache', pitch: 260, greet: ['Augen offen, Abenteurer.', 'Die Skelett-Wächter blocken mit ihren Klingen – greif nach ihrem Schlag an!'], about: 'Tipp: Weiche mit [Shift] bzw. ⤳ aus, wenn ein Gegner rot aufleuchtet. Mit gehaltenem Rechtsklick blockst du Schläge.' },
  bruno: { name: 'Bruno', role: 'Baumeister', pitch: 140, greet: ['Diese Stadt hab ich Mini-Voxel für Mini-Voxel gebaut!'], about: 'Die Katakomben unter den Ruinen sind älter als Brisenhafen. Kein Mensch weiß, wer sie gemeißelt hat.' },
  nimbus: { name: 'Nimbus', role: 'Wetter-Magierin', pitch: 330, greet: ['Der Kristall flackert unruhig …'], about: 'Der Wächter ist mit den Kristallen der Tiefe verbunden. Sein Kern leuchtet, wenn er erschöpft ist – dann ist er verwundbar!' },
  kira: { name: 'Kira', role: 'Erkunderin', pitch: 290, greet: ['Hörst du das Grollen aus dem Westen?'], about: 'Der alte Pfad führt über die Brücke in den Düsterwald. Dort ist es neblig – bleib auf dem Weg.' },
  marla: { name: 'Marla', role: 'Wirtin', pitch: 240, greet: ['Willkommen in der „Schäumenden Möwe“!'], about: 'Früher sangen die Fischer hier jeden Abend. Seit dem Beben ist es still geworden.' },
  lene: { name: 'Lene', role: 'Bürgerin', pitch: 300, greet: ['Hoffentlich hört das Beben bald auf …'], about: 'Mein Bruder hat Lichter in den Ruinen gesehen. Unheimlich!' },
  ole: { name: 'Ole', role: 'Fischer', pitch: 120, greet: ['Moin! Die Fische sind auch ganz nervös.'], about: 'Wenn der Boden bebt, zieht sich das Meer zurück. Kein gutes Zeichen.' },
};

function iconTexture(ch: string, color: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.strokeStyle = '#1a1208'; g.lineWidth = 5;
  if (ch === '…') {
    g.beginPath(); g.roundRect(6, 10, 52, 36, 10); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(18, 44); g.lineTo(14, 58); g.lineTo(30, 44); g.fill();
    g.fillStyle = color; for (const x of [20, 32, 44]) g.fillRect(x - 3, 25, 6, 6);
  } else {
    g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = color; g.font = 'bold 40px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 32, 34);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// temporaries (no allocation inside update loops)
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _l: [number, number] = [0, 0];
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

export class Npc {
  body: Humanoid;
  icon: THREE.Sprite;
  rot: number;
  baseRot: number;
  talking = false;
  gesture = 0;
  shadow = true;
  t = Math.random() * 10;
  constructor(public id: string, x: number, y: number, z: number, rot: number, public mats: Record<string, THREE.SpriteMaterial>) {
    this.body = buildHumanoid(NPC_SPECS[id], makePropMaterial(false, true), true);
    for (const m of this.body.group.children) m.castShadow = true;
    this.body.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.body.group.position.set(x, y, z);
    this.rot = this.baseRot = rot;
    this.icon = new THREE.Sprite(mats.talk);
    this.icon.scale.set(0.5, 0.5, 0.5);
    this.icon.position.set(0, this.body.height + 0.45, 0);
    this.icon.renderOrder = 10;
    this.body.group.add(this.icon);
  }
  get pos() { return this.body.group.position; }
  get info() { return NPC_INFO[this.id]; }
}

// ============================================================ enemies
export type EnemyKind = 'slime' | 'crystal' | 'skeleton';
export class Enemy implements Body {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  home = new THREE.Vector3();
  hw: number; h: number;
  onGround = false;
  hp: number; maxHp: number;
  dead = false;
  yaw = 0;
  t = Math.random() * 3;
  state: 'idle' | 'chase' | 'windup' | 'strike' | 'stagger' = 'idle';
  stateT = 0;
  squash = 0;
  hitT = 0;
  cd = 0;
  walk = 0;
  mesh: THREE.Object3D;
  mat: THREE.MeshLambertMaterial;
  human?: Humanoid;
  constructor(public kind: EnemyKind, x: number, y: number, z: number, geo?: THREE.BufferGeometry) {
    this.pos.set(x, y, z);
    this.home.set(x, y, z);
    this.mat = makePropMaterial(false, kind === 'skeleton');
    if (kind === 'skeleton') {
      this.hw = 0.3; this.h = 1.8; this.maxHp = this.hp = 46;
      this.human = buildHumanoid(SKELETON_SPEC, this.mat, true);
      this.mesh = this.human.group;
    } else {
      const big = kind === 'crystal';
      this.hw = big ? 0.5 : 0.42; this.h = big ? 0.85 : 0.72;
      this.maxHp = this.hp = big ? 40 : 24;
      this.mesh = new THREE.Mesh(geo!, this.mat);
      if (big) this.mesh.scale.setScalar(1.2);
    }
    this.mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.mesh.position.copy(this.pos);
  }
}

// ============================================================ boss
export class Boss implements Body {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  hw = 1.4; h = 4.8;
  onGround = false;
  maxHp = 650; hp = 650;
  yaw = Math.PI / 2;
  state: 'sleep' | 'intro' | 'chase' | 'slam_wind' | 'slam' | 'recover' | 'shards' | 'jump' | 'exhausted' | 'dying' | 'dead' = 'sleep';
  t = 0;
  stateT = 0;
  attacks = 0;
  shardCd = 5;
  rig: BossRig;
  mat: THREE.MeshLambertMaterial;
  coreMat: THREE.MeshBasicMaterial;
  phase2 = false;
  target = new THREE.Vector3();
  hitT = 0;
  walk = 0;
  ring: THREE.Mesh;
  wave: THREE.Mesh;
  waveR = 0;
  waveOn = false;
  blocker = { x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, on: true };
  constructor(x: number, y: number, z: number) {
    this.pos.set(x, y, z);
    this.mat = makePropMaterial(false);
    this.coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.2, 0.5) });
    this.rig = buildBoss(this.mat, this.coreMat);
    this.rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.rig.root.position.copy(this.pos);
    const tele = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.25, 0.15), transparent: true, opacity: 0.5, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 4.2, 40), tele);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.wave = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.6, 2.4), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    this.wave.rotation.x = -Math.PI / 2;
    this.wave.visible = false;
  }
}

interface Drop { mesh: THREE.Mesh; item: string; n: number; vel: THREE.Vector3; t: number }
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s: number; r: number; g: number; b: number; grav: number }
interface Shard { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }
interface Door { def: DoorDef; mesh: THREE.Mesh; open: boolean; lift: number; blocker: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; on: boolean } }

export class Entities {
  npcs: Npc[] = [];
  enemies: Enemy[] = [];
  boss: Boss | null = null;
  drops: Drop[] = [];
  doors: Door[] = [];
  chests: (ChestDef & { opened: boolean })[] = [];
  group = new THREE.Group();
  private icons: Record<string, THREE.SpriteMaterial>;
  private slimeGeo: Record<string, THREE.BufferGeometry> = {};
  private dropMat = makePropMaterial(false);
  private particles: Particle[] = [];
  private pCount = 0;
  private pMesh: THREE.InstancedMesh;
  private glowMesh: THREE.InstancedMesh;
  private banners: { mesh: THREE.Mesh; phase: number; bx: number }[] = [];
  private shards: Shard[] = [];
  private shardGeo: THREE.BufferGeometry;
  private shardMat: THREE.MeshBasicMaterial;
  private chestMesh: THREE.InstancedMesh | null = null;
  glowEnabled = true;
  particleScale = 1;
  shake = 0;

  constructor(private game: Game) {
    this.icons = {
      quest: new THREE.SpriteMaterial({ map: iconTexture('!', '#3a2400', '#ffd23a'), depthTest: false, color: new THREE.Color(2, 2, 2) }),
      talk: new THREE.SpriteMaterial({ map: iconTexture('…', '#3a3020', '#f3efe6'), depthTest: false, color: new THREE.Color(1.6, 1.6, 1.6) }),
    };
    this.slimeGeo.slime = buildOozeGeometry(OOZE_TYPES.green);
    this.slimeGeo.crystal = buildOozeGeometry(OOZE_TYPES.blue);
    this.pMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 700);
    this.pMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(700 * 3), 3);
    this.pMesh.count = 0;
    this.pMesh.frustumCulled = false;
    this.group.add(this.pMesh);
    for (let i = 0; i < 700; i++) this.particles.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s: 0.1, r: 1, g: 1, b: 1, grav: 14 });
    // glow sprites for nearby light sources
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const g = gc.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,220,150,0.9)'); grad.addColorStop(0.25, 'rgba(255,180,90,0.35)'); grad.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const gt = new THREE.CanvasTexture(gc);
    // all light glows in ONE instanced draw call (camera-facing quads)
    const gm = new THREE.MeshBasicMaterial({ map: gt, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, vertexColors: false, color: 0xffffff });
    this.glowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), gm, 32);
    this.glowMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(32 * 3), 3);
    this.glowMesh.count = 0;
    this.glowMesh.frustumCulled = false;
    this.glowMesh.renderOrder = 5;
    this.group.add(this.glowMesh);
    this.shardGeo = new THREE.OctahedronGeometry(0.35, 0);
    this.shardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 3) });
  }

  // ------------------------------------------------------------ setup
  spawnAll(monsters: MonsterDef[], defeatedBoss: boolean) {
    const w = this.game.world.def;
    for (const s of w.npcs) this.addNpc(s.id, s.x, s.y, s.z, s.rot);
    this.addNpc('lene', -4, 8, 12, 0);
    this.addNpc('ole', 50, 8, 2, -1);
    for (const m of monsters) {
      if (m.kind === 'boss') {
        if (defeatedBoss) continue;
        const b = new Boss(m.x, m.y, m.z);
        this.boss = b;
        this.group.add(b.rig.root, b.ring, b.wave);
        this.game.world.dynamic.push(b.blocker);
        continue;
      }
      const e = new Enemy(m.kind, m.x, m.y, m.z, this.slimeGeo[m.kind]);
      this.enemies.push(e);
      this.group.add(e.mesh);
    }
    // doors
    const gateGeo = getModelGeometry('gate');
    for (const d of w.doors) {
      const mesh = new THREE.Mesh(gateGeo, makePropMaterial(false));
      mesh.position.set(d.x, d.y, d.z);
      mesh.rotation.y = d.axis === 'x' ? Math.PI / 2 : 0;
      mesh.castShadow = true;
      const hw = d.w / 2;
      const blocker = d.axis === 'x' ? { x0: d.x - 0.2, y0: d.y, z0: d.z - hw, x1: d.x + 0.2, y1: d.y + d.h, z1: d.z + hw, on: true } : { x0: d.x - hw, y0: d.y, z0: d.z - 0.2, x1: d.x + hw, y1: d.y + d.h, z1: d.z + 0.2, on: true };
      this.game.world.dynamic.push(blocker);
      this.doors.push({ def: d, mesh, open: false, lift: 0, blocker });
      this.group.add(mesh);
    }
    // chests (one instanced mesh)
    this.chests = w.chests.map((c) => ({ ...c, opened: false }));
    const cm = new THREE.InstancedMesh(getModelGeometry('chest'), makePropMaterial(true), this.chests.length);
    const la = new Float32Array(this.chests.length * 2);
    this.chests.forEach((c, i) => {
      _dummy.position.set(c.x, c.y, c.z); _dummy.rotation.set(0, c.rot, 0); _dummy.scale.setScalar(1.25); _dummy.updateMatrix();
      cm.setMatrixAt(i, _dummy.matrix);
      la[i * 2] = c.y < 0 ? 0 : 1; la[i * 2 + 1] = Math.min(1, this.game.world.blockLightAt(c.x, c.y + 0.5, c.z) + 0.25);
    });
    cm.geometry = cm.geometry.clone();
    cm.geometry.setAttribute('iLight', new THREE.InstancedBufferAttribute(la, 2));
    cm.computeBoundingSphere();
    cm.castShadow = true;
    this.chestMesh = cm;
    this.group.add(cm);
    // banners (animated props)
    for (const p of w.props) {
      if (p.anim !== 'banner') continue;
      const mat = makePropMaterial(false);
      const mesh = new THREE.Mesh(getModelGeometry(p.type), mat);
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.y = p.rot;
      mat.userData.local.value.set(1, Math.min(1, this.game.world.blockLightAt(p.x, p.y - 1, p.z)));
      this.banners.push({ mesh, phase: Math.random() * 6, bx: 0 });
      this.group.add(mesh);
    }
  }
  private addNpc(id: string, x: number, y: number, z: number, rot: number) {
    const n = new Npc(id, x, y, z, rot, this.icons);
    this.npcs.push(n);
    this.group.add(n.body.group);
  }
  markChestOpened(id: string) {
    const c = this.chests.find((c) => c.id === id);
    if (c) c.opened = true;
  }
  openDoor(id: string, instant = false) {
    const d = this.doors.find((d) => d.def.id === id);
    if (!d || d.open) return;
    d.open = true;
    d.blocker.on = false;
    if (instant) d.lift = d.def.h;
    else { sfx.reload(); this.shake = 0.3; }
  }

  // ------------------------------------------------------------ particles (pooled)
  burst(x: number, y: number, z: number, color: number, n: number, speed = 3, size = 0.09, life = 0.8, gravity = 14) {
    _col.setHex(color);
    n = Math.ceil(n * this.particleScale);
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.pCount++ % this.particles.length];
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + Math.random() * 0.8);
      p.x = x; p.y = y; p.z = z;
      p.vx = Math.cos(a) * r * sp; p.vy = Math.abs(u) * sp + speed * 0.4; p.vz = Math.sin(a) * r * sp;
      p.life = p.max = life * (0.6 + Math.random() * 0.6);
      p.s = size * (0.6 + Math.random() * 0.8);
      const f = 0.8 + Math.random() * 0.4;
      p.r = _col.r * f; p.g = _col.g * f; p.b = _col.b * f;
      p.grav = gravity;
    }
  }

  // ------------------------------------------------------------ drops
  spawnDrop(item: string, n: number, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(getModelGeometry(itemModelId(item), item === 'coin' ? 1 / 22 : 1 / 22), this.dropMat);
    mesh.position.set(x, y, z);
    if (item !== 'coin' && item !== 'ammo' && item !== 'potion') mesh.scale.setScalar(1.6);
    this.group.add(mesh);
    this.drops.push({ mesh, item, n, vel: new THREE.Vector3((Math.random() - 0.5) * 3, 4 + Math.random() * 2, (Math.random() - 0.5) * 3), t: 0 });
  }

  // ------------------------------------------------------------ combat helpers
  damageEnemy(e: Enemy, dmg: number, kx: number, kz: number) {
    if (e.dead) return;
    e.hp -= dmg;
    e.hitT = 0.18;
    e.vel.x += kx * (e.kind === 'skeleton' ? 3 : 6);
    e.vel.z += kz * (e.kind === 'skeleton' ? 3 : 6);
    if (e.kind !== 'skeleton') e.vel.y = Math.max(e.vel.y, 4);
    else if (e.state !== 'strike') { e.state = 'stagger'; e.stateT = 0.35; }
    this.burst(e.pos.x, e.pos.y + e.h * 0.5, e.pos.z, e.kind === 'skeleton' ? 0xe6dfc8 : e.kind === 'crystal' ? 0x6ab8e8 : 0x6ad84a, 8, 3);
    e.kind === 'skeleton' ? sfx.hit() : sfx.squish();
    this.game.ui.floatText(`-${dmg}`, _v.set(e.pos.x, e.pos.y + e.h + 0.3, e.pos.z));
    if (e.hp <= 0) this.killEnemy(e);
  }
  private killEnemy(e: Enemy) {
    e.dead = true;
    const c = e.kind === 'skeleton' ? 0xe6dfc8 : e.kind === 'crystal' ? 0x6ab8e8 : 0x6ad84a;
    this.burst(e.pos.x, e.pos.y + e.h * 0.5, e.pos.z, c, 26, 3.2, 0.07, 0.9);
    sfx.pop();
    const coins = e.kind === 'skeleton' ? 6 : e.kind === 'crystal' ? 5 : 3;
    this.spawnDrop('coin', coins, e.pos.x, e.pos.y + 0.6, e.pos.z);
    if (Math.random() < (e.kind === 'skeleton' ? 0.5 : 0.25)) this.spawnDrop(Math.random() < 0.5 ? 'ammo' : 'potion', Math.random() < 0.5 ? 4 : 1, e.pos.x, e.pos.y + 0.6, e.pos.z);
    this.game.onEnemyKilled(e);
  }
  damageBoss(dmg: number) {
    const b = this.boss;
    if (!b || b.state === 'sleep' || b.state === 'dying' || b.state === 'dead') return;
    const mult = b.state === 'exhausted' ? 2 : 1;
    b.hp = Math.max(0, b.hp - dmg * mult);
    b.hitT = 0.15;
    this.burst(b.pos.x, b.pos.y + 3, b.pos.z, mult > 1 ? 0xff9a4a : 0x6a6a78, 10, 4);
    sfx.hit();
    this.game.ui.floatText(mult > 1 ? `-${dmg * mult}!` : `-${dmg}`, _v.set(b.pos.x, b.pos.y + 5.4, b.pos.z));
    if (!b.phase2 && b.hp < b.maxHp * 0.5) {
      b.phase2 = true;
      this.game.ui.toast('Der Wächter rast vor Wut! (Phase 2)', 'quest');
      this.shake = 0.6;
      sfx.thunder(10);
    }
    if (b.hp <= 0) { b.state = 'dying'; b.stateT = 0; this.game.onBossDefeated(); }
  }

  /** melee: enemies within reach in front of the player */
  meleeHit(o: THREE.Vector3, dir: THREE.Vector3, reach: number, dmg: number): number {
    let hits = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      _v.set(e.pos.x - o.x, e.pos.y + e.h * 0.5 - o.y, e.pos.z - o.z);
      const d = _v.length();
      if (d > reach + e.hw) continue;
      _v.multiplyScalar(1 / (d || 1));
      if (_v.dot(dir) < 0.45 && d > 1.1) continue;
      this.damageEnemy(e, dmg, _v.x, _v.z);
      hits++;
    }
    const b = this.boss;
    if (b && b.state !== 'sleep' && b.state !== 'dead') {
      _v.set(b.pos.x - o.x, 0, b.pos.z - o.z);
      const d = _v.length();
      if (d < reach + b.hw + 0.6) { _v.normalize(); if (_v.x * dir.x + _v.z * dir.z > 0.3) { this.damageBoss(dmg); hits++; } }
    }
    return hits;
  }
  /** ray vs. enemies/boss → [distance, target] */
  rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): { dist: number; enemy: Enemy | null; boss: boolean } | null {
    let best: { dist: number; enemy: Enemy | null; boss: boolean } | null = null;
    const test = (cx: number, cy: number, cz: number, r: number) => {
      _v2.set(o.x - cx, o.y - cy, o.z - cz);
      const b = _v2.dot(d), c = _v2.dot(_v2) - r * r;
      const disc = b * b - c;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t >= 0 && t <= max ? t : -1;
    };
    for (const e of this.enemies) {
      if (e.dead) continue;
      const t = test(e.pos.x, e.pos.y + e.h * 0.5, e.pos.z, e.kind === 'skeleton' ? 0.55 : e.hw * 1.15);
      if (t >= 0 && (!best || t < best.dist)) best = { dist: t, enemy: e, boss: false };
    }
    const bs = this.boss;
    if (bs && bs.state !== 'sleep' && bs.state !== 'dead') {
      const t = test(bs.pos.x, bs.pos.y + 2.6, bs.pos.z, 2.0);
      if (t >= 0 && (!best || t < best.dist)) best = { dist: t, enemy: null, boss: true };
    }
    return best;
  }

  // ------------------------------------------------------------ update
  update(dt: number, time: number) {
    const g = this.game;
    const w = g.world;
    const pp = g.player.pos;

    // NPCs (only animate when near)
    for (const n of this.npcs) {
      const d = n.pos.distanceTo(pp);
      n.body.group.visible = d < 45 && Math.abs(n.pos.y - pp.y) < 12;
      const sh = d < 18;
      if (sh !== n.shadow) { n.shadow = sh; n.body.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = sh; }); }
      if (d > 45) continue;
      n.t += dt;
      const hasStory = g.npcHasStory(n.id);
      n.icon.material = hasStory ? this.icons.quest : this.icons.talk;
      n.icon.visible = d < 18 && !n.talking;
      n.icon.position.y = n.body.height + 0.45 + Math.sin(n.t * 2.5) * 0.06;
      let want = n.baseRot;
      if (d < 4.5 || n.talking) want = Math.atan2(pp.x - n.pos.x, pp.z - n.pos.z);
      let diff = want - n.rot;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      n.rot += diff * Math.min(1, dt * 6);
      n.body.group.rotation.y = n.rot;
      const b = n.body;
      b.torso.position.y = 12 * CH_SCALE + Math.sin(n.t * 1.8) * 0.006;
      b.head.rotation.y = Math.sin(n.t * 0.45) * 0.15;
      if (n.talking) {
        n.gesture += dt;
        b.armR.rotation.x = -0.9 + Math.sin(n.gesture * 4) * 0.35;
        b.armL.rotation.x = -0.3 + Math.sin(n.gesture * 3.3 + 1) * 0.25;
      } else { b.armR.rotation.x = Math.sin(n.t * 1.2) * 0.05; b.armL.rotation.x = 0; }
      w.lightAt(n.pos.x, n.pos.y, n.pos.z, _l);
      (b.material as unknown as THREE.MeshLambertMaterial).userData.local.value.set(Math.max(_l[0], 0.15), Math.min(1, Math.sqrt(_l[1])));
    }

    // enemies
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = pp.x - e.pos.x, dz = pp.z - e.pos.z, dy = pp.y - e.pos.y;
      const dist = Math.hypot(dx, dz);
      const near = dist < 45 && Math.abs(dy) < 8;
      e.mesh.visible = near;
      if (!near) continue;
      e.t += dt; e.cd -= dt; e.hitT = Math.max(0, e.hitT - dt); e.stateT -= dt;
      const homeD = Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z);
      const aggro = dist < (e.kind === 'skeleton' ? 13 : 10) && Math.abs(dy) < 3 && homeD < 22 && !g.player.dead;
      if (e.kind === 'skeleton') this.updateSkeleton(e, dt, dist, dx, dz, aggro, homeD);
      else this.updateSlime(e, dt, dist, dx, dz, aggro, homeD);
      e.vel.y -= 22 * dt;
      moveBody(w, e, dt);
      if (e.pos.y < -45) { e.pos.copy(e.home); e.vel.set(0, 0, 0); }
      e.mesh.position.copy(e.pos);
      w.lightAt(e.pos.x, e.pos.y, e.pos.z, _l);
      e.mat.userData.local.value.set(Math.max(_l[0], 0.12), Math.min(1, Math.max(Math.sqrt(_l[1]), _l[0] > 0.5 ? 0 : 0.35) + (e.kind === 'crystal' ? 0.3 : 0)));
      e.mat.userData.hit.value = e.hitT > 0 ? 0.7 : e.state === 'windup' ? 0.35 + Math.sin(e.t * 30) * 0.15 : 0;
    }
    if (this.boss) this.updateBoss(this.boss, dt);

    // shards (boss projectiles)
    for (const s of this.shards) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 8; s.mesh.rotation.y += dt * 6;
      const m = s.mesh.position;
      if (Math.hypot(m.x - pp.x, m.y - pp.y - 1, m.z - pp.z) < 0.8) { g.player.damage(this.boss?.phase2 ? 18 : 14, _v.set(s.vel.x, 0, s.vel.z).normalize(), 'shard'); s.life = 0; }
      else if (w.isSolid(m.x, m.y, m.z)) { this.burst(m.x, m.y, m.z, 0x6ac8ff, 10, 3, 0.07, 0.5); s.life = 0; }
      if (s.life <= 0) this.group.remove(s.mesh);
    }
    this.shards = this.shards.filter((s) => s.life > 0);

    // doors
    for (const d of this.doors) {
      if (d.open && d.lift < d.def.h) { d.lift = Math.min(d.def.h, d.lift + dt * 1.6); if (Math.random() < 0.3) this.burst(d.def.x, d.def.y + 0.2, d.def.z, 0x8a8a8f, 2, 1.5, 0.05, 0.5); }
      d.mesh.position.y = d.def.y + d.lift;
      d.mesh.visible = Math.abs(d.def.x - pp.x) < 60 && Math.abs(d.def.z - pp.z) < 60;
    }

    // drops
    this.dropMat.userData.local.value.set(1, 0.4);
    for (const d of this.drops) {
      d.t += dt;
      const m = d.mesh;
      _v.set(pp.x - m.position.x, pp.y + 0.8 - m.position.y, pp.z - m.position.z);
      const dist = _v.length();
      if (dist < 2.6 && d.t > 0.35) {
        m.position.addScaledVector(_v.normalize(), dt * 10);
        if (dist < 0.6) { g.pickup(d.item, d.n); d.t = -999; }
      } else {
        d.vel.y -= 18 * dt;
        const ny = m.position.y + d.vel.y * dt;
        if (w.isSolid(m.position.x, ny - 0.15, m.position.z)) { d.vel.set(d.vel.x * 0.6, Math.abs(d.vel.y) > 2 ? -d.vel.y * 0.3 : 0, d.vel.z * 0.6); }
        else m.position.y = ny;
        const nx = m.position.x + d.vel.x * dt, nz = m.position.z + d.vel.z * dt;
        if (!w.isSolid(nx, m.position.y, m.position.z)) m.position.x = nx;
        if (!w.isSolid(m.position.x, m.position.y, nz)) m.position.z = nz;
      }
      m.rotation.y += dt * 2.5;
    }
    for (const d of this.drops) if (d.t < -100) this.group.remove(d.mesh);
    if (this.drops.some((d) => d.t < -100)) this.drops = this.drops.filter((d) => d.t > -100);

    // particles
    const pm = this.pMesh;
    let n = 0;
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.s * Math.min(1, p.life / (p.max * 0.4));
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.life * 3, p.life * 2, 0);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      pm.setMatrixAt(n, _dummy.matrix);
      _col.setRGB(p.r, p.g, p.b);
      pm.setColorAt(n, _col);
      n++;
    }
    pm.count = n;
    pm.instanceMatrix.needsUpdate = true;
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;

    // banners sway
    for (const b of this.banners) {
      b.mesh.visible = Math.abs(b.mesh.position.x - pp.x) < 50 && Math.abs(b.mesh.position.z - pp.z) < 50;
      b.mesh.rotation.x = Math.sin(time * 1.3 + b.phase) * 0.06 + Math.sin(time * 3.1 + b.phase) * 0.02;
    }

    // glows for nearby lights (one instanced draw call)
    const lights = this.glowEnabled ? w.lightsNear(pp.x, pp.z) : [];
    let gi = 0;
    const night = 0.6 + (1 - g.sky.daylight) * 0.6;
    const gmsh = this.glowMesh;
    for (const l of lights) {
      if (gi >= 32) break;
      const dd = (l.x - pp.x) ** 2 + (l.z - pp.z) ** 2;
      if (dd > 30 * 30 || Math.abs(l.y - pp.y) > 12) continue;
      const fl = 1 + Math.sin(time * 9 + l.x * 3) * Math.sin(time * 5.7 + l.z) * 0.12;
      const sz = (0.6 + l.r * 0.1) * fl;
      _dummy.position.set(l.x, l.y + 0.05, l.z);
      _dummy.quaternion.copy(g.camera.quaternion);
      _dummy.scale.set(sz, sz, sz);
      _dummy.updateMatrix();
      gmsh.setMatrixAt(gi, _dummy.matrix);
      const k = (l.c === 0 ? night : 1) * fl;
      if (l.c === 1) _col.setRGB(0.8 * k, 1.4 * k, 2.0 * k); else if (l.c === 2) _col.setRGB(2.0 * k, 0.7 * k, 0.4 * k); else _col.setRGB(1.6 * k, 1.3 * k, 1.0 * k);
      gmsh.setColorAt(gi, _col);
      gi++;
    }
    gmsh.count = gi;
    gmsh.instanceMatrix.needsUpdate = true;
    if (gmsh.instanceColor) gmsh.instanceColor.needsUpdate = true;
    this.shake = Math.max(0, this.shake - dt);
  }

  private updateSlime(e: Enemy, dt: number, dist: number, dx: number, dz: number, aggro: boolean, homeD: number) {
    const g = this.game;
    if (e.onGround) {
      e.vel.x *= 0.82; e.vel.z *= 0.82;
      e.cd -= 0;
      if (e.stateT <= 0) {
        e.stateT = aggro ? 0.75 + Math.random() * 0.35 : 1.6 + Math.random() * 2;
        let a: number;
        if (aggro) a = Math.atan2(dx, dz);
        else if (homeD > 6) a = Math.atan2(e.home.x - e.pos.x, e.home.z - e.pos.z);
        else a = e.yaw + (Math.random() - 0.5) * 2;
        e.yaw = a;
        const sp = aggro ? (e.kind === 'crystal' ? 4.2 : 3.8) : 1.5;
        e.vel.set(Math.sin(a) * sp, 7, Math.cos(a) * sp);
        e.squash = 1;
      }
    }
    e.squash *= Math.exp(-dt * 7);
    const s = e.kind === 'crystal' ? 1.2 : 1;
    e.mesh.scale.set(s * (1 - e.squash * 0.18), s * (1 + e.squash * 0.3), s * (1 - e.squash * 0.18));
    e.mesh.rotation.y += (e.yaw - e.mesh.rotation.y) * Math.min(1, dt * 8);
    const dy = g.player.pos.y - e.pos.y;
    if (dist < e.hw + 0.55 && dy > -1 && dy < 1.6 && e.cd <= 0) {
      e.cd = 1.0;
      g.player.damage(e.kind === 'crystal' ? 12 : 8, _v.set(dx, 0, dz).normalize(), 'slime');
    }
  }

  private updateSkeleton(e: Enemy, dt: number, dist: number, dx: number, dz: number, aggro: boolean, homeD: number) {
    const g = this.game;
    const h = e.human!;
    let speed = 0;
    switch (e.state) {
      case 'idle':
      case 'chase': {
        if (aggro) {
          e.state = 'chase';
          e.yaw = Math.atan2(dx, dz);
          if (dist > 1.5) speed = 2.6;
          else if (e.cd <= 0) { e.state = 'windup'; e.stateT = 0.55; }
        } else if (homeD > 2) { e.yaw = Math.atan2(e.home.x - e.pos.x, e.home.z - e.pos.z); speed = 1.6; }
        else e.state = 'idle';
        break;
      }
      case 'windup':
        e.yaw = Math.atan2(dx, dz);
        if (e.stateT <= 0) { e.state = 'strike'; e.stateT = 0.25; sfx.swing(); this.skeletonStrike(e, dist, dx, dz); }
        break;
      case 'strike':
        if (e.stateT <= 0) { e.state = 'chase'; e.cd = 1.1; }
        break;
      case 'stagger':
        if (e.stateT <= 0) e.state = 'chase';
        break;
    }
    e.vel.x += (Math.sin(e.yaw) * speed - e.vel.x) * Math.min(1, dt * 10);
    e.vel.z += (Math.cos(e.yaw) * speed - e.vel.z) * Math.min(1, dt * 10);
    e.walk += dt * speed * 3;
    let r = e.yaw - h.group.rotation.y;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    h.group.rotation.y += r * Math.min(1, dt * 10);
    const sw = Math.sin(e.walk) * 0.6 * Math.min(1, speed / 2);
    h.legL.rotation.x = sw; h.legR.rotation.x = -sw; h.armL.rotation.x = -sw * 0.8;
    h.torso.position.y = 12 * CH_SCALE;
    if (e.state === 'windup') { h.armR.rotation.x = -2.6; h.armR.rotation.z = 0.3; }
    else if (e.state === 'strike') { h.armR.rotation.x = -0.2 + (e.stateT / 0.25) * -1.8; h.armR.rotation.z = 0; }
    else if (e.state === 'stagger') { h.armR.rotation.x = 0.4; h.torso.rotation.x = -0.25; }
    else { h.armR.rotation.x = sw * 0.8 - 0.5; h.torso.rotation.x = 0; }
    void g;
  }
  private skeletonStrike(e: Enemy, dist: number, dx: number, dz: number) {
    if (dist > 2.2) return;
    const p = this.game.player;
    const facing = (Math.sin(e.yaw) * dx + Math.cos(e.yaw) * dz) / (dist || 1);
    if (facing < 0.5) return;
    p.damage(14, _v.set(dx, 0, dz).normalize(), 'skeleton');
  }

  // ------------------------------------------------------------ boss AI
  private updateBoss(b: Boss, dt: number) {
    const g = this.game;
    const pp = g.player.pos;
    const r = b.rig;
    const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z;
    const dist = Math.hypot(dx, dz);
    const visible = dist < 70 && Math.abs(pp.y - b.pos.y) < 20;
    r.root.visible = visible;
    if (!visible && b.state !== 'sleep') return;
    b.t += dt; b.stateT += dt; b.hitT = Math.max(0, b.hitT - dt);
    const speedMul = b.phase2 ? 1.35 : 1;
    let walk = 0;
    const face = (k = 4) => {
      const want = Math.atan2(dx, dz);
      let d = want - b.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      b.yaw += d * Math.min(1, dt * k);
    };
    // reset pose
    r.armL.rotation.set(0, 0, 0.12); r.armR.rotation.set(0, 0, -0.12);
    r.body.rotation.set(0, 0, 0);
    r.body.position.y = 14 / 8;
    switch (b.state) {
      case 'sleep':
        r.body.rotation.x = 0.35; r.head.rotation.x = 0.5;
        if (dist < 15 && Math.abs(pp.y - b.pos.y) < 4) { b.state = 'intro'; b.stateT = 0; g.onBossAwake(); this.shake = 1.2; sfx.thunder(5); }
        break;
      case 'intro': {
        const k = Math.min(1, b.stateT / 2.2);
        r.body.rotation.x = 0.35 * (1 - k); r.head.rotation.x = 0.5 * (1 - k) - Math.sin(k * Math.PI) * 0.3;
        r.armL.rotation.x = r.armR.rotation.x = -Math.sin(k * Math.PI) * 2.4;
        face(2);
        if (b.stateT > 2.4) { b.state = 'chase'; b.stateT = 0; }
        break;
      }
      case 'chase': {
        face();
        b.shardCd -= dt;
        if (dist < 4.2) { b.state = 'slam_wind'; b.stateT = 0; b.target.set(pp.x, b.pos.y, pp.z); b.ring.position.set(pp.x, b.pos.y + 0.05, pp.z); b.ring.visible = true; sfx.dig(true); }
        else if (b.shardCd <= 0 && dist > 6) { b.state = 'shards'; b.stateT = 0; b.shardCd = b.phase2 ? 4 : 6; }
        else walk = 2.1 * speedMul;
        break;
      }
      case 'slam_wind': {
        face(1.5);
        const k = Math.min(1, b.stateT / (b.phase2 ? 0.75 : 1.0));
        r.armL.rotation.x = r.armR.rotation.x = -2.9 * k;
        r.body.rotation.x = -0.15 * k;
        (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.4 * k + Math.sin(b.t * 25) * 0.1;
        b.ring.scale.setScalar(0.4 + k * 0.6);
        if (k >= 1) {
          b.state = 'slam'; b.stateT = 0; b.ring.visible = false;
          this.shake = 0.7; sfx.thunder(4);
          this.burst(b.target.x, b.target.y + 0.1, b.target.z, 0x6a6a78, 30, 6, 0.12, 0.8);
          const d2 = Math.hypot(pp.x - b.target.x, pp.z - b.target.z);
          if (d2 < 4.2 && pp.y - b.pos.y < 2) g.player.damage(b.phase2 ? 34 : 28, _v.set(dx, 0, dz).normalize(), 'slam');
          b.attacks++;
        }
        break;
      }
      case 'slam': {
        r.armL.rotation.x = r.armR.rotation.x = -0.6; r.body.rotation.x = 0.35;
        if (b.stateT > 0.6) {
          b.stateT = 0;
          if (b.attacks % 3 === 0) { b.state = 'jump'; } else b.state = 'recover';
        }
        break;
      }
      case 'recover':
        r.body.rotation.x = 0.35 * (1 - b.stateT / 0.6);
        if (b.stateT > 0.6) { b.state = 'chase'; b.stateT = 0; }
        break;
      case 'shards': {
        face(6);
        r.armR.rotation.x = -2.6 * Math.min(1, b.stateT / 0.6);
        if (b.stateT > 0.6 && b.stateT - dt <= 0.6) {
          const n = b.phase2 ? 5 : 3;
          for (let i = 0; i < n; i++) {
            const spread = (i - (n - 1) / 2) * 0.22;
            const a = Math.atan2(dx, dz) + spread;
            const mesh = new THREE.Mesh(this.shardGeo, this.shardMat);
            mesh.position.set(b.pos.x + Math.sin(b.yaw) * 1.5, b.pos.y + 4, b.pos.z + Math.cos(b.yaw) * 1.5);
            const vy = ((pp.y + 1) - mesh.position.y) / Math.max(2, dist) * 13;
            this.shards.push({ mesh, vel: new THREE.Vector3(Math.sin(a) * 13, vy, Math.cos(a) * 13), life: 4 });
            this.group.add(mesh);
          }
          sfx.shoot();
          b.attacks++;
        }
        if (b.stateT > 1.1) { b.state = 'chase'; b.stateT = 0; }
        break;
      }
      case 'jump': {
        const k = b.stateT / 1.1;
        r.body.position.y = 14 / 8 + Math.sin(Math.min(1, k) * Math.PI) * 2.5;
        r.armL.rotation.x = r.armR.rotation.x = -2.2;
        if (k >= 1) {
          b.state = 'exhausted'; b.stateT = 0;
          this.shake = 1.0; sfx.thunder(3);
          b.waveOn = true; b.waveR = 1; b.wave.visible = true; b.wave.position.set(b.pos.x, b.pos.y + 0.15, b.pos.z);
          this.burst(b.pos.x, b.pos.y + 0.2, b.pos.z, 0xb06aff, 40, 8, 0.12, 1);
          g.ui.toast('Der Wächter ist erschöpft – greif seinen Kern an!', '');
        }
        break;
      }
      case 'exhausted': {
        r.body.rotation.x = 0.55; r.head.rotation.x = 0.4;
        r.armL.rotation.x = r.armR.rotation.x = 0.3;
        r.body.position.y = 14 / 8 - 0.5;
        if (b.stateT > (b.phase2 ? 2.4 : 3.2)) { b.state = 'chase'; b.stateT = 0; }
        break;
      }
      case 'dying': {
        r.body.rotation.x = Math.min(1.2, b.stateT * 0.4);
        r.root.position.y = b.pos.y - Math.max(0, b.stateT - 1.5) * 1.2;
        if (Math.random() < 0.6) this.burst(b.pos.x + (Math.random() - 0.5) * 3, b.pos.y + Math.random() * 5, b.pos.z + (Math.random() - 0.5) * 3, Math.random() < 0.3 ? 0xff9a4a : 0x55505e, 6, 4, 0.14, 1.2);
        this.shake = 0.4;
        if (b.stateT > 3.5) { b.state = 'dead'; r.root.visible = false; b.blocker.on = false; g.onBossGone(); }
        break;
      }
      case 'dead':
        return;
    }
    // shockwave ring
    if (b.waveOn) {
      b.waveR += dt * 14;
      b.wave.scale.setScalar(b.waveR);
      (b.wave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - b.waveR / 22);
      const pd = Math.hypot(pp.x - b.pos.x, pp.z - b.pos.z);
      if (Math.abs(pd - b.waveR) < 0.9 && g.player.onGround && pp.y - b.pos.y < 1) { g.player.damage(b.phase2 ? 24 : 18, _v.set(dx, 0, dz).normalize(), 'wave'); b.waveOn = false; }
      if (b.waveR > 20) { b.waveOn = false; b.wave.visible = false; }
    }
    // movement
    b.vel.x = Math.sin(b.yaw) * walk; b.vel.z = Math.cos(b.yaw) * walk;
    b.vel.y -= 22 * dt;
    if (b.state !== 'dying') {
      // physics with the blocker temporarily off
      b.blocker.on = false;
      moveBody(g.world, b, dt, true);
      b.blocker.on = true;
    }
    b.walk += dt * walk * 1.5;
    const sw = Math.sin(b.walk) * 0.4 * Math.min(1, walk);
    r.legL.rotation.x = sw; r.legR.rotation.x = -sw;
    if (b.state === 'chase') { r.armL.rotation.x = -sw * 0.6; r.armR.rotation.x = sw * 0.6; }
    if (b.state !== 'dying') r.root.position.copy(b.pos);
    r.root.rotation.y = b.yaw;
    b.blocker.x0 = b.pos.x - 1.1; b.blocker.x1 = b.pos.x + 1.1; b.blocker.z0 = b.pos.z - 1.1; b.blocker.z1 = b.pos.z + 1.1;
    b.blocker.y0 = b.pos.y; b.blocker.y1 = b.pos.y + 4.5;
    // core glow & hit flash
    const exhausted = b.state === 'exhausted';
    b.coreMat.color.setRGB(exhausted ? 4 + Math.sin(b.t * 12) : 2, exhausted ? 2.5 : 1.0, exhausted ? 1.2 : 0.4);
    b.mat.userData.hit.value = b.hitT > 0 ? 0.6 : b.phase2 ? 0.12 : 0;
    b.mat.userData.hitColor.value.setRGB(b.phase2 && b.hitT <= 0 ? 1.4 : 1.6, b.phase2 && b.hitT <= 0 ? 0.2 : 0.35, 0.3);
    g.world.lightAt(b.pos.x, b.pos.y, b.pos.z, _l);
    b.mat.userData.local.value.set(0, Math.min(1, Math.sqrt(_l[1]) + 0.45));
  }

  nearestNpc(pos: THREE.Vector3, maxD: number, dir: THREE.Vector3): Npc | null {
    let best: Npc | null = null, bd = maxD;
    for (const n of this.npcs) {
      _v.set(n.pos.x - pos.x, n.pos.y + 1.1 - pos.y, n.pos.z - pos.z);
      const d = _v.length();
      if (d > bd) continue;
      if (_v.multiplyScalar(1 / d).dot(dir) < 0.75 && d > 1.6) continue;
      bd = d;
      best = n;
    }
    return best;
  }
}
