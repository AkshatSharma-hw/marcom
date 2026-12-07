/** FR-6.2.02. The live preview: it reads the unsaved form, so it changes as you type. */

import { useState } from "react";

import { SimulatedChip } from "@/components/programs/shared";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ContentEntry } from "@/data/enterprise/channelCreative";
import {
  CHANNEL_LABELS, DELIVERY_CHANNELS, channelPreview, hostFor,
  type ContentTypeDef, type DeliveryChannel, type EntryForm,
} from "@/data/enterprise/dxp";
import { cn } from "@/lib/utils";

import type { DxpEnv } from "./useDxpEnv";

const DEFAULT_PERSONA = "default";

export function EntryPreview(props: { env: DxpEnv; entry: ContentEntry; type: ContentTypeDef; form: EntryForm }) {
  const { env, entry, type, form } = props;
  const [channel, setChannel] = useState<DeliveryChannel>("web");
  const [persona, setPersona] = useState(DEFAULT_PERSONA);
  const personaId = form.personaIds.includes(persona) ? persona : undefined;

  const preview = channelPreview({
    fields: form.fields,
    type,
    slug: form.slug,
    host: hostFor(entry.brandId, channel, env.seed.domains),
    channel,
    personaId,
    personaName: personaId ? env.personaName(personaId) : undefined,
  });

  return (
    <Card>
      <CardHeading
        title="Live preview"
        right={
          <>
            <SimulatedChip>Simulated render</SimulatedChip>
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={channel} onValueChange={(next) => setChannel(next as DeliveryChannel)}>
            <TabsList className="h-8">
              {DELIVERY_CHANNELS.map((c) => <TabsTrigger key={c} value={c} className="text-xs">{CHANNEL_LABELS[c]}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          {form.personaIds.length > 0 && (
            <Select value={personaId ?? DEFAULT_PERSONA} onValueChange={setPersona}>
              <SelectTrigger className="h-8 w-48" aria-label="Preview as persona"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_PERSONA}>Default content</SelectItem>
                {form.personaIds.map((id) => <SelectItem key={id} value={id}>{env.personaName(id)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
        <div
          data-testid="entry-preview"
          data-channel={channel}
          className={cn("overflow-hidden rounded-md border bg-background", channel === "app" && "mx-auto max-w-[280px] rounded-2xl")}
        >
          {/* DXP-005: the address is on the demo domain, not the brand's live site. */}
          <div className="truncate border-b bg-muted px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
            <span className="mr-1.5 font-sans" data-testid="preview-domain-label">Preview (demo domain)</span>{preview.address}
          </div>
          <div className="space-y-2 p-3">
            <p className={cn("font-medium", channel === "web" ? "text-lg" : "text-sm")}>{preview.heading || "Untitled"}</p>
            {preview.lead && <p className="text-sm text-muted-foreground">{preview.lead}</p>}
            {preview.blocks.map((block) => (
              <div key={block.key}>
                {block.key !== "body" && <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{block.label}</p>}
                <p className="whitespace-pre-line text-sm">{block.text}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {preview.personaNote}.{preview.shortened ? " The app view shortens long text." : ""}
        </p>
      </CardContent>
    </Card>
  );
}
