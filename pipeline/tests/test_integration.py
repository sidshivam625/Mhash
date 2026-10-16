"""Against a real, disposable Postgres built from the repository's migrations and fixtures (same method as the app's integration test).

Skipped automatically when Docker or the database is not available. Nothing touches the development database: the scratch
database is dropped at the end, so no append-only rows are left behind.
"""
from __future__ import annotations

import dataclasses
import json
import os
import secrets
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2
import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))

from signal_pipeline.config import REPO, Settings                       # noqa: E402
from signal_pipeline.items import RawItem                               # noqa: E402
from signal_pipeline.run import run                                     # noqa: E402

ENV = Path(os.environ.get('SIGNAL_ENV_FILE') or REPO / '.env')         # another worktree's .env can be named instead of copied
pytestmark = pytest.mark.skipif(not ENV.is_file(), reason='no .env with database credentials')
INCIDENT = 'demo-flood-01'


@pytest.fixture(scope='module')
def scratch(tmp_path_factory):
    base = Settings.load(ENV)
    name = f'ft_pipe_test_{secrets.token_hex(4)}'
    try:
        admin = psycopg2.connect(host=base.db_host, port=base.db_port, dbname='postgres', user=base.db_user, password=base.db_password, connect_timeout=5)
    except Exception as error:
        pytest.skip(f'database not reachable: {error}')
    admin.autocommit = True
    admin.cursor().execute(f'CREATE DATABASE {name}')
    try:
        for task in ('migrate', 'fixtures'):
            done = subprocess.run(['docker', 'compose', '--env-file', str(ENV.resolve()), 'run', '--rm', '-e', f'PGDATABASE={name}', task], cwd=REPO, capture_output=True, text=True, timeout=300)
            if done.returncode != 0:
                pytest.skip(f'could not build the scratch database ({task}): {done.stderr[-300:]}')
        yield dataclasses.replace(base, db_name=name, data_dir=tmp_path_factory.mktemp('raw'))
    finally:
        admin.cursor().execute(f'DROP DATABASE IF EXISTS {name} WITH (FORCE)')
        admin.close()


def sql(settings: Settings, query: str, args: tuple = ()):
    conn = psycopg2.connect(host=settings.db_host, port=settings.db_port, dbname=settings.db_name, user=settings.db_user, password=settings.db_password)
    try:
        with conn.cursor() as cur:
            cur.execute(query, args or None)           # no args: leave a literal % (as in LIKE 'x%') alone
            return cur.fetchall() if cur.description else None
    finally:
        conn.close()


def inputs(received: datetime) -> list[RawItem]:
    hour = lambda n: (received - timedelta(hours=n)).strftime('%Y-%m-%dT%H:%M:%SZ')
    local = (received - timedelta(hours=5)).strftime('%Y-%m-%d %H:%M')           # no zone given: the incident's zone is assumed
    sheet = (f'Shelter,Beds free,Status,As of\nShelter A,34,Open,{hour(2)}\nShelter A,31,Open,{local}\nShelter Z,5,Open,{hour(2)}\n')
    bulletin = (f'Control room bulletin for the district, issued for the flood response team.\n'
                f'Road R12 is closed at {hour(1)}.\nRoad R12 is not closed.\nShelter A capacity is 20 spaces at {hour(1)}.\n')
    return [RawItem('shelters.csv', sheet.encode(), 'District office (test)', received, {}),
            RawItem('bulletin.txt', bulletin.encode(), 'Control room (test)', received, {})]


