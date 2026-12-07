# Coverage tracker — Enterprise Marketing Application spec

Source: *MAR-COM Vision waves.pdf* (Functional Requirements: Enterprise Marketing Application). The spec has 16 enterprise scenario rules, a set of global conventions, 37 modules and 194 functional requirements.

**Standard used.** This is a front-end demo with no backend. A requirement counts as met when a working simulated surface exists on seeded data and its acceptance check really holds. Live connectors are out of scope and are labelled simulated on screen. "Partial" modules below were scored by reading the code; they have not been worked on unless stated.

## Where it stands after wave 7

| | Built | Partial | Missing |
|---|---|---|---|
| Modules, before wave 1 | 0 | 20 | 17 |
| Modules, after wave 1 | 5 | 19 | 13 |
| Modules, after wave 2 | 9 | 18 | 10 |
| Modules, after wave 3 | 13 | 16 | 8 |
| Modules, after wave 4 | 18 | 13 | 6 |
| Modules, after wave 5 | 25 | 8 | 4 |
| Modules, after wave 6 | 31 | 5 | 1 |
| Modules, after wave 7 | 37 | 0 | 0 |

All seven waves together cover the 194 requirements: 187 met and 7 partly met. The partly met ones are FR-1.2.01, FR-2.2.06, FR-3.1.04, FR-3.4.03, FR-9.1.05, FR-9.3.02 and FR-X1.04. A module counts as built when every requirement has a working surface, so a built module can still hold a partly met requirement.

Correction: earlier versions of this table started from 21 partial and 16 missing, taken from a scan summary. The scan's own rows add up to 20 and 17, so the partial and missing columns above have been restated. The built column was always right.

## Data from outside tools

Every place a module shows data that would arrive from an outside tool is labelled in blue, following the spec's Revised Module Structure. The register is `src/data/enterprise/externalSources/`: 111 feeds from 29 tools into 28 of the 37 modules. Each feed names the tool, what comes in, the tabs that show it and, where one applies, the requirement.

| Surface | What it shows |
|---|---|
| Strip under the page header | Each tool feeding the page, what it sends and which tabs show it. It can be hidden, and the choice is kept per browser. |
| Label on the panel | "From SAP", with what comes in, on the panel, list or tile where the data shows. Compact labels show the tool only. |
| Label details | The tool, what comes in, where it shows, the requirement, and the X7 connector's status when one is seeded. A failing or delayed connector also shows its last successful sync and error, and a switched-off one says so. |
| Integrations, Incoming data | Every feed by module, with search, a tool filter and CSV export, and the modules no outside tool feeds. |

Tool names follow the spec where it names one (SAP, Salesforce, Qualtrics, SurveyMonkey, Klue, Crayon, Workday), the X7 registry where a connector is seeded, and the page where it names one (Contentful). Elsewhere the label names the kind of system, such as "Social listening platform" or "Retailer portals".

Data one module reads from another, and data typed into the app, is not labelled: it was labelled where it came in. On that rule, M3.2, M4.1, M6.3, M7.1, M9.2, M9.3, X2, X3 and X5 have no outside data. M4.1's trademark results are typed in by legal, because no trademark database is connected.

Judgement calls: concept and positioning tests are labelled as Qualtrics results, since the spec names no research panel; marketplace sales sit under retailer portals; scorecard KPIs arrive through Snowflake, since their upstream system differs by company; the People directory is labelled as coming from Workday, which the spec names only for role changes.

## The user's three companies

Three company data sets were supplied as PDFs: Meridian Consumer Group (consumer packaged goods, as of 31 October 2026), Harbourline Hospitality Group (hotels, as of 6 November 2026) and Halvern Technologies Group (IT services, as of 5 November 2026). Each is a demo pack (`cpg`, `hospitality`, `itservices` in `src/lib/demoPack.ts`), and a company menu in the top bar and on the sign-in page switches between them. The app opens on Meridian. The four earlier packs stay for the test suite and are not offered in the menu.

