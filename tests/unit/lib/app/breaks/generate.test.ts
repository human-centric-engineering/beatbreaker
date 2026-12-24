/**
 * The generator, the critic's rejection sampler and the engraver, across every
 * style in every meter.
 *
 * These are the invariants the porting commits checked by hand (1ce3714d,
 * 6e2f065c). They are written as sweeps rather than examples because the
 * failure they guard against is one style in one meter quietly producing a bar
 * of the wrong length or a NaN coordinate — nothing a handful of cases would
 * find.
 */

import { describe, expect, it } from 'vitest';

import { CANDIDATES, critique, generateGood, playability } from '@/lib/app/breaks/critic';
import { engrave } from '@/lib/app/breaks/engrave';
import { deriveB, fitHands, generatePattern } from '@/lib/app/breaks/generate';
import { LANES, LANE_VALUES, PERC_LANES, handLanes, handsAt } from '@/lib/app/breaks/lanes';
import { METER_KEYS, meterOf, stepsOf } from '@/lib/app/breaks/meter';
import {
  partKey,
  playWritten,
  songBpm,
  songPartOf,
  songParts,
  withSong,
} from '@/lib/app/breaks/songs';
import { TEST_STYLE_KEYS, testStyles } from '@/tests/helpers/catalogue';
import type { Bar, Figure, Pattern, ResolvedStyle, Style } from '@/lib/app/breaks/types';
import { styleParamsSchema } from '@/lib/app/breaks/catalogue/schemas';
import type { SvgNode } from '@/lib/app/breaks/engrave';

/* The same style table the generator used to import, resolved once — the
   generator takes the style as an argument now, so the sweep feeds it in. Built
   once rather than per call so every combo sees the same style object, which is
   what `styleIn`'s per-style remap cache is keyed on. */
const STYLES = testStyles();

const COMBOS = TEST_STYLE_KEYS.flatMap((style) => METER_KEYS.map((meter) => ({ style, meter })));

/** Every combination once, in four parts: a check of the whole catalogue then
 * has its time limit for a quarter of the work, however many drummers join. */
const COMBO_PARTS = [0, 1, 2, 3].map((part) => ({
  part: part + 1,
  combos: COMBOS.filter((_, i) => i % 4 === part),
}));

function gen(style: string, meter: string, seed = 12345, bars = 2): Pattern {
  return generatePattern({ style: STYLES[style], meter, seed, bars, density: 50, ghosts: 50 });
}

function expectBarsFit(pat: Pattern, bars: number): void {
  const n = stepsOf(meterOf(pat.meter));
  // a written section of a song is as long as its bars, whatever was asked
  const section = songPartOf(STYLES[pat.style]?.params, pat.song)?.section;
  const written = section ? playWritten(section)?.bars : undefined;
  expect(pat.bars).toHaveLength(written?.length ?? bars);
  for (const bar of pat.bars) {
    for (const L of LANES) expect(bar[L]).toHaveLength(n);
  }
}

function hasNaN(nodes: SvgNode[]): boolean {
  return nodes.some(
    (n) =>
      Object.values(n.attrs).some((v) =>
        typeof v === 'number' ? !Number.isFinite(v) : /NaN|Infinity/.test(v)
      ) || (n.children ? hasNaN(n.children) : false)
  );
}

describe('the style table', () => {
  it('is 64 styles and 149 drummers in 15 meters — the numbers the site copy quotes', () => {
    const drummers = TEST_STYLE_KEYS.filter((k) => STYLES[k].params.drummer);
    expect(TEST_STYLE_KEYS.length - drummers.length).toBe(64);
    expect([...drummers].sort()).toEqual([
      'aeschliman',
      'alanwhite',
      'alexvanhalen',
      'aljackson',
      'amarfio',
      'baker',
      'barker',
      'bennybenjamin',
      'bernardpurdie',
      'billberry',
      'billward',
      'blakey',
      'bobbyelliott',
      'bonham',
      'bozzio',
      'brianblade',
      'bruford',
      'buckler',
      'buddyrich',
      'budgie',
      'burr',
      'carey',
      'carlpalmer',
      'carltonbarrett',
      'chadsmith',
      'changuito',
      'chrisfrantz',
      'cindyblackman',
      'clemburke',
      'clivebunker',
      'cobham',
      'colaiuta',
      'collins',
      'copeland',
      'cozypowell',
      'crover',
      'dannyseraphine',
      'davidsilveria',
      'davies',
      'dejohnette',
      'dennisdavis',
      'djfontana',
      'djjohnson',
      'downey',
      'earlhudson',
      'earlpalmer',
      'elvinjones',
      'errico',
      'erskine',
      'estepario',
      'fleetwood',
      'fredbelow',
      'gadd',
      'gadson',
      'garibaldi',
      'georgebrown',
      'ghoul',
      'grohl',
      'haake',
      'hakim',
      'halblaine',
      'harrison',
      'haynes',
      'hayward',
      'headon',
      'helders',
      'hoenig',
      'horaciohernandez',
      'jabostarks',
      'jerryallison',
      'jimgordon',
      'jimmychamberlin',
      'jimmycobb',
      'jizmak',
      'johndensmore',
      'jordison',
      'joshfreese',
      'jrrobinson',
      'kenneyjones',
      'kennyclarke',
      'klek',
      'koleoso',
      'krupa',
      'lennywhite',
      'levonhelm',
      'libertydevitto',
      'locust',
      'lombardo',
      'manukatche',
      'mattcameron',
      'maxweinberg',
      'mcbrain',
      'mikeclark',
      'mikejoyce',
      'miltonbanana',
      'mitchell',
      'moon',
      'morello',
      'newmark',
      'nickmason',
      'paice',
      'paulcook',
      'peart',
      'petercriss',
      'phillyjoe',
      'pistolallen',
      'porcaro',
      'portnoy',
      'prieto',
      'puente',
      'questlove',
      'reni',
      'rickallen',
      'ringo',
      'roach',
      'rogerhawkins',
      'rogertaylor',
      'rogertaylorduran',
      'rowntree',
      'rudd',
      'sanchez',
      'santadavis',
      'seankinney',
      'selway',
      'sheilae',
      'shrieve',
      'simonkirke',
      'simonphillips',
      'skinny',
      'sleeptoken',
      'slydunbar',
      'stephenmorris',
      'stevejordan',
      'stevenadler',
      'stevesmith',
      'stubblefield',
      'taylorhawkins',
      'tommyramone',
      'tonyallen',
      'tonythompson',
      'tonywilliams',
      'trecool',
      'ulrich',
      'urieljones',
      'vinniepaul',
      'watts',
      'woodmansey',
      'yussefdayes',
      'zigaboo',
    ]);
    // 13 time signatures: 4/4 is there three times, in sixteenths, sextuplets and eighths
    expect(METER_KEYS).toHaveLength(15);
    expect(new Set(METER_KEYS.map((k) => k.split('-')[0])).size).toBe(13);
    expect(COMBOS).toHaveLength(3195);
    expect(COMBO_PARTS.flatMap(({ combos }) => combos)).toHaveLength(COMBOS.length);
  });
});

