/**
 * The shared UI vocabulary in src/components/platform, and the two headline tiles.
 *
 * Every module composes these, so a fault here is a fault on forty pages at once,
 * and most of what they draw sits behind a toggle the route sweeps never open: a
 * timeline, a sheet, a preview. These tests hold the parts that would fail silently:
 * where a bar lands on the axis, which step a screen reader is told is current,
 * that a filter card with one item out of hundreds still shows a bar, and the
 * markup the E2E suite reads tiles by.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ListCardHeader } from '@/components/automation/detailKit';
import { StatusBadge } from '@/components/marcomm/StatusBadge';
import { statusTone } from '@/components/marcomm/statusTone';
import { ExternalSourcesStrip } from '@/components/marcomm/ExternalData';
import { KpiTile } from '@/components/marcomm/KpiTile';
import { PageHeader } from '@/components/marcomm/PageHeader';
import { CardHeading } from '@/components/platform/CardHeading';
import { cardIconFor } from '@/components/platform/cardIcon';
import { ChartCard } from '@/components/platform/ChartCard';
import { CountChip } from '@/components/platform/CountChip';
import { DesignPreview, DesignThumb } from '@/components/platform/DesignPreview';
import { DESIGN_FORMATS, DESIGN_FORMAT_LABELS } from '@/components/platform/designFormats';
import { GanttChart, type GanttRow } from '@/components/platform/GanttChart';
import { HEADER_TITLE } from '@/components/platform/headerLayout';
import { IconBadge } from '@/components/platform/IconBadge';
import { SectionHeading } from '@/components/platform/SectionHeading';
import { SegmentedToggle } from '@/components/platform/SegmentedToggle';
import { ShortMoney } from '@/components/platform/ShortMoney';
import { StatusFilterCards } from '@/components/platform/StatusFilterCards';
import { filterTone, ganttTone, sectionTone } from '@/components/platform/tones';
import { WorkflowPreview, type WorkflowStep } from '@/components/platform/WorkflowPreview';
import { DataList, type Column } from '@/components/programs/DataList';
import { GovernedKpiTile } from '@/components/scorecard/GovernedKpiTile';
import type { GovernedTileView } from '@/data/enterprise/scorecard';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CHART_DESTRUCTIVE, CHART_PRIMARY, CHART_SERIES, CHART_SUCCESS, CHART_WARNING } from '@/lib/chartPalette';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { DataProvider } from '@/store/DataProvider';

const inRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
const bar = (id: string) => document.querySelector<HTMLElement>(`[data-gantt-bar="${id}"]`);
const milestone = (id: string) => document.querySelector<HTMLElement>(`[data-gantt-milestone="${id}"]`);

/* ------------------------------------------------------------------ */
/* GanttChart                                                          */
/* ------------------------------------------------------------------ */

