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
- If the MCP server reports no connected plugin session, ask the user to open the target Penpot file in the browser and ensure its MCP connection is active.

## Penpot Organization Conventions

- Group screens by milestone page (e.g., `M1 — Identity & Workspace`, `M2 — Telemetry Ingestion`).
- Keep a dedicated `Design Tokens` page or board for shared palette, typography, spacing, and shell chrome so later milestones stay visually consistent.
- Name pages, boards, and layers using canonical `GLOSSARY.md` terms.

## Downstream Consumer Rules

### During `/to-spec`

Include a **UI Design References** note under Implementation Decisions listing the Penpot file name, milestone page name, and each finalized board's name and exact `shapeId` (plus which micro-states are intentionally deferred to component defaults).

### During `/to-tickets`

Attach the relevant Penpot page name, board name, and `shapeId` to every UI-bearing vertical ticket so implementers can start without extra discovery.

### During Frontend `/implement`

Read every referenced Penpot board through the `penpot` MCP (`execute_code` for exact tokens/layout and `export_shape` for visual layout) and implement it with the project's UI stack (`Tailwind CSS` + `shadcn/ui`). Keep visual parity on layout hierarchy, spacing rhythm, and tokens; fill unwritten micro-states consistently with existing components.
