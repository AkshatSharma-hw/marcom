// Person journey: STK-O03 "VP of Digital Marketing, Meridian" (app role VP of Digital Marketing, a structure role reporting
// to the CMO; all five brands BRD-001 Sparkle Dish, BRD-002 Glow Pure, BRD-003 Hearth Tea, BRD-004 Brightwash, BRD-005 Silk Hair).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-O03-vp-digital.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O03/plan.md. Order: a. home and menu, b. workflows (S7 steps 4-7 channel lines
// and budget split on Brightwash; WF-009 social posts routed from the Social Media Manager; S13 retail media budget change;
// web entries in review; S7 steps 59-70 monthly read; S10 steps 20, 21, 65 measurement; S13 step 47 e-commerce read),
// c. a day in the life, d. permission probes. Not repeated here: STK-011 b10 (VP decides owner-raised integration changes)
// and STK-O30's Paid Media Lead flows (media line set-up, pause/resume, audience retry).
// Rights from src/lib/orgRoles.ts:141-153: VP_READS (strategy, planning, stp, architecture, programs V), channels VA, dxp VA,
// social VA, adtech VA, attribution V, listening V, campaigns V, execution V, budget V, performance V, scorecard V,
// approvals VA, approvalgov V, aicontext VA, companydata V, commerce V, all with X; seesBudget. Default deny elsewhere,
// so no dashboard, audiences, journeys, personalization or privacy. Home: homes.ts:302 route /strategy with five drivers.
// channels.ts: canApprove (lines) yes; canApproveAboveLimit and canSetReserveLimit CMO only; no line edit.
// adtech.ts: canDecideBudget yes; canSetUpLine, canPauseLine, canSetBidRules, canUploadAudience no.
// dxp.ts:533-541: an approver moves In review to Approved or back to Draft; no create, no publish.
import { person } from "./_lib.mjs";

const ME = "VP of Digital Marketing, Meridian";
const SMM = "Social Media Manager, Meridian";
const CAMPAIGN = "Campaign Manager, Meridian Marketing";
const BM_HC = "Brand Manager, Home Care";
const CONTENT_LEAD = "Content Lead, Enterprise Marketing";
const CMO = "Chief Marketing Officer, Meridian";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const KNOWN_FIGURE = /Total reach[\s\S]{0,40}654\.6|654\.6/; // known figure issue to surface if it shows on any page
const RESTRICTED = /This area is restricted/;
const BRANDS = ["Sparkle Dish", "Glow Pure", "Hearth Tea", "Brightwash", "Silk Hair"];
const BRIGHTWASH = "BRD-004";

// Two Silk Hair posts from the Social Media Manager (WF-009): one approved, one sent back with a note.
const POST_OK = "Silk Hair night repair: 3 nights to softer ends. Tell us your routine #SilkHairNights";
const POST_BACK = "Silk Hair serum giveaway this weekend, comment to win a full-size bottle";
const POST_NOTE = "Giveaway needs the #ad tag and the T&Cs link; resend once Claims Counsel has seen it";
const CHANGE_UP = "Brightwash Diwali retail media over-delivering on basket value; add weight for the last fortnight";
const CHANGE_DOWN = "Pull weight from this line into the Amazon sponsored products line for November";
const REJECT_REASON = "No new weight before the October read is in; resubmit after 30 Nov";
const SEND_BACK_ENTRY = "Title promises a wash count we have not substantiated; change it before review";

const state = { postsSent: 0, approvedPost: false, lineApproved: null, changeLines: [], entryApproved: null };

/* ---------------- small helpers ---------------- */
const dlg = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toasts = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");
const mainText = async (t) => (await t.text()) || (await t.page.locator("body").innerText().catch(() => ""));
const isRestricted = async (page) => (await page.getByText("This area is restricted").count()) > 0;
const brandsNamed = (txt) => BRANDS.filter((b) => txt.includes(b));
const short = (s, n = 90) => String(s ?? "").replace(/\s+/g, " ").slice(0, n);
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
const driver = async (page, key) => page.locator(`[data-driver="${key}"]`).first().innerText().catch(() => "");

