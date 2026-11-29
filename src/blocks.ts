// Block registry. Every 1x1x1 block is rendered with a high-res texture
// (procedural 32/64/128px micro-voxel pack or the downloaded internet pack).
// "model" blocks are rendered as real micro-voxel models (16x16x16 sub-voxels).

export enum B {
  AIR = 0, GRASS, DIRT, STONE, COBBLE, SAND, SNOW, WATER, LOG, LEAVES,
  PLANKS, BRICK, GLASS, ROOF, PLASTER, BEAM, IRON_ORE, GOLD_ORE, COAL_ORE, CACTUS,
  SANDSTONE, BEDROCK, FLOOR, CLOTH, LANTERN, TORCH, CRATE, BOOKSHELF, GRAVEL, MOSSY,
  HAY, PINE_LEAVES, FLOWER_RED, FLOWER_YELLOW, TUFT, SHIP, CANDLE, BARREL, FLOWERPOT, DARK_BRICK,
  SNOW_LEAVES, CRYSTAL, COUNTER, FRAME, TALLGRASS, DRYGRASS, METAL, CRYSTALROCK, PATH, BONE,
}

export const TILE_NAMES = [
  'grass_top', 'grass_side', 'dirt', 'stone', 'cobble', 'sand', 'snow', 'snow_side', 'water', 'log_top',
  'log_side', 'leaves', 'planks', 'brick', 'glass', 'roof', 'plaster', 'beam', 'iron_ore', 'gold_ore',
  'coal_ore', 'cactus_side', 'cactus_top', 'sandstone', 'bedrock', 'floor', 'cloth', 'crate', 'bookshelf', 'gravel',
  'mossy', 'hay', 'hay_top', 'pine_leaves', 'dark_brick', 'snow_leaves', 'sandstone_top', 'glass_pane', 'tallgrass', 'drygrass', 'metal', 'crystalrock', 'path', 'bone',
] as const;
export type TileName = (typeof TILE_NAMES)[number];
export const TILE: Record<string, number> = {};
TILE_NAMES.forEach((n, i) => (TILE[n] = i));

export interface BlockDef {
  id: number;
  name: string;
  /** tiles: [top, bottom, side] */
  tiles?: [TileName, TileName, TileName];
  solid: boolean;      // collision
  opaque: boolean;     // hides neighbour faces / blocks sky light
  transparent?: boolean; // rendered in transparent pass (glass, water)
  cutout?: boolean;    // alpha test (leaves)
  model?: string;      // micro-voxel model id
  light?: number;      // emitted light strength (radius in blocks)
  hardness: number;    // seconds to break with hand-ish tool
  tool?: 'pick' | 'axe' | 'any';
  drop?: string;       // item id dropped
  map: number;         // minimap color
}

const defs: BlockDef[] = [];
function def(id: number, d: Omit<BlockDef, 'id'>) {
  defs[id] = { id, ...d };
}
const t3 = (a: TileName): [TileName, TileName, TileName] => [a, a, a];

