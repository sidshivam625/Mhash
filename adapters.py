"""Pure typed adapters. No source retrieval, prediction, NLP or truth inference."""
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re

from .contracts import AdapterResult, Claim, Entity, Link, Report, TimeScope, identity, text, utc
from .io import read_input


@dataclass(frozen=True)
class Context:
    received_at: str
    episode_id: str
    source_id: str
    # Only a trusted caller/registry can verify upstream origin. It is not read
    # from untrusted report JSON, a provider's authority label, or a source name.
    verified_origin_id: str | None = None
    receipt_basis: str = 'provided_receipt'
    synthetic_input: bool = False

    def __post_init__(self):
        object.__setattr__(self,'received_at',utc(self.received_at))
        text(self.episode_id,'episode_id');text(self.source_id,'source_id')
        if self.verified_origin_id is not None:text(self.verified_origin_id,'verified_origin_id')
        if self.receipt_basis not in ('local_receipt','provided_receipt','simulated_receipt'):
            raise ValueError('Invalid receipt basis')
        if type(self.synthetic_input) is not bool:raise ValueError('synthetic_input must be boolean')


def count(value):
    if value is None or value=='':return None
    if isinstance(value,bool) or not isinstance(value,(str,int,float,Decimal)):
        raise ValueError('Invalid count type')
    try:n=Decimal(str(value))
    except InvalidOperation:raise ValueError('Count is not numeric') from None
    if not n.is_finite() or n!=n.to_integral_value() or not 0<=n<=10**9:
        raise ValueError('Count must be finite, nonnegative and integral')
    return int(n)


def fraction(value):
    if value is None or value=='':return None
    if isinstance(value,bool):raise ValueError('Boolean fraction')
    try:n=Decimal(str(value))
    except InvalidOperation:raise ValueError('Invalid fraction') from None
    if not n.is_finite() or not 0<=n<=1:raise ValueError('Expected fraction in [0,1], not percentage')
    return float(n)


def calendar_day(value):
    if not isinstance(value,str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.0+)?)?',value):
        raise ValueError('Expected source calendar date; no timezone inference')
    return TimeScope('day',value[:10])


def fields(row,allowed,required=()):
    if not isinstance(row,dict):raise ValueError('Row must be an object')
    if set(row)-set(allowed):raise ValueError('Unknown schema fields: '+','.join(sorted(set(row)-set(allowed))))
    if set(required)-set(row):raise ValueError('Missing schema fields: '+','.join(sorted(set(required)-set(row))))


def report(context,checksum,ordinal,adapter,*,report_id,entity,observed,claims,
           version_id=None,synthetic=False,links=(),warnings=(),**kwargs):
    claims=tuple(claims)
    if version_id is None:
        version_id=identity({'entity':asdict(entity),'observed':asdict(observed),
            'claims':[asdict(c) for c in claims],'links':[asdict(l) for l in links],
            'synthetic':synthetic,**kwargs})
    return Report(context.source_id,context.episode_id,report_id,version_id,entity,
        observed,claims,context.received_at,checksum,ordinal,adapter,
        origin_id=context.verified_origin_id,
        origin_basis='collector_verified' if context.verified_origin_id else 'unknown',
        links=tuple(links),synthetic=synthetic or context.synthetic_input,warnings=tuple(warnings),receipt_basis=context.receipt_basis,**kwargs)


def _rows(path,adapter,context,parse):
    rows,checksum=read_input(path)
    reports,quarantine=[],[]
    for ordinal,row in enumerate(rows,1):
        try:reports.append(parse(row,checksum,ordinal))
        except (ValueError,TypeError,KeyError,InvalidOperation) as exc:
            quarantine.append({'raw_row':ordinal,'raw_sha256':checksum,
                               'reason':str(exc),'error_type':type(exc).__name__})
    # Same provider key/version with conflicting content must not become an
    # arbitrary winner. Remove all conflicting entries and record their rows.
    grouped={}
    for item in reports:grouped.setdefault(item.key,[]).append(item)
    accepted=[]
    for group in grouped.values():
        if len({r.record_id for r in group})>1:
            quarantine.extend({'raw_row':r.raw_row,'raw_sha256':checksum,
                'reason':'Conflicting content for one report/version identity',
                'error_type':'IdentityConflict'} for r in group)
        else:accepted.append(group[0])
    return AdapterResult(accepted,quarantine,checksum,adapter)


