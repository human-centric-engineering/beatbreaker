/** A pin's or a visit's target as a list shows it: the document is read for its mark, and stays behind. */

import { describe, expect, it } from 'vitest';

import { circleMarkSchema } from '@/lib/app/breaks/circle/mark';
import { deriveB, generatePattern } from '@/lib/app/breaks/generate';
import { toTargetView } from '@/lib/app/breaks/saved/targets';
import { breakPayload } from '@/lib/app/breaks/share';
import { testStyle } from '@/tests/helpers/catalogue';

const funk = testStyle('funk');
const A = generatePattern({
  style: funk,
  meter: '4/4',
  seed: 5,
  bars: 2,
  density: 50,
  ghosts: 50,
});
// as the column holds it
const doc = JSON.parse(
  JSON.stringify(
    breakPayload({ bpm: 90, swing: 0, level: 5, arrangement: ['A'], A, B: deriveB(A, funk.params) })
  )
);
const breakRef = {
  id: 'cbrk1',
  userId: 'me',
  title: 'Cold Carpet',
  style: 'funk',
  meter: '4/4',
  bpm: 90,
  level: 5,
  updatedAt: new Date(0),
  doc,
};

describe('toTargetView', () => {
  it('sends a mark in place of the document, and never the owner', () => {
    const view = toTargetView({ breakRef, libraryEntry: null }, 'me');
    if (view?.kind !== 'break') throw new Error('a break was asked for');
    expect(view).not.toHaveProperty('doc');
    expect(view).not.toHaveProperty('userId');
    expect(view.mine).toBe(true);
    expect(circleMarkSchema.parse(view.mark)).toHaveLength(2);
  });

  it('still shows a pattern whose document does not read', () => {
    const view = toTargetView({ breakRef: { ...breakRef, doc: null }, libraryEntry: null }, 'you');
    expect(view).toMatchObject({ title: 'Cold Carpet', mine: false, mark: null });
  });
});
