// Person journey: STK-O30 "Paid Media Lead, Meridian" (app role Paid Media Manager, a structure role; brands Silk Hair
// BRD-005, Sparkle Dish BRD-001, Glow Pure BRD-002 (R19 adds Glow Pure); no Hearth Tea, no Brightwash).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-O30-paid-media-lead.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O30/plan.md. Order: a. landing and dashboard, b. workflows (S1 steps 64-67
// media lines set up by the Campaign Manager and approved or rejected here; WF-010 line budget change; PLAN-011 review of
// CHG-001 before the CMO; CHAN-010 channel split; ADT-007 pause/resume and upload retry; S3 step 22 crisis freeze on
// Hearth Tea CRI-002; performance reporting), c. a day in the life, d. permission probes.
// Rights from src/lib/orgRoles.ts:458-467: adtech VA, planning V, budget V, campaigns V, approvals VA, channels VE,
// seesBudget; default deny elsewhere (rbac.ts canSeeNav). adtech.ts: canSetUpLine CMO or Campaign Manager only;
// canSetBidRules CMO only; canReviewInvoices Executive only; canPauseLine and canRetryUpload on held brands.
import { person } from "./_lib.mjs";

const ME = "Paid Media Lead, Meridian";
const CAMPAIGN = "Campaign Manager, Meridian Marketing";
const CMO = "Chief Marketing Officer, Meridian";
const BUYER = "Media Buyer, Programmatic & Retail Media";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const KNOWN_FIGURE = /Total reach[\s\S]{0,40}654\.6|654\.6/; // known figure issue to surface if it shows on any page
const RESTRICTED = /This area is restricted/;
const HELD = ["Silk Hair", "Sparkle Dish", "Glow Pure"];
const NOT_HELD = ["Hearth Tea", "Brightwash"];
const SPARKLE = "BRD-001";

// Names used across hand-offs (S1 steps 64-66: the serum launch lines, Glow Pure India).
const LINE_OK = "Glow Pure serum paid social, India Q1";
const LINE_NO = "Glow Pure serum retail media, RT-IN-001";
const REJECT_REASON = "Hold until the serum claim CL-2026-012 is signed; resubmit after 31 Dec";
const CHANGE_REASON = "Festive Diwali weeks over-delivering on reach; add weight for the last fortnight";

