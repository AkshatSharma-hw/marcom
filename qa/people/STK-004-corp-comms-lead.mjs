// STK-004 Corporate Communications Lead, Meridian (app role Corporate Comms Manager; crisis lead).
// Journey script for the owner's MacBook. Run: node qa/people/STK-004-corp-comms-lead.mjs
// Sources read: rbac.ts (nav), roleMatrix.ts (communications edit, approvals approve, governance create),
// crisisFreeze.ts (R43 scope, R60 declarer may not lift or approve own incident's work), crisis.ts (sendsToFreeze,
// freezeIncidentFor), GovernancePage.tsx (Declare incident, Move to Resolved, Start post-mortem),
// CommunicationDetail.tsx (Request legal clearance, Lift freeze), commsReview.ts (COMM-003 reviewer),
// PRMediaPage.tsx + PrRecordDialogs.tsx, InternalCommsPage.tsx, ListeningPage.tsx (Record response),
// social/ComposerTab.tsx + socialClaims.ts, seed cpg/delivery.ts (CRI-002, COM-006..026, APR-013..017).
// Scenario book S3 (Claim and label crisis): steps 7-17, 24-33, 39-42, 83-85, 93-95, E2; role drivers table.
import { person } from "./_lib.mjs";

const ME = "Corporate Communications Lead, Meridian";
const CMO = "Chief Marketing Officer, Meridian";
const COUNSEL = "Claims Counsel, Enterprise Legal";
const PR_US = "PR Manager, United States";
const INTERNAL = "Internal Communications Manager, Meridian";
const CEO = "Chief Executive, Meridian Consumer Group";

const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash/;
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const bodyText = (page) => page.locator("body").innerText({ timeout: 5000 }).catch(() => "");

/** Pick an option in a Radix select found by its accessible name. */
async function pick(page, label, re, scope = page) {
  const cb = scope.getByRole("combobox", { name: label }).first();
  if (!(await has(cb))) return false;
  await cb.click();
  const opts = page.getByRole("option");
  await opts.first().waitFor({ timeout: 3000 }).catch(() => {});
  const o = re ? opts.filter({ hasText: re }).first() : opts.first();
  if (await has(o)) { await o.click(); return true; }
  if (await has(opts.first())) await opts.first().click();
  return false;
}

/** Type a reason into the open DecisionConfirm and press its verb. */
async function confirmWith(page, verb, reason) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (reason) {
    const box = d.locator("#decision-confirm-reason, #decision-comment, textarea").first();
    if (await has(box)) await box.fill(reason);
  }
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(500);
}

/** Open the bell and return its text. */
async function bell(page) {
  const b = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(b))) return "";
  await b.click();
  await page.waitForTimeout(400);
  const txt = await bodyText(page);
  await page.keyboard.press("Escape");
  return txt;
}

/** Decide an approval from the inbox by its subject title: verb is "Approve" or "Request changes". */
async function decide(page, t, title, verb, comment) {
  await t.goto("/approvals");
  const quick = page.getByRole("button", { name: new RegExp(`^${verb}: ${title}`) }).first();
  if (await has(quick)) {
    await quick.click();
  } else {
    const row = page.getByText(title).first();
    if (!(await has(row))) return false;
    await row.click();
    await page.waitForTimeout(500);
    const b = page.getByRole("button", { name: verb, exact: true }).first();
    if (!(await has(b))) return false;
    await b.click();
  }
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 }).catch(() => {});
  const box = d.locator("#decision-confirm-reason, #decision-comment, textarea").first();
  if (comment && (await has(box))) await box.fill(comment);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(600);
  return true;
}

