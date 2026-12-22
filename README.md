# Material GNOME

Modulare Erweiterung für Fedora 45 und GNOME Shell 51. Die Capsule übernimmt die native Datums- und Uhrzeitanzeige und die Höhe der oberen Leiste. Bei laufender oder pausierter Wiedergabe wächst sie symmetrisch um die Uhr. Links erscheint das Cover, rechts ein Visualizer mit drei Balken.

[Installationspaket](dist/material-gnome@amarenyo.shell-extension.zip) · [Aufnahme der Shell](dist/capsule.webm) · [Schnelleinstellungen](dist/control-center.webm)

![Capsule bei laufender Wiedergabe](dist/panel-1080p.png)

- Bei laufender oder pausierter Wiedergabe öffnet ein Klick den Player mit Titel und Steuerung.
- Ohne aktive Medien öffnet der Klick den Kalender. Ein Rechtsklick öffnet ihn auch während der Wiedergabe.
- Wenn der Player über MPRIS den Status „Stopped“ meldet oder beendet wird, zieht sich die Capsule zusammen. Bei „Paused“ bleibt das Cover sichtbar. Die Balken laufen weich bis auf null aus und steigen beim Fortsetzen wieder an.

Unter dem Titel stehen Interpret und Album, sofern der Player sie liefert. Fehlen beide, bleibt nur der Titel. Das Fenstersymbol oben rechts bringt den Player in den Vordergrund.

Der Fortschrittsbalken hält beim Pausieren die letzte Position fest. Zählt der Player die Pause in seiner MPRIS-Position mit, korrigiert die Capsule den Sprung beim Fortsetzen. Ein expliziter Positionswechsel bleibt möglich. `./tests/playback.sh` prüft das mit einer absichtlich weiterlaufenden Uhr in einer separaten GNOME-Sitzung.

## Visualizer

Die drei Balken folgen den tiefen, mittleren und hohen Frequenzen des gesamten Standard-Audioausgangs. Dafür verwendet die Erweiterung lokal `parec` mit dem expliziten Ziel `@DEFAULT_MONITOR@`. Das Mikrofon wird nicht angefordert. Die Audiodaten werden weder gespeichert noch versendet. Auch andere hörbare Apps können die Balken beeinflussen.

Während einer Pause, bei geöffnetem Player, bei deaktivierten Animationen oder reduzierter Bewegung endet die Pegelmessung. Ohne `parec` oder erreichbaren Monitor bleiben die Balken in Ruhe. Die restliche Capsule funktioniert unabhängig davon.

## Cover und Thumbnails

Die kompakte Capsule füllt den Kreis mit einem zentrierten Ausschnitt. Beim Öffnen bleiben Bilder mit Albumangabe (`xesam:album`) quadratisch zugeschnitten. Andere Thumbnails behalten ihr Seitenverhältnis. Die Capsule verwendet die tatsächlichen Abmessungen der geladenen Textur.

Das weichgezeichnete Motiv erscheint in beiden Grössen und bewegt sich während der Wiedergabe. Beim Titelwechsel wechselt das Cover in rund einer Viertelsekunde, während der Farbverlauf etwa anderthalb Sekunden nachzieht. Die kompakte Capsule nutzt die Unschärfe des Panels und eine gemeinsame Maske für die gesamte Kontur. Der zusätzliche Popup-Blur wird erst beim Öffnen eingeblendet. Die Erweiterung lädt nur lokale Datei-URLs. Mit Blur my Shell bleibt dessen Desktop-Weichzeichnung darunter sichtbar. Ohne lokales Bild erscheint nur das Musiksymbol.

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
| Ein Finger am linken Touchpadrand hoch oder runter | Lautstärke erhöhen oder senken |
| Ein Finger am rechten Touchpadrand hoch oder runter | Bildschirm heller oder dunkler stellen |
| Drei Finger horizontal | App auswählen und beim Loslassen wechseln |
| Vier Finger horizontal | Nativer Arbeitsflächenwechsel von GNOME 51 |
| Drei Finger spreizen oder zusammenziehen | Strg+T oder Strg+W an die aktive App senden |
| Vier Finger spreizen oder zusammenziehen | Neues Fenster der App anfordern oder fokussiertes Fenster schliessen |

