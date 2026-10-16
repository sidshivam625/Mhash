"""The run trace is what the website draws, so its shape and its honesty matter: stages in order, what ran and what did not, and the caveats."""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))

from helpers import make_vocab                                               # noqa: E402
from signal_pipeline.config import Settings                                  # noqa: E402
from signal_pipeline.items import Observation, RawItem                       # noqa: E402
from signal_pipeline.judge import judge                                      # noqa: E402
from signal_pipeline.model_stage import build_charts, preview_rows           # noqa: E402
from signal_pipeline.report import RunResult                                 # noqa: E402
from signal_pipeline.run import process                                      # noqa: E402
from signal_pipeline.trace import STAGE_ORDER, build_trace, publish_trace    # noqa: E402

NOW = datetime(2026, 10, 15, 12, 0, tzinfo=timezone.utc)
SETTINGS = Settings.load('nonexistent.env')


BULLETIN = 'Control room bulletin for the district, issued for the flood response team.' + chr(10) + 'Road R12 is closed at 2026-10-15T08:00:00Z.' + chr(10)


def outcome(text: str):
    item = RawItem('bulletin.txt', text.encode(), 'Control room (test)', NOW)
    return process(item, make_vocab(), NOW, settings=SETTINGS)


def run_result(*outcomes):
    result = RunResult('demo', 'Demo incident', NOW, committed=False)
    result.outcomes.extend(outcomes)
    return result


def test_the_trace_lists_every_stage_in_order_and_says_what_did_not_run():
    result = run_result(outcome('Control room bulletin for the district, issued for the flood response team.\nRoad R12 is closed at 2026-10-15T08:00:00Z.\n'))
    trace = build_trace(result, SETTINGS, {'road-r12': 'Road R12 (fictional)'})
    assert [s['id'] for s in trace['stages']] == STAGE_ORDER
    by = {s['id']: s for s in trace['stages']}
    assert by['ledger']['status'] == 'dry' and 'nothing was written' in by['ledger']['detail'].lower()
    assert by['understand']['status'] == 'skipped' and by['forecast']['status'] == 'skipped' and by['freshness']['status'] == 'skipped'
    assert by['validate']['counts']['accepted'] == 1
    assert trace['run']['mode'] == 'dry_run' and 'Simulated' in trace['run']['data_note']
    assert any('release checks' in text for text in trace['limitations'])         # the candidate caveat is never dropped
    json.dumps(trace)                                                           # plain data: it must serialise


def test_a_claim_in_the_trace_carries_its_place_name_quote_and_flags():
    trace = build_trace(run_result(outcome(BULLETIN)), SETTINGS, {'road-r12': 'Road R12 (fictional)'})
    claim = trace['items'][0]['claims'][0]
    assert claim['place'] == 'Road R12 (fictional)' and claim['value'] == 'blocked' and 'Road R12 is closed' in claim['passage']
    assert trace['items'][0]['judge']['kind'] == 'text_report' and trace['items'][0]['timings']['judge_ms'] >= 0


def test_gemini_calls_are_summed_by_purpose_and_cache_hits_are_counted_apart():
    log = [{'purpose': 'speech_to_text', 'item': 'bulletin.txt', 'model': 'm', 'cached': False, 'latency_ms': 900, 'input_tokens': 100, 'output_tokens': 20, 'thinking_tokens': 5},
           {'purpose': 'extract_claims', 'item': 'bulletin.txt', 'model': 'm', 'cached': True, 'latency_ms': 0, 'input_tokens': None, 'output_tokens': None, 'thinking_tokens': None}]
    trace = build_trace(run_result(outcome(BULLETIN)), SETTINGS, {}, log)
    g = trace['models']['gemini']
    assert (g['calls'], g['cached'], g['input_tokens'], g['latency_ms']) == (1, 1, 100, 900)
    assert {p['purpose'] for p in g['by_purpose']} == {'speech_to_text', 'extract_claims'}
    assert next(s for s in trace['stages'] if s['id'] == 'understand')['status'] == 'done'
    assert len(trace['items'][0]['llm_calls']) == 2


def test_preview_rows_show_the_model_this_runs_readings_without_storing_anything():
    obs = Observation('Mainao', 'gauge_height', 6.9, 'm', datetime(2026, 10, 15, 11, 0, tzinfo=timezone.utc), 'exact', entity_key='river-gauge-1')
    unusable = [Observation('x', 'gauge_height', 1.0, 'm', None, 'unknown', entity_key='river-gauge-1'),                      # no exact time: cannot be fed
                Observation('y', 'accessibility', 'blocked', None, NOW, 'exact', assertion='unverified', entity_key='road-r12')]   # not an observation
    out = outcome('x')
    out.observations = [obs, *unusable]
    rows = preview_rows([out], NOW)
    assert len(rows) == 1 and rows[0]['claim_id'] < 0 and rows[0]['review_state'] == 'preview' and rows[0]['value_num'] == 6.9
    assert rows[0]['title'] == 'Control room (test)' and rows[0]['knowledge_at'] >= rows[0]['observed_end']


