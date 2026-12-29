# M2 数据接入集成调研：Mosquitto、Broker 选型与 TimescaleDB

[English](./m2-ingestion-integration.md)

## 1. 概述与范围

本文档汇总支撑 [ADR-0002](../adr/0002-mosquitto-mqtt-ingestion.zh.md) 与 [ADR-0003](../adr/0003-timescaledb-telemetry-storage.zh.md) 的一手官方调研结论，用于推进 M2 数据建模、Penpot 界面设计与 Spec 编写：

1. **Eclipse Mosquitto 2.x 与 Dynamic Security Plugin**（Docker 镜像、`mosquitto.conf`、无手工初始化、`$CONTROL/dynamic-security/v1` JSON 契约、ACL 语义、踢线行为与幂等对账）。
2. **Broker 与边缘网关选型依据**（汇总此前对 EMQX 5.x/6.0 与 `emqx/neuron` 的一手调研发现）。
3. **TimescaleDB + Drizzle ORM 迁移模式**（对齐仓库现有依赖 `drizzle-orm@0.45.4`、`drizzle-kit@0.31.11`、`pg@8.23.1` 与 PostgreSQL 16）。

> **核验说明**：所有结论均来自官方文档、官方 GitHub 仓库、Docker Hub 页面及本地已安装 `node_modules` 源码（`drizzle-orm@0.45.4`、`drizzle-kit@0.31.11`）。需在拉取目标镜像后实测复核的细节（精确最新 patch 标签号、错误字符串拼写与嵌套响应键名）均已明确标注。

---

## 2. Eclipse Mosquitto 2.x 与 Dynamic Security Plugin

### 2.1 官方 Docker 镜像（`eclipse-mosquitto`）

- **许可证**：双许可 **`EPL-2.0 OR EDL-1.0`**（等价于 `EPL-2.0 OR BSD-3-Clause`）。
- **稳定版本线**：
  - `2.1.x`（当前 `2` / `latest` 指向的稳定线；如 `2.1.0` 2026-01、`2.1.3`/`2.1.4` 2026-11——`2.1.4` 修复了 `2.1.3` 的遗留 `sha512` 回归）。
  - `2.0.x`（维护线；如 `2.0.22`、`2.0.23` 2026-11，另提供支持 TLS-PSK 的 `-openssl` 变体）。
- **基础系统与体积**：标准标签默认基于 Alpine Linux（压缩下载体积约 3–13 MB，随架构与变体而异）。
- **默认用户、目录与权限陷阱**：
  - 默认用户/组为 `mosquitto`（`UID:GID 1883:1883`），暴露端口 `1883`。
  - 默认路径：`/mosquitto/config/mosquitto.conf`、`/mosquitto/data`、`/mosquitto/log`。
  - **关键陷阱**：官方 `docker-entrypoint.sh` 以 root 启动时**只会**对 `/mosquitto/data` 执行 `chown -R ${PUID}:${PGID}`，不会修正 `/mosquitto/config` 与 `/mosquitto/log` 属主。务必将 `dynamic-security.json` 放在 **`/mosquitto/data/dynamic-security.json`**，避免 `$CONTROL` 动态写入失败。
- **内置组件已核实**：官方 Alpine 镜像默认内置 **`/usr/lib/mosquitto_dynamic_security.so`** 和 **`/usr/bin/mosquitto_ctrl`**。

### 2.2 `mosquitto.conf` 配置

自 Mosquitto 2.0 起，未指定绑定地址时默认只监听 loopback；容器内务必显式绑定 `0.0.0.0`。

**Mosquitto 2.1.x（推荐，避免使用已弃用的 `per_listener_settings`）**：

```conf
plugin_load dynsec /usr/lib/mosquitto_dynamic_security.so
plugin_opt_config_file /mosquitto/data/dynamic-security.json

listener 1883 0.0.0.0
plugin_use dynsec
allow_anonymous false

persistence true
persistence_location /mosquitto/data/

log_dest stdout
```

