"""Deterministic ATS keyword matching and in-memory PDF text extraction check."""
import re, subprocess

def extract_pdf_text(pdf_bytes: bytes) -> tuple[str, bool, str]:
    """Extract text directly from PDF bytes via pdftotext (no temp files written)."""
    try:
        run = subprocess.run(
            ["pdftotext", "-layout", "-", "-"],
            input=pdf_bytes,
            capture_output=True,
            timeout=10,
        )
    except Exception:
        return "", False, "Could not run pdftotext to verify PDF readability."
    if run.returncode != 0:
        return "", False, "PDF text could not be extracted cleanly."
    text = run.stdout.decode("utf-8", errors="replace").strip()
    if len(text) < 50:
        return text, False, "Very little text extracted from the PDF — check for image-only content."
    garbled = text.count("\ufffd")
    if garbled > max(5, len(text) * 0.02):
        return text, False, "Some characters did not extract cleanly from the PDF (font encoding issue)."
    return text, True, "PDF text extracts cleanly."

# Common UK/US spelling equivalents so honest matches aren't missed
SPELLING_VARIANTS = {
    "modeling": ["modeling", "modelling"],
    "modelling": ["modeling", "modelling"],
    "modeled": ["modeled", "modelled"],
    "modelled": ["modeled", "modelled"],
    "optimization": ["optimization", "optimisation"],
    "optimisation": ["optimization", "optimisation"],
    "optimize": ["optimize", "optimise"],
    "optimise": ["optimize", "optimise"],
    "visualization": ["visualization", "visualisation"],
    "visualisation": ["visualization", "visualisation"],
    "visualize": ["visualize", "visualise"],
    "visualise": ["visualize", "visualise"],
    "analyze": ["analyze", "analyse"],
    "analyse": ["analyze", "analyse"],
    "analyzed": ["analyzed", "analysed"],
    "analysed": ["analyzed", "analysed"],
    "summarize": ["summarize", "summarise"],
    "summarise": ["summarize", "summarise"],
    "categorize": ["categorize", "categorise"],
    "categorise": ["categorize", "categorise"],
    "standardize": ["standardize", "standardise"],
    "standardise": ["standardize", "standardise"],
    "customize": ["customize", "customise"],
    "customise": ["customize", "customise"],
    "prioritize": ["prioritize", "prioritise"],
    "prioritise": ["prioritize", "prioritise"],
    "color": ["color", "colour"],
    "colour": ["color", "colour"],
    "behavior": ["behavior", "behaviour"],
    "behaviour": ["behavior", "behaviour"],
    "center": ["center", "centre"],
    "centre": ["center", "centre"],
    "catalog": ["catalog", "catalogue"],
    "catalogue": ["catalog", "catalogue"],
    "labeled": ["labeled", "labelled"],
    "labelled": ["labeled", "labelled"],
    "program": ["program", "programme"],
    "programme": ["program", "programme"],
}

def _word_pattern(word: str, allow_plural: bool = False) -> str:
    low = word.lower()
    forms = set(SPELLING_VARIANTS.get(low, [word]))
    if allow_plural and re.fullmatch(r"[A-Za-z]{3,}", word):
        expanded = set()
        for f in forms:
            fl = f.lower()
            expanded.add(f)
            if fl.endswith("ies") and len(fl) > 4:
                expanded.add(f[:-3] + "y")
            elif fl.endswith("y") and len(fl) > 3 and fl[-2] not in "aeiou":
                expanded.add(f[:-1] + "ies")
            elif fl.endswith(("ss", "us", "is")):
                expanded.add(f + "es")
            elif fl.endswith("s") and len(fl) > 3:
                expanded.add(f[:-1])
                if fl.endswith("es") and len(fl) > 4:
                    expanded.add(f[:-2])
            elif fl.endswith(("s", "x", "z", "ch", "sh")):
                expanded.add(f + "es")
            else:
                expanded.add(f + "s")
        forms = expanded
    # Deduplicate case-insensitively and match longer variants first
    uniq = sorted({f.lower(): f for f in forms}.values(), key=len, reverse=True)
    if len(uniq) == 1:
        return re.escape(uniq[0])
    return "(?:" + "|".join(re.escape(u) for u in uniq) + ")"

def _keyword_present(keyword: str, haystack: str) -> bool:
    kw = keyword.strip()
    if not kw:
        return False
    # Handle C vs C++/C# and single-letter R carefully
    if kw.upper() == "C":
        pat = r"(?<![A-Za-z0-9])C(?![A-Za-z0-9+#])"
    elif kw.upper() == "R":
        pat = r"(?<![A-Za-z0-9])R(?![A-Za-z0-9])"
    elif kw.lower() in ("c++", "c#"):
        esc = re.escape(kw)
        pat = rf"(?<![A-Za-z0-9]){esc}(?![+#])"
    else:
        tokens = re.split(r"([\s\-]+)", kw)
        parts = []
        word_indices = [i for i, t in enumerate(tokens) if t and not re.fullmatch(r"[\s\-]+", t)]
        last_word_idx = word_indices[-1] if word_indices else -1
        for i, tok in enumerate(tokens):
            if not tok:
                continue
            if re.fullmatch(r"[\s\-]+", tok):
                parts.append(r"[\s\-]+")
            else:
                parts.append(_word_pattern(tok, allow_plural=(i == last_word_idx)))
        pat = r"(?<![A-Za-z0-9])" + "".join(parts) + r"(?![A-Za-z0-9])"
    return bool(re.search(pat, haystack, flags=re.I))

def analyze_ats(pdf_bytes: bytes, jd_keywords: list[str], fallback_text: str = "") -> dict:
    """Compare JD keywords against extracted PDF text deterministically."""
    pdf_text, ok, note = extract_pdf_text(pdf_bytes)
    haystack = pdf_text if pdf_text else fallback_text

    seen = set()
    clean_kws = []
    for raw in jd_keywords or []:
        kw = re.sub(r"\s+", " ", (raw or "").strip())
        key = kw.lower()
        if kw and key not in seen:
            seen.add(key)
            clean_kws.append(kw)

    matched, missing = [], []
    for kw in clean_kws:
        if _keyword_present(kw, haystack):
            matched.append(kw)
        else:
            missing.append(kw)

    total = len(clean_kws)
    matched_count = len(matched)
    percent = round((matched_count / total) * 100) if total else 0

    return {
        "matched": matched,
        "missing": missing,
        "matched_count": matched_count,
        "total": total,
        "percent": percent,
        "pdf_text_ok": ok,
        "pdf_text_note": note,
    }