class ManualShelterReportAdapter:
    name='manual_shelter_v1'
    synthetic=False

    def parse(self,path,context):
        if Path(path).suffix.lower()=='.csv':raise ValueError('Manual input uses JSON/JSONL, not flattened ambiguous CSV')
        def parse(row,checksum,ordinal):
            allowed={'schema_version','report_id','version_id','entity','observed','claims',
                     'published_at','effective_at','expires_at','links'}
            fields(row,allowed,{'schema_version','report_id','entity','observed','claims'})
            if type(row['schema_version']) is not int or row['schema_version']!=1:
                raise ValueError('Unsupported manual schema_version')
            fields(row['entity'],{'namespace','entity_id','kind','display_name'},
                   {'namespace','entity_id','kind'})
            entity=Entity(**row['entity'])
            observed=TimeScope.from_dict(row['observed'])
            if not isinstance(row['claims'],list) or len(row['claims'])>32:raise ValueError('claims must be a bounded list')
            claims=[]
            for value in row['claims']:
                fields(value,Claim.__dataclass_fields__,{'property','value','unit','audience','service','capacity_kind'})
                claims.append(Claim(**value))
            raw_links=row.get('links',[])
            if not isinstance(raw_links,list) or len(raw_links)>32:raise ValueError('links must be a bounded list')
            links=[]
            for link in raw_links:
                fields(link,Link.__dataclass_fields__,{'relation','source_id','report_id'})
                links.append(Link(**link))
            return report(context,checksum,ordinal,self.name,report_id=text(row['report_id'],'report_id'),
                version_id=row.get('version_id'),entity=entity,observed=observed,claims=claims,
                synthetic=self.synthetic,links=links,**{k:row[k] for k in
                    ('published_at','effective_at','expires_at') if k in row})
        return _rows(path,self.name,context,parse)


class SyntheticShelterAdapter(ManualShelterReportAdapter):
    # Identical visible schema: oracle truth/labels/rates are rejected as unknown
    # fields rather than passed into the model's evidence stream.
    name='synthetic_shelter_visible_v1'
    synthetic=True


class NYCRHYAdapter:
    name='nyc_rhy_daily_v1'

    def parse(self,path,context):
        def parse(row,checksum,ordinal):
            allowed={'date','program_type','vacancies_per_day','beds_per_day','vacant_per_day'}
            fields(row,allowed,{'date','program_type'})
            program=text(row['program_type'],'program_type')
            day=calendar_day(row['date'])
            vacancies,beds=count(row.get('vacancies_per_day')),count(row.get('beds_per_day'))
            ratio=fraction(row.get('vacant_per_day'))
            if vacancies is not None and beds is not None:
                if vacancies>beds:raise ValueError('Reported vacancies exceed reported beds')
                if ratio is not None and (beds==0 and ratio!=0 or beds>0 and abs(ratio-vacancies/beds)>0.011):
                    raise ValueError('Vacancy fraction inconsistent with counts (0.011 rounding tolerance)')
            if vacancies is None and beds is None and ratio is None:raise ValueError('No usable reported quantities')
            common=dict(audience='program:'+program,service='program_aggregate',capacity_kind='reported_beds')
            claims=[Claim('vacancies',vacancies,'beds',**common),Claim('capacity',beds,'beds',**common),
                    Claim('vacancy_fraction',ratio,'fraction',**common)]
            return report(context,checksum,ordinal,self.name,
                report_id=identity({'program':program,'date':day.start}),
                entity=Entity('nyc_rhy',program,'program_aggregate',program),observed=day,claims=claims,
                warnings=('daily_program_aggregate_not_facility','publication_unknown','reported_counts_not_admission_guarantee'))
        return _rows(path,self.name,context,parse)


class ChicagoShelterCensusAdapter:
    name='chicago_shelter_census_v1'

    def parse(self,path,context):
        def parse(row,checksum,ordinal):
            fields(row,{'emergency_temporary_shelter','date','total_staying_in_shelter','record_id'},
                   {'emergency_temporary_shelter','date','total_staying_in_shelter'})
            name=text(row['emergency_temporary_shelter'],'shelter name')
            day=calendar_day(row['date'])
            value=count(row['total_staying_in_shelter'])
            if value is None:raise ValueError('Occupancy missing; not zero')
            return report(context,checksum,ordinal,self.name,
                report_id=text(row['record_id'],'record_id') if row.get('record_id') else identity({'name':name,'date':day.start}),
                entity=Entity('chicago_census_name',name,'facility',name),observed=day,
                claims=[Claim('occupancy',value,'persons')],
                warnings=('name_key_not_cross_provider_identity','daily_precision','no_capacity_or_accepting_status','publication_unknown'))
        return _rows(path,self.name,context,parse)