*(若使用 `2.0.x`，需改为 `per_listener_settings false` 并将 `plugin /usr/lib/mosquitto_dynamic_security.so` 写在 `listener 1883 0.0.0.0` 之前。注意 `2.1.0` 已弃用 `per_listener_settings`、`acl_file`、`password_file`，并将默认 `max_packet_size` 从 256 MB 调整为 `2000000` 字节。)*

### 2.3 首次启动无手工初始化

- **Mosquitto 2.1.x 原生自动初始化（`2.0.x` 不支持）**：
  - 当 `/mosquitto/data/dynamic-security.json` 不存在时，插件会自动生成初始文件，并可通过环境变量 **`MOSQUITTO_DYNSEC_PASSWORD`** 或配置文件 **`plugin_opt_password_init_file <path>`** 指定初始 `admin` 密码（两者皆无时会随机生成并写入 `dynamic-security.json.pw`）。
- **通用幂等 entrypoint 脚本（兼容 `2.0.x` 与 `2.1.x`）**：

```sh
#!/bin/ash
set -e

PUID="${PUID:-mosquitto}"
PGID="${PGID:-mosquitto}"
DYNSEC_FILE="/mosquitto/data/dynamic-security.json"
ADMIN_USER="${MOSQUITTO_DYNSEC_ADMIN_USER:-admin}"

mkdir -p /mosquitto/data /mosquitto/log

if [ ! -f "$DYNSEC_FILE" ]; then
  if [ -z "${MOSQUITTO_DYNSEC_PASSWORD:-}" ]; then
    echo "ERROR: MOSQUITTO_DYNSEC_PASSWORD must be set on first boot" >&2
    exit 1
  fi
  /usr/bin/mosquitto_ctrl dynsec init "$DYNSEC_FILE" "$ADMIN_USER" "$MOSQUITTO_DYNSEC_PASSWORD"
  chmod 600 "$DYNSEC_FILE"
fi

if [ "$(id -u)" = "0" ]; then
  chown -R "${PUID}:${PGID}" /mosquitto/data /mosquitto/log
fi

exec "$@"
```

*(只在文件不存在时执行初始化，防止容器重启覆盖已有凭证；因 stdin 管道传密在 Alpine termios 下的行为未经源码确认，建议使用上述环境变量或 `2.1.x` 原生方式。)*

### 2.4 `$CONTROL/dynamic-security/v1` JSON 契约

- **请求主题**：`$CONTROL/dynamic-security/v1`
- **响应主题**：`$CONTROL/dynamic-security/v1/response`
- **信封结构**：请求为 `{ "commands": [ { "command": "...", "correlationData": "..." } ] }`；响应为 `{ "responses": [ { "command": "...", "data"?: {...}, "error"?: "...", "correlationData"?: "..." } ] }`（`correlationData` 仅在请求传入时回显；`error` 仅失败时出现）。

| 命令 | 必填字段 | 常用可选字段 |
| --- | --- | --- |
| `createClient` | `username`、`password` | `clientid`、`textname`、`textdescription`、`groups`、`roles`（`[{ "rolename", "priority"? }]`） |
| `modifyClient` | `username` | `clientid`、`password`、`textname`、`textdescription`、`groups`、`roles` |
| `setClientPassword` | `username`、`password` | `correlationData` |
| `deleteClient` | `username` | `correlationData` |
| `disableClient` | `username` | `correlationData` |
| `enableClient` | `username` | `correlationData` |
| `createRole` | `rolename` | `textname`、`textdescription`、`acls`（`[{ "acltype", "topic", "priority", "allow" }]`） |
| `addRoleACL` | `rolename`、`acltype`、`topic`、`allow`（`boolean`） | `priority`（默认 `-1`，最大 `100000`） |
| `deleteRole` | `rolename` | `correlationData` |
| `addClientRole` | `username`、`rolename` | `priority`（默认 `-1`） |
| `listClients` | 无 | `verbose`、`count`（`-1` 全部）、`offset` |
| `listRoles` | 无 | `verbose`、`count`（`-1` 全部）、`offset` |

