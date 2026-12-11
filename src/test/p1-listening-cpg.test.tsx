/**
 * P1/P2 wave, social listening on Meridian: LIST-001, LIST-002, LIST-003, LIST-005, LIST-006.
 * Each block proves the entry's Check as the people it names.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import { getListeningSeed, type Escalation } from '@/data/enterprise/listening';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ListeningPage from '@/pages/ListeningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const seed = getListeningSeed(PACK);
const people = routablePeople(PACK);
const named = (name: string) => people.find((p) => p.name === name)!;
const MANAGER = named('Social Media Manager, Meridian');
const SPECIALIST = named('Social Media Specialist, Meridian');
const PR_BRAZIL = named('PR Lead, Brazil');
const CORP_COMMS = named('Corporate Communications Lead, Meridian');
const ANALYST = named('Market Research Analyst, Consumer Insights');
const LABEL = 'Label claim complaints about Hearth Tea from club shoppers';

const as = (person: { id: string; role: string }, path: string) => {
  cleanup();
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(ListeningPage, path, person.role as AppRole, <NotificationPopover />);
};
const bellSays = async (message: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  return screen.findByText(message);
};
const notices = () => storedRows<Notification>('notifications');

beforeEach(() => installPageStubs());
afterEach(() => cleanup());

describe('LIST-001: the Social Media Manager manages listening', () => {
  beforeEach(() => localStorage.clear());

  it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

  it('shows New query on Queries and New rule and Send test alert on Alerts', () => {
    as(MANAGER, '/listening?tab=queries');
    expect(screen.getAllByRole('button', { name: /New query/ }).length).toBeGreaterThan(0);
    as(MANAGER, '/listening?tab=alerts');
    expect(screen.getAllByRole('button', { name: /New rule/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Send test alert/ }).length).toBeGreaterThan(0);
  });
});

describe('LIST-002: no spec or software wording in listening', () => {
  beforeEach(() => localStorage.clear());

  it('says where summaries go, and no post talks of pilots or lock-in', () => {
    for (const post of seed.posts) expect(post.text, post.id).not.toMatch(/pilots into production|lock-in|club ran out of gifts/);
    as(MANAGER, '/listening?tab=summary');
    expect(screen.getByText(/^Summaries published to Market intelligence, newest first\./)).toBeInTheDocument();
    expect(screen.queryByText(/M3\.1 source log/)).toBeNull();
  });
});

describe('LIST-003: the crisis watcher sees the brand in crisis', () => {
  beforeEach(() => localStorage.clear());

  it('lists the Hearth Tea escalations and the Hearth Tea watch rule for the Specialist', () => {
    as(SPECIALIST, '/listening?tab=escalations');
    const titles = screen.getAllByTestId('escalation-card').map((c) => within(c).getByRole('heading').textContent ?? c.textContent);
    expect(titles.some((t) => /Hearth Tea/.test(t ?? ''))).toBe(true);
    as(SPECIALIST, '/listening?tab=alerts');
    expect(screen.getByText("Hearth Tea 'zero added sugar' mentions: negative share")).toBeInTheDocument();
    expect(seed.alertRules.find((r) => r.name === "Hearth Tea 'zero added sugar' mentions: negative share")?.thresholdPct).toBe(40);
  });
});

describe('LIST-005: a response is recorded with what was said, and the owner is told', () => {
  beforeAll(() => localStorage.clear());

  it('asks the PR Lead, Brazil for the response text, then records who said what', async () => {
    const escalation = seed.escalations.find((e) => e.title === LABEL)!;
    expect(escalation.ownerStakeholderId).toBe(CORP_COMMS.id);
    as(PR_BRAZIL, `/listening?tab=escalations&escalation=${escalation.id}`);
    const card = screen.getAllByTestId('escalation-card').find((c) => c.getAttribute('data-row-id') === escalation.id)!;
    fireEvent.click(within(card).getByRole('button', { name: 'Record response' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(`Record the response to ${LABEL}`)).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Channel' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Link to the statement (optional)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record response' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write the response before recording it.');
    const said = 'We are checking the Hearth Tea label wording with the plant and will post the test results this week.';
    fireEvent.change(within(dialog).getByLabelText('Response text (required)'), { target: { value: said } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record response' }));
    await waitFor(() => expect(storedRows<Escalation>('listening.escalations').find((e) => e.id === escalation.id)?.response)
      .toMatchObject({ text: said, channel: 'Reply on post', byStakeholderId: PR_BRAZIL.id }));
    expect(notices().find((n) => n.recipientStakeholderId === CORP_COMMS.id && n.id.startsWith('NTF-LER-'))?.message)
      .toBe(`PR Lead, Brazil recorded a response on '${LABEL}'.`);

    as(CORP_COMMS, `/listening?tab=escalations&escalation=${escalation.id}`);
    await bellSays(`PR Lead, Brazil recorded a response on '${LABEL}'.`);
    const answered = screen.getAllByTestId('escalation-answered')[0].textContent ?? '';
    expect(answered).toMatch(/^Answered by PR Lead, Brazil, [A-Z][a-z]{2} \d{1,2}, \d{4}: We are checking the Hearth Tea label/);
    expect(answered.endsWith('…')).toBe(true);
  });
});

describe('LIST-006: the weekly summary goes through the Social Media Manager', () => {
  beforeAll(() => localStorage.clear());

  it('sends the Specialist\'s summary to the manager, whose publish tells the Market Research Analyst', async () => {
    as(SPECIALIST, '/listening?tab=summary');
    expect(screen.queryByRole('button', { name: 'Publish to market intelligence' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send to the Social Media Manager for publishing' }));
    await waitFor(() => expect(notices().some((n) => n.recipientStakeholderId === MANAGER.id && n.id.startsWith('NTF-LSM-SND-'))).toBe(true));
    expect(storedRows('listening.publishedSummaries').length).toBe(0);

    as(MANAGER, '/listening?tab=summary');
    await bellSays('Listening summary for the week ending Oct 31, 2026 from Social Media Specialist, Meridian is waiting for you to publish.');
    cleanup();
    as(MANAGER, '/listening?tab=summary');
    fireEvent.click(screen.getByRole('button', { name: 'Publish to market intelligence' }));
    await waitFor(() => expect(notices().some((n) => n.recipientStakeholderId === ANALYST.id)).toBe(true));
    expect(notices().find((n) => n.recipientStakeholderId === ANALYST.id)?.message)
            /* Report R19 (merged): the publishing Social Media Manager also holds Glow Pure. */
      .toBe('Listening summary for the week ending Oct 31, 2026 is on Market intelligence (Sparkle Dish, Glow Pure, Silk Hair).');

    as(ANALYST, '/listening?tab=summary');
    /* The analyst holds Silk Hair and, since report R19 (merged), Glow Pure, so the bell reads
       Sparkle Dish as the brand outside its scope by the XC-019 rule. */
    await bellSays('Listening summary for the week ending Oct 31, 2026 is on Market intelligence (Glow Pure, Silk Hair (+1 brand outside your scope)).');
  });
});
