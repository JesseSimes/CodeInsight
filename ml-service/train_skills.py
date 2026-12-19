"""Trains the three Stage 3 models on the 17.6M Codeforces submissions, on this machine.

    .venv\\Scripts\\python train_skills.py

1. Difficulty prediction: the chance a user solves a problem they try, from the problem's rating
   and topics and the user's record before that moment. Gradient-boosted trees, scored on a time
   split (the last 10% of attempts) against two simpler baselines.
2. Skill profiles: users grouped by what their solves are made of (topic and difficulty shares).
   K-means, with the number of groups chosen by silhouette and checked for stability.
3. Weakness patterns: each failed verdict's rate per submission across all users, by topic and by
   how far the problem is above the user's level. A user's pattern is a topic and verdict they fail
   far more often than that. Checked by whether patterns found before the cutoff hold after it.

Writes models/skills/ and results/skills.json. First run builds data/processed/cf_attempts.parquet
from the CSV (a few minutes).
"""
import json
import pickle
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import adjusted_rand_score, brier_score_loss, log_loss, roc_auc_score, silhouette_score
from sklearn.preprocessing import StandardScaler

from codeinsight_ml import skills as S

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "models" / "skills"
CHUNK_USERS = 1500  # keeps the feature matrices to a few hundred MB
MIN_PROFILE_SOLVES = 30


