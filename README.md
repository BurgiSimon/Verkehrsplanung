# Kreiselglück

Ein gemütliches Verkehrsspiel im Browser. Du baust einem Schweizer Dorf Strassen, Kreisel, Brücken und Ampeln, Buslinien, Gleise und Bahnhöfe, damit alle entspannt zur Arbeit, zur Bäckerei, ins Café und in die Badi kommen, mit dem Auto, zu Fuss, mit dem Bus oder mit der Bahn. Es gibt kein Game Over: Staus drücken nur die Stimmung. Wer Ziele mag, spielt Missionen mit Frist und Sternen.

Inspiriert vom Verkehrsplaner-Spiel *Trafficity* (Onramp Games), mit eigener Spielidee, eigener Grafik und eigenem Regelwerk.

![Kreiselglück](public/icons/og.png)

| | | |
| --- | --- | --- |
| ![Das ganze Dorf mit Bahnlinie](docs/screenshots/01-overview.webp) | ![Buslinie und Haltestellen](docs/screenshots/02-village-bus.webp) | ![Regionalbahn im Bahnhof, Schranken zu](docs/screenshots/03-station-train.webp) |
| Das Dorf mit Bahnlinie und Übergängen | Buslinie mit Haltestellen | Regionalbahn im Bahnhof |
| ![Linien-Werkzeug](docs/screenshots/04-lines-panel.webp) | ![Abend](docs/screenshots/05-evening.webp) | ![Winter](docs/screenshots/06-winter.webp) |
| Linien planen | Abend | Winter |
| ![Statistik](docs/screenshots/07-stats.webp) | ![Missionen](docs/screenshots/08-missions.webp) | ![Handy](docs/screenshots/09-phone.webp) |
| Statistik mit Verkehrsmitteln | Missionen | Auf dem Handy |

## Spielen

| Aktion | Maus / Tastatur | Touch |
| --- | --- | --- |
| Strasse bauen | Ziehen mit linker Taste | Mit einem Finger ziehen |
| Feld entfernen | Rechtsklick (oder Werkzeug «Abriss») | Werkzeug «Abriss» |
| Karte verschieben | Rechte/mittlere Taste ziehen, Leertaste + ziehen, Pfeiltasten/WASD | Zwei Finger |
| Zoomen | Mausrad, `+` / `−`, `0` = ganze Karte | Zwei Finger auseinander |
| Werkzeuge | `1` Strasse · `2` Hauptstrasse · `3` Kreisel · `4` Ampel · `5` Baum · `6` Abriss · `7` Park · `8` Haltestelle · `9` Linie · `R` Gleis · `B` Bahnhof | Werkzeugleiste (auf schmalen Bildschirmen in Gruppen) |
| Infos zu Haus, Laden, Auto, Bus, Zug, Ampel, Übergang | Anklicken | Antippen |
| Pause / Verkehrsansicht / Menü | Leertaste / `V` / `Esc` | Knöpfe oben |
| Rückgängig | `Strg+Z` (Mac: `⌘Z`) | «Rückgängig» |

### Regeln in Kürze

