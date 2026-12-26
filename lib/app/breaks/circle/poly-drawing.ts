import {
  CIRCLE_BOX,
  type CircleDot,
  type CircleFigure,
  type CircleMover,
  type CircleStream,
  type Point,
  bounceAt,
  gapAfter,
  joinPath,
  onCircle,
  round2,
  sweepMover,
} from '@/lib/app/breaks/circle/drawing';
import type { CircleHit } from '@/lib/app/breaks/circle/hits';
import type { PolyTone } from '@/lib/app/breaks/circle/poly';
import type { Poly } from '@/lib/app/breaks/types';

/**
 * A polyrhythm drawn (Phase 17-b): its two rhythms as shapes inside one
 * circle, each run round by a ball that is on a corner as that pulse sounds,
 * or as two balls bouncing.
 */
export const POLY_DRAWINGS = ['shapes', 'balls'] as const;
export type PolyDrawing = (typeof POLY_DRAWINGS)[number];

/** Pulse first, so the shape set against it lies over it. */
const TONES: PolyTone[] = ['pulse', 'cross'];

/**
 * Where a ball running along the straight lines between `times` is at `at`:
 * at a corner as each is struck, and part of the way along the side between
 * them. One corner alone is a ball that waits there.
 */
export function alongAt(
  cx: number,
  cy: number,
  r: number,
  times: readonly number[],
  at: number
): Point {
  if (!times.length) return onCircle(cx, cy, r, at);
  let i = times.length - 1;
  for (let j = 0; j < times.length; j++) if (times[j] <= at + 1e-9) i = j;
  if (times[0] > at + 1e-9) i = times.length - 1;
  const since = (((at - times[i]) % 1) + 1) % 1;
  const u = Math.min(1, since / gapAfter(times, i));
  const [x0, y0] = onCircle(cx, cy, r, times[i]);
  const [x1, y1] = onCircle(cx, cy, r, times[(i + 1) % times.length]);
  return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
}

/** More corners than this, and they are not numbered: the numbers would run together. */
const MAX_NUMBERED = 9;
/** Nearer than this, two corners are the one moment. */
const SAME = 1e-3;

export function drawPoly(
  hits: readonly CircleHit[],
  shapes: Record<PolyTone, number[]>,
  poly: Pick<Poly, 'cross' | 'pulse'>,
  opts: {
    drawing: PolyDrawing;
    /** The turn's length, in steps. */
    steps: number;
    /** Reduced motion: the hand steps round, and no ball runs or bounces. */
    still?: boolean;
  }
): CircleFigure[] {
  const cx = CIRCLE_BOX.w / 2;
  const cy = CIRCLE_BOX.h / 2;
  const r = 228;
  const bouncing = opts.drawing === 'balls' && !opts.still;
  const tones = TONES.filter((t) => shapes[t].length);

  /* A corner is where its note sounds, so a ball lands with the sound though
     swing has moved it off the pulse: the nearest hit within half a step. */
  const near = (tone: PolyTone, t: number) =>
    hits.find((h) => poly[tone].includes(h.lane) && Math.abs(h.at - t) * opts.steps < 0.5);
  const times = (tone: PolyTone) =>
    shapes[tone].map((t) => ((near(tone, t)?.at ?? t) + 1) % 1).sort((a, b) => a - b);

  const streams = tones.map((ink): CircleStream => {
    const own = times(ink);
    return {
      key: ink,
      ink,
      times: own,
      path: joinPath(bouncing ? 'bounce' : 'sweep', cx, cy, r, own),
      filled: !bouncing,
    };
  });

  /* Seven bars of sixteenths is a hit every 13 units of rim: the dots shrink
     to stay apart. */
  const scale = Math.max(0.5, Math.min(1, 32 / opts.steps));
  const dots = hits.map((h, i): CircleDot => {
    const ink = poly.cross.includes(h.lane)
      ? 'cross'
      : poly.pulse.includes(h.lane)
        ? 'pulse'
        : h.lane;
    // a note that lands on a corner of its own shape is what the shape is made of
    const corner =
      (ink === 'cross' || ink === 'pulse') &&
      shapes[ink].some((t) => Math.abs(t - h.at) * opts.steps < 0.5);
    const size = !corner ? 5 : ink === 'pulse' ? 15 : 9.5;
    const [x, y] = onCircle(cx, cy, r, h.at);
    return {
      key: `${h.lane}:${i}`,
      lane: h.lane,
      ink,
      at: h.at,
      x: round2(x),
      y: round2(y),
      r: round2(size * scale),
      look: 'solid',
    };
  });
  dots.sort((a, b) => b.r - a.r);

  const counts: CircleFigure['counts'] = [];
  for (const ink of TONES) {
    if (shapes[ink].length > MAX_NUMBERED) continue;
    shapes[ink].forEach((t, k) => {
      const shared = shapes[ink === 'cross' ? 'pulse' : 'cross'].some(
        (o) => Math.abs(o - t) < SAME
      );
      // the moment they share is numbered once, in neither's colour
      if (shared && ink === 'cross' && shapes.pulse.length <= MAX_NUMBERED) return;
      const [x, y] = onCircle(cx, cy, r + 33, t);
      counts.push({
        x: round2(x),
        y: round2(y),
        text: String(k + 1),
        beat: true,
        ink: shared ? 'plain' : ink,
      });
    });
  }

  const balls = opts.still
    ? []
    : streams.map((s): CircleMover => ({
        key: s.key,
        kind: 'ball',
        ink: s.ink,
        r: 9,
        at: (t) => (bouncing ? bounceAt : alongAt)(cx, cy, r, s.times, t),
      }));
  return [
    {
      key: 'poly',
      limb: null,
      cx,
      cy,
      r,
      scale: 1,
      ticks: [],
      counts,
      streams,
      dots,
      movers: bouncing ? balls : [sweepMover('now', cx, cy, r, 21), ...balls],
    },
  ];
}