| Area | State | Notes |
|---|---|---|
| Company switch | Built | Choosing a company reloads the app. Each company keeps its own saved edits and saved views, and the scope and signed-in person reset. |
| Per-company clock | Built | Each pack runs on its data set's as-of date (`PACK_CLOCKS`), so August to October figures sit in their own months. Module logic that held literal August dates is now relative to the clock; on the first four packs every value is unchanged. |
| Packs | Built | Brands, markets, business units, campaigns, consent, claims, KPIs, strategy targets and actuals, products and retail partners come from each data set; what the app needs and the data set does not give is written in the company's language and listed in each pack file's header. |
| Department data | Built | Every department tab of each data set, as tables, on `/company-data` (CMO, Executive, Platform Admin and the VPs). Meridian 76 tables, Harbourline 94, Halvern about 85. Budget columns follow the budget mask, and personal columns the contact mask. |
| Markets | Built | Consent rules, languages and response deadlines for the companies' markets follow each data set's consent regime, which each data set flags for legal review. Localization translates into each company's own markets. |
| People | Built | The data sets name no individual, so people are named by role, and generated customers and account contacts by record id or role. No person's name carries a brand name, so isolation holds. |

Where the data sets could not be followed:

- Brand, business unit and campaign ids use the app's prefixes (`BRD-`, `CMP-`); product and SKU ids keep the data sets' own.
- The KPI dictionary and channel register are shared by every pack, so each data set's own KPIs and channels show in full only on the Company data page.
- The app's on-track rule (90% of target) differs from the data sets' red, amber and green rules, so a few strategy measures read one band apart. Each data set's own rating is in the strategy text.
- Halvern needed a fifth business unit, "Shared services", for its group roles; its data set lists four. Its Operations tab names delivery centres differently from its Master Data, and the pack follows Master Data.
- A launch is blocked only when the product link is missing; the app does not check a stage gate.

Checked by brand and region isolation sweeps on each company under its own clock, a per-company route sweep for four roles, and each pack's own tests.

## Organizational structure

Source: *Marketing Department Organizational Structure* (org chart and Access Rules). `src/lib/orgRoles.ts` holds its 38 roles, one row each, and every other surface reads that table: the menu, the role matrix, export, masking and each module's own rules. Everything below is on all four packs.

| Area | State | Notes |
|---|---|---|
| Sample profiles | Built | One person per role, plus a second single-brand Brand Manager for the isolation check: 39 people on `/access`, by directory and by reporting line, with manager, scope, assignment, rights, limits and what the document marks proposed. |
| Default deny | Built | A new role reaches a module only through its row. Every route is guarded, including a typed URL. A check compares every new role, on every module, against the module's own rule, for create, edit, approve, submit, publish and configure, with no exceptions. |
| Scope | Built | Each row's plan becomes grants, so the switcher, the URL clamp and the write refusal apply. Stores and trade accounts are not records, so the brand and region held are the limit in force, and each profile says so. Social accounts and studies are named on the profile and limited by brand. Only distributor accounts are enforced one by one. |
| Export | Built | The CMO, the three VPs and the Performance Marketing Analyst. Brand Manager lost export. |
| Masking | Built | Budget actuals and committed spend are limited to `BUDGET_VIEW_ROLES`. Individual contact details are masked for everyone except the Customer Relationship Specialist, within their scope, and the roles outside the document that held them. This closes FR-X4.04, and the CMO no longer sees those emails. |
| Approval rules | Built | Reporting line, no self-approval, two signers on claims and on brand architecture, budget tiers, social publishing, configuration held for a VP, and crisis alerts to the PR Lead. |

The roles outside the document (Campaign Manager, Legal/Compliance Reviewer, Executive, Platform Admin, Agency User and the on-ground roles from FR-X4.02) stay, grouped apart in the sign-in picker. Removing them would stop flows that rest on them, such as Legal's claim decisions and the privacy module. The CMO and Brand Manager keep the module rights they already held, plus what the document adds, because it names no role that exists to edit goals.

Where the document and a built rule disagree:

- **Export:** the text says only the CMO and VPs export, and the matrix also gives the Performance Marketing Analyst export on its own brands. The matrix row is followed.
- **Enterprise scope:** the text reserves it for the CMO, and the matrix also gives it to four function leads. The matrix row is followed; their modules stay narrow.
- **"Managers approve their own budget lines":** read as lines within their remit, because no self-approval also applies. Only the person who raised a line is blocked, and seeded lines record no raiser.
- **Claims and the fast track:** a claim blocks the fast track, and FR-6.3.01 makes a claim id required metadata, so every complete DAM asset now takes full review. This changes what Content Manager and Agency User uploads do.
- **Brand architecture:** the CMO no longer locks a version alone. The CEO stays as a third signer when a model changes.
- **Moves between brands:** the CMO now approves them. A move above the limit still also needs the CFO gate (Executive), a role the document leaves out, and program pool allocations (M9.2) keep the Executive as their enterprise gate, so "any move between brands needs the CMO" is not met there.
- **VP moves within a function:** no budget line names a function, so a move inside one held brand counts. The VP of Retail decides these on `/finance`, although its row says view.

