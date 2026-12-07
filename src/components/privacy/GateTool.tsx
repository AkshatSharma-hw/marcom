/**
 * FR-X1.03 and SC-12. Asks the same `consentDecision` a send, a sync and an ad
 * upload ask, for any person, brand, channel and market. It reads and writes
 * nothing else, so trying it leaves no trace in the enforcement log.
 */

import { useMemo, useState } from "react";

import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { CONSENT_CHANNELS, consentDecision, type ConsentChannel, type ConsentQuery } from "@/data/enterprise/customerData";
import { consentBasis, consentState, gateDryRun, gateExamples, personName } from "@/data/enterprise/privacy";
import { fmtDate } from "@/lib/format";
import { GateBadge } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

export function GateTool({ env }: { env: PrivacyEnv }) {
  const { input, names, brandIds, marketIds, db } = env;
  const people = input.individuals.filter((p) => !p.anonymised && marketIds.includes(p.regionId));
  const first = env.scopedPeople[0] ?? people[0];
  const firstBrand = input.relationships.find((r) => r.individualId === first?.id)?.brandId;
  const [query, setQuery] = useState<ConsentQuery>({
    individualId: first?.id ?? "",
    brandId: firstBrand && brandIds.includes(firstBrand) ? firstBrand : brandIds[0] ?? "",
    channel: "email",
    market: first?.regionId ?? marketIds[0] ?? "",
  });
  const change = (patch: Partial<ConsentQuery>) => setQuery((q) => ({ ...q, ...patch }));

  const pickPerson = (individualId: string) => {
    const person = input.individuals.find((p) => p.id === individualId);
    const held = input.relationships.find((r) => r.individualId === individualId && brandIds.includes(r.brandId));
    change({ individualId, market: person?.regionId ?? query.market, brandId: held?.brandId ?? query.brandId });
  };

  const examples = useMemo(() => gateExamples(input, brandIds, marketIds), [input, brandIds, marketIds]);
  const ready = query.individualId && query.brandId && query.market;
  const decision = ready ? consentDecision(query, input.consent, input.notices, input.relationships) : null;
  const record = input.consent.find((r) => r.id === decision?.recordId);
  const notice = input.notices.find((n) => n.id === record?.noticeId);
  const dryRun = ready ? gateDryRun(query.brandId, query.channel, query.market, input) : null;

  return (
    <Card>
      <CardHeading
        title="Try the gate"
        beside={
          <>
            <ExternalDataLabel feed="x1-consent-records" compact />
          </>
        }
        description="Pick a person, brand, channel and market to see what a send, a sync or an ad upload would be told. This changes nothing and logs nothing."
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <PickList
            label="Person"
            value={query.individualId}
            onChange={pickPerson}
            options={people.map((p) => ({ value: p.id, label: personName(p) }))}
          />
          <PickList
            label="Brand"
            value={query.brandId}
            onChange={(brandId) => change({ brandId })}
            options={brandIds.map((id) => ({ value: id, label: names.brandName(id) }))}
          />
          <PickList
            label="Channel"
            value={query.channel}
            onChange={(channel) => change({ channel: channel as ConsentChannel })}
            options={CONSENT_CHANNELS.map((c) => ({ value: c, label: c }))}
          />
          <PickList
            label="Market"
            value={query.market}
            onChange={(market) => change({ market })}
            options={db.regions.filter((r) => marketIds.includes(r.id)).map((r) => ({ value: r.id, label: r.name }))}
          />
        </div>

        {examples.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Load a case:
            {examples.map((example) => (
              <Button key={example.label} size="sm" variant="outline" className="h-7" onClick={() => setQuery(example.query)}>
                {example.label}
              </Button>
            ))}
          </div>
        )}

        {decision && (
          <div className="space-y-1 rounded-md border p-3 text-sm" data-testid="gate-result">
            <div className="flex flex-wrap items-center gap-2">
              <GateBadge allowed={decision.allowed} />
              <span>{decision.reason}</span>
            </div>
            {record && (
              <p className="text-xs text-muted-foreground">
                Read from {record.id}: {consentState(record).toLowerCase()} for {names.brandName(record.brandId)}, source {record.source || "none"}, dated {fmtDate(record.date)}, {notice?.name ?? record.noticeId} v{record.noticeVersion}.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Basis: {consentBasis(query, input.relationships, names)}.</p>
            {dryRun && dryRun.checked > 0 && (
              <p className="text-xs text-muted-foreground" data-testid="gate-dry-run">
                The whole {names.brandName(query.brandId)} list in {names.marketName(query.market)} on {query.channel}: {dryRun.checked} checked, {dryRun.removed} would be removed.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
