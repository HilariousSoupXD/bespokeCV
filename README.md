# bespokecv

Tailor a LaTeX resume to any job description without losing your voice or formatting.

Paste your single-file LaTeX resume and a job description to get a tailored PDF preview, deterministic ATS keyword matching, batched missing-keyword updates, exact per-section diffs, and browser-local history.

**Live:** https://bespokecv-bhd.pages.dev/

---

## Features

- **Format-safe tailoring** — Locks the preamble and name/contact header on the server; updates only resume sections plus approved PDF metadata (`pdftitle`, `pdfsubject`, `pdfkeywords`, and `% FILENAME:`).
- **Live streaming progress** — Real-time step tracker (`Checking LaTeX` → `Tailoring with AI` → `Compiling PDF`, with an automatic 1-page repair retry if needed) over shimmering skeleton cards.
- **Deterministic ATS Keyword Match** — Extracts text directly from the compiled PDF via `pdftotext` and matches JD hard skills (including UK/US spelling variants and simple plurals). No invented score or hiring prediction.
- **Batched Missing Keyword Check** — Tick any missing keywords you genuinely have, add optional brief context once, and insert them in a single fast AI call with live recompile and ATS ring update.
- **Exact Before/After diffs** — Computed server-side with Python's `difflib`, grouped by section, with yellow highlights in the LaTeX source view and a **Compare with original** toggle.
- **Built-in LaTeX editor** — Lightweight code editor with line numbers, syntax coloring, live brace/structure check, and `.tex` file upload.
- **Mobile-friendly** — Responsive tab layout with crisp in-memory PNG previews on phones (`pdftoppm`) and interactive PDF viewing on desktop.
- **Browser-local History** — Auto-saves tailored resumes in `localStorage` with application status tracking (`Not applied`, `Applied`, `Interview`, `Rejected`), reopen, re-download, and **Clear my data**. No accounts required.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 18, Vite, vanilla CSS, HTML5 Canvas (interactive dot grid) |
| Backend | Python 3.12, FastAPI, `httpx`, `pikepdf` |
| PDF & ATS | `pdflatex` (Docker sandbox locally or isolated container), `pdftotext`, `pdftoppm` |
| AI | Google Gemini API (`gemini-3.8-flash` primary, `gemini-3.5-flash-lite` fast/fallback with cooldown) |
| Storage | Browser `localStorage` only |

---

## Privacy & Safety

- The server never stores or logs resume or job description text.
- Temporary compilation files are deleted immediately after each request.
- `pdflatex` runs with `-no-shell-escape`, a 30-second timeout, and (in local Docker mode) `--network none` and a 512 MB memory limit.
- Your Gemini API key stays strictly on the server.
- A clear disclaimer is shown before tailoring noting that text is sent to a third-party AI service.

---

## Local Development

### Prerequisites
- Python 3.12+
- Node.js 18+
- Docker (for the local LaTeX sandbox)
- `poppler-utils` (`pdftotext` and `pdftoppm`)
- A Google AI Studio Gemini API key

### 1. Build the LaTeX sandbox image (once)
```bash
docker build -t bespokecv-latex latex-sandbox
```

### 2. Run the backend
```bash
cd backend
python3 -m venv ../.venv
../.venv/bin/pip install -r requirements.txt
GEMINI_API_KEY=your_key ../.venv/bin/uvicorn main:app --reload
```

### 3. Run the frontend
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** (Vite proxies `/api` to `http://localhost:8000`).

---

## Environment Variables

### Backend
| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required)* | Google AI Studio API key |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Primary tailoring model |
| `GEMINI_FAST_MODEL` | `gemini-3.5-flash-lite` | Fast model for keyword insertion & repair |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.8-flash,gemini-3.5-flash-lite` | Ordered fallback chain on `429`/`500`/`503`/timeout |
| `GEMINI_TIMEOUT_SECONDS` | `30` | Per-model timeout before falling back |
| `GEMINI_COOLDOWN_SECONDS` | `180` | Cooldown after a model fails or times out |
| `COMPILE_MODE` | `docker` | `docker` or `direct` |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated allowed CORS origins |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy to read `X-Forwarded-For` |
| `DAILY_LIMIT` | `3` | Tailorings per IP per rolling 24 hours |
| `ADD_KW_DAILY_LIMIT` | `15` | Keyword-insert calls per IP per rolling 24 hours |
| `COMPILE_HOURLY_LIMIT` | `60` | Compile requests per IP per hour |

### Frontend
| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `""` | Backend base URL when hosted on a separate origin |

---

## Project Structure

```text
bespokecv/
├── backend/
│   ├── ai.py              # Gemini calls, fallback/cooldown, section locking, diffs
│   ├── ats.py             # Deterministic keyword matching & pdftotext check
│   ├── compile.py         # LaTeX compilation & in-memory PNG preview
│   ├── main.py            # FastAPI routes, streaming steps, rate limits
│   ├── Dockerfile         # Single-container API image
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── src/
│   │   ├── App.jsx        # Landing, Input, Loading, Workspace, History
│   │   ├── LatexEditor.jsx# Syntax-highlighted editor + live check + .tex upload
│   │   ├── Particles.jsx  # Interactive breeze dot-grid canvas
│   │   ├── style.css
│   │   └── assets/
│   └── vite.config.js
└── latex-sandbox/
    └── Dockerfile         # Isolated local pdflatex sandbox
```
