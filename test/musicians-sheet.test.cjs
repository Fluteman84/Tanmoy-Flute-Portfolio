const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const INDEX_PATH = path.join(ROOT, "public/musicians-sheet/song-index.json");
const SAMPLE_SONG_PATH = path.join(ROOT, "public/musicians-sheet/songs/great-are-you-lord.json");

let parserPromise;
function loadParser() {
  if (!parserPromise) {
    parserPromise = import("../src/lib/song-parser.js");
  }
  return parserPromise;
}

test("1 & 4. Song index and individual song JSON files load and validate", async () => {
  const { parseSongIndex, parseSongDocument, resolveSongFilePath } = await loadParser();

  assert.ok(fs.existsSync(INDEX_PATH), "song-index.json must exist in public/musicians-sheet/");
  const rawIndex = JSON.parse(fs.readFileSync(INDEX_PATH, "utf8"));
  const index = parseSongIndex(rawIndex);

  assert.ok(index.songs.length >= 1, "song-index.json must list at least one song");
  const entry = index.songs.find((s) => s.id === "great-are-you-lord");
  assert.ok(entry, "Great Are You Lord entry exists in song-index.json");
  assert.equal(entry.file, "songs/great-are-you-lord.json");
  assert.equal(resolveSongFilePath(entry.file), "./musicians-sheet/songs/great-are-you-lord.json");

  // Ensure index does not store lyrics or chords
  assert.equal(entry.lyrics, undefined);
  assert.equal(entry.chords, undefined);

  const songJsonPath = path.join(ROOT, "public/musicians-sheet", entry.file);
  assert.ok(fs.existsSync(songJsonPath), "Referenced song JSON file must exist");

  const rawSong = JSON.parse(fs.readFileSync(songJsonPath, "utf8"));
  const parsed = parseSongDocument(rawSong);
  assert.equal(parsed.id, "great-are-you-lord");
  assert.equal(parsed.occurrences.length, 9, "Great Are You Lord must contain 9 chronological occurrences");
});

test("2 & 3. Search filters accurately by song title and artist", async () => {
  const { filterSongIndex } = await loadParser();
  const sampleCatalog = [
    { id: "great-are-you-lord", title: "Great Are You Lord", artist: "Demonstration Artist (Placeholder)", file: "songs/great-are-you-lord.json" },
    { id: "river-song", title: "Midnight River", artist: "Tanmoy Ensemble", file: "songs/river-song.json" },
  ];

  // Search by title
  assert.equal(filterSongIndex(sampleCatalog, "great").length, 1);
  assert.equal(filterSongIndex(sampleCatalog, "LORD")[0].id, "great-are-you-lord");

  // Search by artist
  assert.equal(filterSongIndex(sampleCatalog, "tanmoy").length, 1);
  assert.equal(filterSongIndex(sampleCatalog, "Placeholder")[0].id, "great-are-you-lord");

  // Empty query returns all; unmatched query returns empty array gracefully
  assert.equal(filterSongIndex(sampleCatalog, "   ").length, 2);
  assert.deepEqual(filterSongIndex(sampleCatalog, "nonexistent-song-xyz"), []);
});

test("5. Song metadata is parsed completely and preserves optional fields", async () => {
  const { parseSongDocument } = await loadParser();
  const rawSong = JSON.parse(fs.readFileSync(SAMPLE_SONG_PATH, "utf8"));
  const parsed = parseSongDocument(rawSong);

  assert.equal(parsed.metadata.title, "Great Are You Lord");
  assert.ok(parsed.metadata.artist.length > 0);
  assert.equal(parsed.metadata.key, "C Major");
  assert.equal(parsed.metadata.bpm, 120);
  assert.equal(parsed.metadata.timeSignature, "4/4");
  assert.equal(parsed.metadata.duration, "4:16");
  assert.ok(/placeholder/i.test(parsed.metadata.notes), "Placeholder notice is present in metadata.notes");
});

