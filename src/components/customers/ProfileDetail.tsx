/**
 * FR-2.2.03 and SC-02. One person across the graph. Relationships, consent and
 * persona are per brand, and the active scope decides which brands show.
 */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CalendarClock, MailCheck, Network, UsersRound, UserX } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { SimulatedChip } from "@/components/programs/shared";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { businessModelOf } from "@/data/enterprise";
import { careTargetOf, type CareTarget } from "@/data/enterprise/customerCare";
import { CONSENT_CHANNELS, type BrandRelationship, type Individual } from "@/data/enterprise/customerData";
import {
  EVENT_WINDOW_DAYS, MATCH_KEY_LABEL, MODEL_LABEL, RELATIONSHIP_LABEL,
  audienceMembers, brandIdsInScope, committeeRows, consentGrid, displayEmail, displayPhone, eventTimeline,
  personaOf, profileSections, segmentMemberships, survivorOfMerged,
} from "@/data/enterprise/customers";
import { fmtDate, fmtStamp, plural } from "@/lib/format";
import { CarePanel, CorrectContactButton, OptOutButton, SupportChatEvent } from "./CarePanel";
import { ConsentBadge, Panel, RestrictedValue } from "./shared";
import type { CustomersEnv } from "./useCustomersEnv";

function Attribute({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

function RelationshipRows({ env, rows }: { env: CustomersEnv; rows: BrandRelationship[] }) {
  const productName = (id?: string) => env.edb.products.find((p) => p.id === id)?.name;
  const accountName = (id?: string) => env.accounts.find((a) => a.id === id)?.name;
  const assign = (row: BrandRelationship, personaId: string) => {
    env.relationships.updateIn(row.id, { personaId });
    toast.success(`Persona set for ${env.brandName(row.brandId)}`);
  };
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Brand</TableHead>
            <TableHead>Relationship</TableHead>
            <TableHead>Through</TableHead>
            <TableHead>Since</TableHead>
            <TableHead>Persona for this brand</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const persona = personaOf(row, env.pack);
            return (
              <TableRow key={row.id} data-testid="relationship-row">
                <TableCell>
                  {env.brandName(row.brandId)}{" "}
                  <Badge variant="outline" className="font-normal">{MODEL_LABEL[businessModelOf(row.brandId, env.edb)]}</Badge>
                </TableCell>
                <TableCell>{RELATIONSHIP_LABEL[row.kind]}</TableCell>
                <TableCell>{accountName(row.accountId) ?? productName(row.productId) ?? "None"}</TableCell>
                <TableCell>{fmtDate(row.since)}</TableCell>
                <TableCell>
                  {env.canEditRecord ? (
                    <Select value={persona.personaId} onValueChange={(id) => assign(row, id)}>
                      <SelectTrigger className="h-8 w-52" aria-label={`Persona for ${env.brandName(row.brandId)}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {env.db.customerPersonas.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : env.personaName(persona.personaId)}
                  <div className="text-xs text-muted-foreground">{persona.source}</div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function ConsentTable({ env, person, brandIds, target }: { env: CustomersEnv; person: Individual; brandIds: string[]; target: CareTarget }) {
  const cells = consentGrid(person, brandIds, env.graphView, env.notices.records, env.relationships.records);
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Brand</TableHead>
            {CONSENT_CHANNELS.map((channel) => <TableHead key={channel}>{channel === "ads" ? "Ads" : channel === "email" ? "Email" : channel}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {brandIds.map((brandId) => (
            <TableRow key={brandId} data-testid="consent-row">
              <TableCell>{env.brandName(brandId)}</TableCell>
              {cells.filter((c) => c.brandId === brandId).map((cell) => (
                <TableCell key={cell.channel} className="align-top">
                  <ConsentBadge allowed={cell.allowed} />
                  <div className="mt-1 max-w-44 text-xs text-muted-foreground">{cell.reason}</div>
                  <OptOutButton env={env} target={target} brandId={brandId} channel={cell.channel} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ProfileDetail({ env, id }: { env: CustomersEnv; id: string }) {
  const { showPii } = env;
  const back = (
    <Link className="inline-flex items-center gap-1 text-sm text-info hover:underline" to="/customers?tab=profiles">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> All profiles
    </Link>
  );
  const person = env.individuals.records.find((p) => p.id === id);

  if (!person) {
    const survivor = survivorOfMerged(id, env.merges.records);
    return (
      <div className="space-y-3">
        {back}
        <EmptyState
          icon={UserX}
          title={survivor ? "This profile was merged" : "No profile with this ID"}
          hint={survivor ? `It is now part of ${env.profileName(survivor)}. The merge can be reversed from the unmerge log.` : "It may have been merged or erased."}
          actionSlot={survivor ? <Link className="mt-3 text-sm text-info underline" to={`/customers/${survivor}`}>Open {env.profileName(survivor)}</Link> : undefined}
        />
      </div>
    );
  }

  if (person.anonymised) {
    return (
      <div className="space-y-3">
        {back}
        <EmptyState icon={UserX} title="This profile was erased" hint="A data subject erasure removed its personal data, so there is nothing to show." />
      </div>
    );
  }

  const all = env.relationships.records.filter((r) => r.individualId === person.id);
  const scopedBrands = brandIdsInScope(env.scope, env.db);
  const inRegion = !env.scope.regionId || person.regionId === env.scope.regionId;
  const rows = inRegion ? all.filter((r) => scopedBrands.includes(r.brandId)) : [];

  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        {back}
        <EmptyState icon={UserX} title="This profile is outside the active scope" hint="Change the scope switcher to a brand or region this person belongs to." />
      </div>
    );
  }

  const hidden = all.length - rows.length;
  const sections = profileSections(rows, env.edb);
  const brandIds = [...new Set(rows.map((r) => r.brandId))];
  const household = env.households.records.find((h) => h.id === person.householdId);
  const members = household ? env.individuals.records.filter((p) => p.householdId === household.id) : [];
  const committee = committeeRows(rows, env.accounts, env.contacts);
  const segments = segmentMemberships(rows, env.db, env.pack);
  const events = eventTimeline(rows, env.pack);
  const audiences = env.scopedAudiences.filter(
    (a) => brandIds.includes(a.brandId) && audienceMembers(a.rule, a.brandId, env.ctx).some((p) => p.id === person.id),
  );
  const absorbed = env.merges.records.filter((m) => m.status === "Active" && m.survivorId === person.id);
  /* The headline row counts the same lists the panels under it draw, so a tile
     and its panel cannot disagree. Nothing here is personal data: only counts. */
  const consentCells = consentGrid(person, brandIds, env.graphView, env.notices.records, env.relationships.records);
  const allowedCells = consentCells.filter((c) => c.allowed).length;
  const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("");
  /* Which outside tools this person's relationships and events come in from. */
  const kinds = new Set(rows.map((r) => r.kind));
  const consumer = kinds.has("customer") || kinds.has("subscriber");
  /* CUST-001: consumer care acts on the brands of this profile inside the scope only. */
  const target = careTargetOf(person, rows);

  return (
    <div className="space-y-4" data-testid="profile-detail">
      {back}
      <div className="flex items-center gap-3">
        <span
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary"
          aria-hidden="true"
        >
          {initials}
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-medium">{person.name}</h2>
          <p className="text-sm text-muted-foreground" data-testid="profile-summary">
            One person, {plural(rows.length, "brand relationship")}
            {hidden > 0 && `, ${hidden} more outside the active scope`}
            {absorbed.length > 0 && `. Merged from ${absorbed.map((m) => m.mergedId).join(", ")}`}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="profile-headline">
        <KpiTile
          label="Relationships in scope"
          value={rows.length}
          icon={<Network />}
          sub={hidden > 0 ? `of ${all.length} held · ${hidden} outside the active scope` : `Across ${plural(brandIds.length, "brand")} · all in the active scope`}
        />
        <KpiTile
          label="Channels allowed"
          value={`${allowedCells} / ${consentCells.length}`}
          icon={<MailCheck />}
          sub={`${plural(brandIds.length, "brand")} by ${plural(CONSENT_CHANNELS.length, "channel")}, from the shared consent rule`}
        />
        <KpiTile
          label="Tracked events"
          value={events.length}
          icon={<CalendarClock />}
          sub={`Last ${EVENT_WINDOW_DAYS} days · seeded events`}
        />
        <KpiTile
          label="Audiences matched"
          value={audiences.length}
          icon={<UsersRound />}
          sub={`of ${env.scopedAudiences.filter((a) => brandIds.includes(a.brandId)).length} saved for these brands · matched now`}
        />
      </div>

      <Panel
        title="Attributes"
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m2.2-tag-devices" />
            <CorrectContactButton env={env} target={target} person={person} />
          </span>
        }
      >
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Attribute label="Email"><RestrictedValue text={displayEmail(person.email, showPii)} locked={!showPii} /></Attribute>
          <Attribute label="Phone"><RestrictedValue text={displayPhone(person.phone, showPii)} locked={!showPii} /></Attribute>
          <Attribute label="Customer ID"><span className="font-mono text-xs">{person.customerId}</span></Attribute>
          <Attribute label="Device ID"><span className="font-mono text-xs">{person.deviceId}</span></Attribute>
          <Attribute label="Region">{env.regionName(person.regionId)}</Attribute>
          <Attribute label="Language">{person.language}</Attribute>
          <Attribute label="Lifecycle stage">{person.lifecycleStage}</Attribute>
          <Attribute label="First seen">{fmtDate(person.firstSeen)}</Attribute>
          {/* PZN-001: the shopper fields a retail company's personalization rules read. */}
          {person.loyaltyTier && <Attribute label="Loyalty tier">{person.loyaltyTier}</Attribute>}
          {person.lastPurchaseDays !== undefined && (
            <Attribute label="Days since last purchase">{person.lastPurchaseDays}</Attribute>
          )}
        </dl>
      </Panel>

      <Panel
        title="Brand relationships"
        note="Persona is assigned per brand on this one identity."
        action={
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            {kinds.has("account-contact") && <ExternalDataLabel feed="m2.2-salesforce-contacts" compact />}
            {kinds.has("customer") && <ExternalDataLabel feed="m2.2-storefront-orders" compact />}
            {kinds.has("subscriber") && <ExternalDataLabel feed="m2.2-loyalty" compact />}
            <CountChip>{rows.length} in scope</CountChip>
          </span>
        }
      >
        <RelationshipRows env={env} rows={rows} />
      </Panel>

      <Panel
        title="Consent by channel"
        note="Per brand and market, from the shared consent rule."
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m2.2-consent" />
            <CountChip>{allowedCells} of {consentCells.length} allowed</CountChip>
          </span>
        }
      >
        <ConsentTable env={env} person={person} brandIds={brandIds} target={target} />
      </Panel>

      <CarePanel env={env} target={target} rows={rows} />

      <div className="grid gap-4 lg:grid-cols-2">
        {sections.household && (
          <Panel title="Household" testId="household-panel">
            {household ? (
              <div className="space-y-1 text-sm">
                <p>{household.name}, {env.regionName(household.regionId)}</p>
                <ul className="text-xs text-muted-foreground">
                  {members.map((m) => (
                    <li key={m.id}>
                      {m.id === person.id ? `${m.name} (this profile)` : <Link className="text-info hover:underline" to={`/customers/${m.id}`}>{m.name}</Link>}
                    </li>
                  ))}
                </ul>
              </div>
            ) : <p className="text-sm text-muted-foreground">Not linked to a household.</p>}
          </Panel>
        )}
        {sections.committee && (
          <Panel title="Buying committee" testId="committee-panel">
            <ul className="space-y-1 text-sm">
              {committee.map((row) => (
                <li key={row.id}>
                  <Link className="text-info hover:underline" to={`/accounts/${row.account.id}`}>{row.account.name}</Link>
                  {`, ${row.contact.title}`}
                  <span className="text-muted-foreground">{row.contact.buyingRole ? `, ${row.contact.buyingRole}` : ", not on the committee"}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel
          title="Segment memberships"
          note="Through the persona held for each brand."
          action={<CountChip>{plural(segments.length, "segment")}</CountChip>}
        >
          {segments.length === 0 ? <p className="text-sm text-muted-foreground">No segments.</p> : (
            <div className="flex flex-wrap gap-1.5" data-testid="segments">
              {segments.map((s) => <Badge key={s.id} variant="outline" className="font-normal">{s.name}</Badge>)}
            </div>
          )}
        </Panel>
        <Panel
          title="Audiences"
          note="Saved audiences this profile matches now."
          action={<CountChip>{audiences.length} matched</CountChip>}
        >
          {audiences.length === 0 ? <p className="text-sm text-muted-foreground">In no saved audience.</p> : (
            <ul className="text-sm">{audiences.map((a) => <li key={a.id}>{a.name}</li>)}</ul>
          )}
        </Panel>
      </div>

      <Panel
        title={`Events, last ${EVENT_WINDOW_DAYS} days`}
        note="Newest first, with the identity rule that matched each event to this person."
        action={
          <span className="flex flex-wrap items-center gap-2">
            <ExternalDataLabel feed="m2.2-tag-events" compact />
            <ExternalDataLabel feed="m2.2-email-events" compact />
            {consumer && <ExternalDataLabel feed="m2.2-storefront-orders" compact />}
            {consumer && <ExternalDataLabel feed="m2.2-loyalty" compact />}
            <CountChip>{plural(events.length, "event")}</CountChip>
            <SimulatedChip>Seeded events</SimulatedChip>
          </span>
        }
      >
        {events.length === 0 ? <p className="text-sm text-muted-foreground">No events in this window.</p> : (
          <ol className="divide-y rounded-md border" data-testid="event-timeline">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-2 p-2 text-sm" data-testid="event-row">
                <span className="flex items-baseline gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full bg-primary" aria-hidden="true" />
                  <SupportChatEvent env={env} event={event} rows={rows} />
                  <span className="text-xs text-muted-foreground">{env.brandName(event.brandId)}</span>
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">{fmtStamp(event.at)} UTC, by {MATCH_KEY_LABEL[event.matchKey]}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
