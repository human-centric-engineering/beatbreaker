import { z } from 'zod';

import { PATTERNS_TABS } from '@/components/app/shell/studio-address';
import {
  CIRCLE_LAYOUTS,
  CIRCLE_PLAYHEADS,
  type CircleLayout,
  type CirclePlayhead,
} from '@/lib/app/breaks/circle/drawing';
import { POLY_DRAWINGS, type PolyDrawing } from '@/lib/app/breaks/circle/poly-drawing';
import { DEFAULT_CREATIVITY } from '@/lib/app/breaks/creativity';
import { GRIP_CHOICES, type GripChoice } from '@/lib/app/breaks/drummer/grips';
import { sharePayloadSchema } from '@/lib/app/breaks/schema';
import { SECTION_LETTERS } from '@/lib/app/breaks/sections';

/**
 * Everything the Studio keeps in this browser, each key with the schema it is
 * read back through (D19).
 *
 * What stays here depends on the screen in front of you, or only has to last a
 * few minutes; how you play lives in your account (`StudioSettings`) and a
 * pattern's values in its document. `localStorage` is written by this app, but
 * also by every earlier version of it and by anyone with devtools, so nothing
 * is trusted by its type: a value that fails its schema is the default.
 *
 * A key the app writes that is not listed here fails
 * `tests/unit/lib/app/breaks/browser-keys.test.ts`. Light/dark is Sunrise's own
 * `theme` key and is not the Studio's to list.
 */

/** One browser setting: where it is kept, what it must look like, and what it is otherwise. */
export interface StoredSetting<T> {
  key: string;
  schema: z.ZodType<T>;
  fallback: T;
}

/**
 * Which sections the chart shows: one, by its letter, or all of them —
 * `'both'`, its name from when a break had two, kept so a stored choice still
 * reads.
 */
export const VIEW_MODES = [...SECTION_LETTERS, 'both'] as const;

/** The chart's zoom, within what the size slider allows. */
export const SIZE_MIN = 0.7;
export const SIZE_MAX = 1.7;

export const SIZE: StoredSetting<number> = {
  key: 'bb.size',
  schema: z.number().min(SIZE_MIN).max(SIZE_MAX),
  fallback: 1,
};

/** The step grid's zoom (task 5.14), on top of the 24px / 32px cell. */
export const GRID_SIZE_MIN = 0.75;
export const GRID_SIZE_MAX = 2;

export const GRID_SIZE: StoredSetting<number> = {
  key: 'bb.gridSize',
  schema: z.number().min(GRID_SIZE_MIN).max(GRID_SIZE_MAX),
  fallback: 1,
};

export const VIEW: StoredSetting<(typeof VIEW_MODES)[number]> = {
  key: 'bb.view',
  schema: z.enum(VIEW_MODES),
  fallback: 'both',
};

/** The Patterns drawer's last tab; `null` lets the drawer pick from what you have. */
export const PATTERNS_TAB: StoredSetting<(typeof PATTERNS_TABS)[number] | null> = {
  key: 'bb.patternsTab',
  schema: z.enum(PATTERNS_TABS).nullable(),
  fallback: null,
};

/** How Download .mid writes the timing: humanised as you hear it, or without Humanise (Phase 9). */
export const MIDI_TIMINGS = ['played', 'quantised'] as const;

export const MIDI_TIMING: StoredSetting<(typeof MIDI_TIMINGS)[number]> = {
  key: 'bb.midiTiming',
  schema: z.enum(MIDI_TIMINGS),
  fallback: 'played',
};

/** What the stage shows: the chart, the 3D drummer playing it (experiment), or the bar as a circle. */
export const STAGE_VIEWS = ['chart', 'drummer', 'circle'] as const;
export type StageView = (typeof STAGE_VIEWS)[number];

export const STAGE_VIEW: StoredSetting<StageView> = {
  key: 'bb.stageView',
  schema: z.enum(STAGE_VIEWS),
  fallback: 'chart',
};

/** Which way round the 3D drummer's kit is set up: the lead hand on the hats. */
export const DRUMMER_HANDS = ['right', 'left'] as const;

export const DRUMMER_HAND: StoredSetting<(typeof DRUMMER_HANDS)[number]> = {
  key: 'bb.drummerHand',
  schema: z.enum(DRUMMER_HANDS),
  fallback: 'right',
};

/**
 * How the 3D drummer holds the sticks (`GRIP_CHOICES`). The setting once held
 * only which hands played traditional (`none`, `other`, `both`); those values
 * are read as the grips they were.
 */
const LEGACY_GRIP: Record<string, GripChoice> = {
  none: 'american',
  other: 'traditional',
  both: 'traditionalBoth',
};

