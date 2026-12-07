/** The card that shows an approval's subject in its channel frame. See `subjectPreview.ts`. */

import { CommunicationPreview } from "@/components/communications/CommunicationPreview";
import { DesignPreview } from "@/components/platform/DesignPreview";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { SubjectPreviewSpec } from "./subjectPreview";

export function SubjectPreviewCard({ spec, className }: { spec: SubjectPreviewSpec; className?: string }) {
  return (
    <Card className={className} data-testid="approval-subject-preview">
      <CardHeading
        title="Subject preview"
        description={
          <>
            {spec.basis}
          </>
        }
      />
      <CardContent className="pb-4">
        {spec.format ? (
          <DesignPreview
            format={spec.format}
            seed={spec.seed}
            brand={spec.brand}
            headline={spec.headline}
            body={spec.body}
          />
        ) : (
          <CommunicationPreview
            seed={spec.seed}
            subject={spec.headline}
            body={spec.body}
            masked={spec.masked}
            brand={spec.brand}
            kinds={spec.kinds ?? []}
          />
        )}
      </CardContent>
    </Card>
  );
}
