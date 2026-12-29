# 项目规则（`iot-scada`）

[English](./AGENTS.md)

## 仓库目录布局

所有业务源码、包清单（`package.json`、`go.mod` 等）、依赖与构建配置统一放在 `code/` 目录下。仓库根目录仅保留 Git 配置、`.agents/`、`AGENTS.md` / `AGENTS.zh.md`、`GLOSSARY.md` / `GLOSSARY.zh.md`、`docs/` 以及被忽略的本地草稿目录 `.scratch/`。

## 中英双语文档（`en` / `zh`）

所有生成的 Markdown 文档（`docs/`、`GLOSSARY.md`、ADR、Spec、README 等）均维护为成对文件：

- **英文（主文件）**：`<name>.md`（如 `AGENTS.md`、`GLOSSARY.md`、`docs/adr/0001-xxx.md`），确保工具与 skills 能自动发现标准文件名。
- **中文（镜像文件）**：`<name>.zh.md`（如 `AGENTS.zh.md`、`GLOSSARY.zh.md`、`docs/adr/0001-xxx.zh.md`）。
- 每对文件在顶部互相链接（`[中文](./<name>.zh.md)` ↔ `[English](./<name>.md)`），修改任意一方时同步更新另一方。

## Git 与 GitHub 协作

Git 位于仓库根目录，通过 GitHub Issues 和 PR（`gh` CLI）协作。日常开发在独立分支（`feat/...`、`fix/...`、`docs/...`）进行，通过 PR 合入 `main`。Commit 采用双语 Conventional Commits：`type(scope): English summary / 中文摘要`（正文如有也保持双语）。GitHub Issue 与 PR 采用英文部分 + `---` 分隔线 + 中文部分的格式。仓库文档、注释、Issue、PR 与分支名仅陈述客观技术事实与权衡，不包含本机路径或个人环境细节。推送任何远程分支（含临时分支）、发布新的公开 Issue/PR，或执行任何破坏性 Git 操作（`push --force`、`reset --hard`、直接推送 `main`）前，必须先给出草稿或摘要并获得用户明确确认。

## 领域词汇与架构决策

维护成对的 `GLOSSARY.md` / `GLOSSARY.zh.md` 词汇表，建立中文业务术语与英文代码标识符（如 `Workspace`、`Device`、`Gateway`、`Tag`、`Widget`、`Canvas`）的一一映射；代码命名严格遵循词汇表。难以逆转的架构决策以成对的双语 ADR 记录在 `docs/adr/`。

## 密钥与安全

仅提交 `.env.example` 模板。真实 `.env*` 文件、MQTT 凭证、设备证书（`*.pem`、`*.key`）与各类 Token 严禁进入 Git 或文档。

## 技术栈与分期

优先选用成熟、广泛使用的开源组件，而非从零造轮子；运行时允许时优先 TypeScript（具体选型见 `docs/adr/0001-core-tech-stack.zh.md`）。

按里程碑推进：

- **M1**：用户与空间管理——轻量多租户 `Workspace` 与基于 `Role` 的访问控制、仓库骨架与 CI。
- **M2**：数据接入——污水处理站模拟器、经 `Gateway` 的 MQTT 接入，以及 `Telemetry` 的时序存储。
- **M3**：可视化——SCADA 组态编辑（`Canvas`、`Widget`）与类 Grafana 图表大屏。
- **M4**：告警——告警引擎，类 Prometheus 的路由与多渠道通知。
- **M5**：移动端——React Native / Expo 客户端。

## Agent skills

### Issue 追踪器

通过 `gh` CLI 使用 `ServalEast/iot-scada` 的 GitHub Issues。详见 `docs/agents/issue-tracker.zh.md`。

### Triage 分诊标签

使用默认的 5 个标准分诊标签（`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`）。详见 `docs/agents/triage-labels.zh.md`。

### 领域文档

单上下文（single-context）布局（根目录 `GLOSSARY.md` 与 `docs/adr/`）。详见 `docs/agents/domain.zh.md`。

### UI 设计

通过 `penpot` MCP 服务使用 Penpot（在 `/to-spec` 或直接前端 `/implement` 之前执行）。执行 `/to-spec`、`/to-tickets`、前端 `/implement`、`/implement-spec` 或 UI `/code-review` 前，读取 `docs/agents/ui-design.zh.md`。
