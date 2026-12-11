/**
 * XC-013. The one "Demo data" line in the shell. It replaces the demo, simulated, seeded and
 * spec wording that used to sit on the working pages. "Details" opens the Administration demo
 * panel for the Platform Admin and a read-only explanation for everyone else.
 */

import { useState } from "react";
import { Link } from "react-router-dom";

import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDate } from "@/lib/format";
import { canSeeNav, useRole } from "@/lib/rbac";

export function DemoBanner() {
  const { role } = useRole();
  const [open, setOpen] = useState(false);
  const company = getSeedDB().org?.name ?? "This company";
  const admin = canSeeNav(role, "admin");
  return (
    <div role="note" aria-label="Demo data" data-testid="demo-banner" className="border-b bg-muted/40 px-4 py-1 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Demo data:</span> {company} is a fictional company. Records, connectors and AI
      drafts are simulated. The clock is fixed at {fmtDate(DEMO_NOW_ISO)}.{" "}
      {admin ? (
        <Link to="/admin" className="text-info hover:underline">Details</Link>
      ) : (
        <button type="button" className="text-info hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          Details
        </button>
      )}
      {open && !admin && (
        <span className="mt-0.5 block">
          No outside system is connected: feeds, sends and syncs are recorded here and go nowhere. What you change is kept in
          this browser. Time moves only when the Platform Admin moves it from Administration.
        </span>
      )}
    </div>
  );
}
