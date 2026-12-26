import type { BreakAudio } from '@/lib/app/breaks/audio/engine';
import type { MidiSink } from '@/lib/app/breaks/audio/midi-out';
import { type BarLoop, loopBars } from '@/lib/app/breaks/bar-loop';
import { leftLedFills } from '@/lib/app/breaks/drummer/fill-lead';
import { Humaniser } from '@/lib/app/breaks/humanise';
import { M44, groupAt, isGroupStart, stepSeconds, stepsPerQuarter } from '@/lib/app/breaks/meter';
import { meterOfPat, patSteps } from '@/lib/app/breaks/pattern';
import { type MaybeSections, type SectionLetter, type TempoRatio } from '@/lib/app/breaks/sections';
import { type TempoPoint, offsetSeconds, paceRange, tempoAt } from '@/lib/app/breaks/tempo-map';
import { type Voice, performStep } from '@/lib/app/breaks/perform';
import { type TupletStroke, tupletStrokes } from '@/lib/app/breaks/tuplets';
import type { Bar, Meter, Pattern } from '@/lib/app/breaks/types';

/**
 * The clock.
 *
 * **One step is a sixteenth note in every meter**, so the clock itself never
 * changes — what a meter decides is how many steps a bar holds. Scheduling runs
 * ahead of the audio clock by a fixed lookahead and pushes a paint event onto a
 * queue for each step; the UI drains that queue on its own animation frame, so
 * a dropped frame moves the playhead late without moving the music.
 *
 * Swing, the style's feel and Humanise are applied here, to the *scheduled
 * time only*. The metronome and the playhead deliberately stay on the grid:
 * being able to hear the gap between the click and the kit is the thing you
 * are learning.
 */

/** Re-exported from where sections are defined, for the callers that have always imported it here. */
export type { SectionLetter } from '@/lib/app/breaks/sections';

/** Where the transport is, for the UI to draw. */
export interface PlayEvent {
  /** Audio-context time this step sounds at. */
  t: number;
  /** True during the count-in, when there is no bar to draw. */
  count?: boolean;
  letter?: SectionLetter;
  barIdx?: number;
  /** Index in the arrangement, or -1 when soloing a section it never calls. */
  secIdx?: number;
  slot: number;
  bar?: Bar;
  meter?: Meter;
  /** How many times the arrangement had come round when this step was scheduled. */
  loops?: number;
}

/**
 * Where a Pause stopped: the step that had not yet been heard, in the slot and
 * bar it is in, and how many times the arrangement had come round. Play goes
 * on from exactly there.
 */
export interface ResumePoint {
  /** The arrangement slot, or -1 when soloing a section it never calls. */
  slot: number;
  barIdx: number;
  step: number;
  loops: number;
}

/**
 * Everything the transport reads, fetched fresh on every scheduled step so that
 * moving a fader or editing a cell takes effect on the next note rather than
 * the next loop. React state stays the source of truth; the transport never
 * holds a copy.
 */
export interface TransportSnapshot {
  /** Already reduced to the current difficulty layer. */
  /** Every section the break has, A to Z. */
  patterns: MaybeSections;
  arrangement: SectionLetter[];
  /** One section only: every other section's bars are skipped, not muted. */
  solo: SectionLetter | null;
  /**
   * A loop over a range of bars (16-b-vi), within a slot or from one slot to
   * a later one: only those bars play, round and round, whatever the solo
   * says. A loop past a section's bars is held to them; one on slots the
   * arrangement has not got is none.
   */
  loop?: BarLoop | null;
  bpm: number;
  swing: number;
  /** Off-grid feel, 0–150. */
  feel: number;
  /** Hi-hat dynamics, 0–150. */
  hats: number;
  /**
   * Humanise (Phase 9): how much, 0–100 (0 when it is Off), and the seed of
   * the performance (`humaniseSeed`). The Amount is read on every step; a new
   * seed is taken up at the start of the next pass.
   */
  humanise: { amount: number; seed: number };
  click: boolean;
  /** 4 clicks the pulse (quarters, or dotted quarters in compound time); 8 clicks every eighth. See {@link isClickStep}. */
  clickSub: number;
  /**
   * A polyrhythm counted in its cross-rhythm (Phase 12, D54): the click is
   * the cross pulse, louder at the start of each cycle, rather than the
   * meter's. Ignored on a pattern without streams.
   */
  feelCross?: boolean;
  /** Count-in bars. */
  countIn: number;
  /** BPM added each time the arrangement comes round. */
  ramp: number;
  ceiling: number;
  mix: Record<string, number>;
  mute: Record<string, boolean>;
  /** Lanes soloed in the mixer (D23). Any solo silences every lane not soloed. */
  laneSolo: Record<string, boolean>;
  /**
   * Which notes are heard, after the mixer: the circle view's "Hear only
   * these" (17-c), which goes by hand and foot as well as by drum. The MIDI
   * port does not ask, as with mute. Absent or null, every one.
   */
  hears?: HearsNote | null;
}

/** Whether a note the scheduler is about to play on the speakers is heard. */
export type HearsNote = (note: {
  pat: Pattern;
  barIdx: number;
  step: number;
  voice: Voice;
}) => boolean;

