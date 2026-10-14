"""Validate and load *_newschema.csv staging files into core.records."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from pathlib import PurePosixPath
from typing import Any, Optional
from urllib.parse import quote

from ingest.csv_ingest import (
    MAX_CSV_FIELD_SIZE,
    RowDeduplicator,
    connect_database,
    file_sha256,
    write_audit,
)
from ingest.export_csv_newschema import NORMALIZATION_VERSION, RECORD_COLUMNS

SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
VALID_TIME_QUALITIES = {"exact", "interval", "inferred", "unknown"}
INSERT_COLUMNS = (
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
PLACEHOLDER_ORG_KEY = "unverified-local-csv-source"
PLACEHOLDER_ORG_NAME = "Unverified local CSV source"
PLACEHOLDER_ORG_NOTES = (
    "Administrative placeholder only. It is not the verified publisher or producer, "
    "does not establish authority, and does not establish source independence."
)


@dataclass
class ImportAudit:
    report_path: Path
    files: list[dict[str, Any]] = field(default_factory=list)
    source_rows: int = 0
    accepted_rows: int = 0
    rejected_rows: int = 0
    duplicate_rows: int = 0
    inserted_records: int = 0
    skipped_records: int = 0
    claims_inserted: int = 0
    missing_datasets: list[str] = field(default_factory=list)
    created_dataset_registrations: list[str] = field(default_factory=list)
    transaction_status: str = "dry_run"
    errors: list[dict[str, str]] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "report_version": "newschema-import-audit-v1",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "mode": self.transaction_status,
            "rows": {
                "source": self.source_rows,
                "accepted": self.accepted_rows,
                "rejected": self.rejected_rows,
                "duplicates_within_inputs": self.duplicate_rows,
            },
            "database": {
                "records_inserted": self.inserted_records,
                "records_skipped": self.skipped_records,
                "claims_inserted": self.claims_inserted,
                "missing_dataset_registrations": self.missing_datasets,
                "created_dataset_registrations": self.created_dataset_registrations,
                "unverified_registrations_planned": (
                    sorted(
                        key
                        for file_report in self.files
                        for key in file_report["dataset_keys"]
                    )
                    if self.transaction_status == "dry_run_registration_planned"
                    else []
                ),
                "transaction_status": self.transaction_status,
            },
            "files": self.files,
            "errors": self.errors,
        }

    def to_dict(self) -> dict[str, Any]:
        return self.as_dict()


def _parse_flags(value: str) -> list[str]:
    if not value.startswith("{") or not value.endswith("}"):
        raise ValueError("quality_flags must use PostgreSQL text-array CSV representation")
    content = value[1:-1]
    flags = [] if not content else content.split(",")
    if any(not flag or not re.fullmatch(r"[a-z0-9_]+", flag) for flag in flags):
        raise ValueError("quality_flags contains an invalid flag")
    return flags


def _validate_record(row: dict[str, str]) -> tuple[str, str, dict[str, Any], list[str]]:
    dataset_key = row["dataset_key"]
    logical_key = row["logical_record_key"]
    version_key = row["version_key"]
    if not dataset_key or len(dataset_key) > 128:
        raise ValueError("invalid_dataset_key")
    if not logical_key or len(logical_key) > 512:
        raise ValueError("invalid_logical_record_key")
    if not version_key or len(version_key) > 512:
        raise ValueError("invalid_version_key")
    if row["record_kind"] != "document":
        raise ValueError("unsupported_record_kind")
    if row["data_mode"] != "archive":
        raise ValueError("unsupported_data_mode")
    if row["observed_time_quality"] not in VALID_TIME_QUALITIES:
        raise ValueError("invalid_observed_time_quality")
    if row["observed_time_quality"] == "unknown" and (
        row["observed_start"] or row["observed_end"]
    ):
        raise ValueError("unknown_observation_time_must_be_null")
    if row["observed_time_quality"] != "unknown" and (
        not row["observed_start"] or not row["observed_end"]
    ):
        raise ValueError("known_observation_time_requires_start_and_end")
    if not SHA256_PATTERN.fullmatch(row["content_sha256"]):
        raise ValueError("invalid_content_sha256")
    if row["normalization_version"] != NORMALIZATION_VERSION:
        raise ValueError("unsupported_normalization_version")
    payload = json.loads(row["payload"])
    if not isinstance(payload, dict) or not isinstance(payload.get("source_fields"), dict):
        raise ValueError("invalid_source_payload")
    ingest_meta = payload.get("_ingest")
    if not isinstance(ingest_meta, dict) or not SHA256_PATTERN.fullmatch(
        str(ingest_meta.get("source_file_sha256", ""))
    ):
        raise ValueError("invalid_ingest_provenance")
    flags = _parse_flags(row["quality_flags"])
    return dataset_key, logical_key, payload, flags


def _validate_file(
    path: Path,
    audit: ImportAudit,
    deduplicator: RowDeduplicator,
) -> dict[str, Any]:
    sha256, byte_size, initial_stat = file_sha256(path)
    file_report: dict[str, Any] = {
        "file": path.name,
        "sha256": sha256,
        "byte_size": byte_size,
        "source_rows": 0,
        "accepted_rows": 0,
        "rejected_rows": 0,
        "duplicates": 0,
        "rejection_reasons": {},
        "dataset_keys": [],
        "source_manifest": {},
    }
    reasons: Counter[str] = Counter()
    dataset_keys: set[str] = set()
    source_manifest: dict[str, str] = {}
    csv.field_size_limit(MAX_CSV_FIELD_SIZE)
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if reader.fieldnames is None or tuple(reader.fieldnames) != RECORD_COLUMNS:
            raise ValueError(f"{path.name}: header does not match the supported core.records staging format")
        for row_number, row in enumerate(reader, start=1):
            file_report["source_rows"] = row_number
            audit.source_rows += 1
            if None in row or any(value is None for value in row.values()):
                reasons["field_count_mismatch"] += 1
                file_report["rejected_rows"] += 1
                audit.rejected_rows += 1
                continue
            try:
                dataset_key, logical_key, payload, _ = _validate_record(row)
            except (ValueError, json.JSONDecodeError, TypeError) as exc:
                reason = str(exc) if str(exc) and str(exc).replace("_", "").isalnum() else "invalid_record"
                reasons[reason] += 1
                file_report["rejected_rows"] += 1
                audit.rejected_rows += 1
                continue
            ingest_meta = payload["_ingest"]
            source_name = str(ingest_meta.get("source_file", ""))
            source_hash = str(ingest_meta.get("source_file_sha256", ""))
            if not source_name or Path(source_name).name != source_name:
                reasons["invalid_source_filename"] += 1
                file_report["rejected_rows"] += 1
                audit.rejected_rows += 1
                continue
            dataset_keys.add(dataset_key)
            source_manifest[source_name] = source_hash
            if not deduplicator.add(logical_key, row["version_key"]):
                file_report["duplicates"] += 1
                audit.duplicate_rows += 1
                continue
            file_report["accepted_rows"] += 1
            audit.accepted_rows += 1
    final_stat = path.stat()
    initial_identity = initial_stat
    final_identity = (
        final_stat.st_size,
        final_stat.st_mtime_ns,
        final_stat.st_ctime_ns,
        final_stat.st_ino,
    )
    if final_identity != initial_identity or final_stat.st_size != byte_size:
        raise RuntimeError(f"{path.name} changed during validation")
    file_report["dataset_keys"] = sorted(dataset_keys)
    if len(dataset_keys) > 1:
        raise ValueError(f"{path.name} contains multiple dataset keys")
    if len(source_manifest) > 1:
        raise ValueError(f"{path.name} references multiple original source files")
    file_report["source_manifest"] = source_manifest
    file_report["rejection_reasons"] = dict(sorted(reasons.items()))
    audit.files.append(file_report)
    return file_report


def _load_database_config(repo_root: Path, dataset_keys: set[str]) -> tuple[Any, dict[str, Any]]:
    connection = connect_database(repo_root)
    with connection.cursor() as cursor:
        cursor.execute(
            """
            SELECT d.dataset_key, d.dataset_id, d.data_mode
            FROM core.datasets d
            WHERE d.dataset_key = ANY(%s)
            """,
            (sorted(dataset_keys),),
        )
        found = {key: (dataset_id, mode) for key, dataset_id, mode in cursor.fetchall()}
    return connection, found


def _insert_file(
    connection: Any,
    *,
    path: Path,
    storage_root: PurePosixPath,
    file_report: dict[str, Any],
    dataset_catalog: dict[str, tuple[int, str]],
    audit: ImportAudit,
) -> None:
    file_hash = str(file_report["sha256"])
    file_bytes = int(file_report["byte_size"])
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        with connection.cursor() as cursor:
            dataset_key = next(iter(file_report["dataset_keys"]), None)
            if dataset_key is None:
                return
            dataset_id, mode = dataset_catalog[dataset_key]
            if mode != "archive":
                raise ValueError(f"Dataset {dataset_key!r} is not registered as archive")
            cursor.execute(
                """
                INSERT INTO raw.objects(dataset_id, sha256, byte_size, media_type, storage_uri, response_meta)
                VALUES (%s, %s, %s, 'text/csv', %s, %s::jsonb)
                ON CONFLICT (dataset_id, sha256) DO NOTHING
                """,
                (
                    dataset_id,
                    file_hash,
                    file_bytes,
                    "file://" + quote((storage_root / path.name).as_posix(), safe="/"),
                    json.dumps(
                        {
                            "adapter": "load_newschema",
                            "normalization_version": NORMALIZATION_VERSION,
                            "staging_filename": path.name,
                            "original_source_manifest": file_report["source_manifest"],
                        }
                    ),
                ),
            )
            cursor.execute(
                "SELECT object_id FROM raw.objects WHERE dataset_id = %s AND sha256 = %s",
                (dataset_id, file_hash),
            )
            raw_object_id = cursor.fetchone()[0]
            rejected_seen = 0
            for row_number, row in enumerate(reader, start=1):
                if None in row or any(value is None for value in row.values()):
                    cursor.execute(
                        """
                        INSERT INTO raw.quarantine(dataset_id, object_id, locator, reason_code)
                        VALUES (%s, %s, %s, 'CSV_FIELD_COUNT_MISMATCH')
                        """,
                        (dataset_id, raw_object_id, f"csv-row:{row_number}"),
                    )
                    rejected_seen += 1
                    continue
                try:
                    row_dataset_key, logical_key, payload, quality_flags = _validate_record(row)
                except (ValueError, json.JSONDecodeError, TypeError):
                    cursor.execute(
                        """
                        INSERT INTO raw.quarantine(dataset_id, object_id, locator, reason_code)
                        VALUES (%s, %s, %s, 'INVALID_STAGING_RECORD')
                        """,
                        (dataset_id, raw_object_id, f"csv-row:{row_number}"),
                    )
                    rejected_seen += 1
                    continue
                if row_dataset_key != dataset_key:
                    raise ValueError(f"{path.name} contains multiple dataset keys")
                record_values = {
                    column: (row[column] or None)
                    for column in INSERT_COLUMNS
                }
                record_values["raw_object_id"] = raw_object_id
                record_values["payload"] = json.dumps(payload, ensure_ascii=False, allow_nan=False)
                record_values["quality_flags"] = quality_flags
                placeholders = []
                for column in INSERT_COLUMNS:
                    if column == "payload":
                        placeholders.append("%s::jsonb")
                    else:
                        placeholders.append("%s")
                sql = f"""
                    INSERT INTO core.records(dataset_id, {", ".join(INSERT_COLUMNS)})
                    VALUES (%s, {", ".join(placeholders)})
                    ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING
                    RETURNING record_id
                """
                cursor.execute(
                    sql,
                    [dataset_id] + [record_values[column] for column in INSERT_COLUMNS],
                )
                if cursor.fetchone() is None:
                    audit.skipped_records += 1
                else:
                    audit.inserted_records += 1
            cursor.execute(
                """
                INSERT INTO raw.collection_events(
                  dataset_id, object_id, attempt_started_at, attempt_finished_at,
                  outcome, bytes_received, record_count, adapter_version, error_class, error_detail
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    dataset_id,
                    raw_object_id,
                    datetime.now(timezone.utc),
                    datetime.now(timezone.utc),
                    "parse_error" if rejected_seen else "success",
                    file_bytes,
                    int(file_report["source_rows"]),
                    NORMALIZATION_VERSION,
                    "InvalidStagingRows" if rejected_seen else None,
                    f"{rejected_seen} invalid staging row(s) quarantined" if rejected_seen else None,
                ),
            )


