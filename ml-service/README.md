# CodeInsight ML

The machine-learning part of CodeInsight. It starts with data: many people's solve histories, which models need to learn from. One user's repo isn't enough.

There are two datasets:

| | Codeforces (main) | LeetHub (LeetCode) |
|---|---|---|
| Source | Public dataset, downloaded | Built by us from public GitHub repos |
| Users | 14,957 | 1,000 (`--target`, can grow) |
| Rows | 17.6M submissions | 139,986 solved problems (one row each) |
| Failed attempts | Yes: every verdict (45% OK, 40% wrong answer, ...) | No: LeetHub only commits accepted solutions |
| Topics | 38 Codeforces tags, 86% of submissions tagged | LeetCode topic tags, the same as the app |
| Use | Train and compare models | Check results on the app's own platform |

The Codeforces set is the main one: it is 15 times bigger, it is a published dataset (easy to cite), and its failed attempts allow success prediction. The LeetHub set checks that what works there also works on LeetCode, which is what the app uses.

## Codeforces dataset

```bash
py ml-service/scripts/get_codeforces.py
```

It downloads 135 MB, unzips it to an 869 MB CSV, and fetches the problem tags. It uses the standard library only, and files that are already there are kept.

| File | Contents |
|---|---|
| `data/codeforces/submissions.csv` | `handle` (anonymized by the dataset author, e.g. `user12423`), `rating_at_submission`, `problem_rating`, `id_of_submission_task` (e.g. `2034G1`), `verdict`, `time` (Unix seconds) |
| `data/codeforces/problems.csv` | `problem_id` (joins to `id_of_submission_task`), `name`, `rating`, `tags` (`|`-separated) |

What's in it: 17,607,999 submissions by 14,957 users on 30,614 problems, from February 2010 to December 2024 (most from 2020 onwards). A median user has solved 288 problems (10% have fewer than 46, 10% more than 1,153). The untagged 14% of submissions are mostly "gym" (training) contests, which the official problem list doesn't cover.

