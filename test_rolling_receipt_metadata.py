"""Regression for the disclosed trigger-clock shadowing; stub inference, no fitting."""
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from ffpredict.contracts import Observation
from ffpredict.io import iso
from ffpredict.rolling import RollingSession
from ffpredict.windows import WindowSpec


class ReceiptMetadataCheck(unittest.TestCase):
    def test_trigger_receipt_survives_input_iteration(self):
        Path('data/shelter-test-temp').mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir='data/shelter-test-temp') as directory:
            session=RollingSession.__new__(RollingSession)
            session.run_dir=Path(directory)
            session.checkpoint_hash='b'*64
            session.streams=[('station','gage_height','sensor','m','unknown')]
            session.spec=WindowSpec(steps=2,step_seconds=10,horizons=(10,20),max_age_seconds=100,mode='historical_replay')
            session.config={'claim_age_steps':1}
            session.scaler={'scale':[1.]}
            session.model=object();session.mode='recorded_receipts'
            session.db=sqlite3.connect(':memory:')
            try:
                session.db.executescript('''
                    CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT);
                    CREATE TABLE observations (payload TEXT,received INTEGER,observed INTEGER);
                    CREATE TABLE batches (id TEXT,payload TEXT);
                    CREATE TABLE forecasts (id TEXT,target INTEGER,stream TEXT,prediction REAL,payload TEXT);
                ''')
                session._put('contract',{'run_manifest_sha256':'a'*64})
                row=Observation(entity='station',variable='gage_height',source='sensor',
                    observed_at=700,value=10.,unit='m',raw_hash='a'*64,raw_row=1)
                from dataclasses import asdict
                session.db.execute('INSERT INTO observations VALUES (?,?,?)',(json.dumps(asdict(row)),701,700))
                with patch('ffpredict.rolling.predict',return_value=(np.ones((1,1,2))*10,None)):
                    result=session._forecast(711,50)
                batch=json.loads(session.db.execute('SELECT payload FROM batches').fetchone()[0])
                self.assertEqual(batch['received_at'],iso(711))
                self.assertEqual(batch['input_cutoff'],iso(710))
                self.assertEqual(len(result),6)
            finally:session.close()


if __name__=='__main__':unittest.main()
