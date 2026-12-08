# Kreiselglück

Ein gemütliches Verkehrsspiel im Browser. Im **Dorfjahr** wächst ein Schweizer Dorf zwölf Tage lang von selbst: Häuser und Ziele gehören zu farbigen Quartieren, Bestellungen hängen als Zettel am Brett, und du verbindest alles mit dem, was der Werkhof hergibt. In der Spielart **Gemütlich** baust du dem Dorf Strassen, Kreisel, Brücken und Ampeln, Buslinien, Gleise und Bahnhöfe, damit alle entspannt zur Arbeit, zur Bäckerei, ins Café und in die Badi kommen, mit dem Auto, zu Fuss, mit dem Bus oder mit der Bahn. Es gibt kein Game Over: In «Gemütlich» drücken Staus nur die Stimmung, im Dorfjahr kostet ein Ruhetag Bestellungen und Sterne. Wer Ziele mag, spielt Missionen mit Frist und Sternen.

Inspiriert vom Verkehrsplaner-Spiel *Trafficity* (Onramp Games), mit eigener Spielidee, eigener Grafik und eigenem Regelwerk.

![Kreiselglück](public/icons/og.png)

| | | |
| --- | --- | --- |
| ![Dorfjahr am sechsten Tag: vier farbige Quartiere, Zettel an den Brettern, oben das Jahresband, unten der Werkhof](docs/screenshots/01-dorfjahr.webp) | ![Gemeindeversammlung mit zwei Stimmzetteln: Ampeln oder Busse](docs/screenshots/02-gemeindeversammlung.webp) | ![Dorfchronik eines Jahres ohne Ruhetag mit drei Sternen](docs/screenshots/03-dorfchronik.webp) |
| Dorfjahr: Quartiere, Bretter und Werkhof | Gemeindeversammlung am Morgen | Dorfchronik mit drei Sternen |
| ![Nahaufnahme: gefaltete Zettel an Café und Post, an der Badi ohne Strasse ein volles Brett mit dem Geduld-Balken](docs/screenshots/04-zettel.webp) | ![Nacht im Dorfjahr mit beleuchteten Fenstern, Scheinwerfern und der Regionalbahn](docs/screenshots/05-nacht.webp) | ![Wintertag mit Schnee und zugefrorenem See, rundherum das Nebelmeer](docs/screenshots/06-winter.webp) |
| Zettel, gefaltete Zettel und Geduld | Nacht im Dorf | Winter am Nebelmeer |
| ![«Gemütlich»: gewachsenes Dorf mit Kreiseln, Buslinie und der Regionalbahn im Bahnhof](docs/screenshots/07-gemuetlich.webp) | ![«Gemütlich»: das Linien-Werkzeug mit Bus 1 und seiner Strecke](docs/screenshots/08-linien.webp) | ![Dorfjahr auf dem Handy](docs/screenshots/09-handy.webp) |
| «Gemütlich» mit Bus und Bahn | Linien planen | Auf dem Handy |

## Spielen

Kreiselglück hat drei Spielarten. Beim ersten Besuch beginnt ein Dorfjahr; unter Menü → Neues Dorf wählst du die Spielart für das nächste Dorf.

- **Dorfjahr:** Zwölf Tage lang wächst das Dorf von selbst. Häuser fahren zu Zielen ihrer eigenen Farbe, gebaut wird mit Teilen aus dem Werkhof, und jeden Morgen stimmt die Gemeindeversammlung über Nachschub ab. Am Ende erzählt die Dorfchronik, wie das Jahr war. Mit dem Schalter «Herausforderung» beendet schon der erste Ruhetag das Jahr.
- **Gemütlich:** das Spiel von Version 2.0 mit Stufen, Franken, Abzeichen und Einführung, Tagesaufgaben und Ereignissen. Missionen spielen nach diesen Regeln.
- **Freies Bauen:** alles freigeschaltet, unbegrenzte Kasse, keine Abzeichen.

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

#### Dorfjahr

