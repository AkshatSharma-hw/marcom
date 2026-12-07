/**
 * A communication drawn in the frame of the channel it goes out on.
 *
 * The mask is not decided here. A Restricted communication's subject and body
 * are hidden from most roles, and each page already holds that rule; this
 * component takes the subject the page has masked and the page's `masked` flag,
 * and when the flag is set it is handed no body at all, so there is nothing for
 * a frame, a caption or an aria-label to leak.
 */

import { useState } from "react";
import { Lock } from "lucide-react";

import { DesignPreview } from "@/components/platform/DesignPreview";
import { DESIGN_FORMAT_LABELS, type DesignFormat } from "@/components/platform/designFormats";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import type { ChannelKind } from "@/data/types";
import { formatForChannelKind } from "./channelFormat";

export function CommunicationPreview({
  seed,
  subject,
  body,
  masked,
  brand,
  kinds,
  meta,
}: {
  /** The communication's id, so it wears the same artwork everywhere. */
  seed: string;
  /** Already masked by the page where the role may not read it. */
  subject: string;
  /** Leave undefined for a masked record, or one that holds no copy. */
  body?: string;
  masked: boolean;
  brand?: string;
  /** Channel kinds the communication is sent on; empty when none is planned. */
  kinds: readonly ChannelKind[];
  meta?: string;
}) {
  const [picked, setPicked] = useState<ChannelKind | null>(null);
  const kind = picked && kinds.includes(picked) ? picked : kinds[0];
  // With no channel planned there is no frame to choose, so it reads as a plain document.
  const format: DesignFormat = kind ? formatForChannelKind(kind) : "document";

  return (
    <div className="space-y-3">
      {kinds.length > 1 && (
        <SegmentedToggle
          label="Preview channel"
          className="flex-wrap justify-center"
          options={kinds.map((k) => ({ value: k, label: k.charAt(0).toUpperCase() + k.slice(1) }))}
          value={kind ?? kinds[0]}
          onChange={(next) => setPicked(next)}
        />
      )}
      <DesignPreview
        format={format}
        seed={seed}
        brand={brand}
        headline={subject}
        body={masked ? undefined : body}
        meta={meta}
        caption={
          kind
            ? `${DESIGN_FORMAT_LABELS[format]} layout mock-up for the ${kind} channel`
            : "No channel planned yet, so this is drawn as a plain document"
        }
      />
      {masked && (
        <p className="flex items-center justify-center gap-1.5 text-[11px] italic text-muted-foreground">
          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
          Subject and copy are withheld from this preview for your role.
        </p>
      )}
    </div>
  );
}
