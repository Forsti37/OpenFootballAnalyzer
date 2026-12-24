# ADR 0005 — Sportscode XML as primary interchange format

Status: accepted

The classic Sportscode XML (instances with ID/start/end/code/labels + ROWS colors) is the de
facto standard read by Hudl Sportscode, Nacsport, LongoMatch, Catapult, Wyscout exports, etc.
We implement export and import in `packages/interop` (TypeScript), using kloppy/databallpy
output as reference behaviour, guarded by golden-file tests. OFA JSON is the lossless native format.
