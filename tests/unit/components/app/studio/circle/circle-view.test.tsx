// @vitest-environment happy-dom

/**
 * The circle view (Phase 17), with a hand-built `useStudio()` so the clock can
 * be driven a frame at a time: what is on the rim, what the tick boxes take
 * off it, and that the playhead is where the speakers are.
 */

import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CircleView } from '@/components/app/studio/circle/circle-view';
import type { Studio } from '@/components/app/studio/studio-provider';
import type { HearsNote, ScheduledStep } from '@/lib/app/breaks/audio/transport';
import { generatePattern } from '@/lib/app/breaks/generate';
import { M44 } from '@/lib/app/breaks/meter';
import { emptyBar } from '@/lib/app/breaks/pattern';
import { performStep } from '@/lib/app/breaks/perform';
import type { LaneKey, Pattern } from '@/lib/app/breaks/types';
import { patternFromPacked } from '@/lib/app/breaks/share';
import { testPolyrhythms, testStyle } from '@/tests/helpers/catalogue';

let fake: Studio;
vi.mock('@/components/app/studio/studio-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/app/studio/studio-provider')>();
  return { ...actual, useStudio: () => fake };
});
vi.mock('@/components/app/studio/player/player-bar', () => ({
  PlayerBar: (p: { view?: React.ReactNode }) => <div data-testid="player-bar">{p.view}</div>,
}));

const DUR = 0.125;
let now = 0;
let latency = 0;
/** What the console was last told is heard. */
let hears: HearsNote | null = null;
let frames: FrameRequestCallback[] = [];
let listeners: Set<(s: ScheduledStep) => void>;
let A: Pattern;

/** Kick on 1 and 3, snare on 2 and 4, hats in eighths; a shaker. Bar 2 has one kick. */
function pattern(): Pattern {
  const p = generatePattern({
    style: testStyle('funk'),
    meter: '4/4',
    seed: 1,
    bars: 2,
    density: 50,
    ghosts: 50,
  });
  const one = emptyBar(16);
  one.k[0] = one.k[8] = 1;
  one.s[4] = one.s[12] = 3;
  for (let i = 0; i < 16; i += 2) one.h[i] = 1;
  one.p1[0] = 1;
  const two = emptyBar(16);
  two.k[0] = 1;
  return {
    ...p,
    attrs: {},
    bars: [one, two],
    perc: { p1: 'shaker' },
    tuplets: undefined,
    sticking: null,
  };
}

