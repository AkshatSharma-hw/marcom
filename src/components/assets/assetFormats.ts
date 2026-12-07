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
