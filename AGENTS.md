# Project Rules (`iot-scada`)

[中文](./AGENTS.zh.md)

## Repository Layout

Keep all application source code, package manifests (`package.json`, `go.mod`, etc.), dependencies, and build configs inside `code/`. Keep the repository root reserved for Git config, `.agents/`, `AGENTS.md` / `AGENTS.zh.md`, `GLOSSARY.md` / `GLOSSARY.zh.md`, `docs/`, and gitignored `.scratch/`.

## Bilingual Documentation (`en` / `zh`)

Maintain every generated Markdown document (`docs/`, `GLOSSARY.md`, ADRs, specs, READMEs) as a paired set:

- **English (canonical)**: `<name>.md` (e.g., `AGENTS.md`, `GLOSSARY.md`, `docs/adr/0001-xxx.md`), so tools and skills discover standard filenames automatically.
- **Chinese (mirror)**: `<name>.zh.md` (e.g., `AGENTS.zh.md`, `GLOSSARY.zh.md`, `docs/adr/0001-xxx.zh.md`).
- Link each pair at the top (`[中文](./<name>.zh.md)` ↔ `[English](./<name>.md)`) and update both together whenever either changes.

## Git & GitHub Collaboration

Git lives at the repository root and collaborates through GitHub Issues and PRs (`gh` CLI). Develop on topic branches (`feat/...`, `fix/...`, `docs/...`) and merge into `main` via PR. Format commits as bilingual Conventional Commits: `type(scope): English summary / 中文摘要` (with bilingual body when present). Format GitHub Issues and PRs with an English section followed by `---` and a Chinese section. Confirm explicitly with the user before any destructive Git action (`push --force`, `reset --hard`, or pushing directly to `main`).

## Domain Vocabulary & Decisions

Maintain paired `GLOSSARY.md` / `GLOSSARY.zh.md` files mapping Chinese business terms to exact English code identifiers (`Workspace`, `Device`, `Gateway`, `Tag`, `Widget`, `Canvas`, etc.); follow those exact identifiers in code. Record hard-to-reverse architectural decisions as paired ADRs under `docs/adr/`.

## Secrets & Security

Commit only `.env.example` templates. Keep real `.env*` files, MQTT credentials, device certificates (`*.pem`, `*.key`), and tokens out of Git and documentation.

## Agent skills

### Issue tracker

GitHub Issues on `ServalEast/iot-scada` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at repo root). See `docs/agents/domain.md`.

### UI design

Penpot via the `penpot` MCP server (`/design-penpot` runs before `/to-spec`). Consult `docs/agents/ui-design.md` before `/to-spec`, `/to-tickets`, frontend `/implement`, or UI `/code-review`.
