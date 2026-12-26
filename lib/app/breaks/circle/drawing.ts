import type { CircleHit } from '@/lib/app/breaks/circle/hits';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { LANE_ORDER } from '@/lib/app/breaks/lanes';
import { countLabelsOf, isGroupStart, stepsOf } from '@/lib/app/breaks/meter';
import type { LaneKey, Meter } from '@/lib/app/breaks/types';

/**
 * The circle view's geometry (Phase 17): a bar's hits as circles, dots and
 * lines, in the units of {@link CIRCLE_BOX}. No DOM and no colours, so it is
 * tested as numbers; `circle-canvas.tsx` draws it and moves what moves.
 *
 * Time is a turn: 0 at the top, clockwise, 1 at the top again.
 */

/** One circle with everything on it, or one for each hand and foot. */
export const CIRCLE_LAYOUTS = ['one', 'limbs'] as const;
export type CircleLayout = (typeof CIRCLE_LAYOUTS)[number];

/** A dot sweeping round the rim, or a ball a drum bouncing from hit to hit. */
export const CIRCLE_PLAYHEADS = ['sweep', 'bounce'] as const;
export type CirclePlayhead = (typeof CIRCLE_PLAYHEADS)[number];

/** The drawing's own size; the page scales it. */
export const CIRCLE_BOX = { w: 600, h: 560 } as const;

export type Point = [x: number, y: number];

const TAU = Math.PI * 2;
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The point `at` of the way round a circle, clockwise from the top. */
export function onCircle(cx: number, cy: number, r: number, at: number): Point {
  return [cx + r * Math.sin(at * TAU), cy - r * Math.cos(at * TAU)];
}

/** From hit `i` to the one after it, round the top if it is the last. One hit alone is a whole turn. */
export function gapAfter(times: readonly number[], i: number): number {
  return i + 1 < times.length ? times[i + 1] - times[i] : 1 - times[i] + times[0];
}

/** How far in from the rim a bounce over `gap` of a turn goes: a longer wait, a bigger bounce. */
function bounceDepth(gap: number): number {
  return Math.min(0.6, 2.4 * gap);
}

/** `u` of the way through a bounce that leaves the rim at `from` and lands `gap` later. */
function bouncePoint(
  cx: number,
  cy: number,
  r: number,
  from: number,
  gap: number,
  u: number
): Point {
  return onCircle(cx, cy, r * (1 - bounceDepth(gap) * 4 * u * (1 - u)), from + u * gap);
}

/**
 * Where a ball bouncing between `times` (in order) is at `at`: on the rim at
 * each hit, and in toward the centre between them.
 */
export function bounceAt(
  cx: number,
  cy: number,
  r: number,
  times: readonly number[],
  at: number
): Point {
  if (!times.length) return onCircle(cx, cy, r, at);
  let i = times.length - 1;
  for (let j = 0; j < times.length; j++) if (times[j] <= at + 1e-9) i = j;
  // before the first hit, the ball is still on its way from the last
  if (times[0] > at + 1e-9) i = times.length - 1;
  const gap = gapAfter(times, i);
  const since = (((at - times[i]) % 1) + 1) % 1;
  return bouncePoint(cx, cy, r, times[i], gap, Math.min(1, since / gap));
}

/** The ring round the rim that marks now, and the hand that points at it. */
export function sweepMover(key: string, cx: number, cy: number, r: number, size = 21): CircleMover {
  return {
    key,
    kind: 'ring',
    ink: 'plain',
    r: size,
    at: (t) => onCircle(cx, cy, r, t),
    pivot: [cx, cy],
  };
}

/** The lines that join a drum's hits: a polygon under Sweep, the balls' own arcs under Bounce. */
export function joinPath(
  playhead: CirclePlayhead,
  cx: number,
  cy: number,
  r: number,
  times: readonly number[]
): string {
  const bounce = playhead === 'bounce';
  if (times.length < (bounce ? 1 : 2)) return '';
  const points: Point[] = bounce
    ? times.flatMap((t, i) => {
        const gap = gapAfter(times, i);
        const n = Math.max(8, Math.round(gap * 80));
        return Array.from({ length: n }, (_, j) => bouncePoint(cx, cy, r, t, gap, j / n));
      })
    : times.map((t) => onCircle(cx, cy, r, t));
  return `M${points.map(([x, y]) => `${round2(x)} ${round2(y)}`).join('L')}Z`;
}

