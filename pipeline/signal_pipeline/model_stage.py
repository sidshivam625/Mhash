"""The model stage: judge what we hold, with the team's frozen model.

    evidence in Postgres  ->  (rebuilt, disposable) arrival-aware journal  ->  decide at a cutoff  ->  plain results

Postgres stays the only record of evidence. The model keeps its own journal of what arrived when, but that journal is rebuilt from
our database every run in a temporary folder, so it can never drift from us and there is no model state to back up or migrate.
Knowledge time is OURS: each claim is fed at the moment our system first knew it, exactly like the "as known at" views, so the
model can never see a report before we did.

The model's outputs here are CANDIDATE results. The bundle has not been through its release gates (held-out benchmark, API
parity), so nothing from this stage changes a verdict: it is shown beside the rules, labelled, and stored separately.
"""
from __future__ import annotations

import json
import tempfile
from collections import defaultdict
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .config import Settings, use_model_package
from .store import slug
from .vocabulary import Vocabulary

REGISTRY = Path(__file__).with_name('model_registry.json')
# A difference in time alone, or a repeat from the same source, is not a contradiction (the package says so too).
REAL_CONFLICTS = {'direct_conflict', 'temporal_conflict_candidate', 'unit_or_datum_mismatch', 'correction'}
MODE_OF = {'live': 'live', 'synthetic': 'synthetic_scenario', 'archive': 'historical_replay'}


class ModelUnavailable(RuntimeError):
    """The model cannot run here (package, bundle or weights missing). The pipeline continues without it and says why."""


def load_registry() -> dict[str, Any]:
    return json.loads(REGISTRY.read_text(encoding='utf-8'))


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='microseconds')


# ------------------------------------------------------------------------------------------------ what we hold
def fetch_rows(conn, vocab: Vocabulary, variables: list[str], cutoff: datetime, include_pending: bool = False) -> list[dict[str, Any]]:
    """Observation claims known to us by `cutoff`, in the order we learned them. Reviewed (or review-free) claims only, unless asked."""
    states = ('accepted', 'not_required', 'pending') if include_pending else ('accepted', 'not_required')
    with conn.cursor() as cur:
        cur.execute('SELECT knowledge_basis FROM ref.mode_bases WHERE mode_key = %s', (MODE_OF.get(vocab.data_mode, 'live'),))
        basis = cur.fetchone()[0]
        cur.execute('''
            SELECT c.claim_id, e.entity_key, c.variable_key, c.value_num, c.value_text, c.unit_key, c.observed_end, k.knowledge_at,
                   ds.title, s.review_state
            FROM analysis.claims c
            JOIN core.records r USING (record_id)
            JOIN core.record_knowledge k ON k.record_id = r.record_id AND k.knowledge_basis = %s
            JOIN core.datasets ds ON ds.dataset_id = r.dataset_id
            JOIN core.entities e ON e.entity_id = c.entity_id
            JOIN core.entity_incidents ei ON ei.entity_id = e.entity_id AND ei.incident_id = %s
            JOIN analysis.claim_review_state_at(%s) s ON s.claim_id = c.claim_id
            WHERE c.variable_key = ANY(%s) AND c.claim_kind = 'observation' AND c.observed_end IS NOT NULL
              AND k.knowledge_at <= %s AND s.review_state = ANY(%s)
            ORDER BY k.knowledge_at, c.claim_id''', (basis, vocab.incident_id, cutoff, variables, cutoff, list(states)))
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]


# ------------------------------------------------------------------------------------------------ building the model
def service_config(registry: dict[str, Any], vocab: Vocabulary, sources: list[str]) -> dict[str, Any]:
    properties, grids = [], []
    for key, spec in registry['properties'].items():
        if key not in vocab.variables:
            continue
        item = {'name': key, 'kind': spec['kind'], 'unit': spec['unit'], 'tolerance': spec.get('tolerance', 0.0),
                'hazard_family': spec.get('hazard_family', 'unspecified'), 'description': spec.get('model_equivalent', 'unspecified')}
        if spec['kind'] == 'categorical':
            item['states'] = spec['model_states']
        properties.append(item)
        if spec['kind'] == 'numeric':
            grids.append({'property': key, 'step_seconds': registry['step_seconds'], **spec['grid']})
    # Each source is assumed to be an independent origin unless we know better. That assumption is written down in the report.
    return {'properties': properties, 'grids': grids, 'source_origins': {s: f'origin-{s}' for s in sources}, 'frontend': {}}


