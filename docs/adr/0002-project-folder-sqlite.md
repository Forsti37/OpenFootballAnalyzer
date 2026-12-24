# ADR 0002 — Project = folder with SQLite + media

Status: accepted

A project is `<Name>.ofa/` (SQLite in WAL mode, relative media paths, recordings, renders,
tracking results). Portable between the live laptop and the GPU PC through any folder sync
(Google Drive Desktop). A `.lock` file (hostname, pid, heartbeat) prevents concurrent writers.
Rationale: crash safety (per-action transactions), zero server, easy backup.

See ADR 0010 for the M1 clarification that one project is one match and that the shared
library (teams/seasons/players) lives in the app DB.
