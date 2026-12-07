/**
 * FR-7.1.05. A running campaign and what stands between it and closing. The button
 * goes through `transitionBlockReason`, the same gate as the campaign page.
 *
 * EXEC-013. Closing cannot be undone, so it is offered to the campaign owner and the CMO
 * (`campaignCloseRefusal`); anyone else who may change the campaign reads who it waits
 * on. Closing before the end date asks why, and the owner and the Campaign Manager are
 * told.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleSlash, FolderCheck, Layers } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BUDGET_RECONCILE_HREF, MASKED_LABEL, reviewFormHref, reviewReminderNotice, type CloseOutCheck } from "@/data/enterprise/execution";
import { canWriteReview } from "@/data/enterprise/learning";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { blockerFor } from "@/data/selectors/blockerSelectors";
import { fmtDate } from "@/lib/format";
import { CAMPAIGN_OWNER_ROLE } from "@/lib/campaignCreate";
import {
  campaignChangeRefusal,
  campaignCloseRefusal,
  campaignClosedNotices,
  closesEarly,
  earlyCloseQuestion,
  type CampaignActor,
} from "@/lib/campaignChange";
import { reasonProblem } from "@/lib/decisionConfirm";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { campaignTransitionPatch, transitionBlockReason } from "@/pages/CampaignDetail";
import type { Campaign } from "@/data/types";
import { Masked, NoneInFilter } from "./shared";
import type { ExecutionEnv, ExecutionRow } from "./useExecutionEnv";

/* The two close-out states are the words the list's own filter already uses. */
const BLOCKED = "Blocked";
const READY = "Ready to close";
type CloseOutFilter = "all" | typeof BLOCKED | typeof READY;

function Check({ check, link }: { check: CloseOutCheck; link: { to: string; label: string } }) {
  const Icon = check.met ? CheckCircle2 : CircleSlash;
  return (
    <div className="space-y-0.5 text-xs">
      <p className={check.met ? "flex gap-1 text-success" : "flex gap-1 text-destructive"}>
        <Icon className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        {check.detail}
      </p>
      {!check.met && <Link className="text-info underline" to={link.to}>{link.label}</Link>}
    </div>
  );
}

