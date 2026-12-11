/** FR-X5.01. The agency's record as it stands, on its own page. */

import { useState } from "react";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { ROLE_NOTE, servicesOf, type AgencyRecord } from "@/data/enterprise/agencies";
import { fmtDate } from "@/lib/format";
import { AgencyStatusBadge, ContractCell } from "./shared";
import type { AgenciesEnv } from "./useAgenciesEnv";

export function ContractTab({ env, record, onEdit }: { env: AgenciesEnv; record: AgencyRecord; onEdit: () => void }) {
  const dateOf = (iso: string) => (iso ? fmtDate(iso) : "None set");
  /* Report R30: a rate change waits on someone other than the person who raised it. */
  const [deciding, setDeciding] = useState<"Approved" | "Rejected" | null>(null);
  const pending = record.pendingFeeTerms;
  const mayDecide = pending !== undefined && env.rateChangeBlock(record) === null;
  const facts = [
    { label: "Contract reference", value: <ContractCell record={record} /> },
    { label: "Status", value: <AgencyStatusBadge status={record.status} /> },
    { label: "Owner", value: env.personName(record.ownerStakeholderId) },
    { label: "Services", value: servicesOf(record).join(", ") || "None recorded" },
    { label: "Major partner", value: record.majorPartner ? "Yes: the CMO decides its status" : "No" },
    { label: "Renewal date", value: dateOf(record.renewalDate) },
    { label: "Exit date", value: dateOf(record.exitDate) },
    {
      label: "Fee terms",
      value: (
        <span className="block space-y-1">
          <span className="block">{record.feeTerms}</span>
          {pending && (
            <span className="block text-xs text-muted-foreground" data-testid="rate-change-pending">
              Rate change waiting on approval by the CMO or procurement: {pending.terms}. Raised by {env.personName(pending.raisedByStakeholderId)}.
            </span>
          )}
          {mayDecide && (
            <span className="flex gap-1">
              <Button size="sm" onClick={() => setDeciding("Approved")}>Approve rate change</Button>
              <Button size="sm" variant="outline" onClick={() => setDeciding("Rejected")}>Reject rate change</Button>
            </span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <Card>
        <CardHeading
          title="Agency record"
          right={
            <>
              {env.canEdit(record) && <Button variant="outline" size="sm" onClick={onEdit}>Edit record</Button>}
            </>
          }
          className="pb-2"
        />
        <CardContent className="grid gap-x-6 gap-y-3 pb-4 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{fact.label}</div>
              <div className="mt-0.5 text-sm">{fact.value}</div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeading title="Scope by brand" className="pb-2" />
        <CardContent className="pb-4">
          <ul className="divide-y divide-border">
            {record.scope.map((line) => (
              <li key={line.brandId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                <span>{env.brandName(line.brandId)}</span>
                <span className="text-muted-foreground">{line.services.join(", ")}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
      <DecisionConfirm
        open={deciding !== null}
        verb={deciding === "Approved" ? "Approve" : "Reject"}
        object={`the rate change for ${record.name}`}
        consequence={deciding === "Approved" ? `The fee terms become: ${pending?.terms ?? ""}` : "The fee terms stay as they are, and the person who raised it reads your reason."}
        onCancel={() => setDeciding(null)}
        onConfirm={(note) => {
          if (deciding) env.decideRateChange(record, deciding, note);
          setDeciding(null);
        }}
      />
    </div>
  );
}
