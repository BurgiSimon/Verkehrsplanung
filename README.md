# Kreiselglück

Ein gemütliches Verkehrsspiel im Browser. Du baust einem Schweizer Dorf Strassen, Kreisel, Brücken und Ampeln, damit alle entspannt zur Bäckerei, ins Café und an den See kommen. Es gibt kein Game Over: Staus drücken nur die Stimmung.

Inspiriert vom Verkehrsplaner-Spiel *Trafficity* (Onramp Games), mit eigener Spielidee, eigener Grafik und eigenem Regelwerk.

![Kreiselglück](public/icons/og.png)

## Spielen

| Aktion | Maus / Tastatur | Touch |
| --- | --- | --- |
| Strasse bauen | Ziehen mit linker Taste | Mit einem Finger ziehen |
| Feld entfernen | Rechtsklick (oder Werkzeug «Abriss») | Werkzeug «Abriss» |
| Karte verschieben | Rechte/mittlere Taste ziehen, Leertaste + ziehen, Pfeiltasten/WASD | Zwei Finger |
| Zoomen | Mausrad, `+` / `−`, `0` = ganze Karte | Zwei Finger auseinander |
| Werkzeuge | `1` Strasse · `2` Hauptstrasse · `3` Kreisel · `4` Ampel · `5` Baum · `6` Abriss | Werkzeugleiste |
| Infos zu Haus, Laden, Auto, Ampel | Anklicken | Antippen |
| Pause / Verkehrsansicht / Menü | Leertaste / `V` / `Esc` | Knöpfe oben |
| Rückgängig | `Strg+Z` | «Zurück» |

### Regeln in Kürze

- Häuser wünschen sich Fahrten zu Läden (Sprechblase). Eine Hin- und Rückfahrt bringt ein **Herz** und ein paar **Franken**.
- Herzen bringen **Stufen**: Stufe 2 Kreisel und Café, Stufe 3 Brücken, Hauptstrassen und Hofladen, Stufe 4 Ampeln und Post, Stufe 5 Badi, Stufe 6 Bibliothek, danach weitere Filialen.
- **Einfahrten:** Rechts rein, rechts raus; Durchgangsverkehr hat Vortritt.
- **Kreuzungen:** An normalen Kreuzungen gilt Rechtsvortritt, alle halten kurz an. Im Kreisel haben Autos im Kreis Vortritt, der Verkehr fliesst ohne Halt. Ampeln haben einstellbare Grünphasen.
- **Ware:** Läden verkaufen Ware. Lieferwagen kommen über den **Ortseingang** (blaues Ortsschild am Kartenrand). Ein leerer Laden verdient nichts.
- **Stimmung:** Lange Fahrten und Wartezeiten drücken die Stimmung. Unter 40 % zieht niemand mehr zu. Bäume beim Haus helfen.
- Drei Landschaften (Flusstal, Seeufer, Bergtal), drei Grössen, Startnummer für identische Landschaften, freies Bauen ohne Geldgrenze.
- 16 Abzeichen, Statistik pro Tag, Fahrtenbuch pro Haus, Verkehrsansicht mit Stau-Heatmap.

## Entwicklung

Voraussetzung: Node.js 22.

```bash
npm install
```

```bash
npm run dev
```

| Befehl | Zweck |
| --- | --- |
| `npm run dev` | Entwicklungsserver mit Hot Reload |
| `npm run build` | Typprüfung und Produktions-Build nach `dist/` |
| `npm run preview` | Build lokal auf Port 4173 ausliefern |
| `npm run build:single` | Zusätzlich `dist-single/kreiselglueck.html`: eine einzige Datei mit eingebettetem Skript, Stil und Schriften, für eingebettete Frames oder zum Öffnen per Doppelklick |
| `npm run typecheck` | TypeScript (strict) für App, Tests und Konfiguration |
| `npm test` | Unit-Tests (Vitest): Geometrie, Kartengenerator, Routing, Verkehr, Speicherstände |
| `npm run e2e` | End-to-End-Tests (Playwright) auf Desktop- und Handy-Viewport gegen `npm run preview` |
| `npm run icons` | App-Icons aus `public/icons/favicon.svg` rendern |

Für `npm run e2e` und `npm run icons` kann mit `PW_CHROMIUM=/pfad/zu/chrome` ein vorhandenes Chromium verwendet werden.

## Architektur

```
src/
  core/        Spiellogik ohne DOM (in Node testbar)
    constants.ts   Spielwerte: Kosten, Stufen, Dienste, Fahrzeuge
    geometry.ts    Spurpfade pro Feld (Ein-/Ausfahrkante), Kreisel-Pfade, Konflikttabelle
    mapgen.ts      Landschaften mit Fluss/See/Bergen, Startgebiet, Ortseingang
    routing.ts     Dijkstra mit Stau-Gedächtnis und Kreuzungskosten
    traffic.ts     Fahrzeugbewegung, Kolonnenfahren, Kreuzungsfreigaben, Ampeln, Kreisel
    game.ts        Spielzustand, Bauen, Rückgängig, Wirtschaft, Stufen, Ereignisse
    achievements.ts, save.ts (Version 2, Validierung, Migration von Version 1, Export)
  render/      Canvas-Darstellung
    camera.ts      Zoom und Verschieben
    chunks.ts      Statische Welt in 8×8-Feld-Kacheln, pro Zoomstufe zwischengespeichert
    renderer.ts    Fahrzeuge, Tag/Nacht, Jahreszeiten, Partikel, Overlays, Auswahl
    sprites.ts     Häuser, Läden, Ortseingang, Bäume, Berge, Strassen, Fahrzeuge
  ui/          Oberfläche: app.ts (Statusleiste, Dialoge, Infopanel, Einführung), input.ts, i18n.ts (DE/EN), icons.ts
  audio/       Web-Audio-Musik und Geräusche (synthetisiert, keine Audiodateien)
public/        Manifest, Service Worker, Icons
tests/unit     Vitest
tests/e2e      Playwright
```