- Jedes Haus ist eine **Familie** mit Personen, Autos und Arbeitsplätzen. Sie fährt zur Arbeit und wünscht sich Fahrten zu Läden (Sprechblase). Eine Hin- und Rückfahrt bringt ein **Herz** und ein paar **Franken**.
- Herzen bringen **Stufen**: Stufe 2 Kreisel, Parks und Café, Stufe 3 Brücken, Hauptstrassen, Hofladen und ein Betrieb, Stufe 4 Ampeln, Bushaltestellen, Linien und Post, Stufe 5 Tunnel und Badi, Stufe 6 Gleise, Bahnhöfe und Bibliothek, Stufe 7 Schule, Stufe 8 ein Betrieb, Stufe 9 Arztpraxis, Stufe 10 Markt, danach weitere Filialen und Betriebe.
- **Unterwegs:** Kurze Wege gehen die Leute zu Fuss, sonst wählen sie zwischen Auto, Bus und Bahn nach Weg, Wartezeit und Fahrzeit. Bis zur Haltestelle gehen sie höchstens fünf Felder.
- **Läden** haben Öffnungszeiten und Platz für eine bestimmte Zahl Leute. Ist ein Laden voll, stehen sie an und geben nach einer Weile auf. Ausbauen bringt mehr Platz und Ware. **Betriebe** haben knappe Parkplätze: Pendler, die keinen finden, kehren um.
- **Bus und Bahn:** Haltestellen stehen an geraden Strassen, Bahnhöfe an geraden Gleisen. Mit dem Werkzeug «Linie» tippt man Haltestellen oder Bahnhöfe der Reihe nach an. Fahrzeuge kosten Betrieb pro Tag, Billette bringen Geld zurück. Die Regionalbahn hält an jedem Bahnhof an ihrer Strecke. An Bahnübergängen schliessen Schranken; eine Überführung hebt die Strasse über die Gleise.
- **Einfahrten:** Rechts rein, rechts raus; Durchgangsverkehr hat Vortritt.
- **Kreuzungen:** An normalen Kreuzungen halten alle kurz an, und wer zuerst da ist, fährt zuerst. Im Kreisel haben Autos im Kreis Vortritt, der Verkehr fliesst ohne Halt. Ampeln haben einstellbare Grünphasen.
- **Ware:** Läden verkaufen Ware. Lieferwagen kommen über den **Ortseingang** (blaues Ortsschild am Kartenrand). Ein leerer Laden verdient nichts.
- **Stimmung:** Lange Fahrten und Wartezeiten drücken die Stimmung. Unter 40 % zieht niemand mehr zu. Bäume beim Haus helfen.
- Drei Landschaften (Flusstal, Seeufer, Bergtal), drei Grössen, Startnummer für identische Landschaften, freies Bauen ohne Geldgrenze.
- **Missionen:** neun feste Karten mit Zielen, Frist und bis zu drei Sternen. Im freien Spiel gibt es **Tagesaufgaben** mit Belohnung und **Ereignisse** (Schnee, Baustelle, Fest).
- Abzeichen, Statistik pro Tag mit Verkehrsmitteln, Fahrtenbuch pro Haus, Verkehrsansicht mit Stau-Heatmap.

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
| `npm test` | Unit-Tests (Vitest): Geometrie, Kartengenerator, Routing, Verkehr, Bus und Bahn, Speicherstände |
| `npm run e2e` | Baut zuerst (`build:single`) und testet dann End-to-End (Playwright) auf Desktop- und Handy-Viewport gegen `npm run preview`: Spiel, Offline-Betrieb, Einzeldatei im abgeschotteten Frame |
| `npm run survey` | Stau-Erhebung über viele Karten (Vitest, `tests/bench`), gibt die Messwerte aus |
| `npm run icons` | App-Icons aus `public/icons/favicon.svg` rendern |
| `node scripts/make-og.mjs` | Vorschaubild `public/icons/og.png` (1200×630) aus einer echten Spielszene; braucht `npm run preview` |

Für `npm run e2e`, `npm run icons` und `make-og` kann mit `PW_CHROMIUM=/pfad/zu/chrome` ein vorhandenes Chromium verwendet werden.

Die Versionsnummer aus `package.json` steht unten im Hauptmenü.

## Architektur

```
src/
  core/        Spiellogik ohne DOM (in Node testbar)
    constants.ts   Spielwerte: Kosten, Stufen, Dienste, Fahrzeuge
    geometry.ts    Spurpfade pro Feld (Ein-/Ausfahrkante), Kreisel-Pfade, Konflikttabelle
    mapgen.ts      Landschaften mit Fluss/See/Bergen, Startgebiet, Ortseingang
    routing.ts     Dijkstra mit Stau-Gedächtnis und Kreuzungskosten
    traffic.ts     Fahrzeugbewegung, Kolonnenfahren, Kreuzungsfreigaben, Ampeln, Kreisel, Bahnübergänge
    people.ts      Familien, Arbeitswege, Wahl des Verkehrsmittels, Fusswege, Schlangen vor Läden
    transit.ts     Haltestellen, Buslinien, Busse und Fahrgäste
    rail.ts        Gleisnetz, Züge, Regionalbahn, Schranken
    quests.ts, missions.ts  Tagesaufgaben, Ereignisse, Missionen mit Sternen
    game.ts        Spielzustand, Bauen, Rückgängig, Wirtschaft, Stufen
    buildings.ts, achievements.ts, save.ts (Format 3, Validierung, Migration von Format 1 und 2, Export)
  render/      Canvas-Darstellung
    camera.ts      Zoom und Verschieben; passt die Karte neben die Tafeln darüber ein (Ziele, Einführung)
    chunks.ts      Statische Welt in Kacheln (8×8 bis 1×1 Felder, je nach Zoom), mit Pixelbudget zwischengespeichert
    renderer.ts    Fahrzeuge, Tag/Nacht, Jahreszeiten, Partikel, Overlays, Auswahl
    sprites.ts     Häuser, Läden, Betriebe, Parks, Ortseingang, Bäume, Berge, Strassen, Haltestellen, Fahrzeuge
    railway.ts     Gleise, Bahnhöfe, Schranken, Züge
  ui/          Oberfläche: app.ts (Statusleiste, Dialoge, Infopanel, Einführung), input.ts, i18n.ts (DE/EN), icons.ts
  audio/       Web-Audio-Musik und Geräusche (synthetisiert, keine Audiodateien)
public/        Manifest, Icons
scripts/       Einzeldatei-Build, Vorlage und Precache-Liste für den Service Worker, App-ID und Vorschau-Links, Icons und Vorschaubild
tests/unit     Vitest
tests/e2e      Playwright
```