- **Quartiere:** Jedes Haus und jedes Ziel gehört zu einem Quartier mit eigener Farbe und eigenem Zeichen: Rüebli (orange, Punkt), Gletscher (hellblau, Welle), Alpenrose (rosa, Dreieck), Matte (hellgrün, Quadrat), Flieder (lila, Blume) und Bergsee (türkis, Raute). Das Startdorf ist das erste Quartier, im Lauf des Jahres kommen vier weitere dazu. Häuser fahren nur zu Zielen ihrer eigenen Farbe.
- **Kalender:** Das Jahr hat zwölf Tage, drei pro Jahreszeit. Ab dem zweiten Tag eröffnet jeden Tag ein neues Ziel; am Abend davor zeigt um 20:00 ein **Baugespann**, wo. Neue Häuser ziehen tagsüber von selbst zu, ein neues Quartier kommt gleich mit seinen ersten Häusern. Im Winter schneit es manchmal, dann sind alle langsamer; Baustellen und Feste gibt es im Dorfjahr nicht. Das **Jahresband** oben zeigt die Tage, die nächste Gemeindeversammlung, das nächste Ziel, sobald sein Baugespann steht, und neue Quartiere.
- **Zettel und Herzen:** Offene Ziele sammeln Bestellungen als Zettel an einem Brett. Die Häuser des Quartiers schicken von selbst jemanden los, sobald eine Strasse sie verbindet; ein gefalteter Zettel heisst, dass jemand unterwegs ist. Das Brett hängt vorne am Ziel; weit herausgezoomt zeigt ein Zeichen darüber, wie viele Zettel warten. Jede erfüllte Bestellung bringt ein **Herz**. Franken gibt es im Dorfjahr nicht.
- **Geduld und Ruhetag:** Der Balken am unteren Rand des Bretts steigt nur, solange das Brett voll ist und ein Zettel wartet, zu dem niemand unterwegs ist, und schneller, je mehr solche Zettel über das Brett hinaus hängen. Sind alle Zettel unterwegs, hält er; ist ein Haken frei oder hat das Ziel geschlossen, sinkt er. Ist er voll, hält das Ziel **Ruhetag**: Es nimmt wartende Zettel ab, bis wieder zwei Haken frei sind, und diese Bestellungen gehen verloren. Zettel, zu denen schon jemand unterwegs ist, bleiben hängen. Danach nimmt das Ziel eine Weile keine neuen Bestellungen an.
- **Werkhof:** Gebaut wird mit Teilen aus dem Werkhof statt mit Franken. Werkzeuge, die Teile brauchen, zeigen, wie viele noch frei sind, und erscheinen erst, wenn der Werkhof einmal welche dafür bekommen hat. Was abgebrochen wird, kommt zurück. Haltestellen kosten nichts, sobald das Dorf einen Bus hat; ein Ausbau gibt einem Ziel zwei Haken mehr.
- **Gemeindeversammlung:** Ab dem zweiten Tag tagt sie jeden Morgen um 06:00. Der Werkhof bekommt Strassenstücke, und das Dorf wählt aus zwei Stimmzetteln ein Geschenk, zum Beispiel Kreisel, Hauptstrassen, Ampeln, Parks, Busse, einen Ausbau oder das Bahnpaket. Ein Kreisel steht spätestens an der dritten Versammlung zur Wahl. Steht ein neues Ziel als erstes auf Land jenseits von Wasser oder Fels, schickt der Werkhof Brücken- oder Tunnelteile für den Weg dorthin, und die nächste Versammlung bietet weitere an.
- **Nebelmeer:** Ausserhalb des freien Gebiets liegt Nebel; dort kann noch nicht gebaut werden. Das Gebiet wächst mit neuen Quartieren und Zielen und an einigen Tagen auf allen Seiten. Marchsteine zeigen den Rand. Bei dunklem Farbschema ist auch der Nebel dunkel.
- **Dorfchronik:** Um Mitternacht nach dem zwölften Tag endet das Jahr. Die Chronik zeigt Herzen, Ruhetage, Herzen pro Jahreszeit und besondere Tage, dazu bis zu drei Sterne: drei für ein Jahr ohne Ruhetag, zwei für eines mit wenigen, sonst einen. Danach spielt das Dorf weiter, auch über das Jahr hinaus, oder ein neues Dorfjahr beginnt.
- **Herausforderung:** Beim Gründen lässt sie sich einschalten. Dann beendet schon der erste Ruhetag das Jahr, ohne Sterne; auf Wunsch geht es ohne Herausforderung bis zum letzten Tag weiter.

#### Gemütlich