**Credit:** Codeforces Users Submissions (End of 2024) by Daniel Volostnov, [Hugging Face](https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), collected with the Codeforces API. Problem tags from the [Codeforces API](https://codeforces.com/apiHelp). Cite both in the report.

## LeetHub dataset

`server/scripts/build-dataset.js` collects it from public GitHub repos made by [LeetHub](https://github.com/QasimWani/LeetHub). It finds them by LeetHub's default description, "Collection of LeetCode questions to ace the coding interview". GitHub reports about 19,000 matches; the month-by-month search reaches 14,906 of them (busy months are capped at 1,000 results), which is far more than needed. Each repo goes through the same pipeline the app uses for linked repos (blobless clone, `git log`, file-to-problem matching), so the dataset and the app read repos the same way.

What's in the current build: 1,000 users (from 1,169 repos tried; 169 had under 20 problems) with 139,986 solves of 3,446 different problems, every one dated, from 2020 to 2026. A median user has solved 92 problems (10% under 30, 10% over 309).

### Building it

Neo4j must be running with the LeetCode problem list loaded (start the API server once). GitHub search needs a token: either sign in with `gh auth login` or set `GITHUB_TOKEN`.

```bash
cd server
node scripts/build-dataset.js --target 1000
```

| Option | Default | What it does |
|---|---|---|
| `--target` | `1000` | How many users to collect |
| `--min-solves` | `20` | Skip repos with fewer matched problems (empty or abandoned) |
| `--concurrency` | `4` | Repos read at the same time |
| `--seed` | `42` | Seed for the order repos are tried in, so a build can be repeated |
| `--out` | `ml-service/data` | Where the files go |

1. The first run searches GitHub one creation month at a time (search returns at most 1,000 results per query), which takes about 10 minutes. The list is cached in `candidates.json`.
2. Repos are then read in a fixed random order until the target is reached. A repo takes about a second to read; roughly 3 in 4 have enough problems to keep.
3. You can stop it at any point and run it again: `progress.jsonl` records every repo already read, and the run carries on from there.
4. To collect more later, run it again with a higher `--target`.

### Files

All files are written to `ml-service/data/` (the Codeforces files to `ml-service/data/codeforces/`), which is gitignored.

| File | Contents |
|---|---|
| `solves.csv` | One row per user and problem: `user_id`, `problem` (LeetCode slug), `solved_at` (first commit, UTC), `attempts` (number of commits), `languages` (`|`-separated) |
| `problems.csv` | Every LeetCode problem: `slug`, `title`, `difficulty`, `ac_rate`, `paid_only`, `topics` (`|`-separated) |
| `manifest.json` | When it was built, counts, settings and column descriptions |
| `candidates.json`, `progress.jsonl` | Working files with **repo names**, only for resuming. Never share them. |
| `.salt` | The private key behind the user ids. Never share it. |

### Privacy

The repos are public, but they are real people's histories, so:

* `solves.csv` holds no names. `user_id` is an HMAC of the GitHub owner name with a private random salt, so ids are stable across runs but can't be turned back into names without `.salt`.
* Only one repo per owner is used, so nobody is counted twice.
* Only commit dates and file paths are read, never the code.
* The whole data folder stays out of git. Share only `solves.csv`, `problems.csv` and `manifest.json`.

### Known gaps

* Only LeetHub repos are collected, so people who use LeetHub are over-represented. That is fine for modelling LeetCode practice, but say so when reporting results.
* `attempts` counts commits. LeetHub commits once per accepted submission, so it measures re-solves, not failed attempts.
* Files whose names the matcher can't map to a problem are dropped (rare for LeetHub repos, which use the exact problem slug).

## Training

Everything trains locally on this laptop (RTX 4050 6 GB, 16 GB RAM). Full numbers: [results/REPORT.md](results/REPORT.md).

### Setup (once)

Use Python 3.12 (`py -3.12`), not 3.15, which is too new for most ML libraries.

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install --no-cache-dir -r requirements.txt
```

`requirements.txt` pins the versions the results were trained with, including PyTorch's CUDA 12.8 build.

`--no-cache-dir` matters on this machine: pip's cache served numpy files built for Python 3.15 to the 3.12 environment.

### Running

Run from `ml-service/`, one at a time, in this order. The `Capstone/.vscode/launch.json` entries do the same from VS Code's Run and Debug panel.

```powershell
.venv\Scripts\python train.py --dataset codeforces --only popular rating-popular app-rules itemknn ease als ranker
.venv\Scripts\python train.py --dataset codeforces --only sasrec --epochs 30
.venv\Scripts\python train.py --dataset leethub --only popular app-rules itemknn ease als ranker
.venv\Scripts\python train.py --dataset leethub --only sasrec --epochs 60
.venv\Scripts\python train.py --dataset leethub --only ranker+sasrec
.venv\Scripts\python train.py --dataset codeforces --only ranker+sasrec
.venv\Scripts\python report.py
.venv\Scripts\python -m unittest discover tests
```

`ranker+sasrec` reuses the SASRec settings that the `sasrec` run saved, so it must come after it. On Codeforces, SASRec takes about an hour and ranker+sasrec about 45 minutes; everything else takes minutes.

- Stopping is safe: each setting's validation score is saved to `results/<dataset>.progress.json` as it finishes, and a rerun skips finished settings. A setting stopped halfway starts over.
- Keep the laptop plugged in and awake. Sleep pauses training.
- Don't run two GPU jobs at once. On Windows, CUDA memory beyond the 6 GB GPU spills into system RAM and slows training about 6x instead of failing.

### How models are compared

- **Time split, not random.** The test cutoff is where the last 10% of all solves begin. Models learn only from solves before it, and must predict each user's next 5 problems after it. A validation cutoff, the same rule applied inside the training data, is used to choose every setting; the test cutoff is used once per model.
- **New problems are left out of the targets.** On Codeforces 62% of next solves are on problems released after the cutoff (new contests), which no model can know; the report says so.
- **Metrics:** Recall@10 (share of the next 5 in the top 10) and NDCG@10 (the same, with credit for ranking them higher). Problems a user already solved are never recommended.

### Models

| Name | What it is |
|---|---|
| `popular`, `rating-popular`, `app-rules` | Baselines: most solved (all time or recent), recent near your rating (Codeforces), and CodeInsight's current rule-based recommendations, ported from `server/src/services/insights.js` |
| `itemknn`, `ease`, `als` | Collaborative models: item similarity, EASE (Steck 2019) and implicit ALS |
| `sasrec` | SASRec (Kang & McAuley 2018): a 2-layer transformer over each user's solves in order, trained with full cross-entropy on the GPU |
| `ranker` | Two-stage: popularity, EASE and rating-matched popularity propose ~600 candidates; gradient-boosted trees rank them using popularity windows, problem age, rating gap, co-solve scores, topic affinity and user activity. Trained on the validation period's outcomes, so it never sees a test target |
| `ranker+sasrec` | The ranker with SASRec's predictions as one more candidate source and feature |

### Results

| | Codeforces (9,529 test users) | LeetHub (245 test users) |
|---|---|---|
| Best model | Ranker + SASRec: NDCG@10 **0.159**, Recall@10 0.184 | SASRec: NDCG@10 **0.105**, Recall@10 0.115 |
| Best baseline | Popular near your rating: 0.074 | Popular: 0.063 |
| Improvement | **+115%** | **+68%** |
| CodeInsight's current rules | 0.002 | 0.003 |

What the results say:

- **Recency matters more than co-solves.** On Codeforces most people solve problems from recent contests, so "popular this month at your rating" beats every classic collaborative model. Models only win once they combine that with learned signals (the ranker) or learn from the order of solves (SASRec).
- **Order matters.** SASRec, which reads solves in sequence, is the best single model on both datasets; on LeetCode, where people often work through curated lists, it is the best overall.
- **The current rules answer a different question.** They recommend what you should practise (weak topics), not what you will solve next, so they score near zero here by design. A learned model can rank inside those weak topics; that is the natural next step.
- **LeetHub is small.** With 245 test users, differences under about 0.01 NDCG are noise (Ranker + SASRec vs SASRec there).

## Service

`app.py` serves the LeetCode model (SASRec trained on the LeetHub data, the best model for LeetCode) to the Node API. It runs on the CPU, so the GPU stays free for training, and it only listens on `127.0.0.1`.

```powershell
.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

VS Code: **ML service (FastAPI on http://127.0.0.1:8000)** in Run and Debug. Interactive API docs are at <http://127.0.0.1:8000/docs>.

| Route | What it does |
|---|---|
| `GET /health` | `{"status": "ok", "model": "sasrec-leethub", "problems": 2417}` |
| `POST /skills` | Body `{"codeforces": [...], "topics": {...}, "difficulty": {...}}`: the user's Codeforces rows as the app stores them, and solved counts per topic and difficulty on both platforms. Returns the skill profile, weakness patterns and difficulty prediction (see below); each is `null` without enough data. Answers `503` if `models/skills/` is missing |
| `POST /recommend` | Body `{"solved": ["two-sum", "valid-parentheses", ...], "k": 10}`, with slugs **oldest first** (order matters: the model predicts what comes next). Returns the `k` problems the user is most likely to solve next, each with `slug`, `title`, `difficulty` and `score`, never one already solved |

The Node API calls it from `server/src/services/recommend.js` (URL in `ML_URL`) with the user's solves from Neo4j, oldest first, and shows the picks as **Recommended problems** on the Analytics page. If the service is down or slower than 2 s, the page shows the rule picks instead.

When the `ML_API_KEY` environment variable is set, as on Render, `/recommend` and `/skills` need it in an `X-API-Key` header; `/health` never does. Deployment (a CPU-only Docker image, `Dockerfile` and `requirements-serve.txt`): [docs/DEPLOY.md](../docs/DEPLOY.md).

Unknown slugs and repeats are ignored; `known` in the reply says how many solves the model used. If it knows none of them, `problems` is empty and `reason` says why, so the caller can fall back to the app's own rules.

Example: after Two Sum, Valid Parentheses, Merge Two Sorted Lists, Best Time to Buy and Sell Stock, Valid Anagram and Contains Duplicate, it suggests Group Anagrams, Valid Palindrome, Product of Array Except Self, Longest Substring Without Repeating Characters and 3Sum. A request takes well under 100 ms.

It needs `models/leethub/sasrec.pt` and `data/processed/lh_items.parquet` and refuses to start if they don't match. Both are committed (about 1.2 MB: model weights and the public problem list, no user data), so a fresh clone can run the service without training. Everything else in `models/` and `data/` stays gitignored; after retraining, commit the new pair together. The served checkpoint learned from solves up to the test cutoff (2026-08-31); retrain on all data before relying on it for newer problems.

## Skill models (Stage 3)

`train_skills.py` trains three models on the Codeforces submissions, one row per user and problem tried (6.9M rows from 14,957 users, cached as `data/processed/cf_attempts.parquet`). The rows have the same shape the app stores for a linked handle, so the service reads app data directly. It runs in about 5 minutes on the CPU and processes users in chunks, so it fits in a few GB of RAM.

```powershell
.venv\Scripts\python train_skills.py
```

Results are in `results/skills.json`. Everything is scored on a **time split**: the last 10% of attempts (from 2024-09-23 on) are only used for testing.

**1. Difficulty prediction**: the chance a user eventually solves a problem they try. The inputs are the problem's rating and topics, and the user's record *before that moment*: tries, solve and fail rates, the mean rating of their last 20 solves, their best solve, the gap between those and the problem, and their record on the problem's topics. The model is gradient-boosted trees (`HistGradientBoostingClassifier`) trained on 3M attempts and tested on 690k later ones:

| Model | AUC | Log loss | Brier |
|---|---|---|---|
| **Gradient-boosted trees** | **0.807** | **0.194** | **0.052** |
| Logistic regression on rating gap and solve rate | 0.778 | 0.204 | 0.055 |
| Constant (the training solve rate) | 0.500 | 0.235 | 0.059 |

It is well calibrated: attempts it gives about 53% were solved 54% of the time, and those it gives about 73% were solved 73% of the time. 94% of tried problems end up solved (people mostly try problems they can do), so the interesting part is the hard end. The app shows a chance-by-rating curve, the highest rating where the chance is still 50% (the *stretch rating*), and a chance for each problem the user tried and hasn't solved.

**2. Skill profiles**: what a user's solves are made of, as the share of solves per topic and per difficulty, standardized and grouped with k-means. These are the 14,109 users with 30 or more solves.
- **Number of groups:** chosen by silhouette over 4 to 10; 4 scored best, at 0.125. The groups overlap (shares change gradually between users), but they are very stable: the same grouping found again on half the users with another seed agrees at an adjusted Rand index of 0.954.
- **The groups**, named after the topics they lean on most:
  - mostly easy problems with Binary Search and Two Pointers (40%)
  - Simulation and String (27%)
  - Graph Theory and Depth-First Search at medium level (25%)
  - hard problems with Tree and Probability (8%)
- **In the app:** the user's group, plus the topics that make up a much bigger or smaller share of their solves than a typical user's. LeetCode and Codeforces solves count together.

**3. Weakness patterns**: a topic and verdict that a user gets far more often than other users do.
- **The baseline:** from the training period, each failed verdict's rate per submission is learned per topic, and per how far the problem is above the user's level (5 bands of rating gap).
- **A user's expected count:** the sum of those rates over their own submissions.
- **A pattern:** at least 8 failures, 1.5 times the expected count, and a z-score of 3 or more. For example, 41 time-limit failures on Interactive problems where 19.5 would be typical.
- **Do they hold up?** For 2,000 users with 30 or more attempts on both sides of the cutoff:
  - 59.3% of the patterns found before the cutoff still showed more than the expected failures after it, against 46.8% for every topic and verdict pair with enough data.
  - A pair's ratio before the cutoff predicts it after it with a rank correlation of 0.238.
- **What that means:** real, but noisy, so the app shows at most 5 patterns.
- **Two variants that didn't help:** adjusting for each user's own overall failure rate (patterns held 54%), and looser thresholds (57%, with 6 to 7 patterns per user).

**Files:** `models/skills/difficulty.pkl` (2.8 MB), `profiles.pkl` and `patterns.json`. They are committed, so a fresh clone serves them without training. Rerun `train_skills.py` and commit them together to update them.

**Limits:**
- Patterns and prediction need a Codeforces handle; LeetCode has no failed submissions.
- A LeetCode-only profile uses LeetCode's own difficulty labels where the groups were learned from Codeforces rating bands, so its difficulty mix is approximate.
- One look-ahead in the features: an earlier problem counts as solved even if its accept came after the current problem's first try (marked `shortcut:` in `skills.py`).

## Next steps

1. **Combine with the knowledge graph:** rank problems inside the learn-next topics with the learned model, so recommendations are both useful (weak topics) and likely to be solved.
2. **Use difficulty prediction for recommendations:** pick Codeforces problems near the user's stretch rating in their weakest topics.
3. **Serve the Codeforces-trained ranker** to users with a linked handle, now that Codeforces tags map to the LeetCode topics.
