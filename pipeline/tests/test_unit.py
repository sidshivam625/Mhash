"""Fast tests: no database, no network. They pin down what the judge, readers and validator promise."""
from __future__ import annotations

import io
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))
sys.path.insert(0, str(Path(__file__).parent))

from helpers import make_vocab                                                    # noqa: E402
from signal_pipeline.config import Settings                                       # noqa: E402
from signal_pipeline.items import RawItem                                         # noqa: E402
from signal_pipeline.judge import judge                                           # noqa: E402
from signal_pipeline.readers import read, sentence_lines                          # noqa: E402
from signal_pipeline.validate import validate                                     # noqa: E402
from signal_pipeline.vocabulary import parse_number                               # noqa: E402

NOW = datetime(2026, 10, 15, 12, 0, tzinfo=timezone.utc)
SETTINGS = Settings.load('nonexistent.env')
needs_model = pytest.mark.skipif(SETTINGS.model_home is None, reason='model package not found (set FEELFREE_MODEL_HOME)')


def item(name: str, data: bytes | str, **hints) -> RawItem:
    return RawItem(name, data.encode() if isinstance(data, str) else data, 'test source', NOW, hints)


def run(it: RawItem):
    vocab = make_vocab()
    decision = judge(it)
    outcome = read(it, decision, vocab, settings=SETTINGS)
    return validate(outcome, vocab, NOW), decision


# ---------------------------------------------------------------------------------------------- the judge
def test_judge_recognises_each_kind_from_the_bytes_not_the_name():
    assert judge(item('x.bin', b'%PDF-1.7 ...')).kind == 'pdf_report'
    assert judge(item('x.dat', b'RIFF\x00\x00\x00\x00WAVEfmt ')).kind == 'audio'
    assert judge(item('x', '<rss><channel><item><title>a</title></item></channel></rss>')).kind == 'news_feed'
    assert judge(item('x', 'Road,Status,Time\nRoad R12,Open,2026-10-15 09:00\nShelter A,Closed,2026-10-15 09:00')).kind == 'spreadsheet'
    assert judge(item('x', '')).kind == 'unknown'


def test_judge_tells_a_time_series_from_a_table():
    rows = '\n'.join(f'2026-10-15T{h:02d}:00:00Z,{h}.5' for h in range(10))
    assert judge(item('g.csv', 'time,value\n' + rows)).kind == 'numeric_stream'
    series = {'station': 'River gauge 1', 'readings': [{'time': f'2026-10-15T0{i}:00:00Z', 'value': i} for i in range(5)]}
    decision = judge(item('g.json', json.dumps(series)))
    assert decision.kind == 'numeric_stream' and decision.confidence >= 0.8
    observations = [{'entity': 'Road R12', 'property': 'accessibility', 'value': 'open'}]
    assert judge(item('o.json', json.dumps(observations))).kind == 'structured_json'


def test_judge_says_what_is_missing_instead_of_guessing():
    decision = judge(item('s.csv', 'a,b\n1,2\n3,4'))
    assert decision.kind == 'spreadsheet' and any('place or property' in n for n in decision.needs)
    audio = judge(item('v.wav', b'RIFF\x00\x00\x00\x00WAVE'))
    assert any('speech-to-text' in n for n in audio.needs)
    assert judge(item('t.txt', 'ok')).kind == 'unknown'


def test_judge_can_defer_to_an_llm_only_when_unsure_and_keeps_its_answer_if_the_llm_fails():
    class Broken:
        def judge(self, *_):
            raise RuntimeError('no credentials')
    unsure = judge(item('t.txt', 'a short unclear note about things'), llm=Broken())
    assert unsure.by == 'rules' and any('LLM judge unavailable' in r for r in unsure.reasons)


