/**
 * The content record at a glance: the piece drawn in the frame of its channel,
 * beside the record's own fields and its place on the review route.
 *
 * The preview is a layout mock-up, not a rendering of a file. Its headline is the
 * record's title and its body is the body of a real version, the same text the
 * version history prints further down the page, so the preview can never show copy
 * the page itself would not. Nothing here writes anything.
 */

import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { DESIGN_FORMAT_LABELS, type DesignFormat } from "@/components/platform/designFormats";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { Approval, Brand, Campaign, Content, ContentStatus, ContentVersion } from "@/data/types";
import type { useLiveDB } from "@/data/useLiveDB";
import { fmtDate, plural } from "@/lib/format";
import { localeName } from "@/lib/i18n";
import { channelFormat, contentFormat, contentTypeLabel } from "./contentFormats";

type LiveDB = ReturnType<typeof useLiveDB>;

interface Frame {
  key: string;
  label: string;
  format: DesignFormat;
  /** The channel that puts the piece in this frame; absent for the type's own frame. */
  channelName?: string;
}

/** The statuses that sit on the review route, in order. The rest have left it. */
const ROUTE: readonly ContentStatus[] = ["Draft", "In Review", "Approved", "Published"];

/**
 * The record's place on the route, read from its status. Rework is drawn as the
 * review step blocked, because that is what it is: review sent it back. A retired,
 * archived or discarded item has left the route and the record does not say how far
 * it got, so no route is drawn for it.
 */
function routeSteps(content: Content, approval: Approval | undefined, approver: string | undefined): WorkflowStep[] | null {
  const status: ContentStatus = content.status === "Rework" ? "In Review" : content.status;
  const at = ROUTE.indexOf(status);
  if (at === -1) return null;
  return ROUTE.map((step, index) => {
    const review = step === "In Review";
    const state =
      content.status === "Published" || index < at
        ? "done"
        : index > at
          ? "upcoming"
          : content.status === "Rework"
            ? "blocked"
            : "current";
    return {
      id: step,
      label: step === "In Review" ? "In review" : step,
      state,
      owner: review && state !== "upcoming" ? approver : undefined,
      meta:
        review && approval && state !== "upcoming"
          ? approval.decidedAt
            ? `${approval.status} ${fmtDate(approval.decidedAt)}`
            : `${approval.status}, due ${fmtDate(approval.slaDueAt)}`
          : undefined,
      note: state === "blocked" ? "Sent back for rework" : undefined,
    };
  });
}

