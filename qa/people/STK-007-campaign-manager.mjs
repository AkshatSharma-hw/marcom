// Person journey: STK-007 "Campaign Manager, Meridian Marketing" (app role Campaign Manager, all five Meridian brands).
// Run: BASE=http://127.0.0.1:4173/marcomm node qa/people/STK-007-campaign-manager.mjs
// Plan: /mnt/project-files/marcomm/people/STK-007/plan.md. Order: a. dashboard, b. workflows (idea to campaign through the
// stage gate; intake request to funded plan line to campaign, the known PRD gap; creative brief and claims routing; content
// request on the task board; go-live approval routing with request-changes; launch; tracking), c. a day in the life,
// d. permission probes.
// Scenario book S1 steps 9-18 put the Campaign Manager on the plan line, the budget line and the new campaign; S1 step 15
// was the gap "a funded plan line has no Create campaign action" (PLAN-012 now adds it; b12 checks it in the UI).
import { person } from "./_lib.mjs";

const ME = "Campaign Manager, Meridian Marketing";
const CMO = "Chief Marketing Officer, Meridian";
const LEGAL = "Claims Counsel, Enterprise Legal";
const FIN = "Marketing Finance Analyst, Meridian";

const BAD_VALUE = /\bNaN\b|\bundefined\b|Infinity/;
const DOLLAR = /\$\s?\d|\bUSD\b/;
const BRANDS = ["Sparkle Dish", "Brightwash", "Hearth Tea", "Glow Pure", "Silk Hair"];

// Names used across hand-offs.
const IDEA = "Hearth Tea cold-brew sampling on US campuses";
const IDEA_CMP = "Hearth Tea Campus Cold-Brew Sampling — US 2027";
const REQ = "Brightwash Diwali bundle at Bazaar Square, India";
const CMP = "Brightwash Diwali Bundle — India 2027";
const BRIEF = "Brightwash Diwali bundle brief, India";
const TASK = "Diwali bundle shelf talker copy, Hindi and English";
const LINE = "Brightwash festive display test, India";

const state = { ideaId: null, ideaGo: false, lineOpened: false, campaignMade: false, inApproval: false };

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
async function bellText(page) {
  await page.getByRole("button", { name: /^Notifications/ }).first().click();
  await wait(page);
  const pop = await page.locator("[data-radix-popper-content-wrapper]").last().innerText().catch(() => "");
  await page.keyboard.press("Escape");
  return pop;
}

