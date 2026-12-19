"""Serves the trained LeetCode recommender (SASRec, models/leethub/sasrec.pt) to the Node API.

    .venv\\Scripts\\python -m uvicorn app:app --host 127.0.0.1 --port 8000

POST /recommend  {"solved": ["two-sum", "3sum", ...], "k": 10}
    solved: LeetCode slugs, oldest first. Order matters: the model predicts what comes next.
    Returns the k problems this user is most likely to solve next, never one already solved.
POST /skills     {"codeforces": [...], "topics": {...}, "difficulty": {...}}
    codeforces: the user's Codeforces rows as the app stores them; topics and difficulty: solved
    counts on both platforms. Returns the skill profile, weakness patterns and difficulty
    prediction (models/skills/, trained by train_skills.py); each is null without enough data.
GET /health      (no key needed, for health checks)

When ML_API_KEY is set (as on Render), /recommend and /skills need it in an X-API-Key header.

Runs on the CPU: one user's scores take milliseconds, and the GPU stays free for training.
"""
from pathlib import Path

import hmac
import json
import os
import pickle

import numpy as np
import pandas as pd
import torch
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from codeinsight_ml import skills as S
from codeinsight_ml.sasrec import SASRec

ROOT = Path(__file__).resolve().parent
MODEL_PATH = ROOT / "models" / "leethub" / "sasrec.pt"
ITEMS_PATH = ROOT / "data" / "processed" / "lh_items.parquet"
MODEL_NAME = "sasrec-leethub"


def load():
    """The trained network and its problem list. Fails fast if they don't belong together."""
    if not MODEL_PATH.exists() or not ITEMS_PATH.exists():
        raise RuntimeError(f"Train the model first: {MODEL_PATH} and {ITEMS_PATH} are needed (see README)")
    ckpt = torch.load(MODEL_PATH, map_location="cpu")
    items = pd.read_parquet(ITEMS_PATH)
    if len(items) != ckpt["n_items"]:
        raise RuntimeError(f"{ITEMS_PATH.name} has {len(items)} problems but the model was trained on "
                           f"{ckpt['n_items']}: rebuild the data and retrain together")
    keep = ("dim", "layers", "heads", "max_len", "dropout")
    sasrec = SASRec(**{k: ckpt["settings"][k] for k in keep}, verbose=False)
    net = sasrec._build(ckpt["n_items"])
    net.load_state_dict(ckpt["state"])
    net.eval()
    return net, sasrec.max_len, items


# shortcut: this checkpoint is the one train.py scored on the test cutoff, so it has learned from
# solves up to 2026-08-31 only; retrain on all data before relying on it for newer problems.
net, MAX_LEN, items = load()
index = {slug: i for i, slug in enumerate(items["problem"])}

SKILLS = ROOT / "models" / "skills"


def load_skills():
    """The Stage 3 models, or None if train_skills.py has not been run (then only /skills fails)."""
    if not all((SKILLS / f).exists() for f in ("difficulty.pkl", "profiles.pkl", "patterns.json")):
        return None
    with open(SKILLS / "difficulty.pkl", "rb") as fh:
        difficulty = pickle.load(fh)
    if difficulty["features"] != S.FEATURES:
        raise RuntimeError("models/skills/difficulty.pkl was trained on other features: rerun train_skills.py")
    with open(SKILLS / "profiles.pkl", "rb") as fh:
        profiles = pickle.load(fh)
    with open(SKILLS / "patterns.json") as fh:
        rates = {tuple(k.split("|")): v for k, v in json.load(fh).items()}
    return {"difficulty": difficulty["model"], "profiles": profiles, "rates": rates}


skills = load_skills()

# Unset on a laptop (the service only listens on 127.0.0.1); set when it is reachable from the internet.
ML_API_KEY = os.environ.get("ML_API_KEY") or None


def require_key(x_api_key: str | None = Header(None)):
    if ML_API_KEY and not hmac.compare_digest(x_api_key or "", ML_API_KEY):
        raise HTTPException(401, "Missing or wrong X-API-Key")

app = FastAPI(title="CodeInsight ML", description="Recommendations and skill analysis for CodeInsight users")


class RecommendRequest(BaseModel):
    solved: list[str] = Field(max_length=10_000, description="LeetCode problem slugs the user solved, oldest first")
    k: int = Field(10, ge=1, le=100, description="How many problems to return")


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME, "problems": len(items), "skills": skills is not None}


class CodeforcesRow(BaseModel):
    id: str = Field(max_length=20)
    name: str | None = None
    rating: float | None = None
    topics: list[str] = Field([], max_length=40)
    firstAt: str
    solvedAt: str | None = None
    failed: list[str] = Field([], max_length=5000)


class SkillsRequest(BaseModel):
    codeforces: list[CodeforcesRow] = Field([], max_length=50_000, description="The user's Codeforces rows")
    topics: dict[str, int] = Field({}, description="Solved problems per topic, both platforms")
    difficulty: dict[str, int] = Field({}, description="Solved problems per difficulty (Easy, Medium, Hard), both platforms")


