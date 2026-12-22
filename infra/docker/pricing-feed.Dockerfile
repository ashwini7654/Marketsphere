# Placeholder Dockerfile for services/pricing-feed (FastAPI)
# Step 0 template — add non-root user and pinned lockfile in a later phase.
FROM python:3.13-slim AS base
WORKDIR /app

COPY services/pricing-feed/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY services/pricing-feed/app ./app

ENV PORT=8000
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