/** How a hit is drawn: a disc, a ring (a ghost, an open hat), or a disc crossed (a cross-stick). */
export type DotLook = 'solid' | 'ring' | 'cross';

/** What colours a mark: a lane's own colour, one of a polyrhythm's two rhythms', the playhead's brass, or none. */
export type Ink = LaneKey | 'cross' | 'pulse' | 'now' | 'plain';

export interface CircleDot {
  key: string;
  lane: LaneKey;
  ink: Ink;
  /** When it sounds, as {@link CircleHit.at}. */
  at: number;
  x: number;
  y: number;
  r: number;
  look: DotLook;
}

/** The hits one line joins and one ball bounces between. */
export interface CircleStream {
  key: string;
  /** Its colour; plain for a limb's, which may play several drums. */
  ink: Ink;
  /** Each moment it is struck, once, in order. */
  times: number[];
  path: string;
  /** A shape to see as one, its inside tinted too. */
  filled?: boolean;
}

/** Something that moves with the music: where it is at any point of the turn. */
export interface CircleMover {
  key: string;
  /** The ring that marks now, or a ball a stream is played by. */
  kind: 'ring' | 'ball';
  ink: Ink;
  r: number;
  at: (turn: number) => Point;
  /** Where the hand that points at it turns, if it has one. */
  pivot?: Point;
}

export interface CircleFigure {
  key: string;
  /** The limb it is for, on a circle of its own. */
  limb: Limb | null;
  cx: number;
  cy: number;
  r: number;
  /** How large its marks are drawn, against the one big circle's. */
  scale: number;
  ticks: { x: number; y: number; beat: boolean }[];
  counts: { x: number; y: number; text: string; beat: boolean; ink?: Ink }[];
  streams: CircleStream[];
  dots: CircleDot[];
  movers: CircleMover[];
}

/**
 * A dot's radius on the shared rim, the drums drawn underneath largest. No two
 * are alike: any two drums can be struck together, and the smaller then sits
 * inside the larger rather than over it.
 */
const ON_ONE: Record<LaneKey, number> = {
  k: 18,
  c: 16,
  t3: 14.4,
  t2: 13,
  t1: 11.8,
  s: 10.6,
  r: 8.2,
  hf: 6.8,
  h: 5.4,
  p1: 4,
  p2: 2.8,
};
/** A dot's radius where only one limb's hits share the rim. */
const ON_ITS_OWN = 11;

/** What a value looks like: only the ones a drummer plays differently stand apart. */
function lookOf(lane: LaneKey, value: number): DotLook {
  if (lane === 's' && value === 1) return 'ring';
  if (lane === 's' && value === 4) return 'cross';
  if (lane === 'h' && value >= 3) return 'ring';
  return 'solid';
}

function radiusOf(hit: CircleHit, layout: CircleLayout, scale: number): number {
  const base = layout === 'one' ? ON_ONE[hit.lane] : ON_ITS_OWN;
  const ghost = hit.lane === 's' && hit.value === 1;
  return base * scale * (ghost ? 0.65 : 1);
}

/** More steps than this to a turn, and only the beats are counted round it. */
const MAX_COUNTED_STEPS = 24;

