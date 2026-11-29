import * as THREE from 'three';
import type { Game } from './game';
import { buildHumanoid, Humanoid, NPC_SPECS, OOZE_TYPES, buildOozeGeometry, CH_SCALE } from './characters';
import { getModelGeometry } from './models';
import { makeModelMaterial } from './lighting';
import { moveBody, Body } from './physics';
import { itemModelId } from './items';
import { PropPlacement } from './town';
import { hash2 } from './noise';
import { sfx } from './audio';

// ============================================================ NPC data
export interface NpcInfo { name: string; role: string; pitch: number; greet: string[]; about: string; shop?: boolean }
export const NPC_INFO: Record<string, NpcInfo> = {
  gustav: { name: 'Gustav', role: 'Händler', pitch: 180, shop: true, greet: ['Willkommen im Handelskontor! Schau dich ruhig um.', 'Ah, ein Abenteurer! Brauchst du Proviant oder Munition?'], about: 'Brisenhafen lebt vom Hafen. Kapitäne bringen Waren aus aller Welt – und ich verkaufe sie weiter. Meine Schiffsmodelle sind übrigens handgeschnitzt, Voxel für Voxel!' },
  erin: { name: 'Hauptfrau Erin', role: 'Stadtwache', pitch: 260, greet: ['Halt! … Ach, du bist es. Die Wache grüßt dich.', 'Augen offen, Bürger. Die Ooze werden frecher.'], about: 'Die Mauer schützt uns vor dem Gröbsten. Aber die Ooze sickern durch jede Ritze. Nachts tauchen manchmal sogar Ooze-Könige auf – rot und riesig.' },
  bruno: { name: 'Bruno', role: 'Baumeister', pitch: 140, greet: ['Hämmer, Holz und gute Laune – so baut man eine Stadt!', 'Na, Lust anzupacken?'], about: 'Jedes Haus in Brisenhafen habe ich mit Ziegel und Fachwerk gebaut. Rechtsklick platziert Blöcke, Linksklick baut ab – wie im echten Leben, nur schneller.' },
  nimbus: { name: 'Nimbus', role: 'Wetter-Magierin', pitch: 330, greet: ['Spürst du den Wind? Er erzählt Geschichten.', 'Der Kristall summt heute besonders laut.'], about: 'Sonne, Wolken, Regen, Gewitter, Schnee und Nebel – alles hängt zusammen. Wenn die Sonne tief steht, siehst du ihre Strahlen durch Wolkenlücken und Fenster fallen.' },
  kira: { name: 'Kira', role: 'Erkunderin', pitch: 290, greet: ['Die Welt ist riesig – und meine Karte noch so leer!', 'Hörst du das Meer? Herrlich.'], about: 'Norden: schneebedeckte Gipfel. Süden: Wüste mit Oasen. Westen: dichter Wald und alte Ruinen. Osten: das offene Meer.' },
  marla: { name: 'Marla', role: 'Wirtin', pitch: 240, greet: ['Willkommen in der „Schäumenden Möwe“! Setz dich ans Feuer.', 'Noch einen Krug? Geht aufs Haus – heute nur.'], about: 'In der Taverne hört man alles. Man sagt, in den Ruinen im Westen liege noch Gold…' },
  lene: { name: 'Lene', role: 'Bürgerin', pitch: 300, greet: ['Schönes Wetter heute, oder?', 'Hast du den Markt gesehen? Frischer Fisch!'], about: 'Ich wohne seit meiner Geburt hier. Am schönsten ist der Sonnenuntergang über dem Hafen.' },
  ole: { name: 'Ole', role: 'Fischer', pitch: 120, greet: ['Moin! Die Fische beißen heute nicht.', 'Riechst du das Salz? Herrlich.'], about: 'Wenn ein Gewitter aufzieht, bleibe ich an Land. Die Blitze über dem Meer sind gewaltig.' },
};