def _register_unverified_datasets(
    cursor: Any,
    file_reports: list[dict[str, Any]],
) -> dict[str, tuple[int, str]]:
    cursor.execute(
        """
        INSERT INTO core.organizations(org_key, name, kind, authority_class, notes)
        VALUES (%s, %s, 'other', 'unassessed', %s)
        ON CONFLICT (org_key) DO NOTHING
        """,
        (PLACEHOLDER_ORG_KEY, PLACEHOLDER_ORG_NAME, PLACEHOLDER_ORG_NOTES),
    )
    cursor.execute(
        """
        SELECT org_id, name, authority_class, notes
        FROM core.organizations WHERE org_key = %s
        """,
        (PLACEHOLDER_ORG_KEY,),
    )
    org_id, name, authority_class, notes = cursor.fetchone()
    if (
        name != PLACEHOLDER_ORG_NAME
        or authority_class != "unassessed"
        or notes != PLACEHOLDER_ORG_NOTES
    ):
        raise ValueError("The unverified placeholder organization key is already used by another organization")

    registered: dict[str, tuple[int, str]] = {}
    for file_report in file_reports:
        dataset_keys = file_report["dataset_keys"]
        if not dataset_keys:
            continue
        dataset_key = dataset_keys[0]
        source_manifest = file_report["source_manifest"]
        source_name, source_hash = next(iter(source_manifest.items()))
        dataset_notes = (
            f"Imported from local file {source_name} (SHA-256 {source_hash}). "
            "Publisher, producer, upstream lineage, mirror status, and source independence "
            "are unresolved. Publisher organization is an unverified administrative placeholder."
        )
        cursor.execute(
            """
            INSERT INTO core.datasets(
              dataset_key, title, publisher_org_id, data_mode, update_mode,
              timestamp_semantics, geographic_scope, historical_availability,
              requires_review, notes
            )
            VALUES (%s, %s, %s, 'archive', 'static_archive',
                    'Unknown; source time semantics are not verified',
                    'Unknown; source CRS/geographic scope are not verified',
                    'Unknown; no historical availability evidence',
                    true, %s)
            ON CONFLICT (dataset_key) DO NOTHING
            """,
            (dataset_key, source_name, org_id, dataset_notes),
        )
        cursor.execute(
            """
            SELECT dataset_id, publisher_org_id, data_mode, update_mode, requires_review, notes
            FROM core.datasets WHERE dataset_key = %s
            """,
            (dataset_key,),
        )
        dataset_id, publisher_org_id, data_mode, update_mode, requires_review, existing_notes = cursor.fetchone()
        if (
            publisher_org_id != org_id
            or data_mode != "archive"
            or update_mode != "static_archive"
            or not requires_review
            or existing_notes != dataset_notes
        ):
            raise ValueError(f"Dataset key {dataset_key!r} already has conflicting catalog metadata")
        registered[dataset_key] = (dataset_id, data_mode)
    return registered


