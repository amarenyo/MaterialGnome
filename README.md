# Material GNOME

Modulare Erweiterung für Fedora 45 und GNOME Shell 51. Die Medien-Capsule in der oberen Leiste verwendet MPRIS. Cover, Titel und Play/Pause bleiben beim Aufklappen dieselben Elemente. Lokale Cover werden aus Datei-URLs geladen. Für andere Quellen erscheint ein Musiksymbol.

[Installationspaket](dist/material-gnome@amarenyo.shell-extension.zip) · [Aufnahme der Shell](dist/capsule.webm)

## Cover und Thumbnails

Die kompakte Capsule füllt den Kreis mit einem zentrierten Ausschnitt. Beim Öffnen bleiben Bilder mit Albumangabe (`xesam:album`) quadratisch zugeschnitten. Andere Thumbnails behalten ihr Seitenverhältnis. Die Capsule verwendet die tatsächlichen Abmessungen der geladenen Textur.

Eine stark weichgezeichnete Kopie des Motivs blendet sich über dem Menü-Hintergrund ein. Mit Blur my Shell bleibt dessen Desktop-Weichzeichnung darunter sichtbar. Ohne lokales Bild erscheint nur das Musiksymbol.

![Geöffnete Capsule mit Albumhintergrund](dist/album-1080p.png)

## Installation

Aus dem Projektordner ausführen.

```sh
gnome-extensions install --force dist/material-gnome@amarenyo.shell-extension.zip
```

Abmelden und wieder anmelden, dann aktivieren.

```sh
gnome-extensions enable material-gnome@amarenyo
```

Bei einem Update von Version 6 zuerst die Erweiterung deaktivieren und erst nach einer neuen Anmeldung wieder aktivieren. Bereits transparente Fenster lassen sich durch Minimieren mit Super+H und erneutes Auswählen mit Alt+Tab wiederherstellen.

Die UUID bleibt gegenüber Version 5 gleich. Andere Erweiterungen für dieselben Gesten oder Shell-Animationen können sich gegenseitig beeinflussen. Zum Testen Touchpad Gesture Customization und Nonlinear Animation vorübergehend abschalten.

## Blur my Shell

[Blur my Shell](https://extensions.gnome.org/extension/3193/blur-my-shell/) separat installieren und aktivieren. Getestet mit Version 78. Die Capsule registriert sich mit der offiziellen CSS-Klasse `bms-popup-blur-target`. Ohne Blur bleibt das normale Shell-Menüdesign erhalten.

Optional aktiviert `./configure-blur.sh` die Erweiterung und setzt die Blur-Schalter für Panel, Übersicht, Dash-to-Dock, App-Ordner, Menüs, Schnelleinstellungen und Benachrichtigungen dauerhaft auf aktiv. Das GNOME-Dash ist Teil der Übersicht. Die Effektparameter bleiben in Blur my Shell einstellbar.

## Gesten

| Geste | Funktion |
| --- | --- |
| Drei Finger horizontal | App auswählen und beim Loslassen wechseln |
| Vier Finger horizontal | Nativer Arbeitsflächenwechsel von GNOME 51 |
| Drei Finger spreizen oder zusammenziehen | Strg+T oder Strg+W an die aktive App senden |
| Vier Finger spreizen oder zusammenziehen | Neues Fenster der App anfordern oder fokussiertes Fenster schliessen |

Strg+W kann je nach App auch das ganze Fenster schliessen. Neue Fenster setzen Unterstützung durch die App voraus. Bei Abbruch oder Fokuswechsel verwirft die Erweiterung die Pinch-Geste. Vertikale Wischgesten bleiben bei GNOME.

## Entwicklung und Prüfung

`./build.sh` führt die GJS-Tests aus und baut das ZIP. `gjs -m tests/check.js` prüft Layout und Symmetrie über 101 Zwischenstände, Richtungswechsel, reduzierte Bewegung, Gestenschwellen und Abbruch. `tests/player.py` stellt einen MPRIS-Testdienst für einen separaten D-Bus bereit.

Unter Fedora 45 mit GNOME Shell 51.1 in isolierten Wayland-Sitzungen geprüft, hell und dunkel mit und ohne Testplayer und mit St-Skalierungsfaktoren 1 und 2. Seit Version 8 ist die kompakte Capsule 196 logische Pixel breit. Der Titel wird bei 1920×1080 ohne nachträgliche Verkleinerung gerendert. Der runde Play-Button hat oben, unten und rechts jeweils zwei Pixel Abstand. [Vorschau bei 100 %](dist/panel-1080p.png) Die Skalierung wurde im Shell-Theme erzwungen. Physische HiDPI-Monitore und fraktionale Skalierung bleiben offen.

Ab Version 7 verwaltet GNOME Fensteranimationen wieder vollständig selbst. Version 6 konnte beim Öffnen die Deckkraft auf 0 zurücksetzen. `./tests/window-visibility.sh` prüft in einer separaten GNOME-Sitzung mit GNOME Text Editor die Sichtbarkeit nach Öffnen, Übersicht und Wiederherstellen.

Die Testläufe erfassten die Animationen von Übersicht, App-Raster und Arbeitsflächen sowie die Blur-Ziele für Capsule und Schnelleinstellungen. Die übrigen Blur-Flächen wurden nicht einzeln visuell abgenommen. Simulierte Pinch-Ereignisse liefen mit GNOME Text Editor. Die echte Touchpad-Erkennung und das Verhalten in weiteren Apps müssen auf Hardware geprüft werden. Die Aufnahme aus Version 6 zeigt einen Bildausschnitt der Test-Shell mit 10 Bildern pro Sekunde und simulierten Mediendaten.

Die Shell-Integration verwendet interne GNOME-51-Schnittstellen. Sie behält die nativen Übergänge und deren Abschlussbehandlung bei und berechnet die Federbewegung mit demselben Solver wie die Capsule.
