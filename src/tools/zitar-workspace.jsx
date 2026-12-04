export function ZitarWorkspace() {
  return (
    <>
      <main className="notes-main zitar-main">
        {/* Sticky Active Patch Mini-Header (Mobile < 768px only when scrolled past patch header) */}
        <div id="mobileStickyPatchBar" className="mobile-sticky-patch-bar" aria-hidden="true">
          <div className="sticky-patch-info">
            <span className="sticky-patch-badge" id="stickyPatchNumber">01</span>
            <span className="sticky-patch-name" id="stickyPatchName">Classical Clean Zitar</span>
          </div>
          <button type="button" id="stickyChangePatchBtn" className="sticky-change-btn" aria-controls="zitarSidebar">
            Change
          </button>
        </div>

        {/* Backdrop for Mobile Preset Drawer */}
        <div id="mobileSidebarBackdrop" className="mobile-sidebar-backdrop" style={{ display: "none" }} aria-hidden="true"></div>

        <section className="zitar-hero">
          <div className="container">
            <h1 className="zitar-title">Zitar <span>Tone Reference</span></h1>
            <p className="zitar-subtitle">Explore and recreate your favourite Zitar tones using your amplifier.</p>
          </div>
        </section>

        <section className="container zitar-workspace-container">
          <div className="zitar-workspace-grid">
            <aside className="zitar-sidebar" id="zitarSidebar" aria-label="Patch Library and Search">
              {/* Mobile Slide-Over Drawer Header */}
              <div className="sidebar-drawer-header">
                <div className="drawer-header-title">
                  <span className="drawer-eyebrow">Tone Library</span>
                  <span className="drawer-heading">Select Preset</span>
                </div>
                <button type="button" id="closeSidebarDrawerBtn" className="drawer-close-btn" aria-label="Close preset library">&times;</button>
              </div>

              <div className="sidebar-search-wrapper" id="sidebarSearchWrapper">
                <label className="sr-only" htmlFor="patchSearchInput">Search patches or tones</label>
                <div className="search-input-box">
                  <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  </svg>
                  <input
                    type="text"
                    id="patchSearchInput"
                    className="search-input"
                    placeholder="Search patches or tones..."
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Search patches or tones"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-controls="searchSuggestionsDropdown"
                    aria-expanded="false"
                  />
                  <button type="button" id="searchClearBtn" className="search-clear-btn" aria-label="Clear search" style={{ display: "none" }}>&times;</button>
                </div>
                <div id="searchSuggestionsDropdown" className="search-suggestions-dropdown" style={{ display: "none" }} role="listbox" aria-label="Search Suggestions">
                </div>
              </div>

              <div className="sidebar-patch-list-scroll" id="sidebarPatchListScroll" role="tablist" aria-label="Tone Presets" aria-orientation="vertical">
              </div>

              <div id="noPatchesNotice" className="no-patches-notice" style={{ display: "none" }} role="status">
                No matching patches found.
              </div>
              <select id="patchSelect" hidden></select>
              <div id="patchRibbon" hidden></div>

              <div className="sidebar-bottom-bar">
                <button type="button" id="sidebarSearchFocusBtn" className="sidebar-search-focus-btn">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  </svg>
                  <span>Search Presets</span>
                </button>
              </div>
            </aside>

            <div className="zitar-main-content" id="tonePresetPanel" role="tabpanel" aria-label="Selected tone preset">
              {/* Mobile Drawer Trigger Bar (< 768px only) */}
              <div className="mobile-presets-bar">
                <button
                  type="button"
                  id="mobileDrawerTriggerBtn"
                  className="mobile-presets-trigger"
                  aria-controls="zitarSidebar"
                  aria-expanded="false"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="3" y1="6" x2="21" y2="6"></line>
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <line x1="3" y1="18" x2="21" y2="18"></line>
                  </svg>
                  <span>Presets (<span id="mobilePresetCount">20</span>)</span>
                </button>
                <span className="mobile-presets-hint">Tap to browse categories &amp; tones</span>
              </div>

              <div className="selected-patch-header-bar" id="selectedPatchHeaderBar">
                <div className="patch-header-top">
                  <div className="patch-header-main">
                    <div className="patch-meta-row">
                      <span className="patch-number-badge" id="infoPatchNumber">PATCH 01</span>
                      <span className="patch-category-badge" id="infoCategory">Classical and Indian Music</span>
                    </div>
                    <div className="patch-title-row">
                      <h2 className="selected-patch-title" id="infoPatchName">Classical Clean Zitar</h2>
                      <div className="patch-title-actions">
                        <button
                          type="button"
                          id="previewAudioBtn"
                          className="preview-tone-btn is-unavailable"
                          disabled
                          aria-disabled="true"
                          title="Audio preview coming soon for this preset"
                        >
                          <svg id="previewAudioIconPlay" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <polygon points="5 3 19 12 5 21 5 3"></polygon>
                          </svg>
                          <svg id="previewAudioIconPause" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style={{ display: "none" }} aria-hidden="true">
                            <rect x="6" y="4" width="4" height="16"></rect>
                            <rect x="14" y="4" width="4" height="16"></rect>
                          </svg>
                          <span id="previewAudioLabel">Preview Tone</span>
                        </button>
                        <button
                          type="button"
                          id="aboutPatchBtn"
                          className="about-patch-btn"
                          aria-haspopup="dialog"
                          aria-expanded="false"
                          title="View detailed patch information"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="16" x2="12" y2="12"></line>
                            <line x1="12" y1="8" x2="12.01" y2="8"></line>
                          </svg>
                          <span>About</span>
                        </button>
                      </div>
                    </div>
                    <div className="patch-character-row">
                      <span className="character-label">Character:</span>
                      <span className="character-value" id="infoCharacter">Pure, natural and articulate.</span>
                    </div>
                    <div className="patch-playing-tip-row" id="playingTipRow">
                      <span className="playing-tip-label">Playing Tip:</span>
                      <span className="playing-tip-value" id="infoPlayingTip">
                        Use even right-hand mizrab/pick strokes and feather Chikari strings gently so Tarab shimmer blooms without masking main-string taans.
                      </span>
                    </div>
                  </div>
                  <div className="patch-header-amp">
                    <label className="amp-select-label" htmlFor="ampSelect">SELECT AMPLIFIER</label>
                    <div className="custom-select-wrapper">
                      <select id="ampSelect" className="zitar-select" aria-label="Select amplifier model">
                      </select>
                      <span className="select-arrow" aria-hidden="true">▾</span>
                    </div>
                  </div>
                </div>

                <div className="zitar-input-setup-strip" id="zitarInputSetupStrip" aria-label="Zitar and pre-amp input setup">
                  <span className="setup-strip-heading">Zitar / Input Setup</span>
                  <div className="setup-chips-group">
                    <span className="setup-chip">
                      <span className="setup-chip-key">Pickup:</span>
                      <span className="setup-chip-val" id="setupPickup">Neck + Bridge Piezo (60/40 blend)</span>
                    </span>
                    <span className="setup-chip">
                      <span className="setup-chip-key">Zitar Pots:</span>
                      <span className="setup-chip-val" id="setupOnboard">Vol 8.5/10 · Tone 7.5/10</span>
                    </span>
                    <span className="setup-chip">
                      <span className="setup-chip-key">Pre-Amp:</span>
                      <span className="setup-chip-val" id="setupPedals">None or subtle optical compressor</span>
                    </span>
                  </div>
                </div>
              </div>

              <section className="amp-control-panel" id="ampControlPanel" aria-label="Amplifier controls">
              </section>
            </div>
          </div>
        </section>
      </main>

      <div id="aboutModal" className="about-modal-backdrop" style={{ display: "none" }} role="dialog" aria-modal="true" aria-labelledby="modalPatchName">
        <div className="about-modal-card">
          <div className="about-modal-header">
            <div className="modal-title-group">
              <div className="modal-meta-row">
                <span className="patch-number-badge" id="modalPatchNumber">PATCH 01</span>
                <span className="patch-category-badge" id="modalCategory">Classical and Indian Music</span>
              </div>
              <h3 className="modal-patch-title" id="modalPatchName">Classical Clean Zitar</h3>
            </div>
            <button type="button" id="closeAboutModalBtn" className="modal-close-btn" aria-label="Close dialog">&times;</button>
          </div>
          <div className="about-modal-body">
            <div className="modal-info-section">
              <span className="info-section-label">Tonal Character</span>
              <p className="info-character-text" id="modalCharacter">Pure, natural and articulate.</p>
            </div>
            <div className="modal-info-section">
              <span className="info-section-label">Sound Description</span>
              <p className="info-desc-text" id="infoDescription">
                A clean, pristine tone that preserves the natural acoustic resonance...
              </p>
            </div>
            <div className="modal-info-section">
              <span className="info-section-label">Recommended Applications</span>
              <ul className="info-bullet-list" id="infoApplicationsList">
              </ul>
            </div>
            <div className="modal-info-section">
              <span className="info-section-label">Recommended Playing Techniques</span>
              <ul className="info-bullet-list" id="infoTechniquesList">
              </ul>
            </div>
            <div className="info-note-box" id="infoNoteBox" style={{ display: "none" }}>
              <div className="info-note-label">Technical Note</div>
              <p id="infoNoteText"></p>
            </div>
          </div>
          <div className="about-modal-footer">
            <button type="button" id="closeModalBottomBtn" className="modal-footer-close-btn">Close</button>
          </div>
        </div>
      </div>
    </>
  );
}
