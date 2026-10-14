"""Receipt-preserving shelter journal and bounded causal lifecycle selection."""
import json
from pathlib import Path
import sqlite3

from .contracts import Report, identity, instant, utc


def known_reports(reports,cutoff):
    cutoff=utc(cutoff)
    dedup={}
    keys={}
    for report in reports:
        if instant(report.received_at)>instant(cutoff):continue
        if report.key in keys and keys[report.key]!=report.record_id:
            raise ValueError('Conflicting content for report/version identity')
        keys[report.key]=report.record_id
        old=dedup.get(report.record_id)
        if old is None or instant(report.received_at)<instant(old.received_at):dedup[report.record_id]=report
    return list(dedup.values())


def active_reports(reports,cutoff):
    known=known_reports(reports,cutoff)
    effective=[r for r in known if r.effective_at is None or instant(r.effective_at)<=instant(cutoff)]
    by_logical_key={}
    for r in effective:by_logical_key.setdefault((r.source_id,r.episode_id,r.report_id),[]).append(r)
    removed=set()
    reasons=[]
    for report in effective:
        for link in report.links:
            if link.relation=='copies':continue  # a declared link does not verify independence
            for target in by_logical_key.get((link.source_id,report.episode_id,link.report_id),[]):
                if link.version_id is not None and target.version_id!=link.version_id:continue
                if target.entity.key!=report.entity.key:
                    reasons.append('LIFECYCLE_ENTITY_SCOPE_MISMATCH');continue
                # A late-arriving old revision cannot retract a future observation.
                if (target.observed.precision in ('exact','interval') and
                    report.observed.precision in ('exact','interval') and
                    instant(target.observed.end or target.observed.start)>instant(report.observed.end or report.observed.start)):
                    reasons.append('LIFECYCLE_FORWARD_TARGET_REJECTED');continue
                removed.add(target.record_id)
    active=[]
    for report in effective:
        if report.record_id in removed:
            reasons.append('REPORT_WITHDRAWN_OR_SUPERSEDED');continue
        if report.expires_at and instant(report.expires_at)<=instant(cutoff):
            reasons.append('PUBLISHER_VALIDITY_EXPIRED_NOT_PHYSICAL_ALL_CLEAR');continue
        active.append(report)
    return active,sorted(set(reasons))


def claim_rows(reports):
    return [(r,i,c) for r in reports for i,c in enumerate(r.claims)]


def latest_exact_claims(reports,cutoff):
    """Keep all unresolved same-time versions; never choose by download order."""
    groups={}
    for r,i,c in claim_rows(reports):
        if c.assertion_kind!='observation' or not r.observed.ended_by(cutoff):continue
        key=(r.entity.key,r.episode_id,r.source_id,c.property,c.scope,c.operator)
        observed=instant(r.observed.end or r.observed.start)
        old=groups.get(key)
        if old is None or observed>old[0]:groups[key]=(observed,[(r,i,c)])
        elif observed==old[0]:old[1].append((r,i,c))
    return [entry for _,entries in groups.values() for entry in entries]


class Journal:
    def __init__(self,path):
        path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
        self.db=sqlite3.connect(path,timeout=30)
        self.db.executescript('''
            CREATE TABLE IF NOT EXISTS shelter_reports (
                id TEXT PRIMARY KEY, provider_key TEXT UNIQUE NOT NULL,
                entity TEXT NOT NULL, episode TEXT NOT NULL, received TEXT NOT NULL,
                payload TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS shelter_entity ON shelter_reports(entity,episode);
            CREATE TABLE IF NOT EXISTS shelter_receipts (
                receipt_id TEXT PRIMARY KEY, report_id TEXT NOT NULL,
                received TEXT NOT NULL, raw_sha256 TEXT NOT NULL, raw_row INTEGER NOT NULL);
        ''')

    def close(self):self.db.close()

    def ingest(self,reports):
        reports=list(reports)
        if len(reports)>50000:raise ValueError('Ingest batch exceeds bound')
        accepted=duplicates=0
        self.db.execute('BEGIN IMMEDIATE')
        try:
            for report in reports:
                # Revalidate object content/ID at storage boundary.
                Report.from_dict(report.to_dict())
                provider_key=identity(report.key)
                existing=self.db.execute('SELECT id,payload FROM shelter_reports WHERE provider_key=?',
                                         (provider_key,)).fetchone()
                if existing and existing[0]!=report.record_id:
                    raise ValueError('Conflicting provider key/version; explicit revision required')
                if existing:
                    old=Report.from_dict(json.loads(existing[1]))
                    if (old.origin_id,old.origin_basis)!=(report.origin_id,report.origin_basis):
                        raise ValueError('Origin verification changed; explicit provenance migration required')
                    if old.receipt_basis!=report.receipt_basis:
                        raise ValueError('Receipt basis changed for an existing statement')
                    if instant(report.received_at)<instant(old.received_at):
                        raise ValueError('Cannot backdate an already ingested report receipt')
                    duplicates+=1
                else:
                    self.db.execute('INSERT INTO shelter_reports VALUES (?,?,?,?,?,?)',
                        (report.record_id,provider_key,json.dumps(report.entity.key),report.episode_id,
                         report.received_at,json.dumps(report.to_dict(),allow_nan=False)))
                    accepted+=1
                receipt_id=identity([report.record_id,report.received_at,report.raw_sha256,report.raw_row])
                self.db.execute('INSERT OR IGNORE INTO shelter_receipts VALUES (?,?,?,?,?)',
                    (receipt_id,report.record_id,report.received_at,report.raw_sha256,report.raw_row))
            self.db.commit()
        except BaseException:
            self.db.rollback();raise
        return {'new_reports':accepted,'duplicate_reports':duplicates,'receipt_history_retained':True}

    def reports(self,*,entity,episode_id,cutoff,max_reports=2000):
        if not 1<=max_reports<=10000:raise ValueError('Invalid query limit')
        # SQL filters identities only; Python compares true datetimes, not mixed
        # fractional-second ISO lexical ordering.
        rows=self.db.execute('SELECT payload FROM shelter_reports WHERE entity=? AND episode=?',
                             (json.dumps(tuple(entity)),episode_id))
        result=[]
        for (payload,) in rows:
            report=Report.from_dict(json.loads(payload))
            if instant(report.received_at)>instant(cutoff):continue
            if len(result)>=max_reports:raise ValueError('Entity query exceeds report budget; narrow the time/task scope')
            result.append(report)
        return result
