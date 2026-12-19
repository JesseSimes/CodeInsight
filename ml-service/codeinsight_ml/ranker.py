"""Two-stage recommender: cheap models propose candidates, a learned model ranks them.

Stage 1 (candidates): for each user, the top problems from recent popularity, all-time
popularity, EASE, and (Codeforces) rating-matched popularity, minus what they already solved.
Stage 2 (ranker): gradient-boosted trees score each (user, problem) pair from features that
mix what the single models know: how popular a problem is right now and how new it is, how its
difficulty compares to the user's level, the co-solve scores, and the user's topic interests.

No leakage: the ranker is trained on the validation period (features from solves before the
validation cutoff, labels = what users solved next). At test time the same features are
recomputed from solves before the test cutoff; the ranker itself is not retrained.
"""
import time

import numpy as np

from .evaluate import matrix
from .models import DAY, EASE, Popular, RatingPopular

FEATURES_COMMON = [
    "pop_7d", "pop_30d", "pop_90d", "pop_all", "item_age_days", "item_solvers_share_recent",
    "ease", "ease_rank", "pop30_rank", "tag_affinity", "tag_affinity_max", "item_n_tags",
    "user_solves", "user_solves_30d", "user_days_idle",
]
FEATURES_CF = ["rp", "rp_rank", "item_rating", "rating_gap", "rating_gap_abs", "user_level", "item_mean_fails",
               "user_recent_rating_gap"]
FEATURES_LH = ["item_difficulty", "item_ac_rate", "user_share_hard", "difficulty_gap"]
FEATURES_SEQ = ["sasrec", "sasrec_rank"]


def _ranks(scores):
    """Rank of each column within its row (0 = best)."""
    order = np.argsort(-scores, axis=1)
    ranks = np.empty_like(order)
    np.put_along_axis(ranks, order, np.arange(scores.shape[1])[None, :], axis=1)
    return ranks