def test_charts_rank_a_forecast_first_and_keep_the_three_networks():
    vocab = make_vocab()
    curve = [round(1 - i / 100, 3) for i in range(97)]
    base = {'entity_key': 'river-gauge-1', 'property': 'gauge_height', 'place': 'River gauge 1', 'losing_relevance': False, 'spread': [0.1] * 97, 'members': [curve, curve, curve], 'curve': curve,
            'still_applies_now': 0.9, 'claim_id': 'claim-1'}
    results = [{**base, 'source': 'a'}, {**base, 'source': 'b', 'forecast_series': [{'h': 900, 'median': 2.0, 'p10': 1.5, 'p90': 2.5, 'cal': None}], 'forecast_unit': 'm'}]
    rows = [{'claim_id': 1, 'entity_key': 'river-gauge-1', 'variable_key': 'gauge_height', 'value_num': 2.0, 'value_text': None, 'unit_key': 'm', 'observed_end': NOW, 'knowledge_at': NOW, 'title': 'Gauge feed', 'review_state': 'accepted'}]
    [chart] = build_charts(results, rows, vocab)
    assert chart['forecast'] and len(chart['sources']) == 2 and len(chart['sources'][0]['members']) == 3 and chart['history'][0]['v'] == 2.0


def test_publishing_lists_runs_newest_first_and_keeps_the_pdf(tmp_path):
    trace = build_trace(run_result(outcome(BULLETIN)), SETTINGS, {})
    pdf = tmp_path / 'r.pdf'
    pdf.write_bytes(b'%PDF-1.4')
    publish_trace(trace, tmp_path / 'site', '20261015T120000Z', 'First', pdf)
    publish_trace(trace, tmp_path / 'site', '20261015T130000Z', 'Second')
    index = json.loads((tmp_path / 'site' / 'index.json').read_text(encoding='utf-8'))['runs']
    assert [r['label'] for r in index] == ['Second', 'First'] and index[1]['pdf'] == 'run-20261015T120000Z.pdf' and 'pdf' not in index[0]
    assert (tmp_path / 'site' / 'run-20261015T120000Z.pdf').read_bytes() == b'%PDF-1.4'


def test_a_real_forecast_point_is_kept_and_an_interval_that_is_not_a_pair_is_dropped():
    """The package's forecast point is {target_at, horizon_seconds, median, quantiles}; calibrated_interval may be absent or a status, not numbers."""
    from signal_pipeline.model_stage import explain
    vocab = make_vocab()
    quantiles = [6.2, 6.4, 6.6, 6.8, 7.0, 7.2, 7.4, 7.6, 7.8]
    assessment = {'current_applicability_probability': 0.7, 'relevance_curve': [0.7] * 97, 'ensemble_relevance_std': [0.05] * 97, 'member_curves': [[0.7] * 97] * 3, 'calibration_status': 'x'}
    decision = {'claim_assessments': [{'claim_id': 'e1', 'source': 's', 'property': 'gauge_height', 'assessment': assessment, 'losing_relevance': False}],
                'forecasts': [{'stream': ('river-gauge-1', 'gauge_height', 'm', 'unknown', 'default', 'demo', 's'), 'unit': 'm', 'calibration_status': 'uncalibrated',
                               'points': [{'target_at': 't', 'horizon_seconds': 900 * (i + 1), 'median': 7.0, 'quantiles': quantiles,
                                           **({'calibrated_interval': 'not_fitted'} if i == 0 else {'calibrated_interval': [6.0, 8.0]} if i == 1 else {})} for i in range(96)]}],
                'picture': {}, 'conflicts': []}
    rows = explain({'river-gauge-1': decision}, {'e1': 'claim-1'}, vocab, {'claim-1': NOW})
    row = next(r for r in rows if r.get('property') == 'gauge_height')
    series = row['forecast_series']
    assert len(series) == 96 and series[0]['h'] == 900 and series[0]['p10'] == 6.2 and series[0]['p90'] == 7.8
    assert series[0]['cal'] is None and series[1]['cal'] == [6.0, 8.0] and series[2]['cal'] is None      # a status string never reaches the chart
    assert len(row['curve']) == 97 and len(row['members']) == 3
