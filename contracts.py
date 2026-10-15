"""Canonical shelter statements; source semantics and clock precision stay explicit."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date, datetime, timezone
import hashlib
import json
import math
import re


def identity(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),
                                    allow_nan=False,ensure_ascii=False).encode()).hexdigest()


def instant(value):
    if not isinstance(value,str) or len(value)>64:
        raise ValueError('Timestamp must be an ISO string with an explicit UTC offset')
    result=datetime.fromisoformat(value.replace('Z','+00:00'))
    if result.tzinfo is None or result.utcoffset() is None:
        raise ValueError('Timestamp requires an explicit UTC offset')
    return result.astimezone(timezone.utc)


def utc(value):
    return instant(value).isoformat()


def text(value,name,limit=256):
    if not isinstance(value,str) or not value.strip() or len(value)>limit or '\x00' in value:
        raise ValueError(f'Invalid {name}')
    return value.strip()


@dataclass(frozen=True)
class TimeScope:
    precision: str
    start: str | None = None
    end: str | None = None
    timezone_name: str | None = None

    def __post_init__(self):
        if self.precision=='unknown':
            if any(x is not None for x in (self.start,self.end,self.timezone_name)):
                raise ValueError('Unknown time cannot contain guessed timestamps')
        elif self.precision=='day':
            if not isinstance(self.start,str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',self.start):
                raise ValueError('Day precision requires YYYY-MM-DD')
            date.fromisoformat(self.start)
            if self.end is not None:raise ValueError('Day end is not an inferred UTC instant')
            if self.timezone_name is not None:text(self.timezone_name,'timezone_name',80)
        elif self.precision in ('exact','interval'):
            object.__setattr__(self,'start',utc(self.start))
            if self.precision=='interval':
                object.__setattr__(self,'end',utc(self.end))
                if instant(self.end)<=instant(self.start):raise ValueError('Invalid time interval')
            elif self.end is not None:raise ValueError('Exact time has no interval end')
            if self.timezone_name is not None:
                raise ValueError('Exact/interval times already carry explicit offsets')
        else:raise ValueError('Unsupported time precision')

    @classmethod
    def from_dict(cls,value):
        if not isinstance(value,dict):raise ValueError('observed must be an object')
        if set(value)-{'precision','start','end','timezone_name'}:raise ValueError('Unknown time fields')
        return cls(**value)

    def ended_by(self,cutoff):
        # Date-only/unknown evidence stays in native calendar exports; do not
        # invent a precise information-state window for a live query.
        return self.precision in ('exact','interval') and instant(self.end or self.start)<=instant(cutoff)


@dataclass(frozen=True)
class Entity:
    namespace: str
    entity_id: str
    kind: str
    display_name: str | None = None

    def __post_init__(self):
        for name in ('namespace','entity_id'):object.__setattr__(self,name,text(getattr(self,name),name))
        if self.kind not in ('facility','program_aggregate','area_aggregate'):raise ValueError('Invalid entity kind')
        if self.display_name is not None:text(self.display_name,'display_name')

    @property
    def key(self):return (self.namespace,self.entity_id,self.kind)


PROPERTIES={'occupancy','capacity','vacancies','reserved','vacancy_fraction',
            'accepting_arrivals','status','eligibility'}
CAPACITY_KINDS={'unknown','operational','design_evacuation','design_post_impact','reported_beds'}
STATUSES={'open','closed','full','preparing','closing','restricted','unknown'}
COUNT_UNITS={'persons','beds','households','families'}


@dataclass(frozen=True)
class Claim:
    property: str
    value: int | float | str | bool | None
    unit: str
    audience: str = 'unknown'
    service: str = 'unknown'
    capacity_kind: str = 'unknown'
    operator: str = 'eq'
    assertion_kind: str = 'observation'

    def __post_init__(self):
        if self.property not in PROPERTIES:raise ValueError('Unsupported shelter property')
        if self.capacity_kind not in CAPACITY_KINDS:raise ValueError('Unsupported capacity definition')
        for field in ('audience','service'):object.__setattr__(self,field,text(getattr(self,field),field))
        if self.operator not in ('eq','ge','le'):raise ValueError('Unsupported claim operator')
        if self.assertion_kind not in ('observation','forecast','instruction'):raise ValueError('Invalid assertion kind')
        if self.property in ('occupancy','capacity','vacancies','reserved'):
            if self.unit not in COUNT_UNITS:raise ValueError('Counts require explicit compatible units')
            if self.value is not None and (type(self.value) is not int or not 0<=self.value<=10**9):
                raise ValueError('Counts must be nonnegative integer quantities, not booleans')
        elif self.property=='vacancy_fraction':
            if self.unit!='fraction':raise ValueError('Vacancy fraction unit must be fraction')
            if self.value is not None and (isinstance(self.value,bool) or not isinstance(self.value,(float,int))
                    or not math.isfinite(self.value) or not 0<=self.value<=1):
                raise ValueError('Invalid fractional vacancy')
        elif self.property in ('accepting_arrivals','eligibility'):
            if self.unit!='boolean' or (self.value is not None and type(self.value) is not bool):
                raise ValueError('Boolean property requires true, false or null')
        elif self.unit!='state' or (self.value is not None and self.value not in STATUSES):
            raise ValueError('Unknown status vocabulary; use an explicit provider code map')
        if self.property not in ('occupancy','capacity','vacancies','reserved') and self.operator!='eq':
            raise ValueError('Only count claims support numeric inequality operators')

    @property
    def scope(self):return (self.audience,self.service,self.capacity_kind,self.unit)


@dataclass(frozen=True)
class Link:
    relation: str
    source_id: str
    report_id: str
    version_id: str | None = None

    def __post_init__(self):
        if self.relation not in ('supersedes','corrects','withdraws','copies'):raise ValueError('Invalid lifecycle relation')
        text(self.source_id,'link source');text(self.report_id,'link report')
        if self.version_id is not None:text(self.version_id,'link version')


@dataclass(frozen=True)
class Report:
    source_id: str
    episode_id: str
    report_id: str
    version_id: str
    entity: Entity
    observed: TimeScope
    claims: tuple[Claim,...]
    received_at: str
    raw_sha256: str
    raw_row: int
    adapter: str
    published_at: str | None = None
    effective_at: str | None = None
    expires_at: str | None = None
    origin_id: str | None = None
    origin_basis: str = 'unknown'
    links: tuple[Link,...] = ()
    synthetic: bool = False
    warnings: tuple[str,...] = ()
    receipt_basis: str = 'provided_receipt'

    def __post_init__(self):
        for field in ('source_id','episode_id','report_id','version_id','adapter'):
            text(getattr(self,field),field)
        object.__setattr__(self,'received_at',utc(self.received_at))
        for field in ('published_at','effective_at','expires_at'):
            if getattr(self,field) is not None:object.__setattr__(self,field,utc(getattr(self,field)))
        if self.published_at and instant(self.published_at)>instant(self.received_at):
            raise ValueError('Declared publication cannot be after actual receipt')
        if self.effective_at and self.expires_at and instant(self.expires_at)<=instant(self.effective_at):
            raise ValueError('Expiry must follow effective time')
        if (self.observed.precision in ('exact','interval') and
            instant(self.observed.end or self.observed.start)>instant(self.received_at) and
            any(c.assertion_kind=='observation' for c in self.claims)):
            raise ValueError('Observation is from the future relative to receipt')
        if not re.fullmatch(r'[0-9a-f]{64}',self.raw_sha256):raise ValueError('Raw SHA256 required')
        if type(self.raw_row) is not int or self.raw_row<1:raise ValueError('Source row must be positive')
        if type(self.synthetic) is not bool:raise ValueError('synthetic must be boolean')
        if self.receipt_basis not in ('local_receipt','provided_receipt','simulated_receipt'):
            raise ValueError('Explicit receipt basis required')
        if self.origin_basis not in ('unknown','declared','collector_verified'):raise ValueError('Invalid origin basis')
        if (self.origin_id is None)!=(self.origin_basis=='unknown'):raise ValueError('Origin identity/basis mismatch')
        if self.origin_id is not None:text(self.origin_id,'origin')
        if len(self.claims)>32 or len(self.links)>32:raise ValueError('Report exceeds claim/link budget')
        if not self.claims and not any(l.relation=='withdraws' for l in self.links):
            raise ValueError('Report needs claims or an explicit withdrawal')
        keys=[(c.property,c.scope,c.operator,c.assertion_kind) for c in self.claims]
        if len(keys)!=len(set(keys)):raise ValueError('Duplicate property/scope in one report')
        if any(l.relation!='copies' and l.source_id!=self.source_id for l in self.links):
            raise ValueError('A source cannot withdraw or revise another source report')
        if any(l.source_id==self.source_id and l.report_id==self.report_id and
               (l.version_id is None or l.version_id==self.version_id) for l in self.links):
            raise ValueError('Self-referential lifecycle link')

    @property
    def key(self):return (self.source_id,self.episode_id,self.report_id,self.version_id)

    @property
    def semantic(self):
        # A repeated poll/changed row order does not make a new statement.
        value=asdict(self)
        for key in ('received_at','raw_sha256','raw_row','adapter','warnings','receipt_basis'):value.pop(key)
        # Verified origin is ingestion context, not source-claimed content identity.
        value.pop('origin_basis');value.pop('origin_id')
        return value

    @property
    def record_id(self):return identity(self.semantic)

    def to_dict(self):return {**asdict(self),'record_id':self.record_id}

    @classmethod
    def from_dict(cls,value):
        fields=dict(value);record_id=fields.pop('record_id')
        fields['entity']=Entity(**fields['entity'])
        fields['observed']=TimeScope(**fields['observed'])
        fields['claims']=tuple(Claim(**c) for c in fields['claims'])
        fields['links']=tuple(Link(**l) for l in fields['links'])
        fields['warnings']=tuple(fields['warnings'])
        report=cls(**fields)
        if report.record_id!=record_id:raise ValueError('Normalized report content identity mismatch')
        return report


@dataclass
class AdapterResult:
    reports: list[Report]
    quarantine: list[dict]
    raw_sha256: str
    adapter: str

    def summary(self):
        return {'accepted_reports':len(self.reports),'accepted_claims':sum(len(r.claims) for r in self.reports),
                'quarantined_rows':len(self.quarantine),'raw_sha256':self.raw_sha256,
                'adapter':self.adapter,'trained_model':False}