function studio(over: Partial<Studio> = {}): Studio {
  return {
    view: { A },
    patterns: { A },
    viewMode: 'both',
    arrangement: ['A'],
    letters: ['A'],
    position: null,
    playing: false,
    pausedAt: null,
    cue: null,
    barLoop: null,
    swing: 0,
    feel: 0,
    subscribeSteps: (l: (s: ScheduledStep) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    audioNow: () => now,
    audioLatency: () => latency,
    setHears: (fn: HearsNote | null) => {
      hears = fn;
    },
    ...over,
  } as unknown as Studio;
}

const send = (slot: number, barIdx = 0, t = (barIdx * 16 + slot) * DUR) =>
  act(() => {
    for (const l of listeners)
      l({
        t,
        dur: DUR,
        slot,
        meter: M44,
        letter: 'A',
        barIdx,
        bar: A.bars[barIdx],
        next: null,
        notes: [],
      });
  });
const frame = (t: number) =>
  act(() => {
    now = t;
    const due = frames;
    frames = [];
    for (const f of due) f(t * 1000);
  });

const dots = (lane?: string) =>
  document.querySelectorAll(`circle[data-lane${lane ? `="${lane}"` : ''}]`);
const head = () => document.querySelector('[data-head]') as SVGCircleElement;
const lit = () =>
  [...document.querySelectorAll<SVGElement>('[data-flash]')].filter(
    (f) => Number(f.style.opacity) > 0
  );
/** Where the playhead is, as a share of the way round the one big circle. */
const headAt = () => {
  const x = Number(head().getAttribute('cx')) - 300;
  const y = Number(head().getAttribute('cy')) - 280;
  return (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
};

beforeEach(() => {
  localStorage.clear();
  now = 0;
  latency = 0;
  hears = null;
  frames = [];
  listeners = new Set();
  A = pattern();
  fake = studio();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = [];
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('what is on the circle', () => {
  it('opens on one circle with every hit the drummer plays, and says so', () => {
    render(<CircleView onView={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'One circle' })).toBeChecked();
    expect([dots('k'), dots('s'), dots('h')].map((d) => d.length)).toEqual([2, 2, 8]);
    expect(
      screen.getByRole('img', {
        name: 'Section A, bar 1 of 2, round a circle: Hi-hat 8, Snare 2, Kick 2',
      })
    ).toBeInTheDocument();
  });

  it('starts a percussionist’s part unticked, one tap from the circle', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    const shaker = screen.getByRole('checkbox', { name: 'Shaker' });
    expect(shaker).not.toBeChecked();
    expect(dots('p1')).toHaveLength(0);
    await user.click(shaker);
    expect(dots('p1')).toHaveLength(1);
  });

  it('takes off a drum, or whatever a limb plays, and puts it back', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('checkbox', { name: 'Hi-hat' }));
    expect(dots('h')).toHaveLength(0);
    await user.click(screen.getByRole('checkbox', { name: 'Right foot' }));
    expect(dots('k')).toHaveLength(0);
    expect(dots('s')).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: 'Right foot' }));
    expect(dots('k')).toHaveLength(2);
  });

  it('gives each hand and foot a circle, named for a left-hander’s kit, and remembers the layout', async () => {
    localStorage.setItem('bb.drummerHand', '"left"');
    const user = userEvent.setup();
    const { unmount } = render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: 'By limb' }));
    const lead = document.querySelector('[data-figure="lead"]') as HTMLElement;
    expect(lead).toHaveTextContent('Left hand');
    expect(lead.querySelectorAll('[data-lane="h"]')).toHaveLength(8);
    unmount();
    render(<CircleView onView={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'By limb' })).toBeChecked();
  });

  it('by limb, offers nothing no limb plays, and does not count it', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('checkbox', { name: 'Shaker' }));
    await user.click(screen.getByRole('radio', { name: 'By limb' }));
    expect(screen.getByRole('checkbox', { name: 'Shaker' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Shaker' })).not.toBeChecked();
    expect(screen.queryByRole('img', { name: /Shaker/ })).toBeNull();
    // and it is as it was left on One circle
    await user.click(screen.getByRole('radio', { name: 'One circle' }));
    expect(dots('p1')).toHaveLength(1);
  });

  it('draws the joining lines only while they are asked for', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    expect(document.querySelectorAll('.circle-join').length).toBe(3);
    await user.click(screen.getByRole('checkbox', { name: 'Join the hits' }));
    expect(document.querySelectorAll('.circle-join').length).toBe(0);
  });

  it('goes through the section’s bars while stopped, and not past its ends', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Previous bar' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next bar' }));
    expect(screen.getByRole('img', { name: /bar 2 of 2.*: Kick 1$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next bar' })).toBeDisabled();
  });

  it('changes view from its own bar', async () => {
    const onView = vi.fn();
    const user = userEvent.setup();
    render(<CircleView onView={onView} />);
    const views = within(screen.getByTestId('player-bar')).getByRole('radiogroup', {
      name: 'View',
    });
    await user.click(within(views).getByRole('radio', { name: 'Drummer' }));
    expect(onView).toHaveBeenCalledExactlyOnceWith('drummer');
  });
});

describe('more ways to draw it (17-c)', () => {
  it('draws a ring or a circle for each drum ticked, resting or not', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: 'Rings' }));
    expect(document.querySelectorAll('.circle-rim')).toHaveLength(3);
    await user.click(screen.getByRole('radio', { name: 'By drum' }));
    await user.click(screen.getByRole('button', { name: 'Next bar' }));
    // bar 2 is one kick, and the hats and snare keep their circles
    expect([...document.querySelectorAll('.circle-name')].map((n) => n.textContent)).toEqual([
      'Hi-hat',
      'Snare',
      'Kick',
    ]);
    await user.click(screen.getByRole('checkbox', { name: 'Snare' }));
    expect(document.querySelectorAll('.circle-rim')).toHaveLength(2);
  });

  it('puts two bars to a turn, and goes round once in both', async () => {
    const user = userEvent.setup();
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: '2 bars' }));
    expect(screen.getByRole('img', { name: /bars 1–2 of 2.*Kick 3/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull();
    send(0, 1);
    frame(16 * DUR);
    expect(headAt()).toBeCloseTo(0.5, 3);
  });
});

