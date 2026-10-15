"""Scoped disagreements are not truth adjudication or calibrated source scores."""
import math

from .contracts import instant


def compare(left,right,*,tolerance=0):
    if isinstance(tolerance,bool) or not isinstance(tolerance,(float,int)) or not math.isfinite(tolerance) or tolerance<0:
        raise ValueError('Explicit nonnegative count tolerance required')
    a,ai,x=left;b,bi,y=right
    result={'left_claim_id':f'{a.record_id}:{ai}','right_claim_id':f'{b.record_id}:{bi}',
            'classification':'not_comparable','reason':'','truth_adjudicated':False,
            'origin_relation':'same_verified_upstream' if a.origin_basis==b.origin_basis=='collector_verified'
                and a.origin_id==b.origin_id else 'independence_not_established'}
    def end(kind,reason):
        # Dependency and disagreement are separate. A corrupted/mistranscribed
        # copy must not hide a numerical conflict merely because origins match.
        if kind=='consistent' and result['origin_relation']=='same_verified_upstream':
            kind,reason='dependent_evidence','compatible_statements_share_verified_origin'
        return dict(result,classification=kind,reason=reason)
    if a.entity.key!=b.entity.key or a.episode_id!=b.episode_id:return end('not_comparable','different_entity_or_episode')
    if x.assertion_kind!='observation' or y.assertion_kind!='observation':return end('not_comparable','non_observation_assertion')
    if a.observed.precision=='unknown' or b.observed.precision=='unknown':return end('unresolved','observation_time_unknown')
    if a.observed!=b.observed:return end('temporal_scope_mismatch','different_as_of_time_or_precision')
    if x.audience!=y.audience or x.service!=y.service:return end('not_comparable','different_audience_or_service')
    if 'unknown' in (x.audience,x.service):return end('unresolved','audience_or_service_not_established')
    if x.value is None or y.value is None:return end('unresolved','missing_is_not_zero')
    if x.property!=y.property:
        pair={x.property:x.value,y.property:y.value}
        if set(pair)=={'status','accepting_arrivals'} and pair['status']=='closed' and pair['accepting_arrivals'] is True:
            return end('disagreement','closed_and_accepting_same_scope_time')
        return end('not_comparable','different_properties')
    if x.scope!=y.scope:return end('not_comparable','different_capacity_definition_or_unit')
    if x.property in ('occupancy','capacity','vacancies','reserved'):
        if x.capacity_kind=='unknown':return end('unresolved','capacity_definition_not_established')
        def bounds(c):
            if c.operator=='ge':return c.value,math.inf
            if c.operator=='le':return 0,c.value
            return max(0,c.value-tolerance),c.value+tolerance
        xl,xh=bounds(x);yl,yh=bounds(y)
        return end('consistent' if max(xl,yl)<=min(xh,yh) else 'disagreement',
                   'compatible_numeric_constraints' if max(xl,yl)<=min(xh,yh) else 'incompatible_numeric_constraints')
    if x.property=='status':
        if 'unknown' in (x.value,y.value):return end('unresolved','status_unknown')
        if x.value==y.value:return end('consistent','same_reported_status')
        if {x.value,y.value}=={'open','closed'}:return end('disagreement','open_versus_closed_same_scope_time')
        return end('compatible_different_properties','status_terms_not_mutually_exclusive')
    return end('consistent' if x.value==y.value else 'disagreement','same_scoped_property')
