# Deploying CodeInsight

| Part | Where | Config in this repo |
|---|---|---|
| React client | **Vercel** | `client/capstone/vercel.json` (sends every page path to `index.html`) |
| Express API | **Render**, Docker web service `codeinsight-api` | `server/Dockerfile` (Node 22 and `git`, which repo sync needs), `render.yaml` |
| ML service | **Render**, Docker web service `codeinsight-ml` | `ml-service/Dockerfile` (CPU-only PyTorch and the committed models), `render.yaml` |
| MongoDB | **MongoDB Atlas**, free M0 cluster | |
| Neo4j | **Neo4j AuraDB Free** | |

All of it fits the free plans. Measured in the Linux containers: the ML service peaks at about 300 MB and the API at about 100 MB, inside Render's 512 MB free limit. Training stays on your laptop; only the trained model files committed to the repo get deployed.

Do the steps in order: each one needs an address from the one before.

## 1. Databases

**MongoDB Atlas** (<https://cloud.mongodb.com>)
1. Create a free **M0** cluster.
2. **Database Access**: add a database user with a generated password.
3. **Network Access**: allow `0.0.0.0/0`. Render's free services have no fixed IP address, so this is needed; the user and password protect the database.
4. **Connect**, then **Drivers**: copy the connection string, put in your password, and add the database name before the `?`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/codeinsight?retryWrites=true&w=majority`

**Neo4j AuraDB** (<https://console.neo4j.io>)
1. Create a free instance. **Save the password it shows: it is shown only once.**
2. Note the connection URI (`neo4j+s://xxxxxxxx.databases.neo4j.io`) and the user (`neo4j`).

The API creates the constraints and the topic tree, and loads the LeetCode problem list, by itself on its first start.

## 2. Render: API and ML service

1. On <https://dashboard.render.com>: **New**, then **Blueprint**, then connect your GitHub repo. Render reads `render.yaml` and proposes both services.
2. Fill in the values it asks for:

   | Variable | Value |
   |---|---|
   | `MONGODB_URI` | The Atlas string from step 1 |
   | `NEO4J_URI` | `neo4j+s://xxxxxxxx.databases.neo4j.io` |
   | `NEO4J_USER` | `neo4j` |
   | `NEO4J_PASSWORD` | The AuraDB password |
   | `ML_URL` | `https://codeinsight-ml.onrender.com`. Check the real address on the ML service's page once it exists, and fix it here if Render added a suffix |
   | `CLIENT_URL` | For now `http://localhost:5173`. You set the real Vercel address in step 4 |

   Render generates `JWT_SECRET` and `ML_API_KEY` itself and copies the key to the API. Don't put any of these values in the repo.
3. **Apply**. The first build of the ML service takes several minutes, because it installs PyTorch.
4. Check both services:
   - `https://codeinsight-ml.onrender.com/health` should show `"status":"ok"` and `"skills":true`.
   - `https://codeinsight-api.onrender.com/` should show `{"message":"Welcome to Authentication API"}`.
   - The API's **Logs** should end with `Neo4j connected`, then `Loaded … LeetCode problems` a minute or two later.

## 3. Vercel: client

1. On <https://vercel.com/new>, import the same GitHub repo.
2. **Root Directory**: `client/capstone`. Vercel detects Vite by itself.
3. **Environment Variables**: `VITE_API_URL` = `https://codeinsight-api.onrender.com`, without a trailing slash.
4. **Deploy**, and note the production address, for example `https://codeinsight.vercel.app`.

`VITE_API_URL` is built into the client, so redeploy on Vercel if you ever change it.

## 4. Connect the API to the client

In Render, on `codeinsight-api`, open **Environment** and set `CLIENT_URL` to the Vercel production address (`https://codeinsight.vercel.app`, no trailing slash), then save. The API restarts. It only accepts requests from that one address; preview deployments on other addresses are refused.

## 5. Check it

Open the Vercel address and work through these:
1. Create an account.
2. On Coding accounts, link `haoel/leetcode`. It should sync 525 problems.
3. Link the Codeforces handle `tourist`.
4. Open Overview, Analytics, Practice, Skills and Progress.

The UAT checklist in [TESTING.md](TESTING.md) works the same against the deployed app.

## Good to know

- **Free Render services sleep after about 15 minutes without requests.** The next request wakes them, which takes about a minute. Open the app a minute before a demo. Two effects while they wake:
  - Until the ML service is up, recommendations fall back to the Learn next picks, and Skills says the ML service is not running. Reload after a minute.
  - The API's first start loads the LeetCode problem list (1 to 2 minutes). A sync before that finishes asks you to try again in a minute.
- **AuraDB Free pauses an instance that sits unused for a few days.** Resume it in the Neo4j console. Its free size limits are far above what this app stores.
- **Updates:** pushing to `main` redeploys both Render services and Vercel by themselves.
- **Retraining:** commit the new model files (see `ml-service/README.md`) and push. Render rebuilds the ML service with them.
- **Secrets** live only in the Render and Vercel dashboards: the database passwords, `JWT_SECRET` and `ML_API_KEY`. The ML service refuses `/recommend` and `/skills` without the key; `/health` stays open for Render's health check.

## Try the containers locally (optional)

With Docker running and the local databases up:

```powershell
cd ml-service; docker build -t codeinsight-ml .; docker run --rm -p 8100:8000 -e ML_API_KEY=local-test codeinsight-ml
```

```powershell
cd server; docker build -t codeinsight-api .; docker run --rm -p 3100:3000 -e MONGODB_URI=mongodb://host.docker.internal:27017/codeinsight -e NEO4J_URI=bolt://host.docker.internal:7687 -e NEO4J_USER=neo4j -e NEO4J_PASSWORD=password -e JWT_SECRET=local-test-secret -e CLIENT_URL=http://localhost:5173 -e ML_URL=http://host.docker.internal:8100 -e ML_API_KEY=local-test codeinsight-api
```