export function CloseOutTab({ env, onOpenBoard }: { env: ExecutionEnv; onOpenBoard: () => void }) {
  const [closing, setClosing] = useState<ExecutionRow | null>(null);
  const [filter, setFilter] = useState<CloseOutFilter>("all");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const { userId, currentUser } = useRole();
  const { permitted, limited } = useScope();
  const actor: CampaignActor = {
    id: userId,
    role: env.role,
    name: currentUser.name,
    brandIds: limited ? permitted.brands.map((b) => b.id) : null,
    agencyScope: env.agency,
  };
  const ownerName = (campaign: Campaign) => env.personName(campaign.ownerStakeholderId);
  const writesReviews = canWriteReview(env.role);
  /* EXEC-010: "Regional Retail Manager, India asks for the post-launch review of <campaign> (close-out blocked)". */
  const remindOwner = (campaign: Campaign) => {
    const notice = reviewReminderNotice({ campaign, askerId: userId, askerName: currentUser.name, at: DEMO_NOW_ISO });
    if (!notice) return;
    if (env.notifications.records.some((n) => n.id === notice.id)) env.notifications.updateIn(notice.id, notice);
    else env.notifications.createIn(notice);
    toast.success(`${ownerName(campaign)} is reminded`);
  };
  const closeRefusal = (campaign: Campaign) => campaignCloseRefusal(actor, campaign, ownerName(campaign));
  const mayChange = (campaign: Campaign) => campaignChangeRefusal(actor, campaign, ownerName(campaign)) === null;
  const campaignManager = env.db.stakeholders.find((s) => s.role === CAMPAIGN_OWNER_ROLE);
  /* Who a close is sent to: the owner and the Campaign Manager, never the closer. */
  const toldOf = (campaign: Campaign) =>
    [...new Set([campaign.ownerStakeholderId, campaignManager?.id ?? ""])]
      .filter((id) => id !== "" && id !== userId)
      .map((id) => env.personName(id));
  const rows = env.rows.filter((r) => r.campaign.status === "Live" || r.campaign.status === "Paused");
  const stateOf = (r: ExecutionRow): typeof BLOCKED | typeof READY => (env.closeOutOf(r.id).blocked ? BLOCKED : READY);
  const shown = filter === "all" ? rows : rows.filter((r) => stateOf(r) === filter);
  const blockedCount = rows.filter((r) => stateOf(r) === BLOCKED).length;

  const blockReason = (row: ExecutionRow) => {
    const { campaign } = row;
    return transitionBlockReason(campaign.status, "Completed", {
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      hasPendingApproval: blockerFor(env.db, "Campaign", campaign.id, campaign.status)?.approvalId !== undefined,
      closeOutBlocked: env.closeOutOf(campaign.id).blocked,
    });
  };

  const openClose = (row: ExecutionRow | null) => {
    setReason("");
    setReasonError(null);
    setClosing(row);
  };

  /** Returns false when the dialog should stay open for a reason. */
  const close = (): boolean => {
    if (!closing) return true;
    const { campaign } = closing;
    const refusal = closeRefusal(campaign) ?? blockReason(closing);
    if (refusal) {
      toast.error(`Cannot close ${campaign.name}`, { description: refusal });
      openClose(null);
      return true;
    }
    const why = reason.trim();
    const problem = reasonProblem(why, closesEarly(campaign, TODAY));
    if (problem) {
      setReasonError(problem);
      return false;
    }
    env.campaigns.updateIn(closing.id, campaignTransitionPatch(campaign, "Completed"));
    const notices = campaignClosedNotices({
      campaign,
      actor,
      reason: why,
      campaignManagerId: campaignManager?.id,
      today: TODAY,
      at: DEMO_NOW_ISO,
      seq: env.notifications.records.length,
    });
    for (const n of notices) env.notifications.createIn(n);
    toast.success(`${campaign.name} is closed`);
    openClose(null);
    return true;
  };

  const columns: Column<ExecutionRow>[] = [
    { key: "name", label: "Campaign", sort: (r) => r.campaign.name, csv: (r) => r.campaign.name, cell: (r) => <span className="font-medium">{r.campaign.name}</span> },
    { key: "status", label: "Status", sort: (r) => r.campaign.status, csv: (r) => r.campaign.status, cell: (r) => <StatusBadge status={r.campaign.status} /> },
    {
      key: "review", label: "Post-launch review",
      sort: (r) => Number(env.closeOutOf(r.id).review.met),
      csv: (r) => env.closeOutOf(r.id).review.detail,
      cell: (r) => {
        const check = env.closeOutOf(r.id).review;
        /* EXEC-010: a role that files reviews opens the form; anyone else reads who files it and can remind them. */
        if (check.met || writesReviews) return <Check check={check} link={{ to: reviewFormHref(r.id), label: "Open the review form" }} />;
        return (
          <div className="space-y-1 text-xs" data-testid="review-owner-line">
            <p className="flex gap-1 text-destructive">
              <CircleSlash className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              Post-launch review: not filed ({ownerName(r.campaign)})
            </p>
            {r.campaign.ownerStakeholderId !== userId && (
              <Button size="sm" variant="outline" className="h-7" onClick={() => remindOwner(r.campaign)}>Remind owner</Button>
            )}
          </div>
        );
      },
    },
    {
      key: "budget", label: "Final budget reconciliation",
      sort: (r) => (env.budgetVisible(r.campaign) ? Number(env.closeOutOf(r.id).budget.met) : 0),
      csv: (r) => (env.budgetVisible(r.campaign) ? env.closeOutOf(r.id).budget.detail : MASKED_LABEL),
      cell: (r) => (env.budgetVisible(r.campaign)
        ? <Check check={env.closeOutOf(r.id).budget} link={{ to: BUDGET_RECONCILE_HREF, label: "Reconcile on the budget tab" }} />
        : <Masked />),
    },
    {
      key: "close", label: "Close",
      cell: (r) => {
        const waiting = closeRefusal(r.campaign);
        if (waiting) {
          return mayChange(r.campaign)
            ? <span className="text-xs text-muted-foreground" data-testid="close-waiting">{waiting}</span>
            : <span className="text-xs text-muted-foreground">View only</span>;
        }
        const reason = blockReason(r);
        return (
          <div className="space-y-1">
            <Button size="sm" variant="outline" className="h-7" disabled={reason !== null} aria-label={`Close ${r.campaign.name}`} onClick={() => openClose(r)}>
              Close campaign
            </Button>
            {reason && (
              <p className="text-xs text-muted-foreground" data-testid="close-blocked">
                {env.closeOutOf(r.id).blocked ? "Blocked until both checks pass." : `Blocked: ${reason}.`}
              </p>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        A campaign closes once a post-launch review has been submitted and its actuals match the finance extract. A draft review does not count.
      </p>
      {/* The blocked state folds in the budget check, which an agency may not
          read, so the split is counted out only for the client's own roles. */}
      {env.agency === null && rows.length > 0 && (
        <StatusFilterCards<CloseOutFilter>
          label="Filter running campaigns by close-out state"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All running", count: rows.length, icon: <Layers /> },
            { value: BLOCKED, label: BLOCKED, count: blockedCount, tone: "destructive", icon: <CircleSlash /> },
            { value: READY, label: READY, count: rows.length - blockedCount, tone: "success", icon: <CheckCircle2 /> },
          ]}
        />
      )}
      {rows.length > 0 && shown.length === 0 ? (
        <NoneInFilter what={`running campaigns are ${filter === BLOCKED ? "blocked" : "ready to close"}`} onClear={() => setFilter("all")} />
      ) : (
        <DataList
          id="execution-closeout"
          rows={shown}
          outside={{ total: rows.length, active: filter !== "all", onClear: () => setFilter("all") }}
          columns={columns}
          text={(r) => r.campaign.name}
          statusOf={stateOf}
          statusLabel="close-out state"
          empty={<EmptyState icon={FolderCheck} title="No running campaigns to close" hint="Live and paused campaigns appear here with what they need before closing." action={{ label: "Open the board", onClick: onOpenBoard }} />}
        />
      )}
      <AlertDialog open={closing !== null} onOpenChange={(open) => !open && openClose(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close {closing?.campaign.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Completed leads only to Archived, so this cannot be reopened.
              {closing && closing.campaign.endDate > TODAY ? ` The end date moves from ${fmtDate(closing.campaign.endDate)} to ${fmtDate(TODAY)}.` : ""}
              {closing ? ` Owner: ${ownerName(closing.campaign)}.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {closing && closesEarly(closing.campaign, TODAY) && (
            <div className="space-y-1.5">
              <Label htmlFor="close-early-reason">{earlyCloseQuestion(closing.campaign)}</Label>
              <Textarea id="close-early-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
              {reasonError
                ? <p className="text-xs text-destructive">{reasonError}</p>
                : <p className="text-xs text-muted-foreground">Required. Sent with the close to {toldOf(closing.campaign).join(" and ")}.</p>}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it open</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { if (!close()) e.preventDefault(); }}>Close campaign</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
