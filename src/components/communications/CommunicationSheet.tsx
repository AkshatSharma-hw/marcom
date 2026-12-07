/**
 * A read-only side sheet for one communication: its preview, its facts and the
 * channels it goes out on.
 *
 * For the lists that show communications without owning their record page.
 * The subject arrives already masked and `masked` withholds the body, exactly
 * as on the list the sheet was opened from.
 */

import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

import { ClassificationChip, CommsTypeChip } from "@/components/marcomm/CommsChips";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Communication, SeedDB } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { distinctKinds } from "./channelFormat";
import { CommunicationPreview } from "./CommunicationPreview";
import { FieldGrid, type FieldItem } from "./FieldGrid";

export function CommunicationSheet({
  db,
  communication,
  subject,
  masked,
  recordHref,
  onClose,
}: {
  db: SeedDB;
  communication: Communication;
  /** Already masked by the page where the role may not read it. */
  subject: string;
  masked: boolean;
  /** The record page, when this role can open it. */
  recordHref?: string;
  onClose: () => void;
}) {
  const executions = db.channelExecutions
    .filter((x) => x.communicationId === communication.id)
    .slice()
    .sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "", DEFAULT_LOCALE));
  const channelOf = (id: string) => db.channels.find((ch) => ch.id === id);
  const activity = db.campaignActivities.find((a) => a.id === communication.campaignActivityId);
  const campaign = activity ? db.campaigns.find((c) => c.id === activity.campaignId) : undefined;
  const brand = db.brands.find((b) => b.id === campaign?.brandId)?.name ?? db.org.name;

  const fields: FieldItem[] = [
    { label: "Status", value: <StatusBadge status={communication.status} /> },
    { label: "Classification", value: <ClassificationChip classification={communication.classification} /> },
    { label: "Type", value: <CommsTypeChip commsType={communication.commsType} /> },
    { label: "Audience", value: db.audiences.find((a) => a.id === communication.audienceId)?.name ?? communication.audienceId },
    {
      label: "Owner",
      value: db.stakeholders.find((s) => s.id === communication.ownerStakeholderId)?.name ?? communication.ownerStakeholderId,
    },
    {
      label: "Scheduled",
      value: (
        <span className="tabular-nums">
          {communication.scheduledAt ? fmtDate(communication.scheduledAt) : "Not scheduled"}
        </span>
      ),
    },
    { label: "Campaign", value: campaign ? campaign.name : "Standalone", wide: true },
  ];

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{subject}</SheetTitle>
          <SheetDescription className="font-mono text-xs">{communication.id}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <CommunicationPreview
            seed={communication.id}
            subject={subject}
            body={masked ? undefined : communication.body}
            masked={masked}
            brand={brand}
            kinds={distinctKinds(executions.map((x) => channelOf(x.channelId)?.channelKind))}
          />

          <FieldGrid fields={fields} />

          <div>
            <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Channel executions ({executions.length})
            </h3>
            {executions.length === 0 ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                None planned. One execution is created per channel when the send is scheduled.
              </p>
            ) : (
              <ul className="mt-1.5 divide-y rounded-md border">
                {executions.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{channelOf(x.channelId)?.name ?? x.channelId}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        <span className="font-mono">{x.id}</span> ·{" "}
                        {x.scheduledAt ? fmtDate(x.scheduledAt) : "Unscheduled"}
                      </span>
                    </span>
                    <StatusBadge status={x.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {recordHref && (
            <Link
              to={recordHref}
              className="inline-flex items-center gap-1 rounded-sm text-sm text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open the communication record
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
