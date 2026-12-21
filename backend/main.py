import asyncio, base64, hashlib, json, logging, os, time
from collections import OrderedDict, defaultdict
import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from ai import request_tailor, request_keywords_insert, request_repair, compute_diffs, AIBusy, AIConfigError
from ats import analyze_ats
from compile import compile_latex, render_preview_png, CompileError

log = logging.getLogger("uvicorn.error")

DAILY_LIMIT = int(os.getenv("DAILY_LIMIT", "3"))
ADD_KW_DAILY_LIMIT = int(os.getenv("ADD_KW_DAILY_LIMIT", "15"))
COMPILE_HOURLY_LIMIT = int(os.getenv("COMPILE_HOURLY_LIMIT", "60"))
TRUST_PROXY = os.getenv("TRUST_PROXY", "0").strip().lower() in ("1", "true", "yes")

usage = defaultdict(list)          # ip -> timestamps (tailor / 24h)
add_kw_usage = defaultdict(list)   # ip -> timestamps (add-keywords / 24h)
compile_usage = defaultdict(list)  # ip -> timestamps (compile / 1h)
ORIG_CACHE_MAX = 32
_orig_compile_cache: OrderedDict[str, tuple[bytes, int]] = OrderedDict()

def _client_ip(request: Request) -> str:
    """Return real visitor IP when running behind a trusted reverse proxy."""
    if TRUST_PROXY:
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            first = fwd.split(",")[0].strip()
            if first:
                return first
    return request.client.host if request.client else "unknown"

def _check_rate_limit(bucket: defaultdict, ip: str, limit: int, window_s: int) -> tuple[bool, int]:
    """Prune expired timestamps and return (allowed, retry_after_s)."""
    now = time.time()
    recent = [t for t in bucket[ip] if now - t < window_s]
    bucket[ip] = recent
    if len(recent) >= limit:
        retry_after = max(1, int(window_s - (now - recent[0])))
        return False, retry_after
    return True, 0

def _compile_original_cached(latex: str) -> tuple[bytes, int]:
    """Cache original LaTeX compiles in memory by SHA-256 to skip repeat Docker runs."""
    key = hashlib.sha256(latex.encode("utf-8")).hexdigest()
    hit = _orig_compile_cache.get(key)
    if hit is not None:
        _orig_compile_cache.move_to_end(key)
        return hit
    result = compile_latex(latex)
    _orig_compile_cache[key] = result
    if len(_orig_compile_cache) > ORIG_CACHE_MAX:
        _orig_compile_cache.popitem(last=False)
    return result

ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()
]

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

class TailorIn(BaseModel):
    latex: str = Field(max_length=100_000)
    job_description: str = Field(max_length=40_000)
    company: str = Field(default="", max_length=200)
    job_title: str = Field(default="", max_length=200)

class AddKeywordsIn(BaseModel):
    original_latex: str = Field(max_length=100_000)
    latex: str = Field(max_length=100_000)
    keywords: list[str] = Field(max_length=30)
    note: str = Field(default="", max_length=1_000)
    jd_keywords: list[str] = Field(default_factory=list, max_length=30)
    name: str = Field(default="", max_length=200)
    pages_limit: int = Field(default=1, ge=1, le=10)

class CompileIn(BaseModel):
    latex: str = Field(max_length=100_000)
    title: str = Field(default="", max_length=200)
    author: str = Field(default="", max_length=200)

def err(code, kind, message, **extra):
    return JSONResponse({"error": kind, "message": message, **extra}, status_code=code)

