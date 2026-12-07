/**
 * PR & media workspace — earned-media coverage, journalist CRM, and press
 * releases.
 *
 * Three tabs:
 *  - Coverage: KPI strip (total reach / items this quarter / % positive) over
 *    the scoped CoverageItems, plus the coverage table. Items with no linked
 *    campaign are crisis-adjacent and carry a "Crisis watch" chip linking to
 *    the governance center.
 *  - Media contacts: journalist CRM with relationship strength and recency;
 *    the name cell links to the routed record page at /pr/contacts/:id. It
 *    used to open a Sheet, which had no URL — a contact could not be linked,
 *    bookmarked, opened in a new tab, or returned to with the back button.
 *  - Press releases: Content rows whose contentType is 'PR', with status and
 *    campaign lineage.
 *
 * All numbers are derived from the seed graph; scope (brand / BU / region)
 * narrows each tab where the entity graph allows it.
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronRight, Filter, Handshake, Megaphone, Newspaper, Radio, Thermometer, ThumbsUp, UserPlus, Users,
} from "lucide-react";

import { defaultPrRegion } from "@/data/enterprise/prRecords";
import type { AppRole, MediaRelationship } from "@/data/types";
import { useLiveDB } from "@/data/useLiveDB";
import { TODAY } from "@/data/selectors";
import { withOrgRights } from "@/lib/orgRoles";
import { canSeeNav, useRole } from "@/lib/rbac";
import { canOpenContentItem } from "@/lib/pressAccess";
import { useScope } from "@/lib/scope";
import { fmtCompact, fmtDate, fmtPct, plural } from "@/lib/format";

import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { PressReleaseSheet } from "@/components/pr/PressReleaseSheet";
import { AddContactDialog, LogCoverageDialog, LogInteractionDialog, NewReleaseDialog } from "@/components/pr/PrRecordDialogs";
import { usePrRecords } from "@/components/pr/usePrRecords";
import { Button } from "@/components/ui/button";
import { ReachByMonth } from "@/components/pr/ReachByMonth";
import { CountChip } from "@/components/platform/CountChip";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { Chip } from "@/components/marcomm/Chip";
import {
  relationshipTone,
  relativeToToday,
  scopedCoverage,
  sentimentTone,
} from "@/lib/coverage";

/** M5.3's PR records: the PR Lead keeps the media relationship up to date. */
const PR_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], "pr", "E");

const RELATIONSHIPS: readonly MediaRelationship[] = ["Strong", "Warm", "New"];

/** The cards above the contact list: every contact, or one relationship strength. */
type RelationshipFilter = "all" | MediaRelationship;

/** PR-001. The record form open over the page, if any. */
type RecordForm = "contact" | "interaction" | "coverage" | "release" | null;

/** Up to two initials, for the circle before a contact's name. */
const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

/* ------------------------------------------------------------------ */
/* Chips                                                               */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Derivations                                                         */
/* ------------------------------------------------------------------ */

