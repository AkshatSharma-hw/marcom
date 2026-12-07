import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";

import type { CompanyDepartment } from "@/data/companies";
import type { AppRole } from "@/data/types";
import { reachableLinks } from "./companyDataRules";

/** Where else this department's data shows, limited to the modules the role can open. */
export function UsedInLinks({ links, role }: { links: CompanyDepartment["usedIn"]; role: AppRole }) {
  const reachable = reachableLinks(role, links);
  if (links.length === 0) return null;
  return (
    <section aria-label="Also shown in" className="space-y-1">
      <h3 className="text-sm font-medium">Also shown in</h3>
      {reachable.length === 0 ? (
        <p className="text-xs text-muted-foreground">The modules that use this data are not open to your role.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {reachable.map((link) => (
            <li key={`${link.to}|${link.label}`}>
              <Link
                to={link.to}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {link.label}
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
