// Person journey: STK-G04 "Trade Marketing Manager, India" (app role Trade Marketer, an overlay person outside the
// organizational structure; grants GRT-021 brand Silk Hair BRD-005 and GRT-022 region India REG-IN).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-G04-trade-marketing.mjs
// Plan: /mnt/project-files/marcomm/people/STK-G04/plan.md. Order: a. dashboard, b. trade workflows (trade plan by
// retailer, multi-buy and price-off trade requests through intake, trade spend line, retailer account plan, in-store
// execution, promotion calendar, post-event ROI), c. a day in the life, d. permission probes.
// The scenario book names no Trade Marketer; its trade steps belong to the Trade Marketing Specialist (S2, S9, S12).
// This script runs those trade jobs as the trade marketing manager would, on Silk Hair in India.
// Style and helper shapes follow qa/people/STK-G09-brand-manager-home-care.mjs. G09 already reported that an approved
// promotion's trade spend line goes to finance, not trade (person-STK-G09.csv); b9 only shows it from this side.
import { person } from "./_lib.mjs";

const ME = "Trade Marketing Manager, India";
const CMO = "Chief Marketing Officer, Meridian";
const TMS = "Trade Marketing Specialist, India";

const MINE = /Silk Hair/;
const NOT_MINE = /Sparkle Dish|Brightwash|Glow Pure|Hearth Tea/;
const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const EURO = /€\s?\d|\d\s?€|EUR\s?\d/;

// Trade requests are named by the app: "<brand> <mechanic> at <retailer>, <window>" (tradeRequest.ts tradeIntakeForm).
const MULTI = "Silk Hair Multi-buy at Bazaar Square";
const PRICE = "Silk Hair Price-off at";
const MULTI_SPEND = 30000; // typed in EUR, the currency every page shows
const PRICE_SPEND = 18000;

/* ---------------- small helpers (same shapes as STK-G09) ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);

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
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const rowText = async (page, text) => row(page, text).first().innerText().catch(() => "");
/** Euro amount in a row as a number (first "€ 1,234" or "€1.2k"), or NaN. */
function euros(txt) {
  const m = /€\s?([\d.,]+)\s?(k|m)?/i.exec(txt);
  if (!m) return NaN;
  const n = Number(m[1].replace(/,/g, ""));
  return m[2] ? n * (m[2].toLowerCase() === "k" ? 1e3 : 1e6) : n;
}

