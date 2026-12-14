# MarComm person tests: audited results (14 Dec 2026)

Note: the auditor tables below still mark the bell rows UNSURE; a live probe afterwards showed those are a script timing bug (see tooling defect 2).

24 people, 895 steps: 577 pass, 285 FAIL, 33 ERROR. Every FAIL/ERROR row was audited (7 auditors, read-only, code + CSV; no screenshots existed, see below).

## Coverage: what each script tests
All four sections ran for all 24 scripted people (steps passed / run, all people together):

| Section | People | Passed |
|---|---|---|
| a. Dashboard | 24/24 | 49/89 (55%) |
| b. Workflows | 24/24 | 274/456 (60%) |
| c. Day in the life | 24/24 | 132/186 (71%) |
| d. Permission probes | 24/24 | 150/175 (86%) |

Specific checks (keyword search of each script, so a close guide, not exact). In every script: euros not dollars, no NaN/undefined, asking MarCom, refused pages. Missing from:

| Check | Scripts without it |
|---|---|
| Side menu | STK-003, 004, 006, 008, G02, G04, G06, G09, O01, O02 |
| "Waiting on me" | STK-001, 004, 007, 008, 010, 011, O03, O30, O32 |
| Narrow scope to a brand | STK-005, G04 |
| Search | STK-008 |
| Export | STK-004, 010, G09, O19 |
| Can't approve own work | STK-003, O03, O17, O30 |

People in the app data with no person script (smoke sweep only): e.g. STK-009, STK-O04, STK-O28, STK-O33, STK-O34.

## Verdicts across all 319 audited rows
| Verdict | Rows |
|---|---|
| SCRIPT-BUG (incl. ~14 bell rows re-classed after live probe) | ~117 |
| APP-BUG | 60 |
| CASCADE | 56 |
| KNOWN | 38 |
| TEST-DATA | 25 |
| UNSURE | ~23 |
| LOAD | 0 |

## QA tooling defects (fix first: they cause many rows)
1. Screenshots never saved: qa/people/_lib.mjs passes a URL object as screenshot path; Playwright throws, .catch swallows it. Fix: fileURLToPath(new URL(shot, dir)).
2. Bell helpers read nothing: `has()` uses loc.count() with no wait right after sign-in, before the topbar bell renders. Live probe: notice NTF-BRF-concepts-BRF-006-ready-STK-O17 is stored and shown ("Notifications, 1 unread") while bellText() returns "". Fix: await bell.waitFor() first.
3. Copilot answer read as empty: getByLabel("MarCom copilot") matches 3 elements (CopilotPanel.tsx:910/931/1050); add exact: true.
4. Radix select timing in pick() helpers (17 rows, STK-004/008/011): form is aria-hidden briefly after a select closes.
5. Runner keeps only `tail -40` of output, which loses early step lines and diagnostics.

## Highest-value app bugs
- Agency can edit and save the client's brief; saveBrief has no rights check (useCreativeEnv.ts:151-164; creative.ts:94-98 grants it, needs product decision).
- Agency sees unreleased client assets on /dam (brand filter only; useDamEnv.ts:161-166).
- Escalation lets the CEO sign a brief the CMO held (approvalGov.ts:86).
- Trade spend typed in EUR saved as USD with no conversion (PlanningPage.tsx:588-589).
- Resubmit after send-back is a dead end for finance, specialists and Content Lead (PlanningPage.tsx:670 vs 688; planning.ts:533; ContentDetail.tsx:450).
- Claims Counsel can edit copy it then approves (useApprovalDecisions.ts:439-450).
- Roles with rights they can't reach: Finance Analyst /channels,/agencies (rbac.ts:446); VP of Brand /ideas though a gate decider (orgRoles.ts:129 vs stageGates.ts:44); VP Digital /integrations (rbac.ts:257); Trade Marketer home tiles (homes.ts:270 vs rbac.ts:409); Performance Analyst /scorecard.
- Approvals inbox shows only items routed to me, though home tiles send Campaign Managers there (ApprovalsInbox.tsx:189-196).
- Home drivers hard-wired to no data (homeDrivers.ts:313,320,394); finance count includes CFO lines (homeDrivers.ts:430); no role homes for Creative Lead, Corp Comms, PR, Platform Admin (homes.ts).
- Copilot has no trade/promotion answers (copilot.ts:744,783).

## Test-data / script assumptions to correct
- STK-G08 holds only Silk Hair (access.ts:408, SCENARIO_BRANDS access.ts:358-366); its Glow Pure journey can't run: 21 rows.
- STK-007 launch date 2026-11-30 is after the demo date 2026-10-31, so Live is correctly refused.
- Toast wording "Requested changes on" vs app "Requested changes — … moved to Rework".

---

# Auditor A
# Audit A: failed steps for STK-001, STK-005 and STK-G06

Run data: qa/runs/people/<id>/steps.csv (STK-001 run d37c988, STK-005 run fc9ae04, STK-G06 run a9fd7c1).
**No screenshots are available.** Every `qa/runs/people/*/shots/` folder is empty, and the PNGs were never committed. All verdicts below rest on code evidence, the CSV and the step timings, so none of them is backed by a screenshot.

Script paths are short: `001` means qa/people/STK-001-cmo.mjs, `005` means qa/people/STK-005-chief-executive.mjs and `G06` means qa/people/STK-G06-finance-analyst.mjs.

## STK-001 (CMO): 13 failing rows

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a1 KPI tile 'Avg engagement rate' | TEST-DATA | The CPG seed has no engagement-tier KPI measured in % or x. The app deliberately swaps the tile for "No engagement data in scope". | CommandCenter.tsx:1349-1366 (DASH-004 swap). metricSelectors.ts:131-133, 341 (`isRateKpi` means unit % or x, otherwise null). cpg/measure.ts:84-126: the only engagement KPIs, KPI-013 and KPI-019, are `count`. Script 001:56. |
| a2 counts plan requests waiting on the CMO | KNOWN | The script marks it "Expected to fail today". The cause is real: the CMO has no home spec, and the dashboard counts no intake. | 001:76-77. homes.ts:202-365 (HOME_OF has no CMO entry). |
| b8 CFO Approve disabled; line not Approved | TEST-DATA | The script raises a €180k Silk Hair line, but Silk Hair has only about €93k of headroom. The app blocks correctly with "€86,629 over its allocation". The second check fails because the first one did. | finance.ts:569-586 (`approvalBlockers`), finance.ts:590-597 (allocations are seeded equal to the lines, so there is no spare headroom). 001:150-189. |
| b9 move row not "In approval" | UNSURE (likely TEST-DATA / SCRIPT-BUG) | No move row exists at all: even the € check fails on empty text. The dialog refused the amount, and the script then pressed Escape. The route check passed, so the rule is open. Reading the "move refused:" line from the runner's stdout, or the From-line hint "This line can give €X", would settle it. | 001:196-227 (fallback and Escape). finance.ts:1568-1577 (amount checks). The retry regex at 001:214 takes the rule cap "€Z here" and ignores "€M has moved off it already", so its retry can still be over the cap. The hint "can give" is always present (MoveDialog.tsx:100), so 001:206 always swaps to 60k. |
| b10 second move not "In approval" | UNSURE (same as b9) | The Sparkle Dish Festive Price-off → Brightwash move was refused the same way. | 001:241-245. finance.ts:1568-1577. |
| b11 no 'Approve as CFO' or Reject | CASCADE (b9, b10) | The moves do not exist. | 001:247-258 |
| b12 not Applied or Rejected | CASCADE (b9, b10) | The moves do not exist. | 001:260-267 |
| b17 requester not told | TEST-DATA | REQ-009's requester is STK-007 (Campaign Manager, BU-HC), not the Brand Manager for Home Care, so the "entered the annual plan" notice goes to STK-007. | strategy.ts:527-531 (owner is the Campaign Manager in the unit). cpg/base.ts:299. planning.ts:1096-1106 (notice goes to the requester). 001:308-319. |
| b21 hold note not seen by owner | SCRIPT-BUG | The note does reach STK-007, as a bell notice that carries the comment. The script never opens the bell, and the campaign page shows no approval comments. | approvalGov.ts:1396-1424 (goLiveDecisionNotices with `why`). useApprovalDecisions.ts:497-512. CampaignApprovalRoute shows no comment. 001:365-372. |
| b25 lift freeze: click timeout | SCRIPT-BUG | The Lift button is always enabled. The app refuses through the confirm dialog, whose "Lift freeze" button is disabled while blocked. `confirmDecision` clicks that disabled button and waits 8 s. The "QA fix" only covers a disabled Lift button on the page. | GovernancePage.tsx:2424-2436 (enabled button with a title), GovernancePage.tsx:2698-2708 (`blocked=` incidentLiftRefusal). DecisionConfirm.tsx:81 (`disabled={Boolean(blocked)}`). 001:31, 001:424-438. 8077 ms is roughly one 8 s timeout. |
| c1 other brands remain under Hearth Tea scope | APP-BUG | The Agent activity "In flight" list ignores brand scope. ARN-017 is running on CMP-006 Silk Hair Repair Ritual. My tasks and My approvals are not scoped either. | CommandCenter.tsx:817-818 (`visibleRuns = db.agentRuns` for non-agency), CommandCenter.tsx:839-846, CommandCenter.tsx:1838-1858. cpg/trail.ts:144 (ARN-017 on CMP-006). |
| c5 approval limits not round euros | KNOWN | The script marks it "known C1 row". The cause is real: the limits are round USD figures converted to EUR. | approvalLimits.ts:21, 27 (USD 250,000 and 10,000,000 show as €233,427 and €9,337,068). 001:528. |
| c7 Import targets: click timeout | UNSURE | The script's "QA fix" comment is false: the Import targets tab exists, so the guard passes and a later click times out (10.2 s = 2 gotos + 8 s). Which click it was is unknown: none of the three targets is disabled in code. A Playwright trace or the full call log would settle it. | StrategyPage.tsx:1789 (TabsTrigger "Import targets"), StrategyPage.tsx:1500-1511 ("Use sample file" and "Preview mapping"), StrategyPage.tsx:1848-1856. Present in dist/assets/StrategyPage-ByWYqxb_.js. 001:546-553. |

## STK-005 (Chief Executive, acting as CFO): 16 failing rows

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a2 no net sales, gross margin or trade spend; "Preorders and registrations" | APP-BUG | The Executive home has no CPG P&L drivers, and the Conversions sub-label is hard-coded tech-launch copy that ignores the pack. | homes.ts:282-291 (Executive drivers: KPIs on track, moves, total changes, access, SLA). CommandCenter.tsx:1369-1374 (`sub="Preorders and registrations"`). |
| a4 "Needs your attention"; Approvals "waiting on you" | SCRIPT-BUG | The heading is rendered `uppercase`, and Chromium's innerText returns "NEEDS YOUR ATTENTION". In KpiTile the count ("waiting on you") comes before the label in the DOM, so `/Approvals[\s\S]{0,40}waiting on you/` cannot match. | CommandCenter.tsx:1290-1292 (`uppercase`). KpiTile.tsx:153-170 (count, then label). 005:78-79. |
| b9 CMO bell notice not seen | SCRIPT-BUG | `seen()` waits on `getByText(...).first()`. On /finance the first match is the role note "The CFO is the Chief Executive…", which is hidden (display:none) under the closed "About this page", so waitFor(visible) times out. The notice itself exists. | 005:16, 005:190. FinancePage.tsx:78 (`data-page-info`). index.css:208-210. PageHeader.tsx:24-28 (closed by default). finance.ts:1852-1860 (decided notice to the proposer). |
| b10 new Glow Pure line not listed | UNSURE | The line was never saved. In b11 the CFO has no Approve button, although STK-001 b8 shows the CFO gets one on a line the CMO raised. Validation would not refuse these fields. The b10 screenshot, or the dialog's ErrorSummary text, would settle it. A race in `pick()` (unscoped, using `opts.first()`) is the main suspect. | 005:21-31, 005:195-213. LineDialog.tsx:38-55. finance.ts:719-736. |
| b11 CMO's line not visible; no Approve | CASCADE (b10) | The line does not exist. | 005:215-229 |
| b12 no Approve on BGL-017 | SCRIPT-BUG | "Silk Hair scalp-care shampoo" is a plan line. Its Approve is shown only to whoever owns the current step, and that is the Finance Analyst first (WF-001). The CFO step comes after finance, so the script asks the wrong person at the wrong time. It also has no category. | StructureTab.tsx:186-197 (`mine = … stepRole === env.role`). finance.ts:2559-2560 (first draft has no category). test/finance.test.ts:1109. |
| b16 CEO offered Approve on BRF-002 | APP-BUG | The CMO's hold is only a comment. The approval stays "In Review", goes past SLA and escalates to the Executive, who can then sign a brief that carries the rejected claim. The app has no "held" state that stops escalation. | cpg/delivery.ts:197 (APR-002 "Held until the launch page clears Legal"). approvalGov.ts:86, 118-126 (MANAGER_ROLE_OF, managerOf). No hold logic in approvalGov.ts. 005:295-306. |
| b17 "Gross margin %" not added | TEST-DATA | The CPG dictionary already holds KPD-011 "Gross margin %", so validation refuses the duplicate name and no toast appears. | catalogues.ts:177-192. scorecard.ts:487-489 (duplicate-name error). DictionaryTab.tsx:65-80. 005:316. |
| b18 no Approve on the KPI | CASCADE (b17) | No KPI was submitted. | 005:333-343 |
| b21 reserve has no Reject or Request changes | SCRIPT-BUG | The step clicks Approve first. Approve, Request changes and Reject sit together on the pending sign-off, and all three vanish once it is approved. The script looks for Reject afterwards. | DesignTab.tsx:167-175. 005:371-373. |
| b23 no accept-recovery control | KNOWN | The script labels it "(S2 54c gap)". There is no such control in execution. | 005:394. grep finds no "Accept recovery" or "Acknowledge" in src/components/execution. |
| b25 board pack lacks net sales and trade spend | KNOWN | The script labels it "(S4 76 gap)". BoardPackPage has neither. | 005:410-411. grep finds no "net sales", "trade spend" or "P&L" in BoardPackPage or components/boardpack. |
| c2 search: click timeout 30 s | SCRIPT-BUG | `page.getByText(/Glow Pure Lightweight Serum Launch/).first()` picks the dashboard row (My approvals, CMP-002 escalated to the CEO) behind the open search dialog. The overlay intercepts the click. The search itself worked: the "finds CMP-002" check passed and the URL stayed /dashboard. | 005:439-443. GlobalSearch.tsx:219-245 (CommandDialog). |
| c4 "Enterprise view" label missing | SCRIPT-BUG | The label sits inside `data-page-info`, which is hidden by default, so `main.innerText` does not include it. The app does give the Executive "Enterprise view". | ScorecardPage.tsx:98-102. scorecard.ts:78, 735-736. index.css:208-210. |
| c6 no Export on Performance | SCRIPT-BUG (low confidence) | /performance has never had an export control. Figures export from /scorecard (ScorecardTab, BrandComparisonTab). Treat as APP-BUG if the spec requires export on Performance. | grep finds no Export in PerformancePage.tsx. ExportButton is used in components/scorecard/ScorecardTab.tsx and BrandComparisonTab.tsx. |
| d7 /governance closed to the CEO | KNOWN | The script's own text says crisis links "fall back to the board pack today". This is a deliberate rule: governance excludes Executive. | rbac.ts:352. CommandCenter.tsx:1040-1046 (comment and fallback to /reports). |

## STK-G06 (Marketing Finance Analyst): 10 failing rows

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| b4 "Approve line" not offered | SCRIPT-BUG | The button is there, but its aria-label "Approve Silk Hair salon partner programme, Brazil 2027" replaces the visible text "Approve line", so `getByRole("button",{name:"Approve line"})` finds nothing. | StructureTab.tsx:196. G06:243. |
| b5 home count 2 → 4, expected 3 | APP-BUG (CASCADE from b4 in this run) | In this run b4 never approved, so 4 is right. The check would fail anyway: the driver counts every Draft line, and a line finance passed to the CFO stays Draft until funded. | homeDrivers.ts:430. usePlanFlow.ts:141-152 (finance line becomes Approved only when funded). |
| b8 line not in the CFO's queue | CASCADE (b4) | Finance never approved the line, so it never reached the CFO. | G06:300-308 |
| b9 plan line not Approved; tolerance not shown | CASCADE (b4) + SCRIPT-BUG | The plan line is unfunded because of b4. Separately, "Tolerance X%, set by finance" shows the year-to-date tolerance, which is the minimum over closed months, and closed months keep 1.0%. The new 3.0% applies from the open month, so that label never reads 3.0%. | SpendTab.tsx:158. useFinanceEnv.ts:96. planning.ts:2091-2104, 1972 (default 1). G06:327. |
| b11 resubmitted €28k line not back in queue | APP-BUG | Finance returns the line and asks for a lower amount, but the requester's edit to the budget is refused (R01: an approved request's budget change needs a change request). `guardPlanEdit` runs before the `returnedToMe` resubmit branch, so the return-and-resubmit path is a dead end. The script also never checks the outcome of b10. | PlanningPage.tsx:670-671 (guard) before PlanningPage.tsx:688-694 (resubmitLine). planning.ts:1224-1254 (REAPPROVAL_REFUSAL). PlanningPage.tsx:753 (the return note says "Edit the request and resubmit"). 61 s = two 30 s innerText waits. |
| c2 Brand scope: click timeout 30 s | SCRIPT-BUG | At 1440 px the topbar scope row is `hidden` (it shows only from 1900 px), and the selects live in the "Scope filters" popover. The script clicks the hidden "Brand scope" trigger. STK-001 c1 does this correctly. | Topbar.tsx:252-254, 257-283. G06:94-98, 428-430. |
| c4 trade spend by retailer closed | KNOWN | The script points to the bug row: /channels is closed to the Finance Analyst. | rbac.ts:446 (cpg PACK_NAV_ONLY list for the Finance Analyst has no `channels`). G06:465. |
| c6 copilot answer has no budget figure | KNOWN | The script labels it "C1 row: budgetAccess.ts vs copilot canShowBudget". | copilot.ts:927-929, 1432-1436 against budgetAccess.ts:28-31. |
| d1 "Approve" found on page-raised lines | SCRIPT-BUG | Same aria-label cause as b4. The plan-line buttons are named "Approve <line name>", and that matches `/^Approve (?!line)/`. The Finance Analyst cannot approve manual lines. | StructureTab.tsx:196. finance.ts:162-164 (`canApproveBudgetLine` is CFO or Brand Manager only). G06:516-517. |
| d7 /agencies and /channels closed | APP-BUG | The Finance Analyst holds rights on pages the pack's nav list never opens: fee release and split-change notices. | rbac.ts:446. agencies.ts:165-173 (`canReleaseFee` includes FINANCE_ROLE). channels.ts:68-69 (SPLIT_FINANCE_ROLE). rbac.ts:340 (agencies). |

