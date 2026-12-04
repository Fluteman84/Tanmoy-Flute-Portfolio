/**
 * Musician's Sheet — Static JSON Song Library & Format Resolver
 *
 * Reads the static song index and individual song JSON files, validates their
 * structure, and projects each song's chronological arrangement into four
 * independent musician-specific views:
 *   1. Drums
 *   2. Guitar
 *   3. Bass
 *   4. Main Artist
 */

export const MUSICIAN_FORMATS = [
  { id: "drums", label: "Drums" },
  { id: "guitar", label: "Guitar" },
  { id: "bass", label: "Bass" },
  { id: "main-artist", label: "Main Artist" },
];

export const SONG_INDEX_URL = "./musicians-sheet/song-index.json";

/**
 * Resolves a relative song file path from song-index.json into a fetchable URL.
 */
export function resolveSongFilePath(filePath) {
  const cleaned = String(filePath || "")
    .trim()
    .replace(/^\.?\//, "")
    .replace(/^musicians-sheet\//, "");

  if (!cleaned) {
    throw new Error("Song index entry is missing a valid JSON file path.");
  }

  return `./musicians-sheet/${cleaned}`;
}

/**
 * Fetches and parses JSON with descriptive network and syntax error messages.
 */
export async function fetchJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { signal: options.signal });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new Error(`Network error while loading "${url}".`);
  }

  if (!response.ok) {
    throw new Error(`Could not load "${url}" (HTTP ${response.status}).`);
  }

  let text;
  try {
    text = await response.text();
  } catch {
    throw new Error(`Failed reading response from "${url}".`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON syntax in "${url}".`);
  }
}

/**
 * Validates and normalizes song-index.json.
 */
export function parseSongIndex(rawIndex) {
  if (!rawIndex || typeof rawIndex !== "object" || !Array.isArray(rawIndex.songs)) {
    throw new Error('Invalid song-index.json: expected a top-level "songs" array.');
  }

  const seenIds = new Set();
  const songs = rawIndex.songs.map((entry, idx) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`Invalid song entry at index ${idx} in song-index.json.`);
    }

    const id = String(entry.id || "").trim();
    const title = String(entry.title || "").trim();
    const artist = String(entry.artist || "").trim();
    const file = String(entry.file || "").trim();

    if (!id || !title || !file) {
      throw new Error(
        `Song entry at index ${idx} in song-index.json must include "id", "title", and "file".`
      );
    }

    if (seenIds.has(id)) {
      throw new Error(`Duplicate song id "${id}" in song-index.json.`);
    }
    seenIds.add(id);

    return { id, title, artist, file };
  });

  return {
    version: rawIndex.version ?? 1,
    songs,
  };
}

/**
 * Filters songs case-insensitively by title or artist.
 */
export function filterSongIndex(songs, query) {
  if (!Array.isArray(songs)) return [];
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) return songs;

  return songs.filter((song) => {
    const title = String(song.title || "").toLowerCase();
    const artist = String(song.artist || "").toLowerCase();
    return title.includes(normalized) || artist.includes(normalized);
  });
}

function formatTimeSignature(value) {
  if (!value) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "object" && value.numerator && value.denominator) {
    return `${value.numerator}/${value.denominator}`;
  }
  return "";
}

function formatChordProgression(chords) {
  if (Array.isArray(chords)) {
    const cleaned = chords.map((c) => String(c || "").trim()).filter(Boolean);
    return cleaned.join(" — ");
  }
  if (typeof chords === "string") {
    return chords.trim();
  }
  return "";
}

function normalizeStringList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trimEnd()).filter((line) => line.length > 0);
  }
  if (typeof value === "string") {
    return value
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);
  }
  return [];
}

/**
 * Validates an individual song JSON file and resolves its chronological arrangement
 * into independent format-specific projections for Drums, Guitar, Bass, and Main Artist.
 */
export function parseSongDocument(rawSong) {
  if (!rawSong || typeof rawSong !== "object") {
    throw new Error("Invalid song JSON: expected a JSON object.");
  }

  if (!rawSong.metadata || typeof rawSong.metadata !== "object") {
    throw new Error('Invalid song JSON: missing "metadata" object.');
  }

  const title = String(rawSong.metadata.title || "").trim();
  if (!title) {
    throw new Error('Invalid song JSON: "metadata.title" is required.');
  }

  if (!rawSong.sections || typeof rawSong.sections !== "object" || Array.isArray(rawSong.sections)) {
    throw new Error('Invalid song JSON: missing "sections" dictionary.');
  }

  if (!Array.isArray(rawSong.arrangement) || rawSong.arrangement.length === 0) {
    throw new Error('Invalid song JSON: "arrangement" must be a non-empty array.');
  }

  const seenOccurrenceIds = new Set();

  const occurrences = rawSong.arrangement.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Invalid arrangement entry at index ${idx}.`);
    }

    const occurrenceId = String(item.occurrenceId || "").trim();
    if (!occurrenceId) {
      throw new Error(`Arrangement entry at index ${idx} is missing "occurrenceId".`);
    }

    if (seenOccurrenceIds.has(occurrenceId)) {
      throw new Error(`Duplicate occurrenceId "${occurrenceId}" in arrangement.`);
    }
    seenOccurrenceIds.add(occurrenceId);

    const sectionId = String(item.repeatOf || item.sectionId || "").trim();
    if (!sectionId) {
      throw new Error(`Occurrence "${occurrenceId}" is missing "sectionId".`);
    }

    const section = rawSong.sections[sectionId];
    if (!section || typeof section !== "object") {
      throw new Error(
        `Section "${sectionId}" referenced by occurrence "${occurrenceId}" does not exist in "sections".`
      );
    }

    const displayName = String(item.displayName || section.name || sectionId).trim();
    const referencedSectionName = String(section.name || sectionId).trim();
    const sectionType = String(section.type || "section").trim().toLowerCase();
    const isRepeat = Boolean(item.isRepeat);
    const musicians = section.musicians && typeof section.musicians === "object" ? section.musicians : {};

    // 1. Drums (no lyrics or chords)
    const rawDrums = musicians.drums && typeof musicians.drums === "object" ? musicians.drums : {};
    const drumsInstructions = normalizeStringList(rawDrums.instructions ?? rawDrums.cues);
    const drumsNotes = typeof rawDrums.notes === "string" ? rawDrums.notes.trim() : "";

    // 2. Guitar (horizontal chord progression + optional notes)
    const rawGuitar = musicians.guitar && typeof musicians.guitar === "object" ? musicians.guitar : {};
    const guitarChords = formatChordProgression(rawGuitar.chords);
    const guitarNotes = typeof rawGuitar.notes === "string" ? rawGuitar.notes.trim() : "";

    // 3. Bass (strictly independent data model — never aliases guitar)
    const rawBass = musicians.bass && typeof musicians.bass === "object" ? musicians.bass : {};
    const bassChords = formatChordProgression(rawBass.chords ?? rawBass.progression);
    const bassRootNotes = formatChordProgression(rawBass.rootNotes);
    const bassNotes = typeof rawBass.notes === "string" ? rawBass.notes.trim() : "";

    // 4. Main Artist (line-by-line lyrics, expanded automatically on repeats, instrumental marker)
    const rawArtist =
      musicians.mainArtist && typeof musicians.mainArtist === "object" ? musicians.mainArtist : {};
    const artistLyrics = normalizeStringList(rawArtist.lyrics);
    const artistNotes = typeof rawArtist.notes === "string" ? rawArtist.notes.trim() : "";
    const isInstrumental =
      Boolean(rawArtist.isInstrumental) || (sectionType === "instrumental" && artistLyrics.length === 0);

    return {
      occurrenceId,
      sectionId,
      referencedSectionName,
      displayName,
      sectionType,
      isRepeat,
      views: {
        drums: {
          instructions: drumsInstructions,
          notes: drumsNotes,
        },
        guitar: {
          chords: guitarChords,
          notes: guitarNotes,
        },
        bass: {
          chords: bassChords,
          rootNotes: bassRootNotes,
          notes: bassNotes,
        },
        "main-artist": {
          isInstrumental,
          lyrics: isInstrumental ? [] : artistLyrics,
          notes: artistNotes,
        },
      },
    };
  });

  const metadata = {
    title,
    artist: String(rawSong.metadata.artist || "").trim(),
    key: String(rawSong.metadata.key || "").trim(),
    bpm:
      rawSong.metadata.bpm !== undefined && rawSong.metadata.bpm !== null && rawSong.metadata.bpm !== ""
        ? Number(rawSong.metadata.bpm)
        : null,
    timeSignature: formatTimeSignature(rawSong.metadata.timeSignature),
    duration: String(rawSong.metadata.duration || "").trim(),
    notes: String(rawSong.metadata.notes || "").trim(),
  };

  return {
    id: String(rawSong.id || "").trim(),
    metadata,
    occurrences,
  };
}
