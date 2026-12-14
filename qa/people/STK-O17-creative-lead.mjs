// STK-O17 Creative Lead, Enterprise Marketing (org-chart role Creative Lead; reports to the VP of Brand; seed gives it
// all five Meridian brands, N3 of 7 Dec; its Copywriter, Graphic Designer and Multimedia Specialist hold Silk Hair only).
// Journey script for the owner's MacBook. Run: node qa/people/STK-O17-creative-lead.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O17/plan.md
// Sources read: orgRoles.ts (rights creative VA + concepts, dam VA, assets V, guardrails VA = claim sign only, approvals VA,
// execution V; no dashboard, rulebook, content, campaigns, budget), rbac.ts homeRouteOf (no Command center right, so the
// Creative Lead lands on /creative), homes.ts (no HOME_OF entry for Creative Lead: no Waiting on me / driver tiles),
// creative.ts (creativeQueueTiles CRE-011: Concepts waiting on my decision, Hand-overs from my team, Claims awaiting legal;
// canWorkOnConcepts CRE-003; canApproveDecision; decisionBlock CRE-009; copy deck CRE-006; canRunTests = Brand Manager),
// creativeNotices.ts (bell lines), DecisionsTab.tsx, ConceptsTab.tsx, CreativeHandoff.tsx, BriefDialog.tsx,
// dam ApprovalTab.tsx + dam.ts (claim-bearing asset needs Creative Lead and VP of Brand signatures), OrgQueue.tsx,
// guardrails RulesTab/ClaimsTab. Test models: src/test/cre-003-006-handoff-cpg.test.tsx, asset-lifecycle-wf004-cpg.test.tsx.
// Seed cpg (dumped with vite-node): BRF-001 Sparkle Dish Concept, 5 concepts, CTS-001 results in, no decision;
// BRF-005 Silk Hair Concept, CTS-002 results in but CTS-003 running; BRF-006 "Silk Hair salon partners, Brazil" Concept,
// no concepts, owner Campaign Manager; AST-019 Silk Hair intake asset (CLM-007); CRQ-001..004 in review; no bell items
// seeded for STK-O17. Scenario book S6 steps 21-22, 22a, 31-36d, 38, E1, E4; home drivers table.
// Not repeated here: the Creative Lead's signature on claim request CRQ-001 (STK-003 b10).
import { person } from "./_lib.mjs";

const ME = "Creative Lead, Enterprise Marketing";
const CM = "Campaign Manager, Meridian Marketing";
const CW = "Copywriter, Enterprise Marketing";
const GD = "Graphic Designer, Enterprise Marketing";
const VPB = "VP of Brand, Meridian";
const AGENCY = "Account Director, Saltmarsh Creative";

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash/;
const BRIEF = "Silk Hair salon partners, Brazil"; // BRF-006
const CONCEPT = "Salon shine that lasts a week";
const DECK_NOTE = "Name the claim source for the repair line (CLM-007 has no proof yet)";
const ASSET_NOTE = "Logo clear space too tight on the 1:1 crop; widen it";

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);

async function openTab(page, re) {
  const tab = page.getByRole("tab", { name: re }).first();
  if (await has(tab)) { await tab.click(); await wait(page, 300); return true; }
  return false;
}

async function bellText(page) {
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(bell))) return "";
  await bell.click();
  await wait(page, 500);
  const txt = await page.locator("body").innerText();
  await page.keyboard.press("Escape");
  return txt;
}

/** Open a Radix select by its trigger and pick the first option matching `want` (else the first option). */
async function choose(page, trigger, want) {
  if (!(await has(trigger))) return { matched: false, texts: [] };
  await trigger.first().click();
  const lb = page.getByRole("listbox").last();
  if (!(await lb.waitFor({ timeout: 3000 }).then(() => true).catch(() => false))) return { matched: false, texts: [] };
  const opts = lb.getByRole("option");
  const texts = await opts.allInnerTexts();
  let i = want ? texts.findIndex((x) => want.test(x)) : 0;
  const matched = i >= 0;
  if (i < 0) i = 0;
  if (texts.length) await opts.nth(i).click(); else await page.keyboard.press("Escape");
  await wait(page, 250);
  return { matched, texts };
}

