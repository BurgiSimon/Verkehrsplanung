export type Lang = 'de' | 'en';
type Dict = Record<string, string>;

const de: Dict = {
  'season.0': 'Frühling', 'season.1': 'Sommer', 'season.2': 'Herbst', 'season.3': 'Winter',
  'hud.clock': 'Uhrzeit, Tag und Jahreszeit (Statistik öffnen)',
  'hud.day': 'Tag {n} · {season}',
  'hud.money': 'Gemeindekasse',
  'hud.unlimited': 'unbegrenzt',
  'hud.mood': 'Stimmung im Dorf: {n} %',
  'hud.level': 'Stufe {n}',
  'hud.levelTip': 'Herzen bis zur nächsten Stufe',
  'btn.pause': 'Pause', 'btn.speed': 'Tempo', 'btn.heat': 'Verkehrsansicht',
  'btn.soundOn': 'Ton ausschalten', 'btn.soundOff': 'Ton einschalten', 'btn.menu': 'Menü', 'btn.zoomIn': 'Hineinzoomen',
  'btn.zoomOut': 'Herauszoomen', 'btn.fit': 'Ganze Karte', 'btn.close': 'Schliessen', 'btn.back': 'Zurück',
  'tool.road': 'Strasse', 'tool.road.s': 'Strasse', 'tool.road.tip': 'Strassen ziehen (1). Über Wasser entstehen Brücken.',
  'tool.main': 'Hauptstrasse', 'tool.main.s': 'Haupt', 'tool.main.tip': 'Hauptstrassen bauen oder ausbauen (2): schneller unterwegs.',
  'tool.kreisel': 'Kreisel', 'tool.kreisel.s': 'Kreisel', 'tool.kreisel.tip': 'Kreisel auf eine Kreuzung setzen (3): Verkehr fliesst ohne Halt.',
  'tool.ampel': 'Ampel', 'tool.ampel.s': 'Ampel', 'tool.ampel.tip': 'Ampel setzen (4). Klick auf eine Ampel stellt die Grünphasen ein.',
  'tool.tree': 'Baum', 'tool.tree.s': 'Baum', 'tool.tree.tip': 'Bäume pflanzen (5). Zwei Bäume beim Haus machen Familien zufriedener.',
  'tool.erase': 'Abriss', 'tool.erase.s': 'Abriss', 'tool.erase.tip': 'Entfernen (6). Für Strassen, Brücken, Kreisel und Ampeln gibt es das Geld zurück, für Bäume nicht.',
  'tool.undo': 'Rückgängig', 'tool.undo.s': 'Rückg.', 'tool.undo.tip': 'Rückgängig ({key})',
  'cost': 'CHF {n}', 'cost.free': 'gratis', 'cost.locked': 'ab Stufe {n}',
  'tip.road': 'Strasse · {price}', 'tip.bridge': 'Brücke · {price}', 'tip.upgrade': 'Zur Hauptstrasse ausbauen · {price}',
  'tip.main': 'Hauptstrasse · {price}', 'tip.blocked': 'Hier kann nichts gebaut werden', 'tip.bridgeLocked': 'Brücken ab Stufe {n}',
  'tip.kreisel': 'Kreisel · {price}', 'tip.ampel': 'Ampel · {price}', 'tip.needs3': 'Braucht eine Kreuzung mit 3+ Zufahrten',
  'tip.tree': 'Baum · {price}', 'tip.erase': 'Entfernen', 'tip.spent': 'Ausgegeben: CHF {n}',
  'tip.house': 'Familie {name} · {status}', 'tip.shop': '{shop} · {n} zu Besuch · Ware {stock}/{max}',
  'tip.car': 'Familie {name} · {status}',
  'tip.truck': 'Lieferwagen · {status}', 'tip.light': 'Ampel · Grün N–S {a} s, O–W {b} s', 'tip.kreiselTile': 'Kreisel',
  'status.home': 'daheim', 'status.wants': 'möchte {to}', 'status.noRoad': 'keine Strasse vor der Tür', 'status.out': 'unterwegs {to}',
  'status.back': 'auf dem Heimweg', 'status.deliver': 'liefert Ware {to}', 'status.return': 'fährt zurück',
  'svc.bakery': 'Bäckerei', 'svc.cafe': 'Café', 'svc.farm': 'Hofladen', 'svc.post': 'Post', 'svc.badi': 'Badi', 'svc.lib': 'Bibliothek', 'svc.gate': 'Ortseingang',
  'to.bakery': 'zur Bäckerei', 'to.cafe': 'ins Café', 'to.farm': 'zum Hofladen', 'to.post': 'zur Post', 'to.badi': 'in die Badi', 'to.lib': 'in die Bibliothek',
  'goals.sum': 'Stufe {n} · {a} von {b} Herzen',
  'goals.next': 'Nächste Stufe: {what}.',
  'next.2': 'Kreisel und ein Café', 'next.3': 'Brücken, Hauptstrassen und ein Hofladen', 'next.4': 'Ampeln und die Post',
  'next.5': 'die Badi am See', 'next.6': 'eine Bibliothek', 'next.n': 'ein neues Ziel im Dorf',
  'warn.mood': 'Die Stimmung ist gedrückt, darum zieht gerade niemand zu. Kürzere Wege und weniger Staus helfen.',
  'warn.gate': 'Verbinde den Ortseingang mit dem Dorf: Lieferwagen bringen den Läden Ware.',
  'hint.1': 'Häuser an derselben Strasse sind praktisch, aber jede Einfahrt ist eine kleine Kreuzung.',
  'hint.2': 'An normalen Kreuzungen halten alle kurz an, und wer zuerst da ist, fährt zuerst. Im Kreisel haben Autos im Kreis Vortritt, der Verkehr fliesst ohne Halt.',
  'hint.3': 'Zieh Strassen über Wasser, um Brücken zu bauen. Hauptstrassen sind schneller und locken den Verkehr an.',
  'hint.4': 'Ampeln lohnen sich an sehr vollen Kreuzungen, sonst ist ein Kreisel meist flüssiger. Klick auf eine Ampel für die Grünphasen.',
  'hint.5': 'Die Verkehrsansicht (V) zeigt, wo es staut. Zwei Bäume neben einem Haus machen die Familie zufriedener.',
  'hint.sandbox': 'Freies Bauen: Alles ist freigeschaltet. Probier Kreisel und Ampeln nebeneinander aus.',
  'toast.money': 'Die Gemeindekasse reicht nicht. Jede Fahrt bringt ein paar Franken.',
  'toast.bridgeLocked': 'Brücken gibt es ab Stufe {n}.',
  'toast.houseStays': 'Hier wohnt Familie {name}.',
  'toast.gateStays': 'Der Ortseingang bleibt, wo er ist.',
  'toast.shopStays': '{shop} bleibt stehen.',
  'toast.kreiselRoad': 'Ein Kreisel gehört auf eine Kreuzung.',
  'toast.needs3': 'Das braucht eine Kreuzung mit mindestens drei Zufahrten.',
  'toast.nothingUndo': 'Nichts zum Rückgängigmachen.',
  'toast.sandbox': 'Freies Bauen: Alles ist freigeschaltet, die Kasse ist unbegrenzt.',
  'toast.season': '{season} in {town}.',
  'toast.level.2': 'Stufe 2: Kreisel sind freigeschaltet, und ein Café hat eröffnet.',
  'toast.level.3': 'Stufe 3: Brücken und Hauptstrassen sind freigeschaltet. Jenseits des Wassers gibt es einen Hofladen.',
  'toast.level.4': 'Stufe 4: Ampeln sind freigeschaltet. Die Post ist da.',
  'toast.level.5': 'Stufe 5: Die Badi am See hat geöffnet.',
  'toast.level.6': 'Stufe 6: Eine Bibliothek für lange Abende.',
  'toast.level.n': 'Stufe {n}! Neu im Dorf: {shop}.',
  'toast.levelPlain': 'Stufe {n}!',
  'toast.bonus': 'Dazu CHF {n} Zustupf.',
  'toast.achievement': 'Abzeichen erhalten: {name}',
  'toast.copied': 'Spielstand kopiert.',
  'toast.copyFailed': 'Kopieren ging nicht. Markiere den Text und kopiere ihn selbst.',
  'toast.imported': 'Spielstand geladen: {town}.',
  'toast.offline': 'Kreiselglück funktioniert jetzt auch offline.',
  'toast.saveBroken': 'Dein bisheriger Spielstand liess sich nicht laden. Er ist unter Menü → Spielstand gesichert.',
  'save.backup': 'Gesicherter alter Spielstand', 'save.backupD': 'Dieser Spielstand liess sich nicht laden. Kopiere ihn, falls du ihn aufbewahren möchtest.',
  'menu.lead': 'Bau dem Dorf {town} Strassen, Kreisel und Ampeln, damit alle entspannt zur Bäckerei, ins Café und an den See kommen.',
  'menu.how1': '<b>Ziehen baut Strassen.</b> Häuser schliessen sich selbst an die Strasse vor ihrer Tür an.',
  'menu.how2': '<b>Jede Hin- und Rückfahrt bringt ein Herz</b> und ein paar Franken. Herzen schalten Kreisel, Brücken und Ampeln frei.',
  'menu.how3': '<b>Kein Game Over.</b> Staut es, sinkt nur die Stimmung. Tage, Nächte und Jahreszeiten ziehen gemächlich vorbei.',
  'menu.continue': 'Weiterspielen', 'menu.start': 'Los geht’s', 'menu.new': 'Neues Dorf', 'menu.settings': 'Einstellungen',
  'menu.stats': 'Statistik', 'menu.achievements': 'Abzeichen', 'menu.help': 'Anleitung', 'menu.save': 'Spielstand',
  'menu.foot': 'Inspiriert vom Verkehrsplaner-Spiel Trafficity, mit eigener Spielidee. Dein Dorf wird in diesem Browser gespeichert.',
  'new.title': 'Neues Dorf gründen', 'new.name': 'Name des Dorfs', 'new.map': 'Landschaft', 'new.size': 'Grösse', 'new.mode': 'Spielart',
  'map.river': 'Flusstal', 'map.river.d': 'Ein Fluss teilt das Tal, dahinter glitzert ein See.',
  'map.lake': 'Seeufer', 'map.lake.d': 'Ein grosser See mit Insel, einem Bach und viel Ufer.',
  'map.alps': 'Bergtal', 'map.alps.d': 'Ein schmales Tal zwischen Gipfeln, ein Bergbach in der Mitte.',
  'size.S': 'Klein', 'size.M': 'Mittel', 'size.L': 'Gross',
  'mode.cozy': 'Gemütlich', 'mode.cozy.d': 'Stufen, Franken und Abzeichen. Mit Einführung.',
  'mode.sandbox': 'Freies Bauen', 'mode.sandbox.d': 'Alles freigeschaltet, unbegrenzte Kasse, keine Abzeichen.',
  'new.seed': 'Startnummer (optional, für dieselbe Landschaft)', 'new.go': 'Dorf gründen',
  'new.replace': 'Dein aktuelles Dorf {town} wird dabei ersetzt. Exportiere es vorher, wenn du es behalten möchtest.',
  'set.title': 'Einstellungen', 'set.lang': 'Sprache', 'set.music': 'Musik', 'set.sfx': 'Geräusche', 'set.motion': 'Weniger Bewegung',
  'set.grid': 'Raster anzeigen',
  'stats.title': 'Statistik', 'stats.days': 'Fahrten pro Tag', 'stats.avg': 'Ø Fahrzeit', 'stats.families': 'Familien',
  'stats.trips': 'Fahrten gesamt', 'stats.deliveries': 'Lieferungen', 'stats.roads': 'Strassenfelder', 'stats.kreisel': 'Kreisel',
  'stats.lights': 'Ampeln', 'stats.bridges': 'Brückenfelder', 'stats.mood': 'Stimmung', 'stats.today': 'heute',
  'stats.empty': 'Nach dem ersten Tag erscheinen hier die Fahrten pro Tag.', 'stats.seed': 'Startnummer {seed}', 'stats.sec': '{n} s',
  'ach.title': 'Abzeichen', 'ach.progress': '{a} von {b}', 'ach.sandbox': 'Im freien Bauen gibt es keine Abzeichen.', 'ach.count': '{a} von {b} erreicht',
  'ach.firstTrip': 'Erste Fahrt', 'ach.firstTrip.d': 'Eine Familie kommt zufrieden nach Hause.',
  'ach.trips100': 'Hundert Fahrten', 'ach.trips100.d': '100 Hin- und Rückfahrten.',
  'ach.trips500': 'Verkehrsdrehscheibe', 'ach.trips500.d': '500 Hin- und Rückfahrten.',
  'ach.kreisel': 'Kreiselglück', 'ach.kreisel.d': 'Den ersten Kreisel gebaut.',
  'ach.kreisel5': 'Kreiselkönigin', 'ach.kreisel5.d': 'Fünf Kreisel gleichzeitig im Dorf.',
  'ach.bridge': 'Brückenbauerin', 'ach.bridge.d': 'Fünf Brückenfelder gebaut.',
  'ach.main': 'Hauptverkehrsachse', 'ach.main.d': '20 Hauptstrassenfelder gebaut.',
  'ach.lights': 'Ampelprofi', 'ach.lights.d': 'Dreimal die Grünphasen angepasst.',
  'ach.delivery': 'Lieferkette', 'ach.delivery.d': '10 Lieferungen erhalten.',
  'ach.green': 'Grüne Gemeinde', 'ach.green.d': '25 Bäume gepflanzt.',
  'ach.night': 'Nachteule', 'ach.night.d': '10 Fahrten nach 21 Uhr.',
  'ach.families': 'Wachsendes Dorf', 'ach.families.d': '30 Familien wohnen hier.',
  'ach.happy': 'Ganz entspannt', 'ach.happy.d': 'Stimmung über 90 % mit mindestens 25 Familien.',
  'ach.seasons': 'Vier Jahreszeiten', 'ach.seasons.d': 'Ein ganzes Jahr im Dorf.',
  'ach.level5': 'Stufe 5', 'ach.level5.d': 'Stufe 5 erreicht.',
  'ach.level10': 'Stufe 10', 'ach.level10.d': 'Stufe 10 erreicht.',
  'help.title': 'Anleitung',
  'help.goal': '<b>Ziel:</b> Die Familien wollen zur Bäckerei, ins Café, in die Badi und an weitere Orte. Verbinde alles mit Strassen. Jede Hin- und Rückfahrt bringt ein Herz und Franken. Mit genug Herzen steigt das Dorf eine Stufe auf.',
  'help.build': '<b>Bauen:</b> Mit gedrückter Maustaste oder dem Finger ziehen. Rechtsklick entfernt ein Feld. Rückgängig ({key}) nimmt Bauschritte zurück.',
  'help.junctions': '<b>Kreuzungen:</b> An normalen Kreuzungen halten alle kurz an, und wer zuerst da ist, fährt zuerst. Im Kreisel haben Autos im Kreis Vortritt, der Verkehr fliesst ohne Halt. Ampeln regeln sehr volle Kreuzungen, die Grünphasen stellst du per Klick ein.',
  'help.driveways': '<b>Einfahrten:</b> Rechts rein, rechts raus: Autos biegen nach rechts in Einfahrten ein und fahren nach rechts wieder hinaus. Gewendet wird an Kreuzungen, in Kreiseln oder am Ende einer Sackgasse. Durchgangsverkehr hat Vortritt.',
  'help.goods': '<b>Ware:</b> Läden verkaufen Ware. Lieferwagen kommen über den Ortseingang mit dem blauen Ortsschild. Ein leerer Laden verdient nichts.',
  'help.mood': '<b>Stimmung:</b> Lange Fahrten und Staus drücken die Stimmung. Unter {pct} zieht niemand mehr zu. Bäume beim Haus helfen.',
  'help.camera': '<b>Karte:</b> Zoomen mit dem Mausrad oder zwei Fingern. Verschieben mit der rechten oder mittleren Maustaste, mit Leertaste und Ziehen, mit den Pfeiltasten oder WASD, mit Umschalttaste und Mausrad oder mit zwei Fingern.',
  'help.keys': '<b>Tasten:</b> 1–6\u00a0Werkzeuge · Leertaste Pause · V\u00a0Verkehrsansicht · + / −\u00a0Zoom · 0\u00a0ganze Karte · Pfeiltasten / WASD verschieben · {key} rückgängig · H\u00a0Anleitung · Esc schliesst Infos, sonst Menü',
  'save.title': 'Spielstand', 'save.export': 'Exportieren', 'save.exportD': 'Kopiere diesen Text, um dein Dorf zu sichern oder auf einem anderen Gerät weiterzuspielen.',
  'save.copy': 'Kopieren', 'save.import': 'Importieren', 'save.importD': 'Füge einen exportierten Spielstand ein. Dein aktuelles Dorf wird ersetzt.',
  'save.load': 'Laden', 'save.invalid': 'Das ist kein gültiger Spielstand.',
  'insp.family': 'Familie {name}', 'insp.log': 'Fahrtenbuch', 'insp.logEmpty': 'Noch keine Fahrten.',
  'insp.trees': 'Bäume nebenan: {n}', 'insp.stock': 'Ware', 'insp.visits': 'Besuche', 'insp.deliveries': 'Lieferungen erhalten',
  'insp.gateD': 'Hier kommen Lieferwagen ins Dorf.', 'insp.gateTrucks': 'Lieferwagen unterwegs',
  'insp.light': 'Ampel', 'insp.lightNS': 'Grün Nord–Süd', 'insp.lightEW': 'Grün Ost–West',
  'insp.lightD': 'Längere Grünphasen für die Richtung mit mehr Verkehr.', 'insp.kreisel': 'Kreisel', 'insp.kreiselD': 'Autos im Kreis haben Vortritt. Wer einfährt, wartet auf eine Lücke.',
  'insp.waiting': 'Wartende Autos', 'insp.car': 'Auto der Familie {name}', 'insp.truck': 'Lieferwagen', 'insp.time': 'Unterwegs seit {n} s',
  'insp.remove': 'Entfernen', 'insp.close': 'Schliessen', 'insp.noDoor': 'Braucht eine Strasse vor der Tür.',
  'tut.skip': 'Überspringen', 'tut.next': 'Weiter', 'tut.step': 'Schritt {a} von {b}',
  'tut.0': 'Willkommen in {town}! Die Familien möchten zur Bäckerei. Zieh eine Strasse vom Haus mit der Sprechblase bis zur Dorfstrasse.',
  'tut.1': 'Wunderbar! Jede Hin- und Rückfahrt bringt ein Herz und ein paar Franken. Sammle 5 Herzen.',
  'tut.2': 'Zoome mit dem Mausrad oder zwei Fingern. Verschiebe die Karte mit der rechten Maustaste, den Pfeiltasten oder zwei Fingern.',
  'tut.3': 'Neue Familien ziehen zu. Verbinde ihre Häuser und erreiche Stufe 2: Dann gibt es Kreisel.',
  'tut.4': 'Kreisel sind da! Setz einen auf eine Kreuzung mit drei oder mehr Zufahrten.',
  'tut.5': 'Am blauen Ortsschild kommen Lieferwagen an. Verbinde den Ortseingang, damit die Läden Ware bekommen.',
  'err.title': 'Hoppla, da ist etwas schiefgelaufen', 'err.text': 'Dein Dorf ist gespeichert. Lade die Seite neu, dann geht es weiter.',
  'err.reload': 'Neu laden', 'err.details': 'Details',
  'a11y.canvas': 'Karte von {town}. Werkzeuge mit den Tasten 1 bis 6 wählen.',
  // core
  'toast.level.3near': 'Stufe 3: Brücken und Hauptstrassen sind freigeschaltet. Ein Hofladen hat eröffnet.',
  'tip.clearTree': 'Baum fällen · {price}',
  'warn.truck.one': '{shops} bekommt keine Ware: Die Strasse führt nicht zum Ortseingang.',
  'warn.truck.other': '{shops} bekommen keine Ware: Ihre Strassen führen nicht zum Ortseingang.',
  'cost.erase': 'Baum CHF {n}',
  'toast.treeFee': 'Baum gefällt · − CHF {n}',
  // platform
  'toast.update': 'Eine neue Version von Kreiselglück ist bereit. Sie startet beim nächsten Öffnen des Spiels.',
  'menu.version': 'Version {v}',
  // uiA: dialogs, HUD and screen-reader texts
  'hud.timeAria': '{clock} Uhr, Tag {n}, {season}. Statistik öffnen',
  'hud.levelAria': 'Stufe {n}: {a} von {b} Fahrten bis zur nächsten Stufe',
  'btn.pauseTip': 'Pause (Leertaste)',
  'tip.poor': 'zu wenig Geld',
  'insp.lessAria': '{dir}: kürzer', 'insp.moreAria': '{dir}: länger',
  'set.mutedHint': 'Der Ton ist ausgeschaltet. Wenn du einen Regler bewegst, geht er wieder an.',
  'set.unmute': 'Ton einschalten',
  'stats.dayN': 'Tag {n}',
  'save.copied': 'Kopiert ✓',
  'btn.playTip': 'Weiter (Leertaste)', 'btn.pauseKey': 'Leertaste',
  // uiC: plurals (.one / .other), shop names with articles, formats and texts
  'fmt.pct': '{n} %',
  'key.undo': 'Strg+Z', 'key.undo.mac': '⌘Z',
  'a11y.tools': 'Werkzeuge',
  'toast.spent': '− CHF {n}',
  'toast.locked.kreisel': 'Kreisel gibt es ab Stufe {n}.',
  'toast.locked.main': 'Hauptstrassen gibt es ab Stufe {n}.',
  'toast.locked.ampel': 'Ampeln gibt es ab Stufe {n}.',
  'the.bakery.one': 'die Bäckerei', 'the.bakery.other': '{count} Bäckereien',
  'the.cafe.one': 'das Café', 'the.cafe.other': '{count} Cafés',
  'the.farm.one': 'der Hofladen', 'the.farm.other': '{count} Hofläden',
  'the.post.one': 'die Post', 'the.post.other': '{count} Poststellen',
  'the.badi.one': 'die Badi', 'the.badi.other': '{count} Badis',
  'the.lib.one': 'die Bibliothek', 'the.lib.other': '{count} Bibliotheken',
  'at.bakery': 'in der Bäckerei', 'at.cafe': 'im Café', 'at.farm': 'im Hofladen', 'at.post': 'auf der Post', 'at.badi': 'in der Badi', 'at.lib': 'in der Bibliothek',
  'goals.hearts.one': 'Insgesamt {count} Herz', 'goals.hearts.other': 'Insgesamt {count} Herzen',
  'goals.families.one': '{count} Familie', 'goals.families.other': '{count} Familien',
  'goals.full': 'Das Dorf ist voll: Für weitere Häuser hat es keinen Platz mehr.',
  'next.sb.2': 'ein Café', 'next.sb.3': 'ein Hofladen', 'next.sb.4': 'die Post',
  'warn.shops.one': '{shops} braucht noch eine Strasse.', 'warn.shops.other': '{shops} brauchen noch eine Strasse.',
  'warn.noDoor.one': 'Ein Haus hat noch keine Strasse vor der Tür.', 'warn.noDoor.other': '{count} Häuser haben noch keine Strasse vor der Tür.',
  'warn.lost.one': 'Eine Familie findet keinen Weg. Achte auf die Sprechblase.', 'warn.lost.other': '{count} Familien finden keinen Weg. Achte auf die Sprechblasen.',
  'warn.empty.one': 'Ein Laden hat keine Ware mehr und verdient nichts.', 'warn.empty.other': '{count} Läden haben keine Ware mehr und verdienen nichts.',
  'warn.moodLow': 'Die Stimmung ist gedrückt. Kürzere Wege und weniger Staus helfen.',
  'tip.gate.one': 'Ortseingang · {count} Lieferung', 'tip.gate.other': 'Ortseingang · {count} Lieferungen',
  'menu.how2.sb': '<b>Jede Hin- und Rückfahrt bringt ein Herz.</b> Mit genug Herzen wächst das Dorf, und neue Läden eröffnen.',
  'insp.shopSub': '{n} zu Besuch',
  'insp.gateConnect': 'Verbinde den Ortseingang mit einer Strasse.',
};