Strg+W kann je nach App auch das ganze Fenster schliessen. Neue Fenster setzen Unterstützung durch die App voraus. Bei Abbruch oder Fokuswechsel verwirft die Erweiterung die Pinch-Geste. Vertikale Wischgesten bleiben bei GNOME.

### Touchpadränder einrichten

Die Randgesten verwenden die äusseren 7 mm des internen Touchpads. Beginne oberhalb der unteren 7 mm und streiche mit einem Finger senkrecht. Pro 3,5 mm löst die Erweiterung eine GNOME-Medientaste aus. Ein Klick, ein zweiter Finger oder mehr als 4 mm seitliche Abweichung brechen die Geste ab. Die normale Zeigerbewegung bleibt aktiv.

Ab Version 19 enthält das ZIP einen Python-3-Helfer. Für das interne ELAN-Touchpad 04f3:31b0 einmal im Terminal als normaler Benutzer ausführen und die sudo-Abfrage bestätigen.

```bash
bash ~/.local/share/gnome-shell/extensions/material-gnome@amarenyo/touchpad/setup.sh
```

Die udev-Regel gewährt dem eigenen Benutzer dauerhaft Lesezugriff auf das genannte Touchpad. Damit können auch andere Prozesse desselben Benutzers dessen Rohdaten lesen. Der Helfer verarbeitet Fingerpositionen lokal, speichert sie nicht und meldet der Erweiterung nur die vier Aktionen. Ohne Freigabe bleiben die übrigen Funktionen verfügbar. Beim Update einmal ab- und wieder anmelden.

Zum Entfernen denselben Befehl mit `--remove` ausführen und abmelden. `--check` prüft die Regel ohne Änderungen. Andere Touchpad-Modelle werden vom Einrichtungsskript nicht freigeschaltet.

`python3 -B tests/touchpad.py` prüft simulierte Kontakte. `./tests/edge-keys.sh` testet die vier Aktionen in einer separaten Shell mit einem simulierten Leser und einer virtuellen Helligkeitsskala.

## Bewegung und Navigation

![Symmetrische obere Leiste](dist/panel-edges.png)

Die schwarzen Flächen oben links und rechts schliessen bündig mit den Bildschirmecken ab. Nur die Innenseiten sind gerundet. Beim Öffnen der Schnelleinstellungen wandern die Symbole für WLAN, Akku und Lautstärke zu den jeweiligen Bedienelementen, sofern vorhanden. Der Kalender wächst aus der Uhr heraus. Das kurze Datum bewegt sich zur Kalenderüberschrift und erweitert sich zum vollständigen Datum in der Systemsprache. Beide Menüs verwenden die Feder der Medien-Capsule und respektieren reduzierte Bewegung.

[Kalenderanimation](dist/calendar.webm) · [Animation der Schnelleinstellungen](dist/control-center.webm)

Beide Vorschauen zeigen Einzelbilder aus GNOME Shell 51.1 mit der Federbewegung in Schritten von 1/30 Sekunde. Für die Aufnahme wurden ein Testnetzname und ein virtueller Audioausgang verwendet.

`./tests/panel-edges.sh` prüft Symmetrie, zusätzliche Symbole, Richtungswechsel und die Rückkehr zum GNOME-Menü. Mit `TEST_BLUR=1` läuft der Test mit lokal installiertem Blur my Shell.