Rights the document gives nobody who exists: renewing or withdrawing a claim and approving AI sources stay with Legal, and no structure role publishes `/dxp` entries. The CMO's approve on M1.1 has no approve step on the page. `/content` opens to no structure role, because no row names it.

The document's open items still stand: approval limits (FR-X8.04, FR-2.2.04) need values from the CMO, and the roles it leaves out need defining.

## Wave 7 modules

| Module | Route | State | Open gaps |
|---|---|---|---|
| X2 AI Context Layer | `/ai-context` | Built | Ask MarCom is rule-based, not a model. "Copy into asset" goes to the clipboard and is logged on the review; it does not write into an asset. The `draft-variants` action is not gated by this queue, and its versions stay drafts in normal approval. Accounts, products, personas and consumer counts read seed data, not live edits. |
| X3 Approvals and Governance | `/approval-governance` | Built | `/execution` approvals keep their single approver, though they escalate and show in the one queue. Those rows have no Request changes option, no record page and no sample check. The inbox SLA board stays on the fixed demo clock, so it does not move with the simulate control. No record names a manager, so the step up is by role. No screen creates new content records. |
| X4 Roles, Views and Privileges | `/access` | Built | `window.print` packs are not gated by export permission. No seeded user holds a business unit grant, so that rule has a unit test only. The Workday feed models region moves, not job-title changes. The route sweep does not cover `/login`, dialogs or popovers, and it exempts the verbatim legal text on `/rulebook`, the master brand's bare name and any id typed into a not-found URL. A restricted person saving a shared object's free text would store the "another brand" stand-in. |
| X5 Partners and Agencies | `/agencies` | Built | An agency sees an unapproved asset only when it sits on its own task, because that is the agency's work in progress. The board's task dialog has no agency field, so agency tasks are made from the agency record, and only on campaigns where the agency already has an activity. The seeded held fees wait on confirmation; the judgement-only and missing-figure holds are proved in tests, not seeded. Each pack has two agencies, so seeded states are shared. |
| X6 People and Capability | `/people` | Built | A plan's own subject cannot see it unless they are HR, and the talent lead cannot see plans unless they are the line manager: this is the literal spec, and one condition in `canViewPlan` opens it. Nothing comes from an HR system. |
| X8 Budget Governance | `/finance` | Built | Reserve lines are one per brand; the channel split shows only as a summed column. No pack holds a share-of-revenue benchmark, so the page shows the planning model's 8.0% and labels it. The default pack sits at 8.2%, because the reserve is on top of the business unit budgets. A total change does not rescale brand allocations. A reconciliation flag clears only at its source. |

SC-14 is closed: only applied moves change a figure, and a cross-brand move carries its allocation with it once the enterprise approver agrees. SC-04 and SC-16 are closed: `useLiveDB` gives a restricted person a view limited to held brands, writes on an unheld brand are refused, and a route sweep mounts every reachable route as a one-brand and a one-region user on all four packs and checks that no other brand's name, id, campaign or product appears. FR-8.3.04 is closed by the same work. SC-05 is closed for every object a surface can edit.

The access matrix adds seven real roles: Sales Executive, Account Executive, Regional Marketing Lead, Trade Marketer, Field and Store Team, Finance Analyst and Customer Success Manager. Their people come from an overlay in `src/data/enterprise/accessUsers.ts`, and a second, one-brand Brand Manager is selectable on every pack. Agency User, Sales Executive, Account Executive and Field and Store Team have no export right; `EXPORT_DENIED_REASONS` gives the reason for each.

Spec roles that do not exist are mapped: AI product owner and model owner to Platform Admin, data governance to Legal/Compliance Reviewer, brand approver to Brand Manager (the CMO where no Brand Manager holds the brand), finance approver and PMO to Executive, CFO, procurement and the finance business partner to Executive, budget owner and agency manager to Campaign Manager, agency lead to Agency User, talent lead to Campaign Manager, HR partner to Executive, functional heads to CMO and Brand Manager, recruiters to Corporate Comms Manager, HR to Executive and security to Legal/Compliance Reviewer for access changes.

## Wave 6 modules

