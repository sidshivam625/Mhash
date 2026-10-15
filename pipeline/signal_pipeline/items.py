"""The things that flow through the pipeline. Plain data, no behaviour, so each stage can be tested on its own."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class RawItem:
    """Whatever arrived, exactly as it arrived, with the first time we saw it. This is what the ledger preserves."""
    name: str
    data: bytes
    source: str                              # who it came from, in words ("City emergency bulletin (simulated)")
    received_at: datetime = field(default_factory=utcnow)   # first receipt time: never replaced by anything in the content
    hints: dict[str, Any] = field(default_factory=dict)     # caller-supplied facts: {"entity": "...", "variable": "..."}

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.data).hexdigest()

    @property
    def item_id(self) -> str:
        return self.sha256[:12]


@dataclass
class JudgeDecision:
    """What the judge decided about an item, and why. Shown in the run report so nobody has to trust it blindly."""
    kind: str                                # spreadsheet | numeric_stream | structured_json | text_report | news_feed | pdf_report | audio | unknown
    confidence: float
    reasons: list[str]
    plan: list[str]                          # the preprocessing steps it chose, in order
    needs: list[str] = field(default_factory=list)   # extra input or processing a person should know about
    by: str = 'rules'                        # rules | llm


@dataclass
class Observation:
    """One claim about one place and one property, ready to validate. Raw text from the source is kept next to it."""
    entity_text: str
    variable_key: str
    value: Any                               # float, or a state string
    unit_key: str | None
    observed_at: datetime | None             # an exact instant, or None when the source did not say
    time_basis: str                          # exact | inferred | unknown
    scope_key: str = ''
    passage: str | None = None               # the verbatim quote or row this came from
    assertion: str = 'observation'           # observation | unverified | forecast | plan
    published_at: datetime | None = None
    warnings: list[str] = field(default_factory=list)
    origin: dict[str, Any] = field(default_factory=dict)   # where in the source: {"row": 4} or {"chars": [10, 80]}
    entity_key: str | None = None            # filled in by the resolver


@dataclass
class Rejection:
    """Something we saw but did not turn into evidence, and the reason. Rejections are outputs, not silent drops."""
    reason: str
    excerpt: str
    detail: str = ''
    suggestions: list[str] = field(default_factory=list)


@dataclass
class ItemOutcome:
    item: RawItem
    decision: JudgeDecision
    observations: list[Observation] = field(default_factory=list)       # extracted and accepted by the checks
    rejections: list[Rejection] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)                      # anything worth telling the reader
    classification: dict[str, Any] = field(default_factory=dict)        # category/urgency of text, when extracted
    stored: dict[str, Any] = field(default_factory=dict)                # what was written, filled in by the store
    llm_calls: int = 0
    modality: str = 'text'                                              # text | table | series | speech | document: how the input was read
    extra: dict[str, Any] = field(default_factory=dict)                 # stage artifacts for the run trace (a transcript, a column mapping)
    timings: dict[str, int] = field(default_factory=dict)               # milliseconds spent in judge / read / validate
