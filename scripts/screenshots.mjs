#!/usr/bin/env node
// Creates the in-game screenshots in docs/screenshots/ with Playwright (headless Chrome).
// Usage: npm run build && npx vite preview --port 4173 &  then
//        BASE_URL=http://localhost:4173/Voxel-/ node scripts/screenshots.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'screenshots');
const BASE = process.env.BASE_URL ?? 'http://localhost:4173/Voxel-/';
const sep = BASE.includes('?') ? '&' : '?';
const ONLY = process.env.ONLY ?? '';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});

async function open(viewport, mobile = false, query = '', ctxIn = null) {
  const ctx = ctxIn ?? (await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.addInitScript(() => localStorage.setItem('mvrpg-intro', '1'));
  await page.goto(BASE + (query ? sep + query : ''));
  await page.waitForFunction(() => window.__game?.game?.state === 'menu', null, { timeout: 180000 });
  if (query.includes('menu')) return { ctx, page };
  await page.evaluate(() => { window.__game.start(); window.__game.god(true); });
  return { ctx, page };
}
const settle = (page, ms = 3500) => page.waitForTimeout(ms);

const shots = {
  async '01-interior-and-shopkeeper'() {
    const { ctx, page } = await open({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const g = window.__game;
      g.setTime(0.66); g.setWeather('clear'); g.snapWeather();
      g.teleport(16.6, 27, -8.4, 0.62, -0.06);
      g.select(1);
    });
    await settle(page);
    await page.screenshot({ path: join(OUT, '01-interior-and-shopkeeper.png') });
    await ctx.close();
  },
  async '02-town-and-quests'() {
    const { ctx, page } = await open({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const g = window.__game;
      g.setTime(0.42); g.setWeather('clear'); g.snapWeather();
      g.teleport(10.2, 27, 0.6, Math.PI + 0.45, 0.02);
      g.select(0);
    });
    await settle(page, 2500);
    await page.evaluate(() => { window.__game.talk('bruno'); });
    await settle(page, 600);
    await page.evaluate(() => document.querySelector('#dlgOpts .opt.quest')?.click());
    await settle(page, 400);
    await page.evaluate(() => window.__game.skipText());
    await settle(page, 1800);
    await page.screenshot({ path: join(OUT, '02-town-and-quests.png') });
    await ctx.close();
  },
  async '03-weather-and-sunbeams'() {
    const { ctx, page } = await open({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const g = window.__game;
      g.setTime(0.67); g.setWeather('clear'); g.snapWeather(); g.setTime(0.67);
      g.teleport(-34, 27, 25.8, 1.31, 0.42);
      g.select(3);
    });
    await settle(page);
    await page.screenshot({ path: join(OUT, '03-weather-and-sunbeams.png') });
    await ctx.close();
  },
  async '05-sunbeams-through-window'() {
    const { ctx, page } = await open({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const g = window.__game;
      g.setTime(0.732); g.setWeather('clear'); g.snapWeather(); g.setTime(0.732);
      g.teleport(-12.5, 27, -12.5, 1.75, 0.06);
      g.select(0);
    });
    await settle(page);
    await page.screenshot({ path: join(OUT, '05-sunbeams-through-window.png') });
    await ctx.close();
  },
  async '04-mobile-view'() {
    const { ctx, page } = await open({ width: 390, height: 844 }, true);
    await page.evaluate(() => {
      const g = window.__game;
      g.setTime(0.45); g.setWeather('rain'); g.snapWeather();
      g.teleport(-2.5, 27, -1.5, -0.6, -0.05);
      g.select(1);
    });
    await settle(page);
    await page.screenshot({ path: join(OUT, '04-mobile-view.png') });
    await ctx.close();
  },
  // Multiplayer screenshots use the local transport (?net=local) – same sync code as PeerJS
  async '06-desktop-miniwelt-multiplayer'() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const { page: A } = await open(null, false, 'net=local&menu', ctx);
    const code = await A.evaluate(async () => { const g = window.__game.game; g.playerName = 'Felix'; g.playerColor = 0x2f6aa8; const c = await g.hostGame(); g.play(); window.__game.god(true); return c; });
    const { page: Bp } = await open(null, false, 'net=local&menu&room=' + code, ctx);
    await Bp.evaluate(async (c) => { const g = window.__game.game; g.playerName = 'Lena'; g.playerColor = 0xa83a32; await g.joinGame(c); }, code);
    await Bp.waitForFunction(() => window.__game.game.state === 'play', null, { timeout: 30000 });
    // 1) host Felix walks to the meadow (active tab → sends his state)
    await A.bringToFront();
    await A.evaluate(() => { const G = window.__game; G.setTime(0.4); G.setWeather('clear'); G.snapWeather(); G.setTime(0.4); G.teleport(-40.6, 60, 154.5, 3.0 + Math.PI + 0.25, 0); G.select(0); window.__game.game.actFlag = 1; });
    await A.waitForTimeout(4500);
    const ap = await A.evaluate(() => window.__game.game.player.pos.toArray());
    // 2) Lena looks at Felix – screenshot from her view
    await Bp.bringToFront();
    await Bp.evaluate((p) => { const G = window.__game; G.god(true); G.setTime(0.4); G.setWeather('clear'); G.snapWeather(); G.setTime(0.4); G.teleport(p[0] + 0.6, p[1] + 0.2, p[2] - 4.2, 3.0 - 0.12, -0.08); G.select(3); }, ap);
    await Bp.waitForTimeout(3500);
    await A.evaluate(() => window.__game.game.sendChat('Lena, schau dir die Mini-Voxel-Küste an! ⛏'));
    await Bp.evaluate(() => window.__game.game.sendChat('Wow, wie im Referenzbild 😄'));
    await Bp.waitForTimeout(1500);
    await Bp.evaluate(() => { const ui = window.__game.game.ui; if (ui.windowOpen) ui.closeWindow(); });
    await Bp.waitForTimeout(400);
    await Bp.screenshot({ path: join(OUT, '06-desktop-miniwelt-multiplayer.png') });
    await ctx.close();
  },
  async '07-mobile-ui'() {
    const { ctx, page } = await open({ width: 390, height: 844 }, true);
    await page.evaluate(() => {
      const G = window.__game;
      G.setTime(0.43); G.setWeather('clear'); G.snapWeather(); G.setTime(0.43);
      G.teleport(-40, 60, 150, 3.0, -0.12);
      G.select(0);
    });
    await settle(page);
    await page.evaluate(() => { const ui = window.__game.game.ui; ui.chatSystem('👋 Lena ist beigetreten'); ui.chatMessage('Lena', 'Treffen wir uns am Hafen?'); });
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, '07-mobile-ui.png') });
    await ctx.close();
  },
  async '08-menu-multiplayer'() {
    const { ctx, page } = await open({ width: 1280, height: 720 }, false, 'net=local&menu');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(OUT, '08-menu.png') });
    await page.evaluate(async () => { const g = window.__game.game; g.playerName = 'Felix'; await g.hostGame(); g.ui.hideMenu(); g.ui.menuVisible = true; g.ui.openMultiplayer(); });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, '08-menu-multiplayer.png') });
    await ctx.close();
  },
};

for (const [name, fn] of Object.entries(shots)) {
  if (ONLY && !name.startsWith(ONLY)) continue;
  console.log('📸', name);
  await fn();
}
await browser.close();
console.log('Screenshots saved to docs/screenshots/');