def log(msg, t0=[time.time()]):
    print(f"[{time.time() - t0[0]:7.1f}s] {msg}", flush=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows = S.attempts()
    cutoff = float(np.quantile(rows["t"], 0.9))
    log(f"{len(rows):,} attempts by {rows['user'].nunique():,} users; test cutoff {pd.Timestamp(cutoff, unit='s'):%Y-%m-%d}")

    feats, sums_train, profile_counts = [], None, []
    users = rows["user"].unique()
    for start in range(0, len(users), CHUNK_USERS):
        chunk = rows[rows["user"].isin(users[start:start + CHUNK_USERS])]
        f = S.features(chunk)
        f.index = chunk.index
        feats.append(f)
        # Pattern baseline from the training period only, so the check below is fair.
        train = (chunk["t"] < cutoff).to_numpy()
        s = S.baseline_sums(chunk[train], f[train])
        sums_train = s if sums_train is None else {k: sums_train[k] + v for k, v in s.items()}
        # Profile counts: solved problems per topic and difficulty, per user.
        solved = chunk[chunk["solved"]]
        T = pd.DataFrame(S.topic_matrix(solved["topics"]), columns=S.TOPIC_NAMES, index=solved.index)
        T[S.DIFFICULTIES] = pd.get_dummies(S.difficulty_of(solved["rating"])).reindex(columns=S.DIFFICULTIES, fill_value=0).astype(np.float32)
        profile_counts.append(T.groupby(solved["user"]).sum())
        log(f"features: {min(start + CHUNK_USERS, len(users)):,} of {len(users):,} users")
    feats = pd.concat(feats)
    results = {"attempts": len(rows), "users": int(len(users)), "cutoff": pd.Timestamp(cutoff, unit="s").strftime("%Y-%m-%d")}

    results["difficulty"] = train_difficulty(rows, feats, cutoff)
    rates = S.baseline_rates(sums_train)
    results["patterns"] = check_patterns(rows, feats, rates, cutoff)
    with open(OUT / "patterns.json", "w") as fh:
        json.dump({"|".join(k): v for k, v in rates.items()}, fh)
    results["profiles"] = train_profiles(pd.concat(profile_counts))

    (ROOT / "results").mkdir(exist_ok=True)
    with open(ROOT / "results" / "skills.json", "w") as fh:
        json.dump(results, fh, indent=2)
    log("done: results/skills.json")


def train_difficulty(rows, feats, cutoff):
    rated = rows["rating"].notna().to_numpy()
    is_test = (rows["t"] >= cutoff).to_numpy()
    y = rows["solved"].to_numpy()
    train_idx = np.flatnonzero(rated & ~is_test)
    test_idx = np.flatnonzero(rated & is_test)
    rng = np.random.default_rng(0)
    if len(train_idx) > 3_000_000:
        train_idx = rng.choice(train_idx, 3_000_000, replace=False)
    X = feats.to_numpy()
    log(f"difficulty: training on {len(train_idx):,} attempts, testing on {len(test_idx):,}")

    model = HistGradientBoostingClassifier(max_iter=400, learning_rate=0.08, max_leaf_nodes=63,
                                           early_stopping=True, validation_fraction=0.05, random_state=0)
    model.fit(X[train_idx], y[train_idx])
    # Baseline: logistic regression on the two obvious signals, the rating gap and the solve rate.
    simple = ["gap_recent", "h_solve_rate"]
    Xs = feats[simple].fillna(0).to_numpy()
    logistic = LogisticRegression(max_iter=200).fit(Xs[train_idx], y[train_idx])

    def scores(p):
        p = np.clip(p, 1e-6, 1 - 1e-6)
        return {"auc": round(roc_auc_score(y[test_idx], p), 4), "log_loss": round(log_loss(y[test_idx], p), 4),
                "brier": round(brier_score_loss(y[test_idx], p), 4)}

    p_model = model.predict_proba(X[test_idx])[:, 1]
    out = {
        "train": len(train_idx), "test": len(test_idx), "solve_rate_test": round(float(y[test_idx].mean()), 4),
        "model": scores(p_model),
        "baseline_logistic_gap_and_rate": scores(logistic.predict_proba(Xs[test_idx])[:, 1]),
        "baseline_constant": scores(np.full(len(test_idx), y[train_idx].mean())),
        # Calibration: predicted vs actual solve rate in 5 bins.
        "calibration": [
            {"predicted": round(float(p_model[m].mean()), 3), "actual": round(float(y[test_idx][m].mean()), 3), "n": int(m.sum())}
            for lo, hi in zip([0, .2, .4, .6, .8], [.2, .4, .6, .8, 1.01]) if (m := (p_model >= lo) & (p_model < hi)).any()
        ],
    }
    with open(OUT / "difficulty.pkl", "wb") as fh:
        pickle.dump({"model": model, "features": S.FEATURES}, fh)
    log(f"difficulty: {out['model']} vs logistic {out['baseline_logistic_gap_and_rate']}")
    return out


def check_patterns(all_rows, feats, rates, cutoff, n_users=2000):
    """Do patterns found in a user's attempts before the cutoff hold after it? On a user sample."""
    found = held = pairs = pairs_held = 0
    ratios = []
    t = all_rows["t"]
    before = t.lt(cutoff).groupby(all_rows["user"]).sum()
    after = t.ge(cutoff).groupby(all_rows["user"]).sum()
    eligible = before[(before >= 30) & (after >= 30)].index.to_numpy()
    sample = np.random.default_rng(0).choice(eligible, min(n_users, len(eligible)), replace=False)
    sub = all_rows[all_rows["user"].isin(sample)]
    f = feats.loc[sub.index]
    for user, rows in sub.groupby("user"):
        e = rows["t"] < cutoff
        fe, fl = f.loc[rows.index[e]], f.loc[rows.index[~e]]
        pats = S.detect_patterns(S.pattern_counts(rows[e], fe), rates)
        late_all = S.detect_patterns(S.pattern_counts(rows[~e], fl), rates, min_fails=0, min_ratio=0, min_z=-np.inf)
        # Only pairs with enough later submissions to judge: 3 or more failures expected.
        late = late_all[late_all["expected"] >= 3].set_index(["topic", "verdict"])["ratio"]
        # Base rate: every pair the user had enough tries on early, flagged or not.
        every = S.detect_patterns(S.pattern_counts(rows[e], fe), rates, min_fails=8, min_ratio=0, min_z=-np.inf)
        both = every.merge(late_all[late_all["expected"] >= 3], on=["topic", "verdict"], suffixes=("_early", "_late"))
        ratios.append(both[["ratio_early", "ratio_late"]])
        for t, v in zip(pats["topic"], pats["verdict"]):
            if (t, v) in late.index:
                found += 1
                held += late[(t, v)] > 1
        for t, v in zip(every["topic"], every["verdict"]):
            if (t, v) in late.index:
                pairs += 1
                pairs_held += late[(t, v)] > 1
    r = pd.concat(ratios)
    out = {"users": len(sample), "patterns_checked": int(found), "held_after_cutoff": round(float(held) / max(found, 1), 3),
           "base_rate_any_pair": round(float(pairs_held) / max(pairs, 1), 3),
           # Does a pair's failure ratio before the cutoff predict it after? (rank correlation)
           "early_late_spearman": round(float(r["ratio_early"].corr(r["ratio_late"], method="spearman")), 3)}
    log(f"patterns: {out}")
    return out


def name_groups(centers, mean, scale):
    """A short name per group from what it has most above the average user."""
    names = []
    for c in centers:
        raw = c * scale + mean
        topics = np.argsort(-c[:len(S.TOPIC_NAMES)])[:2]
        hard = raw[len(S.TOPIC_NAMES) + 2]
        easy = raw[len(S.TOPIC_NAMES)]
        level = "hard problems" if hard >= 0.5 else "easy problems" if easy >= 0.5 else "medium problems"
        names.append(f"{S.TOPIC_NAMES[topics[0]]} and {S.TOPIC_NAMES[topics[1]]}, mostly {level}")
    return names


def train_profiles(counts):
    counts = counts[counts[S.DIFFICULTIES].sum(axis=1) >= MIN_PROFILE_SOLVES]
    vectors = np.stack([S.profile_vector(r[S.TOPIC_NAMES].to_dict(), r[S.DIFFICULTIES].to_dict()) for _, r in counts.iterrows()])
    scaler = StandardScaler().fit(vectors)
    X = scaler.transform(vectors)
    rng = np.random.default_rng(0)
    sample = X[rng.choice(len(X), min(5000, len(X)), replace=False)]
    tried = {}
    for k in range(4, 11):
        labels = KMeans(k, n_init=10, random_state=0).fit_predict(sample)
        tried[k] = round(float(silhouette_score(sample, labels)), 4)
    k = max(tried, key=tried.get)
    km = KMeans(k, n_init=10, random_state=0).fit(X)
    # Stability: the same k with another seed on half the users should find the same groups.
    half = rng.choice(len(X), len(X) // 2, replace=False)
    other = KMeans(k, n_init=10, random_state=1).fit(X[half])
    ari = adjusted_rand_score(km.labels_[half], other.labels_)
    names = name_groups(km.cluster_centers_, scaler.mean_, scaler.scale_)
    sizes = np.bincount(km.labels_, minlength=k) / len(X)
    with open(OUT / "profiles.pkl", "wb") as fh:
        pickle.dump({"kmeans": km, "scaler": scaler, "names": names, "sizes": sizes.tolist(),
                     "population_mean": scaler.mean_.tolist()}, fh)
    out = {"users": len(X), "silhouette_by_k": tried, "k": k, "stability_ari": round(float(ari), 3),
           "groups": [{"name": n, "share": round(float(s), 3)} for n, s in zip(names, sizes)]}
    log(f"profiles: k={k}, silhouette {tried[k]}, ARI {out['stability_ari']}")
    return out


if __name__ == "__main__":
    main()
