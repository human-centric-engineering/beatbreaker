import {
  ACCENTED,
  type Block,
  CIRCLE_BOX,
  type CircleDot,
  type CircleFigure,
  type CircleMover,
  type CircleStream,
  type Point,
  alongAt,
  bounceAt,
  isAccent,
  isGhost,
  joinPath,
  legAt,
  onCircle,
  round2,
  stacked,
  sweepMover,
} from '@/lib/app/breaks/circle/drawing';
import type { CircleHit } from '@/lib/app/breaks/circle/hits';
import type { PolyTone } from '@/lib/app/breaks/circle/poly';
import type { Poly } from '@/lib/app/breaks/types';

/**
 * A polyrhythm drawn (Phase 17-b and 17-d): its two rhythms
 *
 * - `shapes`: as shapes inside one circle, each run round by a ball that is
 *   on a corner as that pulse sounds;
 * - `side`: the same, a circle each;
 * - `star`: as balls bouncing in from one rim, whose ways cross in a star;
 * - `balls`: as balls bouncing along two floors, left to right;
 * - `bars`: as two rows of blocks, one line crossing both;
 * - `flower`: as two arms turning against each other, one on the end of the
 *   other, whose tip draws a petal for every pulse of both. Only two even
 *   rhythms do ({@link flowers}).
 */
export const POLY_DRAWINGS = ['shapes', 'side', 'star', 'balls', 'bars', 'flower'] as const;
export type PolyDrawing = (typeof POLY_DRAWINGS)[number];

/** Drawn whatever is chosen under reduced motion (D93): those that are a picture without a ball in the air. */
export const STILL_DRAWINGS: readonly PolyDrawing[] = ['shapes', 'side', 'bars'];

/** More petals than this run into each other. */
const MAX_PETALS = 16;

const shareNone = (a: number, b: number): boolean => (b ? shareNone(b, a % b) : a === 1);

/**
 * Whether two rhythms make a flower: each evenly spaced, from the 1, and their
 * counts sharing no factor. A 6:4 is a 3:2 twice over, and its tip would go
 * twice round the same five petals.
 */
export function flowers({ cross, pulse }: Record<PolyTone, readonly number[]>): boolean {
  const even = (ts: readonly number[]) => ts.every((t, i) => Math.abs(t - i / ts.length) < SAME);
  const petals = cross.length + pulse.length;
  if (!cross.length || !pulse.length || !shareNone(cross.length, pulse.length)) return false;
  return petals <= MAX_PETALS && even(cross) && even(pulse);
}

/** Pulse first, so the shape set against it lies over it. */
const TONES: PolyTone[] = ['pulse', 'cross'];

/** More corners than this, and they are not numbered: the numbers would run together. */
const MAX_NUMBERED = 9;
/** Nearer than this, two corners are the one moment. */
const SAME = 1e-3;

/** What every drawing is made from. */
interface Parts {
  hits: readonly CircleHit[];
  /** Which rhythm a hit is in, or neither. */
  toneOf: (h: CircleHit) => PolyTone | null;
  /** Whether a hit is one of the pulses its rhythm is drawn by. */
  isPulse: (h: CircleHit) => boolean;
  /** Whether a hit is a ghost with nothing louder struck with it in its rhythm, which is one mark with it. */
  isHollow: (h: CircleHit) => boolean;
  /** When each rhythm's pulses sound, in order. */
  times: Record<PolyTone, number[]>;
  shapes: Record<PolyTone, number[]>;
  names: Record<PolyTone, string>;
  /** The marks' size: seven bars of sixteenths is a hit every 13 units of rim. */
  scale: number;
  still: boolean;
}

type Figure = Pick<CircleFigure, 'key' | 'cx' | 'cy' | 'r'> & Partial<CircleFigure>;
const figure = (f: Figure): CircleFigure => ({
  limb: null,
  rims: [],
  scale: 1,
  ticks: [],
  counts: [],
  streams: [],
  dots: [],
  movers: [],
  ...f,
});

/**
 * A hit as a disc at a place of its own. Its size says whether it is a pulse,
 * so a ghost is told by being hollow; an accent is a little larger.
 */
const disc = (
  p: Parts,
  h: CircleHit,
  i: number,
  tone: PolyTone | null,
  [x, y]: Point,
  r: number
): CircleDot => ({
  key: `${h.lane}:${i}`,
  lane: h.lane,
  ink: tone ?? h.lane,
  at: h.at,
  x: round2(x),
  y: round2(y),
  r: round2(isAccent(h.lane, h.value) ? r * ACCENTED : r),
  look: p.isHollow(h) ? 'ring' : 'solid',
});

/** The largest first, so one that lands with another lies over it and both show. */
const bySize = (a: CircleDot, b: CircleDot) => b.r - a.r;

