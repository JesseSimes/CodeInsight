# CodeInsight

> **Understand how you code. Discover what you need to learn next.**

CodeInsight is an AI-powered coding analytics platform that analyzes a developer's problem-solving history across coding platforms to identify strengths, weaknesses, patterns, and opportunities for improvement.

The platform brings coding activity into one place and transforms raw problem-solving data into meaningful insights and personalized learning recommendations.

---

## 🚀 Vision

Developers solve hundreds of coding problems, but most platforms only show basic statistics such as solved counts, rankings, and difficulty distribution.

**CodeInsight goes further.**

It aims to answer questions such as:

* Which programming topics am I strongest at?
* Which topics consistently cause me problems?
* Do I perform better with easy, medium, or hard problems?
* How consistent is my problem-solving?
* Which patterns appear in my failed attempts?
* Which skills are improving over time?
* What should I practice next?
* What difficulty level should I attempt next?

---

## ✨ Planned Features

### 🔐 Authentication

* User registration
* Secure password hashing
* JWT-based authentication
* Protected routes
* User profiles

### 📊 Coding Analytics

* Problem-solving statistics
* Topic-wise performance
* Difficulty-wise performance
* Success and failure analysis
* Attempt analysis
* Coding activity trends
* Platform comparison
* Consistency tracking
* Strength identification
* Weakness identification

### 🤖 AI / Machine Learning

CodeInsight will use machine learning to identify deeper patterns in coding behavior.

Planned capabilities include:

* Problem/topic classification
* Skill profiling
* Weakness pattern detection
* Performance clustering
* Difficulty prediction
* Personalized coding insights
* Learning recommendations

### 🎯 Personalized Learning

Based on a user's coding history, CodeInsight will eventually generate:

* Recommended problems
* Target topics
* Difficulty progression
* Personalized learning paths
* Weekly coding goals
* Skill improvement suggestions

---

## 🏗️ Architecture

CodeInsight is designed as a modular full-stack application.

```text
                    ┌──────────────────────┐
                    │      React Client    │
                    │   Dashboard / UI     │
                    └──────────┬───────────┘
                               │
                               ▼
                    ┌──────────────────────┐
                    │   Node.js + Express  │
                    │      REST API        │
                    └───────┬───────┬──────┘
                            │       │
                ┌───────────┘       └────────────┐
                ▼                                ▼
      ┌──────────────────┐             ┌──────────────────────┐
      │    MongoDB       │             │  GitHub repo sync     │
      │ Users / Repos    │             │  + LeetCode metadata  │
      └──────────────────┘             └──────────┬───────────┘
                                                  ▼
                                       ┌──────────────────────┐
                                       │  Neo4j knowledge     │
                                       │  graph + scoring     │
                                       └──────────────────────┘
```

### How the analysis works

1. **Repo traversal** (`server/src/services/github.js`, `parse.js`): a blobless `git clone` (commits and file names, no contents, about 4 MB for 1,600 problems) lists every file and its commit history, with no GitHub API rate limit. Each solution file's folder and file name become candidate problem slugs (`0001-two-sum/two-sum.py` → `two-sum`). The first commit of a solution is its solve date, and the number of commits is its attempts (LeetHub commits once per accepted submission). The server needs `git` installed.
2. **Problem catalog** (`leetcode.js`, `loadCatalog` in `sync.js`): on start, and again whenever the copy is over a week old, the server loads LeetCode's whole problem set (about 4,100 problems: title, difficulty, acceptance rate, paid-only, topic tags) into Neo4j from the public GraphQL API. This takes about 40 requests. Syncs then match files against the graph without any extra lookups; a problem released since the last load is looked up on its own.
3. **Graph** (`sync.js`):
   ```text
   (:User)-[:SOLVED {repo, languages, solvedAt, attempts}]->(:Problem {difficulty, acRate, paidOnly})-[:TAGGED]->(:Topic)
   (:Topic)-[:PREREQUISITE_OF]->(:Topic)     # the knowledge tree, server/src/graph/taxonomy.js
   ```
4. **Scoring** (`insights.js`): each solved problem in a topic is worth easy 1, medium 2 or hard 3, halved for every year since it was first solved, so skills you stopped practicing fade (a solve from two years ago counts a quarter). The level is none / weak (< 4) / developing (< 10) / strong.
   * **Strengths**: the top strong topics.
   * **Weaknesses**: knowledge-tree topics that are weak, or where only easy problems have been solved.
   * **Learn next**: the learning frontier. These are weak topics whose prerequisites are all in place, ranked by how many weak topics they unlock further down the tree. A weak DP caused by weak Recursion shows up as "learn Recursion", because Recursion is the root cause.
   * **Recommended problems**: 3 free, unsolved problems for each "Learn next" topic. Easy for a topic the user hasn't started, medium otherwise. Problems where the topic is the main idea (fewest tags) come first, then those with the highest acceptance rate.
   * **Activity**: new problems solved per month, in the solver's own time zone (taken from each commit).

