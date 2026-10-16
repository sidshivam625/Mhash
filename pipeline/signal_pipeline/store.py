"""Write accepted claims into Postgres, through the same evidence tables the rest of the product reads.

No schema is created or changed. The original bytes are kept (content-addressed, like the web app's imports), each source gets a
dataset that REQUIRES REVIEW, every claim lands unreviewed so the analyst's review queue is the next stop, and everything the
pipeline would not use is kept in the quarantine table with its reason. Writes are idempotent: the same file read twice makes no
second record.

Roles: owner for the pipeline's own actor, ft_admin to register sources and propose aliases, ft_collector for evidence.
"""
from __future__ import annotations

import difflib
import hashlib
import json
import re
from collections import defaultdict
from datetime import timezone
from pathlib import Path
from typing import Any

import psycopg2.extras

from .config import Settings
from .db import as_role
from .items import ItemOutcome, Observation
from .vocabulary import Vocabulary, norm

ACTOR = 'pipeline-ingest'
ADAPTER = 'pipeline-v1'
RECORD_KIND = {'numeric_stream': 'measurement', 'spreadsheet': 'state', 'structured_json': 'state',
               'text_report': 'document', 'news_feed': 'document', 'pdf_report': 'document'}
CLAIM_KIND = {'observation': 'observation', 'forecast': 'forecast'}          # anything else is an unresolved report


def slug(text: str) -> str:
    return re.sub(r'[^a-z0-9]+', '-', text.casefold()).strip('-')[:60] or 'source'


def preserve(settings: Settings, data: bytes) -> tuple[str, str, int]:
    """Keep the original bytes under their own hash, exactly as the web app does."""
    digest = hashlib.sha256(data).hexdigest()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    target = settings.data_dir / digest
    if not target.exists():
        target.write_bytes(data)
    return digest, f'sha256:{digest}', len(data)


def _ensure_actor(cur) -> int:
    cur.execute("INSERT INTO ops.actors(actor_key, kind, role_key, display_name) VALUES (%s, 'system', 'collector', 'Ingestion pipeline') "
                'ON CONFLICT (actor_key) DO NOTHING', (ACTOR,))
    cur.execute('SELECT actor_id FROM ops.actors WHERE actor_key = %s', (ACTOR,))
    return cur.fetchone()[0]


def _ensure_dataset(cur, vocab: Vocabulary, source: str) -> int:
    synthetic = vocab.data_mode == 'synthetic'
    org_key = f'pipeline-{slug(source)}'
    cur.execute('INSERT INTO core.organizations(org_key, name, kind, authority_class, notes) VALUES (%s, %s, %s, %s, %s) ON CONFLICT (org_key) DO NOTHING',
                (org_key, source[:200], 'synthetic' if synthetic else 'other', 'synthetic' if synthetic else 'unassessed',
                 'Source registered by the ingestion pipeline. Its authority has not been assessed.'))
    cur.execute('SELECT org_id FROM core.organizations WHERE org_key = %s', (org_key,))
    org_id = cur.fetchone()[0]
    key = f'{vocab.incident_key}-pipe-{slug(source)}'
    cur.execute('''INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, requires_review, timestamp_semantics, geographic_scope)
                   VALUES (%s, %s, %s, %s, 'manual', true, %s, %s) ON CONFLICT (dataset_key) DO NOTHING''',
                (key, f'{source} ({vocab.incident_key})'[:250], org_id, vocab.data_mode,
                 'Observed time per claim when the source states it (exact), assumed from the incident time zone (inferred), or unknown. Received = first receipt by the pipeline.',
                 vocab.incident_key))
    cur.execute('SELECT dataset_id FROM core.datasets WHERE dataset_key = %s', (key,))
    return cur.fetchone()[0]


def _dataset_for_item(cur, vocab: Vocabulary, outcome: ItemOutcome) -> int:
    """Keep a registered feed in its configured dataset so source health and provenance agree."""
    key = outcome.item.hints.get('registered_dataset_key')
    if not key:
        return _ensure_dataset(cur, vocab, outcome.item.source)
    cur.execute('SELECT dataset_id, data_mode FROM core.datasets WHERE dataset_key = %s AND active', (key,))
    row = cur.fetchone()
    if not row or row[1] != vocab.data_mode:
        raise ValueError('Registered feed dataset is missing, inactive, or belongs to another data mode.')
    return row[0]


def _group_key(item_sha: str, obs: Observation) -> str:
    """One record per place per source row/document: a record has a single place, and its numeric values hang off it."""
    o = obs.origin
    if 'item' in o:
        where = f'item{o["item"]}'
    elif 'row' in o or 'record' in o:
        where = f'{o.get("sheet", "")}:{o.get("row", o.get("record"))}'
    else:
        where = 'doc'
    return f'{where}:{obs.entity_key}'