/** The numbers 1 to n of a rhythm's pulses, unless there are too many to read. */
const numbered = (ts: readonly number[], ink: PolyTone, at: (t: number) => Point) =>
  ts.length > MAX_NUMBERED
    ? []
    : ts.map((t, k) => {
        const [x, y] = at(t);
        return { x: round2(x), y: round2(y), text: String(k + 1), beat: true, ink };
      });

/** Both rhythms in one circle: shapes, or a star of bounces. */
function together(p: Parts, bouncing: boolean): CircleFigure[] {
  const { times, shapes, toneOf } = p;
  const cx = CIRCLE_BOX.w / 2;
  const cy = CIRCLE_BOX.h / 2;
  const r = 228;
  const tones = TONES.filter((t) => shapes[t].length);
  /* Two shapes of a dozen corners both hug the rim and cannot be told apart
     there: the pulse gets a smaller circle of its own, inside. */
  const dense = TONES.some((t) => shapes[t].length > MAX_NUMBERED);
  const rimOf = (tone: PolyTone | null) => (dense && tone === 'pulse' ? r * 0.74 : r);

  const streams = tones.map((ink): CircleStream => ({
    key: ink,
    ink,
    times: times[ink],
    r: rimOf(ink),
    path: joinPath(bouncing ? 'bounce' : 'sweep', cx, cy, rimOf(ink), times[ink]),
    filled: !bouncing,
  }));
  const dots = p.hits.map((h, i): CircleDot => {
    const tone = toneOf(h);
    const size = !p.isPulse(h) ? 5 : tone === 'pulse' ? 15 : 9.5;
    return disc(p, h, i, tone, onCircle(cx, cy, rimOf(tone), h.at), size * p.scale);
  });

  const counts = TONES.flatMap((ink) => {
    const other = shapes[ink === 'cross' ? 'pulse' : 'cross'];
    const shared = shapes[ink].map((t) => other.some((o) => Math.abs(o - t) < SAME));
    return (
      numbered(shapes[ink], ink, (t) => onCircle(cx, cy, r + 33, t))
        .map((c, k) => (shared[k] ? { ...c, ink: undefined } : c))
        // the moment they share is numbered once, in neither's colour
        .filter((_, k) => !(shared[k] && ink === 'cross' && other.length <= MAX_NUMBERED))
    );
  });

  const balls = p.still
    ? []
    : streams.map((s): CircleMover => ({
        key: s.key,
        kind: 'ball',
        ink: s.ink,
        r: 9,
        at: (t) => (bouncing ? bounceAt : alongAt)(cx, cy, s.r, s.times, t),
      }));
  return [
    figure({
      key: 'poly',
      cx,
      cy,
      r,
      rims: dense ? [r, rimOf('pulse')] : [r],
      counts,
      streams,
      dots: stacked(dots),
      movers: bouncing ? balls : [sweepMover('now', cx, cy, r, 21), ...balls],
    }),
  ];
}

/* Where each has a place of its own, the rhythm against the beat is first, as
   a ratio names them, and what is in neither goes with the beat. */
const ROWS: PolyTone[] = ['cross', 'pulse'];
const rowHits = (p: Parts, row: PolyTone) =>
  p.hits
    .map((h, i) => ({ h, i, tone: p.toneOf(h) }))
    .filter(({ tone }) => (tone ?? 'pulse') === row);

/** A circle for each rhythm. */
function sideBySide(p: Parts): CircleFigure[] {
  const r = 118;
  const cy = CIRCLE_BOX.h / 2 - 16;
  return ROWS.map((row, n) => {
    const cx = CIRCLE_BOX.w * (n ? 0.75 : 0.25);
    const own = p.times[row];
    const ball: CircleMover = {
      key: row,
      kind: 'ball',
      ink: row,
      r: 8,
      at: (t) => alongAt(cx, cy, r, own, t),
    };
    return figure({
      key: row,
      name: p.names[row],
      nameY: cy + r + 52,
      nameInk: row,
      cx,
      cy,
      r,
      rims: [r],
      counts: numbered(p.shapes[row], row, (t) => onCircle(cx, cy, r + 22, t)),
      streams: own.length
        ? [
            {
              key: row,
              ink: row,
              times: own,
              r,
              path: joinPath('sweep', cx, cy, r, own),
              filled: true,
            },
          ]
        : [],
      dots: rowHits(p, row)
        .map(({ h, i, tone }) =>
          disc(p, h, i, tone, onCircle(cx, cy, r, h.at), (p.isPulse(h) ? 8.5 : 4) * p.scale)
        )
        .sort(bySize),
      movers: [sweepMover('now', cx, cy, r, 15), ...(p.still || !own.length ? [] : [ball])],
    });
  });
}

