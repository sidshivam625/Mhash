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
from datetime import datetime, timezone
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


def build_service(settings: Settings, config: dict[str, Any], state_dir: Path, *, provider_kind: str = 'chronos', device: str = 'cpu'):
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
            f = forecasts.get(prop)
            if f:
                med = {p['horizon_seconds']: p for p in f['points']}
                row['forecast'] = {f'{int(h / 3600)}h': {'median': med[h]['median'], 'p10_p90': [med[h]['quantiles'][0], med[h]['quantiles'][-1]],
                                                          'calibrated_90': med[h].get('calibrated_interval')} for h in horizons if h in med}
                row['forecast_unit'] = f['unit']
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


# ------------------------------------------------------------------------------------------------ the stage
def run_model_stage(conn, settings: Settings, vocab: Vocabulary, *, commit: bool = False, cutoff: datetime | None = None, include_pending: bool = False,
                    provider_kind: str = 'chronos', device: str = 'cpu') -> dict[str, Any]:
    registry = load_registry()
    covered = [k for k in registry['properties'] if k in vocab.variables and any(v == k for _, v in vocab.inventory)]
    summary: dict[str, Any] = {'status': 'not run', 'note': '', 'streams': [], 'results': [], 'skipped': {}}
    if not covered:
        summary.update(status='nothing to judge', note='the incident tracks none of the properties the model is configured for')
        return summary
    from .db import server_now
    cutoff = cutoff or server_now(conn)
    rows = fetch_rows(conn, vocab, covered, cutoff, include_pending)
    if not rows:
        summary.update(status='no evidence', note=f'no reviewed claims about {", ".join(covered)} were known by {cutoff:%d %b %H:%M UTC}'
                       + ('' if include_pending else '. Claims still waiting for review are not shown to the model (use --model-pending to include them for a demo)'))
        return summary
    sources = sorted({slug(r['title']) for r in rows})
    try:
        with tempfile.TemporaryDirectory(prefix='signal-model-') as state:
            service, bundle, label = build_service(settings, service_config(registry, vocab, sources), Path(state), provider_kind=provider_kind, device=device)
            evidence_to_claim, skipped = feed(service, registry, vocab, rows, vocab.incident_key)
            entities = sorted({r['entity_key'] for r in rows})
            decisions = decide(service, entities, vocab.incident_key, cutoff)
            results = explain(decisions, evidence_to_claim, vocab, {f'claim-{r["claim_id"]}': r['observed_end'] for r in rows})
            service_id = bundle.manifest['bundle_id']
    except ModelUnavailable as error:
        summary.update(status='unavailable', note=str(error))
        return summary
    pending = sum(1 for r in rows if r['review_state'] == 'pending')
    if commit:
        summary['assessments_written'] = persist_assessments(conn, vocab, results, rows, cutoff, service_id, label)
    summary.update(status='candidate results (bundle not release-verified)', note=f'{label}; bundle {service_id[:12]}', skipped=skipped, results=results,
                   fed=len(evidence_to_claim), claims_considered=len(rows), pending_included=pending, cutoff=cutoff.isoformat(), sources_assumed_independent=sources)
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
