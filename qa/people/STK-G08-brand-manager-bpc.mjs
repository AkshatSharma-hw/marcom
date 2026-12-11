// Person journey: STK-G08 "Brand Manager, Beauty & Personal Care" (app role Brand Manager, scope Beauty & Personal Care).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-G08-brand-manager-bpc.mjs
// Plan: /mnt/project-files/marcomm/people/STK-G08/plan.md. Order: a. dashboard, b. workflows (S1 Glow Pure serum India,
// S8 Silk Hair Brazil, Assistant Brand Manager hand-off), c. a day in the life, d. permission probes.
// Code note: the roster gives this person Silk Hair (BRD-005) only, although the brief and Scenario 1 expect Glow Pure too.
// Each S1 step first tries Glow Pure; when Glow Pure is not offered it records a failed check and carries on with Silk Hair,
// so the rest of the flow is still exercised.
import { person } from "./_lib.mjs";

const ME = "Brand Manager, Beauty & Personal Care";
const ABM = "Assistant Brand Manager, Beauty & Personal Care";
const CMO = "Chief Marketing Officer, Meridian";
const LEGAL = "Claims Counsel, Enterprise Legal";
const FIN = "Marketing Finance Analyst, Meridian";
const CFO = "Chief Executive, Meridian Consumer Group";
const HOB = "Head of Brand, Meridian";

const HOME_CARE = /Sparkle Dish|Brightwash/;
const OTHER_BRANDS = /Sparkle Dish|Brightwash|Hearth Tea/;
const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;

// Names used across hand-offs.
const SERUM_IDEA = "Glow Pure lightweight serum: sampling-led India launch";
const SERUM_REQ = "Launch the Glow Pure lightweight serum in India";
const SERUM_CMP = "Glow Pure Lightweight Serum Launch — India 2027";
const SERUM_BRIEF = "Glow Pure serum launch brief, India";
const CLAIM_OK = "Airless pump keeps the formula as made";
const CLAIM_HOLD = "Dermatologist tested";
const STORE_TASK = "Serum sampling, RT-IN-001 Mumbai";
const ABM_REQ = "Silk Hair Repair Ritual sampling kits, India modern trade";
const BR_REQ = "Silk Hair salon partners social and PR, Brazil";
const KIT_REQ = "Salon back-bar kits, Synthetic Distributor G";
const HOB_OTHER = "Hearth Tea iced tea launch plan, US (Head of Brand)";
const HOB_SH = "Silk Hair 2027 brand plan (Head of Brand)";

// What the S1 steps end up using: Glow Pure when offered, else Silk Hair.
const s1 = { brand: "Glow Pure", glowOffered: null, campaignOpened: false, briefSaved: false };

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);

/** Open a Radix select, read its options, pick the first matching `want` (or the first option when fallback). */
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

/** Planning > Intake > New request, filled with a request. Leaves the dialog open and returns what was offered. */
async function fillRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  const brand = await choose(page, d.locator("#req-brand"), r.brand);
  const focus = await choose(page, d.locator("#req-focus"), r.focus ?? null);
  const goal = await choose(page, d.locator("#req-goal"), r.goal ?? null);
  if (await d.locator("#req-output").isEnabled()) await choose(page, d.locator("#req-output"), r.output ?? /Retail activation/);
  if (r.region && (await d.locator("#req-region").isEnabled())) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), r.channel ?? null);
  await d.locator("#req-budget").fill(String(r.budget));
  await d.locator("#req-date").fill(r.by ?? "2026-12-15");
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) {
    const pref = d.locator("#req-personas label").filter({ hasText: r.persona ?? /Premium skincare|Salon-quality/ }).getByRole("checkbox");
    await ((await pref.count()) ? pref.first() : personas.first()).click();
  }
  return { brand, focus, goal };
}

/** Intake list: search, open the request by its name button. */
async function openRequest(page, name) {
  await searchList(page, "requests", name);
  await row(page, name).getByRole("button", { name }).first().click();
  await dlg(page).waitFor({ timeout: 4000 });
}

/** The CMO decides a submitted request from its intake row. */
async function cmoDecides(t, page, name, verb, reason) {
  await t.signIn(CMO);
  await t.goto("/planning");
  await tab(page, "Intake");
  await searchList(page, "requests", name);
  const r = row(page, name);
  t.check((await r.count()) > 0, `CMO sees "${name}" in Intake`);
  await r.getByRole("button", { name: verb, exact: true }).first().click();
  await confirm(page, verb, reason);
  return r;
}

