# 领域文档

[English](./domain.md)

各工程 skill 在探索本仓库代码时，应如何读取和使用领域文档。

本仓库采用**单上下文（single-context）**布局（根目录 `GLOSSARY.md` 与 `docs/adr/`，业务源码位于 `code/`）。

## 探索代码前先阅读

- 根目录的 **`GLOSSARY.md`**，或
- 若存在根目录 **`GLOSSARY-MAP.md`**：它会指向每个上下文各自的 `GLOSSARY.md`，阅读与当前主题相关的文档。
- **`docs/adr/`**：阅读与你即将修改的区域相关的 ADR。在多上下文仓库中，也需检查 `code/<context>/docs/adr/` 中的上下文级决策。

如果这些文件尚不存在，**静默继续即可**，不要提示缺失，也不要建议提前创建。`/domain-modeling` skill（通常经由 `/grill-with-docs` 或 `/improve-codebase-architecture` 触发）会在术语或决策真正敲定时按需创建。

## 目录结构

单上下文仓库（本仓库布局）：

```
/
├── GLOSSARY.md
├── GLOSSARY.zh.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   ├── 0001-event-sourced-orders.zh.md
│   ├── 0002-postgres-for-write-model.md
│   └── 0002-postgres-for-write-model.zh.md
└── code/
```

多上下文仓库（根目录存在 `GLOSSARY-MAP.md` 时）：

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← 系统级决策
└── code/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← 上下文级决策
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

## 遵循词汇表命名

在输出中提到领域概念（Issue 标题、重构建议、假设、测试名等）时，严格使用 `GLOSSARY.md` 中定义的术语，不要漂移到词汇表已避免的同义词。

如果你需要的概念不在词汇表中，这通常是一个信号：要么你在引入项目并不使用的表达（需要重新考虑），要么确实存在术语缺口（记录下来交给 `/domain-modeling`）。

## 显式标出 ADR 冲突

如果你的方案与现有 ADR 相悖，必须显式指出，而不要静默覆盖：

> _与 ADR-0007（event-sourced orders）冲突，但值得重新讨论的原因是……_