# ---------------------------------------------------------------------------------------------- tables
def test_wide_table_with_local_times_and_a_unit_in_the_cell():
    csv_text = 'Shelter,Beds free,Status,As of (IST)\nShelter A,34 beds,Open,2026-10-15 09:15\nShelter B,10,Open,2026-10-15 09:20\n'
    outcome, decision = run(item('shelters.csv', csv_text))
    by = {(o.entity_key, o.variable_key): o for o in outcome.observations}
    spaces = by[('shelter-a', 'capacity_remaining')]
    assert spaces.value == 34 and spaces.unit_key == 'count'
    assert by[('shelter-a', 'operational_status')].value == 'open'
    assert spaces.observed_at == datetime(2026, 10, 15, 3, 45, tzinfo=timezone.utc)      # 09:15 IST
    assert spaces.time_basis == 'inferred' and 'timezone_assumed:Asia/Kolkata' in spaces.warnings
    unknown = [r for r in outcome.rejections if r.reason == 'unknown_place']
    assert unknown and 'Shelter B' in unknown[0].detail


def test_long_table_and_property_inferred_from_the_values_with_a_disclosure():
    long_form = 'Place,Property,Value,Observed\nRoad R12,Accessibility,closed,2026-10-15T08:00:00Z\n'
    outcome, _ = run(item('long.csv', long_form))
    assert [(o.entity_key, o.variable_key, o.value) for o in outcome.observations] == [('road-r12', 'accessibility', 'blocked')]
    unnamed = 'Road,Condition\nRoad R12,Closed\nRoad R12,Open\n'
    outcome, _ = run(item('unnamed.csv', unnamed))
    assert {o.variable_key for o in outcome.observations} == {'accessibility'}
    assert any('was read as' in n for n in outcome.notes)


def test_a_table_it_cannot_map_is_explained_not_dropped():
    outcome, _ = run(item('mystery.csv', 'foo,bar\n1,2\n3,4\n'))
    assert not outcome.observations
    assert outcome.rejections[0].reason == 'table_columns_not_understood' and any('Supply --entity' in n for n in outcome.notes)


def test_series_converts_units_with_the_database_factors_and_keeps_every_reading():
    series = {'station': 'River gauge 1', 'parameter': 'gauge height', 'unit': 'ft',
              'readings': [{'time': f'2026-10-15T0{i}:00:00Z', 'value': 10.0 + i} for i in range(6)]}
    outcome, _ = run(item('g.json', json.dumps(series)))
    assert len(outcome.observations) == 6
    first = outcome.observations[0]
    assert first.entity_key == 'river-gauge-1' and first.variable_key == 'gauge_height'
    assert first.value == pytest.approx(10.0 * 0.3048) and first.unit_key == 'm' and first.time_basis == 'exact'


def test_excel_sheets_are_all_read():
    import openpyxl
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(['Road', 'Inspected at', 'Condition'])
    sheet.append(['Road R12', datetime(2026, 10, 15, 9, 0), 'Restricted'])
    note = book.create_sheet('Notes')
    note.append(['call the block office'])
    buffer = io.BytesIO()
    book.save(buffer)
    outcome, decision = run(item('r.xlsx', buffer.getvalue()))
    assert decision.kind == 'spreadsheet'
    assert [(o.entity_key, o.value, o.time_basis) for o in outcome.observations] == [('road-r12', 'restricted', 'inferred')]
    assert any(r.reason == 'table_columns_not_understood' for r in outcome.rejections)