def _record_times(group: list[Observation]) -> tuple[Any, Any, str]:
    known = [o.observed_at for o in group if o.observed_at is not None]
    if not known:
        return None, None, 'unknown'
    exact = all(o.time_basis == 'exact' for o in group if o.observed_at is not None) and len(known) == len(group)
    return min(known), max(known), 'exact' if exact else 'inferred'


def _propose_aliases(cur, vocab: Vocabulary, outcome: ItemOutcome) -> int:
    """An unknown place name that is one small step from a real place becomes a CANDIDATE alias for an analyst to confirm."""
    made = 0
    for r in outcome.rejections:
        if r.reason not in ('unknown_place', 'unresolved_or_ambiguous_entity') or len(r.suggestions) != 1:
            continue
        match = r.detail.split('"')[1] if r.detail.count('"') >= 2 else None
        target = next((e for e in vocab.entities.values() if e.name == r.suggestions[0]), None)
        if not match or not target:
            continue
        score = difflib.SequenceMatcher(None, norm(match), norm(target.name)).ratio()
        cur.execute('''INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method, match_score, evidence)
                       VALUES (%s, 'pipeline', %s, 'candidate', 'name_match', %s, %s) ON CONFLICT (namespace, alias, entity_id) DO NOTHING''',
                    (target.entity_id, match[:200], round(score, 3), json.dumps({'source': outcome.item.name, 'excerpt': r.excerpt[:200]})))
        made += cur.rowcount
    return made


def store_outcomes(conn, settings: Settings, vocab: Vocabulary, outcomes: list[ItemOutcome]) -> None:
    """Write every outcome. Raises (and the caller rolls back) rather than leaving a half-written run."""
    with conn.cursor() as cur:
        actor_id = _ensure_actor(cur)
    for outcome in outcomes:
        stats = {'records': 0, 'claims': 0, 'duplicates': 0, 'quarantined': 0, 'aliases_proposed': 0, 'dataset': ''}
        sha, uri, size = preserve(settings, outcome.item.data)
        with conn.cursor() as cur:
            with as_role(conn, 'ft_admin'):
                dataset_id = _dataset_for_item(cur, vocab, outcome)
                stats['aliases_proposed'] = _propose_aliases(cur, vocab, outcome)
            cur.execute('SELECT dataset_key FROM core.datasets WHERE dataset_id = %s', (dataset_id,))
            stats['dataset'] = cur.fetchone()[0]
            with as_role(conn, 'ft_collector'):
                cur.execute('''INSERT INTO raw.objects(dataset_id, sha256, byte_size, storage_uri, media_type, source_url, response_meta, received_at)
                               VALUES (%s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (dataset_id, sha256) DO NOTHING''',
                            (dataset_id, sha, size, uri, _media(outcome), outcome.item.hints.get('source_url'), json.dumps({'name': outcome.item.name, 'judged_as': outcome.decision.kind}),
                             outcome.item.received_at))
                cur.execute('SELECT object_id FROM raw.objects WHERE dataset_id = %s AND sha256 = %s', (dataset_id, sha))
                object_id = cur.fetchone()[0]

                # One record holds one claim per place+property (a schema rule), so two statements about the same thing in one
                # document ("closed" and "not closed") become two records, never one overwritten claim.
                groups: dict[str, list[Observation]] = defaultdict(list)
                taken: dict[str, set] = defaultdict(set)
                for obs in outcome.observations:
                    base, slot = _group_key(sha, obs), 0
                    claim_id = (obs.entity_key, obs.variable_key, obs.scope_key)
                    while claim_id in taken[f'{base}#{slot}']:
                        slot += 1
                    taken[f'{base}#{slot}'].add(claim_id)
                    groups[base if slot == 0 else f'{base}#{slot}'].append(obs)
                for gkey, group in groups.items():
                    _write_group(cur, vocab, outcome, dataset_id, object_id, actor_id, sha, gkey, group, stats)

                for r in outcome.rejections:
                    cur.execute('INSERT INTO raw.quarantine(dataset_id, object_id, locator, reason_code, excerpt) VALUES (%s, %s, %s, %s, %s)',
                                (dataset_id, object_id, f'{outcome.item.name}', r.reason[:80], (r.excerpt or '')[:500]))
                    stats['quarantined'] += 1
                latest = max((o.observed_at for o in outcome.observations if o.observed_at), default=None)
                cur.execute('''INSERT INTO raw.collection_events(dataset_id, object_id, attempt_started_at, attempt_finished_at, outcome, record_count,
                                   latest_observation_at, adapter_version, bytes_received)
                               VALUES (%s, %s, ops.server_now(), ops.server_now(), 'success', %s, %s, %s, %s)''',
                            (dataset_id, object_id, stats['records'], latest, ADAPTER, size))
                cur.execute("INSERT INTO ops.audit_events(actor_id, action, object_ref, outcome, detail) VALUES (%s, 'pipeline.ingest', %s, 'allowed', %s)",
                            (actor_id, f'raw:{sha[:16]}', json.dumps({'item': outcome.item.name, 'judged_as': outcome.decision.kind, **{k: v for k, v in stats.items() if k != 'dataset'}})))
        outcome.stored = stats


