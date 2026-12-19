"""Stage 3: difficulty prediction, skill profiles and weakness patterns from Codeforces attempts.

Everything works on attempt rows, the same shape the app stores for a linked Codeforces handle
(server/src/services/codeforces.js, summarize): one row per user and problem with when it was
first tried, whether and when it was accepted, and the failed verdicts before that.
"""
import numpy as np
import pandas as pd

from .data import DATA, PROCESSED

# Same map as server/src/services/codeforces.js (a test checks they match).
TOPICS = {
    "greedy": "Greedy", "math": "Math", "implementation": "Simulation", "dp": "Dynamic Programming",
    "brute force": "Enumeration", "binary search": "Binary Search", "sortings": "Sorting",
    "graphs": "Graph Theory", "dfs and similar": "Depth-First Search", "trees": "Tree",
    "number theory": "Number Theory", "combinatorics": "Combinatorics", "strings": "String",
    "bitmasks": "Bit Manipulation", "two pointers": "Two Pointers", "geometry": "Geometry",
    "dsu": "Union-Find", "divide and conquer": "Divide and Conquer", "interactive": "Interactive",
    "games": "Game Theory", "shortest paths": "Shortest Path", "probabilities": "Probability and Statistics",
    "hashing": "Hash Function", "matrices": "Matrix", "string suffix structures": "Suffix Array",
}
TOPIC_NAMES = sorted(set(TOPICS.values()))
VERDICTS = ["WRONG_ANSWER", "TIME_LIMIT_EXCEEDED", "RUNTIME_ERROR", "MEMORY_LIMIT_EXCEEDED", "COMPILATION_ERROR"]
FAIL_COLS = [f"fail_{v}" for v in VERDICTS] + ["fail_OTHER"]
IGNORED = {"TESTING", "SKIPPED", "PARTIAL"}  # as in the app: not attempts that failed
DIFFICULTIES = ["Easy", "Medium", "Hard"]


def difficulty_of(rating):
    """Same bands as the app: Easy below 1200, Medium 1200-1899, Hard 1900 and up."""
    return pd.cut(rating, [-np.inf, 1199, 1899, np.inf], labels=DIFFICULTIES)


def attempts():
    """One row per user and problem from the 17.6M submissions, cached as parquet.

    Columns: user (int), problem, t (first try, Unix s), solved (bool), solved_t, rating, topics
    (list of topic names), and one count per failed verdict before the first accept.
    """
    cached = PROCESSED / "cf_attempts.parquet"
    if cached.exists():
        return pd.read_parquet(cached)
    subs = pd.read_csv(
        DATA / "codeforces" / "submissions.csv",
        usecols=["handle", "id_of_submission_task", "verdict", "time"],
        dtype={"handle": "category", "id_of_submission_task": "category", "verdict": "category", "time": "int64"},
        engine="pyarrow",
    ).rename(columns={"handle": "user", "id_of_submission_task": "problem"})
    subs = subs[~subs["verdict"].isin(IGNORED)].sort_values("time", kind="stable")
    meta = pd.read_csv(DATA / "codeforces" / "problems.csv", dtype={"problem_id": str, "tags": str})
    subs = subs[subs["problem"].isin(set(meta["problem_id"]))]
    subs["user"] = subs["user"].cat.codes.astype(np.int32)
    subs["problem"] = subs["problem"].astype(str)

    ok = subs["verdict"] == "OK"
    keys = ["user", "problem"]
    first_try = subs.groupby(keys, sort=False)["time"].min().rename("t")
    first_ok = subs[ok].groupby(keys, sort=False)["time"].min().rename("solved_t")
    rows = pd.concat([first_try, first_ok], axis=1).reset_index()
    # Failed verdicts before the first accept (all of them if never accepted).
    fails = subs[~ok].merge(rows[keys + ["solved_t"]], on=keys)
    fails = fails[fails["solved_t"].isna() | (fails["time"] < fails["solved_t"])]
    verdict = fails["verdict"].astype(str).where(fails["verdict"].isin(VERDICTS), "OTHER")
    counts = pd.crosstab([fails["user"], fails["problem"]], "fail_" + verdict)
    rows = rows.join(counts, on=keys)
    for c in FAIL_COLS:
        rows[c] = rows[c].fillna(0).astype(np.int16) if c in rows else np.int16(0)
    rows["solved"] = rows["solved_t"].notna()

    meta["topics"] = meta["tags"].fillna("").map(lambda s: sorted({TOPICS[t] for t in s.split("|") if t in TOPICS}))
    rows = rows.merge(meta[["problem_id", "rating", "topics"]], left_on="problem", right_on="problem_id").drop(columns="problem_id")
    rows = rows[["user", "problem", "t", "solved", "solved_t", "rating", "topics"] + FAIL_COLS]
    rows = rows.sort_values(["user", "t"], kind="stable").reset_index(drop=True)
    rows.to_parquet(cached, index=False)
    return rows


