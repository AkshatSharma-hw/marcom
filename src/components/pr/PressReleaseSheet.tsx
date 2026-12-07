/**
 * A press release as it would be read: a document-format preview drawn from the
 * content record's title and its current version, with the record's facts
 * under it.
 *
 * Read-only. The release is a Content record and is edited in the content
 * studio, which this sheet links to where the role can open it. The body is
 * shown on the same condition, so the sheet is never a second way to read copy
 * the studio would not show.
 */

import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

import { FieldGrid, type FieldItem } from "@/components/communications/FieldGrid";
import { ClassificationChip } from "@/components/marcomm/CommsChips";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Content, SeedDB } from "@/data/types";
import { fmtDate } from "@/lib/format";

export function PressReleaseSheet({
  db,
  release,
  canOpenContent,
  onClose,
}: {
  db: SeedDB;
  release: Content;
  /** Whether this role can open the content studio, and so read the copy. */
  canOpenContent: boolean;
  onClose: () => void;
}) {
  const versions = db.contentVersions.filter((v) => v.contentId === release.id);
  const current = versions.find((v) => v.id === release.currentVersionId);
  const campaign = db.campaigns.find((c) => c.id === release.campaignId);
  const brand = db.brands.find((b) => b.id === release.brandId)?.name ?? db.org.name;
  const owner = db.stakeholders.find((s) => s.id === release.ownerStakeholderId)?.name ?? release.ownerStakeholderId;
  const locales = [...new Set(versions.map((v) => v.locale))];

  const fields: FieldItem[] = [
    { label: "Status", value: <StatusBadge status={release.status} /> },
    { label: "Classification", value: <ClassificationChip classification={release.classification} /> },
    { label: "Brand", value: brand },
    { label: "Owner", value: owner },
    { label: "Current version", value: current ? `${current.versionNumber} · ${current.locale}` : "None drafted" },
    { label: "Updated", value: <span className="tabular-nums">{fmtDate(release.updatedAt)}</span> },
    { label: "Campaign", value: campaign ? campaign.name : "Not linked to a campaign", wide: true },
    {
      label: "Versions",
      value:
        versions.length === 0
          ? "None"
          : `${versions.length} across ${locales.length} ${locales.length === 1 ? "locale" : "locales"} (${locales.join(", ")})`,
      wide: true,
    },
  ];

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{release.title}</SheetTitle>
          <SheetDescription className="font-mono text-xs">{release.id}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <DesignPreview
            format="document"
            seed={release.id}
            brand={brand}
            headline={release.title}
            body={canOpenContent ? current?.body : undefined}
            meta="Press release"
            caption={
              !current
                ? "Document layout mock-up. No version is drafted yet, so only the title is drawn."
                : canOpenContent
                  ? `Document layout mock-up of ${current.versionNumber}, the current version`
                  : "Document layout mock-up. The copy is read in the content studio."
            }
          />

          <FieldGrid fields={fields} />

          {canOpenContent && (
            <Link
              to={`/content/${release.id}`}
              className="inline-flex items-center gap-1 rounded-sm text-sm text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open in the content studio
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
