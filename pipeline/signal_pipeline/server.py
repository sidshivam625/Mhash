"""The live pipeline: the same stages as the command line, started from the website and streamed as they happen.

    POST /api/pipeline/runs            start a run (sample files, uploads, pasted text; Gemini / model / write switches)
    GET  /api/pipeline/runs/{id}/events  Server-Sent Events: every stage, every item's steps, every Gemini call, the model's phases
    GET  /api/pipeline/runs/{id}       the finished run trace (the same file the recorded runs are)
    GET  /api/pipeline/status          incidents, samples, whether Gemini and the model are ready
    POST /api/pipeline/model/warm      load Chronos-2 and the freshness heads now, so the first run does not wait a minute

This is the "on demand" deployment in docs/ingestion-pipeline.md §8: one long-lived process keeps the frozen model loaded. The Node app
proxies /api/pipeline/* here (PIPELINE_URL), so the browser still talks to one origin. Run it:

    PYTHONPATH=pipeline python -m signal_pipeline serve --port 8765

One run at a time: the model is loaded once and is not shared between threads.
"""
from __future__ import annotations

import base64
import json
import threading
import time
import traceback
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any

from .config import PIPELINE, Settings
from .items import RawItem, utcnow

SAMPLES = PIPELINE / 'samples'
SAMPLE_INFO = {
    'district_bulletin.txt': ('Control-room bulletin', 'Plain text with river levels, road closures, a negation ("not closed") and a question.'),
    'news_feed.xml': ('News feed (RSS)', 'Two news items; each becomes its own document with its publish time.'),
    'block_office_update.pdf': ('PDF situation report', 'A block office update; text is pulled page by page.'),
    'field_voice_note.wav': ('Voice note from the field', 'A spoken report. Gemini transcribes it; misheard place names are caught by the registry.'),
    'shelter_status.csv': ('Shelter spreadsheet (CSV)', 'Beds free and status per shelter, times in IST without a zone.'),
    'road_inspections.xlsx': ('Road inspections (Excel)', 'A wide table: one column per property.'),
    'mainao_gauge_series.json': ('River gauge readings', 'A 15-minute series of water levels: what Chronos-2 forecasts.'),
}
# Samples whose readings are replayed as if arriving now (timestamps shifted, said on the page), so the forecaster has a current grid to work on.
LIVE_SERIES = {'mainao_gauge_series.json'}
MAX_UPLOAD = 12 * 1024 * 1024
MAX_FILES = 10
KEEP_RUNS = 20