describe('generatePattern', () => {
  it('generates every style in every meter at the meter’s step count', () => {
    for (const { style, meter } of COMBOS) {
      const pat = gen(style, meter);
      expect(pat.style).toBe(style);
      expect(pat.meter).toBe(meter);
      expectBarsFit(pat, 2);
    }
  });

  it('writes only legal values into every lane', () => {
    // the lane's own values (a style that writes its bars out can ask for a half-open hat or a china)
    const max = Object.fromEntries(LANES.map((L) => [L, LANE_VALUES[L].length]));
    /* Collected and asserted once: an expect per value is close to a million
       of them across every style and meter, which is the whole of the time. */
    const illegal: string[] = [];
    for (const { style, meter } of COMBOS) {
      for (const bar of gen(style, meter, 777, 4).bars) {
        for (const L of LANES) {
          for (const v of bar[L]) {
            if (!Number.isInteger(v) || v < 0 || v > max[L])
              illegal.push(`${style} ${meter} ${L}=${v}`);
          }
        }
      }
    }
    expect(illegal).toEqual([]);
  });

  it('is deterministic: same seed and options give an identical pattern', () => {
    for (const { style, meter } of COMBOS.filter((_, i) => i % 7 === 0)) {
      expect(JSON.stringify(gen(style, meter, 99, 4))).toBe(
        JSON.stringify(gen(style, meter, 99, 4))
      );
    }
  });

  it('gives a different pattern for a different seed', () => {
    const distinct = new Set(
      Array.from({ length: 20 }, (_, i) => JSON.stringify(gen('funk', '4/4', i + 1).bars))
    );
    expect(distinct.size).toBeGreaterThan(10);
  });

  it('honours the bar count from one to eight', () => {
    for (const bars of [1, 2, 3, 4, 8]) expectBarsFit(gen('funk', '4/4', 5, bars), bars);
  });
});

describe('deriveB', () => {
  it('derives a B section from every A without changing its shape or the A', () => {
    for (const { style, meter } of COMBOS) {
      const a = gen(style, meter);
      const before = JSON.stringify(a);
      const b = deriveB(a, STYLES[style].params);
      expect(JSON.stringify(a)).toBe(before);
      expect(b.style).toBe(style);
      expect(b.meter).toBe(meter);
      expect(b.seed).not.toBe(a.seed);
      expectBarsFit(b, a.bars.length);
    }
  });
});

