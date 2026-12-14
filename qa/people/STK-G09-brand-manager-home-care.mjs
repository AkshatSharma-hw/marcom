// Person journey: STK-G09 "Brand Manager, Home Care" (app role Brand Manager, brands Sparkle Dish BRD-001 and Brightwash BRD-004).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-G09-brand-manager-home-care.mjs
// Plan: /mnt/project-files/marcomm/people/STK-G09/plan.md. Order: a. dashboard, b. workflows (S2 Sparkle Dish festive
// multi-buy at Bazaar Square / Synthetic Modern Trade Chain A, S12 Brightwash UK price and pack change, S14 Brightwash green
// claims), c. a day in the life, d. permission probes.
// Locators come from qa/people/STK-G08-brand-manager-bpc.mjs (same role, Beauty & Personal Care) and the source; this script
// does not repeat G08's steps: it covers what is different for Home Care (its two brands, trade spend, retail accounts,
// asset approvals on execution, post-event review, green claims, brand scoping to Home Care only).
import { person } from "./_lib.mjs";

const ME = "Brand Manager, Home Care";
const CMO = "Chief Marketing Officer, Meridian";
const FIN = "Marketing Finance Analyst, Meridian";
const CFO = "Chief Executive, Meridian Consumer Group";
const TMS = "Trade Marketing Specialist, India";
const LEGAL = "Claims Counsel, Enterprise Legal";
const VPB = "VP of Brand, Meridian";
const CL = "Creative Lead, Enterprise Marketing";

const MINE = /Sparkle Dish|Brightwash/;
const NOT_MINE = /Silk Hair|Glow Pure|Hearth Tea/;
const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;

// Names used across hand-offs (S2, S12, S14 of the scenario book).
const PROMO_REQ = "Sparkle Dish festive multi-buy, Synthetic Modern Trade Chain A";
const PRICE_REQ = "Brightwash UK price and pack change 2027";
const REVIEW = "PR-IN-2026-023 festive multi-buy review";
const CLAIM_A = "Recyclable bottle. Remove sleeve before recycling.";
const CLAIM_C = "Carbon neutral laundry";
const RULE = "carbon neutral";

/* ---------------- small helpers (same shapes as STK-G08) ---------------- */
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
const rowText = async (page, text) => row(page, text).first().innerText().catch(() => "");

/** Planning > Intake > New request, filled. Leaves the dialog open and returns what was offered. */
async function fillRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  const brand = await choose(page, d.locator("#req-brand"), r.brand);
  await choose(page, d.locator("#req-focus"), r.focus ?? null);
  await choose(page, d.locator("#req-goal"), r.goal ?? null);
  let output = null;
  if (await d.locator("#req-output").isEnabled()) output = await choose(page, d.locator("#req-output"), r.output ?? /Promotion|Retail activation/);
  if (r.region && (await d.locator("#req-region").isEnabled())) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), r.channel ?? null);
  await d.locator("#req-budget").fill(String(r.budget));
  await d.locator("#req-date").fill(r.by);
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) {
    const pref = d.locator("#req-personas label").filter({ hasText: r.persona ?? /household|Household|value/i }).getByRole("checkbox");
    await ((await pref.count()) ? pref.first() : personas.first()).click();
  }
  return { brand, output };
}

async function submitOpenRequest(page) {
  const d = dlg(page);
  await d.getByRole("button", { name: /Submit request|Resubmit/ }).first().click();
  await wait(page, 600);
  const open = await d.isVisible().catch(() => false);
  const errs = open ? (await d.innerText()).slice(0, 200) : "";
  if (open) await d.getByRole("button", { name: /Cancel|Close/ }).first().click().catch(() => {});
  return { ok: !open, errs };
}

/** Another person decides a submitted request from its intake row. */
async function decideRequest(t, page, who, name, verb, reason) {
  await t.signIn(who);
  await t.goto("/planning");
  await tab(page, "Intake");
  await searchList(page, "requests", name);
  const r = row(page, name);
  t.check((await r.count()) > 0, `${who} sees "${name}" in Intake`);
  const btn = r.getByRole("button", { name: verb, exact: true });
  t.check((await btn.count()) > 0, `${who} is offered "${verb}"`);
  if (await btn.count()) { await btn.first().click(); await confirm(page, verb, reason); }
}

