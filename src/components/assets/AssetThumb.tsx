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
import { mediaFormat } from "./assetFormats";

export function AssetThumb({ id, mediaType, className }: { id: string; mediaType: MediaType; className?: string }) {
  if (mediaType === "audio") return <MediaThumb mediaType="audio" className={className} />;
  return <DesignThumb format={mediaFormat(mediaType)} seed={id} className={className} />;
}
