#!/usr/bin/env bash
# Loads clearly-labelled FICTIONAL / inventory-only fixtures into $PGDATABASE (dev/staging only).
set -euo pipefail
profile=$(psql -Atq -c "SELECT value FROM ops.meta WHERE key='db_profile'")
[ "$profile" != "live" ] || { echo "refusing to load fixtures into a live-profile database" >&2; exit 1; }
for f in $(ls /db/fixtures/*.sql | sort); do echo "load $(basename "$f")"; psql -v ON_ERROR_STOP=1 -q -X -f "$f"; done
