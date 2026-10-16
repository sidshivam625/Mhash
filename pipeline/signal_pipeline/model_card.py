"""The model card the Model pipeline page shows under "How the models were built". Every number is read from the team's handoff files
(the frozen bundle and its results folder); nothing is computed or estimated here.

    PYTHONPATH=pipeline python -m signal_pipeline.model_card            # writes frontend/public/pipeline-runs/model-card.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from .config import PIPELINE, Settings

# The 48 inputs of the freshness heads, grouped the way a person would ask about a report.
FEATURE_GROUPS: list[tuple[str, str, list[str]]] = [
    ('How old and how late', 'Age of the reading, how late it was delivered and processed, how long the source has been silent.',
     ['observation_age', 'delivery_delay', 'processing_delay', 'silence_duration']),
    ('How regular the data is', 'How many readings, how many gaps, how steady the reporting rhythm is.',
     ['observed_count', 'missing_fraction', 'coverage_fraction', 'cadence_median', 'cadence_std']),
    ('Where it is heading', 'Trend over the whole history and the last 8 and 32 steps, how fast it is changing.',
     ['history_std', 'trend_all', 'trend_8', 'trend_32', 'recent_change_rate', 'rate_std']),
    ('How close to changing state', 'How far the claimed value sits from the edge of what it claims (a threshold or band).',
     ['predicate_margin', 'normalized_margin', 'predicate_tolerance', 'normalized_tolerance']),
    ('What Chronos-2 expects', 'How far, and how widely, the Chronos-2 forecast moves over the horizon.',
     ['forecast_final_movement', 'forecast_final_width', 'forecast_quarter_movement', 'forecast_half_movement', 'forecast_mean_width', 'forecast_horizon']),
    ('For states (open, closed)', 'Whether the state matches, how often it flipped, how long it has been seen.',
     ['category_matches_predicate', 'category_transition_count', 'category_observed_duration', 'category_last_observation_age']),
    ('Who agrees', 'Direct conflicts, possible changes over time, independent and dependent confirmations.',
     ['direct_conflict_count', 'temporal_candidate_count', 'compatible_independent_count', 'dependent_comparison_count', 'independence_unknown_count']),
    ('Who said it', 'How often this source was right before, and how cleanly the quote was read.',
     ['source_resolved_count', 'source_past_correct_fraction', 'extraction_score']),
    ('What kind of claim', 'Numeric, state or event; threshold, band or exact state; snapshot, count or cumulative.',
     ['kind_numeric', 'kind_categorical', 'kind_event', 'predicate_le', 'predicate_ge', 'predicate_band', 'predicate_state',
      'aggregation_snapshot', 'aggregation_count', 'aggregation_cumulative', 'aggregation_interval']),
]


def _read(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def build(settings: Settings) -> dict[str, Any]:
    if settings.model_bundle is None:
        raise SystemExit('The model bundle was not found. Set FEELFREE_MODEL_HOME / FEELFREE_BUNDLE.')
    bundle = settings.model_bundle
    results = bundle.parent.parent / '04_final_results'
    heads = _read(bundle / 'heads' / 'manifest.json') or {}
    manifest = _read(bundle / 'manifest.json') or {}
    protocol = _read(bundle / 'protocol.json') or {}
    summary = _read(results / 'training' / 'TRAINING_SUMMARY.json') or {}
    status = _read(results / 'RESULTS_STATUS.json') or {}
    extraction = _read(results / 'extraction_comparison.json') or {}
    names = heads.get('feature_names', [])
    grouped = {n for _, _, members in FEATURE_GROUPS for n in members}
    groups = [{'title': t, 'about': a, 'features': [n for n in members if n in names]} for t, a, members in FEATURE_GROUPS]
    if leftover := [n for n in names if n not in grouped]:
        groups.append({'title': 'Other', 'about': '', 'features': leftover})
    return {
        'schema': 'signal-model-card/1',
        'source': 'Read from the team\'s model handoff (03_checkpoint/bundle and 04_final_results). Nothing here is estimated by the website.',
        'bundle': {'id': manifest.get('bundle_id'), 'model_id': manifest.get('model_id'), 'version': manifest.get('version'), 'purpose': manifest.get('purpose'),
                   'runtime_training': manifest.get('runtime_training')},
        'chronos': manifest.get('chronos', {}),
        'heads': {'version': heads.get('version'), 'spec': heads.get('spec', {}), 'feature_count': len(names), 'feature_groups': groups,
                  'members': [{'member': m.get('member'), 'seed': m.get('seed'), 'best_epoch': m.get('best_epoch'), 'best_validation_loss': m.get('best_validation_loss'),
                               'history': [[h['epoch'], h['validation_loss']] for h in m.get('history', [])]} for m in heads.get('members', [])],
                  'groups_by_role': {role: len(groups_) for role, groups_ in (heads.get('groups_by_role') or {}).items()},
                  'train_samples': summary.get('train_samples')},
        'protocol': {k: protocol.get(k) for k in ('version', 'forecast_steps', 'scored_horizons', 'losing_relevance_threshold', 'relevance', 'forecast', 'reference')},
        'status': status,
        'extraction': {k: extraction.get(k) for k in ('vertex_model', 'review_type', 'gold_items', 'vertex_correct', 'local_correct', 'vertex_tokens_per_item',
                                                       'selected_provider', 'selection_basis')},
    }


def main(argv: list[str] | None = None) -> int:
    argv = argv or sys.argv[1:]
    settings = Settings.load(argv[0] if argv else '.env')
    out = PIPELINE.parent / 'frontend' / 'public' / 'pipeline-runs' / 'model-card.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(build(settings), indent=1), encoding='utf-8')
    print(f'wrote {out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
