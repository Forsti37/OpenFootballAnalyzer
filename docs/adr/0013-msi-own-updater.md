# ADR 0013 — Per-user MSI with our own small updater

Status: accepted (user decision, M7, 2026-12-24)

OFA ships as one **MSI**, installed per user without admin rights. `electron-updater` cannot
update a plain MSI (on Windows it supports NSIS), so OFA has its own small updater instead of a
library: it reads the latest release of the public repo from the GitHub API, downloads the MSI over
HTTPS, checks size and SHA-256 (the `digest` GitHub computes for every asset) and starts it after OFA has quit. NSIS would have needed less code;
the user chose the MSI.

- **Versions are numbers only** (`0.9.0`, never `1.0.0-beta`): that is all an MSI knows.
- **The `upgradeCode` in `electron-builder.yml` never changes.** Otherwise Windows would install
  the next version next to the old one.
- One running instance per user. The MSI itself does not notice a running OFA, so our updater starts
  it only after the process has ended; for a manual install the guide says to close OFA first.
- The installed app keeps its data in `%APPDATA%/OpenFootballAnalyzer`; development builds stay in
  `%APPDATA%/@ofa/desktop`, so a schema under development never touches the installed app's data.
- Uninstalling never deletes projects, settings or the library.
- Released builds contain no Google client; users enter their own (ADR 0011).

Consequences: the first releases are **unsigned**, so Windows warns on a manual install. The
checksum finds broken downloads; it does not protect against a taken-over GitHub account. Only a
signature can. We apply to the SignPath Foundation after 0.9.
