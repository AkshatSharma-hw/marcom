/**
 * Agency record page — /agencies/:id.
 *
 * The agencies list has no URL for one agency, so an agency could not be linked,
 * bookmarked or opened in a new tab. This is that record: what it has always shown
 * sits on the Overview tab, and the X5 contract, scorecard, fees and tasks beside it.
 */

import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Briefcase } from "lucide-react";

import { AgencyOverview } from "@/components/agencies/AgencyOverview";
import { AgencyRecordDialog } from "@/components/agencies/AgencyRecordDialog";
import { CampaignTasksTab } from "@/components/agencies/CampaignTasksTab";
import { ContractTab } from "@/components/agencies/ContractTab";
import { FeesTab } from "@/components/agencies/FeesTab";
import { ScorecardsTab } from "@/components/agencies/ScorecardsTab";
import { useAgenciesEnv } from "@/components/agencies/useAgenciesEnv";
import { RecordAuditTrail } from "@/components/marcomm/RecordAuditTrail";
import {
  RecordDetailHeader,
  RecordDetailPage,
  RecordNotFound,
} from "@/components/marcomm/RecordDetail";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { agencyVisibleTo } from "@/data/enterprise/agencies";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { activitiesOf } from "@/lib/agencyWorkload";
import { useScope } from "@/lib/scope";

const TABS = ["overview", "contract", "scorecard", "fees", "tasks"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

export default function AgencyDetail() {
  const { id } = useParams<{ id: string }>();
  const env = useAgenciesEnv();
  const { db, role, actor } = env;
  const { regionId } = useScope();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);

  /* An Agency User is hard-scoped to their own agency and has no budget
     visibility (blueprint). The route is already gated by <RequireRole>, but a
     detail page is a NEW way to reach a record and must not become a way
     around the scope — so it is enforced here too rather than assumed. */
  const agencyScope = agencyScopeForRole(db, role);
  const agency = db.agencies.find((a) => a.id === id);
  const record = id ? env.recordOf(id) : undefined;

  const activities = useMemo(
    () => (agency ? activitiesOf(db, agency.id) : []),
    [db, agency],
  );

  const outOfScope =
    (agencyScope !== null && agencyScope.agencyId !== agency?.id) ||
    (agencyScope === null && record !== undefined && !agencyVisibleTo(record, actor));

  if (!agency || outOfScope) {
    return (
      <RecordNotFound
        icon={Briefcase}
        noun="agency"
        collection="agencies"
        id={id}
        backTo="/agencies"
        backLabel="agencies"
        outOfScope={agency !== undefined}
        scopeHint={agencyScope?.agencyName ?? "your agency"}
      />
    );
  }

  const rawTab = params.get("tab");
  const managed = record !== undefined && agencyScope === null;
  const tab: TabId = managed && isTab(rawTab) ? rawTab : "overview";
  const openTab = (next: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next);
    setParams(nextParams, { replace: true });
  };
  const disciplines = agency.capabilities.map((c) => c.replace(/-/g, " ")).join(" · ");

  return (
    <RecordDetailPage>
      <RecordDetailHeader
        db={db}
        entity="Agency"
        id={agency.id}
        title={record?.name ?? agency.name}
        description={disciplines || "No disciplines recorded"}
        backTo="/agencies"
        backLabel="Agencies"
      />

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {managed && (
            <>
              <TabsTrigger value="contract">Contract and scope</TabsTrigger>
              <TabsTrigger value="scorecard">Scorecard</TabsTrigger>
              <TabsTrigger value="fees">Outcome fees</TabsTrigger>
              <TabsTrigger value="tasks">Campaign tasks</TabsTrigger>
            </>
          )}
        </TabsList>
        <TabsContent value="overview" className="space-y-4">
          <AgencyOverview db={db} agency={agency} activities={activities} agencyScope={agencyScope} regionId={regionId} />
        </TabsContent>
        {managed && (
          <>
            <TabsContent value="contract"><ContractTab env={env} record={record} onEdit={() => setEditing(true)} /></TabsContent>
            <TabsContent value="scorecard"><ScorecardsTab env={env} agencyId={record.id} /></TabsContent>
            <TabsContent value="fees"><FeesTab env={env} agencyId={record.id} /></TabsContent>
            <TabsContent value="tasks"><CampaignTasksTab env={env} record={record} /></TabsContent>
          </>
        )}
      </Tabs>

      {editing && record && <AgencyRecordDialog env={env} record={record} onClose={() => setEditing(false)} />}
      <RecordAuditTrail entity="Agency" id={agency.id} />
    </RecordDetailPage>
  );
}
