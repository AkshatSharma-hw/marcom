/**
 * The thumbnail an asset wears in a row or a tile.
 *
 * No file is stored, so this is placeholder artwork, not the asset. It is picked
 * from the record's id, so the same asset wears the same artwork in the library, on
 * its record and anywhere else it is listed, which is all a thumbnail is for:
 * finding again the thing you just looked at.
 */

import { MediaThumb } from "@/components/dam/shared";
import { DesignThumb } from "@/components/platform/DesignPreview";
import type { MediaType } from "@/data/types";
import { mediaFormat, thumbnailUseOf } from "./assetFormats";

/** ASSET-007: with the file name, an image's thumbnail is named by its use ("Packshot thumbnail"). */
export function AssetThumb({ id, mediaType, filename, className }: { id: string; mediaType: MediaType; filename?: string; className?: string }) {
  if (mediaType === "audio") return <MediaThumb mediaType="audio" className={className} />;
  const use = filename ? thumbnailUseOf(filename, mediaType) : undefined;
  return <DesignThumb format={mediaFormat(mediaType)} seed={id} formatLabel={use} className={className} />;
}
