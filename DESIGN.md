# DESIGN.md — OpenFootballAnalyzer

How OFA looks and feels. Agents: follow this for every UI change. Use tokens, never raw values.

## 1. Character

A **professional analysis instrument**, closer to DaVinci Resolve / a broadcast replay system
than to a consumer web app. Dark, dense, calm, precise. The video is the hero; chrome recedes.
It must stay readable at 2 a.m. in a dressing room and in a bright clubhouse, on a 13" convertible
laptop (touch!) and a 27" monitor.

Avoid "AI-generic" looks: no purple gradients, no glassmorphism, no oversized rounded cards,
no emoji icons, no Inter/Roboto/Arial defaults.

## 2. Tokens

Defined once in `packages/ui/src/tokens.css` as CSS custom properties and mapped into Tailwind.

### Color (dark theme is default and the only theme in v1)

| Token               | Value                                          | Use                                |
| ------------------- | ---------------------------------------------- | ---------------------------------- |
| `--bg`              | `#0D1012`                                      | app background                     |
| `--surface-1`       | `#14181B`                                      | panels                             |
| `--surface-2`       | `#1B2024`                                      | raised controls, inputs            |
| `--surface-3`       | `#242A2F`                                      | hover / selected rows              |
| `--border`          | `#2C3338`                                      | 1px dividers                       |
| `--text`            | `#E7EBEE`                                      | primary text                       |
| `--text-muted`      | `#98A2AB`                                      | secondary text                     |
| `--text-faint`      | `#66717A`                                      | disabled, placeholders             |
| `--accent`          | **configurable club color**, default `#3D8BFD` | focus, selection, primary action   |
| `--accent-contrast` | auto (black/white by WCAG contrast)            | text on accent                     |
| `--rating-good`     | `#22C55E`                                      | rating "gut"                       |
| `--rating-neutral`  | `#8B949E`                                      | rating "neutral"                   |
| `--rating-bad`      | `#EF4444`                                      | rating "schlecht"                  |
| `--live`            | `#FF3B30`                                      | LIVE badge, recording dot          |
| `--milestone`       | `#F5C542`                                      | goals, kick-off, half-time markers |

Rules:

- **Accent is never used for semantic meaning** (ratings, live, milestones keep their colors).
  If the club color is too close to a semantic color (ΔE < 15) the settings screen warns and
  offers a shifted variant.
- Ratings are always shown as **color + shape** for color-blind users: good ▲, neutral ●, bad ▼.
- Tag categories have user-chosen colors; render them as a 3px left bar / timeline lane color,
  never as full-background fills.

### Typography

- UI: **IBM Plex Sans** (bundled locally, OFL) — 13px base, 12px dense tables, 15/18/22 headings.
- Numbers & timecodes: **IBM Plex Mono** with tabular figures. All times, scores and counters
  use the mono font so they don't jitter.
- Weights: 400, 500, 600 only.

### Spacing, radius, elevation

- 4px grid: `--space-1: 4px` … `--space-8: 32px`.
- Radius: `--radius-sm: 3px` (inputs, chips), `--radius-md: 6px` (panels, dialogs). Nothing rounder.
- Elevation by surface color, not shadows. Shadows only for floating menus/dialogs.

### Motion

- 120–160 ms ease-out for hover/open. **No animation that delays input** during tagging.
- While LIVE mode is active, decorative motion is disabled.

## 3. Layout

```
┌──────────────────────────────────────────────────────────────┐
│ Top bar: project · match · source status (LIVE ● 00:42 rec)  │
├───────────────┬──────────────────────────────┬───────────────┤
│ Library /     │                              │ Tag panel     │
│ Tag list      │          VIDEO (angles)       │ (buttons +    │
│ (filterable)  │   overlay: match clock/score  │ hotkey hints) │
│               │                              ├───────────────┤
│               │                              │ Inspector     │
├───────────────┴──────────────────────────────┴───────────────┤
│ Transport: ◀◀ −30 −10 −5 ▶ +5 … speed · frame · LIVE ⇥        │
│ Timeline: milestones lane · category lanes · playhead        │
└──────────────────────────────────────────────────────────────┘
```

- Panels are resizable and collapsible; layout persists per user.
- **Focus mode** (F11): video + tag panel + mini timeline only — for live matches.
- **Presentation mode**: fullscreen video for the dressing room, big transport controls,
  touch friendly (min 44px targets), clip list as a strip at the bottom.
- Convertible/touch: every control ≥ 32px in normal mode, ≥ 44px in presentation mode.

## 4. Key components

- **Tag button**: category color bar left, label, hotkey chip right (`[F]`), state for
  start/stop categories (pulsing outline while open – the only allowed pulse).
- **Timeline**: lanes per category, milestone lane on top (yellow diamonds with icon:
  kick-off, half-time, goal, card, substitution). Hover shows tag preview thumbnail.
- **Tag row**: time (mono) · category · players (#number chips) · rating shape · labels.
- **Toast for tagging feedback**: tiny, bottom-left, 1.2 s, shows "Flanke · #7 · ▲" and
  offers undo (Ctrl+Z). Never covers the video center.
- **Hotkey chip**: `kbd` style, mono 11px, `--surface-3` background.

## 5. Match clock overlay (in app and in rendered clips, both toggleable)

Broadcast-style compact bar, top-left, 12px from edges:

```
┌────┬──────────────┬─────────┐
│ 1H │ HOME  1 – 0 AWAY │ 45+2' │
└────┴──────────────┴─────────┘
```

- Background `rgba(13,16,18,0.85)`, accent color 3px strip on the left, mono digits.
- Period labels: 1H, 2H, ET1, ET2, PEN (localised). Stoppage time as `45+2'`.
- Score and clock can be toggled independently. Team short names max 4 chars.

## 6. Writing style in the UI

- Short, concrete, German and English. Football vocabulary the analyst uses:
  "Flanke", "Ballverlust", "Pressing", not "Event type 3".
- Errors say what happened and what to do: "Stream nicht erreichbar – Aufnahme läuft weiter
  mit letztem Puffer. Erneut verbinden?"

## 7. Accessibility

- WCAG AA contrast for text; visible focus ring (`--accent`, 2px) on every focusable element.
- Everything reachable by keyboard; no hover-only functionality.
