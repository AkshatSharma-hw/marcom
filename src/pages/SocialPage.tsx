/**
 * M7.4 Social Publishing and Community. Every rule lives in
 * `src/data/enterprise/social.ts`; this page holds the URL state and hands each
 * tab its reads. Nothing here reaches a network: a post is a local record.
 */

import { useSearchParams } from "react-router-dom";
import { PenLine } from "lucide-react";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { SimulatedChip } from "@/components/programs/shared";
import { AccountsTab } from "@/components/social/AccountsTab";
import { CalendarTab } from "@/components/social/CalendarTab";
import { ComposerTab } from "@/components/social/ComposerTab";
import { DisclosuresTab } from "@/components/social/DisclosuresTab";
import { InboxTab } from "@/components/social/InboxTab";
import { ReportTab } from "@/components/social/ReportTab";
import { useSocialEnv } from "@/components/social/useSocialEnv";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { composerAccounts, defaultInbox, disclosureQueue, hasInbox, inboxState, socialRoleNote } from "@/data/enterprise/social";

const TABS = ["calendar", "composer", "inbox", "disclosures", "report", "accounts"] as const;
/* The blueprint keeps agencies to assigned work: no KPIs, audiences or crisis routes. */
const AGENCY_TABS: readonly TabId[] = ["calendar", "composer"];
type TabId = (typeof TABS)[number];

function SocialContent() {
  const env = useSocialEnv();
  const [params, setParams] = useSearchParams();

  /* SOC-011: no inbox tab for a writer with no reply right. */
  const allowed: readonly TabId[] = env.agency ? AGENCY_TABS : TABS.filter((t) => t !== "inbox" || hasInbox(env.role));
  const raw = params.get("tab") as TabId | null;
  const tab: TabId = raw && allowed.includes(raw) ? raw : "calendar";
  const postId = params.get("post") ?? "";

  const go = (next: string, post = "") => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    if (post) updated.set("post", post);
    else updated.delete("post");
    setParams(updated, { replace: true });
  };
  const openCalendar = () => go("calendar");

  const open = defaultInbox(env.scopedInbox, env.actor.id).filter((i) => inboxState(i) === "Open").length;
  const toReview = disclosureQueue(env.scopedPosts).filter((p) => p.disclosureReview === "Awaiting review").length;
  const mayCompose = composerAccounts(env.scopedAccounts, env.actor, env.agency, env.db.campaigns).length > 0;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Social publishing"
        description={`Scope: ${env.scopeLabel}${env.agency?.agencyName ? `. Assigned campaigns of ${env.agency.agencyName} only` : ""}`}
        actions={
          <div className="flex items-center gap-2">
            <SimulatedChip>Simulated: nothing is posted</SimulatedChip>
            {mayCompose && (
              <Button size="sm" onClick={() => go("composer")}>
                <PenLine className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New post
              </Button>
            )}
          </div>
        }
      />
      <p data-page-info className="text-xs text-muted-foreground" data-testid="social-role-note">{socialRoleNote(env.role)}</p>
      {/* Agencies see the calendar and composer only, where nothing comes in from a network. */}
      {!env.agency && <ExternalSourcesStrip module="M7.4" />}

      <Tabs value={tab} onValueChange={(value) => go(value)}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="calendar">Calendar</TabsTrigger>
          <TabsTrigger value="composer">Composer</TabsTrigger>
          {!env.agency && (
            <>
              {allowed.includes("inbox") && <TabsTrigger value="inbox">Inbox ({open})</TabsTrigger>}
              <TabsTrigger value="disclosures">Disclosures ({toReview})</TabsTrigger>
              <TabsTrigger value="report">Engagement report</TabsTrigger>
              <TabsTrigger value="accounts">Accounts</TabsTrigger>
            </>
          )}
        </TabsList>
        <TabsContent value="calendar"><CalendarTab env={env} onEdit={(post) => go("composer", post)} /></TabsContent>
        <TabsContent value="composer"><ComposerTab key={postId || "new"} env={env} postId={postId} onDone={openCalendar} /></TabsContent>
        {!env.agency && (
          <>
            {allowed.includes("inbox") && <TabsContent value="inbox"><InboxTab env={env} onOpenCalendar={openCalendar} /></TabsContent>}
            <TabsContent value="disclosures"><DisclosuresTab env={env} onOpenCalendar={openCalendar} /></TabsContent>
            <TabsContent value="report"><ReportTab env={env} onOpenCalendar={openCalendar} /></TabsContent>
            <TabsContent value="accounts"><AccountsTab env={env} onOpenCalendar={openCalendar} /></TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

export default function SocialPage() {
  return (
    <ErrorBoundary>
      <SocialContent />
    </ErrorBoundary>
  );
}
