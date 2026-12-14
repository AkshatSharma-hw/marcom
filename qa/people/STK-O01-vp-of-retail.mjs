// Person journey: STK-O01 "VP of Retail, Meridian" (org-structure role VP of Retail, reports to the CMO, scope plan
// retailBrands = all five consumer brands in every region; the Trade Marketing Specialist, Regional Retail Manager and
// Store Marketing Manager report to it).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-O01-vp-of-retail.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O01/plan.md. Order: a. home page, b. workflows (trade requests from the
// Trade Marketing Specialist through lead review to the CMO, trade plans across markets, channel line approval, the joint
// business plan, in-store execution, sell-out), c. a day in the life, d. permission probes.
// Code notes: rights (src/lib/orgRoles.ts:107-121) are view on everything plus A on planning, channels, approvals and
// aicontext, and X everywhere. /dashboard is not in the rights; the home is /strategy (src/lib/homes.ts:312-320).
// A Trade Marketing Specialist's request goes to the VP of Retail for lead review (orgApproval.ts leadFor, reportsTo), then
// to the CMO (OrgQueue "Requests cleared by your team"). Channel lines: canApproveLine (channels.ts:1259), budget above the
// reserve limit is the CMO's (CHAN-001). Plan budget lines are finance's (planning.ts:81, PLAN-001).
// Scenario book: S9 steps 21, 25-27, 30-32, 49, 70; S2 step 16, 71, E7; S4 (CFO gate, FIN-001).
// STK-G04's script already covers the trade marketer's side of a trade request, Trade split from a one-market view,
// sampling days EVT-005 and the post-event review; this script does not repeat them.
import { person } from "./_lib.mjs";

const ME = "VP of Retail, Meridian";
const CMO = "Chief Marketing Officer, Meridian";
const TMS = "Trade Marketing Specialist, India";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const EURO = /€\s?\d|\d\s?€|EUR\s?\d/;
const ALL_FIVE = ["Sparkle Dish", "Brightwash", "Glow Pure", "Silk Hair", "Hearth Tea"];

// Trade requests are named by the app: "<brand> <mechanic> at <retailer>, <window>" (tradeRequest.ts tradeIntakeForm).
const MULTI = "Sparkle Dish Multi-buy at Bazaar Square"; // the year-end multi-buy PR-IN-2026-031 / TRL-001
const SAMPLE = "Glow Pure In-store sampling at Bazaar Square";
const SEND_BACK = "Bazaar Square has the Silk Hair sampling days on 14-15 Nov; move Glow Pure to January and cut it to EUR 15k.";
const DECLINE = "Glow Pure serum already has sponsored search at Bazaar Square (TRL-004); one trial support per quarter.";

