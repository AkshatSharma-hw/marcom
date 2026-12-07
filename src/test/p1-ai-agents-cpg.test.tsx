/**
 * P1/P2 batch on Meridian: AI context (AIC-002 to AIC-008), the agent catalogue
 * (AGENT-001) and Brand to Demand (LIFE-001). These govern the existing assistant and
 * agent pages (rights, routing, wording); nothing here adds an AI capability or calls a model.
 */

import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CopilotPanel } from '@/components/marcomm/CopilotPanel';
import { routablePeople } from '@/data/enterprise/access';
import { agentsFor } from '@/data/enterprise/agentScope';
import {
  AI_CONTEXT_COLLECTIONS, COMPANY_LEVEL_LABEL, ROLE_NOTE, assistantAccess, canTriageFlags, getAiContextSeed, offersCopy,
  outputReviewerFor, reviewBlocker, type ContextSource, type FlaggedAnswer, type OutputReview,
} from '@/data/enterprise/aiContext';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import AgentsPage from '@/pages/AgentsPage';
import AiContextPage from '@/pages/AiContextPage';
import LifecyclePage from '@/pages/LifecyclePage';
import { useCollection } from '@/store/DataStore';
import { installPageStubs, mountPage, storeRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const seed = getAiContextSeed(PACK);
const liveDb = { ...db, stakeholders: people };
const nameOf = (id: string) => people.find((p) => p.id === id)?.name;

const view = {} as { sources: ContextSource[]; reviews: OutputReview[]; flags: FlaggedAnswer[] };
function Probe() {
  view.sources = useCollection<ContextSource>(AI_CONTEXT_COLLECTIONS.sources, seed.sources).records;
  view.reviews = useCollection<OutputReview>(AI_CONTEXT_COLLECTIONS.reviews, seed.reviews).records;
  view.flags = useCollection<FlaggedAnswer>(AI_CONTEXT_COLLECTIONS.flags, seed.flags).records;
  return null;
}

const rowOf = (list: string, id: string) =>
  screen.getAllByTestId(`aicontext.${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const openAi = (role: string, tab: string) =>
  mountPage(AiContextPage, `/ai-context?tab=${tab}`, role as AppRole, <><CopilotPanel /><Probe /></>);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AIC-002: "Ask to list" takes a reason', () => {
  it('cannot be sent with an empty reason, and carries the reason to data governance', () => {
    expect(activeDemoPackId()).toBe(PACK);
    openAi('AI Ops Lead', 'sources');
    fireEvent.click(within(rowOf('sources', 'personas')).getByRole('button', { name: /Ask to list/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent("Ask to add Persona cards to the assistant's sources");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask to list' }));
    expect(within(dialog).getAllByText('Say why the assistant needs this source.').length).toBeGreaterThan(0);
    expect(view.sources.find((s) => s.id === 'personas')?.status).toBe('Off list');

    fireEvent.change(screen.getByLabelText('Why is it needed?'), { target: { value: 'Masking is confirmed for every role' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ask to list' }));
    expect(view.sources.find((s) => s.id === 'personas')).toMatchObject({ status: 'Awaiting approval', note: 'Masking is confirmed for every role' });
  });
});

describe('AIC-003: the page names the AI Operations Lead as AI product owner', () => {
  it('states the rule on the Sources tab', () => {
    openAi('AI Ops Lead', 'sources');
    expect(ROLE_NOTE).toMatch(/^The AI Operations Lead is the AI product owner and edits the list; data governance decides additions\./);
    expect(screen.getByText(/The AI Operations Lead is the AI product owner and edits the list; data governance decides additions\./)).toBeInTheDocument();
    expect(screen.queryByText(/Platform Admin stands in for the AI product owner/)).toBeNull();
  });
});

describe('AIC-004: the claims output is a real brand and all-brand approvers decide it', () => {
  it('seeds the waiting claim on a Meridian brand, and a company-level claim reads "All brands (company level)"', () => {
    const waiting = seed.reviews.find((r) => r.topics.includes('claims') && r.status === 'Awaiting review') as OutputReview;
    const sparkle = db.brands.find((b) => b.name === 'Sparkle Dish')!;
    expect(waiting.query).toBe('What can we claim for Sparkle Dish?');
    expect(waiting.brandIds).toEqual([sparkle.id]);
    expect(seed.reviews.some((r) => /Enterprise/.test(r.query))).toBe(false);
    openAi('CMO', 'review');
    const company = seed.reviews.find((r) => r.brandIds.length === 0) as OutputReview;
    expect(rowOf('reviews', company.id)).toHaveTextContent(COMPANY_LEVEL_LABEL);
  });

  it('as VP of Digital Marketing the claims output shows Approve and Reject, and approving it works', () => {
    const waiting = seed.reviews.find((r) => r.topics.includes('claims') && r.status === 'Awaiting review') as OutputReview;
    openAi('VP of Digital Marketing', 'review');
    const row = rowOf('reviews', waiting.id);
    expect(row).not.toHaveTextContent('outside your brands');
    expect(within(row).getByRole('button', { name: /Reject/ })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: /Approve/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(view.reviews.find((r) => r.id === waiting.id)?.status).toBe('Approved');
    expect(screen.queryByText('This output is outside your brands.')).toBeNull();
  });
});

describe('AIC-005: every output has a reviewer, and the AI Operations Lead reviews the rest', () => {
  it('assigns claims to Claims Counsel and budget to the VP of the brand function; no row reads "Nobody yet"', () => {
    const claim = seed.reviews.find((r) => r.topics.includes('claims') && r.status === 'Awaiting review') as OutputReview;
    const budget = seed.reviews.find((r) => r.topics.includes('budget')) as OutputReview;
    expect(nameOf(claim.assigneeId ?? '')).toBe('Claims Counsel, Enterprise Legal');
    expect(nameOf(budget.assigneeId ?? '')).toBe('VP of Brand, Meridian');

    openAi('CMO', 'review');
    expect(screen.queryByText('Nobody yet')).toBeNull();
    expect(rowOf('reviews', claim.id)).toHaveTextContent('Waiting on Claims Counsel, Enterprise Legal');
    expect(rowOf('reviews', budget.id)).toHaveTextContent('Waiting on VP of Brand, Meridian');
    expect(screen.getByText(/One with budget needs the CMO or the VP of the brand's function \(VP of Retail, VP of Brand or VP of Digital Marketing\)/)).toBeInTheDocument();
  });

  it('the Platform Admin cannot approve the budget output', () => {
    const budget = seed.reviews.find((r) => r.topics.includes('budget')) as OutputReview;
    expect(reviewBlocker(budget, assistantAccess(liveDb, 'Platform Admin'))).toMatch(/A budget output needs/);
    openAi('Platform Admin', 'review');
    expect(within(rowOf('reviews', budget.id)).queryByRole('button', { name: /Approve/ })).toBeNull();
  });

  it('the AI Operations Lead can review an output with neither claims nor budget, and not the others', () => {
    const general: OutputReview = {
      ...seed.reviews[0], id: 'AOR-090', query: 'What is launching this month?', output: 'Two launches this month.',
      topics: [], sourceIds: ['campaigns'], brandIds: [], fingerprint: 'general-1', status: 'Awaiting review', reviewerId: '', reviewedAt: '', note: '',
    };
    general.assigneeId = outputReviewerFor(general, people);
    expect(nameOf(general.assigneeId)).toBe('AI Operations Lead, Meridian');
    storeRows(AI_CONTEXT_COLLECTIONS.reviews, [...seed.reviews, general]);

    openAi('AI Ops Lead', 'review');
    const row = rowOf('reviews', 'AOR-090');
    fireEvent.click(within(row).getByRole('button', { name: /Approve/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    expect(view.reviews.find((r) => r.id === 'AOR-090')?.status).toBe('Approved');
    const claim = seed.reviews.find((r) => r.topics.includes('claims') && r.status === 'Awaiting review') as OutputReview;
    expect(within(rowOf('reviews', claim.id)).queryByRole('button', { name: /Approve/ })).toBeNull();
  });
});

describe('AIC-006 and AIC-008: confidence flags are worked by the AI Operations Lead', () => {
  it('marking a flag read lowers the unread count by 1 and names the reader and the date', () => {
    openAi('AI Ops Lead', 'flags');
    expect(screen.getByRole('tab', { name: 'Confidence flags (2 unread)' })).toBeInTheDocument();
    const logged = seed.flags.find((f) => f.status === 'Logged') as FlaggedAnswer;
    fireEvent.click(within(rowOf('flags', logged.id)).getByRole('button', { name: /Mark read/ }));
    fireEvent.change(screen.getByLabelText('Note, if you want one'), { target: { value: 'Checked the source' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark read' }));

    expect(screen.getByRole('tab', { name: 'Confidence flags (1 unread)' })).toBeInTheDocument();
    expect(view.flags.find((f) => f.id === logged.id)).toMatchObject({ status: 'Read', ownerNote: 'Checked the source' });
    expect(rowOf('flags', logged.id)).toHaveTextContent('Read by AI Operations Lead, Meridian, Oct 31, 2026');
    /* The seeded read flag names its reader too, and no row says "Read by owner". */
    expect(screen.queryByText('Read by owner')).toBeNull();
  });

  it('gives Mark read to the AI Operations Lead only, not the Platform Admin', () => {
    expect(canTriageFlags('AI Ops Lead')).toBe(true);
    expect(canTriageFlags('Platform Admin')).toBe(false);
    openAi('Platform Admin', 'flags');
    expect(screen.queryByRole('button', { name: /Mark read/ })).toBeNull();
  });

  it('a "No source behind the answer" flag leads to the Sources tab', () => {
    openAi('AI Ops Lead', 'flags');
    const noSource = seed.flags.find((f) => f.reason === 'No source behind the answer') as FlaggedAnswer;
    fireEvent.click(within(rowOf('flags', noSource.id)).getByRole('button', { name: /Ask to list a source/ }));
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('data-state', 'active');
    expect(within(rowOf('sources', 'personas')).getByRole('button', { name: /Ask to list/ })).toBeInTheDocument();
  });
});

describe('AIC-007: a refused answer offers no "Copy into asset"', () => {
  it('with Claim library off, the claim question is refused with no copy button; Explain stays', () => {
    storeRows(AI_CONTEXT_COLLECTIONS.sources, seed.sources.map((s) => (s.id === 'claims' ? { ...s, status: 'Off list' } : s)));
    openAi('Brand Manager', 'sources');
    fireEvent.click(screen.getByRole('button', { name: 'Ask MarCom copilot' }));
    fireEvent.change(screen.getByLabelText('Ask the MarCom copilot a question'), { target: { value: 'What can we claim for Sparkle Dish?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
    const log = within(screen.getByRole('log'));
    expect(log.getByText(/I cannot answer that\. Claim library is not on the assistant's source list/)).toBeInTheDocument();
    expect(log.queryByRole('button', { name: 'Copy into asset' })).toBeNull();
    expect(log.getByText('Explain this answer')).toBeInTheDocument();

    act(() => {
      fireEvent.change(screen.getByLabelText('Ask the MarCom copilot a question'), { target: { value: 'What is launching this month?' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
    });
    expect(log.getAllByRole('button', { name: 'Copy into asset' })).toHaveLength(1);
  });

  it('the rule: no source, no copy', () => {
    expect(offersCopy({ sources: [] })).toBe(false);
    expect(offersCopy({ sources: ['campaigns'] })).toBe(true);
  });
});

describe('AGENT-001: the agency sees content and asset agents only', () => {
  it('as Account Director, Saltmarsh Creative, /agents lists no budget or crisis agent', () => {
    expect(agentsFor('Agency User', db.marcomAgents).map((a) => a.name)).toEqual(['Brand Governance Agent', 'Content Studio Agent']);
    mountPage(AgentsPage, '/agents', 'Agency User');
    expect(screen.queryByText(/Allocates budget across campaigns/)).toBeNull();
    expect(screen.queryByText(/Runs crisis incidents with a war room/)).toBeNull();
    expect(screen.queryByText(/Reconciles spend against budget/)).toBeNull();
    expect(screen.getByText(/Creates locale variants/)).toBeInTheDocument();
    expect(screen.getByText(/Runs brand and compliance review/)).toBeInTheDocument();
  });

  it('every other role still reads the whole catalogue', () => {
    mountPage(AgentsPage, '/agents', 'CMO');
    expect(screen.getByText(/Allocates budget across campaigns/)).toBeInTheDocument();
    expect(screen.getByText(/Runs crisis incidents with a war room/)).toBeInTheDocument();
  });
});

describe('LIFE-001: Brand to Demand speaks to marketers and shows my records', () => {
  it('as Graphic Designer the banner reads "How work is controlled" with the four items', () => {
    mountPage(LifecyclePage, '/lifecycle', 'Graphic Designer' as AppRole);
    expect(screen.getByText('How work is controlled')).toBeInTheDocument();
    for (const item of ['Approvals', 'Brand rules', 'Audit trail', 'Role access']) {
      expect(screen.getAllByText(item).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('Governance spine')).toBeNull();
    expect(screen.queryByText('BPMN workflow')).toBeNull();
    expect(screen.getByRole('button', { name: /^My records: \d+$/ })).toBeInTheDocument();
  });

  it('"My records" narrows the page to the records the person owns or must act on', () => {
    mountPage(LifecyclePage, '/lifecycle', 'Campaign Manager');
    const before = Number(/(\d+) records placed/.exec(document.body.textContent ?? '')?.[1]);
    const button = screen.getByRole('button', { name: /^My records: \d+$/ });
    const mine = Number(/My records: (\d+)/.exec(button.textContent ?? '')?.[1]);
    expect(mine).toBeGreaterThan(0);
    expect(mine).toBeLessThan(before);
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(new RegExp(`${mine} records placed`))).toBeInTheDocument();
    expect(screen.getByText('Only records you own or must act on.')).toBeInTheDocument();
  });
});
