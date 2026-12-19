"""Turns the raw datasets into one shape: who first solved what, and when.

interactions: user (int), item (int), ts (Unix seconds), one row per user and problem, at the
first accepted solve. items: item (int) plus problem metadata. Both are cached as parquet in
data/processed/, since reading the 869 MB Codeforces CSV takes about a minute.
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PROCESSED = DATA / "processed"


def _k_core(df, min_user, min_item):
    """Drops users and problems with too few solves, repeating until both rules hold together."""
    while True:
        items = df["problem"].value_counts()
        df = df[df["problem"].isin(items[items >= min_item].index)]
        users = df["user_key"].value_counts()
        df = df[df["user_key"].isin(users[users >= min_user].index)]
        if (df["problem"].value_counts() >= min_item).all():
            return df


def _index(df, meta, key):
    """Gives users and problems dense integer ids (0..n-1), which matrices and embeddings need."""
    df = df.copy()
    users = {u: i for i, u in enumerate(sorted(df["user_key"].unique()))}
    problems = sorted(df["problem"].unique())
    item_of = {p: i for i, p in enumerate(problems)}
    df["user"] = df["user_key"].map(users).astype(np.int32)
    df["item"] = df["problem"].map(item_of).astype(np.int32)
    items = meta.set_index(key).loc[problems].reset_index().rename(columns={key: "problem"})
    items.insert(0, "item", np.arange(len(problems), dtype=np.int32))
    return df, items


def codeforces(min_user=20, min_item=10):
    """First accepted solve per user and problem, with how many failed submissions came before it."""
    cached = PROCESSED / "cf_interactions.parquet"
    if cached.exists():
        return pd.read_parquet(cached), pd.read_parquet(PROCESSED / "cf_items.parquet")
    src = DATA / "codeforces"
    subs = pd.read_csv(
        src / "submissions.csv",
        usecols=["handle", "rating_at_submission", "id_of_submission_task", "verdict", "time"],
        dtype={"handle": "category", "rating_at_submission": "float32", "id_of_submission_task": "category",
               "verdict": "category", "time": "int64"},
    ).rename(columns={"handle": "user_key", "id_of_submission_task": "problem", "rating_at_submission": "user_rating"})
    meta = pd.read_csv(src / "problems.csv", dtype={"problem_id": str, "tags": str}).fillna({"tags": ""})
    # Only problems in the official problem list: they have tags and a rating, and can be recommended.
    subs = subs[subs["problem"].isin(set(meta["problem_id"]))]
    subs["problem"] = subs["problem"].astype(str)
    subs["user_key"] = subs["user_key"].astype(str)
    subs = subs.sort_values("time", kind="stable")

    ok = subs["verdict"] == "OK"
    first = subs[ok].drop_duplicates(["user_key", "problem"], keep="first")[["user_key", "problem", "time", "user_rating"]]
    # Failed submissions before the first accepted one: how hard the problem was for this person.
    fails = subs[~ok].merge(first[["user_key", "problem", "time"]], on=["user_key", "problem"], suffixes=("", "_ok"))
    fails = fails[fails["time"] < fails["time_ok"]].groupby(["user_key", "problem"]).size().rename("fails")
    first = first.join(fails, on=["user_key", "problem"]).fillna({"fails": 0}).rename(columns={"time": "ts"})

    first = _k_core(first, min_user, min_item)
    df, items = _index(first, meta, "problem_id")
    df = df[["user", "item", "ts", "fails", "user_rating"]].astype({"fails": "int16"})
    items = items[["item", "problem", "name", "rating", "tags"]]
    PROCESSED.mkdir(parents=True, exist_ok=True)
    df.to_parquet(cached, index=False)
    items.to_parquet(PROCESSED / "cf_items.parquet", index=False)
    return df, items


def leethub(min_user=20, min_item=5):
    """The LeetHub dataset: first solve per user and problem (LeetHub only records accepted ones)."""
    cached = PROCESSED / "lh_interactions.parquet"
    if cached.exists():
        return pd.read_parquet(cached), pd.read_parquet(PROCESSED / "lh_items.parquet")
    solves = pd.read_csv(DATA / "solves.csv", dtype=str).rename(columns={"user_id": "user_key"})
    # Seconds since 1970, whatever unit pandas stores datetimes in (pandas 3 uses microseconds).
    solves["ts"] = (pd.to_datetime(solves["solved_at"], utc=True) - pd.Timestamp(0, tz="UTC")) // pd.Timedelta(seconds=1)
    meta = pd.read_csv(DATA / "problems.csv", dtype=str).fillna({"topics": ""})
    solves = solves[solves["problem"].isin(set(meta["slug"]))]
    solves = _k_core(solves[["user_key", "problem", "ts"]], min_user, min_item)
    df, items = _index(solves, meta, "slug")
    df = df[["user", "item", "ts"]]
    items = items.rename(columns={"topics": "tags"})[["item", "problem", "title", "difficulty", "ac_rate", "tags"]]
    items["ac_rate"] = items["ac_rate"].astype(float)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    df.to_parquet(cached, index=False)
    items.to_parquet(PROCESSED / "lh_items.parquet", index=False)
    return df, items


def load(name):
    return {"codeforces": codeforces, "leethub": leethub}[name]()
