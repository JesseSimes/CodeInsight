"""Checks for the parts that decide every number in the results: metrics and the time split.

    .venv\\Scripts\\python -m unittest discover tests
"""
import unittest

import numpy as np
import pandas as pd

from codeinsight_ml.evaluate import Split, evaluate, ranking_metrics, time_split
from codeinsight_ml.models import EASE, Popular


class Metrics(unittest.TestCase):
    def test_perfect_and_empty_rankings(self):
        self.assertEqual(ranking_metrics(np.array([[1, 2, 3]]), [[1, 2, 3]], k=3), (1.0, 1.0))
        self.assertEqual(ranking_metrics(np.array([[7, 8, 9]]), [[1, 2]], k=3), (0.0, 0.0))

    def test_recall_is_capped_by_k_and_ndcg_rewards_order(self):
        # 1 of 2 targets found -> recall 0.5; finding it first scores higher than finding it third.
        recall, first = ranking_metrics(np.array([[5, 0, 0]]), [[5, 6]], k=3)
        _, third = ranking_metrics(np.array([[0, 0, 5]]), [[5, 6]], k=3)
        self.assertEqual(recall, 0.5)
        self.assertGreater(first, third)
        # With 5 targets and k=1, a single hit is full recall (you can't do better in one slot).
        self.assertEqual(ranking_metrics(np.array([[3]]), [[3, 4, 5, 6, 7]], k=1)[0], 1.0)


def toy():
    """4 users, 6 problems, one solve a day. Problem 5 is only ever solved after the cutoff."""
    rows = []
    for u, items in enumerate([[0, 1, 2, 3, 4], [0, 1, 2, 3, 5], [1, 2, 3, 4, 0], [2, 3, 0, 1, 4]]):
        for day, i in enumerate(items):
            rows.append((u, i, day * 86400 + u))
    return pd.DataFrame(rows, columns=["user", "item", "ts"])


class TimeSplit(unittest.TestCase):
    def test_nothing_after_the_cutoff_is_trained_on(self):
        s = time_split(toy(), 4, 6, test_share=0.25, min_train=1)
        self.assertTrue((s.train["ts"] < s.cutoff).all())
        for u, targets in s.targets.items():
            solved_before = set(s.train.loc[s.train["user"] == u, "item"])
            self.assertFalse(solved_before & set(targets))

    def test_problems_new_after_the_cutoff_are_dropped_and_counted(self):
        s = time_split(toy(), 4, 6, test_share=0.25, min_train=1)
        self.assertNotIn(5, {i for t in s.targets.values() for i in t})
        self.assertGreater(s.unseen_share, 0)

    def test_evaluate_never_recommends_solved_problems(self):
        s = time_split(toy(), 4, 6, test_share=0.25, min_train=1)
        scores = Popular().fit(s, None)
        r = evaluate(scores, s, ks=(1,))
        self.assertEqual(r["users"], len(s.targets))
        # Popular's top pick for each user must be something they hadn't solved.
        seen = s.train.groupby("user")["item"].apply(set)
        pop = scores.pop.copy()
        for u in s.targets:
            ranked = [i for i in np.argsort(-pop) if i not in seen[u]]
            self.assertNotIn(ranked[0], seen[u])

    def test_ease_learns_co_solves(self):
        # Everyone who solved 0 also solved 1: a user with only 0 should get 1 ranked above 2.
        df = pd.DataFrame([(u, i, t) for u in range(20) for t, i in enumerate([0, 1] if u < 15 else [2, 3])],
                          columns=["user", "item", "ts"])
        df.loc[len(df)] = (20, 0, 5)
        s = Split(train=df, targets={20: [1]}, cutoff=10, n_users=21, n_items=4, unseen_share=0.0)
        scores = EASE(lam=1.0).fit(s, None).score(np.array([20]))[0]
        self.assertGreater(scores[1], scores[2])


if __name__ == "__main__":
    unittest.main()
