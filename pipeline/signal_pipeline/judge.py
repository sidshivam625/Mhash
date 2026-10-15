"""The judge: look at whatever arrived, decide what it is, choose the preprocessing, and say what is still missing.

Rules first, because they are free, instant, offline and explainable. When the rules are not sure (confidence below
`ASK_LLM_BELOW`), and only if an LLM client is supplied, Gemini is asked to classify a short sample. The LLM can change the
KIND but never the safety checks that follow: whatever it says, every claim still has to pass validation.
"""
from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Any

from .items import JudgeDecision, RawItem
from .vocabulary import norm

ASK_LLM_BELOW = 0.7
KINDS = ('spreadsheet', 'numeric_stream', 'structured_json', 'text_report', 'news_feed', 'pdf_report', 'audio', 'unknown')

_SYN = json.loads((Path(__file__).with_name('synonyms.json')).read_text(encoding='utf-8'))
_COLS = {role: {norm(w) for w in words} for role, words in _SYN['columns'].items()}

PLANS: dict[str, list[str]] = {
    'spreadsheet': ['read the table (CSV/TSV/XLSX, every sheet)', 'find the header and map columns to place / property / value / unit / time',
                    'unpivot wide columns into one row per claim', 'parse times (assume the incident time zone when none is given, and say so)',
                    'resolve place names against the incident', 'normalise values and units with the database factors'],
    'numeric_stream': ['read the time series', 'identify the place and property (from the file or the caller)',
                       'parse and order the timestamps', 'normalise units', 'keep every reading as its own observation'],
    'structured_json': ['read the observation list', 'map field names to place / property / value / unit / time',
                        'resolve place names', 'normalise values and units'],
    'text_report': ['split into bounded chunks', 'extract literal claims with their exact quotes (LLM or rules)',
                    'check every quote, number, unit and time against the source text', 'treat negations, questions and uncertainty as unverified',
                    'classify the report (category and urgency) without treating that as truth'],
    'news_feed': ['read the feed items', 'keep each item\'s publication time separate from when events happened',
                  'extract literal claims from each item', 'check every quote against the item text'],
    'pdf_report': ['extract the text layer page by page', 'extract literal claims with their exact quotes',
                   'check every quote against the page text'],
    'audio': ['transcribe speech (needs a speech-to-text provider)', 'extract literal claims from the transcript',
              'mark uncertain speech as unverified'],
    'unknown': ['keep the original bytes', 'ask a person what this is']
}
COMMON_TAIL = ['resolve places and properties against the incident', 'validate against the tracked inventory', 'store as unreviewed evidence', 'score with the model']


def _decision(kind: str, confidence: float, reasons: list[str], needs: list[str] | None = None, by: str = 'rules') -> JudgeDecision:
    return JudgeDecision(kind, round(confidence, 2), reasons, [*PLANS[kind], *(COMMON_TAIL if kind != 'unknown' else [])], needs or [], by)


def make_decision(kind: str, confidence: float, reasons: list[str], needs: list[str] | None = None, by: str = 'rules') -> JudgeDecision:
    """Public constructor, so an LLM judge produces exactly the same shape (and the same plan for a kind) as the rules."""
    return _decision(kind, confidence, reasons, needs, by)


def decode(data: bytes) -> tuple[str, list[str]]:
    for encoding in ('utf-8-sig', 'utf-16'):
        try:
            return data.decode(encoding), []
        except UnicodeError:
            continue
    return data.decode('latin-1'), ['text_decoded_as_latin1']


def sniff_delimited(text: str) -> tuple[str, list[list[str]]] | None:
    """(delimiter, first rows) when the text is a consistent table, else None."""
    lines = [l for l in text.splitlines() if l.strip()][:60]
    if len(lines) < 2:
        return None
    best: tuple[int, str, list[list[str]]] | None = None
    for delimiter in (',', '\t', ';', '|'):
        rows = list(csv.reader(io.StringIO('\n'.join(lines)), delimiter=delimiter))
        widths = [len(r) for r in rows]
        if widths[0] < 2:
            continue
        agree = sum(1 for w in widths if w == widths[0])
        if agree / len(widths) >= 0.8 and (best is None or widths[0] > best[0]):
            best = (widths[0], delimiter, rows)
    return (best[1], best[2]) if best else None


def column_roles(header: list[str]) -> dict[str, list[int]]:
    roles: dict[str, list[int]] = {}
    for index, name in enumerate(header):
        n = norm(name)
        for role, words in _COLS.items():
            if n in words or any(n.startswith(w + ' ') or n.endswith(' ' + w) for w in words if len(w) > 3):
                roles.setdefault(role, []).append(index)
    return roles


def _looks_numeric(values: list[str]) -> bool:
    values = [v for v in values if v.strip()]
    return bool(values) and sum(bool(re.fullmatch(r'[+-]?\d[\d,]*(\.\d+)?', v.strip())) for v in values) / len(values) >= 0.8


