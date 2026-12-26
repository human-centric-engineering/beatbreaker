import type { CircleHit } from '@/lib/app/breaks/circle/hits';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { LANE_ORDER, LANE_VALUES } from '@/lib/app/breaks/lanes';
import { countLabelsOf, isGroupStart, stepsOf } from '@/lib/app/breaks/meter';
import type { LaneKey, Meter } from '@/lib/app/breaks/types';

/**
 * The circle view's geometry (Phase 17): a bar's hits as circles, dots and
 * lines, in the units of {@link CIRCLE_BOX}. No DOM and no colours, so it is
 * tested as numbers; `circle-canvas.tsx` draws it and moves what moves.
 *
 * Time is a turn: 0 at the top, clockwise, 1 at the top again.
 */

/**
 * One circle with everything on it; a ring a drum, one inside another; or a
 * circle each for the hands and feet, or for the drums.
 */
export const CIRCLE_LAYOUTS = ['one', 'rings', 'limbs', 'drums'] as const;
export type CircleLayout = (typeof CIRCLE_LAYOUTS)[number];

/** A ring sweeping round the rim; a ball a drum bouncing from hit to hit; or one running along the lines between them. */
export const CIRCLE_PLAYHEADS = ['sweep', 'bounce', 'shape'] as const;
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
function gapAfter(times: readonly number[], i: number): number {
  return i + 1 < times.length ? times[i + 1] - times[i] : 1 - times[i] + times[0];
}

/** How deep a bounce goes at most, as a share of the radius. */
const DEEPEST = 0.6;

/** How far in from the rim a bounce over `gap` of a turn goes: a longer wait, a bigger bounce. */
function bounceDepth(gap: number, deepest: number): number {
  return deepest * Math.min(1, 4 * gap);
}

/** `u` of the way through a bounce that leaves the rim at `from` and lands `gap` later. */
function bouncePoint(
  cx: number,
  cy: number,
  r: number,
  from: number,
  gap: number,
  u: number,
  deepest: number
): Point {
  const depth = bounceDepth(gap, deepest) * 4 * u * (1 - u);
  return onCircle(cx, cy, r * (1 - depth), from + u * gap);
}

