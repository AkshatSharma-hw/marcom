// Person journey: STK-O32 "Performance Marketing Analyst, Meridian" (app role Performance Marketing Analyst, a structure
// role reporting to the Paid Media Manager; brands Silk Hair BRD-005 and Sparkle Dish BRD-001; no Glow Pure, Hearth Tea,
// Brightwash).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-O32-performance-analyst.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O32/plan.md. Order: a. landing and dashboard, b. workflows (attribution
// models and MMM read; MMM run by the Campaign Manager, decided by the CMO, I am told (WF-010 step 9); results import by
// the Campaign Manager feeding my Performance page; LRN-005 review filed by me and decided by the VP of Digital Marketing;
// my line to the Paid Media Lead; scorecard tile notice), c. a day in the life, d. permission probes.
// Rights from src/lib/orgRoles.ts:478-487: attribution VX, performance VX, adtech V, campaigns V, learning VC; default
// deny elsewhere (rbac.ts canSeeNav), so no /dashboard and no /scorecard. Lands on /attribution (homeRouteOf).
// attribution.ts:128-132: default model CMO only; MMM inputs and publish Campaign Manager; approve CMO; validate Finance.
// Steps already covered by STK-O30 (media line set-up/approval, pause/resume, CHAN-010, pacing) are not repeated.
import { person } from "./_lib.mjs";

const ME = "Performance Marketing Analyst, Meridian";
const LEAD = "Paid Media Lead, Meridian";
const CAMPAIGN = "Campaign Manager, Meridian Marketing";
const CMO = "Chief Marketing Officer, Meridian";
const VPD = "VP of Digital Marketing, Meridian";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const KNOWN_FIGURE = /Total reach[\s\S]{0,40}654\.6|654\.6/;
const RESTRICTED = /This area is restricted/;
const HELD = ["Silk Hair", "Sparkle Dish"];
const NOT_HELD = ["Glow Pure", "Hearth Tea", "Brightwash"];
const MODELS = ["First touch", "Last touch", "Linear", "Time decay", "Position based"];

/* Real-clock leak check: the demo clock is 31 Oct 2026, so today's real date must not show (unless today is that day). */
const now = new Date();
const MON = now.toLocaleString("en-US", { month: "short" });
const REAL_DATE = now.toISOString().slice(0, 10) === "2026-10-31" ? null
  : new RegExp(`${MON} ${now.getDate()}, ${now.getFullYear()}|${now.getDate()} ${MON} ${now.getFullYear()}|${now.toISOString().slice(0, 10)}`);
const realDateSeen = (txt) => (REAL_DATE ? REAL_DATE.test(txt) : false);

const REVIEW = "Silk Hair repair mask: paid social Q3 read-out";
const REVIEW_FIX = "Split the result by retailer before the lesson goes in";
const state = { reviewSent: false, runAsked: false, imported: false };

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
async function tab(page, name) {
  const tb = page.getByRole("tab", { name }).first();
  if (await tb.count()) { await tb.click(); await wait(page); return true; }
  return false;
}
async function pick(page, scope, name, want) {
  const trigger = scope.getByRole("combobox", { name }).first();
  if (!(await trigger.count())) return { picked: null, texts: [] };
  await trigger.click();
  const lb = page.getByRole("listbox").last();
  await lb.waitFor({ timeout: 4000 }).catch(() => {});
  const opts = lb.getByRole("option");
  const texts = (await opts.allInnerTexts().catch(() => [])).map((s) => s.trim());
  let idx = want ? texts.findIndex((x) => want.test(x)) : -1;
  if (idx < 0 && texts.length) idx = 0;
  if (idx >= 0) await opts.nth(idx).click(); else await page.keyboard.press("Escape");
  await wait(page, 200);
  return { picked: idx >= 0 ? texts[idx] : null, texts };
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
async function bellText(page) {
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await bell.count())) return "";
  await bell.click();
  await wait(page);
  const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
  await page.keyboard.press("Escape");
  return pop;
}
const navText = async (page) => page.locator("nav, aside").first().innerText().catch(() => "");
function figureChecks(t, txt, where) {
  t.check(!BAD_VALUE.test(txt), `${where}: no NaN/undefined/Infinity`);
  t.check(!DOLLAR.test(txt), `${where}: no $ or USD figures (EUR reporting)`);
  t.check(!KNOWN_FIGURE.test(txt), `${where}: known figure issue 'Total reach 654.6' must not show`);
  t.check(!realDateSeen(txt), `${where}: no real-clock date (${REAL_DATE}); dates follow the 31 Oct 2026 demo clock`);
}