export const DRUMMER_GRIP: StoredSetting<GripChoice> = {
  key: 'bb.drummerGrip',
  schema: z.preprocess(
    (v) => (typeof v === 'string' && Object.hasOwn(LEGACY_GRIP, v) ? LEGACY_GRIP[v] : v),
    z.enum(GRIP_CHOICES)
  ),
  fallback: 'american',
};

/** The scrolling chart and beat count in the corner of the 3D drummer view. */
export const DRUMMER_CHART: StoredSetting<boolean> = {
  key: 'bb.drummerChart',
  schema: z.boolean(),
  fallback: true,
};

/** The 3D drummer's kit in see-through acrylic, whatever its own finish. */
export const DRUMMER_SEE_THROUGH: StoredSetting<boolean> = {
  key: 'bb.drummerSeeThrough',
  schema: z.boolean(),
  fallback: false,
};

/**
 * What the stage shows for a polyrhythm, kept apart from {@link STAGE_VIEW}
 * (D89): one opens as shapes until you choose otherwise, and choosing for one
 * leaves the grooves where they were.
 */
export const POLY_VIEW: StoredSetting<StageView> = {
  key: 'bb.polyView',
  schema: z.enum(STAGE_VIEWS),
  fallback: 'circle',
};

/** How the circle view draws a polyrhythm: two shapes, or two bouncing balls. */
export const POLY_DRAWING: StoredSetting<PolyDrawing> = {
  key: 'bb.polyDrawing',
  schema: z.enum(POLY_DRAWINGS),
  fallback: 'shapes',
};

/** The circle view (Phase 17): one circle for everything (D88), rings, or a circle a limb or a drum. */
export const CIRCLE_LAYOUT: StoredSetting<CircleLayout> = {
  key: 'bb.circleLayout',
  schema: z.enum(CIRCLE_LAYOUTS),
  fallback: 'one',
};

/** What moves in the circle view: a ring round the rim, or a ball bouncing between the hits or running along the lines. */
export const CIRCLE_PLAYHEAD: StoredSetting<CirclePlayhead> = {
  key: 'bb.circlePlayhead',
  schema: z.enum(CIRCLE_PLAYHEADS),
  fallback: 'sweep',
};

/** How many bars go once round the circle view. */
export const CIRCLE_BARS: StoredSetting<1 | 2> = {
  key: 'bb.circleBars',
  schema: z.union([z.literal(1), z.literal(2)]),
  fallback: 1,
};

/** Whether the circle view joins each drum's hits with a line. */
export const CIRCLE_JOIN: StoredSetting<boolean> = {
  key: 'bb.circleJoin',
  schema: z.boolean(),
  fallback: true,
};

/**
 * The first-run tour (task 8.6) has been seen, or skipped, in this browser. A
 * new device shows it again, which is fine: it is three steps, and it does not
 * earn a column. Read once when the Studio is up, not through the hook, whose
 * first value is the fallback (`lib/app/breaks/tour-seen.ts`).
 */
export const TOUR_SEEN: StoredSetting<boolean> = {
  key: 'bb.tourSeen',
  schema: z.boolean(),
  fallback: false,
};

/**
 * The two short-lived hand-offs. Each is read once, by its own module
 * (`scratch.ts`, `pending-link.ts`), not through the hook; they are listed here
 * so the whole of what the browser holds is in one place.
 */

/** The pattern on the stage that has never been saved. */
export const SCRATCH = {
  key: 'bb.scratch',
  schema: z.object({ payload: sharePayloadSchema, at: z.number() }),
} as const;

/** A shared link held across sign-in (H5). */
export const PENDING_LINK = {
  key: 'bb.pendingLink',
  schema: z.object({ hash: z.string().startsWith('#b='), at: z.number() }),
} as const;

/**
 * How far a whole New strays from its song or style, 0–100 (`creativity.ts`):
 * where the slider beside New break was left. A whole number, held to the
 * range, so a hand-edited value cannot ask for a band that is not there.
 */
export const CREATIVITY: StoredSetting<number> = {
  key: 'bb.creativity',
  schema: z.number().int().min(0).max(100),
  fallback: DEFAULT_CREATIVITY,
};

/** Every key above — what the grep test holds the app's `bb.` literals to. */
export const BROWSER_KEYS = [
  SIZE.key,
  GRID_SIZE.key,
  VIEW.key,
  PATTERNS_TAB.key,
  MIDI_TIMING.key,
  STAGE_VIEW.key,
  POLY_VIEW.key,
  POLY_DRAWING.key,
  DRUMMER_HAND.key,
  DRUMMER_GRIP.key,
  DRUMMER_CHART.key,
  DRUMMER_SEE_THROUGH.key,
  CIRCLE_LAYOUT.key,
  CIRCLE_PLAYHEAD.key,
  CIRCLE_JOIN.key,
  CIRCLE_BARS.key,
  CREATIVITY.key,
  TOUR_SEEN.key,
  SCRATCH.key,
  PENDING_LINK.key,
] as const;