- Jedes Haus ist eine **Familie** mit Personen, Autos und Arbeitsplätzen. Sie fährt zur Arbeit und wünscht sich Fahrten zu Läden (Sprechblase). Eine Hin- und Rückfahrt bringt ein **Herz** und ein paar **Franken**.
- Herzen bringen **Stufen**: Stufe 2 Kreisel, Parks und Café, Stufe 3 Brücken, Hauptstrassen, Hofladen und ein Betrieb, Stufe 4 Ampeln, Bushaltestellen, Linien und Post, Stufe 5 Tunnel und Badi, Stufe 6 Gleise, Bahnhöfe und Bibliothek, Stufe 7 Schule, Stufe 8 ein Betrieb, Stufe 9 Arztpraxis, Stufe 10 Markt, danach weitere Filialen und Betriebe.
- **Unterwegs:** Kurze Wege gehen die Leute zu Fuss, sonst wählen sie zwischen Auto, Bus und Bahn nach Weg, Wartezeit und Fahrzeit. Bis zur Haltestelle gehen sie höchstens fünf Felder.
- **Läden** haben Öffnungszeiten und Platz für eine bestimmte Zahl Leute. Ist ein Laden voll, stehen sie an und geben nach einer Weile auf. Ausbauen bringt mehr Platz und Ware. **Betriebe** haben knappe Parkplätze: Pendler, die keinen finden, kehren um.
- **Bus und Bahn:** Haltestellen stehen an geraden Strassen, Bahnhöfe an geraden Gleisen. Mit dem Werkzeug «Linie» tippt man Haltestellen oder Bahnhöfe der Reihe nach an. Fahrzeuge kosten Betrieb pro Tag, Billette bringen Geld zurück. Die Regionalbahn hält an jedem Bahnhof an ihrer Strecke. An Bahnübergängen schliessen Schranken; eine Überführung hebt die Strasse über die Gleise.
- **Ware:** Läden verkaufen Ware. Lieferwagen kommen über den **Ortseingang** (blaues Ortsschild am Kartenrand). Ein leerer Laden verdient nichts.
- **Stimmung:** Lange Fahrten und Wartezeiten drücken die Stimmung. Unter 40 % zieht niemand mehr zu. Bäume beim Haus helfen.
- **Missionen:** neun feste Karten mit Zielen, Frist und bis zu drei Sternen. **Ereignisse** (Schnee, Baustelle, Fest) verändern manche Tage, und ausserhalb der Missionen gibt es **Tagesaufgaben** mit Belohnung.

#### In allen Spielarten

- Drei Landschaften (Flusstal, Seeufer, Bergtal), drei Grössen und eine Startnummer für identische Landschaften.
- **Einfahrten:** Rechts rein, rechts raus; Durchgangsverkehr hat Vortritt.
- **Kreuzungen:** An normalen Kreuzungen halten alle kurz an, und wer zuerst da ist, fährt zuerst. Im Kreisel haben Autos im Kreis Vortritt, der Verkehr fliesst ohne Halt. Ampeln haben einstellbare Grünphasen.
- **Nachts schneller:** Von 22:00 bis 05:30 läuft die Zeit dreimal so schnell wie das gewählte Tempo, höchstens aber sechsmal so schnell wie normal. Das lässt sich in den Einstellungen abschalten.
- Abzeichen (ausser im freien Bauen), Statistik pro Tag mit Verkehrsmitteln, Fahrtenbuch pro Haus, Verkehrsansicht mit Stau-Heatmap.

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
| `npm test` | Unit-Tests (Vitest): Geometrie, Kartengenerator, Routing, Verkehr, Bus und Bahn, Speicherstände, Dorfjahr, Werkhof, Gemeindeversammlung, Dorfchronik, Darstellung, Quartierfarben und eigene Identität; dazu der Vergleich von «Gemütlich» mit dem Spielverlauf von 2.0 (`tests/unit/classic-golden.test.ts`) |
| `npm run e2e` | Baut zuerst (`build:single`) und testet dann End-to-End (Playwright) auf Desktop- und Handy-Viewport gegen `npm run preview`: Spiel, Dorfjahr, Offline-Betrieb, Einzeldatei im abgeschotteten Frame |
| `npm run survey` | Stau-Erhebung und Dorfjahr-Erhebung über viele Karten (Vitest, `tests/bench`), gibt die Messwerte aus (siehe unten) |
| `npm run icons` | App-Icons aus `public/icons/favicon.svg` rendern |
| `node scripts/make-og.mjs` | Vorschaubild `public/icons/og.png` (1200×630) aus einem echt gespielten Dorfjahr; braucht `npm run preview` (anderer Port: `OG_PORT=…`) |

