# The API for deployment (Render).
FROM node:22-slim
# git: repo sync clones GitHub repos (src/services/github.js).
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY src ./src
ENV NODE_ENV=production
EXPOSE 3000
# Render sets PORT; server.js reads it.
CMD ["node", "server.js"]
