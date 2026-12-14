// STK-011 Marketing Technology Admin, Meridian (app role Platform Admin). Journey script for the owner's MacBook.
// Run: node qa/people/STK-011-platform-admin.mjs
// Sources read: rbac.ts (sees all 60 modules), configOnly.ts (XC-020: configures admin, integrations, access,
// aicontext, customers, automation; reads everything else; approves nothing), roleMatrix.ts, AdminPage.tsx,
// WorkflowDesigner.tsx (ADMIN-003 publish waits on the CMO or a VP), OrgQueue.tsx, AccessPage + components/access/*
// (requests HR -> security; admin owns the matrix, re-grants, View as), integrations.ts (decisionBlockers,
// CHG-001..004 seeded, raised by the admin), aiContext.ts (sources edit; outputs reviewed by Legal/CMO/AI Ops),
// ChainsTab (AGOV-004 chains are the CMO's and Head of Brand's), scorecard.ts (retry = data engineer = admin),
// learning.ts (marketing operations = CMO; the admin reads), GovernancePage (Audit trail), CommandCenter.tsx.
// Scenario book: S2 69, S10 5-7 / 79-82 / E1 / E12 (admin rows), PRD access notes P58/P134/P140.
import { person } from "./_lib.mjs";

const ME = "Marketing Technology Admin, Meridian";
const CMO = "Chief Marketing Officer, Meridian";
const HR = "Chief Executive, Meridian Consumer Group"; // HR_ROLE = Executive
const SEC = "Claims Counsel, Enterprise Legal"; // SECURITY_ROLE = Legal/Compliance Reviewer
const CM = "Campaign Manager, Meridian Marketing"; // system owner of CON-006 (CHG-001)
const VPDM = "VP of Digital Marketing, Meridian"; // decides changes the system owner raised (CHG-002)
const BMHC = "Brand Manager, Home Care";

const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash/;
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const CRASH = /Something went wrong|Unexpected Application Error|error boundary/i;

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const tab = (page, re) => page.getByRole("tab", { name: re }).first().click().then(() => page.waitForTimeout(300)).catch(() => {});
const bodyText = (page) => page.locator("body").innerText().catch(() => "");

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
  if (reason) {
    const box = d.locator("#decision-confirm-reason, #decision-comment, textarea").first();
    if (await has(box)) await box.fill(reason);
  }
  await d.getByRole("button", { name: verb, exact: true }).last().click();
}

/** Open the bell and return its text. */
async function bell(page) {
  const b = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(b))) return "";
  await b.click();
  await page.waitForTimeout(400);
  const txt = await bodyText(page);
  await page.keyboard.press("Escape");
  return txt;
}

let newRequestId = "";
let workflowName = "";