describe('generateGood', () => {
  it('keeps a playable candidate whenever one exists, and counts what it rejected', () => {
    for (const { style, meter } of COMBOS.filter((_, i) => i % 3 === 0)) {
      const res = generateGood(
        { style: STYLES[style], meter, seed: 4242, bars: 2, density: 50, ghosts: 50 },
        100
      );
      // a song is served the first part two hands and two feet can play; a groove is the best of all
      if (res.pattern.song) expect(res.tries).toBe(res.rejected + 1);
      else expect(res.tries).toBe(CANDIDATES);
      expect(res.rejected).toBeGreaterThanOrEqual(0);
      expect(res.rejected).toBeLessThanOrEqual(CANDIDATES);
      if (res.rejected < CANDIDATES) expect(playability(res.pattern, 100).hard).toBe(true);
      expectBarsFit(res.pattern, 2);
    }
  });

  it.each(COMBO_PARTS)(
    'keeps a findable backbeat in every style in every meter, where it makes the groove up (part $part of 4)',
    ({ combos }) => {
      for (const { style, meter } of combos) {
        const { pattern } = generateGood(
          { style: STYLES[style], meter, seed: 31, bars: 2, density: 50, ghosts: 50 },
          100
        );
        // a song's part has the backbeat the record has, or none
        if (pattern.song) continue;
        const backbeat = playability(pattern, 100).checks[3];
        expect(backbeat.label).toMatch(/backbeat|2 and 4/);
        expect({ style, meter, ok: backbeat.ok }).toEqual({ style, meter, ok: true });
      }
    }
  );

  it('scores within 0–100', () => {
    for (const { style, meter } of COMBOS.filter((_, i) => i % 5 === 0)) {
      const { score } = critique(gen(style, meter));
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});

describe('engrave', () => {
  it('engraves every style in every meter with no NaN and one anchor per step', () => {
    for (const { style, meter } of COMBOS) {
      const pat = gen(style, meter);
      const out = engrave(pat, null, { scale: 1, perSystem: 2, guides: true, sticking: true });
      const steps = stepsOf(meterOf(meter));
      expect(out.steps).toBe(steps);
      expect(out.map).toHaveLength(pat.bars.length * steps);
      for (const a of out.map) {
        for (const v of [a.x, a.y, a.w, a.h]) expect(Number.isFinite(v)).toBe(true);
      }
      expect(Number.isFinite(out.width) && out.width > 0).toBe(true);
      expect(Number.isFinite(out.height) && out.height > 0).toBe(true);
      expect(hasNaN(out.nodes)).toBe(false);
    }
  });

  it('places the playhead anchors left to right within a system', () => {
    const pat = gen('funk', '4/4', 1, 1);
    const { map } = engrave(pat, null, { scale: 1, perSystem: 1 });
    for (let i = 1; i < map.length; i++) expect(map[i].x).toBeGreaterThan(map[i - 1].x);
  });
});

describe('two hands', () => {
  const tom = (b: Pattern['bars'][number], j: number) => !!(b.t1[j] || b.t2[j] || b.t3[j]);

  it.each(COMBO_PARTS)(
    'never writes a step that needs more than two hands on the kit, in any style or meter (part $part of 4)',
    ({ combos }) => {
      for (const { style, meter } of combos) {
        for (const seed of [1, 2, 3]) {
          const a = generatePattern({
            style: STYLES[style],
            seed,
            bars: 4,
            density: 80,
            ghosts: 80,
            meter,
          });
          for (const p of [a, deriveB(a, STYLES[style].params)]) {
            const lanes = handLanes(p.perc);
            p.bars.forEach((b) => {
              for (let i = 0; i < b.k.length; i++)
                expect(handsAt(b, i, lanes)).toBeLessThanOrEqual(2);
            });
          }
        }
      }
    }
  );

  it('puts no cymbal accent of its own just before a step that takes both hands', () => {
    // Big Swing Face writes the ride and the snare together on the triplets, at 188
    const song = 'big-swing-face';
    const written = withSong(STYLES.buddyrich.params, song).figures ?? [];
    const writtenCrash = new Set(
      written.flatMap(([f]) => [...(f.c ?? '')].flatMap((v, i) => (v === '.' ? [] : [i])))
    );
    for (let seed = 1; seed <= 40; seed++) {
      const p = generatePattern({
        style: STYLES.buddyrich,
        song,
        seed,
        bars: 4,
        density: 50,
        ghosts: 50,
      });
      const lanes = handLanes(p.perc);
      p.bars.forEach((b) => {
        for (let i = 0; i + 1 < b.k.length; i++)
          if (b.c[i] && !writtenCrash.has(i))
            expect(handsAt(b, i + 1, lanes), `seed ${seed}, step ${i}`).toBeLessThan(2);
      });
    }
  });

  it('lifts the hats and ride off through a tom fill', () => {
    for (const style of TEST_STYLE_KEYS) {
      const p = generatePattern({
        style: STYLES[style],
        seed: 7,
        bars: 4,
        density: 60,
        ghosts: 50,
      });
      p.bars.forEach((b) => {
        for (let i = 0; i < b.k.length; i++) {
          if (tom(b, i) && (tom(b, i - 1) || tom(b, i + 1))) {
            expect(b.h[i]).toBe(0);
            expect(b.r[i]).toBe(0);
          }
        }
      });
    }
  });

  it('drops the hand hats where a cowbell on the kit keeps the time, and keeps the backbeat', () => {
    const p = generatePattern({ style: STYLES.mambo, seed: 3, bars: 2, density: 60, ghosts: 50 });
    const bell = (['p1', 'p2'] as const).find((L) => p.perc[L] === 'cowbell')!;
    expect(bell).toBeDefined();
    p.bars.forEach((b) => {
      for (let i = 0; i < b.k.length; i++) if (b[bell][i] && b.s[i]) expect(b.h[i]).toBe(0);
      for (const x of p.backbeats) if (x < b.k.length) expect(b[p.bbLane][x]).toBeGreaterThan(0);
    });
  });

  it('fitting a fitted pattern changes nothing, and never adds a note', () => {
    const p = generatePattern({ style: STYLES.songo, seed: 11, bars: 4, density: 70, ghosts: 70 });
    const before = JSON.stringify(p.bars);
    fitHands(p);
    expect(JSON.stringify(p.bars)).toBe(before);

    const crowded = generatePattern({
      style: STYLES.funk,
      seed: 5,
      bars: 1,
      density: 50,
      ghosts: 50,
    });
    crowded.bars[0].t2[4] = 1;
    crowded.bars[0].t1[4] = 1;
    const notes = (q: Pattern) =>
      q.bars.flatMap((b) => LANES.flatMap((L) => b[L])).filter(Boolean).length;
    const was = notes(crowded);
    fitHands(crowded);
    expect(notes(crowded)).toBeLessThan(was);
    expect(handsAt(crowded.bars[0], 4, handLanes(crowded.perc))).toBeLessThanOrEqual(2);
  });
});

describe('double kick', () => {
  /** The longest run of kicks in a row, anywhere in the pattern. */
  const longestRun = (pat: Pattern) =>
    Math.max(
      ...pat.bars.map((b) => {
        let best = 0;
        let run = 0;
        for (const v of b.k) best = Math.max(best, (run = v ? run + 1 : 0));
        return best;
      })
    );

  it('carries the double pedal with the pattern from every double-kick style, and no other', () => {
    for (const key of TEST_STYLE_KEYS) {
      const pat = gen(key, '4/4');
      // a song, or a section of one, may turn it on for itself (Forty Six & 2's post-chorus)
      expect(!!pat.attrs.doubleKick).toBe(!!withSong(STYLES[key].params, pat.song).doubleKick);
    }
    expect(
      ['gallop', 'thrash', 'doublekick', 'groove'].every((k) => STYLES[k].params.doubleKick)
    ).toBe(true);
    // heavy metal and doom are one pedal, the left foot on the hats
    expect(['metal', 'doom'].some((k) => STYLES[k].params.doubleKick)).toBe(false);
  });

  it('writes runs of 16ths on the kick that a single-pedal style never would', () => {
    expect(longestRun(gen('doublekick', '4/4', 7, 4))).toBeGreaterThanOrEqual(8);
    expect(longestRun(gen('rock', '4/4', 7, 4))).toBeLessThanOrEqual(2);
  });

  it('passes the playability check on a double pedal, and fails the same notes without one', () => {
    const pat = gen('doublekick', '4/4', 7, 4);
    // sixteenths at 190: quicker than one foot keeps up, not two
    const ok = playability(pat, 190);
    expect(ok.hard).toBe(true);
    expect(ok.checks[1]).toEqual({
      ok: true,
      kind: 'groove',
      label: 'Kick runs go to the double pedal',
    });
    expect(ok.checks[5]).toEqual({
      ok: true,
      kind: 'body',
      limbs: 'feet',
      label: 'Two feet keep up with the kick at 190 BPM',
    });

    const single = playability({ ...pat, attrs: { ...pat.attrs, doubleKick: false } }, 190);
    expect(single.hard).toBe(false);
    expect(single.checks[1]).toEqual({
      ok: false,
      kind: 'groove',
      label: 'No triple 16ths on the kick',
    });
    expect(single.checks[4].ok).toBe(false);
    expect(single.checks[5]).toEqual({
      ok: false,
      kind: 'body',
      limbs: 'feet',
      label: 'The feet keep up at 190 BPM',
    });
  });

  it('keeps the gallop a gallop: an 8th and two 16ths, beat after beat', () => {
    const pat = gen('gallop', '4/4', 7, 4);
    const cells = pat.bars.flatMap((b) => [0, 4, 8, 12].map((s) => b.k.slice(s, s + 4).join('')));
    expect(cells.filter((c) => c === '1011').length).toBeGreaterThan(cells.length / 2);
  });
});

describe('written-out bars (figures)', () => {
  const row = (v: number[]) => v.map((x) => (x ? String(x) : '.')).join('');
  /** A style with one figure, or two, and nothing else to choose from. */
  function figureStyle(
    figures: Array<[Figure, number]>,
    extra: Partial<Style> = {}
  ): ResolvedStyle {
    const base = STYLES.rock;
    return {
      ...base,
      // rock writes its own fills; a test figure ends on the generic ones unless it says otherwise
      params: { ...base.params, figures, fills: undefined, ...extra },
    };
  }

  it('plays the figure as written, with a crash on the one', () => {
    const fig: Figure = { h: '4.4.4.4.4.4.4.4.', s: '....3.......3...', k: '1.1...1.1.1...1.' };
    const st = figureStyle([[fig, 1]]);
    const pat = generatePattern({ style: st, seed: 3, bars: 1, density: 50, ghosts: 0 });
    const b = pat.bars[0];
    expect(row(b.s)).toBe('....3.......3...');
    expect(row(b.k)).toBe('1.1...1.1.1...1.');
    // the hand leaves the hats for the crash on the one
    expect(b.c[0]).toBe(1);
    expect(row(b.h)).toBe('..4.4.4.4.4.4.4.');
    expect(pat.backbeats).toEqual([4, 12]);
  });

  it('reads the backbeat off the figures: half-time on 3, a skank on every "and"', () => {
    const half = figureStyle([
      [{ c: '3...3...3...3...', s: '........3.......', k: '1111111111111111' }, 1],
    ]);
    expect(
      generatePattern({ style: half, seed: 1, bars: 2, density: 50, ghosts: 0 }).backbeats
    ).toEqual([8]);
    const skank = figureStyle([
      [{ c: '1...1...1...1...', s: '..3...3...3...3.', k: '1...1...1...1...' }, 1],
    ]);
    const pat = generatePattern({ style: skank, seed: 1, bars: 2, density: 50, ghosts: 0 });
    expect(pat.backbeats).toEqual([2, 6, 10, 14]);
    expect(playability(pat, 200).checks[3].ok).toBe(true);
  });

  it('ends a phrase on a written fill, right-aligned to the bar, the kick running on under it', () => {
    const fill: Figure = { s: '33......', t1: '..22....', t2: '....22..', t3: '......22' };
    const st = figureStyle(
      [[{ c: '1...1...1...1...', s: '....3.......3...', k: '1111111111111111' }, 1]],
      { fills: [[fill, 1]], doubleKick: true }
    );
    // some seed fills the phrase: a fill goes in four times in five
    const filled = [1, 2, 3, 4, 5, 6]
      .map((seed) => generatePattern({ style: st, seed, bars: 2, density: 50, ghosts: 0 }).bars[1])
      .find((b) => b.t3[15]);
    expect(filled).toBeDefined();
    const b = filled!;
    expect(row(b.s.slice(8))).toBe('33......');
    expect(row(b.t1.slice(8))).toBe('..22....');
    expect(row(b.t3.slice(8))).toBe('......22');
    // the crash stops for the fill; the feet do not
    expect(row(b.c.slice(8))).toBe('........');
    expect(row(b.k)).toBe('1111111111111111');
  });

  it('falls back on the kick cells in a meter the figures are not written for', () => {
    const st = figureStyle([
      [{ c: '1...1...1...1...', s: '....3.......3...', k: '1111111111111111' }, 1],
    ]);
    const pat = generatePattern({
      style: st,
      meter: '7/8',
      seed: 4,
      bars: 2,
      density: 50,
      ghosts: 0,
    });
    expectBarsFit(pat, 2);
    expect(pat.bars[0].c.some((v, i) => v && i > 0)).toBe(false);
  });

  it('writes every metal style out as figures, playable and with nothing closed on the hats over a kick run', () => {
    for (const key of ['metal', 'gallop', 'thrash', 'doublekick', 'groove', 'doom']) {
      const params = STYLES[key].params;
      expect(params.figures?.length).toBeGreaterThan(3);
      expect(params.kit).toBeTruthy();
      for (const [f] of [...(params.figures ?? []), ...(params.fills ?? [])]) {
        const rows = Object.values(f);
        // a figure's rows all one length; a whole-bar figure is the bar
        expect(new Set(rows.map((r) => r?.length)).size).toBe(1);
      }
      for (const [f] of params.figures ?? []) {
        expect(f.k?.length).toBe(16);
        /* With the left foot gone to the second pedal, the hats are either a
           wash left half-open or not played: a closed 8th is a single-pedal
           verse. */
        if (params.doubleKick && /111/.test(f.k ?? '')) expect(f.h ?? '').not.toMatch(/1/);
      }
      for (let seed = 1; seed <= 40; seed++) {
        const pat = generatePattern({ style: STYLES[key], seed, bars: 4, density: 50, ghosts: 50 });
        const bpm = (params.bpm[0] + params.bpm[1]) / 2;
        expect(playability(pat, bpm).hard).toBe(true);
      }
    }
  });

  it('gives a metal phrase more than one beat in it', () => {
    const shapes = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const pat = generatePattern({
        style: STYLES.doublekick,
        seed,
        bars: 4,
        density: 50,
        ghosts: 0,
      });
      for (const b of pat.bars)
        shapes.add(`${row(b.c)}|${row(b.r)}|${row(b.h)}|${row(b.s)}|${row(b.k)}`);
    }
    expect(shapes.size).toBeGreaterThan(10);
  });
});

describe('a two-bar figure in an odd phrase', () => {
  // the second bar alone has the kick on 3 and the hat open on its "and"
  const style: ResolvedStyle = {
    ...STYLES.rock,
    params: {
      ...STYLES.rock.params,
      figures: [
        [
          {
            h: '1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.',
            s: '....2.......2.......2.......2...',
            k: '1.......................1.......',
          },
          1,
        ],
      ],
      fills: [],
      fillChance: 0,
      midFills: 0,
    },
  };

  it('plays its bars in turn through the split, never its first bar twice running', () => {
    const halves = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const pat = generatePattern({ style, seed, bars: 7, density: 50, ghosts: 0 });
      const second = pat.bars.map((b) => b.k[8] > 0);
      expect(second, `seed ${seed}`).toEqual([false, true, false, true, false, true, false]);
      halves.add(pat.bars.findIndex((b, i) => i > 0 && b.c[0] > 0));
    }
    // both the split phrase (a crash on bar 4) and the whole one were drawn
    expect(halves).toEqual(new Set([3, -1]));
  });
});

describe('fills inside the phrase (midFills)', () => {
  const row = (v: number[]) => v.map((x) => (x ? String(x) : '.')).join('');
  const fill: Figure = { t1: '2..2..2.', t3: '.2..2..2', k: '..1..1..' };
  const withFills = (extra: Partial<Style>): ResolvedStyle => ({
    ...STYLES.rock,
    params: {
      ...STYLES.rock.params,
      figures: [[{ h: '1.1.1.1.1.1.1.1.', s: '....3.......3...', k: '1.......1.......' }, 1]],
      fills: [[fill, 1]],
      ...extra,
    },
  });
  const filled = (b: { t3: number[] }) => row(b.t3.slice(8)) === '.2..2..2';

  it('fills every bar that ends a pair when it is 1, and never the bars that start one', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const pat = generatePattern({
        style: withFills({ midFills: 1 }),
        seed,
        bars: 8,
        density: 50,
        ghosts: 0,
      });
      expect([1, 3, 5].map((i) => filled(pat.bars[i]))).toEqual([true, true, true]);
      expect([0, 2, 4, 6].map((i) => filled(pat.bars[i]))).toEqual([false, false, false, false]);
    }
  });

  it('fills the bar leading into the second half of a six-bar phrase, never its crash bar', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const pat = generatePattern({
        style: withFills({ midFills: 1 }),
        seed,
        bars: 6,
        density: 50,
        ghosts: 0,
      });
      const inside = [0, 1, 2, 3, 4].map((i) => filled(pat.bars[i]));
      // split 3 + 3: the bar before the crash on bar 4; unsplit: pairs from the end
      const split = [false, false, true, false, false];
      const whole = [false, true, false, true, false];
      expect([split, whole]).toContainEqual(inside);
      seen.add(JSON.stringify(inside));
    }
    expect(seen.size).toBe(2);
  });

  it('fills only the last bar without it, and leaves the stream as it was at 0', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const opts = { seed, bars: 8, density: 50, ghosts: 50 };
      const none = generatePattern({ style: withFills({}), ...opts });
      expect(none.bars.slice(0, 7).some(filled)).toBe(false);
      expect(generatePattern({ style: withFills({ midFills: 0 }), ...opts })).toEqual(none);
    }
  });

  it('fills inside the phrase on the kick-cell path too, leaving the first bar alone', () => {
    const cells = (midFills?: number): ResolvedStyle => ({
      ...STYLES.funk,
      params: { ...STYLES.funk.params, midFills },
    });
    let changed = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const opts = { seed, bars: 4, density: 50, ghosts: 0 };
      const plain = generatePattern({ style: cells(), ...opts });
      const busy = generatePattern({ style: cells(1), ...opts });
      expect(busy.bars[0]).toEqual(plain.bars[0]);
      if (JSON.stringify(busy.bars[1]) !== JSON.stringify(plain.bars[1])) changed++;
    }
    expect(changed).toBeGreaterThan(5);
  });

  it('makes the drummers who fill more fill more', () => {
    const count = (key: string, song?: string) => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const pat = generatePattern({
          style: STYLES[key],
          song,
          seed,
          bars: 8,
          density: 50,
          ghosts: 0,
        });
        // midFills off for the style and for every one of its songs
        const params = STYLES[key].params;
        const songs = params.songs?.map((sg) => ({
          ...sg,
          params: { ...sg.params, midFills: undefined },
        }));
        const plain = generatePattern({
          style: { ...STYLES[key], params: { ...params, midFills: undefined, songs } },
          song,
          seed,
          bars: 8,
          density: 50,
          ghosts: 0,
        });
        for (const i of [1, 3, 5])
          if (JSON.stringify(pat.bars[i]) !== JSON.stringify(plain.bars[i])) n++;
      }
      return n;
    };
    /* Mitchell at a half, Bonham at a quarter, of 180 bars that could be filled; Bonham
       on Black Dog, as his songs in sections fill only where the tabs do */
    expect(count('mitchell')).toBeGreaterThan(count('bonham', 'black-dog'));
    expect(count('bonham', 'black-dog')).toBeGreaterThan(20);
  });
});

