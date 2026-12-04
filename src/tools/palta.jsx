import { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";
import "../../js/palta-generator.js";
import { renderTool } from "./tool-shell";

const { PALTAS, generateBoth, formatOutput, copyPalta, exportPalta } = window.PaltaGenerator;

function useMobileViewport() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 768px)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 768px)");
    const update = () => setIsMobile(media.matches);
    update();
    if (media.addEventListener) {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    media.addListener(update);
    return () => media.removeListener(update);
  }, []);

  return isMobile;
}

function NotationPanel({ title, direction, rows, onCopy, copyText, onCopyRow, isMobile, copiedRowId }) {
  const heading = `${direction}-title`;
  return (
    <section className="notation-panel" aria-labelledby={heading}>
      <div className="notation-heading">
        <div className="notation-title-group">
          <p className="panel-kicker">{direction}</p>
          <h2 id={heading}>{title}</h2>
        </div>
        <button className="panel-copy" type="button" onClick={() => onCopy(copyText)} disabled={!rows}>Copy {title}</button>
      </div>
      <div className="notation-output" aria-live="polite">
        {rows?.length ? rows.map((row, index) => {
          const rowId = `${direction}-${index}`;
          const isCopied = isMobile && copiedRowId === rowId;
          return (
            <article
              className={`notation-row${isCopied ? " is-copied" : ""}`}
              key={index}
              onClick={isMobile ? (event) => {
                if (event.target.closest("button")) return;
                if (window.getSelection?.()?.toString()) return;
                onCopyRow(row, rowId);
              } : undefined}
            >
              <span className="row-number">{String(index + 1).padStart(2, "0")}</span>
              <p className="row-notes">{row}</p>
              <button className="copy-row" type="button" aria-label={`Copy ${title} row ${index + 1}`}
                onClick={() => onCopyRow(row, rowId)}>Copy</button>
            </article>
          );
        }) : (
          <p className="empty-output">{rows ? "No valid notes can be formed within this octave." : `Enter a formula to generate ${direction} notes.`}</p>
        )}
      </div>
    </section>
  );
}