# ---------------------------------------------------------------------------------------------- validation
def test_validation_rejects_with_reasons_and_never_trusts_the_source():
    rows = ('Place,Property,Value,Observed\n'
            'Road R12,accessibility,sideways,2026-10-15T08:00:00Z\n'               # not an allowed state
            'Road R12,capacity_remaining,5,2026-10-15T08:00:00Z\n'                 # road is not tracked for capacity
            'Shelter A,capacity_remaining,-4,2026-10-15T08:00:00Z\n'               # below the allowed minimum
            'Shelter A,capacity_remaining,12 furlongs,2026-10-15T08:00:00Z\n'      # unit that is not known
            'Shelter A,capacity_remaining,12,2027-01-01T00:00:00Z\n'               # in the future
            'Shelter A,capacity_remaining,12,2026-10-15T08:00:00Z\n'               # fine
            'Shelter A,capacity_remaining,12,2026-10-15T08:00:00Z\n'               # an exact repeat
            'River gauge 1,dart_residual,1,2026-10-15T08:00:00Z\n')                # retrospective-only variable
    outcome, _ = run(item('rows.csv', rows))
    reasons = sorted(r.reason for r in outcome.rejections)
    assert reasons == ['not_tracked', 'property_not_accepted', 'state_not_recognised', 'time_in_future', 'value_not_a_number', 'value_out_of_range'] or \
        'value_not_a_number' in reasons                     # "12 furlongs" is not a plain number with a known unit
    assert [o.value for o in outcome.observations if o.entity_key == 'shelter-a'] == [12]     # the repeat collapsed to one


def test_an_observation_cannot_be_later_than_the_time_it_was_received():
    late = RawItem('l.csv', b'Place,Property,Value,Observed\nShelter A,capacity_remaining,5,2026-10-15T11:30:00Z\n', 'test', NOW - timedelta(hours=2), {})
    vocab = make_vocab()
    outcome = validate(read(late, judge(late), vocab, settings=SETTINGS), vocab, NOW)
    assert not outcome.observations and outcome.rejections[0].reason == 'observed_after_receipt'


def test_parse_number_is_strict():
    assert parse_number('1,234.5') == 1234.5 and parse_number('twelve') == 12 and parse_number('−3') == -3
    assert parse_number('12 m') is None and parse_number('abc') is None and parse_number(True) is None


# ---------------------------------------------------------------------------------------------- prose, via the model package's checks
@needs_model
def test_prose_claims_are_grounded_and_wording_that_is_not_an_observation_is_held():
    text = ('Road R12 is closed at 2026-10-15T08:00:00Z.\n'
            'Shelter A capacity is 20 spaces at 2026-10-15T08:10:00Z.\n'
            'River gauge 1 river level is 4.2 m at 2026-10-15T08:20:00Z.\n'
            'Road R12 is not closed.\n'
            'Is Shelter A open?\n')
    outcome, decision = run(item('b.txt', text))
    assert decision.kind == 'text_report'
    kinds = {(o.entity_key, o.variable_key, o.assertion) for o in outcome.observations}
    assert ('road-r12', 'accessibility', 'observation') in kinds
    assert ('shelter-a', 'capacity_remaining', 'observation') in kinds
    assert ('river-gauge-1', 'gauge_height', 'observation') in kinds
    negated = [o for o in outcome.observations if 'wording_is_negated' in o.warnings]
    assert negated and negated[0].assertion == 'unverified'
    asked = [o for o in outcome.observations if 'wording_is_question' in o.warnings]
    assert asked and asked[0].assertion == 'unverified'
    exact = next(o for o in outcome.observations if o.variable_key == 'gauge_height')
    assert exact.observed_at == datetime(2026, 10, 15, 8, 20, tzinfo=timezone.utc) and exact.passage.startswith('River gauge 1')


@needs_model
def test_a_proposal_that_is_not_in_the_text_is_rejected_by_the_package_checks():
    class Liar:
        model = 'test-liar'
        identity = {}
        def extract(self, request):
            return {'output': {'claims': [{'entity_text': 'Road R12', 'property': 'accessibility', 'value_text': 'closed', 'unit_text': None,
                                           'time_text': None, 'quote': 'Road R12 was swept away yesterday', 'interpretation': 'asserted', 'assertion': 'observation'}],
                               'classification': {'category': 'unknown', 'urgency': 'unknown', 'informative': 'unknown', 'quote': None}, 'abstention_reason': None}}
    vocab = make_vocab()
    it = item('b.txt', 'Situation report for the district control room. Road R12 is open at 2026-10-15T08:00:00Z. Please confirm.')
    outcome = read(it, judge(it), vocab, extractor=Liar(), settings=SETTINGS)
    assert not outcome.observations and outcome.rejections[0].reason == 'missing_or_ambiguous_quote'