/** True when `iso` falls inside the calendar quarter containing TODAY. */
function inCurrentQuarter(iso: string): boolean {
  const today = new Date(`${TODAY}T00:00:00Z`);
  const qStartMonth = Math.floor(today.getUTCMonth() / 3) * 3;
  const start = Date.UTC(today.getUTCFullYear(), qStartMonth, 1);
  const end = Date.UTC(today.getUTCFullYear(), qStartMonth + 3, 1);
  const t = Date.parse(iso);
  return t >= start && t < end;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function PRMediaPage() {
  const db = useLiveDB();
  const { brandId, businessUnitId, regionId } = useScope();
  const { role, userId, currentUser } = useRole();
  // PR Manager reaches this page but not the governance center — linking the
  // crisis chip there would land them on the restricted-area notice.
  const canOpenGovernance = canSeeNav(role, "governance");
  const canEditContacts = PR_EDIT_ROLES.includes(role);
  /* PR-001: contacts, coverage and releases are kept here, so the page reads them live. */
  const records = usePrRecords();
  const { mediaContacts, coverageItems } = records;
  const [form, setForm] = useState<RecordForm>(null);
  /* PR-002: the PR lead works from its own market until it asks for every region.
     A region chosen in the top bar still wins. */
  const prRegion = defaultPrRegion(
    role,
    { id: userId, name: currentUser.name, regionId: db.stakeholders.find((s) => s.id === userId)?.regionId ?? "" },
    db.regions,
  );
  const [allRegions, setAllRegions] = useState(false);
  const ownMarket = !regionId && prRegion && !allRegions ? prRegion : undefined;
  const listRegion = regionId || ownMarket;
  const [relationshipFilter, setRelationshipFilter] = useState<RelationshipFilter>("all");
  /** The press release open in the side sheet, by id, so it stays live while open. */
  const [openReleaseId, setOpenReleaseId] = useState<string | null>(null);
  // The studio decides who reads a release's copy, so the preview follows it (CONT-006:
  // the press-statement rule, so the PR roles read their own releases).
  const canOpenContent = canOpenContentItem(role, "PR");

  const campaignById = useMemo(
    () => new Map(db.campaigns.map((c) => [c.id, c])),
    [db],
  );
  const contactById = useMemo(
    () => new Map(mediaContacts.records.map((m) => [m.id, m])),
    [mediaContacts.records],
  );
  const regionName = (id: string): string =>
    db.regions.find((r) => r.id === id)?.name ?? id;

  /* -- Coverage: the shared rule, so /pr/contacts/:id cannot disagree --- */
  const coverage = useMemo(
    () =>
      scopedCoverage(
        { ...db, coverageItems: coverageItems.records, mediaContacts: mediaContacts.records },
        { brandId, businessUnitId, regionId: listRegion },
      ),
    [db, coverageItems.records, mediaContacts.records, brandId, businessUnitId, listRegion],
  );

  const totalReach = coverage.reduce((sum, item) => sum + item.reach, 0);
  const itemsThisQuarter = coverage.filter((item) =>
    inCurrentQuarter(item.publishedAt),
  ).length;
  const positiveShare =
    coverage.length === 0
      ? 0
      : coverage.filter((item) => item.sentiment === "Positive").length /
        coverage.length;

  /* -- Media contacts (region is the only scopable field) ------------ */
  const contacts = useMemo(() => {
    return mediaContacts.records
      .filter((contact) => !listRegion || contact.regionId === listRegion)
      .slice()
      .sort((a, b) => b.lastInteractionAt.localeCompare(a.lastInteractionAt, DEFAULT_LOCALE));
  }, [mediaContacts.records, listRegion]);

  /* -- Press releases: Content whose contentType is the 'PR' kind ---- */
  const pressReleases = useMemo(() => {
    return db.contents
      .filter((content) => {
        if (content.contentType !== "PR") return false;
        if (brandId && content.brandId !== brandId) return false;
        if (businessUnitId || regionId) {
          const campaign = content.campaignId
            ? campaignById.get(content.campaignId)
            : undefined;
          if (!campaign) return false;
          if (businessUnitId && campaign.businessUnitId !== businessUnitId)
            return false;
          if (regionId && !campaign.regionIds.includes(regionId)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt, DEFAULT_LOCALE));
  }, [db, campaignById, brandId, businessUnitId, regionId]);

  const shownContacts = contacts.filter(
    (contact) => relationshipFilter === "all" || contact.relationship === relationshipFilter,
  );
  const openRelease = pressReleases.find((content) => content.id === openReleaseId);
  const positiveCount = coverage.filter((item) => item.sentiment === "Positive").length;

  const contactOptions = mediaContacts.records.map((c) => ({ value: c.id, label: `${c.name} (${c.id})` }));
  const campaignOptions = db.campaigns.map((c) => ({ value: c.id, label: c.name }));
  const regionOptions = db.regions.map((r) => ({ value: r.id, label: r.name }));
  const brandOptions = db.brands.map((b) => ({ value: b.id, label: b.name }));
  const brandScope = brandId ? (db.brands.find((b) => b.id === brandId)?.name ?? brandId) : "all brands";

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="PR & media"
        description="Earned coverage, journalist relationships, and press releases"
        actions={
          records.canKeep ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setForm("contact")}>Add contact</Button>
              <Button variant="outline" size="sm" onClick={() => setForm("interaction")}>Log interaction</Button>
              <Button variant="outline" size="sm" onClick={() => setForm("coverage")}>Log coverage</Button>
              <Button size="sm" onClick={() => setForm("release")}>New press release</Button>
            </div>
          ) : undefined
        }
      />
      {prRegion && !regionId && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="pr-scope">
          <span>Scope: {allRegions ? "all regions" : regionName(prRegion)} · {brandScope}</span>
          <Button variant="outline" size="sm" className="h-7" aria-pressed={allRegions} onClick={() => setAllRegions((v) => !v)}>
            {allRegions ? `${regionName(prRegion)} only` : "All regions"}
          </Button>
        </div>
      )}

      <Tabs defaultValue="coverage">
        <TabsList>
          <TabsTrigger value="coverage">Coverage</TabsTrigger>
          <TabsTrigger value="contacts">Media contacts</TabsTrigger>
          <TabsTrigger value="releases">Press releases</TabsTrigger>
        </TabsList>

        {/* ---------------- Coverage ---------------- */}
        <TabsContent value="coverage" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiTile
              label="Total coverage reach"
              value={fmtCompact(totalReach)}
              sub={`across ${coverage.length} coverage item${coverage.length === 1 ? "" : "s"}`}
              icon={<Radio />}
            />
            <KpiTile
              label="Items this quarter"
              value={itemsThisQuarter}
              sub="published this calendar quarter"
              icon={<Newspaper />}
              count={`${itemsThisQuarter} of ${coverage.length} in scope`}
            />
            <KpiTile
              label="Positive sentiment"
              value={fmtPct(positiveShare)}
              sub="share of coverage rated positive"
              icon={<ThumbsUp />}
              count={`${positiveCount} of ${plural(coverage.length, "item")}`}
            />
          </div>

          <ReachByMonth coverage={coverage} />

          {coverage.length === 0 ? (
            <EmptyState
              icon={Newspaper}
              title="No coverage in this scope"
              hint="Widen the brand, business unit, or region filters in the top bar to see more coverage."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Headline</TableHead>
                      <TableHead className="w-40">Outlet</TableHead>
                      <TableHead className="w-36">Contact</TableHead>
                      <TableHead className="w-48">Campaign</TableHead>
                      <TableHead className="w-28">Published</TableHead>
                      <TableHead className="w-28">Sentiment</TableHead>
                      <TableHead className="w-24 text-right">Reach</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {coverage.map((item) => {
                      const campaign = item.campaignId
                        ? campaignById.get(item.campaignId)
                        : undefined;
                      const contact = item.mediaContactId
                        ? contactById.get(item.mediaContactId)
                        : undefined;
                      return (
                        <TableRow key={item.id}>
                          <TableCell className="font-medium">
                            {item.headline}
                            <div className="mt-0.5 font-mono text-xs font-normal text-muted-foreground">
                              {item.id}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{item.outlet}</TableCell>
                          <TableCell className="text-sm">
                            {contact ? (
                              <Link
                                to={`/pr/contacts/${contact.id}`}
                                className="text-info hover:underline"
                              >
                                {contact.name}
                              </Link>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            {campaign ? (
                              <Link
                                to={`/campaigns/${campaign.id}`}
                                className="text-info hover:underline"
                              >
                                {campaign.name}
                              </Link>
                            ) : canOpenGovernance ? (
                              <Link to="/governance">
                                <Chip tone="warning">Crisis watch</Chip>
                              </Link>
                            ) : (
                              <span title="Not linked to a campaign — tracked in the governance center">
                                <Chip tone="warning">Crisis watch</Chip>
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">
                            {fmtDate(item.publishedAt)}
                          </TableCell>
                          <TableCell>
                            <Chip tone={sentimentTone[item.sentiment]}>
                              {item.sentiment}
                            </Chip>
                          </TableCell>
                          <TableCell className="text-right text-sm tabular-nums">
                            {fmtCompact(item.reach)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <p className="border-t px-4 py-2 text-xs text-muted-foreground tabular-nums">
                  Showing {coverage.length} of {coverageItems.records.length} coverage items, newest first
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ---------------- Media contacts ---------------- */}
        <TabsContent value="contacts" className="space-y-4">
          {contacts.length > 0 && (
            <StatusFilterCards
              label="Filter contacts by relationship"
              value={relationshipFilter}
              onChange={(next) => setRelationshipFilter(next)}
              options={[
                { value: "all", label: "All contacts", count: contacts.length, icon: <Users /> },
                {
                  value: "Strong",
                  label: "Strong",
                  count: contacts.filter((c) => c.relationship === "Strong").length,
                  tone: "success",
                  icon: <Handshake />,
                },
                {
                  value: "Warm",
                  label: "Warm",
                  count: contacts.filter((c) => c.relationship === "Warm").length,
                  tone: "warning",
                  icon: <Thermometer />,
                },
                {
                  value: "New",
                  label: "New",
                  count: contacts.filter((c) => c.relationship === "New").length,
                  icon: <UserPlus />,
                },
              ]}
            />
          )}
          {contacts.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No media contacts in this scope"
              hint="Widen the region filter in the top bar to see more contacts."
            />
          ) : shownContacts.length === 0 ? (
            <EmptyState
              icon={Filter}
              title={`No ${relationshipFilter.toLowerCase()} relationships in this scope`}
              hint={`${plural(contacts.length, "contact")} in scope, none of them marked ${relationshipFilter}.`}
              action={{ label: "Show all contacts", onClick: () => setRelationshipFilter("all") }}
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead className="w-44">Outlet</TableHead>
                      <TableHead>Beat</TableHead>
                      <TableHead className="w-36">Region</TableHead>
                      <TableHead className="w-32">Relationship</TableHead>
                      <TableHead className="w-36">Last interaction</TableHead>
                      <TableHead className="w-10">
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shownContacts.map((contact) => (
                      <TableRow key={contact.id}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground"
                              aria-hidden="true"
                            >
                              {initialsOf(contact.name)}
                            </span>
                            <div className="min-w-0">
                              <Link
                                to={`/pr/contacts/${contact.id}`}
                                className="text-info hover:underline"
                              >
                                {contact.name}
                              </Link>
                              <div className="font-mono text-xs font-normal text-muted-foreground">
                                {contact.id}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{contact.outlet}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {contact.beat}
                        </TableCell>
                        <TableCell className="text-sm">
                          {regionName(contact.regionId)}
                        </TableCell>
                        <TableCell>
                          {canEditContacts ? (
                            <Select
                              value={contact.relationship}
                              onValueChange={(relationship) => mediaContacts.updateIn(contact.id, { relationship: relationship as MediaRelationship })}
                            >
                              <SelectTrigger className="h-8" aria-label={`Relationship with ${contact.name}`}><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {RELATIONSHIPS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Chip tone={relationshipTone[contact.relationship]}>
                              {contact.relationship}
                            </Chip>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {relativeToToday(contact.lastInteractionAt)}
                        </TableCell>
                        <TableCell className="pl-0">
                          <Link
                            to={`/pr/contacts/${contact.id}`}
                            aria-label={`Open the record for ${contact.name}`}
                            className="inline-flex rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="border-t px-4 py-2 text-xs text-muted-foreground tabular-nums">
                  Showing {shownContacts.length} of {contacts.length}
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ---------------- Press releases ---------------- */}
        <TabsContent value="releases" className="space-y-4">
          {pressReleases.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="No press releases in this scope"
              hint="Widen the brand, business unit, or region filters in the top bar to see more press releases."
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead className="w-48">Campaign</TableHead>
                      <TableHead className="w-36">Brand</TableHead>
                      <TableHead className="w-32">Status</TableHead>
                      <TableHead className="w-28">Updated</TableHead>
                      <TableHead className="w-10">
                        <span className="sr-only">Preview</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pressReleases.map((content) => {
                      const campaign = content.campaignId
                        ? campaignById.get(content.campaignId)
                        : undefined;
                      return (
                        <TableRow key={content.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <DesignThumb
                                format="document"
                                seed={content.id}
                                label={content.title}
                                className="hidden w-14 shrink-0 sm:block"
                              />
                              <div className="min-w-0">
                                <Link
                                  to={`/content/${content.id}`}
                                  className="font-medium text-info hover:underline"
                                >
                                  {content.title}
                                </Link>
                                <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                                  {content.id}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">
                            {campaign ? (
                              <Link
                                to={`/campaigns/${campaign.id}`}
                                className="text-info hover:underline"
                              >
                                {campaign.name}
                              </Link>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            {db.brands.find((b) => b.id === content.brandId)?.name ??
                              content.brandId}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={content.status} />
                          </TableCell>
                          <TableCell className="text-sm tabular-nums text-muted-foreground">
                            {fmtDate(content.updatedAt)}
                          </TableCell>
                          <TableCell className="pl-0">
                            <button
                              type="button"
                              onClick={() => setOpenReleaseId(content.id)}
                              aria-label={`Preview ${content.title}`}
                              className="inline-flex rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Showing {pressReleases.length} of {db.contents.filter((c) => c.contentType === "PR").length} press releases
                  </span>
                  <CountChip>
                    {pressReleases.filter((c) => c.status === "Published").length} published
                  </CountChip>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {form === "contact" && (
        <AddContactDialog regions={regionOptions} defaultRegionId={prRegion} onSave={records.addContact} onClose={() => setForm(null)} />
      )}
      {form === "interaction" && (
        <LogInteractionDialog today={TODAY} contacts={contactOptions} onSave={records.logInteraction} onClose={() => setForm(null)} />
      )}
      {form === "coverage" && (
        <LogCoverageDialog
          today={TODAY}
          contacts={contactOptions}
          campaigns={campaignOptions}
          onSave={records.logCoverage}
          onClose={() => setForm(null)}
        />
      )}
      {form === "release" && (
        <NewReleaseDialog brands={brandOptions} campaigns={campaignOptions} onSave={records.newRelease} onClose={() => setForm(null)} />
      )}

      {openRelease && (
        <PressReleaseSheet
          db={db}
          release={openRelease}
          canOpenContent={canOpenContent}
          onClose={() => setOpenReleaseId(null)}
        />
      )}
    </div>
  );
}