| Module | Route | State | Open gaps |
|---|---|---|---|
| M7.1 Campaign Execution | `/execution` | Built | Board status does not write back to `campaignActivities`. These approvals sit in their own collection but now show in the global inbox and can be decided there. Each risk tier keeps one approver. |
| M7.3 AdTech | `/adtech` | Built | Seeded media lines can read oddly against their funding channel, for example a retail media line funded from Direct mail: the rule is right, the seed is not tidy. There is no professional-network ad platform connector. |
| M7.4 Social Publishing | `/social` | Built | Working hours are one global setting. Nothing is posted. |
| M7.5 Commerce Connectors | `/commerce` | Built | The tolerance is a constant. Checkout events extend the tracking plan here and do not show at `/personas`. |
| M8.1 Attribution and MMM | `/attribution` | Built | Conversion data covers Q2 and Q3 2026 only, and most sales history is seeded, so model fit reads high. Connector and AdTech totals are added together because no key removes overlap. |
| M9.1 Personalization | `/personalization` | Built | FR-9.1.05: only prohibited wording is machine-checked; allowed-claim and usage rules have no text test. Some brands have draft rules only, because a variant needs an approved entry. |

FR-5.3.05 is closed: channel totals now match attribution for every channel with data, and four channels with no feed say so. FR-7.1.05 and FR-8.1.06 are closed too: a close-out link opens the review form, and published figures appear on the scorecard.

Spec roles that do not exist are mapped: PMO to Executive, programmatic specialist and econometrician to Campaign Manager, analytics director to CMO, e-commerce manager to Campaign Manager, community manager to Brand Manager and PR Manager, personalization manager to Campaign Manager.

## Wave 5 modules

The shared records are in `src/data/enterprise/channelCreative.ts`.

| Module | Route | State | Open gaps |
|---|---|---|---|
| M5.1 Channel Strategy | `/channels` | Built | The spec does not define the reserve limit, so it is a per-brand amount the CMO sets. Channel lines carry no region. |
| M5.2 Journey Orchestration | `/orchestration` | Built | A new builder beside the older `/journeys` page. Runs are simulated over seeded profiles. The cap is one policy per brand. |
| M5.3 Channel Connectors | `/connectors` | Built | Channels with no feed (ABM, analyst relations, loyalty, subscriptions) show "No attribution source". |
| M6.1 Briefs and Testing | `/creative` | Built | Results return through a labelled control. In the default pack nobody in the owner roles holds GridWorks or Aureon, so those briefs are read-only there. |
| M6.2 Headless Content | `/dxp` | Built | Delivery is simulated. `/content` remains as the older studio. |
| M6.3 Asset Operations | `/dam` | Built | Beside the older `/assets` page. Uploads are named, not stored. Approved variants are not channel-pickable. |
| M6.4 Localization | `/localization` | Built | Machine drafts are placeholders. An English guardrail rule does not catch a translated phrase. The top-bar language filter stays off on this page. |

Spec roles that do not exist are mapped: demand generation director to CMO, paid media lead and lifecycle manager to Campaign Manager, DAM manager and creative director to Content Manager, web developer to Platform Admin, localization manager to Content Manager, translation vendor to Agency User.

## Wave 4 modules

The shared records are in `src/data/enterprise/brandMarket.ts`.

| Module | Route | State | Open gaps |
|---|---|---|---|
| M3.1 Market Intelligence | `/market` | Built | FR-3.1.04: "every figure used in the app" is met in this module only. Market size changes only through the sizing model, not by proposal. |
| M3.2 Segmentation and Positioning | `/stp` | Built | Most seed rules are prose, so those segments show a seed estimate; two are computed live on first load. Concept tests are simulated until M6.1 exists. |
| M3.3 Persona Behaviour | `/personas` | Built | A published scoring rule set does not yet change lead scores in M7.2. Personas carry no owner scope, so SC-05 is not expressed for them. |
| M4.1 Brand Architecture | `/architecture` | Built | Trademark results are typed in. Executive cannot open `/rulebook`, so that link is plain text for the CEO. |
| M4.2 Guardrails and Brand Health | `/guardrails` | Built | `assetRoute` is called from `/dam`, and not yet from M7.1. The older `/assets` forms have no claim field. |

Spec roles that do not exist are mapped: VP Brand to Brand Manager, CEO to Executive, market analyst to Campaign Manager, strategy lead to CMO and Campaign Manager, CRM admin to Platform Admin and CMO.

## Wave 3 modules

The shared records and the one consent rule are in `src/data/enterprise/customerData.ts`. Every gate reads consent through `graphConsent`, so a withdrawal on a merged-away profile still stops its survivor; `src/test/consent-gates.test.tsx` proves that through the real hooks.