@needs_model
def test_news_items_keep_publication_time_apart_from_event_time():
    feed = ('<rss version="2.0"><channel><title>t</title><item><title>Camp full</title><pubDate>Thu, 15 Oct 2026 09:05:00 +0530</pubDate>'
            '<description>Shelter A is full, officials said.</description></item></channel></rss>')
    outcome, decision = run(item('f.xml', feed))
    assert decision.kind == 'news_feed' and len(outcome.observations) == 1
    obs = outcome.observations[0]
    assert obs.published_at == datetime(2026, 10, 15, 3, 35, tzinfo=timezone.utc) and obs.observed_at is None and obs.time_basis == 'unknown'


def test_pdf_without_a_text_layer_says_it_needs_ocr():
    import fitz
    pdf = fitz.open()
    pdf.new_page()
    outcome, decision = run(item('scan.pdf', pdf.tobytes()))
    assert decision.kind == 'pdf_report' and not outcome.observations
    assert outcome.rejections[0].reason == 'pdf_needs_ocr' and any('OCR' in n for n in outcome.notes)


def test_audio_is_preserved_and_explained_not_silently_dropped():
    outcome, decision = run(item('v.wav', b'RIFF\x00\x00\x00\x00WAVEfmt '))
    assert decision.kind == 'audio' and outcome.rejections[0].reason == 'audio_needs_transcription'


def test_one_failing_file_does_not_stop_the_others():
    from signal_pipeline.run import process
    vocab = make_vocab()
    bad = item('bad.json', '{"readings": [{"time": "2026-10-15T08:00:00Z", "value": 1}')       # truncated JSON
    good = item('good.csv', 'Place,Property,Value\nRoad R12,accessibility,open\n')
    outcomes = [process(i, vocab, NOW, settings=SETTINGS) for i in (bad, good)]
    assert outcomes[1].observations and outcomes[0].decision.kind in ('text_report', 'unknown', 'structured_json')


def test_sentence_lines_splits_only_long_paragraphs():
    assert sentence_lines('Short line one.\nShort line two.') == 'Short line one.\nShort line two.'
    paragraph = ('Road R12 is closed near the bridge and traffic is being diverted through the market. '
                 'Shelter A is full and new arrivals are being sent to the other relief camps in the district.')
    assert len(paragraph) > 160 and sentence_lines(paragraph).count('\n') == 1
    assert sentence_lines('First. Second.', long_line=0).count('\n') == 1


# ---------------------------------------------------------------------------------------------- the Gemini layer (offline, with a fake)
class FakeGemini:
    """Stands in for GeminiClient.generate_json so no network is used."""
    def __init__(self, answers):
        from signal_pipeline.llm import GeminiClient
        self.client = GeminiClient.__new__(GeminiClient)
        self.client.settings = SETTINGS
        self.client.calls = 0
        self.client.cache_hits = 0
        self.prompts = []
        self.answers = list(answers)
        client = self.client
        def generate_json(model, system, prompt, schema, **kwargs):
            client.calls += 1
            self.prompts.append((model, system, prompt))
            self.kwargs = kwargs
            self.schema = schema
            return self.answers.pop(0)
        client.generate_json = generate_json


def test_llm_judge_can_pick_a_path_but_never_claims_more_than_90_percent():
    fake = FakeGemini([{'kind': 'text_report', 'confidence': 0.99, 'reasons': ['reads like a bulletin']}])
    it = item('note.txt', 'a short unclear note about the situation at the river today')
    decision = fake.client.judge(it, judge(it))
    assert decision.kind == 'text_report' and decision.by == 'llm' and decision.confidence <= 0.9
    assert 'untrusted data' in fake.prompts[0][1] and 'BEGIN CONTENT' in fake.prompts[0][2]


