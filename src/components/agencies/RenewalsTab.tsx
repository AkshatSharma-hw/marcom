/** FR-X5.05. Renewal and exit dates on a calendar, with the 90-day window shaded. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { REMINDER_DAYS, contractDates, monthGrid, shiftMonth, withinReminder, type AgencyFocus, type ContractDate } from "@/data/enterprise/agencies";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDate } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AgenciesEnv } from "./useAgenciesEnv";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS_SHOWN = 4;

const monthLabel = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(DEFAULT_LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });

function MonthCard({ month, dates }: { month: string; dates: ContractDate[] }) {
  const inMonth = dates.filter((d) => d.date.startsWith(month));
  return (
    <Card data-testid={`calendar-${month}`}>
      <CardHeading title={monthLabel(month)} icon={<CalendarDays />} className="pb-2" />
      <CardContent className="space-y-2">
        <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
          {WEEKDAYS.map((day) => <span key={day} className="text-muted-foreground">{day}</span>)}
          {monthGrid(month).flat().map((day, index) => {
            if (!day) return <span key={`blank-${index}`} />;
            const events = dates.filter((d) => d.date === day);
            return (
              <span
                key={day}
                title={events.map((e) => `${e.kind}: ${e.agencyName}`).join(", ") || undefined}
                className={cn(
                  "rounded-sm py-0.5 tabular-nums",
                  withinReminder(day) && "bg-primary/10",
                  day === TODAY && "ring-1 ring-ring",
                  events.length > 0 && "bg-primary font-medium text-primary-foreground",
                )}
              >
                {Number(day.slice(-2))}
              </span>
            );
          })}
        </div>
        {inMonth.length === 0 ? (
          <p className="text-xs text-muted-foreground">No dates this month.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {inMonth.map((d) => (
              <li key={d.id}>
                <span className="font-medium">{fmtDate(d.date)}</span> {d.kind}:{" "}
                <Link to={`/agencies/${d.agencyId}`} className="text-info underline-offset-2 hover:underline">{d.agencyName}</Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const reminderText = (d: ContractDate): string =>
  d.inWindow ? `Inside ${REMINDER_DAYS} days` : d.daysAway < 0 ? "Passed" : "Later";

export function RenewalsTab({ env, focus, onEdit }: { env: AgenciesEnv; focus?: AgencyFocus; onEdit?: (id: string) => void }) {
  const [start, setStart] = useState(TODAY.slice(0, 7));
  /* AGY-001: from the exits tile, only the exits inside the reminder window. */
  const dates = contractDates(env.scoped).filter((d) => focus !== "exits" || (d.kind === "Exit" && d.inWindow));
  const months = Array.from({ length: MONTHS_SHOWN }, (_, index) => shiftMonth(start, index));

  const columns: Column<ContractDate>[] = [
    {
      key: "agency", label: "Agency", sort: (d) => d.agencyName, csv: (d) => d.agencyName,
      cell: (d) => <Link to={`/agencies/${d.agencyId}`} className="text-info underline-offset-2 hover:underline">{d.agencyName}</Link>,
    },
    { key: "kind", label: "Date type", sort: (d) => d.kind, csv: (d) => d.kind, cell: (d) => d.kind },
    { key: "date", label: "Date", sort: (d) => d.date, csv: (d) => d.date, cell: (d) => fmtDate(d.date) },
    { key: "days", label: "Days away", right: true, sort: (d) => d.daysAway, csv: (d) => d.daysAway, cell: (d) => d.daysAway },
    {
      key: "reminder", label: "Reminder", sort: (d) => reminderText(d), csv: (d) => reminderText(d),
      cell: (d) => <StatusBadge status={d.inWindow ? "At risk" : "Planned"}>{reminderText(d)}</StatusBadge>,
    },
    {
      key: "actions", label: "Actions",
      cell: (d) => {
        const record = env.recordOf(d.agencyId);
        return d.kind === "Exit" && d.inWindow && onEdit && record && env.canEdit(record)
          ? <Button variant="outline" size="sm" aria-label={`Plan exit for ${d.agencyName}`} onClick={() => onEdit(d.agencyId)}>Plan exit</Button>
          : null;
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Earlier months" onClick={() => setStart(shiftMonth(start, -1))}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
        <Button variant="outline" size="icon" aria-label="Later months" onClick={() => setStart(shiftMonth(start, 1))}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
        <p className="text-xs text-muted-foreground">
          Shaded days fall inside the {REMINDER_DAYS}-day reminder window. A date inside it puts a reminder on the agency manager's task list.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {months.map((month) => <MonthCard key={month} month={month} dates={dates} />)}
      </div>
      <DataList
        id="agencies-dates"
        rows={dates}
        columns={columns}
        text={(d) => `${d.agencyName} ${d.kind}`}
        statusOf={(d) => d.kind}
        statusLabel="date types"
        empty={
          <EmptyState
            icon={CalendarClock}
            title="No renewal or exit dates"
            hint="This calendar shows each agency's renewal and exit dates, set on its record."
            action={{ label: "Show this month", onClick: () => setStart(TODAY.slice(0, 7)) }}
          />
        }
      />
    </div>
  );
}
