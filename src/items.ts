import { VoxelModel, C, EMISSIVE, noisy } from './voxelmodel';
import { registerModel } from './models';

export type ItemKind = 'melee' | 'gun' | 'pick' | 'axe' | 'block' | 'food' | 'ammo' | 'misc';
export interface ItemDef {
  id: string; name: string; kind: ItemKind; stack: number;
  block?: number; food?: number; heal?: number; model?: string; desc?: string; price?: number; sell?: number;
}

export const ITEMS: Record<string, ItemDef> = {};
const add = (d: ItemDef) => (ITEMS[d.id] = d);

add({ id: 'sword', name: 'Voxel-Schwert', kind: 'melee', stack: 1, model: 'it_sword', desc: 'Kombo mit 3 Schlägen. Rechtsklick / 🛡 hält den Block.' });
add({ id: 'pistol', name: 'Steinschloss-Pistole', kind: 'gun', stack: 1, model: 'it_pistol', desc: '7 Schuss, R / ↻ zum Nachladen.' });
add({ id: 'potion', name: 'Heiltrank', kind: 'food', stack: 9, heal: 45, model: 'potion', price: 15 });
add({ id: 'ammo', name: 'Munition', kind: 'ammo', stack: 99, model: 'ammo', price: 6 });
add({ id: 'coin', name: 'Münzen', kind: 'misc', stack: 999, model: 'coin' });
add({ id: 'rusty_key', name: 'Rostiger Schlüssel', kind: 'misc', stack: 1, model: 'rusty_key', desc: 'Öffnet das Tor zu den Katakomben.' });
add({ id: 'crystal_key', name: 'Kristallschlüssel', kind: 'misc', stack: 1, model: 'crystal_key', desc: 'Öffnet das Kristalltor.' });
add({ id: 'seal', name: 'Siegel der Tiefe', kind: 'misc', stack: 1, model: 'seal', desc: 'Öffnet das Tor zur Arena des Wächters.' });

// ------------------------------------------------------------ tool models (1/32 scale grid)
registerModel('it_sword', () => {
  const m = new VoxelModel(9, 44, 3);
  m.box(3, 14, 0, 5, 40, 2, (x, y) => (x === 3 ? 0xe8f2ff : x === 5 ? 0x8fa8c8 : 0xc4d8f0));
  m.box(4, 41, 0, 4, 42, 2, 0xe8f2ff);
  m.box(4, 15, 1, 4, 36, 1, 0x9fb8d8); // fuller
  m.box(0, 12, 0, 8, 13, 2, C.gold);
  m.box(0, 14, 1, 0, 14, 1, C.gold).box(8, 14, 1, 8, 14, 1, C.gold);
  m.box(3, 3, 0, 5, 11, 2, (x, y) => (y % 2 ? 0x5a3a22 : 0x7a4e2c));
  m.box(2, 0, 0, 6, 2, 2, C.gold);
  m.set(4, 1, 0, 0xc0302a);
  return { m, scale: 1 / 32, pivot: [4.5, 7, 1.5] };
});
registerModel('it_pistol', () => {
  const m = new VoxelModel(5, 14, 30);
  m.box(1, 8, 8, 3, 10, 29, (x, y, z) => (z > 27 ? 0x3a3a40 : y === 10 ? 0xa8b0ba : x === 1 ? 0x8a929c : 0x6a717a)); // barrel
  m.box(2, 9, 29, 2, 9, 29, 0x111111);
  m.box(0, 6, 6, 4, 8, 22, noisy(0xa0602e, 0.06)); // stock
  m.box(1, 5, 10, 3, 5, 20, noisy(0x6a3e22, 0.05));
  m.box(0, 9, 20, 4, 9, 22, C.gold); // brass band
  m.box(0, 9, 13, 4, 9, 14, C.gold);
  m.box(1, 10, 5, 3, 12, 7, 0x3a3e44); // hammer
  m.box(2, 13, 6, 2, 13, 7, 0x3a3e44);
  m.box(1, 9, 7, 3, 10, 9, 0x60656c); // frizzen
  // grip (angled)
  for (let i = 0; i < 7; i++) m.box(0, 5 - i, 4 - Math.floor(i * 0.6), 4, 5 - i, 9 - Math.floor(i * 0.6), noisy(0x8a4e26, 0.06));
  m.box(0, 0, 0, 4, 0, 4, C.gold);
  m.box(2, 3, 9, 2, 4, 12, 0x3a3e44); // trigger guard
  m.box(2, 2, 9, 2, 2, 13, 0x3a3e44);
  m.box(2, 4, 10, 2, 5, 10, 0x222222);
  return { m, scale: 1 / 32, pivot: [2.5, 4, 6] };
});
registerModel('it_pickaxe', () => {
  const m = new VoxelModel(26, 34, 3);
  m.box(12, 0, 0, 13, 29, 2, (x, y) => (y < 6 ? 0x5a3a22 : x === 12 ? 0xa8743f : 0x8a5a32));
  for (let x = 0; x < 26; x++) {
    const d = Math.abs(x - 12.5);
    const yy = 29 - Math.floor((d * d) / 40);
    m.box(x, yy, 0, x, yy + (d < 4 ? 3 : 1), 2, d > 10 ? 0xd0d8e0 : 0x8a939c);
  }
  m.box(11, 28, 0, 14, 32, 2, 0x5d6168);
  return { m, scale: 1 / 32, pivot: [13, 4, 1.5] };
});
registerModel('it_axe', () => {
  const m = new VoxelModel(18, 34, 3);
  m.box(5, 0, 0, 6, 31, 2, (x, y) => (y < 6 ? 0x5a3a22 : x === 5 ? 0xa8743f : 0x8a5a32));
  for (let y = 20; y <= 32; y++) {
    const w = 3 + Math.floor(Math.sin(((y - 20) / 12) * Math.PI) * 8);
    m.box(7, y, 0, 7 + w, y, 2, (x) => (x >= 6 + w ? 0xe0e8f0 : 0x8a939c));
  }
  m.box(4, 24, 0, 7, 30, 2, 0x5d6168);
  return { m, scale: 1 / 32, pivot: [6, 4, 1.5] };
});
registerModel('ore_gold', () => {
  const m = new VoxelModel(8, 7, 8);
  m.sphere(4, 3, 4, 3.4, (x, y, z) => ((x * 3 + y + z * 5) % 4 === 0 ? 0xf2cf3e : 0x7a7a7d));
  return { m };
});
registerModel('ore_coal', () => {
  const m = new VoxelModel(8, 7, 8);
  m.sphere(4, 3, 4, 3.4, (x, y, z) => ((x + y * 3 + z) % 3 === 0 ? 0x1a1a1a : 0x4a4a4a));
  return { m };
});
registerModel('arm', () => {
  // first-person forearm + hand (1/32 scale), pointing +z
  const m = new VoxelModel(8, 8, 26);
  m.box(0, 0, 0, 7, 7, 17, (x, y, z) => (z % 6 === 0 ? 0x2e3a52 : 0x3a4a68));
  m.box(0, 0, 16, 7, 7, 17, 0x6a4a2a);
  m.box(1, 1, 18, 6, 6, 23, noisy(C.skin, 0.03));
  m.box(1, 6, 20, 6, 7, 25, noisy(C.skinDark, 0.03));
  return { m, scale: 1 / 32, pivot: [4, 4, 22] };
});

export function itemModelId(item: string): string {
  return ITEMS[item]?.model ?? 'crate_small';
}
export const EMISSIVE_FLAG = EMISSIVE;
