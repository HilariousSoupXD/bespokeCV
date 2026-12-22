import { useEffect, useRef, useState } from "react";

const HOW_STEPS = [
  { n: "1", title: "Paste your .tex + JD", desc: "Upload or paste a single-file LaTeX resume and the target job description." },
  { n: "2", title: "Tailored & format-safe", desc: "Tailors your most relevant work first, kept on one page with your layout locked." },
  { n: "3", title: "ATS check & missing skills", desc: "Shows which JD keywords your PDF hits. Tick any real skills you missed to add them." },
  { n: "4", title: "Ready to download", desc: "Download a polished PDF with tailored metadata and a role-matched filename." },
];

export function HowItWorksMenu() {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrapRef = useRef(null);
  const leaveTimer = useRef(null);
  const open = hovered || pinned;

  useEffect(() => {
    if (!pinned && !hovered) return;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setPinned(false);
        setHovered(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned, hovered]);

  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);

  const onEnter = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    setHovered(true);
  };
  const onLeave = () => {
    if (pinned) return;
    leaveTimer.current = setTimeout(() => setHovered(false), 120);
  };

  return (
    <div className="hiw-wrap" ref={wrapRef} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <button
        type="button"
        className={`hiw-trigger ${open ? "on" : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setPinned((p) => !p)}
      >
        <span>How it works</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <path d="M9.4 9.3a2.6 2.6 0 0 1 5.05.9c0 1.75-2.45 2.25-2.45 3.8" />
          <circle cx="12" cy="17.2" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      </button>

      {open && (
        <div className="hiw-pop" role="dialog" aria-label="How bespokecv works">
          <ol className="hiw-list">
            {HOW_STEPS.map((s) => (
              <li key={s.n}>
                <span className="hiw-num">{s.n}</span>
                <div>
                  <b>{s.title}</b>
                  <p>{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

const BEATS = [
  { id: "diff", label: "LaTeX Diff" },
  { id: "meta", label: "PDF Metadata" },
  { id: "name", label: "Smart Rename" },
];

export function ExampleModal({ open, onClose }) {
  const [beat, setBeat] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setBeat(0);
    const onKey = (e) => { if (e.key === "Escape") closeRef.current?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div className="ex-backdrop" role="presentation" onClick={onClose}>
      <div
        className="ex-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Example output preview"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ex-top">
          <div className="ex-tabs" role="tablist" aria-label="Preview steps">
            {BEATS.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={beat === i}
                className={beat === i ? "on" : ""}
                onClick={() => setBeat(i)}
              >
                {b.label}
              </button>
            ))}
          </div>
          <button type="button" className="ex-close" aria-label="Close preview" onClick={onClose}>×</button>
        </div>

        <div className="ex-stage" key={beat}>
          {beat === 0 && (
            <div className="ex-card">
              <div className="ex-card-head">
                <span className="hiw-kicker">LATEX DIFF</span>
                <span className="ex-badge">TARGET ROLE: DATA ANALYST</span>
              </div>
              <div className="ex-split">
                <div className="ex-col">
                  <span className="ex-col-lbl">BEFORE</span>
                  <code className="ex-diff-code">
                    <span className="ex-wrap">{"\\resumeItem{"}</span>
                    <span className="ex-diff-body">
                      {"Built a "}
                      <span className="ex-diff-old">web app with</span>
                      {" Flask and SQLite "}
                      <span className="ex-diff-old">for student data</span>
                    </span>
                    <span className="ex-wrap">{"}"}</span>
                  </code>
                  <p className="ex-pill ex-minus">- Generic wording</p>
                </div>
                <div className="ex-col ex-col-after">
                  <span className="ex-col-lbl">TAILORED</span>
                  <code className="ex-diff-code">
                    <span className="ex-wrap">{"\\resumeItem{"}</span>
                    <span className="ex-diff-body">
                      {"Built a Flask and SQLite "}
                      <span className="ex-diff-new">analytics platform enabling SQL querying and CSV reporting</span>
                    </span>
                    <span className="ex-wrap">{"}"}</span>
                  </code>
                  <p className="ex-pill ex-plus">+ Matched to the JD</p>
                </div>
              </div>
            </div>
          )}

          {beat === 1 && (
            <div className="ex-card">
              <div className="ex-card-head">
                <span className="hiw-kicker">EMBEDDED PDF METADATA</span>
                <span className="ex-badge">AUTOMATIC</span>
              </div>
              <pre className="ex-meta">
                <span className="ex-dim">{"\\hypersetup{\n"}</span>
                {"  pdftitle={"}<span className="ex-hl">{"Maya Nair - Data Analyst"}</span>{"},\n"}
                {"  pdfsubject={"}<span className="ex-hl">{"Resume for Data Analyst - SQL, Python, Pandas"}</span>{"},\n"}
                {"  pdfkeywords={"}<span className="ex-hl">{"SQL, Python, Pandas, NumPy, SQLite, Dashboards"}</span>{"},\n"}
                <span className="ex-dim">{"  pdfauthor={Maya Nair}  % locked\n}"}</span>
              </pre>
              <p className="ex-caption">Embedded straight inside the PDF for ATS parsers.</p>
            </div>
          )}

          {beat === 2 && (
            <div className="ex-card">
              <div className="ex-card-head">
                <span className="hiw-kicker">SMART FILE RENAMING</span>
                <span className="ex-badge">READY TO SEND</span>
              </div>
              <div className="ex-rename">
                <div className="ex-file old">
                  <span className="ex-file-lbl">BEFORE</span>
                  <code>Resume_final_v3.pdf</code>
                </div>
                <span className="ex-arrow" aria-hidden="true">→</span>
                <div className="ex-file new">
                  <span className="ex-file-lbl">DOWNLOAD</span>
                  <code>Maya_Nair_<span className="ex-hl">Data_Analyst</span>_<span className="ex-hl">SQL</span>.pdf</code>
                </div>
              </div>
              <p className="ex-caption">Every downloaded PDF is automatically named with the target role and top truthful keywords (and stays editable).</p>
            </div>
          )}
        </div>

        <div className="ex-foot">
          <div className="ex-dots" aria-hidden="true">
            {BEATS.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className={`ex-dot ${beat === i ? "on" : ""}`}
                onClick={() => setBeat(i)}
                aria-label={`Show ${b.label}`}
              />
            ))}
          </div>
          <div className="ex-nav">
            <button
              type="button"
              className="ex-arrow-btn"
              aria-label="Previous step"
              disabled={beat === 0}
              onClick={() => setBeat((b) => Math.max(0, b - 1))}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <path d="M11 6l-6 6 6 6" />
              </svg>
            </button>
            <button
              type="button"
              className="ex-arrow-btn"
              aria-label="Next step"
              disabled={beat === BEATS.length - 1}
              onClick={() => setBeat((b) => Math.min(BEATS.length - 1, b + 1))}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="M13 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
