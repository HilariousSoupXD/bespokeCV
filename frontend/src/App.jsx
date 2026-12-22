import { useState, useMemo, useEffect, useRef, useId } from "react";
import LatexEditor from "./LatexEditor";
import { HowItWorksMenu, ExampleModal } from "./LandingExtras";
import mountainsImg from "./assets/mountains.webp";

const HISTORY_KEY = "bcv:history";
const LATEX_KEY = "bcv:latex";
const STATUSES = ["Not applied", "Applied", "Interview", "Rejected"];
const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const load = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const loadHistory = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const saveHistory = (items) => {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items)); } catch {}
};

async function post(url, body) {
  const r = await fetch(`${API_BASE}${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || "Something went wrong.");
  return d;
}

async function streamTailor(body, onStep) {
  const r = await fetch(`${API_BASE}/api/tailor/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) {
    const d = await r.json().catch(() => ({}));
    throw new Error(d.message || "Something went wrong.");
  }
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let doneData = null;

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    if (msg.type === "step") onStep(msg.step);
    else if (msg.type === "error") throw new Error(msg.message || "Something went wrong.");
    else if (msg.type === "done") doneData = msg.data;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) handleLine(line);
  }
  if (buffer.trim()) handleLine(buffer);
  if (!doneData) throw new Error("Connection closed before tailoring finished. Please try again.");
  return doneData;
}

const TAILOR_STEPS = [
  { id: "checking", label: "Checking LaTeX" },
  { id: "tailoring", label: "Tailoring with AI" },
  { id: "compiling", label: "Compiling PDF" },
];

function LoadingWorkspace({ step }) {
  const norm = step === "repairing" ? "compiling" : (step || "checking");
  const curIdx = Math.max(0, TAILOR_STEPS.findIndex((s) => s.id === norm));
  return (
    <div className="loading-ws" aria-live="polite" aria-busy="true">
      <div className="card step-card">
        <div className="steps">
          {TAILOR_STEPS.map((s, i) => {
            const state = i < curIdx ? "done" : i === curIdx ? "active" : "todo";
            return (
              <div className="step-wrap" key={s.id}>
                <div className={`step ${state}`}>
                  <span className="step-dot">{state === "done" ? "✓" : ""}</span>
                  <span>{s.label}</span>
                </div>
                {i < TAILOR_STEPS.length - 1 && <span className={`step-line ${i < curIdx ? "done" : ""}`} />}
              </div>
            );
          })}
        </div>
        {step === "repairing" && (
          <p className="repair-note">Adjusting layout to fit cleanly on one page…</p>
        )}
      </div>

      <section className="ws">
        <div className="left">
          <div className="card panel-card">
            <h3>ATS Keyword Match</h3>
            <div className="ats-head">
              <div className="skel skel-ring" />
              <div className="skel-col">
                <div className="skel skel-pill" />
                <div className="skel skel-line w80" />
                <div className="skel skel-line w60" />
              </div>
            </div>
            <div className="chips">
              <div className="skel skel-chip" />
              <div className="skel skel-chip wlg" />
              <div className="skel skel-chip" />
              <div className="skel skel-chip wsm" />
            </div>
          </div>

          <div className="card panel-card">
            <h3>Missing Keyword Check</h3>
            <div className="skel skel-line w90" />
            <div className="chips">
              <div className="skel skel-chip wlg" />
              <div className="skel skel-chip" />
              <div className="skel skel-chip wsm" />
            </div>
          </div>

          <div className="card panel-card">
            <h3>Changes Made</h3>
            <div className="skel skel-line w90" />
            <div className="skel skel-line w75" />
            <div className="skel skel-line w85" />
          </div>
        </div>

        <div className="card right">
          <div className="head"><h3>Resume Preview</h3></div>
          <div className="stage skel-page">
            <div className="skel skel-head-title" />
            <div className="skel skel-line w60 center" />
            <div className="skel-spacer" />
            <div className="skel skel-sec" />
            <div className="skel skel-line w95" />
            <div className="skel skel-line w90" />
            <div className="skel skel-line w75" />
            <div className="skel-spacer" />
            <div className="skel skel-sec" />
            <div className="skel skel-line w85" />
            <div className="skel skel-line w95" />
            <div className="skel skel-line w80" />
            <div className="skel-spacer" />
            <div className="skel skel-sec" />
            <div className="skel skel-line w90" />
            <div className="skel skel-line w95" />
            <div className="skel skel-line w70" />
          </div>
        </div>
      </section>
    </div>
  );
}