test("6, 7, 8 & 12. Drums, Guitar, and independent Bass formats render properly", async () => {
  const { parseSongDocument } = await loadParser();
  const rawSong = JSON.parse(fs.readFileSync(SAMPLE_SONG_PATH, "utf8"));
  const parsed = parseSongDocument(rawSong);

  const verse1 = parsed.occurrences[1];
  assert.equal(verse1.displayName, "Verse 1");

  // Drums: instructions/notes only, zero lyrics or chords
  assert.ok(verse1.views.drums.instructions.length > 0);
  assert.equal(verse1.views.drums.chords, undefined);
  assert.equal(verse1.views.drums.lyrics, undefined);

  // Guitar: horizontal chords separated by em-dash
  assert.equal(verse1.views.guitar.chords, "C — G — Am — F");
  assert.equal(verse1.views.guitar.lyrics, undefined);

  // Bass: independent from Guitar
  assert.equal(verse1.views.bass.chords, "C — G — Am — F");

  // Verify Bass NEVER falls back to Guitar when Bass data differs or is empty
  const independentSong = parseSongDocument({
    id: "bass-independence-test",
    metadata: { title: "Bass Independence", artist: "Tester" },
    sections: {
      intro: {
        name: "Intro",
        type: "instrumental",
        musicians: {
          guitar: { chords: ["C", "G", "Am", "F"] },
          bass: {},
        },
      },
      verse: {
        name: "Verse",
        type: "verse",
        musicians: {
          guitar: { chords: ["D", "A"] },
          bass: { chords: ["D", "F#", "G", "A"], rootNotes: ["D", "F#", "G", "A"] },
        },
      },
    },
    arrangement: [
      { occurrenceId: "occ-1", sectionId: "intro" },
      { occurrenceId: "occ-2", sectionId: "verse" },
    ],
  });

  assert.equal(independentSong.occurrences[0].views.guitar.chords, "C — G — Am — F");
  assert.equal(independentSong.occurrences[0].views.bass.chords, "", "Bass must NOT alias guitar chords when empty");
  assert.equal(independentSong.occurrences[1].views.guitar.chords, "D — A");
  assert.equal(independentSong.occurrences[1].views.bass.chords, "D — F# — G — A");
  assert.equal(independentSong.occurrences[1].views.bass.rootNotes, "D — F# — G — A");
});

test("9, 10, 11 & 13. Chronological order, Main Artist lyrics, line breaks, and expanded repeats", async () => {
  const { parseSongDocument } = await loadParser();
  const rawSong = JSON.parse(fs.readFileSync(SAMPLE_SONG_PATH, "utf8"));
  const parsed = parseSongDocument(rawSong);

  const expectedOrder = [
    { name: "Prelude", isRepeat: false, isInstrumental: true },
    { name: "Verse 1", isRepeat: false, isInstrumental: false },
    { name: "Interlude", isRepeat: false, isInstrumental: true },
    { name: "Verse 2", isRepeat: false, isInstrumental: false },
    { name: "Verse 1 Repeat", isRepeat: true, isInstrumental: false },
    { name: "Interlude", isRepeat: false, isInstrumental: true },
    { name: "Verse 3", isRepeat: false, isInstrumental: false },
    { name: "Verse 1 Repeat", isRepeat: true, isInstrumental: false },
    { name: "Outro", isRepeat: false, isInstrumental: true },
  ];

  assert.equal(parsed.occurrences.length, expectedOrder.length);

  parsed.occurrences.forEach((occ, idx) => {
    assert.equal(occ.displayName, expectedOrder[idx].name);
    assert.equal(occ.isRepeat, expectedOrder[idx].isRepeat);
    assert.equal(occ.views["main-artist"].isInstrumental, expectedOrder[idx].isInstrumental);
  });

  // Main Artist expands Verse 1 lyrics at both repeat occurrences
  const verse1Lyrics = parsed.occurrences[1].views["main-artist"].lyrics;
  assert.equal(verse1Lyrics.length, 4, "Preserves 4 distinct lyric lines");

  assert.equal(parsed.occurrences[4].sectionId, "verse-1");
  assert.deepEqual(parsed.occurrences[4].views["main-artist"].lyrics, verse1Lyrics);

  assert.equal(parsed.occurrences[7].sectionId, "verse-1");
  assert.deepEqual(parsed.occurrences[7].views["main-artist"].lyrics, verse1Lyrics);

  // Multiline string lyrics also preserve line breaks
  const stringLyricSong = parseSongDocument({
    id: "line-break-test",
    metadata: { title: "Line Break Song", artist: "Tester" },
    sections: {
      v1: {
        name: "Verse 1",
        type: "verse",
        musicians: {
          mainArtist: { lyrics: "First line\nSecond line\r\nThird line" },
        },
      },
    },
    arrangement: [{ occurrenceId: "o1", sectionId: "v1" }],
  });
  assert.deepEqual(stringLyricSong.occurrences[0].views["main-artist"].lyrics, [
    "First line",
    "Second line",
    "Third line",
  ]);
});

