# ADR 0006 — Private dev repo, public release snapshots

Status: accepted

Development happens in a private repository. On a version tag a workflow there builds a **snapshot**
and pushes it as one commit, together with the tag, to the public `OpenFootballAnalyzer`. The public
`release.yml` builds and tests the MSI and publishes the GitHub release, which is also the update feed
(ADR 0013).

- The snapshot leaves out working documents, agent files and private notes. A script checks it on every
  pull request and stops on names, secrets, media files, dead links and mentions of files left out.
- Lint, typecheck and tests also run inside the snapshot, so the public code works on its own.
- A published tag is never moved. If a release build fails, the fix gets the next version.
- The release is a draft until the installer has been tested and its checksum compared.

GPL-3.0: the source of every version is public here. The source of the bundled ffmpeg and yt-dlp binaries
is published as a release of its own, because upstream deletes old builds (`docs/THIRD_PARTY.md`).
