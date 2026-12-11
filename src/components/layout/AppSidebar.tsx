import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  BarChart3,
  Beaker,
  Blocks,
  BookMarked,
  Bot,
  BrainCircuit,
  Briefcase,
  Building2,
  Cable,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Contact,
  Crosshair,
  Database,
  Ear,
  FileBarChart,
  FileText,
  Fingerprint,
  FlaskConical,
  Gauge,
  GitBranch,
  GraduationCap,
  Images,
  KeyRound,
  Landmark,
  Languages,
  LayoutDashboard,
  LogIn,
  Lightbulb,
  ListTodo,
  Megaphone,
  MessagesSquare,
  MonitorPlay,
  Network,
  Newspaper,
  Palette,
  PieChart,
  Plug,
  Radar,
  Route,
  Scale,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Sigma,
  Sparkles,
  Stamp,
  Target,
  UserRoundSearch,
  Users,
  UsersRound,
  Wallet,
  Waypoints,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAccessView } from "@/data/useLiveDB";
import { canSeeNav, useRole, type NavKey } from "@/lib/rbac";
import { NAV_LABELS } from "@/lib/navLabels";

/** Labels are not stored here — they come from NAV_LABELS, keyed by `key`. */
interface NavItem {
  to: string;
  icon: LucideIcon;
  key: NavKey;
  /** Other routes this item stands for, so it reads as active there too. */
  alsoOn?: readonly string[];
  /** SHELL-003: shown only to a role that cannot see this other item, which then stands in for it. */
  unlessSees?: NavKey;
}

/**
 * SHELL-003. One "Assets" item over the one asset register: Asset operations (/dam) for
 * everyone who opens it, and the library (/assets) for a role that opens only that. Both
 * routes stay reachable; the sidebar no longer lists them side by side.
 */
const ONE_ASSETS_LABEL_KEY: NavKey = "dam";
const labelOf = (item: NavItem): string => (item.unlessSees === ONE_ASSETS_LABEL_KEY ? NAV_LABELS[ONE_ASSETS_LABEL_KEY] : NAV_LABELS[item.key]);
const isOn = (pathname: string, to: string): boolean => pathname === to || pathname.startsWith(`${to}/`);

interface NavGroup {
  group: string | null;
  items: NavItem[];
}

/**
 * Navigation groups are named for the business function a user is there to do,
 * not for the lifecycle verb behind it.
 *
 * The lifecycle stage names (Govern / Understand / Plan / Create / Activate /
 * Measure) describe the operating model correctly, but they read as internal
 * vocabulary to a customer opening the product for the first time — "Understand"
 * does not tell anyone they will find audiences and market data there. The
 * lifecycle is still taught in the two places built for it: LifecycleStepper on
 * every detail record, and the Brand to Demand page. So the menu is free to use
 * the words the business already uses.
 *
 * Mapping from the lifecycle stages, for anyone tracing this back:
 *   Understand           -> Voice of Customer
 *   Plan                 -> Campaigns
 *   Create + Comply      -> Content & Creative
 *   Activate             -> Customer Engagement
 *   Govern               -> Brand & Compliance
 *   Measure + Learn      -> Performance & Insights
 *   Workspace            -> Platform
 *
 * Order tells a business story rather than a process one: know the customer,
 * plan the work, produce it, take it to market, keep it compliant, prove it
 * worked. Brand to Demand leads ungrouped as the one-screen explanation of the
 * whole module; Command center closes it as the cockpit you return to.
 */
