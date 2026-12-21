"""Ask Gemini for a tailored LaTeX document body (preamble locked) and compute real diffs."""
import difflib, json, logging, os, re, time, httpx

log = logging.getLogger("uvicorn.error")
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")  # primary tailoring model
FAST_MODEL = os.getenv("GEMINI_FAST_MODEL", "gemini-3.5-flash-lite")  # fast model for keyword inserts
FALLBACK_MODELS = [
    m.strip()
    for m in os.getenv("GEMINI_FALLBACK_MODELS", "gemini-3.8-flash,gemini-3.5-flash-lite").split(",")
    if m.strip()
]
KEY = os.getenv("GEMINI_API_KEY", "")
COOLDOWN_SECONDS = int(os.getenv("GEMINI_COOLDOWN_SECONDS", "180"))
MODEL_TIMEOUT = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "30"))
_cooldown_until: dict[str, float] = {}

TAILOR_RULES = """You are an experienced hiring assistant and ATS optimization expert.
I will give you a job description and the sections of a LaTeX resume (from the first \\section through the last line before \\end{document}; the preamble and name/contact header are locked on the server).
Tailor the resume sections to strongly match the job description.

Rules:
1. Extract ALL relevant hard keywords from the job description:
   - required & preferred HARD technical skills, tools, languages, frameworks, analytical methodologies, and domain terms.
   - Exclude soft skills ("problem solving", "cross functional", "communication", "collaboration", "leadership", "fast learner", "team player"), company boilerplate, degree years, travel, or salary text.
   - Return 8 to 15 concrete, clean hard keywords in "jd_keywords" (e.g., "SQL", "Python", "Statistics", "Experimentation", "A/B Testing", "Test Design", "Tableau").
2. Compare the job description with the candidate's resume:
   - If a skill/keyword already exists -> rewrite & emphasize it naturally.
   - If it exists but is weak -> strengthen wording, move higher, highlight real impact.
   - If it is missing but closely supported by existing work -> rephrase truthfully using their actual project/experience details.
   - If it is NOT in the resume and cannot be assumed -> DO NOT invent it. Include it in "jd_keywords" so our app can ask the user.
3. Reorganize and focus the resume (aim for thorough, high-impact tailoring):
   - Tailor the Summary section strongly to the role using truthful JD keywords (include graduation year if already in Education).
   - Reorganize Technical Skills so the most relevant category appears first. Do NOT duplicate the same skill across two rows (remove it from the lower row if promoted to the top row).
   - Move the most relevant experience/projects higher if helpful, and keep less relevant qualifications concise and lower.
   - Rewrite relevant project/experience bullets to highlight matching responsibilities and outcomes using JD phrasing naturally (without copying word-for-word).
4. Honesty & accuracy (STRICT):
   - NEVER invent skills, numbers, metrics, certifications, jobs, or projects.
   - NEVER remove qualifiers like "synthetic", "seeded", "offline", "coursework", or "side project".
   - NEVER add unsupported claims, outcomes, or tools the original line does not state.
5. LaTeX & formatting (STRICT):
   - Return the COMPLETE tailored resume content in "body", starting at the first \\section and ending before \\end{document} (do NOT include preamble, name/contact header, \\begin{document}, or \\end{document}).
   - Change ONLY text content and item/row ordering. Keep ALL custom commands, macros, spacing, fonts, links, and dates intact.
   - Do NOT add tables, images, or icons.
   - Keep a one-page resume strictly on one page.
6. Metadata fields (do NOT touch LaTeX preamble yourself — return these as JSON strings):
   - pdf_title: "<Candidate Full Name> - Exact Job Title from the JD"
   - pdf_subject: "Resume for <Job Title> - <top 3 truthful skills>"
   - pdf_keywords: 10-15 comma-separated JD keywords that truthfully appear in the tailored resume
   - filename: First_Last_Job_Title_Keyword1_Keyword2 (underscores only, no spaces or special characters, no .pdf extension, 2-3 strongest truthful JD keywords)
7. Also return:
   - name: candidate's full name (visible in the header context provided)
   - company: company name from JD (or given value)
   - job_title: job title from JD (or given value)
   - changes: 3-6 short plain-English bullets summarizing the main edits made."""

ADD_KEYWORDS_RULES = """You are updating LaTeX resume sections to truthfully include one or more skills/keywords that the user just confirmed they have.

Rules:
1. Return the COMPLETE updated sections in "body" (do NOT include preamble, name/contact header, \\begin{document}, or \\end{document}).
2. Insert ALL confirmed keywords naturally in the MOST appropriate spot(s):
   - If the user gave a brief context/note, weave it truthfully into the relevant Skills row(s) AND (only where clearly supported by the note and fits on one page) a concise truthful phrase in the matching project/experience/summary.
   - If the user gave NO context/note, add the confirmed keywords cleanly to the most relevant Technical Skills line(s) ONLY. Do NOT invent projects, metrics, years of experience, or fake achievements.
   - Do NOT duplicate any skill that is already listed elsewhere in Technical Skills.
3. Change as little else as possible. Keep all custom commands, spacing, links, dates, and qualifiers ("synthetic", "seeded", "offline", etc.) untouched.
4. Keep the resume strictly on ONE page.
5. Return a short 1-sentence "summary" describing which keywords were added and where."""

