'use client';

import { memo, useImperativeHandle, useRef } from 'react';

import {
  type Block,
  CIRCLE_BOX,
  type CircleFigure,
  type Ink,
  limbSide,
} from '@/lib/app/breaks/circle/drawing';
import type { Limb } from '@/lib/app/breaks/drummer/kit-layout';
import { LANE_DEFS } from '@/lib/app/breaks/lanes';

/** Where the music is in the bar, for one frame. */
export interface CircleBeat {
  /** How far round the bar: 0 up to 1. */
  at: number;
  /** How long the bar lasts at the tempo now, in seconds. */
  seconds: number;
}

export interface CircleCanvasHandle {
  /**
   * Move the playhead to `beat`, or take it off with null. `lit` flashes the
   * hits just played; left off while paused, where nothing has just sounded.
   */
  paint(beat: CircleBeat | null, lit?: boolean): void;
}

/** How long a hit flashes for once it has sounded, in seconds. */
const FLASH_S = 0.3;

/** A flash outliving the drawing its hit was on: where, how big, and when it is over (seconds, the page's clock). */
interface Fading {
  x: number;
  y: number;
  r: number;
  colour: string;
  until: number;
}
/** As many hits as a kit can strike in the time one flash lasts, near enough. */
const TAILS = [0, 1, 2, 3, 4, 5, 6, 7];

/** A flash spreads as it fades: `left` is how much of it there is still to go, 1 to 0. */
const flashSize = (r: number, left: number) => (r * (1.9 - 0.9 * left)).toFixed(2);

/** A hand and a foot, drawn in a box about 42 by 44: the right one of each. */
const HAND = {
  palm: 'M9 24Q9 20 13 20H29Q33 21 33 26V31Q32 41 21 41Q13 41 10 34Z',
  fingers: 'M13 23L11 9M19 21V5M25 21L27 7M30 25L34 13M12 35L3 25',
};
const FOOT = {
  sole: 'M12 14C18 10 28 13 28 21C28 27 23 29 23 34C23 40 21 43 17 43C12 43 11 38 12 33C13 28 9 25 9 20C9 17 10 15 12 14Z',
  bigToe: 'M11 6.5V6.6',
  toes: 'M18 4.6V4.7M23.5 6.6V6.7M28 10V10.1M31 14.4V14.5',
};

/** Whose circle it is, in its middle. */
function LimbMark({ limb, lefty, cx, cy }: { limb: Limb; lefty: boolean; cx: number; cy: number }) {
  const s = 1.3;
  const flip = limbSide(limb, lefty) === 'left' ? -1 : 1;
  const hand = limb === 'lead' || limb === 'other';
  return (
    <g
      className="circle-limb"
      transform={`translate(${cx - flip * 21 * s} ${cy - 22 * s}) scale(${flip * s} ${s})`}
    >
      <path className="fill" d={hand ? HAND.palm : FOOT.sole} />
      {hand ? (
        <path d={HAND.fingers} strokeWidth={6} />
      ) : (
        <>
          <path d={FOOT.bigToe} strokeWidth={7} />
          <path d={FOOT.toes} strokeWidth={4.6} />
        </>
      )}
    </g>
  );
}

/** The colour each ink is: the lanes' own, as on the chart, and the circle's for the rest (`circle.css`). */
function colourOf(ink: Ink): string {
  if (ink === 'cross' || ink === 'pulse' || ink === 'now' || ink === 'plain')
    return `var(--c-${ink})`;
  return LANE_DEFS[ink].color;
}

/** A hit that is a block rather than a disc. */
function BlockMark({ box, ...rest }: { box: Block } & React.SVGProps<SVGRectElement>) {
  return <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={4} {...rest} />;
}

/**
 * The circles, drawn (Phase 17). What stands still is React's, once a bar; the
 * playhead, the balls and the flashes are moved through the handle, straight
 * on the SVG, as the chart's playhead is: sixty frames a second render nothing.
 */
