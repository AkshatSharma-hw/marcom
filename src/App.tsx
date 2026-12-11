import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { RoleProvider, homeRouteOf, useRole } from "@/lib/rbac";
import { ScopeProvider } from "@/lib/ScopeProvider";
import { DataProvider } from "@/store/DataProvider";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageSkeleton } from "@/components/marcomm/PageSkeleton";
import { RequireRole } from "@/components/marcomm/RequireRole";
import { GovernanceRoute } from "@/components/governance/GovernanceRoute";
import { AccountRoute } from "@/components/accounts/AccountRoute";
import { RequireIdentity } from "@/components/marcomm/RequireIdentity";
import { hasSavedIdentity } from "@/lib/rbac";

const CommandCenter = lazy(() => import("@/pages/CommandCenter"));
const IdeationHub = lazy(() => import("@/pages/IdeationHub"));
const IdeaDetail = lazy(() => import("@/pages/IdeaDetail"));
const CampaignList = lazy(() => import("@/pages/CampaignList"));
const CampaignDetail = lazy(() => import("@/pages/CampaignDetail"));
const ContentList = lazy(() => import("@/pages/ContentList"));
const ContentDetail = lazy(() => import("@/pages/ContentDetail"));
const CalendarPage = lazy(() => import("@/pages/CalendarPage"));
const EventsPage = lazy(() => import("@/pages/EventsPage"));
const EventDetail = lazy(() => import("@/pages/EventDetail"));
const ApprovalsInbox = lazy(() => import("@/pages/ApprovalsInbox"));
const ApprovalDetail = lazy(() => import("@/pages/ApprovalDetail"));
const AssetLibrary = lazy(() => import("@/pages/AssetLibrary"));
const AssetDetail = lazy(() => import("@/pages/AssetDetail"));
const LoginPicker = lazy(() => import("@/pages/LoginPicker"));

