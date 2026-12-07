/** FR-7.4.02. Write once, see it as the channel shows it, and pass one gate to schedule. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { PenLine } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  POST_KINDS, canDraftPost, canEditCalendar, channelOf, composerAccounts, submitPost, disclosureRequired, disclosureTagsFor, draftFromPost,
  emptyPostDraft, mediaKindOf, offeredAssets, postFromDraft, postIsLocked, postsVisibleTo, scheduleBlockers,
  postSubmittedNotice, validateDraftSave, withAccount, withFreshId, withKind,
  type ComposerContext, type PostDraft, type PostErrors, type PostKind,
} from "@/data/enterprise/social";
import { fmtDate } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { MediaThumb } from "./PostMedia";
import { PostPreview } from "./PostPreview";
import type { SocialEnv } from "./useSocialEnv";

const NONE = "none";

interface ComposerTabProps {
  env: SocialEnv;
  postId: string;
  onDone: () => void;
}

function Check({ label, problem }: { label: string; problem?: string }) {
  return (
    <li className="space-y-0.5" data-testid="composer-check" data-blocked={Boolean(problem)}>
      <div className="flex items-center justify-between gap-2">
        <span>{label}</span>
        {problem ? <StatusBadge status="Blocked" /> : <StatusBadge status="On track">Clear</StatusBadge>}
      </div>
      {problem && <p className="text-xs text-destructive">{problem}</p>}
    </li>
  );
}

/** SOC-013: the writer's references; the brand style guide is the brand rules on Guardrails. */
const COMPOSER_REFERENCES = [
  { label: "Claim library", path: "/guardrails?tab=claims" },
  { label: "Brand style guide", path: "/guardrails?tab=rules" },
  { label: "Asset library", path: "/dam" },
] as const;

