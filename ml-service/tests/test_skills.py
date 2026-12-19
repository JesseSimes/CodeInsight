"""Stage 3 code on small made-up data (no dataset needed)."""
import re
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

from codeinsight_ml import skills as S

ROOT = Path(__file__).resolve().parents[2]


def row(problem, t, solved, rating, topics, wa=0, tle=0, user=0):
    return {"user": user, "problem": problem, "t": t, "solved": solved, "solved_t": t + 1 if solved else np.nan,
            "rating": rating, "topics": topics, **{c: 0 for c in S.FAIL_COLS},
            "fail_WRONG_ANSWER": wa, "fail_TIME_LIMIT_EXCEEDED": tle}


class Skills(unittest.TestCase):
    def test_topic_map_matches_the_app(self):
        js = (ROOT / "server" / "src" / "services" / "codeforces.js").read_text(encoding="utf-8")
        pairs = dict(re.findall(r'"([a-z0-9 -]+)": "([A-Za-z()\- ]+)"', js.split("const TOPICS = {")[1].split("}")[0]))
        self.assertEqual(pairs, S.TOPICS)

    def test_history_features_only_look_back(self):
        rows = pd.DataFrame([
            row("1A", 1, True, 1000, ["Math"]),
            row("1B", 2, False, 1500, ["Math", "Greedy"], wa=3),
            row("1C", 3, True, 1200, ["Greedy"], wa=1),
            row("2A", 1, True, 800, [], user=1),
        ])
        f = S.features(rows)
        self.assertEqual(f["h_tried"].tolist(), [0, 1, 2, 0])
        self.assertEqual(f["h_solved"].tolist(), [0, 1, 1, 0])
        self.assertTrue(np.isnan(f["h_recent"][0]))
        self.assertEqual(f["h_recent"][2], 1000)  # only 1A was solved before 1C
        self.assertEqual(f["gap_recent"][1], 500)
        self.assertAlmostEqual(f["h_fail_rate"][2], 3 / 4)  # 1A: 1 accepted submission, 1B: 3 failed
        self.assertEqual(f["h_topic_rate"][1], 1.0)  # Math: 1 of 1 solved; Greedy untried
        self.assertTrue(np.isnan(f["h_recent"][3]))  # user 1 sees nothing of user 0

    def test_candidate_features_match_appending_the_problem(self):
        rng = np.random.default_rng(0)
        topics = [["Math"], ["Greedy", "Math"], [], ["Dynamic Programming"]]
        hist = pd.DataFrame([row(f"{i}A", i, bool(rng.random() < .7), float(rng.integers(8, 20) * 100),
                                 topics[i % 4], wa=int(rng.integers(0, 3))) for i in range(40)])
        cand = {"id": "99Z", "rating": 1700, "topics": ["Math", "Dynamic Programming"]}
        appended = pd.concat([hist, pd.DataFrame([row("99Z", 100, False, 1700, cand["topics"])])], ignore_index=True)
        np.testing.assert_allclose(S.features(appended).iloc[-1].to_numpy(),
                                   S.candidate_features(hist, [cand]).iloc[0].to_numpy(), equal_nan=True)

    def test_app_rows_convert(self):
        rows = S.from_app_rows([
            {"id": "5B", "rating": None, "topics": ["Math", "Not A Topic"], "firstAt": "2026-01-02T00:00:00Z",
             "solvedAt": None, "failed": ["WRONG_ANSWER", "IDLENESS_LIMIT_EXCEEDED"]},
            {"id": "5A", "rating": 900, "topics": [], "firstAt": "2026-01-01T00:00:00Z",
             "solvedAt": "2026-01-01T01:00:00Z", "failed": []},
        ])
        self.assertEqual(rows["problem"].tolist(), ["5A", "5B"])  # oldest first
        self.assertEqual(rows.loc[1, "topics"], ["Math"])
        self.assertEqual((rows.loc[1, "fail_WRONG_ANSWER"], rows.loc[1, "fail_OTHER"]), (1, 1))
        self.assertTrue(rows.loc[0, "solved"])

    def test_patterns_flag_a_verdict_far_above_the_baseline(self):
        # Baseline: TLE on 5% of submissions everywhere. This user: 10 TLE in 20 DP submissions.
        rates = {(t, v, b): (0.05 if v == "TIME_LIMIT_EXCEEDED" else 0.2)
                 for t in ["All"] + S.TOPIC_NAMES for v in S.VERDICTS for b in S.GAP_LABELS + ["unknown"]}
        rows = pd.DataFrame([row(f"{i}A", i, True, 1500, ["Dynamic Programming"], tle=1) for i in range(10)]
                            + [row(f"{i}B", 20 + i, True, 1500, ["Math"]) for i in range(10)])
        found = S.detect_patterns(S.pattern_counts(rows, S.features(rows)), rates)
        top = found.iloc[0]
        self.assertEqual((top["topic"], top["verdict"], top["fails"]), ("Dynamic Programming", "TIME_LIMIT_EXCEEDED", 10))
        self.assertAlmostEqual(top["expected"], 20 * 0.05)
        self.assertNotIn("WRONG_ANSWER", set(found["verdict"]))  # no wrong answers at all

    def test_profile_vector_is_shares(self):
        v = S.profile_vector({"Math": 3, "Greedy": 1}, {"Easy": 1, "Hard": 3})
        n = len(S.TOPIC_NAMES)
        self.assertAlmostEqual(v[S.TOPIC_NAMES.index("Math")], 0.75)
        self.assertAlmostEqual(v[n + 2], 0.75)
        self.assertAlmostEqual(v[:n].sum(), 1)


if __name__ == "__main__":
    unittest.main()
