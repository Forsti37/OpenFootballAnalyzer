# Google Drive

OFA spielt Videos direkt aus deinem Google Drive ab. Dafür brauchst du einmalig eine eigene
Client-ID von Google. Das ist kostenlos und dauert etwa 10 Minuten.

OFA sieht nur die Dateien, die du selbst auswählst, nicht den Rest deines Drives.

## Client-ID anlegen

Google ändert diese Seiten manchmal, die Namen können leicht abweichen.

1. Öffne <https://console.cloud.google.com/> und lege ein Projekt an, zum Beispiel
   `OpenFootballAnalyzer`.
2. **APIs & Services → Library:** Aktiviere **Google Drive API** und **Google Picker API**.
3. Öffne **Google Auth platform**:
   - **Branding:** ein Name und deine E-Mail-Adresse.
   - **Audience:** **External**.
   - **Data access:** nur `https://www.googleapis.com/auth/drive.file`, sonst nichts.
   - **Audience → Publish app.** Ohne diesen Schritt musst du dich alle 7 Tage neu anmelden.
4. **Clients → Create client:** Typ **Desktop app**. Kopiere die Client-ID und das Client-Secret.

## In OFA eintragen

**Einstellungen → Google Drive**: **Eigene Client-ID** und **Client-Secret** einfügen,
**Speichern**. Beides liegt verschlüsselt auf deinem PC. Gib das Secret nicht weiter.

## Videos öffnen

1. **Video importieren… → Aus Google Drive.** Dein Browser öffnet die Auswahl von Google.
2. Wähle ein oder mehrere Videos und bestätige.
3. Zurück in OFA kannst du sofort abspielen.

Kein sicheres WLAN am Platz? Klicke vorher zu Hause beim Video auf **Herunterladen**.

Das Konto wechselst du mit **Abmelden** unter **Einstellungen → Google Drive**.

[Zurück zur Übersicht](README.md)
