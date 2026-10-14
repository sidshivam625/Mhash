import copy
import json
import math
import tempfile
import unittest
from unittest.mock import patch
from dataclasses import replace
from pathlib import Path

import torch

from ffpredict.contracts import Observation, save_observations
from ffpredict.experiment import run_experiment
from ffpredict.io import iso, read_json
from ffpredict.model import PredictiveModel
from ffpredict.rolling import RollingSession
from ffpredict.usgs import parse_usgs_iv


def obs(t, value=None, **kwargs):
    fields = dict(entity='station',variable='gage_height',source='USGS_NWIS_IV',
                  observed_at=t,value=10+math.sin(t/60) if value is None else value,
                  unit='m',raw_hash='a'*64,raw_row=t+1)
    fields.update(kwargs)
    return Observation(**fields)


class RollingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Path('data/test-temp').mkdir(parents=True,exist_ok=True)
        cls.temp = tempfile.TemporaryDirectory(dir='data/test-temp')
        cls.root = Path(cls.temp.name)
        cls.run_dir = cls.root/'run'
        evidence = cls.root/'observations.jsonl'
        cls.rows = [obs(t) for t in range(0,1500,10)]
        save_observations(evidence,cls.rows)
        config = dict(window=dict(steps=4,step_seconds=10,horizons=[10,20],
            mode='retrospective_causal',target_tolerance_seconds=0,max_age_seconds=30),
            splits=dict(train=[iso(0),iso(500)],validation=[iso(500),iso(700)],
                        test=[iso(700),iso(1500)]),
            stride_seconds=10,epochs=2,hidden=8,batch_size=32,claim_age_steps=1)
        run_experiment(evidence,config,cls.run_dir)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def session(self,name,**kwargs):
        return RollingSession(self.run_dir,self.root/name,start_at=700,
            seed=[r for r in self.rows if r.observed_at<700],
            mode='retrospective_simulated',**kwargs)

    def test_fifty_cadence_delayed_scoring_duplicate_and_resume(self):
        session=self.session('fifty')
        for t in range(700,1190,10):
            self.assertEqual(session.ingest([obs(t)],received_at=t),[])
        emitted=session.ingest([obs(1190)],received_at=1190)
        self.assertEqual(len(emitted),6)  # three methods, two horizons
        self.assertTrue(all(r['incoming_timestamp_count']==50 for r in emitted))
        self.assertEqual(session.export()['metrics'][0]['scored'],0)
        before=session.db.execute('SELECT payload FROM forecasts ORDER BY id').fetchall()
        session.close()
        session=RollingSession(self.run_dir,self.root/'fifty',mode='retrospective_simulated')
        self.assertEqual(session.ingest([obs(1190)],received_at=1190),[])
        session.ingest([obs(1200)],received_at=1200)
        report=session.export()
        self.assertEqual(report['timestamps_received'],51)
        self.assertEqual(sum(e['scored'] for e in report['metrics']),3)
        self.assertEqual(before,session.db.execute('SELECT payload FROM forecasts ORDER BY id').fetchall())
        self.assertEqual(session.db.execute('SELECT count(*) FROM batches').fetchone()[0],1)
        session.close()

    def test_chunk_restart_and_future_invariance(self):
        a=self.session('whole',every=2)
        b=self.session('chunk',every=2)
        for t in [700,710]:
            a.ingest([obs(t)],received_at=t)
            b.ingest([obs(t)],received_at=t)
        first=json.loads(a.db.execute('SELECT payload FROM forecasts LIMIT 1').fetchone()[0])
        b.close()
        b=RollingSession(self.run_dir,self.root/'chunk',every=2,mode='retrospective_simulated')
        for t in [720,730,740]:
            a.ingest([obs(t)],received_at=t)
            b.ingest([obs(t)],received_at=t)
        def stable(s):
            result=[]
            for (p,) in s.db.execute('SELECT payload FROM forecasts ORDER BY id'):
                p=json.loads(p);p.pop('generated_at');result.append(p)
            return result
        self.assertEqual(stable(a),stable(b))
        self.assertEqual(first,json.loads(a.db.execute('SELECT payload FROM forecasts LIMIT 1').fetchone()[0]))
        # A changed future observation cannot rewrite forecasts already committed.
        a.ingest([obs(750,9999)],received_at=750)
        self.assertEqual(first,json.loads(a.db.execute('SELECT payload FROM forecasts LIMIT 1').fetchone()[0]))
        a.close();b.close()

    def test_late_revision_not_backdated_and_does_not_advance_count(self):
        s=self.session('late',every=1)
        s.ingest([obs(700)],received_at=700)
        revised=obs(700,999,version_at=720)
        self.assertEqual(s.ingest([revised],received_at=720),[])
        s.ingest([obs(730)],received_at=730)
        batches=[json.loads(p) for (p,) in s.db.execute('SELECT payload FROM batches ORDER BY rowid')]
        self.assertNotIn(revised.record_id,batches[0]['input_ids'])
        self.assertIn(revised.record_id,batches[1]['input_ids'])
        self.assertEqual(s._get('count'),2)
        s.close()

    def test_unknown_stream_future_conflict_and_contract_rejected(self):
        s=self.session('reject',every=2)
        for row,receipt in [(obs(700,entity='unknown'),700),(obs(720),710)]:
            with self.assertRaises(ValueError):s.ingest([row],received_at=receipt)
        self.assertEqual(s._get('count'),0)
        s.ingest([obs(700)],received_at=700)
        with self.assertRaisesRegex(ValueError,'Conflicting'):
            s.ingest([obs(700,999)],received_at=710)
        self.assertEqual(s._get('count'),1)
        s.close()
        # Close failed constructors too on Windows, where live connections hold locks.
        with self.assertRaisesRegex(ValueError,'contract changed'):
            RollingSession(self.run_dir,self.root/'reject',every=3,mode='retrospective_simulated')

    def test_missing_measurement_abstains_and_receipt_grid_is_explicit(self):
        s=self.session('missing',every=1)
        row=replace(obs(800),value=None,record_id='')
        output=s.ingest([row],received_at=801)
        self.assertTrue(all(r['status']=='insufficient_evidence' for r in output))
        self.assertTrue(all(r['target_at'] in [iso(810),iso(820)] for r in output))
        s.close()

    def test_long_head_shape_and_gradient(self):
        model=PredictiveModel([0,1],96,hidden=8)
        x=torch.ones(2,2,8,5)
        output=model(x)['forecast']
        self.assertEqual(tuple(output.shape),(2,2,96))
        output.square().mean().backward()
        self.assertTrue(torch.isfinite(model.encoder.weight_ih_l0.grad).all())

    def test_recorded_receipts_cutoff_and_delayed_reference(self):
        s=RollingSession(self.run_dir,self.root/'recorded',every=2,start_at=700)
        s.ingest([obs(700)],received_at=701)
        output=s.ingest([obs(710)],received_at=711)
        self.assertEqual(len(output),6)
        batch=json.loads(s.db.execute('SELECT payload FROM batches').fetchone()[0])
        self.assertIn(obs(700).record_id,batch['input_ids'])
        self.assertNotIn(obs(710).record_id,batch['input_ids'])
        self.assertEqual(batch['input_cutoff'],iso(710))
        self.assertEqual(s._get('contract')['mode'],'recorded_receipts')
        s.ingest([obs(720)],received_at=721)
        self.assertEqual(s.db.execute('SELECT count(*) FROM scores').fetchone()[0],3)
        s.close()

    def test_failed_forecast_rolls_back_packet_and_counter(self):
        s=self.session('transaction',every=1)
        before=s.db.execute('SELECT count(*) FROM observations').fetchone()[0]
        with patch.object(s,'_forecast',side_effect=RuntimeError('injected failure')):
            with self.assertRaisesRegex(RuntimeError,'injected'):
                s.ingest([obs(700)],received_at=700)
        self.assertEqual(s._get('count'),0)
        self.assertEqual(s.db.execute('SELECT count(*) FROM observations').fetchone()[0],before)
        self.assertEqual(len(s.ingest([obs(700)],received_at=700)),6)
        s.close()