Die Simulation läuft mit festem Zeitschritt (30 Hz) und ist unabhängig von der Bildrate. Sie meldet Ereignisse (Geräusche, Herzen, Meldungen, geänderte Felder) an die Oberfläche; der Kern kennt weder DOM noch Canvas.

**Verkehrsmodell:** Jedes Strassenfeld wird auf einem vorberechneten Spurpfad befahren, gewählt nach Ein- und Ausfahrkante (Rechtsverkehr). Fahrzeuge halten Abstand zum Vordermann. Auf Strassen mit Hauseinfahrten hat der Durchgangsverkehr Vortritt; Einfahrten werden nach dem Prinzip «rechts rein, rechts raus» genutzt, gewendet wird an Kreuzungen, in Kreiseln oder am Ende von Sackgassen (die Routensuche läuft dafür über Feld und Fahrtrichtung). Kreuzungsfelder brauchen eine Freigabe: Wer zuerst wartet, fährt zuerst, sofern kein kreuzendes Fahrzeug die Konfliktstelle noch vor sich hat, die Ausfahrt frei ist und die nächste Kreuzung nicht blockiert ist. Wer eine Kreuzung freigegeben bekommt, belegt eine direkt folgende Kreuzung oder Einfahrtsstrasse gleich mit, damit niemand mitten in einer Kreuzung stehen bleibt. Spuren trennen sich dort, wo sich die Spurpfade trennen: Wer rechts abbiegt, wartet nicht hinter einem Linksabbieger. Wer lange wartet, reserviert seine Fahrt; solche Reservierungen halten nur Fahrzeuge auf, die in die Kreuzung hineinwollen, nie eines, das schon drinsteht oder ihr gerade Platz macht. Ein Auto an seiner Einfahrt stellt sich zugleich an der nächsten Kreuzung an und reserviert nach 20 Sekunden ebenso. Wenden mitten auf einer normalen Kreuzung kreuzt jede andere Fahrt, darum rechnet die Routensuche es teurer, und auf einer Sackgasse mit Einfahrt wartet das wendende Auto auf das ausfahrende. Kreisel geben Fahrzeugen im Ring Vortritt; wer die Haltelinie vor dem Ring schon überfahren hat, fährt ein, und der Ring lässt ihn hinein. An einer gemeinsamen Ausfahrt reihen sich Fahrzeuge aus verschiedenen Einfahrten hintereinander ein. Wer an einer Kreuzung lange feststeckt, sucht sich einen Umweg über eine andere Ausfahrt, und blockierte Freigaben verfallen. Wer länger als 8 Sekunden im Stau steht, hupt (Sprechblase mit Ausrufezeichen). Verkeilt sich trotzdem etwas, zwängt sich nach 24 Sekunden ein Fahrzeug halbtransparent durch. `npm run survey` lässt Dörfer planlos wachsen, wie ein eiliger Spieler sie bauen würde, und zählt das: Über 120 solche Dörfer (kleine, mittlere und grosse, je 40 Spielminuten) geschieht es rund 56 Mal, also etwa in jedem zweiten Dorf einmal; ohne die Verkehrskorrekturen von Version 1.1 waren es rund 100 Mal. Wer zu Hause keine Lücke findet, verschiebt die Fahrt, und bei schlechter Stimmung wird seltener gefahren. Der Belastungstest in `tests/unit/sim.test.ts` prüft Durchsatz, Abstände und dass Kreisel schneller sind als normale Kreuzungen; `tests/unit/roundabout.test.ts` prüft, dass in vollen Kreiseln kein Auto über ein anderes fährt.

## Speicherstände