/** As the Social Media Manager: compose a Silk Hair post and send it for approval. Returns the toast. */
async function sendPost(t, page, copy) {
  await t.goto("/social?tab=composer");
  const scope = page.locator("main");
  await choose(page, scope, "Account", /silk/i);
  await page.locator("#post-copy").fill(copy);
  if (await page.locator("#post-date").count()) await page.locator("#post-date").fill("2026-11-12");
  if (await page.locator("#post-time").count()) await page.locator("#post-time").fill("10:00");
  const send = page.getByRole("button", { name: "Send for approval" });
  if (!(await send.count())) return { offered: false, toast: "" };
  await send.click();
  await wait(page, 600);
  let tt = await toasts(page);
  // Media may be required for the channel: tick the first offered asset and try again.
  if (!/Sent for approval/.test(tt) && (await page.getByTestId("media-picker").count())) {
    const box = page.getByTestId("media-picker").getByRole("checkbox").first();
    if (await box.count()) await box.check().catch(() => box.click());
    await send.click().catch(() => {});
    await wait(page, 600);
    tt = await toasts(page);
  }
  return { offered: true, toast: tt };
}

/** As the Campaign Manager: raise a budget change on a Brightwash media line. Returns the line name and toast. */
async function raiseChange(t, page, skip, reason, factor) {
  await t.goto("/adtech?tab=budgets");
  await searchList(page, "adtech-budgets", "Brightwash");
  const btns = page.getByRole("button", { name: /^Change budget on / });
  const n = await btns.count();
  for (let i = 0; i < n; i++) {
    const line = ((await btns.nth(i).getAttribute("aria-label")) ?? "").replace(/^Change budget on /, "");
    if (skip.includes(line)) continue;
    await btns.nth(i).click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    const cur = Number(((await d.innerText()).match(/[\d.,]{4,}/) || ["0"])[0].replace(/[^\d.]/g, "")) || 20000;
    await d.locator("#change-amount").fill(String(Math.round(cur * factor)));
    await d.locator("#change-reason").fill(reason);
    await d.getByRole("button", { name: /Send for approval|Change budget/ }).click();
    await wait(page, 600);
    if (await d.isVisible().catch(() => false)) { await page.keyboard.press("Escape"); continue; } // refused (e.g. over the line maximum)
    return { line, toast: await toasts(page) };
  }
  return { line: null, toast: "" };
}