## Root causes, ranked by the number of rows each explains

1. **The script reads hidden or covered elements (4 rows):** STK-005 b9, STK-005 c4, STK-005 c2 and STK-G06 c2. There are three variants:
   - `data-page-info` is hidden by default (index.css:208, PageHeader.tsx:24).
   - The topbar scope row is hidden below 1900 px (Topbar.tsx:252).
   - `getByText().first()` lands on dashboard text behind a modal.
2. **Moves are refused in the dialog (4 rows):** STK-001 b9 and b10, plus b11 and b12 as cascades. Not yet settled. Likely causes are line availability or the rule cap against the amounts the script asks for, plus the retry regex at 001:214.
3. **The "Approve <name>" aria-label replaces the "Approve line" text (4 rows):** StructureTab.tsx:196 explains STK-G06 b4 and d1, and through cascade b8 and the plan-line part of b9.
4. **A missing CPG or scenario feature (4 rows):** STK-005 a2 (homes.ts:282, CommandCenter.tsx:1373), b23, b25 and c6.
5. **Finance Analyst nav excludes channels and agencies despite rights it holds there (2 rows):** rbac.ts:446 explains STK-G06 c4 (KNOWN) and d7.
6. **The KPI "Gross margin %" already exists in the CPG dictionary (2 rows):** catalogues.ts:179 explains STK-005 b17 and b18.
7. **The Glow Pure line was never saved (2 rows):** STK-005 b10 and b11. Not yet settled.
8. **One row each:**
   - Finance return blocked by the R01 guard: STK-G06 b11, PlanningPage.tsx:670 vs 688.
   - Drafts counted after the analyst's step: STK-G06 b5, homeDrivers.ts:430.
   - Escalation bypasses the CMO's hold: STK-005 b16.
   - Agent activity not scoped: STK-001 c1, CommandCenter.tsx:817.
   - Disabled confirm clicked: STK-001 b25, DecisionConfirm.tsx:81.
   - Uppercase heading and DOM order: STK-005 a4.
   - Approve first, then look for Reject: STK-005 b21.
   - Wrong step owner: STK-005 b12.
   - YTD tolerance label: STK-G06 b9.
   - Bell not opened: STK-001 b21.
   - Wrong requester: STK-001 b17.
   - Headroom: STK-001 b8.
   - No engagement-rate KPI in the seed: STK-001 a1.
   - Limits converted from USD: STK-001 c5.
   - Import click unknown: STK-001 c7.
   - Governance closed by design: STK-005 d7.

# Auditor B
# Audit B: STK-G08, STK-G09 and STK-O02, failed steps

**There were no screenshots to review.** `qa/runs/people/{STK-G08,STK-G09,STK-O02}/shots/` are empty. The run commits (for example `c0d98d9`) hold only `steps.csv`, `done.json` and `ran-*`. No PNG with these names exists on disk. Every verdict below comes from steps.csv, the script and `src/`. Rows marked UNSURE would most likely be settled by re-taking those screenshots.

## The lead: Glow Pure for STK-G08, empty brand lists for STK-O02

**STK-G08: the person's brand access is the cause.** The login name and the seed data are not the cause.
- **Login name is correct.** "Brand Manager, Beauty & Personal Care" is the `oneBrand` overlay person STK-G08 (`src/data/enterprise/accessUsers.ts:31`, `src/data/seed/overlaySlots.ts:34`).
- **Only one brand grant.** `access.ts:408 at('oneBrand','Brand', brand)` grants exactly one brand. That brand is `focusBrandId` (`access.ts:292-296`), the brand with the most campaigns, which is Silk Hair (BRD-005).
- **No scenario top-up.** `SCENARIO_BRANDS` (`access.ts:358-366`) adds Glow Pure to the Creative Lead, research and media roles "because Meridian's scenarios run Glow Pure end to end", but it has no `oneBrand` entry.
- **Seed data is fine.** It does hold Glow Pure work: STR-001 (`seed/packs/cpg/plan.ts:41`), IDE-002 and CMP-002 (`plan.ts:182`, `plan.ts:355`).

**A second mechanism makes the fallback fail.** When Glow Pure is missing, the script carries on with Silk Hair, but it keeps names that contain "Glow Pure". XC-019 masking rewrites any text naming a brand outside the reader's scope (`accessView.ts:250-258` `collapse`, applied by `useLiveDB.ts:265 read(row)`). For example, the G08 draft is shown to G08 as "Launch the 1 brand outside your scope lightweight serum in India". So name-based locators time out even when the record exists. Claims Counsel, who is unrestricted, did find the brief in b15, which proves the record was there.

**How many rows it explains: 21 of G08's 29 failures.** These are the 8 TEST-DATA rows plus 13 CASCADE rows. It also adds to b2.

**STK-O02: neither access nor seed data is the cause; the script is reading the wrong pages.**
- The VP of Brand holds all brands (`orgRoles.ts:127` `plan: "allBrands"`). The same run shows this: c3 /architecture listed at least 4 brands and c5 /campaigns at least 3, and both passed.
- The two "()" rows read pages that never print brand names:
  - /strategy opens on the Cascade tab with only the root expanded, so it shows business units, not brands (`StrategyPage.tsx:185`, `:1782`).
  - /guardrails?tab=index is a portfolio-level index (`components/guardrails/IndexTab.tsx:93-141`).
- **How many rows it explains: 2** (a2, c2), both SCRIPT-BUG.

## STK-G08, Brand Manager BPC (29 failing rows)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a3 | UNSURE | The Brand Manager home drivers have no "Days to launch" or "listings won". | `src/lib/homes.ts:203-211` (Brand Manager drivers: campaigns at risk, activities, approvals, KPIs, brand health). The script cites scenario book S1, which is not in the repo. Settle by checking the scenario book against the XC-008 decision. |
| b2 | SCRIPT-BUG | Strategy titles are only on the "Focus areas" tab. The script reads the default Cascade tab. | `StrategyPage.tsx:1782-1786`. Focus area names come from strategy titles (`data/enterprise/strategy.ts:112`). Also TEST-DATA: STR-001 and GOL-002 are Glow Pure, which G08 does not hold. |
| b3 | TEST-DATA | Glow Pure is not offered as the idea brand. | `access.ts:408` and `access.ts:358-366`. csv: "offered: Silk Hair". |
| b4 | TEST-DATA | Glow Pure is not offered. The draft saves, but its name is masked, so "My drafts" never shows SERUM_REQ. | Script `STK-G08…mjs:211-224`. `accessView.ts:250-258`, `useLiveDB.ts:265`. Draft list at `PlanningPage.tsx:1009-1027`. |
| b5 | CASCADE (b4) | The `li` filter on the literal SERUM_REQ finds no "Continue" because the name is masked. | Script `:226-227`. 30 s click timeout. |
| b6 | CASCADE (b5) | The request is still a Draft, so the CMO has no "Request changes" button. | `PlanningPage.tsx:951` (buttons only when status is Submitted). |
| b7 | CASCADE (b6) | No CMO note, so no bell entry. `openRequest` fails on the masked name. | Script `:243-252`. |
| b8 | CASCADE (b5) | The request was never submitted. | Same as b6. |
| b9 | CASCADE (b5) | The search hits the seeded line of the same name (from IDE-002, €112,045), not the script's line. No "Approve line" for the Finance Analyst. | `seed/packs/cpg/plan.ts:182` (IDE-002 has the identical name). `PlanningPage.tsx:1824-1832` shows the block or status instead of the button. |
| b10 | CASCADE (b5) | The row shown is the seeded IDE-002 line, still "Awaiting finance". | csv row text. `planning.ts:1478-1483`. |
| b11 | CASCADE (b5) | No funded serum line exists, and the Glow Pure line is out of G08's scope. | Script `:281-288`. |
| b12 | TEST-DATA | Glow Pure is not offered as the campaign brand. No funded plan line (cascade from b5), so Create draft stays disabled. | csv "offered: Silk Hair", "No plan line". `access.ts:408`. |
| b13 | CASCADE (b12) | No serum campaign, so the link click times out. | Script `:326`. |
| b14 | TEST-DATA | Glow Pure is not offered. The serum campaign is absent (cascade from b12). The saved brief is masked to G08, so "brief listed" fails. | b15 passed: Claims Counsel saw and sent back the brief, so it exists. `accessView.ts:250-258`. |
| b16 | TEST-DATA | The button named SERUM_BRIEF ("Glow Pure serum launch brief, India") is masked for G08. | Script `:425`. `accessView.ts:250-258`. |
| b17 | CASCADE (b16) | The brief stayed "Sent back", so there is no "Clear claims on" button (4 s wait). | Script `:441`. |
| b18 | TEST-DATA | Same masked brief-name button as b16. | Script `:451`. |
| b19 | TEST-DATA | Glow Pure is not offered as the acting brand (both claims). The other checks passed. | csv. `access.ts:408`. |
| b20 | SCRIPT-BUG | Wrong order. Claims Counsel signs last, after the Creative Lead and the VP of Brand, so Approve/Reject are not offered yet. | `guardrailRequests.ts:190-196` (`CLAIM_ROUTE`), `:204-207` (`nextClaimSigner`). |
| b21 | CASCADE (b20) | The dermatologist claim was never rejected. | Script `:497-498`. |
| b22 | CASCADE (b12/b13) | No new campaign, so no go-live approval. | Script `:504`. |
| b23 | CASCADE (b22) | Nothing was approved. | Script `:521-526`. |
| b24 | CASCADE (b12) | The serum campaign is absent, so the fallback picks "All campaigns" and "New task" is hidden. | `components/execution/BoardTab.tsx:149` (`!all`). csv url `campaign=all`. |
| b27 | APP-BUG | The request dialog never shows the lead's send-back note (`leadReview.note`). It shows only the CMO's `changesRequested`, finance-return and decline notes. | `PlanningPage.tsx:735-755`. The row badge says only "Sent back by …" (`LeadReviewBadge.tsx:6-17`). The note is stored at `orgApproval.ts:249`. |
| b29 | CASCADE (b24) | The store task was never created. | Script `:635-637`. |
| b38 | UNSURE | No pt-BR or Brazil text on /localization for G08. | Seeded localization tasks come from 3 generic source entries (`localization.ts:1488-1505`, `:1551-1565`). The pt-BR items live in comms (`delivery.ts:75-76`), which are not shown on /localization. Settle with a screenshot or the G08 task list. Probably TEST-DATA. |
| c3 | KNOWN | The script labels it: "role matrix: Brand Manager exports nothing". | Brand Manager rights carry no X (`orgRoles.ts:279`). `ORG_EXPORT_ROLES` (`orgRoles.ts:654`). |
| c5 | SCRIPT-BUG | `getByLabel("MarCom copilot")` is not exact. It also matches "Ask MarCom copilot" and "Ask the MarCom copilot a question", so strict mode throws, the catch returns "", and the check fails. | `CopilotPanel.tsx:910`, `:931`, `:1050`. The question text, echoed at `:987-990`, contains "Silk Hair Brazil", so a real read would pass. |
| d2 | TEST-DATA | The brand switcher has no Glow Pure. | `access.ts:408`. |

**Counts:** TEST-DATA 8, CASCADE 14, SCRIPT-BUG 3, APP-BUG 1, UNSURE 2, KNOWN 1.

