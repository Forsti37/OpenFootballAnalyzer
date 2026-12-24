# Google Drive

OFA plays videos straight from your Google Drive. For this you need your own client ID from Google,
once. It is free and takes about 10 minutes.

OFA only sees the files you pick yourself, not the rest of your Drive.

## Create a client ID

Google changes these pages from time to time, so the names may differ slightly.

1. Open <https://console.cloud.google.com/> and create a project, for example
   `OpenFootballAnalyzer`.
2. **APIs & Services → Library:** enable **Google Drive API** and **Google Picker API**.
3. Open **Google Auth platform**:
   - **Branding:** a name and your email address.
   - **Audience:** **External**.
   - **Data access:** only `https://www.googleapis.com/auth/drive.file`, nothing else.
   - **Audience → Publish app.** Without this step you have to sign in again every 7 days.
4. **Clients → Create client:** type **Desktop app**. Copy the client ID and the client secret.

## Enter it in OFA

**Settings → Google Drive**: paste **Own client ID** and **Client secret**, **Save**. Both are stored
encrypted on your PC. Do not pass the secret on.

## Open videos

1. **Import video… → From Google Drive.** Your browser opens Google's file picker.
2. Choose one or more videos and confirm.
3. Back in OFA you can play them right away.

No reliable Wi-Fi at the pitch? Click **Download** on the video beforehand at home.

You switch accounts with **Sign out** under **Settings → Google Drive**.

[Back to the overview](README.md)
