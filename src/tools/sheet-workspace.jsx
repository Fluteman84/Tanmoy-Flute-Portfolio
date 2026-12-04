import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Compass,
  Disc3,
  Info,
  Maximize2,
  Mic,
  Minimize2,
  Music,
  Pause,
  Play,
  Repeat,
  Search,
  X,
} from "lucide-react";
import { Header } from "../components/header";
import {
  MUSICIAN_FORMATS,
  SONG_INDEX_URL,
  fetchJson,
  filterSongIndex,
  parseSongDocument,
  parseSongIndex,
  resolveSongFilePath,
} from "../lib/song-parser";
import "../../css/musicians-sheet.css";

const FORMAT_ICONS = {
  drums: Disc3,
  guitar: Music,
  bass: Compass,
  "main-artist": Mic,
};

function getCompactRepeatCue(format, view) {
  if (!view) return "";
  if (format === "main-artist") {
    return view.notes || "";
  }
  if (format === "drums") {
    return view.notes || view.instructions[0] || "";
  }
  // guitar or bass: keep cue concise with chords or note
  if (view.chords && view.notes) return `${view.chords} (${view.notes})`;
  return view.chords || view.notes || "";
}

function SectionBody({ format, occurrence, expandRepeats, onToggleExpand }) {
  const view = occurrence.views[format];
  if (!view) return null;

  if (occurrence.isRepeat && !expandRepeats) {
    const cueDetail = getCompactRepeatCue(format, view);
    return (
      <div className="sheet-repeat-cue-body">
        <p className="sheet-repeat-cue">
          <span className="repeat-cue-target">&#8635; Repeat {occurrence.referencedSectionName}</span>
          {cueDetail ? <span className="repeat-cue-detail"> — {cueDetail}</span> : null}
        </p>
        <button
          type="button"
          className="sheet-repeat-expand-link"
          onClick={onToggleExpand}
          title="Expand full section content for repeated sections"
        >
          Show full
        </button>
      </div>
    );
  }

  if (format === "drums") {
    const hasInstructions = view.instructions.length > 0;
    const hasNotes = Boolean(view.notes);
    if (!hasInstructions && !hasNotes) return null;

    return (
      <div className="sheet-section-body sheet-body-drums">
        {hasInstructions && (
          <ul className="sheet-drum-instructions">
            {view.instructions.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        )}
        {hasNotes && <p className="sheet-section-note">{view.notes}</p>}
      </div>
    );
  }

  if (format === "guitar") {
    if (!view.chords && !view.notes) return null;

    return (
      <div className="sheet-section-body sheet-body-guitar">
        {view.chords && <p className="sheet-chords-line">{view.chords}</p>}
        {view.notes && <p className="sheet-section-note">{view.notes}</p>}
      </div>
    );
  }

  if (format === "bass") {
    if (!view.chords && !view.rootNotes && !view.notes) return null;

    return (
      <div className="sheet-section-body sheet-body-bass">
        {view.chords && <p className="sheet-chords-line sheet-bass-line">{view.chords}</p>}
        {view.rootNotes && (
          <p className="sheet-bass-roots">
            <span>Roots:</span> {view.rootNotes}
          </p>
        )}
        {view.notes && <p className="sheet-section-note">{view.notes}</p>}
      </div>
    );
  }

  // Main Artist
  if (view.isInstrumental) {
    return (
      <div className="sheet-section-body sheet-body-artist">
        <p className="sheet-instrumental-label">Instrumental</p>
        {view.notes && <p className="sheet-section-note">{view.notes}</p>}
      </div>
    );
  }

  if (view.lyrics.length === 0 && !view.notes) return null;

  return (
    <div className="sheet-section-body sheet-body-artist">
      {view.lyrics.length > 0 && (
        <div className="sheet-lyrics-lines">
          {view.lyrics.map((line, index) => (
            <p key={index} className="sheet-lyric-line">
              {line}
            </p>
          ))}
        </div>
      )}
      {view.notes && <p className="sheet-section-note">{view.notes}</p>}
    </div>
  );
}

export function SheetWorkspace() {
  const [songIndex, setSongIndex] = useState([]);
  const [indexLoading, setIndexLoading] = useState(true);
  const [indexError, setIndexError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [activeSong, setActiveSong] = useState(null);
  const [songLoading, setSongLoading] = useState(false);
  const [songError, setSongError] = useState("");

  const [musicianFormat, setMusicianFormat] = useState("main-artist");
  const [expandRepeats, setExpandRepeats] = useState(false);
  const [stageMode, setStageMode] = useState(false);
  const [stageAutoScroll, setStageAutoScroll] = useState(false);
  const [mobileScrollHidden, setMobileScrollHidden] = useState(false);
  const [tabFade, setTabFade] = useState({ left: false, right: false });
  const [showNoteTooltip, setShowNoteTooltip] = useState(false);

  const songFetchRef = useRef(null);
  const modalInputRef = useRef(null);
  const tabsScrollRef = useRef(null);
  const lastScrollYRef = useRef(0);
  const scrollCooldownUntilRef = useRef(0);

  // Load song-index.json dynamically
  useEffect(() => {
    const controller = new AbortController();
    setIndexLoading(true);
    setIndexError("");

    fetchJson(SONG_INDEX_URL, { signal: controller.signal })
      .then((raw) => {
        const parsed = parseSongIndex(raw);
        setSongIndex(parsed.songs);
        setIndexLoading(false);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setIndexError(err?.message || "Failed to load the song library.");
        setIndexLoading(false);
      });

    return () => controller.abort();
  }, [reloadTick]);

  // Cancel pending fetch on unmount
  useEffect(() => {
    return () => songFetchRef.current?.abort();
  }, []);

  // Toggle Stage Mode & mobile scroll-hidden class on document.body
  useEffect(() => {
    document.body.classList.toggle("sheet-stage-mode", stageMode);
    return () => document.body.classList.remove("sheet-stage-mode");
  }, [stageMode]);

  useEffect(() => {
    document.body.classList.toggle("sheet-mobile-scroll-hidden", mobileScrollHidden);
    return () => document.body.classList.remove("sheet-mobile-scroll-hidden");
  }, [mobileScrollHidden]);

  // Mobile scroll-aware header: collapse top chrome on scroll-down, reveal on scroll-up
  useEffect(() => {
    lastScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;

    const handleScroll = () => {
      if (window.innerWidth > 768) {
        if (mobileScrollHidden) setMobileScrollHidden(false);
        return;
      }

      const currentY = window.scrollY;
      if (currentY <= 36) {
        setMobileScrollHidden(false);
        lastScrollYRef.current = currentY;
        return;
      }

      const now = performance.now();
      if (now < scrollCooldownUntilRef.current) {
        lastScrollYRef.current = currentY;
        return;
      }

      const delta = currentY - lastScrollYRef.current;
      if (delta > 18 && !mobileScrollHidden) {
        setMobileScrollHidden(true);
        scrollCooldownUntilRef.current = now + 260;
      } else if (delta < -14 && mobileScrollHidden) {
        setMobileScrollHidden(false);
        scrollCooldownUntilRef.current = now + 260;
      }
      lastScrollYRef.current = currentY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [mobileScrollHidden]);

  // Update mobile horizontal tab scroll fade indicators
  const updateTabFades = () => {
    const el = tabsScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setTabFade({ left: false, right: false });
      return;
    }
    setTabFade({
      left: el.scrollLeft > 4,
      right: el.scrollLeft < maxScroll - 4,
    });
  };

  useEffect(() => {
    updateTabFades();
    window.addEventListener("resize", updateTabFades, { passive: true });
    return () => window.removeEventListener("resize", updateTabFades);
  }, [activeSong?.id, musicianFormat]);

  // Lightweight BPM-paced stage auto-scroll
  const activeBpm = activeSong?.metadata?.bpm;
  useEffect(() => {
    if (!stageAutoScroll || !activeSong) return;

    const tempo = Number(activeBpm) || 110;
    const pxPerSecond = Math.max(10, Math.min(36, (tempo / 120) * 18));
    let rafId = null;
    let lastTs = performance.now();
    let remainder = 0;

    const step = (ts) => {
      const dt = Math.min(100, ts - lastTs);
      lastTs = ts;
      remainder += pxPerSecond * (dt / 1000);
      const wholePx = Math.floor(remainder);
      if (wholePx >= 1) {
        remainder -= wholePx;
        window.scrollBy(0, wholePx);
      }

      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        setStageAutoScroll(false);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [stageAutoScroll, activeSong, activeBpm]);

  // Global keyboard shortcuts: Cmd/Ctrl+K search, Escape exit, PageUp/PageDown/Arrows for foot pedals
  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (stageMode) return;
        event.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }

      if (event.key === "Escape") {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (showNoteTooltip) {
          setShowNoteTooltip(false);
        } else if (stageMode) {
          setStageMode(false);
        } else if (stageAutoScroll) {
          setStageAutoScroll(false);
        }
        return;
      }

      // Hands-free Bluetooth foot-pedal navigation (PageUp/PageDown/ArrowUp/ArrowDown)
      if (!activeSong || searchOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable) {
        return;
      }

      if (event.key === "PageDown") {
        event.preventDefault();
        setStageAutoScroll(false);
        window.scrollBy({ top: Math.round(window.innerHeight * 0.72), behavior: "smooth" });
      } else if (event.key === "PageUp") {
        event.preventDefault();
        setStageAutoScroll(false);
        window.scrollBy({ top: -Math.round(window.innerHeight * 0.72), behavior: "smooth" });
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setStageAutoScroll(false);
        window.scrollBy({ top: Math.round(window.innerHeight * 0.35), behavior: "smooth" });
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setStageAutoScroll(false);
        window.scrollBy({ top: -Math.round(window.innerHeight * 0.35), behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeSong, searchOpen, stageMode, stageAutoScroll, showNoteTooltip]);

  // Auto-focus modal search input on open
  useEffect(() => {
    if (searchOpen) {
      modalInputRef.current?.focus();
    }
  }, [searchOpen]);

  async function handleSelectSong(entry) {
    if (!entry) return;

    songFetchRef.current?.abort();
    const controller = new AbortController();
    songFetchRef.current = controller;

    setSelectedEntry(entry);
    setSongLoading(true);
    setSongError("");
    setSearchOpen(false);
    setShowNoteTooltip(false);
    setStageAutoScroll(false);
    setMobileScrollHidden(false);

    try {
      const fileUrl = resolveSongFilePath(entry.file);
      const rawSong = await fetchJson(fileUrl, { signal: controller.signal });
      const parsedSong = parseSongDocument(rawSong);
      setActiveSong(parsedSong);
    } catch (err) {
      if (err?.name === "AbortError") return;
      setActiveSong(null);
      setSongError(err?.message || `Unable to open "${entry.title}".`);
    } finally {
      if (!controller.signal.aborted) {
        setSongLoading(false);
      }
    }
  }

  const filteredSongs = filterSongIndex(songIndex, searchQuery);
  const meta = activeSong?.metadata;
  const hasRepeats = Boolean(activeSong?.occurrences?.some((occ) => occ.isRepeat));
  const statsParts = [];
  if (meta?.key) statsParts.push(`Key: ${meta.key}`);
  if (meta?.bpm !== null && meta?.bpm !== undefined) statsParts.push(`${meta.bpm} BPM`);
  if (meta?.timeSignature) statsParts.push(meta.timeSignature);
  if (meta?.duration) statsParts.push(meta.duration);

  const headerSearchSlot = (
    <div className="sheet-header-utility">
      <span className="sheet-header-divider" aria-hidden="true" />
      <span className="sheet-header-badge">Musician&apos;s Sheet</span>
      <button
        type="button"
        className="sheet-header-search-trigger"
        onClick={() => setSearchOpen(true)}
        aria-label="Search or switch song"
      >
        <Search size={14} aria-hidden="true" />
        <span className="search-trigger-label">
          {activeSong ? "Switch song…" : "Search songs…"}
        </span>
        <kbd className="sheet-kbd-hint">⌘K</kbd>
      </button>
    </div>
  );

  function renderSongPickerList() {
    if (indexLoading) {
      return (
        <p className="sheet-library-status" role="status">
          Loading song library…
        </p>
      );
    }
    if (indexError) {
      return (
        <div className="sheet-error-banner" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{indexError}</span>
          <button
            type="button"
            className="sheet-inline-btn"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            Retry
          </button>
        </div>
      );
    }
    if (songIndex.length === 0) {
      return <p className="sheet-library-status">No songs available in song-index.json.</p>;
    }
    if (filteredSongs.length === 0) {
      return (
        <div className="sheet-empty-search" role="status">
          <span>No songs match &ldquo;{searchQuery.trim()}&rdquo;.</span>
          <button
            type="button"
            className="sheet-inline-btn"
            onClick={() => setSearchQuery("")}
          >
            Clear search
          </button>
        </div>
      );
    }

    return (
      <div className="sheet-song-list" role="listbox" aria-label="Available songs">
        {filteredSongs.map((entry) => {
          const isSelected = selectedEntry?.id === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`sheet-song-option${isSelected ? " is-selected" : ""}`}
              onClick={() => handleSelectSong(entry)}
            >
              <span className="song-option-title">{entry.title}</span>
              {entry.artist && <span className="song-option-artist">{entry.artist}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <Header toolPage centerSlot={headerSearchSlot} />

      <div id="workspace" tabIndex={-1}>
        <main className="sheet-main">
          {/* Sticky Combined Control Ribbon (Metadata + Format Tabs + Stage Toggle) */}
          {activeSong && !songLoading && !songError && (
            <div
              className={`sheet-sticky-bar${expandRepeats ? " is-expanded-repeats" : ""}${
                mobileScrollHidden ? " is-scroll-hidden" : ""
              }`}
            >
              <div className="sheet-container sheet-sticky-inner">
                {/* Condensed Single-Line Metadata Ribbon */}
                <div className="sheet-meta-ribbon" aria-label="Song metadata">
                  <div className="ribbon-title-wrap">
                    <span className="ribbon-song-title">{meta.title}</span>
                    {meta.artist && (
                      <>
                        <span className="ribbon-sep-dash" aria-hidden="true">—</span>
                        <span className="ribbon-song-artist">{meta.artist}</span>
                      </>
                    )}
                  </div>

                  {statsParts.length > 0 && (
                    <>
                      <span className="ribbon-pipe" aria-hidden="true">|</span>
                      <span className="ribbon-stats">{statsParts.join(" • ")}</span>
                    </>
                  )}

                  <span className="ribbon-pipe" aria-hidden="true">|</span>
                  <a
                    className="ribbon-sargam-link"
                    href={`singing.html?song=${encodeURIComponent(meta.title)}#song-search`}
                  >
                    Study in sargam ↗
                  </a>

                  {meta.notes && (
                    <div className="ribbon-info-wrap">
                      <button
                        type="button"
                        className="ribbon-info-btn"
                        title={meta.notes}
                        aria-label="Arrangement notes"
                        aria-expanded={showNoteTooltip}
                        onClick={() => setShowNoteTooltip((v) => !v)}
                      >
                        <Info size={14} aria-hidden="true" />
                      </button>
                      {showNoteTooltip && (
                        <div className="ribbon-info-popover" role="tooltip">
                          {meta.notes}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Instrument Tabs + Compact Repeats + Mobile Auto-Scroll + Stage Mode */}
                <div className="sheet-controls-cluster">
                  <div
                    className={`sheet-format-tabs-wrap${tabFade.left ? " can-scroll-left" : ""}${
                      tabFade.right ? " can-scroll-right" : ""
                    }`}
                  >
                    <nav
                      ref={tabsScrollRef}
                      onScroll={updateTabFades}
                      className="sheet-format-tabs"
                      role="tablist"
                      aria-label="Musician format"
                    >
                      {MUSICIAN_FORMATS.map((fmt) => {
                        const Icon = FORMAT_ICONS[fmt.id] || Music;
                        const isActive = musicianFormat === fmt.id;
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={`sheet-format-tab${isActive ? " is-active" : ""}`}
                            onClick={() => setMusicianFormat(fmt.id)}
                          >
                            <Icon size={13} aria-hidden="true" />
                            <span>{fmt.label}</span>
                          </button>
                        );
                      })}
                    </nav>
                  </div>

                  <div className="sheet-action-pills">
                    {hasRepeats && (
                      <button
                        type="button"
                        className={`sheet-utility-btn${expandRepeats ? " is-active" : ""}`}
                        aria-pressed={expandRepeats}
                        onClick={() => setExpandRepeats((v) => !v)}
                        title={expandRepeats ? "Collapse repeat sections into cues" : "Expand full lyrics/content on repeat sections"}
                      >
                        <Repeat size={13} aria-hidden="true" />
                        <span>{expandRepeats ? "Expanded" : "Compact"}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className={`sheet-utility-btn sheet-autoscroll-btn${stageAutoScroll ? " is-active" : ""}`}
                      aria-pressed={stageAutoScroll}
                      onClick={() => setStageAutoScroll((v) => !v)}
                      title={
                        activeBpm
                          ? `Toggle stage auto-scroll (${activeBpm} BPM)`
                          : "Toggle stage auto-scroll"
                      }
                    >
                      {stageAutoScroll ? (
                        <>
                          <Pause size={13} aria-hidden="true" />
                          <span>Scrolling</span>
                        </>
                      ) : (
                        <>
                          <Play size={13} aria-hidden="true" />
                          <span>Auto-Scroll</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      className={`sheet-utility-btn sheet-stage-btn${stageMode ? " is-active" : ""}`}
                      aria-pressed={stageMode}
                      onClick={() => setStageMode((v) => !v)}
                      title={stageMode ? "Exit Stage Mode (Esc)" : "Hide navigation for Stage Mode"}
                    >
                      {stageMode ? (
                        <>
                          <Minimize2 size={13} aria-hidden="true" />
                          <span>Exit Stage</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 size={13} aria-hidden="true" />
                          <span>Stage</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Main Sheet Content */}
          <div className="sheet-container sheet-body-container" aria-live="polite">
            {songLoading ? (
              <div className="sheet-prompt-card" role="status">
                <p>Loading song sheet…</p>
              </div>
            ) : songError ? (
              <div className="sheet-error-banner" role="alert">
                <AlertCircle size={17} aria-hidden="true" />
                <span>{songError}</span>
                <button
                  type="button"
                  className="sheet-inline-btn"
                  onClick={() => setSearchOpen(true)}
                >
                  Choose another song
                </button>
              </div>
            ) : !activeSong ? (
              /* Initial State Prompt with Inline Search */
              <section className="sheet-initial-picker" aria-label="Select a song">
                <h1 className="sheet-initial-title">
                  Musician&apos;s <span>Sheet</span>
                </h1>
                <p className="sheet-initial-prompt">Select a song below to open its single-screen performance sheet.</p>

                <div className="sheet-search-box">
                  <Search size={16} className="sheet-search-icon" aria-hidden="true" />
                  <input
                    id="songSearchInput"
                    type="search"
                    className="sheet-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by song title or artist…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="sheet-search-clear"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {renderSongPickerList()}
              </section>
            ) : (
              <>
                {/* Multi-Column Responsive Song Sheet Grid */}
                <div className="sheet-document" role="tabpanel" aria-label={`${musicianFormat} sheet`}>
                  {activeSong.occurrences.map((occ) => (
                    <article
                      key={occ.occurrenceId}
                      className={`sheet-section${occ.isRepeat ? " is-repeat" : ""}${
                        occ.isRepeat && !expandRepeats ? " is-compact" : ""
                      }`}
                    >
                      <header className="sheet-section-header">
                        <h2 className="sheet-section-heading">{occ.displayName}</h2>
                        <div className="sheet-section-badges">
                          {occ.isRepeat && <span className="sheet-badge-repeat">&#8635; Repeat</span>}
                          {occ.sectionType === "instrumental" && musicianFormat !== "main-artist" && (
                            <span className="sheet-badge-type">Instrumental</span>
                          )}
                        </div>
                      </header>

                      <SectionBody
                        format={musicianFormat}
                        occurrence={occ}
                        expandRepeats={expandRepeats}
                        onToggleExpand={() => setExpandRepeats(true)}
                      />
                    </article>
                  ))}
                </div>

                {/* Subtle Footer Disclaimer */}
                {meta.notes && (
                  <footer className="sheet-disclaimer-footer">
                    {meta.notes}
                  </footer>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Cmd/Ctrl+K Search Modal */}
      {searchOpen && !stageMode && (
        <div
          className="sheet-search-modal-backdrop"
          onClick={() => setSearchOpen(false)}
          role="presentation"
        >
          <div
            className="sheet-search-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Search song library"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-modal-header">
              <span>Select Song</span>
              <button
                type="button"
                className="sheet-modal-close"
                onClick={() => setSearchOpen(false)}
                aria-label="Close song search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="sheet-search-box">
              <Search size={16} className="sheet-search-icon" aria-hidden="true" />
              <input
                ref={modalInputRef}
                id="songSearchModalInput"
                type="search"
                className="sheet-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by song title or artist…"
                autoComplete="off"
                spellCheck={false}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="sheet-search-clear"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            {renderSongPickerList()}
          </div>
        </div>
      )}
    </>
  );
}
