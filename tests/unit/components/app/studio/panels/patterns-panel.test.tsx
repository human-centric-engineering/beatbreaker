// @vitest-environment happy-dom

/**
 * The Patterns drawer (task 4.8), mounted in the real provider over a stubbed
 * `apiClient`.
 *
 * Done-when: one list request per open, the open pattern highlighted, and a
 * pin that round-trips. Also covered: the shelves and Recent ask the server
 * for nothing; _All_'s search goes to the server; the libraries filter on the
 * page; the Practice drawer shows the Practising shelf.
 *
 * `say()` only sets `Studio.notice`, which the frame shows; a probe reads it.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/client')>();
  return {
    ...actual,
    apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  };
});

import type { InitialPattern } from '@/components/app/breaks/use-break-console';
import { PatternsPanel } from '@/components/app/studio/panels/patterns-panel';
import { Stage } from '@/components/app/studio/stage';
import { PracticePanel } from '@/components/app/studio/panels/practice-panel';
import { StudioProvider, useStudio } from '@/components/app/studio/studio-provider';
import { apiClient } from '@/lib/api/client';
import { deriveB, generatePattern } from '@/lib/app/breaks/generate';
import { breakPayload } from '@/lib/app/breaks/share';
import type { HistoryItem } from '@/lib/validations/history';
import type { PracticeShelvesView } from '@/lib/validations/pins';
import { testCatalogue, testRudiments, testStyle } from '@/tests/helpers/catalogue';
import { pickOption } from '@/tests/helpers/select-menu';

const catalogue = testCatalogue();
const ENTRIES = catalogue.libraries[0].entries;
const ENTRY = ENTRIES[0];
const FUNK = catalogue.styles.funk.params.label;
const MINE = 'cbrk00000000000000000001';
const OTHER = 'cbrk00000000000000000002';

function sections(seed: number) {
  const funk = testStyle('funk');
  const A = generatePattern({ style: funk, meter: '4/4', seed, bars: 2, density: 50, ghosts: 50 });
  return {
    bpm: 90,
    swing: 0,
    level: 3,
    arrangement: ['A', 'B'] as ['A', 'B'],
    A,
    B: deriveB(A, funk.params),
  };
}

const COLD_CARPET: InitialPattern = {
  id: MINE,
  title: 'Cold Carpet',
  payload: breakPayload(sections(8)),
  mine: true,
};

/** What `GET /api/v1/breaks` answers — a list row, never the document. */
const row = (id: string, title: string) => ({
  id,
  title,
  style: 'funk',
  meter: '4/4',
  bpm: 90,
  level: 3,
  shared: false,
  updatedAt: '2026-09-24T10:00:00.000Z',
});

const NONE: PracticeShelvesView = { practising: [], later: [] };

const onPractising = (): PracticeShelvesView => ({
  practising: [
    {
      id: 'cpin00000000000000000001',
      shelf: 'practising',
      position: 0,
      target: {
        kind: 'entry',
        id: ENTRY.id,
        title: ENTRY.title,
        libraryKey: 'famous',
        artist: ENTRY.artist,
        bpm: ENTRY.bpm,
        meter: ENTRY.meter,
      },
    },
  ],
  later: [],
});

function ToastProbe() {
  return <div data-testid="toast">{useStudio().notice?.message}</div>;
}

function mount({
  initial,
  pins,
  history,
  panel = <PatternsPanel />,
  cat = catalogue,
}: {
  initial?: InitialPattern;
  pins?: PracticeShelvesView;
  history?: HistoryItem[];
  panel?: React.ReactNode;
  cat?: typeof catalogue;
}) {
  return render(
    <StudioProvider catalogue={cat} initial={initial} pins={pins} history={history}>
      {panel}
      <ToastProbe />
    </StudioProvider>
  );
}

/** Every `GET /api/v1/breaks` made, with its params. */
const listCalls = () =>
  vi.mocked(apiClient.get).mock.calls.filter(([url]) => url === '/api/v1/breaks');