const en: Dict = {
  'season.0': 'Spring', 'season.1': 'Summer', 'season.2': 'Autumn', 'season.3': 'Winter',
  'hud.clock': 'Time, day and season (open statistics)',
  'hud.day': 'Day {n} · {season}',
  'hud.money': 'Village funds',
  'hud.unlimited': 'unlimited',
  'hud.mood': 'Village mood: {n}%',
  'hud.level': 'Level {n}',
  'hud.levelTip': 'Hearts to the next level',
  'btn.pause': 'Pause', 'btn.speed': 'Speed', 'btn.heat': 'Traffic view',
  'btn.soundOn': 'Mute', 'btn.soundOff': 'Unmute', 'btn.menu': 'Menu', 'btn.zoomIn': 'Zoom in',
  'btn.zoomOut': 'Zoom out', 'btn.fit': 'Whole map', 'btn.close': 'Close', 'btn.back': 'Back',
  'tool.road': 'Road', 'tool.road.s': 'Road', 'tool.road.tip': 'Drag roads (1). Crossing water builds bridges.',
  'tool.main': 'Main road', 'tool.main.s': 'Main', 'tool.main.tip': 'Build or upgrade main roads (2): faster travel.',
  'tool.kreisel': 'Roundabout', 'tool.kreisel.s': 'Round', 'tool.kreisel.tip': 'Put a roundabout on a junction (3): traffic flows without stopping.',
  'tool.ampel': 'Lights', 'tool.ampel.s': 'Lights', 'tool.ampel.tip': 'Place traffic lights (4). Click lights to set green phases.',
  'tool.tree': 'Tree', 'tool.tree.s': 'Tree', 'tool.tree.tip': 'Plant trees (5). Two trees next to a home make the family happier.',
  'tool.erase': 'Remove', 'tool.erase.s': 'Remove', 'tool.erase.tip': 'Remove (6). Roads, bridges, roundabouts and lights are refunded; trees are not.',
  'tool.undo': 'Undo', 'tool.undo.s': 'Undo', 'tool.undo.tip': 'Undo ({key})',
  'cost': 'CHF {n}', 'cost.free': 'free', 'cost.locked': 'from level {n}',
  'tip.road': 'Road · {price}', 'tip.bridge': 'Bridge · {price}', 'tip.upgrade': 'Upgrade to main road · {price}',
  'tip.main': 'Main road · {price}', 'tip.blocked': 'Nothing can be built here', 'tip.bridgeLocked': 'Bridges from level {n}',
  'tip.kreisel': 'Roundabout · {price}', 'tip.ampel': 'Traffic lights · {price}', 'tip.needs3': 'Needs a junction with 3+ arms',
  'tip.tree': 'Tree · {price}', 'tip.erase': 'Remove', 'tip.spent': 'Spent: CHF {n}',
  'tip.house': 'The {name} family · {status}', 'tip.shop': '{shop} · {n} visiting · stock {stock}/{max}',
  'tip.car': 'The {name} family · {status}',
  'tip.truck': 'Delivery van · {status}', 'tip.light': 'Lights · green N–S {a} s, E–W {b} s', 'tip.kreiselTile': 'Roundabout',
  'status.home': 'at home', 'status.wants': 'wants to go {to}', 'status.noRoad': 'no road at the door', 'status.out': 'on the way {to}',
  'status.back': 'heading home', 'status.deliver': 'delivering {to}', 'status.return': 'driving back',
  'svc.bakery': 'Bakery', 'svc.cafe': 'Café', 'svc.farm': 'Farm shop', 'svc.post': 'Post office', 'svc.badi': 'Lido', 'svc.lib': 'Library', 'svc.gate': 'Village entrance',
  'to.bakery': 'to the bakery', 'to.cafe': 'to the café', 'to.farm': 'to the farm shop', 'to.post': 'to the post office', 'to.badi': 'to the lido', 'to.lib': 'to the library',
  'goals.sum': 'Level {n} · {a} of {b} hearts',
  'goals.next': 'Next level: {what}.',
  'next.2': 'roundabouts and a café', 'next.3': 'bridges, main roads and a farm shop', 'next.4': 'traffic lights and the post office',
  'next.5': 'the lido by the lake', 'next.6': 'a library', 'next.n': 'a new place in the village',
  'warn.mood': 'The mood is low, so nobody is moving in right now. Shorter trips and fewer jams help.',
  'warn.gate': 'Connect the village entrance: delivery vans bring goods to the shops.',
  'hint.1': 'Homes on the same street are handy, but every driveway is a small junction.',
  'hint.2': 'At plain junctions everyone stops briefly, and whoever arrives first goes first. On a roundabout, cars on the ring have priority and traffic flows without stopping.',
  'hint.3': 'Drag roads across water to build bridges. Main roads are faster and attract traffic.',
  'hint.4': 'Traffic lights pay off at very busy junctions; otherwise a roundabout usually flows better. Click lights to set green phases.',
  'hint.5': 'The traffic view (V) shows where it jams. Two trees next to a home make the family happier.',
  'hint.sandbox': 'Sandbox: everything is unlocked. Try roundabouts and lights side by side.',
  'toast.money': 'Not enough money in the village funds. Every trip earns a few francs.',
  'toast.bridgeLocked': 'Bridges unlock at level {n}.',
  'toast.houseStays': 'The {name} family lives here.',
  'toast.gateStays': 'The village entrance stays where it is.',
  'toast.shopStays': '{shop} stays where it is.',
  'toast.kreiselRoad': 'A roundabout belongs on a junction.',
  'toast.needs3': 'That needs a junction with at least three arms.',
  'toast.nothingUndo': 'Nothing to undo.',
  'toast.sandbox': 'Sandbox: everything is unlocked and money is unlimited.',
  'toast.season': '{season} in {town}.',
  'toast.level.2': 'Level 2: roundabouts unlocked, and a café has opened.',
  'toast.level.3': 'Level 3: bridges and main roads unlocked. There’s a farm shop across the water.',
  'toast.level.4': 'Level 4: traffic lights unlocked. The post office is here.',
  'toast.level.5': 'Level 5: the lido by the lake is open.',
  'toast.level.6': 'Level 6: a library for long evenings.',
  'toast.level.n': 'Level {n}! New in the village: {shop}.',
  'toast.levelPlain': 'Level {n}!',
  'toast.bonus': 'Plus a CHF {n} bonus.',
  'toast.achievement': 'Badge earned: {name}',
  'toast.copied': 'Save copied.',
  'toast.copyFailed': 'Copying didn’t work. Select the text and copy it yourself.',
  'toast.imported': 'Save loaded: {town}.',
  'toast.offline': 'Kreiselglück now works offline too.',
  'toast.saveBroken': 'Your previous save could not be loaded. It is kept under Menu → Save file.',
  'save.backup': 'Backed-up old save', 'save.backupD': 'This save could not be loaded. Copy it if you want to keep it.',
  'menu.lead': 'Build roads, roundabouts and traffic lights for {town}, so everyone gets to the bakery, the café and the lake without stress.',
  'menu.how1': '<b>Drag to build roads.</b> Homes connect to the road at their door by themselves.',
  'menu.how2': '<b>Every round trip earns a heart</b> and a few francs. Hearts unlock roundabouts, bridges and traffic lights.',
  'menu.how3': '<b>No game over.</b> Jams only lower the mood. Days, nights and seasons drift gently by.',
  'menu.continue': 'Continue', 'menu.start': 'Let’s go', 'menu.new': 'New village', 'menu.settings': 'Settings',
  'menu.stats': 'Statistics', 'menu.achievements': 'Badges', 'menu.help': 'How to play', 'menu.save': 'Save file',
  'menu.foot': 'Inspired by the traffic-planning game Trafficity, but with its own twist. Your village is saved in this browser.',
  'new.title': 'Found a new village', 'new.name': 'Village name', 'new.map': 'Landscape', 'new.size': 'Size', 'new.mode': 'Mode',
  'map.river': 'River valley', 'map.river.d': 'A river splits the valley, with a lake sparkling beyond.',
  'map.lake': 'Lakeside', 'map.lake.d': 'A big lake with an island, a stream and plenty of shore.',
  'map.alps': 'Mountain valley', 'map.alps.d': 'A narrow valley between peaks with a mountain stream.',
  'size.S': 'Small', 'size.M': 'Medium', 'size.L': 'Large',
  'mode.cozy': 'Cosy', 'mode.cozy.d': 'Levels, francs and badges. With a tutorial.',
  'mode.sandbox': 'Sandbox', 'mode.sandbox.d': 'Everything unlocked, unlimited money, no badges.',
  'new.seed': 'Seed (optional, for the same landscape)', 'new.go': 'Found village',
  'new.replace': 'This replaces your current village {town}. Export it first if you want to keep it.',
  'set.title': 'Settings', 'set.lang': 'Language', 'set.music': 'Music', 'set.sfx': 'Sound effects', 'set.motion': 'Reduce motion',
  'set.grid': 'Show grid',
  'stats.title': 'Statistics', 'stats.days': 'Trips per day', 'stats.avg': 'Avg. trip time', 'stats.families': 'Families',
  'stats.trips': 'Total trips', 'stats.deliveries': 'Deliveries', 'stats.roads': 'Road tiles', 'stats.kreisel': 'Roundabouts',
  'stats.lights': 'Traffic lights', 'stats.bridges': 'Bridge tiles', 'stats.mood': 'Mood', 'stats.today': 'today',
  'stats.empty': 'Trips per day appear here after the first day.', 'stats.seed': 'Seed {seed}', 'stats.sec': '{n} s',
  'ach.title': 'Badges', 'ach.progress': '{a} of {b}', 'ach.sandbox': 'Badges are off in sandbox mode.', 'ach.count': '{a} of {b} earned',
  'ach.firstTrip': 'First trip', 'ach.firstTrip.d': 'A family comes home happy.',
  'ach.trips100': 'A hundred trips', 'ach.trips100.d': '100 round trips.',
  'ach.trips500': 'Traffic hub', 'ach.trips500.d': '500 round trips.',
  'ach.kreisel': 'Roundabout joy', 'ach.kreisel.d': 'Built the first roundabout.',
  'ach.kreisel5': 'Roundabout royalty', 'ach.kreisel5.d': 'Five roundabouts in the village at once.',
  'ach.bridge': 'Bridge builder', 'ach.bridge.d': 'Built five bridge tiles.',
  'ach.main': 'Main artery', 'ach.main.d': 'Built 20 main road tiles.',
  'ach.lights': 'Signal pro', 'ach.lights.d': 'Adjusted green phases three times.',
  'ach.delivery': 'Supply chain', 'ach.delivery.d': 'Received 10 deliveries.',
  'ach.green': 'Green village', 'ach.green.d': 'Planted 25 trees.',
  'ach.night': 'Night owl', 'ach.night.d': '10 trips after 9 pm.',
  'ach.families': 'Growing village', 'ach.families.d': '30 families live here.',
  'ach.happy': 'All relaxed', 'ach.happy.d': 'Mood above 90% with at least 25 families.',
  'ach.seasons': 'Four seasons', 'ach.seasons.d': 'A whole year in the village.',
  'ach.level5': 'Level 5', 'ach.level5.d': 'Reached level 5.',
  'ach.level10': 'Level 10', 'ach.level10.d': 'Reached level 10.',
  'help.title': 'How to play',
  'help.goal': '<b>Goal:</b> Families want to go to the bakery, the café, the lido and more. Connect everything with roads. Every round trip earns a heart and francs. With enough hearts the village levels up.',
  'help.build': '<b>Building:</b> Drag with the mouse or your finger. Right-click removes a tile. Undo ({key}) takes back building steps.',
  'help.junctions': '<b>Junctions:</b> At plain junctions everyone stops briefly, and whoever arrives first goes first. On roundabouts, cars on the ring have priority and traffic flows without stopping. Traffic lights handle very busy junctions; click them to set the green phases.',
  'help.driveways': '<b>Driveways:</b> Right in, right out: cars turn right into driveways and turn right again to leave. They turn around at junctions, roundabouts or in dead ends. Through traffic has priority.',
  'help.goods': '<b>Goods:</b> Shops sell goods. Delivery vans arrive through the village entrance with the blue sign. An empty shop earns nothing.',
  'help.mood': '<b>Mood:</b> Long trips and jams lower the mood. Below {pct}, nobody moves in. Trees next to homes help.',
  'help.camera': '<b>Map:</b> Zoom with the mouse wheel or two fingers. Pan with the right or middle mouse button, Space and drag, the arrow keys or WASD, Shift and the mouse wheel, or two fingers.',
  'help.keys': '<b>Keys:</b> 1–6\u00a0tools · Space pause · V\u00a0traffic view · + / −\u00a0zoom · 0\u00a0whole map · arrow keys / WASD pan · {key} undo · H\u00a0help · Esc closes info, otherwise menu',
  'save.title': 'Save file', 'save.export': 'Export', 'save.exportD': 'Copy this text to back up your village or continue on another device.',
  'save.copy': 'Copy', 'save.import': 'Import', 'save.importD': 'Paste an exported save. Your current village will be replaced.',
  'save.load': 'Load', 'save.invalid': 'That is not a valid save.',
  'insp.family': 'The {name} family', 'insp.log': 'Trip log', 'insp.logEmpty': 'No trips yet.',
  'insp.trees': 'Trees nearby: {n}', 'insp.stock': 'Stock', 'insp.visits': 'Visits', 'insp.deliveries': 'Deliveries received',
  'insp.gateD': 'Delivery vans enter the village here.', 'insp.gateTrucks': 'Vans on the road',
  'insp.light': 'Traffic lights', 'insp.lightNS': 'Green north–south', 'insp.lightEW': 'Green east–west',
  'insp.lightD': 'Give the busier direction a longer green phase.', 'insp.kreisel': 'Roundabout', 'insp.kreiselD': 'Cars on the ring have priority. Entering cars wait for a gap.',
  'insp.waiting': 'Waiting cars', 'insp.car': 'The {name} family’s car', 'insp.truck': 'Delivery van', 'insp.time': 'On the road for {n} s',
  'insp.remove': 'Remove', 'insp.close': 'Close', 'insp.noDoor': 'Needs a road at the door.',
  'tut.skip': 'Skip', 'tut.next': 'Next', 'tut.step': 'Step {a} of {b}',
  'tut.0': 'Welcome to {town}! The families want to go to the bakery. Drag a road from the home with the speech bubble to the village street.',
  'tut.1': 'Lovely! Every round trip earns a heart and a few francs. Collect 5 hearts.',
  'tut.2': 'Zoom with the mouse wheel or two fingers. Pan with the right mouse button, the arrow keys or two fingers.',
  'tut.3': 'New families are moving in. Connect their homes and reach level 2 to unlock roundabouts.',
  'tut.4': 'Roundabouts are here! Put one on a junction with three or more arms.',
  'tut.5': 'Delivery vans arrive at the blue sign. Connect the village entrance so the shops get goods.',
  'err.title': 'Oops, something went wrong', 'err.text': 'Your village is saved. Reload the page to carry on.',
  'err.reload': 'Reload', 'err.details': 'Details',
  'a11y.canvas': 'Map of {town}. Choose tools with keys 1 to 6.',
  // core
  'toast.level.3near': 'Level 3: bridges and main roads unlocked. A farm shop has opened.',
  'tip.clearTree': 'Clear tree · {price}',
  'warn.truck.one': '{shops} gets no goods: its road doesn’t lead to the village entrance.',
  'warn.truck.other': '{shops} get no goods: their roads don’t lead to the village entrance.',
  'cost.erase': 'tree CHF {n}',
  'toast.treeFee': 'Tree cleared · − CHF {n}',
  // platform
  'toast.update': 'A new version of Kreiselglück is ready. It starts next time you open the game.',
  'menu.version': 'Version {v}',
  // uiA: dialogs, HUD and screen-reader texts
  'hud.timeAria': '{clock}, day {n}, {season}. Open statistics',
  'hud.levelAria': 'Level {n}: {a} of {b} trips to the next level',
  'btn.pauseTip': 'Pause (Space)',
  'tip.poor': 'not enough money',
  'insp.lessAria': '{dir}: shorter', 'insp.moreAria': '{dir}: longer',
  'set.mutedHint': 'Sound is muted. Moving a slider turns it back on.',
  'set.unmute': 'Turn sound on',
  'stats.dayN': 'Day {n}',
  'save.copied': 'Copied ✓',
  'btn.playTip': 'Resume (Space)', 'btn.pauseKey': 'Space',
  // uiC: plurals (.one / .other), shop names with articles, formats and texts
  'fmt.pct': '{n}%',
  'key.undo': 'Ctrl+Z', 'key.undo.mac': '⌘Z',
  'a11y.tools': 'Tools',
  'toast.spent': '− CHF {n}',
  'toast.locked.kreisel': 'Roundabouts unlock at level {n}.',
  'toast.locked.main': 'Main roads unlock at level {n}.',
  'toast.locked.ampel': 'Traffic lights unlock at level {n}.',
  'the.bakery.one': 'the bakery', 'the.bakery.other': '{count} bakeries',
  'the.cafe.one': 'the café', 'the.cafe.other': '{count} cafés',
  'the.farm.one': 'the farm shop', 'the.farm.other': '{count} farm shops',
  'the.post.one': 'the post office', 'the.post.other': '{count} post offices',
  'the.badi.one': 'the lido', 'the.badi.other': '{count} lidos',
  'the.lib.one': 'the library', 'the.lib.other': '{count} libraries',
  'at.bakery': 'at the bakery', 'at.cafe': 'at the café', 'at.farm': 'at the farm shop', 'at.post': 'at the post office', 'at.badi': 'at the lido', 'at.lib': 'at the library',
  'goals.hearts.one': '{count} heart in total', 'goals.hearts.other': '{count} hearts in total',
  'goals.families.one': '{count} family', 'goals.families.other': '{count} families',
  'goals.full': 'The village is full: there is no room for more homes.',
  'next.sb.2': 'a café', 'next.sb.3': 'a farm shop', 'next.sb.4': 'the post office',
  'warn.shops.one': '{shops} still needs a road.', 'warn.shops.other': '{shops} still need a road.',
  'warn.noDoor.one': 'One home has no road at its door yet.', 'warn.noDoor.other': '{count} homes have no road at their door yet.',
  'warn.lost.one': 'One family can’t find a way. Look for the speech bubble.', 'warn.lost.other': '{count} families can’t find a way. Look for the speech bubbles.',
  'warn.empty.one': 'One shop is out of stock and earns nothing.', 'warn.empty.other': '{count} shops are out of stock and earn nothing.',
  'warn.moodLow': 'The mood is low. Shorter trips and fewer jams help.',
  'tip.gate.one': 'Village entrance · {count} delivery', 'tip.gate.other': 'Village entrance · {count} deliveries',
  'menu.how2.sb': '<b>Every round trip earns a heart.</b> With enough hearts the village grows and new shops open.',
  'insp.shopSub': '{n} visiting',
  'insp.gateConnect': 'Connect the entrance to a road.',
};

