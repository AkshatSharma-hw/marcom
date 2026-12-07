/**
 * The incident's holding statement as it would read on the page it is issued
 * on: a document mock-up drawn from the statement's own title and current copy.
 *
 * The page renders this only where the viewer may read the incident and the
 * statement, so nothing here does any masking of its own.
 */

import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { Content, ContentVersion } from "@/data/types";

export function HoldingStatementCard({
  content,
  version,
  brandName,
}: {
  content: Content;
  /** The statement's current version; absent when none has been written yet. */
  version?: ContentVersion;
  brandName: string;
}) {
  return (
    <Card>
      <CardHeading
        title="Holding statement"
        description={
          <>
            <span className="font-mono">{content.id}</span>
            {version ? ` · ${version.versionNumber} · ${version.locale}` : " · no version written yet"}
          </>
        }
        right={
          <>
            <StatusBadge status={content.status} className="shrink-0" />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <DesignPreview
          format="document"
          seed={content.id}
          brand={brandName}
          headline={content.title}
          body={version?.body}
          meta={version?.versionNumber}
          caption="Document layout mock-up, drawn from the statement's current copy"
        />
        <Link to={`/content/${content.id}`} className="inline-flex text-xs font-medium text-info hover:underline">
          Open the statement →
        </Link>
      </CardContent>
    </Card>
  );
}
