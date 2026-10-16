"""The orchestrator: one run takes any mix of inputs through every stage and returns a RunResult.

    receive  ->  judge  ->  preprocess  ->  resolve + validate  ->  (store as unreviewed evidence)  ->  (model)  ->  report

A failure in one item never stops the others: it becomes that item's note and rejection.
"""
from __future__ import annotations

import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

import psycopg2

from .config import Settings
from .db import connect, server_now
from .items import ItemOutcome, RawItem, Rejection, utcnow
from .judge import judge
from .readers import read
from .report import RunResult
from .validate import validate
from .vocabulary import Vocabulary, load


def items_from_paths(paths: list[Path], source: str | None = None, received_at: datetime | None = None, hints: dict[str, Any] | None = None) -> list[RawItem]:
    items = []
    for path in paths:
        label = source or f'{path.stem.replace("_", " ")} (local file)'
        items.append(RawItem(path.name, path.read_bytes(), label, received_at or utcnow(), dict(hints or {})))
    return items


def _quiet(_event: dict[str, Any]) -> None:
    pass


def process(item: RawItem, vocab: Vocabulary, now: datetime, *, extractor: Any = None, llm: Any = None, settings: Settings | None = None,
            emit: Callable[[dict[str, Any]], None] = _quiet) -> ItemOutcome:
    """`emit` receives one event per step (judged, read, validated), so a live page can show the item moving through the stages."""
    if llm is not None:
        llm.current_item = item.name                            # so each Gemini call in the trace says which input it was for
    clock = time.monotonic
    started = clock()
    decision = judge(item, llm)
    judged = clock()
    timings = {'judge_ms': int((judged - started) * 1000)}
    emit({'type': 'item', 'name': item.name, 'step': 'judged', 'ms': timings['judge_ms'],
          'judge': {'kind': decision.kind, 'confidence': decision.confidence, 'by': decision.by, 'reasons': decision.reasons, 'plan': decision.plan, 'needs': decision.needs}})
    try:
        outcome = read(item, decision, vocab, extractor=extractor, llm=llm, settings=settings)
        read_done = clock()
        emit({'type': 'item', 'name': item.name, 'step': 'read', 'ms': int((read_done - judged) * 1000), 'modality': outcome.modality,
              'proposed': len(outcome.observations), 'transcript': outcome.extra.get('transcript')})
        validate(outcome, vocab, now)
        timings.update(read_ms=int((read_done - judged) * 1000), validate_ms=int((clock() - read_done) * 1000))
    except Exception as error:                                  # one bad file must not stop the run
        outcome = ItemOutcome(item, decision)
        outcome.notes.append(f'processing failed ({type(error).__name__}): {str(error)[:200]}. The original is preserved.')
        outcome.rejections.append(Rejection('processing_error', item.name, str(error)[:200]))
    outcome.timings = timings
    return outcome


def run(settings: Settings, incident_key: str, items: list[RawItem], *, commit: bool = False, extractor: Any = None, llm: Any = None,
        with_model: bool = False, model_options: dict[str, Any] | None = None, conn: Any = None,
        emit: Callable[[dict[str, Any]], None] = _quiet) -> tuple[RunResult, Vocabulary]:
    """`emit` gets a stream of events (stage started/finished, each item's steps, the model's phases) for the live Model pipeline page."""
    own = conn is None
    conn = conn or connect(settings)
    try:
        vocab = load(conn, incident_key)
        with conn.cursor() as cur:
            cur.execute('SELECT name FROM core.incidents WHERE incident_key = %s', (incident_key,))
            name = cur.fetchone()[0]
        now = server_now(conn)
        result = RunResult(incident_key, name, utcnow(), committed=False)
        run_started = time.monotonic()
        names = {k: e.name for k, e in vocab.entities.items()}
        emit({'type': 'stage', 'stage': 'receive', 'status': 'done', 'items': [{'name': i.name, 'source': i.source, 'bytes': len(i.data), 'sha256': i.sha256[:16],
                                                                              'received_at': i.received_at.isoformat()} for i in items]})
        emit({'type': 'stage', 'stage': 'judge', 'status': 'running'})
        for item in items:
            outcome = process(item, vocab, now, extractor=extractor, llm=llm, settings=settings, emit=emit)
            result.outcomes.append(outcome)
            from .trace import item_view                        # the same shape the finished trace uses, so the page draws both alike
            emit({'type': 'item', 'name': item.name, 'step': 'validated', 'ms': outcome.timings.get('validate_ms', 0),
                  'item': item_view(outcome, names, list(getattr(llm, 'log', []) or []))})
        emit({'type': 'stage', 'stage': 'validate', 'status': 'done'})
        emit({'type': 'stage', 'stage': 'ledger', 'status': 'running'})
        if commit:
            from .store import store_outcomes
            stored_at = time.monotonic()
            store_outcomes(conn, settings, vocab, result.outcomes)
            result.durations['store_ms'] = int((time.monotonic() - stored_at) * 1000)
            result.committed = True
            conn.commit()
            emit({'type': 'stage', 'stage': 'ledger', 'status': 'done', 'ms': result.durations['store_ms'],
                  'stored': {o.item.name: o.stored for o in result.outcomes if o.stored}})
        else:
            conn.rollback()
            emit({'type': 'stage', 'stage': 'ledger', 'status': 'dry'})
        if with_model:
            from .model_stage import run_model_stage
            options = dict(model_options or {})
            # a dry run shows the model its own new readings (nothing is written); a committed run reads them back from the database
            if options.pop('preview_run', True) and not commit:
                options['preview'] = result.outcomes
            if options.pop('focus_run', False):                 # live runs: judge the places this run's inputs are about
                options['focus'] = {obs.entity_key for o in result.outcomes for obs in o.observations if obs.entity_key}
            model_started = time.monotonic()
            emit({'type': 'stage', 'stage': 'compare', 'status': 'running'})
            result.model = run_model_stage(conn, settings, vocab, commit=commit, emit=emit, **options)
            result.durations['model_ms'] = int((time.monotonic() - model_started) * 1000)
            # The model stage can take minutes with no database traffic. If the connection was lost meanwhile, a dry run has nothing left to
            # do with it; a committed run's evidence was already committed before the model stage, and only the model's candidate rows are lost.
            try:
                conn.commit() if commit else conn.rollback()
            except psycopg2.InterfaceError:
                result.notes.append('The database connection was lost during the model stage.' + (' The evidence from this run was already committed; the model\'s '
                                    'candidate assessments were not stored.' if commit else ' Nothing was being written, so the results shown are complete.'))
        result.durations['total_ms'] = int((time.monotonic() - run_started) * 1000)
        result.llm_log = list(getattr(llm, 'log', []) or [])
        return result, vocab
    except Exception:
        try:
            conn.rollback()
        except psycopg2.InterfaceError:                         # the connection is already gone; the original error is the one to report
            pass
        raise
    finally:
        if own:
            try:
                conn.close()
            except Exception:
                pass