def from_app_rows(rows):
    """The app's rows ({id, rating, topics, firstAt, solvedAt, failed: [verdicts]}) as attempt rows."""
    out = []
    for r in rows:
        failed = pd.Series(r.get("failed") or [], dtype=str)
        known = failed.where(failed.isin(VERDICTS), "OTHER")
        counts = known.value_counts()
        out.append({
            "user": 0, "problem": r["id"],
            "t": pd.Timestamp(r["firstAt"]).timestamp(),
            "solved": bool(r.get("solvedAt")),
            "solved_t": pd.Timestamp(r["solvedAt"]).timestamp() if r.get("solvedAt") else np.nan,
            "rating": r.get("rating"),
            "topics": [t for t in r.get("topics") or [] if t in TOPIC_NAMES],
            **{f"fail_{v}": int(counts.get(v, 0)) for v in VERDICTS + ["OTHER"]},
        })
    cols = ["user", "problem", "t", "solved", "solved_t", "rating", "topics"] + FAIL_COLS
    df = pd.DataFrame(out, columns=cols)
    df["rating"] = pd.to_numeric(df["rating"], errors="coerce")
    return df.sort_values("t", kind="stable").reset_index(drop=True)


def topic_matrix(topics):
    """Rows x TOPIC_NAMES, 1 where the problem has that topic."""
    index = {name: i for i, name in enumerate(TOPIC_NAMES)}
    m = np.zeros((len(topics), len(TOPIC_NAMES)), dtype=np.float32)
    for row, names in enumerate(topics):
        for name in names:
            m[row, index[name]] = 1
    return m


# ---------- Difficulty prediction ----------

FEATURES = (["rating", "n_topics", "h_tried", "h_solved", "h_solve_rate", "h_fail_rate",
             "h_recent", "h_max", "gap_recent", "gap_max", "h_topic_solved", "h_topic_rate"]
            + [f"is_{n}" for n in TOPIC_NAMES])


