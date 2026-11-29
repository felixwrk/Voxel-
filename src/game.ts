import * as THREE from 'three';
import { buildBlockTextures } from './textures';
import { VoxWorld } from './voxworld';
import { areaAt, Area } from './worlddef';
import { Net, Msg, PlayerState, Welcome } from './net';
import { RemoteAvatar } from './avatars';
import { PLAYER_COLORS } from './characters';
import { Sky, Weather } from './sky';
import { Pipeline } from './post';
import { Entities, Enemy, Npc } from './entities';
import { Player } from './player';
import { ViewModel } from './viewmodel';
import { UI } from './ui';
import { Input } from './input';
import { ITEMS } from './items';
import { LU, V3 } from './lighting';
import { sfx } from './audio';
import { STEPS, stepIndex, storyLine, Line } from './story';
import { loadSettings, saveSettings, Settings, IS_MOBILE, loadSave, writeSave, clearSave } from './settings';
import './props3';

// ---------------------------------------------------------------------------
// Quality presets (pixel ratio is additionally capped: 1.5 desktop / 1.25 mobile)
// ---------------------------------------------------------------------------
const DPR_CAP = IS_MOBILE ? 1.25 : 1.5;
const Q = [
  { name: 'Niedrig', pr: 0.7, shadow: 0, view: 64 },
  { name: 'Mittel', pr: 1.0, shadow: 1024, view: 80 },
  { name: 'Hoch', pr: 1.5, shadow: IS_MOBILE ? 1024 : 2048, view: 96 },
  { name: 'Ultra', pr: 1.5, shadow: IS_MOBILE ? 1024 : 2048, view: 128 },
];
export const SLOTS = ['sword', 'pistol', 'potion'] as const;
const SAVE_V = 3;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _l: [number, number] = [0, 0];
const _c = new THREE.Color(), _c2 = new THREE.Color();
const _size = new THREE.Vector2();

