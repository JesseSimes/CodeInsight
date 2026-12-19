"""Serves the trained LeetCode recommender (SASRec, models/leethub/sasrec.pt) to the Node API.

    .venv\\Scripts\\python -m uvicorn app:app --host 127.0.0.1 --port 8000

POST /recommend  {"solved": ["two-sum", "3sum", ...], "k": 10}
    solved: LeetCode slugs, oldest first. Order matters: the model predicts what comes next.
    Returns the k problems this user is most likely to solve next, never one already solved.
GET /health

Runs on the CPU: one user's scores take milliseconds, and the GPU stays free for training.
"""
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from fastapi import FastAPI
from pydantic import BaseModel, Field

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

app = FastAPI(title="CodeInsight ML", description="Next-problem recommendations for CodeInsight users")


class RecommendRequest(BaseModel):
    solved: list[str] = Field(max_length=10_000, description="LeetCode problem slugs the user solved, oldest first")
    k: int = Field(10, ge=1, le=100, description="How many problems to return")


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME, "problems": len(items)}


@app.post("/recommend")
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
