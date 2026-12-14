// STK-001 Chief Marketing Officer, Meridian (app role CMO).
// Journey: dashboard, FY2027 total and budget chain with the Chief Executive acting as CFO,
// budget lines, moves between brands, planning intake, campaign/brief approvals, KPI dictionary,
// Hearth Tea crisis, board pack and scorecard, a day in the life, and permission probes.
// Plan and coverage: /mnt/project-files/marcomm/people/STK-001/plan.md
import { person } from "./_lib.mjs";

const ME = "Chief Marketing Officer, Meridian";
const CFO = "Chief Executive, Meridian Consumer Group"; // acts as CFO (CFO_ROLE = 'Executive')
const CAMPAIGN_MANAGER = "Campaign Manager, Meridian Marketing";
const BM_HOME_CARE = "Brand Manager, Home Care";

/* ---------- small helpers ---------- */
const BAD = /\bNaN\b|\bundefined\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Choose an option in a Radix select found by its accessible name. */
async function pick(page, label, option, scope = page) {
  await scope.getByRole("combobox", { name: label }).first().click();
  const opts = page.getByRole("option");
  const target = option ? opts.filter({ hasText: option }).first() : opts.first();
  await target.click();
}

/** Fill the shared DecisionConfirm dialog and press its verb. */
async function confirmDecision(page, verb, note) {
  const dlg = page.getByTestId("decision-confirm").or(page.getByRole("dialog")).first();
  await dlg.waitFor({ state: "visible", timeout: 8000 });
  if (note) await dlg.locator("textarea").first().fill(note);
  await dlg.getByRole("button", { name: verb }).last().click();
  await page.waitForTimeout(400);
}

async function tab(page, name) {
  await page.getByRole("tab", { name }).first().click();
  await page.waitForTimeout(300);
}

const visible = (loc) => loc.first().isVisible().catch(() => false);
const count = (loc) => loc.count().catch(() => 0);

