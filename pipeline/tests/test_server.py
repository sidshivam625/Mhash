"""The live server's own logic, without a database or the model: replaying a sample as live, the announcing log, who may write, and
the event stream's replay-then-follow behaviour."""
from __future__ import annotations

import json
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))

from signal_pipeline.server import LiveLog, Pipeline, Run, replay_as_live   # noqa: E402


def test_replay_as_live_moves_the_newest_reading_into_the_current_step_and_keeps_the_shape():
    doc = {'station': 'x', 'readings': [{'time': '2026-10-15T08:30:00Z', 'value': 1.0}, {'time': '2026-10-15T08:45:00Z', 'value': 2.0}]}
    now = datetime(2026, 10, 16, 3, 7, 12, tzinfo=timezone.utc)
    data, shift = replay_as_live(json.dumps(doc).encode(), now)
    out = json.loads(data)['readings']
    assert [r['time'] for r in out] == ['2026-10-16T02:45:00Z', '2026-10-16T03:00:00Z']
    assert [r['value'] for r in out] == [1.0, 2.0]
    assert shift == '18.2 hours'


def test_live_log_announces_each_call_as_it_is_added():
    seen = []
    log = LiveLog(seen.append)
    log.append({'purpose': 'extract_claims', 'item': 'a.txt', 'model': 'm', 'cached': False, 'latency_ms': 5, 'prompt_preview': 'p', 'response_preview': '{}'})
    assert len(log) == 1 and seen[0]['type'] == 'gemini' and seen[0]['call']['purpose'] == 'extract_claims'


class _Settings:
    gemini_project = ''
    model_home = model_bundle = None


def test_only_an_analyst_may_write_evidence():
    pipeline = Pipeline(_Settings())            # no database is touched before the role check
    with pytest.raises(PermissionError):
        pipeline.start({'incident': 'x', 'text': 'hello', 'commit': True}, role='public')
    with pytest.raises(ValueError):
        pipeline.start({'incident': 'x'}, role='analyst')                         # nothing to process
    with pytest.raises(ValueError):
        pipeline.start({'incident': 'x', 'samples': ['../../.env']}, role='analyst')   # only files from the samples folder


def test_the_stream_replays_what_happened_then_follows_until_the_end():
    run = Run('r1', {})
    run.emit({'type': 'run', 'status': 'started'})
    stream = Pipeline(_Settings()).stream(run)
    first = next(stream)
    assert '"seq": 0' in first and first.startswith('id: 0')

    def finish():
        run.emit({'type': 'run', 'status': 'done'})
        run.finish()
    threading.Timer(0.05, finish).start()
    rest = list(stream)
    assert any('"done"' in chunk for chunk in rest) and rest[-1].startswith('event: end')
