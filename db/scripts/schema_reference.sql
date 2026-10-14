-- Emits docs/database/schema-reference.md from the LIVE catalog, so the reference cannot drift from the SQL.
--   docker compose exec -T db psql -U ft_owner -d fftrust -X -A -t -f - < db/scripts/schema_reference.sql > docs/database/schema-reference.md
SELECT E'# Schema reference (generated)\n\n'
    || E'Generated from the live database catalog by `db/scripts/schema_reference.sql`. Do not edit by hand: change a migration and regenerate.\n'
    || E'Meaning, invariants and usage rules live in [README.md](README.md) and [usage-guide.md](usage-guide.md).\n';

SELECT E'\n## Tables and views\n';

SELECT E'### `' || n.nspname || '.' || c.relname || E'` ' || CASE c.relkind WHEN 'v' THEN '(view)' ELSE '' END || E'\n'
    || coalesce('> ' || obj_description(c.oid) || E'\n\n', E'\n')
    || E'| column | type | required | default |\n|---|---|---|---|\n'
    || string_agg(format('| `%s` | %s | %s | %s |', a.attname, format_type(a.atttypid, a.atttypmod),
                         CASE WHEN a.attnotnull THEN 'yes' ELSE '' END,
                         coalesce('`' || replace(pg_get_expr(d.adbin, d.adrelid), '|', '\|') || '`', '')),
                  E'\n' ORDER BY a.attnum) || E'\n'
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
WHERE c.relkind IN ('r', 'v') AND n.nspname IN ('ref', 'ops', 'raw', 'core', 'analysis', 'ml')
GROUP BY n.nspname, c.relname, c.relkind, c.oid
ORDER BY n.nspname, c.relname;

SELECT E'\n## Functions (the query entry points)\n\n| function | purpose |\n|---|---|';

SELECT format('| `%s.%s(%s)` | %s |', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid),
              replace(coalesce(obj_description(p.oid, 'pg_proc'), ''), '|', '\|'))
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('ops', 'ref', 'core', 'analysis', 'ml')
  AND p.prorettype <> 'trigger'::regtype
  AND p.prokind = 'f'
ORDER BY n.nspname, p.proname;