export interface Bag { coins: number; potions: number; ammo: number; mag: number; pistol: boolean; keys: string[] }

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.06, 600);
  settings: Settings = loadSettings();
  world!: VoxWorld;
  sky!: Sky;
  pipeline!: Pipeline;
  entities!: Entities;
  player!: Player;
  vm!: ViewModel;
  ui!: UI;
  input: Input;
  tex!: THREE.DataArrayTexture;
  sun = new THREE.DirectionalLight(0xffffff, 2);
  hemi = new THREE.HemisphereLight(0xbcd0ff, 0x4a3a2a, 1);
  fog = new THREE.Fog(0xb8cce0, 40, 160);
  state: 'loading' | 'menu' | 'play' = 'loading';
  paused = false;
  godMode = false;
  fps = 60;
  frameMs = 0;
  drawCalls = 0;
  triangles = 0;
  camShake = 0;
  quality = 2;
  // ---------------- story / inventory
  step = 0;
  bag: Bag = { coins: 0, potions: 0, ammo: 0, mag: 7, pistol: false, keys: [] };
  slot = 0;
  openedChests = new Set<string>();
  openedDoors = new Set<string>();
  bossDefeated = false;
  kills = 0;
  playTime = 0;
  checkpoint = new THREE.Vector3(-12.5, 8, -9.5);
  area: Area | null = null;
  // ---------------- combat state
  private combo = 0;
  private comboT = 0;
  private attackCd = 0;
  private pendingHit = 0;
  private pendingDmg = 0;
  private reloadT = 0;
  private potionCd = 0;
  private muzzle = 0;
  private deadT = 0;
  private portal: THREE.Mesh | null = null;
  // ---------------- misc
  private last = performance.now();
  private time = 0;
  private saveT = 0;
  private menuAngle = 0.6;
  private fpsAcc = 0;
  private fpsN = 0;
  private autoT = 0;
  private fogNear = 40;
  private fogFar = 160;
  private underK = 0;
  private stepT = 0;
  private shadowFrame = 0;
  net = new Net();
  avatars = new Map<string, RemoteAvatar>();
  private netT = 0;
  actFlag = 0;
  playerName = localStorage.getItem('mvrpg-name') || 'Abenteurer-' + Math.floor(Math.random() * 900 + 100);
  playerColor = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.quality = this.settings.quality;
    this.input = new Input(canvas);
    const pc = Number(localStorage.getItem('mvrpg-color'));
    if (pc) this.playerColor = pc;
    this.input.onWheel = (d) => this.selectSlot((this.slot + d + 3) % 3);
    this.applyInputSettings();
    // lights: ONE directional sun/moon with a shadow map + hemisphere ambient
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -36; sc.right = sc.top = 36; sc.near = 1; sc.far = 220;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.scene.fog = this.fog;
    addEventListener('resize', () => this.resize());
    document.addEventListener('pointerlockchange', () => {
      if (this.state === 'play' && !document.pointerLockElement && !this.ui.modalOpen && !IS_MOBILE) this.ui.openPause();
    });
    addEventListener('beforeunload', () => { if (this.state === 'play') this.saveGame(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.saveGame(); });
  }

  private stepLoad = (msg: string, f: number) => {
    this.ui?.setLoading(msg, f);
    return new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  };

  async init() {
    this.ui = new UI(this);
    await this.stepLoad('Erzeuge HD Mikro-Voxel-Texturen …', 0.05);
    this.tex = await buildBlockTextures({ res: this.settings.texRes, pack: this.settings.texPack, baseUrl: './' });
    await this.stepLoad('Baue Brisenhafen, den Düsterwald und die Katakomben …', 0.15);
    this.world = new VoxWorld(this.tex);
    this.scene.add(this.world.root);
    this.sky = new Sky(this.world, this.quality / 3);
    this.sky.onThunder = (d) => sfx.thunder(d);
    this.sky.onSplash = (x, y, z) => this.entities.burst(x, y + 0.05, z, 0xbfd8f0, 2, 1.2, 0.05, 0.3, 10);
    this.scene.add(this.sky.group);
    this.pipeline = new Pipeline(this.renderer);
    this.pipeline.raysQuality = this.settings.godRays;
    this.pipeline.exposure = 1.08;
    this.player = new Player(this);
    this.vm = new ViewModel();
    this.applyQuality();
    const save = loadSave();
    const valid = save && save.v === SAVE_V;
    if (valid) this.loadSaveData(save); else this.freshStart();
    if (this.settings.weatherMode !== 'auto') this.sky.setWeather(this.settings.weatherMode, false);

    await this.stepLoad('Platziere Bäume, Laternen & Requisiten (Instancing) …', 0.3);
    this.world.buildProps();
    this.entities = new Entities(this);
    this.scene.add(this.entities.group);
    this.entities.spawnAll(this.world.def.monsters, this.bossDefeated);
    for (const id of this.openedDoors) this.entities.openDoor(id, true);
    for (const id of this.openedChests) this.entities.markChestOpened(id);
    this.entities.glowEnabled = this.settings.lanternQuality === 1;
    LU.uFlicker.value = this.settings.lanternQuality;
    if (this.bossDefeated) this.spawnPortal();
    this.setupNet();

    // mesh the zones around the menu camera and the player (Web Workers)
    const p = this.player.pos;
    this.world.update(p.x, p.z);
    for (let i = 0; i < 600; i++) {
      const miss = this.world.missingNear(p.x, p.z, 40) + this.world.missingNear(8, 2, 40);
      this.ui.setLoading(`Greedy-Meshing der Mikro-Voxel-Zonen … (${this.world.zonesDone} fertig)`, 0.4 + Math.min(0.5, this.world.zonesDone / 40));
      if (miss === 0) break;
      this.world.update(i % 2 ? p.x : 8, i % 2 ? p.z : 2);
      await new Promise((r) => setTimeout(r, 40));
    }
    await this.stepLoad('Rendere Item-Icons …', 0.92);
    this.ui.buildIcons();
    this.resize();
    this.ui.setLoading(null);
    this.state = 'menu';
    this.ui.showMenu();
    const room = new URLSearchParams(location.search).get('room');
    if (room) this.ui.openMultiplayer(room);
    requestAnimationFrame(this.loop);
  }

  private freshStart() {
    const s = this.world.def.landmarks.spawn;
    this.player.pos.set(s[0], s[1], s[2]);
    this.player.yaw = Math.PI * 0.5;
    this.player.pitch = -0.05;
    this.player.hp = 100;
    this.checkpoint.set(s[0], s[1], s[2]);
    this.bag = { coins: 10, potions: 1, ammo: 0, mag: 7, pistol: false, keys: [] };
    this.step = 0;
    this.slot = 0;
    this.kills = 0;
    this.playTime = 0;
    this.openedChests.clear();
    this.openedDoors.clear();
    this.bossDefeated = false;
    this.sky.time = 0.34;
  }

  hasSave() {
    const s = loadSave();
    return !!s && s.v === SAVE_V;
  }

  // ------------------------------------------------------------ save / load
  saveGame() {
    if (this.state !== 'play' && this.state !== 'menu') return;
    if (this.net.role === 'client') return;
    writeSave({
      v: SAVE_V, step: this.step, bag: this.bag, slot: this.slot, chests: [...this.openedChests], doors: [...this.openedDoors],
      boss: this.bossDefeated, kills: this.kills, playTime: this.playTime, cp: this.checkpoint.toArray(),
      player: this.player.serialize(), time: this.sky.time, weather: this.sky.weather, autoWeather: this.sky.autoWeather,
    });
  }
  private loadSaveData(s: any) {
    try {
      this.freshStart();
      this.player.load(s.player);
      this.step = s.step ?? 0;
      this.bag = { ...this.bag, ...s.bag };
      this.slot = s.slot ?? 0;
      this.openedChests = new Set(s.chests ?? []);
      this.openedDoors = new Set(s.doors ?? []);
      this.bossDefeated = !!s.boss;
      this.kills = s.kills ?? 0;
      this.playTime = s.playTime ?? 0;
      if (s.cp) this.checkpoint.fromArray(s.cp);
      this.sky.time = s.time ?? 0.34;
      if (s.weather) this.sky.setWeather(s.weather, s.autoWeather ?? true);
    } catch (e) {
      console.warn('Savegame defekt – starte neu', e);
      this.freshStart();
    }
  }
  newGame() {
    clearSave();
    location.reload();
  }

  // ------------------------------------------------------------ state
  play() {
    this.state = 'play';
    this.ui.hideMenu();
    this.ui.showHud(true);
    this.input.enabled = true;
    sfx.unlock();
    sfx.setVolume(this.settings.volume);
    if (!IS_MOBILE) this.input.requestLock();
    this.ui.markHotbar();
    this.vm.setItem(this.slotItem());
    if (this.step === 0 && !localStorage.getItem('mvrpg-intro3')) {
      localStorage.setItem('mvrpg-intro3', '1');
      this.ui.toast('Brisenhafen bebt … Sprich mit Marla, der Wirtin der Taverne.', 'quest');
      this.ui.toast(IS_MOBILE ? 'Stick = laufen · rechts wischen = umsehen · ⚔ angreifen · 💬 sprechen' : 'WASD laufen · Maus umsehen · Klick angreifen · E sprechen · Shift sprinten · Q/Strg ausweichen');
    }
  }
  toMenu() {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.exitLock();
    this.ui.closeDialog();
    this.ui.showMenu();
  }
  resumeControls() {
    if (this.state === 'play' && !this.ui.modalOpen && !IS_MOBILE) this.input.requestLock();
  }

  // ------------------------------------------------------------ quality
  applyQuality() {
    const q = Q[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP, q.pr));
    this.renderer.shadowMap.enabled = q.shadow > 0;
    if (q.shadow && this.sun.shadow.mapSize.x !== q.shadow) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.sun.castShadow = q.shadow > 0;
    this.world.viewDist = q.view;
    this.camera.far = q.view + 60;
    this.camera.updateProjectionMatrix();
    this.resize();
  }
  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.renderer.getDrawingBufferSize(_size);
    this.pipeline?.setSize(_size.x, _size.y);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.vm?.setAspect(this.camera.aspect);
  }
  private applyInputSettings() {
    this.input.sensitivity = this.settings.sensitivity;
    this.input.touchSensitivity = this.settings.touchSensitivity;
  }
  async applySettings(key: keyof Settings) {
    saveSettings(this.settings);
    const s = this.settings;
    switch (key) {
      case 'texRes':
      case 'texPack': {
        const old = this.tex;
        this.tex = await buildBlockTextures({ res: s.texRes, pack: s.texPack, baseUrl: './' });
        this.world.setTexture(this.tex);
        old.dispose();
        break;
      }
      case 'quality': this.quality = s.quality; this.applyQuality(); break;
      case 'godRays': this.pipeline.raysQuality = s.godRays; break;
      case 'lanternQuality': LU.uFlicker.value = s.lanternQuality; this.entities.glowEnabled = s.lanternQuality === 1; break;
      case 'weatherMode': this.sky.setWeather(s.weatherMode === 'auto' ? this.sky.weather : s.weatherMode, s.weatherMode === 'auto'); break;
      case 'volume': sfx.setVolume(s.volume); break;
      default: this.applyInputSettings();
    }
  }
  /** FPS adaptation: lower the preset when the frame rate stays low */
  private autoQuality(dt: number) {
    if (!this.settings.autoQuality || this.state !== 'play') return;
    this.autoT += dt;
    if (this.autoT < 4) return;
    if (this.fps < 38 && this.quality > 0) {
      this.quality--;
      this.applyQuality();
      this.ui.toast(`Auto-Qualität: ${Q[this.quality].name} (${Math.round(this.fps)} FPS)`);
      this.autoT = 0;
    } else if (this.fps > 58 && this.quality < this.settings.quality && this.autoT > 12) {
      this.quality++;
      this.applyQuality();
      this.autoT = 0;
    } else if (this.autoT > 12) this.autoT = 4;
  }

  // ------------------------------------------------------------ inventory helpers
  slotItem(i = this.slot): string | null {
    const id = SLOTS[i];
    if (id === 'pistol' && !this.bag.pistol) return null;
    if (id === 'potion' && this.bag.potions <= 0) return null;
    return id;
  }
  selectSlot(i: number) {
    if (i === this.slot) return;
    if (SLOTS[i] === 'pistol' && !this.bag.pistol) { this.ui.toast('Du hast noch keine Pistole – Erin hat eine für dich.'); return; }
    this.slot = i;
    this.reloadT = 0;
    this.ui.markHotbar();
    this.vm.setItem(this.slotItem());
    sfx.click();
  }
  hasKey(k: string) { return this.bag.keys.includes(k); }

  pickup(item: string, n: number) {
    const b = this.bag;
    if (item === 'coin') { b.coins += n; sfx.coin(); this.ui.markHotbar(); return; }
    if (item === 'potion') b.potions += n;
    else if (item === 'ammo') b.ammo += n;
    else if (ITEMS[item]?.kind === 'misc') {
      if (!b.keys.includes(item)) b.keys.push(item);
      this.ui.showItemBanner(item);
      sfx.quest();
      const want = STEPS[this.step];
      if (want?.target === 'item' && want.item === item) this.advance();
    }
    sfx.coin();
    this.ui.toast(`+${n > 1 ? n + '× ' : ''}${ITEMS[item]?.name ?? item}`);
    this.ui.markHotbar();
  }
  buy(item: string) {
    const d = ITEMS[item];
    if (!d.price) return;
    if (this.bag.coins < d.price) { this.ui.toast('Nicht genug Münzen!'); sfx.empty(); return; }
    this.bag.coins -= d.price;
    this.pickup(item, item === 'ammo' ? 10 : 1);
  }
  drinkPotion() {
    if (this.potionCd > 0 || this.player.dead) return;
    if (this.bag.potions <= 0) { this.ui.toast('Keine Heiltränke!'); sfx.empty(); return; }
    if (this.player.hp >= this.player.maxHp) { this.ui.toast('Du bist bei voller Gesundheit.'); return; }
    this.bag.potions--;
    this.player.heal(ITEMS.potion.heal ?? 45);
    this.potionCd = 1.0;
    this.vm.play('eat', 0.9);
    sfx.drink();
    const e = this.player.pos;
    this.entities.burst(e.x, e.y + 1, e.z, 0xff5a7a, 16, 2, 0.06, 0.8, -2);
    this.ui.markHotbar();
    if (this.slot === 2 && this.bag.potions <= 0) this.vm.setItem(null);
  }

  // ------------------------------------------------------------ story
  get stepDef() { return STEPS[this.step]; }
  npcHasStory(id: string) { return !!storyLine(id, STEPS[this.step]?.id ?? '') && STEPS[this.step]?.npc === id; }
  storyFor(npc: Npc): Line | null {
    const s = STEPS[this.step];
    const l = storyLine(npc.id, s?.id ?? '');
    return l && (s.npc === npc.id || s.id === 'done') ? l : null;
  }
  storyAction(line: Line) {
    if (line.action === 'give_pistol') {
      this.bag.pistol = true;
      this.bag.ammo += 14;
      this.bag.mag = 7;
      this.ui.showItemBanner('pistol');
      this.advance();
    } else if (line.action === 'give_potions') {
      this.bag.potions += 3;
      this.ui.toast('+3 Heiltränke', 'quest');
      this.advance();
    } else if (line.action === 'advance') {
      if (STEPS[this.step].id === 'return') { this.bag.coins += 100; sfx.victory(); }
      this.advance();
    }
    this.ui.markHotbar();
  }
  advance() {
    if (this.step >= STEPS.length - 1) return;
    this.step++;
    const s = STEPS[this.step];
    sfx.quest();
    this.ui.toast(`Neues Ziel: ${s.title}`, 'quest');
    this.ui.flashObjective();
    this.saveGame();
  }
  /** world position of the current quest target (for marker + minimap) */
  questTarget(out: THREE.Vector3): THREE.Vector3 | null {
    const s = STEPS[this.step];
    if (!s) return null;
    const lm = this.world.def.landmarks;
    if (s.target === 'npc') { const n = this.entities.npcs.find((n) => n.id === s.npc); return n ? out.copy(n.pos) : null; }
    const map: Record<string, string> = { to_ruins: 'ruins', find_key: 'ruins', enter_catacombs: 'gateA', crystal_key: 'crypt', to_vault: 'vault', find_seal: 'vault', boss: 'arena' };
    if (s.id === 'find_key') { const c = this.world.def.chests.find((c) => c.id === 'ruin_chest')!; return out.set(c.x, c.y, c.z); }
    if (s.id === 'crystal_key') { const c = this.world.def.chests.find((c) => c.id === 'l1_south')!; return out.set(c.x, c.y, c.z); }
    if (s.id === 'find_seal') { const c = this.world.def.chests.find((c) => c.id === 'l2_seal')!; return out.set(c.x, c.y, c.z); }
    const k = map[s.id];
    if (k && lm[k]) return out.fromArray(lm[k]);
    return null;
  }
  private storyTick(dt: number) {
    this.stepT += dt;
    if (this.stepT < 0.25) return;
    this.stepT = 0;
    const s = STEPS[this.step];
    const p = this.player.pos;
    const lm = this.world.def.landmarks;
    if (s.id === 'to_ruins' && Math.hypot(p.x - lm.ruins[0], p.z - lm.ruins[2]) < 20) { this.advance(); this.ui.showAreaTitle('Ruinen von Altfels'); }
    if (s.id === 'to_vault' && p.y < lm.vault[1] + 3 && Math.hypot(p.x - lm.vault[0], p.z - lm.vault[2]) < 16) { this.advance(); this.checkpoint.set(lm.vault[0], lm.vault[1], lm.vault[2]); }
    // checkpoints
    if (s.id === 'crystal_key' || s.id === 'enter_catacombs') if (this.openedDoors.has('gate_a') && p.y < -3 && this.checkpoint.y > 0) this.checkpoint.fromArray(lm.gateA).x += 2;
    // portal back to town
    if (this.portal && this.portal.visible && p.distanceTo(this.portal.position) < 1.6) this.teleportHome();
  }
  onEnemyKilled(_e: Enemy) { this.kills++; }
  onBlocked() { this.entities.burst(this.player.pos.x - Math.sin(this.player.yaw) * 0.8, this.player.pos.y + 1.3, this.player.pos.z - Math.cos(this.player.yaw) * 0.8, 0xffe7a0, 10, 3, 0.05, 0.3); }
  shakeCam(s: number) { this.camShake = Math.max(this.camShake, s); }
  onBossAwake() {
    sfx.roar();
    this.ui.showBossBar(true);
    this.ui.showAreaTitle('Der Wächter der Tiefe', 'boss');
    const lm = this.world.def.landmarks.arena;
    this.checkpoint.set(lm[0] - 14, lm[1], lm[2]);
  }
  onBossDefeated() {
    this.ui.toast('Der Wächter der Tiefe wankt …', 'quest');
    sfx.roar();
  }
  onBossGone() {
    this.bossDefeated = true;
    this.ui.showBossBar(false);
    sfx.victory();
    this.bag.coins += 250;
    this.bag.potions += 2;
    if (STEPS[this.step].id === 'boss') this.advance();
    this.spawnPortal();
    this.ui.showVictory({ time: this.playTime, kills: this.kills, coins: 250 });
    this.saveGame();
  }
  private spawnPortal() {
    if (this.portal) return;
    const a = this.world.def.landmarks.arena;
    const geo = new THREE.TorusGeometry(1.3, 0.18, 6, 20);
    const portal = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.8, 3) }));
    const inner = new THREE.Mesh(new THREE.CircleGeometry(1.15, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.9, 2.2), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    portal.add(inner);
    portal.position.set(a[0], a[1] + 1.6, a[2]);
    portal.rotation.y = Math.PI / 2;
    this.portal = portal;
    this.scene.add(portal);
  }
  private teleportHome() {
    const s = this.world.def.landmarks.plaza ?? this.world.def.landmarks.spawn;
    this.player.pos.set(s[0], s[1] + 0.2, s[2]);
    this.player.vel.set(0, 0, 0);
    this.checkpoint.copy(this.player.pos);
    sfx.quest();
    this.ui.fade();
    this.ui.toast('Zurück in Brisenhafen!', 'quest');
  }
  respawnAtCheckpoint() {
    this.player.pos.copy(this.checkpoint);
    this.player.vel.set(0, 0, 0);
  }
  onDeath() {
    this.deadT = 2.4;
    this.ui.showDeath(true);
    this.input.exitLock();
  }
  private revive() {
    const p = this.player;
    p.dead = false;
    p.hp = p.maxHp;
    p.stamina = 100;
    this.respawnAtCheckpoint();
    const lost = Math.floor(this.bag.coins * 0.1);
    this.bag.coins -= lost;
    // the boss regains his strength
    const b = this.entities.boss;
    if (b && b.state !== 'dead' && b.state !== 'dying' && b.state !== 'sleep') {
      b.hp = b.maxHp; b.phase2 = false; b.state = 'sleep'; b.stateT = 0;
      const a = this.world.def.monsters.find((m) => m.kind === 'boss')!;
      b.pos.set(a.x, a.y, a.z);
      this.ui.showBossBar(false);
    }
    this.ui.showDeath(false);
    this.ui.toast(`Du erwachst erneut … (−${lost} Münzen)`);
    this.resumeControls();
  }

  // ------------------------------------------------------------ interaction per frame
  private handleActions(dt: number) {
    const inp = this.input;
    const p = this.player;
    const eye = _v2.copy(p.eyePos);
    const dir = p.lookDir();
    const en = this.entities;
    this.attackCd -= dt;
    this.comboT -= dt;
    this.potionCd -= dt;

    for (let i = 0; i < 3; i++) if (inp.consume('Digit' + (i + 1))) this.selectSlot(i);
    if (inp.consume('KeyJ') || inp.consume('Tab')) { this.ui.openJournal(); return; }
    if (inp.consume('KeyP')) { this.ui.openPause(); return; }
    if (inp.consume('KeyT') || inp.consume('Enter')) { this.ui.openChat(); return; }
    if (inp.consume('KeyM')) this.ui.toggleBigMap();
    if (inp.consume('KeyH')) this.drinkPotion();
    if (inp.consume('KeyQ') || inp.consume('ControlLeft') || inp.consume('Dodge')) p.dodge();

    const item = this.slotItem();
    this.vm.setItem(item);

    // ---------------- interaction targets
    const npc = en.nearestNpc(eye, 3.6, dir);
    const chest = npc ? null : this.chestInReach(eye, dir);
    const door = npc || chest ? null : this.doorInReach();
    let prompt: string | null = null;
    if (npc) prompt = `Sprechen mit ${npc.info.name}`;
    else if (chest) prompt = 'Truhe öffnen';
    else if (door) prompt = this.hasKey(door.def.key) ? `${door.def.label} öffnen (${ITEMS[door.def.key].name})` : `${door.def.label} – verschlossen`;
    this.ui.setPrompt(prompt);
    const enemyHit = en.rayHit(eye, dir, item === 'pistol' ? 60 : 3.2);
    this.ui.setCrosshair(enemyHit ? 'enemy' : prompt ? 'npc' : '');
    if (inp.consume('KeyE')) {
      if (npc) { this.ui.openDialog(npc); return; }
      if (chest) { this.openChest(chest.id); return; }
      if (door) {
        if (this.hasKey(door.def.key)) this.openDoor(door.def.id);
        else { this.ui.toast(`Verschlossen. Benötigt: ${ITEMS[door.def.key].name}`); sfx.empty(); }
      }
    }

    // ---------------- block (sword + right mouse / 🛡)
    p.blocking = item === 'sword' && (inp.useHeld || inp.keys.has('KeyF')) && p.stamina > 1 && !p.dead;
    this.vm.blockHold += ((p.blocking ? 1 : 0) - this.vm.blockHold) * Math.min(1, dt * 14);

    // ---------------- pending melee hit (applied mid-swing)
    if (this.pendingHit > 0) {
      this.pendingHit -= dt;
      if (this.pendingHit <= 0) {
        const hits = en.meleeHit(eye, dir, 2.6, this.pendingDmg);
        if (hits) { this.shakeCam(0.12); this.ui.hitMarker(); }
      }
    }

    // ---------------- reload
    if (item === 'pistol' && inp.consume('KeyR')) this.startReload();
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const k = Math.min(7 - this.bag.mag, this.bag.ammo);
        this.bag.ammo -= k;
        this.bag.mag += k;
        this.ui.markHotbar();
      }
    }

    const attack = inp.consume('Mouse0') || (inp.attackHeld && item === 'pistol');
    const use = inp.consume('Mouse2');
    if (p.dead) return;
    if (item === 'sword' && attack && this.attackCd <= 0 && !p.blocking) {
      if (!p.useStamina(8)) { this.ui.toast('Zu erschöpft!'); return; }
      this.combo = this.comboT > 0 ? (this.combo + 1) % 3 : 0;
      const anim = (['swing', 'swing2', 'swing3'] as const)[this.combo];
      const dur = [0.34, 0.34, 0.5][this.combo];
      this.vm.play(anim, dur);
      this.attackCd = dur * 0.82;
      this.comboT = dur + 0.45;
      this.pendingHit = dur * 0.35;
      this.pendingDmg = [12, 14, 24][this.combo] + Math.floor(Math.random() * 4);
      sfx.swing();
      this.actFlag = 1;
    } else if (item === 'pistol' && attack && this.attackCd <= 0 && this.reloadT <= 0) {
      if (this.bag.mag > 0) {
        this.attackCd = 0.32;
        this.bag.mag--;
        this.ui.markHotbar();
        this.vm.play('shoot', 0.3);
        this.actFlag = 1;
        sfx.shoot();
        this.muzzle = 0.08;
        this.shakeCam(0.06);
        const wd = this.world.raycast(eye, dir, 60);
        const blockDist = wd < 0 ? 60 : wd;
        if (enemyHit && enemyHit.dist < blockDist) {
          if (enemyHit.boss) en.damageBoss(18);
          else if (enemyHit.enemy) en.damageEnemy(enemyHit.enemy, 18, dir.x, dir.z);
          this.ui.hitMarker();
        } else if (wd >= 0) {
          _v.copy(eye).addScaledVector(dir, wd - 0.02);
          en.burst(_v.x, _v.y, _v.z, 0xb0a890, 8, 2.5, 0.05, 0.5);
        }
        if (this.bag.mag === 0 && this.bag.ammo > 0) this.startReload();
      } else if (inp.pressed.size >= 0 && attack) {
        sfx.empty();
        if (this.bag.ammo > 0) this.startReload();
        else if (this.attackCd <= 0) { this.ui.toast('Keine Munition! Gustav verkauft welche.'); this.attackCd = 0.6; }
      }
    } else if (item === 'potion' && (attack || use)) this.drinkPotion();
  }

  private startReload() {
    if (this.reloadT > 0 || this.bag.mag >= 7) return;
    if (this.bag.ammo <= 0) { this.ui.toast('Keine Munition!'); return; }
    this.reloadT = 1.3;
    this.vm.play('reload', 1.3);
    sfx.reload();
  }
  get reloading() { return this.reloadT > 0; }

  private chestInReach(eye: THREE.Vector3, dir: THREE.Vector3) {
    let best: { id: string } | null = null, bd = 2.8;
    for (const c of this.entities.chests) {
      if (c.opened) continue;
      _v.set(c.x - eye.x, c.y + 0.4 - eye.y, c.z - eye.z);
      const d = _v.length();
      if (d > bd || _v.multiplyScalar(1 / d).dot(dir) < 0.6) continue;
      bd = d;
      best = c;
    }
    return best;
  }
  private doorInReach() {
    const p = this.player.pos;
    for (const d of this.entities.doors) {
      if (d.open) continue;
      if (Math.abs(d.def.y - p.y) < 2.5 && Math.hypot(d.def.x - p.x, d.def.z - p.z) < 3.2) return d;
    }
    return null;
  }
  openChest(id: string) {
    const c = this.entities.chests.find((c) => c.id === id);
    if (!c || c.opened) return;
    c.opened = true;
    this.openedChests.add(id);
    this.entities.burst(c.x, c.y + 0.7, c.z, 0xffd23a, 30, 3, 0.06, 0.9, 6);
    sfx.quest();
    for (const [it, n] of c.loot) this.pickup(it, n);
    this.saveGame();
  }
  openDoor(id: string) {
    if (this.openedDoors.has(id)) return;
    this.openedDoors.add(id);
    this.entities.openDoor(id);
    sfx.door();
    this.ui.toast('Das Tor öffnet sich …');
    const s = STEPS[this.step];
    if (id === 'gate_a' && s.id === 'enter_catacombs') { this.advance(); this.ui.showAreaTitle('Alte Katakomben'); }
    if (id === 'gate_b') this.ui.showAreaTitle('Kristallgewölbe');
    if (id === 'gate_c') { const v = this.world.def.doors.find((d) => d.id === 'gate_c')!; this.checkpoint.set(v.x - 2, v.y, v.z); }
    this.saveGame();
  }

  // ------------------------------------------------------------ multiplayer (presence + chat)
  private setupNet() {
    const n = this.net;
    n.onStatus = (s) => this.ui.setNetStatus(s);
    n.makeWelcome = (id) => ({
      t: 'welcome', you: id, time: this.sky.time, weather: this.sky.weather,
      players: [{ id: 'host', name: this.playerName }, ...[...n.names].filter(([k]) => k !== id).map(([k, v]) => ({ id: k, name: v }))],
    });
    n.onMessage = (m, from) => this.onNet(m, from);
    n.onPeerLeft = (id) => {
      if (id === 'host') { this.ui.toast('Verbindung zum Host verloren', 'quest'); this.removeAllAvatars(); }
      else this.removeAvatar(id);
    };
  }
  async hostGame(): Promise<string> {
    const code = await this.net.host();
    this.rememberRoom(code);
    this.ui.chatSystem(`Raum ${code} ist offen – teile den Einladungs-Link!`);
    return code;
  }
  async joinGame(code: string) {
    localStorage.setItem('mvrpg-name', this.playerName);
    if (this.state === 'play') this.saveGame();
    await this.net.join(code, this.playerName, this.playerColor);
    this.rememberRoom(code);
  }
  private rememberRoom(code: string) {
    const list: string[] = JSON.parse(localStorage.getItem('mvrpg-rooms') || '[]');
    localStorage.setItem('mvrpg-rooms', JSON.stringify([code, ...list.filter((c) => c !== code)].slice(0, 5)));
  }
  leaveMultiplayer() {
    this.net.leave();
    this.removeAllAvatars();
    this.ui.setNetStatus('');
  }
  sendChat(text: string) {
    text = text.trim().slice(0, 160);
    if (!text) return;
    this.ui.chatMessage(this.playerName, text, true);
    if (this.net.online) this.net.send({ t: 'chat', from: this.net.myId, name: this.playerName, text });
    else this.ui.chatSystem('(Einzelspieler – starte Mehrspieler im Menü, um mit anderen zu chatten)');
  }
  private onNet(m: Msg, _from: string) {
    switch (m.t) {
      case 'welcome': this.enterNetWorld(m); break;
      case 'state': if (m.s.id !== this.net.myId) this.updateAvatar(m.s); break;
      case 'chat': this.ui.chatMessage(m.name, m.text); sfx.ui(); break;
      case 'join': this.ui.chatSystem(`👋 ${m.name} ist beigetreten`); sfx.quest(); break;
      case 'leave': this.ui.chatSystem(`${this.avatars.get(m.id)?.name ?? 'Ein Spieler'} hat die Welt verlassen`); this.removeAvatar(m.id); break;
      case 'weather': this.sky.setWeather(m.w as Weather, false); break;
    }
  }
  private enterNetWorld(w: Welcome) {
    this.sky.time = w.time;
    this.sky.setWeather(w.weather as Weather, false);
    this.ui.toast(`Verbunden! Welt von ${w.players.find((p) => p.id === 'host')?.name ?? 'Host'}`, 'quest');
    this.ui.chatSystem(`Du bist in Raum ${this.net.code}. Spieler online: ${w.players.length + 1}`);
    if (this.state !== 'play') { this.ui.closeWindow(); this.play(); }
  }
  private updateAvatar(s: PlayerState) {
    let a = this.avatars.get(s.id);
    if (!a) {
      a = new RemoteAvatar(s.id, s.name, s.color || PLAYER_COLORS[0]);
      this.avatars.set(s.id, a);
      this.entities.group.add(a.body.group);
    }
    a.apply(s);
  }
  private removeAvatar(id: string) {
    const a = this.avatars.get(id);
    if (!a) return;
    this.entities.group.remove(a.body.group);
    this.avatars.delete(id);
  }
  private removeAllAvatars() {
    for (const id of [...this.avatars.keys()]) this.removeAvatar(id);
  }
  private netTick(dt: number) {
    for (const a of this.avatars.values()) a.update(dt, this.world);
    if (!this.net.online) return;
    this.netT -= dt;
    if (this.netT > 0) return;
    this.netT = 1 / 12;
    const p = this.player;
    this.net.send({ t: 'state', s: { id: this.net.myId, name: this.playerName, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, item: this.slotItem() ?? '', speed: Math.hypot(p.vel.x, p.vel.z), act: this.actFlag, hp: p.hp, color: this.playerColor } });
    this.actFlag = 0;
  }

  // ------------------------------------------------------------ atmosphere (sun, ambient, fog per area)
  private updateAtmosphere(dt: number, px: number, py: number, pz: number) {
    const sky = this.sky;
    const a = areaAt(px, py, pz);
    if (a !== this.area) {
      const prev = this.area;
      this.area = a;
      if (prev && this.state === 'play' && a.id !== 'arena') this.ui.showAreaTitle(a.name);
    }
    const under = a.under ? 1 : 0;
    this.underK += (under - this.underK) * Math.min(1, dt * 2.5);
    const u = this.underK;
    V3.uUnder.value = u;
    // sun / moon
    const night = sky.night;
    const sunCol = sky.isNight ? sky.moonColor : sky.sunColor;
    this.sun.color.copy(sunCol);
    this.sun.intensity = Math.PI * 1.25 * (1 - u);
    this.sun.castShadow = this.renderer.shadowMap.enabled && u < 0.95 && Q[this.quality].shadow > 0;
    // shadow camera follows the player (snapped to texels → no shimmering)
    const ext = 36, ms = this.sun.shadow.mapSize.x || 1024;
    const texel = (ext * 2) / ms;
    const ld = sky.lightDir;
    const sx = Math.round(px / texel) * texel, sz = Math.round(pz / texel) * texel;
    this.sun.target.position.set(sx, py, sz);
    this.sun.position.set(sx + ld.x * 100, py + Math.max(0.15, ld.y) * 100, sz + ld.z * 100);
    this.sun.target.updateMatrixWorld();
    // ambient (hemisphere): sky colour outside, cold/red tint underground
    _c.copy(sky.ambColor).multiplyScalar(1.4);
    _c2.setHex(a.fog).multiplyScalar(2.2 + a.amb).addScalar(0.1 * a.amb);
    _c.lerp(_c2, u);
    this.hemi.color.copy(_c);
    this.hemi.groundColor.copy(_c).multiplyScalar(0.45);
    this.hemi.intensity = Math.PI * (1 - u * 0.3) * (1 + (1 - night) * 0.1);
    // god-ray / rim tints
    V3.uRim.value.copy(_c).multiplyScalar(0.6);
    // fog: weather fog outside, area fog in the forest / dungeons
    const fogT = _c2.copy(sky.fogColor);
    const tintK = a.id === 'forest' ? 0.55 : a.id === 'path' || a.id === 'town' ? 0.1 : 0.25;
    _c.setHex(a.fog).multiplyScalar(0.25 + sky.daylight * 0.75);
    fogT.lerp(_c, tintK);
    if (u > 0) fogT.lerp(_c.setHex(a.fog), u);
    const vd = this.world.viewDist;
    const weatherNear = LU.uFogNear.value, weatherFar = LU.uFogFar.value;
    let near = Math.min(a.fogNear, weatherNear), far = Math.min(a.fogFar, weatherFar, vd);
    if (!a.under && a.id !== 'forest') { near = Math.min(weatherNear, vd * 0.45); far = Math.min(weatherFar, vd); }
    if (this.player.headInWater) { near = 0; far = 14; fogT.setRGB(0.05, 0.22, 0.38); }
    const k = Math.min(1, dt * 1.5);
    this.fog.color.lerp(fogT, k);
    this.fogNear += (near - this.fogNear) * k;
    this.fogFar += (far - this.fogFar) * k;
    this.fog.near = this.fogNear;
    this.fog.far = this.fogFar;
    LU.uFogColor.value.copy(this.fog.color);
    LU.uFogNear.value = this.fogNear;
    LU.uFogFar.value = this.fogFar;
    this.renderer.setClearColor(this.fog.color);
    // the sky dome is hidden underground
    sky.group.visible = u < 0.99;
    for (const z of this.world.zones.values()) if (u > 0.5 && z.group.visible && !z.hasUnder) z.group.visible = false;
  }

  // ------------------------------------------------------------ loop
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const t0 = performance.now();
    const rawDt = (now - this.last) / 1000;
    const dt = Math.min(0.05, rawDt);
    this.last = now;
    this.time += dt;
    LU.uTime.value = this.time;
    this.camShake = Math.max(0, this.camShake - dt * 1.5, this.entities.shake * 0.8);
    let px: number, py: number, pz: number;

    if (this.state === 'menu') {
      this.menuAngle += dt * 0.04;
      const cx = 6, cz = 2;
      this.camera.position.set(cx + Math.cos(this.menuAngle) * 30, 24, cz + Math.sin(this.menuAngle) * 30);
      this.camera.lookAt(cx, 9, cz);
      px = cx; py = 9; pz = cz;
      this.world.update(px, pz);
      this.sky.update(dt, this.camera);
      this.entities.update(dt, this.time);
      this.vm.setItem(null);
    } else {
      const p = this.player;
      this.input.update();
      const modal = this.ui.modalOpen;
      this.paused = (!!this.ui.windowOpen || this.ui.menuVisible) && !this.net.online;
      if (!modal) {
        if (this.input.consume('Escape')) this.ui.openPause();
        this.handleActions(dt);
      } else {
        if (this.ui.dialogNpc) {
          for (let i = 0; i < 9; i++) if (this.input.consume('Digit' + (i + 1))) this.ui.dialogKey(i);
          if (this.input.consume('KeyE') || this.input.consume('Space')) this.ui.skipType();
          if (this.input.consume('Escape')) this.ui.closeDialog();
        } else if (this.input.consume('Escape') || this.input.consume('Tab') || this.input.consume('KeyJ')) this.ui.closeWindow();
        this.input.moveX = this.input.moveZ = 0;
        this.input.jump = false;
        this.input.lookDX = this.input.lookDY = 0;
        p.blocking = false;
        this.ui.setPrompt(null);
      }
      const ldx = this.input.lookDX, ldy = this.input.lookDY;
      if (!this.paused) {
        p.update(dt);
        this.storyTick(dt);
        this.playTime += dt;
        if (p.dead) { this.deadT -= dt; if (this.deadT <= 0) this.revive(); }
      }
      px = p.pos.x; py = p.pos.y; pz = p.pos.z;
      this.world.update(px, pz);
      this.sky.update(this.paused ? 0 : dt, this.camera);
      if (!this.paused) this.entities.update(dt, this.time);
      this.netTick(dt);
      this.world.lightAt(px, py + 0.2, pz, _l);
      const sky = _l[0] * (1 - this.underK);
      this.vm.update(dt, { bob: p.bob, speed: Math.hypot(p.vel.x, p.vel.z), lookDX: ldx, lookDY: ldy, sky: Math.max(sky * (0.4 + this.sky.daylight * 0.6), 0.05), block: _l[1] + (this.muzzle > 0 ? 1 : 0), time: this.time, sprint: p.sprinting });
      this.muzzle = Math.max(0, this.muzzle - dt);
      if (this.portal) { this.portal.rotation.z += dt * 1.5; this.portal.visible = this.portal.position.distanceTo(p.pos) < 80; }
      sfx.rain(sky > 0.5 ? Math.min(1, this.sky.w.rain) : this.sky.w.rain * 0.3 * (1 - this.underK));
      this.ui.updateHud(dt);
      this.saveT += dt;
      if (this.saveT > 20) { this.saveT = 0; this.saveGame(); }
      this.autoQuality(dt);
    }
    this.updateAtmosphere(dt, px, py, pz);
    this.world.cullProps(px, pz, this.underK > 0.5);
    // underground: short far plane (fog hides everything beyond anyway)
    const far = this.underK > 0.5 ? this.fogFar + 6 : this.world.viewDist + 60;
    if (Math.abs(this.camera.far - far) > 1) { this.camera.far = far; this.camera.updateProjectionMatrix(); }
    // shadow map at ~30 Hz is plenty for a slowly moving sun
    this.shadowFrame = (this.shadowFrame + 1) % 2;
    this.renderer.shadowMap.needsUpdate = this.shadowFrame === 0 || this.camShake > 0;
    this.input.endFrame();

    // render
    const godF = this.settings.godRays === 0 ? 0 : this.settings.godRays === 1 ? 0.8 : 1.15;
    const rays = this.sky.rayStrength * godF * (1 - this.underK) * (this.area?.id === 'forest' ? 1.25 : 1);
    this.renderer.info.reset();
    this.pipeline.render(this.scene, this.camera, this.vm.scene, this.vm.camera, this.sky.lightDir, rays, this.sky.rayColor, this.state === 'play' ? this.player.hurtFlash * 0.8 : 0, _c.setRGB(1, 1, 1));
    this.drawCalls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;

    const ft = performance.now() - t0;
    this.frameMs = this.frameMs * 0.9 + ft * 0.1;
    this.fpsAcc += rawDt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
  };
}
