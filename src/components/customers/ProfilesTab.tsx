/** FR-2.2.03. Find a profile. Search, display and CSV all read the masked view. */

import { Link } from "react-router-dom";
import { ChevronRight, Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { businessModelOf, showsAccounts, showsHouseholds } from "@/data/enterprise";
import {
  RELATIONSHIP_LABEL, displayEmail, displayPhone, profileRows, profileSearchText, type ProfileRow,
} from "@/data/enterprise/customers";
import { personName } from "@/data/enterprise/privacy";
import { RestrictedValue } from "./shared";
import type { CustomersEnv } from "./useCustomersEnv";

export function ProfilesTab({ env }: { env: CustomersEnv }) {
  const { showPii } = env;
  const rows = profileRows(env.scoped.individuals, env.scoped.relationships, env.accounts);
  const models = env.brandIds.map((id) => businessModelOf(id, env.edb));
  const household = (r: ProfileRow) =>
    env.households.records.find((h) => h.id === r.person.householdId)?.name ?? "";
  const accountNames = (r: ProfileRow) => r.accounts.map((a) => a.name).join(", ");
  const brandNames = (r: ProfileRow) => [...new Set(r.relationships.map((x) => env.brandName(x.brandId)))].join(", ");

  const columns: Column<ProfileRow>[] = [
    {
      key: "name",
      label: "Name",
      sort: (r) => personName(r.person),
      csv: (r) => personName(r.person),
      cell: (r) => <Link className="font-medium text-info hover:underline" to={`/customers/${r.id}`}>{personName(r.person)}</Link>,
    },
    {
      key: "customerId",
      label: "Customer ID",
      sort: (r) => r.person.customerId,
      csv: (r) => r.person.customerId,
      cell: (r) => <span className="font-mono text-xs">{r.person.customerId}</span>,
    },
    {
      key: "email",
      label: "Email",
      csv: (r) => displayEmail(r.person.email, showPii),
      cell: (r) => <RestrictedValue text={displayEmail(r.person.email, showPii)} locked={!showPii} />,
    },
    {
      key: "phone",
      label: "Phone",
      csv: (r) => displayPhone(r.person.phone, showPii),
      cell: (r) => <RestrictedValue text={displayPhone(r.person.phone, showPii)} locked={!showPii} />,
    },
    { key: "brands", label: "Brands", sort: brandNames, csv: brandNames, cell: brandNames },
    {
      key: "relationships",
      label: "Relationships",
      sort: (r) => r.relationships.length,
      csv: (r) => r.relationships.map((x) => RELATIONSHIP_LABEL[x.kind]).join("; "),
      cell: (r) => r.relationships.map((x) => RELATIONSHIP_LABEL[x.kind]).join(", "),
    },
    { key: "region", label: "Region", sort: (r) => env.regionName(r.person.regionId), csv: (r) => env.regionName(r.person.regionId), cell: (r) => env.regionName(r.person.regionId) },
    { key: "stage", label: "Lifecycle stage", sort: (r) => r.person.lifecycleStage, csv: (r) => r.person.lifecycleStage, cell: (r) => r.person.lifecycleStage },
    /* SC-01: a column for a record type the brands in scope do not have is not shown at all. */
    ...(models.some(showsAccounts)
      ? [{ key: "account", label: "Account", sort: accountNames, csv: accountNames, cell: accountNames } satisfies Column<ProfileRow>]
      : []),
    ...(models.some(showsHouseholds)
      ? [{ key: "household", label: "Household", sort: household, csv: household, cell: household } satisfies Column<ProfileRow>]
      : []),
    /* The row end repeats the name link as a chevron, the platform's sign that a row opens a record. */
    {
      key: "open",
      label: "Open",
      right: true,
      cell: (r) => (
        <Link
          to={`/customers/${r.id}`}
          aria-label={`Open the profile of ${personName(r.person)}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m2.2-salesforce-contacts" compact />
        <ExternalDataLabel feed="m2.2-storefront-orders" compact />
        <ExternalDataLabel feed="m2.2-loyalty" compact />
        <p className="text-xs text-muted-foreground" data-testid="search-hint">
          {showPii
            ? "Search by email, customer ID or account."
            : "Search by customer ID or account. Your role sees email and phone masked, so they cannot be searched."}
        </p>
      </div>
      <DataList
        id="profiles"
        rows={rows}
        columns={columns}
        text={(r) => profileSearchText(r, showPii)}
        statusOf={(r) => r.person.lifecycleStage}
        statusLabel="stages"
        defaultHidden={["phone", "region"]}
        empty={<EmptyState icon={Users} title="No profiles in this scope" hint="Unified profiles appear here for the brands and regions in scope." />}
      />
    </div>
  );
}
