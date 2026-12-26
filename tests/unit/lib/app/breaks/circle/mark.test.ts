/** The small circle a list draws beside a pattern: two shapes, in a hundred bytes or so. */

import { describe, expect, it } from 'vitest';

import {
  circleMarkSchema,
  markOf,
  markOfStored,
  rowMarkSchema,
} from '@/lib/app/breaks/circle/mark';
import { emptyBar } from '@/lib/app/breaks/pattern';
import { patternFromPacked } from '@/lib/app/breaks/share';
import type { Pattern } from '@/lib/app/breaks/types';
import { savedPatternListSchema } from '@/lib/validations/breaks';
import { testCatalogue, testPolyrhythms, testRudiments } from '@/tests/helpers/catalogue';

const groove = (set: (bar: Pattern['bars'][number]) => void): Pattern => {
  const p = patternFromPacked(testCatalogue().libraries[0].entries[0].doc);
  const bar = emptyBar();
  set(bar);
  // the second bar is not in it
  const next = emptyBar();
  next.k[3] = 1;
  return { ...p, bars: [bar, next], tuplets: undefined, poly: undefined };
};

describe('markOf', () => {
  it('is the first bar’s kick and its backbeat, without the ghosts', () => {
    const p = groove((b) => {
      b.k[0] = b.k[8] = 1;
      b.s[4] = b.s[12] = 2;
      b.s[7] = 1;
      for (let i = 0; i < 16; i += 2) b.h[i] = 1;
    });
    expect(markOf(p)).toEqual([
      { ink: 'k', at: [0, 500] },
      { ink: 's', at: [250, 750] },
    ]);
  });

  it('is the ghosts where they are all the snare plays, and the busiest lane where there is no kick or snare', () => {
    expect(markOf(groove((b) => (b.s[4] = 1)))).toEqual([{ ink: 's', at: [250] }]);
    expect(
      markOf(
        groove((b) => {
          b.r[0] = b.r[4] = b.r[8] = 1;
          b.hf[4] = 1;
        })
      )
    ).toEqual([{ ink: 'r', at: [0, 250, 500] }]);
    expect(markOf(groove(() => undefined))).toEqual([]);
  });

  it('is a polyrhythm’s two shapes', () => {
    const p = patternFromPacked(
      testPolyrhythms().entries.find((e) => e.title.startsWith('3:2, ride over kick'))!.doc
    );
    expect(markOf(p)).toEqual([
      { ink: 'pulse', at: [0, 500] },
      { ink: 'cross', at: [0, 333, 667] },
    ]);
  });

  it('gives everything in the libraries one, small enough to send with a row', () => {
    const entries = [
      ...testCatalogue().libraries.flatMap((l) => l.entries),
      ...testPolyrhythms().entries,
      ...testRudiments().entries,
    ];
    const sizes = entries.map((e) => {
      const mark = markOf(patternFromPacked(e.doc));
      expect(circleMarkSchema.parse(mark).length, e.title).toBeGreaterThan(0);
      return JSON.stringify(mark).length;
    });
    expect(sizes.reduce((a, b) => a + b, 0) / sizes.length).toBeLessThan(150);
    expect(Math.max(...sizes)).toBeLessThan(500);
  });
});

describe('markOfStored', () => {
  it('has none for what does not read', () => {
    for (const doc of [null, 'x', {}, { ver: 4, A: 1 }]) expect(markOfStored(doc)).toBeNull();
  });
});

describe('a mark on a list row', () => {
  it('costs its own row the picture, never the list, when it does not read', () => {
    const good = { id: 'a', title: 'A', style: 'funk', meter: '4/4', bpm: 90, level: 5 };
    const rows = savedPatternListSchema.parse([
      { ...good, mark: [{ ink: 'k', at: [0, 500] }] },
      { ...good, mark: [{ ink: 'gong', at: [0] }] },
      good,
    ]);
    expect(rows.map((r) => r.mark)).toEqual([[{ ink: 'k', at: [0, 500] }], null, undefined]);
  });

  it('may have as many times as the server can send', () => {
    const at = Array.from({ length: 1000 }, (_, i) => i);
    expect(rowMarkSchema.parse([{ ink: 'cross', at }])).toHaveLength(1);
  });
});
