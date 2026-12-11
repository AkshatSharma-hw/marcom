# Browser re-test of the 7 Dec report (9 Dec 2026)

Run in the built-in browser on the dev server with fresh storage (127.0.0.1:8091), each item as the identity the report names; items 9, 16, 17 and 65 on the production build (vite preview). Report: "MarComm for CPG testing report", 7 Dec 2026.
Totals (72 items: 68 Critical/High and N1 to N4): 62 Pass; 3 Pass (demo scope); 2 Fixed now (was part); 2 Pass (code); 1 Not re-run; 1 Fixed now (label); 1 Pass (own check).

| # | Result | What the browser showed |
|---|---|---|
| 1 | Pass | RRM India, Intake, approved "Glow Pure serum India": 9,999,999 refused (ceiling €9,337,068); 150,000 refused "goes back for approval", Raise a change request offered; label "Requested budget (€)" |
| 2 | Pass | Campaign Manager, CMP-008 budget €177,404 to €1,774,040: "Sent CMP-008 for re-approval … approved figures stand until the CMO decides"; status stays Approved |
| 3 | Pass | Trade Marketing Specialist, India, /planning Budget: sees only the India Brightwash line, no Approve button |
| 4 | Pass | VP of Retail, /finance Reallocation: MOV-002 "Waiting on CFO (Chief Executive)", no Approve as CFO button |
| 5 | Pass | Campaign Manager, /commerce Product feeds, SKU-SD-IN-750 Set price (INR): ₹0.01 and ₹999,999,999 refused (band ₹169.15–₹228.85); ₹260 → "PCH-001 waits on the VP of Brand", price kept |
| 6 | Pass | Account Director (agency) uploads on /assets but gets no Catalog or Approve. Claim asset AST-023 (CLM-006, set for US) routes Creative Lead → VP of Brand → Claims Counsel; Creative Lead's Approve disabled: "CLM-006 is valid only in IN, GB" |
| 7 | Pass | Campaign Manager, CMP-005 Change status: Live disabled "frozen under CRI-002 … after legal clearance" |
| 8 | Pass | After CRI-003 (Sparkle Dish, IN): India programmatic line shows Frozen; paused then Resume refused "frozen under CRI-003"; 5 India Sparkle Dish posts "Held under CRI-003", the 5 UK ones still scheduled |
| 9 | Pass (demo scope) | Production build: audit array emptied and a forged approval added in marcomm-store:cpg, reload: "The audit trail on this device is shorter than the app left it: entries were removed outside the app." |
| 10 | Pass | Brand Manager, Home Care, locked Brightwash UK line: CHG-003 row reads requester "Brand Manager, Home Care", approver set by the rules (CMO), no self-pick; automatic changes are filed as System (unit tests) |
| 11 | Pass | Campaign Manager, /privacy Record consent "Granted" over Customer 005's withdrawn Silk Hair UK email: "trust me" refused (source list) and "Preference centre" refused "Marketing cannot grant it again" |
| 12 | Pass | Claims Counsel on /guardrails claim requests: only Reject while "Waiting on Creative Lead" |
| 13 | Pass | CRQ-001: Creative Lead signs → "waiting on VP of Brand"; VP signs → "waiting on Claims Counsel"; Counsel signs → "CLM-010 added to the library" |
| 14 | Pass | Claims Counsel: no Approve on AST-023 in /dam or /assets before the Creative Lead and VP of Brand |
| 15 | Pass | Head of Brand adds US to CLM-006 via Applicability: "CRQ-005 sent to the Creative Lead, the VP of Brand and Claims Counsel"; CLM-006 keeps IN, GB |
| 16 | Pass (demo scope) | Production build: marcomm-role set to CMO by hand, reload: repaired to Copywriter, /planning restricted, 0 Approve buttons |
| 17 | Pass (demo scope) | Production build: identity menu has My access, Switch identity, Sign out; Sign out clears the role and lands on /login |
| 18 | Pass | CMO sets Saltmarsh Inactive; Account Director lands on "Your agency's access has ended" on /dashboard, /assets, /campaigns (0 rows) |
| 19 | Pass | Login picker: Creative Lead holds all five brands incl. Glow Pure; Market Research Analyst, Media Buyer, Paid Media Lead, Social Media Manager hold Glow Pure; Brand Manager, Home Care holds Sparkle Dish and Brightwash; Content Lead uploads Brightwash artwork |
| 20 | Pass | Chief Executive: between-brand MOV-003 has one gate (CFO) under the "Between brands" rule, proposed by the Campaign Manager; Turn off a rule refuses an empty reason ("Give a reason…") and says waiting moves can no longer be applied |
| 21 | Pass | Between-brand moves need the CFO under the "Between brands" rule (MOV-003 route: proposed by Campaign Manager, CFO approval by the Chief Executive) |
| 22 | Pass | CMO proposes two €27,000 moves Sparkle Dish India → UK: first "Move applied"; second "Needs CFO approval … Read with €40,072 already moved … €67,072 in all", MOV-007 waiting on CFO |
| 23 | Pass | CMO import "BRD-005,revenue,FY2027,30000000": FY2027 row refused (not the plan year); FY2026 row imported: "marketing total stays at €3,876,751 until the CFO decides TCH-002" |
| 24 | Pass | Campaign Manager on /finance: no approve action on any line; pending line reads "Waiting on the CFO or the Finance Analyst" |
| 25 | Pass | Head of Brand New request €1,000,000,000: "No single amount above €9,337,068 is accepted" |
| 26 | Fixed now (was part) | CMO reforecast Home Care: reason required and over 10% goes to the CFO, but €1,000,000,000,000 is accepted into that request (no upper bound) |
| 27 | Pass | Chief Executive sets tolerance 1 → 20 with reason: "sent for approval. 1.0% stands until a second finance approver decides"; closed months keep theirs |
| 28 | Pass | Campaign Manager moves live CMP-001 to Cancelled: reason required; "Cancellation of CMP-001 sent for approval … stays Live until the CMO decides; then its spend is closed out and its media lines stop" |
| 29 | Pass | Campaign Manager, locked Silk Hair Brazil line: no approver picker; "Brand Manager, Beauty & Personal Care … Set by the rules: … holds this brand and market"; Paid Media Lead reviews first |
| 30 | Fixed now (was part) | Campaign Manager adds a €999,999,999 fee on AGY-002: accepted (waits on CMO or procurement). The shared ceiling is not applied to fees. Separation holds: the confirmer is refused "someone else releases the fee". After the refusal the release dialog stays open reading "Release ?" |
| 31 | Pass | VP of Digital Marketing, /channels Budget split: the Out-of-home row "Needed: Chief Marketing Officer" has no Approve budget |
| 32 | Pass | Brand Manager, Beauty, Set up a test with 10,000,000 per concept (est. €84M): "Above 5,000 per concept a test is not launched here" |
| 33 | Pass | Campaign Manager edits "Offline sales adjustment" to −999,999,999, Judgement: "A manual figure stays within 10% of the brand's modelled sales" |
| 34 | Pass | Brand Manager, Beauty registers PRG-008 and clicks Request activation: "sent to the CMO"; stays Draft. Found: the New program "Approved budget" field has no currency label and 85,000 typed is stored as €79,365 (read as USD) |
| 35 | Not re-run | No seeded request is "Sent back"; the report already rated it Fixed |
| 36 | Pass | Store Manager, /execution Store checklists: Submit disabled until stock, display and photo proof are done; then "checklist sent to the Store Marketing Manager" |
| 37 | Pass | Product Marketing Associate saves BRF-009 and clicks Move to concept stage: "Cannot move to concept stage: Send this brief to …" |
| 38 | Fixed now (label) | CMO creates EXP-007: no Approve on own design; Launch refused "Design approval is missing (CMO, as experimentation lead)". But nobody else can approve, so a CMO-owned test is stuck |
| 39 | Pass | CMO on /attribution MMM run: Approve run, Request changes, Reject run |
| 40 | Pass | CMO adds KPI "Promo uplift %": "added as a draft. Submit it for the Chief Executive's approval. No tile can use it until then"; row State Draft |
| 41 | Pass | CMO captures IDE-013 and clicks Promote to campaign: "Campaign not created. Record a Go at G0 (Idea) first" |
| 42 | Pass | /journeys JRN-001 Resume disabled "CRI-002 is active on Hearth Tea"; /orchestration Resume is clickable but refused "Cannot resume … frozen under CRI-002" |
| 43 | Pass | CMO Declare incident: brand and region start on "Choose"; region and claim pickers; confirm step names the one live send (COM-001); UK posts not held |
| 44 | Pass | Corporate Communications Lead, COM-009: "Lift freeze"; /governance: Move to Resolved, Lift incident freeze |
| 45 | Pass | Customer 011 (Brazil) under India dated 1990-01-01: "before this notice took effect", "recorded in the person's own market"; Brazil offers "aviso de privacidade LGPD (pt-BR) v1"; English notice in Brazil refused |
| 46 | Pass (code) | Unit test R46: a NaN opt-in share is not addressable and the gate refuses |
| 47 | Pass | Claims Counsel Renew withdrawn CLM-009 (reason required): "CRQ-006 sent for signature; CLM-009 stays withdrawn until the Creative Lead and the VP of Brand have signed" |
| 48 | Pass | Withdraw CLM-006 asks a reason, lists GRD-007 and AST-023/007/008/015; after: AST-008 and AST-015 "Held" |
| 49 | Pass | Head of Brand proposes "Keeps colours bright for 30 washes": refused "wording of CLM-006, withdrawn … cannot be proposed again as new" |
| 50 | Pass | Asset check scan: "carbon neutral", "carbonneutral", "CO2 neutral", "eco-friendly" flagged under POL-004; green claim request CRQ-007 carries the POL-004 notes. Found: "guaranteed" + zero-width space + "results" not flagged (Medium V-H07) |
| 51 | Pass | Content Lead entry ENT-001 "dermatologist tested": flagged "in review in the claim library (CLM-004)"; Content Lead's Approve disabled; Publish blocked "2 items to fix … CLM-004". Note: the CMO's Approve was enabled for the same entry (publish still blocked) |
| 52 | Pass | Same AST-023: approval refused for a market outside the claim; the Approval tab names the conflict "CLM-006 is not valid in United States" |
| 53 | Pass | CMO, /localization Reviewer map, Brazil: Claims Counsel is not offered as local (culture) reviewer, only Brand Managers |
| 54 | Pass | /dam Retirement with clock 2026-12-16: AST-010 "Rights lapsed … ended on Dec 15, 2026 (talent release)" |
| 55 | Pass | PR Manager, CNT-009 Refine: claim and disclaimer lines pre-ticked "kept word for word. Edit the copy by hand to change it" |
| 56 | Pass | Toast ids match stored rows throughout (CRQ-005, CRQ-006, CRQ-007, CHG-003, PCH-002, AST-022, AST-023) |
| 57 | Pass | Store photo proof on the store checklist takes a file name only, no claim ID; the Store Manager has no /dam upload |
| 58 | Pass | ACC-002: Key Account Executive has Log a customer meeting and Plays; Distributor Account Lead has no actions; VP of Retail reads it ("edited by the account owner"), contact emails masked |
| 59 | Pass | Regional Retail Manager, India, /planning Intake: 3 India requests, no Brazil ones |
| 60 | Pass | Marketing Technology Admin, /governance: no Declare, Lift or Resolve. War room lists Claims Counsel; Claims Counsel sees CRI-003. CMO who declared CRI-003: "its freeze is lifted by someone else" |
| 61 | Pass | VP of Digital Marketing opens /commerce (5 tabs); Copywriter opens /content; Paid Media Lead has Pause/Resume on /adtech lines |
| 62 | Pass | SEO Manager (no spend rights) on /attribution MMM results: Spend, Contribution, interval, Sales per unit of spend all "Restricted". Performance Marketing Analyst sees spend (decision R62/ADT-006) |
| 63 | Pass | Campaign Manager has "Add agency" on /agencies; Rio Verde listed "Under review, No contract" |
| 64 | Pass | VP of Brand, /company-data Sales & Commercial: "Raise change" on SKU-BW-GB-1L £6.99 → £7.29 with reason: "PCH-002 raised … waits on the CMO"; list keeps £6.99; "You raised this, so someone else must decide it" |
| 65 | Pass | Production build (vite preview): Copywriter lands on /creative with the menu (Briefs & testing, Content studio, Approvals) and the Notifications bell |
| 66 | Pass | /attribution MMM results: Retail media €75,300 spend with modelled contribution; reconciliation row present |
| 67 | Pass (own check) | /approvals, /calendar, /social, /communications, /performance, /graph as CMO: 0 controls without an accessible name, 0 ARIA id references to missing elements, 0 invalid ARIA state values. axe-core itself not run (not installed) |
| 68 | Pass (code) | Unit test R68: spend on a zero-budget line is flagged over pace |
| N1 | Pass | POS Material Designer, India, /dam upload with "No claim" and text "Dermatologist tested" / "100% recyclable" / "Carbon neutral": refused, "cannot be marked No claim" |
| N2 | Pass | /planning Annual plan Edit: field "Planned (€)" in euros |
| N3 | Pass | Creative Lead sees CRQ-002 (Glow Pure) and CRQ-003 (Hearth Tea) with Approve and Reject |
| N4 | Pass | Claim asset AST-022 (CLM-003) on /assets: VP of Brand has no Review button until the Creative Lead signs; then VP signs and it is approved |

## Fixed during the re-test (9 Dec)
| # | Was | Now |
|---|---|---|
| 30 | €999,999,999 fee accepted | Fee amount refused above the shared ceiling ("No single amount above €9,337,068"); checked in the browser |
| 26 | Trillion reforecast reached the confirm step reading "goes to the CFO" (refused only on confirm) | Refused in the first dialog, Save disabled; checked in the browser |
| 38 | CMO-designed test read "Waiting on CMO, as experimentation lead" though the Chief Executive signs it (the Chief Executive does get Approve) | Card reads "Waiting on Chief Executive, as the CMO designed this test"; checked in the browser |
| V-H07 (Medium) | "guaranteed" + zero-width space + "results" passed the scan | Scan reads the copy with invisible characters removed and full-width letters folded; checked in the browser |
| N2 on /programs | "Approved budget" had no currency and 85,000 typed was stored as €79,365 | Field reads "Approved budget (€)", typed euros stored as dollars and read back as typed; checked in the browser |

## Notes
- Two apparent failures during the run were my script reading a closed dialog left in the page (rule Turn off, fee Release); both behave correctly.
- /dxp: the CMO can Approve a page whose copy uses a claim still in review; Publish is still blocked by the claim check, so nothing goes live.
