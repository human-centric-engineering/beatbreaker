'use client';

import { Trash2 } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';

import { AddToSession } from '@/components/app/practice/add-to-session';
import { SessionFromShelf } from '@/components/app/practice/session-from-shelf';
import { PATTERNS_TABS, type PatternsTab } from '@/components/app/shell/studio-address';
import { Mark, type MarkFrom } from '@/components/app/studio/panels/mark';
import { PinButton, SHELF_LABEL } from '@/components/app/studio/pin-button';
import { StudioHelp } from '@/components/app/studio/studio-help';
import { useStudio } from '@/components/app/studio/studio-provider';
import {
  isUnsaved,
  trailStyle,
  type UnsavedItem,
} from '@/components/app/studio/use-practice-history';
import { SelectMenu } from '@/components/app/ui/select-menu';
import { apiClient } from '@/lib/api/client';
import { PATTERNS_TAB } from '@/lib/app/breaks/browser-keys';
import { type CatalogueEntry, libraryGroups } from '@/lib/app/breaks/catalogue/types';
import { circleMarkSchema } from '@/lib/app/breaks/circle/mark';
import { FULL_LAYER, layerName } from '@/lib/app/breaks/layers';
import { PRACTICE_LIBRARIES, styleLabel } from '@/lib/app/breaks/library';
import { DEFAULT_METER, METER_KEYS } from '@/lib/app/breaks/meter';
import { useStoredSetting } from '@/lib/app/breaks/use-stored-setting';
import { logger } from '@/lib/logging';
import { type SavedPatternRow, savedPatternListSchema } from '@/lib/validations/breaks';
import { type PinTarget, type Shelf } from '@/lib/validations/pins';

/**
 * The Patterns drawer (task 4.8): everything you can open, in five tabs.
 *
 * _Practising_ and _Later_ are the shelves (D17) and _Recent_ is the history
 * (D18) — all three arrive with the page and stay current in the provider, so
 * showing them asks the server for nothing. _All_ is your saved patterns, read
 * with **one** `GET /api/v1/breaks` when it is shown; a search or a filter
 * asks again, once it settles. _Libraries_ is the catalogue already in the
 * page, filtered here. _Community_ (Phase 6) is the published library, read
 * with one `GET /api/v1/public/patterns` when it is shown.
 *
 * Every row opens in place — the provider's `open`, the same path the history
 * takes — so undo and the Back trail survive, and the row for whatever is on
 * the stage is marked `aria-current`.
 */

const TABS = PATTERNS_TABS;
type Tab = PatternsTab;

/**
 * Open the drawer on this tab next time it mounts — how a link to
 * `?drawer=patterns&tab=…` lands on the tab it names. Written where the panel
 * reads its remembered tab, so the link and your own last choice are one
 * setting, not two that could disagree.
 */
export function rememberPatternsTab(tab: Tab): void {
  try {
    window.localStorage.setItem(PATTERNS_TAB.key, JSON.stringify(tab));
  } catch {
    // storage refused: the drawer opens on its usual tab instead
  }
}

const TAB_LABEL: Record<Tab, string> = {
  practising: 'Practising',
  later: 'Later',
  recent: 'Recent',
  all: 'All',
  libraries: 'Libraries',
  community: 'Community',
};

/** The most _All_ asks for at once — the list endpoint's own ceiling. */
const ALL_LIMIT = 100;
/** How long a search waits for the typing to stop. */
const SEARCH_MS = 250;
/** How many of the history show before "Show all". */
const RECENT_SHOWN = 8;

function sameTarget(a: PinTarget | null, b: PinTarget): boolean {
  if (!a) return false;
  if ('breakId' in a) return 'breakId' in b && a.breakId === b.breakId;
  return 'libraryEntryId' in b && a.libraryEntryId === b.libraryEntryId;
}

/** Tempo, and the meter beside it only when it is not 4/4. */
export function tempo(bpm: number | undefined, meter: string | undefined): string {
  if (bpm === undefined) return '';
  return meter && meter !== DEFAULT_METER ? `${bpm} · ${meter}` : String(bpm);
}

/**
 * One row: open on the left, _Add to a session_ and ★ on the right, and
 * Delete on a saved pattern of yours (5.11). Buttons side by side rather than
 * one inside the other — a menu button inside a button is not valid HTML.
 * Exported for the Rudiments card in Generate, whose rows are the same.
 */
