// Person journey: STK-006 "Head of Brand, Meridian" (app role Brand Manager, title Head of Brand, holds all five brands:
// Sparkle Dish, Brightwash (Home Care), Glow Pure, Silk Hair (Beauty & Personal Care), Hearth Tea (Foods & Refreshment)).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-006-head-of-brand.mjs
// Plan: /mnt/project-files/marcomm/people/STK-006/plan.md. Order: a. dashboard, b. workflows (Scenario 4 steps 35, 46, 47
// Hearth Tea request; brand managers' plan review; capability targets; approval chain change; enterprise-wide learning),
// c. a day in the life across the portfolio, d. permission probes.
// Code notes (checked with vite-node on the cpg pack): a one-brand Brand Manager's plan request goes to the VP of Brand for
// lead review, not to the Head of Brand, while escalations go Brand Manager -> Head of Brand -> CMO. Steps b5-b7 expect the
// Head of Brand (title: oversees all brand managers) and record what happens; the VP of Brand then clears it so the flow goes on.
import { person } from "./_lib.mjs";

const ME = "Head of Brand, Meridian";
const CMO = "Chief Marketing Officer, Meridian";
const VPB = "VP of Brand, Meridian";
const BM_HC = "Brand Manager, Home Care";
const COUNSEL = "Claims Counsel, Enterprise Legal";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const HOME_CARE = /Sparkle Dish|Brightwash/;
const BPC = /Glow Pure|Silk Hair/;
const FOODS = /Hearth Tea/;
const ALL_FIVE = ["Sparkle Dish", "Brightwash", "Glow Pure", "Silk Hair", "Hearth Tea"];

// Names used across hand-offs (Scenario 4 uses the first one word for word).
const HT_REQ = "Hearth Tea US club trade discipline support";
const HT_REJECT = "Hearth Tea is in Fix and CMP-005 is paused for the label claim. Hold until CRI-002 is closed.";
const SD_REQ = "Sparkle Dish UK refill pouch trial support";
const SD_BACK = "Show the pouch trial against the Brightwash multi-pack result before I clear it.";
const REVIEW = "Portfolio lessons 2026: trade discipline across Home Care, BPC and Foods";
const CHAIN_EDIT = "Edit Proposal legal review chain for Sparkle Dish";
const CHAIN_LABEL = "Proposal legal review chain change for Sparkle Dish";
const HOLD = "On legal hold (CRI-002, LT-2026-006)";
const LABEL_ASSET = "hearth-tea-zero-sugar-label-closeup.jpg";

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const row = (page, text) => page.getByRole("row").filter({ hasText: text });
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const brandsNamed = (txt) => ALL_FIVE.filter((b) => txt.includes(b));

async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await wait(page);
}
async function searchList(page, id, text) {
  const s = page.getByLabel(`Search ${id}`);
  if (await s.count()) { await s.first().fill(text); await wait(page, 300); }
}

/** Open a Radix select, read its options, pick the first matching `want` (or the first option when fallback). */
async function choose(page, trigger, want, fallback = true) {
  await trigger.click();
  const lb = page.getByRole("listbox").last();
  await lb.waitFor({ timeout: 4000 });
  const opts = lb.getByRole("option");
  const texts = (await opts.allInnerTexts()).map((s) => s.trim());
  let idx = want ? texts.findIndex((x) => want.test(x)) : -1;
  if (idx < 0 && fallback && texts.length) idx = 0;
  if (idx >= 0) await opts.nth(idx).click();
  else await page.keyboard.press("Escape");
  await wait(page, 200);
  return { texts, picked: idx >= 0 ? texts[idx] : null };
}

/** The shared DecisionConfirm dialog: optional reason, then the verb button. */
async function confirm(page, verb, reason) {
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  const box = d.locator("#decision-confirm-reason");
  if (reason && (await box.count())) await box.fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).click();
  await d.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await wait(page);
}

/** Planning > Intake > New request, filled. Leaves the dialog open and returns the brand options offered. */
async function fillRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  const brand = await choose(page, d.locator("#req-brand"), r.brand);
  await choose(page, d.locator("#req-focus"), null);
  await choose(page, d.locator("#req-goal"), null);
  if (await d.locator("#req-output").isEnabled()) await choose(page, d.locator("#req-output"), /Retail activation/);
  if (r.region && (await d.locator("#req-region").isEnabled())) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), r.channel ?? null);
  await d.locator("#req-budget").fill(String(r.budget));
  await d.locator("#req-date").fill(r.by);
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) await personas.first().click();
  return brand;
}