const navGroups: NavGroup[] = [
  {
    group: null,
    items: [
      { to: "/lifecycle", icon: Route, key: "lifecycle" },
    ],
  },
  {
    group: "Strategy & Planning",
    items: [
      { to: "/strategy", icon: Target, key: "strategy" },
      { to: "/planning", icon: ClipboardList, key: "planning" },
    ],
  },
  {
    group: "Voice of Customer",
    items: [
      { to: "/audiences", icon: Users, key: "audiences" },
      { to: "/customers", icon: Contact, key: "customers" },
      { to: "/research", icon: FlaskConical, key: "research" },
      { to: "/accounts", icon: Landmark, key: "accounts" },
      // Market sizing, trends, share of voice and competitor watch — observed
      // market context rather than a planning artefact.
      { to: "/market", icon: Radar, key: "market" },
      { to: "/listening", icon: Ear, key: "listening" },
      { to: "/stp", icon: Crosshair, key: "stp" },
      { to: "/personas", icon: UserRoundSearch, key: "personas" },
    ],
  },
  {
    group: "Campaigns",
    items: [
      { to: "/ideas", icon: Lightbulb, key: "ideas" },
      { to: "/campaigns", icon: Megaphone, key: "campaigns" },
      { to: "/execution", icon: ListTodo, key: "execution" },
      { to: "/budget", icon: Wallet, key: "budget" },
      { to: "/finance", icon: Landmark, key: "finance" },
      { to: "/calendar", icon: CalendarDays, key: "calendar" },
      { to: "/events", icon: CalendarRange, key: "events" },
    ],
  },
  {
    group: "Content & Creative",
    items: [
      { to: "/creative", icon: Palette, key: "creative" },
      { to: "/content", icon: FileText, key: "content" },
      { to: "/dxp", icon: Blocks, key: "dxp" },
      { to: "/dam", icon: Images, key: "dam", alsoOn: ["/assets"] },
      { to: "/assets", icon: Images, key: "assets", unlessSees: "dam" },
      { to: "/localization", icon: Languages, key: "localization" },
      // Drafting and clearing are one flow, so the approval queue sits with
      // what it approves.
      { to: "/approvals", icon: CheckSquare, key: "approvals" },
    ],
  },
  {
    group: "Customer Engagement",
    items: [
      { to: "/communications", icon: MessagesSquare, key: "communications" },
      { to: "/channels", icon: PieChart, key: "channels" },
      { to: "/journeys", icon: GitBranch, key: "journeys" },
      { to: "/orchestration", icon: Workflow, key: "orchestration" },
      { to: "/connectors", icon: Plug, key: "connectors" },
      { to: "/adtech", icon: MonitorPlay, key: "adtech" },
      { to: "/social", icon: Share2, key: "social" },
      { to: "/personalization", icon: Sparkles, key: "personalization" },
      { to: "/commerce", icon: ShoppingCart, key: "commerce" },
      { to: "/automation", icon: Zap, key: "automation" },
      { to: "/internal", icon: Building2, key: "internal" },
      { to: "/pr", icon: Newspaper, key: "pr" },
      { to: "/agencies", icon: Briefcase, key: "agencies" },
    ],
  },
  {
    group: "Brand & Compliance",
    items: [
      { to: "/rulebook", icon: BookMarked, key: "rulebook" },
      { to: "/architecture", icon: Network, key: "architecture" },
      { to: "/guardrails", icon: ShieldCheck, key: "guardrails" },
      { to: "/approval-governance", icon: Stamp, key: "approvalgov" },
      { to: "/governance", icon: Shield, key: "governance" },
      { to: "/privacy", icon: Fingerprint, key: "privacy" },
    ],
  },
  {
    group: "Performance & Insights",
    items: [
      { to: "/performance", icon: BarChart3, key: "performance" },
      { to: "/attribution", icon: Sigma, key: "attribution" },
      { to: "/scorecard", icon: Gauge, key: "scorecard" },
      { to: "/experiments", icon: Beaker, key: "experiments" },
      { to: "/programs", icon: Scale, key: "programs" },
      { to: "/learning", icon: GraduationCap, key: "learning" },
      { to: "/reports", icon: FileBarChart, key: "reports" },
      // A cross-cutting analysis tool — where people look when a number needs
      // explaining — rather than a lifecycle-stage output.
      { to: "/graph", icon: Waypoints, key: "graph" },
    ],
  },
  {
    group: "Platform",
    items: [
      // Agents span every stage, so the roster is platform tooling.
      { to: "/agents", icon: Bot, key: "agents" },
      { to: "/integrations", icon: Cable, key: "integrations" },
      { to: "/ai-context", icon: BrainCircuit, key: "aicontext" },
      { to: "/access", icon: KeyRound, key: "access" },
      { to: "/people", icon: UsersRound, key: "people" },
      { to: "/company-data", icon: Database, key: "companydata" },
      { to: "/admin", icon: Settings, key: "admin" },
      { to: "/dashboard", icon: LayoutDashboard, key: "dashboard" },
    ],
  },
];

/**
 * Groups the person has folded away, remembered across visits. Every group
 * starts open: with nothing stored the menu reads as it always did, and only
 * the person's own choice hides anything.
 */