### 2.5 `acltype` 取值、Topic 隔离与默认访问策略

全部 6 个 `acltype` 取值：
1. `publishClientSend`：客户端向主题发布消息（支持通配符与 `%u` / `%c`）。
2. `publishClientReceive`：Broker 向客户端投递主题消息（支持通配符与 `%u` / `%c`）。
3. `subscribeLiteral`：对订阅过滤器做字面精确比较（不展开 `+` / `#`）。
4. `subscribePattern`：按 MQTT 通配符模式（`+`、`#`）匹配订阅，支持 `%u` / `%c`。
5. `unsubscribeLiteral`：字面匹配取消订阅过滤器。
6. `unsubscribePattern`：通配符匹配取消订阅请求，支持 `%u` / `%c`。

`priority` 按 **数值从高到低** 求值（默认 `-1`，最大 `100000`）。

**默认 ACL 安全陷阱（`setDefaultACLAccess`）**：未匹配任何规则时，Mosquitto 默认 `publishClientSend = false`、`subscribe = false`，但 **`publishClientReceive = true`** 且 `unsubscribe = true`。为实现严格双向多租户隔离，初始化后必须显式关闭默认 `publishClientReceive`：

```json
{
  "commands": [
    {
      "command": "setDefaultACLAccess",
      "acls": [
        { "acltype": "publishClientSend", "allow": false },
        { "acltype": "publishClientReceive", "allow": false },
        { "acltype": "subscribe", "allow": false },
        { "acltype": "unsubscribe", "allow": true }
      ]
    }
  ]
}
```

**单台 `Gateway` 角色 ACL 示例**（`workspace = ws1`、`gateway = g1`）：

```json
{
  "commands": [
    {
      "command": "createRole",
      "rolename": "role-gw-ws1-g1",
      "acls": [
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/telemetry", "priority": 1, "allow": true },
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/status",    "priority": 1, "allow": true },
        { "acltype": "subscribeLiteral",     "topic": "iot/v1/ws1/g1/cmd",       "priority": 1, "allow": true },
        { "acltype": "publishClientReceive", "topic": "iot/v1/ws1/g1/cmd",       "priority": 1, "allow": true },
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/cmd/ack",   "priority": 1, "allow": true }
      ]
    }
  ]
}
```

### 2.6 客户端踢线行为与启动对账

- **`disableClient` / `deleteClient` / `setClientPassword` / 修改 ACL**：都会主动断开匹配的已连接客户端（ACL 变更使用 MQTT 5 Reason Code `152` `Administrative action`）。
- **2.1.0 关键修复（Issue #2474）**：早期 `2.0.x` 在命令处理函数内同步踢线，可能导致 QoS 1 `PUBACK` 尚未送达就断连；`2.1.0` 已改为延迟至下一网络循环执行踢线。
- **幂等对账模式**：
  1. 后端启动或重连 Broker 时订阅 `$CONTROL/dynamic-security/v1/response`，并用 `correlationData` 关联响应。
  2. 先拉取 `listRoles` / `listClients`（`count: -1`），与 PostgreSQL `gateway` 记录对比差集，并将缺失/漂移变更**合并到一个 `commands` 数组批量下发**（Dynamic Security 每次变更会同步重写整个 JSON 文件，批量提交可避免频繁刷盘）。
  3. 重复创建会返回错误（如 `"Client already exists"` / `"Role already exists"`），不会覆盖已有条目。

**待目标镜像实测复核**：精确最新 `2.1.x` 标签与解压体积；`listClients` / `listRoles` 的 `data` 对象完整键名（含 `2.1.0` 新增连接状态字段）；重复创建与异常的精确 `error` 字符串；`modifyClient` 局部更新语义；以及同 `username` 多连接并发时的踢线行为。

