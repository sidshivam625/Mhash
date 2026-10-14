import copy
import gzip
import json
import math
import stat
import tempfile
import unittest
import zipfile
from dataclasses import replace
from pathlib import Path

import numpy as np
import torch

from ffpredict.adapters import parse_dart_meter, parse_dart_qc, parse_nowphas
from ffpredict.archives import extract_archive
from ffpredict.baselines import local_trend, metrics
from ffpredict.claims import NumericClaim, compare, assess_against_reference
from ffpredict.contracts import Observation, save_observations, load_observations
from ffpredict.experiment import run_experiment, load_run, infer_at, choose_device
from ffpredict.io import read_json, iso
from ffpredict.model import PredictiveModel, compatible_group_ids, supervised_loss
from ffpredict.windows import (EvidenceIndex, WindowSpec, build_window, build_examples,
                               fit_scaler, encode_examples, validate_splits)
from ffpredict.database import fetch_series
from ffpredict.cli import main as cli


def observation(t, value, **kwargs):
    fields = dict(entity="station", variable="water_column_height", source="sensor",
                  observed_at=t, value=value, unit="m", raw_hash="a"*64, raw_row=t+1)
    fields.update(kwargs)
    return Observation(**fields)


class TempCase(unittest.TestCase):
    def setUp(self):
        base = Path("data/test-temp")
        base.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=base)
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()


class ArchiveTests(TempCase):
    def archive(self, name):
        p = self.root/"input.zip"
        with zipfile.ZipFile(p, "w") as z:
            z.writestr(name, b"source bytes")
        return p

    def test_good_extraction_and_immutable_retry(self):
        p = self.archive("a/file.txt")
        out = extract_archive(p, self.root/"store")
        self.assertEqual((out/"files/a/file.txt").read_bytes(), b"source bytes")
        self.assertEqual(extract_archive(p, self.root/"store"), out)
        (out/"files/a/file.txt").write_text("changed")
        with self.assertRaisesRegex(ValueError, "modified"):
            extract_archive(p, self.root/"store")

    def test_traversal_absolute_and_windows_names(self):
        for name in ("../escape", "/absolute", "C:/escape", "a\\..\\escape",
                     "file:stream", "CON.txt", "a./x"):
            with self.subTest(name=name):
                p = self.archive(name)
                with self.assertRaises(ValueError):
                    extract_archive(p, self.root/"store")
                self.assertFalse((self.root/"escape").exists())
                self.assertEqual(list((self.root/"store").iterdir()), [])

    def test_case_collision(self):
        p = self.archive("same.txt")
        with zipfile.ZipFile(p, "a") as z:
            z.writestr("SAME.txt", "bad")
        with self.assertRaisesRegex(ValueError, "colliding"):
            extract_archive(p, self.root/"store")
        self.assertEqual(list((self.root/"store").iterdir()), [])

    def test_link_and_decompression_budget(self):
        p = self.root/"link.zip"
        with zipfile.ZipFile(p, "w") as z:
            i = zipfile.ZipInfo("link")
            i.create_system = 3
            i.external_attr = (stat.S_IFLNK | 0o777) << 16
            z.writestr(i, "../target")
        with self.assertRaises(ValueError):
            extract_archive(p, self.root/"store")
        p = self.archive("safe.txt")
        with self.assertRaisesRegex(ValueError, "budget"):
            extract_archive(p, self.root/"store", max_total=2)


