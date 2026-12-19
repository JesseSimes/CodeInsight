"""Trains and compares every recommender on one dataset, entirely on this machine.

    .venv\\Scripts\\python train.py --dataset codeforces
    .venv\\Scripts\\python train.py --dataset leethub --only popular ease sasrec

For each model family: try each setting on a validation split (an earlier cutoff inside the
training data), keep the best by NDCG@10, retrain it on all training data, and score it once on
the test split. The test split is never used for choosing anything.

Stopping is safe: each setting's validation score is saved to results/<dataset>.progress.json as
soon as it finishes, and a rerun skips the settings already done.

Writes results/<dataset>.json and saves the best model of each family to models/<dataset>/.
"""
import argparse
import json
import pickle
import time
from pathlib import Path

import numpy as np
import pandas as pd

from codeinsight_ml import models as M
from codeinsight_ml.data import load
from codeinsight_ml.evaluate import evaluate, time_split

ROOT = Path(__file__).resolve().parent


def grids(dataset, epochs):
    """Settings tried per family. Small on purpose: each one is a full training run."""
    cf = dataset == "codeforces"
    from codeinsight_ml.sasrec import SASRec
    from codeinsight_ml.ranker import Ranker
    g = {
        "popular": [M.Popular(w) for w in (None, 30, 90, 365)],
        "app-rules": [M.AppRules()],
        "itemknn": [M.ItemKNN(shrink=s, halflife_days=h, neighbors=n)
                    for s in (10, 100) for h in (None, 180) for n in (100, 400)],
        "ease": [M.EASE(lam=l, halflife_days=h) for l in ((500, 2000, 8000) if cf else (50, 200, 800)) for h in (None, 180)],
        "als": [M.ALS(factors=f, regularization=r, alpha=a, iterations=20)
                for f in (64, 128) for r in (0.01, 0.1) for a in (5.0, 20.0)],
        # Codeforces epochs are slow, so only the larger size there (it won on LeetHub). Batch shrinks
        # as history grows so a batch stays the same size in GPU memory (6 GB on this laptop).
        "sasrec": [SASRec(dim=d, max_len=L, epochs=epochs, batch=12800 // L) for d in ((128,) if cf else (64, 128)) for L in ((100, 200) if cf else (50,))],
        # Learns from the validation period's targets, so it has no validation grid of its own.
        "ranker": [Ranker()],
    }
    tuned = ROOT / "results" / f"{dataset}.json"
    seq = json.loads(tuned.read_text()).get("sasrec") if tuned.exists() else None
    if seq:  # the ranker plus SASRec's predictions, with the SASRec settings chosen on validation
        keep = ("dim", "layers", "heads", "max_len", "dropout", "epochs", "batch", "lr")
        g["ranker+sasrec"] = [Ranker(sasrec={k: seq["settings"][k] for k in keep})]
    if cf:
        g["rating-popular"] = [M.RatingPopular(w, s, wd) for w in (30, 90) for s in (0, 100, 200) for wd in (150, 300)]
    return g


def describe(model):
    internal = ("verbose", "seed", "n_items", "cutoff", "cf", "candidate_recall", "device")
    return {k: v for k, v in vars(model).items() if isinstance(v, (int, float, str, type(None))) and k not in internal}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", choices=["codeforces", "leethub"], required=True)
    ap.add_argument("--only", nargs="*", help="model families to run (default: all)")
    ap.add_argument("--epochs", type=int, default=20, help="SASRec epochs for tuning; the best epoch is reused")
    args = ap.parse_args()

    df, items = load(args.dataset)
    n_users, n_items = int(df["user"].max()) + 1, len(items)
    test = time_split(df, n_users, n_items)
    val = time_split(test.train, n_users, n_items)
    day = lambda ts: str(pd.to_datetime(ts, unit="s").date())
    print(f"{args.dataset}: {len(df):,} solves, {n_users:,} users, {n_items:,} problems")
    print(f"  validation cutoff {day(val.cutoff)} ({len(val.targets):,} users), test cutoff {day(test.cutoff)} "
          f"({len(test.targets):,} users, {test.unseen_share:.1%} of next solves were on new problems)")

    out_path = ROOT / "results" / f"{args.dataset}.json"
    out_path.parent.mkdir(exist_ok=True)

    def save(key, value):
        """Re-reads the file and replaces only this key, so runs of other families don't overwrite each other."""
        results = json.loads(out_path.read_text()) if out_path.exists() else {}
        results[key] = value
        out_path.write_text(json.dumps(results, indent=2))

    save("_split", {"validation_cutoff": day(val.cutoff), "test_cutoff": day(test.cutoff),
                    "validation_users": len(val.targets), "test_users": len(test.targets),
                    "targets_per_user": 5, "unseen_share": round(test.unseen_share, 4),
                    "solves": len(df), "users": n_users, "problems": n_items})
    model_dir = ROOT / "models" / args.dataset
    model_dir.mkdir(parents=True, exist_ok=True)

    # Validation scores of settings already tried, from an earlier stopped run on the same split.
    progress_path = ROOT / "results" / f"{args.dataset}.progress.json"
    split_id = [val.cutoff, test.cutoff, len(df)]
    progress = json.loads(progress_path.read_text()) if progress_path.exists() else {}
    if progress.get("_split") != split_id:  # different data or cutoffs: earlier scores don't apply
        progress = {"_split": split_id}

    for family, candidates in grids(args.dataset, args.epochs).items():
        if args.only and family not in args.only:
            continue
        print(f"\n{family}: {len(candidates)} setting(s)")
        if family.startswith("ranker"):
            # Trained on what users solved after the validation cutoff; at test time only its features
            # are rebuilt from solves before the test cutoff. It never sees a test target.
            t = time.time()
            m = candidates[0].fit(val, items)
            m.prepare(test, items)
            r = evaluate(m, test)
            save(family, {**{k: round(v, 4) if isinstance(v, float) else v for k, v in r.items()},
                          "settings": {**describe(m), **({"sasrec": m.sasrec} if m.sasrec else {})},
                          "candidate_recall_val": round(m.candidate_recall, 4),
                          "features": m.features, "train_seconds": round(time.time() - t, 1)})
            print(f"  TEST {family}: Recall@10 {r['recall@10']:.4f}  NDCG@10 {r['ndcg@10']:.4f}  "
                  f"Recall@50 {r['recall@50']:.4f}  NDCG@50 {r['ndcg@50']:.4f}", flush=True)
            if m.seq is not None:  # the PyTorch part is saved on its own, like the plain SASRec model
                import torch
                torch.save({"state": m.seq.net.state_dict(), "settings": m.sasrec}, model_dir / f"{family}-sasrec.pt")
                m.seq = None
            with open(model_dir / f"{family}.pkl", "wb") as f:
                pickle.dump(m, f)
            continue
        best, best_score, tried = None, -1.0, []
        done = progress.setdefault(family, {})
        for m in candidates:
            key = json.dumps(describe(m), sort_keys=True)  # before fitting: SASRec changes its epochs
            t = time.time()
            if key in done:  # finished in an earlier run: reuse its score instead of retraining
                entry = done[key]
                if family == "sasrec":
                    m.epochs = entry["epochs"]
                r = {"ndcg@10": entry["val_ndcg@10"]}
                print(f"  {describe(m)} -> val NDCG@10 {r['ndcg@10']:.4f} (saved earlier)", flush=True)
            else:
                if family == "sasrec":  # score every epoch on validation, keep the best epoch count
                    m.fit(val, items, val=(val, evaluate))
                    epoch, _, score = max(m.history, key=lambda h: h[2])
                    m.epochs = epoch
                    r = {"ndcg@10": score}
                    # The winner is retrained from scratch, so free this one now: on Windows, CUDA memory
                    # past the 6 GB GPU spills into system RAM and slows training about 6x.
                    import torch
                    m.net = m.seqs = None
                    torch.cuda.empty_cache()
                else:
                    m.fit(val, items)
                    r = evaluate(m, val)
                entry = {"val_ndcg@10": round(r["ndcg@10"], 4), "epochs": getattr(m, "epochs", None),
                         "seconds": round(time.time() - t, 1)}
                done[key] = entry
                progress_path.write_text(json.dumps(progress, indent=2))
                print(f"  {describe(m)} -> val NDCG@10 {r['ndcg@10']:.4f} ({time.time() - t:.0f}s)", flush=True)
            tried.append({**describe(m), "val_ndcg@10": entry["val_ndcg@10"], "seconds": entry["seconds"]})
            if r["ndcg@10"] > best_score:
                best, best_score = m, r["ndcg@10"]
        t = time.time()
        if family == "sasrec":
            best.verbose = False
        best.fit(test, items)
        r = evaluate(best, test)
        save(family, {**{k: round(v, 4) if isinstance(v, float) else v for k, v in r.items()},
                      "settings": describe(best), "train_seconds": round(time.time() - t, 1), "tried": tried})
        print(f"  TEST {family}: Recall@10 {r['recall@10']:.4f}  NDCG@10 {r['ndcg@10']:.4f}  "
              f"Recall@50 {r['recall@50']:.4f}  NDCG@50 {r['ndcg@50']:.4f}", flush=True)
        if family == "sasrec":
            import torch
            torch.save({"state": best.net.state_dict(), "settings": describe(best), "n_items": n_items},
                       model_dir / "sasrec.pt")
        else:
            with open(model_dir / f"{family}.pkl", "wb") as f:
                pickle.dump(best, f)
        del progress[family]  # the family's result is saved; its partial scores are no longer needed
        progress_path.write_text(json.dumps(progress, indent=2))

    results = json.loads(out_path.read_text())
    print("\nTest results (NDCG@10):")
    for k, v in sorted(((k, v) for k, v in results.items() if not k.startswith("_")), key=lambda kv: -kv[1]["ndcg@10"]):
        print(f"  {k:15s} NDCG@10 {v['ndcg@10']:.4f}  Recall@10 {v['recall@10']:.4f}")


if __name__ == "__main__":
    main()
