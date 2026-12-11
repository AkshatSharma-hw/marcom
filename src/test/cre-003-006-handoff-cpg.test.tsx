/**
 * CRE-003 and CRE-006 on Meridian, as the user decided them: a brief gets "Assign to" and a
 * "Send to creative" step, the Creative Lead adds and edits concepts, a concept asks the
 * Graphic Designer for a visual linked to the resulting asset, and the Copywriter's copy
 * deck reaches the Creative Lead in Approvals. Each step's receiver reads its bell line.
 *
 * WF-002's own chain (steps 1-13) stays in wf-002-campaign-chain-cpg.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  BRIEF_COLLECTIONS, assigneeOptions, canWorkOnConcepts, defaultAssignee, getCreativeSeed, sendToCreative, submitCopyDeck,
  validateCopyDeck, validateConceptDraft, validateVisualDraft, visualAssetOptions, visualDeliveryBlock, visualRequestBlock,
  type BriefActor, type CreativeBrief, type CreativeConcept,
} from '@/data/enterprise/creative';
import { briefNoticeTab, copyDeckDecisionNotice, visualDeliveredNotice } from '@/data/enterprise/creativeNotices';
import { decideLeadReview } from '@/data/enterprise/orgApproval';
import { moduleRightsOf } from '@/data/enterprise/accessProfiles';
import type { AppRole, Notification } from '@/data/types';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import CreativePage from '@/pages/CreativePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const AT = '2026-10-31T23:59:59Z';

const SILK_HAIR = 'BRD-005';
const HEARTH_TEA = 'BRD-003';
const PMA = 'STK-O15';
const BM_BPC = 'STK-G08';
const HEAD_OF_BRAND = 'STK-006';
const CREATIVE_LEAD = 'STK-O17';
const COPYWRITER = 'STK-O18';
const DESIGNER = 'STK-O19';

/* BRF-009, the Product Marketing Associate's Silk Hair brief, approved by its lead and at concept stage. */
const template = getCreativeSeed(PACK).briefs.find((b) => b.brandId === SILK_HAIR) as CreativeBrief;
const BRIEF: CreativeBrief = {
  ...template,
  id: 'BRF-009',
  title: 'Silk Hair Repair Ritual relaunch brief',
  campaignId: 'CMP-006',
  ownerStakeholderId: PMA,
  claimIds: [],
  claimReview: { state: 'Awaiting review' },
  deadline: '2026-12-15',
  stage: 'Concept',
  leadReview: { submittedBy: PMA, submittedAt: AT, leadRole: 'Brand Manager', leadStakeholderId: BM_BPC, state: 'Approved', decidedBy: BM_BPC, decidedAt: AT },
  decision: undefined,
  assigneeStakeholderId: undefined,
  sentToCreative: undefined,
  copyDeck: undefined,
};