class FEMAShelterSnapshotAdapter:
    name='fema_shelter_export_v1'

    def __init__(self,*,status_map=None,as_of_field=None):
        if status_map is not None and not isinstance(status_map,dict):raise ValueError('status_map must be an object')
        self.status_map=status_map or {}
        self.as_of_field=as_of_field
        if as_of_field is not None:text(as_of_field,'as_of_field')
        if as_of_field and as_of_field.lower() in ('shelter_open_date','shelter_closed_date','last_edited_date','editdate'):
            raise ValueError('Open/close/edit times cannot be mapped to population observation time')
        # Validate mapped vocabulary without inferring accepting-arrivals.
        for key,value in self.status_map.items():
            text(key,'provider status code');Claim('status',value,'state')

    def parse(self,path,context):
        # ArcGIS features are a single export artifact. Completeness is not
        # assumed; missing features never create closure/deletion records.
        rows,checksum=read_input(path)
        if len(rows)!=1 or not isinstance(rows[0],dict) or 'features' not in rows[0]:
            raise ValueError('Expected ArcGIS JSON object with features')
        envelope=rows[0]
        if 'error' in envelope:raise ValueError('ArcGIS returned an error')
        if not isinstance(envelope['features'],list) or len(envelope['features'])>50000:
            raise ValueError('Invalid/bounded ArcGIS features')
        reports,quarantine=[],[]
        for ordinal,feature in enumerate(envelope['features'],1):
            try:
                attrs=feature['attributes']
                if not isinstance(attrs,dict):raise ValueError('Missing attributes')
                if len({k.lower() for k in attrs})!=len(attrs):raise ValueError('Case-colliding provider attributes')
                attrs={k.lower():v for k,v in attrs.items()}
                sid_value=count(attrs['shelter_id'])
                if sid_value is None:raise ValueError('Invalid shelter_id')
                sid=str(sid_value)
                observed=TimeScope('unknown')
                warnings=['snapshot_not_historical_series','operational_capacity_unknown','source_time_unverified']
                if self.as_of_field and attrs.get(self.as_of_field.lower()):
                    observed=TimeScope('exact',attrs[self.as_of_field.lower()])
                    warnings.append('as_of_field_explicitly_mapped_by_caller')
                claims=[]
                for prop,field,basis in [('occupancy','total_population','unknown'),
                    ('capacity','evacuation_capacity','design_evacuation'),
                    ('capacity','post_impact_capacity','design_post_impact')]:
                    if field in attrs:
                        claims.append(Claim(prop,count(attrs[field]),'persons',capacity_kind=basis))
                code=str(attrs.get('shelter_status_code',''))
                mapped=self.status_map.get(code,'unknown')
                if code and mapped=='unknown':warnings.append('unmapped_status_code')
                claims.append(Claim('status',mapped,'state'))
                reports.append(report(context,checksum,ordinal,self.name,report_id=sid,
                    entity=Entity('fema_nss',sid,'facility',attrs.get('shelter_name')),
                    observed=observed,claims=claims,warnings=warnings))
            except (ValueError,TypeError,KeyError) as exc:
                quarantine.append({'raw_row':ordinal,'raw_sha256':checksum,'reason':str(exc),'error_type':type(exc).__name__})
        # Avoid treating repeated layers/features as independent report votes.
        grouped={}
        for r in reports:grouped.setdefault(r.key,[]).append(r)
        accepted=[]
        for group in grouped.values():
            if len({r.record_id for r in group})>1:
                quarantine.extend({'raw_row':r.raw_row,'raw_sha256':checksum,'reason':'Conflicting provider version','error_type':'IdentityConflict'} for r in group)
            else:accepted.append(group[0])
        return AdapterResult(accepted,quarantine,checksum,self.name)


ADAPTERS={'manual':ManualShelterReportAdapter,'synthetic':SyntheticShelterAdapter,
          'nyc-rhy':NYCRHYAdapter,'chicago':ChicagoShelterCensusAdapter,'fema':FEMAShelterSnapshotAdapter}
