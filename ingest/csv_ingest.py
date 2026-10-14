"""Reusable streaming CSV ingestion primitives for the MHash evidence schema."""

from __future__ import annotations

import csv
import hashlib
import json
import math
import os
import tempfile
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterator, Optional, Sequence, Union

ADAPTER_VERSION = "csv-ingest-v1"
DEFAULT_CHUNK_SIZE = 500
MAX_CSV_FIELD_SIZE = 10 * 1024 * 1024


@dataclass(frozen=True)
class SourceRow:
    row_number: int
    line_number: int
    fields: dict[str, Optional[str]]
    identity_reference: Optional[str]
    logical_record_key: str
    version_key: str
    content_sha256: str
    missing_columns: tuple[str, ...]
    invalid_columns: tuple[str, ...]
    quality_flags: tuple[str, ...]


@dataclass(frozen=True)
class RejectedRow:
    row_number: int
    line_number: int
    reason_code: str


@dataclass
class CsvAudit:
    input_path: str
    dataset: str
    adapter: str
    adapter_version: str = ADAPTER_VERSION
    file_sha256: Optional[str] = None
    file_bytes: Optional[int] = None
    source_rows: int = 0
    accepted_rows: int = 0
    rejected_rows: int = 0
    duplicate_rows_in_file: int = 0
    duplicate_reasons: Counter[str] = field(default_factory=Counter)
    rejection_reasons: Counter[str] = field(default_factory=Counter)
    missing_by_column: Counter[str] = field(default_factory=Counter)
    invalid_by_column: Counter[str] = field(default_factory=Counter)
    zero_by_column: Counter[str] = field(default_factory=Counter)
    category_counts: dict[str, Counter[str]] = field(default_factory=lambda: defaultdict(Counter))
    category_overflow: Counter[str] = field(default_factory=Counter)
    date_coverage: dict[str, dict[str, Any]] = field(default_factory=dict)
    coordinate_coverage: dict[str, int] = field(default_factory=dict)
    records_inserted: int = 0
    records_skipped: int = 0
    records_versioned: int = 0
    claims_inserted: int = 0
    claims_skipped: int = 0
    transaction_status: str = "not_attempted"
    errors: list[dict[str, str]] = field(default_factory=list)
    source_columns: list[str] = field(default_factory=list)
    mapping_notes: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "report_version": "csv-ingestion-audit-v1",
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "input": {
                "path": self.input_path,
                "dataset_key": self.dataset,
                "sha256": self.file_sha256,
                "byte_size": self.file_bytes,
            },
            "adapter": {"key": self.adapter, "version": self.adapter_version},
            "rows": {
                "source": self.source_rows,
                "accepted": self.accepted_rows,
                "rejected": self.rejected_rows,
                "duplicates_within_file": self.duplicate_rows_in_file,
                "rejection_reasons": dict(sorted(self.rejection_reasons.items())),
                "duplicate_reasons": dict(sorted(self.duplicate_reasons.items())),
            },
            "database": {
                "records_inserted": self.records_inserted,
                "records_skipped": self.records_skipped,
                "records_versioned": self.records_versioned,
                "claims_inserted": self.claims_inserted,
                "claims_skipped": self.claims_skipped,
                "transaction_status": self.transaction_status,
            },
            "coverage": {
                "missing_values_by_column": dict(sorted(self.missing_by_column.items())),
                "invalid_values_by_column": dict(sorted(self.invalid_by_column.items())),
                "explicit_numeric_zero_by_column": dict(sorted(self.zero_by_column.items())),
                "reported_categories": {
                    column: {
                        "counts": dict(sorted(counts.items())),
                        "other_count": self.category_overflow[column],
                    }
                    for column, counts in sorted(self.category_counts.items())
                },
                "date_fields": self.date_coverage,
                "coordinates": self.coordinate_coverage,
            },
            "source_columns": self.source_columns,
            "mapping": self.mapping_notes,
            "errors": self.errors,
        }