export const CircleCanvas = memo(function CircleCanvas({
  figures,
  join,
  lefty,
  label,
  ref,
}: {
  figures: CircleFigure[];
  /** Draw the lines that join each stream's hits. */
  join: boolean;
  lefty: boolean;
  /** What the picture says, for a screen reader. */
  label: string;
  ref?: React.Ref<CircleCanvasHandle>;
}) {
  const svg = useRef<SVGSVGElement>(null);
  /* The hits still flashing when the drawing under them changes: a bar's last
     hits, mostly, whose flash carries on over the first of the next. */
  const fading = useRef<Fading[]>([]);

  useImperativeHandle(ref, (): CircleCanvasHandle => {
    const all = (name: string) =>
      Array.from(svg.current?.querySelectorAll<SVGElement>(`[data-${name}]`) ?? []);
    const heads = all('head');
    const arms = all('arm');
    const flashes = all('flash');
    const tails = all('tail');
    const over = fading.current;
    let old = over.length > 0;
    // in the order they are drawn below
    const movers = figures.flatMap((f) => f.movers);
    const pointing = movers.filter((m) => m.pivot);
    const hits = figures.flatMap((f) => f.dots);
    // unknown, not dark: React hands an element, and the flash left on it, from one hit to another
    const glow = hits.map(() => -1);
    return {
      paint(beat, lit = false) {
        const shown = beat ? '1' : '0';
        heads.forEach((el, i) => {
          el.style.opacity = shown;
          if (!beat || !movers[i]) return;
          const [x, y] = movers[i].at(beat.at);
          el.setAttribute('cx', x.toFixed(2));
          el.setAttribute('cy', y.toFixed(2));
        });
        arms.forEach((el, i) => {
          el.style.opacity = shown;
          if (!beat || !pointing[i]) return;
          const { at, pivot } = pointing[i];
          const [x, y] = at(beat.at);
          if (typeof pivot === 'function') {
            const [x1, y1] = pivot(beat.at);
            el.setAttribute('x1', x1.toFixed(2));
            el.setAttribute('y1', y1.toFixed(2));
          }
          el.setAttribute('x2', x.toFixed(2));
          el.setAttribute('y2', y.toFixed(2));
        });
        flashes.forEach((el, i) => {
          const hit = hits[i];
          // since it sounded in this turn: one still to come in the bar has not
          const since = beat && lit && hit ? (beat.at - hit.at) * beat.seconds : -1;
          const age = since >= 0 ? since : FLASH_S;
          const left = Math.max(0, 1 - age / FLASH_S);
          if (left === glow[i]) return;
          glow[i] = left;
          el.style.opacity = left.toFixed(2);
          if (hit && left > 0) el.setAttribute('r', flashSize(hit.r, left));
        });
        const now = performance.now() / 1000;
        if (old) {
          old = false;
          tails.forEach((el, i) => {
            const f = lit ? over[i] : undefined;
            const left = f ? Math.max(0, f.until - now) / FLASH_S : 0;
            el.style.opacity = left.toFixed(2);
            if (!f || !left) return;
            old = true;
            el.style.stroke = f.colour;
            el.setAttribute('cx', String(f.x));
            el.setAttribute('cy', String(f.y));
            el.setAttribute('r', flashSize(f.r, left));
          });
        }
        fading.current = hits.flatMap(({ x, y, r, ink }, i) =>
          glow[i] > 0 ? [{ x, y, r, colour: colourOf(ink), until: now + glow[i] * FLASH_S }] : []
        );
      },
    };
  }, [figures]);

  return (
    <svg
      ref={svg}
      className="circle-svg"
      viewBox={`0 0 ${CIRCLE_BOX.w} ${CIRCLE_BOX.h}`}
      role="img"
      aria-label={label}
    >
      {figures.map((f) => (
        <g key={f.key} data-figure={f.key}>
          {f.limb ? <LimbMark limb={f.limb} lefty={lefty} cx={f.cx} cy={f.cy} /> : null}
          {f.name ? (
            <text
              className="circle-name"
              x={f.cx}
              y={f.nameY ?? f.cy + f.r + (f.limb ? 28 : 21)}
              style={f.nameInk && { fill: colourOf(f.nameInk) }}
            >
              {f.name}
            </text>
          ) : null}
          {f.guides?.map((g, i) => (
            <path
              key={i}
              className="circle-guide"
              d={g.path}
              style={g.ink && { stroke: colourOf(g.ink) }}
            />
          ))}
          {f.blocks?.map((b, i) => (
            <rect
              key={i}
              className="circle-block"
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx={4}
              style={{ fill: colourOf(b.ink) }}
            />
          ))}
          {f.rims.map((r) => (
            <circle key={r} className="circle-rim" cx={f.cx} cy={f.cy} r={r} />
          ))}
          {f.ticks.map((t, i) => (
            <circle
              key={i}
              className={t.beat ? 'circle-tick beat' : 'circle-tick'}
              cx={t.x}
              cy={t.y}
              r={(t.beat ? 4 : 2.4) * f.scale}
            />
          ))}
          {f.counts.map((t, i) => (
            <text
              key={i}
              className={t.beat ? 'circle-count beat' : 'circle-count'}
              x={t.x}
              y={t.y}
              style={t.ink && { fill: colourOf(t.ink) }}
            >
              {t.text}
            </text>
          ))}
          {join
            ? f.streams.map((s) => (
                <path
                  key={s.key}
                  className={s.dashed ? 'circle-join dashed' : 'circle-join'}
                  d={s.path}
                  style={{
                    stroke: colourOf(s.ink),
                    fill: s.filled ? colourOf(s.ink) : undefined,
                  }}
                />
              ))
            : null}
          {f.dots.map((d) => (
            <g key={d.key} className={`circle-dot ${d.look}`} style={{ color: colourOf(d.ink) }}>
              {d.box ? (
                <BlockMark box={d.box} data-lane={d.lane} />
              ) : (
                <circle
                  data-lane={d.lane}
                  cx={d.x}
                  cy={d.y}
                  r={d.r}
                  // a small ring keeps its hole
                  style={d.look === 'ring' ? { strokeWidth: Math.min(2.5, d.r * 0.45) } : undefined}
                />
              )}
              {d.look === 'cross' ? (
                <path
                  d={`M${d.x - d.r / 2} ${d.y - d.r / 2}l${d.r} ${d.r}m0 ${-d.r}l${-d.r} ${d.r}`}
                />
              ) : null}
            </g>
          ))}
          {f.dots.map((d) =>
            d.box ? (
              <BlockMark
                key={d.key}
                box={d.box}
                data-flash=""
                className="circle-flash"
                style={{ stroke: colourOf(d.ink), opacity: 0 }}
              />
            ) : (
              <circle
                key={d.key}
                data-flash=""
                className="circle-flash"
                cx={d.x}
                cy={d.y}
                r={d.r}
                style={{ stroke: colourOf(d.ink), opacity: 0 }}
              />
            )
          )}
          {f.movers.map((m) =>
            m.pivot ? (
              <line
                key={m.key}
                data-arm=""
                className={m.arm ? 'circle-arm bold' : 'circle-arm'}
                {...(typeof m.pivot === 'function' ? {} : { x1: m.pivot[0], y1: m.pivot[1] })}
                style={{ stroke: m.arm && colourOf(m.arm), opacity: 0 }}
              />
            ) : null
          )}
          {f.movers.map((m) => (
            <circle
              key={m.key}
              data-head=""
              className={m.kind === 'ring' ? 'circle-head' : 'circle-ball'}
              r={m.r}
              style={{ stroke: m.kind === 'ring' ? undefined : colourOf(m.ink), opacity: 0 }}
            />
          ))}
        </g>
      ))}
      {TAILS.map((i) => (
        <circle key={i} data-tail="" className="circle-flash" r={0} style={{ opacity: 0 }} />
      ))}
    </svg>
  );
});
