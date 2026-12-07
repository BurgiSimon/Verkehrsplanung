# Changelog

## 2.0.0

Aus dem Prototyp wird das Spiel: Busse und Bahn, Leute mit eigenem Tagesablauf, Missionen und Tagesaufgaben, und eine neue Grafik.

### Leute
- Häuser sind Familien mit mehreren Personen, Autos und Arbeitsplätzen. Wer Arbeit hat, fährt morgens zur Arbeit und abends zurück; dafür kommen mit den Stufen Betriebe ins Dorf. Ihre Parkplätze sind knapp: Ist der Platz voll, kehren Pendler um, darum lohnen sich dort Bus und Bahn.
- Jede Fahrt wird zu Fuss, mit Bus oder Bahn oder mit dem Auto gemacht. Die Leute wählen nach Weg, Wartezeit und Fahrzeit: Kurze Wege gehen sie zu Fuss, und wer kein Auto hat, geht weiter zu Fuss oder nimmt den Bus.
- Läden haben Öffnungszeiten, Stosszeiten und Platz für eine bestimmte Zahl Kundinnen und Kunden. Ist ein Laden voll, stellen sich die Leute an; nach 22 Sekunden geben sie auf und gehen enttäuscht nach Hause. Läden lassen sich zweimal ausbauen, für mehr Platz und mehr Ware.
- Neu im Dorf: Schule (Stufe 7), Arztpraxis (Stufe 9) und Markt (Stufe 10). Ausflügler kommen über den Ortseingang ins Café, in den Hofladen und in die Badi.
- Das Infopanel eines Hauses zeigt Zufriedenheit, Personen, Arbeitsplätze, die Linie in der Nähe und das Fahrtenbuch mit dem Verkehrsmittel jeder Fahrt.

### Bus und Bahn
- Bushaltestellen (ab Stufe 4) stehen an geraden Strassen. Mit dem Werkzeug «Linie» tippt man Haltestellen der Reihe nach an und erhält eine Buslinie, hin und zurück oder als Ringlinie, mit bis zu sechs Bussen. Busse fahren im normalen Verkehr, halten an den Haltestellen und kosten Betrieb; Billette bringen Geld zurück.
- Gleise und Bahnhöfe (ab Stufe 6). Eine Regionalbahn fährt durch jede neue Karte und hält an jedem Bahnhof an ihrer Strecke. Eigene Bahnlinien verbinden Bahnhöfe im Dorf.
- Bahnübergänge: Strassen kreuzen Gleise gerade, Schranken schliessen vor jedem Zug, und Autos warten davor. Eine Überführung (im Infopanel des Übergangs) hebt die Strasse über die Gleise.
- Die Statistik zeigt, wie die Leute unterwegs sind (Auto, zu Fuss, Bus, Bahn), dazu Linien, Bus- und Bahnfahrten, Ausflügler und Arbeitswege.

### Herausforderungen
- Neun Missionen auf festen Karten, mit Zielen, Frist und bis zu drei Sternen: von «Rund um den Kreisel» über «Schranken zu!» bis «Autofreier Sonntag». Eine Mission legt das laufende Dorf als «Vorheriges Dorf» ab.
- Tagesaufgaben mit Belohnung, zum Beispiel Fahrten mit Bus oder Bahn, Wege zu Fuss, ein Park beim Haus einer Familie oder ein Tag, an dem niemand aufgibt.
- Ereignisse verändern einen Tag: Schnee macht alle langsamer, eine Baustelle sperrt eine Strasse, und an einem Fest ist ein Laden besonders beliebt.
- Parks (ab Stufe 2) machen Familien in der Nähe glücklicher. Die Ziele warnen vor Betrieben ohne Strasse oder mit zu wenig Parkplätzen und vor vollen Läden.