class RowDeduplicator:
    """Disk-backed uniqueness tracking so duplicate detection does not grow RAM with file size."""

    def __init__(self) -> None:
        self._temp = tempfile.NamedTemporaryFile(prefix="mhash-ingest-", suffix=".sqlite", delete=False)
        self._path = self._temp.name
        self._temp.close()
        self._conn = sqlite3.connect(self._path)
        self._conn.execute("PRAGMA journal_mode=OFF")
        self._conn.execute("PRAGMA synchronous=OFF")
        self._conn.execute(
            "CREATE TABLE seen (logical_key TEXT NOT NULL, version_key TEXT NOT NULL, "
            "PRIMARY KEY (logical_key, version_key)) WITHOUT ROWID"
        )
        self._closed = False

    def add(self, logical_key: str, version_key: str) -> bool:
        cursor = self._conn.execute(
            "INSERT OR IGNORE INTO seen(logical_key, version_key) VALUES (?, ?)",
            (logical_key, version_key),
        )
        return cursor.rowcount == 1

    def close(self) -> None:
        if not self._closed:
            self._conn.close()
            os.unlink(self._path)
            self._closed = True


def file_sha256(path: Path) -> tuple[str, int, tuple[int, int, int, int]]:
    digest = hashlib.sha256()
    size = 0
    before = path.stat()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
            size += len(chunk)
    return digest.hexdigest(), size, (
        before.st_size,
        before.st_mtime_ns,
        before.st_ctime_ns,
        before.st_ino,
    )


def normalize_headers(raw_headers: Sequence[str]) -> list[str]:
    headers = [
        name.strip() if name.strip() else f"_unnamed_{index + 1}"
        for index, name in enumerate(raw_headers)
    ]
    if not headers:
        raise ValueError("CSV has no header row")
    duplicates = sorted({name for name in headers if headers.count(name) > 1})
    if duplicates:
        raise ValueError(f"CSV has duplicate column names: {', '.join(duplicates[:10])}")
    return headers


def parse_source_date(value: str) -> tuple[bool, bool]:
    """Return (parseable date/time, explicit timezone); do not attach a timezone."""
    parseable, timezone_explicit, _ = parse_source_date_details(value)
    return parseable, timezone_explicit


def parse_source_date_details(value: str) -> tuple[bool, bool, Optional[str]]:
    """Classify a supplied format without assigning an implicit timezone."""
    text = value.strip()
    if not text:
        return False, False, None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            date.fromisoformat(text)
            return True, False, "iso8601-date"
        except ValueError:
            formats = (
                ("%d-%m-%Y %H:%M:%S", "dd-mm-yyyy hh:mm:ss"),
                ("%d-%m-%Y %H:%M", "dd-mm-yyyy hh:mm"),
                ("%d-%m-%Y", "dd-mm-yyyy"),
                ("%m/%d/%Y %I:%M:%S %p", "mm/dd/yyyy hh:mm:ss am/pm"),
                ("%m/%d/%Y %H:%M:%S", "mm/dd/yyyy hh:mm:ss"),
                ("%m/%d/%Y %H:%M", "mm/dd/yyyy hh:mm"),
                ("%m/%d/%Y", "mm/dd/yyyy"),
                ("%m/%d/%y", "mm/dd/yy"),
            )
            for fmt, label in formats:
                try:
                    datetime.strptime(text, fmt)
                    return True, False, label
                except ValueError:
                    pass
            return False, False, None
    timezone_explicit = parsed.tzinfo is not None and parsed.utcoffset() is not None
    if "T" not in text and " " not in text:
        return True, timezone_explicit, "iso8601-date"
    return True, timezone_explicit, (
        "iso8601-datetime-with-timezone" if timezone_explicit else "iso8601-datetime-naive"
    )


def parse_finite_number(value: str) -> Optional[float]:
    try:
        number = float(value.strip())
    except (ValueError, AttributeError):
        return None
    return number if math.isfinite(number) else None


def _row_identity(reference: Optional[str], content_hash: str) -> tuple[str, str]:
    version_key = f"sha256:{content_hash}"
    return f"ics209:unresolved:{content_hash}", version_key


