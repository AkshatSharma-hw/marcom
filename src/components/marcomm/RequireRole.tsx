import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { useAccessEnv } from "@/components/access/useAccessEnv";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { ACCESS_COLLECTIONS, holdsPage, routablePeople, type PageGrant } from "@/data/enterprise/access";
import { PAGE_REQUEST_DECIDER, holdersOf, openPageRequestOf } from "@/data/enterprise/accessReview";
import { COMPANY_PACKS, activeDemoPackId } from "@/lib/demoPack";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { APP_ROLES, canSeeNav, useRole, type AppRole, type NavKey } from "@/lib/rbac";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { NAV_LABELS } from "@/lib/navLabels";
import { useCollection } from "@/store/DataStore";

const NO_PAGE_GRANTS: PageGrant[] = [];

interface RequireRoleProps {
  /** Nav key whose NAV_RESTRICTIONS entry gates this route. */
  navKey: NavKey;
  children: ReactNode;
  /** A per-record grant on top of the role rule, such as a war-room seat (XC-RESTRICT). */
  allow?: boolean;
  /** CONT-006: a record-level rule in place of the module rule, e.g. who opens a press statement. */
  rule?: (role: AppRole) => boolean;
}

/**
 * XC-017. Who can open a page, as the reader would ask for it: on a company's own data the
 * people of its org chart by their persona label, never the template roles of other packs.
 */
function peopleWithAccess(can: (role: AppRole) => boolean): string[] {
  const pack = activeDemoPackId();
  if (!COMPANY_PACKS.includes(pack)) return APP_ROLES.filter(can);
  const names = routablePeople(pack).filter((p) => can(p.role)).map((p) => p.name);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
}

/**
 * XC-017. "Request access" on the restricted screen: a page request for the signed-in
 * person, with a required reason, decided by the Platform Admin. An open request for the
 * page is named instead of a second button.
 */
function PageAccessRequest({ navKey, onSwitch }: { navKey: NavKey; onSwitch: () => void }) {
  const env = useAccessEnv();
  const { pathname, search } = useLocation();
  const [asking, setAsking] = useState(false);
  const open = openPageRequestOf(env.userId, navKey, env.requests);
  const label = NAV_LABELS[navKey];
  const admins = holdersOf(PAGE_REQUEST_DECIDER).map((p) => p.name).join(", ") || PAGE_REQUEST_DECIDER;
  return (
    <div className="flex flex-col items-center gap-2">
      {open ? (
        <p className="max-w-sm text-xs text-muted-foreground" data-testid="page-request-open">
          {open.id} is waiting on the Platform Admin, {admins}. You are told when it is decided.{" "}
          <Link to="/my-access" className="text-info hover:underline">See My access</Link>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        {!open && <Button size="sm" onClick={() => setAsking(true)}>Request access</Button>}
        <Button size="sm" variant="outline" onClick={onSwitch}>Switch identity</Button>
      </div>
      <DecisionConfirm
        open={asking}
        verb="Request access"
        object={label}
        title={`Request access to ${label}?`}
        consequence={`Your request goes to the Platform Admin, ${admins}, who approves or rejects it. You are told either way.`}
        reasonRequired
        reasonLabel="Why you need this page (required)"
        onConfirm={(reason) => {
          if (env.raisePageRequest({ pageKey: navKey, pagePath: `${pathname}${search}`, reason })) setAsking(false);
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

/**
 * Route-level RBAC guard. Renders children only when the current role can
 * see `navKey` (same rule the sidebar uses via canSeeNav), closing the
 * deep-link hole where restricted sections stayed reachable by URL.
 */
export function RequireRole({ navKey, children, allow = false, rule }: RequireRoleProps) {
  const { role, currentUser, userId } = useRole();
  const navigate = useNavigate();
  const can = rule ?? ((r: AppRole) => canSeeNav(r, navKey));
  /* XC-017: a page opened to this person by an approved page request. A record rule
     (a press statement) is narrower than the page, so a page grant does not open it. */
  const pageGrants = useCollection<PageGrant>(ACCESS_COLLECTIONS.pageGrants, NO_PAGE_GRANTS).records;
  const granted = !rule && holdsPage(userId, navKey, pageGrants);

  if (allow || can(role) || granted) return <>{children}</>;

  /* XC-017: the reader by their persona label and base role, and who holds the page. */
  const signedInAs = currentUser.name && currentUser.name !== role ? `${currentUser.name} (${role})` : role;
  /* CONT-006: a record-level rule names its own holders. */
  const holders = peopleWithAccess(can);

  return (
    <div className="p-6">
      <EmptyState
        icon={Lock}
        title="This area is restricted"
        hint={`This page is not part of your role. You are signed in as ${signedInAs}. People with access: ${holders.join(", ")}.`}
        {...(rule
          ? { action: { label: "Switch identity", onClick: () => navigate("/login") } }
          : { actionSlot: <PageAccessRequest navKey={navKey} onSwitch={() => navigate("/login")} /> })}
      />
    </div>
  );
}