function iconTexture(ch: string, color: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.strokeStyle = '#1a1208';
  g.lineWidth = 5;
  if (ch === '…') {
    g.beginPath(); g.roundRect(6, 10, 52, 36, 10); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(18, 44); g.lineTo(14, 58); g.lineTo(30, 44); g.fill();
    g.fillStyle = color; for (const x of [20, 32, 44]) { g.fillRect(x - 3, 25, 6, 6); }
  } else {
    g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = color; g.font = 'bold 40px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 32, 34);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}
const ICONS = () => ({
  quest: new THREE.SpriteMaterial({ map: iconTexture('!', '#3a2400', '#ffd23a'), depthTest: false, color: new THREE.Color(2, 2, 2) }),
  ready: new THREE.SpriteMaterial({ map: iconTexture('?', '#3a2400', '#ffe98a'), depthTest: false, color: new THREE.Color(2, 2, 2) }),
  talk: new THREE.SpriteMaterial({ map: iconTexture('…', '#3a3020', '#f3efe6'), depthTest: false, color: new THREE.Color(1.6, 1.6, 1.6) }),
});

export class Npc {
  body: Humanoid;
  icon: THREE.Sprite;
  baseRot: number;
  rot: number;
  talking = false;
  gesture = 0;
  t = Math.random() * 10;
  home: THREE.Vector3;
  wander: number;
  target: THREE.Vector3 | null = null;
  walk = 0;
  waitT = 2;
  constructor(public id: string, x: number, y: number, z: number, rot: number, iconMats: ReturnType<typeof ICONS>, wander = 0) {
    this.body = buildHumanoid(NPC_SPECS[id]);
    this.body.group.position.set(x, y, z);
    this.home = new THREE.Vector3(x, y, z);
    this.baseRot = this.rot = rot;
    this.wander = wander;
    this.icon = new THREE.Sprite(iconMats.talk);
    this.icon.scale.set(0.5, 0.5, 0.5);
    this.icon.position.set(0, this.body.height + 0.45, 0);
    this.icon.renderOrder = 10;
    this.body.group.add(this.icon);
  }
  get pos() { return this.body.group.position; }
  get info() { return NPC_INFO[this.id]; }
}

// ============================================================ Monsters
export class Ooze implements Body {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  hw: number; h: number;
  onGround = false;
  hp: number; maxHp: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  hopT = Math.random() * 2;
  hitT = 0;
  squash = 0;
  attackCd = 0;
  dead = false;
  yaw = 0;
  constructor(public kind: string, public inTown: boolean, geo: THREE.BufferGeometry) {
    const look = OOZE_TYPES[kind];
    this.hw = 0.42 * look.size; this.h = 0.72 * look.size;
    this.maxHp = this.hp = kind === 'king' ? 70 : 22;
    this.mat = makeModelMaterial(false);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.scale.setScalar(look.size);
  }
}

// ============================================================ Manager
interface Drop { mesh: THREE.Mesh; item: string; n: number; vel: THREE.Vector3; t: number; coin: boolean; minis?: boolean }
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s: number; c: THREE.Color; g: number }

export class Entities {
  npcs: Npc[] = [];
  oozes: Ooze[] = [];
  drops: Drop[] = [];
  group = new THREE.Group();
  private iconMats = ICONS();
  private oozeGeo: Record<string, THREE.BufferGeometry> = {};
  private dropMat = makeModelMaterial(false, { emissiveBoost: 2 });
  private particles: Particle[] = [];
  private pMesh: THREE.InstancedMesh;
  private glows: THREE.Sprite[] = [];
  private banners: { mesh: THREE.Mesh; phase: number; base: THREE.Euler }[] = [];
  private propMeshes: THREE.InstancedMesh[] = [];
  private spawnT = 0;
  private dummy = new THREE.Object3D();
  glowEnabled = true;

  constructor(private game: Game) {
    for (const k of Object.keys(OOZE_TYPES)) this.oozeGeo[k] = buildOozeGeometry(OOZE_TYPES[k]);
    this.pMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 900);
    this.pMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(900 * 3), 3);
    this.pMesh.count = 0;
    this.pMesh.frustumCulled = false;
    this.group.add(this.pMesh);
    // lantern glow halos
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const g = gc.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,220,150,0.9)');
    grad.addColorStop(0.25, 'rgba(255,180,90,0.35)');
    grad.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const gt = new THREE.CanvasTexture(gc);
    for (let i = 0; i < 28; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: new THREE.Color(1.6, 1.3, 1.0) }));
      s.visible = false;
      s.renderOrder = 5;
      this.glows.push(s);
      this.group.add(s);
    }
  }

  // ------------------------------------------------------------ setup
  spawnNpcs() {
    for (const s of this.game.town.npcs) {
      const n = new Npc(s.id, s.x, s.y, s.z, s.rot, this.iconMats);
      this.npcs.push(n);
      this.group.add(n.body.group);
    }
    for (const [id, x, z, w] of [['lene', -4, 12, 10], ['ole', 50, 2, 8]] as const) {
      const n = new Npc(id, x, 27, z, 0, this.iconMats, w);
      this.npcs.push(n);
      this.group.add(n.body.group);
    }
  }

  buildProps(props: PropPlacement[]) {
    const byType = new Map<string, PropPlacement[]>();
    for (const p of props) {
      if (p.anim === 'banner') {
        const mat = makeModelMaterial(false);
        const mesh = new THREE.Mesh(getModelGeometry(p.type), mat);
        mesh.position.set(p.x, p.y, p.z);
        mesh.rotation.y = p.rot;
        const [sky, bl] = this.game.world.lightAt(p.x, p.y - 1, p.z);
        mat.uniforms.uLocalLight.value.set(sky, Math.min(1, bl));
        this.banners.push({ mesh, phase: Math.random() * 6, base: mesh.rotation.clone() });
        this.group.add(mesh);
        continue;
      }
      const arr = byType.get(p.type) ?? [];
      arr.push(p);
      byType.set(p.type, arr);
    }
    // instanced rendering: one InstancedMesh per prop type
    for (const [type, list] of byType) {
      const geo = getModelGeometry(type).clone();
      const lights = new Float32Array(list.length * 2);
      const mesh = new THREE.InstancedMesh(geo, makeModelMaterial(true), list.length);
      list.forEach((p, i) => {
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.rot, 0);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
        const [sky, bl] = this.game.world.lightAt(p.x, p.y, p.z);
        lights[i * 2] = sky;
        lights[i * 2 + 1] = Math.min(1, bl * 0.85);
      });
      geo.setAttribute('iLight', new THREE.InstancedBufferAttribute(lights, 2));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.propMeshes.push(mesh);
      this.group.add(mesh);
    }
  }

  // ------------------------------------------------------------ particles
  burst(x: number, y: number, z: number, color: number | THREE.Color, n: number, speed = 3, size = 0.09, life = 0.8, gravity = 14) {
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= 900) this.particles.shift();
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({ x, y, z, vx: Math.cos(a) * r * sp, vy: Math.abs(u) * sp + speed * 0.4, vz: Math.sin(a) * r * sp, life: life * (0.6 + Math.random() * 0.6), max: life, s: size * (0.6 + Math.random() * 0.8), c: c.clone().multiplyScalar(0.8 + Math.random() * 0.4), g: gravity });
    }
  }

  // ------------------------------------------------------------ drops
  spawnDrop(item: string, n: number, x: number, y: number, z: number) {
    const coin = item === 'coin';
    const geo = getModelGeometry(coin ? 'coin' : itemModelId(item), coin ? 1 / 22 : 1 / 26);
    const mesh = new THREE.Mesh(geo, this.dropMat);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.drops.push({ mesh, item, n, vel: new THREE.Vector3((Math.random() - 0.5) * 3, 4 + Math.random() * 2, (Math.random() - 0.5) * 3), t: 0, coin });
  }

  /** physical mini-voxel piece (carries n mini-voxels of a block item) */
  spawnMiniDrop(item: string, n: number, color: number, x: number, y: number, z: number) {
    const size = n >= 32 ? 0.2 : n >= 8 ? 0.16 : 0.11;
    const mat = this.miniMats.get(color) ?? new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.85) });
    this.miniMats.set(color, mat);
    const mesh = new THREE.Mesh(this.miniGeo, mat);
    mesh.scale.setScalar(size);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.drops.push({ mesh, item, n, vel: new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4), t: 0, coin: false, minis: true });
  }
  private miniGeo = new THREE.BoxGeometry(1, 1, 1);
  private miniMats = new Map<number, THREE.MeshBasicMaterial>();

  // ------------------------------------------------------------ monsters
  spawnOoze(kind: string, x: number, z: number, inTown: boolean) {
    const w = this.game.world;
    let y = 90;
    while (y > 1 && !w.isSolid(x, y - 1, z)) y--;
    if (y <= 1) return;
    const o = new Ooze(kind, inTown, this.oozeGeo[kind]);
    o.pos.set(x + 0.5, y, z + 0.5);
    o.yaw = Math.random() * 6;
    this.oozes.push(o);
    this.group.add(o.mesh);
    this.burst(o.pos.x, o.pos.y + 0.3, o.pos.z, OOZE_TYPES[kind].body, 10, 2);
  }

  killOoze(o: Ooze) {
    o.dead = true;
    const look = OOZE_TYPES[o.kind];
    this.burst(o.pos.x, o.pos.y + 0.4, o.pos.z, look.body, 40 * look.size, 5, 0.11, 1.0);
    this.burst(o.pos.x, o.pos.y + 0.4, o.pos.z, look.core, 16, 4, 0.13, 1.0);
    sfx.pop();
    const coins = 2 + Math.floor(Math.random() * 4) + (o.kind === 'king' ? 12 : 0);
    for (let i = 0; i < Math.min(coins, 6); i++) this.spawnDrop('coin', Math.ceil(coins / Math.min(coins, 6)), o.pos.x, o.pos.y + 0.5, o.pos.z);
    this.spawnDrop('gel', 1 + (Math.random() < 0.4 ? 1 : 0), o.pos.x, o.pos.y + 0.5, o.pos.z);
    if (Math.random() < 0.3) this.spawnDrop('ammo', 4, o.pos.x, o.pos.y + 0.5, o.pos.z);
    if (o.kind === 'king') for (let i = 0; i < 3; i++) this.spawnOoze('purple', Math.floor(o.pos.x + (Math.random() - 0.5) * 3), Math.floor(o.pos.z + (Math.random() - 0.5) * 3), o.inTown);
    this.game.onOozeKilled(o);
  }

  damageOoze(o: Ooze, dmg: number, knock: THREE.Vector3) {
    if (o.dead) return;
    o.hp -= dmg;
    o.hitT = 0.18;
    o.vel.x += knock.x * 6;
    o.vel.z += knock.z * 6;
    o.vel.y = Math.max(o.vel.y, 4);
    this.burst(o.pos.x, o.pos.y + 0.4, o.pos.z, OOZE_TYPES[o.kind].body, 8, 3);
    sfx.squish();
    this.game.ui.floatText(`-${dmg}`, o.pos.clone().add(new THREE.Vector3(0, o.h + 0.3, 0)));
    if (o.hp <= 0) this.killOoze(o);
  }

  private manageSpawns(dt: number) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = 1.0;
    const g = this.game;
    const p = g.player.pos;
    // quest ooze in town
    const q = g.quests.state['q_ooze'];
    const townAlive = this.oozes.filter((o) => o.inTown && !o.dead).length;
    if (q && q.status === 'active') {
      const need = Math.min(6, 13 - q.progress) - townAlive;
      for (let i = 0; i < need; i++) {
        const sp = g.town.oozeSpawns[Math.floor(Math.random() * g.town.oozeSpawns.length)];
        if (Math.hypot(sp[0] - p.x, sp[1] - p.z) < 6) continue;
        if (!g.world.isLoaded(sp[0], sp[1])) continue;
        this.spawnOoze(Math.random() < 0.8 ? 'purple' : 'green', sp[0], sp[1], true);
      }
    }
    // wilderness
    const distTown = Math.hypot(p.x, p.z);
    const wild = this.oozes.filter((o) => !o.inTown && !o.dead).length;
    if (distTown > 66 && wild < 9) {
      const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 22;
      const x = Math.floor(p.x + Math.cos(a) * r), z = Math.floor(p.z + Math.sin(a) * r);
      if (Math.hypot(x, z) > 64 && g.world.isLoaded(x, z)) {
        const biome = g.world.gen.biomeAt(x, z);
        let kind = biome === 'snow' || biome === 'mountain' ? 'blue' : biome === 'desert' || biome === 'beach' ? 'sand' : 'green';
        if (biome === 'ocean') return;
        if (g.sky.isNight && Math.random() < 0.18) kind = 'king';
        this.spawnOoze(kind, x, z, false);
      }
    }
  }

  // ------------------------------------------------------------ update
  update(dt: number, time: number) {
    const g = this.game;
    const player = g.player;
    const pp = player.pos;

    // NPCs
    const status = (id: string) => (g.quests.readyFor(id, (it) => g.inv.count(it)) ? 'ready' : g.quests.available(id) ? 'quest' : 'talk');
    for (const n of this.npcs) {
      n.t += dt;
      const d = n.pos.distanceTo(pp);
      const st = status(n.id);
      n.icon.material = st === 'ready' ? this.iconMats.ready : st === 'quest' ? this.iconMats.quest : this.iconMats.talk;
      n.icon.visible = d < 18 && !n.talking;
      n.icon.position.y = n.body.height + 0.45 + Math.sin(n.t * 2.5) * 0.06;
      const s = d < 5 ? 0.55 : 0.42;
      n.icon.scale.set(s, s, s);
      // wandering townsfolk
      let walking = false;
      if (n.wander && !n.talking && d > 3) {
        if (!n.target) {
          n.waitT -= dt;
          if (n.waitT <= 0) {
            const a = Math.random() * Math.PI * 2;
            n.target = n.home.clone().add(new THREE.Vector3(Math.cos(a) * n.wander * Math.random(), 0, Math.sin(a) * n.wander * Math.random()));
          }
        } else {
          const dir = n.target.clone().sub(n.pos);
          dir.y = 0;
          if (dir.length() < 0.3) { n.target = null; n.waitT = 2 + Math.random() * 4; }
          else {
            dir.normalize();
            const nx = n.pos.x + dir.x * dt * 1.4, nz = n.pos.z + dir.z * dt * 1.4;
            if (!g.world.isSolid(nx, n.pos.y + 0.5, nz) && g.world.isSolid(nx, n.pos.y - 0.5, nz)) { n.pos.x = nx; n.pos.z = nz; walking = true; n.baseRot = Math.atan2(dir.x, dir.z); }
            else { n.target = null; n.waitT = 1; }
          }
        }
      }
      // face the player while near / talking
      let want = n.baseRot;
      if (d < 4.5 || n.talking) want = Math.atan2(pp.x - n.pos.x, pp.z - n.pos.z);
      let diff = want - n.rot;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      n.rot += diff * Math.min(1, dt * 6);
      n.body.group.rotation.y = n.rot;
      // animation
      const b = n.body;
      n.walk += dt * (walking ? 9 : 0);
      const sw = walking ? Math.sin(n.walk) * 0.6 : 0;
      b.legL.rotation.x = sw;
      b.legR.rotation.x = -sw;
      b.armL.rotation.x = -sw * 0.8;
      b.torso.position.y = 12 * CH_SCALE + Math.sin(n.t * 1.8) * 0.006;
      b.head.rotation.x = Math.sin(n.t * 0.7) * 0.05;
      b.head.rotation.y = Math.sin(n.t * 0.45) * 0.15;
      if (n.talking) {
        n.gesture += dt;
        b.armR.rotation.x = -0.9 + Math.sin(n.gesture * 4) * 0.35;
        b.armR.rotation.z = 0.2 + Math.sin(n.gesture * 3) * 0.15;
        b.armL.rotation.x = -0.3 + Math.sin(n.gesture * 3.3 + 1) * 0.25;
        b.head.rotation.x = Math.sin(n.gesture * 5) * 0.08;
      } else {
        b.armR.rotation.x = walking ? sw * 0.8 : Math.sin(n.t * 1.2) * 0.05;
        b.armR.rotation.z = 0;
      }
      const [sky, bl] = g.world.lightAt(n.pos.x, n.pos.y, n.pos.z);
      b.material.uniforms.uLocalLight.value.set(Math.max(sky, 0.16), Math.min(1, Math.sqrt(bl) * 0.95));
    }

    // Ooze
    this.manageSpawns(dt);
    for (const o of this.oozes) {
      if (o.dead) continue;
      const dx = pp.x - o.pos.x, dz = pp.z - o.pos.z;
      const dist = Math.hypot(dx, dz);
      const aggro = dist < (o.inTown ? 10 : 16);
      o.hopT -= dt;
      if (o.onGround) {
        o.vel.x *= 0.82; o.vel.z *= 0.82;
        if (o.hopT <= 0) {
          o.hopT = aggro ? 0.7 + Math.random() * 0.4 : 1.5 + Math.random() * 2;
          const a = aggro ? Math.atan2(dx, dz) : o.yaw + (Math.random() - 0.5) * 2;
          o.yaw = a;
          const sp = aggro ? 3.8 : 1.6;
          o.vel.set(Math.sin(a) * sp, o.kind === 'king' ? 6.5 : 7, Math.cos(a) * sp);
          o.squash = 1;
        }
      }
      o.vel.y -= 22 * dt;
      const wasAir = !o.onGround;
      moveBody(g.world, o, dt);
      if (o.onGround && wasAir) { o.squash = -1; if (dist < 14) sfx.squish(); }
      if (o.pos.y < 2) o.dead = true;
      o.squash *= Math.exp(-dt * 7);
      const look = OOZE_TYPES[o.kind];
      const sq = o.squash;
      o.mesh.scale.set(look.size * (1 - sq * 0.18), look.size * (1 + sq * 0.3), look.size * (1 - sq * 0.18));
      o.mesh.position.copy(o.pos);
      let dy = o.yaw - o.mesh.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      o.mesh.rotation.y += dy * Math.min(1, dt * 8);
      o.hitT = Math.max(0, o.hitT - dt);
      o.mat.uniforms.uHit.value = o.hitT > 0 ? 0.7 : 0;
      const [sky, bl] = g.world.lightAt(o.pos.x, o.pos.y, o.pos.z);
      o.mat.uniforms.uLocalLight.value.set(Math.max(sky, 0.12), Math.min(1, Math.sqrt(bl)));
      // attack
      o.attackCd -= dt;
      const dy3 = pp.y - o.pos.y;
      if (dist < o.hw + 0.55 && dy3 > -1 && dy3 < 1.6 && o.attackCd <= 0 && !g.paused) {
        o.attackCd = 1.0;
        g.player.damage(o.kind === 'king' ? 14 : 6, new THREE.Vector3(dx, 0, dz).normalize());
      }
      if (dist > 90) o.dead = true;
    }
    for (const o of this.oozes) if (o.dead && o.mesh.parent) { this.group.remove(o.mesh); o.mat.dispose(); }
    this.oozes = this.oozes.filter((o) => !o.dead);

    // drops
    const [psky, pbl] = g.world.lightAt(pp.x, pp.y, pp.z);
    this.dropMat.uniforms.uLocalLight.value.set(Math.max(psky, 0.3), Math.min(1, pbl + 0.2));
    for (const d of this.drops) {
      d.t += dt;
      const m = d.mesh;
      const toP = new THREE.Vector3(pp.x - m.position.x, pp.y + 0.8 - m.position.y, pp.z - m.position.z);
      const dist = toP.length();
      if (dist < 2.8 && d.t > 0.35) {
        m.position.addScaledVector(toP.normalize(), dt * 10);
        if (dist < 0.6) {
          if (d.minis) g.pickupMinis(d.item, d.n); else g.pickup(d.item, d.n);
          d.t = -999;
        }
      } else {
        d.vel.y -= 18 * dt;
        const nx = m.position.x + d.vel.x * dt, ny = m.position.y + d.vel.y * dt, nz = m.position.z + d.vel.z * dt;
        if (g.world.isSolid(nx, ny - 0.15, nz)) { d.vel.y = Math.abs(d.vel.y) > 2 ? -d.vel.y * 0.3 : 0; d.vel.x *= 0.6; d.vel.z *= 0.6; m.position.y = Math.max(m.position.y, Math.floor(ny - 0.15) + 1.15); }
        else m.position.y = ny;
        if (!g.world.isSolid(nx, m.position.y, m.position.z)) m.position.x = nx; else d.vel.x = 0;
        if (!g.world.isSolid(m.position.x, m.position.y, nz)) m.position.z = nz; else d.vel.z = 0;
      }
      m.rotation.y += dt * 2.5;
      if (d.minis) m.rotation.x += dt * 1.7;
      if (d.t > 120) d.t = -999;
    }
    for (const d of this.drops) if (d.t < -100) this.group.remove(d.mesh);
    this.drops = this.drops.filter((d) => d.t > -100);

    // particles
    const pm = this.pMesh;
    let n = 0;
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.g * dt;
      let ny = p.y + p.vy * dt;
      if (p.g > 0 && g.world.isSolid(p.x, ny, p.z)) { p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; ny = p.y; }
      p.x += p.vx * dt; p.y = ny; p.z += p.vz * dt;
      const s = p.s * Math.min(1, p.life / (p.max * 0.4));
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 3, p.life * 2, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      pm.setMatrixAt(n, this.dummy.matrix);
      pm.setColorAt(n, p.c);
      n++;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    pm.count = n;
    pm.instanceMatrix.needsUpdate = true;
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;

    // banners sway
    for (const b of this.banners) {
      b.mesh.rotation.x = b.base.x + Math.sin(time * 1.3 + b.phase) * 0.06 + Math.sin(time * 3.1 + b.phase) * 0.02;
      b.mesh.rotation.z = Math.sin(time * 0.9 + b.phase) * 0.03;
    }

    // lantern glows (nearest light sources)
    const lights = this.glowEnabled ? g.world.lightsNear(pp.x, pp.z, 26) : [];
    lights.sort((a, b) => (a.x - pp.x) ** 2 + (a.z - pp.z) ** 2 - ((b.x - pp.x) ** 2 + (b.z - pp.z) ** 2));
    const nightBoost = 0.55 + (1 - g.sky.daylight) * 0.6;
    for (let i = 0; i < this.glows.length; i++) {
      const s = this.glows[i];
      const l = lights[i];
      if (!l || (l.x - pp.x) ** 2 + (l.z - pp.z) ** 2 > 26 * 26) { s.visible = false; continue; }
      s.visible = true;
      const fl = 1 + Math.sin(time * 9 + l.x * 3) * Math.sin(time * 5.7 + l.z) * 0.12;
      s.position.set(l.x, l.y + 0.05, l.z);
      const sz = (0.7 + l.r * 0.12) * fl;
      s.scale.set(sz, sz, sz);
      (s.material as THREE.SpriteMaterial).opacity = nightBoost * fl;
    }
  }

  nearestNpc(pos: THREE.Vector3, maxD: number, dir?: THREE.Vector3): Npc | null {
    let best: Npc | null = null, bd = maxD;
    for (const n of this.npcs) {
      const c = n.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
      const d = c.distanceTo(pos);
      if (d > bd) continue;
      if (dir) {
        const to = c.sub(pos).normalize();
        if (to.dot(dir) < 0.75 && d > 1.6) continue;
      }
      bd = d;
      best = n;
    }
    return best;
  }

  /** ray vs ooze (sphere) */
  raycastOoze(o: THREE.Vector3, d: THREE.Vector3, maxD: number): { ooze: Ooze; dist: number } | null {
    let best: { ooze: Ooze; dist: number } | null = null;
    for (const z of this.oozes) {
      const c = z.pos.clone().add(new THREE.Vector3(0, z.h * 0.5, 0));
      const r = z.hw * 1.15;
      const oc = o.clone().sub(c);
      const b = oc.dot(d);
      const cc = oc.dot(oc) - r * r;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxD) continue;
      if (!best || t < best.dist) best = { ooze: z, dist: t };
    }
    return best;
  }

  clearMonsters() {
    for (const o of this.oozes) { this.group.remove(o.mesh); o.mat.dispose(); }
    this.oozes = [];
  }
}

export function seededRot(x: number, z: number) {
  return hash2(x, z, 1) * Math.PI * 2;
}
