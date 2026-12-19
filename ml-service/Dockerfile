# The ML service for deployment (Render). Serves the committed models; no training here.
FROM python:3.12-slim
WORKDIR /app
COPY requirements-serve.txt .
RUN pip install --no-cache-dir -r requirements-serve.txt
COPY app.py ./
COPY codeinsight_ml ./codeinsight_ml
COPY models/leethub/sasrec.pt models/leethub/
COPY models/skills/difficulty.pkl models/skills/profiles.pkl models/skills/patterns.json models/skills/
COPY data/processed/lh_items.parquet data/processed/
EXPOSE 8000
# Render sets PORT. Listens on all interfaces: ML_API_KEY guards the data routes.
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
