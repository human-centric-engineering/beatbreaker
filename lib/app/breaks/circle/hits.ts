import { handsOf } from '@/lib/app/breaks/audio/transport';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { assignBar } from '@/lib/app/breaks/drummer/sticking';
import { barWithout, oneHandOf, tupletLimb } from '@/lib/app/breaks/drummer/timeline';
import { LANE_ORDER, PERC_LANES, percInst } from '@/lib/app/breaks/lanes';
import { meterOfPat, patSteps } from '@/lib/app/breaks/pattern';
import { performStep } from '@/lib/app/breaks/perform';
import { tupletLanes, tupletsOf } from '@/lib/app/breaks/tuplets';
import type { LaneKey, Pattern } from '@/lib/app/breaks/types';

/**
 * What a bar plays, for the circle view (Phase 17): each note as how far round
 * the bar it falls, and the limb that plays it.
 *
 * Both answers come from where the rest of the Studio gets them. The place is
 * `performStep`'s, so a swung hat sits late on the rim by exactly as much as
 * it sounds late; the limb is the 3D drummer's.
 */
export interface CircleHit {
  lane: LaneKey;
  /** The value written for it: which of the lane's sounds it is. */
  value: number;
  /**
   * How far round the turn it falls: 0 to 1, or a little under 0 for a note
   * that leans ahead of the first beat, which is drawn at the end of the turn
   * and sounds as the one before it ends.
   */
  at: number;
  /** Where it is written, as a share of the turn: `at` before swing and feel move it. */
  written: number;
  /** The limb that plays it, or null for a part no limb does (a shaker). */
  limb: Limb | null;
}

/** How the Studio is playing it. Humanise is not here: it changes every pass. */
export interface CirclePlay {
  /** The Swing slider, 0–100. */
  swing: number;
  /** The Off-grid feel slider, 0–150. */
  feel: number;
}

/** The percussion lanes in `pat` a percussionist plays, rather than the drummer. */
export function auxLanes(pat: Pick<Pattern, 'perc'>): LaneKey[] {
  return PERC_LANES.filter((L) => !percInst(pat.perc[L]).kit);
}

/** The lanes any of these sections has a note on, tuplets' included, in lane order. */
export function playedLanes(pats: readonly Pattern[]): LaneKey[] {
  const have = new Set<LaneKey>();
  for (const p of pats) {
    for (const L of LANE_ORDER) if (p.bars.some((b) => b[L].some(Boolean))) have.add(L);
    for (const t of tupletsOf(p)) for (const L of tupletLanes(t)) have.add(L);
  }
  return LANE_ORDER.filter((L) => have.has(L));
}

/** What one time round the circle covers, in steps from the section's first. */
export interface Turn {
  from: number;
  steps: number;
}

/** The steps of bar `bi`, once round. */
export function barTurn(pat: Pattern, bi: number): Turn {
  const steps = patSteps(pat);
  return { from: bi * steps, steps };
}

/**
 * Every note `pat` plays in `turn`, in time order. A flam's grace, a buzz's
 * repeats and a tape echo are part of the note they belong to, not notes of
 * their own.
 *
 * The hands of a bar are read after the bar before it in the section, as the
 * drummer reads them after the bar just played.
 */
export function turnHits(pat: Pattern, turn: Turn, play: CirclePlay): CircleHit[] {
  const steps = patSteps(pat);
  const aux = auxLanes(pat);
  const oneHand = oneHandOf(!!pat.attrs.oneHandHats, meterOfPat(pat));
  const out: CircleHit[] = [];
  const end = Math.min(turn.from + turn.steps, pat.bars.length * steps);
  let hands: ReturnType<typeof assignBar> = [];
  for (let step = turn.from; step < end; step++) {
    const bi = Math.floor(step / steps);
    const i = step - bi * steps;
    const bar = pat.bars[bi];
    if (step === turn.from || i === 0) {
      const before = pat.bars[bi - 1];
      hands = assignBar(
        barWithout(bar, aux),
        before && barWithout(before, aux),
        !!pat.attrs.doubleKick,
        oneHand,
        { bar: handsOf(pat, bi), before: before ? handsOf(pat, bi - 1) : null }
      );
    }
    for (const v of performStep(pat, bar, i, { ...play, hats: 100 })) {
      if (v.ornament) continue;
      const limb = aux.includes(v.lane)
        ? undefined
        : v.tuplet
          ? tupletLimb(v.lane, v.tuplet.hand)
          : hands[i]?.[v.lane];
      out.push({
        lane: v.lane,
        value: v.tuplet?.value ?? bar[v.lane][i],
        at: (step + v.offset - turn.from) / turn.steps,
        // a tuplet's note is written where it sounds: neither swing nor feel moves it
        written: (step + (v.tuplet ? v.offset : 0) - turn.from) / turn.steps,
        limb: limb ?? null,
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