/** Planning > Intake > New request, filled. Leaves the dialog open and returns what was offered. */
async function fillRequest(page, r) {
  await page.getByRole("button", { name: /New request/ }).first().click();
  const d = dlg(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#req-name").fill(r.name);
  const brand = await choose(page, d.locator("#req-brand"), r.brand);
  await choose(page, d.locator("#req-focus"), r.focus ?? null);
  await choose(page, d.locator("#req-goal"), r.goal ?? null);
  if (await d.locator("#req-output").isEnabled()) await choose(page, d.locator("#req-output"), r.output ?? /Retail activation/);
  if (r.region && (await d.locator("#req-region").isEnabled())) await choose(page, d.locator("#req-region"), r.region);
  await choose(page, d.locator("#req-channel"), r.channel ?? null);
  await d.locator("#req-budget").fill(String(r.budget));
  const owner = d.locator("#req-owner");
  if ((await owner.count()) && /Choose an owner/.test(await owner.innerText())) await choose(page, owner, /Campaign Manager/);
  await d.locator("#req-date").fill(r.by ?? "2026-12-15");
  const personas = d.locator("#req-personas").getByRole("checkbox");
  if (await personas.count()) await personas.first().click();
  return { brand };
}

/** The CMO decides a submitted request from its intake row. */
async function cmoDecidesRequest(t, page, name, verb, reason) {
  await t.signIn(CMO);
  await t.goto("/planning");
  await tab(page, "Intake");
  await searchList(page, "requests", name);
  const r = row(page, name);
  t.check((await r.count()) > 0, `CMO sees "${name}" in Intake`);
  await r.getByRole("button", { name: verb, exact: true }).first().click();
  await confirm(page, verb, reason);
}

/** Open my campaign's page from the list. */
async function openCampaign(t, page, name) {
  await t.goto("/campaigns");
  await page.getByPlaceholder("Search campaigns").fill(name.split(" — ")[0]);
  await wait(page);
  const link = page.getByRole("link", { name }).first();
  if (!(await link.count())) return false;
  await link.click();
  await wait(page, 600);
  return true;
}

/** Change status on the campaign page. Returns null when done, else the reason the menu gave. */
async function moveTo(page, to, why) {
  await page.getByRole("button", { name: /Change status/ }).click();
  const item = page.getByRole("menuitem", { name: new RegExp(`^${to}`) }).first();
  if (!(await item.count())) { await page.keyboard.press("Escape"); return `no "${to}" item in the menu`; }
  const blocked = (await item.getAttribute("aria-disabled")) === "true" || (await item.getAttribute("data-disabled")) !== null;
  if (blocked) { const txt = await item.innerText(); await page.keyboard.press("Escape"); return txt; }
  await item.click();
  const d = dlg(page);
  await d.waitFor();
  const reason = d.locator("#campaign-status-reason");
  if (await reason.count()) await reason.fill(why);
  await d.getByRole("button", { name: "Confirm" }).click();
  await wait(page, 600);
  return null;
}

/** The CMO decides the campaign's go-live approval from the inbox. */
async function cmoDecidesGoLive(t, page, verb, comment) {
  await t.signIn(CMO);
  await t.goto("/approvals");
  const link = page.getByTestId("approval-subject").filter({ hasText: /Diwali Bundle/ }).first();
  t.check((await link.count()) > 0, "go-live approval for the Diwali campaign is in the CMO's inbox");
  if (!(await link.count())) return false;
  await link.click();
  await wait(page, 600);
  await page.locator("#approval-comment").fill(comment);
  await page.getByRole("button", { name: verb, exact: true }).click();
  await wait(page, 600);
  return true;
}

await person("STK-007", ME, async (t) => {
  const { page } = t;

  /* ================= a. Dashboard ================= */

  await t.step("a1 Dashboard shows the four summary tiles", async () => {
    await t.goto("/dashboard");
    const summary = page.getByTestId("command-summary");
    t.check(await summary.isVisible(), "summary tile row (command-summary) is visible");
    const txt = await summary.innerText();
    for (const k of ["Campaigns", "Approvals", "Activities", "Risk watch"]) t.check(txt.includes(k), `tile "${k}" present`);
    for (const k of ["Live", "In approval", "At risk", "Completed"]) t.check(txt.includes(k), `Campaigns tile shows "${k}"`);
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined in tiles");
    // Seed: 16 Meridian campaigns across all five brands, the Campaign Manager sees all of them.
    const first = Number((txt.match(/Campaigns\s*(\d+)/) || [])[1] ?? 0);
    t.check(first >= 10, `Campaigns tile counts the whole Meridian pipeline (all brands): ${first}`);
  });

  await t.step("a2 Dashboard figures are Meridian's, all brands, in EUR", async () => {
    const txt = await mainText(t);
    const named = BRANDS.filter((b) => txt.includes(b));
    t.check(named.length >= 3, `dashboard names several Meridian brands (all-brand role): ${named.join(", ")}`);
    t.check(!DOLLAR.test(txt), "no USD/$ amounts (EUR is the reporting currency)");
    t.check(/€/.test(txt), "money on the dashboard shown in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined anywhere on the dashboard");
    // CMP-002 Glow Pure serum (owner STK-007) waits at the CMO: escalated APR-011, so a campaign is In approval.
    const tile = await page.getByTestId("command-summary").locator(":scope > *").first().innerText().catch(() => "");
    t.check(/In approval\s*[1-9]/.test(tile), `Campaigns tile counts CMP-002 In approval (${tile.slice(0, 120)})`);
  });

  await t.step("a3 Dashboard is the Campaign Manager's, not a generic one", async () => {
    const txt = await mainText(t);
    t.check(/Start here as Campaign Manager/.test(txt), '"Start here as Campaign Manager" card is shown');
    for (const [k, d] of [["Campaigns", "Your pipeline"], ["Calendar", "What runs"], ["Approvals", "holding a launch up"], ["Budget", "Spend against each campaign"]]) {
      t.check(txt.includes(k) && txt.includes(d), `Start here link "${k}" (${d})`);
    }
    t.check(/Campaign pipeline/.test(txt), "Campaign pipeline chart shown");
    t.check(/At-risk campaigns/.test(txt), "At-risk campaigns list shown");
    // What a campaign manager starts the day with (role, PRD): spend against budget per campaign and days to launch.
    t.check(/Budget utilization/.test(txt), "Budget utilization tile shown");
    t.check(/days to launch|launch in \d+ days|next launch/i.test(txt), "role driver: days to the next launch (CMP-002 serum launch)");
    t.check(/pacing|spend against|spent/i.test(txt), "role driver: spend or pacing against campaign budget");
    t.check(!/Executive digest/.test(txt), "no Executive digest (CMO and Executive only)");
  });

  /* ================= b. Workflows ================= */

  await t.step("b1 Bell shows my seeded alerts", async () => {
    const bell = page.getByRole("button", { name: /^Notifications/ }).first();
    t.check(await bell.isVisible(), "notification bell visible");
    t.check(/unread/.test((await bell.getAttribute("aria-label")) ?? ""), "bell shows an unread count (NTF-006, NTF-014 seeded)");
    const pop = await bellText(page);
    t.check(/price-off brief|Sparkle Dish UK/i.test(pop), 'bell lists "You own the December price-off brief for Sparkle Dish UK" (NTF-014)');
    t.check(/Zero added sugar|COM-011/i.test(pop), "bell lists the Zero added sugar email freeze (NTF-006)");
  });

  /* ---- Idea to campaign (Ideation hub, stage gate, promote) ---- */

  await t.step("b2 Capture a Hearth Tea campus sampling idea", async () => {
    await t.goto("/ideas");
    await page.getByRole("button", { name: /New idea/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#idea-title").fill(IDEA);
    await d.locator("#idea-description").fill("Hand out Hearth Tea cold-brew sachets at ten US campuses in 2027-Q1, with paid social to students, to grow trial ahead of the summer season.");
    const b = await choose(page, d.locator("#idea-brand"), /Hearth Tea/);
    t.check(b.matched, `Hearth Tea offered (offered: ${b.texts.join(", ")})`);
    t.check(BRANDS.every((x) => b.texts.some((o) => o.includes(x))), "all five Meridian brands offered to an all-brand role");
    await choose(page, d.locator("#idea-bu"), /Food|Refresh/);
    await choose(page, d.locator("#idea-region"), /United States/);
    await d.getByRole("button", { name: "Capture idea" }).click();
    await wait(page, 600);
    const r = row(page, IDEA).first();
    t.check((await r.count()) > 0, "captured idea appears in the hub");
    t.check(/Scored/.test(await r.innerText().catch(() => "")), "idea lands as Scored (rubric runs at capture)");
    const href = await page.getByRole("link", { name: IDEA }).first().getAttribute("href").catch(() => null);
    state.ideaId = href?.match(/IDE-[\w-]+/)?.[0] ?? null;
    t.check(state.ideaId !== null, `idea has an id (${href})`);
  });

  await t.step("b3 Try to promote the idea before any stage-gate decision", async () => {
    const r = row(page, IDEA).first();
    const promote = r.getByRole("button", { name: /Promote to campaign/ });
    t.check((await promote.count()) > 0, "Promote to campaign offered on my Scored idea");
    if (!(await promote.count())) return;
    await promote.click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#promote-name").fill(IDEA_CMP);
    await d.locator("#promote-budget").fill("60000");
    await d.getByRole("button", { name: "Create draft campaign" }).click();
    await wait(page, 600);
    const msg = await toasts(page);
    const refused = /Campaign not created/.test(msg);
    // Expected: a person is told before filling the form that the idea first needs a stage-gate Go (see bug row).
    t.check(!refused, `promotion goes through, or the button says up front what is missing (toast: ${msg.slice(0, 160)})`);
    t.check(!refused || /stage-gate|Go at G/.test(msg), "a refusal names the missing stage-gate Go");
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("b4 I cannot pass the stage gate myself", async () => {
    if (!state.ideaId) return t.check(false, "idea id known");
    await t.goto(`/ideas/${state.ideaId}`);
    const gate = page.getByTestId("stage-gate");
    t.check(await gate.isVisible(), "Stage gate card on the idea");
    t.check(/No gate decision|At G0/.test(await gate.innerText()), "gate shows no decision yet (G0)");
    t.check((await gate.getByRole("button", { name: /^Go$|^Hold$|^Kill$/ }).count()) === 0, "no Go/Hold/Kill for the Campaign Manager (CMO or VP of Brand decide)");
  });

  await t.step("b5 CMO records a Go at the gate", async () => {
    if (!state.ideaId) return t.check(false, "idea id known");
    await t.signIn(CMO);
    const pop = await bellText(page);
    t.check(new RegExp(state.ideaId).test(pop) || /stage gate|idea/i.test(pop), "CMO's bell says an idea waits at a gate");
    await t.goto(`/ideas/${state.ideaId}`);
    const go = page.getByTestId("stage-gate").getByRole("button", { name: "Go", exact: true });
    t.check((await go.count()) > 0, "CMO is offered Go");
    if (await go.count()) { await go.click(); await confirm(page, "Go"); state.ideaGo = true; }
    t.check(/Go at G0/.test(await toasts(page)) || /Go at G0/.test(await mainText(t)), "Go at G0 recorded");
  });

  await t.step("b6 I promote the idea into a draft campaign", async () => {
    await t.signIn(ME);
    await t.goto("/ideas");
    const r = row(page, IDEA).first();
    await r.getByRole("button", { name: /Promote to campaign/ }).click();
    const d = dlg(page);
    await d.waitFor();
    t.check(/EUR|€/.test(await d.innerText()), "budget estimate labelled in EUR");
    await d.locator("#promote-name").fill(IDEA_CMP);
    await d.locator("#promote-objective").fill("Grow Hearth Tea cold-brew trial among US students in 2027-Q1.");
    await d.locator("#promote-budget").fill("60000");
    await d.getByRole("button", { name: "Create draft campaign" }).click();
    await wait(page, 800);
    t.check(!/Campaign not created/.test(await toasts(page)), `promotion accepted (${(await toasts(page)).slice(0, 120)})`);
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: "Cancel" }).click();
    await t.goto("/ideas");
    t.check(/Promoted|Diwali|Campus/.test(await row(page, IDEA).first().innerText().catch(() => "")), "idea shows it was promoted");
    await t.goto("/campaigns");
    await page.getByPlaceholder("Search campaigns").fill("Campus");
    await wait(page);
    const txt = await mainText(t);
    t.check(txt.includes(IDEA_CMP), "promoted campaign listed");
    t.check(/Draft/.test(txt), "promoted campaign is a Draft");
  });

  /* ---- Intake request to funded plan line to campaign (S1 steps 9-16) ---- */

  await t.step("b7 Raise the Brightwash Diwali bundle request", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    const r = await fillRequest(page, { name: REQ, brand: /Brightwash/, region: /India/, channel: /store|In-store|Retail/i, budget: 45000 });
    t.check(r.brand.matched, `Brightwash offered (offered: ${r.brand.texts.join(", ")})`);
    const d = dlg(page);
    t.check(/EUR|€/.test(await d.innerText()), "requested budget labelled in EUR");
    await d.getByRole("button", { name: "Save draft" }).click();
    await wait(page, 600);
    t.check((await mainText(t)).includes(REQ), "request shows under My drafts");
  });

  await t.step("b8 Submit the request to the CMO", async () => {
    const li = page.locator("li").filter({ hasText: REQ }).filter({ has: page.getByRole("button", { name: "Continue" }) });
    await li.getByRole("button", { name: "Continue" }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.getByRole("button", { name: "Submit request" }).click();
    await wait(page, 600);
    const open = await d.isVisible().catch(() => false);
    t.check(!open, `request submits without form errors ${open ? (await d.innerText()).slice(0, 200) : ""}`);
    if (open) await d.getByRole("button", { name: "Cancel" }).click();
    await searchList(page, "requests", REQ);
    const rt = await row(page, REQ).first().innerText().catch(() => "");
    t.check(/Submitted/.test(rt), "status Submitted");
    t.check(/Chief Marketing Officer|CMO/.test(rt), "row says it waits on the CMO");
    t.check(/€/.test(rt) && !DOLLAR.test(rt), "amount in EUR");
  });

  await t.step("b9 CMO asks for changes on the request", async () => {
    await cmoDecidesRequest(t, page, REQ, "Request changes", "Bring it to EUR 40k: the display test needs fewer stores.");
    t.check(/Draft|Changes requested/.test(await row(page, REQ).first().innerText().catch(() => "")), "request goes back to me");
  });

  await t.step("b10 I read the note and resubmit at EUR 40k", async () => {
    await t.signIn(ME);
    const pop = await bellText(page);
    t.check(/Brightwash Diwali|changes/i.test(pop), "bell tells me the CMO asked for changes");
    await t.goto("/planning");
    await tab(page, "Intake");
    await searchList(page, "requests", REQ);
    await row(page, REQ).getByRole("button", { name: REQ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    t.check(/Changes requested by/.test(await d.innerText()), "dialog shows the CMO's note");
    await d.locator("#req-budget").fill("40000");
    await d.getByRole("button", { name: /Submit request|Resubmit/ }).first().click();
    await wait(page, 600);
    const rt = await row(page, REQ).first().innerText().catch(() => "");
    t.check(/Submitted/.test(rt) && /40/.test(rt), `back to Submitted at EUR 40k (${rt.slice(0, 120)})`);
  });

  await t.step("b11 CMO approves; Finance Analyst funds the line", async () => {
    await cmoDecidesRequest(t, page, REQ, "Approve");
    t.check(/entered the annual plan/.test(await toasts(page)) || /Approved/.test(await row(page, REQ).first().innerText().catch(() => "")), "request enters the annual plan");
    await t.signIn(FIN);
    await t.goto("/planning");
    await tab(page, "Budget");
    await searchList(page, "budget-lines", REQ.slice(0, 25));
    const btn = row(page, REQ.slice(0, 25)).first().getByRole("button", { name: "Approve line" });
    t.check((await btn.count()) > 0, "Approve line offered to the Finance Analyst");
    if (await btn.count()) { await btn.click(); await confirm(page, "Approve"); }
    t.check(!/Awaiting/.test(await row(page, REQ.slice(0, 25)).first().innerText().catch(() => "")), "EUR 40k line funded without a CFO step (below the limit)");
  });

  await t.step("b12 I start the campaign from the funded plan line (PRD gap: plan line to campaign)", async () => {
    await t.signIn(ME);
    const pop = await bellText(page);
    t.check(/annual plan|funded|approved/i.test(pop), "bell tells me the request is in the plan or funded (S1 step 9/13 gap)");
    await t.goto("/planning");
    await tab(page, "Annual plan");
    const open = page.getByRole("button", { name: `Open details for ${REQ}` }).first();
    t.check((await open.count()) > 0, "funded line listed in the annual plan");
    if (!(await open.count())) return;
    await open.click();
    await wait(page);
    const sheet = page.getByRole("dialog").last();
    t.check(/Finance approved/.test(await sheet.innerText()), "line sheet says Finance approved");
    const create = page.getByTestId("create-campaign-from-line").getByRole("button", { name: "Create campaign" });
    t.check((await create.count()) > 0, 'funded line offers "Create campaign" (S1 step 15 gap)');
    if (!(await create.count())) return;
    await create.click();
    await page.waitForURL(/\/campaigns/, { timeout: 5000 }).catch(() => {});
    await wait(page, 600);
    const d = dlg(page);
    state.lineOpened = await d.isVisible().catch(() => false);
    t.check(state.lineOpened, "New campaign opens from the line");
  });

  await t.step("b13 New campaign carries the line's brand, market and funded amount", async () => {
    if (!state.lineOpened) return t.check(false, "New campaign dialog open from the plan line");
    const d = dlg(page);
    const txt = await d.innerText();
    t.check(/Brightwash/.test(txt), "brand Brightwash carried from the line");
    t.check(/40[,.\s]?000|40k/i.test(txt), "funded EUR 40,000 carried (held, not typed)");
    t.check(!DOLLAR.test(txt), "no USD in the dialog");
    await d.getByLabel("Name", { exact: true }).fill(CMP);
    await choose(page, d.getByRole("combobox", { name: "Type" }), /seasonal/i);
    await choose(page, d.getByRole("combobox", { name: "Classification" }), /Internal/);
    const start = d.getByLabel("Start date");
    if (!(await start.inputValue())) await start.fill("2027-01-04");
    const end = d.getByLabel("End date");
    if (!(await end.inputValue())) await end.fill("2027-02-28");
    const goal = d.getByRole("combobox", { name: "Goal" });
    if ((await goal.count()) && /No goal|Choose/.test(await goal.innerText())) await choose(page, goal, null);
    const create = d.getByRole("button", { name: /Create draft/ });
    t.check(await create.isEnabled(), `Create draft enabled (errors: ${(await d.innerText()).match(/(Choose|Enter|Pick|Set)[^.\n]*/g)?.slice(0, 3).join("; ") ?? "none"})`);
    if (await create.isEnabled()) { await create.click(); await wait(page, 800); state.campaignMade = true; }
    else await d.getByRole("button", { name: "Cancel" }).click();
    t.check(await openCampaign(t, page, CMP), "new campaign listed and opens");
    const head = await mainText(t);
    t.check(/Draft/.test(head), "campaign is Draft");
    t.check(/plan line|funded|PLN-/i.test(head), "campaign page traces back to its funded plan line");
    await t.goto("/planning");
    await tab(page, "Annual plan");
    const again = page.getByRole("button", { name: `Open details for ${REQ}` }).first();
    if (await again.count()) {
      await again.click();
      await wait(page);
      t.check((await page.getByTestId("create-campaign-from-line").count()) === 0, "line no longer offers Create campaign once it has its campaign");
      await page.keyboard.press("Escape");
    }
  });

  await t.step("b14 Link the campaign to its goal and focus area, then move it to Planned", async () => {
    await t.goto("/execution");
    await tab(page, "Campaign records");
    const btn = page.getByRole("button", { name: CMP }).first();
    t.check((await btn.count()) > 0, "my campaign listed in Campaign records");
    if (await btn.count()) {
      await btn.click();
      const d = dlg(page);
      await d.waitFor();
      const focus = d.locator("#exec-focus");
      if ((await focus.count()) && /Choose|No focus/.test(await focus.innerText())) await choose(page, focus, null);
      const goal = d.locator("#exec-goal");
      if ((await goal.count()) && /Choose|No goal/.test(await goal.innerText())) await choose(page, goal, null);
      const save = d.getByRole("button", { name: "Save record" });
      t.check((await save.count()) > 0, "Save record offered to the Campaign Manager");
      if (await save.count()) await save.click();
      await wait(page, 600);
      if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Cancel|Close/ }).first().click();
    }
    if (!(await openCampaign(t, page, CMP))) return t.check(false, "campaign opens");
    const why = await moveTo(page, "Planned", "Funded line EUR 40k; display test planned for Bazaar Square.");
    t.check(why === null, `Draft to Planned (${why ?? "ok"})`);
    t.check(/Planned/.test(await mainText(t)), "campaign shows Planned");
  });

  await t.step("b15 Write the creative brief with a mandatory claim", async () => {
    await t.goto("/creative");
    await tab(page, "Briefs");
    await page.getByRole("button", { name: /New brief/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#brief-title").fill(BRIEF);
    const brand = d.getByRole("combobox", { name: "Brand *" });
    if (await brand.count()) await choose(page, brand, /Brightwash/);
    const product = d.getByRole("combobox", { name: "Product *" });
    if (await product.count()) await choose(page, product, null);
    const camp = await choose(page, d.getByRole("combobox", { name: "Campaign *" }), /Diwali Bundle/);
    t.check(camp.matched, `my Diwali campaign offered on the brief (offered: ${camp.texts.slice(0, 5).join(", ")})`);
    const style = d.getByRole("combobox", { name: "Brief style *" });
    if (await style.count()) await choose(page, style, /B2C/);
    await d.locator("#brief-objective").fill("Lift Brightwash bundle sales at Bazaar Square India during Diwali 2027 against a matched control store set.");
    await d.locator("#brief-audience").fill("Household purchasers, urban India.");
    await d.locator("#brief-message").fill("Festive colours stay bright: two packs, one price.");
    await d.locator("#brief-proof").fill("Colour care claim from the claim library.");
    await d.locator("#brief-cta").fill("Pick up the Diwali bundle in store");
    await choose(page, d.getByRole("combobox", { name: "Tone *" }), null);
    await d.locator("#brief-deadline").fill("2026-12-18");
    const ch = d.getByRole("group", { name: "Channels *" }).getByRole("checkbox");
    if (await ch.count()) await ch.first().click();
    const claims = d.getByRole("group", { name: "Mandatory claims" }).getByRole("checkbox");
    t.check((await claims.count()) > 0, "library claims offered as mandatory claims");
    if (await claims.count()) await claims.first().click();
    await d.getByRole("button", { name: "Save brief" }).click();
    await wait(page, 600);
    const saved = !(await d.isVisible().catch(() => false));
    t.check(saved, "brief saves");
    if (!saved) await d.getByRole("button", { name: "Cancel" }).click();
    await tab(page, /Claims review/);
    const rt = await row(page, BRIEF).first().innerText().catch(() => "");
    t.check(/Awaiting review/.test(rt), "brief routed to Claims review, Awaiting review");
    t.check((await row(page, BRIEF).first().getByRole("button", { name: /^Clear claims on|^Send back/ }).count()) === 0, "I cannot clear claims on my own brief");
  });

  await t.step("b16 Claims Counsel clears the brief", async () => {
    await t.signIn(LEGAL);
    await t.goto("/creative");
    await tab(page, /Claims review/);
    const r = row(page, BRIEF).first();
    t.check((await r.count()) > 0, "Claims Counsel sees the brief");
    const clear = r.getByRole("button", { name: /^Clear claims on/ });
    if (await clear.count()) { await clear.click(); await confirm(page, "Clear"); }
    t.check(/Cleared/.test(await row(page, BRIEF).first().innerText().catch(() => "")), "brief claims Cleared");
  });

  await t.step("b17 I raise the content request on the task board", async () => {
    await t.signIn(ME);
    await t.goto("/execution");
    await tab(page, "Task board");
    const c = await choose(page, page.getByRole("combobox", { name: "Campaign" }).first(), /Diwali Bundle/);
    t.check(c.matched, "Diwali campaign offered on the task board");
    await page.getByRole("button", { name: /New task/ }).first().click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#exec-task-title").fill(TASK);
    const owner = d.getByRole("combobox", { name: "Owner" });
    if (await owner.count()) {
      const o = await choose(page, owner, /Content|Copywriter|Creative|Brand Manager/);
      t.check(o.texts.length > 1, `owners offered from the campaign team (${o.texts.slice(0, 4).join(", ")})`);
    }
    await d.locator("#exec-task-start").fill("2026-12-01");
    await d.locator("#exec-task-due").fill("2026-12-12");
    await d.getByRole("button", { name: "Save task" }).click();
    await wait(page, 600);
    t.check((await page.getByText(TASK).count()) > 0, "content task card on the board");
  });

  await t.step("b18 Submit the campaign for go-live; it routes to the CMO", async () => {
    if (!(await openCampaign(t, page, CMP))) return t.check(false, "campaign opens");
    const why = await moveTo(page, "In Approval", "Brief cleared by legal, content task raised, funded EUR 40k.");
    t.check(why === null, `Planned to In Approval offered (${why ?? "ok"})`);
    const head = await mainText(t);
    state.inApproval = /In Approval/.test(head);
    t.check(state.inApproval, "campaign shows In Approval");
    t.check(/Chief Marketing Officer|CMO/.test(head), "approval route names the CMO");
    await t.goto("/approvals");
    t.check((await page.getByTestId("approval-subject").filter({ hasText: /Diwali Bundle/ }).count()) === 0 || !/Approve/.test(await mainText(t)), "the approval is not in my own queue to decide");
  });

  await t.step("b19 CMO requests changes on the go-live", async () => {
    const ok = await cmoDecidesGoLive(t, page, "Request changes", "Add the control-store list to the brief before go-live.");
    t.check(ok, "CMO decided");
  });

  await t.step("b20 I see the change request and resubmit", async () => {
    await t.signIn(ME);
    const pop = await bellText(page);
    t.check(/Diwali|changes/i.test(pop), "bell tells me the go-live needs changes");
    if (!(await openCampaign(t, page, CMP))) return t.check(false, "campaign opens");
    t.check(/Planned/.test(await mainText(t)), "campaign back to Planned after Request changes");
    const why = await moveTo(page, "In Approval", "Control-store list added to the brief.");
    t.check(why === null, `resubmitted (${why ?? "ok"})`);
  });

  await t.step("b21 CMO approves the go-live", async () => {
    const ok = await cmoDecidesGoLive(t, page, "Approve", "Approved for go-live on 4 January.");
    t.check(ok && /\/approvals/.test(page.url()), "CMO decided and is back in the inbox");
  });

  await t.step("b22 I launch the campaign", async () => {
    await t.signIn(ME);
    if (!(await openCampaign(t, page, CMP))) return t.check(false, "campaign opens");
    t.check(/Approved/.test(await mainText(t)), "campaign shows Approved");
    const why = await moveTo(page, "Live", "Go-live approved by the CMO.");
    t.check(why === null, `Approved to Live offered (${why ?? "ok"})`);
    t.check(/Live/.test(await mainText(t)), "campaign is Live");
  });

  await t.step("b23 I track the new campaign", async () => {
    const txt = await mainText(t);
    t.check(/KPI|target|attainment/i.test(txt), "KPI section on the campaign");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget and spend in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined on a new campaign with no spend yet");
    await t.goto("/calendar");
    t.check((await mainText(t)).includes("Diwali") || (await mainText(t)).includes("Brightwash"), "campaign or its task on the calendar");
    await t.goto("/dashboard");
    t.check(/Diwali Bundle/.test(await mainText(t)), "dashboard names the new campaign (pipeline, upcoming or at-risk lists)");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: what is holding the serum launch up", async () => {
    await t.goto("/approvals");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Approvals opens");
    t.check(/Serum|CMP-002|APR-011/.test(txt), "the escalated go-live approval for the Glow Pure serum (APR-011) is visible");
    t.check(/Escalated|past SLA|overdue/i.test(txt), "its escalated or late state shows");
  });

  await t.step("c2 Find my live campaigns", async () => {
    await t.goto("/campaigns");
    const live = page.getByRole("radiogroup", { name: "Filter campaigns by status" }).getByRole("radio", { name: /^Live/ });
    if (await live.count()) await live.first().click();
    await wait(page);
    const txt = await mainText(t);
    t.check(/Hearth Tea Club Pack Value — US/.test(txt), "CMP-003 Hearth Tea Club Pack Value listed as Live");
    t.check(/Brightwash Big Pack Value — India/.test(txt), "CMP-014 Brightwash Big Pack Value listed as Live");
    t.check(!/Zero Added Sugar/.test(txt), "paused CMP-005 is not under Live");
  });

  await t.step("c3 Check the paused Zero Added Sugar campaign", async () => {
    await t.goto("/campaigns/CMP-005");
    const txt = await mainText(t);
    t.check(/Paused/.test(txt), "CMP-005 shows Paused");
    t.check(/freeze|crisis|claim/i.test(txt), "page says why (claim freeze)");
    const why = await moveTo(page, "Live", "Try to resume.").catch((e) => e.message);
    t.check(why !== null, `resume to Live is refused during the freeze (${why ?? "it went Live"})`);
  });

  await t.step("c4 See spend against each campaign", async () => {
    await t.goto("/budget");
    const txt = await mainText(t);
    t.check(!(await isRestricted(page)), "Budget opens");
    t.check(/€/.test(txt) && !DOLLAR.test(txt), "budget in EUR");
    t.check(!BAD_VALUE.test(txt), "no NaN/undefined");
    t.check(BRANDS.filter((b) => txt.includes(b)).length >= 2, "budget covers several brands");
  });

  await t.step("c5 Export the campaign list for the weekly status meeting", async () => {
    await t.goto("/campaigns");
    const exp = page.getByRole("button", { name: /Export CSV/ });
    t.check((await exp.count()) > 0 && (await exp.first().isEnabled()), "Export CSV offered and enabled");
    if ((await exp.count()) && (await exp.first().isEnabled())) {
      const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
      await exp.first().click();
      const file = await dl;
      t.check(file !== null && /campaigns/.test(file?.suggestedFilename() ?? ""), "campaigns.csv downloads");
    }
  });

  await t.step("c6 Ask MarCom which campaigns are at risk", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    const box = page.getByPlaceholder(/Ask about approvals, risk, budget, policy/);
    await box.fill("Which of my campaigns are at risk, and what is blocking the Glow Pure serum launch?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 3000);
    const ans = await page.getByLabel("MarCom copilot").innerText().catch(() => "");
    t.check(/serum|Glow Pure|CMP-002|APR-011/i.test(ans), "answer is about the serum launch");
    t.check(!DOLLAR.test(ans), "answer gives money in EUR");
    await page.keyboard.press("Escape");
  });

  await t.step("c7 Open the price-off brief I own (sign-off due tomorrow)", async () => {
    await t.goto("/approvals");
    const txt = await mainText(t);
    t.check(/price-off|BRF-008|APR-008/i.test(txt), "BRF-008 sign-off (APR-008, CMO) visible from Approvals");
    await t.goto("/calendar");
    const cal = await mainText(t);
    t.check(BRANDS.filter((b) => cal.includes(b)).length >= 2, "calendar shows several brands' work");
  });

  await t.step("c8 Read how Brightwash Big Pack Value is tracking", async () => {
    await t.goto("/campaigns/CMP-014");
    const txt = await mainText(t);
    t.check(/Live/.test(txt), "CMP-014 Live");
    t.check(/KPI|target|attainment/i.test(txt), "KPI shown (KPI-004)");
    t.check(/€/.test(txt) && !DOLLAR.test(txt) && !BAD_VALUE.test(txt), "money in EUR, no NaN");
    await t.goto("/performance");
    t.check(!(await isRestricted(page)) && !BAD_VALUE.test(await mainText(t)), "Performance opens with clean numbers");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Cannot approve the go-live of my own serum campaign", async () => {
    await t.goto("/approvals/APR-011");
    const txt = await mainText(t);
    t.check(/Serum|CMP-002/.test(txt), "APR-011 opens read-only for its requester");
    t.check((await page.getByRole("button", { name: "Approve", exact: true }).count()) === 0, "no Approve on the CMO's approval");
    t.check((await page.getByRole("button", { name: "Reject", exact: true }).count()) === 0, "no Reject on the CMO's approval");
  });

  await t.step("d2 Cannot decide plan requests or fund plan lines", async () => {
    await t.goto("/planning");
    await tab(page, "Intake");
    t.check((await page.getByRole("button", { name: /^Approve$|^Reject$|^Request changes$/ }).count()) === 0, "no Approve/Reject/Request changes in Intake (CMO decides)");
    await tab(page, "Budget");
    t.check((await page.getByRole("button", { name: "Approve line" }).count()) === 0, "no Approve line in Planning (finance decides)");
  });

  await t.step("d3 Cannot approve my own budget line", async () => {
    await t.goto("/finance");
    t.check(!(await isRestricted(page)), "Budget governance opens");
    await tab(page, "Budget structure");
    const add = page.getByRole("button", { name: /Add line/ }).first();
    t.check((await add.count()) > 0, "Add line offered to the budget owner");
    if (!(await add.count())) return;
    await add.click();
    const d = dlg(page);
    await d.waitFor();
    await d.locator("#line-name").fill(LINE);
    for (const [name, want] of [["Brand", /Brightwash/], ["Product", null], ["Business unit", /Home/], ["Region", /India/], ["Channel", null], ["Category", null]]) {
      const c = d.getByRole("combobox", { name });
      if (await c.count()) await choose(page, c.first(), want);
    }
    await d.locator("#line-amount").fill("20000");
    await d.getByRole("button", { name: "Save line" }).click();
    await wait(page, 600);
    if (await d.isVisible().catch(() => false)) await d.getByRole("button", { name: /Cancel/ }).click();
    const r = row(page, LINE).first();
    t.check((await r.count()) > 0, "my new line listed as Draft");
    const approve = r.getByRole("button", { name: `Approve ${LINE}` });
    t.check((await approve.count()) === 0 || (await approve.isDisabled()), "Approve is absent or disabled on my own line");
    t.check(/own|another budget owner|CFO/i.test(await r.innerText().catch(() => "")), "row says someone else must approve it");
  });

  await t.step("d4 Restricted pages are refused", async () => {
    for (const route of ["/admin", "/company-data", "/ai-context", "/reports", "/pr", "/internal", "/architecture"]) {
      await t.goto(route);
      t.check(await isRestricted(page), `${route} shows "This area is restricted"`);
    }
    t.check((await page.getByRole("button", { name: "Request access" }).count()) > 0, "restricted page offers Request access");
  });

  await t.step("d5 Brand rulebook is open to the person who writes briefs", async () => {
    await t.goto("/rulebook");
    t.check(!(await isRestricted(page)), "/rulebook opens for the Campaign Manager (see bug row: rbac.ts:341)");
  });

  await t.step("d6 Cannot declare a crisis", async () => {
    await t.goto("/governance");
    t.check(!(await isRestricted(page)), "Governance opens (reads it, raises waivers)");
    t.check((await page.getByRole("button", { name: /Declare/ }).count()) === 0, "no Declare crisis button (crisis.ts canOfferDeclare)");
  });

  await t.step("d7 Pages this role needs are open", async () => {
    for (const route of ["/campaigns", "/ideas", "/planning", "/execution", "/creative", "/approvals", "/budget", "/finance", "/calendar", "/performance", "/journeys", "/adtech", "/agencies", "/assets"]) {
      await t.goto(route);
      t.check(!(await isRestricted(page)), `${route} opens`);
    }
  });
});
