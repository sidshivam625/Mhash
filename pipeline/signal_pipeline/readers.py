"""Preprocessing: turn each kind of input into the same neutral list of Observations.

Every reader answers three questions: what did we read, what could we not read and why (a Rejection, never a silent
drop), and what should the person reading the report know (a note). Nothing here decides whether an observation is
believed; that is validation and review. Times are kept honest: a time the source did not state is recorded as unknown, and
one we had to assume (no time zone given) is marked inferred, with the assumption written down.
"""
from __future__ import annotations

import csv
import io
import json
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

from .items import ItemOutcome, JudgeDecision, Observation, RawItem, Rejection
from .judge import column_roles, decode, sniff_delimited
from .vocabulary import Vocabulary, norm, strip_parenthetical

MAX_ROWS = 20000
ISO = re.compile(r'^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$')


# ------------------------------------------------------------------------------------------------ times and cells
def parse_time(cell: Any, vocab: Vocabulary) -> tuple[datetime | None, str, list[str]]:
    """(UTC instant | None, basis, warnings). basis is exact | inferred | unknown."""
    if cell is None or (isinstance(cell, str) and not cell.strip()):
        return None, 'unknown', []
    warnings: list[str] = []
    if isinstance(cell, datetime):
        moment = cell
    else:
        text = str(cell).strip()
        try:
            import pandas as pd
            iso = bool(ISO.match(text))
            moment = pd.to_datetime(text, dayfirst=not iso, errors='raise').to_pydatetime()
            if not iso:
                warnings.append('date_read_day_first')
        except Exception:
            return None, 'unknown', [f'time_not_understood:{text[:40]}']
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=vocab.zone())
        warnings.append(f'timezone_assumed:{vocab.time_zone}')
        return moment.astimezone(timezone.utc), 'inferred', warnings
    return moment.astimezone(timezone.utc), 'exact', warnings


def _clean(cell: Any) -> Any:
    if isinstance(cell, str):
        return cell.strip()
    return cell


def _text(cell: Any) -> str:
    return '' if cell is None else str(cell).strip()


def looks_like_time(cells: list[Any]) -> bool:
    """A column whose cells are (almost) all dates or timestamps is the observation time, whatever its title says."""
    values = [c for c in cells if _text(c)]
    if not values:
        return False
    return sum(isinstance(c, datetime) or bool(ISO.match(_text(c))) for c in values) / len(values) >= 0.8


def _row_passage(header: list[str], row: list[Any]) -> str:
    parts = [f'{h}: {_text(c)}' for h, c in zip(header, row) if _text(c)]
    return ' | '.join(parts)[:900]


# ------------------------------------------------------------------------------------------------ tables
def _sheets(item: RawItem, decision: JudgeDecision) -> list[tuple[str, list[list[Any]]]]:
    if item.data[:2] == b'PK':
        import openpyxl
        book = openpyxl.load_workbook(io.BytesIO(item.data), data_only=True, read_only=True)
        sheets = []
        for sheet in book.worksheets:
            rows = [[_clean(c) for c in row] for row in sheet.iter_rows(values_only=True)]
            rows = [r for r in rows if any(_text(c) for c in r)]
            if rows:
                sheets.append((sheet.title, rows))
        return sheets
    text, _ = decode(item.data)
    table = sniff_delimited(text)
    if table is None:
        return []
    delimiter = table[0]
    rows = [[_clean(c) for c in r] for r in csv.reader(io.StringIO(text), delimiter=delimiter)]
    return [('table', [r for r in rows if any(_text(c) for c in r)])]


def _header_index(rows: list[list[Any]]) -> int:
    """The first of the top rows that looks like column names: several cells, mostly words, not numbers."""
    for index, row in enumerate(rows[:10]):
        cells = [_text(c) for c in row if _text(c)]
        if len(cells) >= 2 and index + 1 < len(rows) and sum(bool(re.fullmatch(r'[+-]?[\d,.]+', c)) for c in cells) <= len(cells) // 3:
            return index
    return 0