describe('changing how many bars go round', () => {
  it('stays on the bar looked at, both ways', async () => {
    const user = userEvent.setup();
    A.bars = [0, 1, 2, 3, 4, 5, 6, 7].map(() => emptyBar());
    fake = studio();
    render(<CircleView onView={vi.fn()} />);
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Next bar' }));
    await user.click(screen.getByRole('radio', { name: '2 bars' }));
    expect(screen.getByRole('img', { name: /bars 3–4 of 8/ })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '1 bar' }));
    expect(screen.getByRole('img', { name: /bar 4 of 8/ })).toBeInTheDocument();
  });

  it('stays on the bar a pause left, and does while it counts in', async () => {
    const user = userEvent.setup();
    fake = studio({ pausedAt: { slot: 0, barIdx: 1, step: 4, loops: 0 } });
    const { rerender } = render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: '2 bars' }));
    expect(headAt()).toBeCloseTo(20 / 32, 3);
    // Play has forgotten the pause, and nothing is heard yet
    fake = studio({ playing: true });
    rerender(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: '1 bar' }));
    expect(screen.getByRole('img', { name: /bar 2 of 2/ })).toBeInTheDocument();
  });
});

describe('more ways to draw a polyrhythm (17-d)', () => {
  it('draws each it offers, and moves it with the music', async () => {
    const user = userEvent.setup();
    A = patternFromPacked(testPolyrhythms().entries[0].doc);
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    const heads = () =>
      [...document.querySelectorAll('[data-head]')].map((n) => n.getAttribute('cx'));
    const pick = (name: string) => user.click(screen.getByRole('radio', { name }));
    await pick('Side');
    expect([...document.querySelectorAll('.circle-name')].map((n) => n.textContent)).toEqual([
      '3 Floor tom',
      '2 Snare',
    ]);
    await pick('Balls');
    expect(document.querySelectorAll('.circle-join.dashed')).toHaveLength(2);
    await pick('Bars');
    expect(document.querySelectorAll('.circle-block')).toHaveLength(5);
    send(0);
    frame(0.2 * DUR);
    const before = heads();
    const arm = document.querySelector('[data-arm]')!;
    const from = arm.getAttribute('x1');
    frame(0.8 * DUR);
    expect(heads()).not.toEqual(before);
    // the line stands up: both its ends move
    expect(arm.getAttribute('x1')).not.toBe(from);
    expect(arm.getAttribute('x1')).toBe(arm.getAttribute('x2'));
    await pick('Flower');
    expect(document.querySelectorAll('[data-arm]')).toHaveLength(2);
  });

  it('offers no flower where the two make none, and draws shapes if one was chosen', () => {
    localStorage.setItem('bb.polyDrawing', JSON.stringify('flower'));
    const entry = testPolyrhythms().entries.find((e) =>
      e.title.startsWith('Threes of sixteenths')
    )!;
    A = patternFromPacked(entry.doc);
    fake = studio();
    render(<CircleView onView={vi.fn()} />);
    expect(screen.queryByRole('radio', { name: 'Flower' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Shapes' })).toBeChecked();
  });
});

describe('Hear only these', () => {
  it('goes by the boxes of the pattern playing, not of the one on show', async () => {
    const user = userEvent.setup();
    const B = patternFromPacked(testPolyrhythms().entries[0].doc);
    fake = studio({ view: { A, B }, patterns: { A, B }, letters: ['A', 'B'] });
    const { rerender } = render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('checkbox', { name: 'Hear only these' }));
    await user.click(screen.getByRole('checkbox', { name: 'Kick' }));
    // the polyrhythm on show, and the groove's kick is still not to be heard
    fake = { ...fake, arrangement: ['B'] };
    rerender(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('checkbox', { name: '2 Snare' }));
    const first = (pat: Pattern, lane: LaneKey) => {
      const voice = performStep(pat, pat.bars[0], 0, { swing: 0, feel: 0, hats: 100 }).find(
        (v) => v.lane === lane
      )!;
      return hears?.({ pat, barIdx: 0, step: 0, voice });
    };
    expect(first(A, 'k')).toBe(false);
    expect(first(A, 'h')).toBe(true);
    expect(first(B, 's')).toBe(false);
    expect(first(B, 't3')).toBe(true);
    // and the other way about
    fake = { ...fake, arrangement: ['A'] };
    rerender(<CircleView onView={vi.fn()} />);
    expect(first(B, 's')).toBe(false);
    expect(first(A, 'k')).toBe(false);
  });

  const heardNotes = () =>
    A.bars.flatMap((bar, barIdx) =>
      Array.from({ length: 16 }, (_, step) =>
        performStep(A, bar, step, { swing: 0, feel: 0, hats: 100 })
          .filter((voice) => hears?.({ pat: A, barIdx, step, voice }) ?? true)
          .map((voice) => `${barIdx}:${step}:${voice.lane}`)
      ).flat()
    );

  it('plays what is ticked, drum and limb, and everything again once it is off or you leave', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CircleView onView={vi.fn()} />);
    expect(hears).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Hear only these' }));
    // the shaker is unticked from the start
    expect(heardNotes().filter((n) => n.endsWith('p1'))).toEqual([]);
    expect(heardNotes().filter((n) => n.endsWith(':k'))).toEqual(['0:0:k', '0:8:k', '1:0:k']);
    await user.click(screen.getByRole('checkbox', { name: 'Right foot' }));
    await user.click(screen.getByRole('checkbox', { name: 'Hi-hat' }));
    expect(heardNotes()).toEqual(['0:4:s', '0:12:s']);
    await user.click(screen.getByRole('checkbox', { name: 'Hear only these' }));
    expect(hears).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Hear only these' }));
    expect(hears).not.toBeNull();
    unmount();
    expect(hears).toBeNull();
  });

  it('plays one rhythm of a polyrhythm alone', async () => {
    const user = userEvent.setup();
    A = patternFromPacked(testPolyrhythms().entries[0].doc);
    fake = studio();
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('checkbox', { name: 'Hear only these' }));
    await user.click(screen.getByRole('checkbox', { name: '2 Snare' }));
    const voice = (lane: 's' | 't3') =>
      performStep(A, A.bars[0], 0, { swing: 0, feel: 0, hats: 100 }).find((v) => v.lane === lane)!;
    expect(hears?.({ pat: A, barIdx: 0, step: 0, voice: voice('t3') })).toBe(true);
    expect(hears?.({ pat: A, barIdx: 0, step: 0, voice: voice('s') })).toBe(false);
  });
});