class AdapterTests(TempCase):
    def test_meter_raw_only_and_quarantine(self):
        p = self.root/"dart.txt"
        p.write_text("60 2011 3 1 0 0 0 5500.2 999 888 0\nbad row\n"
                     "60 2011 3 1 0 15 0 0 5500 0 0\n", encoding="ascii")
        rows, report = parse_dart_meter(p)
        self.assertEqual([r.value for r in rows], [5500.2, None])
        self.assertEqual(len(report["quarantine"]), 1)
        self.assertEqual(rows[0].variable, "water_column_height")
        self.assertIsNone(rows[0].available_at)
        self.assertIn("fitted_tide_retrospective", rows[0].payload)

    def test_qc_units_never_renamed(self):
        p = self.root/"qc.gz"
        with gzip.open(p, "wt") as f:
            f.write("// seafloor_pressure_abs_quality_controlled [dbar]\n")
            f.write("2011-03-01T00:00:00Z 5800 5799 1\n")
        rows, report = parse_dart_qc(p)
        self.assertEqual(rows[0].unit, "dbar")
        self.assertEqual(rows[0].variable, "seafloor_pressure_abs")

    def test_nowphas_clock_opt_in_and_sentinel(self):
        p = self.root/"2011TET801G.txt"
        p.write_text("GPS Buoy\n2011 3 10 0 0\n5.00 2 0\n"
                     "20110310,000000,100.00,90.0,10.0,\n"
                     "20110310,000005,9999.99,90.0,9999.99,\n")
        with self.assertRaisesRegex(ValueError, "clock"):
            parse_nowphas(p)
        rows, report = parse_nowphas(p, assume_jst=True)
        self.assertEqual(rows[0].value, 1.0)
        self.assertIsNone(rows[1].value)
        self.assertIn("conditional", rows[0].timezone_basis)
        self.assertTrue(report["count_matches"])

    def test_content_identity_and_tamper_detection(self):
        row = observation(0, 0.0)
        p = self.root/"records.jsonl"
        save_observations(p, [row])
        self.assertEqual(load_observations(p)[0], row)
        data = json.loads(p.read_text())
        data["value"] = 99
        p.write_text(json.dumps(data)+"\n")
        with self.assertRaisesRegex(ValueError, "identity"):
            load_observations(p)

    def test_failed_prepare_publishes_no_output(self):
        source=self.root/"2011TET801G.txt"
        source.write_text("untrusted malformed data")
        out=self.root/"normalized"
        with self.assertRaises(ValueError):
            cli(["prepare","nowphas",str(source),"--out",str(out)])
        self.assertFalse(out.exists())


class TemporalTests(unittest.TestCase):
    def test_prewindow_seed_real_zero_and_age(self):
        spec = WindowSpec(steps=2, step_seconds=10, horizons=(10,))
        index = EvidenceIndex([observation(0, 0), observation(100, 99)])
        w = build_window(index, 30, spec)
        np.testing.assert_array_equal(w["values"], [[0,0]])
        np.testing.assert_array_equal(w["usable"], [[True,True]])
        np.testing.assert_array_equal(w["observed"], [[False,False]])
        np.testing.assert_array_equal(w["age"], [[20,30]])

    def test_late_arrival_not_backfilled_and_old_arrival_not_new_state(self):
        rows = [observation(10, 1, available_at=40, available_basis="verified"),
                observation(20, 2, available_at=20, available_basis="verified")]
        spec = WindowSpec(steps=4,step_seconds=10,horizons=(10,),mode="historical_replay")
        w = build_window(EvidenceIndex(rows), 40, spec)
        np.testing.assert_array_equal(w["usable"], [[False, True, True, True]])
        self.assertEqual(w["values"][0,-1], 2)
        self.assertEqual(w["age"][0,-1], 20)

    def test_unknown_availability_fails_closed(self):
        spec = WindowSpec(steps=2,step_seconds=10,horizons=(10,),mode="historical_replay")
        self.assertFalse(build_window(EvidenceIndex([observation(0,1)]),20,spec)["usable"].any())
        assumed=observation(0,1,available_at=1,available_basis="assumed_lag")
        self.assertFalse(build_window(EvidenceIndex([assumed]),20,spec)["usable"].any())

    def test_late_revision_and_missing_revision(self):
        first = observation(10,1, available_at=11, available_basis="verified", version_at=10)
        revision = observation(10,9, available_at=50, available_basis="verified",version_at=45)
        index = EvidenceIndex([revision,first])
        self.assertEqual(index.eligible(first.stream,20,"historical_replay")[0].value,1)
        self.assertEqual(index.eligible(first.stream,60,"historical_replay")[0].value,9)
        invalidation = observation(10,None,available_at=70,available_basis="verified",version_at=70)
        self.assertEqual(EvidenceIndex([first,revision,invalidation]).eligible(
            first.stream,80,"historical_replay"), [])

    def test_future_addition_and_duplicates_do_not_change_window(self):
        rows=[observation(0,1),observation(10,2)]
        spec=WindowSpec(steps=2,step_seconds=10,horizons=(10,))
        a=build_window(EvidenceIndex(rows),20,spec)
        b=build_window(EvidenceIndex(rows+rows+[observation(50,100)]),20,spec)
        np.testing.assert_array_equal(a["values"],b["values"])
        self.assertEqual(a["input_ids"],b["input_ids"])

    def test_fitted_feature_and_ambiguous_versions_rejected(self):
        with self.assertRaises(ValueError):
            EvidenceIndex([observation(0,1,variable="dart_residual")])
        with self.assertRaises(ValueError):
            EvidenceIndex([observation(0,1),observation(0,2)]).eligible(
                observation(0,1).stream,10,"retrospective_causal")

    def test_targets_never_carried_and_splits_do_not_leak(self):
        rows=[observation(t,float(t)) for t in (0,10,20,40,50,60,70,80,90)]
        spec=WindowSpec(steps=2,step_seconds=10,horizons=(10,20))
        examples=build_examples(EvidenceIndex(rows),spec,0,100,10)
        at20=next(x for x in examples if x["origin"]==20)
        np.testing.assert_array_equal(at20["target_mask"],[[False,True]])
        self.assertTrue(all(e["origin"]+20<100 for e in examples))
        # A test origin uses allowed pre-test history; no six-hour event purge.
        test=build_examples(EvidenceIndex(rows),spec,50,100,10)
        self.assertEqual(test[0]["origin"],50)

    def test_scaler_train_only_and_missing_claim_label(self):
        rows=[observation(t,float(t)) for t in range(0,100,10)]
        index=EvidenceIndex(rows+[observation(100,1e9)])
        scaler=fit_scaler(index,0,40,"retrospective_causal")
        self.assertEqual(scaler["mean"],[15.0])
        spec=WindowSpec(steps=2,step_seconds=10,horizons=(10,))
        examples=build_examples(index,spec,0,80,10)
        data=encode_examples(examples,scaler,spec,claim_age_steps=1)
        self.assertFalse(data["claim_mask"].any())
        with self.assertRaises(ValueError):
            encode_examples(examples,scaler,spec,claim_tolerance=-1,claim_age_steps=1)

    def test_splits_and_resource_limits(self):
        with self.assertRaises(ValueError):
            WindowSpec(steps=100000)
        with self.assertRaises(ValueError):
            WindowSpec(horizons=(10,),target_tolerance_seconds=10)
        with self.assertRaises(ValueError):
            validate_splits({"splits":{"train":[iso(0),iso(100)],
                "validation":[iso(50),iso(150)],"test":[iso(150),iso(200)]}})

    def test_linear_baseline_matches_known_linear_trajectory(self):
        spec=WindowSpec(steps=4,step_seconds=10,horizons=(10,20))
        w=build_window(EvidenceIndex([observation(t,2*t+1) for t in range(0,60,10)]),40,spec)
        np.testing.assert_allclose(local_trend([w],spec.horizons,10),[[[101,121]]])

    def test_short_window_baseline(self):
        spec=WindowSpec(steps=1,step_seconds=10,horizons=(10,))
        w=build_window(EvidenceIndex([observation(0,3)]),10,spec)
        np.testing.assert_allclose(local_trend([w],spec.horizons,10),[[[3]]])