/** Budget tab row for a plan line; returns its Approve line button. */
async function lineRow(t, page, name) {
  await t.goto("/planning");
  await tab(page, "Budget");
  await searchList(page, "budget-lines", name.slice(0, 25));
  const r = row(page, name.slice(0, 25)).first();
  return { r, btn: r.getByRole("button", { name: "Approve line" }) };
}

async function proposeClaim(page, wording, expiry) {
  await page.getByRole("button", { name: /Propose claim/ }).first().click();
  const d = dlg(page);
  await d.waitFor();
  const b = await choose(page, d.getByRole("combobox", { name: "Acting brand" }), /Brightwash/);
  await d.locator("#claim-wording").fill(wording);
  await choose(page, d.getByRole("combobox", { name: "Category" }), /Product benefits/);
  await d.locator("#claim-expiry").fill(expiry);
  await d.locator("#claim-proof").fill("/company-data");
  const uk = d.getByRole("group", { name: "Valid markets" }).getByRole("checkbox", { name: /United Kingdom|\bGB\b|\bUK\b/ });
  if (await uk.count()) await uk.first().click();
  await d.getByRole("button", { name: "Send to legal" }).click();
  await wait(page, 600);
  const sent = !(await d.isVisible().catch(() => false));
  if (!sent) await d.getByRole("button", { name: /Cancel|Close/ }).first().click().catch(() => {});
  return { brands: b.texts, sent };
}

/** A claim signer approves CLAIM_A if it is waiting on them. */
async function signClaim(t, page, who) {
  await t.signIn(who);
  await t.goto("/guardrails");
  await tab(page, /Claim library/);
  const r = row(page, CLAIM_A).first();
  t.check((await r.count()) > 0, `${who} sees the recyclable-bottle request`);
  const approve = r.getByRole("button", { name: /^Approve/ });
  const offered = (await approve.count()) > 0;
  if (offered) { await approve.click(); await confirm(page, "Approve"); }
  return { offered, toast: await toasts(page) };
}