const actorOf = (id: string): BriefActor & { id: string } => ({ id, role: person(id).role as AppRole, brandIds: person(id).brandIds, agencyCampaignIds: null });
const bellOf = (recipient: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === recipient);
const briefNow = () => storedRows<CreativeBrief>(BRIEF_COLLECTIONS.briefs).find((b) => b.id === BRIEF.id) as CreativeBrief;
const conceptsNow = () => storedRows<CreativeConcept>(BRIEF_COLLECTIONS.concepts).filter((c) => c.briefId === BRIEF.id);
const mountAs = (Page: () => ReactElement | null, path: string, userId: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({ brandId: SILK_HAIR }));
  localStorage.setItem('marcomm-user', userId);
  return mountPage(Page as never, path, person(userId).role as AppRole);
};
const pick = (label: string, option: RegExp | string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

beforeAll(() => installPageStubs());
afterEach(() => cleanup());

describe('CRE-003 rules: who a brief goes to, who works on concepts, who makes the visual', () => {
  it('Assign to lists the brand\'s Creative Lead, Copywriter and Graphic Designer, the Creative Lead by default', () => {
    expect(assigneeOptions(SILK_HAIR, people).map((p) => p.id)).toEqual([CREATIVE_LEAD, COPYWRITER, DESIGNER]);
    expect(defaultAssignee(SILK_HAIR, people)?.id).toBe(CREATIVE_LEAD);
  });

  it('Send to creative is the brief owner\'s, at concept stage, to someone on the brand\'s creative team', () => {
    expect(sendToCreative(BRIEF, CREATIVE_LEAD, actorOf(BM_BPC), people, AT)).toEqual({
      ok: true, patch: { assigneeStakeholderId: CREATIVE_LEAD, sentToCreative: { by: BM_BPC, at: AT } },
    });
    expect(sendToCreative({ ...BRIEF, stage: 'Draft' }, CREATIVE_LEAD, actorOf(BM_BPC), people, AT))
      .toEqual({ ok: false, error: 'Move this brief to concept stage before sending it to creative.' });
    expect(sendToCreative(BRIEF, CREATIVE_LEAD, actorOf(CREATIVE_LEAD), people, AT))
      .toEqual({ ok: false, error: 'Only the brief owner sends a brief to creative.' });
    expect(sendToCreative(BRIEF, HEAD_OF_BRAND, actorOf(BM_BPC), people, AT).ok).toBe(false);
  });

  it('the Creative Lead works on concepts on its brands only; a Graphic Designer only once assigned', () => {
    expect(canWorkOnConcepts(actorOf(CREATIVE_LEAD), BRIEF)).toBe(true);
    /* N3 (report of 7 Dec): the Creative Lead now holds every Meridian brand with claims to sign,
       Hearth Tea included, so a brand outside its grants stands in for "not its brand". */
    expect(canWorkOnConcepts({ ...actorOf(CREATIVE_LEAD), brandIds: actorOf(CREATIVE_LEAD).brandIds.filter((b) => b !== HEARTH_TEA) }, { ...BRIEF, brandId: HEARTH_TEA })).toBe(false);
    expect(canWorkOnConcepts(actorOf(CREATIVE_LEAD), { ...BRIEF, stage: 'Closed' })).toBe(false);
    expect(canWorkOnConcepts(actorOf(DESIGNER), BRIEF)).toBe(false);
    expect(canWorkOnConcepts(actorOf(DESIGNER), { ...BRIEF, assigneeStakeholderId: DESIGNER })).toBe(true);
    expect(moduleRightsOf('Creative Lead').find((r) => r.navKey === 'creative')).toMatchObject({ wording: 'VA + concepts' });
  });

  it('a visual goes to a Graphic Designer of the brand by a due date, and only that designer links it', () => {
    expect(validateVisualDraft({ assigneeStakeholderId: COPYWRITER, due: '2026-12-10', note: '' }, SILK_HAIR, people).assigneeStakeholderId)
      .toBe("Assign it to a Graphic Designer on this brief's brand.");
    expect(validateVisualDraft({ assigneeStakeholderId: DESIGNER, due: '2026-10-01', note: '' }, SILK_HAIR, people).due).toBe('The due date cannot be in the past.');
    expect(validateVisualDraft({ assigneeStakeholderId: DESIGNER, due: '2026-12-10', note: '' }, SILK_HAIR, people)).toEqual({});
    const concept = { id: 'CON-X', visual: { assigneeStakeholderId: DESIGNER, requestedBy: CREATIVE_LEAD, requestedAt: AT, due: '2026-12-10', note: '' } };
    expect(visualRequestBlock(actorOf(DESIGNER), { ...BRIEF, assigneeStakeholderId: DESIGNER }, { id: 'CON-Y' }, [])).toBe('You cannot ask for a visual on this brief.');
    expect(visualRequestBlock(actorOf(CREATIVE_LEAD), BRIEF, concept, [])).toBe('A visual is already requested for CON-X.');
    const options = visualAssetOptions(getChannelCreativeSeed(PACK).assets, SILK_HAIR);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((a) => a.brandId === SILK_HAIR)).toBe(true);
    expect(visualDeliveryBlock(CREATIVE_LEAD, concept, options[0].id, options, [])).toBe('Only the Graphic Designer it is assigned to links the visual.');
    expect(visualDeliveryBlock(DESIGNER, concept, options[0].id, options, [])).toBeNull();
    expect(visualDeliveredNotice({ id: 'CON-X', briefId: BRIEF.id }, { ...concept.visual, assetId: 'AST-021', assetName: 'g4-silk-one-wash-key-visual.jpg' }, { id: DESIGNER, name: person(DESIGNER).name }, AT))
      .toMatchObject({ recipientStakeholderId: CREATIVE_LEAD, message: 'Graphic Designer, Enterprise Marketing linked g4-silk-one-wash-key-visual.jpg (AST-021) to CON-X on BRF-009.' });
  });
});

