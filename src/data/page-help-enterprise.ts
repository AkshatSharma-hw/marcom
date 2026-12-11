/**
 * Help rail content for the modules added from the Functional Requirements
 * spec. Same data shape as src/data/page-help.ts, kept apart so a new module's
 * help does not have to be threaded through a 3,400-line file.
 *
 * Each entry names what is simulated: a statement about a connector that does
 * not exist would read as a claim about the product.
 */

import {
  Beaker,
  Blocks,
  BrainCircuit,
  Cable,
  ClipboardList,
  Contact,
  Crosshair,
  Database,
  Ear,
  Fingerprint,
  FlaskConical,
  FolderCog,
  Gauge,
  GraduationCap,
  KeyRound,
  Landmark,
  Languages,
  ListChecks,
  ListTodo,
  MonitorPlay,
  Network,
  Palette,
  PieChart,
  Plug,
  Radar,
  Scale,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Sigma,
  Sparkles,
  Stamp,
  Target,
  UserRoundSearch,
  UsersRound,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { PageHelp } from "./page-help";

interface HelpInput {
  path: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  tone: string;
  summary: string;
  simulated: string;
  steps: { title: string; description: string; checklist: string[] }[];
}

function helpEntry(input: HelpInput): PageHelp {
  return {
    path: input.path,
    playbookTitle: input.title,
    playbookSubtitle: input.subtitle,
    synopsis: [
      {
        id: "what",
        title: "What this page is for",
        icon: input.icon,
        tone: input.tone,
        items: [{ label: "Purpose", value: input.summary }],
      },
      {
        id: "simulated",
        title: "What is simulated",
        icon: ShieldCheck,
        tone: "bg-slate-100 text-slate-700",
        items: [{ label: "Demo boundary", value: input.simulated }],
      },
    ],
    playbook: [
      {
        id: "use",
        navLabel: "Use this page",
        navIcon: ListChecks,
        phaseLabel: "Phase 1: Use",
        phaseTitle: `Working in ${input.title.toLowerCase()}`,
        phaseDescription: input.summary,
        cards: input.steps.map((step) => ({ icon: input.icon, ...step })),
      },
    ],
  };
}

export const enterpriseHelp: PageHelp[] = [
  helpEntry({
    path: "/strategy",
    title: "Strategy & goals",
    subtitle: "From company targets to owned goals",
    icon: Target,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Company targets cascade through business units, brands, regions and channels, and every parent equals the sum of its children. Goals use metrics from the KPI dictionary, and focus areas show where spend is going.",
    simulated:
      "The planning tool connector is simulated: targets arrive by CSV. Revenue rows from an import update the cascade. Spend reads plan-line actuals from Planning & resources.",
    steps: [
      {
        title: "Read the cascade",
        description: "Expand a business unit to find gaps beyond the threshold the CMO sets.",
        checklist: ["Red gaps reviewed", "Owner confirmed for each node"],
      },
      {
        title: "Run the quarterly review",
        description: "Record keep, change target or retire for each goal, with a reason.",
        checklist: ["Decision recorded", "Owner notified"],
      },
    ],
  }),
  helpEntry({
    path: "/planning",
    title: "Planning & resources",
    subtitle: "Where work is requested, scored, staffed and funded",
    icon: ClipboardList,
    tone: "bg-emerald-100 text-emerald-700",
    summary:
      "Raise a request on the Intake tab, where matching post-launch reviews are suggested. Approved requests enter the annual plan, which locks each quarter; after that an item changes only through an approved change request.",
    simulated:
      "Actuals come from a simulated SAP extract. Drafts are saved in this browser, so they do not reach another device.",
    steps: [
      {
        title: "Raise and score a request",
        description: "Every request links to a live goal and a focus area, and scores against the CMO's weights.",
        checklist: ["Required fields complete", "Lessons reviewed"],
      },
      {
        title: "Check capacity and budget",
        description: "Resolve over-allocation before saving, and watch lines above 90 percent committed.",
        checklist: ["No unexplained over-allocation", "Variance reviewed"],
      },
    ],
  }),
  helpEntry({
    path: "/research",
    title: "Customer research",
    subtitle: "Studies, interviews, win-loss and insight",
    icon: FlaskConical,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Plan studies against a goal and target segments, build and field surveys, code interview transcripts, and record why deals were won or lost. Findings collect in a tagged repository and share as read-only readouts.",
    simulated:
      "Qualtrics, SurveyMonkey and Salesforce are simulated, so a sync only writes a local record. Evidence is masked for roles with no access to the source study.",
    steps: [
      {
        title: "Set up a study",
        description: "A study cannot start until it has a linked goal and at least one segment.",
        checklist: ["Goal linked", "Segment chosen", "Field dates set"],
      },
      {
        title: "Share a readout",
        description: "Build a readout from selected insights and check what each role will see.",
        checklist: ["Implication written for each insight", "Masking checked"],
      },
    ],
  }),
  helpEntry({
    path: "/accounts",
    title: "Accounts & ABM",
    subtitle: "Target accounts, buying committees and plays",
    icon: Landmark,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Scores target organisations on fit and intent, and shows each account's buying committee, plan, plays, engagement and pipeline. It covers B2B and mixed brands; B2C brands use audience tiers for high-value individuals.",
    simulated:
      "Salesforce pipeline and audience sync are simulated, so create-opportunity and sync cycles write local records. Fit and intent scores are seeded values.",
    steps: [
      {
        title: "Work the committee",
        description: "Fill empty buying roles, then assign plays from the library.",
        checklist: ["Missing roles filled", "Play owner confirmed"],
      },
      {
        title: "Act on rising intent",
        description: "An account with rising intent and no open pipeline shows a suggestion card.",
        checklist: ["Suggestion reviewed", "Opportunity or play started"],
      },
    ],
  }),
  helpEntry({
    path: "/listening",
    title: "Social listening",
    subtitle: "Brand, competitor and category conversation",
    icon: Ear,
    tone: "bg-rose-100 text-rose-700",
    summary:
      "Named query sets track volume, sentiment and topics. Alert rules flag spikes, a weekly summary publishes to market intelligence, and crisis-flagged posts route to corporate communications with a response timer.",
    simulated:
      "Posts are generated seed data. Slack and Teams alerts are simulated: a test alert writes a delivery log entry and sends nothing.",
    steps: [
      {
        title: "Check the conversation",
        description: "Click a point on the dashboard to read the posts behind it.",
        checklist: ["Spikes explained", "Topics reviewed"],
      },
      {
        title: "Handle an escalation",
        description: "Respond before the timer turns red; a missed target notifies the escalation owner.",
        checklist: ["Owner assigned", "Response logged"],
      },
    ],
  }),
  helpEntry({
    path: "/experiments",
    title: "Experiments",
    subtitle: "Holdouts, geo tests and A/B tests",
    icon: Beaker,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Design tests sized to a calculated minimum sample, and launch them once the design, finance and any cross-brand approvals are in. While a test runs the effect estimate stays hidden until the end date or an approved early stop. Finished tests show lift, interval, p-value and a plain-language result.",
    simulated:
      "Exposure and conversions are seeded, so a newly launched test stays at zero. Lift by segment is simulated.",
    steps: [
      {
        title: "Design a test",
        description: "Going below the calculated sample needs an override reason.",
        checklist: ["Hypothesis written", "Primary measure chosen", "Approvals in"],
      },
      {
        title: "Close the loop",
        description: "A completed test with no decision stays on the review agenda until Program review records one.",
        checklist: ["Result read", "Decision linked"],
      },
    ],
  }),
  helpEntry({
    path: "/programs",
    title: "Program review",
    subtitle: "Scale, fix or stop, with the evidence",
    icon: Scale,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Each program holds its success criteria, review date, owner and budget, and the agenda shows what the next review must settle. The CMO records a scale, fix or stop decision from the review pack, and a decision stays open until its outcome is recorded.",
    simulated:
      "Earlier trend readings are seeded. Budget freed by a stop goes into a central pool, and allocations above the limit or between brands wait for Executive approval, standing in for the CFO.",
    steps: [
      {
        title: "Run the review",
        description: "Work the agenda, open the review pack and record a decision with its evidence.",
        checklist: ["Source dates checked", "Reason recorded", "Test window set for a fix"],
      },
      {
        title: "Move the money",
        description: "Allocate released budget to scaling programs or the test reserve.",
        checklist: ["Limit checked", "Approval obtained"],
      },
    ],
  }),
  helpEntry({
    path: "/learning",
    title: "Learning base",
    subtitle: "Reviews, stop records and playbooks",
    icon: GraduationCap,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Holds post-launch reviews, stop records and playbooks. A submitted review needs at least one lesson and one tag, and is suggested straight away on intake requests and in campaign setup. A Stop decision needs a stop record before its program can close.",
    simulated:
      "Search runs over seeded and locally saved reviews. A playbook more than 12 months old prompts a review.",
    steps: [
      {
        title: "Write a review",
        description: "Record what worked, what slipped and what to change, with tags people can find.",
        checklist: ["At least one lesson", "At least one tag"],
      },
      {
        title: "Keep playbooks current",
        description: "Editing a playbook adds a version and clears the review prompt.",
        checklist: ["Sources checked", "Owner confirmed"],
      },
    ],
  }),
  helpEntry({
    path: "/scorecard",
    title: "Scorecard",
    subtitle: "One governed view of performance",
    icon: Gauge,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Switch rows between stages, channels and brands, and click any cell to see the records behind it. Every number carries a unit, a period, a last refresh time and a confidence label of Tested, Modelled or Judgement. A tile can be published once it has a title, a KPI from the dictionary, a unit, a figure and a confidence label.",
    simulated:
      "Figures are seeded and no feed is live, so a retry only writes a simulated log entry. A number reads Tested only when a completed, significant test stands behind it.",
    steps: [
      {
        title: "Read the scorecard",
        description: "A cell with no target stays neutral, and a missed refresh shows a stale warning.",
        checklist: ["Confidence labels read", "Stale tiles noted"],
      },
      {
        title: "Govern a KPI",
        description: "Editing a definition creates a new version; brand comparisons use one version.",
        checklist: ["Owner confirmed", "Unit set"],
      },
    ],
  }),
  helpEntry({
    path: "/customers",
    title: "Customer data",
    subtitle: "One identity across brands",
    icon: Contact,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Unified profiles join people across brands, so a contact of a B2B account who also buys a consumer product is one person with two relationships. Identity rules, audiences, activation and data quality all sit here.",
    simulated:
      "Profiles and sources are seeded, and identities are fictional. Activation writes local records. Rows without consent are never sent, and email and phone are masked for roles without personal data access.",
    steps: [
      {
        title: "Check identity",
        description: "Preview merges before activating a rule. A merge can be reversed for 30 days.",
        checklist: ["Match preview reviewed", "Unmerge log checked"],
      },
      {
        title: "Build and activate an audience",
        description: "An audience below the minimum size cannot be activated.",
        checklist: ["Count checked", "Destinations chosen", "Consent removals reviewed"],
      },
    ],
  }),
  helpEntry({
    path: "/privacy",
    title: "Privacy & consent",
    subtitle: "What each person agreed to",
    icon: Fingerprint,
    tone: "bg-rose-100 text-rose-700",
    summary:
      "Shows what each person agreed to, per brand, channel and market, and how the same consent rule gates every send, sync and ad upload. Track data subject requests against their deadlines, run retention, and print the annual audit report, which is built only from records and logs.",
    simulated:
      "Nothing here reaches a live system, so preference changes, the clock and the retention job are simulated and labelled. An erasure removes personal values from the record, and the audit trail never holds them.",
    steps: [
      {
        title: "Test the gate",
        description: "Pick a person, brand, channel and market to see the decision and its reason.",
        checklist: ["Decision read", "Notice coverage checked"],
      },
      {
        title: "Work a request",
        description: "Amber means near the deadline and red means overdue.",
        checklist: ["Identity checked", "Outcome recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/integrations",
    title: "Integrations",
    subtitle: "Every feed in and out",
    icon: Cable,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Lists every feed in and out of the app, with its owner, schedule and health. Mapping and schedule changes only go live once the connector's system owner approves them, and nobody can approve their own change.",
    simulated:
      "No live connector exists, so runs, retries, replays and deployments are simulated and write local records only.",
    steps: [
      {
        title: "Handle a failure",
        description: "A failed feed shows its last successful sync and a retry. A replay skips rows already loaded.",
        checklist: ["Last error read", "Retry or replay run"],
      },
      {
        title: "Change a mapping",
        description: "A type mismatch blocks saving, and an unapproved change is not deployed.",
        checklist: ["Types match", "Owner approval obtained"],
      },
    ],
  }),
  helpEntry({
    path: "/automation",
    title: "Lifecycle automation",
    subtitle: "Triggers, routing and response times",
    icon: Zap,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Runs the triggers that start a message and the routing that gets each MQL to a sales owner. Every triggered message passes the consent rule first, and each MQL has a response timer that a breach turns red.",
    simulated:
      "Runs, Salesforce responses and elapsed time are simulated here, so nothing is sent. Sales owner maps to Campaign Manager and manager to CMO.",
    steps: [
      {
        title: "Route leads",
        description: "Each rule shows what it would have routed in the last 30 days, and overlapping territories show a warning.",
        checklist: ["Conflicts resolved", "Routing preview checked"],
      },
      {
        title: "Move a lifecycle stage",
        description: "A backward move needs a reason code, and every change is logged.",
        checklist: ["Stage rule met", "Reason recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/market",
    title: "Market intelligence",
    subtitle: "The market picture for each category",
    icon: Radar,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Holds PESTEL and SWOT by segment, a sizing model, competitor profiles and a read-only executive view, shared by the brands in each category. Every figure shows its source, date and confidence, and the source log flags anything stale or unsourced.",
    simulated:
      "Competitor feed changes are simulated. Analysts propose changes and the strategy lead approves them, and approved sizing summaries lock until reopened with a reason.",
    steps: [
      {
        title: "Keep figures honest",
        description: "Work the source log: refresh what is stale and flag what has no source.",
        checklist: ["Stale entries reviewed", "Unsourced figures resolved"],
      },
      {
        title: "Change a figure",
        description: "Propose it with a reason. A rejection leaves the live figure unchanged.",
        checklist: ["Source named", "Reviewer decision recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/stp",
    title: "Segmentation & positioning",
    subtitle: "From scored segments to proven statements",
    icon: Crosshair,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Score segments, define them by rule, choose three to five targets and place positioning statements on a map. A statement needs linked proof before approval.",
    simulated:
      "A segment's size comes from live customer profiles where its rule can be read, and is labelled a seed estimate where it cannot. Concept tests are simulated, because no research panel is connected.",
    steps: [
      {
        title: "Choose targets",
        description: "Adjust the weights to see the live re-rank, then select three to five segments.",
        checklist: ["Weights agreed", "Each target has a persona"],
      },
      {
        title: "Write the statement",
        description: "Fill in target, category, benefit and proof, then link the evidence.",
        checklist: ["Proof linked", "Sentence reads well"],
      },
    ],
  }),
  helpEntry({
    path: "/personas",
    title: "Persona behaviour",
    subtitle: "One persona, measured per brand",
    icon: UserRoundSearch,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Shows each persona once, with its behaviour measured separately on every brand that uses it. Figures are computed from tracked events where they exist, and a drift alert appears when a metric stays beyond its threshold for two weeks in a row.",
    simulated:
      "Event data is seeded. Lead scoring rule sets need a CRM admin's approval before they publish, and publishing does not change today's lead scores.",
    steps: [
      {
        title: "Handle drift",
        description: "Acknowledge an alert or open a review. An acknowledged alert stays quiet until the threshold is crossed again.",
        checklist: ["Change understood", "Decision recorded"],
      },
      {
        title: "Change lead scoring",
        description: "Preview how many leads would cross the MQL threshold before asking for approval.",
        checklist: ["Preview checked", "Approval recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/architecture",
    title: "Brand architecture",
    subtitle: "How the brands relate",
    icon: Network,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Records the model for each portfolio, each brand's role and card, and the naming checks legal has reviewed. Changes happen in the one open version, which the CMO approves, with the CEO as well if a model changed.",
    simulated:
      "Trademark results are typed in, because no database is connected. Approval locks the version and publishes it to the Rulebook, so further changes need a new version.",
    steps: [
      {
        title: "Complete a brand card",
        description: "A brand cannot be approved without a target segment and an owner.",
        checklist: ["Target segment set", "Owner set"],
      },
      {
        title: "Approve a version",
        description: "A model change needs both the CMO and the CEO.",
        checklist: ["Affected cards reviewed", "Sign-offs in"],
      },
    ],
  }),
  helpEntry({
    path: "/guardrails",
    title: "Guardrails & brand health",
    subtitle: "Rules, claims and how the brand is doing",
    icon: ShieldCheck,
    tone: "bg-rose-100 text-rose-700",
    summary:
      "Set the rules and approved claims each brand and product must follow, with corporate rules shared by all. Check an asset before approval: any conflict blocks the fast track and sends it to full review. The CMO's weights combine awareness, consideration and preference into one brand health index.",
    simulated:
      "Tracker results are simulated, and a change shows only when it falls outside the confidence interval.",
    steps: [
      {
        title: "Check an asset",
        description: "Claims, cited rules, usage tags and wording are compared with the rules.",
        checklist: ["Conflicts reviewed", "Route confirmed"],
      },
      {
        title: "Manage a claim",
        description: "New claims wait for legal. An expired claim cannot be selected.",
        checklist: ["Proof linked", "Markets set"],
      },
    ],
  }),
  helpEntry({
    path: "/channels",
    title: "Channel strategy",
    subtitle: "The register and each brand's plan",
    icon: PieChart,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Holds the shared channel register and each brand's channel plan. Place channels in the mix planner by segment and stage; a channel receives budget only once it has a hypothesis, a success criterion with a target and a review date.",
    simulated:
      "Period facts are seeded. Any channel above the reserve limit needs an approver, and the mix compares with an earlier period and the plan.",
    steps: [
      {
        title: "Build the mix",
        description: "A B2C brand is not offered a trade show, and an unclassified channel cannot be used.",
        checklist: ["Hypothesis written", "Review date set"],
      },
      {
        title: "Split the budget",
        description: "Divide each channel into brand, performance and test reserve.",
        checklist: ["Reserve limit checked", "Approval in"],
      },
    ],
  }),
  helpEntry({
    path: "/orchestration",
    title: "Journey orchestration",
    subtitle: "Sequences, caps and holdouts",
    icon: Workflow,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Design journeys with stages, messages, waits and splits. Every send passes the consent rule and the frequency cap, and long B2B journeys pause on an account event until it is recorded.",
    simulated:
      "Runs are simulated over real seeded profiles and no message is sent. A holdout is set before launch and cannot change after.",
    steps: [
      {
        title: "Build a journey",
        description: "Each step needs a channel and an approved asset before the journey can activate.",
        checklist: ["Every step complete", "Daily volume checked"],
      },
      {
        title: "Read the report",
        description: "Step totals add up to the entry total, and holdout lift shows what the journey added.",
        checklist: ["Drop-off reviewed", "Lift read"],
      },
    ],
  }),
  helpEntry({
    path: "/connectors",
    title: "Channel connectors",
    subtitle: "Results from every channel",
    icon: Plug,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Brings retail media, sampling, podcast, affiliate, out-of-home, direct mail and influencer results in. Each channel has a tracking template, and codes and links are unique per channel and campaign.",
    simulated:
      "Feeds and uploads are simulated. Unmatched rows are listed for manual mapping, not dropped.",
    steps: [
      {
        title: "Import results",
        description: "Each row is checked against the template, and rejected rows can be corrected inline.",
        checklist: ["Rejections fixed", "Unmatched rows mapped"],
      },
      {
        title: "Manage codes",
        description: "A code used outside its campaign window is flagged.",
        checklist: ["Flags reviewed", "Usage checked"],
      },
    ],
  }),
  helpEntry({
    path: "/creative",
    title: "Briefs & testing",
    subtitle: "From brief to a proven concept",
    icon: Palette,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Write a brief, compare up to five concepts and test them. A winner shows only when the difference is significant, and a brief cannot close without a decision record.",
    simulated:
      "No research panel is connected, so results return through a labelled control.",
    steps: [
      {
        title: "Write the brief",
        description: "A brief without a proof point cannot move to concept stage.",
        checklist: ["Proof point set", "Mandatory claims valid"],
      },
      {
        title: "Decide",
        description: "Record the chosen concept, the reason and the approver.",
        checklist: ["Result read", "Decision recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/dxp",
    title: "Headless content",
    subtitle: "Author once, deliver anywhere",
    icon: Blocks,
    tone: "bg-emerald-100 text-emerald-700",
    summary:
      "Author content against shared content types, then move each brand's entries through review, approval and scheduling to publishing. Publishing checks required fields and guardrail rules.",
    simulated:
      "Delivery to web and app runs through a simulated API, and a failed delivery keeps the previous version live. SEO warnings and Core Web Vitals are advice and never block a publish.",
    steps: [
      {
        title: "Publish an entry",
        description: "A missing required field or a prohibited phrase blocks publishing.",
        checklist: ["Required fields complete", "Guardrails clear"],
      },
      {
        title: "Change a model",
        description: "A field in use cannot be deleted, so deprecate it instead.",
        checklist: ["Usage checked", "Deprecation chosen"],
      },
    ],
  }),
  helpEntry({
    path: "/dam",
    title: "Asset operations",
    subtitle: "From upload to retirement",
    icon: FolderCog,
    tone: "bg-rose-100 text-rose-700",
    summary:
      "Takes masters from upload to retirement. Files with missing metadata wait in intake, and submitting runs the rule check: a clean asset with no claim goes to its brand's Brand Manager, a claim needs the Creative Lead and the VP of Brand, and any conflict goes to the legal reviewer.",
    simulated:
      "Uploads are simulated, so files are named, not stored. Each change makes a new version, and variants that overflow are held back.",
    steps: [
      {
        title: "Clear intake",
        description: "An asset with no expiry date never reaches a channel.",
        checklist: ["Metadata complete", "Claim valid"],
      },
      {
        title: "Retire an asset",
        description: "If a live campaign uses it, the campaign owner must confirm.",
        checklist: ["Usage reviewed", "Owner confirmed"],
      },
    ],
  }),
  helpEntry({
    path: "/localization",
    title: "Localization",
    subtitle: "Translate, review and track by market",
    icon: Languages,
    tone: "bg-slate-100 text-slate-700",
    summary:
      "Request translations by market, edit side by side with glossary terms highlighted, and review locally. A market shows published only when its locale version is live.",
    simulated:
      "Machine drafts are placeholders, not real translation, and cannot publish without human approval. Delivery to the content and asset systems is simulated.",
    steps: [
      {
        title: "Request a translation",
        description: "A market with no local reviewer cannot be assigned.",
        checklist: ["Glossary chosen", "Reviewer assigned"],
      },
      {
        title: "Review locally",
        description: "Check culture, claims and legal wording. A return needs a comment.",
        checklist: ["Wording checked", "Decision recorded"],
      },
    ],
  }),
  helpEntry({
    path: "/execution",
    title: "Campaign execution",
    subtitle: "Tasks, approvals, health and close-out",
    icon: ListTodo,
    tone: "bg-blue-100 text-blue-700",
    summary:
      "Run a campaign's tasks on a board and a timeline, route assets to approvers by risk, and track health. A task cannot be done before what it depends on, and a campaign cannot close without a post-launch review and a final budget reconciliation.",
    simulated:
      "Task data is seeded from campaign activities. A rejected approval returns the task to its owner with the comment.",
    steps: [
      {
        title: "Run the work",
        description: "Move tasks across the board and watch for blocked dependencies.",
        checklist: ["Dependencies clear", "Owners confirmed"],
      },
      {
        title: "Close a campaign",
        description: "Write the review and reconcile the budget first.",
        checklist: ["Review submitted", "Budget reconciled"],
      },
    ],
  }),
  helpEntry({
    path: "/adtech",
    title: "AdTech & paid media",
    subtitle: "Buy and pace within approved budgets",
    icon: MonitorPlay,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Buy and pace paid media inside the budgets approved in the channel plan. Set up lines, upload audiences through the ads consent gate, keep bids within program rules, and watch daily pacing and returned conversions.",
    simulated:
      "Ad platforms and tracking are simulated, and delivery only moves on when you simulate a day.",
    steps: [
      {
        title: "Upload an audience",
        description: "People without ads consent are removed, and the count is logged.",
        checklist: ["Match rate checked", "Removals reviewed"],
      },
      {
        title: "Watch pacing",
        description: "A line more than 15 percent off pace is highlighted.",
        checklist: ["Off-pace lines reviewed", "Bids within rules"],
      },
    ],
  }),
  helpEntry({
    path: "/social",
    title: "Social publishing",
    subtitle: "Calendar, inbox and community",
    icon: Share2,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Plan posts on a calendar, compose with channel previews, and answer comments and messages from one inbox. Paid and creator posts need a disclosure tag, and a post with prohibited wording cannot be scheduled.",
    simulated:
      "Nothing is posted. Escalations go to the corporate communications queue in Social listening.",
    steps: [
      {
        title: "Schedule a post",
        description: "A post cannot be scheduled in the past or without its disclosure tag.",
        checklist: ["Disclosure set", "Guardrails clear"],
      },
      {
        title: "Work the inbox",
        description: "Assign, reply within the target, and escalate anything sensitive.",
        checklist: ["Owner assigned", "Timer checked"],
      },
    ],
  }),
  helpEntry({
    path: "/personalization",
    title: "Personalization",
    subtitle: "The next best content for each visitor",
    icon: Sparkles,
    tone: "bg-emerald-100 text-emerald-700",
    summary:
      "Decision rules choose the next best content by combining an audience, offers and a priority, and every rule needs a fallback variant before it can be published. Bandit tests move traffic towards better variants while each keeps its minimum share.",
    simulated:
      "Traffic is simulated. Anyone without valid consent gets the fallback, and a variant with prohibited wording cannot be activated.",
    steps: [
      {
        title: "Publish a rule",
        description: "Use the simulation to see what each sample person would receive.",
        checklist: ["Fallback set", "Simulation checked"],
      },
      {
        title: "Read a test",
        description: "A variant below the minimum exposures shows no lift.",
        checklist: ["Exposures sufficient", "Lift read"],
      },
    ],
  }),
  helpEntry({
    path: "/commerce",
    title: "Commerce connectors",
    subtitle: "Sales data and product feeds",
    icon: ShoppingCart,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Brings storefront, marketplace, retailer and partner sales into one place and keeps product feeds current. Compare reported sales with the warehouse, and map cart and checkout events to the tracking plan.",
    simulated:
      "All feeds are simulated, so a retry or a product feed writes local records only.",
    steps: [
      {
        title: "Reconcile sales",
        description: "A difference above the tolerance is flagged for review.",
        checklist: ["Flags reviewed", "Outcome recorded"],
      },
      {
        title: "Keep feeds clean",
        description: "A product with no price is excluded and listed.",
        checklist: ["Exclusions fixed", "Events mapped"],
      },
    ],
  }),
  helpEntry({
    path: "/attribution",
    title: "Attribution & MMM",
    subtitle: "What worked, and how sure we are",
    icon: Sigma,
    tone: "bg-rose-100 text-rose-700",
    summary:
      "Compare five attribution models, see typical journey paths, run a marketing mix model and forecast the next quarter. A channel whose interval crosses zero is labelled not distinguishable from zero.",
    simulated:
      "The model runs on seeded weekly data. Every published number carries a label of tested, modelled or judgement.",
    steps: [
      {
        title: "Run the model",
        description: "A run with missing spend weeks is blocked, with the weeks listed.",
        checklist: ["Inputs complete", "Fit reviewed"],
      },
      {
        title: "Reconcile",
        description: "Differences between the model and attribution above the set level are flagged.",
        checklist: ["Flags reviewed", "Note written"],
      },
    ],
  }),
  helpEntry({
    path: "/people",
    title: "People & capability",
    subtitle: "Skills, gaps, hiring and development",
    icon: UsersRound,
    tone: "bg-emerald-100 text-emerald-700",
    summary:
      "See where each brand's skills fall short of what its stages need, with the open roles raised against those gaps and people's development plans. Functional heads set target levels, the talent lead records current levels, and recruiters move roles from requisition to start date once HR has approved them.",
    simulated:
      "The people directory stands in for Workday in this demo: its records are seeded, and nothing is fetched from Workday. Skill levels and roles are seeded too. A development plan is visible only to HR and the person's line manager.",
    steps: [
      {
        title: "Set the bar",
        description: "Functional heads set the target level for each skill at each stage, per brand.",
        checklist: ["Targets set", "Current levels recorded"],
      },
      {
        title: "Close the gaps",
        description: "An open role can link to the gap it is raised against; a development plan has no link to a gap. A gap stays open until the current level reaches the target.",
        checklist: ["Roles approved by HR", "Plans agreed"],
      },
    ],
  }),
  helpEntry({
    path: "/ai-context",
    title: "AI context",
    subtitle: "What the assistant may read and say",
    icon: BrainCircuit,
    tone: "bg-violet-100 text-violet-700",
    summary:
      "Governs Ask MarCom. The Platform Admin lists the sources it may read, Legal approves additions, and a source off the list is never retrieved. Outputs touching claims or budget wait for a person before they can be copied, and low-confidence answers are logged for the model owner.",
    simulated:
      "Ask MarCom is a rule-based assistant, not a model. An approved output is copied to the clipboard and logged on its review; it is not written into an asset for you.",
    steps: [
      {
        title: "Curate the sources",
        description: "Add a source, have Legal approve it, and retire any the assistant should stop reading.",
        checklist: ["Sources listed", "Additions approved"],
      },
      {
        title: "Review the outputs",
        description: "Decide queued outputs and clear the low-confidence log. Nobody decides their own output.",
        checklist: ["Queue cleared", "Flags reviewed"],
      },
    ],
  }),
  helpEntry({
    path: "/finance",
    title: "Budget governance",
    subtitle: "From the marketing total to each line",
    icon: Landmark,
    tone: "bg-amber-100 text-amber-700",
    summary:
      "Set the marketing total as a share of revenue, allocate it to brands, and track each budget line by category through forecast, spend and the test reserve. A move above its limit goes to the CFO, and any move between two brands needs the enterprise approver; until then no figure changes.",
    simulated:
      "SAP and media figures are simulated. Reserve spend posts only against a linked test, and the share-of-revenue benchmark is the planning model's 8%.",
    steps: [
      {
        title: "Set the total",
        description: "The CMO proposes a change, the impact table updates as you type, and the CFO approves it.",
        checklist: ["Share of revenue checked", "Brand allocations reviewed"],
      },
      {
        title: "Keep the lines honest",
        description: "Approve lines with a category, move money under the rules, and clear reconciliation flags at their source.",
        checklist: ["Moves within limits", "SAP and invoice flags cleared"],
      },
    ],
  }),
  helpEntry({
    path: "/approval-governance",
    title: "Approval governance",
    subtitle: "Route by risk, in one queue",
    icon: Stamp,
    tone: "bg-sky-100 text-sky-700",
    summary:
      "Classifies each asset and content item as low, medium or high risk, then routes it: low risk to the owner with a reviewer's sample check, medium and high to the named reviewers on the brand's chain. A reviewer who misses a deadline escalates to their manager, and an item that changes after approval goes back for re-approval.",
    simulated:
      "Every approval, wherever it was raised, sits in one queue. Time moves only through the labelled simulate control, and the step up to a manager is by role, because no record names one.",
    steps: [
      {
        title: "Set the chains",
        description: "Name the reviewers per brand, in sequence or in parallel, with a deadline and reminder.",
        checklist: ["Reviewers named", "Deadlines set"],
      },
      {
        title: "Watch the metrics",
        description: "Cycle time, fast-track share and escalations run by month, with requester waits left out.",
        checklist: ["Samples checked", "Escalations cleared"],
      },
    ],
  }),
  helpEntry({
    path: "/access",
    title: "Roles & access",
    subtitle: "Who can do what, and where",
    icon: KeyRound,
    tone: "bg-indigo-100 text-indigo-700",
    summary:
      "Profiles lists a sample person for every role in the organizational structure, with their manager, scope and assignment, and shows the same people by reporting line. The matrix shows what each role can do. The Platform Admin owns it; business leads request access, and HR then security approve it.",
    simulated:
      "Review deadlines and the Workday feed are simulated: unconfirmed access goes when the deadline control is run, and a synced change takes effect at that person's next login.",
    steps: [
      {
        title: "Read a profile",
        description: "Open a person to see their rights by module, their limits and what the document marks proposed. The Platform Admin can view as them, read only, to try a rule. Stores and trade accounts are named on the profile only, so the brand and region held are the limit in force.",
        checklist: ["Rights read", "Proposed items noted"],
      },
      {
        title: "Run the quarterly review",
        description: "Each manager confirms or removes their team's access before the deadline. Anything left unconfirmed is removed.",
        checklist: ["Access confirmed", "Leavers removed"],
      },
      {
        title: "Keep scopes tight",
        description: "Grant each person only the brands, units and regions they need, and check who may export.",
        checklist: ["Grants reviewed", "Requests decided"],
      },
    ],
  }),
  helpEntry({
    path: "/company-data",
    title: "Company data",
    subtitle: "Every department table the company supplied",
    icon: Database,
    tone: "bg-teal-100 text-teal-700",
    summary:
      "Shows the active company's own data set, a tab per department: what the department covers, each of its tables, and where the same data shows elsewhere in the app. The CMO, the Executive, the Platform Admin and the VPs open it. Switch company from the menu in the top bar.",
    simulated:
      "The data set is synthetic, written for the demo; the page header repeats its own statement. Budget columns are masked for roles that do not see budget lines, and personal columns for roles that do not see customer contact details, on screen and in the CSV.",
    steps: [
      {
        title: "Read a department",
        description: "Open its tab, read the summary, and sort, filter or hide columns in each table.",
        checklist: ["Summary read", "Tables checked"],
      },
      {
        title: "Follow the data",
        description: "Each department lists the modules that use its data. A link shows only if your role can open that module.",
        checklist: ["Links followed", "Figures matched"],
      },
    ],
  }),
];
