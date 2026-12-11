/**
 * The organizational structure's people: a directory, the same people by reporting line,
 * and one person's rights. Only the Platform Admin can view the app as one of them, read
 * only and with a reason (ACCESS-001).
 */

import { useState } from "react";
import { ChevronRight, Users } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { Masked } from "@/components/marcomm/Masked";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ASSIGNMENT_NOTES, assignmentsFor, isProposedLimit, moduleRightsOf, reportingTree,
  type ChartNode, type PersonProfile,
} from "@/data/enterprise/accessProfiles";
import { NAV_KEYS } from "@/lib/rbac";
import { isNewOrgRole, orgRoleOf } from "@/lib/orgRoles";
import type { AccessEnv } from "./useAccessEnv";
import { ViewAsButton } from "./ViewAs";

/** First and last initial, for the circle beside a name. */
const initialsOf = (name: string): string => {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((w) => w?.charAt(0) ?? "").join("").toUpperCase();
};

const heldLabels = (env: AccessEnv, id: string): string[] => [
  ...new Set(env.activeGrantsOf(id).map((g) => (g.level === "Enterprise" ? "Enterprise" : `${g.level}: ${env.scopeName(g.level, g.scopeId)}`))),
];

/** An assignment the reader may not see is counted, so the row does not read as empty. */
function assignmentText(env: AccessEnv, profile: PersonProfile): string {
  if (!profile.assignmentKind) return "None named";
  const { shown, withheld } = assignmentsFor(profile, env.view);
  const outside = withheld > 0 ? [`${withheld} outside your scope`] : [];
  return [...shown.map((a) => a.label), ...outside].join(", ");
}

function RightsTable({ profile }: { profile: PersonProfile }) {
  const rights = moduleRightsOf(profile.role);
  const opened = rights.length;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">Rights by module</h3>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Module</TableHead>
              <TableHead>Rights</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rights.map((right) => (
              <TableRow key={right.navKey}>
                <TableCell className="font-medium">
                  {right.label}
                  {right.proposed && <Badge variant="outline" className="ml-2 font-normal">Proposed</Badge>}
                </TableCell>
                <TableCell>{right.wording ?? right.spelled}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        {isNewOrgRole(profile.role)
          ? `${opened} of ${NAV_KEYS.length} modules, plus the Brand to Demand overview everyone opens. Every other module is denied, and shows nothing to this role. Each right applies only inside the scope above.`
          : "These are the rights the document grants. This role also keeps the modules it already held in the demo, which the role matrix lists in full."}
      </p>
    </section>
  );
}

function ProfileSheet({ env, profile, onClose }: { env: AccessEnv; profile: PersonProfile; onClose: () => void }) {
  const row = orgRoleOf(profile.role);
  const manager = profile.managerId ? env.personName(profile.managerId) : null;
  const team = env.profiles.filter((p) => p.managerId === profile.id);
  const { shown, withheld } = assignmentsFor(profile, env.view);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full space-y-4 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{profile.person.name}</SheetTitle>
          <SheetDescription>{profile.title}. {profile.fn}.</SheetDescription>
        </SheetHeader>

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Reports to</dt>
          <dd>{manager ?? "Top of the structure"}</dd>
          <dt className="text-muted-foreground">Email</dt>
          <dd><Masked field="customer.email" value={profile.person.email} /></dd>
          <dt className="text-muted-foreground">Team</dt>
          <dd>{team.length > 0 ? team.map((p) => p.person.name).join(", ") : "None"}</dd>
          <dt className="text-muted-foreground">Scope</dt>
          <dd className="space-y-1">
            <div>{profile.scopeText}</div>
            <div className="flex flex-wrap gap-1">
              {heldLabels(env, profile.id).map((text) => <Badge key={text} variant="secondary" className="font-normal">{text}</Badge>)}
            </div>
          </dd>
        </dl>

        {profile.assignmentKind && (
          <section className="space-y-1">
            <h3 className="text-sm font-medium">Assignment: {profile.assignmentKind.toLowerCase()}</h3>
            <ul className="list-inside list-disc text-sm">
              {shown.map((a) => <li key={a.label}>{a.label}</li>)}
              {withheld > 0 && <li className="text-muted-foreground">{withheld} outside your scope</li>}
            </ul>
            <p className="text-xs text-muted-foreground">{ASSIGNMENT_NOTES[profile.assignmentKind]}</p>
          </section>
        )}

        <RightsTable profile={profile} />

        <section className="space-y-1">
          <h3 className="text-sm font-medium">Limits</h3>
          <ul className="space-y-1 text-sm">
            {(row?.limits ?? []).map((limit) => (
              <li key={limit}>
                {limit}
                {isProposedLimit(limit) && <Badge variant="outline" className="ml-2 font-normal">Proposed</Badge>}
              </li>
            ))}
          </ul>
        </section>

        {/* ACCESS-001: no "Sign in as". Only the Platform Admin may view as someone, read only. */}
        <ViewAsButton person={profile.person} />
      </SheetContent>
    </Sheet>
  );
}

