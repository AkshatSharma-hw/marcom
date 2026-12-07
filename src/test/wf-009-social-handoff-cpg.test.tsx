/**
 * WF-009 on Meridian: the social post hand-off, walked as the people of the chain.
 *
 *   1. The Social Media Specialist sends a post from its assigned account; the Social Media
 *      Manager's bell and Approvals ("From your team") list it.
 *   2. The manager requests changes in Approvals; the author's bell carries the note.
 *   3. The author sends it again; the manager approves and schedules it on the post panel;
 *      the status reads "Approved, scheduled for Nov 5, 09:30 UTC" and the author is told.
 *   4. The manager replies in the inbox on an account it is assigned.
 *   5. Escalations go to the PR Lead of the item's market, else the Corporate Communications
 *      Lead: a Brazil comment reaches the PR Lead, Brazil; an India comment the Corporate
 *      Communications Lead. Each owner is told, and the escalator's item links the record.
 *   6. Corporate communications answers; the escalator is told.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import { ESCALATION_QUEUE, SOCIAL_COLLECTIONS, getSocialSeed, inboxEscalationOwnerFor, type InboxItem, type SocialPost } from '@/data/enterprise/social';
import type { Escalation } from '@/data/enterprise/listening';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import ListeningPage from '@/pages/ListeningPage';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 120_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getSocialSeed(PACK);
const people = routablePeople(PACK);
const named = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on ${PACK}`);
  return found;
};
const SPECIALIST = named('Social Media Specialist, Meridian');
const MANAGER = named('Social Media Manager, Meridian');
const CORP_COMMS = named('Corporate Communications Lead, Meridian');
const PR_BRAZIL = named('PR Lead, Brazil');

const account = (handle: string) => seed.accounts.find((a) => a.handle === handle)!;
const inboxItem = (handle: string) => seed.inbox.find((i) => i.handle === handle) as InboxItem;
const regionOf = (name: string) => db.regions.find((r) => r.name === name)!.id;

const COPY = 'Refill pouch now in UK stores: the same Sparkle Dish shine in a lighter pack.';
const REWORKED = 'Refill pouch now in UK stores: the same Sparkle Dish shine in a lighter pack, at £2.49.';
const NOTE = 'Please add the refill price.';
const BRAZIL_COMMENT = inboxItem('@sunny_harbour32');
const INDIA_COMMENT = inboxItem('@tidy_otter34');

const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
const as = (person: { id: string; role: string }, page: Parameters<typeof mountPage>[0], path: string) => {
  cleanup();
  signIn(person.id);
  return mountPage(page, path, person.role as AppRole, <NotificationPopover />);
};
const click = (name: string | RegExp, scope: HTMLElement = document.body) => fireEvent.click(within(scope).getByRole('button', { name }));
const pick = (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option').find((o) => (typeof option === 'string' ? o.textContent === option : option.test(o.textContent ?? '')))!);
};
const bellSays = async (message: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
  return screen.findByText(message);
};
const notices = () => storedRows<Notification>('notifications');
const thePost = () => storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.copy.startsWith('Refill pouch now in UK stores')) as SocialPost;
const escalationOn = (item: InboxItem) => {
  const escalationId = storedRows<InboxItem>(SOCIAL_COLLECTIONS.inbox).find((i) => i.id === item.id)?.escalationId;
  return storedRows<Escalation>(ESCALATION_QUEUE.escalations).find((e) => e.id === escalationId) as Escalation;
};
const openPostAs = (person: { id: string; role: string }) => {
  as(person, SocialPage, '/social');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
  const row = screen.getAllByTestId('social-posts-row').find((r) => r.getAttribute('data-row-id') === thePost().id) as HTMLElement;
  fireEvent.click(within(row).getByRole('button'));
  return screen.getByRole('dialog');
};
const openInboxItemAs = (person: { id: string; role: string }, item: InboxItem) => {
  as(person, SocialPage, '/social?tab=inbox');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'All items' }));
  fireEvent.click(screen.getAllByRole('button', { name: `Open ${item.handle}` })[0]);
  return screen.getByRole('dialog');
};

describe('WF-009: the social post hand-off on Meridian', () => {
  beforeAll(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => cleanup());

  it('runs on Meridian with the people and records the entry names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(BRAZIL_COMMENT).toMatchObject({ brandId: account('@silkhair').brandId, kind: 'comment', regionId: regionOf('Brazil') });
    expect(INDIA_COMMENT).toMatchObject({ brandId: account('@silkhair').brandId, kind: 'comment', regionId: regionOf('India') });
    /* The rule, before the pages: the market's PR Lead, else the Corporate Communications Lead. */
    expect(inboxEscalationOwnerFor(people, BRAZIL_COMMENT.brandId, BRAZIL_COMMENT.regionId, db.regions)).toBe(PR_BRAZIL.id);
    expect(inboxEscalationOwnerFor(people, INDIA_COMMENT.brandId, INDIA_COMMENT.regionId, db.regions)).toBe(CORP_COMMS.id);
    /* A PR Manager is not the PR Lead, so the United States goes to corporate communications too. */
    expect(inboxEscalationOwnerFor(people, INDIA_COMMENT.brandId, regionOf('United States'), db.regions)).toBe(CORP_COMMS.id);
  });

  it('step 1: the specialist sends a post, and the manager\'s bell and Approvals list it', async () => {
    as(SPECIALIST, SocialPage, '/social?tab=composer');
    pick('Account', /, @sparkledish_business$/);
    pick('Market', 'United Kingdom');
    fireEvent.change(screen.getByLabelText('Post copy'), { target: { value: COPY } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-05' } });
    fireEvent.change(screen.getByLabelText('Time, UTC'), { target: { value: '09:30' } });
    click('Send for approval');
    await waitFor(() => expect(thePost()).toBeDefined());
    expect(thePost()).toMatchObject({
      accountId: account('@sparkledish_business').id,
      scheduledAt: '2026-11-05T09:30:00Z',
      leadReview: { state: 'Waiting', submittedBy: SPECIALIST.id, leadStakeholderId: MANAGER.id },
    });

    as(MANAGER, ApprovalsInbox, '/approvals');
    const row = screen.getAllByTestId('lead-queue-row').find((r) => r.getAttribute('data-row-id') === thePost().id) as HTMLElement;
    expect(within(row).getByText(COPY)).toBeInTheDocument();
    expect(within(row).getByText(/^Social post from Social Media Specialist, Meridian/)).toBeInTheDocument();
    const item = await bellSays(
      "Social post from Social Media Specialist, Meridian is waiting on your approval: 'Refill pouch now in UK stores…' for Nov 5, 09:30 UTC.",
    );
    /* It opens Approvals. */
    expect(item.closest('button')).not.toHaveAttribute('title');
  });

  it('step 2: the manager requests changes in Approvals, and the author\'s bell has the note', async () => {
    as(MANAGER, ApprovalsInbox, '/approvals');
    click(`Request changes ${thePost().id}`);
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText('Reason (required)'), { target: { value: NOTE } });
    click('Request changes', confirm);
    await waitFor(() => expect(thePost().leadReview).toMatchObject({ state: 'Changes requested', decidedBy: MANAGER.id, note: NOTE }));

    as(SPECIALIST, SocialPage, '/social');
    await bellSays(`Your post needs changes from Social Media Manager, Meridian: ${NOTE}`);
  });

  it('step 3: the author sends it again; the manager approves and schedules it, and the author is told', async () => {
    as(SPECIALIST, SocialPage, `/social?tab=composer&post=${thePost().id}`);
    fireEvent.change(screen.getByLabelText('Post copy'), { target: { value: REWORKED } });
    click('Send for approval');
    await waitFor(() => expect(thePost()).toMatchObject({ copy: REWORKED, leadReview: { state: 'Waiting' } }));
    /* A second submission is a second bell item, not an overwrite of the first. */
    expect(notices().filter((n) => n.recipientStakeholderId === MANAGER.id && n.message.startsWith('Social post from'))).toHaveLength(2);

    /* The VP of Digital Marketing does not decide a post routed to the manager. */
    const vp = people.find((p) => p.role === 'VP of Digital Marketing')!;
    let panel = openPostAs(vp);
    expect(within(panel).queryByRole('button', { name: 'Approve post' })).toBeNull();

    panel = openPostAs(MANAGER);
    expect(within(panel).getByRole('button', { name: 'Request changes' })).toBeInTheDocument();
    click('Approve post', panel);
    await waitFor(() => expect(thePost().leadReview?.state).toBe('Approved'));

    panel = openPostAs(MANAGER);
    expect(within(panel).getByText('Approved')).toBeInTheDocument();
    click('Publish post', panel);
    await waitFor(() => expect(thePost().status).toBe('Scheduled'));

    panel = openPostAs(MANAGER);
    expect(within(panel).getByText('Approved, scheduled for Nov 5, 09:30 UTC')).toBeInTheDocument();
    cleanup();

    as(SPECIALIST, SocialPage, '/social');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
    const row = screen.getAllByTestId('social-posts-row').find((r) => r.getAttribute('data-row-id') === thePost().id) as HTMLElement;
    expect(within(row).getByText('Approved, scheduled for Nov 5, 09:30 UTC')).toBeInTheDocument();
    await bellSays('Your post was approved by Social Media Manager, Meridian.');
    expect(screen.getByText('Your post is scheduled for Nov 5, 09:30 UTC.')).toBeInTheDocument();
  });

  it('step 4: the manager replies in the inbox on an account it is assigned', async () => {
    const dialog = openInboxItemAs(MANAGER, INDIA_COMMENT);
    expect(within(dialog).queryByText('The Brand Manager or PR Manager on this brand replies here.')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Reply'), { target: { value: 'Thanks for the question. Our care team will message you today.' } });
    click('Send reply', dialog);
    await waitFor(() =>
      expect(storedRows<InboxItem>(SOCIAL_COLLECTIONS.inbox).find((i) => i.id === INDIA_COMMENT.id)).toMatchObject({ repliedBy: MANAGER.id }));
  });

  it('step 5: a Brazil comment goes to the PR Lead, Brazil, an India one to the Corporate Communications Lead', async () => {
    let dialog = openInboxItemAs(MANAGER, BRAZIL_COMMENT);
    fireEvent.change(within(dialog).getByLabelText('Note for corporate communications'), { target: { value: 'Gift shortage complaints are spreading.' } });
    click('Escalate to corporate communications', dialog);
    await waitFor(() => expect(escalationOn(BRAZIL_COMMENT)).toBeDefined());
    expect(escalationOn(BRAZIL_COMMENT)).toMatchObject({ ownerStakeholderId: PR_BRAZIL.id, raisedByStakeholderId: MANAGER.id });

    as(PR_BRAZIL, ListeningPage, '/listening?tab=escalations');
    await bellSays('Escalation from Social Media Manager, Meridian: comment from @sunny_harbour32 on Silk Hair, respond by Nov 1, 01:59 UTC.');

    dialog = openInboxItemAs(SPECIALIST, INDIA_COMMENT);
    fireEvent.change(within(dialog).getByLabelText('Note for corporate communications'), { target: { value: 'A question on the conditioner turning sour.' } });
    click('Escalate to corporate communications', dialog);
    await waitFor(() => expect(escalationOn(INDIA_COMMENT)).toBeDefined());
    const escalation = escalationOn(INDIA_COMMENT);
    expect(escalation).toMatchObject({ ownerStakeholderId: CORP_COMMS.id, raisedByStakeholderId: SPECIALIST.id });
    /* Nobody else is told: the PR Lead, Brazil leads no India market. */
    expect(notices().filter((n) => n.id === `NTF-SES-${escalation.id}`).map((n) => n.recipientStakeholderId)).toEqual([CORP_COMMS.id]);

    dialog = openInboxItemAs(SPECIALIST, INDIA_COMMENT);
    expect(within(dialog).queryByText('The queue record is missing.')).toBeNull();
    expect(within(dialog).getByTestId('escalation-status-line').textContent)
      .toBe('With corporate communications: Corporate Communications Lead, Meridian, respond by Nov 1, 01:59 UTC');
    expect(within(dialog).getByRole('link', { name: `Open ${escalation.id} in the communications queue` }))
      .toHaveAttribute('href', `/listening?tab=escalations&escalation=${escalation.id}`);

    as(CORP_COMMS, ListeningPage, `/listening?tab=escalations&escalation=${escalation.id}`);
    await bellSays('Escalation from Social Media Specialist, Meridian: comment from @tidy_otter34 on Silk Hair, respond by Nov 1, 01:59 UTC.');
  });

  it('step 6: the Corporate Communications Lead answers in the queue, and the escalator is told', async () => {
    const escalation = escalationOn(INDIA_COMMENT);
    as(CORP_COMMS, ListeningPage, `/listening?tab=escalations&escalation=${escalation.id}`);
    const card = screen.getAllByTestId('escalation-card')[0];
    expect(card).toHaveAttribute('data-row-id', escalation.id);
    click('Record response', card);
    /* LIST-005: the response is recorded with what was said. */
    fireEvent.change(screen.getByLabelText('Response text (required)'), { target: { value: 'We have asked the India team to check the batch and will reply on the post today.' } });
    click('Record response', screen.getByRole('dialog'));
    await waitFor(() => expect(escalationOn(INDIA_COMMENT).respondedAt).toBeDefined());

    as(SPECIALIST, SocialPage, '/social');
    await bellSays('Corporate communications answered your escalation on @tidy_otter34.');
    const dialog = openInboxItemAs(SPECIALIST, INDIA_COMMENT);
    expect(within(dialog).getByTestId('escalation-status-line').textContent)
      .toMatch(/^Answered by corporate communications \(Corporate Communications Lead, Meridian\)/);
  });
});
