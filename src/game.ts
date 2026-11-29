import * as THREE from 'three';
import { buildBlockTextures } from './textures';
import { buildTown, TownData, F0 } from './town';
import { World, RayHit } from './world';
import { Net, Msg, PlayerState, Welcome } from './net';
import { RemoteAvatar } from './avatars';
import { PLAYER_COLORS } from './characters';
import { Sky, Weather } from './sky';
import { Pipeline } from './post';
import { Entities, Ooze } from './entities';
import { Player } from './player';
import { ViewModel } from './viewmodel';
import { UI } from './ui';
import { Input } from './input';
import { Inventory } from './inventory';
import { QuestLog, QUEST_BY_ID, QUESTS, REPAIR_BLOCKS } from './quests';
import { ITEMS } from './items';
import { B, BLOCKS } from './blocks';
import { LU } from './lighting';
import { sfx } from './audio';
import { hashString } from './noise';
import { RUINS } from './worldgen';
import { loadSettings, saveSettings, Settings, IS_MOBILE, loadSave, writeSave, clearSave } from './settings';

const PIXEL_RATIO = [0.6, 0.85, 1, Math.min(2, window.devicePixelRatio || 1)];

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.06, 900);
  settings: Settings = loadSettings();
  town!: TownData;
  world!: World;
  sky!: Sky;
  pipeline!: Pipeline;
  entities!: Entities;
  player!: Player;
  vm!: ViewModel;
  ui!: UI;
  input: Input;
  inv = Inventory.starter();
  quests = new QuestLog();
  tex!: THREE.DataArrayTexture;
  seedStr = 'brisenhafen';
  state: 'loading' | 'menu' | 'play' = 'loading';
  paused = false;
  godMode = false;
  fps = 60;
  frameMs = 0;
  private last = performance.now();
  private time = 0;
  private attackCd = 0;
  private useCd = 0;
  private reloadT = 0;
  private mineKey = '';
  private mineProg = 0;
  private digSoundT = 0;
  private questT = 0;
  private saveT = 0;
  private muzzle = 0;
  private menuAngle = 0.6;
  private fpsAcc = 0;
  private fpsN = 0;
  buildMode: 'mini' | 'block' = 'block';
  net = new Net();
  avatars = new Map<string, RemoteAvatar>();
  selection: THREE.LineSegments;
  private netT = 0;
  actFlag = 0;
  chests: { id: string; x: number; y: number; z: number }[] = [];
  openedChests = new Set<string>();
  playerName = localStorage.getItem('mvrpg-name') || 'Abenteurer-' + Math.floor(Math.random() * 900 + 100);
  playerColor = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
  private spSnapshot: { seed: string } | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(PIXEL_RATIO[this.settings.quality]);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.input = new Input(canvas);
    const sg = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.selection = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthTest: true }));
    this.selection.visible = false;
    this.selection.renderOrder = 4;
    this.scene.add(this.selection);
    const pc = Number(localStorage.getItem('mvrpg-color'));
    if (pc) this.playerColor = pc;
    this.input.onWheel = (d) => this.selectSlot((this.inv.selected + d + 9) % 9);
    this.applyInputSettings();
    addEventListener('resize', () => this.resize());
    document.addEventListener('pointerlockchange', () => {
      if (this.state === 'play' && !document.pointerLockElement && !this.ui.modalOpen && !IS_MOBILE) this.ui.openPause();
    });
    addEventListener('beforeunload', () => { if (this.state === 'play') this.saveGame(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.saveGame(); });
  }

  private step = (msg: string, f: number) => {
    this.ui?.setLoading(msg, f);
    return new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  };

  async init() {
    this.ui = new UI(this);
    await this.step('Erzeuge HD Mikro-Voxel-Texturen …', 0.05);
    this.tex = await buildBlockTextures({ res: this.settings.texRes, pack: this.settings.texPack, baseUrl: './' });
    await this.step('Baue die Hafenstadt Brisenhafen …', 0.2);
    this.town = buildTown();
    const save = loadSave();
    if (save?.seed) this.seedStr = save.seed;
    this.createWorld();
    this.sky = new Sky(this.world, this.settings.quality / 3);
    this.sky.onThunder = (d) => sfx.thunder(d);
    this.sky.onSplash = (x, y, z) => this.entities.burst(x, y + 0.05, z, 0xbfd8f0, 2, 1.2, 0.05, 0.3, 10);
    this.scene.add(this.sky.group);
    this.pipeline = new Pipeline(this.renderer);
    this.pipeline.raysQuality = this.settings.godRays;
    this.player = new Player(this);
    this.vm = new ViewModel();
    this.quests.onChange = () => this.ui.markHotbar();
    this.quests.onReady = (q) => { this.ui.toast(`✔ ${q.title} – zurück zu ${QUEST_BY_ID[q.id] ? this.npcName(q.giver) : ''}`, 'quest'); sfx.quest(); };
    this.inv.onChange = () => this.ui.markHotbar();
    if (save) this.loadSaveData(save);
    else this.freshStart();
    if (this.settings.weatherMode !== 'auto') this.sky.setWeather(this.settings.weatherMode, false);

    await this.step('Generiere Chunks …', 0.35);
    const r = Math.min(3, this.world.renderDistance);
    this.world.preload(this.player.pos.x, this.player.pos.z, r);
    await this.step('Lade Stadtviertel …', 0.6);
    this.world.preload(12, 0, 2);
    await this.step('Platziere Requisiten & Bewohner …', 0.75);
    this.entities = new Entities(this);
    this.scene.add(this.entities.group);
    this.entities.buildProps(this.town.props);
    this.chests = this.town.props.filter((p) => p.type === 'chest').map((p) => ({ id: `${p.x},${p.y},${p.z}`, x: p.x, y: p.y, z: p.z }));
    this.setupNet();
    this.entities.spawnNpcs();
    this.entities.glowEnabled = this.settings.lanternQuality === 1;
    LU.uFlicker.value = this.settings.lanternQuality;
    await this.step('Rendere Item-Icons …', 0.9);
    this.ui.buildIcons();
    this.resize();
    this.ui.setLoading(null);
    this.state = 'menu';
    this.ui.showMenu();
    const room = new URLSearchParams(location.search).get('room');
    if (room) this.ui.openMultiplayer(room);
    requestAnimationFrame(this.loop);
  }

  private createWorld() {
    if (this.world) this.scene.remove(this.world.root);
    this.world = new World(hashString(this.seedStr), this.town, this.tex);
    this.world.renderDistance = this.settings.renderDistance;
    this.scene.add(this.world.root);
    this.world.onEdit = (op) => { if (this.net.online) this.net.send({ t: 'edit', op, from: this.net.myId }); };
    if (this.sky) (this.sky as unknown as { world: World }).world = this.world;
  }

  private freshStart() {
    this.player.pos.set(3.5, F0, 6.5);
    this.player.yaw = Math.PI * 0.85;
    this.player.pitch = -0.05;
    this.inv = Inventory.starter();
    this.inv.onChange = () => this.ui.markHotbar();
    this.quests = new QuestLog();
    this.quests.onChange = () => this.ui.markHotbar();
    this.quests.onReady = (q) => { this.ui.toast(`✔ ${q.title} – zurück zu ${this.npcName(q.giver)}`, 'quest'); sfx.quest(); };
    this.quests.accept('q_ooze');
    this.sky.time = 0.36;
  }

  npcName(id: string) {
    return ({ gustav: 'Gustav', erin: 'Erin', bruno: 'Bruno', nimbus: 'Nimbus', kira: 'Kira' } as Record<string, string>)[id] ?? id;
  }

  hasSave() {
    return !!loadSave();
  }

  // ------------------------------------------------------------ save / load
  saveGame() {
    if (this.state !== 'play' && this.state !== 'menu') return;
    if (this.net.role === 'client') return; // a visited world is not saved locally
    const mods = this.world.serializeMods();
    writeSave({ v: 2, chests: [...this.openedChests], buildMode: this.buildMode, seed: this.seedStr, player: this.player.serialize(), inv: this.inv.serialize(), quests: this.quests.serialize(), mods, time: this.sky.time, weather: this.sky.weather, autoWeather: this.sky.autoWeather });
  }
  private loadSaveData(s: any) {
    try {
      this.player.load(s.player);
      this.inv.load(s.inv);
      this.quests.load(s.quests);
      if (s.v === 2) this.world.loadMods(s.mods);
      this.openedChests = new Set(s.chests ?? []);
      if (s.buildMode) this.buildMode = s.buildMode;
      this.sky.time = s.time ?? 0.36;
      if (s.weather) this.sky.setWeather(s.weather, s.autoWeather ?? true);
    } catch (e) {
      console.warn('Savegame defekt – starte neu', e);
      this.freshStart();
    }
  }
  newGame(seed: string) {
    clearSave();
    this.seedStr = seed;
    this.entities.clearMonsters();
    for (const d of this.entities.drops) this.entities.group.remove(d.mesh);
    this.entities.drops = [];
    this.createWorld();
    this.freshStart();
    this.player.hp = 100;
    this.player.food = 94;
    this.world.preload(this.player.pos.x, this.player.pos.z, Math.min(3, this.world.renderDistance));
    this.ui.markHotbar();
    this.ui.toast(`Neue Welt „${seed}“ erschaffen`);
    this.play();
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
    this.vm.setItem(this.inv.current?.item ?? null);
    if (!this.quests.state['q_trade'] && !localStorage.getItem('mvrpg-intro')) {
      localStorage.setItem('mvrpg-intro', '1');
      this.ui.toast('Willkommen in Brisenhafen! Erin von der Stadtwache braucht Hilfe gegen die Ooze.', 'quest');
      this.ui.toast(IS_MOBILE ? 'Stick = laufen · rechts wischen = umsehen · ⚔ = angreifen' : 'WASD laufen · Maus umsehen · Klick angreifen · E sprechen');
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

  resize() {
    this.renderer.setPixelRatio(PIXEL_RATIO[this.settings.quality]);
    this.renderer.setSize(innerWidth, innerHeight, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.pipeline?.setSize(s.x, s.y);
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
      case 'renderDistance': this.world.renderDistance = s.renderDistance; break;
      case 'texRes':
      case 'texPack': {
        const old = this.tex;
        this.tex = await buildBlockTextures({ res: s.texRes, pack: s.texPack, baseUrl: './' });
        this.world.setTexture(this.tex);
        old.dispose();
        break;
      }
      case 'quality': this.resize(); break;
      case 'godRays': this.pipeline.raysQuality = s.godRays; break;
      case 'lanternQuality': LU.uFlicker.value = s.lanternQuality; this.entities.glowEnabled = s.lanternQuality === 1; break;
      case 'weatherMode': this.sky.setWeather(s.weatherMode === 'auto' ? this.sky.weather : s.weatherMode, s.weatherMode === 'auto'); break;
      case 'volume': sfx.setVolume(s.volume); break;
      default: this.applyInputSettings();
    }
  }

  // ------------------------------------------------------------ actions
  selectSlot(i: number) {
    if (i === this.inv.selected) return;
    this.inv.selected = i;
    this.reloadT = 0;
    this.ui.markHotbar();
    this.vm.setItem(this.inv.current?.item ?? null);
    sfx.click();
  }

  acceptQuest(id: string) {
    this.quests.accept(id);
    this.ui.toast(`Neue Quest: ${QUEST_BY_ID[id].title}`, 'quest');
    sfx.quest();
  }
  completeQuest(id: string) {
    const q = QUEST_BY_ID[id];
    if (q.type === 'deliver' && !this.inv.remove(q.item!, q.count)) return;
    this.quests.complete(id);
    this.inv.coins += q.reward.coins;
    for (const [it, n] of q.reward.items ?? []) {
      const left = this.inv.add(it, n);
      if (left) this.entities.spawnDrop(it, left, this.player.pos.x, this.player.pos.y + 1, this.player.pos.z);
    }
    if (q.reward.unlock) this.quests.unlocks.add(q.reward.unlock);
    this.ui.toast(`Quest abgeschlossen: ${q.title}  (+${q.reward.coins} ⛁)`, 'quest');
    sfx.quest();
    sfx.coin();
    const next = QUESTS.find((x) => x.requires === id);
    if (next) setTimeout(() => this.ui.toast(`${this.npcName(next.giver)} hat eine neue Aufgabe für dich (!)`), 1500);
    this.saveGame();
  }
  buy(item: string) {
    const d = ITEMS[item];
    if (!d.price) return;
    if (this.inv.coins < d.price) { this.ui.toast('Nicht genug Münzen!'); sfx.empty(); return; }
    this.inv.coins -= d.price;
    const n = item === 'ammo' ? 10 : 1;
    const left = this.inv.add(item, n);
    if (left) this.entities.spawnDrop(item, left, this.player.pos.x, this.player.pos.y + 1, this.player.pos.z);
    sfx.coin();
    if (d.kind === 'food' && d.food) this.quests.progress('buy_food', 1);
  }
  sell(item: string) {
    const d = ITEMS[item];
    if (!d.sell || !this.inv.remove(item, 1)) return;
    this.inv.coins += d.sell;
    sfx.coin();
  }
  consumeFood(slot: number) {
    const s = this.inv.slots[slot];
    if (!s) return false;
    const d = ITEMS[s.item];
    if (d.kind !== 'food') return false;
    if (!d.heal && this.player.food >= 99) { this.ui.toast('Du bist satt.'); return false; }
    if (d.food) this.player.feed(d.food);
    if (d.heal) this.player.heal(d.heal);
    s.n--;
    if (s.n <= 0) this.inv.slots[slot] = null;
    this.inv.onChange?.();
    sfx.eat();
    this.ui.toast(`${d.name} gegessen${d.food ? ` (+${d.food} Food)` : ''}${d.heal ? ` (+${d.heal} HP)` : ''}`);
    if (slot === this.inv.selected) this.vm.setItem(this.inv.current?.item ?? null);
    return true;
  }
  summonWeather(w: Weather | 'auto') {
    if (w === 'auto') { this.sky.setWeather(this.sky.weather, true); this.settings.weatherMode = 'auto'; }
    else { this.sky.setWeather(w, false); this.settings.weatherMode = w; }
    saveSettings(this.settings);
    const c = this.town.landmarks.shrine;
    this.entities.burst(c[0] + 0.5, c[1] + 1.8, c[2] + 0.5, 0x8fe8ff, 60, 6, 0.1, 1.4, 2);
    this.sky.flash = 0.8;
    sfx.quest();
    if (this.net.online && w !== 'auto') this.net.send({ t: 'weather', w });
  }
  pickup(item: string, n: number) {
    if (item === 'coin') { this.inv.coins += n; sfx.coin(); return; }
    const left = this.inv.add(item, n);
    if (left > 0) { this.ui.toast('Inventar voll!'); return; }
    sfx.coin();
    this.ui.toast(`+${n} ${ITEMS[item].name}`);
    for (const q of QUESTS) if (q.type === 'deliver' && q.item === item && this.quests.state[q.id]?.status === 'active' && this.inv.count(item) >= q.count && this.inv.count(item) - n < q.count) {
      this.ui.toast(`✔ ${q.title} – bring es zu ${this.npcName(q.giver)}`, 'quest');
      sfx.quest();
    }
  }
  pickupMinis(item: string, n: number) {
    this.inv.addMinis(item, n);
    sfx.coin();
    this.miniToast += n;
    clearTimeout(this.miniToastT);
    this.miniToastT = window.setTimeout(() => { this.ui.toast(`+${this.miniToast} Mini-Voxel ${ITEMS[item].name}${this.inv.minis[item] ? ` (${this.inv.minis[item]}/64 bis zum nächsten Block)` : ''}`); this.miniToast = 0; }, 350);
  }
  private miniToast = 0;
  private miniToastT = 0;
  onOozeKilled(o: Ooze) {
    if (o.inTown) this.quests.progress('kill_town', 1);
    else this.quests.progress('kill_wild', 1);
  }
  onDeath() {
    const lost = Math.floor(this.inv.coins * 0.2);
    this.inv.coins -= lost;
    this.ui.toast(`Du wurdest besiegt! (−${lost} Münzen) – Erwacht am Marktplatz.`, 'quest');
    this.player.pos.set(3.5, F0, 6.5);
    this.player.vel.set(0, 0, 0);
    this.player.hp = this.player.maxHp;
    this.player.food = Math.max(this.player.food, 60);
  }

  // ------------------------------------------------------------ interaction per frame
  private handleActions(dt: number) {
    const inp = this.input;
    const p = this.player;
    const eye = p.eyePos;
    const dir = p.lookDir();
    this.attackCd -= dt;
    this.useCd -= dt;

    for (let i = 0; i < 9; i++) if (inp.consume('Digit' + (i + 1))) this.selectSlot(i);
    if (inp.consume('KeyI') || inp.consume('Tab')) { this.ui.openInventory(); return; }
    if (inp.consume('KeyJ') || inp.consume('KeyQ')) { this.ui.openJournal(); return; }
    if (inp.consume('KeyP')) { this.ui.openPause(); return; }
    if (inp.consume('KeyB')) this.toggleBuildMode();
    if (inp.consume('KeyT') || inp.consume('Enter')) { this.ui.openChat(); return; }

    const cur = this.inv.current;
    const def = cur ? ITEMS[cur.item] : null;
    this.vm.setItem(cur?.item ?? null);

    // targets
    const oozeHit = this.entities.raycastOoze(eye, dir, def?.kind === 'gun' ? 60 : 3.2);
    const npc = this.entities.nearestNpc(eye, 3.6, dir);
    const chest = npc ? null : this.chestInReach(eye, dir);
    const hit = this.world.raycast(eye, dir, 5.5);
    this.updateSelection(hit, def?.kind === 'block' && !ITEMS[cur!.item].block ? null : hit);
    this.ui.setCrosshair(oozeHit ? 'enemy' : npc || chest ? 'npc' : hit ? 'block' : '');
    this.ui.setPrompt(npc ? `Sprechen mit ${npc.info.name}` : chest ? 'Truhe öffnen' : null);
    if (npc && inp.consume('KeyE')) { this.ui.openDialog(npc); return; }
    if (chest && inp.consume('KeyE')) { this.openChest(chest); return; }

    // reload
    if (def?.kind === 'gun' && (inp.consume('KeyR') || (inp.consume('Mouse2') && this.inv.pistolMag < 7))) this.startReload();
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const k = Math.min(7 - this.inv.pistolMag, this.inv.count('ammo'));
        this.inv.remove('ammo', k);
        this.inv.pistolMag += k;
        this.ui.markHotbar();
      }
    }

    // ---------------- attack / mine
    const attackPress = inp.consume('Mouse0');
    let mining = false;
    if (def?.kind === 'gun') {
      if ((attackPress || inp.attackHeld) && this.attackCd <= 0 && this.reloadT <= 0) {
        if (this.inv.pistolMag > 0) {
          this.attackCd = 0.3;
          this.inv.pistolMag--;
          this.ui.markHotbar();
          this.vm.play('shoot', 0.3);
          this.actFlag = 1;
          sfx.shoot();
          this.muzzle = 0.08;
          const blockDist = hit ? hit.dist : 60;
          if (oozeHit && oozeHit.dist < blockDist) this.entities.damageOoze(oozeHit.ooze, 16, dir.clone().setY(0).normalize());
          else if (hit) {
            const hp = eye.clone().addScaledVector(dir, hit.dist);
            this.entities.burst(hp.x, hp.y, hp.z, BLOCKS[hit.id].map, 8, 2.5, 0.06, 0.5);
          }
        } else if (attackPress) {
          sfx.empty();
          if (this.inv.count('ammo') > 0) this.startReload();
          else this.ui.toast('Keine Munition! Kaufe welche bei Gustav.');
        }
      }
    } else {
      const isMelee = def?.kind === 'melee';
      if (oozeHit && (attackPress || inp.attackHeld) && this.attackCd <= 0) {
        this.attackCd = isMelee ? 0.38 : 0.5;
        this.vm.play('swing', isMelee ? 0.36 : 0.32);
        this.actFlag = 1;
        sfx.swing();
        const dmg = isMelee ? 10 + Math.floor(Math.random() * 5) : def?.kind === 'pick' || def?.kind === 'axe' ? 6 : 3;
        setTimeout(() => this.entities.damageOoze(oozeHit.ooze, dmg, dir.clone().setY(0).normalize()), 90);
      } else if (isMelee && attackPress && this.attackCd <= 0) {
        this.attackCd = 0.38;
        this.vm.play('swing', 0.36);
        this.actFlag = 1;
        sfx.swing();
      } else if (!isMelee && inp.attackHeld && hit && !oozeHit) {
        mining = true;
        const bd = BLOCKS[hit.id];
        const mini = this.buildMode === 'mini' && !hit.model;
        const key = mini ? `m${hit.mx},${hit.my},${hit.mz}` : `b${hit.x},${hit.y},${hit.z}`;
        if (key !== this.mineKey) { this.mineKey = key; this.mineProg = 0; }
        let mult = 1;
        if (def?.kind === 'pick') mult = bd.tool === 'pick' ? 0.28 : 0.6;
        else if (def?.kind === 'axe') mult = bd.tool === 'axe' ? 0.25 : 0.7;
        else mult = bd.tool === 'pick' ? 2.8 : 1.1;
        const time = Math.max(mini ? 0.07 : 0.12, bd.hardness * mult * (mini ? 0.16 : 1));
        this.mineProg += dt / time;
        this.digSoundT -= dt;
        if (this.digSoundT <= 0) {
          this.digSoundT = 0.25;
          sfx.dig(bd.tool === 'pick');
          const hp = eye.clone().addScaledVector(dir, hit.dist - 0.02);
          this.entities.burst(hp.x, hp.y, hp.z, bd.map, 3, 1.5, 0.05, 0.4);
          this.actFlag = 1;
        }
        if (!this.vm.anim || this.vm.anim === 'equip') this.vm.play('mine', 0.32);
        if (this.mineProg >= 1 && bd.hardness < 1000) {
          if (mini) this.breakMini(hit.mx, hit.my, hit.mz, hit.id);
          else this.breakBlock(hit.x, hit.y, hit.z);
        }
      }
    }
    this.vm.mining = mining;
    if (!mining) this.mineProg = 0;
    this.ui.setMine(mining ? Math.min(1, this.mineProg) : 0);

    // ---------------- use / place
    const usePress = inp.consume('Mouse2');
    if ((usePress || (inp.useHeld && this.useCd <= 0)) && def && this.useCd <= 0) {
      if (def.kind === 'food') {
        if (this.consumeFood(this.inv.selected)) { this.vm.play('eat', 0.9); this.useCd = 0.9; }
        else this.useCd = 0.4;
      } else if (def.kind === 'block' && hit) this.place(def.id, def.block!, hit);
    }
  }

  private place(item: string, block: number, hit: RayHit) {
    const p = this.player;
    const isModel = !!BLOCKS[block].model;
    const overlaps = (x0: number, y0: number, z0: number, s: number) =>
      BLOCKS[block].solid && x0 + s > p.pos.x - p.hw && x0 < p.pos.x + p.hw && y0 + s > p.pos.y && y0 < p.pos.y + p.h && z0 + s > p.pos.z - p.hw && z0 < p.pos.z + p.hw;
    if (this.buildMode === 'mini' && !isModel && !hit.model) {
      const mx = hit.mx + hit.nx, my = hit.my + hit.ny, mz = hit.mz + hit.nz;
      const tgt = this.world.getMini(mx, my, mz);
      if ((tgt !== B.AIR && tgt !== B.WATER && tgt !== B.TALLGRASS && tgt !== B.DRYGRASS) || this.world.modelAt(mx >> 2, my >> 2, mz >> 2)) return;
      if (overlaps(mx / 4, my / 4, mz / 4, 0.25)) return;
      if (!this.inv.takeMini(item)) return;
      this.world.setMini(mx, my, mz, block);
      this.vm.play('place', 0.16);
      sfx.place();
      this.useCd = 0.09;
      this.actFlag = 1;
      if (REPAIR_BLOCKS.has(block)) this.quests.progress('repair', 1 / 64, (q) => Math.hypot(mx / 4 - q.extra!.x!, mz / 4 - q.extra!.z!) <= q.extra!.r!);
      this.vm.setItem(this.inv.current?.item ?? null);
      return;
    }
    // whole block: next to the hit face (cell based)
    let x = hit.x, y = hit.y, z = hit.z;
    if (hit.model || ((hit.mx + hit.nx) >> 2 !== hit.x || (hit.my + hit.ny) >> 2 !== hit.y || (hit.mz + hit.nz) >> 2 !== hit.z)) { x += hit.nx; y += hit.ny; z += hit.nz; }
    else { x += hit.nx; y += hit.ny; z += hit.nz; }
    const occupied = this.world.modelAt(x, y, z) || this.cellHasSolid(x, y, z);
    if (occupied || !(hit.nx || hit.ny || hit.nz) || overlaps(x, y, z, 1)) return;
    this.world.setBlock(x, y, z, block);
    this.inv.consumeSelected();
    this.vm.play('place', 0.2);
    sfx.place();
    this.useCd = 0.22;
    this.actFlag = 1;
    if (block === B.LANTERN || block === B.TORCH || block === B.CANDLE) this.quests.progress('place_light', 1);
    if (REPAIR_BLOCKS.has(block)) this.quests.progress('repair', 1, (q) => Math.hypot(x - q.extra!.x!, z - q.extra!.z!) <= q.extra!.r!);
    this.vm.setItem(this.inv.current?.item ?? null);
  }
  private cellHasSolid(x: number, y: number, z: number) {
    for (let i = 0; i < 64; i++) {
      const m = this.world.getMini(x * 4 + (i & 3), y * 4 + (i >> 4), z * 4 + ((i >> 2) & 3));
      if (m !== B.AIR && m !== B.WATER && m !== B.TALLGRASS && m !== B.DRYGRASS) return true;
    }
    return false;
  }

  toggleBuildMode() {
    this.buildMode = this.buildMode === 'mini' ? 'block' : 'mini';
    this.ui.toast(this.buildMode === 'mini' ? '🔹 Bau-Modus: Mini-Voxel (0,25)' : '🔷 Bau-Modus: Ganzer Block (4×4×4)');
    this.ui.markHotbar();
    sfx.click();
  }

  private startReload() {
    if (this.reloadT > 0 || this.inv.pistolMag >= 7) return;
    if (this.inv.count('ammo') <= 0) { this.ui.toast('Keine Munition!'); return; }
    this.reloadT = 1.3;
    this.vm.play('reload', 1.3);
    sfx.reload();
  }

  /** item that a material drops as mini-voxel pieces */
  private dropItemFor(id: number): string | null {
    let d = BLOCKS[id]?.drop;
    if (!d || d === 'apple?') return null;
    if (!ITEMS[d] || ITEMS[d].kind !== 'block') return ITEMS[d] ? d : null;
    return d;
  }

  private clearGrassAbove(mx: number, my: number, mz: number) {
    for (let y = my + 1; y < my + 5; y++) {
      const m = this.world.getMini(mx, y, mz);
      if (m !== B.TALLGRASS && m !== B.DRYGRASS) break;
      this.world.setMini(mx, y, mz, B.AIR);
    }
  }
  private breakMini(mx: number, my: number, mz: number, id: number) {
    this.world.setMini(mx, my, mz, B.AIR);
    this.clearGrassAbove(mx, my, mz);
    this.mineProg = 0;
    this.mineKey = '';
    sfx.dig(true);
    const c = BLOCKS[id].map;
    this.entities.burst(mx / 4 + 0.125, my / 4 + 0.125, mz / 4 + 0.125, c, 6, 1.8, 0.05, 0.5);
    const item = this.dropItemFor(id);
    if (item && ITEMS[item].kind === 'block') this.entities.spawnMiniDrop(item, 1, c, mx / 4 + 0.125, my / 4 + 0.125, mz / 4 + 0.125);
    this.vm.play('mine', 0.2);
  }

  private breakBlock(x: number, y: number, z: number) {
    const model = this.world.modelAt(x, y, z);
    // count materials in the cell
    const counts = new Map<number, number>();
    if (!model) for (let i = 0; i < 64; i++) {
      const m = this.world.getMini(x * 4 + (i & 3), y * 4 + (i >> 4), z * 4 + ((i >> 2) & 3));
      if (m && m !== B.WATER) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    for (const id of counts.keys()) if (BLOCKS[id].hardness >= 1000) return;
    this.world.setBlock(x, y, z, B.AIR);
    for (let i = 0; i < 16; i++) this.clearGrassAbove(x * 4 + (i & 3), y * 4 + 3, z * 4 + (i >> 2));
    const above = this.world.modelAt(x, y + 1, z);
    if ([B.FLOWER_RED, B.FLOWER_YELLOW, B.TUFT, B.TORCH, B.LANTERN, B.CANDLE, B.FLOWERPOT].includes(above)) this.breakBlock(x, y + 1, z);
    this.mineProg = 0;
    this.mineKey = '';
    sfx.breakBlock();
    if (model) {
      this.entities.burst(x + 0.5, y + 0.4, z + 0.5, BLOCKS[model].map, 18, 2.5, 0.07, 0.8);
      const d = BLOCKS[model].drop;
      if (d && ITEMS[d]) this.entities.spawnDrop(d, 1, x + 0.5, y + 0.5, z + 0.5);
      return;
    }
    for (const [id, n] of counts) {
      const c = BLOCKS[id].map;
      this.entities.burst(x + 0.5, y + 0.5, z + 0.5, c, Math.ceil(n / 3), 3.2, 0.08, 0.9);
      if (BLOCKS[id].drop === 'apple?' && Math.random() < 0.15 * (n / 64)) this.entities.spawnDrop('apple', 1, x + 0.5, y + 0.5, z + 0.5);
      const item = this.dropItemFor(id);
      if (!item) continue;
      if (ITEMS[item].kind !== 'block') { this.entities.spawnDrop(item, 1, x + 0.5, y + 0.5, z + 0.5); continue; }
      // physical mini-voxel drops that carry the broken pieces
      const pieces = Math.min(6, Math.max(1, Math.round(n / 11)));
      let left = n;
      for (let k = 0; k < pieces; k++) {
        const share = k === pieces - 1 ? left : Math.floor(n / pieces);
        left -= share;
        this.entities.spawnMiniDrop(item, share, c, x + 0.3 + Math.random() * 0.4, y + 0.4 + Math.random() * 0.3, z + 0.3 + Math.random() * 0.4);
      }
    }
  }

  private updateSelection(hit: RayHit | null, show: RayHit | null) {
    const sel = this.selection;
    const h = show ?? hit;
    if (!h) { sel.visible = false; return; }
    sel.visible = true;
    if (this.buildMode === 'mini' && !h.model) {
      sel.scale.setScalar(0.25 + 0.006);
      sel.position.set(h.mx / 4 + 0.125, h.my / 4 + 0.125, h.mz / 4 + 0.125);
    } else {
      sel.scale.setScalar(1.006);
      sel.position.set(h.x + 0.5, h.y + 0.5, h.z + 0.5);
    }
  }

  // ------------------------------------------------------------ chests
  private chestInReach(eye: THREE.Vector3, dir: THREE.Vector3) {
    let best: { id: string; x: number; y: number; z: number } | null = null, bd = 2.8;
    for (const c of this.chests) {
      const v = new THREE.Vector3(c.x - eye.x, c.y + 0.35 - eye.y, c.z - eye.z);
      const d = v.length();
      if (d > bd || v.normalize().dot(dir) < 0.8) continue;
      bd = d;
      best = c;
    }
    return best;
  }
  private openChest(c: { id: string; x: number; y: number; z: number }) {
    if (this.openedChests.has(c.id)) { this.ui.toast('Die Truhe ist leer.'); return; }
    this.openedChests.add(c.id);
    const loot: [string, number][] = [['coin', 8 + Math.floor(Math.random() * 12)], [['bread', 'apple', 'potion', 'ammo', 'candle'][Math.floor(Math.random() * 5)], 2]];
    for (const [it, n] of loot) this.entities.spawnDrop(it, n, c.x, c.y + 0.8, c.z);
    this.entities.burst(c.x, c.y + 0.7, c.z, 0xffd23a, 24, 3, 0.06, 0.8, 6);
    sfx.quest();
    this.ui.toast('Truhe geöffnet!');
  }

  // ------------------------------------------------------------ multiplayer
  private setupNet() {
    const n = this.net;
    n.onStatus = (s) => this.ui.setNetStatus(s);
    n.makeWelcome = (id) => ({
      t: 'welcome', you: id, seed: this.seedStr, mods: this.world.serializeMods(), time: this.sky.time, weather: this.sky.weather,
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
    const wasClient = this.net.role === 'client';
    this.net.leave();
    this.removeAllAvatars();
    this.ui.setNetStatus('');
    if (wasClient) location.href = location.pathname; // back to the own single-player world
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
      case 'edit': this.world.applyOp(m.op); break;
      case 'chat': this.ui.chatMessage(m.name, m.text); sfx.ui(); break;
      case 'join': this.ui.chatSystem(`👋 ${m.name} ist beigetreten`); sfx.quest(); break;
      case 'leave': this.ui.chatSystem(`${this.avatars.get(m.id)?.name ?? 'Ein Spieler'} hat die Welt verlassen`); this.removeAvatar(m.id); break;
      case 'weather': this.sky.setWeather(m.w as Weather, false); break;
    }
  }
  private enterNetWorld(w: Welcome) {
    this.seedStr = w.seed;
    this.entities.clearMonsters();
    for (const d of this.entities.drops) this.entities.group.remove(d.mesh);
    this.entities.drops = [];
    this.createWorld();
    this.world.loadMods(w.mods as never);
    this.sky.time = w.time;
    this.sky.setWeather(w.weather as Weather, false);
    this.player.pos.set(3.5 + Math.random() * 2, F0, 6.5 + Math.random() * 2);
    this.player.vel.set(0, 0, 0);
    this.world.preload(this.player.pos.x, this.player.pos.z, Math.min(2, this.world.renderDistance));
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
    this.net.send({ t: 'state', s: { id: this.net.myId, name: this.playerName, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, item: this.inv.current?.item ?? '', speed: Math.hypot(p.vel.x, p.vel.z), act: this.actFlag, hp: p.hp, color: this.playerColor } });
    this.actFlag = 0;
  }

  // ------------------------------------------------------------ quests (location / weather)
  private questTick(dt: number) {
    this.questT += dt;
    const p = this.player.pos;
    const outdoors = this.world.skyCell(Math.floor(p.x), Math.floor(p.y + 1.7), Math.floor(p.z)) >= 0.5;
    for (const q of QUESTS) {
      const s = this.quests.state[q.id];
      if (!s || s.status !== 'active') continue;
      if (q.type === 'weather') {
        const want = q.extra!.weather;
        const ok = outdoors && ((want === 'rain' && (this.sky.weather === 'rain' || this.sky.weather === 'storm') && this.sky.w.rain > 0.5) || (want === 'storm' && this.sky.weather === 'storm' && this.sky.w.rain > 1.1));
        if (ok) this.quests.progress('weather', dt, (x) => x.id === q.id);
      }
    }
    if (this.questT < 0.5) return;
    this.questT = 0;
    for (const q of QUESTS) {
      const s = this.quests.state[q.id];
      if (!s || s.status !== 'active') continue;
      if (q.type === 'reach_y' && p.y >= q.extra!.y!) this.quests.progress('reach_y', 1);
      if (q.type === 'reach_biome' && this.world.gen.biomeAt(Math.floor(p.x), Math.floor(p.z)) === q.extra!.biome) this.quests.progress('reach_biome', 1);
      if (q.type === 'reach_pos' && Math.hypot(p.x - RUINS.x, p.z - RUINS.z) < q.extra!.r!) this.quests.progress('reach_pos', 1);
    }
  }

  // ------------------------------------------------------------ loop
  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const t0 = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    LU.uTime.value = this.time;

    if (this.state === 'menu') {
      this.menuAngle += dt * 0.04;
      const cx = 8, cz = 2;
      this.camera.position.set(cx + Math.cos(this.menuAngle) * 34, 44, cz + Math.sin(this.menuAngle) * 34);
      this.camera.lookAt(cx, 29, cz);
      this.world.update(this.camera.position.x, this.camera.position.z, 6);
      this.sky.update(dt, this.camera);
      this.entities.update(dt, this.time);
      this.vm.setItem(null);
    } else if (this.state === 'play') {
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
        } else if (this.input.consume('Escape') || this.input.consume('KeyI') || this.input.consume('Tab') || this.input.consume('KeyJ')) this.ui.closeWindow();
        this.input.moveX = this.input.moveZ = 0;
        this.input.jump = false;
        this.input.lookDX = this.input.lookDY = 0;
        this.ui.setPrompt(null);
      }
      const ldx = this.input.lookDX, ldy = this.input.lookDY;
      if (!this.paused) {
        this.player.update(dt);
        this.questTick(dt);
      }
      this.world.update(this.player.pos.x, this.player.pos.z, IS_MOBILE ? 5 : 7);
      const biome = this.world.gen.biomeAt(Math.floor(this.player.pos.x), Math.floor(this.player.pos.z));
      this.sky.inColdBiome = biome === 'snow' || biome === 'mountain';
      this.sky.update(this.paused ? 0 : dt, this.camera);
      if (!this.paused) this.entities.update(dt, this.time);
      this.netTick(dt);
      const [sky, bl] = this.world.lightAt(this.player.pos.x, this.player.pos.y + 1, this.player.pos.z);
      this.vm.update(dt, { bob: this.player.bob, speed: Math.hypot(this.player.vel.x, this.player.vel.z), lookDX: ldx, lookDY: ldy, sky, block: bl, time: this.time, sprint: this.player.sprinting });
      // held light / muzzle flash
      const held = this.inv.current?.item;
      const holdsLight = held === 'lantern' || held === 'torch' || held === 'candle';
      this.muzzle = Math.max(0, this.muzzle - dt);
      const e = this.player.eyePos;
      LU.uPlayerLight.value.set(e.x, e.y, e.z, (holdsLight ? 1.0 : 0) + (this.muzzle > 0 ? 1.6 : 0));
      const outdoors = this.world.skyCell(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)) > 0.5;
      sfx.rain(outdoors ? Math.min(1, this.sky.w.rain) : this.sky.w.rain * 0.35);
      this.ui.updateHud(dt);
      this.saveT += dt;
      if (this.saveT > 20) { this.saveT = 0; this.saveGame(); }
    }
    this.input.endFrame();

    // render
    const tint = this.player?.headInWater ? new THREE.Color(0.55, 0.8, 1.1) : new THREE.Color(1, 1, 1);
    if (this.player?.headInWater) { LU.uFogNear.value = 0; LU.uFogFar.value = 18; LU.uFogColor.value.setRGB(0.05, 0.22, 0.38); }
    const godF = this.settings.godRays === 0 ? 0 : this.settings.godRays === 1 ? 0.8 : 1.15;
    this.pipeline.render(this.scene, this.camera, this.vm.scene, this.vm.camera, this.sky.lightDir, this.sky.rayStrength * godF, this.sky.rayColor, this.state === 'play' ? this.player.hurtFlash * 0.8 : 0, tint);

    const ft = performance.now() - t0;
    this.frameMs = this.frameMs * 0.9 + ft * 0.1;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
  };
}