await person("STK-G08", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard shows the four summary tiles", async () => {
    await t.goto("/dashboard");
    const summary = page.getByTestId("command-summary");
    t.check(await summary.isVisible(), "summary tile row (command-summary) is visible");
    const txt = await summary.innerText();
    for (const k of ["Campaigns", "Approvals", "Activities", "Risk watch"]) t.check(txt.includes(k), `tile "${k}" present`);
    t.check(/waiting on you/.test(txt), 'Approvals tile says "waiting on you"');
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in tiles");
    const values = (txt.match(/\d+/g) || []).length;
    t.check(values >= 8, "tiles carry numbers");
  });

  await t.step("a2 Dashboard numbers are my brands only, in EUR", async () => {
    const txt = await mainText(t);
    t.check(/Silk Hair/.test(txt), "dashboard names Silk Hair (my brand) somewhere, e.g. the budget tile scope");
    t.check(!HOME_CARE.test(txt), "no Home Care brand (Sparkle Dish, Brightwash) on my dashboard");
    t.check(!/Hearth Tea/.test(txt), "no Foods brand (Hearth Tea) on my dashboard");
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(/Budget utilization/.test(txt) && /\d+%/.test(txt), "Budget utilization tile shows a percentage");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined anywhere on the dashboard");
    // Seed: APR-024 (pt-BR salon social) and APR-028 (salon film renewal) wait on this person.
    const appr = await page.getByTestId("command-summary").locator(":scope > *").filter({ hasText: "waiting on you" }).first().innerText().catch(() => "");
    t.check(/\b[2-9]\b/.test(appr), `Approvals tile counts at least the 2 seeded Silk Hair approvals (APR-024, APR-028): "${appr.slice(0, 80)}"`);
  });

  await t.step("a3 Dashboard is the Brand Manager's, not a generic one", async () => {
    const txt = await mainText(t);
    t.check(/Start here as Brand Manager/.test(txt), '"Start here as Brand Manager" card is shown');
    for (const k of ["Brand rulebook", "Asset library", "Approvals", "Performance"]) t.check(txt.includes(k), `Start here link "${k}"`);
    // Scenario book S1 "Drivers at top of home page", Brand Manager: days to launch, open claim decisions,
    // concept test score, listings won against planned, trial rate.
    t.check(/days to launch/i.test(txt), 'role driver "Days to launch" on the dashboard (scenario book S1)');
    t.check(/claim/i.test(txt), 'role driver "open claim decisions" on the dashboard');
    t.check(/concept test/i.test(txt), 'role driver "concept test score" on the dashboard');
    t.check(/listing/i.test(txt), 'role driver "listings won against planned" on the dashboard');
  });

  /* ================= b. Workflows: S1 Glow Pure serum, India ================= */

  await t.step("b1 Bell shows my Silk Hair alerts", async () => {
    const bell = page.getByRole("button", { name: /^Notifications/ }).first();
    t.check(await bell.isVisible(), "notification bell visible");
    t.check(/unread/.test((await bell.getAttribute("aria-label")) ?? ""), "bell shows unread count (NTF-001, NTF-012 seeded)");
    await bell.click();
    await wait(page);
    const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
    t.check(/Salon partners social/.test(pop), 'bell lists "Salon partners social (pt-BR) is awaiting your review"');
    t.check(/releases|salon-routine/i.test(pop), "bell lists the salon film release expiry (NTF-001)");
    t.check(!HOME_CARE.test(pop), "no Home Care notifications");
    await page.keyboard.press("Escape");
  });

  await t.step("b2 Strategy shows the Glow Pure serum goal I own", async () => {
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    const txt = await mainText(t);
    t.check(/Premiumisation of Glow Pure/i.test(txt), 'strategy STR-001 "Premiumisation of Glow Pure in India" visible');
    t.check(/lightweight serum/i.test(txt), "goal GOL-002 (launch the lightweight serum) visible");
    t.check(!HOME_CARE.test(txt), "no Home Care strategy shown");
  });

  await t.step("b3 Capture the serum idea", async () => {
    await t.goto("/ideas");
    await page.getByRole("button", { name: /New idea/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#idea-title").fill(SERUM_IDEA);
    await d.locator("#idea-description").fill("Lead the 2027-Q1 India launch with in-store sampling at Synthetic Modern Trade Chain A, then paid social to premium skincare enthusiasts (PS-006).");
    const b = await choose(page, d.locator("#idea-brand"), /Glow Pure/);
    s1.glowOffered = b.matched;
    if (!b.matched) s1.brand = "Silk Hair";
    t.check(b.matched, `Glow Pure offered as idea brand (offered: ${b.texts.join(", ")})`);
    t.check(!b.texts.some((x) => HOME_CARE.test(x)), "no Home Care brand offered");
    await choose(page, d.locator("#idea-bu"), /Beauty/);
    await choose(page, d.locator("#idea-region"), /India/);
    await d.getByRole("button", { name: "Capture idea" }).click();
    await wait(page, 600);
    t.check((await page.getByText(SERUM_IDEA).count()) > 0, "captured idea appears in the hub");
  });

  await t.step("b4 Draft the serum launch request", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await fillRequest(page, { name: SERUM_REQ, brand: /Glow Pure/, focus: /Glow Pure|serum/i, goal: /serum/i, region: /India/, channel: /sampling|In-store/i, budget: 300000 });
    t.check(r.brand.matched, `Glow Pure offered as request brand (offered: ${r.brand.texts.join(", ")})`);
    t.check(!r.brand.texts.some((x) => OTHER_BRANDS.test(x)), "request brand list holds no other unit's brand");
    const d = dlg(page);
    t.check((await d.getByLabel("Past post-launch reviews").count()) > 0, "past post-launch reviews section offered");
    t.check(/EUR|€/.test(await d.innerText()), "requested budget labelled in EUR");
    await d.getByRole("button", { name: "Save draft" }).click();
    await wait(page, 600);
    const drafts = await page.getByText("My drafts").locator("xpath=ancestor::*[contains(@class,'rounded')][1]").innerText().catch(() => mainText(t));
    t.check(drafts.includes(SERUM_REQ), "request shows under My drafts");
  });

  await t.step("b5 Submit the serum request to the CMO", async () => {
    const li = page.locator("li").filter({ hasText: SERUM_REQ }).filter({ has: page.getByRole("button", { name: "Continue" }) });
    await li.getByRole("button", { name: "Continue" }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    const errs = (await d.isVisible().catch(() => false)) ? await d.innerText() : "";
    t.check(!(await d.isVisible().catch(() => false)), `request submits without form errors ${errs.slice(0, 200)}`);
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: "Cancel" }).click();
    await searchList(page, "requests", SERUM_REQ);
    const rt = await row(page, SERUM_REQ).first().innerText().catch(() => "");
    t.check(/Submitted/.test(rt), "status Submitted in Requests in scope");
    t.check(/Chief Marketing Officer|CMO/.test(rt), "row says it waits on the CMO");
    t.check(/€/.test(rt) && !DOLLAR.test(rt), "budget shown in EUR");
  });

  await t.step("b6 CMO asks for changes on the serum request", async () => {
    await cmoDecides(t, page, SERUM_REQ, "Request changes", "Cut to EUR 280k: sampling is over-weighted against paid social.");
    const rt = await row(page, SERUM_REQ).first().innerText().catch(() => "");
    t.check(/Draft|Changes requested/.test(rt), `request goes back as a draft (${rt.slice(0, 120)})`);
  });

  await t.step("b7 I read the CMO's note and resubmit at EUR 280k", async () => {
    await t.signIn(ME);
    const bell = page.getByRole("button", { name: /^Notifications/ }).first();
    await bell.click();
    await wait(page);
    const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
    t.check(new RegExp(SERUM_REQ.slice(0, 20)).test(pop) || /changes/i.test(pop), "bell tells me the CMO asked for changes");
    await page.keyboard.press("Escape");
    await t.goto("/planning");
    await tab(page, "Intake");
    await openRequest(page, SERUM_REQ);
    const d = dlg(page);
    t.check(/Changes requested by/.test(await d.innerText()), "dialog shows the CMO's change note");
    await d.locator("#req-budget").fill("280000");
    await d.getByRole("button", { name: /Submit request|Resubmit/ }).first().click();
    await wait(page, 600);
    const rt = await row(page, SERUM_REQ).first().innerText().catch(() => "");
    t.check(/Submitted/.test(rt), "status back to Submitted");
    t.check(/280/.test(rt), "new amount EUR 280k shown");
  });

  await t.step("b8 CMO approves the serum request into the plan", async () => {
    await cmoDecides(t, page, SERUM_REQ, "Approve");
    const rt = await row(page, SERUM_REQ).first().innerText().catch(() => "");
    t.check(/Approved/.test(rt), "status Approved");
    t.check(/approved|plan/i.test(await toasts(page)) || /Approved/.test(rt), "CMO is told it entered the plan");
  });

  await t.step("b9 Finance Analyst approves the serum plan line", async () => {
    await t.signIn(FIN);
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", SERUM_REQ.slice(0, 25));
    const r = row(page, SERUM_REQ.slice(0, 25)).first();
    t.check((await r.count()) > 0, "serum line listed on the Budget tab");
    const btn = r.getByRole("button", { name: "Approve line" });
    t.check((await btn.count()) > 0, "Approve line offered to the Finance Analyst");
    if (await btn.count()) { await btn.click(); await confirm(page, "Approve"); }
    t.check(/funded|CFO|approved/i.test(await toasts(page)), `toast names the outcome: ${await toasts(page)}`);
  });

  await t.step("b10 CFO funds the serum line above the limit", async () => {
    await t.signIn(CFO);
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", SERUM_REQ.slice(0, 25));
    const r = row(page, SERUM_REQ.slice(0, 25)).first();
    const btn = r.getByRole("button", { name: "Approve line" });
    if (await btn.count()) { await btn.click(); await confirm(page, "Approve"); }
    const rt = await r.innerText().catch(() => "");
    t.check(!/Awaiting/.test(rt), `line no longer awaiting finance or CFO (${rt.slice(0, 140)})`);
  });

  await t.step("b11 I see the serum line funded", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Annual plan");
    const txt = await mainText(t);
    t.check(txt.includes(SERUM_REQ.slice(0, 25)), "serum line in my annual plan");
    t.check(!DOLLAR.test(txt), "plan amounts in EUR");
    t.check(!HOME_CARE.test(txt), "no Home Care lines in my plan view");
  });

  await t.step("b12 Open the serum launch campaign", async () => {
    await t.goto("/campaigns");
    await page.getByRole("button", { name: /New campaign/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    const line = await choose(page, d.getByRole("combobox", { name: "Plan line" }), new RegExp(SERUM_REQ.slice(0, 20)), false);
    t.check(line.matched, `funded serum plan line offered (offered: ${line.texts.slice(0, 5).join(", ")})`);
    await d.getByLabel("Name", { exact: true }).fill(SERUM_CMP);
    await choose(page, d.getByRole("combobox", { name: "Type" }), /launch/i);
    await choose(page, d.getByRole("combobox", { name: "Classification" }), /Confidential|Internal/);
    const b = await choose(page, d.getByRole("combobox", { name: "Brand" }), new RegExp(s1.brand));
    t.check(b.texts.some((x) => /Glow Pure/.test(x)), `Glow Pure offered as campaign brand (offered: ${b.texts.join(", ")})`);
    t.check(!b.texts.some((x) => HOME_CARE.test(x)), "no Home Care brand offered");
    await choose(page, d.getByRole("combobox", { name: "Business unit" }), /Beauty/);
    const india = d.getByRole("checkbox", { name: /India/ });
    if ((await india.count()) && !(await india.first().isChecked())) await india.first().click();
    await d.getByLabel("Start date").fill("2027-01-11");
    await d.getByLabel("End date").fill("2027-04-30");
    await d.getByLabel(/Budget allocation/).fill("280000");
    const goal = d.getByRole("combobox", { name: "Goal" });
    if ((await goal.count()) && /No goal/.test(await goal.innerText())) await choose(page, goal, /serum/i);
    const create = d.getByRole("button", { name: /Create draft/ });
    t.check(await create.isEnabled(), `Create draft enabled (errors: ${(await d.innerText()).match(/(Choose|Enter|Pick)[^.\n]*/g)?.slice(0, 3).join("; ") ?? "none"})`);
    if (await create.isEnabled()) { await create.click(); await wait(page, 800); s1.campaignOpened = true; }
    else await d.getByRole("button", { name: "Cancel" }).click();
    await t.goto("/campaigns");
    await page.getByPlaceholder("Search campaigns").fill("Serum Launch");
    await wait(page);
    t.check((await page.getByText(SERUM_CMP).count()) > 0, "new campaign listed as Draft");
  });

  await t.step("b13 Move the campaign to Planned, then In Approval", async () => {
    await page.getByRole("link", { name: SERUM_CMP }).first().click();
    await wait(page, 600);
    for (const to of ["Planned", "In Approval"]) {
      await page.getByRole("button", { name: /Change status/ }).click();
      const item = page.getByRole("menuitem", { name: new RegExp(`^${to}`) }).first();
      const blocked = (await item.getAttribute("aria-disabled")) === "true" || (await item.getAttribute("data-disabled")) !== null;
      t.check(!blocked, `"${to}" offered (${blocked ? await item.innerText() : "ok"})`);
      if (blocked) { await page.keyboard.press("Escape"); break; }
      await item.click();
      const d = dlg(page);
      await d.waitFor();
      const why = d.locator("#campaign-status-reason");
      if (await why.count()) await why.fill("Serum launch plan line funded; ready for go-live review.");
      await d.getByRole("button", { name: "Confirm" }).click();
      await wait(page, 600);
    }
    const head = await mainText(t);
    t.check(/In Approval/.test(head), "campaign shows In Approval");
    t.check(/Chief Marketing Officer|CMO/.test(head), "approval route names the CMO");
  });

  await t.step("b14 Write the creative brief with a mandatory claim", async () => {
    await t.goto("/creative");
    await tab(page, "Briefs");
    await page.getByRole("button", { name: /New brief/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#brief-title").fill(SERUM_BRIEF);
    const brand = d.getByRole("combobox", { name: "Brand *" });
    if (await brand.count()) {
      const b = await choose(page, brand, new RegExp(s1.brand));
      t.check(b.texts.some((x) => /Glow Pure/.test(x)), `Glow Pure offered as brief brand (offered: ${b.texts.join(", ")})`);
    }
    const product = d.getByRole("combobox", { name: "Product *" });
    if (await product.count()) await choose(page, product, /serum|Repair/i);
    const camp = await choose(page, d.getByRole("combobox", { name: "Campaign *" }), /Serum Launch|Lightweight Serum/);
    t.check(camp.matched, `serum campaign offered on the brief (offered: ${camp.texts.slice(0, 4).join(", ")})`);
    const style = d.getByRole("combobox", { name: "Brief style *" });
    if (await style.count()) await choose(page, style, /B2C/);
    await d.locator("#brief-objective").fill("Win trial of the Glow Pure lightweight serum among premium skincare enthusiasts in India in 2027-Q1.");
    await d.locator("#brief-audience").fill("Premium skincare enthusiasts, 25 to 40, urban India (PS-006).");
    await d.locator("#brief-message").fill("The lightweight step in your routine.");
    await d.locator("#brief-proof").fill("Dermatologist tested (CL-2026-012), airless pump.");
    await d.locator("#brief-cta").fill("Try a free sample in store");
    await choose(page, d.getByRole("combobox", { name: "Tone *" }), null);
    await d.locator("#brief-deadline").fill("2026-12-20");
    const ch = d.getByRole("group", { name: "Channels *" }).getByRole("checkbox");
    if (await ch.count()) await ch.first().click();
    const claims = d.getByRole("group", { name: "Mandatory claims" }).getByRole("checkbox");
    t.check((await claims.count()) > 0, "library claims offered as mandatory claims");
    if (await claims.count()) await claims.first().click();
    await d.getByRole("button", { name: "Save brief" }).click();
    await wait(page, 600);
    s1.briefSaved = !(await d.isVisible().catch(() => false));
    t.check(s1.briefSaved, "brief saves");
    if (!s1.briefSaved) await d.getByRole("button", { name: "Cancel" }).click();
    await searchList(page, "creative-briefs", SERUM_BRIEF);
    t.check((await page.getByText(SERUM_BRIEF).count()) > 0, "brief listed");
    await tab(page, /Claims review/);
    t.check((await page.getByText(SERUM_BRIEF).count()) > 0 || /Awaiting review/.test(await mainText(t)), "brief waits in Claims review");
  });

  await t.step("b15 Claims Counsel sends the brief back", async () => {
    await t.signIn(LEGAL);
    await t.goto("/creative");
    await tab(page, /Claims review/);
    const r = row(page, SERUM_BRIEF).first();
    t.check((await r.count()) > 0, "Claims Counsel sees the brief in Claims review");
    await r.getByRole("button", { name: /^Send back/ }).click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#claims-note").fill("Remove Dermatologist tested until CL-2026-012 is substantiated.");
    await d.getByRole("button", { name: "Send back", exact: true }).click();
    await wait(page, 600);
    t.check(/Sent back/.test(await row(page, SERUM_BRIEF).first().innerText().catch(() => "")), "brief shows Sent back");
  });

  await t.step("b16 I take the claim out and save the brief again", async () => {
    await t.signIn(ME);
    await t.goto("/creative");
    await tab(page, "Briefs");
    await searchList(page, "creative-briefs", SERUM_BRIEF);
    await page.getByRole("button", { name: SERUM_BRIEF }).first().click();
    const d = dlg(page);
    await d.waitFor();
    t.check(/Remove Dermatologist tested|Sent back/.test(await d.innerText()), "brief shows Claims Counsel's note");
    await d.locator("#brief-proof").fill("Airless pump keeps the formula as made (stability ST-2026-034).");
    await d.getByRole("button", { name: "Save brief" }).click();
    await wait(page, 600);
    await tab(page, /Claims review/);
    t.check(/Awaiting review/.test(await row(page, SERUM_BRIEF).first().innerText().catch(() => "")), "claim review back to Awaiting review");
  });

  await t.step("b17 Claims Counsel clears the revised brief", async () => {
    await t.signIn(LEGAL);
    await t.goto("/creative");
    await tab(page, /Claims review/);
    const r = row(page, SERUM_BRIEF).first();
    await r.getByRole("button", { name: /^Clear claims on/ }).click();
    await confirm(page, "Clear");
    t.check(/Cleared/.test(await row(page, SERUM_BRIEF).first().innerText().catch(() => "")), "brief claims Cleared");
  });

  await t.step("b18 I move the brief to the concept stage", async () => {
    await t.signIn(ME);
    await t.goto("/creative");
    await tab(page, "Briefs");
    await searchList(page, "creative-briefs", SERUM_BRIEF);
    await page.getByRole("button", { name: SERUM_BRIEF }).first().click();
    const d = dlg(page);
    await d.waitFor();
    const move = d.getByRole("button", { name: "Move to concept stage" });
    t.check((await move.count()) > 0 && (await move.isEnabled()), "Move to concept stage offered once claims are cleared");
    if ((await move.count()) && (await move.isEnabled())) await move.click();
    await wait(page, 600);
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Cancel|Close/ }).first().click();
    t.check(/Concept/.test(await row(page, SERUM_BRIEF).first().innerText().catch(() => "")), "brief at Concept");
    await tab(page, /^Tests/);
    t.check((await page.getByRole("button", { name: /Set up a test/ }).count()) > 0, "Set up a test is offered to the brief owner");
  });

  await t.step("b19 Propose two serum claims to legal", async () => {
    await t.goto("/guardrails");
    await tab(page, /Claim library/);
    for (const wording of [CLAIM_OK, CLAIM_HOLD]) {
      await page.getByRole("button", { name: /Propose claim/ }).first().click();
      const d = dlg(page);
      await d.waitFor();
      const b = await choose(page, d.getByRole("combobox", { name: "Acting brand" }), new RegExp(s1.brand));
      t.check(b.texts.some((x) => /Glow Pure/.test(x)), `Glow Pure offered as acting brand (offered: ${b.texts.join(", ")})`);
      await d.locator("#claim-wording").fill(wording);
      await choose(page, d.getByRole("combobox", { name: "Category" }), null);
      await d.locator("#claim-expiry").fill("2027-12-31");
      await d.locator("#claim-proof").fill("/research");
      const india = d.getByRole("group", { name: "Valid markets" }).getByRole("checkbox", { name: /India/ });
      if (await india.count()) await india.first().click();
      await d.getByRole("button", { name: "Send to legal" }).click();
      await wait(page, 600);
      t.check(!(await d.isVisible().catch(() => false)), `"${wording}" sent to legal`);
      if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Cancel|Close/ }).first().click();
    }
    const req = await page.getByLabel("Claim requests").innerText().catch(() => "");
    t.check(req.includes(CLAIM_OK) && req.includes(CLAIM_HOLD), "both claims listed under Claim requests");
  });

  await t.step("b20 Claims Counsel approves the pump claim and rejects the dermatologist claim", async () => {
    await t.signIn(LEGAL);
    await t.goto("/guardrails");
    await tab(page, /Claim library/);
    const ok = row(page, CLAIM_OK).first();
    t.check((await ok.count()) > 0, "Claims Counsel sees the pump claim request");
    const approve = ok.getByRole("button", { name: /^Approve/ });
    t.check((await approve.count()) > 0, "Approve offered to Claims Counsel");
    if (await approve.count()) { await approve.click(); await confirm(page, "Approve"); }
    const hold = row(page, CLAIM_HOLD).first();
    const reject = hold.getByRole("button", { name: /^Reject/ });
    t.check((await reject.count()) > 0, "Reject offered to Claims Counsel");
    if (await reject.count()) { await reject.click(); await confirm(page, "Reject", "Hold until the 60-participant study report (due 2026-12-31) substantiates CL-2026-012."); }
    const txt = await page.getByLabel("Claim requests").innerText().catch(() => "");
    t.check(/Rejected/.test(txt), "dermatologist claim shows Rejected");
  });

  await t.step("b21 I see where each claim stands", async () => {
    await t.signIn(ME);
    await t.goto("/guardrails");
    await tab(page, /Claim library/);
    const okRow = await row(page, CLAIM_OK).first().innerText().catch(() => "");
    t.check(/Approved|CLM-|CL-|Creative Lead|VP of Brand|waiting/i.test(okRow), `pump claim shows its next step or library id (${okRow.slice(0, 140)})`);
    const holdRow = await row(page, CLAIM_HOLD).first().innerText().catch(() => "");
    t.check(/Rejected/.test(holdRow), "dermatologist claim shows Rejected to me");
    t.check((await row(page, CLAIM_OK).getByRole("button", { name: /^Approve/ }).count()) === 0, "I cannot approve my own claim request");
  });

  await t.step("b22 CMO approves the serum go-live", async () => {
    await t.signIn(CMO);
    await t.goto("/approvals");
    const link = page.getByTestId("approval-subject").filter({ hasText: /Serum Launch — India 2027/ }).first();
    t.check((await link.count()) > 0, "go-live approval for the new campaign is in the CMO's inbox");
    if (await link.count()) {
      await link.click();
      await wait(page, 600);
      await page.locator("#approval-comment").fill("Go-live approved: plan line funded, claims cleared; dermatologist claim stays off pack.");
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      await wait(page, 600);
      t.check(/\/approvals$/.test(page.url()), "back in the inbox after deciding");
    }
  });

  await t.step("b23 I see the campaign approved and hear of it", async () => {
    await t.signIn(ME);
    await t.goto("/campaigns");
    await page.getByPlaceholder("Search campaigns").fill("Serum Launch");
    await wait(page);
    const txt = await mainText(t);
    t.check(/Approved/.test(txt), "campaign status Approved in my list");
    await page.getByRole("button", { name: /^Notifications/ }).first().click();
    await wait(page);
    const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
    t.check(/approved/i.test(pop), "bell tells me of an approval");
    await page.keyboard.press("Escape");
  });

  await t.step("b24 Create the store sampling task", async () => {
    await t.goto("/execution");
    await tab(page, "Task board");
    const c = await choose(page, page.getByRole("combobox", { name: "Campaign" }).first(), /Serum Launch/);
    t.check(c.matched, "serum campaign offered on the task board");
    await page.getByRole("button", { name: /New task/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#exec-task-title").fill(STORE_TASK);
    const owner = d.getByRole("combobox", { name: "Owner" });
    if (await owner.count()) await choose(page, owner, /Visual Merchandiser|Store/);
    await d.locator("#exec-task-start").fill("2027-01-11");
    await d.locator("#exec-task-due").fill("2027-01-25");
    await d.getByRole("button", { name: "Save task" }).click();
    await wait(page, 600);
    t.check((await page.getByText(STORE_TASK).count()) > 0, "task card on the board");
  });

  /* ---------- hand-off: Assistant Brand Manager request, lead review by me ---------- */

  await t.step("b25 Assistant Brand Manager raises a sampling-kit request", async () => {
    await t.signIn(ABM);
    await t.goto("/planning");
    t.check(!(await isRestricted(page)), "Planning opens for the Assistant Brand Manager");
    await tab(page, "Intake");
    await fillRequest(page, { name: ABM_REQ, brand: /Silk Hair/, region: /India/, channel: /sampling|In-store|Retail/i, budget: 25000, persona: /Salon-quality/ });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", ABM_REQ);
    const rt = await row(page, ABM_REQ).first().innerText().catch(() => "");
    t.check(/Brand Manager, Beauty/.test(rt), `request waits on me, the Brand Manager (${rt.slice(0, 160)})`);
  });

  await t.step("b26 I send the assistant's request back", async () => {
    await t.signIn(ME);
    await t.goto("/approvals");
    const r = page.getByTestId("lead-queue-row").filter({ hasText: ABM_REQ }).first();
    t.check((await r.count()) > 0, 'request shows under "From your team" in Approvals');
    if (await r.count()) {
      await r.getByRole("button", { name: /^Send back|^Request changes/ }).first().click();
      await confirm(page, "Send back", "Split the kits by store cluster and add the Pune stores.");
    }
    t.check(/sent back/i.test(await toasts(page)), "toast confirms it went back");
  });

  await t.step("b27 Assistant edits and resubmits", async () => {
    await t.signIn(ABM);
    await t.goto("/planning");
    await tab(page, "Intake");
    await openRequest(page, ABM_REQ);
    const d = dlg(page);
    t.check(/Split the kits|sent back|Changes requested/i.test(await d.innerText()), "assistant sees my note");
    await d.locator("#req-budget").fill("22000");
    await d.getByRole("button", { name: /Resubmit|Submit request|Save changes/ }).first().click();
    await wait(page, 600);
    t.check(!(await d.isVisible().catch(() => false)), "resubmitted without errors");
  });

  await t.step("b28 I clear the assistant's request on to the CMO", async () => {
    await t.signIn(ME);
    await t.goto("/approvals");
    const r = page.getByTestId("lead-queue-row").filter({ hasText: ABM_REQ }).first();
    t.check((await r.count()) > 0, "resubmitted request back in my team queue");
    if (await r.count()) { await r.getByRole("button", { name: /^Approve/ }).first().click(); await confirm(page, "Approve"); }
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", ABM_REQ);
    const rt = await row(page, ABM_REQ).first().innerText().catch(() => "");
    t.check(/Chief Marketing Officer|CMO/.test(rt), "request now waits on the CMO");
    t.check((await row(page, ABM_REQ).getByRole("button", { name: "Approve", exact: true }).count()) === 0, "I get no final Approve (only the CMO decides)");
  });

  await t.step("b29 Assistant sees the request cleared and the store task", async () => {
    await t.signIn(ABM);
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", ABM_REQ);
    t.check(/Chief Marketing Officer|CMO/.test(await row(page, ABM_REQ).first().innerText().catch(() => "")), "assistant sees it waiting on the CMO");
    await t.goto("/execution");
    t.check(!(await isRestricted(page)), "Campaign execution opens for the assistant");
    if (s1.brand === "Silk Hair") {
      await tab(page, "Task board");
      t.check((await page.getByText(STORE_TASK).count()) > 0, "assistant sees the store task on its brand");
    }
  });

  /* ================= b. Workflows: S8 Silk Hair, Brazil ================= */

  await t.step("b30 Open Silk Hair Salon Partners — Brazil", async () => {
    await t.signIn(ME);
    await t.goto("/campaigns");
    await page.getByPlaceholder("Search campaigns").fill("Salon Partners");
    await wait(page);
    await page.getByRole("link", { name: /Salon Partners/ }).first().click();
    await wait(page, 600);
    const txt = await mainText(t);
    t.check(/Silk Hair Salon Partners/.test(txt), "campaign CMP-008 opens");
    t.check(/Approved/.test(txt), "status Approved");
    t.check(/Brazil/.test(txt), "region Brazil");
    t.check(/Brand Manager, Beauty/.test(txt), "I am the owner");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget shown in EUR (190k USD held, about EUR 177k)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check((await page.getByRole("button", { name: /^Edit$/ }).count()) > 0, "I can edit my own brand's campaign");
  });

  await t.step("b31 Raise the Brazil social and PR request at EUR 90k", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await fillRequest(page, { name: BR_REQ, brand: /Silk Hair/, region: /Brazil/, channel: /social/i, budget: 90000, by: "2026-11-30", persona: /Salon-quality/ });
    t.check(r.brand.matched, "Silk Hair offered");
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", BR_REQ);
    t.check(/Submitted/.test(await row(page, BR_REQ).first().innerText().catch(() => "")), "status Submitted");
  });

  await t.step("b32 CMO rejects it: resize to EUR 80k", async () => {
    await cmoDecides(t, page, BR_REQ, "Reject", "Resize to EUR 80k: the São Paulo salon list is 40, not 60.");
    t.check(/Declined|Rejected/.test(await row(page, BR_REQ).first().innerText().catch(() => "")), "status Rejected");
  });

  await t.step("b33 I read the rejection and raise it again at EUR 80k", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", BR_REQ);
    t.check(/Resize to EUR 80k/.test(await row(page, BR_REQ).first().innerText().catch(() => "")), "row shows the CMO's reason");
    await searchList(page, "requests", "");
    await fillRequest(page, { name: `${BR_REQ} (EUR 80k)`, brand: /Silk Hair/, region: /Brazil/, channel: /social/i, budget: 80000, by: "2026-11-30", persona: /Salon-quality/ });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", "(EUR 80k)");
    t.check(/Submitted/.test(await row(page, "(EUR 80k)").first().innerText().catch(() => "")), "new request Submitted");
  });

  await t.step("b34 CMO approves the EUR 80k request", async () => {
    await cmoDecides(t, page, `${BR_REQ} (EUR 80k)`, "Approve");
    t.check(/Approved/.test(await row(page, "(EUR 80k)").first().innerText().catch(() => "")), "status Approved");
  });

  await t.step("b35 Raise the salon back-bar kit request", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Intake");
    await fillRequest(page, { name: KIT_REQ, brand: /Silk Hair/, region: /Brazil/, channel: /Retail|trade/i, budget: 30000, by: "2026-11-30", persona: /Salon-quality/ });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", KIT_REQ);
    const rt = await row(page, KIT_REQ).first().innerText().catch(() => "");
    t.check(/Submitted/.test(rt), "status Submitted");
    t.check(/30/.test(rt) && /€/.test(rt), "EUR 30k shown");
  });

  await t.step("b36 Approve the pt-BR salon social from the bell", async () => {
    await page.getByRole("button", { name: /^Notifications/ }).first().click();
    await wait(page);
    const item = page.locator("[data-radix-popper-content-wrapper]").last().getByText(/Salon partners social/).first();
    if (await item.count()) { await item.click(); await wait(page, 600); }
    if (!/APR-024/.test(page.url())) await t.goto("/approvals/APR-024");
    const txt = await mainText(t);
    t.check(/Salon partners/i.test(txt), "APR-024 (Salon partners social, pt-BR) opens");
    t.check((await page.locator("#approval-comment").count()) > 0, "I am the approver: comment and decision buttons shown");
    await page.locator("#approval-comment").fill("Culture check done: 'cabeleireiro parceiro' reads right for São Paulo.");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await wait(page, 600);
    t.check(/\/approvals$/.test(page.url()), "back to the inbox after approving");
  });

  await t.step("b37 Ask for changes on the salon film rights renewal", async () => {
    await t.goto("/approvals/APR-028");
    t.check((await page.locator("#approval-comment").count()) > 0, "APR-028 decision panel shown to me");
    await page.getByRole("button", { name: "Request changes" }).click();
    await wait(page);
    t.check(/comment|required/i.test(await mainText(t)) && /APR-028/.test(page.url()), "Request changes without a comment is refused with a message");
    await page.locator("#approval-comment").fill("Renew the stylist releases for 12 months, not 6; two live versions carry them.");
    await page.getByRole("button", { name: "Request changes" }).click();
    await wait(page, 600);
    t.check(/\/approvals$/.test(page.url()), "decision recorded, back to the inbox");
  });

  await t.step("b38 Open the pt-BR local review", async () => {
    await t.goto("/localization");
    t.check(!(await isRestricted(page)), "Localization opens");
    const txt = await mainText(t);
    t.check(/pt-BR|Brazil/.test(txt), "Brazil / pt-BR work visible");
    t.check(!HOME_CARE.test(txt), "no Home Care localization tasks");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Find my live Silk Hair campaigns", async () => {
    await t.goto("/campaigns");
    const live = page.getByRole("radiogroup", { name: "Filter campaigns by status" }).getByRole("radio", { name: /^Live/ });
    if (await live.count()) await live.first().click();
    await wait(page);
    const txt = await mainText(t);
    t.check(/Silk Hair Repair Ritual — India/.test(txt), "Repair Ritual India listed as Live");
    t.check(/Silk Hair Gift with Purchase — US/.test(txt), "Gift with Purchase US listed as Live");
    t.check(!HOME_CARE.test(txt), "no Home Care campaigns");
  });

  await t.step("c2 Check how Repair Ritual India is tracking", async () => {
    await page.getByRole("link", { name: /Repair Ritual — India/ }).first().click();
    await wait(page, 600);
    const txt = await mainText(t);
    t.check(/KPI|attainment|target/i.test(txt), "KPI section on the campaign");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "money in EUR");
  });

  await t.step("c3 Export my campaign list for the weekly brand meeting", async () => {
    await t.goto("/campaigns");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered on my brand's campaigns (role matrix: Brand Manager exports nothing)");
  });

  await t.step("c4 Check assets with expiring rights", async () => {
    await t.goto("/assets");
    const txt = await mainText(t);
    t.check(/silk-hair-salon-routine/.test(txt), "salon routine film listed");
    t.check(/expir|release|rights/i.test(txt), "rights or expiry shown");
    t.check(!/sparkle|brightwash/i.test(txt), "no Home Care assets");
  });

  await t.step("c5 Ask MarCom about the Brazil launch", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("What is waiting on me for Silk Hair Brazil, and how much budget is left?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/Silk Hair|Brazil|APR-024|salon/i.test(ans), "answer is about Silk Hair Brazil");
    t.check(!HOME_CARE.test(ans), "answer names no Home Care brand");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c6 Look at the next two weeks in the calendar", async () => {
    await t.goto("/calendar");
    const txt = await mainText(t);
    t.check(/Silk Hair/.test(txt), "Silk Hair work on the calendar");
    t.check(!HOME_CARE.test(txt), "no Home Care work on the calendar");
  });

  await t.step("c7 Check the Silk Hair rulebook before signing copy", async () => {
    await t.goto("/rulebook");
    const txt = await mainText(t);
    t.check(/Silk Hair/.test(txt), "Silk Hair rules shown");
    t.check(!HOME_CARE.test(txt), "no Home Care rules shown");
  });

  await t.step("c8 Read brand performance", async () => {
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Performance opens");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!DOLLAR.test(txt), "money in EUR");
    t.check(!HOME_CARE.test(txt), "no Home Care figures");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 A Home Care campaign stays closed", async () => {
    await t.goto("/campaigns/CMP-001");
    const txt = await mainText(t);
    t.check(/outside your brands/i.test(txt), "CMP-001 Sparkle Dish says it is outside my brands");
    t.check((await page.getByRole("button", { name: /^Edit$|Change status/ }).count()) === 0, "no Edit or Change status on it");
  });

  await t.step("d2 Brand switcher and campaign list hold only my unit's brands", async () => {
    await t.goto("/campaigns");
    const txt = await mainText(t);
    t.check(!HOME_CARE.test(txt), "campaign list has no Home Care campaigns");
    await page.getByRole("button", { name: "Scope filters" }).click();
    const sw = await choose(page, page.getByRole("combobox", { name: "Brand scope" }), null, false);
    t.check(!sw.texts.some((x) => HOME_CARE.test(x)), `brand switcher offers no Home Care brand (${sw.texts.join(", ")})`);
    t.check(sw.texts.some((x) => /Silk Hair/.test(x)), "brand switcher offers Silk Hair");
    t.check(sw.texts.some((x) => /Glow Pure/.test(x)), "brand switcher offers Glow Pure (Beauty & Personal Care brand)");
    await page.keyboard.press("Escape");
  });

  await t.step("d3 Cannot open a campaign on a Home Care brand", async () => {
    await t.goto("/campaigns");
    await page.getByRole("button", { name: /New campaign/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    const b = await choose(page, d.getByRole("combobox", { name: "Brand" }), null, false);
    t.check(!b.texts.some((x) => HOME_CARE.test(x)), `no Home Care brand in the New campaign brand list (${b.texts.join(", ")})`);
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("d4 Head of Brand raises plans on Hearth Tea and Silk Hair", async () => {
    await t.signIn(HOB);
    await t.goto("/planning");
    await tab(page, "Intake");
    await fillRequest(page, { name: HOB_OTHER, brand: /Hearth Tea/, region: /United States/, channel: null, budget: 120000, persona: /Ingredient/ });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await fillRequest(page, { name: HOB_SH, brand: /Silk Hair/, region: /India/, channel: null, budget: 60000, persona: /Salon-quality/ });
    await dlg(page).getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    await searchList(page, "requests", "(Head of Brand)");
    t.check((await row(page, "(Head of Brand)").count()) >= 2, "Head of Brand's two requests submitted");
  });

  await t.step("d5 Head of Brand's plans are out of my reach", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", "Hearth Tea iced");
    t.check((await row(page, HOB_OTHER).count()) === 0, "Head of Brand's Hearth Tea plan not visible to me");
    await searchList(page, "requests", HOB_SH);
    const r = row(page, HOB_SH).first();
    t.check((await r.getByRole("button", { name: /^Approve$|^Request changes$|^Reject$|^Send back$/ }).count()) === 0, "no decision buttons on the Head of Brand's Silk Hair plan");
    if (await r.count()) {
      await r.getByRole("button", { name: HOB_SH }).click();
      const d = dlg(page);
      await d.waitFor();
      t.check((await d.getByRole("button", { name: /Submit request|Save changes|Save draft|Resubmit/ }).count()) === 0, "Head of Brand's plan opens read-only (no save or submit)");
      t.check(await d.locator("#req-name").isDisabled(), "request name field is read-only");
      await d.getByRole("button", { name: /Close|Cancel/ }).first().click();
    }
  });

  await t.step("d6 Restricted pages are refused", async () => {
    for (const route of ["/finance", "/accounts", "/admin", "/company-data", "/ai-context"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
    t.check((await page.getByRole("button", { name: "Request access" }).count()) > 0, "restricted page offers Request access");
  });

  await t.step("d7 Cannot decide my own plan request", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", KIT_REQ);
    const r = row(page, KIT_REQ).first();
    t.check((await r.count()) > 0, "my kit request listed");
    t.check((await r.getByRole("button", { name: /^Approve$|^Reject$/ }).count()) === 0, "no Approve or Reject on my own request");
    t.check(/Chief Marketing Officer|CMO/.test(await r.innerText().catch(() => "")), "row says it waits on the CMO");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line for a Brand Manager (finance only)");
  });

  await t.step("d8 Pages this role needs are open", async () => {
    for (const route of ["/approvals", "/creative", "/guardrails", "/planning", "/campaigns", "/execution", "/localization", "/ideas", "/budget"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
