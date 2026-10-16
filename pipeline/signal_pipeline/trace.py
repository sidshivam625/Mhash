"""The run trace: one JSON document that describes a whole run, stage by stage, for the website's "Model pipeline" page.

It is plain data, nothing is computed here that the pipeline did not already know: durations, counts, what each model was asked and
answered, and every caveat. The page only draws it, so a recorded run (a real run, saved) and a live one look and behave the same.

    receive -> judge -> preprocess -> understand (Gemini) -> validate -> ledger -> compare -> forecast (Chronos-2) -> freshness (MLP ensemble) -> report

Stage `status`: done | dry (ran, nothing written) | skipped (not asked for, or not possible here, with the reason in `detail`).
"""
from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import Settings
from .items import ItemOutcome, utcnow
from .report import RunResult, counts, needs_a_person

SCHEMA = 'signal-run-trace/1'
STAGE_ORDER = ['receive', 'judge', 'preprocess', 'understand', 'validate', 'ledger', 'compare', 'forecast', 'freshness', 'report']
LABELS = {'receive': 'Receive', 'judge': 'Judge', 'preprocess': 'Preprocess', 'understand': 'Understand (Gemini)', 'validate': 'Validate', 'ledger': 'Ledger',
          'compare': 'Compare sources', 'forecast': 'Forecast (Chronos-2)', 'freshness': 'Freshness (MLP ensemble)', 'report': 'Report'}

LIMITATIONS = [
    'The model bundle has not passed its release checks (no held-out benchmark stamp): every model result is a labelled candidate, shown beside the rules, never a verdict.',
    'The freshness heads were trained on synthetic data only; Chronos-2 is a frozen general forecaster. Applicability scores are experimental, not calibrated probabilities.',
    'Every source is assumed to be an independent origin unless told otherwise, so two outlets repeating one wire would look like two confirmations.',
    'Forecasts need readings on a 15-minute grid; irregular or hourly feeds get freshness scores but no forecast.',
    'Speech recognition can mishear names. A misheard place is rejected by the place registry, never silently matched.',
    'Gemini proposes claims as exact quotes and our code decides what is accepted. It does not verify truth: every accepted claim waits for a person.',
]


