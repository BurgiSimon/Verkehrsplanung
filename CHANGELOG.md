# Changelog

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
