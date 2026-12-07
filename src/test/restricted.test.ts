/**
 * The Restricted-record rule (overall requirements, section 7), as stated once in
 * src/lib/restricted.ts. The route sweep in access-sweep-restricted.test.tsx proves no
 * page shows a Restricted name; these pin the rule the pages share.
 */

import { describe, expect, it } from 'vitest';

import {
  COMMUNICATION_READ_ROLES, INCIDENT_READ_ROLES, MASKED_INCIDENT, MASKED_SUBJECT,
  communicationMasked, incidentMasked, incidentTitleFor, restrictedRedactor, subjectFor,
} from '@/lib/restricted';
import { APP_ROLES } from '@/lib/rbac';

const briefing = { classification: 'Restricted', subject: 'H1 results investor briefing' } as const;
const letter = { classification: 'Restricted', subject: 'H1 results investor briefing, follow-up letter' } as const;
const newsletter = { classification: 'Internal', subject: 'Staff newsletter' } as const;
const incident = { classification: 'Restricted', title: 'Volt battery overheating reports' } as const;
const outage = { classification: 'Internal', title: 'Website outage' } as const;
const sources = { communications: [briefing, letter, newsletter], crisisIncidents: [incident, outage] };

describe('who reads a Restricted record', () => {
  it('lets exactly four roles read a Restricted communication', () => {
    expect([...COMMUNICATION_READ_ROLES].sort()).toEqual(['CMO', 'Corporate Comms Manager', 'Executive', 'Platform Admin']);
    for (const role of APP_ROLES) {
      expect(communicationMasked(briefing, role), role).toBe(!COMMUNICATION_READ_ROLES.includes(role));
    }
  });

  it('adds the Legal/Compliance Reviewer for a Restricted incident, and no one else', () => {
    expect(INCIDENT_READ_ROLES.filter((role) => !COMMUNICATION_READ_ROLES.includes(role))).toEqual(['Legal/Compliance Reviewer']);
    expect(incidentMasked(incident, 'Legal/Compliance Reviewer')).toBe(false);
    expect(communicationMasked(briefing, 'Legal/Compliance Reviewer')).toBe(true);
    expect(incidentMasked(incident, 'Brand Manager')).toBe(true);
  });

  it('never masks a record that is not Restricted', () => {
    for (const role of APP_ROLES) {
      expect(subjectFor(newsletter, role)).toBe('Staff newsletter');
      expect(incidentTitleFor(outage, role)).toBe('Website outage');
    }
  });

  it('gives a reader the name and everyone else the mask', () => {
    expect(subjectFor(briefing, 'CMO')).toBe('H1 results investor briefing');
    expect(subjectFor(briefing, 'Campaign Manager')).toBe(MASKED_SUBJECT);
    expect(incidentTitleFor(incident, 'Executive')).toBe('Volt battery overheating reports');
    expect(incidentTitleFor(incident, 'PR Manager')).toBe(MASKED_INCIDENT);
  });
});

describe('redacting text that names a record', () => {
  it('takes an incident title out of a blocker reason', () => {
    const redact = restrictedRedactor(sources, 'Campaign Manager');
    expect(redact('paused by send freeze · Volt battery overheating reports · 7 days')).toBe(
      `paused by send freeze · ${MASKED_INCIDENT} · 7 days`,
    );
  });

  it('takes it out of an audit line and a notification, wherever it sits', () => {
    const redact = restrictedRedactor(sources, 'Brand Manager');
    expect(redact('Crisis CRI-001 (Volt battery overheating reports) declared at severity High.')).toBe(
      `Crisis CRI-001 (${MASKED_INCIDENT}) declared at severity High.`,
    );
  });

  it('replaces every occurrence, not only the first', () => {
    const redact = restrictedRedactor(sources, 'Brand Manager');
    expect(redact('H1 results investor briefing; see H1 results investor briefing')).toBe(`${MASKED_SUBJECT}; see ${MASKED_SUBJECT}`);
  });

  it('replaces a longer name whole, not the shorter name inside it', () => {
    const redact = restrictedRedactor(sources, 'Brand Manager');
    // Shortest-first would leave ", follow-up letter" on screen after the mask.
    expect(redact('Targets: H1 results investor briefing, follow-up letter')).toBe(`Targets: ${MASKED_SUBJECT}`);
  });

  it('leaves the text alone for a role that may read both', () => {
    const text = 'paused by send freeze · Volt battery overheating reports · H1 results investor briefing';
    for (const role of COMMUNICATION_READ_ROLES) expect(restrictedRedactor(sources, role)(text)).toBe(text);
  });

  it('masks only what the role may not read', () => {
    // Legal reads incidents and not communications.
    const redact = restrictedRedactor(sources, 'Legal/Compliance Reviewer');
    expect(redact('Volt battery overheating reports froze H1 results investor briefing')).toBe(
      `Volt battery overheating reports froze ${MASKED_SUBJECT}`,
    );
  });

  it('does not touch names of records that are not Restricted', () => {
    const redact = restrictedRedactor(sources, 'Brand Manager');
    expect(redact('Staff newsletter went out during the Website outage')).toBe('Staff newsletter went out during the Website outage');
  });
});