---

## 3. Broker 与边缘网关选型依据（为何 ADR-0002 转向 Mosquitto）

前期针对 **EMQX** 与 **`emqx/neuron`** 的一手调研结论解释了本次架构收口原因：

- **EMQX Broker（`emqx/emqx`）**：
  - 官方旧库 `library/emqx` 自 `5.9.0` 起弃用，统一迁移至 `emqx/emqx`。
  - 最后的纯 Apache 2.0 版本 **EMQX 5.8 已于 2026-02-28 EOL**。
  - **EMQX 5.9+ / 6.0+** 合并为 **BSL 1.1** 发行版（单节点免费使用但限制 SaaS/嵌入商用，多节点集群需商业授权，4 年后转 Apache 2.0）。
  - `6.0` 将 `authorization.no_match` 默认值改为 `deny`，并改为在断连瞬间校验 LWT 权限。
  - PostgreSQL 直连模式下，AuthN 用 `backend = postgresql`，AuthZ 用 `type = postgresql`；Topic 占位符无法自动拆出 `{workspaceId}`/`{gatewayId}`，需额外维护 `mqtt_acl` 表或 SQL `VIEW`。
- **开源 `emqx/neuron`**：
  - EMQ 将商业版 **NeuronEX** 统一更名为 **EMQX Neuron**（端口 `8085`，代理 `/api/neuron` → `127.0.0.1:7000/api/v2`），而开源 `emqx/neuron` 2.x 默认端口为 `7000`、API 前缀 `/api/v2/*`。
  - 虽然 `plugins/modbus` 与 `plugins/mqtt` 为 LGPLv3 开源插件，但官方文档混杂了 **30 tags**（v2.4.4+ 嵌入式试用）和 **100 tags**（整合版永久免费额度）限制表述，批量写入 `tags[]` 键名也存在 `"tag"` / `"name"` 差异。
  - 对于物联网与组态平台演示，额外维护虚拟 Modbus PLC 与第三方采集网关容器会引入不必要的编排与版本漂移成本；外部网关只需遵循平台标准 MQTT JSON 契约即可随时接入。

---

## 4. TimescaleDB + Drizzle ORM 迁移模式

### 4.1 镜像选型与 Docker Volume 兼容性

| 维度 | `postgres:16-alpine`（当前） | `timescale/timescaledb:latest-pg16` | `timescale/timescaledb:2.x.x-pg16`（推荐） | `timescale/timescaledb-ha:pg16` |
| --- | --- | --- | --- | --- |
| **基础系统** | Alpine | Alpine | Alpine | Ubuntu |
| **压缩体积（参考）** | ~110–119 MB | ~629 MB | 同 `latest-pg16` | ~823–872 MB |
| **架构支持** | `amd64`、`arm64` | `amd64`、`arm64` | `amd64`、`arm64` | `amd64`、`arm64` |
| **`PGDATA`** | `/var/lib/postgresql/data` | `/var/lib/postgresql/data` | `/var/lib/postgresql/data` | `/home/postgres/pgdata/data`（UID `1000`） |
| **附加组件** | 标准 PG16 | PG16 + `timescaledb` + `timescaledb-tune` | 同 `latest-pg16` | 额外含 Toolkit、PostGIS、Patroni、pgBackRest |
| **许可证** | PostgreSQL | Apache-2.0 核心 + **TSL**（压缩、连续聚合、自动保留策略） | 同左 | 同左 |