describe('following the music', () => {
  it('waits at the top while stopped, and where Pause left it while paused', () => {
    const { rerender } = render(<CircleView onView={vi.fn()} />);
    expect(headAt()).toBeCloseTo(0, 3);
    fake = studio({ cue: 0, pausedAt: { slot: 0, barIdx: 1, step: 4, loops: 0 } });
    rerender(<CircleView onView={vi.fn()} />);
    expect(screen.getByRole('img', { name: /bar 2 of 2/ })).toBeInTheDocument();
    expect(headAt()).toBeCloseTo(0.25, 3);
  });

  it('glides between steps, flashing the hits as they sound', () => {
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    send(0);
    send(1);
    frame(0.01);
    expect(headAt()).toBeCloseTo(0.01 / (16 * DUR), 3);
    // the kick and the hat on 1
    expect(lit()).toHaveLength(2);
    frame(DUR * 1.5);
    expect(headAt()).toBeCloseTo(1.5 / 16, 3);
  });

  it('is where the speakers are, not where the audio clock is', () => {
    latency = 0.1;
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    send(0);
    send(1);
    frame(0.05);
    // scheduled, but not heard yet: no playhead
    expect(head().style.opacity).toBe('0');
    frame(0.1 + DUR);
    expect(headAt()).toBeCloseTo(1 / 16, 3);
  });

  it('changes the bar on the step that starts it, when it is heard', () => {
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    send(15);
    send(0, 1);
    frame(15.5 * DUR);
    expect(screen.getByRole('img', { name: /bar 1 of 2/ })).toBeInTheDocument();
    frame(16.1 * DUR);
    expect(screen.getByRole('img', { name: /bar 2 of 2/ })).toBeInTheDocument();
  });

  it('holds the bar Play goes on from until it is heard, through the count-in', () => {
    fake = studio({ cue: 0, pausedAt: { slot: 0, barIdx: 1, step: 4, loops: 0 } });
    const { rerender } = render(<CircleView onView={vi.fn()} />);
    // Play forgets the pause at once; nothing has sounded
    fake = studio({ playing: true });
    rerender(<CircleView onView={vi.fn()} />);
    frame(0);
    expect(screen.getByRole('img', { name: /bar 2 of 2/ })).toBeInTheDocument();
    expect(head().style.opacity).toBe('0');
  });

  it('flashes a kick that leans ahead of beat 1 as the bar starts, not as it ends', () => {
    A.attrs = { feel: { label: 'pushed', k: -0.05 } };
    fake = studio({ playing: true, feel: 100 });
    render(<CircleView onView={vi.fn()} />);
    const kickLit = () => lit().some((f) => f.style.stroke === 'var(--steel)');
    send(0);
    frame(0.01);
    expect(kickLit()).toBe(true);
    send(15);
    frame(15.98 * DUR);
    expect(kickLit()).toBe(false);
  });

  it('carries a flash over the bar line, and leaves none on a hit still to come', () => {
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    const tails = () =>
      [...document.querySelectorAll<SVGElement>('[data-tail]')].filter(
        (f) => Number(f.style.opacity) > 0
      );
    send(14);
    send(0, 1);
    frame(14.9 * DUR);
    expect(lit()).toHaveLength(1);
    frame(16.1 * DUR);
    // bar 2 has its one kick; the last hat of bar 1 is still going out
    expect(screen.getByRole('img', { name: /bar 2 of 2/ })).toBeInTheDocument();
    frame(16.2 * DUR);
    expect(lit()).toHaveLength(1);
    expect(tails()).toHaveLength(1);
  });

  it('gives each drum a ball under Bounce, on the rim as it lands', async () => {
    const user = userEvent.setup();
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: 'Bounce' }));
    expect(document.querySelectorAll('[data-head]')).toHaveLength(3);
    send(8);
    frame(8 * DUR);
    const r = [...document.querySelectorAll('[data-head]')].map((b) =>
      Math.hypot(Number(b.getAttribute('cx')) - 300, Number(b.getAttribute('cy')) - 280)
    );
    // the hat and the kick land on 3; the snare is between 2 and 4, well inside
    expect(r[0]).toBeCloseTo(228, 1);
    expect(r[2]).toBeCloseTo(228, 1);
    expect(r[1]).toBeLessThan(150);
  });

  it('with reduced motion, steps rather than glides, flashes nothing, and offers no Bounce', () => {
    localStorage.setItem('bb.circlePlayhead', '"bounce"');
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    expect(screen.queryByRole('radiogroup', { name: 'Playhead' })).toBeNull();
    expect(document.querySelectorAll('[data-head]')).toHaveLength(1);
    send(4);
    frame(4.9 * DUR);
    expect(headAt()).toBeCloseTo(0.25, 3);
    expect(lit()).toHaveLength(0);
  });
});

