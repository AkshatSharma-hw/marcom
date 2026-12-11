/**
 * M3.4 Social Listening: each FR's acceptance check, proved on every pack, then
 * proved again through the mounted page where the check is about behaviour
 * (once-only notification, a red timer, a blocked save).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { StrictMode, cloneElement, createElement as h, type ReactElement, type ReactNode } from 'react';

import { ListeningControls } from '@/components/admin/DemoControls';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_RESPONSE_TARGET_MINUTES,
  DELIVERY_TARGET_MINUTES,
  LISTENING_CHANNELS,
  LISTENING_WINDOW_DAYS,
  MIN_ALERT_SAMPLE,
  ROUTED_TEAM,
  SENTIMENT_SERIES,
  TOTAL_SERIES,
  activeIncidentFor,
  alertMessage,
  breachNoticeId,
  breachNoticesDue,
  buildEscalation,
  buildRuleDelivery,
  buildSeries,
  buildWeeklySummary,
  canEditListening,
  canRespondToEscalation,
  dailyRows,
  dashboardLink,
  deliveredWithinTarget,
  deliveryMinutes,
  emptyQueryDraft,
  escalationClock,
  estimateQueryVolume,
  evaluateAlertRule,
  filterPosts,
  getListeningSeed,
  matchesQuery,
  matchesScope,
  matchesTerm,
  parseTerms,
  postsAtPoint,
  postsForQuery,
  postsMatchingAny,
  publishSummary,
  queryFromDraft,
  responseTimer,
  ruleFromDraft,
  emptyRuleDraft,
  rulesUsingQuery,
  seriesLabels,
  summaryContext,
  unroutedCrisisPosts,
  validateQueryDraft,
  validateRuleDraft,
  validateSummaryDraft,
  voicePersonaIds,
  weekWindows,
  windowDates,
  type AlertDelivery,
  type ChartSeries,
  type Escalation,
  type ListeningQuery,
  type PublishedSummary,
  type QueryDraft,
} from '@/data/enterprise/listening';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification } from '@/data/types';
import { fmtDateShort } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ListeningPage from '@/pages/ListeningPage';
import { ListeningBreachWatcher } from '@/components/marcomm/ListeningBreachWatcher';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

/* jsdom has no layout, so ResponsiveContainer would measure zero and draw no
   chart at all. A fixed size gets real dots on the page to click. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const draftOf = (patch: Partial<QueryDraft>): QueryDraft => ({
  ...emptyQueryDraft('BRD-001'),
  name: 'A query',
  includeText: 'something',
  ...patch,
});

describe.each(PACKS)('M3.4 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getListeningSeed(pack);
  const live = postsMatchingAny(seed.posts, seed.queries);

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getListeningSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/listening');
    expect(fresh.getListeningSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getListeningSeed(pack))).toBe(JSON.stringify(seed));
  });

  it('seeds a query per brand, active product and competitor, plus shared categories', () => {
    for (const brand of db.brands) {
      expect(seed.queries.some((q) => q.kind === 'brand' && !q.productId && q.brandIds[0] === brand.id), brand.name).toBe(true);
    }
    for (const product of edb.products.filter((p) => p.status === 'Active')) {
      expect(seed.queries.some((q) => q.productId === product.id), product.name).toBe(true);
    }
    for (const competitor of db.competitors) {
      expect(seed.queries.some((q) => q.kind === 'competitor' && q.includeTerms.includes(competitor.name)), competitor.name).toBe(true);
    }
    const shared = seed.queries.filter((q) => q.kind === 'category');
    expect(shared.length).toBeGreaterThanOrEqual(2);
    expect(shared.some((q) => q.brandIds.length >= 2)).toBe(true);
  });

  it('has no dangling references', () => {
    const brandIds = new Set(db.brands.map((b) => b.id));
    const unitIds = new Set(db.businessUnits.map((u) => u.id));
    const regionIds = new Set(db.regions.map((r) => r.id));
    const stakeholderIds = new Set(db.stakeholders.map((s) => s.id));
    const topicIds = new Set(seed.topics.map((t) => t.id));
    const personaIds = new Set(db.customerPersonas.map((p) => p.id));
    for (const id of voicePersonaIds(pack)) expect(personaIds.has(id), id).toBe(true);
    for (const query of seed.queries) {
      expect(query.includeTerms.length, query.name).toBeGreaterThan(0);
      expect(stakeholderIds.has(query.ownerStakeholderId), query.name).toBe(true);
      expect(query.brandIds.every((id) => brandIds.has(id)), query.name).toBe(true);
      expect(query.businessUnitIds.every((id) => unitIds.has(id)), query.name).toBe(true);
    }
    for (const post of seed.posts) {
      expect(topicIds.has(post.topicId), post.id).toBe(true);
      expect(regionIds.has(post.regionId), post.id).toBe(true);
      expect(post.brandIds.every((id) => brandIds.has(id)), post.id).toBe(true);
    }
  });

  it('seeds daily posts for the 30 days before the demo date, none after it', () => {
    const days = new Set(seed.posts.map((p) => p.date));
    expect([...days].sort()).toEqual(windowDates(LISTENING_WINDOW_DAYS));
    expect(seed.posts.every((p) => Date.parse(p.at) <= DEMO_NOW_MS)).toBe(true);
    expect(new Set(seed.posts.map((p) => p.id)).size).toBe(seed.posts.length);
  });

  it('writes finished text in the pack own language', () => {
    expect(seed.posts.every((p) => p.text.length > 10 && !/[{}]/.test(p.text))).toBe(true);
    const mine = [...db.brands, ...db.competitors].map((x) => x.name.toLowerCase());
    const foreign = PACKS.filter((other) => other !== pack)
      .flatMap((other) => getPackDB(other).brands.map((b) => b.name))
      .filter((name) => !mine.some((own) => own.includes(name.toLowerCase())));
    for (const name of foreign) {
      expect(seed.posts.filter((p) => matchesTerm(p.text, name)).length, name).toBe(0);
    }
  });

  it('every query finds its own conversation', () => {
    for (const query of seed.queries) {
      expect(postsForQuery(seed.posts, query).length, query.name).toBeGreaterThan(0);
    }
  });

  it('SC: B2B brands carry no consumer sources and B2C brands no analyst ones', () => {
    const appliesOf = new Map(LISTENING_CHANNELS.map((c) => [c.id, c.applies]));
    for (const post of seed.posts.filter((p) => !p.crisis && p.brandIds.length === 1)) {
      const model = businessModelOf(post.brandIds[0], edb);
      const applies = appliesOf.get(post.channel);
      if (model === 'B2B') expect(applies, post.id).not.toBe('B2C');
      if (model === 'B2C') expect(applies, post.id).not.toBe('B2B');
    }
  });

  it('SC: sets a persona only where the source exposes one', () => {
    const open = new Set(LISTENING_CHANNELS.filter((c) => c.exposesPersona).map((c) => c.id));
    const withPersona = seed.posts.filter((p) => p.personaId);
    expect(withPersona.length).toBeGreaterThan(0);
    expect(withPersona.every((p) => open.has(p.channel))).toBe(true);
  });

  /* FR-3.4.01 */
  it('FR-3.4.01: previews volume with the same match the query will run', () => {
    const query = seed.queries[0];
    const draft = {
      includeText: query.includeTerms.join(', '),
      excludeText: query.excludeTerms.join(', '),
      languages: query.languages,
    };
    const estimate = estimateQueryVolume(draft, seed.posts);
    expect(estimate.total).toBe(postsForQuery(seed.posts, query).length);
    expect(estimate.perDay).toBeCloseTo(estimate.total / LISTENING_WINDOW_DAYS);
  });

  it('FR-3.4.01: exclude terms and language filters really narrow the estimate', () => {
    const query = seed.queries[0];
    const include = { includeText: query.includeTerms.join(', '), languages: query.languages };
    const filtered = estimateQueryVolume({ ...include, excludeText: query.excludeTerms.join(', ') }, seed.posts);
    const unfiltered = estimateQueryVolume({ ...include, excludeText: '' }, seed.posts);
    expect(unfiltered.total).toBeGreaterThan(filtered.total);
    const english = estimateQueryVolume({ ...include, excludeText: '', languages: ['en'] }, seed.posts);
    expect(english.total).toBeLessThan(unfiltered.total);
  });

  it('keeps off-topic mentions out of the dashboard', () => {
    expect(live.length).toBeLessThan(seed.posts.length);
    expect(live.some((p) => matchesTerm(p.text, 'careers'))).toBe(false);
  });

  /* FR-3.4.02 */
  it('FR-3.4.02: every count equals its drill-down, by topic, channel and sentiment', () => {
    const dates = windowDates();
    const labels = seriesLabels(seed.topics, db.customerPersonas);
    const groups: ChartSeries[][] = [
      [TOTAL_SERIES],
      buildSeries(live, 'topic', labels),
      buildSeries(live, 'channel', labels),
      buildSeries(live, 'persona', labels),
      [...SENTIMENT_SERIES],
    ];
    for (const series of groups) {
      const rows = dailyRows(live, dates, series);
      for (const row of rows) {
        for (const line of series) {
          expect(row[line.id], `${row.date} ${line.id}`).toBe(postsAtPoint(live, row.date, line).length);
        }
      }
    }
  });

  it('FR-3.4.02: a breakdown partitions the day, so Other hides nothing and repeats nothing', () => {
    const labels = seriesLabels(seed.topics, db.customerPersonas);
    for (const dimension of ['topic', 'channel', 'persona', 'sentiment'] as const) {
      const series = buildSeries(live, dimension, labels);
      for (const date of windowDates()) {
        const lists = series.map((line) => postsAtPoint(live, date, line).map((p) => p.id));
        const ids = lists.flat();
        expect(new Set(ids).size, `${dimension} ${date}`).toBe(ids.length);
        expect(ids.length, `${dimension} ${date}`).toBe(postsAtPoint(live, date, TOTAL_SERIES).length);
      }
    }
  });

  it('FR-3.4.02: filters keep count and drill-down in step', () => {
    const topicId = seed.topics[0].id;
    const dates = windowDates(7);
    const filtered = filterPosts(live, { query: seed.queries[0], dates, topicId, channel: 'all' });
    const rows = dailyRows(filtered, dates, [TOTAL_SERIES]);
    expect(rows.reduce((sum, row) => sum + Number(row.total), 0)).toBe(filtered.length);
    expect(filtered.every((p) => p.topicId === topicId && dates.includes(p.date))).toBe(true);
  });

  /* FR-3.4.03 */
  it('FR-3.4.03: seeds volume and negative rules, some crossed and some not', () => {
    const results = seed.alertRules.map((rule) =>
      evaluateAlertRule(rule, seed.queries.find((q) => q.id === rule.queryId), seed.posts),
    );
    expect(new Set(seed.alertRules.map((r) => r.metric)).size).toBe(2);
    expect(results.some((r) => r.crossed)).toBe(true);
    expect(results.some((r) => !r.crossed)).toBe(true);
    for (const rule of seed.alertRules) expect(['Slack', 'Teams']).toContain(rule.destinationKind);
  });

  it('FR-3.4.03: a test alert carries the query name, the change and a link, and arrives in time', () => {
    for (const rule of seed.alertRules) {
      const query = seed.queries.find((q) => q.id === rule.queryId) as ListeningQuery;
      const evaluation = evaluateAlertRule(rule, query, seed.posts);
      const delivery = buildRuleDelivery(`LAD-T-${rule.id}`, 'test', rule, query, evaluation);
      expect(delivery.message).toContain(query.name);
      expect(delivery.message).toContain(evaluation.change);
      expect(delivery.message).toContain(dashboardLink(query.id));
      expect(delivery.destinationChannel).toBe(rule.destinationChannel);
      expect(delivery.simulated).toBe(true);
      expect(deliveryMinutes(delivery)).toBeGreaterThan(0);
      expect(deliveryMinutes(delivery)).toBeLessThanOrEqual(DELIVERY_TARGET_MINUTES);
      expect(deliveredWithinTarget(delivery)).toBe(true);
      expect(Date.parse(delivery.deliveredAt)).toBeLessThanOrEqual(DEMO_NOW_MS);
    }
  });

  it('FR-3.4.03: every seeded delivery is simulated and inside the target', () => {
    expect(seed.alertDeliveries.length).toBeGreaterThan(0);
    for (const delivery of seed.alertDeliveries) {
      expect(delivery.simulated).toBe(true);
      expect(deliveredWithinTarget(delivery), delivery.id).toBe(true);
    }
  });

  /* FR-3.4.04 */
  const context = summaryContext({}, db, seed.brandUnits);

  it('FR-3.4.04: lists top topics with the change on last week and example posts', () => {
    const summary = buildWeeklySummary(live, seed.topics, context);
    const { current, previous } = weekWindows();
    expect(summary.weekEnd).toBe(TODAY);
    expect(summary.topics.length).toBeGreaterThan(0);
    expect(summary.topics.length).toBeLessThanOrEqual(5);
    const counts = summary.topics.map((t) => t.posts);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    for (const topic of summary.topics) {
      const inWeek = (dates: string[]) =>
        live.filter((p) => p.topicId === topic.topicId && dates.includes(p.date)).length;
      expect(topic.posts).toBe(inWeek(current));
      expect(topic.previousPosts).toBe(inWeek(previous));
      if (topic.previousPosts > 0) {
        expect(topic.changePct).toBeCloseTo(((topic.posts - topic.previousPosts) / topic.previousPosts) * 100);
      } else {
        expect(topic.changePct).toBeNull();
      }
      expect(topic.examples.length).toBeGreaterThan(0);
      for (const example of topic.examples) {
        const post = live.find((p) => p.id === example.postId);
        expect(post?.topicId).toBe(topic.topicId);
        expect(current).toContain(example.date);
      }
    }
  });

  it('FR-3.4.04: a published summary is a dated record that keeps the edits', () => {
    const edited = { ...buildWeeklySummary(live, seed.topics, context), narrative: 'Edited by the analyst.' };
    const published = publishSummary(edited, 'LPS-900', 'STK-001', []);
    expect(published.publishedDate).toBe(TODAY);
    expect(published.publishedAt).toBe(DEMO_NOW_ISO);
    expect(published.narrative).toBe('Edited by the analyst.');
    expect(published.sourceModule).toBe('M3.4');
    expect(published.revision).toBe(1);
    expect(publishSummary(edited, 'LPS-901', 'STK-001', [published]).revision).toBe(2);
  });

  it('FR-3.4.04: seeds a dated summary for M3.1 to read', () => {
    expect(seed.publishedSummaries.length).toBeGreaterThan(0);
    const [summary] = seed.publishedSummaries;
    expect(summary.publishedDate < TODAY).toBe(true);
    expect(summary.weekEnd < summary.publishedDate).toBe(true);
    expect(summary.topics.length).toBeGreaterThan(0);
  });

  /* FR-3.4.05 */
  it('FR-3.4.05: seeds one breached escalation and one inside its target', () => {
    const states = seed.escalations.map((e) => responseTimer(e).state);
    expect(states.filter((s) => s === 'breached')).toHaveLength(1);
    expect(states.filter((s) => s === 'inside')).toHaveLength(1);
    const [breached, inside] = seed.escalations.map((e) => responseTimer(e));
    expect(breached.red).toBe(true);
    expect(inside.red).toBe(false);
    expect(inside.remainingMinutes).toBeGreaterThan(0);
  });

  it('FR-3.4.05: routes every crisis post to corporate communications with an owner', () => {
    expect(seed.posts.some((p) => p.crisis)).toBe(true);
    expect(unroutedCrisisPosts(seed.posts, seed.escalations)).toEqual([]);
    const routed = seed.escalations.flatMap((e) => e.postIds);
    expect(new Set(routed).size).toBe(routed.length);
    for (const escalation of seed.escalations) {
      const owner = db.stakeholders.find((s) => s.id === escalation.ownerStakeholderId);
      expect(owner?.role).toBe('Corporate Comms Manager');
      expect(escalation.routedTo).toBe(ROUTED_TEAM);
      expect(escalation.alert.length).toBeGreaterThan(0);
      expect(seed.alertDeliveries.some((d) => d.escalationId === escalation.id)).toBe(true);
    }
  });

  it('FR-3.4.05: a crisis post predates the escalation that collected it', () => {
    for (const escalation of seed.escalations) {
      for (const id of escalation.postIds) {
        const post = seed.posts.find((p) => p.id === id);
        expect(Date.parse(post?.at ?? ''), id).toBeLessThanOrEqual(Date.parse(escalation.openedAt));
      }
    }
  });

  it('FR-3.4.05: ties the escalations to the pack active incident', () => {
    const incident = db.crisisIncidents.find((c) => c.status === 'Active');
    expect(incident).toBeDefined();
    for (const escalation of seed.escalations) {
      expect(escalation.crisisIncidentId).toBe(incident?.id);
      expect(activeIncidentFor(db.crisisIncidents, escalation.brandId)?.id).toBe(incident?.id);
    }
  });

  it('FR-3.4.05: owes one notice, to the owner, and none once it exists', () => {
    const due = breachNoticesDue(seed.escalations, []);
    expect(due).toHaveLength(1);
    const breached = seed.escalations.find((e) => responseTimer(e).state === 'breached') as Escalation;
    expect(due[0].id).toBe(breachNoticeId(breached.id));
    expect(due[0].recipientStakeholderId).toBe(breached.ownerStakeholderId);
    expect(due[0].notifKind).toBe('sla-breach');
    expect(db.crisisIncidents.some((c) => c.id === due[0].subjectId)).toBe(true);
    expect(breachNoticesDue(seed.escalations, due)).toEqual([]);
  });
});

