// SPDX-License-Identifier: GPL-3.0-only
// Pinned yt-dlp Windows binary. Bump URL + SHA-256 together after verifying the new file.

/** Release metadata documented in docs/THIRD_PARTY.md. */
export const YTDLP_PIN = {
  version: '2026.12.12',
  license: 'GPL-3.0-or-later',
  fileName: 'yt-dlp.exe',
  url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe',
  sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6',
  licensesUrl:
    'https://raw.githubusercontent.com/yt-dlp/yt-dlp/2026.12.12/THIRD_PARTY_LICENSES.txt',
  licensesSha256: '510233b06ab5222b087d3384ac82ee3f369fde9991fb71e08175d88b72383584',
  sourceUrl: 'https://github.com/yt-dlp/yt-dlp',
} as const;
