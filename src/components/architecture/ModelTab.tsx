/** FR-4.1.03. The model selector for each portfolio, and the log of every change. */

import { useState } from "react";
import { History } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import {
  ARCHITECTURE_MODELS, CEO_ROLE, MODEL_DESCRIPTIONS, applyModelChange, cardsNeedingUpdate, hasErrors,
  validateModelChange,
  type ArchitectureModel, type FieldErrors, type ModelChange, type PortfolioModel,
} from "@/data/enterprise/architecture";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { BusinessModelTag, ChangeBadge, PickList, SectionTitle } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

function Impact(props: { env: ArchitectureEnv; portfolio: PortfolioModel; model: ArchitectureModel; onOpenCard: (brandId: string) => void }) {
  const { env, portfolio, model, onOpenCard } = props;
  const impacts = cardsNeedingUpdate(portfolio, model, { cards: env.cards.records, roles: env.roles.records });
  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Brand cards affected" data-testid="model-impact">
      <SectionTitle>
        {impacts.length > 0 ? `${plural(impacts.length, "brand card")} would need updating` : "No brand card would need updating"}
      </SectionTitle>
      {impacts.length === 0 && <p className="text-xs text-muted-foreground">Every card in the {portfolio.name} already fits {model}.</p>}
      <ul className="space-y-1.5">
        {impacts.map((impact) => (
          <li key={impact.cardId} data-testid="impact-row" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{env.brandName(impact.brandId)}</span>
            <span className="flex-1 text-xs text-muted-foreground">{impact.reasons.join(" ")}</span>
            <Button variant="outline" size="sm" aria-label={`Open card for ${env.brandName(impact.brandId)}`} onClick={() => onOpenCard(impact.brandId)}>Open card</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ModelPanel(props: { env: ArchitectureEnv; portfolio: PortfolioModel; onOpenCard: (brandId: string) => void }) {
  const { env, portfolio, onOpenCard } = props;
  const executives = env.db.stakeholders.filter((s) => s.role === CEO_ROLE);
  const [toModel, setToModel] = useState<ArchitectureModel>(portfolio.model);
  const [reason, setReason] = useState("");
  const [approver, setApprover] = useState(executives[0]?.id ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const editable = env.canEdit && !env.lockReason;
  const changing = toModel !== portfolio.model;
  const context = { cards: env.cards.records, roles: env.roles.records };

  const save = () => {
    const draft = { toModel, reason, approverStakeholderId: approver };
    const found = validateModelChange(draft, portfolio, env.db.stakeholders);
    setErrors(found);
    if (hasErrors(found) || !editable || !env.working) return;
    const result = applyModelChange({
      draft, portfolio, working: env.working, published: env.published, log: env.modelChanges.records,
      actorId: env.actorId, on: DEMO_NOW_ISO, context,
    });
    for (const id of result.supersededIds) env.modelChanges.updateIn(id, { status: "Superseded" });
    env.modelChanges.createIn(result.entry, "MCH-");
    env.versions.updateIn(env.working.id, { portfolios: result.portfolios });
    toast.success(`${portfolio.name} is now ${toModel} in version ${env.working.version}`, {
      description: result.entry.status === "Reverted" ? "Back to the published model, so no CEO approval is needed." : `Logged with ${env.personName(approver)} as approver.`,
    });
    setReason("");
  };

  return (
    <div className="space-y-4">
      <RadioGroup
        aria-label={`Model for the ${portfolio.name}`}
        value={toModel}
        onValueChange={(value) => setToModel(value as ArchitectureModel)}
        className="grid gap-3 md:grid-cols-3"
        disabled={!editable}
      >
        {ARCHITECTURE_MODELS.map((model) => (
          <Label
            key={model}
            htmlFor={`model-${model}`}
            className={cn("flex cursor-pointer flex-col gap-1.5 rounded-md border p-3 font-normal", toModel === model && "border-primary", !editable && "cursor-not-allowed")}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <RadioGroupItem id={`model-${model}`} value={model} aria-label={model} />
              {model}
              {portfolio.model === model && <Badge variant="outline" className="font-normal">Current</Badge>}
            </span>
            <span className="text-xs text-muted-foreground">{MODEL_DESCRIPTIONS[model]}</span>
          </Label>
        ))}
      </RadioGroup>

      <Impact env={env} portfolio={portfolio} model={toModel} onOpenCard={onOpenCard} />

      {changing && editable && (
        <div className="space-y-3 rounded-md border p-3">
          <ErrorSummary errors={errors} />
          <Field id="model-reason" label="Reason for the change" error={errors.reason}>
            <Textarea id="model-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <PickList
            label="Approver"
            value={approver}
            onChange={setApprover}
            options={executives.map((s) => ({ value: s.id, label: `${s.name}, CEO (${CEO_ROLE} role)` }))}
            placeholder="Choose the approver"
            error={errors.approverStakeholderId}
            hint="A model change needs the CEO as well as the CMO, when the version is approved."
          />
          <Button onClick={save}>Save model change</Button>
        </div>
      )}
    </div>
  );
}

export function ModelTab({ env, onOpenCard }: { env: ArchitectureEnv; onOpenCard: (brandId: string) => void }) {
  const [pickedId, setPickedId] = useState("");
  const portfolio = env.scopedPortfolios.find((p) => p.id === pickedId) ?? env.scopedPortfolios[0];
  const rows = [...env.scopedChanges].sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE));

  const columns: Column<ModelChange>[] = [
    { key: "date", label: "Requested", sort: (c) => c.requestedOn, csv: (c) => c.requestedOn, cell: (c) => <span className="whitespace-nowrap">{fmtDateShort(c.requestedOn)}</span> },
    { key: "portfolio", label: "Portfolio", sort: (c) => c.portfolioName, csv: (c) => c.portfolioName, cell: (c) => c.portfolioName },
    { key: "change", label: "Change", csv: (c) => `${c.fromModel} to ${c.toModel}`, cell: (c) => <span className="block min-w-40 text-xs">{c.fromModel} to {c.toModel}</span> },
    { key: "reason", label: "Reason", csv: (c) => c.reason, cell: (c) => <span className="block min-w-56 text-xs">{c.reason}</span> },
    { key: "approver", label: "Approver", sort: (c) => env.personName(c.approverStakeholderId), csv: (c) => env.personName(c.approverStakeholderId), cell: (c) => <span className="whitespace-nowrap text-xs">{env.personName(c.approverStakeholderId)}</span> },
    { key: "status", label: "Status", sort: (c) => c.status, csv: (c) => c.status, cell: (c) => <ChangeBadge status={c.status} /> },
    { key: "by", label: "Requested by", csv: (c) => env.personName(c.requestedByStakeholderId), cell: (c) => <span className="text-xs">{env.personName(c.requestedByStakeholderId)}</span> },
    { key: "cards", label: "Cards affected", sort: (c) => c.affectedCardIds.length, csv: (c) => c.affectedCardIds.length, right: true, cell: (c) => c.affectedCardIds.length },
    { key: "version", label: "Version", csv: (c) => c.versionId, cell: (c) => <span className="text-xs">{c.versionId}</span> },
  ];

  return (
    <div className="space-y-6">
      {portfolio ? (
        <section className="space-y-3" aria-label="Model selector">
          <div className="flex flex-wrap items-center gap-2">
            {env.scopedPortfolios.map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant={p.id === portfolio.id ? "default" : "outline"}
                aria-pressed={p.id === portfolio.id}
                onClick={() => setPickedId(p.id)}
              >
                {p.name}: {p.model}
              </Button>
            ))}
          </div>
          {/* A div, not a p: the tag is a Badge, which is a div, and a div inside
              a paragraph is invalid markup that React warns about on every render. */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <BusinessModelTag model={portfolio.businessModel} />
            {portfolio.brandIds.map(env.brandName).join(", ")}. Several brand models can run side by side, one per portfolio.
          </div>
          <ModelPanel key={`${portfolio.id}:${portfolio.model}`} env={env} portfolio={portfolio} onOpenCard={onOpenCard} />
        </section>
      ) : (
        <EmptyState icon={History} title="No portfolio in this scope" hint="A portfolio holds the brands that share one architecture model." />
      )}

      <section className="space-y-2" aria-label="Model change log">
        <SectionTitle>Model change log</SectionTitle>
        <DataList
          id="architecture-model-log"
          rows={rows}
          columns={columns}
          text={(c) => `${c.portfolioName} ${c.fromModel} ${c.toModel} ${c.reason} ${env.personName(c.approverStakeholderId)}`}
          statusOf={(c) => c.status}
          statusLabel="statuses"
          defaultHidden={["by", "version"]}
          empty={<EmptyState icon={History} title="No model changes in this scope" hint="Each model change is logged here with its approver and reason." />}
        />
      </section>
    </div>
  );
}
