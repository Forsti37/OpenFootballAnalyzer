# ADR 0004 — Live: always record locally to HLS, play back from local buffer

Status: accepted

Remote live streams are copied (no re-encode) by ffmpeg into a local event HLS playlist with
2 s segments; the player (hls.js) plays the local playlist. Gives instant rewind, slow-mo and
frame step independent of the remote player, survives disconnects/crashes, and leaves a full
recording. At the end the segments are remuxed to MP4. Inspired by Once Sport's live mode.
Web-page streams: manifests detected via Electron `webRequest` on an isolated session; DRM is
never circumvented – fallback is window capture.

## Update 2026-12-20 (M5 PR 1)

- Direct HLS (`.m3u8`) and RTSP URLs; ffmpeg runs with an argument array and a protocol
  whitelist on every record/probe/finalise call. Finalise remuxes to MP4 (`-c copy`) and keeps
  the segments until the user deletes them (user decision).
- Stream URLs may carry tokens/passwords: the full URL lives only in `userData` (encrypted with
  `safeStorage`), the project stores a masked host-only form.
- Playback of the growing local playlist uses hls.js (MSE): renderer CSP adds `blob:` to
  `media-src` and `ofa-media:` to `connect-src`; CORS on `ofa-media` is limited to live HLS
  files and the app's own origin.

## Update 2026-12-20 (M5 PR 3, LIVE-1)

- Web-stream pages open in a sandboxed `BrowserWindow` on the `persist:webstream` partition (no
  preload, permissions and downloads denied). Playlists are detected from that session's
  `webRequest` and fetched with its cookies; the renderer only sees opaque stream ids.
- The detected stream is recorded by the same ffmpeg recorder. Session headers go to ffmpeg via
  `-headers`; Cookie/Authorization only when every segment/key/map URI shares the playlist's
  origin, and never over plain http except loopback. Headers live in the encrypted secret store
  and are cleared at app start until PR 5 adds resumable recordings.
- DRM (anything but `NONE` or plain `AES-128`) is re-checked on the media playlist right before
  recording and refused. Residual limits: ffmpeg follows redirects itself, and its command
  line (with the headers) is readable by other processes of the same Windows user. A loopback proxy
  in main would solve both.

## Update 2026-12-23 (M5 PR 4, SRC-5)

- Window capture feeds the same recorder. Chromium captures picture and PC sound together in a
  hidden sandboxed window and encodes H.264/Opus; ffmpeg reads Matroska from stdin, copies the
  video and encodes AAC. ffmpeg's own window grabbing was rejected: it has no Windows loopback sound.
- Frames are drawn onto a fixed 1920×1080 canvas, because a resized window would otherwise change
  the resolution in the middle of a recording.
- The app window is muted while PC sound is recorded, so rewinding is not recorded again.
- Protected video may stay black; this is explained and never worked around.

## Update 2026-12-23 (M5 PR 5, LIVE-5)

- A lost or stalled stream is appended to the same local playlist after an HLS discontinuity, for
  up to 10 minutes per interruption. A gap has zero width on the master timeline (ADR 0003); the
  lost wall-clock time is stored in `recording_gaps`.
- After a crash the user decides between continuing and saving. Nothing continues on its own.
- Stream addresses and headers are kept encrypted in `userData` for at most 24 h so a crashed
  recording can continue. This replaces "cleared at app start". Clearing the web logins also drops
  the stored headers.
