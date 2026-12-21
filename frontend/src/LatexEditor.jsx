import { useMemo, useRef, useState } from "react";

// Lightweight regex tokenizer for LaTeX syntax coloring (no external dependencies).
const TOKEN_RE = /(%[^\n]*|\\\\|\\[A-Za-z@]+\*?|\\[{}[\]$&%#_]|[{}[\]]|\$+|&)/g;

function highlightLatex(src) {
  const nodes = [];
  let last = 0;
  let k = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(src)) !== null) {
    if (m.index > last) nodes.push(src.slice(last, m.index));
    const tok = m[0];
    let cls = "tok-cmd";
    if (tok.startsWith("%")) cls = "tok-com";
    else if (tok === "{" || tok === "}" || tok === "[" || tok === "]") cls = "tok-brk";
    else if (tok === "\\\\" || tok === "&" || tok.startsWith("$")) cls = "tok-sym";
    nodes.push(<span className={cls} key={k++}>{tok}</span>);
    last = m.index + tok.length;
  }
  if (last < src.length) nodes.push(src.slice(last));
  // Keep trailing blank line height aligned with the textarea
  if (src.endsWith("\n")) nodes.push("\n");
  return nodes;
}

function checkLatex(src) {
  const trimmed = (src || "").trim();
  if (!trimmed) return { kind: "empty", text: "Paste LaTeX or upload a .tex file" };

  // Strip comments and escaped characters before checking structure & brace balance
  const lines = trimmed.split("\n").map((ln) => {
    let out = "";
    for (let i = 0; i < ln.length; i++) {
      if (ln[i] === "\\" && i + 1 < ln.length) {
        i++;
        continue;
      }
      if (ln[i] === "%") break;
      out += ln[i];
    }
    return out;
  });
  const stripped = lines.join("\n");

  const hasDocClass = /\\documentclass\b/.test(trimmed);
  const hasBegin = /\\begin\s*\{\s*document\s*\}/.test(trimmed);
  const hasEnd = /\\end\s*\{\s*document\s*\}/.test(trimmed);

  let depth = 0;
  let minDepth = 0;
  for (const ch of stripped) {
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }

  if (!hasDocClass) return { kind: "warn", text: "Missing \\documentclass" };
  if (!hasBegin) return { kind: "warn", text: "Missing \\begin{document}" };
  if (!hasEnd) return { kind: "warn", text: "Missing \\end{document}" };
  if (minDepth < 0) return { kind: "warn", text: "Extra closing '}' detected" };
  if (depth > 0) return { kind: "warn", text: `${depth} unclosed '{' brace${depth === 1 ? "" : "s"}` };
  return { kind: "ok", text: "Looks like valid LaTeX" };
}

export default function LatexEditor({ value, onChange, placeholder }) {
  const gutterRef = useRef(null);
  const backRef = useRef(null);
  const fileRef = useRef(null);
  const [uploadErr, setUploadErr] = useState("");

  const lineCount = useMemo(() => (value ? value.split("\n").length : 1), [value]);
  const highlighted = useMemo(() => highlightLatex(value || ""), [value]);
  const status = useMemo(() => checkLatex(value), [value]);

  function onScroll(e) {
    const { scrollTop, scrollLeft } = e.target;
    if (gutterRef.current) gutterRef.current.scrollTop = scrollTop;
    if (backRef.current) {
      backRef.current.scrollTop = scrollTop;
      backRef.current.scrollLeft = scrollLeft;
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".tex")) {
      setUploadErr("Please choose a .tex file.");
      return;
    }
    if (file.size > 1024 * 1024) {
      setUploadErr("File is too large (max 1 MB).");
      return;
    }
    try {
      const text = await file.text();
      setUploadErr("");
      onChange(text);
    } catch {
      setUploadErr("Could not read that file.");
    }
  }

  return (
    <div className="lex-shell">
      <div className="lex-wrap">
        <div className="lex-gutter" ref={gutterRef} aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div className="lex-area">
          <pre className="lex-back" ref={backRef} aria-hidden="true">{highlighted}</pre>
          <textarea
            className="lex-input"
            spellCheck="false"
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            value={value}
            placeholder={placeholder}
            onChange={(e) => { setUploadErr(""); onChange(e.target.value); }}
            onScroll={onScroll}
            aria-label="Your LaTeX resume"
          />
        </div>
      </div>

      <div className="lex-foot">
        <span className={`lex-status ${uploadErr ? "warn" : status.kind}`}>
          {uploadErr ? (
            <>⚠ {uploadErr}</>
          ) : status.kind === "ok" ? (
            <>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 6L9 17l-5-5" />
              </svg>
              <span>{status.text}</span>
            </>
          ) : status.kind === "warn" ? (
            <>⚠ {status.text}</>
          ) : (
            <span>{status.text}</span>
          )}
        </span>

        <input
          ref={fileRef}
          type="file"
          accept=".tex,text/x-tex,text/plain"
          className="sr-only"
          onChange={onFile}
        />
        <button type="button" className="lex-upload" onClick={() => fileRef.current?.click()}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 17L17 7" />
            <path d="M8 7h9v9" />
          </svg>
          <span>Upload .tex</span>
        </button>
      </div>
    </div>
  );
}
