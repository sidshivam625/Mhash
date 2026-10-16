"""The run report: what came in, what the judge decided, what was read, what could not be and why, and what a person has to do.

Written for the person running the pipeline or reviewing its output, in plain words. The same facts are also available as JSON
for the app. Nothing here is a score: counts are counts, and every rejection says why.
"""
from __future__ import annotations

import json
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from .items import ItemOutcome, Observation


@dataclass
class RunResult:
    incident_key: str
    incident_name: str
    started_at: datetime
    committed: bool
    outcomes: list[ItemOutcome] = field(default_factory=list)
    model: dict[str, Any] | None = None
    notes: list[str] = field(default_factory=list)
    durations: dict[str, int] = field(default_factory=dict)      # milliseconds: store_ms, model_ms, total_ms
    llm_log: list[dict[str, Any]] = field(default_factory=list)  # every Gemini call (or cache hit) of the run


def _when(obs: Observation) -> str:
    if obs.observed_at is None:
        return 'time unknown'
    stamp = obs.observed_at.strftime('%d %b %H:%M UTC')
    return stamp if obs.time_basis == 'exact' else f'{stamp} (assumed zone)'


def _value(obs: Observation) -> str:
    unit = f' {obs.unit_key}' if obs.unit_key else ''
    text = f'{obs.value:g}{unit}' if isinstance(obs.value, float) else f'{obs.value}'
    return f'NOT {text}' if 'wording_is_negated' in obs.warnings else text


def counts(result: RunResult) -> dict[str, int]:
    return {
        'items': len(result.outcomes),
        'read': sum(1 for o in result.outcomes if o.observations),
        'claims_accepted': sum(1 for o in result.outcomes for x in o.observations if x.assertion == 'observation'),
        'claims_unverified': sum(1 for o in result.outcomes for x in o.observations if x.assertion != 'observation'),
        'rejected': sum(len(o.rejections) for o in result.outcomes),
        'llm_calls': sum(o.llm_calls for o in result.outcomes),
    }


def needs_a_person(result: RunResult) -> list[str]:
    todo: list[str] = []
    unknown = Counter()
    for o in result.outcomes:
        for r in o.rejections:
            if r.reason in ('unknown_place', 'unresolved_or_ambiguous_entity'):
                unknown[(r.detail.split('"')[1] if r.detail.count('"') >= 2 else r.excerpt[:60], tuple(r.suggestions))] += 1
        for need in o.decision.needs:
            if o.extra.get('transcript') and need.startswith('speech-to-text'):      # it WAS transcribed: the advice no longer applies
                continue
            todo.append(f'{o.item.name}: {need}')
        for n in o.notes:
            if n.startswith('this PDF has no text layer'):
                todo.append(f'{o.item.name}: {n}')
        if any('timezone_assumed' in w for x in o.observations for w in x.warnings):
            zone = next(w.split(':', 1)[1] for x in o.observations for w in x.warnings if w.startswith('timezone_assumed'))
            todo.append(f'{o.item.name}: times had no time zone, so {zone} (the incident\'s zone) was assumed. Confirm that is right.')
    for (name, suggestions), n in unknown.items():
        hint = f' Did you mean: {", ".join(suggestions)}?' if suggestions else ''
        todo.append(f'Unknown place "{name}" ({n} mention{"s" if n > 1 else ""}). Add it to the incident or confirm an alias.{hint}')
    return list(dict.fromkeys(todo))


HEAVY = ('curve', 'members', 'spread', 'forecast_series', 'losing_by_horizon')


def _slim_model(model: dict[str, Any] | None) -> dict[str, Any] | None:
    """The JSON report keeps the model's answers but not the drawing data (whole curves), which live in the run trace."""
    if not model:
        return model
    return {**{k: v for k, v in model.items() if k != 'charts'}, 'results': [{k: v for k, v in r.items() if k not in HEAVY} for r in model.get('results', [])]}