TAILOR_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "name": {"type": "STRING"},
        "company": {"type": "STRING"},
        "job_title": {"type": "STRING"},
        "body": {"type": "STRING"},
        "changes": {"type": "ARRAY", "items": {"type": "STRING"}},
        "jd_keywords": {"type": "ARRAY", "items": {"type": "STRING"}},
        "pdf_title": {"type": "STRING"},
        "pdf_subject": {"type": "STRING"},
        "pdf_keywords": {"type": "STRING"},
        "filename": {"type": "STRING"},
    },
    "required": [
        "name", "company", "job_title", "body",
        "changes", "jd_keywords", "pdf_title", "pdf_subject", "pdf_keywords", "filename",
    ],
}

ADD_KEYWORD_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "body": {"type": "STRING"},
        "summary": {"type": "STRING"},
    },
    "required": ["body", "summary"],
}

REPAIR_RULES = """You are fixing tailored LaTeX resume sections so they compile cleanly and fit on the target page count.

Rules:
1. Return the COMPLETE fixed sections in "body" (do NOT include preamble, name/contact header, \\begin{document}, or \\end{document}).
2. If the problem is a LaTeX compile error, fix that exact syntax issue without deleting resume content unnecessarily.
3. If the problem is overflowing past the page limit, tighten wording slightly on the longest bullets/summary (and keep skills concise) so it fits comfortably on ONE page (or the requested page limit).
4. Keep ALL facts, numbers, qualifiers ("synthetic", "seeded", "offline", etc.), custom commands, spacing, links, and dates strictly truthful and intact. Never invent or drop whole sections."""

REPAIR_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "body": {"type": "STRING"},
    },
    "required": ["body"],
}

class AIBusy(Exception):
    pass

class AIConfigError(Exception):
    pass

def split_latex(latex: str):
    """Split LaTeX into (preamble, header, editable_sections, suffix).

    Locks preamble, \\begin{document}, name/contact header (up to the first \\section),
    and \\end{document} so the AI can never break the header or preamble formatting.
    """
    start = latex.find(r"\begin{document}")
    end_marker = r"\end{document}"
    end = latex.rfind(end_marker)
    if start < 0 or end < 0 or end <= start:
        raise ValueError("Your LaTeX must contain both \\begin{document} and \\end{document}.")
    doc_start = start + len(r"\begin{document}")
    preamble = latex[:start]
    inner = latex[doc_start:end]
    suffix = latex[end:]
    sec_m = re.search(r"\\section\*?\s*\{", inner)
    if sec_m:
        header = r"\begin{document}" + inner[:sec_m.start()]
        editable = inner[sec_m.start():]
        return preamble, header, editable, suffix
    # Fallback for resumes without any \section command
    return preamble, r"\begin{document}", inner, suffix

def _clean_editable(raw_body: str, has_sections: bool) -> str:
    """Strip fences and accidental preamble/header/\\end{document} wrappers."""
    txt = raw_body.strip()
    txt = re.sub(r"^```(?:latex|tex)?\s*", "", txt, flags=re.I)
    txt = re.sub(r"\s*```$", "", txt)
    end_idx = txt.rfind(r"\end{document}")
    if end_idx >= 0:
        txt = txt[:end_idx]
    if has_sections:
        sec_m = re.search(r"\\section\*?\s*\{", txt)
        if not sec_m:
            raise ValueError("AI returned resume sections without any \\section heading.")
        txt = txt[sec_m.start():]
    else:
        b_idx = txt.find(r"\begin{document}")
        if b_idx >= 0:
            txt = txt[b_idx + len(r"\begin{document}"):]
    return txt.rstrip() + "\n"

def _escape_tex_meta(value: str) -> str:
    """Escape characters that break pdflatex inside \\hypersetup{key={...}}."""
    # Preserve already-escaped sequences and escape bare special characters
    out = re.sub(r"[\r\n{}]+", " ", value).strip()
    out = re.sub(r"(?<!\\)([&%$#_])", r"\\\1", out)
    return out

def sanitize_filename(raw: str, fallback_name: str = "", fallback_company: str = "") -> str:
    cleaned = (raw or "").strip()
    if cleaned.lower().endswith(".pdf"):
        cleaned = cleaned[:-4]
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", cleaned).strip("_")
    if cleaned:
        return f"{cleaned}.pdf"
    safe = lambda s: re.sub(r"[^A-Za-z0-9]+", "", (s or "").title()) or "Resume"
    return f"{safe(fallback_name)}_{safe(fallback_company)}_Resume.pdf"