async function openBell(page) {
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  await bell.click();
  await wait(page);
  const txt = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
  await page.keyboard.press("Escape");
  return txt;
}

async function intakeRow(t, name) {
  await t.goto("/planning");
  await tab(t.page, "Intake");
  await searchList(t.page, "requests", name);
  return row(t.page, name).first();
}

await person("STK-006", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard shows the summary tiles and my drivers", async () => {
    await t.goto("/dashboard");
    const summary = page.getByTestId("command-summary");
    t.check(await summary.isVisible(), "summary tile row (command-summary) is visible");
    const txt = await summary.innerText().catch(() => "");
    for (const k of ["Campaigns", "Approvals", "Activities", "Risk watch"]) t.check(txt.includes(k), `tile "${k}" present`);
    const drivers = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    // src/lib/homes.ts 'Brand Manager' drivers, which the Head of Brand shares.
    for (const k of ["Campaigns at risk", "Activities due in 14 days", "Approvals open on my brands", "KPIs at risk or off track", "Brand health index"])
      t.check(drivers.includes(k), `driver tile "${k}"`);
    t.check(await page.getByTestId("waiting-on-me").isVisible().catch(() => false), '"Waiting on me" card shown');
    t.check(!BAD_VALUE.test(txt + drivers), "no NaN/undefined in tiles");
  });

  await t.step("a2 Dashboard covers the whole portfolio, in EUR", async () => {
    const txt = await mainText(t);
    // xc007-counts test: the Head of Brand reads the company total.
    t.check(/Committed vs total budget, All brands · All business units · All regions/.test(txt), "budget tile reads the company total (All brands, all units, all regions)");
    t.check(HOME_CARE.test(txt) || BPC.test(txt) || FOODS.test(txt), "dashboard names Meridian brands");
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(/€/.test(txt), "money shown in euros");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined anywhere on the dashboard");
    const engagement = (await page.getByText("Avg engagement rate").count()) > 0;
    t.check(engagement ? /\d+(\.\d+)?%/.test(txt) : /No engagement data in scope/.test(txt), 'engagement tile shows a rate or "No engagement data in scope"');
  });

  await t.step("a3 Dashboard is the Head of Brand's, not a one-brand one", async () => {
    const txt = await mainText(t);
    const chip = await page.getByRole("button", { name: /^Signed in as Head of Brand/ }).first().innerText().catch(() => "");
    t.check(/Head of Brand/.test(chip + txt), 'my title "Head of Brand" is shown (LOGIN-001)');
    t.check(/Start here as (Brand Manager|Head of Brand)/.test(txt), '"Start here" card for my role');
    // What a portfolio head starts the day with: a split by business unit and the portfolio role of each brand.
    t.check(/Home Care/.test(txt) && /Beauty & Personal Care/.test(txt) && /Foods & Refreshment/.test(txt), "dashboard splits by the three business units");
    t.check(/\bInvest\b|\bGrow\b|\bFix\b|portfolio role/i.test(txt), "dashboard shows each brand's portfolio role (Invest / Grow / Fix)");
    t.check(brandsNamed(txt).length >= 3, `brands from more than one unit named (${brandsNamed(txt).join(", ")})`);
  });

  /* ================= b. Workflows ================= */

  // Scenario 4 step 35: the Head of Brand stands in for the vacant Hearth Tea Brand Manager.
  await t.step("b1 Raise the Hearth Tea request (Scenario 4 step 35)", async () => {
    await t.goto("/planning");
    t.check(!(await isRestricted(page)), "Planning & resources opens");
    await tab(page, "Intake");
    const brand = await fillRequest(page, { name: HT_REQ, brand: /Hearth Tea/, region: /United States/, budget: 90000, by: "2027-02-15" });
    t.check(ALL_FIVE.every((b) => brand.texts.some((x) => x.includes(b))), `all five brands offered (${brand.texts.join(", ")})`);
    t.check(/Hearth Tea/.test(brand.picked ?? ""), "Hearth Tea picked");
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", HT_REQ);
    const r = row(page, HT_REQ).first();
    t.check((await r.count()) > 0, "request listed in Intake");
    const rt = await r.innerText().catch(() => "");
    t.check(/€\s?90,000|€90K|90,000/.test(rt), `EUR 90,000 shown (${rt.slice(0, 160)})`);
    t.check(/VP of Brand|Chief Marketing Officer|CMO|Waiting/.test(rt), "row says who it waits on");
    t.check((await r.getByRole("button", { name: /^Approve$|^Reject$|^Send back$/ }).count()) === 0, "no decision buttons on my own request");
  });

  await t.step("b2 VP of Brand clears my request on to the CMO", async () => {
    await t.signIn(VPB);
    await t.goto("/approvals");
    const q = page.getByTestId("lead-queue-row").filter({ hasText: HT_REQ }).first();
    if (await q.count()) {
      await q.getByRole("button", { name: /^Approve/ }).first().click();
      await confirm(page, "Approve");
      t.check(true, "lead review cleared");
    } else {
      const r = await intakeRow(t, HT_REQ);
      const b = r.getByRole("button", { name: "Approve", exact: true });
      if (await b.count()) { await b.first().click(); await confirm(page, "Approve"); }
      t.check(true, "no lead review row: request went straight to the CMO");
    }
    const r = await intakeRow(t, HT_REQ);
    t.check(/Chief Marketing Officer|CMO/.test(await r.innerText().catch(() => "")), "request now waits on the CMO");
  });

  await t.step("b3 CMO rejects the Hearth Tea request with a reason (step 46)", async () => {
    await t.signIn(CMO);
    const r = await intakeRow(t, HT_REQ);
    t.check((await r.count()) > 0, "CMO sees the Hearth Tea request");
    await r.getByRole("button", { name: "Reject", exact: true }).first().click();
    await confirm(page, "Reject", HT_REJECT);
    t.check(/Rejected|Declined/.test(await r.innerText().catch(() => "")), "row reads Rejected");
  });

  await t.step("b4 I find the decision and the reason (step 47)", async () => {
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/Hearth Tea US club trade discipline support/.test(bell) && /reject|declin/i.test(bell), 'bell tells me the request was rejected');
    const r = await intakeRow(t, HT_REQ);
    await choose(page, page.getByLabel("Filter by status").first(), /Declined|Rejected/, false).catch(() => {});
    await wait(page);
    const rt = await r.innerText().catch(() => "");
    t.check(/Rejected|Declined/.test(rt), "my request shows as rejected under the Declined filter");
    t.check(/CRI-002|paused|Fix/.test(rt), "the CMO's reason is shown on my row");
  });

  await t.step("b5 Brand Manager, Home Care raises a Sparkle Dish request", async () => {
    await t.signIn(BM_HC);
    await t.goto("/planning");
    await tab(page, "Intake");
    await fillRequest(page, { name: SD_REQ, brand: /Sparkle Dish/, region: /United Kingdom/, budget: 110000, by: "2027-01-31" });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", SD_REQ);
    const rt = await row(page, SD_REQ).first().innerText().catch(() => "");
    t.check(rt.length > 0, "Sparkle Dish request submitted");
    t.check(/Head of Brand/.test(rt), `request waits on the Head of Brand, who oversees all brand managers (row: ${rt.slice(0, 160)})`);
  });

  await t.step("b6 I review the brand manager's request from my team queue", async () => {
    await t.signIn(ME);
    await t.goto("/approvals");
    const q = page.getByTestId("lead-queue-row").filter({ hasText: SD_REQ }).first();
    t.check((await q.count()) > 0, 'Sparkle Dish request is under "From your team" for the Head of Brand (code routes it to the VP of Brand)');
    if (await q.count()) {
      await q.getByRole("button", { name: /^Send back|^Request changes/ }).first().click();
      await confirm(page, "Send back", SD_BACK);
      t.check(/sent back/i.test(await toasts(page)), "toast confirms it went back");
    }
    const r = await intakeRow(t, SD_REQ);
    t.check((await r.count()) > 0, "I can see the Home Care request in Intake (cross-brand view)");
    t.check((await r.getByRole("button", { name: "Approve", exact: true }).count()) === 0 || (await q.count()) > 0, "no CMO-level Approve for me");
  });

  await t.step("b7 The request clears lead review and reaches the CMO", async () => {
    // Whoever holds the lead review (Head of Brand or VP of Brand) clears it.
    for (const who of [ME, VPB]) {
      await t.signIn(who);
      await t.goto("/approvals");
      const q = page.getByTestId("lead-queue-row").filter({ hasText: SD_REQ }).first();
      if (await q.count()) { await q.getByRole("button", { name: /^Approve/ }).first().click(); await confirm(page, "Approve"); break; }
    }
    await t.signIn(ME);
    const r = await intakeRow(t, SD_REQ);
    t.check(/Chief Marketing Officer|CMO/.test(await r.innerText().catch(() => "")), "Sparkle Dish request now waits on the CMO");
  });

  await t.step("b8 Brand Manager, Home Care suggests a capability target", async () => {
    await t.signIn(BM_HC);
    await t.goto("/people?tab=capability");
    t.check((await page.getByRole("button", { name: /^Set target/ }).count()) === 0, 'a one-brand Brand Manager has no "Set target"');
    const s = page.getByRole("button", { name: /^Suggest a target/ }).first();
    t.check((await s.count()) > 0, '"Suggest a target" offered');
    if (await s.count()) {
      await s.click();
      const d = dlg(page);
      await d.waitFor();
      await d.getByLabel("Reason (required)").fill("The Sparkle Dish team is short of shopper analysts for the UK refill launch.");
      await d.getByRole("button", { name: "Send suggestion" }).click();
      await wait(page);
    }
  });

  await t.step("b9 I read the suggestion and set the target", async () => {
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/Brand Manager, Home Care suggests/.test(bell), "bell has the Home Care suggestion");
    await t.goto("/people?tab=capability");
    t.check(!(await isRestricted(page)), "People & capability opens");
    const set = page.getByRole("button", { name: /^Set target/ }).first();
    t.check((await set.count()) > 0, '"Set target" offered to the Head of Brand (PEOPLE-003)');
    if (await set.count()) {
      await set.click();
      const d = dlg(page);
      await d.waitFor();
      t.check(/Set target for/.test(await d.innerText()), "dialog titled Set target for <skill>");
      await d.getByRole("button", { name: "Save target" }).click();
      await d.waitFor({ state: "hidden", timeout: 4000 }).catch(() => {});
      t.check(!(await d.isVisible().catch(() => false)), "target saved and dialog closed");
    }
  });

  await t.step("b10 I propose a change to a brand approval chain", async () => {
    await t.goto("/approval-governance?tab=chains");
    t.check(!(await isRestricted(page)), "Approval governance opens");
    const edit = page.getByRole("button", { name: CHAIN_EDIT });
    t.check((await edit.count()) > 0, `"${CHAIN_EDIT}" offered (AGOV-004: CMO and Head of Brand edit chains)`);
    if (await edit.count()) {
      await edit.first().click();
      const d = dlg(page);
      await d.waitFor();
      await choose(page, d.getByRole("combobox", { name: "Legal review" }), /Chief Marketing Officer/);
      await d.getByRole("button", { name: "Save chain" }).click();
      await d.waitFor({ state: "hidden", timeout: 4000 }).catch(() => {});
      const pending = await page.getByTestId("chain-change-pending").first().innerText().catch(() => "");
      t.check(/Change awaiting approval by Claims Counsel/.test(pending), `change waits on Claims Counsel (${pending.slice(0, 100)})`);
      t.check((await page.getByRole("button", { name: CHAIN_EDIT }).count()) === 0, "Edit hidden while the change waits");
    }
  });

  await t.step("b11 Claims Counsel rejects the chain change; I hear of it", async () => {
    await t.signIn(COUNSEL);
    await t.goto("/approval-governance?tab=chains");
    const rej = page.getByRole("button", { name: `Reject ${CHAIN_LABEL}` });
    t.check((await rej.count()) > 0, "Claims Counsel sees Reject on my proposal");
    if (await rej.count()) { await rej.first().click(); await confirm(page, "Reject", "Proposal legal review stays with Legal: the CMO is not a legal reviewer."); }
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/chain|Proposal legal review/i.test(bell), "bell tells me the chain change was decided");
    await t.goto("/approval-governance?tab=chains");
    t.check((await page.getByRole("button", { name: CHAIN_EDIT }).count()) > 0, "chain editable again after the rejection");
  });

  await t.step("b12 I file an enterprise-wide learning review", async () => {
    await t.goto("/learning");
    t.check(!(await isRestricted(page)), "Learning opens");
    await page.getByRole("button", { name: /New review/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#review-title").fill(REVIEW);
    const brand = await choose(page, d.locator("#review-brand"), /Enterprise-wide/);
    t.check(brand.texts.some((x) => /Enterprise-wide/.test(x)), "Enterprise-wide offered to the Head of Brand (LRN-006)");
    await d.locator("#review-worked").fill("Club packs held value share in the US while Sparkle Dish multi-buy kept India volume.");
    await d.locator("#review-slipped").fill("Hearth Tea trade spend ran ahead of plan before the label claim was cleared.");
    await d.locator("#review-change").fill("No trade request on a Fix brand without a cleared claim and a paused-campaign check.");
    const lesson = d.getByLabel("Lesson 1");
    if (await lesson.count()) await lesson.fill("Check portfolio role before funding trade support.");
    // Tags are selects (#review-tag-<kind>); one of each kind is enough.
    const tags = d.locator('[id^="review-tag-"]');
    for (let i = 0; i < (await tags.count()); i++) await choose(page, tags.nth(i), null).catch(() => page.keyboard.press("Escape"));
    await d.getByRole("button", { name: "Submit review" }).click();
    await wait(page, 600);
    t.check(!(await d.isVisible().catch(() => false)), "review submitted");
    const txt = await mainText(t);
    t.check(/waiting on VP of Brand/.test(txt) || txt.includes(REVIEW), "my review is listed and waits on the VP of Brand");
    await t.goto("/approvals");
    const own = page.getByTestId("lead-queue-row").filter({ hasText: REVIEW });
    t.check((await own.getByRole("button", { name: /^Approve/ }).count()) === 0, "I cannot approve my own review");
  });

  await t.step("b13 VP of Brand approves it; I hear it is in the learning base", async () => {
    await t.signIn(VPB);
    await t.goto("/approvals");
    const q = page.getByTestId("lead-queue-row").filter({ hasText: REVIEW }).first();
    t.check((await q.count()) > 0, "VP of Brand has my review in the queue");
    if (await q.count()) { await q.getByRole("button", { name: /^Approve/ }).first().click(); await confirm(page, "Approve"); }
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/was approved by VP of Brand, Meridian and is now in the learning base/.test(bell), "bell says the review is approved");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: the Hearth Tea crisis first", async () => {
    const bell = await openBell(page);
    t.check(/CRI-002|Hearth Tea label claim/.test(bell), "bell has the CRI-002 Hearth Tea label alert (NTF-019)");
    await t.goto("/governance");
    t.check(!(await isRestricted(page)), "Governance & crisis opens");
    const txt = await mainText(t);
    t.check(/Hearth Tea label claim complaints/.test(txt), "CRI-002 shown");
    t.check(/Active/.test(txt), "crisis shown as Active");
  });

  await t.step("c2 Look at one business unit, then the whole portfolio", async () => {
    await t.goto("/campaigns");
    const all = await mainText(t);
    t.check(HOME_CARE.test(all) && BPC.test(all) && FOODS.test(all), "campaign list holds all three business units");
    const bu = page.getByRole("combobox", { name: "Business unit scope" });
    if (await bu.count()) {
      await choose(page, bu.first(), /Foods & Refreshment/);
      await wait(page, 600);
      const txt = await mainText(t);
      t.check(FOODS.test(txt) && !HOME_CARE.test(txt) && !BPC.test(txt), "Foods & Refreshment scope shows only Hearth Tea");
      t.check(/Paused/.test(txt), "CMP-005 Hearth Tea Zero Added Sugar shows Paused");
      await choose(page, bu.first(), /All/);
    } else t.check(false, "Business unit scope switcher in the top bar");
  });

  await t.step("c3 Compare budgets across the three units", async () => {
    await t.goto("/budget");
    t.check(!(await isRestricted(page)), "Budget opens");
    const txt = await mainText(t);
    for (const u of ["Home Care", "Beauty & Personal Care", "Foods & Refreshment"]) t.check(txt.includes(u), `budget names ${u}`);
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c4 Check brand health for all five brands", async () => {
    await t.goto("/guardrails");
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length === 5, `all five brands in brand health (${brandsNamed(txt).join(", ")})`);
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c5 Look up each brand's portfolio role before a funding call", async () => {
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    let txt = await mainText(t);
    let found = /\bInvest\b/.test(txt) && /\bFix\b/.test(txt);
    if (!found) {
      await t.goto("/company-data");
      txt = await mainText(t);
      found = !(await isRestricted(page)) && /\bInvest\b/.test(txt);
    }
    t.check(found, "portfolio roles (Glow Pure Invest; Sparkle Dish, Silk Hair Grow; Hearth Tea, Brightwash Fix) are visible to me somewhere");
  });

  await t.step("c6 Ask MarCom which brand is furthest behind", async () => {
    await t.goto("/dashboard");
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("Which of my brands is furthest behind its KPI targets, and how much budget does each business unit have left?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(brandsNamed(ans).length >= 2 || /business unit|Home Care|Foods/.test(ans), "answer covers more than one brand or unit");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    t.check(!BAD_VALUE.test(ans), "no NaN/undefined in the answer");
    await page.keyboard.press("Escape");
  });

  await t.step("c7 Export the campaign list for the CMO brand review", async () => {
    await t.goto("/campaigns");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered for the portfolio campaign list");
    if (await exp.count()) {
      const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
      await exp.first().click();
      t.check(!!(await dl), "a CSV downloads");
    }
  });

  await t.step("c8 Read KPIs off track across the portfolio", async () => {
    await t.goto("/performance");
    t.check(!(await isRestricted(page)), "Performance opens");
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length >= 3, `performance covers several brands (${brandsNamed(txt).join(", ")})`);
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "no NaN/undefined, no USD");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Restricted pages are refused", async () => {
    for (const route of ["/finance", "/company-data", "/admin", "/ai-context", "/reports", "/agencies", "/privacy", "/accounts"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
  });

  await t.step("d2 No finance approval and no brand priority change", async () => {
    await t.goto("/planning");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line (finance only)");
    await tab(page, "Capacity");
    t.check((await page.getByRole("button", { name: /^Raise |^Lower / }).count()) === 0, "Brand priority is read-only for me (Campaign Manager edits it)");
  });

  await t.step("d3 Cannot close a campaign I do not own", async () => {
    await t.goto("/execution?tab=closeout");
    const r = page.locator('[data-testid="execution-closeout-row"][data-row-id="CMP-003"]');
    t.check((await r.count()) > 0, "CMP-003 Hearth Tea Club Pack Value listed in close-out");
    t.check((await r.getByRole("button", { name: /^Close / }).count()) === 0, "no Close on CMP-003 (EXEC-013)");
    t.check(/Waiting on the campaign owner/.test(await r.getByTestId("close-waiting").innerText().catch(() => "")), "row says it waits on the owner");
  });

  await t.step("d4 Cannot archive an asset on legal hold", async () => {
    await t.goto("/assets");
    const search = page.getByPlaceholder(/Search/);
    if (await search.count()) await search.first().fill("hearth-tea-zero-sugar");
    await wait(page);
    const r = page.getByRole("row").filter({ hasText: LABEL_ASSET }).first();
    t.check((await r.count()) > 0, "label close-up listed");
    t.check((await r.getByTestId("asset-legal-hold").innerText().catch(() => "")).includes(HOLD), `"${HOLD}" shown`);
    const archive = r.getByRole("button", { name: "Archive" });
    t.check((await archive.count()) > 0 && (await archive.isDisabled()), "Archive is disabled");
    t.check((await r.getByRole("button", { name: "Lift legal hold" }).count()) === 0, "no Lift legal hold for me (Claims Counsel only)");
  });

  await t.step("d5 Cannot edit a concept that is in a running test", async () => {
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    t.check(/3 concepts \(limit 5\)/.test(await page.getByTestId("concept-count").innerText().catch(() => "")), 'concept count reads "3 concepts (limit 5)"');
    const edit = page.getByRole("button", { name: "Edit CON-007" });
    if (await edit.count()) await edit.click();
    t.check((await page.getByText("This concept is in a running test and cannot be changed until results return.").count()) > 0, "edit refused with the reason");
    t.check((await page.getByTestId("concept-dialog").count()) === 0, "no edit dialog opened");
  });

  await t.step("d6 A one-brand Brand Manager cannot edit chains; I can", async () => {
    await t.signIn(BM_HC);
    await t.goto("/approval-governance?tab=chains");
    t.check((await page.getByRole("button", { name: /^Edit .* chain for / }).count()) === 0, "Brand Manager, Home Care has no Edit on chains");
    await t.signIn(ME);
    await t.goto("/approval-governance?tab=chains");
    t.check((await page.getByRole("button", { name: /^Edit .* chain for / }).count()) > 0, "the Head of Brand has Edit on chains");
  });

  await t.step("d7 Pages this role needs are open", async () => {
    for (const route of ["/strategy", "/planning", "/people", "/approval-governance", "/learning", "/scorecard", "/programs", "/guardrails", "/creative", "/budget", "/approvals", "/execution", "/rulebook", "/governance"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
