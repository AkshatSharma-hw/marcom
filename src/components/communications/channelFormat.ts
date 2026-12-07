/** Which design frame a channel kind is previewed in. */

import type { DesignFormat } from "@/components/platform/designFormats";
import type { ChannelKind } from "@/data/types";

const FORMAT_BY_KIND: Record<ChannelKind, DesignFormat> = {
  email: "email",
  social: "social",
  web: "web",
  intranet: "web",
  SMS: "mobile",
  press: "document",
  print: "print",
  // An event is promoted through its listing page, and an ad runs in a feed.
  event: "web",
  ads: "social",
};

export const formatForChannelKind = (kind: ChannelKind): DesignFormat => FORMAT_BY_KIND[kind];

/** The channel kinds a set of sends goes out on, each once, in first-seen order. */
export function distinctKinds(kinds: readonly (ChannelKind | undefined)[]): ChannelKind[] {
  const seen: ChannelKind[] = [];
  for (const kind of kinds) if (kind && !seen.includes(kind)) seen.push(kind);
  return seen;
}
