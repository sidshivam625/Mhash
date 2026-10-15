"""Model-facing evidence projections, deliberately without generated target labels."""
from dataclasses import asdict

from .contracts import instant, utc
from .evidence import active_reports, latest_exact_claims


NUMERIC={'occupancy','capacity','vacancies','reserved','vacancy_fraction'}


def causal_snapshot(reports,*,cutoff,entity,episode_id,audience,service):
    scoped=[r for r in reports if r.entity.key==tuple(entity) and r.episode_id==episode_id]
    active,reasons=active_reports(scoped,cutoff)
    if len({r.synthetic for r in active})>1:raise ValueError('Do not mix real and synthetic model inputs')
    rows=[]
    for r,i,c in latest_exact_claims(active,cutoff):
        if c.audience!=audience or c.service!=service:continue
        rows.append({'claim_id':f'{r.record_id}:{i}','entity':r.entity.key,'source_id':r.source_id,
            'property':c.property,'value':c.value,'value_present':c.value is not None,
            'unit':c.unit,'audience':c.audience,'service':c.service,'capacity_kind':c.capacity_kind,
            'operator':c.operator,'kind':'numeric' if c.property in NUMERIC else 'categorical',
            'age_seconds':(instant(cutoff)-instant(r.observed.end or r.observed.start)).total_seconds(),
            'observed':asdict(r.observed),'first_received_at':r.received_at,
            'receipt_basis':r.receipt_basis,'synthetic':r.synthetic})
    return {'input_cutoff':utc(cutoff),'feature_events':rows,'lifecycle_reasons':reasons,
            'representation':'typed_events_v1_not_a_trained_tensor','target_labels_included':False}


def calendar_series(reports):
    """Native daily reported counts; never manufacture precise 15-minute targets.

    Multiple unresolved source versions remain a blocking error. This is an
    archive dataset export, not a historical availability reconstruction.
    """
    groups={}
    for r in reports:
        if r.observed.precision!='day':continue
        for i,c in enumerate(r.claims):
            if c.property not in NUMERIC or c.operator!='eq' or c.assertion_kind!='observation':continue
            key=(r.entity.key,r.episode_id,r.source_id,r.observed.start,c.property,c.scope)
            old=groups.get(key)
            row={'entity':r.entity.key,'source_id':r.source_id,'episode_id':r.episode_id,
                'date':r.observed.start,'timezone_name':r.observed.timezone_name,
                'property':c.property,'value':c.value,'unit':c.unit,'audience':c.audience,
                'service':c.service,'capacity_kind':c.capacity_kind,'claim_id':f'{r.record_id}:{i}',
                'publication_time':r.published_at,'actual_received_at':r.received_at,
                'receipt_basis':r.receipt_basis,
                'historical_availability_verified':False,'synthetic':r.synthetic}
            if old is not None and old['claim_id']!=row['claim_id']:
                raise ValueError('Unresolved calendar report versions; supply explicit reconciled labels/snapshot')
            groups[key]=row
    return list(groups.values())