await person("STK-011", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as the Platform Admin", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/.test(txt), "page title Command center");
    t.check(/Start here as Platform Admin/.test(txt), "Start here as Platform Admin card");
    t.check(/Administration/.test(txt) && /Agent catalogue/.test(txt) && /Graph explorer/.test(txt), "Start here points to Administration, Agent catalogue, Graph explorer");
    t.check(!/Executive digest/.test(txt), "no Executive digest (that is the CMO/CEO home)");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Marketing Technology Admin/ })), "top bar shows the admin");
  });

  await t.step("a2 Headline tiles fit a platform admin, not a brand marketer", async () => {
    const txt = await t.text();
    // Expected from the admin's own modules: failed connectors (CON-003 Failed, CON-004 Delayed),
    // access requests waiting (ARQ-001), access review lines pending, AI outputs waiting, stale KPI feeds.
    t.check(/connector|integration|feed|sync/i.test(txt), "a platform-health figure (connectors / feeds) on the admin home");
    t.check(/access request|requests waiting|access review|review lines/i.test(txt), "an access figure (requests or review lines) on the admin home");
    t.check(!/Total reach|Avg engagement rate|Conversions/.test(txt), "no marketing-performance tiles (reach, engagement, conversions) as the admin's headline");
    t.check(/Approvals/.test(txt), "Approvals tile present (should read 0 waiting on the admin)");
  });

  await t.step("a3 Figures read in EUR with Meridian brands", async (page) => {
    const txt = await t.text();
    t.check(/€|EUR/.test(txt), "at least one EUR amount");
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts");
    t.check(BRANDS.test(await bodyText(page)), "Meridian brand names on the page");
    t.check(/Meridian/.test(await bodyText(page)), "header names Meridian");
  });

  await t.step("a4 Nothing on the home asks the admin to approve marketing work", async (page) => {
    const txt = await t.text();
    t.check(!/\b[1-9]\d*\s+(?:waiting on you|to decide)/.test(txt), "no 'N waiting on you' decisions for a config-only role");
    t.check(!(await has(page.getByRole("button", { name: /^Approve\b/ }))), "no Approve buttons on the admin home");
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 Administration opens with its four tabs and Demo data", async (page) => {
    await t.goto("/admin");
    const txt = await t.text();
    t.check(/Administration/.test(txt), "Administration header");
    t.check(!/Platform administration is restricted/.test(txt), "not the restricted message");
    for (const name of ["Workflows", "Org structure", "Users & roles", "Who gets told"]) {
      t.check(await has(page.getByRole("tab", { name })), `tab ${name}`);
    }
    t.check(/Demo data/.test(txt) && (await has(page.getByRole("button", { name: /Restore shipped data/ }))), "Demo data card with Restore shipped data");
    t.check(await has(page.getByLabel("Demo clock")), "Demo clock control on Administration");
    await page.getByRole("button", { name: /Restore shipped data/ }).first().click();
    t.check(await seen(page, /Discard every change made in this browser\?/), "restore asks to confirm first");
    await page.getByRole("button", { name: "Cancel" }).last().click();
  });

  await t.step("b2 Users & roles lists every identity with View as", async (page) => {
    await tab(page, /Users & roles/);
    const txt = await t.text();
    t.check(/Identities and what they see/.test(txt) && /Users/.test(txt), "Users card shown");
    t.check(/\d+ identities/.test(txt), "identity count chip");
    t.check(/Marketing Technology Admin, Meridian/.test(txt), "the admin is listed");
    t.check(/Brand Manager, Home Care/.test(txt) && /Claims Counsel, Enterprise Legal/.test(txt), "Meridian people listed");
    t.check((await page.getByRole("button", { name: /^View as .*read only$/ }).count()) > 10, "a View as button per person");
    const own = page.getByRole("button", { name: `View as ${ME}, read only` }).first();
    t.check((await has(own)) && (await own.isDisabled()), "View as myself is disabled");
    t.check(/Navigation visibility by role/.test(txt), "role x navigation matrix shown");
    // Admin holds no brands (roster: outside the org structure); the seed gives it all 5, BU-BPC and India.
    const row = await page.getByRole("row").filter({ hasText: ME }).first().innerText().catch(() => "");
    t.check(!BRANDS.test(row), "the admin's own row holds no brand (config-only, outside the structure)");
  });

  await t.step("b3 Org structure and Who gets told read cleanly", async (page) => {
    await tab(page, /Org structure/);
    let txt = await t.text();
    t.check(/Organization structure/.test(txt) && /Regions/.test(txt), "org structure and regions cards");
    t.check(/India|United Kingdom|Brazil/.test(txt), "Meridian regions named");
    await tab(page, /Who gets told/);
    txt = await t.text();
    t.check(txt.length > 200 && !BAD.test(txt), "routing table renders without gaps");
  });

  await t.step("b4 Edit a workflow stage SLA and publish a new version for approval", async (page) => {
    await tab(page, /^Workflows$/);
    const edit = page.getByRole("button", { name: /^Edit$/ }).first();
    if (!t.check(await has(edit), "Edit on the current workflow")) return;
    if (!t.check(await edit.isEnabled(), "Edit is enabled (no change already pending)")) return;
    await edit.click();
    const sla = page.getByLabel("SLA hours").first();
    if (!t.check(await has(sla), "SLA hours inputs while editing")) return;
    const cur = Number(await sla.inputValue()) || 24;
    await sla.fill(String(cur + 24));
    const pub = page.getByRole("button", { name: /^Publish v\d+/ }).first();
    t.check(await pub.isEnabled(), "Publish enabled after a change");
    const label = await pub.innerText();
    await pub.click();
    t.check(await seen(page, /sent for approval\. Nothing changes until the CMO or a VP approves it/), "toast: sent for approval to the CMO or a VP");
    t.check(await seen(page, /waiting|pending|approval/i), "a pending note on the workflow");
    t.check(await page.getByRole("button", { name: /^Edit$/ }).first().isDisabled().catch(() => false), "Edit is locked while the change waits");
    workflowName = label.replace(/^Publish\s+/, "");
  });

  await t.step("b5 CMO approves the workflow change in Approvals", async (page) => {
    await t.signIn(CMO);
    await t.goto("/approvals");
    t.check(await seen(page, /Workflow changes/, 6000), "Workflow changes card in the CMO's approvals");
    const btn = page.getByRole("button", { name: /^Approve .* v\d+$/ }).first();
    if (!t.check(await has(btn), "Approve <workflow> vN button")) return;
    await btn.click();
    await confirmWith(page, "Approve", "Longer review window agreed with brand teams for Q4.");
    await page.waitForTimeout(600);
    t.check(!(await has(page.getByRole("button", { name: /^Approve .* v\d+$/ }))), "the change leaves the CMO's queue");
  });

  await t.step("b6 Back as admin: the new workflow version is current", async (page) => {
    await t.signIn(ME);
    await t.goto("/admin");
    const txt = await t.text();
    t.check(workflowName && txt.includes(workflowName), `workflow ${workflowName} shows as a version`);
    t.check(await page.getByRole("button", { name: /^Edit$/ }).first().isEnabled().catch(() => false), "Edit is open again (nothing pending)");
    t.check(/approved|Approved/.test(await bell(page)), "bell tells the admin the workflow change was approved");
  });

  await t.step("b7 Integrations registry: retry the failed Commerce orders connector", async (page) => {
    await t.goto("/integrations");
    const txt = await t.text();
    t.check(/Integrations/.test(txt), "Integrations page opens");
    t.check(/failed\)/.test(await page.getByRole("tab", { name: /Registry/ }).innerText().catch(() => "")), "Registry tab counts failed connectors");
    t.check(/Commerce orders/.test(txt) && /Failed/.test(txt), "Commerce orders shows Failed");
    const retry = page.getByRole("button", { name: "Retry Commerce orders" }).first();
    if (!t.check(await has(retry), "Retry Commerce orders button")) return;
    await retry.click();
    await page.waitForTimeout(800);
    t.check(await seen(page, /retr|re-ran|queued|Healthy|run/i), "retry gives feedback (toast or new status)");
  });

  await t.step("b8 Change control: my own changes are view-only to me", async (page) => {
    await tab(page, /Change control/);
    const txt = await t.text();
    t.check(/CHG-001/.test(txt) && /CHG-002/.test(txt), "CHG-001 and CHG-002 listed");
    const review = page.getByRole("button", { name: "Review CHG-002" }).first();
    if (!t.check(await has(review), "Review CHG-002")) return;
    t.check(/^View$/.test((await review.innerText()).trim()), "button reads View, not Review and decide (I raised it)");
    await review.click();
    const d = dialog(page);
    t.check(/You raised this|VP of Digital Marketing decides/i.test(await d.innerText()), "dialog says the VP of Digital Marketing decides");
    const ok = d.getByRole("button", { name: "Approve and deploy" });
    t.check(!(await has(ok)) || (await ok.isDisabled()), "Approve and deploy not available to the raiser");
    await page.keyboard.press("Escape");
  });

  await t.step("b9 Propose a schedule change on Commerce orders", async (page) => {
    const p = page.getByRole("button", { name: "Propose schedule change" }).first();
    if (!t.check(await has(p), "Propose schedule change button")) return;
    await p.click();
    await dialog(page).waitFor({ timeout: 3000 });
    await page.getByRole("button", { name: "Request approval" }).click();
    t.check(await seen(page, /required|Say|choose|reason/i, 2000), "empty form shows errors");
    t.check(await pick(page, "Connector", /Commerce orders/), "connector Commerce orders chosen");
    await pick(page, "New schedule", null);
    await page.locator("#change-reason").fill("Hourly loads keep failing at the retailer cut-off; move to every 4 hours after the October close.");
    await page.getByRole("button", { name: "Request approval" }).click();
    await page.waitForTimeout(600);
    t.check(/CHG-00[5-9]/.test(await t.text()), "a new change request is listed");
  });

  await t.step("b10 VP of Digital Marketing approves the owner-raised changes", async (page) => {
    await t.signIn(VPDM);
    await t.goto("/integrations");
    await tab(page, /Change control/);
    const decide = page.getByRole("button", { name: /^Review CHG-/ }).filter({ hasText: "Review and decide" });
    const n = await decide.count();
    if (!t.check(n >= 1, "VP of Digital Marketing has changes to decide")) return;
    for (let i = 0; i < n; i++) {
      await page.getByRole("button", { name: /^Review CHG-/ }).filter({ hasText: "Review and decide" }).first().click();
      await dialog(page).getByRole("button", { name: "Approve and deploy" }).click();
      await page.waitForTimeout(400);
    }
    t.check((await decide.count()) === 0, "nothing left to decide");
  });

  await t.step("b11 Campaign Manager rejects CHG-001 (system owner path)", async (page) => {
    await t.signIn(CM);
    await t.goto("/integrations");
    await tab(page, /Change control/);
    const r = page.getByRole("button", { name: "Review CHG-001" }).first();
    if (!t.check(await has(r), "Review CHG-001 for the system owner")) return;
    await r.click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Reject" }).click();
    t.check(await seen(page, /Needed to reject|note/i, 2000), "reject asks for a decision note");
    await d.locator("#decision-note").fill("The new mapping drops the consent flag; keep the current mapping.");
    await d.getByRole("button", { name: "Reject" }).click();
    await page.waitForTimeout(400);
  });

  await t.step("b12 Back as admin: change outcomes and the bell", async (page) => {
    await t.signIn(ME);
    await t.goto("/integrations");
    await tab(page, /Change control/);
    const txt = await t.text();
    t.check(/Deployed/.test(txt) && /Rejected/.test(txt), "list shows Deployed and Rejected outcomes");
    t.check(/CHG-00[12]|deployed|rejected/i.test(await bell(page)), "bell tells the admin how the changes went");
  });

  await t.step("b13 Roles & access: admin sees all seven tabs and owns the matrix", async (page) => {
    await t.goto("/access");
    const txt = await t.text();
    t.check(/Roles & access/.test(txt), "Roles & access opens");
    for (const name of [/^Profiles/, /^Role matrix/, /^People and scopes/, /^Access review/, /^Requests/, /^Role changes/, /^Masking/]) {
      t.check(await has(page.getByRole("tab", { name })), `tab ${name.source}`);
    }
    await tab(page, /^Role matrix/);
    t.check((await page.getByRole("switch", { name: /^Export .* for / }).count()) > 0, "export override switches (only the matrix owner has them)");
    await page.getByLabel("Filter modules").fill("Finance");
    t.check(/Finance|Budget/i.test(await t.text()), "filter narrows the matrix");
  });

  await t.step("b14 Requests: admin cannot raise, and ARQ-001 waits on HR", async (page) => {
    await tab(page, /^Requests/);
    const txt = await t.text();
    t.check(!(await has(page.getByRole("button", { name: /^Request access$/ }))), "no Request access for the admin (business leads raise)");
    t.check(/ARQ-001/.test(txt) && /Waiting on HR/.test(txt), "ARQ-001 shows Waiting on HR");
    t.check(!(await has(page.getByRole("button", { name: "Approve ARQ-001" }))), "admin cannot approve an HR step");
  });

  await t.step("b15 CMO requests Glow Pure access for the Home Care brand manager", async (page) => {
    await t.signIn(CMO);
    await t.goto("/access");
    await tab(page, /^Requests/);
    const before = ((await t.text()).match(/ARQ-\d+/g) || []);
    await page.getByRole("button", { name: /^Request access$/ }).first().click();
    await dialog(page).waitFor({ timeout: 3000 });
    t.check(await pick(page, "For", /Brand Manager, Home Care/), "For: Brand Manager, Home Care");
    t.check(await pick(page, "Level", /^Brand$/), "Level: Brand");
    t.check(await pick(page, "Scope", /Glow Pure/), "Scope: Glow Pure");
    await page.locator("#access-reason").fill("Covering Glow Pure India promotions during the Diwali peak while the BPC manager is on leave.");
    await page.getByRole("button", { name: "Raise request" }).first().click();
    await page.waitForTimeout(500);
    const after = ((await t.text()).match(/ARQ-\d+/g) || []);
    newRequestId = after.find((id) => !before.includes(id)) || "";
    t.check(!!newRequestId, `a new request id appears (${newRequestId})`);
  });

  await t.step("b16 HR (Chief Executive) then security (Claims Counsel) approve it", async (page) => {
    if (!newRequestId) return t.check(false, "no request to approve");
    await t.signIn(HR);
    await t.goto("/access");
    await tab(page, /^Requests/);
    const hr = page.getByRole("button", { name: `Approve ${newRequestId}` }).first();
    if (!t.check(await has(hr), `HR sees Approve ${newRequestId}`)) return;
    await hr.click();
    await page.waitForTimeout(400);
    t.check(/Waiting on security|Awaiting security/i.test(await t.text()), "request moves to security");
    await t.signIn(SEC);
    await t.goto("/access");
    await tab(page, /^Requests/);
    const sec = page.getByRole("button", { name: `Approve ${newRequestId}` }).first();
    if (!t.check(await has(sec), `security sees Approve ${newRequestId}`)) return;
    await sec.click();
    await page.waitForTimeout(400);
    t.check(/Approved/.test(await t.text()), "request approved");
  });

  await t.step("b17 Back as admin: the brand grant shows in People and scopes", async (page) => {
    await t.signIn(ME);
    await t.goto("/access");
    await tab(page, /^People and scopes/);
    const row = await page.getByRole("row").filter({ hasText: BMHC }).first().innerText().catch(() => "");
    t.check(/Brand: Glow Pure/.test(row), "Home Care brand manager now holds Brand: Glow Pure");
    t.check(!newRequestId || row.includes(newRequestId), "the grant names the request it came from (ACCESS-008)");
    t.check(new RegExp(newRequestId || "ARQ").test(await bell(page)), "bell tells the admin the request was decided");
  });

  await t.step("b18 View as Brand Manager, Home Care asks for a reason", async (page) => {
    await t.goto("/admin");
    await tab(page, /Users & roles/);
    const va = page.getByRole("button", { name: `View as ${BMHC}, read only` }).first();
    if (!t.check(await has(va), "View as button for the brand manager")) return;
    await va.click();
    const d = dialog(page);
    t.check(/Nothing can be saved, approved or changed until you exit/.test(await d.innerText()), "dialog explains read only and audit trail");
    await d.getByRole("button", { name: `View as ${BMHC}` }).click();
    t.check(await seen(page, /Say why you need to view as this person/, 2000), "empty reason refused");
    await page.locator("#view-as-reason").fill("Ticket MT-2214: brand manager cannot see the Glow Pure grant; checking what they see.");
    await d.getByRole("button", { name: `View as ${BMHC}` }).click();
    t.check(await seen(page, new RegExp(`Viewing as ${BMHC}, read only`), 5000), "blue View as bar names the person");
    t.check(await seen(page, /return to Marketing Technology Admin/), "bar says who I return to");
  });

  await t.step("b19 In View as, a save is refused without breaking the page", async (page) => {
    // Shown for the screenshot only; C1 already logs that the refusal throws (DataProvider.tsx:112-119).
    await t.goto("/access");
    await tab(page, /^Requests/);
    const ra = page.getByRole("button", { name: /^Request access$/ }).first();
    if (await has(ra)) {
      await ra.click();
      await pick(page, "Level", /^Brand$/);
      await pick(page, "Scope", null);
      await page.locator("#access-reason").fill("Test write while viewing as.").catch(() => {});
      await page.getByRole("button", { name: "Raise request" }).first().click().catch(() => {});
      await page.waitForTimeout(800);
    }
    const txt = await bodyText(page);
    t.check(!CRASH.test(txt), "no crash screen after the refused save");
    t.check(/read only|cannot|View only|viewing as/i.test(txt), "a read-only message is shown");
    await page.keyboard.press("Escape");
    t.check(!(await has(page.getByRole("button", { name: /^Approve / }))), "no decision buttons while viewing as");
  });

  await t.step("b20 Exit View as returns to the admin on Roles & access", async (page) => {
    const exit = page.getByRole("button", { name: "Exit" }).first();
    if (!t.check(await has(exit), "Exit on the View as bar")) return;
    await exit.click();
    await page.waitForTimeout(500);
    t.check(/\/access/.test(page.url()), "lands on /access");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Marketing Technology Admin/ })), "signed in as the admin again");
    t.check(!(await seen(page, /Viewing as/, 800)), "bar gone");
  });

  await t.step("b21 Audit trail records the View as with my reason", async (page) => {
    await t.goto("/governance");
    await tab(page, /Audit trail/);
    const txt = await t.text();
    t.check(/events/.test(txt), "audit trail lists events");
    t.check(/viewed as|view as|MT-2214/i.test(txt), "the View as entry with its reason is in the trail");
  });

  await t.step("b22 AI context: admin edits sources, does not approve outputs", async (page) => {
    await t.goto("/ai-context");
    t.check(/AI context/.test(await t.text()), "AI context opens");
    await tab(page, /^Sources/);
    t.check(await has(page.getByRole("button", { name: /^(Remove|Ask to list)\b/ })), "Remove / Ask to list on sources");
    await tab(page, /^Output review/);
    t.check(!(await has(page.getByRole("button", { name: /^Approve / }))), "no Approve on AI outputs (Legal, CMO, AI Ops decide)");
    await tab(page, /^Confidence flags/);
    t.check(!BAD.test(await t.text()), "flags tab renders");
  });

  await t.step("b23 Scorecard refresh log: read the stale banner and retry the feed (S10 6-7)", async (page) => {
    await t.goto("/scorecard");
    await tab(page, /Refresh log/);
    const txt = await t.text();
    t.check(/is stale/.test(txt), "stale feed banner");
    const r = page.getByRole("button", { name: /^Retry / }).first();
    if (!t.check(await has(r), "Retry (simulated) for the admin")) return;
    await r.click();
    await page.waitForTimeout(800);
    t.check(await seen(page, /refresh|current|run/i), "retry gives a new run or message");
  });

  await t.step("b24 Learning base: reviews wait on marketing operations, which is not the admin", async (page) => {
    // S10 80-81 says the admin approves; learning.ts says marketing operations is the CMO and the admin reads.
    await t.goto("/learning");
    await tab(page, /Post-launch reviews/);
    t.check(await seen(page, /marketing operations|In Review/i), "submitted reviews waiting on marketing operations");
    const row = page.getByRole("row").filter({ hasText: /In Review|Submitted/ }).first();
    if (await has(row)) {
      await row.getByRole("button").first().click();
      await page.waitForTimeout(400);
      t.check(!(await has(page.getByRole("button", { name: /^Approve$/ }))), "no Approve for the admin on a review");
      await page.keyboard.press("Escape");
    }
    await tab(page, /Playbooks/);
    t.check(!(await has(page.getByRole("button", { name: /New playbook|Draft playbook|Edit/ }))), "no playbook drafting for the admin");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 08:30 check which feeds broke overnight", async (page) => {
    await t.goto("/integrations");
    await tab(page, /Monitoring/);
    const txt = await t.text();
    t.check(/Failed|Delayed|stale|error/i.test(txt), "monitoring shows failed or delayed loads");
    t.check(/Loyalty and subscriptions|Commerce orders/.test(txt), "the broken Meridian connectors are named");
  });

  await t.step("c2 A brand manager says she cannot see Glow Pure: look her up", async (page) => {
    await t.goto("/access");
    await tab(page, /^People and scopes/);
    const box = page.getByRole("searchbox").first().or(page.getByPlaceholder(/Search|Filter/i).first());
    if (await has(box)) await box.first().fill("Home Care");
    await page.waitForTimeout(300);
    const txt = await t.text();
    t.check(/Brand Manager, Home Care/.test(txt), "search finds the person");
    t.check(/Showing \d+ of \d+/.test(txt), "count line shows how many matched");
  });

  await t.step("c3 Who lost access this quarter", async (page) => {
    const card = page.getByRole("button", { name: /Access removed/ }).first().or(page.getByText(/^Access removed$/).first());
    if (await has(card)) await card.first().click();
    await page.waitForTimeout(300);
    const txt = await t.text();
    t.check(/Access removed|Nobody has this status/.test(txt), "access-removed filter answers");
    const rg = page.getByRole("button", { name: /^Re-grant / });
    t.check((await rg.count()) === 0 || (await rg.first().isEnabled()), "Re-grant offered to the admin where someone was removed");
  });

  await t.step("c4 Export the role matrix for the quarterly access review", async (page) => {
    await tab(page, /^Role matrix/);
    const ex = page.getByRole("button", { name: /Export/ }).first();
    if (!t.check(await has(ex), "Export on the role matrix")) return;
    const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await ex.click();
    const item = page.getByRole("menuitem", { name: /CSV|Excel/i }).first();
    if (await has(item)) await item.click();
    t.check((await dl) !== null, "a file downloads");
  });

  await t.step("c5 Check the Workday role-change feed", async (page) => {
    await tab(page, /^Role changes/);
    const txt = await t.text();
    t.check(/WDC-001/.test(txt) && /India to United Kingdom/.test(txt), "WDC-001 move India to United Kingdom listed");
    await page.getByRole("button", { name: "Open WDC-001" }).first().click().catch(() => {});
    t.check(await seen(page, /Region|REG-|United Kingdom/), "detail shows region removed and added");
    await page.keyboard.press("Escape");
  });

  await t.step("c6 Ask MarCom which connectors are failing", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("Which integrations failed or are stale today, and which KPIs do they affect?");
    await page.getByRole("button", { name: "Send question" }).click();
    await page.waitForTimeout(2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/connector|feed|integration|stale|Commerce|Loyalty/i.test(conv), "answer speaks to integrations, not campaigns");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c7 Check the approval chains a brand asked about (read only)", async (page) => {
    await t.goto("/approval-governance");
    await tab(page, /^Chains/);
    const txt = await t.text();
    t.check(/Approval chains/.test(txt) && BRANDS.test(txt), "chains listed per Meridian brand");
    t.check(!(await has(page.getByRole("button", { name: /^Edit .* chain for / }))), "no Edit chain for the admin (AGOV-004: CMO and Head of Brand)");
  });

  await t.step("c8 Confirm which company data set the demo runs on", async (page) => {
    await t.goto("/dashboard");
    const cm = page.getByRole("button", { name: /^Company: .* Switch company/ }).first();
    if (!t.check(await has(cm), "company switcher in the top bar")) return;
    t.check(/Meridian/.test(await cm.getAttribute("aria-label")), "company is Meridian");
    await cm.click();
    t.check(await seen(page, /Switching reloads the app/), "menu warns a switch reloads");
    await page.keyboard.press("Escape");
    await t.goto("/company-data");
    t.check(/department|tables/i.test(await t.text()), "Company data opens for the admin");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 MUST NOT approve marketing work in Approvals", async (page) => {
    await t.goto("/approvals");
    await page.waitForTimeout(500);
    t.check((await page.getByRole("button", { name: /^Approve\b/ }).count()) === 0, "no Approve buttons for the admin");
    t.check(!(await has(page.getByRole("button", { name: /^(Request changes|Return|Reject)\b/ }))), "no Request changes / Reject either");
  });

  await t.step("d2 MUST NOT move money: budget and finance are read only", async (page) => {
    await t.goto("/budget");
    t.check(!(await has(page.getByRole("button", { name: /Reforecast|Request (a )?move|Reallocate|Approve/i }))), "no reforecast/move/approve on Budget");
    await t.goto("/finance");
    t.check(!(await has(page.getByRole("button", { name: /^Approve|Request (a )?move|New move/i }))), "no money decisions on Finance");
  });

  await t.step("d3 MUST NOT create campaigns or content", async (page) => {
    await t.goto("/campaigns");
    t.check(!(await has(page.getByRole("button", { name: /New campaign|Create campaign/i }))), "no New campaign");
    await t.goto("/content");
    t.check(!(await has(page.getByRole("button", { name: /New content|Create content|New draft/i }))), "no New content");
  });

  await t.step("d4 MUST NOT define KPIs (KPI dictionary is the CMO's)", async (page) => {
    await t.goto("/scorecard");
    await tab(page, /KPI dictionary/);
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Add KPI|New KPI|Save)/ }))), "no Edit/Add KPI for the admin");
  });

  await t.step("d5 MUST NOT declare an incident (GOV-001)", async (page) => {
    await t.goto("/governance");
    t.check(!(await has(page.getByRole("button", { name: /Declare (an )?incident|New incident/i }))), "no Declare incident for the admin");
  });

  await t.step("d6 MUST be able to configure: admin, integrations, access, AI sources", async (page) => {
    await t.goto("/admin");
    t.check(!/restricted/i.test(await t.text()), "/admin open");
    await t.goto("/integrations");
    await tab(page, /Change control/);
    t.check(await has(page.getByRole("button", { name: "Propose schedule change" })), "can propose integration changes");
    await t.goto("/access");
    await tab(page, /^Role matrix/);
    t.check((await page.getByRole("switch", { name: /^Export / }).first().isEnabled().catch(() => false)), "export override switch enabled");
    await t.goto("/automation");
    t.check(!/This area is restricted/.test(await t.text()), "/automation open (configure, held for a VP)");
  });

  await t.step("d7 Reads restricted crisis communications unmasked (PRD P60/P153)", async (page) => {
    await t.goto("/communications");
    const txt = await t.text();
    t.check(!/Restricted communication\b/.test(txt), "no masked 'Restricted communication' rows: the PRD lets the admin read them");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Publish|Send)\b/ }))), "but no Approve/Publish/Send");
  });
});
