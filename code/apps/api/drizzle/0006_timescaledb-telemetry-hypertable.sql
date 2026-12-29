CREATE EXTENSION IF NOT EXISTS timescaledb;
--> statement-breakpoint
SELECT create_hypertable(
  relation => 'telemetry',
  dimension => by_range('ts', INTERVAL '7 days'),
  create_default_indexes => FALSE,
  if_not_exists => TRUE
);
