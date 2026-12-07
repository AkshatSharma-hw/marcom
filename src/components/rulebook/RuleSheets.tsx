/**
 * The read-only detail sheets of the Brand rulebook: one guardrail policy, one
 * legal clause, one glossary term. A row in the rulebook clamps or abbreviates
 * what it holds; the sheet is where the whole rule can be read, with what it
 * applies to and, where the record carries them, the renderings it rules out.
 *
 * Copy in another script is given its direction and face here but no language
 * tag: the page's own cells carry those, and the rulebook's rendering checks
 * count them.
 */

import type { ReactNode } from "react";

import { LocaleChip } from "@/components/marcomm/LocaleText";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { GlossaryTerm, Jurisdiction, LegalClause, Policy } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { isRtl, localeDir, localeName, localeScript } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function scriptClass(locale: string): string | undefined {
  const script = localeScript(locale);
  return script === "arabic" ? "font-rtl leading-[1.85]" : script === "cjk" ? "font-cjk leading-[1.9]" : undefined;
}

/** Body copy in its own direction and face. */
function ScriptText({ locale, children, className }: { locale: string; children: ReactNode; className?: string }) {
  return (
    <span dir={localeDir(locale)} className={cn("block", isRtl(locale) && "text-right", scriptClass(locale), className)}>
      {children}
    </span>
  );
}

function Shell({ title, description, onClose, children }: { title: ReactNode; description: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base">{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const NameList = ({ names, empty }: { names: readonly string[]; empty: string }) =>
  names.length === 0 ? (
    <p className="text-xs text-muted-foreground">{empty}</p>
  ) : (
    <ul className="flex flex-wrap gap-1.5">
      {names.map((name) => (
        <li key={name} className="rounded-full border bg-muted px-2 py-0.5 text-xs">{name}</li>
      ))}
    </ul>
  );

export function PolicySheet(props: {
  policy: Policy;
  /** Brands that set this policy themselves. */
  ownBrands: readonly string[];
  /** Brands that pick it up from their parent. */
  inheritingBrands: readonly string[];
  onClose: () => void;
}) {
  const { policy, ownBrands, inheritingBrands, onClose } = props;
  return (
    <Shell
      title={policy.name}
      description={<><span className="font-mono text-xs">{policy.id}</span>, {policy.policyKind} policy</>}
      onClose={onClose}
    >
      <StatusBadge status={policy.enforcement === "block" ? "Blocked" : "At risk"}>
        {policy.enforcement === "block" ? "Blocks approval" : "Warns"}
      </StatusBadge>
      <Block title="Rule text">
        <p className="rounded-md border bg-muted/40 p-2.5 text-sm">{policy.ruleText}</p>
      </Block>
      <Block title="Set on">
        <NameList names={ownBrands} empty="No brand in view sets this policy itself." />
      </Block>
      <Block title="Inherited by">
        <NameList names={inheritingBrands} empty="No brand in view inherits it from a parent." />
      </Block>
      <Block title="Details">
        <Facts
          rows={[
            ["Kind", <span key="kind" className="capitalize">{policy.policyKind}</span>],
            ["Enforcement", policy.enforcement === "block" ? "A finding holds approval" : "A finding warns the reviewer"],
            ["Last updated", <span key="updated" className="tabular-nums">{fmtDate(policy.updatedAt)}</span>],
          ]}
        />
      </Block>
    </Shell>
  );
}

export function ClauseSheet(props: {
  clause: LegalClause;
  jurisdiction?: Jurisdiction;
  /** The later version that replaced this clause, if one has. */
  successor?: LegalClause;
  onClose: () => void;
}) {
  const { clause, jurisdiction, successor, onClose } = props;
  return (
    <Shell
      title={<span className="capitalize">{clause.kind} clause</span>}
      description={<><span className="font-mono text-xs">{clause.id}</span>, version {clause.version}{jurisdiction ? `, ${jurisdiction.name}` : ""}</>}
      onClose={onClose}
    >
      <div className="flex flex-wrap items-center gap-2">
        {successor ? (
          <StatusBadge status="Archived">Superseded by v{successor.version}</StatusBadge>
        ) : (
          <StatusBadge status="Approved">In force</StatusBadge>
        )}
        <LocaleChip locale={clause.locale} />
      </div>
      <Block title="Full text">
        <ScriptText locale={clause.locale} className="rounded-md border bg-muted/40 p-2.5 text-sm">{clause.text}</ScriptText>
      </Block>
      <Block title="Applies to">
        <Facts
          rows={[
            ["Jurisdiction", jurisdiction ? `${jurisdiction.code}, ${jurisdiction.name}` : clause.jurisdictionId],
            ["Language", `${clause.locale}, ${localeName(clause.locale)}`],
            ["Product category", clause.productCategory ?? "All categories"],
            ["Mandatory on", clause.channelKinds.length > 0 ? clause.channelKinds.join(", ") : "No channel named"],
          ]}
        />
        {jurisdiction?.notes && <p className="text-xs text-muted-foreground">{jurisdiction.notes}</p>}
      </Block>
      <Block title="Version">
        <Facts
          rows={[
            ["Version", <span key="version" className="tabular-nums">v{clause.version}</span>],
            ["Effective from", <span key="from" className="tabular-nums">{fmtDate(clause.effectiveFrom)}</span>],
            ["Replaces", clause.supersedesId ? <span key="replaces" className="font-mono">{clause.supersedesId}</span> : "Nothing, this is the first version"],
            ["Replaced by", successor ? <span key="by"><span className="font-mono">{successor.id}</span>, from {fmtDate(successor.effectiveFrom)}</span> : "Nothing, this is the version in force"],
          ]}
        />
      </Block>
    </Shell>
  );
}

export function TermSheet({ term, onClose }: { term: GlossaryTerm; onClose: () => void }) {
  return (
    <Shell
      title={<ScriptText locale={term.locale}>{term.term}</ScriptText>}
      description={<><span className="font-mono text-xs">{term.id}</span>, controlled term</>}
      onClose={onClose}
    >
      <LocaleChip locale={term.locale} />
      <Block title="Approved rendering">
        <ScriptText locale={term.locale} className="rounded-md border border-success/30 bg-success/10 p-2.5 text-sm font-medium">{term.approved}</ScriptText>
        {term.transliteration && <p className="text-xs text-muted-foreground">Transliteration: {term.transliteration}</p>}
      </Block>
      <Block title={`Never use (${term.avoid.length})`}>
        {term.avoid.length === 0 ? (
          <p className="text-xs text-muted-foreground">No rendering is ruled out for this term.</p>
        ) : (
          <ul className="space-y-1.5">
            {term.avoid.map((rendering) => (
              <li key={rendering} className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-sm text-muted-foreground line-through">
                <ScriptText locale={term.locale}>{rendering}</ScriptText>
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block title="Applies to">
        <Facts
          rows={[
            ["Language", `${term.locale}, ${localeName(term.locale)}`],
            ["Direction", isRtl(term.locale) ? "Right to left" : "Left to right"],
            ["Last updated", <span key="updated" className="tabular-nums">{fmtDate(term.updatedAt)}</span>],
          ]}
        />
      </Block>
    </Shell>
  );
}
