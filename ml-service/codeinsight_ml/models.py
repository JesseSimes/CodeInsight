"""Recommenders. Each has fit(split, items) and score(users) -> (len(users), n_items) array; higher is better.

Baselines (no learning): Popular, RatingPopular, AppRules (the app's own rule-based logic).
Learned: ItemKNN, EASE, ALS. SASRec (a sequence model on the GPU) is in sasrec.py.
"""
import re
from pathlib import Path

import numpy as np
import scipy.sparse as sp

from .evaluate import matrix

DAY = 86400
YEAR = 365 * DAY


def _recency_profile(split, halflife_days):
    """Users x items matrix where each solve counts less the older it is at the cutoff."""
    if not halflife_days:
        return matrix(split.train, split.n_users, split.n_items)
    age = (split.cutoff - split.train["ts"].to_numpy()) / DAY
    return matrix(split.train, split.n_users, split.n_items, weight=0.5 ** (age / halflife_days))


class Popular:
    """The most solved problems, all time or in the last `window_days` before the cutoff."""

    def __init__(self, window_days=None):
        self.window_days = window_days

    def fit(self, split, items):
        train = split.train
        if self.window_days:
            train = train[train["ts"] >= split.cutoff - self.window_days * DAY]
        self.pop = np.bincount(train["item"], minlength=split.n_items).astype(np.float32)
        return self

    def score(self, users):
        return np.broadcast_to(self.pop, (len(users), len(self.pop))).copy()


class RatingPopular:
    """Codeforces only: recently popular problems close to the user's rating plus a step up."""

    def __init__(self, window_days=90, step=100, width=200):
        self.window_days, self.step, self.width = window_days, step, width

    def fit(self, split, items):
        recent = split.train[split.train["ts"] >= split.cutoff - self.window_days * DAY]
        self.log_pop = np.log1p(np.bincount(recent["item"], minlength=split.n_items)).astype(np.float32)
        last = split.train.sort_values("ts").groupby("user")["user_rating"].last()
        self.level = np.full(split.n_users, np.nan, dtype=np.float32)
        self.level[last.index.to_numpy()] = last.to_numpy()
        self.level = np.nan_to_num(self.level, nan=np.nanmedian(self.level))
        rating = items.set_index("item").reindex(range(split.n_items))["rating"].to_numpy(dtype=np.float32)
        self.rating = np.nan_to_num(rating, nan=-1e4)  # unrated problems end up far from everyone
        return self

    def score(self, users):
        target = (self.level[users] + self.step)[:, None]
        return self.log_pop[None, :] - 0.5 * ((self.rating[None, :] - target) / self.width) ** 2


def _taxonomy():
    """The app's topic prerequisite tree, read from the server so both stay the same."""
    js = (Path(__file__).resolve().parents[2] / "server/src/graph/taxonomy.js").read_text(encoding="utf-8")
    return re.findall(r'\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]', js)


