import { OrgQueue } from "@/components/approvals/OrgQueue";
import { WaitingCountContext } from "@/components/approvals/waitingCount";
import { AssetReviewsWaiting } from "@/components/assets/AssetReviewsWaiting";
import { PageRequestsWaiting } from "@/components/access/PageRequestsWaiting";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlarmClock,
  ArrowUpCircle,
  CheckSquare,
  Filter,
  Gauge,
  Hourglass,
  Inbox,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { resolveSubjectPreview } from "@/components/approvals/subjectPreview";
import {
  DecisionButtons,
  DecisionDialog,
  SourceChip,
  TierCell,
  type DecisionDialogContext,
} from "@/components/approvalgov/shared";
import { useExecutionDecisionKit } from "@/components/approvalgov/useExecutionDecision";
import { useGovData } from "@/components/approvalgov/useGovData";
import { VERB_OF, escalatedFromLine, isMine, type QueueRow, type StepDecision } from "@/data/enterprise/approvalGov";
import type { ApprovalDecision } from "@/data/enterprise/execution";
import type { AIReview, Approval } from "@/data/types";
import { getSeedDB } from "@/data/seed";
import { useHeldCollection } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import {
  PENDING,
  SLA_BOARD_ROLES,
  SOD_NOTE,
  useApprovalDecisions,
} from "@/lib/useApprovalDecisions";
import { fmtDate } from "@/lib/format";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { BlockerLine } from "@/components/marcomm/BlockerLine";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { blockerFor } from "@/data/selectors/blockerSelectors";
import { approvalCounts, approvalCountsLine, openApprovals } from "@/data/selectors/approvalCounts";
import { DEMO_NOW_MS, isPastOnDemoClock } from "@/data/selectors/campaignSelectors";
import { originOf, type OriginInfo } from "@/data/selectors/originSelectors";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/**
 * Queue filter over derived record origin. Origin is read from the subject's
 * provenance chain, never stored, so "Proposed" means an agent produced the
 * subject and nobody has confirmed it yet.
 */
type OriginFilter = "all" | "proposed" | "authored";

const ORIGIN_FILTER_LABELS: Record<OriginFilter, string> = {
  all: "All",
  proposed: "Proposed",
  authored: "Authored",
};

/**
 * The cards above the queue. They narrow the same rows the origin filter does,
 * by the two things an approver triages on: what is past its SLA, and what was
 * escalated to them.
 */
type SlaFilter = "all" | "overdue" | "escalated";

const SLA_FILTER_EMPTY: Record<Exclude<SlaFilter, "all">, string> = {
  overdue: "Nothing in your queue is past its SLA",
  escalated: "Nothing in your queue was escalated",
};

/**
 * Demo "now" — the shared instant every SLA surface measures against.
 *
 * This page used to anchor on midnight of the demo day while `blockerSelectors`
 * used the end of it, so an approval could carry a "SLA breached" blocker chip
 * on a campaign page and still be counted on-time here. Midnight also put the
 * five approvals created during the demo day in the *future*, contributing
 * negative values to the median-wait tile.
 */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysOverdue(a: Approval): number {
  return Math.floor((DEMO_NOW_MS - Date.parse(a.slaDueAt)) / MS_PER_DAY);
}

/**
 * Whether an approval has passed its SLA — the same test `blockerSelectors`
 * applies for the "SLA breached" chip, so the two can never disagree. A
 * whole-day threshold would call a deadline that passed this morning "on time"
 * while the campaign page beside it already flags it breached.
 */
function isOverdue(a: Approval): boolean {
  return isPastOnDemoClock(a.slaDueAt);
}

/** An M7.1 approval overdue by the same test, and for the same number of days. */
const executionDaysOverdue = (row: Pick<QueueRow, "dueAt">): number =>
  Math.floor((DEMO_NOW_MS - Date.parse(row.dueAt)) / MS_PER_DAY);

