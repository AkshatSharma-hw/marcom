// STK-005 Chief Executive, Meridian Consumer Group (app role Executive; stands in as CFO, HR partner,
// procurement, PMO). Journey script for the owner's MacBook. Run: node qa/people/STK-005-chief-executive.mjs
// Sources read: rbac.ts / roleMatrix.ts (Executive rights), finance.ts + programs.ts (CFO_ROLE = 'Executive'),
// CommandCenter.tsx (dashboard), scorecard.ts (KPI_APPROVER_ROLE), approvalGov.ts (CMO escalates to Executive),
// scenario book S1 11-13/91-92, S2 54-54c, S4 2/18-23/49-52/58-60/70-71/76-77, S7 8, S9 28, S10 10-12/34-36/50-51/73-75/88.
import { person } from "./_lib.mjs";

const ME = "Chief Executive, Meridian Consumer Group";
const CMO = "Chief Marketing Officer, Meridian";
const FA = "Marketing Finance Analyst, Meridian";

const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash/;
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;

/** Wait for text; true when it shows within the time. */
const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();

/** Pick an option in a Radix select found by its accessible name. */
async function pick(page, label, re) {
  const cb = page.getByRole("combobox", { name: label }).first();
  if (!(await has(cb))) return false;
  await cb.click();
  const opts = page.getByRole("option");
  await opts.first().waitFor({ timeout: 3000 }).catch(() => {});
  const o = re ? opts.filter({ hasText: re }).first() : opts.first();
  if (await has(o)) { await o.click(); return true; }
  if (await has(opts.first())) await opts.first().click();
  return false;
}

/** Type a reason into the open DecisionConfirm and press its verb. */
async function confirmWith(page, verb, reason) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (reason) await d.locator("#decision-confirm-reason, #decision-comment, textarea").first().fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
}