class ModelTests(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(1)
        torch.set_num_threads(2)

    def test_shapes_gradients_and_disabled_heads(self):
        m=PredictiveModel([0,1],2,hidden=8,validity=True)
        x=torch.randn(3,2,4,5)
        x[...,2]=1
        c=torch.zeros(3,2,3)
        out=m(x,claim=c,claim_group=torch.tensor([[0,1]]).expand(3,2))
        self.assertEqual(out["forecast"].shape,(3,2,2))
        self.assertNotIn("correctness_logits",out)
        self.assertNotIn("hazard_logits",out)
        loss=supervised_loss(out,torch.zeros(3,2,2),torch.ones(3,2,2,dtype=torch.bool),
            claim_target=torch.zeros(3,2,2),claim_mask=torch.ones(3,2,2,dtype=torch.bool))
        loss.backward()
        self.assertTrue(torch.isfinite(m.encoder.weight_ih_l0.grad).all())

    def test_all_missing_and_source_group_isolation(self):
        m=PredictiveModel([0,0,1],2,hidden=8)
        x=torch.zeros(2,3,4,5)
        out=m(x)
        self.assertTrue(torch.isfinite(out["forecast"]).all())
        self.assertFalse(out["group_valid"].any())
        self.assertTrue((out["forecast"]==0).all())
        x[...,2]=1
        a=m(x)["forecast"]
        x[:,2,:,0]=100
        b=m(x)["forecast"]
        torch.testing.assert_close(a[:,0],b[:,0])

    def test_metadata_grouping_does_not_merge_sites_or_unknown_datums(self):
        streams=[("a","x","s1","m","datum"),("a","x","s2","m","datum"),
                 ("b","x","s3","m","datum"),("a","x","s4","m","unknown")]
        self.assertEqual(compatible_group_ids(streams),[0,0,1,2])

    def test_all_masked_loss_zero(self):
        out={"forecast":torch.ones(1,1,1,requires_grad=True),
             "group_valid":torch.tensor([[False]])}
        loss=supervised_loss(out,torch.ones(1,1,1)*999,torch.ones(1,1,1,dtype=torch.bool))
        self.assertEqual(loss.item(),0)

    def test_optional_head_contracts_are_finite_and_survival_monotone(self):
        model=PredictiveModel([0],2,hidden=8,correctness=True,survival_bins=3)
        x=torch.zeros(2,1,4,5)
        x[...,2]=1
        output=model(x,claim=torch.zeros(2,1,3),claim_group=torch.zeros(2,1,dtype=torch.long))
        self.assertEqual(output["correctness_logits"].shape,(2,1))
        self.assertEqual(output["hazard_logits"].shape,(2,1,3))
        survival=torch.cumprod(1-output["hazard_logits"].sigmoid(),dim=-1)
        self.assertTrue(torch.all(survival[...,1:]<=survival[...,:-1]))
        self.assertNotIn("validity_logits",output)


class ClaimTests(unittest.TestCase):
    def test_comparable_disagreement_is_not_truth(self):
        a=NumericClaim("a","e","level","m","datum","site",10,1,"origin-a",True)
        b=replace(a,claim_id="b",value=3,origin="origin-b")
        self.assertEqual(compare(a,b,0.1)["classification"],"disagreement")
        self.assertEqual(assess_against_reference(a,b,0.1)["status"],"unresolved")
        b=replace(b,independent_reference=True)
        self.assertEqual(assess_against_reference(a,b,0.1)["status"],"contradicted")
        self.assertEqual(compare(a,replace(b,observed_at=20),0.1)["classification"],"not_comparable")
        self.assertEqual(compare(a,replace(b,origin="origin-a"),0.1)["classification"],"dependent_evidence")


class IntegrationTests(TempCase):
    def test_real_training_serialization_inference_and_tamper(self):
        evidence=self.root/"observations.jsonl"
        rows=[observation(t, 10+math.sin(t/60)) for t in range(0,1000,10)]
        save_observations(evidence,rows)
        config={"window":{"steps":4,"step_seconds":10,"horizons":[10,20],
            "target_tolerance_seconds":0,"mode":"retrospective_causal","max_age_seconds":100},
            "splits":{"train":[iso(0),iso(500)],"validation":[iso(500),iso(700)],
                      "test":[iso(700),iso(1000)]},
            "stride_seconds":20,"seed":2,"epochs":2,"hidden":8,"batch_size":8,
            "claim_age_steps":1,"claim_tolerance":0.2,"device":"cpu"}
        out=self.root/"run"
        report=run_experiment(evidence,config,out)
        self.assertTrue(read_json(out/"status.json")["trained"])
        self.assertGreater(report["test"]["stream_gru"][0]["n"],0)
        model,_,_=load_run(out)
        inference=infer_at(out,evidence,iso(800))
        self.assertEqual(len(inference["predictions"]),2)
        self.assertTrue(all(math.isfinite(p["value"]) for p in inference["predictions"]))
        (out/"scaler.json").write_text("{}")
        with self.assertRaisesRegex(ValueError,"integrity"):
            load_run(out)

    def test_failure_recorded_and_runs_never_overwritten(self):
        evidence=self.root/"observations.jsonl"
        save_observations(evidence,[observation(0,1)])
        out=self.root/"failed"
        with self.assertRaises(KeyError):
            run_experiment(evidence,{},out)
        self.assertEqual(read_json(out/"status.json")["status"],"failed")
        with self.assertRaises(FileExistsError):
            run_experiment(evidence,{},out)


class DatabaseBoundaryTests(unittest.TestCase):
    def test_parameterized_function_and_limit_failure(self):
        class Cursor:
            description=[("value_id",),("observed_at",)]
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def execute(self,sql,args): self.sql,self.args=sql,args
            def fetchall(self): return [(1,0),(2,10)]
        class Connection:
            def __init__(self): self.c=Cursor()
            def cursor(self): return self.c
        connection=Connection()
        injected="e'; DROP TABLE core.records; --"
        result=fetch_series(connection,injected,"water_column_height","historical_replay",100)
        self.assertEqual(len(result),2)
        self.assertNotIn(injected,connection.c.sql)
        self.assertEqual(connection.c.args[0],injected)
        self.assertIn("ml.series_as_of",connection.c.sql)
        with self.assertRaises(ValueError):
            fetch_series(connection,"e","v","retrospective_causal",100,max_rows=1)


if __name__ == "__main__":
    unittest.main()
