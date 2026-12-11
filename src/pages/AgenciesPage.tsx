/**
 * X5 Partners and Agency Management: external agency partners as governed
 * participants (BLUEPRINT.md Part 5, module 18). Every rule lives in
 * `src/data/enterprise/agencies.ts`; this page holds the URL state and hands each tab
 * its reads. An Agency User cannot open this page, so its workspace is a tab on
 * /execution (`AgencyWorkspace`).
 */

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Briefcase, Plus, ShieldCheck } from "lucide-react";

import { AgencyRecordDialog } from "@/components/agencies/AgencyRecordDialog";
import { FeesTab } from "@/components/agencies/FeesTab";
import { ManagerTasksTab } from "@/components/agencies/ManagerTasksTab";
import { RenewalsTab } from "@/components/agencies/RenewalsTab";
import { RosterTab } from "@/components/agencies/RosterTab";
import { ScorecardsTab } from "@/components/agencies/ScorecardsTab";
import { useAgenciesEnv } from "@/components/agencies/useAgenciesEnv";
import { WorkloadOverview } from "@/components/agencies/WorkloadOverview";
import { AgencyCard } from "@/components/agencies/WorkloadTab";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { PageSkeleton } from "@/components/marcomm/PageSkeleton";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FOCUS_LABEL, ROLE_NOTE, TILE_FOCUS, agencyTiles, type AgencyFocus } from "@/data/enterprise/agencies";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE } from "@/lib/i18n";

const TABS = ["roster", "workload", "scorecards", "fees", "renewals", "tasks"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);
/** The dialog state for a new agency, beside the id of one being edited. */
const NEW_AGENCY = "__new";

export default function AgenciesPage() {
  return (
    <ErrorBoundary>
      <AgenciesPageContent />
    </ErrorBoundary>
  );
}

function AgenciesPageContent() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  const env = useAgenciesEnv();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<string | null>(null);
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "roster";
  const openTab = (next: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next);
    nextParams.delete("focus");
    setParams(nextParams, { replace: true });
  };
  /* AGY-001: a risk tile opens its list, filtered to what it counts. */
  const rawFocus = params.get("focus");
  const focus = (Object.keys(FOCUS_LABEL) as AgencyFocus[]).find((f) => f === rawFocus);
  const openFocus = (next: { focus: AgencyFocus; tab: string } | null) => {
    const nextParams = new URLSearchParams(params);
    if (next) {
      nextParams.set("tab", next.tab);
      nextParams.set("focus", next.focus);
    } else nextParams.delete("focus");
    setParams(nextParams, { replace: true });
  };

  /* Live, not frozen: the workload table names campaigns, and a campaign created or
     renamed at runtime was stale here while every other surface had it. */
  const { db, scopedIds } = env;
  const agencies = useMemo(
    () =>
      db.agencies
        .filter((a) => scopedIds.has(a.id))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE)),
    [db, scopedIds],
  );

  const tiles = agencyTiles({
    records: env.scoped,
    cards: env.scorecards.records,
    heldFees: env.feeRows.filter((r) => r.state === "Held").length,
  });
  const openTasks = env.scopedManagerTasks.filter((t) => t.status === "Open").length;
  const editingRecord = editing ? env.recordOf(editing) : undefined;

  return (
    <>
      {!ready ? <PageSkeleton /> : (
        <div className="space-y-4 p-6">
          <PageHeader
            title="Agencies"
            description={`External agency partners, their contracts, scorecards and fees. Scope: ${env.scopeLabel}`}
            actions={env.canAdd ? (
              /* Report R63: onboarding starts here; the new agency is under review until procurement enters its contract. */
              <Button size="sm" onClick={() => setEditing(NEW_AGENCY)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Add agency</Button>
            ) : undefined}
          />

          {/* Scoped external access callout */}
          <div data-page-info className="flex items-start gap-3 rounded-lg border border-info/20 bg-info/5 p-4">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-info" />
            <div className="text-sm">
              <span className="font-medium">Agency view.</span>{" "}
              <span className="text-muted-foreground">
                Agencies participate in the workflow through scoped external access: an
                agency user sees only the campaigns and tasks assigned to their agency and
                its approved assets, an allowlist rather than scope inheritance. Sign in as
                the Agency User role from the login picker to see the workspace this
                produces, on Campaign execution.
              </span>
            </div>
          </div>

          <p data-page-info className="text-xs text-muted-foreground">{ROLE_NOTE}</p>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.map((tile) => {
              const target = TILE_FOCUS[tile.name];
              return (
                <GovernedKpiTile
                  key={tile.name}
                  {...tile}
                  footer={target && tile.status !== "On track" ? (
                    <Button variant="link" size="sm" className="h-auto px-0 text-info" aria-label={`Show ${FOCUS_LABEL[target.focus]}`} onClick={() => openFocus(target)}>
                      Show the list
                    </Button>
                  ) : undefined}
                />
              );
            })}
          </div>

          {focus && (
            <div role="status" data-testid="agency-focus" className="flex flex-wrap items-center gap-2 rounded-md border border-info/20 bg-info/5 px-3 py-2 text-sm">
              <span className="flex-1">Showing {FOCUS_LABEL[focus]}.</span>
              <Button variant="outline" size="sm" onClick={() => openFocus(null)}>Show all</Button>
            </div>
          )}

          <Tabs value={tab} onValueChange={openTab}>
            <TabsList className="h-auto flex-wrap justify-start">
              <TabsTrigger value="roster">Roster</TabsTrigger>
              <TabsTrigger value="workload">Workload</TabsTrigger>
              <TabsTrigger value="scorecards">Scorecards</TabsTrigger>
              <TabsTrigger value="fees">Outcome fees</TabsTrigger>
              <TabsTrigger value="renewals">Renewals and exits</TabsTrigger>
              <TabsTrigger value="tasks">Manager tasks{openTasks > 0 ? ` (${openTasks})` : ""}</TabsTrigger>
            </TabsList>
            <TabsContent value="roster"><RosterTab env={env} onEdit={setEditing} focus={focus} /></TabsContent>
            <TabsContent value="workload">
              {agencies.length === 0 ? (
                <EmptyState
                  icon={Briefcase}
                  title="No agencies in this scope"
                  hint="Widen the filters in the top bar to see more agencies."
                />
              ) : (
                <div className="space-y-4">
                  <WorkloadOverview db={db} agencies={agencies} />
                  {agencies.map((agency) => <AgencyCard key={agency.id} db={db} agency={agency} />)}
                </div>
              )}
            </TabsContent>
            <TabsContent value="scorecards"><ScorecardsTab env={env} focus={focus} /></TabsContent>
            <TabsContent value="fees"><FeesTab env={env} focus={focus} /></TabsContent>
            <TabsContent value="renewals"><RenewalsTab env={env} focus={focus} onEdit={setEditing} /></TabsContent>
            <TabsContent value="tasks"><ManagerTasksTab env={env} /></TabsContent>
          </Tabs>

          {editingRecord && (
            <AgencyRecordDialog key={editingRecord.id} env={env} record={editingRecord} onClose={() => setEditing(null)} />
          )}
          {editing === NEW_AGENCY && <AgencyRecordDialog key={NEW_AGENCY} env={env} record={null} onClose={() => setEditing(null)} />}
        </div>
      )}
    </>
  );
}
