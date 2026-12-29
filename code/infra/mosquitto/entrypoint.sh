#!/bin/ash
set -eu

PUID="${PUID:-1883}"
PGID="${PGID:-1883}"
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