def run(args: argparse.Namespace, repo_root: Path) -> ImportAudit:
    inputs = [path.resolve(strict=True) for path in args.input]
    if not inputs:
        raise ValueError("At least one --input file is required")
    report_path = args.report or (repo_root / "ingest" / "newschema-import-audit.json")
    audit = ImportAudit(report_path)
    deduplicator = RowDeduplicator()
    try:
        for path in inputs:
            _validate_file(path, audit, deduplicator)
        deduplicator.close()
        all_dataset_keys = {
            key for file_report in audit.files for key in file_report["dataset_keys"]
        }
        connection, dataset_catalog = _load_database_config(repo_root, all_dataset_keys)
        try:
            for dataset_key in sorted(all_dataset_keys):
                if dataset_key not in dataset_catalog:
                    audit.missing_datasets.append(dataset_key)
                elif dataset_catalog[dataset_key][1] != "archive":
                    audit.errors.append(
                        {"type": "InvalidDatasetMode", "dataset_key": dataset_key}
                    )
            if args.apply and (
                (audit.missing_datasets and not args.register_unverified_local_source)
                or audit.errors
            ):
                audit.transaction_status = "not_started_preflight_failed"
                raise ValueError(
                    "Apply blocked: every dataset must be registered as archive"
                )
            if args.apply:
                storage_root = PurePosixPath(args.storage_root)
                if not storage_root.is_absolute() or ".." in storage_root.parts:
                    raise ValueError("--storage-root must be a safe absolute container path")
                with connection:
                    if audit.missing_datasets and args.register_unverified_local_source:
                        with connection.cursor() as cursor:
                            dataset_catalog.update(_register_unverified_datasets(cursor, audit.files))
                        audit.created_dataset_registrations = sorted(audit.missing_datasets)
                        audit.missing_datasets.clear()
                    for path, file_report in zip(inputs, audit.files):
                        _insert_file(
                            connection,
                            path=path,
                            storage_root=storage_root,
                            file_report=file_report,
                            dataset_catalog=dataset_catalog,
                            audit=audit,
                        )
                audit.transaction_status = "committed"
            else:
                if audit.missing_datasets and args.register_unverified_local_source:
                    audit.transaction_status = "dry_run_registration_planned"
                elif audit.missing_datasets:
                    audit.transaction_status = "dry_run_blocked_missing_datasets"
                else:
                    audit.transaction_status = "dry_run"
        finally:
            connection.close()
    except Exception as exc:
        if args.apply and audit.transaction_status != "not_started_preflight_failed":
            audit.inserted_records = 0
            audit.skipped_records = 0
            audit.created_dataset_registrations = []
            audit.transaction_status = "rolled_back"
        elif audit.transaction_status != "not_started_preflight_failed":
            audit.transaction_status = "failed"
        audit.errors.append({"type": type(exc).__name__})
        write_audit(report_path, audit)
        raise
    finally:
        deduplicator.close()
    write_audit(report_path, audit)
    return audit


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Validate or load schema-shaped CSV staging files")
    parser.add_argument("--input", type=Path, action="append", required=True)
    parser.add_argument("--storage-root", default="/tmp/ingest")
    parser.add_argument("--report", type=Path)
    parser.add_argument(
        "--register-unverified-local-source",
        action="store_true",
        help="Register missing datasets against an unassessed, explicitly unverified placeholder publisher",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    return parser.parse_args(argv)


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    repo_root = Path(__file__).resolve().parents[1]
    try:
        audit = run(args, repo_root)
    except Exception as exc:
        print(f"Import failed ({type(exc).__name__}); see audit JSON.", file=sys.stderr)
        return 1
    print(
        f"Rows: {audit.source_rows} source, {audit.accepted_rows} valid, "
        f"{audit.rejected_rows} rejected, {audit.duplicate_rows} duplicate; "
        f"records: {audit.inserted_records} inserted, {audit.skipped_records} skipped; "
        f"status: {audit.transaction_status}"
    )
    if audit.missing_datasets:
        print(f"Unregistered dataset keys: {', '.join(audit.missing_datasets)}")
    print(f"Audit report: {audit.report_path}")
    return 0 if not audit.errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
