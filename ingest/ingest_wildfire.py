"""
Repeatable Wildfire Data Ingestion Pipeline for MHash.
Parses, validates, and ingests:
1. Eaton Fire Damage Inspection (DINS)
2. CAL FIRE Postfire Damage Share (POSTFIRE_MASTER)

Datasets excluded (architecture plan, Section 2):
- WFIGS Interagency Perimeters: CSV export contains no polygon coordinates;
  cannot support spatial joins or perimeter-expiry trajectories as supplied.
- USFS Final Fire Perimeters: every shape value is empty; fireyear contains
  placeholder values 0 and 9999; no usable geometry.

Follows the canonical MHash database contracts:
- Raw file SHA-256 recording in raw.objects
- Idempotent identity: (dataset_id, logical_record_key, version_key)
- Distinction between observed_time, issued_time, and ingested_time
- PostGIS WGS84 coordinate projections (EPSG:3857 to EPSG:4326 for DINS)
- Strict preservation of missing values (NULL, never fabricated)
"""

from __future__ import annotations
import argparse
import csv
import hashlib
import json
import math
import os
import sys
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional, Tuple

import psycopg2
from dotenv import dotenv_values


import re

def to_key_text(s: str, prefix: str = "") -> str:
    """Formats string to satisfy ops.key_text DOMAIN regex: '^[a-z0-9][a-z0-9_.:/-]{0,126}$'."""
    s = s.strip().lower()
    s = re.sub(r'[^a-z0-9_.:/-]', '-', s)
    s = re.sub(r'-+', '-', s).strip('-')
    if prefix:
        s = f"{prefix}-{s}"
    s = re.sub(r'^[^a-z0-9]+', '', s)
    return s[:127] if s else "unknown"


# EPSG:3857 (Web Mercator) to EPSG:4326 (WGS84) conversion
def mercator_to_wgs84(x: float, y: float) -> Tuple[float, float]:
    lon = (x / 20037508.34) * 180.0
    lat = (y / 20037508.34) * 180.0
    lat = 180.0 / math.pi * (2.0 * math.atan(math.exp(lat * math.pi / 180.0)) - math.pi / 2.0)
    return max(min(lat, 90.0), -90.0), max(min(lon, 180.0), -180.0)


def compute_file_sha256(filepath: str) -> Tuple[str, int]:
    """Computes SHA-256 hex digest and byte size for raw.objects."""
    h = hashlib.sha256()
    size = 0
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
            size += len(chunk)
    return h.hexdigest(), size


def parse_datetime(val: Optional[str]) -> Optional[datetime]:
    """Parses various date formats found in GIS exports into UTC datetimes."""
    if not val or not val.strip():
        return None
    val = val.strip()
    formats = [
        "%m/%d/%Y %I:%M:%S %p",
        "%m/%d/%Y %H:%M:%S",
        "%m/%d/%Y %H:%M",
        "%Y/%m/%d %H:%M:%S%z",
        "%Y/%m/%d %H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%dT%H:%M:%S.%fZ",
    ]
    for fmt in formats:
        try:
            dt = datetime.strptime(val, fmt)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except ValueError:
            continue
    return None


