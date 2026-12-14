// Person journey: STK-G06 "Marketing Finance Analyst, Meridian" (app role Finance Analyst, access overlay, Enterprise grant).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-G06-finance-analyst.mjs
// Plan: /mnt/project-files/marcomm/people/STK-G06/plan.md. Order: a. home and dashboard, b. workflows (plan lines through
// finance: above the limit to the CFO, and the Return path with resubmission; tolerance change with a second approver;
// month-end reconciliation; invoices above tolerance; blocked reserve posting), c. a day in the life, d. permission probes.
// Not repeated from other scripts: STK-007 b11 (a EUR 40k line funded on Planning > Budget), STK-005 b13 (CFO funding
// any waiting line from the CFO's side), STK-005 b20/b21 (CFO split and reserve sign-off).
// Scenario book S4 steps 1, 54, 57-61 name this role; the code moved on since (PLAN-001 opens Planning, FIN-008 and
// FIN-017 give it reconciliation and the tolerance), so the checks follow the code and note the book where it differs.
import { person } from "./_lib.mjs";

const ME = "Marketing Finance Analyst, Meridian";
const CM = "Campaign Manager, Meridian Marketing";
const CMO = "Chief Marketing Officer, Meridian";
const CFO = "Chief Executive, Meridian Consumer Group";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const BRANDS = ["Sparkle Dish", "Brightwash", "Hearth Tea", "Glow Pure", "Silk Hair"];
const UNITS = ["Home Care", "Beauty & Personal Care", "Foods & Refreshment"];
/* The approval limit is USD 55,000 held, shown at the pack's 1.0710: €51,35x. At the old 1.08 it would read €50,926. */
const LIMIT_EUR = /€\s?51,35\d/;
const OLD_RATE_LIMIT = /€\s?50,92\d/;

// Two requests raised for this walk.
const BIG = "Silk Hair salon partner programme, Brazil 2027"; // EUR 75,000: above the limit, so finance then CFO
const SMALL = "Sparkle Dish UK end-cap test, Q1 2027"; // EUR 30,000: finance returns it, then funds it at EUR 28,000

const state = { bigEntered: false, smallEntered: false, linesBefore: null, financeApprovedBig: false, returned: false, tolProposed: false };

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const has = async (loc) => (await loc.count()) > 0;

async function choose(page, trigger, want, fallback = true) {
  await trigger.click();
  const lb = page.getByRole("listbox").last();
  await lb.waitFor({ timeout: 4000 });
  const opts = lb.getByRole("option");
  const texts = (await opts.allInnerTexts()).map((s) => s.trim());
  let idx = want ? texts.findIndex((x) => want.test(x)) : -1;
  const matched = idx >= 0;
  if (idx < 0 && fallback && texts.length) idx = 0;
  if (idx >= 0) await opts.nth(idx).click();
  else await page.keyboard.press("Escape");
  await wait(page, 200);
  return { texts, picked: idx >= 0 ? texts[idx] : null, matched };
}

/** The shared DecisionConfirm dialog: optional reason, then the verb button. */
async function confirm(page, verb, reason) {
  const d = page.getByTestId("decision-confirm").last();
  await d.waitFor({ timeout: 4000 });
  const box = d.locator("#decision-confirm-reason");
  if (reason && (await box.count())) await box.fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).click();
  await d.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await wait(page);
}