const panel = () => within(screen.getByRole('tabpanel'));
/** The open buttons of the rows showing — not their ★. */
const rows = () =>
  panel()
    .queryAllByRole('button')
    .filter(
      (b) =>
        b.classList.contains('item') && !b.classList.contains('pin') && !b.classList.contains('del')
    );

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/studio');
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    return setTimeout(() => cb(0), 0) as unknown as number;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.mocked(apiClient.get).mockReset();
  vi.mocked(apiClient.post).mockReset().mockResolvedValue({});
  vi.mocked(apiClient.patch).mockReset().mockResolvedValue({});
  vi.mocked(apiClient.delete).mockReset().mockResolvedValue({});
});

describe('PatternsPanel — tabs', () => {
  it('opens on the Practising shelf when something is on it, and asks the server for nothing', async () => {
    mount({ pins: onPractising() });

    expect(screen.getByRole('tab', { name: /^Practising/ }).getAttribute('aria-selected')).toBe(
      'true'
    );
    // the count sits in the tab
    expect(screen.getByRole('tab', { name: /^Practising/ }).textContent).toBe('Practising 1');
    expect(rows().map((r) => r.textContent)).toEqual([`${ENTRY.title}${ENTRY.artist}${ENTRY.bpm}`]);
    expect(apiClient.get).not.toHaveBeenCalled(); // test-review:accept no_arg_called — shelves came with the page
  });

  it('falls back to the libraries when there is nothing on a shelf or in the history', () => {
    mount({ pins: NONE });
    expect(screen.getByRole('tab', { name: 'Libraries' }).getAttribute('aria-selected')).toBe(
      'true'
    );
  });

  it('remembers the tab in this browser, and ignores a stored value it does not know', async () => {
    const user = userEvent.setup();
    const { unmount } = mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: /^Later/ }));
    unmount();

    mount({ pins: NONE });
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Later/ }).getAttribute('aria-selected')).toBe('true')
    );
    expect(screen.getByText(/Nothing on Later yet/)).toBeTruthy();
  });

  it('shows a tab that is not one of its own as the fallback', () => {
    localStorage.setItem('bb.patternsTab', JSON.stringify('explore'));
    mount({ pins: NONE });
    expect(screen.getByRole('tab', { name: 'Libraries' }).getAttribute('aria-selected')).toBe(
      'true'
    );
  });
});

describe('PatternsPanel — All', () => {
  it('lists your patterns with one request, and marks the one on the stage', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([
      row(MINE, 'Cold Carpet'),
      row(OTHER, 'Warm Floor'),
    ]);
    mount({ initial: COLD_CARPET, pins: NONE });

    await user.click(screen.getByRole('tab', { name: 'All' }));

    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(listCalls()).toEqual([
      [
        '/api/v1/breaks',
        {
          params: { sort: 'updated', limit: 100, q: undefined, style: undefined, meter: undefined },
        },
      ],
    ]);
    const [cold, warm] = rows();
    expect(cold.textContent).toBe(`Cold Carpet${FUNK} · Sixteenths90`);
    expect(cold.getAttribute('aria-current')).toBe('true');
    expect(warm.getAttribute('aria-current')).toBeNull();
  });

  it('opens a row in place — fetched, then on the stage and highlighted', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve(
        url === '/api/v1/breaks'
          ? [row(MINE, 'Cold Carpet'), row(OTHER, 'Warm Floor')]
          : {
              id: OTHER,
              title: 'Warm Floor',
              mine: true,
              doc: breakPayload(sections(21)),
            }
      )
    );
    mount({ initial: COLD_CARPET, pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(rows()).toHaveLength(2));

    await user.click(rows()[1]);

    expect(apiClient.get).toHaveBeenCalledWith(`/api/v1/breaks/${OTHER}`);
    await waitFor(() => expect(rows()[1].getAttribute('aria-current')).toBe('true'));
    expect(rows()[0].getAttribute('aria-current')).toBeNull();
    expect(window.location.pathname).toBe(`/studio/${OTHER}`);
    // still one list request: opening a row does not read the list again
    expect(listCalls()).toHaveLength(1);
  });

  it('brings a row’s description and links with it when it opens in place (task 4.11)', async () => {
    const user = userEvent.setup();
    const track = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve(
        url === '/api/v1/breaks'
          ? [row(MINE, 'Cold Carpet'), row(OTHER, 'Warm Floor')]
          : {
              id: OTHER,
              title: 'Warm Floor',
              mine: true,
              doc: breakPayload(sections(21)),
              description: 'From the record',
              links: [{ kind: 'song', url: track }],
            }
      )
    );
    mount({
      initial: COLD_CARPET,
      pins: NONE,
      panel: (
        <>
          <PatternsPanel />
          <Stage />
        </>
      ),
    });
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.queryByRole('link', { name: /opens in a new tab/ })).toBeNull();

    await user.click(rows()[1]);

    const chip = await screen.findByRole('link', { name: 'Song (opens in a new tab)' });
    expect(chip).toHaveAttribute('href', track);
  });

  it('sends a search to the server once the typing stops, not per keystroke', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([row(MINE, 'Cold Carpet')]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(listCalls()).toHaveLength(1));

    await user.type(screen.getByRole('searchbox', { name: 'Search your patterns' }), 'cold');
    await pickOption(user, screen.getByRole('combobox', { name: 'Time signature' }), '7/8');

    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(listCalls()[1][1]).toEqual({
      params: { sort: 'updated', limit: 100, q: 'cold', style: undefined, meter: '7/8' },
    });
  });

  it('says when nothing of yours matches, and when nothing is saved at all', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'All' }));
    expect(await screen.findByText(/Nothing saved to your account yet/)).toBeTruthy();

    await user.type(screen.getByRole('searchbox', { name: 'Search your patterns' }), 'x');
    expect(await screen.findByText('Nothing of yours matches.')).toBeTruthy();
  });

  it('says the list could not be read, and reads it again on asking', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([row(MINE, 'Cold Carpet')]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'All' }));

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(listCalls()).toHaveLength(2);
  });
});