/**
 * The solos that count: those on a lane the pattern plays. A solo left on a
 * lane the next pattern has not got would otherwise silence every lane, with
 * no Solo button left on screen to lift it.
 */
export function soloInPlay(
  laneSolo: Record<string, boolean>,
  lanes: readonly string[]
): Record<string, boolean> {
  const have = new Set(lanes);
  return Object.fromEntries(Object.entries(laneSolo).filter(([k, on]) => on && have.has(k)));
}

/**
 * How loud a lane plays on the speakers: its fader, or nothing when it is
 * muted or another lane is soloed and it is not (D23). Mute wins over solo,
 * so a lane both soloed and muted is silent. The MIDI port does not ask: it
 * hears every lane, as it does with mute.
 */
export function laneGain(
  snap: Pick<TransportSnapshot, 'mix' | 'mute' | 'laneSolo'>,
  lane: string
): number {
  if (snap.mute[lane]) return 0;
  const soloing = Object.values(snap.laneSolo).some(Boolean);
  if (soloing && !snap.laneSolo[lane]) return 0;
  return snap.mix[lane] ?? 1;
}

/**
 * One step as the transport scheduled it, note by note — for anything that
 * draws the kit being played rather than the chart being read (the 3D
 * drummer). The notes are every voice the step plays, at the times the speakers
 * were handed them — before the mixer, as the MIDI port hears them, so a lane
 * muted or soloed out is still there: a drummer plays the whole pattern. A
 * drawing that follows these lands where the sound does: swung, felt and
 * humanised. `bar` and `next` are the grid this
 * step sits in and the bar the arrangement plays after it, which is how a
 * listener sees past the lookahead to plan its next stroke.
 */
export interface ScheduledStep {
  /** Audio-clock time of the step, on the grid. */
  t: number;
  /** Seconds per step (a sixteenth) at the tempo it was scheduled at. */
  dur: number;
  slot: number;
  /**
   * A count-in step: no notes and no bar, just the pulse. Its `next` is the
   * bar the band comes in on.
   */
  count?: boolean;
  /** On a count-in step, the steps of the count still to come, this one included. */
  countLeft?: number;
  meter: Meter;
  /** The section playing and the bar of it, so a drawing of the bar knows which one it is; absent on a count-in. */
  letter?: SectionLetter;
  barIdx?: number;
  bar: Bar | null;
  next: Bar | null;
  notes: { voice: Voice; when: number }[];
  /** The pattern playing is played on a double pedal (its style's `doubleKick`). */
  doubleKick?: boolean;
  /** The pattern playing keeps sixteenth hats in one hand (its style's `oneHandHats`). */
  oneHandHats?: boolean;
  /** How heavily the drummer hits the pattern playing, 0–1 (its style's `weight`). */
  weight?: number;
  /** The meter of `next`, and how heavily it is hit, where it is another section's. */
  nextMeter?: Meter;
  nextWeight?: number;
  /**
   * The audio-clock time the step was scheduled at: a lookahead before `t` when
   * the scheduler keeps up, less when it wakes late.
   */
  at?: number;
  /** The sticking written for `bar` and for `next`, where the pattern writes it (D44). */
  sticking?: string | null;
  nextSticking?: string | null;
  /**
   * The strokes of the tuplet spans in `bar` and in `next` (12-d), so the
   * drummer can read them ahead, at their own times rather than on the grid.
   */
  tuplets?: TupletStroke[];
  nextTuplets?: TupletStroke[];
}

interface SeqEntry {
  letter: SectionLetter;
  barIdx: number;
  secIdx: number;
}

export interface TransportCallbacks {
  getSnapshot: () => TransportSnapshot;
  /** The tempo trainer moved the tempo. */
  onBpm: (bpm: number) => void;
  /**
   * The arrangement — or a loop over its bars — came round for the `loops`-th time. `at` is the audio-clock
   * time the next loop starts — the boundary itself, not when it was
   * scheduled, which runs ahead of it by the lookahead. A practice session
   * (7D) measures its slots from these, never from `setTimeout`.
   */
  onLoop: (loops: number, at: number) => void;
  /**
   * Bar 1 starts, once any count-in is over: the audio-clock time of the
   * first note. Called on every `start()`, so a session's clock knows where
   * each slot begins.
   */
  onDownbeat?: (at: number) => void;
  onPaint: (ev: PlayEvent, loops: number) => void;
  /** Every step, as it is scheduled — a lookahead ahead of the audio clock. */
  onStep?: (step: ScheduledStep) => void;
  /**
   * A section on another kit starts (D86): its kit by key, or null for the
   * break's again, with `at` the audio-clock time of its first note. Called
   * before that note is scheduled, so it sounds on the kit it names; and with
   * null on Stop, so the Studio's kit is the one left playing.
   */
  onKit?: (kit: string | null, at: number) => void;
  onStop: () => void;
}

/** How far ahead of the audio clock steps are scheduled. */
export const LOOKAHEAD = 0.13;
/** How often the scheduler wakes. Comfortably inside the lookahead. */
export const TICK_MS = 25;

/** The slowest tempo the Studio plays anything at. */
export const TEMPO_FLOOR = 50;

