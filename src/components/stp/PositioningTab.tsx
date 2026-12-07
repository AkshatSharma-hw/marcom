/** FR-3.2.04 and FR-3.2.05. Statements per product, and the concept tests sent from them. */

import { useState } from "react";
import { FlaskConical, Plus, Quote } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import type { Positioning } from "@/data/enterprise/brandMarket";
import {
  positioningSentence, testStateOf, validProofCount, type ConceptTest,
} from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { PositioningRecord } from "./PositioningRecord";
import { SimulatedBadge, TestBadge } from "./shared";
import type { StpEnv } from "./useStpEnv";

interface TabProps {
  env: StpEnv;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export function PositioningTab({ env, selectedId, onSelect }: TabProps) {
  const [creating, setCreating] = useState(false);
  const selected = env.scopedPositionings.find((p) => p.id === selectedId);
  const canCreate = env.scopeBrandIds.some((id) => env.canEditPositioning(id));
  const productName = (p: Positioning) => env.edb.products.find((x) => x.id === p.productId)?.name ?? "Brand level";
  const startNew = () => {
    onSelect(null);
    setCreating(true);
  };

  const columns: Column<Positioning>[] = [
    { key: "id", label: "Record", sort: (p) => p.id, csv: (p) => p.id, cell: (p) => <span className="font-mono text-xs">{p.id}</span> },
    { key: "brand", label: "Brand", sort: (p) => env.brandName(p.brandId), csv: (p) => env.brandName(p.brandId), cell: (p) => env.brandName(p.brandId) },
    { key: "product", label: "Product", sort: productName, csv: productName, cell: productName },
    { key: "statement", label: "Statement", csv: (p) => positioningSentence(p), cell: (p) => <div className="min-w-72 text-xs">{positioningSentence(p)}</div> },
    {
      key: "proof",
      label: "Linked proof",
      right: true,
      sort: (p) => validProofCount(p, env.proof),
      csv: (p) => validProofCount(p, env.proof),
      cell: (p) => {
        const count = validProofCount(p, env.proof);
        return count > 0 ? count : <span className="text-destructive">None</span>;
      },
    },
    {
      key: "test",
      label: "Concept test",
      sort: (p) => testStateOf(p.id, env.tests.records),
      csv: (p) => testStateOf(p.id, env.tests.records),
      cell: (p) => <TestBadge state={testStateOf(p.id, env.tests.records)} />,
    },
    { key: "status", label: "Status", sort: (p) => p.status, csv: (p) => p.status, cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: "open",
      label: "Action",
      cell: (p) => (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Open ${p.id}`}
          onClick={() => {
            setCreating(false);
            onSelect(p.id);
          }}
        >
          Open
        </Button>
      ),
    },
  ];

  const testColumns: Column<ConceptTest>[] = [
    { key: "id", label: "Test", sort: (t) => t.id, csv: (t) => t.id, cell: (t) => <span className="font-mono text-xs">{t.id}</span> },
    { key: "positioning", label: "Record", sort: (t) => t.positioningId, csv: (t) => t.positioningId, cell: (t) => <span className="font-mono text-xs">{t.positioningId}</span> },
    { key: "source", label: "Source", csv: () => "Simulated", cell: () => <SimulatedBadge /> },
    { key: "state", label: "State", sort: (t) => t.outcome ?? t.status, csv: (t) => t.outcome ?? t.status, cell: (t) => <TestBadge state={t.outcome ?? "Awaiting result"} /> },
    { key: "pct", label: "Top-two-box", right: true, sort: (t) => t.topBoxPct ?? -1, csv: (t) => t.topBoxPct?.toFixed(1) ?? "", cell: (t) => (t.topBoxPct === undefined ? "Pending" : `${t.topBoxPct.toFixed(1)}%`) },
    { key: "respondents", label: "Simulated respondents", right: true, sort: (t) => t.respondents ?? -1, csv: (t) => t.respondents ?? "", cell: (t) => t.respondents ?? "Pending" },
    { key: "sent", label: "Sent", sort: (t) => t.sentOn, csv: (t) => t.sentOn, cell: (t) => fmtDateShort(t.sentOn) },
    { key: "returned", label: "Returned", sort: (t) => t.returnedOn ?? "", csv: (t) => t.returnedOn ?? "", cell: (t) => (t.returnedOn ? fmtDateShort(t.returnedOn) : "Pending") },
  ];

  const add = canCreate ? { label: "New positioning", onClick: startNew } : undefined;

  const withStatus = (status: Positioning["status"]) => env.scopedPositionings.filter((p) => p.status === status).length;

  /* STP-003: a reader held to one brand learns that brand has none yet, not that it is hidden. */
  const emptyTitle = env.scopeBrandIds.length === 1
    ? `No ${env.brandName(env.scopeBrandIds[0])} positioning yet`
    : "No positioning in this scope";

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={<Quote />}
        title="Positioning statements"
        summary={`${withStatus("Approved")} approved · ${withStatus("In review")} in review · ${withStatus("Draft")} in draft`}
      />
      <DataList
        id="stp-positionings"
        rows={env.scopedPositionings}
        columns={columns}
        text={(p) => `${p.id} ${positioningSentence(p)} ${env.brandName(p.brandId)} ${productName(p)}`}
        statusOf={(p) => p.status}
        statusLabel="statuses"
        empty={<EmptyState icon={Quote} title={emptyTitle} hint="A positioning statement says who a product is for, what it offers and the proof." action={add} />}
        actions={add && <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New positioning</Button>}
      />

      {(selected || creating) && (
        <PositioningRecord
          key={selected?.id ?? "new"}
          env={env}
          positioning={selected}
          onCreated={(id) => {
            setCreating(false);
            onSelect(id);
          }}
          onClose={() => {
            setCreating(false);
            onSelect(null);
          }}
        />
      )}

      <section className="space-y-2" aria-labelledby="stp-tests-heading">
        <h2 id="stp-tests-heading" className="text-base font-medium">Concept tests</h2>
        <DataList
          id="stp-concept-tests"
          rows={env.scopedTests}
          columns={testColumns}
          text={(t) => `${t.id} ${t.positioningId} ${t.statement}`}
          statusOf={(t) => t.outcome ?? t.status}
          statusLabel="states"
          empty={
            <EmptyState
              icon={FlaskConical}
              title="No concept tests in this scope"
              hint="A concept test checks a statement with its target persona before approval."
              action={env.scopedPositionings[0] ? { label: "Open a statement", onClick: () => onSelect(env.scopedPositionings[0].id) } : undefined}
            />
          }
        />
      </section>
    </div>
  );
}