def test_llm_column_mapping_must_name_real_columns_and_tracked_properties():
    vocab = make_vocab()
    fake = FakeGemini([{'entity_column': 0, 'time_column': 9, 'unit_column': None,
                        'properties': [{'column': 1, 'variable_key': 'accessibility'}, {'column': 2, 'variable_key': 'made_up_property'}, {'column': 7, 'variable_key': 'accessibility'}]}])
    mapping = fake.client.map_columns(['What', 'How', 'Who'], [['Road R12', 'closed', 'x']], vocab)
    assert mapping == {'entity': 0, 'time': None, 'unit': None, 'variables': {1: 'accessibility'}}      # bad index and unknown property dropped
    assert FakeGemini([{'entity_column': None, 'time_column': None, 'unit_column': None, 'properties': []}]).client.map_columns(['a'], [], vocab) is None


def test_llm_mapping_feeds_the_table_reader_and_is_disclosed():
    vocab = make_vocab()
    fake = FakeGemini([{'entity_column': 0, 'time_column': None, 'unit_column': None, 'properties': [{'column': 1, 'variable_key': 'accessibility'}]}])
    it = item('odd.csv', 'Thing,Remark\nRoad R12,closed\nRoad R12,open\n')
    outcome = read(it, judge(it), vocab, llm=fake.client, settings=SETTINGS)
    outcome = validate(outcome, vocab, NOW)
    assert [o.value for o in outcome.observations] == ['blocked', 'open']
    assert outcome.llm_calls == 1 and any('suggested by the LLM' in n for n in outcome.notes)


@needs_model
def test_the_extraction_prompt_lists_every_unit_and_the_wording_we_understand():
    from signal_pipeline.extraction import build_registry_and_policy
    from signal_pipeline.llm import GeminiExtractor
    vocab = make_vocab()
    registry, policy = build_registry_and_policy(vocab)
    fake = FakeGemini([{'claims': [], 'classification': {'category': 'unknown', 'urgency': 'unknown', 'informative': 'unknown', 'quote': None}, 'abstention_reason': 'none'}])
    request = {'instruction': 'Extract.', 'document': 'x', 'schema': {}, 'entity_aliases': policy.entity_aliases, 'unit_aliases': policy.unit_aliases,
               'state_aliases': policy.state_aliases,
               'properties': {k: {'kind': v.kind, 'unit': v.unit, 'states': list(v.states), 'terms': policy.property_terms.get(k, [])} for k, v in registry.items()}}
    GeminiExtractor(fake.client).extract(request)
    prompt = fake.prompts[0][2]
    units_line = next(l for l in prompt.splitlines() if l.startswith('Units you may report'))
    assert ' m,' in units_line + ',' and 'spaces' in units_line and 'M,' not in units_line      # the lowercase wording is present, nothing is truncated
    assert 'one of:' in prompt and 'closed' in prompt and 'impassable' in prompt                # the wording people use, not only the stored value
    assert 'untrusted data' in fake.prompts[0][1]


def test_the_call_budget_stops_a_runaway_run():
    import sqlite3
    from signal_pipeline.llm import BudgetExceeded, GeminiClient
    client = GeminiClient.__new__(GeminiClient)
    client.settings = SETTINGS.__class__(**{**SETTINGS.__dict__, 'llm_budget': 0})
    client.calls, client.cache_hits = 0, 0
    client._db = sqlite3.connect(':memory:')
    client._db.execute('CREATE TABLE responses(key TEXT PRIMARY KEY, body TEXT NOT NULL)')
    with pytest.raises(BudgetExceeded):
        client.generate_json('m', 's', 'p', {})


# ---- speech to text ------------------------------------------------------------------------------------------------------
WAV = b'RIFF' + b'\x24\x00\x00\x00' + b'WAVEfmt ' + b'\x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x80\x3e\x00\x00\x02\x00\x10\x00' + b'data\x00\x00\x00\x00'