describe('CRE-006 rules: the copy deck', () => {
  it('needs a headline and body; claim wording names its source; it goes to the Creative Lead', () => {
    const empty = { headlines: ['', '', ''], body: '', claimWording: '', claimId: '' };
    expect(validateCopyDeck(empty, SILK_HAIR, [])).toMatchObject({ headlines: 'Write at least one headline.', body: 'Body copy is required.' });
    expect(validateCopyDeck({ ...empty, headlines: ['Shine that lasts'], body: 'One wash.', claimWording: 'Repairs in one wash' }, SILK_HAIR, []).claimId)
      .toBe('Name the claim this wording comes from.');
    const sent = submitCopyDeck(BRIEF, { ...empty, headlines: ['Shine that lasts', '', ''], body: 'One wash, salon shine.' }, actorOf(COPYWRITER), people, [], AT);
    expect(sent.ok && sent.copyDeck).toMatchObject({ headlines: ['Shine that lasts'], review: { state: 'Waiting', leadStakeholderId: CREATIVE_LEAD, submittedBy: COPYWRITER } });
    expect(submitCopyDeck(BRIEF, { ...empty, headlines: ['x'], body: 'y' }, actorOf(PMA), people, [], AT).ok).toBe(false);
  });

  it('the approval reaches the Copywriter in the step 2 words', () => {
    const review = { submittedBy: COPYWRITER, submittedAt: AT, leadRole: 'Creative Lead', leadStakeholderId: CREATIVE_LEAD, state: 'Waiting' as const };
    expect(copyDeckDecisionNotice(BRIEF, decideLeadReview(review, 'Approved', CREATIVE_LEAD, '', AT), person(CREATIVE_LEAD).name)?.message)
      .toBe('Your copy deck on BRF-009 was approved by Creative Lead, Enterprise Marketing on Oct 31, 2026.');
  });
});