await person("STK-O32", ME, async (t) => {
  /* ---------------- a. Landing and dashboard ---------------- */
  await t.step("a1 Landing page: Attribution & MMM with my two brands in EUR", async (page) => {
    const url = page.url();
    t.check(/\/attribution/.test(url), `lands on /attribution (no dashboard right; first right is attribution); got ${url}`);
    if (!/\/attribution/.test(url)) await t.goto("/attribution");
    const txt = await mainText(t);
    t.check(/Attribution & MMM/.test(txt), "page title 'Attribution & MMM'");
    t.check(/Conversions credited/.test(txt), "KPI tile 'Conversions credited' (attributionTiles)");
    t.check(/€/.test(txt), "money reads in EUR (€)");
    t.check(HELD.some((b) => txt.includes(b)), "scope names Silk Hair or Sparkle Dish");
    t.check(!NOT_HELD.some((b) => txt.includes(b)), "no brand I do not hold in the scope line or tiles");
    figureChecks(t, txt, "/attribution");
  });

  await t.step("a2 Command center /dashboard: refused, and no generic tiles", async (page) => {
    await t.goto("/dashboard");
    const txt = await mainText(t);
    t.check(RESTRICTED.test(txt) || !/Command center/.test(txt), "no dashboard right: /dashboard is refused or sends me home");
    t.check(!/Total reach/.test(txt), `no campaign-ops 'Total reach' tile for an analyst (seen: ${(txt.match(/Total reach[^\n]*\n?[^\n]*/) || [""])[0].slice(0, 60)})`);
    figureChecks(t, txt, "/dashboard");
  });

  await t.step("a3 Performance page KPIs fit an analyst: ROI, KPIs on track, anomalies, cost per purchase", async (page) => {
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(!RESTRICTED.test(txt), "Performance opens (performance VX)");
    for (const k of ["Estimated ROI", "KPIs on track", "Anomalies flagged", "KPI attainment", "Cost metrics by campaign", "Weekly trends", "Channel mix"])
      t.check(txt.includes(k), `section or tile '${k}' (PerformancePage.tsx)`);
    t.check(/per purchase|ROAS/i.test(txt), "cost reads per purchase / ROAS (PERF-001)");
    t.check(!/\bCPL\b|\bCAC\b/.test(txt), "no CPL or CAC for CPG (PERF-001)");
    t.check(/€/.test(txt), "media spend in € is readable (PERF-002 canSeeMediaMoney)");
    t.check(!NOT_HELD.some((b) => txt.includes(b)), "only my brands' campaigns");
    figureChecks(t, txt, "/performance");
  });

  await t.step("a4 Menu: only my five modules", async (page) => {
    const nav = await navText(page);
    for (const m of [/Attribution/i, /Performance/i, /Campaigns/i, /Learning/i]) t.check(m.test(nav), `menu shows ${m}`);
    for (const m of [/Budget/i, /Finance/i, /Scorecard/i, /Approvals/i]) t.check(!m.test(nav), `menu hides ${m}`);
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 Attribution models: compare the five models on Sparkle Dish", async (page) => {
    await t.goto("/attribution?tab=models");
    await pick(page, page, "Brand", /Sparkle Dish/);
    const txt = await mainText(t);
    for (const m of MODELS) t.check(txt.includes(m), `model '${m}' is listed`);
    t.check((await page.getByLabel(/Conversions credited by channel under each attribution model/).count()) > 0, "model comparison chart");
    t.check(/Default model log/.test(txt), "default model log readable");
    t.check((await page.getByRole("button", { name: "Change default model" }).count()) === 0, "no 'Change default model' (CMO only)");
    figureChecks(t, txt, "models tab");
  });

  await t.step("b2 Attribution brand list: my two brands and 'Your brands' roll-up only", async (page) => {
    const r = await pick(page, page, "Brand", null);
    await page.keyboard.press("Escape").catch(() => {});
    t.check(r.texts.length >= 2, `brand picker opens (${r.texts.join(", ")})`);
    t.check(HELD.every((b) => r.texts.some((x) => x.includes(b))), "Silk Hair and Sparkle Dish offered");
    t.check(!r.texts.some((x) => NOT_HELD.some((b) => x.includes(b))), "no other brand offered");
    t.check(!r.texts.some((x) => /enterprise roll-up/i.test(x)), "roll-up is not called the enterprise (XC-003)");
  });

  await t.step("b3 MMM results and forecast: read only, export allowed", async (page) => {
    await t.goto("/attribution?tab=results");
    let txt = await mainText(t);
    t.check(/contribution|ROI|interval/i.test(txt), "MMM results show channel contribution");
    t.check((await page.getByRole("button", { name: /Export CSV/ }).count()) > 0, "Export CSV on MMM results (attribution X)");
    await tab(page, /Forecast/);
    txt = await mainText(t);
    t.check((await page.getByRole("button", { name: "Save spend" }).count()) === 0, "no 'Save spend' for me (Campaign Manager edits MMM)");
    figureChecks(t, txt, "results/forecast");
  });

  await t.step("b4 Hand-off: Campaign Manager runs the MMM model for Sparkle Dish", async (page) => {
    await t.signIn(CAMPAIGN);
    await t.goto("/attribution?tab=run");
    await pick(page, page, "Brand", /Sparkle Dish/);
    const run = page.getByRole("button", { name: "Run model" }).first();
    t.check((await run.count()) > 0, "Campaign Manager has 'Run model'");
    if (await run.isEnabled().catch(() => false)) {
      await run.click(); await wait(page, 900);
      state.runAsked = true;
      t.check(/run|approval|CMO/i.test(await toasts(page) + (await mainText(t))), "run made and waits on CMO approval");
    } else t.check(false, `Run model blocked: ${(await mainText(t)).match(/blocked[^\n]{0,80}/i)?.[0] ?? "no reason shown"}`);
  });

  await t.step("b5 Hand-off: CMO requests changes, then approves the run", async (page) => {
    await t.signIn(CMO);
    await t.goto("/attribution?tab=run");
    await pick(page, page, "Brand", /Sparkle Dish/);
    const open = page.getByRole("button", { name: /^Open the run of / }).first();
    if (await open.count()) { await open.click(); await wait(page); }
    const req = page.getByRole("button", { name: "Request changes" }).first();
    t.check((await req.count()) > 0, "CMO sees Approve / Request changes / Reject on the run");
    if (await req.count()) {
      await req.click();
      await confirm(page, "Request changes", "Add the October promo weeks before we read Sparkle Dish ROI");
    }
    if (state.runAsked && !(await page.getByRole("button", { name: "Approve run" }).count())) {
      await t.signIn(CAMPAIGN); await t.goto("/attribution?tab=run"); await pick(page, page, "Brand", /Sparkle Dish/);
      const again = page.getByRole("button", { name: "Run model" }).first();
      if (await again.isEnabled().catch(() => false)) { await again.click(); await wait(page, 900); }
      await t.signIn(CMO); await t.goto("/attribution?tab=run"); await pick(page, page, "Brand", /Sparkle Dish/);
      const o2 = page.getByRole("button", { name: /^Open the run of / }).first();
      if (await o2.count()) { await o2.click(); await wait(page); }
    }
    const ok = page.getByRole("button", { name: "Approve run" }).first();
    t.check((await ok.count()) > 0, "a run waits for the CMO's approval");
    if (await ok.count()) { await ok.click(); await confirm(page, "Approve"); }
    t.check(/approved/i.test(await toasts(page) + (await mainText(t))), "run reads approved");
  });

  await t.step("b6 Back as analyst: told of the approved MMM run (WF-010 step 9), results readable", async (page) => {
    await t.signIn(ME);
    const bell = await bellText(page);
    t.check(/MMM|run/i.test(bell) && /approv/i.test(bell), `bell tells me the MMM run was approved (seen: ${bell.slice(0, 120)})`);
    await t.goto("/attribution?tab=results");
    const txt = await mainText(t);
    t.check(/Approved/i.test(txt), "the approved run shows on MMM results");
    t.check((await page.getByRole("button", { name: /Approve run|Validate for finance|Publish/ }).count()) === 0, "no approve / validate / publish for me");
    figureChecks(t, txt, "results after approval");
  });

  await t.step("b7 Hand-off: Campaign Manager imports weekly results (Import tab, 'Use sample file')", async (page) => {
    await t.signIn(CAMPAIGN);
    await t.goto("/connectors?tab=import");
    await tab(page, /Results import/);
    const sample = page.getByRole("button", { name: "Use sample file" }).first();
    t.check((await sample.count()) > 0, "'Use sample file' offered to the Campaign Manager");
    if (!(await sample.count())) return;
    await sample.click(); await wait(page);
    await page.getByRole("button", { name: /Check file/ }).first().click(); await wait(page, 600);
    const imp = page.getByRole("button", { name: /^Import \d+ valid row/ }).first();
    t.check((await imp.count()) > 0 && (await imp.isEnabled()), "check passes with valid rows to import");
    if (await imp.count()) { await imp.click(); await wait(page, 700); state.imported = true; }
    const ts = await toasts(page);
    t.check(/imported/i.test(ts), `toast says rows imported (${ts.slice(0, 80)})`);
    t.check(!realDateSeen(await mainText(t)), "import batch is stamped with the demo clock, not today's real date");
  });

  await t.step("b8 Back as analyst: imported results reach Performance, no import button for me", async (page) => {
    await t.signIn(ME);
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(!/No metric results in scope/.test(txt), "weekly trends have results");
    t.check(/Weekly trends/.test(txt), "weekly trends section shows");
    await t.goto("/connectors?tab=import");
    t.check(await isRestricted(page) || (await page.getByRole("button", { name: "Use sample file" }).count()) === 0, "I cannot import results myself (no connectors right)");
  });

  await t.step("b9 LRN-005: file a lesson review for Silk Hair", async (page) => {
    await t.goto("/learning?tab=reviews");
    const nb = page.getByRole("button", { name: /New review/ }).first();
    t.check((await nb.count()) > 0, "'New review' offered (learning VC)");
    if (!(await nb.count())) return;
    await nb.click();
    const d = dlg(page); await d.waitFor({ timeout: 4000 });
    await d.locator("#review-title").fill(REVIEW);
    const camp = await pick(page, d, "Campaign", /Silk Hair/);
    if (!camp.picked || !/Silk Hair/.test(camp.picked)) await pick(page, d, "Brand", /Silk Hair/);
    t.check(!camp.texts.some((x) => NOT_HELD.some((b) => x.includes(b))), "campaign list holds only my brands' campaigns");
    await pick(page, d, "Learned from", /campaign|result/i);
    await d.locator("#review-worked").fill("Paid social at 2.1 frequency drove repeat purchase of the 250 ml mask; ROAS 3.4 at Rossmann.");
    await d.locator("#review-slipped").fill("Retail media on dm started two weeks late, so October conversions are under-read by about 12%.");
    await d.locator("#review-change").fill("Book retail media slots six weeks ahead and hold 10% of the flight for the last fortnight.");
    const l1 = d.getByLabel("Lesson 1");
    if (await l1.count()) await l1.fill("Retail media lead time is six weeks, not four.");
    await d.getByRole("button", { name: "Submit review" }).click(); await wait(page, 700);
    const open = await d.isVisible().catch(() => false);
    t.check(!open, `review submits (${open ? (await d.innerText()).slice(0, 120) : "closed"})`);
    state.reviewSent = !open;
    const txt = await mainText(t);
    t.check(txt.includes(REVIEW), "my review is in the list");
    t.check(/Submitted|Waiting|VP of Digital/i.test(txt), "it reads submitted / waiting on the VP of Digital Marketing");
    t.check(!realDateSeen(txt), "review date follows the demo clock");
  });

  await t.step("b10 Cannot decide my own review", async (page) => {
    const row = page.getByRole("button", { name: /^Open review / }).filter({ hasText: REVIEW }).first();
    const target = (await row.count()) ? row : page.getByText(REVIEW).first();
    if (await target.count()) { await target.click(); await wait(page); }
    t.check((await page.getByRole("button", { name: /^(Approve|Reject)$/ }).count()) === 0, "no Approve / Reject on my own review");
    await page.keyboard.press("Escape");
  });

  await t.step("b11 Hand-off: VP of Digital Marketing requests changes with a reason", async (page) => {
    await t.signIn(VPD);
    await t.goto("/learning?tab=reviews");
    const target = page.getByText(REVIEW).first();
    t.check((await target.count()) > 0, "VP of Digital Marketing sees the analyst's review");
    if (!(await target.count())) return;
    await target.click(); await wait(page);
    const rc = page.getByRole("button", { name: "Request changes" }).first();
    t.check((await rc.count()) > 0, "VP can request changes");
    if (await rc.count()) { await rc.click(); await confirm(page, "Request changes", REVIEW_FIX); }
    t.check(/Changes requested/i.test(await mainText(t) + (await toasts(page))), "review reads 'Changes requested'");
  });

  await t.step("b12 Back as analyst: see the reason, edit and resubmit", async (page) => {
    await t.signIn(ME);
    const bell = await bellText(page);
    t.check(/review|lesson/i.test(bell), `bell tells me the review came back (seen: ${bell.slice(0, 100)})`);
    await t.goto("/learning?tab=reviews");
    const target = page.getByText(REVIEW).first();
    if (await target.count()) { await target.click(); await wait(page); }
    const txt = await page.locator("body").innerText();
    t.check(txt.includes(REVIEW_FIX), "the VP's reason shows on my review");
    const edit = page.getByRole("button", { name: /^Edit/ }).first();
    t.check((await edit.count()) > 0, "I can edit the returned review");
    if (!(await edit.count())) return;
    await edit.click();
    const d = dlg(page); await d.waitFor({ timeout: 4000 });
    await d.locator("#review-slipped").fill("Retail media on dm started two weeks late; split by retailer: dm -14%, Rossmann -9% conversions vs plan.");
    await d.getByRole("button", { name: /Submit review|Save changes/ }).click(); await wait(page, 700);
    t.check(!(await d.isVisible().catch(() => false)), "resubmitted");
  });

  await t.step("b13 Hand-off: VP of Digital Marketing approves; analyst sees it approved", async (page) => {
    await t.signIn(VPD);
    await t.goto("/learning?tab=reviews");
    const target = page.getByText(REVIEW).first();
    if (await target.count()) { await target.click(); await wait(page); }
    const ap = page.getByRole("button", { name: "Approve", exact: true }).first();
    t.check((await ap.count()) > 0, "VP can approve the resubmitted review");
    if (await ap.count()) { await ap.click(); await wait(page, 600); }
    await t.signIn(ME);
    await t.goto("/learning?tab=reviews");
    t.check(/Approved/.test(await mainText(t)), "review reads Approved for me");
  });

  await t.step("b14 Reporting line: the Paid Media Lead sees me in their team", async (page) => {
    await t.signIn(LEAD);
    await t.goto("/access");
    const txt = await mainText(t);
    t.check(!RESTRICTED.test(txt), "Roles & access opens for a manager with reports");
    t.check(/Performance Marketing Analyst/.test(txt), "the Paid Media Lead's team lists the Performance Marketing Analyst");
    await t.signIn(ME);
  });

  await t.step("b15 Scorecard tile notice: told when a computed tile publishes, but can I open it?", async (page) => {
    await t.signIn("Head of Brand, Meridian");
    await t.goto("/scorecard?tab=tiles");
    const pub = page.getByRole("button", { name: /^Publish/ }).first();
    if (await pub.count()) { await pub.click(); await wait(page, 600); }
    await t.signIn(ME);
    const bell = await bellText(page);
    t.check(/tile/i.test(bell), `bell tells me a scorecard tile published (scorecard.ts:1305) (seen: ${bell.slice(0, 100)})`);
    await t.goto("/scorecard?tab=tiles");
    t.check(!(await isRestricted(page)), "the tile I am told about opens for me (scorecard right missing: see bug row)");
  });

  /* ---------------- c. A day in the life ---------------- */
  await t.step("c1 8:45 anomaly scan: open the anomalies on Performance", async (page) => {
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(/Anomalies/.test(txt), "anomalies card shows");
    t.check(/No deviations beyond the threshold|deviation|above|below/i.test(txt), "anomaly list or a clear 'none' message");
  });

  await t.step("c2 KPI attainment: filter to off-track KPIs and open one", async (page) => {
    const f = await pick(page, page, "Filter KPIs by status", /off|behind|risk/i);
    t.check(f.texts.length > 0, `KPI status filter opens (${f.texts.join(", ")})`);
    const kpi = page.getByRole("button", { name: /ROAS|repeat|conversion|consideration/i }).first();
    if (await kpi.count()) { await kpi.click(); await wait(page); t.check((await page.getByRole("dialog").count()) > 0, "KPI detail sheet opens"); await page.keyboard.press("Escape"); }
    else t.check(false, "a KPI row I can open (ROAS is one of my focus KPIs)");
  });

  await t.step("c3 Campaign funnel and attribution by campaign on Performance", async (page) => {
    const r = await pick(page, page, "Attribution campaign", /Silk Hair|Sparkle Dish/);
    t.check(!!r.picked, `campaign picker for attribution (${r.picked})`);
    t.check(!r.texts.some((x) => NOT_HELD.some((b) => x.includes(b))), "only my brands' campaigns offered");
    figureChecks(t, await mainText(t), "attribution by campaign");
  });

  await t.step("c4 Export results for the Paid Media Lead's Monday deck", async (page) => {
    await t.goto("/performance");
    t.check((await page.getByRole("button", { name: /Export CSV/ }).count()) > 0, "Export CSV on Performance (performance X; S10 step 23 says none)");
    await t.goto("/attribution?tab=journeys");
    const exp = page.getByRole("button", { name: /Export CSV/ }).first();
    t.check((await exp.count()) > 0, "Export CSV on attribution journeys");
    if ((await exp.count()) && (await exp.isEnabled())) {
      const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
      await exp.click();
      const file = await dl;
      t.check(!!file, "a CSV downloads");
    }
  });

  await t.step("c5 Check the Silk Hair campaign record and its results", async (page) => {
    await t.goto("/campaigns");
    const s = page.getByLabel(/^Search/).first();
    if (await s.count()) { await s.fill("Silk Hair"); await wait(page); }
    const txt = await mainText(t);
    t.check(/Silk Hair/.test(txt), "Silk Hair campaigns listed");
    t.check(!NOT_HELD.some((b) => txt.includes(b)), "no other brand's campaigns");
    t.check((await page.getByRole("button", { name: /New campaign|Create campaign/i }).count()) === 0, "no create on campaigns (V only)");
  });

  await t.step("c6 Read line spend on AdTech without being able to change it", async (page) => {
    await t.goto("/adtech?tab=budgets");
    const txt = await mainText(t);
    t.check(!RESTRICTED.test(txt), "AdTech opens (adtech V)");
    t.check(/€/.test(txt), "line spend in € (ADT-006)");
    t.check((await page.getByRole("button", { name: /^(Pause|Resume|Retry|Set up media line)/ }).count()) === 0, "no pause / retry / set-up for me");
  });

  await t.step("c7 Ask MarCom why Sparkle Dish ROAS dropped", async (page) => {
    const ask = page.getByRole("button", { name: "Ask MarCom copilot" }).first();
    if (!(await ask.count())) { t.check(false, "Ask MarCom offered"); return; }
    await ask.click();
    await page.getByLabel("Ask the MarCom copilot a question").fill("Why did Sparkle Dish ROAS fall in October, and which channel drove it under last touch vs linear?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(!NOT_HELD.some((b) => conv.includes(b)), "answer stays on my brands");
    t.check(!DOLLAR.test(conv) && !realDateSeen(conv), "answer in EUR and on the demo clock");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Cannot change the default attribution model or MMM inputs", async (page) => {
    await t.goto("/attribution?tab=models");
    t.check((await page.getByRole("button", { name: "Change default model" }).count()) === 0, "no Change default model");
    await t.goto("/attribution?tab=run");
    t.check((await page.getByRole("button", { name: /^(Run model|Save inputs|Save spend)$/ }).count()) === 0, "no Run model / Save inputs");
  });

  await t.step("d2 Cannot approve, validate or publish MMM figures", async (page) => {
    await t.goto("/attribution?tab=publish");
    t.check((await page.getByRole("button", { name: /^(Publish|Approve run|Validate for finance|Confirm)$/ }).count()) === 0, "no publish / approve / validate");
  });

  await t.step("d3 Cannot edit budgets", async (page) => {
    await t.goto("/budget");
    t.check(await isRestricted(page) || !page.url().includes("/budget"), "/budget refused (limit: Cannot edit budgets)");
  });

  await t.step("d4 Cannot see brands I do not hold, even by link", async (page) => {
    await t.goto("/performance?brand=BRD-002");
    t.check(!(await mainText(t)).includes("Glow Pure"), "Glow Pure stays hidden");
    await t.goto("/attribution?brand=BRD-003");
    t.check(!/Hearth Tea/.test(await mainText(t)), "Hearth Tea stays hidden on attribution");
  });

  await t.step("d5 Restricted pages refuse me", async (page) => {
    for (const route of ["/finance", "/approvals", "/admin", "/experiments", "/connectors"]) {
      await t.goto(route);
      t.check(await isRestricted(page) || !page.url().includes(route), `${route} is refused`);
    }
  });

  await t.step("d6 Must be able: open my five modules and file a review", async (page) => {
    for (const route of ["/attribution", "/performance", "/adtech", "/campaigns", "/learning"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
    t.check((await page.getByRole("button", { name: /New review/ }).count()) > 0 || state.reviewSent, "New review still offered");
  });
});
