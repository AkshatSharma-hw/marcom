// Person journey: STK-O02 "VP of Brand, Meridian" (org-structure role VP of Brand, reports to the CMO, holds all five brands:
// Sparkle Dish, Brightwash (Home Care), Glow Pure, Silk Hair (Beauty & Personal Care), Hearth Tea (Foods & Refreshment)).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-O02-vp-of-brand.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O02/plan.md. Order: a. home page, b. workflows (brand managers' plan requests,
// claim sign-off, stage-gate Go, price change, brand chain change, playbook drafts, concept decision), c. a day in the life,
// d. permission probes.
// Code notes (vite-node on the cpg pack): the VP of Brand lands on /strategy (src/lib/homes.ts 'VP of Brand'), /dashboard is not
// in its rights; /ideas is not in its rights either although src/data/enterprise/stageGates.ts:44 makes it a gate decider.
// Claim route: Creative Lead, then VP of Brand, then Claims Counsel (guardrailRequests.ts:196). Pricing: the VP raises, the CMO
// decides the VP's own change (priceChange.ts:77-103). Brand stages of an approval chain go to the VP of Brand (chainChange.ts:35).
import { person } from "./_lib.mjs";

const ME = "VP of Brand, Meridian";
const CMO = "Chief Marketing Officer, Meridian";
const HOB = "Head of Brand, Meridian";
const BM_HC = "Brand Manager, Home Care";
const CL = "Creative Lead, Enterprise Marketing";
const COUNSEL = "Claims Counsel, Enterprise Legal";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const ALL_FIVE = ["Sparkle Dish", "Brightwash", "Glow Pure", "Silk Hair", "Hearth Tea"];

const SD_REQ = "Sparkle Dish UK refill pouch shelf launch";
const SD_BACK = "Show the refill pouch against the Brightwash multi-pack result and the CRQ-004 plastic claim status first.";
const BW_REQ = "Brightwash India detergent sachet trial";
const PB_TITLE = "Home Care refill launch playbook";
const GATE_GO = "Concept screen passed: packaging weight study booked; Less packaging claim to follow evidence.";
const PRICE_REASON = "UK retailer cost increase on pouch film; keeps Sparkle Dish margin inside the 2026 plan.";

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
/** Open a Radix select, pick the first option matching `want` (or the first option when fallback). */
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
/** Planning > Intake > New request, filled and submitted. */
async function raiseRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  await choose(page, d.locator("#req-brand"), r.brand);
  await choose(page, d.locator("#req-focus"), null);
  await choose(page, d.locator("#req-goal"), null);
  if (await d.locator("#req-output").isEnabled()) await choose(page, d.locator("#req-output"), /Retail activation/);
  if (r.region && (await d.locator("#req-region").isEnabled())) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), null);
  await d.locator("#req-budget").fill(String(r.budget));
  await d.locator("#req-date").fill(r.by);
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) await personas.first().click();
  await d.getByRole("button", { name: "Submit request" }).click();
  await wait(page, 600);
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
const claimRow = (page, id) => page.getByTestId("claim-queue-row").filter({ hasText: id }).first();
async function signerTile(page) {
  const tile = await page.locator('[data-driver="waitingOnMe"]').innerText().catch(() => "");
  const n = Number((/\d+/.exec(tile) ?? ["-1"])[0]);
  return { tile, n };
}

