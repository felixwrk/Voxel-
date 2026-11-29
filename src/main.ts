import './style.css';
import * as THREE from 'three';
import { Game } from './game';
import type { Weather } from './sky';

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
      game.world.preload(x, z, 2);
    },
    setTime: (t: number) => (game.sky.time = t),
    setWeather: (w: Weather) => game.sky.setWeather(w, false),
    snapWeather: () => {
      // skip the smooth weather transition
      for (let i = 0; i < 200; i++) game.sky.update(0.05, game.camera);
    },
    select: (i: number) => game.selectSlot(i),
    talk: (id: string) => {
      const n = game.entities.npcs.find((n) => n.id === id);
      if (n) game.ui.openDialog(n);
    },
    skipText: () => game.ui.skipType(),
    god: (v = true) => (game.godMode = v),
    pendingChunks: () => game.world.pendingCount(game.player.pos.x, game.player.pos.z),
    THREE,
  };
}