export function ComposerTab({ env, postId, onDone }: ComposerTabProps) {
  const existing = postsVisibleTo(env.posts.records, env.agency).find((p) => p.id === postId);
  const offered = useMemo(
    () => composerAccounts(env.scopedAccounts, env.actor, env.agency, env.db.campaigns),
    [env.scopedAccounts, env.actor, env.agency, env.db.campaigns],
  );

  /* SOC-002: a new post starts on the writer's first consumer account, else its first account. */
  const firstAccount = (offered.find((a) => a.channelId === "consumer") ?? offered[0])?.id ?? "";
  const [draft, setDraft] = useState<PostDraft>(() =>
    existing
      ? draftFromPost(existing)
      : withAccount(emptyPostDraft("", env.scope.regionId ?? env.db.regions[0]?.id ?? ""), firstAccount, offered),
  );
  const [errors, setErrors] = useState<PostErrors>({});

  const change = (patch: Partial<PostDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const changeAccount = useCallback(
    (accountId: string) => setDraft((current) => withAccount(current, accountId, env.accounts.records)),
    [env.accounts.records],
  );

  /* A scope change can take the account away. The words stay, the account moves on. */
  const fallback = firstAccount;
  const stranded = !existing && !offered.some((a) => a.id === draft.accountId);
  useEffect(() => {
    if (stranded && fallback) changeAccount(fallback);
  }, [stranded, fallback, changeAccount]);

  const account = env.accounts.records.find((a) => a.id === draft.accountId);
  const channel = account ? channelOf(account.channelId) : undefined;
  const brandId = account?.brandId ?? "";
  const mayWrite = offered.some((a) => a.id === draft.accountId) && !postIsLocked(existing, env.agency);
  const maySchedule = mayWrite && canEditCalendar(env.actor, brandId);
  const maySubmit = mayWrite && canDraftPost(env.actor, brandId) && existing?.leadReview?.state !== "Waiting";

  const media = useMemo(
    () => (brandId ? offeredAssets(env.assets.records, brandId, env.agency) : []),
    [env.assets.records, brandId, env.agency],
  );
  const stale = draft.assetIds.filter((id) => !media.some((a) => a.id === id));
  const ctx = useMemo<ComposerContext>(
    () => ({ accounts: env.accounts.records, assets: env.assets.records, rules: env.rules.records, claims: env.claims.records }),
    [env.accounts.records, env.assets.records, env.rules.records, env.claims.records],
  );
  const live = useMemo(() => scheduleBlockers(draft, ctx), [draft, ctx]);

  const campaigns = env.db.campaigns.filter(
    (c) => c.brandId === brandId && (!env.agency || env.agency.campaignIds.has(c.id)),
  );
  const segments = env.seed.segments.filter((s) => s.brandId === brandId);

  const toggleAsset = (id: string, on: boolean) =>
    change({ assetIds: on ? [...draft.assetIds, id] : draft.assetIds.filter((a) => a !== id) });

  /* M7.4 in the structure: the post is held to the same checks, and goes to a lead instead. */
  const submit = () => {
    const found = scheduleBlockers(draft, ctx);
    setErrors(found);
    if (Object.keys(found).length > 0 || !account) return;
    const record = postFromDraft(draft, account, "Draft", existing?.authorStakeholderId ?? env.actor.id);
    const outcome = submitPost(record, env.actor, env.db.stakeholders);
    if (outcome.ok === false) return void toast.error(outcome.error);
    const sent = { ...record, ...outcome.patch };
    const id = existing ? existing.id : env.posts.createIn(sent, "SPO-");
    if (existing) env.posts.updateIn(existing.id, sent);
    /* WF-009 step 1: the reviewer's bell says what waits on them. */
    if (sent.leadReview) {
      const notice = postSubmittedNotice({ ...sent, id, leadReview: sent.leadReview }, env.me?.name ?? env.role);
      env.notifications.createIn(withFreshId(notice, env.notifications.records));
    }
    toast.success(`Sent for approval to the ${outcome.patch.leadReview?.leadRole}.`);
    onDone();
  };

  const save = (status: "Draft" | "Scheduled") => {
    const found = status === "Scheduled" ? scheduleBlockers(draft, ctx) : validateDraftSave(draft, Boolean(env.agency));
    setErrors(found);
    if (Object.keys(found).length > 0 || !account || !mayWrite) return;
    const record = postFromDraft(draft, account, status, env.actor.id);
    if (existing) env.posts.updateIn(existing.id, record);
    else env.posts.createIn(record, "SPO-");
    toast.success(status === "Scheduled" ? "Scheduled. Simulated: nothing is posted." : "Draft saved");
    onDone();
  };

  if (offered.length === 0 && !existing) {
    return (
      <EmptyState
        icon={PenLine}
        title="No account to post from in this scope"
        hint="The composer writes posts for the brand accounts you hold, so it stays closed until one is in scope."
        action={{ label: "Back to the calendar", onClick: onDone }}
      />
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <Card>
        <CardHeading
          title={<>{existing ? `Edit ${existing.id}` : "New post"}</>}
          className="pb-2"
        />
        <CardContent className="space-y-3">
          {/* SOC-013: every writer has the claim library, the brand style guide (the brand rules on
              Guardrails) and the asset library to hand, read only where that is their right. */}
          <p className="text-xs text-muted-foreground" data-testid="composer-references">
            References:{" "}
            {COMPOSER_REFERENCES.map((ref, i) => (
              <span key={ref.path}>
                {i > 0 && " · "}
                {canReachPath(env.role, ref.path) ? <Link className="text-info underline" to={ref.path}>{ref.label}</Link> : ref.label}
              </span>
            ))}
          </p>
          <ErrorSummary errors={errors} />
          {existing?.reviewNote && <p className="rounded-md border p-2 text-xs">Returned by legal: {existing.reviewNote}</p>}
          {existing && !mayWrite && <p className="text-xs text-muted-foreground">This post is read only for you.</p>}

          <PickList
            id="post-account"
            label="Account"
            value={draft.accountId}
            onChange={changeAccount}
            options={offered.map((a) => ({
              value: a.id,
              label: `${env.brandName(a.brandId)}, ${channelOf(a.channelId).label}, ${a.handle}`,
            }))}
            error={errors.account}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              id="post-kind"
              label="Post kind"
              value={draft.kind}
              onChange={(value) => setDraft((current) => withKind(current, value as PostKind))}
              options={POST_KINDS.filter((k) => channel?.kinds.includes(k.value))}
            />
            {disclosureRequired(draft.kind) && (
              <PickList
                id="post-disclosure"
                label="Disclosure tag"
                value={draft.disclosureTag}
                onChange={(disclosureTag) => change({ disclosureTag })}
                options={disclosureTagsFor(draft.kind).map((t) => ({ value: t.id, label: t.label }))}
                placeholder="Choose a tag"
                error={errors.disclosure}
                hint="Required on paid and creator posts. Legal reviews it."
              />
            )}
          </div>

          <Field id="post-copy" label="Post copy" error={errors.copy ?? errors.wording ?? errors.claim}>
            <Textarea id="post-copy" rows={5} dir="auto" value={draft.copy} onChange={(e) => change({ copy: e.target.value })} />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              id="post-campaign"
              label="Campaign"
              value={draft.campaignId || NONE}
              onChange={(value) => change({ campaignId: value === NONE ? "" : value })}
              options={[
                ...(env.agency ? [] : [{ value: NONE, label: "No campaign" }]),
                ...campaigns.map((c) => ({ value: c.id, label: c.name })),
              ]}
              error={errors.campaign}
            />
            <PickList
              id="post-segment"
              label="Community segment"
              value={draft.personaId || NONE}
              onChange={(value) => change({ personaId: value === NONE ? "" : value })}
              options={[
                { value: NONE, label: "Everyone" },
                ...segments.map((s) => ({ value: s.personaId, label: env.personaName(s.personaId) })),
              ]}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <PickList
              id="post-region"
              label="Market"
              value={draft.regionId}
              onChange={(regionId) => change({ regionId })}
              options={env.db.regions.map((r) => ({ value: r.id, label: r.name }))}
              error={errors.region}
            />
            <Field id="post-date" label="Date" error={errors.schedule}>
              <Input id="post-date" type="date" value={draft.date} onChange={(e) => change({ date: e.target.value })} />
            </Field>
            <Field id="post-time" label="Time, UTC">
              <Input id="post-time" type="time" value={draft.time} onChange={(e) => change({ time: e.target.value })} />
            </Field>
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Media</legend>
            {channel?.maxMedia === 0 ? (
              <p className="text-xs text-muted-foreground">{channel.label} takes text only.</p>
            ) : media.length === 0 ? (
              <p className="text-xs text-muted-foreground">No approved, in-date media for this brand.</p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2" data-testid="media-picker">
                {media.map((asset) => (
                  <li key={asset.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={draft.assetIds.includes(asset.id)}
                        onCheckedChange={(on) => toggleAsset(asset.id, on === true)}
                        aria-label={asset.name}
                      />
                      <MediaThumb asset={asset} />
                      <span className="min-w-0 truncate">{asset.name}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                        {mediaKindOf(asset.name)}, rights to {fmtDate(asset.expiryDate)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {stale.map((id) => (
              <p key={id} className="flex items-center justify-between gap-2 text-xs text-destructive">
                {env.assets.records.find((a) => a.id === id)?.name ?? id} is no longer available.
                <Button size="sm" variant="outline" onClick={() => toggleAsset(id, false)}>Remove</Button>
              </p>
            ))}
            {errors.media && <p className="text-xs text-destructive">{errors.media}</p>}
            <p className="text-xs text-muted-foreground">
              Only approved, in-date assets of this brand appear.
              {/* SOC-013: every writer is told where new media comes from; the link shows where the page opens for them. */}
              {" "}New media goes through the{" "}
              {canReachPath(env.role, "/dam") ? <Link className="text-info underline" to="/dam">asset library</Link> : "asset library"} first.
            </p>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            {mayWrite && <Button variant="outline" onClick={() => save("Draft")}>Save draft</Button>}
            {maySchedule && <Button onClick={() => save("Scheduled")}>Schedule post</Button>}
            {maySubmit && <Button onClick={submit}>Send for approval</Button>}
            {mayWrite && !maySchedule && !maySubmit && (
              <p className="text-xs text-muted-foreground">A social media manager schedules this post from your draft.</p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {account && channel && (
          <PostPreview account={account} channel={channel} brandName={env.brandName(brandId)} draft={draft} assets={env.assets.records} />
        )}
        <Card>
          <CardHeading title="Before scheduling" className="pb-2" />
          <CardContent>
            <ul className="space-y-2 text-sm">
              <Check label="Copy" problem={live.copy} />
              <Check label="Prohibited wording" problem={live.wording} />
              <Check label="Claim check" problem={live.claim} />
              <Check label="Media" problem={live.media} />
              <Check label="Disclosure" problem={live.disclosure} />
              <Check label="Time" problem={live.schedule} />
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