def _media(outcome: ItemOutcome) -> str:
    return {'pdf_report': 'application/pdf', 'news_feed': 'application/rss+xml', 'structured_json': 'application/json', 'numeric_stream': 'application/json',
            'spreadsheet': 'text/csv' if outcome.item.data[:2] != b'PK' else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'text_report': 'text/plain', 'audio': 'audio/wav'}.get(outcome.decision.kind, 'application/octet-stream')


def _write_group(cur, vocab: Vocabulary, outcome: ItemOutcome, dataset_id: int, object_id: int, actor_id: int, sha: str, gkey: str,
                 group: list[Observation], stats: dict[str, Any]) -> None:
    key = f'pipeline:{sha[:16]}:{gkey}'
    start, end, quality = _record_times(group)
    cur.execute('SELECT record_id FROM core.records WHERE dataset_id = %s AND logical_record_key = %s AND version_key = %s', (dataset_id, key, 'v1'))
    if cur.fetchone():
        stats['duplicates'] += len(group)
        return
    first = group[0]
    entity_id = vocab.entities[first.entity_key].entity_id
    payload = {'pipeline': {'version': ADAPTER, 'judged_as': outcome.decision.kind, 'confidence': outcome.decision.confidence, 'by': outcome.decision.by},
               'source': outcome.item.source, 'file': outcome.item.name, 'where': first.origin,
               'text': (first.passage or '')[:1500], 'simulated': vocab.data_mode == 'synthetic'}
    digest = hashlib.sha256(json.dumps([key, [(o.entity_key, o.variable_key, str(o.value), str(o.observed_at), o.assertion) for o in group]], sort_keys=True).encode()).hexdigest()
    zone_assumed = any(w.startswith('timezone_assumed') for o in group for w in o.warnings)
    synthetic = vocab.data_mode == 'synthetic'
    cur.execute('''INSERT INTO core.records(dataset_id, raw_object_id, entity_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end,
                       observed_time_quality, issued_at, scenario_received_at, original_tz, payload, content_sha256, normalization_version, submitted_by)
                   VALUES (%s, %s, %s, %s, 'v1', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING record_id''',
                (dataset_id, object_id, entity_id, key, RECORD_KIND.get(outcome.decision.kind, 'state'), vocab.data_mode, start, end, quality,
                 first.published_at, outcome.item.received_at if synthetic else None, vocab.time_zone if zone_assumed else None,
                 json.dumps(payload), digest, ADAPTER, actor_id))
    record_id = cur.fetchone()[0]
    stats['records'] += 1
    for obs in group:
        var = vocab.variables[obs.variable_key]
        numeric = var.kind == 'numeric'
        qualifiers = {'passage': (obs.passage or '')[:1800], 'method': f'pipeline:{outcome.decision.kind}', 'warnings': obs.warnings, 'where': obs.origin,
                      'time_basis': obs.time_basis, 'assertion': obs.assertion,
                      'judge': {'kind': outcome.decision.kind, 'confidence': outcome.decision.confidence, 'by': outcome.decision.by}}
        if 'wording_is_negated' in obs.warnings:
            qualifiers['negated'] = True
        cur.execute('''INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, scope_key, qualifiers, value_num, value_text, unit_key,
                           observed_start, observed_end, observed_time_quality)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)''',
                    (record_id, vocab.entities[obs.entity_key].entity_id, obs.variable_key, CLAIM_KIND.get(obs.assertion, 'unresolved_report'), obs.scope_key,
                     json.dumps(qualifiers), float(obs.value) if numeric else None, None if numeric else str(obs.value), var.unit_key if numeric else None,
                     obs.observed_at, obs.observed_at, obs.time_basis if obs.observed_at else 'unknown'))
        stats['claims'] += 1
        if numeric and obs.assertion == 'observation':
            # the typed-value table the ML snapshots and the time-series function read; only real observations, never unverified wording
            cur.execute('''INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, aggregation, normalization_version)
                           VALUES (%s, %s, %s, %s, 'instantaneous', %s) ON CONFLICT DO NOTHING''', (record_id, obs.variable_key, float(obs.value), var.unit_key, ADAPTER))
