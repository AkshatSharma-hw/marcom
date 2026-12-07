/**
 * FR-8.1.02 with the B2B and B2C reads: paths, pipeline or revenue, accounts and personas.
 * ATTR-004: a retailer-selling company keeps the account view and its value in the headline,
 * worded as trade accounts and sell-in value (XC-010 vocabulary).
 */

import { useState } from "react";
import { Route, Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  JOURNEY_KIND_LABEL, MAX_PATH_TOUCHES, MIN_PATH_CONVERSIONS, accountInfluence, journeyPaths, modelLabel,
  personaCut, startingModel, valueAttribution,
  type AccountInfluenceRow, type Journey, type JourneyKind, type JourneyPath, type PathView, type PersonaCutRow, type ValueChannelRow,
} from "@/data/enterprise/attribution";
import { periodLabel } from "@/data/enterprise/connectors";
import { term, unitWord } from "@/data/enterprise/vocabulary";
import { fmtDateShort, plural } from "@/lib/format";
import { ATTRIBUTION_MODELS } from "@/services/attribution";
import { pct } from "./format";
import { Money, SimulationNote } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

function PathSection(props: { env: AttributionEnv; kind: JourneyKind; journeys: readonly Journey[]; minimum: number }) {
  const { env, kind, journeys, minimum } = props;
  const view: PathView = journeyPaths(journeys, minimum);
  const sequence = (r: JourneyPath) => r.sequence.map(env.channelName).join(" > ");
  const columns: Column<JourneyPath>[] = [
    { key: "path", label: "Channel sequence", cell: (r) => <span data-testid="journey-path" data-conversions={r.conversions}>{sequence(r)}</span>, sort: sequence, csv: sequence },
    { key: "touches", label: "Touches shown", right: true, cell: (r) => r.touches, sort: (r) => r.touches, csv: (r) => r.touches },
    { key: "average", label: "Average journey touches", right: true, cell: (r) => r.averageTouches.toFixed(1), sort: (r) => r.averageTouches, csv: (r) => r.averageTouches.toFixed(1) },
    { key: "conversions", label: "Conversions", right: true, cell: (r) => r.conversions, sort: (r) => r.conversions, csv: (r) => r.conversions },
    { key: "share", label: "Share of conversions", right: true, cell: (r) => pct(r.sharePct), sort: (r) => r.sharePct, csv: (r) => pct(r.sharePct) },
    { key: "value", label: "Value", right: true, money: view.currency, cell: (r) => <Money value={r.value} currency={view.currency} />, sort: (r) => r.value, csv: (r) => r.value },
  ];
  return (
    <Card data-testid={`paths-${kind}`}>
      <CardHeading title={<>Typical paths, {term(JOURNEY_KIND_LABEL[kind])}</>} icon={<Route />} className="pb-2" />
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground" data-testid="hidden-paths" data-hidden={view.hiddenPaths}>
          {plural(view.hiddenPaths, "path")} with {plural(view.hiddenConversions, "conversion")} hidden, below the minimum of {plural(minimum, "conversion")}.
        </p>
        <DataList
          id={`attribution-paths-${kind}`}
          rows={view.visible}
          columns={columns}
          text={sequence}
          statusOf={(r) => plural(r.touches, "touch", "touches")}
          statusLabel="touch counts"
          empty={<p className="text-sm text-muted-foreground">No path reaches the minimum in this period. Lower the minimum or choose a longer period.</p>}
        />
        {view.byTouches.length > 0 && (
          <div className="overflow-x-auto rounded-md border" data-testid="paths-by-touches">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Touches in the journey</TableHead>
                  <TableHead className="text-right">Paths</TableHead>
                  <TableHead className="text-right">Conversions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.byTouches.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.touches}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.paths}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.conversions}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function JourneysTab({ env, onCurrentPeriod }: { env: AttributionEnv; onCurrentPeriod: () => void }) {
  const [rawMinimum, setRawMinimum] = useState(String(MIN_PATH_CONVERSIONS));
  const parsed = Number(rawMinimum);
  const invalid = !Number.isInteger(parsed) || parsed < 1;
  const minimum = invalid ? MIN_PATH_CONVERSIONS : parsed;

  const { accounts, profiles, pipeline } = env.journeys;
  const valued = [...pipeline, ...profiles];
  const value = valueAttribution(valued);
  const money = (amount: number) => env.money(amount, value.currency);
  const modelKey = env.defaultModelKey ?? startingModel(env.selectedModel ?? "mixed");
  const personas = personaCut([...pipeline, ...accounts, ...profiles], modelKey);
  const influence = accountInfluence({ ...env.journeyRecords, brandIds: env.selectedBrandIds }, env.periodId)
    .filter((r) => !env.regionId || r.regionId === env.regionId);

  const valueColumns: Column<ValueChannelRow>[] = [
    { key: "channel", label: "Channel", cell: (r) => <span className="font-medium">{env.channelName(r.id)}</span>, sort: (r) => env.channelName(r.id), csv: (r) => env.channelName(r.id) },
    ...ATTRIBUTION_MODELS.map((m): Column<ValueChannelRow> => ({
      key: m.key, label: m.label, right: true, money: value.currency, cell: (r) => <Money value={r.credited[m.key]} currency={value.currency} />, sort: (r) => r.credited[m.key], csv: (r) => r.credited[m.key],
    })),
  ];
  const influenceColumns: Column<AccountInfluenceRow>[] = [
    { key: "account", label: term("Account"), cell: (r) => <span className="font-medium">{r.name}</span>, sort: (r) => r.name, csv: (r) => r.name },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "tier", label: "Tier", cell: (r) => r.tier, sort: (r) => r.tier, csv: (r) => r.tier },
    { key: "touches", label: "Touches", right: true, cell: (r) => r.touches, sort: (r) => r.touches, csv: (r) => r.touches },
    { key: "channels", label: "Channels", cell: (r) => r.channels.map(env.channelName).join(", "), csv: (r) => r.channels.map(env.channelName).join(", ") },
    { key: "last", label: "Last touch", cell: (r) => fmtDateShort(r.lastTouch), sort: (r) => r.lastTouch, csv: (r) => r.lastTouch },
    { key: "open", label: term("Open pipeline"), right: true, money: (r) => r.currency, cell: (r) => <Money value={r.openPipeline} currency={r.currency} />, sort: (r) => r.openPipeline, csv: (r) => r.openPipeline },
    { key: "won", label: "Won", right: true, money: (r) => r.currency, cell: (r) => <Money value={r.wonValue} currency={r.currency} />, sort: (r) => r.wonValue, csv: (r) => r.wonValue },
    { key: "influence", label: "Influence", cell: (r) => r.influence, sort: (r) => r.influence, csv: (r) => r.influence },
  ];
  const personaColumns: Column<PersonaCutRow>[] = [
    { key: "persona", label: "Persona", cell: (r) => <span className="font-medium">{env.personaName(r.id)}</span>, sort: (r) => env.personaName(r.id), csv: (r) => env.personaName(r.id) },
    { key: "conversions", label: "Conversions credited", right: true, cell: (r) => r.conversions.toFixed(1), sort: (r) => r.conversions, csv: (r) => r.conversions },
    { key: "value", label: "Value credited", right: true, money: personas.currency, cell: (r) => <Money value={r.value} currency={personas.currency} />, sort: (r) => r.value, csv: (r) => r.value },
  ];

  const noJourneys = accounts.length + profiles.length === 0;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="path-minimum" label="Minimum conversions per path" error={invalid ? "Enter a whole number, 1 or more." : undefined} hint={`A path shows its last ${MAX_PATH_TOUCHES} touches.`}>
          <Input id="path-minimum" type="number" min={1} value={rawMinimum} onChange={(e) => setRawMinimum(e.target.value)} />
        </Field>
      </div>
      {noJourneys && <EmptyState icon={Route} title={`No conversion reached a journey in ${periodLabel(env.periodId)}.`} hint="Paths show here once a tracked conversion or purchase lands." action={{ label: "Show the current quarter", onClick: onCurrentPeriod }} />}
      {accounts.length > 0 && <PathSection env={env} kind="account" journeys={accounts} minimum={minimum} />}
      {profiles.length > 0 && (
        <>
          <PathSection env={env} kind="profile" journeys={profiles} minimum={minimum} />
          <SimulationNote>No per-person touch log exists, so each B2C conversion draws its touches from what the brand delivered before that date.</SimulationNote>
        </>
      )}

      <Card data-testid="value-attribution">
        <CardHeading
          title={<>{env.lens.title}, {periodLabel(env.periodId)}</>}
          right={
            <>
              <ConfidenceChip label="Modelled" />
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground" data-testid="value-total">
            {env.lens.valueLabel}: {money(value.total)}{env.lens.moneyPerUnit ? `, per ${unitWord(env.lens.unit)}` : ""}. {env.lens.showsPipeline ? `Open and won ${term("opportunities")} are spread across the touches on their ${term("account")}.` : ""} {env.lens.showsRevenue ? "Tracked purchases and conversions are spread across the touches before them." : ""}
          </p>
          <DataList
            id="attribution-value"
            rows={value.rows}
            columns={valueColumns}
            text={(r) => env.channelName(r.id)}
            empty={<p className="text-sm text-muted-foreground">No {term("pipeline")} or revenue has a touch in this period. It shows here once one does.</p>}
          />
        </CardContent>
      </Card>

      {env.lens.showsPipeline && (
        <Card data-testid="account-influence">
          <CardHeading title={term("Account influence")} className="pb-2" />
          <CardContent>
            <DataList
              id="attribution-accounts"
              rows={influence}
              columns={influenceColumns}
              text={(r) => r.name}
              statusOf={(r) => r.influence}
              statusLabel="influence"
              defaultHidden={["won"]}
              empty={<p className="text-sm text-muted-foreground">No {term("account")} was touched in this period. They list here once marketing reaches them.</p>}
            />
          </CardContent>
        </Card>
      )}

      <Card data-testid="persona-cut">
        <CardHeading title={<>By persona, {modelLabel(modelKey).toLowerCase()} model</>} icon={<Users />} className="pb-2" />
        <CardContent className="space-y-2">
          <DataList
            id="attribution-personas"
            rows={personas.rows}
            columns={personaColumns}
            text={(r) => env.personaName(r.id)}
            empty={<p className="text-sm text-muted-foreground">No touch in this period carries a persona, so there is nothing to cut. Personas come from contacts and brand relationships.</p>}
          />
          {personas.withoutPersona > 0 && <p className="text-xs text-muted-foreground">{plural(personas.withoutPersona, "journey")} with no persona on any touch stay out of this cut.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