export function Row({
  target,
  title,
  sub,
  right,
  hint,
  level,
  from,
  onOpen,
  mine,
}: {
  target: PinTarget;
  title: string;
  sub: string;
  right: string;
  hint?: string;
  /** The layer it is pinned, saved or was left at — what _Add to a session_ adds it at. */
  level?: number;
  /** What the small circle beside it is drawn from; without it, an empty one. */
  from?: MarkFrom;
  /** Instead of the provider's `open` — the history steps its own way. */
  onOpen?: () => void;
  /** A saved pattern of yours, so it can be deleted. Never a library entry or someone else's. */
  mine?: boolean;
}) {
  const c = useStudio();
  const current = sameTarget(c.stagePin, target);
  return (
    <div className="pinrow">
      <button
        type="button"
        className="item"
        title={hint}
        aria-current={current ? 'true' : undefined}
        onClick={() => {
          if (current) return;
          if (onOpen) onOpen();
          else void c.open(target);
        }}
      >
        <Mark from={from ?? {}} />
        <div className="nm">
          <b>{title}</b>
          <span>{sub}</span>
        </div>
        <span className="bpm">{right}</span>
      </button>
      <AddToSession
        className="item"
        target={target}
        title={title}
        level={level}
        onResult={(message, error) => c.say(message, { error })}
      />
      <PinButton className="item" target={target} label={title} />
      {mine && 'breakId' in target ? (
        <button
          type="button"
          className="item del"
          aria-label={`Delete ${title}`}
          title={`Delete ${title} — Undo is offered for a few seconds`}
          onClick={() => c.deletePattern(target.breakId, title)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** Style label, falling back to the key for a style that has since gone. */
function useStyleLabel() {
  const { styles } = useStudio().catalogue;
  return useCallback((key: string | undefined) => (key ? styleLabel(styles, key) : ''), [styles]);
}

/** The document of a library entry, which came with the page. */
function useEntryMark() {
  const { libraries } = useStudio().catalogue;
  const docs = useMemo(
    () => new Map(libraries.flatMap((l) => l.entries.map((e) => [e.id, e.doc] as const))),
    [libraries]
  );
  return (id: string): MarkFrom => {
    const doc = docs.get(id);
    return doc ? { doc } : {};
  };
}

/**
 * One practice shelf. Exported for the Practice drawer, which shows
 * _Practising_ too — it is where you are when you are drilling something.
 */
export function ShelfList({ shelf, empty }: { shelf: Shelf; empty: React.ReactNode }) {
  const { pins } = useStudio();
  const styleLabel = useStyleLabel();
  const entryMark = useEntryMark();
  const list = pins.shelves[shelf];
  if (!list.length) return <div className="hint">{empty}</div>;
  return (
    <div className="list">
      <SessionFromShelf
        compact
        shelf={SHELF_LABEL[shelf]}
        items={list.map((pin) =>
          pin.target.kind === 'entry'
            ? { target: { libraryEntryId: pin.target.id }, level: FULL_LAYER }
            : { target: { breakId: pin.target.id }, level: pin.target.level ?? FULL_LAYER }
        )}
      />
      {list.map((pin) => {
        const t = pin.target;
        if (t.kind === 'entry') {
          return (
            <Row
              key={pin.id}
              target={{ libraryEntryId: t.id }}
              from={entryMark(t.id)}
              title={t.title}
              sub={t.artist ?? styleLabel(t.styleKey)}
              right={tempo(t.bpm, t.meter)}
            />
          );
        }
        const who = t.mine ? styleLabel(t.style) || 'Your pattern' : 'Shared with you';
        return (
          <Row
            key={pin.id}
            target={{ breakId: t.id }}
            from={t}
            title={t.title}
            level={t.level}
            mine={t.mine}
            sub={t.level === undefined ? who : `${who} · ${layerName(t.level, t.style)}`}
            right={tempo(t.bpm, t.meter)}
          />
        );
      })}
    </div>
  );
}

/**
 * An unsaved roll on the trail (5.13): "Unsaved · 14:02" and the name it was
 * rolled under. Nothing to pin, add or delete — it has no identity until it
 * is saved, and saving it makes it an ordinary row.
 */
function UnsavedRow({ item, onOpen }: { item: UnsavedItem; onOpen: () => void }) {
  const { history } = useStudio();
  const current = history.currentId === item.id;
  return (
    <div className="pinrow">
      <button
        type="button"
        className="item"
        title="Never saved — kept here until the page is closed"
        aria-current={current ? 'true' : undefined}
        onClick={() => {
          if (!current) onOpen();
        }}
      >
        <Mark from={{ doc: item.payload.A }} />
        <div className="nm">
          <b>{item.target.title}</b>
          <span>{item.name}</span>
        </div>
        <span className="bpm">{`${layerName(item.level, trailStyle(item))} · ${item.bpm}`}</span>
      </button>
    </div>
  );
}

function RecentList() {
  const { history } = useStudio();
  const entryMark = useEntryMark();
  const [all, setAll] = useState(false);
  const { items } = history;
  const shown = all ? items : items.slice(0, RECENT_SHOWN);

  if (!items.length) {
    return (
      <div className="hint">
        What you open shows up here, at the layer and tempo you left it — a famous break, or a
        pattern once it is saved, and a roll you left unsaved, until the page closes. <b>Back</b> in
        the header (<b>Alt+←</b>) takes you to the one before.
      </div>
    );
  }
  return (
    <div className="list">
      {shown.map((item) =>
        isUnsaved(item) ? (
          <UnsavedRow key={item.id} item={item} onOpen={() => history.open(item)} />
        ) : (
          <Row
            key={item.id}
            target={
              item.target.kind === 'entry'
                ? { libraryEntryId: item.target.id }
                : { breakId: item.target.id }
            }
            from={item.target.kind === 'entry' ? entryMark(item.target.id) : item.target}
            title={item.target.title}
            sub={
              item.target.kind === 'entry'
                ? item.target.artist
                : item.target.mine
                  ? 'Your pattern'
                  : 'Shared with you'
            }
            right={`${layerName(item.level, trailStyle(item))} · ${item.bpm}`}
            level={item.level}
            mine={item.target.kind === 'break' && item.target.mine}
            // the history opens at the layer and tempo you left it
            onOpen={() => history.open(item)}
          />
        )
      )}
      <div className="btnrow">
        {items.length > RECENT_SHOWN ? (
          <button type="button" className="mini" onClick={() => setAll((v) => !v)}>
            {all ? 'Show fewer' : `Show all ${items.length}`}
          </button>
        ) : null}
        <button type="button" className="mini" onClick={history.clear}>
          Clear history
        </button>
      </div>
    </div>
  );
}

/** Search, style and meter — the same three over your patterns and the libraries. */
interface Filter {
  q: string;
  style: string;
  meter: string;
}

const NO_FILTER: Filter = { q: '', style: '', meter: '' };

function FilterBar({
  filter,
  onChange,
  styles,
  label,
}: {
  filter: Filter;
  onChange: (next: Filter) => void;
  /** The style keys worth offering — the ones that have something under them. */
  styles: string[];
  /** What is being searched, for the search box's name. */
  label: string;
}) {
  const styleLabel = useStyleLabel();
  const options = useMemo(
    () =>
      styles
        .map((key) => ({ key, label: styleLabel(key) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [styles, styleLabel]
  );
  return (
    <div className="filters">
      <input
        type="search"
        aria-label={`Search ${label}`}
        placeholder="Search"
        value={filter.q}
        onChange={(e) => onChange({ ...filter, q: e.target.value })}
      />
      <div className="filters-row">
        <SelectMenu
          aria-label="Style"
          value={filter.style}
          onValueChange={(style) => onChange({ ...filter, style })}
          options={[
            { value: '', label: 'Any style' },
            ...options.map((o) => ({ value: o.key, label: o.label })),
          ]}
        />
        <SelectMenu
          aria-label="Time signature"
          value={filter.meter}
          onValueChange={(meter) => onChange({ ...filter, meter })}
          options={[
            { value: '', label: 'Any meter' },
            ...METER_KEYS.map((m) => ({ value: m, label: m })),
          ]}
        />
      </div>
    </div>
  );
}

/**
 * Your saved patterns. One request when the tab is shown; a search or filter
 * asks again once it has settled, and the server does the searching — so a
 * pattern older than the first hundred is still one search away.
 */
function AllList() {
  const c = useStudio();
  const styleLabel = useStyleLabel();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [rows, setRows] = useState<SavedPatternRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Bumped to read the list again — after a save puts a new pattern on the stage. */
  const [reload, setReload] = useState(0);

  const filtered = filter.q.trim() !== '' || filter.style !== '' || filter.meter !== '';
  const settled = useRef(false);

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const list = savedPatternListSchema.parse(
          await apiClient.get('/api/v1/breaks', {
            params: {
              sort: 'updated',
              limit: ALL_LIMIT,
              q: filter.q.trim() || undefined,
              style: filter.style || undefined,
              meter: filter.meter || undefined,
            },
          })
        );
        if (!live) return;
        setRows(list);
        setFailed(false);
      } catch (error) {
        if (!live) return;
        logger.warn('BeatBreaker: saved patterns could not be listed', { error });
        setFailed(true);
      }
    };
    /* The first read goes at once — the one request per showing. Only a
       change of filter waits for the typing to stop. */
    if (!settled.current) {
      settled.current = true;
      void read();
      return () => {
        live = false;
      };
    }
    const t = setTimeout(() => void read(), SEARCH_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [filter, reload]);

  /* A pattern saved while the drawer is open is not in what was read. Read
     again when the stage holds one of yours that the list has not got. */
  const { id: docId, mine } = c.doc;
  /* A full page may simply not reach it — that is not a reason to read again. */
  const known = !rows || rows.length === ALL_LIMIT || rows.some((r) => r.id === docId);
  useEffect(() => {
    if (docId && mine && !known && !filtered) setReload((n) => n + 1);
  }, [docId, mine, known, filtered]);

  const styles = useMemo(() => Object.keys(c.catalogue.styles), [c.catalogue.styles]);
  const { deleted } = c;
  const shownRows = useMemo(() => rows?.filter((r) => !deleted.has(r.id)) ?? [], [rows, deleted]);

  return (
    <>
      <FilterBar filter={filter} onChange={setFilter} styles={styles} label="your patterns" />
      {failed && !rows ? (
        <div className="hint">
          Your patterns could not be read.{' '}
          <button type="button" className="mini" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : rows === null ? (
        <div className="empty">Reading your patterns…</div>
      ) : shownRows.length ? (
        <div className="list">
          {shownRows.map((r) => (
            <Row
              key={r.id}
              target={{ breakId: r.id }}
              from={r}
              title={r.title}
              sub={`${styleLabel(r.style)} · ${layerName(r.level, r.style)}`}
              level={r.level}
              right={tempo(r.bpm, r.meter)}
              mine
            />
          ))}
          {rows.length === ALL_LIMIT ? (
            <div className="hint">
              The {ALL_LIMIT} most recently changed — search to find older.
            </div>
          ) : null}
        </div>
      ) : filtered ? (
        <div className="empty">Nothing of yours matches.</div>
      ) : (
        <div className="hint">
          Nothing saved to your account yet. <b>Save</b> in the header keeps the pattern on the
          stage — both sections, the tempo, the swing and the layer — and it autosaves from then on.
        </div>
      )}
    </>
  );
}

function matches(entry: CatalogueEntry, filter: Filter): boolean {
  if (filter.style && entry.styleKey !== filter.style) return false;
  if (filter.meter && entry.meter !== filter.meter) return false;
  const q = filter.q.trim().toLowerCase();
  if (!q) return true;
  return entry.title.toLowerCase().includes(q) || entry.artist.toLowerCase().includes(q);
}

/** Every library the catalogue holds, filtered here — the rows are already in the page. */
function LibrariesList() {
  const c = useStudio();
  // the rudiments and the polyrhythms have their own cards, in Generate (Phases 10 and 12)
  const libraries = c.catalogue.libraries.filter((l) => !PRACTICE_LIBRARIES.includes(l.key));
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const styles = useMemo(
    () => [...new Set(libraries.flatMap((l) => l.entries.map((e) => e.styleKey)))],
    [libraries]
  );

  const shown = libraries
    .map((library) => ({
      library,
      groups: libraryGroups({
        ...library,
        entries: library.entries.filter((e) => matches(e, filter)),
      }),
    }))
    .filter((l) => l.groups.length);

  return (
    <>
      <FilterBar filter={filter} onChange={setFilter} styles={styles} label="the libraries" />
      {shown.length ? (
        shown.map(({ library, groups }) => (
          <div className="list" key={library.key}>
            {libraries.length > 1 ? <div className="list-hd">{library.title}</div> : null}
            {/* The group headings sit in the same column as the rows rather
                than wrapping each group in a box of its own: one flex column is
                what puts an even gap between every row. */}
            {groups.map(([group, items]) => (
              <Fragment key={group}>
                <div className="list-hd">{group}</div>
                {items.map((item) => (
                  <Row
                    key={item.id}
                    target={{ libraryEntryId: item.id }}
                    from={item}
                    title={item.title}
                    sub={item.artist}
                    right={tempo(item.bpm, item.meter)}
                    hint={item.note ?? undefined}
                    onOpen={() => {
                      c.loadLibraryEntry(item.id);
                      c.say(item.note ? `${item.title} — ${item.note}` : `${item.title} loaded`);
                    }}
                  />
                ))}
              </Fragment>
            ))}
          </div>
        ))
      ) : (
        <div className="empty">Nothing in the libraries matches.</div>
      )}
      <div className="hint">
        The main groove off each record, a bar or two of it.{' '}
        <StudioHelp title="The libraries">
          The main groove off each record — a bar or two of it, in the meter it was played in. Fills
          and variations are not here. The feel studies at the bottom are written rather than
          transcribed, and say so. The rudiments and the polyrhythms are in Generate.
        </StudioHelp>
      </div>
    </>
  );
}

/** What a community card carries that the tab prints — checked, not cast. */
const communityListSchema = z.array(
  z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    style: z.string(),
    meter: z.string(),
    bpm: z.number(),
    author: z.string().nullable(),
    mark: circleMarkSchema.nullish(),
  })
);
type CommunityRow = z.infer<typeof communityListSchema>[number];

/** How many community patterns the tab asks for — the newest, or the most saved. */
const COMMUNITY_LIMIT = 48;

/**
 * The community library (Phase 6, task 6.12): published patterns, newest or
 * most saved, read with one request when the tab is shown or the order
 * changes. Opening one puts it on the stage in place, as someone else's — Save
 * keeps a copy, credited to it. `/explore` has the full filters.
 */
function CommunityList() {
  const styleLabel = useStyleLabel();
  const [sort, setSort] = useState<'newest' | 'saved'>('newest');
  const [rows, setRows] = useState<CommunityRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    apiClient
      .get('/api/v1/public/patterns', { params: { sort, limit: COMMUNITY_LIMIT } })
      .then((raw) => {
        if (!live) return;
        setRows(communityListSchema.parse(raw));
        setFailed(false);
      })
      .catch((error: unknown) => {
        if (!live) return;
        logger.warn('BeatBreaker: the community library could not be read', { error });
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [sort, reload]);

  return (
    <>
      <div className="btnrow" role="group" aria-label="Order">
        {(['newest', 'saved'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className="mini"
            aria-current={sort === s ? 'true' : undefined}
            onClick={() => setSort(s)}
          >
            {s === 'newest' ? 'Newest' : 'Most saved'}
          </button>
        ))}
      </div>
      {failed && !rows ? (
        <div className="hint">
          The community library could not be read.{' '}
          <button type="button" className="mini" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : rows === null ? (
        <div className="empty">Reading the community library…</div>
      ) : rows.length ? (
        <div className="list">
          {rows.map((r) => (
            <Row
              key={r.id}
              target={{ breakId: r.id }}
              from={r}
              title={r.title}
              sub={`${r.author ? `@${r.author} · ` : ''}${styleLabel(r.style)}`}
              right={tempo(r.bpm, r.meter)}
            />
          ))}
        </div>
      ) : (
        <div className="hint">Nothing published yet. Publish one from Share &amp; export.</div>
      )}
      <div className="hint">
        <a href="/explore" target="_blank" rel="noopener noreferrer">
          Browse and filter the whole library
        </a>
      </div>
    </>
  );
}

export function PatternsPanel() {
  const { pins, history } = useStudio();
  /* The tab you were on, per browser — a convenience, so it is checked on the
     way out of storage and falls back rather than trusting what is there. */
  const [stored, setStored] = useStoredSetting(PATTERNS_TAB);
  /* Chosen when the drawer opens, not on every render: the history can grow
     while you are in it (an unsaved roll joins Recent the moment you open a
     famous break, 5.13), and the tab must not move out from under you. */
  const [fallback] = useState<Tab>(() =>
    pins.shelves.practising.length ? 'practising' : history.items.length ? 'recent' : 'libraries'
  );
  const tab: Tab = stored ?? fallback;

  const count: Partial<Record<Tab, number>> = {
    practising: pins.shelves.practising.length,
    later: pins.shelves.later.length,
  };

  return (
    <>
      <div className="tabs tabs-6" role="tablist" aria-label="Patterns">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`bb-patterns-tab-${t}`}
            aria-selected={tab === t}
            aria-controls="bb-patterns-tabpanel"
            onClick={() => setStored(t)}
          >
            {TAB_LABEL[t]}
            {count[t] ? <span className="tab-n"> {count[t]}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="bb-patterns-tabpanel" aria-labelledby={`bb-patterns-tab-${tab}`}>
        {tab === 'practising' || tab === 'later' ? (
          <ShelfList
            shelf={tab}
            empty={
              <>
                Nothing on {SHELF_LABEL[tab]} yet. The ☆ beside any pattern or famous break — or
                beside the title on the stage — puts it here.
              </>
            }
          />
        ) : tab === 'recent' ? (
          <RecentList />
        ) : tab === 'all' ? (
          <AllList />
        ) : tab === 'community' ? (
          <CommunityList />
        ) : (
          <LibrariesList />
        )}
      </div>
    </>
  );
}