Für `npm run e2e`, `npm run icons` und `make-og` kann mit `PW_CHROMIUM=/pfad/zu/chrome` ein vorhandenes Chromium verwendet werden.

`npm run survey` führt zwei Erhebungen aus. Die Stau-Erhebung (`tests/bench/jam-survey.test.ts`) zählt Verkeilungen in planlos gewachsenen Dörfern (siehe Verkehrsmodell); `SURVEY_SEEDS=1,2,3`, `SURVEY_SIZE=M` und `SURVEY_SECONDS=1200` messen andere Dörfer. Die Dorfjahr-Erhebung (`tests/bench/year-survey.test.ts`) spielt 15 Dorfjahre (fünf Startnummern auf drei Landschaften) wie ein eiliger Spieler: Er überspringt die Einführung, nimmt an jeder Gemeindeversammlung den ersten Stimmzettel und schliesst jedes Haus und Ziel ohne Strasse an, soweit der Werkhof reicht. Sie gibt pro Jahr unter anderem Herzen, Ruhetage, Quartiere, Ziele, Häuser und den Strassenvorrat aus, dazu eine Zeile, die die Zielwerte der Kalibrierung prüft. Mit den Standard-Startnummern und -Landschaften scheitert sie, wenn ein Zielwert verfehlt wird. `SURVEY_SIZE=M` oder `L` wählt die Kartengrösse; die Zielwerte gelten weiter, die Laufzeit wird aber nur auf S geprüft. Läufe mit eigenen Startnummern (`SURVEY_SEEDS=1,2,3`) oder Landschaften (`SURVEY_MAPS=river`) geben nur aus, ausser mit `SURVEY_STRICT=1`; `SURVEY_STRICT=0` scheitert nie. `SURVEY_TRACE=1` schreibt zusätzlich eine Zeile pro Tag und pro Ruhetag.

Für End-to-End-Tests liest das Spiel Startoptionen aus der Adresse, zum Beispiel `#e2e&mode=year&seed=4711&map=river&size=S&tut=0&votes=0&geduld=0&hard=1`. Mit `mode` beginnt immer ein neues Dorf dieser Spielart (`year`, `cozy`, `sandbox`), ohne ein gespeichertes zu laden. Zusammen mit `mode` wählt `seed` die Startnummer, `map` die Landschaft (`river`, `lake`, `alps`) und `size` die Grösse (`S`, `M`, `L`), und `hard=1` schaltet im Dorfjahr die Herausforderung ein. `tut=0` lässt in einem neuen Dorf die Einführung weg, `votes=0` nimmt an jeder Gemeindeversammlung sofort den ersten Stimmzettel, und `geduld=0` lässt den Geduld-Balken nie steigen. Alle Teile sind freiwillig, ungültige Werte werden übergangen. Ohne `mode` lädt `#e2e` ein gespeichertes Dorf und beginnt sonst ein Dorf in «Gemütlich» statt eines Dorfjahrs.

Die Versionsnummer aus `package.json` steht unten im Hauptmenü.

## Architektur

