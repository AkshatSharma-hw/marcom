/**
 * Where an asset sits: a layout mock-up of the content that embeds it, beside the
 * rights and usage figures a reviewer reads before letting it run.
 *
 * This is not a preview of the file. The library stores a filename and nothing
 * else, and the record page says so. What can be drawn honestly is the frame the
 * asset is placed in: the content that embeds it has a type, a title and copy, so
 * its layout is known even though the picture is not. The artwork is a placeholder
 * picked from the asset's id.
 *
 * The page hands in the lists it has already narrowed to what this role may see,
 * so the mock-up can never name a record the Impact tab would not.
 */

import { useState, type ReactNode } from "react";

import { contentFormat, contentTypeLabel } from "@/components/content/contentFormats";
import { MediaThumb } from "@/components/dam/shared";
import { ExpiryChip } from "@/components/marcomm/ExpiryChip";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { Asset, Content, ContentVersion } from "@/data/types";
import { fmtDate, plural } from "@/lib/format";
import { standaloneFormat } from "./assetFormats";

const ALONE = "alone";
/** A toggle of more than a handful of pills stops being a toggle. */
const MAX_PLACEMENTS = 4;

export function AssetPlacementCard(props: {
  asset: Asset;
  brandLabel: string;
  /** Content that embeds the asset, already narrowed to what this role may see. */
  contents: readonly Content[];
  /** The versions that embed it, narrowed the same way. */
  contentVersions: readonly ContentVersion[];
  campaignCount: number;
  communicationCount: number;
  inMarketCount: number;
  /** Days to the rights expiry off the demo clock; null when none is recorded. */
  days: number | null;
}) {
  const { asset, brandLabel, contents, contentVersions, campaignCount, communicationCount, inMarketCount, days } = props;
  const [placement, setPlacement] = useState(ALONE);

  const offered = contents.slice(0, MAX_PLACEMENTS);
  const chosen = offered.find((c) => c.id === placement);
  /* The version drawn is one that actually embeds the asset, not the content's
     current version, which may have dropped it. */
  const version = chosen ? contentVersions.find((v) => v.contentId === chosen.id) : undefined;
  const lapsed = days !== null && days < 0;

  return (
    <Card data-testid="asset-placement">
      <CardHeading
        title="Placement mock-up"
        description={
          <>
            Not the file: none is stored. This is the frame the asset sits in, drawn from the
            records that embed it, with placeholder artwork standing in for the {asset.mediaType}.
          </>
        }
        right={
          <>
            <div className="flex flex-wrap items-center gap-2">
              {offered.length > 0 && (
                <SegmentedToggle
                  label="Placement"
                  options={[
                    { value: ALONE, label: "On its own" },
                    ...offered.map((c) => ({ value: c.id, label: c.id })),
                  ]}
                  value={chosen ? chosen.id : ALONE}
                  onChange={setPlacement}
                />
              )}
              <CountChip>
                {contents.length > offered.length
                  ? `First ${offered.length} of ${contents.length} placements`
                  : plural(contents.length, "placement")}
              </CountChip>
            </div>
          </>
        }
      />
      <CardContent className="grid gap-5 pt-0 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="space-y-2">
          {/* The status rides with the mock-up, so an expired or rejected asset
              never reads as cleared just because it has been drawn. */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <StatusBadge status={asset.status} />
            {asset.rightsExpiry && <ExpiryChip isoDate={asset.rightsExpiry} />}
          </div>
          {chosen ? (
            <DesignPreview
              format={contentFormat(chosen.contentType)}
              seed={asset.id}
              brand={brandLabel}
              headline={chosen.title}
              body={version?.body}
              caption={`${asset.filename} placed in ${chosen.id}${version ? ` ${version.versionNumber}` : ""} · ${contentTypeLabel(chosen.contentType)} layout mock-up`}
            />
          ) : asset.mediaType === "audio" ? (
            <figure className="mx-auto w-full max-w-sm space-y-2">
              <MediaThumb mediaType="audio" className="h-40 w-full" />
              <figcaption className="text-center text-[11px] text-muted-foreground">
                {asset.filename} · audio has no layout to draw
              </figcaption>
            </figure>
          ) : (
            <DesignPreview
              format={standaloneFormat(asset.mediaType)}
              seed={asset.id}
              brand={brandLabel}
              caption={`${asset.filename} · placeholder artwork, no file is stored`}
            />
          )}
        </div>

        <div className="min-w-0 space-y-3">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <UsageField label="Rights status">
              {asset.rightsExpiry === undefined ? (
                <span className="text-muted-foreground">No expiry recorded</span>
              ) : (
                <span className={lapsed ? "text-destructive" : undefined}>
                  {lapsed ? "Lapsed" : "In window"} · <span className="tabular-nums">{fmtDate(asset.rightsExpiry)}</span>
                </span>
              )}
            </UsageField>
            <UsageField label="In market now">
              <span className={inMarketCount > 0 && lapsed ? "tabular-nums text-destructive" : "tabular-nums"}>
                {plural(inMarketCount, "record")}
              </span>
            </UsageField>
            <UsageField label="Record id"><span className="font-mono text-xs">{asset.id}</span></UsageField>
            <UsageField label="Embedded in"><span className="tabular-nums">{plural(contentVersions.length, "content version")}</span></UsageField>
            <UsageField label="Content"><span className="tabular-nums">{plural(contents.length, "item")}</span></UsageField>
            <UsageField label="Campaigns"><span className="tabular-nums">{campaignCount}</span></UsageField>
            <UsageField label="Communications"><span className="tabular-nums">{communicationCount}</span></UsageField>
          </dl>
          {chosen && (
            <p className="rounded-md bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
              Drawn as <span className="text-foreground">{chosen.title}</span>, a {contentTypeLabel(chosen.contentType).toLowerCase()} currently {chosen.status}.
              {version ? ` The copy is ${version.versionNumber}, the version that embeds this asset.` : ""}
            </p>
          )}
          {contents.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Nothing embeds this asset yet, so there is no placement to draw. The frame shows the asset on its own.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function UsageField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}
