import { z } from 'zod';

import { type PolyTone, polyShapes, polyTurnSteps, written } from '@/lib/app/breaks/circle/poly';
import { LANE_ORDER } from '@/lib/app/breaks/lanes';
import { patSteps } from '@/lib/app/breaks/pattern';
import { storedPayloadSchema } from '@/lib/app/breaks/schema';
import { patternFromPacked } from '@/lib/app/breaks/share';
import type { LaneKey, Pattern } from '@/lib/app/breaks/types';

/**
 * A pattern's mark (17-e): the small still circle beside its name in a list.
 *
 * Two shapes at most, since a third at that size is a tangle: a polyrhythm's
 * two rhythms, or a groove's kick and snare over its first bar. A pattern with
 * neither drum is marked by the lane it plays most.
 *
 * It is what a list row carries in place of the pattern: a hundred bytes or
 * so, against a document of two thousand. The times are whole thousandths of
 * the turn, finer than a mark this size can show.
 */

/* As many times as there are thousandths: a list is read whole or not at all,
   so no mark the server can make may fail this. */
const INKS = [...LANE_ORDER, 'cross', 'pulse'] as const satisfies readonly (LaneKey | PolyTone)[];

export const circleMarkSchema = z
  .array(z.object({ ink: z.enum(INKS), at: z.array(z.number().int().min(0).max(999)).max(1000) }))
  .max(2);

export type CircleMark = z.infer<typeof circleMarkSchema>;

/** A mark on a row a list sent. One that does not read costs its own row the picture, never the list. */
export const rowMarkSchema = circleMarkSchema.nullish().catch(null);

const thousandths = (times: readonly number[]) => [
  ...new Set(times.map((t) => Math.min(999, Math.round(t * 1000)))),
];

export function markOf(pat: Pattern): CircleMark {
  const { poly } = pat;
  if (poly) {
    const shapes = polyShapes(pat, poly, { from: 0, steps: polyTurnSteps(pat, poly) });
    return (['pulse', 'cross'] as const)
      .filter((tone) => shapes[tone].length)
      .map((ink) => ({ ink, at: thousandths(shapes[ink]) }));
  }
  const turn = { from: 0, steps: patSteps(pat) };
  const timesOf = (lane: LaneKey, ghosts: boolean) => written(pat, [lane], turn, ghosts);
  /* The snare's shape is its backbeat: ghosts are left out, unless ghosts are
     all it plays. */
  const snare = timesOf('s', false);
  const main = (
    [
      ['k', timesOf('k', true)],
      ['s', snare.length ? snare : timesOf('s', true)],
    ] as const
  ).filter(([, times]) => times.length);
  const busiest = LANE_ORDER.map((lane) => [lane, timesOf(lane, true)] as const).reduce((a, b) =>
    b[1].length > a[1].length ? b : a
  );
  const drawn = main.length ? main : busiest[1].length ? [busiest] : [];
  return drawn.map(([ink, times]) => ({ ink, at: thousandths(times) }));
}

/**
 * The mark of a stored break, from its `doc` column, or null for one that does
 * not read: a row without a mark is still a row.
 */
export function markOfStored(doc: unknown): CircleMark | null {
  const payload = storedPayloadSchema.safeParse(doc);
  return payload.success ? markOf(patternFromPacked(payload.data.A)) : null;
}