describe('a polyrhythm', () => {
  beforeEach(() => {
    const entry = testPolyrhythms().entries[0];
    A = patternFromPacked(entry.doc);
    fake = studio({ playing: true });
  });

  it('is its two rhythms, each with a tick box, and its own controls', async () => {
    const user = userEvent.setup();
    render(<CircleView onView={vi.fn()} />);
    expect(screen.getByText(/Once round is 2 beats/)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Layout' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Kick' })).toBeNull();
    expect(document.querySelectorAll('.circle-join')).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: '3 Floor tom' }));
    expect(document.querySelectorAll('.circle-join')).toHaveLength(1);
    expect(dots('t3')).toHaveLength(0);
    expect(dots('s')).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: 'Balls' }));
    expect(JSON.parse(localStorage.getItem('bb.polyDrawing') ?? 'null')).toBe('balls');
  });

  it('says which time round it is while stopped, and steps through them', async () => {
    const user = userEvent.setup();
    fake = studio();
    render(<CircleView onView={vi.fn()} />);
    expect(screen.getByText(/Once round is 2 beats · 1 of 2/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next time round' }));
    expect(screen.getByRole('img', { name: /3:2, time round 2 of 2/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next time round' })).toBeDisabled();
  });

  it('goes round a last part of a cycle in the time it takes, all the way', () => {
    const entry = testPolyrhythms().entries.find((e) =>
      e.title.startsWith('Threes of sixteenths')
    )!;
    A = patternFromPacked(entry.doc);
    A.bars = [...A.bars, A.bars[0]];
    fake = studio({ playing: true });
    render(<CircleView onView={vi.fn()} />);
    send(8, 3);
    frame(56 * DUR);
    frame(56 * DUR);
    expect(screen.getByText(/Once round is 1 bar · 2 of 2/)).toBeInTheDocument();
    expect(headAt()).toBeCloseTo(0.5, 3);
  });

  it('goes round once a cycle: twice in this bar', () => {
    render(<CircleView onView={vi.fn()} />);
    send(3);
    frame(3 * DUR);
    expect(headAt()).toBeCloseTo(3 / 12, 3);
    send(15);
    frame(15 * DUR);
    frame(15 * DUR);
    expect(headAt()).toBeCloseTo(3 / 12, 3);
  });
});