await person("STK-O02", ME, async (t) => {
  const { page } = t;

  /* ================= a. Home page (the VP of Brand's dashboard) ================= */

  await t.step("a1 Sign-in lands on my home with the VP of Brand drivers", async () => {
    await t.goto("/dashboard");
    const dashRestricted = await isRestricted(page);
    // homes.ts: 'VP of Brand' home is /strategy; /dashboard is outside the role's rights (orgRoles.ts:123-139).
    t.check(dashRestricted || !/\/dashboard/.test(page.url()), "/dashboard is not my home (restricted or redirected), my home is Strategy & goals");
    await t.goto("/strategy");
    t.check(!(await isRestricted(page)), "Strategy & goals opens");
    const drivers = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    for (const k of ["Waiting for my signature", "Assets blocked", "Brands without a complete card", "Tracker moves outside the interval", "Brand health index"])
      t.check(drivers.includes(k), `driver tile "${k}"`);
    t.check(await page.getByTestId("waiting-on-me").isVisible().catch(() => false), '"Waiting on me" card shown');
    t.check(!BAD_VALUE.test(drivers), "no NaN/undefined in tiles");
  });

  await t.step("a2 Home figures are Meridian's, in EUR, for my five brands", async () => {
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length >= 2, `Meridian brands named on my home (${brandsNamed(txt).join(", ")})`);
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined on the page");
    const health = await page.locator('[data-driver="brandHealth"]').innerText().catch(() => "");
    t.check(/\d/.test(health) && /Target/.test(health), `brand health index shows a figure and its target (${health.replace(/\s+/g, " ").slice(0, 80)})`);
    const cards = await page.locator('[data-driver="brandsWithoutCard"]').innerText().catch(() => "");
    t.check(/of 5 brands/.test(cards), `"Brands without a complete card" counts against 5 brands (${cards.replace(/\s+/g, " ").slice(0, 80)})`);
  });

  await t.step("a3 Home is the VP of Brand's, not a generic one", async () => {
    const txt = await mainText(t);
    const chip = await page.getByRole("button", { name: /^Signed in as / }).first().innerText().catch(() => "");
    t.check(/VP of Brand/.test(chip + txt), 'my title "VP of Brand" is shown');
    // Unique to this role (homes.ts): "Waiting for my signature" and "Brands without a complete card". Not the campaign-ops tiles.
    t.check(!/Avg engagement rate|Preorders/.test(txt), "no campaign-operations tiles (engagement, preorders) on a VP of Brand home");
    const { tile, n } = await signerTile(page);
    t.check(n >= 0, `"Waiting for my signature" shows a count (${tile.replace(/\s+/g, " ").slice(0, 60)})`);
  });

  /* ================= b. Workflows ================= */

  // Brand managers' plan requests: one-brand Brand Managers' requests come to the VP of Brand for lead review (STK-006 notes).
  await t.step("b1 Brand Manager, Home Care raises two plan requests", async () => {
    await t.signIn(BM_HC);
    await t.goto("/planning");
    await tab(page, "Intake");
    await raiseRequest(page, { name: SD_REQ, brand: /Sparkle Dish/, region: /United Kingdom/, budget: 120000, by: "2027-02-28" });
    await raiseRequest(page, { name: BW_REQ, brand: /Brightwash|Sparkle Dish/, region: /India/, budget: 45000, by: "2027-01-31" });
    for (const name of [SD_REQ, BW_REQ]) {
      await searchList(page, "requests", name);
      const rt = await row(page, name).first().innerText().catch(() => "");
      t.check(rt.length > 0, `"${name}" listed in Intake`);
      t.check(/VP of Brand|Head of Brand|Waiting/.test(rt), `"${name}" says who it waits on (${rt.slice(0, 120)})`);
    }
  });

  await t.step("b2 I send the Sparkle Dish request back with what to change", async () => {
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(new RegExp(SD_REQ).test(bell) || /request/i.test(bell), "bell tells me a request waits on me");
    await t.goto("/approvals");
    t.check(!(await isRestricted(page)), "Approvals opens");
    const q = leadRow(page, SD_REQ);
    t.check((await q.count()) > 0, 'Sparkle Dish request is under "From your team"');
    if (await q.count()) {
      t.check(/Brand Manager, Home Care/.test(await q.innerText()), "row names who sent it");
      await q.getByRole("button", { name: /^Send back/ }).first().click();
      await confirm(page, "Send back", SD_BACK);
      t.check(/sent back/i.test(await toasts(page)), "toast confirms it went back");
    }
    t.check((await leadRow(page, SD_REQ).count()) === 0, "it leaves my queue");
  });

  await t.step("b3 I approve the Brightwash request on to the CMO", async () => {
    const q = leadRow(page, BW_REQ);
    t.check((await q.count()) > 0, "Brightwash request is in my lead queue");
    if (await q.count()) {
      await q.getByRole("button", { name: /^Approve/ }).first().click();
      await confirm(page, "Approve");
    }
    const r = await intakeRow(t, BW_REQ);
    const rt = await r.innerText().catch(() => "");
    t.check(/Chief Marketing Officer|CMO/.test(rt), `request now waits on the CMO (${rt.slice(0, 120)})`);
    t.check(/€\s?45,000|€45K|45,000/.test(rt), "budget shown as EUR 45,000");
    t.check((await r.getByRole("button", { name: "Approve", exact: true }).count()) === 0, "no CMO-level Approve for me in Intake");
  });

  await t.step("b4 Brand manager sees my reason; CMO decides the Brightwash request", async () => {
    await t.signIn(BM_HC);
    const bell = await openBell(page);
    t.check(/Brightwash multi-pack|sent back|changes/i.test(bell), "Brand Manager is told the Sparkle Dish request came back");
    const r = await intakeRow(t, SD_REQ);
    t.check(/Changes requested|Sent back|Returned|Brightwash multi-pack/i.test(await r.innerText().catch(() => "")), "row shows it was sent back");
    await t.signIn(CMO);
    const cr = await intakeRow(t, BW_REQ);
    const approve = cr.getByRole("button", { name: "Approve", exact: true });
    t.check((await approve.count()) > 0, "CMO can approve the request I cleared");
    if (await approve.count()) { await approve.first().click(); await confirm(page, "Approve"); }
    await t.signIn(ME);
    const mine = await intakeRow(t, BW_REQ);
    t.check(/Approved/.test(await mine.innerText().catch(() => "")), "I see it approved into the plan");
  });

  // Claim sign-off (GRD-001): Creative Lead, then VP of Brand, then Claims Counsel.
  await t.step("b5 Creative Lead signs CRQ-001 and CRQ-004 first", async () => {
    await t.signIn(CL);
    await t.goto("/approvals");
    for (const id of ["CRQ-001", "CRQ-004"]) {
      const q = claimRow(page, id);
      t.check((await q.count()) > 0, `${id} waits on the Creative Lead`);
      if (await q.count()) { await q.getByRole("button", { name: `Approve ${id}` }).click(); await confirm(page, "Approve"); }
    }
  });

  await t.step("b6 My home counts the claims waiting on my signature", async () => {
    await t.signIn(ME);
    await t.goto("/strategy");
    const { tile, n } = await signerTile(page);
    const waiting = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(n >= 2, `"Waiting for my signature" counts CRQ-001 and CRQ-004 (tile: ${tile.replace(/\s+/g, " ").slice(0, 60)})`);
    t.check(/CRQ-001|dried-on grease/.test(waiting), '"Waiting on me" lists the Sparkle Dish claim');
    const bell = await openBell(page);
    t.check(/CRQ-001|claim/i.test(bell), "bell tells me a claim waits on my signature");
  });

  await t.step("b7 I check the proof and sign CRQ-001", async () => {
    await t.goto("/approvals");
    const q = claimRow(page, "CRQ-001");
    t.check((await q.count()) > 0, 'CRQ-001 in "Claims waiting on your signature"');
    const qt = await q.innerText().catch(() => "");
    t.check(/Sparkle Dish/.test(qt) && /Open proof/.test(qt), "row names the brand and links the proof");
    t.check(/Creative Lead/.test(qt), "row shows the Creative Lead already signed");
    if (await q.count()) {
      await q.getByRole("button", { name: "Approve CRQ-001" }).click();
      const d = dlg(page);
      await d.waitFor({ timeout: 4000 });
      t.check(/Claims Counsel|legal/i.test(await d.innerText()), "confirm says it goes on to Claims Counsel next");
      await confirm(page, "Approve", "Soak test INS-002 read: wording matches the in-house result.");
    }
    t.check((await claimRow(page, "CRQ-001").count()) === 0, "CRQ-001 leaves my queue once signed");
  });

  await t.step("b8 I reject CRQ-004 with a reason", async () => {
    const q = claimRow(page, "CRQ-004");
    t.check((await q.count()) > 0, "CRQ-004 in my queue");
    if (await q.count()) {
      await q.getByRole("button", { name: "Reject CRQ-004" }).click();
      await confirm(page, "Reject", "70% less plastic needs the pouch weight study, not a supplier estimate. Resubmit with LCA data.");
    }
    await t.goto("/guardrails?tab=claims");
    const txt = await mainText(t);
    t.check(/CRQ-004[\s\S]{0,300}Rejected|Rejected[\s\S]{0,300}CRQ-004/.test(txt), "claim library shows CRQ-004 rejected");
    t.check((await page.getByRole("button", { name: "Approve CRQ-004" }).count()) === 0, "no second decision on a rejected claim");
  });

  await t.step("b9 Claims Counsel signs CRQ-001; it enters the library", async () => {
    await t.signIn(COUNSEL);
    await t.goto("/approvals");
    const q = claimRow(page, "CRQ-001");
    t.check((await q.count()) > 0, "CRQ-001 reached Claims Counsel after my signature");
    if (await q.count()) { await q.getByRole("button", { name: "Approve CRQ-001" }).click(); await confirm(page, "Approve"); }
    await t.signIn(ME);
    await t.goto("/guardrails?tab=claims");
    const txt = await mainText(t);
    t.check(/dried-on grease/.test(txt), "the Sparkle Dish claim shows in the library");
    t.check(/CRQ-001[\s\S]{0,300}Approved|Approved[\s\S]{0,300}CRQ-001/.test(txt), "CRQ-001 approved");
  });

  // Stage gates (R41): GATE_DECIDER_ROLES = CMO and VP of Brand. IDE-007 Brightwash eco concentrate sits at G1.
  await t.step("b10 I give a Go at G1 on the Brightwash eco concentrate", async () => {
    await t.goto("/ideas/IDE-007");
    t.check(!(await isRestricted(page)), "idea IDE-007 opens for the VP of Brand (stageGates.ts names me a gate decider)");
    const card = page.getByTestId("stage-gate");
    t.check((await card.count()) > 0, "stage-gate card shown");
    const go = card.getByRole("button", { name: "Go", exact: true });
    t.check((await go.count()) > 0, "Go offered to me");
    if (await go.count()) {
      await go.click();
      await confirm(page, "Go", GATE_GO);
      t.check(/Go at G1: IDE-007 moves to G2/.test(await toasts(page)), "toast: IDE-007 moves to G2");
      t.check(/Go at G1 by VP of Brand/.test(await card.innerText().catch(() => "")), "decision on record under my name");
    }
  });

  await t.step("b11 I hold the Silk Hair scalp-care idea at G2 (needs a reason)", async () => {
    await t.goto("/ideas/IDE-006");
    t.check(!(await isRestricted(page)), "idea IDE-006 opens");
    const card = page.getByTestId("stage-gate");
    const hold = card.getByRole("button", { name: "Hold", exact: true });
    t.check((await hold.count()) > 0, "Hold offered");
    if (await hold.count()) {
      await hold.click();
      await confirm(page, "Hold", "Scalp-safe claim CL-2026-014 has no evidence yet; hold until the India dermatology read.");
      t.check(/Hold at G2/.test(await card.innerText().catch(() => "")), "Hold at G2 recorded");
    }
    // Control: the other gate decider can reach the same card.
    await t.signIn(CMO);
    await t.goto("/ideas/IDE-006");
    t.check((await page.getByTestId("stage-gate").count()) > 0, "control: the CMO sees the stage-gate card");
    await t.signIn(ME);
  });

  // Pricing (R05, R64): the VP of Brand raises; the CMO decides the VP's own change.
  await t.step("b12 I raise a list price change on Sparkle Dish UK 500 ml", async () => {
    await t.goto("/company-data?dept=sales-commercial");
    t.check(!(await isRestricted(page)), "Company data opens");
    const raise = page.getByRole("button", { name: "Raise a change to SKU-SD-GB-500" });
    t.check((await raise.count()) > 0, "Raise change offered on SKU-SD-GB-500");
    if (await raise.count()) {
      await raise.click();
      const d = dlg(page);
      await d.waitFor();
      t.check(/Raise a change to SKU-SD-GB-500/.test(await d.innerText()), "dialog names the SKU");
      await d.locator("#price-list-value").fill("3.99");
      await d.locator("#price-list-reason").fill(PRICE_REASON);
      await d.getByRole("button", { name: "Raise change" }).click();
      await wait(page, 600);
    }
    const txt = await mainText(t);
    t.check(/waits on the (CMO|Chief Marketing Officer)/.test(txt), "my own change waits on the CMO");
    t.check(/3\.79/.test(txt), "list keeps 3.79 until it is approved");
    t.check((await page.getByRole("button", { name: /^Approve PCH-/ }).count()) === 0 || /never the person who raised it|raised it/i.test(txt), "no Approve on my own change");
  });

  await t.step("b13 CMO approves; the list shows the new price", async () => {
    await t.signIn(CMO);
    await t.goto("/company-data?dept=sales-commercial");
    const ap = page.getByRole("button", { name: /^Approve PCH-/ }).first();
    t.check((await ap.count()) > 0, "CMO sees Approve on my price change");
    if (await ap.count()) { await ap.click(); await confirm(page, "Approve", "Agreed with UK sales."); }
    await t.signIn(ME);
    const bell = await openBell(page);
    t.check(/SKU-SD-GB-500|price/i.test(bell), "bell tells me the price change was decided");
    await t.goto("/company-data?dept=sales-commercial");
    const sku = await row(page, "SKU-SD-GB-500").first().innerText().catch(() => "");
    t.check(/3\.99/.test(sku), `price list shows 3.99 for SKU-SD-GB-500 (${sku.slice(0, 120)})`);
  });

  // Approval chains (AGOV-004): a brand stage change waits on the VP of Brand.
  await t.step("b14 Head of Brand changes a brand stage; it waits on me", async () => {
    await t.signIn(HOB);
    await t.goto("/approval-governance?tab=chains");
    const edits = page.getByRole("button", { name: /^Edit .* chain for Brightwash/ });
    t.check((await edits.count()) > 0, "Head of Brand can edit a Brightwash chain");
    if (await edits.count()) {
      await edits.first().click();
      const d = dlg(page);
      await d.waitFor();
      const boxes = d.getByRole("combobox");
      let picked = false;
      for (let i = 0; i < (await boxes.count()); i++) {
        const name = (await boxes.nth(i).getAttribute("aria-label")) ?? "";
        if (/brand/i.test(name) && !/legal/i.test(name)) {
          const res = await choose(page, boxes.nth(i), /Head of Brand|VP of Brand|Brand Manager/);
          picked = !!res.picked;
          break;
        }
      }
      t.check(picked, "a brand stage reviewer could be changed");
      await d.getByRole("button", { name: "Save chain" }).click();
      await d.waitFor({ state: "hidden", timeout: 4000 }).catch(() => {});
    }
    const pending = await page.getByTestId("chain-change-pending").first().innerText().catch(() => "");
    t.check(/VP of Brand/.test(pending), `change waits on the VP of Brand (${pending.slice(0, 120)})`);
  });

  await t.step("b15 I approve the brand chain change", async () => {
    await t.signIn(ME);
    await t.goto("/approval-governance?tab=chains");
    t.check(!(await isRestricted(page)), "Approval governance opens");
    const ap = page.getByRole("button", { name: /^Approve .* chain change for Brightwash/ });
    t.check((await ap.count()) > 0, "Approve offered on the Brightwash chain change");
    if (await ap.count()) {
      await ap.first().click();
      if (await page.getByRole("dialog").count()) await confirm(page, "Approve");
      await wait(page);
    }
    t.check((await page.getByRole("button", { name: /^Approve .* chain change for Brightwash/ }).count()) === 0, "nothing waits on me after I approve");
    t.check((await page.getByRole("button", { name: /^Edit .* chain for / }).count()) === 0, "I view chains but do not edit them (approvalgov V)");
  });

  // Playbooks (LRN-004): brand teams' drafts wait on the VP of Brand.
  await t.step("b16 Brand Manager drafts a playbook; I approve it", async () => {
    await t.signIn(BM_HC);
    await t.goto("/learning?tab=playbooks");
    const nb = page.getByRole("button", { name: /New playbook/ });
    t.check((await nb.count()) > 0, "Brand Manager can start a playbook");
    if (await nb.count()) {
      await nb.first().click();
      const d = dlg(page);
      await d.waitFor();
      await d.locator("#playbook-title").fill(PB_TITLE);
      await d.locator("#playbook-summary").fill("How Home Care launches a refill format with a cleared environmental claim.");
      if (await d.locator("#playbook-brand").isEnabled().catch(() => false)) await choose(page, d.locator("#playbook-brand"), /Sparkle Dish/);
      await choose(page, d.locator("#playbook-owner"), /Brand Manager, Home Care/);
      await d.locator("#playbook-steps").fill("Clear the claim before artwork\nCheck the retailer shelf plan\nRead week-4 sell-out before restock");
      await d.getByRole("button", { name: /Create playbook|Save/ }).last().click();
      await wait(page, 600);
      t.check(/waiting on VP of Brand/.test(await mainText(t)), "draft waits on the VP of Brand");
    }
    await t.signIn(ME);
    await t.goto("/learning?tab=playbooks");
    const queue = page.getByTestId("playbook-queue");
    t.check((await queue.count()) > 0 && /waiting on your approval/.test(await queue.innerText()), "playbook drafts waiting on my approval are listed");
    const item = queue.locator("li").filter({ hasText: PB_TITLE }).first();
    if (await item.count()) {
      await item.getByRole("button", { name: "Open" }).click();
      await wait(page);
      await page.getByTestId("playbook-draft").getByRole("button", { name: "Approve", exact: true }).click();
      await confirm(page, "Approve");
      t.check((await page.getByTestId("playbook-queue").locator("li").filter({ hasText: PB_TITLE }).count()) === 0, "approved draft leaves my queue");
    } else t.check(false, `"${PB_TITLE}" in my queue`);
  });

  await t.step("b17 Concept decisions: I may record one, and the page says so", async () => {
    await t.goto("/creative?tab=decisions");
    t.check(!(await isRestricted(page)), "Creative opens");
    const txt = await mainText(t);
    const rec = page.getByRole("button", { name: /^Record a decision on / });
    t.check((await rec.count()) > 0, "Record decision offered to the VP of Brand (creative.ts:323: Creative Lead and VP of Brand approve concepts)");
    t.check(/VP of Brand/.test(txt) || !/The Creative Lead approves each decision/.test(txt), "page copy names the VP of Brand as an approver too");
    if ((await rec.count()) && (await rec.first().isEnabled())) {
      await rec.first().click();
      const d = page.getByTestId("decision-dialog");
      t.check(await d.isVisible().catch(() => false), "decision dialog opens");
      await page.keyboard.press("Escape");
    }
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: what waits on my signature", async () => {
    await t.goto("/strategy");
    const waiting = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(/waiting/.test(waiting), "Waiting on me card has a count");
    const link = page.getByTestId("waiting-row").first().getByRole("link");
    if (await link.count()) { await link.click(); await wait(page); t.check(!(await isRestricted(page)), "the first waiting item opens a page I can see"); }
  });

  await t.step("c2 Read brand health for all five brands", async () => {
    await t.goto("/guardrails?tab=index");
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length === 5, `brand health covers all five brands (${brandsNamed(txt).join(", ")})`);
    t.check(/46(\.0)?/.test(txt), "index target 46.0 shown (SCORE-006)");
    await tab(page, "Brand health tracker");
    t.check(!BAD_VALUE.test(await mainText(t)), "tracker has no NaN/undefined");
  });

  await t.step("c3 Check which brands lack a complete brand card", async () => {
    await t.goto("/architecture");
    t.check(!(await isRestricted(page)), "Brand architecture opens");
    const txt = await mainText(t);
    t.check(brandsNamed(txt).length >= 4, `architecture lists the brands (${brandsNamed(txt).join(", ")})`);
    t.check(/Invest|Grow|Fix|portfolio role|Positioning/i.test(txt), "brand cards show portfolio role or positioning");
  });

  await t.step("c4 Find the claim library entry for Hearth Tea", async () => {
    await t.goto("/guardrails?tab=claims");
    const s = page.getByPlaceholder(/Search/).first();
    if (await s.count()) { await s.fill("Zero added sugar"); await wait(page); }
    const txt = await mainText(t);
    t.check(/Zero added sugar/.test(txt), '"Zero added sugar" found');
    t.check((await page.getByRole("button", { name: /^Withdraw CLM-|^Renew CLM-/ }).count()) === 0, "no Withdraw/Renew for me (Claims Counsel only)");
  });

  await t.step("c5 Look at campaigns for one business unit and export", async () => {
    await t.goto("/campaigns");
    const all = await mainText(t);
    t.check(brandsNamed(all).length >= 3, "campaign list spans the portfolio");
    t.check(!DOLLAR.test(all) && !BAD_VALUE.test(all), "campaigns in EUR, no NaN");
    const bu = page.getByRole("combobox", { name: "Business unit scope" });
    if (await bu.count()) {
      await choose(page, bu.first(), /Beauty & Personal Care/);
      await wait(page, 600);
      const txt = await mainText(t);
      t.check(/Glow Pure|Silk Hair/.test(txt) && !/Hearth Tea/.test(txt), "BPC scope shows only Glow Pure / Silk Hair");
      await choose(page, bu.first(), /All/);
    }
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0, "Export CSV offered (VP rights carry X)");
    if (await exp.count()) {
      const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
      await exp.first().click();
      t.check(!!(await dl), "a CSV downloads");
    }
  });

  await t.step("c6 Check assets blocked on a claim", async () => {
    await t.goto("/dam");
    t.check(!(await isRestricted(page)), "Asset library opens");
    const txt = await mainText(t);
    t.check(/Awaiting Creative Lead \/ VP of Brand|VP of Brand/.test(txt), "a queue of assets awaiting the VP of Brand is shown");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
  });

  await t.step("c7 Ask MarCom what needs my signature", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("Which claims and price changes are waiting on my signature, and which brand is furthest below its brand health target?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/claim|CRQ-/i.test(ans), "answer covers claims");
    t.check(brandsNamed(ans).length >= 1, "answer names a brand");
    t.check(!DOLLAR.test(ans) && !BAD_VALUE.test(ans), "answer in EUR, no NaN");
    await page.keyboard.press("Escape");
  });

  await t.step("c8 Read the price change history", async () => {
    await t.goto("/company-data?dept=sales-commercial");
    const sec = await page.getByRole("region", { name: "Price, pack and SKU changes" }).innerText().catch(() => "");
    t.check(/SKU-SD-GB-500/.test(sec), "my change is in the history");
    t.check(/VP of Brand, Meridian/.test(sec) && /Chief Marketing Officer|CMO/.test(sec), "history says who raised and who decided");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Restricted pages are refused", async () => {
    for (const route of ["/finance", "/reports", "/admin", "/agencies", "/people", "/accounts", "/privacy"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
  });

  await t.step("d2 I cannot raise or approve plan requests myself", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    t.check((await page.getByRole("button", { name: /New request/ }).count()) === 0, "no New request (planning V only)");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line (finance only)");
  });

  await t.step("d3 I cannot propose a claim or lift a legal hold", async () => {
    await t.goto("/guardrails?tab=claims");
    t.check((await page.getByRole("button", { name: /Propose claim/ }).count()) === 0, "no Propose claim (Brand Manager proposes)");
    await t.goto("/assets");
    t.check((await page.getByRole("button", { name: "Lift legal hold" }).count()) === 0, "no Lift legal hold (Claims Counsel only)");
  });

  await t.step("d4 I cannot decide my own price change", async () => {
    await t.goto("/company-data?dept=sales-commercial");
    const raise = page.getByRole("button", { name: "Raise a change to SKU-GP-IN-50G" });
    if (await raise.count()) {
      await raise.click();
      const d = dlg(page);
      await d.waitFor();
      await d.locator("#price-list-value").fill("999");
      await d.locator("#price-list-reason").fill("Glow Pure India cream: align with the premium skincare band.");
      await d.getByRole("button", { name: "Raise change" }).click();
      await wait(page, 600);
    }
    const sec = page.getByRole("region", { name: "Price, pack and SKU changes" });
    const r = sec.locator("li, tr").filter({ hasText: "SKU-GP-IN-50G" }).first();
    t.check((await r.getByRole("button", { name: /^Approve PCH-/ }).count()) === 0, "no Approve on a change I raised");
  });

  await t.step("d5 I cannot close a campaign or edit a chain", async () => {
    await t.goto("/execution?tab=closeout");
    t.check((await page.getByRole("button", { name: /^Close CMP-/ }).count()) === 0, "no Close on campaigns (owners close)");
    await t.goto("/approval-governance?tab=chains");
    t.check((await page.getByRole("button", { name: /^Edit .* chain for / }).count()) === 0, "no Edit on chains");
  });

  await t.step("d6 What I must be able to do is not blocked", async () => {
    for (const route of ["/approvals", "/guardrails", "/architecture", "/creative", "/company-data", "/learning", "/ideas"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens for the VP of Brand`);
    }
  });
});