# Loaded parts kept between runs in a long-lived process (the live pipeline server). The bundle and Chronos-2 are read-only at inference,
# so reusing them changes nothing but the minute it takes to load them. The journal (JournalService) is still rebuilt every run.
_LOADED: dict[tuple, tuple[Any, Any, str]] = {}


def is_loaded(provider_kind: str = 'chronos', device: str = 'cpu') -> bool:
    return (provider_kind, device) in _LOADED


def load_parts(settings: Settings, *, provider_kind: str = 'chronos', device: str = 'cpu', keep: bool = False):
    """The frozen bundle and the forecaster. `keep=True` remembers them for the next run."""
    if (provider_kind, device) in _LOADED:
        return _LOADED[(provider_kind, device)]
    use_model_package(settings)
    if settings.model_bundle is None:
        raise ModelUnavailable('The model bundle was not found (03_checkpoint/bundle). Set FEELFREE_BUNDLE.')
    try:
        from feelfree.production_bundle import FrozenBundle
        from feelfree.production_service import JournalService
    except Exception as error:
        raise ModelUnavailable(f'The model package could not be imported ({type(error).__name__}: {error}). Install pipeline/requirements-model.txt.') from error
    # require_release=False: this bundle has not passed its release gates, so the stage runs as a labelled candidate.
    bundle = FrozenBundle(settings.model_bundle, device=device, require_release=False)
    if provider_kind == 'fixture':
        from feelfree.provider import FixtureProvider
        provider, label = FixtureProvider(), 'analytic fixture (NOT the model: tests only)'
    else:
        try:
            from feelfree.provider import ChronosProvider
            provider = bundle.numerical_provider(ChronosProvider(device=device, offline=True,
                                                                 quantile_policy=bundle.manifest['chronos'].get('quantile_policy', 'reject_crossing')))
        except Exception as error:
            raise ModelUnavailable(f'Chronos could not be loaded ({type(error).__name__}: {str(error)[:160]}). '
                                   'Run feelfree/tools/download_chronos.py once, then try again.') from error
        label = f'Chronos-2 {bundle.manifest["chronos"]["revision"][:8]} on {device}'
    if keep:
        _LOADED[(provider_kind, device)] = (bundle, provider, label)
    return bundle, provider, label


def build_service(settings: Settings, config: dict[str, Any], state_dir: Path, *, provider_kind: str = 'chronos', device: str = 'cpu', keep: bool = False):
    bundle, provider, label = load_parts(settings, provider_kind=provider_kind, device=device, keep=keep)   # also puts the package on the path
    from feelfree.production_service import JournalService
    service = JournalService(state_dir, config, assessor=bundle.assessor, provider=provider, model_id=bundle.manifest['bundle_id'],
                             clock=lambda: iso(datetime.now(timezone.utc)), mode='historical_provided')
    return service, bundle, label


