# Deployment Dockerfile (single container with COMPILE_MODE=direct, non-root user)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    COMPILE_MODE=direct \
    HOME=/tmp \
    TEXMFVAR=/tmp/texmf-var

# Install minimal LaTeX + poppler-utils (pdftotext, pdftoppm)
RUN apt-get update && apt-get install -y --no-install-recommends \
      texlive-latex-base \
      texlive-latex-recommended \
      texlive-latex-extra \
      texlive-fonts-recommended \
      poppler-utils \
      coreutils \
    && rm -rf /var/lib/apt/lists/*

# Non-root user for safer compilation & runtime
RUN useradd --create-home --shell /bin/sh appuser
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ai.py ats.py compile.py main.py ./
RUN chown -R appuser:appuser /app

USER appuser
EXPOSE 8000

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