| Module | Route | State | Open gaps |
|---|---|---|---|
| M2.2 Customer Data and CDP | `/customers` | Built | FR-2.2.06: match rate uses seeded events plus a fixed anonymous share, and earlier trend points are seeded. Shared phones are held for review because the seed reuses the 555-01xx range. |
| X1 Privacy and Consent | `/privacy` | Built | FR-X1.04: an erased B2B contact stays in `accounts.contacts`, a household name still holds the surname, and a correction records an outcome without changing the person. |
| X7 Integrations | `/integrations` | Built | Thresholds are seeded and read-only. A retry always succeeds; failure comes from a labelled control. |
| M7.2 Lifecycle Automation | `/automation` | Built | The stage list has no opportunity stage, so opportunity reads as SQL and close as Customer. Consent uses the person's region, not the account's market. |

Personal values never enter the audit trail: `personalFieldsOf` in `src/lib/auditTrail.ts` logs the field name only, so an erasure leaves nothing behind.

Spec roles that do not exist are mapped: DPO and privacy counsel to Legal/Compliance Reviewer, data engineer and data owner to Platform Admin, sales owner to Campaign Manager, sales manager to CMO. The CMO has no personal data access, so masking shows on the default identity.

## Wave 2 modules

The shared records these four read from each other are in `src/data/enterprise/loop.ts`.

| Module | Route | State | Open gaps |
|---|---|---|---|
| M8.2 Incrementality | `/experiments` | Built | A launched test stays at zero exposure, because there is no feed and the demo clock is fixed. |
| M8.3 Scorecard | `/scorecard` | Built | There is no restate action after a definition change. Also covers FR-8.1.06. FR-8.3.04 was closed by X4. |
| M9.2 Program Review | `/programs` | Built | The approval limit is shown but cannot be edited. Persona on a criterion lives in `programs.ts`, not the shared type. |
| M9.3 Learning Base | `/learning` | Built | FR-9.3.02: campaign setup matches on brand only, because a campaign draft has no channel or focus area. Teams can read playbooks but not copy them. |

Spec roles that do not exist are mapped: CFO and enterprise approver to Executive, experimentation lead and review chair to CMO, analytics director to CMO and Platform Admin.

## Wave 1 modules

| Module | Route | State | Open gaps |
|---|---|---|---|
| M1.1 Strategy and Goal Cascade | `/strategy` | Built | Business unit heads cannot record a commitment. The binding B2B and B2C targets (territory, product line, persona) are not in the cascade. |
| M1.2 Resource Planning | `/planning` | Built | FR-1.2.01: drafts stay in one browser, because cross-device sync needs a backend. |
| M2.1 Customer Research | `/research` | Built | Deals are simulated and not linked to M2.3. Insights are seeded with no create form. |
| M2.3 Targeting and ABM | `/accounts` | Built | Fit and intent scores are seeded, not calculated. There is no RevOps scoring screen. Syncs are local records, not linked to M2.2. |
| M3.4 Social Listening | `/listening` | Built | FR-3.4.03: a rule crossing its threshold after an edit shows on screen but writes no log entry. The query editor has no product picker. |

Spec roles such as planning lead, finance analyst, research manager and account executive do not exist yet. The nearest existing role stands in, and each module's data file names the mapping.

## Enterprise scenario rules

