/** The circle view's geometry: where the hits, the lines and the balls go. */

import { describe, expect, it } from 'vitest';

import {
  CIRCLE_BOX,
  CIRCLE_LAYOUTS,
  CIRCLE_PLAYHEADS,
  bounceAt,
  drawCircle,
  joinPath,
  limbName,
  onCircle,
} from '@/lib/app/breaks/circle/drawing';
import type { CircleHit } from '@/lib/app/breaks/circle/hits';
import { LANE_ORDER, LANE_VALUES } from '@/lib/app/breaks/lanes';
import { M44, meterOf } from '@/lib/app/breaks/meter';

const hit = (lane: CircleHit['lane'], at: number, over: Partial<CircleHit> = {}): CircleHit => ({
  lane,
  at,
  written: at,
  value: 2,
  limb: lane === 'k' ? 'kickFoot' : lane === 's' ? 'other' : 'lead',
  ...over,
});
const near = ([x, y]: readonly [number, number], [a, b]: readonly [number, number]) => {
  expect(x).toBeCloseTo(a, 6);
  expect(y).toBeCloseTo(b, 6);
};
const fromCentre = ([x, y]: readonly [number, number]) => Math.hypot(x, y);

describe('onCircle', () => {
  it('starts at the top and goes clockwise', () => {
    near(onCircle(0, 0, 10, 0), [0, -10]);
    near(onCircle(0, 0, 10, 0.25), [10, 0]);
    near(onCircle(0, 0, 10, 0.5), [0, 10]);
  });
});

describe('bounceAt', () => {
  const times = [0.25, 0.5];

  it('is on the rim at each hit, and in from it between them', () => {
    near(bounceAt(0, 0, 100, times, 0.25), onCircle(0, 0, 100, 0.25));
    near(bounceAt(0, 0, 100, times, 0.5), onCircle(0, 0, 100, 0.5));
    expect(fromCentre(bounceAt(0, 0, 100, times, 0.375))).toBeLessThan(60);
  });

  it('carries on over the top from the last hit to the first', () => {
    const before = bounceAt(0, 0, 100, times, 1 - 1e-7);
    const after = bounceAt(0, 0, 100, times, 0);
    expect(Math.hypot(before[0] - after[0], before[1] - after[1])).toBeLessThan(0.01);
    expect(fromCentre(after)).toBeLessThan(100);
  });

  it('bounces a lone hit once a turn', () => {
    near(bounceAt(0, 0, 100, [0], 0), [0, -100]);
    expect(fromCentre(bounceAt(0, 0, 100, [0], 0.5))).toBeCloseTo(40, 6);
  });
});

describe('joinPath', () => {
  it('is a straight-sided shape under Sweep, closed', () => {
    expect(joinPath('sweep', 0, 0, 10, [0, 0.25, 0.5, 0.75])).toBe('M0 -10L10 0L0 10L-10 0Z');
  });

  it('draws nothing for a drum struck once, unless a ball bounces from it', () => {
    expect(joinPath('sweep', 0, 0, 10, [0])).toBe('');
    expect(joinPath('bounce', 0, 0, 10, [0])).toMatch(/^M0 -10L.+Z$/);
    expect(joinPath('bounce', 0, 0, 10, [])).toBe('');
  });
});

