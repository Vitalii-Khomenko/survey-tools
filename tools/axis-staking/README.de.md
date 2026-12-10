<div align="center">

# ◈ AXIS ⟂ STAKING

**Messpunkte auf der Fahrbahnebene berechnen, offline im Browser**

Kurzbeschreibung für Kolleginnen und Kollegen. Die technische Dokumentation ist auf Englisch: [README.md](README.md), [TECHNICAL_SPECIFICATION.md](TECHNICAL_SPECIFICATION.md).

<img src="docs/screenshot-dark.png" alt="Axis Staking" width="760">

</div>

---

## Schnellstart

1. **`apps/axis-staking.html`** im Browser öffnen (PC oder Handy, ohne Internet und ohne Installation).
2. Die TXT-Datei mit den Messpunkten auf die Seite ziehen oder die Punkte einfügen.
3. Lageplan und Kennzahlen prüfen und bei Bedarf die Achsen anpassen. Das Ergebnis aktualisiert sich sofort.
4. **Download TXT** lädt die Datei für die Instrumente, **Download report** den Bericht zur Fahrbahn.

Die Daten bleiben auf dem Gerät. Es wird nichts hochgeladen.

## Wofür?

Unter einer Autobahn liegt eine Leitung, und die Fahrbahn darüber wird auf Setzungen überwacht. Das Programm berechnet, wo die Überwachungspunkte liegen müssen (Rechtswert E, Hochwert N, Höhe H). Sie liegen auf mehreren Achsen parallel zur Hauptachse (Leitungsachse) und auf der Fahrbahnebene. Die Höhen folgen der tatsächlichen, geneigten Fahrbahn.

## Eingabedaten (TXT)

| | |
|---|---|
| **Format** | Pro Zeile ein Punkt: `Punktnr E N H` (Reihenfolge E/N umschaltbar). |
| **Zeile 1 und 2** | Die Punkte **A** und **B** der Hauptachse. |
| **Danach** | Gemessene Punkte auf beiden Asphaltkanten, etwa alle 3–4 m über ca. 50 m. Mindestens 4, besser 8 oder mehr. |
| **Trenner** | Leerzeichen, Tab, `;`, `\|` oder `,`. Kommentarzeilen beginnen mit `#`. |

Pro Lauf wird eine Fahrbahnhälfte berechnet.

## Einstellungen

- Abstände der Parallelachsen links und rechts (Standard: 5, 10, 20 m).
- Anzahl der Punkte pro Achse (Standard: 5).
- Abstand des ersten und letzten Punkts zur Asphaltkante, getrennt für Seite A und Seite B (0 = genau auf der Kante).
- Optional: feste Breite statt der gemessenen, erste Punktnummer, Trennzeichen, Zeilenende (CRLF für Windows).

„Links“ und „rechts“ gelten in Richtung von A nach B, nicht in Fahrtrichtung.

## Ausgabe

| Datei | Inhalt |
|---|---|
| `…_out.txt` | `Nr E N H` mit 3 Nachkommastellen, für den Import ins Büro bzw. in die Instrumente. Standard: 7 Achsen × 5 Punkte = 35 Punkte. |
| `…_report.txt` | Azimut und Länge des Abschnitts, Asphaltbreite, Abweichung der Kanten von einer Geraden, Parameter und Genauigkeit der Ebene (σ, größte Restabweichung), Längs- und Querneigung (%, °, ‰, Richtung), Achstabelle, Randpunkte, Restabweichungen, Warnungen. |

Auf der Seite selbst: Statuszeile, Kennzahlen, Lageplan (Norden oben), Tabelle der Ergebnispunkte und Kopieren in die Zwischenablage.

## Besondere Funktionen

- **Automatische Fehlererkennung:** Punkte mit groben Fehlern (falsche Höhe oder falsches E/N, z. B. Zahlendreher) werden erkannt und nicht verwendet. Sie erscheinen im Plan (rotes ✕), in den Warnungen und im Bericht. Es werden höchstens 20 % der Punkte ausgeschlossen. Sind mehr Punkte auffällig, erscheint nur eine Warnung.
- **Warnungen**, wenn eine Achse außerhalb des gemessenen Abschnitts liegt (die Ebene wird dann extrapoliert) oder wenn die vorgegebene Breite von der gemessenen abweicht.
- **Dunkles und helles Design**, passend zur Systemeinstellung. Die Wahl wird gespeichert.

## Nicht enthalten

Vergleich von Messepochen, Setzungsauswertung, Absteckkontrolle, Auswertung der späteren Überwachungsdaten.

## Hinweis zur Qualität

Die Berechnung ist mit automatischen Tests auf synthetischen Daten geprüft, auch im echten Browser. Echte Messungen sollten wie üblich stichprobenartig kontrolliert werden. Vor allem die Höhen der Ergebnispunkte nahe der Asphaltkante sind nur so genau wie die Kantenmessung.
