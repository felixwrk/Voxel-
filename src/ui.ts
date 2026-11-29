import * as THREE from 'three';
import type { Game } from './game';
import { ITEMS, itemModelId } from './items';
import { getModelGeometry } from './models';
import { makeModelMaterial } from './lighting';
import { Npc } from './entities';
import { buildHumanoid, NPC_SPECS, Humanoid, CH_SCALE, playerSpec, PLAYER_COLORS } from './characters';
import { setHeldItem, animateHumanoid } from './avatars';
import { sfx } from './audio';
import { IS_MOBILE, Settings } from './settings';
import { WEATHER_NAMES } from './sky';
import { STEPS } from './story';
import { SLOTS } from './game';
import { WX0, WZ0 } from './worlddef';

const _p = new THREE.Vector3(), _q = new THREE.Vector3();
const _l: [number, number] = [0, 0];
const SLOT_ICON: Record<string, string> = { sword: 'sword', pistol: 'pistol', potion: 'potion' };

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
  menuVisible = false;
  private bigMap = false;
  private bossLag = 1;
  private areaT = 0;
  private bannerT = 0;
  private lastObj = '';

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
    $('winClose').onclick = () => this.closeWindow();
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

  private renderHotbar() {
    const g = this.game;
    const hb = $('hotbar');
    hb.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const id = SLOTS[i];
      const has = id === 'sword' || (id === 'pistol' && g.bag.pistol) || (id === 'potion' && g.bag.potions > 0);
      const d = document.createElement('div');
      d.className = 'slot' + (i === g.slot ? ' sel' : '') + (has ? '' : ' off');
      d.innerHTML = `<span class="k">${i + 1}</span>`;
      if (has || id === 'potion') d.innerHTML += `<img src="${this.icon(SLOT_ICON[id])}">`;
      if (id === 'potion') d.innerHTML += `<span class="n">${g.bag.potions}</span>`;
      if (id === 'pistol' && has) d.innerHTML += `<span class="ammo ${g.reloading ? 'rl' : ''}">${g.reloading ? '↻' : g.bag.mag + '/7'} · ${g.bag.ammo}</span>`;
      d.onpointerdown = (e) => { e.stopPropagation(); if (id === 'potion' && g.slot === 2) g.drinkPotion(); else g.selectSlot(i); };
      hb.appendChild(d);
    }
    $('coins').textContent = `⛁ ${g.bag.coins}${g.bag.keys.length ? '   🗝 ' + g.bag.keys.map((k) => ITEMS[k].name).join(', ') : ''}`;
    this.hotbarDirty = false;
  }

  updateHud(dt: number) {
    const g = this.game;
    const p = g.player;
    if (this.hotbarDirty || (g.reloading && Math.random() < 0.1)) this.renderHotbar();
    if (g.slot !== this.lastSel) {
      this.lastSel = g.slot;
      const it = g.slotItem();
      $('itemLabel').textContent = it ? ITEMS[it].name : '';
      $('itemLabel').style.opacity = '1';
      this.labelT = 2.5;
      this.markHotbar();
    }
    this.labelT -= dt;
    if (this.labelT < 0) $('itemLabel').style.opacity = '0';
    $('hpFill').style.transform = `scaleX(${p.hp / p.maxHp})`;
    $('hpText').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    $('stFill').style.transform = `scaleX(${p.stamina / 100})`;
    // quest goal
    const st = STEPS[g.step];
    const key = st.id;
    if (key !== this.lastObj) { this.lastObj = key; $('objTitle').textContent = st.title; $('objHint').textContent = st.hint; }
    this.renderSelf(dt);
    $('netInfo').textContent = g.net.online ? `👥 ${g.net.count} online · Raum ${g.net.code}` : '';
    $('fps').textContent = g.settings.showFps ? `${Math.round(g.fps)} FPS · ${g.frameMs.toFixed(1)} ms CPU\n${g.drawCalls} Draw Calls · ${(g.triangles / 1000).toFixed(0)}k Dreiecke · Q${g.quality}` : '';
    $('clock').textContent = `${g.sky.clock()} · ${g.area?.under ? 'Unterirdisch' : WEATHER_NAMES[g.sky.weather]}`;
    $('mapArea').textContent = g.area?.name ?? '';
    $('underwater').style.display = p.headInWater ? 'block' : 'none';
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.1; this.drawMinimap(); }
    this.updateMarker();
    // boss bar
    const b = g.entities.boss;
    if (b && !$('bossBar').classList.contains('hidden')) {
      const f = b.hp / b.maxHp;
      this.bossLag += (f - this.bossLag) * Math.min(1, dt * 2.5);
      if (this.bossLag < f) this.bossLag = f;
      $('bossFill').style.transform = `scaleX(${f})`;
      $('bossLag').style.transform = `scaleX(${this.bossLag})`;
      $('bossBar').classList.toggle('p2', b.phase2);
      $('bossBar').classList.toggle('ex', b.state === 'exhausted');
    }
    this.areaT -= dt;
    if (this.areaT < 0 && $('areaTitle').classList.contains('on')) $('areaTitle').classList.remove('on');
    this.bannerT -= dt;
    if (this.bannerT < 0 && $('banner').classList.contains('on')) $('banner').classList.remove('on');
    // floats
    const cam = g.camera;
    for (const f of this.floats) {
      f.t += dt;
      f.pos.y += dt * 0.8;
      const v = _p.copy(f.pos).project(cam);
      f.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
      f.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
      f.el.style.opacity = String(Math.max(0, 1 - f.t / 0.9));
      f.el.style.display = v.z > 1 ? 'none' : 'block';
      if (f.t > 0.9) f.el.remove();
    }
    if (this.floats.some((f) => f.t > 0.9)) this.floats = this.floats.filter((f) => f.t <= 0.9);
    if (this.dialogNpc) this.updateDialog(dt);
  }

  /** on-screen quest marker (diamond + distance) */
  private updateMarker() {
    const g = this.game;
    const el = $('marker');
    const t = g.questTarget(_q);
    if (!t || this.dialogNpc) { el.style.display = 'none'; return; }
    const d = t.distanceTo(g.player.pos);
    if (d < 4) { el.style.display = 'none'; return; }
    _p.copy(t); _p.y += 2.4;
    _p.project(g.camera);
    if (_p.z > 1 || Math.abs(_p.x) > 1.1 || Math.abs(_p.y) > 1.1) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.style.left = `${(_p.x * 0.5 + 0.5) * innerWidth}px`;
    el.style.top = `${(-_p.y * 0.5 + 0.5) * innerHeight}px`;
    $('markerD').textContent = `${Math.round(d)} m`;
  }

  toggleBigMap() {
    this.bigMap = !this.bigMap;
    $('mapWrap').classList.toggle('big', this.bigMap);
    const c = $<HTMLCanvasElement>('minimap');
    c.width = c.height = this.bigMap ? 640 : 180;
    this.mapT = 0;
  }

  private drawMinimap() {
    const g = this.game;
    const w = g.world;
    const p = g.player.pos;
    const cv = $<HTMLCanvasElement>('minimap');
    const S = cv.width, C = S / 2;
    const ctx = cv.getContext('2d')!;
    const scale = this.bigMap ? 2.2 : 2.6; // px per metre
    const yaw = g.player.yaw;
    const under = !!g.area?.under;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    if (this.bigMap) ctx.rect(0, 0, S, S); else ctx.arc(C, C, C - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = under ? '#0c0b10' : '#1a1612';
    ctx.fillRect(0, 0, S, S);
    ctx.translate(C, C);
    ctx.rotate(yaw);           // view direction points up
    ctx.scale(scale, scale);
    ctx.translate(-p.x, -p.z);
    ctx.imageSmoothingEnabled = false;
    if (!under) ctx.drawImage(w.mapCanvas, WX0, WZ0);
    else {
      // dungeon floor plan of the current level
      for (const r of w.def.rooms) {
        const same = Math.abs(r.y - p.y) < 5;
        ctx.fillStyle = same ? '#6a6070' : '#2a2630';
        ctx.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
      }
      ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 0.6;
      for (const d of w.def.doors) if (Math.abs(d.y - p.y) < 5 && !g.openedDoors.has(d.id)) { ctx.beginPath(); ctx.moveTo(d.x, d.z - d.w / 2); ctx.lineTo(d.x, d.z + d.w / 2); ctx.stroke(); }
    }
    const dot = (x: number, z: number, color: string, r: number) => {
      ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1 / scale;
      ctx.beginPath(); ctx.arc(x, z, r / scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    for (const n of g.entities.npcs) if (Math.abs(n.pos.y - p.y) < 6) dot(n.pos.x, n.pos.z, '#ffd23a', 3);
    for (const e of g.entities.enemies) if (!e.dead && Math.abs(e.pos.y - p.y) < 5 && e.pos.distanceTo(p) < 50) dot(e.pos.x, e.pos.z, e.kind === 'skeleton' ? '#e8e0c8' : '#c04aff', 2.6);
    for (const c of g.entities.chests) if (!c.opened && Math.abs(c.y - p.y) < 5) dot(c.x, c.z, '#ffb03a', 2.4);
    const b = g.entities.boss;
    if (b && b.state !== 'dead' && Math.abs(b.pos.y - p.y) < 6) dot(b.pos.x, b.pos.z, '#ff3a2a', 5);
    for (const a of g.avatars.values()) dot(a.body.group.position.x, a.body.group.position.z, '#4ae0ff', 3.5);
    ctx.restore();
    // quest marker (clamped to the edge)
    const t = g.questTarget(_q);
    if (t) {
      const dx = t.x - p.x, dz = t.z - p.z;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      let sx = (dx * c - dz * s) * scale, sy = (dx * s + dz * c) * scale;
      const len = Math.hypot(sx, sy), max = C - 9;
      if (len > max) { sx *= max / len; sy *= max / len; }
      ctx.fillStyle = '#ff4a3a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(C + sx, C + sy - 7); ctx.lineTo(C + sx + 6, C + sy); ctx.lineTo(C + sx, C + sy + 7); ctx.lineTo(C + sx - 6, C + sy); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // north marker
    ctx.fillStyle = '#ff6a5a'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', C + Math.sin(yaw) * (C - 10), C - Math.cos(yaw) * (C - 10));
    // player arrow
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(C, C - 7); ctx.lineTo(C + 5, C + 6); ctx.lineTo(C, C + 3); ctx.lineTo(C - 5, C + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  setPrompt(text: string | null) {
    const el = $('prompt');
    if (!text) { if (el.style.display !== 'none') { el.style.display = 'none'; $('tTalk').classList.add('hidden'); } return; }
    const html = IS_MOBILE ? `Tippe 💬 ${text}` : `<kbd>E</kbd>${text}`;
    if (el.innerHTML !== html) el.innerHTML = html;
    el.style.display = 'block';
    $('tTalk').classList.remove('hidden');
  }
  setCrosshair(kind: '' | 'enemy' | 'npc') {
    const c = $('crosshair');
    if (c.dataset.k !== kind) { c.className = kind; c.dataset.k = kind; }
  }
  hitMarker() {
    const h = $('hitmark');
    h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
  }
  showBossBar(v: boolean) { $('bossBar').classList.toggle('hidden', !v); this.bossLag = 1; }
  showAreaTitle(name: string, cls = '') {
    const el = $('areaTitle');
    el.className = cls;
    el.innerHTML = `${name}${cls === 'boss' ? '<small>– BOSS –</small>' : ''}`;
    void el.offsetWidth;
    el.classList.add('on');
    this.areaT = 3;
  }
  showItemBanner(item: string) {
    const d = ITEMS[item];
    const el = $('banner');
    el.innerHTML = `<img src="${this.icon(item)}"><div><div class="t">${d.name}</div><div class="d">${d.desc ?? ''}</div></div>`;
    el.classList.add('on');
    this.bannerT = 3.2;
  }
  flashObjective() { const o = $('objective'); o.classList.remove('flash'); void o.offsetWidth; o.classList.add('flash'); }
  fade() { const f = $('fade'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 60); }
  showDeath(v: boolean) { $('death').classList.toggle('hidden', !v); }
  showVictory(st: { time: number; kills: number; coins: number }) {
    const m = Math.floor(st.time / 60), s = Math.floor(st.time % 60);
    this.openWindow('Sieg!', 'victory', `<div class="victory"><div class="vt">⚔ Der Wächter der Tiefe ist besiegt ⚔</div>
      <div class="info" style="font-size:15px">Das Licht kehrt in die Laternen von Brisenhafen zurück. Ein Portal öffnet sich in der Arena.</div>
      <div class="stats"><div>Spielzeit<b>${m}:${String(s).padStart(2, '0')}</b></div><div>Besiegte Monster<b>${st.kills}</b></div><div>Belohnung<b>⛁ ${st.coins}</b></div></div>
      <div class="info">+2 Heiltränke · Titel: <b style="color:#ffd27a">Held von Brisenhafen</b></div>
      <div class="info">Nächstes Ziel: Kehre durch das Portal zu Marla zurück.</div>
      <button class="mbtn" id="vOk" style="margin-top:12px">Weiter</button></div>`);
    $('vOk').onclick = () => this.closeWindow();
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
    this.prChar.material.uniforms!.uGamma.value = 1;
    this.prChar.material.uniforms!.uLocalLight.value.set(0.9, 0.5);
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
    const opts: DlgOpt[] = [];
    const story = g.storyFor(npc);
    if (story && !prefix) {
      const lbl = story.action === 'give_pistol' ? '✔ Pistole annehmen' : story.action === 'give_potions' ? '✔ Tränke annehmen' : story.action === 'advance' ? '✔ Verstanden' : '👍 Gern';
      opts.push({ label: lbl, cls: 'quest', fn: () => { g.storyAction(story); this.mainDialog(story.action === 'give_pistol' ? 'Pass gut auf dich auf da draußen.' : 'Viel Glück, Abenteurer!'); } });
      this.say(story.text, opts);
      return;
    }
    if (info.shop) opts.push({ label: '🛒 Handeln', fn: () => { this.closeDialog(); this.openShop(); } });
    opts.push({ label: '❓ Erzähl mir mehr', fn: () => this.mainDialogAbout() });
    opts.push({ label: '👋 Tschüss', fn: () => this.closeDialog() });
    const text = prefix ?? info.greet[Math.floor(Math.random() * info.greet.length)];
    this.say(text, opts);
  }
  private mainDialogAbout() {
    const info = this.dialogNpc!.info;
    this.say(info.about, [{ label: '↩ Zurück', fn: () => this.mainDialog('Noch etwas?') }, { label: '👋 Tschüss', fn: () => this.closeDialog() }]);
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
    const buy = ['potion', 'ammo'].map((id) => ITEMS[id]);
    const render = () => {
      let h = `<div class="info">Deine Münzen: <b style="color:#ffd23a">⛁ ${g.bag.coins}</b> · Heiltränke: ${g.bag.potions} · Munition: ${g.bag.ammo}</div><div class="sec">Kaufen</div>`;
      for (const d of buy) h += `<div class="row"><img src="${this.icon(d.id)}"><span class="nm">${d.name}${d.id === 'ammo' ? ' ×10' : ''}</span><span class="pr">⛁ ${d.price}</span><button class="opt" data-buy="${d.id}">Kaufen</button></div>`;
      $('winBody').innerHTML = h;
      $('winBody').querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => (b.onclick = () => { g.buy(b.dataset.buy!); render(); }));
    };
    this.openWindow('Gustavs Handelskontor', 'shop', '');
    render();
  }

  openJournal(fromMenu = false) {
    const g = this.game;
    const render = (tab: 'q' | 'c') => {
      let h = `<div style="display:flex;gap:6px;margin-bottom:8px"><button class="opt ${tab === 'q' ? 'quest' : ''}" data-tab="q">📜 Hauptquest</button><button class="opt ${tab === 'c' ? 'quest' : ''}" data-tab="c">🎮 Steuerung</button></div>`;
      if (tab === 'q') {
        h += `<div class="info" style="font-size:14px">„Der Wächter der Tiefe“ – Seit Tagen bebt der Boden unter Brisenhafen und die Laternen verlieren ihr Licht.</div>`;
        STEPS.forEach((s, i) => {
          if (i > g.step) return;
          const done = i < g.step;
          h += `<div class="q ${done ? 'done' : 'tracked'}"><div class="t">${done ? '✔ ' : '➤ '}${s.title}</div><div class="p">${done ? 'Erledigt' : s.hint}</div></div>`;
        });
        h += `<div class="info">Schlüssel: ${g.bag.keys.length ? g.bag.keys.map((k) => ITEMS[k].name).join(', ') : '—'} · Monster besiegt: ${g.kills}</div>`;
        if (!fromMenu) h += `<button class="opt" id="jMap">🗺 Große Karte [M]</button>`;
      } else {
        h += `<div class="cols"><div><div class="sec">PC</div><table class="keys">
          <tr><td>W A S D</td><td>Laufen</td></tr><tr><td>Maus</td><td>Umsehen</td></tr><tr><td>Shift</td><td>Sprinten (Ausdauer)</td></tr><tr><td>Leertaste</td><td>Springen / Schwimmen</td></tr>
          <tr><td>Q / Strg</td><td>Ausweichrolle (unverwundbar)</td></tr><tr><td>Linksklick</td><td>Schwert-Kombo (3 Schläge) / Schießen</td></tr><tr><td>Rechtsklick / F halten</td><td>Blocken (Schwert)</td></tr><tr><td>R</td><td>Nachladen</td></tr>
          <tr><td>H</td><td>Heiltrank trinken</td></tr><tr><td>E</td><td>Sprechen / Truhe / Tor</td></tr><tr><td>1–3 / Mausrad</td><td>Schwert · Pistole · Trank</td></tr><tr><td>M</td><td>Große Karte</td></tr><tr><td>J / Tab</td><td>Quest-Tagebuch</td></tr><tr><td>T</td><td>Chat</td></tr><tr><td>Esc</td><td>Pause</td></tr></table></div>
          <div><div class="sec">Smartphone</div><table class="keys">
          <tr><td>Stick links</td><td>Laufen (ganz nach vorn = Sprint)</td></tr><tr><td>Rechts wischen</td><td>Umsehen</td></tr><tr><td>⚔</td><td>Angreifen / Schießen (halten = Dauerfeuer)</td></tr><tr><td>⤳ / ⤒</td><td>Ausweichen / Springen</td></tr>
          <tr><td>🛡</td><td>Blocken (halten)</td></tr><tr><td>🧪 / ↻</td><td>Heiltrank / Nachladen</td></tr><tr><td>💬</td><td>Sprechen · Truhe · Tor</td></tr><tr><td>Hotbar</td><td>Antippen zum Wechseln</td></tr></table></div></div>
          <div class="info">Kampf-Tipp: Gegner leuchten rot auf, kurz bevor sie zuschlagen – dann blocken oder ausweichen. Der Wächter ist nach seinem Sprungangriff erschöpft: Sein Kern glüht, und er nimmt doppelten Schaden.</div>`;
      }
      $('winBody').innerHTML = h;
      $('winBody').querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => render(b.dataset.tab as 'q')));
      const jm = document.getElementById('jMap');
      if (jm) jm.onclick = () => { this.closeWindow(); this.toggleBigMap(); };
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
      <span>Texturpaket</span>${sel('texPack', [['hd', 'HD Micro-Voxel Pack (prozedural)'], ['internet', 'Internet-Pack (ProgrammerArt, CC BY)']])}
      <span>Texturauflösung</span>${sel('texRes', [[32, '32 px'], [64, '64 px'], [128, '128 px']])}
      <span>Grafikqualität</span>${sel('quality', [[0, 'Niedrig (keine Schatten)'], [1, 'Mittel (Schatten 1024)'], [2, 'Hoch (Schatten 2048, 96 m)'], [3, 'Ultra (128 m Sichtweite)']])}
      <span>Automatische Qualität (FPS-Anpassung)</span>${chk('autoQuality')}
      <span>Sonnenstrahlen / God Rays</span>${sel('godRays', [[0, 'Aus'], [1, 'Mittel'], [2, 'Hoch']])}
      <span>Laternen-Lichtqualität</span>${sel('lanternQuality', [[0, 'Einfach'], [1, 'Hoch (Flackern + Glow)']])}
      <span>Wetter-Modus</span>${sel('weatherMode', [['auto', 'Automatischer Zyklus'], ['clear', 'Klar'], ['cloudy', 'Bewölkt'], ['fog', 'Neblig'], ['rain', 'Regen'], ['storm', 'Gewitter'], ['snow', 'Schnee']])}
      <span>Sichtfeld (FOV): <b id="fovv">${s.fov}</b></span>${rng('fov', 55, 100, 1)}
      <span>Maus-Empfindlichkeit</span>${rng('sensitivity', 0.2, 3, 0.1)}
      <span>Touch-Empfindlichkeit</span>${rng('touchSensitivity', 0.2, 3, 0.1)}
      <span>Lautstärke</span>${rng('volume', 0, 1, 0.05)}
      <span>Head-Bobbing</span>${chk('headBob')}
      <span>Automatisch hochsteigen</span>${chk('autoStep')}
      <span>FPS / Draw Calls anzeigen</span>${chk('showFps')}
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
        if (k === 'fov') $('fovv').textContent = String(v);
        g.applySettings(k);
      };
    });
  }

  openPause() {
    const h = `<div id="menuBtns">
      <button class="mbtn" data-a="resume">▶ Fortsetzen</button>
      <button class="mbtn" data-a="map">🗺 Karte</button>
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
      if (a === 'map') { this.closeWindow(); this.toggleBigMap(); }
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
      ['✦ Neues Abenteuer', () => this.seedDialog()],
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
    this.openWindow('Neues Abenteuer', 'seed', `<div class="info" style="font-size:15px">Ein neues Spiel setzt Hauptquest, Schlüssel, Truhen und Inventar zurück.</div>
      <button class="mbtn" id="seedGo" style="margin-top:12px">✦ Neues Abenteuer beginnen</button>`);
    $('seedGo').onclick = () => this.game.newGame();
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
      this.self.material.uniforms!.uGamma.value = 1;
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
    setHeldItem(h, g.slotItem());
    const swinging = g.vm.anim === 'swing' || g.vm.anim === 'swing2' || g.vm.anim === 'swing3' || g.vm.anim === 'shoot' ? 1 - Math.min(1, (performance.now() % 400) / 400) : 0;
    animateHumanoid(h, this.selfT, this.selfWalk, speed, swinging, p.pitch);
    h.group.rotation.y = 0.35 + Math.sin(this.selfT * 0.5) * 0.12;
    h.head.rotation.y = Math.sin(this.selfT * 0.7) * 0.25;
    // damage / healing reaction
    if (p.hp < this.lastHp - 0.5) { this.hitT = 0.45; $('selfFrame').className = 'hurt'; }
    else if (p.hp > this.lastHp + 0.5) { this.healT = 0.6; $('selfFrame').className = 'heal'; }
    this.lastHp = p.hp;
    this.hitT = Math.max(0, this.hitT - dt);
    this.healT = Math.max(0, this.healT - dt);
    const m = h.material.uniforms!;
    if (this.hitT > 0) { m.uHit.value = this.hitT * 1.4; m.uHitColor.value.setRGB(1.6, 0.35, 0.3); h.group.position.x = Math.sin(this.selfT * 60) * 0.03; }
    else if (this.healT > 0) { m.uHit.value = this.healT * 0.8; m.uHitColor.value.setRGB(0.5, 1.6, 0.6); h.group.position.x = 0; }
    else { m.uHit.value = 0; h.group.position.x = 0; if ($('selfFrame').className) $('selfFrame').className = ''; }
    const [sky, bl] = g.world.lightAt(p.pos.x, p.pos.y, p.pos.z, _l);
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
    hold('tBlock', (v) => { g.input.useHeld = v; if (v && g.slot !== 0) g.selectSlot(0); });
    hold('tJump', (v) => (g.input.touchJump = v));
    const tap = (id: string, fn: () => void) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); fn(); });
    tap('tTalk', () => g.input.pressed.add('KeyE'));
    tap('tDodge', () => g.input.pressed.add('Dodge'));
    tap('tPotion', () => g.drinkPotion());
    tap('tReload', () => { if (g.slot !== 1) g.selectSlot(1); else g.input.pressed.add('KeyR'); });
    tap('tChat', () => this.openChat());
    tap('tQuest', () => this.openJournal());
    tap('tPause', () => this.openPause());
  }
}
