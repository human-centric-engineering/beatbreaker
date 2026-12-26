/** Where the circle is while nothing plays: where Play will start. */

import { describe, expect, it } from 'vitest';

import { restingPlace } from '@/lib/app/breaks/circle/place';

type Args = Parameters<typeof restingPlace>[0];
const place = (over: Partial<Args> = {}) =>
  restingPlace({
    arrangement: ['A', 'A', 'B', 'B'],
    plays: () => true,
    first: 'A',
    paused: null,
    cue: null,
    loop: null,
    ...over,
  });

describe('restingPlace', () => {
  it('is the first section, until something is cued', () => {
    expect(place()).toEqual({ letter: 'A', barIdx: 0, step: 0 });
    expect(place({ cue: 2 })).toEqual({ letter: 'B', barIdx: 0, step: 0 });
  });

  it('is the very step a pause stopped at', () => {
    expect(place({ cue: 2, paused: { slot: 2, barIdx: 1, step: 5 } })).toEqual({
      letter: 'B',
      barIdx: 1,
      step: 5,
    });
  });

  it('leaves a pause or a cue in a section the choice rules out', () => {
    const onlyB = { plays: (l: string) => l === 'B', first: 'B' as const };
    const paused = { slot: 0, barIdx: 1, step: 5 };
    expect(place({ ...onlyB, cue: 0, paused })).toEqual({ letter: 'B', barIdx: 0, step: 0 });
  });

  it('is the first bar of a loop, or the slot of it cued', () => {
    const loop = { slot: 1, from: 2, to: 0, toSlot: 2 };
    expect(place({ loop })).toEqual({ letter: 'A', barIdx: 2, step: 0 });
    expect(place({ loop, cue: 2 })).toEqual({ letter: 'B', barIdx: 0, step: 0 });
    expect(place({ loop, cue: 3 })).toEqual({ letter: 'A', barIdx: 2, step: 0 });
  });
});