def(B.AIR, { name: 'Luft', solid: false, opaque: false, hardness: 0, map: 0x000000 });
def(B.GRASS, { name: 'Gras', tiles: ['grass_top', 'grass_top', 'grass_top'], solid: true, opaque: true, hardness: 0.6, tool: 'any', drop: 'dirt', map: 0x5f9e3a });
def(B.DIRT, { name: 'Erde', tiles: t3('dirt'), solid: true, opaque: true, hardness: 0.5, tool: 'any', drop: 'dirt', map: 0x8a5d3b });
def(B.STONE, { name: 'Stein', tiles: t3('stone'), solid: true, opaque: true, hardness: 1.6, tool: 'pick', drop: 'cobble', map: 0x8a8a8a });
def(B.COBBLE, { name: 'Pflasterstein', tiles: t3('cobble'), solid: true, opaque: true, hardness: 1.8, tool: 'pick', drop: 'cobble', map: 0x9a9690 });
def(B.SAND, { name: 'Sand', tiles: t3('sand'), solid: true, opaque: true, hardness: 0.5, tool: 'any', drop: 'sand', map: 0xe2d29b });
def(B.SNOW, { name: 'Schnee', tiles: ['snow', 'snow', 'snow'], solid: true, opaque: true, hardness: 0.5, tool: 'any', drop: 'dirt', map: 0xf2f6fa });
def(B.WATER, { name: 'Wasser', tiles: t3('water'), solid: false, opaque: false, transparent: true, hardness: 0, map: 0x3b77c9 });
def(B.LOG, { name: 'Holzstamm', tiles: ['log_top', 'log_top', 'log_side'], solid: true, opaque: true, hardness: 1.4, tool: 'axe', drop: 'log', map: 0x6b4a2b });
def(B.LEAVES, { name: 'Laub', tiles: t3('leaves'), solid: true, opaque: true, cutout: true, hardness: 0.3, tool: 'any', drop: 'apple?', map: 0x3f7f2a });
def(B.PLANKS, { name: 'Holzplanken', tiles: t3('planks'), solid: true, opaque: true, hardness: 1.0, tool: 'axe', drop: 'planks', map: 0xb07b45 });
def(B.BRICK, { name: 'Ziegel', tiles: t3('brick'), solid: true, opaque: true, hardness: 2.0, tool: 'pick', drop: 'brick', map: 0xa65a46 });
def(B.GLASS, { name: 'Fensterglas', tiles: t3('glass_pane'), solid: true, opaque: false, transparent: true, hardness: 0.4, tool: 'any', drop: 'glass', map: 0x9fd3e6 });
def(B.ROOF, { name: 'Dachziegel', tiles: t3('roof'), solid: true, opaque: true, hardness: 1.5, tool: 'pick', drop: 'roof', map: 0x7d3a2c });
def(B.PLASTER, { name: 'Putz', tiles: t3('plaster'), solid: true, opaque: true, hardness: 1.2, tool: 'pick', drop: 'plaster', map: 0xe8dcc4 });
def(B.BEAM, { name: 'Dunkles Holz', tiles: t3('beam'), solid: true, opaque: true, hardness: 1.2, tool: 'axe', drop: 'beam', map: 0x5a3a22 });
def(B.IRON_ORE, { name: 'Eisenerz', tiles: t3('iron_ore'), solid: true, opaque: true, hardness: 2.4, tool: 'pick', drop: 'iron', map: 0x9a8070 });
def(B.GOLD_ORE, { name: 'Golderz', tiles: t3('gold_ore'), solid: true, opaque: true, hardness: 2.8, tool: 'pick', drop: 'gold', map: 0xc9a640 });
def(B.COAL_ORE, { name: 'Kohle', tiles: t3('coal_ore'), solid: true, opaque: true, hardness: 2.0, tool: 'pick', drop: 'coal', map: 0x444444 });
def(B.CACTUS, { name: 'Kaktus', tiles: ['cactus_top', 'cactus_top', 'cactus_side'], solid: true, opaque: true, hardness: 0.5, tool: 'any', drop: 'cactus', map: 0x4f8a3a });
def(B.SANDSTONE, { name: 'Sandstein', tiles: ['sandstone_top', 'sandstone_top', 'sandstone'], solid: true, opaque: true, hardness: 1.4, tool: 'pick', drop: 'sandstone', map: 0xd8c08a });
def(B.BEDROCK, { name: 'Grundgestein', tiles: t3('bedrock'), solid: true, opaque: true, hardness: 9999, map: 0x333333 });
def(B.FLOOR, { name: 'Steinfliesen', tiles: t3('floor'), solid: true, opaque: true, hardness: 1.5, tool: 'pick', drop: 'floor', map: 0xb5ab9a });
def(B.CLOTH, { name: 'Stoff', tiles: t3('cloth'), solid: true, opaque: true, hardness: 0.6, tool: 'any', drop: 'cloth', map: 0x9b2c2c });
def(B.LANTERN, { name: 'Laterne', model: 'lantern', solid: false, opaque: false, light: 9, hardness: 0.2, tool: 'any', drop: 'lantern', map: 0xffc864 });
def(B.TORCH, { name: 'Fackel', model: 'torch', solid: false, opaque: false, light: 7, hardness: 0.1, tool: 'any', drop: 'torch', map: 0xffa040 });
def(B.CRATE, { name: 'Kiste', tiles: t3('crate'), solid: true, opaque: true, hardness: 0.9, tool: 'axe', drop: 'crate', map: 0x9c6b3a });
def(B.BOOKSHELF, { name: 'Bücherregal', tiles: ['planks', 'planks', 'bookshelf'], solid: true, opaque: true, hardness: 1.0, tool: 'axe', drop: 'bookshelf', map: 0x7a5030 });
def(B.GRAVEL, { name: 'Kies', tiles: t3('gravel'), solid: true, opaque: true, hardness: 0.6, tool: 'any', drop: 'gravel', map: 0x8c8079 });
def(B.MOSSY, { name: 'Moosstein', tiles: t3('mossy'), solid: true, opaque: true, hardness: 1.8, tool: 'pick', drop: 'mossy', map: 0x6f7d5a });
def(B.HAY, { name: 'Heuballen', tiles: ['hay_top', 'hay_top', 'hay'], solid: true, opaque: true, hardness: 0.5, tool: 'any', drop: 'hay', map: 0xd2b048 });
def(B.PINE_LEAVES, { name: 'Tannennadeln', tiles: t3('pine_leaves'), solid: true, opaque: true, cutout: true, hardness: 0.3, tool: 'any', map: 0x2c5a36 });
def(B.FLOWER_RED, { name: 'Mohnblume', model: 'flower_red', solid: false, opaque: false, hardness: 0.05, tool: 'any', drop: 'flower', map: 0x5f9e3a });
def(B.FLOWER_YELLOW, { name: 'Löwenzahn', model: 'flower_yellow', solid: false, opaque: false, hardness: 0.05, tool: 'any', drop: 'flower', map: 0x5f9e3a });
def(B.TUFT, { name: 'Grasbüschel', model: 'tuft', solid: false, opaque: false, hardness: 0.05, tool: 'any', map: 0x5f9e3a });
def(B.SHIP, { name: 'Schiffsmodell', model: 'ship', solid: false, opaque: false, hardness: 0.3, tool: 'any', drop: 'ship', map: 0xb07b45 });
def(B.CANDLE, { name: 'Kerze', model: 'candle', solid: false, opaque: false, light: 5, hardness: 0.1, tool: 'any', drop: 'candle', map: 0xffe0a0 });
def(B.BARREL, { name: 'Fass', model: 'barrel', solid: true, opaque: false, hardness: 0.8, tool: 'axe', drop: 'barrel', map: 0x7a5030 });
def(B.FLOWERPOT, { name: 'Blumentopf', model: 'flowerpot', solid: false, opaque: false, hardness: 0.2, tool: 'any', drop: 'flowerpot', map: 0xb5653d });
def(B.DARK_BRICK, { name: 'Dunkler Ziegel', tiles: t3('dark_brick'), solid: true, opaque: true, hardness: 2.0, tool: 'pick', drop: 'dark_brick', map: 0x6d4038 });
def(B.SNOW_LEAVES, { name: 'Verschneite Nadeln', tiles: t3('snow_leaves'), solid: true, opaque: true, cutout: true, hardness: 0.3, tool: 'any', map: 0xdbe6e8 });
def(B.CRYSTAL, { name: 'Wetterkristall', model: 'crystal', solid: true, opaque: false, light: 10, hardness: 9999, map: 0x8fd8ff });