const DICTS: Record<Lang, Dict> = { de, en };
const LOCALE: Record<Lang, string> = { de: 'de-CH', en: 'en-GB' };
let lang: Lang = 'de';

/** Formatters for the current language (rebuilt in setLang). */
let fmt = makeFormats('de');
function makeFormats(l: Lang) {
  const loc = LOCALE[l];
  return {
    plural: new Intl.PluralRules(loc),
    num: new Intl.NumberFormat(loc),
    list: new Intl.ListFormat(loc, { type: 'conjunction' }),
  };
}

/**
 * Picks the language from the browser's list: the first German (also Swiss German, gsw)
 * or English entry wins. Lists with neither get English.
 */
export function detectLang(langs?: readonly string[]): Lang {
  if (!langs) {
    if (typeof navigator === 'undefined') return 'de';
    langs = navigator.languages?.length ? navigator.languages : [navigator.language || 'de'];
  }
  for (const l of langs) {
    const x = String(l).toLowerCase();
    if (/^(de|gsw)(-|_|$)/.test(x)) return 'de';
    if (/^en(-|_|$)/.test(x)) return 'en';
  }
  return 'en';
}
export function setLang(l: Lang): void {
  lang = l;
  fmt = makeFormats(l);
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}
export function getLang(): Lang { return lang; }

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);
const UNESC: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