/** The hit a ball last left at `at`, and how much of the way it is to the next. */
export function legAt(times: readonly number[], at: number): { i: number; gap: number; u: number } {
  // before the first hit, the ball is still on its way from the last
  let i = times.length - 1;
  if (times[0] <= at + 1e-9)
    for (let j = 0; j < times.length; j++) if (times[j] <= at + 1e-9) i = j;
  const gap = gapAfter(times, i);
  const since = (((at - times[i]) % 1) + 1) % 1;
  return { i, gap, u: Math.min(1, since / gap) };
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
  at: number,
  deepest = DEEPEST
): Point {
  if (!times.length) return onCircle(cx, cy, r, at);
  const { i, gap, u } = legAt(times, at);
  return bouncePoint(cx, cy, r, times[i], gap, u, deepest);
}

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
  const { i, u } = legAt(times, at);
  const [x0, y0] = onCircle(cx, cy, r, times[i]);
  const [x1, y1] = onCircle(cx, cy, r, times[(i + 1) % times.length]);
  return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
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
  times: readonly number[],
  deepest = DEEPEST
): string {
  const bounce = playhead === 'bounce';
  if (times.length < (bounce ? 1 : 2)) return '';
  const points: Point[] = bounce
    ? times.flatMap((t, i) => {
        const gap = gapAfter(times, i);
        const n = Math.max(8, Math.round(gap * 80));
        return Array.from({ length: n }, (_, j) => bouncePoint(cx, cy, r, t, gap, j / n, deepest));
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
  /** Drawn as this block rather than a disc (Bars). */
  box?: Block;
}

export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The hits one line joins and one ball bounces between. */
export interface CircleStream {
  key: string;
  /** Its colour; plain for a limb's, which may play several drums. */
  ink: Ink;
  /** Each moment it is struck, once, in order. */
  times: number[];
  /** The rim its hits are on. */
  r: number;
  path: string;
  /** A shape to see as one, its inside tinted too. */
  filled?: boolean;
  /** A line to follow rather than a shape: a ball's way along. */
  dashed?: boolean;
}

/** Something that moves with the music: where it is at any point of the turn. */
export interface CircleMover {
  key: string;
  /** The ring that marks now, or a ball a stream is played by. */
  kind: 'ring' | 'ball';
  ink: Ink;
  r: number;
  at: (turn: number) => Point;
  /** The other end of the hand that points at it, if it has one: a middle, or something moving too. */
  pivot?: Point | ((turn: number) => Point);
  /** What colours that hand, where it is more than a pointer. */
  arm?: Ink;
}

export interface CircleFigure {
  key: string;
  /** The limb it is for, on a circle of its own. */
  limb: Limb | null;
  /** Whose circle it is, printed under it, where there is more than one. */
  name?: string;
  /** Where that is, if not just under the rim, and in what colour. */
  nameY?: number;
  nameInk?: Ink;
  cx: number;
  cy: number;
  r: number;
  /** The circles drawn, by radius: one, or a ring a drum. */
  rims: number[];
  /** How large its marks are drawn, against the one big circle's. */
  scale: number;
  ticks: { x: number; y: number; beat: boolean }[];
  counts: { x: number; y: number; text: string; beat: boolean; ink?: Ink }[];
  streams: CircleStream[];
  dots: CircleDot[];
  /** Faint blocks behind the hits, for each pulse, played or not (Bars). */
  blocks?: (Block & { ink: Ink })[];
  /** A line that is only there to be seen: a floor, or a flower. */
  guides?: { path: string; ink?: Ink }[];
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

/** A ghost: a snare's quietest stroke, and no other drum's. */
export const isGhost = (lane: LaneKey, value: number): boolean =>
  LANE_VALUES[lane][value - 1] === 'ghost';
export const isAccent = (lane: LaneKey, value: number): boolean =>
  LANE_VALUES[lane][value - 1] === 'accent';

/** How much larger an accent is drawn than a plain hit. */
export const ACCENTED = 1.25;
/** And a ghost, how much smaller. */
const GHOSTED = 0.65;

/** How wide a dot's edge is drawn: a ring's in its own colour, a disc's in the ground's. A small ring keeps its hole. */
export const edgeOf = ({ look, r }: Pick<CircleDot, 'look' | 'r'>): number =>
  look === 'ring' ? Math.min(2.5, r * 0.45) : 1.5;
/** How far out a dot covers what is under it, and how far out its own colour goes. */
const covers = (d: CircleDot) => d.r + edgeOf(d) / 2;
const showsTo = (d: CircleDot) => d.r + (d.look === 'ring' ? 1 : -1) * (edgeOf(d) / 2);
/** As much of a dot's colour as must be seen round one that lies over it. */
const SEEN = 1;
/** Dots whose middles are nearer than this lie on each other. */
const TOGETHER = 3;

/**
 * Dots in the order to draw them: the largest first, and each large enough to
 * be seen round those that land on it. An accent can be all but the size of
 * the next drum up, which is then drawn larger for that one moment. Two dots of
 * one colour are left alike.
 */
export function stacked(dots: readonly CircleDot[]): CircleDot[] {
  const done: CircleDot[] = [];
  for (const dot of [...dots].sort((a, b) => a.r - b.r)) {
    const over = done.filter(
      (d) => d.ink !== dot.ink && Math.hypot(d.x - dot.x, d.y - dot.y) < TOGETHER
    );
    const short = Math.max(0, ...over.map((d) => covers(d) + SEEN - showsTo(dot)));
    done.push({ ...dot, r: round2(dot.r + short) });
  }
  return done.sort((a, b) => b.r - a.r);
}

/** What a value looks like: only the ones a drummer plays differently stand apart. */
function lookOf(lane: LaneKey, value: number): DotLook {
  if (isGhost(lane, value)) return 'ring';
  if (lane === 's' && value === 4) return 'cross';
  if (lane === 'h' && value >= 3) return 'ring';
  return 'solid';
}

/** More steps than this to a turn, and only the beats are counted round it. */
const MAX_COUNTED_STEPS = 24;

interface Ring {
  /** The drum it is for, or null for a rim every hit here shares. */
  lane: LaneKey | null;
  r: number;
}

/** One centre, its rings, and the hits on them. */
function figure(
  f: Pick<CircleFigure, 'key' | 'limb' | 'name' | 'cx' | 'cy'>,
  rings: Ring[],
  hits: readonly CircleHit[],
  meter: Meter,
  how: {
    playhead: CirclePlayhead;
    bars: number;
    /** The marks' size, against the one big circle's. */
    scale: number;
    counted: boolean;
    /** Every hit in its drum's own size, for hits that share a rim. */
    nested?: boolean;
    /** One line and one ball for whatever is here, rather than one a drum. */
    joined?: boolean;
    /** The room between one ring and the next. */
    gap?: number;
  }
): CircleFigure {
  const { cx, cy } = f;
  const { playhead, scale } = how;
  const r = rings[0]?.r ?? 0;
  const bar = stepsOf(meter);
  const steps = bar * how.bars;

  const ticks: CircleFigure['ticks'] = [];
  const counts: CircleFigure['counts'] = [];
  const labels = countLabelsOf(meter);
  for (let step = 0; step < steps; step++) {
    const i = step % bar;
    const beat = i % meter.sub === 0;
    for (const ring of rings) {
      const [x, y] = onCircle(cx, cy, ring.r, step / steps);
      ticks.push({ x: round2(x), y: round2(y), beat: beat && isGroupStart(meter, i) });
    }
    if (!how.counted || !(beat || (labels[i] === '+' && steps <= MAX_COUNTED_STEPS))) continue;
    const [x, y] = onCircle(cx, cy, r + 33, step / steps);
    counts.push({ x: round2(x), y: round2(y), text: beat ? labels[i] : '&', beat });
  }

  const ringOf = (lane: LaneKey) => rings.find((g) => g.lane === null || g.lane === lane)?.r;
  const deepest = (own: number) => (how.gap ? (0.85 * how.gap) / own : DEEPEST);
  const streamOf = (ink: Ink, own: readonly CircleHit[], at: number): CircleStream => {
    const times = [...new Set(own.map((h) => (h.at + 1) % 1))].sort((a, b) => a - b);
    const path = joinPath(playhead, cx, cy, at, times, deepest(at));
    return { key: ink, ink, times, r: at, path };
  };
  const streams = how.joined
    ? hits.length
      ? [streamOf('plain', hits, r)]
      : []
    : LANE_ORDER.flatMap((L) => {
        const own = hits.filter((h) => h.lane === L);
        const at = ringOf(L);
        return own.length && at !== undefined ? [streamOf(L, own, at)] : [];
      });

  const dots = hits.flatMap((h, i): CircleDot[] => {
    const at = ringOf(h.lane);
    if (at === undefined) return [];
    const [x, y] = onCircle(cx, cy, at, h.at);
    const played = isGhost(h.lane, h.value) ? GHOSTED : isAccent(h.lane, h.value) ? ACCENTED : 1;
    const size = (how.nested ? ON_ONE[h.lane] : ON_ITS_OWN) * scale * played;
    return [
      {
        key: `${h.lane}:${i}`,
        lane: h.lane,
        ink: h.lane,
        at: h.at,
        x: round2(x),
        y: round2(y),
        r: round2(size),
        look: lookOf(h.lane, h.value),
      },
    ];
  });

  const balls =
    playhead === 'sweep'
      ? []
      : streams.map((s): CircleMover => ({
          key: s.key,
          kind: 'ball',
          // a limb's ball is no one drum's
          ink: s.ink === 'plain' ? 'now' : s.ink,
          r: Math.max(5, 8 * Math.sqrt(scale)),
          at: (t) =>
            playhead === 'bounce'
              ? bounceAt(cx, cy, s.r, s.times, t, deepest(s.r))
              : alongAt(cx, cy, s.r, s.times, t),
        }));
  const sweep = sweepMover('now', cx, cy, r, how.gap ? 10 : 21 * scale);
  return {
    ...f,
    r,
    rims: rings.map((g) => g.r),
    scale,
    ticks,
    counts,
    streams,
    dots: stacked(dots),
    movers: playhead === 'bounce' ? balls : [sweep, ...balls],
  };
}

/** The outermost ring of Rings, and the one circle's rim. */
const RIM = 228;
/** Rings no nearer the middle than this: a bar round a smaller one is too tight to read. */
const INNERMOST = 58;

export interface DrawOptions {
  layout: CircleLayout;
  playhead: CirclePlayhead;
  /** A kit set up for the left hand, whose leading limbs are the left ones. */
  lefty?: boolean;
  /** How many bars go once round. */
  bars?: number;
  /** The drums with a ring or a circle of their own, a bar they rest in included. */
  lanes?: readonly LaneKey[];
  /** What to print under a drum's own circle. */
  laneLabel?: (lane: LaneKey) => string;
}

/**
 * A turn of `hits` as it is drawn. By limb, the hands are over the feet and
 * each is on its own side, as the drummer sees them. Rings and By drum go in
 * the grid's order, the cymbals outermost or first.
 */
export function drawCircle(
  hits: readonly CircleHit[],
  meter: Meter,
  opts: DrawOptions
): CircleFigure[] {
  const { layout, playhead, lefty, bars = 1 } = opts;
  const { w, h } = CIRCLE_BOX;
  const how = { playhead, bars };
  const middle = { limb: null, cx: w / 2, cy: h / 2 };
  const lanes = LANE_ORDER.filter((L) =>
    opts.lanes ? opts.lanes.includes(L) : hits.some((x) => x.lane === L)
  );

  if (layout === 'one')
    return [
      figure({ key: 'one', ...middle }, [{ lane: null, r: RIM }], hits, meter, {
        ...how,
        scale: 1,
        counted: true,
        nested: true,
      }),
    ];

  if (layout === 'rings') {
    const gap = Math.min(36, (RIM - INNERMOST) / Math.max(1, lanes.length - 1));
    const rings = lanes.length
      ? lanes.map((lane, i) => ({ lane, r: RIM - i * gap }))
      : [{ lane: null, r: RIM }];
    return [
      figure({ key: 'rings', ...middle }, rings, hits, meter, {
        ...how,
        // a dot fits between its ring and the next
        scale: Math.min(0.9, (0.39 * gap) / ON_ITS_OWN),
        counted: true,
        gap,
      }),
    ];
  }

  if (layout === 'drums') {
    const cols = Math.max(1, Math.ceil(Math.sqrt(lanes.length)));
    const rows = Math.max(1, Math.ceil(lanes.length / cols));
    const [cw, ch] = [w / cols, h / rows];
    // room for the name under it, and for a dot over the rim
    const r = Math.min(cw / 2 - 16, ch / 2 - 25, 190);
    return lanes.map((lane, i) => {
      const row = Math.floor(i / cols);
      // a short last row is centred
      const across = row === rows - 1 ? lanes.length - row * cols : cols;
      const f = {
        key: lane,
        limb: null,
        name: opts.laneLabel?.(lane),
        cx: w / 2 + ((i % cols) - (across - 1) / 2) * cw,
        cy: (row + 0.5) * ch - 6,
      };
      return figure(
        f,
        [{ lane, r }],
        hits.filter((x) => x.lane === lane),
        meter,
        { ...how, scale: Math.min(1, Math.max(0.5, r / 164)), counted: false }
      );
    });
  }

  const limbs: Limb[] = ['other', 'lead', 'hatFoot', 'kickFoot'];
  return limbs.map((limb) => {
    const right = limbSide(limb, !!lefty) === 'right';
    const foot = limb === 'kickFoot' || limb === 'hatFoot';
    const f = {
      key: limb,
      limb,
      name: limbName(limb, !!lefty),
      cx: right ? w * 0.75 : w * 0.25,
      cy: foot ? h * 0.75 - 12 : h * 0.25 - 12,
    };
    return figure(
      f,
      [{ lane: null, r: 108 }],
      hits.filter((x) => x.limb === limb),
      meter,
      { ...how, scale: 0.66, counted: false, joined: true }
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
