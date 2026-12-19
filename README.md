# CodeInsight

> **Understand how you code. Discover what you need to learn next.**

CodeInsight analyzes a developer's problem-solving history and turns it into a picture of their strengths, weaknesses and next steps.

You link a GitHub repository of LeetCode solutions (for example one kept in sync by [LeetHub](https://github.com/QasimWani/LeetHub)). CodeInsight reads every solution in it, matches each one to its LeetCode problem, and builds a **Neo4j knowledge graph** of the problems you solved, the topics they belong to, and how those topics depend on each other. From that graph it shows what you are good at, what is holding you back, and exactly which topic and problems to practice next.

---

## 🚀 Vision

Coding platforms show solved counts, rankings and a difficulty split. CodeInsight goes further and answers questions like:

* Which topics am I strongest at, and which are weak?
* Is a topic weak because I never practiced it, or because I stopped a long time ago?
* Which weak topic is the root cause that holds back the topics built on it?
* What should I learn next, and which problems should I solve to do it?
* How has my practice changed over time?

---

## ✨ Features

### Working now

* **Accounts**: sign up and log in with a hashed password and a JWT session.
* **Repo linking**: link any public GitHub repo as `owner/name` or its URL; sync or remove it at any time.
* **Codeforces**: link a Codeforces handle. Every public submission is read from the Codeforces API, failed ones included.
* **Repo traversal**: reads every solution file and its commit history, in any common language (Python, Java, C++, C, JavaScript, TypeScript, Go, Rust, Kotlin, Swift, C#, Ruby, Scala, PHP, SQL, Dart).
* **Problem matching**: works with LeetHub folders (`0001-two-sum/two-sum.py`), flat folders (`C++/two-sum.cpp`) and camelCase names (`3SumClosest/3SumClosest.cpp`, `LRUCache.cpp`).
* **Knowledge graph**: users, problems, topics and a 35-topic prerequisite tree in Neo4j.
* **Analysis**: a score and level for every topic, strengths, weaknesses with the reason, and a "learn next" list with recommended problems.
* **Dashboard**: headline numbers, an activity chart, a difficulty split, most practiced topics and what to learn next.
* **Analytics**: the same charts plus an interactive **knowledge tree**, with every topic placed by prerequisite depth and coloured by your level. Hover a topic to trace what it builds on and unlocks.
* **Practice**: consistency (streaks, active days and weeks, solves by weekday) across both platforms; attempt and success analysis from Codeforces verdicts (solve rate, first-try rate, submissions to solve, why submissions failed, hardest topics, still unsolved); and LeetCode next to Codeforces by difficulty and topic.
* **Progress**: weekly goals (problems per week and how many medium or hard, with this week, the last 8 weeks and a streak), difficulty progression per quarter on each platform, and a learning path: every prerequisite on the way to a topic you pick, in order, with problems for the steps you can learn now.
* **Skills** (machine learning, trained on 6.9M Codeforces attempts): your skill profile and group, weakness patterns (verdicts you get on a topic far more than other users at your level), and difficulty prediction (your chance by rating, your stretch rating, and your chance on each unsolved problem).
* Light and dark themes, and layouts that work down to phone width.

### Planned

* More platforms (HackerRank and others)
* Private repos through GitHub sign-in

---

## 🏗️ Architecture

```text
                    ┌──────────────────────┐
                    │     React client     │
                    │  Dashboard / charts  │
                    └──────────┬───────────┘
                               │ REST + JWT
                               ▼
                    ┌──────────────────────┐
                    │  Node.js + Express   │
                    │       REST API       │
                    └───┬──────────────┬───┘
                        │              │
            ┌───────────┘              └────────────┐
            ▼                                       ▼
  ┌──────────────────┐                  ┌──────────────────────┐
  │     MongoDB      │                  │  git clone (GitHub)  │
  │  users, linked   │                  │  LeetCode GraphQL    │
  │  accounts        │                  │  Codeforces API      │
  └──────────────────┘                  └──────────┬───────────┘
                                                   ▼
                                        ┌──────────────────────┐
                                        │   Neo4j knowledge    │
                                        │   graph + scoring    │
                                        └──────────────────────┘
```

* **MongoDB** stores accounts and linked accounts: GitHub repos and the Codeforces handle (sync status, problem count, last error).
* **Neo4j** stores everything the analysis reads: problems, topics, prerequisites and what each user solved.

### The graph

```text
(:User {id})-[:SOLVED {repo, languages, solvedAt, attempts}]->(:Problem {slug, title, difficulty, acRate, paidOnly})
(:Problem)-[:TAGGED]->(:Topic {name})
(:Topic)-[:PREREQUISITE_OF]->(:Topic)        # the knowledge tree, server/src/graph/taxonomy.js
(:Catalog {loadedAt})                         # when the LeetCode problem list was last loaded
(:User)-[:CF_TRIED {firstAt, solvedAt, failed}]->(:CFProblem {id, name, rating, difficulty})
(:CFProblem)-[:TAGGED]->(:Topic)              # Codeforces tags mapped to the same LeetCode topic names
```

### How the analysis works

1. **Reading a repo** (`server/src/services/github.js`). The server makes a *blobless* `git clone`: commit history and file names, but no file contents. Even a 7,900-file repo reads in about 16 seconds, and there is no GitHub API rate limit. `git log --no-renames` then gives the commit dates of every file. A read is stopped after 60 seconds, and the temporary folder is always removed.
2. **Matching files to problems** (`parse.js`). Each solution file's folder and file name are turned into possible problem slugs: numbered prefixes are removed, camelCase is split, and numbers are kept where they belong (`3Sum`, `01-matrix`). The longest one that is a real LeetCode problem wins, so `bestTimeToBuyAndSellStock.III.cpp` counts as part III, not part I.
3. **The problem list** (`leetcode.js`, `loadCatalog` in `sync.js`). On start, and whenever its copy is more than a week old, the server loads LeetCode's whole problem set (about 4,100 problems with difficulty, acceptance rate and topic tags) into Neo4j from LeetCode's public GraphQL API. Syncs match against it with no extra requests.
4. **Dates and attempts**. LeetHub commits once per accepted submission, so the first commit of a solution is its solve date and the number of commits is its attempts. Dates from before a folder was renamed still count. Months use the solver's own time zone, taken from each commit.
5. **Scoring** (`insights.js`). Each solved problem in a topic is worth easy 1, medium 2 or hard 3, **halved for every year since it was solved**, so skills you stopped practicing fade. A topic's level is *weak* below 4 points, *developing* below 10, and *strong* from 10.
   * **Strengths**: your strong topics.
   * **Weaknesses**: knowledge-tree topics that are weak (because of too few problems, or because they were last practiced long ago), or where you have only solved easy problems.
   * **Learn next**: weak topics whose prerequisites are all in place, ranked by how many weak topics they unlock further down the tree. If Dynamic Programming is weak because Recursion is weak, it says to learn Recursion.
   * **Recommended problems**: 3 free problems you haven't solved for each "learn next" topic. Easy ones for a topic you haven't started, medium otherwise. Problems that are mainly about that topic (fewest tags) come first, then the most accepted.
   * **Knowledge tree depth**: the longest chain of prerequisites above a topic, so each topic is drawn after everything it builds on.
6. **Codeforces** (`codeforces.js`). The public `user.status` API returns every submission with its verdict. They become one row per problem: when it was first tried, when it was first accepted, and the failed verdicts before that. Verdicts after the first accept are ignored, and so are partial scores on optimization problems. Codeforces tags are mapped to the matching LeetCode topics (`dp` is Dynamic Programming, `dsu` is Union-Find); tags with no match are left out. Ratings become difficulty in bands: Easy below 1200, Medium 1200 to 1899, Hard 1900 and up.
7. **Practice** (`practice.js`).
   * **Consistency**: streaks of days with a solve, active days and weeks in the last 52 weeks, and solves per weekday, from both platforms.
   * **Attempts and success**: solve rate, first-try rate, submissions per solve, failed verdicts, and the same by difficulty and topic. Only Codeforces has failed submissions; GitHub repos keep accepted code only.
   * **Platform comparison**: solves by difficulty and by topic on each platform.
8. **Progress** (`progress.js`).
   * **Weekly goals**: saved on the user (`goals` in MongoDB). Weeks run Monday to Sunday on the calendar day each solve was written with; first solves on both platforms count. The streak is the number of weeks in a row with the goal met, ending this week once it is met, otherwise last week.
   * **Difficulty progression**: per platform, the last 12 quarters with a solve there. LeetCode: solves per difficulty and the medium-or-hard share; Codeforces: the mean rating of solved rated problems. The trend compares the last 4 of those quarters with the 4 before.
   * **Learning path**: the target topic and all of its prerequisites in the knowledge tree, ordered by depth. A step is *done* when its level is developing or strong, *learn now* when all of its prerequisites are done, and *later* otherwise. Steps not done get 3 problems, picked like Learn next. Without a chosen target, the path goes to the deepest topic still weak or not started.

---

## 💻 Running locally

### What you need

* **Node.js** 20.19 or newer (the client uses Vite 8)
* **Git**: the server runs `git` to read repos
* **Docker**, for Neo4j and MongoDB (or install both yourself)

### 1. Start the databases

The first time, create both containers:

```bash
docker run -d --name codeinsight-neo4j -p 7474:7474 -p 7687:7687 -e NEO4J_AUTH=neo4j/password neo4j:5
docker run -d --name codeinsight-mongo -p 27017:27017 mongo:7
```

After that, start them again with:

```bash
docker start codeinsight-neo4j codeinsight-mongo
```

If `docker run` says the name is already in use, the container already exists: use `docker start` instead.

### 2. Start the API server

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Set `JWT_SECRET` in `.env` to any long random string. The server runs on <http://localhost:3000>. The first time it starts, it loads the LeetCode problem list, which takes a minute or two and ends with `Loaded … LeetCode problems`. Until then, syncing a repo asks you to try again in a minute.

### 3. Start the client

In a second terminal:

```bash
cd client/capstone
npm install
npm run dev
```

Open <http://localhost:5173>, create an account, go to **Coding accounts** and link a public repo such as `haoel/leetcode`. Then open the **Overview** or **Analytics** page.

### 4. Start the ML service (optional)

**Recommended problems** on Overview and Analytics come from the trained model when the ML service runs, and from the Learn next topics when it doesn't. The **Skills** page needs it. Set it up and start it as in [ml-service/README.md](ml-service/README.md#service); it listens on <http://127.0.0.1:8000>.

### Environment variables

`server/.env`:

| Variable | Default in `.env.example` | What it is |
|---|---|---|
| `PORT` | `3000` | API port |
| `CLIENT_URL` | `http://localhost:5173` | The only origin allowed by CORS |
| `MONGODB_URI` | `mongodb://localhost:27017/codeinsight` | MongoDB database |
| `JWT_SECRET` | `change-me` | Signs login tokens: change it |
| `NEO4J_URI` | `bolt://localhost:7687` | Neo4j connection |
| `NEO4J_USER` / `NEO4J_PASSWORD` | `neo4j` / `password` | Neo4j login, matching the `docker run` above |
| `ML_URL` | `http://127.0.0.1:8000` | ML service for recommended problems; empty turns it off |
| `ML_API_KEY` | not set | Sent to the ML service as `X-API-Key`; needed only when the ML service has one (deployed) |

The client reads `VITE_API_URL` (default `http://localhost:3000`) if the API runs somewhere else.

### Tests and checks

```bash
cd server && npm test             # unit tests: file matching, git log parsing, scoring, tree depth
cd client/capstone && npm run lint
cd client/capstone && npm run build
```

For manual end-to-end testing, follow [docs/TESTING.md](docs/TESTING.md).

### Deploying

The client goes on **Vercel**; the API and the ML service go on **Render** as Docker services (`render.yaml`), with MongoDB Atlas and Neo4j AuraDB, all on free plans. Step by step: [docs/DEPLOY.md](docs/DEPLOY.md).

### Looking at the graph

Open the Neo4j browser at <http://localhost:7474> (user `neo4j`, password `password`) and try:

```cypher
// The knowledge tree
MATCH p=(:Topic)-[:PREREQUISITE_OF*]->(:Topic) RETURN p

// What one user solved in a topic
MATCH (u:User)-[s:SOLVED]->(p:Problem)-[:TAGGED]->(:Topic {name: "Dynamic Programming"})
RETURN u.id, p.title, p.difficulty, s.solvedAt LIMIT 25
```

---

## 🔌 API

Every route is under `/api`. All routes except register and login need an `Authorization: Bearer <token>` header.

| Method | Route | What it does |
|---|---|---|
| `POST` | `/auth/register` | Create an account (`name`, `email`, `password`) |
| `POST` | `/auth/login` | Log in, returns a JWT |
| `GET` | `/auth/me` | The signed-in user |
| `DELETE` | `/auth/me` | Delete the account and all of its data (`password` confirms it) |
| `GET` | `/repos` | Your linked repos and their sync status |
| `POST` | `/repos` | Link a repo (`url`: `owner/name` or a GitHub URL) or a Codeforces handle (`codeforces`, one per user) and sync it |
| `POST` | `/repos/:id/sync` | Sync a repo again |
| `DELETE` | `/repos/:id` | Unlink a repo and remove its solves from the graph |
| `GET` | `/insights` | Totals, activity, topic scores, strengths, weaknesses, learn next, recommended problems and the knowledge tree |
| `GET` | `/practice` | Consistency, Codeforces attempts and success, and the platform comparison |
| `GET` | `/progress` | Weekly goals and progress, difficulty progression and the learning path |
| `PUT` | `/goals` | Save `weeklyProblems` (1 to 100, `null` clears), `weeklyHarder` (up to `weeklyProblems`) and `pathTarget` (a knowledge-tree topic, `""` for automatic) |
| `GET` | `/skills` | Skill profile, weakness patterns and difficulty prediction from the ML service; `data` is `null` when it isn't running |

---

## 🛠️ Tech Stack

* **Frontend**: React 19, Vite, plain CSS with design tokens, GSAP; charts are hand-built in HTML and SVG
* **Backend**: Node.js, Express 5, JWT, bcrypt
* **Databases**: MongoDB with Mongoose, and Neo4j 5 with `neo4j-driver`
* **Data sources**: `git` for repos, LeetCode's public GraphQL API for problem data
* **Testing**: Node's built-in test runner, ESLint
* **ML** (`ml-service/`): Python 3.12, PyTorch (CUDA), scikit-learn, pandas, served with FastAPI; trained locally

---

## 📁 Project Structure

```text
CodeInsight/
├── client/capstone/              React app (Vite)
│   └── src/
│       ├── pages/                Landing, Login, Signup, Dashboard, Analytics, Accounts, Settings
│       ├── components/           Charts.jsx, KnowledgeTree.jsx, layout and UI pieces
│       ├── layouts/              App shell and auth layout
│       ├── lib/                  API client, auth, router, theme, activity helpers
│       └── styles/               Design tokens and page styles
│
├── server/
│   ├── server.js                 Starts the API, connects the databases, loads the problem list
│   ├── src/
│   │   ├── app.js                Express app, CORS, routes
│   │   ├── config/               MongoDB and Neo4j connections
│   │   ├── controller/           Auth, repo and insight handlers
│   │   ├── middleware/           JWT check
│   │   ├── models/               User and Repo (MongoDB)
│   │   ├── routes/               /api/auth, /api/repos, /api/insights
│   │   ├── graph/taxonomy.js     The topic prerequisite tree
│   │   └── services/             github.js, parse.js, leetcode.js, sync.js, insights.js
│   ├── scripts/                  build-dataset.js: the ML dataset from public LeetHub repos
│   ├── test/                     Unit tests
│   └── .env.example
│
├── ml-service/                   ML: datasets, training (train.py, train_skills.py), results, and the FastAPI service (app.py)
│   └── data/                     The built dataset (gitignored)
│
└── README.md
```

---

## 🔄 Development Roadmap

### Stage 1: Data and platform foundation

* [x] Express server, MongoDB connection, user model
* [x] Registration and login with hashed passwords and JWT
* [x] Protected routes and React authentication UI
* [x] User dashboard
* [x] Coding platform data import (GitHub repos of LeetCode solutions)

### Stage 2: Coding analytics engine

* [x] Topic-wise analysis
* [x] Difficulty analysis
* [x] Coding activity trends
* [x] Strength detection
* [x] Weakness detection (Neo4j knowledge graph)
* [x] Knowledge tree visual
* [x] Success/failure analysis (Codeforces verdicts)
* [x] Attempt analysis (Codeforces submissions)
* [x] Platform comparison (LeetCode and Codeforces)
* [x] Consistency analysis

### Stage 3: ML intelligence

* [x] Datasets: 17.6M Codeforces submissions, plus 1,000 users' LeetCode histories from public LeetHub repos ([ml-service/README.md](ml-service/README.md))
* [x] Evaluation setup and baselines (time split, Recall@10 and NDCG@10)
* [x] Next-problem recommender trained locally: two-stage ranker + SASRec, +115% over the best baseline on Codeforces ([results](ml-service/results/REPORT.md))
* [x] Feature engineering
* [x] Skill profiling and clustering (k-means over topic and difficulty shares of 14,109 users; stable at ARI 0.954)
* [x] Weakness pattern detection (verdict rates against a population baseline by topic and level; patterns hold up 59% vs 47% by chance)
* [x] Difficulty prediction (gradient-boosted trees, AUC 0.807 vs 0.778 for logistic regression, well calibrated; [details](ml-service/README.md#skill-models-stage-3))
* [x] Python ML API (FastAPI service for the recommender and the skill models)
* [x] Node.js integration (model picks on the Analytics page, rule picks when the service is down)

### Stage 4: Personalized learning

* [x] Recommended problems
* [x] Learn-next topics from the knowledge tree
* [x] Difficulty progression (per quarter, per platform, with a trend)
* [x] Learning paths (prerequisite chains through the knowledge tree, with problems per step)
* [x] Weekly goals and progress tracking (goals, last 8 weeks, streak)

---

## ⚠️ Known Limits

* Only **public** repos can be read for now.
* File names that abbreviate the problem (`climbStairs` for *Climbing Stairs*) or use an old problem name can't be matched. In `haoel/leetcode` that is about 8% of files; LeetHub repos match fully.
* A problem released since the last weekly load of the problem list is skipped until the next load.
* LeetCode (through GitHub repos) and Codeforces are the only platforms so far. Attempt and success analysis uses Codeforces only, since repos keep accepted code only.
* One Codeforces handle per user.
* Topic levels, and so the learning path, come from LeetCode solves only; Codeforces solves count in goals, progression, Practice and Skills.
* Weekly goals count solves as of the last sync, not live.

---

## 🔐 Security

* Passwords are hashed with bcrypt; sessions use signed JWTs.
* Secrets live in environment variables, never in the code.
* Every repo and insight route requires a valid token, and a bad token gets `401`.
* CORS only allows the configured client URL.
* Repo links are checked before use, and only `github.com` repos are accepted.
* CodeInsight never asks for or stores a password for GitHub or LeetCode.
* **Delete account** (Settings) needs the password. It removes the user's graph node with all solves and Codeforces attempts, their linked accounts, goals and the account itself. Every request checks that the account still exists, so tokens of a deleted account stop working at once.

---

## 👨‍💻 Authors

**Jesse Priyanshu Simes**
Software Engineering · AI/ML · Full-Stack Development

**S Dhanush**
Backend Developer

**Rahul**
Software Engineering: Testing and creating end-to-end pipelines

---

## 📌 Project Status

🚧 **In active development.**

Authentication, GitHub and Codeforces sync, the Neo4j knowledge graph, the analysis, the Practice, Skills and Progress pages and the dashboard all work end to end; **all four roadmap stages are complete**. A Python ML service serves the next-problem recommender and the three skill models, all trained locally.