- **镜像建议**：锁定具体 `timescale/timescaledb:2.x.x-pg16` 标签（避免 `latest-pg16` 导致本地/CI 无预警升级次版本；不选 `timescaledb-ha:pg16` 以免与现有 `/var/lib/postgresql/data` 和 UID 冲突且体积过大）。
- **M3 许可提示**：hypertable 属 Apache-2.0 核心；M3 计划中的压缩（columnstore）、连续聚合、自动保留策略属 Timescale License（TSL，允许自托管内部使用，禁止对外提供托管 DBaaS）。
- **已有 Docker volume 注意事项**：镜像初始化脚本（`000_install_timescaledb.sh`、`001_timescaledb_tune.sh`）**仅在空卷首次初始化时运行**。保留旧卷切换时若缺少 `shared_preload_libraries = 'timescaledb'`，执行 `CREATE EXTENSION timescaledb` 会直接报错。
  - **推荐（本地开发 / CI）**：重建卷（`docker compose down -v && docker compose up -d`），设置 `TIMESCALEDB_TELEMETRY: 'off'`，然后重跑迁移与 seed。
  - **如需保留旧卷**：在 `code/docker-compose.yml` 的 `db` 服务增加 `command: ['postgres', '-c', 'shared_preload_libraries=timescaledb', '-c', 'timescaledb.telemetry_level=off']`，重启后再执行扩展创建迁移。

### 4.2 Hypertable 约束（`create_hypertable`）

- **推荐写法（v2.13+）**：使用 `by_range('ts', INTERVAL '7 days')`（默认 chunk 周期为 7 天，可按吞吐调整）、`create_default_indexes => FALSE` 与 `if_not_exists => TRUE`。仅在非空表转换时传 `migrate_data => TRUE`。
- **主键 / 唯一索引硬约束**：hypertable 上任何 `PRIMARY KEY` 或 `UNIQUE` 约束/索引都**必须包含所有分区列**（至少包含 `NOT NULL` 的时间列 `ts`）。单列 `id PRIMARY KEY` 会报错：
  `ERROR: cannot create a unique index without the column "ts" (used in partitioning)`
- **外键支持**：
  - **Hypertable → 普通表**（如 `telemetry.tag_id → tag.id`、`telemetry.workspace_id → workspace.id`）：**支持**（外键会复制到各 chunk）。*M3 风险提示：执行 `drop_chunks` / 保留策略时会对父表加 `ACCESS EXCLUSIVE` 锁。*
  - **普通表 → hypertable**：新版虽支持，但易阻碍 `drop_chunks`，建议避免。
  - **Hypertable → hypertable**：**不支持**。

### 4.3 Drizzle ORM（`0.45.4`）+ Drizzle Kit（`0.31.11`）工作流

已直接对照仓库本地 `code/apps/api/node_modules` 源码核验：

1. 在 `code/apps/api/src/db/schema.ts` 用标准 `pgTable` 定义 `telemetry`，使用 `primaryKey({ columns: [...] })` 对象写法（多参数写法在 `0.45.4` 已弃用）和显式 `.desc()` 索引。
2. 执行 `pnpm --filter @iot-scada/api db:generate` 生成常规建表迁移。
3. 执行 `pnpm --filter @iot-scada/api exec drizzle-kit generate --custom --name=timescaledb-telemetry-hypertable`（已在 `drizzle-kit@0.31.11` 源码验证支持），写入：

```sql
CREATE EXTENSION IF NOT EXISTS timescaledb;
--> statement-breakpoint
SELECT create_hypertable(
  relation => 'telemetry',
  dimension => by_range('ts', INTERVAL '7 days'),
  create_default_indexes => FALSE,
  if_not_exists => TRUE
);
```

4. 执行 `pnpm --filter @iot-scada/api db:migrate`。
   - **事务限制**：`drizzle-orm@0.45.4` 的 `node-postgres` migrator 将所有待执行迁移包在单个 `session.transaction(...)` 中。`CREATE EXTENSION` 与 `create_hypertable` 均支持事务内执行；**禁止**在迁移文件中使用 `CREATE INDEX CONCURRENTLY`。

### 4.4 漂移规避与 M2 索引建议

已核对本地 `drizzle-kit@0.31.11`（`index.d.ts`、`bin.cjs`）：

