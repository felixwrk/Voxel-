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
const ONLY = process.env.ONLY ?? '';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function open(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.addInitScript(() => localStorage.setItem('mvrpg-intro', '1'));
  await page.goto(BASE);
  await page.waitForFunction(() => window.__game?.game?.state === 'menu', null, { timeout: 180000 });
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
};

for (const [name, fn] of Object.entries(shots)) {
  if (ONLY && !name.startsWith(ONLY)) continue;
  console.log('📸', name);
  await fn();
}
await browser.close();
console.log('Screenshots saved to docs/screenshots/');