class AppRules:
    """The app's current rule-based recommendations (server/src/services/insights.js), ported.

    Topic score = sum of difficulty weights (easy 1, medium 2, hard 3), halved per year of age.
    Learn-next topics = weak core topics whose prerequisites are all in place, most unlocks first.
    Picks per topic: target difficulty first (easy if untouched, else medium), fewest tags, then
    acceptance. Codeforces has no prerequisite tree, so there the weakest of the 15 most common
    tags are used, and the target is the user's rating plus 100.
    """

    def __init__(self, topics=5, per_topic=10):
        self.topics, self.per_topic = topics, per_topic

    def fit(self, split, items):
        self.n_items = split.n_items
        items = items.set_index("item").reindex(range(split.n_items))
        self.tags = [t.split("|") if isinstance(t, str) and t else [] for t in items["tags"]]
        self.n_tags = np.array([len(t) for t in self.tags])
        self.codeforces = "rating" in items
        if self.codeforces:
            r = items["rating"].to_numpy(dtype=float)
            self.rating = np.nan_to_num(r, nan=-1e4)
            weight = np.where(r < 1400, 1, np.where(r < 2000, 2, 3))
            self.popularity = np.bincount(split.train["item"], minlength=split.n_items)
            counts = {}
            for t in self.tags:
                for x in t:
                    counts[x] = counts.get(x, 0) + 1
            self.core = [t for t, _ in sorted(counts.items(), key=lambda kv: -kv[1])[:15]]
            self.parents = {}
            last = split.train.sort_values("ts").groupby("user")["user_rating"].last()
            self.level = last.reindex(range(split.n_users)).fillna(last.median()).to_numpy()
        else:
            self.difficulty = items["difficulty"].to_numpy()
            weight = np.select([self.difficulty == "Easy", self.difficulty == "Medium"], [1, 2], 3)
            self.ac_rate = items["ac_rate"].fillna(0).to_numpy()
            pairs = _taxonomy()
            self.core = list(dict.fromkeys([p for pair in pairs for p in pair]))
            self.parents, self.children = {}, {}
            for a, b in pairs:
                self.parents.setdefault(b, []).append(a)
                self.children.setdefault(a, []).append(b)
        self.weight = weight
        self.by_tag = {}
        for i, t in enumerate(self.tags):
            for x in t:
                self.by_tag.setdefault(x, []).append(i)
        self.by_tag = {k: np.array(v) for k, v in self.by_tag.items()}
        # Each user's solves with their fade factor at the cutoff.
        train = split.train
        fade = 0.5 ** ((split.cutoff - train["ts"].to_numpy()) / YEAR)
        self.user_solves = {}
        for u, i, f in zip(train["user"].to_numpy(), train["item"].to_numpy(), fade):
            self.user_solves.setdefault(u, []).append((i, f))
        return self

    def _descendants(self, name):
        seen, queue = set(), [name]
        while queue:
            for c in self.children.get(queue.pop(), []):
                if c not in seen:
                    seen.add(c)
                    queue.append(c)
        return seen

    def _ranked(self, u):
        score = {}
        for i, f in self.user_solves.get(u, []):
            for t in self.tags[i]:
                score[t] = score.get(t, 0) + self.weight[i] * f
        low = lambda t: score.get(t, 0) < 4  # "none" or "weak" in the app
        if self.codeforces:
            focus = sorted(self.core, key=lambda t: score.get(t, 0))[: self.topics]
        else:
            ready = [t for t in self.core if low(t) and all(not low(p) for p in self.parents.get(t, []))]
            focus = sorted(ready, key=lambda t: -sum(low(d) for d in self._descendants(t)))[: self.topics]
        solved = {i for i, _ in self.user_solves.get(u, [])}
        lists = []
        for t in focus:
            cand = np.array([i for i in self.by_tag.get(t, []) if i not in solved], dtype=int)
            if not len(cand):
                continue
            if self.codeforces:
                key = np.lexsort((-self.popularity[cand], self.n_tags[cand], np.abs(self.rating[cand] - self.level[u] - 100)))
            else:
                target = "Easy" if score.get(t, 0) == 0 else "Medium"
                key = np.lexsort((-self.ac_rate[cand], self.n_tags[cand], self.difficulty[cand] != target))
            lists.append(cand[key][: self.per_topic])
        # Round-robin across topics, like the app's "learn next" list: each topic's best pick first.
        order = [x for group in zip(*[np.pad(l, (0, self.per_topic - len(l)), constant_values=-1) for l in lists]) for x in group]
        return [i for i in dict.fromkeys(order) if i >= 0]

    def score(self, users):
        out = np.zeros((len(users), self.n_items), dtype=np.float32)
        for row, u in enumerate(users):
            ranked = self._ranked(u)
            out[row, ranked] = np.arange(len(ranked), 0, -1, dtype=np.float32)
        return out


class ItemKNN:
    """Item-to-item cosine similarity: "people who solved this also solved...".
    The user's recent solves weigh more (halflife_days)."""

    def __init__(self, shrink=10, halflife_days=None, neighbors=200):
        self.shrink, self.halflife_days, self.neighbors = shrink, halflife_days, neighbors

    def fit(self, split, items):
        X = matrix(split.train, split.n_users, split.n_items)
        co = (X.T @ X).toarray().astype(np.float32)
        norm = np.sqrt(np.diag(co))
        sim = co / (np.outer(norm, norm) + self.shrink + 1e-9)
        np.fill_diagonal(sim, 0)
        if self.neighbors and self.neighbors < sim.shape[0]:  # keep each item's closest neighbours only
            cut = np.partition(sim, -self.neighbors, axis=0)[-self.neighbors]
            sim[sim < cut[None, :]] = 0
        self.sim = sim
        self.profile = _recency_profile(split, self.halflife_days)
        return self

    def score(self, users):
        return np.asarray(self.profile[users] @ self.sim)


class EASE:
    """Embarrassingly Shallow Autoencoder (Steck, 2019): an item-item weight matrix learned in
    closed form with one matrix inverse. A strong, simple baseline for this kind of data."""

    def __init__(self, lam=500.0, halflife_days=None):
        self.lam, self.halflife_days = lam, halflife_days

    def fit(self, split, items):
        X = matrix(split.train, split.n_users, split.n_items)
        G = (X.T @ X).toarray().astype(np.float64)
        G[np.diag_indices_from(G)] += self.lam
        P = np.linalg.inv(G)
        B = P / (-np.diag(P))
        np.fill_diagonal(B, 0)
        self.B = B.astype(np.float32)
        self.profile = _recency_profile(split, self.halflife_days)
        return self

    def score(self, users):
        return np.asarray(self.profile[users] @ self.B)


class ALS:
    """Matrix factorization for implicit feedback (Hu, Koren & Volinsky, 2008), via `implicit`."""

    def __init__(self, factors=128, regularization=0.05, alpha=10.0, iterations=20, halflife_days=None):
        self.factors, self.regularization, self.alpha = factors, regularization, alpha
        self.iterations, self.halflife_days = iterations, halflife_days

    def fit(self, split, items):
        from implicit.cpu.als import AlternatingLeastSquares
        from threadpoolctl import threadpool_limits
        X = _recency_profile(split, self.halflife_days).tocsr()
        self.model = AlternatingLeastSquares(factors=self.factors, regularization=self.regularization, alpha=self.alpha,
                                             iterations=self.iterations, random_state=42)
        with threadpool_limits(1, "blas"):  # implicit runs its own threads; nested BLAS threads slow it down
            self.model.fit(X, show_progress=False)
        return self

    def score(self, users):
        return self.model.user_factors[users] @ self.model.item_factors.T
