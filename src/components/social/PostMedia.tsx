/**
 * A post's media as thumbnails. The artwork is picked from the asset's id, so
 * the same asset wears the same picture in the list, in a post's details and
 * anywhere else the platform draws it.
 */

import { DesignThumb } from "@/components/platform/DesignPreview";
import type { ManagedAsset } from "@/data/enterprise/channelCreative";
import { cn } from "@/lib/utils";
import { mediaFormatOf } from "./media";

const SHOWN_IN_ROW = 2;

/** For a table cell: the first thumbnails and a count of the rest. File names stay out of the grid. */
export function MediaThumbs({ media }: { media: readonly ManagedAsset[] }) {
  if (media.length === 0) return <span className="text-xs text-muted-foreground">No media</span>;
  return (
    <div className="flex items-center gap-1">
      {media.slice(0, SHOWN_IN_ROW).map((asset) => (
        <DesignThumb key={asset.id} format={mediaFormatOf(asset)} seed={asset.id} className="w-12 shrink-0" />
      ))}
      {media.length > SHOWN_IN_ROW && (
        <span className="text-xs tabular-nums text-muted-foreground">+{media.length - SHOWN_IN_ROW}</span>
      )}
    </div>
  );
}

/** One asset's thumbnail on its own, beside a name the caller already shows. */
export function MediaThumb({ asset, className }: { asset: ManagedAsset; className?: string }) {
  return <DesignThumb format={mediaFormatOf(asset)} seed={asset.id} className={cn("w-10 shrink-0", className)} />;
}

/** For a detail view: every asset with its thumbnail and its name. */
export function MediaList({ media }: { media: readonly ManagedAsset[] }) {
  return (
    <ul className="grid grid-cols-2 gap-2" data-testid="post-media">
      {media.map((asset) => (
        <li key={asset.id} className="flex min-w-0 items-center gap-2 rounded-md border p-1.5">
          <DesignThumb format={mediaFormatOf(asset)} seed={asset.id} label={asset.name} className="w-14 shrink-0" />
          <span className="min-w-0 truncate text-xs" title={asset.name}>{asset.name}</span>
        </li>
      ))}
    </ul>
  );
}
