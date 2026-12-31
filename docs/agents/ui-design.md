# UI Design (Penpot)

[中文](./ui-design.zh.md)

Project-specific UI design bindings and downstream handoff rules for `iot-scada`.

## Workflow Position

```text
/grill-with-docs → UI Design (Penpot) → /to-spec → /to-tickets → /implement / /implement-spec → /code-review
                                      └─ (small single-session change) → /implement → /code-review
```

Scope each milestone's design pass to the shared app shell, design tokens, primary screens, and key dialogs. Defer routine micro-states (loading skeletons, standard validation copy, toast defaults) to UI component defaults unless non-obvious.

## Project Bindings

- **Frontend path**: `code/apps/web`
- **UI component library**: `shadcn/ui` primitives (`code/apps/web/src/components/ui/`, `modal.tsx`, semantic CSS tokens in `src/index.css`)
- **Icon library**: `lucide-react`
- **Theme / Copy**: Light & Dark (`base` / `light` / `dark` tokens), Simplified Chinese UI copy with canonical `GLOSSARY.md` identifiers
- **Dev server**: `pnpm --dir code dev` (`http://localhost:5173`)
- **Penpot file**: `新建文件 1` (File ID: `58b84795-65ba-805d-8009-297dd27cdcbb`), linked to `@shadcn/ui - Design System (Community)` and `Lucide-icons`
- **Shared AppShell**:
  - Left sidebar stacks the **Workspace** switcher (housing workspace creation and the sole global **Workspace** name outside settings rename inputs), business modules (`设备接入`, plus `组态画布` at `/canvases`, `图表大屏` at `/dashboards`, and disabled `告警通知 · M4`), and a bottom-left **User** dropdown (`成员与邀请`, `空间设置`, `个人资料`, `系统 | 浅色 | 深色`, `退出登录`).
  - Level-1 screens open directly into content; level-2/3 detail screens use hierarchy breadcrumbs in the top bar without duplicate `← 返回` links.

## UI Change Workflow

- **Visual / local layout tweaks** (spacing, typography, colors, alignment, icons, copy): update frontend code and the matching Penpot board together, verify HMR + tests/build, and commit on the active branch. Define new domain-specific canvas/chart colors in Penpot `light`/`dark` token sets first, then mirror 1:1 in `src/index.css` and `src/lib/theme-tokens.ts`.
- **Structural / functional changes** (new screens, fields, permission rules, or API changes): update the Penpot board first, record the change on the issue tracker, then implement.

## Downstream Consumer Rules

- **`/to-spec`**: Include a **UI Design References** section listing the Penpot file name, milestone page name, and each finalized board's name and exact `shapeId` (plus deferred micro-states).
- **`/to-tickets`**: Attach the relevant Penpot page name, board name, and `shapeId` to every UI-bearing vertical ticket. Pre-install core UI primitives and icons in the foundation ticket.
- **Frontend `/implement` & `/implement-spec`**:
  - Build with real `shadcn/ui` primitives, `lucide-react` icons, and semantic CSS tokens in `src/index.css`.
  - When an implementation subagent lacks browser or Penpot MCP access, the parent coordinator passes the exported board PNG paths upfront as visual references and owns the **real-browser visual verification gate** once frontend changes land on the integration branch.
- **UI `/code-review`**: Run a real-browser Light/Dark visual pass across affected core screens against `pnpm --dir code dev`, comparing rendered screenshots with the referenced Penpot boards to catch overlap, clipping, icon alignment, or contrast regressions that jsdom unit tests cannot detect. Spot-check interactive states (open dropdowns, toggled switches, embedded canvas wheel/scroll behavior, long-page sticky sidebar, and compact gauge/card labels); when `localStorage` seed layouts change, bump a `seedVersion` migration or verify in a fresh browser session so cached layouts do not mask updates.
