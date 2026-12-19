"""How every recommender is scored, so the comparison is fair.

Time split: pick a cutoff date. Models learn only from solves before it. For each user active on
both sides, the targets are their first N new solves after it: "what will they solve next?".
Nothing after the cutoff is visible in training, not even through other users' popularity.
"""
from dataclasses import dataclass

import numpy as np
import pandas as pd
import scipy.sparse as sp


@dataclass
class Split:
    train: pd.DataFrame
    targets: dict          # user -> list of item ids, in solve order
    cutoff: int            # Unix seconds
    n_users: int
    n_items: int
    unseen_share: float    # share of next solves on problems no one solved before the cutoff


def time_split(df, n_users, n_items, test_share=0.1, n_targets=5, min_train=10):
    """Cutoff where the last `test_share` of all solves begin."""
    cutoff = int(df["ts"].quantile(1 - test_share))
    train = df[df["ts"] < cutoff]
    after = df[df["ts"] >= cutoff].sort_values("ts", kind="stable")
    seen = set(train["item"].unique())
    active = train.groupby("user").size()
    after = after[after["user"].isin(active[active >= min_train].index)]
    # Problems released after the cutoff can't be learned by any model, ours or a baseline; they are
    # dropped from the targets and their share is reported, so the numbers aren't overstated.
    unseen_share = float((~after["item"].isin(seen)).mean()) if len(after) else 0.0
    after = after[after["item"].isin(seen)]
    targets = {u: g["item"].tolist()[:n_targets] for u, g in after.groupby("user")}
    return Split(train, targets, cutoff, n_users, n_items, unseen_share)


def matrix(train, n_users, n_items, weight=None):
    """Users x items sparse matrix of solves (1, or a per-row weight)."""
    data = np.ones(len(train), dtype=np.float32) if weight is None else weight.astype(np.float32)
    return sp.csr_matrix((data, (train["user"].to_numpy(), train["item"].to_numpy())), shape=(n_users, n_items))


def ranking_metrics(top, targets, k=10):
    """top: (n, >=k) ranked item ids; targets: list of target lists. Recall@k and NDCG@k, averaged."""
    discounts = 1.0 / np.log2(np.arange(2, k + 2))
    recall, ndcg = [], []
    for row, want in zip(top, targets):
        want = set(want)
        hits = np.isin(row[:k], list(want))
        recall.append(hits.sum() / min(len(want), k))
        ideal = discounts[: min(len(want), k)].sum()
        ndcg.append((hits * discounts).sum() / ideal)
    return float(np.mean(recall)), float(np.mean(ndcg))


def evaluate(model, split, ks=(10, 50), batch=2048):
    """Scores every eval user against all problems they haven't solved yet, and ranks them."""
    users = np.array(sorted(split.targets))
    seen = matrix(split.train, split.n_users, split.n_items)
    k_max = max(ks)
    tops = []
    for start in range(0, len(users), batch):
        chunk = users[start:start + batch]
        scores = np.asarray(model.score(chunk), dtype=np.float32)
        scores[seen[chunk].nonzero()] = -np.inf  # never recommend what they already solved
        part = np.argpartition(-scores, k_max, axis=1)[:, :k_max]
        order = np.take_along_axis(scores, part, axis=1).argsort(axis=1)[:, ::-1]
        tops.append(np.take_along_axis(part, order, axis=1))
    top = np.vstack(tops)
    targets = [split.targets[u] for u in users]
    out = {"users": int(len(users))}
    for k in ks:
        out[f"recall@{k}"], out[f"ndcg@{k}"] = ranking_metrics(top, targets, k)
    return out
