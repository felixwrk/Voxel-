# ⚓ Brisenhafen – Der Wächter der Tiefe

Ein First-Person-**Story-Action-RPG** aus Mikro-Voxeln für den Browser (PC & Smartphone),
gebaut mit **Vite + TypeScript + Three.js**. Die gesamte Welt besteht aus **0,125-m-Mikro-Voxeln (8×8×8 pro Meter)** –
Hafenstadt, alter Pfad mit Brücke, Düsterwald, Ruinen, Katakomben, Kristallgewölbe und die Arena des Bosses.

**▶ Spielen:** https://felixwrk.github.io/Voxel-/

| | |
|---|---|
| ![Stadt](docs/screenshots/v3-01-town.png) | ![Pfad](docs/screenshots/v3-02-path-bridge.png) |
| ![Düsterwald](docs/screenshots/v3-03-forest.png) | ![Ruinen](docs/screenshots/v3-04-ruins.png) |
| ![Katakomben](docs/screenshots/v3-05-catacombs.png) | ![Kristallgewölbe](docs/screenshots/v3-06-crystal-vault.png) |
| ![Boss](docs/screenshots/v3-07-boss.png) | ![Menü](docs/screenshots/v3-00-menu.png) |

<img src="docs/screenshots/v3-08-mobile.png" width="520" alt="Smartphone-Steuerung">

## Neu in Version 3.0

- **Kein Bauen/Abbauen mehr** – eine handgebaute, statische Story-Welt statt Endlos-Generator.
- **Alles in 0,125-m-Mikro-Voxeln**, vorgebacken in 32×32-m-Zonen (je 4×4 Chunks à 64³).
  Jede Zone wird in einem **Web Worker** greedy-gemesht (eine BufferGeometry pro Zone, Face-Culling, Voxel-AO pro Ecke,
  gebackenes Himmels- und Laternenlicht).
- **Instancing** für wiederkehrende Requisiten (Laternen, Fackeln, Fässer, Kisten, Büsche, Steine, Gras-Büschel);
  seltene Deko wird pro Zelle zu einem Mesh zusammengeführt. Bäume: volle 0,125-m-Details in der Nähe,
  gröberes LOD in der Ferne (dient auch als günstiger Schattenwerfer).
- **Shader:** Voxel-AO, HD-Texturen (Nearest + Mipmaps) mit Mikro-Rauschen pro Mini-Voxel, Rim-/Fresnel-Licht,
  warm/kalt-Kontrast, weiche God Rays, Himmels-Shader mit wandernden Wolken, Wasser-Shader, Nebel pro Gebiet
  (Stadt, Wald, Dungeon, Boss-Arena) und pro Tageszeit/Wetter.
- **Performance:** eine einzige Sonne/Mond-DirectionalLight mit Shadow-Map (1024 mobil / 2048 Desktop, 30 Hz),
  Laternen über gebackenes Licht + Emissive + Glow (ein Draw Call), keine Point Lights, Charaktere als
  Skinned Mesh (ein Draw Call pro Figur), Distanz- und Frustum-Culling, Pixel-Ratio max. 1,5 (mobil 1,25),
  Qualitätsstufen + automatische FPS-Anpassung, Draw-Call-Anzeige im FPS-Overlay.
- **Story:** Marla → Hauptfrau Erin → Gustav → Pfad & Düsterwald → Ruinen (rostiger Schlüssel) → Katakomben
  (Skelett-Wächter, Kristallschlüssel) → Kristallgewölbe (Siegel der Tiefe) → **Boss „Der Wächter der Tiefe“**.
- **Boss-Kampf:** Lebensbalken oben, angekündigter Bodenschlag, Kristallsplitter-Salven, Schockwelle nach dem Sprung,
  Erschöpfungsphase (Kern glüht → doppelter Schaden), Phase 2 unter 50 %, Sieges-Sequenz, Belohnungs-Screen und Portal nach Hause.
- **Kampf:** Schwert mit 3er-Kombo, Blocken (Ausdauer), Ausweichrolle mit Unverwundbarkeit, Steinschloss-Pistole
  (7 Schuss, Nachladen, Munition), Heiltränke.
- **UI:** Live-3D-Porträt mit HP, Ausdauer und Questziel oben links, runde Minimap mit Questmarker (im Dungeon
  automatisch als Grundriss), kompakte 3-Slot-Hotbar, Quest-Marker in der Welt, große Karte [M].
- **Mobil:** Joystick links, Umsehen rechts, Knöpfe für Angriff/Schuss, Ausweichen, Springen, Blocken,
  Interagieren, Heiltrank und Nachladen.
- Mehrspieler (PeerJS, kostenlos): Mitspieler sehen sich gegenseitig, inkl. Chat.

## Steuerung

| PC | Aktion | Handy |
|---|---|---|
| WASD / Maus | Laufen / Umsehen | Stick links / rechts wischen |
| Shift | Sprinten (Ausdauer) | Stick ganz nach vorn |
| Linksklick | Schwert-Kombo / Schießen | ⚔ |
| Rechtsklick / F halten | Blocken | 🛡 |
| Q / Strg | Ausweichrolle | ⤳ |
| Leertaste | Springen | ⤒ |
| R | Nachladen | ↻ |
| H | Heiltrank | 🧪 |
| E | Sprechen / Truhe / Tor | 💬 |
| 1–3, Mausrad | Schwert · Pistole · Trank | Hotbar antippen |
| M / J / T / Esc | Karte / Tagebuch / Chat / Pause | 📜 ✉ II |

## Entwicklung

```bash
npm install
npm run dev            # http://localhost:5173/Voxel-/
npm run build          # Produktions-Build nach dist/
npm run screenshots    # Playwright-Screenshots: node scripts/screenshots.mjs <url> docs/screenshots
```

Aufbau: `worlddef.ts` (handgebaute Welt aus Brushes + Terrain), `town.ts` / `wb.ts` (Stadt-Baukasten),
`mesher.ts` + `mesher.worker.ts` (Greedy-Meshing der Zonen), `voxworld.ts` (Streaming, Kollision, Props),
`lighting.ts` (Shader), `story.ts`, `entities.ts` (NPCs, Gegner, Boss), `boss.ts`, `game.ts`, `ui.ts`.

Deployment: `.github/workflows/deploy.yml` baut bei jedem Push auf `main` und veröffentlicht `dist/` auf `gh-pages`.

## Credits & Lizenzen

- Code: MIT.
- Texturen: prozedural erzeugtes „HD Micro-Voxel Pack“, Teil dieses Projekts.
- Optionales Internet-Texturpaket: **ProgrammerArt** von deathcap – CC BY 4.0.
- Three.js (MIT), PeerJS (MIT).
