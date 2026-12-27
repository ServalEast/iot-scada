# IoT SCADA 领域术语表

[English](./GLOSSARY.md)

本平台的核心领域词汇表。代码标识符、规格说明和 Issue 统一使用下列规范英文术语。

## 身份与空间（Identity & Access）

**User（用户）**：
可登录平台的独立个人账号，可以同时加入一个或多个 **Workspace**。
_避免使用_：Account、person、operator account

**Workspace（工作空间）**：
独立的数据与业务隔离边界（例如一座污水处理站或一个独立项目），拥有专属的 **Member**、设备、组态画布、仪表盘和告警。
_避免使用_：Tenant、organization、project、space、site

**Member（成员）**：
把一名 **User** 与一个 **Workspace** 关联起来的成员关系，用于记录该用户在该空间内的单一 **Role**。
_避免使用_：Workspace user、participant、collaborator

**Role（角色）**：
赋予 **Workspace** 内 **Member** 的固定权限级别，分为 `Owner`、`Editor`、`Viewer` 三档。每个 **Workspace** 任意时刻有且仅有一名 `Owner`（可将所有权转让给其他 **Member**）；`Editor` 负责设备、组态画布、仪表盘与告警的编辑与操作，不含空间管理权限；`Viewer` 仅具只读权限。
_避免使用_：Permission group、access tier、custom role

**Invitation（邀请）**：
由 **Workspace** 生成的带有效期分享链接，用于让 **User** 按预设 **Role**（`Editor` 或 `Viewer`）加入该空间。
_避免使用_：Invite code、join request、membership token
