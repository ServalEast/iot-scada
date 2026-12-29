# 0002. Eclipse Mosquitto MQTT Broker、Dynamic Security 与直连 MQTT 模拟器

[English](./0002-mosquitto-mqtt-ingestion.md)

现场 **Gateway** 通过 MQTT 连接独立的 **Eclipse Mosquitto 2.x** Broker（`EPL-2.0 OR EDL-1.0`），使用 Mosquitto 内置的 **Dynamic Security Plugin** 管理每台 **Gateway** 的独立凭证与 `iot/v1/{workspaceId}/{gatewayId}/...` Topic 隔离。Hono API 后端通过 `$CONTROL/dynamic-security/v1` 同步 **Gateway** 凭证与 ACL 角色，在启动时以 PostgreSQL 为真相源执行幂等对账，并订阅 Broker 完成 **Tag** 白名单校验、**Telemetry** 落库、**Gateway** 在线/离线状态跟踪（基于遗嘱消息 LWT）以及 **Command** 下发与回执处理。本地开发与演示采用直接发送平台标准 MQTT JSON 的轻量 TypeScript 污水处理站软件模拟器，不强绑虚拟 PLC 或第三方边缘采集网关容器，同时通过公开的标准 MQTT 契约天然兼容外部 DTU、Node-RED 或工业网关接入。

## 备选方案对比

- **EMQX 5.9+ / 6.0（BSL 1.1）+ PostgreSQL 直连鉴权**：自带 Web Dashboard 与原生 SQL 鉴权/授权，但合并发行版改为 BSL 1.1（多节点集群需商业授权，存在托管/嵌入商用限制），而最后的纯 Apache 2.0 版本（`5.8`）已于 2026-02-28 EOL。
- **Mosquitto + `mosquitto-go-auth`**：同样可直连 PostgreSQL 做鉴权/授权，但需自行构建和维护第三方插件镜像；内置 Dynamic Security Plugin 已足以满足每 **Gateway** 隔离与动态管理需求。
- **进程内 Node.js Broker（Aedes）**：省去独立容器，但将 Broker 稳定性与 API 进程强耦合，失去真实的 Broker 隔离边界。
- **虚拟 Modbus TCP PLC + 外部边缘网关（EMQX Neuron / Node-RED）**：能演示现场总线轮询，但增加了容器编排、寄存器地址映射及版本/许可复杂度（Neuron 开源版与 NeuronEX 文档混杂及点数限制歧义），对验证物联网与组态平台核心能力并非必需；后续外部 Modbus 网关仍可通过标准 MQTT JSON 契约直接接入。
- **Sparkplug B（Protobuf）**：提供标准化的上下线生命周期和紧凑二进制载荷，但显著提高调试门槛，并降低对常见 JSON 设备与软件客户端的兼容性。

## 影响与权衡

- Eclipse Mosquitto 不自带 Web 控制台，**Gateway** 的状态、凭证与 ACL 生命周期统一通过平台自身的 API 与前端界面管理。
- Dynamic Security 将客户端与角色持久化在 `/mosquitto/data/dynamic-security.json`，因此以 PostgreSQL 作为唯一真相源，后端在启动/重连时通过 `$CONTROL/dynamic-security/v1` 批量命令执行幂等对账，以应对卷重置或状态漂移。
- **Gateway** 的 MQTT 明文密码仅在创建或轮换时展示一次，之后不可再查回（本地确定性演示 seed 凭证除外）。
- 由于 Dynamic Security 默认将 `publishClientReceive` 设为 `true`，初始化时必须显式调用 `setDefaultACLAccess` 将 `publishClientSend`、`publishClientReceive`、`subscribe` 均设为 `false`，确保严格的双向 **Workspace**/**Gateway** 隔离。
- 镜像体积大幅精简（Alpine 压缩镜像约 3–13 MB），本地开发与 CI 仅需 PostgreSQL/TimescaleDB 与 Mosquitto（实时演示时按需启动轻量模拟器进程）。