/** Open a brief by its title on the Briefs tab and return its dialog. */
async function openBrief(t, page, title) {
  await t.goto("/creative?tab=briefs");
  const b = page.getByRole("button", { name: title }).first();
  if (!(await has(b))) return null;
  await b.click();
  const d = page.getByTestId("brief-dialog");
  return (await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) ? d : null;
}

/** The concept id of the card on the open board whose text matches `re`. */
async function conceptIdOf(page, re) {
  const card = page.getByTestId("concept-card").filter({ hasText: re }).first();
  return (await has(card)) ? card.getAttribute("data-concept-id") : null;
}

/** Decide the lead-queue row on /approvals (copy deck): verb is "Approve" or "Request changes". */
async function leadQueueDecide(page, rowId, verb, reason) {
  const btn = page.getByRole("button", { name: `${verb} ${rowId}` }).first();
  if (!(await has(btn))) return false;
  await btn.click();
  const c = page.getByTestId("decision-confirm");
  await c.waitFor({ timeout: 4000 }).catch(() => {});
  if (reason) await c.getByLabel(/Reason|Note|Comment/).first().fill(reason).catch(() => {});
  await c.getByRole("button", { name: verb, exact: true }).last().click();
  await wait(page, 600);
  return true;
}

let conceptId = null;

