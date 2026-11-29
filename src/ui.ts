import * as THREE from 'three';
import type { Game } from './game';
import { ITEMS, itemModelId } from './items';
import { getModelGeometry } from './models';
import { makeModelMaterial } from './lighting';
import { BLOCKS, B } from './blocks';
import { QUESTS, QUEST_BY_ID, QuestDef } from './quests';
import { Npc, NPC_INFO } from './entities';
import { buildHumanoid, NPC_SPECS, Humanoid, CH_SCALE, playerSpec, PLAYER_COLORS } from './characters';
import { setHeldItem, animateHumanoid } from './avatars';
import { sfx } from './audio';
import { IS_MOBILE, Settings } from './settings';
import { WEATHER_NAMES, Weather } from './sky';
import { SEA } from './worldgen';
import { RUINS } from './worldgen';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface DlgOpt { label: string; cls?: string; fn: () => void }

export class UI {
  private icons = new Map<string, string>();
  private prRenderer: THREE.WebGLRenderer;
  private prScene = new THREE.Scene();
  private selfScene = new THREE.Scene();
  private selfCam = new THREE.PerspectiveCamera(32, 1, 0.05, 20);
  private self: Humanoid | null = null;
  private selfColor = -1;
  private selfT = 0;
  private selfWalk = 0;
  private lastHp = 100;
  private hitT = 0;
  private healT = 0;
  private chatOpen = false;
  private prCam = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  private prChar: Humanoid | null = null;
  private iconMat = makeModelMaterial(false, { emissiveBoost: 1.6 });
  dialogNpc: Npc | null = null;
  private typeT = 0;
  private fullText = '';
  private shown = 0;
  private opts: DlgOpt[] = [];
  windowOpen: string | null = null;
  private hotbarDirty = true;
  private mapT = 0;
  private floats: { el: HTMLDivElement; pos: THREE.Vector3; t: number }[] = [];
  private labelT = 0;
  private lastSel = -1;
  private invPick = -1;
  private mapImg: ImageData;
  private mapCanvas = document.createElement('canvas');
  menuVisible = false;