def features(rows):
    """What was known about the user when each problem was first tried, plus the problem itself.

    rows must be sorted by user, then t. Every history feature only uses earlier rows of the same
    user (shifted cumulative sums), so a row never sees its own outcome.
    shortcut: an earlier row counts as solved even if its accept came after this row's first try,
    a small look-ahead; ordering by accept time would remove it.
    """
    user = rows["user"].to_numpy()
    g = pd.Series(user)
    solved = rows["solved"].to_numpy(dtype=np.float32)
    fails = rows[FAIL_COLS].sum(axis=1).to_numpy(dtype=np.float32)
    rating = rows["rating"].to_numpy(dtype=np.float32)

    def before(values):
        """Per-user cumulative sum of earlier rows only."""
        v = pd.Series(values)
        return (v.groupby(user).cumsum() - v).to_numpy(dtype=np.float32)

    out = pd.DataFrame({"rating": rating})
    T = topic_matrix(rows["topics"])
    out["n_topics"] = T.sum(axis=1)
    out["h_tried"] = g.groupby(user).cumcount().to_numpy(dtype=np.float32)
    out["h_solved"] = before(solved)
    out["h_solve_rate"] = out["h_solved"] / np.maximum(out["h_tried"], 1)
    subs = before(fails + solved)
    out["h_fail_rate"] = before(fails) / np.maximum(subs, 1)

    # Rating level: mean of the last 20 solved rated problems, and the highest solved so far.
    solved_rating = pd.Series(np.where((solved > 0) & ~np.isnan(rating), rating, np.nan))
    last20 = solved_rating.groupby(user).transform(lambda s: s.dropna().rolling(20, min_periods=1).mean().reindex(s.index))
    out["h_recent"] = last20.groupby(user).ffill().groupby(user).shift(1).to_numpy(dtype=np.float32)
    out["h_max"] = solved_rating.groupby(user).cummax().groupby(user).ffill().groupby(user).shift(1).to_numpy(dtype=np.float32)
    out["gap_recent"] = out["rating"] - out["h_recent"]
    out["gap_max"] = out["rating"] - out["h_max"]

    # The user's earlier record on this problem's topics.
    topic_solved = pd.DataFrame(T * solved[:, None]).groupby(user).cumsum().to_numpy() - T * solved[:, None]
    topic_tried = pd.DataFrame(T).groupby(user).cumsum().to_numpy() - T
    n = np.maximum(out["n_topics"].to_numpy(), 1)
    out["h_topic_solved"] = (T * topic_solved).sum(axis=1) / n
    out["h_topic_rate"] = (T * topic_solved).sum(axis=1) / np.maximum((T * topic_tried).sum(axis=1), 1)
    for i, name in enumerate(TOPIC_NAMES):
        out[f"is_{name}"] = T[:, i]
    return out[FEATURES].astype(np.float32)


def candidate_features(history, problems):
    """features() for problems the user has not tried yet, as if tried now, from one user's history
    (sorted by t). Same numbers as appending each problem to the history (a test checks it)."""
    dummy = pd.DataFrame([{"user": 0, "problem": "", "t": np.inf, "solved": False, "solved_t": np.nan,
                           "rating": np.nan, "topics": [], **{c: 0 for c in FAIL_COLS}}])
    rows = pd.concat([history.assign(user=0), dummy], ignore_index=True) if len(history) else dummy
    state = features(rows).iloc[-1]
    T_hist = topic_matrix(history["topics"]) if len(history) else np.zeros((0, len(TOPIC_NAMES)), np.float32)
    solved = history["solved"].to_numpy(dtype=np.float32) if len(history) else np.zeros(0, np.float32)
    topic_solved, topic_tried = (T_hist * solved[:, None]).sum(axis=0), T_hist.sum(axis=0)

    T = topic_matrix([p.get("topics") or [] for p in problems])
    out = pd.DataFrame({"rating": pd.to_numeric(pd.Series([p.get("rating") for p in problems]), errors="coerce").to_numpy(dtype=np.float32)})
    out["n_topics"] = T.sum(axis=1)
    for col in ["h_tried", "h_solved", "h_solve_rate", "h_fail_rate", "h_recent", "h_max"]:
        out[col] = state[col]
    out["gap_recent"] = out["rating"] - out["h_recent"]
    out["gap_max"] = out["rating"] - out["h_max"]
    n = np.maximum(out["n_topics"].to_numpy(), 1)
    out["h_topic_solved"] = (T * topic_solved).sum(axis=1) / n
    out["h_topic_rate"] = (T * topic_solved).sum(axis=1) / np.maximum((T * topic_tried).sum(axis=1), 1)
    for i, name in enumerate(TOPIC_NAMES):
        out[f"is_{name}"] = T[:, i]
    return out[FEATURES].astype(np.float32)


# ---------- Skill profiles ----------

PROFILE = TOPIC_NAMES + DIFFICULTIES


def profile_vector(topic_counts, difficulty_counts):
    """Share of solves per topic and per difficulty: what a user's practice is made of."""
    t = np.array([topic_counts.get(n, 0) for n in TOPIC_NAMES], dtype=np.float64)
    d = np.array([difficulty_counts.get(n, 0) for n in DIFFICULTIES], dtype=np.float64)
    return np.concatenate([t / max(t.sum(), 1), d / max(d.sum(), 1)])


