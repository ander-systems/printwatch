# Changelog

Neueste Version oben. Eine Zeile pro Änderung.

## 0.4.1
- Punkteraster: Punkte unter dem Mauszeiger leuchten weniger hell.

## 0.4.0
- Statistik neu: Zeitraum wählbar (7 Tage, 30 Tage, 12 Monate, alles) mit Drucken, Erfolgsquote, fehlgeschlagen, abgebrochen, Druckstunden, Auslastung, Durchschnitt und längstem Druck.
- Verlauf als Diagramm nach Drucken oder Stunden, dazu Wochentage und die häufigsten Dateien.
- Verlauf als CSV herunterladen; gespeichert werden bis zu 5000 statt 500 Drucke.
- Punkteraster im Hintergrund, das auf den Mauszeiger reagiert (unter „Aussehen“ abschaltbar).
- Verlaufstabelle passt auf schmale Displays.

## 0.3.0
- Einrichtung neu: Druckertyp als Auswahl (Bambu Lab, Klipper, Demo), alles ohne `.env` einstellbar.
- Drucker im Heimnetz suchen: findet Bambu Lab (Seriennummer und Modell aus dem Zertifikat) und Klipper/Moonraker.
- „Verbindung testen“ vor dem Speichern, bei Bambu getrennt für LAN und Cloud.
- Modellauswahl für Bambu; Modell wird aus der Seriennummer vorgeschlagen. Hilfe, wo Seriennummer und Zugangscode stehen.
- Aussehen: Name des Dashboards, sechs Akzentfarben, Hell/Dunkel/System, Sprache, Kamera/Temperaturen/Statistik/Verlauf ein- und ausblenden.
- Ausgeblendete Kamera öffnet keine Verbindung zum Drucker.

## 0.2.0
- Hybrid-Betrieb für Bambu Lab: Status und Dateiname über das Bambu-Konto (Bambu-App bleibt verbunden), LAN springt ein, wenn die Cloud ausfällt.
- Live-Kamera für A1/P1 im Dashboard, direkt über das LAN.
- Einrichtung unter /setup mit Admin-Passwort: Bambu-Konto mit E-Mail-Code oder 2FA, Drucker aus dem Konto wählen, Zugangscode wird übernommen.
- Dateien auf der Karte des Druckers ansehen, herunterladen und löschen (FTPS im LAN).

## 0.1.0
- Live-Status für Bambu Lab (MQTT) und Klipper (Moonraker): Fortschritt, Schicht, Restzeit, Temperaturen.
- Druckverlauf mit Dauer und Ergebnis, Statistik (Drucke, Stunden, Erfolgsquote).
- Öffentliche Kurzfassung unter /api/public für die eigene Website, ohne Dateinamen.
- Demo-Drucker zum Ausprobieren ohne echten Drucker.