describe('Clyde Stubblefield', () => {
  it('plays Cold Sweat as written, with no kick on 1', () => {
    let open = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const pat = generatePattern({
        style: STYLES.stubblefield,
        seed,
        bars: 4,
        density: 50,
        ghosts: 50,
      });
      open += pat.bars.filter((b) => !b.k[0]).length;
    }
    expect(open).toBeGreaterThan(0);
  });
});

describe('the rock, jazz and blues styles', () => {
  // every style written out as figures, bar metal, which has its own tests above
  const METAL = ['metal', 'gallop', 'thrash', 'doublekick', 'groove', 'doom'];
  const ROCK = TEST_STYLE_KEYS.filter((k) => STYLES[k].params.figures && !METAL.includes(k));
  /* a stack is the nearest thing the crash lane has to a china; Lombardo and
     Haake, metal drummers filed with the drummers, play real ones, as Carey
     does in Tool, and Cobham hung his upside down. So do the masked drummers
     whose kits have them (Jordison, Skinny, Jizmak, II), Ghost's records (Rats,
     in its human tab) and the Locust's Factories, from its only tab, a
     machine's. Neil Peart's Wuhan china is in seven of his songs' tabs, Keith
     Moon's is in Who Are You's verse; Josh Freese's is in The Outsider's tab, and
     Carl Palmer's 22" 2002 China in Tarkus's; Clay Aeschliman's Meinl chinas
     and stacks in Polyphia's scores */
  const CHINA_PLAYERS = [
    'yussefdayes',
    // Clive Burr's chinas in the Phantom of the Opera tab (GM 52)
    'burr',
    'lombardo',
    'cobham',
    'haake',
    'carey',
    'jordison',
    'skinny',
    'jizmak',
    'sleeptoken',
    'ghoul',
    'locust',
    'peart',
    'moon',
    'portnoy',
    'joshfreese',
    'carlpalmer',
    'aeschliman',
  ];
  /* A clave groove is a few bars that stay in clave, not a stock of grooves to
     vary: Puente's, Changuito's and Prieto's own figures are two each, and
     their songs carry the rest; Puente's fills are two, the abanico and its answer. The
     clave itself is held in `jazz-latin.test.ts`. Agbekor and the mozambique
     are the same: a few bars over their bell and clave, held in
     `genre-timelines.test.ts`. */
  const CLAVE_DRUMMERS = ['puente', 'changuito', 'prieto', 'agbekor', 'mozambique'];

  it('covers the rock, jazz and blues groups', () => {
    for (const k of ['rock', 'rockabilly', 'bebop', 'modal', 'brushes', 'slowblues', 'boogie'])
      expect(ROCK).toContain(k);
  });
  const row = (v: number[]) => v.map((x) => (x ? String(x) : '.')).join('');

  /* Every rock, jazz and blues style through the generator and the critic,
     every song of every drummer 40 times: one test per style, so each new
     drummer adds a test rather than growing one shared limit (the whole set
     was about 58s alone on 2026-10-20, and past 300s inside a coverage run). */
  it.each(ROCK)(
    'writes %s out as figures and fills that play, in its own meter',
    (key) => {
      const params = STYLES[key].params;
      const n = stepsOf(meterOf(params.meter ?? '4/4'));
      const clave = CLAVE_DRUMMERS.includes(key);
      expect(params.figures?.length, key).toBeGreaterThan(clave ? 1 : 3);
      expect(params.fills?.length, key).toBeGreaterThan(clave ? 1 : 2);
      for (const [f] of params.figures ?? []) {
        for (const r of Object.values(f)) expect(r?.length).toBe(n);
      }
      // nobody outside metal plays a china, bar Yussef Dayes's cymbal stack
      const china = CHINA_PLAYERS.includes(key);
      for (const [f] of [...(params.figures ?? []), ...(params.fills ?? [])])
        if (!china) expect(f.c ?? '').not.toMatch(/3/);
      // a style with songs is played song by song, each in its own meter and at its own tempo
      const runs = params.songs?.map((song) => ({ song, merged: withSong(params, song.key) })) ?? [
        { song: undefined, merged: params },
      ];
      for (const { song, merged } of runs) {
        const meter = merged.meter;
        const n = stepsOf(meterOf(meter ?? '4/4'));
        // a written section plays its bars, which the schema holds to its meter, and draws on nothing
        const section = songPartOf(params, song?.key)?.section;
        const written = section ? playWritten(section)?.bars : undefined;
        const drawn = written ? [] : [...(merged.figures ?? []), ...(merged.fills ?? [])];
        for (const [f] of [...drawn, ...(written ?? []).map((w): [Figure, number] => [w, 1])])
          if (!china) expect(f.c ?? '').not.toMatch(/3/);
        for (const [f] of written ? [] : (merged.fills ?? []))
          for (const r of Object.values(f)) expect(r?.length ?? 0).toBeLessThanOrEqual(n);
        // a figure is a bar, or two bars that play in turn
        for (const [f] of written ? [] : (merged.figures ?? []))
          for (const r of Object.values(f)) expect([n, 2 * n]).toContain(r?.length);
        // the break's tempo: a section at a ratio names its range at the speed it plays
        const [lo, hi] = song ? songBpm(params, song) : merged.bpm;
        const bpm = (lo + hi) / 2;
        let soft = 0;
        for (let seed = 1; seed <= 40; seed++) {
          const opts = {
            style: STYLES[key],
            song: song?.key,
            meter,
            seed,
            bars: 4,
            density: 50,
            ghosts: 50,
          };
          const pat = generatePattern(opts);
          const hard = playability(pat, bpm).hard;
          if (!china) for (const b of pat.bars) expect(b.c.includes(3)).toBe(false);
          if (!song) {
            expect({ key, seed, hard }).toEqual({ key, seed, hard: true });
            continue;
          }
          /* A song's bars are transcriptions, as busy as the record: once in a
             while one meets a busy fill and the critic calls the bar airless.
             What New serves is generateGood's pick, which never is. */
          if (!hard) soft++;
          expect({
            key,
            song: song.key,
            seed,
            served: playability(generateGood(opts, bpm).pattern, bpm).hard,
          }).toEqual({
            key,
            song: song.key,
            seed,
            served: true,
          });
        }
        expect({ key, song: song?.key, soft: soft <= 4 }).toEqual({
          key,
          song: song?.key,
          soft: true,
        });
      }
    },
    120_000
  );

  it('keeps a jazz backbeat on 2 and 4 when the hat foot plays every beat', () => {
    // post-bop's foot chicks on all four; its backbeats are still the style's own
    for (let seed = 1; seed <= 10; seed++) {
      const pat = generatePattern({
        style: STYLES.postbop,
        seed,
        bars: 4,
        density: 50,
        ghosts: 50,
      });
      for (const b of pat.backbeats) expect(STYLES.postbop.params.backbeats).toContain(b);
    }
  });

  it('gives a different break on each press of New', () => {
    /* Davies holds one bar through a phrase by design (two to eight notes a
       bar, fills almost never), so now and then two of twelve presses land
       on the same bar of the same song. Agbekor's bell, rattle, kagan and
       dance beat never change; only the lead drum's calls do. Milton Banana's
       brushed bossa holds its groove, his hat never opens, and his accents
       land on the crash, which this does not compare. El Estepario
       Siberiano's exercises are written out bar by bar, and an exercise plays
       as it is taught, so two presses on one of its steps are the same bar.
       Everybody Wants Some's chorus is two figures, one most of the time, and
       its tab's fill: since the critic judges a written fill as a fill it is
       served whole, and often, so two presses may be the same chorus. Keep It
       Greasey is one groove Colaiuta hardly moves off, and most presses land
       on it. */
    const STILL = ['davies', 'agbekor', 'miltonbanana', 'estepario', 'alexvanhalen', 'colaiuta'];
    /* The Glamorous Life's intro is Prince's Linn, one bar held, and low seeds
       land on it. Santa Davis's Bush Doctor holds one figure through each
       section, as its tab does (the verse x15, the chorus x38), so a whole
       song is held for him. Those presses count once, and every other must
       differ. */
    const HELD: Record<string, string> = {
      sheilae: 'the-glamorous-life:A',
      santadavis: 'bush-doctor-live',
      // You: its sections play the tab's few bars as written
      sanchez: 'you',
      // Where Did Our Love Go's chorus is one groove, as its tab writes it (x18)
      pistolallen: 'where-did-our-love-go:D',
      // Peggy Sue is one tom paradiddle bar for 89 bars, as both human tabs write it
      jerryallison: 'peggy-sue',
    };
    for (const key of ROCK) {
      const params = STYLES[key].params;
      const breaks = new Set<string>();
      const writtenSeen = new Set<string>();
      let held = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const { pattern } = generateGood(
          { style: STYLES[key], meter: params.meter, seed, bars: 4, density: 50, ghosts: 50 },
          (params.bpm[0] + params.bpm[1]) / 2
        );
        const hold = HELD[key];
        // a part key holds one section; a song key holds every section of it
        if (hold && (pattern.song === hold || pattern.song?.startsWith(`${hold}:`))) {
          held++;
          continue;
        }
        /* A written section is the record's bars, the same on every press: a
           second press on one counts as held, as the record would play it. */
        if (songPartOf(params, pattern.song)?.section?.written) {
          if (writtenSeen.has(pattern.song!)) {
            held++;
            continue;
          }
          writtenSeen.add(pattern.song!);
        }
        // the toms too: agbekor's bars differ in the lead drum's calls round them
        breaks.add(
          pattern.bars
            .map((b) => [b.h, b.r, b.s, b.k, b.t1, b.t2, b.t3].map(row).join('|'))
            .join('/')
        );
      }
      const want = (held ? 12 - held - 1 : 10) - (STILL.includes(key) ? 2 : 0);
      expect({ key, distinct: breaks.size >= want }).toEqual({ key, distinct: true });
    }
  });
});