def iter_csv_rows(
    path: Path,
    audit: CsvAudit,
    *,
    identity_column: str,
    numeric_columns: set[str],
    category_columns: set[str],
    date_columns: set[str],
    coordinate_columns: tuple[str, str],
    limit: Optional[int] = None,
    deduplicator: Optional[RowDeduplicator] = None,
) -> Iterator[Union[SourceRow, RejectedRow]]:
    csv.field_size_limit(MAX_CSV_FIELD_SIZE)
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        try:
            headers = normalize_headers(next(reader))
        except StopIteration as exc:
            raise ValueError("CSV is empty") from exc
        audit.source_columns = headers
        audit.date_coverage = {
            column: {
                "present": 0,
                "missing": 0,
                "parseable": 0,
                "invalid": 0,
                "timezone_explicit": 0,
                "format_counts": {},
            }
            for column in date_columns if column in headers
        }
        latitude_column, longitude_column = coordinate_columns
        audit.coordinate_coverage = {
            "rows_with_both_values": 0,
            "rows_with_missing_component": 0,
            "rows_with_unparseable_component": 0,
            "rows_out_of_geographic_bounds": 0,
            "crs_confirmed": 0,
            "geometry_created": 0,
        }
        if deduplicator is None:
            deduplicator = RowDeduplicator()
            close_deduplicator = True
        else:
            close_deduplicator = False
        try:
            row_number = 0
            while limit is None or row_number < limit:
                try:
                    cells = next(reader)
                except StopIteration:
                    break
                except csv.Error as exc:
                    audit.source_rows += 1
                    audit.rejected_rows += 1
                    audit.rejection_reasons["csv_syntax_error"] += 1
                    audit.errors.append(
                        {
                            "type": "csv_syntax_error",
                            "physical_line": str(reader.line_num),
                        }
                    )
                    raise ValueError(
                        f"Malformed CSV syntax at or near physical line {reader.line_num}"
                    ) from exc
                row_number += 1
                audit.source_rows += 1
                line_number = reader.line_num
                if len(cells) != len(headers):
                    audit.rejected_rows += 1
                    reason = "field_count_mismatch"
                    audit.rejection_reasons[reason] += 1
                    yield RejectedRow(row_number, line_number, "CSV_FIELD_COUNT_MISMATCH")
                    continue

                fields = {
                    header: (cell if cell.strip() else None)
                    for header, cell in zip(headers, cells)
                }
                missing = tuple(name for name, value in fields.items() if value is None)
                audit.missing_by_column.update(missing)

                invalid: set[str] = set()
                for column in numeric_columns.intersection(headers):
                    value = fields[column]
                    if value is None:
                        continue
                    number = parse_finite_number(value)
                    if number is None:
                        audit.invalid_by_column[column] += 1
                        invalid.add(column)
                    elif number == 0:
                        audit.zero_by_column[column] += 1

                for column in category_columns.intersection(headers):
                    value = fields[column]
                    if value is None:
                        continue
                    counts = audit.category_counts[column]
                    if value in counts or len(counts) < 100:
                        counts[value] += 1
                    else:
                        audit.category_overflow[column] += 1

                for column, coverage in audit.date_coverage.items():
                    value = fields[column]
                    if value is None:
                        coverage["missing"] += 1
                        continue
                    coverage["present"] += 1
                    parseable, explicit_timezone, format_name = parse_source_date_details(value)
                    if parseable:
                        coverage["parseable"] += 1
                        coverage["timezone_explicit"] += int(explicit_timezone)
                        format_counts = coverage["format_counts"]
                        format_counts[format_name] = format_counts.get(format_name, 0) + 1
                    else:
                        coverage["invalid"] += 1
                        audit.invalid_by_column[column] += 1
                        invalid.add(column)

                latitude, longitude = fields.get(latitude_column), fields.get(longitude_column)
                lat_num = parse_finite_number(latitude) if latitude is not None else None
                lon_num = parse_finite_number(longitude) if longitude is not None else None
                if latitude is None or longitude is None:
                    audit.coordinate_coverage["rows_with_missing_component"] += 1
                supplied_unparseable = (
                    (latitude is not None and lat_num is None)
                    or (longitude is not None and lon_num is None)
                )
                if supplied_unparseable:
                    audit.coordinate_coverage["rows_with_unparseable_component"] += 1
                    if latitude is not None and lat_num is None:
                        if latitude_column not in invalid:
                            audit.invalid_by_column[latitude_column] += 1
                            invalid.add(latitude_column)
                    if longitude is not None and lon_num is None:
                        if longitude_column not in invalid:
                            audit.invalid_by_column[longitude_column] += 1
                            invalid.add(longitude_column)

                out_of_bounds = False
                if lat_num is not None and not -90 <= lat_num <= 90:
                    if latitude_column not in invalid:
                        audit.invalid_by_column[latitude_column] += 1
                        invalid.add(latitude_column)
                    out_of_bounds = True
                if lon_num is not None and not -180 <= lon_num <= 180:
                    if longitude_column not in invalid:
                        audit.invalid_by_column[longitude_column] += 1
                        invalid.add(longitude_column)
                    out_of_bounds = True
                if out_of_bounds:
                    audit.coordinate_coverage["rows_out_of_geographic_bounds"] += 1
                if latitude is not None and longitude is not None and lat_num is not None and lon_num is not None:
                    if not out_of_bounds:
                        audit.coordinate_coverage["rows_with_both_values"] += 1

                canonical_source_row = json.dumps(
                    cells, ensure_ascii=False, separators=(",", ":"), allow_nan=False
                ).encode("utf-8")
                content_hash = hashlib.sha256(canonical_source_row).hexdigest()
                raw_reference = fields.get(identity_column)
                identity_reference = raw_reference.strip() if raw_reference else None
                logical_key, version_key = _row_identity(None, content_hash)
                if not deduplicator.add(logical_key, version_key):
                    audit.duplicate_rows_in_file += 1
                    audit.duplicate_reasons["same_logical_key_and_content"] += 1
                    continue

                quality_flags = ["time_unknown"]
                audit.accepted_rows += 1
                yield SourceRow(
                    row_number=row_number,
                    line_number=line_number,
                    fields=fields,
                    identity_reference=identity_reference,
                    logical_record_key=logical_key,
                    version_key=version_key,
                    content_sha256=content_hash,
                    missing_columns=missing,
                    invalid_columns=tuple(sorted(invalid)),
                    quality_flags=tuple(quality_flags),
                )
        finally:
            if close_deduplicator:
                deduplicator.close()