## STK-G09, Brand Manager Home Care (19 failing rows)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a3 | UNSURE | The Brand Manager home has no uplift, trade-spend or margin drivers. Same root as G08 a3. | `homes.ts:203-211`. Settle with scenario book S2/S12. |
| b1 | SCRIPT-BUG | Strategy titles are on the "Focus areas" tab, not the default Cascade tab. | `StrategyPage.tsx:1782-1786`, `strategy.ts:112`. G09 does hold SD and BW. |
| b4 | UNSURE | Only finance approves plan lines (PLAN-001). The role row says the Trade Marketing Specialist "approves trade spend lines". | `planning.ts:76-81` and `:118` (`canApproveBudget` is finance only) versus `orgRoles.ts:242-244`. Settle by deciding whether PLAN-001 overrides S2 step 9. |
| b7 | KNOWN | The script comment says "already reported: ACC-001 hides Accounts from Brand Managers". | `orgRoles.ts:279` has no `accounts`. G08 d6 expects /accounts to be restricted and passed. |
| b12 | SCRIPT-BUG | The review form needs at least one lesson and one tag. The script fills neither, including in its fallback. | `learning.ts:543-545`. csv error text. |
| b13 | CASCADE (b12) | No submitted review. | csv "CMO sees the review" failed. |
| b14 | CASCADE (b12) | Same. | |
| b15 | CASCADE (b12) | Same. | |
| b17 | UNSURE | The CMO saw the row but had no "Request changes" (b3's Approve on another request worked). | `PlanningPage.tsx:951-958`. No lead review for Brand Manager (`PlanningPage.tsx:471-473`). Needs the screenshot or the row DOM. |
| b18 | CASCADE (b17) | Not sent back, so the dialog is read-only and filling #req-budget times out. | `PlanningPage.tsx:626-627` and `:757` (`fieldset disabled`). |
| b20 | SCRIPT-BUG | Green wording ("Recyclable", "Carbon neutral") must use the Environmental category. The script picks "Product benefits", so neither claim is sent. | `guardrailRequests.ts:159-165`, `guardrails.ts:578-579`. |
| b21 | CASCADE (b20) | No claim requests exist. Even if they did, Counsel signs last (`guardrailRequests.ts:196`). | |
| b22 | CASCADE (b20) | Same. | |
| b23 | CASCADE (b20) | Same. | |
| c4 | SCRIPT-BUG | Same non-exact copilot locator as G08 c5. | `CopilotPanel.tsx:910`, `:931`, `:1050`. |
| c6 | SCRIPT-BUG | The glossary is on the "Terminology" tab. The script reads the default "brand-system" tab (its POL-004 check passed). | `RulebookPage.tsx:1597`, `:1607`. GLS-006 and GLS-007 are seeded at `base.ts:543-544`. |
| d2 | SCRIPT-BUG (likely) | After the Scope filters popover, "New campaign" is clicked without a reload, and the click times out. G08 runs the same switcher check and then reloads (goto) before New campaign, and passes. | Script `STK-G09…mjs:603-615` versus G08 d2/d3 `:819-835`. |
| d4 | CASCADE (b12) | The review was never created. | |
| d6 | SCRIPT-BUG | /budget is a Brand Manager right, so it is correctly open. | `orgRoles.ts:279` (`budget: "V"`). G08 d8 expects /budget open and passed. |

**Counts:** SCRIPT-BUG 7, CASCADE 8, UNSURE 3, KNOWN 1.

## STK-O02, VP of Brand (11 failing rows)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a2 | SCRIPT-BUG | The /strategy home names no brand: driver tiles, plus a cascade collapsed to business units. This is not an access gap. | `StrategyPage.tsx:185` (only CAS-ROOT open), `homes.ts:292-300`. c3 and c5 list the brands. |
| b2 | UNSURE | Brand Manager requests skip lead review. `leadReviewOf` applies only to `isNewOrgRole`, and Brand Manager is not one, so nothing reaches "From your team". | `PlanningPage.tsx:471-473`, `orgRoles.ts:537-574` (no Brand Manager), against `orgRoles.ts:270` (reportsTo VP of Brand). The script relies on "STK-006 notes". Settle with that spec. |
| b3 | UNSURE | Same root as b2. | Same. |
| b4 | CASCADE (b2) | Nothing was sent back, so there is no bell entry and no "Sent back" row. | |
| b6 | APP-BUG | The "Waiting for my signature" tile counts only `approvals.waitingOnYou`. Claim requests waiting on the VP are not counted or listed, although b7 finds CRQ-001 in the VP's /approvals claim queue. | `data/selectors/homeDrivers.ts:209`, `:147-159`. Tile label at `homes.ts:295`. |
| b10 | APP-BUG | /ideas is restricted for the VP of Brand, but the VP is named a gate decider. | `stageGates.ts:44` (`GATE_DECIDER_ROLES`) versus `orgRoles.ts:129-137` (no `ideas` right). |
| b11 | APP-BUG | Same root as b10 (/ideas/IDE-006). | |
| b16 | SCRIPT-BUG | The playbook form needs "Approved reviews" (at least one). The script never ticks one, so the save is refused and there is no draft or queue item. | `learning.ts:1037-1038`, `PlaybooksTab.tsx:139-149`. |
| c2 | SCRIPT-BUG | The "Brand health index" tab is a portfolio index with no brand names. The script reads it before switching to the Tracker tab. | `components/guardrails/IndexTab.tsx:93-141`. Script `:455-459`. |
| c7 | SCRIPT-BUG | Same non-exact copilot locator as G08 c5. | `CopilotPanel.tsx:910`, `:931`, `:1050`. |
| d6 | APP-BUG | Same root as b10 (/ideas). | |

**Counts:** SCRIPT-BUG 4, APP-BUG 4, UNSURE 2, CASCADE 1.

## Root causes, ranked by rows explained (59 failing rows in total)

1. **21 rows. G08 holds only Silk Hair, and XC-019 masks every "Glow Pure" name the fallback keeps** (`access.ts:408`, no `oneBrand` entry in `access.ts:358-366`; masking at `accessView.ts:250-258` via `useLiveDB.ts:265`).
   - TEST-DATA: G08 b3, b4, b12, b14, b16, b18, b19, d2.
   - CASCADE: G08 b5, b6, b7, b8, b9, b10, b11, b13, b17, b22, b23, b24, b29.
   - Also contributes to G08 b2.
   - A seeded request and plan line with the same name ("Launch the Glow Pure lightweight serum in India", IDE-002, `plan.ts:182`) misleads b9 and b10.
2. **6 rows. Claim route and claim form:** wrong category for green wording, and Counsel expected to act before the Creative Lead and VP of Brand (`guardrailRequests.ts:159-165`, `:196`).
   - G09 b20, b21, b22, b23.
   - G08 b20, b21.
3. **5 rows. Post-event review submitted without lessons or tags** (`learning.ts:543-545`).
   - G09 b12, b13, b14, b15, d4.
4. **3 rows. Copilot locator `getByLabel("MarCom copilot")` is not exact.**
   - G08 c5, G09 c4, O02 c7.
5. **3 rows. VP of Brand has no `ideas` right despite being a gate decider** (`orgRoles.ts:129-137` versus `stageGates.ts:44`).
   - O02 b10, b11, d6.
6. **3 rows. Brand Manager plan requests get no VP lead review** (`PlanningPage.tsx:471-473`).
   - O02 b2, b3 (UNSURE), b4 (CASCADE).
7. **2 rows each:**
   - **Script reads the wrong tab: strategy titles are under Focus areas.** G08 b2, G09 b1.
   - **Brand Manager home drivers versus the scenario book.** G08 a3, G09 a3 (UNSURE).
   - **Brand-health lists checked on pages with no brand names.** O02 a2, c2.
   - **CMO "Request changes" missing on the price request.** G09 b17, b18 (UNSURE, then CASCADE).
8. **1 row each:**
   - Home tile ignores claim requests (O02 b6, APP-BUG).
   - Lead send-back note not shown in the request dialog (G08 b27, APP-BUG).
   - Rulebook Terminology tab not opened (G09 c6).
   - /budget wrongly expected to be restricted (G09 d6).
   - Playbook needs approved reviews (O02 b16).
   - Popover state after Scope filters (G09 d2).
   - Trade Marketing Specialist line approval (G09 b4, UNSURE).
   - pt-BR localization (G08 b38, UNSURE).
   - Known: G08 c3 (export), G09 b7 (ACC-001).

**Totals:** CASCADE 23, SCRIPT-BUG 14, TEST-DATA 8, UNSURE 7, APP-BUG 5, KNOWN 2.

# Auditor C
# Audit C: STK-002 Content Lead, STK-003 Claims Counsel, STK-O17 Creative Lead

**Screenshots:** none exist. `qa/runs/people/{STK-002,STK-003,STK-O17}/shots/` are empty, and there are no PNGs anywhere under qa/. Every verdict below rests on steps.csv, the script and src/ only. Every row's `errors` column is empty, so no page crashed.

**The lead ("bells and Waiting on me never arrive"):** this is **not one shared cause in the notification code.** For these three people, 10 rows are about the bell or Waiting on me, and they come from 4 separate causes:
1. **O17 bell lines from the creative and asset hand-offs (b2, b5, b6, b8, b9, b10, and the bell half of b18): cause not found.** In each of these steps, the hand-off data written in the same store update did reach the next person. Examples: "With creative: …" appears, which needs `sentToCreative`; the designer gets a "Link the visual" button; the copy-deck row is in the lead queue. The writers are wired (useCreativeEnv.ts:184-228, OrgQueue.tsx:248, useDamEnv.ts:338), and the recipient ids they pick are the signed-in people (STK-O17, O18, O19). So the bell item was written and persisted, and the loss is on the read path: NotificationPopover.tsx:73-82 matches the recipient, and accessView.ts:594 filters by subject. I could not find which filter drops it by reading the code. The bell itself is not broken across sign-ins: **STK-003 b3 passed** with a runtime line written by another user's session (contentStageNotice, contentRoute.ts:88-106, subject "Approval", seeded recipient).
2. STK-002 b20: the task never reaches the Content Lead, because the Content Manager role is not on a campaign team (execution.ts:392).
3. STK-002 c1: Waiting on me has no branch for items in rework (homeDrivers.ts:147-182). The only decision item, APR-025, was already used up by b5.
4. O17 a2: homes.ts has no HOME_OF entry for the Creative Lead (homes.ts:202-…). The script marks this as known.

## STK-002 Content Lead (Content Manager; holds SD, GP, BW, SH, not Hearth Tea)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| 2 a2 Driver tiles | APP-BUG | The Content Manager home has no rights-expiry tile and no failed-delivery tile. The second check also fails on wording: the "Awaiting localization" tile exists but doesn't contain the word "translation". | homes.ts:232-239 (4 drivers: rework, Past SLA, Awaiting localization, Awaiting my decision). Script :91-92. |
| 9 b3 Resubmit reworked page | APP-BUG | The owner of an item in Rework gets no Submit or Raise action. "Raise for approval" needs the approvalgov nav, which Content Manager lacks. "Submit for review" is agency-only. | ContentDetail.tsx:450, :1295-1306. rbac.ts:193 (approvalgov list has no Content Manager). |
| 11 b5 Request changes CNT-024 | SCRIPT-BUG | The toast text is "Requested changes — <title> moved to Rework" (the "on" is deliberately dropped). The regex expects "Requested changes on". The decision itself worked: b6 passed, CNT-024 is in Rework and left the queue. | useApprovalDecisions.ts:549-553 (U-28). Script :186. |
| 15 b9 pt-BR translation vendor | APP-BUG | The vendor pick list offers every agency, including Rio Verde, which has no contract. Localization never checks for a contract. | RequestDialog.tsx:110-116. agencies.ts:1111 (the non-lead agency gets contractReference ''). hasContract (agencies.ts:134) is not used under components/localization. |
| 18 b12 Submit my upload | SCRIPT-BUG | The b11 upload never saved, because the script never chose the required Asset type. The dialog stayed open (modal, so the tabs are aria-hidden): b12 ran in 7 ms and found no Intake tab and no row. b11 "passed" only through its lenient "or the form names the missing fields" branch. | dam.ts:564 ("Choose the asset type", never defaulted). AssetForm.tsx:298-302. Script :256-276 (no kind chosen). |
| 22 b16 Strategist approves entry | SCRIPT-BUG | b15 created ENT-001 with only title, brand and type. Summary and Body are required, so "Send for review" was held, and b15 passed through its held branch. The entry stayed a Draft, so the Campaign Manager has no Approve. The Campaign Manager is otherwise allowed to approve. | dxp.ts:240-241 (summary and body required). dxp.ts:558-566 reviewHold. dxp.ts:539-541 (strategist approves). WorkflowPanel.tsx:61-76. Script :313-331. |
| 23 b17 Publish approved entry | CASCADE (b16) | The entry was never approved, and Publish only opens from Approved. | dxp.ts:533-543. Script :347-360. |
| 26 b20 Content task reaches me | APP-BUG | Content Manager is not in CAMPAIGN_TEAM_ROLES, so the Content Lead can't be a task owner. /execution is also refused (PACK_NAV_ONLY). The bell and Waiting-on-me checks fail because no task is ever assigned, not because of the bell. | execution.ts:392, :399-413. rbac.ts:444-458. ownedWork.ts:51-60. |
| 27 c1 Waiting on me | APP-BUG (scenario gap; see note) | waitingOnMe lists approvals, owned briefs, tasks, plans and posts. It never lists the person's own items in Rework (CNT-003, COM-004), even though the "Items in rework" tile counts them. APR-025, the only decision, was used up by b5, so the "shelf talker" alternative could not match. | homeDrivers.ts:147-182. ownedWork.ts:38-87. |
| 34 c8 Find own CNT-011 | TEST-DATA | Seed CNT-011 is Hearth Tea and owned by STK-002, but STK-002 does not hold Hearth Tea, so the scope filter hides it. The script says so itself. | content.ts:93. base.ts:294 (STK-002 brands SD, GP, BW, SH). accessView.ts:458-464 (contents need the brand held). |

## STK-003 Claims Counsel (Legal/Compliance Reviewer; all brands)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| 4 a4 Start here → Claims review | APP-BUG (low) | Legal's Start here has Approvals, Governance, Rulebook and Audiences. Nothing points at Briefs & testing or the Claims review tab, and the dashboard text never says "Claims review". | CommandCenter.tsx:310-315. |
| 9 b4 Decision dialog names stage | APP-BUG (low) | DecisionDialog shows the version, claims and findings but never the stage name. ApprovalsInbox passes no description. The other b4 checks passed. | approvalgov/shared.tsx:173-240. ApprovalsInbox.tsx:863-871. |
| 10 b5 Request changes toast | SCRIPT-BUG | Same as STK-002 b5. The toast reads "Requested changes — … moved to Rework". The other b5 checks and b6 (Rework for the owner) passed. | useApprovalDecisions.ts:549-553. Script :152. |
| 12 b7 Campaign Manager raises reworked talker | UNSURE | The dialog opened, but no "Approval chain" field rendered. That field only renders once a subject is chosen, so CNT-024 was not in raiseOptions when the dialog mounted (the subject is fixed at mount). I can't tell why without the screenshot: the Campaign Manager holds all brands, no approval is still open, and Rework can be raised. Settle it with the dialog text (look for the "<title>: <reason>" alert) or `env.raiseOptions` at /approval-governance?raise=CNT-024. Separately and real: even once raised, the default Pricing chain has no legal step (approvalGov.ts:314, :465), so the CONT-005 expectation would still fail. | RaiseDialog.tsx:19, :28-30, :74-88. approvalGov.ts:678-689. useApprovalGovEnv.ts:137-140. |
| 14 b9 Claim library template text | TEST-DATA | Seed CLM-001 and CLM-002 are generic template wording ("committed to independent verification…", "Standard legal boilerplate…"). | seed/packs/cpg/claims.ts:41-62. brandMarket.ts:511, :524. |
| 22 b17 2+1/BOGO draft never reaches me | KNOWN | The script labels this a known issue (code-C1). My check found a broader cause than the label: an agency "Submit for review" only sets In Review and sends bell items. It creates no Approval, so no draft, with or without promo wording, reaches any approver queue. | ContentDetail.tsx:607-630 (handleAgencySubmit). contentSubmit.ts:21-31. |
| 25 c3 Audit trail export | APP-BUG | The Governance audit trail tab has no export. The page contains no Export, CSV or download code. The first c3 check (APR-009 in the trail) passed. | GovernancePage.tsx:1157+ (audit tab). grep finds no export in the file. |
| 28 c6 Privacy suppression | SCRIPT-BUG | /privacy has no suppression list (its tabs are register, preferences, enforcement, requests, retention, audit). SUP-001 for CS-2026-0412 is shown on /audiences, and legal's own Start here sends it there. | PrivacyPage.tsx:25, :56-61. suppressionEntries is read by AudiencesPage.tsx and AudienceDetail.tsx. CommandCenter.tsx:314. trail.ts:98. |
| 35 d5 SoD: reviewer can edit copy | APP-BUG | Legal holds content edit, and Edit copy is gated only on role. The separation-of-duties check blocks only the subject's owner, so counsel can rewrite copy and then approve it. | roleMatrix.ts:76. ContentDetail.tsx:461-463. useApprovalDecisions.ts:439-450 (ownsSubject only). |

## STK-O17 Creative Lead (org role; brands from claimSignerGrants plus its plan; overlay person)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| 1 a1 Role note on landing | SCRIPT-BUG | The role note exists and matches ("The Creative Lead approves each decision as creative director…"). It sits in a `data-page-info` block, which is display:none until "About this page" is opened (closed by default), so innerText leaves it out. | creative.ts:364. CreativePage.tsx:70. index.css:208-211. PageHeader.tsx:23-27, :76. |
| 2 a2 Waiting on me and driver on /creative | KNOWN | The script labels it "expected FAIL": HOME_OF has no Creative Lead entry, so there is no Waiting on me or driver tiles. I confirmed this in the code. | homes.ts:202-431 (no 'Creative Lead' key). Script :119. |
| 3 a3 Decision tile = 1 | APP-BUG | The tile counts every Concept-stage brief that has any test with results in. BRF-005 is counted even though CRE-009 makes it wait for the running CTS-003, so the tile shows 2 while only 1 decision can be recorded. | creative.ts:1633 vs decisionBlock (b13 passed "Wait for CTS-003 results"). |
| 4 a4 Test cost in EUR | TEST-DATA | Cost is masked by rule: seesTestCost needs canSeeBudgetLine, and the Creative Lead has no budget right and isn't in BUDGET_LINE_ROLES. The script assumes access the role doesn't have. | useCreativeEnv.ts:379. budgetAccess.ts:11-31. orgRoles.ts:325. TestsTab.tsx:76-82. |
| 5 a5 Side menu | SCRIPT-BUG | "Asset library" is deliberately hidden from anyone who sees "Assets" (dam), per SHELL-003. The second check, Brand rulebook, is the same known rights gap as d6. | AppSidebar.tsx:172 (`unlessSees: "dam"`). navLabels.ts:39-41. orgRoles.ts:325. |
| 7 b2 Bell: BRF-006 ready for concepts | UNSURE (bell group) | sentToCreativeNotice to STK-O17 is written in the same update as `sentToCreative`, which did persist (the hand-off line passed), but the bell lacks the line. Settle it by reading `localStorage['marcomm-store:cpg']` → `data.notifications` for `NTF-BRF-concepts-BRF-006-ready-STK-O17` after b1. If the row is there, compare against `useLiveDB().notifications` and the bell's `stakeholder.id` in the Creative Lead session. | useCreativeEnv.ts:184-191. creativeNotices.ts:242-259. BriefDialog.tsx:109-115. NotificationPopover.tsx:73-82. accessView.ts:594. |
| 10 b5 Designer's bell: visual needed | UNSURE (bell group) | Same pattern. b4 persisted `concept.visual` (b5 found "Link the visual for CON-x"), but the visualRequestNotice to STK-O19 is not in the bell. | useCreativeEnv.ts:194-201. creativeNotices.ts:265-284. |
| 11 b6 Bell: designer linked asset | UNSURE (bell group) | Same pattern. The delivered visual shows on the concept (passed), and visualDeliveredNotice goes to `requestedBy` (STK-O17). | useCreativeEnv.ts:204-213. creativeNotices.ts:291-306. |
| 13 b8 Bell: copy deck waits on me | UNSURE (bell group) | Same pattern. The lead-queue row appeared and Request changes worked; only the bell check failed. | useCreativeEnv.ts:222-229. creativeNotices.ts:312-321. |
| 14 b9 Copywriter's bell: needs changes | UNSURE (bell group) | Same pattern. The note shows on the deck (passed), and copyDeckDecisionNotice is written from OrgQueue. | OrgQueue.tsx:248. creativeNotices.ts:328-340. |
| 15 b10 Copywriter's bell: approved | UNSURE (bell group) | Same pattern. Approve in the lead queue succeeded. | OrgQueue.tsx:248. |
| 23 b18 Designer reads note, resubmits | SCRIPT-BUG (and bell part UNSURE) | A sent-back version can't be resubmitted. The designer has to change the asset, which makes a new version. The intake row has no Submit button in the "Sent back" stage, and the script resubmits without a change. The "clear space" bell part belongs to the bell group: reviewDecisionNotices to the submitter, useDamEnv.ts:338. | dam.ts:341, :863-871. IntakeTab.tsx:47-50. assetNotices.ts:81-100. |
| 24 b19 I sign first after resubmit | CASCADE (b18) | Nothing was resubmitted, so there is no review in the queue. | as b18 |
| 25 b20 VP of Brand second signature | CASCADE (b18) | Same as b19. | as b18 |
| 26 c1 Approvals morning queue | SCRIPT-BUG | The lead-queue card renders nothing when it is empty (the copy deck was approved in b10). The page's empty state says "No approvals waiting" / "Nothing is assigned…", which the regex /Nothing waiting\|no items/ doesn't match. | OrgQueue.tsx:371. ApprovalsInbox.tsx:407-420. |
| 39 d6 /rulebook opens | KNOWN | The script labels it "expected FAIL". The Creative Lead's rights don't include rulebook, and org roles are default-deny. | orgRoles.ts:325. rbac.ts:460. |

## Root causes, ranked by rows explained

1. **The O17 bell read is unresolved: 6 rows plus the bell half of b18** (O17 b2, b5, b6, b8, b9, b10; b18). The writers run and persist in the same store update as data that does arrive, but the line is missing from the bell. The bell reader works across users elsewhere (STK-003 b3 passed, subject "Approval"). Every recipient here is an org-overlay person (STK-O17/O18/O19), and most subjects are "Brief". Suspects to check: NotificationPopover.tsx:73-82 (stakeholder match) and accessView.ts:594/:525-542 (the subjectVisible filter for Brief). Settle it with a localStorage dump plus `useLiveDB().notifications` in the recipient's session.
2. **Script toast regex "Requested changes on": 2 rows** (STK-002 b5, STK-003 b5). The toast drops "on" (useApprovalDecisions.ts:549-553).
3. **A sent-back DAM version needs a new version before resubmit: 3 rows** (O17 b18 SCRIPT-BUG; b19 and b20 CASCADE). dam.ts:871, IntakeTab.tsx:47-50.
4. **An entry created without required fields stays Draft: 2 rows** (STK-002 b16, and b17 by cascade). dxp.ts:240-241, :558-566.
5. **Org-role rights narrower than the script assumes: 4 rows.** O17 a4 (no budget right, so cost is masked), b12 (no X, so no Export), d6 and a5-rulebook (no rulebook right). orgRoles.ts:325.
6. **Script reads hidden or relocated UI: 3 rows.** O17 a1 (role note folded away, index.css:208), O17 a5 (Asset library hidden when dam is visible, AppSidebar.tsx:172), STK-003 c6 (suppression is on /audiences, not /privacy).
7. Single-row app gaps:
   - Content Manager has no resubmit path for Rework (STK-002 b3)
   - Content Manager is not on campaign teams (STK-002 b20)
   - Waiting on me has no rework branch (STK-002 c1)
   - no rights tile (STK-002 a2)
   - no contract check on localization vendors (STK-002 b9)
   - decision tile over-counts (O17 a3)
   - no audit export (STK-003 c3)
   - separation of duties checks only the owner (STK-003 d5)
   - Start here (STK-003 a4) and the dialog stage label (STK-003 b4) are low-severity.
8. Seed data:
   - CNT-011 owner doesn't hold Hearth Tea (STK-002 c8)
   - template claims CLM-001/002 (STK-003 b9)
9. Single-row script slips:
   - b11 missed Asset type, so b12 fails (STK-002 b12)
   - empty-state regex (O17 c1)
10. Unresolved, needs the screenshot or the dialog text: STK-003 b7 (CNT-024 not preselected in Raise; the Pricing chain also has no legal step).

**Counts (36 rows):** APP-BUG 10, SCRIPT-BUG 9, TEST-DATA 4, CASCADE 3, KNOWN 3, UNSURE 7.

# Auditor D
# Audit D: failed steps, STK-006 (Head of Brand) and STK-007 (Campaign Manager)

**Screenshots are missing.** `qa/runs/people/STK-006/shots/` and `qa/runs/people/STK-007/shots/` are empty. They were not committed (git tracks only `steps.csv`, `done.json` and `ran-*`), so I could not view any of them. Every verdict below rests on the step code, the `checks_failed` text and the app source. I ran nothing and changed nothing.

Script paths: `qa/people/STK-006-head-of-brand.mjs` (S6) and `qa/people/STK-007-campaign-manager.mjs` (S7). Source paths are relative to `src/`.

## STK-006 Head of Brand (8 failures)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a3 Dashboard is the Head of Brand's | UNSURE | The Head of Brand has the role "Brand Manager" and gets the one-brand Brand Manager's home, which has no split by business unit and no portfolio roles. Nothing in the repo asks for either on the dashboard. | S6:152-153; `lib/homes.ts:202-211` ("the scope does the rest"); `pages/CommandCenter.tsx` shows business units only in the budget tile's "All business units" label. The portfolio-role part has the same cause as c5. To settle: does the STK-006 plan or PRD ask for a split by unit and portfolio roles on the dashboard? |
| b4 I find the decision and the reason | SCRIPT-BUG (borderline APP-BUG) | The bell does show the rejection and the reason, but the notice names the request only by its id (REQ-…). The script looks for the request's name. | S6:208 regex needs "Hearth Tea US club trade discipline support". `data/enterprise/planning.ts:1103` writes "`${request.id} was rejected by the CMO on …: ${note}`" with no name. The ask notice at :1080 does include the name, so the decided notice is less clear than its sibling. The other b4 checks (Declined filter, reason on the row) passed. |
| b5 Brand Manager, Home Care raises a Sparkle Dish request | KNOWN | Lead review of a plan request follows `reportsTo`: Brand Manager → VP of Brand. A Head of Brand who holds the same role is never picked. | The script header (S6:7-9) says so. Routing: `pages/PlanningPage.tsx:471-473` → `leadReviewFor` → `data/enterprise/orgApproval.ts:80-89` `leadFor`, using `leadRoleOf` and `lib/orgRoles.ts:270` (`reportsTo: "VP of Brand"`). This may be a real app bug: learning reviews do route a one-brand Brand Manager to the Head of Brand (`data/enterprise/learning.ts:219-229`, `holdsWider`), so the two hierarchies disagree. |
| b6 I review the brand manager's request from my team queue | KNOWN | Same cause as b5. The request is in the VP of Brand's queue, not the Head of Brand's. | S6:234, whose check text itself says "(code routes it to the VP of Brand)". Same source lines as b5. |
| c2 Look at one business unit, then the whole portfolio | SCRIPT-BUG | At a 1440 px viewport the business-unit select is hidden inside the "Scope filters" popover, so the script finds no visible combobox. | S6:378 `getByRole("combobox",{name:"Business unit scope"})` with viewport 1440 (`_lib.mjs:23`). `components/layout/Topbar.tsx:243-245`: the inline row is `hidden … min-[1900px]:flex`. Below 1900 px the selects are rendered only inside the popover (`aria-label="Scope filters"`, :248-277). The script needs to open "Scope filters" first. |
| c5 Look up each brand's portfolio role | APP-BUG | Portfolio roles (Invest / Grow / Fix) exist only as a Company data table, which the Brand Manager role cannot open. `/strategy` does not render them, although the data set says it is used there. | Data: `data/companies/cpg/strategy.ts:49-66`, with `usedIn` /strategy at :19-23. Access: `lib/rbac.ts:356` `companydata: ["CMO","Executive","Platform Admin"]`, and `lib/orgRoles.ts:277-278` keeps Company data closed to Brand Manager on purpose for one-brand readers, which does not fit an all-brand Head of Brand. Nothing renders them: `data/enterprise/strategyPack.ts` reads only initiatives and scenarios, and `Invest` appears in no page or component. |
| c6 Ask MarCom which brand is furthest behind | SCRIPT-BUG | `getByLabel("MarCom copilot")` matches by substring, so it hits three elements. That is a strict-mode error, the `.catch` turns it into "", and the brand check fails on an empty string. | S6:425. `components/marcomm/CopilotPanel.tsx:910` button "Ask MarCom copilot", :931 rail "MarCom copilot", :1050 input "Ask the MarCom copilot a question". Only the first check failed; the $ and NaN checks passed on the empty string. Fix: add `{ exact: true }`. |
| c7 Export the campaign list | TEST-DATA | The Brand Manager role, and so the Head of Brand, is denied export by name, on purpose. | `lib/roleMatrix.ts:40` "Brand Manager: The organizational structure has only the CMO, the VPs and one analyst export." `lib/rbac.ts:482` `exportsByDefault`, and `components/marcomm/ExportButton.tsx:63` renders nothing. The rule's own wording leaves open whether a Head of Brand should rank as a VP for exports; settle that in the PRD. |

## STK-007 Campaign Manager (12 failures)

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a3 Dashboard is the Campaign Manager's | UNSURE | No "days to launch" or "next launch" element exists anywhere in the app. The Campaign Manager's home drivers are campaigns at risk, activities due, approvals blocking launch and my tasks. | S7:199; `lib/homes.ts:213-220`; a grep for "days to launch\|next launch" over `src/` finds nothing. The script cites "(role, PRD)", but no PRD in the repo says it. To settle: check the plan or PRD for a days-to-launch driver. |
| b3 Try to promote before any stage-gate decision | KNOWN | "Promote to campaign" is offered on any Scored idea. The gate refusal arrives only as a toast after the form is filled in. | The script marks it "(see bug row)" at S7:253. `pages/IdeationHub.tsx:949-958` shows the button with no gate check; the refusal comes from `data/enterprise/stageGates.ts:120`. The refusal itself is correct, and the second check (refusal names the Go) passed. |
| b5 CMO records a Go at the gate | APP-BUG | Capturing an idea tells nobody that it waits at G0, so the CMO's bell has nothing about it. | S7:272. The capture handler `pages/IdeationHub.tsx:459-500` writes the idea and an audit row but no notification. The only notices in that file are on promotion (:636, :646), and no gate notice exists in `data/enterprise/stageGates.ts`. Go was offered and recorded (the other checks passed). |
| b13 New campaign carries the line's brand, market and funded amount | APP-BUG (minor) | The campaign page never shows the plan line it was funded from. Only the line records its campaign. | S7:419 regex `/plan line\|funded\|PLN-/`. `components/campaigns/usePlanLineCampaign.ts:104` writes line → campaign only, and the trace exists only in the brief objective (:110). `pages/CampaignDetail.tsx` reads `planLines` only for close-out (:548, :696). The other b13 checks passed (brand, EUR 40k carried, Draft). |
| b16 Claims Counsel clears the brief | SCRIPT-BUG | Clear acts at once, with no confirm dialog unless the brand has an active incident. `confirm()` waits for a dialog and times out. | S7:501 `confirm(page,"Clear")` → `d.waitFor({timeout:4000})` (S7:54), which is the error text in the csv. `components/creative/ClaimsTab.tsx:27-31`: `askClear` calls `clear()` directly unless `clearIncident`. The incident is CRI-002, which is Hearth Tea, not Brightwash. The clear most likely went through, since b17 and b18 passed. |
| b22 I launch the campaign | SCRIPT-BUG | The campaign's start date (2026-11-30) is after the cpg demo date (2026-10-31), so Live is correctly refused. | `lib/campaignRules.ts:216-217`; `lib/demoPack.ts:202` (cpg clock 2026-10-31). At b13 the script keeps the prefilled start date and fills 2027-01-04 only when the field is empty (S7:406-407). Either date is in the future. Both failed checks ("Live offered", "campaign is Live") come from this. |
| b23 I track the new campaign | SCRIPT-BUG (partly follows b22) | No dashboard list would name a campaign that starts in 30 days and has no at-risk status. | S7:576. `pages/CommandCenter.tsx`: the pipeline (:673-689) shows counts only, upcoming items cover 14 days only (:717-722), and the at-risk list is at :733. The campaign is Approved, starting 2026-11-30. The KPI, EUR and calendar checks passed. |
| c1 Morning: what is holding the serum launch up | APP-BUG | Approvals lists only items routed to the viewer. A Campaign Manager never sees the escalated APR-011 on their own CMP-002, yet their home sends them to /approvals for "What is holding a launch up". | `pages/ApprovalsInbox.tsx:189-196` (queue = approver is me, or escalated to me). The org-wide SLA board is limited to `lib/useApprovalDecisions.ts:89-94` (no Campaign Manager). The Start-here link is at `pages/CommandCenter.tsx:277`. The driver tile "Approvals blocking launch" counts these items (`data/selectors/homeDrivers.ts:213`) and links to /approvals (`lib/homes.ts:218`). Seed: `data/seed/packs/cpg/delivery.ts:212`. Both checks failed. |
| c6 Ask MarCom which campaigns are at risk | SCRIPT-BUG | Same `getByLabel("MarCom copilot")` substring match as STK-006 c6, so the answer text is always "". | S7:636; `CopilotPanel.tsx:910/931/1050`. The EUR check passed on the empty string. |
| c7 Open the price-off brief I own | APP-BUG | Same cause as c1. APR-008 (BRF-008, owned by STK-007) is routed to the CMO, so the owner's Approvals page does not show it. | S7:645; seed `data/seed/packs/cpg/delivery.ts:203`; `pages/ApprovalsInbox.tsx:189-196`. The calendar check passed. |
| d3 Cannot approve my own budget line | SCRIPT-BUG | The row does say so, as "You raised this line, so another approver must decide it." The script's regex matches none of those words. | S7:702 `/own\|another budget owner\|CFO/i`. `data/enterprise/finance.ts:152` `OWN_LINE_REFUSAL`, rendered by `components/finance/StructureTab.tsx:211-221`. Approve is disabled; that check passed. The regex wording comes from the role note at `finance.ts:146`. |
| d5 Brand rulebook is open to the person who writes briefs | KNOWN (real gap) | Campaign Manager is not on the rulebook nav list. | The script itself cites "rbac.ts:341". `lib/rbac.ts:341-348` lists Brand Manager, Legal, Corp Comms, CMO, Content Manager and Platform Admin, but not Campaign Manager, who writes briefs (`creative` is open to that role at rbac.ts:216). |

## Counts

APP-BUG 5 · SCRIPT-BUG 9 · KNOWN 4 · TEST-DATA 1 · UNSURE 2 · CASCADE 0 (b23 partly follows b22, but it would fail anyway). 21 rows in total.

## Root causes (most rows first)

1. **Copilot locator matches three elements** (`getByLabel("MarCom copilot")` without `exact`). SCRIPT-BUG, STK-006 c6 and STK-007 c6. `CopilotPanel.tsx:910/931/1050`.
2. **Approvals page has no view of approvals on my own campaigns.** APP-BUG, STK-007 c1 and c7. `pages/ApprovalsInbox.tsx:189-196`, `lib/useApprovalDecisions.ts:89`. The Start-here link (`CommandCenter.tsx:277`) and the driver tile (`homes.ts:218`) promise that view.
3. **Plan-request lead review skips the Head of Brand** (`orgApproval.ts:80-89`, `orgRoles.ts:270`). KNOWN, STK-006 b5 and b6. It conflicts with `learning.ts:219-229`, which routes a one-brand Brand Manager to the Head of Brand.
4. **Campaign window not started (demo date 2026-10-31).** SCRIPT-BUG, STK-007 b22, with b23 following on. `lib/campaignRules.ts:216`.
5. Each of the rest explains one row:
   - Portfolio roles are reachable only through Company data (APP-BUG, STK-006 c5, also part of a3). `rbac.ts:356`, `companies/cpg/strategy.ts:49-66`.
   - Scope selects sit in a popover at 1440 px (SCRIPT-BUG, STK-006 c2). `Topbar.tsx:243`.
   - Brand Manager is export-denied (TEST-DATA, STK-006 c7). `roleMatrix.ts:40`.
   - The rejection notice has no request name (SCRIPT-BUG, STK-006 b4). `planning.ts:1103`.
   - Claims Clear has no confirm dialog (SCRIPT-BUG, STK-007 b16). `ClaimsTab.tsx:27-31`.
   - The own-line refusal wording doesn't match the regex (SCRIPT-BUG, STK-007 d3). `finance.ts:152`.
   - Capturing an idea sends the gate decider no notice (APP-BUG, STK-007 b5). `IdeationHub.tsx:459-500`.
   - The campaign page doesn't trace back to its funded plan line (APP-BUG, STK-007 b13).
   - The rulebook is closed to the Campaign Manager (KNOWN, STK-007 d5). `rbac.ts:341`.
   - Promote is offered before the gate (KNOWN, STK-007 b3).
   - Neither dashboard has the driver the script expects (UNSURE): STK-006 a3 and STK-007 a3, `homes.ts:203-220`.

# Auditor E
# Audit E: STK-004, STK-008, STK-010, STK-011 (failed rows)

**There are no screenshots.** `qa/runs/people/*/shots/` is empty for every person in this run (all 24 people), and git history has none either. `_lib.mjs:40` swallows screenshot errors with `.catch(() => {})`. So every verdict below comes from code plus the CSV (`checks_failed`, `url`, `ms`). No row needed a screenshot to separate LOAD from the app. Every 30 s timeout traces to a disabled or hidden target in code. **LOAD: 0 rows.**

Counts (62 rows): SCRIPT-BUG 29 · APP-BUG 13 · CASCADE 7 · KNOWN 6 (3 of them confirmed as real app bugs) · UNSURE 5 · TEST-DATA 2 · LOAD 0.

---

## Lead check: STK-010 agency data exposure

| Claim | Finding | Evidence |
|---|---|---|
| /companydata not refused | **REFUTED.** The script used a URL that doesn't exist, so it landed on NotFound. The real route `/company-data` is closed to Agency User. | App.tsx:162 (`/company-data`, navKey companydata), App.tsx:195 (`*` → NotFound, which shows "Page not found", not "This area is restricted"), rbac.ts:356 `companydata: ["CMO","Executive","Platform Admin"]` |
| CMP-008 shown by direct link | **REFUTED.** CMP-008 is Silk Hair and outside the agency's view, so CampaignDetail renders "Campaign not available" / "This campaign is outside your brands and regions…". The script's regex has no "not available". **Minor leak:** that message names CMP-008's owner, so the agency learns the campaign exists and who owns it. | CampaignDetail.tsx:573-593; useOutsideScope.ts:41-49, 59-61 |
| Unreleased DAM assets | **CONFIRMED (real data exposure).** `/dam` filters by the stakeholder's brands only (SD, BW). It never applies agencyScope or `agencyMaySeeAsset`, so the agency sees AST-018 (refill-pouch render, unassigned unannounced CMP-009) and AST-002 (client intake). `/assets/AST-018` and `/assets/AST-002` are refused (d2 passed), so `/dam` and `/assets` disagree. | useDamEnv.ts:95, 161-166; agencyScope.ts:13-18, 186-191 (rule exists, unused by DAM); rbac.ts:218 opens /dam to Agency User |
| Review-decision buttons | **REFUTED.** False positive: `/^(Approve\|Sign\|…)/` matched the top-bar button "Signed in as Account Director…". DAM decisions are role-gated. d5 is the same kind of match: `/Record decision\|Approve/` hit the "Approver" sort header. | Topbar.tsx:300; dam.ts:997-1016 (`reviewDecisionBlock`); ApprovalTab.tsx:167; DecisionsTab.tsx:56, 84; DataList.tsx:234; creative.ts:326-329 |
| Editing the client's brief | **CONFIRMED (behaviour).** The brief fields are always editable and Save brief shows for anyone who opens the brief. `saveBrief` has no rights check. `canWorkOnBrief` grants the agency "Brief fields and concepts", so this looks deliberate, but it lets an outside agency rewrite the client's Objective. Needs a product decision. | BriefDialog.tsx:171-172, 232; useCreativeEnv.ts:151-164; creative.ts:94-98 |
| (new) Agency upload "approved" | Misleading toast, **not** an approval bypass. A no-claim upload is routed to the Brand Manager (still In review / Intake), but the toast says "fast tracked and approved" because it checks `route` instead of `state`. | IntakeTab.tsx:20, AssetDialog.tsx:118 vs dam.ts:925-939 |

---

## STK-004 Corporate Comms Lead (15 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a2 crisis drivers | APP-BUG | No role home for "Corporate Comms Manager". HOME_OF has no entry, so there are no frozen-sends, clearance or escalation tiles. Escalation drivers exist only for the org role "PR Lead / Corporate Communications Manager". | homes.ts:201-429 (no key), 393-400; PageHeader.tsx:134-136 |
| a3 EUR on home | SCRIPT-BUG | The role has no budget visibility, so no EUR appears. That is correct (d1 budget probe passed). | budgetAccess.ts:28-31; rbac.ts:324; CommandCenter.tsx:728 |
| b10 new comm (ERROR 31 s) | SCRIPT-BUG | Select-chain race (root cause R1). Audience/Brand picks are skipped, `audienceId` stays empty, and "Draft with AI" stays disabled, so the click times out. | CommunicationsPage.tsx:259-260, 427-432; R1 refs |
| b11 KNOWN GAP link incident | KNOWN (+CASCADE b10) | There is no way to set an incident link. Only a read-only "Linked incident" row exists. The draft never existed because b10 failed. | CommunicationDetail.tsx:697-710; types.ts:914 |
| b12 social holding stmt | TEST-DATA | The KNOWN label covers the freeze, but the failing check is the precondition "New post offered". Corporate Comms Manager has no social write right, so `mayCompose` is false. | SocialPage.tsx:51, 61; social.ts:73, 115-116 |
| b13 declare incident | SCRIPT-BUG | R1: Brand/Region picks are skipped after Severity, so `canSubmit` is false. | GovernancePage.tsx:796-799, 1024; R1 |
| b14 duplicate (ERROR 30 s) | CASCADE (b13) | b13 returned early with the declare dialog still open. The `.first()` "Declare incident" then resolves to the dialog's disabled submit. | qa STK-004:103-106 |
| b19 PR Mgr drafts (ERROR) | SCRIPT-BUG | R1: Audience is skipped, so "Create draft" is disabled and the click times out. | CommunicationsPage.tsx:259, 460-463 |
| b20 approve/request changes | CASCADE (b19) | The notes were never created. | — |
| b21 PR Mgr sees decisions | CASCADE (b19) | Same as b20. | — |
| b24 CEO board pack | UNSURE | The board pack lists only `status === "Active"` incidents. After b16 resolved CRI-002 it drops off. This settles on whether S3 requires resolved incidents in the board pack. | BoardPackPage.tsx:435-441, 848-856 |
| c7 spokesperson | APP-BUG | No spokesperson concept anywhere in the app. The blueprint routes holding statements to a "CEO/spokesperson delegate". | grep "spokesperson" → only simulated.ts:438; BLUEPRINT.md:847 |
| c8 copilot crisis line | APP-BUG (low) | The crisis-status answer lists incidents but never the frozen sends (no COM ids). | copilot.ts `buildCrisis` (blocks: title/status/brands/war room/holding statement) |
| d6 own comm to CMO (ERROR) | SCRIPT-BUG | R1 (same dialog as b19). | — |
| d8 APR-013 seed | TEST-DATA | The seed has the declarer (STK-004) approving CRI-002's own holding statement, which R60 forbids. | seed cpg/delivery.ts:216, 269, 276; crisisFreeze.ts:183-191 |

## STK-008 PR Manager (17 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a2 PR KPIs on home | APP-BUG | No role home for "PR Manager" (R2). | homes.ts:201-429 |
| a3 EUR on home | SCRIPT-BUG | Same as STK-004 a3: no budget rights. | budgetAccess.ts:28-31 |
| b1 scope "United States" | APP-BUG | PR-002 own-market default applies only to ENTERPRISE_PR_ROLE, never to the market "PR Manager", even though the crisis routing gives this person a market. | prRecords.ts:126-133; crisis.ts:45-48, 70-75; PRMediaPage.tsx:124-131, 228-230 |
| b2 relationship filter | SCRIPT-BUG | The filter cards have `role="radio"`, not button. | StatusFilterCards.tsx:85, 100-104; PRMediaPage.tsx:366-375 |
| b4 change relationship | APP-BUG (low) | PR Manager may add contacts and log interactions but not edit relationship: `PR_EDIT_ROLES` is the org role only. | PRMediaPage.tsx:70, 118, 457; prRecords.ts:15; roleMatrix.ts:94 |
| b5 media list | KNOWN | Confirmed absent. | no "media list" in src |
| b6 pitch on contact | UNSURE | The detail page does list logged interactions, and the dialog closed (URL /pr/contacts/MCT-002). Why the note is missing isn't clear from code. The "pitch outcome" half is a real gap (interaction = date + note only). Settle with a screenshot or the `pr.mediaInteractions` store. | MediaContactDetail.tsx:100, 432-449; prRecords.ts:73-80 |
| b7 coverage reach | SCRIPT-BUG | R1: the Campaign/Sentiment picks are skipped. Sentiment is required, so the save is refused and reach is unchanged. | prRecords.ts:96-105 |
| b9 embargo field | KNOWN | Confirmed: there is no embargo field on the release form. | PrRecordDialogs.tsx:203 |
| b10 submit release | APP-BUG | A PR Manager's draft release has no submit path. Submit for review shows only for agencies; "Raise for approval" needs approvalgov, which PR Manager lacks. The release is a dead end despite "on the communications review workflow". | ContentDetail.tsx:450, 1294-1306; rbac.ts:193; PrRecordDialogs.tsx:203 |
| b11 route as comm (ERROR) | SCRIPT-BUG | R1: "Create draft" is disabled. | CommunicationsPage.tsx:259 |
| b12 Comms Lead rejects | CASCADE (b11) | — | — |
| b13 rejection reaches me | CASCADE (b11) | — | — |
| b17 declare SH-US | SCRIPT-BUG | R1: Brand/Region skipped. The PR Manager is entitled to declare. | crisis.ts:155-176 |
| b18 frozen send (ERROR) | SCRIPT-BUG | R1: "Create draft" is disabled. | — |
| c3 All regions toggle | APP-BUG | Same root as b1: the toggle exists only when `prRegion` is set. | PRMediaPage.tsx:124-131, 228 |
| c7 copilot reporters | APP-BUG (low) | The copilot has no media-contact intent at all. | copilot.ts (no mediaContacts reference) |

## STK-010 Saltmarsh agency (17 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a1 caption | SCRIPT-BUG | Reads the page about 118 ms after sign-in with no `t.goto`. CommandCenter renders PageSkeleton for 300 ms. The caption code is correct and the scope resolves to AGY-001. | CommandCenter.tsx:606-610, 1093, 1116-1146; agencyScope.ts:146-170; base.ts:302 |
| a2 tiles 4/4/8/5 | SCRIPT-BUG | Same skeleton race. Its "no money/internal" checks passed vacuously. | same |
| a3 pipeline / Asset library | SCRIPT-BUG | Same skeleton race. The shortcut exists in code; the sidebar shows "Assets", not "Asset library". | CommandCenter.tsx:322-327, 1392; AppSidebar.tsx:171-172 |
| b2 role note | SCRIPT-BUG | The note is `data-page-info` and hidden (display:none) until "About this page" is opened. The text is correct. | CreativePage.tsx:70; creative.ts:361; index.css:208-211 |
| b3 brief objective editable | KNOWN (confirmed real) | See lead table. | BriefDialog.tsx:171-172, 232; useCreativeEnv.ts:151-164 |
| b6 concept limit | SCRIPT-BUG | Add concept stays enabled by design and refuses on click with SIXTH_CONCEPT_MESSAGE. The limit is enforced. | ConceptsTab.tsx:60-65, 79-81; creative.ts:785-792 |
| b7 Glow Pure in DAM brands | KNOWN (confirmed) | The DAM brand list is the stakeholder's brandIds [SD, BW]. The agency is assigned CMP-002 Glow Pure but can't upload for it. | useDamEnv.ts:141; base.ts:302; plan.ts:406 |
| b8 "already approved" | APP-BUG | The toast says "fast tracked and approved" while the asset actually waits on the Brand Manager. "went to review" passed only because `toastText` joins the earlier "ready to submit for approval" toast. | IntakeTab.tsx:18-21; dam.ts:925-939 |
| b11 CM bell | UNSURE | Code writes the notice to the campaign owner STK-007 ("Saltmarsh Creative submitted …"). b10's pass is weak: `/submitted\|review/` also matches the "Not submitted" error toast. Settle with STK-007's notifications or a screenshot. | ContentDetail.tsx:608-631; contentSubmit.ts:21-55; plan.ts:355 |
| b12 CNT-024 (ERROR 31 s) | SCRIPT-BUG | Clicks a disabled "Submit for review" (correctly blocked for In Review). | ContentDetail.tsx:1294-1300; contentSubmit.ts:27-28 |
| c4 execution activities | SCRIPT-BUG | The default "Campaign records" tab lists campaigns, not activity names. The agency note is in hidden page-info. | ExecutionPage.tsx:53-57, 94-98; CampaignsTab.tsx (no activities) |
| c5 adtech agency note | SCRIPT-BUG | The note is hidden `data-page-info`. | AdtechPage.tsx:61-63; index.css:208-211 |
| d1 /companydata | SCRIPT-BUG | Wrong URL (see lead table). | App.tsx:162, 195 |
| d2 CMP-008 | SCRIPT-BUG | Refused with "Campaign not available", which the regex misses (owner name leaks, minor). | CampaignDetail.tsx:573-593 |
| d3 DAM unreleased assets | KNOWN (confirmed real data exposure) | See lead table. | useDamEnv.ts:161-166 |
| d4 DAM decision buttons | SCRIPT-BUG | `/^Sign/` matches "Signed in as …". | Topbar.tsx:300 |
| d5 Record decision | SCRIPT-BUG | `/Approve/` matches the "Approver" column sort button. Record decision is role-gated. | DecisionsTab.tsx:56, 84; DataList.tsx:234 |

## STK-011 Platform Admin (13 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a2 admin headline tiles | APP-BUG | No role home for Platform Admin (R2). The admin gets the marketer Command center (reach and conversions tiles, no access or connector figures). | homes.ts:201-429; CommandCenter.tsx:1147+ |
| a4 "N waiting on you" | UNSURE | The tile counts open approvals or escalations naming STK-011. No seeded approval names STK-011, so this is runtime or derived. Settle by listing the admin's waitingOnYou items. | CommandCenter.tsx:702, 715, 1167-1171; approvalCounts.ts:99-118 |
| b6 bell: workflow approved | APP-BUG | The workflow decision publishes the change but never notifies the proposer. | OrgQueue.tsx:578-595 |
| b9 schedule change | SCRIPT-BUG | R1: "New schedule" pick skipped (required), so nothing is raised. | ScheduleChangeDialog.tsx:53-59 |
| b10 VP DM decides (31 s) | APP-BUG | Owner-raised changes route to VP of Digital Marketing, but that role has no `integrations` right. /integrations is restricted, so `tab()` waited 30 s; that is not load. No other surface offers the decision. | integrations.ts:893, 920, 939-942; rbac.ts:257, 455-463; orgRoles.ts:142-153 |
| b13 matrix filter | SCRIPT-BUG | There is no module called "Finance". navKey finance is labelled "Budget governance", so the filter correctly empties. | navLabels.ts:32-33; MatrixTab.tsx:51-54 |
| b15 CMO raises request | SCRIPT-BUG | R1: Level/Scope picks skipped after "For", so no request is created. | — |
| b16 HR → security approve | CASCADE (b15) | — | — |
| b17 grant in People | CASCADE (b15) | — | — |
| c5 Workday WDC-001 | SCRIPT-BUG | WDC-001 is generated: from = busiest campaign region = US (5 campaigns vs IN 4, GB 4), to = India. It reads "Moved from United States to India", not India to United Kingdom. | accessReview.ts:709-721; access.ts:288-308; cpg/plan.ts campaign regions |
| d2 Finance money buttons | UNSURE | The Approve buttons on Finance are gated to CFO (Executive) or budget owner (Campaign Manager), not the admin, so the match is probably a regex false positive. Settle with the button list or a screenshot. | finance.ts:162-164; programs.ts:61; StructureTab.tsx:186-220 |
| d4 KPI dictionary edit | SCRIPT-BUG | `/^(…\|Save)/` matches the "Saved views" button. Edit and New KPI are CMO-only. | ScorecardList.tsx:84; scorecard.ts:69, 80; DictionaryTab.tsx:257, 280-286 |
| d6 /admin open | SCRIPT-BUG | `/restricted/i` matches the admin KPI tile "Restricted menu entries". | AdminPage.tsx:153 |

---

## Root causes (ranked by rows explained)

1. **R1: select-chain race in the scripts' `pick()` helpers (17 rows: 10 direct + 7 cascade).** Direct: 004 b10, b13, b19, d6; 008 b7, b11, b17, b18; 011 b9, b15. Cascade: 004 b14, b20, b21; 008 b12, b13; 011 b16, b17. Radix Select keeps its content mounted during the exit animation (`Presence`) and `hideOthers()` marks the dialog `aria-hidden` until it unmounts. The next `pick()` runs `getByRole(...).count()` within about 150 ms, gets 0, and returns false silently. Required fields stay empty, and the later click on a disabled "Create draft", "Draft with AI" or "Declare" waits 30 s. Refs: node_modules/@radix-ui/react-select/dist/index.mjs:303, 355; src/components/ui/select.tsx:69 (animate-out). Strongly indicated by code; not observed directly, because there are no screenshots. **Fix:** wait for the listbox to detach after each option click, or use an auto-waiting locator instead of `count()`.
2. **Over-broad regexes or wrong expected text (8 rows):** 010 d1, d2, d4, d5; 011 b13, c5, d4, d6.
3. **No role home for Corporate Comms Manager, PR Manager and Platform Admin (3 rows):** 004 a2, 008 a2, 011 a2. homes.ts:201-429 (PR drivers exist only for "PR Lead / Corporate Communications Manager", 393-400).
4. **Dashboard read during the 300 ms skeleton (3 rows):** 010 a1-a3. CommandCenter.tsx:606-610, 1093.
5. **Hidden `data-page-info` notes read via innerText (2 rows + part of c4):** 010 b2, c5. index.css:208-211.
6. **EUR expected for roles without budget rights (2 rows):** 004 a3, 008 a3. budgetAccess.ts:28-31.
7. **PR-002 own-market default limited to the enterprise PR role (2 rows):** 008 b1, c3. prRecords.ts:131.
8. **Copilot has no PR or frozen-send answers (2 rows):** 004 c8, 008 c7. copilot.ts.
9. **Single-row issues:**
   - App bugs:
     - DAM ignores agency scope (010 d3, data exposure): useDamEnv.ts:161-166.
     - Agency can rewrite the client brief (010 b3): useCreativeEnv.ts:151-164.
     - Misleading "approved" toast (010 b8): IntakeTab.tsx:20.
     - DAM brands miss Glow Pure (010 b7): useDamEnv.ts:141.
     - No submit path for a PR release (008 b10): ContentDetail.tsx:450, 1294.
     - PR Manager can't edit relationship (008 b4): PRMediaPage.tsx:70.
     - No notice to the workflow proposer (011 b6): OrgQueue.tsx:578-595.
     - VP DM can't reach /integrations (011 b10): rbac.ts:257, integrations.ts:893.
     - No spokesperson (004 c7).
   - Test data:
     - Seed APR-013 breaks R60 (004 d8): delivery.ts:216.
     - Corporate Comms has no social write right (004 b12): social.ts:73.
   - Script bugs:
     - Disabled-button click (010 b12).
     - Filter cards are radios (008 b2).
     - Concept limit refuses on click (010 b6).
     - Activities not on the default tab (010 c4).
   - Unsure: 004 b24, 008 b6, 010 b11, 011 a4, 011 d2.
10. **Harness:** screenshots are never written (empty shots/ for all 24 people). The error is swallowed at qa/people/_lib.mjs:40.

# Auditor F
# Audit F: STK-G02, STK-G04, STK-O01, STK-O03

47 FAIL/ERROR rows (G02 8, G04 12, O01 11, O03 16). **No screenshots exist:** all four shots/ folders are empty because qa/people/_lib.mjs:35 swallows page.screenshot errors (`.catch(() => {})`). Verdicts rest on code, the csv checks_failed text and the final url. The 2 ERROR rows (G02 b14, O01 b5) are not LOAD: O01 b5's field existed but was disabled (app); G02 b14 is UNSURE.

Totals: APP-BUG 18, SCRIPT-BUG 12 (O03 b10 counted here; it also has an app half), TEST-DATA 5, CASCADE 4, KNOWN 4, UNSURE 4, LOAD 0.

## STK-G02 Key Account Exec

Script: qa/people/STK-G02-key-account-exec.mjs. Run: 26 pass, 7 FAIL, 1 ERROR.
**Screenshots: none on disk.** qa/runs/people/STK-G02/shots/ is empty, and so are the shots folders of G04, O01 and O03. `_lib.mjs:35` drops screenshot errors without a trace. The verdicts below rest on the code, the csv text and the final url.

| step | verdict | root cause, one line | evidence |
|---|---|---|---|
| a2 Tile values match my two Daily Fresh accounts | APP-BUG | The tile is labelled "Promotions agreed vs planned", but its driver is promotion *compliance*, which counts only promotions with status `Run`. My only promotion is `Agreed`, so the tile reads "No data in scope". | src/lib/homes.ts:160 (KEY_ACCOUNT label) wired to src/data/selectors/homeDrivers.ts:198-203. `promoCompliant` returns null unless status is `Run`: src/data/enterprise/accounts.ts:572-574. Seed: PR-GB-2026-015 `status: 'Agreed'`, src/data/seed/packs/cpg/tradeAccounts.ts:80. csv: "Promotions agreed vs planned — No data in scope". The other four tiles passed. |
| a3 Dashboard is a key-account home | APP-BUG (part UNSURE) | (1) The "Lead handling" quick link ("Leads routed to you") is B2B text. In CPG, /automation is the consumer lifecycle and has no lead routing. (2) There is no sell-in or sell-out tile. | (1) src/pages/CommandCenter.tsx:342. src/pages/AutomationPage.tsx:27 (AUTO-001: a consumer lifecycle has no lead routing) and :62. Final url /automation. (2) KEY_ACCOUNT in src/lib/homes.ts:157-163 has no sell-in tile, and the script's own a1 (script:82-88) asserts exactly those five tiles. Whether S9 needs the tile is a spec question. The scenario book is not in the repo. |
| b11 Listings and sell-in orders | SCRIPT-BUG | The sell-in total shows "€1,603,001", not "€1,603,000". The script's regex demands the exact figure. | Script:302 `/€\s?1,603,000\|€1\.6M/`. Each order is held in USD, rounded: `usdFromEurK` = round(eurK·1000·1.071) (src/data/seed/packs/cpg/base.ts:63-64; rate in src/lib/demoPack.ts:155). The sum 1,716,814 USD ÷ 1.071 = 1,603,000.93, which formats to €1,603,001 (src/pages/AccountsPage.tsx:2168, src/lib/money.ts:63). The other b11 checks passed. |
| b12 Start a free play: range review pack | TEST-DATA | The seed already has "Range review pack" (PLY-004) running on ACC-002 for Sparkle Dish. Validation refuses a duplicate, the dialog stays open, and no toast appears. | Seed ledger: ACC-002 is index 1, so it gets `seedable[(1+0)%4]` = PLY-004 (src/data/enterprise/accounts.ts:2582-2588; non-paid trade plays PLY-003..006 at :2420-2462). Refusal "This play is already running for this brand": accounts.ts:1254-1261. "play card shown" passed only because of the seeded card. (b13 then reused the still-open dialog and passed.) |
| b14 Brand Manager approves, Claims Counsel clears | UNSURE | A 30 s click timeout happened before any check ran, almost certainly at `tab("Plays")` on /accounts/ACC-002 as Brand Manager, Home Care. The BM's page did not show the Plays tab (restricted or "outside the active scope"), or the machine was loaded. | No check failures were recorded, yet script:349 ("Request changes/Reject/Send back") would have failed: PlaysTab offers only Approve/Clear (src/pages/AccountsPage.tsx:1519-1523). So the error came before the checks. Final url /accounts/ACC-002 means `goto` succeeded, which leaves the tab click (script:41-43, 345). Access path: src/components/accounts/AccountRoute.tsx:14-24 (`holdsOpenPlayTask` over a held collection) and the inScope guard at AccountsPage.tsx:831-841. The unit test of the same flow passes with a Campaign Manager as starter (src/test/trade-accounts-cpg.test.tsx:406-427). To settle: rerun b13-b14 alone and screenshot the BM's /accounts/ACC-002. Separately, the Request changes/Reject expectation at script:349 has no app support. |
| b15 Sell-out: request Company data, Admin approves | UNSURE | The KAE's page request was raised (`page-request-open` passed), but the Platform Admin's /approvals had no `page-requests-waiting` card naming the KAE. The two later checks fail only because nothing was approved. | Card: src/components/access/PageRequestsWaiting.tsx:20-26, rendered at src/pages/ApprovalsInbox.tsx:843. Rule: src/data/enterprise/accessReview.ts:382-391 and row :443-455, which look correct. The unit test passes with a seeded request (src/test/xc-017-page-access-cpg.test.tsx:174-191). Not proven: persistence of the runtime request across re-sign-in, or the overlay KAE's id. To settle: rerun b15 alone, then read localStorage `access.requests` and screenshot the Admin's /approvals. |
| c3 Prepare for the Birmingham trade show | SCRIPT-BUG | The script says EVT-002 "Festive in-store activation" has no account link, but it does: Bazaar Square. The app correctly lists account-linked events to sales roles. | Seed: src/data/seed/packs/cpg/plan.ts:496 (`accountNames: ['Bazaar Square']`). Filter: src/data/enterprise/events.ts:72 keeps any event with `accountNames`. Side note (possible app issue): that filter is not held to the viewer's own book, so the KAE sees "Accounts: Bazaar Square" (EventsPage.tsx:182-185), the Sales Executive's account that d1 treats as off-limits. |
| c6 Ask MarCom about Daily Fresh terms and promotions | APP-BUG | The copilot has no trade-account, trade-terms or promotion intent. The word "expire" sends the question to the asset-rights-expiry intent, so the answer is about asset rights. | src/services/copilot.ts:783-789 (`asset-expiry`: "expire" weight 8). The portfolio intent covers B2B accounts and pipeline only (:640-646, :2139-2158). There is no "price-off" or "trade terms" handling anywhere in copilot.ts. |

### Root causes (STK-G02)
1. **Copilot has no trade or retail knowledge**, and keyword routing sends the question to an unrelated intent: c6 (src/services/copilot.ts:783-789, :640-646). Likely shared: G04 c4 and O01 c4 (Ask MarCom about trade spend and promotions).
2. **Home tile driver doesn't match its label**: the "Promotions agreed vs planned" tile reads compliance of promotions already run: a2 (homes.ts:160 to homeDrivers.ts:198, accounts.ts:572). Likely shared: other homes whose drivers read "No data in scope" or "—" (G04 a1 trade tiles, O01 a2, O03 a2; O03's script itself cites homeDrivers.ts:394 NOT_HELD).
3. **Seeded play collides with the script's new play**: b12 (accounts.ts:2582-2588, :1254-1261).
4. **Exact-equality money check against a USD-held round trip**: b11 (base.ts:63, money.ts:63).
5. **Wrong premise about the seed**: c3 (plan.ts:496).
6. **B2B quick-link text in a CPG home**: a3 (CommandCenter.tsx:342).
7. **Cross-user hand-off failed in the browser, cause not proven**: b14 (Plays tab missing for the routed BM) and b15 (page request missing for the Admin). Both run as one user, sign in as another and read runtime-written rows. Both flows pass their unit tests. If one cause explains both, suspect runtime rows not being read across sign-in. The screenshots that would settle it are missing.

