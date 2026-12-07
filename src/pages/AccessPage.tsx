/**
 * X4 Roles, views and privileges. The rules live in `src/data/enterprise/access*.ts`;
 * this page holds the tab state and hands each tab its reads.
 */

import { useSearchParams } from "react-router-dom";
import { ClipboardCheck, Download, KeyRound, ShieldOff, Users } from "lucide-react";

import { MaskingTab } from "@/components/access/MaskingTab";
import { MatrixTab } from "@/components/access/MatrixTab";
import { PeopleTab } from "@/components/access/PeopleTab";
import { ProfilesTab } from "@/components/access/ProfilesTab";
import { RequestsTab } from "@/components/access/RequestsTab";
import { ReviewTab } from "@/components/access/ReviewTab";
import { RoleChangesTab } from "@/components/access/RoleChangesTab";
import { tabsFor, useAccessEnv, type AccessEnv, type AccessTab } from "@/components/access/useAccessEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HR_ROLE, REVIEW_DEADLINE, SECURITY_ROLE } from "@/data/enterprise/accessReview";
import { fmtDateShort, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

const TAB_LABEL: Record<AccessTab, string> = {
  profiles: "Profiles",
  matrix: "Role matrix",
  people: "People and scopes",
  review: "Access review",
  requests: "Requests",
  changes: "Role changes",
  masking: "Masking",
};

/** Tiles across, by how many this role is shown. Named in full so Tailwind sees each class. */
const TILE_COLUMNS: Record<number, string> = { 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" };

/**
 * The page's headline numbers. Each tile counts only what its own tab would show this
 * reader (their team's review lines, the requests they may see), and a tile whose tab
 * the role does not have is left out, so the row never tells more than the tabs do.
 */
function AccessHeadline({ env, tabs }: { env: AccessEnv; tabs: readonly AccessTab[] }) {
  const pendingReview = env.reviewLines.filter((l) => l.decision === "Pending").length;
  const decides = env.role === HR_ROLE || env.role === SECURITY_ROLE || env.ownsMatrix;
  const requests = decides ? env.requests : env.requests.filter((r) => r.raisedBy === env.userId);
  const waiting = requests.filter((r) => r.status === "Awaiting HR" || r.status === "Awaiting security").length;
  const managers = new Set(env.profiles.map((p) => p.managerId).filter(Boolean)).size;
  const functions = new Set(env.profiles.map((p) => p.fn)).size;
  const showReview = tabs.includes("review");
  const showPeople = tabs.includes("people");
  const removed = showPeople ? env.people.filter((p) => env.isRemoved(p.id)).length : 0;
  const count = 3 + (showReview ? 1 : 0) + (showPeople ? 1 : 0);

  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", TILE_COLUMNS[count])}>
      <KpiTile
        label="People in the structure"
        value={env.profiles.length}
        icon={<Users />}
        sub={`${plural(functions, "function")} · ${managers} manage a team`}
      />
      {showReview && (
        <KpiTile
          label="Review lines pending"
          value={pendingReview}
          tone={pendingReview > 0 ? "warning" : "neutral"}
          icon={<ClipboardCheck />}
          sub={`Of ${plural(env.reviewLines.length, "line")} · closes ${fmtDateShort(REVIEW_DEADLINE)}`}
        />
      )}
      <KpiTile
        label="Requests waiting"
        value={waiting}
        tone={waiting > 0 ? "warning" : "neutral"}
        icon={<KeyRound />}
        sub={`Of ${plural(requests.length, "request")}${decides ? "" : " you raised"}, with HR or security`}
      />
      <KpiTile
        label="Export overrides"
        value={env.overrides.length}
        icon={<Download />}
        sub="Matrix cells changed from the role default"
      />
      {showPeople && (
        <KpiTile
          label="Access removed"
          value={removed}
          tone={removed > 0 ? "destructive" : "neutral"}
          alert={removed > 0}
          icon={<ShieldOff />}
          sub={`Of ${plural(env.people.length, "person", "people")} on the People and scopes tab`}
        />
      )}
    </div>
  );
}

function AccessContent() {
  const env = useAccessEnv();
  const [params, setParams] = useSearchParams();
  const tabs = tabsFor(env.role);
  const raw = params.get("tab") as AccessTab | null;
  const tab: AccessTab = raw && tabs.includes(raw) ? raw : "profiles";

  const pendingReview = env.reviewLines.filter((l) => l.decision === "Pending").length;
  const label = (id: AccessTab) => (id === "review" && pendingReview > 0 ? `${TAB_LABEL[id]} (${pendingReview})` : TAB_LABEL[id]);

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Roles & access" description={`Scope: ${env.scopeLabel}`} />
      {/* Workday data shows only on Role changes, so a role without that tab gets no strip. */}
      {tabs.includes("changes") && <ExternalSourcesStrip module="X4" />}
      <AccessHeadline env={env} tabs={tabs} />
      <Tabs
        value={tab}
        onValueChange={(next) => {
          const updated = new URLSearchParams(params);
          updated.set("tab", next);
          setParams(updated, { replace: true });
        }}
      >
        <TabsList className="h-auto flex-wrap justify-start">
          {tabs.map((id) => <TabsTrigger key={id} value={id}>{label(id)}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="profiles"><ProfilesTab env={env} /></TabsContent>
        <TabsContent value="matrix"><MatrixTab env={env} /></TabsContent>
        {tabs.includes("people") && <TabsContent value="people"><PeopleTab env={env} /></TabsContent>}
        {tabs.includes("review") && <TabsContent value="review"><ReviewTab env={env} /></TabsContent>}
        <TabsContent value="requests"><RequestsTab env={env} /></TabsContent>
        {tabs.includes("changes") && <TabsContent value="changes"><RoleChangesTab env={env} /></TabsContent>}
        <TabsContent value="masking"><MaskingTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function AccessPage() {
  return (
    <ErrorBoundary>
      <AccessContent />
    </ErrorBoundary>
  );
}
