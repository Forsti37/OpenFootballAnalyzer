# ARCHITECTURE

## Processes

```
┌───────────────────────── Electron main (Node) ─────────────────────────┐
│ ProjectService (SQLite/Drizzle, lock file)   KeychainService (tokens)   │
│ JobRunner ── ffmpeg jobs (record, finalise, render, thumbnails)         │
│ StreamSniffer (webRequest on partition "persist:webstream")             │
│ MediaProtocol  ofa-media://<project>/<relpath>  (range requests)        │
│ DriveService (Google APIs)   Updater (own, public repo; ADR 0013)      │
│ VisionClient ── HTTP/WebSocket ──► services/vision (Python, Phase 4)   │
└──────────────▲───────────────────────────────────────────▲─────────────┘
               │ typed IPC (zod, packages/ipc)              │
┌──────────────┴──────────── preload (contextBridge) ───────┴─────────────┐
│ window.ofa = { project, tags, media, live, jobs, drive, settings, … }  │
└──────────────▲──────────────────────────────────────────────────────────┘
               │
┌──────────────┴──────────── renderer (React) ────────────────────────────┐
│ features/ tag · live · sync · reel · draw · track · settings            │
│ MasterClock ── drives N <video>/hls.js/YouTube players                   │
│ Keymap registry ── input providers (keyboard, mouse, later StreamDeck)  │
│ packages/core (pure domain logic) · packages/ui (design system)        │
└──────────────────────────────────────────────────────────────────────────┘
WebStream window: separate BrowserWindow, partition "persist:webstream", no preload access.
Capture window (SRC-5): hidden, in-memory partition, own preload; only while a window is recorded.
```

MediaProtocol streams files itself (`media-file-response.ts`): `Accept-Ranges`, `206` +
`Content-Range` + `Content-Length`. Do not proxy to `net.fetch(file://…)`: it answers ranges with
`200` and no length, so Chromium treats the video as a live stream and `seekable` collapses to
`[0, 0]` (every seek snaps back to 0).

## Live pipeline (ADR 0004)

```
remote HLS ──ffmpeg -c copy──► recordings/<src>/index.m3u8 + seg_*.ts (2 s)
                                      │
                       hls.js (DVR, event playlist) ◄── ofa-media://
                                      │
                         MasterClock / tagging (ms since recording start)
end of match: ffmpeg concat → recordings/<src>/full.mp4 (lossless remux)
```

## Time model (ADR 0003)

- Master timeline = primary source's media time in ms.
- `sourceTime = masterTime − source.offsetMs`.
- Match time (minutes, `45+2'`) is derived from milestones, never stored on tags.

## Data

- **1 project = 1 match** (ADR 0010): project folder holds match snapshot + media; the library
  (teams, seasons, players, match index) lives in the app DB.
- One SQLite file per project, WAL, `synchronous=FULL` (tag durability / power-loss safety) +
  explicit checkpoint on close. The app DB (settings, library) uses `synchronous=NORMAL`.
- Writes are small transactions per user action; no in-memory-only state for domain data.
- Session undo/redo (PRJ-7) lives in main (`HistoryService`); tag/template/layout mutations
  push inverse commands after each committed write. Library edits are out of the M2 stack.
- Migrations: Drizzle Kit, forward-only.

## Testing strategy

- `packages/core`, `packages/interop`: Vitest, high coverage, golden files for exports.
- Main services: Vitest with temp dirs; ffmpeg tests use generated test media (`testsrc2`).
- E2E: Playwright for Electron — create project, tag with hotkeys, kill app, reopen, assert tags.
- Live: local HLS test server (ffmpeg generating a live event playlist) for recorder/DVR tests.