/**
 * The fastest the Studio plays: fast swing counted at its real tempo (Tony
 * Williams at 360), and the fastest thrash and grind records, in any meter.
 */
export const TEMPO_TOP = 380;

/**
 * The top tempo of a meter: {@link TEMPO_TOP} for every one. Whether a bar can
 * be played that fast is a question for two hands and two feet
 * (`limbProblems`), not for the meter: a bar of sixteenths on one hat is
 * played at 220 on records, and a bar of every lane at once is not played at
 * 120. The clock schedules any of them.
 */
export function maxBpm(_meterKey: string): number {
  return TEMPO_TOP;
}

/**
 * A section as the top tempo sees it: its meter, how fast it plays against
 * the break's tempo, and its tempo map (16-b-ii). A bare meter key is a
 * section at ×1 throughout.
 */
export type SectionPace = string | { meter: string; tempoRatio?: TempoRatio; tempo?: TempoPoint[] };

/**
 * The top tempo of a break whose sections may play at a ratio of its tempo:
 * the lowest of their ceilings, each over the fastest it plays (its ratio,
 * and the fastest point of its map). The tempo is one for the whole break, so
 * a B at ×2 holds the break to half of B's. No sections is 4/4's.
 */
export function maxBpmOf(sections: readonly (SectionPace | null | undefined)[]): number {
  const tops = sections.flatMap((x) => {
    if (!x) return [];
    if (typeof x === 'string') return [maxBpm(x)];
    /* A section at ×½ doubles its meter's ceiling, but never past the
       fastest the Studio goes: every section at ×½ would otherwise let the
       break to 760, past what a share code or a save takes. */
    return [Math.min(Math.floor(maxBpm(x.meter) / paceRange(x)[1]), TEMPO_TOP)];
  });
  return tops.length ? Math.min(...tops) : maxBpm(M44.label);
}

/**
 * The bottom tempo of a break: {@link TEMPO_FLOOR}, raised so no section plays
 * under it — a section at ×½ holds the break to 100 or more, as one at ×2
 * holds it to half its ceiling, and a ritardando to ×½ does the same. Never over {@link maxBpmOf}: sections whose
 * ratios spread past `MAX_RATIO_SPREAD` (which every way in refuses) would
 * otherwise leave the slider no tempo at all.
 */
export function minBpmOf(sections: readonly (SectionPace | null | undefined)[]): number {
  const slowest = Math.min(
    1,
    ...sections.map((x) => (x && typeof x !== 'string' ? paceRange(x)[0] : 1))
  );
  return Math.min(Math.ceil(TEMPO_FLOOR / slowest), maxBpmOf(sections));
}

/**
 * The arrangement slots a Play goes through, in order: every one, or under
 * "A only" the slots that play A. Empty when none would play — the transport
 * then plays the section on its own, and there is nowhere to skip to.
 */
export function playableSlots(
  arrangement: readonly SectionLetter[],
  patterns: MaybeSections,
  solo: SectionLetter | null
): number[] {
  const out: number[] = [];
  arrangement.forEach((letter, i) => {
    if ((!solo || letter === solo) && patterns[letter]) out.push(i);
  });
  return out;
}

/**
 * Where a skip lands, as a media player's do. Forward is the next slot,
 * round to the first after the last. Back is the top of the slot you are in
 * once you are a bar into it, and the slot before when you are at its top —
 * so one press restarts the section and two go back a section. From a slot
 * that does not play (one under "A only", cued from its chapter), forward is
 * the next that does and back the one before it. Null where there is nowhere
 * to go: nothing plays, or the section playing is one the arrangement never
 * calls (`at` is -1).
 */
export function skipSlot(
  slots: readonly number[],
  at: number,
  barIdx: number,
  delta: 1 | -1
): number | null {
  if (!slots.length || at < 0) return null;
  const here = slots.indexOf(at);
  if (here < 0) {
    if (delta > 0) return slots.find((sl) => sl > at) ?? slots[0];
    return [...slots].reverse().find((sl) => sl < at) ?? slots[0];
  }
  if (delta > 0) return slots[(here + 1) % slots.length];
  if (barIdx > 0) return slots[here];
  return slots[Math.max(0, here - 1)];
}

/** The slot Play starts from when it is cued at `slot`: that one, or the next that plays, round. */
export function playableFrom(slots: readonly number[], slot: number): number | null {
  if (!slots.length) return null;
  return slots.find((sl) => sl >= slot) ?? slots[0];
}

/**
 * Each pattern's left-led hands, bar by bar, worked out once: the scheduler
 * asks for them twice a step. A pattern on the stage is never changed in
 * place — an edit puts a new one there — so its answer never goes stale.
 */
const leftLed = new WeakMap<Pattern, (string | null)[]>();

/**
 * The hands written for a bar, as the drummer is handed them: the pattern's own
 * sticking; else, for a style whose drummer leads fills with the other hand
 * (`fillsLeft`), its fills hand to hand from the left; else none.
 */