describe('M3.4 rules', () => {
  const seed = getListeningSeed('default');

  it('reads no clock and no randomness', () => {
    const source = readFileSync(join(process.cwd(), 'src/data/enterprise/listening.ts'), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date\(\)/);
  });

  it('matches whole words, so a brand does not match inside a longer name', () => {
    expect(matchesTerm('Northvolt Dynamics announced', 'Volt')).toBe(false);
    expect(matchesTerm('My volt phone', 'Volt')).toBe(true);
    expect(matchesTerm('Volt: great', 'volt')).toBe(true);
    expect(matchesTerm('Volt5 5G review', 'Volt')).toBe(false);
    expect(matchesTerm('Voltにはとても満足しています', 'Volt')).toBe(true);
    expect(matchesTerm('anything', '   ')).toBe(false);
  });

  it('parses terms, dropping blanks and repeats', () => {
    expect(parseTerms(' Volt, volt ,\n, Solara ')).toEqual(['Volt', 'Solara']);
    expect(parseTerms(' , \n ,')).toEqual([]);
  });

  it('applies exclude terms and languages', () => {
    const post = seed.posts.find((p) => p.language === 'en' && !p.crisis);
    if (!post) throw new Error('no English post');
    const word = post.text.split(' ').find((w) => /^[A-Za-z]{4,}$/.test(w)) ?? '';
    const query = { includeTerms: [word], excludeTerms: [], languages: ['en'] };
    expect(matchesQuery(post, query)).toBe(true);
    expect(matchesQuery(post, { ...query, excludeTerms: [word] })).toBe(false);
    expect(matchesQuery(post, { ...query, languages: ['de'] })).toBe(false);
  });

  it('FR-3.4.01 acceptance: a query with no include terms cannot be saved', () => {
    for (const includeText of ['', '   ', ' , ,\n ']) {
      const draft = draftOf({ includeText });
      expect(validateQueryDraft(draft).includeText).toBeTruthy();
      const result = queryFromDraft(draft, seed.brandUnits);
      expect(result.ok).toBe(false);
      expect('record' in result).toBe(false);
    }
    expect(queryFromDraft(draftOf({ includeText: 'Volt' }), seed.brandUnits).ok).toBe(true);
  });

  it('asks for a name, a brand and a language, and refuses a repeated name', () => {
    expect(validateQueryDraft(draftOf({ name: ' ' })).name).toBeTruthy();
    expect(validateQueryDraft(draftOf({ brandIds: [] })).brandIds).toBeTruthy();
    expect(validateQueryDraft(draftOf({ languages: [] })).languages).toBeTruthy();
    const existing = [{ id: 'LQ-1', name: 'A QUERY' }];
    expect(validateQueryDraft(draftOf({}), existing).name).toBeTruthy();
    expect(validateQueryDraft(draftOf({}), existing, 'LQ-1').name).toBeUndefined();
  });

  it('names the rules a query deletion would take with it', () => {
    const rule = seed.alertRules[0];
    expect(rulesUsingQuery(rule.queryId, seed.alertRules)).toContain(rule);
    expect(rulesUsingQuery('LQ-NONE', seed.alertRules)).toEqual([]);
  });

  it('validates alert rules, including the destination', () => {
    const good = { ...emptyRuleDraft('LQ-001'), name: 'Rule' };
    expect(validateRuleDraft(good)).toEqual({});
    expect(validateRuleDraft({ ...good, name: '' }).name).toBeTruthy();
    expect(validateRuleDraft({ ...good, queryId: '' }).queryId).toBeTruthy();
    expect(validateRuleDraft({ ...good, thresholdText: '0' }).thresholdText).toBeTruthy();
    expect(validateRuleDraft({ ...good, thresholdText: 'abc' }).thresholdText).toBeTruthy();
    expect(validateRuleDraft({ ...good, metric: 'negative-share', thresholdText: '120' }).thresholdText).toBeTruthy();
    expect(validateRuleDraft({ ...good, destinationChannel: 'no-hash' }).destinationChannel).toBeTruthy();
    expect(validateRuleDraft({ ...good, destinationKind: 'Teams', destinationChannel: 'Team / Channel' })).toEqual({});
    expect(ruleFromDraft({ ...good, thresholdText: '0' }).ok).toBe(false);
    const saved = ruleFromDraft({ ...good, thresholdText: '75' });
    expect(saved.ok && saved.record.thresholdPct).toBe(75);
  });

  it('crosses a threshold at the line, and stays quiet on a thin day', () => {
    const query = { includeTerms: ['Alpha'], excludeTerms: [], languages: ['en'] };
    const post = (date: string, index: number, sentiment: 'negative' | 'positive' = 'positive') => ({
      ...seed.posts[0],
      id: `T-${date}-${index}`,
      date,
      sentiment,
      language: 'en' as const,
      text: 'Alpha is here',
    });
    const baseline = windowDates(7, windowDates(2).at(0)).flatMap((date) => [post(date, 1), post(date, 2)]);
    const today = (count: number) => Array.from({ length: count }, (_, i) => post(TODAY, i, 'negative'));
    const spike = { metric: 'volume-spike' as const, thresholdPct: 100 };
    const share = { metric: 'negative-share' as const, thresholdPct: 50 };

    expect(evaluateAlertRule(spike, query, [...baseline, ...today(6)]).crossed).toBe(true);
    expect(evaluateAlertRule({ ...spike, thresholdPct: 201 }, query, [...baseline, ...today(6)]).crossed).toBe(false);
    expect(evaluateAlertRule(share, query, [...baseline, ...today(6)]).crossed).toBe(true);
    const thin = today(MIN_ALERT_SAMPLE - 1);
    expect(evaluateAlertRule(share, query, [...baseline, ...thin]).crossed).toBe(false);
    expect(evaluateAlertRule(spike, undefined, baseline).crossed).toBe(false);
  });

  it('puts the name, the change and a working link in the alert text', () => {
    const text = alertMessage('Volt mentions', 'LQ-003', 'Volume +50.0%');
    expect(text).toContain('Volt mentions');
    expect(text).toContain('Volume +50.0%');
    expect(text).toContain('/listening?tab=dashboard&query=LQ-003');
    expect(alertMessage('Q', 'LQ-1', 'x', true).startsWith('Test alert.')).toBe(true);
  });

  it('refuses to publish an empty summary', () => {
    const empty = buildWeeklySummary([], seed.topics, summaryContext({}, getPackDB('default'), seed.brandUnits));
    expect(validateSummaryDraft(empty).narrative).toBeTruthy();
    expect(validateSummaryDraft(empty).topics).toBeTruthy();
    expect(validateSummaryDraft({ ...empty, title: ' ' }).title).toBeTruthy();
  });

  it('scopes by brand, unit and region where the record carries them', () => {
    const record = { brandIds: ['B1'], businessUnitIds: ['U1'], regionId: 'R1' };
    expect(matchesScope(record, {})).toBe(true);
    expect(matchesScope(record, { brandId: 'B1', businessUnitId: 'U1', regionId: 'R1' })).toBe(true);
    expect(matchesScope(record, { brandId: 'B2' })).toBe(false);
    expect(matchesScope(record, { businessUnitId: 'U2' })).toBe(false);
    expect(matchesScope(record, { regionId: 'R2' })).toBe(false);
    expect(matchesScope({ brandIds: ['B1'], businessUnitIds: [] }, { regionId: 'R2' })).toBe(true);
  });

  it('SC-16: holds edit rights per brand, and keeps view-only roles out', () => {
    expect(canEditListening('Brand Manager', ['BRD-002'], ['BRD-002'])).toBe(true);
    expect(canEditListening('Brand Manager', ['BRD-002'], ['BRD-004'])).toBe(false);
    /* LIST-004: a record on several brands needs all of them held (one used to be enough). */
    expect(canEditListening('Brand Manager', ['BRD-002'], ['BRD-002', 'BRD-004'])).toBe(false);
    expect(canEditListening('Brand Manager', ['BRD-002', 'BRD-004'], ['BRD-002', 'BRD-004'])).toBe(true);
    expect(canEditListening('Campaign Manager', ['BRD-002'], ['BRD-002'])).toBe(false);
    expect(canEditListening('Corporate Comms Manager', ['BRD-001'], ['BRD-001'])).toBe(false);
    expect(canRespondToEscalation('Corporate Comms Manager')).toBe(true);
    expect(canRespondToEscalation('Campaign Manager')).toBe(false);
  });

  describe('response timer', () => {
    const opened = new Date(DEMO_NOW_MS - 60 * 60_000).toISOString();
    const base = { openedAt: opened, targetMinutes: 90, clockOffsetMinutes: 0 };

    it('runs against the demo clock and turns red past the target', () => {
      expect(responseTimer(base)).toMatchObject({ state: 'inside', red: false, label: '30m left' });
      expect(responseTimer({ ...base, targetMinutes: 60 }).red).toBe(false);
      expect(responseTimer({ ...base, targetMinutes: 30 })).toMatchObject({
        state: 'breached',
        red: true,
        label: '30m over target',
      });
    });

    it('counts time the presenter added, and takes the demo clock from the record', () => {
      const moved = { ...base, clockOffsetMinutes: 60 };
      expect(responseTimer(moved)).toMatchObject({ state: 'breached', red: true });
      expect(Date.parse(escalationClock(moved))).toBe(DEMO_NOW_MS + 60 * 60_000);
    });

    it('stops at the response, staying red if the response was late', () => {
      const at = (minutes: number) => new Date(Date.parse(opened) + minutes * 60_000).toISOString();
      expect(responseTimer({ ...base, respondedAt: at(30) })).toMatchObject({ state: 'met', red: false });
      expect(responseTimer({ ...base, respondedAt: at(120) })).toMatchObject({ state: 'met-late', red: true });
    });
  });

  it('owes no notice for a response made in time, and reads past the active scope', () => {
    const [breached] = seed.escalations;
    const answered = { ...breached, respondedAt: breached.openedAt };
    expect(breachNoticesDue([answered], [])).toEqual([]);
    expect(breachNoticesDue([breached], [{ id: 'NTF-001' }])).toHaveLength(1);
  });

  it('a flagged post gets the same route and a fresh timer', () => {
    const post = seed.posts.find((p) => !p.crisis);
    if (!post) throw new Error('no post');
    const escalation = buildEscalation({
      id: 'LES-900',
      title: 'Flagged',
      posts: [post],
      brandId: post.brandIds[0],
      brandName: 'Brand',
      businessUnitIds: post.businessUnitIds,
      ownerStakeholderId: 'STK-002',
    });
    expect(escalation).toMatchObject({
      routedTo: ROUTED_TEAM,
      postIds: [post.id],
      regionId: post.regionId,
      targetMinutes: DEFAULT_RESPONSE_TARGET_MINUTES,
      openedAt: DEMO_NOW_ISO,
    });
    expect(responseTimer(escalation).state).toBe('inside');
    expect(unroutedCrisisPosts([{ ...post, crisis: true }], [escalation])).toEqual([]);
    expect(unroutedCrisisPosts([{ ...post, crisis: true }], [])).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

interface StoreView {
  notifications: Notification[];
  queries: ListeningQuery[];
  published: PublishedSummary[];
  deliveries: AlertDelivery[];
  escalations: Escalation[];
}

describe('M3.4 page', () => {
  const seed = getListeningSeed();
  let view: StoreView;

  function Probe() {
    view = {
      notifications: useCollection<Notification>('notifications', getSeedDB().notifications).records,
      queries: useCollection<ListeningQuery>('listening.queries', seed.queries).records,
      published: useCollection<PublishedSummary>('listening.publishedSummaries', seed.publishedSummaries).records,
      deliveries: useCollection<AlertDelivery>('listening.alertDeliveries', seed.alertDeliveries).records,
      escalations: useCollection<Escalation>('listening.escalations', seed.escalations).records,
    };
    return null;
  }

  const tree = (path: string): ReactNode =>
    h(
      StrictMode,
      null,
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(ListeningBreachWatcher), h(ListeningPage), h(Probe), h(ListeningControls)))),
      ),
    );

  const mount = (path: string, role: AppRole = 'CMO') => {
    localStorage.setItem('marcomm-role', role);
    return render(tree(path) as never);
  };

  /* LIST-003: a crisis escalation's watcher gets its own copy ("-W-"); these count the owner's. */
  const notices = () => view.notifications.filter((n) => n.id.startsWith('NTF-LST-') && !n.id.includes('-W-'));
  const timers = () => screen.getAllByTestId('escalation-timer');

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('FR-3.4.05: creates the breach notification once, across renders and a remount', () => {
    const { rerender, unmount } = mount('/listening?tab=escalations');
    expect(notices().map((n) => n.id)).toEqual([breachNoticeId('LES-001')]);
    const owner = seed.escalations[0].ownerStakeholderId;
    expect(notices()[0].recipientStakeholderId).toBe(owner);

    for (let i = 0; i < 3; i += 1) rerender(tree('/listening?tab=escalations') as never);
    expect(notices()).toHaveLength(1);

    unmount();
    mount('/listening?tab=escalations');
    expect(notices()).toHaveLength(1);
  });

  it('FR-3.4.05: shows the breached timer red and the other not', () => {
    mount('/listening?tab=escalations');
    const [breached, inside] = timers();
    expect(breached).toHaveAttribute('data-red', 'true');
    expect(breached.className).toContain('text-destructive');
    expect(inside).toHaveAttribute('data-red', 'false');
    expect(inside.className).not.toContain('text-destructive');
  });

  it('FR-3.4.05: turns red and notifies once when simulated time passes the target', () => {
    mount('/listening?tab=escalations');
    /* ADMIN-002: the timer moves from Administration > Demo controls. */
    const card = screen.getAllByTestId('escalation-card')[1];
    const target = seed.escalations.find((e) => e.id === card.getAttribute('data-row-id'));
    const group = within(screen.getByRole('group', { name: 'Social listening' }));
    fireEvent.keyDown(group.getByRole('combobox', { name: 'Escalation' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: target?.title }));
    const step = () => {
      fireEvent.click(group.getByRole('button', { name: /Simulate 30 minutes/ }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Move' }));
    };

    step();
    step();
    expect(timers()[1]).toHaveAttribute('data-red', 'false');
    expect(notices()).toHaveLength(1);

    step();
    expect(timers()[1]).toHaveAttribute('data-red', 'true');
    expect(notices().map((n) => n.id).sort()).toEqual([breachNoticeId('LES-001'), breachNoticeId('LES-002')]);

    step();
    expect(notices()).toHaveLength(2);
  });

  it('FR-3.4.05: recording a response stops an open timer', () => {
    mount('/listening?tab=escalations');
    const card = screen.getAllByTestId('escalation-card')[1];
    fireEvent.click(within(card).getByRole('button', { name: 'Record response' }));
    /* LIST-005: the response needs its words before it is recorded. */
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record response' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write the response before recording it.');
    fireEvent.change(within(dialog).getByLabelText('Response text (required)'), { target: { value: 'Statement issued to the press desk.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record response' }));
    expect(within(card).getByText('Responded in time')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Record response' })).toBeNull();
  });

  it('FR-3.4.05: links to the crisis center rather than rebuilding it', () => {
    holdEveryBrand('Corporate Comms Manager');
    mount('/listening?tab=escalations', 'Corporate Comms Manager');
    const links = screen.getAllByRole('link', { name: /crisis center/ });
    expect(links[0]).toHaveAttribute('href', '/governance');
  });

  it('FR-3.4.05: says so instead of linking for a role that cannot open Governance', () => {
    /* GOV-001 opened Governance to the PR Manager, and GOV-004 (decision) to the Campaign
       Manager and the Brand Manager, so the role without it is now the Social Media Manager. */
    mount('/listening?tab=escalations', 'Social Media Manager' as AppRole);
    expect(screen.queryByRole('link', { name: /crisis center/ })).toBeNull();
  });

  it('FR-3.4.01: refuses to save without include terms, keeps the entry, then saves', () => {
    mount('/listening?tab=queries');
    const before = view.queries.length;
    fireEvent.click(screen.getByRole('button', { name: 'New query' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Test query' } });
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save query' }));

    expect(within(dialog).getByText(/Add at least one include term/)).toBeInTheDocument();
    expect(view.queries).toHaveLength(before);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Test query');

    fireEvent.change(within(dialog).getByLabelText('Include terms'), { target: { value: seed.queries[0].includeTerms[0] } });
    expect(within(dialog).getByTestId('volume-preview').textContent).toMatch(/\d+ in the last 30 days/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save query' }));
    expect(view.queries).toHaveLength(before + 1);
    expect(view.queries[0].name).toBe('Test query');
  });

  it('FR-3.4.01: asks for the name to be typed before deleting a query with rules', () => {
    mount('/listening?tab=queries');
    const query = seed.queries.find((q) => seed.alertRules.some((r) => r.queryId === q.id)) as ListeningQuery;
    fireEvent.click(screen.getByRole('button', { name: `Delete ${query.name}` }));
    const dialog = screen.getByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Type the name to confirm'), { target: { value: query.name } });
    expect(confirm).toBeEnabled();
  });

  it('sorts the query list by name, type and volume, both ways', () => {
    mount('/listening?tab=queries');
    const names = () => screen.getAllByRole('button', { name: /^Edit / }).map((b) => b.getAttribute('aria-label'));
    const ascending = [...seed.queries]
      .sort((x, y) => x.name.localeCompare(y.name, 'en-US'))
      .map((q) => `Edit ${q.name}`);
    expect(names()).toEqual(ascending);

    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()).toEqual([...ascending].reverse());

    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
    const typeOf = (label: string | null) => seed.queries.find((q) => `Edit ${q.name}` === label)?.kind;
    const sortedTypes = names().map(typeOf);
    expect(sortedTypes[0]).not.toBe(sortedTypes[sortedTypes.length - 1]);

    fireEvent.click(screen.getByRole('button', { name: /^Posts, 30 days/ }));
    const volume = (label: string | null) => {
      const query = seed.queries.find((q) => `Edit ${q.name}` === label) as ListeningQuery;
      return postsForQuery(seed.posts, query).length;
    };
    const volumes = names().map(volume);
    expect(volumes).toEqual([...volumes].sort((x, y) => x - y));
  });

  it('hides editing from a view-only role', () => {
    mount('/listening?tab=queries', 'Campaign Manager');
    expect(screen.queryByRole('button', { name: 'New query' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  });

  it('SC-16: offers a brand manager edits on their own brand only', () => {
    const db = getSeedDB();
    const mine = db.stakeholders.find((s) => s.role === 'Brand Manager')?.brandIds ?? [];
    const own = seed.queries.find((q) => q.brandIds.every((id) => mine.includes(id))) as ListeningQuery;
    const other = seed.queries.find((q) => !q.brandIds.some((id) => mine.includes(id))) as ListeningQuery;
    mount('/listening?tab=queries', 'Brand Manager');
    expect(screen.getByRole('button', { name: `Edit ${own.name}` })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Edit ${other.name}` })).toBeNull();
  });

  it('FR-3.4.02: the count selected on the dashboard equals the posts listed', () => {
    mount('/listening?tab=dashboard');
    const counts = screen.getAllByRole('button', { name: /^\d+ posts, / });
    expect(counts.length).toBeGreaterThan(30);
    for (const button of [counts[0], counts[1], counts[3], counts[counts.length - 1]]) {
      const shown = Number(button.textContent);
      fireEvent.click(button);
      expect(screen.queryAllByTestId('drill-post')).toHaveLength(shown);
      expect(screen.getByTestId('drill-summary').textContent).toContain(`Chart count ${shown}.`);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    }
  });

  it('FR-3.4.02: clicking a point on a chart opens the posts behind that point', () => {
    const { container } = mount('/listening?tab=dashboard');
    const dots = container.querySelectorAll('.recharts-line-dots g.cursor-pointer');
    const days = LISTENING_WINDOW_DAYS;
    /* One line on the volume chart, then three on the sentiment chart. */
    expect(dots).toHaveLength(days * 4);

    const live = postsMatchingAny(seed.posts, seed.queries);
    const lastDay = windowDates().at(-1) as string;
    const check = (dotIndex: number, series: ChartSeries) => {
      const expected = postsAtPoint(live, lastDay, series).length;
      fireEvent.click(dots[dotIndex]);
      expect(screen.queryAllByTestId('drill-post'), series.id).toHaveLength(expected);
      expect(screen.getByTestId('drill-summary').textContent).toContain(`Chart count ${expected}.`);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    };
    check(days - 1, TOTAL_SERIES);
    check(days * 2 - 1, SENTIMENT_SERIES[0]);
    check(days * 4 - 1, SENTIMENT_SERIES[2]);
  });

  it('FR-3.4.02: count and drill-down still agree with a filter on', () => {
    const query = seed.queries.find((q) => q.kind === 'competitor') as ListeningQuery;
    mount(dashboardLink(query.id));
    const live = postsMatchingAny(seed.posts, seed.queries);
    const day = windowDates().find((date) => {
      const all = postsAtPoint(live, date, TOTAL_SERIES).length;
      return all > postsAtPoint(postsForQuery(live, query), date, TOTAL_SERIES).length;
    }) as string;
    const inQuery = postsAtPoint(postsForQuery(live, query), day, TOTAL_SERIES);
    /* The unfiltered day is bigger, so a list that ignored the filter would show. */
    expect(postsAtPoint(live, day, TOTAL_SERIES).length).toBeGreaterThan(inQuery.length);

    const label = `${inQuery.length} posts, All posts, ${fmtDateShort(day)}`;
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(screen.queryAllByTestId('drill-post')).toHaveLength(inQuery.length);
    expect(screen.getByTestId('drill-summary').textContent).toContain(`Chart count ${inQuery.length}.`);
  });

  it('FR-3.4.02: an alert link opens the dashboard on its query', () => {
    const query = seed.queries[0];
    mount(dashboardLink(query.id));
    const expected = postsForQuery(postsMatchingAny(seed.posts, seed.queries), query).length;
    expect(screen.getByText('Posts').closest('div')?.parentElement?.textContent).toContain(String(expected));
  });

  it('FR-3.4.05: a post flagged from the drill-down reaches corporate communications', () => {
    mount('/listening?tab=dashboard');
    const today = screen.getAllByRole('button', { name: /^\d+ posts, All posts/ })[0];
    fireEvent.click(today);
    const flag = screen.getAllByRole('button', { name: 'Flag as crisis' })[0];
    const before = screen.getAllByText(/Routed to corporate communications/).length;
    const [escalationsBefore, deliveriesBefore] = [view.escalations.length, view.deliveries.length];
    fireEvent.click(flag);
    expect(screen.getAllByText(/Routed to corporate communications/)).toHaveLength(before + 1);

    expect(view.escalations).toHaveLength(escalationsBefore + 1);
    const [escalation] = view.escalations;
    expect(escalation.routedTo).toBe(ROUTED_TEAM);
    expect(responseTimer(escalation).state).toBe('inside');

    /* The alert travels with it, as a logged and labelled simulated delivery. */
    expect(view.deliveries).toHaveLength(deliveriesBefore + 1);
    expect(view.deliveries[0]).toMatchObject({ kind: 'escalation', escalationId: escalation.id, simulated: true });
  });

  it('FR-3.4.03: Send test alert writes a simulated delivery log entry', () => {
    mount('/listening?tab=alerts');
    const before = screen.getAllByTestId('delivery-row').length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Send test alert' })[0]);
    const rows = screen.getAllByTestId('delivery-row');
    expect(rows).toHaveLength(before + 1);
    expect(within(rows[0]).getByText('Simulated')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Within 5 min')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'Open dashboard' })).toHaveAttribute(
      'href',
      dashboardLink(seed.alertRules[0].queryId),
    );
  });

  it('FR-3.4.03: labels every destination simulated and flags a crossed rule', () => {
    mount('/listening?tab=alerts');
    const rows = screen.getAllByTestId('rule-row');
    for (const row of rows) expect(within(row).getByText('Simulated')).toBeInTheDocument();
    expect(screen.getAllByText('Threshold crossed').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Within threshold').length).toBeGreaterThan(0);
  });

  it('FR-3.4.04: publishing an edited summary writes a dated record', () => {
    mount('/listening?tab=summary');
    const before = view.published.length;
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Edited for the source log.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish to market intelligence' }));
    expect(view.published).toHaveLength(before + 1);
    expect(view.published[0]).toMatchObject({ narrative: 'Edited for the source log.', publishedDate: TODAY });
    expect(screen.getAllByTestId('published-summary')).toHaveLength(before + 1);
  });

  it('FR-3.4.04: will not publish a blank summary', () => {
    mount('/listening?tab=summary');
    const before = view.published.length;
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish to market intelligence' }));
    expect(screen.getByText('Write the summary before publishing it.')).toBeInTheDocument();
    expect(view.published).toHaveLength(before);
    act(() => undefined);
  });
});