/** The rows' ends, left and right. */
const LEFT = 20;
const ACROSS = CIRCLE_BOX.w - 2 * LEFT;
const alongRow = (t: number) => LEFT + t * ACROSS;
const line = (points: readonly Point[]) =>
  points.length ? `M${points.map(([x, y]) => `${round2(x)} ${round2(y)}`).join('L')}` : '';

/** Balls bouncing along two floors: the longer the wait, the higher the bounce. */
function onFloors(p: Parts): CircleFigure[] {
  const high = 190;
  const gaps = ROWS.flatMap((row) => p.times[row].map((t) => legAt(p.times[row], t).gap));
  const longest = Math.max(...gaps, 1e-6);
  return ROWS.map((row, n) => {
    const own = p.times[row];
    const floor = n ? 512 : 236;
    const r = 11;
    const at = (t: number): Point => {
      const { gap, u } = legAt(own, t);
      const lift = high * Math.max(0.2, gap / longest);
      return [alongRow(t), floor - r - 7 - lift * 4 * u * (1 - u)];
    };
    const samples = own.length ? own.length * 24 : 0;
    return figure({
      key: row,
      cx: CIRCLE_BOX.w / 2,
      cy: floor,
      r: 0,
      name: p.names[row],
      nameY: floor - high - 20,
      nameInk: row,
      guides: [{ path: `M${LEFT} ${floor}H${LEFT + ACROSS}` }],
      counts: numbered(own, row, (t) => [alongRow(t), floor + 24]),
      streams: own.length
        ? [
            {
              key: row,
              ink: row,
              times: own,
              r: 0,
              dashed: true,
              path: line(Array.from({ length: samples + 1 }, (_, j) => at(j / samples))),
            },
          ]
        : [],
      dots: rowHits(p, row)
        .map(({ h, i, tone }) =>
          // a note ahead of the 1 sounds at the end of the turn before
          disc(
            p,
            h,
            i,
            tone,
            [alongRow(Math.max(0, h.at)), floor],
            (p.isPulse(h) ? 7.5 : 3.5) * p.scale
          )
        )
        .sort(bySize),
      movers: own.length ? [{ key: row, kind: 'ball', ink: row, r, at }] : [],
    });
  });
}

/** Two rows of blocks, a pulse each, and one line across both. */
function inRows(p: Parts): CircleFigure[] {
  const height = 104;
  const topOf = (row: PolyTone) => (row === 'cross' ? 150 : 150 + height + 14);
  const blockAt = (row: PolyTone, k: number): Block => {
    const ts = p.times[row];
    // up to the next, or the end of the turn
    const w = ((ts[k + 1] ?? 1) - ts[k]) * ACROSS;
    return {
      x: round2(alongRow(ts[k])),
      y: topOf(row),
      w: round2(Math.max(2, w - Math.min(5, w * 0.2))),
      h: height,
    };
  };
  const lit = new Set<string>();
  const dots = ROWS.flatMap((row) =>
    rowHits(p, row).flatMap(({ h, i, tone }): CircleDot[] => {
      const y = topOf(row) + height - 14;
      const at: Point = [alongRow(Math.max(0, h.at)) + 5, y];
      if (!p.isPulse(h)) return [disc(p, h, i, tone, at, 3.5 * p.scale)];
      const k = p.times[row].findIndex((t) => Math.abs(t - ((h.at + 1) % 1)) < SAME);
      // two drums on one pulse are one block
      if (k < 0 || lit.has(`${row}:${k}`)) return [];
      lit.add(`${row}:${k}`);
      return [{ ...disc(p, h, i, tone, at, 0), box: blockAt(row, k) }];
    })
  );
  // the blocks first, so what is between two pulses lies over them
  dots.sort((a, b) => Number(!!b.box) - Number(!!a.box));
  const [top, foot] = [topOf('cross') - 14, topOf('pulse') + height + 14];
  return [
    figure({
      key: 'bars',
      cx: CIRCLE_BOX.w / 2,
      cy: CIRCLE_BOX.h / 2,
      r: 0,
      blocks: ROWS.flatMap((row) => p.times[row].map((_, k) => ({ ...blockAt(row, k), ink: row }))),
      counts: ROWS.flatMap((row) =>
        numbered(p.times[row], row, (t) => [alongRow(t) + 16, topOf(row) + 20]).map((c) => ({
          ...c,
          ink: undefined,
        }))
      ),
      dots,
      movers: [
        {
          key: 'now',
          kind: 'ball',
          ink: 'now',
          r: 0,
          at: (t) => [alongRow(t), foot],
          pivot: (t) => [alongRow(t), top],
          arm: 'now',
        },
      ],
    }),
  ];
}