def match_variable(header: str, vocab: Vocabulary) -> tuple[str | None, str | None]:
    """(variable_key, unit_key found in the header), for a column title such as "Beds free" or "Gauge height (m)"."""
    unit = None
    paren = re.search(r'\(([^)]*)\)\s*$', header) or re.search(r'\[([^\]]*)\]\s*$', header)
    if paren:
        unit = vocab.resolve_unit(paren.group(1))
    base = strip_parenthetical(re.sub(r'\[[^\]]*\]', '', header))
    key = vocab.resolve_variable(header) or vocab.resolve_variable(base)
    if key:
        return key, unit
    tracked = {v.key for v in vocab.tracked}
    pool = tracked or set(vocab.variables)
    n = norm(base)
    by_name = [k for k in pool if n and (n in norm(vocab.variables[k].name) or norm(vocab.variables[k].name) in n)]
    if len(by_name) == 1:
        return by_name[0], unit
    scored: dict[str, int] = {}
    for k in pool:
        for term in vocab.terms.get(k, []):
            t = norm(term)
            if t and re.search(rf'(?<!\w){re.escape(t)}(?!\w)', n):
                scored[k] = max(scored.get(k, 0), len(t))
    if scored:
        best = max(scored.values())
        winners = [k for k, s in scored.items() if s == best]
        if len(winners) == 1:
            return winners[0], unit
    return None, unit


def infer_variable_from_values(cells: list[Any], entity_texts: list[str], vocab: Vocabulary) -> str | None:
    """Which tracked property do these cells look like? Only when it is unambiguous.

    "Closed / Open / Restricted" in a column of road names can only be road accessibility. Requires that at least 80% of the
    cells are valid states of exactly one tracked categorical property and that most of the places are tracked for it.
    Numbers are never guessed this way: a bare 34 could be anything.
    """
    values = [str(c).strip() for c in cells if str(c).strip()]
    if not values:
        return None
    entities = [vocab.resolve_entity(e)[0] for e in entity_texts if e]
    candidates = []
    for var in vocab.tracked:
        if var.kind != 'categorical' or not var.causal_ok:
            continue
        valid = sum(vocab.resolve_state(var.key, v) is not None for v in values) / len(values)
        covered = sum(1 for e in entities if e and (e, var.key) in vocab.inventory) / max(len(entities), 1)
        if valid >= 0.8 and covered >= 0.5:
            candidates.append((valid * covered, var.key))
    candidates.sort(reverse=True)
    if candidates and (len(candidates) == 1 or candidates[0][0] > candidates[1][0] + 0.15):
        return candidates[0][1]
    return None


def read_spreadsheet(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, llm: Any | None = None) -> ItemOutcome:
    out = ItemOutcome(item, decision)
    sheets = _sheets(item, decision)
    if not sheets:
        out.notes.append('could not read any rows from this file')
        return out
    for sheet_name, rows in sheets:
        _read_sheet(out, sheet_name, rows, vocab, llm)
    return out