function figure(
  f: Pick<CircleFigure, 'key' | 'limb' | 'cx' | 'cy' | 'r'>,
  hits: readonly CircleHit[],
  meter: Meter,
  layout: CircleLayout,
  playhead: CirclePlayhead,
  bars: number
): CircleFigure {
  const { cx, cy, r } = f;
  const scale = layout === 'one' ? 1 : 0.66;
  const bar = stepsOf(meter);
  const steps = bar * bars;
  const at = (step: number, out = 0) => onCircle(cx, cy, r + out, step / steps);

  const ticks: CircleFigure['ticks'] = [];
  const counts: CircleFigure['counts'] = [];
  const labels = countLabelsOf(meter);
  for (let i = 0; i < steps; i++) {
    const label = labels[i % bar];
    const beat = (i % bar) % meter.sub === 0;
    const [x, y] = at(i);
    ticks.push({ x: round2(x), y: round2(y), beat: beat && isGroupStart(meter, i % bar) });
    if (layout !== 'one' || !(beat || (label === '+' && steps <= MAX_COUNTED_STEPS))) continue;
    const [tx, ty] = at(i, 33);
    counts.push({ x: round2(tx), y: round2(ty), text: beat ? label : '&', beat });
  }

  const streamOf = (ink: Ink, own: readonly CircleHit[]): CircleStream => {
    const times = [...new Set(own.map((h) => (h.at + 1) % 1))].sort((a, b) => a - b);
    return { key: ink, ink, times, path: joinPath(playhead, cx, cy, r, times) };
  };
  const streams =
    layout === 'one'
      ? LANE_ORDER.filter((L) => hits.some((h) => h.lane === L)).map((L) =>
          streamOf(
            L,
            hits.filter((h) => h.lane === L)
          )
        )
      : hits.length
        ? [streamOf('plain', hits)]
        : [];

  const dots = hits.map((h, i): CircleDot => {
    const [x, y] = onCircle(cx, cy, r, h.at);
    return {
      key: `${h.lane}:${i}`,
      lane: h.lane,
      ink: h.lane,
      at: h.at,
      x: round2(x),
      y: round2(y),
      r: round2(radiusOf(h, layout, scale)),
      look: lookOf(h.lane, h.value),
    };
  });
  // the largest first, so hits that land together sit inside each other and all show
  dots.sort((a, b) => b.r - a.r);
  const movers: CircleMover[] =
    playhead === 'sweep'
      ? [sweepMover(f.key, cx, cy, r, 21 * scale)]
      : streams.map((s) => ({
          key: s.key,
          kind: 'ball',
          // a limb's ball is no one drum's
          ink: s.ink === 'plain' ? 'now' : s.ink,
          r: layout === 'one' ? 8 : 6.8,
          at: (t) => bounceAt(cx, cy, r, s.times, t),
        }));
  return { ...f, scale, ticks, counts, streams, dots, movers };
}

/**
 * The bar, or `bars` of them, as it is drawn. By limb, the hands are over the feet and each is on
 * its own side, as the drummer sees them; `lefty` is a kit set up for the left
 * hand, whose leading limbs are the left ones.
 */
export function drawCircle(
  hits: readonly CircleHit[],
  meter: Meter,
  opts: { layout: CircleLayout; playhead: CirclePlayhead; lefty?: boolean; bars?: number }
): CircleFigure[] {
  const { layout, playhead, lefty, bars = 1 } = opts;
  const { w, h } = CIRCLE_BOX;
  if (layout === 'one') {
    const f = { key: 'one', limb: null, cx: w / 2, cy: h / 2, r: 228 };
    return [figure(f, hits, meter, layout, playhead, bars)];
  }
  const limbs: Limb[] = ['other', 'lead', 'hatFoot', 'kickFoot'];
  return limbs.map((limb) => {
    const right = limbSide(limb, !!lefty) === 'right';
    const foot = limb === 'kickFoot' || limb === 'hatFoot';
    const f = {
      key: limb,
      limb,
      cx: right ? w * 0.75 : w * 0.25,
      cy: foot ? h * 0.75 - 12 : h * 0.25 - 12,
      r: 108,
    };
    return figure(
      f,
      hits.filter((x) => x.limb === limb),
      meter,
      layout,
      playhead,
      bars
    );
  });
}

/** Which side of the drummer a limb is on. */
export function limbSide(limb: Limb, lefty: boolean): 'left' | 'right' {
  const leads = limb === 'lead' || limb === 'kickFoot';
  return leads !== lefty ? 'right' : 'left';
}

/** A limb by the name a drummer calls it. */
export function limbName(limb: Limb, lefty: boolean): string {
  const side = limbSide(limb, lefty) === 'right' ? 'Right' : 'Left';
  return `${side} ${limb === 'lead' || limb === 'other' ? 'hand' : 'foot'}`;
}
