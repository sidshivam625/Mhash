#!/usr/bin/env bash
# Builds a DISPOSABLE database, applies every migration, runs db/tests/*.sql, then drops it.
# Never touches the working database ($PGDATABASE).
set -uo pipefail
SCRATCH="ft_test_$(date +%s)_$$"
ADMIN_DB="${ADMIN_DB:-postgres}"
psql -d "$ADMIN_DB" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE $SCRATCH" || exit 2
cleanup() { psql -d "$ADMIN_DB" -q -c "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null 2>&1; }
trap cleanup EXIT
export PGDATABASE="$SCRATCH"
echo "== scratch database $SCRATCH"
bash /db/scripts/migrate.sh || { echo "MIGRATION FAILED"; exit 1; }
pass=0; fail=0; : > /tmp/ft_test.log
for t in $(ls /db/tests/*.sql | sort); do
  echo "== $(basename "$t")"
  if psql -v ON_ERROR_STOP=1 -X -q -f "$t" >/tmp/ft_one.log 2>&1; then rc=0; else rc=$?; fi
  cat /tmp/ft_one.log | sed -n 's/^psql:[^ ]* *NOTICE:  */  /p; s/^NOTICE:  */  /p; /ERROR/p; /DETAIL/p; /CONTEXT/p; /HINT/p'
  n_ok=$(grep -c 'NOTICE:  ok - ' /tmp/ft_one.log || true)
  pass=$((pass+n_ok))
  if [ "$rc" -ne 0 ]; then fail=$((fail+1)); echo "  >>> FILE FAILED: $(basename "$t")"; fi
done
echo "== assertions passed: $pass   files failed: $fail"
[ "$fail" -eq 0 ]