/** The decision being confirmed, whichever store its approval sits in. */
interface PendingDecision {
  title: string;
  status: StepDecision;
  /** Null for a subject with no versions. */
  versionLabel: string | null;
  /** APPR-001: the preview, claims, findings and blocking facts the dialog shows. */
  context: DecisionDialogContext;
  confirm: (comment: string) => string | null;
}

/** My queue holds both kinds of approval, in one order. */
type QueueEntry =
  | { kind: "approval"; dueAt: string; approval: Approval }
  | { kind: "execution"; dueAt: string; row: QueueRow };

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export default function ApprovalsInbox() {
  const { role, currentUser } = useRole();
  const {
    db,
    stakeholder,
    approvals,
    subjectTitle,
    approverName,
    stageName,
    ownsSubject,
    escalatedToMe,
    versionOf,
    decisionContextOf,
    decide,
  } = useApprovalDecisions();
  // Approvals raised on /execution live in their own collection. They are read
  // live and shown here, so an approver has one queue, not two.
  const gov = useGovData();
  const executionKit = useExecutionDecisionKit();
  /* Review findings are a runtime collection, read through the store like the record page does. */
  const reviews = useHeldCollection<AIReview>("aiReviews", getSeedDB().aiReviews);
  const [deciding, setDeciding] = useState<PendingDecision | null>(null);
  // `?focus=<approvalId>` is where BlockerLine deep-links from: the named
  // blocker on another screen lands on the exact approval holding the record up.
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("focus");
  const [tab, setTab] = useState("my-queue");
  /* APPR-005: what the cards above the queue hold (from your team, plans, claims, budgets,
     assets), so the empty state and the header agree with them. */
  const [cardCounts, setCardCounts] = useState<Record<string, number>>({});
  const reportCard = useCallback(
    (key: string, count: number) => setCardCounts((c) => (c[key] === count ? c : { ...c, [key]: count })),
    [],
  );
  const cardItems = Object.values(cardCounts).reduce((sum, n) => sum + n, 0);
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [slaFilter, setSlaFilter] = useState<SlaFilter>("all");

  /* APPR-003: an item escalated to this person says whose queue it came from. */
  const escalatedFrom = (rowId: string) => {
    const line = stakeholder ? escalatedFromLine(rowId, stakeholder.id, gov.escalations.records, approverName) : null;
    return line ? <div className="mt-1 text-xs font-medium text-warning" data-testid="escalated-from">{line}</div> : null;
  };

  const queue = approvals.records
    .filter(
      (a) =>
        stakeholder !== undefined &&
        (a.approverStakeholderId === stakeholder.id || escalatedToMe(a)) &&
        PENDING.includes(a.status),
    )
    .slice()
    .sort((a, b) => a.slaDueAt.localeCompare(b.slaDueAt, DEFAULT_LOCALE));

  const executionOpen = gov.queue.filter((r) => r.source === "Execution" && r.open);
  const myExecution = executionOpen.filter((r) => isMine(r, stakeholder?.id ?? ""));
  const queueCount = queue.length + myExecution.length;
  /* XC-007: the counts the Command center, Governance and the Board pack show, from the
     same three stores this page reads. */
  const counts = approvalCounts(
    openApprovals({
      approvals: approvals.records,
      executionApprovals: gov.executionApprovals.records,
      escalations: gov.escalations.records,
    }),
    stakeholder?.id ?? "",
  );

  /**
   * APPR-001: the findings the last brand and compliance check recorded on a content
   * subject. Null where the subject is not content, so the dialog draws no list.
   */
  const contentFindings = (a: Approval): string[] | undefined => {
    const contentId =
      a.subjectEntity === "Content"
        ? a.subjectId
        : a.subjectEntity === "ContentVersion"
          ? db.contentVersions.find((v) => v.id === a.subjectId)?.contentId
          : undefined;
    if (!contentId) return undefined;
    const latest = reviews.records
      .filter((r) => r.subjectId === contentId)
      .reduce<AIReview | undefined>((best, r) => (!best || r.ranAt > best.ranAt ? r : best), undefined);
    return (latest?.findings ?? [])
      .filter((f) => f.severity !== "pass")
      .map((f) => `${f.severity === "block" ? "Blocks" : "Warns"}: ${f.message}`);
  };

  /** Asks for the comment first. A refusal keeps the dialog open with what was typed. */
  const pickApproval = (a: Approval, status: StepDecision) =>
    setDeciding({
      title: subjectTitle(a.subjectEntity, a.subjectId),
      status,
      versionLabel: versionOf(a)?.label ?? null,
      context: {
        ...decisionContextOf(a),
        preview: resolveSubjectPreview(db, a, role),
        ...(a.subjectEntity === "Asset" ? executionKit.assetContext(a.subjectId) : { findings: contentFindings(a) }),
      },
      confirm: (comment) =>
        decide(a, status, VERB_OF[status], comment) ? null : "This decision was not saved.",
    });

  const pickExecution = (row: QueueRow, status: StepDecision) =>
    setDeciding({
      title: row.title,
      status,
      versionLabel: gov.versionOf(row.subjectEntity, row.subjectId)?.label ?? null,
      context: {
        ...executionKit.contextOf(row),
        preview: resolveSubjectPreview(db, { subjectEntity: "Asset", subjectId: row.subjectId }, role),
      },
      confirm: (comment) => {
        const result = executionKit.decide(row, status as ApprovalDecision, comment);
        if (result.ok === false) {
          return Object.values(result.errors)[0] ?? "This decision was not saved.";
        }
        toast.success(`${VERB_OF[status]} '${row.title}'`, {
          description: `${row.id} · decision recorded`,
        });
        return null;
      },
    });

  /** Origin of the approval's *subject* — that is the thing a person reviews. */
  const subjectOrigin = (approval: Approval): OriginInfo =>
    originOf(db, approval.subjectEntity, approval.subjectId);

  /**
   * What is holding the subject up. For most rows this resolves back to the
   * approval itself, which is the point: the row states the stage, the owner,
   * the age and the SLA position rather than only "In Review".
   */
  const subjectBlocker = (approval: Approval) =>
    blockerFor(db, approval.subjectEntity, approval.subjectId);

  const rowOrigin = (row: QueueRow): OriginInfo => originOf(db, row.subjectEntity, row.subjectId);

  const proposedInQueue =
    queue.filter((a) => subjectOrigin(a).origin === "agent").length +
    myExecution.filter((r) => rowOrigin(r).origin === "agent").length;

  const passesOrigin = (origin: OriginInfo): boolean => {
    if (originFilter === "all") return true;
    const proposed = origin.origin === "agent";
    return originFilter === "proposed" ? proposed : !proposed;
  };

  /* The same two tests the SLA board applies, so a card here and a tile there
     can never disagree about one approval. */
  const entryOverdue = (entry: QueueEntry): boolean =>
    entry.kind === "approval" ? isOverdue(entry.approval) : isPastOnDemoClock(entry.row.dueAt);
  const entryEscalated = (entry: QueueEntry): boolean =>
    (entry.kind === "approval" ? entry.approval.status : entry.row.status) === "Escalated";
  const passesSla = (entry: QueueEntry): boolean =>
    slaFilter === "all" || (slaFilter === "overdue" ? entryOverdue(entry) : entryEscalated(entry));

  const originEntries: QueueEntry[] = [
    ...queue
      .filter((a) => passesOrigin(subjectOrigin(a)))
      .map((approval): QueueEntry => ({ kind: "approval", dueAt: approval.slaDueAt, approval })),
    ...myExecution
      .filter((r) => passesOrigin(rowOrigin(r)))
      .map((row): QueueEntry => ({ kind: "execution", dueAt: row.dueAt, row })),
  ].sort((a, b) => a.dueAt.localeCompare(b.dueAt, DEFAULT_LOCALE));
  const visibleEntries = originEntries.filter(passesSla);

  // ── SLA board (org-wide, live off the same collection) ──
  const showSlaBoard = SLA_BOARD_ROLES.includes(role);

  const pendingAll = approvals.records
    .filter((a) => PENDING.includes(a.status))
    .slice()
    .sort((a, b) => a.slaDueAt.localeCompare(b.slaDueAt, DEFAULT_LOCALE));

  const openAll = counts.openOnYourBrands.length;
  const overdueCount = counts.pastSla.length;
  const escalatedCount =
    pendingAll.filter((a) => a.status === "Escalated").length +
    executionOpen.filter((r) => r.status === "Escalated").length;
  const medianWaitDays = median([
    ...pendingAll.map((a) => (DEMO_NOW_MS - Date.parse(a.createdAt)) / MS_PER_DAY),
    ...executionOpen.map((r) => (DEMO_NOW_MS - Date.parse(r.requestedAt)) / MS_PER_DAY),
  ]);

  // ── Deep-link focus ──
  const focusedApproval = focusId
    ? (approvals.records.find((a) => a.id === focusId) ?? null)
    : null;
  const focusInQueue =
    (focusedApproval !== null && queue.some((a) => a.id === focusId)) ||
    myExecution.some((r) => r.id === focusId);
  const focusInSlaBoard =
    (focusedApproval !== null && pendingAll.some((a) => a.id === focusId)) ||
    executionOpen.some((r) => r.id === focusId);

  // A blocker link may point at an approval that belongs to someone else's
  // queue; when the SLA board can show it, open that tab instead of leaving the
  // link looking broken.
  useEffect(() => {
    if (focusId && !focusInQueue && focusInSlaBoard && showSlaBoard) {
      setTab("sla-board");
    }
  }, [focusId, focusInQueue, focusInSlaBoard, showSlaBoard]);

  useEffect(() => {
    if (!focusId) return;
    document
      .getElementById(`approval-${focusId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, tab, originFilter]);

  /** Why a deep link did not land on a row, when it did not. */
  const focusNotice = ((): string | null => {
    if (!focusId || focusInQueue || (focusInSlaBoard && showSlaBoard)) return null;
    if (!focusedApproval) {
      return `Approval ${focusId} is not in this workspace, so nothing is highlighted.`;
    }
    if (!PENDING.includes(focusedApproval.status)) {
      return `Approval ${focusId} has already been decided (${focusedApproval.status}), so it is no longer in a pending queue.`;
    }
    return `Approval ${focusId} is waiting on ${approverName(
      focusedApproval.approverStakeholderId,
    )}, not on you, so it is not in your queue.`;
  })();

  /* A notice used to be the end of the road: the deep link explained itself and
     then left the user on a list the record is not in. The routed record page
     is somewhere to go — offered only when this role may actually open it (its
     own item, an item it owns, or org-wide SLA visibility), so the link never
     leads to a refusal screen. */
  const focusRecordReachable =
    focusedApproval !== null &&
    (showSlaBoard ||
      ownsSubject(focusedApproval) ||
      (stakeholder !== undefined &&
        focusedApproval.approverStakeholderId === stakeholder.id));

  const workload = Array.from(
    [
      ...pendingAll.map((a) => ({ approverId: a.approverStakeholderId, late: isOverdue(a) })),
      ...executionOpen.map((r) => ({ approverId: r.approverStakeholderId, late: isPastOnDemoClock(r.dueAt) })),
    ].reduce((acc, { approverId, late }) => {
      const entry = acc.get(approverId) ?? { open: 0, overdue: 0 };
      entry.open += 1;
      if (late) entry.overdue += 1;
      return acc.set(approverId, entry);
    }, new Map<string, { open: number; overdue: number }>()),
  ).sort((a, b) => b[1].open - a[1].open);

  const originFilterControl = (
    <Tabs value={originFilter} onValueChange={(v) => setOriginFilter(v as OriginFilter)}>
      <TabsList>
        {(Object.keys(ORIGIN_FILTER_LABELS) as OriginFilter[]).map((key) => (
          <TabsTrigger key={key} value={key} noPanel>
            {ORIGIN_FILTER_LABELS[key]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );

  const myQueue =
    queueCount === 0 ? (
      <EmptyState
        icon={CheckSquare}
        title={cardItems > 0 ? "No other approvals assigned to you" : "No approvals waiting"}
        hint={
          cardItems > 0
            ? `The ${cardItems === 1 ? "item" : `${cardItems} items`} above ${cardItems === 1 ? "is" : "are"} waiting on you; nothing else is assigned to ${stakeholder?.name ?? "you"}.`
            : stakeholder === undefined
            ? `No seeded stakeholder holds the ${role} role, so no approval queue can be resolved for this identity. Sign in as a role that has one.`
            : openAll > 0
              ? `Nothing is assigned to ${stakeholder.name}. ${openAll} ${openAll === 1 ? "approval is" : "approvals are"} open on your brands, each waiting on a different approver.`
              : "Nothing is assigned to you, and no approval on your brands is still open. New requests appear here as they are raised."
        }
        action={
          showSlaBoard && openAll > 0
            ? { label: "View SLA board", onClick: () => setTab("sla-board") }
            : undefined
        }
      />
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Segregation of duties: an approval whose subject you own or authored is
          locked for you — another approver must decide it.
        </p>
        <StatusFilterCards
          label="Filter your queue by SLA position"
          value={slaFilter}
          onChange={(next) => setSlaFilter(next)}
          options={[
            { value: "all", label: "All pending", count: originEntries.length, icon: <Inbox /> },
            {
              value: "overdue",
              label: "Past SLA",
              count: originEntries.filter(entryOverdue).length,
              tone: "destructive",
              icon: <AlarmClock />,
            },
            {
              value: "escalated",
              label: "Escalated",
              count: originEntries.filter(entryEscalated).length,
              tone: "warning",
              icon: <ArrowUpCircle />,
            },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="text-xs text-muted-foreground">Origin</span>
          {originFilterControl}
          <span className="text-xs text-muted-foreground">
            {visibleEntries.length} of {queueCount} shown
          </span>
        </div>
        {visibleEntries.length === 0 && slaFilter !== "all" && originEntries.length > 0 ? (
          <EmptyState
            icon={Filter}
            title={SLA_FILTER_EMPTY[slaFilter]}
            hint={`${originEntries.length} ${originEntries.length === 1 ? "approval is" : "approvals are"} in this view, and none matches this card. Each card counts the same SLA dates and statuses the rows show.`}
            action={{ label: "Show all pending", onClick: () => setSlaFilter("all") }}
          />
        ) : visibleEntries.length === 0 ? (
          <EmptyState
            icon={Filter}
            title={`No ${ORIGIN_FILTER_LABELS[originFilter].toLowerCase()} items in your queue`}
            hint={
              originFilter === "proposed"
                ? `None of your ${queueCount} open ${queueCount === 1 ? "approval" : "approvals"} has a subject an agent produced — origin is read from the subject's provenance, so this stays empty until an agent-produced record reaches you.`
                : `Every one of your ${queueCount} open ${queueCount === 1 ? "approval" : "approvals"} has an agent-produced subject.`
            }
            action={{ label: "Show all", onClick: () => setOriginFilter("all") }}
          />
        ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead className="w-32">Type</TableHead>
                  <TableHead className="w-36">SLA due</TableHead>
                  <TableHead className="w-40">Status</TableHead>
                  <TableHead className="w-72 text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleEntries.map((entry) => {
                  if (entry.kind === "execution") {
                    const { row } = entry;
                    return (
                      <TableRow
                        key={row.id}
                        id={`approval-${row.id}`}
                        className={cn(row.id === focusId && "bg-accent")}
                      >
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={row.href}
                              className="font-medium text-info hover:underline"
                              data-testid="approval-subject"
                            >
                              {row.title}
                            </Link>
                            <SourceChip source={row.source} />
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{row.id}</div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {row.subjectEntity}
                          <TierCell row={row} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {fmtDate(row.dueAt)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={row.status} />
                          {escalatedFrom(row.id)}
                        </TableCell>
                        <TableCell>
                          <DecisionButtons
                            title={row.title}
                            approveAndRejectOnly
                            onPick={(status) => pickExecution(row, status)}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  }
                  const a = entry.approval;
                  const locked = ownsSubject(a);
                  const origin = subjectOrigin(a);
                  return (
                    <TableRow
                      key={a.id}
                      id={`approval-${a.id}`}
                      className={cn(
                        proposedRowClass(origin.origin),
                        a.id === focusId && "bg-accent",
                      )}
                    >
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* The row's primary cell is the link to the routed
                              approval, so the drill-down is keyboard reachable
                              and opens in a new tab on cmd-click. Titled
                              explicitly so tests and assistive tech can read
                              the subject without picking up the origin chip
                              that shares this row. */}
                          <Link
                            to={`/approvals/${a.id}`}
                            className="font-medium text-info hover:underline"
                            data-testid="approval-subject"
                          >
                            {subjectTitle(a.subjectEntity, a.subjectId)}
                          </Link>
                          <OriginChip info={origin} />
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-muted-foreground">{a.id}</div>
                      </TableCell>
                      <TableCell className="text-sm">{a.subjectEntity}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm tabular-nums">
                        {fmtDate(a.slaDueAt)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={a.status} />
                        {escalatedFrom(a.id)}
                        <BlockerLine
                          blocker={subjectBlocker(a)}
                          className="mt-1 flex max-w-[16rem]"
                        />
                      </TableCell>
                      <TableCell>
                        <DecisionButtons
                          title={subjectTitle(a.subjectEntity, a.subjectId)}
                          disabled={locked}
                          onPick={(status) => pickApproval(a, status)}
                        />
                        {locked && (
                          <div className="mt-1.5 flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                            <span>{SOD_NOTE}</span>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        )}
      </div>
    );

  const slaBoard = (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Open approvals"
          value={openAll}
          sub="Org-wide, pending decision"
          icon={<Inbox />}
          count={`${workload.length} ${workload.length === 1 ? "approver" : "approvers"}`}
        />
        <KpiTile
          label="Overdue"
          value={overdueCount}
          tone={overdueCount > 0 ? "destructive" : "neutral"}
          alert={overdueCount > 0}
          sub="Past SLA due date"
          icon={<AlarmClock />}
          count={`of ${openAll} open`}
        />
        <KpiTile
          label="Escalated"
          value={escalatedCount}
          tone={escalatedCount > 0 ? "warning" : "neutral"}
          sub="Raised past the assigned stage"
          icon={<ArrowUpCircle />}
          count={`of ${openAll} open`}
        />
        <KpiTile
          label="Median days waiting"
          value={medianWaitDays.toFixed(1)}
          sub="Since approval was requested"
          icon={<Hourglass />}
        />
      </div>

      {openAll === 0 ? (
        <EmptyState
          icon={Gauge}
          title="No open approvals"
          hint={`The board lists approvals still awaiting a decision, and all ${approvals.records.length} approvals in the org have been decided. New requests appear here as workflow stages raise them — there is nothing to unblock.`}
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-0">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">Awaiting a decision</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Every pending approval in the org, earliest SLA due date first. Select a subject to open its record.
                  </p>
                </div>
                <CountChip>
                  {overdueCount} of {openAll} past SLA
                </CountChip>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead className="w-44">Approver</TableHead>
                    <TableHead className="w-44">Stage</TableHead>
                    <TableHead className="w-36">SLA due</TableHead>
                    <TableHead className="w-32 text-right">Days overdue</TableHead>
                    <TableHead className="w-40">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingAll.map((a) => {
                    const overdueBy = daysOverdue(a);
                    const origin = subjectOrigin(a);
                    return (
                      <TableRow
                        key={a.id}
                        id={`approval-${a.id}`}
                        className={cn(
                          proposedRowClass(origin.origin),
                          a.id === focusId && "bg-accent",
                        )}
                      >
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/approvals/${a.id}`}
                              className="font-medium text-info hover:underline"
                            >
                              {subjectTitle(a.subjectEntity, a.subjectId)}
                            </Link>
                            <OriginChip info={origin} />
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{a.id}</div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {approverName(a.approverStakeholderId)}
                        </TableCell>
                        <TableCell className="text-sm">{a.stageLabel ?? stageName(a.workflowStageId)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {fmtDate(a.slaDueAt)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {overdueBy > 0 ? (
                            <span className="font-medium text-destructive">{overdueBy}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={a.status} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {executionOpen.map((r) => {
                    const overdueBy = executionDaysOverdue(r);
                    return (
                      <TableRow
                        key={r.id}
                        id={`approval-${r.id}`}
                        className={cn(r.id === focusId && "bg-accent")}
                      >
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link to={r.href} className="font-medium text-info hover:underline">
                              {r.title}
                            </Link>
                            <SourceChip source={r.source} />
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{r.id}</div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {approverName(r.approverStakeholderId)}
                        </TableCell>
                        <TableCell className="text-sm">{r.route}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                          {fmtDate(r.dueAt)}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {overdueBy > 0 ? (
                            <span className="font-medium text-destructive">{overdueBy}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={r.status} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">Workload by approver</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Open approvals held by each approver, and how many of them are past SLA.
                  </p>
                </div>
                <CountChip>
                  {workload.length} {workload.length === 1 ? "approver" : "approvers"}
                </CountChip>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Approver</TableHead>
                    <TableHead className="w-32 text-right">Open</TableHead>
                    <TableHead className="w-32 text-right">Overdue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workload.map(([stakeholderId, counts]) => (
                    <TableRow key={stakeholderId}>
                      <TableCell className="text-sm font-medium">
                        {approverName(stakeholderId)}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        {counts.open}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        {counts.overdue > 0 ? (
                          <span className="font-medium text-destructive">{counts.overdue}</span>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Approvals"
        description={`Items waiting on ${currentUser.name} (${role}) · ${approvalCountsLine(counts)}${cardItems > 0 ? ` · ${cardItems} more waiting on you below` : ""}`}
        actions={
          proposedInQueue > 0 ? (
            <span className="inline-flex items-center rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium text-info">
              {proposedInQueue} proposed awaiting review
            </span>
          ) : undefined
        }
      />

      {focusNotice && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground">{focusNotice}</p>
          {focusRecordReachable && focusedApproval && (
            <Button asChild size="sm" variant="outline" className="h-6 px-2 text-xs">
              <Link to={`/approvals/${focusedApproval.id}`}>
                {/* XC-012: the button names the item; its id stays secondary. */}
                Open {subjectTitle(focusedApproval.subjectEntity, focusedApproval.subjectId)}{" "}
                <span className="font-mono text-[10px] text-muted-foreground">{focusedApproval.id}</span>
              </Link>
            </Button>
          )}
        </div>
      )}

      <WaitingCountContext.Provider value={reportCard}>
        <OrgQueue />

        {/* WF-004: asset approvals waiting on this person, decided in Asset operations. */}
        <AssetReviewsWaiting />

        {/* XC-017: page-access requests waiting on the Platform Admin. */}
        <PageRequestsWaiting />
      </WaitingCountContext.Provider>

      {showSlaBoard ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="my-queue">My queue</TabsTrigger>
            <TabsTrigger value="sla-board">SLA board</TabsTrigger>
          </TabsList>
          <TabsContent value="my-queue" className="mt-4">
            {myQueue}
          </TabsContent>
          <TabsContent value="sla-board" className="mt-4">
            {slaBoard}
          </TabsContent>
        </Tabs>
      ) : (
        myQueue
      )}

      {deciding && (
        <DecisionDialog
          title={deciding.title}
          status={deciding.status}
          versionLabel={deciding.versionLabel}
          context={deciding.context}
          onConfirm={deciding.confirm}
          onClose={() => setDeciding(null)}
        />
      )}
    </div>
  );
}