const FOLDED_KEY = "marcomm-nav-folded";
function readFolded(): string[] {
  try {
    const raw = localStorage.getItem(FOLDED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((g): g is string => typeof g === "string") : [];
  } catch {
    return [];
  }
}

interface AppSidebarProps {
  /** "sheet" renders an always-expanded nav for the mobile drawer. */
  variant?: "desktop" | "sheet";
  /** Called when a nav item is clicked (used to close the mobile sheet). */
  onNavigate?: () => void;
}

export function AppSidebar({ variant = "desktop", onNavigate }: AppSidebarProps) {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [folded, setFolded] = useState<string[]>(readFolded);
  const { role } = useRole();
  const { pathname } = useLocation();
  const toggleGroup = (name: string) =>
    setFolded((current) => {
      const next = current.includes(name) ? current.filter((g) => g !== name) : [...current, name];
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: the fold lasts for this visit only */
      }
      return next;
    });

  const inSheet = variant === "sheet";
  const collapsed = !inSheet && railCollapsed;

  /* WF-011 step 6 (SHELL-001): with no active grant left, the shell lists no page, only the way out. */
  const { removed } = useAccessView();
  const visibleGroups = removed
    ? []
    : navGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => canSeeNav(role, item.key) && !(item.unlessSees && canSeeNav(role, item.unlessSees))),
      }))
      .filter((g) => g.items.length > 0);
  /* The group holding the open page never folds away, so the active item is
     always on screen. */
  const isFolded = (g: NavGroup) =>
    g.group !== null && folded.includes(g.group) && !g.items.some((item) => [item.to, ...(item.alsoOn ?? [])].some((to) => isOn(pathname, to)));

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col bg-sidebar border-r border-sidebar-border",
        inSheet
          ? "w-full border-r-0"
          : cn("max-md:hidden transition-all duration-200", collapsed ? "w-16" : "w-60"),
      )}
    >
      {/* Logo */}
      <div className={cn("flex h-14 items-center gap-2.5 px-3", collapsed && "justify-center px-0")}>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary">
          <span className="text-sm font-semibold text-white">M</span>
        </div>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="text-[16px] font-semibold text-sidebar-foreground">MarCom</div>
            <div className="text-[11px] text-muted-foreground">Brand to Demand</div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {visibleGroups.map((group, gi) => (
          <div key={group.group ?? `group-${gi}`} className={cn(gi > 0 && "mt-3")}>
            {group.group && !collapsed && (
              <button
                type="button"
                onClick={() => toggleGroup(group.group as string)}
                aria-expanded={!isFolded(group)}
                className="group/fold flex w-full items-center justify-between rounded-md px-2 pb-1.5 pt-0.5 text-[11px] uppercase tracking-wider text-muted-foreground hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {group.group}
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 opacity-0 transition-transform group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100",
                    isFolded(group) && "-rotate-90 opacity-100",
                  )}
                  aria-hidden="true"
                />
              </button>
            )}
            {/* The rail (icons only) has no group names to unfold by, so it
                always shows every icon. */}
            {(collapsed || !isFolded(group)) && (
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    // The full name on hover wherever the label can be cut off.
                    title={collapsed || labelOf(item).length > 23 ? labelOf(item) : undefined}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground transition-colors",
                        "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        collapsed && "justify-center px-0",
                        (isActive || (item.alsoOn ?? []).some((to) => isOn(pathname, to))) &&
                          "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground",
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!collapsed && <span className="truncate">{labelOf(item)}</span>}
                  </NavLink>
                );
              })}
            </div>
            )}
          </div>
        ))}
        {removed && (
          <NavLink
            to="/login"
            title={collapsed ? "Switch identity" : undefined}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground transition-colors",
              "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              collapsed && "justify-center px-0",
            )}
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Switch identity</span>}
          </NavLink>
        )}
      </nav>

      {/* Collapse toggle (desktop rail only) */}
      {!inSheet && (
      <div className="border-t border-sidebar-border p-2">
        <button
          type="button"
          onClick={() => setRailCollapsed((c) => !c)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground transition-colors",
            "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed && "justify-center px-0",
          )}
        >
          {collapsed ? (
            <ChevronsRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <>
              <ChevronsLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
      )}
    </aside>
  );
}
