# 0003. TimescaleDB Extension on PostgreSQL 16 for Telemetry Storage

[中文](./0003-timescaledb-telemetry-storage.zh.md)

**Telemetry** history is stored in the existing PostgreSQL 16 instance by enabling the **TimescaleDB** extension and defining telemetry as a hypertable, keeping relational metadata (`Workspace`, `Gateway`, `Device`, `Tag`, `Command`) and time-series data in a single database managed by Drizzle ORM and SQL migrations. In M2, the schema starts with a baseline hypertable; retention policies and downsampling (`time_bucket` / continuous aggregates) are deferred to M3 alongside charting dashboards.

## Considered Options

- **Plain PostgreSQL 16 (Native Partitioning + `date_bin()`)**: Zero extension lock-in and compatible with standard managed PostgreSQL offerings, but requires manual partition lifecycle management and lacks native hypertable compression and continuous aggregates for high-volume industrial telemetry.
- **Dedicated Time-Series Database (InfluxDB / TDengine)**: High write throughput and compression ratio, but introduces a second database engine, extra container operations, and a separate query language.

## Consequences

- Local Docker Compose and CI switch the PostgreSQL image from `postgres:16-alpine` to the TimescaleDB PostgreSQL 16 image (for example `timescale/timescaledb:latest-pg16`).
- Future production deployments require a PostgreSQL host that provides the `timescaledb` extension (or self-hosting PostgreSQL with TimescaleDB).
- SQL migrations and Drizzle definitions stay inside a single database, allowing transactional joins between **Telemetry** and **Tag** / **Device** metadata.
