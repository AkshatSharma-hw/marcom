import type { DesignFormat } from "@/components/platform/designFormats";
import type { ManagedAsset } from "@/data/enterprise/channelCreative";
import { mediaKindOf } from "@/data/enterprise/social";

/** The frame a file is drawn in: a picture as a post, a film as a video, anything else as a document. */
export function mediaFormatOf(asset: Pick<ManagedAsset, "name">): DesignFormat {
  const kind = mediaKindOf(asset.name);
  return kind === "image" ? "social" : kind === "video" ? "video" : "document";
}

/** The assets a post points at, in the post's order. One it no longer finds is left out. */
export function mediaOf(assetIds: readonly string[], assets: readonly ManagedAsset[]): ManagedAsset[] {
  return assetIds.flatMap((id) => assets.filter((a) => a.id === id));
}
