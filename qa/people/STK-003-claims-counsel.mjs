// STK-003 Claims Counsel, Enterprise Legal (app role Legal/Compliance Reviewer; holds every Meridian brand).
// Journey script for the owner's MacBook. Run: node qa/people/STK-003-claims-counsel.mjs
// Sources read: rbac.ts (nav: approvals, guardrails, creative, dam, governance, rulebook, approvalgov, privacy,
// aicontext, access ...; no budget/finance/reports/admin/people), roleMatrix.ts (approve on guardrails, dam,
// approvals, creative, privacy; content edit), homes.ts (Legal home drivers), contentRoute.ts (CONT-005 Claims
// review WFS-030 for price-promotion copy), guardrailRequests.ts (claim route: Creative Lead, VP of Brand, then
// Claims Counsel), approvalGov.ts (governed chains: Pricing has no legal step), creative/ClaimsTab.tsx (brief claims),
// seed cpg: APR-025 / CNT-024 "December price-off shelf talker", CRQ-001..004, CLM-001..009, CRI-002, NTF-025.
// Scenario book S5 steps 9-12a, 42-43c, 53-58, 67, E1, E5, E10, E12. Known issues from code-C1.csv are shown,
// not re-logged: a Claims stage with no eligible approver auto-approves; "2+1"/"BOGO" copy skips Claims review.
import { person } from "./_lib.mjs";

const ME = "Claims Counsel, Enterprise Legal";
const CL = "Content Lead, Enterprise Marketing";
const CM = "Campaign Manager, Meridian Marketing";
const CRL = "Creative Lead, Enterprise Marketing";
const VPB = "VP of Brand, Meridian";
const AGENCY = "Account Director, Saltmarsh Creative";

const TALKER = /December price-off shelf talker/;
const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash/;
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();

/** Type a reason into the open confirm dialog (DecisionConfirm or the approvals decision dialog) and press its verb. */
async function confirmWith(page, verb, reason) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (reason) await d.locator("#decision-confirm-reason, #decision-comment, #claims-note, textarea").first().fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(500);
}

async function openTab(page, re) {
  const tab = page.getByRole("tab", { name: re }).first();
  if (await has(tab)) { await tab.click(); await page.waitForTimeout(300); return true; }
  return false;
}

async function bellText(page) {
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(bell))) return "";
  await bell.click();
  await page.waitForTimeout(500);
  const txt = await page.locator("body").innerText();
  await page.keyboard.press("Escape");
  return txt;
}

