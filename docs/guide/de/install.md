# Installieren

Du brauchst Windows 10 oder neuer (64 Bit). Administrator-Rechte sind nicht nötig.

## Herunterladen und installieren

1. Öffne die [Seite mit den Versionen](https://github.com/Forsti37/OpenFootballAnalyzer/releases/latest).
2. Lade unter „Assets“ die Datei `OpenFootballAnalyzer-….msi` herunter.
3. Falls OFA schon läuft: beende es zuerst.
4. Öffne die Datei. OFA startet nach der Installation von selbst und liegt danach im Startmenü und
   auf dem Desktop.

## Windows warnt vor dem Programm

OFA ist noch nicht digital signiert. Windows kennt den Herausgeber deshalb nicht und zeigt „Der
Computer wurde durch Windows geschützt“. So geht es weiter:

1. Prüfe, dass du die Datei von der Seite oben hast.
2. Klicke auf **Weitere Informationen**, dann auf **Trotzdem ausführen**.

Auch der Browser kann beim Herunterladen warnen. Wähle dort, dass du die Datei behalten willst.

Wenn du sichergehen willst, vergleiche die Prüfsumme. GitHub zeigt sie neben der Datei als
`sha256:…` an. Diese Zeile in PowerShell muss dieselbe Zahl ausgeben (Großschreibung ist egal):

```powershell
Get-FileHash "$HOME\Downloads\OpenFootballAnalyzer-*.msi"
```

## Updates

OFA fragt beim Start und einmal am Tag bei GitHub nach einer neuen Version, lädt sie im Hintergrund
und installiert sie, **wenn du OFA beendest**. Während einer Aufnahme passiert nichts davon.

Unter **Einstellungen → Updates** kannst du das abschalten oder mit **Jetzt suchen** selbst nachsehen.

## Deinstallieren

In den Windows-Einstellungen unter **Apps**. Deine Projekte, Einstellungen und die Bibliothek
bleiben erhalten.

[Zurück zur Übersicht](README.md)