export function handsOf(pat: Pattern | null, barIdx: number): string | null {
  const written = pat?.sticking?.[barIdx];
  if (written) return written;
  if (!pat?.attrs?.fillsLeft || !pat.bars[barIdx]) return null;
  let bars = leftLed.get(pat);
  if (!bars) leftLed.set(pat, (bars = pat.bars.map(leftLedFills)));
  return bars[barIdx] ?? null;
}

export class Transport {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextTime = 0;
  private step = 0;
  private seqIndex = 0;
  private countLeft = 0;
  /** The count-in bars this start was given: the setting's, or a restart's own. */
  private countBars = 0;
  private queue: PlayEvent[] = [];
  /** The last bar heard (drawn off the queue): where `cursor()` is between the steps still queued. */
  private heard: { slot: number; barIdx: number } | null = null;
  /** A seek not yet heard: the slot asked for, and when its first step sounds. */
  private sought: { slot: number; at: number } | null = null;
  private seq: SeqEntry[] = [];
  /** The loop the sequence was built for, as its first and last bars; empty when it is the arrangement. */
  private loopKey = '';
  /**
   * A bar a new loop left out, playing on to its end before the loop's first
   * bar: a loop set mid-bar comes in on a downbeat, not in the middle of one.
   */
  private carry: SeqEntry | null = null;
  private raf: number | null = null;
  private loops = 0;
  /** This performance's humaniser: made at Play, and again when a pass starts on a new seed. */
  private human = new Humaniser(0);
  /** The section's own kit sounding now (D86), or null for the break's. */
  private kitNow: string | null = null;

  playing = false;

  /**
   * An optional MIDI port playing alongside the kit. It is handed the time the
   * transport actually scheduled — swung, and shifted by the style's feel — so
   * the port drags exactly where the speakers drag.
   */
  midi: MidiSink | null = null;

  constructor(
    private readonly audio: BreakAudio,
    private readonly cb: TransportCallbacks
  ) {}

  /**
   * Play from the top of the arrangement — or from the top of slot `from`,
   * where a skip left it cued — after the count-in: the setting's,
   * or `countIn` bars where the caller asks for its own (a restart counts in
   * even when the setting is None).
   *
   * `resume` is where a Pause stopped ({@link pausePoint}): play goes on from
   * that very step, with no count-in unless it is the top of a section. A
   * point the arrangement no longer has (it was changed while paused) is the
   * top of its slot instead, counted in.
   */
  start(opts: { countIn?: number; from?: number; resume?: ResumePoint } = {}): boolean {
    const ctx = this.audio.init();
    if (!ctx) return false;
    this.audio.resume();

    const snap = this.cb.getSnapshot();
    this.buildSeq(snap);
    this.perform(snap.humanise.seed);
    this.step = 0;
    // a cued slot (a skip while stopped) starts there; anything else, the top
    const from = opts.resume?.slot ?? opts.from;
    this.seqIndex = from === undefined ? 0 : Math.max(0, this.entryOf(from));
    this.queue = [];
    this.heard = null;
    this.sought = null;
    this.carry = null;
    this.loops = 0;
    let midway = false;
    const r = opts.resume;
    if (r) {
      this.loops = r.loops;
      const at = this.seq.findIndex((e) => e.secIdx === r.slot && e.barIdx === r.barIdx);
      if (at >= 0) {
        this.seqIndex = at;
        this.step = Math.max(0, Math.min(r.step, this.barSteps(snap) - 1));
        midway = this.step > 0 || r.barIdx > 0;
      }
    }
    // in the middle of a section, Play just goes on: a count-in is for the top of one
    this.countBars = midway ? 0 : (opts.countIn ?? snap.countIn);
    this.countLeft = this.countBars * patSteps(this.countInPattern(snap));
    this.nextTime = ctx.currentTime + 0.08;
    this.playing = true;
    if (this.countLeft === 0 && !midway) this.cb.onDownbeat?.(this.nextTime);

    this.tick();
    this.paint();
    return true;
  }

