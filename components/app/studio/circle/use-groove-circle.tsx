'use client';

import { useCallback, useMemo, useState } from 'react';

import { CircleKey } from '@/components/app/studio/circle/circle-key';
import { Segmented } from '@/components/app/studio/segmented';
import { useStudio } from '@/components/app/studio/studio-provider';
import {
  CIRCLE_BARS,
  CIRCLE_JOIN,
  CIRCLE_LAYOUT,
  CIRCLE_PLAYHEAD,
  DRUMMER_HAND,
} from '@/lib/app/breaks/browser-keys';
import { type CircleFigure, drawCircle, limbName } from '@/lib/app/breaks/circle/drawing';
import { type CircleHit, auxLanes, limbOf, playedLanes } from '@/lib/app/breaks/circle/hits';
import type { HearsNote } from '@/lib/app/breaks/audio/transport';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { LANE_DEFS, laneName } from '@/lib/app/breaks/lanes';
import { meterOfPat } from '@/lib/app/breaks/pattern';
import { patternsOf } from '@/lib/app/breaks/sections';
import type { LaneKey, Pattern } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';

/** One way of drawing a turn: the picture, what it says, and its own controls. */
export interface CircleFace {
  figures: CircleFigure[];
  /** Whether the lines between hits are drawn. */
  join: boolean;
  /** What is on it, for a screen reader. */
  says: string;
  /** The tick boxes, which are the key to the colours too. */
  keys: React.ReactNode;
  /** How it is drawn. */
  looks: React.ReactNode;
}

/** What a kind of pattern brings to the circle. */
export interface CirclePart<Face> {
  face: Face;
  /** Whether a note of a pattern of this kind is ticked: what "Hear only these" plays. */
  hears: HearsNote;
}

/** In the order a drummer names them: the hands first, the leading one before the other. */
const LIMBS: Limb[] = ['lead', 'other', 'kickFoot', 'hatFoot'];

/** A groove on the circle: every drum's hits, filtered by drum and by limb. */
export function useGrooveCircle(
  pat: Pattern | null,
  played: readonly CircleHit[],
  /** How many bars this turn is. */
  bars: number,
  still: boolean
): CirclePart<CircleFace> {
  const c = useStudio();
  const [layout, setLayout] = useStoredSetting(CIRCLE_LAYOUT);
  const [playhead, setPlayhead] = useStoredSetting(CIRCLE_PLAYHEAD);
  const [barsRound, setBarsRound] = useStoredSetting(CIRCLE_BARS);
  const [join, setJoin] = useStoredSetting(CIRCLE_JOIN);
  const [hand] = useStoredSetting(DRUMMER_HAND);
  const lefty = hand === 'left';
  // no ball bounces under reduced motion, whatever was chosen (D93)
  const moving = still ? 'sweep' : playhead;

  /* What is ticked, for as long as the view is open (D94). A lane not here is
     on, unless no limb plays it (D91). */
  const [lanesOn, setLanesOn] = useState<Partial<Record<LaneKey, boolean>>>({});
  const [limbsOff, setLimbsOff] = useState<Partial<Record<Limb, boolean>>>({});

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
  const perc = pat?.perc;
  // a ring or a circle for what this section plays, in a bar it rests in too
  const own = useMemo(() => (pat ? playedLanes([pat]) : []), [pat]);
  const figures = useMemo(
    () =>
      drawCircle(shown, meter, {
        layout,
        playhead: moving,
        lefty,
        bars,
        lanes: own.filter(laneOn),
        laneLabel: (lane) => laneName(lane, perc),
      }),
    [shown, meter, layout, moving, lefty, bars, own, laneOn, perc]
  );
  // of the pattern playing, which may be another section than the one on show
  const hears = useCallback<HearsNote>(
    ({ pat: playing, barIdx, step, voice }) => {
      const limb = limbOf(playing, barIdx, step, voice);
      const on = lanesOn[voice.lane] ?? !auxLanes(playing).includes(voice.lane);
      return on && (limb ? !limbsOff[limb] : layout !== 'limbs');
    },
    [lanesOn, limbsOff, layout]
  );
  const count = (test: (h: CircleHit) => boolean) => hits.filter(test).length;

  const face: CircleFace = {
    figures,
    join,
    says: lanes
      .map((L) => [laneName(L, pat?.perc), shown.filter((h) => h.lane === L).length] as const)
      .filter(([, n]) => n > 0)
      .map(([name, n]) => `${name} ${n}`)
      .join(', '),
    keys: (
      <>
        <fieldset>
          <legend>Drums</legend>
          {lanes.map((lane) => (
            <CircleKey
              key={lane}
              label={laneName(lane, pat?.perc)}
              colour={LANE_DEFS[lane].color}
              count={count((h) => h.lane === lane)}
              checked={laneOn(lane) && !limbless(lane)}
              disabled={limbless(lane)}
              title={
                limbless(lane) ? 'No hand or foot plays this one: One circle shows it' : undefined
              }
              onChange={(on) => setLanesOn({ ...lanesOn, [lane]: on })}
            />
          ))}
        </fieldset>
        <fieldset>
          <legend>Hands and feet</legend>
          {LIMBS.map((limb) => (
            <CircleKey
              key={limb}
              label={limbName(limb, lefty)}
              count={count((h) => h.limb === limb)}
              checked={!limbsOff[limb]}
              onChange={(on) => setLimbsOff({ ...limbsOff, [limb]: !on })}
            />
          ))}
        </fieldset>
      </>
    ),
    looks: (
      <>
        <Segmented
          label="Layout"
          small
          className="player-seg"
          options={[
            { value: 'one' as const, face: 'One circle', title: 'Every hit round one circle' },
            {
              value: 'rings' as const,
              face: 'Rings',
              title: 'A ring for each drum, one inside another',
            },
            { value: 'limbs' as const, face: 'By limb', title: 'A circle for each hand and foot' },
            { value: 'drums' as const, face: 'By drum', title: 'A circle for each drum' },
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
              { value: 'sweep' as const, face: 'Sweep', title: 'A ring going round the rim' },
              {
                value: 'bounce' as const,
                face: 'Bounce',
                title: 'A ball bouncing from hit to hit, landing as each one sounds',
              },
              {
                value: 'shape' as const,
                face: 'Shape',
                title: 'A ball running along the lines, on a corner as each hit sounds',
              },
            ]}
            value={playhead}
            onChange={setPlayhead}
          />
        )}
        <Segmented
          label="Once round"
          small
          className="player-seg"
          options={[
            { value: 1 as const, face: '1 bar', title: 'One bar to a turn' },
            { value: 2 as const, face: '2 bars', title: 'Two bars to a turn' },
          ]}
          value={barsRound}
          onChange={setBarsRound}
        />
        <CircleKey label="Join the hits" checked={join} onChange={setJoin} />
      </>
    ),
  };
  return { face, hears };
}
