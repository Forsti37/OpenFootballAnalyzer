# ADR 0012 — YouTube via nocookie iframe postMessage and user-triggered yt-dlp

Status: accepted (user decision, M4 / SRC-2, 2026-12-20)

YouTube sources play in an iframe pointed at
`https://www.youtube-nocookie.com/embed/<id>?enablejsapi=1`. The renderer talks to that
frame with the documented IFrame Player **postMessage** protocol from our own code. No
YouTube `<script>` is loaded into the app. CSP `frame-src` allows only
`https://www.youtube-nocookie.com` in production.

The renderer never sends a URL. It parses a pasted link with `parseYouTubeUrl` and sends
the validated 11-character video id. Main builds the embed URL and the
`https://www.youtube.com/watch?v=` URL used for a local copy.

A local copy is an explicit user action ("Download local copy") with a rights note before
each download. "Don't ask again" is stored per project. The bundled `yt-dlp.exe` is fetched
by `pnpm ytdlp:fetch` (SHA-256 pin, like ffmpeg) and spawned with an argument array, never a
shell. Bundled ffmpeg merges the streams. Only public and unlisted videos are supported;
private, age-gated and members-only videos fail with a clear error. There is no login and
no access-control workaround.

YouTube embeds from a `file://` page need a Referer. Main sets
`Referer: https://openfootballanalyzer.app/` on requests to `youtube-nocookie.com` only,
and the embed URL includes the matching `origin` query.

Unpackaged e2e builds may honour `OFA_E2E_YOUTUBE_EMBED_BASE` and `OFA_E2E_YTDLP` so tests
never talk to YouTube. Packaged builds ignore those variables.

Consequences: YouTube playback is not frame-accurate (~50–250 ms); frame step is disabled
until a local copy exists. Drawing export, rendering and tracking need that local file.
