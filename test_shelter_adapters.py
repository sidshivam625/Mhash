"""No training, torch, provider downloads, synthetic world generation or replay runs."""
import copy
from dataclasses import replace
import json
from pathlib import Path
import tempfile
import unittest

from shelter.adapters import (Context, ManualShelterReportAdapter, SyntheticShelterAdapter,
    NYCRHYAdapter, ChicagoShelterCensusAdapter, FEMAShelterSnapshotAdapter)
from shelter.assessment import assess
from shelter.comparisons import compare
from shelter.contracts import Claim, Entity, Report, TimeScope
from shelter.evidence import Journal, active_reports, latest_exact_claims
from shelter.io import load_bundle, read_input, write_bundle
from shelter.projection import calendar_series, causal_snapshot


T='2026-10-15T10:00:00Z'
RECEIPT='2026-10-15T10:01:00Z'
CUTOFF='2026-10-15T10:05:00Z'
POLICY={'vacancies':900,'accepting_arrivals':900,'eligibility':900,'status':900,
        'capacity':900,'occupancy':900,'reserved':900}


def c(prop,value,unit='persons',**overrides):
    fields=dict(property=prop,value=value,unit=unit,audience='general',service='overnight',capacity_kind='operational')
    fields.update(overrides)
    return fields


def payload(report_id='r1',value=20):
    return dict(schema_version=1,report_id=report_id,
        entity=dict(namespace='sim_shelter',entity_id='A',kind='facility'),
        observed=dict(precision='exact',start=T),
        claims=[c('vacancies',value),c('accepting_arrivals',True,'boolean'),c('eligibility',True,'boolean')])


