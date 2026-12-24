# SPEC — OpenFootballAnalyzer

Functional specification with acceptance criteria (AC). IDs (e.g. `TAG-3`) are referenced from
`ROADMAP.md`, commits and tests. Change scope only after asking the product owner.

---

## 0. Domain model (packages/core)

| Entity                 | Key fields                                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Team`                 | id, name, shortName (≤4), color, kind (`own`/`opponent`)                                                                                                                                             |
| `Season`               | id, teamId, label (e.g. "2026/27")                                                                                                                                                                   |
| `Player`               | id, teamId, seasonId, firstName, lastName, number, positions[], photo? (local file, never exported)                                                                                                  |
| `Match`                | id, seasonId, date, homeTeamId/awayTeamId (opponent = name only, no squad needed), competition, venue, notes                                                                                         |
| `VideoSource`          | id, matchId, kind (`local`/`youtube`/`gdrive`/`webstream`/`capture`), uri, label (angle name e.g. "Totale", "Ball"), offsetMs (sync), isPrimary                                                      |
| `Milestone`            | id, matchId, type (`kickoff_1h`,`end_1h`,`kickoff_2h`,`end_2h`,`kickoff_et1`,…,`penalties_start`,`goal`,`card_yellow`,`card_red`,`substitution`,`custom`), tMs, teamId?, playerIds[]                 |
| `TagTemplate`          | id, name, version, categories[], labelGroups[] — exported/imported as JSON                                                                                                                           |
| `Category`             | id, name, color, hotkey, mode (`fixed`/`startstop`), leadMs, lagMs, defaultLabels[], askPlayer (bool), askRating (bool)                                                                              |
| `LabelGroup` / `Label` | group: id, name, exclusive (bool); label: id, groupId, name, hotkey?                                                                                                                                 |
| `Tag`                  | id, matchId, categoryId, startMs, endMs, playerIds[], labelIds[], rating (`good`/`neutral`/`bad`/null), pitchPos? {x,y} normalised 0–1 (attacking left→right), note?, createdAt, updatedAt, authorId |
| `TagLink`              | id, fromTagId, toTagId, kind (`leads_to`, `part_of`, `custom`)                                                                                                                                       |
| `Playlist`             | id, name, items[] (tagId or ad-hoc range, order, per-item note), filter? (saved query)                                                                                                               |
| `Drawing` (Phase 3)    | id, tagId?, tMs, durationMs, freezeMs, kind, geometry, style, space (`screen`/`pitch`)                                                                                                               |

All times are master-timeline milliseconds (ADR 0003). IDs are ULIDs.

---

## 1. Projects & library

- **PRJ-1** A project is a folder `<Name>.ofa/` containing `project.sqlite`, `media/`,
  `recordings/`, `renders/`, `tracking/`, `thumbs/` — **one project = one match** (ADR 0010).
  The shared library (teams, seasons, players, match index) lives in the app DB. AC: copying
  the folder to another PC (e.g. via Google Drive Desktop sync) opens identically there; media
  paths are stored relative.
- **PRJ-2** A `.lock` file prevents two machines writing simultaneously; the second instance
  opens read-only with a clear message and "take over" option.
- **PRJ-3** Library view: teams → seasons → matches; search by opponent/date/competition.
- **PRJ-4** Multiple own teams (e.g. Kampfmannschaft, U14). Opponents need only name + short name + color.
- **PRJ-5** Squad management per team/season; CSV import (number;firstName;lastName;position).
- **PRJ-6** Autosave: every mutation is committed immediately (SQLite WAL). AC: killing the
  process during tagging loses zero committed tags (e2e test).
- **PRJ-7** Undo/redo (Ctrl+Z / Ctrl+Y) for all tag/milestone/playlist edits within the session.

## 2. OFA Tag

- **TAG-1** Tag panel built from a `TagTemplate`; buttons show color, name and hotkey.
  Templates are created/edited in-app and exported/imported as JSON (community sharing).
  Ship 3 starter templates: "Spielanalyse", "Standards", "Torwart" (de + en names).
- **TAG-2** Category modes: `fixed` (one press → tag from t−lead to t+lag) and `startstop`
  (press starts, press again or Enter ends; open tags visibly pulse). Mode, lead, lag per category.
- **TAG-3** After creating a tag, a **quick-assign window** (default 2.5 s, configurable, does not
  pause video) accepts: player numbers (type digits, e.g. `7`, `10`; multiple separated by space),
  rating keys, label hotkeys. Esc closes. Everything is also editable later in the inspector.
- **TAG-4** Rating: gut / neutral / schlecht, colors green/grey/red + shapes (DESIGN.md). Optional per category.
- **TAG-5** Optional pitch position: click/tap on a mini pitch in the inspector; never required.
- **TAG-6** Tag links ("Kombis"): link tags (e.g. Ballgewinn → leads_to → Torschuss); create via
  hotkey "link to previous tag" or in inspector. Filters can follow links ("Ballgewinne, die zu
  Torschüssen führten").
- **TAG-7** Tag list: virtualised table, sortable, column chooser; click jumps to tag; inline edit.
- **TAG-8** Filters: by category, label, player, rating, period, time range, pitch zone, linked
  tags, text. Filters are combinable (AND/OR per group) and savable.
- **TAG-9** Stats matrix: rows = players (or categories), columns = categories (or labels/ratings),
  cells = counts; click a cell → filtered tag list / play those clips. Export matrix as CSV.
- **TAG-10** Timeline: lanes per category, milestone lane, zoom (mouse wheel + Ctrl), drag tag
  edges to trim, playhead scrubbing.
- **TAG-11** Tagging works identically on local files, YouTube, Drive and live recordings.

## 3. Controls & hotkeys

- **KEY-1** Central keymap registry; every action has id, label (i18n), default binding, scope
  (`global`, `player`, `tagging`, `presentation`).
- **KEY-2** Settings UI to rebind keyboard and mouse (buttons 4/5, wheel, wheel+modifier);
  conflict detection; reset to defaults; export/import keymap JSON.
- **KEY-3** Default bindings (all configurable):

| Action                                      | Default                                                       |
| ------------------------------------------- | ------------------------------------------------------------- |
| Play / pause                                | `Space` or `K`                                                |
| Rewind / forward (shuttle, repeat = faster) | `J` / `L`                                                     |
| −5 s / +5 s                                 | `←` / `→`                                                     |
| −10 s / +10 s                               | `Ctrl+←` / `Ctrl+→`                                           |
| −30 s                                       | `Alt+←`                                                       |
| Frame back / forward                        | `,` / `.`                                                     |
| Back to LIVE                                | `End`                                                         |
| Speed 0.25 / 0.5 / 1 / 2                    | `Shift+1..4`                                                  |
| Angle 1–4                                   | `F1`–`F4`                                                     |
| Rating gut / neutral / schlecht (last tag)  | `F5` / `F6` / `F7`                                            |
| Close open start/stop tag                   | `Enter`                                                       |
| Delete last tag                             | `Ctrl+Backspace`                                              |
| Link to previous tag                        | `Ctrl+L`                                                      |
| Milestone menu (goal, card, sub, period)    | `M`                                                           |
| Previous / next milestone                   | `PageUp` / `PageDown`                                         |
| Toggle match clock / score overlay          | `C` / `S`                                                     |
| Focus mode / presentation mode              | `F11` / `F12`                                                 |
| Undo / redo                                 | `Ctrl+Z` / `Ctrl+Y`                                           |
| Category hotkeys                            | letters/digits defined in template                            |
| Scrub                                       | mouse wheel over video/timeline; `Ctrl+wheel` = zoom timeline |
| Back / forward 5 s                          | mouse buttons 4 / 5                                           |

- **KEY-4** Input abstraction so that Stream Deck / MIDI / gamepad can be added later as
  additional input providers mapping to the same action ids (not in v1).

## 4. Video sources

- **SRC-1 Local MP4** (H.264/AAC primary). Drag & drop or file dialog; optional "copy into project".
- **SRC-2 YouTube** (own/club videos): paste URL → IFrame Player API; tagging/playback/seek fully
  supported. Frame-level features (drawing export, rendering, tracking) need a local copy:
  offer "Download local copy" as an explicit user action (yt-dlp, user-triggered only, with note
  that the user must have rights to the video).
- **SRC-3 Google Drive**: OAuth with the user's Google account; browse/pick a file; stream
  (range requests through main process) or download into the project. Token in OS keychain.
- **SRC-4 Web stream** (e.g. a club's live stream in a browser page): see LIVE-1.
- **SRC-5 Window capture** fallback (desktopCapturer → ffmpeg) for any source. Single windows
  only, no whole screens (decided 2026-12-23); optional PC sound, 30 or 60 fps, up to 1080p.

## 5. OFA Live

- **LIVE-1 Web-stream source**: opens the stream page in an embedded browser window
  (separate session partition, user logs in normally). Main process watches network requests
  for HLS manifests (`.m3u8`) and lists detected streams (with resolution, e.g. "Ball-Kamera",
  "Totale") for the user to pick one or more as angles. Headers/cookies of that session are
  passed to ffmpeg. **No DRM circumvention** – if no usable manifest is found, offer SRC-5.
- **LIVE-2 Direct URL**: paste an `.m3u8`/RTSP URL directly.
- **LIVE-3 Recording**: every live source is recorded locally (`ffmpeg -c copy`) into a local HLS
  playlist (`recordings/<source>/index.m3u8`, 2 s segments) and finalised to MP4 at the end.
- **LIVE-4 DVR playback** from the local recording via hls.js: instant −5/−10/−30 s, slow-mo,
  frame step, pause, "Back to LIVE" (shows delay "−00:42" when behind live).
- **LIVE-5 Resilience**: auto-reconnect with backoff; gaps are marked on the timeline; recording
  and tagging continue across reconnects; after an app crash, reopening the project shows a
  recovery banner: continue the recording or only save it. Windows does not go to sleep and the
  screen stays on while OFA records or saves a recording.
- **LIVE-6 Half-time quick export** (Phase 2 / Reel): render a selected playlist from the
  recording while recording continues.
- **LIVE-7 Second screen** (Phase 2): presentation window on another display; optional bench view
  in a browser over local Wi-Fi (read-only clip list + player).

## 6. OFA Sync (multi-angle, milestones, clock)

- **SYNC-1** Up to 4 angles per match, each with a label (e.g. "Ball", "Totale", "Hinter Tor").
- **SYNC-2** Manual sync: mark the same event (e.g. kick-off whistle) in each angle → offsets
  computed; fine-tune ±1 frame / ±100 ms with hotkeys; offsets saved per source. Angles are aligned
  side by side. For live recordings the offset is only suggested from the start times and aligned
  after the recording.
- **SYNC-3** Views: single angle (switch F1–F4, label badge top-right), picture-in-picture.
  All angles play locked to the master clock (drift correction < 1 frame). Sound comes from the
  visible angle. (A 2×2 grid was dropped on 2026-12-24; possible later idea.)
- **SYNC-4** Milestones: kick-off 1H/2H/ET, end of periods, penalties, goals (team, scorer),
  cards, substitutions. Shown as yellow lane in the timeline, jumpable via hotkeys.
- **SYNC-5** Match clock derived from milestones: displays `23'`, `45+2'`, `90+4'`, ET correctly;
  half length set per match (default from the team);
  score derived from goal milestones. Overlay toggleable in app and separately in renders (DESIGN.md §5).
