# Printwatch

Ein Live-Dashboard für deinen 3D-Drucker – selbst gehostet, in einem Container. Fortschritt, Schicht, Restzeit,
Temperaturen, Live-Kamera und ein Verlauf aller Drucke. Für Bambu Lab (A1, A1 mini, P1, X1) und Klipper (Moonraker).

![Screenshot](docs/screenshot.png)

## Schnellstart

```bash
cd printwatch
cp .env.example .env      # ADMIN_PASSWORD setzen
docker compose up -d
```

Dann `http://<server-ip>:8080/setup` öffnen und mit dem Admin-Passwort anmelden. Dort alles grafisch, ohne `.env`:

1. **Drucker wählen:** Bambu Lab, Klipper oder Demo.
2. **Im Netzwerk suchen:** Printwatch findet Bambu-Lab- und Klipper-Drucker im Heimnetz und trägt IP, Seriennummer und
   Modell ein. Oder die IP selbst eintragen.
3. **Zugangscode eintragen** (Bambu: Display → Einstellungen → WLAN), auf **Verbindung testen** klicken, speichern.
4. Optional das **Bambu-Konto** verbinden, damit die Bambu-App am Handy verbunden bleibt.
5. Unter **Aussehen** Name, Akzentfarbe, Hell/Dunkel, Sprache und die sichtbaren Bereiche einstellen.

Danach zeigt `http://<server-ip>:8080` alles live.

Die Netzwerksuche klopft nur Adressen im eigenen Heimnetz ab (192.168.x, 10.x, 172.16–31.x) – jeweils die 254 Adressen
des angegebenen Netzes, auf den Ports 8883 (Bambu) und 7125 (Moonraker). Bambu-Drucker erkennt sie am Zertifikat, das
ihre Seriennummer trägt; einen Zugangscode braucht sie dafür nicht.

Ohne Drucker ausprobieren: `PRINTER_TYPE=demo` – ein simulierter Drucker druckt endlos kleine Objekte.

## Image

Die `compose.yml` nennt das Image `ghcr.io/ander-systems/printwatch:0.4` und hat zusätzlich einen `build`-Abschnitt:

- **Image veröffentlicht** → Compose zieht es von der GitHub Container Registry (ghcr.io).
- **Noch nicht veröffentlicht** → Compose baut es beim ersten `docker compose up -d` selbst aus dem `Dockerfile`
  in diesem Ordner. Es muss nichts hochgeladen werden.

Veröffentlichen (einmalig einrichten):

1. Printwatch als eigenes Repository auf GitHub anlegen, z. B. `ander-systems/printwatch`, und diesen Ordner hochladen.
2. Einen Versions-Tag pushen: `git tag v0.4.1 && git push --tags`.
3. Der Workflow `.github/workflows/publish.yml` testet, baut für amd64 und arm64 (Raspberry Pi) und veröffentlicht
   `ghcr.io/<owner>/printwatch` mit den Tags `0.4.1`, `0.4` und `latest`.
4. Auf GitHub unter *Packages → printwatch → Package settings* die Sichtbarkeit auf **Public** stellen, sonst kann
   niemand ohne Anmeldung ziehen.

Heißt der GitHub-Account anders als `ander-systems`, in der `.env` `IMAGE=ghcr.io/<owner>/printwatch` setzen.

## So arbeitet Printwatch mit Bambu Lab

Printwatch nutzt beide Wege gleichzeitig – so bleibt die **Bambu-App am Handy verbunden**:

| Was | Weg | Braucht |
| --- | --- | --- |
| Status, Dateiname, Fortschritt, Temperaturen | Bambu Cloud | Bambu-Konto (unter `/setup`) |
| Ersatz, wenn die Cloud ausfällt | LAN | IP + Zugangscode |
| Live-Kamera (A1, A1 mini, P1) | LAN, Port 6000 | IP + Zugangscode |
| Dateien auf der Karte | LAN, FTPS Port 990 | IP + Zugangscode |

- Der LAN-Only-Modus am Drucker bleibt **aus** – sonst trennt sich die Bambu-App.
- Mit verbundenem Konto übernimmt Printwatch Seriennummer und Zugangscode automatisch, nur die IP fehlt noch.
- Ohne Konto geht auch alles über das LAN (wie bisher, mit `PRINTER_SERIAL` und `PRINTER_CODE`).
- Die Cloud-Schnittstelle ist inoffiziell. Ändert Bambu sie, springt das LAN ein.
- Die X1-Kamera nutzt ein anderes Protokoll und wird noch nicht unterstützt.

## Einstellungen