describe('PatternsPanel — pins', () => {
  it('round-trips a pin: ★ on an All row puts it on Practising, as the server says', async () => {
    const user = userEvent.setup();
    const pinned: PracticeShelvesView = {
      practising: [
        {
          id: 'cpin00000000000000000002',
          shelf: 'practising',
          position: 0,
          target: {
            kind: 'break',
            id: OTHER,
            title: 'Warm Floor',
            mine: true,
            style: 'funk',
            level: 3,
            bpm: 90,
            meter: '4/4',
          },
        },
      ],
      later: [],
    };
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve(url === '/api/v1/pins' ? pinned : [row(OTHER, 'Warm Floor')])
    );
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(rows()).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Pin Warm Floor' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Practising' }));

    expect(apiClient.post).toHaveBeenCalledWith('/api/v1/pins', {
      body: { shelf: 'practising', breakId: OTHER },
    });
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Practising/ }).textContent).toBe('Practising 1')
    );
    expect(screen.getByRole('button', { name: 'Warm Floor — on Practising' })).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: /^Practising/ }));
    expect(rows().map((r) => r.textContent)).toEqual([`Warm Floor${FUNK} · Sixteenths90`]);
  });
});

describe('PatternsPanel — Recent', () => {
  it('lists the history with a ★ on each row, and marks the one on the stage', async () => {
    const user = userEvent.setup();
    mount({
      initial: COLD_CARPET,
      pins: NONE,
      history: [
        {
          id: 'cvis1',
          level: 3,
          bpm: 90,
          target: { kind: 'break', id: MINE, title: 'Cold Carpet', mine: true },
        },
        {
          id: 'cvis2',
          level: 2,
          bpm: 72,
          target: { kind: 'entry', id: ENTRY.id, title: ENTRY.title, artist: ENTRY.artist },
        },
      ],
    });
    await user.click(screen.getByRole('tab', { name: 'Recent' }));

    expect(rows().map((r) => r.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(screen.getByRole('button', { name: `Pin ${ENTRY.title}` })).toBeTruthy();
  });
});

describe('PatternsPanel — Libraries', () => {
  it('filters the famous breaks by search, style and meter, on the page', async () => {
    const user = userEvent.setup();
    mount({ pins: NONE });
    const all = rows().length;
    expect(all).toBe(ENTRIES.length);

    // by artist as well as title
    await user.type(screen.getByRole('searchbox', { name: 'Search the libraries' }), ENTRY.artist);
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().every((r) => r.textContent?.includes(ENTRY.artist))).toBe(true);
    await user.clear(screen.getByRole('searchbox', { name: 'Search the libraries' }));

    await pickOption(user, screen.getByRole('combobox', { name: 'Time signature' }), '12/8');
    const twelve = ENTRIES.filter((e) => e.meter === '12/8');
    expect(twelve.length).toBeGreaterThan(0);
    expect(rows()).toHaveLength(twelve.length);
    expect(rows().every((r) => r.textContent?.endsWith('· 12/8'))).toBe(true);

    await pickOption(user, screen.getByRole('combobox', { name: 'Style' }), ENTRY.styleKey);
    expect(rows()).toHaveLength(
      ENTRIES.filter((e) => e.meter === '12/8' && e.styleKey === ENTRY.styleKey).length
    );
    expect(apiClient.get).not.toHaveBeenCalled(); // test-review:accept no_arg_called — the libraries are in the page
  });

  it('leaves the rudiments to Generate', () => {
    mount({
      pins: NONE,
      cat: { ...catalogue, libraries: [...catalogue.libraries, testRudiments()] },
    });
    expect(rows()).toHaveLength(ENTRIES.length);
    expect(screen.queryByText('Single Paradiddle')).toBeNull();
  });

  it('says when nothing matches', async () => {
    const user = userEvent.setup();
    mount({ pins: NONE });
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the libraries' }),
      'no such break anywhere'
    );
    expect(screen.getByText('Nothing in the libraries matches.')).toBeTruthy();
  });

  it('loads an entry, says so, and marks it', async () => {
    const user = userEvent.setup();
    const noNote = ENTRIES.find((e) => !e.note);
    expect(noNote, 'the seed has entries without a note; this test needs one').toBeTruthy();
    mount({ pins: NONE });

    await user.click(screen.getByRole('button', { name: new RegExp(`^${noNote!.title}`) }));

    /* "Title — undefined" is what the other branch produces if somebody
       simplifies it, and it reaches the reader as a toast. */
    expect(await screen.findByText(`${noNote!.title} loaded`)).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: new RegExp(`^${noNote!.title}`) })
        .getAttribute('aria-current')
    ).toBe('true');
  });
});

