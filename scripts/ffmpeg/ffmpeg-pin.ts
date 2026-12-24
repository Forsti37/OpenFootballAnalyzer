// SPDX-License-Identifier: GPL-3.0-only
// Pinned BtbN GPL win64 build. Bump URL + SHA-256 together after verifying the new archive.

/** Release metadata documented in docs/THIRD_PARTY.md. */
export const FFMPEG_PIN = {
  /** BtbN deletes daily builds after two weeks; the last build of a month stays for two years. */
  releaseTag: 'autobuild-2026-11-30-12-45',
  /** FFmpeg version string from the archive name. */
  version: 'n8.1.3-1018-g945159fc5b',
  /** GPL static build (includes libx264 etc.). */
  license: 'GPL-3.0-or-later',
  archiveName: 'ffmpeg-n8.1.3-1018-g945159fc5b-win64-gpl-8.1.zip',
  url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n8.1.3-1018-g945159fc5b-win64-gpl-8.1.zip',
  sha256: '69f58130894c67902d03a475cc3faec8ed621118f803b32a954d430035762264',
  /** FFmpeg commit, and the commit of the build scripts (release tag); for the source archive. */
  commit: '945159fc5ba05803b630b64bfe62ace6d50b85ad',
  builderCommit: 'c749f2e6531ef8ff4b83c5babe7af739d5243aa6',
  sourceUrl: 'https://github.com/BtbN/FFmpeg-Builds',
} as const;