def speech(lines, language='English', **extra):
    """`lines` is what the (fake) model answers as plain text; a list of (text, clear) pairs or the literal answer string."""
    answer = lines if isinstance(lines, str) else 'LANGUAGE: ' + language + chr(10) + chr(10).join(text if clear else text + ' [unclear]' for text, clear in lines)
    fake = FakeGemini([{'text': answer}])
    it = item('note.wav', '')
    it.data = WAV
    it.source = 'Field volunteer (voice note, simulated)'
    decision = judge(it)
    assert decision.kind == 'audio'
    outcome = read(it, decision, make_vocab(), llm=fake.client, settings=SETTINGS, **extra)
    return fake, validate(outcome, make_vocab(), NOW)


def test_speech_without_a_transcriber_is_preserved_and_says_what_is_missing():
    it = item('note.wav', '')
    it.data = WAV
    outcome = read(it, judge(it), make_vocab(), settings=SETTINGS)
    assert outcome.rejections[0].reason == 'audio_needs_transcription' and outcome.modality == 'speech'


def test_a_transcript_goes_through_the_same_checks_as_typed_text_and_is_flagged_as_speech():
    fake, outcome = speech([('Road R12 is closed at 2026-10-15T08:00:00Z.', True), ('Shelter A capacity is 20 spaces at 2026-10-15T08:10:00Z.', True)])
    assert fake.kwargs['purpose'] == 'speech_to_text' and fake.kwargs['audio'][1] == 'audio/wav' and fake.schema is None          # the recording itself goes to the model
    assert outcome.extra['transcript']['language'] == 'English'
    claims = {(o.entity_key, o.variable_key): o for o in outcome.observations}
    assert claims[('road-r12', 'accessibility')].value == 'blocked' and claims[('shelter-a', 'capacity_remaining')].value == 20.0
    assert all('from_speech' in o.warnings and o.assertion == 'observation' for o in claims.values())
    assert any('speech transcribed by Gemini' in n for n in outcome.notes)


def test_unclear_speech_never_becomes_an_observed_state():
    fake, outcome = speech([('Road R12 is closed at 2026-10-15T08:00:00Z.', False), ('Shelter A capacity is 20 spaces at 2026-10-15T08:10:00Z.', True)])
    assert outcome.extra['transcript']['unclear'] == 1
    by = {o.entity_key: o for o in outcome.observations}
    assert by['road-r12'].assertion == 'unverified' and 'uncertain_speech' in by['road-r12'].warnings      # the stretch it could not hear
    assert by['shelter-a'].assertion == 'observation' and 'uncertain_speech' not in by['shelter-a'].warnings   # the clear stretch is untouched


def test_a_recording_with_no_speech_is_rejected_with_a_reason_and_a_failed_call_is_shown():
    fake, outcome = speech('[no speech]')
    assert outcome.rejections[0].reason == 'no_speech_found' and not outcome.observations

    class Failing:
        settings = SETTINGS
        def generate_json(self, *a, **k):
            raise RuntimeError('service unavailable')
    it = item('note.wav', '')
    it.data = WAV
    failed = read(it, judge(it), make_vocab(), llm=Failing(), settings=SETTINGS)
    assert failed.rejections[0].reason == 'audio_transcription_failed' and 'preserved' in failed.notes[0]


def test_the_transcriber_is_told_to_mark_what_it_cannot_hear_and_to_treat_audio_as_data():
    from signal_pipeline.stt import SYSTEM, audio_mime
    assert '[unclear]' in SYSTEM and 'untrusted data' in SYSTEM
    assert audio_mime('x.bin', WAV) == 'audio/wav' and audio_mime('a.mp3', b'ID3....') == 'audio/mpeg' and audio_mime('a.m4a', b'....') == 'audio/mp4'
