# 0002. Eclipse Mosquitto MQTT Broker, Dynamic Security, and Direct MQTT Simulator

[中文](./0002-mosquitto-mqtt-ingestion.zh.md)

Field **Gateways** connect to a standalone **Eclipse Mosquitto 2.x** broker (`EPL-2.0 OR EDL-1.0`) over MQTT with per-**Gateway** credentials managed by Mosquitto's built-in **Dynamic Security Plugin** for `iot/v1/{workspaceId}/{gatewayId}/...` topic isolation. The Hono API backend manages **Gateway** credentials and ACL roles over `$CONTROL/dynamic-security/v1`, runs idempotent reconciliation on startup against PostgreSQL as the source of truth, and subscribes to the broker to validate **Tags**, persist **Telemetry**, track **Gateway** online/offline status (via Last Will and Testament), and dispatch/acknowledge **Commands**. Local development and demonstrations use a lightweight TypeScript wastewater-treatment plant simulator that publishes and subscribes using the platform's canonical MQTT JSON contract directly—without requiring a virtual PLC or third-party edge gateway container—while keeping the contract open to any external DTU, Node-RED flow, or industrial gateway.

## Considered Options

- **EMQX 5.9+ / 6.0 (BSL 1.1) with PostgreSQL Auth**: Offers a built-in web dashboard and native SQL-backed AuthN/AuthZ, but unified releases moved to BSL 1.1 (multi-node clustering requires a commercial license and hosted/embedded restrictions apply), while the last Apache 2.0 release (`5.8`) reached EOL on February 28, 2026.
- **Mosquitto + `mosquitto-go-auth`**: Enables direct PostgreSQL AuthN/AuthZ inside Mosquitto, but adds a third-party plugin build, container customization, and maintenance surface when the built-in Dynamic Security Plugin already satisfies per-**Gateway** RBAC/ACL requirements.
- **In-process Node.js Broker (Aedes)**: Avoids an extra container, but couples broker reliability to the API process and removes realistic broker isolation.
- **Virtual Modbus TCP PLC + External Edge Gateway (EMQX Neuron / Node-RED)**: Models fieldbus polling explicitly, but adds extra container orchestration, register addressing, and vendor version/licensing complexity (Neuron open-source vs NeuronEX doc drift and tag-limit ambiguity) that are unnecessary for validating a cloud/on-prem IoT and SCADA platform. External Modbus gateways remain compatible through the documented MQTT JSON contract.
- **Sparkplug B (Protobuf)**: Standardized industrial birth/death lifecycle with compact binary payloads, but substantially raises debugging complexity and limits compatibility with common JSON-based devices and software clients.

## Consequences

- Eclipse Mosquitto ships no built-in web dashboard; **Gateway** status, credentials, and ACL lifecycle are managed exclusively through the platform's own UI and API.
- Dynamic Security persists clients and roles in `/mosquitto/data/dynamic-security.json`, so PostgreSQL remains the source of truth and the API performs idempotent startup reconciliation (batching commands in `$CONTROL/dynamic-security/v1`) whenever the broker volume is reset or out of sync.
- **Gateway** MQTT plaintext passwords are shown once on creation or rotation and never retrievable afterward (aside from deterministic local demo seed credentials).
- Because Mosquitto Dynamic Security defaults `publishClientReceive` to `true`, initialization explicitly applies `setDefaultACLAccess` with `publishClientSend`, `publishClientReceive`, and `subscribe` all set to `false` to enforce strict bidirectional **Workspace**/**Gateway** isolation.
- The Docker footprint shrinks dramatically (~3–13 MB compressed Alpine image) and local dev/CI require only PostgreSQL/TimescaleDB and Mosquitto (plus the lightweight simulator process when running live demos).
