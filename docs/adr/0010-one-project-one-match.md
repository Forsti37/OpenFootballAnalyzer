# ADR 0010 — One project = one match; library in the app DB

Status: accepted (user decision, M1)

A project folder `<Name>.ofa/` is **exactly one match**. It holds `project.sqlite` (match
header and squad snapshot, video sources, later tags) plus `media/`, `recordings/`,
`renders/`, `tracking/` and `thumbs/`. Paths inside the project DB are relative so the folder
stays portable (e.g. Google Drive Desktop sync to another PC).

The **library** — teams, seasons, players, and the match index (including `projectPath`) —
lives in the **app DB** (`userData/ofa.sqlite`), not in each project. Creating a match from
the library writes a snapshot of the match header and both squads into the new project so it
opens complete offline on another machine without the original app DB.

This clarifies ADR 0002: the project folder remains the unit of match portability; shared
club data (teams/squads across matches) is local to the analyst's machine in the app DB.

Rationale: one syncable folder per match; one local library for everyday squad maintenance;
no duplicated “source of truth” for teams across dozens of project folders.
