'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  type CircleBeat,
  CircleCanvas,
  type CircleCanvasHandle,
} from '@/components/app/studio/circle/circle-canvas';
import { type HeardBar, useBarClock } from '@/components/app/studio/circle/use-bar-clock';
import { useChartSections } from '@/components/app/studio/drummer/drummer-chart';
import { PlayerBar } from '@/components/app/studio/player/player-bar';
import { PlayerPortal } from '@/components/app/studio/player/player-pop';
import { PLAYER_WIDE, useMedia } from '@/components/app/studio/player/use-media';
import { ViewPick } from '@/components/app/studio/player/view-pick';
import { Segmented } from '@/components/app/studio/segmented';
import { useStudio } from '@/components/app/studio/studio-provider';
import {
  CIRCLE_JOIN,
  CIRCLE_LAYOUT,
  CIRCLE_PLAYHEAD,
  DRUMMER_HAND,
  type StageView,
} from '@/lib/app/breaks/browser-keys';
import { drawCircle, limbName } from '@/lib/app/breaks/circle/drawing';
import { auxLanes, barHits, playedLanes } from '@/lib/app/breaks/circle/hits';
import { type Place, restingPlace } from '@/lib/app/breaks/circle/place';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { LANE_DEFS, laneName } from '@/lib/app/breaks/lanes';
import { meterOfPat, patSteps } from '@/lib/app/breaks/pattern';
import { patternsOf } from '@/lib/app/breaks/sections';
import type { LaneKey, Pattern } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';
import { cn } from '@/lib/utils';

const STILL = '(prefers-reduced-motion: reduce)';

/** In the order a drummer names them: the hands first, the leading one before the other. */
const LIMBS: Limb[] = ['lead', 'other', 'kickFoot', 'hatFoot'];

/**
 * The bar as a circle (Phase 17): its hits as dots round the rim, a playhead
 * going round with the music, and a tick box for each drum, hand and foot,
 * which is the key to the colours too.
 *
 * What is on it is what you hear, at the layer you are on, where swing and
 * feel put it. Stopped, the arrows beside the bar's number go through the
 * section's bars; playing, it is the bar sounding.
 */
