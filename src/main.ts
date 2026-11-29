import './style.css';
import * as THREE from 'three';
import { Game } from './game';
import type { Weather } from './sky';
import { STEPS } from './story';
import { makePropMaterial } from './lighting';
(window as any).__steps = STEPS;

const canvas = document.getElementById('game') as HTMLCanvasElement;

function fail(msg: string) {
  const el = document.getElementById('loadText');
  if (el) el.innerHTML = `⚠ ${msg}<br><small>Bitte einen aktuellen Browser mit WebGL2 verwenden (Chrome, Safari, Firefox, Edge).</small>`;
}

const gl = canvas.getContext('webgl2');
if (!gl) {
  fail('WebGL2 wird nicht unterstützt.');
} else {
  const game = new Game(canvas);
  game.init().catch((e) => {
    console.error(e);
    fail('Fehler beim Laden: ' + (e?.message ?? e));
  });

  // Small automation/debug API (used for the README screenshots)
  (window as unknown as Record<string, unknown>).__game = {
    game,
    start: () => game.play(),
    teleport: (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
      game.player.pos.set(x, y, z);
      game.player.yaw = yaw;
      game.player.pitch = pitch;
      game.world.update(x, z);
    },
    setTime: (t: number) => (game.sky.time = t),
    setWeather: (w: Weather) => game.sky.setWeather(w, false),
    snapWeather: () => {
      // skip the smooth weather transition
      for (let i = 0; i < 200; i++) game.sky.update(0.05, game.camera);
    },
    select: (i: number) => game.selectSlot(i),
    give: (item: string, n = 1) => game.pickup(item, n),
    step: (id?: string) => { if (id) game.step = Math.max(0, (window as any).__steps.findIndex((s: { id: string }) => s.id === id)); return game.step; },
    openDoor: (id: string) => game.openDoor(id),
    stats: () => ({ fps: game.fps, calls: game.drawCalls, tris: game.triangles, ms: game.frameMs, zones: game.world.zonesDone, meshMs: game.world.totalMs, quality: game.quality }),
    talk: (id: string) => {
      const n = game.entities.npcs.find((n) => n.id === id);
      if (n) game.ui.openDialog(n);
    },
    skipText: () => game.ui.skipType(),
    god: (v = true) => (game.godMode = v),
    pendingChunks: () => game.world.missingNear(game.player.pos.x, game.player.pos.z, 60),
    THREE,
    makePropMaterial,
  };
}
