/** Scenario coverage: an audience built from a persona, subject to M2.2's minimum size. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { personaOptions } from "@/data/enterprise/adtech";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

export function PersonaAudienceDialog({ env, onClose }: { env: AdtechEnv; onClose: () => void }) {
  const brands = env.scopedBrandIds.filter(env.canUpload);
  const [brandId, setBrandId] = useState(brands.length === 1 ? brands[0] : "");
  const [personaId, setPersonaId] = useState("");
  const [error, setError] = useState<string>();

  const options = brandId ? personaOptions(brandId, env.db.customerPersonas, env.ctx) : [];
  const picked = options.find((o) => o.personaId === personaId);

  const save = () => {
    if (!picked) {
      setError("Choose a persona.");
      return;
    }
    const refused = adtechActions(env).buildPersonaAudience(brandId, picked);
    if (refused) {
      setError(refused);
      return;
    }
    toast.success("Audience built. Upload it to an ad platform to see its match rate.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Build audience from persona</DialogTitle>
          <DialogDescription>Takes everyone this brand holds under the persona. The minimum audience size is {env.minimum}.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={{ persona: error }} />
        <div className="space-y-3">
          <PickList
            label="Brand"
            value={brandId}
            onChange={(id) => { setBrandId(id); setPersonaId(""); setError(undefined); }}
            options={brands.map((id) => ({ value: id, label: env.brandName(id) }))}
          />
          <PickList
            label="Persona"
            value={personaId}
            onChange={(id) => { setPersonaId(id); setError(undefined); }}
            options={options.map((o) => ({ value: o.personaId, label: `${o.name}, ${o.members} people` }))}
            placeholder={brandId && options.length === 0 ? "No people under any persona" : "Choose"}
          />
          <Field label="Destinations" hint="Saved to every ad platform, as an active audience." error={error}>
            <p className="text-sm">{env.destinations.map((d) => d.name).join(", ")}</p>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Build audience</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
