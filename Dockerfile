FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/app/.cache/huggingface \
    EMBEDDING_BATCH_SIZE=8 \
    HOST=0.0.0.0 \
    PORT=80

WORKDIR /app

# OpenMP runtime required by CPU PyTorch and FAISS on slim Linux images
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch wheels first so sentence-transformers skips multi-GB CUDA downloads
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu torch

COPY requirements.txt ./
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

COPY backend ./backend
COPY knowledge_base ./knowledge_base
COPY scripts ./scripts

RUN mkdir -p data/raw data/processed data/evaluation vector_store \
    && sed -i 's/\r$//' scripts/start_backend.sh \
    && chmod +x scripts/start_backend.sh

# Pre-cache E5-small weights and build default LPU knowledge index into image
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/multilingual-e5-small')" \
    && python scripts/ingest_knowledge_base.py

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.getenv(\"PORT\",\"80\")}/health', timeout=5)"

CMD ["sh", "scripts/start_backend.sh"]
