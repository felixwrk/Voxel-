import { B } from './blocks';

export type QuestType = 'kill_town' | 'kill_wild' | 'buy_food' | 'deliver' | 'place_light' | 'repair' | 'weather' | 'reach_y' | 'reach_biome' | 'reach_pos';
export interface QuestDef {
  id: string; giver: string; title: string; type: QuestType; count: number; item?: string;
  requires?: string; offer: string; done: string; hint: string;
  reward: { coins: number; items?: [string, number][]; unlock?: string };
  extra?: { weather?: string; y?: number; biome?: string; x?: number; z?: number; r?: number };
}

export const QUESTS: QuestDef[] = [
  { id: 'q_ooze', giver: 'erin', title: 'Besiege die Ooze in der Stadt', type: 'kill_town', count: 13,
    offer: 'Schleime! Überall in den Gassen hüpfen diese Ooze herum. Hilf der Stadtwache und besiege 13 von ihnen – Schwert oder Pistole, ganz wie du willst.',
    done: 'Ausgezeichnet! Brisenhafen ist wieder sicher. Nimm diese Munition und den Heiltrank – du hast sie dir verdient.',
    hint: 'Ooze sind lila Punkte auf der Minimap.', reward: { coins: 40, items: [['ammo', 14], ['potion', 1]] } },
  { id: 'q_wild', giver: 'erin', title: 'Säubere die Wildnis', type: 'kill_wild', count: 8, requires: 'q_ooze',
    offer: 'Die Ooze kommen von außerhalb der Stadtmauern. Besiege 8 Ooze in der Wildnis, damit die Händlerwege sicher bleiben.',
    done: 'Die Händler danken dir! Hier, ein Stück Kuchen und ein paar Münzen aus der Wachkasse.',
    hint: 'Verlasse die Stadt durch ein Tor.', reward: { coins: 60, items: [['cake', 2]] } },
  { id: 'q_trade', giver: 'gustav', title: 'Proviant für die Reise', type: 'buy_food', count: 2,
    offer: 'Willkommen im Handelskontor! Wer auf Reisen geht, braucht Proviant. Kauf dir 2 Stück Essen – Brot, Äpfel oder Kuchen – und ich leg dir was drauf.',
    done: 'So ist es recht! Hier, zwei Laternen für dunkle Höhlen. Platziere sie mit Rechtsklick.',
    hint: 'Sprich mit Gustav → „Laden öffnen“.', reward: { coins: 10, items: [['lantern', 2]] } },
  { id: 'q_ore', giver: 'gustav', title: 'Eisen für die Schmiede', type: 'deliver', count: 3, item: 'iron', requires: 'q_trade',
    offer: 'Die Schmiede braucht Eisenerz. Bring mir 3 Eisenerz – du findest es im Gestein, am besten in Höhlen. Die Spitzhacke hast du ja.',
    done: 'Feinstes Erz! Hier sind 45 Münzen und zwei Heiltränke.',
    hint: 'Eisenerz hat rötlich-beige Flecken im Stein.', reward: { coins: 45, items: [['potion', 2]] } },
  { id: 'q_wood', giver: 'bruno', title: 'Holz für den neuen Steg', type: 'deliver', count: 15, item: 'log',
    offer: 'Ich bin Bruno, Baumeister von Brisenhafen. Für den neuen Steg brauche ich 15 Holzstämme. Bäume wachsen vor der Stadtmauer – die Axt hilft enorm!',
    done: 'Prächtiges Holz! Als Dank: ein echtes Mikro-Voxel-Schiffsmodell und zwei Fässer für dein Zuhause.',
    hint: 'Bäume stehen außerhalb der Mauern.', reward: { coins: 20, items: [['ship', 1], ['barrel', 2]] } },
  { id: 'q_lights', giver: 'bruno', title: 'Licht für die Gassen', type: 'place_light', count: 3, requires: 'q_wood',
    offer: 'Nachts ist es in manchen Gassen stockfinster. Platziere 3 Laternen oder Fackeln irgendwo in der Welt.',
    done: 'Herrlich, wie das leuchtet! Nimm diese Deko-Blöcke: Blumentöpfe und Bücherregale.',
    hint: 'Laternen kaufst du bei Gustav.', reward: { coins: 25, items: [['flowerpot', 2], ['bookshelf', 2], ['torch', 6]] } },
  { id: 'q_repair', giver: 'bruno', title: 'Repariere die Mauer', type: 'repair', count: 4, requires: 'q_lights',
    offer: 'Die Mauer neben meiner Werkstatt ist eingestürzt. Setze dort 4 Blöcke (Pflasterstein, Ziegel oder Stein) wieder ein.',
    done: 'Wie neu! Du hast ein Händchen fürs Bauen. Hier: Kerzen und dunkle Ziegel für eigene Projekte.',
    hint: 'Die Baustelle liegt östlich der Werkstatt.', reward: { coins: 40, items: [['candle', 4], ['dark_brick', 16]] }, extra: { x: 21, z: 11, r: 4 } },
  { id: 'q_weather', giver: 'nimbus', title: 'Die Sprache des Himmels', type: 'weather', count: 15,
    offer: 'Der Wetterkristall gehorcht nur denen, die den Himmel verstehen. Beschwöre mit mir einen Regen und stehe 15 Sekunden lang unter freiem Himmel im Regen.',
    done: 'Du hast ihn gespürt! Ab jetzt kannst du hier am Schrein jedes Wetter beschwören.',
    hint: 'Wähle im Dialog „Regen beschwören“.', reward: { coins: 20, unlock: 'weather' }, extra: { weather: 'rain' } },
  { id: 'q_storm', giver: 'nimbus', title: 'Herz des Gewitters', type: 'weather', count: 20, requires: 'q_weather',
    offer: 'Nun das Gewitter. Erlebe 20 Sekunden lang einen echten Sturm unter freiem Himmel – Blitz und Donner inklusive.',
    done: 'Mutig! Die Blitze haben dich nicht geschreckt. Nimm diesen Trank als Andenken.',
    hint: 'Beschwöre am Schrein ein Gewitter.', reward: { coins: 50, items: [['potion', 1]] }, extra: { weather: 'storm' } },
  { id: 'q_peak', giver: 'kira', title: 'Der Blick vom Nordgipfel', type: 'reach_y', count: 1,
    offer: 'Ich bin Kira, Kartografin. Im Norden ragen schneebedeckte Gipfel auf. Steig auf eine Höhe von 62 Blöcken und genieße die Aussicht!',
    done: 'Von dort oben sieht man bis zum Meer, oder? Hier, Proviant für die nächste Reise.',
    hint: 'Laufe nach Norden (Kompass: N).', reward: { coins: 30, items: [['bread', 3]] }, extra: { y: 62 } },
  { id: 'q_oasis', giver: 'kira', title: 'Die Oase im Süden', type: 'reach_biome', count: 1, requires: 'q_peak',
    offer: 'Im Süden liegt eine Wüste mit verborgenen Oasen und Palmen. Betritt die Wüste und berichte mir davon!',
    done: 'Sand, Kakteen und Palmen – meine Karte wird immer vollständiger!',
    hint: 'Laufe nach Süden (Kompass: S).', reward: { coins: 40, items: [['apple', 4]] }, extra: { biome: 'desert' } },
  { id: 'q_ruins', giver: 'kira', title: 'Die alten Ruinen', type: 'reach_pos', count: 1, requires: 'q_oasis',
    offer: 'Tief im westlichen Wald stehen Ruinen einer alten Zivilisation. Finde sie – die Minimap zeigt dir eine Markierung.',
    done: 'Du hast sie gefunden! Diese Goldstücke stammen aus meinem letzten Fund. Viel Glück, Abenteurer!',
    hint: 'Folge der roten Markierung im Westen.', reward: { coins: 80, items: [['gold', 3], ['ship', 1]] }, extra: { x: -196, z: 64, r: 10 } },
];
export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map((q) => [q.id, q]));