  constructor(private game: Game) {
    // one small offscreen WebGL renderer draws item icons, the dialog portrait and the live self-portrait
    this.prRenderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), alpha: true, antialias: false, preserveDrawingBuffer: true });
    this.prRenderer.setPixelRatio(1);
    if (IS_MOBILE) document.body.classList.add('mobile');
    $('chatSend').onclick = () => this.submitChat();
    $<HTMLInputElement>('chatInput').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.submitChat();
      if (e.key === 'Escape') this.closeChat();
    });
    this.iconMat.uniforms.uGamma.value = 1;
    this.iconMat.uniforms.uLocalLight.value.set(1.0, 0.25);
    this.mapCanvas.width = this.mapCanvas.height = 75;
    this.mapImg = new ImageData(75, 75);
    $('winClose').onclick = () => this.closeWindow();
    this.buildCompass();
    if (IS_MOBILE) this.setupTouch();
  }

  // ===================================================== icons
  buildIcons() {
    const r = this.prRenderer;
    r.setSize(64, 64, false);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
    for (const id of Object.keys(ITEMS)) {
      const geo = getModelGeometry(itemModelId(id));
      const mesh = new THREE.Mesh(geo, this.iconMat);
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      const c = bb.getCenter(new THREE.Vector3());
      const size = bb.getSize(new THREE.Vector3()).length();
      const kind = ITEMS[id].kind;
      mesh.position.copy(c).negate();
      const holder = new THREE.Group();
      holder.add(mesh);
      if (kind === 'melee' || kind === 'pick' || kind === 'axe') holder.rotation.set(0, 0.3, -0.75);
      else if (kind === 'gun') holder.rotation.set(0.1, -1.35, 0);
      else holder.rotation.set(0.45, -0.75, 0);
      scene.add(holder);
      cam.position.set(0, 0, size * 2.0 + 0.01);
      cam.lookAt(0, 0, 0);
      r.setClearColor(0x000000, 0);
      r.render(scene, cam);
      this.icons.set(id, r.domElement.toDataURL());
      scene.remove(holder);
    }
    r.setSize(192, 192, false);
  }
  icon(id: string) {
    return this.icons.get(id) ?? '';
  }

  // ===================================================== HUD
  showHud(v: boolean) {
    $('hud').classList.toggle('hidden', !v);
    $('touch').classList.toggle('hidden', !v || !IS_MOBILE);
  }
  markHotbar() {
    this.hotbarDirty = true;
  }
  toast(msg: string, cls = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + cls;
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), cls === 'quest' ? 4200 : 2600);
    while ($('toasts').children.length > 4) $('toasts').firstChild!.remove();
  }
  floatText(t: string, pos: THREE.Vector3) {
    const el = document.createElement('div');
    el.textContent = t;
    $('floats').appendChild(el);
    this.floats.push({ el, pos: pos.clone(), t: 0 });
  }

  private buildCompass() {
    const c = $('compass');
    for (const k of ['N', 'E', 'S', 'W']) {
      const b = document.createElement('b');
      b.textContent = k;
      b.dataset.k = k;
      if (k === 'N') b.className = 'n';
      c.appendChild(b);
    }
  }

  private renderHotbar() {
    const g = this.game;
    const hb = $('hotbar');
    hb.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const s = g.inv.slots[i];
      const d = document.createElement('div');
      d.className = 'slot' + (i === g.inv.selected ? ' sel' : '');
      d.innerHTML = `<span class="k">${i + 1}</span>`;
      if (s) {
        d.innerHTML += `<img src="${this.icon(s.item)}">`;
        if (s.n > 1) d.innerHTML += `<span class="n">${s.n}</span>`;
        if (g.inv.minis[s.item]) d.innerHTML += `<span class="mn">+${g.inv.minis[s.item]}◆</span>`;
        if (ITEMS[s.item].kind === 'gun') d.innerHTML += `<span class="ammo">${g.inv.pistolMag}/7</span>`;
      }
      d.onpointerdown = (e) => { e.stopPropagation(); g.selectSlot(i); };
      hb.appendChild(d);
    }
    this.hotbarDirty = false;
  }

  updateHud(dt: number) {
    const g = this.game;
    const p = g.player;
    if (this.hotbarDirty) this.renderHotbar();
    if (g.inv.selected !== this.lastSel) {
      this.lastSel = g.inv.selected;
      const s = g.inv.current;
      $('itemLabel').textContent = s ? ITEMS[s.item].name : '';
      $('itemLabel').style.opacity = '1';
      this.labelT = 2.5;
    }
    this.labelT -= dt;
    if (this.labelT < 0) $('itemLabel').style.opacity = '0';
    $('hpFill').style.transform = `scaleX(${p.hp / p.maxHp})`;
    $('hpText').textContent = `HP ${Math.ceil(p.hp)}`;
    $('foodFill').style.transform = `scaleX(${p.food / 100})`;
    $('foodText').textContent = `Food ${Math.ceil(p.food)}`;
    $('coins').textContent = `⛁ ${g.inv.coins} Münzen`;
    $('modeInfo').textContent = g.buildMode === 'mini' ? '🔹 Bauen: Mini-Voxel [B]' : '🔷 Bauen: Ganzer Block [B]';
    $('tBuild').classList.toggle('mini', g.buildMode === 'mini');
    $('tBuild').textContent = g.buildMode === 'mini' ? '◆' : '▦';
    this.renderSelf(dt);
    $('netInfo').textContent = g.net.online ? `👥 ${g.net.count} online · Raum ${g.net.code}` : '';
    $('fps').textContent = g.settings.showFps ? `CPU FT: ${g.frameMs.toFixed(1)}  ·  ${Math.round(g.fps)} FPS` : '';
    // tracker
    const tid = g.quests.tracked;
    if (tid && g.quests.state[tid]) {
      const q = QUEST_BY_ID[tid];
      $('trackTitle').textContent = `${NPC_INFO[q.giver].name}: ${q.title}`;
      $('trackProg').textContent = g.quests.trackerText(tid, (it) => g.inv.count(it));
    } else {
      $('trackTitle').textContent = '';
      $('trackProg').textContent = 'Keine aktive Quest – sprich mit Leuten mit „!“';
    }
    const biome = g.world.gen.biomeAt(Math.floor(p.pos.x), Math.floor(p.pos.z));
    $('clock').textContent = `${g.sky.clock()} · ${WEATHER_NAMES[g.sky.weather]}\n${({ plains: 'Grasland', forest: 'Wald', desert: 'Wüste', snow: 'Schneegebirge', mountain: 'Gebirge', beach: 'Küste', ocean: 'Meer', town: 'Brisenhafen' } as Record<string, string>)[biome]}`;
    $('underwater').style.display = p.headInWater ? 'block' : 'none';

    // compass letters
    const R = 66;
    for (const b of Array.from($('compass').children) as HTMLElement[]) {
      const ang = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 }[b.dataset.k as 'N'] ?? 0;
      // direction vector of compass point in world: N = -z, E = +x
      const wx = Math.sin(ang), wz = Math.cos(ang);
      const [sx, sy] = this.mapRot(wx, wz);
      b.style.left = `${75 + sx * R}px`;
      b.style.top = `${75 + sy * R}px`;
    }
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.15; this.drawMinimap(); }

    // floats
    const cam = g.camera;
    for (const f of this.floats) {
      f.t += dt;
      f.pos.y += dt * 0.8;
      const v = f.pos.clone().project(cam);
      f.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
      f.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
      f.el.style.opacity = String(Math.max(0, 1 - f.t / 0.9));
      f.el.style.display = v.z > 1 ? 'none' : 'block';
      if (f.t > 0.9) f.el.remove();
    }
    this.floats = this.floats.filter((f) => f.t <= 0.9);

    if (this.dialogNpc) this.updateDialog(dt);
  }

  /** world direction → minimap screen offset (rotated so view direction is up) */
  private mapRot(wx: number, wz: number): [number, number] {
    const yaw = this.game.player.yaw;
    // forward = (-sin yaw, -cos yaw) should map to (0,-1)
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    return [wx * rx + wz * rz, -(wx * fx + wz * fz)];
  }

  private drawMinimap() {
    const g = this.game;
    const w = g.world;
    const p = g.player.pos;
    const img = this.mapImg;
    const d = img.data;
    const yaw = g.player.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const indoor = w.skyCell(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z)) === 0;
    for (let j = 0; j < 75; j++)
      for (let i = 0; i < 75; i++) {
        const sx = (i - 37) * 0.75, sy = (j - 37) * 0.75;
        const wx = Math.floor(p.x + rx * sx - fx * sy), wz = Math.floor(p.z + rz * sx - fz * sy);
        const sf = w.surfaceAt(wx + 0.5, wz + 0.5);
        const k = (j * 75 + i) * 4;
        if (!sf) { d[k] = d[k + 1] = d[k + 2] = 20; d[k + 3] = 200; continue; }
        let top = Math.floor(sf.y - 0.01);
        let id = sf.id;
        if (indoor && top > p.y + 1) {
          // floor plan when inside buildings
          let y = Math.floor(p.y + 1);
          while (y > 0 && !w.isSolid(wx + 0.5, y + 0.1, wz + 0.5)) y--;
          top = w.isSolid(wx + 0.5, Math.floor(p.y + 1) + 0.5, wz + 0.5) ? Math.floor(p.y + 1) : y;
          id = w.getBlock(wx, top, wz);
        }
        let col = BLOCKS[id]?.map ?? 0;
        if (top < SEA && w.getBlock(wx, SEA, wz) === B.WATER) col = 0x3b77c9;
        const sh = 0.8 + Math.max(-0.3, Math.min(0.35, (top - p.y) * 0.03));
        d[k] = ((col >> 16) & 255) * sh;
        d[k + 1] = ((col >> 8) & 255) * sh;
        d[k + 2] = (col & 255) * sh;
        d[k + 3] = 255;
      }
    const mc = this.mapCanvas.getContext('2d')!;
    mc.putImageData(img, 0, 0);
    const cv = $<HTMLCanvasElement>('minimap');
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 150, 150);
    ctx.save();
    ctx.beginPath();
    ctx.arc(75, 75, 74, 0, Math.PI * 2);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mapCanvas, 0, 0, 150, 150);
    const dot = (wx: number, wz: number, color: string, r: number, clampEdge = false) => {
      let [sx, sy] = this.mapRot(wx - p.x, wz - p.z);
      sx *= 2 / 0.75; sy *= 2 / 0.75;
      const len = Math.hypot(sx, sy);
      if (len > 68) { if (!clampEdge) return; sx = (sx / len) * 66; sy = (sy / len) * 66; }
      ctx.fillStyle = color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(75 + sx, 75 + sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    for (const n of g.entities.npcs) dot(n.pos.x, n.pos.z, '#ffd23a', 3.5);
    for (const a of g.avatars.values()) dot(a.body.group.position.x, a.body.group.position.z, '#4ae0ff', 4.5, true);
    for (const o of g.entities.oozes) dot(o.pos.x, o.pos.z, o.kind === 'king' ? '#ff3a3a' : '#b04aff', o.kind === 'king' ? 4.5 : 3.2);
    // quest targets
    const tq = g.quests.tracked ? QUEST_BY_ID[g.quests.tracked] : null;
    if (tq) {
      const s = g.quests.state[tq.id];
      const done = s?.status === 'ready' || (tq.type === 'deliver' && g.inv.count(tq.item!) >= tq.count);
      if (done) { const n = g.entities.npcs.find((n) => n.id === tq.giver); if (n) dot(n.pos.x, n.pos.z, '#ff4a4a', 5, true); }
      else if (tq.type === 'reach_pos') dot(RUINS.x, RUINS.z, '#ff4a4a', 5, true);
      else if (tq.type === 'repair') dot(21, 11, '#ff4a4a', 5, true);
      else if (tq.type === 'reach_y') dot(p.x, p.z - 300, '#ff4a4a', 5, true);
      else if (tq.type === 'reach_biome') dot(p.x, p.z + 300, '#ff4a4a', 5, true);
      else if (tq.type === 'weather') dot(0, 32, '#ff4a4a', 5, true);
    }
    ctx.restore();
    // player arrow
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(75, 68); ctx.lineTo(80, 80); ctx.lineTo(75, 77); ctx.lineTo(70, 80); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }

  setPrompt(text: string | null) {
    const el = $('prompt');
    if (!text) { el.style.display = 'none'; $('tTalk').classList.add('hidden'); return; }
    el.style.display = 'block';
    el.innerHTML = IS_MOBILE ? `Tippe 💬 ${text}` : `<kbd>E</kbd>${text}`;
    $('tTalk').classList.remove('hidden');
  }
  setCrosshair(kind: '' | 'enemy' | 'npc' | 'block') {
    const c = $('crosshair');
    if (c.dataset.k !== kind) { c.className = kind; c.dataset.k = kind; }
  }
  setMine(p: number) {
    const el = $('mineBar');
    el.style.display = p > 0 ? 'block' : 'none';
    (el.firstChild as HTMLElement).style.width = `${p * 100}%`;
  }

  // ===================================================== DIALOG
  get modalOpen() {
    return !!this.dialogNpc || !!this.windowOpen || this.menuVisible || this.chatOpen;
  }

  openDialog(npc: Npc) {
    const g = this.game;
    this.closeWindow();
    this.dialogNpc = npc;
    npc.talking = true;
    npc.gesture = 0;
    $('dialog').classList.remove('hidden');
    g.input.exitLock();
    // portrait
    if (this.prChar) this.prScene.remove(this.prChar.group);
    this.prChar = buildHumanoid(NPC_SPECS[npc.id]);
    this.prChar.material.uniforms.uGamma.value = 1;
    this.prChar.material.uniforms.uLocalLight.value.set(0.9, 0.5);
    this.prScene.add(this.prChar.group);
    this.prCam.position.set(0, 1.62, 2.3);
    this.prCam.lookAt(0, 1.52, 0);
    this.mainDialog();
  }

  private say(text: string, opts: DlgOpt[]) {
    const info = this.dialogNpc!.info;
    $('dlgName').innerHTML = `${info.name}<small>${info.role}</small>`;
    this.fullText = text;
    this.shown = 0;
    this.typeT = 0;
    this.opts = opts;
    $('dlgText').textContent = '';
    const box = $('dlgOpts');
    box.innerHTML = '';
    opts.forEach((o, i) => {
      const b = document.createElement('button');
      b.className = 'opt ' + (o.cls ?? '');
      b.innerHTML = `${IS_MOBILE ? '' : `<kbd>${i + 1}</kbd>`}${o.label}`;
      b.onclick = () => { sfx.ui(); o.fn(); };
      box.appendChild(b);
    });
  }

  private mainDialog(prefix?: string) {
    const g = this.game;
    const npc = this.dialogNpc!;
    const info = npc.info;
    const inv = (it: string) => g.inv.count(it);
    const opts: DlgOpt[] = [];
    const ready = g.quests.readyFor(npc.id, inv);
    const avail = g.quests.available(npc.id);
    const active = g.quests.activeFor(npc.id);
    if (ready) opts.push({ label: `✔ Quest abschließen: ${ready.title}`, cls: 'quest', fn: () => { g.completeQuest(ready.id); this.mainDialog(ready.done); } });
    if (avail) opts.push({ label: `❗ Quest: ${avail.title}`, cls: 'quest', fn: () => this.offer(avail) });
    if (info.shop) opts.push({ label: '🛒 Laden öffnen / Handeln', fn: () => { this.closeDialog(); this.openShop(); } });
    if (npc.id === 'nimbus') {
      const unlocked = g.quests.unlocks.has('weather');
      const qa = g.quests.state['q_weather']?.status === 'active';
      const qs = g.quests.state['q_storm']?.status === 'active';
      if (unlocked || qa || qs) opts.push({ label: '🌦 Wetter beschwören', fn: () => this.weatherMenu(unlocked, qa, qs) });
    }
    opts.push({ label: '🏘 Über die Stadt fragen', fn: () => this.mainDialogAbout() });
    opts.push({ label: '👋 Tschüss', fn: () => this.closeDialog() });
    let text = prefix ?? info.greet[Math.floor(Math.random() * info.greet.length)];
    if (!prefix && active && !ready) text += ` (${active.title}: ${g.quests.trackerText(active.id, inv)})`;
    if (!prefix && ready) text = 'Na, hast du es geschafft? Zeig mal her!';
    this.say(text, opts);
  }
  private mainDialogAbout() {
    const info = this.dialogNpc!.info;
    this.say(info.about, [{ label: '↩ Zurück', fn: () => this.mainDialog('Noch etwas?') }, { label: '👋 Tschüss', fn: () => this.closeDialog() }]);
  }
  private offer(q: QuestDef) {
    const g = this.game;
    const rew = [`${q.reward.coins} Münzen`, ...(q.reward.items ?? []).map(([it, n]) => `${n}× ${ITEMS[it].name}`)].join(', ');
    this.say(`${q.offer}\n\nBelohnung: ${rew}`, [
      { label: '✔ Quest annehmen', cls: 'quest', fn: () => { g.acceptQuest(q.id); this.mainDialog('Danke! Ich zähle auf dich.'); } },
      { label: '✖ Später vielleicht', fn: () => this.mainDialog('Kein Problem. Komm wieder, wenn du Zeit hast.') },
    ]);
  }
  private weatherMenu(all: boolean, rainQ: boolean, stormQ: boolean) {
    const g = this.game;
    const list: Weather[] = all ? ['clear', 'cloudy', 'fog', 'rain', 'storm', 'snow'] : [];
    if (!all && rainQ) list.push('rain');
    if (!all && stormQ) list.push('storm');
    if (stormQ && !list.includes('storm')) list.push('storm');
    const opts: DlgOpt[] = list.map((w) => ({ label: `✨ ${WEATHER_NAMES[w]}`, fn: () => { g.summonWeather(w); this.mainDialog(`Der Kristall leuchtet auf … ${WEATHER_NAMES[w]} zieht auf!`); } }));
    opts.push({ label: '♻ Automatischer Zyklus', fn: () => { g.summonWeather('auto'); this.mainDialog('Ich überlasse den Himmel wieder sich selbst.'); } });
    opts.push({ label: '↩ Zurück', fn: () => this.mainDialog('Noch etwas?') });
    this.say('Welches Wetter soll der Kristall rufen? Bei klarem Himmel und tiefer Sonne siehst du die schönsten Sonnenstrahlen.', opts);
  }
  dialogKey(n: number) {
    if (this.shown < this.fullText.length) { this.shown = this.fullText.length; return; }
    const o = this.opts[n];
    if (o) { sfx.ui(); o.fn(); }
  }
  skipType() {
    this.shown = this.fullText.length;
  }
  private updateDialog(dt: number) {
    const npc = this.dialogNpc!;
    if (this.shown < this.fullText.length) {
      this.typeT += dt * 55;
      const n = Math.min(this.fullText.length, Math.floor(this.typeT));
      if (n !== this.shown) {
        if (Math.floor(n / 3) !== Math.floor(this.shown / 3) && /\w/.test(this.fullText[n - 1] ?? '')) sfx.voice(npc.info.pitch);
        this.shown = n;
        $('dlgText').textContent = this.fullText.slice(0, n);
      }
    } else if ($('dlgText').textContent!.length !== this.fullText.length) $('dlgText').textContent = this.fullText;
    // animated portrait
    if (this.prChar) {
      const t = performance.now() / 1000;
      const talking = this.shown < this.fullText.length;
      this.prChar.group.rotation.y = Math.sin(t * 0.6) * 0.15;
      this.prChar.head.rotation.x = talking ? Math.sin(t * 14) * 0.05 : Math.sin(t) * 0.03;
      this.prChar.armR.rotation.x = -0.6 + Math.sin(t * 3) * 0.3;
      this.prChar.torso.position.y = 12 * CH_SCALE + Math.sin(t * 2) * 0.008;
      this.prRenderer.setClearColor(0x000000, 0);
      this.prRenderer.render(this.prScene, this.prCam);
      const pc = $<HTMLCanvasElement>('portrait').getContext('2d')!;
      pc.clearRect(0, 0, 180, 180);
      pc.drawImage(this.prRenderer.domElement, 0, 0, 180, 180);
    }
    if (npc.pos.distanceTo(this.game.player.pos) > 6) this.closeDialog();
  }
  closeDialog() {
    if (this.dialogNpc) this.dialogNpc.talking = false;
    this.dialogNpc = null;
    $('dialog').classList.add('hidden');
    this.game.resumeControls();
  }

  // ===================================================== WINDOWS
  openWindow(title: string, id: string, html: string) {
    this.windowOpen = id;
    $('winTitle').textContent = title;
    $('winBody').innerHTML = html;
    $('window').classList.remove('hidden');
    this.game.input.exitLock();
  }
  closeWindow() {
    if (!this.windowOpen) return;
    const was = this.windowOpen;
    this.windowOpen = null;
    $('window').classList.add('hidden');
    if (was === 'settings-menu' || was === 'journal-menu' || was === 'seed' || (was === 'mp-menu' && this.game.state !== 'play')) { this.showMenu(); return; }
    this.game.resumeControls();
  }

  openShop() {
    const g = this.game;
    const buy = Object.values(ITEMS).filter((d) => d.price);
    const render = () => {
      const sellable = Object.values(ITEMS).filter((d) => d.sell && g.inv.count(d.id) > 0);
      let h = `<div class="info">Deine Münzen: <b style="color:#ffd23a">⛁ ${g.inv.coins}</b> · Gustav kauft auch Schleimgel und Erze.</div><div class="cols"><div><div class="sec">Kaufen</div>`;
      for (const d of buy) h += `<div class="row"><img src="${this.icon(d.id)}"><span class="nm">${d.name}${d.id === 'ammo' ? ' ×10' : ''}</span><span class="pr">⛁ ${d.price}</span><button class="opt" data-buy="${d.id}">Kaufen</button></div>`;
      h += `</div><div><div class="sec">Verkaufen</div>`;
      if (!sellable.length) h += `<div class="info">Nichts zu verkaufen.</div>`;
      for (const d of sellable) h += `<div class="row"><img src="${this.icon(d.id)}"><span class="nm">${d.name} <small>(${g.inv.count(d.id)})</small></span><span class="pr">⛁ ${d.sell}</span><button class="opt" data-sell="${d.id}">Verkaufen</button></div>`;
      h += '</div></div>';
      $('winBody').innerHTML = h;
      $('winBody').querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => (b.onclick = () => { g.buy(b.dataset.buy!); render(); }));
      $('winBody').querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((b) => (b.onclick = () => { g.sell(b.dataset.sell!); render(); }));
    };
    this.openWindow('Gustavs Handelskontor', 'shop', '');
    render();
  }

  openInventory() {
    const g = this.game;
    this.invPick = -1;
    const render = () => {
      let h = `<div class="info">⛁ ${g.inv.coins} Münzen · Tippe einen Gegenstand an und dann einen anderen Platz zum Tauschen. Obere Reihe = Hotbar.</div><div class="sec">Hotbar</div><div class="grid">`;
      const cell = (i: number) => {
        const s = g.inv.slots[i];
        return `<div class="slot ${i === this.invPick ? 'pick' : ''} ${i === g.inv.selected ? 'sel' : ''}" data-i="${i}">${s ? `<img src="${this.icon(s.item)}">${s.n > 1 ? `<span class="n">${s.n}</span>` : ''}` : ''}</div>`;
      };
      for (let i = 0; i < 9; i++) h += cell(i);
      h += `</div><div class="sec">Rucksack</div><div class="grid">`;
      for (let i = 9; i < 36; i++) h += cell(i);
      h += `</div><div class="info" id="invInfo">${this.invPick >= 0 && g.inv.slots[this.invPick] ? this.itemInfo(g.inv.slots[this.invPick]!.item) : 'Waffen · Werkzeuge · Bau-Blöcke · Mikro-Voxel-Deko · Proviant'}</div>`;
      const ps = this.invPick >= 0 ? g.inv.slots[this.invPick] : null;
      if (ps && ITEMS[ps.item].kind === 'food') h += `<button class="opt quest" id="invUse">🍞 Essen / Benutzen</button>`;
      $('winBody').innerHTML = h;
      $('winBody').querySelectorAll<HTMLElement>('[data-i]').forEach((el) => (el.onclick = () => {
        const i = +el.dataset.i!;
        if (this.invPick < 0) { if (g.inv.slots[i]) this.invPick = i; }
        else if (this.invPick === i) this.invPick = -1;
        else { g.inv.swap(this.invPick, i); this.invPick = -1; this.markHotbar(); }
        render();
      }));
      const use = $('winBody').querySelector<HTMLButtonElement>('#invUse');
      if (use) use.onclick = () => { g.consumeFood(this.invPick); if (!g.inv.slots[this.invPick]) this.invPick = -1; render(); };
    };
    this.openWindow('Inventar', 'inv', '');
    render();
  }
  private itemInfo(id: string) {
    const d = ITEMS[id];
    let s = `<b>${d.name}</b> – `;
    if (d.desc) s += d.desc;
    else if (d.kind === 'food') s += `${d.food ? `+${d.food} Food ` : ''}${d.heal ? `+${d.heal} HP` : ''}`;
    else if (d.kind === 'block') s += 'Platzierbarer Block (Rechtsklick / ▣).';
    return s;
  }

  openJournal(fromMenu = false) {
    const g = this.game;
    const render = (tab: 'q' | 'c') => {
      let h = `<div style="display:flex;gap:6px;margin-bottom:8px"><button class="opt ${tab === 'q' ? 'quest' : ''}" data-tab="q">📜 Quests</button><button class="opt ${tab === 'c' ? 'quest' : ''}" data-tab="c">🎮 Steuerung</button></div>`;
      if (tab === 'q') {
        const list = QUESTS.filter((q) => g.quests.state[q.id]);
        if (!list.length) h += `<div class="info">Noch keine Quests. Sprich mit Leuten, über deren Kopf ein gelbes „!“ schwebt.</div>`;
        for (const q of list) {
          const s = g.quests.state[q.id];
          const done = s.status === 'done';
          h += `<div class="q ${done ? 'done' : ''} ${g.quests.tracked === q.id ? 'tracked' : ''}" data-q="${q.id}"><div class="t">${done ? '✔ ' : ''}${q.title}</div><div class="g">${NPC_INFO[q.giver].name} · ${NPC_INFO[q.giver].role}</div><div class="p">${done ? 'Abgeschlossen' : g.quests.trackerText(q.id, (it) => g.inv.count(it)) + ' · ' + q.hint}</div></div>`;
        }
        const open = QUESTS.filter((q) => !g.quests.state[q.id] && (!q.requires || g.quests.state[q.requires]?.status === 'done'));
        if (open.length) h += `<div class="sec">Verfügbar bei</div><div class="info">${[...new Set(open.map((q) => NPC_INFO[q.giver].name))].join(', ')}</div>`;
        h += `<div class="info">Tippe eine aktive Quest an, um sie im HUD zu verfolgen.</div>`;
      } else {
        h += `<div class="cols"><div><div class="sec">PC</div><table class="keys">
          <tr><td>W A S D</td><td>Laufen</td></tr><tr><td>Maus</td><td>Umsehen</td></tr><tr><td>Shift</td><td>Sprinten</td></tr><tr><td>Leertaste</td><td>Springen / Schwimmen</td></tr>
          <tr><td>Linksklick</td><td>Angreifen / Schießen / Abbauen</td></tr><tr><td>Rechtsklick</td><td>Platzieren / Essen</td></tr><tr><td>R</td><td>Nachladen</td></tr><tr><td>E</td><td>Sprechen</td></tr>
          <tr><td>1–9 / Mausrad</td><td>Hotbar</td></tr><tr><td>I / Tab</td><td>Inventar</td></tr><tr><td>J / Q</td><td>Quest-Tagebuch</td></tr><tr><td>Esc</td><td>Pause</td></tr></table></div>
          <div><div class="sec">Smartphone</div><table class="keys">
          <tr><td>Stick links</td><td>Laufen (ganz nach vorn = Sprint)</td></tr><tr><td>Rechts wischen</td><td>Umsehen</td></tr><tr><td>⚔</td><td>Angreifen / Abbauen (halten)</td></tr><tr><td>▣</td><td>Platzieren / Essen</td></tr>
          <tr><td>⤒</td><td>Springen</td></tr><tr><td>💬</td><td>Sprechen (bei NPCs)</td></tr><tr><td>↻ » 🎒 📜 II</td><td>Nachladen, Sprint, Inventar, Quests, Pause</td></tr><tr><td>Hotbar</td><td>Antippen zum Wechseln</td></tr></table></div></div>`;
      }
      $('winBody').innerHTML = h;
      $('winBody').querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => render(b.dataset.tab as 'q')));
      $('winBody').querySelectorAll<HTMLElement>('[data-q]').forEach((b) => (b.onclick = () => { if (g.quests.state[b.dataset.q!].status !== 'done') { g.quests.tracked = b.dataset.q!; render('q'); } }));
    };
    this.openWindow('Quest-Tagebuch & Steuerung', fromMenu ? 'journal-menu' : 'journal', '');
    render(fromMenu ? 'c' : 'q');
  }

  openSettings(fromMenu = false) {
    const g = this.game;
    const s = g.settings;
    const sel = (key: keyof Settings, opts: [string | number, string][]) => `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(s[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const rng = (key: keyof Settings, min: number, max: number, step: number) => `<input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}">`;
    const chk = (key: keyof Settings) => `<input type="checkbox" data-k="${key}" ${s[key] ? 'checked' : ''}>`;
    const h = `<div class="set">
      <span>Render-Distanz (Chunks): <b id="rdv">${s.renderDistance}</b></span>${rng('renderDistance', 2, 12, 1)}
      <span>Texturpaket</span>${sel('texPack', [['hd', 'HD Micro-Voxel Pack (prozedural)'], ['internet', 'Internet-Pack (ProgrammerArt, CC BY)']])}
      <span>Texturauflösung</span>${sel('texRes', [[32, '32 px'], [64, '64 px'], [128, '128 px']])}
      <span>Grafikqualität</span>${sel('quality', [[0, 'Niedrig'], [1, 'Mittel'], [2, 'Hoch'], [3, 'Ultra']])}
      <span>Sonnenstrahlen / God Rays</span>${sel('godRays', [[0, 'Aus'], [1, 'Mittel'], [2, 'Hoch']])}
      <span>Laternen-Lichtqualität</span>${sel('lanternQuality', [[0, 'Einfach'], [1, 'Hoch (Flackern + Glow)']])}
      <span>Wetter-Modus</span>${sel('weatherMode', [['auto', 'Automatischer Zyklus'], ['clear', 'Klar'], ['cloudy', 'Bewölkt'], ['fog', 'Neblig'], ['rain', 'Regen'], ['storm', 'Gewitter'], ['snow', 'Schnee']])}
      <span>Sichtfeld (FOV): <b id="fovv">${s.fov}</b></span>${rng('fov', 55, 100, 1)}
      <span>Maus-Empfindlichkeit</span>${rng('sensitivity', 0.2, 3, 0.1)}
      <span>Touch-Empfindlichkeit</span>${rng('touchSensitivity', 0.2, 3, 0.1)}
      <span>Lautstärke</span>${rng('volume', 0, 1, 0.05)}
      <span>Head-Bobbing</span>${chk('headBob')}
      <span>Automatisch hochsteigen</span>${chk('autoStep')}
      <span>FPS / Frametime anzeigen</span>${chk('showFps')}
    </div><div class="info">Einstellungen werden automatisch gespeichert.</div>`;
    this.openWindow('Einstellungen', fromMenu ? 'settings-menu' : 'settings', h);
    $('winBody').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) => {
      el.oninput = el.onchange = () => {
        const k = el.dataset.k as keyof Settings;
        let v: unknown;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') v = el.checked;
        else if (k === 'texPack' || k === 'weatherMode') v = el.value;
        else v = Number(el.value);
        (s as unknown as Record<string, unknown>)[k] = v;
        if (k === 'renderDistance') $('rdv').textContent = String(v);
        if (k === 'fov') $('fovv').textContent = String(v);
        g.applySettings(k);
      };
    });
  }

  openPause() {
    const h = `<div id="menuBtns">
      <button class="mbtn" data-a="resume">▶ Fortsetzen</button>
      <button class="mbtn" data-a="inv">🎒 Inventar</button>
      <button class="mbtn" data-a="mp">👥 Mehrspieler</button>
      <button class="mbtn" data-a="journal">📜 Quest-Tagebuch & Steuerung</button>
      <button class="mbtn" data-a="settings">⚙ Einstellungen</button>
      <button class="mbtn" data-a="save">💾 Speichern</button>
      <button class="mbtn" data-a="menu">🏠 Hauptmenü</button></div>`;
    this.openWindow('Pause', 'pause', h);
    $('winBody').querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => (b.onclick = () => {
      sfx.ui();
      const a = b.dataset.a;
      if (a === 'resume') this.closeWindow();
      if (a === 'inv') this.openInventory();
      if (a === 'journal') this.openJournal();
      if (a === 'mp') this.openMultiplayer();
      if (a === 'settings') this.openSettings();
      if (a === 'save') { this.game.saveGame(); this.toast('Spiel gespeichert 💾'); }
      if (a === 'menu') { this.game.saveGame(); this.windowOpen = null; $('window').classList.add('hidden'); this.game.toMenu(); }
    }));
  }

  // ===================================================== MAIN MENU
  showMenu() {
    const g = this.game;
    this.menuVisible = true;
    this.showHud(false);
    $('menu').classList.remove('hidden');
    const has = g.hasSave();
    const btns: [string, () => void][] = [
      [has ? '▶ Spiel fortsetzen' : '▶ Spiel starten', () => { this.hideMenu(); g.play(); }],
      ['👥 Mehrspieler', () => this.openMultiplayer()],
      ['🌍 Neue Welt (Seed)', () => this.seedDialog()],
      ['📜 Quest-Tagebuch & Steuerung', () => { this.hideMenu(true); this.openJournal(true); }],
      ['⚙ Einstellungen', () => { this.hideMenu(true); this.openSettings(true); }],
    ];
    const box = $('menuBtns');
    box.innerHTML = '';
    for (const [l, fn] of btns) {
      const b = document.createElement('button');
      b.className = 'mbtn';
      b.textContent = l;
      b.onclick = () => { sfx.unlock(); sfx.ui(); fn(); };
      box.appendChild(b);
    }
  }
  hideMenu(keepMenuState = false) {
    $('menu').classList.add('hidden');
    if (!keepMenuState) this.menuVisible = false;
  }
  private seedDialog() {
    this.hideMenu(true);
    const seed = Math.floor(Math.random() * 999999);
    this.openWindow('Neue Welt erschaffen', 'seed', `<div class="set"><span>Seed (Zahl oder Wort)</span><input id="seedIn" value="${seed}" style="width:170px"></div>
      <div class="info">Achtung: Ein neues Spiel überschreibt deinen Spielstand (Quests, Inventar, Bauwerke).</div>
      <button class="mbtn" id="seedGo" style="margin-top:10px">🌍 Welt erschaffen</button>`);
    $('seedGo').onclick = () => {
      const v = ($('seedIn') as HTMLInputElement).value.trim() || String(seed);
      this.windowOpen = null;
      $('window').classList.add('hidden');
      this.menuVisible = false;
      this.game.newGame(v);
    };
  }

  setLoading(text: string | null, frac = 0) {
    $('loading').classList.toggle('hidden', text === null);
    if (text) { $('loadText').textContent = text; $('loadFill').style.width = `${Math.round(frac * 100)}%`; }
  }

  // ===================================================== LIVE SELF PORTRAIT
  private renderSelf(dt: number) {
    const g = this.game;
    if (!this.self || this.selfColor !== g.playerColor) {
      if (this.self) this.selfScene.remove(this.self.group);
      this.self = buildHumanoid(playerSpec(g.playerColor));
      this.self.material.uniforms.uGamma.value = 1;
      this.selfScene.add(this.self.group);
      this.selfColor = g.playerColor;
      this.selfCam.position.set(0.2, 1.42, 2.9);
      this.selfCam.lookAt(0, 1.12, 0);
      $('selfName').textContent = g.playerName;
    }
    const h = this.self;
    const p = g.player;
    this.selfT += dt;
    const speed = Math.hypot(p.vel.x, p.vel.z);
    this.selfWalk += dt * speed * 2.2;
    setHeldItem(h, g.inv.current?.item ?? null);
    const swinging = g.vm.anim === 'swing' || g.vm.anim === 'mine' || g.vm.anim === 'shoot' ? 1 - Math.min(1, (performance.now() % 400) / 400) : 0;
    animateHumanoid(h, this.selfT, this.selfWalk, speed, swinging, p.pitch);
    h.group.rotation.y = 0.35 + Math.sin(this.selfT * 0.5) * 0.12;
    h.head.rotation.y = Math.sin(this.selfT * 0.7) * 0.25;
    // damage / healing reaction
    if (p.hp < this.lastHp - 0.5) { this.hitT = 0.45; $('selfFrame').className = 'hurt'; }
    else if (p.hp > this.lastHp + 0.5) { this.healT = 0.6; $('selfFrame').className = 'heal'; }
    this.lastHp = p.hp;
    this.hitT = Math.max(0, this.hitT - dt);
    this.healT = Math.max(0, this.healT - dt);
    const m = h.material.uniforms;
    if (this.hitT > 0) { m.uHit.value = this.hitT * 1.4; m.uHitColor.value.setRGB(1.6, 0.35, 0.3); h.group.position.x = Math.sin(this.selfT * 60) * 0.03; }
    else if (this.healT > 0) { m.uHit.value = this.healT * 0.8; m.uHitColor.value.setRGB(0.5, 1.6, 0.6); h.group.position.x = 0; }
    else { m.uHit.value = 0; h.group.position.x = 0; if ($('selfFrame').className) $('selfFrame').className = ''; }
    const [sky, bl] = g.world.lightAt(p.pos.x, p.pos.y, p.pos.z);
    m.uLocalLight.value.set(Math.max(0.55, sky), Math.min(1, Math.sqrt(bl) + 0.2));
    if (this.dialogNpc) return; // renderer busy with the dialog portrait
    this.prRenderer.setClearColor(0x000000, 0);
    this.prRenderer.render(this.selfScene, this.selfCam);
    const c = $<HTMLCanvasElement>('selfCam').getContext('2d')!;
    c.clearRect(0, 0, 160, 160);
    c.drawImage(this.prRenderer.domElement, 0, 0, 160, 160);
  }

  // ===================================================== CHAT
  chatMessage(name: string, text: string, me = false) {
    const el = document.createElement('div');
    if (me) el.className = 'me';
    el.innerHTML = `<b></b> `;
    (el.firstChild as HTMLElement).textContent = name + ':';
    el.appendChild(document.createTextNode(text));
    this.pushChat(el);
  }
  chatSystem(text: string) {
    const el = document.createElement('div');
    el.className = 'sys';
    el.textContent = text;
    this.pushChat(el);
  }
  private pushChat(el: HTMLDivElement) {
    const log = $('chatLog');
    log.appendChild(el);
    while (log.children.length > 7) log.firstChild!.remove();
    setTimeout(() => { if (!this.chatOpen) el.style.opacity = '0'; }, 12000);
    setTimeout(() => { if (!this.chatOpen) el.remove(); }, 13500);
  }
  openChat() {
    this.chatOpen = true;
    $('chatRow').classList.remove('hidden');
    for (const d of Array.from($('chatLog').children) as HTMLElement[]) d.style.opacity = '1';
    this.game.input.exitLock();
    setTimeout(() => $<HTMLInputElement>('chatInput').focus(), 30);
  }
  closeChat() {
    this.chatOpen = false;
    $('chatRow').classList.add('hidden');
    $<HTMLInputElement>('chatInput').blur();
    this.game.resumeControls();
  }
  private submitChat() {
    const i = $<HTMLInputElement>('chatInput');
    this.game.sendChat(i.value);
    i.value = '';
    this.closeChat();
  }
  get chatActive() {
    return this.chatOpen;
  }

  // ===================================================== MULTIPLAYER
  setNetStatus(s: string) {
    const g = this.game;
    const el = document.getElementById('mpStatus');
    if (el) el.textContent = s;
    $('netInfo').textContent = g.net.online ? `👥 ${g.net.count} online · Raum ${g.net.code}` : '';
  }
  inviteLink(code: string) {
    return `${location.origin}${location.pathname}?room=${code}`;
  }
  openMultiplayer(prefill = '') {
    const g = this.game;
    const fromMenu = this.menuVisible;
    if (fromMenu) this.hideMenu(true);
    const rooms: string[] = JSON.parse(localStorage.getItem('mvrpg-rooms') || '[]');
    const colors = PLAYER_COLORS.map((c) => `<button class="clr ${c === g.playerColor ? 'on' : ''}" data-c="${c}" style="background:#${c.toString(16).padStart(6, '0')}"></button>`).join('');
    const hosting = g.net.role === 'host';
    const h = `<div class="mp">
      <div class="set"><span>Dein Name</span><input id="mpName" maxlength="20" value="${g.playerName.replace(/"/g, '')}" style="width:170px"></div>
      <div class="set" style="margin-top:6px"><span>Farbe</span><div class="clrs">${colors}</div></div>
      <div class="cols" style="margin-top:12px">
        <div class="mpbox"><div class="sec">🌍 Welt hosten (Kostenloser Server)</div>
          <div class="info">Dein Browser wird zum Server – Peer-to-Peer über WebRTC (PeerJS), ohne Kosten. Freunde treten per Code oder Link bei.</div>
          ${hosting ? `<div class="code">${g.net.code}</div><button class="mbtn" id="mpCopy">🔗 Einladungs-Link kopieren</button><div class="info" style="word-break:break-all">${this.inviteLink(g.net.code)}</div>` : `<button class="mbtn" id="mpHost">🖧 Welt hosten</button>`}
        </div>
        <div class="mpbox"><div class="sec">🚪 Server / Welt beitreten</div>
          <div class="set"><span>Raum-Code</span><input id="mpCode" maxlength="6" value="${prefill}" placeholder="ABC123" style="width:120px;text-transform:uppercase"></div>
          <button class="mbtn" id="mpJoin" style="margin-top:8px">➜ Beitreten</button>
          ${rooms.length ? `<div class="info">Zuletzt: ${rooms.map((r) => `<button class="opt" data-room="${r}">${r}</button>`).join(' ')}</div>` : ''}
        </div>
      </div>
      <div class="info" id="mpStatus">${g.net.status}</div>
      ${g.net.online ? `<button class="opt" id="mpLeave">✖ Mehrspieler verlassen</button>` : ''}
    </div>`;
    this.openWindow('👥 Mehrspieler', fromMenu ? 'mp-menu' : 'mp', h);
    const saveName = () => {
      const v = $<HTMLInputElement>('mpName').value.trim().slice(0, 20);
      if (v) { g.playerName = v; localStorage.setItem('mvrpg-name', v); $('selfName').textContent = v; }
    };
    $<HTMLInputElement>('mpName').onchange = saveName;
    $('winBody').querySelectorAll<HTMLButtonElement>('.clr').forEach((b) => (b.onclick = () => {
      g.playerColor = Number(b.dataset.c);
      localStorage.setItem('mvrpg-color', String(g.playerColor));
      this.openMultiplayer($<HTMLInputElement>('mpCode').value);
    }));
    const host = document.getElementById('mpHost');
    if (host) host.onclick = async () => {
      saveName(); sfx.unlock();
      $('mpStatus').textContent = 'Starte Server …';
      try {
        await g.hostGame();
        if (this.menuVisible || fromMenu) { this.windowOpen = null; $('window').classList.add('hidden'); this.menuVisible = false; g.play(); }
        this.openMultiplayer();
      } catch (e) { $('mpStatus').textContent = 'Konnte nicht hosten: ' + ((e as Error)?.message ?? e); }
    };
    const copy = document.getElementById('mpCopy');
    if (copy) copy.onclick = async () => {
      const link = this.inviteLink(g.net.code);
      try { await navigator.clipboard.writeText(link); this.toast('Einladungs-Link kopiert!'); }
      catch { prompt('Link kopieren:', link); }
      if (navigator.share && IS_MOBILE) navigator.share({ title: 'Brisenhafen', text: 'Spiel mit mir!', url: link }).catch(() => {});
    };
    const join = async (code: string) => {
      saveName(); sfx.unlock();
      if (!/^[A-Z0-9]{4,8}$/i.test(code)) { $('mpStatus').textContent = 'Bitte einen gültigen Raum-Code eingeben.'; return; }
      $('mpStatus').textContent = `Verbinde mit ${code.toUpperCase()} …`;
      try { await g.joinGame(code); } catch { /* status already set */ }
    };
    $('mpJoin').onclick = () => join($<HTMLInputElement>('mpCode').value);
    $('winBody').querySelectorAll<HTMLButtonElement>('[data-room]').forEach((b) => (b.onclick = () => join(b.dataset.room!)));
    const leave = document.getElementById('mpLeave');
    if (leave) leave.onclick = () => { g.leaveMultiplayer(); this.openMultiplayer(); };
  }

  // ===================================================== TOUCH
  private setupTouch() {
    const g = this.game;
    const stick = $('stick'), knob = $('stickKnob');
    let sid = -1, cx = 0, cy = 0;
    stick.addEventListener('pointerdown', (e) => {
      sid = e.pointerId;
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      stick.setPointerCapture(e.pointerId);
      move(e);
      sfx.unlock();
    });
    const move = (e: PointerEvent) => {
      if (e.pointerId !== sid) return;
      let dx = (e.clientX - cx) / 55, dy = (e.clientY - cy) / 55;
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
      g.input.touchMove = { x: dx, z: -dy, active: true };
    };
    stick.addEventListener('pointermove', move);
    const end = (e: PointerEvent) => {
      if (e.pointerId !== sid) return;
      sid = -1;
      knob.style.transform = '';
      g.input.touchMove = { x: 0, z: 0, active: false };
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);

    const look = $('lookZone');
    const ptrs = new Map<number, { x: number; y: number }>();
    look.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); look.setPointerCapture(e.pointerId); sfx.unlock(); });
    look.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      g.input.lookDX += (e.clientX - p.x) * 0.0055 * g.settings.touchSensitivity;
      g.input.lookDY += (e.clientY - p.y) * 0.0055 * g.settings.touchSensitivity;
      p.x = e.clientX; p.y = e.clientY;
    });
    const lend = (e: PointerEvent) => ptrs.delete(e.pointerId);
    look.addEventListener('pointerup', lend);
    look.addEventListener('pointercancel', lend);

    const hold = (id: string, on: (v: boolean) => void) => {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); on(true); sfx.unlock(); });
      const off = () => { el.classList.remove('on'); on(false); };
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('pointerleave', off);
    };
    hold('tAttack', (v) => { g.input.attackHeld = v; if (v) g.input.pressed.add('Mouse0'); });
    hold('tUse', (v) => { g.input.useHeld = v; if (v) g.input.pressed.add('Mouse2'); });
    hold('tJump', (v) => (g.input.touchJump = v));
    const tap = (id: string, fn: () => void) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); fn(); });
    tap('tTalk', () => g.input.pressed.add('KeyE'));
    tap('tBuild', () => g.toggleBuildMode());
    tap('tChat', () => this.openChat());
    tap('tInv', () => this.openInventory());
    tap('tQuest', () => this.openJournal());
    tap('tPause', () => this.openPause());
  }
}