def _read_sheet(out: ItemOutcome, sheet: str, rows: list[list[Any]], vocab: Vocabulary, llm: Any | None) -> None:
    hint_entity = out.item.hints.get('entity')
    hint_variable = None
    if out.item.hints.get('variable'):
        hint_variable = vocab.resolve_variable(str(out.item.hints['variable'])) or match_variable(str(out.item.hints['variable']), vocab)[0]
        if hint_variable is None:
            out.rejections.append(Rejection('unknown_property', str(out.item.hints['variable']), 'the property named for this file is not one the incident knows'))
    start = _header_index(rows)
    header = [_text(c) or f'column {i + 1}' for i, c in enumerate(rows[start])]
    body = rows[start + 1:][:MAX_ROWS]
    roles = column_roles(header)
    first = lambda role: roles.get(role, [None])[0]
    entity_col, time_col, unit_col, scope_col, var_col = first('entity'), first('time'), first('unit'), first('scope'), first('variable')
    if time_col is None:
        time_col = next((i for i in range(len(header)) if i != entity_col and looks_like_time([r[i] if i < len(r) else None for r in body])), None)

    # which columns carry a measurement (wide table), found by header wording
    carried: dict[int, tuple[str, str | None]] = {}
    if var_col is None:
        for index, name in enumerate(header):
            if index in (entity_col, time_col, unit_col, scope_col):
                continue
            key, unit = match_variable(name, vocab)
            if key:
                carried[index] = (key, unit)
    value_col = None
    if var_col is None and not carried and not hint_variable:
        # a column nobody named: let its values and the kind of place decide, and say so
        entity_texts = [_text(r[entity_col]) for r in body if entity_col is not None and entity_col < len(r)]
        for index, name in enumerate(header):
            if index in (entity_col, time_col, unit_col, scope_col):
                continue
            guess = infer_variable_from_values([r[index] if index < len(r) else None for r in body], entity_texts, vocab)
            if guess:
                carried[index] = (guess, None)
                out.notes.append(f'sheet "{sheet}": column "{name}" was read as "{vocab.variables[guess].name}" because its values are all states of that property '
                                 f'and the places are tracked for it. Check this is what the column means.')
                break
    if var_col is not None:
        value_col = next((i for i in roles.get('value', []) if i not in (var_col, entity_col, time_col)), None)
    elif hint_variable and not carried:
        candidate = next((i for i in roles.get('value', []) if i not in (entity_col, time_col)), None)
        if candidate is not None:
            carried[candidate] = (hint_variable, None)

    if (entity_col is None and not hint_entity) or (var_col is None and not carried):
        suggestion = llm.map_columns(header, body[:6], vocab) if llm is not None else None
        if suggestion:
            out.llm_calls += 1
            entity_col = suggestion.get('entity', entity_col)
            time_col = suggestion.get('time', time_col)
            unit_col = suggestion.get('unit', unit_col)
            carried = {int(i): (k, None) for i, k in suggestion.get('variables', {}).items()} or carried
            out.notes.append(f'sheet "{sheet}": column roles were suggested by the LLM and still go through validation')
        else:
            missing = ('place' if entity_col is None and not hint_entity else '') + (' and ' if entity_col is None and not hint_entity and var_col is None and not carried else '') + ('property' if var_col is None and not carried else '')
            out.notes.append(f'sheet "{sheet}": could not tell which column holds the {missing}. Columns seen: {", ".join(header)}. '
                             'Supply --entity/--variable, rename the headers, or enable the LLM column mapping.')
            out.rejections.append(Rejection('table_columns_not_understood', ', '.join(header), f'sheet "{sheet}", {len(body)} rows not read'))
            return

    out.notes.append(f'sheet "{sheet}": {len(body)} rows; place column = {header[entity_col] if entity_col is not None else "(from caller)"}; '
                     f'{"properties = " + ", ".join(vocab.variables[k].key for k, _ in carried.values()) if carried else "property column = " + header[var_col]}'
                     f'; time column = {header[time_col] if time_col is not None else "none (times will be unknown)"}')
    for offset, row in enumerate(body):
        line = start + 2 + offset
        row = row + [None] * (len(header) - len(row))
        entity_text = _text(row[entity_col]) if entity_col is not None else str(hint_entity)
        if not entity_text:
            continue
        moment, basis, warnings = parse_time(row[time_col], vocab) if time_col is not None else (None, 'unknown', [])
        if time_col is not None and basis == 'unknown' and _text(row[time_col]):
            out.rejections.append(Rejection('time_not_understood', _row_passage(header, row), f'row {line}: "{_text(row[time_col])}"'))
            continue
        scope = _text(row[scope_col]) if scope_col is not None else ''
        passage = _row_passage(header, row)
        origin = {'sheet': sheet, 'row': line}
        row_unit = vocab.resolve_unit(_text(row[unit_col])) if unit_col is not None else None
        pairs: list[tuple[str | None, Any, str | None, str]] = []      # variable_key, raw value, unit, variable text for messages
        if var_col is not None:
            vtext = _text(row[var_col])
            key = vocab.resolve_variable(vtext) or match_variable(vtext, vocab)[0]
            pairs.append((key, row[value_col] if value_col is not None else None, row_unit, vtext))
        else:
            for index, (key, header_unit) in carried.items():
                if _text(row[index]) != '':
                    pairs.append((key, row[index], row_unit or header_unit, header[index]))
        for key, raw, unit, label in pairs:
            if key is None:
                out.rejections.append(Rejection('unknown_property', passage, f'row {line}: "{label}" is not a tracked property'))
                continue
            if raw is None or _text(raw) == '':
                continue
            out.observations.append(Observation(entity_text, key, raw, unit, moment, basis, scope, passage, 'observation', None,
                                                list(warnings), origin))
    if time_col is None:
        out.notes.append(f'sheet "{sheet}" has no time column: observation times are recorded as unknown and the receipt time is used for ordering')


