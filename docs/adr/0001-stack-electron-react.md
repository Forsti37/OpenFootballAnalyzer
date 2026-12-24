# ADR 0001 — Electron + React/TypeScript, Python sidecar for vision

Status: accepted (2026-12-18)

## Context

Windows desktop app; needs a top-quality UI, frame-accurate MP4 playback, live HLS with DVR,
up to 4 synced angles, perspective drawings, embedded browser for web streams (network
interception), YouTube and Google Drive. Must be developed efficiently with Claude Code and Cursor.
Media is MP4/H.264 only. Tracking needs the Python ML ecosystem.

## Options

- (a) Python: PySide6 + libmpv — best codec robustness, weaker UI and agent support.
- (b) .NET/Avalonia + LibVLC + Python sidecar — two languages, little ecosystem for overlays.
- (c) Electron + React/TS + Python sidecar — best UI and agent support, hls.js DVR, Three.js,
  Electron webRequest for stream detection, electron-builder MSI + auto-update.

## Decision

(c). Python is isolated in `services/vision` behind a local HTTP/WebSocket job API (Phase 4).
Tauri rejected: WebView2 network interception and multi-window media are harder.

## Consequences

Bigger installer (~150 MB + sidecar). Exotic codecs unsupported (acceptable: MP4 only;
ffmpeg can transcode on import if ever needed).