def _iso(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


def _llm_summary(log: list[dict[str, Any]], settings: Settings) -> dict[str, Any]:
    by_purpose: dict[str, dict[str, Any]] = {}
    for call in log:
        entry = by_purpose.setdefault(call['purpose'] or 'other', {'purpose': call['purpose'] or 'other', 'model': call['model'], 'calls': 0, 'cached': 0, 'latency_ms': 0,
                                                                   'input_tokens': 0, 'output_tokens': 0, 'thinking_tokens': 0})
        entry['calls'] += 0 if call['cached'] else 1
        entry['cached'] += 1 if call['cached'] else 0
        entry['latency_ms'] += call['latency_ms'] or 0
        for key in ('input_tokens', 'output_tokens', 'thinking_tokens'):
            entry[key] += call.get(key) or 0
    total = lambda key: sum(e[key] for e in by_purpose.values())
    return {'models': {'fast': settings.gemini_fast, 'main': settings.gemini_extract}, 'by_purpose': list(by_purpose.values()),
            'calls': total('calls'), 'cached': total('cached'), 'latency_ms': total('latency_ms'),
            'input_tokens': total('input_tokens'), 'output_tokens': total('output_tokens'), 'thinking_tokens': total('thinking_tokens')}


def item_view(outcome: ItemOutcome, names: dict[str, str], log: list[dict[str, Any]]) -> dict[str, Any]:
    calls = [c for c in log if c['item'] == outcome.item.name]
    return {
        'name': outcome.item.name, 'source': outcome.item.source, 'sha256': outcome.item.sha256[:16], 'bytes': len(outcome.item.data),
        'received_at': _iso(outcome.item.received_at), 'modality': outcome.modality,
        'judge': {'kind': outcome.decision.kind, 'confidence': outcome.decision.confidence, 'by': outcome.decision.by, 'reasons': outcome.decision.reasons,
                  'plan': outcome.decision.plan, 'needs': outcome.decision.needs},
        'timings': outcome.timings, 'notes': outcome.notes, 'classification': outcome.classification or None,
        'transcript': outcome.extra.get('transcript'), 'stored': outcome.stored or None,
        # the words as they arrived, for plain-text inputs only, so the page can mark the quotes that became claims
        'text': outcome.item.data[:6000].decode('utf-8', 'replace') if outcome.decision.kind == 'text_report' else None,
        'llm_calls': [{k: c.get(k) for k in ('purpose', 'model', 'cached', 'latency_ms', 'input_tokens', 'output_tokens', 'thinking_tokens', 'prompt_preview', 'response_preview')} for c in calls],
        'claims': [{'place': names.get(x.entity_key or '', x.entity_text), 'entity_key': x.entity_key, 'property': x.variable_key, 'value': x.value, 'unit': x.unit_key,
                    'observed_at': _iso(x.observed_at), 'time_basis': x.time_basis, 'assertion': x.assertion, 'warnings': x.warnings, 'passage': x.passage} for x in outcome.observations],
        'rejections': [{'reason': r.reason, 'detail': r.detail, 'excerpt': r.excerpt, 'suggestions': r.suggestions} for r in outcome.rejections]}


def build_trace(result: RunResult, settings: Settings, names: dict[str, str], log: list[dict[str, Any]] | None = None,
                durations: dict[str, int] | None = None, recorded_label: str = '') -> dict[str, Any]:
    log = log or []
    durations = durations or {}
    model = result.model or {}
    c = counts(result)
    items = [item_view(o, names, log) for o in result.outcomes]
    llm = _llm_summary(log, settings)
    ms = lambda key: sum(o.timings.get(key, 0) for o in result.outcomes)
    gemini_ms_by_item = {name: sum(call['latency_ms'] or 0 for call in log if call['item'] == name) for name in {o.item.name for o in result.outcomes}}
    kinds = Counter(o.decision.kind for o in result.outcomes)
    by = Counter(o.decision.by for o in result.outcomes)
    reasons = Counter(r.reason for o in result.outcomes for r in o.rejections)
    proposed = sum(int(m.group(1)) for o in result.outcomes for n in o.notes for m in [re.search(r'(\d+) claim\(s\) proposed', n)] if m)
    stored = sum((o.stored or {}).get('claims', 0) for o in result.outcomes)
    has_model = bool(model) and model.get('status', '').startswith('candidate')
    timing = model.get('timing', {})
    bundle = model.get('bundle', {})
    heads = bundle.get('heads', {})

    def stage(key: str, status: str, ms_value: int, counters: dict[str, Any], detail: str) -> dict[str, Any]:
        return {'id': key, 'label': LABELS[key], 'status': status, 'ms': ms_value, 'counts': counters, 'detail': detail}

    read_ms_without_gemini = max(0, ms('read_ms') - sum(gemini_ms_by_item.values()))
    stages = [
        stage('receive', 'done', 0, {'items': c['items'], 'bytes': sum(len(o.item.data) for o in result.outcomes)},
              'Each input is kept exactly as it arrived (hashed), with the first moment we saw it. Nothing in the content can change that time.'),
        stage('judge', 'done', ms('judge_ms'), {'items': c['items'], **dict(kinds)},
              f'Decided what each input is: {", ".join(f"{n} by {who}" for who, n in by.items())}. Rules read the file itself; Gemini is asked only when the rules are unsure.'),
        stage('preprocess', 'done', read_ms_without_gemini, {'modalities': dict(Counter(o.modality for o in result.outcomes))},
              'Prepared the way each kind needs: tables and series read column by column, PDFs and feeds turned into text, speech transcribed.'),
        stage('understand', 'done' if llm['calls'] + llm['cached'] else 'skipped', sum(gemini_ms_by_item.values()),
              {'gemini_calls': llm['calls'], 'from_cache': llm['cached'], 'claims_proposed': proposed, 'claims_accepted': c['claims_accepted'] + c['claims_unverified']},
              'Gemini proposes claims as exact quotes (and transcribes speech). Our own checks decide which are accepted.' if llm['calls'] + llm['cached']
              else 'Gemini was not used in this run (rules only).'),
        stage('validate', 'done', ms('validate_ms'), {'accepted': c['claims_accepted'], 'unverified': c['claims_unverified'], 'rejected': c['rejected'], **dict(reasons.most_common(4))},
              'Each claim must name a known place and property, a known unit, a sane value and a time that is not in the future. Everything else is rejected with a reason.'),
        stage('ledger', 'done' if result.committed else 'dry', durations.get('store_ms', 0), {'claims_stored': stored},
              'Stored as append-only evidence waiting for review.' if result.committed else 'Dry run: nothing was written. The claims shown are exactly what would be stored.'),
        stage('compare', 'done' if has_model else 'skipped', 0, model.get('conflicts', {}),
              'The deterministic layer classifies how each report relates to others (direct conflict, time difference, correction, compatible, dependent).' if has_model
              else 'Not run: the model stage was not requested or was not available.'),
        stage('forecast', 'done' if has_model else 'skipped', timing.get('load_ms', 0) + timing.get('decide_ms', 0),
              {'forecasts': model.get('forecasts', 0), 'series_fed': model.get('fed', 0)},
              'Chronos-2, frozen, forecasts each numeric series on a 15-minute grid with an uncertainty band.' if has_model else (model.get('note') or 'Not run.')),
        stage('freshness', 'done' if has_model else 'skipped', timing.get('decide_ms', 0),
              {'ensemble_members': heads.get('members'), 'features': heads.get('features'), 'claims_scored': sum(1 for r in model.get('results', []) if r.get('curve'))},
              'Three small neural networks, trained alike, read 48 features (age, delays, conflicts, source reliability, the forecast) and each draws how long a report keeps applying. Their disagreement is the uncertainty.' if has_model
              else 'Not run.'),
        stage('report', 'done', 0, {'needs_a_person': len(needs_a_person(result))}, 'Everything above, in words, with what still needs a person.')]

    return {
        'schema': SCHEMA,
        'run': {'incident_key': result.incident_key, 'incident_name': result.incident_name, 'started_at': _iso(result.started_at), 'finished_at': _iso(utcnow()),
                'mode': 'committed' if result.committed else 'dry_run', 'data_note': 'Simulated inputs and a simulated incident. No real disaster data.',
                'recorded': bool(recorded_label), 'label': recorded_label, 'summary': c, 'needs_a_person': needs_a_person(result)},
        'stages': stages,
        'models': {
            'gemini': {**llm, 'roles': ['judge', 'map columns', 'extract claims', 'speech to text']},
            'chronos': {'id': (bundle.get('chronos') or {}).get('id'), 'revision': (bundle.get('chronos') or {}).get('revision'), 'frozen': True,
                        'provider': bundle.get('provider'), 'device': bundle.get('device'), 'load_ms': timing.get('load_ms'), 'decide_ms': timing.get('decide_ms')},
            'ensemble': {'members': heads.get('members'), 'features': heads.get('features'), 'calibration': heads.get('calibration'), 'bundle_id': bundle.get('id')}},
        'items': items,
        'model': {'status': model.get('status', 'not run'), 'note': model.get('note', ''), 'cutoff': model.get('cutoff'), 'skipped': model.get('skipped', {}),
                  'preview_included': model.get('preview_included', 0), 'preview_note': model.get('preview_note', ''), 'pending_included': model.get('pending_included', 0), 'sources': model.get('sources_assumed_independent', []),
                  'charts': model.get('charts', []),
                  'table': [{k: r.get(k) for k in ('place', 'property', 'source', 'still_applies_now', 'still_applies_in', 'losing_relevance', 'head_disagreement', 'forecast', 'forecast_unit')}
                            for r in model.get('results', []) if r.get('still_applies_now') is not None][:200]},
        'limitations': LIMITATIONS + ([f'{n} reading(s) were not sent to the model: {why.replace("_", " ")}.' for why, n in (model.get('skipped') or {}).items()][:4]),
    }


def write_trace(trace: dict[str, Any], folder: Path, stamp: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f'run-{stamp}.trace.json'
    path.write_text(json.dumps(trace, indent=1, default=str), encoding='utf-8')
    return path


def publish_trace(trace: dict[str, Any], site_folder: Path, stamp: str, label: str, pdf_path: Path | None = None) -> Path:
    """Copy a trace into the website's public folder and list it in index.json, newest first. The page offers whatever the index lists."""
    site_folder.mkdir(parents=True, exist_ok=True)
    name = f'run-{stamp}.json'
    (site_folder / name).write_text(json.dumps(trace, default=str), encoding='utf-8')
    index_path = site_folder / 'index.json'
    index = json.loads(index_path.read_text(encoding='utf-8')) if index_path.exists() else {'runs': []}
    summary = trace['run']['summary']
    pdf_name = None
    if pdf_path is not None and pdf_path.exists():
        pdf_name = f'run-{stamp}.pdf'
        (site_folder / pdf_name).write_bytes(pdf_path.read_bytes())
    index['runs'] = [{'file': name, **({'pdf': pdf_name} if pdf_name else {}), 'label': label, 'started_at': trace['run']['started_at'], 'incident': trace['run']['incident_name'],
                      'items': summary['items'], 'claims': summary['claims_accepted'], 'model': trace['model']['status'].startswith('candidate'),
                      'gemini_calls': trace['models']['gemini']['calls']}] + [r for r in index['runs'] if r['file'] != name]
    index_path.write_text(json.dumps(index, indent=1), encoding='utf-8')
    return site_folder / name
