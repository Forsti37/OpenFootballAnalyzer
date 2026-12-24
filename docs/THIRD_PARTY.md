# Third-party components

Everything OFA ships or bundles. Keep it complete — `pnpm licenses:check` (CI) fails when a
direct runtime dependency is missing here or any shipped package has a license outside the
allowlist in `scripts/licenses/license-policy.ts` (see `CONTRIBUTING.md`).

Transitive packages are covered by the automated check; run
`pnpm -r licenses list --prod` for the full list.

## Runtime (shipped in the installer)

| Component                                | Version                 | License          | Use                                        |
| ---------------------------------------- | ----------------------- | ---------------- | ------------------------------------------ |
| `electron`                               | 45.8.2                  | MIT              | app shell (Chromium + Node.js)             |
| `react`, `react-dom`                     | 19.3.1                  | MIT              | UI                                         |
| `i18next`                                | 27.2.15                 | MIT              | translations (de/en)                       |
| `react-i18next`                          | 18.0.3                  | MIT              | React bindings for i18next                 |
| `better-sqlite3`                         | 13.2.0                  | MIT              | SQLite (app + project databases)           |
| `drizzle-orm`                            | 0.45.4                  | Apache-2.0       | typed queries + migrations                 |
| `zod`                                    | 4.6.7                   | MIT              | IPC schema validation                      |
| `fast-xml-builder`                       | 1.3.2                   | MIT              | Sportscode XML writer (interop, IO-1)      |
| `fast-xml-parser`                        | 5.12.1                  | MIT              | Sportscode XML parsing (interop, IO-2)     |
| `@radix-ui/react-dialog`                 | 1.3.6                   | MIT              | accessible dialogs                         |
| `@radix-ui/react-slot`                   | 1.5.4                   | MIT              | component composition (`asChild`)          |
| `class-variance-authority`               | 0.7.1                   | Apache-2.0       | component variants                         |
| `clsx`                                   | 2.1.1                   | MIT              | class names                                |
| `tailwind-merge`                         | 3.7.3                   | MIT              | class conflict resolution                  |
| `lucide-react`                           | 1.94.0                  | ISC              | icons                                      |
| `hls.js`                                 | 1.7.5                   | Apache-2.0       | HLS playback of local live recordings (M5) |
| `ulid`                                   | 3.0.2                   | MIT              | sortable project / row IDs                 |
| `react-resizable-panels`                 | 4.27.5                  | MIT              | resizable analysis workspace layout        |
| `@tanstack/react-virtual`                | 3.15.3                  | MIT              | virtualised tag list (TAG-7)               |
| `google-auth-library`                    | 11.4.1                  | Apache-2.0       | Google OAuth (PKCE, token refresh)         |
| `@fontsource/ibm-plex-sans`              | 5.3.1                   | OFL-1.1          | UI font (bundled locally)                  |
| `@fontsource/ibm-plex-mono`              | 5.3.2                   | OFL-1.1          | numbers and timecodes (bundled locally)    |
| ffmpeg / ffprobe (BtbN win64 GPL static) | n8.1.3-1018-g945159fc5b | GPL-3.0-or-later | probe, recording, rendering                |
| yt-dlp (Windows binary)                  | 2026.12.12              | GPL-3.0-or-later | user-triggered YouTube local copy (SRC-2)  |

Transitive dependencies of `google-auth-library` (all within the allowlist): `gaxios`, `gcp-metadata`,
`google-logging-utils`, `ecdsa-sig-formatter`, `jws`/`jwa`, `json-bigint`, `bignumber.js`, `extend`, `https-proxy-agent`/`agent-base`, `node-fetch`
(MIT or Apache-2.0) and `buffer-equal-constant-time` (BSD-3-Clause). Drive v3 is called with plain `fetch`;
the `googleapis` package is not used.

BtbN build details (not an npm package): fetched by `pnpm ffmpeg:fetch` into `vendor/ffmpeg/`
(gitignored), shipped via electron-builder `extraResources`. Pin lives in
`scripts/ffmpeg/ffmpeg-pin.ts`. Release
`autobuild-2026-11-30-12-45`, archive
`ffmpeg-n8.1.3-1018-g945159fc5b-win64-gpl-8.1.zip`, SHA-256
`69f58130894c67902d03a475cc3faec8ed621118f803b32a954d430035762264`. Source:
https://github.com/BtbN/FFmpeg-Builds

yt-dlp details (not an npm package): fetched by `pnpm ytdlp:fetch` into `vendor/yt-dlp/`
(gitignored), shipped via electron-builder `extraResources`. Pin lives in
`scripts/ytdlp/ytdlp-pin.ts`. Release `2026.12.12`, file `yt-dlp.exe`, SHA-256
`4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6`. Source:
https://github.com/yt-dlp/yt-dlp. yt-dlp itself is Unlicense; the
Windows standalone build bundles CPython and GPL-3.0-or-later libraries, so the `.exe` as a whole is
GPL-3.0-or-later. Its notices are installed as `resources/licenses/yt-dlp-licenses.txt`.

**Source of the ffmpeg and yt-dlp binaries (GPL):** a pre-release named `sources-…` on
https://github.com/Forsti37/OpenFootballAnalyzer/releases, one for every pair of versions we ship. It holds the
FFmpeg source, BtbN's build scripts and patches, the source of every linked library, and yt-dlp's
source. Built by `scripts/release/collect-sources.sh`; the release workflow publishes no installer without it.

**Test-only tools (never shipped, not in the MSI):** mediamtx v1.22.1 (MIT), a local RTSP
server for the live-recording e2e test. Fetched by `pnpm mediamtx:fetch` into `vendor/mediamtx/`
(gitignored); pin and SHA-256 `6e089bab90e6bc95ac1493665935c27c6f0c317df085785f14ed704c366b80a2`
are in `scripts/mediamtx/fetch-mediamtx.mjs`. Source: https://github.com/bluenviron/mediamtx

The bundled SQLite (inside `better-sqlite3`) is public domain.

The installer carries this file, the GPL-3.0 text and the licence texts of all npm packages in
`resources/licenses` (built by `pnpm dist`). Electron adds `LICENSES.chromium.html`.

## Planned (not yet added)

| Component | License | Use | Milestone |
| --------- | ------- | --- | --------- |

## Build and development tools (not shipped)

Electron-vite, Vite, Tailwind CSS, TypeScript, ESLint, typescript-eslint, Prettier, Vitest,
Playwright, drizzle-kit and electron-builder — all MIT or Apache-2.0. They are not part of the installer.

## ML models and datasets

None yet. Every model weight and dataset gets its own row with its license (checked separately
from the code license; no AGPL, no non-commercial) before it is used, see `CONTRIBUTING.md`.