### Running locally

```bash
docker run -d --name codeinsight-neo4j -p 7474:7474 -p 7687:7687 -e NEO4J_AUTH=neo4j/password neo4j:5
cd server && cp .env.example .env && npm install && npm run dev   # npm test runs the unit tests
cd client/capstone && npm install && npm run dev
```

---

## 🛠️ Tech Stack

### Frontend

* React
* JavaScript
* HTML
* CSS
* GSAP / Three.js where appropriate

### Backend

* Node.js
* Express.js
* REST APIs
* JWT
* bcrypt

### Database

* MongoDB
* Mongoose
* Neo4j (knowledge graph)

### AI / Machine Learning

* Python
* FastAPI
* Pandas
* NumPy
* Scikit-learn
* NLP libraries where required

### Development & Testing

* Git
* GitHub
* Postman
* MongoDB Compass
* VS Code

---

## 📦 Data Model

CodeInsight uses a normalized internal representation for coding submissions so that analytics and ML systems remain independent of the original coding platform.

A submission can contain information such as:

```text
platform
userId
problemId
problemTitle
difficulty
topics
status
language
submittedAt
attempts
solveTime
```

This allows the analytics engine to work with data from different sources without depending directly on a particular platform.

---

## 🔄 Development Roadmap

The project is being developed in four major stages.

### Stage 1 — Data & Platform Foundation

* [x] Project setup
* [x] Express server
* [x] MongoDB connection
* [x] User model
* [x] User registration API
* [x] Password hashing
* [x] Login API
* [x] JWT authentication
* [x] Protected routes
* [x] React authentication UI
* [x] User dashboard
* [x] Coding platform data import (GitHub repos of LeetCode solutions)

### Stage 2 — Coding Analytics Engine

* [ ] Submission normalization
* [x] Topic-wise analysis
* [x] Difficulty analysis
* [ ] Success/failure analysis
* [ ] Attempt analysis
* [x] Coding activity trends
* [ ] Platform comparison
* [ ] Consistency analysis
* [x] Strength detection
* [x] Weakness detection (Neo4j knowledge graph)

### Stage 3 — ML Intelligence

* [ ] Feature engineering
* [ ] Topic classification
* [ ] Skill profiling
* [ ] Clustering
* [ ] Weakness pattern detection
* [ ] Difficulty prediction
* [ ] Model evaluation
* [ ] Python ML API
* [ ] Node.js ↔ ML service integration

### Stage 4 — Personalized Learning

* [ ] Personalized recommendations
* [x] Recommended problems
* [ ] Difficulty progression
* [ ] Learning paths
* [ ] Weekly goals
* [ ] AI-generated insights
* [ ] Progress tracking

---

## 🔐 Security

Security is an important part of the platform.

The application is designed to use:

* Password hashing with bcrypt
* JWT authentication
* Environment variables for secrets
* Protected API routes
* Input validation
* Secure database access
* No storage of third-party platform passwords

Platform integrations will use authorized APIs or supported data-import mechanisms where available.

---

## 📁 Project Structure

The project is organized to keep the frontend, backend, and ML components modular.

```text
CodeInsight/
│
├── client/
│   └── React application
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   └── app.js
│   │
│   ├── server.js
│   ├── package.json
│   └── .env
│
├── ml-service/
│   ├── models/
│   ├── services/
│   ├── preprocessing/
│   └── main.py
│
└── README.md
```

---

## 🧪 API Development

The backend APIs are developed and tested using **Postman** before frontend integration.

Example registration endpoint:

```http
POST /api/auth/register
```

Example request:

```json
{
  "name": "Jesse",
  "email": "jesse@example.com",
  "password": "your-password"
}
```

---

## 📈 Long-Term Goal

CodeInsight aims to become more than a coding statistics dashboard.

The goal is to build an intelligent developer learning system that understands **how a person solves problems**, identifies the areas holding them back, and continuously adapts their learning path.

```text
Coding Activity
       ↓
Data Collection
       ↓
Normalization
       ↓
Analytics
       ↓
Machine Learning
       ↓
Skill Profile
       ↓
Personalized Recommendations
       ↓
Better Problem Solving
```

---

## 👨‍💻 Author

**Jesse Priyanshu Simes**
Software Engineering · AI/ML · Full-Stack Development

**S Dhanush**
Backend Developer

**Rahul**
Software Engineering: Testing and creating end-to-end pipelines

---

## 📌 Project Status

🚧 **Currently in active development**

The project is currently focused on building the authentication, backend, database, and core platform foundation before implementing the analytics and ML layers.
