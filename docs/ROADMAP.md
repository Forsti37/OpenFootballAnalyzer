# ROADMAP

Work top to bottom. Each line = one branch/PR. Tick `[x]` when the Definition of Done in
`CONTRIBUTING.md` is met. IDs refer to `SPEC.md`.

## Phase 1 — v1.0 "Tag & Live" (must-haves)

### M0 · Bootstrap

- [x] pnpm monorepo + electron-vite + React + TS strict + Tailwind v4 + shadcn/ui; app window opens
- [x] ESLint/Prettier/Vitest/Playwright wired; CI green (lint/unit on ubuntu, build + e2e on `windows-latest`)
- [x] `packages/ui` tokens from DESIGN.md, fonts bundled, base components (Button, Kbd, Panel, Dialog, Table)
- [x] Typed IPC skeleton (`packages/ipc` + preload bridge) and hardened BrowserWindow
- [x] SQLite + Drizzle + first migration; `ofa-media://` protocol for project files
- [x] i18next with de/en, language switch (persisted in SQLite, hence after IPC + DB)
- [x] SPDX headers check in lint; `docs/THIRD_PARTY.md`

### M1 · Projects & player

- [x] PRJ-1/2 project folder format, lock file, open/create/recent
- [x] PRJ-3/4/5 teams, seasons, squads (+ CSV import), matches
- [x] SRC-1 local MP4 player with transport, speed, frame step (`requestVideoFrameCallback`)
- [x] KEY-1/2/3 keymap registry, defaults, settings UI with conflict detection
- [x] Layout shell per DESIGN.md (resizable panels, focus mode)

### M2 · OFA Tag

- [x] TAG-1 templates (editor, JSON import/export, 3 starter templates)
- [x] TAG-2/3/4 fixed + start/stop tagging, quick-assign (players, rating, labels)
- [x] PRJ-6/7 autosave guarantees (e2e kill test), undo/redo
- [x] TAG-10 timeline with lanes, zoom, trimming
- [x] TAG-7/8 tag list + combinable, savable filters
- [x] TAG-5 mini pitch position · TAG-6 tag links
- [x] TAG-9 stats matrix

### M3 · Interop

- [x] IO-4 OFA JSON + JSON Schema
- [x] IO-1 Sportscode XML export (golden files) + interop checklist
- [x] IO-2 Sportscode XML import · IO-3 CSV · IO-6 time base option

### M4 · Remote sources

- [x] SRC-3 Google Drive (OAuth, picker, streaming, download)
- [x] SRC-2 YouTube IFrame player + optional user-triggered local copy

### M5 · OFA Live

- [x] LIVE-2 direct HLS/RTSP URL → LIVE-3 local HLS recording → LIVE-4 DVR playback
- [x] LIVE-1 web-stream source with manifest detection (embedded window, session partition)
- [x] SRC-5 window capture fallback (single windows, optional PC sound)
- [x] LIVE-5 reconnect, gap markers, crash recovery
- [ ] Field test checklist with a real live stream

### M6 · OFA Sync

- [x] SYNC-1/2 multiple angles + manual sync
- [x] SYNC-3 single/PiP views, angle hotkeys + labels
- [x] SYNC-4 milestones: `M` menu, timeline lane, jump hotkeys
- [x] SYNC-5/6 match clock + score overlay, period filters

### M7 · Release 1.0

- [x] SYS-3 MSI + auto-update · SYS-4/5 crash opt-in, logs
- [x] README, screenshots, user guide (de/en)
- [ ] Public snapshot workflow tested end-to-end (with 0.9.2)

## Phase 2 — OFA Reel (moved before tracking: highest everyday value)

- [ ] REEL-1 playlists · REEL-2 smart playlists from filters
- [ ] REEL-3 rendering with captions/clock overlay · LIVE-6 half-time quick export
- [ ] REEL-4 per-player exports + Google Drive upload
- [ ] REEL-5 presentation mode · LIVE-7 second screen / bench view
- [ ] IO-5 EDL/FCPXML

## Phase 3 — OFA Draw

- [ ] DRAW-1 2D tools (arrow, line, freehand, circle, polygon, text, magnifier, comment)
- [ ] DRAW-3 timing/freeze/fade + defaults
- [ ] TRACK-1 manual field calibration → DRAW-2 perspective drawings (static cameras first)
- [ ] DRAW-4/5/6 player & space highlights, chains with distances
- [ ] DRAW-7 manual run paths · drawings burned into renders

## Phase 4 — OFA Track

- [ ] Python sidecar skeleton (FastAPI, job API, CUDA detection, PyInstaller build)
- [ ] TRACK-2 click-to-track single player with corrections
- [ ] TRACK-1 auto pitch keypoints → moving-camera perspective
- [ ] TRACK-3 multi-player tracking + team classification (configurable)
- [ ] TRACK-4 auto run paths, distances, heat map

## Later / ideas

- Stream Deck / MIDI input provider (KEY-4)
- Multi-analyst tagging + merge (ULIDs already prepared)
- Auto action spotting (SoccerNet / OSL-ActionSpotting) as tag suggestions