### Grafik
- Neue Häuser mit Fenstern und Kaminen, Läden mit Schildern, Arbeitsorte, Parks mit Brunnen, Haltestellen mit Wartehäuschen und Markierungen, Gleise mit Schwellen und Fahrleitungsmasten, Bahnhöfe mit Perron und Namensschild, Züge mit Wagen und Stirnlicht, Schranken.
- Am Abend leuchten Fenster, Scheinwerfer und die Lampen an Haltestellen und Bahnhöfen; im Winter liegt Schnee, Seen frieren zu und Laubbäume sind kahl.
- Wer zu Fuss geht oder auf den Bus wartet, ist auf der Karte zu sehen; Linien werden eingezeichnet.

### Bedienung
- Die Werkzeugleiste hat Gruppen: Strassen, Grün und ÖV. Auf schmalen Bildschirmen öffnet ein Knopf die Gruppe, auf Tablets werden die Namen kürzer.
- Neue Tasten: `7` Park, `8` Haltestelle, `9` Linie, `R` Gleis, `B` Bahnhof.
- Wer eine Strasse einem Gleis entlang zieht, statt es zu kreuzen, bekommt die Strassenstücke auf dem Gleis zurück.

### Speicherstände
- Spielstände haben das Format 3; Dörfer aus Version 1.x werden beim Laden übernommen, ihre Familien werden dabei neu gebildet. Sie haben keine Regionalbahn, Gleise und Bahnhöfe lassen sich aber selbst bauen.

## 1.1.0

### Verkehr
- Kreuzungen in Reihe verkeilen sich viel seltener. Drei Ursachen sind behoben: Autos, deren Wege sich auf einem Kreuzungsfeld trennen, stehen nicht mehr hintereinander an. Reservierungen wartender Autos halten niemanden mehr auf, der schon in der Kreuzung steht oder ihr gerade Platz macht. Wenden mitten auf einer Kreuzung kostet in der Routensuche etwas, darum fahren Autos lieber um den Block. Über 120 planlos gewachsene Dörfer zu je 40 Spielminuten zwängt sich noch 56 Mal ein Auto durch, ohne diese Korrekturen waren es rund 100. Es gibt dabei etwas mehr Fahrten als vorher, und die Wartezeiten an Einfahrten sind kürzer.
- Autos, die aus einer Einfahrt kommen, fahren nicht mehr in Autos hinein, die am Ende einer Sackgasse wenden.
- Im Kreisel fährt kein Auto mehr über ein anderes: Wer die Haltelinie überfahren hat, fährt ein, und der Ring lässt ihn hinein, statt ihn mit der Nase im Kreis stehen zu lassen. Autos aus verschiedenen Einfahrten reihen sich an derselben Ausfahrt hintereinander ein.
- Wer lange an seiner Einfahrt wartet, kommt fair an die Reihe: Nach 20 Sekunden reserviert das Auto seinen Weg über die nächste Kreuzung wie die Autos, die dort warten. Wartezeiten über eine Minute an Ladeneinfahrten sind seltener geworden.

### Spiel
- Lieferwagen werden fair verteilt: Unterwegs befindliche Ware zählt mit, der Laden, der am längsten wartet, kommt zuerst dran, und zwei Wagen fahren nicht mehr zum selben Laden. Leere Läden im späten Spiel sind von rund fünf auf einen halben pro Dorf gesunken. Damit stimmt jetzt auch, was 1.0.1 schon versprochen hatte.
- Neue Häuser und Läden entstehen nur dort, wo sie eine Strasse zum Ortseingang bekommen können, und der Ortseingang wird nie zugebaut.
- Die Ziele nennen Läden, die keine Ware bekommen, weil ihre Strasse nicht zum Ortseingang führt.
- Einen Baum fällen kostet CHF 2, gleich viel wie der Aufpreis, wenn eine Strasse über einen Baum gebaut wird; Abriss und Tooltip zeigen den Preis. Fehlt das Geld, färbt sich die Vorschau rot; nach mehreren gefällten Bäumen steht der Gesamtpreis da. Rückgängig nimmt auch Abzeichen-Fortschritt zurück, Abzeichen lassen sich nicht mehr durch Bauen und Abreissen sammeln.
- Die Tagesstatistik übersteht Speichern und Laden. Das Abzeichen «Vier Jahreszeiten» kommt erst nach einem ganzen Jahr.

