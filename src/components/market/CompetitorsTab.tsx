/** FR-3.1.03. Profiles, and a dated feed of simulated Klue and Crayon changes to review. */

import { useState } from "react";
import { ChevronRight, Radar, Rss } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SourceConfidence } from "@/data/enterprise/brandMarket";
import {
  FEED_PROVIDERS, MARKET_ANALYST_NAME, feedProviderLabel, PRODUCT_MARKETING_ROLE, SOURCE_CONFIDENCE_LEVELS, draftFromProfile,
  feedNewestFirst, feedReviewPatch, feedSourceId, hasErrors, isFeedItemHighlighted, profilePatch,
  sourceById, validateCompetitorDraft,
  type CompetitorDraft, type CompetitorFeedItem, type CompetitorProfile, type MarketErrors,
} from "@/data/enterprise/market";
import { fmtDate } from "@/lib/format";
import { CompetitorShareCard } from "./CompetitorShareCard";
import { CompetitorSheet } from "./CompetitorSheet";
import { ReadOnlyNote, SimulatedBadge, SourcedFigure } from "./shared";
import type { MarketEnv } from "./useMarketEnv";

function ProfileDialog(props: { env: MarketEnv; profile: CompetitorProfile; onClose: () => void }) {
  const { env, profile, onClose } = props;
  const [draft, setDraft] = useState<CompetitorDraft>(() => draftFromProfile(profile));
  const [errors, setErrors] = useState<MarketErrors>({});
  const change = (patch: Partial<CompetitorDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateCompetitorDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    env.profiles.updateIn(profile.id, profilePatch(profile, draft));
    toast.success(`${env.rivalName(profile.id)} saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit {env.rivalName(profile.id)}</DialogTitle>
          <DialogDescription>The price index and share estimate share one source, date and confidence.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="rival-pricing" label="Pricing" error={errors.pricing}>
            <Textarea id="rival-pricing" value={draft.pricing} onChange={(e) => change({ pricing: e.target.value })} />
          </Field>
          <Field id="rival-messaging" label="Messaging" error={errors.messaging}>
            <Textarea id="rival-messaging" value={draft.messaging} onChange={(e) => change({ messaging: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rival-index" label="Price index" hint="100 is the category average." error={errors.priceIndex}>
              <Input id="rival-index" inputMode="decimal" value={draft.priceIndex} onChange={(e) => change({ priceIndex: e.target.value })} />
            </Field>
            <Field id="rival-share" label="Share estimate (%)" error={errors.sharePct}>
              <Input id="rival-share" inputMode="decimal" value={draft.sharePct} onChange={(e) => change({ sharePct: e.target.value })} />
            </Field>
          </div>
          <PickList id="rival-source" label="Source" value={draft.sourceId} onChange={(sourceId) => change({ sourceId })} options={env.sourceOptions} error={errors.sourceId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rival-date" label="Date" error={errors.date}>
              <Input id="rival-date" type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <PickList
              id="rival-confidence"
              label="Confidence"
              value={draft.confidence}
              onChange={(value) => change({ confidence: value as SourceConfidence })}
              options={SOURCE_CONFIDENCE_LEVELS.map((level) => ({ value: level, label: level }))}
              error={errors.confidence}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rival-launch" label="Add a launch" error={errors.launchTitle}>
              <Input id="rival-launch" value={draft.launchTitle} onChange={(e) => change({ launchTitle: e.target.value })} />
            </Field>
            <Field id="rival-launch-date" label="Launch date" error={errors.launchDate}>
              <Input id="rival-launch-date" type="date" value={draft.launchDate} onChange={(e) => change({ launchDate: e.target.value })} />
            </Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save profile</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CompetitorsTab({ env }: { env: MarketEnv }) {
  const [editing, setEditing] = useState<CompetitorProfile | null>(null);
  /* The competitor open to read. View state only; the record is looked up live. */
  const [readingId, setReadingId] = useState<string | null>(null);
  const feed = feedNewestFirst(env.scopedFeed);
  const unreviewed = feed.filter(isFeedItemHighlighted).length;

  const tick = (item: CompetitorFeedItem, reviewed: boolean) => {
    env.feed.updateIn(item.id, feedReviewPatch(reviewed, env.actorId));
    /* XC-005: the tick says what it recorded. */
    toast.success(reviewed ? `Marked reviewed: ${item.title}` : `Marked unreviewed: ${item.title}`);
  };

  const feedColumns: Column<CompetitorFeedItem>[] = [
    {
      key: "reviewed",
      label: "Reviewed",
      cell: (item) => (
        <span className="flex items-center gap-2" data-unreviewed={isFeedItemHighlighted(item) ? "true" : undefined}>
          <Checkbox
            aria-label={`Reviewed: ${item.title}`}
            className="border-foreground/60 bg-background"
            checked={item.reviewed}
            disabled={!env.canTick}
            onCheckedChange={(checked) => tick(item, checked === true)}
          />
          {isFeedItemHighlighted(item) && <StatusBadge status="In review">Unreviewed</StatusBadge>}
        </span>
      ),
      sort: (item) => (item.reviewed ? 1 : 0),
      csv: (item) => (item.reviewed ? "Reviewed" : "Unreviewed"),
    },
    { key: "date", label: "Date", cell: (item) => fmtDate(item.date), sort: (item) => item.date, csv: (item) => item.date },
    { key: "competitor", label: "Competitor", cell: (item) => env.rivalName(item.competitorId), sort: (item) => env.rivalName(item.competitorId), csv: (item) => env.rivalName(item.competitorId) },
    { key: "field", label: "Changed", cell: (item) => item.field, sort: (item) => item.field, csv: (item) => item.field },
    {
      key: "title",
      label: "Change",
      cell: (item) => (
        <span className="block max-w-md">
          {item.title}
          {item.note && <span className="block text-xs text-muted-foreground">{item.note}</span>}
        </span>
      ),
      csv: (item) => item.title,
    },
    {
      key: "provider",
      label: "From",
      cell: (item) => <span className="flex items-center gap-1">{feedProviderLabel(item.provider)} <SimulatedBadge /></span>,
      sort: (item) => item.provider,
      csv: (item) => `${feedProviderLabel(item.provider)} (simulated)`,
    },
    {
      key: "by",
      label: "Reviewed by",
      cell: (item) => (item.reviewed ? `${env.personName(item.reviewedByStakeholderId)}, ${fmtDate(item.reviewedOn)}` : "Nobody yet"),
      csv: (item) => (item.reviewed ? env.personName(item.reviewedByStakeholderId) : ""),
    },
  ];

  const estimate = (profile: CompetitorProfile, text: string) => (
    <SourcedFigure sourceName={env.sourceName(profile.sourceId)} date={profile.date} confidence={profile.confidence}>{text}</SourcedFigure>
  );

  const profileColumns: Column<CompetitorProfile>[] = [
    { key: "name", label: "Competitor", cell: (p) => <span className="font-medium">{env.rivalName(p.id)}</span>, sort: (p) => env.rivalName(p.id), csv: (p) => env.rivalName(p.id) },
    {
      key: "focus",
      label: "Pressures",
      cell: (p) => env.db.competitors.find((c) => c.id === p.id)?.focusBrandIds.map(env.brandName).join(", "),
      csv: (p) => env.db.competitors.find((c) => c.id === p.id)?.focusBrandIds.map(env.brandName).join("; ") ?? "",
    },
    { key: "pricing", label: "Pricing", cell: (p) => <span className="block max-w-xs">{p.pricing}</span>, csv: (p) => p.pricing },
    { key: "index", label: "Price index", right: true, cell: (p) => estimate(p, p.priceIndex.toFixed(1)), sort: (p) => p.priceIndex, csv: (p) => p.priceIndex },
    {
      key: "launches",
      label: "Launches",
      cell: (p) =>
        p.launches.length === 0 ? <span className="text-muted-foreground">None on record</span> : (
          <ul className="max-w-xs space-y-0.5">
            {p.launches.map((l) => <li key={`${l.date}-${l.title}`}>{fmtDate(l.date)}: {l.title}</li>)}
          </ul>
        ),
      sort: (p) => p.launches.length,
      csv: (p) => p.launches.map((l) => `${l.date} ${l.title}`).join("; "),
    },
    { key: "messaging", label: "Messaging", cell: (p) => <span className="block max-w-xs">{p.messaging}</span>, csv: (p) => p.messaging },
    { key: "share", label: "Share estimate", right: true, cell: (p) => estimate(p, `${p.sharePct.toFixed(1)}%`), sort: (p) => p.sharePct, csv: (p) => p.sharePct },
    { key: "source", label: "Source", cell: (p) => env.sourceName(p.sourceId), csv: (p) => env.sourceName(p.sourceId) },
    {
      key: "view",
      label: "View",
      cell: (p) => (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" aria-label={`View ${env.rivalName(p.id)}`} onClick={() => setReadingId(p.id)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      ),
    },
    ...(env.canEditRival
      ? [{ key: "edit", label: "Edit", cell: (p: CompetitorProfile) => <Button variant="outline" size="sm" aria-label={`Edit ${env.rivalName(p.id)}`} onClick={() => setEditing(p)}>Edit</Button> }]
      : []),
  ];

  const reading = env.scopedProfiles.find((p) => p.id === readingId);

  if (env.scopedCompetitors.length === 0) {
    return <EmptyState icon={Radar} title="Competitors are tracked against the brands they pressure, and none pressures this scope." action={{ label: "Show all brands", onClick: env.clearScope }} />;
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2" aria-label="Change feed">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <SectionHeading
              icon={<Rss />}
              title="Change feed"
              tone={unreviewed > 0 ? "warning" : "neutral"}
              summary={`${unreviewed} to review · ${feed.length} on record`}
              action={
                <>
                  <ExternalDataLabel feed="m3.1-klue" />
                  <ExternalDataLabel feed="m3.1-crayon" />
                </>
              }
            />
            <p className="text-xs text-muted-foreground">
              {unreviewed} of {feed.length} not reviewed yet. {FEED_PROVIDERS.map((p) => feedProviderLabel(p)).join(" and ")} are not connected, so these changes are simulated local records.
            </p>
            <p className="text-xs text-muted-foreground">
              Last sync: {FEED_PROVIDERS.map((p) => `${feedProviderLabel(p)} ${fmtDate(sourceById(env.allSources, feedSourceId(p))?.date ?? "")}`).join(", ")}.
            </p>
          </div>
        </div>
        {/* An unreviewed row carries `data-unreviewed`, and the highlight stays until it is ticked. */}
        <div className="[&_tr:has([data-unreviewed])]:bg-warning/10">
          <DataList
            id="market-feed"
            rows={feed}
            columns={feedColumns}
            text={(item) => `${item.title} ${item.note} ${env.rivalName(item.competitorId)} ${feedProviderLabel(item.provider)}`}
            statusOf={(item) => (item.reviewed ? "Reviewed" : "Unreviewed")}
            statusLabel="review state"
            defaultHidden={["by"]}
            empty={
              <EmptyState
                icon={Radar}
                title="Changes from the competitor feed appear here."
              />
            }
          />
        </div>
      </section>

      <section className="space-y-2" aria-label="Competitor profiles">
        <SectionHeading
          icon={<Radar />}
          title="Competitor profiles"
          summary={`${env.scopedProfiles.length} tracked in this scope`}
        />
        <CompetitorShareCard profiles={env.scopedProfiles} rivalName={env.rivalName} onOpen={(p) => setReadingId(p.id)} />
        {!env.canEditRival && <ReadOnlyNote who={`${MARKET_ANALYST_NAME} and the ${PRODUCT_MARKETING_ROLE} edit these profiles.`} />}
        <DataList
          id="market-competitors"
          rows={env.scopedProfiles}
          columns={profileColumns}
          text={(p) => `${env.rivalName(p.id)} ${p.pricing} ${p.messaging}`}
          defaultHidden={["source"]}
          empty={<p className="text-sm text-muted-foreground">Tracked competitors appear here.</p>}
        />
      </section>

      {editing && <ProfileDialog key={editing.id} env={env} profile={editing} onClose={() => setEditing(null)} />}
      {reading && (
        <CompetitorSheet
          profile={reading}
          name={env.rivalName(reading.id)}
          pressures={env.db.competitors.find((c) => c.id === reading.id)?.focusBrandIds.map(env.brandName) ?? []}
          sourceName={env.sourceName(reading.sourceId)}
          feed={feed.filter((item) => item.competitorId === reading.id)}
          onClose={() => setReadingId(null)}
        />
      )}
    </div>
  );
}