describe('the figure schema', () => {
  const parse = (figures: unknown) =>
    styleParamsSchema.safeParse({ ...STYLES.rock.params, figures }).success;

  it('takes a figure in the lanes’ own values', () => {
    expect(parse([[{ c: '3...', h: '4.4.', k: '1111' }, 1]])).toBe(true);
  });

  it('refuses rows of different lengths, values a lane does not have, and anything but digits and rests', () => {
    expect(parse([[{ s: '....3...', k: '1111' }, 1]])).toBe(false);
    expect(parse([[{ c: '5...' }, 1]])).toBe(false);
    expect(parse([[{ k: 'x.x.' }, 1]])).toBe(false);
  });
});

describe('the swing range schema', () => {
  const parse = (extra: Partial<Style>) =>
    styleParamsSchema.safeParse({ ...STYLES.rock.params, ...extra }).success;

  it('takes a range, low end first, with the style’s own swing inside it', () => {
    expect(parse({ swing: 70, swingRange: [60, 80] })).toBe(true);
    expect(parse({ swing: 60, swingRange: [60, 60] })).toBe(true);
    expect(parse({ swing: 10, swingRange: undefined })).toBe(true);
  });

  it('refuses a range high end first, or one the style’s own swing is outside', () => {
    expect(parse({ swing: 70, swingRange: [80, 60] })).toBe(false);
    expect(parse({ swing: 40, swingRange: [60, 80] })).toBe(false);
    expect(parse({ swing: 90, swingRange: [60, 80] })).toBe(false);
  });
});

