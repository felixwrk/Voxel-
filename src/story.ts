// ===========================================================================
// Main quest of "Brisenhafen – Der Wächter der Tiefe"
// ===========================================================================
export interface Step {
  id: string; title: string; hint: string;
  target?: 'npc' | 'pos' | 'item' | 'boss';
  npc?: string; pos?: [number, number, number]; item?: string;
}

export const STEPS: Step[] = [
  { id: 'talk_marla', title: 'Sprich mit der Wirtin', hint: 'Marla steht hinter dem Tresen der „Schäumenden Möwe“.', target: 'npc', npc: 'marla' },
  { id: 'talk_erin', title: 'Melde dich bei Hauptfrau Erin', hint: 'Erin wacht am Turm westlich des Marktplatzes.', target: 'npc', npc: 'erin' },
  { id: 'gear_gustav', title: 'Hol Heiltränke bei Gustav', hint: 'Das Handelskontor liegt östlich der Taverne.', target: 'npc', npc: 'gustav' },
  { id: 'to_ruins', title: 'Folge dem Pfad zu den Ruinen', hint: 'Durch das Westtor, über die Brücke, durch den Düsterwald.', target: 'pos', pos: [-196, 9, 0] },
  { id: 'find_key', title: 'Finde den Dungeon-Schlüssel', hint: 'Eine Truhe in den Ruinen – Schleime bewachen sie.', target: 'item', item: 'rusty_key' },
  { id: 'enter_catacombs', title: 'Öffne das Tor zu den Katakomben', hint: 'Die Treppe in den Ruinen führt hinab.', target: 'pos', pos: [-166, -6, 0] },
  { id: 'crystal_key', title: 'Finde den Kristallschlüssel', hint: 'Skelett-Wächter hüten ihn im Südgewölbe.', target: 'item', item: 'crystal_key' },
  { id: 'to_vault', title: 'Steige ins Kristallgewölbe hinab', hint: 'Das Kristalltor liegt hinter der Gruft im Osten.', target: 'pos', pos: [-95, -18, 0] },
  { id: 'find_seal', title: 'Finde das Siegel der Tiefe', hint: 'Im nördlichen Gewölbe glänzt eine Truhe.', target: 'item', item: 'seal' },
  { id: 'boss', title: 'Besiege den Wächter der Tiefe', hint: 'Öffne das Tor der Tiefe und stelle dich ihm.', target: 'boss' },
  { id: 'return', title: 'Kehre zu Marla zurück', hint: 'Das Portal bringt dich zurück nach Brisenhafen.', target: 'npc', npc: 'marla' },
  { id: 'done', title: 'Brisenhafen ist gerettet!', hint: 'Erkunde die Welt weiter – oder starte ein neues Abenteuer.' },
];
export const stepIndex = (id: string) => STEPS.findIndex((s) => s.id === id);

/** story dialogue per NPC and quest step */
export interface Line { text: string; action?: 'advance' | 'give_pistol' | 'give_potions' | 'shop' }
export function storyLine(npc: string, step: string): Line | null {
  const L: Record<string, Record<string, Line>> = {
    marla: {
      talk_marla: { text: 'Da bist du ja, Abenteurer! Seit drei Nächten bebt der Boden unter Brisenhafen. Die Alten sagen, der Wächter der Tiefe sei unter den Ruinen von Altfels erwacht – und er saugt das Licht aus unseren Laternen. Hauptfrau Erin sucht jemanden mit Mut. Geh zu ihr!', action: 'advance' },
      return: { text: 'Du lebst! Und die Laternen leuchten wieder heller als je zuvor. Brisenhafen steht für immer in deiner Schuld. Heute Abend geht jedes Getränk aufs Haus!', action: 'advance' },
      done: { text: 'Auf den Helden von Brisenhafen! Erzähl mir nochmal, wie du den Koloss besiegt hast …' },
    },
    erin: {
      talk_erin: { text: 'Marla schickt dich? Gut. Nimm meine alte Steinschloss-Pistole – sieben Schuss, dann nachladen. Der Weg führt durchs Westtor, über die Brücke und durch den Düsterwald zu den Ruinen. Hol dir bei Gustav noch Heiltränke!', action: 'give_pistol' },
    },
    gustav: {
      gear_gustav: { text: 'Für den Helden der Stunde: drei Heiltränke, geht aufs Haus! Trink sie mit [H] oder dem Trank-Knopf. Später verkaufe ich dir gern mehr – Münzen findest du in Truhen und bei Monstern.', action: 'give_potions' },
    },
  };
  return L[npc]?.[step] ?? null;
}