def write_audit(path: Path, audit: CsvAudit) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(audit.to_dict(), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def load_db_config(repo_root: Path) -> dict[str, str]:
    """Read the repository's .env settings without ever logging credential values."""
    values: dict[str, str] = {}
    env_path = repo_root / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            key, value = stripped.split("=", 1)
            values[key.strip()] = value.strip().strip("'\"")
    for key in ("FT_DB_NAME", "FT_DB_OWNER", "FT_DB_PASSWORD", "FT_DB_PORT", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE"):
        if key in os.environ:
            values[key] = os.environ[key]
    config = {
        "host": values.get("PGHOST", "127.0.0.1"),
        "port": values.get("PGPORT", values.get("FT_DB_PORT", "55432")),
        "dbname": values.get("PGDATABASE", values.get("FT_DB_NAME", "fftrust")),
        "user": values.get("PGUSER", values.get("FT_DB_OWNER", "ft_owner")),
        "password": values.get("PGPASSWORD", values.get("FT_DB_PASSWORD", "")),
    }
    if not config["password"]:
        raise ValueError("Database password is missing; set FT_DB_PASSWORD in .env or the environment")
    return config


def connect_database(repo_root: Path):
    try:
        import psycopg as driver
    except ImportError as exc:
        try:
            import psycopg2 as driver
        except ImportError:
            raise RuntimeError(
                "A PostgreSQL driver is required only for --apply; install requirements-ingest.txt"
            ) from exc
    return driver.connect(**load_db_config(repo_root))


def import_records(
    connection: Any,
    *,
    dataset_key: str,
    raw_object_sha256: str,
    file_bytes: int,
    storage_uri: str,
    rows: Iterator[Union[SourceRow, RejectedRow]],
    audit: CsvAudit,
    chunk_size: int,
    started_at: datetime,
) -> None:
    """Write raw provenance and records atomically; claims are intentionally absent for this adapter."""
    from datetime import timezone

    with connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT dataset_id, data_mode FROM core.datasets WHERE dataset_key = %s",
                (dataset_key,),
            )
            catalog_row = cursor.fetchone()
            if catalog_row is None:
                raise ValueError(f"Dataset {dataset_key!r} is not registered in core.datasets")
            dataset_id, data_mode = catalog_row
            if data_mode != "archive":
                raise ValueError(
                    f"Dataset {dataset_key!r} has data_mode {data_mode!r}; this historical CSV adapter requires 'archive'"
                )

            cursor.execute(
                """
                INSERT INTO raw.objects(dataset_id, sha256, byte_size, media_type, storage_uri)
                VALUES (%s, %s, %s, 'text/csv', %s)
                ON CONFLICT (dataset_id, sha256) DO NOTHING
                """,
                (dataset_id, raw_object_sha256, file_bytes, storage_uri),
            )
            cursor.execute(
                "SELECT object_id FROM raw.objects WHERE dataset_id = %s AND sha256 = %s",
                (dataset_id, raw_object_sha256),
            )
            object_row = cursor.fetchone()
            if object_row is None:
                raise RuntimeError("Raw object could not be resolved after insert")
            raw_object_id = object_row[0]

            batch: list[SourceRow] = []

            def flush() -> None:
                for row in batch:
                    payload = {
                        "source_fields": row.fields,
                        "_ingest": {
                            "dataset_key": dataset_key,
                            "raw_object_sha256": raw_object_sha256,
                            "adapter": audit.adapter,
                            "adapter_version": audit.adapter_version,
                            "source_row_number": row.row_number,
                            "source_line_number": row.line_number,
                            "source_row_reference": row.identity_reference,
                            "identity_method": "deterministic_content_identity_unresolved",
                            "missing_columns": row.missing_columns,
                            "invalid_columns": row.invalid_columns,
                            "observed_time_status": "unknown",
                            "coordinate_status": "not_mapped_crs_unverified",
                        },
                    }
                    previous_sql = """
                      WITH prior AS (
                        SELECT EXISTS (
                          SELECT 1 FROM core.records
                          WHERE dataset_id = %s AND logical_record_key = %s
                        ) AS has_prior
                      ), inserted AS (
                        INSERT INTO core.records(
                          dataset_id, raw_object_id, logical_record_key, version_key,
                          record_kind, data_mode, observed_time_quality, payload,
                          content_sha256, quality_flags, normalization_version
                        )
                        VALUES (%s, %s, %s, %s, 'document', 'archive', 'unknown',
                                %s::jsonb, %s, %s, %s)
                        ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING
                        RETURNING record_id
                      )
                      SELECT inserted.record_id, prior.has_prior FROM inserted CROSS JOIN prior
                    """
                    cursor.execute(
                        previous_sql,
                        (
                            dataset_id,
                            row.logical_record_key,
                            dataset_id,
                            raw_object_id,
                            row.logical_record_key,
                            row.version_key,
                            json.dumps(payload, ensure_ascii=False, allow_nan=False),
                            row.content_sha256,
                            list(row.quality_flags),
                            audit.adapter_version,
                        ),
                    )
                    result = cursor.fetchone()
                    if result is None:
                        audit.records_skipped += 1
                    else:
                        audit.records_inserted += 1
                        if result[1]:
                            audit.records_versioned += 1
                batch.clear()

            for row in rows:
                if isinstance(row, RejectedRow):
                    flush()
                    cursor.execute(
                        """
                        INSERT INTO raw.quarantine(dataset_id, object_id, locator, reason_code)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (dataset_id, raw_object_id, f"csv-row:{row.row_number}", row.reason_code),
                    )
                    continue
                batch.append(row)
                if len(batch) >= chunk_size:
                    flush()
            if batch:
                flush()

            cursor.execute(
                """
                INSERT INTO raw.collection_events(
                  dataset_id, object_id, attempt_started_at, attempt_finished_at,
                  outcome, bytes_received, record_count, adapter_version,
                  error_class, error_detail
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    dataset_id,
                    raw_object_id,
                    started_at,
                    datetime.now(timezone.utc),
                    "parse_error" if audit.rejected_rows else "success",
                    file_bytes,
                    audit.source_rows,
                    audit.adapter_version,
                    "MalformedCsvRows" if audit.rejected_rows else None,
                    f"{audit.rejected_rows} structurally malformed CSV row(s) quarantined"
                    if audit.rejected_rows
                    else None,
                )
            )
            audit.transaction_status = "committed"


def summary_text(audit: CsvAudit) -> str:
    return (
        f"Rows: {audit.source_rows} source, {audit.accepted_rows} accepted, "
        f"{audit.rejected_rows} rejected, {audit.duplicate_rows_in_file} duplicate(s) within file; "
        f"records: {audit.records_inserted} inserted, {audit.records_skipped} skipped, "
        f"{audit.records_versioned} versioned; claims: {audit.claims_inserted} inserted, "
        f"{audit.claims_skipped} skipped; transaction: {audit.transaction_status}."
    )