# ------------------------------------------------------------------------------------------------ series and structured json
def read_json(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, llm: Any | None = None) -> ItemOutcome:
    out = ItemOutcome(item, decision)
    text, _ = decode(item.data)
    body = json.loads(text)
    meta: dict[str, Any] = body if isinstance(body, dict) else {}
    records = body if isinstance(body, list) else next((v for v in body.values() if isinstance(v, list) and v and isinstance(v[0], dict)), [])
    if not records:
        out.notes.append('no list of records found in the JSON')
        return out
    keys = list(dict.fromkeys(k for r in records for k in r))
    header = [str(k) for k in keys]
    rows = [[r.get(k) for k in keys] for r in records]
    # series-level facts live outside the records: {"station": "...", "parameter": "...", "unit": "m", "readings": [...]}
    for role in ('entity', 'variable', 'unit'):
        found = next((meta[k] for k in meta if norm(k) in vocab.columns.get(role, []) and isinstance(meta[k], (str, int, float))), None)
        if found is not None and role not in item.hints:
            item.hints[role] = found
    unit_hint = vocab.resolve_unit(str(item.hints.get('unit'))) if item.hints.get('unit') else None
    inner = ItemOutcome(item, decision)
    _read_sheet(inner, 'json', [header, *rows], vocab, llm)
    for obs in inner.observations:
        if unit_hint and obs.unit_key is None:
            obs.unit_key = unit_hint
        obs.origin = {'record': obs.origin.get('row', 0) - 2}
    out.observations, out.rejections, out.notes = inner.observations, inner.rejections, inner.notes
    out.llm_calls = inner.llm_calls
    if item.hints.get('entity'):
        out.notes.append(f'place taken from the file or caller: "{item.hints["entity"]}"')
    return out


# ------------------------------------------------------------------------------------------------ prose, feeds, pdf
def _strip_html(markup: str) -> str:
    try:
        from bs4 import BeautifulSoup
        return re.sub(r'[ \t]+', ' ', BeautifulSoup(markup, 'lxml').get_text('\n')).strip()
    except Exception:
        return re.sub(r'<[^>]+>', ' ', markup)


def sentence_lines(text: str, long_line: int = 160) -> str:
    """One sentence per line for long paragraphs, so a line-oriented extractor sees one claim at a time.

    Short lines (a bulletin's own lines) are left alone. Quotes stay exact substrings of what we then extract from.
    """
    lines = []
    for line in text.splitlines():
        if len(line) > long_line:
            lines.extend(s.strip() for s in re.split(r'(?<=[.!?])\s+(?=[A-Z0-9])', line) if s.strip())
        else:
            lines.append(line)
    return chr(10).join(lines)


