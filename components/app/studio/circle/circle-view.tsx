'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  type CircleBeat,
  CircleCanvas,
  type CircleCanvasHandle,
} from '@/components/app/studio/circle/circle-canvas';
import { type HeardBar, useBarClock } from '@/components/app/studio/circle/use-bar-clock';
import { useGrooveCircle } from '@/components/app/studio/circle/use-groove-circle';
import { usePolyCircle } from '@/components/app/studio/circle/use-poly-circle';
import { useChartSections } from '@/components/app/studio/drummer/drummer-chart';
import { PlayerBar } from '@/components/app/studio/player/player-bar';
import { PlayerPortal } from '@/components/app/studio/player/player-pop';
import { PLAYER_WIDE, useMedia } from '@/components/app/studio/player/use-media';
import { ViewPick } from '@/components/app/studio/player/view-pick';
import { useStudio } from '@/components/app/studio/studio-provider';
import { DRUMMER_HAND, type StageView } from '@/lib/app/breaks/browser-keys';
import { turnHits } from '@/lib/app/breaks/circle/hits';
import { restingPlace } from '@/lib/app/breaks/circle/place';
import { polyTurnSteps, turnWords } from '@/lib/app/breaks/circle/poly';
import { patSteps } from '@/lib/app/breaks/pattern';
import type { SectionLetter } from '@/lib/app/breaks/sections';
import type { Pattern } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';

const STILL = '(prefers-reduced-motion: reduce)';

/** One time round the circle: the section, and which turn of it. */
interface Round {
  letter: SectionLetter;
  turn: number;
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
  const wide = useMedia(PLAYER_WIDE);
  /* Reduced motion (D93): the playhead steps, nothing flashes and nothing
     bounces, whatever was chosen. */
  const still = useMedia(STILL);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  /* How many steps go once round, a section: a bar, or a polyrhythm's cycle.
     Of the whole pattern, so a layer that plays one rhythm alone still goes
     round in the same time. */
  const lengths = useMemo(() => {
    const out: Partial<Record<SectionLetter, { bar: number; turn: number }>> = {};
    for (const l of c.letters) {
      const p: Pattern | null | undefined = c.patterns?.[l];
      if (!p) continue;
      out[l] = { bar: patSteps(p), turn: p.poly ? polyTurnSteps(p, p.poly) : patSteps(p) };
    }
    return out;
  }, [c.patterns, c.letters]);
  /** `at` of the way through a bar of a section, as a turn and how far round it. */
  const roundAt = (l: SectionLetter, barIdx: number, at: number) => {
    const { bar, turn } = lengths[l] ?? { bar: 16, turn: 16 };
    const step = (barIdx + at) * bar;
    const n = Math.floor(step / turn + 1e-9);
    return { letter: l, turn: n, at: Math.max(0, step / turn - n) };
  };

  /* The turn on show: the one sounding; else the one looked at with the
     arrows; else where Play will start. */
  const [heard, setHeard] = useState<Round | null>(null);
  const [looked, setLooked] = useState<Round | null>(null);
  const first = useChartSections().letter;
  const place = restingPlace({
    arrangement: c.arrangement,
    plays: (l) => (c.viewMode === 'both' || c.viewMode === l) && !!c.view[l],
    first,
    paused: c.pausedAt,
    cue: c.cue,
    loop: c.barLoop,
  });
  const rest = roundAt(place.letter, place.barIdx, place.step / (lengths[place.letter]?.bar ?? 16));
  /* Play forgets the pause and the cue it starts from before the first step
     is heard, a whole bar before with a count-in: hold the place till then. */
  const [from, setFrom] = useState<Round>(rest);
  if (!c.playing) {
    if (from.letter !== rest.letter || from.turn !== rest.turn) setFrom(rest);
    if (heard) setHeard(null);
  }
  const lookedHere = looked && looked.letter === rest.letter ? looked : null;
  const wanted = c.playing ? (heard ?? from) : (lookedHere ?? rest);
  const letter = c.view[wanted.letter] ? wanted.letter : 'A';
  const pat: Pattern | null = c.view[letter] ?? null;
  const { bar, turn: steps } = lengths[letter] ?? { bar: 16, turn: 16 };
  const turns = Math.max(1, Math.ceil(((pat?.bars.length ?? 1) * bar) / steps));
  // a bar taken away under the playhead: the last there is
  const turn = Math.min(wanted.turn, turns - 1);

  const hits = useMemo(
    () =>
      pat ? turnHits(pat, { from: turn * steps, steps }, { swing: c.swing, feel: c.feel }) : [],
    [pat, turn, steps, c.swing, c.feel]
  );
  const groove = useGrooveCircle(pat, hits, still);
  const poly = usePolyCircle(pat, hits, { from: turn * steps, steps }, still);
  const face = poly ?? groove;
  const { figures } = face;

  const canvas = useRef<CircleCanvasHandle>(null);
  const beat = useRef<CircleBeat | null>(null);
  useBarClock(c, (now: HeardBar | null) => {
    if (looked) setLooked(null);
    const round = now && roundAt(now.letter, now.barIdx, still ? now.stepAt : now.at);
    beat.current = now &&
      round && { at: round.at, seconds: (now.seconds * steps) / Math.max(1, bar) };
    if (round && (heard?.letter !== round.letter || heard.turn !== round.turn))
      setHeard({ letter: round.letter, turn: round.turn });
    // a turn not on show yet is painted on its own drawing, below, not on this one
    if (!round || (round.letter === letter && round.turn === turn))
      canvas.current?.paint(beat.current, !still);
  });
  /* A new drawing starts with nothing moved: put the playhead back on it, or,
     stopped, at the place Play goes on from. */
  const heldAt = pat && !lookedHere ? rest.at : 0;
  useLayoutEffect(() => {
    if (c.playing) canvas.current?.paint(beat.current, !still);
    else {
      beat.current = null;
      canvas.current?.paint({ at: heldAt, seconds: 1 });
    }
  }, [figures, c.playing, heldAt, still]);

  const look = (by: 1 | -1) =>
    setLooked({ letter, turn: Math.min(turns - 1, Math.max(0, turn + by)) });
  const name = pat?.poly ? pat.poly.ratio : `bar ${turn + 1} of ${turns}`;
  const steppers =
    // half a bar of a 3:2 is like the other half; bars are not alike
    turns > 1 && steps >= bar ? (
      <span className="circle-steppers">
        <button
          type="button"
          className="player-btn"
          aria-label="Previous bar"
          title={c.playing ? 'Pause to look through the bars' : 'The bar before'}
          disabled={c.playing || turn === 0}
          onClick={() => look(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          className="player-btn"
          aria-label="Next bar"
          title={c.playing ? 'Pause to look through the bars' : 'The bar after'}
          disabled={c.playing || turn >= turns - 1}
          onClick={() => look(1)}
        >
          <ChevronRight size={18} />
        </button>
      </span>
    ) : null;

  const keys = <div className="circle-keys">{face.keys}</div>;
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
                    Bar {turn + 1} <i>of {turns}</i>
                  </b>
                )}
                {steppers}
              </div>
              {pat?.poly ? (
                <p className="circle-once">Once round is {turnWords(pat, steps)}</p>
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
