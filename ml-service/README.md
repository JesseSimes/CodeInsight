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

## Next steps

1. **Evaluation**: hold out each user's last solves, and score recommenders with Recall@10 and NDCG against two baselines: most popular problems and the app's current rule-based recommendations.
2. **Models**: Neo4j Graph Data Science link prediction, matrix factorization (implicit ALS or LightFM), and possibly a sequence model.
3. **Service**: a FastAPI app here that serves the best model to the Node API, which falls back to the rules if it is down.