```
src/
  core/        Spiellogik ohne DOM (in Node testbar)
    constants.ts   Spielwerte: Kosten, Stufen, Dienste, Fahrzeuge; Regeln des Dorfjahrs (YEAR), Quartierfarben, Geschenke der Gemeindeversammlung
    geometry.ts    Spurpfade pro Feld (Ein-/Ausfahrkante), Kreisel-Pfade, Konflikttabelle
    mapgen.ts      Landschaften mit Fluss/See/Bergen, Startgebiet, Ortseingang
    routing.ts     Dijkstra mit Stau-Gedächtnis und Kreuzungskosten
    traffic.ts     Fahrzeugbewegung, Kolonnenfahren, Kreuzungsfreigaben, Ampeln, Kreisel, Bahnübergänge
    people.ts      Familien, Arbeitswege, Wahl des Verkehrsmittels, Fusswege, Schlangen vor Läden
    transit.ts     Haltestellen, Buslinien, Busse und Fahrgäste
    rail.ts        Gleisnetz, Züge, Regionalbahn, Schranken
    quests.ts, missions.ts  Tagesaufgaben, Ereignisse, Missionen mit Sternen
    game.ts        Spielzustand, Spielarten, Bauen, Rückgängig, Wirtschaft, Stufen
    year.ts        Dorfjahr: Kalender, Quartiere, Baugespann, freies Gebiet, neue Häuser, Bestellungen, Geduld und Ruhetag, Gemeindeversammlung, Chronik, Jahresende
    werkhof.ts     Werkhof: Teile statt Geld, Verbrauch aus Karte und Linien gezählt, Startbestand, Zuteilung, Fahrzeuge nach Rückgängig
    buildings.ts, achievements.ts, save.ts (Format 4, Validierung, Migration von Format 1 bis 3, Export)
  render/      Canvas-Darstellung
    camera.ts      Zoom und Verschieben; passt die Karte neben die Tafeln darüber ein (Ziele, Einführung, Kopfzeile, Werkzeugleiste); im Dorfjahr bleibt sie im freien Gebiet
    chunks.ts      Statische Welt in Kacheln (8×8 bis 1×1 Felder, je nach Zoom), mit Pixelbudget zwischengespeichert
    renderer.ts    Fahrzeuge, Tag/Nacht, Jahreszeiten, Partikel, Overlays, Auswahl; im Dorfjahr Nebelmeer, Zettelbretter und Baugespann
    sprites.ts     Häuser, Läden, Betriebe, Parks, Ortseingang, Bäume, Berge, Strassen, Haltestellen, Fahrzeuge; Chalets, Zettelbretter mit Geduld-Balken, Baugespann, Marchsteine
    palette.ts     Farben der Jahreszeiten, Quartierfarben und Zeichen, Farben des Dorfjahrs
    railway.ts     Gleise, Bahnhöfe, Schranken, Züge
  ui/          Oberfläche: app.ts (Statusleiste, Jahresband, Werkhof, Dialoge, Gemeindeversammlung, Dorfchronik, Infopanel, Einführung), input.ts, i18n.ts (DE/EN), icons.ts, toasts.ts (Meldungen)
    chronicle.ts   Die Tage, von denen die Dorfchronik erzählt
    e2e.ts         Startoptionen für End-to-End-Tests aus der Adresse (#e2e&…)
  audio/       Web-Audio-Musik und Geräusche (synthetisiert, keine Audiodateien)
  main.ts      Start, Fehlerseite, Service Worker und Hinweis auf eine neue Version
  settings.ts  Einstellungen, darunter «Nachts schneller»
  storage.ts   Speichern im Browser, Vorheriges Dorf, Abzeichen und beste Dorfjahre, nur ein Tab speichert
public/        Manifest, Icons
scripts/       Einzeldatei-Build, Vorlage und Precache-Liste für den Service Worker, App-ID und Vorschau-Links, Icons und Vorschaubild
tests/unit     Vitest
tests/bench    Erhebungen für npm run survey (Stau, Dorfjahr)
tests/e2e      Playwright
```

Die Simulation läuft mit festem Zeitschritt (30 Hz) und ist unabhängig von der Bildrate. Sie meldet Ereignisse (Geräusche, Herzen, Meldungen, geänderte Felder) an die Oberfläche; der Kern kennt weder DOM noch Canvas.

