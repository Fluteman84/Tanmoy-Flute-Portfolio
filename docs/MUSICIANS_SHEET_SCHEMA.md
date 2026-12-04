# Musician's Sheet — JSON Data Schema

The Musician's Sheet page reads static JSON files from `public/musicians-sheet/` (which Vite copies directly to `musicians-sheet/` in the build output).

Adding a new song requires **only** creating a new song JSON file under `public/musicians-sheet/songs/` and registering it in `public/musicians-sheet/song-index.json`. No application code changes are required.

---

## 1. Directory Structure

```text
public/musicians-sheet/
├── song-index.json
└── songs/
    └── great-are-you-lord.json
```

---

## 2. `song-index.json`

Maintains the searchable catalog of songs. Do not store lyrics or chords in the index.

```json
{
  "version": 1,
  "songs": [
    {
      "id": "great-are-you-lord",
      "title": "Great Are You Lord",
      "artist": "Demonstration Artist (Placeholder)",
      "file": "songs/great-are-you-lord.json"
    }
  ]
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Unique stable song identifier (slug). |
| `title` | `string` | Yes | Display title of the song (searchable). |
| `artist` | `string` | Yes | Artist or ensemble name (searchable). |
| `file` | `string` | Yes | Path to the song JSON file relative to `musicians-sheet/`. |

---

## 3. Individual Song JSON (`songs/<song-id>.json`)

Each song file separates **metadata**, **canonical sections**, and **chronological arrangement**.

### Top-level fields

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Unique song ID matching `song-index.json`. |
| `metadata` | `object` | Yes | Song metadata object. |
| `sections` | `object` | Yes | Dictionary mapping stable `sectionId` keys to section definitions. |
| `arrangement` | `array` | Yes | Ordered array of section occurrences representing the song flow. |

### `metadata`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `title` | `string` | Yes | Song title. |
| `artist` | `string` | Yes | Artist name. |
| `key` | `string` | Optional | Musical key (e.g. `"C Major"`). |
| `bpm` | `number` | Optional | Tempo in BPM (e.g. `120`). |
| `timeSignature` | `string` | Optional | Meter string (e.g. `"4/4"`, `"3/4"`, `"6/8"`). |
| `duration` | `string` | Optional | Approximate duration (e.g. `"4:16"`). |
| `notes` | `string` | Optional | General arrangement notes. |

### `sections.<sectionId>`

Each key in `sections` is a unique, stable section identifier (e.g., `"prelude"`, `"verse-1"`).

```json
{
  "name": "Verse 1",
  "type": "verse",
  "musicians": {
    "drums": {
      "instructions": ["Cross-stick on beat 4", "Keep dynamics low"],
      "notes": "Optional drummer note"
    },
    "guitar": {
      "chords": ["C", "G", "Am", "F"],
      "notes": "Optional guitar playing note"
    },
    "bass": {
      "chords": ["C", "G", "Am", "F"],
      "notes": "Optional independent bassline note"
    },
    "mainArtist": {
      "lyrics": [
        "Line one",
        "Line two"
      ],
      "isInstrumental": false,
      "notes": "Optional vocalist cue"
    }
  }
}
```

Notes on musician objects:
- **Independent Data**: `drums`, `guitar`, `bass`, and `mainArtist` are strictly independent. Empty objects (`{}`) are valid and render cleanly without placeholder boxes.
- **Drums**: Supports `instructions` (array of strings or string) and optional `notes`.
- **Guitar**: Supports `chords` (array of chord strings, rendered horizontally as `C — G — Am — F`, or a preformatted string) and optional `notes`.
- **Bass**: Has its own independent fields (`chords`, optional `rootNotes`, optional `notes`). It never falls back to `guitar`.
- **Main Artist**: Supports `lyrics` (array of lines preserving exact line breaks, or a newline-delimited string), `isInstrumental` (boolean, or inferred when `section.type === "instrumental"` and no lyrics are present), and optional `notes`.

### `arrangement` (Chronological Occurrences)

Each item in `arrangement` represents one chronological section occurrence:

```json
[
  { "occurrenceId": "occ-01", "sectionId": "prelude" },
  { "occurrenceId": "occ-02", "sectionId": "verse-1" },
  {
    "occurrenceId": "occ-03",
    "sectionId": "verse-1",
    "displayName": "Verse 1 Repeat",
    "isRepeat": true
  }
]
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `occurrenceId` | `string` | Yes | Unique ID for this chronological position. |
| `sectionId` | `string` | Yes | Key in `sections` referencing the canonical section definition. |
| `displayName` | `string` | Optional | Heading override (defaults to `sections[sectionId].name`). |
| `isRepeat` | `boolean` | Optional | Marks this occurrence as a repeat; visually distinguished and automatically expanded for Main Artist lyrics. |