/* ---------------- small helpers (same shapes as STK-G04 and STK-O02) ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const row = (page, text) => page.getByRole("row").filter({ hasText: text });
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const rowText = async (page, text) => row(page, text).first().innerText().catch(() => "");
const flat = (s, n = 160) => String(s).replace(/\s+/g, " ").slice(0, n);

async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await wait(page);
}
async function searchList(page, id, text) {
  const s = page.getByLabel(`Search ${id}`);
  if (await s.count()) { await s.first().fill(text); await wait(page, 300); }
}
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
async function confirm(page, verb, reason) {
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  const box = d.locator("#decision-confirm-reason");
  if (reason && (await box.count())) await box.fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).click();
  await d.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await wait(page);
}
async function openBell(page) {
  await page.getByRole("button", { name: /^Notifications/ }).first().click();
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
const leadRow = (page, text) => page.getByTestId("lead-queue-row").filter({ hasText: text }).first();
const planDecisionRow = (page, text) => page.getByTestId("plan-decision-queue").locator("li").filter({ hasText: text }).first();
async function download(page, button) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), button.click()]);
  return dl;
}

/** Planning > Intake > New trade request, as the Trade Marketing Specialist. */
async function raiseTrade(page, r) {
  await page.getByRole("button", { name: /New trade request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  const brand = await choose(page, d.locator("#trade-brand"), r.brand);
  const retailer = await choose(page, d.locator("#trade-retailer"), /^Bazaar Square$/);
  await choose(page, d.locator("#trade-mechanic"), r.mechanic);
  await d.locator("#trade-spend").fill(String(r.spend));
  await d.locator("#trade-start").fill(r.start);
  await d.locator("#trade-end").fill(r.end);
  await choose(page, d.locator("#trade-goal"), /trade|sales|distribution|share|listing/i);
  await d.getByRole("button", { name: "Submit trade request" }).click();
  await wait(page, 700);
  const open = await d.isVisible().catch(() => false);
  const errs = open ? flat(await d.innerText(), 240) : "";
  if (open) await d.getByRole("button", { name: "Cancel" }).first().click().catch(() => {});
  return { brand, retailer, ok: !open, errs, toast: await toasts(page) };
}

/** A lead-queue decision on /approvals: verb is "Approve" or the row's return label (Send back / Request changes). */
async function leadDecide(page, name, verbRe, reason) {
  const q = leadRow(page, name);
  if (!(await q.count())) return { found: false };
  const btn = q.getByRole("button", { name: verbRe }).first();
  if (!(await btn.count())) return { found: true, offered: false, text: await q.innerText() };
  const label = ((await btn.innerText()) || "").trim();
  await btn.click();
  await confirm(page, label, reason);
  return { found: true, offered: true, label, toast: await toasts(page) };
}

await person("STK-O01", ME, async (t) => {
  const { page } = t;

  /* ================= a. Home page (the VP of Retail's dashboard) ================= */

  await t.step("a1 Sign-in lands on my home with the five retail drivers", async () => {
    await t.goto("/dashboard");
    // homes.ts 'VP of Retail' home is /strategy; /dashboard is outside the role's rights (default deny, rbac.ts:460).
    t.check((await isRestricted(page)) || !/\/dashboard/.test(page.url()), "/dashboard is not my home (restricted or redirected)");
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    for (const k of ["Numeric distribution", "Retail sell-through", "Trade-spend rate", "Retailer sales", "Promo compliance"])
      t.check(tiles.includes(k), `driver tile "${k}"`);
    t.check(await page.getByTestId("waiting-on-me").isVisible().catch(() => false), '"Waiting on me" card shown');
    t.check(!BAD_VALUE.test(tiles), "no NaN/undefined in tiles");
  });

  await t.step("a2 Every retail tile has a Meridian reading", async () => {
    const read = async (k) => flat(await page.locator(`[data-driver="${k}"]`).innerText().catch(() => ""), 120);
    const nd = await read("numericDistribution");
    // tradeAccounts.ts: 75% India, 96% UK per account; the average over my accounts sits between them.
    const ndPct = Number((/(\d+)%/.exec(nd) ?? [])[1]);
    t.check(ndPct >= 75 && ndPct <= 96, `numeric distribution between 75% and 96% (${nd})`);
    t.check(/account/.test(nd), "numeric distribution says over how many accounts");
    const rate = await read("tradeSpendRate");
    t.check(/\d+(\.\d)?%/.test(rate), `trade-spend rate reads a % (${rate})`);
    t.check(/Sparkle Dish|Hearth Tea|portfolio|all brands|UK|US|India/i.test(rate), `trade-spend rate says which brand or market it covers (${rate})`);
    const pc = await read("promoCompliance");
    t.check(/%/.test(pc) && /run promotions/.test(pc), `promo compliance reads "x of y run promotions" (${pc})`);
    // homeDrivers.ts:313,320: sellThrough and retailerSales are NOT_HELD, so they show "—" (reported in person-STK-O01.csv).
    t.check(!/—/.test(await read("sellThrough")), "Retail sell-through has a reading, not a dash");
    t.check(!/—/.test(await read("retailerSales")), "Retailer sales has a reading, not a dash");
    const txt = await mainText(t);
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined on the page");
  });

  await t.step("a3 Home is the VP of Retail's, not a generic or trade-marketer one", async () => {
    const txt = await mainText(t);
    const chip = await page.getByRole("button", { name: /^Signed in as / }).first().innerText().catch(() => "");
    t.check(/VP of Retail/.test(chip + txt), 'my title "VP of Retail" is shown');
    t.check(!/Avg engagement rate|Preorders|Total reach/.test(txt), "no campaign-operations tiles");
    t.check(!/Trade spend vs trade budget|Retailer feeds failing/.test(txt), "not the Trade Marketer's tiles (homes.ts TRADE)");
    t.check(!/Waiting for my signature|Brands without a complete card/.test(txt), "not the VP of Brand's tiles");
    for (const [key, href] of [["numericDistribution", "/accounts"], ["tradeSpendRate", "/performance"], ["promoCompliance", "/accounts"]]) {
      t.check((await page.locator(`[data-driver="${key}"] a`).count()) > 0, `tile ${key} links to ${href}`);
    }
    const link = page.locator('[data-driver="numericDistribution"] a');
    if (await link.count()) {
      await link.first().click();
      await wait(page, 600);
      t.check(/\/accounts/.test(page.url()) && !(await isRestricted(page)), "numeric distribution tile opens Accounts");
    }
  });

  await t.step("a4 Trade intensity on the scorecard (S9 step 70)", async () => {
    await t.goto("/scorecard");
    t.check(!(await isRestricted(page)), "scorecard opens");
    const txt = await mainText(t);
    t.check(/Sparkle Dish UK trade intensity/.test(txt), "KPI-010 Sparkle Dish UK trade intensity shown");
    t.check(/Hearth Tea US trade intensity/.test(txt), "KPI-011 Hearth Tea US trade intensity shown");
    t.check(/Sparkle Dish India trade intensity/.test(txt), "KPI-021 Sparkle Dish India trade intensity shown");
    t.check(/22\.\d\s?%/.test(txt), "Sparkle Dish UK reads about 22.4-22.6% against 20%");
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "no NaN/undefined/USD");
  });

  /* ================= b. Workflows ================= */

  await t.step("b1 Trade Marketing Specialist raises two trade requests at Bazaar Square", async () => {
    await t.signIn(TMS);
    await t.goto("/planning");
    await tab(page, "Intake");
    const a = await raiseTrade(page, { brand: /Sparkle Dish/, mechanic: /^Multi-buy$/, spend: 120000, start: "2026-12-01", end: "2026-12-21" });
    t.check(a.ok, `multi-buy submits ${a.errs}`);
    t.check(/Submitted REQ-/.test(a.toast), `toast "Submitted REQ-..." (${a.toast})`);
    const b = await raiseTrade(page, { brand: /Glow Pure/, mechanic: /In-store sampling/, spend: 22000, start: "2026-11-20", end: "2026-11-30" });
    t.check(b.ok, `sampling submits ${b.errs}`);
    for (const name of [MULTI, SAMPLE]) {
      await searchList(page, "requests", name);
      const rt = await rowText(page, name);
      t.check(/Submitted/.test(rt), `"${name}" is Submitted`);
      t.check(EURO.test(rt) && !DOLLAR.test(rt), `"${name}" budget in EUR`);
    }
  });

  await t.step("b2 Both requests reach me as the specialist's lead", async () => {
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/Bazaar Square|trade request|request/i.test(bell), `bell tells me requests wait on me (${flat(bell, 120)})`);
    await t.goto("/approvals");
    t.check(!(await isRestricted(page)), "Approvals opens");
    for (const name of [MULTI, SAMPLE]) {
      const q = leadRow(page, name);
      t.check((await q.count()) > 0, `"${name}" is under "From your team"`);
      if (await q.count()) t.check(/Trade Marketing Specialist/.test(await q.innerText()), "row names the Trade Marketing Specialist who sent it");
    }
    await t.goto("/strategy");
    const card = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(/Bazaar Square|REQ-/.test(card), `home "Waiting on me" lists the trade requests (${flat(card, 120)})`);
  });

  await t.step("b3 I send the Glow Pure sampling back with what to change", async () => {
    await t.goto("/approvals");
    const r = await leadDecide(page, SAMPLE, /^(Send back|Request changes)/, SEND_BACK);
    t.check(r.offered, "Send back / Request changes offered");
    t.check(/sent back|changes/i.test(r.toast ?? ""), `toast confirms it went back (${r.toast})`);
    t.check((await leadRow(page, SAMPLE).count()) === 0, "it leaves my queue");
  });

  await t.step("b4 I clear the Sparkle Dish multi-buy on to the CMO", async () => {
    const r = await leadDecide(page, MULTI, /^Approve/);
    t.check(r.offered, "Approve offered on the multi-buy");
    const ir = await intakeRow(t, MULTI);
    const rt = await ir.innerText().catch(() => "");
    t.check(/Submitted/.test(rt), `request still Submitted, now for the plan decision (${flat(rt)})`);
    t.check((await ir.getByRole("button", { name: "Approve", exact: true }).count()) === 0, "no plan-level Approve for me in Intake (the CMO decides the plan)");
    t.check(/€\s?120,000|€\s?120k|120,000/i.test(rt), `budget reads EUR 120,000 (${flat(rt)})`);
  });

  await t.step("b5 Specialist reads my reason, resubmits at EUR 15k; I clear it", async () => {
    await t.signIn(TMS);
    const bell = await openBell(page);
    t.check(/Silk Hair sampling days|sent back|changes/i.test(bell), "specialist is told the sampling came back, with my reason");
    const ir = await intakeRow(t, SAMPLE);
    await ir.getByRole("button", { name: new RegExp(SAMPLE) }).first().click().catch(() => {});
    const d = dlg(page);
    const opened = await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
    t.check(opened, "request opens for the specialist");
    if (opened) {
      t.check(/Silk Hair sampling days|Changes requested/i.test(await d.innerText()), "dialog shows my change note");
      if (await d.locator("#req-budget").count()) await d.locator("#req-budget").fill("15000");
      const again = d.getByRole("button", { name: /^Resubmit$/ });
      t.check((await again.count()) > 0, '"Resubmit" offered (WF-007 PLAN-005)');
      if (await again.count()) await again.first().click();
      await wait(page, 600);
      t.check(/Resubmitted .* VP of Retail/.test(await toasts(page)), "toast: resubmitted to the VP of Retail");
      if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Cancel|Close/ }).first().click().catch(() => {});
    }
    await t.signIn(ME);
    await t.goto("/approvals");
    const r = await leadDecide(page, SAMPLE, /^Approve/);
    t.check(r.offered, "the resubmitted sampling is back in my queue and I clear it");
  });

  await t.step("b6 CMO approves the multi-buy into the plan and declines the sampling", async () => {
    await t.signIn(CMO);
    await t.goto("/approvals");
    const m = planDecisionRow(page, MULTI);
    t.check((await m.count()) > 0, 'CMO sees the multi-buy under "Requests cleared by your team"');
    if (await m.count()) {
      t.check(/VP of Retail/.test(await m.innerText()), "row says the VP of Retail cleared it");
      await m.getByRole("button", { name: /^Approve/ }).first().click();
      await confirm(page, "Approve");
    }
    const s = planDecisionRow(page, SAMPLE);
    t.check((await s.count()) > 0, "CMO sees the sampling");
    if (await s.count()) {
      await s.getByRole("button", { name: /^Decline/ }).first().click();
      await confirm(page, "Decline", DECLINE);
    }
  });

  await t.step("b7 I see both outcomes and am told", async () => {
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/annual plan|approved|declined/i.test(bell), `bell tells me the CMO decided (${flat(bell, 120)})`);
    t.check(/Approved/.test(await (await intakeRow(t, MULTI)).innerText().catch(() => "")), "multi-buy Approved");
    t.check(/Declined/.test(await (await intakeRow(t, SAMPLE)).innerText().catch(() => "")), "sampling Declined");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", MULTI.slice(0, 25));
    const bl = await rowText(page, MULTI.slice(0, 25));
    t.check(bl.length > 0 && EURO.test(bl), `the multi-buy has a plan budget line in EUR (${flat(bl)})`);
  });

  await t.step("b8 Trade split shows all three markets' plans in EUR", async () => {
    await t.goto("/channels");
    const trade = page.getByRole("tab", { name: "Trade split" });
    t.check((await trade.count()) > 0, '"Trade split" tab offered (TRADE_VIEW_ROLES)');
    if (await trade.count()) await tab(page, "Trade split");
    const picker = page.locator("#trade-plan");
    const offered = (await picker.count()) ? (await choose(page, picker, /India modern trade/, true)).texts : [];
    for (const p of ["India modern trade plan", "UK grocery and discount trade plan", "US club trade plan"])
      t.check(offered.some((x) => x.includes(p)), `plan "${p}" offered (offered: ${offered.join(", ")})`);
    const txt = await mainText(t);
    t.check(/TRL-001/.test(txt) && /Year-end multi-buy, Sparkle Dish 750 ml/.test(txt), "TRL-001 year-end multi-buy at Bazaar Square");
    t.check(EURO.test(await rowText(page, "TRL-001")), "TRL-001 amount in EUR (EUR 120k), not masked");
    t.check(EURO.test(await page.getByTestId("trade-plan-line").innerText().catch(() => "")), "plan total in EUR");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "no USD, NaN or undefined");
  });

  await t.step("b9 I approve a completed trade channel line (S9 steps 25-26)", async () => {
    await t.goto("/channels");
    await tab(page, "Channel lines");
    const links = page.getByTestId("channels-lines-row").locator("button.text-info");
    const n = Math.min(await links.count(), 12);
    t.check(n > 0, "channel lines listed for my brands");
    let approved = false, sawDialog = false;
    for (let i = 0; i < n && !approved; i++) {
      await links.nth(i).click().catch(() => {});
      const d = dlg(page);
      if (!(await d.isVisible().catch(() => false))) continue;
      sawDialog = true;
      const btn = d.getByRole("button", { name: "Approve line" });
      if ((await btn.count()) && (await btn.isEnabled())) {
        const body = await d.innerText();
        t.check(/Hypothesis/.test(body) && /Review date/.test(body), "line shows hypothesis and review date before I approve");
        await btn.click();
        await wait(page, 500);
        approved = true;
        t.check(/approved/i.test(await toasts(page)), "toast confirms the line is approved");
      } else {
        await d.getByRole("button", { name: /^(Close|Cancel)$/ }).first().click().catch(() => page.keyboard.press("Escape"));
      }
      await wait(page, 200);
    }
    t.check(sawDialog, "a line opens in its dialog");
    t.check(approved, "at least one Draft line with budget offers an enabled Approve line to me");
    t.check((await page.getByRole("button", { name: /Save line|Add line/ }).count()) === 0, "I am not offered Save or Add line (channels VA, no E/C)");
  });

  await t.step("b10 Joint business plan at Daily Fresh Grocers: read, and sign (S9 steps 30-32)", async () => {
    await t.goto("/accounts");
    t.check(!(await isRestricted(page)), "Accounts opens (R58: the VP reads the retailer accounts)");
    const txt = await mainText(t);
    for (const a of ["Bazaar Square", "Daily Fresh Grocers", "ValuePoint Discount"]) t.check(txt.includes(a), `${a} listed`);
    const acc = page.getByRole("link", { name: /^Daily Fresh Grocers$/ }).first();
    if (await acc.count()) {
      await acc.click();
      await wait(page, 600);
      await tab(page, "Joint business plan");
      const plan = await mainText(t);
      t.check(/plan|target|review/i.test(plan), "joint business plan tab readable");
      t.check((await page.getByRole("button", { name: /^(Edit plan|Mark reviewed)$/ }).count()) === 0, "no Edit plan or Mark reviewed for me (accounts V)");
      // Scenario book S9 30-32: the VP of Retail signs the JBP. The app has no JBP subject or sign action (product gap).
      t.check((await page.getByRole("button", { name: /Sign|Approve plan|Approve/ }).count()) > 0, "a Sign / Approve action on the joint business plan for the VP of Retail");
      await tab(page, "Trade terms");
      const terms = await mainText(t);
      t.check(/CT-2026-0101/.test(terms) || /2027/.test(terms), "trade terms show the contract and its 2027 expiry");
      t.check(EURO.test(terms) && !DOLLAR.test(terms), "contract value in EUR");
    } else t.check(false, "Daily Fresh Grocers opens");
  });

  await t.step("b11 Festive window and store set-up on the calendar (S2 step 16, S9 step 49)", async () => {
    await t.goto("/calendar");
    t.check(!(await isRestricted(page)), "Calendar opens");
    await tab(page, "Timeline");
    const show = page.getByRole("button", { name: "Show events" });
    if (await show.count()) await show.first().click();
    await wait(page);
    const txt = await mainText(t);
    t.check(/Festive in-store activation/.test(txt), "EVT-002 Festive in-store activation on the timeline");
    t.check(/Sparkle Dish|Multi-buy/i.test(txt), "Sparkle Dish multi-buy work on the calendar");
    t.check((await page.getByRole("button", { name: /^(New activity|Add activity|Edit)$/ }).count()) === 0, "calendar is read-only for me");
    await t.goto("/events");
    const ev = page.getByText("Festive in-store activation").first();
    if (await ev.count()) {
      await ev.click();
      await wait(page, 600);
      t.check(/Bazaar Square flagship, Mumbai/.test(await mainText(t)), "event names the Bazaar Square flagship, Mumbai");
    }
  });

  await t.step("b12 Sell-out: retailer sales by week on Connectors (CONN-007)", async () => {
    await t.goto("/connectors");
    t.check(!(await isRestricted(page)), "Connectors opens");
    await tab(page, /Retail media feed/);
    const card = page.getByTestId("retailer-sales");
    t.check((await card.count()) > 0, '"Retailer sales" card shown to the VP of Retail');
    const txt = await card.innerText().catch(() => "");
    t.check(/a count, not money/.test(txt), "unit says sales are a count, not money");
    t.check(/\bweek/i.test(txt) && !BAD_VALUE.test(txt), "weeks listed, no NaN/undefined");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: what waits on me and what changed overnight", async () => {
    await t.goto("/strategy");
    const card = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(/Nothing waits on you|waiting/i.test(card), "Waiting on me readable");
    const bell = await openBell(page);
    t.check(bell.length > 0 && !BAD_VALUE.test(bell), "bell readable");
  });

  await t.step("c2 Check the UK grocery trade plan line by line and export it", async () => {
    await t.goto("/channels");
    await tab(page, "Trade split");
    const picker = page.locator("#trade-plan");
    if (await picker.count()) await choose(page, picker, /UK grocery and discount/);
    await searchList(page, "channels-trade-lines", "Daily Fresh");
    t.check(/Half-price fortnight, Sparkle Dish 500 ml/.test(await mainText(t)), "TRL-009 half-price fortnight at Daily Fresh Grocers");
    t.check(EURO.test(await rowText(page, "TRL-009")), "TRL-009 in EUR (EUR 90k)");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered (X on channels)");
    if (await exp.count()) t.check(!!(await download(page, exp.last())), "export downloads a file");
  });

  await t.step("c3 Which past promotions ran over plan at Bazaar Square", async () => {
    await t.goto("/accounts");
    const acc = page.getByRole("link", { name: /^Bazaar Square$/ }).first();
    if (await acc.count()) {
      await acc.click();
      await wait(page, 600);
      await tab(page, "Promotions");
      const txt = await mainText(t);
      t.check(/PR-IN-2026-023/.test(txt) && /Multi-buy festive/.test(txt), "PR-IN-2026-023 festive multi-buy listed");
      t.check(/21\.4/.test(txt), "uplift 21.4% shown");
      t.check(EURO.test(txt) && !DOLLAR.test(txt), "planned and actual spend in EUR (150k vs 162k)");
      await tab(page, "Orders");
      t.check(/2026-10|Oct/.test(await mainText(t)), "October sell-in orders shown");
    } else t.check(false, "Bazaar Square opens");
  });

  await t.step("c4 Ask MarCom which promotions run over plan", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("Which retailer promotions ran over their planned trade spend this quarter, and where is Sparkle Dish UK trade intensity against the 20% target?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/promotion|trade|Bazaar Square|Daily Fresh|intensity/i.test(ans), "answer is about trade promotions or trade intensity");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    t.check(!BAD_VALUE.test(ans), "no NaN/undefined in the answer");
    await page.keyboard.press("Escape");
  });

  await t.step("c5 Read retail performance across all five brands and export", async () => {
    await t.goto("/performance");
    t.check(!(await isRestricted(page)), "Performance opens");
    const txt = await mainText(t);
    const named = ALL_FIVE.filter((b) => txt.includes(b));
    t.check(named.length >= 3, `figures for my brands (${named.join(", ")})`);
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "no NaN/undefined/USD");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered on Performance");
  });

  await t.step("c6 Check the trade budget against plan", async () => {
    await t.goto("/budget");
    t.check(!(await isRestricted(page)), "Budget opens (view)");
    const txt = await mainText(t);
    t.check(EURO.test(txt) && !DOLLAR.test(txt), "budget in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check((await page.getByRole("button", { name: /^(Reforecast|Edit|Save)$/ }).count()) === 0, "no reforecast or edit for me");
  });

  await t.step("c7 See whether the overnight retailer feeds came in", async () => {
    await t.goto("/commerce");
    t.check(!(await isRestricted(page)), "Commerce opens (R61)");
    const txt = await mainText(t);
    t.check(/Connected|Failed|Last|sync/i.test(txt), "feed status readable");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c8 Look at the multi-buy campaign the year-end promotion extends", async () => {
    await t.goto("/campaigns");
    const txt = await mainText(t);
    t.check(/Sparkle Dish Multi-buy Season — India/.test(txt), "CMP-001 listed");
    await t.goto("/campaigns/CMP-001");
    const c = await mainText(t);
    t.check(!/outside your brands/i.test(c) && !(await isRestricted(page)), "CMP-001 opens for me");
    t.check(EURO.test(c) && !DOLLAR.test(c), "campaign budget in EUR");
    t.check((await page.getByRole("button", { name: /^(Edit|Change status|Close campaign)$/ }).count()) === 0, "read only: no Edit, Change status or Close campaign");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Pages outside my rights are refused", async () => {
    for (const route of ["/dashboard", "/learning", "/adtech", "/social", "/admin", "/access", "/guardrails", "/customers"]) {
      await t.goto(route);
      t.check((await isRestricted(page)) || !page.url().includes(route), `${route} refused`);
    }
  });

  await t.step("d2 I cannot raise requests or approve plan budget lines", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    t.check((await page.getByRole("button", { name: /New request|New trade request/ }).count()) === 0, "no New request or New trade request (planning VA)");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line on plan budget lines (finance only, PLAN-001)");
    await tab(page, "Annual plan");
    t.check((await page.getByRole("button", { name: /Lock plan|Approve plan/ }).count()) === 0, "no Lock plan or Approve plan");
  });

  await t.step("d3 I cannot edit a retailer account or its plan", async () => {
    await t.goto("/accounts");
    const acc = page.getByRole("link", { name: /^ValuePoint Discount$/ }).first();
    if (await acc.count()) { await acc.click(); await wait(page, 600); }
    t.check((await page.getByRole("button", { name: /^(Edit|Edit plan|Edit account|Mark reviewed|Start a play)$/ }).count()) === 0, "no edit controls on the account");
  });

  await t.step("d4 I cannot sign a channel budget above the reserve limit or move it", async () => {
    await t.goto("/channels");
    await tab(page, /Budget split/);
    t.check((await page.getByRole("button", { name: /^Approve budget for / }).count()) === 0, "no Approve budget above the reserve (CHAN-001: the CMO's)");
    t.check((await page.getByRole("button", { name: /reserve limit|Set limit/i }).count()) === 0, "no control to set the reserve limit");
    t.check((await page.getByRole("button", { name: /^Edit split for / }).count()) === 0, "no Edit split");
  });

  await t.step("d5 I cannot decide the CFO gate or a move between brands", async () => {
    await t.goto("/finance");
    t.check(!(await isRestricted(page)), "Finance opens (view)");
    const realloc = page.getByRole("tab", { name: /Reallocation/ });
    if (await realloc.count()) await tab(page, /Reallocation/);
    t.check((await page.getByRole("button", { name: /Approve as CFO|Approve for the enterprise/ }).count()) === 0, "no Approve as CFO / for the enterprise (FIN-001, 'No moves between brands')");
  });

  await t.step("d6 I cannot approve a digital channel line (M5.1: retail decides trade)", async () => {
    await t.goto("/channels");
    await tab(page, "Channel lines");
    // channels.ts:88 says the VP of Retail decides trade plans and the VP of Digital Marketing digital ones,
    // but canApprove is by role only (reported in person-STK-O01.csv). Open a paid digital line and look.
    const digital = page.getByTestId("channels-lines-row").locator("button.text-info").filter({ hasText: /social|search|email|display|video|influencer|programmatic|web/i });
    t.check((await digital.count()) > 0, "a digital channel line is listed");
    if (await digital.count()) {
      await digital.first().click();
      const d = dlg(page);
      await d.waitFor({ timeout: 4000 }).catch(() => {});
      t.check((await d.getByRole("button", { name: /^(Approve line|Reopen line)$/ }).count()) === 0, "no Approve line or Reopen line on a digital line for the VP of Retail");
      await page.keyboard.press("Escape");
    }
  });

  await t.step("d7 What I must be able to do is open", async () => {
    for (const route of ["/strategy", "/planning", "/channels", "/accounts", "/commerce", "/connectors", "/calendar", "/events", "/execution", "/performance", "/scorecard", "/budget", "/finance", "/approvals", "/ai-context", "/company-data", "/campaigns", "/assets"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
    await t.goto("/ai-context");
    t.check(/VP of Retail/.test(await mainText(t)) || (await page.getByRole("tab", { name: /Review/ }).count()) > 0, "AI context review names the VP of Retail as a budget reviewer");
  });
});
