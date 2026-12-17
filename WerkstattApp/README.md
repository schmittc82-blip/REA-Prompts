# Werkstatt – iPhone-App für deine Werkstatt

Eine SwiftUI-App mit einer Übersicht über deine Werkstatt: Drucker, PV-Anlage, Stromverbrauch, Luftfeuchte und Kameras auf einen Blick.

| Integration | Verbindung | Was angezeigt wird |
|---|---|---|
| **Bambu Lab** (H2C, A2L, A1, P1S, X1C …) | lokal per MQTT (Port 8883) | Status, Fortschritt, Restzeit/Fertig-Uhrzeit, Schicht, Düse/Bett/Kammer, aktives Filament, Fehler/HMS; Kamera bei A-/P1-Serie |
| **SMA** (Sunny Boy/Tripower, ennexOS) | lokal (Weboberfläche des Wechselrichters) | PV-Leistung, Strings, Ertrag heute/gesamt, Gerätestatus |
| **Shelly** (Gen1, Plus/Pro/Gen3, 3EM, Plug …) | lokal per IP oder Shelly Cloud | Leistung, Energie, Schaltzustand, Temperatur, Luftfeuchte |
| **Klarstein-Luftentfeuchter** (und andere Tuya/Smart-Life-Geräte) | Tuya Cloud | An/Aus, Luftfeuchte, Ziel-Luftfeuchte, Modus, Lüfter, **Wassertank voll** |
| **Blink** | inoffizielle Blink-API (experimentell) | Kamerabilder, Online-Status, Akku, scharf/unscharf |
| **IP-Kamera** | beliebige Snapshot-URL (JPEG) | Kamerabild |
| **Eigene JSON-Quelle** | beliebige HTTP-JSON-Schnittstelle (ESPHome, Tasmota, OpenDTU, Home Assistant …) | frei zuordenbare Werte |

Oben im Dashboard stehen Summen: PV-Erzeugung, Verbrauch, Netzbezug/Einspeisung, Luftfeuchte, aktive Drucker und offene Hinweise.

---

## App aufs iPhone bringen

Du brauchst einen **Mac mit Xcode** (kostenlos im App Store). Ein kostenloser Apple-Account reicht zum Testen, die App muss damit aber alle 7 Tage neu aus Xcode installiert werden. Mit dem Apple Developer Program (99 €/Jahr) läuft sie dauerhaft bzw. per TestFlight.

1. Repo auf den Mac holen und in den Ordner wechseln:
   ```bash
   git clone <repo-url> && cd REA-Prompts/WerkstattApp
   ```
2. Xcode-Projekt erzeugen (einmalig):
   ```bash
   brew install xcodegen
   xcodegen
   open Werkstatt.xcodeproj
   ```
   *Ohne Homebrew:* In Xcode ein neues Projekt „iOS App“ (SwiftUI) namens `Werkstatt` anlegen, die erzeugten `ContentView.swift`/`WerkstattApp.swift` löschen, den Ordner `Werkstatt/` ins Projekt ziehen und die Einträge aus `project.yml` unter `info → properties` in die Info-Einstellungen des Targets übernehmen.
3. In Xcode: Target **Werkstatt → Signing & Capabilities → Team** = deine Apple-ID wählen.
4. iPhone per Kabel verbinden, oben als Ziel auswählen und auf ▶︎ drücken.
   Beim ersten Mal auf dem iPhone unter *Einstellungen → Allgemein → VPN & Geräteverwaltung* dem Entwickler vertrauen und *Entwicklermodus* aktivieren.
5. Beim ersten Start fragt iOS nach **Zugriff aufs lokale Netzwerk** → erlauben (sonst sind Drucker, Shelly und SMA nicht erreichbar).

Danach im Tab **Geräte** mit **+** alles hinzufügen. Jede Integration hat einen Knopf **Verbindung testen**.

---

## Einrichtung der einzelnen Geräte

### Bambu Lab (H2C, A2L …)
- **IP-Adresse:** am Drucker unter Einstellungen → Netzwerk (am besten im Router eine feste IP vergeben).
- **Seriennummer:** am Drucker unter Einstellungen → Gerät oder in Bambu Handy.
- **LAN-Zugangscode:** am Drucker unter Einstellungen → Netzwerk/LAN.
- Je nach Firmware muss **„LAN-Modus“ bzw. „Entwicklermodus“** aktiv sein, damit Fremd-Apps per MQTT lesen dürfen. Ohne das bleibt die Karte bei „Drucker antwortet nicht“.
- **Kamera:** Für die A-/P1-Serie „A-/P1-Serie (Port 6000)“ wählen. Die H2-/X1-Serie streamt per RTSPS – das kann die App noch nicht anzeigen (siehe Ideen unten).
- Die App liest nur, sie steuert den Drucker nicht.

