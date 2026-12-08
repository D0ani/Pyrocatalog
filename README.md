# 🎆 PyroCatalog

Feuerwerk bei Discountern und Märkten auf einen Blick: Sortiment, Preise und Bilder von Lidl, Aldi, Kaufland, REWE, Penny, Netto, Norma und weiteren Märkten. Dazu gibt es eine Einkaufsliste mit Druckansicht.

**Live:** https://d0ani.github.io/Pyrocatalog/

## Funktionen

- **Preise:** Oben steht der aktuelle Preis, darunter der Vorjahrespreis als „(alt)“.
- **Markierung „Unklar“:** Sie steht an Artikeln, die für die aktuelle Saison noch nicht bestätigt sind (nur Vorjahres-Sortiment oder Preis offen). Sobald der Artikel bestätigt ist, fällt sie weg.
- **Markierung „Regional“:** Der Artikel ist nur in manchen Filialen oder Regionen erhältlich.
- **Standort:** Über PLZ oder Bundesland werden nur die Märkte angezeigt, die es in deiner Region gibt.
- **Filter:** Suche, Kategorie, Klasse F1/F2, Sortierung, „Nur bestätigte“.
- **Einkaufsliste:** nach Markt gruppiert, mit Summen. Sie bleibt im Browser gespeichert und lässt sich drucken.

## Projektstruktur

```
index.html                 Seite (nur Markup)
css/style.css              eigenes Design (Feuerwerks-Theme auf Bootstrap 5.3)
js/config.js               von Hand gepflegt: Regionen der Märkte, PLZ-Zuordnung, Kategorien
js/app.js                  Anwendungslogik
daten/maerkte.js           automatisch erzeugt: Märkte, Saison, Stand
daten/<markt>.js           automatisch erzeugt: Produkte je Markt (werden bei Bedarf nachgeladen)
bilder/<id>.webp           Produktbilder (260 px, WebP)
bilder/manifest.json       welche Bildversion schon geladen ist
vendor/                    Bootstrap + Bootstrap Icons (lokal, damit die Seite auch offline läuft)
tools/update.py            holt Daten und Bilder und erzeugt daten/
tools/hersteller_bilder.py ergänzt fehlende Bilder von Herstellerseiten (Lesli, Nico)
tools/extras.json          eigene Einträge aus Prospekten
.github/workflows/         tägliche automatische Aktualisierung
```

## Daten aktualisieren

Automatisch: Der Workflow **„Daten aktualisieren“** läuft täglich um 05:17 UTC. Er holt neue Preise und Artikel, lädt neue Bilder und committet nur, wenn sich etwas geändert hat. Über *Actions → Daten aktualisieren → Run workflow* kann man ihn auch von Hand starten.

Lokal:

```bash
pip install -r tools/requirements.txt
python tools/update.py              # Daten + Bilder
python tools/update.py --no-images  # nur Daten
python tools/update.py --offline    # nur aus dem Cache neu erzeugen
```

Eigene Prospektpreise kommen in `tools/extras.json`. Die Dateien in `daten/` werden immer neu erzeugt, deshalb dort nichts von Hand ändern.

> Die Bilder werden bewusst langsam geladen (Standard: 2 s Pause, max. 400 pro Lauf), um den Server von discounterfeuerwerk.de nicht zu überlasten.

## Lokal ansehen

`index.html` einfach im Browser öffnen. Ein Server ist nicht nötig.

## Quellen

- Sortiment, Preise und Bilder: [discounterfeuerwerk.de](https://discounterfeuerwerk.de/)
- Herstellerbilder: [lesli.de](https://lesli.de/), [nico-feuerwerk.de](https://www.nico-feuerwerk.de/)
- Prospekte der Händler

Alle Angaben ohne Gewähr. Preise und Sortiment können je nach Filiale abweichen. Die Zuordnung der Märkte zu Bundesländern ist eine Näherung. Feuerwerk der Kategorie F2 darf nur vom 29. bis 31.12. verkauft werden.
