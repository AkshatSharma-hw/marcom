/**
 * Company data: the active company's own data set, a tab per department, with each
 * table and where its data also shows in the app. Every rule (masking, export, links)
 * lives in `src/components/companydata/companyDataRules.ts`; this page picks the data
 * set and the department.
 */

import { useSearchParams } from "react-router-dom";

import { CompanyHeader } from "@/components/companydata/CompanyHeader";
import { DatasetOverview } from "@/components/companydata/DatasetOverview";
import { DepartmentPanel } from "@/components/companydata/DepartmentPanel";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getCompanyDataset } from "@/data/companies";
import { DEMO_PACKS, activeDemoPackId } from "@/lib/demoPack";
import { useRole } from "@/lib/rbac";

const TITLE = "Company data";

function CompanyDataContent() {
  const { role } = useRole();
  const pack = activeDemoPackId();
  const dataset = getCompanyDataset(pack);
  const [params, setParams] = useSearchParams();

  if (!dataset) {
    return (
      <div className="space-y-4 p-6">
        <PageHeader title={TITLE} />
        <p className="text-sm text-muted-foreground" data-testid="company-data-none">
          {DEMO_PACKS[pack].label} has no company data set. Choose a company from the company menu in the top bar to see its departments.
        </p>
      </div>
    );
  }

  const departments = dataset.departments;
  const requested = params.get("dept");
  const tab = departments.find((d) => d.id === requested)?.id ?? departments[0]?.id ?? "";
  const openTab = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("dept", id);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader title={TITLE} description="Each department's tables from the company's own data set." />
      <CompanyHeader dataset={dataset} />
      <DatasetOverview dataset={dataset} role={role} activeId={tab} onOpenTab={openTab} />
      {departments.length === 0 ? (
        <p className="text-sm text-muted-foreground">The data set names no departments.</p>
      ) : (
        <Tabs value={tab} onValueChange={openTab}>
          <TabsList className="h-auto flex-wrap justify-start">
            {departments.map((d) => (
              <TabsTrigger key={d.id} value={d.id}>
                {d.name}
              </TabsTrigger>
            ))}
          </TabsList>
          {departments.map((d) => (
            <TabsContent key={d.id} value={d.id} className="pt-2">
              <DepartmentPanel department={d} role={role} listPrefix={pack} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

export default function CompanyDataPage() {
  return (
    <ErrorBoundary>
      <CompanyDataContent />
    </ErrorBoundary>
  );
}
