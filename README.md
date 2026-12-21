# bespokecv

Tailor a LaTeX resume to a job description with a live PDF preview (plus crisp PNG preview on phones), deterministic ATS keyword matching, batched missing-keyword insertion, exact per-section diffs, and browser-local history.

## Local development

1. **Build the LaTeX sandbox image once:**
   ```bash
   docker build -t bespokecv-latex latex-sandbox
   ```
2. **Start the backend:**
   ```bash
   cd backend
   GEMINI_API_KEY=your_key ../.venv/bin/uvicorn main:app --reload
   ```
3. **Start the frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   Open **http://localhost:5173** (Vite proxies `/api` to `localhost:8000`).

## Environment variables (backend)

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required)* | Google AI Studio API key (kept server-side only) |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Primary tailoring model |
| `GEMINI_FAST_MODEL` | `gemini-3.5-flash-lite` | Fast model for keyword insertion & repair |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.8-flash,gemini-3.5-flash-lite` | Ordered fallback chain on `429`/`500`/`503`/timeout |
| `GEMINI_TIMEOUT_SECONDS` | `30` | Per-model timeout before falling back |
| `GEMINI_COOLDOWN_SECONDS` | `180` | Cooldown after a model fails/times out |
| `COMPILE_MODE` | `docker` | `docker` (local sandbox) or `direct` (single-container deployment) |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated allowed CORS origins |
| `TRUST_PROXY` | `0` | Set to `1` behind Caddy/Nginx/Cloudflare to read `X-Forwarded-For` |
| `DAILY_LIMIT` | `3` | Tailorings per IP per 24h |
| `ADD_KW_DAILY_LIMIT` | `15` | Keyword-insert calls per IP per 24h |
| `COMPILE_HOURLY_LIMIT` | `60` | Compile requests per IP per hour |

## Frontend environment variable

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `""` (same origin / Vite proxy) | Set to your deployed backend URL (e.g. `https://api.yourdomain.com`) |

## Free online deployment (Cloudflare Pages + Oracle Cloud Always Free VM)

### 1. Push to GitHub
```bash
git init
git add .
git commit -m "Initial bespokecv release"
# add your GitHub remote and push
```
`.gitignore` keeps `.venv/`, `node_modules/`, `dist/`, `.env`, and keys out of Git.

### 2. Backend on Oracle Cloud Always Free VM (with `backend/Dockerfile`)
```bash
cd backend
docker build -t bespokecv-api .
docker run -d --restart unless-stopped -p 8000:8000 \
  -e GEMINI_API_KEY=YOUR_KEY \
  -e ALLOWED_ORIGINS=https://your-site.pages.dev \
  -e TRUST_PROXY=1 \
  --name bespokecv-api bespokecv-api
```
Put **Caddy** (automatic HTTPS) in front of port `8000` pointing your API domain to `localhost:8000`.

### 3. Frontend on Cloudflare Pages
- Connect your GitHub repo
- **Root directory:** `frontend`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Env var:** `VITE_API_URL=https://api.yourdomain.com`

*(Note: verify Google AI Studio free-tier terms and quotas before opening publicly, especially for EU/UK users.)*