await person("STK-O03", ME, async (t) => {
  const { page } = t;

  /* ================= a. Home and menu ================= */
  await t.step("a1 Sign-in lands on Strategy & goals with the VP of Digital drivers; /dashboard is not mine", async () => {
    const landed = page.url();
    t.check(/\/strategy/.test(landed), `sign-in lands on /strategy (homes.ts:302), got ${landed.replace(/^https?:\/\/[^/]+/, "")}`);
    await t.goto("/dashboard");
    t.check((await isRestricted(page)) || !/\/dashboard/.test(page.url()), "/dashboard is restricted or redirects (no dashboard right in orgRoles.ts:141-153)");
    t.check(!KNOWN_FIGURE.test(await mainText(t)), 'known figure issue "Total reach 654.6" not shown on /dashboard');
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    for (const k of ["Media spend vs plan", "Conversions and cost per conversion", "Share of search", "Content entries live / waiting on review", "Social posts awaiting approval"])
      t.check(tiles.includes(k), `driver tile "${k}"`);
    t.check(!BAD_VALUE.test(tiles), "no NaN/undefined in the driver tiles");
  });

  await t.step("a2 Home figures are Meridian's digital numbers in EUR", async () => {
    const spend = await driver(page, "mediaSpendVsPlan");
    t.check(/\d+\s?%/.test(spend) && /spent of/.test(spend) && /€|EUR/.test(spend), `media spend vs plan reads a % and EUR spent of expected (${short(spend)})`);
    const cpc = await driver(page, "costPerConversion");
    t.check(/\d/.test(cpc) && /per conversion/.test(cpc) && /€|EUR/.test(cpc), `conversions with a EUR cost per conversion (${short(cpc)})`);
    const dxp = await driver(page, "dxpEntries");
    t.check(/\d+\s*\/\s*\d+/.test(dxp) && /live/.test(dxp), `web entries "live / in review" (${short(dxp)})`);
    const sos = await driver(page, "shareOfSearch");
    t.check(/\d/.test(sos), `share of search shows a figure (homeDrivers.ts:394 NOT_HELD gives none) (${short(sos)})`);
    const txt = await mainText(t);
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined on my home");
    t.check(!KNOWN_FIGURE.test(txt), 'known figure issue "Total reach 654.6" not on my home');
  });

  await t.step("a3 Home is the VP of Digital's, not a generic or brand one", async () => {
    const txt = await mainText(t);
    const chip = await page.getByRole("button", { name: /^Signed in as / }).first().innerText().catch(() => "");
    t.check(/VP of Digital Marketing/.test(chip + txt), 'title "VP of Digital Marketing" shown');
    t.check(!/Waiting for my signature|Brands without a complete card|Numeric distribution/.test(txt), "no VP of Brand / VP of Retail tiles");
    t.check(!/Avg engagement rate|Preorders/.test(txt), "no generic campaign-operations tiles");
    // Scenario book S7 dashboard row: spend vs plan by line, lines off pace, KPI-004 vs target, share of voice, consent coverage.
    t.check(/off pace/i.test(txt), "lines off pace named on my home (S7 dashboard row)");
    t.check(/consent coverage|share of voice/i.test(txt), "consent coverage or share of voice on my home (S7, S10 dashboard rows)");
  });

  await t.step("a4 Menu shows the digital modules and nothing of finance, admin or privacy", async () => {
    const nav = await navText(page);
    for (const m of ["Channel", "Headless content", "Social publishing", "AdTech", "Attribution", "Listening", "Commerce", "Approvals"])
      t.check(new RegExp(m, "i").test(nav), `menu has ${m}`);
    for (const m of ["Finance", "Admin", "Privacy", "Integrations"])
      t.check(!new RegExp(`\\b${m}\\b`).test(nav), `menu has no ${m}`);
  });

  /* ================= b. Workflows ================= */

  // WF-009 / S7: the Social Media Manager reports to me, so posts they send for approval come to me.
  await t.step("b1 Social Media Manager sends two Silk Hair posts for approval; they route to me", async () => {
    await t.signIn(SMM);
    for (const copy of [POST_OK, POST_BACK]) {
      const r = await sendPost(t, page, copy);
      if (!t.check(r.offered, "Send for approval offered to the Social Media Manager")) return;
      const ok = /Sent for approval to the VP of Digital Marketing/.test(r.toast);
      if (ok) state.postsSent++;
      t.check(ok, `toast "Sent for approval to the VP of Digital Marketing." (got ${short(r.toast, 100)})`);
    }
  });

  await t.step("b2 Both posts wait on me: home tile, bell and Approvals", async () => {
    await t.signIn(ME);
    await t.goto("/strategy");
    const tile = await driver(page, "postsAwaitingMyApproval");
    t.check(/\b2\b/.test(tile) || Number((tile.match(/\d+/) || ["0"])[0]) >= state.postsSent, `"Social posts awaiting approval" counts the ${state.postsSent} sent (${short(tile)})`);
    const bell = await bellText(page);
    t.check(/post/i.test(bell), `bell tells me posts wait (${short(bell, 80)})`);
    await t.goto("/approvals");
    const txt = await mainText(t);
    t.check(txt.includes("From your team"), '"From your team" card in Approvals');
    t.check(txt.includes(POST_OK.slice(0, 30)) && txt.includes(POST_BACK.slice(0, 30)), "both post texts listed in my queue");
  });

  await t.step("b3 Approve the night-repair post (WF-009 approve path)", async () => {
    const row = page.locator("li", { hasText: POST_OK.slice(0, 30) }).first();
    const btn = row.getByRole("button", { name: /^Approve SPO-/ }).first();
    if (!t.check(await btn.count(), "Approve offered on the night-repair post")) return;
    await btn.click();
    await confirm(page, "Approve", "");
    t.check(!(await mainText(t)).includes(POST_OK.slice(0, 30)) || /approved/i.test(await toasts(page)), "post leaves my queue as approved");
    state.approvedPost = true;
  });

  await t.step("b4 Request changes on the giveaway post with a note (send-back path)", async () => {
    const row = page.locator("li", { hasText: POST_BACK.slice(0, 30) }).first();
    const btn = row.getByRole("button", { name: /^Request changes SPO-/ }).first();
    if (!t.check(await btn.count(), "Request changes offered on the giveaway post")) return;
    await btn.click();
    // An empty note must be refused first.
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Request changes", exact: true }).click();
    await wait(page, 300);
    t.check(await d.isVisible().catch(() => false), "an empty note is refused (dialog stays open)");
    await confirm(page, "Request changes", POST_NOTE);
    t.check(!(await mainText(t)).includes(POST_BACK.slice(0, 30)), "giveaway post leaves my queue");
  });

  await t.step("b5 Social Media Manager sees both decisions and can publish the approved post", async () => {
    await t.signIn(SMM);
    const bell = await bellText(page);
    t.check(/approved/i.test(bell), `bell: post approved (${short(bell, 100)})`);
    t.check(bell.includes(POST_NOTE.slice(0, 25)) || /needs changes/i.test(bell), "bell: changes requested with my note");
    await t.goto("/social?tab=calendar");
    await tab(page, "List");
    await searchList(page, "social-posts", "night repair");
    const open = page.locator("tr", { hasText: "night repair" }).first().getByRole("button").last();
    if (!t.check(await open.count(), "approved post in the Social Media Manager's list")) return;
    await open.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 }).catch(() => {});
    t.check((await d.getByRole("button", { name: "Publish post" }).count()) > 0, "Publish post offered on the approved post (publishBlock: approved only)");
    await page.keyboard.press("Escape");
  });

  // S7 steps 4-5 (E1 reject gap), on Brightwash.
  await t.step("b6 S7 step 4-5: read the Brightwash channel lines and approve one", async () => {
    await t.signIn(ME);
    await t.goto(`/channels?tab=lines&brand=${BRIGHTWASH}`);
    t.check(!(await isRestricted(page)), "Channel strategy opens");
    const txt = await mainText(t);
    t.check(/Brightwash/.test(txt) && /Hypothesis|Persona|Weight|Criteria/i.test(txt), "Brightwash lines with persona, criteria and weight");
    const rows = page.locator("table tbody tr");
    const n = Math.min(await rows.count(), 12);
    for (let i = 0; i < n && !state.lineApproved; i++) {
      const r = rows.nth(i);
      if (!/Draft/.test(await r.innerText())) continue;
      const name = (await r.getByRole("button").first().innerText().catch(() => "")).trim();
      await r.getByRole("button").first().click();
      const d = dlg(page);
      await d.waitFor({ timeout: 4000 }).catch(() => {});
      const approve = d.getByRole("button", { name: "Approve line" });
      if ((await approve.count()) && (await approve.isEnabled())) {
        t.check((await d.getByRole("button", { name: /^(Reject|Request changes|Send back)/ }).count()) > 0, "a Reject / Request changes with a reason is offered beside Approve line (S7 E1, 5a)");
        t.check((await d.getByRole("button", { name: "Save line" }).count()) === 0, "no Save line for me (channels VA, no E)");
        await approve.click();
        await wait(page, 500);
        state.lineApproved = name;
        t.check(/Channel line approved/.test(await toasts(page)), 'toast "Channel line approved"');
      } else {
        await page.keyboard.press("Escape");
        await wait(page, 200);
      }
    }
    t.check(state.lineApproved, `found an approvable Draft line on Brightwash (blockers like "no budget" stop the rest)`);
  });

  await t.step("b7 Hand-off: Brand Manager, Home Care sees the line approved; I reopen it", async () => {
    if (!state.lineApproved) return void t.check(false, "needs b6");
    await t.signIn(BM_HC);
    await t.goto(`/channels?tab=lines&brand=${BRIGHTWASH}`);
    const row = page.locator("tr", { hasText: state.lineApproved }).filter({ hasText: "Approved" });
    t.check((await row.count()) > 0, `Brand Manager sees ${state.lineApproved} as Approved`);
    await t.signIn(ME);
    await t.goto(`/channels?tab=lines&brand=${BRIGHTWASH}`);
    await page.locator("tr", { hasText: state.lineApproved }).filter({ hasText: "Approved" }).first().getByRole("button").first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 }).catch(() => {});
    const reopen = d.getByRole("button", { name: "Reopen line" });
    if (!t.check(await reopen.count(), "Reopen line offered on an approved line")) return;
    await reopen.click();
    await wait(page, 500);
    t.check(/reopened/i.test(await toasts(page)), 'toast "Channel line reopened"');
  });

  // S7 steps 6-7 and E2; CHAN-001, CHAN-009.
  await t.step("b8 S7 step 7: read the Brightwash budget split; above-limit rows wait on the CMO", async () => {
    await t.goto(`/channels?tab=split&brand=${BRIGHTWASH}`);
    const txt = await mainText(t);
    t.check(/€|EUR/.test(txt) && !DOLLAR.test(txt), "split amounts in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in the split");
    const label = await page.getByRole("tab", { name: /^Budget split/ }).first().innerText().catch(() => "");
    t.check(!/to approve/.test(label), `split tab does not say "to approve" for me (${short(label, 60)})`);
    t.check((await page.getByRole("button", { name: /^Approve budget for / }).count()) === 0, "no Approve budget above the reserve limit (CMO only)");
    t.check((await page.getByRole("button", { name: "Save limit" }).count()) === 0, "no Save limit (only the CMO sets the reserve limit)");
    t.check(/Waiting on|Within limit|Not needed/i.test(txt), "each channel says whether it waits on an approver");
    t.check(/Approve|Reject|Send back/.test(await page.locator("main").getByRole("button").allInnerTexts().then((a) => a.join(" ")).catch(() => "")),
      "a split decision (approve or return with a reason) is offered to me (S7 step 7, E2)");
  });

  await t.step("b9 Hand-off: the CMO is the one offered the above-limit sign-off", async () => {
    await t.signIn(CMO);
    await t.goto(`/channels?tab=split&brand=${BRIGHTWASH}`);
    const waiting = /Needs approver/.test(await mainText(t));
    t.check(!waiting || (await page.getByRole("button", { name: /^Approve budget for / }).count()) > 0, "CMO sees Approve budget on above-limit rows");
    t.check((await page.getByRole("button", { name: "Save limit" }).count()) > 0, "CMO sees Save limit");
  });

  // S13: retail media budget changes wait on the Paid Media Manager, VP of Digital or CMO. On Brightwash the Paid Media Lead
  // holds no brand, so I am the decider. Approve one, reject one with a reason.
  await t.step("b10 Campaign Manager raises two Brightwash media budget changes", async () => {
    await t.signIn(CAMPAIGN);
    const a = await raiseChange(t, page, [], CHANGE_UP, 1.1);
    const b = await raiseChange(t, page, [a.line ?? ""], CHANGE_DOWN, 0.9);
    state.changeLines = [a.line, b.line].filter(Boolean);
    t.check(state.changeLines.length === 2, `two Brightwash lines got a change (${state.changeLines.join(", ")})`);
    t.check(!/paid media lead/i.test(a.toast + b.toast), `toast names who decides a Brightwash change, not "the paid media lead" who holds no Brightwash (${short(a.toast, 80)})`);
  });

  await t.step("b11 I approve one change and reject the other with a reason (Budget set-up)", async () => {
    if (state.changeLines.length < 2) return void t.check(false, "needs b10");
    await t.signIn(ME);
    await t.goto("/adtech?tab=budgets");
    const label = await page.getByRole("tab", { name: /^Budget set-up/ }).first().innerText().catch(() => "");
    t.check(/waiting/.test(label), `Budget set-up tab counts changes waiting (${short(label, 50)})`);
    const [up, down] = state.changeLines;
    const ap = page.getByRole("button", { name: `Approve change on ${up}` }).first();
    if (t.check(await ap.count(), `Approve offered on ${up}`)) {
      await ap.click();
      await confirm(page, "Approve", "");
      t.check(/Budget change approved/.test(await toasts(page)), 'toast "Budget change approved"');
    }
    const rj = page.getByRole("button", { name: `Reject change on ${down}` }).first();
    if (t.check(await rj.count(), `Reject offered on ${down}`)) {
      await rj.click();
      const d = dlg(page);
      await d.waitFor({ timeout: 4000 });
      await d.getByRole("button", { name: "Reject", exact: true }).click();
      await wait(page, 300);
      t.check(await d.isVisible().catch(() => false), "a rejection without a reason is refused");
      await confirm(page, "Reject", REJECT_REASON);
      t.check(/Budget change rejected/.test(await toasts(page)), 'toast "Budget change rejected"');
    }
  });

  await t.step("b12 Hand-off: Campaign Manager sees both decisions with my name and reason", async () => {
    if (state.changeLines.length < 2) return void t.check(false, "needs b10");
    await t.signIn(CAMPAIGN);
    await t.goto("/adtech?tab=budgets");
    await searchList(page, "adtech-budgets", "Brightwash");
    const txt = await mainText(t);
    t.check(txt.includes(REJECT_REASON.slice(0, 30)), "the rejection reason shows on the line (ADT-002)");
    t.check(/VP of Digital/.test(txt), "the decider is named");
    const bell = await bellText(page);
    t.check(/budget/i.test(bell), `bell tells the Campaign Manager (${short(bell, 80)})`);
  });

  // Web content: the SEO Manager and I approve entries in review (dxp.ts:89-90). Approve one, send one back.
  await t.step("b13 Approve a web entry in review", async () => {
    await t.signIn(ME);
    await t.goto("/dxp?tab=entries");
    const row = page.locator("tr", { hasText: "In review" }).first();
    if (!t.check(await row.count(), "an entry In review is in my list")) return;
    const name = (await row.getByRole("button").first().innerText()).trim();
    await row.getByRole("button").first().click();
    await wait(page, 500);
    const approve = page.getByRole("button", { name: "Approve", exact: true }).first();
    t.check((await page.getByRole("button", { name: /^Publish/ }).count()) === 0, "no Publish for me (none of the structure roles publishes)");
    if (!t.check((await approve.count()) && (await approve.isEnabled()), "Approve offered and enabled")) return;
    await approve.click();
    await confirm(page, "Approve", "");
    state.entryApproved = name;
    t.check(/Approved/.test(await mainText(t)), `${name} shows Approved`);
  });

  await t.step("b14 Send another entry in review back to draft with a note", async () => {
    await t.goto("/dxp?tab=entries");
    const row = page.locator("tr", { hasText: "In review" }).first();
    if (!t.check(await row.count(), "a second entry In review")) return;
    await row.getByRole("button").first().click();
    await wait(page, 500);
    const back = page.getByRole("button", { name: "Back to draft", exact: true }).first();
    if (!t.check(await back.count(), "Back to draft offered")) return;
    await back.click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Back to draft", exact: true }).click();
    await wait(page, 300);
    t.check(await d.isVisible().catch(() => false), "an empty note is refused");
    await confirm(page, "Back to draft", SEND_BACK_ENTRY);
    t.check((await page.getByTestId("entry-log").innerText().catch(() => "")).includes(SEND_BACK_ENTRY.slice(0, 25)) || /Draft/.test(await mainText(t)), "the note is in the entry's log");
  });

  await t.step("b15 Hand-off: Content Lead sees the approved entry and may schedule or publish", async () => {
    if (!state.entryApproved) return void t.check(false, "needs b13");
    await t.signIn(CONTENT_LEAD);
    await t.goto("/dxp?tab=entries");
    await searchList(page, "dxp-entries", state.entryApproved.slice(0, 20));
    const row = page.locator("tr", { hasText: state.entryApproved.slice(0, 20) }).first();
    t.check(/Approved/.test(await row.innerText().catch(() => "")), "entry shows Approved for the Content Lead");
    await row.getByRole("button").first().click().catch(() => {});
    await wait(page, 500);
    t.check((await page.getByRole("button", { name: /^(Schedule|Publish)/ }).count()) > 0, "Schedule or Publish offered to the Content Lead");
  });

  // S7 steps 59, 68-70: the monthly read.
  await t.step("b16 S7 steps 68-70: monthly read from social, SEO, listening and Performance", async () => {
    await t.signIn(ME);
    await t.goto("/social?tab=report");
    const rep = await mainText(t);
    t.check(/reach|engagement/i.test(rep) && !BAD_VALUE.test(rep), "engagement report: reach and engagement");
    t.check(/response/i.test(rep), "response time in the report (S7 step 68)");
    await t.goto("/dxp?tab=seo");
    const seo = await mainText(t);
    t.check(/Core Web Vitals|LCP|warning/i.test(seo), "SEO and performance: warnings and Core Web Vitals (step 69)");
    await t.goto("/listening?tab=summary");
    const lis = await mainText(t);
    t.check(/share of voice/i.test(lis), "weekly summary: share of voice (KPI-008, step 59)");
    await t.goto("/performance");
    const perf = await mainText(t);
    t.check(!(await isRestricted(page)) && !DOLLAR.test(perf) && !BAD_VALUE.test(perf), "Performance opens in EUR, no bad values");
    t.check(!KNOWN_FIGURE.test(perf), 'known figure issue "Total reach 654.6" not on Performance');
    t.check(/decision|next month|moves/i.test(perf), "a place to record the December moves (step 70; product gap today)");
  });

  // S10 steps 20, 21, 39, 65.
  await t.step("b17 S10: KPIs by digital channel, credit by model, published figures, programs", async () => {
    await t.goto("/scorecard");
    const sc = await mainText(t);
    t.check(!(await isRestricted(page)), "Scorecard opens");
    const rows = await choose(page, page.locator("main"), /Rows/i, /Channel/i);
    t.check(rows.picked !== null, `Rows = Channels offered (${rows.texts.join(", ").slice(0, 80)})`);
    t.check(/Paid social|Social/i.test(await mainText(t)), "a paid social row on the scorecard");
    t.check(/Published from attribution/i.test(sc + (await mainText(t))), '"Published from attribution" panel (step 39)');
    await t.goto("/attribution?tab=models");
    const at = await mainText(t);
    t.check(!(await isRestricted(page)) && /last.touch|first.touch|linear|data.driven|position/i.test(at), "credit by channel under each model");
    t.check(!DOLLAR.test(at) && !BAD_VALUE.test(at), "attribution in EUR, no bad values");
    await t.goto("/programs?tab=register");
    t.check(!(await isRestricted(page)) && /Program|PRG-/i.test(await mainText(t)), "program register opens (view only)");
  });

  await t.step("b18 S13 step 47: e-commerce read on Commerce and Performance", async () => {
    await t.goto("/commerce");
    const c = await mainText(t);
    t.check(!(await isRestricted(page)), "Commerce connectors opens (R61)");
    t.check(brandsNamed(c).length >= 1, `my brands' feeds or orders shown (${brandsNamed(c).join(", ")})`);
    t.check(!DOLLAR.test(c) && !BAD_VALUE.test(c), "no $ or bad values on Commerce");
    t.check(/out of stock|availability|listing/i.test(c), "listings or availability visible (S13 dashboard row)");
  });

  /* ================= c. A day in the life ================= */
  await t.step("c1 8:30 spend check: from my home tile to the most off-pace line", async () => {
    await t.goto("/strategy");
    const tile = page.locator('[data-driver="mediaSpendVsPlan"]').first();
    await tile.getByRole("link").first().click().catch(() => tile.click().catch(() => {}));
    await page.waitForLoadState("networkidle");
    t.check(/\/adtech/.test(page.url()), `the spend tile opens AdTech (${page.url().replace(/^https?:\/\/[^/]+/, "")})`);
    const label = await page.getByRole("tab", { name: /^Daily monitor/ }).first().innerText().catch(() => "");
    t.check(/\d+ off pace/.test(label), `Daily monitor counts lines off pace (${short(label, 40)})`);
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length >= 3, `lines across my brands (${brandsNamed(txt).join(", ")})`);
  });

  await t.step("c2 Open the Glow Pure line with the biggest overspend and read its delivery", async () => {
    await searchList(page, "adtech-monitor", "Glow Pure");
    const open = page.getByRole("button", { name: /^Open details of / }).first();
    if (!t.check(await open.count(), "Open details offered on a Glow Pure line")) return;
    await open.click();
    await wait(page, 500);
    const sheet = await dlg(page).innerText().catch(() => "");
    t.check(/€|EUR/.test(sheet) && !BAD_VALUE.test(sheet), "line detail shows spend in EUR");
    t.check((await dlg(page).getByRole("button", { name: /^(Pause|Resume)/ }).count()) === 0, "no Pause for me (canPauseLine: Paid Media Lead and buyers)");
    await page.keyboard.press("Escape");
  });

  await t.step("c3 Find the Brightwash campaign CMP-014 and its KPI", async () => {
    await t.goto("/campaigns");
    const s = page.getByPlaceholder(/Search/i).first();
    if (await s.count()) { await s.fill("CMP-014"); await wait(page, 400); }
    const txt = await mainText(t);
    t.check(/CMP-014|Brightwash/.test(txt), "CMP-014 / Brightwash found");
    t.check(!DOLLAR.test(txt), "no $ on campaigns");
  });

  await t.step("c4 Export the Brightwash channel lines for the brand review", async () => {
    await t.goto(`/channels?tab=lines&brand=${BRIGHTWASH}`);
    const exp = page.getByRole("button", { name: /Export/i }).first();
    t.check(await exp.count(), "Export offered on channel lines (channels VAX)");
  });

  await t.step("c5 Check listening alerts for the Hearth Tea label crisis", async () => {
    await t.goto("/listening?tab=alerts");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Listening opens");
    t.check(/Hearth Tea|alert|spike/i.test(txt), "alerts list shows Hearth Tea or spikes");
    t.check((await page.getByRole("button", { name: /^(New query|Add query|Delete)/ }).count()) === 0, "no query editing for me (listening V)");
  });

  await t.step("c6 Read digital spend against budget in EUR", async () => {
    await t.goto("/budget");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Budget opens (budget V, seesBudget)");
    t.check(/€|EUR/.test(txt) && !DOLLAR.test(txt) && !BAD_VALUE.test(txt), "budget in EUR, no bad values");
    t.check(!/•••|Hidden/.test(txt.slice(0, 2000)), "money not masked for me");
  });

  await t.step("c7 Ask MarCom how digital spend tracks plan across my five brands", async () => {
    const ask = page.getByRole("button", { name: "Ask MarCom copilot" }).first();
    if (!t.check(await ask.count(), "Ask MarCom offered")) return;
    await ask.click();
    const box = page.getByLabel("Ask the MarCom copilot a question");
    await box.fill("How is digital media spend tracking against plan across my five brands this month, in EUR, and which lines are off pace?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(!DOLLAR.test(conv), "answer in EUR, not $");
    t.check(!BAD_VALUE.test(conv), "no NaN/undefined in the answer");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  /* ================= d. Permission probes ================= */
  await t.step("d1 Pages outside my rights are refused", async () => {
    for (const route of ["/finance", "/admin", "/integrations", "/customers", "/creative"]) {
      await t.goto(route);
      t.check((await isRestricted(page)) || !page.url().includes(route), `${route} is refused`);
    }
  });

  await t.step("d2 Digital pages a VP of Digital is expected to read (audiences, journeys, consent)", async () => {
    // Not granted in orgRoles.ts:141-153 today; S7 step 63 names consent as a product gap. Reported in person-STK-O03.csv.
    for (const route of ["/audiences", "/journeys", "/personalization", "/privacy"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)) && page.url().includes(route), `${route} opens read-only for the VP of Digital`);
    }
  });

  await t.step("d3 Social: I approve but cannot write or publish", async () => {
    await t.goto("/social?tab=calendar");
    t.check((await page.getByRole("button", { name: "New post" }).count()) === 0, "no New post (social VA, no C)");
    t.check((await page.getByRole("button", { name: "Publish post" }).count()) === 0, "no Publish post on the page");
  });

  await t.step("d4 AdTech: no line set-up, budget moves, bids, rules or audience uploads", async () => {
    await t.goto("/adtech?tab=budgets");
    t.check((await page.getByRole("button", { name: "Set up media line" }).count()) === 0, "no Set up media line");
    t.check((await page.getByRole("button", { name: /^Change budget on / }).count()) === 0, "no Change budget (only the CMO and Campaign Manager move line money)");
    await t.goto("/adtech?tab=bids");
    t.check((await page.getByRole("button", { name: /rule|Save bid|Edit bid/i }).count()) === 0, "no bid or rule editing (canSetBidRules CMO only)");
    await t.goto("/adtech?tab=audiences");
    t.check((await page.getByRole("button", { name: /^(Upload|Retry)/ }).count()) === 0, "no audience upload or retry");
  });

  await t.step("d5 Channels: no line edits, no reserve sign-off, no reserve limit", async () => {
    await t.goto(`/channels?tab=split&brand=${BRIGHTWASH}`);
    t.check((await page.getByRole("button", { name: /^Edit split for / }).count()) === 0, "no Edit split");
    t.check((await page.getByRole("button", { name: /^Approve budget for / }).count()) === 0, "no above-limit sign-off");
    await t.goto("/approvals");
    t.check((await page.getByTestId("reserve-queue").count()) === 0, 'no "Channel budgets above the reserve limit" card in my Approvals');
  });

  await t.step("d6 Measurement and commerce are read-only for me", async () => {
    await t.goto("/attribution?tab=models");
    t.check((await page.getByRole("button", { name: "Change default model" }).count()) === 0, "no Change default model");
    await t.goto("/attribution?tab=run");
    t.check((await page.getByRole("button", { name: /^(Approve run|Save inputs|Save spend)/ }).count()) === 0, "no MMM run approval or inputs");
    await t.goto("/commerce");
    t.check((await page.getByRole("button", { name: /^(Set price|Edit price|Add rule|Retry )/ }).count()) === 0, "no price, rule or feed actions on Commerce (commerce V)");
    await t.goto("/strategy?tab=goals");
    t.check((await page.getByRole("button", { name: /New goal/ }).count()) === 0, "no New goal (strategy V)");
  });

  await t.step("d7 Web content: no new entries, no publishing", async () => {
    await t.goto("/dxp?tab=entries");
    t.check((await page.getByRole("button", { name: "New entry" }).count()) === 0, "no New entry (dxp VA, no C)");
    t.check((await page.getByRole("button", { name: /^Publish/ }).count()) === 0, "no Publish on the entries list");
  });

  await t.step("d8 Must be able: approvals, line approval, budget decisions and export are not blocked", async () => {
    await t.goto("/approvals");
    t.check(!RESTRICTED.test(await mainText(t)), "Approvals opens (approvals VA)");
    await t.goto("/adtech?tab=monitor");
    t.check(!(await isRestricted(page)), "AdTech opens");
    t.check((await page.getByRole("button", { name: /Export/i }).count()) > 0, "Export offered on AdTech (X)");
    await t.goto(`/channels?tab=lines&brand=${BRIGHTWASH}`);
    t.check(!(await isRestricted(page)), "Channel lines open");
    await t.goto("/social?tab=report");
    t.check(!(await isRestricted(page)), "Social engagement report opens");
  });
});
