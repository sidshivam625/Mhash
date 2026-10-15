"""The orchestrator: one run takes any mix of inputs through every stage and returns a RunResult.

    receive  ->  judge  ->  preprocess  ->  resolve + validate  ->  (store as unreviewed evidence)  ->  (model)  ->  report

A failure in one item never stops the others: it becomes that item's note and rejection.
"""
from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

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


def process(item: RawItem, vocab: Vocabulary, now: datetime, *, extractor: Any = None, llm: Any = None, settings: Settings | None = None) -> ItemOutcome:
    decision = judge(item, llm)
    try:
        outcome = read(item, decision, vocab, extractor=extractor, llm=llm, settings=settings)
        validate(outcome, vocab, now)
    except Exception as error:                                  # one bad file must not stop the run
        outcome = ItemOutcome(item, decision)
        outcome.notes.append(f'processing failed ({type(error).__name__}): {str(error)[:200]}. The original is preserved.')
        outcome.rejections.append(Rejection('processing_error', item.name, str(error)[:200]))
    return outcome


def run(settings: Settings, incident_key: str, items: list[RawItem], *, commit: bool = False, extractor: Any = None, llm: Any = None,
        with_model: bool = False, model_options: dict[str, Any] | None = None, conn: Any = None) -> tuple[RunResult, Vocabulary]:
    own = conn is None
    conn = conn or connect(settings)
    try:
        vocab = load(conn, incident_key)
        with conn.cursor() as cur:
            cur.execute('SELECT name FROM core.incidents WHERE incident_key = %s', (incident_key,))
            name = cur.fetchone()[0]
        now = server_now(conn)
        result = RunResult(incident_key, name, utcnow(), committed=False)
        for item in items:
            result.outcomes.append(process(item, vocab, now, extractor=extractor, llm=llm, settings=settings))
        if commit:
            from .store import store_outcomes
            store_outcomes(conn, settings, vocab, result.outcomes)
            result.committed = True
            conn.commit()
        else:
            conn.rollback()
        if with_model:
            from .model_stage import run_model_stage
            result.model = run_model_stage(conn, settings, vocab, commit=commit, **(model_options or {}))
            if commit:
                conn.commit()
            else:
                conn.rollback()
        return result, vocab
    except Exception:
        conn.rollback()
        raise
    finally:
        if own:
            conn.close()