# ------------------------------------------------------------------------------------------------ feeding history
def feed(service, registry: dict[str, Any], vocab: Vocabulary, rows: list[dict[str, Any]], episode: str) -> tuple[dict[str, str], dict[str, int]]:
    """Journal every row WITHOUT a decision per row (that would run the forecaster thousands of times), registering each as a claim to judge."""
    from dataclasses import asdict as _asdict
    from feelfree.adapters import numeric_update
    from feelfree.contracts import Predicate
    from feelfree.structured_reports import structured_report
    from feelfree.util import canonical

    skipped: dict[str, int] = defaultdict(int)
    evidence_to_claim: dict[str, str] = {}
    specs = registry['properties']
    props = {p['name']: p for p in service.config['properties']}
    with service.journal() as j:
        for row in rows:
            var, spec = row['variable_key'], specs.get(row['variable_key'])
            if spec is None:
                skipped['not_in_model_registry'] += 1
                continue
            received, observed = iso(row['knowledge_at']), iso(row['observed_end'])
            if row['knowledge_at'] < row['observed_end']:
                skipped['received_before_observed'] += 1
                continue
            source, rid = slug(row['title']), f'claim-{row["claim_id"]}'
            common = {'source': source, 'report_id': rid, 'episode': episode, 'received_at': received}
            try:
                if spec['kind'] == 'numeric':
                    payload = {'entity': row['entity_key'], 'property': var, 'value': float(row['value_num']), 'unit': row['unit_key'], 'observed_at': observed,
                               'precision': 'exact', 'received_at': received, 'ready_at': received, 'receipt_basis': 'provided'}
                    result = numeric_update(j, canonical(payload).encode(), delivery_id=rid, **common)
                    if result['status'] != 'accepted':
                        skipped[f'numeric_{result["status"]}:{result.get("reason", "")[:40]}'] += 1
                        continue
                    evidence_id, value, operator = result['evidence_id'], float(row['value_num']), 'band'
                else:
                    mapped = spec['states'].get(row['value_text'])
                    if mapped is None:
                        skipped[f'state_without_model_equivalent:{row["value_text"]}'] += 1
                        continue
                    text = f'{vocab.entities[row["entity_key"]].name}: {var} is {row["value_text"]}'
                    body = {'schema_version': '1', 'document_text': text, 'received_at': received, 'ready_at': received, 'receipt_basis': 'provided',
                            'claims': [{'slot': '0', 'entity': row['entity_key'], 'property': var, 'value': mapped, 'unit': 'state',
                                        'native_time': {'precision': 'exact', 'value': observed, 'timezone_basis': 'explicit', 'source_text': observed},
                                        'span_start': 0, 'span_end': len(text), 'interpretation': 'asserted', 'assertion': 'observation', 'scope': 'default'}]}
                    report = structured_report(j, canonical(body).encode(), **common)
                    evidence_id, value, operator = report.claims[0].evidence.derivation_id, mapped, 'state'
            except (ValueError, KeyError, TypeError) as error:
                skipped[f'rejected_by_model_package:{str(error)[:50]}'] += 1
                continue
            predicate = Predicate(row['entity_key'], var, operator, value, spec['unit'], datum='unknown' if spec['kind'] == 'numeric' else 'not_applicable',
                                  scope='default', episode=episode, tolerance=props[var]['tolerance'])
            with j.db:
                j.db.execute('INSERT OR IGNORE INTO api_claims VALUES (?,?)', (evidence_id, canonical(_asdict(predicate))))
            evidence_to_claim[evidence_id] = rid
    return evidence_to_claim, dict(skipped)


# ------------------------------------------------------------------------------------------------ deciding and explaining
def decide(service, entities: list[str], episode: str, cutoff: datetime) -> dict[str, dict[str, Any]]:
    out = {}
    for entity in entities:
        try:
            out[entity] = service.reassess(episode, entity, at=iso(cutoff))
        except Exception as error:                       # one place failing must not hide the others
            out[entity] = {'error': f'{type(error).__name__}: {str(error)[:120]}'}
    return out


def _interval(value: Any) -> list[float] | None:
    """A calibrated interval is only drawn when it really is a (low, high) pair of numbers; the package may give a status instead."""
    if isinstance(value, (list, tuple)) and len(value) == 2 and all(isinstance(x, (int, float)) for x in value):
        return [round(float(x), 4) for x in value]
    return None


