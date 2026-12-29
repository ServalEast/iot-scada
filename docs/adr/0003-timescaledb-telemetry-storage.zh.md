# 0003. 基于 PostgreSQL 16 + TimescaleDB 扩展的遥测时序存储

[English](./0003-timescaledb-telemetry-storage.md)

在现有 PostgreSQL 16 实例中启用 **TimescaleDB** 扩展，将 **Telemetry** 历史表建为 Hypertable，使关系元数据（`Workspace`、`Gateway`、`Device`、`Tag`、`Command`）与时序数据继续保持在同一个数据库内，统一由 Drizzle ORM 与 SQL 迁移管理。M2 阶段先建立基础 Hypertable，数据保留策略与降采样聚合（`time_bucket` / 连续聚合）留待 M3 图表大屏阶段按需补充。

## Considered Options（曾考虑方案）

- **原生 PostgreSQL 16（手工分区表 + `date_bin()`）**：零扩展锁定、兼容所有标准托管 PG，但需要自行维护分区生命周期，面对高频工业遥测时缺少原生压缩与连续聚合能力。
- **独立时序数据库（InfluxDB / TDengine）**：写入吞吐与压缩比极高，但会额外引入第二套数据库运维、容器资源与查询语言。

## Consequences（影响与权衡）

- 本地 Docker Compose 与 CI 的数据库镜像需由 `postgres:16-alpine` 切换为包含 TimescaleDB 的 PostgreSQL 16 镜像（如 `timescale/timescaledb:latest-pg16`）。
- 后续生产部署需选择支持 `timescaledb` 扩展的 PostgreSQL 托管服务或自建实例。
- 业务元数据与时序数据位于同一数据库，迁移管理保持单一入口，并支持与 **Tag** / **Device** 表直接关联查询。
