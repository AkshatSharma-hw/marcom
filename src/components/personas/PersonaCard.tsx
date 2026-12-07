/** FR-3.3.01 and SC-06. One definition, with each brand's behaviour side by side. */

import type { ReactNode } from "react";
import { LineChart, Pencil, Type } from "lucide-react";

import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { MaskMark, Masked } from "@/components/marcomm/Masked";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { canSeeField } from "@/data/enterprise/accessMasking";
import { ownerScopeOf } from "@/data/enterprise/accessOwnerScope";
import {
  DRIFT_CONFIRM_WEEKS, canEditProfile, canTypeBehaviour, fmtRate, personaDescription,
  type PersonaBrandView, type PersonaView,
} from "@/data/enterprise/personas";
import { fmtDate, fmtStamp } from "@/lib/format";
import { DriftAlertBox, DriftBadge, OriginMark } from "./shared";
import type { PersonasActions, PersonasEnv } from "./usePersonasEnv";

interface CardProps {
  env: PersonasEnv;
  actions: PersonasActions;
  view: PersonaView;
  hidden: readonly string[];
  onEditProfile: (view: PersonaView) => void;
  onType: (view: PersonaView, brandId: string) => void;
}

function BrandBehaviour(props: Omit<CardProps, "hidden" | "onEditProfile"> & { brand: PersonaBrandView }) {
  const { env, actions, view, brand, onType } = props;
  const summary = brand.fields.find((f) => f.id === "summary");
  const figures = brand.fields.filter((f) => f.id !== "summary");
  const mayType = !brand.computed && canTypeBehaviour(view.profile, env.actorId, env.role);
  return (
    <section
      className="space-y-2 rounded-md border p-3"
      aria-label={`${view.persona.name} on ${env.brandName(brand.brandId)}`}
      data-testid="brand-behaviour"
      data-brand-id={brand.brandId}
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="text-sm font-medium">{env.brandName(brand.brandId)}</h4>
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Measured {fmtDate(brand.behaviour.measuredOn)}, per {view.unit}</span>
          {brand.computed && <ExternalDataLabel feed="m3.3-weekly-events" compact />}
        </span>
      </div>

      {brand.alerts.map((kase, index) => (
        <DriftAlertBox key={kase.id} env={env} kase={kase} note={index === 0 ? view.persona.driftSignal : undefined} />
      ))}
      {brand.watching.map((kase) => (
        <p key={kase.id} className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" data-testid="drift-watching">
          <DriftBadge state={kase.state} />
          {env.metricLabel(kase.eventName)} is beyond its threshold for {kase.weeksBeyond} of the {DRIFT_CONFIRM_WEEKS} weeks an alert needs.
        </p>
      ))}
      {brand.answered.map((kase) => (
        <p key={kase.id} className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" data-testid="drift-answered">
          <DriftBadge state={kase.state} />
          {env.metricLabel(kase.eventName)} is still beyond its threshold. This run will not alert again.
        </p>
      ))}

      {summary && (
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-muted-foreground">
            {summary.label} <OriginMark field={summary} />
          </div>
          <p className="text-sm" data-testid="behaviour-summary">{summary.value}</p>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        {figures.map((field) => (
          <div key={field.id} data-testid="behaviour-field" data-field-id={field.id}>
            <dt className="flex flex-wrap items-center gap-1.5 text-muted-foreground">{field.label} <OriginMark field={field} /></dt>
            <dd className="font-medium tabular-nums">{field.value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        {brand.computed ? (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => actions.openTimeline(view.id, brand.brandId)}>
            <LineChart className="mr-1 h-3 w-3" aria-hidden="true" /> Timeline
          </Button>
        ) : (
          <>
            <span className="text-xs text-muted-foreground">No event data on this brand yet, so these fields are typed.</span>
            {mayType && (
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onType(view, brand.brandId)}>
                <Type className="mr-1 h-3 w-3" aria-hidden="true" /> Type behaviour
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function PersonaCard(props: CardProps) {
  const { env, view, hidden, onEditProfile } = props;
  const { persona, profile } = view;
  const on = (id: string) => !hidden.includes(id);
  const facts: [string, string, ReactNode][] = [
    ["consent", "Consent rate", <Masked key="consent" field="persona.cohort" value={fmtRate(persona.consentedPct)} />],
    ["readiness", "Data readiness", fmtRate(persona.dataReadiness)],
    ["confidence", "Confidence", fmtRate(persona.confidence * 100)],
    /* SC-06: a persona is defined once and used by many brands, so it names no brand. */
    ["owner", "Owner scope", ownerScopeOf({ brandIds: [] })],
    ["version", "Version", `v${persona.version}`],
    ["refresh", "Last refresh", `${fmtStamp(persona.lastRefreshedAt)} UTC`],
  ];
  return (
    <Card data-testid="persona-card" data-persona-id={view.id}>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold">{persona.name}</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="font-normal">{profile.businessModel}</Badge>
              <Badge variant="outline" className="font-normal">{profile.roleType}</Badge>
              <span className="text-xs text-muted-foreground">Owner: {env.personName(profile.ownerStakeholderId)}</span>
            </div>
          </div>
          {canEditProfile(profile, env.actorId, env.role) && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" aria-label={`Edit profile of ${persona.name}`} onClick={() => onEditProfile(view)}>
              <Pencil className="mr-1 h-3 w-3" aria-hidden="true" /> Edit profile
            </Button>
          )}
        </div>

        {on("description") && (
          <p className="text-sm text-muted-foreground" data-testid="persona-description">
            {canSeeField(env.role, "persona.transactional") ? personaDescription(persona) : <>{persona.demographics} <MaskMark /></>}
          </p>
        )}

        <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs">
          {facts.filter(([id]) => on(id)).map(([id, label, value]) => (
            <div key={id} data-testid={`persona-${id}`}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-3 lg:grid-cols-2">
          {view.brands.map((brand) => <BrandBehaviour key={brand.brandId} {...props} brand={brand} />)}
        </div>
      </CardContent>
    </Card>
  );
}