describe('PatternsPanel — Community', () => {
  const communityRow = (over: Record<string, unknown> = {}) => ({
    id: OTHER,
    slug: 'cold000001',
    title: 'Cold Carpet',
    style: 'funk',
    meter: '4/4',
    bpm: 90,
    author: 'ghostnotes',
    ...over,
  });

  /** Every `GET /api/v1/public/patterns` made, with its params. */
  const communityCalls = () =>
    vi.mocked(apiClient.get).mock.calls.filter(([url]) => url === '/api/v1/public/patterns');

  it('reads the library with one request when the tab is shown, newest first', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([communityRow()]);
    mount({ pins: NONE });

    await user.click(screen.getByRole('tab', { name: 'Community' }));

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(communityCalls()).toEqual([
      ['/api/v1/public/patterns', { params: { sort: 'newest', limit: 48 } }],
    ]);
    expect(rows()[0].textContent).toBe(`Cold Carpet@ghostnotes · ${FUNK}90`);
  });

  it('shows no @username for a pattern shared by someone with none', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([communityRow({ author: null })]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toBe(`Cold Carpet${FUNK}90`);
  });

  it('re-reads with sort=saved when Most saved is pressed', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([communityRow()]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    await waitFor(() => expect(communityCalls()).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Most saved' }));

    await waitFor(() => expect(communityCalls()).toHaveLength(2));
    expect(communityCalls()[1]).toEqual([
      '/api/v1/public/patterns',
      { params: { sort: 'saved', limit: 48 } },
    ]);
  });

  it('opens a row in place, by breakId — as someone else’s pattern', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve(
        url === '/api/v1/public/patterns'
          ? [communityRow()]
          : { id: OTHER, title: 'Cold Carpet', mine: false, doc: breakPayload(sections(9)) }
      )
    );
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    await waitFor(() => expect(rows()).toHaveLength(1));

    await user.click(rows()[0]);

    expect(apiClient.get).toHaveBeenCalledWith(`/api/v1/breaks/${OTHER}`);
    await waitFor(() => expect(rows()[0].getAttribute('aria-current')).toBe('true'));
  });

  it('says nothing has been published yet, when the library is empty', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    expect(await screen.findByText(/Nothing published yet/)).toBeTruthy();
  });

  it('says the library could not be read, and reads it again on asking', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([communityRow()]);
    mount({ pins: NONE });
    await user.click(screen.getByRole('tab', { name: 'Community' }));

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(communityCalls()).toHaveLength(2);
  });
});