Die Simulation läuft mit festem Zeitschritt (30 Hz) und ist unabhängig von der Bildrate. Sie meldet Ereignisse (Geräusche, Herzen, Meldungen, geänderte Felder) an die Oberfläche; der Kern kennt weder DOM noch Canvas.

**Verkehrsmodell:** Jedes Strassenfeld wird auf einem vorberechneten Spurpfad befahren, gewählt nach Ein- und Ausfahrkante (Rechtsverkehr). Fahrzeuge halten Abstand zum Vordermann. Auf Strassen mit Hauseinfahrten hat der Durchgangsverkehr Vortritt; Einfahrten werden nach dem Prinzip «rechts rein, rechts raus» genutzt, gewendet wird an Kreuzungen, in Kreiseln oder am Ende von Sackgassen (die Routensuche läuft dafür über Feld und Fahrtrichtung). Kreuzungsfelder brauchen eine Freigabe: Wer zuerst wartet, fährt zuerst, sofern kein kreuzendes Fahrzeug die Konfliktstelle noch vor sich hat, die Ausfahrt frei ist und die nächste Kreuzung nicht blockiert ist. Kreisel geben Fahrzeugen im Ring Vortritt. Wer an einer Kreuzung lange feststeckt, sucht sich einen Umweg über eine andere Ausfahrt, und blockierte Freigaben verfallen. Wer länger als 8 Sekunden im Stau steht, hupt (Sprechblase mit Ausrufezeichen). Verkeilt sich trotzdem etwas, zwängt sich nach 24 Sekunden ein Fahrzeug halbtransparent durch. Gemessen über 15 Karten mit planlos auf 55 Familien gewachsenen Dörfern geschieht das im Schnitt rund zehnmal in 40 Spielminuten, fast nur in der Endphase mit voller Auslastung. Wer zu Hause keine Lücke findet, verschiebt die Fahrt, und bei schlechter Stimmung wird seltener gefahren. Der Belastungstest in `tests/unit/sim.test.ts` prüft Durchsatz, Abstände und dass Kreisel schneller sind als Rechtsvortritt-Kreuzungen.

## Speicherstände

- Automatisches Speichern alle 10 Sekunden (echte Zeit, auch bei wenigen Bildern pro Sekunde), beim Wechsel in einen anderen Tab oder ein anderes Fenster und beim Verlassen der Seite (`localStorage`, Schlüssel `kreiselglueck:save:v2`).
- Es speichert immer nur ein Tab: Der zuletzt geöffnete übernimmt (`kreiselglueck:owner`, gemeldet über das `storage`-Ereignis und einen `BroadcastChannel`). Ältere Tabs pausieren mit einem Hinweis und laden auf Wunsch den neusten Stand. Starten mehrere Tabs gleichzeitig, entscheidet der gespeicherte Besitzer, sodass genau einer weiterspeichert.
- Klappt das Speichern nicht (Speicher voll, Speichern blockiert, abgeschotteter Frame ohne Host), sagt das Spiel das einmal deutlich und bietet den Export an. Die Fehlerseite verspricht dann kein gespeichertes Dorf, sondern zeigt den Spielstand zum Kopieren.
- Ein unlesbarer Spielstand wird gesichert (`kreiselglueck:save:backup`). Passt die Sicherung nicht mehr in den Speicher, bleibt er stehen, bis man ihn kopiert oder verwirft.
- Neues Dorf und Import fragen nach, wenn im aktuellen Dorf schon gebaut wurde, Geld ausgegeben oder eine Stufe erreicht ist, und legen es als «Vorheriges Dorf» ab (`kreiselglueck:save:prev`). Im Dialog Spielstand lässt es sich zurückholen. Ein Dorf, das man nur angeschaut hat, verdrängt kein anderes aus diesem Platz; würde ein Dorf verdrängt, nennt die Rückfrage es.
- Abzeichen gehören zum Spieler, nicht zum Dorf (`kreiselglueck:badges`). Bestehende Spielstände geben ihre Abzeichen beim Start dazu.
- Spielstände des Prototyps (`kreiselglueck-v1`) werden beim Laden übernommen.
- Menü → Spielstand: Export als Text (zum Sichern oder Gerätewechsel) und Import mit Prüfung.
- In eingebetteten Frames mit Host-API (`window.claude.hot`) bewahrt der Host Dorf und Einstellungen auf.

## Deployment

Der Build in `dist/` ist statisch und nutzt relative Pfade (`base: './'`). Er läuft auf jedem Webserver und in Unterordnern. Der Workflow `.github/workflows/pages.yml` veröffentlicht ihn bei jedem Push auf `main` auf GitHub Pages; `.github/workflows/ci.yml` führt Typprüfung, Unit-Tests, Build und End-to-End-Tests aus.

Über HTTPS installiert sich das Spiel als Progressive Web App und funktioniert danach offline. In eingebetteten Frames (iframes) wird kein Service Worker registriert.

## Barrierefreiheit

Alle Knöpfe sind per Tastatur erreichbar und beschriftet. Dialoge nutzen das native `<dialog>`-Element (Fokus, `Esc`). Meldungen werden per `aria-live` vorgelesen. «Weniger Bewegung» folgt der Systemeinstellung und lässt sich umschalten. Wichtige Zustände sind nicht nur farbig, sondern auch über Symbole erkennbar.

## Credits

- Schriften: Fredoka und Nunito (SIL Open Font License), eingebunden über Fontsource.
- Musik und Geräusche werden im Browser erzeugt.