class Ranker:
    def __init__(self, n_candidates=150, max_iter=400, learning_rate=0.05, max_leaf_nodes=63, ease_lam=500,
                 sasrec=None, verbose=True):
        """sasrec: SASRec settings (dict) to add its next-solve predictions as a candidate source
        and feature. It is retrained on each split's own training data, like EASE."""
        self.n_candidates, self.max_iter, self.learning_rate = n_candidates, max_iter, learning_rate
        self.max_leaf_nodes, self.ease_lam, self.verbose = max_leaf_nodes, ease_lam, verbose
        self.sasrec = sasrec
        self.clf = None

    # ---------- stage 1 and features: refit on every split, no labels involved ----------
    def prepare(self, split, items):
        """Fits the candidate models and the per-user / per-item statistics on split.train."""
        t0 = time.time()
        self.cf = "rating" in items
        self.n_items, self.cutoff = split.n_items, split.cutoff
        tr = split.train
        self.seen = matrix(tr, split.n_users, split.n_items)
        pops = {w: Popular(w).fit(split, items).pop for w in (7, 30, 90, None)}
        self.pop = {k: np.log1p(v) for k, v in pops.items()}
        self.recent_share = pops[30] / np.maximum(pops[None], 1)
        first = np.full(split.n_items, np.nan)
        g = tr.groupby("item")["ts"].min()
        first[g.index.to_numpy()] = g.to_numpy()
        self.item_age = np.nan_to_num((split.cutoff - first) / DAY, nan=1e4)
        self.ease = EASE(lam=self.ease_lam, halflife_days=180).fit(split, items)

        meta = items.set_index("item").reindex(range(split.n_items))
        tags = [t.split("|") if isinstance(t, str) and t else [] for t in meta["tags"]]
        vocab = sorted({x for t in tags for x in t})
        col = {x: j for j, x in enumerate(vocab)}
        self.item_tags = np.zeros((split.n_items, len(vocab)), dtype=np.float32)
        for i, t in enumerate(tags):
            for x in t:
                self.item_tags[i, col[x]] = 1
        self.item_n_tags = self.item_tags.sum(1)
        # User's topic mix: share of their solves (recent ones weigh more) carrying each tag.
        age = (split.cutoff - tr["ts"].to_numpy()) / DAY
        prof = matrix(tr, split.n_users, split.n_items, weight=0.5 ** (age / 180))
        self.user_tags = np.asarray(prof @ self.item_tags)
        self.user_tags /= np.maximum(np.asarray(prof.sum(1)), 1e-9)

        per_user = tr.groupby("user")
        self.user_solves = np.zeros(split.n_users)
        self.user_solves[per_user.size().index] = per_user.size().to_numpy()
        recent = tr[tr["ts"] >= split.cutoff - 30 * DAY].groupby("user").size()
        self.user_solves_30d = np.zeros(split.n_users)
        self.user_solves_30d[recent.index] = recent.to_numpy()
        last = per_user["ts"].max()
        self.user_idle = np.full(split.n_users, 1e4)
        self.user_idle[last.index] = (split.cutoff - last.to_numpy()) / DAY

        if self.cf:
            self.rp = RatingPopular(30, 100, 300).fit(split, items)
            self.item_rating = meta["rating"].to_numpy(dtype=np.float32)
            fails = tr.groupby("item")["fails"].mean()
            self.item_fails = np.zeros(split.n_items)
            self.item_fails[fails.index] = fails.to_numpy()
            # How far above or below their own level the user's last 20 solves were.
            last20 = tr.sort_values("ts").groupby("user").tail(20)
            gap = self.item_rating[last20["item"].to_numpy()] - last20["user_rating"].to_numpy()
            mean_gap = last20.assign(gap=gap).groupby("user")["gap"].mean()
            self.user_gap = np.zeros(split.n_users)
            self.user_gap[mean_gap.index] = np.nan_to_num(mean_gap.to_numpy())
        else:
            diff = meta["difficulty"].to_numpy()
            self.item_diff = np.select([diff == "Easy", diff == "Medium"], [1, 2], 3).astype(np.float32)
            self.item_ac = meta["ac_rate"].fillna(0).to_numpy(dtype=np.float32)
            d = self.item_diff[tr["item"].to_numpy()]
            hard = tr.assign(h=(d == 3), lvl=d).groupby("user")
            self.user_hard = np.zeros(split.n_users)
            self.user_hard[hard["h"].mean().index] = hard["h"].mean().to_numpy()
            self.user_lvl = np.full(split.n_users, 2.0)
            self.user_lvl[hard["lvl"].mean().index] = hard["lvl"].mean().to_numpy()
        self.features = FEATURES_COMMON + (FEATURES_CF if self.cf else FEATURES_LH)
        self.seq = None
        if self.sasrec:
            from .sasrec import SASRec
            self.seq = SASRec(**self.sasrec, verbose=False).fit(split, items)
            self.features = self.features + FEATURES_SEQ
        if self.verbose:
            print(f"    prepared features in {time.time() - t0:.0f}s", flush=True)
        return self

    def _candidates_and_features(self, users):
        """For a batch of users: candidate item ids (n, C) and their feature tensor (n, C, F)."""
        n, N = len(users), self.n_items
        seen = self.seen[users].toarray() > 0
        ease = self.ease.score(users)
        pop30 = np.broadcast_to(self.pop[30], (n, N))
        sources = [ease, pop30, np.broadcast_to(self.pop[None], (n, N))]
        if self.cf:
            rp = self.rp.score(users)
            sources.append(rp)
        if self.seq is not None:
            seq = self.seq.score(users)
            sources.append(seq)
        C = self.n_candidates
        picks = []
        for s in sources:
            s = np.where(seen, -np.inf, s)
            picks.append(np.argpartition(-s, C, axis=1)[:, :C])
        cand = np.concatenate(picks, axis=1)
        # Deduplicate per row, padding repeats with an item the user has seen (masked out later).
        cand = np.sort(cand, axis=1)
        dup = np.zeros_like(cand, dtype=bool)
        dup[:, 1:] = cand[:, 1:] == cand[:, :-1]
        take = lambda m: np.take_along_axis(m, cand, axis=1)
        f = {
            "pop_7d": self.pop[7][cand], "pop_30d": self.pop[30][cand], "pop_90d": self.pop[90][cand],
            "pop_all": self.pop[None][cand], "item_age_days": self.item_age[cand],
            "item_solvers_share_recent": self.recent_share[cand],
            "ease": take(ease), "ease_rank": take(_ranks(np.where(seen, -np.inf, ease))),
            "pop30_rank": take(_ranks(np.where(seen, -np.inf, pop30))),
            "item_n_tags": self.item_n_tags[cand],
            "user_solves": np.repeat(self.user_solves[users][:, None], cand.shape[1], 1),
            "user_solves_30d": np.repeat(self.user_solves_30d[users][:, None], cand.shape[1], 1),
            "user_days_idle": np.repeat(self.user_idle[users][:, None], cand.shape[1], 1),
        }
        aff = np.einsum("nt,nct->nc", self.user_tags[users], self.item_tags[cand])
        f["tag_affinity"] = aff / np.maximum(self.item_n_tags[cand], 1)
        f["tag_affinity_max"] = (self.user_tags[users][:, None, :] * self.item_tags[cand]).max(-1)
        if self.cf:
            level = self.rp.level[users][:, None]
            rating = self.item_rating[cand]
            f.update({"rp": take(rp), "rp_rank": take(_ranks(np.where(seen, -np.inf, rp))), "item_rating": rating,
                      "rating_gap": rating - level, "rating_gap_abs": np.abs(rating - level),
                      "user_level": np.repeat(level, cand.shape[1], 1), "item_mean_fails": self.item_fails[cand],
                      "user_recent_rating_gap": np.repeat(self.user_gap[users][:, None], cand.shape[1], 1)})
        else:
            f.update({"item_difficulty": self.item_diff[cand], "item_ac_rate": self.item_ac[cand],
                      "user_share_hard": np.repeat(self.user_hard[users][:, None], cand.shape[1], 1),
                      "difficulty_gap": self.item_diff[cand] - self.user_lvl[users][:, None]})
        if self.seq is not None:
            f["sasrec"] = take(seq)
            f["sasrec_rank"] = take(_ranks(np.where(seen, -np.inf, seq)))
        X = np.stack([f[k] for k in self.features], axis=-1).astype(np.float32)
        valid = ~dup & ~take(seen)
        return cand, X, valid

    # ---------- stage 2: learn the ranking on a split's targets ----------
    def fit(self, split, items, batch=1024, max_rows=6_000_000):
        """Prepares features on split.train and trains the ranker on split.targets."""
        from sklearn.ensemble import HistGradientBoostingClassifier
        self.prepare(split, items)
        t = time.time()
        users = np.array(sorted(split.targets))
        rng = np.random.default_rng(42)
        Xs, ys, groups = [], [], []
        for start in range(0, len(users), batch):
            chunk = users[start:start + batch]
            cand, X, valid = self._candidates_and_features(chunk)
            y = np.zeros(cand.shape, dtype=np.int8)
            for r, u in enumerate(chunk):
                y[r] = np.isin(cand[r], split.targets[u])
            # Keep every positive and a sample of negatives, so training fits in memory.
            keep = valid & ((y == 1) | (rng.random(cand.shape) < 0.25))
            Xs.append(X[keep]); ys.append(y[keep]); groups.append(np.repeat(chunk, keep.sum(1)))
        X, y = np.concatenate(Xs), np.concatenate(ys)
        if len(y) > max_rows:
            idx = rng.choice(len(y), max_rows, replace=False)
            X, y = X[idx], y[idx]
        self.candidate_recall = float(y.sum()) / sum(min(len(v), 5) for v in split.targets.values())
        self.clf = HistGradientBoostingClassifier(max_iter=self.max_iter, learning_rate=self.learning_rate,
                                                  max_leaf_nodes=self.max_leaf_nodes, early_stopping=True,
                                                  validation_fraction=0.1, random_state=42)
        self.clf.fit(X, y)
        if self.verbose:
            print(f"    trained on {len(y):,} rows ({y.mean():.2%} positive, candidates hold "
                  f"{self.candidate_recall:.1%} of targets) in {time.time() - t:.0f}s", flush=True)
        return self

    def score(self, users):
        cand, X, valid = self._candidates_and_features(users)
        p = self.clf.predict_proba(X.reshape(-1, X.shape[-1]))[:, 1].reshape(cand.shape)
        out = np.full((len(users), self.n_items), -1e9, dtype=np.float32)
        p = np.where(valid, p, -1e9)
        np.put_along_axis(out, cand, p.astype(np.float32), axis=1)
        # Duplicates in cand write the same item twice; the valid copy must win.
        np.maximum.at(out, (np.repeat(np.arange(len(users)), cand.shape[1]), cand.ravel()), p.ravel().astype(np.float32))
        return out
