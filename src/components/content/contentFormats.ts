/**
 * Which channel frame a piece of content is drawn in.
 *
 * The content list, the content record and the localization previews all ask the
 * same question, and a piece that showed as an email in the list and a web page on
 * its record would read as two different things. One lookup keeps them agreed.
 */

import type { DesignFormat } from "@/components/platform/designFormats";
import type { ChannelKind, ContentType } from "@/data/types";

/** A press release is read as a document, a script is shot as a video. */
export const CONTENT_TYPE_FORMAT: Record<ContentType, DesignFormat> = {
  email: "email",
  post: "social",
  PR: "document",
  script: "video",
  page: "web",
  /* CONT-008: point-of-sale print at the shelf edge. */
  "shelf-talker": "print",
};

/** The frame of the channel a version ships on, where it ships on one. */
export const CHANNEL_KIND_FORMAT: Record<ChannelKind, DesignFormat> = {
  email: "email",
  social: "social",
  web: "web",
  press: "document",
  intranet: "web",
  event: "print",
  SMS: "mobile",
  print: "print",
  ads: "social",
};

/** How the content types read in a sentence ("drawn as a press release"). */
export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  email: "Email",
  post: "Social post",
  PR: "Press release",
  script: "Script",
  page: "Web page",
  "shelf-talker": "Shelf talker",
};

/**
 * The lookups above, for values read from stored records. A record saved by an
 * older build, or a pack with a type this file has not met, must still draw: it
 * falls back to a plain document rather than taking the page down.
 */
export const contentFormat = (type: string): DesignFormat =>
  (CONTENT_TYPE_FORMAT as Record<string, DesignFormat | undefined>)[type] ?? "document";

export const channelFormat = (kind: string): DesignFormat =>
  (CHANNEL_KIND_FORMAT as Record<string, DesignFormat | undefined>)[kind] ?? "document";

export const contentTypeLabel = (type: string): string =>
  (CONTENT_TYPE_LABEL as Record<string, string | undefined>)[type] ?? type;

/**
 * CONT-008: how a type reads in a list cell or a record's header. The short types keep
 * their code ("email", "PR"); a type with no short code reads by its name ("Shelf talker").
 */
export const contentTypeShort = (type: string): string => (type.includes("-") ? contentTypeLabel(type) : type);
