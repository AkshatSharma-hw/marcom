/**
 * FR-6.3.02 and FR-6.3.05. What a channel picker offers, through `pickableAssets`:
 * the same rule journeys and briefs use. Lapsed assets never appear in the picker.
 */

import { useState } from "react";
import { MousePointerClick } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { PickList } from "@/components/programs/shared";
import { Card, CardContent } from "@/components/ui/card";
import { pickerExclusionReason, pickerPreview, visibleToActor } from "@/data/enterprise/dam";
import { fmtDate } from "@/lib/format";
import { MediaThumb } from "./shared";
import type { DamEnv } from "./useDamEnv";

const ANY = "any";

export function PickerTab({ env, onOpen }: { env: DamEnv; onOpen: (id: string) => void }) {
  const brands = env.brandOptions.filter((o) => !env.allowed || env.allowed.has(o.value));
  const [picked, setPicked] = useState("");
  const [channel, setChannel] = useState(ANY);
  const brandId = brands.some((b) => b.value === picked) ? picked : (brands[0]?.value ?? "");
  const channelKind = channel === ANY ? "" : channel;

  /* `reachable` is before the role filter, so a lapsed asset reaches the rule and is refused there. */
  const offered = pickerPreview(env.reachable, brandId, channelKind);
  const leftOut = env.reachable
    .filter((a) => visibleToActor(a, [brandId]) && (!channelKind || a.channelKinds.includes(channelKind)))
    .flatMap((asset) => {
      const reason = pickerExclusionReason(asset);
      return reason ? [{ asset, reason }] : [];
    });

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
        <PickList label="Brand" value={brandId} onChange={setPicked} options={brands} />
        <PickList
          label="Channel"
          value={channel}
          onChange={setChannel}
          options={[{ value: ANY, label: "Any channel" }, ...env.channelOptionsFor(brandId)]}
        />
      </div>
      <p className="text-xs text-muted-foreground">A preview of what any channel picker offers this brand, including shared corporate assets.</p>
      {offered.length === 0 ? (
        <EmptyState icon={MousePointerClick} title="Only approved assets inside their expiry date are offered to channels." />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="dam-picker">
          {offered.map((asset) => (
            <li key={asset.id} data-testid="dam-picker-item" data-row-id={asset.id}>
              <Card>
                <CardContent className="flex items-center gap-3 p-2">
                  <MediaThumb mediaType={asset.mediaType} seed={asset.id} className="h-10 w-14 shrink-0" />
                  <div className="min-w-0">
                    <button type="button" className="block max-w-full truncate rounded-sm text-left text-sm transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(asset.id)}>{asset.name}</button>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-mono">{asset.id}</span> · v{asset.version} · to {fmtDate(asset.expiryDate)}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {env.seesLapsed && leftOut.length > 0 && (
        <div className="space-y-1" data-testid="dam-left-out">
          <p className="text-sm font-medium">Left out of the picker</p>
          <p className="text-xs text-muted-foreground">Shown to the DAM manager only. Channels never see these.</p>
          <ul className="space-y-0.5 text-xs">
            {leftOut.map(({ asset, reason }) => (
              <li key={asset.id}><span className="font-mono">{asset.id}</span> {asset.name}: {reason}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