def(B.FRAME, { name: 'Fensterrahmen', tiles: t3('beam'), solid: true, opaque: true, hardness: 0.8, tool: 'axe', drop: 'beam', map: 0x5a3a22 });
def(B.TALLGRASS, { name: 'Hohes Gras', tiles: t3('tallgrass'), solid: false, opaque: false, cutout: true, hardness: 0.05, tool: 'any', map: 0x6aa832 });
def(B.DRYGRASS, { name: 'Trockenes Gras', tiles: t3('drygrass'), solid: false, opaque: false, cutout: true, hardness: 0.05, tool: 'any', map: 0xb0b84a });
def(B.METAL, { name: 'Eisen', tiles: t3('metal'), solid: true, opaque: true, hardness: 9, map: 0x4a4e56 });
def(B.CRYSTALROCK, { name: 'Kristallgestein', tiles: t3('crystalrock'), solid: true, opaque: true, hardness: 9, map: 0x4a6aa8 });
def(B.PATH, { name: 'Pfad', tiles: t3('path'), solid: true, opaque: true, hardness: 1, map: 0xa88a5a });
def(B.BONE, { name: 'Knochen', tiles: t3('bone'), solid: true, opaque: true, hardness: 1, map: 0xe8e0c8 });
def(B.COUNTER, { name: 'Tresen', model: 'counter', solid: true, opaque: false, hardness: 1.2, tool: 'axe', drop: 'planks', map: 0x8a5a32 });

export const BLOCKS = defs;
export const BLOCK_COUNT = defs.length;

// Fast lookup tables
export const IS_SOLID = new Uint8Array(256);
export const IS_OPAQUE = new Uint8Array(256);
export const IS_MODEL = new Uint8Array(256);
export const LIGHT_EMIT = new Uint8Array(256);
export const IS_TRANSPARENT = new Uint8Array(256);
export const IS_CUTOUT = new Uint8Array(256);
for (const d of defs) {
  if (!d) continue;
  IS_SOLID[d.id] = d.solid ? 1 : 0;
  IS_OPAQUE[d.id] = d.opaque ? 1 : 0;
  IS_MODEL[d.id] = d.model ? 1 : 0;
  LIGHT_EMIT[d.id] = d.light ?? 0;
  IS_TRANSPARENT[d.id] = d.transparent ? 1 : 0;
  IS_CUTOUT[d.id] = d.cutout ? 1 : 0;
}
