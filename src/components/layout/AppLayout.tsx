import { Navigate, Outlet, useLocation } from "react-router-dom";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { lazy, Suspense, useState, useEffect } from "react";
import { Menu } from "lucide-react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { Topbar } from "@/components/layout/Topbar";
import { AccessRemoved } from "@/components/access/AccessRemoved";
import { AgencyAccessEnded } from "@/components/access/AgencyAccessEnded";
import { useAgencyAccessEnded } from "@/components/access/useAgencyAccessEnded";
import { ScopeGate } from "@/components/access/ScopeGate";
import { ViewAsBar } from "@/components/access/ViewAs";
import { StoreIntegrityBar } from "@/components/access/StoreIntegrityBar";
import { EmbeddedScopeBar } from "@/components/layout/EmbeddedScopeBar";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { RequireRole } from "@/components/marcomm/RequireRole";
import { HelpRail } from "@/components/playbook/HelpRail";
import { SynopsisPanel } from "@/components/playbook/SynopsisPanel";
import { OperationsPlaybook } from "@/components/playbook/OperationsPlaybook";
import { getHelpForPath } from "@/data/page-help";
import { IS_MENU_VISIBLE } from "@/lib/appChrome";
import { useAccessView } from "@/data/useLiveDB";
import { canSeeNav, homeRouteOf, navKeyOfPath, useRole } from "@/lib/rbac";
import { canOpenContentItem, contentIdOfPath, isPressStatement } from "@/lib/pressAccess";
import { getSeedDB } from "@/data/seed";
import type { Content } from "@/data/types";
import { useCollection } from "@/store/DataStore";

/* Background rules that must run on any page. Lazy, so they stay out of first paint. */
const ShellWatchers = lazy(() => import("@/components/marcomm/ShellWatchers"));

/**
 * The route guard, once for every page. Not every route carries its own `RequireRole`,
 * and the structure's roles are default deny, so a typed URL meets the same rule the
 * menu uses. The command center is the shell's front door rather than a module, so a
 * role that cannot open it goes to its own home instead of a refusal.
 */
export function GuardedPage() {
  const { pathname } = useLocation();
  const { role } = useRole();
  const navKey = navKeyOfPath(pathname);
  /* CONT-006: a press statement opens for the PR roles and not for the commercial ones. */
  const contents = useCollection<Content>("contents", getSeedDB().contents).records;
  const contentId = contentIdOfPath(pathname);
  const contentType = contentId ? contents.find((c) => c.id === contentId)?.contentType : undefined;
  if (navKey === "dashboard" && !canSeeNav(role, navKey)) return <Navigate to={homeRouteOf(role)} replace />;
  if (navKey && isPressStatement(contentType)) {
    return <RequireRole navKey={navKey} rule={(r) => canOpenContentItem(r, contentType)}><Outlet /></RequireRole>;
  }
  return navKey ? <RequireRole navKey={navKey}><Outlet /></RequireRole> : <Outlet />;
}

export function AppLayout() {
  const { pathname } = useLocation();
  const help = getHelpForPath(pathname);
  const [synopsisOpen, setSynopsisOpen] = useState(false);
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isMobile = useIsMobile();
  const { removed } = useAccessView();
  /* Report R18: an agency whose access ended (Inactive, no contract) opens no page. */
  const agencyEnded = useAgencyAccessEnded();

  // Auto-close panels when route changes to a page without help registered
  useEffect(() => {
    if (!help) {
      setSynopsisOpen(false);
      setPlaybookOpen(false);
    }
  }, [help, pathname]);

  // Close the mobile nav sheet on navigation or when resizing up to desktop
  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobile) setMobileNavOpen(false);
  }, [isMobile]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <Suspense fallback={null}>
        <ShellWatchers />
      </Suspense>
      {/* Chrome is omitted entirely when a host platform frames this module —
          see src/lib/appChrome.ts. Not hidden with CSS: the sidebar reads the
          role and the topbar the scope, and mounting them invisibly would keep
          that work (and their keyboard focus stops) in a page that has no
          navigation. */}
      {IS_MENU_VISIBLE && (
        <>
          <AppSidebar />

          {/* Mobile navigation drawer (below md) */}
          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetContent side="left" className="w-72 p-0 md:hidden" aria-describedby={undefined}>
              <SheetTitle className="sr-only">Navigation menu</SheetTitle>
              <AppSidebar variant="sheet" onNavigate={() => setMobileNavOpen(false)} />
            </SheetContent>
          </Sheet>
        </>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {IS_MENU_VISIBLE && (
          <Topbar>
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
          </Topbar>
        )}
        {/* Framed by a host, the top bar is gone but the scope filters are
            still MarCom's to offer: nothing in the host replaces them. */}
        {!IS_MENU_VISIBLE && <EmbeddedScopeBar />}
        {/* XC-013: the one demo-data line, in place of the wording the pages used to carry. */}
        <DemoBanner />
        <ViewAsBar />
        <StoreIntegrityBar />
        <ScopeGate />
        <div className="flex-1 overflow-y-auto max-md:[&>*]:!p-4">
          {/* Route-level error isolation: a crash on one page never takes down
              the shell; keying by pathname lets navigation recover it. */}
          <ErrorBoundary key={pathname}>
            {removed ? <AccessRemoved /> : agencyEnded && pathname !== "/my-access" ? <AgencyAccessEnded reason={agencyEnded} /> : <GuardedPage />}
          </ErrorBoundary>
        </div>
      </main>

      {IS_MENU_VISIBLE && help && synopsisOpen && (
        <SynopsisPanel
          open={synopsisOpen}
          onClose={() => setSynopsisOpen(false)}
          sections={help.synopsis}
        />
      )}

      {IS_MENU_VISIBLE && help && (
        <HelpRail
          synopsisOpen={synopsisOpen}
          onToggleSynopsis={() => setSynopsisOpen(o => !o)}
          onOpenPlaybook={() => setPlaybookOpen(true)}
        />
      )}

      {IS_MENU_VISIBLE && help && (
        <OperationsPlaybook
          open={playbookOpen}
          onClose={() => setPlaybookOpen(false)}
          title={help.playbookTitle}
          subtitle={help.playbookSubtitle}
          phases={help.playbook}
        />
      )}
    </div>
  );
}