- Automatisches Speichern alle 10 Sekunden (echte Zeit, auch bei wenigen Bildern pro Sekunde), beim Wechsel in einen anderen Tab oder ein anderes Fenster und beim Verlassen der Seite (`localStorage`, Schlüssel `kreiselglueck:save:v2`).
- Es speichert immer nur ein Tab: Der zuletzt geöffnete übernimmt (`kreiselglueck:owner`, gemeldet über das `storage`-Ereignis und einen `BroadcastChannel`). Ältere Tabs pausieren mit einem Hinweis und laden auf Wunsch den neusten Stand. Starten mehrere Tabs gleichzeitig, entscheidet der gespeicherte Besitzer, sodass genau einer weiterspeichert.
- Klappt das Speichern nicht (Speicher voll, Speichern blockiert, abgeschotteter Frame ohne Host), sagt das Spiel das einmal deutlich und bietet den Export an. Die Fehlerseite verspricht dann kein gespeichertes Dorf, sondern zeigt den Spielstand zum Kopieren.
- Ein unlesbarer Spielstand wird gesichert (`kreiselglueck:save:backup`). Passt die Sicherung nicht mehr in den Speicher, bleibt er stehen, bis man ihn kopiert oder verwirft.
- Neues Dorf und Import fragen nach, wenn im aktuellen Dorf schon gebaut wurde, Geld ausgegeben oder eine Stufe erreicht ist, und legen es als «Vorheriges Dorf» ab (`kreiselglueck:save:prev`). Im Dialog Spielstand lässt es sich zurückholen. Ein Dorf, das man nur angeschaut hat, verdrängt kein anderes aus diesem Platz; würde ein Dorf verdrängt, nennt die Rückfrage es.
- Abzeichen gehören zum Spieler, nicht zum Dorf (`kreiselglueck:badges`). Bestehende Spielstände geben ihre Abzeichen beim Start dazu.
- Spielstände des Prototyps (`kreiselglueck-v1`) werden beim Laden übernommen.
- Seit 2.0 speichert das Spiel im Format 3 (mit Gleisen, Haltestellen, Linien, Familien, Aufgaben und Missionen) unter demselben Schlüssel. Dörfer aus 1.x (Format 2) werden übernommen; ihre Familien werden beim Laden neu gebildet.
- Menü → Spielstand: Export als Text (zum Sichern oder Gerätewechsel) und Import mit Prüfung.
- In eingebetteten Frames mit Host-API (`window.claude.hot`) bewahrt der Host Dorf und Einstellungen auf.

## Deployment

Der Build in `dist/` ist statisch und nutzt relative Pfade (`base: './'`). Er läuft auf jedem Webserver und in Unterordnern. Der Workflow `.github/workflows/ci.yml` führt bei jedem Push und Pull Request Typprüfung, Build, Unit-Tests und End-to-End-Tests aus. Nur wenn alles grün ist, veröffentlicht er einen Push auf `main` auf GitHub Pages.

Mit `SITE_URL=https://…/ npm run build` bekommen die Vorschau-Links (`og:image`, `og:url`) absolute Adressen, und das Manifest bekommt eine feste App-ID: den Pfad der Seite, also dieselbe ID, die Browser bisher aus `start_url` abgeleitet haben. Installierte Apps bleiben so dieselbe App. Der Pages-Workflow setzt `SITE_URL` automatisch.

Über HTTPS installiert sich das Spiel als Progressive Web App: Schon beim ersten Besuch lädt der Service Worker das ganze Spiel in den Cache, danach läuft es offline. Online kommt die Seite trotzdem immer vom Server, auch eine Weiterleitung nach einem Umzug der Seite; die gespeicherte Kopie springt nur offline oder bei Serverfehlern ein. Der Build schreibt dafür `dist/sw.js` mit der Liste aller Dateien und einem Cache-Namen aus ihrem Inhalt. Nach einem neuen Deployment übernimmt beim nächsten Start die neue Version, alte Caches werden gelöscht; ein noch offenes Spiel meldet, dass eine neue Version bereit ist. In eingebetteten Frames (iframes) und im Einzeldatei-Build wird kein Service Worker registriert; die Einzeldatei lädt nichts nach.

## Barrierefreiheit

Alle Knöpfe sind per Tastatur erreichbar und beschriftet. Dialoge nutzen das native `<dialog>`-Element (Fokus, `Esc`). Meldungen werden per `aria-live` vorgelesen. «Weniger Bewegung» folgt der Systemeinstellung und lässt sich umschalten. Wichtige Zustände sind nicht nur farbig, sondern auch über Symbole erkennbar.

## Credits

- Schriften: Fredoka und Nunito (SIL Open Font License), eingebunden über Fontsource.
- Musik und Geräusche werden im Browser erzeugt.
