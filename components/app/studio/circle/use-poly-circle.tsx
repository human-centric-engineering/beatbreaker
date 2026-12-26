'use client';

import { useCallback, useMemo, useState } from 'react';

import { CircleKey } from '@/components/app/studio/circle/circle-key';
import type { CircleFace } from '@/components/app/studio/circle/use-groove-circle';
import { Segmented } from '@/components/app/studio/segmented';
import type { HearsNote } from '@/lib/app/breaks/audio/transport';
import { POLY_DRAWING } from '@/lib/app/breaks/browser-keys';
import type { CircleHit, Turn } from '@/lib/app/breaks/circle/hits';
import { type PolyTone, polyNames, polyShapes } from '@/lib/app/breaks/circle/poly';
import { drawPoly } from '@/lib/app/breaks/circle/poly-drawing';
import type { LaneKey, Pattern, Poly } from '@/lib/app/breaks/types';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';

/** The rhythm set against the pulse first, as a ratio names them: the 3, then the 2. */
const TONES: PolyTone[] = ['cross', 'pulse'];
type Part = PolyTone | 'rest';

/** Which rhythm a drum is in, or neither. */
function partOf(poly: Poly, lane: LaneKey): Part {
  if (poly.cross.includes(lane)) return 'cross';
  return poly.pulse.includes(lane) ? 'pulse' : 'rest';
}

/**
 * A polyrhythm on the circle (17-b): its two rhythms as shapes, whatever
 * drums they are on, and a tick box for each. Null for a pattern that is not
 * one.
 */
export function usePolyCircle(
  pat: Pattern | null,
  hits: readonly CircleHit[],
  turn: Turn,
  still: boolean
): CircleFace | null {
  const [drawing, setDrawing] = useStoredSetting(POLY_DRAWING);
  const [off, setOff] = useState<Partial<Record<Part, boolean>>>({});
  const poly = pat?.poly;
  const { from, steps } = turn;

  const figures = useMemo(() => {
    if (!pat || !poly) return [];
    const shapes = polyShapes(pat, poly, { from, steps });
    return drawPoly(
      hits.filter((h) => !off[partOf(poly, h.lane)]),
      { cross: off.cross ? [] : shapes.cross, pulse: off.pulse ? [] : shapes.pulse },
      poly,
      { drawing, steps, still }
    );
  }, [pat, poly, hits, from, steps, off, drawing, still]);

  // the section playing may be a groove, the B of a study: all of that is heard
  const hears = useCallback<HearsNote>(
    ({ pat: playing, voice }) => !playing.poly || !off[partOf(playing.poly, voice.lane)],
    [off]
  );

  if (!pat || !poly) return null;
  const names = polyNames(pat, poly);
  const count = (lanes: readonly string[]) => hits.filter((h) => lanes.includes(h.lane)).length;
  const others = hits.length - count([...poly.cross, ...poly.pulse]);
  const drawn = figures[0]?.streams ?? [];
  return {
    figures,
    join: true,
    hears,
    says: [...drawn]
      .reverse()
      .map((s) => {
        const name = names[s.key === 'cross' ? 'cross' : 'pulse'];
        return `${name.name}${name.on ? ` on ${name.on}` : ''}, ${s.times.length} to a turn`;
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
    looks: still ? null : (
      <Segmented
        label="Drawn as"
        small
        className="player-seg"
        options={[
          {
            value: 'shapes' as const,
            face: 'Shapes',
            title: 'Two shapes in one circle: a ball is on a corner as each pulse sounds',
          },
          {
            value: 'balls' as const,
            face: 'Balls',
            title: 'Two balls bouncing, each landing on its own pulses',
          },
        ]}
        value={drawing}
        onChange={setDrawing}
      />
    ),
  };
}
