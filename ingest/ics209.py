"""Adapter for the repository's ICS incident-status CSV export."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from ingest.csv_ingest import (
    CsvAudit,
    DEFAULT_CHUNK_SIZE,
    RowDeduplicator,
    connect_database,
    file_sha256,
    import_records,
    iter_csv_rows,
    summary_text,
    write_audit,
)

DATASET_KEY = "ics209"
IDENTITY_COLUMN = "INC209R_IDENTIFIER"
DATE_COLUMNS = {
    "ANTICIPATED_COMPLETION_DATE",
    "DISCOVERY_DATE",
    "EXPECTED_CONTAINMENT_DATE",
    "PROJ_SIG_RES_DEMOB_START_DATE",
    "REPORT_FROM_DATE",
    "REPORT_TO_DATE",
}
COORDINATE_COLUMNS = ("POO_LATITUDE", "POO_LONGITUDE")
NUMERIC_COLUMNS = {
    "ACRES",
    "CURR_INCIDENT_AREA",
    "DISCOVERY_DOY",
    "EST_IM_COST_TO_DATE",
    "FATALITIES",
    "FOD_POO_LATITUDE",
    "FOD_POO_LONGITUDE",
    "INJURIES",
    "INJURIES_TO_DATE",
    "NEW_ACRES",
    "NUM_EVACUATED",
    "NUM_EVAC_TO_DATE",
    "PCT_CONTAINED_COMPLETED",
    "PCT_PERIM_TO_BE_CONTAINED",
    "PERCENT_C",
    "PERCENT_FS",
    "PERCENT_M",
    "PERCENT_PZP",
    "POO_LATITUDE",
    "POO_LONGITUDE",
    "POO_UTM_EASTING",
    "POO_UTM_NORTHING",
    "PROJ_INCIDENT_AREA",
    "PROJECTED_FINAL_IM_COST",
    "REPORT_DAY_SPAN",
    "REPORT_DOY",
    "RPT_EVACUATIONS",
    "RPT_FATALITIES",
    "RPT_P_FATALITIES",
    "RPT_P_INJURIES",
    "RPT_R_FATALITIES",
    "RPT_R_INJURIES",
    "START_YEAR",
    "STR_DAMAGED",
    "STR_DAMAGED_COMM",
    "STR_DAMAGED_RES",
    "STR_DESTROYED",
    "STR_DESTROYED_COMM",
    "STR_DESTROYED_RES",
    "STR_THREATENED",
    "STR_THREATENED_COMM",
    "STR_THREATENED_RES",
    "TOTAL_AERIAL",
    "TOTAL_EVACUATIONS",
    "TOTAL_PERSONNEL",
    "TOTAL_P_FATALITIES",
    "TOTAL_P_INJURIES",
    "TOTAL_R_FATALITIES",
    "TOTAL_R_INJURIES",
}
CATEGORY_COLUMNS = {
    "AREA_CLOSURE_FLAG",
    "EDAMAGE",
    "EVACUATION_IN_PROGRESS",
    "ROAD_CLOSURE_FLAG",
    "STATUS",
    "TRAIL_CLOSURE_FLAG",
    "UNIFIED_COMMAND_FLAG",
}


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Ingest ICS incident-status CSV into the existing MHash schema")
    parser.add_argument("--input", required=True, type=Path, help="Path to the source CSV")
    parser.add_argument(
        "--dataset",
        required=True,
        help="Existing core.datasets.dataset_key to use (must be registered as archive for --apply)",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Parse and report only (default)")
    mode.add_argument("--apply", action="store_true", help="Write one atomic import transaction")
    parser.add_argument("--limit", type=int, help="Maximum source rows to inspect/import")
    parser.add_argument(
        "--chunk-size",
        type=int,
        default=DEFAULT_CHUNK_SIZE,
        help=f"Rows buffered for writes (default: {DEFAULT_CHUNK_SIZE})",
    )
    parser.add_argument("--report", type=Path, help="Audit JSON destination (default: ingest/<dataset>-audit.json)")
    return parser.parse_args(argv)


def run(args: argparse.Namespace, repo_root: Path) -> CsvAudit:
    if args.dataset != DATASET_KEY:
        raise ValueError(f"Unsupported adapter dataset {args.dataset!r}; supported adapter is {DATASET_KEY!r}")
    if args.limit is not None and args.limit < 1:
        raise ValueError("--limit must be a positive integer")
    if args.chunk_size < 1:
        raise ValueError("--chunk-size must be a positive integer")
    source_path = args.input.resolve(strict=True)
    digest, byte_size, initial_stat = file_sha256(source_path)
    audit = CsvAudit(
        input_path=str(source_path),
        dataset=args.dataset,
        adapter="ics209",
        file_sha256=digest,
        file_bytes=byte_size,
    )
    audit.mapping_notes = {
        "row_represents": "One exported incident-status report row; exact producer documentation is absent.",
        "publisher_vs_producer": "Unresolved. The local filename and column names do not establish original publisher, upstream producer, or archive/mirror status.",
        "dataset_registration": "The --dataset value must already exist in core.datasets and be registered as archive before --apply.",
        "record_mapping": {
            "source_row": "core.records (record_kind=document, data_mode=archive, observed_time_quality=unknown)",
            "source_columns": "core.records.payload.source_fields; CSV values remain strings except empty/whitespace cells stored as null",
            "source_file": "raw.objects with verified local SHA-256; raw.collection_events records the import attempt",
            "provider_row_reference": "INC209R_IDENTIFIER retained in payload only; stability is unverified and it is not used as an identity key",
            "version_key": "SHA-256 of the canonical ordered source-row cell values; changed content is a separate immutable record with unresolved identity",
            "missing_or_invalid": "payload._ingest.missing_columns / invalid_columns plus record quality_flags",
            "entity_id": "NULL: no source identifier has been verified as a core entity identity",
            "claims_and_record_values": "None: no existing ref.variables entry and verified unit/quantity mapping supports this export's fields",
        },
        "time": {
            "observed_time_quality": "unknown for every report; no dates are assigned to observed_start/end",
            "date_fields": sorted(DATE_COLUMNS),
            "interpretation": "Report-period/discovery/completion field meanings and timezone behavior are unverified; retained as source text only.",
            "receipt": "raw.objects.received_at and record ingested_at are server-stamped at actual local import, not backdated.",
            "historical_availability": "Unknown; available_at is not set.",
        },
        "geography": {
            "candidate_fields": list(COORDINATE_COLUMNS),
            "crs": "Unverified; no transform or geometry is written. Numeric bounds are only a validation check.",
            "coordinate_order": "Column names state latitude and longitude separately; no geometry produced.",
        },
        "units": "No source units are verified or converted. Candidate metrics remain original text in payload.",
        "null_markers": "Only empty/whitespace cells count as missing; literal NA, zero, and category labels are retained.",
        "expected_update_gaps": "Not assessed; no cadence or coverage denominator is present.",
        "claim_validation": "Not applicable: this adapter emits no claims because no source field maps to an existing canonical variable.",
        "unsupported_mappings": [
            "Incident identity and entity/incident association",
            "Report publication, revision, and observation time",
            "Coordinates and CRS",
            "Damage, acreage, casualties, costs, containment, evacuation, and resource fields to typed variables",
            "Original publisher, upstream producer, source URL, license, and archive/mirror relationship",
        ],
    }
    report_path = args.report or (repo_root / "ingest" / f"{args.dataset}-audit.json")
    started_at = datetime.now(timezone.utc)
    deduplicator = RowDeduplicator()

    def row_iterator():
        yield from iter_csv_rows(
            source_path,
            audit,
            identity_column=IDENTITY_COLUMN,
            numeric_columns=NUMERIC_COLUMNS,
            category_columns=CATEGORY_COLUMNS,
            date_columns=DATE_COLUMNS,
            coordinate_columns=COORDINATE_COLUMNS,
            limit=args.limit,
            deduplicator=deduplicator,
        )
        final_stat = source_path.stat()
        final_identity = (
            final_stat.st_size,
            final_stat.st_mtime_ns,
            final_stat.st_ctime_ns,
            final_stat.st_ino,
        )
        if final_identity != initial_stat or final_stat.st_size != byte_size:
            raise RuntimeError("Input file changed while it was being parsed; no database writes were committed")

    try:
        # Complete a read-only validation pass before opening a database transaction.
        for _ in row_iterator():
            pass
        if args.apply:
            audit.accepted_rows = 0
            audit.source_rows = 0
            audit.rejected_rows = 0
            audit.duplicate_rows_in_file = 0
            audit.missing_by_column.clear()
            audit.invalid_by_column.clear()
            audit.zero_by_column.clear()
            audit.category_counts.clear()
            audit.category_overflow.clear()
            audit.date_coverage.clear()
            audit.coordinate_coverage.clear()
            audit.rejection_reasons.clear()
            audit.duplicate_reasons.clear()
            # The second pass feeds bounded batches to the database.
            deduplicator.close()
            deduplicator = RowDeduplicator()
            apply_rows = row_iterator()
            connection = connect_database(repo_root)
            try:
                import_records(
                    connection,
                    dataset_key=args.dataset,
                    raw_object_sha256=digest,
                    file_bytes=byte_size,
                    storage_uri=source_path.as_uri(),
                    rows=apply_rows,
                    audit=audit,
                    chunk_size=args.chunk_size,
                    started_at=started_at,
                )
            except Exception:
                audit.records_inserted = 0
                audit.records_skipped = 0
                audit.records_versioned = 0
                audit.claims_inserted = 0
                audit.claims_skipped = 0
                audit.transaction_status = "rolled_back"
                raise
            finally:
                connection.close()
                deduplicator.close()
        else:
            deduplicator.close()
            audit.transaction_status = "dry_run"
    except Exception as exc:
        deduplicator.close()
        audit.errors.append({"type": type(exc).__name__, "stage": "parse_or_apply"})
        write_audit(report_path, audit)
        raise

    write_audit(report_path, audit)
    return audit


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    repo_root = Path(__file__).resolve().parents[1]
    try:
        audit = run(args, repo_root)
    except Exception as exc:
        # Avoid printing database exception strings which can contain connection details.
        print(f"Ingestion failed ({type(exc).__name__}); see the audit JSON for safe diagnostics.", file=sys.stderr)
        return 1
    report_path = args.report or (repo_root / "ingest" / f"{args.dataset}-audit.json")
    print(summary_text(audit))
    print(f"Audit report: {report_path.resolve()}")
    if not args.apply:
        print("Dry-run only; no database connection or writes were made.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