**Verkehrsmodell:** Jedes Strassenfeld wird auf einem vorberechneten Spurpfad befahren, gewählt nach Ein- und Ausfahrkante (Rechtsverkehr). Fahrzeuge halten Abstand zum Vordermann. Auf Strassen mit Hauseinfahrten hat der Durchgangsverkehr Vortritt; Einfahrten werden nach dem Prinzip «rechts rein, rechts raus» genutzt, gewendet wird an Kreuzungen, in Kreiseln oder am Ende von Sackgassen (die Routensuche läuft dafür über Feld und Fahrtrichtung). Kreuzungsfelder brauchen eine Freigabe: Wer zuerst wartet, fährt zuerst, sofern kein kreuzendes Fahrzeug die Konfliktstelle noch vor sich hat, die Ausfahrt frei ist und die nächste Kreuzung nicht blockiert ist. Wer eine Kreuzung freigegeben bekommt, belegt eine direkt folgende Kreuzung oder Einfahrtsstrasse gleich mit, damit niemand mitten in einer Kreuzung stehen bleibt. Spuren trennen sich dort, wo sich die Spurpfade trennen: Wer rechts abbiegt, wartet nicht hinter einem Linksabbieger. Wer lange wartet, reserviert seine Fahrt; solche Reservierungen halten nur Fahrzeuge auf, die in die Kreuzung hineinwollen, nie eines, das schon drinsteht oder ihr gerade Platz macht. Ein Auto an seiner Einfahrt stellt sich zugleich an der nächsten Kreuzung an und reserviert nach 20 Sekunden ebenso. Wenden mitten auf einer normalen Kreuzung kreuzt jede andere Fahrt, darum rechnet die Routensuche es teurer, und auf einer Sackgasse mit Einfahrt wartet das wendende Auto auf das ausfahrende. Kreisel geben Fahrzeugen im Ring Vortritt; wer die Haltelinie vor dem Ring schon überfahren hat, fährt ein, und der Ring lässt ihn hinein. An einer gemeinsamen Ausfahrt reihen sich Fahrzeuge aus verschiedenen Einfahrten hintereinander ein. Wer an einer Kreuzung lange feststeckt, sucht sich einen Umweg über eine andere Ausfahrt, und blockierte Freigaben verfallen. Wer länger als 8 Sekunden im Stau steht, hupt (Sprechblase mit Ausrufezeichen). Verkeilt sich trotzdem etwas, zwängt sich nach 24 Sekunden ein Fahrzeug halbtransparent durch. Die Stau-Erhebung von `npm run survey` (`tests/bench/jam-survey.test.ts`) lässt Dörfer planlos wachsen, wie ein eiliger Spieler sie bauen würde, und zählt das: Über 120 solche Dörfer (kleine, mittlere und grosse, je 40 Spielminuten) geschieht es rund 56 Mal, also etwa in jedem zweiten Dorf einmal; ohne die Verkehrskorrekturen von Version 1.1 waren es rund 100 Mal. Wer zu Hause keine Lücke findet, verschiebt die Fahrt, und bei schlechter Stimmung wird seltener gefahren. Der Belastungstest in `tests/unit/sim.test.ts` prüft Durchsatz, Abstände und dass Kreisel schneller sind als normale Kreuzungen; `tests/unit/roundabout.test.ts` prüft, dass in vollen Kreiseln kein Auto über ein anderes fährt.

## Speicherstände