- **`extensionsFilters` 不支持 `'timescaledb'`**：当前类型定义为 `'postgis'[]`，填入 `'timescaledb'` 会直接报错且无效。
- **内部 schema 默认隔离**：`schemaFilter` 默认值为 `['public']`，`_timescaledb_internal`、`_timescaledb_catalog`、`_timescaledb_config`、`_timescaledb_cache`、`_timescaledb_functions` 默认不会被扫到，保持默认即可。
- **坚持 `generate` + `migrate`，避免 `drizzle-kit push`**：`generate` 基于 `drizzle/meta/*_snapshot.json` 离线 diff，不受运行时 chunk 影响；配合 `create_default_indexes => FALSE` 可避免 TimescaleDB 自动生成未纳管的 `telemetry_ts_idx (ts DESC)` 导致 `push` 误报删除。
- **M2 推荐索引**：
  - 复合主键 `(tag_id, ts)`（兼顾幂等 `ON CONFLICT (tag_id, ts)` 与单点位反向扫描）。
  - 显式 `(tag_id, ts DESC)`（适配 `DISTINCT ON (tag_id) ... ORDER BY tag_id, ts DESC` 及未来 M3 压缩 `segmentby = 'tag_id', orderby = 'ts DESC'`）。
  - 显式 `(workspace_id, ts DESC)`（适配多租户时间范围查询）。
  - 仅在存在无租户/点位过滤的全局时间查询时才显式添加 `(ts DESC)`。

---

## 5. 对 M2 设计的关键影响

1. **Broker 与容器编排（`code/docker-compose.yml`）**：
   - 仅需两个基础设施容器：`db`（`timescale/timescaledb:<2.x.x>-pg16`，设 `TIMESCALEDB_TELEMETRY=off`）和 `mqtt`（`eclipse-mosquitto:<2.1.x>-alpine`）。
   - `dynamic-security.json` 必须置于 `/mosquitto/data/`（而非 `/mosquitto/config/`）；`2.1.x` 使用 `plugin_load`/`plugin_use` 与 `MOSQUITTO_DYNSEC_PASSWORD`（或兼容脚本）完成无交互初始化。
   - 初始化时显式执行 `setDefaultACLAccess` 关闭 `publishClientReceive`，实现严格的双向租户隔离。
2. **数据库与凭证对账**：
   - PostgreSQL 是 `gateway` 的唯一真相源（记录角色名、连接状态、`lastSeenAt`、密码哈希等）。
   - 注意 Dynamic Security 的 `createClient` / `setClientPassword` 需要传入明文密码（由插件内部哈希）。若 Broker 卷被清空重启，需明确是仅对演示 seed 确定性补建，还是将其余网关标记为待重新轮换凭证（M2 访谈收口）。
   - `telemetry` 必须使用包含 `ts` 的复合主键（如 `(tag_id, ts)`），并设 `create_default_indexes => FALSE`。
3. **API 与模拟器**：
   - 在 Hono API 中抽象清晰的 MQTT 接缝，统一处理 Dynamic Security 命令、连接时批量幂等对账、遥测白名单校验落库、LWT 状态更新与 `Command` 下发/回执。
   - 用轻量 TypeScript 污水处理站软件模拟器直发标准 MQTT JSON（不再维护虚拟 PLC 或 Neuron 容器）。
4. **落地前最小实测清单**：
   - 在 Docker Hub 锁定 `eclipse-mosquitto:2.1.x-alpine` 与 `timescale/timescaledb:2.x.x-pg16` 的精确 patch 标签。
   - 在 Mosquitto 目标镜像上实测：`listClients` / `listRoles` 的 `data` 键名、重复创建错误字符串、以及 `setClientPassword` / ACL 变更的踢线行为。
   - 在 TimescaleDB 目标镜像上验证 `db:migrate` + `db:generate`（应提示无变更）。

---

## 6. 参考来源

