/**
 * Which frame an asset's placeholder artwork is drawn in, by media type.
 *
 * Audio has no frame: a sound has nothing to lay out, so it keeps the plain
 * media-type tile instead of borrowing a picture frame it would not fill.
 */

import type { DesignFormat } from "@/components/platform/designFormats";
import type { MediaType } from "@/data/types";

export const MEDIA_FORMAT: Record<Exclude<MediaType, "audio">, DesignFormat> = {
  image: "social",
  video: "video",
  document: "document",
};

/** The frame for a full-size mock-up of the asset on its own. An image stands alone as a printed piece. */
export const MEDIA_STANDALONE_FORMAT: Record<Exclude<MediaType, "audio">, DesignFormat> = {
  image: "print",
  video: "video",
  document: "document",
};

/** The lookups above for a stored value, which falls back to a document if it is one this file has not met. */
export const mediaFormat = (mediaType: string): DesignFormat =>
  (MEDIA_FORMAT as Record<string, DesignFormat | undefined>)[mediaType] ?? "document";

export const standaloneFormat = (mediaType: string): DesignFormat =>
  (MEDIA_STANDALONE_FORMAT as Record<string, DesignFormat | undefined>)[mediaType] ?? "document";

/**
 * ASSET-007. What an image is used as, read from its file name, so a row's thumbnail says
 * "Packshot thumbnail" rather than calling every image a social post. Renders and concepts
 * are display renders; pack shots, sized packs and label close-ups are packshots; the rest
 * are lifestyle images. Other media keep their format's name.
 */
export function thumbnailUseOf(filename: string, mediaType: string, kind?: string): string | undefined {
  if (mediaType !== "image") return undefined;
  const name = filename.toLowerCase();
  if (/render|concept|mock-?up/.test(name)) return "Display render";
  if (kind === "Pack shot" || kind === "Pack" || /pack-?shot|\d+(ml|g|l)\b|close-?up|label/.test(name)) return "Packshot";
  return "Lifestyle image";
}
