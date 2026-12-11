/**
 * The consent gates must agree. M2.2, X1 and M7.2 all apply one rule, but each
 * reads consent through its own hook, and a withdrawal stays under the
 * merged-away id after a merge. A hook that read the raw rows would let a
 * withdrawn person through while the sync gate stopped them, so these tests go
 * through the real hooks rather than the rule alone.
 */

import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';

import { useAutomationEnv } from '@/components/automation/useAutomationEnv';
import { usePrivacyEnv } from '@/components/privacy/usePrivacyEnv';
import {
  DATA_COLLECTIONS,
  consentDecision,
  getCustomerDataSeed,
  type ConsentQuery,
  type ConsentRecord,
} from '@/data/enterprise/customerData';
import {
  CUSTOMER_COLLECTIONS,
  getCustomersSeed,
  graphConsent,
  type MergeRecord,
} from '@/data/enterprise/customers';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const seed = getCustomerDataSeed();

/* A survivor with a valid grant, and a merged-away twin who withdrew. */
const granted = seed.consent.find((r) => r.status === 'Granted' && r.source !== '');
if (!granted) throw new Error('no valid grant in the seed');
const survivorId = granted.individualId;
const twin = seed.individuals.find((p) => p.id !== survivorId);
if (!twin) throw new Error('no second person in the seed');
const mergedId = twin.id;

const withdrawal: ConsentRecord = {
  ...granted,
  id: 'CNS-TEST-WITHDRAWN',
  individualId: mergedId,
  status: 'Withdrawn',
};

const query: ConsentQuery = {
  individualId: survivorId,
  brandId: granted.brandId,
  channel: granted.channel,
  market: granted.market,
};

const merge = {
  id: 'MRG-TEST',
  survivorId,
  mergedId,
  ruleKey: 'email',
  mergedAt: '2026-08-12T10:00:00.000Z',
  mergedByStakeholderId: 'STK-001',
  status: 'Active',
} as unknown as MergeRecord;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>{children}</DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>
  );
}

function useHarness() {
  return {
    merges: useCollection<MergeRecord>(CUSTOMER_COLLECTIONS.merges, getCustomersSeed().merges),
    consent: useCollection<ConsentRecord>(DATA_COLLECTIONS.consent, seed.consent),
    privacy: usePrivacyEnv(),
    automation: useAutomationEnv(),
  };
}

describe('consent after a merge', () => {
  beforeEach(() => {
    localStorage.clear();
    /* LOGIN-003: no default person; the harness reads as the CMO it always did. */
    localStorage.setItem('marcomm-role', 'CMO');
  });

  it('the raw rows alone would let the withdrawn person through', () => {
    const decision = consentDecision(query, [...seed.consent, withdrawal], seed.notices);
    expect(decision.allowed).toBe(true);
  });

  it('the graph view stops them', () => {
    const rows = graphConsent([...seed.consent, withdrawal], [merge]);
    expect(consentDecision(query, rows, seed.notices).allowed).toBe(false);
  });

  it('X1 and M7.2 both refuse the survivor once the merge exists', () => {
    const { result } = renderHook(useHarness, { wrapper });

    act(() => {
      result.current.consent.createIn(withdrawal);
    });
    const before = result.current;
    expect(consentDecision(query, before.privacy.input.consent, seed.notices).allowed).toBe(true);
    expect(consentDecision(query, before.automation.context.consent, seed.notices).allowed).toBe(true);

    act(() => {
      result.current.merges.createIn(merge);
    });
    const after = result.current;
    const privacy = consentDecision(query, after.privacy.input.consent, seed.notices);
    const automation = consentDecision(query, after.automation.context.consent, seed.notices);
    expect(privacy.allowed).toBe(false);
    expect(automation.allowed).toBe(false);
    expect(privacy.recordId).toBe(withdrawal.id);
  });

  it('a reversed merge stops counting, so the two people stand alone again', () => {
    const reversed = { ...merge, status: 'Reversed' } as MergeRecord;
    const rows = graphConsent([...seed.consent, withdrawal], [reversed]);
    expect(consentDecision(query, rows, seed.notices).allowed).toBe(true);
  });
});