describe('drawCircle, one circle', () => {
  const draw = (hits: CircleHit[], meter = M44) =>
    drawCircle(hits, meter, { layout: 'one', playhead: 'sweep' })[0];

  it('draws hits that land together largest first, so each shows inside the last', () => {
    const f = draw([hit('h', 0), hit('s', 0), hit('k', 0)]);
    expect(f.dots.map((d) => d.lane)).toEqual(['k', 's', 'h']);
    expect(new Set(f.dots.map((d) => `${d.x},${d.y}`)).size).toBe(1);
    const radii = f.dots.map((d) => d.r);
    expect(radii[0]).toBeGreaterThan(radii[1] + 2);
    expect(radii[1]).toBeGreaterThan(radii[2] + 2);
  });

  it('gives no two drums one size, so neither can hide the other', () => {
    const radii = LANE_ORDER.map(
      (L) => draw([hit(L, 0, { value: L === 's' ? 2 : 1 })]).dots[0].r
    ).sort((a, b) => a - b);
    for (let i = 1; i < radii.length; i++) expect(radii[i] - radii[i - 1]).toBeGreaterThan(1);
  });

  it('draws and joins a hit ahead of beat 1 at the end of the turn', () => {
    const f = draw([hit('k', -0.01), hit('k', 0.5)]);
    expect(f.streams[0].times).toEqual([0.5, expect.closeTo(0.99, 10)]);
    expect(f.dots.find((d) => d.at < 0)?.x).toBeLessThan(CIRCLE_BOX.w / 2);
  });

  it('joins each drum’s own hits, a moment struck twice counted once', () => {
    const f = draw([hit('k', 0.5), hit('k', 0), hit('s', 0.25), hit('s', 0.25)]);
    expect(f.streams.map((s) => [s.ink, s.times])).toEqual([
      ['s', [0.25]],
      ['k', [0, 0.5]],
    ]);
  });

  it('tells a ghost, an open hat and a cross-stick from a hit', () => {
    const f = draw([
      hit('s', 0, { value: 1 }),
      hit('s', 0.1, { value: 4 }),
      hit('s', 0.2, { value: 3 }),
      hit('h', 0.3, { value: 3 }),
      hit('h', 0.4, { value: 1 }),
    ]);
    const look = Object.fromEntries(f.dots.map((d) => [d.at, d.look]));
    expect(look).toEqual({ 0: 'ring', 0.1: 'cross', 0.2: 'solid', 0.3: 'ring', 0.4: 'solid' });
  });

  it('draws a ghost smaller than a hit and an accent larger, in every layout', () => {
    const hits = [1, 2, 3].map((value, i) => hit('s', i / 4, { value }));
    const layouts = {
      one: draw(hits),
      limbs: drawCircle(hits, M44, { layout: 'limbs', playhead: 'sweep' })[0],
      rings: drawCircle(hits, M44, { layout: 'rings', playhead: 'sweep' })[0],
    };
    for (const [name, f] of Object.entries(layouts)) {
      const [ghost, plain, accent] = hits.map((h) => f.dots.find((d) => d.at === h.at)?.r ?? 0);
      expect(ghost, name).toBeLessThan(plain * 0.8);
      expect(accent, name).toBeGreaterThan(plain * 1.1);
    }
  });

  it('shows some of every drum’s colour where any two are struck together, however hard', () => {
    /** From where to where a dot's colour is drawn, and how far out it covers. */
    const drawn = (d: { r: number; look: string }) => {
      const half = (d.look === 'ring' ? Math.min(2.5, d.r * 0.45) : 1.5) / 2;
      return { covers: d.r + half, colour: d.look === 'ring' ? d.r + half : d.r - half };
    };
    const all = LANE_ORDER.flatMap((L) => LANE_VALUES[L].map((_, i) => ({ L, value: i + 1 })));
    for (const a of all)
      for (const b of all) {
        if (a.L === b.L) continue;
        for (const bars of [1, 2] as const) {
          const [under, over] = drawCircle(
            [hit(a.L, 0, { value: a.value }), hit(b.L, 0.0005, { value: b.value })],
            M44,
            { layout: 'one', playhead: 'sweep', bars }
          )[0].dots.map(drawn);
          const label = `${a.L}${a.value} with ${b.L}${b.value}`;
          expect(under.colour - over.covers, label).toBeGreaterThan(0.9);
        }
      }
  });

  it('counts the beats and the ands of 4/4, and only the beats of a long bar', () => {
    expect(draw([]).counts.map((t) => t.text)).toEqual(['1', '&', '2', '&', '3', '&', '4', '&']);
    expect(draw([], meterOf('7/4')).counts.map((t) => t.text)).toEqual([...'1234567']);
    expect(draw([], meterOf('7/8')).ticks).toHaveLength(14);
  });
});

describe('drawCircle, by limb', () => {
  const hits = [
    hit('h', 0),
    hit('h', 0.5),
    hit('s', 0.25),
    hit('k', 0),
    hit('p1', 0, { limb: null }),
  ];

  it('gives each hand and foot its own hits, and a part no limb plays to none', () => {
    const figs = drawCircle(hits, M44, { layout: 'limbs', playhead: 'sweep' });
    expect(figs.map((f) => [f.limb, f.dots.map((d) => d.lane)])).toEqual([
      ['other', ['s']],
      ['lead', ['h', 'h']],
      ['hatFoot', []],
      ['kickFoot', ['k']],
    ]);
    expect(figs[2].streams).toEqual([]);
  });

  it('puts the hands over the feet, each on its own side, and swaps them for a left-hander', () => {
    const place = (lefty: boolean) =>
      Object.fromEntries(
        drawCircle(hits, M44, { layout: 'limbs', playhead: 'sweep', lefty }).map((f) => [
          f.limb,
          `${f.cy < CIRCLE_BOX.h / 2 ? 'top' : 'bottom'} ${f.cx < CIRCLE_BOX.w / 2 ? 'left' : 'right'}`,
        ])
      );
    expect(place(false)).toEqual({
      other: 'top left',
      lead: 'top right',
      hatFoot: 'bottom left',
      kickFoot: 'bottom right',
    });
    expect(place(true)).toMatchObject({ lead: 'top left', kickFoot: 'bottom left' });
    expect(limbName('lead', false)).toBe('Right hand');
    expect(limbName('lead', true)).toBe('Left hand');
    expect(limbName('hatFoot', true)).toBe('Right foot');
  });

  it('bounces a limb’s ball in the playhead’s brass, and joins its hits quietly', () => {
    const [, lead] = drawCircle(hits, M44, { layout: 'limbs', playhead: 'bounce' });
    expect(lead.movers.map((m) => m.ink)).toEqual(['now']);
    expect(lead.streams.map((s) => s.ink)).toEqual(['plain']);
  });

  it('keeps every circle, its name and its dots in the box', () => {
    for (const layout of ['one', 'limbs'] as const)
      for (const f of drawCircle(hits, M44, { layout, playhead: 'bounce' })) {
        const room = layout === 'one' ? 40 : 36;
        expect(f.cx - f.r).toBeGreaterThan(16);
        expect(f.cy - f.r).toBeGreaterThan(12);
        expect(f.cx + f.r + 16).toBeLessThan(CIRCLE_BOX.w);
        expect(f.cy + f.r + room).toBeLessThan(CIRCLE_BOX.h);
      }
  });
});

