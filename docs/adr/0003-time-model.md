# ADR 0003 — Master timeline in integer milliseconds

Status: accepted

All domain timestamps are integer ms on the master timeline (= primary source media time).
Other sources: `sourceTime = master − offsetMs`. Match time (`45+2'`) is computed from
milestones. Exports convert at the edge (seconds with 3 decimals for Sportscode).
Rationale: one truth for sync, exports and rendering; no float drift.