- Automatisches Speichern alle 10 Sekunden (echte Zeit, auch bei wenigen Bildern pro Sekunde), beim Wechsel in einen anderen Tab oder ein anderes Fenster und beim Verlassen der Seite (`localStorage`, Schlüssel `kreiselglueck:save:v2`).
- Es speichert immer nur ein Tab: Der zuletzt geöffnete übernimmt (`kreiselglueck:owner`, gemeldet über das `storage`-Ereignis und einen `BroadcastChannel`). Ältere Tabs pausieren mit einem Hinweis und laden auf Wunsch den neusten Stand. Starten mehrere Tabs gleichzeitig, entscheidet der gespeicherte Besitzer, sodass genau einer weiterspeichert.
- Klappt das Speichern nicht (Speicher voll, Speichern blockiert, abgeschotteter Frame ohne Host), sagt das Spiel das einmal deutlich und bietet den Export an. Die Fehlerseite verspricht dann kein gespeichertes Dorf, sondern zeigt den Spielstand zum Kopieren.
- Ein unlesbarer Spielstand wird gesichert (`kreiselglueck:save:backup`). Passt die Sicherung nicht mehr in den Speicher, bleibt er stehen, bis man ihn kopiert oder verwirft.
- Neues Dorf und Import fragen nach, wenn im aktuellen Dorf schon gebaut wurde, Geld ausgegeben oder eine Stufe erreicht ist oder im Dorfjahr ein Herz gesammelt oder abgestimmt wurde, und legen es als «Vorheriges Dorf» ab (`kreiselglueck:save:prev`). Im Dialog Spielstand lässt es sich zurückholen. Ein Dorf, das man nur angeschaut hat, verdrängt kein anderes aus diesem Platz; würde ein Dorf verdrängt, nennt die Rückfrage es.
- Abzeichen gehören zum Spieler, nicht zum Dorf (`kreiselglueck:badges`). Bestehende Spielstände geben ihre Abzeichen beim Start dazu.
- Das beste Dorfjahr pro Landschaft und Grösse (`kreiselglueck:records`) merkt sich das Spiel für die Dorfchronik. Ein Jahr zählt erst, wenn es bis zum letzten Tag gespielt ist; das frühe Ende einer Herausforderung zählt nicht.
- Seit 3.0 speichert das Spiel im Format 4 unter demselben Schlüssel. Es enthält alles aus Format 3 (Gleise, Haltestellen, Linien, Familien, Aufgaben und Missionen), dazu die Spielart und den Stand des Dorfjahrs: Werkhof, Quartiere, freies Gebiet, Baugespann, offene Gemeindeversammlung, Bretter und Geduld der Ziele und die Chronik. Beim Laden wird jeder Wert geprüft und begrenzt; ein Dorfjahr ohne diesen Stand gilt als unlesbar. Eine offene Versammlung oder eine Chronik, die noch auf eine Antwort wartet, erscheint nach dem Neuladen wieder.
- Spielstände der Formate 1 bis 3 (Prototyp unter `kreiselglueck-v1`, 1.x und 2.x) werden übernommen. Sie laden als «Gemütlich», Dörfer im freien Bauen als «Freies Bauen». Poststellen bekommen dabei ihre neue Farbe. Häuser ohne Familie, wie sie Dörfer aus 1.x und dem Prototyp mitbringen, bekommen beim Laden eine.
- Menü → Spielstand: Export als Text (zum Sichern oder Gerätewechsel) und Import mit Prüfung.
- In eingebetteten Frames mit Host-API (`window.claude.hot`) bewahrt der Host Dorf und Einstellungen auf.

## Deployment

Der Build in `dist/` ist statisch und nutzt relative Pfade (`base: './'`). Er läuft auf jedem Webserver und in Unterordnern. Der Workflow `.github/workflows/ci.yml` führt bei jedem Push und Pull Request Typprüfung, Build, Unit-Tests und End-to-End-Tests aus. Nur wenn alles grün ist, veröffentlicht er einen Push auf `main` auf GitHub Pages.

Mit `SITE_URL=https://…/ npm run build` bekommen die Vorschau-Links (`og:image`, `og:url`) absolute Adressen, und das Manifest bekommt eine feste App-ID: den Pfad der Seite, also dieselbe ID, die Browser bisher aus `start_url` abgeleitet haben. Installierte Apps bleiben so dieselbe App. Der Pages-Workflow setzt `SITE_URL` automatisch.

Über HTTPS installiert sich das Spiel als Progressive Web App: Schon beim ersten Besuch lädt der Service Worker das ganze Spiel in den Cache, danach läuft es offline. Online kommt die Seite trotzdem immer vom Server, auch eine Weiterleitung nach einem Umzug der Seite; die gespeicherte Kopie springt nur offline oder bei Serverfehlern ein. Der Build schreibt dafür `dist/sw.js` mit der Liste aller Dateien und einem Cache-Namen aus ihrem Inhalt. Nach einem neuen Deployment übernimmt beim nächsten Start die neue Version, alte Caches werden gelöscht; ein noch offenes Spiel meldet, dass eine neue Version bereit ist. In eingebetteten Frames (iframes) und im Einzeldatei-Build wird kein Service Worker registriert; die Einzeldatei lädt nichts nach.

## Barrierefreiheit

Alle Knöpfe sind per Tastatur erreichbar und beschriftet. Dialoge nutzen das native `<dialog>`-Element (Fokus, `Esc`); Gemeindeversammlung und Dorfchronik warten auf eine Antwort und schliessen nicht mit `Esc`. Meldungen werden per `aria-live` vorgelesen. «Weniger Bewegung» folgt der Systemeinstellung und lässt sich umschalten. Wichtige Zustände sind nicht nur farbig, sondern auch über Symbole erkennbar; im Dorfjahr trägt jedes Quartier neben seiner Farbe ein eigenes Zeichen.

## Credits

- Schriften: Fredoka und Nunito (SIL Open Font License), eingebunden über Fontsource.
- Musik und Geräusche werden im Browser erzeugt.
