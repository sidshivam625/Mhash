"""Command line.

  python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples            # dry run: read and explain, write nothing
  python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples --commit   # store as unreviewed evidence
  python -m signal_pipeline run ... --llm                                                  # let Gemini help judge, map columns, extract
  python -m signal_pipeline run ... --model                                                # also run the model stage
  python -m signal_pipeline collect-feed --incident sim-flood-rich-s42 --dataset feed-key   # one registered HTTPS fetch
  python -m signal_pipeline serve --port 8765                                              # live server for the website's Model pipeline page

Run it from the repository root, so `.env` is found. A dry run is the default on purpose.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from .config import PIPELINE, Settings
from .items import utcnow
from .report import counts, to_json, to_markdown
from .run import items_from_paths, run


def collect(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for p in map(Path, paths):
        files += sorted(f for f in p.rglob('*') if f.is_file() and not f.name.startswith('make_') and not f.name.startswith('.')) if p.is_dir() else [p]
    return files


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog='signal_pipeline', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    r = sub.add_parser('run', help='process inputs for one incident')
    r.add_argument('paths', nargs='+', help='files or folders')
    r.add_argument('--incident', required=True)
    r.add_argument('--source', help='who the items came from, in words (default: the file name)')
    r.add_argument('--entity', help='the place a table or series is about, when the file does not say')
    r.add_argument('--variable', help='the property a table or series measures, when the file does not say')
    r.add_argument('--received-at', help='first receipt time, ISO (default: now). Use for replaying old inputs')
    r.add_argument('--commit', action='store_true', help='write evidence to the database (default is a dry run)')
    r.add_argument('--llm', action='store_true', help='use Gemini (Vertex, your credentials) for ambiguous judging, column mapping and text extraction')
    r.add_argument('--model', action='store_true', help='also run the model stage on the incident')
    r.add_argument('--model-pending', action='store_true', help='show the model claims that are still waiting for review (for a demo; normally only reviewed claims are judged)')
    r.add_argument('--model-provider', choices=('chronos', 'fixture'), default='chronos', help='fixture is a tiny analytic stand-in for tests, never the real model')
    r.add_argument('--model-at', help='judge the evidence as known at this time, ISO (default: now)')
    r.add_argument('--no-preview', action='store_true', help='in a dry run, do not show the model this run\'s own new readings')
    r.add_argument('--fresh', action='store_true', help='ask Gemini again even for answers already cached (a fully measured run)')
    r.add_argument('--pdf', action='store_true', help='also write the report as a PDF')
    r.add_argument('--publish', nargs='?', const=str(PIPELINE.parent / 'frontend' / 'public' / 'pipeline-runs'), metavar='DIR',
                   help='copy the run trace into the website\'s public folder so the Model pipeline page can show it (default: frontend/public/pipeline-runs)')
    r.add_argument('--label', default='', help='a short name for a published run, e.g. "Flood, voice note, Chronos"')
    r.add_argument('--out', default=str(PIPELINE / 'out'), help='where the report is written')
    r.add_argument('--env', default='.env')
    cf = sub.add_parser('collect-feed', help='fetch one enabled registered feed and commit it through the pipeline')
    cf.add_argument('--incident', required=True)
    cf.add_argument('--dataset', required=True, help='registered dataset key attached to this incident')
    cf.add_argument('--llm', action='store_true', help='use Gemini for ambiguous or unstructured inputs')
    cf.add_argument('--model', action='store_true', help='run the optional Chronos and freshness candidate stage')
    cf.add_argument('--out', default=str(PIPELINE / 'out'))
    cf.add_argument('--env', default='.env')
    sv = sub.add_parser('serve', help='the live pipeline server that the website Model pipeline page drives (keeps the model loaded)')
    sv.add_argument('--host', default='127.0.0.1')
    sv.add_argument('--port', type=int, default=8765)
    sv.add_argument('--env', default='.env')
    sv.add_argument('--no-warm', action='store_true', help='do not load Chronos-2 at start (the first model run then waits for it)')
    args = parser.parse_args(argv)
    if args.command == 'serve':
        from .server import serve
        serve(args.host, args.port, args.env, warm=not args.no_warm)
        return 0

    settings = Settings.load(args.env)
    if not settings.db_password:
        print('No database password: run from the repository root where .env is, or set FT_DB_PASSWORD.', file=sys.stderr)
        return 2
    if args.command == 'collect-feed':
        from .collect_feed import FeedError, collect_once
        llm = extractor = None
        if args.llm:
            from .llm import GeminiClient
            llm = GeminiClient(settings)
            extractor = llm.extractor()
        try:
            result, vocab = collect_once(settings, args.incident, args.dataset, llm=llm, extractor=extractor, with_model=args.model)
        except FeedError as error:
            print(f'Feed collection {error.outcome}: {error}', file=sys.stderr)
            return 1
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        stamp = utcnow().strftime('%Y%m%dT%H%M%SZ')
        names = {k: e.name for k, e in vocab.entities.items()}
        (out / f'run-{stamp}.json').write_text(json.dumps(to_json(result), indent=1, default=str), encoding='utf-8')
        from .trace import build_trace, write_trace
        trace = build_trace(result, settings, names, result.llm_log, result.durations, recorded_label=f'Feed {args.dataset}')
        write_trace(trace, out, stamp)
        c = counts(result)
        print(f'WROTE {c["items"]} item(s), {c["claims_accepted"]} claims; trace: {out / f"run-{stamp}.trace.json"}')
        return 0
    received = datetime.fromisoformat(args.received_at.replace('Z', '+00:00')) if args.received_at else None
    if received and received.tzinfo is None:
        received = received.replace(tzinfo=timezone.utc)
    hints = {k: v for k, v in (('entity', args.entity), ('variable', args.variable)) if v}
    files = collect(args.paths)
    if not files:
        print('No input files found.', file=sys.stderr)
        return 2

    llm = extractor = None
    if args.llm:
        from .llm import GeminiClient
        llm = GeminiClient(settings, use_cache=not args.fresh)
        extractor = llm.extractor()
    at = datetime.fromisoformat(args.model_at.replace('Z', '+00:00')) if args.model_at else None
    if at and at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    model_options = {'include_pending': args.model_pending, 'provider_kind': args.model_provider, 'cutoff': at, 'preview_run': not args.no_preview}
    items = items_from_paths(files, args.source, received, hints)
    result, vocab = run(settings, args.incident, items, commit=args.commit, extractor=extractor, llm=llm, with_model=args.model, model_options=model_options)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    stamp = utcnow().strftime('%Y%m%dT%H%M%SZ')
    names = {k: e.name for k, e in vocab.entities.items()}
    (out / f'run-{stamp}.md').write_text(to_markdown(result, names), encoding='utf-8')
    (out / f'run-{stamp}.json').write_text(json.dumps(to_json(result), indent=1, default=str), encoding='utf-8')

    from .trace import build_trace, publish_trace, write_trace
    trace = build_trace(result, settings, names, result.llm_log, result.durations, recorded_label=args.label)
    write_trace(trace, out, stamp)
    if args.pdf:
        from .report_pdf import write_pdf
        write_pdf(result, names, trace, out / f'run-{stamp}.pdf')
    if args.publish:
        published = publish_trace(trace, Path(args.publish), stamp, args.label or result.incident_name, (out / f'run-{stamp}.pdf') if args.pdf else None)
        print(f'published for the website: {published}')
    c = counts(result)
    print(f'{"WROTE" if result.committed else "DRY RUN"}  {c["items"]} item(s): {c["claims_accepted"]} claim(s) accepted, '
          f'{c["claims_unverified"]} unverified, {c["rejected"]} could not be used, {c["llm_calls"]} LLM call(s)')
    for o in result.outcomes:
        print(f'  {o.item.name:34} {o.decision.kind:16} {int(o.decision.confidence * 100):3}%  read {len(o.observations):3}  could not use {len(o.rejections):2}')
    print(f'report: {out / f"run-{stamp}.md"}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