export function ContentPreviewCard(props: {
  db: LiveDB;
  content: Content;
  brand: Brand | undefined;
  campaign: Campaign | undefined;
  /** Newest first, every language. */
  versions: readonly ContentVersion[];
  currentVersion: ContentVersion | undefined;
}) {
  const { db, content, brand, campaign, versions, currentVersion } = props;
  const [frameKey, setFrameKey] = useState("type");
  const [localeKey, setLocaleKey] = useState<string | null>(null);

  /* The type's own frame first, then one per kind of channel a version of this
     piece ships on or was written for. Two channels of one kind share a frame. */
  const frames: Frame[] = [
    { key: "type", label: contentTypeLabel(content.contentType), format: contentFormat(content.contentType) },
  ];
  const versionIds = new Set(versions.map((v) => v.id));
  const channelIds = [
    ...db.channelExecutions.filter((x) => x.contentVersionId && versionIds.has(x.contentVersionId)).map((x) => x.channelId),
    ...versions.flatMap((v) => (v.provenance?.channelId ? [v.provenance.channelId] : [])),
  ];
  for (const channelId of channelIds) {
    const channel = db.channels.find((c) => c.id === channelId);
    if (!channel) continue;
    const format = channelFormat(channel.channelKind);
    if (frames.some((f) => f.format === format)) continue;
    frames.push({ key: channel.id, label: channel.name, format, channelName: channel.name });
  }
  const frame = frames.find((f) => f.key === frameKey) ?? frames[0];

  /* One entry per language the piece is written in. The current version stands for
     its own language; any other language shows its newest version. */
  const locales = [...new Set(versions.map((v) => v.locale))];
  const shownLocale = localeKey && locales.includes(localeKey) ? localeKey : currentVersion?.locale;
  const shown =
    shownLocale === currentVersion?.locale ? currentVersion : versions.find((v) => v.locale === shownLocale);

  const approval = currentVersion?.approvalId
    ? db.approvals.find((a) => a.id === currentVersion.approvalId)
    : undefined;
  const approver = approval
    ? db.stakeholders.find((s) => s.id === approval.approverStakeholderId)?.name
    : undefined;
  const steps = routeSteps(content, approval, approver);
  const workflow = db.workflows.find((w) => w.id === content.workflowId);
  const owner = db.stakeholders.find((s) => s.id === content.ownerStakeholderId);
  const region = shown?.regionId ? db.regions.find((r) => r.id === shown.regionId) : undefined;

  return (
    <Card data-testid="content-preview">
      <CardHeading
        title="Preview and record"
        description={
          <>
            {shown
            ? `${shown.versionNumber} drawn ${frame.channelName ? `as it would appear on ${frame.channelName}` : `in the ${contentTypeLabel(content.contentType).toLowerCase()} frame`}. A layout mock-up from this record's own title and copy.`
            : "Nothing is drafted yet, so the frame shows the title alone."}
          </>
        }
        right={
          <>
            <div className="flex flex-wrap items-center gap-2">
              {frames.length > 1 && (
                <SegmentedToggle
                  label="Preview frame"
                  options={frames.map((f) => ({ value: f.key, label: f.label }))}
                  value={frame.key}
                  onChange={setFrameKey}
                />
              )}
              <CountChip>{plural(versions.length, "version")} · {plural(locales.length, "language")}</CountChip>
            </div>
          </>
        }
      />
      <CardContent className="grid gap-5 pt-0 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="space-y-3">
          {locales.length > 1 && shownLocale && (
            <SegmentedToggle
              label="Preview language"
              className="flex-wrap justify-center"
              options={locales.map((locale) => ({ value: locale, label: localeName(locale) }))}
              value={shownLocale}
              onChange={setLocaleKey}
            />
          )}
          <DesignPreview
            format={frame.format}
            seed={content.id}
            brand={brand?.name ?? content.brandId}
            headline={content.title}
            body={shown?.body}
            meta={frame.channelName}
            caption={
              shown
                ? `${shown.versionNumber} · ${localeName(shown.locale)} · ${DESIGN_FORMAT_LABELS[frame.format]} layout mock-up`
                : `${DESIGN_FORMAT_LABELS[frame.format]} layout mock-up`
            }
          />
        </div>

        <div className="min-w-0 space-y-4">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <RecordField label="Content ID"><span className="font-mono text-xs">{content.id}</span></RecordField>
            <RecordField label="Status"><StatusBadge status={content.status} /></RecordField>
            <RecordField label="Type">{contentTypeLabel(content.contentType)}</RecordField>
            <RecordField label="Brand">{brand?.name ?? content.brandId}</RecordField>
            <RecordField label="Campaign">
              {campaign ? (
                <Link to={`/campaigns/${campaign.id}`} className="text-info hover:underline">{campaign.name}</Link>
              ) : (
                <span className="text-muted-foreground">Not linked</span>
              )}
            </RecordField>
            <RecordField label="Classification">{content.classification}</RecordField>
            <RecordField label="Owner">{owner?.name ?? content.ownerStakeholderId}</RecordField>
            <RecordField label="Current version">
              {currentVersion ? (
                <span className="tabular-nums">{currentVersion.versionNumber} · {localeName(currentVersion.locale)}</span>
              ) : (
                <span className="text-muted-foreground">None yet</span>
              )}
            </RecordField>
            <RecordField label="Previewed version">
              {shown ? (
                <span className="tabular-nums">
                  {shown.versionNumber} · {localeName(shown.locale)}{region ? ` · ${region.name}` : ""}
                </span>
              ) : (
                <span className="text-muted-foreground">None yet</span>
              )}
            </RecordField>
            <RecordField label="Review workflow">
              {workflow ? `${workflow.name} · ${workflow.slaHours}h SLA` : content.workflowId}
            </RecordField>
            <RecordField label="Last updated"><span className="tabular-nums">{fmtDate(content.updatedAt)}</span></RecordField>
            <RecordField label="Created"><span className="tabular-nums">{fmtDate(content.createdAt)}</span></RecordField>
          </dl>

          <div className="rounded-md border p-3">
            <div className="mb-2.5 text-xs font-medium">Review route</div>
            {steps ? (
              <WorkflowPreview steps={steps} label={`Review route of ${content.id}`} />
            ) : (
              <p className="text-xs text-muted-foreground">
                This item is {content.status.toLowerCase()} and has left the review route.
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function RecordField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}
