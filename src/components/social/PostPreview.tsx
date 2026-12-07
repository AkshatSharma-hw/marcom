/** FR-7.4.02. How the post would read on its channel. A mock-up: no network draws it. */

import { FileText, Film, Image as ImageIcon } from "lucide-react";

import { SimulatedChip } from "@/components/programs/shared";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  characterCheck, disclosureLabel, disclosureRequired, mediaKindOf,
  type PostDraft, type SocialAccount, type SocialChannel, type SocialChannelId,
} from "@/data/enterprise/social";
import type { ManagedAsset } from "@/data/enterprise/channelCreative";
import { fmtCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

const FRAME: Record<SocialChannelId, { byline: (brand: string, followers: string) => string; actions: string; response?: boolean }> = {
  professional: { byline: (_, followers) => `${followers} followers`, actions: "Like, comment, repost" },
  community: { byline: (brand) => `Posted by the ${brand} team`, actions: "Reply, upvote" },
  consumer: { byline: (_, followers) => `${followers} followers`, actions: "Like, share" },
  reviews: { byline: (brand) => `Response from ${brand}`, actions: "Helpful", response: true },
  creators: { byline: (brand) => `With ${brand}`, actions: "Like, comment, save" },
};

function MediaTile({ asset }: { asset: ManagedAsset }) {
  const kind = mediaKindOf(asset.name);
  const Icon = kind === "video" ? Film : kind === "image" ? ImageIcon : FileText;
  return (
    <div className="flex min-h-16 flex-col items-center justify-center gap-1 rounded bg-muted p-2 text-center text-[11px] text-muted-foreground">
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="max-w-full truncate">{asset.name}</span>
    </div>
  );
}

interface PostPreviewProps {
  account: SocialAccount;
  channel: SocialChannel;
  brandName: string;
  draft: PostDraft;
  assets: readonly ManagedAsset[];
}

export function PostPreview({ account, channel, brandName, draft, assets }: PostPreviewProps) {
  const frame = FRAME[channel.id];
  const check = characterCheck(draft.copy, channel);
  const folded = channel.foldAt > 0 && check.count > channel.foldAt;
  const visible = folded ? [...draft.copy].slice(0, channel.foldAt).join("") : draft.copy;
  const media = draft.assetIds.flatMap((id) => assets.filter((a) => a.id === id));
  const disclosure = disclosureRequired(draft.kind) && draft.disclosureTag ? disclosureLabel(draft.disclosureTag) : "";

  return (
    <Card data-testid="post-preview" data-channel={channel.id}>
      <CardHeading
        title={<>{channel.label} preview</>}
        right={
          <>
            <SimulatedChip />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-2">
        <div className={cn("space-y-2 rounded-md border p-3", frame.response && "border-l-2 border-l-primary")}>
          <div>
            <div className="text-sm font-medium">{account.handle}</div>
            <div className="text-xs text-muted-foreground">{frame.byline(brandName, fmtCompact(account.followers))}</div>
          </div>
          {disclosure && <p className="text-xs font-medium" data-testid="preview-disclosure">{disclosure}</p>}
          <p className="whitespace-pre-wrap break-words text-sm" dir="auto">
            {visible || <span className="text-muted-foreground">Your post appears here.</span>}
            {folded && <span className="text-muted-foreground"> ...see more</span>}
          </p>
          {media.length > 0 && <div className="grid grid-cols-2 gap-1.5">{media.map((asset) => <MediaTile key={asset.id} asset={asset} />)}</div>}
          <p className="border-t pt-1.5 text-xs text-muted-foreground">{frame.actions}</p>
        </div>
        <p className={cn("text-right text-xs tabular-nums", check.over ? "text-destructive" : "text-muted-foreground")} data-testid="character-count">
          {check.count} of {check.limit} characters
        </p>
      </CardContent>
    </Card>
  );
}
