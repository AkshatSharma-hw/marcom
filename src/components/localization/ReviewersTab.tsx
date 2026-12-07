/** FR-6.4.01. The reviewer map: a market with nobody on it cannot be assigned until someone is. */

import { useState } from "react";
import { toast } from "sonner";

import { LocaleChip } from "@/components/marcomm/LocaleText";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LOCAL_LEGAL_ROLE, LOCAL_MARKETING_ROLE, type LocMarket, type MarketReviewers } from "@/data/enterprise/localization";
import type { DraftErrors } from "@/data/enterprise/programs";

import type { LocalizationEnv } from "./useLocalizationEnv";

interface Row {
  id: string;
  market: LocMarket;
  region: string;
  reviewer: string;
  legal: string;
  mapped: boolean;
}

function ReviewerDialog({ env, market, row, onClose }: { env: LocalizationEnv; market: LocMarket; row?: MarketReviewers; onClose: () => void }) {
  const [reviewerId, setReviewerId] = useState(row?.reviewerId ?? "");
  const [legalId, setLegalId] = useState(row?.legalId ?? "");
  const [errors, setErrors] = useState<DraftErrors>({});
  const peopleIn = (role: string) => env.db.stakeholders.filter((s) => s.role === role).map((s) => ({ value: s.id, label: s.name }));

  const save = () => {
    const problems = env.setReviewers(market.id, reviewerId, legalId);
    if (problems) {
      setErrors(problems);
      return;
    }
    toast.success(`${market.name} can now be assigned`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Local reviewers for {market.name}</DialogTitle>
          <DialogDescription>New tasks name these people. Tasks already open keep theirs.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList id="loc-map-reviewer" label="Local reviewer" value={reviewerId} onChange={setReviewerId} error={errors.reviewerId} hint={`Held by ${LOCAL_MARKETING_ROLE}. Checks culture.`} placeholder="Choose a person" options={peopleIn(LOCAL_MARKETING_ROLE)} />
          <PickList id="loc-map-legal" label="Local legal" value={legalId} onChange={setLegalId} error={errors.legalId} hint={`Held by ${LOCAL_LEGAL_ROLE}. Checks claims and legal wording.`} placeholder="Choose a person" options={peopleIn(LOCAL_LEGAL_ROLE)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save reviewers</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewersTab({ env }: { env: LocalizationEnv }) {
  const [editing, setEditing] = useState<LocMarket | null>(null);

  const rows = env.scopedMarkets.map((market): Row => {
    const row = env.reviewers.records.find((r) => r.id === market.id);
    return {
      id: market.id,
      market,
      region: env.db.regions.find((r) => r.id === market.regionId)?.name ?? market.regionId,
      reviewer: row?.reviewerId ? env.personName(row.reviewerId) : "",
      legal: row?.legalId ? env.personName(row.legalId) : "",
      mapped: !!row?.reviewerId && !!row?.legalId,
    };
  });

  const none = <span className="text-xs text-muted-foreground">Nobody</span>;
  const columns: Column<Row>[] = [
    { key: "market", label: "Market", sort: (r) => r.market.name, csv: (r) => r.market.name, cell: (r) => <span className="flex flex-wrap items-center gap-1">{r.market.name} <LocaleChip locale={r.market.locale} className="whitespace-nowrap" /></span> },
    { key: "region", label: "Region", sort: (r) => r.region, csv: (r) => r.region, cell: (r) => r.region },
    { key: "reviewer", label: "Local reviewer", sort: (r) => r.reviewer, csv: (r) => r.reviewer, cell: (r) => r.reviewer || none },
    { key: "legal", label: "Local legal", sort: (r) => r.legal, csv: (r) => r.legal, cell: (r) => r.legal || none },
    {
      key: "state",
      label: "Assignment",
      sort: (r) => (r.mapped ? 1 : 0),
      csv: (r) => (r.mapped ? "Can be assigned" : "Blocked"),
      cell: (r) => (r.mapped ? <StatusBadge status="On track">Can be assigned</StatusBadge> : <StatusBadge status="Blocked">No local reviewer</StatusBadge>),
    },
    ...(env.canRequest
      ? [{ key: "actions", label: "Actions", cell: (r: Row) => <Button size="sm" variant="outline" aria-label={`Set reviewers for ${r.market.name}`} onClick={() => setEditing(r.market)}>Set reviewers</Button> }]
      : []),
  ];

  return (
    <Card>
      <CardHeading
        title="Reviewer map"
        description={
          <>
            A reviewer's rights stop at their brands, so where the mapped {LOCAL_MARKETING_ROLE} has no rights on a brand, local legal takes the culture check too.
          </>
        }
        className="pb-2"
      />
      <CardContent>
        <DataList id="loc-reviewers" rows={rows} columns={columns} text={(r) => `${r.market.name} ${r.region} ${r.reviewer} ${r.legal}`} empty={<p className="text-sm text-muted-foreground">No market sits in this region.</p>} />
      </CardContent>
      {editing && (
        <ReviewerDialog env={env} market={editing} row={env.reviewers.records.find((r) => r.id === editing.id)} onClose={() => setEditing(null)} />
      )}
    </Card>
  );
}