describe('anticipations, fills that grow, and a build', () => {
  // Mitchell's own params without his songs, so the figures below are the ones played
  const base = (over: Partial<Style>): ResolvedStyle => {
    const { songs: _songs, ...params } = STYLES.mitchell.params;
    return {
      ...STYLES.mitchell,
      params: { ...params, anticipate: 0, fillsGrow: false, build: false, ...over },
    };
  };
  const opts = { bars: 8, density: 50, ghosts: 0 };

  it('lands a crash and kick on the "and" of 4, tied over, and never into the first bar', () => {
    let seen = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const pat = generatePattern({ style: base({ anticipate: 1, midFills: 1 }), seed, ...opts });
      const n = pat.bars[0].k.length;
      pat.bars.forEach((b, i) => {
        if (i === pat.bars.length - 1 || !(b.c[n - 2] && b.k[n - 2] && !b.c[n - 1])) return;
        const next = pat.bars[i + 1];
        if (next.c[0] || next.k[0]) return;
        seen++;
        expect(b.s[n - 1]).toBe(0);
      });
      expect(pat.bars[0].c[0]).toBe(1);
    }
    expect(seen).toBeGreaterThan(30);
  });

  it('draws nothing for them at 0 or false, so a style without them is untouched', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const off = generatePattern({ style: base({}), seed, ...opts });
      const absent = generatePattern({
        style: base({ anticipate: undefined, fillsGrow: undefined, build: undefined }),
        seed,
        ...opts,
      });
      expect(off).toEqual(absent);
    }
  });

  it('keeps the long fills for the end of the phrase', () => {
    const fills: Array<[Figure, number]> = [
      [{ t2: '2.2.2.2.2.2.2.2.' }, 1],
      [{ s: '2.22' }, 1],
    ];
    let lastLong = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const pat = generatePattern({
        style: base({ fills, midFills: 1, fillsGrow: true }),
        seed,
        ...opts,
      });
      for (const i of [1, 3, 5]) expect(pat.bars[i].t2.some((v) => v > 0)).toBe(false);
      if (pat.bars[7].t2.some((v) => v > 0)) lastLong++;
    }
    expect(lastLong).toBeGreaterThan(10);
  });

  it('always splits a build in two, the busier figure second', () => {
    const figures: Array<[Figure, number]> = [
      [{ h: '1.1.1.1.1.1.1.1.', s: '....3.......3...', k: '1.......1.......' }, 1],
      [{ h: '1111111111111111', s: '....3..1.1..3.1.', k: '1.1...1.1.1...1.' }, 1],
    ];
    const notes = (b: Bar) => [...b.h, ...b.s, ...b.k].filter((v) => v > 0).length;
    for (let seed = 1; seed <= 30; seed++) {
      const pat = generatePattern({
        style: base({ figures, midFills: 0, build: true }),
        seed,
        ...opts,
        bars: 4,
      });
      // each half starts on a crash, and the second is the busy one
      expect(pat.bars[2].c[0]).toBe(1);
      expect(notes(pat.bars[2])).toBeGreaterThan(notes(pat.bars[0]));
    }
  });

  it('splits an odd phrase short half first, five bars as two and three', () => {
    const figures: Array<[Figure, number]> = [
      [{ h: '1.1.1.1.1.1.1.1.', s: '....3.......3...', k: '1.......1.......' }, 1],
      [{ h: '1111111111111111', s: '....3..1.1..3.1.', k: '1.1...1.1.1...1.' }, 1],
    ];
    const notes = (b: Bar) => [...b.h, ...b.s, ...b.k].filter((v) => v > 0).length;
    for (const bars of [5, 7]) {
      for (let seed = 1; seed <= 20; seed++) {
        const pat = generatePattern({
          style: base({ figures, midFills: 1, build: true }),
          seed,
          ...opts,
          bars,
        });
        expect(pat.bars).toHaveLength(bars);
        const half = Math.floor(bars / 2);
        expect(pat.bars[half].c[0]).toBe(1);
        expect(notes(pat.bars[half])).toBeGreaterThan(notes(pat.bars[0]));
      }
    }
  });
});

