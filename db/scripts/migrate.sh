#!/usr/bin/env bash
# Forward-only migration runner.
#  * Each db/migrations/NNNN_name.sql starts with "-- module: X" and "-- requires: a,b".
#  * Applied files are checksummed; editing an applied file is an error (write a new migration).
#  * FT_MODULES=all (default) or a comma list selects which modules to install.
#  * Every migration runs in one transaction together with its bookkeeping row.
set -euo pipefail
DIR="${MIGRATIONS_DIR:-/db/migrations}"
SEL="${FT_MODULES:-all}"
psql -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE SCHEMA IF NOT EXISTS ops;
CREATE TABLE IF NOT EXISTS ops.schema_migrations (
  filename   text PRIMARY KEY,
  module     text NOT NULL,
  sha256     text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp());
SQL
applied_n=0
for f in $(ls "$DIR"/*.sql | sort); do
  name=$(basename "$f")
  module=$(sed -n 's/^-- module: *//p' "$f" | head -1 | tr -d '\r ')
  requires=$(sed -n 's/^-- requires: *//p' "$f" | head -1 | tr -d '\r ')
  [ -n "$module" ] || { echo "ERROR: $name has no '-- module:' header" >&2; exit 1; }
  sum=$(sha256sum "$f" | cut -d' ' -f1)
  prev=$(psql -Atq -c "SELECT sha256 FROM ops.schema_migrations WHERE filename='$name'")
  if [ -n "$prev" ]; then
    [ "$prev" = "$sum" ] || { echo "ERROR: $name was modified after it was applied" >&2; exit 1; }
    continue
  fi
  if [ "$SEL" != "all" ] && ! echo ",$SEL," | grep -q ",$module,"; then
    echo "skip   $name (module '$module' not selected)"; continue
  fi
  for dep in $(echo "$requires" | tr ',' ' '); do
    ok=$(psql -Atq -c "SELECT count(*) FROM ops.schema_migrations WHERE module='$dep'")
    [ "$ok" -gt 0 ] || { echo "ERROR: $name requires module '$dep', which is not installed" >&2; exit 1; }
  done
  echo "apply  $name  [$module]"
  psql -v ON_ERROR_STOP=1 -q --single-transaction -f "$f" \
       -c "INSERT INTO ops.schema_migrations(filename,module,sha256) VALUES ('$name','$module','$sum')"
  applied_n=$((applied_n+1))
done
echo "migrations applied this run: $applied_n"