/** First-time visitors pick a seeded identity; returning visitors skip ahead. */
function FirstRunGate() {
  /* LOGIN-003: unreadable storage is no identity, so it goes to the picker too. */
  /* XC-008: a returning visitor lands on their role's home, as a fresh sign-in does. */
  const { role } = useRole();
  return <Navigate to={hasSavedIdentity() ? homeRouteOf(role) : "/login"} replace />;
}
const PerformancePage = lazy(() => import("@/pages/PerformancePage"));
const BoardPackPage = lazy(() => import("@/pages/BoardPackPage"));
const BudgetPage = lazy(() => import("@/pages/BudgetPage"));
const AudiencesPage = lazy(() => import("@/pages/AudiencesPage"));
const AudienceDetail = lazy(() => import("@/pages/AudienceDetail"));
const MarketIntelligencePage = lazy(() => import("@/pages/MarketIntelligencePage"));
const AgenciesPage = lazy(() => import("@/pages/AgenciesPage"));
const AgencyDetail = lazy(() => import("@/pages/AgencyDetail"));
const JourneysChannels = lazy(() => import("@/pages/JourneysChannels"));
const JourneyDetail = lazy(() => import("@/pages/JourneyDetail"));
const CommunicationsPage = lazy(() => import("@/pages/CommunicationsPage"));
const CommunicationDetail = lazy(() => import("@/pages/CommunicationDetail"));
const InternalCommsPage = lazy(() => import("@/pages/InternalCommsPage"));
const RulebookPage = lazy(() => import("@/pages/RulebookPage"));
const GovernancePage = lazy(() => import("@/pages/GovernancePage"));
const PRMediaPage = lazy(() => import("@/pages/PRMediaPage"));
const MediaContactDetail = lazy(() => import("@/pages/MediaContactDetail"));
const GraphExplorer = lazy(() => import("@/pages/GraphExplorer"));
const LifecyclePage = lazy(() => import("@/pages/LifecyclePage"));
const AgentsPage = lazy(() => import("@/pages/AgentsPage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const StrategyPage = lazy(() => import("@/pages/StrategyPage"));
const PlanningPage = lazy(() => import("@/pages/PlanningPage"));
const ResearchPage = lazy(() => import("@/pages/ResearchPage"));
const AccountsPage = lazy(() => import("@/pages/AccountsPage"));
const ListeningPage = lazy(() => import("@/pages/ListeningPage"));
const ScorecardPage = lazy(() => import("@/pages/ScorecardPage"));
const ExperimentsPage = lazy(() => import("@/pages/ExperimentsPage"));
const ProgramsPage = lazy(() => import("@/pages/ProgramsPage"));
const LearningPage = lazy(() => import("@/pages/LearningPage"));
const CustomersPage = lazy(() => import("@/pages/CustomersPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));
const IntegrationsPage = lazy(() => import("@/pages/IntegrationsPage"));
const AutomationPage = lazy(() => import("@/pages/AutomationPage"));
const StpPage = lazy(() => import("@/pages/StpPage"));
const PersonasPage = lazy(() => import("@/pages/PersonasPage"));
const ArchitecturePage = lazy(() => import("@/pages/ArchitecturePage"));
const GuardrailsPage = lazy(() => import("@/pages/GuardrailsPage"));
const ChannelsPage = lazy(() => import("@/pages/ChannelsPage"));
const OrchestrationPage = lazy(() => import("@/pages/OrchestrationPage"));
const ConnectorsPage = lazy(() => import("@/pages/ConnectorsPage"));
const CreativePage = lazy(() => import("@/pages/CreativePage"));
const DxpPage = lazy(() => import("@/pages/DxpPage"));
const DamPage = lazy(() => import("@/pages/DamPage"));
const LocalizationPage = lazy(() => import("@/pages/LocalizationPage"));
const ExecutionPage = lazy(() => import("@/pages/ExecutionPage"));
const AdtechPage = lazy(() => import("@/pages/AdtechPage"));
const SocialPage = lazy(() => import("@/pages/SocialPage"));
const CommercePage = lazy(() => import("@/pages/CommercePage"));
const AttributionPage = lazy(() => import("@/pages/AttributionPage"));
const PersonalizationPage = lazy(() => import("@/pages/PersonalizationPage"));
const AiContextPage = lazy(() => import("@/pages/AiContextPage"));
const ApprovalGovernancePage = lazy(() => import("@/pages/ApprovalGovernancePage"));
const AccessPage = lazy(() => import("@/pages/AccessPage"));
const MyAccessPage = lazy(() => import("@/pages/MyAccessPage"));
const PeoplePage = lazy(() => import("@/pages/PeoplePage"));
const FinancePage = lazy(() => import("@/pages/FinancePage"));
const CompanyDataPage = lazy(() => import("@/pages/CompanyDataPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter basename="/marcomm/">
                <Suspense fallback={<PageSkeleton />}>
                  <Routes>
                    {/* First-run: visitors who never chose an identity see the
                        login picker; returning visitors go straight in. */}
                    <Route path="/" element={<FirstRunGate />} />
                    <Route path="/login" element={<LoginPicker />} />
                    <Route element={<RequireIdentity><AppLayout /></RequireIdentity>}>
                      <Route path="/dashboard" element={<CommandCenter />} />
                      <Route path="/lifecycle" element={<LifecyclePage />} />
                      <Route path="/agents" element={<AgentsPage />} />
                      <Route path="/strategy" element={<RequireRole navKey="strategy"><StrategyPage /></RequireRole>} />
                      <Route path="/planning" element={<RequireRole navKey="planning"><PlanningPage /></RequireRole>} />
                      <Route path="/research" element={<RequireRole navKey="research"><ResearchPage /></RequireRole>} />
                      <Route path="/accounts" element={<RequireRole navKey="accounts"><AccountsPage /></RequireRole>} />
                      <Route path="/accounts/:id" element={<AccountRoute><AccountsPage /></AccountRoute>} />
                      <Route path="/listening" element={<RequireRole navKey="listening"><ListeningPage /></RequireRole>} />
                      <Route path="/scorecard" element={<ScorecardPage />} />
                      <Route path="/experiments" element={<RequireRole navKey="experiments"><ExperimentsPage /></RequireRole>} />
                      <Route path="/programs" element={<RequireRole navKey="programs"><ProgramsPage /></RequireRole>} />
                      <Route path="/learning" element={<LearningPage />} />
                      <Route path="/customers" element={<RequireRole navKey="customers"><CustomersPage /></RequireRole>} />
                      <Route path="/customers/:id" element={<RequireRole navKey="customers"><CustomersPage /></RequireRole>} />
                      <Route path="/privacy" element={<RequireRole navKey="privacy"><PrivacyPage /></RequireRole>} />
                      <Route path="/integrations" element={<RequireRole navKey="integrations"><IntegrationsPage /></RequireRole>} />
                      <Route path="/automation" element={<RequireRole navKey="automation"><AutomationPage /></RequireRole>} />
                      <Route path="/stp" element={<RequireRole navKey="stp"><StpPage /></RequireRole>} />
                      <Route path="/personas" element={<RequireRole navKey="personas"><PersonasPage /></RequireRole>} />
                      <Route path="/architecture" element={<RequireRole navKey="architecture"><ArchitecturePage /></RequireRole>} />
                      <Route path="/guardrails" element={<RequireRole navKey="guardrails"><GuardrailsPage /></RequireRole>} />
                      <Route path="/channels" element={<RequireRole navKey="channels"><ChannelsPage /></RequireRole>} />
                      <Route path="/orchestration" element={<RequireRole navKey="orchestration"><OrchestrationPage /></RequireRole>} />
                      <Route path="/connectors" element={<RequireRole navKey="connectors"><ConnectorsPage /></RequireRole>} />
                      <Route path="/creative" element={<RequireRole navKey="creative"><CreativePage /></RequireRole>} />
                      <Route path="/dxp" element={<RequireRole navKey="dxp"><DxpPage /></RequireRole>} />
                      <Route path="/dam" element={<RequireRole navKey="dam"><DamPage /></RequireRole>} />
                      <Route path="/localization" element={<RequireRole navKey="localization"><LocalizationPage /></RequireRole>} />
                      <Route path="/execution" element={<ExecutionPage />} />
                      <Route path="/adtech" element={<RequireRole navKey="adtech"><AdtechPage /></RequireRole>} />
                      <Route path="/social" element={<RequireRole navKey="social"><SocialPage /></RequireRole>} />
                      <Route path="/commerce" element={<RequireRole navKey="commerce"><CommercePage /></RequireRole>} />
                      <Route path="/attribution" element={<RequireRole navKey="attribution"><AttributionPage /></RequireRole>} />
                      <Route path="/personalization" element={<RequireRole navKey="personalization"><PersonalizationPage /></RequireRole>} />
                      <Route path="/ai-context" element={<RequireRole navKey="aicontext"><AiContextPage /></RequireRole>} />
                      <Route path="/approval-governance" element={<RequireRole navKey="approvalgov"><ApprovalGovernancePage /></RequireRole>} />
                      <Route path="/access" element={<RequireRole navKey="access"><AccessPage /></RequireRole>} />
                      {/* ACCESS-007: every role sees its own grants, requests and review line. */}
                      <Route path="/my-access" element={<MyAccessPage />} />
                      <Route path="/people" element={<RequireRole navKey="people"><PeoplePage /></RequireRole>} />
                      <Route path="/finance" element={<RequireRole navKey="finance"><FinancePage /></RequireRole>} />
                      <Route path="/company-data" element={<RequireRole navKey="companydata"><CompanyDataPage /></RequireRole>} />
                      <Route path="/ideas" element={<IdeationHub />} />
                      <Route path="/ideas/:id" element={<IdeaDetail />} />
                      <Route path="/campaigns" element={<CampaignList />} />
                      <Route path="/campaigns/:id" element={<CampaignDetail />} />
                      <Route path="/communications" element={<CommunicationsPage />} />
                      <Route path="/communications/:id" element={<CommunicationDetail />} />
                      <Route path="/internal" element={<RequireRole navKey="internal"><InternalCommsPage /></RequireRole>} />
                      <Route path="/content" element={<ContentList />} />
                      <Route path="/content/:id" element={<ContentDetail />} />
                      <Route path="/calendar" element={<CalendarPage />} />
                      <Route path="/events" element={<EventsPage />} />
                      <Route path="/events/:id" element={<EventDetail />} />
                      <Route path="/approvals" element={<ApprovalsInbox />} />
                      <Route path="/approvals/:id" element={<ApprovalDetail />} />
                      <Route path="/assets" element={<AssetLibrary />} />
                      <Route path="/assets/:id" element={<AssetDetail />} />
                      <Route path="/journeys" element={<RequireRole navKey="journeys"><JourneysChannels /></RequireRole>} />
                      <Route path="/journeys/:id" element={<RequireRole navKey="journeys"><JourneyDetail /></RequireRole>} />
                      <Route path="/performance" element={<RequireRole navKey="performance"><PerformancePage /></RequireRole>} />
                      <Route path="/reports" element={<RequireRole navKey="reports"><BoardPackPage /></RequireRole>} />
                      <Route path="/budget" element={<RequireRole navKey="budget"><BudgetPage /></RequireRole>} />
                      <Route path="/audiences" element={<RequireRole navKey="audiences"><AudiencesPage /></RequireRole>} />
                      <Route path="/audiences/:id" element={<RequireRole navKey="audiences"><AudienceDetail /></RequireRole>} />
                      <Route path="/market" element={<RequireRole navKey="market"><MarketIntelligencePage /></RequireRole>} />
                      <Route path="/pr" element={<RequireRole navKey="pr"><PRMediaPage /></RequireRole>} />
                      <Route path="/pr/contacts/:id" element={<RequireRole navKey="pr"><MediaContactDetail /></RequireRole>} />
                      <Route path="/agencies" element={<RequireRole navKey="agencies"><AgenciesPage /></RequireRole>} />
                      <Route path="/agencies/:id" element={<RequireRole navKey="agencies"><AgencyDetail /></RequireRole>} />
                      <Route path="/rulebook" element={<RequireRole navKey="rulebook"><RulebookPage /></RequireRole>} />
                      <Route path="/governance" element={<GovernanceRoute><GovernancePage /></GovernanceRoute>} />
                      <Route path="/admin" element={<RequireRole navKey="admin"><AdminPage /></RequireRole>} />
                      <Route path="/graph" element={<RequireRole navKey="graph"><GraphExplorer /></RequireRole>} />
                      <Route path="*" element={<NotFound />} />
                    </Route>
                  </Routes>
                </Suspense>
              </BrowserRouter>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </QueryClientProvider>
  );
}
