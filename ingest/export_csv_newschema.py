"""Export local source CSV rows as core.records-compatible staging CSVs."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, Sequence

from ingest.csv_ingest import MAX_CSV_FIELD_SIZE, RowDeduplicator, file_sha256, normalize_headers

NORMALIZATION_VERSION = "csv-record-export-v1"
DATASET_KEYS = {
    "ICS_with_missing": "ics209",
}
RECORD_COLUMNS = (
    "dataset_key",
    "data_asset_id",
    "raw_object_id",
    "entity_id",
    "logical_record_key",
    "version_key",
    "record_kind",
    "data_mode",
    "lifecycle_action",
    "observed_start",
    "observed_end",
    "observed_time_quality",
    "issued_at",
    "source_updated_at",
    "available_at",
    "available_at_basis",
    "valid_from",
    "valid_to",
    "expires_at",
    "original_time_text",
    "original_tz",
    "time_precision",
    "payload",
    "content_sha256",
    "quality_flags",
    "normalization_version",
    "submitted_by",
)


def dataset_key_for(path: Path) -> str:
    known_key = DATASET_KEYS.get(path.stem)
    if known_key:
        return known_key
    return re.sub(r"[^a-z0-9]+", "-", path.stem.lower()).strip("-")


def source_row_payload(
    *,
    fields: dict[str, Optional[str]],
    source_name: str,
    source_sha256: str,
    row_number: int,
    line_number: int,
    missing_columns: Sequence[str],
) -> str:
    return json.dumps(
        {
            "source_fields": fields,
            "_ingest": {
                "source_file": source_name,
                "source_file_sha256": source_sha256,
                "source_row_number": row_number,
                "source_line_number": line_number,
                "adapter": "export_csv_newschema",
                "adapter_version": NORMALIZATION_VERSION,
                "identity_method": "deterministic_content_identity_unresolved",
                "candidate_source_identifiers": [
                    key for key in ("INC209R_IDENTIFIER", "INCIDENT_ID", "IRWIN_ID") if key in fields
                ],
                "missing_columns": list(missing_columns),
                "value_interpretation": "structural_only; source values remain text and are not typed claims",
                "observation_time_status": "unknown",
                "crs_status": "unverified",
                "publisher_and_producer": "unresolved",
            },
        },
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )


def export_one(source: Path, output: Path) -> dict[str, object]:
    dataset_key = dataset_key_for(source)
    source_sha256, source_bytes, initial_stat = file_sha256(source)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary_output = output.with_suffix(output.suffix + ".tmp")
    audit: dict[str, object] = {
        "source_file": source.name,
        "source_sha256": source_sha256,
        "source_bytes": source_bytes,
        "output_file": output.name,
        "dataset_key_lookup": dataset_key,
        "source_rows": 0,
        "exported_records": 0,
        "rejected_rows": 0,
        "duplicate_rows_skipped": 0,
        "rejection_reasons": {},
        "missing_values_by_column": {},
        "observation_times_assigned": 0,
        "claims_or_typed_values_created": 0,
        "transaction_status": "not_applicable_csv_export_only",
    }
    rejected_reasons: Counter[str] = Counter()
    missing_by_column: Counter[str] = Counter()
    deduplicator = RowDeduplicator()
    try:
        csv.field_size_limit(MAX_CSV_FIELD_SIZE)
        with source.open("r", encoding="utf-8-sig", newline="") as input_stream:
            reader = csv.reader(input_stream, strict=True)
            try:
                headers = normalize_headers(next(reader))
            except StopIteration as exc:
                raise ValueError(f"{source.name} is empty") from exc

            with temporary_output.open("w", encoding="utf-8", newline="") as output_stream:
                writer = csv.DictWriter(output_stream, fieldnames=RECORD_COLUMNS, extrasaction="raise")
                writer.writeheader()
                row_number = 0
                while True:
                    try:
                        cells = next(reader)
                    except StopIteration:
                        break
                    except csv.Error as exc:
                        audit["source_rows"] = row_number + 1
                        audit["rejected_rows"] = int(audit["rejected_rows"]) + 1
                        rejected_reasons["csv_syntax_error"] += 1
                        audit["error_physical_line"] = reader.line_num
                        raise ValueError("Malformed CSV quoting; row recovery is unsafe") from exc
                    row_number += 1
                    audit["source_rows"] = row_number
                    line_number = reader.line_num
                    if len(cells) != len(headers):
                        audit["rejected_rows"] = int(audit["rejected_rows"]) + 1
                        rejected_reasons["field_count_mismatch"] += 1
                        continue

                    fields = {
                        header: (cell if cell.strip() else None)
                        for header, cell in zip(headers, cells)
                    }
                    missing = [header for header, value in fields.items() if value is None]
                    missing_by_column.update(missing)
                    row_hash = hashlib.sha256(
                        json.dumps(
                            cells,
                            ensure_ascii=False,
                            separators=(",", ":"),
                            allow_nan=False,
                        ).encode("utf-8")
                    ).hexdigest()
                    logical_key = f"{dataset_key}:unresolved:{row_hash}"
                    version_key = f"sha256:{row_hash}"
                    if not deduplicator.add(logical_key, version_key):
                        audit["duplicate_rows_skipped"] = int(audit["duplicate_rows_skipped"]) + 1
                        continue

                    payload = source_row_payload(
                        fields=fields,
                        source_name=source.name,
                        source_sha256=source_sha256,
                        row_number=row_number,
                        line_number=line_number,
                        missing_columns=missing,
                    )
                    writer.writerow(
                        {
                            "dataset_key": dataset_key,
                            "logical_record_key": logical_key,
                            "version_key": version_key,
                            "record_kind": "document",
                            "data_mode": "archive",
                            "observed_time_quality": "unknown",
                            "payload": payload,
                            "content_sha256": row_hash,
                            "quality_flags": "{time_unknown,geometry_missing,extra_field_unverified}",
                            "normalization_version": NORMALIZATION_VERSION,
                        }
                    )
                    audit["exported_records"] = int(audit["exported_records"]) + 1

        final_stat = source.stat()
        final_identity = (final_stat.st_size, final_stat.st_mtime_ns, final_stat.st_ctime_ns, final_stat.st_ino)
        if final_identity != initial_stat or final_stat.st_size != source_bytes:
            raise RuntimeError(f"{source.name} changed while being converted")
        temporary_output.replace(output)
    except (csv.Error, OSError, ValueError, RuntimeError) as exc:
        temporary_output.unlink(missing_ok=True)
        audit["error"] = type(exc).__name__
        audit["rejection_reasons"] = dict(sorted(rejected_reasons.items()))
        audit["missing_values_by_column"] = dict(sorted(missing_by_column.items()))
        write_audit(output.with_suffix(".audit.json"), audit)
        raise
    finally:
        deduplicator.close()

    audit["rejection_reasons"] = dict(sorted(rejected_reasons.items()))
    audit["missing_values_by_column"] = dict(sorted(missing_by_column.items()))
    audit["generated_at_utc"] = datetime.now(timezone.utc).isoformat()
    write_audit(output.with_suffix(".audit.json"), audit)
    return audit


def write_audit(path: Path, audit: dict[str, object]) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(audit, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Export local CSV files as core.records-compatible staging CSVs"
    )
    parser.add_argument(
        "--input",
        type=Path,
        action="append",
        help="Source CSV (repeatable); by default, convert root-level CSVs except *_newschema.csv",
    )
    parser.add_argument("--output-dir", type=Path, help="Output directory (default: repository root)")
    return parser.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    repo_root = Path(__file__).resolve().parents[1]
    output_dir = (args.output_dir or repo_root).resolve()
    sources = [path.resolve(strict=True) for path in args.input] if args.input else sorted(
        path for path in repo_root.glob("*.csv") if not path.stem.endswith("_newschema")
    )
    failures = 0
    for source in sources:
        output = output_dir / f"{source.stem}_newschema.csv"
        if source == output.resolve():
            print(f"Skipping output file as an input: {source.name}", file=sys.stderr)
            continue
        try:
            audit = export_one(source, output)
        except Exception as exc:
            failures += 1
            print(f"Conversion failed for {source.name} ({type(exc).__name__})", file=sys.stderr)
            continue
        print(
            f"{source.name}: {audit['source_rows']} source, "
            f"{audit['exported_records']} exported, {audit['rejected_rows']} rejected, "
            f"{audit['duplicate_rows_skipped']} duplicates -> {output.name}"
        )
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
