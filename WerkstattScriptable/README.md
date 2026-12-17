# Werkstatt – Scriptable-Skript für das iPhone (ohne Mac)

Übersicht und Homescreen-Widget für die Werkstatt, direkt auf dem iPhone in der kostenlosen App **Scriptable**.

**Angezeigt werden:** PV-Erzeugung (SMA), Verbrauch und Netz (Shelly), Luftfeuchte und „Tank voll“ (Klarstein-Luftentfeuchter), Druckstatus der Bambu-Drucker (H2C, A2L …) sowie Bilder von Blink- und IP-Kameras.

## Installation (5 Minuten)

1. **Scriptable** aus dem App Store installieren und einmal öffnen.
2. Die Datei `Werkstatt.js` auf dem iPhone öffnen → Teilen → **In Dateien sichern** → *iCloud Drive → Scriptable*.
   *Alternative:* In Scriptable auf **+** tippen, den kompletten Inhalt von `Werkstatt.js` hineinkopieren und das Skript „Werkstatt“ nennen.
3. In Scriptable das Skript **Werkstatt** antippen → **➕ Gerät hinzufügen**. Nach jedem Gerät testet das Skript die Verbindung.
4. Beim ersten Mal fragt iOS nach **Zugriff aufs lokale Netzwerk** → erlauben.
5. **Widget:** Homescreen lange drücken → **+** → *Scriptable* → Größe wählen → Widget antippen → Script: **Werkstatt**.
   - Parameter leer: Übersicht mit Kacheln, Druckern und Hinweisen
   - Parameter `kamera` (oder `kamera:2`): Kamerabild als Widget

iOS aktualisiert Widgets selbst, typischerweise alle 5–15 Minuten. Für aktuelle Werte das Skript in der App öffnen → **📊 Übersicht**.

## Einrichtung der Geräte

| Gerät | Was du brauchst |
|---|---|
| **SMA Sunny Boy/Tripower** | Typ „WebConnect“, IP des Wechselrichters, Passwort der Weboberfläche (Benutzer). Das Skript merkt sich die Sitzung, damit SMA nicht wegen zu vieler Logins sperrt. |
| **SMA Tripower X / Data Manager / Home Manager 2.0** | Typ „ennexOS“, IP, Benutzername + Passwort |
| **Shelly lokal** | IP-Adresse, ggf. Passwort (Benutzer ist immer `admin`) |
| **Shelly Cloud** | Shelly App → Benutzereinstellungen → *Cloud-Autorisierungsschlüssel* (Server-URL + Auth-Key) |
| **Klarstein-Luftentfeuchter** | Tuya-Cloud-Projekt (siehe unten): Access ID, Access Secret, Geräte-ID |
| **Bambu Lab** | E-Mail + Passwort deines Bambu-Kontos. Beim ersten Mal schickt Bambu evtl. einen Code per E-Mail – das Skript fragt danach (dafür einmal in der App öffnen, nicht im Widget). Mit „Druckername“ kannst du auf einen Drucker filtern. |
| **Blink** (experimentell) | E-Mail + Passwort; beim ersten Mal fragt das Skript nach der PIN aus SMS/E-Mail |
| **IP-Kamera** | URL, die ein JPEG liefert, ggf. Benutzer/Passwort |
| **Eigene JSON-Quelle** | URL + Zuordnung, z. B. `Kompressor|ENERGY.Power|W|consumption` (mehrere mit `;` trennen) |

### Tuya-Zugang für den Klarstein (einmalig, am iPhone machbar)
1. Entfeuchter in der **Smart Life**-App einrichten (die Klarstein-App ist meist Tuya-basiert; sonst Gerät dort entfernen und in Smart Life neu hinzufügen).
2. Auf <https://platform.tuya.com> registrieren → *Cloud → Development → Create Cloud Project*, Rechenzentrum **Central Europe**.
3. Im Projekt *Devices → Link App Account* → QR-Code mit der Smart-Life-App scannen.
4. **Access ID / Access Secret** stehen unter *Overview*, die **Geräte-ID** unter *Devices*.

## Grenzen dieser Variante
- **Bambu-Drucker** laufen hier über die Bambu-Cloud, weil Scriptable keine MQTT-Verbindung zum Drucker aufbauen kann. Status und laufender Auftrag kommen zuverlässig; Fortschritt/Restzeit liefert die Cloud nicht bei jeder Firmware, Temperaturen gar nicht.
- **Blink** hat keine offizielle Schnittstelle und kann jederzeit aufhören zu funktionieren.
- Lokale Geräte (SMA, Shelly lokal) sind nur im Werkstatt-WLAN oder per VPN erreichbar. Unterwegs zeigt das Widget dafür „Nicht erreichbar“.
- Zugangsdaten liegen im iOS-Schlüsselbund, nicht im Skript selbst – das Skript kann also gefahrlos geteilt werden.
