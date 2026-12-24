# ADR 0011 — Google Drive via the desktop Picker and `drive.file`

Status: accepted (user decision, M4 / SRC-3, 2026-12-20)

Drive videos are chosen with Google's **Picker for desktop apps**. The Picker opens in the
user's default browser, and the OAuth redirect returns both the authorization code and the
picked file ids to a one-shot loopback server on `127.0.0.1`. The only scope is
**`drive.file`**: the app sees exactly the files the user picked (and, later, the files it
uploads for REEL-4).

We do not build our own Drive browser. It would need `drive.readonly`, which Google classes
as restricted: a public app needs a yearly security assessment, and an app left in "Testing"
loses its tokens after 7 days. `drive.file` is non-sensitive, so publishing the consent screen
is enough.

Implementation choices:

- **OAuth:** `google-auth-library` (official, Apache-2.0) for PKCE, code exchange and refresh.
  The three Drive REST calls (file metadata, `alt=media` with `Range`, `about`) use plain
  `fetch`; the full `googleapis` package is not needed.
- **Tokens:** the refresh token (and an optional own client secret) is encrypted with
  Electron `safeStorage` (DPAPI on Windows) in `userData/google-auth.bin`. It stays in main;
  the renderer never sees tokens or paths. If encryption is unavailable, nothing is persisted.
- **Client id:** injected at build time (`MAIN_VITE_GOOGLE_CLIENT_ID/SECRET`, from `.env.local`,
  never committed). The released app contains none: users enter their own client in settings. Google does
  not treat desktop client secrets as confidential.
- **Playback:** streamed sources play through `ofa-media://<root>/drive/<sourceId>`. Main
  forwards `Range` to Drive and passes through the range headers (`206`, `Content-Range`,
  `Content-Length`) that keep `<video>` seekable (see #41). "Herunterladen" turns the same
  source into a local file under `media/`; the Drive file id stays as its origin.

Consequences: picking always shows Google's consent step (`prompt=consent`), and the account
name comes from Drive `about.get` because `drive.file` cannot be combined with `openid/email`.
Every test uses a fake Google server (`OFA_E2E_GOOGLE_BASE`, unpackaged builds only).
