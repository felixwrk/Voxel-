# ⚓ Brisenhafen – Mikro-Voxel 3D Action-RPG

Ein First-Person-Voxel-RPG für den Browser (PC & Smartphone), gebaut mit **Vite + TypeScript + Three.js**.
Alles besteht aus feinen Mikro-Voxeln (16 Sub-Voxel pro Block): die Hafenstadt mit begehbarem Laden, Taverne,
Werkstatt, Wachturm und Wetterschrein, die Bewohner hinter ihren Tresen, Requisiten, Waffen, Ooze-Monster,
Partikel und Lichtquellen.

**▶ Spielen:** https://felixwrk.github.io/Voxel-/  ·  **👥 Mehrspieler:** Hauptmenü → „Mehrspieler“ → „Welt hosten“ → Link teilen

## Neu in Version 2.0

- **Ganze Welt aus Mini-Voxeln** – jeder Block besteht aus 4×4×4 Mini-Voxeln (0,25 Einheiten). Gelände wird auf dem 0,25er-Raster geglättet (sanfte Hänge, Erdkanten, Küsten), Gras wächst als einzelne Mini-Voxel-Halme, Laub ist fluffig, Fenster haben echte Rahmen mit Sprossen und vertieften Scheiben.
- **Voxel-Pipeline** – Chunks mit 16×16×16 Blöcken = 64×64×64 Mini-Voxeln als `Uint8Array` (einfarbige Chunks werden als ein Wert gespeichert), Face Culling + **Greedy Meshing** (gleiche Material-/Licht-/AO-Flächen werden verschmolzen), eine `BufferGeometry` pro Chunk und Pass, 3D-DDA-Raycasting auf Mini-Voxel-Ebene.
- **Bau-Modus [B]** – einzelne Mini-Voxel meißeln/setzen oder ganze 4×4×4-Blöcke. Zerstörte Blöcke zerfallen in physikalische Mini-Voxel-Drops (64 Stück = 1 Block).
- **Neu kalibrierte Ego-Waffen** in eigener Render-Ebene (kein Clipping): Schwertklinge, Spitzhackenspitze und Pistolenlauf zeigen zum Fadenkreuz; Atembewegung, Lauf-Sway, Rückstoß, Schlag- und Abbau-Animation.
- **Neues HUD** – Live-3D-Porträt des eigenen Charakters (mit Waffe, Kopf-/Laufanimation, rot bei Schaden, grün bei Heilung) neben HP/Food, Quest-Tracker darunter, Kompass-Minimap rechts, Hotbar unten.
- **Komplette Handy-Steuerung** – Stick (Vollausschlag = Sprint), Wischen zum Umsehen, Springen, Angreifen/Abbauen, Platzieren/Benutzen/Nachladen, Interagieren (leuchtet bei NPC/Truhe), Bau-Modus, Inventar, Quests, Chat, Pause; getestet bei 390×844 ohne Überlappungen.
- **Kostenloser Mehrspieler** – WebRTC Peer-to-Peer über **PeerJS** und den kostenlosen öffentlichen PeerJS-Cloud-Signalisierungsserver. Der Browser des Hosts ist der Server: Raum-Code + Einladungs-Link (`?room=CODE`), animierte Avatare mit Namensschild und Waffe, synchronisierte Mini-Voxel-/Block-Änderungen, Wetter und In-Game-Chat. Zum Testen mehrerer Tabs ohne Internet: `?net=local`.
- **Truhen** in der Stadt lassen sich öffnen.

| Mini-Voxel-Welt & Mehrspieler | Mehrspieler-Menü |
|---|---|
| ![Mini-Voxel](docs/screenshots/06-desktop-miniwelt-multiplayer.png) | ![Menü](docs/screenshots/08-menu-multiplayer.png) |

<img src="docs/screenshots/07-mobile-ui.png" width="260" alt="Handy-UI mit allen Touch-Buttons">


| Laden & Händler | Stadt & Quest-Dialog |
|---|---|
| ![Innenraum](docs/screenshots/01-interior-and-shopkeeper.png) | ![Stadt](docs/screenshots/02-town-and-quests.png) |
| **Sonnenstrahlen (God Rays)** | **Abendsonne durchs Tavernenfenster** |
| ![God Rays](docs/screenshots/03-weather-and-sunbeams.png) | ![Fenster](docs/screenshots/05-sunbeams-through-window.png) |

<img src="docs/screenshots/04-mobile-view.png" width="260" alt="Smartphone-Ansicht mit Touch-Steuerung und Regen">

## Features

- **Mikro-Voxel überall** – Requisiten (Laternen, Schiffsmodelle, Regale voller Krüge, Fässer, Truhen, Bilder,
  Totenkopf- und Gildenbanner), NPCs, Ooze, Waffen und Werkzeuge werden aus Voxel-Rastern mit Face-Culling,
  Ambient Occlusion und Emissive-Kanal gebaut. Requisiten nutzen `THREE.InstancedMesh`.