### Speicherstände
- Es speichert immer nur ein Tab; ältere Tabs pausieren mit einem Hinweis.
- Klappt das Speichern nicht (Speicher voll oder blockiert), sagt das Spiel das deutlich und bietet den Export an. Die Fehlerseite zeigt dann den Spielstand zum Kopieren.
- Neues Dorf und Import fragen nach, wenn im aktuellen Dorf schon etwas passiert ist, und legen es als «Vorheriges Dorf» ab. Im Dialog Spielstand lässt es sich zurückholen.
- Abzeichen gehören zum Spieler und gelten über alle Dörfer.
- Speichern alle 10 Sekunden echter Zeit, auch beim Wechsel in einen anderen Tab.

### Bedienung und Barrierefreiheit
- Dialoge setzen den Fokus sinnvoll und geben ihn beim Schliessen zurück; der Titel bleibt beim Scrollen sichtbar. Ein Klick neben ein Formular schliesst es nicht mehr.
- Die Fehlerseite bleibt oben und lässt sich nicht wegklicken.
- Meldungen stehen Schlange, statt sich gegenseitig zu verdrängen; Antworten auf eine Aktion erscheinen sofort.
- Leertaste und Pfeiltasten bedienen Knöpfe und Felder, statt das Spiel zu pausieren oder die Karte zu verschieben. Statusleiste, Werkzeuge und Ampelknöpfe haben vollständige Namen für Screenreader.
- Ton startet mit der ersten Berührung; die Regler spielen eine Hörprobe.
- Alle Texte erreichen mindestens 4.5:1 Kontrast. Fehlt Geld, färbt sich die Vorschau rot und der Tooltip sagt es.
- Ein Klick auf ein fahrendes Auto baut trotzdem, wo das Werkzeug etwas zu tun hat: Kreisel und Ampeln entstehen, Hauptstrassen werden ab dem ersten Feld ausgebaut, und eine Strasse, die bei einem Auto beginnt, ist mit der Strasse verbunden. Das Auto zeigt der Klick nur dort, wo nichts gebaut würde.
- Auch am Computer rückt die Karte die Auswahl neben das Infopanel, statt sie darunter zu verstecken.
- Meldungen in einem offenen Dialog verdecken dessen letzten Knopf nicht mehr.

### Handy und Tablet
- Statusleiste und Werkzeuge passen ab 320 Pixel Breite, auch im Querformat mit Notch.
- Das Infopanel ist auf dem Handy eine Tafel unten, im Querformat eine Seitenleiste; die Karte rückt die Auswahl daneben, auch nach dem Drehen. Die Einführung klappt sich solange zu einer kleinen Pille zusammen.
- Im niedrigen Querformat bleibt der Hauptknopf des Startmenüs sichtbar. Geöffnete Ziele und eine geöffnete Einführung liegen über den Meldungen. «Schritt 3 von 6» bricht nicht mehr so um, dass die Zahl allein steht.
- Zoomen mit zwei Fingern klappt auch über Tafeln, die Seite selbst zoomt nicht mehr mit, auch nicht auf dem abgedunkelten Rand um das Startmenü. Autos lassen sich antippen. Knöpfe sind mindestens 44 Pixel gross.

### Darstellung
- Scharfes Zoomen auf hochauflösenden Bildschirmen ohne Ruckeln, keine Nähte zwischen Kacheln, kein schwarzes Bild beim Drehen oder Vergrössern des Fensters.
- Die Karte passt sich neben die Tafeln ein und bleibt während der Einführung ruhig. Rückgängig zeichnet sofort neu.

### Texte
- Deutsch und Englisch mit echten Mehrzahlformen, Schweizer Zahlenformat und Artikeln («Die Bäckerei bleibt stehen.»).
- Anleitung und Hinweise beschreiben die echte Kreuzungsregel (kurz halten, wer zuerst da ist, fährt zuerst) statt Rechtsvortritt. Ampeln lassen die Richtungen abwechselnd fahren; dass sie volle Kreuzungen schneller machen, versprechen die Texte nicht mehr.
- Freies Bauen erwähnt keine Freischaltungen mehr.

