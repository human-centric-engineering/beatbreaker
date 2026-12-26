import {
  CIRCLE_BOX,
  type CircleDot,
  type CircleFigure,
  type CircleMover,
  type CircleStream,
  alongAt,
  bounceAt,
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
  /* Two shapes of a dozen corners both hug the rim and cannot be told apart
     there: the pulse gets a smaller circle of its own, inside. */
  const dense = TONES.some((t) => shapes[t].length > MAX_NUMBERED);
  const rimOf = (tone: PolyTone | null) => (dense && tone === 'pulse' ? r * 0.74 : r);

  const toneOf = (h: CircleHit): PolyTone | null =>
    poly.cross.includes(h.lane) ? 'cross' : poly.pulse.includes(h.lane) ? 'pulse' : null;
  /** Whether a hit is the one written on a pulse, wherever swing has since put it. */
  const isOn = (h: CircleHit, t: number) => Math.abs(h.written - t) < SAME;
  /* A corner is where its note sounds, so a ball lands with the sound. */
  const times = (tone: PolyTone) =>
    shapes[tone]
      .map((t) => ((hits.find((h) => toneOf(h) === tone && isOn(h, t))?.at ?? t) + 1) % 1)
      .sort((a, b) => a - b);

  const streams = tones.map((ink): CircleStream => {
    const own = times(ink);
    return {
      key: ink,
      ink,
      times: own,
      r: rimOf(ink),
      path: joinPath(bouncing ? 'bounce' : 'sweep', cx, cy, rimOf(ink), own),
      filled: !bouncing,
    };
  });

  /* Seven bars of sixteenths is a hit every 13 units of rim: the dots shrink
     to stay apart. */
  const scale = Math.max(0.5, Math.min(1, 32 / opts.steps));
  const dots = hits.map((h, i): CircleDot => {
    const tone = toneOf(h);
    const ink = tone ?? h.lane;
    // a note on a corner of its own shape is what the shape is made of
    const corner = !!tone && shapes[tone].some((t) => isOn(h, t));
    const size = !corner ? 5 : ink === 'pulse' ? 15 : 9.5;
    const [x, y] = onCircle(cx, cy, rimOf(tone), h.at);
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
        ink: shared ? undefined : ink,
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
        at: (t) => (bouncing ? bounceAt : alongAt)(cx, cy, s.r, s.times, t),
      }));
  return [
    {
      key: 'poly',
      limb: null,
      cx,
      cy,
      r,
      rims: dense ? [r, rimOf('pulse')] : [r],
      scale: 1,
      ticks: [],
      counts,
      streams,
      dots,
      movers: bouncing ? balls : [sweepMover('now', cx, cy, r, 21), ...balls],
    },
  ];
}
