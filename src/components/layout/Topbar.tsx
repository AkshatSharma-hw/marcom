import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, KeyRound, LogOut, SlidersHorizontal, UserRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CompanyMenu } from "@/components/layout/CompanyMenu";
import { CopilotPanel } from "@/components/marcomm/CopilotPanel";
import { GlobalSearch } from "@/components/marcomm/GlobalSearch";
import { NotificationPopover } from "@/components/marcomm/NotificationPopover";
import { cn } from "@/lib/utils";
import { NAV_LABELS } from "@/lib/navLabels";
import { navKeyOfPath, useRole } from "@/lib/rbac";
import {
  LOCALES,
  useScope,
  type BrandId,
  type BusinessUnitId,
  type LocaleId,
  type RegionId,
} from "@/lib/scope";
import { LOCALE_SCOPE_HINT, localeScopeApplies } from "@/lib/localeScope";

const ALL = "all";

/**
 * Brand / business unit / region / language selects, shared by the desktop row
 * and mobile popover. Language is a scope dimension like the other three:
 * content is held per locale, so "which language" is a question about which
 * records are in view, not a display preference.
 *
 * Exported for the embedded build, which has no top bar and draws these in a
 * bar of their own (see EmbeddedScopeBar).
 */
export function ScopeSelects({ stacked = false }: { stacked?: boolean }) {
  const { brandId, businessUnitId, regionId, localeId, setScope, permitted, limited } = useScope();
  const { pathname } = useLocation();
  /* FR-X4.03. "All" means all of theirs, and the words should say so. */
  const allOf = (noun: string) => (limited ? `All my ${noun}` : `All ${noun}`);
  const localeApplies = localeScopeApplies(pathname);

  const trigger = (width: string) =>
    stacked ? "h-8 w-full text-xs" : `h-8 ${width} text-xs`;

  const field = (label: string, select: ReactNode) =>
    stacked ? (
      <div className="space-y-1">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        {select}
      </div>
    ) : (
      select
    );

  return (
    <>
      {field(
        "Brand",
        <Select
          value={brandId ?? ALL}
          onValueChange={(v) =>
            setScope({ brandId: v === ALL ? undefined : (v as BrandId) })
          }
        >
          <SelectTrigger className={trigger("w-[130px]")} aria-label="Brand scope">
            <SelectValue placeholder={allOf("brands")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{allOf("brands")}</SelectItem>
            {permitted.brands.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      )}

      {field(
        "Business unit",
        <Select
          value={businessUnitId ?? ALL}
          onValueChange={(v) =>
            setScope({ businessUnitId: v === ALL ? undefined : (v as BusinessUnitId) })
          }
        >
          <SelectTrigger className={trigger("w-[140px]")} aria-label="Business unit scope">
            <SelectValue placeholder={allOf("BUs")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{allOf("BUs")}</SelectItem>
            {permitted.businessUnits.map((bu) => (
              <SelectItem key={bu.id} value={bu.id}>
                {bu.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      )}

      {field(
        "Region",
        <Select
          value={regionId ?? ALL}
          onValueChange={(v) =>
            setScope({ regionId: v === ALL ? undefined : (v as RegionId) })
          }
        >
          <SelectTrigger className={trigger("w-[120px]")} aria-label="Region scope">
            <SelectValue placeholder={allOf("regions")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{allOf("regions")}</SelectItem>
            {permitted.regions.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      )}

      {field(
        "Language",
        <Select
          value={localeId ?? ALL}
          onValueChange={(v) =>
            setScope({ localeId: v === ALL ? undefined : (v as LocaleId) })
          }
        >
          <SelectTrigger
            className={cn(trigger("w-[150px]"), !localeApplies && "opacity-60")}
            aria-label="Language scope"
            // Only content and rulebook records carry a locale, so on other
            // pages the control is honest about having no effect rather than
            // looking global and silently doing nothing.
            title={
              localeApplies
                ? "Language scope"
                : `Language scope applies to ${LOCALE_SCOPE_HINT}. Records on this page have no language.`
            }
          >
            <SelectValue placeholder="All languages" />
          </SelectTrigger>
          {/* No hint node inside SelectContent: Radix collects its children as
              items and throws on anything else, including a bare SelectLabel
              outside a SelectGroup. The reach is carried by the trigger's
              title and its dimmed state instead. */}
          <SelectContent>
            <SelectItem value={ALL}>All languages</SelectItem>
            {LOCALES.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>,
      )}
    </>
  );
}

interface TopbarProps {
  /** Current page context slot rendered on the left. */
  children?: ReactNode;
  className?: string;
}

/**
 * "MarCom | <page>", the platform header title.
 *
 * Every module on the platform names itself and the open page here, so the
 * header answers "where am I" without the sidebar. It is hidden below md,
 * where the menu button and the page's own heading already carry that and the
 * bar has no room to spare.
 *
 * The title is the one part of the bar that gives way: the page name shortens
 * with an ellipsis before any control on the right is pushed off the end.
 */
function ModuleTitle() {
  const { pathname } = useLocation();
  const navKey = navKeyOfPath(pathname);

  return (
    <div className="flex min-w-0 items-center gap-2 max-md:hidden">
      <span className="shrink-0 text-sm font-medium">MarCom</span>
      {navKey && (
        <>
          <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
          <span className="truncate text-xs text-muted-foreground">
            {NAV_LABELS[navKey]}
          </span>
        </>
      )}
    </div>
  );
}

export function Topbar({ children, className }: TopbarProps) {
  const { currentUser, signOut } = useRole();
  const navigate = useNavigate();

  return (
    <header
      className={cn(
        "flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {children}
        <ModuleTitle />
      </div>

      {/* The controls never shrink and never clip. They get shorter in steps
          instead, by dropping their words and keeping their icons, and the title
          on the left gives way in between.
          Measured on the company with the longest name and the longest page
          name, sidebar open and help rail showing, where the header is the
          viewport less 289px. Every control at full size needs 821px, and the
          title 246px. So below 1400px the search and the avatar are their icons
          (573px), below 1180px the company menu is too (423px), and below lg so
          are Filters and Ask MarCom (276px). Each step is where the page name
          would otherwise start to lose letters. Before this the full set was
          rendered at every width from md up, and at 1024px the bell and the
          avatar menu sat past the end of the bar, out of reach. */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Which of the user's companies the demo shows. Below 1180px it is its icon. */}
        <CompanyMenu className="max-[1179px]:[&>span]:hidden" />

        {/* Below 1400px the search trigger collapses to its icon */}
        <div className="max-[1399px]:[&_button]:w-8 max-[1399px]:[&_button]:justify-center max-[1399px]:[&_button]:px-0 max-[1399px]:[&_button>span]:hidden max-[1399px]:[&_kbd]:hidden">
          <GlobalSearch />
        </div>

        {/* Full scope row only where it actually fits. With it the controls
            need 1308px, which leaves the title its 246px from about 1900px up.
            It was gated at 1480px: measured there, the row pushed the bell and
            the avatar 112px off the end, and at 1800px it still cut the page
            name in half. Below the threshold the Filters popover takes over; it
            exists for exactly this. */}
        <div className="hidden items-center gap-2 min-[1900px]:flex">
          <ScopeSelects />
        </div>

        {/* Scope filters in one popover, wherever the full row does not fit */}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Scope filters"
              // Below lg the button is its icon. The aria-label still names it.
              className="flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:w-8 max-lg:justify-center max-lg:px-0 min-[1900px]:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="max-lg:hidden">Filters</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-64 space-y-3 p-3 min-[1900px]:hidden"
            onInteractOutside={(e) => {
              // Select dropdowns portal outside the popover; keep it open while using them
              if (
                e.target instanceof Element &&
                e.target.closest("[data-radix-popper-content-wrapper]")
              ) {
                e.preventDefault();
              }
            }}
          >
            <ScopeSelects stacked />
          </PopoverContent>
        </Popover>

        {/* MarCom Copilot (agent A8) — answers from this workspace's records */}
        <div className="max-lg:[&>button]:w-8 max-lg:[&>button]:justify-center max-lg:[&>button]:px-0 max-lg:[&>button>span]:hidden">
          <CopilotPanel />
        </div>

        <NotificationPopover />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-full border bg-background py-1 pl-1 pr-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-[1399px]:gap-1 max-[1399px]:pr-2"
              aria-label={`Signed in as ${currentUser.name}`}
            >
              <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground">
                {currentUser.initials}
              </span>
              <span className="max-w-[140px] truncate text-xs font-medium max-[1399px]:hidden">
                {currentUser.name}
              </span>
              <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="text-sm font-medium">{currentUser.name}</div>
              <div className="text-xs text-muted-foreground">
                {currentUser.title}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {/* ACCESS-007: open to every role. */}
            <DropdownMenuItem asChild>
              <Link to="/my-access">
                <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
                My access
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/login">
                <UserRound className="mr-2 h-4 w-4" aria-hidden="true" />
                Switch identity
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {/* R17: a sign-out that ends the sign-in on this device, not only a switch. */}
            <DropdownMenuItem
              onSelect={() => {
                signOut();
                navigate("/login", { replace: true });
              }}
            >
              <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
