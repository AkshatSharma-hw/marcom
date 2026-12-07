/**
 * What an approver would be looking at, where the subject is something to look
 * at: content, one of its versions, a communication or an asset.
 *
 * It resolves to the record's own words and nothing else. A brief, a campaign,
 * a budget or a brand has no layout to draw, so those resolve to nothing and
 * the page shows no preview for them.
 */

import { distinctKinds } from "@/components/communications/channelFormat";
import { MASKED_SUBJECT, communicationMasked } from "@/components/communications/restricted";
import type { DesignFormat } from "@/components/platform/designFormats";
import type { Approval, ChannelKind, ContentType, MediaType, SeedDB } from "@/data/types";

const FORMAT_BY_CONTENT: Record<ContentType, DesignFormat> = {
  email: "email",
  post: "social",
  PR: "document",
  // A script is read as text before it is ever shot.
  script: "document",
  page: "web",
  "shelf-talker": "print",
};

/* Audio has no frame to be drawn in, so an audio asset gets no preview. */
const FORMAT_BY_MEDIA: Partial<Record<MediaType, DesignFormat>> = {
  image: "social",
  video: "video",
  document: "document",
};

export interface SubjectPreviewSpec {
  seed: string;
  brand: string;
  headline: string;
  body?: string;
  /** Under the card title: what is drawn and from which record. */
  basis: string;
  /** A fixed frame, for content and assets. */
  format?: DesignFormat;
  /** The channel kinds to offer, for a communication. */
  kinds?: ChannelKind[];
  /** True when the subject and copy are withheld from this role. */
  masked: boolean;
}

export function resolveSubjectPreview(
  db: SeedDB,
  approval: Pick<Approval, "subjectEntity" | "subjectId" | "subjectVersionId">,
  role: string,
): SubjectPreviewSpec | null {
  const brandName = (brandId: string | undefined): string =>
    db.brands.find((b) => b.id === brandId)?.name ?? db.org.name;

  switch (approval.subjectEntity) {
    case "Content":
    case "ContentVersion": {
      const ownVersion =
        approval.subjectEntity === "ContentVersion"
          ? db.contentVersions.find((v) => v.id === approval.subjectId)
          : undefined;
      const content = db.contents.find(
        (c) => c.id === (ownVersion ? ownVersion.contentId : approval.subjectId),
      );
      if (!content) return null;
      const version =
        ownVersion ??
        db.contentVersions.find((v) => v.id === (approval.subjectVersionId ?? content.currentVersionId));
      return {
        seed: content.id,
        brand: brandName(content.brandId),
        headline: content.title,
        body: version?.body,
        format: FORMAT_BY_CONTENT[content.contentType],
        masked: false,
        basis: version
          ? `${version.versionNumber} (${version.locale}) of this ${content.contentType} content, the version under decision.`
          : `The title only: this ${content.contentType} content has no version to draw.`,
      };
    }
    case "Communication": {
      const communication = db.communications.find((c) => c.id === approval.subjectId);
      if (!communication) return null;
      const masked = communicationMasked(communication, role);
      const kinds = distinctKinds(
        db.channelExecutions
          .filter((x) => x.communicationId === communication.id)
          .map((x) => db.channels.find((ch) => ch.id === x.channelId)?.channelKind),
      );
      const activity = db.campaignActivities.find((a) => a.id === communication.campaignActivityId);
      const campaign = activity ? db.campaigns.find((c) => c.id === activity.campaignId) : undefined;
      return {
        seed: communication.id,
        brand: brandName(campaign?.brandId),
        headline: masked ? MASKED_SUBJECT : communication.subject,
        body: masked ? undefined : communication.body,
        kinds,
        masked,
        basis: masked
          ? "The layout of the send. Its subject and copy are restricted for your role."
          : communication.body !== undefined
            ? "The subject and message body, in the frame of each channel it is sent on."
            : "The subject, in the frame of each channel it is sent on. No copy is written on the communication.",
      };
    }
    case "Asset": {
      const asset = db.assets.find((a) => a.id === approval.subjectId);
      const format = asset ? FORMAT_BY_MEDIA[asset.mediaType] : undefined;
      if (!asset || !format) return null;
      return {
        seed: asset.id,
        brand: brandName(asset.brandId),
        headline: asset.filename,
        format,
        masked: false,
        basis: `A ${asset.mediaType} asset. The app stores no file, so the artwork stands in for it.`,
      };
    }
    default:
      return null;
  }
}
