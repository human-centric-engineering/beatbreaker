/**
 * `barHits` — what the circle view puts on the rim. Held to the two things it
 * promises: a note is where `performStep` plays it, and on the limb the 3D
 * drummer uses.
 */

import { describe, expect, it } from 'vitest';

import {
  type CirclePlay,
  auxLanes,
  barTurn,
  playedLanes,
  turnHits,
} from '@/lib/app/breaks/circle/hits';
import { assignBar } from '@/lib/app/breaks/drummer/sticking';
import { generatePattern } from '@/lib/app/breaks/generate';
import { emptyBar } from '@/lib/app/breaks/pattern';
import type { Pattern } from '@/lib/app/breaks/types';
import { TEST_STYLE_KEYS, testStyle } from '@/tests/helpers/catalogue';

const STRAIGHT = { swing: 0, feel: 0 };
const barHits = (p: Pattern, bi: number, play: CirclePlay) => turnHits(p, barTurn(p, bi), play);

function generated(style: string, seed = 3): Pattern {
  return generatePattern({
    style: testStyle(style),
    meter: '4/4',
    seed,
    bars: 2,
    density: 50,
    ghosts: 50,
  });
}

/** A pattern of one empty bar of 4/4, for writing notes into. */
function blank(over: Partial<Pattern> = {}): Pattern {
  return { ...generated('funk'), attrs: {}, bars: [emptyBar(16)], sticking: null, ...over };
}

describe('barHits', () => {
  it('puts a straight note at its step of the bar', () => {
    const p = blank();
    p.bars[0].k[0] = 1;
    p.bars[0].s[4] = 3;
    expect(barHits(p, 0, STRAIGHT)).toEqual([
      { lane: 'k', value: 1, at: 0, written: 0, limb: 'kickFoot' },
      { lane: 's', value: 3, at: 0.25, written: 0.25, limb: expect.any(String) },
    ]);
  });

  it('puts a swung sixteenth late by as much as it sounds late, and leaves the beat alone', () => {
    const p = blank();
    p.bars[0].h[0] = 1;
    p.bars[0].h[1] = 1;
    const [beat, e] = barHits(p, 0, { swing: 100, feel: 0 });
    expect(beat.at).toBe(0);
    expect(e.at).toBeCloseTo(1.66 / 16, 10);
    expect(e.written).toBe(1 / 16);
  });

  it('puts a note that leans ahead of beat 1 just before the turn starts', () => {
    const p = blank({ attrs: { feel: { label: 'pushed', k: -0.2 } } });
    p.bars[0].k[0] = 1;
    const [kick] = barHits(p, 0, { swing: 0, feel: 100 });
    expect(kick.at).toBeCloseTo(-0.2 / 16, 10);
  });

  it('spaces a tuplet evenly, on the hand written for it', () => {
    const p = blank({
      tuplets: [{ bar: 0, start: 0, span: 16, n: 5, notes: { s: [2, 2, 2, 2, 2] } }],
    });
    const hits = barHits(p, 0, { swing: 100, feel: 0 });
    expect(hits.map((h) => h.at)).toEqual(
      [0, 0.2, 0.4, 0.6, 0.8].map((t) => expect.closeTo(t, 10))
    );
    expect(hits.every((h) => h.value === 2 && (h.limb === 'lead' || h.limb === 'other'))).toBe(
      true
    );
  });

  it('counts a flam and a buzz once each', () => {
    const p = blank();
    p.bars[0].s[4] = 6;
    p.bars[0].s[12] = 8;
    expect(barHits(p, 0, STRAIGHT).map((h) => h.value)).toEqual([6, 8]);
  });

  it('gives a percussionist’s part no limb, and a cowbell on the kit a hand', () => {
    const p = blank({ perc: { p1: 'shaker', p2: 'cowbell' } });
    p.bars[0].p1[0] = 1;
    p.bars[0].p2[0] = 1;
    expect(auxLanes(p)).toEqual(['p1']);
    const limbs = Object.fromEntries(barHits(p, 0, STRAIGHT).map((h) => [h.lane, h.limb]));
    expect(limbs.p1).toBeNull();
    expect(limbs.p2).toMatch(/lead|other/);
  });

  it('plays the hands somebody wrote', () => {
    const sticking = ['L...L...........'];
    const p = blank({ sticking });
    p.bars[0].s[0] = 2;
    p.bars[0].s[4] = 2;
    expect(barHits(p, 0, STRAIGHT).map((h) => h.limb)).toEqual(['other', 'other']);
  });

  it('shares a double pedal’s kicks between the feet', () => {
    const p = blank({ attrs: { doubleKick: true } });
    for (let i = 0; i < 8; i++) p.bars[0].k[i] = 1;
    const feet = new Set(barHits(p, 0, STRAIGHT).map((h) => h.limb));
    expect(feet).toEqual(new Set(['kickFoot', 'hatFoot']));
  });

  it('is empty for a bar that is not there', () => {
    expect(barHits(blank(), 4, STRAIGHT)).toEqual([]);
  });

  it('draws every note written in every style, once, inside the turn', () => {
    for (const style of TEST_STYLE_KEYS) {
      const p = generated(style);
      p.bars.forEach((bar, bi) => {
        const hits = barHits(p, bi, { swing: 60, feel: 100 });
        const inTuplets = (p.tuplets ?? [])
          .filter((t) => t.bar === bi)
          .flatMap((t) => Object.values(t.notes).flat()).length;
        const written = Object.values(bar).reduce((n, row) => n + row.filter(Boolean).length, 0);
        if (!inTuplets) expect(hits, `${style} bar ${bi}`).toHaveLength(written);
        for (const h of hits) {
          expect(h.at).toBeGreaterThan(-1 / 16);
          expect(h.at).toBeLessThan(1);
        }
      });
    }
  });

  it('agrees with the drummer’s own hands over the bar line', () => {
    const p = generated('funk', 9);
    const hands = assignBar(p.bars[1], p.bars[0]);
    for (const h of barHits(p, 1, STRAIGHT))
      expect(h.limb).toBe(hands[Math.round(h.at * 16)][h.lane] ?? null);
  });
});

describe('turnHits', () => {
  it('goes round once in as many steps as it is given, across a bar line', () => {
    const p = generated('funk', 9);
    const both = turnHits(p, { from: 0, steps: 32 }, STRAIGHT);
    const one = [0, 1].flatMap((bi) =>
      barHits(p, bi, STRAIGHT).map((h) => ({
        ...h,
        at: (h.at + bi) / 2,
        written: (h.written + bi) / 2,
      }))
    );
    expect(both.map((h) => ({ ...h, at: h.at.toFixed(6) }))).toEqual(
      one.map((h) => ({ ...h, at: h.at.toFixed(6) }))
    );
    // and part of a bar is played by the hands that play it in the whole one
    const half = turnHits(p, { from: 8, steps: 8 }, STRAIGHT);
    expect(half.map((h) => [h.lane, h.limb])).toEqual(
      barHits(p, 0, STRAIGHT)
        .filter((h) => h.at >= 0.5)
        .map((h) => [h.lane, h.limb])
    );
  });
});

describe('playedLanes', () => {
  it('lists the lanes with a note in any section, a tuplet’s included, in the kit’s order', () => {
    const a = blank();
    a.bars[0].k[0] = 1;
    const b = blank({
      tuplets: [{ bar: 0, start: 0, span: 16, n: 5, notes: { t3: [1, 1, 1, 1, 1] } }],
    });
    b.bars[0].h[0] = 1;
    expect(playedLanes([a, b])).toEqual(['h', 't3', 'k']);
  });
});
