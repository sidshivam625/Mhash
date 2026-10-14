# ICS incident-status CSV ingestion mapping

## Evidence boundary

The checked-in file `ICS_with_missing.csv` has 154 header fields, including
`INC209R_IDENTIFIER`, `INCIDENT_ID`, `IRWIN_ID`, `REPORT_FROM_DATE`,
`REPORT_TO_DATE`, `DISCOVERY_DATE`, `POO_LATITUDE`, and `POO_LONGITUDE`.
The repository contains no provider data dictionary, download URL, license,
CRS declaration, timestamp specification, or source registration for this file.
The field names suggest an ICS-209 incident-status export, but do not establish
its publisher, upstream producer, archive/mirror relationship, identifier
stability, or exact meanings. These remain unresolved; the importer does not
claim the rows are independent sources.

The date audit recognizes the observed `DD-MM-YYYY`, `DD-MM-YYYY HH:MM`,
`MM/DD/YYYY`, and `MM/DD/YYYY HH:MM` forms (and ISO date/time forms); counts by
field and format are in the machine-readable report. `LOCAL_TIMEZONE` is present
in the file, but its relation to each timestamp is not documented. Parsed
format therefore does not establish an instant or observation time.

The existing database uses `core.entities` (not `ref.entities`), the
`ref.variables` catalog, versioned `core.records`, optional typed
`core.record_values`, `analysis.claims`, and raw object/quarantine tables.
Migrations `0001_base.sql` through `0005_trust_evidence.sql` and
`engine/models.py` are authoritative. There are no existing canonical variables
for ICS-209 incident area, acreage, damage, casualty counts, containment,
evacuations, cost, or resource fields. Therefore this adapter creates **no
claims and no typed record values**. It does not add variables or alter schema.

## Mapping to the actual schema

| Source field / concept | Actual schema destination | Rule / uncertainty |
|---|---|---|
| Whole source file | `raw.objects` | Local SHA-256 and byte size; immutable URI to the input file. `raw.collection_events` records import attempts. |
| CSV row | `core.records` | `record_kind='document'`, `data_mode='archive'`; row content in JSON `payload.source_fields`. |
| CSV columns | `core.records.payload.source_fields` | Cell values remain text. Empty/whitespace-only cells are null; literal `NA`, `0`, and labels are not globally treated as missing. |
| `INC209R_IDENTIFIER` | `payload.source_fields` | Retained as a candidate source reference, but not used for identity because stability is unverified. |
| Full ordered row content | `core.records.logical_record_key`, `version_key`, `content_sha256` | Dataset-namespaced deterministic content identity. Changed content is a separate immutable record; exact duplicates are no-ops. Without stable row identity, changed rows cannot safely be asserted to be versions of the same report. |
| Missing / invalid cells | `payload._ingest` and `core.records.quality_flags` | Column lists distinguish empty from supplied-but-unparseable values. Raw supplied strings remain in `source_fields`. |
| Observation time | `core.records.observed_start/end`, `observed_time_quality` | Both times NULL and quality `unknown`; report/discovery dates are retained as source text, not assumed to be observation/publication times. |
| Receipt time | `core.records.ingested_at`, `raw.objects.received_at` | Database server stamps actual local receipt. Not historical availability. |
| `REPORT_FROM_DATE`, `REPORT_TO_DATE`, `DISCOVERY_DATE`, completion-date fields | `payload.source_fields` | Format is checked for audit only. Meaning, timezone, precision, and event-vs-report semantics are unverified. |
| `POO_LATITUDE`, `POO_LONGITUDE`, `FOD_POO_LATITUDE`, `FOD_POO_LONGITUDE`, UTM/NGR fields | `payload.source_fields` | Numeric syntax is checked for numeric candidates; degree-like bounds are checked only for the named `POO_LATITUDE`/`POO_LONGITUDE` pair. CRS is not established, so no geometry or coordinate conversion is performed. |
| Incident/entity IDs, `INCIDENT_NAME`, `IRWIN_ID` | `payload.source_fields` | No entity or incident association is created; no stable provider identity or catalog match is confirmed. |
| Acreage, casualties, damage, cost, containment, evacuation, resource counts | `payload.source_fields` | No `ref.variables` entry with a verified quantity, unit, and measurement interpretation exists. No units are inferred or converted. |
| Category labels, including explicit `No Damage` where present | `payload.source_fields` | Preserved verbatim; not mapped to a new canonical category or treated as missing. |
| Source origin | None | No `analysis.origins` or `declared_origin_key` is generated because source/republication lineage is unknown and there are no claims. |