const lookup = (key: string): string | undefined => DICTS[lang][key] ?? DICTS.de[key];

/**
 * Translate a key. Parameter values are escaped, so results are safe to use as HTML.
 * A numeric `count` parameter picks the plural form (`key.one`, `key.other`) and is shown formatted.
 */
export function t(key: string, params?: Record<string, string | number>): string {
  let k = key;
  const count = params?.count;
  if (typeof count === 'number') {
    const form = `${key}.${fmt.plural.select(count)}`;
    if (lookup(form) !== undefined) k = form;
    else if (lookup(`${key}.other`) !== undefined) k = `${key}.other`;
  }
  let s = lookup(k) ?? key;
  if (params) {
    for (const [p, v] of Object.entries(params)) {
      const val = p === 'count' && typeof v === 'number' ? num(v) : String(v);
      s = s.split(`{${p}}`).join(esc(val));
    }
  }
  return s;
}

/** Plain-text variant (for textContent / aria labels). Entities are decoded in one pass. */
export function tt(key: string, params?: Record<string, string | number>): string {
  return t(key, params).replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => UNESC[e]);
}

/** A number in the local format (de-CH: 1'234, en: 1,234). */
export const num = (n: number): string => fmt.num.format(n);
/** Money amounts use the same grouping. */
export const money = num;
/** A rounded percentage, e.g. '72 %' (de) or '72%' (en). */
export const pct = (n: number): string => tt('fmt.pct', { n: num(Math.round(n)) });
/** Joins items as 'a, b und c' / 'a, b and c'. */
export const list = (items: string[]): string => fmt.list.format(items);
/** Capitalises the first letter, for names used at the start of a sentence. */
export const cap = (s: string): string => s.charAt(0).toLocaleUpperCase(LOCALE[lang]) + s.slice(1);

export const KEYS_DE = Object.keys(de);
export const KEYS_EN = Object.keys(en);
