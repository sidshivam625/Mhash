"""Explain current reporting support without inventing factual probabilities."""
from dataclasses import asdict
from itertools import combinations

from .comparisons import compare
from .contracts import identity, instant, utc
from .evidence import active_reports, latest_exact_claims


def assess(reports,*,cutoff,entity,episode_id,audience,service,party_size=1,unit='persons',
           max_age_seconds=None,count_tolerance=0):
    if type(party_size) is not int or party_size<1:raise ValueError('party_size must be a positive integer')
    if unit not in ('persons','beds','families','households'):raise ValueError('Explicit party unit required')
    policy=max_age_seconds or {}
    if any(type(v) is not int or v<0 for v in policy.values()):raise ValueError('Freshness policy ages must be nonnegative integers')
    cutoff=utc(cutoff);entity=tuple(entity)
    if len(entity)!=3:raise ValueError('Entity needs namespace, entity_id and kind')
    scoped=[r for r in reports if r.entity.key==entity and r.episode_id==episode_id]
    active,lifecycle_reasons=active_reports(scoped,cutoff)
    latest=latest_exact_claims(active,cutoff)
    reasons=list(lifecycle_reasons)
    evidence=[];fresh=[]
    for r,i,c in latest:
        if c.audience!=audience or c.service!=service:continue
        age=(instant(cutoff)-instant(r.observed.end or r.observed.start)).total_seconds()
        limit=policy.get(c.property)
        good=limit is not None and age<=limit
        evidence.append({'claim_id':f'{r.record_id}:{i}','report_id':r.record_id,'source_id':r.source_id,
            'property':c.property,'value':c.value,'unit':c.unit,'operator':c.operator,
            'receipt_basis':r.receipt_basis,
            'capacity_kind':c.capacity_kind,'observed':asdict(r.observed),'received_at':r.received_at,
            'age_seconds':age,'delivery_delay_seconds':(instant(r.received_at)-instant(r.observed.end or r.observed.start)).total_seconds(),
            'within_configured_age_policy':good,'age_policy_seconds':limit})
        if good:fresh.append((r,i,c))
        else:reasons.append('FRESHNESS_POLICY_UNSET' if limit is None else 'REPORT_REQUIRES_RECONFIRMATION_BY_AGE_POLICY')
    if any(r.observed.precision in ('day','unknown') for r in active):
        reasons.append('DAILY_OR_UNKNOWN_TIME_NOT_A_PRECISE_LIVE_STATE')
    if not active:reasons.append('NO_ACTIVE_RECEIVED_REPORTS')
    if not latest:reasons.append('NO_PRECISE_PAST_OBSERVATIONS')
    if not evidence and latest:reasons.append('REQUESTED_AUDIENCE_OR_SERVICE_NOT_COVERED')
    if entity[2]!='facility':reasons.append('AGGREGATE_ENTITY_NOT_A_FACILITY_ADMISSION_SIGNAL')
    pair_budget=20000
    if len(fresh)*(len(fresh)-1)//2>pair_budget:raise ValueError('Comparison budget exceeded')
    comparisons=[compare(a,b,tolerance=count_tolerance) for a,b in combinations(fresh,2)]
    disagreements=[p for p in comparisons if p['classification']=='disagreement']
    if disagreements:reasons.append('COMPARABLE_REPORTS_DISAGREE')
    modes={r.synthetic for r in active}
    if len(modes)>1:reasons.append('MIXED_REAL_AND_SYNTHETIC_EVIDENCE_BLOCKED')
    # Build within-report conjunctions only. Never combine a capacity at one
    # source/time with occupancy/reservations from unrelated sources/times.
    grouped={}
    for r,i,c in fresh:grouped.setdefault(r.record_id,[]).append(c)
    supports=[]
    for rid,claims in grouped.items():
        status={c.value for c in claims if c.property=='status' and c.value is not None}
        accepting={c.value for c in claims if c.property=='accepting_arrivals' and c.value is not None}
        eligibility={c.value for c in claims if c.property=='eligibility' and c.value is not None}
        if False in eligibility:
            supports.append({'report_id':rid,'reported_suitable':False,'reason':'reported_audience_not_eligible'});continue
        if 'closed' in status or False in accepting:
            supports.append({'report_id':rid,'reported_suitable':False,'reason':'reported_closed_or_not_accepting'});continue
        vacancies=[c for c in claims if c.property=='vacancies' and c.unit==unit and c.capacity_kind=='operational' and c.value is not None]
        for c in vacancies:
            # An exact or upper-bound count can rule out space. A lower bound
            # cannot rule it out. Conversely an upper bound cannot guarantee it.
            if c.operator in ('eq','le') and c.value<party_size:
                supports.append({'report_id':rid,'reported_suitable':False,'reason':'reported_places_below_party_size'})
            elif c.operator in ('eq','ge') and c.value>=party_size and accepting=={True}:
                supports.append({'report_id':rid,'reported_suitable':True,'reason':'reported_usable_places_and_accepting'})
        operational=[c for c in claims if c.capacity_kind=='operational' and c.unit==unit and c.operator=='eq' and c.value is not None]
        by_property={c.property:c for c in operational}
        if not vacancies and all(k in by_property for k in ('capacity','occupancy','reserved')):
            free=max(by_property['capacity'].value-by_property['occupancy'].value-by_property['reserved'].value,0)
            if free<party_size or accepting=={True}:
                supports.append({'report_id':rid,'reported_suitable':free>=party_size,
                    'reason':'same_report_operational_capacity_minus_occupancy_minus_outstanding_reservations',
                    'derived_places':free})
    verdicts={s['reported_suitable'] for s in supports}
    if len(verdicts)>1:reasons.append('CURRENT_APPLICABILITY_EVIDENCE_DIVERGES')
    status='needs_reconfirmation' if evidence else 'insufficient_evidence'
    if len(modes)>1 or entity[2]!='facility':status='insufficient_evidence'
    elif disagreements or len(verdicts)>1:status='contested'
    elif len(verdicts)==1:status='available_as_reported_under_policy' if True in verdicts else 'unavailable_as_reported_under_policy'
    elif evidence:reasons.append('COUNT_ACCEPTANCE_OR_OPERATIONAL_SCOPE_INCOMPLETE')
    if not any(c.property=='eligibility' and c.value is True for _,_,c in fresh):
        reasons.append('AUDIENCE_MATCH_IS_REPORT_SCOPE_NOT_INDEPENDENT_ELIGIBILITY_VERIFICATION')
    origins={r.origin_id for r in active if r.origin_basis=='collector_verified'}
    output={'schema_version':1,'entity':entity,'episode_id':episode_id,'assessment_as_of':cutoff,
        'query':{'audience':audience,'service':service,'party_size':party_size,'unit':unit},
        'current_applicability_status':status,'reason_codes':sorted(set(reasons)),
        'evidence':evidence,'comparisons':comparisons,'reporting_support':supports,
        'verified_origin_count':len(origins),'source_independence_status':'not_established',
        'coverage_status':'partial_or_unverified','synthetic':True if modes=={True} else False if modes=={False} else None,
        'freshness_policy':policy,'forecast':{'status':'not_trained_for_shelter','points':None},
        'current_validity_probability':None,'remaining_validity_curve':None,
        'calibration_status':'not_evaluated','method':'scoped_reporting_rules_v1',
        'limitation':'Reported support under an explicit age policy; no admission guarantee or truth probability.'}
    return {'assessment_id':identity(output),**output}
