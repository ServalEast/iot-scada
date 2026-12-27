# Issue 追踪器：GitHub

[English](./issue-tracker.md)

本仓库的 Issue 与规格说明（spec）统一存放在 `ServalEast/iot-scada` 的 GitHub Issues 中，所有操作均通过 `gh` CLI 完成。

## 操作约定

- **创建 Issue**：`gh issue create --title "..." --body "..."`；多行正文使用 heredoc。
- **读取 Issue**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列出 Issue**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，并按需添加 `--label` 与 `--state` 过滤。
- **关联父子 Issue（sub-issue）**：创建时使用 `gh issue create --parent <parent> ...`，或事后执行 `gh issue edit <parent> --add-sub-issue <child>`（需 `gh` 2.94+）。旧版 `gh` 使用：`gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（数据库 ID，见下方**阻塞关系**）。若未启用 sub-issues，则在子 Issue 正文顶部写 `Part of #<parent>`。
- **阻塞关系（Blocking）**：使用 GitHub **原生 issue 依赖**作为规范的 UI 可见表示。通过 `gh issue create --blocked-by <n>,<n> ...` 或 `gh issue edit <child> --add-blocked-by <blocker>` 添加依赖边（需 `gh` 2.94+）。旧版 `gh` 使用：`gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 为阻塞项的数字 **database id**（通过 `gh api repos/<owner>/<repo>/issues/<n> --jq .id` 获取，_不是_ `#number` 或 `node_id`）。若依赖功能不可用，则退回在子 Issue 正文顶部写 `Blocked by: #<n>, #<n>`。所有阻塞项关闭后，该票即为可开始状态。
- **统计未关闭阻塞项**：`gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by`（仅统计 open 状态的阻塞项；0 表示可开始）。`gh issue view <n> --json blockedBy` 也会包含已关闭项，需过滤：`--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **评论 Issue**：`gh issue comment <number> --body "..."`。
- **添加 / 移除标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`。
- **关闭 Issue**：先用 `gh issue comment <number> --body "..."` 发表说明，再执行 `gh issue close <number>`。对于已关闭的 Issue，`gh issue close --comment` 会丢弃评论且仍返回 0。

仓库从 `git remote -v` 自动推断；在克隆目录内执行 `gh` 会自动识别。

仅在用户自己的仓库中创建 Issue，绝不要提交到 `mattpocock/skills`。在 fork 仓库中，`gh` 可能默认指向 upstream 上游仓库；因此在会话中首次执行 `gh issue create` 前，先用 `gh repo view --json nameWithOwner` 检查目标仓库，若不是用户自己的仓库，先与用户确认。

## 将 Pull Request 作为分诊入口

**PRs as a request surface: no.**（如果本仓库将外部 PR 视为功能请求，可改为 `yes`；`/triage` 会读取此标志。）

设为 `yes` 时，PR 会使用与 Issue 相同的标签与状态，并通过对应的 `gh pr` 命令操作：

- **读取 PR**：先执行 `gh pr view <number>`，再执行 `gh pr view <number> --comments`（非 TTY 下 `--comments` 只输出评论而不含正文），并用 `gh pr diff <number>` 查看 diff。
- **列出待分诊的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的 Issue 与 PR 共用同一套编号空间，裸编号 `#42` 可能是其中任意一种：先用 `gh pr view 42` 解析，失败则回退到 `gh issue view 42`。

## 当 skill 提到“发布到 issue tracker”时

创建一个 GitHub Issue。

## 当 skill 提到“获取相关 ticket”时

按上方**读取 Issue**的方式读取。

## Wayfinding 操作约定

供 `/wayfinder` 使用。**地图（map）**是一个单独的 Issue，**子票（child ticket）**挂在其下作为 ticket。

- **地图（Map）**：带 `wayfinder:map` 标签的单个 Issue，正文包含 Notes / Decisions-so-far / Fog。`gh issue create --label wayfinder:map`。
- **子票（Child ticket）**：作为 GitHub sub-issue 关联到地图（见上方**关联父子 Issue**）。若未启用 sub-issues，将子票加入地图正文的任务列表，并在子票正文顶部写 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。认领后指派给负责开发的成员。
- **阻塞关系**：见上方约定中的**阻塞关系（Blocking）**。
- **前沿查询（Frontier query）**：按地图顺序列出地图下未关闭、未指派且无未关闭阻塞项的 sub-issues，取第一个。`gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`。若未启用 sub-issues，则从地图任务列表读取子票，并剔除已指派或 `Blocked by` 行中仍有未关闭 Issue 的项。
- **认领（Claim）**：`gh issue edit <n> --add-assignee @me`，作为会话的第一次写操作。
- **解决（Resolve）**：先执行 `gh issue comment <n> --body "<answer>"`，再执行 `gh issue close <n>`，最后在地图的 `## Decisions so far` 标题下添加一条上下文指针（摘要 + 链接）。