/**
 * Two arms, one on the end of the other. The first goes round once a pulse of
 * the rhythm against the beat, the second backwards once a beat, and a ball on
 * the rim does each one's turning: at the top as its pulse sounds.
 */
function flower(p: Parts): CircleFigure[] {
  const cx = CIRCLE_BOX.w / 2;
  const cy = CIRCLE_BOX.h / 2;
  const R = { cross: 240, pulse: 212 };
  const arm = 96;
  /* Turns since the last pulse, so an arm is at the top as each is heard,
     swung or not. */
  const round = (tone: PolyTone, t: number) =>
    (tone === 'cross' ? 1 : -1) * legAt(p.times[tone], t).u;
  const elbow = (t: number) => onCircle(cx, cy, arm, round('cross', t));
  const tip = (t: number): Point => {
    const [x, y] = elbow(t);
    return onCircle(x, y, arm, round('pulse', t));
  };
  const steps = 60 * (p.times.cross.length + p.times.pulse.length);
  const curve = line(Array.from({ length: steps }, (_, j) => tip(j / steps)));
  return [
    figure({
      key: 'flower',
      cx,
      cy,
      r: R.cross,
      guides: [
        ...ROWS.map((ink) => ({ ink, path: circlePath(cx, cy, R[ink]) })),
        { ink: 'now', path: `${curve}Z` },
      ],
      // one place each for every hit: the top, where the ball is as it sounds
      dots: p.hits.flatMap((h, i) => {
        const tone = p.toneOf(h);
        return tone && p.isPulse(h)
          ? [{ ...disc(p, h, i, tone, [cx, cy - R[tone]], 10), r: 10, look: 'solid' }]
          : [];
      }),
      movers: [
        {
          key: 'elbow',
          kind: 'ball',
          ink: 'cross',
          r: 0,
          at: elbow,
          pivot: [cx, cy],
          arm: 'cross',
        },
        { key: 'tip', kind: 'ball', ink: 'now', r: 7, at: tip, pivot: elbow, arm: 'pulse' },
        ...ROWS.map((ink): CircleMover => ({
          key: ink,
          kind: 'ball',
          ink,
          r: 8,
          at: (t) => onCircle(cx, cy, R[ink], round(ink, t)),
        })),
      ],
    }),
  ];
}

const circlePath = (cx: number, cy: number, r: number) =>
  `M${cx} ${cy - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}Z`;

export function drawPoly(
  hits: readonly CircleHit[],
  shapes: Record<PolyTone, number[]>,
  poly: Pick<Poly, 'cross' | 'pulse'>,
  opts: {
    drawing: PolyDrawing;
    /** The turn's length, in steps. */
    steps: number;
    /** What each rhythm is called, where it has a place of its own. */
    names?: Record<PolyTone, string>;
    /** Reduced motion: the hand steps round, and no ball runs or bounces. */
    still?: boolean;
  }
): CircleFigure[] {
  const toneOf = (h: CircleHit): PolyTone | null =>
    poly.cross.includes(h.lane) ? 'cross' : poly.pulse.includes(h.lane) ? 'pulse' : null;
  /** Whether a hit is the one written on a pulse, wherever swing has since put it. */
  const isOn = (h: CircleHit, t: number) => Math.abs(h.written - t) < SAME;
  /* A corner is where its note sounds, so a ball lands with the sound. */
  const timesOf = (tone: PolyTone) =>
    shapes[tone]
      .map((t) => ((hits.find((h) => toneOf(h) === tone && isOn(h, t))?.at ?? t) + 1) % 1)
      .sort((a, b) => a - b);
  const parts: Parts = {
    hits,
    toneOf,
    isPulse: (h) => {
      const tone = toneOf(h);
      return !!tone && shapes[tone].some((t) => isOn(h, t));
    },
    isHollow: (h) =>
      isGhost(h.lane, h.value) &&
      !hits.some((o) => toneOf(o) === toneOf(h) && isOn(o, h.written) && !isGhost(o.lane, o.value)),
    times: { cross: timesOf('cross'), pulse: timesOf('pulse') },
    shapes,
    names: opts.names ?? { cross: '', pulse: '' },
    scale: Math.max(0.5, Math.min(1, 32 / opts.steps)),
    still: !!opts.still,
  };
  const drawing = opts.still && !STILL_DRAWINGS.includes(opts.drawing) ? 'shapes' : opts.drawing;
  if (drawing === 'side') return sideBySide(parts);
  if (drawing === 'balls') return onFloors(parts);
  if (drawing === 'bars') return inRows(parts);
  if (drawing === 'flower' && flowers(shapes)) return flower(parts);
  return together(parts, drawing === 'star');
}
