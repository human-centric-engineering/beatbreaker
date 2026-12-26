'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  type CircleBeat,
  CircleCanvas,
  type CircleCanvasHandle,
} from '@/components/app/studio/circle/circle-canvas';
import { CircleKey } from '@/components/app/studio/circle/circle-key';
import { type HeardBar, useBarClock } from '@/components/app/studio/circle/use-bar-clock';
import { useGrooveCircle } from '@/components/app/studio/circle/use-groove-circle';
import { usePolyCircle } from '@/components/app/studio/circle/use-poly-circle';
import { useChartSections } from '@/components/app/studio/drummer/drummer-chart';
import { PlayerBar } from '@/components/app/studio/player/player-bar';
import { PlayerPortal } from '@/components/app/studio/player/player-pop';
import { PLAYER_WIDE, useMedia } from '@/components/app/studio/player/use-media';
import { ViewPick } from '@/components/app/studio/player/view-pick';
import { useStudio } from '@/components/app/studio/studio-provider';
import type { HearsNote } from '@/lib/app/breaks/audio/transport';
import { CIRCLE_BARS, DRUMMER_HAND, type StageView } from '@/lib/app/breaks/browser-keys';
import { turnHits } from '@/lib/app/breaks/circle/hits';
import { restingPlace } from '@/lib/app/breaks/circle/place';
import { polyTurnSteps, turnWords } from '@/lib/app/breaks/circle/poly';
import { patSteps } from '@/lib/app/breaks/pattern';
import type { SectionLetter } from '@/lib/app/breaks/sections';
import type { Pattern } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';

const STILL = '(prefers-reduced-motion: reduce)';

/** A section not there to measure. */
const ONE_BAR = { bar: 16, turn: 16, all: 16 };

/**
 * A place in a section, which says which turn is on show: kept as a step, not
 * as a turn's number, since how long a turn is can change under it.
 */
interface Spot {
  letter: SectionLetter;
  step: number;
}

/**
 * The bar as a circle (Phase 17): its hits as dots round the rim, a playhead
 * going round with the music, and tick boxes for what is on it, which are the
 * key to the colours too. A polyrhythm is two shapes instead, and once round
 * is its own cycle (17-b).
 *
 * What is on it is what you hear, at the layer you are on, where swing and
 * feel put it. Stopped, the arrows beside the bar's number go through the
 * section's bars; playing, it is the bar sounding.
 */
