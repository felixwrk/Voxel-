import { ITEMS } from './items';

export interface Slot { item: string; n: number }

export class Inventory {
  slots: (Slot | null)[] = new Array(36).fill(null);
  selected = 0;
  coins = 0;
  pistolMag = 7;
  /** loose mini-voxel pieces per block item (64 = 1 block) */
  minis: Record<string, number> = {};
  onChange?: () => void;

  static starter(): Inventory {
    const inv = new Inventory();
    inv.slots[0] = { item: 'sword', n: 1 };
    inv.slots[1] = { item: 'pistol', n: 1 };
    inv.slots[2] = { item: 'ammo', n: 28 };
    inv.slots[3] = { item: 'pickaxe', n: 1 };
    inv.slots[4] = { item: 'axe', n: 1 };
    inv.slots[5] = { item: 'lantern', n: 3 };
    inv.slots[6] = { item: 'planks', n: 24 };
    inv.slots[7] = { item: 'bread', n: 3 };
    inv.slots[8] = { item: 'cobble', n: 16 };
    inv.coins = 25;
    return inv;
  }
  get current(): Slot | null {
    return this.slots[this.selected];
  }
  count(item: string) {
    let n = 0;
    for (const s of this.slots) if (s && s.item === item) n += s.n;
    return n;
  }
  add(item: string, n: number): number {
    const max = ITEMS[item]?.stack ?? 64;
    for (const s of this.slots) {
      if (n <= 0) break;
      if (s && s.item === item && s.n < max) {
        const k = Math.min(n, max - s.n);
        s.n += k;
        n -= k;
      }
    }
    for (let i = 0; i < this.slots.length && n > 0; i++) {
      if (!this.slots[i]) {
        const k = Math.min(n, max);
        this.slots[i] = { item, n: k };
        n -= k;
      }
    }
    this.onChange?.();
    return n;
  }
  remove(item: string, n: number): boolean {
    if (this.count(item) < n) return false;
    for (let i = this.slots.length - 1; i >= 0 && n > 0; i--) {
      const s = this.slots[i];
      if (s && s.item === item) {
        const k = Math.min(n, s.n);
        s.n -= k;
        n -= k;
        if (s.n <= 0) this.slots[i] = null;
      }
    }
    this.onChange?.();
    return true;
  }
  consumeSelected(n = 1) {
    const s = this.current;
    if (!s) return;
    s.n -= n;
    if (s.n <= 0) this.slots[this.selected] = null;
    this.onChange?.();
  }
  swap(a: number, b: number) {
    const t = this.slots[a];
    this.slots[a] = this.slots[b];
    this.slots[b] = t;
    this.onChange?.();
  }
  /** add loose mini-voxels; every 64 form a full block item */
  addMinis(item: string, n: number) {
    let m = (this.minis[item] ?? 0) + n;
    const blocks = Math.floor(m / 64);
    m -= blocks * 64;
    this.minis[item] = m;
    if (blocks) this.add(item, blocks);
    else this.onChange?.();
  }
  /** take one mini-voxel (breaks a block into 64 pieces if needed) */
  takeMini(item: string): boolean {
    if ((this.minis[item] ?? 0) > 0) { this.minis[item]--; this.onChange?.(); return true; }
    if (!this.remove(item, 1)) return false;
    this.minis[item] = 63;
    this.onChange?.();
    return true;
  }
  totalMinis(item: string) {
    return this.count(item) * 64 + (this.minis[item] ?? 0);
  }
  serialize() {
    return { slots: this.slots, selected: this.selected, coins: this.coins, mag: this.pistolMag, minis: this.minis };
  }
  load(d: { slots: (Slot | null)[]; selected: number; coins: number; mag: number; minis?: Record<string, number> }) {
    this.minis = d.minis ?? {};
    this.slots = d.slots.map((s) => (s && ITEMS[s.item] ? s : null));
    while (this.slots.length < 36) this.slots.push(null);
    this.selected = d.selected ?? 0;
    this.coins = d.coins ?? 0;
    this.pistolMag = d.mag ?? 7;
  }
}