describe('CRE-003 and CRE-006 Checks, walked on the pages', () => {
  beforeAll(() => {
    localStorage.clear();
    storeRows(BRIEF_COLLECTIONS.briefs, [BRIEF, ...getCreativeSeed(PACK).briefs]);
  });

  it('CRE-003: as Brand Manager, Beauty & Personal Care, BRF-009 is assigned to the Creative Lead and sent to creative', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', BM_BPC);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    const dialog = await screen.findByTestId('brief-dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Assign to' })).toHaveTextContent('Creative Lead, Enterprise Marketing');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to creative' }));
    await waitFor(() => expect(briefNow()).toMatchObject({ assigneeStakeholderId: CREATIVE_LEAD, sentToCreative: { by: BM_BPC } }));
    const line = bellOf(CREATIVE_LEAD).find((n) => n.subjectId === BRIEF.id);
    expect(line?.message).toBe('BRF-009 Silk Hair Repair Ritual relaunch brief is ready for concepts, due Dec 15. Brand Manager, Beauty & Personal Care assigned it to you.');
    expect(briefNoticeTab(line?.id ?? '')).toBe('concepts');
  });

  it('CRE-003: the Creative Lead reads who it is with, and adds a concept', async () => {
    mountAs(CreativePage, '/creative?tab=briefs', CREATIVE_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    const handoff = within(await screen.findByTestId('brief-dialog')).getByTestId('brief-handoff');
    expect(handoff).toHaveTextContent('With creative: Creative Lead, Enterprise Marketing, sent by Brand Manager, Beauty & Personal Care');
    expect(handoff).toHaveTextContent('You add and edit concepts on this brief.');

    cleanup();
    mountAs(CreativePage, `/creative?tab=concepts&brief=${BRIEF.id}`, CREATIVE_LEAD);
    fireEvent.click((await screen.findAllByRole('button', { name: /Add concept/ }))[0]);
    const dialog = await screen.findByTestId('concept-dialog');
    fireEvent.change(within(dialog).getByLabelText('Image or file name *'), { target: { value: 'silk-hair-one-wash-sketch.jpg' } });
    fireEvent.change(within(dialog).getByLabelText('Headline *'), { target: { value: 'Salon shine in one wash' } });
    fireEvent.change(within(dialog).getByLabelText('Rationale *'), { target: { value: 'The repair shows after the first use.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save concept' }));
    await waitFor(() => expect(conceptsNow().map((c) => c.headline)).toContain('Salon shine in one wash'));
  });

  it('CRE-003: the Creative Lead requests a visual from the Graphic Designer, who is told with the due date', async () => {
    const concept = conceptsNow().find((c) => c.headline === 'Salon shine in one wash') as CreativeConcept;
    mountAs(CreativePage, `/creative?tab=concepts&brief=${BRIEF.id}`, CREATIVE_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: `Request a visual for ${concept.id}` }));
    const dialog = await screen.findByTestId('visual-request-dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Assign to *' })).toHaveTextContent('Graphic Designer, Enterprise Marketing');
    fireEvent.change(within(dialog).getByLabelText('Due date *'), { target: { value: '2026-12-10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request visual' }));
    await waitFor(() => expect(conceptsNow().find((c) => c.id === concept.id)?.visual).toMatchObject({ assigneeStakeholderId: DESIGNER, due: '2026-12-10', requestedBy: CREATIVE_LEAD }));
    expect(bellOf(DESIGNER)).toContainEqual(expect.objectContaining({
      message: `Visual needed on ${concept.id} Salon shine in one wash (BRF-009), due Dec 10, from Creative Lead, Enterprise Marketing.`,
    }));
    expect(await screen.findByTestId('concept-visual')).toHaveTextContent('Visual needed: Graphic Designer, Enterprise Marketing, due Dec 10');
  });

  it('CRE-003: the Graphic Designer adds no concept, links the asset, and the Creative Lead hears which', async () => {
    const concept = conceptsNow().find((c) => c.headline === 'Salon shine in one wash') as CreativeConcept;
    const asset = visualAssetOptions(getChannelCreativeSeed(PACK).assets, SILK_HAIR)[0];
    mountAs(CreativePage, `/creative?tab=concepts&brief=${BRIEF.id}`, DESIGNER);
    fireEvent.click(await screen.findByRole('button', { name: `Link the visual for ${concept.id}` }));
    expect(screen.queryByRole('button', { name: /Add concept/ })).toBeNull();
    await screen.findByTestId('visual-link-dialog');
    pick('Asset *', `${asset.name} (${asset.id})`);
    fireEvent.click(screen.getByRole('button', { name: 'Link visual' }));
    await waitFor(() => expect(conceptsNow().find((c) => c.id === concept.id)?.visual).toMatchObject({ assetId: asset.id, deliveredAt: AT }));
    expect(bellOf(CREATIVE_LEAD)).toContainEqual(expect.objectContaining({
      message: `Graphic Designer, Enterprise Marketing linked ${asset.name} (${asset.id}) to ${concept.id} on BRF-009.`,
    }));
    expect(await screen.findByTestId('concept-visual')).toHaveTextContent(`Visual: ${asset.name} (${asset.id}), from Graphic Designer, Enterprise Marketing`);
  });

  it('CRE-006: the Copywriter saves a copy-only concept and submits a copy deck; the Creative Lead is told', async () => {
    expect(validateConceptDraft({ headline: 'Shine that lasts', rationale: 'One wash', fileName: '', assetId: '', copyOnly: true })).toEqual({});
    mountAs(CreativePage, `/creative?tab=concepts&brief=${BRIEF.id}`, COPYWRITER);
    fireEvent.click((await screen.findAllByRole('button', { name: /Add concept/ }))[0]);
    const conceptDialog = await screen.findByTestId('concept-dialog');
    fireEvent.click(within(conceptDialog).getByLabelText('Copy only (no image or file)'));
    fireEvent.change(within(conceptDialog).getByLabelText('Headline *'), { target: { value: 'Shine that lasts' } });
    fireEvent.change(within(conceptDialog).getByLabelText('Rationale *'), { target: { value: 'One wash, salon shine.' } });
    fireEvent.click(within(conceptDialog).getByRole('button', { name: 'Save concept' }));
    await waitFor(() => expect(conceptsNow().some((c) => c.copyOnly && c.headline === 'Shine that lasts')).toBe(true));

    cleanup();
    mountAs(CreativePage, '/creative?tab=briefs', COPYWRITER);
    fireEvent.click(await screen.findByRole('button', { name: BRIEF.title }));
    const deck = within(await screen.findByTestId('brief-dialog')).getByTestId('copy-deck');
    fireEvent.change(within(deck).getByLabelText('Headline variant 1 *'), { target: { value: 'Shine that lasts' } });
    fireEvent.change(within(deck).getByLabelText('Headline variant 2'), { target: { value: 'Salon shine, at home' } });
    fireEvent.change(within(deck).getByLabelText('Body copy *'), { target: { value: 'One wash repairs and smooths, so hair shines for days.' } });
    fireEvent.click(within(deck).getByRole('button', { name: 'Submit copy deck' }));
    await waitFor(() => expect(briefNow().copyDeck).toMatchObject({
      headlines: ['Shine that lasts', 'Salon shine, at home'],
      authorStakeholderId: COPYWRITER,
      review: { state: 'Waiting', leadStakeholderId: CREATIVE_LEAD },
    }));
    const ask = bellOf(CREATIVE_LEAD).find((n) => n.message.includes('copy deck'));
    expect(ask?.message).toBe('BRF-009 copy deck from Copywriter, Enterprise Marketing is waiting on your review, due Nov 2.');
    expect(briefNoticeTab(ask?.id ?? '')).toBe('approvals');
  });

  it('CRE-006: the Creative Lead sees the copy deck in Approvals and sends it back; the Copywriter reads the note', async () => {
    mountAs(ApprovalsInbox, '/approvals', CREATIVE_LEAD);
    const queue = await screen.findByTestId('lead-queue');
    const row = within(queue).getAllByTestId('lead-queue-row').find((r) => r.getAttribute('data-row-id') === 'BRF-009 copy deck') as HTMLElement;
    expect(row).toHaveTextContent('Copy deck from Copywriter, Enterprise Marketing');
    fireEvent.click(within(row).getByRole('button', { name: 'Request changes BRF-009 copy deck' }));
    const confirm = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Add the claim source for the repair line' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(briefNow().copyDeck?.review?.state).toBe('Changes requested'));
    expect(bellOf(COPYWRITER)).toContainEqual(expect.objectContaining({
      message: 'Your copy deck on BRF-009 needs changes from Creative Lead, Enterprise Marketing: Add the claim source for the repair line.',
    }));
  });
});