async def _tailor_events(body: TailorIn, ip: str):
    """Async generator yielding live step events, ending in either 'done' or 'error'."""
    now = time.time()
    usage[ip] = [t for t in usage[ip] if now - t < 86400]
    if len(usage[ip]) >= DAILY_LIMIT:
        hrs = max(1, round((86400 - (now - usage[ip][0])) / 3600))
        yield {
            "type": "error", "code": 429, "error": "daily_limit",
            "message": f"You've used all {DAILY_LIMIT} tailorings today. Come back in about {hrs} hours.",
        }
        return

    # 1. Original must compile before spending an AI call
    yield {"type": "step", "step": "checking", "label": "Checking LaTeX"}
    try:
        orig_pdf, pages0 = await asyncio.to_thread(_compile_original_cached, body.latex)
    except CompileError as e:
        where = f" (line {e.line})" if e.line else ""
        yield {
            "type": "error", "code": 422, "error": "compile",
            "message": f"Your LaTeX doesn't compile{where}: {e}", "line": e.line,
        }
        return

    # 2. Ask the AI for a body-only rewrite + metadata + JD keywords (no resume text logged)
    yield {"type": "step", "step": "tailoring", "label": "Tailoring with AI"}
    t_ai = time.monotonic()
    try:
        out = await request_tailor(body.latex, body.job_description, body.company, body.job_title)
    except AIConfigError as e:
        yield {"type": "error", "code": 500, "error": "config", "message": str(e)}
        return
    except AIBusy:
        yield {
            "type": "error", "code": 503, "error": "ai_busy",
            "message": "The AI is busy right now. Try again later. Your text is still in the boxes.",
        }
        return
    except httpx.HTTPStatusError as e:
        log.warning("Gemini HTTP error status=%s", e.response.status_code)
        yield {
            "type": "error", "code": 502, "error": "ai_error",
            "message": "The AI service rejected the request. Check the server API key and logs.",
        }
        return
    except ValueError as e:
        yield {"type": "error", "code": 422, "error": "invalid_latex", "message": str(e)}
        return

    ai_s = time.monotonic() - t_ai
    usage[ip].append(now)
    add_kw_usage[ip].append(time.time())
    new_src = out["latex"]
    used_model = out["model"]
    diffs = out["diffs"]
    changes = out["changes"]
    name = out["name"]
    notice = None

    # 3. Compile tailored result; try 1 automatic repair pass before falling back to original
    yield {"type": "step", "step": "compiling", "label": "Compiling PDF"}

    def _compile_checked(src):
        p, n = compile_latex(src, title=f"{name} Resume", author=name)
        if n > pages0:
            raise CompileError(f"Overflowed to {n} pages (limit is {pages0}).")
        return p, n

    repaired = False
    try:
        pdf, pages = await asyncio.to_thread(_compile_checked, new_src)
    except CompileError as e1:
        where = f" (line {e1.line})" if e1.line else ""
        reason = f"{e1}{where}"
        log.warning("Tailor model=%r first compile failed: %s — retrying repair", used_model, reason)
        yield {"type": "step", "step": "repairing", "label": "Adjusting to fit cleanly"}
        try:
            fixed_src = await request_repair(new_src, reason, pages_limit=pages0)
            pdf, pages = await asyncio.to_thread(_compile_checked, fixed_src)
            new_src = fixed_src
            diffs = compute_diffs(body.latex, new_src)
            repaired = True
        except (CompileError, AIBusy, ValueError) as e2:
            log.warning("Tailor model=%r repair failed: %s — keeping original", used_model, e2)
            new_src, diffs, changes = body.latex, [], []
            pdf, pages = orig_pdf, pages0
            detail = "added an extra page" if "Overflowed" in str(e1) else "had a LaTeX syntax error"
            notice = f"The AI's changes {detail} even after retrying, so your original was kept."

    ats, preview_png = await asyncio.gather(
        asyncio.to_thread(analyze_ats, pdf, out["jd_keywords"], new_src),
        asyncio.to_thread(render_preview_png, pdf),
    )
    log.info(
        "Tailor model=%r ai_s=%.1f diffs=%d ats=%d/%d (%d%%) repaired=%s fallback=%s",
        used_model, ai_s, len(diffs), ats["matched_count"], ats["total"], ats["percent"], repaired, bool(notice),
    )

    yield {
        "type": "done",
        "data": {
            "pdf_base64": base64.b64encode(pdf).decode(),
            "preview_png_base64": preview_png,
            "latex": new_src,
            "pages": pages,
            "pages_limit": pages0,
            "changes": changes,
            "diffs": diffs,
            "jd_keywords": out["jd_keywords"],
            "ats": ats,
            "notice": notice,
            "left": DAILY_LIMIT - len(usage[ip]),
            "name": name,
            "company": out["company"],
            "job_title": out["job_title"],
            "filename": out["filename"],
        },
    }

@app.post("/api/tailor")
async def tailor(body: TailorIn, request: Request):
    async for ev in _tailor_events(body, _client_ip(request)):
        if ev["type"] == "error":
            extra = {k: v for k, v in ev.items() if k not in ("type", "code", "error", "message")}
            return err(ev["code"], ev["error"], ev["message"], **extra)
        if ev["type"] == "done":
            return ev["data"]

