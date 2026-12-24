# ADR 0009 — Node 24 LTS, managed with fnm

Status: accepted (user decision, M0)

Tooling runs on Node 24 LTS (`.nvmrc`, `engines: >=24 <25`), matching the Node major inside
Electron 45 so tests and the app see the same runtime features (e.g. native TypeScript type
stripping, used by `scripts/`). Developers use fnm on Windows; CI reads `.nvmrc`.
better-sqlite3 13 is a Node-API addon, so one prebuilt binary works in Node (Vitest) and
Electron — no `@electron/rebuild` step.
