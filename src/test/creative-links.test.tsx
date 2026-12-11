/**
 * The links between wave 5 modules that live outside any one module's page: a
 * creative decision shown on its asset, and a campaign warned about an asset it
 * can no longer use.
 */

import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';

import { AssetDecisions } from '@/components/dam/AssetDecisions';
import { CampaignAssetWarnings } from '@/components/marcomm/CampaignAssetWarnings';
import { getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import type { CreativeAsset } from '@/data/enterprise/creative';
import { buildUsageIndex, campaignAssetWarnings } from '@/data/enterprise/dam';
import { getSeedDB } from '@/data/seed';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { DataProvider } from '@/store/DataProvider';

const db = getSeedDB();
const assets = getChannelCreativeSeed().assets;

function wrap(children: ReactNode) {
  return render(
    <MemoryRouter>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>{children}</DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

describe('a creative decision on its asset', () => {
  beforeEach(() => localStorage.clear());

  const decided: CreativeAsset = {
    ...assets[0],
    creativeDecisions: [
      {
        briefId: 'BRF-003',
        briefTitle: 'Launch brief',
        conceptId: 'CON-002',
        conceptHeadline: 'More of what you love',
        reason: 'Clear winner on purchase intent.',
        approverStakeholderId: db.stakeholders[0].id,
        decidedOn: '2026-08-13',
      },
    ],
  };

  it('FR-6.1.05: shows the concept, reason and approver, and links back to the brief', () => {
    wrap(<AssetDecisions asset={decided} />);
    expect(screen.getByText('More of what you love')).toBeInTheDocument();
    expect(screen.getByText('Clear winner on purchase intent.')).toBeInTheDocument();
    expect(screen.getByTestId('asset-decisions')).toHaveTextContent(db.stakeholders[0].name);
    expect(screen.getByRole('link', { name: 'Launch brief' })).toHaveAttribute('href', '/creative?brief=BRF-003');
  });

  it('shows nothing for an asset with no decision', () => {
    wrap(<AssetDecisions asset={assets[0] as ManagedAsset} />);
    expect(screen.queryByTestId('asset-decisions')).toBeNull();
  });
});

describe('a campaign using an asset it can no longer run', () => {
  beforeEach(() => localStorage.clear());

  const index = buildUsageIndex(db);
  const affected = db.campaigns.find((c) => campaignAssetWarnings(c.id, assets, index).length > 0);
  const clear = db.campaigns.find((c) => campaignAssetWarnings(c.id, assets, index).length === 0);

  it('FR-6.3.05: warns on the campaign, naming the asset', () => {
    if (!affected) throw new Error('the seed needs a campaign using an expired asset');
    wrap(<CampaignAssetWarnings campaignId={affected.id} />);
    const [first] = campaignAssetWarnings(affected.id, assets, index);
    expect(screen.getByTestId('campaign-asset-warnings')).toHaveTextContent(first.assetName);
  });

  it('stays silent for a campaign with nothing wrong', () => {
    if (!clear) throw new Error('the seed needs a campaign with no warnings');
    wrap(<CampaignAssetWarnings campaignId={clear.id} />);
    expect(screen.queryByTestId('campaign-asset-warnings')).toBeNull();
  });
});
