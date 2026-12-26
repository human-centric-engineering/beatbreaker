'use client';

import { useCallback, useMemo, useState } from 'react';

import { CircleKey } from '@/components/app/studio/circle/circle-key';
import type { CircleFace, CirclePart } from '@/components/app/studio/circle/use-groove-circle';
import { Segmented } from '@/components/app/studio/segmented';
import type { HearsNote } from '@/lib/app/breaks/audio/transport';
import { POLY_DRAWING } from '@/lib/app/breaks/browser-keys';
import type { CircleHit, Turn } from '@/lib/app/breaks/circle/hits';
import { type PolyTone, polyNames, polyShapes } from '@/lib/app/breaks/circle/poly';
import {
  POLY_DRAWINGS,
  type PolyDrawing,
  STILL_DRAWINGS,
  drawPoly,
  flowers,
} from '@/lib/app/breaks/circle/poly-drawing';
import type { LaneKey, Pattern, Poly } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';

/** The rhythm set against the pulse first, as a ratio names them: the 3, then the 2. */
const TONES: PolyTone[] = ['cross', 'pulse'];
type Part = PolyTone | 'rest';

const WAYS: Record<PolyDrawing, { face: string; title: string }> = {
  shapes: {
    face: 'Shapes',
    title: 'Two shapes in one circle: a ball is on a corner as each pulse sounds',
  },
  side: { face: 'Side', title: 'Side by side: a circle for each rhythm' },
  star: { face: 'Star', title: 'Two balls bouncing in from one rim, whose ways cross in a star' },
  balls: { face: 'Balls', title: 'Two balls bouncing left to right, each landing on its pulses' },
  bars: { face: 'Bars', title: 'Two rows of blocks, and one line crossing both' },
  flower: {
    face: 'Flower',
    title: 'Two arms turning against each other draw a petal for every pulse of both',
  },
};

/** Which rhythm a drum is in, or neither. */
function partOf(poly: Poly, lane: LaneKey): Part {
  if (poly.cross.includes(lane)) return 'cross';
  return poly.pulse.includes(lane) ? 'pulse' : 'rest';
}

/**
 * A polyrhythm on the circle (17-b): its two rhythms as shapes, whatever
 * drums they are on, and a tick box for each. No face for a pattern that is
 * not one.
 */
export function usePolyCircle(
  pat: Pattern | null,
  hits: readonly CircleHit[],
  turn: Turn,
  still: boolean
): CirclePart<CircleFace | null> {
  const [drawing, setDrawing] = useStoredSetting(POLY_DRAWING);
  const [off, setOff] = useState<Partial<Record<Part, boolean>>>({});
  const poly = pat?.poly;
  const { from, steps } = turn;

  const shapes = useMemo(
    () => (pat && poly ? polyShapes(pat, poly, { from, steps }) : { cross: [], pulse: [] }),
    [pat, poly, from, steps]
  );
  const names = useMemo(() => (pat && poly ? polyNames(pat, poly) : null), [pat, poly]);
  /* Those there are to choose from: not a flower where the two make none, nor,
     under reduced motion, one that is all balls in the air (D93). */
  const ways = POLY_DRAWINGS.filter(
    (d) => (d !== 'flower' || flowers(shapes)) && (!still || STILL_DRAWINGS.includes(d))
  );
  const shownAs = ways.includes(drawing) ? drawing : 'shapes';
  const figures = useMemo(() => {
    if (!poly || !names) return [];
    return drawPoly(
      hits.filter((h) => !off[partOf(poly, h.lane)]),
      { cross: off.cross ? [] : shapes.cross, pulse: off.pulse ? [] : shapes.pulse },
      poly,
      {
        drawing: shownAs,
        steps,
        still,
        names: {
          cross: `${names.cross.name} ${names.cross.on}`.trim(),
          pulse: `${names.pulse.name} ${names.pulse.on}`.trim(),
        },
      }
    );
  }, [poly, names, hits, shapes, steps, off, shownAs, still]);

  const hears = useCallback<HearsNote>(
    ({ pat: playing, voice }) => !(playing.poly && off[partOf(playing.poly, voice.lane)]),
    [off]
  );

  if (!poly || !names) return { face: null, hears };
  const count = (lanes: readonly string[]) => hits.filter((h) => lanes.includes(h.lane)).length;
  const others = hits.length - count([...poly.cross, ...poly.pulse]);
  const face: CircleFace = {
    figures,
    join: true,
    says: TONES.filter((tone) => !off[tone] && shapes[tone].length)
      .map((tone) => {
        const { name, on } = names[tone];
        return `${name}${on ? ` on ${on}` : ''}, ${shapes[tone].length} to a turn`;
      })
      .join('; '),
    keys: (
      <fieldset>
        <legend>Two rhythms</legend>
        {TONES.map((tone) => (
          <CircleKey
            key={tone}
            label={
              <>
                <b>{names[tone].name}</b> {names[tone].on || 'nobody plays it'}
              </>
            }
            colour={`var(--c-${tone})`}
            count={count(poly[tone])}
            checked={!off[tone]}
            onChange={(on) => setOff({ ...off, [tone]: !on })}
          />
        ))}
        {others || off.rest ? (
          <CircleKey
            label="Everything else"
            count={others}
            checked={!off.rest}
            onChange={(on) => setOff({ ...off, rest: !on })}
          />
        ) : null}
      </fieldset>
    ),
    looks: (
      <Segmented
        label="Drawn as"
        small
        className="player-seg many"
        options={ways.map((value) => ({ value, ...WAYS[value] }))}
        value={shownAs}
        onChange={setDrawing}
      />
    ),
  };
  return { face, hears };
}