await person("STK-003", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as Claims Counsel with the legal home", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/i.test(txt), "page title Command center");
    t.check(await has(page.getByTestId("waiting-on-me")), "'Waiting on me' card (homes.ts, XC-008)");
    t.check(/Start here as Legal\/Compliance Reviewer/.test(txt), "Start here card for the legal role");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Claims Counsel/ })), "top bar shows Claims Counsel");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
  });

  await t.step("a2 Driver tiles are the claims levers, not marketing KPIs", async (page) => {
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    for (const k of ["Claims awaiting review", "Claim requests in review", "Claims expiring in 90 days", "Assets with claim conflicts", "Approvals past SLA"])
      t.check(tiles.includes(k), `driver tile '${k}'`);
    t.check(/Claim requests in review[\s\S]{0,60}\b4\b/.test(tiles), "4 claim requests in review (CRQ-001..004 seeded)");
    t.check(/Claims awaiting review[\s\S]{0,60}\b2\b/.test(tiles), "2 claims awaiting review (CLM-004 In review, CLM-005 Under review)");
    const txt = await t.text();
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|pipeline value|ROAS/i.test(txt), "no sales/performance KPIs on the legal home");
  });

  await t.step("a3 Money and data fit a legal reviewer in Meridian (EUR, no budgets)", async () => {
    const txt = await t.text();
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts (reporting currency EUR)");
    t.check(!/Budget utilization[\s\S]{0,40}€\s?\d/.test(txt), "budget figures not shown to legal (BUDGET_LINE_ROLES excludes legal)");
    t.check(/Meridian/.test(txt), "header says Meridian");
    t.check(BRANDS.test(await t.page.locator("body").innerText()), "Meridian brand names on the page");
  });

  await t.step("a4 Start here leads to where claims are decided", async (page) => {
    const card = await t.text();
    t.check(/Approvals/.test(card) && /Governance & crisis/.test(card) && /Brand rulebook/.test(card), "Start here lists Approvals, Governance & crisis, Brand rulebook");
    t.check(await has(page.getByRole("link", { name: /Guardrails|Claim library/i })), "Start here links the claim library on /guardrails (claim requests are signed there, S5 9-12)");
    t.check(/Claims review|Briefs & testing/i.test(card), "Start here points to the brief Claims review tab (/creative?tab=claims)");
  });

  await t.step("a5 Bell holds the legal notices (CRI-002 frozen sends, AST-012 expiry)", async (page) => {
    const txt = await bellText(page);
    t.check(/frozen under CRI-002/.test(txt), "NTF-025: Hearth Tea sends frozen under CRI-002, legal clearance needed");
    t.check(/glow-pure-model-portrait-brazil\.jpg expired/.test(txt), "NTF-002: expired asset still live on the Brazil page");
  });

  /* ---------------- b. Workflows ---------------- */
  // CONT-005: price-promotion copy passes Claims review (WFS-030) after peer review, before brand approval.
  await t.step("b1 My approvals queue before the hand-off", async (page) => {
    await t.goto("/approvals");
    const txt = await t.text();
    t.check(/My queue/.test(txt), "My queue tab");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }))), "CNT-024 not yet waiting on me (still at peer review)");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("b2 Hand-off: Content Lead approves the shelf talker at peer review", async (page) => {
    await t.signIn(CL);
    await t.goto("/approvals");
    const ap = page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }).first();
    if (!t.check(await has(ap), "Content Lead has APR-025 (peer review of CNT-024)")) return;
    await ap.click();
    await confirmWith(page, "Approve", "Copy reads well; 10% off needs legal on the reference price.");
    t.check(await seen(page, /Claims review|Claims Counsel/), "the toast or row names the next stage: Claims review (Claims Counsel)");
    await t.goto("/content/CNT-024");
    t.check(/In Review/.test(await t.text()), "CNT-024 stays In Review (not Approved) while Claims review is open");
  });

  await t.step("b3 Claims Counsel is told and finds the Claims review in the queue", async (page) => {
    await t.signIn(ME);
    await t.goto("/approvals");
    const txt = await bellText(page);
    t.check(/CNT-024[\s\S]{0,80}waiting on your Claims review/.test(txt), "bell: 'CNT-024 December price-off shelf talker is waiting on your Claims review.'");
    t.check(await seen(page, TALKER), "CNT-024 listed in my queue");
    t.check(await has(page.getByRole("button", { name: /^Request changes: December price-off shelf talker/ })), "Request changes offered");
    t.check(await has(page.getByRole("button", { name: /^Reject: December price-off shelf talker/ })), "Reject offered");
  });

  await t.step("b4 Substantiation: the decision dialog shows the copy, version and claims", async (page) => {
    const b = page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }).first();
    if (!t.check(await has(b), "Approve on CNT-024")) return;
    await b.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    const dt = await d.innerText();
    t.check(/V1|Version under decision/.test(dt), "dialog names the version under decision (CV-033 V1)");
    t.check(/10% off|Claims|Review findings/.test(dt), "dialog shows the copy or its claims/findings to substantiate against");
    t.check(/Claims review/.test(dt), "dialog says this is the Claims review stage");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("b5 Request changes needs a comment, then returns the talker", async (page) => {
    const b = page.getByRole("button", { name: /^Request changes: December price-off shelf talker/ }).first();
    if (!t.check(await has(b), "Request changes on CNT-024")) return;
    await b.click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Request changes", exact: true }).last().click();
    t.check(await d.isVisible(), "an empty comment keeps the dialog open");
    await confirmWith(page, "Request changes", "State the reference price and the promotion dates on the talker; '10% off' alone is not substantiated (POL-001).");
    t.check(await seen(page, /Requested changes on/), "toast: Requested changes on 'December price-off shelf talker'");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }))), "CNT-024 leaves my queue");
  });

  await t.step("b6 Hand-off: Campaign Manager sees the rework and the counsel's note", async (page) => {
    await t.signIn(CM);
    await t.goto("/content/CNT-024");
    const txt = await t.text();
    t.check(/Rework/.test(txt), "CNT-024 is in Rework");
    t.check(/reference price/.test(txt) || /reference price/.test(await bellText(page)), "the owner can read Claims Counsel's note (page or bell)");
    const edit = page.getByRole("button", { name: "Edit copy" });
    if (!t.check(await has(edit), "owner can Edit copy")) return;
    await edit.click();
    await page.locator("#edit-copy").fill("Sparkle Dish 500 ml: 10% off the EUR 3.49 shelf price, 1-31 December 2026, at participating Synthetic Grocery Group B stores.");
    await page.getByRole("button", { name: "Save as new version" }).click();
    t.check(await seen(page, /current version|V1\.1|V2/), "new version saved");
  });

  // S5 42-43c: the reworked item is resubmitted through Approval governance.
  await t.step("b7 Hand-off: Campaign Manager raises the reworked talker for approval", async (page) => {
    await t.goto("/approval-governance?raise=CNT-024");
    const d = dialog(page);
    if (!t.check(await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false), "Raise an approval dialog opens for CNT-024")) return;
    const dt = await d.innerText();
    t.check(/Approval chain/.test(dt), "an approval chain is chosen");
    t.check(/Legal review|Claims review|Claims Counsel/.test(dt), "price-promotion copy keeps a legal step on its chain (CONT-005); today the default is the Pricing chain with no legal step");
    await d.getByRole("button", { name: "Raise approval" }).click();
    t.check(await seen(page, /Raised .* on December price-off shelf talker/), "toast: Raised ... on December price-off shelf talker");
  });

  await t.step("b8 Claims Counsel sees the resubmitted talker in the governed queue", async (page) => {
    await t.signIn(ME);
    await t.goto("/approval-governance?tab=queue");
    const tab = await page.getByRole("tab", { name: /^Queue/ }).first().innerText().catch(() => "");
    t.check(/yours/.test(tab), "Queue tab counts items that are mine");
    t.check(await seen(page, TALKER), "the resubmitted talker reaches Claims Counsel (S5 42)");
    const ap = page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }).first();
    if (await has(ap)) {
      await ap.click();
      await confirmWith(page, "Approve", "Reference price and dates now stated; cleared for the December price-off.");
      t.check(await seen(page, /Approved/), "approved (S5 43)");
    }
  });

  // S5 9-12, WF-003: claim requests signed by Creative Lead, VP of Brand, then Claims Counsel.
  await t.step("b9 Claim library: requests wait on the business signers first", async (page) => {
    await t.goto("/guardrails?tab=claims");
    const txt = await t.text();
    t.check(/Claim requests/.test(txt), "Claim requests table");
    t.check(/CRQ-001/.test(txt) && /CRQ-004/.test(txt), "CRQ-001..004 listed");
    t.check(/Waiting on Creative Lead/.test(txt), "route text says the request waits on the Creative Lead");
    t.check(!(await has(page.getByRole("button", { name: "Approve CRQ-001" }))), "no Approve for me before the signers");
    t.check(await has(page.getByRole("button", { name: "Reject CRQ-004" })), "I can still reject a request on the route");
    t.check(!/Standard legal boilerplate|committed to independent verification/.test(txt), "claim library holds Meridian product claims, not template text (CLM-001, CLM-002)");
  });

  await t.step("b10 Hand-off: Creative Lead signs CRQ-001", async (page) => {
    await t.signIn(CRL);
    await t.goto("/guardrails?tab=claims");
    const ap = page.getByRole("button", { name: "Approve CRQ-001" });
    if (!t.check(await has(ap), "Creative Lead has Approve on CRQ-001")) return;
    await ap.click();
    await confirmWith(page, "Approve", "Soak test design matches the pack shot; fine creatively.");
    t.check(await seen(page, /VP of Brand|waiting/i), "next signer named");
  });

  await t.step("b11 Hand-off: VP of Brand signs CRQ-001", async (page) => {
    await t.signIn(VPB);
    await t.goto("/guardrails?tab=claims");
    const ap = page.getByRole("button", { name: "Approve CRQ-001" });
    if (!t.check(await has(ap), "VP of Brand has Approve on CRQ-001")) return;
    await ap.click();
    await confirmWith(page, "Approve", "Brand agrees: grease claim fits the Sparkle Dish positioning.");
    t.check(await seen(page, /Claims Counsel|waiting/i), "toast says it now waits on Claims Counsel");
  });

  await t.step("b12 I open the proof and approve CRQ-001; it enters the library", async (page) => {
    await t.signIn(ME);
    await t.goto("/guardrails?tab=claims");
    t.check(await seen(page, /Signed by Creative Lead and VP of Brand, waiting on you/), "route text: waiting on you");
    const txt = await bellText(page);
    t.check(/CRQ-001/.test(txt), "bell tells me CRQ-001 needs my signature");
    const ap = page.getByRole("button", { name: "Approve CRQ-001" });
    if (!t.check(await has(ap), "Approve CRQ-001 for me now")) return;
    await ap.click();
    const d = dialog(page);
    const facts = await d.getByTestId("claim-approve-facts").innerText().catch(() => "");
    t.check(/Wording/.test(facts) && /Markets/.test(facts) && /Expires/.test(facts), "dialog shows wording, proof, markets, expiry");
    const proof = d.getByRole("button", { name: "Open proof for CRQ-001" });
    if (await has(proof)) {
      await proof.click();
      t.check(await seen(page, /Proof for CRQ-001/), "proof sheet opens");
      await page.getByRole("button", { name: "Close" }).last().click();
    }
    await d.getByRole("button", { name: "Approve", exact: true }).last().click();
    t.check(await d.isVisible().catch(() => false), "an empty evidence note is refused (note required)");
    await confirmWith(page, "Approve", "In-house soak test INS-002 supports 'one wash' on dried-on grease; valid for listed markets.");
    t.check(await seen(page, /CLM-0\d\d/), "CRQ-001 now shows its new claim id");
  });

  await t.step("b13 Reject path: CRQ-004 green claim rejected with a reason (S5 E1)", async (page) => {
    const rj = page.getByRole("button", { name: "Reject CRQ-004" });
    if (!t.check(await has(rj), "Reject CRQ-004")) return;
    await rj.click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Reject", exact: true }).last().click();
    t.check(await d.isVisible(), "a rejection without a reason is refused");
    await confirmWith(page, "Reject", "70% less plastic needs a weight-based comparison against the 750 ml bottle under UK green claims guidance (POL-004); none is attached.");
    t.check(await seen(page, /Rejected/), "CRQ-004 shows Rejected");
    t.check(!(await has(page.getByRole("button", { name: /^(Request changes|Send back) CRQ-/ }))), "no Request changes on claim requests (S5 12a gap, known)");
  });

  await t.step("b14 Renew the expired CLM-008 (S5 53-54)", async (page) => {
    const rn = page.getByRole("button", { name: "Renew CLM-008" });
    if (!t.check(await has(rn), "Renew offered on the expired CLM-008")) return;
    await rn.click();
    const d = dialog(page);
    await d.locator("#renew-expiry").fill("2027-10-31").catch(() => {});
    await d.getByRole("button", { name: "Send for signature" }).click();
    t.check(await d.isVisible(), "renewal without a reason is refused");
    await d.locator("#renew-reason").fill("New independent service survey (Oct 2026) re-ranks Glow Pure first; report on /research.");
    await d.getByRole("button", { name: "Send for signature" }).click();
    t.check(await seen(page, /sent for signature/), "toast: renewal sent for signature");
  });

  await t.step("b15 Withdraw CLM-007 shows what relies on it and needs a reason (S5 57-58)", async (page) => {
    const w = page.getByRole("button", { name: "Withdraw CLM-007" });
    if (!t.check(await has(w), "Withdraw on the approved CLM-007")) return;
    await w.click();
    const d = dialog(page);
    const dt = await d.innerText();
    t.check(/briefs reopen|held until/i.test(dt), "dialog says what happens to briefs, assets and sends");
    await d.getByRole("button", { name: "Withdraw", exact: true }).last().click();
    t.check(await d.isVisible(), "withdrawal without a reason is refused");
    await confirmWith(page, "Withdraw", "Competitor challenge upheld: the 62% figure came from a four-week test with too few users.");
    t.check(await seen(page, /CLM-007 withdrawn/), "toast: CLM-007 withdrawn");
  });

  await t.step("b16 Brief claims review: clear one, send one back", async (page) => {
    await t.goto("/creative?tab=claims");
    const txt = await t.text();
    t.check(/Claims review/.test(txt), "Claims review tab on Briefs & testing");
    const clear = page.getByRole("button", { name: /^Clear claims on BRF-/ }).first();
    const back = page.getByRole("button", { name: /^Send back BRF-/ }).first();
    t.check((await has(clear)) || (await has(back)) || /No claims to review in this scope/.test(txt), "rows with Clear/Send back, or an explained empty state");
    if (await has(back)) {
      await back.click();
      const d = dialog(page);
      await d.getByRole("button", { name: "Send back" }).click();
      t.check(await d.isVisible(), "send back needs 'What must change'");
      await d.locator("#claims-note").fill("Quote CLM-003 word for word: 'Cuts through grease in cold water'.").catch(() => {});
      await d.getByRole("button", { name: "Send back" }).click();
      t.check(await seen(page, /sent back/), "toast: claims sent back");
    }
    if (await has(clear)) {
      await clear.click();
      if (await has(page.getByRole("dialog"))) await confirmWith(page, "Clear", "Incident does not touch this claim's wording.");
      t.check(await seen(page, /cleared|Cannot clear/), "cleared, or blocked with a reason (withdrawn/expired claim)");
    }
  });

  // Known C1 issue: price copy can skip Claims review. Shown on the governed path (Pricing chain) and the agency path.
  await t.step("b17 Known issue shown: a '2+1 / BOGO' draft submitted by the agency never reaches me", async (page) => {
    await t.signIn(AGENCY);
    await t.goto("/content/CNT-004");
    const edit = page.getByRole("button", { name: "Edit copy" });
    if (await has(edit) && (await edit.isEnabled())) {
      await edit.click();
      await page.locator("#edit-copy").fill("Glow Pure serum: 2+1 on all 30 ml bottles this weekend, or BOGO on the travel size. Dermatologist tested.");
      await page.getByRole("button", { name: "Save as new version" }).click();
      await page.waitForTimeout(400);
    }
    const sub = page.getByRole("button", { name: "Submit for review" });
    if (await has(sub) && (await sub.isEnabled())) { await sub.click(); await page.waitForTimeout(500); }
    await t.signIn(ME);
    await t.goto("/approvals");
    t.check(await seen(page, /Glow Pure serum launch email/), "a promo-mechanic draft ('2+1', 'BOGO', 'Dermatologist tested') reaches Claims review (code-C1: it does not)");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Search for the disputed 'Zero added sugar' claim", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Zero added sugar");
    t.check(await seen(page, /Zero added sugar/), "search finds the claim (CLM-005 / CRQ-003)");
    await page.keyboard.press("Escape");
  });

  await t.step("c2 Crisis center: CRI-002 frozen Hearth Tea sends wait on legal", async () => {
    await t.goto("/governance");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Governance & crisis open");
    t.check(/CRI-002|Hearth Tea/.test(txt), "CRI-002 Hearth Tea incident visible");
    t.check(/frozen|freeze/i.test(txt), "frozen sends are listed");
  });

  await t.step("c3 Audit trail: find my APR-009 rejection and export it", async (page) => {
    await openTab(page, /Audit trail/);
    const txt = await t.text();
    t.check(/APR-009|POL-005/.test(txt), "my rejection of the serum launch page is in the trail");
    const ex = page.getByRole("button", { name: /Export/ }).first();
    if (!t.check(await has(ex), "Export on the audit trail")) return;
    const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await ex.click();
    t.check((await dl) !== null, "a CSV downloads");
  });

  await t.step("c4 Brand rulebook: legal clauses and claim policies", async (page) => {
    await t.goto("/rulebook");
    await openTab(page, /Legal/);
    const txt = await t.text();
    t.check(/POL-00[1-5]|clause/i.test(txt), "claim policies or the legal clause library shown");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c5 DAM: the expired Brazil portrait still on a live page", async (page) => {
    await t.goto("/dam");
    await page.getByPlaceholder(/Search/i).first().fill("portrait").catch(() => {});
    await page.waitForTimeout(400);
    const txt = await t.text();
    t.check(/glow-pure-model-portrait-brazil|AST-012/.test(txt), "AST-012 found");
    t.check(/Expired|expired/.test(txt), "shown as expired");
  });

  await t.step("c6 Privacy: the legal-complaint suppression is in place", async () => {
    await t.goto("/privacy");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Privacy open");
    t.check(/CS-2026-0412|legal-complaint|Suppression/i.test(txt) || /suppression/i.test(txt), "suppression list with the CS-2026-0412 entry");
  });

  await t.step("c7 Ask MarCom which claims expire and what waits on me", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("Which approved claims expire in the next 90 days, and what is waiting on my claims review?");
    await page.getByRole("button", { name: "Send question" }).click();
    await page.waitForTimeout(2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/CLM-|claim/i.test(conv), "answer speaks about claims");
    t.check(!/€\s?\d/.test(conv), "no budget money in the answer to legal");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c8 Approval governance risk tiers explain why legal sees an item", async (page) => {
    await t.goto("/approval-governance?tab=chains");
    const txt = await t.text();
    t.check(/Claims review|Legal review/.test(txt), "chains show the legal step");
    t.check(/Pricing/.test(txt), "Pricing chain listed");
    t.check(!(await has(page.getByRole("button", { name: /^(New chain|Edit chain|Edit)/ }))), "legal does not edit chains (CMO and Head of Brand do)");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Money and admin pages are refused", async () => {
    for (const r of ["/budget", "/finance", "/admin", "/people", "/reports"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} restricted for legal`);
    }
  });

  await t.step("d2 Campaign budgets are masked for legal", async (page) => {
    await t.goto("/campaigns");
    const row = page.getByRole("link", { name: /Glow Pure Lightweight Serum Launch/ }).first();
    if (await has(row)) { await row.click(); await page.waitForLoadState("networkidle"); }
    const txt = await t.text();
    t.check(!/€\s?\d/.test(txt) || /Restricted/.test(txt), "no budget euro figures, or they read Restricted");
    t.check(!(await has(page.getByRole("button", { name: /^(New campaign|Edit campaign|Launch|Go live)/ }))), "legal cannot create, edit or launch campaigns");
  });

  await t.step("d3 Legal does not author the claims it signs", async (page) => {
    await t.goto("/guardrails?tab=claims");
    t.check(!(await has(page.getByRole("button", { name: /Propose claim/ }))), "no Propose claim for legal");
    t.check(!(await has(page.getByRole("button", { name: /^Override CLM-/ }))), "no brand Override for legal");
  });

  await t.step("d4 Claim route order: no signature before the business signers", async (page) => {
    t.check(!(await has(page.getByRole("button", { name: "Approve CRQ-002" }))), "CRQ-002 not signable yet by Claims Counsel");
    t.check(!(await has(page.getByRole("button", { name: "Approve CRQ-003" }))), "CRQ-003 not signable yet by Claims Counsel");
  });

  await t.step("d5 Separation of duties: the reviewer cannot rewrite copy it then approves", async (page) => {
    await t.goto("/content/CNT-003");
    const txt = await t.text();
    t.check(/Rework/.test(txt), "CNT-003 (my changes request APR-010) is in Rework");
    const edit = page.getByRole("button", { name: "Edit copy" });
    const canEdit = (await has(edit)) && (await edit.isEnabled());
    t.check(!canEdit, "Claims Counsel is not offered Edit copy on content they review (roleMatrix gives legal content edit; SoD checks only the owner)");
    const ai = page.getByRole("button", { name: /^Generate draft with AI/ }).first();
    t.check(!(await has(ai)) || (await ai.isDisabled()), "no AI draft generation for the reviewer");
  });

  await t.step("d6 A closed decision cannot be decided again", async (page) => {
    await t.goto("/approvals/APR-009");
    const txt = await t.text();
    t.check(/Rejected/.test(txt), "APR-009 reads Rejected");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Request changes|Reject)(:|$)/ }))), "no decision buttons on a closed approval");
  });

  await t.step("d7 Pages Claims Counsel must reach are open", async () => {
    for (const r of ["/approvals", "/guardrails", "/creative", "/dam", "/governance", "/rulebook", "/approval-governance", "/privacy", "/ai-context"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} open`);
    }
  });
});