function ChartBranch({ node, onOpen }: { node: ChartNode; onOpen: (id: string) => void }) {
  const { profile, reports } = node;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(profile.id)}
        aria-label={`Open the profile of ${profile.person.name}, ${profile.title}`}
        className="rounded-md border bg-card px-2 py-1 text-left text-sm transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="font-medium">{profile.person.name}</span>{" "}
        <span className="text-xs text-muted-foreground">{profile.title}</span>
      </button>
      {reports.length > 0 && (
        <ul className="ml-3 mt-1 space-y-1 border-l pl-4">
          {reports.map((child) => <ChartBranch key={child.profile.id} node={child} onOpen={onOpen} />)}
        </ul>
      )}
    </li>
  );
}

export function ProfilesTab({ env }: { env: AccessEnv }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = env.profiles.find((p) => p.id === openId);
  const managerName = (p: PersonProfile) => (p.managerId ? env.personName(p.managerId) : "Top of the structure");

  const columns: Column<PersonProfile>[] = [
    {
      key: "name",
      label: "Person",
      cell: (p) => (
        <span className="flex items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground"
            aria-hidden="true"
          >
            {initialsOf(p.person.name)}
          </span>
          <button
            type="button"
            className="rounded-sm text-left font-medium underline decoration-border underline-offset-2 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenId(p.id)}
          >
            {p.person.name}
          </button>
        </span>
      ),
      sort: (p) => p.person.name,
      csv: (p) => p.person.name,
    },
    { key: "title", label: "Title", cell: (p) => p.title, sort: (p) => p.title, csv: (p) => p.title },
    { key: "function", label: "Function", cell: (p) => p.fn, sort: (p) => p.fn, csv: (p) => p.fn },
    { key: "manager", label: "Manager", cell: managerName, sort: managerName, csv: managerName },
    {
      key: "scope",
      label: "Scope",
      cell: (p) => (
        <div className="space-y-1">
          <div>{p.scopeText}</div>
          <div className="flex flex-wrap gap-1">
            {heldLabels(env, p.id).map((text) => <Badge key={text} variant="secondary" className="font-normal">{text}</Badge>)}
          </div>
        </div>
      ),
      csv: (p) => `${p.scopeText} ${heldLabels(env, p.id).join("; ")}`,
    },
    { key: "assignment", label: "Assignment", cell: (p) => assignmentText(env, p), csv: (p) => assignmentText(env, p) },
    {
      key: "open",
      label: "Open",
      cell: (p) => (
        <button
          type="button"
          aria-label={`Open the profile of ${p.person.name}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpenId(p.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        A sample person for every role in the organizational structure. Open a profile to read their rights, their limits and what is still proposed. The Platform Admin can also view the app as them, read only.
      </p>
      <Tabs defaultValue="directory">
        <TabsList>
          <TabsTrigger value="directory">Directory</TabsTrigger>
          <TabsTrigger value="chart">Org chart</TabsTrigger>
        </TabsList>
        <TabsContent value="directory">
          <DataList
            id="access-profiles"
            rows={[...env.profiles]}
            columns={columns}
            text={(p) => `${p.person.name} ${p.title} ${p.fn} ${managerName(p)} ${assignmentText(env, p)}`}
            statusOf={(p) => p.fn}
            statusLabel="functions"
            empty={<EmptyState icon={Users} title="No profiles to list" hint="This list shows each person in the organizational structure." />}
          />
        </TabsContent>
        <TabsContent value="chart">
          <ul aria-label="Reporting lines" className="space-y-1">
            {reportingTree(env.profiles).map((node) => <ChartBranch key={node.profile.id} node={node} onOpen={setOpenId} />)}
          </ul>
        </TabsContent>
      </Tabs>
      {open && <ProfileSheet env={env} profile={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