class USGSTests(unittest.TestCase):
    def test_units_time_missing_and_conflicting_series(self):
        Path('data/test-temp').mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir='data/test-temp') as directory:
            path=Path(directory)/'input.json'
            series=dict(sourceInfo=dict(siteName='station',siteCode=[dict(value='08074000',agencyCode='USGS')]),
                variable=dict(variableCode=[dict(value='00065')],unit=dict(unitCode='ft'),noDataValue=-999999),
                values=[dict(value=[dict(value='10',dateTime='2017-08-25T00:00:00-05:00',qualifiers=['A']),
                    dict(value='-999999',dateTime='2017-08-25T00:15:00-05:00',qualifiers=['A'])])])
            document=dict(value=dict(timeSeries=[series]))
            path.write_text(json.dumps(document))
            rows,report=parse_usgs_iv(path)
            self.assertAlmostEqual(rows[0].value,3.048)
            self.assertEqual(iso(rows[0].observed_at),'2017-08-25T05:00:00+00:00')
            self.assertIsNone(rows[0].available_at)
            self.assertIsNone(rows[1].value)
            self.assertEqual(report['valid'],1)
            conflict=copy.deepcopy(series)
            conflict['values'][0]['value'][0]['value']='20'
            document['value']['timeSeries'].append(conflict)
            path.write_text(json.dumps(document))
            with self.assertRaisesRegex(ValueError,'Conflicting'):parse_usgs_iv(path)


if __name__=='__main__':
    unittest.main()
