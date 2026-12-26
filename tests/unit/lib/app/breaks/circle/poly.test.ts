/**
 * A polyrhythm's shapes: held to the whole library, since what they must be is
 * what each entry is called.
 */

import { describe, expect, it } from 'vitest';

import { turnHits } from '@/lib/app/breaks/circle/hits';
import { polyNames, polyShapes, polyTurnSteps, turnWords } from '@/lib/app/breaks/circle/poly';
import {
  POLY_DRAWINGS,
  type PolyDrawing,
  drawPoly,
  flowers,
} from '@/lib/app/breaks/circle/poly-drawing';
import { CIRCLE_BOX, type CircleFigure, alongAt, onCircle } from '@/lib/app/breaks/circle/drawing';
import { reducePattern } from '@/lib/app/breaks/layers';
import { patternFromPacked } from '@/lib/app/breaks/share';
import { clonePattern, patSteps } from '@/lib/app/breaks/pattern';
import type { Pattern, Poly } from '@/lib/app/breaks/types';
import { testPolyrhythms } from '@/tests/helpers/catalogue';

type PolyPattern = Pattern & { poly: Poly };
const LIBRARY = testPolyrhythms()
  .entries.map((e) => ({ title: e.title, pat: patternFromPacked(e.doc) }))
  .filter((e): e is { title: string; pat: PolyPattern } => !!e.pat.poly);

const named = (title: string) => {
  const hit = LIBRARY.find((e) => e.title.startsWith(title));
  if (!hit) throw new Error(`no entry ${title}`);
  return hit.pat;
};
const shapesOf = (p: PolyPattern) =>
  polyShapes(p, p.poly, { from: 0, steps: polyTurnSteps(p, p.poly) });
const corners = (p: PolyPattern) => {
  const s = shapesOf(p);
  return [s.cross.length, s.pulse.length];
};

describe('the library', () => {
  it('has polyrhythms to hold this to', () => {
    expect(LIBRARY.length).toBeGreaterThan(25);
  });

  it.each(LIBRARY.map((e) => [e.title, e.pat] as const))(
    'draws %s as two shapes that start together',
    (_, p) => {
      const { cross, pulse } = shapesOf(p);
      expect(cross.length).toBeGreaterThan(1);
      expect(pulse.length).toBeGreaterThan(1);
      expect(cross[0]).toBeCloseTo(0, 9);
      expect(pulse[0]).toBeCloseTo(0, 9);
      for (const t of [...cross, ...pulse]) expect(t).toBeLessThan(1);
    }
  );

  it('gives a cross-rhythm as many corners as its name says, or that many to each beat', () => {
    for (const { title, pat } of LIBRARY) {
      const m = /^(\d+):(\d+)$/.exec(pat.poly.ratio);
      if (!m || pat.poly.device === 'grouping') continue;
      const [n, against] = corners(pat);
      // quintuplet sixteenths are 5 to a beat, over four of them
      if (/uplet 16ths/.test(title)) expect([n, against], title).toEqual([Number(m[1]) * 4, 4]);
      else expect([n, against], title).toEqual([Number(m[1]), Number(m[2])]);
    }
  });

  it('puts a hit on every corner of a cross-rhythm', () => {
    for (const { title, pat } of LIBRARY) {
      if (pat.poly.device !== 'cross-rhythm') continue;
      const turn = { from: 0, steps: polyTurnSteps(pat, pat.poly) };
      const hits = turnHits(pat, turn, { swing: 0, feel: 0 });
      const shapes = polyShapes(pat, pat.poly, turn);
      for (const tone of ['cross', 'pulse'] as const)
        for (const t of shapes[tone])
          expect(
            hits.some((h) => pat.poly[tone].includes(h.lane) && Math.abs(h.at - t) < 1e-6),
            `${title} ${tone} at ${t}`
          ).toBe(true);
    }
  });
});