export interface QuestState { status: 'active' | 'ready' | 'done'; progress: number }

export class QuestLog {
  state: Record<string, QuestState> = {};
  tracked: string | null = null;
  unlocks = new Set<string>();
  onChange?: () => void;
  onReady?: (q: QuestDef) => void;

  available(npc: string): QuestDef | undefined {
    return QUESTS.find((q) => q.giver === npc && !this.state[q.id] && (!q.requires || this.state[q.requires]?.status === 'done'));
  }
  readyFor(npc: string, invCount: (item: string) => number): QuestDef | undefined {
    return QUESTS.find((q) => q.giver === npc && this.isReady(q, invCount));
  }
  activeFor(npc: string): QuestDef | undefined {
    return QUESTS.find((q) => q.giver === npc && this.state[q.id]?.status === 'active');
  }
  isReady(q: QuestDef, invCount: (item: string) => number) {
    const s = this.state[q.id];
    if (!s || s.status === 'done') return false;
    if (q.type === 'deliver') return invCount(q.item!) >= q.count;
    return s.status === 'ready';
  }
  accept(id: string) {
    this.state[id] = { status: 'active', progress: 0 };
    this.tracked = id;
    this.onChange?.();
  }
  complete(id: string) {
    this.state[id].status = 'done';
    if (this.tracked === id) this.tracked = this.activeIds()[0] ?? null;
    this.onChange?.();
  }
  activeIds() {
    return QUESTS.filter((q) => this.state[q.id] && this.state[q.id].status !== 'done').map((q) => q.id);
  }
  progress(type: QuestType, amount = 1, filter?: (q: QuestDef) => boolean) {
    let changed = false;
    for (const q of QUESTS) {
      const s = this.state[q.id];
      if (!s || s.status !== 'active' || q.type !== type) continue;
      if (filter && !filter(q)) continue;
      s.progress = Math.min(q.count, s.progress + amount);
      if (s.progress >= q.count) {
        s.status = 'ready';
        this.onReady?.(q);
      }
      changed = true;
    }
    if (changed) this.onChange?.();
  }
  /** Text for the HUD tracker */
  trackerText(id: string, invCount: (item: string) => number): string {
    const q = QUEST_BY_ID[id];
    const s = this.state[id];
    if (!q || !s) return '';
    if (s.status === 'ready' || (q.type === 'deliver' && invCount(q.item!) >= q.count)) return 'Fertig! Zurück zum Questgeber.';
    switch (q.type) {
      case 'kill_town': case 'kill_wild': return `${q.count - s.progress} Monster übrig`;
      case 'deliver': return `${q.item === 'log' ? 'Holz' : q.item === 'iron' ? 'Eisenerz' : q.item} gesammelt: ${Math.min(q.count, invCount(q.item!))} / ${q.count}`;
      case 'buy_food': return `Proviant gekauft: ${s.progress} / ${q.count}`;
      case 'place_light': return `Lichter platziert: ${s.progress} / ${q.count}`;
      case 'repair': return `Mauer repariert: ${s.progress} / ${q.count}`;
      case 'weather': return `${q.extra?.weather === 'storm' ? 'Gewitter' : 'Regen'} erlebt: ${Math.floor(s.progress)} / ${q.count} s`;
      case 'reach_y': return `Erreiche Höhe ${q.extra!.y} (${q.hint})`;
      default: return q.hint;
    }
  }
  serialize() {
    return { state: this.state, tracked: this.tracked, unlocks: [...this.unlocks] };
  }
  load(d: { state: Record<string, QuestState>; tracked: string | null; unlocks: string[] }) {
    this.state = d.state ?? {};
    this.tracked = d.tracked ?? null;
    this.unlocks = new Set(d.unlocks ?? []);
  }
}

export const REPAIR_BLOCKS = new Set<number>([B.COBBLE, B.BRICK, B.STONE, B.MOSSY, B.DARK_BRICK]);