| Rule | State | Notes |
|---|---|---|
| SC-01 Business model per brand | Partial | All brands tagged in all four packs. Applied on `/accounts`, `/research` and campaign detail; not yet on every module. |
| SC-02 Customer records | Built | Accounts, individuals, households and one identity graph. A contact who also buys a consumer product is one person with two relationships. |
| SC-03 Product hierarchy | Partial | Hierarchy and the launch activation gate are live. Audience, KPI, budget and asset links are not. |
| SC-06 Persona model | Built | Personas are defined once with a business model and role type, and behaviour is measured separately per brand. |
| SC-07 Unit of measure | Partial | Scorecard tiles cannot publish without a unit. Tiles on older pages still use `KpiTile`, which does not enforce it; `GovernedKpiTile` is the replacement. |
| SC-09 Channel applicability | Built | Tags, rules and the missing channel kinds, enforced in the mix planner and journey steps. |
| SC-10 Measures by model | Partial | Enforced on the scorecard and in experiments. Older dashboards do not read the dictionary yet. |
| SC-11 Regions and languages | Partial | The cascade rolls up exactly. Language is still on content only. |
| SC-12 Consent per brand and market | Built | One rule, per person, brand, channel and market. Consent crosses brands only through a notice that names them, and B2B contacts follow market rules. |
| SC-13 Views | Partial | The scorecard compares brands on one KPI version, and has product and persona filters. The scope switcher now follows the active pack. |
| SC-05 Shared and brand-owned objects | Built | Owner scope shows on claims, segments, templates, assets, personas and channel lines. Override is blocked on claims, segments and templates. Channel plans are always brand-owned, so no surface edits an enterprise plan. |
| SC-08 Journey length | Built | Short and long cycles. A long journey holds at its procurement step until the account event is recorded. |
| SC-04 Multi-brand isolation | Built | A restricted person's data is limited to held brands, and "all" means all of theirs. Enterprise and shared objects stay visible. Proved by the route sweep. |
| SC-14 Cross-brand budgets | Built | A move between brands needs the enterprise approver, and no figure changes until then. |
| SC-15 Scale targets | Not provable | 50 brands and 10 million profiles need a load test against a backend, which a front-end demo does not have. |
| SC-16 Scoped roles | Built | Roles are granted per scope, and a brand manager on one brand has no rights on another. |

## The order the modules were built in

Ordered by what unblocked the most later work.

| Wave | Modules | Why here |
|---|---|---|
| 2 Learning loop (done) | M8.2, M9.2, M9.3, M8.3 | Supplied tested labels, the decision record, the close-out review and the KPI dictionary. |
| 3 Data and identity (done) | M2.2, X1, X7, M7.2, SC-02, SC-12 | Supplied individuals, consent and connectors for journeys, ad sync and lifecycle automation. |
| 4 Market and brand (done) | M3.1, M3.2, M3.3, M4.1, M4.2 | Supplied claims, positioning and personas for creative and approvals. |
| 5 Channels and creative (done) | M5.1, M5.2, M5.3, M6.1, M6.2, M6.3, M6.4 | Built on brand rules and the data layer. |
| 6 Activation and analytics (done) | M7.1, M7.3, M7.4, M7.5, M8.1, M9.1 | Built on channels, consent and experiments. |
| 7 Governance (done) | X2, X3, X4, X5, X6, X8, SC-04, SC-05, SC-14, SC-16 | Scoped roles and brand isolation touched every page, so they landed last. |

SC-15 (50 brands, 10 million profiles, load test) cannot be proved in a front-end demo.

## Known issues to carry forward

- Global conventions are met only in places. Amounts show in USD rather than the brand reporting currency, percentages elsewhere in the app round to whole numbers, and most older lists have no column chooser.
- `AddSuppressionDialog` says entries are not read by the pre-send check, but they are.
- The five wave 1 pages run 1,350 to 1,556 lines. Wave 2 pages split per tab and stay under 140 lines; doing the same to wave 1 is a worthwhile clean-up.
- The new collections audit under the generic `AuditRecord` entity, which is the designed behaviour for an unmapped collection.
- Overdue data subject requests and breached lead SLAs alert only once `/privacy` or `/automation` has been opened, because those timers read a simulated clock held on the page. Connector, data quality, listening, approval and agency alerts run on any page.
- The warehouse destination has no consent channel of its own, so an audience sync to it is gated on email. This needs a decision.
- `AccountContact` rows are not linked to M2.2 audiences, and `accounts.syncs` are separate local records.
- Three of the four packs run the every-role route sweep only on request (`SWEEP_PACK=<pack>`), because including one in the full suite doubled its run time. Each was run once in wave 7 and passed.
- `npm test` runs the suite at 3 workers, then the route sweeps as a second step at 2 (`npm run test:sweep`), because they load the whole app in every worker: on an 8 GB machine, more workers pushed the runner past its fixed 60s channel timer. A bare `npx vitest run` still runs everything at once and can log that timeout. Two test files also carry a 60s timeout from when several builds shared the machine. Builds now run at most four at a time for the same reason.
- In the default pack the people in several roles hold only some brands, so a lot of Aureon and GridWorks work stays read-only there. Wave 7 made this a stated grant on `/access` rather than a side effect; re-granting those brands is now a data change.
- The seeded product feed rule sends life sciences prescription products to a search platform, which a real deployment would need to review.
- `/orchestration` and `/journeys`, `/dam` and `/assets`, and `/dxp` and `/content` each pair a new page with an older one covering similar ground. Choosing which to keep is a product decision.