def replay_as_live(data: bytes, now) -> tuple[bytes, str]:
    """Shift a sample series so its newest reading falls in the current 15-minute step. Values and spacing are untouched."""
    from datetime import datetime, timedelta
    doc = json.loads(data)
    readings = doc['readings']
    times = [datetime.fromisoformat(r['time'].replace('Z', '+00:00')) for r in readings]
    step = 900
    target = datetime.fromtimestamp(int(now.timestamp()) // step * step, tz=now.tzinfo)
    shift = target - max(times)
    for r, t in zip(readings, times):
        r['time'] = (t + shift).strftime('%Y-%m-%dT%H:%M:%SZ')
    hours = shift / timedelta(hours=1)
    return json.dumps(doc, indent=1).encode(), (f'{hours:.1f} hours' if abs(hours) < 48 else f'{hours / 24:.1f} days')


class Run:
    def __init__(self, run_id: str, options: dict[str, Any]):
        self.id, self.options = run_id, options
        self.events: list[dict[str, Any]] = []
        self.done = False
        self.trace: dict[str, Any] | None = None
        self.error: str | None = None
        self.started = time.monotonic()
        self.cond = threading.Condition()

    def emit(self, event: dict[str, Any]) -> None:
        event = {**event, 'seq': len(self.events), 't_ms': int((time.monotonic() - self.started) * 1000)}
        with self.cond:
            self.events.append(json.loads(json.dumps(event, default=str)))
            self.cond.notify_all()

    def finish(self) -> None:
        with self.cond:
            self.done = True
            self.cond.notify_all()


class LiveLog(list):
    """Gemini's call log, announcing each call as it is appended, so the page shows the agent working rather than a count afterwards."""
    def __init__(self, emit):
        super().__init__()
        self._emit = emit

    def append(self, entry):                                         # noqa: D401 - list API
        super().append(entry)
        self._emit({'type': 'gemini', 'call': {k: entry.get(k) for k in ('purpose', 'item', 'model', 'cached', 'latency_ms', 'input_tokens', 'output_tokens',
                                                                          'thinking_tokens', 'prompt_preview', 'response_preview')}})


class Pipeline:
    def __init__(self, settings: Settings, warm: bool = False):
        self.settings = settings
        self.runs: OrderedDict[str, Run] = OrderedDict()
        self.busy = threading.Lock()
        self.model_state: dict[str, Any] = {'state': 'cold', 'ms': None, 'error': None, 'label': None}
        if warm:
            self.warm()

    # ---- the model, loaded once -----------------------------------------------------------------------------------
    def warm(self) -> dict[str, Any]:
        if self.model_state['state'] in ('loading', 'ready'):
            return self.model_state

        def load():
            from .model_stage import load_parts
            started = time.monotonic()
            self.model_state.update(state='loading', error=None)
            try:
                _, _, label = load_parts(self.settings, keep=True)
                self.model_state.update(state='ready', ms=int((time.monotonic() - started) * 1000), label=label)
            except Exception as error:                               # shown on the page; runs then skip the model stage with the reason
                self.model_state.update(state='error', error=f'{type(error).__name__}: {str(error)[:240]}')
        threading.Thread(target=load, daemon=True).start()
        return self.model_state

    def gemini(self):
        """A client per run: its answer cache is a SQLite connection, which belongs to the thread that opened it (each run has its own)."""
        from .llm import GeminiClient
        return GeminiClient(self.settings)

    # ---- what the page needs to offer a run ----------------------------------------------------------------------
    def status(self) -> dict[str, Any]:
        from .db import connect
        incidents, db_error = [], None
        try:
            conn = connect(self.settings)
            try:
                with conn.cursor() as cur:
                    cur.execute('''SELECT i.incident_key, i.name, i.data_mode, count(ei.entity_id)
                                   FROM core.incidents i LEFT JOIN core.entity_incidents ei USING (incident_id)
                                   WHERE i.data_mode <> 'archive' GROUP BY 1, 2, 3 ORDER BY 1''')
                    incidents = [{'key': k, 'name': n, 'mode': m, 'places': c} for k, n, m, c in cur.fetchall()]
            finally:
                conn.close()
        except Exception as error:
            db_error = f'{type(error).__name__}: {str(error)[:200]}'
        samples = [{'name': p.name, 'bytes': p.stat().st_size, 'title': SAMPLE_INFO.get(p.name, (p.stem.replace('_', ' '), ''))[0],
                    'about': SAMPLE_INFO.get(p.name, ('', ''))[1]}
                   for p in sorted(SAMPLES.iterdir()) if p.is_file() and not p.name.startswith(('make_', '.'))]
        gemini = bool(self.settings.gemini_project)
        model_found = self.settings.model_home is not None and self.settings.model_bundle is not None
        return {'incidents': incidents, 'default_incident': next((i['key'] for i in incidents if i['key'] == 'sim-flood-rich-s42'), incidents[0]['key'] if incidents else None),
                'database': {'ok': db_error is None, 'error': db_error}, 'samples': samples,
                'gemini': {'available': gemini, 'models': {'fast': self.settings.gemini_fast, 'main': self.settings.gemini_extract}, 'budget': self.settings.llm_budget},
                'model': {**self.model_state, 'found': model_found}, 'busy': self.busy.locked(),
                'recent': [{'id': r.id, 'done': r.done, 'error': r.error, 'label': r.options.get('label'), 'summary': (r.trace or {}).get('run', {}).get('summary')}
                           for r in reversed(self.runs.values())][:8]}

    def vocabulary(self, incident_key: str) -> dict[str, Any]:
        """Places and properties this incident tracks, so a person typing a message knows what the registry will accept."""
        from .db import connect
        from .vocabulary import load
        conn = connect(self.settings)
        try:
            vocab = load(conn, incident_key)
        finally:
            conn.close()
        props = sorted({v for _, v in vocab.inventory})
        return {'incident': incident_key, 'time_zone': vocab.time_zone,
                'places': sorted(({'key': e.key, 'name': e.name, 'type': e.type} for e in vocab.entities.values()), key=lambda p: (p['type'], p['name'])),
                'properties': [{'key': k, 'name': vocab.variables[k].name, 'unit': vocab.variables[k].unit_key, 'kind': vocab.variables[k].kind,
                                'allowed': vocab.variables[k].allowed} for k in props if k in vocab.variables]}

    # ---- a run -----------------------------------------------------------------------------------------------------
    def start(self, body: dict[str, Any], role: str = 'public') -> Run:
        if body.get('commit') and role != 'analyst':
            raise PermissionError('Only an analyst can write evidence to the database. Switch to the Analyst role, or run without writing.')
        incident = str(body.get('incident') or '').strip()
        if not incident:
            raise ValueError('Choose an incident.')
        items: list[RawItem] = []
        notices: list[str] = []
        now = utcnow()
        for name in body.get('samples') or []:
            path = (SAMPLES / str(name)).resolve()
            if path.parent != SAMPLES.resolve() or not path.is_file():
                raise ValueError(f'No sample called "{name}".')
            data = path.read_bytes()
            if path.name in LIVE_SERIES and body.get('replay_live', True):
                data, shift = replay_as_live(data, now)
                notices.append(f'{path.name}: replayed as live. Every reading was moved {shift} later, so the newest one is from the last 15 minutes '
                               '(the shape of the series is unchanged). Without this the readings would be too old for the forecaster.')
            items.append(RawItem(path.name, data, f'{SAMPLE_INFO.get(path.name, (path.stem,))[0]} (sample)', now))
        for upload in body.get('uploads') or []:
            data = base64.b64decode(str(upload.get('data') or ''), validate=True)
            if len(data) > MAX_UPLOAD:
                raise ValueError(f'"{upload.get("name")}" is larger than {MAX_UPLOAD // (1024 * 1024)} MB.')
            name = Path(str(upload.get('name') or 'upload')).name[:80] or 'upload'
            items.append(RawItem(name, data, str(upload.get('source') or f'{name} (uploaded)')[:120], now))
        text = str(body.get('text') or '').strip()
        if text:
            items.append(RawItem('typed_message.txt', text.encode('utf-8')[:200_000], str(body.get('text_source') or 'Message typed during the demo')[:120], now))
        if not items:
            raise ValueError('Pick at least one sample, upload a file, or type a message.')
        if len(items) > MAX_FILES:
            raise ValueError(f'At most {MAX_FILES} inputs per run.')
        if not self.busy.acquire(blocking=False):
            raise RuntimeError('A run is already in progress. Wait for it to finish.')
        options = {'incident': incident, 'llm': bool(body.get('llm')), 'model': bool(body.get('model')), 'commit': bool(body.get('commit')),
                   'label': str(body.get('label') or '')[:80], 'inputs': [i.name for i in items], 'notices': notices}
        run = Run(uuid.uuid4().hex[:12], options)
        self.runs[run.id] = run
        while len(self.runs) > KEEP_RUNS:
            self.runs.popitem(last=False)
        threading.Thread(target=self._execute, args=(run, items), daemon=True).start()
        return run

    def _execute(self, run: Run, items: list[RawItem]) -> None:
        from .run import run as run_pipeline
        from .trace import build_trace, write_trace
        o = run.options
        try:
            run.emit({'type': 'run', 'status': 'started', 'options': o})
            for text in o['notices']:
                run.emit({'type': 'notice', 'text': text})
            llm = extractor = None
            if o['llm']:
                if not self.settings.gemini_project:
                    run.emit({'type': 'notice', 'text': 'Gemini is not configured on this server (GOOGLE_CLOUD_PROJECT), so this run uses the rules only.'})
                else:
                    llm = self.gemini()
                    llm.log = LiveLog(run.emit)                       # announces each call as it happens
                    extractor = llm.extractor()
            with_model = o['model']
            if with_model and self.model_state['state'] == 'error':
                run.emit({'type': 'notice', 'text': f'The model could not be loaded here, so the model stages are skipped: {self.model_state["error"]}'})
                with_model = False
            model_options = {'include_pending': True, 'keep_loaded': True, 'focus_run': True, 'history_hours': 36}
            result, vocab = run_pipeline(self.settings, o['incident'], items, commit=o['commit'], extractor=extractor, llm=llm,
                                         with_model=with_model, model_options=model_options, emit=run.emit)
            names = {k: e.name for k, e in vocab.entities.items()}
            trace = build_trace(result, self.settings, names, result.llm_log, result.durations, recorded_label='')
            trace['run']['live'] = True
            trace['run']['data_note'] = ('Run live on this server. ' + ('Sample inputs are simulated; ' if any(i.name in SAMPLE_INFO for i in items) else '')
                                         + ('the evidence was written to the database and waits in the review queue.' if result.committed
                                            else 'a dry run, so nothing was written to the database.'))
            if result.model and result.model.get('status', '').startswith('candidate'):
                self.model_state.update(state='ready', label=(result.model.get('bundle') or {}).get('provider'))
            stamp = utcnow().strftime('%Y%m%dT%H%M%SZ')
            try:
                write_trace(trace, PIPELINE / 'out' / 'live', f'{stamp}-{run.id}')
            except OSError:
                pass                                                  # a read-only disk (Cloud Run) only loses the copy on disk
            run.trace = trace
            run.emit({'type': 'trace', 'trace': trace})
            run.emit({'type': 'run', 'status': 'done', 'ms': result.durations.get('total_ms')})
        except Exception as error:
            run.error = f'{type(error).__name__}: {str(error)[:300]}'
            traceback.print_exc()
            run.emit({'type': 'run', 'status': 'failed', 'error': run.error})
        finally:
            run.finish()
            self.busy.release()

    def stream(self, run: Run):
        """Every event so far, then new ones as they come, as Server-Sent Events. A reconnecting page simply replays the run."""
        at = 0
        last_beat = time.monotonic()
        while True:
            with run.cond:
                if at >= len(run.events) and not run.done:
                    run.cond.wait(timeout=10)
                fresh, finished = run.events[at:], run.done
            for event in fresh:
                yield f'id: {event["seq"]}\nevent: pipeline\ndata: {json.dumps(event)}\n\n'
            at += len(fresh)
            if finished and at >= len(run.events):
                yield 'event: end\ndata: {}\n\n'
                return
            if not fresh and time.monotonic() - last_beat > 9:
                last_beat = time.monotonic()
                yield ': still working\n\n'                               # keeps proxies from closing a quiet stream (the model can take a while)


def create_app(settings: Settings | None = None, warm: bool = False):
    from fastapi import FastAPI, HTTPException, Request
    from fastapi.responses import JSONResponse, StreamingResponse
    globals()['Request'] = Request                                       # postponed annotations are resolved from module globals

    settings = settings or Settings.load()
    pipeline = Pipeline(settings, warm=warm)
    app = FastAPI(title='SIGNAL live pipeline', docs_url=None, redoc_url=None, openapi_url=None)

    @app.get('/api/pipeline/status')
    def status():
        return pipeline.status()

    @app.get('/api/pipeline/incidents/{key}/vocabulary')
    def vocabulary(key: str):
        try:
            return pipeline.vocabulary(key)
        except ValueError as error:
            raise HTTPException(404, str(error))

    @app.post('/api/pipeline/model/warm')
    def warm_model():
        return pipeline.warm()

    @app.post('/api/pipeline/runs')
    async def start(request: Request):
        raw = await request.body()
        if len(raw) > MAX_FILES * MAX_UPLOAD * 1.4:
            raise HTTPException(413, 'The inputs are too large for one run.')
        try:
            run = pipeline.start(json.loads(raw or b'{}'), role=request.headers.get('x-signal-role', 'public'))
        except PermissionError as error:
            raise HTTPException(403, str(error))
        except (ValueError, json.JSONDecodeError) as error:
            raise HTTPException(400, str(error))
        except RuntimeError as error:
            raise HTTPException(409, str(error))
        return JSONResponse({'id': run.id, 'options': run.options}, status_code=202)

    @app.get('/api/pipeline/runs/{run_id}/events')
    def events(run_id: str):
        run = pipeline.runs.get(run_id)
        if run is None:
            raise HTTPException(404, 'No such run (runs are kept in memory; the server may have restarted).')
        return StreamingResponse(pipeline.stream(run), media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'})

    @app.get('/api/pipeline/runs/{run_id}')
    def trace(run_id: str):
        run = pipeline.runs.get(run_id)
        if run is None:
            raise HTTPException(404, 'No such run.')
        return {'id': run.id, 'done': run.done, 'error': run.error, 'options': run.options, 'trace': run.trace}

    return app


def serve(host: str = '127.0.0.1', port: int = 8765, env: str = '.env', warm: bool = True) -> None:
    import uvicorn
    uvicorn.run(create_app(Settings.load(env), warm=warm), host=host, port=port, log_level='info')