def apply_metadata(preamble: str, pdf_title="", pdf_subject="", pdf_keywords="", filename="") -> str:
    """Update ONLY the 4 approved preamble metadata entries; leave everything else untouched."""
    out = preamble
    if filename:
        fn_clean = sanitize_filename(filename).removesuffix(".pdf")
        out = re.sub(
            r"(^%\s*FILENAME:\s*)(.+)$",
            lambda m: f"{m.group(1)}{fn_clean}",
            out,
            count=1,
            flags=re.M,
        )
    for key, val in (
        ("pdftitle", pdf_title),
        ("pdfsubject", pdf_subject),
        ("pdfkeywords", pdf_keywords),
    ):
        if not val:
            continue
        escaped = _escape_tex_meta(val)
        # Match key={...} (handles simple balanced braces without newlines)
        out = re.sub(
            rf"(\b{key}\s*=\s*\{{)[^{{}}]*(\}})",
            lambda m, v=escaped: f"{m.group(1)}{v}{m.group(2)}",
            out,
            count=1,
        )
    return out

def _section_label(line: str) -> str:
    if line.lstrip().startswith("%") and "FILENAME:" in line:
        return "PDF Metadata"
    if re.search(r"\b(pdftitle|pdfsubject|pdfkeywords)\s*=", line):
        return "PDF Metadata"
    m = re.search(r"\\section\*?\{([^}]+)\}", line)
    if m:
        return re.sub(r"\\[a-zA-Z]+", "", m.group(1)).strip() or "Section"
    return ""

def compute_diffs(old_latex: str, new_latex: str):
    """Compute exact, grouped Before/After diffs per section using Python's difflib."""
    old_lines = old_latex.splitlines()
    new_lines = new_latex.splitlines()

    # Track the nearest section heading at each line index in the new (and old) source
    def build_sections(lines):
        cur = "PDF Metadata"
        labels = []
        for ln in lines:
            if ln.strip() == r"\begin{document}":
                cur = "Header"
            else:
                found = _section_label(ln)
                if found:
                    cur = found
            labels.append(cur)
        return labels

    old_sec = build_sections(old_lines)
    new_sec = build_sections(new_lines)
    sm = difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    diffs = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        before = "\n".join(old_lines[i1:i2]).strip()
        after = "\n".join(new_lines[j1:j2]).strip()
        if not before and not after:
            continue
        sec = (
            new_sec[j1] if j1 < len(new_sec)
            else (old_sec[i1] if i1 < len(old_sec) else "Resume")
        )
        diffs.append({"section": sec, "before": before, "after": after})
    return diffs

def _model_chain(primary: str) -> list[str]:
    """Build a deduplicated chain, moving models in cooldown to the back."""
    seen = set()
    now = time.monotonic()
    healthy, cooling = [], []
    for m in [primary, *FALLBACK_MODELS]:
        if m and m not in seen:
            seen.add(m)
            if _cooldown_until.get(m, 0) > now:
                cooling.append(m)
            else:
                healthy.append(m)
    return healthy + cooling

async def _call_gemini(system_text: str, user_text: str, schema: dict, primary_model: str | None = None) -> tuple[dict, str]:
    """Call Gemini with fail-fast timeout + 3-minute cooldown fallback across models."""
    if not KEY:
        raise AIConfigError("Server is missing GEMINI_API_KEY.")
    chain = _model_chain(primary_model or MODEL)
    body = {
        "systemInstruction": {"parts": [{"text": system_text}]},
        "contents": [{"parts": [{"text": user_text}]}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema},
    }
    async with httpx.AsyncClient(timeout=MODEL_TIMEOUT) as c:
        for idx, model_name in enumerate(chain):
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
            next_model = chain[idx + 1] if idx + 1 < len(chain) else None
            try:
                r = await c.post(url, params={"key": KEY}, json=body)
            except httpx.TimeoutException:
                _cooldown_until[model_name] = time.monotonic() + COOLDOWN_SECONDS
                log.warning(
                    "Gemini timed out using model %r after %.0fs (cooldown %ds)%s",
                    model_name, MODEL_TIMEOUT, COOLDOWN_SECONDS,
                    f" — falling back to {next_model!r}" if next_model else "",
                )
                continue
            if r.status_code == 200:
                _cooldown_until.pop(model_name, None)
                if idx > 0:
                    log.info("Fallback model %r succeeded", model_name)
                payload = r.json()
                candidates = payload.get("candidates") or []
                parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
                text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
                if not text:
                    _cooldown_until[model_name] = time.monotonic() + COOLDOWN_SECONDS
                    log.warning("Gemini returned empty response using model %r (cooldown %ds)", model_name, COOLDOWN_SECONDS)
                    if next_model:
                        continue
                    raise AIBusy()
                try:
                    return json.loads(text), model_name
                except json.JSONDecodeError:
                    _cooldown_until[model_name] = time.monotonic() + COOLDOWN_SECONDS
                    log.warning("Gemini returned invalid JSON using model %r (cooldown %ds)", model_name, COOLDOWN_SECONDS)
                    if next_model:
                        continue
                    raise AIBusy()
            try:
                msg = r.json()["error"]["message"]
            except Exception:
                msg = r.text[:200]
            if r.status_code in (429, 500, 503):
                _cooldown_until[model_name] = time.monotonic() + COOLDOWN_SECONDS
                log.warning(
                    "Gemini %s using model %r (cooldown %ds): %s%s",
                    r.status_code, model_name, COOLDOWN_SECONDS, msg,
                    f" — falling back to {next_model!r}" if next_model else "",
                )
                continue
            log.warning("Gemini %s using model %r: %s", r.status_code, model_name, msg)
            r.raise_for_status()
    raise AIBusy()

