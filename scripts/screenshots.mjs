// Playwright screenshots for the README (v3). Usage: node scripts/screenshots.mjs [url] [outDir]
import { chromium } from 'playwright';
const URL = process.argv[2] || 'http://localhost:8765/index.html';
const OUT = process.argv[3] || 'docs/screenshots';
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
const b = await chromium.launch({ channel: 'chrome', args });

async function open(ctxOpts) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(URL);
  await p.waitForFunction(() => window.__game?.game?.state === 'menu', null, { timeout: 300000 });
  return p;
}
const look = (p, x, y, z, tx, tz, pitch = 0) => p.evaluate(([x, y, z, tx, tz, pitch]) => window.__game.teleport(x, y, z, Math.atan2(-(tx - x), -(tz - z)), pitch), [x, y, z, tx, tz, pitch]);
const clean = (p) => p.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); document.getElementById('areaTitle').classList.remove('on'); document.getElementById('banner').classList.remove('on'); });

const p = await open({ viewport: { width: 1280, height: 720 } });
await p.screenshot({ path: `${OUT}/v3-00-menu.png` });
await p.evaluate(() => { localStorage.setItem('mvrpg-intro3', '1'); const g = window.__game.game; g.settings.autoQuality = false; window.__game.start(); window.__game.god(true); window.__game.setTime(0.36); });
const lm = await p.evaluate(() => window.__game.game.world.def.landmarks);
const shots = [
  ['v3-01-town', [lm.plaza[0] + 4, 8, lm.plaza[2] + 12, lm.plaza[0] - 4, lm.plaza[2] - 6, 0.06], 'talk_marla'],
  ['v3-02-path-bridge', [-70, 9, 3, -92, 0, -0.03], 'to_ruins'],
  ['v3-03-forest', [-128, 10, 2, -150, 0, 0.05], 'to_ruins'],
  ['v3-04-ruins', [lm.ruins[0] + 16, lm.ruins[1] + 1, 4, lm.ruins[0], 0, -0.05], 'find_key'],
  ['v3-05-catacombs', [lm.gateA[0] + 4, lm.gateA[1], 0.5, lm.gateA[0] + 14, 0, -0.05], 'crystal_key'],
  ['v3-06-crystal-vault', [lm.vault[0] - 8, lm.vault[1], 0.5, lm.vault[0] + 4, -2, 0], 'find_seal'],
];
for (const [name, pos, step] of shots) {
  await p.evaluate((s) => { window.__game.step(s); for (const id of ['gate_a', 'gate_b', 'gate_c']) window.__game.openDoor(id); }, step);
  await look(p, ...pos);
  await p.waitForTimeout(4500);
  await clean(p);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log(name);
}
await p.evaluate(() => window.__game.step('boss'));
await look(p, lm.arena[0] - 4, lm.arena[1], 0.5, lm.arena[0] + 6, 0, 0.14);
await p.waitForTimeout(9000);
await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await p.screenshot({ path: `${OUT}/v3-07-boss.png` });
console.log('boss');
// mobile
const m = await open({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await m.evaluate(() => { localStorage.setItem('mvrpg-intro3', '1'); window.__game.game.settings.autoQuality = false; window.__game.start(); window.__game.step('to_ruins'); window.__game.game.bag.pistol = true; window.__game.game.bag.ammo = 14; window.__game.game.ui.markHotbar(); });
await look(m, -66, 9, 2, -90, 0, -0.03);
await m.waitForTimeout(5000);
await clean(m);
await m.screenshot({ path: `${OUT}/v3-08-mobile.png` });
console.log('mobile');
await b.close();
