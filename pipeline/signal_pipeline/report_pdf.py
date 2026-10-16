"""The run report as a PDF: the same words as the Markdown report, with the stage table and model summary on top.

HTML is rendered to PDF in-process with xhtml2pdf, the same approach as the KSP datathon platform's local renderer (no browser or
external service). Needs `pip install xhtml2pdf markdown`; the pipeline works without them and only this output needs them.
"""
from __future__ import annotations

import html
import io
from pathlib import Path
from typing import Any

from .report import RunResult, to_markdown

CSS = '''
@page { size: A4; margin: 18mm 16mm; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 9.5pt; color: #1b2430; }
h1 { font-size: 18pt; margin: 0 0 4pt 0; } h2 { font-size: 13pt; margin: 14pt 0 4pt 0; border-bottom: 1px solid #c9d1dc; padding-bottom: 2pt; }
h3 { font-size: 10.5pt; margin: 10pt 0 3pt 0; }
table { border-collapse: collapse; width: 100%; margin: 4pt 0 8pt 0; }
th { background-color: #eef2f7; text-align: left; font-size: 8.5pt; } th, td { border: 1px solid #c9d1dc; padding: 3pt 4pt; vertical-align: top; font-size: 8.5pt; }
code { font-family: Courier, monospace; font-size: 8.5pt; } li { margin-bottom: 2pt; }
.note { background-color: #fff6df; border: 1px solid #e6cf8d; padding: 5pt; margin: 6pt 0; }
.small { font-size: 8pt; color: #566273; }
'''


def _stage_table(trace: dict[str, Any]) -> str:
    rows = []
    for s in trace['stages']:
        counts = ', '.join(f'{k.replace("_", " ")} {v}' for k, v in s['counts'].items() if isinstance(v, (int, float, str)) and v not in (None, ''))
        rows.append(f'<tr><td><b>{html.escape(s["label"])}</b></td><td>{html.escape(s["status"])}</td><td>{s["ms"]} ms</td><td>{html.escape(counts)}</td><td>{html.escape(s["detail"].replace(chr(0x2192), ">"))}</td></tr>')
    return '<table><tr><th>Stage</th><th>Status</th><th>Time</th><th>Counts</th><th>What happened</th></tr>' + ''.join(rows) + '</table>'


def _models(trace: dict[str, Any]) -> str:
    m = trace['models']
    g, ch, en = m['gemini'], m['chronos'], m['ensemble']
    lines = [f'<li><b>Gemini</b> ({html.escape(g["models"]["fast"])} for short tasks, {html.escape(g["models"]["main"])} for extraction and speech): '
             f'{g["calls"]} call(s), {g["cached"]} from cache, {g["input_tokens"]} input and {g["output_tokens"]} output tokens.</li>']
    if ch.get('revision'):
        lines.append(f'<li><b>Chronos-2</b> (frozen, revision {html.escape(str(ch["revision"])[:8])}) on {html.escape(str(ch.get("device")))}.</li>')
    if en.get('members'):
        lines.append(f'<li><b>Freshness ensemble</b>: {en["members"]} small networks reading {en["features"]} features; calibration status "{html.escape(str(en.get("calibration")))}".</li>')
    return '<ul>' + ''.join(lines) + '</ul>'


def build_html(result: RunResult, names: dict[str, str], trace: dict[str, Any]) -> str:
    import markdown
    # the standard PDF fonts have no arrow glyph
    body = markdown.markdown(to_markdown(result, names).replace('\u2192', '>'), extensions=['tables'])
    limits = ''.join(f'<li>{html.escape(x)}</li>' for x in trace['limitations'])
    return (f'<html><head><meta charset="utf-8"><style>{CSS}</style></head><body>'
            f'<h1>SIGNAL: model pipeline run</h1><p class="small">{html.escape(trace["run"]["incident_name"])} · {html.escape(trace["run"]["started_at"][:19].replace("T", " "))} UTC · '
            f'{html.escape(trace["run"]["mode"].replace("_", " "))}. {html.escape(trace["run"]["data_note"])}</p>'
            f'<h2>The pipeline, stage by stage</h2>{_stage_table(trace)}<h2>The models</h2>{_models(trace)}'
            f'<div class="note"><b>Read model results as candidates.</b><ul>{limits}</ul></div>'
            f'{body}</body></html>')


def write_pdf(result: RunResult, names: dict[str, str], trace: dict[str, Any], path: Path) -> Path:
    from xhtml2pdf import pisa
    buffer = io.BytesIO()
    outcome = pisa.CreatePDF(src=build_html(result, names, trace), dest=buffer)
    if outcome.err:
        raise RuntimeError(f'xhtml2pdf failed with {outcome.err} error(s)')
    path.write_bytes(buffer.getvalue())
    return path