MIN_PROFILE = 10  # solves before a profile means anything
CURVE = list(range(800, 3600, 100))


def profile(topics, difficulty):
    if sum(difficulty.get(d, 0) for d in S.DIFFICULTIES) < MIN_PROFILE:
        return None
    p = skills["profiles"]
    v = S.profile_vector(topics, difficulty)
    group = int(p["kmeans"].predict(p["scaler"].transform(v[None]))[0])
    typical = np.array(p["population_mean"])
    n = len(S.TOPIC_NAMES)
    rows = [{"topic": t, "share": round(float(v[i]), 3), "typical": round(float(typical[i]), 3),
             "solved": int(topics.get(t, 0))} for i, t in enumerate(S.TOPIC_NAMES)]
    # More than typical: a real share of your solves. Less: topics most users practice a lot.
    above = sorted([r for r in rows if r["solved"] >= 3 and r["share"] > 1.25 * r["typical"]],
                   key=lambda r: -r["share"] / max(r["typical"], 1e-6))[:3]
    below = sorted([r for r in rows if r["typical"] >= 0.03 and r["share"] < 0.75 * r["typical"]],
                   key=lambda r: r["share"] / r["typical"])[:3]
    return {"group": p["names"][group], "group_share": round(p["sizes"][group], 3), "groups": len(p["names"]),
            "population": int(len(p["kmeans"].labels_)),
            "difficulty": {d: round(float(v[n + i]), 3) for i, d in enumerate(S.DIFFICULTIES)},
            "typical_difficulty": {d: round(float(typical[n + i]), 3) for i, d in enumerate(S.DIFFICULTIES)},
            "above": above, "below": below}


def prediction(rows):
    model = skills["difficulty"]
    # Chance at each rating, averaged over the topic mixes of the user's last 30 problems.
    recent = rows.tail(30)
    mixes = [list(t) for t in recent["topics"]] or [[]]
    grid = [{"rating": r, "topics": m} for r in CURVE for m in mixes]
    chance = model.predict_proba(S.candidate_features(rows, grid).to_numpy())[:, 1].reshape(len(CURVE), len(mixes)).mean(axis=1)
    curve = [{"rating": r, "chance": round(float(c), 3)} for r, c in zip(CURVE, chance)]
    unsolved = rows[~rows["solved"]].tail(10)
    todo = [{"id": r.problem, "rating": r.rating, "topics": list(r.topics)} for r in unsolved.itertuples()]
    p = model.predict_proba(S.candidate_features(rows, todo).to_numpy())[:, 1] if todo else []
    stretch = max((c["rating"] for c in curve if c["chance"] >= 0.5), default=None)
    return {"curve": curve, "stretch_rating": stretch,
            "unsolved": [{"id": t["id"], "rating": t["rating"], "chance": round(float(c), 3)} for t, c in zip(todo, p)]}


def patterns(rows):
    feats = S.features(rows)
    found = S.detect_patterns(S.pattern_counts(rows, feats), skills["rates"]).head(5)
    return [{"topic": r.topic, "verdict": r.verdict, "fails": int(r.fails), "expected": round(float(r.expected), 1),
             "ratio": round(float(r.ratio), 2), "submissions": int(r.subs)} for r in found.itertuples()]


@app.post("/skills", dependencies=[Depends(require_key)])
def skill_analysis(req: SkillsRequest):
    if skills is None:
        raise HTTPException(503, "Skill models are missing: run train_skills.py")
    rows = S.from_app_rows([r.model_dump() for r in req.codeforces])
    return {
        "profile": profile(req.topics, req.difficulty),
        "patterns": patterns(rows) if len(rows) else None,
        "prediction": prediction(rows) if len(rows) else None,
    }


@app.post("/recommend", dependencies=[Depends(require_key)])
def recommend(req: RecommendRequest):
    # Known problems in solve order, each once (a re-solve keeps its first position).
    seq = [index[s] for s in dict.fromkeys(req.solved) if s in index]
    if not seq:
        return {"model": MODEL_NAME, "known": 0, "problems": [],
                "reason": "none of the solved problems are known to the model"}
    recent = np.array(seq[-MAX_LEN:], dtype=np.int64) + 1  # ids are shifted: 0 is padding
    x = torch.from_numpy(np.pad(recent, (MAX_LEN - len(recent), 0)))[None]
    with torch.no_grad():
        scores = net.logits(net(x)[:, -1])[0].numpy()
    scores[seq] = -np.inf
    top = np.argsort(-scores)[: req.k]
    top = top[np.isfinite(scores[top])]  # fewer than k unsolved problems left: don't return solved ones
    rows = items.iloc[top]
    return {
        "model": MODEL_NAME,
        "known": len(seq),
        "problems": [{"slug": r.problem, "title": r.title, "difficulty": r.difficulty, "score": round(float(s), 4)}
                     for r, s in zip(rows.itertuples(), scores[top])],
    }
