# The break domain

`lib/app/breaks/` is BeatBreaker's engine: pure TypeScript with no DOM and no
state, so the same code runs in the browser, on the server, and (Phase 7) behind
BeatBuddy's tools. This page is the map: what each module does, the rules that
hold across them, the wire format a break travels in, and `/api/v1/breaks`.

**The content it works on lives in the database** — styles, the famous-breaks
library and the kits are rows, and every function here takes what it needs as an
argument. That is [`catalogue.md`](./catalogue.md); this page assumes it.

## Rules that hold everywhere

- **One step is a sixteenth note in every meter.** A meter decides how many
  steps a bar holds (`num × sub`) and how they group into pulses. It never
  changes how long a step lasts. The transport, swing, the MIDI writer and the
  engraver all rely on this.
- **A break has one tempo; a section may play at a ratio of it** (11-e-ii-g):
  `Pattern.tempoRatio` is the Studio's ×½, ×2/3, ×3/4, ×4/3, ×3/2 or ×2, or a
  record's own ratio from ×¼ to ×4 (`isTempoRatio`), absent for ×1. The slider, the trainer's
  ramp, speed records and session targets are the break's tempo; anything that
  turns a tempo into seconds reads `sectionBpm(bpm, pattern)` — the transport
  (and its count-in, at the first section's ratio), `performStep`'s Humanise,
  `playability` (which takes the break's tempo and judges a section at its own),
  the MIDI writer (a tempo event at each change) and the community grid's
  density. The top tempo is `maxBpmOf(sections)`: each section's meter ceiling
  over its ratio, never past `TEMPO_TOP` (380, under the wire's 400). The
  bottom is `minBpmOf(sections)`: 50, or 100 with a section at ×½, so none
  plays under 50. `clonePattern` carries the ratio; a section built from
  another (Build B, BeatBuddy's new section) takes its ratio as it takes its
  meter.
- **A section may change speed inside** (16-b-ii, D82): `Pattern.tempo` is
  its tempo map (`tempo-map.ts`), points in bar order, each against the
  section's own tempo, so the slider still moves the whole song. A point holds
  its `ratio` from its bar's first step; with `to` it ramps instead, a step at
  a time, from `ratio` on its first step to `to` on the last before the next
  point or the section's end (rit. then _a tempo_ is two points). Before the
  first point the section plays at ×1. Wherever bar and step are known, time
  comes from `tempoAt(bpm, pattern, bar, step)`, not `sectionBpm`: the
  transport's step lengths (the count-in at the first bar's), Humanise, the
  MIDI writer (a tempo event wherever a step's tempo differs, so every step of
  a ramp), `limbProblems` (each note at the time its steps add up to,
  `stepClock`) and the community grid's density. `maxBpmOf` and `minBpmOf`
  hold the slider to the fastest and slowest a map reaches (`paceRange`), and
  `rangesFit` holds a break's sections to `MAX_RATIO_SPREAD` with maps counted
  in. `fitTempoMap` keeps the points a section written again at another length
  still has; a cut ramp still reaches its `to`. The chart prints the marks over
  the staff (`tempoMarks`): `♩ = N` (to a tenth, in quarters, as the Tempo row
  says it) where a point steps, accel. or rit. and a dashed line over a ramp,
  the tempo it reaches at its end; ratios, and _a tempo_ for ×1, where the
  caller passes no `bpm`. Engrave's `tempoBars` is the section's length where
  the chart is not all of it: the drummer's corner chart stops a section's
  marks where it ends, and prints no end on a preview whose ramp runs on. A
  section built from another takes its ratio but **not its map** — the map is
  where that record's own bars change speed: `deriveB` (Build B, a library
  break's B) and BeatBuddy's new section drop it. Add Section is a new take of
  the stage's own part, so it takes the stage's map as you left it, as it
  takes its ratio. An echo, which sounds steps after its note, is timed across
  a ramp a step at a time (`offsetSeconds`); the player's arrangement strip
  sizes and fills each slot by how long it plays (`barClock`, in bars at the
  break's tempo). A MIDI import keeps the file's tempo whole or not at all: a
  map one section cannot hold, or sections spread past `MAX_RATIO_SPREAD`, and
  every section plays the file's opening tempo, and the import says so.
- **A section may play on a kit of its own** (16-b-v, D86): `Pattern.kit`,
  a kit key, written where a song's section names `params.kit` (So What's
  theme on the jazz brushes, its solo on the song's sticks kit) or picked in
  the Studio beside the section's tempo. Absent, the section plays the
  break's kit, the Studio's one: a section's kit is its own, so the break's
  is `breakKit` (the song's, else the style's), never the first section's
  that `withSong` would lay over the bare song key. The transport calls
  `onKit(kit, at)` before voicing a section on another kit, and with null
  where the break's comes back and on Stop; the Studio sets the engine's kit
  there, `at` the section's first note, so its room and tone change at the
  bar line (the filter and wet level ramp on the audio clock; the drive and
  the room's impulse, which cannot be scheduled, swap on a timer then), and
  holds back its own kit effect while a section's kit plays, but for your
  tuning of that kit, heard as it changes. Every kit the break's sections
  play on is decoded ahead (`BreakAudio.prepareKits`, keyed on the kits'
  names, so an edit does not ask again) and kept beside the two the picker
  keeps (`PackSource.prepare`); a break with none lets them go. The
  community player plays a section's kit the same way, decoded on Play. A
  section naming a kit the Studio cannot play plays, and is judged and
  charted, on the break's. A hand on a brush kit (`brushes` on its row) is
  judged as one: `limbProblems(pat, bpm, { brushes })` gives a brush's
  double `BRUSH_DOUBLE`, a wrist's single stroke, for a stick's rebounded
  `HAND_DOUBLE`. Whether a kit is brushes is its row's, so the caller says:
  the Studio's critic on the kit A sounds on (`onBrushes`), and New's
  candidates through `songBreak`'s `brushes(kit)`, on the kit the break will
  play. The API routes and BeatBuddy have no Studio kit, so they judge on the
  kit the catalogue asks for: the section's own, else the song's or the
  style's (`loadBrushed` in `catalogue/brushes.ts`). The chart prints _Brushes_ or _Sticks_ over each section's first
  bar where the break changes between them (`playedWith`), and the drummer
  holds brushes while a brushed section plays (`kitPlaying`). `clonePattern`
  carries the kit; `deriveB` keeps A's. MIDI has no kit, so a file carries
  none.
- **Every bar carries every lane, full length**, even lanes the pattern does not
  use (`pattern.lanes` says which it does). Turning a lane on never reshapes a
  bar.
- **Lane values are small integers**, legal range per lane in `LANE_VALUES`
  (`lanes.ts`): kick 0–2, snare 0–8 (ghost, hit, accent, cross-stick, then
  9-iv's rimshot, flam, drag, buzz), hat 0–4 (closed, accent, open,
  half-open), ride 0–2, crash 0–4 (crash, crash 2, china, splash), toms 0–3
  (hit, accent, flam), foot 0–1, percussion 0–2. Untrusted values are checked
  against those ranges in one place, the packed-bar schema in `schema.ts`.
- **An articulation is a value, not a flag.** A flam, drag or buzz is one
  step value that `performStep` expands into its note plus grace notes or
  repeats; the speakers, the MIDI port and the file all get the expansion from
  there. Use the named constants (`RIMSHOT`, `FLAM`, `HALF_OPEN`, `CHINA`, …)
  and the helpers beside them (`gracesOf`, `handsOf`, `plainValue`) rather than
  digits. A flam or drag is **two hands** (`handsOf`); the critic and `tidy`
  both count it so. Anything asking "may I write over this note" tests
  `snareKept` (any snare value from 3 up).
- **Two hands means the drummer's hands.** `handLanes(perc)` is the one
  answer to "which lanes do the sticks play": the cymbals, snare and toms, and
  a percussion slot only when its instrument is mounted on the kit
  (`PercInst.kit` — cowbell, woodblock, cascara, timbales, agogo). A
  tambourine, shaker, claves, congas or a clap are a percussionist's part:
  they sound, but they take nobody's hand. `handsAt` counts a step over those
  lanes. The generator (`fitHands`), the critic's two-hands check and `tidy`'s
  hands rule all read it, and so does the 3D drummer, so they cannot disagree.
- **Seeded, never `Math.random()`.** `makeRng(seed)` is xorshift32 (13, 17, 5)
  and its sequence is pinned in `tests/unit/lib/app/breaks/rng.test.ts`. The same
  seed and options always produce the same break, everywhere. **Changing the RNG
  changes what every seed means.** Saved breaks keep their full grid, so they
  are safe, but anything that re-derives from a seed is not.
- **Functions return new patterns.** `doctor()`, `deriveB()`, `reducePattern()`
  and the rest leave their input untouched, which is what makes undo a matter of
  keeping the old reference. Tests enforce it for every doctor move.
- **Layers are a view, not a copy.** A break is stored whole (L5); L1–L4 are
  derived by `reducePattern()`. A pin (`Pattern.pins`) records the layer a note
  was placed at, so reduction does not remove a note someone drew by hand.
- **Nothing here imports content.** No module under `lib/app/breaks/` reads a
  style, library or kit table; the caller resolves one and passes it in. A grep
  test enforces it (`no-content-imports.test.ts`). See
  [`catalogue.md`](./catalogue.md).
- **A pattern stands on its own.** It carries `styleVersionId` (which version
  made it) and `attrs` (the five style facts playback, the critic and the MIDI
  export read). Playing, scoring and exporting need nothing else; generating,
  deriving a B section and doctoring take the live `Style` as an argument.

## Modules

| Module             | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`         | `Pattern`, `Bar`, `Pins`, `Meter`, `Style`, `StyleAttrs`, `ResolvedStyle`, `Feel`: the shapes everything else agrees on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `meter.ts`         | Any meter a record has (D83): `parseMeter` reads a key `n/d` (d of 2, 4, 8, 16 or 32) with a grid after a dash where it is not the default (`-8` eighths, `-32` 32nds, `-6` sextuplets), one spelling a meter, eight characters at most (the `meter` columns' width); `meterKey` builds one. `METERS` is the 15 named in the menus (4/4-6 and 4/4-8 among them), each read as it always was; any other groups from its numerator, 13/8 as 3+3+3+2+2. A bar is `num × sub` steps, up to `MAX_STEPS` (128; D85). `stepsOf`, `stepsPerQuarter` (4; 6 in sextuplets; 2 in eighths; 8 in 32nds), `isEighths`, `groupsOf` (pulse groups in steps), `isGroupStart`, `pulseInfo`, `countLabelsOf`, and `remapStep`/`remapList`, which carry a style's 4/4 positions into another meter by (pulse, offset).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `styles.ts`        | `styleIn(style, meter)` — a style carried into a meter it was not written for, by pulse rather than by raw step index. The style **table** is seed data now; see `catalogue.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `lanes.ts`         | Lane keys and order, `LANE_VALUES`, `LANE_DEFS`, percussion instruments (`PERC_INSTS`), the default mix, rosters per style.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pattern.ts`       | `emptyBar`, `clonePattern`, pins (`pinArray`, `setPin`), `resolveLanes`, `writePerc`, and `parseBar`, which reads the bar-string notation the library is written in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `tuplets.ts`       | Tuplet spans (12-d, D53): `tupletsOf` (the spans that fit, one lane's steps in one span), `tupletPos`, `gridPart` and `clearUnderTuplets` (a span owns its cells), `tupletNotesAt`, `tupletValue` (the note value and whether it needs a bracket), `tupletHands` (the lane's named hand; else, on a span two to a step — a double, `twoAStep` — the hand written on its step for both notes, 13-a; else hand to hand), `tupletStrokes` (what the drummer reads ahead), and the hand edits `addTuplet`, `addDouble` (a step's note into two, the second without its ornament, 13-a), `joinDoubles` (doubles side by side in a pulse group are one span of up to eight notes, so a closed roll does not spend the span budget a step at a time), `removeTuplet` (a double undone is its note again, one step of a run at a time), `setTupletNote`. A pattern holds `maxTuplets(bars)` spans, `TUPLETS_A_BAR` (32) a bar and never fewer than 64 (D87). **Beat grids (D84):** a beat on a grid of its own, triplets beside sixteenths or a quintuplet, is a span over its whole pulse group marked `grid`, which owns every lane of its steps (a lane without a row rests) and goes back only whole — `addBeatGrid` (each note, the grid's or a figure's inside the beat, to the new step nearest it), `beatGridAt`, `removeBeatGrid` (each note to the bar's step nearest it); a span with nothing else of its voice in its steps engraves on the voice's own beam, as the beat is written. `fromSectionTuplet` reads a written section's spans. |
| `rng.ts`           | `makeRng`, `wpick` (weighted pick), `clamp`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `generate.ts`      | `generatePattern` (one candidate: from a style's kick cells, or, where it lists `figures` that fit the meter, from those written-out bars — one for the groove, often a second for the back half of the phrase, each pass varied — ending on one of its written `fills`), `deriveB` (the B section from an A), `toRide`, fills, `nameBreak`, and `fitHands` — run last on both, so a generated step never asks the drummer's hands for more than two notes (a tom fill lifts the hand off the hats or ride; where a bell on the kit keeps the time the hand hats go first; then the quietest; never the backbeat).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `critic.ts`        | `playability` is a pass/fail gate ("can four limbs play this?"), including a two-hands check shown only when it fails (`HANDS_CHECK`). `critique` is a 0–100 opinion. `generateGood` draws 16 candidates and keeps one of the best — any playable one within `NEAR_BEST` (10) of the top score, picked from the seed, so each press of New is not the same shape — and an unplayable one wins only if nothing passes. A song's part is not chosen by taste: the first candidate that plays is served, so every part of the record comes up, not the one the score likes — a written section held to the body alone, a section of figures, which is varied, to the groove rules too where any candidate passes them. A seed picks its song and section on `songStream`, which mixes the seed first so that seeds 1, 2, 3 do not all pick one song.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `layers.ts`        | `reduceBar` / `reducePattern` for L1–L5, `LAYER_NAMES`, and `LAYER_V1_TO_V2` for codes saved before the layers were renumbered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engrave.ts`       | Notation as an `SvgNode` tree plus a playhead `map` with one anchor per step. It builds no DOM, so it runs on the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `cross-rhythm.ts`  | "Make this a 3:2" (13-b): `crossRhythm(pattern, spec)` writes `cross` even notes against `pulse` over a cycle (a bar, half a bar, a beat: `cycleChoices`), the pulse on the grid and the cross-rhythm on it where the cycle holds it, else a tuplet span. As a **study** the whole section becomes the exercise with `poly` set, so it is learnt like a Polyrhythms entry; as a **fill** it takes the last cycle of a bar, the hands leaving it, marked as a poly span so the layers play it from 4. `crossRhythmProblem` says why a spec cannot be written.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `doctor.ts`        | The twelve named edits (`DOCTOR_MOVES`). `entropy` makes a move reproducible when you pass a fixed value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `library.ts`       | `LibraryItem` (the shape the seed data is written in) and `patternFromLibrary(item, index, style?)`, which the seed runs to build each entry's stored document. The 47 entries themselves are rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `feel.ts`          | Swing positions, the per-style off-grid feel, and hi-hat and ride dynamics (`hatShape`, the same shape for both). These change _when and how hard_ a note sounds, never the pattern.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `share.ts`         | `encodeBreak` / `decodeBreak` (base64 share codes), `breakDocFromPayload` (the same conversion for a JSON body) and `breakPayload` (a break as the JSON a save sends).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `schema.ts`        | Zod schemas for everything from outside: `sharePayloadSchema`, `packedPatternSchema`, `styleAttrsSchema`, `feelSchema`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `catalogue/*`      | The data layer, the row schemas and the admin write shapes. Server-side. See `catalogue.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `perform.ts`       | `performStep`: **the one place a written note becomes a sound** — GM note, 0–1 velocity, swing-and-feel offset. The speakers, the live MIDI port and the MIDI file all voice from it. Also `LEVELS`, the cymbal bands, `midiVelocity` and `valueForVelocity` (what `readMidi` reads by). See _One performance_ below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `midi.ts`          | `buildMidi`: a format-0 Standard MIDI File, GM drum map on channel 10. Every note's velocity and position come from `performStep`, so the file is the performance you hear. A time signature heads the file and is written again at each bar whose meter changes it (A in 7/8, B in 4/4); a change of grid alone (4/4 to `4/4-6`) writes none. A tempo does the same at each change of a section's tempo ratio, the ticks unchanged, and at every step a tempo map changes (16-b-ii).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `text.ts`          | `toText` / `fromText`: a pattern as one line per lane per bar, in the library's characters plus the percussion lanes. How BeatBuddy reads and writes a pattern, its tuplets included (13-c). `fromText` is strict and names the bar, lane and step it refuses. See _The text notation_ below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `tidy.ts`          | `tidy`: the deterministic clean-up behind "tidy up notes" — six rules, every change reported, never adds a note, idempotent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `midi-read.ts`     | `readMidi`: the inverse of `buildMidi`. GM map to lanes, quantised to sixteenths, meter and tempo from the file. A 4/4 file in triplets is read in `4/4-6`; a beat whose notes sit on five, six or seven to the beat (within `TUPLET_TOLERANCE`) is read as a tuplet span, not rounded (12-d, D55); two notes in one step, on it and halfway through it, are a double (13-a), joined into runs; a beat of 32nds with lone halves is read whole as eight in the beat. Bounds-checked; a bad file is an error, not an exception. A file that changes tempo gives each section a tempo map against its first tempo (`tempoMapOf` over each step's tempo), so a file BeatBreaker wrote reads back with its ramps; `importedDoc` keeps them only if every section can play them, and `readImport` says which (`tempoNote`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `groove-scribe.ts` | `readGrooveScribeUrl`: a Groove Scribe link read from its query string, nothing fetched. Groove Scribe's own two sites only (`GROOVE_SCRIBE_HOSTS`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `import.ts`        | `ImportedPattern` (what both readers produce) and `importedDoc`, which makes it a document: bars 1–8 are A, 9–16 are B.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `read-import.ts`   | `readImport`: code, `#b=` link, Groove Scribe link or MIDI file in; a `BreakDoc` out. The one entry point behind the import endpoint.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `kit.ts`           | The kit vocabulary — slots, voices, knob definitions, `ResolvedKit`, and the synth's own `SYNTH_FALLBACK` / `SAMPLE_STAND_IN`. The kit **table** is rows. Browser-only consumers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pending-link.ts`  | Carries a shared link's `#b=` fragment through sign-in (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `links.ts`         | `parseReferenceLink`: a YouTube, Vimeo or Spotify link, https and exact hosts only, rebuilt as a canonical URL from its id. `readStoredLinks` re-checks a stored list on the way out; `storedLinkSchema` reads one on the client.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `columns.ts`       | `columnsFromDoc`: the `Break` columns read off the document (style, style version, meter, tempo, swing, seed, bars, level), never off the request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `scratch.ts`       | The pattern that has never been saved, kept in `localStorage` (`bb.scratch`) across a reload; read back through `sharePayloadSchema`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `saved/data.ts`    | `openSavedBreak`: the one "yours or not private" read that `GET /:id`, `/studio/[id]` and the copy route share. Server-side.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `saved/targets.ts` | What a pin and a practice visit point at: `visibleTarget` (the "yours, not private, or in the catalogue" rule), `TARGET_SELECT`, `toTargetView`, `targetVisible`. Server-side; `pins.ts` and `history.ts` share it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `audio/*`          | Browser only. `engine.ts` (Web Audio), `transport.ts` (the look-ahead clock, metronome, MIDI out), `packs.ts` / `your-samples.ts` (recorded kits and yours, [`samples.md`](./samples.md)), `encode-wav.ts` (a picked file as a sample), `midi-out.ts` (Web MIDI port).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `bar-loop.ts`      | A loop over a range of bars (16-b-vi): from bar `from` of slot `slot` to bar `to` of slot `toSlot` (the same slot where it is absent), the slots between whole, round and round; `loopBars` is the list the transport plays. The transport's snapshot carries it as `loop`; the sequence is then those bars alone, whatever the solo says, and comes round as the arrangement does (`onLoop`, the trainer's ramp). Set mid-play, the bar playing finishes and the loop's first bar follows; a loop over that bar plays straight on, and lifting one plays on from the bar it was in. The Studio holds it with the sections its slots played (`loopIn`): a slot that becomes another section, another section's solo, or a new break lets it go; a skip or a chapter lifts it and then goes where it says; Stop keeps it. Never saved or shared. Set from the player bar's Loop bars (From bar, To slot, To bar), R (the bar you are in), a mouse drag across bars on the chart (`barBoxes`, `barAt`), or a Shift-click on a chapter, which stretches the loop to that slot or, with none, loops the slots from the one you are in to it, whole (`loopTo`)                                                                                                                                                                                                                                                                                                                                                                                      |

## Creativity (`creativity.ts`)

A whole New is always written faithfully first — the song's figures or the
style's, the best of sixteen — and `creativeBreak()` then lays a twist over
it, by how far the New break panel's slider (`bb.creativity`, 0–100) is
pushed:

| Band         | Slider | What it does                                                                                                  |
| ------------ | ------ | ------------------------------------------------------------------------------------------------------------- |
| Faithful     | 0–24   | Nothing: the break as written. The default (15).                                                              |
| Inspired     | 25–49  | One Doctor move a drummer might make on the night: more ghosts, a fill, open hats, a busier kick              |
| Adventurous  | 50–74  | A kindred style's cymbal part (same shelf), or half-time, a displaced cymbal, 3 over 4, toms for hats, linear |
| Experimental | 75–100 | Another shelf's hands or feet, drummers first, and a rhythmic idea on top (two from 90)                       |

- **The kick or the snare of the original always comes through untouched.** A
  move that would leave neither is not taken; the test holds every band and
  seed to it.
- The twist says what it changed and what it kept (`Twist`), and the stage
  shows it. It is console state keyed to A's seed, not part of the pattern, so
  it is not saved with it.
- Seeded: the same break, slider and seed give the same twist. A rudiment, a
  polyrhythm, or a pattern with pins, poly fills or tuplets is left alone.
- A drummer's Play (`newBreakIn`) arrives faithful whatever the slider says.
- **The song a New writes** can be held (`nextSong`: a song and its style).
  Picked from _Inspired by_ under the title, or in the New break panel, every
  New writes that song in that drummer's style until _Any song_.

## The wire format (share code, versions 5 to 11)

A break travels as a `BreakDoc` (`{ bpm, swing, level, arrangement, A, B, C?…Z? }`)
packed into a `SharePayload`. As a share code or a `#b=` link, the payload is
base64 of its UTF-8 JSON. As an API body or a `Break.doc` column, it is the JSON
itself. All three are checked by the same schema.

```jsonc
{
  "ver": 5,            // 1–11 accepted; 5 for A and B alone, 6 with a section past B, 7 with a ×½/×2 section, 8 with a tuplet or a modulation, 9 with a record's own ratio, 10 with a tempo map, 11 with a section past eight bars
  "bpm": 94,           // 20–400
  "sw": 0,             // swing, 0–100
  "lv": 5,             // layer 1–5 (v1 numbers are remapped)
  "arr": ["A","A","B","A"],   // ≤128 slots, each a section the code has
  "A": {
    "n": "Name",       // ≤120 chars
    "st": "funk",      // kept as written — v4 does NOT substitute a default
    "sv": "clx…",      // style version id — v4; absent in v3
    "sa": { "feel": {…}, "swingUnit": 8, "kickFeather": 0.26,
            "targetDensity": 12, "hatDepth": 0.9 },   // the snapshot — v4
    "v": "hat",        // hat | ride
    "sd": 12345,       // seed, uint32
    "bb": [4, 12],     // backbeat steps, 0–63
    "mt": "4/4",       // absent in v2 → 4/4; unknown → 4/4
    "tr": 2,           // tempo ratio, 0.5 or 2 — v7; 2/3, 0.75, 4/3, 1.5 — v8; any from 0.25 to 4 — v9; absent is ×1
    "tm": [[4, 1, 0.5], [6, 1]],   // tempo map — v10: [bar, ratio] holds, [bar, ratio, to] ramps
    "tu": [{ "b": 0, "a": 0, "s": 16, "n": 5, "x": { "s": "32222" } }],   // tuplets — v8 (12-d)
    "ln": ["k","s","h","r","c"],   // absent in v2 → the five base lanes
    "pc": { "p1": "tamb", "p2": "shaker" },   // keys p1/p2, values PERC_KEYS
    "bl": "s",         // backbeat lane
    "hr": 0, "hh": 0,  // style writes its own ride / hat pattern
    "pn": [0, { "s": "0020…" }],   // pins per bar: layer digits 0–5, or 0
    "sk": ["RLRRLRLL…", 0],        // written sticking per bar, or 0 — optional (Phase 10)
    "fx": 1,                       // fixed: every layer plays it whole — optional (Phase 10)
    "b": ["1000100010001000|0000100000001000|…", "=0"]   // 1–8 bars; from v11 up to 128, and "=k" is bar k again
  },
  "B": { … },
  "C": { … }           // v6: C to Z, each optional, each a packed pattern in its own meter
}
```

**Version 11 (16-b-i) lets a section be as long as its part of the record**
(D76): up to `MAX_SECTION_BARS` (128) bars, its bar indexes (`fl`, `tu`,
`ps`, `pn`, `sk`) past 7. A bar that repeats an earlier one of its section is
written once and then as `=k`, k the index it was first written at, so a
theme of two bars ×16 is two bars and thirty pointers; a pointer is held to
a written bar before it. The break's bars against `MAX_BREAK_BARS` are its
distinct ones: a pointer is not counted, nor a bar another section has
written too (`totalBars`). A code below v11 may carry nothing past eight
bars: no bar index past 7 in `fl`, `ps` or `tu`, and no more than eight rows
of `pn` or `sk` or spans in `ps` or `fl`. A stored row's repair keeps a
pointer as it is and a section's pins and sticking to its bars. Written only
where a section is past eight bars, or the break's bars pass 128 written out:
a v10 reader would refuse the length or read a pointer as rests. A section
past eight bars, or a pointer, under a v10-or-older header is refused, and a
break that fits v10 keeps its version, bytes and `gridHash`.

**Version 10 (16-b-ii) adds a section's tempo map** (`tm`): a list of
`[bar, ratio]` for a point that holds and `[bar, ratio, to]` for a ramp, each
ratio from ×¼ to ×4 of the section's tempo, the bars in order and inside the
section (`tempoMapProblem`). Written only where a section has one: a v9
reader would drop it and play the section at one tempo, so it must refuse the
code. A `tm` under a v9-or-older header is refused, and the sections' spread
counts the maps' points (`rangesFit`).

**Version 9 adds a record's own tempo ratio.** `tr` may be any number from
0.25 to 4 but 1 (`isTempoRatio`), where a song's section plays at the
record's tempo against the break's (×16/15, from 150 to 160) rather than one
the Studio offers. Written only where a section has one: a v8 reader would
refuse the ratio. A ratio off `TEMPO_RATIOS` under a v8-or-older header is
refused.

**Version 8 (12-d) adds tuplet spans (`tu`) and the metric modulations'
tempo ratios.** `tu` is a list of `{ b, a, s, n, x }`: the bar, the step a
span starts on, the steps it covers, its note count (2–9), and each lane's
notes as `n` digits. A span stays inside its bar and owns its cells: the grid
cells under it on its lanes are 0 when written and ignored when read. `tr` may
also be ×2/3, ×3/4, ×4/3 or ×3/2 (`TEMPO_RATIOS`; the thirds are the doubles
JavaScript writes for `2 / 3`, which JSON carries exactly). Both are written
only where a section has one: a v7 reader would play rests where a figure is,
or refuse a ratio it does not know, so it must refuse the code. Every break
without them keeps its version, bytes and `gridHash`; with them, the hash
adds the spans after the grid text. A `tu`, or a new ratio, under a v7-or-older
header is refused. `th` — a library entry's second section, for a metric
modulation — is refused in a share code.

**Version 7 (11-e-ii-g) adds a section's tempo ratio** (`tr`). It is written
only when a section has one — a break without one is the v5 or v6 code it was,
byte for byte — because a v6 reader would strip the key and play the section at
the break's tempo; a v7 header makes it refuse instead. A `tr` under a v6-or-older
header is refused.

**Version 6 (11-e-ii) adds sections C to Z** beside A and B, which stay
required. `breakPayload` writes v6 only when a break has a section past B or an
arrangement names one, so a break of A and B is still a v5 code byte for byte,
with the same `gridHash` (`sections.test.ts` pins both). A v5-or-older header
carrying C is refused. An arrangement may only name sections the code has, and
a break holds `MAX_BREAK_BARS` (128) across its sections, each counted once —
enough for a long record written passage by passage. A bar of 4/4 with every
lane written is about 310 characters of link, so 128 is about 40 KB at the very
worst, which a fragment carries. Letters are kept, not renumbered: deleting C from `ABCD` leaves
`ABD`. `lib/app/breaks/sections.ts` holds the letters and the helpers
(`lettersOf`, `patternsOf`, `totalBars`, `nextLetter`, `cycleLetter`).

**Version 5 (9-iv) adds the articulations** as step values 5–8 on the lanes
that have them; nothing else changed. **A payload is held to its own
version's values:** one that says `ver` 4 or lower may carry only what v4
could (`V4_LANE_MAX`), so a rimshot under a v4 header is a 400, and a stored
v4 row is repaired into v4's ranges, not v5's. A v4 code decodes to the bars
it always held and re-encodes to the same bars as v5.

**`kt` is a section's own kit (16-b-v, D86)**, by key: optional and
additive, like `sg`, so it took no new version. An older reader strips it and
plays the section on the break's kit, which is a sound, not a wrong note; a
key the catalogue no longer has does the same. 16-c's v11 carries it as a
field an older reader refuses.

**`sk` is written sticking (Phase 10, D44)**, one character a step: `R` the
lead hand, `L` the other, `.` nothing written, and `r`/`l` for a hand whose
grace notes are on the same stick (the single dragadiddle). It is optional and
additive, like `sg`, so it did not take a new version. An older reader strips
it and the drummer chooses the hands. A row is held to its bar on the way in:
padded or cut to the bar's length, and a row past the last bar is dropped.
Anything but those five characters is a 400, and a stored row is repaired to
`.` instead. The rudiments and the polyrhythm studies carry it, and a drummer
writes their own in the Studio's Sticking row (Phase 14). On a pattern it is
`Pattern.sticking`: the chart prints it whatever the sticking toggle says, the
3D drummer plays each written step with its hand, and the critic does not call
a written run of snare notes unplayable unless one hand plays all four (D68).
Clearing a section or BeatBuddy writing a bar takes the sticking with the
notes.

**Writing it (Phase 14, `hands.ts`).** A hand is written on a step a hand
plays (`writableAt`): a grid note on a stick lane, or a double (13-a). A step
only the feet play, or only a tuplet's notes (which go hand to hand by their
own rule), takes none. Lower case needs a flam or a drag on the step
(`gracesAt`). An edit to a bar's notes keeps each step's hand while a hand
still plays a note there, and writes `r`/`l` upper case once its graces are
gone (`keepHands`, D64); a study's named hands are written on the steps
nothing is written on, and a double keeps its own hand. Making a tuplet over a
beat, or giving one back, drops the hands in that beat (`dropHandsIn`), and
"Alternate from here" runs over the notes the layer you are on shows. A hand the drummer cannot reach its note with
(an `L` on the ride) is kept, played as if unwritten, and struck through in
the grid (`unreachedAt`, D67), which reads the same test the drummer plays
by.

**`fx` marks a pattern fixed (D45)**: `reducePattern` returns it as it is at
every layer, so a rudiment's accents and flams are there at L1. Optional and
additive, like `sk`; only rudiments carry it.

**`py` is a polyrhythm's two streams (Phase 12, D54)**: `{ device, ratio,
pulse, cross, beat, count, hands? }` (`polySchema`). Optional and additive,
like `fx`: an older reader strips it and plays the whole figure at every
layer, which is what it played before. A lane is in one stream, not both; the
ratio is ten characters at most, because the chart prints it beside the
count; and a cycle (`beat × count`) is no longer than eight bars of the
longest meter. A stored row whose `py` does not read loses it rather than
being refused. On a pattern it is `Pattern.poly`, and it changes three things:

- **The layers build it up** (`reducePattern`, `POLY_LAYER_NAMES`): 1 the
  pulse lanes alone, 2 the cross lanes alone, 3 both, 4 both with their
  accents, 5 everything. Layer 3 levels a cross-rhythm's accents; a grouping,
  polymeter or timeline keeps them, because there they are the figure. A
  pinned note is kept from its layer up, as in a groove. The console's
  `feelCross` swaps the streams, so layer 1 is the cross-rhythm, and
  `layerNamesFor(poly, feelCross)` swaps the names with them. Opening another
  entry or pattern counts it the usual way again. A speed is kept at the layer
  whose notes it plays (`recordedLevel`), so _Cross-rhythm_ on a table is the
  cross-rhythm alone, whichever way it was counted. The stage names layers
  from the pattern's streams, not its style key; a stored row that has only a
  style uses `layerName(level, style)`.
- **The chart counts both** (`engrave`): a second, italic count row numbers
  the cross pulses from the pattern's first step across the bar lines, 1 at
  each cycle, with the ratio beside it; a cycle that neither fits a bar nor
  spans whole bars (3/4 over 4/4) gets a dashed line where it comes round.
  Where both hands land on two drums together on a pattern whose lanes name
  their hands, the sticking row reads `R+L`. Editing a bar of such a pattern
  writes its named hands again for the new notes.
- **The click can follow the cross pulse** (`crossClick`): with `feelCross`
  on, it clicks every cross pulse, louder at each cycle's 1, instead of the
  meter's beat.

The critic asks no air of a pattern with `py`. Clearing a section or
BeatBuddy rewriting the whole of it drops `py`; rewriting a bar or two keeps
it. The doctor refuses a polyrhythm as it refuses a rudiment.

**`ps` is where a poly fill was written (12-c)**: `[{ b, a, n, d, r?, e, p }]`
on the wire, `Pattern.polySpans` (`PolySpan`, `polySpanSchema`) on a pattern:
the bar and step it starts on, the steps it covers (ending on a bar line, at
most two bars), the device and ratio, the steps between its accents, and
`plain`, what the span played before (the plain fill or the groove) for each
lane it changed. Optional and additive, like `py`: an older reader drops it
and plays the same notes. Each `plain` value is held to its lane's values,
and a span that does not fit its pattern's bars is left out on reading
(`spansOf`), not trusted. It changes four things:

- **The critic judges the span as a fill** (`playability`): a snare run in
  it, a backbeat under it and its lack of air are not faults; the hands are
  still counted. `critique` scores the span as its `plain`, so
  `generateGood`'s taste for grooves cannot choose against the drummer's
  figure.
- **The layers play it whole or not at all** (`reducePattern`): whole at 4
  and 5; below them the span plays `plain`, reduced as any bar is. A note
  pinned in the span keeps its layer.
- **`fitHands` keeps its accents**: on an accent step the cymbal goes first
  and the figure's note last.
- **The edits keep it while its accents stand** (`keptPolySpans`): a step
  edit, a doctor move, Build B or BeatBuddy rewriting a bar or two keeps a
  span whose accent notes are unchanged and drops one whose are not.
  Clearing a section or rewriting the whole of it drops them all. The
  doctor's _Fill the last bar_ writes the style's poly fill as often as not,
  where the style has one.

**Version 4 is what makes a pattern stand on its own.** `sa` is a snapshot of
the five style attributes playback, the critic and the MIDI export read, so a
break plays, scores and exports identically on an installation that has never
heard of its style. `sv` records which version produced it, for provenance and
for re-deriving from the seed. A v3 code still decodes: `decodeBreak(code,
styles)` takes an optional synchronous lookup that rebuilds the snapshot from
the current catalogue, and without one the break opens with default feel. See
[`catalogue.md`](./catalogue.md) for why `sa` must not carry a Zod `.default()`.

Each bar string is **every lane's row in `LANES` order** (`k s h r c t1 t2 t3
hf p1 p2`), joined by `|`, one digit per step. A shorter bar string (a v2 code
has five rows) leaves the missing lanes empty.

The schema **accepts a missing field and rejects a malformed one**. Missing
fields get defaults, so old codes keep loading. A present field has to be
right: bar rows are digits within the lane's own range, at most 11 rows of at
most `MAX_STEPS` (128) steps, the longest bar any meter may make. The seed is a uint32, `pc` names real instruments, and pins are
digits 0–5. Reads that are too lenient here turn into NaN in the engraver or
junk rows in the database.

**Never `.partial()` a schema that has `.default()`s.** Zod applies the
defaults inside `.partial()`, so a PATCH schema built that way writes the
default into every field the request left out. `lib/validations/breaks.ts`
builds create and update from one default-free base for this reason. Before
that fix, a rename unshared the break (H1). `visibility` has no default in
the update schema for the same reason.

## `/api/v1/breaks`

All routes need a session (`withAuth`). The section rate cap comes from
`proxy.ts`, so there is no limiter in the handlers. Every body goes through
`sharePayloadSchema`, the same schema a pasted code goes through.

**Strict on the way in, forgiving on the way out.** A stored `doc` is read
through `storedPayloadSchema`, which repairs what rows saved under the looser
rules (before H6) could carry, then applies `sharePayloadSchema` as normal.
Repair means clamping each step to its lane's range, zeroing stray
characters, dropping unknown instruments, lanes and backbeats, and wrapping
the seed to 32 bits. Otherwise one bad digit would make a saved break
unopenable for its owner and for everyone it was shared with. Use it for
database rows only; input from outside is refused, not repaired.

| Route                       | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/breaks`        | The caller's own breaks. `sort=created` (default, newest first) or `updated`; `q` (case-insensitive title search), `style`, `meter`, `visibility`, `limit` (≤100, default 50), `cursor`. Every order ends on `id`, so the cursor holds across ties. `meta.nextCursor` comes from a look-ahead row. List rows carry `level`, `visibility`, `slug`, `difficulty`, `description` and `links`, never `doc`. Each row carries a `mark`, never its `doc`: see [Marks](#marks).                                            |
| `POST /api/v1/breaks`       | `{ title, doc, visibility?, description?, links? }` — `visibility` is `private` (the default) or `link`, which mints a slug; never `published`. Owner is the session user (a `userId` in the body is ignored). `style`, `styleVersionId`, `meter`, `bpm`, `swing`, `seed`, `bars`, `level`, `gridHash` and `difficulty` are **derived from `doc`** (`columns.ts`). The response adds `critique: { score, playable }`. 201. `{ breaks: [...] }` saves up to 30 (`MAX_BULK_BREAKS`) in one transaction — all or none. |
| `GET /api/v1/breaks/:id`    | One break if the caller owns it **or** it is not `private`, in a single query (`openSavedBreak`). A miss is **404, never 403**. `seed` is a string (BigInt). `mine` says whose it is; the owner's `userId`, the `parentId` and the `gridHash` are never sent (H8). `basedOn` is the credit line on a copy, while its parent is published. `critique` is computed on the way out, never stored.                                                                                                                      |
| `PATCH /api/v1/breaks/:id`  | Owner only (someone else's shared break is a 404). Writes only the fields the request names: `title`, `doc`, `visibility` (`private` or `link`; the first move off private mints a slug, which is kept after), `description` (empty clears it), `links`. A new `doc` re-derives the list columns, `styleVersionId` included. This is what the Studio's autosave sends.                                                                                                                                              |
| `DELETE /api/v1/breaks/:id` | Owner only, via `deleteMany` with the owner in the filter. A miss is 404. Takes cascade.                                                                                                                                                                                                                                                                                                                                                                                                                            |

Ownership markers: list, create, PATCH and DELETE are `decidedBy: 'self'`.
`GET /:id` and `POST /:id/copy` are `decidedBy: 'nothing'`: the query decides (own or
not private), and
a `resource` resolver would make the policy refuse every shared read (H12).

**Reference links** (`links`, up to four): `https` on `youtube.com`,
`youtu.be`, `music.youtube.com`, `vimeo.com` or `open.spotify.com` only, with
the id checked against the provider's shape. What is stored is the URL rebuilt
from the id, never what was typed. A YouTube `t=` start time survives. Anything
else is a 400 naming what is accepted. They are kept out of `doc` so a pasted
share code cannot carry a URL onto someone's screen. `GET /:id` answers them
with `description`; the Studio edits both in its Details form and draws the
links as chips beside the title (task 4.11 — see [`patterns.md`](./patterns.md)).
A copy — Save on someone else's pattern, or Save a copy — carries them.

**Sharing, copies and usernames** (Phase 6) are in [`sharing.md`](./sharing.md):
`visibility` and the slug, `POST /api/v1/breaks/:id/copy`, and
`/api/v1/drummer-profile`.

Tests: `tests/integration/api/v1/breaks/`.

### Marks

A list row draws a small circle beside the name (17-e), from a `mark`:
`[{ ink, at }]`, two shapes at most, `at` in thousandths of a turn. It is a
polyrhythm's two rhythms, or the first bar's kick and snare without the
ghosts, and `null` where the document does not read. The server works it out
from `doc` as it lists (`markOfStored`, `lib/app/breaks/circle/mark.ts`), so a
row costs about a hundred bytes and no request of its own. `GET /api/v1/breaks`,
`/pins`, `/history` and `/public/patterns` send it for saved patterns; library
entries need none, since their documents are already in the page.

## `/api/v1/pins` — practice shelves

What you are **practising**, and what you want to practise **later** (D17). A
`Pin` row is the only record of it. There is no `Break.pinned`: a famous break
is a system row with no owner to hold a flag, and one flag cannot say which of
two shelves.

A pin points at **exactly one** target: one of your patterns, someone else's
**shared** pattern, or a library entry the catalogue shows. That rule is the
CHECK `pin_one_target`, hand-written in `20260924130455_practice_shelves` and
probed in `lib/app/db-drift.ts`, beside the hand-written `pin_userId_fkey`
(cascade). Deleting either target cascades to its pins. There is one pin per
target per person (`@@unique([userId, breakId])`, `…libraryEntryId`), so moving
between shelves is an update, never a second row.

Data layer: `lib/app/breaks/saved/pins.ts` (`listPins`, `pinTarget`, `movePin`,
`unpin`), server-side only. Schemas: `lib/validations/pins.ts`.

| Route                     | Does                                                                                                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/pins`        | Both shelves in one query: `{ practising: [...], later: [...] }`, each in order. A pin carries its target: `kind: 'break'` (title, style, meter, bpm, level, `mine`) or `kind: 'entry'` (title, artist, `libraryKey`, …).                           |
| `POST /api/v1/pins`       | `{ shelf, breakId }` or `{ shelf, libraryEntryId }`. Pins it to the **top** of the shelf, 201. Already pinned: 200, left where it is on the same shelf, moved to the top of the other one. A target you cannot see is a 404.                        |
| `PATCH /api/v1/pins/:id`  | `{ shelf?, after? }`. `after` is another pin on the destination shelf (`null` is the top). A shelf change with no `after` lands at the top. An `after` not on that shelf is a 400. Someone else's pin, or one whose pattern was unshared, is a 404. |
| `DELETE /api/v1/pins/:id` | Unpin. Someone else's pin is a 404.                                                                                                                                                                                                                 |

**A pin is only as visible as its target.** When the owner of a shared pattern
unshares it, your pin on it stays on the shelf but drops out of the list. It
comes back if the pattern is shared again. The list and `POST` use the same
rule: yours, or not `private`, or in a `system` library.

**Positions are dense, 0 first.** Each placement renumbers the destination
shelf in one transaction. Unpinning or moving away leaves a gap, which sorts
the same and is closed by the next placement. Reordering is relative (`after`)
rather than by index, so pins hidden by the rule above cannot throw an index
off.

**Library entries are pinned by id, so the seed keeps ids stable.** It
upserts entries by `seedKey` (a slug of the title), not by position, so
inserting or reordering breaks in `data/library.ts` moves rows without
re-pointing pins. Renaming a break in the data file makes it a new entry and
drops pins on the old one; see `catalogue.md` § Seeding.

In the Studio, the shelves are read server-side with the page and handed to
`StudioProvider` (`pins`), so every ★ is right on first paint. `usePins`
(`components/app/studio/use-pins.ts`) reads them back from `GET` after each
change. `PinButton` is the ★ menu (Practising · Later · Not pinned). It sits on
each library row and beside the stage title. On the stage it pins the saved
pattern (`doc.id`), or else the library entry the stage was opened from. On a
scratch pattern it is disabled until the pattern is saved.

Tests: `tests/integration/api/v1/pins/`, `tests/unit/components/app/studio/pins.test.tsx`.

## `/api/v1/history` — practice history

What you **opened**, newest first, and where you **left** each one — the layer
and the tempo (D18). A `PracticeVisit` row is the only record of it; there is
no `Break.lastOpenedAt`, which could not hold a famous break and did not know
where you were in it.

A visit points at exactly one target, by the rule a pin does (CHECK
`practice_visit_one_target`, hand-written FK `practice_visit_userId_fkey`,
both in `20260924200000_practice_history` and probed). There is **one row per
target per person** — a revisit updates `level`, `bpm` and `visitedAt` rather
than adding a row — and the **newest 200** are kept (`HISTORY_CAP`): recording
the 201st drops the oldest, hidden rows included. The upsert selects only the
id, so Prisma sends one `INSERT … ON CONFLICT` and two tabs cannot race to a
duplicate. A scratch pattern has no identity and is never recorded.

Data layer: `lib/app/breaks/saved/history.ts` (`listHistory`, `recordVisit`,
`clearHistory`). Schemas: `lib/validations/history.ts`.

| Route                    | Does                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/history`    | The history in one query, newest first, at most 200. Each visit carries `level`, `bpm`, `visitedAt` and its target in the pin's shape (`kind: 'break' / 'entry'`). |
| `POST /api/v1/history`   | `{ breakId \| libraryEntryId, level (1–5), bpm (20–400, whole) }`. Records it at the top, 200. A target you cannot see is a 404.                                   |
| `DELETE /api/v1/history` | Forget all of it. `{ cleared: n }`.                                                                                                                                |

**A visit is only as visible as its target**, as a pin is: an unshared pattern
drops out of the list and comes back if it is shared again.

**In the Studio** (`components/app/studio/use-practice-history.ts`), the
history is read server-side with the page and handed to `StudioProvider`
(`history`). Whatever is on the stage with an identity — `doc.id`, or the
library entry it was opened from — is recorded when it arrives, and again 2s
(`RECORD_MS`) after its layer or tempo last moved; leaving it sends that last
place at once. **Back** in the header and `Alt+←` / `Alt+→` step through it
like a browser: each open moves its item to the top on the server, so
stepping walks a frozen _trail_ (the list when stepping began, and a cursor),
and any other open ends it. **Recent** is a tab in the Patterns drawer.

Opening an item lands where it was left. A library entry reopens from the
catalogue in the page (`loadLibraryEntry(id, at)`). A saved pattern is fetched
from `GET /api/v1/breaks/:id` and opened **in place** — `loadPayload` on the
console, `attach(id, mine)` on the document — with no page load, so the trail
and undo survive; the address bar follows. The layer and tempo are applied to
library entries and to other people's patterns, **not to your own**: yours
autosaves its layer and tempo as you change them, so its document already
says where you left it. A pattern that has since been deleted or unshared
(404) is taken out of the list, and the toast says so.

**Unsaved rolls are on the trail too** (task 5.13, D24). Every replacement of
the stage goes through the provider's `replace`, which first calls the
history's `leave()`: if the stage holds a pattern that was never saved (no
`doc.id`, no library entry), it goes on the list as an `UnsavedItem`
(`target.kind: 'unsaved'`, titled "Unsaved · 14:02", carrying its payload).
Back, Forward and Recent then treat it as any other item, and opening it puts
it back with its notes, tempo and layer. One already on the trail is brought
up to date in place rather than added again, so stepping between rolls keeps
what was done to each. They live in the page only: never sent, forgotten on a
reload (the last scratch is still kept by `bb.scratch`), at most
`UNSAVED_CAP` (20). A replacement that then fails to load takes the new
entry off again, since the roll is still on the stage. Saving one on the
stage drops its entry, and the visit
that the save records takes its place.

Tests: `tests/integration/api/v1/history/`,
`tests/unit/components/app/studio/practice-history.test.tsx`.

### The Patterns drawer (task 4.8)

`components/app/studio/panels/patterns-panel.tsx` — the rail's **Patterns**
tool (it was _Library_), in five tabs: **Practising** · **Later** (the
shelves) · **Recent** (the history) · **All** (your saved patterns) ·
**Libraries** (every library in the catalogue). The tab is remembered per
browser (`bb.patternsTab`); with none stored it opens on Practising if
anything is on it, else Recent, else Libraries — decided when the drawer
mounts, so the tab does not move while Recent grows.

- Shelves and Recent come from the provider — read with the page — so they
  ask the server for nothing. **All** makes one `GET /api/v1/breaks`
  (`sort=updated`, `limit=100`) when it is shown; search, style and meter go
  to the server as `q` / `style` / `meter` once the typing settles (250ms). It
  reads again when a pattern of yours that it has not got lands on the stage
  (a save). **Libraries** filters the catalogue in the page by title or
  artist, style and meter.
- Every row opens **in place** through the provider's `open(target)` — the
  same fetch-and-attach the history uses — and carries a ★ (`PinButton`).
  The row for whatever is on the stage (`stagePin`) is `aria-current`.
- **Save** in the header is the one way to keep a pattern.
- **Delete** (task 5.11, D22) is on the rows of your own saved patterns, in
  every tab, and in Details for the one on the stage. Library entries and
  other people's patterns have none. The row leaves every list at once and
  the toast offers Undo for `UNDO_MS` (6s). The `DELETE /api/v1/breaks/:id` is
  sent when that time is up, or on `pagehide` with `keepalive`. Until then
  the history hides it from Recent and from Back and Forward (`hidden`), so
  neither can open what the DELETE is about to take. Then the
  history drops it and the shelves are read back (both cascade on the server).
  The pattern on the stage is detached, so its last edit is saved, and it stays
  as scratch. Undo makes it the saved pattern again unless the stage has
  moved on. A refused delete puts the row back and says so. The logic is in
  `use-delete-pattern.ts`.
- `ShelfList` is exported; the **Practice** drawer shows the Practising shelf
  above the rig when anything is on it.

Tests: `tests/unit/components/app/studio/panels/patterns-panel.test.tsx`,
`tests/unit/components/app/studio/delete-pattern.test.tsx`.

## Browser favourites import (task 4.10) — removed

Phase 4 moved the favourites older builds kept in the browser into the
account, once. There were no users of those builds, so Phase 4A took the
import out: the hook, its parser, its claim key and their tests. The bulk
form of `POST /api/v1/breaks` stays, as a capability of its own.

## `/api/v1/home` — Home (task 4.9)

What the signed-in landing page (`/dashboard`, labelled **Home**) shows, in
one request: the **Practising** shelf as cards, the newest `HOME_RECENT` (8)
history items, and `savedCount` — how many patterns you have saved, which is
what tells a first visit (the welcome copy, `site-copy.md` §6) from an empty
shelf (the "Pin the patterns…" line).

| Route              | Does                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/home` | `{ practising: HomeCard[], recent: PracticeVisitView[], savedCount }`. A card is `{ pinId, target, level, bpm, lastOpenedAt, thumbnail }`, in shelf order. |

Data layer: `lib/app/breaks/saved/home.ts` (`readHome`, `thumbnailOf`). The
page calls `readHome` directly, as the Studio's pages call `listPins`.

- **Three queries side by side, none per card**: the Practising pins with
  each target's `doc`, `listHistory`, and a `Break` count. The pin query uses
  the shelves' visibility rule (`visibleTarget`), so an unshared pattern drops
  off Home as it drops off the shelf.
- **A card opens where you left it.** Your own pattern at its row's `level`
  and `bpm` (it autosaves them); anything else at its latest visit's, or — never
  opened — at its own tempo (and the full break, for a library entry).
- **The thumbnail is engraved on the server**: the first two bars of section A
  at the card's layer, `engrave(…, { scale: 0.55, perSystem: 2 })`, as an
  `Engraving` node tree — the shape `POST /api/v1/breaks/engrave` answers. A
  document that will not read gets `thumbnail: null` and the card stays; only
  an engraver that throws is logged (a warning). The `doc` itself is read for
  the thumbnail and is not in the response — `target` carries the same fields
  the shelves' does.
- **No links in the response** (D14). The web page builds them
  (`studioHref` in `components/app/home/home-view.tsx`): a saved pattern opens
  at `/studio/[id]`, a library entry at **`/studio?entry=<id>`** — the Studio
  page passes a valid id to `StudioProvider` as `openEntry`, which opens it
  once the console is ready through the same `openTarget` a shelf row uses, at
  the layer and tempo of its latest visit — or, never visited, at
  `FULL_LAYER` (5) and the entry's own tempo, which is what the card says; not
  the layer the Studio last had. An id the catalogue does not hold
  says "That pattern is no longer there" over a working Studio. The first-run
  welcome's _Browse the famous grooves_ opens the Studio on the Patterns
  drawer's Libraries tab (`/studio?drawer=patterns&tab=libraries`; see
  [`shell.md`](./shell.md) § Opening on a drawer).
- The thumbnail renders through `components/app/breaks/svg-nodes.tsx`
  (`renderSvgNode`) — the stave's own node renderer, moved out of `stave.tsx`
  so a server component can use it. `EngravedThumbnail` maps the engraver's
  `--ink` / `--faint` / `--f-*` onto the consumer surface's tokens, since those
  are only defined inside the Studio's `.bb` wrapper.

Tests: `tests/integration/api/v1/home/`,
`tests/unit/app/(protected)/dashboard/page.test.tsx`, and the `?entry=` open
in `tests/unit/components/app/studio/practice-history.test.tsx` and
`tests/unit/app/(studio)/studio/page.test.tsx`.

## The domain endpoints

Every domain operation is an endpoint as well as a function. The web Studio
keeps running them in the browser — a regenerate should not wait on the network
— but the web app is the first client and not the only one (D14), and a native
app has nothing but `/api/v1`. **One implementation, many callers.**

All six are `POST`, signed-in, stateless (nothing is written), and under the
section cap. All are `decidedBy: 'nothing'` because there is no row and
therefore no subject to scope to.

| Route                          | Body                                                                                       | Answers                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/breaks/generate` | `styleKey`, `styleVersion?`, `meter`, `bars`, `density`, `ghosts`, `bpm`, `song?`, `seed?` | `{ seed, styleVersionId, A, B, C?…, arrangement?, critique, playability, tries, rejected }` — a song in sections adds its sections past B and its arrangement; the critique is A's |
| `POST /api/v1/breaks/doctor`   | `styleKey`, `styleVersion?`, `doc`, `move`, `entropy?`                                     | `{ doc, critique, playability }`                                                                                                                                                   |
| `POST /api/v1/breaks/critique` | `doc`, `bpm`                                                                               | `{ critique, playability }`                                                                                                                                                        |
| `POST /api/v1/breaks/engrave`  | `doc`, `layer`, `scale`, `perSystem`, `guides`, `sticking`                                 | the `Engraving` — nodes, playhead map, dimensions                                                                                                                                  |
| `POST /api/v1/breaks/midi`     | `doc` (a whole `SharePayload`), `feel`, `hats`, `bars`, `humanise?`                        | `audio/midi` bytes                                                                                                                                                                 |
| `POST /api/v1/breaks/import`   | `{ kind: 'midi', data, fileName? }` or `{ kind: 'text', text }`                            | `{ source, doc, notes }`; 422 `IMPORT_UNREADABLE` with a sentence                                                                                                                  |

Four things worth knowing:

- **`generate` with a seed runs the generator once; without one it runs the
  rejection sampler.** Handing `generateGood` a seed would give a different
  pattern on every call, which is the opposite of what a seed is for. The
  response always reports the seed of the pattern it returned.
- **`critique` takes no style.** The critic reads the snapshot the pattern
  carries, so a break scores the same for the person who made it and for anyone
  they send it to. `doctor` _does_ take one, because a move writes new notes.
- **`engrave` returns the node tree, not an SVG string.** A caller that wants a
  file serialises it in three lines; a caller drawing natively reads the same
  structure. A string would make the second one parse XML to find the notes.
- **`midi` answers with bytes, not the JSON envelope** — the one domain endpoint
  that does. Refusals still use the envelope.

Tests: `tests/unit/app/api/v1/breaks/domain-operations.route.test.ts`. Every one
asserts the route's output is **byte-identical to calling the function
directly** — that is the claim worth making, and a test that only checked for a
200 would pass on the day the server and the browser diverge. The MIDI
comparison is made at full hi-hat dynamics: the variation that used to be a
`Math.random()` wobble in `hatShape` is Humanise's now, seeded from the notes
and the take, so a second case holds that the same take is the same file and
another take is not.

## The text notation (`text.ts`)

How BeatBuddy sees a pattern and writes one. One line per lane per bar, after a
header line; the count row is for reading and is never parsed.

```
A · funk · 4/4 · 94 bpm · swing 8
bar 1   count  1e+a2e+a3e+a4e+a
        hat    XxxxXxoxXxxxXxox
        snare  ....S..g.g.gS..g
        kick   X.X.......X..X..
```

| Lane    | Label                   | Characters (`.` is a rest)                                                                        |
| ------- | ----------------------- | ------------------------------------------------------------------------------------------------- |
| `k`     | `kick`                  | `X` hit · `A` accent                                                                              |
| `s`     | `snare`                 | `g` ghost · `s` hit · `S` accent · `c` cross-stick · `r` rimshot · `f` flam · `d` drag · `z` buzz |
| `h`     | `hat`                   | `x` closed · `X` accent · `o` open · `h` half-open                                                |
| `r`     | `ride`                  | `r` ride · `b` bell                                                                               |
| `c`     | `crash`                 | `C` crash · `2` crash 2 · `N` china · `S` splash                                                  |
| `t1–t3` | `tom1`, `tom2`, `floor` | `X` hit · `A` accent · `F` flam                                                                   |
| `hf`    | `foot`                  | `f` chick                                                                                         |
| `p1–p2` | `perc1`, `perc2`        | `X` hit · `A` accent                                                                              |

`toText(pattern, { section?, bpm?, swing? })` writes the pattern's roster plus
any lane that has notes anyway. `fromText(text, meter)` reads it back:

- Lines before the first `bar N` are the header and are ignored. Inside a bar,
  each line is a label and a row. A lane a bar leaves out is empty in that bar.
- Spaces and `|` inside a row are layout, `-` is a rest, and the lane key or a
  common alias (`hihat`, `bass`, `floortom`) works as a label.
- Bars keep the numbers they were written with: replacing bar 3 means writing
  `bar 3` and nothing else.
- It is **strict where `parseBar` is lenient**. `parseBar` reads hand-written
  seed data and skips what it does not know. `fromText` reads what a model
  wrote, so it refuses a character the lane lacks, a row of the wrong length for
  the meter, an unknown lane and a repeated bar, naming the bar, lane and step
  the way a drummer counts it ("the 'e' of 2").

A two-digit beat (10–15, in 12/8 and 15/8 only) shows its last digit in the
count row, so the row stays one character a step.

**Tuplets (12-d; written since 13-c)** go under their bar: a head line with the
note count and the steps it covers, counted from 1, then a `›` line for each
lane it plays, one character a note.

```
bar 1   kick   A...X...X...X...
        tuplet 5 in the time of 16 steps, steps 1–16 (beat 1 to the 'a' of 4)
        › snare Sssss
```

`fromText` reads that line, or the short `tuplet 5 over steps 1-16`, into the
bar's `tuplets`. It refuses a `›` line with no tuplet over it, a lane with the
wrong number of notes, a span the grid already holds (`4 over steps 1-16`), one
outside the bar, one lane in two spans on the same steps, and a grid note on a
lane's steps under its own tuplet, since the span plays them. `write_bars`
writes a bar's tuplets with it, in place of the ones the bar had.

## `tidy()` — "tidy up notes"

Six rules, run in this order, each change reported as a sentence: notes in a
lane the kit does not carry; a hi-hat and ride together (the quieter goes, or on
a tie the one that is not `voice`); more than two hand notes on one step (the
quietest go, time-keeping cymbals before drums; percussion counts only when it
is on the kit — see `handLanes`); a ghost directly beside a snare
accent; a hi-hat foot chick under an open hat; a pin with no note under it.
Quantising is left to the importers, since the grid is already sixteenths.
Tidy never adds a note, and tidying a tidy pattern changes nothing. Anything a
drummer might disagree with is a doctor move.

The fifth rule is this implementation's reading of the plan's "closed hats
under an open hat that has not been closed" (§6): the foot closing the hat on
the same step the stick plays it open.

## Importing (`POST /api/v1/breaks/import`)

Three sources, all deterministic, and **no URL is ever fetched**:

| Source                                   | Read by               | What bends                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A BeatBreaker code, or a link with `#b=` | `decodeBreak`         | Nothing: it is the wire format.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| A MIDI file (base64, ≤128 KB)            | `readMidi`            | Quantised to sixteenths. Velocities are read against the levels the speakers play (`valueForVelocity`). A soft note just ahead of a louder one on the same drum is its grace (a flam, or two for a drag); two or more soft snare notes close behind a louder one are a buzz. 40 is a rimshot, 57, 52 and 55 crash 2, china and splash, and 46 under the open band a half-open hat. Notes with no lane are dropped. Drums come from channel 10, or from every channel if 10 is empty. |
| A Groove Scribe link (two hosts)         | `readGrooveScribeUrl` | An eighth-note grid is spread out and a 32nd grid thinned. Its flams, drags and buzzes read as BeatBreaker's own, toms 3 and 4 share the floor tom, and a cowbell takes a percussion slot. Triplets are refused.                                                                                                                                                                                                                                                                     |

Whatever bent is reported in `notes`, one sentence each, so neither the user
nor BeatBuddy is told an import was exact when it was not. An import has no
style snapshot, so it plays straight. It is filed under `rock` so the doctor
has a style to start from. Up to sixteen bars are kept (A, then B); a longer
source is trimmed with a note. A code older than v4 is decoded with the
catalogue lookup, as `doctor` does.

A body over `MAX_IMPORT_BODY_BYTES` is a 413 from its `Content-Length`, before
it is read. Imports are capped at 30 a minute per person (`importLimiter` in
`lib/app/breaks/import-limit.ts`, Phase 8), under the `/api/v1` section cap,
because reading a MIDI file costs CPU.

**A MIDI file BeatBreaker wrote reads back exactly**, hat accents included, at
any setting of the hats slider, because the reader classifies each velocity
against the same levels the writer played it at (see _One performance_). The
round-trip test runs at dynamics 0, 100 and 150.

Any other web address is a 422 saying what can be read. A body whose
`Content-Length` is over the cap is a 413 before it is read.

## One performance — speakers, live MIDI and the MIDI file

**Everything that plays a pattern voices it through `performStep`
(`perform.ts`).** For each step it returns the notes to play: the GM note, a 0–1
velocity and an offset from the grid (swing plus the style's feel). Each output
uses the result directly:

| Output                       | What it does with a voice                                                      |
| ---------------------------- | ------------------------------------------------------------------------------ |
| Speakers (`transport.ts`)    | plays the engine voice for its lane at `velocity × fader`, at `grid + offset`  |
| Live MIDI (`midi-out.ts`)    | sends `note` at `midiVelocity(velocity)`, at the same moment, before the mixer |
| MIDI file (`midi.ts`)        | writes `note` at `midiVelocity(velocity)`, at `(step + offset) × 120` ticks    |
| MIDI import (`midi-read.ts`) | reads a velocity back to the nearest written value (`valueForVelocity`)        |

The speakers are the reference: `LEVELS` is what the kit was tuned to, and MIDI
is that × 127. **The mixer is the one deliberate difference.** Faders and mutes
act on the speakers only, because a muted lane is one you are playing yourself
and the port exists to hand it to a module (D23). Solo is the same: with any
lane soloed, only soloed lanes sound on the speakers, and mute still wins
(`laneGain` in `transport.ts`, task 5.12). Only a solo on a lane the pattern
plays counts (`soloInPlay`), so one left on a lane the next pattern has not
got cannot silence the kit; the mixer lists every lane A or B plays
(`mixLanes`). The port hears every lane, and so does the 3D drummer: it plays
the whole pattern whatever is muted or soloed (`onStep` hands it every voice).

**The hi-hat and ride bands.** The hats slider shapes both cymbals the same way
(`hatShape`): the stick on the beat is loud, and the "e" and "a" are quieter. That
makes an accent on the "a" quieter than a plain hat on the beat, which is right
for the ear and wrong for velocity, the only way MIDI says "accent". So a plain
hat or ride is held at or below 0.9 (MIDI 114), and a written accent or ride
bell at or above 0.95 (121). A plain hat on the beat peaks under the ceiling,
so the band lifts accents and never flattens the groove.

**Adding a subtlety.** Put it in `performStep`. It then reaches the speakers,
the port, the file and the reader together. Two guards in
`tests/unit/lib/app/breaks/audio/performance-consistency.test.ts` hold this:

- It plays a pattern with every lane and value through the real `Transport`,
  with swing, feel and dynamics on. The speaker calls, the port's sends and
  `buildMidi`'s file must then agree note for note.
- It fails if `hatShape`, `feelOffset` or `isSwung` is called anywhere under
  `lib/app`, `components/app` or `app` except `feel.ts` and `perform.ts`, or if
  a MIDI velocity is converted anywhere but `midiVelocity`.

It is declared in `appAlwaysRunTests`, so scoped runs never skip it.

## Opening a shared link signed out

`/breaks` is **not** in `lib/app/protected-routes.ts`. The page gates itself
because the break is in the URL fragment, which an edge redirect cannot forward
and the login form drops. Signed out, the page renders `SignInToOpen`, which
stashes the fragment (`pending-link.ts`, localStorage, one-hour expiry) and
sends the visitor to `/login?callbackUrl=/breaks`. After sign-in, the console
puts the fragment back in the URL before reading it. Phase 1's `/breaks` →
`/studio` redirect has to keep this working. For a saved pattern, Phase 6's
`/p/[slug]` is the link to send; the `#b=` link stays for a pattern nobody
saved.

## Tests

`tests/unit/lib/app/breaks/` sweeps every style × meter (444 combinations) for
bar length, legal values, determinism, a findable backbeat, and NaN-free
engraving with one playhead anchor per step. It also covers share-code
round-trips in every style (pins included) and what the schema refuses, the
library, every doctor move, the MIDI file at byte level, and the RNG's pinned
sequence. `tests/unit/lib/app/breaks/audio/transport.test.ts` drives the clock
against a fake engine for the metronome in all 12 meters and for MIDI out.
`tests/unit/components/app/breaks/use-break-console.test.ts` drives the state
hook's actions one at a time, with the engine, sample sources and MIDI port
faked, and `sign-in-to-open.test.tsx` beside it covers the signed-out face of
the route. There is no whole-console mount test: the console moved into the
Studio shell, and `tests/unit/components/app/studio/` is where its surfaces are
exercised now.
