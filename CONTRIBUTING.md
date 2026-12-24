# Contributing

Thank you for helping. OpenFootballAnalyzer (OFA) is built for an analyst who tags a match live and
under time pressure. That decides most questions: speed, keyboard first, and nothing may get lost.

This repository receives **one commit per release**; development happens in a separate repository.
Issues are welcome. For a pull request please open an issue first: an accepted change is taken over
into development and appears here with the next release.

Never post match videos, player names or photos, stream addresses, cookies or tokens in an issue.
"Export diagnostics" in the settings removes names, paths and credentials; still, read the file first.

## Setup

Windows 10 or newer, Node.js 24 (see `.nvmrc`) and pnpm.

```
pnpm install
pnpm --filter @ofa/desktop exec install-electron   # once, before the tests
pnpm ffmpeg:fetch       # pinned ffmpeg, checked by SHA-256
pnpm ytdlp:fetch        # pinned yt-dlp, checked by SHA-256
pnpm dev                # run the app
pnpm lint && pnpm typecheck && pnpm test && pnpm licenses:check
pnpm mediamtx:fetch     # test-only RTSP server
pnpm test:e2e
pnpm dist               # MSI in apps/desktop/release
```

Google Drive needs a Google client of your own, see [the guide](docs/guide/en/google-drive.md). Enter
it in the settings, or put it into `apps/desktop/.env.local` (ignored by Git) for your builds:

```
MAIN_VITE_GOOGLE_CLIENT_ID=...
MAIN_VITE_GOOGLE_CLIENT_SECRET=...
```

The pictures of the guide come from the app itself: `pnpm guide:screenshots`. After changing a hotkey
run `pnpm vitest run guide-keys -u`, which rewrites the key tables.

## Rules

**Data**

- Never lose a tag: every user action is saved at once, in a small transaction.
- Migrations only go forward. Never edit an existing one.
- Times are whole milliseconds on the master timeline (`docs/adr/0003-time-model.md`). IDs are ULIDs.

**Structure**

- `packages/core` and `packages/interop` stay free of Electron, React and Node, and are unit-tested.
- The UI reaches the main process only through `window.ofa`. Every channel has a zod schema in
  `packages/ipc`.
- Long work (ffmpeg, recording) runs as a job in the main process and reports progress.

**Security and privacy**

- `contextIsolation`, `sandbox` and a strict CSP stay on; no remote code.
- The renderer never supplies file paths. They come from dialogs in main or from a dropped file.
- Cookies and tokens never leave the PC, except to the server they belong to.
- Never circumvent DRM or access controls. No code for particular stream websites.
- No telemetry.

**Code**

- TypeScript `strict`, no `any`. Files in kebab-case, one component per file.
- Every source file starts with `// SPDX-License-Identifier: GPL-3.0-only`.
- Every text in the UI exists in German and English. New hotkeys go into the keymap registry.
- UI follows [DESIGN.md](DESIGN.md): tokens only, no raw colours or sizes.
- Comments say why, not what. Commits follow Conventional Commits.
- New behaviour comes with a test. Test media is generated, never real footage.

**Dependencies**

- Allowed: MIT, BSD, Apache-2.0, ISC, MPL-2.0, LGPL, GPL-2.0-or-later, GPL-3.0. No AGPL, nothing
  "non-commercial" or "research only"; for ML models the licence of the weights counts as well.
- What ships is listed in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

More: [architecture](docs/ARCHITECTURE.md), [specification](docs/SPEC.md),
[roadmap](docs/ROADMAP.md), [decisions](docs/adr/README.md).
