/**
 * One lead, opened from the response timers or the lead list: what it is, and
 * its route from MQL to a sales answer, drawn from the lead's own timestamps
 * and its live timer. Read only, and it carries no contact details: the email
 * and phone stay in the grids, behind their mask.
 */

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtHours, type Lead } from "@/data/enterprise/automation";
import type { Individual } from "@/data/enterprise/customerData";
import { fmtStamp } from "@/lib/format";
import { Code, DetailSection, Fact, FactGrid } from "./detailKit";
import { SlaBadge, StageBadge } from "./shared";
import type { AutomationEnv } from "./useAutomationEnv";

const stamp = (iso: string): string => `${fmtStamp(iso)} UTC`;

export function LeadDetailSheet({ env, lead, person, onClose }: { env: AutomationEnv; lead: Lead; person: Individual; onClose: () => void }) {
  /* Only a current MQL has a timer, so a lead further along or not yet there has no row. */
  const sla = env.scopedSlaRows.find((r) => r.id === lead.id);
  const breached = sla?.status.state === "Breached";

  const steps: WorkflowStep[] = [
    {
      id: "mql",
      label: "Became an MQL",
      state: lead.mqlAt ? "done" : "upcoming",
      meta: lead.mqlAt ? stamp(lead.mqlAt) : `Score ${lead.score}`,
    },
    {
      id: "routed",
      label: "Routed to a sales owner",
      state: lead.routedAt ? "done" : lead.mqlAt ? "current" : "upcoming",
      owner: lead.routedAt ? env.personName(lead.ownerStakeholderId) : undefined,
      meta: lead.routedAt ? stamp(lead.routedAt) : undefined,
      note: lead.routedAt ? `By ${env.ruleName(lead.ruleId)}` : lead.mqlAt ? "No rule has routed this lead yet" : undefined,
    },
    {
      id: "response",
      label: "Sales response",
      state: lead.respondedAt ? "done" : !lead.routedAt ? "upcoming" : breached ? "blocked" : "current",
      meta: lead.respondedAt
        ? stamp(lead.respondedAt)
        : sla && lead.routedAt
          ? `Target ${sla.targetHours} h`
          : undefined,
      note: lead.respondedAt
        ? `${lead.responseSource}${sla?.status.state === "Answered late" ? ", after the target" : ""}`
        : sla && lead.routedAt
          ? sla.status.remainingMs >= 0
            ? `${fmtHours(sla.status.remainingMs)} left`
            : `${fmtHours(-sla.status.remainingMs)} over the target`
          : undefined,
    },
  ];

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="lead-detail">
        <SheetHeader>
          <SheetTitle>{person.name}</SheetTitle>
          <SheetDescription>
            <Code>{lead.id}</Code> · {env.accountName(lead.accountId)}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StageBadge stage={person.lifecycleStage} />
            {sla ? <SlaBadge state={sla.status.state} /> : <span className="text-xs text-muted-foreground">No timer</span>}
          </div>

          <FactGrid>
            <Fact label="Account">{env.accountName(lead.accountId)}</Fact>
            <Fact label="Brand">{env.brandName(lead.brandId)}</Fact>
            <Fact label="Territory">{lead.territory}</Fact>
            <Fact label="Region">{env.regionName(lead.regionId)}</Fact>
            <Fact label="Score"><span className="tabular-nums">{lead.score}</span></Fact>
            <Fact label="Source">{lead.source}</Fact>
            <Fact label="Product interest">{env.productName(lead.productId)}</Fact>
            <Fact label="Sales owner">{env.personName(lead.ownerStakeholderId)}</Fact>
            <Fact label="Routed by">{env.ruleName(lead.ruleId)}</Fact>
            {sla && <Fact label="Elapsed"><span className="tabular-nums">{fmtHours(sla.status.elapsedMs)}</span></Fact>}
          </FactGrid>

          <DetailSection title="From MQL to a sales answer" chip={sla ? `Target ${sla.targetHours} h` : undefined}>
            <WorkflowPreview steps={steps} label={`Route of ${person.name} from MQL to a sales answer`} orientation="vertical" />
            <p className="text-xs text-muted-foreground">Times are on the simulated clock. A response is a simulated Salesforce event.</p>
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
