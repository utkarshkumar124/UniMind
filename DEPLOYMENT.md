# UniMind Production Deployment Guide (Vercel Full-Stack Container + Vite)

UniMind is configured for **single-project deployment on Vercel** via `vercel.json` Services (`frontend` + containerized `app`) and also includes container blueprints for standalone hosts (Render / Railway / Cloud Run / Hugging Face Spaces).

---

## 1. Vercel Full-Stack Deployment (Active in `vercel.json`)

Root [vercel.json](vercel.json) defines two Vercel Services inside one project (`uni-mind`):
- **`frontend`** (`root: "frontend"`, `framework: "vite"`): Builds the React 18 SPA into `dist/` with SPA fallback rewrites.
- **`app`** (`runtime: "container"`, `root: "."`, `entrypoint: "Dockerfile"`): Builds [Dockerfile](Dockerfile) with CPU PyTorch, pre-caches `intfloat/multilingual-e5-small`, pre-indexes all 11 LPU handbooks into SQLite + FAISS, and serves FastAPI via `uvicorn` on `$PORT` (default `80`).

Public routes `/api/(.*)`, `/health`, `/ready`, `/docs`, `/redoc`, and `/openapi.json` route to `app`; all other routes serve `frontend`.

### Vercel Environment Variables
Configured in Vercel Project Settings (`production`, `preview`, `development`):
- `GEMINI_API_KEY`: Google AI Studio key (secret/encrypted)
- `GEMINI_MODEL`: `gemini-3-flash-preview`
- `LLM_PROVIDER`: `auto`
- `ENVIRONMENT`: `production`
- `DEBUG`: `false`
- `EMBEDDING_BATCH_SIZE`: `8`
- `ALLOWED_ORIGIN_REGEX`: `^https://.*\.vercel\.app$`
- `VITE_SUPABASE_URL`: Supabase project URL
- `VITE_SUPABASE_ANON_KEY`: Supabase publishable/anon key

> **Important Note on Persistence on Vercel Containers:** Vercel Container Functions are stateless and scale to zero after idle periods. Pre-indexed LPU handbooks inside the container image remain available across every cold start, whereas runtime PDF uploads through the Admin UI are ephemeral unless backed by an external database/host.

---

## 2. Optional Standalone Container Host (If Persistent Disk Uploads Are Needed)

If you want persistent runtime PDF uploads on a dedicated volume (`>= 2 GB` RAM required for `E5-small`), deploy [Dockerfile](Dockerfile) directly using [render.yaml](render.yaml), Railway, Google Cloud Run (`--memory 2Gi`), or Hugging Face Spaces, then set `VITE_API_BASE_URL=https://<your-backend-url>` on Vercel.

---

## 3. Supabase Auth Redirect URLs
In **Supabase Dashboard → Authentication → URL Configuration**, add your production URL:
- **Site URL:** `https://uni-mind-alpha.vercel.app`
- **Redirect URLs:**
  - `https://uni-mind-alpha.vercel.app/`
  - `https://uni-mind-alpha.vercel.app/auth`
  - `https://uni-mind-alpha.vercel.app/auth?mode=reset`