  stop(): void {
    this.playing = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.raf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.raf);
    }
    this.raf = null;
    this.queue = [];
    if (this.kitNow !== null) {
      this.kitNow = null;
      this.cb.onKit?.(null, this.audio.ctx?.currentTime ?? 0);
    }
    this.cb.onStop();
  }

  /**
   * Where the playhead is in the arrangement: the slot and the bar of it that
   * is sounding now — not the one the scheduler has reached, up to LOOKAHEAD
   * ahead of the speakers, so a Pause at the end of a section is cued on the
   * section that was heard. A seek counts from when it is asked for; before
   * any bar is heard (a count-in), the slot it leads into. Null while stopped.
   */
  cursor(): { slot: number; barIdx: number } | null {
    if (!this.playing) return null;
    const now = this.audio.ctx?.currentTime ?? 0;
    let heard = this.heard;
    for (const ev of this.queue) {
      if (ev.t > now + 0.005) break;
      if (!ev.count && ev.secIdx !== undefined) heard = { slot: ev.secIdx, barIdx: ev.barIdx ?? 0 };
    }
    if (this.sought && now + 0.005 < this.sought.at) return { slot: this.sought.slot, barIdx: 0 };
    if (heard) return heard;
    const pos = this.here();
    return pos ? { slot: pos.secIdx, barIdx: pos.barIdx } : null;
  }

  /**
   * Where a Pause now would stop: the first step not yet heard. During a
   * count-in, the top of the slot it leads into. Null while stopped.
   */
  pausePoint(): ResumePoint | null {
    if (!this.playing) return null;
    const now = this.audio.ctx?.currentTime ?? 0;
    const counting = this.queue.some((ev) => ev.count && ev.t > now + 0.005);
    if (this.countLeft > 0 || counting) {
      const pos = this.here();
      return pos ? { slot: pos.secIdx, barIdx: 0, step: 0, loops: this.loops } : null;
    }
    // the first step queued that the speakers have not reached
    const next = this.queue.find((ev) => !ev.count && ev.t > now + 0.005);
    if (next && next.secIdx !== undefined) {
      return {
        slot: next.secIdx,
        barIdx: next.barIdx ?? 0,
        step: next.slot,
        loops: next.loops ?? this.loops,
      };
    }
    const pos = this.here();
    return pos
      ? { slot: pos.secIdx, barIdx: pos.barIdx, step: this.step, loops: this.loops }
      : null;
  }

  /**
   * Jump to the top of an arrangement slot while playing, on the next step —
   * the skip buttons and a chapter clicked on the player's progress bar. A
   * slot the sequence does not play (another section, under "A only") is
   * passed over for the next one that it does. False while stopped.
   */
  seekSlot(slot: number): boolean {
    if (!this.playing) return false;
    const at = this.entryOf(slot);
    if (at < 0) return false;
    const snap = this.cb.getSnapshot();
    const cnWas = this.countLeft > 0 ? patSteps(this.countInPattern(snap)) : 0;
    this.seqIndex = at;
    this.step = 0;
    this.carry = null;
    this.sought = { slot: this.seq[at].secIdx, at: this.nextTime };
    this.recount(snap, cnWas);
    return true;
  }

  /**
   * During a count-in the count carries on and lands where the sequence now
   * starts, in that section's meter: the bar it was in starts again at that
   * section's length, so the clicks fall on its beats and the last one leads
   * into its downbeat. `cnWas` is the count's bar before the move, 0 when
   * there was no count.
   */
  private recount(snap: TransportSnapshot, cnWas: number): void {
    if (cnWas <= 0) return;
    const barsDone = Math.floor((this.countBars * cnWas - this.countLeft) / cnWas);
    this.countLeft = (this.countBars - barsDone) * patSteps(this.countInPattern(snap));
  }

  /** The bar the playhead is in: a bar a new loop left out, playing to its end, else the sequence's. */
  private here(): SeqEntry | undefined {
    return this.carry ?? this.seq[this.seqIndex];
  }

  /** The first entry of the sequence at or after an arrangement slot, wrapping; -1 if there is none. */
  private entryOf(slot: number): number {
    if (!this.seq.length) return -1;
    const exact = this.seq.findIndex((e) => e.secIdx === slot);
    if (exact >= 0) return exact;
    const after = this.seq.findIndex((e) => e.secIdx > slot);
    return after >= 0 ? after : 0;
  }

  /**
   * "A only" means A only — the arrangement's other sections are **skipped**
   * rather than played into a chart that is not on screen.
   */
  private buildSeq(snap: TransportSnapshot): void {
    this.seq = [];
    this.loopKey = '';
    /* A loop is its bars and nothing else: the solo is the Studio's to clear
       (a loop on A under "B only" is no loop), not the sequence's to apply. */
    const loop = snap.loop;
    const looped = loop ? loopBars(loop, snap.arrangement, snap.patterns) : [];
    if (loop && looped.length) {
      for (const b of looped) this.seq.push({ letter: b.letter, barIdx: b.barIdx, secIdx: b.slot });
      const first = looped[0];
      const last = looped[looped.length - 1];
      this.loopKey = `${first.slot}:${first.barIdx}:${last.slot}:${last.barIdx}`;
      return;
    }
    snap.arrangement.forEach((letter, si) => {
      if (snap.solo && letter !== snap.solo) return;
      const pat = snap.patterns[letter];
      if (!pat) return;
      pat.bars.forEach((_, bi) => this.seq.push({ letter, barIdx: bi, secIdx: si }));
    });

    if (!this.seq.length) {
      // soloing a section the arrangement never calls: play that section on its own
      const letter = snap.solo ?? 'A';
      const pat = snap.patterns[letter];
      if (pat) pat.bars.forEach((_, bi) => this.seq.push({ letter, barIdx: bi, secIdx: -1 }));
    }
    if (!this.seq.length) this.seq.push({ letter: 'A', barIdx: 0, secIdx: 0 });
  }

  /**
   * Start the performance a seed names: the humaniser from its first note,
   * and the sampler's round-robins and wobble from the same seed, so pressing
   * Play again replays both.
   */
  private perform(seed: number): void {
    this.human = new Humaniser(seed);
    this.audio.reseed(seed);
  }

  /**
   * The arrangement changed under a running transport — keep playing, new
   * sequence. `snap` is what to build it from where the caller is ahead of
   * the snapshot (a skip lifting a loop before the render that drops it).
   */
  resync(snap: TransportSnapshot = this.cb.getSnapshot()): void {
    if (!this.playing) return;
    const wasIndex = this.seqIndex;
    const was = this.here();
    const wasLoop = this.loopKey;
    const cnWas = this.countLeft > 0 ? patSteps(this.countInPattern(snap)) : 0;
    this.buildSeq(snap);
    if (this.loopKey !== wasLoop) {
      this.reloop(was);
      this.recount(snap, cnWas);
      return;
    }
    /* A bar finishing before the loop comes in that an edit has since taken
       away (its slot another section's, its section shorter): the loop's
       first bar comes in now instead, from its top. */
    const c = this.carry;
    if (
      c &&
      (snap.arrangement[c.secIdx] !== c.letter || !snap.patterns[c.letter]?.bars[c.barIdx])
    ) {
      this.carry = null;
      this.step = 0;
    }
    if (this.seqIndex >= this.seq.length) this.seqIndex = Math.max(0, this.seq.length - 1);
    if (wasIndex !== this.seqIndex) this.step = Math.min(this.step, this.barSteps(snap) - 1);
  }

  /**
   * A loop was set, moved or lifted under a running transport (16-b-vi). The
   * bar playing goes on where the new sequence has it: lifting a loop plays
   * on from the bar you were drilling, and a loop over the bar you are in
   * keeps going. Where it has not got it, the bar plays to its end and the
   * loop's first bar follows; a count-in leads straight into it.
   */
  private reloop(was: SeqEntry | undefined): void {
    this.carry = null;
    const at = was
      ? this.seq.findIndex((e) => e.secIdx === was.secIdx && e.barIdx === was.barIdx)
      : -1;
    if (at >= 0) {
      this.seqIndex = at;
      return;
    }
    this.seqIndex = 0;
    if (was && this.countLeft === 0) this.carry = was;
  }

  /**
   * The section the count-in leads into — the one the sequence starts on — so
   * its bars are that section's length, in that section's meter: a break that
   * opens on B in 7/8 counts in a bar of 7/8, whatever A is in.
   */
  private countInPattern(snap: TransportSnapshot): Pattern | null {
    const first = this.here() ?? this.seq[0];
    return (first && snap.patterns[first.letter]) || snap.patterns.A || null;
  }

  /**
   * How long a step of the pattern playing lasts: a sixteenth, or a sextuplet
   * in 4/4-6, at the tempo its section's map has reached there (16-b-ii). The
   * count-in is at the tempo the first bar starts at.
   */
  private stepDur(snap: TransportSnapshot): number {
    return stepSeconds(meterOfPat(this.stepPattern(snap)), this.stepBpm(snap));
  }

  private stepPattern(snap: TransportSnapshot): Pattern | null {
    return this.countLeft > 0 ? this.countInPattern(snap) : this.livePattern(snap);
  }

  /** The tempo the step about to be scheduled plays at. */
  private stepBpm(snap: TransportSnapshot): number {
    const pat = this.stepPattern(snap);
    const pos = this.here();
    if (this.countLeft > 0) return tempoAt(snap.bpm, pat, pos?.barIdx ?? 0, 0);
    return tempoAt(snap.bpm, pat, pos?.barIdx ?? 0, this.step);
  }

  /** The section the playhead is in: the arrangement's, else A. */
  private livePattern(snap: TransportSnapshot): Pattern | null {
    const pos = this.here();
    return (pos && snap.patterns[pos.letter]) || snap.patterns.A || null;
  }

  private barSteps(snap: TransportSnapshot): number {
    const pos = this.here();
    return patSteps((pos && snap.patterns[pos.letter]) || null);
  }

  private tick = (): void => {
    const ctx = this.audio.ctx;
    if (!ctx || !this.playing) return;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      const snap = this.cb.getSnapshot();
      this.schedule(this.nextTime, snap);
      this.advance(snap);
    }
    this.timer = setTimeout(this.tick, TICK_MS);
  };

  private schedule(t: number, snap: TransportSnapshot): void {
    const dur = this.stepDur(snap);
    const pos = this.here();
    const livePat = (pos && snap.patterns[pos.letter]) || null;
    const cm = meterOfPat(livePat ?? snap.patterns.A ?? null);

    if (this.countLeft > 0) {
      const cn = patSteps(this.countInPattern(snap));
      const i = (this.countBars * cn - this.countLeft) % cn;
      if (isGroupStart(cm, i)) this.audio.click(t, i === 0);
      this.queue.push({ t, count: true, slot: i, meter: cm });
      this.cb.onStep?.({
        t,
        dur,
        slot: i,
        count: true,
        countLeft: this.countLeft,
        meter: cm,
        bar: null,
        // what the band comes in on, so the drummer can be ready for it
        next: (livePat && pos && livePat.bars[pos.barIdx]) ?? null,
        nextSticking: pos ? handsOf(livePat, pos.barIdx) : null,
        nextTuplets: livePat && pos ? tupletStrokes(livePat, pos.barIdx) : [],
        notes: [],
        doubleKick: !!livePat?.attrs?.doubleKick,
        oneHandHats: !!livePat?.attrs?.oneHandHats,
        weight: livePat?.attrs?.weight ?? 0,
      });
      return;
    }

    if (!pos || !livePat) return;
    const bar = livePat.bars[pos.barIdx];
    if (!bar) return;

    const i = this.step;
    const m = meterOfPat(livePat);
    const scheduledAt = (this.audio.ctx as AudioContext).currentTime;
    const floor = scheduledAt + 0.002;

    /* A section on a kit of its own (D86) changes kit before its first note
       is voiced, and back after it; a seek into its middle changes there. */
    const kit = livePat.kit ?? null;
    if (kit !== this.kitNow) {
      this.kitNow = kit;
      this.cb.onKit?.(kit, t);
    }

    /* Every note is voiced by `performStep` — velocity, swing, feel and
       humanise — and
       the speakers and the MIDI port play the same voice. So does the file
       export. Nothing about how a note sounds is decided in this method; add a
       subtlety to `perform.ts` and all three hear it. The click and the
       playhead stay on the grid — being able to hear the gap is the point. */
    const out = this.midi;
    const voices = performStep(livePat, bar, i, {
      swing: snap.swing,
      feel: snap.feel,
      hats: snap.hats,
      humanise: {
        stream: this.human,
        amount: snap.humanise.amount,
        bpm: this.stepBpm(snap),
      },
      bpm: this.stepBpm(snap),
    });
    /* an echo, which sounds steps after its note, is timed a step at a
       time across a ramp (16-b-ii), each as long as its own tempo */
    const later = (offset: number) =>
      t + offsetSeconds(m, snap.bpm, livePat, pos.barIdx, i, offset);
    const whens = voices.map((v) => Math.max(floor, later(v.offset)));
    /* When each note's key is struck again: a flam's grace and its stroke, a
       buzz's repeats, are the same note a few milliseconds apart, and the port
       must release one before the next. An ornament is held no further than
       the end of the step, where the next step's note on that drum may be; an
       echo, which sounds steps later, a step past its own start. */
    const until = voices.map((v, n) => {
      let next = v.ornament === 'echo' ? whens[n] + dur : v.ornament ? t + dur : Infinity;
      voices.forEach((w, m) => {
        if (w.note === v.note && whens[m] > whens[n]) next = Math.min(next, whens[m]);
      });
      return Number.isFinite(next) ? next : undefined;
    });
    voices.forEach((v, n) => {
      const when = whens[n];
      /* The fader is the lane channel's level, not part of the velocity
         (D39): the voice plays what the pattern wrote, and the channel makes
         it quieter. A silent lane skips the voice rather than playing it at 0. */
      const heard = snap.hears?.({ pat: livePat, barIdx: pos.barIdx, step: i, voice: v }) ?? true;
      const level = heard ? laneGain(snap, v.lane) : 0;
      if (level) this.audio.playIn(v.lane, level, when, () => this.voice(v, when, v.velocity));
      /* The port hears the same note at the same velocity as the kit, before
         the mixer: a muted lane (or one a solo silences) is a lane you are playing
         yourself, and the
         whole point of sending it out is that the module plays it instead. */
      out?.hit(v.note, v.velocity, when, until[n]);
    });

    if (snap.click) {
      const cross = snap.feelCross && livePat.poly ? crossClick(livePat, pos.barIdx, i) : null;
      if (cross) {
        for (const c of cross) this.audio.click(later(c.at), c.accent);
      } else if (isClickStep(m, i, snap.clickSub)) this.audio.click(t, i === 0);
    }

    if (this.cb.onStep) {
      // after a bar a new loop left out, the loop's first bar
      const after = this.carry
        ? this.seq[this.seqIndex]
        : this.seq[(this.seqIndex + 1) % this.seq.length];
      const afterPat = (after && snap.patterns[after.letter]) || null;
      this.cb.onStep({
        t,
        dur,
        slot: i,
        meter: m,
        letter: pos.letter,
        barIdx: pos.barIdx,
        bar,
        next: (after && snap.patterns[after.letter]?.bars[after.barIdx]) ?? null,
        sticking: handsOf(livePat, pos.barIdx),
        nextSticking: after ? handsOf(snap.patterns[after.letter] ?? null, after.barIdx) : null,
        tuplets: tupletStrokes(livePat, pos.barIdx),
        nextTuplets: (() => {
          const p = after && snap.patterns[after.letter];
          return p && after ? tupletStrokes(p, after.barIdx) : [];
        })(),
        /* Every voice, before the mixer, as the MIDI port hears it: the
           drummer plays the whole pattern whatever is muted or soloed, since
           it plans its limbs from `bar` and `next`, which the mixer never
           touches — a lane left out is an arm wound up for a hit that never comes. */
        notes: voices.map((voice, n) => ({ voice, when: whens[n] })),
        doubleKick: !!livePat.attrs?.doubleKick,
        oneHandHats: !!livePat.attrs?.oneHandHats,
        weight: livePat.attrs?.weight ?? 0,
        nextMeter: afterPat ? meterOfPat(afterPat) : m,
        nextWeight: afterPat ? (afterPat.attrs?.weight ?? 0) : (livePat.attrs?.weight ?? 0),
        at: scheduledAt,
      });
    }

    this.queue.push({
      t,
      letter: pos.letter,
      barIdx: pos.barIdx,
      secIdx: pos.secIdx,
      slot: i,
      bar,
      loops: this.loops,
    });
  }

  /** One performed note on the speakers, by the engine voice its lane plays, at its own velocity. */
  private voice(v: Voice, when: number, vel: number): void {
    const a = this.audio;
    switch (v.lane) {
      case 'k':
        return a.kick(when, vel);
      case 'hf':
        return a.hat(when, vel, false, true);
      case 's':
        return a.snare(when, vel, v.ghost, v.cross, v.rim);
      case 'h':
        return a.hat(when, vel, v.open, false, v.half, v.ornament === 'echo');
      case 'r':
        return a.ride(when, vel, v.bell);
      case 'c':
        return a.crash(when, vel, v.cymbal);
      case 't1':
      case 't2':
      case 't3':
        return a.tom(when, vel, v.lane);
      case 'p1':
      case 'p2':
        return a.perc(when, vel, v.perc?.inst ?? '', v.perc?.accent, v.lane);
    }
  }

  private advance(snap: TransportSnapshot): void {
    this.nextTime += this.stepDur(snap);
    if (this.countLeft > 0) {
      this.countLeft--;
      if (this.countLeft === 0) this.cb.onDownbeat?.(this.nextTime);
      return;
    }
    this.step++;
    if (this.step < this.barSteps(snap)) return;

    this.step = 0;
    if (this.carry) {
      // the bar a new loop left out is over: the loop's first bar is next
      this.carry = null;
      return;
    }
    this.seqIndex++;
    if (this.seqIndex < this.seq.length) return;

    this.seqIndex = 0;
    this.loops++;
    // a new take, or an edit to the notes, is heard from the top of a pass, never mid-pass
    if (snap.humanise.seed !== this.human.seed) this.perform(snap.humanise.seed);
    this.cb.onLoop(this.loops, this.nextTime);
    if (snap.ramp) {
      const next = Math.min(snap.ceiling, snap.bpm + snap.ramp);
      if (next !== snap.bpm) this.cb.onBpm(next);
    }
  }

  /**
   * Drains the paint queue up to the audio clock.
   *
   * Only the *latest* due event is drawn: if a frame was dropped, the playhead
   * jumps to where the music actually is rather than replaying the steps it
   * missed behind it.
   */
  private paint = (): void => {
    if (!this.playing) return;
    const ctx = this.audio.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    let ev: PlayEvent | null = null;
    while (this.queue.length && this.queue[0].t <= now + 0.005) {
      ev = this.queue.shift() ?? null;
      if (ev && !ev.count && ev.secIdx !== undefined) {
        this.heard = { slot: ev.secIdx, barIdx: ev.barIdx ?? 0 };
      }
    }
    if (ev) this.cb.onPaint(ev, this.loops);

    if (typeof requestAnimationFrame === 'function') {
      this.raf = requestAnimationFrame(this.paint);
    }
  };
}