export function CircleView({ onView }: { onView: (view: StageView) => void }) {
  const c = useStudio();
  const [hand] = useStoredSetting(DRUMMER_HAND);
  const [barsRound] = useStoredSetting(CIRCLE_BARS);
  const wide = useMedia(PLAYER_WIDE);
  /* Reduced motion (D93): the playhead steps, nothing flashes and nothing
     bounces, whatever was chosen. */
  const still = useMedia(STILL);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  /* How many steps go once round, a section: a bar, or a polyrhythm's cycle.
     Of the whole pattern, so a layer that plays one rhythm alone still goes
     round in the same time. */
  const lengths = useMemo(() => {
    const out: Partial<Record<SectionLetter, { bar: number; turn: number; all: number }>> = {};
    for (const l of c.letters) {
      const p: Pattern | null | undefined = c.patterns?.[l];
      if (!p) continue;
      const bar = patSteps(p);
      const turn = p.poly ? polyTurnSteps(p, p.poly) : bar * barsRound;
      out[l] = { bar, turn, all: bar * p.bars.length };
    }
    return out;
  }, [c.patterns, c.letters, barsRound]);
  /* The steps of turn `n` of a section: fewer in the last, where the section
     is not a whole number of cycles, since that is all of it that is played. */
  const turnOf = (l: SectionLetter, n: number) => {
    const { turn, all } = lengths[l] ?? ONE_BAR;
    return { from: n * turn, steps: Math.max(1, Math.min(turn, all - n * turn)) };
  };
  /** `at` of the way through a bar of a section, as the turn it is in, where that starts, and how far round it. */
  const roundAt = (l: SectionLetter, barIdx: number, at: number) => {
    const { bar, turn } = lengths[l] ?? ONE_BAR;
    const step = (barIdx + at) * bar;
    const n = Math.floor(step / turn + 1e-9);
    const { from, steps } = turnOf(l, n);
    return { letter: l, turn: n, step: from, at: Math.max(0, (step - from) / steps) };
  };

  /* The turn on show: the one sounding; else the one looked at with the
     arrows; else where Play will start. */
  const [heard, setHeard] = useState<Spot | null>(null);
  const [looked, setLooked] = useState<Spot | null>(null);
  const first = useChartSections().letter;
  const place = restingPlace({
    arrangement: c.arrangement,
    plays: (l) => (c.viewMode === 'both' || c.viewMode === l) && !!c.view[l],
    first,
    paused: c.pausedAt,
    cue: c.cue,
    loop: c.barLoop,
  });
  const restBar = lengths[place.letter]?.bar ?? ONE_BAR.bar;
  const restAt = roundAt(place.letter, place.barIdx, place.step / restBar).at;
  const rest: Spot = { letter: place.letter, step: place.barIdx * restBar + place.step };
  /* Play forgets the pause and the cue it starts from before the first step
     is heard, a whole bar before with a count-in: hold the place till then. */
  const [from, setFrom] = useState<Spot>(rest);
  if (!c.playing) {
    if (from.letter !== rest.letter || from.step !== rest.step) setFrom(rest);
    if (heard) setHeard(null);
  }
  const lookedHere = looked && looked.letter === rest.letter ? looked : null;
  const wanted = c.playing ? (heard ?? from) : (lookedHere ?? rest);
  const letter = c.view[wanted.letter] ? wanted.letter : 'A';
  const pat: Pattern | null = c.view[letter] ?? null;
  const { bar, turn: whole, all } = lengths[letter] ?? ONE_BAR;
  const turns = Math.max(1, Math.ceil(all / whole));
  // a bar taken away under the playhead: the last there is
  const turn = Math.min(Math.floor(wanted.step / whole), turns - 1);
  const { from: start, steps } = turnOf(letter, turn);

  const hits = useMemo(
    () => (pat ? turnHits(pat, { from: start, steps }, { swing: c.swing, feel: c.feel }) : []),
    [pat, start, steps, c.swing, c.feel]
  );
  const groove = useGrooveCircle(pat, hits, Math.max(1, Math.round(steps / bar)), still);
  const poly = usePolyCircle(pat, hits, { from: start, steps }, still);
  const face = poly.face ?? groove.face;
  const { figures } = face;

  /* Hear only these (17-c): what is ticked is what the speakers play, for as
     long as the box is ticked and the view is open, and no longer: a drum left
     silent by a view you have left would be a fault to go looking for. */
  const [only, setOnly] = useState(false);
  /* By the boxes of the kind of pattern playing, not of the one on show: a
     section's first notes are scheduled while the one before is still up. */
  const grooveHears = groove.hears;
  const polyHears = poly.hears;
  const hears = useCallback<HearsNote>(
    (note) => (note.pat.poly ? polyHears(note) : grooveHears(note)),
    [polyHears, grooveHears]
  );
  const { setHears } = c;
  useEffect(() => {
    if (!only) return;
    setHears(hears);
    return () => setHears(null);
  }, [only, hears, setHears]);

  const canvas = useRef<CircleCanvasHandle>(null);
  const beat = useRef<CircleBeat | null>(null);
  useBarClock(c, (now: HeardBar | null) => {
    if (looked) setLooked(null);
    const round = now && roundAt(now.letter, now.barIdx, still ? now.stepAt : now.at);
    beat.current = now &&
      round && { at: round.at, seconds: (now.seconds * steps) / Math.max(1, bar) };
    if (round && (heard?.letter !== round.letter || heard.step !== round.step))
      setHeard({ letter: round.letter, step: round.step });
    // a turn not on show yet is painted on its own drawing, below, not on this one
    if (!round || (round.letter === letter && round.turn === turn))
      canvas.current?.paint(beat.current, !still);
  });
  /* A new drawing starts with nothing moved: put the playhead back on it, or,
     stopped, at the place Play goes on from. */
  const heldAt = pat && !lookedHere ? restAt : 0;
  useLayoutEffect(() => {
    if (c.playing) canvas.current?.paint(beat.current, !still);
    else {
      beat.current = null;
      canvas.current?.paint({ at: heldAt, seconds: 1 });
    }
  }, [figures, c.playing, heldAt, still]);

  const look = (by: 1 | -1) =>
    setLooked({ letter, step: whole * Math.min(turns - 1, Math.max(0, turn + by)) });
  const nth = `${turn + 1} of ${turns}`;
  const study = pat?.poly;
  /* The bars on show, by number: two to a turn is `1–2`. */
  const firstBar = Math.floor(start / bar) + 1;
  const lastBar = Math.max(firstBar, Math.ceil((start + steps) / bar));
  const barsHere = lastBar > firstBar ? `${firstBar}–${lastBar}` : `${firstBar}`;
  const barWord = lastBar > firstBar ? 'bars' : 'bar';
  const barsInAll = Math.max(1, Math.round(all / bar));
  const name = study
    ? `${study.ratio}${turns > 1 ? `, time round ${nth}` : ''}`
    : `${barWord} ${barsHere} of ${barsInAll}`;
  const unit = study ? 'time round' : whole > bar ? 'bars' : 'bar';
  const stepper = (by: 1 | -1) => (
    <button
      type="button"
      className="player-btn"
      aria-label={`${by < 0 ? 'Previous' : 'Next'} ${unit}`}
      title={
        c.playing
          ? 'Pause to look through the section'
          : `The ${unit} ${by < 0 ? 'before' : 'after'}`
      }
      disabled={c.playing || (by < 0 ? turn === 0 : turn >= turns - 1)}
      onClick={() => look(by)}
    >
      {by < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
    </button>
  );
  const steppers =
    turns > 1 ? (
      <span className="circle-steppers">
        {stepper(-1)}
        {stepper(1)}
      </span>
    ) : null;

  const keys = (
    <div className="circle-keys">
      {face.keys}
      <CircleKey
        label="Hear only these"
        title="Silence what is not ticked, while the circle is open"
        checked={only}
        onChange={setOnly}
      />
    </div>
  );
  return (
    <div ref={setRoot} className="bb player circle">
      <PlayerPortal.Provider value={root}>
        <div className="circle-body">
          <div className="circle-side">
            <div className="circle-caption">
              <span className="circle-section">Section {letter}</span>
              <div className="circle-bar">
                {pat?.poly ? (
                  <b>{pat.poly.ratio}</b>
                ) : (
                  <b>
                    {barWord} {barsHere} <i>of {barsInAll}</i>
                  </b>
                )}
                {steppers}
              </div>
              {pat?.poly ? (
                <p className="circle-once">
                  Once round is {turnWords(pat, steps)}
                  {turns > 1 ? ` · ${nth}` : null}
                </p>
              ) : null}
            </div>
            {wide ? keys : null}
          </div>
          <CircleCanvas
            ref={canvas}
            figures={figures}
            join={face.join}
            lefty={hand === 'left'}
            label={`Section ${letter}, ${name}, round a circle: ${face.says || 'nothing shown'}`}
          />
          <div className="circle-looks">{face.looks}</div>
          {wide ? null : keys}
        </div>
        {/* a phone has its transport in the footer, and Show over the stage */}
        {wide ? (
          <PlayerBar variant="overlay" view={<ViewPick value="circle" onChange={onView} />} />
        ) : null}
      </PlayerPortal.Provider>
    </div>
  );
}
