/**
 * One code or link, opened from the list: what it is tied to, its campaign
 * window, and every recorded use with whether it fell inside that window.
 * Read only: a use is still recorded, and a code paused, from the list.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  codeAddress, codeState, outsideWindowUses, usageCount, type TrackingCode,
} from "@/data/enterprise/connectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { CodeStateBadge } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

export function CodeDetailSheet({ env, code, onClose }: { env: ConnectorsEnv; code: TrackingCode; onClose: () => void }) {
  const campaign = env.campaignOf(code.campaignId);
  const outside = outsideWindowUses(code, campaign);
  const outsideCount = outside.reduce((total, use) => total + use.count, 0);
  const newestFirst = [...code.uses].sort((a, b) => b.on.localeCompare(a.on, DEFAULT_LOCALE));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="code-detail">
        <SheetHeader>
          <SheetTitle className="break-all font-mono text-base">{codeAddress(code)}</SheetTitle>
          <SheetDescription>
            {code.kind} · <Code>{code.id}</Code>
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <CodeStateBadge state={codeState(code, campaign)} />
            {outsideCount > 0
              ? <StatusBadge status="Failed">{plural(outsideCount, "use")} outside window</StatusBadge>
              : <span className="text-xs text-muted-foreground">Every use in window</span>}
          </div>

          <FactGrid>
            <Fact label="Channel">{env.channelName(code.channelId)}</Fact>
            <Fact label="Brand">{env.brandName(code.brandId)}</Fact>
            <Fact label="Campaign">{env.campaignName(code.campaignId)}</Fact>
            <Fact label="Campaign window">
              {campaign ? `${fmtDateShort(campaign.startDate)} to ${fmtDateShort(campaign.endDate)}` : "No campaign"}
            </Fact>
            <Fact label="Product">{env.productName(code.productId)}</Fact>
            <Fact label="Persona">{env.personaName(code.personaId)}</Fact>
            {code.kind === "Redirect link" && <Fact label="Destination" wide><span className="break-all">{code.destination || "Not set"}</span></Fact>}
            <Fact label="Usage"><span className="tabular-nums">{usageCount(code).toLocaleString(DEFAULT_LOCALE)}</span></Fact>
            <Fact label="Paused">{code.paused ? "Yes" : "No"}</Fact>
          </FactGrid>

          <DetailSection title="Recorded uses" chip={plural(code.uses.length, "entry", "entries")}>
            {newestFirst.length === 0 ? (
              <p className="text-xs text-muted-foreground">No use has been recorded for this {code.kind === "Promo code" ? "code" : "link"} yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Used on</TableHead>
                      <TableHead className="text-right">Uses</TableHead>
                      <TableHead>Window check</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {newestFirst.map((use, index) => (
                      <TableRow key={`${use.on}-${index}`}>
                        <TableCell>{fmtDateShort(use.on)}</TableCell>
                        <TableCell className="text-right tabular-nums">{use.count.toLocaleString(DEFAULT_LOCALE)}</TableCell>
                        <TableCell>
                          {outside.includes(use)
                            ? <StatusBadge status="Failed">Outside window</StatusBadge>
                            : <span className="text-xs text-muted-foreground">In window</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Uses are simulated redemptions, recorded by hand with the date they happened.</p>
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