def explain(decisions: dict[str, dict[str, Any]], evidence_to_claim: dict[str, str], vocab: Vocabulary, observed: dict[str, datetime] | None = None,
            horizons=(3600, 6 * 3600, 24 * 3600)) -> list[dict[str, Any]]:
    """One row per place+property: the model's view of the latest claim, in the units and words a reader uses."""
    results = []
    for entity, decision in decisions.items():
        name = vocab.entities[entity].name
        if 'error' in decision:
            results.append({'place': name, 'entity_key': entity, 'status': 'error', 'note': decision['error']})
            continue
        latest: dict[tuple, dict] = {}
        for item in decision.get('claim_assessments', []):
            key = (item['source'], item['property'])
            # newest by the time the report is ABOUT (ours, from the database), never by the model's internal ids
            when = lambda i: ((observed or {}).get(evidence_to_claim.get(i['claim_id'], ''), datetime.min.replace(tzinfo=timezone.utc)), evidence_to_claim.get(i['claim_id'], ''))
            latest[key] = item if key not in latest else max(latest[key], item, key=when)
        forecasts = {tuple(f['stream'])[1]: f for f in decision.get('forecasts', [])}
        for (source, prop), item in sorted(latest.items()):
            a = item['assessment']
            curve = a.get('relevance_curve') or []
            step = 900                                    # one curve entry per 15-minute grid step, the first being "now"
            spread = a.get('ensemble_relevance_std') or []
            row = {'place': name, 'entity_key': entity, 'property': prop, 'source': source, 'claim_id': evidence_to_claim.get(item['claim_id']),
                   'status': a.get('calibration_status'), 'still_applies_now': a.get('current_applicability_probability'),
                   'losing_relevance': item.get('losing_relevance'), 'head_disagreement': spread[0] if spread else None,
                   'reasons': list(a.get('reasons', [])), 'meaning': a.get('uncertainty_meaning')}
            if curve:
                row['still_applies_in'] = {f'{int(h / 3600)}h': curve[min(len(curve) - 1, round(h / step))] for h in horizons}
                # whole curves for the pipeline view: entry i is i grid steps (15 minutes each) after now; three ensemble members and their spread
                row['curve'] = [round(x, 3) for x in curve]
                row['members'] = [[round(x, 3) for x in member] for member in a.get('member_curves', [])]
                row['spread'] = [round(x, 3) for x in spread]
                row['losing_by_horizon'] = item.get('losing_relevance_by_horizon')
            f = forecasts.get(prop)
            if f:
                med = {p['horizon_seconds']: p for p in f['points']}
                row['forecast'] = {f'{int(h / 3600)}h': {'median': med[h]['median'], 'p10_p90': [med[h]['quantiles'][0], med[h]['quantiles'][-1]],
                                                          'calibrated_90': med[h].get('calibrated_interval')} for h in horizons if h in med}
                row['forecast_unit'] = f['unit']
                row['forecast_series'] = [{'h': p['horizon_seconds'], 'median': round(p['median'], 4), 'p10': round(p['quantiles'][0], 4), 'p90': round(p['quantiles'][-1], 4),
                                           'cal': _interval(p.get('calibrated_interval'))} for p in f['points']]
                row['forecast_calibration'] = f.get('calibration_status')
            results.append(row)
        pic = decision.get('picture') or {}
        results.append({'place': name, 'entity_key': entity, 'property': '(whole picture)', 'status': pic.get('status'), 'warnings': pic.get('warnings', []),
                        'conflicts': [{'kind': c['kind'], 'dependent': c.get('dependent')} for c in decision.get('conflicts', []) if c['kind'] in REAL_CONFLICTS]})
    return results


# ------------------------------------------------------------------------------------------------ keeping the results
def persist_assessments(conn, vocab: Vocabulary, results: list[dict[str, Any]], rows: list[dict[str, Any]], cutoff: datetime, bundle_id: str, label: str) -> int:
    """One versioned, labelled CANDIDATE assessment per place+property, in the table that already carries a rule version beside a model version.

    probability_current_state stays empty: the schema only allows it for a calibrated, validated target, and this bundle is not that yet.
    The model's output rides in `uncertainty` with an explicit candidate flag, where analysts and the app can read it without it ever
    being mistaken for a verdict. Re-running with the same evidence and cutoff writes nothing new.
    """
    import hashlib
    from .db import as_role
    mode = MODE_OF.get(vocab.data_mode, 'live')
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for r in results:
        if r.get('property') and r['property'] != '(whole picture)' and 'claim_id' in r:
            groups[(r['entity_key'], r['property'])].append(r)
    written = 0
    with conn.cursor() as cur:
        cur.execute('SELECT knowledge_basis FROM ref.mode_bases WHERE mode_key = %s', (mode,))
        basis = cur.fetchone()[0]
        with as_role(conn, 'ft_engine'):
            for (entity, prop), items in groups.items():
                # the hash covers everything the model was shown about this place+property, so it only repeats when the evidence is identical
                mine = [r for r in rows if r['entity_key'] == entity and r['variable_key'] == prop]
                claim_ids = sorted(r['claim_id'] for r in mine)
                latest = max(mine, key=lambda r: (r['observed_end'], r['claim_id']), default=None)
                if latest is None:
                    continue
                digest = hashlib.sha256(json.dumps([claim_ids, cutoff.isoformat(), bundle_id, mode], sort_keys=True).encode()).hexdigest()
                losing = any(i.get('losing_relevance') for i in items)
                payload = {'candidate': True, 'bundle_released': False, 'provider': label, 'sources': [
                    {k: i.get(k) for k in ('source', 'claim_id', 'still_applies_now', 'still_applies_in', 'losing_relevance', 'head_disagreement', 'status', 'forecast', 'forecast_unit')}
                    for i in items]}
                cur.execute('''INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version,
                                   model_version, input_hash, flags, reason_codes, latest_received_claim_id, latest_accepted_claim_id, observation_age_seconds,
                                   uncertainty, calibration_status)
                               VALUES (%s, %s, %s, %s, %s, %s, 'model-shadow-v1', %s, %s, %s, %s, %s, %s, %s, %s, 'uncalibrated')
                               ON CONFLICT DO NOTHING''',
                            (vocab.entities[entity].entity_id, prop, mode, basis, cutoff, cutoff, bundle_id[:64], digest,
                             ['model_candidate', 'not_release_verified', 'shadow_only'], ['MODEL_RECONFIRMATION_FLAG'] if losing else [],
                             latest['claim_id'], latest['claim_id'], max(0.0, (cutoff - latest['observed_end']).total_seconds()), json.dumps({'model': payload}, default=str)))
                written += cur.rowcount
    return written


