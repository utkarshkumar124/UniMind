# UniMind Production Deployment Guide (Vercel + Container Backend)

UniMind uses a **split architecture** so the React frontend runs on Vercel's edge CDN while the stateful Python RAG backend (`E5-small` + `FAISS IndexIDMap2` + `SQLite CAS`) runs cleanly inside a Docker container with sufficient memory.

---

## 1. Host the Backend Container (`>= 2 GB` RAM Required)

> **Why >= 2 GB RAM?** Loading `intfloat/multilingual-e5-small` and PyTorch CPU uses ~1.3–1.6 GB RSS (`512 MB` free tiers will OOM). Recommended hosts:
> - **Hugging Face Spaces (Docker Space — 16 GB RAM free)** (`PORT=7860` supported cleanly by `scripts/start_backend.sh`)
> - **Google Cloud Run** (`--memory 2Gi --cpu 2 --port 8080`)
> - **Render (`standard` plan, 2 GB RAM)** via [render.yaml](render.yaml)
> - **Railway** (container deployment via [Dockerfile](Dockerfile))

### Backend Environment Variables
Set these in your container host dashboard:
- `ENVIRONMENT=production`
- `DEBUG=false`
- `LLM_PROVIDER=auto` (automatically routes to Cloud Gemini 3 Flash when no local LM Studio is present)
- `GEMINI_API_KEY=<your-google-ai-studio-key>`
- `GEMINI_MODEL=gemini-3-flash-preview`
- `ALLOWED_ORIGIN_REGEX=^https://.*\.vercel\.app$` (or add your custom domain to `ALLOWED_ORIGINS`)

On container boot, [scripts/start_backend.sh](scripts/start_backend.sh) checks `$VECTOR_STORE_DIR/current_generation.json` and automatically compiles/embeds all 11 LPU handbooks from `knowledge_base/` if an empty persistent volume is mounted. Verify the backend is live by opening `https://<your-backend-url>/api/v1/health` (`"embedding_status": "READY"`).

---

## 2. Deploy the Frontend on Vercel

Root [vercel.json](vercel.json), [frontend/vercel.json](frontend/vercel.json), and [.vercelignore](.vercelignore) are pre-configured so Vercel deploys **only** the React Vite SPA cleanly without triggering Python serverless size limits.

1. In Vercel **Import Project**:
   - **Recommended:** Set **Root Directory** to `frontend` (Framework Preset: `Vite`).
   - *(Alternative)* Keep Root Directory as `.` — root `vercel.json` builds `frontend/` into `frontend/dist` and `.vercelignore` excludes Python files.
2. Add **Environment Variables** in Vercel Project Settings:
   - `VITE_API_BASE_URL` = `https://<your-backend-url>` *(no trailing slash — avoids Vercel 10s serverless proxy timeouts on Gemini responses)*
   - `VITE_SUPABASE_URL` = your Supabase Project URL *(optional; SQLite Auth works automatically if omitted)*
   - `VITE_SUPABASE_ANON_KEY` = your Supabase Anon Key
3. Deploy! (All client routes `/`, `/knowledge`, `/saved`, `/settings`, `/auth`, `/c/:id` automatically rewrite to `/index.html`.)

### Optional: Reverse Proxy `/api/*` Through Vercel Instead of CORS
If your backend responds fast enough within your Vercel plan timeout and you prefer same-origin `/api/*` requests without setting `VITE_API_BASE_URL`, add this rewrite **above** the SPA catch-all inside `frontend/vercel.json`:
```json
{
  "source": "/api/:path*",
  "destination": "https://<your-backend-url>/api/:path*"
}
```

---

## 3. Supabase Auth Redirect URLs (If Supabase Is Enabled)
In **Supabase Dashboard → Authentication → URL Configuration**, add your production Vercel domain:
- **Site URL:** `https://<your-vercel-app>.vercel.app`
- **Redirect URLs:**
  - `https://<your-vercel-app>.vercel.app/`
  - `https://<your-vercel-app>.vercel.app/auth`
  - `https://<your-vercel-app>.vercel.app/auth?mode=reset`
