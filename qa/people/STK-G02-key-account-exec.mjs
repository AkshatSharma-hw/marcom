// Person journey: STK-G02 "Key Account Executive, Retailer Accounts" (app role Account Executive, an overlay person
// outside the organizational structure; brand Sparkle Dish BRD-001).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-G02-key-account-exec.mjs
// Plan: /mnt/project-files/marcomm/people/STK-G02/plan.md. Order: a. dashboard, b. key-account workflows (own book,
// joint business plan and milestones, customer contacts, customer meeting, retailer promotions and trade terms,
// sell-in, plays incl. a paid play routed to the Home Care Brand Manager and Claims Counsel, sell-out access request
// decided by the Platform Admin), c. a day in the life, d. permission probes.
// Book (src/data/enterprise/access.ts overlayAccountOwners): the retailers are dealt round-robin, so this person owns
// Daily Fresh Grocers (ACC-002, tier 1, plan PLN-002) and Daily Fresh Express (ACC-005, tier 2, no plan). Bazaar Square
// (ACC-001) is the Sales Executive's, so here it is a must-not probe, not a working account.
// Scenario book: S9 "Retailer joint business planning" (Key Account Executive steps 1-10, 29-37, 48, 67-69).
// Style follows qa/people/STK-G04-trade-marketing.mjs; trade requests, trade split, commerce feeds are G04's, not here.
import { person } from "./_lib.mjs";

const ME = "Key Account Executive, Retailer Accounts";
const BM_HOME = "Brand Manager, Home Care";
const COUNSEL = "Claims Counsel, Enterprise Legal";
const ADMIN = "Marketing Technology Admin, Meridian";

const DFG = "ACC-002"; // Daily Fresh Grocers, mine, tier 1
const DFE = "ACC-005"; // Daily Fresh Express, mine, tier 2
const BAZAAR = "ACC-001"; // Bazaar Square, the Sales Executive's

const NOT_MINE = /Silk Hair|Glow Pure|Hearth Tea|Bazaar Square|ValuePoint|Shree Ganesh/;
const NOT_MY_BRAND = /Silk Hair|Glow Pure|Hearth Tea/;
const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;

const JBP_OBJECTIVE =
  "2027 JBP with Daily Fresh Grocers: Sparkle Dish sell-in EUR 12.4m, refill pouch listed in 420 stores, Christmas price-off run within 10% of plan";
const NEW_MILESTONE = { title: "Q1 2027 account review", due: "2027-03-31" };
const CONTACT = { name: "Hannah Clarke", title: "Category Buyer, Household", email: "hannah.clarke@dailyfresh.example" };

/* ---------------- small helpers (same shapes as STK-G04) ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const tile = (page, key) => page.locator(`[data-driver="${key}"]`).innerText().catch(() => "");
async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await wait(page);
}
async function pick(page, label, want) {
  await page.getByRole("combobox", { name: label }).last().click();
  const lb = page.getByRole("listbox").last();
  await lb.waitFor({ timeout: 4000 });
  const opts = lb.getByRole("option");
  const texts = (await opts.allInnerTexts()).map((s) => s.trim());
  const idx = texts.findIndex((x) => want.test(x));
  if (idx >= 0) await opts.nth(idx).click();
  else await page.keyboard.press("Escape");
  await wait(page, 200);
  return { texts, picked: idx >= 0 ? texts[idx] : null };
}
/** DecisionConfirm: optional reason box, then the verb button. */
async function confirm(page, verb, reason) {
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  const box = d.locator("#decision-confirm-reason");
  if (reason && (await box.count())) await box.fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).click();
  await d.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  await wait(page);
}
async function openAccount(t, id, tabName) {
  await t.goto(`/accounts/${id}`);
  if (tabName) await tab(t.page, tabName);
}