Alles in der `.env`:

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `8080` | Port auf dem Host |
| `VERSION` | `0.4` | Image-Version |
| `IMAGE` | `ghcr.io/ander-systems/printwatch` | Image ohne Version, falls der GitHub-Account anders heißt |
| `TZ` | `Europe/Berlin` | Zeitzone für Uhrzeiten und den Verlauf |
| `ADMIN_PASSWORD` | – | Passwort für `/setup`; ohne Passwort ist die Einrichtung gesperrt |
| `PRINTER_TYPE` | `bambu` | `bambu`, `moonraker` oder `demo` |
| `PRINTER_NAME` | – | Anzeigename, z. B. `Bambu Lab A1` |
| `PRINTER_MODEL` | – | Modell, z. B. `A1` (mit Bambu-Konto automatisch) |
| `PRINTER_HOST` | – | IP des Druckers; bei Moonraker mit Port, z. B. `192.168.1.60:7125` |
| `PRINTER_SERIAL` | – | nur Bambu: Seriennummer (Display → Einstellungen → Gerät) |
| `PRINTER_CODE` | – | nur Bambu: LAN-Zugangscode (Display → Einstellungen → WLAN) |
| `PRINTER_API_KEY` | – | nur Moonraker: API-Key, falls gesetzt |
| `PUBLIC_ORIGIN` | – | Website, die `/api/public` per Browser abrufen darf |
| `UI_LANG` | – | `en` oder `de` erzwingen (sonst nach Browsersprache) |

Was unter `/setup` gespeichert wird, hat Vorrang vor der `.env`. Kommt keine Verbindung zustande, steht der Grund
direkt im Dashboard und unter `/setup`.

## Statistik

Das Dashboard wertet den Verlauf für 7 Tage, 30 Tage, 12 Monate oder alles aus: Drucke, Erfolgsquote, fehlgeschlagen,
abgebrochen, Druckstunden, Auslastung, Dauer, Wochentage und die häufigsten Dateien.

- Gezählt wird ab dem ersten Druck, den Printwatch gesehen hat. Ältere Drucke kennt es nicht.
- Ein Druck zählt an dem Tag, an dem er endete. Pausen gehören zur Druckzeit.
- Bambu-Drucker melden selbst abgebrochene Drucke als fehlgeschlagen.

## Update

```bash
docker compose pull && docker compose up -d                 # veröffentlichtes Image
docker compose up -d --build                                # selbst gebaut, nach neuem Code
```

Für eine neue Version `VERSION` in der `.env` hochsetzen.

Verlauf und Statistik bleiben erhalten.

## Daten & Backup

Alles Bleibende liegt im Volume `printwatch-data` (im Container `/data`):

- `history.json` – fertige Drucke (bis zu 5000) mit Datei, Dauer, Schichten und Ergebnis
- `current.json` – der laufende Druck, damit ein Neustart ihn nicht verliert
- `settings.json` – Einrichtung: Drucker, Zugangscode und das Bambu-Token (nur für den Container lesbar, nie dein Passwort)

Backup: `docker run --rm -v printwatch-data:/data -v "$PWD":/backup alpine tar czf /backup/printwatch-data.tgz -C /data .`

## Schnittstellen

| Pfad | Inhalt |
| --- | --- |
| `/api/status` | aktueller Stand mit Datei, Temperaturen und Statistik (JSON) |
| `/api/events` | dasselbe live als Server-Sent Events |
| `/api/history` | Verlauf, `?limit=` bis 500 |
| `/api/history.csv` | ganzer Verlauf als CSV |
| `/api/stats` | Auswertung für einen Zeitraum: `?range=7d`, `30d`, `12m` oder `all` |
| `/api/public` | Kurzfassung für die eigene Website: Zustand, Fortschritt, Schicht, Restzeit, Summen – **ohne Dateinamen** |
| `/api/camera.mjpeg` | Live-Kamera als MJPEG-Stream, `/api/camera.jpg` als Einzelbild |
| `/api/files` | Dateien auf der Karte – nur nach Anmeldung unter `/setup` |
| `/healthz` | `ok` für Docker |

## Datenschutz

Printwatch verbindet sich mit deinem Drucker im eigenen Netz und – nur wenn du dein Konto verbindest – mit der
Bambu Cloud, um den Status zu lesen. Keine Telemetrie, keine externen Schriften. Das einzige Cookie ist die Anmeldung
unter `/setup`. Dashboard und Kamera haben keine Anmeldung – gib Port 8080 nicht ins Internet frei. Für die eigene
Website gibt es `/api/public`: ohne Dateinamen, ohne Kamera.

## Lizenz

MIT · ein Projekt von [ander.systems](https://ander.systems)