const state = { okMade: false, noMade: false, changeLine: null, changeSent: false, pausedLine: null };

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await wait(page);
}
async function searchList(page, id, text) {
  const s = page.getByLabel(`Search ${id}`);
  if (await s.count()) { await s.first().fill(text); await wait(page, 300); return true; }
  return false;
}
/** Open a Radix select by its accessible name inside a scope and pick the first option matching `want` (or the first). */
async function choose(page, scope, name, want) {
  const trigger = scope.getByRole("combobox", { name }).first();
  if (!(await trigger.count())) return { picked: null, texts: [] };
  await trigger.click();
  const lb = page.getByRole("listbox").last();
  await lb.waitFor({ timeout: 4000 }).catch(() => {});
  const opts = lb.getByRole("option");
  const texts = (await opts.allInnerTexts().catch(() => [])).map((s) => s.trim());
  let idx = want ? texts.findIndex((x) => want.test(x)) : -1;
  if (idx < 0 && texts.length) idx = 0;
  if (idx >= 0) await opts.nth(idx).click();
  else await page.keyboard.press("Escape");
  await wait(page, 200);
  return { picked: idx >= 0 ? texts[idx] : null, texts };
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

/** As the Campaign Manager: AdTech > Budget set-up > Set up media line on Glow Pure. Returns the toast. */
async function setUpLine(t, page, name, buy) {
  await t.goto("/adtech?tab=budgets");
  const btn = page.getByRole("button", { name: "Set up media line" }).first();
  if (!(await btn.count())) return { offered: false };
  await btn.click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#line-name").fill(name);
  const brand = await choose(page, d, "Brand", /Glow Pure/);
  const camp = await choose(page, d, "Campaign", /serum|Lightweight|Glow Pure/i);
  const buyPick = await choose(page, d, "Buy type", buy);
  await choose(page, d, "Funding channel line", null);
  if (/Retail/.test(buyPick.picked ?? "")) await choose(page, d, "Product feed", /serum|SER/i);
  await choose(page, d, "Audience", /PS-006|serum|Glow/i);
  await d.locator("#line-start").fill("2027-01-11");
  await d.locator("#line-end").fill("2027-02-28");
  await d.locator("#line-budget").fill("18000");
  await d.getByRole("button", { name: "Save line" }).click();
  await wait(page, 700);
  const open = await d.isVisible().catch(() => false);
  const errs = open ? await d.innerText().catch(() => "") : "";
  if (open) await page.keyboard.press("Escape");
  return { offered: true, brand: brand.picked, campaign: camp.picked, buy: buyPick.picked, toast: await toasts(page), open, errs };
}

await person("STK-O30", ME, async (t) => {
  /* ---------------- a. Landing and dashboard ---------------- */
  await t.step("a1 Landing page: AdTech & paid media with paid media KPIs in EUR", async (page) => {
    const url = page.url();
    t.check(/\/adtech/.test(url), `lands on /adtech (homeRouteOf: no dashboard right, first right is adtech); got ${url}`);
    if (!/\/adtech/.test(url)) await t.goto("/adtech");
    const txt = await mainText(t);
    t.check(/AdTech & paid media/.test(txt), "page title 'AdTech & paid media'");
    for (const k of ["Media spend", "Delivery", "Conversions", "View-through share", "Lines off pace"]) t.check(txt.includes(k), `KPI tile '${k}' (adtech.ts adtechTiles)`);
    t.check(/€/.test(txt), "media spend reads in EUR (€)");
    t.check(!DOLLAR.test(txt), "no $ or USD figures");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined/Infinity");
    t.check(HELD.some((b) => txt.includes(b)), "scope or lines name a held brand (Silk Hair, Sparkle Dish, Glow Pure)");
    t.check(!KNOWN_FIGURE.test(txt), "no 'Total reach 654.6' figure on the landing page");
    t.check(/Daily monitor \(\d+ off pace\)/.test(txt), "Daily monitor tab states how many lines are off pace");
  });

  await t.step("a2 Command center /dashboard: what a Paid Media Lead gets", async (page) => {
    await t.goto("/dashboard");
    const txt = await mainText(t);
    t.check(RESTRICTED.test(txt) || !/Command center/.test(txt), "no Command center right: /dashboard is refused or sends me home (rbac default deny)");
    t.check(!KNOWN_FIGURE.test(txt), `known figure issue: 'Total reach 654.6' must not show (seen: ${(txt.match(/Total reach[^\n]*\n?[^\n]*/) || [""])[0].slice(0, 60)})`);
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("a3 Menu: only the paid media modules", async (page) => {
    await t.goto("/adtech");
    const nav = await navText(page);
    for (const k of ["AdTech", "Planning", "Budget", "Campaigns", "Approvals", "Channels"]) t.check(new RegExp(k, "i").test(nav), `menu offers ${k}`);
    for (const k of ["Social publishing", "Content studio", "Finance", "Platform admin"]) t.check(!new RegExp(k, "i").test(nav), `menu hides ${k}`);
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 S1 step 64: Campaign Manager sets up the Glow Pure paid social line, waiting for me", async (page) => {
    await t.signIn(CAMPAIGN);
    const r = await setUpLine(t, page, LINE_OK, /Social/i);
    t.check(r.offered, "Campaign Manager is offered 'Set up media line'");
    if (!r.offered) return;
    state.okMade = !r.open;
    t.check(/Glow Pure/.test(r.brand ?? ""), `brand Glow Pure offered (got ${r.brand})`);
    t.check(state.okMade, `line saved (dialog errors: ${r.errs?.slice(0, 120)})`);
    t.check(/waiting for the paid media lead/i.test(r.toast), `toast says the budget waits for the paid media lead (got ${r.toast.slice(0, 120)})`);
  });

  await t.step("b2 S1 step 65: Campaign Manager sets up the retail media line at RT-IN-001", async (page) => {
    const r = await setUpLine(t, page, LINE_NO, /Retail media/i);
    if (!r.offered) { t.check(false, "Set up media line offered"); return; }
    state.noMade = !r.open;
    t.check(state.noMade, `retail media line saved (errors: ${r.errs?.slice(0, 120)})`);
    t.check(/Retail/i.test(r.buy ?? ""), `buy type Retail media offered for Glow Pure (got ${r.buy})`);
  });

  await t.step("b3 Paid Media Lead: both lines wait on me (Budget set-up, Approvals, bell)", async (page) => {
    await t.signIn(ME);
    await t.goto("/adtech?tab=budgets");
    const txt = await mainText(t);
    t.check(/Budget set-up \(\d+ waiting\)/.test(txt), "Budget set-up tab counts waiting changes");
    if (state.okMade) t.check(txt.includes(LINE_OK), "the paid social line is listed");
    t.check((await page.getByRole("button", { name: `Approve change on ${LINE_OK}` }).count()) > 0, "Approve offered on the paid social line");
    t.check(/Requested by Campaign Manager, Meridian Marketing/.test(txt), "the request names its requester");
    t.check(!DOLLAR.test(txt) && !BAD_VALUE.test(txt), "budgets read without $ or NaN");
    await t.goto("/approvals");
    const ap = await mainText(t);
    t.check(/Media line budget changes/.test(ap), "Approvals shows 'Media line budget changes' (WF-010 step 3)");
    t.check(ap.includes(LINE_OK) || ap.includes("Glow Pure"), "the Glow Pure line is in my approvals");
    const bell = await bellText(page);
    t.check(/Glow Pure|media line|budget/i.test(bell), "a notification tells me a media line waits (S1 step 64 'product gap: no notification')");
  });

  await t.step("b4 S1 step 66: approve the paid social line", async (page) => {
    await t.goto("/adtech?tab=budgets");
    await searchList(page, "adtech-budgets", "Glow Pure serum");
    const btn = page.getByRole("button", { name: `Approve change on ${LINE_OK}` }).first();
    if (!(await btn.count())) { t.check(false, "Approve button for the paid social line"); return; }
    await btn.click();
    await confirm(page, "Approve", "Within the Q1 serum booking; go");
    const txt = (await toasts(page)) + (await mainText(t));
    t.check(/approved/i.test(txt), "toast or row confirms approval");
    t.check(/Decided by Paid Media Lead, Meridian/.test(txt), "row reads 'Decided by Paid Media Lead, Meridian, ...: approved' (ADT-002)");
  });

  await t.step("b5 S1 step 66 reject path (E6): reject the retail media line with a reason", async (page) => {
    const btn = page.getByRole("button", { name: `Reject change on ${LINE_NO}` }).first();
    if (!(await btn.count())) { t.check(false, "Reject button for the retail media line"); return; }
    await btn.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    const verb = d.getByRole("button", { name: "Reject", exact: true });
    if (await verb.isEnabled().catch(() => false)) { await verb.click({ timeout: 3000 }).catch(() => {}); await wait(page, 300); }
    t.check(await d.isVisible().catch(() => false), "reject without a reason is refused (reasonRequired)");
    await confirm(page, "Reject", REJECT_REASON);
    const txt = await mainText(t);
    t.check(txt.includes(REJECT_REASON), "rejection reason shown on the row");
  });

  await t.step("b6 Hand-off: Campaign Manager sees the decisions; Media Buyer sees the approved line", async (page) => {
    await t.signIn(CAMPAIGN);
    await t.goto("/adtech?tab=budgets");
    const txt = await mainText(t);
    t.check(/rejected: Hold until the serum claim/.test(txt), "Campaign Manager reads the rejection and its reason");
    const bell = await bellText(page);
    t.check(/Paid Media Lead|approved|rejected/i.test(bell), "Campaign Manager is told of my decisions");
    await t.signIn(BUYER);
    await t.goto("/adtech?tab=budgets");
    const b = await mainText(t);
    t.check(b.includes(LINE_OK) || !(await isRestricted(page)), "Media Buyer (Glow Pure holder) sees the approved line (S1 step 67)");
  });

  await t.step("b7 WF-010: a line budget change on a running line waits on me; approve it in Approvals", async (page) => {
    await t.signIn(CAMPAIGN);
    await t.goto("/adtech?tab=budgets");
    await searchList(page, "adtech-budgets", "Sparkle Dish");
    const btn = page.getByRole("button", { name: /^Change budget on / }).first();
    if (!(await btn.count())) { t.check(false, "Campaign Manager is offered 'Change budget' on a Sparkle Dish line"); return; }
    state.changeLine = ((await btn.getAttribute("aria-label")) ?? "").replace(/^Change budget on /, "");
    await btn.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    const cur = Number(((await d.innerText()).match(/[\d.,]{3,}/) || ["0"])[0].replace(/[^\d.]/g, "")) || 20000;
    await d.locator("#change-amount").fill(String(Math.round(cur * 1.1)));
    await d.locator("#change-reason").fill(CHANGE_REASON);
    await d.getByRole("button", { name: /Send for approval|Change budget/ }).click();
    await wait(page, 600);
    const tt = await toasts(page);
    state.changeSent = /paid media lead/i.test(tt);
    t.check(state.changeSent, `toast 'Sent to the paid media lead for approval.' (got ${tt.slice(0, 100)})`);
    await t.signIn(ME);
    await t.goto("/approvals");
    const ap = await mainText(t);
    t.check(ap.includes(CHANGE_REASON), "the change and its reason are in my Approvals");
    const approve = page.getByRole("button", { name: `Approve the budget change on ${state.changeLine}` }).first();
    if (!(await approve.count())) { t.check(false, "Approve offered on the budget change"); return; }
    await approve.click();
    await confirm(page, "Approve", "");
    t.check(/approved|gets/i.test(await toasts(page)) || !(await mainText(t)).includes(CHANGE_REASON), "the change leaves my queue as approved");
  });

  await t.step("b8 PLAN-011: review CHG-001 (media weight) before the CMO", async (page) => {
    await t.goto("/planning?tab=plan");
    const r = page.getByRole("row").filter({ hasText: "CHG-001" }).first();
    if (!(await r.count())) { t.check(false, "CHG-001 listed on Planning > Annual plan"); return; }
    const rt = await r.innerText();
    t.check(/Reviewer: Paid Media Lead, Meridian/.test(rt), "CHG-001 names me as reviewer");
    const pass = r.getByRole("button", { name: "Pass to approver" });
    t.check((await pass.count()) > 0, "'Pass to approver' offered to me");
    if (!(await pass.count())) return;
    await pass.click();
    await confirm(page, "Approve", "Weight fits the Q4 flighting; over to the CMO"); // PlanningPage.tsx:1737 verb
    const tt = await toasts(page);
    t.check(/CHG-001 reviewed: waiting for Chief Marketing Officer, Meridian/.test(tt), `toast 'CHG-001 reviewed: waiting for the CMO' (got ${tt.slice(0, 100)})`);
    await t.signIn(CMO);
    await t.goto("/planning?tab=plan");
    const c = page.getByRole("row").filter({ hasText: "CHG-001" }).first();
    t.check((await c.getByRole("button", { name: "Approve" }).count()) > 0, "the CMO can now approve CHG-001");
    await t.signIn(ME);
  });

  await t.step("b9 CHAN-010: change the channel split on Paid and organic social (Sparkle Dish)", async (page) => {
    await t.goto(`/channels?tab=split&brand=${SPARKLE}`);
    const btn = page.getByRole("button", { name: "Edit split for Paid and organic social" }).first();
    t.check((await btn.count()) > 0, "Edit split offered on Paid and organic social");
    if (!(await btn.count())) return;
    await btn.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#split-brand").fill("45");
    await d.locator("#split-performance").fill("45");
    await d.locator("#split-test").fill("10");
    await d.getByRole("button", { name: "Save split" }).click();
    await wait(page, 500);
    const tt = await toasts(page);
    t.check(/Split saved for Paid and organic social/.test(tt), `toast 'Split saved for ...' (got ${tt.slice(0, 80)})`);
    const txt = await mainText(t);
    t.check(/45/.test(txt) && !BAD_VALUE.test(txt), "new shares show with no NaN");
  });

  await t.step("b10 ADT-007: pause a running line with a reason, then resume it", async (page) => {
    await t.goto("/adtech?tab=monitor");
    const btn = page.getByRole("button", { name: /^Pause / }).first();
    t.check((await btn.count()) > 0, "Pause offered on a line of my brands");
    if (!(await btn.count())) return;
    state.pausedLine = ((await btn.getAttribute("aria-label")) ?? "").replace(/^Pause /, "");
    await btn.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/stops delivering/.test(await d.innerText()), "confirm says the line stops delivering, with its daily cap");
    await confirm(page, "Pause", "Creative fatigue: CTR down 40% week on week");
    t.check(/paused/i.test(await toasts(page)), "toast says paused");
    const res = page.getByRole("button", { name: `Resume ${state.pausedLine}` }).first();
    t.check((await res.count()) > 0, "Resume offered on the paused line");
    if (await res.count()) { await res.click(); await wait(page); t.check(/resumed/i.test(await toasts(page)), "toast says resumed"); }
  });

  await t.step("b11 Audience sync: retry a failed upload, no new upload", async (page) => {
    await t.goto("/adtech?tab=audiences");
    const txt = await mainText(t);
    t.check(!BAD_VALUE.test(txt), "audience sync reads cleanly");
    const retry = page.getByRole("button", { name: /^Retry / }).first();
    t.check((await page.getByRole("button", { name: /^Upload / }).count()) === 0, "no 'Upload' offered (ADT-007: retry only)");
    if (await retry.count()) {
      await retry.click();
      await wait(page, 500);
      t.check((await toasts(page)).length > 0, "retry gives feedback");
    } else t.check(!/\bFailed\b/.test(txt), "a Failed upload on my brands offers Retry");
  });

  await t.step("b12 S3 step 22: Hearth Tea crisis CRI-002 freezes paid lines", async (page) => {
    await t.goto("/adtech?tab=monitor");
    await searchList(page, "adtech-monitor", "Hearth Tea");
    const mine = await mainText(t);
    t.check(/Hearth Tea/.test(mine), "S3 step 22 names the Paid Media Manager to pause each Hearth Tea ad line: I can see Hearth Tea lines (I hold no Hearth Tea)");
    t.check((await page.getByRole("button", { name: /^Pause .*Hearth Tea/i }).count()) > 0, "Pause offered on a Hearth Tea line to me");
    await t.signIn(CMO);
    await t.goto("/adtech?tab=monitor");
    await searchList(page, "adtech-monitor", "Hearth Tea");
    const cmo = await mainText(t);
    t.check(/Hearth Tea/.test(cmo), "CMO sees Hearth Tea lines");
    t.check(/Frozen/.test(cmo), "Hearth Tea lines that lead with the claim read 'Frozen' during CRI-002 (R08)");
    await t.goto("/adtech?tab=budgets");
    await searchList(page, "adtech-budgets", "Hearth Tea");
    const blk = await page.locator('[data-testid="start-blocker"]').allInnerTexts().catch(() => []);
    t.check(blk.length === 0 || blk.some((b) => /freez|frozen|CRI-002|crisis|incident/i.test(b)), `a Hearth Tea draft line says the freeze keeps it from starting (got: ${blk.slice(0, 2).join(" / ").slice(0, 120)})`);
    await t.signIn(ME);
  });

  await t.step("b13 Performance reporting: conversions, spend vs plan, and the Performance page", async (page) => {
    await t.goto("/adtech?tab=conversions");
    const txt = await mainText(t);
    t.check(/Conversion return/.test(txt), "Conversion return tab opens");
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "conversions read with no NaN or $");
    await t.goto("/performance");
    const perf = await mainText(t);
    t.check(!RESTRICTED.test(perf), "a paid media lead reads paid performance (CPA, ROAS) on /performance (orgRoles gives none: see bug row)");
    t.check(!KNOWN_FIGURE.test(perf), "no 'Total reach 654.6' on /performance");
  });

  /* ---------------- c. A day in the life ---------------- */
  await t.step("c1 9:00 pacing check: open the most off-pace line", async (page) => {
    await t.goto("/adtech?tab=monitor");
    const open = page.getByRole("button", { name: /^Open details of / }).first();
    t.check((await open.count()) > 0, "each line has an open-details action");
    if (!(await open.count())) return;
    await open.click();
    await wait(page);
    const sheet = await dlg(page).innerText().catch(() => "");
    t.check(/€|₹|£|R\$/.test(sheet) && !BAD_VALUE.test(sheet), "line detail shows spend in money, no NaN");
    t.check(/flight|Flight|pace|Pace/.test(sheet), "line detail shows flight dates or pacing");
    await page.keyboard.press("Escape");
  });

  await t.step("c2 Budget pacing in EUR on /budget", async (page) => {
    await t.goto("/budget");
    const txt = await mainText(t);
    t.check(!RESTRICTED.test(txt), "budget page opens (budget V, seesBudget)");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget reads in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!KNOWN_FIGURE.test(txt), "no 'Total reach 654.6'");
  });

  await t.step("c3 Find the Glow Pure serum campaign and its flighting", async (page) => {
    await t.goto("/campaigns");
    const txt = await mainText(t);
    t.check(/Glow Pure/.test(txt), "Glow Pure campaigns listed");
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "campaign list clean (no NaN, no $)");
    t.check((await page.getByRole("button", { name: /New campaign/i }).count()) === 0, "no 'New campaign' (campaigns V)");
  });

  await t.step("c4 Frequency caps and bid strategy check", async (page) => {
    await t.goto("/adtech?tab=bids");
    const txt = await mainText(t);
    t.check(/frequency|Frequency/.test(txt), "frequency caps listed");
    t.check(!BAD_VALUE.test(txt), "no NaN in bids");
  });

  await t.step("c5 Supplier invoices above tolerance on my brands", async (page) => {
    await t.goto("/adtech?tab=invoices");
    const txt = await mainText(t);
    t.check(/INV|Invoice|invoice/.test(txt), "invoices listed");
    t.check(!BAD_VALUE.test(txt) && !DOLLAR.test(txt), "invoice amounts clean");
  });

  await t.step("c6 Export the pacing report for the weekly agency call", async (page) => {
    await t.goto("/adtech?tab=monitor");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered on the Daily monitor (a paid media lead shares pacing weekly; orgRoles gives no X)");
  });

  await t.step("c7 Ask MarCom which lines are under-pacing", async (page) => {
    const ask = page.getByRole("button", { name: "Ask MarCom copilot" }).first();
    if (!(await ask.count())) { t.check(false, "Ask MarCom offered"); return; }
    await ask.click();
    const box = page.getByLabel("Ask the MarCom copilot a question");
    await box.fill("Which of my paid media lines are off pace this week, and by how much in EUR?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(!/Hearth Tea|Brightwash/.test(conv), "answer stays on my brands");
    t.check(!DOLLAR.test(conv), "answer uses EUR or local currency, not $");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Cannot set up a media line (S1 step 64 product gap)", async (page) => {
    await t.goto("/adtech?tab=budgets");
    t.check((await page.getByRole("button", { name: "Set up media line" }).count()) === 0, "no 'Set up media line' (canSetUpLine: CMO or Campaign Manager)");
    t.check((await page.getByRole("button", { name: /^Change budget on / }).count()) === 0, "no 'Change budget' (cannot move budget)");
  });

  await t.step("d2 Cannot touch bids, caps or program rules", async (page) => {
    await t.goto("/adtech?tab=monitor");
    t.check((await page.getByRole("button", { name: "Controls", exact: true }).count()) === 0, "no Controls on lines (bids/caps are the Media Buyer's)");
    await t.goto("/adtech?tab=bids");
    t.check((await page.getByRole("button", { name: /^Edit rules for / }).count()) === 0, "no 'Edit rules for' (canSetBidRules: CMO)");
  });

  await t.step("d3 Cannot clear supplier invoices", async (page) => {
    await t.goto("/adtech?tab=invoices");
    t.check((await page.getByRole("button", { name: /^Mark .* reviewed$/ }).count()) === 0, "no 'Reviewed' on invoices (finance reviews)");
    t.check((await page.getByRole("button", { name: /^Query / }).count()) === 0, "no 'Query' on invoices");
  });

  await t.step("d4 Cannot see brands I do not hold", async (page) => {
    await t.goto("/adtech?tab=monitor");
    const txt = await mainText(t);
    for (const b of NOT_HELD) t.check(!txt.includes(b), `no ${b} lines on my monitor`);
  });

  await t.step("d5 Channel split only on paid lines; no budget approval above the limit", async (page) => {
    await t.goto(`/channels?tab=split&brand=${SPARKLE}`);
    t.check((await page.getByRole("button", { name: "Edit split for Corporate web" }).count()) === 0, "no Edit split on Corporate web (CHAN-010 paid lines only)");
    t.check((await page.getByRole("button", { name: /^Approve budget for / }).count()) === 0, "no 'Approve budget for' a channel");
  });

  await t.step("d6 Planning is read-only: no new request, no decision on CHG-002", async (page) => {
    await t.goto("/planning?tab=intake");
    t.check((await page.getByRole("button", { name: /New request/ }).count()) === 0, "no 'New request' (planning V)");
    await t.goto("/planning?tab=plan");
    const r = page.getByRole("row").filter({ hasText: "CHG-002" }).first();
    t.check((await r.getByRole("button", { name: /Approve|Pass to approver/ }).count()) === 0, "no decision on CHG-002 (no media booked, CMO decides)");
  });

  await t.step("d7 Restricted pages refuse me", async (page) => {
    for (const route of ["/finance", "/social", "/admin", "/content"]) {
      await t.goto(route);
      t.check(await isRestricted(page) || !page.url().includes(route), `${route} is refused`);
    }
  });

  await t.step("d8 Must be able: decide a waiting change and pause on my brands", async (page) => {
    await t.goto("/approvals");
    const txt = await mainText(t);
    t.check(!RESTRICTED.test(txt), "Approvals opens (approvals VA)");
    await t.goto("/adtech?tab=monitor");
    t.check((await page.getByRole("button", { name: /^(Pause|Resume) / }).count()) > 0, "Pause/Resume still offered on my lines");
  });
});