describe('once round', () => {
  it('is one cycle, however long', () => {
    const words = (title: string) => {
      const p = named(title);
      return turnWords(p, polyTurnSteps(p, p.poly));
    };
    expect(words('3:2, hands')).toBe('2 beats');
    expect(words('3:4, quarter-note')).toBe('1 bar');
    expect(words('Threes of sixteenths')).toBe('3 bars');
    expect(words('Son clave')).toBe('2 bars');
  });

  it('sets a 3/4 against 4/4 by their downbeats: four to three', () => {
    expect(corners(named('3/4 on the hats'))).toEqual([4, 3]);
    expect(corners(named('7/8 on the cowbell'))).toEqual([8, 7]);
  });

  it('draws a bell by its strokes', () => {
    const p = named('The standard bell');
    expect(corners(p)).toEqual([7, 4]);
  });

  it('is the same at every layer, which bring in a shape at a time', () => {
    const p = named('3:2, hands');
    const turn = { from: 0, steps: polyTurnSteps(p, p.poly) };
    const at = (level: number) => {
      const s = polyShapes(reducePattern(p, level), p.poly, turn);
      return [s.cross.length, s.pulse.length];
    };
    expect([at(1), at(2), at(3)]).toEqual([
      [0, 2],
      [3, 0],
      [3, 2],
    ]);
  });

  it('draws a pulse nobody plays from the ratio, and never goes past the pattern', () => {
    const p = named('3:4, quarter-note');
    const alone: Poly = { ...p.poly, pulse: [] };
    expect(polyShapes(p, alone, { from: 0, steps: 24 }).pulse).toEqual([0, 0.25, 0.5, 0.75]);
    const cut = { ...named('Threes of sixteenths') };
    cut.bars = cut.bars.slice(0, 1);
    expect(polyTurnSteps(cut, cut.poly)).toBe(patSteps(cut));
  });
});

describe('a study somebody has edited', () => {
  it('keeps its shapes and its turn when a pulse note goes, or an extra one comes', () => {
    const p = clonePattern(named('3:4, quarter-note')) as PolyPattern;
    p.bars[0].k[6] = 0;
    expect(corners(p)).toEqual([3, 4]);
    p.bars[0].k[6] = 1;
    p.bars[0].k[8] = 1;
    expect(corners(p)).toEqual([3, 4]);
    const half = clonePattern(named('3:2, ride over kick')) as PolyPattern;
    half.bars[0].k[6] = 0;
    expect(polyTurnSteps(half, half.poly)).toBe(12);
    expect(corners(half)).toEqual([3, 2]);
  });

  it('does not count out a ratio nobody could play', () => {
    const p = clonePattern(named('3:4, quarter-note')) as PolyPattern;
    p.poly = { ...p.poly, ratio: '3:99999999' };
    // the meter's own beats instead
    expect(corners(p)).toEqual([3, 4]);
    p.poly = { ...p.poly, ratio: '3:0' };
    expect(corners(p)).toEqual([3, 4]);
  });

  it('puts corners only where there is something left to play', () => {
    const p = named('Threes of sixteenths');
    const s = polyShapes(p, p.poly, { from: 32, steps: 16 });
    expect(s.cross).toHaveLength(5);
    expect(s.pulse).toHaveLength(4);
  });
});

describe('polyNames', () => {
  it('names each rhythm and what plays it', () => {
    const names = (title: string) => {
      const p = named(title);
      const n = polyNames(p, p.poly);
      return [n.cross.name, n.cross.on, n.pulse.name, n.pulse.on];
    };
    expect(names('3:2, hands')).toEqual(['3', 'Floor tom', '2', 'Snare']);
    expect(names('3/4 on the hats')).toEqual(
      ['3/4', 'Hi-hat', '4/4', 'Snare, Kick'].map((s) =>
        s === 'Snare, Kick' ? expect.stringMatching(/Kick/) : s
      )
    );
  });
});