const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await wait(page);
}
async function searchList(page, id, text) {
  const s = page.getByLabel(`Search ${id}`);
  if (await s.count()) { await s.first().fill(text); await wait(page, 300); }
}
const row = (page, text) => page.getByRole("row").filter({ hasText: text });
const queueRow = (page, text) => page.getByTestId("plan-line-queue-row").filter({ hasText: text });
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
async function bellText(page) {
  await page.getByRole("button", { name: /^Notifications/ }).first().click();
  await wait(page);
  const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
  await page.keyboard.press("Escape");
  return pop;
}
/** The role home (XC-008) on /finance: "Lines awaiting finance" and the other drivers. */
async function homeText(t) {
  await t.goto("/finance");
  const home = t.page.locator("[data-role-home]");
  await home.waitFor({ timeout: 5000 }).catch(() => {});
  return home.innerText().catch(() => "");
}
const driver = (txt, label) => {
  const m = txt.match(new RegExp(`${label}\\D{0,40}?(\\d+)`));
  return m ? Number(m[1]) : null;
};
/** Topbar scope select (Brand scope / Business unit scope). */
async function scopeTo(page, label, want) {
  const trig = page.getByLabel(label).first();
  if (!(await has(trig))) return { matched: false, texts: [] };
  return choose(page, trig, want, false);
}
async function download(page, button) {
  const dl = page.waitForEvent("download", { timeout: 6000 }).catch(() => null);
  await button.click();
  const file = await dl;
  if (!file) return null;
  const path = await file.path().catch(() => null);
  const { readFileSync } = await import("node:fs");
  return { name: file.suggestedFilename(), body: path ? readFileSync(path, "utf8") : "" };
}

/** Planning > Intake > New request, filled and submitted (the Campaign Manager's part, set-up only). */
async function raiseRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  const brand = await choose(page, d.locator("#req-brand"), r.brand);
  await choose(page, d.locator("#req-focus"), null);
  await choose(page, d.locator("#req-goal"), null);
  if (await d.locator("#req-output").isEnabled()) await choose(page, d.locator("#req-output"), /Retail activation/);
  if (await d.locator("#req-region").isEnabled()) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), r.channel ?? null);
  await d.locator("#req-budget").fill(String(r.budget));
  const owner = d.locator("#req-owner");
  if ((await owner.count()) && /Choose an owner/.test(await owner.innerText())) await choose(page, owner, /Campaign Manager/);
  await d.locator("#req-date").fill("2026-12-15");
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) await personas.first().click();
  await d.getByRole("button", { name: "Submit request" }).click();
  await wait(page, 600);
  const open = await d.isVisible().catch(() => false);
  if (open) {
    const why = (await d.innerText()).slice(0, 160);
    await d.getByRole("button", { name: "Cancel" }).click().catch(() => {});
    return { ok: false, brand, why };
  }
  return { ok: true, brand };
}