test("14 & 15. Missing content is handled gracefully and invalid JSON/schema errors clearly", async () => {
  const { parseSongDocument, parseSongIndex, fetchJson } = await loadParser();

  // Missing optional metadata & empty musician sections do not crash
  const sparse = parseSongDocument({
    id: "sparse",
    metadata: { title: "Sparse Song" },
    sections: {
      s1: { name: "Section 1", type: "verse", musicians: {} },
    },
    arrangement: [{ occurrenceId: "o1", sectionId: "s1" }],
  });
  assert.equal(sparse.metadata.key, "");
  assert.equal(sparse.metadata.bpm, null);
  assert.deepEqual(sparse.occurrences[0].views.drums.instructions, []);
  assert.equal(sparse.occurrences[0].views.guitar.chords, "");
  assert.equal(sparse.occurrences[0].views.bass.chords, "");
  assert.deepEqual(sparse.occurrences[0].views["main-artist"].lyrics, []);

  // Invalid song-index.json throws clear error
  assert.throws(() => parseSongIndex({}), /songs/);
  assert.throws(
    () => parseSongIndex({ songs: [{ id: "a", title: "A" }] }),
    /must include "id", "title", and "file"/
  );

  // Invalid song schemas throw useful errors
  assert.throws(() => parseSongDocument(null), /JSON object/);
  assert.throws(() => parseSongDocument({ metadata: {} }), /metadata\.title/);
  assert.throws(
    () => parseSongDocument({ metadata: { title: "X" }, sections: {}, arrangement: [] }),
    /non-empty array/
  );
  assert.throws(
    () =>
      parseSongDocument({
        metadata: { title: "X" },
        sections: {},
        arrangement: [{ occurrenceId: "occ-1", sectionId: "missing-sec" }],
      }),
    /missing-sec/
  );
  assert.throws(
    () =>
      parseSongDocument({
        metadata: { title: "X" },
        sections: { a: { name: "A" } },
        arrangement: [
          { occurrenceId: "dup", sectionId: "a" },
          { occurrenceId: "dup", sectionId: "a" },
        ],
      }),
    /Duplicate occurrenceId/
  );

  // fetchJson throws useful syntax/HTTP errors
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: true,
      text: async () => "{ broken json",
    });
    await assert.rejects(() => fetchJson("./broken.json"), /Invalid JSON syntax/);

    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      text: async () => "Not Found",
    });
    await assert.rejects(() => fetchJson("./missing.json"), /HTTP 404/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("16 & 17. Compact single-shot Artist View layout, mobile <=768px optimizations, Stage Mode, and foot-pedal controls", () => {
  const cssPath = path.join(ROOT, "css/musicians-sheet.css");
  const css = fs.readFileSync(cssPath, "utf8");
  const workspaceCode = fs.readFileSync(path.join(ROOT, "src/tools/sheet-workspace.jsx"), "utf8");

  // 52px merged header & sticky combined control ribbon
  assert.ok(css.includes("min-height: 52px"), "Merged utility bar stays compact at 52px");
  assert.ok(css.includes(".sheet-sticky-bar"), "Sticky combined metadata/tabs bar exists");
  assert.ok(css.includes("body.sheet-stage-mode .portfolio-header"), "Stage Mode hides global navbar");

  // Multi-column responsive CSS grid & tight 1.35 line-height
  assert.ok(css.includes("grid-template-columns: repeat(3, minmax(0, 1fr))"), "Desktop 3-column sheet grid exists");
  assert.ok(css.includes("grid-template-columns: repeat(2, minmax(0, 1fr))"), "Tablet 2-column grid exists");
  assert.ok(css.includes("@media (max-width: 1079px)"), "Tablet breakpoint exists");
  assert.ok(css.includes("@media (max-width: 860px)"), "Tablet nav breakpoint exists");
  assert.ok(css.includes("@media (max-width: 768px)"), "Dedicated mobile <= 768px breakpoint exists");
  assert.ok(css.includes("@media (max-width: 480px)"), "Small phone breakpoint exists");
  assert.ok(css.includes("line-height: 1.35"), "Tight 1.35 line-height applied");

  // Mobile-specific scoped requirements (<= 768px)
  assert.ok(css.includes("overflow-x: auto"), "Mobile horizontal scrollable format tabs supported");
  assert.ok(css.includes("-webkit-overflow-scrolling: touch"), "Touch momentum scrolling enabled");
  assert.ok(css.includes("can-scroll-right"), "Subtle edge fade indicator styling exists");
  assert.ok(css.includes("clamp(1rem, 4.2vw, 1.25rem)"), "Responsive mobile lyric sizing applied");
  assert.ok(css.includes("13px"), "12px-14px horizontal card padding applied on mobile");
  assert.ok(css.includes("min-width: 36px"), "36px touch target applied to info button on mobile");
  assert.ok(css.includes("min-height: 36px"), "36px touch target height applied to info button on mobile");
  assert.ok(css.includes("sheet-mobile-scroll-hidden"), "Scroll-aware mobile header behavior styled");

  // Workspace features: Cmd/Ctrl+K search modal, compact repeats, Stage Mode, BPM auto-scroll, foot pedals
  assert.ok(workspaceCode.includes("sheet-search-modal"), "Search modal exists");
  assert.ok(workspaceCode.includes("sheet-repeat-cue"), "Compact repeat cue card exists");
  assert.ok(workspaceCode.includes("expandRepeats"), "Optional expand repeats toggle exists");
  assert.ok(workspaceCode.includes("stageMode"), "Stage Mode toggle exists");
  assert.ok(workspaceCode.includes("stageAutoScroll"), "Stage auto-scroll toggle exists");
  assert.ok(workspaceCode.includes("PageDown") && workspaceCode.includes("PageUp"), "Bluetooth foot-pedal PageDown/PageUp keybindings exist");
  assert.ok(workspaceCode.includes("ArrowDown") && workspaceCode.includes("ArrowUp"), "Bluetooth foot-pedal ArrowDown/ArrowUp keybindings exist");

  assert.equal(/sheet-sidebar|floating-beat-counter|floating-return-live|performance-mode-active/.test(css), false);
});

test("18 & 19. No synchronization code, realtime servers, or external backend calls remain", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "src/lib/sync-engine.js")), false, "sync-engine.js must be removed");
  assert.equal(fs.existsSync(path.join(ROOT, "server/sync-server.mjs")), false, "sync-server.mjs must be removed");
  assert.equal(fs.existsSync(path.join(ROOT, "server")), false, "server directory must be removed");
  assert.equal(fs.existsSync(path.join(ROOT, "data/musician-sheets.json")), false, "Old monolithic JSON must be removed");

  const workspaceCode = fs.readFileSync(path.join(ROOT, "src/tools/sheet-workspace.jsx"), "utf8");
  const parserCode = fs.readFileSync(path.join(ROOT, "src/lib/song-parser.js"), "utf8");
  const pkgJson = fs.readFileSync(path.join(ROOT, "package.json"), "utf8");

  const sharedForbiddenPatterns = [
    /WebSocket/i,
    /BroadcastChannel/i,
    /SyncEngine/,
    /sync-server/,
    /countIn|count-in/i,
    /metronome/i,
    /beatCounter|beatTick/i,
    /returnToLive/i,
    /performanceMode/i,
    /ws:\/\//,
    /wss:\/\//,
  ];

  for (const pattern of sharedForbiddenPatterns) {
    assert.equal(pattern.test(workspaceCode), false, `sheet-workspace.jsx must not contain ${pattern}`);
    assert.equal(pattern.test(parserCode), false, `song-parser.js must not contain ${pattern}`);
  }
  assert.equal(/requestAnimationFrame|autoScroll/i.test(parserCode), false, "song-parser.js must remain pure static JSON parser");
  assert.equal(/sync-server/.test(pkgJson), false, "package.json must not retain sync-server script");
});

test("20. Existing portfolio pages and navigation links remain intact", () => {
  const expectedPages = [
    "index.html",
    "sheet.html",
    "notes.html",
    "tabla.html",
    "zitar.html",
    "notation.html",
    "singing.html",
    "attendance.html",
  ];
  for (const page of expectedPages) {
    assert.ok(fs.existsSync(path.join(ROOT, page)), `Page ${page} must exist`);
  }

  const headerJsx = fs.readFileSync(path.join(ROOT, "src/components/header.jsx"), "utf8");
  assert.ok(headerJsx.includes('["sheet.html", "Musician\'s Sheet"'), "Header must include Musician's Sheet");
  assert.ok(headerJsx.includes('["notes.html"'));
  assert.ok(headerJsx.includes('["notation.html"'));
  assert.ok(headerJsx.includes('["tabla.html"'));
  assert.ok(headerJsx.includes('["zitar.html"'));
  assert.ok(headerJsx.includes('["singing.html"'));
  assert.ok(headerJsx.includes('["attendance.html"'));

  const viteConfig = fs.readFileSync(path.join(ROOT, "vite.config.mjs"), "utf8");
  assert.ok(viteConfig.includes('sheet: "sheet.html"'));
});