def _judge_table(rows: list[list[str]], label: str) -> JudgeDecision:
    header, body = rows[0], rows[1:]
    roles = column_roles(header)
    has_time = 'time' in roles
    value_cols = [i for i in range(len(header)) if _looks_numeric([r[i] for r in body if i < len(r)])]
    entity_col = roles.get('entity', [None])[0]
    entities = {r[entity_col].strip() for r in body if entity_col is not None and entity_col < len(r)}
    reasons = [f'{label}: {len(header)} columns, {len(body)} rows', f'header: {", ".join(h.strip() for h in header[:8])}']
    if has_time and value_cols and len(body) >= 8 and len(entities) <= 3:
        return _decision('numeric_stream', 0.85, [*reasons, f'time column + numeric column and only {max(len(entities), 1)} place(s): a time series'])
    needs = []
    if not roles.get('entity') and not roles.get('variable'):
        needs.append('no place or property column found: say which place and property this table describes, or let the LLM mapping suggest one')
    if not has_time:
        needs.append('no observation-time column: observation times will be recorded as unknown')
    confidence = 0.85 if roles.get('entity') or roles.get('variable') else 0.6
    return _decision('spreadsheet', confidence, [*reasons, 'recognised column roles: ' + (', '.join(sorted(roles)) or 'none')], needs)


def judge(item: RawItem, llm: Any | None = None) -> JudgeDecision:
    decision = _rules(item)
    if llm is not None and decision.confidence < ASK_LLM_BELOW:
        try:
            decision = llm.judge(item, decision)
        except Exception as error:     # the rules' answer stands; say that the LLM was tried
            decision.reasons.append(f'LLM judge unavailable ({type(error).__name__}); kept the rules\' answer')
    return decision


def _rules(item: RawItem) -> JudgeDecision:
    data, name = item.data, item.name.lower()
    head = data[:16]
    if head.startswith(b'%PDF'):
        return _decision('pdf_report', 0.99, ['file starts with the PDF signature'])
    if head.startswith(b'PK') and zipfile.is_zipfile(io.BytesIO(data)):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = z.namelist()
        if any(n.startswith('xl/') for n in names):
            return _decision('spreadsheet', 0.99, ['file is an Excel workbook (xl/ parts inside the zip)'])
        return _decision('unknown', 0.2, ['a zip archive that is not a spreadsheet'], ['unpack it and submit the files inside'])
    if head[:4] == b'RIFF' and data[8:12] == b'WAVE' or head[:3] == b'ID3' or head[:4] in (b'fLaC', b'OggS') or name.endswith(('.wav', '.mp3', '.flac', '.ogg', '.m4a')):
        return _decision('audio', 0.97, ['audio container signature'], ['speech-to-text is not configured: the audio is preserved but not read. Transcribe it (Google Speech-to-Text or Gemini) and submit the transcript as text; it goes through the same checks, with uncertain speech marked unverified'])

    text, notes = decode(data)
    stripped = text.lstrip()
    if not stripped:
        return _decision('unknown', 0.99, ['the file is empty'], ['nothing to read'])

    lowered = stripped[:2000].lower()
    if stripped.startswith('<') and any(tag in lowered for tag in ('<rss', '<feed', '<channel')):
        return _decision('news_feed', 0.95, ['XML with an RSS/Atom feed element'])
    if stripped.startswith('<') and any(tag in lowered for tag in ('<html', '<article', '<body')):
        return _decision('text_report', 0.7, ['HTML page: the visible text will be read as a report'], ['markup is stripped; layout and tables are not interpreted'])

    if stripped[0] in '[{':
        try:
            body = json.loads(text)
        except ValueError:
            body = None
        if body is not None:
            return _judge_json(body)
    table = sniff_delimited(text) if name.endswith(('.csv', '.tsv', '.txt', '.psv')) or text.count('\n') >= 2 else None
    if table and (name.endswith(('.csv', '.tsv', '.psv')) or column_roles(table[1][0])):
        return _judge_table(table[1], f'delimited text ("{table[0] if table[0] != chr(9) else "tab"}" separated)')

    if len(text.split()) >= 8:
        confidence = 0.85 if len(text.split()) >= 25 else 0.65
        return _decision('text_report', confidence, [f'{len(text.split())} words of prose'] + notes)
    return _decision('unknown', 0.3, ['too short and not recognisably structured'], ['say what this is, or send a longer report'])


def _judge_json(body: Any) -> JudgeDecision:
    records = body if isinstance(body, list) else next((v for v in body.values() if isinstance(v, list) and v and isinstance(v[0], dict)), None) if isinstance(body, dict) else None
    if not records or not isinstance(records[0], dict):
        return _decision('unknown', 0.35, ['JSON without a list of records'], ['describe the structure, or send a list of observations'])
    keys = {norm(k) for k in records[0]}
    has = lambda role: bool(keys & _COLS[role])
    meta = body if isinstance(body, dict) else {}
    series_meta = bool({norm(k) for k in meta} & (_COLS['entity'] | _COLS['variable']))
    if has('entity') and has('variable') and has('value'):
        return _decision('structured_json', 0.92, [f'JSON list of {len(records)} records with place, property and value fields'])
    if has('time') and has('value'):
        needs = [] if (has('entity') or series_meta) else ['the series does not say which place and property it measures: supply them']
        return _decision('numeric_stream', 0.88 if not needs else 0.7, [f'JSON series of {len(records)} timestamped values'], needs)
    return _decision('structured_json', 0.5, [f'JSON list of {len(records)} records, fields: {", ".join(sorted(keys)[:8])}'], ['field names do not match known roles: the LLM mapping can suggest one'])


def describe(decision: JudgeDecision) -> str:
    return f'{decision.kind} ({int(decision.confidence * 100)}%, {decision.by})'
