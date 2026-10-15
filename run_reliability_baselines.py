#!/usr/bin/env python3
"""
CLI Pipeline Runner for Objective 5: Baseline Reliability Assessment Models.

Executes and compares the four baseline models:
1. Last-state persistence
2. Age-based persistence
3. Source + age model
4. Two-state Markov model

Evaluates Brier score, log loss, calibration (ECE), sample counts, and skill vs persistence.
Explicitly labels simulated outputs as synthetic.
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from engine.evaluation import (
    ReliabilityEvaluationPipeline,
    generate_synthetic_evaluation_dataset,
)


def main():
    parser = argparse.ArgumentParser(
        description="Run and compare baseline reliability assessment models on disaster condition persistence."
    )
    parser.add_argument(
        "--horizons",
        type=int,
        nargs="+",
        default=[900, 1800, 3600],
        help="Evaluation horizons in seconds (default: 900 1800 3600 -> 15m, 30m, 60m)",
    )
    parser.add_argument(
        "--entities",
        type=int,
        default=12,
        help="Number of synthetic entities to simulate (default: 12)",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for reproducible generation (default: 42)",
    )
    parser.add_argument(
        "--unlabeled-rate",
        type=float,
        default=0.08,
        help="Fraction of instances with missing/unknown outcomes (default: 0.08)",
    )
    parser.add_argument(
        "--format",
        choices=["markdown", "json", "both"],
        default="both",
        help="Output display format (default: both)",
    )
    parser.add_argument(
        "--save-records",
        type=str,
        default=None,
        help="Path to save DB-conformant records (ml.model_runs, ml.model_metrics, ml.predictions)",
    )

    args = parser.parse_args()

    print("=" * 80)
    print("MHash Objective 5: Baseline Reliability Assessment Models Pipeline")
    print("=" * 80)
    print(f"Random seed: {args.seed}")
    print(f"Horizons: {args.horizons} seconds ({[h // 60 for h in args.horizons]} minutes)")
    print(f"Simulated entities: {args.entities}")
    print(f"Missing label injection rate: {args.unlabeled_rate * 100:.1f}%\n")

    # 1. Generate synthetic evaluation instances
    instances = generate_synthetic_evaluation_dataset(
        n_entities=args.entities,
        seed=args.seed,
        horizons_seconds=args.horizons,
        unlabeled_rate=args.unlabeled_rate,
    )
    total_inst = len(instances)
    labeled_inst = sum(1 for i in instances if i.target_matches_reality is not None)
    missing_inst = total_inst - labeled_inst
    print(f"Generated {total_inst} evaluation instances ({labeled_inst} labeled, {missing_inst} missing outcomes)")

    # 2. Run pipeline
    pipeline = ReliabilityEvaluationPipeline(
        experiment_key=f"obj5_synthetic_s{args.seed}",
        run_mode="synthetic_scenario",
        knowledge_basis="observation_time",
    )
    result = pipeline.run_evaluation(instances, horizons_seconds=args.horizons)

    # 3. Format output
    if args.format in ("markdown", "both"):
        print("\n" + result.to_markdown_table() + "\n")

    if args.format in ("json", "both"):
        summary_json = {
            "experiment_key": result.experiment_key,
            "synthetic_notice": result.synthetic_notice,
            "horizons_seconds": result.horizons_seconds,
            "sample_counts": {
                "total_instances": total_inst,
                "labeled_instances": labeled_inst,
                "missing_instances": missing_inst,
            },
            "summary_metrics": {
                m_name: {
                    str(h): {
                        "brier_score": m.brier_score,
                        "log_loss": m.log_loss,
                        "ece": m.expected_calibration_error,
                        "brier_skill_vs_persistence": m.brier_skill_vs_persistence,
                    }
                    for h, m in h_map.items()
                }
                for m_name, h_map in result.metrics_by_model.items()
            },
        }
        if args.format == "json":
            print(json.dumps(summary_json, indent=2))
        else:
            print("Summary Metrics JSON Preview:")
            print(json.dumps(summary_json, indent=2))

    # 4. Optional save of DB records
    if args.save_records:
        records = pipeline.export_db_records(result, instances)
        out_path = Path(args.save_records)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2)
        print(f"\n[OK] Saved {len(records['model_runs'])} model_runs, {len(records['model_metrics'])} metrics, and {len(records['predictions'])} predictions to {out_path}")

    print("\n[OK] Pipeline completed successfully.")


if __name__ == "__main__":
    main()