function Palta() {
  const [formula, setFormula] = useState(PALTAS[0]);
  const [preset, setPreset] = useState("0");
  const [reset, setReset] = useState(false);
  const [status, setStatus] = useState(null);
  const [copiedRowId, setCopiedRowId] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const infoRef = useRef(null);
  const isMobile = useMobileViewport();
  let result;
  let error;
  if (!reset) {
    try {
      result = generateBoth(formula);
    } catch (exception) {
      error = exception.message;
    }
  }

  const announce = (text) => setStatus({ text });
  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(null), 2400);
    return () => window.clearTimeout(timeout);
  }, [status]);

  useEffect(() => {
    if (!copiedRowId) return;
    const timeout = window.setTimeout(() => setCopiedRowId(null), 1200);
    return () => window.clearTimeout(timeout);
  }, [copiedRowId]);

  useEffect(() => {
    if (!helpOpen) return;
    const handlePointerDown = (event) => {
      if (!infoRef.current?.contains(event.target)) setHelpOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setHelpOpen(false);
        if (infoRef.current?.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [helpOpen]);

  function updateFormula(value, selected = "") {
    setFormula(value);
    setPreset(selected);
    setReset(false);
  }

  function textFor(direction) {
    if (!result) return "";
    const title = preset === "" ? "CUSTOM PALTA" : `PALTA ${Number(preset) + 1}`;
    const header = `${title}\nFormula: ${result.formula}`;
    const ascending = `ASCENDING:\n${formatOutput(result.ascending)}`;
    const descending = `DESCENDING:\n${formatOutput(result.descending)}`;
    if (direction === "ascending") return `${header}\n\n${ascending}`;
    if (direction === "descending") return `${header}\n\n${descending}`;
    return `${header}\n\n${ascending}\n\n${descending}`;
  }

  async function copy(text, message = "Notation copied to clipboard.") {
    try {
      await copyPalta(text);
      announce(message);
    } catch {
      announce("Copy was unavailable. Select the notation to copy it manually.");
    }
  }

  async function handleCopyRow(row, rowId) {
    try {
      await copyPalta(row);
      setCopiedRowId(rowId);
      announce(isMobile ? "Copied" : "Row copied to clipboard.");
    } catch {
      announce("Copy was unavailable. Select the notation to copy it manually.");
    }
  }

  return (
    <>
      <main className="notes-main palta-main">
        <section className="notes-hero">
          <div className="container">
            <h1>Hindustani Classical <span>Palta Generator</span></h1>
          </div>
        </section>
        <section className="container palta-workspace" aria-labelledby="paltaControlsTitle">
          <div className="formula-area">
            <div className="control-heading"><h2 id="paltaControlsTitle">Enter the Palta formula</h2></div>
            <div className="formula-controls">
              <label className="sr-only" htmlFor="paltaSelect">Choose predefined Palta</label>
              <select id="paltaSelect" className="palta-select" value={preset}
                onChange={(event) => updateFormula(PALTAS[Number(event.target.value)], event.target.value)}>
                <option value="" disabled>Custom Palta</option>
                {PALTAS.map((_, index) => <option value={index} key={index}>Palta {index + 1}</option>)}
              </select>
              <label className="sr-only" htmlFor="paltaFormula">Palta formula</label>
              <div className="formula-input-wrap">
                <input id="paltaFormula" className="formula-input" type="text"
                  autoComplete="off" spellCheck={false}
                  placeholder="e.g. 123 123 12 1234 4321"
                  value={formula} aria-describedby="formulaHelp formulaError" aria-invalid={Boolean(error)}
                  onChange={(event) => updateFormula(event.target.value)} />
                <div className="palta-info-wrap" ref={infoRef} data-open={helpOpen}>
                  <button
                    type="button"
                    className="palta-info-btn"
                    aria-label="Formula syntax help"
                    aria-expanded={helpOpen}
                    aria-controls="formulaTooltip"
                    onClick={() => setHelpOpen((prev) => !prev)}
                  >
                    <Info size={16} aria-hidden="true" />
                  </button>
                  <div className="palta-info-popover" id="formulaTooltip" role="tooltip">
                    Use digits <code>1–8</code>, spaces between groups, and hyphens <code>-</code> for pauses. Example: <code>123 123 12 1234 4321</code>
                  </div>
                </div>
              </div>
            </div>
            <p className="formula-help" id="formulaHelp">Use digits 1–8, spaces between groups, and hyphens for pauses. Example <code>123 123 12 1234 4321</code></p>
            <p className="formula-error" id="formulaError" role="alert">{error}</p>
          </div>
          <div className="output-grid">
            <NotationPanel title="Aroha" direction="ascending" rows={result?.ascending}
              onCopy={copy} copyText={textFor("ascending")} onCopyRow={handleCopyRow}
              isMobile={isMobile} copiedRowId={copiedRowId} />
            <NotationPanel title="Avaroha" direction="descending" rows={result?.descending}
              onCopy={copy} copyText={textFor("descending")} onCopyRow={handleCopyRow}
              isMobile={isMobile} copiedRowId={copiedRowId} />
          </div>
          <div className="utility-row">
            <button className="utility-button" type="button" disabled={!result} onClick={() => copy(textFor("both"))}>Copy Both</button>
            <button className="utility-button" type="button" disabled={!result} onClick={() => {
              exportPalta(textFor("both"), "hindustani-classical-palta.txt");
              announce("TXT download started.");
            }}>Download TXT</button>
            <button className="utility-button utility-reset" type="button" onClick={() => {
              updateFormula(PALTAS[0], "0");
              setReset(true);
              announce("Generator reset.");
            }}>Reset</button>
          </div>
        </section>
      </main>
      <div className={`palta-toast${status ? " is-visible" : ""}`} role="status">{status?.text}</div>
    </>
  );
}

renderTool(<Palta />);
