/** FR-7.2.02. Routing rules, their 30 day counts and conflicts, and the leads they route. */

import { useMemo, useState } from "react";
import { Pencil, Plus, Route, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ROUTING_WINDOW_DAYS, contactView, ruleConflicts, wouldHaveRouted,
  type Lead, type RoutingRule,
} from "@/data/enterprise/automation";
import type { Individual } from "@/data/enterprise/customerData";
import { plural } from "@/lib/format";
import { OpenRowButton } from "./detailKit";
import { LeadDetailSheet } from "./LeadDetailSheet";
import { RuleDialog } from "./RuleDialog";
import { LeadName, MaskedValue, Note, SlaBadge, StageBadge, WarningNote } from "./shared";
import type { AutomationEnv } from "./useAutomationEnv";

interface LeadRow {
  id: string;
  lead: Lead;
  person: Individual;
}

function DeleteRuleDialog(props: { env: AutomationEnv; rule: RoutingRule; onClose: () => void }) {
  const { env, rule, onClose } = props;
  const [typed, setTyped] = useState("");
  const linked = env.leads.records.filter((l) => l.ruleId === rule.id);
  const blocked = linked.length > 0 && typed !== rule.name;

  const remove = () => {
    if (blocked) return;
    env.rules.removeFrom(rule.id);
    if (!env.held) toast.success(`${rule.name} deleted`);
    onClose();
  };

  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {rule.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {linked.length > 0
              ? `${plural(linked.length, "lead")} routed by this rule keep their owner. Type the rule name to confirm.`
              : "No lead was routed by this rule."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {linked.length > 0 && (
          <div className="space-y-2">
            <ul className="max-h-32 list-disc overflow-y-auto pl-4 text-xs">
              {linked.map((l) => <li key={l.id}>{env.person(l.individualId)?.name ?? l.id}, {env.accountName(l.accountId)}</li>)}
            </ul>
            <Input aria-label="Type the rule name" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={blocked} onClick={remove}>Delete rule</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function RoutingTab({ env, onOpenTab }: { env: AutomationEnv; onOpenTab: (tab: string) => void }) {
  const [editing, setEditing] = useState<RoutingRule | "new" | null>(null);
  const [deleting, setDeleting] = useState<RoutingRule | null>(null);
  const [openLeadId, setOpenLeadId] = useState("");
  const { scopedRules, scopedLeads, scopedSlaRows, nowMs } = env;
  const all = env.leads.records;
  const conflicts = useMemo(() => ruleConflicts(scopedRules, all, nowMs), [scopedRules, all, nowMs]);
  const slaOf = (leadId: string) => scopedSlaRows.find((r) => r.id === leadId)?.status.state;
  const nameOf = (id: string) => env.ruleName(id);
  const routed = (r: RoutingRule) => wouldHaveRouted(r, all, nowMs);
  const inConflict = (r: RoutingRule) => conflicts.some((c) => c.ruleIds.includes(r.id));

  if (!env.showsLeads) {
    return (
      <EmptyState
        className="mt-2"
        icon={Route}
        title="Lead routing is for B2B and mixed brands"
        hint="This scope holds only B2C brands, which run on lifecycle, subscription and win-back triggers."
        action={{ label: "Open triggers", onClick: () => onOpenTab("triggers") }}
      />
    );
  }

  const ruleColumns: Column<RoutingRule>[] = [
    { key: "priority", label: "Priority", right: true, sort: (r) => r.priority, csv: (r) => r.priority, cell: (r) => r.priority },
    { key: "name", label: "Rule", sort: (r) => r.name, csv: (r) => r.name, cell: (r) => r.name },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "territories", label: "Territories", csv: (r) => r.territories.join("; "), cell: (r) => r.territories.join(", ") || "Any" },
    { key: "account", label: "Account", csv: (r) => (r.accountId ? env.accountName(r.accountId) : "Any"), cell: (r) => (r.accountId ? env.accountName(r.accountId) : "Any") },
    { key: "product", label: "Product", csv: (r) => env.productName(r.productId), cell: (r) => env.productName(r.productId) },
    { key: "score", label: "Score", sort: (r) => r.minScore, csv: (r) => `${r.minScore} to ${r.maxScore}`, cell: (r) => `${r.minScore} to ${r.maxScore}` },
    { key: "owner", label: "Assigns to", csv: (r) => env.personName(r.ownerStakeholderId), cell: (r) => env.personName(r.ownerStakeholderId) },
    { key: "routed", label: `Would have routed, last ${ROUTING_WINDOW_DAYS} days`, right: true, sort: routed, csv: routed, cell: routed },
    {
      key: "state", label: "State", sort: (r) => (inConflict(r) ? "Conflict" : r.enabled ? "Enabled" : "Disabled"),
      csv: (r) => (inConflict(r) ? "Conflict" : r.enabled ? "Enabled" : "Disabled"),
      cell: (r) => {
        if (inConflict(r)) return <StatusBadge status="At risk">Conflict</StatusBadge>;
        return r.enabled ? <StatusBadge status="On track">Enabled</StatusBadge> : <StatusBadge status="Archived">Disabled</StatusBadge>;
      },
    },
    ...(env.canConfigureRouting
      ? [{
          key: "actions", label: "Actions",
          cell: (r: RoutingRule) => (
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button>
              <Button variant="ghost" size="sm" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
            </div>
          ),
        }]
      : []),
  ];

  const rows: LeadRow[] = scopedLeads.flatMap((lead) => {
    const person = env.person(lead.individualId);
    return person ? [{ id: lead.id, lead, person }] : [];
  });
  const view = (row: LeadRow) => contactView(row.person, env.role);
  const leadColumns: Column<LeadRow>[] = [
    { key: "name", label: "Lead", sort: (r) => r.person.name, csv: (r) => r.person.name, cell: (r) => <LeadName name={r.person.name} state={slaOf(r.id)} /> },
    { key: "email", label: "Email", csv: (r) => view(r).email, cell: (r) => <MaskedValue value={view(r).email} masked={view(r).masked} /> },
    { key: "phone", label: "Phone", csv: (r) => view(r).phone, cell: (r) => <MaskedValue value={view(r).phone} masked={view(r).masked} /> },
    { key: "account", label: "Account", sort: (r) => env.accountName(r.lead.accountId), csv: (r) => env.accountName(r.lead.accountId), cell: (r) => env.accountName(r.lead.accountId) },
    { key: "territory", label: "Territory", sort: (r) => r.lead.territory, csv: (r) => r.lead.territory, cell: (r) => r.lead.territory },
    { key: "score", label: "Score", right: true, sort: (r) => r.lead.score, csv: (r) => r.lead.score, cell: (r) => r.lead.score },
    { key: "stage", label: "Stage", sort: (r) => r.person.lifecycleStage, csv: (r) => r.person.lifecycleStage, cell: (r) => <StageBadge stage={r.person.lifecycleStage} /> },
    { key: "rule", label: "Routed by", sort: (r) => nameOf(r.lead.ruleId), csv: (r) => nameOf(r.lead.ruleId), cell: (r) => nameOf(r.lead.ruleId) },
    { key: "owner", label: "Sales owner", csv: (r) => env.personName(r.lead.ownerStakeholderId), cell: (r) => env.personName(r.lead.ownerStakeholderId) },
    { key: "source", label: "Source", sort: (r) => r.lead.source, csv: (r) => r.lead.source, cell: (r) => r.lead.source },
    {
      key: "sla", label: "SLA", csv: (r) => slaOf(r.id) ?? "",
      cell: (r) => {
        const state = slaOf(r.id);
        return state ? <SlaBadge state={state} /> : <span className="text-xs text-muted-foreground">No timer</span>;
      },
    },
    {
      key: "details", label: "Details",
      cell: (r) => <OpenRowButton label={`Open the route of ${r.person.name}`} onClick={() => setOpenLeadId(r.id)} />,
    },
  ];
  /* Read from the live rows by id, so the sheet follows a route or a response made behind it. */
  const openLead = rows.find((r) => r.id === openLeadId);

  const add = () => setEditing("new");
  return (
    <div className="space-y-4 pt-2">
      <Note>
        A lead routes when it becomes an MQL. Rules run in priority order, and the count on each rule is every lead
        its own criteria would have taken in the last {ROUTING_WINDOW_DAYS} days.
      </Note>
      {conflicts.map((c) => {
        const [first, second] = c.ruleIds.map((id) => nameOf(id));
        return (
          <WarningNote key={c.id} testId="rule-conflict">
            <p className="font-medium">Territory conflict: {first} and {second}</p>
            <p>
              Both cover {c.territories.join(", ")} for scores {c.scoreFrom} to {c.scoreTo}.
              {" "}{plural(c.sharedLeads, "lead")} in the last {ROUTING_WINDOW_DAYS} days matched both, and {first} takes them because it runs first.
            </p>
          </WarningNote>
        );
      })}
      <div className="space-y-2">
        <SectionHeading
          icon={<Route />}
          title="Routing rules"
          tone={conflicts.length > 0 ? "warning" : "neutral"}
          summary={`${plural(scopedRules.length, "rule")} · ${plural(conflicts.length, "conflict")}`}
        />
        <DataList
          id="automation-rules"
          rows={scopedRules}
          columns={ruleColumns}
          text={(r) => `${r.name} ${r.territories.join(" ")}`}
          statusOf={(r) => env.brandName(r.brandId)}
          statusLabel="brands"
          defaultHidden={["product"]}
          empty={
            <EmptyState
              icon={Route}
              title="Routing rules assign new MQLs to a sales owner"
              hint="No rule covers this scope yet."
              action={env.canConfigureRouting ? { label: "New rule", onClick: add } : undefined}
            />
          }
          actions={env.canConfigureRouting && (
            <Button size="sm" onClick={add}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New rule</Button>
          )}
        />
      </div>
      <div className="space-y-2">
        <SectionHeading
          icon={<Users />}
          title="Leads"
          summary={`${plural(rows.length, "lead")} · ${rows.filter((r) => r.lead.routedAt).length} routed`}
        />
        <DataList
          id="automation-leads"
          rows={rows}
          columns={leadColumns}
          text={(r) => `${view(r).searchText} ${env.accountName(r.lead.accountId)} ${r.lead.territory}`}
          statusOf={(r) => r.person.lifecycleStage}
          statusLabel="stages"
          defaultHidden={["phone", "source"]}
          empty={<EmptyState icon={Route} title="Leads come from contacts on an account" hint="No lead sits in this scope." action={{ label: "Open triggers", onClick: () => onOpenTab("triggers") }} />}
        />
      </div>
      {editing && (
        <RuleDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          rule={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && <DeleteRuleDialog env={env} rule={deleting} onClose={() => setDeleting(null)} />}
      {openLead && <LeadDetailSheet env={env} lead={openLead.lead} person={openLead.person} onClose={() => setOpenLeadId("")} />}
    </div>
  );
}