describe('GanttChart', () => {
  // A ten-day window, so one day is exactly 10% of the axis.
  const WINDOW = { start: '2026-01-01', end: '2026-01-10', today: '2026-01-05', label: 'Test timeline' };
  const row = (bars: GanttRow['bars'], milestones?: GanttRow['milestones']): GanttRow[] => [
    { id: 'r1', label: 'Row one', sub: 'Owner', bars, milestones },
  ];

  it('places a bar by its dates, counting the end day', () => {
    inRouter(<GanttChart {...WINDOW} rows={row([{ id: 'b', start: '2026-01-03', end: '2026-01-04', label: 'Launch' }])} />);
    // Starts two days in; covers the 3rd and the 4th.
    expect(bar('b')?.style.left).toBe('20%');
    expect(bar('b')?.style.width).toBe('20%');
  });

  it('draws a one-day bar one day wide, not zero', () => {
    inRouter(<GanttChart {...WINDOW} rows={row([{ id: 'b', start: '2026-01-06', end: '2026-01-06', label: 'One day' }])} />);
    expect(bar('b')?.style.width).toBe('10%');
  });

  it('leaves out a bar that falls wholly outside the window', () => {
    inRouter(
      <GanttChart
        {...WINDOW}
        rows={row([
          { id: 'before', start: '2025-12-01', end: '2025-12-20', label: 'Before' },
          { id: 'after', start: '2026-02-01', end: '2026-02-05', label: 'After' },
          { id: 'inside', start: '2026-01-02', end: '2026-01-03', label: 'Inside' },
        ])}
      />,
    );
    expect(bar('before')).toBeNull();
    expect(bar('after')).toBeNull();
    expect(bar('inside')).not.toBeNull();
  });

  it('clamps a bar that runs past either edge and squares off the cut end', () => {
    inRouter(
      <GanttChart
        {...WINDOW}
        rows={row([
          { id: 'early', start: '2025-12-20', end: '2026-01-02', label: 'Began earlier' },
          { id: 'late', start: '2026-01-09', end: '2026-02-20', label: 'Runs on' },
        ])}
      />,
    );
    expect(bar('early')?.style.left).toBe('0%');
    expect(bar('early')?.style.width).toBe('20%');
    expect(bar('early')?.className).toContain('rounded-l-none');
    expect(bar('late')?.style.left).toBe('80%');
    expect(bar('late')?.style.width).toBe('20%');
    expect(bar('late')?.className).toContain('rounded-r-none');
  });

  it('centres a milestone on its day', () => {
    inRouter(<GanttChart {...WINDOW} rows={row([], [{ id: 'm', date: '2026-01-03T09:00:00Z', label: 'Send' }])} />);
    // Two and a half days in: the middle of the 3rd.
    expect(milestone('m')?.style.left).toBe('25%');
    expect(milestone('m')).toHaveAttribute('aria-label', 'Milestone: Send · Jan 3');
  });

  it('marks today only when today is inside the window', () => {
    const rows = row([{ id: 'b', start: '2026-01-02', end: '2026-01-03', label: 'Work' }]);
    const { unmount } = inRouter(<GanttChart {...WINDOW} rows={rows} />);
    expect(screen.getByText('Today')).toBeInTheDocument();
    unmount();
    inRouter(<GanttChart {...WINDOW} today="2026-03-01" rows={rows} />);
    expect(screen.queryByText('Today')).toBeNull();
  });

  it('reads a bar out in full: label, dates, detail and what the fill measures', () => {
    inRouter(
      <GanttChart
        {...WINDOW}
        rows={row([
          { id: 'a', start: '2026-01-03', end: '2026-01-04', label: 'Launch', detail: 'In flight', progress: 0.5 },
          { id: 'g', start: '2026-01-05', end: '2026-01-06', label: 'Goal', progress: 0.62, progressLabel: 'of target' },
        ])}
      />,
    );
    expect(bar('a')).toHaveAttribute('aria-label', 'Launch · Jan 3 to Jan 4 · In flight · 50% complete');
    expect(bar('g')).toHaveAttribute('aria-label', 'Goal · Jan 5 to Jan 6 · 62% of target');
  });

  it('makes a bar a link, a button or plain text according to what it is given', () => {
    const onSelect = vi.fn();
    inRouter(
      <GanttChart
        {...WINDOW}
        rows={row([
          { id: 'link', start: '2026-01-01', end: '2026-01-02', label: 'Linked', href: '/campaigns/CMP-001' },
          { id: 'button', start: '2026-01-03', end: '2026-01-04', label: 'Opens', onSelect },
          { id: 'plain', start: '2026-01-05', end: '2026-01-06', label: 'Plain' },
        ])}
      />,
    );
    expect(bar('link')?.tagName).toBe('A');
    expect(bar('link')).toHaveAttribute('href', '/campaigns/CMP-001');
    expect(bar('button')?.tagName).toBe('BUTTON');
    fireEvent.click(bar('button') as HTMLElement);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(bar('plain')?.tagName).toBe('DIV');
  });

  it('lets a milestone open its record', () => {
    const onSelect = vi.fn();
    inRouter(<GanttChart {...WINDOW} rows={row([], [{ id: 'm', date: '2026-01-04', label: 'Post', onSelect }])} />);
    expect(milestone('m')?.tagName).toBe('BUTTON');
    fireEvent.click(milestone('m') as HTMLElement);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('shows what the pointer is on in the read-out, and the window otherwise', () => {
    inRouter(<GanttChart {...WINDOW} rows={row([{ id: 'b', start: '2026-01-03', end: '2026-01-04', label: 'Launch' }])} />);
    const readout = screen.getByTestId('gantt-readout');
    expect(readout).toHaveTextContent('Jan 1 to Jan 10 · 1 row');
    fireEvent.mouseEnter(bar('b') as HTMLElement);
    expect(readout).toHaveTextContent('Launch · Jan 3 to Jan 4');
  });

  it('labels the axis by day, week, month or quarter as the window grows', () => {
    const rows = row([{ id: 'b', start: '2026-01-02', end: '2026-01-03', label: 'Work' }]);
    const axis = (start: string, end: string) => {
      const view = inRouter(<GanttChart label="Axis" start={start} end={end} today="2020-01-01" rows={rows} />);
      const text = view.container.textContent ?? '';
      view.unmount();
      return text;
    };
    expect(axis('2026-01-01', '2026-01-10')).toContain('Thu 1'); // days
    expect(axis('2026-01-01', '2026-03-01')).toContain('Jan 5'); // Mondays
    expect(axis('2026-01-01', '2026-12-31')).toContain('Jan 2026'); // months, the year on the first
    expect(axis('2026-01-01', '2027-12-31')).toContain('Q1 2026'); // quarters
  });

  it('draws groups with their label and summary', () => {
    inRouter(
      <GanttChart
        {...WINDOW}
        groups={[
          { id: 'g1', label: 'Brand one', summary: '2 campaigns', rows: row([{ id: 'b', start: '2026-01-02', end: '2026-01-03', label: 'Work' }]) },
        ]}
      />,
    );
    expect(screen.getByText('Brand one')).toBeInTheDocument();
    expect(screen.getByText('2 campaigns')).toBeInTheDocument();
  });

  it('says so when there is nothing to draw', () => {
    inRouter(<GanttChart {...WINDOW} rows={[]} emptyText="No campaign runs this year." />);
    expect(screen.getByText('No campaign runs this year.')).toBeInTheDocument();
    expect(screen.queryByTestId('gantt-chart')).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* WorkflowPreview                                                     */
/* ------------------------------------------------------------------ */

describe('WorkflowPreview', () => {
  const steps: WorkflowStep[] = [
    { id: '1', label: 'Brief', state: 'done', owner: 'Brand Manager', meta: 'Oct 12' },
    { id: '2', label: 'Legal', state: 'blocked', note: 'Claim needs substantiation' },
    { id: '3', label: 'Regional', state: 'skipped' },
    { id: '4', label: 'Sign-off', state: 'waiting', note: 'Past SLA' },
    { id: '5', label: 'Publish', state: 'upcoming' },
  ];

  it('names every state in words, because colour and icon do not reach a screen reader', () => {
    render(<WorkflowPreview label="Approval route" steps={steps} />);
    const items = within(screen.getByRole('list', { name: 'Approval route' })).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.sr-only')?.textContent)).toEqual([
      ', done', ', blocked', ', skipped', ', waiting on someone', ', not started',
    ]);
  });

  it('marks the step the record is at, whether it is moving or held', () => {
    const at = (state: WorkflowStep['state']) => {
      const view = render(<WorkflowPreview label="Route" steps={[{ id: 'a', label: 'Only', state }]} />);
      const current = view.container.querySelector('li')?.getAttribute('aria-current');
      view.unmount();
      return current;
    };
    expect(at('current')).toBe('step');
    expect(at('waiting')).toBe('step');
    expect(at('done')).toBeNull();
    expect(at('blocked')).toBeNull();
    expect(at('upcoming')).toBeNull();
  });

  it('shows the owner, the meta and the note of a step', () => {
    render(<WorkflowPreview label="Approval route" steps={steps} />);
    expect(screen.getByText(/Brand Manager/)).toHaveTextContent('Brand Manager · Oct 12');
    expect(screen.getByText('Claim needs substantiation')).toHaveClass('text-destructive');
    expect(screen.getByText('Past SLA')).toHaveClass('text-warning');
  });

  it('draws nothing for a record with no route', () => {
    const { container } = render(<WorkflowPreview label="Approval route" steps={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

/* ------------------------------------------------------------------ */
/* DesignPreview                                                       */
/* ------------------------------------------------------------------ */

describe('DesignPreview', () => {
  const copy = { brand: 'Hearth Tea', headline: 'Zero added sugar', body: 'In stores from November.', cta: 'Find a store' };
  const artworkOf = (container: HTMLElement) => container.querySelector('[data-design-artwork]')?.getAttribute('data-design-artwork');

  it.each(DESIGN_FORMATS)('draws the %s frame from the copy it is given', (format) => {
    render(<DesignPreview format={format} seed="CNT-001" {...copy} />);
    const figure = screen.getByTestId('design-preview');
    expect(figure).toHaveAttribute('data-format', format);
    expect(figure).toHaveAccessibleName(`${DESIGN_FORMAT_LABELS[format]} preview: Zero added sugar`);
    expect(within(figure).getAllByText('Zero added sugar').length).toBeGreaterThan(0);
    // A mock-up says it is one.
    expect(within(figure).getByText(`${DESIGN_FORMAT_LABELS[format]} layout mock-up`)).toBeInTheDocument();
  });

  it('gives one record the same artwork everywhere, full size and thumbnail', () => {
    const first = render(<DesignPreview format="social" seed="AST-042" {...copy} />);
    const second = render(<DesignPreview format="email" seed="AST-042" {...copy} />);
    const thumb = render(<DesignThumb format="social" seed="AST-042" />);
    expect(artworkOf(first.container)).toBeDefined();
    expect(artworkOf(second.container)).toBe(artworkOf(first.container));
    expect(artworkOf(thumb.container)).toBe(artworkOf(first.container));
  });

  it('does not give every record the same artwork', () => {
    const seen = new Set(
      Array.from({ length: 40 }, (_, i) => {
        const view = render(<DesignThumb format="social" seed={`AST-${i}`} />);
        const artwork = artworkOf(view.container);
        view.unmount();
        return artwork;
      }),
    );
    expect(seen.size).toBeGreaterThan(3);
  });

  it('carries no lang attribute, which the RTL suite counts', () => {
    const { container } = render(<DesignPreview format="email" seed="CNT-004" {...copy} />);
    expect(container.querySelector('[lang]')).toBeNull();
  });

  it('uses a caption in place of the default line', () => {
    render(<DesignPreview format="web" seed="CNT-001" {...copy} caption="V2 · English (United Kingdom)" />);
    expect(screen.getByText('V2 · English (United Kingdom)')).toBeInTheDocument();
    expect(screen.queryByText('Web page layout mock-up')).toBeNull();
  });

  it('names a thumbnail for a screen reader unless the name is printed beside it', () => {
    const named = render(<DesignThumb format="video" seed="AST-001" label="Launch film" />);
    expect(named.getByText('Launch film, Video thumbnail')).toBeInTheDocument();
    named.unmount();
    const decorative = render(<DesignThumb format="video" seed="AST-001" label="Launch film" decorative />);
    expect(decorative.queryByText('Launch film, Video thumbnail')).toBeNull();
    expect(decorative.getByTestId('design-thumb')).toHaveAttribute('aria-hidden', 'true');
  });
});

/* ------------------------------------------------------------------ */
/* Filters and toggles                                                 */
/* ------------------------------------------------------------------ */

describe('StatusFilterCards', () => {
  const options = [
    { value: 'all', label: 'All open', count: 200 },
    { value: 'track', label: 'On track', count: 199, tone: 'success' as const },
    { value: 'breached', label: 'Breached', count: 1, tone: 'destructive' as const },
    { value: 'risk', label: 'At risk', count: 0, tone: 'warning' as const },
  ];
  const barOf = (name: string) => screen.getByRole('radio', { name: new RegExp(name) }).querySelector<HTMLElement>('.h-full');

  it('is one radio group with the chosen card checked', () => {
    render(<StatusFilterCards label="Filter by delivery" options={options} value="track" onChange={() => {}} />);
    const group = screen.getByRole('radiogroup', { name: 'Filter by delivery' });
    const cards = within(group).getAllByRole('radio');
    expect(cards).toHaveLength(4);
    expect(cards.map((card) => card.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
  });

  it('hands back the value of the card that was chosen', () => {
    const onChange = vi.fn();
    render(<StatusFilterCards label="Filter" options={options} value="all" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: /Breached/ }));
    expect(onChange).toHaveBeenCalledWith('breached');
  });

  it('sizes each bar against the largest count', () => {
    render(
      <StatusFilterCards
        label="Filter"
        options={[{ value: 'a', label: 'Largest', count: 200 }, { value: 'b', label: 'Half', count: 100 }]}
        value="a"
        onChange={() => {}}
      />,
    );
    expect(barOf('Largest')?.style.width).toBe('100%');
    expect(barOf('Half')?.style.width).toBe('50%');
  });

  it('keeps a visible bar on a card with one item beside hundreds, and none on an empty card', () => {
    render(<StatusFilterCards label="Filter" options={options} value="all" onChange={() => {}} />);
    // One of two hundred would round to almost nothing, on the one card that needs attention.
    expect(barOf('Breached')?.style.width).toBe('4%');
    // Zero stays empty, so "none" and "one" never look the same.
    expect(barOf('At risk')?.style.width).toBe('0%');
  });

  it('does not divide by zero when every count is zero', () => {
    render(
      <StatusFilterCards
        label="Filter"
        options={[{ value: 'a', label: 'Open', count: 0 }, { value: 'b', label: 'Closed', count: 0 }]}
        value="a"
        onChange={() => {}}
      />,
    );
    expect(barOf('Open')?.style.width).toBe('0%');
  });
});

describe('SegmentedToggle', () => {
  it('is a radio group that reports the chosen option', () => {
    const onChange = vi.fn();
    render(
      <SegmentedToggle
        label="Layout"
        options={[{ value: 'list', label: 'List' }, { value: 'timeline', label: 'Timeline' }]}
        value="list"
        onChange={onChange}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Layout' });
    expect(within(group).getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: 'Timeline' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(within(group).getByRole('radio', { name: 'Timeline' }));
    expect(onChange).toHaveBeenCalledWith('timeline');
  });
});

/* ------------------------------------------------------------------ */
/* Cards and headings                                                  */
/* ------------------------------------------------------------------ */

describe('ChartCard, SectionHeading and CountChip', () => {
  it('gives a chart its title, its basis, its legend and a footnote', () => {
    const { container } = render(
      <ChartCard
        title="Planned vs committed"
        basis="FY2026, business units in scope"
        legend={[
          { label: 'Planned', colour: 'grey', value: '$4.2M' },
          { label: 'Target', colour: 'black', dashed: true },
        ]}
        footnote="Hover a bar for the exact amount."
      >
        <div data-testid="chart" />
      </ChartCard>,
    );
    expect(screen.getByText('Planned vs committed')).toBeInTheDocument();
    expect(screen.getByText('FY2026, business units in scope')).toBeInTheDocument();
    expect(screen.getByTestId('chart')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Planned$4.2M');
    // A dashed series is drawn as a dashed line in the legend too.
    expect(items[0].querySelector('.border-dashed')).toBeNull();
    expect(items[1].querySelector('.border-dashed')).not.toBeNull();
    expect(container).toHaveTextContent('Hover a bar for the exact amount.');
  });

  it('draws no legend list when a chart has none', () => {
    render(<ChartCard title="Bare"><div /></ChartCard>);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('opens a band with a heading, its total and its control', () => {
    render(<SectionHeading title="Business units" summary="3 in scope" action={<button type="button">Timeline</button>} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Business units' })).toBeInTheDocument();
    expect(screen.getByText('3 in scope')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
  });

  it('prints a count chip as given', () => {
    render(<CountChip>Top 10 of 39</CountChip>);
    expect(screen.getByText('Top 10 of 39')).toBeInTheDocument();
  });

  // jsdom lays nothing out, so this pins the rule the layout rests on: the
  // header wraps, the title block has a floor, and the slot is capped at the
  // card's width. A slot marked shrink-0 is what let a long data-source label
  // run 589px past the edge of its card.
  it.each([
    ['chart card', <ChartCard key="c" title="Share of spend" basis="By channel" action={<span data-testid="slot">From a tool</span>}><div /></ChartCard>],
    ['list card', <ListCardHeader key="l" title="Accepted results" description="One row per week" right={<span data-testid="slot">From a tool</span>} />],
  ])('lets the right-hand slot of a %s header drop under the title', (_name, ui) => {
    render(ui);
    const slot = screen.getByTestId('slot').parentElement as HTMLElement;
    const header = slot.parentElement as HTMLElement;
    expect(header.className).toContain('flex-wrap');
    expect(slot.className).toContain('max-w-full');
    expect(slot.className).not.toContain('shrink-0');
    expect((header.firstElementChild as HTMLElement).className).toContain(HEADER_TITLE);
  });

  it('lets a section heading drop its summary and control under the title', () => {
    render(<SectionHeading title="Response timers" summary="12 MQLs" action={<span data-testid="slot">From a tool</span>} />);
    const slot = screen.getByTestId('slot').parentElement as HTMLElement;
    expect(slot.className).toContain('max-w-full');
    expect((slot.parentElement as HTMLElement).className).toContain('flex-wrap');
  });
});

/* ------------------------------------------------------------------ */
/* Tones                                                               */
/* ------------------------------------------------------------------ */

describe('status tones on timelines, filter cards and headings', () => {
  const STATUSES = ['Planned', 'In Progress', 'Completed', 'Blocked', 'Live', 'Draft', 'Approved', 'At risk', 'Scheduled', 'No such status'];

  it.each(STATUSES)('gives "%s" the colour of its status pill on every surface', (status) => {
    const pill = statusTone(status);
    const expected = pill === 'muted' ? 'neutral' : pill;
    expect(ganttTone(status)).toBe(expected);
    expect(filterTone(status)).toBe(expected);
    expect(sectionTone(status)).toBe(expected);
  });

  it('keeps the information tone for work in motion, rather than falling back to grey', () => {
    expect(statusTone('In Progress')).toBe('info');
    expect(filterTone('In Progress')).toBe('info');
  });

  it('follows an entity override where a word means something else for that entity', () => {
    expect(ganttTone('Active', 'CrisisIncident')).toBe(
      statusTone('Active', 'CrisisIncident') === 'muted' ? 'neutral' : statusTone('Active', 'CrisisIncident'),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Headline tiles                                                      */
/* ------------------------------------------------------------------ */

describe('KpiTile', () => {
  it('keeps the markup the smoke suite reads a tile by', () => {
    render(<KpiTile label="Total planned" value="$4,150,000" />);
    // e2e/smoke.spec.ts: getByText(label).locator('..').locator('.text-3xl')
    const value = screen.getByText('Total planned').parentElement?.querySelector('.text-3xl');
    expect(value).toHaveTextContent('$4,150,000');
  });

  it('colours the value by its tone and leaves a neutral one near-black', () => {
    const { rerender } = render(<KpiTile label="Utilization" value="60%" tone="warning" />);
    expect(screen.getByText('60%')).toHaveClass('text-warning');
    rerender(<KpiTile label="Utilization" value="60%" />);
    expect(screen.getByText('60%')).toHaveClass('text-foreground');
  });

  it('puts the comparison under the value, signed', () => {
    render(<KpiTile label="Reach" value="1.2M" delta={5} sub="vs last week" />);
    expect(screen.getByText('+5%')).toBeInTheDocument();
    expect(screen.getByText('vs last week')).toBeInTheDocument();
    render(<KpiTile label="Churn" value="3%" delta={{ delta: -2, label: '2 points lower' }} />);
    expect(screen.getByText('2 points lower')).toBeInTheDocument();
  });

  it('carries a count and a grid of sub-metrics', () => {
    render(
      <KpiTile
        label="Pipeline"
        value="$71.23M"
        count="6 open"
        metrics={[{ label: 'Turnaround', value: '4 days' }, { label: 'SLA breached', value: 2, tone: 'destructive' }]}
      />,
    );
    expect(screen.getByText('6 open')).toBeInTheDocument();
    expect(screen.getByText('Turnaround')).toBeInTheDocument();
    expect(screen.getByText('4 days')).toBeInTheDocument();
    expect(screen.getByText('SLA breached')).toBeInTheDocument();
  });
});

describe('GovernedKpiTile', () => {
  const view: GovernedTileView = {
    name: 'Open approvals',
    definition: 'Approvals not yet decided.',
    unitLabel: 'per approval',
    valueText: '16',
    targetText: '10',
    status: 'Off track',
    trend: null,
    confidence: 'Modelled',
    periodLabel: 'Now',
    lastRefreshAt: '2026-10-31T23:59:00Z',
    sourceLabel: 'Seeded records',
    stale: false,
  };

  it('draws the value in the colour of its status, at the size a test reads it by', () => {
    render(<GovernedKpiTile {...view} />);
    const value = screen.getByTestId('governed-tile').querySelector('.text-2xl');
    expect(value).toHaveTextContent('16');
    expect(value).toHaveClass('text-destructive');
    expect(value).not.toHaveClass('font-light');
  });

  it('leaves a value near-black when its status carries no judgement', () => {
    render(<GovernedKpiTile {...view} status="No target" targetText={undefined} />);
    expect(screen.getByTestId('governed-tile').querySelector('.text-2xl')).toHaveClass('text-foreground');
  });

  it('still states the unit, the target and where the figure came from', () => {
    render(<GovernedKpiTile {...view} />);
    const tile = screen.getByTestId('governed-tile');
    expect(tile).toHaveTextContent('per approval, target 10');
    expect(tile).toHaveTextContent('No trend');
    // Read as text the tile still says "Period: Now": the colon is there for a
    // screen reader, and each label sits over its value on screen.
    expect(tile).toHaveTextContent('Period: Now');
    expect(tile).toHaveTextContent('Source: Seeded records');
    expect(tile).toHaveTextContent('Modelled');
  });

  it('prints no figure on a masked tile', () => {
    render(<GovernedKpiTile {...view} masked />);
    const tile = screen.getByTestId('governed-tile');
    expect(tile).toHaveTextContent('Restricted');
    expect(tile.querySelector('.text-2xl')).toBeNull();
    expect(tile).not.toHaveTextContent('16');
  });
});

/* ------------------------------------------------------------------ */
/* DataList under filter cards                                         */
/* ------------------------------------------------------------------ */

describe('DataList with filter cards over it', () => {
  interface Row { id: string; name: string; status: string }
  const ALL_ROWS: Row[] = [
    { id: 'a', name: 'Alpha', status: 'Open' },
    { id: 'b', name: 'Beta', status: 'Open' },
    { id: 'c', name: 'Gamma', status: 'Closed' },
  ];
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Name', cell: (r) => r.name },
    { key: 'status', label: 'Status', cell: (r) => r.status },
  ];
  const mount = (rows: Row[], outside?: React.ComponentProps<typeof DataList<Row>>['outside']) =>
    render(
      <MemoryRouter>
        <RoleProvider>
          <ScopeProvider>
            <DataProvider>
              <DataList<Row>
                id="things"
                rows={rows}
                columns={columns}
                text={(r) => r.name}
                statusOf={(r) => r.status}
                empty={<p>Nothing has been added yet.</p>}
                outside={outside}
              />
            </DataProvider>
          </ScopeProvider>
        </RoleProvider>
      </MemoryRouter>,
    );
  const closed = ALL_ROWS.filter((r) => r.status === 'Closed');

  it('counts against the rows before the cards narrowed them', () => {
    mount(closed, { total: ALL_ROWS.length, active: true, onClear: () => {} });
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
  });

  it('counts against its own rows when there are no cards', () => {
    mount(ALL_ROWS);
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
  });

  it('keeps its toolbar and says so when a card matches nothing', () => {
    const onClear = vi.fn();
    mount([], { total: ALL_ROWS.length, active: true, onClear });
    // Not the "nothing here yet" state: there are rows, the card just hides them.
    expect(screen.queryByText('Nothing has been added yet.')).toBeNull();
    expect(screen.getByLabelText('Search things')).toBeInTheDocument();
    expect(screen.getByText('0 of 3')).toBeInTheDocument();
    expect(screen.getByText(/No rows match these filters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('still shows the empty state when there are no rows and no card is narrowing', () => {
    mount([], { total: 0, active: false, onClear: () => {} });
    expect(screen.getByText('Nothing has been added yet.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Search things')).toBeNull();
  });

  it('drops its own status dropdown when the cards are that filter', () => {
    mount(ALL_ROWS, { total: ALL_ROWS.length, active: false, onClear: () => {} });
    expect(screen.queryByLabelText('Filter by statuses')).toBeNull();
  });

  it('keeps the dropdown for cards that split on something other than the status', () => {
    mount(ALL_ROWS, { total: ALL_ROWS.length, active: false, onClear: () => {}, keepStatusFilter: true });
    expect(screen.getByLabelText('Filter by statuses')).toBeInTheDocument();
  });

  it('draws the dropdown as before when there are no cards', () => {
    mount(ALL_ROWS);
    expect(screen.getByLabelText('Filter by statuses')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* The platform look, from the UI design document                      */
/* ------------------------------------------------------------------ */

/**
 * The reference screens keep near-black for actions and selection and draw
 * everything that informs in blue: the main chart series, links, in-progress
 * pills, progress bars. MarCom once drew all of those in near-black too, which
 * no functional test could notice. These pin the shared pieces that carry it.
 */
describe('the platform look', () => {
  it('draws a chart\'s main series in the first series colour, with no repeats in the set', () => {
    expect(CHART_PRIMARY).toBe(CHART_SERIES[0]);
    expect(new Set(CHART_SERIES).size).toBe(CHART_SERIES.length);
    expect(CHART_SERIES).toHaveLength(7);
  });

  it('keeps the status colours out of the series set, so a category never reads as a status', () => {
    for (const status of [CHART_SUCCESS, CHART_WARNING, CHART_DESTRUCTIVE]) {
      expect(CHART_SERIES).not.toContain(status);
    }
  });

  it('draws an in-progress pill in the information blue and leaves an inert one grey', () => {
    render(<><StatusBadge status="In Progress" /><StatusBadge status="Draft" /></>);
    expect(screen.getByText('In Progress')).toHaveClass('text-info');
    expect(screen.getByText('In Progress')).not.toHaveClass('text-primary');
    expect(screen.getByText('Draft')).toHaveClass('text-muted-foreground');
  });

  it('outlines the selected filter card in blue', () => {
    render(
      <StatusFilterCards
        label="Filter by state"
        value="open"
        onChange={() => undefined}
        options={[{ value: 'all', label: 'All', count: 3 }, { value: 'open', label: 'Open', count: 2 }]}
      />,
    );
    expect(screen.getByRole('radio', { name: /Open/ })).toHaveClass('border-info');
    expect(screen.getByRole('radio', { name: /All/ })).not.toHaveClass('border-info');
  });

  it('draws page tabs as underlined text, not as a filled pill', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Views">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b">Flows</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const list = screen.getByRole('tablist');
    expect(list).toHaveClass('border-b');
    expect(list).not.toHaveClass('bg-muted');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveClass('border-b-2');
  });

  it('gives every grid a light grey header row in small text', () => {
    render(
      <Table>
        <TableHeader><TableRow><TableHead>Campaign</TableHead></TableRow></TableHeader>
        <TableBody><TableRow><TableCell>Launch</TableCell></TableRow></TableBody>
      </Table>,
    );
    const head = screen.getByRole('columnheader', { name: 'Campaign' });
    expect(head).toHaveClass('text-xs');
    expect(head.closest('thead')).toHaveClass('bg-muted/50');
  });

  it('shortens a headline amount and keeps the exact figure on hover', () => {
    render(<KpiTile label="Total planned" value={<ShortMoney value={4_150_000} />} />);
    const value = screen.getByText('$4.15M');
    expect(value).toHaveAttribute('title', '$4,150,000');
    expect(value.closest('.text-3xl')).not.toBeNull();
  });

  it('prints a small amount in full, with nothing to hover for', () => {
    render(<ShortMoney value={9_500} />);
    expect(screen.getByText('$9,500')).not.toHaveAttribute('title');
  });
});

/* ------------------------------------------------------------------ */
/* Card anatomy, from the CRM reference screens                        */
/* ------------------------------------------------------------------ */

/**
 * Every CRM card opens the same way: an icon in a tinted circle, the title,
 * one grey line, and controls on the right. MarCom had grown eight different
 * card headers in three title sizes; they all render `CardHeading` now, and
 * these pin the parts a page relies on.
 */
describe('CardHeading', () => {
  const badgeOf = (title: string) =>
    screen.getByRole('heading', { name: title }).closest('.flex.items-start')?.querySelector('span[aria-hidden="true"]');

  it('opens with a mark chosen from the title, in the information blue', () => {
    render(<CardHeading title="Weekly reach trend" description="Impressions each week." />);
    const badge = badgeOf('Weekly reach trend');
    expect(badge?.querySelector('svg')).not.toBeNull();
    expect(badge).toHaveClass('bg-info/10');
    expect(screen.getByText('Impressions each week.')).toHaveClass('text-muted-foreground');
  });

  it('takes the state colour when the card is about a state, and no mark when told so', () => {
    const { rerender } = render(<CardHeading title="Failed deliveries" tone="destructive" />);
    expect(badgeOf('Failed deliveries')).toHaveClass('bg-destructive/10');
    rerender(<CardHeading title="Failed deliveries" icon={null} />);
    expect(badgeOf('Failed deliveries')).toBeFalsy();
  });

  it('keeps a pill on the title line and the controls on the right', () => {
    render(
      <CardHeading
        title="Budget lines"
        beside={<span>Simulated</span>}
        right={<button type="button">Add line</button>}
      />,
    );
    const title = screen.getByRole('heading', { name: 'Budget lines' });
    expect(title.parentElement).toContainElement(screen.getByText('Simulated'));
    const header = title.closest('.justify-between') as HTMLElement;
    expect(header.lastElementChild).toContainElement(screen.getByRole('button', { name: 'Add line' }));
    // The title block gives way and the slot wraps under it, as on every header.
    expect(header.firstElementChild?.className).toContain(HEADER_TITLE);
    expect(header.lastElementChild).toHaveClass('max-w-full');
  });

  it('writes every card title at one size and weight', () => {
    render(<CardHeading title="Approvals" />);
    const title = screen.getByRole('heading', { name: 'Approvals' });
    expect(title.tagName).toBe('H3');
    expect(title).toHaveClass('text-[15px]', 'font-medium');
  });
});

describe('cardIconFor', () => {
  it('gives one subject the same mark wherever it is named', () => {
    expect(cardIconFor('Budget by business unit')).toBe(cardIconFor('Committed spend'));
    expect(cardIconFor('My approvals')).toBe(cardIconFor('Approvals past SLA'));
    expect(cardIconFor('Weekly reach trend')).toBe(cardIconFor('Intent over time'));
  });

  it('tells different subjects apart', () => {
    const marks = ['Channel mix', 'Campaign pipeline', 'My approvals', 'Budget lines', 'Weekly reach trend'].map(cardIconFor);
    expect(new Set(marks).size).toBe(marks.length);
  });

  it('falls back to one list mark for a title that is not plain text or names nothing known', () => {
    expect(cardIconFor(<span>Budget</span>)).toBe(cardIconFor('Zzz'));
  });
});

describe('the CRM summary tile', () => {
  const tile = (
    <KpiTile
      label="Campaigns"
      value="16"
      count="6 live"
      icon={<span data-testid="mark" />}
      metrics={[
        { label: 'Live', value: 6, tone: 'success' },
        { label: 'At risk', value: 5, tone: 'warning', basis: 'of 16' },
      ]}
    />
  );

  it('puts the label and the number on one line and still reads the way the smoke suite reads a tile', () => {
    render(tile);
    const label = screen.getByText('Campaigns');
    // e2e/smoke.spec.ts: getByText(label).locator('..').locator('.text-3xl')
    expect(label.parentElement?.querySelector('.text-3xl')).toHaveTextContent('16');
    expect(label.parentElement).toHaveClass('grid');
    expect(label).toHaveClass('font-medium');
    expect(label).not.toHaveClass('uppercase');
  });

  it('prints each sub-figure with what it is out of', () => {
    render(tile);
    const atRisk = screen.getByText('At risk').parentElement as HTMLElement;
    expect(atRisk).toHaveTextContent('5');
    expect(within(atRisk).getByText('of 16')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('6 live')).toBeInTheDocument();
  });

  it('leaves a tile without sub-figures in the plain headline shape', () => {
    render(<KpiTile label="Total reach" value="1.2M" />);
    const label = screen.getByText('Total reach');
    // Same sentence-case title as the summary and governed tiles, so a row of
    // tiles reads as one family; only the layout under it differs.
    expect(label).not.toHaveClass('uppercase');
    expect(label).toHaveClass('font-medium');
    expect(label.parentElement).not.toHaveClass('grid');
  });
});

describe('IconBadge and section headings', () => {
  it('draws the circle blue unless given a state', () => {
    render(<><IconBadge><span data-testid="a" /></IconBadge><IconBadge tone="warning"><span data-testid="b" /></IconBadge></>);
    expect(screen.getByTestId('a').parentElement).toHaveClass('bg-info/10', 'rounded-full');
    expect(screen.getByTestId('b').parentElement).toHaveClass('bg-warning/10');
  });

  it('gives a section heading a mark even when the page passes none', () => {
    render(<SectionHeading title="Pipeline" summary="16 campaigns" />);
    const heading = screen.getByRole('heading', { name: 'Pipeline' });
    expect(heading.tagName).toBe('H2');
    expect(heading).toHaveClass('text-base');
    expect(heading.previousElementSibling?.querySelector('svg')).not.toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* One page skeleton                                                   */
/* ------------------------------------------------------------------ */

/**
 * Pages used to open on anything from one to four blocks of notes before
 * their first number: role notes, scope chips, the outside-tools strip. The
 * first tile sat between 60px and 507px down, depending on the page. Those
 * blocks are page information now: they stay where each page wrote them and
 * fold away behind one button in the header, closed until asked for.
 */
describe('page information', () => {
  const page = (
    <MemoryRouter>
      <PageHeader title="Budget governance" description="Scope: all brands" />
      <p data-page-info>The CFO approves and models.</p>
    </MemoryRouter>
  );

  it('starts closed and opens from the header, remembering the choice', () => {
    localStorage.removeItem('marcomm-page-info');
    render(page);
    const header = screen.getByRole('heading', { name: 'Budget governance' }).closest('[data-page-header]');
    const toggle = screen.getByRole('button', { name: 'About this page' });
    expect(header).toHaveAttribute('data-info', 'closed');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(header).toHaveAttribute('data-info', 'open');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(localStorage.getItem('marcomm-page-info')).toBe('open');
    localStorage.removeItem('marcomm-page-info');
  });

  it('keeps the notes in the page, after the header, for the fold-away rule to act on', () => {
    render(page);
    const note = screen.getByText('The CFO approves and models.');
    const header = document.querySelector('[data-page-header]') as HTMLElement;
    expect(note).toHaveAttribute('data-page-info');
    expect(header.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(header.parentElement).toBe(note.parentElement);
  });

  it('counts the outside-tools strip as page information wherever a page puts it', () => {
    render(<ExternalSourcesStrip module="X8" />);
    expect(screen.getByTestId('external-sources-strip')).toHaveAttribute('data-page-info');
  });
});

describe('one tile family', () => {
  const view: GovernedTileView = {
    name: 'Open approvals',
    definition: 'Approvals not yet decided.',
    unitLabel: 'per approval',
    valueText: '16',
    targetText: '10',
    status: 'Off track',
    trend: null,
    confidence: 'Modelled',
    periodLabel: 'Now',
    lastRefreshAt: '2026-10-31T23:59:00Z',
    sourceLabel: 'Seeded records',
    stale: false,
  };

  it('gives a headline tile a mark even when the page passes none', () => {
    render(<KpiTile label="Open approvals" value="3" />);
    const badge = screen.getByText('Open approvals').parentElement?.querySelector('span[aria-hidden="true"]');
    expect(badge).toHaveClass('rounded-full', 'bg-info/10');
    expect(badge?.querySelector('svg')).not.toBeNull();
  });

  it('lets a page ask for a tile with no mark', () => {
    render(<KpiTile label="Open approvals" value="3" icon={null} />);
    expect(screen.getByText('Open approvals').parentElement?.querySelector('span.rounded-full')).toBeNull();
  });

  it('draws a governed tile in the summary shape: mark and status, name beside the figure, four sub-figures', () => {
    render(<GovernedKpiTile {...view} />);
    const tile = screen.getByTestId('governed-tile');
    expect(tile.querySelector('span[aria-hidden="true"].rounded-full svg')).not.toBeNull();
    const figure = tile.querySelector('.text-2xl') as HTMLElement;
    // The name and the figure are in one row, which wraps when the tile is narrow.
    expect(figure.parentElement).toHaveClass('flex', 'flex-wrap', 'justify-between');
    expect(within(figure.parentElement as HTMLElement).getByRole('button')).toHaveTextContent(view.name);
    const labels = [...tile.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(labels).toEqual(['Trend: ', 'Confidence: ', 'Period: ', 'Last refresh: ']);
  });

  it('shows only where a masked figure came from, never what stands behind it', () => {
    render(<GovernedKpiTile {...view} masked />);
    const labels = [...screen.getByTestId('governed-tile').querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(labels).toEqual(['Period: ', 'Last refresh: ']);
  });
});