await person("STK-G02", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard shows the five key-account tiles", async () => {
    await t.goto("/dashboard");
    const tiles = page.getByTestId("driver-tiles");
    t.check((await tiles.count()) > 0, "driver tiles shown");
    // homes.ts KEY_ACCOUNT: overdueMilestones, listingsAgreed, promoCompliance, openTradeTerms, nextCustomerReview.
    for (const key of ["overdueMilestones", "listingsAgreed", "promoCompliance", "openTradeTerms", "nextCustomerReview"]) {
      t.check((await page.locator(`[data-driver="${key}"]`).count()) > 0, `tile ${key} present`);
    }
    const txt = await tiles.first().innerText().catch(() => "");
    for (const label of ["Overdue account-plan milestones", "Listings agreed vs planned", "Promotions agreed vs planned", "Open trade terms", "Next customer review"]) {
      t.check(txt.includes(label), `tile "${label}"`);
    }
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in tiles");
    t.check(!DOLLAR.test(txt), "no USD in tiles");
  });

  await t.step("a2 Tile values match my two Daily Fresh accounts", async () => {
    // Seed (cpg/tradeAccounts.ts, PLN-002): milestone "Promotion calendar agreed" due Oct 22 is overdue on Oct 31;
    // SKUs 2 of 4 listed, 1 proposed; both accounts on Active terms; plan last reviewed Oct 25 -> next Nov 24.
    const overdue = await tile(page, "overdueMilestones");
    t.check(/\b1\b/.test(overdue) && /1 plan/.test(overdue), `overdue milestones reads 1 across 1 plan (got "${overdue.replace(/\s+/g, " ")}")`);
    const listings = await tile(page, "listingsAgreed");
    t.check(/2 of 4/.test(listings) && /1 proposed/.test(listings), `listings reads 2 of 4, 1 proposed (got "${listings.replace(/\s+/g, " ")}")`);
    const terms = await tile(page, "openTradeTerms");
    t.check(/\b0\b/.test(terms) && /2 accounts/.test(terms), `open trade terms reads 0 of 2 accounts (got "${terms.replace(/\s+/g, " ")}")`);
    const review = await tile(page, "nextCustomerReview");
    t.check(/Nov 24/.test(review), `next customer review Nov 24 (got "${review.replace(/\s+/g, " ")}")`);
    const promo = await tile(page, "promoCompliance");
    // The Christmas price-off at Daily Fresh Grocers is Agreed (planned EUR 80k), so "agreed vs planned" has a reading.
    t.check(!/—/.test(promo), `"Promotions agreed vs planned" has a reading for my agreed Christmas price-off (got "${promo.replace(/\s+/g, " ")}")`);
  });

  await t.step("a3 Dashboard is a key-account home, not a generic or trade one", async () => {
    const txt = await mainText(t);
    t.check(/Waiting on me/.test(txt), '"Waiting on me" card shown');
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    t.check(!/Trade spend vs trade budget|Retailer feeds failing|Campaign reach|Engagement/i.test(tiles), "no trade-marketer or campaign tiles");
    t.check(!NOT_MY_BRAND.test(tiles), "tiles name no brand I do not hold");
    t.check(/My accounts/.test(txt), 'quick link "My accounts"');
    // Scenario book S9 KPI line: sell-in and sell-out to date against JBP target.
    t.check(/sell-out|sell-in/i.test(tiles), "a sell-in or sell-out against JBP target tile (scenario book S9 KPIs)");
    const lead = page.getByRole("link", { name: /Lead handling/ });
    if (await lead.count()) {
      await lead.first().click();
      await wait(page, 600);
      const auto = await mainText(t);
      t.check(/lead|routing/i.test(auto), '"Lead handling" opens a page about leads routed to me (CPG shows consumer lifecycle)');
    }
  });

  await t.step("a4 Each key-account tile opens my accounts", async () => {
    await t.goto("/dashboard");
    const link = page.locator('[data-driver="overdueMilestones"] a');
    t.check((await link.count()) > 0, "overdue milestones tile is a link");
    if (await link.count()) {
      await link.first().click();
      await wait(page, 600);
      t.check(/\/accounts/.test(page.url()) && !(await isRestricted(page)), "tile opens /accounts");
    }
  });

  /* ================= b. Key-account workflows ================= */

  await t.step("b1 My accounts lists only the two Daily Fresh accounts", async () => {
    await t.goto("/accounts");
    t.check(!(await isRestricted(page)), "/accounts opens");
    const txt = await mainText(t);
    t.check(/Daily Fresh Grocers/.test(txt) && /Daily Fresh Express/.test(txt), "Daily Fresh Grocers and Daily Fresh Express listed");
    t.check(!/Bazaar Square|ValuePoint Discount|Shree Ganesh/.test(txt), "no account I do not own (Bazaar Square is the Sales Executive's)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("b2 Daily Fresh Grocers record: tier 1, Modern trade, I am owner", async () => {
    await page.getByLabel("Open the record of Daily Fresh Grocers").first().click().catch(async () => openAccount(t, DFG));
    await wait(page, 600);
    const txt = await mainText(t);
    t.check(/Daily Fresh Grocers/.test(txt) && /Modern trade/.test(txt) && /Tier 1/.test(txt), "header: Modern trade, Tier 1");
    t.check(/Key Account Executive, Retailer Accounts/.test(txt), "owner is me");
    t.check(/You own this account, its plan and its plays/.test(txt), "owner line shown");
    t.check(!/Read only\. Account plans are edited/.test(txt), "not read only for the owner (S9 WC4)");
    for (const name of ["Customer contacts", "Joint business plan", "Listings", "Promotions", "Trade terms", "Orders"]) {
      t.check((await page.getByRole("tab", { name }).count()) > 0, `tab "${name}"`);
    }
    t.check((await page.getByRole("tab", { name: /Pipeline|Buying committee/ }).count()) === 0, "no B2B Pipeline or Buying committee tab");
  });

  await t.step("b3 Joint business plan shows the objective and the overdue milestone", async () => {
    await openAccount(t, DFG, "Joint business plan");
    const txt = await mainText(t);
    t.check(/festive season/i.test(txt), "PLN-002 objective shown");
    t.check(/1 overdue/.test(txt), "milestones badge reads 1 overdue");
    t.check(/Promotion calendar agreed/.test(txt) && /Joint business plan signed/.test(txt), "milestones listed");
    t.check(/1 of 4 completed/.test(txt), "1 of 4 completed");
    t.check((await page.getByRole("button", { name: "Edit plan" }).count()) > 0, "Edit plan offered to the owner");
    t.check((await page.getByRole("button", { name: "Mark reviewed" }).count()) > 0, "Mark reviewed offered");
  });

  await t.step("b4 Edit the JBP: 2027 objective and a Q1 review milestone", async () => {
    await page.getByRole("button", { name: "Edit plan" }).click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/Joint business plan/.test(await d.innerText()), "dialog titled Joint business plan");
    await d.locator("#plan-objective").fill(JBP_OBJECTIVE);
    await d.getByRole("button", { name: "Add milestone" }).click();
    const n = await d.getByLabel(/Milestone \d+ title/).count();
    await d.getByLabel(`Milestone ${n} title`).fill(NEW_MILESTONE.title);
    await d.getByLabel(`Milestone ${n} due date`).fill(NEW_MILESTONE.due);
    await d.getByRole("button", { name: "Save plan" }).click();
    await wait(page, 700);
    t.check(!(await d.isVisible().catch(() => false)), "dialog closes on save");
    t.check(/Joint business plan saved/.test(await toasts(page)), 'toast "Joint business plan saved"');
    const txt = await mainText(t);
    t.check(txt.includes("Sparkle Dish sell-in EUR 12.4m"), "new objective shown");
    t.check(/Q1 2027 account review/.test(txt), "new milestone listed");
    t.check(/of 5 completed/.test(txt), "five milestones now");
  });

  await t.step("b5 The JBP form refuses an empty objective and a blank milestone", async () => {
    await page.getByRole("button", { name: "Edit plan" }).click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#plan-objective").fill("");
    await d.getByRole("button", { name: "Add milestone" }).click();
    await d.getByRole("button", { name: "Save plan" }).click();
    await wait(page, 500);
    t.check(await d.isVisible().catch(() => false), "dialog stays open");
    t.check(/required|objective|title|milestone/i.test(await d.innerText().catch(() => "")), "an error names the missing field");
    await d.getByRole("button", { name: "Cancel" }).click().catch(() => page.keyboard.press("Escape"));
    await wait(page);
    t.check((await mainText(t)).includes("Sparkle Dish sell-in EUR 12.4m"), "saved objective unchanged after cancel");
  });

  await t.step("b6 Mark the overdue milestone done and the plan reviewed; home follows", async () => {
    const m = page.locator("li").filter({ hasText: "Promotion calendar agreed" });
    await m.getByRole("button", { name: "Mark done" }).click();
    await wait(page);
    t.check(/Done/.test(await m.innerText()), "Promotion calendar agreed reads Done");
    t.check(!/1 overdue/.test(await mainText(t)), "overdue badge gone");
    await page.getByRole("button", { name: "Mark reviewed" }).click();
    await wait(page);
    t.check(/Next Nov 30/.test(await mainText(t)), "next monthly review Nov 30 (Oct 31 + 30 days)");
    await t.goto("/dashboard");
    t.check(/\b0\b/.test(await tile(page, "overdueMilestones")), "dashboard overdue milestones now 0");
    t.check(/Nov 30/.test(await tile(page, "nextCustomerReview")), "dashboard next customer review Nov 30");
  });

  await t.step("b7 A JBP naming a second brand stays visible to me (S9 WC2)", async () => {
    await openAccount(t, DFG, "Joint business plan");
    await page.getByRole("button", { name: "Edit plan" }).click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#plan-objective").fill(`${JBP_OBJECTIVE}; Brightwash Colour Care in all stores`);
    await d.getByRole("button", { name: "Save plan" }).click();
    await wait(page, 700);
    const txt = await mainText(t);
    t.check(/Q1 2027 account review/.test(txt) && !/tier one accounts/.test(txt), "plan still shown after saving an objective that names Brightwash");
    // put the one-brand objective back for the rest of the walk
    if (await page.getByRole("button", { name: "Edit plan" }).count()) {
      await page.getByRole("button", { name: "Edit plan" }).click();
      await dlg(page).locator("#plan-objective").fill(JBP_OBJECTIVE);
      await dlg(page).getByRole("button", { name: "Save plan" }).click();
      await wait(page, 500);
    }
  });

  await t.step("b8 Add the retailer's category buyer as a customer contact", async () => {
    await openAccount(t, DFG, "Customer contacts");
    const before = await mainText(t);
    t.check(before.length > 0 && !BAD_VALUE.test(before), "contacts readable");
    const add = page.getByRole("button", { name: "Add contact" });
    t.check((await add.count()) > 0, "Add contact offered to the owner (S9 step 10-11)");
    if (await add.count()) {
      await add.first().click();
      const d = dlg(page);
      await d.waitFor({ timeout: 4000 });
      await d.locator("#contact-name").fill(CONTACT.name);
      await d.locator("#contact-title").fill(CONTACT.title);
      await d.locator("#contact-email").fill(CONTACT.email);
      await d.getByRole("button", { name: "Add contact" }).click();
      await wait(page, 600);
      t.check(/added to Daily Fresh Grocers/.test(await toasts(page)), "toast says the contact was added");
      t.check((await mainText(t)).includes(CONTACT.name), "Hannah Clarke listed");
    }
  });

  await t.step("b9 Log the range review meeting with the buyer", async () => {
    await page.getByRole("button", { name: "Log a customer meeting" }).click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#meeting-date").fill("2026-10-30");
    await pick(page, "Customer contact", /Hannah Clarke/);
    await d.locator("#meeting-summary").fill("Range review: refill pouch SKU-SD-GB-REF500 presented for 2027-Q1; buyer wants a 420-store trial and the Christmas price-off confirmed.");
    await d.locator("#meeting-next").fill("Send the range review pack by Dec 4");
    await d.getByRole("button", { name: "Log meeting" }).click();
    await wait(page, 600);
    t.check(/Customer meeting logged on Daily Fresh Grocers/.test(await toasts(page)), "toast: meeting logged");
    await tab(page, "Overview");
    const txt = await mainText(t);
    t.check(/Customer meetings/.test(txt) && /Range review/.test(txt), "meeting on the Overview");
    await tab(page, "History");
    t.check(/meeting|Range review|plan/i.test(await mainText(t)), "History shows my changes");
  });

  await t.step("b10 Retailer promotions and trade terms read in EUR", async () => {
    await openAccount(t, DFG, "Promotions");
    let txt = await mainText(t);
    t.check(/Christmas price-off 10%/.test(txt) && /PR-GB-2026-015/.test(txt) && /Agreed/.test(txt), "Christmas price-off PR-GB-2026-015 Agreed");
    t.check(/€\s?80,000|€80K|€\s?80k/i.test(txt), "planned spend EUR 80,000");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR only, no NaN");
    await tab(page, "Trade terms");
    txt = await mainText(t);
    t.check(/Active, to Mar 31, 2027/.test(txt) && /CT-2026-0101/.test(txt), "terms CT-2026-0101 Active to Mar 31, 2027");
    t.check(/€\s?12,400,000|€12\.4M/i.test(txt), "annual contract value EUR 12.4m");
    t.check(/€\s?120,000/.test(txt) && /€\s?115,000/.test(txt), "trade spend planned 120k, agreed 115k");
    t.check(!DOLLAR.test(txt), "EUR only");
  });

  await t.step("b11 Listings and sell-in orders; the convenience banner orders via its parent", async () => {
    await openAccount(t, DFG, "Listings");
    let txt = await mainText(t);
    t.check(/1 of 2 SKUs listed/.test(txt) && /numeric distribution 96%/.test(txt), "1 of 2 SKUs listed, 96% distribution");
    t.check(/SKU-SD-GB-REF500/.test(txt) && /Proposed/.test(txt), "refill pouch proposed");
    await tab(page, "Orders");
    txt = await mainText(t);
    t.check(/Sell-in orders/.test(txt) && /3 months/.test(txt), "three months of sell-in");
    t.check(/€\s?1,603,000|€1\.6M/i.test(txt), "sell-in total about EUR 1.6m (538.6k + 492.5k + 571.9k)");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "sell-in in EUR, no NaN");
    await openAccount(t, DFE, "Joint business plan");
    t.check(/Joint business plans are for tier one accounts/.test(await mainText(t)), "tier 2 Daily Fresh Express has no JBP");
    await tab(page, "Orders");
    t.check(/orders through its parent account/.test(await mainText(t)), "Express orders through its parent");
  });

  await t.step("b12 Start a free play: range review pack email", async () => {
    await openAccount(t, DFG, "Plays");
    await page.getByRole("button", { name: "Assign play" }).first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    const p = await pick(page, "Play library", /Range review pack/);
    t.check(!!p.picked, `play library offers the range review pack (got ${p.texts.join("; ").slice(0, 160)})`);
    t.check((await d.locator("#play-budget").count()) === 0, "an email play asks no budget");
    await d.getByRole("button", { name: "Assign play" }).click();
    await wait(page, 700);
    t.check(/Range review pack assigned/.test(await toasts(page)), "toast: assigned");
    t.check(/Range review pack/.test(await mainText(t)), "play card shown");
  });

  await t.step("b13 Start a paid play: shopper ads for EUR 25k, routed to brand and legal", async () => {
    await page.getByRole("button", { name: "Assign play" }).first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await pick(page, "Play library", /Shopper ads around the stores/);
    t.check(/Brand Manager, Home Care/.test(await d.innerText()), "dialog says the creative goes to the Home Care Brand Manager");
    await d.getByRole("button", { name: "Assign play" }).click();
    await wait(page, 400);
    t.check(/budget/i.test(await d.innerText().catch(() => "")), "a paid play without a budget is refused (ACC-002)");
    await d.locator("#play-budget").fill("25000");
    await d.getByRole("button", { name: "Assign play" }).click();
    await confirm(page, "Start", "Christmas price-off support, Daily Fresh Grocers online and in-store");
    const ts = await toasts(page);
    t.check(/Shopper ads around the stores assigned/.test(ts) && /Brand Manager, Home Care/.test(ts) && /Claims Counsel/.test(ts), "toast names the Brand Manager then Claims Counsel");
    const txt = await mainText(t);
    t.check(/Shopper ads around the stores/.test(txt), "paid play listed");
    t.check(/€\s?25,000/.test(txt) || !DOLLAR.test(txt), "budget shown in EUR");
  });

  await t.step("b14 Brand Manager approves the creative, Claims Counsel clears it; I see both done", async () => {
    await t.signIn(BM_HOME);
    await openAccount(t, DFG, "Plays");
    t.check(!(await isRestricted(page)), "the routed Brand Manager can open the account (AccountRoute)");
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    t.check((await approve.count()) > 0, "Brand Manager offered Approve on the creative task");
    t.check((await page.getByRole("button", { name: /Request changes|Reject|Send back/ }).count()) > 0, "Brand Manager can also send the creative back or reject it");
    if (await approve.count()) { await approve.first().click(); await confirm(page, "Approve", "Creative on brand; price-off claim matches PR-GB-2026-015"); }
    t.check(/Claims Counsel/.test(await toasts(page)), "toast: Claims Counsel clears next");
    await t.signIn(COUNSEL);
    await openAccount(t, DFG, "Plays");
    const clear = page.getByRole("button", { name: "Clear", exact: true });
    t.check((await clear.count()) > 0, "Claims Counsel offered Clear");
    if (await clear.count()) { await clear.first().click(); await confirm(page, "Clear", "Price-off claim substantiated"); }
    await t.signIn(ME);
    await openAccount(t, DFG, "Plays");
    const txt = await mainText(t);
    t.check(/Shopper ads around the stores/.test(txt), "play still listed for me");
    t.check((await page.getByRole("button", { name: /^(Approve|Clear)$/ }).count()) === 0, "nothing left for me to approve on my own play");
    t.check(/Done/.test(txt), "approval tasks read Done");
  });

  await t.step("b15 Sell-out: request Company data, the Platform Admin approves, I read sell-out", async () => {
    await t.goto("/company-data");
    t.check(await isRestricted(page), "Company data is restricted at first (S9 WC1)");
    const req = page.getByRole("button", { name: "Request access" });
    t.check((await req.count()) > 0, "Request access offered on the restricted screen");
    if (await req.count()) {
      await req.first().click();
      await confirm(page, "Request access", "I own Daily Fresh Grocers and need its sell-out and distribution to set the 2027 JBP baseline (S9 step 2).");
      t.check((await page.getByTestId("page-request-open").count()) > 0, "screen names my open request");
    }
    await t.signIn(ADMIN);
    await t.goto("/approvals");
    const box = page.getByTestId("page-requests-waiting");
    t.check(/Key Account Executive/.test(await box.innerText().catch(() => "")), "Platform Admin sees my page request");
    const ok = box.getByRole("button", { name: /^Approve / });
    if (await ok.count()) { await ok.first().click(); await wait(page, 600); }
    await t.signIn(ME);
    await t.goto("/company-data");
    t.check(!(await isRestricted(page)), "Company data opens after approval");
    const txt = await mainText(t);
    t.check(/sell-?out/i.test(txt), "sell-out data visible");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR, no NaN");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: what waits on me", async () => {
    await t.goto("/dashboard");
    const card = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(card.length > 0, "Waiting on me card readable");
    t.check(/Nothing waits on you|Daily Fresh|milestone|play|review/i.test(card), "lists my account work or says nothing waits");
    t.check(!NOT_MINE.test(card) && !BAD_VALUE.test(card), "no one else's accounts, no NaN");
  });

  await t.step("c2 Find my retailer by search and check the list filters", async () => {
    await t.goto("/accounts");
    await page.getByLabel("Search accounts").fill("Express");
    await wait(page);
    let txt = await mainText(t);
    t.check(/Daily Fresh Express/.test(txt), "search finds Daily Fresh Express");
    t.check((await page.getByLabel("Open the record of Daily Fresh Grocers").count()) === 0, "search narrows the list (Grocers hidden)");
    await page.getByLabel("Search accounts").fill("Bazaar");
    await wait(page);
    txt = await mainText(t);
    t.check(!/Bazaar Square/.test(txt), "search does not surface the Sales Executive's Bazaar Square");
    await page.getByLabel("Search accounts").fill("");
  });

  await t.step("c3 Prepare for the Birmingham trade show where I meet Daily Fresh", async () => {
    await t.goto("/events");
    t.check(!(await isRestricted(page)), "/events opens");
    const txt = await mainText(t);
    t.check(/Retail trade show/.test(txt), "EVT-003 Retail trade show listed (events with account links)");
    t.check(!/Festive in-store activation/.test(txt), "events with no account link are not in my list");
    const ev = page.getByText("Retail trade show").first();
    if (await ev.count()) { await ev.click(); await wait(page, 600); }
    t.check(/Daily Fresh Grocers/.test(await mainText(t)), "event names Daily Fresh Grocers");
  });

  await t.step("c4 Find approved Sparkle Dish material to share with the buyer", async () => {
    await t.goto("/content");
    t.check(!(await isRestricted(page)), "Content studio opens");
    const txt = await mainText(t);
    t.check(/Sparkle Dish/.test(txt), "Sparkle Dish content listed");
    t.check(!NOT_MY_BRAND.test(txt), "no other brand's content");
    t.check((await page.getByRole("button", { name: /^(New content|Create|Approve)$/ }).count()) === 0, "read and share only: no create or approve");
  });

  await t.step("c5 Check December on the calendar against the Christmas price-off", async () => {
    await t.goto("/calendar");
    t.check(!(await isRestricted(page)), "/calendar opens");
    const txt = await mainText(t);
    t.check(/Dec|December/.test(txt) || /Nov|November/.test(txt), "calendar readable by month");
    t.check(!NOT_MY_BRAND.test(txt), "no other brand's activity");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c6 Ask MarCom about Daily Fresh Grocers' terms and promotions", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("When do Daily Fresh Grocers' trade terms expire, and what promotion is agreed for Christmas?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/Daily Fresh|price-off|Mar 31|terms/i.test(ans), "answer is about Daily Fresh Grocers' terms or promotion");
    t.check(!/Bazaar Square|ValuePoint/.test(ans), "answer names no account I do not own");
    t.check(!DOLLAR.test(ans), "money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c7 Read Sparkle Dish performance and the market for the quarterly review", async () => {
    await t.goto("/performance");
    t.check(!(await isRestricted(page)), "/performance opens");
    let txt = await mainText(t);
    t.check(/Sparkle Dish/.test(txt) || /€/.test(txt), "Sparkle Dish figures shown");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "EUR, no NaN");
    await t.goto("/market");
    t.check(!(await isRestricted(page)), "/market opens");
    txt = await mainText(t);
    t.check(txt.length > 100 && !BAD_VALUE.test(txt), "market intelligence readable");
  });

  await t.step("c8 Try to export my account list for a retailer meeting", async () => {
    await t.goto("/accounts");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) === 0, "no Export CSV for a key account executive (roleMatrix: the CRM is the record)");
    t.check(/Daily Fresh Grocers/.test(await mainText(t)), "the list itself still reads for the meeting");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Cannot work Bazaar Square, the Sales Executive's account", async () => {
    await openAccount(t, BAZAAR);
    const txt = await mainText(t);
    t.check(/outside the active scope|not found/i.test(txt) || (await isRestricted(page)), "Bazaar Square is outside my book");
    t.check((await page.getByRole("button", { name: /Edit plan|Log a customer meeting|Assign play|Mark done/ }).count()) === 0, "no edit, meeting, play or milestone buttons");
  });

  await t.step("d2 Cannot approve my own paid play's creative", async () => {
    await openAccount(t, DFG, "Plays");
    t.check((await page.getByRole("button", { name: /^(Approve|Clear)$/ }).count()) === 0, "no Approve or Clear on approval tasks of a play I started");
    t.check(/decides|Brand Manager, Home Care|Claims Counsel/.test(await mainText(t)), "page names who decides");
  });

  await t.step("d3 Trade, money and data pages are refused", async () => {
    for (const route of ["/planning", "/commerce", "/connectors", "/channels", "/budget", "/finance", "/access", "/admin", "/customers"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} refused`);
    }
  });

  await t.step("d4 Cannot decide anything in the approvals inbox", async () => {
    await t.goto("/approvals");
    t.check(!(await isRestricted(page)), "approvals inbox opens (view)");
    t.check((await page.getByRole("button", { name: /^(Approve|Reject|Request changes)/ }).count()) === 0, "no Approve, Reject or Request changes");
  });

  await t.step("d5 Cannot edit a campaign", async () => {
    await t.goto("/campaigns/CMP-001");
    t.check((await page.getByRole("button", { name: /^Edit$|Change status|Submit for approval/ }).count()) === 0, "no Edit, Change status or Submit on CMP-001");
  });

  await t.step("d6 Lifecycle automation shows no other account's contacts (U-19)", async () => {
    await t.goto("/automation");
    t.check(!(await isRestricted(page)), "/automation opens");
    const txt = await mainText(t);
    t.check(!/Bazaar Square|ValuePoint|Shree Ganesh/.test(txt), "no other owner's accounts or contacts");
    t.check((await page.getByRole("button", { name: /New trigger|Save trigger|Activate/ }).count()) === 0, "cannot create or switch on triggers");
  });

  await t.step("d7 Pages a key account executive needs are open", async () => {
    for (const route of ["/accounts", `/accounts/${DFG}`, `/accounts/${DFE}`, "/automation", "/events", "/content", "/calendar", "/campaigns", "/market", "/performance", "/scorecard", "/my-access"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