- **SYNC-6** Period-aware filters ("only 2nd half") and time display in tag list as match time.

## 7. Interop (export/import)

- **IO-1 Sportscode XML export** (classic `<file><ALL_INSTANCES><instance>…` with ID, start, end
  in seconds, code = category, labels with group + text, plus `<ROWS>` with category colors).
  AC: golden-file tests; imports cleanly into Hudl Sportscode and Nacsport (manual check list in
  `docs/interop-checklist.md`).
- **IO-2 Sportscode XML import** (e.g. Wyscout or other tools' exports) mapping codes→categories,
  label groups→label groups; unknown items are reported, not dropped silently.
- **IO-3 CSV export** of tags (one row per tag, players/labels joined) and of the stats matrix.
- **IO-4 OFA JSON**: complete, versioned, lossless project/match export (`schemaVersion`), with
  JSON Schema in `packages/interop/schema/`.
- **IO-5 EDL / FCPXML** export of a playlist for editing in DaVinci Resolve / Premiere.
- **IO-6** Exported times can be relative to video start (default) or to kick-off (option).

## 8. OFA Reel (Phase 2)

- **REEL-1** Playlists from selected tags or ad-hoc ranges; reorder via drag & drop; per-item note
  and per-item lead/lag override.
- **REEL-2** Smart playlists from saved filters ("alle guten Flanken von #7"), live-updating.
- **REEL-3** Render a playlist to MP4 (H.264, 1080p/720p presets) via ffmpeg: optional title card,
  per-clip caption (category · players · rating), match clock overlay toggle, drawings burned in
  (Phase 3), crossfade/cut option. Runs as a background job with progress.
- **REEL-4** Per-player export: one MP4 per player from a filter, named
  `<date>_<opponent>_<#number>_<name>.mp4`; optional upload to a chosen Google Drive folder.
- **REEL-5** Presentation mode (DESIGN.md §3) playing a playlist with drawings live.

## 9. OFA Draw (Phase 3)

- **DRAW-1** Tools: arrow (straight/curved), line, freehand, circle/spotlight under player, area
  polygon, cone/vision, distance line, text box, magnifier (lens), comment pin.
- **DRAW-2** Space: screen (2D) or **pitch (perspective)** — drawings in pitch space are projected
  with a homography from field calibration (TRACK-1) and stay on the grass when the camera pans
  (requires tracking calibration per frame; until then, perspective is fixed for static cameras/Totale).
- **DRAW-3** Timing: per drawing start time, duration, optional freeze-frame (video pauses N s while
  drawing appears), fade in/out. Defaults configurable ("wie lange eingezeichnete Sachen gezeigt werden").
- **DRAW-4** Player highlight elements: ring, spotlight, name tag, link line between players (chain),
  estimated distance label (pitch space).
- **DRAW-5** Space highlight: shaded zones, lanes, half-spaces, offside line.
- **DRAW-6** Line chains (Ketten) between selected players with estimated distances (metres, ±approx.).
- **DRAW-7** Run paths: draw manually; later auto from tracking (TRACK-4).

## 10. OFA Track (Phase 4)

- **TRACK-1** Field calibration: manual 4+ point homography (click pitch landmarks) first;
  automatic pitch-keypoint detection later.
- **TRACK-2** Semi-automatic single-player tracking: click player → tracker follows; user corrects
  at any frame; result used for highlights.
- **TRACK-3** Multi-player tracking (detector + ByteTrack + team classification), fully configurable.
- **TRACK-4** Derived: run paths, line distances, simple heat map.
- **TRACK-5** Runs in the Python sidecar as a job; on a CUDA GPU when available; results stored in
  `tracking/` and the DB; can run on a different machine than the one used for tagging (project
  folder sync).

## 11. Settings & system

- **SYS-1** Languages de/en (default: OS language).
- **SYS-2** Club color accent (with contrast safeguard), club logo for title cards.
- **SYS-3** MSI installer (per user, no admin rights); updates from GitHub Releases of the public
  repo download in the background and install on quit, never during a recording (user can disable).
- **SYS-4** Crash reports opt-in (off by default); no telemetry. OFA keeps the report of the last crash
  on the PC and offers it at the next start; the user reads it and decides whether to post it on GitHub.
- **SYS-5** Logs in `%APPDATA%/OpenFootballAnalyzer/logs`, 5 files of 1 MB at most, "Export diagnostics"
  button. Names, paths, addresses and credentials are removed before anything is written.
