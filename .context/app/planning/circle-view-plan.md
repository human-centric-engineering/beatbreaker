# BeatBreaker — the circle view

Design notes for
[Phase 17](./app-plan.md#phase-17--the-circle-view--m). Written 2026-12-26
against `main` at `787191d7`. The plan's task table is in `app-plan.md`; this
document is the why and the how.

**The ask (owner, 2026-12-26):** a third way to see a pattern, beside the
chart and the 3D drummer. The bar is a circle, the hits are dots on it, and a
playhead goes round.

- One circle with every hit on it, and tick boxes for the hands, the feet and
  the drums.
- The option of several circles, one a limb, as in the owner's Bossa Nova
  picture.
- Polyrhythms drawn as polyrhythms are: shapes inside each other, side by
  side, a star, bars, a flower.
- Bouncing balls.

The mock-ups the owner answered are at
<https://claude.ai/artifact/L586dxA1spBaZjdt2Bhq8Q> (private to the owner).
They are pictures of the idea, not a specification: where this document and
they differ, this document wins.

## 1. What is there to build on

| Need                     | What the app has                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which view shows         | `STAGE_VIEW` (`browser-keys.ts`), `chart` or `drummer`, read by `Stage`                                                                                                               |
| Where each hit falls     | `performStep` (`perform.ts`): every note's offset, with swing, feel and tuplets worked out. The speakers, the MIDI port and the MIDI file already share it                            |
| Which limb plays it      | `assignBar` (`drummer/sticking.ts`), with `handsOf` for sticking somebody wrote. The 3D drummer plays from the same two                                                               |
| Where the music is       | `subscribeSteps`, `audioNow`, `audioLatency`: the drummer's clock. `c.position` moves a step at a time, which is right for a chart's box and too coarse for a dot gliding round a rim |
| The controls             | `PlayerBar variant="overlay"`: section, difficulty, chapters, transport, tempo, loop, mixer, kit                                                                                      |
| A polyrhythm's two parts | `Pattern.poly`: the `pulse` lanes and the `cross` lanes                                                                                                                               |

Nothing new is stored on a pattern, so there is no migration, no wire change
and no new API. The view is a drawing of what the Studio already holds.

## 2. How it works

**The hits are the notes you hear.** `turnHits` asks `performStep` for each
step of the bar at the Studio's swing and feel, and places each voice at
`(step + offset) / steps` of the way round. So a swung hat sits late on the
rim, a tuplet's notes are even, and the circle cannot disagree with the
speakers. Humanise is left out: it changes every pass, and a dot that
wandered would say nothing. Grace notes, a buzz's repeats and tape echoes are
not dots of their own.

**The limbs are the drummer's.** A bar's hands are read after the bar before
it in its section. The left-handed kit (`bb.drummerHand`) swaps the names.

**A turn is a bar.** The circle is drawn once a bar by React. The playhead,
the balls and the flashes are moved in one `requestAnimationFrame` loop on
the SVG's own attributes, as the chart's playhead is, so sixty frames a
second render nothing. The bar on show changes on the step that starts it, as
heard (`audioLatency`), so the dots change when the playhead passes the top.

**Sizes, not places, tell apart hits that land together.** On one circle a
kick, a snare and a hat on beat 1 share a spot. The kick is the largest disc,
the snare smaller, the hat smallest, drawn in that order, so all three show.
Colours are the lanes' own (`LANE_DEFS`), as on the chart and the grid.

**A dot also says how hard its drum is struck** (added after 17-e). A groove's
ghost is a small ring and an accent a larger disc; on the one shared rim, a
drum whose edge an accent would cover is drawn larger for that moment (`stacked`),
so every drum struck shows. A ghost struck with a full hit of the same rhythm is
drawn as the full hit. In a
polyrhythm size already says which hits are the pulses, so a ghost there keeps
its size and is only hollow (under Bars, an outlined block), and an accent is a
quarter larger. Bars and Flower do not show accents, and Flower does not show
ghosts apart: every hit there is in the one place, at the top.

**A polyrhythm's turn is its cycle** (17-b), from one shared 1 to the next:
two beats for a 3:2 in sextuplets, three bars for threes of sixteenths over
four. A polymeter whose cycle is not whole bars goes round when both come back
to the 1 together, and is drawn by its downbeats against the bars': a 3/4 over
4/4 is a square and a triangle. The corners are the pulses, not every note; a
bell or a clave is drawn by its strokes. The length comes from the whole
pattern, so the layers bring in one shape at a time without changing it.

## 3. The view

| Control                | Choices                                             | Lands in |
| ---------------------- | --------------------------------------------------- | -------- |
| View                   | Chart, Drummer, Circle                              | 17-a     |
| Layout                 | One circle, By limb                                 | 17-a     |
|                        | Rings, By drum                                      | 17-c     |
| Playhead               | Sweep (a hand and a dot), Bounce (a ball a drum)    | 17-a     |
|                        | Shape (a ball along the straight lines)             | 17-c     |
| Join the hits          | on or off                                           | 17-a     |
| Drums; Hands and feet  | a tick box each, with the bar's count; also the key | 17-a     |
| Hear only these        | silences what is unticked                           | 17-c     |
| Once round is          | 1 bar, 2 bars                                       | 17-c     |
| Drawn as (polyrhythms) | Shapes, Star                                        | 17-b     |
|                        | Side by side, Balls, Bars, Flower                   | 17-d     |

## 4. The PRs

| PR   | What                                                                                                                                                                                                                                                                                                                                                                                                     | Size |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 17-a | **The circle.** `lib/app/breaks/circle/` (`hits.ts`, `drawing.ts`), the third view and its switch, One circle and By limb, Sweep and Bounce, Join the hits, the tick boxes, and the phone. Tests, `controls.md`, `settings.md`, `shell.md`                                                                                                                                                               | L    |
| 17-b | **Polyrhythms.** Shapes and Star (balls bouncing in one circle; built as Balls, renamed in 17-d), drawn from `poly`'s two streams in two colours of their own. A polyrhythm opens in the circle view (D89): it keeps a view of its own, `bb.polyView`, starting at `circle`, so choosing the chart for a polyrhythm sticks, and grooves still open where you left grooves                                | M    |
| 17-c | **More for grooves.** Rings, By drum, the Shape playhead, two bars to a turn, and Hear only these. Built for hands and feet as well as drums: the scheduler asks the view of each note, and each bar's hands are worked out once                                                                                                                                                                         | M    |
| 17-d | **The other polyrhythm drawings.** Side by side, Balls (along two floors), Bars, Flower. The flower is two arms turning against each other, `n + m` petals, and is only true of two even streams, so it is offered only there                                                                                                                                                                            | M    |
| 17-e | **Shapes in the lists.** A small still circle beside each pattern and polyrhythm in the drawers. The list endpoints must send what it draws, never a request a row; what that adds to the response is measured first. Measured: library entries add nothing, since their notes are in the page already; a saved row adds about 100 bytes, drawn from a document of about 1.7 KB that stays on the server | M    |

Each is useful alone, and the phase can stop after any of them.

## 5. Decisions

| #   | Question                                         | Decision                                                                                                                                                                                                                       |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D88 | Which layout opens first?                        | **One circle** (owner, 2026-12-26). After that, the one you last chose.                                                                                                                                                        |
| D89 | Do polyrhythms open in the circle view?          | **Yes** (owner, 2026-12-26). In 17-b, when there are shapes to show.                                                                                                                                                           |
| D90 | Where does the third view go?                    | A **View** switch, Chart / Drummer / Circle, replaces the two one-way buttons. It is last in the bar under the chart and over the circle, and over the picture for the drummer, whose bar is full. A phone's Show gains Circle |
| D91 | What does a percussionist's part do?             | A shaker, congas or claves no limb plays starts **unticked**: it is on the list, and one tap from the circle. By limb never shows it, since no limb plays it.                                                                  |
| D92 | Is the drummer kept in the corner of the circle? | **No.** The circle needs the room, and two moving pictures compete. The drummer is seated again on coming back.                                                                                                                |
| D93 | Reduced motion?                                  | The playhead steps from step to step rather than gliding, and nothing flashes. Balls do not bounce: Sweep is drawn whatever is chosen.                                                                                         |
| D94 | Do the tick boxes stay?                          | For as long as the view is open. They are not saved: a kick hidden last week, on a break opened today, would read as a break with no kick.                                                                                     |

D90 to D94 are Claude's calls, for the owner to change.

## 6. Risks

- **A long song redraws a circle a bar.** Each is a few dozen shapes; the
  frame loop touches only the shapes that move.
- **Bar 1's hands can differ from the 3D drummer's.** The drummer reads the
  bar the arrangement played before; the circle reads the section alone, so
  that a section looks the same each time round.
- **A tempo change inside a bar** makes the playhead speed up or slow down,
  not the dots move: the circle is measured in steps, as the chart is.
- **Colour is not the only key.** Size, the tick boxes' names and By limb's
  labels carry it too.

## 7. Not in this phase

- Editing by tapping the circle.
- Three streams at once: `Poly` holds two.
- The circle on public pattern pages.
