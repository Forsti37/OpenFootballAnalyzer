# Bundled ffmpeg / ffprobe (Windows)

Binaries are **not** committed. Fetch the pinned BtbN GPL win64 build:

```bash
pnpm ffmpeg:fetch
```

This downloads the archive, verifies SHA-256, and extracts `ffmpeg.exe` + `ffprobe.exe`
into this folder. See `scripts/ffmpeg/ffmpeg-pin.ts` and `docs/THIRD_PARTY.md`.
