/**
 * PERF-001. The ROI and cost cards for a company that sells to consumers: each live or
 * completed campaign's paid media spend, purchases, cost per purchase, CPM and ROAS, from
 * AdTech. There is no lead or acquisition column; a consumer brand has neither.
 */

import { Link } from "react-router-dom";
import { Gauge } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { Masked } from "@/components/marcomm/Masked";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CampaignMediaReturn } from "@/data/enterprise/adtech";
import type { Campaign } from "@/data/types";
import { fmtCurrency, plural } from "@/lib/format";
import { HELD_CURRENCY, fmtMoneyIn } from "@/lib/money";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CardHeading } from "./CardHeading";

export interface MediaRow {
  campaign: Campaign;
  media: CampaignMediaReturn | undefined;
}

const signedPct = (fraction: number): string => {
  const pct = Math.round(fraction * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
};
const roiTone = (roi: number): string =>
  roi >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400";
/** A price per thousand impressions, to the cent. */
const cents = (held: number): string => fmtMoneyIn(held, HELD_CURRENCY, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function CampaignLink({ campaign }: { campaign: Campaign }) {
  return (
    <Link to={`/campaigns/${campaign.id}`} className="text-sm font-medium hover:underline">
      {campaign.name}
    </Link>
  );
}

/** Media spend; the mask for a role that does not read media money. */
function Spend({ media, hidden }: { media: CampaignMediaReturn | undefined; hidden: boolean }) {
  if (!media || media.spend === 0) return <>—</>;
  return <Masked locked={hidden} value={fmtCurrency(media.spend)} />;
}

const NO_CAMPAIGNS = (
  <EmptyState
    icon={Gauge}
    title="No live or completed campaigns in scope"
    hint="Paid media returns come from AdTech's delivered spend and conversions. Widen the filters to find a measured campaign."
  />
);

export function MediaRoiCard({ rows, hidden }: { rows: readonly MediaRow[]; hidden: boolean }) {
  return (
    <Card>
      <CardHeading
        title="Estimated ROI by campaign"
        description="Sales value attributed to paid media against its delivered spend, for live and completed campaigns in scope. A campaign name opens the campaign."
        action={rows.length > 0 ? <CountChip>{plural(rows.length, "campaign")}</CountChip> : undefined}
      />
      <CardContent>
        {rows.length === 0 ? (
          NO_CAMPAIGNS
        ) : (
          <Table data-testid="media-roi-table">
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Media spend</TableHead>
                <TableHead className="text-right">Sales value</TableHead>
                <TableHead className="text-right">ROI</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ campaign, media }) => (
                <TableRow key={campaign.id} data-row-id={campaign.id}>
                  <TableCell><CampaignLink campaign={campaign} /></TableCell>
                  <TableCell><StatusBadge status={campaign.status} /></TableCell>
                  <TableCell className="text-right tabular-nums"><Spend media={media} hidden={hidden} /></TableCell>
                  <TableCell className="text-right tabular-nums">{media && media.value > 0 ? fmtCurrency(media.value) : "—"}</TableCell>
                  <TableCell className="text-right">
                    {media?.roi != null ? (
                      <span className={cn("font-medium tabular-nums", roiTone(media.roi))}>{signedPct(media.roi)}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">No paid media return yet</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function MediaCostCard({ rows, hidden }: { rows: readonly MediaRow[]; hidden: boolean }) {
  return (
    <Card>
      <CardHeading
        title="Cost metrics by campaign"
        description="Cost per purchase and per thousand impressions, and the return on what was allocated."
        action={rows.length > 0 ? <CountChip>{plural(rows.length, "campaign")}</CountChip> : undefined}
      />
      <CardContent>
        {rows.length === 0 ? (
          NO_CAMPAIGNS
        ) : (
          <div className="space-y-3">
            <Table data-testid="media-cost-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                  <TableHead className="text-right">Conversions</TableHead>
                  <TableHead className="text-right">Cost per purchase</TableHead>
                  <TableHead className="text-right">Cost per thousand impressions</TableHead>
                  <TableHead className="text-right">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ campaign, media }) => (
                  <TableRow key={campaign.id} data-row-id={campaign.id}>
                    <TableCell><CampaignLink campaign={campaign} /></TableCell>
                    <TableCell className="text-right tabular-nums"><Spend media={media} hidden={hidden} /></TableCell>
                    <TableCell className="text-right tabular-nums">{media ? media.conversions.toLocaleString(DEFAULT_LOCALE) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {media?.costPerPurchase != null ? <Masked locked={hidden} value={fmtCurrency(media.costPerPurchase)} /> : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {media?.cpm != null ? <Masked locked={hidden} value={cents(media.cpm)} /> : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{media?.roas != null ? media.roas.toFixed(1) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-xs text-muted-foreground">
              Spend is what AdTech delivered on the campaign's media lines; conversions are the purchases its tracking returned, and
              their value is the sales value Attribution credits the same lines with. ROAS is that value per unit of spend. A dash
              means the campaign has no paid media delivery yet: the ratio is left unstated rather than estimated.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