describe('drawPoly', () => {
  const p = named('3:2, hands');
  const turn = { from: 0, steps: 12 };
  const hits = turnHits(p, turn, { swing: 0, feel: 0 });
  const draw = (drawing: 'shapes' | 'star', still = false) =>
    drawPoly(hits, polyShapes(p, p.poly, turn), p.poly, { drawing, steps: 12, still })[0];

  it('runs a ball round each shape, on a corner as its pulse sounds', () => {
    const f = draw('shapes');
    const ball = (key: string) => f.movers.find((m) => m.key === key)!;
    for (const [key, t] of [
      ['cross', 1 / 3],
      ['cross', 2 / 3],
      ['pulse', 1 / 2],
    ] as const) {
      const [x, y] = ball(key).at(t);
      const [ex, ey] = onCircle(f.cx, f.cy, f.r, t);
      expect([x, y]).toEqual([expect.closeTo(ex, 6), expect.closeTo(ey, 6)]);
    }
    // halfway along a side it is on the straight line, inside the rim
    const [x, y] = ball('cross').at(1 / 6);
    expect(Math.hypot(x - f.cx, y - f.cy)).toBeCloseTo(f.r / 2, 6);
    expect(f.movers.map((m) => m.kind)).toEqual(['ring', 'ball', 'ball']);
  });

  it('moves a corner to where swing puts its note, so the ball lands as it sounds', () => {
    const late = hits.map((h) => (h.lane === 't3' && h.at > 0.5 ? { ...h, at: h.at + 0.02 } : h));
    const f = drawPoly(late, polyShapes(p, p.poly, turn), p.poly, {
      drawing: 'star',
      steps: 12,
    })[0];
    expect(f.streams.find((s) => s.key === 'cross')?.times).toEqual([
      0,
      expect.closeTo(1 / 3, 9),
      expect.closeTo(2 / 3 + 0.02, 9),
    ]);
    const [x, y] = f.movers.find((m) => m.key === 'cross')!.at(2 / 3 + 0.02);
    expect(Math.hypot(x - f.cx, y - f.cy)).toBeCloseTo(f.r, 6);
  });

  it('takes the note written on the pulse however hard it is swung, not one swung next to it', () => {
    const q = named('Threes of sixteenths');
    const all = { from: 0, steps: 48 };
    const swung = turnHits(q, all, { swing: 100, feel: 0 });
    const f = drawPoly(swung, polyShapes(q, q.poly, all), q.poly, {
      drawing: 'star',
      steps: 48,
    })[0];
    const cross = f.streams.find((s) => s.key === 'cross')!.times.map((t) => t * 48);
    expect(cross.slice(0, 3)).toEqual([0, 3.66, 6].map((t) => expect.closeTo(t, 6)));
    // and only the accents are corners: 16 of the snare's 48
    const big = Math.max(...f.dots.filter((d) => d.ink === 'cross').map((d) => d.r));
    expect(f.dots.filter((d) => d.ink === 'cross' && d.r === big)).toHaveLength(16);
  });

  it('bounces them under Star, and moves neither under reduced motion', () => {
    expect(draw('star').movers.map((m) => m.kind)).toEqual(['ball', 'ball']);
    expect(draw('star').streams[0].path).not.toBe(draw('shapes').streams[0].path);
    expect(draw('star', true).movers.map((m) => m.kind)).toEqual(['ring']);
  });

  it('numbers each rhythm’s pulses, the one they share once', () => {
    expect(draw('shapes').counts.map((n) => [n.text, n.ink])).toEqual([
      ['1', undefined],
      ['2', 'pulse'],
      ['2', 'cross'],
      ['3', 'cross'],
    ]);
  });

  it('shows both hits where the rhythms meet', () => {
    const top = draw('shapes').dots.filter((d) => d.at === 0);
    expect(top.map((d) => d.ink)).toEqual(['pulse', 'cross']);
    expect(top[0].r).toBeGreaterThan(top[1].r + 2);
  });
});

describe('drawPoly, how hard a note is struck', () => {
  const p = named('3:2, hands');
  const turn = { from: 0, steps: 12 };
  const hits = turnHits(p, turn, { swing: 0, feel: 0 });
  /** The snare's dot on the second pulse, struck as `value`. */
  const struck = (drawing: PolyDrawing, value: number) =>
    drawPoly(
      hits.map((h) => (h.lane === 's' && h.at === 0.5 ? { ...h, value } : h)),
      polyShapes(p, p.poly, turn),
      p.poly,
      { drawing, steps: 12 }
    )
      .flatMap((f) => f.dots)
      .find((d) => d.lane === 's' && d.at === 0.5)!;

  it.each(['shapes', 'side', 'star', 'balls'] as const)(
    'draws a ghost hollow and an accent larger under %s, a pulse still a pulse’s size',
    (drawing) => {
      const [ghost, plain, accent] = [1, 2, 3].map((v) => struck(drawing, v));
      expect([ghost.look, plain.look, accent.look]).toEqual(['ring', 'solid', 'solid']);
      expect(ghost.r).toBe(plain.r);
      expect(accent.r).toBeGreaterThan(plain.r * 1.2);
    }
  );

  it('draws a ghost struck with a full hit of its rhythm as the full hit, whichever comes first', () => {
    const ghost = { ...hits.find((h) => h.lane === 's' && h.at === 0.5)!, value: 1 };
    const kick = { ...ghost, lane: 'k' as const };
    const both = { cross: p.poly.cross, pulse: ['s', 'k'] as Poly['pulse'] };
    for (const pair of [
      [ghost, kick],
      [kick, ghost],
    ])
      for (const drawing of ['shapes', 'side', 'star', 'balls', 'bars'] as const) {
        const dots = drawPoly(pair, polyShapes(p, p.poly, turn), both, { drawing, steps: 12 });
        const looks = dots.flatMap((f) => f.dots).map((d) => d.look);
        expect(looks.length, drawing).toBeGreaterThan(0);
        expect(new Set(looks), drawing).toEqual(new Set(['solid']));
      }
  });

  it('tells none apart under Flower, where every hit is in the one place', () => {
    const dots = [1, 2, 3].map((v) => struck('flower', v));
    expect(dots.map((d) => [d.r, d.look])).toEqual([1, 2, 3].map(() => [10, 'solid']));
  });

  it('draws a ghost’s block hollow under Bars', () => {
    expect(struck('bars', 1)).toMatchObject({ look: 'ring', box: expect.anything() });
    expect(struck('bars', 2).look).toBe('solid');
  });
});

