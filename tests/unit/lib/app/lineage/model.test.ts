/**
 * The drummer model itself — every record in `data/drummer-model/` — held to
 * the standard (D47).
 *
 * This is the test that replaced the model's `tools/validate.py`. It reads the
 * real files, so a record that breaks a rule fails here, in the gates, rather
 * than in a seed run on a deploy:
 *
 * 1. Every file fits its JSON Schema (Ajv, draft 2020-12). The schemas are the
 *    standard the owner brought; the app's Zod schemas only read a slice.
 * 2. Every record is at the current schema version.
 * 3. The rules a schema cannot say (`checkCorpus`) all hold.
 * 4. **Each drummer is both a record and a style.** Every drummer style in the
 *    catalogue has exactly one record naming it, and every record's
 *    `style_key` names a drummer style. Without this the map and the Studio
 *    drift apart one drummer at a time.
 * 5. The graph the records draw has no loose ends.
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';

import { buildLineage } from '@/lib/app/lineage/build';
import { checkCorpus, checkGraph } from '@/lib/app/lineage/check';
import { STYLES } from '@/prisma/seeds/app-beatbreaker/data/styles';
import { DRUMMER_MODEL_DIR, readCorpus, readFolder } from '@/scripts/lineage/read-corpus';

const SCHEMA_DIR = join(DRUMMER_MODEL_DIR, 'schema');

function ajv(): Ajv2020 {
  const a = new Ajv2020({ allErrors: true, strict: false });
  addFormats(a);
  for (const f of readdirSync(SCHEMA_DIR)) {
    const schema: unknown = JSON.parse(readFileSync(join(SCHEMA_DIR, f), 'utf-8'));
    a.addSchema(schema as object);
  }
  return a;
}

const SCHEMA_FOR = {
  drummers: 'https://beatbreaker.app/schema/drummer.schema.json',
  recordings: 'https://beatbreaker.app/schema/recording.schema.json',
  styles: 'https://beatbreaker.app/schema/style.schema.json',
  sources: 'https://beatbreaker.app/schema/sources.schema.json',
} as const;

const corpus = readCorpus(DRUMMER_MODEL_DIR);

describe('the drummer model', () => {
  it.each(Object.entries(SCHEMA_FOR))('every file in %s fits its schema', (folder, id) => {
    const validate = ajv().getSchema(id);
    expect(validate, `schema ${id} loaded`).toBeDefined();
    const failures = readFolder(DRUMMER_MODEL_DIR, folder).flatMap(({ file, json }) =>
      validate!(json)
        ? []
        : (validate!.errors ?? []).map((e) => `${file} ${e.instancePath}: ${e.message}`)
    );
    expect(failures).toEqual([]);
  });

  describe('the candidate status (D74)', () => {
    const validate = () => ajv().getSchema(SCHEMA_FOR.drummers)!;
    const candidate = (extra: Record<string, unknown> = {}) => ({
      meta: { id: 'drummer:c', schema_version: '1.6.0', record_status: 'candidate' },
      identity: { name: 'C' },
      style_profile: { genres: [{ style_id: 'style:funk', weight: 1 }] },
      affiliations: [],
      key_recording_ids: [],
      legacy: {
        contribution: {
          description: 'Took the shuffle onto the hi-hat.',
          evidence: { confidence: 'likely', source_ids: ['src:s'] },
        },
      },
      beatbreaker: { group: 'Funk drummers', build_priority: 1 },
      ...extra,
    });

    it('takes a candidate with no feel profile and no patterns', () => {
      expect(validate()(candidate()), JSON.stringify(validate().errors)).toBe(true);
    });

    it('refuses a candidate with no sourced contribution, no group, or a playable style', () => {
      const { legacy: _, ...unsourced } = candidate();
      expect(validate()(unsourced)).toBe(false);
      expect(
        validate()(
          candidate({
            legacy: {
              contribution: {
                description: 'x',
                evidence: { confidence: 'likely', source_ids: [] },
              },
            },
          })
        )
      ).toBe(false);
      expect(validate()(candidate({ beatbreaker: { build_priority: 1 } }))).toBe(false);
      expect(
        validate()(
          candidate({
            beatbreaker: { group: 'Funk drummers', build_priority: 1, style_key: 'funk' },
          })
        )
      ).toBe(false);
    });

    it('still holds a built drummer to its feel profile and vocabulary', () => {
      const built = { ...candidate(), meta: { ...candidate().meta, record_status: 'draft' } };
      expect(validate()(built)).toBe(false);
    });
  });

  it('holds every record at schema 1.6.0', () => {
    const behind = corpus.drummers
      .filter(({ record }) => record.meta.schema_version !== '1.6.0')
      .map(({ file }) => file);
    expect(behind).toEqual([]);
  });

  /* D56: no drummer is left without a device before a transcription-level
     search. A record names its devices, or the search that found none. */
  it('gives every drummer a sourced device or a recorded search for one', () => {
    const unsearched = corpus.drummers
      .filter(({ record }) => record.meta.record_status !== 'candidate')
      .filter(({ record }) => {
        const c = record.technique_profile?.coordination;
        return (c?.devices ?? []).length === 0 && c?.devices_search === undefined;
      })
      .map(({ file }) => file);
    expect(unsearched).toEqual([]);
  });

  /* Goodman's thesis has the threes as a 3/4 cycle over 4/4: a polymeter,
     named as one, with the dotted-quarter 2:3 under it as the cross-rhythm. */
  it('names Tony Williams for threes over the bar line, with a source', () => {
    const tony = buildLineage(corpus).nodes.find((n) => n.id === 'drummer:tony-williams');
    const threes = tony?.devices.find((d) => /threes over the bar/i.test(d.description));
    expect(threes?.kind).toBe('polymeter');
    expect(threes?.sources.map((s) => s.title)).toContainEqual(expect.stringMatching(/Goodman/));
    expect(tony?.devices).toContainEqual(
      expect.objectContaining({ kind: 'cross-rhythm', ratio: '2:3' })
    );
  });

  it('breaks none of the rules a schema cannot state', () => {
    expect(checkCorpus(corpus)).toEqual([]);
  });

  it('has a record for every drummer style, and a drummer style for every record', () => {
    const drummerStyles = Object.entries(STYLES)
      .filter(([, s]) => s.drummer)
      .map(([key]) => key)
      .sort();
    const named = corpus.drummers.flatMap(({ record }) => record.beatbreaker?.style_key ?? []);

    // sorted, so a style two records claim shows up twice
    expect(named.sort()).toEqual(drummerStyles);
  });

  it('gives every drummer style bands its record or its own description names', () => {
    // the picker prints them under the name: each has to be one the drummer played in
    const records = new Map<string, unknown>();
    for (const { json } of readFolder(DRUMMER_MODEL_DIR, 'drummers')) {
      const key = (json as { beatbreaker?: { style_key?: string } }).beatbreaker?.style_key;
      if (key) records.set(key, json);
    }
    const unbacked: string[] = [];
    for (const [key, style] of Object.entries(STYLES)) {
      if (!style.drummer) continue;
      expect(style.bands?.length, key).toBeGreaterThan(0);
      const record = records.get(key) as { affiliations?: Array<{ name: string }> } | undefined;
      const said = [...(record?.affiliations ?? []).map((a) => a.name), style.hint]
        .join(' | ')
        .toLowerCase();
      for (const band of style.bands ?? [])
        if (!said.includes(band.toLowerCase())) unbacked.push(`${key}: ${band}`);
    }
    expect(unbacked).toEqual([]);
  });

  describe('the songs on the index (15-b, D73, D74)', () => {
    const tracks = corpus.recordings.flatMap(({ record }) =>
      (record.tracks ?? []).map((t) => ({ recording: record.id, ...t }))
    );

    it('has a track for every song a drummer style plays', () => {
      const linked = new Set(
        tracks.flatMap((t) =>
          [t.song_key, ...(t.also_song_keys ?? [])].map((k) => `${t.style_key}/${k}`)
        )
      );
      const missing = Object.entries(STYLES)
        .filter(([, s]) => s.drummer)
        .flatMap(([key, s]) => (s.songs ?? []).map((song) => `${key}/${song.key}`))
        .filter((k) => !linked.has(k));
      expect(missing).toEqual([]);
    });

    it('links a track only to a song that is there, and each song once', () => {
      const dangling: string[] = [];
      const seen = new Map<string, string>();
      for (const t of tracks) {
        if (t.song_key === undefined || t.style_key === undefined) continue;
        const songs = STYLES[t.style_key]?.songs ?? [];
        for (const key of [t.song_key, ...(t.also_song_keys ?? [])]) {
          const k = `${t.style_key}/${key}`;
          if (!songs.some((s) => s.key === key)) dangling.push(`${t.recording}: ${k}`);
          const before = seen.get(k);
          if (before) dangling.push(`${k} on ${before} and ${t.recording}`);
          seen.set(k, t.recording);
        }
      }
      expect(dangling).toEqual([]);
    });
  });

  it('names the drummers the catalogue plays', () => {
    const playable = corpus.drummers
      .filter(({ record }) => record.beatbreaker?.style_key)
      .map(({ record }) => record.meta.id)
      .sort();
    expect(playable).toEqual([
      'drummer:adrienne-davies',
      'drummer:al-jackson-jr',
      'drummer:alan-white-oasis',
      'drummer:alex-van-halen',
      'drummer:andy-newmark',
      'drummer:antonio-sanchez',
      'drummer:ari-hoenig',
      'drummer:art-blakey',
      'drummer:benny-benjamin',
      'drummer:bernard-purdie',
      'drummer:bill-berry',
      'drummer:bill-bruford',
      'drummer:bill-ward',
      'drummer:billy-cobham',
      'drummer:bobby-elliott',
      'drummer:brian-blade',
      'drummer:brian-downey',
      'drummer:buddy-rich',
      'drummer:budgie',
      'drummer:carl-palmer',
      'drummer:carlton-barrett',
      'drummer:chad-smith',
      'drummer:changuito',
      'drummer:charlie-watts',
      'drummer:chris-frantz',
      'drummer:cindy-blackman-santana',
      'drummer:clay-aeschliman',
      'drummer:clem-burke',
      'drummer:clive-bunker',
      'drummer:clive-burr',
      'drummer:clyde-stubblefield',
      'drummer:cozy-powell',
      'drummer:dafnis-prieto',
      'drummer:dale-crover',
      'drummer:danny-carey',
      'drummer:danny-seraphine',
      'drummer:dave-grohl',
      'drummer:dave-lombardo',
      'drummer:dave-rowntree',
      'drummer:david-garibaldi',
      'drummer:david-silveria',
      'drummer:dennis-davis',
      'drummer:dj-fontana',
      'drummer:dj-johnson',
      'drummer:earl-hudson',
      'drummer:earl-palmer',
      'drummer:el-estepario-siberiano',
      'drummer:elvin-jones',
      'drummer:femi-koleoso',
      'drummer:fred-below',
      'drummer:gabe-serbian',
      'drummer:gavin-harrison',
      'drummer:gene-krupa',
      'drummer:george-brown',
      'drummer:ginger-baker',
      'drummer:greg-errico',
      'drummer:hal-blaine',
      'drummer:horacio-hernandez',
      'drummer:ian-paice',
      'drummer:ii-sleep-token',
      'drummer:jabo-starks',
      'drummer:jack-dejohnette',
      'drummer:james-gadson',
      'drummer:jeff-porcaro',
      'drummer:jerry-allison',
      'drummer:jim-gordon',
      'drummer:jimmy-chamberlin',
      'drummer:jimmy-cobb',
      'drummer:jizmak-da-gusha',
      'drummer:joe-morello',
      'drummer:joey-jordison',
      'drummer:john-bonham',
      'drummer:john-densmore',
      'drummer:josh-freese',
      'drummer:jr-robinson',
      'drummer:keith-moon',
      'drummer:kenney-jones',
      'drummer:kenny-clarke',
      'drummer:klek-de-poitrine',
      'drummer:lars-ulrich',
      'drummer:lenny-white',
      'drummer:levon-helm',
      'drummer:liberty-devitto',
      'drummer:manu-katche',
      'drummer:matt-cameron',
      'drummer:matt-helders',
      'drummer:max-roach',
      'drummer:max-weinberg',
      'drummer:michael-shrieve',
      'drummer:mick-fleetwood',
      'drummer:mike-clark',
      'drummer:mike-joyce',
      'drummer:mike-portnoy',
      'drummer:milton-banana',
      'drummer:mitch-mitchell',
      'drummer:nameless-ghoul',
      'drummer:neil-peart',
      'drummer:nick-mason',
      'drummer:nicko-mcbrain',
      'drummer:omar-hakim',
      'drummer:paul-cook',
      'drummer:peter-criss',
      'drummer:peter-erskine',
      'drummer:phil-collins',
      'drummer:phil-rudd',
      'drummer:phil-selway',
      'drummer:philly-joe-jones',
      'drummer:questlove',
      'drummer:reni',
      'drummer:richard-pistol-allen',
      'drummer:richie-hayward',
      'drummer:rick-allen',
      'drummer:rick-buckler',
      'drummer:ringo-starr',
      'drummer:roger-hawkins',
      'drummer:roger-taylor',
      'drummer:roger-taylor-duran-duran',
      'drummer:roy-haynes',
      'drummer:santa-davis',
      'drummer:sean-kinney',
      'drummer:sheila-e',
      'drummer:simon-kirke',
      'drummer:simon-phillips',
      'drummer:sly-dunbar',
      'drummer:sol-amarfio',
      'drummer:stephen-morris',
      'drummer:steve-felton',
      'drummer:steve-gadd',
      'drummer:steve-jordan',
      'drummer:steve-smith',
      'drummer:steven-adler',
      'drummer:stewart-copeland',
      'drummer:taylor-hawkins',
      'drummer:terry-bozzio',
      'drummer:tito-puente',
      'drummer:tomas-haake',
      'drummer:tommy-ramone',
      'drummer:tony-allen',
      'drummer:tony-thompson',
      'drummer:tony-williams',
      'drummer:topper-headon',
      'drummer:travis-barker',
      'drummer:tre-cool',
      'drummer:uriel-jones',
      'drummer:vinnie-colaiuta',
      'drummer:vinnie-paul',
      'drummer:woody-woodmansey',
      'drummer:yussef-dayes',
      'drummer:zigaboo-modeliste',
    ]);
  });

  describe('the graph it draws', () => {
    const graph = buildLineage(corpus);
    const ids = new Set(graph.nodes.map((n) => n.id));

    it('passes the graph checks: unique slugs, ids that fit, no self-loops', () => {
      expect(checkGraph(graph)).toEqual([]);
    });

    it('has a node at both ends of every edge', () => {
      const loose = graph.edges.filter((e) => !ids.has(e.from) || !ids.has(e.to));
      expect(loose).toEqual([]);
    });

    it('has one node per person, and a slug for each', () => {
      const labels = graph.nodes.map(
        (n) => `${n.kind === 'style' ? 'style ' : ''}${n.label.toLowerCase()}`
      );
      const twice = labels.filter((l, i) => labels.indexOf(l) !== i);
      expect(twice).toEqual([]);
      expect(new Set(graph.nodes.map((n) => n.slug)).size).toBe(graph.nodes.length);
    });

    it('marks every modelled drummer as modelled, with the years they were active', () => {
      const modelled = graph.nodes.filter((n) => n.kind === 'drummer' && n.modelled);
      expect(modelled).toHaveLength(corpus.drummers.length);
      const candidates = corpus.drummers.filter(
        ({ record }) => record.meta.record_status === 'candidate'
      );
      expect(modelled.filter((n) => n.candidate)).toHaveLength(candidates.length);
      expect(modelled.filter((n) => n.activeFrom === null).map((n) => n.id)).toEqual([]);
    });
  });
});