const toUrl = (b64) => b64 ? URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "application/pdf" })) : "";

const formatDate = (iso) => {
  try { return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); }
  catch { return ""; }
};

const SPARKLE_PATH = "M45 35.5C46.4 42.6 49.4 45.6 56.5 47C49.4 48.4 46.4 51.4 45 58.5C43.6 51.4 40.6 48.4 33.5 47C40.6 45.6 43.6 42.6 45 35.5Z";

const Logo = ({ onClick }) => {
  const maskId = useId();
  return (
    <button className="logo logo-btn" onClick={onClick} type="button" aria-label="bespokecv home">
      <svg width="28" height="28" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="64" height="64" fill="#fff" />
            <path d={SPARKLE_PATH} fill="#000" stroke="#000" strokeWidth="7" strokeLinejoin="round" />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <path
            d="M20 8H37L50 21V46C50 51.5 45.5 56 40 56H20C14.5 56 10 51.5 10 46V18C10 12.5 14.5 8 20 8Z"
            stroke="#1b1b1b" strokeWidth="5.4" strokeLinejoin="round"
          />
          <path d="M35 8V18C35 20.8 37.2 23 40 23H50L35 8Z" fill="#1b1b1b" />
          <path d="M21 29H39" stroke="#1b1b1b" strokeWidth="4.8" strokeLinecap="round" />
          <path d="M21 38H34" stroke="#1b1b1b" strokeWidth="4.8" strokeLinecap="round" />
        </g>
        <path d={SPARKLE_PATH} fill="#ffc247" stroke="#ffc247" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <span className="logo-word"><b>bespoke</b><span className="logo-cv">cv</span></span>
    </button>
  );
};