def test_dry_run_writes_nothing_then_commit_writes_reviewable_evidence_and_repeats_are_harmless(scratch):
    received = datetime.now(timezone.utc)
    before = sql(scratch, 'SELECT (SELECT count(*) FROM core.records), (SELECT count(*) FROM analysis.claims), (SELECT count(*) FROM core.datasets)')[0]

    result, _ = run(scratch, INCIDENT, inputs(received), commit=False)
    assert not result.committed and sum(len(o.observations) for o in result.outcomes) >= 5
    assert sql(scratch, 'SELECT (SELECT count(*) FROM core.records), (SELECT count(*) FROM analysis.claims), (SELECT count(*) FROM core.datasets)')[0] == before

    result, vocab = run(scratch, INCIDENT, inputs(received), commit=True)
    assert result.committed
    sheet, text = result.outcomes
    assert sheet.stored['claims'] == 4 and sheet.stored['records'] == 2 and sheet.stored['quarantined'] == 2       # Shelter Z: two unknown-place rows
    assert text.stored['claims'] == 3 and text.stored['records'] == 3      # one record per place; "closed" and "not closed" about one road are two

    # every pipeline claim waits for review, in a dataset that requires it
    states = sql(scratch, '''SELECT s.review_state, count(*) FROM analysis.claims c JOIN analysis.claim_review_state s USING (claim_id)
                             JOIN core.records r USING (record_id) JOIN core.datasets d USING (dataset_id)
                             WHERE d.dataset_key LIKE %s GROUP BY 1''', (f'{INCIDENT}-pipe-%',))
    assert dict(states) == {'pending': 7}
    assert all(r[0] for r in sql(scratch, "SELECT requires_review FROM core.datasets WHERE dataset_key LIKE %s", (f'{INCIDENT}-pipe-%',)))

    # wording that is not an observation is stored as an unresolved report, with the negation recorded
    kinds = dict(sql(scratch, '''SELECT claim_kind, count(*) FROM analysis.claims WHERE qualifiers->>'method' LIKE 'pipeline:%' GROUP BY 1'''))
    assert kinds == {'observation': 6, 'unresolved_report': 1}
    negated = sql(scratch, "SELECT value_text, qualifiers->>'passage' FROM analysis.claims WHERE (qualifiers->>'negated') = 'true'")
    assert negated == [('blocked', 'Road R12 is not closed.')]

    # numeric observations also land in the typed-value table the ML tables read; unverified wording never does
    assert sql(scratch, "SELECT count(*) FROM core.record_values WHERE normalization_version = 'pipeline-v1'")[0][0] == 3

    # the assumed time zone is on the record, and the original bytes are preserved and addressable
    assert sql(scratch, "SELECT original_tz FROM core.records WHERE original_tz IS NOT NULL")[0][0] == vocab.time_zone      # the incident's own zone
    assert sql(scratch, "SELECT count(*) FROM analysis.claims WHERE observed_time_quality = 'inferred'")[0][0] == 2          # the two local-time rows
    digest = sql(scratch, 'SELECT sha256 FROM raw.objects WHERE media_type = %s', ('text/csv',))[0][0]
    assert (scratch.data_dir / digest).read_bytes() == inputs(received)[0].data
    assert sql(scratch, "SELECT count(*) FROM ops.audit_events WHERE action = 'pipeline.ingest'")[0][0] == 2

    # the same inputs again make nothing new
    again, _ = run(scratch, INCIDENT, inputs(received), commit=True)
    assert [o.stored['records'] for o in again.outcomes] == [0, 0] and [o.stored['duplicates'] for o in again.outcomes] == [4, 3]
    assert sql(scratch, "SELECT count(*) FROM analysis.claims WHERE qualifiers->>'method' LIKE 'pipeline:%'")[0][0] == 7


def test_the_search_index_picks_up_pipeline_quotes(scratch):
    """The database builds a searchable passage from each claim's quote, so analysts can find pipeline evidence in the explorer."""
    rows = sql(scratch, "SELECT passage FROM analysis.search_passages p JOIN analysis.claims c USING (claim_id) WHERE c.qualifiers->>'method' LIKE 'pipeline:%'")
    assert rows and any('Shelter A capacity is 20 spaces' in r[0] for r in rows)


