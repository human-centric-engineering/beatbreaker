import { type BarLoop, lastSlot } from '@/lib/app/breaks/bar-loop';
import type { SectionLetter } from '@/lib/app/breaks/sections';

/** A bar of the break, by its section. */
export interface Place {
  letter: SectionLetter;
  barIdx: number;
}

/**
 * Where Play will start, which is what the circle shows while nothing plays:
 * the step a pause stopped at, else the loop's first bar, else the slot
 * cued, else the first section. Places the section choice rules out are no
 * places: Play passes over them, and so does this.
 */
export function restingPlace(s: {
  arrangement: readonly SectionLetter[];
  /** Whether a section plays under the section choice there is. */
  plays: (letter: SectionLetter) => boolean;
  /** The section to fall back on: the first that plays. */
  first: SectionLetter;
  paused: { slot: number; barIdx: number; step: number } | null;
  cue: number | null;
  loop: BarLoop | null;
}): Place & { /** The step of the bar to go on from. */ step: number } {
  const at = (slot: number | null | undefined) => {
    const letter = slot == null ? undefined : s.arrangement[slot];
    return letter && s.plays(letter) ? letter : undefined;
  };
  const paused = at(s.paused?.slot);
  if (s.paused && paused) return { letter: paused, barIdx: s.paused.barIdx, step: s.paused.step };
  if (s.loop) {
    const { slot, from } = s.loop;
    const cued = s.cue !== null && s.cue > slot && s.cue <= lastSlot(s.loop) ? s.cue : slot;
    const letter = at(cued);
    if (letter) return { letter, barIdx: cued === slot ? from : 0, step: 0 };
  }
  return { letter: at(s.cue) ?? s.first, barIdx: 0, step: 0 };
}
