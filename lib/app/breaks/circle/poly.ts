import type { Turn } from '@/lib/app/breaks/circle/hits';
import { laneName } from '@/lib/app/breaks/lanes';
import { groupsOf } from '@/lib/app/breaks/meter';
import { meterOfPat, patSteps } from '@/lib/app/breaks/pattern';
import { tupletLanes, tupletsOf } from '@/lib/app/breaks/tuplets';
import type { LaneKey, Pattern, Poly } from '@/lib/app/breaks/types';

/**
 * A polyrhythm as two shapes on one circle (Phase 17-b): how much of it goes
 * once round, and the pulses of each rhythm in it.
 *
 * Once round is one cycle, from the 1 they share to the next, however many
 * bars or beats that is: a 3:2 is a triangle and a line whichever meter it is
 * written in. The shapes are drawn through the *pulses*, not every note, so
 * threes of sixteenths are a shape of threes though every sixteenth is
 * played. A bell or a clave is the exception: its strokes are its shape.
 */
export type PolyTone = 'cross' | 'pulse';

/** Steps from one shared 1 to the next. */
function cycleOf(poly: Poly): number {
  return (poly.beat * poly.count) / (poly.tuplet ?? 1);
}

/** A cycle that is not a whole number of bars: a 3/4 laid over 4/4, told by where its own 1s fall. */
function slidesOver(pat: Pattern, poly: Poly): boolean {
  return poly.device === 'polymeter' && cycleOf(poly) % patSteps(pat) !== 0;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** How many steps of `pat`, a polyrhythm, go once round. Its layers do not change it, so ask of the whole pattern. */
export function polyTurnSteps(pat: Pattern, poly: Poly): number {
  const bar = patSteps(pat);
  const all = bar * pat.bars.length;
  const cycle = cycleOf(poly);
  if (!Number.isInteger(cycle) || cycle < 1) return bar;
  // both come round to the 1 together only after several of each
  const once = slidesOver(pat, poly) ? (cycle * bar) / gcd(cycle, bar) : cycle;
  if (once >= all) return all;
  // fives to a beat: one pulse is no shape, so a whole bar of them
  if (isPerBeat(pat, poly) && bar % once === 0) return bar;
  return once;
}

/**
 * A figure inside one beat, with only the beat played against it: quintuplet
 * sixteenths, named 5:4 for the four they replace. Told by the pulse notes of
 * the whole pattern, so that taking one away does not redraw it.
 */
function isPerBeat(pat: Pattern, poly: Poly): boolean {
  const cycle = cycleOf(poly);
  const all = patSteps(pat) * pat.bars.length;
  if (!poly.pulse.length || cycle > (groupsOf(meterOfPat(pat))[1]?.start ?? Infinity)) return false;
  return written(pat, poly.pulse, { from: 0, steps: all }).length < 1.5 * (all / cycle);
}

/** Where `lanes` are written in `turn`, as shares of it: each moment once, in order, before any swing. Without `ghosts`, the snare's are left out. */
export function written(
  pat: Pattern,
  lanes: readonly LaneKey[],
  turn: Turn,
  ghosts = true
): number[] {
  const counts = (L: LaneKey, v: number) => !!v && (ghosts || L !== 's' || v !== 1);
  const bar = patSteps(pat);
  const steps = new Set<number>();
  const add = (step: number) => {
    if (step >= turn.from - 1e-9 && step < turn.from + turn.steps - 1e-9)
      steps.add((step - turn.from) / turn.steps);
  };
  pat.bars.forEach((b, bi) => {
    for (const L of lanes) b[L].forEach((v, i) => counts(L, v) && add(bi * bar + i));
  });
  for (const t of tupletsOf(pat))
    for (const L of tupletLanes(t))
      if (lanes.includes(L))
        t.notes[L]?.forEach(
          (v, j) => counts(L, v) && add(t.bar * bar + t.start + (j * t.span) / t.n)
        );
  return [...steps].sort((a, b) => a - b);
}

/** Every `gap` steps of the turn, counted from the section's first step. */
function every(gap: number, turn: Turn): number[] {
  const out: number[] = [];
  // `+ 0`: a turn from the top starts at 0, not at -0
  for (let k = Math.ceil(turn.from / gap - 1e-9) + 0; k * gap < turn.from + turn.steps - 1e-9; k++)
    out.push((k * gap - turn.from) / turn.steps);
  return out;
}

/** The beats of the meter, the pulse a player counts. */
function beats(pat: Pattern, turn: Turn): number[] {
  const bar = patSteps(pat);
  const starts = groupsOf(meterOfPat(pat)).map((g) => g.start);
  return pat.bars
    .flatMap((_, bi) => starts.map((s) => (bi * bar + s - turn.from) / turn.steps))
    .filter((t) => t > -1e-9 && t < 1 - 1e-9);
}

/**
 * The pulses of each rhythm in `turn`: the corners of its shape. Empty for one
 * the layer leaves silent, so the layers put the figure together a shape at a
 * time.
 */
export function polyShapes(pat: Pattern, poly: Poly, turn: Turn): Record<PolyTone, number[]> {
  const { device, pulse, cross } = poly;
  const pulseNotes = written(pat, pulse, turn);
  const crossNotes = written(pat, cross, turn);
  const slides = slidesOver(pat, poly);

  let crossTimes: number[];
  if (device === 'timeline') crossTimes = crossNotes;
  else crossTimes = every(slides ? cycleOf(poly) : poly.beat / (poly.tuplet ?? 1), turn);

  let pulseTimes: number[];
  const against = Number(/^\d+:(\d+)$/.exec(poly.ratio)?.[1]);
  /* A name is whatever its writer typed, and a list draws strangers' studies on
     the server: a `3:99999999` must not be counted out. No pulse is finer than
     a step. */
  const named =
    (device === 'cross-rhythm' || device === 'hemiola') &&
    against > 0 &&
    against <= cycleOf(poly) + 1e-9;
  if (slides) pulseTimes = every(patSteps(pat), turn);
  /* From the name, not from the notes: a kick added between two pulses, or one
     taken away, leaves the four of a 3:4 a four. */
  else if (named && !isPerBeat(pat, poly)) pulseTimes = every(cycleOf(poly) / against, turn);
  else pulseTimes = beats(pat, turn);

  return {
    cross: crossNotes.length ? crossTimes : [],
    pulse: pulseNotes.length || !pulse.length ? pulseTimes : [],
  };
}

/** Each rhythm's own name — the 3 and the 2 of a 3:2, the 3/4 and the 4/4 — and the drums that play it. */
export function polyNames(
  pat: Pattern,
  poly: Poly
): Record<PolyTone, { name: string; on: string }> {
  const [, n, m] = /^(\d+):(\d+)$/.exec(poly.ratio) ?? [];
  const meter = meterOfPat(pat).label;
  const on = (lanes: readonly LaneKey[]) => lanes.map((L) => laneName(L, pat.perc)).join(', ');
  return {
    cross: { name: n ?? poly.ratio, on: on(poly.cross) },
    pulse: { name: m ?? (poly.device === 'polymeter' ? meter : 'Beat'), on: on(poly.pulse) },
  };
}

/** How long once round lasts, in words: `2 beats`, `1 bar`, `3 bars`. */
export function turnWords(pat: Pattern, steps: number): string {
  const bar = patSteps(pat);
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  if (steps % bar === 0) return count(steps / bar, 'bar');
  const groups = groupsOf(meterOfPat(pat));
  const within = groups.findIndex((g) => g.start === steps % bar);
  if (steps < bar && within > 0) return count(within, 'beat');
  return count(steps, 'step');
}
