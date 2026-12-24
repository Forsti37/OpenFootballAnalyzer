# OpenFootballAnalyzer

Free, open-source football video analysis for Windows. Tag a match live or afterwards, sync several
cameras, and hand your data to Sportscode, Nacsport or Once.

**[User guide](docs/guide/en/README.md)** · **[Download](https://github.com/Forsti37/OpenFootballAnalyzer/releases/latest)**

> **Deutsch:** OpenFootballAnalyzer ist ein kostenloses Programm für die Videoanalyse im Fußball. Die
> Oberfläche gibt es auf Deutsch und Englisch. Hier geht es zur
> **[deutschen Anleitung](docs/guide/de/README.md)**.

![The main window: tags on the left, the video in the middle, the tag panel on the right, the timeline below](docs/guide/images/en/overview.png)

## What it does

- **Tag** with one key per category, then add players and a rating in seconds. Every tag is saved at
  once.
- **Live:** record a stream or a window, rewind while it keeps recording, and tag all the time. Tags
  and the recording survive a crash.
- **Several cameras:** line them up once, then switch with F1 to F4 or watch two at a time.
- **Match clock, score and statistics** come from your milestones and tags.
- **Exchange:** Sportscode XML in and out, CSV, and a complete JSON export.
- **Sources:** local files, YouTube, Google Drive, HLS and RTSP streams.
- **Private:** everything stays on your PC. No account, no telemetry.

Playlists, rendered clips, drawing on the video and player tracking are planned, not built yet. See
the [roadmap](docs/ROADMAP.md).

## Install

Windows 10 or newer, 64-bit. [Download the MSI](https://github.com/Forsti37/OpenFootballAnalyzer/releases/latest)
and open it. The releases are not signed yet, so Windows shows a warning; the
[guide explains it](docs/guide/en/install.md).

## Contribute

Reports of problems and ideas are welcome, in German or English. How to build OFA and what to look out
for: [CONTRIBUTING.md](CONTRIBUTING.md). Background: [specification](docs/SPEC.md),
[architecture](docs/ARCHITECTURE.md), [decisions](docs/adr/README.md), [design](DESIGN.md).

## License

GPL-3.0-only, see [LICENSE](LICENSE). Bundled software: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