# ------------------------------------------------------------------------------------------------ what the pipeline view draws
def preview_rows(outcomes: list[Any], now: datetime) -> list[dict[str, Any]]:
    """The readings of THIS run, shaped like stored claims, so a dry run can show the model what it would see. Nothing is written.

    Their ids are negative (never a real claim id) and their review state is 'preview'. They enter at the moment we received them.
    """
    rows, n = [], 0
    for outcome in outcomes:
        for obs in outcome.observations:
            if obs.assertion != 'observation' or obs.entity_key is None or obs.observed_at is None:
                continue
            n -= 1
            numeric = isinstance(obs.value, (int, float))
            rows.append({'claim_id': n, 'entity_key': obs.entity_key, 'variable_key': obs.variable_key, 'value_num': float(obs.value) if numeric else None,
                         'value_text': None if numeric else str(obs.value), 'unit_key': obs.unit_key, 'observed_end': obs.observed_at,
                         'knowledge_at': max(outcome.item.received_at, obs.observed_at), 'title': outcome.item.source, 'review_state': 'preview'})
    return rows


def describe_bundle(settings: Settings) -> dict[str, Any]:
    """What the pipeline view shows about the model's parts, read from the bundle itself."""
    info: dict[str, Any] = {'heads': {'members': None, 'features': None, 'calibration': None}}
    try:
        heads = json.loads((settings.model_bundle / 'heads' / 'manifest.json').read_text(encoding='utf-8'))
        info['heads'] = {'members': sum(1 for k in heads['artifacts'] if k.startswith('member_')), 'features': len(heads.get('feature_names', [])),
                         'calibration': heads.get('calibration_status')}
    except Exception:
        pass
    return info