### Technik
- Offline spielbar ab dem ersten Besuch: Der Service Worker lädt beim Installieren das ganze Spiel. Eine neue Version meldet sich, alte Caches werden aufgeräumt, Weiterleitungen nach einem Umzug der Seite werden befolgt.
- Die Einzeldatei heisst `dist-single/kreiselglueck.html` und lädt nichts nach; sie läuft auch per Doppelklick und im abgeschotteten Frame mit strenger CSP.
- Ein Workflow für alles: Veröffentlicht wird auf GitHub Pages nur, wenn Build, Unit- und End-to-End-Tests grün sind.
- Die Versionsnummer steht im Hauptmenü.
- `npm run survey` misst Verkeilungen über viele planlos gewachsene Dörfer.
- Deutlich mehr Tests: 154 Unit-Tests und 142 End-to-End-Läufe auf Desktop und Handy.

## 1.0.1

- Verkehr: Wer an einer Kreuzung lange feststeckt, nimmt einen Umweg; blockierte Freigaben verfallen. In einem planlos gewachsenen Dorf mit 55 Familien gibt es über 40 Spielminuten kaum noch Verkeilungen.
- Lieferungen bringen mehr Ware, Läden werden im späten Spiel selten leer.
- Behoben (Code-Review): `Esc` öffnet das Menü, Rückgängig-Schritte gehen nicht mehr verloren, Rückgängig nach neuem Haus auf einer abgerissenen Strasse, Enter in Dialogen, grosse Startnummern, Sprachwechsel, Sicherung unlesbarer Spielstände, klickbare Ampelknöpfe, Tastenereignisse ohne Taste, Kartenanpassung bei Grössenänderung.
- Einbettung: keine Formular-Übermittlungen und kein Fokus ohne Nutzeraktion, Test im abgeschotteten Frame mit strenger CSP.
- Einführung: Schritt 1 verlangt einen echten Weg zur Bäckerei.
- Layout für Handys im Querformat.

## 1.0.0

Erste vollständige Version, aufgebaut aus dem Einzeldatei-Prototyp (`prototype/index.html`).

### Spiel
- Drei Landschaften (Flusstal, Seeufer, Bergtal) in drei Grössen, Startnummer für identische Karten, eigener Dorfname.
- Gemütlicher Modus mit Stufen, Franken, Einführung in sechs Schritten und 16 Abzeichen; freies Bauen ohne Geldgrenze.
- Hauptstrassen (schneller), Brücken, Kreisel, Ampeln mit einstellbaren Grünphasen, Bäume.
- Ortseingang mit Lieferwagen; Läden brauchen Ware, sonst verdienen sie nichts.
- Verkehr: Vortritt nach Ankunft an Kreuzungen, Vortritt im Kreisel, Ampelphasen, «rechts rein, rechts raus» an Einfahrten, richtungsbewusste Routensuche mit Stau-Gedächtnis.
- Infopanel mit Fahrtenbuch pro Haus, Lagerstand der Läden und Ampelsteuerung; Auto anklicken zeigt die Route.
- Statistik pro Tag, Verkehrsansicht (Stau-Heatmap), Tag und Nacht, vier Jahreszeiten.

### Technik
- TypeScript (strict) mit Vite, Simulation ohne DOM, Darstellung mit gekachelter Zoom-Kamera.
- Deutsch und Englisch, Einstellungen für Musik, Geräusche, weniger Bewegung und Raster.
- Speichern im Browser mit Versionierung, Übernahme von Prototyp-Spielständen, Export und Import.
- Progressive Web App mit Offline-Betrieb; zusätzlich Einzeldatei-Build.
- Unit-Tests (Vitest), End-to-End-Tests (Playwright, Desktop und Handy), GitHub-Actions für Prüfung und Pages-Deployment.