def test_model_stage_judges_stored_evidence_and_keeps_candidate_assessments_apart(scratch):
    """Uses the package's analytic FixtureProvider, never Chronos, so it is quick. It checks the plumbing: what is fed, what is stored, what is not."""
    from signal_pipeline.config import use_model_package
    from signal_pipeline.model_stage import run_model_stage
    base = Settings.load(ENV)
    if base.model_home is None or base.model_bundle is None:
        pytest.skip('model package or bundle not found')
    use_model_package(base)
    pytest.importorskip('feelfree', reason='model package not importable here')
    from signal_pipeline.db import connect
    from signal_pipeline.vocabulary import load

    received = datetime.now(timezone.utc)
    start = received - timedelta(hours=13)
    readings = [{'time': (start + timedelta(minutes=15 * i)).strftime('%Y-%m-%dT%H:%M:%SZ'), 'value': 40 - (i % 5)} for i in range(49)]
    series = json.dumps({'station': 'Shelter A (fictional)', 'parameter': 'beds free', 'readings': readings}).encode()
    run(scratch, INCIDENT, [RawItem('beds.json', series, 'Shelter occupancy feed (test)', received, {})], commit=True)

    conn = connect(scratch)
    try:
        vocab = load(conn, INCIDENT)
        # reviewed claims only by default: the 49 new readings wait for review, so the model must not see them
        quiet = run_model_stage(conn, scratch, vocab, provider_kind='fixture')
        assert quiet.get('pending_included', 0) == 0 and quiet.get('claims_considered', 0) < 49

        before = sql(scratch, 'SELECT count(*) FROM analysis.assessment_versions')[0][0]
        shown = run_model_stage(conn, scratch, vocab, include_pending=True, provider_kind='fixture', commit=False)
        assert shown['status'].startswith('candidate') and shown['fed'] >= 40 and shown['pending_included'] >= 40, (shown['fed'], shown['claims_considered'], shown['pending_included'], shown['skipped'])
        assert sql(scratch, 'SELECT count(*) FROM analysis.assessment_versions')[0][0] == before          # not committed: nothing written

        kept = run_model_stage(conn, scratch, vocab, include_pending=True, provider_kind='fixture', commit=True)
        conn.commit()
        assert kept['assessments_written'] >= 1
        rows = sql(scratch, '''SELECT rule_version, calibration_status, probability_current_state, flags, uncertainty->'model'->>'candidate'
                               FROM analysis.assessment_versions WHERE rule_version = 'model-shadow-v1' ''')
        assert rows and all(r[1] == 'uncalibrated' and r[2] is None and 'not_release_verified' in r[3] and r[4] == 'true' for r in rows)

        again = run_model_stage(conn, scratch, vocab, include_pending=True, provider_kind='fixture', commit=True, cutoff=datetime.fromisoformat(kept['cutoff']))
        conn.commit()
        assert again['assessments_written'] == 0                                                           # same evidence + cutoff: nothing new
    finally:
        conn.close()


def test_a_dry_run_can_show_the_model_its_own_new_readings_and_still_write_nothing(scratch):
    """The demo path: --model on a dry run. The run's readings reach the model as preview rows; the database is exactly as it was."""
    from signal_pipeline.config import use_model_package
    base = Settings.load(ENV)
    if base.model_home is None or base.model_bundle is None:
        pytest.skip('model package or bundle not found')
    use_model_package(base)
    pytest.importorskip('feelfree', reason='model package not importable here')

    received = datetime.now(timezone.utc)
    start = received - timedelta(hours=13)
    readings = [{'time': (start + timedelta(minutes=15 * i)).strftime('%Y-%m-%dT%H:%M:%SZ'), 'value': 30 + (i % 4)} for i in range(49)]
    series = json.dumps({'station': 'Shelter A (fictional)', 'parameter': 'beds free', 'readings': readings}).encode()
    item = RawItem('preview_beds.json', series, 'Preview feed (test)', received, {})
    counts = 'SELECT (SELECT count(*) FROM core.records), (SELECT count(*) FROM analysis.claims), (SELECT count(*) FROM analysis.assessment_versions)'
    before = sql(scratch, counts)[0]

    result, _ = run(scratch, INCIDENT, [item], commit=False, with_model=True, model_options={'provider_kind': 'fixture', 'include_pending': False})
    model = result.model
    assert model['status'].startswith('candidate') and model['preview_included'] == 49
    assert model['bundle']['heads']['members'] == 3 and model['bundle']['heads']['features'] == 48
    assert set(model['timing']) == {'load_ms', 'feed_ms', 'decide_ms'}
    chart = next(c for c in model['charts'] if c['property'] == 'capacity_remaining')
    assert sum(1 for h in chart['history'] if h['review'] == 'preview') == 49                       # the new readings are drawn, marked as this run's
    assert all(len(s['curve']) == 97 and len(s['members']) == 3 for s in chart['sources'])         # a 24-hour curve and three ensemble members each
    assert result.durations['model_ms'] > 0 and result.durations['total_ms'] >= result.durations['model_ms']
    assert sql(scratch, counts)[0] == before                                                        # nothing written, not even a candidate assessment

    # --no-preview: the model sees only what the database already holds
    result, _ = run(scratch, INCIDENT, [item], commit=False, with_model=True, model_options={'provider_kind': 'fixture', 'preview_run': False})
    assert result.model['preview_included'] == 0
