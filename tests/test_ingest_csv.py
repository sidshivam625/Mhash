"""Tests for the streaming CSV ingestion primitives and ICS-209 adapter."""

from __future__ import annotations

import tempfile
import unittest
import csv
import json
from pathlib import Path

from ingest.csv_ingest import CsvAudit, iter_csv_rows, parse_source_date
from ingest.export_csv_newschema import RECORD_COLUMNS, export_one
from ingest.load_newschema import ImportAudit, _validate_file
from ingest.ics209 import CATEGORY_COLUMNS, COORDINATE_COLUMNS, DATE_COLUMNS, IDENTITY_COLUMN, NUMERIC_COLUMNS


class TestCoreRecordCsvExport(unittest.TestCase):
    def test_export_preserves_source_fields_and_marks_unresolved_data(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source = root / "ICS_with_missing.csv"
            output = root / "ICS_with_missing_newschema.csv"
            source.write_text(
                "\ufeffINC209R_IDENTIFIER,ACRES,EDAMAGE\n"
                "R1,0,No Damage\n"
                "R2,,NA\n"
                "R1,0,No Damage\n"
                "malformed,row,with,extra\n",
                encoding="utf-8",
                newline="",
            )

            audit = export_one(source, output)

            with output.open("r", encoding="utf-8", newline="") as stream:
                rows = list(csv.DictReader(stream))
            first_payload = json.loads(rows[0]["payload"])
            second_payload = json.loads(rows[1]["payload"])
            self.assertEqual(tuple(rows[0].keys()), RECORD_COLUMNS)
            self.assertEqual(audit["source_rows"], 4)
            self.assertEqual(audit["exported_records"], 2)
            self.assertEqual(audit["rejected_rows"], 1)
            self.assertEqual(audit["duplicate_rows_skipped"], 1)
            self.assertEqual(rows[0]["dataset_key"], "ics209")
            self.assertEqual(rows[0]["record_kind"], "document")
            self.assertEqual(rows[0]["data_mode"], "archive")
            self.assertEqual(rows[0]["observed_time_quality"], "unknown")
            self.assertEqual(first_payload["source_fields"]["ACRES"], "0")
            self.assertEqual(first_payload["source_fields"]["EDAMAGE"], "No Damage")
            self.assertIsNone(second_payload["source_fields"]["ACRES"])
            self.assertEqual(second_payload["source_fields"]["EDAMAGE"], "NA")
            self.assertEqual(second_payload["_ingest"]["observation_time_status"], "unknown")
            self.assertEqual(
                second_payload["_ingest"]["missing_columns"],
                ["ACRES"],
            )
            self.assertEqual(rows[0]["observed_start"], "")
            self.assertTrue(output.with_suffix(".audit.json").exists())

    def test_malformed_csv_writes_audit_but_not_a_partial_export(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source = root / "bad.csv"
            output = root / "bad_newschema.csv"
            source.write_text('id,value\n"unterminated,0\n', encoding="utf-8")

            with self.assertRaisesRegex(ValueError, "Malformed CSV quoting"):
                export_one(source, output)

            audit = json.loads(output.with_suffix(".audit.json").read_text(encoding="utf-8"))
            self.assertFalse(output.exists())
            self.assertEqual(audit["source_rows"], 1)
            self.assertEqual(audit["rejected_rows"], 1)
            self.assertEqual(audit["rejection_reasons"]["csv_syntax_error"], 1)
            self.assertEqual(audit["error_physical_line"], 2)

    def test_staging_importer_validates_core_record_rows_and_counts_duplicates(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            source = root / "ICS_with_missing.csv"
            staging = root / "ICS_with_missing_newschema.csv"
            source.write_text(
                "INC209R_IDENTIFIER,ACRES\n"
                "R1,0\n"
                "R2,\n"
                "R1,0\n",
                encoding="utf-8",
                newline="",
            )
            export_one(source, staging)
            audit = ImportAudit(root / "audit.json")
            from ingest.csv_ingest import RowDeduplicator

            deduplicator = RowDeduplicator()
            try:
                result = _validate_file(staging, audit, deduplicator)
            finally:
                deduplicator.close()

            self.assertEqual(result["source_rows"], 2)
            self.assertEqual(result["accepted_rows"], 2)
            self.assertEqual(result["rejected_rows"], 0)
            self.assertEqual(audit.duplicate_rows, 0)
            self.assertEqual(result["dataset_keys"], ["ics209"])


class TestIcs209CsvIngestion(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.path = Path(self.temp_dir.name) / "sample.csv"
        self.path.write_text(
            "\ufeffINC209R_IDENTIFIER,ACRES,EDAMAGE,REPORT_FROM_DATE,POO_LATITUDE,POO_LONGITUDE,STATUS\n"
            "R1,0,No Damage,2025-01-01,34,-118,Active\n"
            "R2,,NA,not-a-date,91,not-a-number,Inactive\n"
            "R1,1,Minor,2025-01-01,34,-118,Active\n"
            "R1,0,No Damage,2025-01-01,34,-118,Active\n"
            "broken,row\n",
            encoding="utf-8",
            newline="",
        )
        self.audit = CsvAudit(str(self.path), "ics209", "ics209")

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def read_rows(self):
        return list(
            iter_csv_rows(
                self.path,
                self.audit,
                identity_column=IDENTITY_COLUMN,
                numeric_columns=NUMERIC_COLUMNS,
                category_columns=CATEGORY_COLUMNS,
                date_columns=DATE_COLUMNS,
                coordinate_columns=COORDINATE_COLUMNS,
            )
        )

    def test_bom_zero_missing_no_damage_and_literal_na_are_preserved(self) -> None:
        rows = self.read_rows()

        self.assertEqual(self.audit.source_columns[0], "INC209R_IDENTIFIER")
        self.assertEqual(rows[0].fields["ACRES"], "0")
        self.assertIsNone(rows[1].fields["ACRES"])
        self.assertEqual(rows[0].fields["EDAMAGE"], "No Damage")
        self.assertEqual(rows[1].fields["EDAMAGE"], "NA")
        self.assertEqual(self.audit.missing_by_column["ACRES"], 1)
        self.assertEqual(self.audit.zero_by_column["ACRES"], 2)
        self.assertEqual(self.audit.category_counts["EDAMAGE"]["No Damage"], 2)
        self.assertEqual(self.audit.category_counts["EDAMAGE"]["NA"], 1)

    def test_invalid_date_and_coordinates_are_flagged_without_rejecting_the_row(self) -> None:
        rows = self.read_rows()

        self.assertEqual(self.audit.accepted_rows, 3)
        self.assertEqual(self.audit.rejected_rows, 1)
        self.assertEqual(self.audit.invalid_by_column["REPORT_FROM_DATE"], 1)
        self.assertEqual(self.audit.invalid_by_column["POO_LATITUDE"], 1)
        self.assertEqual(self.audit.invalid_by_column["POO_LONGITUDE"], 1)
        self.assertIn("REPORT_FROM_DATE", rows[1].invalid_columns)
        self.assertIn("time_unknown", rows[0].quality_flags)
        self.assertEqual(self.audit.date_coverage["REPORT_FROM_DATE"]["timezone_explicit"], 0)
        self.assertEqual(self.audit.coordinate_coverage["geometry_created"], 0)
        self.assertEqual(self.audit.coordinate_coverage["rows_out_of_geographic_bounds"], 1)
        self.assertEqual(rows[0].fields["REPORT_FROM_DATE"], "2025-01-01")

    def test_content_change_uses_a_distinct_unresolved_identity_and_duplicates_are_detected(self) -> None:
        rows = self.read_rows()

        self.assertNotEqual(rows[0].version_key, rows[2].version_key)
        self.assertNotEqual(rows[0].logical_record_key, rows[2].logical_record_key)
        self.assertEqual(self.audit.duplicate_rows_in_file, 1)
        self.assertEqual(self.audit.duplicate_reasons["same_logical_key_and_content"], 1)

    def test_known_source_date_formats_are_audited_without_assigning_a_timezone(self) -> None:
        self.assertEqual(parse_source_date("19-09-2014 15:00"), (True, False))
        self.assertEqual(parse_source_date("14-06-1999"), (True, False))
        self.assertEqual(parse_source_date("06/22/1999"), (True, False))
        self.assertEqual(parse_source_date("2025-01-01T12:00:00Z"), (True, True))
        self.assertEqual(parse_source_date("05/19/199"), (False, False))

    def test_malformed_csv_syntax_is_reported_as_a_rejected_row(self) -> None:
        self.path.write_text("INC209R_IDENTIFIER,ACRES\n\"unterminated,0\n", encoding="utf-8")

        with self.assertRaisesRegex(ValueError, "Malformed CSV syntax"):
            self.read_rows()

        self.assertEqual(self.audit.source_rows, 1)
        self.assertEqual(self.audit.rejected_rows, 1)
        self.assertEqual(self.audit.rejection_reasons["csv_syntax_error"], 1)
        self.assertEqual(self.audit.errors[0]["physical_line"], "2")


if __name__ == "__main__":
    unittest.main()