describe('a written section plays every note it writes', () => {
  /** Every written section in the catalogue, its repeats played out. */
  const WRITTEN = TEST_STYLE_KEYS.flatMap((key) => {
    const st = STYLES[key].params;
    return songParts(st).flatMap(({ song, section }) => {
      const played = section && playWritten(section);
      if (!song || !section || !played) return [];
      const perc = withSong(st, partKey(song, section)).perc;
      return [{ where: `${key} ${song.key} ${section.letter}`, played, perc }];
    });
  });
  const sounds = (row: string | undefined) => /[1-9]/.test(row ?? '');

  it('leaves no note under a tuplet that would clear it', () => {
    expect(WRITTEN.length).toBeGreaterThan(1000);
    const lost = WRITTEN.flatMap(({ where, played }) =>
      played.tuplets.flatMap((t) =>
        LANES.filter((L) => t.grid || t.notes[L])
          .filter((L) => sounds(played.bars[t.bar][L]?.slice(t.start, t.start + t.span)))
          .map((L) => `${where}, bar ${t.bar + 1}: ${L} at step ${t.start}`)
      )
    );
    expect(lost).toEqual([]);
  });

  it('says which instrument a percussion lane is, or it plays as a tambourine or a shaker', () => {
    const unnamed = WRITTEN.flatMap(({ where, played, perc }) =>
      PERC_LANES.filter(
        (L, i) =>
          !perc?.[i] &&
          (played.bars.some((b) => sounds(b[L])) || played.tuplets.some((t) => sounds(t.notes[L])))
      ).map((L) => `${where}: ${L}`)
    );
    expect(unnamed).toEqual([]);
  });
});
