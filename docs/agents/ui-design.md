# UI Design (Penpot)

[中文](./ui-design.zh.md)

How the engineering skills collaborate with Penpot UI designs via the `penpot` MCP server.

## Workflow Position

UI design sits between requirements sharpening and spec synthesis:

```text
/grill-with-docs → /design-penpot → /to-spec → /to-tickets → /implement
```

Scope each milestone's Penpot pass to the shared app shell, design tokens, primary screens, and key dialogs. Leave trivial micro-states (loading skeletons, standard field validation copy) to the implementation's UI component defaults unless a specific interaction is non-obvious.

## Penpot MCP Protocol

- Call `high_level_overview` once per session before calling `execute_code` or `penpot_api_info`.
- Inspect structure, layout constraints, typography, and color tokens with `execute_code`.
- Visually verify boards and components with `export_shape` (`format: "png"`).
- After mutating shapes via `execute_code` (especially `remove()` or `createShapeFromSvg`), re-read the affected nodes in a follow-up call to verify persistence and final canvas coordinates.
- If the MCP server reports no connected plugin session (or an empty selection while a file is visibly open), reconnect the MCP plugin inside the browser tab yourself when browser control is available before asking the user.

## Penpot Organization Conventions

- Group screens by milestone page (e.g., `M1 — Identity & Workspace`, `M2 — Telemetry Ingestion`).
- Keep a dedicated `Design Tokens` page or board for shared palette, typography, spacing, and shell chrome so later milestones stay visually consistent.
- Name pages, boards, and layers using canonical `GLOSSARY.md` terms.
- Prefer shared Penpot libraries matching the frontend stack (`shadcn/ui` UI Kit and `Lucide` vector icons) over raw rectangles or Unicode glyph characters (`▾`, `▸`, etc.) for interactive controls and icons.
- **Component library sync (before drawing in `/design-penpot`):**
  1. Audit the project's actual UI component and icon library dependencies and versions (`code/apps/web/package.json`, `components.json`, `docs/adr/`), import matching `.penpot` Shared Libraries, and link them into the active file—verify via `penpot.library.connected` returning non-zero components for each library.
  2. When no official or community `.penpot` library exists for a dependency in use, create a reusable component library page/file in Penpot first (covering the milestone's core primitives and icons) before designing screen boards.
- **Project AppShell (`iot-scada`)**:
  - Penpot file: `新建文件 1` (File ID: `58b84795-65ba-805d-8009-297dd27cdcbb`).
  - Left sidebar stacks the **Workspace** switcher (housing workspace creation and the sole global **Workspace** name outside settings rename inputs), business modules (`设备接入`, plus `组态画布 · M3`, `图表大屏 · M3`, `告警通知 · M4`), and a bottom-left **User** dropdown (`成员与邀请`, `空间设置`, `个人资料`, `系统 | 浅色 | 深色`, `退出登录`).
  - Level-1 screens open directly into content; level-2/3 detail screens use hierarchy breadcrumbs in the top bar.

## UI Change Workflow

After implementation begins, do not re-run `/to-spec` or `/to-tickets` for every visual adjustment:

- **Visual / local layout tweaks** (spacing, typography, colors, alignment, icons, copy): locate the target via browser element picker, a small cropped screenshot, or `penpot.selection`; update frontend code and the matching Penpot board together (using `shadcn/ui` + `lucide-react` / vector SVGs), verify HMR + tests/build, and commit on the active branch.
- **Structural / functional changes** (new screens, fields, permission rules, or backend API changes): update the Penpot board first, record the change in the GitHub Spec/Issue (or open a new ticket), then run `/implement`.

## Downstream Consumer Rules

### During `/to-spec`

Include a **UI Design References** note under Implementation Decisions listing the Penpot file name, milestone page name, and each finalized board's name and exact `shapeId` (plus which micro-states are intentionally deferred to component defaults).

### During `/to-tickets`

Attach the relevant Penpot page name, board name, and `shapeId` to every UI-bearing vertical ticket so implementers can start without extra discovery.

### During Frontend `/implement`

Read every referenced Penpot board through the `penpot` MCP (`execute_code` for exact tokens/layout and `export_shape` for visual layout) and implement it using real `shadcn/ui` components, `lucide-react` icons, and CSS design tokens from `index.css`—do not substitute hand-rolled modals/selects, hardcoded hex colors, or Unicode arrow characters when a library primitive exists.

**Visual verification gate (after unit tests pass, before reporting done):** open every modified route or dialog in a real browser (`browser` subagent or `chrome-devtools` `take_screenshot`) against `pnpm dev`, compare rendered Light and Dark screenshots against the referenced Penpot PNG (`export_shape`, reusing earlier exports when unchanged), and fix every layout wrap/overlap, clipping, icon symmetry/clarity, or contrast defect before finishing.

### During UI `/code-review`

For any integrated branch or PR containing frontend UI changes, run a real-browser visual pass across the affected core screens (Light and Dark) against their referenced Penpot boards to catch merge-introduced layout regressions that unit tests (jsdom) cannot detect.
