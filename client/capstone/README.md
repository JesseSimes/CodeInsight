# CodeInsight client

The React + Vite front end of CodeInsight. See the [main README](../../README.md) for what the project does and how to run the whole stack.

```bash
npm install
npm run dev      # http://localhost:5173, talks to the API on http://localhost:3000
npm run lint
npm run build
```

Set `VITE_API_URL` if the API runs somewhere other than `http://localhost:3000`.

* `src/pages/`: one file per page (Dashboard, Analytics, Accounts and the rest)
* `src/components/Charts.jsx`: activity, difficulty and topic charts
* `src/components/KnowledgeTree.jsx`: the knowledge tree view
* `src/styles/tokens.css`: colours, type and spacing for the light and dark themes
