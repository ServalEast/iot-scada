# Coding Standards (`iot-scada`)

[中文](./CODING_STANDARDS.zh.md)

Judgement-call engineering standards enforced during `/code-review` (the `Standards` axis). Mechanical formatting, lint, and type rules live in ESLint, Prettier, TypeScript, and CI—do not duplicate them here.

## Frontend (`code/apps/web`)

- **Component library & tokens first**: Build UI controls with `src/components/ui/*` primitives (`Button`, `Label`, `Input`, `Card`, `Badge`), `src/components/modal.tsx`, `lucide-react` icons, and semantic CSS variables in `src/index.css`. Avoid hand-rolling duplicate modals, inputs, raw `<label>` without block stacking, or Unicode glyph arrows (`▾`, `▼`). (Tailwind arbitrary hex colors are enforced by ESLint.)
- **Native `<select>` custom icons**: Any styled `<select>` displaying a custom `ChevronDown` icon must apply `appearance-none` paired with the `select.appearance-none::picker-icon { display: none; }` reset in `src/index.css` so Chromium never renders a second native triangle.
- **Centralized API errors & Query Keys**: Keep shared React Query keys and `ApiRequestError` in `src/lib/api.ts` (re-exporting rather than redefining in feature modules). Every mutation affecting `Workspace`, `Member`, `Invitation`, or session state—including leave, accept invitation, ownership transfer, sign-out, and account switch—must invalidate or remove all related query caches.
- **Canvas & chart theme tokens**: Define domain-specific theme colors for imperative renderers (`leafer-ui` Canvas 2D, ECharts) in Penpot `light`/`dark` token sets first, mirror them 1:1 as `--token-*` CSS variables in `src/index.css`, and read them centrally through `src/lib/theme-tokens.ts` rather than maintaining hardcoded color tables in renderers.
- **Imperative canvas & chart seams**: Lazy-load Canvas 2D/WebGL engines via dynamic `import()` so jsdom tests stay isolated; apply drag/scale/rotate updates in-place and commit once on pointer release so undo history stays atomic; rotate asymmetric glyphs (e.g., gauge needles) around local `(0, 0)` rather than bbox center; disable pan/wheel viewport interaction on embedded/preview canvases; include live snapshot values in chart `useMemo` dependencies rather than only mutable store references.
- **View-mode quick fixes & sticky chrome**: Persist directly or switch into edit mode whenever a read-only/fallback action submits a change so edits are never stranded without a Save button; keep the `AppShell` sidebar `sticky top-0 h-screen` so bottom account controls remain visible while content scrolls.
- **Real-browser visual check**: UI changes must satisfy the real-browser vs. Penpot visual verification gate in `docs/agents/ui-design.md`.

## Backend (`code/apps/api`)

- **Unique route ownership**: Register each HTTP `METHOD + path` in exactly one route module so mount order in `src/app.ts` never shadows a handler.
- **Auth before payload validation**: On every authenticated route, run session verification middleware before `validator('json', ...)` so unauthenticated malformed payloads return `401` rather than `400`.
- **Consistent status & error envelopes**: Keep error shapes consistent within a route family and enforce domain invariants (such as single-`Owner` per `Workspace` and non-pending `Invitation` rejection) inside transactions with row locks (`FOR UPDATE`) backed by PostgreSQL constraints.
- **Safe test cleanup**: Integration tests running against PostgreSQL must isolate test records with random identifiers or verbatim snapshot/restore cleanup so developer data in a shared local database is never destroyed.

## Milestone & Foundation Hygiene

- **Foundation tickets pre-install primitives & guardrails**: Whenever a milestone introduces a new UI library, icon set, or core infrastructure dependency, install the base primitives and wire real-service CI verification in the foundation ticket so downstream implementers reuse them directly.
- **Keep `code/` self-contained**: Application code, manifests, dependencies, and build configs stay inside `code/`; keep repository docs paired (`<name>.md` ↔ `<name>.zh.md`) and strictly objective.
