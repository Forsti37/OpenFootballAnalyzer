# Interop checklist: Sportscode XML export

Purpose: confirm that the XML written by OFA (IO-1) imports cleanly into the tools our users
may switch to or from. Automated golden-file tests prove the format is stable; only a real
install proves a tool accepts it. Run this list whenever the exporter changes and record the
result in the tables below. No target tool was available when IO-1 was written, so every
result is still "not run yet".

## 1. Create the sample

- Quickest: use the checked-in `docs/samples/sportscode-sample.xml` (synthetic data, no real
  names; three tags, all label groups, German wording). It is generated from the same data as
  the `all-groups` golden file (`pnpm --filter @ofa/interop golden:write`).
- Real data: open a project in OFA, project menu → export as Sportscode XML, keep all groups
  ticked, language as needed, save the file.
- Anonymisation check: export once more with "Nur Rückennummern" ticked and use it for step
  "Anonymised export" below.
- You also need a video of the match (any file; the tools link the XML to a video themselves).
  XML times are seconds from the start of the video.

## 2. Steps per tool

The menu names differ by version; look for the XML or timeline import entry.

### Nacsport

1. Create or open a project and add the match video.
2. Use the menu to import a timeline / tagged data from an XML file and choose the exported
   file.
3. Link or confirm the video when asked.
4. Run the verification list in section 3.

### Once Sport Analyser

1. Open a project with the match video loaded.
2. Use the import entry for an external XML / Sportscode timeline and pick the file.
3. Run the verification list in section 3.

### Hudl Sportscode

1. Open the match video in a new or existing timeline.
2. Use the import XML / import instances option and select the file.
3. Run the verification list in section 3.

## 3. What to verify

- Codes: one row per category, names identical to the OFA category names in the chosen
  language.
- Colours: each code shows the category colour (for example Flanke red, Torschuss blue).
- Label groups: groups (Spieler, Bewertung, Zone, führt zu, Notiz and template groups such
  as Fuß) appear as separate label groups with their values attached to the right instances.
- Times: spot-check three instances against the video (start and end, 0.01 s resolution);
  the first instance at 1.23 s starts at 00:00:01.
- Unicode: ü, ß, Ñ, and symbols in names and notes display correctly (sample 'special-chars'
  golden file contains them; export it with a test project if the sample lacks them).
- Anonymised export: players appear as `#7`, `#10` only. Notes are exported as written (the
  dialog warns) — untick "Notiz" when notes may contain names.
- Instance count equals the number of exported tags (use "current filter" once and compare).
- The tool reports no warnings or errors on import.

## 4. Results

Fill in date, tool version and notes. Copy the table per run.

| Tool                | Version | Date | Codes       | Colours     | Label groups | Times       | Unicode     | Anonymised  | Notes |
| ------------------- | ------- | ---- | ----------- | ----------- | ------------ | ----------- | ----------- | ----------- | ----- |
| Nacsport            |         |      | not run yet | not run yet | not run yet  | not run yet | not run yet | not run yet |       |
| Once Sport Analyser |         |      | not run yet | not run yet | not run yet  | not run yet | not run yet | not run yet |       |
| Hudl Sportscode     |         |      | not run yet | not run yet | not run yet  | not run yet | not run yet | not run yet |       |
