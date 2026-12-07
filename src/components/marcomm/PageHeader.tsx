import { Suspense, lazy, useState, type ReactNode } from "react";
import { homeRouteOf, useOptionalRole } from "@/lib/rbac";
import { homeSpecOf } from "@/lib/homes";
import { useLocation } from "react-router-dom";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { IS_MENU_VISIBLE } from "@/lib/appChrome";
import { duplicatesNavLabel } from "@/lib/navLabels";

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Right-aligned actions slot. */
  actions?: ReactNode;
  className?: string;
  /**
   * XC-008. Show the role home under the header when this is the role's landing page.
   * A page that wraps its header in a banner passes false and places `RoleHomeSlot` itself.
   */
  home?: boolean;
}

const INFO_KEY = "marcomm-page-info";

function readInfoOpen(): boolean {
  try {
    return window.localStorage.getItem(INFO_KEY) === "open";
  } catch {
    return false;
  }
}

export function PageHeader({ title, description, actions, className, home = true }: PageHeaderProps) {
  const { pathname } = useLocation();
  /* Page information: the role notes, the scope and simulated-data chips and
     the outside-tools strip a page writes under its header. On the platform's
     other modules a page opens straight onto its numbers and keeps this behind
     an information icon, so here it folds away, closed until asked for and
     then left as the person set it. The blocks themselves stay where each page
     wrote them, marked `data-page-info`; the rule in index.css hides the
     marked blocks that follow a closed header and shows the toggle only on a
     page that has any. */
  const [infoOpen, setInfoOpen] = useState(readInfoOpen);
  const toggleInfo = () => {
    setInfoOpen((was) => {
      try {
        window.localStorage.setItem(INFO_KEY, was ? "closed" : "open");
      } catch {
        /* Storage can be blocked; the toggle still works for this visit. */
      }
      return !was;
    });
  };

  /* With the sidebar on screen the active item already names the page, in a
     highlighted row carrying aria-current — so printing the same words again
     directly beneath it is noise.

     Two conditions have to hold before dropping it, and both are about the
     title still being the page's only name somewhere:
      - IS_MENU_VISIBLE: with the chrome off (a host platform frames this
        module) there is no menu at all, so the title always renders.
      - the `md:` prefix below: the sidebar is `max-md:hidden`, so on a narrow
        viewport the menu is a drawer the user has to open. Nothing on screen
        names the page there either, so the title comes back.

     Even when hidden it stays in the accessibility tree rather than being
     removed — it is the page's only top-level heading, and screen reader users
     navigate by heading. */
  const redundant = IS_MENU_VISIBLE && duplicatesNavLabel(pathname, title);

  return (
    <>
    <div
      data-page-header
      data-info={infoOpen ? "open" : "closed"}
      className={cn("flex flex-wrap items-start justify-between gap-3", className)}
    >
      <div className="min-w-0">
        <h1 className={cn("text-xl font-medium", redundant && "md:sr-only")}>{title}</h1>
        {description && (
          <p
            className={cn(
              "mt-0.5 text-sm text-muted-foreground",
              // Where the title is hidden the description becomes the page's
              // opening line, so it loses the offset that tucked it under one.
              redundant && "md:mt-0",
            )}
          >
            {description}
          </p>
        )}
      </div>
      {/* Capped at the header's width and allowed to wrap. Without both, a long
          action row (search, three filters, export, a primary button) ran past
          the edge and the primary button, last in the row, was the one cut off:
          at 375px, and in a narrow host frame. */}
      {/* ml-auto keeps the buttons at the right edge when a long description
          pushes them onto a line of their own. */}
      <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          data-page-info-toggle
          onClick={toggleInfo}
          aria-expanded={infoOpen}
          title={infoOpen ? "Hide the notes and data sources for this page" : "Show the notes and data sources for this page"}
          className={cn(
            "hidden h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            infoOpen ? "border-info/30 bg-info/5 text-info" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          About this page
        </button>
        {actions}
      </div>
    </div>
    {home && <RoleHomeSlot />}
    </>
  );
}

/**
 * XC-008. On the page the signed-in role lands on, its home (Waiting on me and its driver
 * tiles, src/lib/homes.ts) sits right under the header, above the page's own tiles. Loaded
 * on demand: only a role with a home, on its landing page, reads the modules it gathers.
 */
const RoleHome = lazy(() => import("@/components/home/RoleHome").then((m) => ({ default: m.RoleHome })));

export function RoleHomeSlot() {
  const { pathname } = useLocation();
  /* A header drawn outside the signed-in shell (a preview, a test) has no role and no home. */
  const role = useOptionalRole()?.role;
  const spec = role ? homeSpecOf(role) : undefined;
  if (!role || !spec || pathname !== homeRouteOf(role)) return null;
  return (
    <Suspense fallback={null}>
      <RoleHome spec={spec} />
    </Suspense>
  );
}