def build_charts(results: list[dict[str, Any]], rows: list[dict[str, Any]], vocab: Vocabulary, limit: int = 8) -> list[dict[str, Any]]:
    """The few place+property pictures worth drawing: what we held, what Chronos expects, how long each source's report still applies.

    Ranked: a forecast first, then more sources, then more disagreement between the three ensemble members. Everything else stays in the table.
    """
    series: dict[tuple, list[dict[str, Any]]] = defaultdict(list)
    for r in results:
        if r.get('curve'):
            series[(r['entity_key'], r['property'])].append(r)
    held: dict[tuple, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        held[(row['entity_key'], row['variable_key'])].append(row)
    by_claim = {f'claim-{row["claim_id"]}': row for row in rows}

    def value_of(claim_id):
        row = by_claim.get(claim_id) or {}
        return row.get('value_num') if row.get('value_num') is not None else row.get('value_text')

    def rank(item):
        entries = item[1]
        return (any(e.get('forecast_series') for e in entries), len(entries), max((max(e['spread'] or [0]) for e in entries), default=0))
    charts = []
    for (entity, prop), entries in sorted(series.items(), key=rank, reverse=True)[:limit]:
        forecast = next((e for e in entries if e.get('forecast_series')), None)
        variable = vocab.variables[prop]
        history = sorted(held[(entity, prop)], key=lambda r: r['observed_end'])[-120:]
        charts.append({
            'place': vocab.entities[entity].name, 'entity_key': entity, 'property': prop, 'kind': variable.kind, 'unit': variable.unit_key,
            'history': [{'t': iso(h['observed_end']), 'v': h['value_num'] if h['value_num'] is not None else h['value_text'], 'source': slug(h['title']), 'review': h['review_state']} for h in history],
            'forecast': forecast['forecast_series'] if forecast else None, 'forecast_unit': forecast.get('forecast_unit') if forecast else None,
            'sources': [{'source': e['source'], 'claim_value': value_of(e['claim_id']),
                         'claim_observed_at': iso(by_claim[e['claim_id']]['observed_end']) if e['claim_id'] in by_claim else None,
                         'still_applies_now': e['still_applies_now'], 'curve': e['curve'], 'members': e['members'], 'spread': e['spread'],
                         'losing_relevance': e['losing_relevance'], 'losing_by_horizon': e.get('losing_by_horizon')} for e in entries]})
    return charts


# ------------------------------------------------------------------------------------------------ the stage
def run_model_stage(conn, settings: Settings, vocab: Vocabulary, *, commit: bool = False, cutoff: datetime | None = None, include_pending: bool = False,
                    provider_kind: str = 'chronos', device: str = 'cpu', preview: list[Any] | None = None, keep_loaded: bool = False,
                    emit: Any = None, focus: set[str] | None = None, history_hours: float | None = None) -> dict[str, Any]:
    """`emit`: optional callback for live progress (model load, journal feed, decision). `keep_loaded`: reuse the loaded model next run.

    `focus` (live runs): judge only the places this run's inputs mention, and `history_hours` of evidence before the cutoff, so a person
    waiting on the page gets an answer in seconds rather than the minutes a whole incident's journal takes to rebuild.

    `preview`: this run's outcomes, shown to the model as if just received (a dry run's way of seeing what it would conclude)."""
    import time
    emit = emit or (lambda _event: None)
    registry = load_registry()
    covered = [k for k in registry['properties'] if k in vocab.variables and any(v == k for _, v in vocab.inventory)]
    summary: dict[str, Any] = {'status': 'not run', 'note': '', 'streams': [], 'results': [], 'skipped': {}}
    if not covered:
        summary.update(status='nothing to judge', note='the incident tracks none of the properties the model is configured for')
        return summary
    from .db import server_now
    cutoff = cutoff or server_now(conn)
    rows = fetch_rows(conn, vocab, covered, cutoff, include_pending)
    fresh = [r for r in preview_rows(preview, cutoff) if r['variable_key'] in covered] if preview else []
    rows = sorted(rows + fresh, key=lambda r: (r['knowledge_at'], r['claim_id']))
    held_back = 0
    if focus:
        kept = [r for r in rows if r['entity_key'] in focus]
        held_back, rows = len(rows) - len(kept), kept
    if history_hours:
        since = cutoff - timedelta(hours=history_hours)
        kept = [r for r in rows if r['claim_id'] < 0 or r['observed_end'] >= since]
        held_back, rows = held_back + len(rows) - len(kept), kept
    preview_note = ''
    if fresh:
        # The forecaster builds its grid from readings that were READY at the start of a 15-minute step, so readings that arrive a minute after a
        # boundary only count from the next one. Ask at the first step after they arrived, and say so, rather than decide at a moment that would
        # silently ignore them.
        step = registry['step_seconds']
        boundary = (int(max(r['knowledge_at'] for r in fresh).timestamp()) // step + 1) * step
        cutoff = max(cutoff, datetime.fromtimestamp(boundary, tz=timezone.utc) + timedelta(seconds=1))
        preview_note = (f'The model was asked at {cutoff:%H:%M} UTC, the first 15-minute step after these readings arrived: the forecaster only uses readings that were '
                        'ready at the start of a step.')
    if not rows:
        summary.update(status='no evidence', note=f'no reviewed claims about {", ".join(covered)} were known by {cutoff:%d %b %H:%M UTC}'
                       + ('' if include_pending else '. Claims still waiting for review are not shown to the model (use --model-pending to include them for a demo)'))
        return summary
    sources = sorted({slug(r['title']) for r in rows})
    clock, timing = time.monotonic, {}
    try:
        with tempfile.TemporaryDirectory(prefix='signal-model-') as state:
            started = clock()
            warm = is_loaded(provider_kind, device)
            emit({'type': 'model', 'phase': 'load', 'status': 'running', 'warm': warm, 'claims': len(rows), 'preview': len(fresh), 'cutoff': cutoff.isoformat()})
            service, bundle, label = build_service(settings, service_config(registry, vocab, sources), Path(state), provider_kind=provider_kind, device=device, keep=keep_loaded)
            timing['load_ms'] = int((clock() - started) * 1000)
            emit({'type': 'model', 'phase': 'load', 'status': 'done', 'warm': warm, 'ms': timing['load_ms'], 'label': label})
            started = clock()
            emit({'type': 'model', 'phase': 'feed', 'status': 'running', 'claims': len(rows)})
            evidence_to_claim, skipped = feed(service, registry, vocab, rows, vocab.incident_key)
            timing['feed_ms'] = int((clock() - started) * 1000)
            emit({'type': 'model', 'phase': 'feed', 'status': 'done', 'ms': timing['feed_ms'], 'fed': len(evidence_to_claim), 'skipped': skipped})
            started = clock()
            entities = sorted({r['entity_key'] for r in rows})
            emit({'type': 'model', 'phase': 'decide', 'status': 'running', 'entities': len(entities)})
            decisions = decide(service, entities, vocab.incident_key, cutoff)
            timing['decide_ms'] = int((clock() - started) * 1000)
            emit({'type': 'model', 'phase': 'decide', 'status': 'done', 'ms': timing['decide_ms'], 'entities': len(entities)})
            results = explain(decisions, evidence_to_claim, vocab, {f'claim-{r["claim_id"]}': r['observed_end'] for r in rows})
            service_id = bundle.manifest['bundle_id']
            chronos = dict(bundle.manifest['chronos'])
    except ModelUnavailable as error:
        summary.update(status='unavailable', note=str(error))
        return summary
    pending = sum(1 for r in rows if r['review_state'] == 'pending')
    if commit and conn.closed:
        summary['assessments_written'] = 0
        summary['persist_note'] = 'the database connection was lost during the model stage; nothing from it was stored'
    elif commit:
        summary['assessments_written'] = persist_assessments(conn, vocab, results, rows, cutoff, service_id, label)
    conflicts: dict[str, int] = defaultdict(int)
    for decision in decisions.values():
        for c in (decision.get('conflicts', []) if isinstance(decision, dict) else []):
            conflicts[f'{c["kind"]}{" (dependent)" if c.get("dependent") else ""}'] += 1
    summary.update(status='candidate results (bundle not release-verified)', note=f'{label}; bundle {service_id[:12]}', skipped=skipped, results=results,
                   fed=len(evidence_to_claim), claims_considered=len(rows), pending_included=pending, preview_included=len(fresh), cutoff=cutoff.isoformat(),
                   preview_note=preview_note, focus=sorted(focus or []), history_hours=history_hours, held_back=held_back, sources_assumed_independent=sources, timing=timing, conflicts=dict(conflicts), forecasts=sum(1 for r in results if r.get('forecast_series')),
                   bundle={'id': service_id, 'provider': label, 'device': device, 'chronos': chronos, **describe_bundle(settings)},
                   charts=build_charts(results, rows, vocab))
    summary['streams'] = describe(results)
    return summary


def describe(results: list[dict[str, Any]]) -> list[str]:
    lines = []
    for r in results:
        if r.get('property') == '(whole picture)' or 'error' in (r.get('status') or ''):
            if r.get('warnings'):
                lines.append(f'{r["place"]}: picture needs reconfirmation ({", ".join(r["warnings"])})')
            continue
        p = r.get('still_applies_now')
        if p is None:
            lines.append(f'{r["place"]} · {r["property"]} ({r["source"]}): model status "{r["status"]}"' + (f' ({"; ".join(r["reasons"][:2])})' if r['reasons'] else ''))
            continue
        later = r.get('still_applies_in', {})
        tail = ', '.join(f'{h}: {v:.0%}' for h, v in later.items())
        f = r.get('forecast', {}).get('1h')
        fc = f' · forecast +1h {f["median"]:.2f} {r.get("forecast_unit", "")} (p10–p90 {f["p10_p90"][0]:.2f}–{f["p10_p90"][1]:.2f})' if f else ''
        lines.append(f'{r["place"]} · {r["property"]}: the latest report ({r["source"]}) still applies now with probability {p:.0%}'
                     + (f'; later: {tail}' if tail else '') + fc + (' [losing relevance]' if r.get('losing_relevance') else ''))
    return lines
