/**
 * XC-001. "Who gets told": every hand-off and decision that raises a bell item, and who it
 * reaches. Read-only, and read from the routing table in src/lib/notify.ts, so this list and
 * the routes the bell follows are one table.
 */

import { BellRing } from "lucide-react";

import { CardHeading } from "@/components/platform/CardHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Card, CardContent } from "@/components/ui/card";
import { whoGetsTold, type WhoGetsToldLine } from "@/lib/notify";

type Row = WhoGetsToldLine & { id: string };

const COLUMNS: Column<Row>[] = [
  { key: "page", label: "Page", sort: (r) => r.page, csv: (r) => r.page, cell: (r) => r.page },
  { key: "event", label: "When", sort: (r) => r.event, csv: (r) => r.event, cell: (r) => r.event },
  { key: "who", label: "Who gets told", csv: (r) => r.who, cell: (r) => r.who },
  {
    key: "prefix",
    label: "Bell item",
    csv: (r) => r.prefixes.join(" "),
    cell: (r) => <span className="font-mono text-[10px] text-muted-foreground">{r.prefixes.join(", ")}</span>,
  },
];

export function WhoGetsToldTable() {
  const rows: Row[] = whoGetsTold().map((line, i) => ({ ...line, id: `WGT-${String(i + 1).padStart(3, "0")}` }));
  return (
    <Card>
      <CardHeading
        title="Who gets told"
        icon={<BellRing />}
        description="Each hand-off and decision raises one bell item for the people who act next and the person whose work was decided. The person who acted is never told of their own action. Read only."
        className="pb-2"
      />
      <CardContent className="p-0">
        <DataList
          id="admin.who-gets-told"
          rows={rows}
          columns={COLUMNS}
          text={(r) => `${r.page} ${r.event} ${r.who}`}
          defaultHidden={["prefix"]}
          empty={<p className="p-4 text-sm text-muted-foreground">No hand-off matches.</p>}
        />
      </CardContent>
    </Card>
  );
}