describe('drawPoly, a dozen corners or more', () => {
  it('gives the pulse a smaller circle of its own, and everything on it', () => {
    const q = named('Threes of sixteenths');
    const all = { from: 0, steps: 48 };
    const hits = turnHits(q, all, { swing: 0, feel: 0 });
    const f = drawPoly(hits, polyShapes(q, q.poly, all), q.poly, {
      drawing: 'shapes',
      steps: 48,
    })[0];
    expect(f.rims).toHaveLength(2);
    const out = (x: number, y: number) => Math.hypot(x - f.cx, y - f.cy);
    for (const d of f.dots) expect(out(d.x, d.y)).toBeCloseTo(f.rims[d.ink === 'pulse' ? 1 : 0], 0);
    const [x, y] = f.movers.find((m) => m.key === 'pulse')!.at(0);
    expect(out(x, y)).toBeCloseTo(f.rims[1], 6);
  });
});

describe('alongAt', () => {
  it('waits on a lone corner, and carries on over the top', () => {
    expect(alongAt(0, 0, 10, [0], 0.7)).toEqual([expect.closeTo(0, 9), expect.closeTo(-10, 9)]);
    const [x, y] = alongAt(0, 0, 10, [0.25, 0.75], 0);
    expect(Math.hypot(x, y)).toBeCloseTo(0, 9);
  });
});