export function CircleView({ onView }: { onView: (view: StageView) => void }) {
  const c = useStudio();
  const [layout, setLayout] = useStoredSetting(CIRCLE_LAYOUT);
  const [playhead, setPlayhead] = useStoredSetting(CIRCLE_PLAYHEAD);
  const [join, setJoin] = useStoredSetting(CIRCLE_JOIN);
  const [hand] = useStoredSetting(DRUMMER_HAND);
  const lefty = hand === 'left';
  const wide = useMedia(PLAYER_WIDE);
  /* Reduced motion (D93): the playhead steps, nothing flashes, and no ball
     bounces, whatever was chosen. */
  const still = useMedia(STILL);
  const moving = still ? 'sweep' : playhead;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  /* What is ticked, for as long as the view is open (D94). A lane not here is
     on, unless no limb plays it (D91). */
  const [lanesOn, setLanesOn] = useState<Partial<Record<LaneKey, boolean>>>({});
  const [limbsOff, setLimbsOff] = useState<Partial<Record<Limb, boolean>>>({});

  /* The bar on show: the one sounding; else the one looked at with the
     arrows; else where Play will start. */
  const [heard, setHeard] = useState<Place | null>(null);
  const [looked, setLooked] = useState<Place | null>(null);
  const first = useChartSections().letter;
  const rest = restingPlace({
    arrangement: c.arrangement,
    plays: (l) => (c.viewMode === 'both' || c.viewMode === l) && !!c.view[l],
    first,
    paused: c.pausedAt,
    cue: c.cue,
    loop: c.barLoop,
  });
  /* Play forgets the pause and the cue it starts from before the first step
     is heard, a whole bar before with a count-in: hold the place till then. */
  const [from, setFrom] = useState<Place>(rest);
  if (!c.playing) {
    if (from.letter !== rest.letter || from.barIdx !== rest.barIdx) setFrom(rest);
    if (heard) setHeard(null);
  }
  const lookedHere = looked && looked.letter === rest.letter ? looked : null;
  const wanted = c.playing ? (heard ?? from) : (lookedHere ?? rest);
  const letter = c.view[wanted.letter] ? wanted.letter : 'A';
  const pat: Pattern | null = c.view[letter] ?? null;
  const bars = pat?.bars.length ?? 1;
  // a bar taken away under the playhead: the last there is
  const barIdx = Math.min(wanted.barIdx, bars - 1);

  const played = useMemo(
    () => (pat ? barHits(pat, barIdx, { swing: c.swing, feel: c.feel }) : []),
    [pat, barIdx, c.swing, c.feel]
  );
  const aux = useMemo(() => (pat ? auxLanes(pat) : []), [pat]);
  // By limb has no circle for what no limb plays: it is not there to tick or to count
  const hits = useMemo(
    () => (layout === 'limbs' ? played.filter((h) => h.limb) : played),
    [played, layout]
  );
  const limbless = (lane: LaneKey) =>
    layout === 'limbs' &&
    (aux.includes(lane) ||
      (played.some((h) => h.lane === lane) && !hits.some((h) => h.lane === lane)));
  const meter = meterOfPat(pat);
  /* The whole break's lanes, at every layer, so the list does not jump about
     as the bar, the section or the layer changes. */
  const lanes = useMemo(() => playedLanes(patternsOf(c.patterns)), [c.patterns]);
  const laneOn = useCallback(
    (lane: LaneKey) => lanesOn[lane] ?? !aux.includes(lane),
    [lanesOn, aux]
  );
  const shown = useMemo(
    () => hits.filter((h) => laneOn(h.lane) && !(h.limb && limbsOff[h.limb])),
    [hits, laneOn, limbsOff]
  );
  const figures = useMemo(
    () => drawCircle(shown, meter, { layout, playhead: moving, lefty }),
    [shown, meter, layout, moving, lefty]
  );

  const canvas = useRef<CircleCanvasHandle>(null);
  const beat = useRef<CircleBeat | null>(null);
  useBarClock(c, (at: HeardBar | null) => {
    beat.current = at && { at: still ? at.stepAt : at.at, seconds: at.seconds };
    if (looked) setLooked(null);
    if (at && (heard?.letter !== at.letter || heard.barIdx !== at.barIdx))
      setHeard({ letter: at.letter, barIdx: at.barIdx });
    // a bar not on show yet is painted on its own drawing, below, not on this one
    if (!at || (at.letter === letter && at.barIdx === barIdx))
      canvas.current?.paint(beat.current, !still);
  });
  /* A new drawing starts with nothing moved: put the playhead back on it, or,
     stopped, at the place Play goes on from. */
  const heldAt = pat && !lookedHere ? rest.step / patSteps(pat) : 0;
  useLayoutEffect(() => {
    if (c.playing) canvas.current?.paint(beat.current, !still);
    else {
      beat.current = null;
      canvas.current?.paint({ at: heldAt, seconds: 1 });
    }
  }, [figures, c.playing, heldAt, still]);

  const look = (by: 1 | -1) =>
    setLooked({ letter, barIdx: Math.min(bars - 1, Math.max(0, barIdx + by)) });
  const count = (test: (h: (typeof hits)[number]) => boolean) => hits.filter(test).length;
  const label = `Section ${letter}, bar ${barIdx + 1} of ${bars}, round a circle: ${
    lanes
      .map((L) => [laneName(L, pat?.perc), shown.filter((h) => h.lane === L).length] as const)
      .filter(([, n]) => n > 0)
      .map(([name, n]) => `${name} ${n}`)
      .join(', ') || 'nothing shown'
  }`;

  const caption = (
    <div className="circle-caption">
      <span className="circle-section">Section {letter}</span>
      <div className="circle-bar">
        <b>
          Bar {barIdx + 1} <i>of {bars}</i>
        </b>
        {bars > 1 ? (
          <span className="circle-steppers">
            <button
              type="button"
              className="player-btn"
              aria-label="Previous bar"
              title={c.playing ? 'Pause to look through the bars' : 'The bar before'}
              disabled={c.playing || barIdx === 0}
              onClick={() => look(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="player-btn"
              aria-label="Next bar"
              title={c.playing ? 'Pause to look through the bars' : 'The bar after'}
              disabled={c.playing || barIdx >= bars - 1}
              onClick={() => look(1)}
            >
              <ChevronRight size={18} />
            </button>
          </span>
        ) : null}
      </div>
    </div>
  );

  const keys = (
    <div className="circle-keys">
      <fieldset>
        <legend>Drums</legend>
        {lanes.map((lane) => (
          <label
            key={lane}
            className={cn('circle-key', (!laneOn(lane) || limbless(lane)) && 'off')}
            title={
              limbless(lane) ? 'No hand or foot plays this one: One circle shows it' : undefined
            }
          >
            <input
              type="checkbox"
              checked={laneOn(lane) && !limbless(lane)}
              disabled={limbless(lane)}
              onChange={(e) => setLanesOn({ ...lanesOn, [lane]: e.target.checked })}
              style={{ accentColor: LANE_DEFS[lane].color }}
            />
            <i style={{ background: LANE_DEFS[lane].color }} aria-hidden="true" />
            <span>{laneName(lane, pat?.perc)}</span>
            <small aria-hidden="true">{count((h) => h.lane === lane)}</small>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Hands and feet</legend>
        {LIMBS.map((limb) => (
          <label key={limb} className={cn('circle-key', limbsOff[limb] && 'off')}>
            <input
              type="checkbox"
              checked={!limbsOff[limb]}
              onChange={(e) => setLimbsOff({ ...limbsOff, [limb]: !e.target.checked })}
            />
            <span>{limbName(limb, lefty)}</span>
            <small aria-hidden="true">{count((h) => h.limb === limb)}</small>
          </label>
        ))}
      </fieldset>
    </div>
  );

  const looks = (
    <div className="circle-looks">
      <Segmented
        label="Layout"
        small
        className="player-seg"
        options={[
          { value: 'one' as const, face: 'One circle', title: 'Every hit round one circle' },
          { value: 'limbs' as const, face: 'By limb', title: 'A circle for each hand and foot' },
        ]}
        value={layout}
        onChange={setLayout}
      />
      {still ? null : (
        <Segmented
          label="Playhead"
          small
          className="player-seg"
          options={[
            { value: 'sweep' as const, face: 'Sweep', title: 'A dot going round the rim' },
            {
              value: 'bounce' as const,
              face: 'Bounce',
              title: 'A ball bouncing from hit to hit, landing as each one sounds',
            },
          ]}
          value={playhead}
          onChange={setPlayhead}
        />
      )}
      <label className="circle-key">
        <input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} />
        <span>Join the hits</span>
      </label>
    </div>
  );

  return (
    <div ref={setRoot} className="bb player circle">
      <PlayerPortal.Provider value={root}>
        <div className="circle-body">
          <div className="circle-side">
            {caption}
            {wide ? keys : null}
          </div>
          <CircleCanvas
            ref={canvas}
            figures={figures}
            playhead={moving}
            join={join}
            lefty={lefty}
            label={label}
          />
          {looks}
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
