# Das erste Spiel

## 1. Team und Kader anlegen

![Der Startbildschirm mit Bibliothek und Projekten](../images/de/start.png)

1. Lege links unter **Eigene Teams** mit **+** dein Team an. Der Kurzname steht später im
   Spielstand. Für Jugendteams stellst du hier auch die Dauer einer Halbzeit ein.
2. Lege unter **Gegner** den Gegner an.
3. Klicke auf dein Team und lege eine Saison an, zum Beispiel `2026/27`.
4. Klicke auf die Saison, öffne **Kader** und trage die Spieler ein, oder nimm **CSV importieren…**. Die Datei hat eine
   Zeile pro Spieler:

   ```
   Nummer;Vorname;Nachname;Position
   7;Max;Muster;FL
   ```

## 2. Spiel anlegen

Wähle in der Saison **Neues Spiel**, dann Gegner, Datum und Heim oder Auswärts, und klicke auf
**Anlegen & öffnen**. OFA legt dafür ein eigenes Projekt an: einen Ordner, der auf `.ofa` endet. Er
liegt normalerweise in `Dokumente\OpenFootballAnalyzer`. Den Ort änderst du in den Einstellungen.

Ohne Bibliothek geht es auch: rechts einen Namen eintippen und **Anlegen**. Dann gibt es aber keinen
Kader zum Zuweisen.

## 3. Video laden

![Das Fenster zum Importieren eines Videos](../images/de/import.png)

Klicke unten rechts auf **Video importieren…** und ziehe die Datei ins Fenster, oder nimm **Datei
wählen…**. MP4 mit H.264 und AAC funktioniert am besten.

- **Ins Projekt kopieren** an: Das Video liegt im Projektordner. Du kannst den Ordner auf einen
  anderen PC mitnehmen.
- Aus: Du sparst Platz, aber die Datei muss bleiben, wo sie ist.

**YouTube:** Öffentliche und nicht gelistete Videos spielst du über ihren Link ab. Mit **Lokale Kopie
herunterladen** gehen auch Einzelbilder und das Abgleichen. Lade nur Videos herunter, an denen du
die Rechte hast.

Für Drive siehe [Google Drive](google-drive.md), für Übertragungen [Live](live.md).

## 4. Anpfiff setzen

Geh zum Anpfiff und drücke **M**, dann **Eingabe**. Ab jetzt zeigt OFA Spieluhr und Spielstand.

![Das Meilenstein-Menü](../images/de/milestones.png)

Mit **M** setzt du auch Halbzeit, Tore, Karten und Wechsel. **Eingabe** nimmt immer den nächsten
Abschnitt, der noch fehlt. Bei einem Tor fragt OFA nach dem Team und beim eigenen Team nach dem Schützen. **Bild auf** und
**Bild ab** springen von Meilenstein zu Meilenstein.

## 5. Taggen

Jede Kategorie im Tag-Panel hat eine Taste, zum Beispiel **T** für Flanke. Ein Druck markiert die
Szene, mit ein paar Sekunden davor und danach. Das Video läuft weiter.

![Nach dem Taggen: die Schnellzuweisung wartet auf Nummer und Bewertung](../images/de/quick-assign.png)

Direkt danach hast du 2,5 Sekunden für Details:

| Eingabe                | Wirkung                                 |
| ---------------------- | --------------------------------------- |
| `7`                    | Spieler mit der Nummer 7                |
| `7`, `Leertaste`, `10` | mehrere Spieler                         |
| `F5`, `F6`, `F7`       | gut ▲, neutral ●, schlecht ▼            |
| `Esc`                  | fertig; eine getippte Nummer zählt noch |

Die Zeit stellst du unter **Einstellungen → Schnellzuweisung** ein.

- **Pressing, Aufbau und Konter** haben Anfang und Ende: einmal drücken startet, nochmal drücken beendet. Hier wählt `1` das eigene Team und `2` den Gegner, Spieler trägst du später ein.
- **Vertan?** `Strg+Z` macht es rückgängig, `Strg+Rücktaste` löscht den letzten Tag.
- **Später ergänzen:** Tag in der Liste anklicken und rechts im Inspektor Spieler, Labels oder eine
  Notiz eintragen.
- **Szenen verbinden:** `Strg+L` verknüpft den Tag mit dem vorherigen, zum Beispiel Ballgewinn
  „führt zu“ Torchance.
- **Mehr Platz:** `F11` zeigt nur Video, Tag-Panel und eine kleine Timeline.

Eigene Kategorien und Tasten legst du mit dem Stift neben **Tag-Panel** an.

## 6. Auswerten

Der Knopf neben der Suche öffnet die Filter: Halbzeit, Kategorie, Bewertung, Spieler, Labels und
Spielfeldzonen. Häufige Filter kannst du speichern.

![Die Tag-Liste mit offenen Filtern](../images/de/filter.png)

Unter **Statistik** zählt OFA zum Beispiel Kategorien pro Spieler. Ein Klick auf eine Zahl zeigt
genau diese Tags, das Dreieck daneben spielt sie nacheinander ab.

![Die Statistik: Spieler in den Zeilen, Kategorien in den Spalten](../images/de/stats.png)

[Zurück zur Übersicht](README.md)