describe('drawPoly, the other ways (17-d)', () => {
  const p = named('3:2, ride over kick');
  const turn = { from: 0, steps: polyTurnSteps(p, p.poly) };
  const shapes = polyShapes(p, p.poly, turn);
  const hits = turnHits(p, turn, { swing: 0, feel: 0 });
  const draw = (drawing: PolyDrawing, over: { still?: boolean; cross?: number[] } = {}) =>
    drawPoly(hits, { ...shapes, ...(over.cross && { cross: over.cross }) }, p.poly, {
      drawing,
      steps: turn.steps,
      still: over.still,
      names: { cross: '3', pulse: '2' },
    });
  const mover = (f: CircleFigure, key: string) => f.movers.find((m) => m.key === key)!;

  it('puts a circle each side by side, a ball on a corner as its pulse sounds', () => {
    const figs = draw('side');
    expect(figs.map((f) => f.name)).toEqual(['3', '2']);
    expect(figs.map((f) => f.streams[0].times.length)).toEqual([3, 2]);
    figs.forEach((f) =>
      f.streams[0].times.forEach((t) => {
        const [x, y] = mover(f, f.key).at(t);
        const [a, b] = onCircle(f.cx, f.cy, f.r, t);
        expect(x).toBeCloseTo(a, 6);
        expect(y).toBeCloseTo(b, 6);
      })
    );
  });

  it('lands each ball on its floor as its pulse sounds, and higher for a longer wait', () => {
    const [three, two] = draw('balls');
    const top = (f: CircleFigure) =>
      Math.min(...Array.from({ length: 100 }, (_, i) => mover(f, f.key).at(i / 100)[1]));
    for (const f of [three, two]) {
      const ball = mover(f, f.key);
      for (const t of f.streams[0].times) expect(ball.at(t)[1] + ball.r).toBeCloseTo(f.cy - 7, 6);
    }
    expect(two.cy - top(two)).toBeGreaterThan(three.cy - top(three));
    // on the way along together
    expect(mover(three, 'cross').at(0.4)[0]).toBeCloseTo(mover(two, 'pulse').at(0.4)[0], 6);
  });

  it('gives Bars a block a pulse, as long as the wait for the next, under one line', () => {
    const [f] = draw('bars');
    const wide = (ink: string) => f.blocks!.filter((b) => b.ink === ink).map((b) => b.w);
    expect(wide('cross')).toHaveLength(3);
    expect(wide('pulse')).toHaveLength(2);
    expect(wide('pulse')[0] / wide('cross')[0]).toBeCloseTo(1.5, 1);
    expect(f.dots.filter((d) => d.box)).toHaveLength(5);
    const line = mover(f, 'now');
    f.blocks!.forEach((b) => {
      const t = (b.x - 20) / 560;
      expect(line.at(t)[0]).toBeCloseTo(b.x, 1);
    });
    if (typeof line.pivot !== 'function') throw new Error('the line stands on itself');
    expect(line.pivot(0.3)[0]).toBe(line.at(0.3)[0]);
  });

  it('draws a petal for every pulse of both, a ball at the top as each sounds', () => {
    const [f] = draw('flower');
    for (const tone of ['cross', 'pulse'] as const)
      for (const t of shapes[tone]) {
        const [x, y] = mover(f, tone).at(t);
        expect(x).toBeCloseTo(f.cx, 6);
        expect(y).toBeLessThan(f.cy - 200);
      }
    // the tip is furthest out once a petal
    const out = Array.from({ length: 1000 }, (_, i) => {
      const [x, y] = mover(f, 'tip').at(i / 1000);
      return Math.hypot(x - f.cx, y - f.cy);
    });
    const peaks = out.filter((d, i) => d >= out.at(i - 1)! && d > out[(i + 1) % out.length]);
    expect(peaks).toHaveLength(5);
  });

  it('offers a flower only to two different, even rhythms with room for the petals', () => {
    expect(flowers(shapes)).toBe(true);
    expect(flowers({ cross: [0, 0.5], pulse: [0, 0.5] })).toBe(false);
    expect(flowers({ cross: [0, 0.3, 0.6], pulse: [0, 0.5] })).toBe(false);
    expect(flowers({ cross: [], pulse: [0, 0.5] })).toBe(false);
    const even = (n: number) => Array.from({ length: n }, (_, i) => i / n);
    expect(flowers({ cross: even(16), pulse: even(12) })).toBe(false);
    // six against four is three against two, twice round
    expect(flowers({ cross: even(6), pulse: even(4) })).toBe(false);
    expect(flowers({ cross: even(6), pulse: even(3) })).toBe(false);
    expect(flowers({ cross: even(5), pulse: even(4) })).toBe(true);
    // one of them unticked leaves no flower: the shape that is left
    expect(draw('flower', { cross: [] })[0].key).toBe('poly');
  });

  it('lays a small dot over a large one it lands with, wherever they are drawn', () => {
    const q = named('3:2 over the hat foot');
    const all = { from: 0, steps: polyTurnSteps(q, q.poly) };
    const own = turnHits(q, all, { swing: 0, feel: 0 });
    for (const drawing of ['shapes', 'side', 'balls'] as const) {
      const figs = drawPoly(own, polyShapes(q, q.poly, all), q.poly, { drawing, steps: all.steps });
      const f = figs.find((x) => x.dots.some((d) => d.ink === 'k'))!;
      const kick = f.dots.findIndex((d) => d.ink === 'k');
      const under = f.dots.filter((d) => d.x === f.dots[kick].x && d.y === f.dots[kick].y);
      expect(under.length).toBeGreaterThan(1);
      expect(under.at(-1)!.r).toBe(Math.min(...under.map((d) => d.r)));
    }
  });

  it('has nothing in the air under reduced motion', () => {
    for (const drawing of POLY_DRAWINGS)
      for (const f of draw(drawing, { still: true }))
        expect(f.movers.map((m) => m.key)).toEqual(['now']);
  });

  it('keeps every study inside the box, both rhythms or neither, in every drawing', () => {
    const { w, h } = CIRCLE_BOX;
    for (const e of testPolyrhythms().entries) {
      const q = patternFromPacked(e.doc);
      if (!q.poly) continue;
      const all = { from: 0, steps: polyTurnSteps(q, q.poly) };
      const s = polyShapes(q, q.poly, all);
      const own = turnHits(q, all, { swing: 60, feel: 100 });
      for (const drawing of POLY_DRAWINGS)
        for (const given of [s, { cross: [], pulse: [] }])
          for (const f of drawPoly(own, given, q.poly, { drawing, steps: all.steps })) {
            const keys = f.movers.map((m) => m.key);
            expect(new Set(keys).size).toBe(keys.length);
            const points = [
              ...f.dots.map((d) => [d.x, d.y]),
              ...[0, 0.13, 0.5, 0.99].flatMap((t) => f.movers.map((m) => m.at(t))),
              ...(f.blocks ?? []).flatMap((b) => [
                [b.x, b.y],
                [b.x + b.w, b.y + b.h],
              ]),
            ];
            for (const [x, y] of points) {
              expect(x).toBeGreaterThan(0);
              expect(x).toBeLessThan(w);
              expect(y).toBeGreaterThan(0);
              expect(y).toBeLessThan(h);
            }
          }
    }
  });
});