## Identity, versions, duplicates, and missingness

`INC209R_IDENTIFIER` is retained but not trusted for identity without provider
documentation. Every row uses a dataset-namespaced deterministic content key
and is marked `deterministic_content_identity_unresolved`; identical rows
cannot be distinguished from repeated publication, and changed content cannot
be confidently linked as a revision. `version_key` is derived from source-row
content, never import time. PostgreSQL's
unique `(dataset_id, logical_record_key, version_key)` constraint makes retries
idempotent. A changed row is stored as a distinct record; no `supersedes` link
or same-report version claim is asserted without stable identity and source
version semantics.

Only empty/whitespace cells count as missing. Literal strings such as `NA` stay
reported text and, where a field is expected numeric/date-like for audit, count
as invalid rather than missing. Explicit numeric zero remains `"0"` in the raw
payload and is separately counted. Missing and invalid row data do not discard a
structurally valid report. Rows with the wrong number of cells are summarized
and quarantined on apply. Invalid CSV quoting is reported with its physical line
and aborts the import because safe row recovery is not possible; an apply
transaction is rolled back. Source values and narratives are never written to
quarantine excerpts.

Install the optional PostgreSQL driver for writes:

```powershell
c:/python314/python.exe -m pip install -r requirements-ingest.txt
```

This CSV is a static local snapshot; it supplies no expected reporting cadence or
coverage denominator. Missing rows/values are not treated as source outages.
No forward filling, interpolation, or imputation occurs.

## Other checked-in CSVs

These files were inspected but are not adapted by this importer. Their headers
alone do not supply enough verified semantics to create typed evidence:

| File | Header evidence | Actual-schema disposition |
|---|---|---|
| `IMSR_INCIDENT_INFORMATIONS.csv` | Incident/report IDs, report date, latitude/longitude degree/minute components, acreage, costs, containment, narrative | No source dictionary for IDs, coordinates, dates, or units; no canonical incident-status variables. Exported only as untyped `core.records` payload. |
| `Sensor_Data_20180322.csv` | Sensor/deployment/site/event identifiers and instrument metadata; no measurement value/time columns in the header | Inventory/metadata only, not an observation series; no supported measurement claims. Exported only as untyped `core.records` payload. |
| `Harvey_HWMs_20180322.csv` | High-water-mark IDs, decimal coordinates, survey date, elevation in feet, datum and survey-method fields | Datum and temporal semantics need provider metadata; elevation is not automatically the existing `gauge_height` meaning. Exported only as untyped `core.records` payload. |
| `Harvey_Peaks_20180322.csv` | Peak date/time-zone fields, stage/discharge, estimates, datum and station identifiers | Stage datum, flow units, timestamp precision and provider lineage are not verified; no matching typed mapping. Exported only as untyped `core.records` payload. |
| `harvey_streamflow_usgs_timeseries.csv` | USGS station metadata, `alt_va`, datum, latitude/longitude; no timestamp/value-series pair in the header | Despite the filename, this export does not expose a time column; a time series cannot be reconstructed. Exported only as untyped `core.records` payload. |
| `Harvey_and_ICS.zip` | Archive filename only; contents are not used to establish source lineage | Not unpacked or imported. |

The staging export procedure is documented in
[newschema-csv-exports.md](./newschema-csv-exports.md). It does not import these
rows into the database or create typed claims. Typed adapters may be added after obtaining
their source data dictionaries, publisher/producer provenance, version identity,
timestamp rules, CRS, and unit/datum definitions.

## Commands

Dry-run (default; parses the entire file, validates, and writes an audit JSON):

```powershell
c:/python314/python.exe -m ingest.ics209 --input .\ICS_with_missing.csv --dataset ics209
```

Bounded dry-run:

```powershell
c:/python314/python.exe -m ingest.ics209 --input .\ICS_with_missing.csv --dataset ics209 --limit 10000 --chunk-size 500
```

Apply (only after an administrator has registered `ics209` in `core.datasets`
with confirmed publisher/provenance metadata and `data_mode='archive'`):

```powershell
c:/python314/python.exe -m ingest.ics209 --input .\ICS_with_missing.csv --dataset ics209 --apply --chunk-size 500
```

The connection uses `.env`/environment `FT_DB_*` settings from the repository.
The adapter does not create catalog rows; this preserves the database's catalog
and collector role boundaries. An import runs in one transaction. A failure
rolls back the raw-object, collection-event, quarantine, record, and dependent
writes together. This adapter currently emits no claims.