class AdapterChecks(unittest.TestCase):
    def setUp(self):
        base=Path('data/shelter-test-temp');base.mkdir(parents=True,exist_ok=True)
        self.temp=tempfile.TemporaryDirectory(dir=base)
        self.root=Path(self.temp.name)
        self.counter=0

    def tearDown(self):self.temp.cleanup()

    def parse(self,value,adapter=None,source='operator',received=RECEIPT,verified=None):
        self.counter+=1
        path=self.root/f'input-{self.counter}.json'
        path.write_text(json.dumps(value),encoding='utf-8')
        return (adapter or ManualShelterReportAdapter()).parse(path,
            Context(received,'episode',source,verified_origin_id=verified))

    def report(self,value=None,**kwargs):
        result=self.parse(value or payload(),**kwargs)
        self.assertEqual(result.quarantine,[])
        return result.reports[0]

    def assessment(self,reports,**kwargs):
        fields=dict(cutoff=CUTOFF,entity=('sim_shelter','A','facility'),episode_id='episode',
                    audience='general',service='overnight',party_size=4,max_age_seconds=POLICY)
        fields.update(kwargs)
        return assess(reports,**fields)

    def test_manual_preserves_zero_missing_and_false_and_no_probabilities(self):
        r=self.report(payload(value=0))
        self.assertEqual(r.claims[0].value,0)
        answer=self.assessment([r])
        self.assertEqual(answer['current_applicability_status'],'unavailable_as_reported_under_policy')
        self.assertIsNone(answer['current_validity_probability'])
        self.assertIsNone(answer['remaining_validity_curve'])
        missing=self.report(payload('missing',None))
        self.assertEqual(self.assessment([missing])['current_applicability_status'],'needs_reconfirmation')

    def test_synthetic_oracle_fields_and_fake_origin_flags_are_rejected(self):
        for key in ('truth','label','true_reliability','origin_verified','source_id','received_at'):
            row=payload();row[key]=True
            result=self.parse(row,SyntheticShelterAdapter())
            self.assertEqual(len(result.quarantine),1)
        r=self.report(adapter=SyntheticShelterAdapter())
        self.assertTrue(r.synthetic)
        self.assertEqual(r.origin_basis,'unknown')

    def test_atomic_row_quarantine_and_conflicting_explicit_version(self):
        valid=payload();bad=payload('bad');bad['claims'].append(c('occupancy',-1))
        result=self.parse([valid,bad])
        self.assertEqual(len(result.reports),1);self.assertEqual(len(result.quarantine),1)
        a=payload();b=payload(value=0);a['version_id']=b['version_id']='v1'
        result=self.parse([a,b])
        self.assertEqual(result.reports,[]);self.assertEqual(len(result.quarantine),2)

    def test_replication_and_receipt_do_not_refresh_observation_or_identity(self):
        a=self.report();b=self.report(received='2026-10-15T10:10:00Z')
        self.assertEqual(a.record_id,b.record_id)
        self.assertEqual(a.observed,b.observed)
        journal=Journal(self.root/'journal.sqlite')
        try:
            self.assertEqual(journal.ingest([a])['new_reports'],1)
            self.assertEqual(journal.ingest([b])['duplicate_reports'],1)
            rows=journal.reports(entity=a.entity.key,episode_id='episode',cutoff=CUTOFF)
            self.assertEqual(rows[0].received_at,a.received_at)
            self.assertEqual(journal.db.execute('SELECT count(*) FROM shelter_receipts').fetchone()[0],2)
            self.assertEqual(self.assessment(rows)['evidence'][0]['age_seconds'],300)
        finally:journal.close()

    def test_future_received_and_future_observation_never_enter_features(self):
        now=self.report()
        later=self.report(payload('later',999),received='2026-10-15T11:00:00Z')
        common=dict(cutoff=CUTOFF,entity=now.entity.key,episode_id='episode',audience='general',service='overnight')
        self.assertEqual(causal_snapshot([now],**common),causal_snapshot([now,later],**common))
        future=payload();future['observed']['start']='2026-10-15T12:00:00Z'
        self.assertEqual(len(self.parse(future).quarantine),1)
        self.assertEqual(len(self.parse(dict(payload(),observed={'precision':'exact','start':'2026-10-15T10:00:00'})).quarantine),1)

    def test_nyc_real_sample_preserves_daily_aggregate_and_decimal_fraction(self):
        row=dict(date='2019-07-01T00:00:00.000',program_type='Crisis Shelters',vacancies_per_day='45',beds_per_day='246',vacant_per_day='0.18')
        r=self.report(row,adapter=NYCRHYAdapter())
        self.assertEqual(r.entity.kind,'program_aggregate')
        self.assertEqual(r.observed,TimeScope('day','2019-07-01'))
        self.assertEqual(r.claims[0].unit,'beds')
        self.assertEqual(calendar_series([r])[0]['date'],'2019-07-01')
        self.assertEqual(causal_snapshot([r],cutoff=CUTOFF,entity=r.entity.key,
            episode_id='episode',audience=r.claims[0].audience,service='program_aggregate')['feature_events'],[])
        row['vacant_per_day']='18'
        self.assertEqual(len(self.parse(row,NYCRHYAdapter()).quarantine),1)
        row['vacant_per_day']='0.18';row['vacancies_per_day']='300'
        self.assertEqual(len(self.parse(row,NYCRHYAdapter()).quarantine),1)

    def test_chicago_has_no_invented_capacity_or_zero_on_absence(self):
        row=dict(emergency_temporary_shelter='AIC',date='2024-05-13T00:00:00.000',total_staying_in_shelter='951',record_id='AIC_2024-05-13')
        r=self.report(row,adapter=ChicagoShelterCensusAdapter())
        self.assertEqual([c.property for c in r.claims],['occupancy'])
        self.assertEqual(r.claims[0].value,951)
        row['total_staying_in_shelter']=''
        self.assertEqual(len(self.parse(row,ChicagoShelterCensusAdapter()).quarantine),1)

    def test_fema_export_does_not_map_opening_time_or_design_capacity_to_vacancies(self):
        row=dict(features=[dict(attributes=dict(shelter_id=123,shelter_name='Fixture',
            total_population=150,evacuation_capacity=100,post_impact_capacity=200,
            shelter_status_code='O',shelter_open_date=1234567890000))])
        r=self.report(row,adapter=FEMAShelterSnapshotAdapter())
        self.assertEqual(r.observed.precision,'unknown')
        self.assertNotIn('vacancies',[c.property for c in r.claims])
        self.assertEqual(next(c.value for c in r.claims if c.property=='occupancy'),150)
        self.assertEqual(next(c.value for c in r.claims if c.property=='status'),'unknown')
        mapped=self.report(row,adapter=FEMAShelterSnapshotAdapter(status_map={'O':'open'}))
        self.assertEqual(next(c.value for c in mapped.claims if c.property=='status'),'open')
        self.assertNotIn('accepting_arrivals',[c.property for c in mapped.claims])
        with self.assertRaises(ValueError):FEMAShelterSnapshotAdapter(as_of_field='shelter_open_date')

    def test_different_time_and_audience_are_not_conflicts(self):
        a=self.report()
        b=replace(self.report(payload('b',0)),observed=TimeScope('exact','2026-10-15T10:00:30Z'))
        self.assertEqual(compare((a,0,a.claims[0]),(b,0,b.claims[0]))['classification'],'temporal_scope_mismatch')
        other=replace(b.claims[0],audience='wheelchair')
        self.assertEqual(compare((a,0,a.claims[0]),(a,0,other))['classification'],'not_comparable')

    def test_same_time_conflict_and_copy_dependence_are_not_truth_labels(self):
        a=self.report(verified='upstream')
        b=self.report(payload('b',20),source='portal',verified='upstream')
        self.assertEqual(compare((a,0,a.claims[0]),(b,0,b.claims[0]))['classification'],'dependent_evidence')
        corrupted=replace(b.claims[0],value=0)
        compared=compare((a,0,a.claims[0]),(b,0,corrupted))
        self.assertEqual(compared['classification'],'disagreement')
        self.assertEqual(compared['origin_relation'],'same_verified_upstream')
        independent=self.report(payload('other',0),source='other')
        out=self.assessment([a,independent])
        self.assertEqual(out['current_applicability_status'],'contested')
        self.assertTrue(all(not x['truth_adjudicated'] for x in out['comparisons']))

    def test_open_and_full_compatible_closed_and_accepting_conflict(self):
        a=self.report();b=self.report(payload('b'),source='other')
        def pair(x,y):return compare((a,0,Claim('status',x,'state',audience='general',service='overnight')),
                                    (b,0,Claim('status',y,'state',audience='general',service='overnight')))
        self.assertEqual(pair('open','full')['classification'],'compatible_different_properties')
        self.assertEqual(pair('open','closed')['classification'],'disagreement')

    def test_missing_reservations_do_not_become_zero_and_overcrowding_preserved(self):
        row=payload();row['claims']=[c('capacity',100),c('occupancy',120),c('accepting_arrivals',True,'boolean')]
        r=self.report(row)
        self.assertEqual(r.claims[1].value,120)
        self.assertEqual(self.assessment([r])['current_applicability_status'],'needs_reconfirmation')
        row['claims'].append(c('reserved',0))
        out=self.assessment([self.report(row)])
        self.assertEqual(out['current_applicability_status'],'unavailable_as_reported_under_policy')
        self.assertEqual(out['reporting_support'][0]['derived_places'],0)

    def test_eligibility_and_age_policy_prevent_unqualified_available(self):
        r=self.report()
        self.assertEqual(self.assessment([r],max_age_seconds={})['current_applicability_status'],'needs_reconfirmation')
        self.assertEqual(self.assessment([r],cutoff='2026-10-15T11:00:00Z')['current_applicability_status'],'needs_reconfirmation')
        row=payload();row['claims'][-1]['value']=False
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'unavailable_as_reported_under_policy')

    def test_lifecycle_receipt_cutoff_entity_and_forward_target(self):
        a=self.report()
        row=payload('correction',0);row['links']=[dict(relation='corrects',source_id='operator',report_id='r1')]
        b=self.report(row,received='2026-10-15T10:10:00Z')
        self.assertEqual(len(active_reports([a,b],CUTOFF)[0]),1)
        remaining,_=active_reports([a,b],'2026-10-15T10:11:00Z')
        self.assertEqual([r.record_id for r in remaining],[b.record_id])
        other=replace(b,entity=Entity('sim_shelter','B','facility'))
        remaining,reasons=active_reports([a,other],'2026-10-15T10:11:00Z')
        self.assertEqual(len(remaining),2);self.assertIn('LIFECYCLE_ENTITY_SCOPE_MISMATCH',reasons)

    def test_late_older_observation_does_not_replace_newer_state(self):
        a=self.report()
        newer=replace(self.report(payload('new',0)),observed=TimeScope('exact','2026-10-15T10:01:00Z'))
        old=replace(self.report(payload('old',999),received='2026-10-15T10:04:00Z'),observed=TimeScope('exact','2026-10-15T09:00:00Z'))
        values=latest_exact_claims([a,newer,old],CUTOFF)
        self.assertEqual(next(c.value for _,_,c in values if c.property=='vacancies'),0)

    def test_bundle_tampering_and_clock_identity_conflicts(self):
        row=payload();result=self.parse(row)
        destination=self.root/'bundle'
        write_bundle(result,destination,input_path=self.root/'input-1.json',context={'received_at':RECEIPT})
        reports,_=load_bundle(destination)
        self.assertEqual(reports[0].record_id,result.reports[0].record_id)
        with (destination/'reports.jsonl').open('a') as f:f.write('{}\n')
        with self.assertRaisesRegex(ValueError,'integrity'):load_bundle(destination)
        a=self.report(dict(payload(),version_id='v1'))
        b=self.report(dict(payload(value=999),version_id='v1'))
        journal=Journal(self.root/'collision.sqlite')
        try:
            with self.assertRaises(ValueError):journal.ingest([a,b])
            self.assertEqual(journal.db.execute('SELECT count(*) FROM shelter_reports').fetchone()[0],0)
        finally:journal.close()

    def test_unknown_time_mixed_modes_and_daily_versions_not_silently_resolved(self):
        r=self.report();synthetic=self.report(payload('s'),adapter=SyntheticShelterAdapter())
        self.assertEqual(self.assessment([r,synthetic])['current_applicability_status'],'insufficient_evidence')
        with self.assertRaises(ValueError):causal_snapshot([r,synthetic],cutoff=CUTOFF,
            entity=r.entity.key,episode_id='episode',audience='general',service='overnight')
        unknown=replace(r,observed=TimeScope('unknown'))
        self.assertEqual(self.assessment([unknown])['current_applicability_status'],'insufficient_evidence')
        day=replace(r,observed=TimeScope('day','2026-10-15'))
        with self.assertRaises(ValueError):calendar_series([day,replace(day,version_id='different')])

    def test_malformed_numbers_and_duplicate_json_keys_rejected(self):
        for value in (-1,True,3.5,float('inf')):
            with self.assertRaises(ValueError):Claim('vacancies',value,'persons')
        p=self.root/'duplicate.json';p.write_text('{"features":[],"features":[]}')
        with self.assertRaisesRegex(ValueError,'Duplicate'):read_input(p)

    def test_supplied_clock_and_fictional_provider_fixture_are_explicit(self):
        r=self.report()
        self.assertEqual(r.receipt_basis,'provided_receipt')
        self.counter+=1
        path=self.root/f'fictional-{self.counter}.json';path.write_text(json.dumps(payload()))
        result=ManualShelterReportAdapter().parse(path,Context(RECEIPT,'episode','operator',
            receipt_basis='simulated_receipt',synthetic_input=True))
        self.assertTrue(result.reports[0].synthetic)
        self.assertEqual(result.reports[0].receipt_basis,'simulated_receipt')

    def test_cli_writes_loadable_bundle_and_never_enters_training(self):
        from shelter.cli import main
        path=self.root/'cli-input.json';path.write_text(json.dumps(payload()))
        dest=self.root/'cli-bundle'
        result=main(['adapt','synthetic',str(path),'--source','operator','--episode','episode',
            '--received-at',RECEIPT,'--receipt-basis','simulated_receipt','--out',str(dest)])
        self.assertEqual(result,0)
        self.assertEqual(len(load_bundle(dest)[0]),1)
        journal=self.root/'cli.sqlite'
        main(['ingest','--bundle',str(dest),'--journal',str(journal)])
        policy=self.root/'policy.json';policy.write_text(json.dumps(POLICY))
        output=self.root/'assessment.json'
        main(['assess','--journal',str(journal),'--namespace','sim_shelter','--entity','A',
            '--episode','episode','--cutoff',CUTOFF,'--audience','general','--service','overnight',
            '--party-size','4','--policy',str(policy),'--out',str(output)])
        answer=json.loads(output.read_text())
        self.assertEqual(answer['current_applicability_status'],'available_as_reported_under_policy')
        self.assertEqual(answer['forecast']['status'],'not_trained_for_shelter')

    def test_expiry_withdrawal_does_not_mean_shelter_closed(self):
        expired=self.report(dict(payload(),expires_at='2026-10-15T10:04:00Z'))
        answer=self.assessment([expired])
        self.assertEqual(answer['current_applicability_status'],'insufficient_evidence')
        self.assertIn('PUBLISHER_VALIDITY_EXPIRED_NOT_PHYSICAL_ALL_CLEAR',answer['reason_codes'])
        withdrawal=dict(payload('withdrawal'),claims=[],links=[dict(relation='withdraws',source_id='operator',report_id='r1')])
        withdrawn=self.report(withdrawal)
        self.assertEqual(self.assessment([self.report(),withdrawn])['current_applicability_status'],'insufficient_evidence')

    def test_numeric_bounds_cannot_be_inverted_into_availability(self):
        row=payload(value=20);row['claims'][0]['operator']='le'
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'needs_reconfirmation')
        row=payload(value=2);row['claims'][0]['operator']='ge'
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'needs_reconfirmation')
        row['claims'][0]['operator']='le'
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'unavailable_as_reported_under_policy')

    def test_units_and_capacity_concepts_do_not_become_person_places(self):
        row=payload();row['claims'][0]['unit']='beds'
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'needs_reconfirmation')
        row=payload();row['claims'][0]['capacity_kind']='design_evacuation'
        self.assertEqual(self.assessment([self.report(row)])['current_applicability_status'],'needs_reconfirmation')

    def test_no_cross_report_capacity_occupancy_reservation_arithmetic(self):
        a=payload('capacity');a['claims']=[c('capacity',100),c('accepting_arrivals',True,'boolean')]
        b=payload('occupancy');b['claims']=[c('occupancy',20),c('reserved',0)]
        answer=self.assessment([self.report(a),self.report(b,source='other')])
        self.assertEqual(answer['current_applicability_status'],'needs_reconfirmation')
        self.assertEqual(answer['reporting_support'],[])

    def test_same_report_explicit_revision_and_no_download_order_winner(self):
        a=self.report(dict(payload(),version_id='v1'))
        row=dict(payload(value=0),version_id='v2')
        b=self.report(row,received='2026-10-15T10:04:00Z')
        self.assertEqual(self.assessment([a,b])['current_applicability_status'],'contested')
        row['links']=[dict(relation='corrects',source_id='operator',report_id='r1',version_id='v1')]
        corrected=self.report(row,received='2026-10-15T10:04:00Z')
        self.assertEqual(self.assessment([a,corrected])['current_applicability_status'],'unavailable_as_reported_under_policy')

    def test_receipt_cannot_be_backdated_on_duplicate_import(self):
        a=self.report(received='2026-10-15T10:04:00Z')
        earlier=self.report(received=RECEIPT)
        journal=Journal(self.root/'clock.sqlite')
        try:
            journal.ingest([a])
            with self.assertRaisesRegex(ValueError,'backdate'):journal.ingest([earlier])
            retained=journal.reports(entity=a.entity.key,episode_id='episode',cutoff=CUTOFF)
            self.assertEqual(retained[0].received_at,a.received_at)
        finally:journal.close()


if __name__=='__main__':unittest.main()