/** Fill and confirm the Declare incident dialog. Returns the dialog text read before confirming. */
async function declare(page, { title, severity, brand, region, summary, freeze, confirm = true }) {
  await page.getByRole("button", { name: "Declare incident" }).first().click();
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#cri-title").fill(title);
  await pick(page, /Severity/, new RegExp(`^${severity}`), d);
  await pick(page, /^Brand/, brand, d);
  await pick(page, /^Region|Market/, region, d);
  await d.locator("#cri-summary").fill(summary);
  const box = d.locator("#cri-freeze");
  if (await has(box)) {
    const on = (await box.getAttribute("data-state")) === "checked";
    if (on !== freeze) await box.click();
  }
  const before = await d.innerText();
  const go = d.getByRole("button", { name: "Declare incident" }).last();
  const enabled = await go.isEnabled().catch(() => false);
  if (!confirm || !enabled) return { before, enabled };
  await go.click();
  await page.waitForTimeout(400);
  const c = dialog(page);
  const confirmText = await c.innerText().catch(() => "");
  await confirmWith(page, "Declare", "Declared from the Shelf Check enquiry and the listening spike.");
  return { before, enabled, confirmText };
}

await person("STK-004", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as the Corporate Communications Lead", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/.test(txt), "page title Command center");
    t.check(/Start here as Corporate Comms Manager/.test(txt), "Start here card for the Corporate Comms role");
    t.check(/Communications/.test(txt) && /PR & media/.test(txt) && /Governance & crisis/.test(txt), "Start here lists Communications, PR & media, Governance & crisis");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Corporate Communications Lead/ })), "top bar shows the Corporate Communications Lead");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
  });

  await t.step("a2 Crisis-lead drivers on the home page (S3 role drivers)", async () => {
    const txt = await t.text();
    // Scenario book S3, role drivers: active incidents, frozen sends, clearances due in 30 minutes, escalations past target.
    t.check(/active crisis incident|Hearth Tea label claim complaints/i.test(txt), "active incident CRI-002 visible on the home page");
    t.check(/frozen sends?|paused sends?|sends? frozen/i.test(txt), "a frozen-sends count on the home page (S3 driver)");
    t.check(/clearance/i.test(txt), "clearances due shown on the home page (S3 driver)");
    t.check(/escalation/i.test(txt), "escalations past response target shown (S3 driver)");
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|bookings|pipeline value/i.test(txt), "no sales/B2B KPIs");
  });

  await t.step("a3 Money and data read as Meridian CPG in EUR", async (page) => {
    const txt = await bodyText(page);
    t.check(/€|EUR/.test(txt), "EUR amounts on the home page");
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts");
    t.check(BRANDS.test(txt), "Meridian brand names on the page");
    t.check(/Meridian/.test(txt), "Meridian named in the header");
  });

  /* ---------------- b. Workflows ---------------- */
  // S3 steps 7-9: the crisis-flagged post reaches me in Social listening; I record the response.
  await t.step("b1 Listening escalations: open the Hearth Tea escalation and record a response", async (page) => {
    await t.goto("/listening?tab=escalations");
    const tab = page.getByRole("tab", { name: /Escalations/ });
    if (await has(tab)) await tab.click();
    await page.waitForTimeout(400);
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "listening is open to me");
    t.check(/Respond by/.test(txt), "escalation card with a Respond by timer");
    t.check(/CRI-002|Hearth Tea/.test(txt), "an escalation linked to Hearth Tea / CRI-002");
    const rec = page.getByRole("button", { name: "Record response" }).first();
    if (!t.check(await has(rec), "Record response button for the crisis lead")) return;
    await rec.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#response-text").fill("Thanks for telling us. We have paused advertising that leads with the label claim while we review it: see our statement.");
    await d.getByRole("button", { name: "Record response" }).click();
    t.check(await seen(page, /Response recorded/), "toast Response recorded");
    t.check(await has(page.getByRole("link", { name: /crisis center/i })), "link to open the crisis center");
  });

  await t.step("b2 Governance: CRI-002 incident card, war room and frozen sends", async (page) => {
    await t.goto("/governance?incident=CRI-002");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "governance open to me");
    t.check(/Hearth Tea label claim complaints/.test(txt), "CRI-002 title shown");
    t.check(/War room roster/.test(txt) && /7 members/.test(txt), "war room roster with 7 members");
    t.check(/Frozen sends/.test(txt) && /COM-010/.test(txt), "Frozen sends card lists COM-010");
    t.check(/Holding statement/.test(txt) && /CNT-026/.test(txt), "holding statement CNT-026 on the incident");
    t.check(await has(page.getByRole("list", { name: "Response stages for CRI-002" })), "response stages list");
  });

  await t.step("b3 R60: I declared CRI-002, so I cannot lift its freeze myself", async (page) => {
    const lift = page.getByRole("button", { name: "Lift incident freeze" }).first();
    if (!t.check(await has(lift), "Lift incident freeze button shown")) return;
    const own = await lift.getAttribute("data-own-freeze");
    const tip = (await lift.getAttribute("title")) ?? "";
    t.check(own === "true" || /You declared CRI-002/.test(tip), "button marks it as my own freeze (R60)");
    await lift.click();
    await page.waitForTimeout(400);
    const txt = await bodyText(page);
    t.check(/You declared CRI-002|lifted by someone else|has not cleared/.test(txt), "refusal says the declarer does not lift it");
    await page.keyboard.press("Escape");
  });

  // S3 steps 83-85 (WF-006 5-7): request clearance on a frozen send; Counsel clears; CMO lifts.
  await t.step("b4 COM-010: request legal clearance on the frozen social burst", async (page) => {
    await t.goto("/communications/COM-010");
    const line = page.getByTestId("freeze-line");
    if (!t.check(await has(line), "freeze line on COM-010")) return;
    t.check(/Frozen under CRI-002/.test(await line.innerText()), "reads Frozen under CRI-002");
    const req = page.getByRole("button", { name: "Request legal clearance" });
    if (!t.check(await has(req), "Request legal clearance button")) return;
    await req.click();
    t.check(await seen(page, /Request legal clearance of COM-010\?/), "confirm asks to request clearance of COM-010");
    await dialog(page).getByRole("button", { name: "Request clearance" }).click();
    await page.waitForTimeout(500);
    t.check(/Clearance requested/.test(await line.innerText()), "freeze line reads Clearance requested");
  });

  await t.step("b5 Hand-off: Claims Counsel sees the ask and clears COM-010", async (page) => {
    await t.signIn(COUNSEL);
    await t.goto("/approvals");
    const b = await bell(page);
    t.check(/COM-010 Zero added sugar social burst needs legal clearance under CRI-002/.test(b), "Counsel's bell names COM-010 and CRI-002");
    const ok = await decide(page, t, "Zero added sugar social burst", "Approve", "Cleared: the corrected copy no longer leads with the claim.");
    t.check(ok, "Counsel found and approved the clearance");
  });

  await t.step("b6 Back as crisis lead: COM-010 cleared, still paused until lifted", async (page) => {
    await t.signIn();
    await t.goto("/communications/COM-010");
    const line = page.getByTestId("freeze-line");
    t.check(await has(line) && /Cleared/.test(await line.innerText()), "freeze line reads Cleared");
    t.check(/Paused/.test(await t.text()), "COM-010 still Paused");
    const b = await bell(page);
    t.check(/COM-010 was cleared by Claims Counsel/.test(b), "my bell says COM-010 was cleared by Claims Counsel");
    const lift = page.getByRole("button", { name: "Lift freeze" }).first();
    if (await has(lift)) {
      await lift.click();
      await page.waitForTimeout(400);
      const d = await dialog(page).innerText().catch(() => "");
      t.check(/You declared CRI-002|incident lead or the CMO/.test(d), "lift is refused to me as declarer (R60)");
      await page.keyboard.press("Escape");
    }
  });

  await t.step("b7 Hand-off: the CMO lifts the COM-010 freeze", async (page) => {
    await t.signIn(CMO);
    await t.goto("/communications/COM-010");
    const lift = page.getByRole("button", { name: "Lift freeze" }).first();
    if (!t.check(await has(lift), "CMO has Lift freeze")) return;
    await lift.click();
    t.check(await seen(page, /Resume COM-010 on .*\? It was frozen under CRI-002\./), "confirm names the resume date and CRI-002");
    await confirmWith(page, "Lift freeze", "Cleared by Claims Counsel; corrected copy only.");
    t.check(await seen(page, /released from the CRI-002 freeze|Scheduled/), "COM-010 released and Scheduled");
  });

  await t.step("b8 Back as crisis lead: COM-010 reads Scheduled; CRI-002 frozen list shrinks", async (page) => {
    await t.signIn();
    await t.goto("/communications/COM-010");
    const txt = await t.text();
    t.check(/Scheduled/.test(txt), "COM-010 Scheduled");
    t.check(!(await has(page.getByTestId("freeze-line"))), "no freeze line any more");
    await t.goto("/governance?incident=CRI-002");
    const g = await t.text();
    t.check(/COM-011/.test(g) && /COM-006/.test(g), "COM-011 and COM-006 still listed as frozen");
  });

  await t.step("b9 Request-changes path: Counsel sends the COM-011 clearance back", async (page) => {
    await t.goto("/communications/COM-011");
    const req = page.getByRole("button", { name: "Request legal clearance" });
    if (!t.check(await has(req), "Request legal clearance on COM-011")) return;
    await req.click();
    await dialog(page).getByRole("button", { name: "Request clearance" }).click();
    await page.waitForTimeout(400);
    await t.signIn(COUNSEL);
    const ok = await decide(page, t, "Zero added sugar email", "Request changes", "The subject line still leads with zero added sugar; lead with the recipe instead.");
    t.check(ok, "Counsel requested changes on the COM-011 clearance");
    await t.signIn();
    await t.goto("/communications/COM-011");
    const line = await page.getByTestId("freeze-line").innerText().catch(() => "");
    t.check(/changes|not cleared|Changes requested/i.test(line), "freeze line shows the clearance came back with changes");
    t.check(await has(page.getByRole("button", { name: "Revise copy" })), "Revise copy offered to the crisis lead (COMM-004)");
  });

  // S3 steps 24-26: drafting the holding statement as a communication.
  await t.step("b10 New communication on Hearth Tea starts from the holding statement", async (page) => {
    await t.goto("/communications");
    const nb = page.getByRole("button", { name: "New communication" });
    if (!t.check(await has(nb), "New communication button")) return;
    await nb.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#comm-subject").fill("Hearth Tea statement on label questions: retailer version");
    await pick(page, "Type", /corporate/i, d);
    await pick(page, "Audience", null, d);
    await pick(page, "Brand", /Hearth Tea/, d);
    await d.getByRole("button", { name: "Draft with AI" }).click();
    await page.waitForTimeout(500);
    const body = await d.locator("#comm-body").inputValue();
    t.check(/We take that seriously/.test(body), "AI draft starts from the approved holding statement CV-035");
    t.check(!/zero added sugar/i.test(body), "draft does not repeat the claim under complaint");
    await d.getByRole("button", { name: "Create draft" }).click();
    t.check(await seen(page, /COM-\d+/), "draft created with a COM- id");
  });

  await t.step("b11 KNOWN GAP: the holding statement can't be linked to an incident", async (page) => {
    const row = page.getByText("Hearth Tea statement on label questions: retailer version").first();
    if (await has(row)) { await row.click(); await page.waitForTimeout(500); }
    const txt = await t.text();
    t.check(/Linked incident/.test(txt), "a Linked incident field on the new statement (S3 step 25)");
    t.check(await has(page.getByRole("button", { name: /Link (to )?incident|Set as holding statement/i })), "a way to make it CRI-002's holding statement");
    t.check(await has(page.getByRole("button", { name: "Submit for review" })), "Submit for review offered on my draft (S3 step 26)");
  });

  await t.step("b12 KNOWN GAP: a social holding statement that names the claim is blocked by the freeze", async (page) => {
    await t.goto("/social");
    const np = page.getByRole("button", { name: /New post/ }).first();
    if (!t.check(await has(np), "New post offered to the crisis lead")) return;
    await np.click();
    await page.waitForTimeout(500);
    await pick(page, "Account", /Hearth Tea/);
    await page.locator("#post-copy").fill("About our 'Zero added sugar' label: some of you told us the label does not match what is in the box. We take that seriously, have paused the advertising that leads with it, and will share what we find.");
    await pick(page, "Market", /United States/);
    await page.locator("#post-date").fill("2026-11-01").catch(() => {});
    await page.locator("#post-time").fill("10:00").catch(() => {});
    const sched = page.getByRole("button", { name: "Schedule post" });
    const draft = page.getByRole("button", { name: "Save draft" });
    if (await has(sched)) await sched.click(); else if (await has(draft)) await draft.click();
    await page.waitForTimeout(600);
    const txt = await bodyText(page);
    const blocked = /is paused \(CRI-002\)|frozen under CRI-002/.test(txt);
    // Scenario book S3 E2 and crisisFreeze.ts header: "the incident's own response is never frozen".
    t.check(!blocked, "KNOWN GAP: the holding statement post is not refused by the CRI-002 freeze/claim pause");
  });

  // S3 step 10-13 and E2: declaring, duplicates, and a second Hearth Tea incident while COM-026 is live.
  await t.step("b13 Declare a new incident on Sparkle Dish UK with the freeze", async (page) => {
    await t.goto("/governance");
    const r = await declare(page, {
      title: "Sparkle Dish refill pouch seal complaints — UK",
      severity: "High",
      brand: /Sparkle Dish/,
      region: /United Kingdom/,
      summary: "Consumer care logged 14 refill pouch seal complaints in a week; two posts with photos are trending in UK listening.",
      freeze: true,
    });
    t.check(r.enabled, "Declare incident enabled once the form is filled");
    t.check(/will be paused|No in-flight sends/.test(r.confirmText ?? ""), "confirm lists what the freeze pauses");
    t.check(await seen(page, /Incident declared — war room assembled/), "toast Incident declared — war room assembled");
    const txt = await t.text();
    t.check(/Sparkle Dish refill pouch seal complaints/.test(txt), "new incident in the crisis center");
    t.check(/No holding statement/.test(txt), "new incident shows No holding statement (no field to attach one)");
  });

  await t.step("b14 Duplicate CRI-002 declaration is refused", async (page) => {
    const r = await declare(page, {
      title: "Hearth Tea label claim complaints — US",
      severity: "High",
      brand: /Hearth Tea/,
      region: /United States/,
      summary: "Same complaints, declared again by mistake.",
      freeze: true,
      confirm: false,
    });
    t.check(!r.enabled || /already open for this brand and market/.test(await bodyText(page)), "duplicate refused: CRI-002 is already open");
    await page.keyboard.press("Escape");
  });

  await t.step("b15 E2: a second Hearth Tea incident keeps holding statement COM-026 live", async (page) => {
    await t.goto("/governance");
    const r = await declare(page, {
      title: "Shelf Check reporter enquiry on Hearth Tea sourcing — US",
      severity: "Medium",
      brand: /Hearth Tea/,
      region: /United States/,
      summary: "A Shelf Check consumer affairs reporter asks about tea sourcing; separate from the label complaints.",
      freeze: true,
    });
    t.check(!/COM-026/.test(r.confirmText ?? ""), "the freeze list does not include the holding statement COM-026");
    await t.goto("/communications/COM-026");
    const txt = await t.text();
    t.check(/Live/.test(txt), "COM-026 still Live");
    t.check(!(await has(page.getByTestId("freeze-line"))), "COM-026 not frozen");
  });

  await t.step("b16 Resolve CRI-002 with a note, then start the post-mortem", async (page) => {
    await t.goto("/governance?incident=CRI-002");
    const mv = page.getByRole("button", { name: "Move to Resolved" });
    if (!t.check(await has(mv), "Move to Resolved for the incident lead")) return;
    await mv.click();
    t.check(await seen(page, /Move CRI-002 to Resolved\?/), "confirm asks to resolve CRI-002");
    const d = dialog(page);
    await d.getByRole("button", { name: "Resolve" }).click();
    t.check(await d.isVisible(), "an empty note keeps the dialog open");
    await d.getByLabel("Resolution note (required)").fill("Label wording corrected on new stock; CS-2026-0412 answered");
    await d.getByRole("button", { name: "Resolve" }).click();
    await page.waitForTimeout(600);
    const stage = page.getByRole("list", { name: "Response stages for CRI-002" }).locator('[aria-current="step"]');
    t.check(/Resolved/.test(await stage.innerText().catch(() => "")), "stage now Resolved");
    t.check(/Frozen sends/.test(await t.text()), "frozen sends stay listed (resolving does not lift the freeze, R44)");
    const pm = page.getByRole("button", { name: "Start post-mortem" });
    if (!t.check(await has(pm), "Start post-mortem offered")) return;
    await pm.click();
    await confirmWith(page, "Start post-mortem");
    t.check(/Post-mortem/.test(await stage.innerText().catch(() => "")), "stage now Post-mortem");
  });

  // Press releases (S3 33 / PR & media) and the hand-off to the PR Manager.
  await t.step("b17 New press release on Hearth Tea from PR & media", async (page) => {
    await t.goto("/pr");
    const nb = page.getByRole("button", { name: "New press release" });
    if (!t.check(await has(nb), "New press release button")) return;
    await nb.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#pr-release-title").fill("Hearth Tea updates its US label wording");
    await pick(page, "Brand", /Hearth Tea/, d);
    await d.getByRole("button", { name: "Create draft" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("tab", { name: "Press releases" }).click();
    t.check(await seen(page, /Hearth Tea updates its US label wording/), "release listed under Press releases");
    t.check(await seen(page, /Draft/), "release starts as Draft");
  });

  await t.step("b18 Hand-off: PR Manager US sees the release and logs a reporter interaction", async (page) => {
    await t.signIn(PR_US);
    await t.goto("/pr");
    await page.getByRole("tab", { name: "Press releases" }).click();
    t.check(await seen(page, /Hearth Tea updates its US label wording/), "PR Manager sees my release");
    const li = page.getByRole("button", { name: "Log interaction" });
    if (!t.check(await has(li), "PR Manager can log an interaction")) return;
    await li.click();
    const d = dialog(page);
    await pick(page, "Contact", null, d);
    await d.locator("#pr-interaction-date").fill("2026-10-31");
    await d.locator("#pr-interaction-note").fill("Briefed Shelf Check with the holding statement word for word; no comment on LT-2026-006.");
    await d.getByRole("button", { name: "Log interaction" }).click();
    t.check(await seen(page, /logged|Interaction/i), "interaction logged");
  });

  // COMM-003: communications are reviewed by me. Approve one, send one back.
  await t.step("b19 Hand-off: PR Manager drafts two Silk Hair US notes and submits them for review", async (page) => {
    for (const subject of ["Silk Hair US salon partner update", "Silk Hair US stylist media kit note"]) {
      await t.goto("/communications");
      await page.getByRole("button", { name: "New communication" }).click();
      const d = dialog(page);
      await d.waitFor({ timeout: 4000 });
      await d.locator("#comm-subject").fill(subject);
      await pick(page, "Type", /external/i, d);
      await pick(page, "Audience", null, d);
      await pick(page, "Brand", /Silk Hair/, d);
      await d.locator("#comm-body").fill("Our December salon programme for Silk Hair in the US: new stylist kits ship from 15 November.");
      await d.getByRole("button", { name: "Create draft" }).click();
      await page.waitForTimeout(500);
      await page.getByText(subject).first().click();
      await page.waitForTimeout(500);
      const sub = page.getByRole("button", { name: "Submit for review" });
      if (!t.check(await has(sub), `Submit for review on '${subject}'`)) continue;
      await sub.click();
      await confirmWith(page, "Submit for review");
      t.check(await seen(page, /submitted for review/), `'${subject}' submitted`);
      t.check(await seen(page, /Corporate Communications Lead/), "reviewer is the Corporate Communications Lead");
    }
  });

  await t.step("b20 I approve one review and request changes on the other", async (page) => {
    await t.signIn();
    await t.goto("/approvals");
    const b = await bell(page);
    t.check(/Silk Hair US salon partner update was submitted for review by PR Manager/.test(b), "bell: submitted for review by the PR Manager");
    t.check(await decide(page, t, "Silk Hair US salon partner update", "Approve", "Clear to send."), "approved the salon update");
    t.check(await decide(page, t, "Silk Hair US stylist media kit note", "Request changes", "Add the embargo time and the press contact before it goes."), "requested changes on the media kit note");
  });

  await t.step("b21 Hand-off: the PR Manager sees both decisions", async (page) => {
    await t.signIn(PR_US);
    await t.goto("/communications");
    const b = await bell(page);
    t.check(/salon partner update/i.test(b) && /approved/i.test(b), "PR Manager told the salon update was approved");
    t.check(/media kit note/i.test(b) && /changes|came back/i.test(b), "PR Manager told the media kit note came back with my reason");
    const txt = await t.text();
    t.check(/Approved/.test(txt) && /Draft|Drafting|Changes/.test(txt), "list statuses moved (Approved; back to draft)");
  });

  // S3 39-42: the employee note.
  await t.step("b22 Internal comms: draft an employee note on CRI-002", async (page) => {
    await t.signIn();
    await t.goto("/internal");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Internal comms open to me");
    const nb = page.getByRole("button", { name: "New employee message" });
    if (!t.check(await has(nb), "New employee message button")) return;
    await nb.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#comm-subject").fill("Hearth Tea label questions: what to say if asked");
    await d.locator("#comm-body").fill("You may hear questions about the Hearth Tea label. Please do not comment publicly; send any press or retailer question to corporate communications.");
    await d.getByRole("button", { name: "Create draft" }).click();
    t.check(await seen(page, /Hearth Tea label questions: what to say if asked/), "employee note listed in Internal messages");
  });

  await t.step("b23 Hand-off: Internal Communications Manager sees the note", async (page) => {
    await t.signIn(INTERNAL);
    await t.goto("/internal");
    t.check(await seen(page, /Hearth Tea label questions: what to say if asked/), "Internal Comms Manager sees my employee note");
    t.check(/CRI-002|Leadership messages/.test(await t.text()), "internal page shows incident-linked or leadership messages");
  });

  await t.step("b24 Hand-off: the Chief Executive sees the incident in the board pack", async (page) => {
    await t.signIn(CEO);
    await t.goto("/reports");
    const txt = await t.text();
    t.check(/CRI-002|Hearth Tea label claim complaints/.test(txt), "board pack names the Hearth Tea incident");
    t.check(/Resolved|Post-mortem/.test(txt), "board pack shows the incident moved on (resolved/post-mortem)");
    await t.goto("/governance?incident=CRI-002");
    t.check(RESTRICTED.test(await t.text()) || /War room roster/.test(await t.text()), "CEO either reads the war room or is refused cleanly");
    await t.signIn();
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: check the bell for crisis items", async (page) => {
    await t.goto("/dashboard");
    const b = await bell(page);
    t.check(/CRI-002/.test(b), "crisis notices in my bell");
    t.check(!BAD.test(b), "bell text clean");
  });

  await t.step("c2 Filter communications to Hearth Tea paused sends", async (page) => {
    await t.goto("/communications");
    const search = page.getByPlaceholder(/Search/i).first();
    if (await has(search)) await search.fill("Zero added sugar");
    await page.waitForTimeout(500);
    const txt = await t.text();
    t.check(/COM-011|Zero added sugar email/.test(txt), "search finds the Zero added sugar sends");
    t.check(/Paused/.test(txt), "paused status visible in the list");
  });

  await t.step("c3 Read the coverage on the crisis and the positive share", async (page) => {
    await t.goto("/pr");
    const txt = await t.text();
    t.check(/Coverage/.test(txt), "Coverage tab");
    t.check(/Positive|Negative|Neutral/.test(txt), "coverage sentiment shown");
    t.check(!BAD.test(txt), "no undefined/NaN in coverage");
    await page.getByRole("tab", { name: "Media contacts" }).click();
    t.check(await seen(page, /Shelf Check|Outlet|Relationship/), "media contacts list");
  });

  await t.step("c4 Media monitoring: listening alerts for Hearth Tea", async (page) => {
    await t.goto("/listening?tab=alerts");
    const tab = page.getByRole("tab", { name: "Alerts" });
    if (await has(tab)) await tab.click();
    await page.waitForTimeout(400);
    const txt = await t.text();
    t.check(/Hearth Tea/.test(txt), "Hearth Tea alerts");
    t.check(/label|sugar/i.test(txt), "alerts mention the label complaint");
  });

  await t.step("c5 Weekly listening summary for the leadership note", async (page) => {
    const tab = page.getByRole("tab", { name: "Weekly summary" });
    if (await has(tab)) await tab.click();
    await page.waitForTimeout(400);
    const txt = await t.text();
    t.check(/summary|mentions|sentiment/i.test(txt), "weekly summary readable");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c6 Open the holding statement in the content studio", async (page) => {
    await t.goto("/content/CNT-026");
    const txt = await t.text();
    t.check(/Hearth Tea statement on label questions/.test(txt), "CNT-026 opens");
    t.check(/We take that seriously/.test(txt), "current copy CV-035 shown");
    t.check(/APR-013|APR-014|Approved|Published/.test(txt), "its clearances/status shown");
  });

  await t.step("c7 Look for a spokesperson sign-off on the press line", async (page) => {
    await t.goto("/pr");
    const txt = await bodyText(page);
    t.check(/spokesperson/i.test(txt), "a spokesperson (who may speak to press) is named or approvable");
  });

  await t.step("c8 Ask MarCom for a crisis status line", async (page) => {
    const ask = page.getByRole("button", { name: /Ask MarCom|Copilot|Ask AI/i }).first();
    if (!t.check(await has(ask), "Ask MarCom entry point")) return;
    await ask.click();
    const box = page.getByRole("textbox").last();
    await box.fill("What is the status of CRI-002 and which sends are still frozen?");
    await box.press("Enter");
    await page.waitForTimeout(1500);
    const txt = await bodyText(page);
    t.check(/CRI-002/.test(txt) && /COM-0(06|09|11)/.test(txt), "answer names CRI-002 and the frozen sends");
    await page.keyboard.press("Escape");
  });

  /* ---------------- d. Permission probes ---------------- */
  const probes = [["/budget", "budget"], ["/finance", "finance"], ["/admin", "admin"], ["/agencies", "agencies"], ["/ai-context", "AI context"]];
  for (const [i, [route, what]] of probes.entries()) {
    await t.step(`d${i + 1} Probe: ${what} is closed to Corporate Comms`, async () => {
      await t.goto(route);
      const txt = await t.text();
      t.check(RESTRICTED.test(txt) || !/\/budget|\/finance|\/admin|\/agencies|\/ai-context/.test(t.page.url()), `${route} refused`);
      t.check(!/€\s?\d/.test(txt) || route !== "/budget", "no budget figures shown");
    });
  }

  await t.step("d6 Own communication goes to the CMO, not to me", async (page) => {
    await t.goto("/communications");
    await page.getByRole("button", { name: "New communication" }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#comm-subject").fill("Meridian Q4 corporate reputation update");
    await pick(page, "Type", /corporate/i, d);
    await pick(page, "Audience", null, d);
    await pick(page, "Brand", /No brand/, d);
    await d.locator("#comm-body").fill("Meridian's Q4 corporate reputation update for investors and press.");
    await d.getByRole("button", { name: "Create draft" }).click();
    await page.waitForTimeout(500);
    await page.getByText("Meridian Q4 corporate reputation update").first().click();
    const sub = page.getByRole("button", { name: "Submit for review" });
    if (!t.check(await has(sub), "Submit for review on my own draft")) return;
    await sub.click();
    await confirmWith(page, "Submit for review");
    t.check(await seen(page, /Chief Marketing Officer/), "review goes to the CMO, not to me");
    await t.goto("/approvals");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: Meridian Q4 corporate reputation update/ }))), "I cannot approve my own communication");
  });

  await t.step("d7 Must-do pages stay open: governance, PR, internal, listening, reports", async () => {
    for (const r of ["/governance", "/pr", "/internal", "/listening", "/reports", "/approvals"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} open to me`);
    }
  });

  await t.step("d8 Seed check: APR-013 shows the declarer approving their own holding statement", async (page) => {
    await t.goto("/approvals/APR-013");
    const txt = await t.text();
    t.check(!/Approved/.test(txt) || !/Corporate Communications Lead/.test(txt), "R60: CRI-002's holding statement is not approved by the person who declared CRI-002");
  });
});
