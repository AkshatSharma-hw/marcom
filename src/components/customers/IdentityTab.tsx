/** FR-2.2.02. Match rules, the preview that must precede them, and the unmerge log. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, GitMerge } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  IDENTITY_ADMIN_ROLE, MATCH_KEY_HINT, MATCH_KEY_LABEL, REVERSAL_WINDOW_DAYS, SURVIVOR_GONE, canReverseMerge, reversalOwner,
  displayKey, matchPreview, mergeKeyValue, mergeState, moveRule, reversalDeadline, ruleActivationBlockers,
  ruleSignature, rulesInOrder, unmergeBlockers,
  type IdentityRule, type MatchKey, type MatchPreview, type MergeRecord,
} from "@/data/enterprise/customers";
import { useDemoFlag } from "@/data/useDemoFlag";
import { routablePeople } from "@/data/enterprise/access";
import { personName } from "@/data/enterprise/privacy";
import { DEMO_NOW_MS } from "@/data/selectors/campaignSelectors";
import { fmtDate, plural } from "@/lib/format";
import { MergeBadge, Panel, RestrictedValue } from "./shared";
import { customerActions, type CustomersEnv } from "./useCustomersEnv";

export const SIMULATED_DAYS = REVERSAL_WINDOW_DAYS + 1;

function KeyValue({ env, ruleKey, value }: { env: CustomersEnv; ruleKey: MatchKey; value: string }) {
  const sensitive = ruleKey === "email" || ruleKey === "phone";
  if (!value) return <span className="text-muted-foreground">Erased</span>;
  return <RestrictedValue text={displayKey(ruleKey, value, env.showPii)} locked={sensitive && !env.showPii} />;
}

function RuleList(props: { rules: IdentityRule[]; canEdit: boolean; onChange: (next: IdentityRule[]) => void }) {
  const { rules, canEdit, onChange } = props;
  const ordered = rulesInOrder(rules);
  const toggle = (rule: IdentityRule, enabled: boolean) => onChange(rules.map((r) => (r.id === rule.id ? { ...r, enabled } : r)));
  /* XC-005: a new order is said, with the next step. */
  const reorder = (rule: IdentityRule, by: -1 | 1) => {
    const next = moveRule(rules, rule.id, by);
    onChange(next);
    const first = rulesInOrder(next)[0];
    toast.success(`Match rule order changed: ${first ? `${MATCH_KEY_LABEL[first.key]} now runs first` : "saved"}`, {
      description: "Run the match preview before activating.",
    });
  };
  return (
    <ol className="divide-y rounded-md border" data-testid="rule-list">
      {ordered.map((rule, index) => (
        <li key={rule.id} className="flex flex-wrap items-center gap-3 p-2.5" data-rule={rule.key}>
          <span className="w-5 text-center text-xs tabular-nums text-muted-foreground">{index + 1}</span>
          <div className="min-w-48 flex-1">
            <div className="text-sm font-medium">{MATCH_KEY_LABEL[rule.key]}</div>
            <div className="text-xs text-muted-foreground">{MATCH_KEY_HINT[rule.key]}</div>
          </div>
          <Switch checked={rule.enabled} disabled={!canEdit} aria-label={`Use the ${MATCH_KEY_LABEL[rule.key]} rule`} onCheckedChange={(on) => toggle(rule, on)} />
          <div className="flex gap-1">
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={!canEdit || index === 0} aria-label={`Move ${MATCH_KEY_LABEL[rule.key]} up`} onClick={() => reorder(rule, -1)}>
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="outline" size="icon" className="h-7 w-7" disabled={!canEdit || index === ordered.length - 1} aria-label={`Move ${MATCH_KEY_LABEL[rule.key]} down`} onClick={() => reorder(rule, 1)}>
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </li>
      ))}
    </ol>
  );
}