describe('PracticePanel — Practising', () => {
  it('shows the Practising shelf above the rig, and opens from it', async () => {
    const user = userEvent.setup();
    mount({ pins: onPractising(), panel: <PracticePanel /> });

    const card = within(
      screen.getByRole('heading', { name: 'Practising' }).closest('.card') as HTMLElement
    );
    // the row's own button — not its ★ ("Funky Drummer — on Practising"), its
    // Add to a session, nor the shelf's Make a session above the rows
    const opener = () =>
      card
        .getAllByRole('button')
        .find((b) => b.classList.contains('item') && !b.classList.contains('pin')) as HTMLElement;
    await user.click(opener());

    await waitFor(() => expect(opener().getAttribute('aria-current')).toBe('true'));
  });

  it('offers a session made from the shelf, and Add to a session on each row (7D.6)', () => {
    mount({ pins: onPractising(), panel: <PracticePanel /> });
    const card = within(
      screen.getByRole('heading', { name: 'Practising' }).closest('.card') as HTMLElement
    );
    expect(card.getByRole('button', { name: 'Make a session from this shelf' })).toBeTruthy();
    expect(
      card.getByRole('button', { name: 'Add Funky Drummer to a practice session' })
    ).toBeTruthy();
  });

  it("adds a row to a session at the layer it is pinned at, as the shelf's session does", async () => {
    const BREAK = 'cbrk00000000000000000077';
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([]);
    vi.mocked(apiClient.post).mockResolvedValue({});
    mount({
      pins: {
        practising: [
          {
            id: 'cpin00000000000000000002',
            shelf: 'practising',
            position: 0,
            target: { kind: 'break', id: BREAK, title: 'Cold Carpet', mine: true, level: 2 },
          },
        ],
        later: [],
      },
      panel: <PracticePanel />,
    });

    await user.click(screen.getByRole('button', { name: 'Add Cold Carpet to a practice session' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'New session with this pattern' })
    );

    await waitFor(() =>
      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/practice-sessions', {
        body: expect.objectContaining({ items: [{ breakId: BREAK, level: 2 }] }),
      })
    );
  });

  it('leaves it out when nothing is on it', () => {
    mount({ pins: NONE, panel: <PracticePanel /> });
    expect(screen.queryByRole('heading', { name: 'Practising' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Click and tempo' })).toBeTruthy();
  });
});

describe('the small circle beside each row (17-e)', () => {
  const shapes = () => rows().map((r) => r.querySelectorAll('.mark polygon').length);

  it('draws a library’s from the page and a saved pattern’s from the list, asking for neither', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.get).mockResolvedValue([
      {
        ...row(MINE, 'Cold Carpet'),
        mark: [
          { ink: 'k', at: [0, 500, 625] },
          { ink: 's', at: [250, 750] },
        ],
      },
      // a document that did not read, and a list from before there were marks
      { ...row(OTHER, 'Late Train'), mark: null },
      row('cbrk00000000000000000003', 'Old Row'),
    ]);
    mount({ pins: onPractising() });
    // a pinned famous break: its notes came with the page
    expect(shapes()[0]).toBeGreaterThan(0);
    expect(apiClient.get).not.toHaveBeenCalled(); // test-review:accept no_arg_called — nothing is fetched to draw a row

    await user.click(screen.getByRole('tab', { name: 'All' }));
    await screen.findByText('Cold Carpet');
    expect(shapes()).toEqual([2, 0, 0]);
    // one read for the list, none a row
    expect(vi.mocked(apiClient.get).mock.calls.map(([url]) => url)).toEqual(['/api/v1/breaks']);
    // an empty circle keeps the names in line, and none is read out
    expect(document.querySelectorAll('.mark-rim')).toHaveLength(3);
    expect(rows()[0]).toHaveAccessibleName(/^Cold Carpet/);
  });
});