### Eclipse Mosquitto 2.x 与 Dynamic Security
- 官方 Docker 镜像：https://hub.docker.com/_/eclipse-mosquitto
- 许可证（`EPL-2.0 OR EDL-1.0`）：https://github.com/eclipse-mosquitto/mosquitto/blob/master/LICENSE.txt
- 官方 Docker Entrypoint：https://github.com/eclipse-mosquitto/mosquitto/blob/master/docker/local/docker-entrypoint.sh
- Dynamic Security 文档与 README：https://mosquitto.org/documentation/dynamic-security/ · https://github.com/eclipse-mosquitto/mosquitto/blob/master/plugins/dynamic-security/README.md
- `mosquitto.conf` 与 `mosquitto_ctrl dynsec` 手册：https://mosquitto.org/man/mosquitto-conf-5.html · https://mosquitto.org/man/mosquitto_ctrl_dynsec-1.html
- 官方博客 / 发布说明（`2.1.x`、`2.0.x`）：https://mosquitto.org/blog/
- 延迟踢线 Issue（#2474）：https://github.com/eclipse-mosquitto/mosquitto/issues/2474

### EMQX 与 Neuron（已评估备选方案）
- EMQX 官方 Docker 仓库与已弃用 `library/emqx`：https://hub.docker.com/r/emqx/emqx · https://hub.docker.com/_/emqx
- EMQX 许可证（BSL 1.1）与 5.9 变更：https://github.com/emqx/emqx/blob/master/LICENSE · https://docs.emqx.com/en/emqx/v5.9/changes/changes-5.9.html
- EMQX PostgreSQL AuthN / AuthZ：https://docs.emqx.com/en/emqx/v5.8/access-control/authn/postgresql.html · https://docs.emqx.com/en/emqx/v5.8/access-control/authz/postgresql.html · https://docs.emqx.com/en/emqx/v6.0/access-control/authz/postgresql.html
- EMQX Neuron 仓库、发布页、OpenAPI 规范与 Docker 镜像：https://github.com/emqx/neuron · https://github.com/emqx/neuron/releases · https://github.com/emqx/neuron-docs/blob/master/neuron-api.json · https://hub.docker.com/r/emqx/neuron · https://docs.emqx.com/en/neuron/latest/

### TimescaleDB 与 Drizzle ORM
- TimescaleDB 仓库、发布页与许可证：https://github.com/timescale/timescaledb · https://github.com/timescale/timescaledb/releases · https://github.com/timescale/timescaledb/blob/main/LICENSE-APACHE · https://github.com/timescale/timescaledb/blob/main/tsl/LICENSE-TIMESCALE
- TimescaleDB Docker 仓库与镜像：https://github.com/timescale/timescaledb-docker · https://github.com/timescale/timescaledb-docker-ha · https://hub.docker.com/r/timescale/timescaledb · https://hub.docker.com/r/timescale/timescaledb-ha · https://hub.docker.com/_/postgres
- TimescaleDB 官方文档（`docs.timescale.com`，会重定向至 Tiger Data 文档）：https://docs.timescale.com/api/latest/hypertable/create_hypertable/ · https://docs.timescale.com/use-timescale/latest/hypertables/ · https://docs.timescale.com/use-timescale/latest/hypertables/improve-query-performance/ · https://docs.timescale.com/about/latest/timescaledb-editions/
- Drizzle ORM 官方文档与 Issue：https://orm.drizzle.team/docs/drizzle-kit-generate · https://orm.drizzle.team/docs/drizzle-config-file · https://github.com/drizzle-team/drizzle-orm/issues/2962
- 本地仓库源码核验：`code/apps/api/node_modules/drizzle-kit/index.d.ts`、`code/apps/api/node_modules/drizzle-kit/bin.cjs`、`code/apps/api/node_modules/drizzle-orm/pg-core/dialect.js`、`code/apps/api/node_modules/drizzle-orm/pg-core/columns/common.d.ts`、`code/apps/api/node_modules/drizzle-orm/pg-core/primary-keys.d.ts`、`code/apps/api/node_modules/drizzle-orm/migrator.js`
