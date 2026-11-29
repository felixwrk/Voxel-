#!/usr/bin/env node
// Downloads a freely licensed voxel texture pack from the internet and stores
// it in public/textures/<pack>/ so GitHub Pages can serve it without CORS issues.
//
// Pack: "ProgrammerArt" by deathcap – https://github.com/deathcap/ProgrammerArt
// License: CC BY 4.0 (attribution in public/textures/programmerart/CREDITS.txt)
//
// The game ALWAYS works without this pack: the built-in procedural
// "HD Micro-Voxel Pack" (32/64/128 px) is the fail-safe default.
//
// Strategy: 1) HTTPS download from raw.githubusercontent.com
//           2) fallback: shallow sparse `git clone`
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, copyFileSync, existsSync, rmSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'textures', 'programmerart');
const REPO = 'deathcap/ProgrammerArt';
const BRANCH = 'master';

// game tile name -> file in textures/blocks/
const MAP = {
  grass_top: 'grass_top.png', grass_side: 'grass_side.png', dirt: 'dirt.png', stone: 'stone.png',
  cobble: 'cobblestone.png', sand: 'sand.png', snow: 'snow.png', snow_side: 'grass_side_snowed.png',
  water: 'water_still.png', log_top: 'log_oak_top.png', log_side: 'log_oak.png', leaves: 'leaves_oak.png',
  planks: 'planks_oak.png', brick: 'brick.png', roof: 'nether_brick.png', beam: 'planks_big_oak.png',
  iron_ore: 'iron_ore.png', gold_ore: 'gold_ore.png', coal_ore: 'coal_ore.png', cactus_side: 'cactus_side.png',
  cactus_top: 'cactus_top.png', sandstone: 'sandstone_normal.png', sandstone_top: 'sandstone_top.png',
  bedrock: 'bedrock.png', floor: 'stonebrick.png', cloth: 'wool_colored_red.png', bookshelf: 'bookshelf.png',
  gravel: 'gravel.png', mossy: 'cobblestone_mossy.png', hay: 'hay_block_side.png', hay_top: 'hay_block_top.png',
  pine_leaves: 'leaves_spruce.png', plaster: 'wool_colored_white.png', crate: 'planks_spruce.png',
  dark_brick: 'stonebrick_cracked.png', snow_leaves: 'leaves_spruce.png',
};

mkdirSync(OUT, { recursive: true });
const got = {};

async function viaHttp() {
  let ok = 0;
  for (const [tile, file] of Object.entries(MAP)) {
    const url = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/textures/blocks/${file}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(String(res.status));
      writeFileSync(join(OUT, `${tile}.png`), Buffer.from(await res.arrayBuffer()));
      got[tile] = file;
      ok++;
    } catch {
      /* ignore single file */
    }
  }
  for (const f of ['CREDITS', 'LICENSE']) {
    try {
      const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${f}`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) writeFileSync(join(OUT, `${f}.txt`), await res.text());
    } catch { /* optional */ }
  }
  return ok;
}

function viaGit() {
  const tmp = mkdtempSync(join(tmpdir(), 'pa-'));
  try {
    execFileSync('git', ['clone', '-q', '--depth', '1', `https://github.com/${REPO}`, tmp], { stdio: 'inherit' });
    let ok = 0;
    for (const [tile, file] of Object.entries(MAP)) {
      const src = join(tmp, 'textures', 'blocks', file);
      if (existsSync(src)) {
        copyFileSync(src, join(OUT, `${tile}.png`));
        got[tile] = file;
        ok++;
      }
    }
    for (const f of ['CREDITS', 'LICENSE']) if (existsSync(join(tmp, f))) copyFileSync(join(tmp, f), join(OUT, `${f}.txt`));
    return ok;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

let count = 0;
try { count = await viaHttp(); } catch { count = 0; }
if (count < 10) {
  console.log('[fetch-textures] HTTP download incomplete, trying git clone …');
  try { count = viaGit(); } catch (e) { console.warn('[fetch-textures] git fallback failed:', e.message); }
}

writeFileSync(
  join(OUT, 'manifest.json'),
  JSON.stringify({ name: 'ProgrammerArt', author: 'deathcap', license: 'CC BY 4.0', source: `https://github.com/${REPO}`, size: 16, tiles: got }, null, 2),
);
console.log(`[fetch-textures] ${Object.keys(got).length} textures stored in public/textures/programmerart/`);
if (!Object.keys(got).length) console.log('[fetch-textures] No internet textures – the procedural HD Micro-Voxel pack will be used.');
