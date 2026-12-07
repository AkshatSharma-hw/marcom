/** The review agenda: what the next review has to deal with, read live. */

import type { ReactNode } from "react";
import { CalendarCheck, FlaskConical, History } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { testResult } from "@/data/enterprise/loop";
import {
  REVIEW_WINDOW_DAYS, overdueDecisions, programsDueForReview, undecidedTests,
} from "@/data/enterprise/programs";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DecisionBadge, DefinedTile } from "./shared";
import type { ProgramsActions, ProgramsEnv } from "./useProgramsEnv";

function Section(props: {
  title: string;
  /** One line under the title: what puts a row here and what takes it off. */
  description: string;
  /** How many rows the section holds, for the chip in its header. */
  count: string;
  testId: string;
  heads: string[];
  children: ReactNode;
  empty?: ReactNode;
}) {
  return (
    <Card data-testid={props.testId}>
      <CardHeading
        title={<>{props.title}</>}
        description={
          <>
            {props.description}
          </>
        }
        right={
          <>
            {!props.empty && <CountChip className="shrink-0">{props.count}</CountChip>}
          </>
        }
        className="pb-2"
      />
      <CardContent>
        {props.empty ?? (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>{props.heads.map((head) => <TableHead key={head}>{head}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>{props.children}</TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AgendaTab(props: { env: ProgramsEnv; actions: ProgramsActions; onOpenTab: (tab: string) => void }) {
  const { env, actions, onOpenTab } = props;
  const due = programsDueForReview(env.scopedPrograms);
  const tests = undecidedTests(env.scopedTests);
  const overdue = overdueDecisions(env.scopedDecisions);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <DefinedTile label="Reviews due" value={due.length} source="Program register" definition={`Active programs with a review date in the next ${REVIEW_WINDOW_DAYS} days, or already past it.`} />
        <DefinedTile label="Tests without a decision" value={tests.length} source="Test registry" definition="Completed tests that do not yet link to a scale, fix or stop decision." />
        <DefinedTile label="Decisions overdue" value={overdue.length} source="Decision history" definition="Decisions past their next review date with no outcome recorded." />
      </div>

      <Section
        title={`Programs due for review in the next ${REVIEW_WINDOW_DAYS} days`}
        description="Active programs whose review date is close or already past. Each leaves the list once a decision moves its review on."
        count={plural(due.length, "review")}
        testId="agenda-reviews"
        heads={["Program", "Review date", "Status", "Owner", ""]}
        empty={due.length === 0 ? (
          <EmptyState icon={CalendarCheck} title="No reviews are due" hint="Programs appear here when their review date is close." action={{ label: "Open the register", onClick: () => onOpenTab("register") }} />
        ) : undefined}
      >
        {due.map((p) => (
          <TableRow key={p.id}>
            <TableCell className="font-medium">
              {p.name}
              <div className="font-mono text-xs font-normal text-muted-foreground">{p.id}</div>
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{fmtDateShort(p.reviewDate)}</TableCell>
            <TableCell>
              {p.reviewDate < TODAY
                ? <StatusBadge status="At risk">Past due</StatusBadge>
                : <StatusBadge status="Planned">Due soon</StatusBadge>}
            </TableCell>
            <TableCell>{env.personName(p.ownerStakeholderId)}</TableCell>
            <TableCell className="text-right">
              <Button variant="outline" size="sm" onClick={() => actions.openPack(p.id)}>Open review pack</Button>
            </TableCell>
          </TableRow>
        ))}
      </Section>

      <Section
        title="Completed tests with no decision"
        description="A finished test stays here until a scale, fix or stop decision links to it."
        count={plural(tests.length, "test")}
        testId="agenda-tests"
        heads={["Test", "Program", "Result", "Ended", ""]}
        empty={tests.length === 0 ? (
          <EmptyState icon={FlaskConical} title="Every completed test has a decision" hint="A completed test stays here until a decision links to it." action={{ label: "Open decision history", onClick: () => onOpenTab("history") }} />
        ) : undefined}
      >
        {tests.map((t) => {
          const result = testResult(t);
          return (
            <TableRow key={t.id}>
              <TableCell className="font-medium">
                {t.name}
                <div className="font-mono text-xs font-normal text-muted-foreground">{t.id}</div>
              </TableCell>
              <TableCell>{env.programName(t.programId)}</TableCell>
              <TableCell className="whitespace-nowrap">
                {!result ? "No result" : result.significant ? `Significant, ${result.liftPct >= 0 ? "+" : ""}${result.liftPct.toFixed(1)}%` : "Inconclusive"}
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">{fmtDateShort(t.endDate)}</TableCell>
              <TableCell className="text-right">
                {env.canDecide && (
                  <Button variant="outline" size="sm" onClick={() => actions.recordDecisionForTest(t.id)}>Record decision</Button>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </Section>

      <Section
        title="Overdue decisions"
        description="Decisions whose next review has passed with no outcome recorded against them."
        count={plural(overdue.length, "decision")}
        testId="agenda-overdue"
        heads={["Decision", "Program", "Owner", "Follow-up was due", "Status", ""]}
        empty={overdue.length === 0 ? (
          <EmptyState icon={History} title="No decision is overdue" hint="A decision appears here when its next review passes with no outcome." action={{ label: "Open decision history", onClick: () => onOpenTab("history") }} />
        ) : undefined}
      >
        {overdue.map((d) => (
          <TableRow key={d.id}>
            <TableCell><DecisionBadge decision={d.decision} /> <span className="ml-1 font-mono text-xs text-muted-foreground">{d.id}</span></TableCell>
            <TableCell>{env.programName(d.programId)}</TableCell>
            <TableCell>{env.personName(d.ownerStakeholderId)}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{fmtDateShort(d.nextReviewDate)}</TableCell>
            <TableCell><StatusBadge status="At risk">Overdue</StatusBadge></TableCell>
            <TableCell className="text-right">
              <Button variant="outline" size="sm" onClick={() => onOpenTab("history")}>Open decision history</Button>
            </TableCell>
          </TableRow>
        ))}
      </Section>
    </div>
  );
}