### SMA
- **Sunny Boy / Sunny Tripower (ältere Generation):** Typ „WebConnect“, IP des Wechselrichters, Benutzergruppe „Benutzer“ und das Passwort, mit dem du dich auf der Weboberfläche des Wechselrichters anmeldest. SMA erlaubt nur wenige gleichzeitige Sitzungen – die App hält deshalb eine Sitzung offen.
- **Sunny Tripower X, Data Manager, Sunny Home Manager 2.0 (ennexOS):** Typ „ennexOS“ mit Benutzername + Passwort der Weboberfläche. Die Kanalnamen unterscheiden sich je nach Gerät; unbekannte Kanäle werden roh angezeigt, damit wir sie danach zuordnen können.
- Das Sunny-Portal (Cloud) wird nicht verwendet; dafür verlangt SMA eine Entwickler-Registrierung.

### Shelly
- **Lokal:** IP des Shelly. Falls in der Shelly-Weboberfläche ein Passwort gesetzt ist, Benutzer (`admin`) und Passwort eintragen.
- **Cloud:** Shelly App → Benutzereinstellungen → *Cloud-Autorisierungsschlüssel*: dort stehen Server-URL und Auth-Key. Geräte-ID leer lassen = alle Geräte.
- **„Leistung zählt als“:** Ein Shelly 3EM am Hausanschluss = *Netz*, eine Steckdose am Kompressor = *Verbrauch*, ein Shelly am Balkonkraftwerk = *Erzeugung*.

### Klarstein-Luftentfeuchter (Tuya)
Klarstein-Geräte laufen über die Tuya-Cloud (gleiche Technik wie die Smart-Life-App). Einmalig:
1. Das Gerät in der **Smart Life**-App (oder Klarstein-App, falls Tuya-basiert) einrichten.
2. Auf <https://platform.tuya.com> kostenlos registrieren → *Cloud → Development → Create Cloud Project* (Rechenzentrum „Central Europe“).
3. Im Projekt unter *Devices → Link App Account* per QR-Code die Smart-Life-App verknüpfen.
4. Unter *Overview* stehen **Access ID** und **Access Secret**, unter *Devices* die **Geräte-ID**.
5. In der App eintragen. „Wassertank voll“ erscheint als Hinweis oben im Dashboard.

Unbekannte Datenpunkte des Geräts werden mit ihrem Tuya-Namen angezeigt – schick mir die, dann benennen wir sie sauber.

### Blink
E-Mail und Passwort eintragen. Beim ersten Login schickt Blink einen Code per SMS/E-Mail → als **PIN** eintragen und sichern.
⚠️ Blink hat keine offizielle Schnittstelle. Amazon stellt die Anmeldung zunehmend um; wenn der Login scheitert, ist das wahrscheinlich die Ursache, nicht deine Zugangsdaten.

### IP-Kamera / eigene JSON-Quelle
- IP-Kamera: Snapshot-URL, die ein JPEG liefert (z. B. Reolink `http://IP/cgi-bin/api.cgi?cmd=Snap&channel=0&user=…&password=…`).
- JSON: pro Zeile `Bezeichnung | Pfad | Einheit | Rolle`, z. B. `Kompressor | ENERGY.Power | W | consumption` für Tasmota.

---

## Sicherheit
- Passwörter, Zugangscodes und Tokens liegen nur im **iOS-Schlüsselbund** auf dem iPhone, sie werden nirgends hin übertragen außer an das jeweilige Gerät bzw. den Dienst.
- Lokale Geräte nutzen oft selbstsignierte Zertifikate; die App akzeptiert diese für SMA, Bambu und (wenn eingeschaltet) IP-Kamera/JSON.
- Unterwegs sind die lokalen Geräte nur per VPN zur Werkstatt erreichbar (z. B. WireGuard über die FRITZ!Box).

## Aufbau des Codes
```
Werkstatt/
  App/         App-Einstieg und Tabs
  Models/      Integration (inkl. Formularfelder je Typ), Snapshot/Metric/Camera
  Core/        HTTP, JSON, Schlüsselbund, MQTT-Client, AppStore (Aktualisierung & Summen)
  Providers/   eine Datei je Integration – neue Geräte = neuer Provider + Eintrag in IntegrationKind
  Views/       Dashboard, Kameras, Geräte-Einstellungen
```

## Ideen zum Weiterbrainstormen
- **Push-Benachrichtigungen:** Druck fertig/fehlgeschlagen, Wassertank voll, Luftfeuchte > 60 %.
- **Widgets / Live Activity:** Druckfortschritt auf dem Sperrbildschirm und in der Dynamic Island.
- **Steuern:** Entfeuchter an/aus, Shelly schalten, Druck pausieren.
- **Automatik:** Entfeuchter nur bei PV-Überschuss laufen lassen.
- **Verlauf/Diagramme:** Tagesverlauf von PV, Verbrauch und Luftfeuchte.
- **H2C-Kamera (RTSPS)** über einen kleinen Umweg (z. B. go2rtc auf einem Raspberry Pi) einbinden.
- **AMS-Übersicht:** alle Filamentslots mit Farbe und Restmenge.
