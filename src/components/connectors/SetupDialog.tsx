/** FR-5.3.01. One connector: its brand, product, channel and tracking fields. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hasErrors, kindLabel, type DraftErrors } from "@/data/enterprise/channels";
import {
  liveBlockers, missingTrackingFields, templateFor, validateSetupDraft, type ConnectorSetup, type SetupDraft,
} from "@/data/enterprise/connectors";
import { SetupStatusBadge } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

const ALL_PRODUCTS = "all";

export function SetupDialog(props: { env: ConnectorsEnv; setup?: ConnectorSetup; onClose: () => void }) {
  const { env, setup, onClose } = props;
  const [draft, setDraft] = useState<SetupDraft>(
    setup
      ? { brandId: setup.brandId, productId: setup.productId, channelId: setup.channelId, values: setup.values }
      : { brandId: env.brandId, productId: "", channelId: "", values: {} },
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const channel = env.channelOf(draft.channelId);
  const template = channel && templateFor(channel.kind);
  const editable = setup ? env.canEdit(setup.channelId, setup.brandId) : true;
  const blockers = channel ? liveBlockers(draft, channel) : [];
  const required = template?.fields.filter((f) => f.required).length ?? 0;

  const patch = (next: Partial<SetupDraft>) => setDraft((d) => ({ ...d, ...next }));
  const setValue = (key: string, value: string) => {
    setDraft((d) => ({ ...d, values: { ...d.values, [key]: value } }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const check = (live: boolean) =>
    validateSetupDraft(draft, {
      setups: env.setups.records,
      channels: env.channels.records,
      modelOf: env.modelOf,
      setupId: setup?.id,
      live,
    });

  const save = () => {
    const found = check(setup?.status === "Live");
    setErrors(found);
    if (hasErrors(found)) return;
    env.saveSetup(draft, setup);
    toast.success("Connector saved");
    onClose();
  };

  /* The rule decides, not the button: a blocked connector stays as it was, with its entries. */
  const goLive = () => {
    const found = check(true);
    if (hasErrors(found)) {
      setErrors(found);
      return;
    }
    const refused = env.markLive(draft, setup);
    if (refused.length > 0) {
      setErrors({ live: refused.join(" ") });
      return;
    }
    toast.success(`${channel?.name} is live`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{setup ? `${env.channelName(setup.channelId)} connector` : "New connector"}</DialogTitle>
          <DialogDescription>
            Tracking is per brand and product. Each channel kind has its own template, and a connector goes live only when
            every required field holds a planned value.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          {setup ? (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Brand</dt><dd>{env.brandName(setup.brandId)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Product</dt><dd>{env.productName(setup.productId)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Kind</dt><dd>{channel ? kindLabel(channel.kind) : setup.channelId}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Status</dt><dd><SetupStatusBadge status={setup.status} /></dd></div>
            </dl>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <PickList
                id="setup-brand"
                label="Brand"
                value={draft.brandId}
                onChange={(brandId) => patch({ brandId, productId: "", channelId: "", values: {} })}
                options={env.brandOptions.map((id) => ({ value: id, label: env.brandName(id) }))}
                error={errors.brandId}
              />
              <PickList
                id="setup-product"
                label="Product"
                value={draft.productId || ALL_PRODUCTS}
                onChange={(value) => patch({ productId: value === ALL_PRODUCTS ? "" : value })}
                options={[
                  { value: ALL_PRODUCTS, label: "All products" },
                  ...env.productsOf(draft.brandId).map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <div className="sm:col-span-2">
                <PickList
                  id="setup-channel"
                  label="Channel"
                  value={draft.channelId}
                  onChange={(channelId) => patch({ channelId, values: {} })}
                  options={env.addableChannels(draft.brandId).map((c) => ({ value: c.id, label: c.name }))}
                  error={errors.channelId}
                  hint="Only channels that apply to this brand, and that you own."
                />
              </div>
            </div>
          )}

          {template && (
            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-xs text-muted-foreground">
                Tracking fields, {required - missingTrackingFields(template, draft.values).length} of {required} required set
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {template.fields.map((field) => (
                  <Field
                    key={field.key}
                    id={`field-${field.key}`}
                    label={field.required ? `${field.label} (required)` : field.label}
                    error={errors[field.key]}
                    hint={field.setupOnly ? undefined : "Planned value"}
                  >
                    <Input
                      id={`field-${field.key}`}
                      value={draft.values[field.key] ?? ""}
                      inputMode={field.type === "text" ? "text" : "decimal"}
                      disabled={!editable}
                      aria-invalid={Boolean(errors[field.key])}
                      onChange={(e) => setValue(field.key, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </fieldset>
          )}

          {channel && blockers.length > 0 && (
            <div className="rounded-md border p-3 text-xs" data-testid="live-blockers">
              <p className="font-medium">To mark this channel live</p>
              <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                {blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
              {channel.peso === "" && <Link to="/channels" className="mt-1 inline-block text-info underline">Open the channel register</Link>}
            </div>
          )}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
          {editable && setup?.status === "Live" && (
            <Button variant="outline" onClick={() => { env.pauseSetup(setup.id); toast.success("Connector paused"); onClose(); }}>Pause</Button>
          )}
          {editable && <Button variant="outline" onClick={save}>Save</Button>}
          {editable && setup?.status !== "Live" && <Button onClick={goLive}>Mark live</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
