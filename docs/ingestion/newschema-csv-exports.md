# CSV exports in the existing record schema

Run from the repository root:

```powershell
c:/python314/python.exe -m ingest.export_csv_newschema
```

The command scans root-level `.csv` sources, skips files already ending in
`_newschema.csv`, and writes `<original_stem>_newschema.csv` beside each input.
An audit sidecar named `<original_stem>_newschema.audit.json` is written beside
each output. `--input` can be repeated to select files; `--output-dir` changes
the destination.

## Representation

Each output is a `core.records`-compatible **staging export**, not a direct
database dump. It has the insertable record columns from the migration, omitting
database-generated `record_id` and server-owned `ingested_at`. `dataset_key` is
provided as a staging lookup for the schema's required `dataset_id` foreign key.
Resolve it against a registered `core.datasets` row before loading; do not
invent numeric foreign keys. The output also needs a corresponding `raw.objects`
row if the loader is to attach a `raw_object_id`.

Each structurally valid source row is retained verbatim as text/null values
inside `payload.source_fields`. Empty or whitespace-only cells become JSON
`null`; explicit zero, literal `NA`, and labels remain unchanged. No source
fields are translated to `core.entities`, `core.record_values`, or
`analysis.claims`. Rows are represented as `record_kind=document`,
`data_mode=archive`, with unknown observation time and no fabricated timestamp,
entity, geometry, source origin, unit, or typed measurement.

The source publisher, producer, and dataset registration remain unresolved.
The `dataset_key` values are staging keys, not proof of catalog registration or
publisher provenance. The `archive` mode must match the registered dataset when
loading. The `quality_flags` field uses PostgreSQL text-array syntax.

Identity is deterministic but explicitly unresolved: the source-row content
hash forms both `logical_record_key` and `version_key`. Exact duplicate rows
within a file are represented once (the sidecar counts skipped duplicates).
Changed content is not asserted to be a revision of the same real-world report.
No date or coordinate values are interpreted, converted, or used to build
claims. Validation is structural only; no semantic invalid-value counts are
claimed. Each audit sidecar records source checksum, row counts, structural
rejections, duplicate count, missing counts, and the zero-claims/zero-times
disposition.

The original CSVs are not modified. Exporting these files does not insert into
or validate against a database; registration and foreign-key resolution are
still required for a database load.

## Staging import

`ingest.load_newschema` validates these staging files and, with `--apply`, loads
the raw-object reference and immutable records in one database transaction. It
does not create claims or typed values. A database dry run checks row format and
dataset registrations without writing data:

```powershell
c:/python314/python.exe -m ingest.load_newschema `
  --input .\ICS_with_missing_newschema.csv `
  --storage-root /tmp/ingest `
  --dry-run
```

Use repeated `--input` arguments for multiple exports. If dataset registrations
are missing, apply is blocked unless `--register-unverified-local-source` is
explicitly provided. That option creates one `unassessed` placeholder publisher
and separate `static_archive` dataset registrations with `requires_review=true`.
The placeholder does not assert publisher identity, authority, or independence.
Each dataset's notes and each raw-object response metadata retain the original
source filename and SHA-256. `--apply` imports all selected files atomically;
the CSV files must already be accessible at the supplied container
`--storage-root` path. Check the audit JSON for inserted, skipped, rejected, and
quarantined row counts.
