# IoT SCADA 领域术语表

[English](./GLOSSARY.md)

本平台的核心领域词汇表。代码标识符、规格说明和 Issue 统一使用下列规范英文术语。

## 身份与空间（Identity & Access）

**User（用户）**：
可登录平台的独立个人账号，可以同时加入一个或多个 **Workspace**。
_避免使用_：Account、person、operator account

**Workspace（工作空间）**：
独立的数据与业务隔离边界（例如一座污水处理站或一个独立项目），拥有专属的 **Member**、**Gateway**、**Device**、组态画布、仪表盘和告警。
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

## 设备与遥测（Telemetry & Devices）

**Gateway（网关）**：
归属于 **Workspace** 的联网边缘采集节点，持有平台接入凭证并反映在线状态，用于将一台或多台现场 **Device** 桥接到平台。
_避免使用_：DTU、边缘盒子、采集器、Broker 客户端、Hub

**Device（设备）**：
归属于某台 **Gateway** 的逻辑工业设备或工艺单元，用于按业务组织一组相关的 **Tag**。
_避免使用_：Machine、asset、equipment、controller、sub-device、子设备

**Tag（点位）**：
归属于某台 **Device** 的单个具名、带类型的数据点，既可以是只读采集量，也可以是可写的控制设定值或开关。
_避免使用_：Point、metric、signal、sensor、variable、attribute、指标

**Telemetry（遥测数据）**：
经由 **Gateway** 随时间持续上报的带时间戳 **Tag** 数值序列。
_避免使用_：Reading、log、sample、event、time-series record、读数日志

**Command（控制指令）**：
由 **Member** 发起、经 **Gateway** 发往 **Device** 上可写 **Tag** 的可追踪写入请求，记录执行状态与回执结果。
_避免使用_：Action、RPC、control signal、job、write request、下发任务

## 可视化（Visualization）

**Canvas（组态画布）**：
归属于 **Workspace** 的自由二维/2.5D 工业工艺图，既可独立打开与编辑，也可作为 **Panel** 内嵌到任意 **Dashboard** 中。
_避免使用_：Screen、scene、diagram、view、page、页面

**Widget（组态元件）**：
放置在 **Canvas** 上的单个可视化或交互图元（例如水池、水泵、风扇、阀门、管件、数值读数牌或导入的 SVG 符号），可与 **Tag** 绑定。
_避免使用_：Node、shape、component、block、element、节点

**Dashboard（图表大屏）**：
归属于 **Workspace** 的响应式栅格监控看板，用于组合各类 **Panel**（含内嵌 **Canvas** 与时序图表）。
_避免使用_：Board、screen、report、overview、报表

**Panel（图表面板）**：
放置在 **Dashboard** 栅格中的单个可缩放监控单元，用于展示一种可视化内容（例如内嵌 **Canvas**、时序折线图、指标卡、仪表盘或点位状态表）。
_避免使用_：Card、widget、chart box、tile、卡片