await person("STK-O17", ME, async (t) => {
  /* ---------------- a. Home and dashboard ---------------- */
  await t.step("a1 Sign-in lands the Creative Lead on Briefs & testing", async (page) => {
    const txt = await t.text();
    t.check(/\/creative/.test(page.url()), "landing page is /creative (homeRouteOf: no Command center right)");
    t.check(/Briefs & testing/.test(txt), "page title Briefs & testing");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Creative Lead/ })), "top bar shows Creative Lead");
    t.check(/Creative Lead approves each decision/.test(txt), "role note says the Creative Lead approves decisions (CRE-010)");
    t.check(!BAD.test(txt), "no undefined/NaN on the landing page");
  });

  await t.step("a2 Command center: what a Creative Lead gets on /dashboard", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(RESTRICTED.test(txt) || !/Command center/.test(txt), "no Command center right, so /dashboard is refused or sends me home (rbac: dashboard not in Creative Lead rights)");
    await t.goto("/creative");
    t.check(await has(page.getByTestId("waiting-on-me")), "a 'Waiting on me' home on my landing page (XC-008; homes.ts has no Creative Lead entry, expected FAIL)");
    t.check(/Assets waiting for my signature|signature/i.test(await t.text()), "a driver for assets waiting for my signature (scenario book S6 home table)");
  });

  await t.step("a3 Queue tiles are the creative director's levers (CRE-011)", async () => {
    const txt = await t.text();
    for (const k of ["Concepts waiting on my decision", "Hand-overs from my team", "Claims awaiting legal"]) t.check(txt.includes(k), `tile '${k}'`);
    t.check(/Hand-overs from my team[\s\S]{0,80}\b0\b/.test(txt), "0 hand-overs from my team (no copy deck seeded)");
    t.check(/Claims awaiting legal[\s\S]{0,80}\b6\b/.test(txt), "6 briefs with claims awaiting legal (BRF-002/003/004/006/007/008)");
    t.check(/Concepts waiting on my decision[\s\S]{0,80}\b1\b/.test(txt), "1 decision I can actually record (BRF-001; BRF-005 waits on running CTS-003, see bug)");
    t.check(!/\bMQLs?\b|win rate|pipeline value|ROAS|Budget utilization/i.test(txt), "no sales, media or budget KPIs on a creative home");
  });

  await t.step("a4 Data fits Meridian CPG: own brands, EUR test costs, no NaN", async (page) => {
    await openTab(page, /^Tests/);
    const txt = await t.text();
    t.check(BRANDS.test(txt), "Meridian brand names on the tests list");
    t.check(/CTS-001|CTS-002|CTS-003/.test(txt), "seeded tests CTS-001..003 listed");
    t.check(/€\s?\d|EUR/.test(txt), "test cost in EUR");
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts");
    t.check(await has(page.getByTestId("sample-shortfall")), "CTS-003 (150 per concept) warns about a short sample");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("a5 Side menu fits the role", async (page) => {
    const nav = await page.getByRole("navigation").first().innerText().catch(() => "");
    for (const n of ["Briefs & testing", "Assets", "Asset library", "Approvals", "Guardrails"]) t.check(nav.includes(n), `menu has ${n}`);
    t.check(!/Budget|Finance|Content studio|Agencies/.test(nav), "no Budget, Finance, Content studio or Agencies in the menu");
    t.check(/Brand rulebook/.test(nav), "Brand rulebook in the menu (design QA checks against it; not granted, see bug)");
  });

  /* ---------------- b. Workflows ---------------- */
  // CRE-003: a brief reaches creative. BRF-006 is at concept stage, owned by the Campaign Manager.
  await t.step("b1 Hand-off: Campaign Manager sends BRF-006 to creative, assigned to me", async (page) => {
    await t.signIn(CM);
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, `brief '${BRIEF}' opens for its owner`)) return;
    const assign = d.getByRole("combobox", { name: "Assign to" });
    t.check(await has(assign), "brief has 'Assign to'");
    const txt = await assign.innerText().catch(() => "");
    if (!/Creative Lead/.test(txt)) await choose(page, assign, /Creative Lead/);
    t.check(/Creative Lead, Enterprise Marketing/.test(await assign.innerText().catch(() => "")), "Assign to defaults to / shows the Creative Lead");
    const send = d.getByRole("button", { name: "Send to creative" });
    if (!t.check(await has(send), "Send to creative button")) return;
    await send.click();
    await wait(page, 600);
    t.check(await seen(page, /sent to creative|Sent to creative|BRF-006/i), "a confirmation that BRF-006 went to creative");
  });

  await t.step("b2 I am told and see who the brief is with", async (page) => {
    await t.signIn(ME);
    const bell = await bellText(page);
    t.check(/BRF-006[\s\S]{0,120}ready for concepts/.test(bell), "bell: 'BRF-006 ... is ready for concepts, due Dec 15. Campaign Manager ... assigned it to you.'");
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, "brief opens for me")) return;
    const handoff = await d.getByTestId("brief-handoff").innerText().catch(() => "");
    t.check(/With creative: Creative Lead, Enterprise Marketing/.test(handoff), "hand-off line names me");
    t.check(/You add and edit concepts on this brief/.test(handoff), "hand-off line says I add and edit concepts");
    t.check(!(await has(d.getByRole("button", { name: "Save brief" }))), "no Save brief: the Creative Lead edits concepts, not the brief (CRE-003)");
    await page.keyboard.press("Escape");
  });

  await t.step("b3 I add a concept on BRF-006 with a rationale", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    const add = page.getByRole("button", { name: /Add concept/ }).first();
    if (!t.check(await has(add), "Add concept for the Creative Lead")) return;
    await add.click();
    const d = page.getByTestId("concept-dialog");
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Save concept" }).click();
    t.check(await seen(page, /required|Give|Write|Choose/i, 2000), "empty concept is refused with field errors");
    await d.getByLabel("Image or file name *").fill("silk-hair-salon-partner-brazil-sketch.jpg");
    await d.getByLabel("Headline *").fill(CONCEPT);
    await d.getByLabel("Rationale *").fill("Brazilian salon partners show the repair after one wash; the stylist is the proof, not a claim.");
    await d.getByRole("button", { name: "Save concept" }).click();
    await wait(page, 600);
    conceptId = await conceptIdOf(page, new RegExp(CONCEPT));
    t.check(conceptId, "concept card on the board");
    t.check(/1 concepts? \(limit 5\)/.test(await page.getByTestId("concept-count").innerText().catch(() => "")), "concept count 1 of limit 5");
  });

  await t.step("b4 I ask the Graphic Designer for a visual, due 20 Nov", async (page) => {
    if (!t.check(conceptId, "concept from b3")) return;
    const req = page.getByRole("button", { name: `Request a visual for ${conceptId}` });
    if (!t.check(await has(req), "Request a visual button")) return;
    await req.click();
    const d = page.getByTestId("visual-request-dialog");
    await d.waitFor({ timeout: 4000 });
    t.check(/Graphic Designer, Enterprise Marketing/.test(await d.getByRole("combobox", { name: "Assign to *" }).innerText().catch(() => "")), "assignee is the Silk Hair Graphic Designer");
    await d.getByLabel("Due date *").fill("2026-10-01");
    await d.getByRole("button", { name: "Request visual" }).click();
    t.check(await seen(page, /cannot be in the past/), "a past due date is refused");
    await d.getByLabel("Due date *").fill("2026-11-20");
    await d.getByRole("button", { name: "Request visual" }).click();
    await wait(page, 500);
    t.check(/Visual needed: Graphic Designer, Enterprise Marketing, due Nov 20/.test(await page.getByTestId("concept-visual").first().innerText().catch(() => "")), "concept shows 'Visual needed ... due Nov 20'");
  });

  await t.step("b5 Hand-off: Graphic Designer links the visual from the DAM", async (page) => {
    await t.signIn(GD);
    t.check(/Visual needed on CON-\d+ Salon shine/.test(await bellText(page)), "designer's bell: visual needed, due Nov 20, from the Creative Lead");
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    t.check(!(await has(page.getByRole("button", { name: /Add concept/ }))), "designer adds no concept (not assigned the brief)");
    const link = page.getByRole("button", { name: `Link the visual for ${conceptId}` });
    if (!t.check(await has(link), "Link the visual button for the designer")) return;
    await link.click();
    const d = page.getByTestId("visual-link-dialog");
    await d.waitFor({ timeout: 4000 });
    const r = await choose(page, d.getByRole("combobox", { name: "Asset *" }), /silk-hair/i);
    t.check(r.texts.length > 0 && r.texts.every((x) => /silk/i.test(x)), "asset options are Silk Hair assets only");
    await d.getByRole("button", { name: "Link visual" }).click();
    await wait(page, 500);
  });

  await t.step("b6 I hear which asset was linked and see it on the concept", async (page) => {
    await t.signIn(ME);
    t.check(/Graphic Designer, Enterprise Marketing linked [^\n]+ to CON-\d+ on BRF-006/.test(await bellText(page)), "bell: designer linked <asset> to the concept");
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    t.check(/Visual: [^\n]+\(AST-\d+\), from Graphic Designer/.test(await page.getByTestId("concept-visual").first().innerText().catch(() => "")), "concept shows the delivered visual");
    t.check(!(await has(page.getByRole("button", { name: `Link the visual for ${conceptId}` }))), "I cannot link the visual myself (designer only)");
  });

  // CRE-006: the copy deck. Request changes, then approve.
  await t.step("b7 Hand-off: Copywriter submits a copy deck on BRF-006", async (page) => {
    await t.signIn(CW);
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, "brief opens for the Copywriter")) return;
    const deck = d.getByTestId("copy-deck");
    if (!t.check(await has(deck), "copy deck section")) return;
    await deck.getByLabel("Headline variant 1 *").fill("Salon shine that lasts a week");
    await deck.getByLabel("Headline variant 2").fill("Seu salão, em casa");
    await deck.getByLabel("Body copy *").fill("One wash with Silk Hair Repair Shampoo smooths and repairs, so hair keeps its salon shine all week.");
    await deck.getByRole("button", { name: "Submit copy deck" }).click();
    await wait(page, 600);
    t.check(await seen(page, /Waiting|waiting on/i), "deck shows it is waiting on the Creative Lead");
  });

  await t.step("b8 I find the copy deck in Approvals and request changes with a note", async (page) => {
    await t.signIn(ME);
    t.check(/BRF-006 copy deck from Copywriter, Enterprise Marketing is waiting on your review/.test(await bellText(page)), "bell: the copy deck waits on my review");
    await t.goto("/approvals");
    const row = page.getByTestId("lead-queue-row").filter({ hasText: /Copy deck from Copywriter/ }).first();
    t.check(await has(row), "copy deck row in my lead queue");
    const rc = page.getByRole("button", { name: "Request changes BRF-006 copy deck" }).first();
    if (!t.check(await has(rc), "Request changes on the copy deck row")) return;
    await rc.click();
    const c = page.getByTestId("decision-confirm");
    await c.waitFor({ timeout: 4000 }).catch(() => {});
    await c.getByRole("button", { name: "Request changes", exact: true }).last().click().catch(() => {});
    await wait(page, 300);
    t.check(await c.isVisible().catch(() => false), "Request changes without a reason is held");
    await c.getByLabel(/Reason/).first().fill(DECK_NOTE).catch(() => {});
    await c.getByRole("button", { name: "Request changes", exact: true }).last().click().catch(() => {});
    await wait(page, 600);
    t.check(!(await has(page.getByRole("button", { name: "Approve BRF-006 copy deck" }))), "row leaves my queue after the decision");
  });

  await t.step("b9 Hand-off: Copywriter reads my note and resubmits", async (page) => {
    await t.signIn(CW);
    t.check(/copy deck on BRF-006 needs changes from Creative Lead, Enterprise Marketing/.test(await bellText(page)), "Copywriter's bell carries my request with the note");
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, "brief opens")) return;
    const deck = d.getByTestId("copy-deck");
    t.check(/claim source|CLM-007/.test(await deck.innerText().catch(() => "")), "my note shows on the deck");
    await deck.getByLabel("Body copy *").fill("One wash with Silk Hair Repair Shampoo smooths hair; stylists at our São Paulo partner salons see the shine all week.");
    await deck.getByRole("button", { name: "Submit copy deck" }).click();
    await wait(page, 500);
  });

  await t.step("b10 I approve the revised copy deck; the Copywriter is told", async (page) => {
    await t.signIn(ME);
    await t.goto("/approvals");
    t.check(await leadQueueDecide(page, "BRF-006 copy deck", "Approve", "Copy cleared; claim-free wording."), "Approve BRF-006 copy deck in my queue");
    await t.signIn(CW);
    t.check(/Your copy deck on BRF-006 was approved by Creative Lead, Enterprise Marketing/.test(await bellText(page)), "Copywriter's bell: approved by the Creative Lead");
    await t.signIn(ME);
  });

  // Agency work: Saltmarsh Creative puts up concepts on its assigned campaigns' briefs.
  await t.step("b11 Hand-off: agency Account Director's view of the concept board", async (page) => {
    await t.signIn(AGENCY);
    await t.goto("/creative?tab=concepts");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "agency opens the concept board");
    t.check(!/Silk Hair salon partners|BRF-006/.test(txt), "agency does not see BRF-006 (not its campaign)");
    await openTab(page, /^Tests/);
    t.check(!/€\s?\d/.test(await t.text()), "test cost masked for the agency (canSeeTestDetail)");
    await t.signIn(ME);
  });

  // Concept decision (S6 21-22, E1). BRF-001 has CTS-001 results; BRF-005 waits on CTS-003.
  await t.step("b12 Results: I read the CTS-001 verdict and export it", async (page) => {
    await t.goto("/creative?tab=results&test=CTS-001");
    t.check(await has(page.getByTestId("result-verdict")), "verdict shown");
    t.check(await has(page.getByTestId("winner-label")), "a winner is marked");
    const ex = page.getByRole("button", { name: /Export CSV/ }).first();
    if (!t.check(await has(ex), "Export CSV on results")) return;
    const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await ex.click();
    t.check((await dl) !== null, "results CSV downloads");
  });

  await t.step("b13 Decisions: BRF-005 waits on the running in-market test", async (page) => {
    await t.goto("/creative?tab=decisions");
    const txt = await t.text();
    t.check(/The Creative Lead approves each decision/.test(txt), "decisions note names me");
    t.check(/Wait for CTS-003 results/.test(txt), "BRF-005 waits on CTS-003 (CRE-009)");
    t.check(await has(page.getByRole("button", { name: "Record a decision on BRF-001" })), "Record decision on BRF-001");
  });

  await t.step("b14 Record decision on BRF-001: a non-winner needs a reason (E1), then approve the winner", async (page) => {
    const btn = page.getByRole("button", { name: "Record a decision on BRF-001" }).first();
    if (!t.check(await has(btn) && await btn.isEnabled(), "Record decision enabled")) return;
    await btn.click();
    const d = page.getByTestId("decision-dialog");
    await d.waitFor({ timeout: 4000 });
    t.check(/Matches the winner of CTS-001/.test(await d.innerText()), "form starts on the CTS-001 winner");
    await choose(page, d.getByRole("combobox", { name: "Chosen concept *" }), /CON-005/);
    t.check(/Differs from the winner of CTS-001, so the reason must explain why/.test(await d.innerText()), "non-winner explains that the reason must say why");
    await d.getByRole("button", { name: "Approve and save" }).click();
    t.check(await seen(page, /Give the reason/), "no reason, no save");
    // back to the winner: pick the option whose hint says it matches
    for (const id of ["CON-001", "CON-002", "CON-003"]) {
      await choose(page, d.getByRole("combobox", { name: "Chosen concept *" }), new RegExp(id));
      if (/Matches the winner/.test(await d.innerText())) break;
    }
    await d.getByLabel("Reason *").fill("Highest purchase intent in CTS-001 among festive-season dish-liquid shoppers; the two-for-less line is the multi-buy story.");
    const asset = await d.getByRole("combobox", { name: "Asset record *" }).innerText().catch(() => "");
    if (!/sparkle/i.test(asset)) await choose(page, d.getByRole("combobox", { name: "Asset record *" }), /sparkle-dish/);
    t.check(/Creative Lead, Enterprise Marketing/.test(await d.innerText()) && !/Content Manager/.test(await d.innerText()), "approver shows me, not '(Content Manager)'");
    await d.getByRole("button", { name: "Approve and save" }).click();
    t.check(await seen(page, /Decision saved to BRF-001 and the asset record/), "toast: decision saved to BRF-001 and the asset record");
  });

  await t.step("b15 The decision is on the brief and the asset; tiles move", async (page) => {
    await t.goto("/creative?tab=decisions");
    t.check(await seen(page, /reference saved/), "asset record reference saved");
    t.check(!(await has(page.getByRole("button", { name: "Record a decision on BRF-001" }))), "no second decision on BRF-001");
    await t.goto("/creative");
    t.check(/Concepts waiting on my decision[\s\S]{0,80}\b(0|1)\b/.test(await t.text()), "decision tile drops after deciding");
    await t.goto("/creative?tab=decisions");
    t.check(!(await has(page.getByRole("button", { name: /^(Send back|Request changes|Reject)/ }))), "no send-back or reject on decisions (S6 22a/E1 product gap, known; shown not re-logged)");
  });

  // Asset release (S6 31-38): first signature, send back, second signature by the VP of Brand.
  await t.step("b16 Hand-off: Graphic Designer submits the Silk Hair intake asset", async (page) => {
    await t.signIn(GD);
    await t.goto("/dam?tab=intake");
    const sub = page.getByRole("button", { name: "Submit for approval" }).first();
    if (!t.check(await has(sub), "an intake asset to submit (AST-019 Silk Hair, CLM-007)")) return;
    await sub.click();
    await wait(page, 600);
    const txt = await page.locator("body").innerText();
    t.check(/Full review|Creative Lead|submitted|Held in intake/i.test(txt), "the rule check routes it (full review for a claim) or says what is missing");
  });

  await t.step("b17 I open the asset in full review and send it back with a note (36a)", async (page) => {
    await t.signIn(ME);
    await t.goto("/dam?tab=approval");
    const dec = page.getByRole("button", { name: /^Decide AST-/ }).first();
    if (!t.check(await has(dec), "a review waiting on my decision on /dam Approval")) return;
    await dec.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    t.check(await has(d.getByTestId("dam-review-subject")), "the decide dialog shows the asset, version and signatures");
    t.check(!(await has(d.getByRole("button", { name: /^Reject$/ }))), "only Approve and Send back (E4 gap: no Reject)");
    await d.getByRole("button", { name: "Send back" }).click();
    t.check(await seen(page, /Say what needs to change/), "send back needs a note");
    await d.getByLabel("Note").fill(ASSET_NOTE);
    await d.getByRole("button", { name: "Send back" }).click();
    t.check(await seen(page, /sent back/), "toast: sent back");
  });

  await t.step("b18 Hand-off: Graphic Designer reads the note and resubmits", async (page) => {
    await t.signIn(GD);
    t.check(/clear space/i.test(await bellText(page)), "designer's bell has my 'logo clear space' note");
    await t.goto("/dam?tab=intake");
    const sub = page.getByRole("button", { name: "Submit for approval" }).first();
    if (!t.check(await has(sub), "Submit for approval again after the fix")) return;
    await sub.click();
    await wait(page, 500);
  });

  await t.step("b19 I sign first; the asset still needs the VP of Brand", async (page) => {
    await t.signIn(ME);
    await t.goto("/dam?tab=approval");
    const dec = page.getByRole("button", { name: /^Decide AST-/ }).first();
    if (!t.check(await has(dec), "resubmitted review in my queue")) return;
    await dec.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    const block = d.getByTestId("dam-approve-block");
    if (await has(block)) { t.check(false, `approve blocked: ${(await block.innerText()).slice(0, 120)}`); await page.keyboard.press("Escape"); return; }
    await d.getByLabel("Note").fill("KV clear, first signature");
    await d.getByRole("button", { name: "Approve" }).last().click();
    const c = page.getByTestId("decision-confirm");
    if (await c.isVisible().catch(() => false)) { await c.getByLabel(/Reason/).first().fill("Conflict reviewed; claim wording matches CLM-007 scope.").catch(() => {}); await c.getByRole("button", { name: "Approve", exact: true }).click(); }
    t.check(await seen(page, /still needs the VP of Brand/), "toast: signed, still needs the VP of Brand");
    t.check(!(await has(page.getByRole("button", { name: /^Decide AST-019/ }))), "I cannot sign the same asset twice");
  });

  await t.step("b20 Hand-off: VP of Brand gives the second signature; I see it released", async (page) => {
    await t.signIn(VPB);
    await t.goto("/dam?tab=approval");
    const dec = page.getByRole("button", { name: /^Decide AST-/ }).first();
    if (t.check(await has(dec), "VP of Brand has the asset waiting for a second signature")) {
      await dec.click();
      await dialog(page).getByRole("button", { name: "Approve" }).last().click();
      const c = page.getByTestId("decision-confirm");
      if (await c.isVisible().catch(() => false)) { await c.getByLabel(/Reason/).first().fill("Second signature.").catch(() => {}); await c.getByRole("button", { name: "Approve", exact: true }).click(); }
      t.check(await seen(page, /approved/), "toast: approved");
    }
    await t.signIn(ME);
    await t.goto("/dam?tab=approval");
    const txt = await t.text();
    t.check(/Approved/.test(txt), "review row shows Approved");
    t.check(/Creative Lead[\s\S]{0,60}VP of Brand|signed/i.test(txt), "decided-by shows both signers");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: what is waiting on me in Approvals", async (page) => {
    await t.goto("/approvals");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Approvals opens");
    t.check(!BAD.test(txt), "no undefined/NaN");
    t.check(await has(page.getByTestId("lead-queue")) || /Nothing waiting|no items/i.test(txt), "a queue of my team's hand-overs (or an empty state)");
  });

  await t.step("c2 Search for the Silk Hair salon film before its rights run out", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("silk-hair-salon-routine");
    t.check(await seen(page, /silk-hair-salon-routine|AST-010/), "search finds AST-010");
    await page.keyboard.press("Escape");
    await t.goto("/dam");
    await page.getByPlaceholder(/Search/i).first().fill("salon-routine").catch(() => {});
    await wait(page);
    const txt = await t.text();
    t.check(/AST-010|silk-hair-salon-routine/.test(txt), "AST-010 in the DAM");
    t.check(/Dec 15, 2026|2026-12-15|expir/i.test(txt), "its 15 Dec 2026 expiry is visible");
  });

  await t.step("c3 Design QA: compare the BRF-005 concepts side by side", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    t.check((await page.getByTestId("concept-card").count()) >= 3, "three Silk Hair concepts (CON-006..008)");
    t.check(await has(page.getByTestId("concept-compare")) || await has(page.getByRole("button", { name: /Compare/ })), "a way to compare concepts");
    const pv = page.getByRole("button", { name: /^Preview CON-/ }).first();
    if (await has(pv)) { await pv.click(); await wait(page); t.check(await dialog(page).isVisible().catch(() => false), "concept preview opens"); await page.keyboard.press("Escape"); }
    t.check(await seen(page, /In test/), "concepts in the running test are marked In test");
  });

  await t.step("c4 Concept versions: edit my BRF-006 concept and keep the change", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    const id = conceptId ?? (await conceptIdOf(page, new RegExp(CONCEPT)));
    const ed = id ? page.getByRole("button", { name: `Edit ${id}` }) : null;
    if (!t.check(ed && (await has(ed)), "Edit on my concept")) return;
    await ed.click();
    const d = page.getByTestId("concept-dialog");
    await d.getByLabel("Headline *").fill(`${CONCEPT}, from São Paulo`);
    await d.getByRole("button", { name: "Save concept" }).click();
    await wait(page, 500);
    t.check(await seen(page, /from São Paulo/), "edited headline on the card");
  });

  await t.step("c5 Claim library: sign what waits on me, no rule editing (GRD-011)", async (page) => {
    await t.goto("/guardrails?tab=claims");
    const txt = await t.text();
    t.check(/CRQ-002|CRQ-003/.test(txt), "claim requests listed");
    t.check(await has(page.getByRole("button", { name: /^Approve CRQ-00[234]/ })), "Approve on a claim request waiting on the Creative Lead");
    await t.goto("/guardrails?tab=rules");
    t.check(!(await has(page.getByRole("button", { name: "New rule" }))), "no New rule");
    t.check(!(await has(page.getByRole("button", { name: /^Edit GR/ }))), "no Edit on rules");
  });

  await t.step("c6 Follow my team's production tasks on the task board", async (page) => {
    await t.goto("/execution?tab=board");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "task board opens (execution V)");
    t.check(!(await has(page.getByRole("button", { name: /New task/ }))), "no New task (view only)");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c7 Asset library: filter Silk Hair, open an approved pack shot", async (page) => {
    await t.goto("/assets");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Asset library opens");
    t.check(/silk-hair-repair-duo-packshot|AST-011/.test(txt), "AST-011 Silk Hair pack shot listed");
    t.check(!(await has(page.getByRole("button", { name: /^Upload/ }))), "no Upload (assets V)");
  });

  await t.step("c8 Ask MarCom what waits on my signature this week", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("Which Silk Hair assets and concepts are waiting on my signature or decision, and which asset rights expire before the Brazil launch?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/AST-|CON-|BRF-|Silk Hair/.test(conv), "answer names Silk Hair records");
    t.check(!/Budget utilization|€\s?\d{3},\d{3}/.test(conv), "no budget money in the creative answer");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Pages outside the creative role are refused", async () => {
    for (const r of ["/budget", "/content", "/campaigns", "/agencies", "/admin"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} refused`);
    }
  });

  await t.step("d2 Brief ownership stays with brief owners", async (page) => {
    await t.goto("/creative?tab=briefs");
    t.check(!(await has(page.getByRole("button", { name: /New brief/ }))), "no New brief for the Creative Lead");
    const d = await openBrief(t, page, BRIEF);
    if (d) {
      t.check(!(await has(d.getByRole("button", { name: "Send to creative" }))), "no Send to creative (owner only)");
      t.check(!(await has(d.getByRole("button", { name: "Close brief" }))), "no Close brief (owner only)");
      await page.keyboard.press("Escape");
    }
  });

  await t.step("d3 Tests are the Brand Manager's: no Set up a test", async (page) => {
    await t.goto("/creative?tab=tests");
    t.check(!(await has(page.getByRole("button", { name: /Set up a test/ }))), "no Set up a test");
  });

  await t.step("d4 No asset upload or submit for the approver (separation of duties)", async (page) => {
    await t.goto("/dam?tab=intake");
    t.check(!(await has(page.getByRole("button", { name: /Upload a master/ }))), "no Upload a master");
    t.check(!(await has(page.getByRole("button", { name: "Submit for approval" }))), "no Submit for approval");
  });

  await t.step("d5 A fast-track (no claim) asset is the Brand Manager's, not mine", async (page) => {
    await t.goto("/dam?tab=approval");
    const txt = await t.text();
    t.check(/Brand Manager/.test(txt), "the page names the Brand Manager for the fast track");
    t.check(await has(page.getByRole("button", { name: /^Open AST-/ })) || /No reviews|empty/i.test(txt), "reviews listed for reading");
  });

  await t.step("d6 MUST be able to: open every page my rights name", async () => {
    for (const r of ["/creative", "/dam", "/assets", "/approvals", "/guardrails", "/execution"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} opens`);
    }
    await t.goto("/rulebook");
    t.check(!RESTRICTED.test(await t.text()), "/rulebook opens for design QA (expected FAIL, see bug)");
  });
});
