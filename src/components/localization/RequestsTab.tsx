/** FR-6.4.01. The requests in scope, and the one task each made per market. */

import { Languages, Plus } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { LocaleChip } from "@/components/marcomm/LocaleText";
import { CardHeading } from "@/components/platform/CardHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { draftState, isOverdue, type TranslationRequest, type TranslationTask } from "@/data/enterprise/localization";
import { fmtDateShort, plural } from "@/lib/format";

import { TaskTimeline } from "./previews";
import { DraftBadge, MarketStatusBadge } from "./shared";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

interface TaskRow {
  id: string;
  task: TranslationTask;
  title: string;
  market: string;
  brand: string;
  vendor: string;
  reviewer: string;
  legal: string;
}

interface RequestRow {
  id: string;
  request: TranslationRequest;
  title: string;
  brand: string;
  glossary: string;
  vendor: string;
  taskCount: number;
}

export function RequestsTab({ env, actions }: { env: LocalizationEnv; actions: LocalizationActions }) {
  const taskRows = env.visibleTasks.map((task): TaskRow => ({
    id: task.id,
    task,
    title: env.entryTitle(task.entryId),
    market: env.marketOf(task.marketId).name,
    brand: env.brandName(task.brandId),
    vendor: env.agencyName(task.vendorAgencyId),
    reviewer: env.personName(task.reviewerId),
    legal: env.personName(task.legalId),
  }));

  const requestRows = env.visibleRequests.map((request): RequestRow => ({
    id: request.id,
    request,
    title: env.entryTitle(request.entryId),
    brand: env.brandName(request.brandId),
    glossary: env.glossaryOf(request.glossaryId)?.name ?? request.glossaryId,
    vendor: env.agencyName(request.vendorAgencyId),
    taskCount: env.visibleTasks.filter((t) => t.requestId === request.id).length,
  }));

  const newRequest = env.canRequest ? (
    <Button size="sm" onClick={() => actions.newRequest()}>
      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New translation request
    </Button>
  ) : undefined;

  const empty = (
    <EmptyState
      icon={Languages}
      title="Translation tasks show here"
      hint={env.isVendor ? "Tasks assigned to your agency in this scope show here." : "A request makes one task per target market."}
      action={env.canRequest ? { label: "New translation request", onClick: () => actions.newRequest() } : undefined}
    />
  );

  const taskColumns: Column<TaskRow>[] = [
    {
      key: "title",
      label: "Source item",
      sort: (r) => r.title,
      csv: (r) => r.title,
      cell: (r) => (
        <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => actions.openTask("editor", r.id)}>
          {r.title}
        </button>
      ),
    },
    { key: "market", label: "Market", sort: (r) => r.market, csv: (r) => r.market, cell: (r) => <span className="flex flex-wrap items-center gap-1">{r.market} <LocaleChip locale={r.task.locale} className="whitespace-nowrap" /></span> },
    { key: "status", label: "Task status", sort: (r) => r.task.status, csv: (r) => r.task.status, cell: (r) => <MarketStatusBadge status={r.task.status} /> },
    { key: "draft", label: "Text", sort: (r) => draftState(r.task), csv: (r) => draftState(r.task), cell: (r) => <DraftBadge task={r.task} /> },
    { key: "brand", label: "Brand", sort: (r) => r.brand, csv: (r) => r.brand, cell: (r) => r.brand },
    { key: "vendor", label: "Vendor", sort: (r) => r.vendor, csv: (r) => r.vendor, cell: (r) => r.vendor },
    { key: "reviewer", label: "Local reviewer", sort: (r) => r.reviewer, csv: (r) => r.reviewer, cell: (r) => r.reviewer },
    { key: "legal", label: "Local legal", sort: (r) => r.legal, csv: (r) => r.legal, cell: (r) => r.legal },
    {
      key: "due",
      label: "Due",
      sort: (r) => r.task.dueDate,
      csv: (r) => r.task.dueDate,
      cell: (r) => (isOverdue(r.task) ? <span className="text-warning">{fmtDateShort(r.task.dueDate)}, overdue</span> : fmtDateShort(r.task.dueDate)),
    },
    { key: "request", label: "Request", sort: (r) => r.task.requestId, csv: (r) => r.task.requestId, cell: (r) => <span className="font-mono text-xs">{r.task.requestId}</span> },
  ];

  const requestColumns: Column<RequestRow>[] = [
    { key: "id", label: "Request", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <span className="font-mono text-xs">{r.id}</span> },
    { key: "title", label: "Source item", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => r.title },
    { key: "brand", label: "Brand", sort: (r) => r.brand, csv: (r) => r.brand, cell: (r) => r.brand },
    { key: "glossary", label: "Glossary", sort: (r) => r.glossary, csv: (r) => r.glossary, cell: (r) => r.glossary },
    { key: "due", label: "Due", sort: (r) => r.request.dueDate, csv: (r) => r.request.dueDate, cell: (r) => fmtDateShort(r.request.dueDate) },
    { key: "vendor", label: "Vendor", sort: (r) => r.vendor, csv: (r) => r.vendor, cell: (r) => r.vendor },
    { key: "tasks", label: "Tasks", right: true, sort: (r) => r.taskCount, csv: (r) => r.taskCount, cell: (r) => plural(r.taskCount, "market") },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading title="Translation tasks" className="pb-2" />
        <CardContent>
          <DataList
            id="loc-tasks"
            rows={taskRows}
            columns={taskColumns}
            text={(r) => `${r.title} ${r.market} ${r.brand} ${r.vendor}`}
            statusOf={(r) => r.task.status}
            statusLabel="task statuses"
            defaultHidden={["request"]}
            empty={empty}
            actions={newRequest}
          />
        </CardContent>
      </Card>
      <TaskTimeline env={env} actions={actions} />
      {requestRows.length > 0 && (
        <Card>
          <CardHeading title="Requests" className="pb-2" />
          <CardContent>
            <DataList
              id="loc-requests"
              rows={requestRows}
              columns={requestColumns}
              text={(r) => `${r.id} ${r.title} ${r.brand} ${r.glossary}`}
              empty={null}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