# ---------- Weakness patterns ----------

GAP_BANDS = [-np.inf, -200, 0, 200, 400, np.inf]
GAP_LABELS = ["well below", "below", "at", "above", "well above"]


def gap_band(gap):
    """How far a problem's rating is from the user's level; 'unknown' without one."""
    return pd.Series(pd.cut(gap, GAP_BANDS, labels=GAP_LABELS)).astype(object).fillna("unknown").to_numpy()


def pattern_counts(rows, feats):
    """Long table: per row, topic ('All' plus each of its topics), verdict, gap band,
    submissions made and failures with that verdict."""
    subs = rows[FAIL_COLS].sum(axis=1) + rows["solved"].astype(int)
    base = pd.DataFrame({"band": gap_band(feats["gap_recent"].to_numpy()), "subs": subs.to_numpy(), "topics": rows["topics"].to_numpy()})
    for v in VERDICTS:
        base[v] = rows[f"fail_{v}"].to_numpy()
    base["topics"] = base["topics"].map(lambda ts: ["All", *ts])
    long = base.explode("topics").rename(columns={"topics": "topic"})
    return long.melt(id_vars=["topic", "band", "subs"], value_vars=VERDICTS, var_name="verdict", value_name="fails")


def baseline_sums(rows, feats):
    """Submissions and failures per gap band, overall and per topic, for one chunk of rows.
    Summed over chunks, failures / submissions is the population's rate per submission."""
    bands = gap_band(feats["gap_recent"].to_numpy())
    subs = (rows[FAIL_COLS].sum(axis=1) + rows["solved"].astype(int)).to_numpy(dtype=np.float64)
    T = topic_matrix(rows["topics"]).astype(np.float64)
    out = {}
    for band in GAP_LABELS + ["unknown"]:
        m = bands == band
        out[("subs", band)] = np.concatenate([[subs[m].sum()], T[m].T @ subs[m]])
        for v in VERDICTS:
            f = rows[f"fail_{v}"].to_numpy(dtype=np.float64)[m]
            out[(v, band)] = np.concatenate([[f.sum()], T[m].T @ f])
    return out


def baseline_rates(sums, min_subs=1000):
    """{(topic, verdict, band): rate}; a topic needs min_subs submissions in a band, else 'All' is used."""
    names = ["All"] + TOPIC_NAMES
    rates = {}
    for band in GAP_LABELS + ["unknown"]:
        subs = sums[("subs", band)]
        for v in VERDICTS:
            for i, topic in enumerate(names):
                if subs[i] >= min_subs:
                    rates[(topic, v, band)] = float(sums[(v, band)][i] / subs[i])
    return rates


def detect_patterns(user_long, baseline, min_fails=8, min_ratio=1.5, min_z=3.0):
    """Topic and verdict pairs where the user fails far more than users facing problems at the
    same distance from their level. baseline: {(topic, verdict, band): rate per submission}.
    The thresholds were checked in train_skills.py: patterns found this way hold up later more often than chance."""
    df = user_long.copy()
    df["rate"] = [baseline.get((t, v, b), baseline.get(("All", v, b), 0.0)) for t, v, b in zip(df["topic"], df["verdict"], df["band"])]
    df["expected"] = df["subs"] * df["rate"]
    agg = df.groupby(["topic", "verdict"]).agg(fails=("fails", "sum"), expected=("expected", "sum"), subs=("subs", "sum")).reset_index()
    agg["ratio"] = agg["fails"] / agg["expected"].clip(lower=1e-9)
    agg["z"] = (agg["fails"] - agg["expected"]) / np.sqrt(agg["expected"].clip(lower=1e-9))
    found = agg[(agg["fails"] >= min_fails) & (agg["ratio"] >= min_ratio) & (agg["z"] >= min_z)]
    return found.sort_values("z", ascending=False)
