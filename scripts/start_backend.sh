#!/usr/bin/env sh
set -eu

VEC_DIR="${VECTOR_STORE_DIR:-vector_store}"
DB_PATH="${SQLITE_DB_PATH:-data/unimind.db}"

mkdir -p "$(dirname "$DB_PATH")" "${DATA_RAW_DIR:-data/raw}" "${DATA_PROCESSED_DIR:-data/processed}" "$VEC_DIR"

# Seed the LPU knowledge base on first boot when no active FAISS bundle exists
if [ ! -f "$VEC_DIR/current_generation.json" ]; then
  echo "[UniMind] No active FAISS bundle found in $VEC_DIR — running ingest_knowledge_base.py..."
  python scripts/ingest_knowledge_base.py
fi

exec uvicorn backend.app.main:app --host "${HOST:-0.0.0.0}" --port "${PORT:-8000}"