@app.post("/api/tailor/stream")
async def tailor_stream(body: TailorIn, request: Request):
    ip = _client_ip(request)

    async def gen():
        async for ev in _tailor_events(body, ip):
            yield json.dumps(ev) + "\n"

    return StreamingResponse(
        gen(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.post("/api/add-keywords")
async def add_keywords(body: AddKeywordsIn, request: Request):
    ip = _client_ip(request)
    allowed, retry_after = _check_rate_limit(add_kw_usage, ip, ADD_KW_DAILY_LIMIT, 86400)
    if not allowed:
        hrs = max(1, round(retry_after / 3600))
        return err(429, "rate_limit", f"Keyword update limit reached ({ADD_KW_DAILY_LIMIT}/day). Try again in about {hrs} hours.")
    kws = [k.strip() for k in body.keywords if k and k.strip()]
    if not kws:
        return err(400, "bad_keywords", "No keywords selected.")
    t_kw = time.monotonic()
    try:
        out = await request_keywords_insert(body.latex, kws, body.note)
    except AIConfigError as e:
        return err(500, "config", str(e))
    except AIBusy:
        return err(503, "ai_busy", "The AI is busy right now. Try again in a moment.")
    except httpx.HTTPStatusError as e:
        log.warning("Gemini HTTP error in add-keywords status=%s", e.response.status_code)
        return err(502, "ai_error", "The AI service rejected the request. Check the server API key and logs.")
    except ValueError as e:
        return err(422, "invalid_latex", str(e))

    add_kw_usage[ip].append(time.time())
    new_src = out["latex"]
    used_model = out["model"]
    notice = None
    summary = out["summary"]
    title = f"{body.name} Resume" if body.name else ""
    try:
        pdf, pages = await asyncio.to_thread(compile_latex, new_src, title, body.name)
        if pages > max(1, body.pages_limit):
            raise CompileError("Adding these keywords pushed the resume onto an extra page.")
    except CompileError as e:
        new_src = body.latex
        pdf, pages = await asyncio.to_thread(compile_latex, body.latex, title, body.name)
        summary = ""
        notice = f"Couldn't add the selected keywords safely ({e}), so the previous version was kept."

    diffs = compute_diffs(body.original_latex, new_src)
    ats, preview_png = await asyncio.gather(
        asyncio.to_thread(analyze_ats, pdf, body.jd_keywords, new_src),
        asyncio.to_thread(render_preview_png, pdf),
    )
    log.info(
        "AddKeywords model=%r ai_s=%.1f count=%d ok=%s ats=%d/%d (%d%%)",
        used_model, time.monotonic() - t_kw, len(kws), not notice, ats["matched_count"], ats["total"], ats["percent"],
    )

    return {
        "pdf_base64": base64.b64encode(pdf).decode(),
        "preview_png_base64": preview_png,
        "latex": new_src,
        "pages": pages,
        "diffs": diffs,
        "ats": ats,
        "summary": summary,
        "notice": notice,
    }

@app.post("/api/compile")
async def compile_only(body: CompileIn, request: Request):
    """Recompile for compare/source toggles. Does not use the AI or the daily limit."""
    ip = _client_ip(request)
    allowed, retry_after = _check_rate_limit(compile_usage, ip, COMPILE_HOURLY_LIMIT, 3600)
    if not allowed:
        mins = max(1, round(retry_after / 60))
        return err(429, "rate_limit", f"Too many compile requests. Try again in about {mins} minutes.")
    compile_usage[ip].append(time.time())
    try:
        pdf, pages = await asyncio.to_thread(compile_latex, body.latex, body.title, body.author)
    except CompileError as e:
        return err(422, "compile", f"This version doesn't compile: {e}", line=e.line)
    preview_png = await asyncio.to_thread(render_preview_png, pdf)
    return {
        "pdf_base64": base64.b64encode(pdf).decode(),
        "preview_png_base64": preview_png,
        "pages": pages,
    }

@app.get("/api/usage")
def get_usage(request: Request):
    ip = _client_ip(request)
    now = time.time()
    used = [t for t in usage[ip] if now - t < 86400]
    usage[ip] = used
    return {"left": max(0, DAILY_LIMIT - len(used))}
