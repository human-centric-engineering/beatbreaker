'use client';

import { useEffect, useEffectEvent, useRef } from 'react';

import type { Studio } from '@/components/app/studio/studio-provider';
import type { ScheduledStep, SectionLetter } from '@/lib/app/breaks/audio/transport';

/** The bar being heard, and how far through it the music is. */
export interface HeardBar {
  letter: SectionLetter;
  barIdx: number;
  /** How far through the bar, in steps over steps: 0 up to 1. */
  at: number;
  /** The start of the step sounding, for a playhead that moves a step at a time. */
  stepAt: number;
  /** How long the bar lasts at the tempo now, in seconds. */
  seconds: number;
}

/**
 * Where the music is, a frame at a time, as it is heard rather than as it was
 * scheduled: `onFrame` is called on every animation frame while the Studio
 * plays, with null through a count-in and until the first step sounds.
 *
 * The transport hands each step over a lookahead early, so the steps wait in
 * a queue until the audio clock, less the speakers' delay, reaches them.
 */
export function useBarClock(
  c: Pick<Studio, 'playing' | 'subscribeSteps' | 'audioNow' | 'audioLatency'>,
  onFrame: (bar: HeardBar | null) => void
): void {
  const { playing, subscribeSteps, audioNow, audioLatency } = c;
  const queue = useRef<ScheduledStep[]>([]);
  const frame = useEffectEvent(onFrame);

  // always, not only while playing: Play schedules its first steps before React has heard of it
  useEffect(
    () =>
      subscribeSteps((step) => {
        const q = queue.current;
        // stopped and started again: what was still to come of the old run never sounds
        while (q.length && q[q.length - 1].t >= step.t) q.pop();
        q.push(step);
        // a tab in the background draws no frames, and so takes none off
        if (q.length > 256) q.shift();
      }),
    [subscribeSteps]
  );

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const now = audioNow() - audioLatency();
      const q = queue.current;
      while (q.length > 1 && q[1].t <= now) q.shift();
      frame(heardAt(q[0], now));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      queue.current = [];
    };
  }, [playing, audioNow, audioLatency]);
}

/** The bar `step` is in, `now` on the audio clock; null before it sounds, and in a count-in. */
export function heardAt(step: ScheduledStep | undefined, now: number): HeardBar | null {
  if (!step?.bar || step.count || step.letter === undefined || step.barIdx === undefined)
    return null;
  if (step.t > now) return null;
  const steps = step.bar.k.length;
  const into = Math.min(1, (now - step.t) / step.dur);
  return {
    letter: step.letter,
    barIdx: step.barIdx,
    at: Math.min((step.slot + into) / steps, 1 - 1e-6),
    stepAt: step.slot / steps,
    seconds: step.dur * steps,
  };
}