function highlightSource(src, diffs) {
  const ranges = [];
  for (const d of diffs || []) {
    if (!d.after) continue;
    const i = src.indexOf(d.after);
    if (i >= 0) ranges.push([i, i + d.after.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  ranges.forEach(([a, b], k) => {
    if (a < at) return;
    out.push(src.slice(at, a), <mark key={k}>{src.slice(a, b)}</mark>);
    at = b;
  });
  out.push(src.slice(at));
  return out;
}

function AtsRing({ ats }) {
  const pct = ats.total ? ats.percent : 0;
  const r = 52;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);
  const color = pct >= 75 ? "#16a34a" : pct >= 50 ? "#d97706" : "#dc2626";
  const badge = pct >= 75 ? "STRONG" : pct >= 50 ? "MODERATE" : "LOW";
  return (
    <div className="ats-head">
      <div className="ring-wrap" aria-label={`${pct}% keyword match`}>
        <svg width="124" height="124" viewBox="0 0 124 124">
          <circle cx="62" cy="62" r={r} fill="none" stroke="#e9e2d3" strokeWidth="10" />
          <circle
            cx="62" cy="62" r={r} fill="none" stroke={color} strokeWidth="10"
            strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset}
            transform="rotate(-90 62 62)" style={{ transition: "stroke-dashoffset .5s ease" }}
          />
        </svg>
        <div className="ring-label">
          <span className="ring-num">{pct}%</span>
          <span className="ring-sub">MATCH</span>
        </div>
      </div>
      <div className="ats-meta">
        <span className="ats-pill" style={{ background: `${color}1f`, color }}>{badge}</span>
        <p className="ats-count"><b>{ats.matched_count} of {ats.total}</b> JD keywords found</p>
        <p className={`ats-pdf ${ats.pdf_text_ok ? "ok" : "bad"}`}>
          {ats.pdf_text_ok ? "✓" : "⚠"} {ats.pdf_text_note}
        </p>
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState("landing");
  const [showExample, setShowExample] = useState(false);
  const [latex, setLatex] = useState(() => load(LATEX_KEY));
  const [job, setJob] = useState(""); const [company, setCompany] = useState(""); const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false); const [loadingStep, setLoadingStep] = useState(""); const [error, setError] = useState("");
  const [usageLeft, setUsageLeft] = useState(null);

  const [history, setHistory] = useState(() => loadHistory());
  const [activeId, setActiveId] = useState(null);
  const [histErr, setHistErr] = useState("");
  const [histBusyId, setHistBusyId] = useState(null);

  const [result, setResult] = useState(null);
  const [original, setOriginal] = useState("");
  const [currentLatex, setCurrentLatex] = useState("");
  const [diffs, setDiffs] = useState([]);
  const [changes, setChanges] = useState([]);
  const [ats, setAts] = useState(null);
  const [openDiff, setOpenDiff] = useState(null);

  const [selected, setSelected] = useState([]);
  const [note, setNote] = useState("");
  const [kwBusy, setKwBusy] = useState(false);
  const [kwMsg, setKwMsg] = useState("");
  const [kwErr, setKwErr] = useState("");

  const [filename, setFilename] = useState("");
  const [compare, setCompare] = useState(false);
  const [source, setSource] = useState(false);
  const [mobTab, setMobTab] = useState("details");
  const [b64, setB64] = useState("");
  const [pngB64, setPngB64] = useState("");
  const [compiling, setCompiling] = useState(false);
  const [pdfErr, setPdfErr] = useState("");
  const cache = useRef(new Map());
  const token = useRef(0);

  const ready = latex.trim() && job.trim();
  const shortJob = job.trim() && job.trim().split(/\s+/).length < 40;
  const hasActiveChanges = currentLatex !== original;
  const target = view === "workspace" ? (compare ? original : currentLatex) : "";
  const pdfUrl = useMemo(() => toUrl(b64), [b64]);

  const missingKws = ats ? ats.missing : [];
  const activeSelected = useMemo(
    () => selected.filter((k) => missingKws.includes(k)),
    [selected, missingKws]
  );

  useEffect(() => {
    return () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); };
  }, [pdfUrl]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  async function refreshUsage() {
    try {
      const r = await fetch(`${API_BASE}/api/usage`);
      if (!r.ok) return;
      const d = await r.json();
      if (typeof d.left === "number") setUsageLeft(d.left);
    } catch {}
  }

  useEffect(() => {
    refreshUsage();
  }, []);

  useEffect(() => {
    if (!target || !result) return;
    if (cache.current.has(target)) {
      const hit = cache.current.get(target);
      setB64(hit.pdf);
      setPngB64(hit.png || "");
      setPdfErr("");
      setCompiling(false);
      return;
    }
    const t = ++token.current; setCompiling(true);
    const h = setTimeout(async () => {
      try {
        const d = await post("/api/compile", { latex: target, title: `${result.name} Resume`, author: result.name });
        cache.current.set(target, { pdf: d.pdf_base64, png: d.preview_png_base64 || "" });
        if (t === token.current) { setB64(d.pdf_base64); setPngB64(d.preview_png_base64 || ""); setPdfErr(""); }
      } catch (e) {
        if (t === token.current) setPdfErr(e.message);
      }
      if (t === token.current) setCompiling(false);
    }, 200);
    return () => clearTimeout(h);
  }, [target, result]);

  function loadIntoWorkspace(data, id = null, pdfBase64 = "", pngBase64 = "") {
    setActiveId(id);
    setOriginal(data.original_latex);
    setCurrentLatex(data.latex);
    setDiffs(data.diffs || []);
    setChanges(data.changes || []);
    setAts(data.ats);
    setSelected([]);
    setNote("");
    setKwMsg("");
    setKwErr("");
    setOpenDiff(null);
    setResult(data);
    setB64(pdfBase64);
    setPngB64(pngBase64);
    setPdfErr("");
    setFilename(data.filename);
    setCompare(false);
    setSource(false);
    setMobTab("details");
    setView("workspace");
  }

  async function tailor() {
    setBusy(true); setLoadingStep("checking"); setError("");
    try {
      const d = await streamTailor(
        { latex, job_description: job, company, job_title: title },
        (step) => setLoadingStep(step)
      );
      cache.current.clear();
      cache.current.set(d.latex, { pdf: d.pdf_base64, png: d.preview_png_base64 || "" });
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry = {
        id,
        createdAt: new Date().toISOString(),
        status: "Not applied",
        name: d.name,
        company: d.company,
        job_title: d.job_title,
        filename: d.filename,
        original_latex: latex,
        latex: d.latex,
        pages_limit: d.pages_limit || 1,
        changes: d.changes || [],
        diffs: d.diffs || [],
        jd_keywords: d.jd_keywords || [],
        ats: d.ats,
        notice: d.notice || null,
      };
      if (typeof d.left === "number") setUsageLeft(d.left);
      setHistory((h) => [entry, ...h]);
      loadIntoWorkspace(entry, id, d.pdf_base64, d.preview_png_base64 || "");
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
    setLoadingStep("");
  }

  function toggleKw(kw) {
    if (kwBusy) return;
    setSelected((prev) => prev.includes(kw) ? prev.filter((x) => x !== kw) : [...prev, kw]);
  }

  async function addSelectedKeywords() {
    if (!activeSelected.length || !result || kwBusy) return;
    setKwBusy(true); setKwErr(""); setKwMsg("");
    try {
      const d = await post("/api/add-keywords", {
        original_latex: original,
        latex: currentLatex,
        keywords: activeSelected,
        note,
        jd_keywords: result.jd_keywords || [],
        name: result.name || "",
        pages_limit: result.pages_limit || 1,
      });
      cache.current.set(d.latex, { pdf: d.pdf_base64, png: d.preview_png_base64 || "" });
      setCurrentLatex(d.latex);
      setDiffs(d.diffs || []);
      setAts(d.ats);
      if (!compare) { setB64(d.pdf_base64); setPngB64(d.preview_png_base64 || ""); }
      if (d.notice) {
        setKwErr(d.notice);
      } else {
        const nextChanges = d.summary ? [...changes, d.summary] : changes;
        if (d.summary) {
          setChanges(nextChanges);
          setKwMsg(d.summary);
        }
        if (activeId) {
          setHistory((h) => h.map((item) => item.id === activeId
            ? { ...item, latex: d.latex, diffs: d.diffs || [], changes: nextChanges, ats: d.ats }
            : item));
        }
        setSelected([]);
        setNote("");
      }
    } catch (e) {
      setKwErr(e.message);
    }
    setKwBusy(false);
  }

  function updateFilename(val) {
    setFilename(val);
    if (activeId) {
      setHistory((h) => h.map((item) => item.id === activeId ? { ...item, filename: val } : item));
    }
  }

  function updateStatus(id, status) {
    setHistory((h) => h.map((item) => item.id === id ? { ...item, status } : item));
  }

  function openHistoryEntry(item) {
    setHistErr("");
    const hit = cache.current.get(item.latex);
    loadIntoWorkspace(item, item.id, hit ? hit.pdf : "", hit ? hit.png : "");
    refreshUsage();
  }

  async function downloadHistoryEntry(item) {
    setHistErr("");
    setHistBusyId(item.id);
    try {
      let hit = cache.current.get(item.latex);
      if (!hit) {
        const d = await post("/api/compile", {
          latex: item.latex,
          title: item.name ? `${item.name} Resume` : "",
          author: item.name || "",
        });
        hit = { pdf: d.pdf_base64, png: d.preview_png_base64 || "" };
        cache.current.set(item.latex, hit);
      }
      const url = toUrl(hit.pdf);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.filename || "Resume.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setHistErr(`Couldn't download "${item.filename}": ${e.message}`);
    }
    setHistBusyId(null);
  }

  function clearMyData() {
    if (!window.confirm("Remove all saved resumes and your stored LaTeX from this browser?")) return;
    try {
      localStorage.removeItem(HISTORY_KEY);
      localStorage.removeItem(LATEX_KEY);
    } catch {}
    cache.current.clear();
    setHistory([]);
    setLatex("");
    setActiveId(null);
    setResult(null);
    setOriginal("");
    setCurrentLatex("");
    setDiffs([]);
    setChanges([]);
    setAts(null);
    setB64("");
    setPngB64("");
    setHistErr("");
  }

  const Top = ({ cta }) => (
    <header className="top">
      <Logo onClick={() => setView("landing")} />
      {view !== "landing" && (
        <nav>
          <button className={`pill ${view === "workspace" || view === "input" ? "on" : ""}`} onClick={() => setView(result ? "workspace" : "input")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M8 13h8" />
              <path d="M8 17h6" />
            </svg>
            <span>Workspace</span>
          </button>
          <button className={`pill ${view === "history" ? "on" : ""}`} onClick={() => { setHistErr(""); setView("history"); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>History</span>
          </button>
        </nav>
      )}
      {cta}
    </header>
  );

  if (view === "landing") return (
    <div className="landing-shell">
      <div className="hero-scene" aria-hidden="true">
        <div className="sun sun-hero" />
        <img className="mountains" src={mountainsImg} alt="" draggable="false" />
      </div>
      <div className="hiw-corner">
        <HowItWorksMenu />
      </div>
      <main className="landing">
        <Top />
        <section className="hero">
          <div className="hero-copy">
            <h1>Tailor your<br />resume for the<br /><em>perfect role.</em></h1>
            <p className="sub">A thoughtful edit can change everything. Shape your LaTeX resume around the work you want - without losing your voice.</p>
            <div className="cta">
              <button className="btn dark big" onClick={() => setView("input")}><span>Get Started</span><span className="btn-arrow" aria-hidden="true">→</span></button>
              <button className="btn ghost big" type="button" onClick={() => setShowExample(true)}>See Example</button>
            </div>
            <ul className="feats">
              <li>
                <span className="feat-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 3l7.5 18 3-7.5 7.5-3L3 3z" />
                  </svg>
                </span>
                <div><b>Job Match</b><span>Align with any JD</span></div>
              </li>
              <li>
                <span className="feat-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M8.5 12.2l2.3 2.3 4.7-4.8" />
                  </svg>
                </span>
                <div><b>ATS Check</b><span>Real keyword count</span></div>
              </li>
              <li>
                <span className="feat-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 8l-4 4 4 4" />
                    <path d="M16 8l4 4-4 4" />
                    <path d="M13.5 6l-3 12" />
                  </svg>
                </span>
                <div><b>Smart Diffs</b><span>Keep every change clear</span></div>
              </li>
            </ul>
          </div>
        </section>
      </main>
      <ExampleModal
        open={showExample}
        onClose={() => setShowExample(false)}
      />
    </div>
  );

  if (view === "history") return (
    <main>
      <Top />
      <div className="hist-head">
        <div>
          <h2 className="h2" style={{ marginBottom: 4 }}>History</h2>
          <p className="muted">Saved only in this browser.</p>
        </div>
        {(history.length > 0 || latex) && (
          <button className="btn soft" onClick={clearMyData}>Clear my data</button>
        )}
      </div>
      {histErr && <p className="err">{histErr}</p>}
      {history.length === 0 ? (
        <div className="card empty-hist">
          <p><b>No saved resumes yet.</b></p>
          <p className="muted">Every resume you tailor is saved automatically here so you can track status, reopen, or download it again.</p>
          <button className="btn yellow" onClick={() => setView("input")}>Tailor a resume →</button>
        </div>
      ) : (
        <div className="hist-list">
          {history.map((item) => (
            <article className="card hist-item" key={item.id}>
              <div className="hist-main">
                <div className="hist-title">
                  <b>{item.company || "Unknown company"}</b>
                  <span className="muted">{item.job_title || "Untitled role"}</span>
                </div>
                <div className="hist-meta">
                  <span>{formatDate(item.createdAt)}</span>
                  {item.ats && item.ats.total > 0 && (() => {
                    const p = item.ats.percent;
                    const cls = p >= 75 ? "strong" : p >= 50 ? "mod" : "low";
                    return <span className={`ats-mini ${cls}`}>{item.ats.matched_count}/{item.ats.total} ({p}%)</span>;
                  })()}
                </div>
              </div>
              <div className="hist-actions">
                <select
                  className="status-sel"
                  aria-label="Application status"
                  value={item.status || "Not applied"}
                  onChange={(e) => updateStatus(item.id, e.target.value)}
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button className="btn soft" onClick={() => openHistoryEntry(item)}>Open</button>
                <button
                  className="btn yellow"
                  disabled={histBusyId === item.id}
                  onClick={() => downloadHistoryEntry(item)}
                >
                  {histBusyId === item.id ? "Building…" : "Download PDF"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );

  if (view === "input") return (
    <main><Top />
      {busy ? <LoadingWorkspace step={loadingStep} /> : (
        <>
          <h2 className="h2">Paste your resume and the job</h2>
          <section className="grid2">
            <div className="card input-card"><label>Your LaTeX resume</label>
              <LatexEditor value={latex} placeholder="\documentclass{article} ..." onChange={(val) => { setLatex(val); save(LATEX_KEY, val); }} /></div>
            <div className="card input-card"><label>Job description</label>
              <textarea value={job} onChange={(e) => setJob(e.target.value)} placeholder="Paste the job description" />
              {shortJob && <p className="warn">This job description is very short. Results may be generic.</p>}
              <div className="row"><input placeholder="Company (optional)" value={company} onChange={(e) => setCompany(e.target.value)} />
                <input placeholder="Job title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} /></div></div>
          </section>
          <p className="note">Your resume is sent to a third-party AI service, which may use it for training.</p>
          {error && <p className="err">{error}</p>}
          <div className="acts">
            <button className="btn yellow md btn-ico" disabled={!ready || busy} onClick={tailor}>
              <span>Tailor</span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" />
                <path d="m14 7 3 3" />
                <path d="M5 6v4" /><path d="M19 14v4" /><path d="M10 2v2" /><path d="M7 8H3" /><path d="M21 16h-4" /><path d="M11 3H9" />
              </svg>
            </button>
            {result && <button className="btn ghost md" disabled={busy} onClick={() => setView("workspace")}>Back to results</button>}
          </div>
        </>
      )}
    </main>
  );

  return (
    <main><Top />
      <div className="mob-tabs" role="tablist" aria-label="Workspace view">
        <button className={mobTab === "details" ? "on" : ""} role="tab" aria-selected={mobTab === "details"} onClick={() => setMobTab("details")}>ATS &amp; Changes</button>
        <button className={mobTab === "preview" ? "on" : ""} role="tab" aria-selected={mobTab === "preview"} onClick={() => setMobTab("preview")}>Preview</button>
      </div>
      <section className="ws ws-fade">
        <div className={`left ${mobTab !== "details" ? "mob-hide" : ""}`}>
          {result.notice && <p className="warn">{result.notice}</p>}

          {ats && (
            <div className="card panel-card">
              <h3>ATS Keyword Match</h3>
              <AtsRing ats={ats} />
              {ats.matched.length > 0 && (
                <div className="kw-group">
                  <span className="kw-title">Matched ({ats.matched.length})</span>
                  <div className="chips">{ats.matched.map((k) => <span className="chip ok" key={k}>✓ {k}</span>)}</div>
                </div>
              )}
              {ats.missing.length > 0 && (
                <div className="kw-group">
                  <span className="kw-title">Missing ({ats.missing.length})</span>
                  <div className="chips">{ats.missing.map((k) => <span className="chip miss" key={k}>{k}</span>)}</div>
                </div>
              )}
            </div>
          )}

          {ats && (missingKws.length > 0 || kwMsg || kwErr) && (
            <div className="card panel-card qa-card">
              <div className="head">
                <h3>Missing Keyword Check</h3>
                {missingKws.length > 0 && <span className="muted">{activeSelected.length} selected</span>}
              </div>
              {kwMsg && <p className="ok-note">✓ {kwMsg}</p>}
              {kwErr && <p className="err">{kwErr}</p>}
              {missingKws.length > 0 ? (
                <>
                  <p className="qa-q">Tick the missing keywords you genuinely have, then add them in one go:</p>
                  <div className="kw-checks">
                    {missingKws.map((k) => {
                      const on = activeSelected.includes(k);
                      return (
                        <label className={`kw-check ${on ? "on" : ""}`} key={k}>
                          <input type="checkbox" checked={on} disabled={kwBusy} onChange={() => toggleKw(k)} />
                          <span>{k}</span>
                        </label>
                      );
                    })}
                  </div>
                  <input
                    className="qa-input"
                    placeholder="Brief context (leave blank for Skills only)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    disabled={kwBusy}
                  />
                  <div className="acts">
                    <button className="btn yellow" disabled={!activeSelected.length || kwBusy} onClick={addSelectedKeywords}>
                      {kwBusy ? "Adding…" : `Add selected (${activeSelected.length})`}
                    </button>
                  </div>
                </>
              ) : (
                <p className="muted">All extracted JD keywords are matched ✓</p>
              )}
            </div>
          )}

          <div className="card panel-card">
            <div className="head">
              <h3>Changes Made</h3>
              <span className="muted">{diffs.length} diff{diffs.length === 1 ? "" : "s"}</span>
            </div>
            {changes.length > 0 && (
              <ul className="change-list">
                {changes.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            )}
            {diffs.length === 0 ? (
              <p className="muted">No differences from your original LaTeX.</p>
            ) : (
              <div className="diff-list">
                {diffs.map((d, i) => (
                  <article className="edit" key={i}>
                    <button className="eh" onClick={() => setOpenDiff(openDiff === i ? null : i)}>
                      <span className="tag sec">{d.section}</span>
                      <span className="eh-preview">{(d.after || d.before).slice(0, 56)}{(d.after || d.before).length > 56 ? "…" : ""}</span>
                      <span>{openDiff === i ? "⌃" : "⌄"}</span>
                    </button>
                    {openDiff === i && (
                      <div className="eb">
                        {d.before && <div className="ba"><b>Before</b><code>{d.before}</code></div>}
                        {d.after && <div className="ba"><b>After</b><code className="hl">{d.after}</code></div>}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>

          {typeof usageLeft === "number" && (
            <div className="usage">
              <span className="usage-ico" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 4.5C12.9 9.1 14.4 10.6 19 11.5C14.4 12.4 12.9 13.9 12 18.5C11.1 13.9 9.6 12.4 5 11.5C9.6 10.6 11.1 9.1 12 4.5Z" />
                  <path d="M19 3.5v3" />
                  <path d="M17.5 5h3" />
                  <circle cx="5.5" cy="18" r="1.4" />
                </svg>
              </span>
              <span className="usage-txt"><b>{usageLeft}</b> tailoring{usageLeft === 1 ? "" : "s"} left today</span>
              <span className="usage-dots" aria-hidden="true">
                {[0, 1, 2].map((i) => <span key={i} className={`u-dot ${i < usageLeft ? "on" : ""}`} />)}
              </span>
            </div>
          )}
        </div>

        <div className={`card right ${mobTab !== "preview" ? "mob-hide" : ""}`}>
          <div className="head"><h3>Resume Preview</h3>
            <div className="seg"><button className={!source ? "on" : ""} onClick={() => setSource(false)}>Preview</button><button className={source ? "on" : ""} onClick={() => setSource(true)}>Source (LaTeX)</button></div></div>
          <label className="sw"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Compare with original{!hasActiveChanges ? " (no changes yet — both versions match)" : compare ? " (showing your original)" : ""}</label>
          <div className={`stage ${compiling ? "busy" : ""}`}>
            {pdfErr && !source ? <p className="err stage-err">{pdfErr}</p> : source
              ? <pre className="src">{compare ? original : highlightSource(currentLatex, diffs)}</pre>
              : (
                <>
                  <iframe className={pngB64 ? "pdf-desktop" : ""} title="Resume preview" src={pdfUrl ? `${pdfUrl}#view=FitH` : undefined} />
                  {pngB64 && <img className="pdf-mobile" src={`data:image/png;base64,${pngB64}`} alt="Resume preview" />}
                </>
              )}
          </div>
          <div className="row foot"><input value={filename} onChange={(e) => updateFilename(e.target.value)} aria-label="File name" />
            <a className="btn yellow" href={pdfUrl || undefined} download={filename} onClick={(ev) => { if (!pdfUrl) ev.preventDefault(); }}>Download PDF</a>
            <button className="btn ghost" onClick={() => setView("input")}>Edit inputs</button></div>
        </div>
      </section>
    </main>
  );
}