await person("STK-001", ME, async (t) => {
  const { page } = t;
  page.setDefaultTimeout(8000);
  /* window.print would open a dialog in a headed run; record the call instead. */
  await page.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });

  /* =============================== a. Dashboard =============================== */

  await t.step("a1 Dashboard shows the CMO executive view", async () => {
    await t.goto("/dashboard");
    const text = await t.text();
    t.check(/Command center/.test(text), "page title 'Command center'");
    t.check(/Meridian Consumer Group/.test(text), "overview names Meridian Consumer Group");
    for (const tile of ["Campaigns", "Approvals", "Activities", "Risk watch", "Total reach", "Avg engagement rate", "Conversions", "Budget utilization"]) {
      t.check(text.includes(tile), `KPI tile '${tile}'`);
    }
    t.check(/Executive digest/.test(text), "Executive digest card (CMO and Chief Executive only)");
    t.check(/Brand health index/i.test(text), "Brand health index tile beside the digest");
    t.check(/waiting on you/i.test(text), "Approvals tile counts what waits on the CMO");
    t.check(/active crisis incident/i.test(text), "digest names the active Hearth Tea incident");
    t.check(/Hearth Tea label claim complaints/i.test(text), "Needs your attention lists the Hearth Tea crisis");
    t.check(/Sparkle Dish|Glow Pure|Silk Hair|Hearth Tea|Brightwash/.test(text), "Meridian brands appear");
    t.check(!BAD.test(text), "no NaN / undefined on the dashboard");
    t.check(!/\$\s?\d/.test(text), "no dollar amounts (EUR company)");
  });

  await t.step("a2 Dashboard has CMO-specific pointers, not a generic page", async () => {
    const text = await t.text();
    const cmoOnly = /The roll-up you present from|Decisions queued in your name/.test(text);
    t.check(cmoOnly || !(await visible(page.getByText("Start here"))), "Start here shows the CMO pointers (Board pack 'The roll-up you present from', Approvals 'Decisions queued in your name')");
    const approvals = await page.getByTestId("command-summary").innerText().catch(() => "");
    const m = approvals.match(/Approvals\s*\n?\s*(\d+)/);
    t.check(m && Number(m[1]) >= 3, `Approvals tile shows at least 3 waiting on the CMO (APR-002, APR-008, APR-011), got '${m?.[1] ?? "?"}'`);
    /* Expected to fail today: the CMO's planning-intake and KPI decisions are not counted anywhere on the dashboard. */
    t.check(/intake|plan request|request(s)? to decide/i.test(text), "dashboard counts plan requests waiting on the CMO (5 Submitted in seed)");
  });

  /* ================= b. FY2027 total: CMO proposes, CFO decides (S4 steps 18-22, E1) ================= */

  let totalBefore = "";
  await t.step("b1 CMO reads Total and allocation in euros", async () => {
    await t.goto("/finance?tab=total");
    totalBefore = await page.getByTestId("total-amount").innerText().catch(() => "");
    const text = await t.text();
    t.check(/€/.test(totalBefore), `total budget shown in euros, got '${totalBefore}'`);
    t.check(/Allocation to brands|Budgets by brand/i.test(text), "brand allocation table visible");
    t.check(/Propose a change/.test(text), "CMO sees 'Propose a change' (proposer)");
    t.check(!(await visible(page.getByRole("button", { name: "Set allocations" }))), "CMO has no 'Set allocations' (CFO's)");
    t.check(/Chief Executive, Meridian Consumer Group/.test(text), "role note names the Chief Executive as CFO");
    t.check(!BAD.test(text), "no NaN / undefined");
  });

  await t.step("b2 CMO proposes 8.5% of revenue and sends it to the CFO", async () => {
    await page.locator("#total-pct-input").fill("8.5");
    t.check(await visible(page.getByTestId("total-next")), "'New total' preview appears before sending");
    await page.locator("#total-reason").fill("FY2027 plan: base case SC-01 adds 3.5% volume; fund the Silk Hair and Glow Pure Grow roles.");
    await page.getByRole("button", { name: /^Send to the CFO$/ }).click();
    await page.waitForTimeout(500);
    const pending = page.getByTestId("pending-total");
    t.check(await visible(pending), "change shows as In approval");
    const ptext = await pending.innerText().catch(() => "");
    t.check(/8\.5/.test(ptext) && /Chief Marketing Officer/.test(ptext), "pending row reads 8.5% proposed by the CMO");
    t.check(!(await visible(page.getByRole("button", { name: "Approve change" }))), "CMO cannot approve own total (no Approve change)");
  });

  await t.step("b3 Chief Executive (as CFO) requests changes on the total", async () => {
    await t.signIn(CFO);
    await t.goto("/finance?tab=total");
    t.check(await visible(page.getByTestId("pending-total")), "CFO sees the pending change");
    await page.getByRole("button", { name: "Request changes" }).first().click();
    await confirmDecision(page, /Request changes/, "Hold at 8.4%: October close was only +1.0% on budget.");
    t.check(!(await visible(page.getByTestId("pending-total"))), "no longer pending after request changes");
  });

  await t.step("b4 CMO sees the note and resubmits 8.4%", async () => {
    await t.signIn(ME);
    await t.goto("/finance?tab=total");
    const ret = await page.getByTestId("total-returned").innerText().catch(() => "");
    t.check(/8\.4%|October close/.test(ret), `CMO sees the CFO's note, got '${ret.slice(0, 80)}'`);
    await page.locator("#total-pct-input").fill("8.4");
    await page.locator("#total-reason").fill("Revised to 8.4% as the CFO asked; trade spend stays with Sales at 22.5%.");
    await page.getByRole("button", { name: /Resubmit .* to the CFO|Send to the CFO/ }).click();
    await page.waitForTimeout(500);
    t.check(await visible(page.getByTestId("pending-total")), "resubmitted change is In approval");
  });

  await t.step("b5 Chief Executive approves the total", async () => {
    await t.signIn(CFO);
    await t.goto("/finance?tab=total");
    await page.getByRole("button", { name: "Approve change" }).click();
    await confirmDecision(page, /Approve change/, "Approved for FY2027.");
    t.check(!(await visible(page.getByTestId("pending-total"))), "nothing left pending");
  });

  await t.step("b6 CMO sees the approved total at 8.4%", async () => {
    await t.signIn(ME);
    await t.goto("/finance?tab=total");
    const pct = await page.getByTestId("total-pct").innerText().catch(() => "");
    const amount = await page.getByTestId("total-amount").innerText().catch(() => "");
    t.check(/8\.4/.test(pct), `total now set at 8.4%, got '${pct}'`);
    t.check(amount !== totalBefore && /€/.test(amount), `total amount changed and in euros ('${totalBefore}' -> '${amount}')`);
    t.check(/Approved/.test(await t.text()), "Changes to the total lists an Approved change");
  });

  /* ================= b. Budget line: CMO raises, CFO approves (S4 steps 28, 50-53) ================= */

  const LINE = "Silk Hair India salon-to-shelf push FY2027";
  await t.step("b7 CMO adds a Silk Hair budget line", async () => {
    await t.goto("/finance?tab=structure");
    await page.getByRole("button", { name: "Add line" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor();
    await dlg.locator("#line-name").fill(LINE);
    await pick(page, "Brand", "Silk Hair", dlg);
    await pick(page, "Business unit", /Beauty/, dlg).catch(() => pick(page, "Business unit", null, dlg));
    await pick(page, "Region", "India", dlg).catch(() => pick(page, "Region", null, dlg));
    await pick(page, "Channel", null, dlg);
    await pick(page, "Category", "Performance", dlg);
    await dlg.locator("#line-amount").fill("180000");
    t.check(/EUR|€/.test(await dlg.innerText()), "amount field labelled in euros");
    await dlg.getByRole("button", { name: "Save line" }).click();
    await page.waitForTimeout(500);
    t.check(!(await visible(page.getByRole("dialog"))), "dialog closes on save (no validation errors)");
    await page.getByLabel("Search finance-lines").fill("salon-to-shelf").catch(() => {});
    t.check(await visible(page.getByRole("row").filter({ hasText: LINE })), "new line listed in Budget structure");
    t.check(!(await visible(page.getByRole("button", { name: `Approve ${LINE}` }))), "CMO has no Approve on lines (CFO's)");
  });

  await t.step("b8 Chief Executive approves the line, CMO sees Approved", async () => {
    await t.signIn(CFO);
    await t.goto("/finance?tab=structure");
    await page.getByLabel("Search finance-lines").fill("salon-to-shelf").catch(() => {});
    const approve = page.getByRole("button", { name: `Approve ${LINE}` });
    t.check(await visible(approve), "CFO sees Approve on the CMO's line");
    const enabled = await approve.isEnabled().catch(() => false);
    const blockers = await page.getByRole("row").filter({ hasText: LINE }).getByTestId("line-blocker").allInnerTexts().catch(() => []);
    t.check(enabled, `Approve is enabled for the CFO (blockers: ${blockers.join("; ") || "none"})`);
    if (enabled) {
      await approve.click();
      if (await visible(page.getByRole("dialog"))) await confirmDecision(page, /Approve/, "");
    }
    await t.signIn(ME);
    await t.goto("/finance?tab=structure");
    await page.getByLabel("Search finance-lines").fill("salon-to-shelf").catch(() => {});
    const row = await page.getByRole("row").filter({ hasText: LINE }).first().innerText().catch(() => "");
    t.check(/Approved/.test(row), `line reads Approved for the CMO, got '${row.replace(/\s+/g, " ").slice(0, 120)}'`);
  });

  /* ================= b. Moves between brands (S4 steps 66-73, E10) ================= */

  const MOVE_OK = "Q1 review: Hearth Tea stays in Fix, Silk Hair India is 6.8% ahead of budget";
  const MOVE_NO = "Festive price-off underspend moved to Brightwash value packs";

  async function proposeMove(from, to, amount, reason, fallbackAmount) {
    await page.getByRole("button", { name: "Propose move" }).first().click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor();
    await pick(page, "From line", from, dlg);
    await pick(page, "To line", to, dlg);
    await dlg.locator("#move-amount").fill(String(amount));
    await dlg.locator("#move-reason").fill(reason);
    await page.waitForTimeout(300);
    const err = await dlg.innerText();
    if (/can give|moves at most/.test(err) && fallbackAmount) await dlg.locator("#move-amount").fill(String(fallbackAmount));
    const route = await dlg.getByTestId("move-route").innerText().catch(() => "");
    await dlg.getByRole("button", { name: "Send move" }).click();
    await page.waitForTimeout(500);
    /* QA fix: if the amount is above what the line can give or the rule's cap, the dialog
       stays open with the limit in euros. Retry once just under the lowest limit shown. */
    if (await dlg.isVisible().catch(() => false)) {
      const txt = await dlg.innerText().catch(() => "");
      const caps = [...txt.matchAll(/(?:can give|moves at most[^€]*?)€\s?([\d,]+)/g), ...txt.matchAll(/€\s?([\d,]+) here/g)]
        .map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 1000);
      if (caps.length) {
        await dlg.locator("#move-amount").fill(String(Math.floor((Math.min(...caps) - 500) / 1000) * 1000));
        await dlg.getByRole("button", { name: "Send move" }).click();
        await page.waitForTimeout(500);
      }
      if (await dlg.isVisible().catch(() => false)) {
        console.log("move refused:", (await dlg.innerText().catch(() => "")).slice(0, 400));
        await page.keyboard.press("Escape");
      }
    }
    return route;
  }

  await t.step("b9 CMO proposes EUR 120k Hearth Tea to Silk Hair; it routes to the CFO", async () => {
    await t.goto("/finance?tab=reallocation");
    const route = await proposeMove("Hearth Tea Club Pack Value", "Silk Hair Repair Ritual", 120000, MOVE_OK, 60000);
    t.check(/CFO|Chief Executive/.test(route), `route names the CFO, got '${route.slice(0, 120)}'`);
    t.check(!(await visible(page.getByRole("dialog"))), "move dialog closed (accepted)");
    const row = page.getByRole("row").filter({ hasText: "Silk Hair Repair Ritual" }).filter({ hasText: "Hearth Tea Club Pack" });
    const rtext = await row.first().innerText().catch(() => "");
    t.check(/In approval/.test(rtext), "move row reads In approval");
    t.check(/You proposed this, so someone else decides it/.test(rtext), "CMO cannot decide own move");
    t.check(/€/.test(rtext), "move amount in euros");
  });

  await t.step("b10 CMO proposes a second move (to be rejected)", async () => {
    await proposeMove("Sparkle Dish Festive Price-off", "Brightwash Big Pack Value", 20000, MOVE_NO);
    const row = page.getByRole("row").filter({ hasText: "Sparkle Dish Festive Price-off" }).filter({ hasText: "Brightwash Big Pack Value" });
    t.check(/In approval/.test(await row.first().innerText().catch(() => "")), "second move In approval (between brands)");
  });

  await t.step("b11 Chief Executive approves the first move and rejects the second", async () => {
    await t.signIn(CFO);
    await t.goto("/finance?tab=reallocation");
    const ok = page.getByRole("row").filter({ hasText: "Silk Hair Repair Ritual" }).filter({ hasText: "Hearth Tea Club Pack" }).first();
    const okBtn = ok.getByRole("button", { name: /as CFO/ }).first();
    t.check(await visible(okBtn), "CFO sees 'Approve as CFO' on the CMO's move");
    if (await visible(okBtn)) { await okBtn.click(); await confirmDecision(page, /Approve as CFO/, "Approved at the Q1 review."); }
    const no = page.getByRole("row").filter({ hasText: "Sparkle Dish Festive Price-off" }).filter({ hasText: "Brightwash Big Pack Value" }).first();
    const noBtn = no.getByRole("button", { name: /^Reject MOV-/ });
    t.check(await visible(noBtn), "CFO sees Reject on the second move");
    if (await visible(noBtn)) { await noBtn.click(); await confirmDecision(page, /Reject/, "Sparkle Dish is a Grow brand; keep the money there."); }
  });

  await t.step("b12 CMO sees one move Applied and one Rejected with the reason", async () => {
    await t.signIn(ME);
    await t.goto("/finance?tab=reallocation");
    const ok = await page.getByRole("row").filter({ hasText: "Silk Hair Repair Ritual" }).filter({ hasText: "Hearth Tea Club Pack" }).first().innerText().catch(() => "");
    const no = await page.getByRole("row").filter({ hasText: "Sparkle Dish Festive Price-off" }).filter({ hasText: "Brightwash Big Pack Value" }).first().innerText().catch(() => "");
    t.check(/Applied/.test(ok), "approved move reads Applied");
    t.check(/Rejected/.test(no) && /Grow brand/.test(no), "rejected move shows Rejected and the CFO's reason");
  });

  /* ================= b. Planning intake (S4 steps 36-46, S10 85/85a, E3) ================= */

  await t.step("b13 CMO opens Intake and Scoring", async () => {
    await t.goto("/planning");
    await tab(page, "Scoring");
    t.check(await visible(page.getByRole("button", { name: "Save weights" })), "CMO can save scoring weights");
    await tab(page, "Intake");
    const text = await t.text();
    t.check(/Requests in scope/.test(text), "Requests in scope list");
    t.check(/Swap UK grocery multi-buys for shallower price-offs/.test(text), "REQ-009 Sparkle Dish UK request listed");
    t.check(/€/.test(text), "requested budgets in euros");
    t.check(!BAD.test(text), "no NaN / undefined");
  });

  async function decideRequest(name, button, verb, note) {
    const row = page.getByRole("row").filter({ hasText: name }).first();
    await row.getByRole("button", { name: button, exact: true }).click();
    await confirmDecision(page, verb, note);
    return row;
  }

  await t.step("b14 CMO approves REQ-009 into the FY2027 plan", async () => {
    const row = await decideRequest("Swap UK grocery multi-buys", "Approve", /^Approve$/, "");
    t.check(/Approved/.test(await row.innerText().catch(() => "")), "REQ-009 reads Approved");
  });

  await t.step("b15 CMO requests changes on REQ-005 (Glow Pure SPF Brazil)", async () => {
    const row = await decideRequest("Glow Pure SPF moisturiser for Brazil", "Request changes", /Request changes/, "Add the ANVISA registration date and a test reserve before I can score it.");
    const rt = await row.innerText().catch(() => "");
    t.check(/Draft|Changes requested/.test(rt), `REQ-005 back with the requester, got '${rt.replace(/\s+/g, " ").slice(0, 100)}'`);
  });

  await t.step("b16 CMO rejects REQ-008 (RTD tea Brazil) with a reason", async () => {
    const row = await decideRequest("Ready-to-drink tea entry in Brazil", "Reject", /Reject/, "Hearth Tea is in the Fix role for FY2027; no new market entry.");
    const rt = await row.innerText().catch(() => "");
    t.check(/Declined|Rejected/.test(rt), "REQ-008 reads Rejected/Declined");
    t.check(/Fix role/.test(rt), "rejection reason visible on the row");
  });

  await t.step("b17 Hand-off: Brand Manager, Home Care sees REQ-009 in the plan", async () => {
    await t.signIn(BM_HOME_CARE);
    await t.goto("/planning");
    await tab(page, "Intake").catch(() => {});
    const row = await page.getByRole("row").filter({ hasText: "Swap UK grocery multi-buys" }).first().innerText().catch(() => "");
    t.check(/Approved/.test(row), "requester sees the request Approved");
    await t.goto("/dashboard");
    const bell = page.getByRole("button", { name: /notification/i }).first();
    if (await visible(bell)) await bell.click();
    t.check(/Swap UK grocery multi-buys|FY2027 plan|annual plan/i.test(await page.locator("body").innerText()), "requester is told the request is in the plan");
    await t.signIn(ME);
  });

  /* ================= b. Campaign and brief approvals (S1 steps 62/62a, E2) ================= */

  await t.step("b18 Approvals inbox lists the CMO's three open items", async () => {
    await t.goto("/approvals");
    const text = await t.text();
    t.check(/Glow Pure Lightweight Serum Launch/.test(text), "APR-011 Glow Pure serum go-live listed");
    t.check(!BAD.test(text), "no NaN / undefined");
    t.check(/SLA|Overdue|Due/i.test(text), "SLA state shown");
  });

  await t.step("b19 Request changes on the Glow Pure serum go-live (comment required)", async () => {
    const link = page.getByRole("link", { name: /Glow Pure Lightweight Serum Launch/ }).first();
    if (await visible(link)) await link.click(); else await t.goto("/approvals/APR-011");
    await page.waitForLoadState("networkidle");
    t.check(/APR-011|Glow Pure Lightweight Serum Launch/.test(await t.text()), "APR-011 opens");
    await page.getByRole("button", { name: "Request changes" }).click();
    t.check(/Say what needs to change/.test(await t.text()) && /APR-011/.test(page.url()), "empty comment is refused: 'Say what needs to change. The owner sees this comment.'");
    await page.locator("#approval-comment").fill("Hold until ST-2026-034 passes on 2026-12-18");
    await page.getByRole("button", { name: "Request changes" }).click();
    await page.waitForTimeout(500);
    t.check(/\/approvals\/?$/.test(page.url()), "returns to the inbox after deciding");
  });

  await t.step("b20 Approve brief APR-002 and reject brief APR-008", async () => {
    await t.goto("/approvals/APR-002");
    const canApprove = await visible(page.getByRole("button", { name: "Approve" }));
    t.check(canApprove, "CMO can decide APR-002");
    if (canApprove) {
      await page.locator("#approval-comment").fill("Brief is clear; budget within the FY2027 envelope.");
      await page.getByRole("button", { name: "Approve" }).click();
      await page.waitForTimeout(400);
    }
    await t.goto("/approvals/APR-008");
    const canReject = await visible(page.getByRole("button", { name: "Reject" }));
    t.check(canReject, "CMO can decide APR-008");
    if (canReject) {
      await page.locator("#approval-comment").fill("No claim substantiation attached; rework the brief.");
      await page.getByRole("button", { name: "Reject" }).click();
      await page.waitForTimeout(400);
    }
    await t.goto("/approvals/APR-002");
    t.check(/Approved/.test(await t.text()), "APR-002 now closed as Approved");
  });

  await t.step("b21 Hand-off: Campaign Manager sees CMP-002 back in Planned with the CMO's note", async () => {
    await t.signIn(CAMPAIGN_MANAGER);
    await t.goto("/campaigns/CMP-002");
    const text = await t.text();
    t.check(/Planned/.test(text), "Glow Pure serum campaign is back to Planned");
    t.check(/ST-2026-034/.test(text) || /ST-2026-034/.test(await page.locator("body").innerText()), "CMO's hold note reaches the campaign owner");
    await t.signIn(ME);
  });

  /* ================= b. KPI dictionary (S4 steps 14-15, S10 steps 10-12) ================= */

  await t.step("b22 CMO adds the 'Trade intensity' KPI and sends it for approval", async () => {
    await t.goto("/scorecard?tab=dictionary");
    await page.getByRole("button", { name: "New KPI" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor();
    await dlg.locator("#kpi-name").fill("Trade intensity");
    await dlg.locator("#kpi-definition").fill("Trade spend as a share of gross sales, by brand and market.");
    await dlg.locator("#kpi-formula").fill("trade spend / gross sales");
    await pick(page, "Owner", "Marketing Finance Analyst", dlg).catch(() => pick(page, "Owner", null, dlg));
    await pick(page, "Source", /ERP|Finance|ledger/i, dlg).catch(() => pick(page, "Source", null, dlg));
    await pick(page, "Format", "Percent", dlg);
    await pick(page, "Good direction", "Lower is better", dlg);
    await dlg.getByLabel("account", { exact: true }).check().catch(() => {});
    await dlg.getByRole("button", { name: "Add KPI" }).click();
    await page.waitForTimeout(400);
    t.check(!(await visible(page.getByRole("dialog"))), "KPI saved (dialog closed)");
    const submit = page.getByRole("button", { name: "Submit Trade intensity for approval" });
    if (await visible(submit)) await submit.click();
    await page.waitForTimeout(300);
    const row = await page.getByRole("row").filter({ hasText: "Trade intensity" }).first().innerText().catch(() => "");
    t.check(/Awaiting approval/.test(row), `KPI waits on the Chief Executive, got '${row.replace(/\s+/g, " ").slice(0, 100)}'`);
    t.check(!(await visible(page.getByRole("button", { name: "Approve Trade intensity" }))), "CMO cannot approve a KPI they raised");
  });

  await t.step("b23 Chief Executive approves the KPI; CMO sees it Current", async () => {
    await t.signIn(CFO);
    await t.goto("/scorecard?tab=dictionary");
    const ap = page.getByRole("button", { name: "Approve Trade intensity" });
    t.check(await visible(ap), "Chief Executive sees Approve on the KPI");
    if (await visible(ap)) { await ap.click(); await confirmDecision(page, /^Approve$/, ""); }
    await t.signIn(ME);
    await t.goto("/scorecard?tab=dictionary");
    const row = await page.getByRole("row").filter({ hasText: "Trade intensity" }).first().innerText().catch(() => "");
    t.check(/Current/.test(row), "KPI Trade intensity is Current");
  });

  /* ================= b. Hearth Tea crisis (S3 steps 17, 89, 96) ================= */

  await t.step("b24 Crisis center shows the active Hearth Tea incident", async () => {
    await t.goto("/governance");
    await tab(page, "Crisis center").catch(() => {});
    const text = await t.text();
    t.check(!RESTRICTED.test(text), "CMO opens Governance & crisis");
    t.check(/Hearth Tea label claim complaints/.test(text), "CRI-002 listed");
    t.check(/High/.test(text) && /Active/.test(text), "severity High, status Active");
    t.check(await visible(page.getByRole("button", { name: /Move to Resolved|Lift incident freeze/ })), "CMO can act on the incident (move on or lift freeze)");
  });

  await t.step("b25 CMO tries to lift the freeze before legal clearance", async () => {
    const lift = page.getByRole("button", { name: "Lift incident freeze" }).first();
    if (await visible(lift) && !(await lift.isEnabled().catch(() => false))) {
      /* QA fix: a disabled Lift button is the refusal itself; don't click it. */
      t.check(true, "lift is disabled until Claims Counsel clears the frozen sends");
    } else if (await visible(lift)) {
      const title = await lift.getAttribute("title");
      await lift.click();
      if (await visible(page.getByTestId("decision-confirm"))) await confirmDecision(page, /Lift freeze/, "Testing lift before clearance.");
      const body = await page.locator("body").innerText();
      t.check(Boolean(title) || /Freeze not lifted|cleared|Claims Counsel/i.test(body), "lift is refused until Claims Counsel clears the frozen sends");
    } else {
      t.check(/frozen|freeze/i.test(await t.text()), "freeze state shown on the incident");
    }
  });

  await t.step("b26 Paused Hearth Tea campaign cannot go Live under the freeze", async () => {
    await t.goto("/campaigns/CMP-005");
    t.check(/Hearth Tea Zero Added Sugar/.test(await t.text()), "CMP-005 opens");
    t.check(/Paused/.test(await t.text()), "CMP-005 is Paused");
    await page.getByRole("button", { name: /Change status/ }).click();
    const menu = await page.getByRole("menu").innerText().catch(() => "");
    t.check(/Live/.test(menu) && /Blocked:.*(frozen|CRI-002|freeze)/is.test(menu), `Live is blocked by the freeze, menu: '${menu.replace(/\s+/g, " ").slice(0, 160)}'`);
    await page.keyboard.press("Escape");
  });

  /* ================= b. Board pack and scorecard (S4 step 76, S10 steps 8, 87) ================= */

  await t.step("b27 Board pack has every section and prints", async () => {
    await t.goto("/reports");
    const text = await t.text();
    for (const s of ["Executive summary", "Portfolio", "Performance", "Budget", "Risk & governance"]) t.check(text.includes(s), `section '${s}'`);
    t.check(/Hearth Tea label claim complaints/.test(text), "active crisis listed under Risk & governance");
    t.check(/€/.test(text) && !/\$\s?\d/.test(text), "money in euros only");
    t.check(!BAD.test(text), "no NaN / undefined");
    t.check(/reallocation|move|P&L|trade spend/i.test(text), "board pack reports the plan move / P&L (scenario gap)");
    await page.getByRole("button", { name: /Print or save as PDF/ }).click();
    t.check((await page.evaluate(() => window.__printed)) > 0, "Print or save as PDF calls print");
  });

  await t.step("b28 Scorecard and brand comparison read cleanly", async () => {
    await t.goto("/scorecard");
    const text = await t.text();
    t.check(/Last refresh/i.test(text), "Last refresh stamp");
    t.check(/Gross margin|Trade spend|Net sales vs budget|Brand health/i.test(text), "CPG KPIs on the scorecard");
    t.check(await visible(page.getByRole("tab", { name: "Brand comparison" })), "CMO sees Brand comparison");
    t.check(!BAD.test(text), "no NaN / undefined");
  });

  /* ================= c. A day in the life ================= */

  await t.step("c1 Morning: narrow scope to Hearth Tea, then back to all brands", async () => {
    await t.goto("/dashboard");
    if (!(await visible(page.getByRole("combobox", { name: "Brand scope" })))) await page.getByRole("button", { name: "Scope filters" }).click().catch(() => {});
    await pick(page, "Brand scope", "Hearth Tea");
    await page.waitForTimeout(500);
    const text = await t.text();
    t.check(/Hearth Tea/.test(text), "dashboard follows the Hearth Tea scope");
    t.check(!/Silk Hair Repair Ritual/.test(text), "other brands' campaigns drop out");
    if (!(await visible(page.getByRole("combobox", { name: "Brand scope" })))) await page.getByRole("button", { name: "Scope filters" }).click().catch(() => {});
    await pick(page, "Brand scope", /All brands/i);
  });

  await t.step("c2 Find the Silk Hair campaigns and open one", async () => {
    await t.goto("/campaigns");
    await page.getByPlaceholder("Search campaigns").fill("Silk Hair");
    await page.waitForTimeout(400);
    const text = await t.text();
    t.check(/Silk Hair Repair Ritual/.test(text), "search finds Silk Hair Repair Ritual");
    t.check(!/Hearth Tea Club Pack Value/.test(text), "search filters other brands out");
    await page.getByRole("link", { name: /Silk Hair Repair Ritual/ }).first().click();
    await page.waitForLoadState("networkidle");
    const detail = await t.text();
    t.check(/CMP-006|Silk Hair Repair Ritual/.test(detail), "campaign detail opens");
    t.check(/€/.test(detail) && !BAD.test(detail), "budget in euros, no NaN");
  });

  await t.step("c3 Export the campaign list for the leadership meeting", async () => {
    await t.goto("/campaigns");
    const btn = page.getByRole("button", { name: /Export CSV/ }).first();
    t.check(await btn.isEnabled().catch(() => false), "Export CSV enabled for the CMO");
    const dl = page.waitForEvent("download", { timeout: 6000 }).catch(() => null);
    await btn.click();
    const file = await dl;
    t.check(file && /campaigns.*\.csv$/.test(file.suggestedFilename()), "campaigns.csv downloads");
  });

  await t.step("c4 Ask MarCom which approvals are past SLA", async () => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).click();
    await page.getByPlaceholder(/Ask about approvals, risk, budget, policy/).fill("Which approvals are past SLA, and what is the marketing budget utilization?");
    await page.getByRole("button", { name: "Send question" }).click();
    await page.waitForTimeout(1500);
    const body = await page.locator("body").innerText();
    t.check(/SLA|overdue|past/i.test(body), "assistant answers about approvals past SLA");
    t.check(!/\$\s?\d/.test(body.split("Ask MarCom").pop() ?? ""), "assistant money in euros");
    await page.keyboard.press("Escape");
  });

  await t.step("c5 Check committed versus planned spend on Budget", async () => {
    await t.goto("/budget");
    const text = await t.text();
    t.check(!RESTRICTED.test(text), "Budget opens");
    t.check(/Utilization|utilization/.test(text), "utilization figure shown");
    t.check(/€/.test(text) && !/\$\s?\d/.test(text), "euros only");
    t.check(!/€233,427|€9,337,068/.test(text), "approval limits read as round euro figures (known C1 row if this fails)");
    t.check(!BAD.test(text), "no NaN / undefined");
  });

  await t.step("c6 Review measurement queue: programs, tests, MMM", async () => {
    await t.goto("/programs?tab=agenda");
    t.check(/Reviews due|Tests without a decision|Decisions overdue/.test(await t.text()), "Program review agenda shows what is due");
    await t.goto("/experiments?tab=design");
    t.check(!RESTRICTED.test(await t.text()), "Experiments open");
    await t.goto("/attribution?tab=run");
    const text = await t.text();
    t.check(/Run history|Input set/i.test(text), "MMM run tab shows runs");
    t.check(await visible(page.getByRole("button", { name: "Approve run" })) || /Approved/.test(text), "CMO can approve an MMM run (or it is already approved)");
  });

  await t.step("c7 Import FY2027 targets; the marketing total must not move without the CFO", async () => {
    await t.goto("/finance?tab=total");
    const before = await page.getByTestId("total-amount").innerText().catch(() => "");
    await t.goto("/strategy");
    /* QA fix: no "Import targets" control exists in the code (checked 14 Dec); record that instead of timing out. */
    const hasImport = await visible(page.getByRole("tab", { name: "Import targets" }));
    t.check(hasImport, "Strategy offers an Import targets tab (not found in code: product gap or wrong place)");
    if (!hasImport) return;
    await tab(page, "Import targets");
    await page.getByRole("button", { name: "Use sample file" }).click();
    await page.getByRole("button", { name: "Preview mapping" }).click();
    const imp = page.getByRole("button", { name: /^Import \d+ targets?$/ });
    t.check(await visible(imp), "mapping preview offers Import N targets");
    if (await visible(imp)) { await imp.click(); await page.waitForTimeout(400); }
    await t.goto("/finance?tab=total");
    const after = await page.getByTestId("total-amount").innerText().catch(() => "");
    t.check(before === after, `total unchanged by a target import (SEC17): '${before}' -> '${after}'`);
  });

  await t.step("c8 Read the October close in Company data", async () => {
    await t.goto("/company-data");
    const text = await t.text();
    t.check(!RESTRICTED.test(text), "Company data opens");
    await page.getByRole("tab", { name: /Finance/ }).first().click().catch(() => {});
    const fin = await t.text();
    t.check(/P&L|Budget against actual|net sales/i.test(fin), "finance tables (P&L, budget against actual)");
    t.check(!BAD.test(fin), "no NaN / undefined");
  });

  /* ================= d. Permission probes ================= */

  await t.step("d1 Administration is refused", async () => {
    await t.goto("/admin");
    t.check(RESTRICTED.test(await t.text()), "'/admin' shows 'This area is restricted'");
  });

  await t.step("d2 Journeys is refused (not a CMO module)", async () => {
    await t.goto("/journeys");
    t.check(RESTRICTED.test(await t.text()), "'/journeys' shows 'This area is restricted'");
  });

  await t.step("d3 CMO cannot decide the CFO gate on another person's move", async () => {
    await t.goto("/finance?tab=reallocation");
    const row = page.getByRole("row").filter({ hasText: "MOV-002" }).first();
    const rt = await row.innerText().catch(() => "");
    t.check(/Waiting on CFO/.test(rt), "MOV-002 reads 'Waiting on CFO (Chief Executive …)'");
    t.check((await count(row.getByRole("button", { name: /Approve|Reject/ }))) === 0, "no Approve/Reject buttons for the CMO");
  });

  await t.step("d4 CMO cannot set allocations or decide a total", async () => {
    await t.goto("/finance?tab=total");
    t.check(!(await visible(page.getByRole("button", { name: "Set allocations" }))), "no Set allocations");
    t.check(!(await visible(page.getByRole("button", { name: "Approve change" }))), "no Approve change");
    t.check(!(await visible(page.getByRole("button", { name: "Reject change" }))), "no Reject change");
  });

  await t.step("d5 CMO cannot lock the quarter's plan (Campaign Manager's)", async () => {
    await t.goto("/planning");
    await tab(page, "Annual plan");
    const lock = page.getByRole("button", { name: /Lock plan for/ });
    t.check(!(await visible(lock)) || !(await lock.isEnabled()), "Lock plan hidden or disabled for the CMO");
  });

  await t.step("d6 CMO cannot re-decide a closed approval", async () => {
    await t.goto("/approvals/APR-002");
    t.check(!(await visible(page.getByRole("button", { name: "Approve" }))), "closed approval APR-002 offers no Approve again");
    t.check(/closed/i.test(await t.text()), "page says the approval is closed");
  });

  await t.step("d7 Pages the CMO must reach are open", async () => {
    const must = ["/company-data", "/ai-context", "/people", "/access", "/approval-governance", "/architecture", "/programs", "/finance", "/reports", "/governance"];
    const blocked = [];
    for (const route of must) {
      await t.goto(route);
      if (RESTRICTED.test(await t.text())) blocked.push(route);
    }
    t.check(blocked.length === 0, `blocked: ${blocked.join(", ") || "none"}`);
  });
});