def to_json(result: RunResult) -> dict[str, Any]:
    return {
        'incident': result.incident_key, 'started_at': result.started_at.isoformat(), 'committed': result.committed,
        'summary': counts(result), 'needs_a_person': needs_a_person(result), 'model': _slim_model(result.model), 'notes': result.notes,
        'items': [{
            'name': o.item.name, 'source': o.item.source, 'sha256': o.item.sha256, 'received_at': o.item.received_at.isoformat(),
            'judged_as': asdict(o.decision), 'notes': o.notes, 'classification': o.classification, 'stored': o.stored, 'llm_calls': o.llm_calls,
            'observations': [{'place': x.entity_key, 'property': x.variable_key, 'value': x.value, 'unit': x.unit_key,
                              'observed_at': x.observed_at.isoformat() if x.observed_at else None, 'time_basis': x.time_basis,
                              'assertion': x.assertion, 'warnings': x.warnings, 'passage': x.passage, 'where': x.origin} for x in o.observations],
            'rejections': [asdict(r) for r in o.rejections]} for o in result.outcomes]}


def to_markdown(result: RunResult, vocab_names: dict[str, str] | None = None) -> str:
    names = vocab_names or {}
    c = counts(result)
    mode = 'WRITTEN to the database (waiting in the review queue)' if result.committed else 'DRY RUN: nothing was written'
    out = [f'# Pipeline run: {result.incident_name}', '',
           f'- Incident: `{result.incident_key}`', f'- Started: {result.started_at.strftime("%d %b %Y %H:%M UTC")}', f'- Mode: **{mode}**', '',
           '## In one glance', '',
           '| Items | Read | Claims accepted | Unverified wording | Could not use | LLM calls |', '|---|---|---|---|---|---|',
           f'| {c["items"]} | {c["read"]} | {c["claims_accepted"]} | {c["claims_unverified"]} | {c["rejected"]} | {c["llm_calls"]} |', '',
           '"Claims accepted" are well-formed, about something this incident tracks, and in a known unit. They are **not verified**: every one waits '
           'for an analyst in the review queue. "Unverified wording" are negations, questions, uncertain or planned statements, stored so they are '
           'visible but never counted as an observed state.', '']
    todo = needs_a_person(result)
    out += ['## What needs a person', '']
    out += [f'- {t}' for t in todo] if todo else ['- Nothing. Every item was understood.']
    out += ['', '## What came in, and what the judge decided', '', '| File | From | Judged as | Confidence | Read | Could not use |', '|---|---|---|---|---|---|']
    for o in result.outcomes:
        out.append(f'| {o.item.name} | {o.item.source} | {o.decision.kind.replace("_", " ")} ({o.decision.by}) | {int(o.decision.confidence * 100)}% | '
                   f'{len(o.observations)} | {len(o.rejections)} |')
    for o in result.outcomes:
        out += ['', f'### {o.item.name}', '', f'- **Judged as {o.decision.kind.replace("_", " ")}** ({int(o.decision.confidence * 100)}%, by {o.decision.by}): ' + '; '.join(o.decision.reasons),
                '- Preprocessing plan: ' + ' → '.join(o.decision.plan[: len(o.decision.plan) - 4] or o.decision.plan)]
        if o.classification:
            out.append(f'- Read as a **{o.classification.get("category")}** report, urgency {o.classification.get("urgency")} (a label from the extractor, not a verified fact)')
        for n in o.notes:
            out.append(f'- {n}')
        if o.stored:
            out.append(f'- Stored: {o.stored.get("claims", 0)} claim(s) in {o.stored.get("records", 0)} record(s); '
                       f'{o.stored.get("duplicates", 0)} already present; dataset `{o.stored.get("dataset", "")}`')
        if o.observations:
            out += ['', '| Place | Property | Value | When | Kind | Checks / assumptions |', '|---|---|---|---|---|---|']
            for x in o.observations[:40]:
                kind = 'observation' if x.assertion == 'observation' else f'**{x.assertion}** (not an observed state)'
                out.append(f'| {names.get(x.entity_key or "", x.entity_text)} | {x.variable_key} | {_value(x)} | {_when(x)} | {kind} | {", ".join(x.warnings) or "none"} |')
            if len(o.observations) > 40:
                out.append(f'| … | | | | | {len(o.observations) - 40} more |')
        if o.rejections:
            out += ['', '**Could not use:**', '']
            for r in o.rejections[:25]:
                hint = f' Did you mean: {", ".join(r.suggestions)}?' if r.suggestions else ''
                out.append(f'- `{r.reason}`: {r.detail or "see the excerpt"}.{hint} _"{r.excerpt[:120]}"_')
            if len(o.rejections) > 25:
                out.append(f'- … {len(o.rejections) - 25} more')
    if result.model:
        out += ['', '## What the model said', '']
        out += _model_section(result.model)
    if result.notes:
        out += ['', '## Notes', ''] + [f'- {n}' for n in result.notes]
    return '\n'.join(out) + '\n'