describe('drawCircle, rings', () => {
  const hits = [hit('h', 0), hit('h', 0.5), hit('s', 0.25), hit('k', 0)];
  const draw = (playhead: 'sweep' | 'bounce' | 'shape', lanes?: CircleHit['lane'][]) =>
    drawCircle(hits, M44, { layout: 'rings', playhead, lanes })[0];

  it('gives each drum a ring, the hats outside and the kick inside, and one it rests on too', () => {
    const f = draw('sweep', ['h', 's', 't3', 'k']);
    expect(f.rims).toHaveLength(4);
    expect([...f.rims].sort((a, b) => b - a)).toEqual(f.rims);
    const ring = (lane: string) => {
      const d = f.dots.find((x) => x.lane === lane)!;
      return Math.hypot(d.x - f.cx, d.y - f.cy);
    };
    expect(ring('h')).toBeCloseTo(f.rims[0], 1);
    expect(ring('s')).toBeCloseTo(f.rims[1], 1);
    expect(ring('k')).toBeCloseTo(f.rims[3], 1);
  });

  it('keeps every ring clear of the middle, its dots and its bounces clear of the next ring', () => {
    for (let n = 1; n <= LANE_ORDER.length; n++) {
      const lanes = LANE_ORDER.slice(0, n);
      const f = drawCircle(
        lanes.map((L) => hit(L, 0)),
        M44,
        { layout: 'rings', playhead: 'bounce', lanes }
      )[0];
      expect(Math.min(...f.rims)).toBeGreaterThan(50);
      const gap = n > 1 ? f.rims[0] - f.rims[1] : 36;
      for (const d of f.dots) expect(d.r * 2).toBeLessThan(gap);
      f.movers.forEach((m, i) => {
        const [x, y] = m.at(0.5);
        expect(Math.hypot(x - f.cx, y - f.cy)).toBeGreaterThan(f.rims[i] - gap);
      });
    }
  });

  it('runs a ball a drum along its own lines under Shape', () => {
    const f = draw('shape');
    expect(f.movers.map((m) => m.kind)).toEqual(['ring', 'ball', 'ball', 'ball']);
    const [x, y] = f.movers[1].at(0.25);
    // halfway from the top to the bottom of the hats' ring: the middle
    expect(Math.hypot(x - f.cx, y - f.cy)).toBeCloseTo(0, 6);
  });
});

describe('drawCircle, by drum', () => {
  it('gives every drum asked for a named circle inside the box, clear of the others', () => {
    for (let n = 1; n <= LANE_ORDER.length; n++) {
      const lanes = LANE_ORDER.slice(0, n);
      const figs = drawCircle([hit(lanes[0], 0)], M44, {
        layout: 'drums',
        playhead: 'sweep',
        lanes,
        laneLabel: (L) => `the ${L}`,
      });
      expect(figs.map((f) => f.name)).toEqual(lanes.map((L) => `the ${L}`));
      expect(figs[0].dots).toHaveLength(1);
      for (const f of figs) {
        expect(f.cx - f.r).toBeGreaterThan(8);
        expect(f.cx + f.r).toBeLessThan(CIRCLE_BOX.w - 8);
        expect(f.cy - f.r).toBeGreaterThan(8);
        expect(f.cy + f.r + 28).toBeLessThan(CIRCLE_BOX.h);
        for (const g of figs)
          if (g !== f) expect(Math.hypot(f.cx - g.cx, f.cy - g.cy)).toBeGreaterThan(f.r + g.r + 20);
      }
    }
  });
});

describe('drawCircle, two bars to a turn', () => {
  it('counts both bars, by their beats', () => {
    const f = drawCircle([], M44, { layout: 'one', playhead: 'sweep', bars: 2 })[0];
    expect(f.counts.map((t) => t.text)).toEqual([...'12341234']);
    expect(f.ticks).toHaveLength(32);
  });
});

describe('drawCircle, every way', () => {
  it('names each moving thing in a circle once', () => {
    for (const layout of CIRCLE_LAYOUTS)
      for (const playhead of CIRCLE_PLAYHEADS)
        for (const f of drawCircle([hit('h', 0), hit('k', 0.5)], M44, { layout, playhead })) {
          const keys = f.movers.map((m) => m.key);
          expect(new Set(keys).size).toBe(keys.length);
        }
  });
});
