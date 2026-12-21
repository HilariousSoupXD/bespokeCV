"""Compile LaTeX in an isolated Docker container (no network, no shell escape, time limit)."""
import base64, io, os, re, shutil, subprocess, tempfile
from pathlib import Path
import pikepdf

IMAGE = os.getenv("LATEX_DOCKER_IMAGE", "bespokecv-latex")
COMPILE_MODE = os.getenv("COMPILE_MODE", "docker").strip().lower()  # "docker" or "direct"

class CompileError(Exception):
    def __init__(self, message, line=None):
        super().__init__(message)
        self.line = line

def compile_latex(source: str, title="", author=""):
    """Returns (pdf_bytes, page_count). Temp files are always deleted."""
    tmp = Path(tempfile.mkdtemp(prefix="bcv-"))
    try:
        (tmp / "main.tex").write_text(source, encoding="utf-8")
        pdflatex_args = [
            "timeout", "30",
            "pdflatex", "-no-shell-escape", "-interaction=nonstopmode",
            "-halt-on-error", "main.tex",
        ]
        if COMPILE_MODE == "direct":
            cmd = pdflatex_args
            run_kwargs = {
                "cwd": str(tmp),
                "env": {
                    "HOME": "/tmp",
                    "TEXMFVAR": "/tmp/texmf-var",
                    "PATH": os.getenv("PATH", "/usr/bin:/bin"),
                },
            }
            missing_msg = "PDF compiler (pdflatex) is not installed on the server."
        else:
            cmd = [
                "docker", "run", "--rm", "--network", "none", "--memory", "512m",
                "--user", f"{os.getuid()}:{os.getgid()}",
                "-e", "HOME=/tmp", "-e", "TEXMFVAR=/tmp/texmf-var",
                "-v", f"{tmp}:/work", IMAGE, *pdflatex_args,
            ]
            run_kwargs = {}
            missing_msg = "PDF compiler (Docker) is not installed on the server."
        try:
            run = subprocess.run(cmd, capture_output=True, text=True, timeout=45, **run_kwargs)
        except FileNotFoundError:
            raise CompileError(missing_msg)
        except subprocess.TimeoutExpired:
            raise CompileError("Compiling took too long.")
        pdf = tmp / "main.pdf"
        if run.returncode != 0 or not pdf.exists():
            if COMPILE_MODE != "direct":
                stderr_low = (run.stderr or "").lower()
                if "cannot connect to the docker daemon" in stderr_low or "failed to connect to the docker api" in stderr_low:
                    raise CompileError("PDF compiler (Docker) is not running.")
            log = run.stdout or ""
            m = re.search(r"^l\.(\d+)", log, re.M)
            err = re.search(r"^! (.+)$", log, re.M)
            line = int(m.group(1)) if m else None
            msg = err.group(1) if err else "LaTeX failed to compile."
            if re.search(r"File `.+' not found", log):
                msg = "A class file or image is missing. Only single-file resumes are supported."
            raise CompileError(msg, line)
        with pikepdf.open(pdf) as doc:
            pages = len(doc.pages)
            with doc.open_metadata() as meta:
                if title and not meta.get("dc:title"): meta["dc:title"] = title
                if author and not meta.get("dc:creator"): meta["dc:creator"] = [author]
            if title and "/Title" not in doc.docinfo: doc.docinfo["/Title"] = title
            if author and "/Author" not in doc.docinfo: doc.docinfo["/Author"] = author
            buf = io.BytesIO()
            doc.save(buf)
        return buf.getvalue(), pages
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

def render_preview_png(pdf_bytes: bytes, dpi: int = 150) -> str:
    """Render page 1 of a PDF to a base64 PNG in memory (for crisp mobile preview; no temp files)."""
    try:
        run = subprocess.run(
            ["pdftoppm", "-png", "-r", str(dpi), "-f", "1", "-l", "1"],
            input=pdf_bytes,
            capture_output=True,
            timeout=10,
        )
        if run.returncode == 0 and run.stdout:
            return base64.b64encode(run.stdout).decode()
    except Exception:
        pass
    return ""