/**
 * Does the metronome click on this step?
 *
 * "Quarters" clicks the pulse you count, which is what `groupsOf` already
 * computes: every quarter in 3/4 or 5/4, the dotted quarter in 6/8 and 12/8, and
 * the uneven 2+2+3 in 7/8. "Eighths" clicks every eighth, which is every other
 * step where a step is a sixteenth, and every fourth in a bar of 32nds. Dividing the bar into
 * `clickSub` equal parts only worked in 4/4: it put 3/4's clicks three
 * sixteenths apart and 6/8's on sixteenths no eighth sits on (H3).
 */
export function isClickStep(m: Meter, step: number, clickSub: number): boolean {
  // in a bar of 32nds an eighth is four steps
  const eighth = stepsPerQuarter(m) === 8 ? 4 : 2;
  return clickSub >= 8 ? step % eighth === 0 : isGroupStart(m, step);
}

/**
 * The clicks on a polyrhythm felt in its cross-rhythm (D54): every cross
 * pulse, counted from the pattern's first step across the bar lines, and the
 * first of each cycle accented — the 1 of the three in a 3:2, the downbeat of
 * the 3/4 laid over 4/4. A tuplet's cross pulse (12-d) falls between steps:
 * each click says how far into the step it is, as a fraction of it. Empty on
 * a step with none; null on a pattern without streams.
 */
export function crossClick(
  pat: Pattern,
  bar: number,
  step: number
): { at: number; accent: boolean }[] | null {
  if (!pat.poly) return null;
  const from = bar * patSteps(pat) + step;
  const { beat, count } = pat.poly;
  const per = pat.poly.tuplet ?? 1;
  const out: { at: number; accent: boolean }[] = [];
  // the pulses k with from <= k·beat/per < from + 1, counted exactly in integers
  for (let k = Math.ceil((from * per) / beat); k * beat < (from + 1) * per; k++) {
    out.push({ at: (k * beat) / per - from, accent: k % count === 0 });
  }
  return out;
}

/** Which beat of the bar a step falls on, 1-based — for the position readout. */
export function beatOf(pat: Pattern | null, slot: number): number {
  return groupAt(pat ? meterOfPat(pat) : M44, slot) + 1;
}
