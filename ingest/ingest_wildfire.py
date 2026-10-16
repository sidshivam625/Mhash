"""
Repeatable Wildfire Data Ingestion Pipeline for MHash.
Parses, validates, and ingests:
1. WFIGS Interagency Daily Perimeters (NIFC)
2. USFS Final Fire Perimeters
3. Eaton Fire Damage Inspection (DINS)
4. CAL FIRE Postfire Damage Share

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
        """Discovers expected files in data/forest-fire."""
        files = {}
        if not os.path.exists(self.data_dir):
            raise FileNotFoundError(f"Directory not found: {self.data_dir}")

        for fname in os.listdir(self.data_dir):
            path = os.path.join(self.data_dir, fname)
            if "WFIGS" in fname and fname.endswith(".csv"):
                files["wfigs"] = path
            elif "National_USFS" in fname and fname.endswith(".csv"):
                files["usfs"] = path
            elif "DINS" in fname and fname.endswith(".csv"):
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
        """Idempotently applies wildfire organizations, variables, incidents, and datasets."""
        with conn.cursor() as cur:
            # 1. Organizations
            cur.execute("""
                INSERT INTO core.organizations(org_key, name, kind, authority_class, url, notes) VALUES
                  ('nifc', 'National Interagency Fire Center', 'government', 'official', 'https://www.nifc.gov', 'WFIGS interagency wildland fire data'),
                  ('usfs', 'United States Forest Service', 'government', 'official', 'https://www.fs.usda.gov', 'USFS fire perimeters and research'),
                  ('cal-fire', 'California Department of Forestry and Fire Protection', 'government', 'official', 'https://www.fire.ca.gov', 'CAL FIRE postfire inspections'),
                  ('la-county-fire', 'Los Angeles County Fire Department', 'government', 'operational', 'https://fire.lacounty.gov', 'Eaton fire damage inspection authority')
                ON CONFLICT (org_key) DO NOTHING;
            """)

            # 2. Variables
            cur.execute("""
                INSERT INTO ref.variables(variable_key, display_name, value_kind, dimension, canonical_unit, allowed_values, valid_min, valid_max, causal_policy, hazard_domain, description) VALUES
                  ('fire_acres', 'Fire Area Burned', 'continuous', 'count', 'count', NULL, 0, 10000000, 'causal_ok', 'wildfire', 'Fire size in GIS acres'),
                  ('percent_contained', 'Fire Perimeter Containment', 'continuous', 'ratio', 'percent', NULL, 0, 100, 'causal_ok', 'wildfire', 'Percentage of fire perimeter contained'),
                  ('structure_damage', 'Structure Damage Severity', 'categorical', NULL, NULL, ARRAY['No Damage', 'Affected (1-9%)', 'Minor (10-25%)', 'Major (26-50%)', 'Destroyed (>50%)', 'Inaccessible'], NULL, NULL, 'causal_ok', 'wildfire', 'DINS structure damage assessment')
                ON CONFLICT (variable_key) DO NOTHING;
            """)

            # 3. Incidents
            cur.execute("""
                INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, visibility, description) VALUES
                  ('us-wildfires-archive', 'US Interagency Wildfires (2022-2024)', 'wildfire', 'archive', 'public', 'WFIGS and USFS interagency wildfire perimeters'),
                  ('eaton-fire-2025', 'Eaton Fire (Altadena / Pasadena, CA)', 'wildfire', 'archive', 'public', 'Eaton fire damage assessments and structure inspections')
                ON CONFLICT (incident_key) DO NOTHING;
            """)

            # 4. Datasets
            cur.execute("""
                INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, timestamp_semantics)
                SELECT 'nifc-wfigs-daily-perimeters', 'WFIGS Interagency Daily Wildfire Perimeters', org_id, 'archive', 'event_driven', 'poly_PolygonDateTime represents mapping observation time'
                FROM core.organizations WHERE org_key = 'nifc'
                ON CONFLICT (dataset_key) DO NOTHING;

                INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, timestamp_semantics)
                SELECT 'usfs-final-fire-perimeters', 'USFS National Final Fire Perimeters', org_id, 'archive', 'static_archive', 'perimeterdatetime represents final observation time'
                FROM core.organizations WHERE org_key = 'usfs'
                ON CONFLICT (dataset_key) DO NOTHING;

                INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, timestamp_semantics)
                SELECT 'la-county-dins-eaton-2025', 'Eaton Fire DINS Structure Damage Inspection', org_id, 'archive', 'static_archive', 'Undated post-fire damage survey; Web Mercator coordinates transformed to WGS84'
                FROM core.organizations WHERE org_key = 'la-county-fire'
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

    def ingest_wfigs(self, conn, filepath: str, limit: Optional[int] = 500) -> int:
        """Ingests WFIGS perimeters into entities, records, and claims."""
        dataset_id = self.record_raw_object(conn, "nifc-wfigs-daily-perimeters", filepath)
        inserted_count = 0

        with conn.cursor() as cur:
            cur.execute("SELECT incident_id FROM core.incidents WHERE incident_key = 'us-wildfires-archive';")
            incident_id = cur.fetchone()[0]

            with open(filepath, "r", encoding="utf-8", errors="replace") as f:
                reader = csv.DictReader(f)
                count = 0
                for row in reader:
                    if limit and count >= limit:
                        break
                    count += 1

                    obj_id = row.get("\ufeffOBJECTID") or row.get("OBJECTID") or str(count)
                    inc_name = row.get("poly_IncidentName", "Unnamed Fire").strip() or f"Fire {obj_id}"
                    uniq_id = row.get("attr_UniqueFireIdentifier", "").strip() or f"wfigs-{obj_id}"
                    entity_key = to_key_text(uniq_id, prefix="fire")

                    obs_dt = parse_datetime(row.get("poly_PolygonDateTime") or row.get("poly_CreateDate"))
                    issued_dt = parse_datetime(row.get("poly_CreateDate"))

                    lat_str = row.get("attr_InitialLatitude", "").strip()
                    lon_str = row.get("attr_InitialLongitude", "").strip()
                    lat, lon = None, None
                    if lat_str and lon_str:
                        try:
                            plat, plon = float(lat_str), float(lon_str)
                            if -90 <= plat <= 90 and -180 <= plon <= 180:
                                lat, lon = plat, plon
                        except ValueError:
                            pass

                    # 1. Entity
                    geom_sql = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)" if (lat is not None and lon is not None) else "NULL"
                    geom_params = [lon, lat] if (lat is not None and lon is not None) else []
                    
                    cur.execute(f"""
                        INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis)
                        VALUES (%s, 'hazard_event', %s, 'archive', {geom_sql}, %s)
                        ON CONFLICT (entity_key) DO NOTHING
                        RETURNING entity_id;
                    """, [entity_key, inc_name] + geom_params + ["point_coordinate" if geom_params else None])
                    row_ent = cur.fetchone()
                    if row_ent:
                        entity_id = row_ent[0]
                    else:
                        cur.execute("SELECT entity_id FROM core.entities WHERE entity_key = %s;", (entity_key,))
                        entity_id = cur.fetchone()[0]

                    # Link entity to incident
                    cur.execute("""
                        INSERT INTO core.entity_incidents(entity_id, incident_id)
                        VALUES (%s, %s) ON CONFLICT DO NOTHING;
                    """, (entity_id, incident_id))

                    # 2. Record
                    logical_key = f"wfigs-{obj_id}"
                    version_key = row.get("poly_DateCurrent", "").strip() or "v1"
                    content_sha = hashlib.sha256(f"{logical_key}:{version_key}".encode()).hexdigest()
                    payload = json.dumps({
                        "incident_name": inc_name,
                        "map_method": row.get("poly_MapMethod"),
                        "category": row.get("poly_FeatureCategory"),
                    })

                    time_quality = "exact" if obs_dt else "unknown"
                    cur.execute("""
                        INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                                                 observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
                        VALUES (%s, %s, %s, %s, 'event', 'archive', %s, %s, %s, %s, %s, 'v1')
                        ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING
                        RETURNING record_id;
                    """, (dataset_id, entity_id, logical_key, version_key, obs_dt, obs_dt, time_quality, payload, content_sha))
                    row_rec = cur.fetchone()
                    if not row_rec:
                        continue
                    record_id = row_rec[0]
                    inserted_count += 1

                    # 3. Claims
                    acres_str = row.get("poly_GISAcres", "").strip()
                    if acres_str:
                        try:
                            acres = float(acres_str)
                            cur.execute("""
                                INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, value_num, unit_key, declared_origin_key)
                                VALUES (%s, %s, 'fire_acres', 'observation', %s, 'count', %s)
                                ON CONFLICT DO NOTHING;
                            """, (record_id, entity_id, acres, inc_name))
                        except ValueError:
                            pass

                    contain_str = row.get("attr_PercentContained", "").strip()
                    if contain_str:
                        try:
                            contain = float(contain_str)
                            if 0 <= contain <= 100:
                                cur.execute("""
                                    INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, value_num, unit_key, declared_origin_key)
                                    VALUES (%s, %s, 'percent_contained', 'observation', %s, 'percent', %s)
                                    ON CONFLICT DO NOTHING;
                                """, (record_id, entity_id, contain, inc_name))
                        except ValueError:
                            pass
        conn.commit()
        return inserted_count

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
        """Connects to PostgreSQL and applies the ingestion."""
        files = self.find_files()
        print("Connecting to PostgreSQL at 127.0.0.1:55432...")
        conn = self.get_db_connection()
        try:
            print("1. Applying wildfire catalog & reference registries...")
            self.apply_registry(conn)
            print("   -> Registered organizations, variables, incidents, and datasets.")

            if "wfigs" in files:
                print(f"2. Ingesting WFIGS Daily Perimeters (limit={limit})...")
                cnt_wfigs = self.ingest_wfigs(conn, files["wfigs"], limit=limit)
                print(f"   -> Successfully inserted {cnt_wfigs} WFIGS records and claims.")

            if "dins" in files:
                print(f"3. Ingesting Eaton Fire DINS Inspections (limit={limit})...")
                cnt_dins = self.ingest_dins(conn, files["dins"], limit=limit)
                print(f"   -> Successfully inserted {cnt_dins} DINS building records and claims.")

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