await person("STK-005", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as the Chief Executive", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/.test(txt), "page title Command center");
    t.check(/Executive digest/.test(txt), "Executive digest card shown (isExecutiveView)");
    t.check(/Start here as Executive/.test(txt), "Start here as Executive card");
    t.check(/Board pack/.test(txt) && /The quarter in one place/.test(txt), "Start here points to the Board pack");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Chief Executive/ })), "top bar shows the Chief Executive");
  });

  await t.step("a2 Headline KPIs fit a CPG chief executive, not a sales or B2B desk", async () => {
    const txt = await t.text();
    // Scenario book home drivers (S1, S4, S10): net sales vs budget, trade spend intensity, gross margin,
    // funded/committed/actual, moves and gates waiting on the CFO.
    t.check(/net sales/i.test(txt), "a Net sales vs budget figure on the CEO home (S4 drivers)");
    t.check(/gross margin/i.test(txt), "a Gross margin figure on the CEO home (S10 drivers)");
    t.check(/trade (spend|intensity)/i.test(txt), "a Trade spend intensity figure on the CEO home (S1/S4 drivers)");
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|opportunit(y|ies)|bookings|pipeline value/i.test(txt), "no sales/B2B KPIs (MQL, SQL, win rate, bookings)");
    t.check(!/Preorders and registrations/.test(txt), "Conversions tile is not 'Preorders and registrations' (a tech launch metric, not CPG sell-out)");
    t.check(/Budget utilization/.test(txt), "Budget utilization tile present");
  });

  await t.step("a3 Money on the dashboard reads in EUR with Meridian brands", async (page) => {
    const txt = await t.text();
    t.check(/€/.test(txt) || /EUR/.test(txt), "at least one EUR amount on the CEO home");
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts (reporting currency is EUR)");
    await page.getByText(/Brand health/i).first().waitFor({ timeout: 3000 }).catch(() => {});
    t.check(BRANDS.test(txt) || /Glow Pure|Sparkle Dish/.test(await page.locator("body").innerText()), "Meridian brand names on the page");
    t.check(/Meridian/.test(txt), "header says Meridian Consumer Group");
  });

  await t.step("a4 CFO work waiting is visible from the home page", async () => {
    const txt = await t.text();
    t.check(/CFO|waiting on (you|your approval)|to decide/i.test(txt), "home shows decisions waiting on the CFO (moves MOV-002/003 seeded)");
    t.check(/Needs your attention/.test(txt), "digest lists what needs attention");
    t.check(/Approvals[\s\S]{0,40}waiting on you/.test(txt), "Approvals tile counts what waits on me");
  });

  /* ---------------- b. Workflows ---------------- */
  // S4 71, E10: moves above the limit wait on the CFO gate.
  await t.step("b1 Reallocation queue lists the moves waiting on me as CFO", async (page) => {
    await t.goto("/finance?tab=reallocation");
    const txt = await t.text();
    t.check(/Budget governance|Reallocation/.test(txt), "Budget governance page opens");
    t.check(/to decide/.test(await page.getByRole("tab", { name: /Reallocation/ }).innerText().catch(() => "")), "tab label counts moves to decide");
    t.check(await has(page.getByRole("button", { name: "Approve MOV-002 as CFO" })), "Approve as CFO on MOV-002");
    t.check(await has(page.getByRole("button", { name: "Approve MOV-003 as CFO" })), "Approve as CFO on MOV-003");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("b2 Approve MOV-002 as CFO", async (page) => {
    const b = page.getByRole("button", { name: "Approve MOV-002 as CFO" });
    if (!t.check(await has(b), "MOV-002 approve button")) return;
    await b.click();
    const d = dialog(page);
    t.check(/MOV-002/.test(await d.innerText()), "confirm names MOV-002 and the amount");
    await confirmWith(page, "Approve as CFO", "Within the Hearth Tea envelope; October trade intensity allows it.");
    await page.waitForTimeout(600);
    t.check(!(await has(page.getByRole("button", { name: "Approve MOV-002 as CFO" }))), "MOV-002 leaves my queue");
    t.check(await seen(page, /Applied|Approved/), "MOV-002 shows Applied/Approved");
  });

  await t.step("b3 Reject MOV-003 needs a reason, then rejects", async (page) => {
    const b = page.getByRole("button", { name: "Reject MOV-003 as CFO" });
    if (!t.check(await has(b), "MOV-003 reject button")) return;
    await b.click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Reject move" }).click();
    t.check(await d.isVisible(), "an empty reason keeps the dialog open");
    await d.locator("#move-reject-note, textarea").first().fill("Sparkle Dish cannot give up EUR 33k before the festive multi-buy closes.");
    await d.getByRole("button", { name: "Reject move" }).click();
    await page.waitForTimeout(600);
    t.check(await seen(page, /Rejected/), "MOV-003 shows Rejected");
  });

  // S4 18-21, E1 and XC-015: CMO proposes the total, CFO sends back, CMO resubmits, CFO approves.
  await t.step("b4 Hand-off: CMO proposes a new marketing total", async (page) => {
    await t.signIn(CMO);
    await t.goto("/finance?tab=total");
    const pct = page.locator("#total-pct-input");
    if (!t.check(await has(pct), "Percentage of revenue field for the CMO")) return;
    await pct.fill("8.5");
    await page.locator("#total-reason").fill("FY2027 envelope: Glow Pure serum launch and Silk Hair Brazil need half a point more of net sales.");
    await page.getByRole("button", { name: "Send to the CFO" }).click();
    t.check(await seen(page, /Sent to the CFO|1 in approval/), "CMO sees the change sent to the CFO");
  });

  await t.step("b5 CFO opens the pending total and requests changes", async (page) => {
    await t.signIn(ME);
    await t.goto("/finance?tab=total");
    const box = page.getByTestId("pending-total");
    if (!t.check(await has(box), "pending total change shown to me")) return;
    const txt = await box.innerText();
    t.check(/Chief Marketing Officer/.test(txt), "names the CMO as proposer");
    t.check(/8\.5/.test(txt), "shows the proposed 8.5%");
    t.check(await has(page.getByTestId("impact-row")), "impact on each category shown");
    t.check(!(await has(page.getByRole("button", { name: "Send to the CFO" }))), "the CFO cannot propose a total himself");
    await box.getByRole("button", { name: "Request changes" }).click();
    await confirmWith(page, "Request changes", "Show the split between working and non-working media before I approve.");
    t.check(await seen(page, /sent back for changes/), "toast: sent back for changes, total stands");
  });

  await t.step("b6 Hand-off: CMO reads the note and resubmits at 8.3%", async (page) => {
    await t.signIn(CMO);
    await t.goto("/finance?tab=total");
    t.check(await has(page.getByTestId("total-returned")), "CMO sees the CFO's note on the returned change");
    await page.locator("#total-pct-input").fill("8.3");
    await page.locator("#total-reason").fill("Revised: 8.3% with working media at 72% of the increase, as asked.");
    const resub = page.getByRole("button", { name: /Resubmit .* to the CFO/ });
    t.check(await has(resub), "Resubmit to the CFO button");
    if (await has(resub)) await resub.click();
    t.check(await seen(page, /resubmitted to the CFO|1 in approval/), "resubmitted");
  });

  await t.step("b7 CFO approves the total and the figure moves", async (page) => {
    await t.signIn(ME);
    await t.goto("/finance?tab=total");
    const box = page.getByTestId("pending-total");
    if (!t.check(await has(box), "resubmitted change waiting on me")) return;
    await box.getByRole("button", { name: "Approve change" }).click();
    await confirmWith(page, "Approve change", "");
    t.check(await seen(page, /The total has changed/), "toast: the total has changed");
    t.check(/8\.3/.test(await page.getByTestId("total-pct").innerText().catch(() => "")), "Set at reads 8.3%");
  });

  await t.step("b8 Reject path: CMO proposes 9%, CFO rejects with a reason", async (page) => {
    await t.signIn(CMO);
    await t.goto("/finance?tab=total");
    await page.locator("#total-pct-input").fill("9");
    await page.locator("#total-reason").fill("Stretch case for the Sparkle Dish festive season.");
    await page.getByRole("button", { name: "Send to the CFO" }).click();
    await t.signIn(ME);
    await t.goto("/finance?tab=total");
    const box = page.getByTestId("pending-total");
    if (!t.check(await has(box), "9% change waiting on me")) return;
    await box.getByRole("button", { name: "Reject change" }).click();
    await confirmWith(page, "Reject change", "Above the FY2027 envelope; gross margin cannot carry it.");
    t.check(await seen(page, /rejected, and the total stands/), "toast: rejected, total stands");
    t.check(/8\.3/.test(await page.getByTestId("total-pct").innerText().catch(() => "")), "total still 8.3%");
  });

  await t.step("b9 CMO is told of the CFO's decisions", async (page) => {
    await t.signIn(CMO);
    await t.goto("/finance?tab=total");
    t.check(await seen(page, /Above the FY2027 envelope/), "CMO reads the rejection reason in the changes list");
    await page.getByRole("button", { name: /^Notifications/ }).first().click();
    t.check(await seen(page, /total|CFO|Chief Executive/i), "CMO bell has a notice about the total decision");
    await page.keyboard.press("Escape");
  });

  // S1 11-13 and S4 28/51-52: a budget line raised by the CMO, funded by the CFO.
  await t.step("b10 Hand-off: CMO adds a Glow Pure budget line", async (page) => {
    await t.goto("/finance?tab=structure");
    const add = page.getByRole("button", { name: /Add line/ });
    if (!t.check(await has(add), "CMO has Add line")) return;
    await add.click();
    const d = dialog(page);
    await d.locator("#line-name").fill("Glow Pure serum India retail media");
    await pick(page, "Brand", /Glow Pure/);
    await pick(page, "Product", null);
    await pick(page, "Business unit", null);
    await pick(page, "Region", /India/);
    await pick(page, "Channel", null);
    await pick(page, "Category", /Performance/);
    await d.locator("#line-amount").fill("40000");
    await d.getByRole("button", { name: "Save line" }).click();
    await page.waitForTimeout(500);
    t.check(await seen(page, /Glow Pure serum India retail media/), "new line listed");
    t.check(!(await has(page.getByRole("button", { name: "Approve Glow Pure serum India retail media" }))), "CMO cannot approve the line he raised");
  });

  await t.step("b11 CFO finds the Draft line and approves it, or sees why not", async (page) => {
    await t.signIn(ME);
    await t.goto("/finance?tab=structure");
    t.check(await seen(page, /Glow Pure serum India retail media/), "CMO's line visible to me");
    const ap = page.getByRole("button", { name: "Approve Glow Pure serum India retail media" });
    if (!t.check(await has(ap), "Approve on the CMO's line")) return;
    if (await ap.isEnabled()) {
      await ap.click();
      await page.waitForTimeout(600);
      t.check(!(await has(page.getByRole("button", { name: "Approve Glow Pure serum India retail media" }))), "line approved, button gone");
    } else {
      t.check(await has(page.getByTestId("line-blocker")), "a disabled Approve explains why (headroom)");
    }
    t.check(await has(page.getByRole("button", { name: /^(Reject|Return) / })), "CFO can Reject or Return a draft line (S1 E5 gap)");
  });

  await t.step("b12 CFO decides the seeded Silk Hair draft line", async (page) => {
    const ap = page.getByRole("button", { name: "Approve Silk Hair scalp-care shampoo" });
    if (!t.check(await has(ap), "Approve on BGL-017 Silk Hair scalp-care shampoo")) return;
    if (await ap.isEnabled()) { await ap.click(); await page.waitForTimeout(500); t.check(await seen(page, /Approved/), "BGL-017 approved"); }
    else t.check(await has(page.getByTestId("line-blocker")), "blocked with a reason");
    t.check(!BAD.test(await t.text()), "no undefined/NaN in Budget structure");
  });

  // S4 48-49, WF-001: plan lines go to the Finance Analyst, then the CFO above the limit.
  await t.step("b13 Hand-off: Finance Analyst approves a plan line; CFO then funds it", async (page) => {
    await t.signIn(FA);
    await t.goto("/approvals");
    const fa = page.getByRole("button", { name: /^Approve line / }).first();
    const faHad = await has(fa);
    if (faHad) { await fa.click(); await confirmWith(page, "Approve", ""); await page.waitForTimeout(500); }
    await t.signIn(ME);
    await t.goto("/approvals");
    const txt = await t.text();
    const mine = page.getByRole("button", { name: /^Approve line / }).first();
    t.check(/waiting on your approval as CFO/.test(txt) || !faHad, "a plan line above the limit waits on me as CFO");
    if (await has(mine)) {
      await mine.click();
      await confirmWith(page, "Approve", "");
      t.check(await seen(page, /approved|funded/i), "plan line funded");
    }
    t.check(await has(page.getByRole("button", { name: /^Return line / })) || !(await has(mine)), "Return is offered beside Approve line");
  });

  // S1 91-92, S10 72-75: pool allocations' CFO gate.
  await t.step("b14 Program pool: CFO gate on allocations", async (page) => {
    await t.goto("/programs?tab=reallocation");
    const txt = await t.text();
    t.check(/Released by stops|Available/.test(txt), "pool tiles shown");
    t.check(!(await has(page.getByRole("button", { name: "New allocation" }))), "the CFO does not propose allocations (CMO chairs)");
    const gate = page.getByRole("button", { name: /^Approve .* as CFO$/ }).first();
    if (await has(gate)) {
      await gate.click();
      await confirmWith(page, "Approve as CFO", "");
      t.check(await seen(page, /approved|Approved/), "allocation CFO gate approved");
    } else {
      t.check(/No allocation|nothing|Waiting on CFO|allocation/i.test(txt), "empty or waiting state is explained");
    }
  });

  // Earlier P0: the Executive overrides a go-live in one dialog. CMP-002 is held by the CMO (APR-011,
  // APR-002) because the launch page is rejected under a non-waivable claim rule; both are past SLA and
  // escalate to the Executive (MANAGER_ROLE_OF.CMO).
  await t.step("b15 Go-live override risk: CMP-002 escalated to me", async (page) => {
    await t.goto("/approvals");
    const txt = await t.text();
    t.check(/Glow Pure Lightweight Serum Launch/.test(txt), "CMP-002 go-live is in my queue (escalated)");
    t.check(await has(page.getByTestId("escalated-from")), "row says whose queue it came from");
    const ap = page.getByRole("button", { name: /^Approve: Glow Pure Lightweight Serum Launch/ }).first();
    if (!(await has(ap))) return;
    await ap.click();
    const d = dialog(page);
    const dt = await d.innerText();
    t.check(/What stands in the way/.test(dt), "dialog lists what stands in the way");
    t.check(/rejected|stability/i.test(dt), "dialog names the rejected launch page / stability test");
    const confirm = d.getByRole("button", { name: "Approve", exact: true }).last();
    t.check(await confirm.isDisabled(), "Approve is disabled while the claim block stands (no one-dialog override)");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  await t.step("b16 Go-live override risk: signing the held brief cannot unlock the launch", async (page) => {
    const brief = page.getByRole("button", { name: /^Approve: Glow Pure lightweight serum, launch narrative/ }).first();
    const can = await has(brief);
    t.check(!can, "the CEO is not offered Approve on BRF-002, held by the CMO until Legal clears the page");
    if (can) {
      // Do not complete the override; only show what a reviewer could do.
      await brief.click();
      const d = dialog(page);
      t.check(/Comment \(required\)/.test(await d.innerText()), "at least a comment is required on an escalated decision");
      await d.getByRole("button", { name: "Cancel" }).click();
    }
  });

  // S10 10-12: KPI dictionary, the Chief Executive approves new KPIs.
  await t.step("b17 Hand-off: CMO adds Gross margin % and submits it to me", async (page) => {
    await t.signIn(CMO);
    await t.goto("/scorecard?tab=dictionary");
    const nk = page.getByRole("button", { name: /New KPI/ }).first();
    if (!t.check(await has(nk), "CMO has New KPI")) return;
    await nk.click();
    const d = dialog(page);
    await d.locator("#kpi-name").fill("Gross margin %");
    await d.locator("#kpi-definition").fill("Net sales less cost of goods sold, as a share of net sales.");
    await d.locator("#kpi-formula").fill("(net sales - COGS) / net sales");
    await pick(page, "Owner", /Chief Executive|Chief Marketing/);
    await pick(page, "Source", /Finance|P&L|ERP/i);
    await pick(page, "Format", /percent|%/i);
    await pick(page, "Good direction", /Higher is better/);
    const unit = d.getByRole("checkbox").first();
    if (await has(unit)) await unit.check().catch(() => {});
    await d.locator("#kpi-note").fill("Board asked for margin beside marketing spend.");
    await d.getByRole("button", { name: "Add KPI" }).click();
    t.check(await seen(page, /added as a draft/), "added as a draft");
    const sub = page.getByRole("button", { name: "Submit Gross margin % for approval" });
    if (await has(sub)) await sub.click();
    t.check(await seen(page, /sent to the Chief Executive for approval/), "sent to the Chief Executive");
  });

  await t.step("b18 I approve the Gross margin % KPI", async (page) => {
    await t.signIn(ME);
    await t.goto("/scorecard?tab=dictionary");
    const ap = page.getByRole("button", { name: "Approve Gross margin %" });
    if (!t.check(await has(ap), "Approve on the submitted KPI")) return;
    t.check(await has(page.getByRole("button", { name: "Reject Gross margin %" })), "Reject offered too");
    t.check(!(await has(page.getByRole("button", { name: /New KPI/ }))), "I cannot author KPIs (view-only for definitions)");
    await ap.click();
    await confirmWith(page, "Approve", "");
    t.check(await seen(page, /Current|approved/i), "KPI becomes Current");
  });

  // S10 34-36.
  await t.step("b19 Validate the MMM run for finance", async (page) => {
    await t.goto("/attribution?tab=run");
    const v = page.getByRole("button", { name: "Validate for finance" }).first();
    const txt = await t.text();
    t.check(/MMM|run/i.test(txt), "MMM run tab opens");
    if (await has(v)) { await v.click(); t.check(await seen(page, /Run validated/), "toast: Run validated"); }
    else t.check(/validat|Finance validation/i.test(txt), "validation state shown when no run waits");
  });

  // S7 8 and S9 28.
  await t.step("b20 Mark an approved channel budget split as reviewed by finance", async (page) => {
    await t.goto("/channels?tab=split");
    const m = page.getByRole("button", { name: /^Mark .* as reviewed$/ }).first();
    if (!t.check(await has(m), "Mark reviewed offered to the finance partner")) return;
    await m.click();
    await page.waitForTimeout(500);
    t.check(await seen(page, /Reviewed/), "row reads Reviewed");
    t.check(!(await has(page.getByRole("button", { name: /^Edit split for/ }))), "I cannot edit a split, only review it");
  });

  // S10 50-51, E8.
  await t.step("b21 Approve a test reserve as finance", async (page) => {
    await t.goto("/experiments?tab=design");
    const txt = await t.text();
    t.check(/reserve/i.test(txt), "test reserve shown");
    const ap = page.getByRole("button", { name: /Approve/ }).first();
    if (await has(ap)) { await ap.click(); if (await has(page.getByRole("dialog"))) await confirmWith(page, "Approve", "").catch(() => {}); }
    t.check(await has(page.getByRole("button", { name: /Reject|Request changes/ })), "a reserve can be rejected or sent back (S10 E8)");
  });

  // S2 54-54c: late store alert from retail reaches the Chief Executive.
  await t.step("b22 Late-campaign alert from retail reaches my bell", async (page) => {
    await t.goto("/dashboard");
    const bell = page.getByRole("button", { name: /^Notifications/ }).first();
    t.check(/unread/.test((await bell.getAttribute("aria-label")) ?? ""), "bell shows unread notices");
    await bell.click();
    const late = page.getByText(/is late\./).first();
    t.check(await late.waitFor({ timeout: 5000 }).then(() => true).catch(() => false), "a '<campaign> is late.' alert is in my bell (CampaignLateWatcher)");
    if (await has(late)) { await late.click(); await page.waitForLoadState("networkidle"); t.check(/campaign|execution/i.test(page.url()), "alert opens the campaign"); }
    else await page.keyboard.press("Escape");
  });

  await t.step("b23 Review the late store task, view only, and decide recovery", async (page) => {
    await t.goto("/execution?tab=health");
    const txt = await t.text();
    t.check(/Status and alerts/.test(txt) || /late/i.test(txt), "Status and alerts tab opens");
    t.check(/Sparkle Dish|late/i.test(txt), "the late campaign and its reason are listed");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Add task|New task)/ }))), "no edit controls for the CEO (view only)");
    t.check(await has(page.getByRole("button", { name: /Accept recovery|Acknowledge|Escalate/i })), "an accept-recovery / acknowledge control on the alert (S2 54c gap)");
  });

  await t.step("b24 Architecture change: CEO sign-off gate", async (page) => {
    await t.goto("/architecture");
    const txt = await t.text();
    t.check(/architecture/i.test(txt) && BRANDS.test(txt), "brand architecture with Meridian brands");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|New version|Add brand)/ }))), "CEO does not edit the architecture");
    t.check(/CEO|Chief Executive|sign-off/i.test(txt), "CEO sign-off gate is visible where portfolios change");
  });

  await t.step("b25 Board pack is board-ready for a CPG CEO", async (page) => {
    await t.goto("/reports");
    const txt = await t.text();
    for (const s of ["Executive summary", "Portfolio", "Performance", "Budget", "Risk & governance"]) t.check(txt.includes(s), `section ${s}`);
    t.check(await has(page.getByRole("button", { name: /Print or save as PDF/ })), "Print or save as PDF");
    t.check(/net sales|P&L/i.test(txt), "board pack carries net sales / P&L (S4 76 gap)");
    t.check(/trade spend/i.test(txt), "board pack carries trade spend");
    t.check(!/Restricted incident/.test(txt), "incidents are unmasked for the CEO");
    t.check(!BAD.test(txt) && !/\$\s?\d/.test(txt), "no NaN/undefined, no dollar amounts");
  });

  await t.step("b26 Company data: October P&L by brand and market (S4 2, S10 35)", async (page) => {
    await t.goto("/company-data");
    const fin = page.getByRole("tab", { name: /Finance/ }).first();
    if (await has(fin)) await fin.click();
    await page.waitForTimeout(300);
    const txt = await t.text();
    t.check(/P&L by brand and market/i.test(txt), "P&L by brand and market table");
    t.check(/Budget against actual/i.test(txt), "Budget against actual table");
    t.check(/€|EUR/.test(txt), "amounts in EUR");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Save|Delete)/ }))), "company data is read-only");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: read the bell and clear it", async (page) => {
    await t.goto("/dashboard");
    await page.getByRole("button", { name: /^Notifications/ }).first().click();
    t.check(await seen(page, /Notifications/), "notification list opens");
    const mark = page.getByRole("button", { name: "Mark all read" });
    if (await has(mark)) await mark.click();
    await page.keyboard.press("Escape");
    t.check(!/unread/.test((await page.getByRole("button", { name: /^Notifications/ }).first().getAttribute("aria-label")) ?? ""), "bell cleared");
  });

  await t.step("c2 Search for the Glow Pure serum launch", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Glow Pure serum");
    t.check(await seen(page, /Glow Pure Lightweight Serum Launch/), "search finds CMP-002");
    await page.getByText(/Glow Pure Lightweight Serum Launch/).first().click();
    await page.waitForLoadState("networkidle");
    t.check(/CMP-002|campaigns/.test(page.url()), "opens the campaign");
    const txt = await t.text();
    t.check(/In Approval|Escalated|Blocked|stability/i.test(txt), "campaign shows why it is held");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit campaign|Edit|Launch|Go live)/ }))), "CEO cannot edit or launch the campaign");
  });

  await t.step("c3 How is spend tracking against budget this year", async (page) => {
    await t.goto("/budget");
    const txt = await t.text();
    t.check(/Utilization|Committed|Planned/i.test(txt), "budget roll-up with committed vs planned");
    t.check(/€|EUR/.test(txt) && !/\$\s?\d/.test(txt), "amounts in EUR");
    t.check(!(await has(page.getByRole("button", { name: /^Reforecast/ }))), "CEO does not reforecast (only the CMO)");
    t.check(!BAD.test(txt), "no NaN/undefined");
  });

  await t.step("c4 Compare brands on the scorecard", async (page) => {
    await t.goto("/scorecard");
    const txt = await t.text();
    t.check(/Enterprise view/.test(txt), "Enterprise view label");
    const cmp = page.getByRole("tab", { name: "Brand comparison" });
    if (t.check(await has(cmp), "Brand comparison tab")) { await cmp.click(); await page.waitForTimeout(300); }
    const after = await t.text();
    t.check(BRANDS.test(after), "brands compared side by side");
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|pipeline value/i.test(after), "no sales funnel KPIs on the CEO scorecard");
    t.check(/net sales|market share|gross margin|trade spend/i.test(after), "a CPG KPI (net sales / share / margin / trade spend) on the scorecard");
  });

  await t.step("c5 Ask MarCom about trade spend for Glow Pure India", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("What was trade spend intensity for Glow Pure India in October, and which moves wait on me?");
    await page.getByRole("button", { name: "Send question" }).click();
    await page.waitForTimeout(2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/trade|%|MOV-|move/i.test(conv), "answer speaks to trade spend or my moves");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c6 Export the performance figures for the board deck", async (page) => {
    await t.goto("/performance");
    const ex = page.getByRole("button", { name: /Export/ }).first();
    if (!t.check(await has(ex), "Export button on Performance")) return;
    const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await ex.click();
    const item = page.getByRole("menuitem", { name: /CSV|Excel|PDF/i }).first();
    if (await has(item)) await item.click();
    t.check((await dl) !== null, "a file downloads");
  });

  await t.step("c7 Check the calendar for November launches", async (page) => {
    await t.goto("/calendar");
    const txt = await t.text();
    t.check(/Nov|November|Dec/.test(txt), "calendar shows the coming weeks");
    t.check(BRANDS.test(txt) || /Sparkle Dish|Glow Pure/.test(txt), "Meridian campaigns on the calendar");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Administration is refused", async () => {
    await t.goto("/admin");
    t.check(/This area is restricted/.test(await t.text()), "admin restricted");
  });

  await t.step("d2 Retailer accounts are hidden from the CEO (ACC-001)", async (page) => {
    await t.goto("/accounts");
    t.check(/This area is restricted/.test(await t.text()), "accounts restricted for the Executive in Meridian");
    t.check(!(await has(page.getByRole("link", { name: /^Accounts/ }))), "no Accounts link in the sidebar");
  });

  await t.step("d3 Strategy and campaigns are view-only for the CEO", async (page) => {
    await t.goto("/strategy");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Save|Import targets|Add objective)/ }))), "no edit on strategy");
    await t.goto("/campaigns");
    t.check(!(await has(page.getByRole("button", { name: /^(New campaign|Create campaign)/ }))), "no New campaign");
  });

  await t.step("d4 Content is view-only for the CEO", async (page) => {
    await t.goto("/content");
    const row = page.getByRole("link", { name: /Glow Pure serum launch page/ }).first();
    if (await has(row)) { await row.click(); await page.waitForLoadState("networkidle"); }
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Save draft|New version|Save)/ }))), "CEO cannot edit content drafts (roleMatrix gives Executive content edit)");
  });

  await t.step("d5 The CFO cannot change the reallocation rules alone", async (page) => {
    await t.goto("/finance?tab=reallocation");
    const edit = page.getByRole("button", { name: /^(Edit rule|Edit|Add rule)/ }).first();
    if (!(await has(edit))) { t.check(true, "no rule edit"); return; }
    await edit.click();
    const dt = await dialog(page).innerText().catch(() => "");
    t.check(/approv|second|CMO/i.test(dt), "a rule change routes to a second approver (S4 WC12/SEC7)");
    await page.keyboard.press("Escape");
  });

  await t.step("d6 Pages the CFO must reach are open", async () => {
    for (const r of ["/finance", "/programs", "/reports", "/company-data", "/access", "/people"]) {
      await t.goto(r);
      t.check(!/This area is restricted/.test(await t.text()), `${r} open`);
    }
  });

  await t.step("d7 Crisis centre reachable for the CEO, or incidents fully readable elsewhere", async () => {
    await t.goto("/governance");
    const blocked = /This area is restricted/.test(await t.text());
    t.check(!blocked, "the CEO can open Governance & crisis to follow an active incident (crisis links fall back to the board pack today)");
  });
});