async def request_tailor(latex: str, job: str, company: str = "", title: str = "") -> dict:
    """Tailor only the resume sections; keep preamble + name/contact header locked."""
    preamble, header, editable, suffix = split_latex(latex)
    has_sections = bool(re.search(r"\\section\*?\s*\{", editable))
    header_hint = header.replace(r"\begin{document}", "").strip()
    prompt = (
        f"LOCKED HEADER (read-only reference for candidate name):\n{header_hint}\n\n"
        f"EDITABLE RESUME SECTIONS:\n{editable}\n\n"
        f"JOB DESCRIPTION:\n{job}\n\n"
        f"Company: {company or 'unknown'}\n"
        f"Job title: {title or 'unknown'}"
    )
    out, used_model = await _call_gemini(TAILOR_RULES, prompt, TAILOR_SCHEMA, primary_model=MODEL)
    new_editable = _clean_editable(out["body"], has_sections)
    new_preamble = apply_metadata(
        preamble,
        pdf_title=out.get("pdf_title", ""),
        pdf_subject=out.get("pdf_subject", ""),
        pdf_keywords=out.get("pdf_keywords", ""),
        filename=out.get("filename", ""),
    )
    new_latex = new_preamble + header + new_editable + suffix
    name = out.get("name", "")
    comp = company or out.get("company", "")
    job_title = title or out.get("job_title", "")
    filename = sanitize_filename(out.get("filename", ""), name, comp)
    return {
        "latex": new_latex,
        "name": name,
        "company": comp,
        "job_title": job_title,
        "filename": filename,
        "changes": out.get("changes", []),
        "jd_keywords": out.get("jd_keywords", []),
        "diffs": compute_diffs(latex, new_latex),
        "model": used_model,
    }

async def request_keywords_insert(latex: str, keywords: list[str], note: str = "") -> dict:
    """Truthfully insert one or more confirmed missing keywords using the fast model."""
    preamble, header, editable, suffix = split_latex(latex)
    has_sections = bool(re.search(r"\\section\*?\s*\{", editable))
    kw_list = ", ".join(k.strip() for k in keywords if k and k.strip())
    note_line = (
        f"User context/note: {note.strip()}"
        if note and note.strip()
        else "User context/note: none provided (add to Technical Skills only; do not invent details)."
    )
    prompt = (
        f"CONFIRMED KEYWORDS TO ADD: {kw_list}\n"
        f"{note_line}\n\n"
        f"EDITABLE RESUME SECTIONS:\n{editable}"
    )
    out, used_model = await _call_gemini(ADD_KEYWORDS_RULES, prompt, ADD_KEYWORD_SCHEMA, primary_model=FAST_MODEL)
    new_editable = _clean_editable(out["body"], has_sections)
    new_latex = preamble + header + new_editable + suffix
    return {
        "latex": new_latex,
        "summary": out.get("summary", f"Added {kw_list}"),
        "model": used_model,
    }

async def request_repair(latex: str, problem: str, pages_limit: int = 1) -> str:
    """One-shot repair pass using the fast model when tailored sections break compiling or overflow."""
    preamble, header, editable, suffix = split_latex(latex)
    has_sections = bool(re.search(r"\\section\*?\s*\{", editable))
    prompt = (
        f"PROBLEM TO FIX: {problem}\n"
        f"TARGET PAGE LIMIT: {pages_limit}\n\n"
        f"EDITABLE RESUME SECTIONS:\n{editable}"
    )
    out, _ = await _call_gemini(REPAIR_RULES, prompt, REPAIR_SCHEMA, primary_model=FAST_MODEL)
    new_editable = _clean_editable(out["body"], has_sections)
    return preamble + header + new_editable + suffix