def _pct(value: Any) -> str:
    return f'{value:.0%}' if isinstance(value, (int, float)) else '–'


def _model_section(model: dict[str, Any]) -> list[str]:
    lines = [f'- Status: **{model.get("status", "not run")}**. {model.get("note", "")}']
    rows = [r for r in model.get('results', []) if r.get('still_applies_now') is not None or r.get('still_applies_in')]
    if rows:
        lines += ['- These are **candidate** results: the bundle has not passed its release checks and was trained on synthetic data only, so '
                  'read them as a second opinion beside the rules, never as a verdict. "Still applies" means: how likely the latest report from that '
                  'source still describes the situation, at that moment.', '',
                  '| Place | Property | Source | Still applies now | in 1 h | in 6 h | in 24 h | Forecast +1 h | Flag |', '|---|---|---|---|---|---|---|---|---|']
        for r in rows[:40]:
            later = r.get('still_applies_in') or {}
            f = (r.get('forecast') or {}).get('1h')
            fc = f'{f["median"]:.2f} {r.get("forecast_unit", "")} (p10–p90 {f["p10_p90"][0]:.2f}–{f["p10_p90"][1]:.2f})' if f else 'no forecast'
            lines.append(f'| {r["place"]} | {r["property"]} | {r["source"]} | {_pct(r.get("still_applies_now"))} | {_pct(later.get("1h"))} | {_pct(later.get("6h"))} | '
                         f'{_pct(later.get("24h"))} | {fc} | {"losing relevance" if r.get("losing_relevance") else ""} |')
    if len(rows) > 40:
        lines.append(f'- … {len(rows) - 40} more place/source rows are in the JSON report.')
    for r in model.get('results', []):
        if r.get('property') == '(whole picture)':
            notes = [*(r.get('warnings') or []), *(f'{c["kind"]}' for c in r.get('conflicts', []))]
            if notes:
                lines.append(f'- {r["place"]}: {", ".join(notes)}')
        elif 'error' in (r.get('status') or ''):
            lines.append(f'- {r["place"]}: the model could not judge this place ({r.get("note", "")})')
    if model.get('skipped'):
        lines.append('- Not sent to the model: ' + '; '.join(f'{n} × {why.replace("_", " ")}' for why, n in model['skipped'].items()))
    if model.get('pending_included'):
        lines.append(f'- {model["pending_included"]} of the {model.get("claims_considered")} claims judged were still waiting for human review (--model-pending).')
    if model.get('sources_assumed_independent'):
        lines.append('- Every source is treated as an independent origin unless told otherwise; two outlets repeating one wire would look like two confirmations.')
    if model.get('assessments_written') is not None:
        lines.append(f'- Stored {model["assessments_written"]} candidate assessment(s), labelled `model-shadow-v1`, apart from the rule verdicts.')
    return lines