Version 15 speichert beim ersten Andocken eines XWayland-Fensters der Klasse `Chatgpt` (Codex) dessen freie Position und Grösse. Beim Wechsel der Bildschirmseite bleibt diese Geometrie erhalten. Beim Lösen korrigiert die Erweiterung ein von GNOME gemeldetes Ein-Pixel-Fenster oder einen verbliebenen Kachelrahmen. Wie in Version 14 bleibt das alte Standbild beim Kacheln ausgeblendet. Der Test nutzt ein GTK-3-Fenster mit derselben Fensterklasse und prüft beide Richtungen, Seitenwechsel, manuelles Ändern der Grösse und Maximieren.

Version 13 hält den Hintergrund des Panels bei aktivem Blur my Shell leicht abgedunkelt. Das optionale Blur-Skript lässt die Unschärfe auch in der Übersicht aktiv. Mit `TEST_BLUR=1 ./tests/navigation.sh` lässt sich die Hintergrundfarbe beim Überfahren der Aktivitäten-Schaltfläche in einer isolierten Shell prüfen. Dafür muss Blur my Shell im Benutzerprofil installiert sein.

Ab Version 12 öffnet die Super-Taste die Übersicht mit einer weicheren Federbewegung. Beim vertikalen Wischen ins App-Raster folgt die Ansicht den Fingern und federt nach dem Loslassen ins Ziel. Am Rand des Rasters und der Arbeitsflächen gibt die Ansicht kurz nach. Bei reduzierter Bewegung entfällt der Effekt.

Beim horizontalen Wischen mit drei Fingern wird sofort die benachbarte App markiert. Weiterwischen blättert durch die Liste, Zurückwischen ändert die Auswahl. Beim Loslassen erhält die markierte App den Fokus. Die Auswahl läuft wie bei Alt+Tab im Kreis.

## Entwicklung und Prüfung

`./tests/navigation.sh` prüft in einer isolierten GNOME-Shell mit Texteditor und Taschenrechner die Auswahl und den tatsächlichen Fensterfokus. Der Test nutzt eine virtuelle Super-Taste und simulierte Wischbewegungen und prüft auch das Zurückfedern am Rand des App-Rasters.

`./build.sh` führt die GJS-Tests aus und baut das ZIP. `gjs -m tests/check.js` prüft Layout und Symmetrie über 101 Zwischenstände, Richtungswechsel, reduzierte Bewegung, Gestenschwellen und Abbruch. `tests/player.py` stellt einen MPRIS-Testdienst für einen separaten D-Bus bereit.

Version 11 wurde in isolierten Wayland-Sitzungen unter Fedora 45 mit GNOME Shell 51.1 bei 1920×1080 geprüft. Der Test nutzte einen virtuellen PipeWire-Ausgang mit Testtönen, einen MPRIS-Testdienst und simulierte Mausklicks. Die Breite passt sich der Länge der Uhranzeige an. Physische HiDPI-Monitore und fraktionale Skalierung bleiben offen.

Ab Version 7 verwaltet GNOME Fensteranimationen wieder vollständig selbst. Version 6 konnte beim Öffnen die Deckkraft auf 0 zurücksetzen. `./tests/window-visibility.sh` prüft in einer separaten GNOME-Sitzung mit GNOME Text Editor die Sichtbarkeit nach Öffnen, Übersicht und Wiederherstellen.

Die Testläufe erfassten die Animationen von Übersicht, App-Raster und Arbeitsflächen sowie die Blur-Ziele für Capsule und Schnelleinstellungen. Die übrigen Blur-Flächen wurden nicht einzeln visuell abgenommen. Simulierte Pinch-Ereignisse liefen mit GNOME Text Editor. Die echte Touchpad-Erkennung und das Verhalten in weiteren Apps müssen auf Hardware geprüft werden. Die stumme Aufnahme zeigt den oberen Bildschirmbereich der Test-Shell mit simulierten Mediendaten und einem Coverwechsel.

Die Shell-Integration verwendet interne GNOME-51-Schnittstellen. Sie behält die nativen Übergänge und deren Abschlussbehandlung bei und berechnet die Federbewegung mit demselben Solver wie die Capsule.