/** Planning > Intake > New trade request, filled and submitted. Returns what the form offered. */
async function raiseTrade(page, r) {
  await page.getByRole("button", { name: /New trade request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  const brand = await choose(page, d.locator("#trade-brand"), /Silk Hair/);
  const retailer = await choose(page, d.locator("#trade-retailer"), r.retailer);
  const mechanic = await choose(page, d.locator("#trade-mechanic"), r.mechanic);
  await d.locator("#trade-spend").fill(String(r.spend));
  await d.locator("#trade-start").fill(r.start);
  await d.locator("#trade-end").fill(r.end);
  const goal = await choose(page, d.locator("#trade-goal"), r.goal ?? /listing|distribution|sales|share|repair/i);
  const region = await d.innerText().catch(() => "");
  await d.getByRole("button", { name: "Submit trade request" }).click();
  await wait(page, 700);
  const open = await d.isVisible().catch(() => false);
  const errs = open ? (await d.innerText()).slice(0, 240) : "";
  if (open) await d.getByRole("button", { name: "Cancel" }).first().click().catch(() => {});
  return { brand, retailer, mechanic, goal, region, ok: !open, errs, toast: await toasts(page) };
}

/** Another person decides a submitted request from its intake row. */
async function decideRequest(t, page, who, name, verb, reason) {
  await t.signIn(who);
  await t.goto("/planning");
  await tab(page, "Intake");
  await searchList(page, "requests", name);
  const r = row(page, name);
  t.check((await r.count()) > 0, `${who} sees "${name}" in Intake`);
  const btn = r.first().getByRole("button", { name: verb, exact: true });
  t.check((await btn.count()) > 0, `${who} is offered "${verb}"`);
  if (await btn.count()) { await btn.first().click(); await confirm(page, verb, reason); }
}

async function myIntakeRow(t, page, name) {
  await t.signIn(ME);
  await t.goto("/planning");
  await tab(page, "Intake");
  await searchList(page, "requests", name);
  return rowText(page, name);
}

async function openTradeSplit(t, page) {
  await t.goto("/channels");
  const trade = page.getByRole("tab", { name: "Trade split" });
  if ((await trade.count()) && (await trade.first().getAttribute("aria-selected")) !== "true") await tab(page, "Trade split");
  return trade;
}

await person("STK-G04", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard shows the four trade tiles in EUR", async () => {
    await t.goto("/dashboard");
    const tiles = page.getByTestId("driver-tiles");
    t.check((await tiles.count()) > 0, "driver tiles shown");
    // homes.ts TRADE: tradeSpendVsBudget, promotionsNext30, listingStatus, retailerFeedHealth.
    for (const key of ["tradeSpendVsBudget", "promotionsNext30", "listingStatus", "retailerFeedHealth"]) {
      t.check((await page.locator(`[data-driver="${key}"]`).count()) > 0, `tile ${key} present`);
    }
    const txt = await tiles.first().innerText().catch(() => "");
    t.check(/Trade spend vs trade budget/.test(txt), 'tile "Trade spend vs trade budget"');
    t.check(/Retailer promotions, next 30 days/.test(txt), 'tile "Retailer promotions, next 30 days"');
    t.check(/Listing status by account/.test(txt), 'tile "Listing status by account"');
    t.check(/Retailer feeds failing/.test(txt), 'tile "Retailer feeds failing"');
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in tiles");
    t.check(!DOLLAR.test(txt), "no USD in tiles");
    const spend = await page.locator('[data-driver="tradeSpendVsBudget"]').innerText().catch(() => "");
    t.check(/%/.test(spend) && /€/.test(spend), `trade spend tile reads a % and EUR amounts (got "${spend.replace(/\s+/g, " ")}")`);
    const empty = await page.locator('[data-driver]').filter({ hasText: "—" }).count();
    t.check(empty === 0, `every trade tile has a reading (${empty} show "—")`);
  });

  await t.step("a2 Dashboard is the trade home for Silk Hair in India", async () => {
    const txt = await mainText(t);
    t.check(/Waiting on me/.test(txt), '"Waiting on me" card shown');
    t.check(/follows the Trade Marketing Specialist/.test(txt), "home says it follows the Trade Marketing Specialist's (homes.ts basedOn)");
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    t.check(!NOT_MINE.test(tiles), "tiles name no brand I do not hold");
    t.check(!/Campaign reach|Engagement|Preorders/i.test(tiles), "tiles are trade drivers, not campaign reach or engagement");
  });

  await t.step("a3 Each trade tile opens the page behind it", async () => {
    // RoleHome renders a tile as a link only when canReachPath(role, href). Three of the four point at /accounts and /connectors.
    for (const [key, href] of [["tradeSpendVsBudget", "/accounts"], ["promotionsNext30", "/calendar"], ["listingStatus", "/accounts"], ["retailerFeedHealth", "/connectors"]]) {
      const link = page.locator(`[data-driver="${key}"] a`);
      t.check((await link.count()) > 0, `tile ${key} links to ${href}`);
    }
    const promo = page.locator('[data-driver="promotionsNext30"] a');
    if (await promo.count()) {
      await promo.first().click();
      await wait(page, 600);
      t.check(/\/calendar/.test(page.url()), "promotions tile opens the calendar");
      t.check(!(await isRestricted(page)), "calendar opens");
    }
  });

  await t.step("a4 My own measure, new listings secured, is on the scorecard", async () => {
    await t.goto("/scorecard");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "scorecard opens");
    t.check(/New listings secured/i.test(txt), "KPI-007 New listings secured (owner STK-G04) shown");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  /* ================= b. Trade workflows ================= */

  await t.step("b1 Channels opens on the trade plan by retailer", async () => {
    const trade = await openTradeSplit(t, page);
    t.check((await trade.count()) > 0, '"Trade split" tab offered');
    t.check((await trade.first().getAttribute("aria-selected")) === "true", "page opens on Trade split (TRADE_HOME_ROLES)");
    const line = await page.getByTestId("trade-plan-line").innerText().catch(() => "");
    t.check(/trade plan/i.test(line) && /Nov 2026 to Jan 2027/.test(line), `plan line names a plan and the quarter ("${line.slice(0, 160)}")`);
    // Seed: TPL-GB and TPL-US have ownerRole "Trade Marketer"; this person is India-only, so neither is in reach.
    const picker = page.locator("#trade-plan");
    let offered = [];
    if (await picker.count()) offered = (await choose(page, picker, null, false)).texts;
    t.check(offered.some((x) => /UK grocery and discount/.test(x)) || /UK grocery/.test(line), "my UK grocery and discount trade plan (owner Trade Marketer) can be opened");
    t.check(offered.some((x) => /US club/.test(x)) || /US club/.test(line), "my US club trade plan (owner Trade Marketer) can be opened");
    t.check(/Owner: Trade Marketing Manager/.test(line) || offered.length > 1, "a plan I own is shown with me as owner");
  });

  await t.step("b2 Trade spend by retailer shows Silk Hair lines with EUR amounts", async () => {
    await openTradeSplit(t, page);
    const txt = await mainText(t);
    t.check(/Bazaar Square/.test(txt), "Bazaar Square listed as a retailer");
    t.check(/TRL-003/.test(txt) && /Silk Hair Repair Ritual range, two SKUs/.test(txt), "TRL-003 listing fee, Silk Hair Repair Ritual range");
    t.check(/TRL-006/.test(txt) && /Shampoo and conditioner bundle offer/.test(txt), "TRL-006 bundle offer at Bazaar Square Online");
    t.check(!NOT_MINE.test(txt), "no other brand's trade lines");
    const line = await page.getByTestId("trade-plan-line").innerText().catch(() => "");
    t.check(EURO.test(line), `plan total in EUR, not masked ("${line.slice(-80)}")`);
    t.check(EURO.test(await rowText(page, "TRL-003")), "TRL-003 amount shown in EUR (EUR 28k), not masked");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "no USD, NaN or undefined");
  });

  await t.step("b3 Raise a Silk Hair multi-buy at Bazaar Square for EUR 30k", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await raiseTrade(page, { retailer: /Bazaar Square$|^Bazaar Square/, mechanic: /Multi-buy/, spend: MULTI_SPEND, start: "2026-11-20", end: "2026-12-10" });
    t.check(r.brand.texts.length === 1 && /Silk Hair/.test(r.brand.texts[0] ?? ""), `only Silk Hair offered as brand (offered: ${r.brand.texts.join(", ")})`);
    t.check(r.retailer.matched, `Bazaar Square offered (offered: ${r.retailer.texts.join(", ")})`);
    t.check(!r.retailer.texts.some((x) => /Daily Fresh|ValuePoint|Costwise/.test(x)), "no UK or US retailer offered to an India person");
    t.check(["Multi-buy", "Price-off", "Gift with purchase", "In-store sampling", "Display"].every((m) => r.mechanic.texts.includes(m)), "the five mechanics offered");
    t.check(r.goal.texts.length > 0, "a Silk Hair goal offered");
    t.check(/fixed to your region/.test(r.region) && /India/.test(r.region), "region fixed to India");
    t.check(r.ok, `trade request submits ${r.errs}`);
    t.check(/Submitted REQ-/.test(r.toast), `toast "Submitted REQ-..." (${r.toast})`);
    await searchList(page, "requests", MULTI);
    const rt = await rowText(page, MULTI);
    t.check(/Submitted/.test(rt), "status Submitted");
    t.check(/Promotion/.test(rt), "output type Promotion");
    const shown = euros(rt);
    t.check(Math.abs(shown - MULTI_SPEND) < 1, `EUR 30,000 typed reads back as EUR 30,000 (reads ${shown})`);
  });

  await t.step("b4 Raise a Silk Hair price-off for EUR 18k", async () => {
    const r = await raiseTrade(page, { retailer: /Bazaar Square/, mechanic: /Price-off/, spend: PRICE_SPEND, start: "2027-01-05", end: "2027-01-25" });
    t.check(r.ok, `price-off submits ${r.errs}`);
    await searchList(page, "requests", PRICE);
    const rt = await rowText(page, PRICE);
    t.check(/Submitted/.test(rt), "price-off status Submitted");
    t.check(EURO.test(rt) && !DOLLAR.test(rt), "budget in EUR");
  });

  await t.step("b5 The trade form refuses an empty or back-to-front request", async () => {
    await page.getByRole("button", { name: /New trade request/ }).first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Submit trade request" }).click();
    await wait(page);
    const alert = await d.getByRole("alert").innerText().catch(() => "");
    t.check(alert.length > 0, "errors listed when nothing is filled");
    await d.locator("#trade-start").fill("2026-12-20");
    await d.locator("#trade-end").fill("2026-12-01");
    await d.getByRole("button", { name: "Submit trade request" }).click();
    await wait(page);
    const alert2 = await d.getByRole("alert").innerText().catch(() => "");
    t.check(/end|after|before/i.test(alert2), `end-before-start refused ("${alert2.slice(0, 120)}")`);
    t.check(/[Ss]pend/.test(alert2), "missing trade spend named");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("b6 CMO approves the multi-buy; I see it approved", async () => {
    await decideRequest(t, page, CMO, MULTI, "Approve");
    const rt = await myIntakeRow(t, page, MULTI);
    t.check(/Approved/.test(rt), "my multi-buy shows Approved");
  });

  await t.step("b7 CMO asks for changes on the price-off", async () => {
    await decideRequest(t, page, CMO, PRICE, "Request changes", "Bazaar Square runs its own January sale; move the price-off to 1 to 21 February and cut it to EUR 12k.");
    const rt = await myIntakeRow(t, page, PRICE);
    t.check(/Changes requested|Draft/.test(rt), "price-off comes back to me");
  });

  await t.step("b8 I resubmit at EUR 12k and the CMO rejects it", async () => {
    await row(page, PRICE).first().getByRole("button").first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/Changes requested by/.test(await d.innerText()), "dialog shows the CMO's change note");
    const budget = d.locator("#req-budget");
    if (await budget.count()) await budget.fill("12000");
    await d.getByRole("button", { name: /Submit request|Resubmit/ }).first().click();
    await wait(page, 600);
    const open = await d.isVisible().catch(() => false);
    t.check(!open, "resubmits");
    if (open) await d.getByRole("button", { name: /Cancel|Close/ }).first().click().catch(() => {});
    await decideRequest(t, page, CMO, PRICE, "Reject", "Two Silk Hair price events in one quarter at Bazaar Square erode the base price; keep the multi-buy only.");
    const rt = await myIntakeRow(t, page, PRICE);
    t.check(/Declined|Rejected/.test(rt), "I see the price-off declined");
  });

  await t.step("b9 The multi-buy's trade spend line: who approves it, from my side", async () => {
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", MULTI.slice(0, 25));
    const rt = await rowText(page, MULTI.slice(0, 25));
    t.check(rt.length > 0, "my approved multi-buy has a budget line I can see");
    t.check((await row(page, MULTI.slice(0, 25)).getByRole("button", { name: "Approve line" }).count()) === 0, "I am not offered Approve line on it");
    // Already reported by G09: the step should name trade marketing (orgRoles: "Approves trade spend lines"), not finance.
    t.check(!/Finance/i.test(rt) || /Trade/i.test(rt), `line waits on trade, not finance ("${rt.replace(/\s+/g, " ").slice(0, 160)}")`);
    await t.signIn(TMS);
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", MULTI.slice(0, 25));
    t.check((await row(page, MULTI.slice(0, 25)).getByRole("button", { name: "Approve line" }).count()) > 0, "Trade Marketing Specialist is offered Approve line on my trade spend");
    await t.signIn(ME);
  });

  await t.step("b10 Record the multi-buy on the Bazaar Square account plan", async () => {
    await t.goto("/accounts");
    t.check(!(await isRestricted(page)), "Accounts opens for trade (ACC-001: trade accounts are worked by the trade roles)");
    const txt = await mainText(t);
    t.check(/Bazaar Square/.test(txt), "Bazaar Square account listed");
    const acc = page.getByText(/Bazaar Square/).first();
    if (await acc.count()) {
      await acc.click();
      await wait(page, 600);
      const plan = page.getByRole("tab", { name: /Account plan/ });
      t.check((await plan.count()) > 0, "account has an Account plan tab");
      if (await plan.count()) await tab(page, /Account plan/);
      t.check(/promotion|listing|trade/i.test(await mainText(t)), "account plan shows promotions, listings or trade terms");
    }
  });

  await t.step("b11 In-store execution: the Silk Hair sampling days at Bazaar Square", async () => {
    await t.goto("/events");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Events opens");
    t.check(/Silk Hair sampling days/.test(txt), "EVT-005 Silk Hair sampling days listed");
    const ev = page.getByText("Silk Hair sampling days").first();
    if (await ev.count()) {
      await ev.click();
      await wait(page, 600);
      const d = await mainText(t);
      t.check(/Bazaar Square stores, Mumbai and Pune/.test(d), "stores named: Bazaar Square, Mumbai and Pune");
      t.check(/Silk Hair Repair Ritual/.test(d) || /CMP-006/.test(d), "linked to CMP-006 Silk Hair Repair Ritual");
      t.check(!BAD_VALUE.test(d), "no NaN/undefined");
    }
    await t.goto("/execution");
    t.check(!(await isRestricted(page)), "Execution opens (view)");
    t.check(!NOT_MINE.test(await mainText(t)), "execution shows no other brand's work");
  });

  await t.step("b12 The approved multi-buy is on the promotion calendar", async () => {
    await t.goto("/calendar");
    const txt = await mainText(t);
    t.check(MINE.test(txt), "Silk Hair work on the calendar");
    t.check(/Multi-buy|sampling/i.test(txt), "the multi-buy or the sampling days on the calendar");
    t.check(!NOT_MINE.test(txt), "no other brand's promotions");
  });

  await t.step("b13 Write the post-event ROI review of a trade promotion", async () => {
    await t.goto("/learning");
    t.check(!(await isRestricted(page)), "Learning opens");
    const rev = page.getByRole("tab", { name: /reviews/i });
    if (await rev.count()) await tab(page, /reviews/i);
    // canWriteReview: CMO, Campaign Manager, Brand Manager, Performance Marketing Analyst. Trade owns promotion ROI.
    t.check((await page.getByRole("button", { name: /New review/ }).count()) > 0, '"New review" offered to the trade marketing manager for promotion ROI');
    t.check(!BAD_VALUE.test(await mainText(t)), "no NaN/undefined");
  });

  await t.step("b14 Sell-out evidence for the ROI: Bazaar Square feed on Commerce", async () => {
    await t.goto("/commerce");
    t.check(!(await isRestricted(page)), "Commerce opens");
    const txt = await mainText(t);
    t.check(/Connector status|Reconciliation|Product feeds/.test(txt), "commerce tabs shown");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!DOLLAR.test(txt), "no USD");
    const rec = page.getByRole("tab", { name: /Reconciliation/ });
    if (await rec.count()) { await rec.first().click(); await wait(page); }
    t.check(/Bazaar Square|sell-out|units/i.test(await mainText(t)), "Bazaar Square or sell-out rows shown");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: what waits on me", async () => {
    await t.goto("/dashboard");
    const card = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(card.length > 0, "Waiting on me card readable");
    t.check(/Nothing waits on you|Silk Hair|REQ-/.test(card), "card either lists my items or says nothing waits");
    t.check(!BAD_VALUE.test(card), "no NaN/undefined");
  });

  await t.step("c2 Search my trade lines for Bazaar Square and export them", async () => {
    await openTradeSplit(t, page);
    await searchList(page, "channels-trade-lines", "Bazaar Square");
    t.check((await row(page, "Bazaar Square").count()) > 0, "search finds Bazaar Square lines");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered");
    if (await exp.count()) {
      const dl = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), exp.last().click()]).then((x) => x[0]);
      t.check(!!dl, "export downloads a file");
    }
  });

  await t.step("c3 Find the live Silk Hair campaign the promotion supports", async () => {
    await t.goto("/campaigns");
    const txt = await mainText(t);
    t.check(/Silk Hair Repair Ritual — India/.test(txt), "CMP-006 Silk Hair Repair Ritual — India listed");
    t.check(!/Gift with Purchase — US|Winter Repair — US|Salon Partners — Brazil/.test(txt), "other markets' Silk Hair campaigns not listed for an India person");
    t.check(!NOT_MINE.test(txt), "no other brand's campaigns");
  });

  await t.step("c4 Ask MarCom about Silk Hair trade spend at Bazaar Square", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("What trade spend do we have on Silk Hair at Bazaar Square this quarter, and is the listing fee agreed?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/Silk Hair|Bazaar Square|listing/i.test(ans), "answer is about Silk Hair at Bazaar Square");
    t.check(!NOT_MINE.test(ans), "answer names no brand I do not hold");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c5 Check approved in-store material for Silk Hair", async () => {
    await t.goto("/assets");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Asset library opens");
    t.check(/silk-hair/i.test(txt), "Silk Hair assets listed");
    t.check(!/sparkle-dish|brightwash|glow-pure|hearth-tea/i.test(txt), "no other brand's assets");
  });

  await t.step("c6 Read Silk Hair performance in India", async () => {
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Performance opens");
    t.check(MINE.test(txt) || /India/.test(txt), "Silk Hair or India figures shown");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!DOLLAR.test(txt), "money in EUR");
    t.check(!NOT_MINE.test(txt), "no other brand's figures");
  });

  await t.step("c7 Check whether a retailer feed failed overnight", async () => {
    await t.goto("/commerce");
    const tabTxt = await page.getByRole("tablist").first().innerText().catch(() => "");
    t.check(/Connector status/.test(tabTxt), "Connector status tab shown");
    const txt = await mainText(t);
    t.check(/Connected|Failed|Last/i.test(txt), "feed status readable");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Cannot decide my own trade request", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", MULTI);
    const r = row(page, MULTI).first();
    t.check((await r.getByRole("button", { name: /^(Approve|Reject|Request changes)$/ }).count()) === 0, "no Approve, Reject or Request changes on my own request");
  });

  await t.step("d2 Cannot approve plan budget lines or lock the plan", async () => {
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line anywhere");
    await tab(page, "Annual plan");
    t.check((await page.getByRole("button", { name: /Lock plan|Approve plan/ }).count()) === 0, "no Lock plan or Approve plan");
  });

  await t.step("d3 Cannot open another brand's campaign", async () => {
    await t.goto("/campaigns/CMP-001");
    const txt = await mainText(t);
    t.check(/outside your brands/i.test(txt) || (await isRestricted(page)), "CMP-001 Sparkle Dish says it is outside my brands");
    t.check((await page.getByRole("button", { name: /^Edit$|Change status/ }).count()) === 0, "no Edit or Change status");
  });

  await t.step("d4 Cannot approve anything in the approvals inbox", async () => {
    await t.goto("/approvals");
    t.check(!(await isRestricted(page)), "approvals inbox opens (view)");
    t.check((await page.getByRole("button", { name: /^Approve$/ }).count()) === 0, "no Approve button");
  });

  await t.step("d5 Cannot edit channel lines", async () => {
    await t.goto("/channels");
    const lines = page.getByRole("tab", { name: /Channel lines|lines/i });
    if (await lines.count()) await lines.first().click();
    await wait(page);
    t.check((await page.getByRole("button", { name: /Save line|Remove line|Add line/ }).count()) === 0, "no Save, Remove or Add line");
  });

  await t.step("d6 Money and admin pages are refused", async () => {
    for (const route of ["/finance", "/budget", "/access", "/admin", "/approvalgov"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} refused`);
    }
  });

  await t.step("d7 Pages a trade marketing manager needs are open", async () => {
    for (const route of ["/planning", "/channels", "/commerce", "/calendar", "/assets", "/events", "/execution", "/performance", "/learning", "/accounts", "/connectors"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