await person("STK-G06", ME, async (t) => {
  const { page } = t;

  /* ================= a. Home and dashboard ================= */

  await t.step("a1 Sign-in lands on Budget governance with my finance drivers", async () => {
    await wait(page, 500);
    t.check(/\/finance/.test(page.url()), `home route is /finance (homes.ts), got ${page.url()}`);
    const home = await homeText(t);
    t.check(/Waiting on me/.test(home), "Waiting on me card on my home");
    for (const k of ["Lines awaiting finance", "Invoices above tolerance", "Moves waiting", "Spend vs plan"]) t.check(home.includes(k), `driver "${k}" shown`);
    t.check(!BAD_VALUE.test(home), "no NaN/undefined in the drivers");
    state.linesBefore = driver(home, "Lines awaiting finance");
    const note = await page.getByTestId("finance-role-note").innerText().catch(() => "");
    t.check(/Marketing Finance Analyst reconciles spend, reviews invoices and approves lines awaiting finance/.test(note), "role note says what finance does here");
    t.check(LIMIT_EUR.test(note), `approval limit at the pack rate 1.0710, about €51,355 (${note.match(/€[\d,]+/)?.[0] ?? "none"})`);
    t.check(!OLD_RATE_LIMIT.test(note), "limit not at the old illustrative 1.08 (€50,926)");
  });

  await t.step("a2 Dashboard tiles exist, in EUR, with Meridian data", async () => {
    await t.goto("/dashboard");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "/dashboard opens");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "money in EUR, no $ or USD");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined/Infinity");
    t.check(BRANDS.filter((b) => txt.includes(b)).length >= 2, "Meridian brands named");
    t.check(/Budget utili[sz]ation|Spend vs plan|Committed/i.test(txt), "a spend or budget KPI tile is on the dashboard");
  });

  await t.step("a3 Dashboard is the Finance Analyst's, not a generic one", async () => {
    const txt = await mainText(t);
    t.check(/Start here as Finance Analyst/.test(txt), '"Start here as Finance Analyst" orientation card');
    const links = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    t.check(links.some((h) => /\/finance|\/budget/.test(h ?? "")), "dashboard links to /finance or /budget");
    t.check(/Lines awaiting finance|Invoices above tolerance|reconcil|unreconciled|blocked reserve/i.test(txt),
      "a finance-only figure is on the dashboard (S4: lines outside tolerance, unreconciled months, blocked reserve postings)");
  });

  await t.step("a4 Budget governance tiles and lines: five brands, three business units, EUR", async () => {
    await t.goto("/finance?tab=structure");
    const txt = await mainText(t);
    t.check(/Budget governance/.test(txt), "page title Budget governance");
    t.check(/Scope: /.test(txt), "scope line shown");
    t.check(/€/.test(txt) && !DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR, no $ or NaN");
    t.check(BRANDS.every((b) => txt.includes(b)), `all five brands' lines visible (Enterprise grant): ${BRANDS.filter((b) => !txt.includes(b)).join(", ") || "all"}`);
    for (const tb of ["Budget structure", "Total and allocation", "Forecast", "Reallocation", "Spend tracking", "Test reserve"]) {
      t.check(await has(page.getByRole("tab", { name: new RegExp(`^${tb}`) })), `tab ${tb}`);
    }
  });

  /* ================= b. Workflows ================= */

  await t.step("b1 Set-up: Campaign Manager submits two requests (EUR 75k Silk Hair, EUR 30k Sparkle Dish)", async () => {
    await t.signIn(CM);
    await t.goto("/planning");
    await tab(page, "Intake");
    const big = await raiseRequest(page, { name: BIG, brand: /Silk Hair/, region: /Brazil/, budget: 75000 });
    t.check(big.ok, `${BIG} submitted ${big.why ?? ""}`);
    const small = await raiseRequest(page, { name: SMALL, brand: /Sparkle Dish/, region: /United Kingdom|UK/, budget: 30000 });
    t.check(small.ok, `${SMALL} submitted ${small.why ?? ""}`);
    await searchList(page, "requests", "2027");
    const txt = await mainText(t);
    t.check(txt.includes(BIG) && txt.includes(SMALL), "both requests listed in Intake");
  });

  await t.step("b2 Set-up: CMO approves both into the annual plan", async () => {
    await t.signIn(CMO);
    await t.goto("/planning");
    await tab(page, "Intake");
    for (const name of [BIG, SMALL]) {
      await searchList(page, "requests", name);
      const r = row(page, name).first();
      const btn = r.getByRole("button", { name: "Approve", exact: true });
      t.check(await has(btn), `CMO can approve "${name}"`);
      if (!(await has(btn))) continue;
      await btn.click();
      await confirm(page, "Approve");
      const ok = /entered the annual plan/.test(await toasts(page)) || /Approved/.test(await r.innerText().catch(() => ""));
      t.check(ok, `"${name}" enters the plan`);
      if (name === BIG) state.bigEntered = ok; else state.smallEntered = ok;
    }
  });

  await t.step("b3 I am told two lines wait on me, and find them on Approvals", async () => {
    await t.signIn(ME);
    const pop = await bellText(page);
    t.check(/finance|plan line|annual plan/i.test(pop), "bell tells me a plan line waits on finance");
    await t.goto("/approvals");
    const q = page.getByTestId("plan-line-queue");
    t.check(await has(q), '"Plan lines waiting on finance" card on Approvals');
    const qt = await q.innerText().catch(() => "");
    t.check(qt.includes(BIG) && qt.includes(SMALL), "both new lines listed");
    t.check(/€\s?75,000/.test(qt) && /€\s?30,000/.test(qt), "amounts shown as typed, €75,000 and €30,000 (EUR round trip at 1.0710)");
    t.check(LIMIT_EUR.test(qt), "card states the CFO limit at ~€51,355");
    t.check(/waiting on your finance approval/.test(qt), "rows say they wait on my finance approval");
  });

  await t.step("b4 Approve the EUR 75k Silk Hair line on Budget structure; it moves on to the CFO", async () => {
    await t.goto("/finance?tab=structure");
    await searchList(page, "finance-lines", "Silk Hair salon");
    const r = row(page, "Silk Hair salon").first();
    t.check(await has(r), "the plan's finance line is on Budget structure (FIN-007)");
    const rt = await r.innerText().catch(() => "");
    t.check(/Awaiting finance/.test(rt), "status reads Awaiting finance");
    t.check(/€\s?75,000/.test(rt), "budget €75,000");
    const btn = r.getByRole("button", { name: "Approve line" });
    t.check(await has(btn), "Approve line offered to me");
    if (!(await has(btn))) return;
    const blocker = await r.getByTestId("line-blocker").innerText().catch(() => "");
    t.check(await btn.isEnabled(), `Approve line is enabled; a blocker would be a dead end, since finance cannot edit the line (${blocker || "no blocker"})`);
    if (!(await btn.isEnabled())) return;
    await btn.click();
    const d = page.getByTestId("decision-confirm").last();
    await d.waitFor({ timeout: 4000 });
    t.check(/Above €\s?51,35\d the line then goes to the CFO/.test(await d.innerText()), "confirm says it then goes to the CFO");
    await confirm(page, "Approve");
    state.financeApprovedBig = true;
    const after = await row(page, "Silk Hair salon").first().innerText().catch(() => "");
    t.check(/Awaiting CFO/.test(after), "line now reads Awaiting CFO");
    t.check(!(await has(row(page, "Silk Hair salon").first().getByRole("button", { name: "Approve line" }))), "no second Approve for me (CFO step is not mine)");
  });

  await t.step("b5 My home count drops once the line is the CFO's", async () => {
    const home = await homeText(t);
    const now = driver(home, "Lines awaiting finance");
    t.check(now !== null, `Lines awaiting finance shows a number (${now})`);
    /* Two lines entered (b2) and I passed one to the CFO (b4): only SMALL still waits on me, so +1 over the start. */
    t.check(state.linesBefore === null || now === state.linesBefore + 1,
      `count went from ${state.linesBefore} to ${now}; expected ${state.linesBefore === null ? "?" : state.linesBefore + 1} (the CFO's line must not count: homeDrivers.ts:430 counts every Draft line)`);
  });

  await t.step("b6 Return the EUR 30k Sparkle Dish line to the requester with a reason", async () => {
    await t.goto("/approvals");
    const r = queueRow(page, SMALL).first();
    t.check(await has(r), "Sparkle Dish line in my queue");
    const ret = r.getByRole("button", { name: /^Return line / });
    t.check(await has(ret), "Return offered beside Approve line");
    if (!(await has(ret))) return;
    await ret.click();
    await confirm(page, "Return", "Split the in-store fixture from the digital part and bring it to EUR 28k; the end-cap fee is quoted at EUR 21k.");
    state.returned = true;
    t.check(!(await has(queueRow(page, SMALL))), "line leaves my queue");
    t.check(/return/i.test(await toasts(page)), "toast confirms the return");
  });

  await t.step("b7 Propose a tolerance change on Spend tracking (second approver needed)", async () => {
    await t.goto("/finance?tab=spend");
    const ctl = page.getByTestId("spend-actuals-controls");
    t.check(await has(ctl), "tolerance and Reload actuals controls are mine (FIN-017)");
    const box = page.locator("#spend-tolerance");
    if (!(await has(box))) return t.check(false, "tolerance field #spend-tolerance");
    const was = await box.inputValue();
    const next = Number(was) === 3 ? "2.5" : "3";
    await box.fill(next);
    await ctl.getByRole("button", { name: "Set", exact: true }).click();
    await confirm(page, "Send for approval", "October close showed media platform timing gaps of 2-3%; 3% avoids false flags.");
    const txt = await mainText(t);
    state.tolProposed = /stands until a second finance approver decides/.test(txt);
    t.check(state.tolProposed, "pending note: old tolerance stands until a second finance approver decides");
    t.check(!(await has(page.getByRole("button", { name: "Approve tolerance" }))), "I cannot approve my own tolerance change");
  });

  await t.step("b8 Hand-off: Chief Executive (CFO) funds the Silk Hair line and approves the tolerance", async () => {
    await t.signIn(CFO);
    await t.goto("/approvals");
    const r = queueRow(page, BIG).first();
    t.check(await has(r), "line waits on the CFO in the CFO's queue");
    t.check(/waiting on your approval as CFO/.test(await r.innerText().catch(() => "")), "row says it waits on the CFO");
    const btn = r.getByRole("button", { name: /^Approve line / });
    if (await has(btn)) { await btn.click(); await confirm(page, "Approve"); }
    t.check(/funded/i.test(await toasts(page)) || !(await has(queueRow(page, BIG))), "line funded");
    await t.goto("/finance?tab=spend");
    const ap = page.getByRole("button", { name: "Approve tolerance" });
    t.check(await has(ap) || !state.tolProposed, "CFO is offered Approve tolerance");
    if (await has(ap)) { await ap.click(); await confirm(page, "Approve"); }
  });

  await t.step("b9 Back as me: line funded, I am told, tolerance in force", async () => {
    await t.signIn(ME);
    const pop = await bellText(page);
    t.check(/Silk Hair|funded|tolerance/i.test(pop), "bell tells me of the CFO's decisions");
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", "Silk Hair salon");
    const rt = await row(page, "Silk Hair salon").first().innerText().catch(() => "");
    t.check(/Approved/.test(rt), `plan line reads Approved on Planning > Budget (${rt.slice(0, 100)})`);
    t.check(/€\s?75,000/.test(rt) && !DOLLAR.test(rt), "still €75,000");
    await t.goto("/finance?tab=spend");
    const txt = await mainText(t);
    t.check(/Tolerance (3\.0|2\.5)%, set by finance/.test(txt), "new tolerance in force");
  });

  await t.step("b10 Hand-off: Campaign Manager reads the return and resubmits at EUR 28k", async () => {
    await t.signIn(CM);
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", SMALL);
    const open = row(page, SMALL).getByRole("button", { name: SMALL }).first();
    t.check(await has(open), "request listed for its requester");
    if (!(await has(open))) return;
    await open.click();
    const d = dlg(page);
    await d.waitFor();
    t.check(/Returned by finance \(Marketing Finance Analyst, Meridian\)/.test(await d.innerText()), "dialog names finance and the reason");
    await d.locator("#req-budget").fill("28000");
    const re = d.getByRole("button", { name: "Resubmit to finance" });
    t.check(await has(re), '"Resubmit to finance" button');
    if (await has(re)) await re.click();
    await wait(page, 600);
  });

  await t.step("b11 I fund the resubmitted EUR 28k line (below the limit, no CFO step)", async () => {
    await t.signIn(ME);
    await t.goto("/approvals");
    const r = queueRow(page, SMALL).first();
    t.check(await has(r), "line is back in my queue");
    t.check(/€\s?28,000/.test(await r.innerText().catch(() => "")), "at €28,000");
    const btn = r.getByRole("button", { name: /^Approve line / });
    if (!(await has(btn))) return t.check(false, `Approve line offered (${await r.getByRole("status").innerText().catch(() => "no blocker text")})`);
    await btn.click();
    const d = page.getByTestId("decision-confirm").last();
    await d.waitFor();
    t.check(/It becomes funded/.test(await d.innerText()), "confirm says it becomes funded");
    await confirm(page, "Approve");
    await t.goto("/finance?tab=structure");
    await searchList(page, "finance-lines", "Sparkle Dish UK end-cap");
    const rt = await row(page, "Sparkle Dish UK end-cap").first().innerText().catch(() => "");
    t.check(/Approved/.test(rt), "finance line Approved");
  });

  await t.step("b12 Month-end: run reconciliation for the closed month not yet run", async () => {
    await t.goto("/finance?tab=spend");
    const run = page.getByRole("button", { name: "Run reconciliation" });
    t.check(await has(run), "Run reconciliation offered to me (FIN-008; S4 step 60 had it CFO-only)");
    if (!(await has(run))) return;
    await run.click();
    await wait(page, 600);
    t.check(/reconciled|ran with/.test(await toasts(page)), "toast reports the run");
    t.check(/Run on .* by Marketing Finance Analyst, Meridian/.test(await mainText(t)), "run recorded with my name");
  });

  await t.step("b13 Reload actuals from the simulated SAP extract", async () => {
    const btn = page.getByRole("button", { name: "Reload actuals" });
    t.check(await has(btn), "Reload actuals offered");
    if (await has(btn)) { await btn.click(); await wait(page); }
    t.check(/Reloaded the simulated extract/.test(await toasts(page)), "toast confirms reload");
    t.check(/Last SAP sync/.test(await mainText(t)), "last sync stamp shown");
  });

  await t.step("b14 Review a media invoice above tolerance: query the supplier", async () => {
    const txt = await mainText(t);
    t.check(/Media invoices against delivered spend/.test(txt), "invoice section on Spend tracking");
    const q = page.getByRole("button", { name: "Query supplier" }).first();
    t.check(await has(q), "an invoice above tolerance offers Query supplier (home driver 'Invoices above tolerance')");
    if (!(await has(q))) return;
    await q.click();
    await confirm(page, "Query supplier", "Bill is above delivered impressions for October; send the delivery log.");
    t.check(/queried with the supplier/.test(await toasts(page)), "invoice queried");
    t.check(/Queried: /.test(await mainText(t)), "row shows Queried with my note");
  });

  await t.step("b15 Settle the blocked reserve posting: recode it to a budget line", async () => {
    await t.goto("/finance?tab=reserve");
    const btn = page.getByRole("button", { name: /^Recode .* to a budget line$/ }).first();
    t.check(await has(btn), "a blocked posting offers Recode to a budget line (FIN-021)");
    if (!(await has(btn))) return;
    await btn.click();
    const d = dlg(page);
    await d.waitFor();
    const pick = d.getByRole("combobox").first();
    if (await has(pick)) await choose(page, pick, null);
    await d.locator("#recode-note").fill("Supplier invoice had no test reference; it is the brand's sampling print run.");
    await d.getByRole("button", { name: "Recode" }).click();
    await wait(page, 600);
    t.check(/recoded to/.test(await toasts(page)) || /Recoded to/.test(await mainText(t)), "posting recoded");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Budget by business unit on /budget", async () => {
    await t.goto("/budget");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "/budget opens");
    t.check(/Planned vs committed by business unit/.test(txt), "chart by business unit");
    t.check(UNITS.every((u) => txt.includes(u)), `all three business units: ${UNITS.filter((u) => !txt.includes(u)).join(", ") || "ok"}`);
    t.check(/Total committed/.test(txt) && /Utilization/.test(txt) && /Remaining/.test(txt), "Total committed, Utilization, Remaining tiles");
    t.check(/€/.test(txt) && !DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR, clean numbers");
    t.check(!(await has(page.getByRole("button", { name: /Reforecast/ }))), "no Reforecast for finance (CMO asks, CFO decides)");
  });

  await t.step("c2 Narrow to one brand (Hearth Tea) and one business unit", async () => {
    await t.goto("/finance?tab=structure");
    const b = await scopeTo(page, "Brand scope", /Hearth Tea/);
    t.check(b.matched, "Brand scope offers Hearth Tea");
    await wait(page, 500);
    let txt = await mainText(t);
    t.check(txt.includes("Hearth Tea") && !/Sparkle Dish|Glow Pure|Silk Hair|Brightwash/.test(txt.split("Budget structure").pop() ?? ""), "only Hearth Tea lines under the scope");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "a US brand still reads in EUR (shownCurrency)");
    await scopeTo(page, "Brand scope", /^All/);
    const u = await scopeTo(page, "Business unit scope", /Beauty & Personal Care/);
    t.check(u.matched, "Business unit scope offers Beauty & Personal Care");
    await wait(page, 500);
    txt = await mainText(t);
    t.check(/Glow Pure|Silk Hair/.test(txt) && !/Hearth Tea|Brightwash/.test(txt.split("Budget structure").pop() ?? ""), "BPC brands only");
    await scopeTo(page, "Business unit scope", /^All/);
  });

  await t.step("c3 Spend vs plan: find campaigns materially over plan", async () => {
    await t.goto("/budget");
    const g = page.getByRole("radiogroup", { name: "Filter campaigns by variance flag" });
    const over = g.getByRole("radio", { name: /Material, over plan/ });
    t.check(await has(over), "variance filter offers Material, over plan");
    if (await has(over)) { await over.first().click(); await wait(page); }
    const txt = await mainText(t);
    t.check(/Plan vs actual/.test(txt) && /Variance/.test(txt), "Plan vs actual table with Variance");
    t.check(!BAD_VALUE.test(txt), "no NaN in variance");
    const open = page.getByRole("button", { name: /^Open campaign / }).first();
    if (await has(open)) { await open.click(); await wait(page, 600); t.check(/\/campaigns\//.test(page.url()), "opens the campaign"); }
  });

  await t.step("c4 Trade spend: read trade intensity on the scorecard, then look for trade spend by retailer", async () => {
    await t.goto("/scorecard");
    let txt = await mainText(t);
    t.check(!(await isRestricted(page)), "/scorecard opens");
    t.check(/trade intensity|trade spend/i.test(txt), "a trade spend / trade intensity KPI is on the scorecard (KPI-021)");
    await t.goto("/channels?tab=trade");
    txt = await mainText(t);
    t.check(!(await isRestricted(page)) && /Trade spend/.test(txt), "trade spend by retailer opens for finance (see bug row: channels closed to Finance Analyst)");
  });

  await t.step("c5 Export lines, spend and invoices for the review pack", async () => {
    await t.goto("/finance?tab=structure");
    const f1 = await download(page, page.getByRole("button", { name: /Export CSV/ }).first());
    t.check(f1 && /finance-lines/.test(f1.name), `finance-lines.csv downloads (${f1?.name})`);
    t.check(f1 && /\d{4,}/.test(f1.body) && !/Restricted|NaN|undefined/.test(f1.body), "export has real amounts, no masks or NaN");
    t.check(f1 && /Business unit|Brand/.test(f1.body.split("\n")[0]), "export has brand / business unit columns");
    await t.goto("/finance?tab=spend");
    const f2 = await download(page, page.getByRole("button", { name: /Export CSV/ }).first());
    t.check(f2 && /finance-spend/.test(f2.name), `finance-spend.csv downloads (${f2?.name})`);
  });

  await t.step("c6 Ask MarCom about a campaign's budget and spend", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("What is the budget and committed spend on Hearth Tea Club Pack Value?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/Hearth Tea/.test(ans), "answer is about Hearth Tea Club Pack Value");
    t.check(/€\s?\d/.test(ans) && !/No budget line is open to the Finance Analyst/.test(ans),
      "answer gives the budget figure finance sees on /budget (C1 row: budgetAccess.ts vs copilot canShowBudget)");
    t.check(!DOLLAR.test(ans), "money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c7 Check budget moves waiting on the CFO, read-only", async () => {
    await t.goto("/finance?tab=reallocation");
    const txt = await mainText(t);
    t.check(/Waiting on CFO \(Chief Executive, Meridian Consumer Group\)|No moves/i.test(txt), "moves read as waiting on the CFO");
    t.check(!(await has(page.getByRole("button", { name: /^Approve MOV-.* as / }))), "no move approval for me");
    await t.goto("/programs?tab=pack");
    t.check(!(await isRestricted(page)) && !BAD_VALUE.test(await mainText(t)), "Review pack opens with clean numbers (S4 step 61)");
  });

  await t.step("c8 Read sales value attribution for the quarter", async () => {
    await t.goto("/attribution");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "/attribution opens");
    t.check(/Sales value attribut/.test(txt), "CPG wording: Sales value attribution");
    t.check(/€/.test(txt) && !DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR, clean numbers");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Cannot raise, edit or approve finance budget lines", async () => {
    await t.goto("/finance?tab=structure");
    t.check(!(await has(page.getByRole("button", { name: /Add line/ }))), "no Add line (CMO and budget owners raise lines)");
    t.check(!(await has(page.getByRole("button", { name: "Edit", exact: true }))), "no Edit on lines");
    const manual = page.getByRole("button", { name: /^Approve (?!line)/ });
    t.check(!(await has(manual)), "no Approve on page-raised lines (brand approver or CFO decides, SC-14)");
  });

  await t.step("d2 Cannot propose or decide budget moves", async () => {
    await t.goto("/finance?tab=reallocation");
    t.check(!(await has(page.getByRole("button", { name: /Propose move/ }))), "no Propose move");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Reject) MOV-/ }))), "no Approve/Reject on moves (CFO gate)");
  });

  await t.step("d3 Cannot change the total, allocations, rules or forecasts", async () => {
    await t.goto("/finance?tab=total");
    const txt = await mainText(t);
    t.check(/Model a change/.test(txt) && !/Propose a change/.test(txt), "total reads Model a change (CMO proposes)");
    t.check(!(await has(page.getByRole("button", { name: /Approve change|Reject change/ }))), "no Approve/Reject change on the total");
    t.check(!(await has(page.getByRole("button", { name: /Set allocations/ }))), "no Set allocations");
    t.check(!(await has(page.getByRole("button", { name: /Add rule/ }))), "no Add rule");
    await t.goto("/finance?tab=forecast");
    t.check(!(await has(page.getByRole("button", { name: /^Edit forecast for / }))), "no forecast edits (finance business partner role)");
  });

  await t.step("d4 Cannot raise or decide plan requests", async () => {
    await t.goto("/planning");
    t.check(!(await isRestricted(page)), "/planning opens (PLAN-001)");
    await tab(page, "Intake");
    t.check(!(await has(page.getByRole("button", { name: /New request/ }))), "no New request");
    t.check(!(await has(page.getByRole("button", { name: /^Approve$|^Reject$|^Send back$/ }))), "no Approve/Reject/Send back in Intake");
  });

  await t.step("d5 Pages outside finance are refused", async () => {
    for (const route of ["/admin", "/creative", "/ideas", "/content", "/assets", "/pr", "/company-data"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
    t.check(await has(page.getByRole("button", { name: "Request access" })), "restricted page offers Request access");
  });

  await t.step("d6 Pages this role needs are open", async () => {
    for (const route of ["/dashboard", "/finance", "/budget", "/programs", "/attribution", "/scorecard", "/performance", "/campaigns", "/approvals", "/planning"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });

  await t.step("d7 Pages where finance holds a right also open (agency fee release, channel split notices)", async () => {
    await t.goto("/agencies");
    t.check(!(await isRestricted(page)), "/agencies opens: finance may release agency fees (agencies.ts canReleaseFee, Report R30)");
    await t.goto("/channels?tab=split");
    t.check(!(await isRestricted(page)), "/channels opens: finance is told of every split change (WF-010 step 1)");
  });
});
