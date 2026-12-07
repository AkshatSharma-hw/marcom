/**
 * A register channel's record, read-only: its facts, and the plan lines the
 * brand in scope has placed on it.
 *
 * The register table is the list; this is what a row opens. Nothing is changed
 * here (the edit form is the dialog the name opens for someone who may edit),
 * and every amount goes through `Money`, the tab's own budget mask.
 */

import { FieldGrid, type FieldItem } from "@/components/communications/FieldGrid";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { APPLIES_OPTIONS, STAGE_LABELS, kindLabel, lineState, planReadiness } from "@/data/enterprise/channels";
import { plural } from "@/lib/format";
import { ChannelStatusBadge, LineStateBadge, Money, PesoBadge } from "./shared";
import type { ChannelsEnv } from "./useChannelsEnv";

export function ChannelSheet({ env, channel, onClose }: { env: ChannelsEnv; channel: ChannelRegisterEntry; onClose: () => void }) {
  const lines = env.plan.filter((line) => line.channelId === channel.id);
  const applies = APPLIES_OPTIONS.find((o) => o.value === channel.applies)?.label ?? channel.applies;

  const fields: FieldItem[] = [
    { label: "Kind", value: kindLabel(channel.kind) },
    { label: "Status", value: <ChannelStatusBadge status={channel.status} /> },
    { label: "PESO class", value: <PesoBadge peso={channel.peso} /> },
    { label: "Applies to", value: applies },
    { label: "Owner", value: env.personName(channel.ownerStakeholderId) },
    { label: "Usable in a plan", value: planReadiness(channel) },
    {
      label: "Plan lines across your brands",
      value: <span className="tabular-nums">{env.linesOnChannel(channel.id)}</span>,
      wide: true,
    },
  ];

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{channel.name}</SheetTitle>
          <SheetDescription className="font-mono text-xs">{channel.id}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <FieldGrid fields={fields} />

          <div>
            <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {env.brandId ? `Lines in the ${env.brandName(env.brandId)} plan (${lines.length})` : "Plan lines"}
            </h3>
            {!env.brandId ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                Plan lines show for a brand you are assigned, and none is in scope.
              </p>
            ) : lines.length === 0 ? (
              <p className="mt-1.5 text-sm text-muted-foreground">
                No line of this brand's plan funds this channel.
              </p>
            ) : (
              <ul className="mt-1.5 divide-y rounded-md border">
                {lines.map((line) => (
                  <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{env.segmentName(line.segmentId)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {STAGE_LABELS[line.stage]} · {plural(line.criteria.length, "criterion", "criteria")} ·{" "}
                        <span className="font-mono">{line.id}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">
                        <Money env={env} value={line.budget} />
                      </span>
                      <LineStateBadge state={lineState(line, env.budgetRows)} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
