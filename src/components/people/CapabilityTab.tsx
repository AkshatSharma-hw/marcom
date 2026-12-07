/** FR-X6.01 The capability map: skills by discipline, with a current and a target level. */

import { useState } from "react";
import { ChevronRight, CircleCheck, CircleDashed, Layers, TrendingDown } from "lucide-react";

import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import {
  canEditLevels, canSetNeeds, canSuggestTarget, disciplineName, type CapabilityView,
} from "@/data/enterprise/people";
import { plural } from "@/lib/format";
import { LevelsDialog } from "./LevelsDialog";
import { SkillSheet } from "./SkillSheet";
import { TargetDialog } from "./TargetDialog";
import { LevelBar, RowAction, ScopeEmpty } from "./shared";
import type { PeopleEnv } from "./usePeopleEnv";

/** Where a skill stands against its target, from the same fields the Gap column reads. */
type Standing = "all" | "below" | "met" | "none";
const standingOf = (v: CapabilityView): Exclude<Standing, "all"> => (!v.counted ? "none" : v.gap > 0 ? "below" : "met");

export function CapabilityTab({ env }: { env: PeopleEnv }) {
  const [targeting, setTargeting] = useState<CapabilityView | null>(null);
  const [suggesting, setSuggesting] = useState<CapabilityView | null>(null);
  const [assessing, setAssessing] = useState<CapabilityView | null>(null);
  /* View state only: which standing card is chosen, and which skill's detail is open. */
  const [standing, setStanding] = useState<Standing>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const { actor } = env;
  const shown = standing === "all" ? env.views : env.views.filter((v) => standingOf(v) === standing);
  const countOf = (s: Exclude<Standing, "all">) => env.views.filter((v) => standingOf(v) === s).length;
  const detail = env.views.find((v) => v.id === detailId);
  const label = (v: CapabilityView) => `${v.skill.name}, ${env.brandName(v.brandId)}`;

  const columns: Column<CapabilityView>[] = [
    {
      key: "discipline", label: "Discipline",
      cell: (v) => disciplineName(v.skill.disciplineId),
      sort: (v) => disciplineName(v.skill.disciplineId),
      csv: (v) => disciplineName(v.skill.disciplineId),
    },
    {
      key: "skill", label: "Skill",
      cell: (v) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {v.skill.name}
          {v.skill.model && <Badge variant="outline" className="font-normal">{v.skill.model} focus</Badge>}
        </span>
      ),
      sort: (v) => v.skill.name,
      csv: (v) => v.skill.name,
    },
    { key: "brand", label: "Brand", cell: (v) => env.brandName(v.brandId), sort: (v) => env.brandName(v.brandId), csv: (v) => env.brandName(v.brandId) },
    { key: "stage", label: "Stage", cell: (v) => v.skill.stage, sort: (v) => v.skill.stage, csv: (v) => v.skill.stage },
    { key: "current", label: "Current", cell: (v) => <LevelBar level={v.currentLevel} />, sort: (v) => v.currentLevel, csv: (v) => v.currentLevel },
    {
      key: "target", label: "Target",
      cell: (v) => (v.targetLevel === null ? <StatusBadge status="At risk">No target</StatusBadge> : <LevelBar level={v.targetLevel} muted />),
      sort: (v) => v.targetLevel ?? 0,
      csv: (v) => v.targetLevel ?? "No target",
    },
    {
      key: "gap", label: "Gap", right: true,
      cell: (v) => (v.counted ? v.gap : <span className="text-xs text-muted-foreground">Not counted</span>),
      sort: (v) => v.gap,
      csv: (v) => (v.counted ? v.gap : "Not counted"),
    },
    { key: "holders", label: "People", right: true, cell: (v) => v.holders, sort: (v) => v.holders, csv: (v) => v.holders },
    {
      key: "need", label: "Stage need",
      cell: (v) => v.stageNeed || <span className="text-muted-foreground">Not set</span>,
      csv: (v) => v.stageNeed,
    },
    {
      key: "actions", label: "Actions",
      cell: (v) => (
        <div className="flex gap-1">
          {canSetNeeds(actor, v.brandId) && <RowAction label="Set target" name={label(v)} onClick={() => setTargeting(v)} />}
          {/* PEOPLE-003: a Brand Manager off the roster suggests, the functional head sets. */}
          {canSuggestTarget(actor, v.brandId) && <RowAction label="Suggest a target" name={label(v)} onClick={() => setSuggesting(v)} />}
          {canEditLevels(actor, v.brandId) && <RowAction label="Edit levels" name={label(v)} onClick={() => setAssessing(v)} />}
        </div>
      ),
    },
    {
      key: "open", label: "Open",
      cell: (v) => (
        <button
          type="button"
          aria-label={`Open skill: ${label(v)}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setDetailId(v.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-2 pt-2">
      <p className="text-sm text-muted-foreground">
        Current is the people holding the skill on that brand, averaged and rounded down. A skill with no target level does not count toward any gap total.
      </p>
      {env.views.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<Standing>
            label="Filter skills by standing against target"
            value={standing}
            onChange={setStanding}
            options={[
              { value: "all", label: "All skills", count: env.views.length, icon: <Layers /> },
              { value: "below", label: "Below target", count: countOf("below"), icon: <TrendingDown /> },
              { value: "met", label: "At target", count: countOf("met"), tone: "success", icon: <CircleCheck /> },
              /* Amber, as the row's own pill is: a missing target waits on a functional head. */
              { value: "none", label: "No target", count: countOf("none"), tone: "warning", icon: <CircleDashed /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {shown.length} of {plural(env.views.length, "skill")} on the brands in scope. Open one to see its stage need and linked roles.
          </p>
        </div>
      )}
      {env.views.length > 0 && shown.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No skill in this scope has this standing.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setStanding("all")}>
            Show all skills
          </button>
        </p>
      ) : (
        <DataList
          id="people-capability"
          rows={shown}
          outside={{ total: env.views.length, active: standing !== "all", onClear: () => setStanding("all"), keepStatusFilter: true }}
          columns={columns}
          text={(v) => `${v.skill.name} ${disciplineName(v.skill.disciplineId)} ${env.brandName(v.brandId)} ${v.skill.stage}`}
          statusOf={(v) => disciplineName(v.skill.disciplineId)}
          statusLabel="disciplines"
          defaultHidden={["need"]}
          empty={<ScopeEmpty title="The capability map lists the skills each brand in scope needs. None are in this scope." onClear={env.clearScope} />}
        />
      )}
      {detail && <SkillSheet env={env} view={detail} onClose={() => setDetailId(null)} />}
      {targeting && <TargetDialog env={env} view={targeting} onClose={() => setTargeting(null)} />}
      {suggesting && <TargetDialog env={env} view={suggesting} suggest onClose={() => setSuggesting(null)} />}
      {assessing && <LevelsDialog env={env} view={assessing} onClose={() => setAssessing(null)} />}
    </div>
  );
}