await person("STK-G09", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard tiles carry Home Care numbers in EUR", async () => {
    await t.goto("/dashboard");
    const summary = page.getByTestId("command-summary");
    t.check(await summary.isVisible(), "summary tile row (command-summary) is visible");
    const txt = await summary.innerText();
    for (const k of ["Campaigns", "Approvals", "Activities", "Risk watch"]) t.check(txt.includes(k), `tile "${k}" present`);
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in tiles");
    // Seed: CMP-001, CMP-014, CMP-015 Live; CMP-009 Planned (Home Care campaigns).
    t.check(/\b[3-9]\b/.test(txt), "Campaigns tile counts at least the 3 live Home Care campaigns");
    const appr = await summary.locator(":scope > *").filter({ hasText: "waiting on you" }).first().innerText().catch(() => "");
    t.check(/\b[2-9]\b/.test(appr), `Approvals tile counts the 2 Sparkle Dish asset approvals EXA-001 and EXA-005: "${appr.slice(0, 80)}"`);
  });

  await t.step("a2 Dashboard is Home Care only", async () => {
    const txt = await mainText(t);
    t.check(MINE.test(txt), "dashboard names Sparkle Dish or Brightwash (my brands)");
    t.check(!NOT_MINE.test(txt), "no Silk Hair, Glow Pure or Hearth Tea on my dashboard");
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(/Budget utilization/.test(txt) && /\d+%/.test(txt), "Budget utilization tile shows a percentage");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined anywhere on the dashboard");
  });

  await t.step("a3 Dashboard shows the Home Care trade drivers", async () => {
    const txt = await mainText(t);
    t.check(/Start here as Brand Manager/.test(txt), '"Start here as Brand Manager" card is shown');
    // Home Care's levers (scenario book S2, S12; seed KPI-014, KPI-021, KPI-012): trade spend and margin, not reach.
    t.check(/uplift/i.test(txt), 'multi-buy uplift (KPI-014, target 15%) on the dashboard');
    t.check(/trade (spend|intensity)/i.test(txt), "trade spend or trade intensity (KPI-021, STR-006) on the dashboard");
    t.check(/gross margin|margin/i.test(txt), "Brightwash UK gross margin (KPI-012, 41.x% vs 43%) on the dashboard");
  });

  /* ================= b. Workflows ================= */
  /* ---- S2 Sparkle Dish festive multi-buy at Synthetic Modern Trade Chain A (Bazaar Square), India ---- */

  await t.step("b1 Strategy shows my two Home Care initiatives", async () => {
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    const txt = await mainText(t);
    t.check(/Multi-buy reduction in India modern trade/.test(txt), 'STR-006 "Multi-buy reduction in India modern trade" visible');
    t.check(/Brightwash UK margin recovery/.test(txt), 'STR-005 "Brightwash UK margin recovery" visible');
    t.check(!NOT_MINE.test(txt), "no other unit's strategy shown");
  });

  await t.step("b2 Raise the festive multi-buy request at EUR 150k", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await fillRequest(page, { name: PROMO_REQ, brand: /Sparkle Dish/, region: /India/, channel: /Retail|trade|In-store/i, budget: 150000, by: "2026-11-15", output: /Promotion/ });
    t.check(r.brand.matched, `Sparkle Dish offered (offered: ${r.brand.texts.join(", ")})`);
    t.check(r.brand.texts.some((x) => /Brightwash/.test(x)), "Brightwash offered too (I hold both Home Care brands)");
    t.check(!r.brand.texts.some((x) => NOT_MINE.test(x)), "no other unit's brand offered");
    t.check(!r.output || r.output.matched, `output type "Promotion" offered (scenario S2 step 3; offered: ${r.output?.texts.join(", ")})`);
    const s = await submitOpenRequest(page);
    t.check(s.ok, `request submits ${s.errs}`);
    await searchList(page, "requests", PROMO_REQ);
    const rt = await rowText(page, PROMO_REQ);
    t.check(/Submitted/.test(rt), "status Submitted");
    t.check(/150/.test(rt) && /€/.test(rt) && !DOLLAR.test(rt), "EUR 150k shown in EUR");
  });

  await t.step("b3 CMO approves the multi-buy into the plan", async () => {
    await decideRequest(t, page, CMO, PROMO_REQ, "Approve");
    t.check(/Approved/.test(await rowText(page, PROMO_REQ)), "status Approved");
  });

  await t.step("b4 Trade Marketing Specialist approves the trade spend line", async () => {
    await t.signIn(TMS);
    const { r, btn } = await lineRow(t, page, PROMO_REQ);
    t.check(!(await isRestricted(page)), "Planning opens for the Trade Marketing Specialist");
    t.check((await r.count()) > 0, "multi-buy line listed on the Budget tab");
    // Scenario book S2 step 9 and orgRoles "Approves trade spend lines within the trade budget only."
    t.check((await btn.count()) > 0, "Approve line offered to the Trade Marketing Specialist (S2 step 9)");
    if (await btn.count()) { await btn.click(); await confirm(page, "Approve"); }
  });

  await t.step("b5 Finance funds the line if it still waits", async () => {
    for (const who of [FIN, CFO]) {
      await t.signIn(who);
      const { btn } = await lineRow(t, page, PROMO_REQ);
      if (await btn.count()) { await btn.click(); await confirm(page, "Approve"); }
    }
    const { r } = await lineRow(t, page, PROMO_REQ);
    t.check(!/Awaiting/.test(await r.innerText().catch(() => "")), "line no longer awaiting finance");
  });

  await t.step("b6 I see the multi-buy line funded in my plan", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Annual plan");
    const txt = await mainText(t);
    t.check(txt.includes(PROMO_REQ.slice(0, 25)), "multi-buy line in my annual plan");
    t.check(!DOLLAR.test(txt), "plan amounts in EUR");
    t.check(!NOT_MINE.test(txt), "no other unit's lines in my plan view");
  });

  await t.step("b7 Record the trade terms on the Bazaar Square account plan", async () => {
    await t.goto("/accounts");
    // Scenario S2 steps 11-13, S12 steps 21-22 (already reported: ACC-001 hides Accounts from Brand Managers).
    t.check(!(await isRestricted(page)), "Accounts & ABM opens for the Home Care Brand Manager");
    if (await isRestricted(page)) return;
    const acc = page.getByText(/Bazaar Square|Synthetic Modern Trade Chain A/).first();
    t.check((await acc.count()) > 0, "Bazaar Square (RT-IN-001) account listed");
    if (!(await acc.count())) return;
    await acc.click();
    await wait(page, 600);
    const plan = page.getByRole("tab", { name: /Account plan/ });
    if (await plan.count()) await plan.first().click();
    const edit = page.getByRole("button", { name: /Edit plan/ });
    t.check((await edit.count()) > 0, '"Edit plan" offered on the account plan');
    if (await edit.count()) {
      await edit.first().click();
      await page.getByRole("button", { name: /Add milestone/ }).first().click().catch(() => {});
      await wait(page);
      t.check((await page.getByRole("button", { name: /Save plan/ }).count()) > 0, '"Save plan" offered after adding a milestone');
    }
  });

  await t.step("b8 Approve the festive kitchen asset waiting on me", async () => {
    await t.goto("/execution");
    await tab(page, /Approvals on campaign assets/);
    const mine = page.getByRole("row").filter({ hasText: ME }).filter({ hasText: /Pending|Due|Overdue|Waiting/i });
    t.check((await mine.count()) >= 2, `the 2 seeded Sparkle Dish approvals (EXA-001, EXA-005) list me as approver (found ${await mine.count()})`);
    if (!(await mine.count())) return;
    await mine.first().getByRole("button").first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    const txt = await d.innerText();
    t.check(/Sparkle Dish|sparkle-dish/i.test(txt), "approval is for a Sparkle Dish asset");
    const approve = d.getByRole("button", { name: "Approve", exact: true });
    t.check((await approve.count()) > 0, "Approve offered to me");
    if (await approve.count()) { await approve.click(); await confirm(page, "Approve"); }
    t.check(/released|approved/i.test(await toasts(page)) || !(await d.isVisible().catch(() => false)), "decision recorded");
  });

  await t.step("b9 Reject and return the second asset with a reason", async () => {
    const mine = page.getByRole("row").filter({ hasText: ME }).filter({ hasText: /Pending|Due|Overdue|Waiting/i });
    if (!(await mine.count())) { t.check(false, "a second pending approval is still waiting on me"); return; }
    await mine.first().getByRole("button").first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Reject and return" }).click();
    const c = dlg(page);
    await c.getByRole("button", { name: "Reject and return", exact: true }).click({ timeout: 2000 }).catch(() => {});
    await wait(page);
    t.check(await c.isVisible().catch(() => false), "Reject and return without a reason is refused (reason required)");
    await confirm(page, "Reject and return", "MRP sticker shows INR 189; the agreed price is INR 199 for the two-for-less pack.");
    const txt = await mainText(t);
    t.check(/Rejected/.test(txt), "a rejected approval now shows on the tab");
  });

  await t.step("b10 Campaign CMP-001 shows the multi-buy, its uplift target and EUR budget", async () => {
    await t.goto("/campaigns/CMP-001");
    const txt = await mainText(t);
    t.check(/Sparkle Dish Multi-buy Season — India/.test(txt), "CMP-001 opens for its owner");
    t.check(/Multi-buy uplift/i.test(txt) && /15/.test(txt), "KPI-014 Multi-buy uplift, target 15%");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget in EUR (about EUR 486k)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!/outside your brands/i.test(txt), "not shown as outside my brands");
  });

  await t.step("b11 Brief BRF-001 reads as a consumer festive brief", async () => {
    await t.goto("/creative");
    const txt = await mainText(t);
    t.check(/Time-pressed household cooks|Bazaar Square|two-pack/i.test(txt) || (await page.getByText(/BRF-001/).count()) > 0, "BRF-001 (Sparkle Dish festive) listed");
    t.check(!/Technical and ROI-led/.test(txt), "no B2B style on my consumer brief");
    t.check(!NOT_MINE.test(txt), "no other unit's briefs");
  });

  await t.step("b12 Write and submit the post-event review", async () => {
    await t.goto("/learning");
    await tab(page, /reviews/i);
    await page.getByRole("button", { name: /New review/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#review-title").fill(REVIEW);
    const c = await choose(page, d.locator("#review-campaign"), /Sparkle Dish Multi-buy Season/);
    t.check(c.matched, `CMP-001 offered as the review's campaign (offered: ${c.texts.slice(0, 8).join(", ")})`);
    t.check(!c.texts.some((x) => NOT_MINE.test(x)), "no other unit's campaigns offered");
    await choose(page, d.locator("#review-owner"), new RegExp(ME));
    await d.locator("#review-worked").fill("21.4% uplift against the 15% target at Synthetic Modern Trade Chain A.");
    await d.locator("#review-slipped").fill("EUR 12k over the EUR 150k trade spend plan; about 5% forward buying.");
    await d.locator("#review-change").fill("Judge the next multi-buy on return on trade spend, not uplift alone.");
    await d.getByRole("button", { name: "Submit review" }).click();
    await wait(page, 600);
    const open = await d.isVisible().catch(() => false);
    const msg = open ? (await d.innerText()).slice(0, 200) : "";
    t.check(!open, `review submits for a live campaign whose promotion ended 24 Oct ${msg}`);
    if (open) {
      // Fall back to no campaign, brand Sparkle Dish, so the hand-off can still run.
      await choose(page, d.locator("#review-campaign"), /No campaign/);
      await choose(page, d.locator("#review-brand"), /Sparkle Dish/);
      await d.getByRole("button", { name: "Submit review" }).click();
      await wait(page, 600);
    }
    t.check(/Submitted/.test(await rowText(page, REVIEW)), "review listed as Submitted");
  });

  await t.step("b13 CMO asks for changes on the review", async () => {
    await t.signIn(CMO);
    await t.goto("/learning");
    await tab(page, /reviews/i);
    const r = row(page, REVIEW).first();
    t.check((await r.count()) > 0, "CMO sees the review");
    await r.getByRole("button", { name: /Open review/ }).click();
    const sheet = dlg(page);
    await sheet.waitFor();
    const rc = sheet.getByRole("button", { name: "Request changes" });
    t.check((await rc.count()) > 0, "Request changes offered to the CMO");
    if (await rc.count()) { await rc.click(); await confirm(page, "Request changes", "Add the payback: EUR 162k trade spend against the gross margin on the extra units."); }
    t.check(/Changes requested/.test(await mainText(t)), "review shows Changes requested");
  });

  await t.step("b14 I add the payback and resubmit", async () => {
    await t.signIn(ME);
    await t.goto("/learning");
    await tab(page, /reviews/i);
    const r = row(page, REVIEW).first();
    t.check(/Changes requested/.test(await r.innerText().catch(() => "")), "my review shows Changes requested");
    await r.getByRole("button", { name: /Open review/ }).click();
    const sheet = dlg(page);
    await sheet.waitFor();
    t.check(/payback/i.test(await sheet.innerText()), "the CMO's note is shown to me");
    const edit = sheet.getByRole("button", { name: /^Edit$|^Continue$/ });
    t.check((await edit.count()) > 0, "Edit offered on my returned review");
    if (!(await edit.count())) return;
    await edit.click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#review-change").fill("Judge on return on trade spend: EUR 162k bought about EUR 92k of extra sell-out at 21.4% uplift, so it did not pay back on gross margin.");
    await d.getByRole("button", { name: /Submit review|Save changes/ }).click();
    await wait(page, 600);
    t.check(/Submitted/.test(await rowText(page, REVIEW)), "review back to Submitted");
  });

  await t.step("b15 CMO approves the review; I see it approved", async () => {
    await t.signIn(CMO);
    await t.goto("/learning");
    await tab(page, /reviews/i);
    await row(page, REVIEW).first().getByRole("button", { name: /Open review/ }).click();
    const sheet = dlg(page);
    await sheet.waitFor();
    const ap = sheet.getByRole("button", { name: "Approve", exact: true });
    if (await ap.count()) { await ap.click(); await confirm(page, "Approve").catch(() => {}); }
    await t.signIn(ME);
    await t.goto("/learning");
    await tab(page, /reviews/i);
    t.check(/Approved/.test(await rowText(page, REVIEW)), "my review shows Approved");
  });

  /* ---- S12 Brightwash UK price and pack change ---- */

  await t.step("b16 Raise the Brightwash price and pack request at EUR 55k", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await fillRequest(page, { name: PRICE_REQ, brand: /Brightwash/, region: /United Kingdom|UK|GB/, channel: /Retail|trade|In-store/i, budget: 55000, by: "2027-01-15", output: /Retail activation|Promotion/ });
    t.check(r.brand.matched, "Brightwash offered");
    const s = await submitOpenRequest(page);
    t.check(s.ok, `request submits ${s.errs}`);
    await searchList(page, "requests", PRICE_REQ);
    t.check(/Submitted/.test(await rowText(page, PRICE_REQ)), "status Submitted");
  });

  await t.step("b17 CMO asks for changes on the price and pack request", async () => {
    await decideRequest(t, page, CMO, PRICE_REQ, "Request changes", "Take the consumer comms (EUR 7k) to Corporate Communications; keep artwork and shelf material.");
    t.check(/Draft|Changes requested/.test(await rowText(page, PRICE_REQ)), "request goes back to me");
  });

  await t.step("b18 I resubmit at EUR 48k and the CMO approves", async () => {
    await t.signIn(ME);
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", PRICE_REQ);
    await row(page, PRICE_REQ).getByRole("button", { name: PRICE_REQ }).first().click();
    const d = dlg(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/Changes requested by/.test(await d.innerText()), "dialog shows the CMO's change note");
    await d.locator("#req-budget").fill("48000");
    const s = await submitOpenRequest(page);
    t.check(s.ok, `resubmits ${s.errs}`);
    await decideRequest(t, page, CMO, PRICE_REQ, "Approve");
    const rt = await rowText(page, PRICE_REQ);
    t.check(/Approved/.test(rt) && /48/.test(rt), "approved at EUR 48k");
  });

  /* ---- S14 Brightwash green claims, UK ---- */

  await t.step("b19 Look for an existing Brightwash green claim", async () => {
    await t.goto("/guardrails");
    await tab(page, /Claim library/);
    const s = page.getByPlaceholder(/Search/i).first();
    if (await s.count()) { await s.fill("Brightwash"); await wait(page); }
    const txt = await mainText(t);
    t.check(/Brightwash/.test(txt), "Brightwash claims listed (CLM-006 satisfaction)");
    t.check(!/recyclable/i.test(txt), "no recyclable-bottle claim yet");
    if (await s.count()) await s.fill("");
  });

  await t.step("b20 Send the recyclable bottle and agency 'carbon neutral' wordings to legal", async () => {
    const a = await proposeClaim(page, CLAIM_A, "2027-11-30");
    t.check(a.brands.some((x) => /Brightwash/.test(x)) && a.brands.some((x) => /Sparkle Dish/.test(x)), `acting brand offers Brightwash and Sparkle Dish (${a.brands.join(", ")})`);
    t.check(!a.brands.some((x) => NOT_MINE.test(x)), "acting brand offers no other unit's brand");
    t.check(a.sent, "claim A sent to legal");
    const c = await proposeClaim(page, CLAIM_C, "2027-10-31");
    t.check(c.sent, "agency wording sent for a ruling");
    const req = await page.getByLabel("Claim requests").innerText().catch(() => mainText(t));
    t.check(req.includes(CLAIM_A) && req.includes(CLAIM_C), "both wordings under Claim requests");
  });

  await t.step("b21 Claims Counsel signs the bottle claim and rejects 'carbon neutral'", async () => {
    await signClaim(t, page, LEGAL);
    const r = row(page, CLAIM_C).first();
    const reject = r.getByRole("button", { name: /^Reject/ });
    t.check((await reject.count()) > 0, "Reject offered to Claims Counsel");
    if (await reject.count()) { await reject.click(); await confirm(page, "Reject", "Offset-based neutrality claims are not allowed under POL-004."); }
    t.check(/Rejected/.test(await rowText(page, CLAIM_C)), "'Carbon neutral laundry' shows Rejected");
  });

  await t.step("b22 VP of Brand and Creative Lead add their signatures", async () => {
    const vp = await signClaim(t, page, VPB);
    t.check(vp.offered, "VP of Brand is offered Approve on the Brightwash claim (S14 step 20)");
    const cl = await signClaim(t, page, CL);
    t.check(cl.offered || /Approved|CLM-/.test(await rowText(page, CLAIM_A)), "Creative Lead signs, or the claim is already complete");
    const rt = await rowText(page, CLAIM_A);
    t.check(/Approved|CLM-/.test(rt) || /recyclable/i.test(await mainText(t)), `claim A reaches the library after the signers (${rt.slice(0, 120)})`);
  });

  await t.step("b23 I see the new library claim and the rejection", async () => {
    await t.signIn(ME);
    await t.goto("/guardrails");
    await tab(page, /Claim library/);
    const txt = await mainText(t);
    t.check(/Recyclable bottle/.test(txt), "recyclable-bottle claim visible in my library");
    t.check(/Rejected/.test(await rowText(page, CLAIM_C)), "agency wording shows Rejected to me");
    t.check((await row(page, CLAIM_A).getByRole("button", { name: /^Approve/ }).count()) === 0, "no Approve on my own claim request");
  });

  await t.step("b24 Add the 'carbon neutral' prohibited-claim rule for Brightwash", async () => {
    await tab(page, /Rules/);
    const add = page.getByRole("button", { name: /New rule/ });
    t.check((await add.count()) > 0, "New rule offered to me (Brand Manager is the governance lead)");
    if (!(await add.count())) return;
    await add.first().click();
    const d = dlg(page);
    await d.waitFor();
    const b = await choose(page, d.getByRole("combobox", { name: "Applies to" }), /Brightwash/);
    t.check(b.matched, "Brightwash offered under Applies to");
    t.check(!b.texts.some((x) => NOT_MINE.test(x)), `no other unit's brand under Applies to (${b.texts.join(", ")})`);
    await choose(page, d.getByRole("combobox", { name: "Type" }), /Prohibited claim/);
    await d.locator("#rule-wording").fill(RULE);
    await d.locator("#rule-condition").fill("Never, in any market or channel.");
    await d.getByRole("button", { name: "Save rule" }).click();
    await wait(page, 600);
    t.check(!(await d.isVisible().catch(() => false)), "rule saves");
    t.check(/carbon neutral/i.test(await mainText(t)), "rule listed on the Rules tab");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Find my live Home Care campaigns", async () => {
    await t.goto("/campaigns");
    const live = page.getByRole("radiogroup", { name: "Filter campaigns by status" }).getByRole("radio", { name: /^Live/ });
    if (await live.count()) await live.first().click();
    await wait(page);
    const txt = await mainText(t);
    t.check(/Sparkle Dish Multi-buy Season — India/.test(txt), "CMP-001 listed as Live");
    t.check(/Sparkle Dish Festive Price-off — UK/.test(txt), "CMP-015 listed as Live");
    t.check(/Brightwash Big Pack Value — India/.test(txt), "CMP-014 listed as Live");
    t.check(!NOT_MINE.test(txt), "no other unit's campaigns");
  });

  await t.step("c2 Check how the UK festive price-off is tracking", async () => {
    await page.getByRole("link", { name: /Festive Price-off — UK/ }).first().click();
    await wait(page, 600);
    const txt = await mainText(t);
    t.check(/budget|spend|plan/i.test(txt) && /€/.test(txt), "budget or spend shown in EUR");
    t.check(!DOLLAR.test(txt), "no USD");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c3 Check the Sparkle Dish packshot and festive image before the retailer asks", async () => {
    await t.goto("/assets");
    const txt = await mainText(t);
    t.check(/sparkle-dish-750ml-packshot/.test(txt), "AST-002 750 ml packshot listed");
    t.check(/sparkle-dish-festive-kitchen/.test(txt), "AST-001 festive kitchen image listed");
    t.check(!/silk-hair|glow-pure|hearth-tea/i.test(txt), "no other unit's assets");
  });

  await t.step("c4 Ask MarCom how the multi-buy paid back", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("Did the Sparkle Dish festive multi-buy at Bazaar Square beat its 15% uplift target, and what did the trade spend come to?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/Sparkle Dish|multi-buy|uplift|CMP-001/i.test(ans), "answer is about the Sparkle Dish multi-buy");
    t.check(!NOT_MINE.test(ans), "answer names no other unit's brand");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c5 Look at the promotion calendar", async () => {
    await t.goto("/calendar");
    const txt = await mainText(t);
    t.check(MINE.test(txt), "Sparkle Dish or Brightwash work on the calendar");
    t.check(!NOT_MINE.test(txt), "no other unit's work on the calendar");
  });

  await t.step("c6 Check the green-claims words to avoid in the rulebook", async () => {
    await t.goto("/rulebook");
    const txt = await mainText(t);
    t.check(/plant-based surfactants/i.test(txt), 'glossary GLS-006 "plant-based surfactants" (avoid "natural formula") shown');
    t.check(/plastic-free refill/i.test(txt), 'glossary GLS-007 refill pouch, avoid "plastic-free refill", shown');
    t.check(/POL-004|Environmental/i.test(txt), "POL-004 environmental and packaging claims policy shown");
    t.check(!/Silk Hair|Glow Pure|Hearth Tea/.test(txt), "no other unit's brand rules");
  });

  await t.step("c7 Read Home Care performance and the Brightwash margin", async () => {
    await t.goto("/performance");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Performance opens");
    t.check(MINE.test(txt), "Home Care brand figures shown");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(!DOLLAR.test(txt), "money in EUR");
    t.check(!NOT_MINE.test(txt), "no other unit's figures");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 A Silk Hair campaign stays closed", async () => {
    await t.goto("/campaigns/CMP-006");
    const txt = await mainText(t);
    t.check(/outside your brands/i.test(txt), "CMP-006 Silk Hair Repair Ritual says it is outside my brands");
    t.check((await page.getByRole("button", { name: /^Edit$|Change status/ }).count()) === 0, "no Edit or Change status on it");
  });

  await t.step("d2 Brand switcher and New campaign hold only Home Care brands", async () => {
    await t.goto("/campaigns");
    await page.getByRole("button", { name: "Scope filters" }).click();
    const sw = await choose(page, page.getByRole("combobox", { name: "Brand scope" }), null, false);
    t.check(sw.texts.some((x) => /Sparkle Dish/.test(x)) && sw.texts.some((x) => /Brightwash/.test(x)), `brand switcher offers Sparkle Dish and Brightwash (${sw.texts.join(", ")})`);
    t.check(!sw.texts.some((x) => NOT_MINE.test(x)), "brand switcher offers no other unit's brand");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /New campaign/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    const b = await choose(page, d.getByRole("combobox", { name: "Brand" }), null, false);
    t.check(!b.texts.some((x) => NOT_MINE.test(x)), `no other unit's brand in New campaign (${b.texts.join(", ")})`);
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("d3 Cannot decide my own plan request or approve a budget line", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", PROMO_REQ);
    const r = row(page, PROMO_REQ).first();
    t.check((await r.getByRole("button", { name: /^Approve$|^Reject$|^Request changes$/ }).count()) === 0, "no decision buttons on my own request");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line for a Brand Manager");
  });

  await t.step("d4 Cannot approve my own post-event review", async () => {
    await t.goto("/learning");
    await tab(page, /reviews/i);
    const r = row(page, REVIEW).first();
    if (await r.count()) {
      await r.getByRole("button", { name: /Open review/ }).click();
      const sheet = dlg(page);
      await sheet.waitFor();
      t.check((await sheet.getByRole("button", { name: /^Approve$|^Request changes$|^Reject$/ }).count()) === 0, "no Approve, Request changes or Reject on my own review");
      await page.keyboard.press("Escape");
    } else t.check(false, "my review is listed");
  });

  await t.step("d5 Cannot add a rule on another unit's brand", async () => {
    await t.goto("/guardrails");
    await tab(page, /Rules/);
    const add = page.getByRole("button", { name: /New rule/ });
    if (!(await add.count())) { t.check(true, "no New rule at all"); return; }
    await add.first().click();
    const d = dlg(page);
    await d.waitFor();
    const b = await choose(page, d.getByRole("combobox", { name: "Applies to" }), null, false);
    t.check(!b.texts.some((x) => NOT_MINE.test(x)), "Silk Hair, Glow Pure and Hearth Tea not offered");
    t.check(!b.texts.some((x) => /Corporate|All brands/i.test(x)), "no corporate (all-brand) rule offered to a Brand Manager");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("d6 Restricted pages are refused", async () => {
    for (const route of ["/finance", "/budget", "/admin", "/company-data", "/ai-context", "/agencies"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
    t.check((await page.getByRole("button", { name: "Request access" }).count()) > 0, "restricted page offers Request access");
  });

  await t.step("d7 Pages this role needs are open", async () => {
    for (const route of ["/approvals", "/creative", "/guardrails", "/planning", "/campaigns", "/execution", "/learning", "/strategy", "/rulebook", "/assets", "/calendar", "/ideas"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