def read_text_document(out: ItemOutcome, document: str, vocab: Vocabulary, extractor: Any | None, settings: Any,
                       published_at: datetime | None = None, origin: dict[str, Any] | None = None, label: str = '', per_sentence: bool = False) -> None:
    """Literal extraction with the model package's own checks. The extractor proposes; the checks decide."""
    from .extraction import extract_claims
    result = extract_claims(sentence_lines(document, 0 if per_sentence else 160), vocab, extractor, settings)
    out.llm_calls += result.llm_calls
    for note in result.notes:
        if not note.startswith('extractor:') or note not in out.notes:     # say which extractor once, not once per item
            out.notes.append(f'{label}: {note}' if label and not note.startswith('extractor:') else note)
    for obs in result.observations:
        obs.published_at = published_at
        obs.origin = {**(origin or {}), **obs.origin}
        out.observations.append(obs)
    out.rejections.extend(result.rejections)
    if result.classification:
        out.classification = result.classification


def read_text(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, extractor: Any | None, settings: Any) -> ItemOutcome:
    out = ItemOutcome(item, decision)
    text, notes = decode(item.data)
    out.notes.extend(notes)
    if text.lstrip().startswith('<'):
        text = _strip_html(text)
    read_text_document(out, text, vocab, extractor, settings)
    return out


def read_pdf(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, extractor: Any | None, settings: Any) -> ItemOutcome:
    out = ItemOutcome(item, decision)
    import fitz
    with fitz.open(stream=item.data, filetype='pdf') as pdf:
        if pdf.page_count > 100:
            out.notes.append(f'{pdf.page_count} pages is over the 100-page limit: only the first 100 were read')
        pages = [page.get_text() for page in list(pdf)[:100]]
    document = '\n\f\n'.join(pages)
    if len(document.strip()) < 40:
        out.notes.append('this PDF has no text layer (a scan or photo). It needs OCR, which is not configured: the original is preserved but nothing was read.')
        out.rejections.append(Rejection('pdf_needs_ocr', f'{len(pages)} page(s), no extractable text'))
        return out
    out.notes.append(f'{len(pages)} page(s), {len(document)} characters of text')
    read_text_document(out, document, vocab, extractor, settings)
    return out


def read_news(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, extractor: Any | None, settings: Any) -> ItemOutcome:
    """RSS and Atom. The publication time is the source's, and is kept apart from when anything happened."""
    from lxml import etree
    out = ItemOutcome(item, decision)
    root = etree.fromstring(item.data, parser=etree.XMLParser(resolve_entities=False, no_network=True, recover=True))
    strip = lambda tag: etree.QName(tag).localname if isinstance(tag, str) else ''
    entries = [e for e in root.iter() if strip(e.tag) in ('item', 'entry')]
    out.notes.append(f'{len(entries)} feed item(s)')
    for number, entry in enumerate(entries[:200], 1):
        fields = {strip(c.tag): (c.text or '') for c in entry if isinstance(c.tag, str)}
        link = fields.get('link') or next((c.get('href') for c in entry if strip(c.tag) == 'link' and c.get('href')), '')
        title = _strip_html(fields.get('title', ''))
        body = _strip_html(fields.get('description') or fields.get('summary') or fields.get('content') or '')
        stamp = fields.get('pubDate') or fields.get('published') or fields.get('updated') or ''
        published = None
        try:
            published = parsedate_to_datetime(stamp) if stamp else None
            if published is None and stamp:
                published = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
            if published is not None and published.tzinfo is None:
                published = published.replace(tzinfo=timezone.utc)
        except Exception:
            out.notes.append(f'item {number}: publication time "{stamp[:30]}" not understood; kept as unknown')
        document = f'{title}. {body}'.strip('. ').strip() if body and title not in body else (body or title)
        if len(document) < 12:
            continue
        read_text_document(out, document, vocab, extractor, settings, published, {'item': number, 'link': link[:300], 'headline': title[:200]},
                           label=f'item {number}', per_sentence=True)
    return out