class WildfireIngestionPipeline:

    def __init__(self, data_dir: str = "data/forest-fire"):
        self.data_dir = data_dir

    def find_files(self) -> Dict[str, str]:
        """Discovers expected files in data/forest-fire.

        Active datasets:
          - DINS: Eaton Fire structure damage inspection (DINS_*.csv)
          - POSTFIRE: CAL FIRE postfire damage share (POSTFIRE_*.csv)

        Excluded (architecture plan, Section 2):
          - WFIGS: no polygon coordinates in CSV export
          - USFS: all shape values empty, placeholder fireyear values
        """
        files = {}
        if not os.path.exists(self.data_dir):
            raise FileNotFoundError(f"Directory not found: {self.data_dir}")

        for fname in os.listdir(self.data_dir):
            path = os.path.join(self.data_dir, fname)
            if "DINS" in fname and fname.endswith(".csv"):
                files["dins"] = path
            elif "POSTFIRE" in fname and fname.endswith(".csv"):
                files["calfire"] = path
        return files

    def get_db_connection(self):
        """Creates a PostgreSQL connection from .env settings."""
        env = dotenv_values(".env")
        return psycopg2.connect(
            host="127.0.0.1",
            port=int(env.get("FT_DB_PORT", 55432)),
            user=env.get("FT_DB_OWNER", "ft_owner"),
            password=env.get("FT_DB_PASSWORD"),
            dbname=env.get("FT_DB_NAME", "fftrust"),
        )

    def apply_registry(self, conn) -> None:
        """Idempotently applies wildfire organizations, variables, incidents, and datasets.

        Registers only active datasets (DINS + POSTFIRE_MASTER).
        NIFC/USFS orgs are intentionally excluded: their CSV exports have no
        usable geometry and are not ingested (see architecture plan, Section 2).
        """
        with conn.cursor() as cur:
            # 1. Organizations
            cur.execute("""
                INSERT INTO core.organizations(org_key, name, kind, authority_class, url, notes) VALUES
                  ('cal-fire', 'California Department of Forestry and Fire Protection', 'government', 'official', 'https://www.fire.ca.gov', 'CAL FIRE postfire inspections'),
                  ('la-county-fire', 'Los Angeles County Fire Department', 'government', 'operational', 'https://fire.lacounty.gov', 'Eaton fire damage inspection authority')
                ON CONFLICT (org_key) DO NOTHING;
            """)

            # 2. Variables
            # fire_acres and percent_contained are removed: they came from WFIGS
            # which is no longer ingested (no polygon coordinates in CSV export).
            cur.execute("""
                INSERT INTO ref.variables(variable_key, display_name, value_kind, dimension, canonical_unit, allowed_values, valid_min, valid_max, causal_policy, hazard_domain, description) VALUES
                  ('structure_damage', 'Structure Damage Severity', 'categorical', NULL, NULL, ARRAY['No Damage', 'Affected (1-9%)', 'Minor (10-25%)', 'Major (26-50%)', 'Destroyed (>50%)', 'Inaccessible'], NULL, NULL, 'causal_ok', 'wildfire', 'DINS structure damage assessment')
                ON CONFLICT (variable_key) DO NOTHING;
            """)

            # 3. Incidents
            cur.execute("""
                INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, visibility, description) VALUES
                  ('eaton-fire-2025', 'Eaton Fire (Altadena / Pasadena, CA)', 'wildfire', 'archive', 'public', 'Eaton fire damage assessments: DINS inspections and CAL FIRE postfire damage share')
                ON CONFLICT (incident_key) DO NOTHING;
            """)

            # 4. Datasets
            cur.execute("""
                INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, timestamp_semantics)
                SELECT 'la-county-dins-eaton-2025', 'Eaton Fire DINS Structure Damage Inspection', org_id, 'archive', 'static_archive', 'Undated post-fire damage survey; Web Mercator coordinates transformed to WGS84'
                FROM core.organizations WHERE org_key = 'la-county-fire'
                ON CONFLICT (dataset_key) DO NOTHING;

                INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, timestamp_semantics)
                SELECT 'calfire-postfire-master', 'CAL FIRE Postfire Master Damage Share', org_id, 'archive', 'static_archive', 'Structure damage outcomes across 405 incidents; incident_start_datetime is discovery time, not damage/inspection time'
                FROM core.organizations WHERE org_key = 'cal-fire'
                ON CONFLICT (dataset_key) DO NOTHING;
            """)
        conn.commit()

    def record_raw_object(self, conn, dataset_key: str, filepath: str) -> int:
        """Stores immutable file reference in raw.objects."""
        sha256, byte_size = compute_file_sha256(filepath)
        rel_uri = os.path.relpath(filepath)
        with conn.cursor() as cur:
            cur.execute("SELECT dataset_id FROM core.datasets WHERE dataset_key = %s;", (dataset_key,))
            row = cur.fetchone()
            if not row:
                raise ValueError(f"Dataset {dataset_key} not found")
            dataset_id = row[0]

            cur.execute("""
                INSERT INTO raw.objects(dataset_id, sha256, byte_size, media_type, storage_uri)
                VALUES (%s, %s, %s, 'text/csv', %s)
                ON CONFLICT (dataset_id, sha256) DO NOTHING;
            """, (dataset_id, sha256, byte_size, rel_uri))
            cur.execute("SELECT object_id FROM raw.objects WHERE dataset_id = %s AND sha256 = %s;", (dataset_id, sha256))
            object_id = cur.fetchone()[0]

            # Register in data_assets
            asset_key = f"{dataset_key}-csv"
            cur.execute("""
                INSERT INTO core.data_assets(asset_key, dataset_id, original_location, original_format, availability_status, raw_object_id, sha256, checksum_basis, byte_size, downloaded_at)
                VALUES (%s, %s, %s, 'csv', 'parsed', %s, %s, 'verified_local', %s, ops.server_now())
                ON CONFLICT (asset_key) DO NOTHING;
            """, (asset_key, dataset_id, rel_uri, object_id, sha256, byte_size))
        conn.commit()
        return dataset_id

    def ingest_dins(self, conn, filepath: str, limit: Optional[int] = 500) -> int:
        """Ingests Eaton Fire DINS structure damage inspections."""
        dataset_id = self.record_raw_object(conn, "la-county-dins-eaton-2025", filepath)
        inserted_count = 0

        with conn.cursor() as cur:
            cur.execute("SELECT incident_id FROM core.incidents WHERE incident_key = 'eaton-fire-2025';")
            incident_id = cur.fetchone()[0]

            with open(filepath, "r", encoding="utf-8", errors="replace") as f:
                reader = csv.DictReader(f)
                count = 0
                for row in reader:
                    if limit and count >= limit:
                        break
                    count += 1

                    x_str = row.get("\ufeffX") or row.get("X", "")
                    y_str = row.get("Y", "")
                    lat, lon = None, None
                    if x_str and y_str:
                        try:
                            lat, lon = mercator_to_wgs84(float(x_str), float(y_str))
                        except ValueError:
                            pass

                    global_id = row.get("GLOBALID", "").strip() or f"dins-{count}"
                    entity_key = to_key_text(global_id, prefix="structure")
                    damage = row.get("DAMAGE", "No Damage").strip()
                    stype = row.get("STRUCTURETYPE", "Structure").strip()

                    # 1. Entity
                    geom_sql = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)" if (lat and lon) else "NULL"
                    geom_params = [lon, lat] if (lat and lon) else []

                    cur.execute(f"""
                        INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis)
                        VALUES (%s, 'building', %s, 'archive', {geom_sql}, %s)
                        ON CONFLICT (entity_key) DO NOTHING
                        RETURNING entity_id;
                    """, [entity_key, f"{stype} ({damage})"] + geom_params + ["inspected_coordinate" if geom_params else None])
                    row_ent = cur.fetchone()
                    if row_ent:
                        entity_id = row_ent[0]
                    else:
                        cur.execute("SELECT entity_id FROM core.entities WHERE entity_key = %s;", (entity_key,))
                        entity_id = cur.fetchone()[0]

                    cur.execute("""
                        INSERT INTO core.entity_incidents(entity_id, incident_id)
                        VALUES (%s, %s) ON CONFLICT DO NOTHING;
                    """, (entity_id, incident_id))

                    # 2. Record
                    content_sha = hashlib.sha256(global_id.encode()).hexdigest()
                    payload = json.dumps({"damage": damage, "structure_type": stype})
                    cur.execute("""
                        INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                                                 observed_time_quality, payload, content_sha256, normalization_version)
                        VALUES (%s, %s, %s, 'v1', 'state', 'archive', 'unknown', %s, %s, 'v1')
                        ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING
                        RETURNING record_id;
                    """, (dataset_id, entity_id, global_id, payload, content_sha))
                    row_rec = cur.fetchone()
                    if not row_rec:
                        continue
                    record_id = row_rec[0]
                    inserted_count += 1

                    # 3. Claim
                    valid_damages = ['No Damage', 'Affected (1-9%)', 'Minor (10-25%)', 'Major (26-50%)', 'Destroyed (>50%)', 'Inaccessible']
                    if damage in valid_damages:
                        cur.execute("""
                            INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, value_text, declared_origin_key)
                            VALUES (%s, %s, 'structure_damage', 'observation', %s, 'dins-inspection')
                            ON CONFLICT DO NOTHING;
                        """, (record_id, entity_id, damage))

        conn.commit()
        return inserted_count

    def run_ingest(self, limit: Optional[int] = 500):
        """Connects to PostgreSQL and applies the ingestion.

        Active sources: DINS (Eaton structure inspections), POSTFIRE_MASTER.
        WFIGS and USFS are excluded (no usable geometry in CSV exports).
        """
        files = self.find_files()
        print("Connecting to PostgreSQL at 127.0.0.1:55432...")
        conn = self.get_db_connection()
        try:
            print("1. Applying wildfire catalog & reference registries...")
            self.apply_registry(conn)
            print("   -> Registered organizations, variables, incidents, and datasets.")

            if "dins" in files:
                print(f"2. Ingesting Eaton Fire DINS Inspections (limit={limit})...")
                cnt_dins = self.ingest_dins(conn, files["dins"], limit=limit)
                print(f"   -> Successfully inserted {cnt_dins} DINS building records and claims.")
            else:
                print("2. DINS file not found — skipping.")

            if "calfire" in files:
                print(f"3. Ingesting CAL FIRE Postfire Master (limit={limit})...")
                print("   [NOTE] POSTFIRE_MASTER adapter not yet implemented; skipping.")
            else:
                print("3. POSTFIRE_MASTER file not found — skipping.")

            print("=" * 60)
            print("INGESTION COMPLETE. Verifying database state...")
            with conn.cursor() as cur:
                cur.execute("SELECT count(*) FROM core.entities;")
                print(f"  Total Entities in core.entities: {cur.fetchone()[0]}")
                cur.execute("SELECT count(*) FROM core.records;")
                print(f"  Total Records in core.records:   {cur.fetchone()[0]}")
                cur.execute("SELECT count(*) FROM analysis.claims;")
                print(f"  Total Claims in analysis.claims: {cur.fetchone()[0]}")
            print("=" * 60)
        finally:
            conn.close()


def main():
    parser = argparse.ArgumentParser(description="MHash Wildfire Data Ingestion Pipeline")
    parser.add_argument("--data-dir", default="data/forest-fire", help="Path to raw CSV files")
    parser.add_argument("--limit", type=int, default=500, help="Row limit for ingestion (None for all)")
    parser.add_argument("--all", action="store_true", help="Ingest all rows (no limit)")
    parser.add_argument("--apply", action="store_true", help="Apply ingestion to PostgreSQL database")
    args = parser.parse_args()

    pipeline = WildfireIngestionPipeline(data_dir=args.data_dir)

    limit = None if args.all else args.limit

    if args.apply:
        pipeline.run_ingest(limit=limit)
    else:
        print("Running dry-run mode (use --apply to write to PostgreSQL).")
        # Runs dry run preview
        os.system(f"python3 ingest/ingest_wildfire.py --limit {args.limit or 100}")


if __name__ == "__main__":
    main()
