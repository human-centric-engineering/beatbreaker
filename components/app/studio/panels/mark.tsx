'use client';

import { type CircleMark, markOf } from '@/lib/app/breaks/circle/mark';
import { onCircle, round2 } from '@/lib/app/breaks/circle/drawing';
import { LANE_DEFS } from '@/lib/app/breaks/lanes';
import type { PackedPattern } from '@/lib/app/breaks/schema';
import { patternFromPacked } from '@/lib/app/breaks/share';

/** What a row has to be marked by: the mark a list sent, or a document already in the page. */
export type MarkFrom = { mark?: CircleMark | null } | { doc: PackedPattern };

/* A library's documents do not change while the page is open, and a search
   draws the list again with every letter. */
const known = new WeakMap<PackedPattern, CircleMark>();

function markFrom(from: MarkFrom): CircleMark {
  if (!('doc' in from)) return from.mark ?? [];
  let mark = known.get(from.doc);
  if (!mark) known.set(from.doc, (mark = markOf(patternFromPacked(from.doc))));
  return mark;
}

const C = 16;
const R = 12.5;
/** More corners than this, and the line says it all: dots would run together. */
const DOTTED = 8;

/**
 * The small still circle beside a pattern in a list (17-e). A picture of what
 * the row already names, so a screen reader is not told of it.
 */
export function Mark({ from }: { from: MarkFrom }) {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle className="mark-rim" cx={C} cy={C} r={R} />
      {markFrom(from).map(({ ink, at }) => {
        const points = at.map((t) => onCircle(C, C, R, t / 1000).map(round2));
        const colour =
          ink === 'cross' || ink === 'pulse' ? `var(--c-${ink})` : LANE_DEFS[ink].color;
        return (
          <g key={ink} style={{ color: colour }}>
            {points.length > 1 ? (
              <polygon points={points.map((p) => p.join(',')).join(' ')} />
            ) : null}
            {points.length <= DOTTED
              ? points.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={2.2} />)
              : null}
          </g>
        );
      })}
    </svg>
  );
}
