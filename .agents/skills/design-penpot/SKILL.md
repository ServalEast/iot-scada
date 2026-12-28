---
name: design-penpot
description: "Draft and finalize milestone UI designs in Penpot between /grill-with-docs and /to-spec."
disable-model-invocation: true
---

# Design in Penpot

Create and verify the milestone's core UI boards in Penpot so `/to-spec`, `/to-tickets`, and `/implement` build against concrete, approved layouts.

## Process

1. **Load project context & audit UI libraries**: Read `GLOSSARY.md` (if present), relevant ADRs under `docs/adr/`, `docs/agents/ui-design.md`, and inspect the frontend's actual UI component and icon libraries plus versions (`code/apps/web/package.json`, `components.json`).
2. **Connect Penpot & sync shared libraries**: Call `high_level_overview` (if not already read this session), then inspect the active Penpot file via `execute_code` to list existing pages, boards, design tokens, and `penpot.library.connected`. If no active Penpot browser session is connected, reconnect the MCP plugin in the browser tab when browser control is available; otherwise pause and ask the user to open the file and connect MCP. Ensure matching Shared Libraries are imported and linked into the active file (verified via `penpot.library.connected` showing non-zero components); if no official or community `.penpot` library exists for a dependency in use, create a reusable component library page/file in Penpot first before drawing screens.
3. **Agree on the board plan**: Propose the milestone's design scope (shared shell/tokens + primary screens + key dialogs, excluding trivial micro-states) and get user confirmation before drawing.
4. **Design and visually verify**: Build or update the agreed boards in Penpot using `execute_code`, reusing shared UI/icon libraries (`shadcn/ui`, `Lucide`) rather than raw rectangles or Unicode glyph icons, and following `GLOSSARY.md` terms and `docs/agents/ui-design.md`. Re-read mutated nodes to confirm persistence and coordinates, export every created or modified board with `export_shape` (`format: "png"`), inspect the rendered PNGs for overlap, clipping, alignment, and contrast defects, and fix any issues before showing the user.
5. **Review and hand off**: Present the rendered visual summary and a handoff table containing:
   - Penpot file name and milestone page name
   - Every finalized board's name, exact `shapeId`, and covered flows
   - Micro-states intentionally deferred to UI component defaults

## Completion Criteria

Done when every agreed core screen and key dialog for the milestone exists as a visually verified board in Penpot, every board's exact `shapeId` is captured in the handoff table, and the user approves the designs for `/to-spec`.
