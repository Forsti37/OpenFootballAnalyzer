# ADR 0008 — TypeScript 6.0 until typescript-eslint supports 7

Status: accepted (user decision, M0)

TypeScript 7 (native compiler) is released, but typescript-eslint 8 supports only
`>=4.8.4 <6.1`. Type-aware linting (`strictTypeChecked`) is a core quality gate, so we pin
TypeScript 6.0.x. Revisit when typescript-eslint supports 7; the switch should be a version bump
plus fixing new diagnostics. TS 6 deprecations (e.g. `baseUrl`) are not used.
