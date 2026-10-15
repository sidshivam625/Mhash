"""Local adapters/journal/assessment exports. Never trains or fetches a provider."""
import argparse
from dataclasses import asdict
from datetime import datetime, timezone
import json
from pathlib import Path

from .adapters import ADAPTERS, Context, FEMAShelterSnapshotAdapter
from .assessment import assess
from .evidence import Journal
from .io import load_bundle, strict_json, write_bundle, write_json
from .projection import calendar_series, causal_snapshot


def main(argv=None):
    parser=argparse.ArgumentParser(prog='shelter')
    sub=parser.add_subparsers(dest='command',required=True)
    adapt=sub.add_parser('adapt',help='Normalize an existing local file into a new immutable bundle')
    adapt.add_argument('adapter',choices=ADAPTERS)
    adapt.add_argument('input',type=Path)
    adapt.add_argument('--source',required=True)
    adapt.add_argument('--episode',required=True)
    adapt.add_argument('--received-at',help='Explicit provided/simulated receipt; requires --receipt-basis')
    adapt.add_argument('--receipt-basis',choices=['provided_receipt','simulated_receipt'])
    adapt.add_argument('--synthetic-input',action='store_true',help='Mark fictional manual/provider fixtures explicitly')
    adapt.add_argument('--mapping',type=Path,help='FEMA JSON mapping with status_map/as_of_field; no inferred codes')
    adapt.add_argument('--out',type=Path,required=True)
    ingest=sub.add_parser('ingest')
    ingest.add_argument('--bundle',type=Path,required=True)
    ingest.add_argument('--journal',type=Path,required=True)
    calendar=sub.add_parser('calendar',help='Native daily series; not 15-minute synthetic labels')
    calendar.add_argument('--bundle',type=Path,required=True)
    calendar.add_argument('--out',type=Path,required=True)
    for command in ('assess','features'):
        item=sub.add_parser(command)
        item.add_argument('--journal',type=Path,required=True)
        item.add_argument('--namespace',required=True)
        item.add_argument('--entity',required=True)
        item.add_argument('--entity-kind',choices=['facility','program_aggregate','area_aggregate'],default='facility')
        item.add_argument('--episode',required=True)
        item.add_argument('--cutoff',required=True)
        item.add_argument('--audience',required=True)
        item.add_argument('--service',required=True)
        item.add_argument('--out',type=Path,required=True)
        if command=='assess':
            item.add_argument('--party-size',type=int,default=1)
            item.add_argument('--unit',choices=['persons','beds','families','households'],default='persons')
            item.add_argument('--policy',type=Path,required=True,help='JSON property→max age seconds; engineering policy, not calibrated survival')
    args=parser.parse_args(argv)
    if args.command=='adapt':
        if bool(args.received_at)!=bool(args.receipt_basis):
            parser.error('--received-at and --receipt-basis must be supplied together')
        received=args.received_at or datetime.now(timezone.utc).isoformat()
        context=Context(received,args.episode,args.source,receipt_basis=args.receipt_basis or 'local_receipt',synthetic_input=args.synthetic_input)
        adapter=ADAPTERS[args.adapter]()
        if args.mapping:
            if args.adapter!='fema':parser.error('--mapping is only valid for FEMA export')
            mapping=strict_json(args.mapping.read_text(encoding='utf-8'))
            if set(mapping)-{'status_map','as_of_field'}:parser.error('Unknown FEMA mapping options')
            adapter=FEMAShelterSnapshotAdapter(**mapping)
        result=adapter.parse(args.input,context)
        write_bundle(result,args.out,input_path=args.input,context=asdict(context))
        print(json.dumps(result.summary(),indent=2))
        # An all-quarantined artifact is inspectable but not reported as success.
        return 2 if not result.reports else 0
    if args.command in ('ingest','calendar'):
        reports,_=load_bundle(args.bundle)
        if args.command=='calendar':
            write_json(args.out,{'format':'shelter_native_calendar_v1','records':calendar_series(reports),
                'task':'next_reported_daily_count_not_intraday_truth','model_fitted':False})
        else:
            journal=Journal(args.journal)
            try:print(json.dumps(journal.ingest(reports),indent=2))
            finally:journal.close()
        return 0
    entity=(args.namespace,args.entity,args.entity_kind)
    journal=Journal(args.journal)
    try:reports=journal.reports(entity=entity,episode_id=args.episode,cutoff=args.cutoff)
    finally:journal.close()
    common=dict(cutoff=args.cutoff,entity=entity,episode_id=args.episode,audience=args.audience,service=args.service)
    if args.command=='features':result=causal_snapshot(reports,**common)
    else:result=assess(reports,**common,party_size=args.party_size,unit=args.unit,
                      max_age_seconds=strict_json(args.policy.read_text(encoding='utf-8')))
    write_json(args.out,result)
    print(json.dumps({'output':str(args.out.resolve()),'model_fitted':False}))
    return 0


if __name__=='__main__':raise SystemExit(main())