function PreviewResult({ env, preview }: { env: CustomersEnv; preview: MatchPreview }) {
  return (
    <div className="space-y-3" data-testid="match-preview">
      <div>
        <p className="mb-1 text-sm font-medium">{plural(preview.merges.length, "sample merge")}</p>
        {preview.merges.length === 0 ? (
          <p className="text-xs text-muted-foreground">These rules find nothing left to merge.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Keeps</TableHead>
                  <TableHead>Merges in</TableHead>
                  <TableHead>Matched by</TableHead>
                  <TableHead>Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.merges.map((m) => (
                  <TableRow key={m.id} data-testid="preview-merge">
                    <TableCell>{env.profileName(m.survivorId)} <span className="text-xs text-muted-foreground">{m.survivorId}</span></TableCell>
                    <TableCell>{env.profileName(m.mergedId)} <span className="text-xs text-muted-foreground">{m.mergedId}</span></TableCell>
                    <TableCell>{MATCH_KEY_LABEL[m.ruleKey]}</TableCell>
                    <TableCell><KeyValue env={env} ruleKey={m.ruleKey} value={m.matchedValue} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
      {preview.held.length > 0 && (
        <details className="rounded-md border p-2.5 text-sm">
          <summary className="cursor-pointer">{plural(preview.held.length, "pair")} held back, not merged</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {preview.held.map((h) => (
              <li key={h.id} data-testid="preview-held">
                {env.profileName(h.firstId)} and {env.profileName(h.secondId)}: {h.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ReverseButton(props: { env: CustomersEnv; merge: MergeRecord; nowMs: number; onPick: (merge: MergeRecord) => void }) {
  const { env, merge, nowMs, onPick } = props;
  if (merge.status === "Reversed") {
    return (
      <span className="text-xs text-muted-foreground">
        {fmtDate(merge.reversedAt ?? "")} by {env.personName(merge.reversedByStakeholderId ?? "")}
      </span>
    );
  }
  const blockers = unmergeBlockers(merge, env.merges.records, env.individuals.records, nowMs);
  /* CUST-002: a kept profile outside this reader's view is not gone; name who can reverse it. */
  const ownerLine = () => {
    const owner = reversalOwner(routablePeople());
    return `Reversible by ${owner?.name ?? IDENTITY_ADMIN_ROLE} until ${fmtDate(reversalDeadline(merge))}`;
  };
  if (blockers[0] === SURVIVOR_GONE && !env.isAdmin) return <span className="text-xs text-muted-foreground">{ownerLine()}</span>;
  if (blockers.length > 0) return <span className="text-xs text-muted-foreground">{blockers[0]}</span>;
  if (!canReverseMerge(env.role)) return <span className="text-xs text-muted-foreground">{ownerLine()}</span>;
  return <Button variant="outline" size="sm" onClick={() => onPick(merge)}>Reverse</Button>;
}

export function IdentityTab({ env }: { env: CustomersEnv }) {
  const [draft, setDraft] = useState<IdentityRule[]>(env.rules.records);
  const [preview, setPreview] = useState<MatchPreview | null>(null);
  const [previewed, setPreviewed] = useState<string | null>(null);
  /* ADMIN-002: "Show this log 31 days later" is set from Administration > Demo controls. */
  const later = useDemoFlag("customers-log-later").on;
  const [picked, setPicked] = useState<MergeRecord | null>(null);
  const nowMs = DEMO_NOW_MS + (later ? SIMULATED_DAYS * 86_400_000 : 0);
  const actions = customerActions(env);
  const blockers = ruleActivationBlockers(draft, previewed);
  const activatedAt = env.settings.records[0]?.rulesActivatedAt;

  const change = (next: IdentityRule[]) => {
    setDraft(next);
    setPreview(null);
    setPreviewed(null);
  };
  const runPreview = () => {
    setPreview(matchPreview(draft, env.individuals.records, env.relationships.records, env.merges.records));
    setPreviewed(ruleSignature(draft));
  };
  const activate = () => {
    const made = actions.activateRules(draft, preview?.merges ?? []);
    setPreview(null);
    setPreviewed(null);
    toast.success(`Rules activated, ${plural(made, "merge")} made`);
  };
  const reverse = () => {
    if (!picked) return;
    actions.reverseMerge(picked);
    toast.success(`${picked.id} reversed. Both profiles are back.`);
    setPicked(null);
  };

  const state = (m: MergeRecord) => mergeState(m, nowMs);
  const columns: Column<MergeRecord>[] = [
    { key: "id", label: "Merge", sort: (m) => m.id, csv: (m) => m.id, cell: (m) => <span className="font-mono text-xs">{m.id}</span> },
    {
      key: "survivor",
      label: "Kept profile",
      sort: (m) => personName(m.before.survivor),
      csv: (m) => `${personName(m.before.survivor)} (${m.survivorId})`,
      cell: (m) => <>{personName(m.before.survivor)} <span className="text-xs text-muted-foreground">{m.survivorId}</span></>,
    },
    {
      key: "merged",
      label: "Merged profile",
      sort: (m) => personName(m.before.merged),
      csv: (m) => `${personName(m.before.merged)} (${m.mergedId})`,
      cell: (m) => <>{personName(m.before.merged)} <span className="text-xs text-muted-foreground">{m.mergedId}</span></>,
    },
    { key: "rule", label: "Matched by", sort: (m) => m.ruleKey, csv: (m) => MATCH_KEY_LABEL[m.ruleKey], cell: (m) => MATCH_KEY_LABEL[m.ruleKey] },
    {
      key: "value",
      label: "Value",
      csv: (m) => (mergeKeyValue(m) ? displayKey(m.ruleKey, mergeKeyValue(m), env.showPii) : "Erased"),
      cell: (m) => <KeyValue env={env} ruleKey={m.ruleKey} value={mergeKeyValue(m)} />,
    },
    { key: "mergedAt", label: "Merged", sort: (m) => m.mergedAt, csv: (m) => m.mergedAt, cell: (m) => fmtDate(m.mergedAt) },
    { key: "deadline", label: "Reversible until", sort: (m) => reversalDeadline(m), csv: (m) => reversalDeadline(m), cell: (m) => fmtDate(reversalDeadline(m)) },
    { key: "state", label: "State", sort: state, csv: state, cell: (m) => <MergeBadge state={state(m)} /> },
    { key: "action", label: "Reversal", cell: (m) => <ReverseButton env={env} merge={m} nowMs={nowMs} onPick={setPicked} /> },
  ];

  return (
    <div className="space-y-4">
      <Panel
        title="Match rules"
        note={
          env.isAdmin
            ? `Rules run from the top, and a profile claimed by one rule is gone before the next. ${activatedAt ? `Last activated ${fmtDate(activatedAt)}.` : "Not activated yet."}`
            : `Read only. The ${IDENTITY_ADMIN_ROLE} sets these.`
        }
        action={<CountChip>{draft.filter((r) => r.enabled).length} of {draft.length} on</CountChip>}
      >
        <div className="space-y-3">
          <RuleList rules={draft} canEdit={env.isAdmin} onChange={change} />
          {env.isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={runPreview}>Run match preview</Button>
              <Button size="sm" disabled={blockers.length > 0} onClick={activate}>Activate rules</Button>
              {blockers.length > 0 && <span className="text-xs text-muted-foreground" data-testid="rule-blocker">{blockers[0]}</span>}
            </div>
          )}
          {preview && <PreviewResult env={env} preview={preview} />}
        </div>
      </Panel>

      <Panel
        title="Unmerge log"
        note={`Every merge, reversible for ${REVERSAL_WINDOW_DAYS} days on the demo clock. A reversal restores both profiles and stays in this log.`}
        action={
          <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <CountChip>{env.merges.records.filter((m) => state(m) === "Reversible").length} reversible of {env.merges.records.length}</CountChip>
            {later && <span>Read {SIMULATED_DAYS} days after today</span>}
          </label>
        }
      >
        <DataList
          id="unmerge-log"
          rows={env.merges.records}
          columns={columns}
          text={(m) => `${m.id} ${personName(m.before.survivor)} ${personName(m.before.merged)} ${m.survivorId} ${m.mergedId}`}
          statusOf={state}
          statusLabel="states"
          defaultHidden={["value"]}
          empty={<EmptyState icon={GitMerge} title="No merges yet" hint="Merges appear here when match rules are activated, so they can be reversed." action={env.isAdmin ? { label: "Run match preview", onClick: runPreview } : undefined} />}
        />
      </Panel>

      <AlertDialog open={picked !== null} onOpenChange={(open) => !open && setPicked(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reverse {picked?.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              {picked && personName(picked.before.survivor)} ({picked?.survivorId}) and {picked && personName(picked.before.merged)} ({picked?.mergedId}) go back to being
              two profiles, exactly as they were before the merge. This pair will not be proposed again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep merged</AlertDialogCancel>
            <AlertDialogAction onClick={reverse}>Reverse merge</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="text-xs text-muted-foreground">
        Looking for a person? <Link className="text-info underline" to="/customers?tab=profiles">Search profiles</Link>.
      </p>
    </div>
  );
}