def read_audio(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, extractor: Any | None = None, settings: Any = None, llm: Any | None = None) -> ItemOutcome:
    out = ItemOutcome(item, decision, modality='speech')
    if llm is not None and hasattr(llm, 'generate_json'):
        return _read_speech(out, item, vocab, extractor, settings, llm)
    out.notes.append('audio is preserved but not read: no speech-to-text provider is configured. Transcribe it (Google Speech-to-Text or Gemini) '
                     'and submit the transcript as text; the transcript goes through exactly the same checks, with uncertain speech marked unverified.')
    out.rejections.append(Rejection('audio_needs_transcription', item.name, f'{len(item.data)} bytes'))
    return out


def _read_speech(out: ItemOutcome, item: RawItem, vocab: Vocabulary, extractor: Any | None, settings: Any, llm: Any) -> ItemOutcome:
    from .stt import UNCLEAR, transcribe
    try:
        transcript = transcribe(llm, item.name, item.data)
    except Exception as error:                                  # a failed call is shown, never swallowed
        out.notes.append(f'speech-to-text failed ({type(error).__name__}: {str(error)[:120]}). The recording is preserved; nothing was read from it.')
        out.rejections.append(Rejection('audio_transcription_failed', item.name, str(error)[:200]))
        return out
    out.extra['transcript'] = {'text': transcript.text, 'language': transcript.language, 'segments': transcript.segments, 'unclear': transcript.unclear_count}
    if not transcript.speech_found:
        out.notes.append(transcript.note or 'no intelligible speech was found in the recording')
        out.rejections.append(Rejection('no_speech_found', item.name, transcript.note or 'the transcriber heard no speech'))
        return out
    out.notes.append(f'speech transcribed by Gemini ({transcript.language or "language unknown"}); {transcript.unclear_count} stretch(es) it could not make out. '
                     'Claims from speech are never more than reviewable evidence, and any claim touching an unclear stretch is unverified.')
    before = len(out.observations)
    read_text_document(out, transcript.text, vocab, extractor, settings, None, {'audio': item.name}, label='speech')
    # a claim is held back when its quote lies inside a stretch the transcriber flagged, or contains an [unclear] marker
    shaky = [s['text'] for s in transcript.segments if not s['clear'] or UNCLEAR in s['text']]
    for obs in out.observations[before:]:
        obs.warnings.append('from_speech')
        passage = obs.passage or ''
        if UNCLEAR in passage or any(passage in s or s in passage for s in shaky if s):
            obs.assertion = 'unverified'
            obs.warnings.append('uncertain_speech')
    return out


def read_unknown(item: RawItem, decision: JudgeDecision, *_: Any) -> ItemOutcome:
    out = ItemOutcome(item, decision)
    out.notes.append('could not tell what this is; it is preserved as received. ' + '; '.join(decision.needs))
    out.rejections.append(Rejection('input_not_recognised', item.name, '; '.join(decision.reasons)))
    return out


def read(item: RawItem, decision: JudgeDecision, vocab: Vocabulary, *, extractor: Any | None = None, llm: Any | None = None, settings: Any = None) -> ItemOutcome:
    kind = decision.kind
    if kind in ('spreadsheet',):
        return read_spreadsheet(item, decision, vocab, llm)
    if kind in ('numeric_stream', 'structured_json'):
        if item.data[:2] == b'PK' or not item.data.lstrip()[:1] in (b'[', b'{'):
            return read_spreadsheet(item, decision, vocab, llm)        # a CSV time series reads like any table
        return read_json(item, decision, vocab, llm)
    if kind == 'text_report':
        return read_text(item, decision, vocab, extractor, settings)
    if kind == 'news_feed':
        return read_news(item, decision, vocab, extractor, settings)
    if kind == 'pdf_report':
        return read_pdf(item, decision, vocab, extractor, settings)
    if kind == 'audio':
        return read_audio(item, decision, vocab, extractor, settings, llm)
    return read_unknown(item, decision)