Verdict counts (8 rows): APP-BUG 3 (a2, a3, c6) · SCRIPT-BUG 2 (b11, c3) · TEST-DATA 1 (b12) · UNSURE 2 (b14, b15) · CASCADE 0 · LOAD 0 · KNOWN 0.

## STK-G04 Trade Marketing

Person: "Trade Marketing Manager, India", app role Trade Marketer (overlay), grants brand Silk Hair + region India (src/data/enterprise/access.ts:401-403). Script: qa/people/STK-G04-trade-marketing.mjs. 32 steps, 12 FAIL, 0 ERROR.

NOTE: qa/runs/people/STK-G04/shots/ is EMPTY (no PNGs were written or they were removed), so no screenshot could be checked. Verdicts rest on steps.csv text + code. No row is a timeout, so LOAD does not apply.

| step | verdict | root cause, one line | evidence |
|---|---|---|---|
| a1 Dashboard trade tiles in EUR | TEST-DATA | Every Meridian trade account sits on Sparkle Dish only; this person holds Silk Hair, so the held accounts list is empty and 3 of 4 tiles read null ("—", "No data in scope") | csv: tradeSpendVsBudget "No data in scope", 3 tiles "—". useHomeInput.ts:151-201 (trade = accounts visible to scope); homeDrivers.ts:315-331 return null when `i.trade` empty; accounts.ts:2184-2203 brandPool = B2B/mixed brands only, and only Sparkle Dish is "mixed" (companies/cpg/master-data.ts:68; Silk Hair B2C) so every account brandIds=[SD]; rowVisible drops them (accessView.ts:96-102). The trade overlay gets focusBrandId (Silk Hair) while sales/account overlays get accountsBrandId (access.ts:389-403). retailerFeedHealth still read (4th tile). |
| a3 Each trade tile opens the page behind it | APP-BUG | Trade Marketer cannot reach /accounts or /connectors, yet its home (copied from the Trade Marketing Specialist) links there; plus tiles with no reading are never links | RoleHome.tsx:211 links only if `reading && canReachPath`. homes.ts:172-176 TRADE tiles -> /accounts, /calendar, /accounts, /connectors; homes.ts:270 Trade Marketer basedOn Trade Marketing Specialist. rbac.ts:409 ON_GROUND_NAV Trade Marketer = planning, research, market, channels, commerce, performance (no accounts, connectors); rbac.ts:185 accounts and rbac.ts:95 connectors lists exclude it. TMS has accounts V, connectors VE (orgRoles.ts:242). retailerFeedHealth (reading present) fails purely on /connectors; promotionsNext30 fails only from a1's empty data. |
| a4 New listings secured on the scorecard | SCRIPT-BUG | The "New listings secured" KPI (PERF-005) is a Performance-page KPI; /scorecard reads a separate governed dictionary where KPI-007 is "Trade listing win rate", B2B, so it never shows for B2C Silk Hair | measure.ts:90-91 (db.kpis KPI-007, owner STK-G04; PERF-005 is a Performance item, PerformancePage.tsx:897); scorecard dictionary from edb.kpiDefinitions (scorecard.ts:1697-1698) = companies/cpg/marketing-tool-demo.ts:297 "Trade listing win rate", businessModel B2B; facts only built for brands whose model fits (scorecard.ts:1773, columnsFor 967-971; dictionaryInScope 418-431). Side note: two different names for KPI-007 in app data is a latent data inconsistency worth a ticket. |
| b1 Channels opens on trade plan by retailer | TEST-DATA | Seed makes the Trade Marketer the owner of the UK and US plans, but the only Trade Marketer is India-only, so neither plan is in reach and the India plan is owned by the TMS | seed/packs/cpg/tradePlan.ts:20-22 (TPL-IN owner TMS; TPL-GB, TPL-US owner Trade Marketer); tradePlansInReach filters by region (enterprise/tradePlan.ts tradePlansInReach); region grant access.ts:403. Script comment at b1 admits this ("neither is in reach") yet asserts it. |
| b2 Trade spend shows EUR amounts | APP-BUG | Trade tab masks every amount for the Trade Marketer, its own home tab, because the money rule keys off the budget module it does not hold | csv: plan line "Trade spend Restricted"; TradeTab.tsx:31,63 mask when env.budgetHidden; useChannelsEnv.ts:84 budgetHidden = !canSeeBudgetLine(role); budgetAccess.ts:11-31 (Trade Marketer not in BUDGET_LINE_ROLES, no budget nav). TRADE_HOME_ROLES makes Channels>Trade its working page (enterprise/tradePlan.ts:55-57), and the TMS it is based on has seesBudget: true (orgRoles.ts:239). |
| b3 Raise multi-buy for EUR 30k | APP-BUG | Trade request "Trade spend" field stores the typed number as USD with no currency conversion, so EUR 30,000 typed reads back as EUR 28,011 | csv: "reads 28011" (30,000 USD at the pack's EUR rate). PlanningPage.tsx:588-589 `tradeSpend: Number(e.target.value)` straight into a USD-held field (tradeRequest.ts:31-32, 82 requestedBudget), no unit label; the normal intake budget field converts via heldFromAmountText (PlanningPage.tsx:808-812). |
| b9 Multi-buy trade spend line approver | KNOWN | Every plan line routes Finance Analyst then CFO; no trade step, though the TMS row says it approves trade spend lines (script says G09 already reported it) | csv: "Awaiting finance". planning.ts:1478-1487 planLineStage/planLineStepRole only finance/cfo; PlanningPage.tsx:1828 Approve line only for stepRole. orgRoles.ts:242-244 TMS planning "VA", "Approves trade spend lines within the trade budget only." Real APP-BUG underneath, confirmed in code. |
| b10 Record multi-buy on Bazaar Square account plan | APP-BUG | /accounts is closed to the Trade Marketer (same as a3); even if open, Bazaar Square (Sparkle Dish) would be out of a Silk Hair scope (a1 data) | rbac.ts:185, 409; rbac.ts PACK_NAV_HIDDEN comment ACC-001 "Meridian's accounts are trade accounts, worked by the trade and key-account roles"; homes.ts:173,175. Second check "Bazaar Square account listed" is the same cause. |
| b13 Write the post-event ROI review | UNSURE | canWriteReview excludes the Trade Marketer, but the seed makes STK-G04 the owner of the Silk Hair 2+1 post-promotion review | learning.ts:145,154 (writers = CMO, Campaign Manager, Brand Manager, Performance Marketing Analyst); learning.ts:1408-1413 PLR-024 owner STK-G04. Settle: product owner / fix list decides whether trade files promotion reviews (LRN spec). If yes, APP-BUG at learning.ts:145; if no, SCRIPT-BUG. |
| c4 Ask MarCom about Silk Hair trade spend | APP-BUG | Copilot is a keyword intent router with no trade, retailer or listing intent; "trade spend" routes to the generic budget answer | services/copilot.ts:744 ("spend","budget" -> budget-roi); intents list in copilot.ts has none for trade promotions/retailers; portfolio-context (copilot.ts:643, 2145-2158) answers accounts only. Likely shared with STK-G02 c6 and STK-O01 c4. |
| d6 Money and admin pages are refused | SCRIPT-BUG | Wrong URL: the page is /approval-governance, not /approvalgov, so the probe hits a non-gated path | App.tsx:156 route "/approval-governance" (navKey approvalgov); rbac.ts:602 NAV_KEY_BY_ROUTE has no "/approvalgov", so canReachPath is true and no restricted screen shows. Trade Marketer is not in the approvalgov list (rbac.ts:193), so the real route would be refused. |
| d7 Pages a trade marketing manager needs are open | APP-BUG | Same as a3: /accounts and /connectors are not in the Trade Marketer's nav | csv: "/accounts opens | /connectors opens" failed; rbac.ts:409, 185, 95; homes.ts:172-176, 270. |

### Root causes (ranked by rows)

1. Trade Marketer rights lag the Trade Marketing Specialist home it is given: no accounts / connectors nav (rbac.ts:409, 185, 95 vs homes.ts:172-176, 270; orgRoles.ts:242). Rows: a3, b10, d7. APP-BUG.
2. Trade accounts only on Sparkle Dish while the trade overlay holds Silk Hair India (accounts.ts:2184-2203; master-data.ts:68; access.ts:401-403). Rows: a1 (and contributes to a3 promotionsNext30, b10 listing). TEST-DATA.
3. Trade Marketer cannot see trade money (budgetAccess.ts:28-31; TradeTab.tsx:31,63). Row: b2. APP-BUG.
4. Trade request spend not converted from display currency (PlanningPage.tsx:588-589). Row: b3. APP-BUG.
5. Seed plan ownership TPL-GB/TPL-US = Trade Marketer, holder is India-only (tradePlan.ts:21-22). Row: b1. TEST-DATA.
6. Plan lines route only to finance, no trade approver (planning.ts:1486). Row: b9. KNOWN.
7. Copilot has no trade intent (copilot.ts:744). Row: c4. APP-BUG (probably shared with G02 c6, O01 c4).
8. KPI-007 checked on wrong page; scorecard dictionary differs (marketing-tool-demo.ts:297 vs measure.ts:91). Row: a4. SCRIPT-BUG.
9. Wrong route /approvalgov (App.tsx:156). Row: d6. SCRIPT-BUG.
10. Review writers exclude trade though seed has STK-G04 owning one (learning.ts:145, 1413). Row: b13. UNSURE.

Counts: APP-BUG 6 (a3, b2, b3, b10, c4, d7), TEST-DATA 2 (a1, b1), SCRIPT-BUG 2 (a4, d6), KNOWN 1 (b9), UNSURE 1 (b13), CASCADE 0, LOAD 0.

## STK-O01 VP of Retail

Script: qa/people/STK-O01-vp-of-retail.mjs. Screenshots: **none on disk** (qa/runs/people/STK-O01/shots/ is empty, as are the shots/ folders for STK-G02, G04 and O03), so the evidence is the checks_failed text in steps.csv plus the code.

| step | verdict | root cause (one line) | evidence |
|---|---|---|---|
| a2 Every retail tile has a Meridian reading | APP-BUG (2 of 3 checks KNOWN) | Sell-through and Retailer sales are wired to NOT_HELD, so they always show "—". The trade-spend rate is one brand-market KPI shown with no label. | src/data/selectors/homeDrivers.ts:313,320 (`sellThrough`/`retailerSales: NOT_HELD`); the script comment at :156 marks these as already reported. Retailer sell-out data does exist (CONN-007, b12 passes). For the rate: src/components/home/useHomeInput.ts:172 `db.kpis.find(k => k.metricKey.startsWith("trade_intensity"))` takes the first one, KPI-010 Sparkle Dish UK (cpg/measure.ts:94, mean 22.6%). The sub-label at homeDrivers.ts:314 is just "Trade intensity, latest reading". The CSV shows "22.6% Trade intensity, latest reading". |
| a4 Trade intensity on the scorecard | SCRIPT-BUG | The Scorecard shows columns from the governed KPI dictionary (KPD-012 "Trade spend % of gross sales"), not the names of the seed KPIs. | src/data/enterprise/scorecard.ts:967-972 `columnsFor` uses `kpisForBrand` → `edb.kpiDefinitions`. src/data/enterprise/packProfiles.ts:481-490 maps KPI-010/011/021 → KPD-012. KPD-012 name is at src/data/enterprise/catalogues.ts:194-196. The script's `22.x%` check on the same page passed. The script expects the seed names at STK-O01…mjs:186-188. (Caveat: scorecard facts are simulated, scorecard.ts:1756+, so the 22.x% may be a coincidence.) |
| b2 Both requests reach me as lead | APP-BUG | The home "Waiting on me" card never includes planning-request lead reviews. It does include social-post lead reviews. | src/data/selectors/homeDrivers.ts:147-181 `waitingOnMe` merges approvals, owned, moves, totals, access and posts (posts.leadReview at :176-178). It has no request.leadReview source. The /approvals lead-queue checks in the same step passed (OrgQueue.tsx:387 `lead-queue-row`). The CSV shows "0 waiting Nothing waits on you". |
| b4 I clear the multi-buy on to the CMO | APP-BUG | The trade request form stores the typed amount as USD (the held currency) with no conversion, so EUR 120,000 reads back about EUR 112k. | src/pages/PlanningPage.tsx:588-589 `#trade-spend` → `tradeSpend: Number(...)`, passed straight through as `requestedBudget` (src/data/enterprise/tradeRequest.ts:79). The generic request form converts with `heldFromAmountText` (PlanningPage.tsx:808-813). HELD_CURRENCY="USD" is at src/lib/money.ts:19. This is the same defect as STK-G04 b3 (typed 30,000 read back as 28,011, ratio 0.934). The clear itself worked: the CSV shows "Cleared by VP of Retail… waiting on CMO". |
| b5 Specialist resubmits at EUR 15k (ERROR) | APP-BUG | After a lead send-back, the Trade Marketing Specialist cannot edit or resubmit its own trade request. The fieldset is disabled, so `fill` times out. The lead's note is not shown either. **Not LOAD**: the dialog opened (the `opened` check passed) and the target existed but was disabled. | src/data/enterprise/planning.ts:533 `canEditRequest` needs `rights.canSubmit`. The TMS has planning "VA" with no S (src/lib/orgRoles.ts:241). The trade form is opened to it separately (planning.ts:105-109,125 `TRADE_REQUEST_ROLES`). The result is PlanningPage.tsx:625 `readOnly` → `<fieldset disabled>` (:764), and Resubmit is hidden (:902). The note banner reads only `stored.changesRequested` (:746-749), while the lead send-back writes `leadReview` (storeBudget.ts:115-133). |
| b6 CMO approves multi-buy, declines sampling | CASCADE (b5) | The sampling was never resubmitted or cleared, so it never reached the CMO's plan-decision queue. | The multi-buy half of the step passed. Only "CMO sees the sampling" failed (script :282). |
| b7 I see both outcomes | CASCADE (b5→b6) | The sampling was never declined, because the CMO never saw it. | Only "sampling Declined" failed (script :294). The multi-buy Approved and budget-line checks passed. |
| c4 Ask MarCom which promotions run over plan | APP-BUG (feature gap) | The copilot is keyword-routed and has no trade, promotion or trade-intensity intent. "spend" routes the question to budget-roi, which answers about campaign budgets. | src/services/copilot.ts:620-801 MATCHERS: no trade or promotion phrases. budget-roi has `["spend", 6]` (:752). `routeIntent` (:2981-3004) is synchronous, so this is not a load timing issue. Probably shared with STK-G02 c6 and STK-G04 c4. |
| c5 Export CSV on Performance | APP-BUG | The Performance page renders no ExportButton at all, although the VP of Retail holds performance "VX". | src/pages/PerformancePage.tsx has no ExportButton import or usage. That button is the only export control (src/components/marcomm/ExportButton.tsx:1-8). The VP's rights are performance "V" + withExport (src/lib/orgRoles.ts:85-89,114-118). The same failure appears in STK-005 c6 and STK-O32 c4. |
| d1 Pages outside my rights are refused | SCRIPT-BUG | The app opens /access (view) on purpose to any structure role that has direct reports. The VP of Retail has three. | src/lib/orgRoles.ts:623 `if (navKey === "access" && reportsOf(role).length > 0) return "V"`, intent at src/lib/rbac.ts:194-195 ("business leads open it to request access for their people"). The TMS, RRM and SMM report to the VP (orgRoles.ts:233-258). The script header (:8) read only rows 107-121. |
| d6 No Approve line on a digital channel line | KNOWN (real APP-BUG) | Channel line approval checks the role only and not the line's kind. The documented M5.1 split (retail decides trade lines, digital decides digital lines) is not enforced. | src/data/enterprise/channels.ts:88-89 (comment states the split, but `CHANNEL_APPROVER_ROLES` is just the A holders); :181-183 `canApprove(role)`; :1259-1260 `canApproveLine` has no kind check. The script comment at :536-537 labels it as already reported. |

Verdicts: APP-BUG 6 (a2, b2, b4, b5, c4, c5) · SCRIPT-BUG 2 (a4, d1) · CASCADE 2 (b6, b7) · KNOWN 1 (d6) · LOAD 0 · TEST-DATA 0 · UNSURE 0. Total 11.

### Root causes (STK-O01), ranked
1. A TMS cannot edit or resubmit its own sent-back trade request, and the lead note is not shown (planning.ts:533, orgRoles.ts:241, PlanningPage.tsx:625/746/902): rows b5, b6, b7.
2. Home driver gaps for the VP of Retail: NOT_HELD sell-through and retailer sales, plus an unlabelled single-KPI trade rate (homeDrivers.ts:313,314,320; useHomeInput.ts:172): row a2.
3. "Waiting on me" omits request lead reviews (homeDrivers.ts:147-181): row b2.
4. The trade form does not convert EUR input to held USD (PlanningPage.tsx:589): row b4. Shared with G04 b3.
5. The copilot has no trade or promotion intent (copilot.ts:620-801): row c4. Likely shared with G02 c6 and G04 c4.
6. The Performance page has no export (PerformancePage.tsx): row c5. Shared with STK-005 c6 and O32 c4.
7. Channel line approval ignores the line kind (channels.ts:1259): row d6.
8. Script bugs: scorecard KPI names (a4), and /access for managers (d1).

## STK-O03 VP Digital

Script: qa/people/STK-O03-vp-digital.mjs. Run: 21 pass, 16 FAIL, 0 ERROR, so no row is a timeout or LOAD case.
Screenshots: qa/runs/people/STK-O03/shots/ is empty. It is empty for every person under qa/runs/people, and git does not track shots either. So the evidence below comes from the code and the checks_failed text only.

| step | verdict | root cause, one line | evidence |
|---|---|---|---|
| a2 Home figures in EUR | APP-BUG | The "Share of search" home driver is hard-wired to no data, but the CPG pack does hold search data. | src/data/selectors/homeDrivers.ts:394 `shareOfSearch: NOT_HELD` (:188). The tile is defined at src/lib/homes.ts:307. The search data is in src/data/seed/packs/cpg/searchConsole.ts:1-40, and src/data/enterprise/dxp.ts:1733-1740 already computes "Share of search %" from it for the SEO Manager. A unit test locks in the gap: src/test/xc-008-role-homes-cpg.test.tsx:208. The script's own note about the cause is accurate. Got "Share of search — No data in scope". |
| a3 Home is VP of Digital's | APP-BUG (scenario gap; medium confidence) | The VP of Digital home has five fixed drivers, with no lines-off-pace driver and no share of voice or consent figure. | src/lib/homes.ts:302-310. A `linesOffPace` driver exists (homes.ts:383, homeDrivers.ts:376) but only the Media Buyer home uses it. The VP holds no privacy right (src/lib/orgRoles.ts:148-152), so consent coverage cannot appear. The requirement comes from the scenario book's S7/S10 dashboard row, which is not in the repo; read it to confirm. |
| b5 SMM sees both decisions (bell) | UNSURE | Both bell checks read an empty string. Even an empty popover would contain the "Notifications" heading, so the popover was never read. This is not missing notices. | qa/people/STK-O03-vp-digital.mjs:86-94,250-253: the bell is read straight after signIn, with no goto, and the helper reads `[data-radix-popper-content-wrapper]`.last(). The notice is written by src/data/enterprise/social.ts:768-786 and :911-921 (recipient = submittedBy). The popover always renders its heading (src/components/marcomm/NotificationPopover.tsx:129). The same helper worked for ME in b2. To settle it: rerun with a screenshot, or read the popover by role=dialog after a goto. Likely a script race. |
| b6 Approve a Brightwash line | KNOWN | No Reject or Request changes action exists on a Draft channel line. The script labels this "S7 E1 reject gap". | Script :266 ("E1 reject gap") and :284. The gap is confirmed in src/components/channels/LineDialog.tsx:310-318: only Reopen, Approve line and Save line exist. The line was still approved, and b7 passed. |
| b10 Campaign Manager raises two changes | SCRIPT-BUG + APP-BUG | (1) Script: it takes the "current" amount from the first number in the dialog, which is the channel's approved maximum, so ×1.1 is always over the maximum and the first change is refused. Only one line got a change. (2) App: the toast says "Sent to the paid media lead" on Brightwash, which no Paid Media Manager holds. | (1) Script :134 regex over the dialog text. The text comes from src/components/adtech/BudgetChangeDialog.tsx:37 ("holds an approved maximum of …"). The real budget is in the input value (:18,:43), and anything over the maximum is refused (src/data/enterprise/adtech.ts:635-637). The CSV shows a single line, so `a` failed and `b` (×0.9) went through. (2) The toast text is fixed at BudgetChangeDialog.tsx:26. The Paid Media Manager holds Glow Pure only (src/data/enterprise/access.ts:363). With no first approver, the change waits on the VP of Digital or the CMO (adtech.ts:714-744). |
| b11 Approve one change, reject one | CASCADE (b10) | "needs b10": only one change line was recorded. | Script :351 |
| b12 Campaign Manager sees decisions | CASCADE (b10) | "needs b10". | Script :377 |
| b14 Second entry in review | TEST-DATA | The Meridian seed has exactly one web entry in review (CNT-003), and b13 already approved it. | src/data/enterprise/webCopy.ts:5 ("Meridian: one entry in review, one draft") and :30. src/data/enterprise/channelCreative.ts:322 builds entries from the first 14 contents only, so CNT-015 and CNT-024 ("In Review", cpg/content.ts:97,106) are not entries. |
| b16 Monthly read: share of voice | APP-BUG (scenario gap; medium confidence) | The Listening weekly summary has no share of voice, although KPI-008 Share of voice is a seeded digital KPI. | src/data/enterprise/listening.ts:1691-1735: buildWeeklySummary covers posts, topics and negative share only. KPI-008 is at src/data/seed/packs/cpg/measure.ts:92 and :168. The requirement is S7 step 59 in the script, which cannot be checked against the scenario book here. |
| b17 Scorecard rows by channel | SCRIPT-BUG | "Rows" is a ToggleGroup, not a combobox, so choose() finds nothing. The "paid social row" check then fails because the view never switched. | src/components/scorecard/ScorecardTab.tsx:252-263 (ToggleGroup aria-label="Rows"). Script :61-63 and :461-463 look for `getByRole("combobox", {name: /Rows/})`. |
| b18 Commerce listings/availability | SCRIPT-BUG | /commerce opens on the Connector status tab. Availability is shown on the "Product feeds" (catalogue) tab, which the script never opens. | src/pages/CommercePage.tsx:31 (default `allowed[0]` = feeds). src/components/commerce/CatalogueTab.tsx:1 and :144 hold the availability checks. commerce.ts:109-110 confirms the VP of Digital gets every tab. Script :474-479 reads only the default tab. |
| c2 Open a Glow Pure line on monitor | TEST-DATA | No Glow Pure campaign is Live in the CPG seed, so every Glow Pure media line is Draft, and the Daily monitor leaves Draft lines out. | src/data/seed/packs/cpg/plan.ts:355 (CMP-002 In Approval, future start) and :363 (CMP-010 Completed). Lines become Draft at src/data/enterprise/adtech.ts:2059-2083, and monitorRows filters out Draft at adtech.ts:1626. The search box exists (src/components/programs/DataList.tsx:175, id adtech-monitor). |
| d2 Audiences/journeys/personalization/privacy open | KNOWN | The VP of Digital is not granted these modules. The script labels this a product gap that is already reported. | Script :562. src/lib/orgRoles.ts:141-153 lists no audiences, journeys, personalization or privacy (default deny). |
| d4 No bid or rule editing | SCRIPT-BUG | The regex /rule/i matches the sortable column header button "Program rules". The real "Edit rules" button is correctly hidden. | src/components/adtech/BidTab.tsx:42 (column label "Program rules"). Headers are rendered as `<button>` at src/components/programs/DataList.tsx:234. Edit rules depends on canSetRules (BidTab.tsx:83, CMO only at adtech.ts:148-150). Script :580. |
| d6 No commerce actions | SCRIPT-BUG | A Retry button is shown on failed feeds but disabled for the VP, with the reason as its title, as the global convention requires. The script counts buttons and ignores the disabled state. | src/components/commerce/FeedsTab.tsx:71-80 (`disabled={env.retryBlockersFor(r).length > 0}`). The reason "Only a Platform Admin…" comes from src/data/enterprise/commerce.ts:448-451, and the convention is at src/components/commerce/shared.tsx:57,71. Script :599. |
| d7 No Publish on entries list | SCRIPT-BUG | /^Publish/ matches the sortable column header "Publish check" on the entries list. No Publish action is offered there. | src/components/dxp/EntriesTab.tsx:84 (column "Publish check") rendered as a header button (DataList.tsx:234). Script :607. |

### Root causes (STK-O03), ranked by rows explained
1. b10 change amount parsed from the channel maximum (script :134 vs BudgetChangeDialog.tsx:37): 3 rows (b10, plus b11 and b12 as CASCADE).
2. Script matches header or disabled buttons as actions: 3 rows. The DataList sort header buttons, DataList.tsx:234, cause d4 ("Program rules") and d7 ("Publish check"). The disabled Retry (FeedsTab.tsx:71-80) causes d6.
3. Scenario-book items missing from the app: 2 rows, a3 (homes.ts:302-310) and b16 (listening.ts:1691).
4. Seed too thin for the script: 2 rows. b14 has a single entry in review (webCopy.ts:5,30). c2 has no Live Glow Pure campaign, so it has no monitor lines (plan.ts:355,363; adtech.ts:1626).
5. Share of search NOT_HELD although search data exists (homeDrivers.ts:394): a2.
6. Script uses the wrong control type or tab: b17 (Rows ToggleGroup, ScorecardTab.tsx:252) and b18 (Commerce default tab, CommercePage.tsx:31).
7. Known gaps the script names itself: b6 (LineDialog.tsx:310-318) and d2 (orgRoles.ts:141-153).
8. Wrong decider in the toast, "paid media lead" (BudgetChangeDialog.tsx:26). This is the APP-BUG half of b10.
9. Bell read returned empty: b5, UNSURE.

## Root causes (ranked by rows explained)

1. **Home tiles with no reading (4 rows: G02 a2, G04 a1, O01 a2, O03 a2).** Drivers are hard-wired to no data (homeDrivers.ts:313,320 retail sell-through/sales; :394 share of search, though dxp.ts:1733 computes it) or are mislabelled ("Promotions agreed vs planned" measures compliance of `Run` promotions only: homes.ts:160 to homeDrivers.ts:198-203, accounts.ts:572-574). G04 a1 is TEST-DATA: every trade account is Sparkle Dish only (accounts.ts:2184-2203) but the trade person is scoped to Silk Hair + India (access.ts:401-403).
2. **Ask MarCom has no trade, account-terms or promotion topic (3 rows: G02 c6, G04 c4, O01 c4).** Questions fall through to the budget answer on "spend" (copilot.ts:744) or asset-expiry on "expire" (copilot.ts:783-789).
3. **Trade Marketing Specialist cannot resubmit after a send-back (3 rows: O01 b5 ERROR, b6, b7 cascade).** canEditRequest needs the submit right (planning.ts:533); the role has planning "VA" (orgRoles.ts:241), so the dialog is read-only (PlanningPage.tsx:625) and Resubmit is hidden (:902). The lead-review note is not shown either (:746).
4. **Trade Marketer home links to pages it cannot open (3 rows: G04 a3, b10, d7).** Home copied from the Specialist (homes.ts:270, tiles at :172-176), but nav/access lacks /accounts and /connectors (rbac.ts:409, :185, :95).
5. **O03 script reads the approved cap as the current budget (3 rows: O03 b10, b11, b12 cascade).** Script line 134 vs BudgetChangeDialog.tsx:37; cap check adtech.ts:635-637. The toast "paid media lead" (BudgetChangeDialog.tsx:26) is also wrong for Brightwash (access.ts:363).
6. **Script counts sortable column headers or disabled buttons as actions (3 rows: O03 d4, d6, d7).** BidTab.tsx:42, EntriesTab.tsx:84 via DataList.tsx:234; FeedsTab.tsx:71-80 Retry disabled.
7. **Trade spend typed in EUR is stored as USD without conversion (2 rows: G04 b3, O01 b4).** PlanningPage.tsx:588-589; compare the budget field at :808-812.
8. **Scorecard KPI names differ from seed names the scripts expect (2 rows: G04 a4, O01 a4).** scorecard.ts:967-972; marketing-tool-demo.ts:297.
9. **Seed lacks data the scripts assume (4 rows: G02 b12 duplicate PLY-004 at accounts.ts:2582-2588; G04 b1 UK/US plan owner at tradePlan.ts:21-22; O03 b14 only one entry in review at webCopy.ts:5,30; O03 c2 no live Glow Pure lines at cpg/plan.ts:355,363).**
10. **Single-row items:** see the tables. App: G04 b2 masked trade money (budgetAccess.ts:28-31), O01 b2 lead-review items missing from "Waiting on me" (homeDrivers.ts:147-181), O01 c5 no Export on Performance, G02 a3, O03 a3/b16. Script: G02 b11 (EUR 1 rounding), G02 c3 (EVT-002 is linked, plan.ts:496), G04 d6 (/approvalgov vs /approval-governance, App.tsx:156), O01 d1 (/access open to managers, orgRoles.ts:623), O03 b17, b18. Known: G04 b9, O01 d6, O03 b6, d2. Unsure: G02 b14, b15, G04 b13, O03 b5.

# Auditor G
# Audit G: failed steps for STK-O18, O19, O30, O32, O36

**No screenshots were available.** Every `qa/runs/people/<id>/shots/` folder for these five people is empty. The folders were created at 16:24 and hold 0 files, and no PNGs are committed. Each verdict below therefore rests on the CSV (checks, URL, ms) plus the script and the app source. Where a screenshot would have decided a row, the row says so.

LOAD: no row qualifies. None of the 55 rows is an ERROR caused by a timeout. A few FAIL rows took about 30 s (O36 c3/c4/c5, O19 c3), and each of those is a Playwright 30 s locator wait on an element the script got wrong. They are not load.

## STK-O18 Copywriter (14 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a1 | SCRIPT-BUG (+KNOWN) | The role note is folded away behind "About this page", so `innerText` cannot read it. The 2nd check (copy deck mention) is a real known gap. | The note is `<p data-page-info … data-testid="role-note">` at src/pages/CreativePage.tsx:70. src/index.css:208-210 sets `display:none` while the header is closed. The text itself matches the script exactly (src/data/enterprise/creative.ts:366) and mentions briefs only. |
| a2 | KNOWN | No home for "Copywriter". | src/lib/homes.ts:408 has only `'Content Strategist / Copywriter'`. |
| a3 | KNOWN | The queue tiles count briefs, not copy decks. | Labeled expected FAIL. The other tile checks passed. |
| b2 | UNSURE | The bell check failed (shared root cause R1). The notice is created in code. | `sentToCreativeNotice` in creativeNotices.ts is called from useCreativeEnv.ts:189. The hand-off line and deck checks passed. |
| b3 | SCRIPT-BUG | The "expected FAIL" label is stale. The concept dialog has a **Copy only** checkbox, and the script never ticks it. | src/components/creative/ConceptsTab.tsx:277 (`concept-copy-only`). creative.ts:801 requires a file name only when `!copyOnly`. |
| b6 | KNOWN (app gap confirmed) | Claim wording is free text and is never compared with the library claim. | creative.ts:280-285 only checks that a claim id is present and selectable. |
| b10 | UNSURE (bell) + KNOWN×2 | The bell check failed (R1). The tile counting briefs only and the missing kept version are labeled expected. | The deck, note and form checks passed. |
| b11 | KNOWN (confirmed) | "No claim" is only the placeholder, so a claim source cannot be cleared once picked. | CreativeHandoff.tsx:99-105 (PickList `placeholder="No claim"`). creative.ts:283 |
| b12 | **APP-BUG** | A resubmitted copy deck shows "With …" and never "Resubmitted to …". | `submitCopyDeck` builds a fresh review with no `resubmittedAt` (creative.ts:314-316). LeadReviewBadge.tsx:17 shows "Resubmitted to" only when `resubmittedAt` is set. The resubmit toast passed. |
| b13 | UNSURE | The bell check failed (R1). Approval and the deck state passed. | `copyDeckDecisionNotice` is emitted at OrgQueue.tsx:248. |
| b16 | UNSURE | Both bell checks failed (R1). The approval itself passed. | creativeNotices.ts:85 and :99 |
| c4 | SCRIPT-BUG | `getByLabel("Copy")` is ambiguous (strict mode found 2 elements). | Error text in the CSV. It needs `{exact:true}` or a scoped locator. |
| c7 | **APP-BUG** | The assistant may not read claims for the Copywriter, even though the copy deck offers that same role CLM-007. | src/data/enterprise/aiContext.ts:505 gates `claims` on `canSeeNav(role,'guardrails')`. The Copywriter has no guardrails right (orgRoles.ts:333-341) but sees claims in the deck picker. |
| d4 | KNOWN (confirmed) | Brief ownership is decided by role and brand, not by person. | creative.ts:85-86 `isBriefOwner`. |

## STK-O19 Graphic Designer (12 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a1 | SCRIPT-BUG | Same hidden role note as O18 a1. The text matches the app exactly. | DamPage.tsx:76 (`data-page-info`). dam.ts:170. index.css:208-210 |
| b2 | UNSURE (bell) + KNOWN | The bell check failed (R1). The list/tile and Waiting-on-me checks are labeled expected FAIL. | `visualRequestNotice` is emitted at useCreativeEnv.ts:199. The concept board check passed, so the request exists. |
| b5 | SCRIPT-BUG | `openTab(d, …)` passes a Locator as `page`, then calls `wait(page)`, which runs `d.waitForTimeout` and throws "is not a function". | Script `openTab` at qa/people/STK-O19-graphic-designer.mjs:99-103. `wait` at :41. Called with `d` at :252. |
| b6 | SCRIPT-BUG (+KNOWN app bug) | ERROR from the same `openTab(d)` bug. The labeled toast check is a real app bug: it says "fast tracked and approved" while the asset waits on the Brand Manager. | IntakeTab.tsx:20 toasts on `route` rather than `review.state`. dam.ts:925-939 sets `state:'In review'` when a brand approver exists. |
| b7 | UNSURE | Only the Brand Manager's bell check failed (R1). The Decide button was present. | — |
| b8 | SCRIPT-BUG | ERROR from `openTab(d)` before the resubmit. The bell check is also R1. | Script :299 |
| b9 | CASCADE (b8) | The pack shot was never resubmitted, so it neither waits nor is approved, and it is not offered in the picker. | — |
| b10 | CASCADE (b8) + KNOWN | "Newly approved pack shot is a master" fails because of b8. The video-master check is labeled expected. | dam.ts:91-93 filters masters by brand only. |
| b12 | CASCADE (b8/b10) | Variants were generated from the first master, not from `packId`, so the row filter on `packId` finds nothing. | Script :367-380 |
| b14 | UNSURE | Only the DAM manager's bell check failed (R1). The request toast in b13 passed. | — |
| c2 | KNOWN (confirmed) | The Silk Hair clear-space, minimum-size and Pantone values exist in seed, but only /rulebook shows them, and the designer cannot open /rulebook. | seed packs/cpg/base.ts:209,221,227. RulebookPage.tsx:341,443-444. The designer's rights have no rulebook (orgRoles.ts:348). |
| c3 | SCRIPT-BUG | The "List view" control is a ToggleGroup radio, not a button. The click waited 30 s, the page stayed in grid view, and the Usage rights column was never shown. | LibraryTab.tsx:178-187. The talent release text exists (channelCreative.ts:240). 31,613 ms. |

## STK-O30 Paid Media Lead (12 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a3 | SCRIPT-BUG | The menu label is "Channel strategy", which does not match `/Channels/i`. | src/lib/navLabels.ts:45. b9 on /channels passed. |
| b1 | SCRIPT-BUG | `setUpLine` picks the **first** funding line (`choose(…,"Funding channel line", null)`). In cpg that is the awareness line (out-of-home), not paid social, and ADT-003 refuses it (1 error). | Script :97. adtech.ts:593-597. packProfiles.ts:442 (cpg awareness starts with out-of-home). The text the CSV reports is the DialogDescription, not the error (LineDialog.tsx:64). |
| b2 | SCRIPT-BUG | Same funding pick, plus a second error (likely the product feed). | Same as b1. adtech.ts:590-591 |
| b3 | CASCADE (b1/b2) + KNOWN | No lines exist. The bell sub-check is a confirmed product gap: a new pending line notifies only the Media Buyer. | useAdtechEnv.ts:233-237 calls `lineOwnerNotices` only. |
| b4 | CASCADE (b1) | No paid social line exists to approve. | 1,242 ms |
| b5 | CASCADE (b2) | No retail line exists to reject. | 2 ms |
| b6 | CASCADE (b4/b5) | No decisions were made, so nothing exists to read or be told. | — |
| b7 | SCRIPT-BUG | The new amount is the first 3+ digit number in the dialog. That is the channel's approved maximum from the description, not the line budget. ×1.1 goes over the cap, so the change is refused and no toast appears. | Script :229-230. BudgetChangeDialog.tsx (description shows `row.maximum`). adtech.ts:635-637 |
| b8 | UNSURE | CHG-001 is not on the Annual plan for the lead. It targets PLN-001 (CMP-001, Sparkle Dish, a brand the lead holds, store CHAIN_A). | planning.ts:2673-2678 and :2752. PlanningPage.tsx:1548-1550 filters by `lineInScope`/held collection. Settle with the screenshot, or by logging `changeRows` for this role (a store-scope or held-collection filter is the likely cause). |
| b12 | TEST-DATA | The lead holds no Hearth Tea, so the S3 step 22 premise fails. The script says so itself. The CMO "Frozen" sub-check depends on whether any seeded Hearth Tea line names "Zero added sugar". | crisisFreeze.ts:54-65 matches the claim wording in the line or campaign name. Unverified without a screenshot. |
| b13 | KNOWN (confirmed) | Paid Media Manager has no `performance` right. | orgRoles.ts:466 |
| c6 | KNOWN (confirmed) | adtech is "VA" with no X, so ExportButton is hidden. | orgRoles.ts:466. rbac.ts:481-483 |

## STK-O32 Performance Analyst (10 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| b5 | SCRIPT-BUG | The script opens "Open the run of …", which is a modal Sheet. That hides the FitCard's Approve run / Request changes buttons from role queries, and the sheet has no decision buttons of its own. | MmmRunTab.tsx:227-233 (buttons on FitCard). RunDetailSheet.tsx:40 (Sheet). The CMO may decide (attribution.ts:1292-1296). |
| b6 | CASCADE (b5) | The run was never approved, so there is no `NTF-MMM-OK` notice (attribution.ts:1355-1373). The bell read returned an empty string (R1). | — |
| b9 | SCRIPT-BUG | Submit needs at least one tag. The script fills none. | learning.ts:544-546 (`validateReviewSubmission`). The dialog stayed open. |
| b11 | CASCADE (b9) | No review was submitted. | — |
| b12 | CASCADE (b9) | No review was submitted. | — |
| b13 | CASCADE (b9) | No review was submitted. | — |
| b15 | **APP-BUG** (+UNSURE bell) | A published computed tile notifies the analyst, but the analyst cannot open /scorecard. | scorecard.ts:1338-1345 (recipient `TILE_ANALYST_ROLE`). The analyst's rights have no scorecard (orgRoles.ts:485). AppLayout.tsx:51 guards the route. |
| c2 | SCRIPT-BUG | The KPI status filter is a radiogroup, not a combobox. | PerformancePage.tsx:1008-1009. StatusFilterCards.tsx:85,103 |
| c4 | KNOWN (confirmed) | The role table gives performance X, but PerformancePage has no export control. The script notes "S10 step 23 says none". | orgRoles.ts:485. No ExportButton or DataList in PerformancePage.tsx. The journeys export passed. |
| c5 | SCRIPT-BUG | `getByLabel(/^Search/).first()` resolves to the top-bar "Search everything" **button**, so `fill` fails. | GlobalSearch.tsx:219-223. DataList search is `Search <id>` (DataList.tsx:175). |

## STK-O36 AI Ops Lead (7 rows)

| step | verdict | root cause | evidence |
|---|---|---|---|
| a2 | KNOWN (app gap confirmed) | The headline tile "Refusal rate (7 days)" is wired to NOT_HELD, so it always shows "—". Nothing in the app records refusals. | homeDrivers.ts:422. homes.ts:423 |
| b12 | KNOWN (app gap confirmed) | The page says general outputs go to AI Ops, but only claims/budget answers ever create a review. | ReviewTab.tsx:126 vs CopilotPanel.tsx:551 and aiContext.ts:942-947. |
| c3 | SCRIPT-BUG | After b7/b8 no source is "Awaiting approval", so that option does not exist. The filter options come from the current rows. The option click waited 30 s, then the `.catch` left the listbox open. | DataList.tsx:181. Seed and decisions at aiContext.ts:268-352. 31,349 ms |
| c4 | CASCADE (c3) | The open Radix Select marks the rest of the page aria-hidden. `ask()` finds no copilot button and returns null, then `closeCopilot` waits 30 s. | 30,003 ms. b12 shows the copilot works for this role. |
| c5 | CASCADE (c3) | Same as c4. | 30,005 ms |
| c7 | KNOWN (confirmed) | aicontext is "VM" with no X, so there is no Export CSV. | orgRoles.ts:527. rbac.ts:481-483 |
| c8 | SCRIPT-BUG | /lifecycle opens (canSeeNav gives V). The broad regex `/restricted/i` matches masked "Restricted communication" subjects on the board. | orgRoles.ts:622. App.tsx:121. LifecyclePage.tsx:173 (`subjectFor`). restricted.ts:37. A screenshot would confirm. |

## Root causes, ranked by rows explained

1. **R1, every bell assertion fails (UNSURE): 7 rows primary** (O18 b2, b10, b13, b16; O19 b2, b7, b14). It also appears as a sub-check in O19 b8/b9, O30 b3/b6 and O32 b6/b12/b15. Not one bell check passed in any of the five runs, yet the notices are created in code (creativeNotices.ts, attribution.ts:1355, scorecard.ts:1338). The O32 helper read `""`, not even the "Notifications" heading the popover always renders (NotificationPopover.tsx:129). That suggests the bell was not found or not opened. A notice hidden by `scopeDB` subject filtering (accessView.ts:535-538, :594) is a second possibility. To settle it: one screenshot of the bell after a hand-off, or check `localStorage` for the notice id.
2. **O19 `openTab(d)` passes a Locator as page: 6 rows** (b5, b6, b8, then cascades b9, b10, b12). Script :99-103.
3. **O30 `setUpLine` takes the first funding line: 6 rows** (b1, b2, then cascades b3, b4, b5, b6). Script :97 vs adtech.ts:593-597.
4. **Role table lacks a right the journey needs (KNOWN): 4 rows** (O30 b13, O30 c6, O32 c4, O36 c7). orgRoles.ts:466, :485, :527.
5. **O32 review form has no tag: 4 rows** (b9, then cascades b11, b12, b13). learning.ts:544
6. **O36 c3 picks a filter option that no longer exists and leaves the listbox open: 3 rows** (c3, c4, c5).
7. **Wrong ARIA role or ambiguous selector: 5 rows** (O30 a3 label; O32 c2 radiogroup; O19 c3 radio; O18 c4 and O32 c5 ambiguous labels).
8. **Role note hidden by `data-page-info` fold: 2 rows** (O18 a1, O19 a1). index.css:208-210
9. **O32 modal run sheet hides the decision buttons: 2 rows** (b5, b6).
10. **Genuine app bugs not labeled by the scripts: 3 rows.** O18 b12 (resubmitted badge, creative.ts:314-316); O18 c7 (claims gate, aiContext.ts:505); O32 b15 (scorecard notice to a role that cannot open it). Also confirmed inside labeled rows: O19 b6 toast (IntakeTab.tsx:20), O36 a2 and b12, O18 b6, b11 and d4, O19 c2.
11. **Stale "expected FAIL" label: 1 row** (O18 b3: the copy-only checkbox exists).