- **Prozedurale Welt** mit Chunk-Streaming (gestaffeltes Meshing nach Zeitbudget): Hafenstadt, Wälder, Hügel,
  Täler, verschneite Gebirge im Norden, Wüste mit Oasen im Süden, Küste und Meer im Osten, Höhlen, Erze und
  Ruinen im Westen. Simplex-/Ridged-Noise, Seed wählbar.
- **Licht** – Himmels-, Sonnen-/Mond- und warmes, flackerndes Laternenlicht pro Vertex, Glow-Halos,
  Laterne in der Hand als dynamisches Licht, Mündungsblitz.
- **Wetter** – Tag-Nacht-Zyklus mit Voxel-Sonne, -Mond, Sternen und Voxel-Wolken; Klar, Bewölkt, Neblig, Regen,
  Gewitter (Blitze + Donner), Schnee. **God Rays** als Post-Processing (Okklusionsmaske + radialer Blur):
  Sonnenstrahlen durch Wolkenlücken, Baumkronen, Gassen und Fenster.
- **NPCs & Dialoge** – Händler Gustav, Hauptfrau Erin, Baumeister Bruno, Wetter-Magierin Nimbus, Erkunderin Kira,
  Wirtin Marla u. a. mit „!“/„?“/Sprechblasen-Symbol, 3D-Voxel-Porträt, Schreibmaschinentext und Stimm-Beeps.
- **12 Quests** – Kampf, Sammeln, Handel, Bauen/Reparieren, Erkundung und Wetter.
- **HUD** – Quest-Tracker, FPS/Frametime, HP/Food, runde Kompass-Minimap, dynamisches Fadenkreuz, Hotbar mit
  Munitionsanzeige; Inventar, Laden, Quest-Tagebuch, Einstellungen, Hauptmenü mit Live-Kamera.
- **Speichern** in `localStorage` (Quests, Inventar, HP/Food, Bauwerke, Uhrzeit, Wetter).

## Steuerung

| PC | Aktion | Smartphone |
|---|---|---|
| W A S D | Laufen | Stick links (ganz nach vorn = Sprint) |
| Maus | Umsehen | rechte Bildschirmhälfte wischen |
| Linksklick | Angreifen / Schießen / Abbauen (halten) | ⚔ |
| Rechtsklick | Platzieren / Essen / Nachladen | ▣ |
| Leertaste | Springen / Schwimmen | ⤒ |
| E | Sprechen / Truhe öffnen | 💬 |
| B | Bau-Modus Mini-Voxel ↔ Block | ▦/◆ |
| T / Enter | Chat | ✉ |
| R | Nachladen | ▣ (mit Pistole) |
| Shift | Sprinten | Stick ganz nach vorn |
| 1–9 / Mausrad | Hotbar | Hotbar antippen |
| I / Tab · J / Q · Esc | Inventar · Quests · Pause | 🎒 · 📜 · II |

**Hinweis Mehrspieler:** Monster und Quests laufen bei jedem Spieler lokal; Welt, Bauwerke, Wetter, Avatare und Chat werden geteilt. Gast-Welten werden nicht in den eigenen Spielstand gespeichert. In sehr restriktiven Netzwerken (z. B. manche Firmen-WLANs) kann WebRTC blockiert sein.

## Erste Quests

1. **Erin:** *Besiege die Ooze in der Stadt* (13 Ooze) – startet automatisch.
2. **Gustav:** *Proviant für die Reise* → *Eisen für die Schmiede*.
3. **Bruno:** *Holz für den neuen Steg* → *Licht für die Gassen* → *Repariere die Mauer*.
4. **Nimbus:** *Die Sprache des Himmels* (Regen beschwören) → *Herz des Gewitters*; danach jedes Wetter wählbar.
5. **Kira:** *Der Blick vom Nordgipfel* → *Die Oase im Süden* → *Die alten Ruinen*.

## Entwicklung

```bash
npm install
npm run dev            # http://localhost:5173/Voxel-/
npm run build          # Produktions-Build nach dist/
npm run fetch-textures # lädt das Internet-Texturpaket nach public/textures/
npm run screenshots    # Playwright-Screenshots nach docs/screenshots/ (BASE_URL setzen)
```

Deployment: `.github/workflows/deploy.yml` baut bei jedem Push auf `main` mit Vite und veröffentlicht `dist/` auf dem Branch `gh-pages` (GitHub Pages).

## Credits & Lizenzen

- Code: MIT.
- Standard-Texturen: prozedural erzeugtes „HD Micro-Voxel Pack“ (32/64/128 px), Teil dieses Projekts.
- Optionales Internet-Texturpaket: **ProgrammerArt** von deathcap – https://github.com/deathcap/ProgrammerArt –
  Lizenz **CC BY 4.0** (in den Einstellungen umschaltbar, Lizenztext in `public/textures/programmerart/`).
- Three.js (MIT), PeerJS (MIT).
