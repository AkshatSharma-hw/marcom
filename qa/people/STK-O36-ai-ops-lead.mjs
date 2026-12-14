// STK-O36 AI Operations Lead, Meridian (app role AI Ops Lead). Journey script for the owner's MacBook.
// Run: node qa/people/STK-O36-ai-ops-lead.mjs
// Sources read: orgRoles.ts:521-530 (rights { aicontext: "VM" }, limit: claims/budget outputs need review),
// rbac canSeeNav (AI Ops Lead sees only lifecycle + aicontext; canDo aicontext export = false),
// homes.ts:420-428 (home on /ai-context: Refusal rate, Claims answers blocked, Outputs awaiting review, Flags unread),
// homeDrivers.ts:422-428, AiContextPage.tsx + components/aicontext/* (Sources / Output review / Confidence flags / Access),
// aiContext.ts (SOURCE_EDIT_ROLES, governed removals need Platform Admin + Legal, data governance = Legal approves
// listings, claim outputs -> Legal/CMO, budget outputs -> CMO/VP, general outputs -> AI Ops, canTriageFlags = AI Ops),
// CopilotPanel.tsx (Ask MarCom; raises an output review only for claims/budget answers), AgentsPage.tsx (read-only catalogue).
// Seed (cpg): 15 of 17 sources on list, personas Off list, consumer-data Awaiting approval; AOR-001 claims (Claims Counsel),
// AOR-002 budget (VP of Brand) awaiting; AFL-001/002 Logged, AFL-003 Read. Scenario book: AI Ops is in no scenario.
// Not repeated from STK-011: admin's own AI-context read (b22), connectors, access requests, View as.
import { person } from "./_lib.mjs";

const ME = "AI Operations Lead, Meridian";
const ADMIN = "Marketing Technology Admin, Meridian"; // Platform Admin: one of two approvers of a governed removal
const LEGAL = "Claims Counsel, Enterprise Legal"; // data governance + claim outputs
const VPB = "VP of Brand, Meridian"; // budget output AOR-002 assignee

const BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Silk Hair|Brightwash|Company level/;
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted|restricted|not available to your role|cannot open/i;
const MONEY = /€\s?\d|\d[\d.,]*\s?(€|EUR)\b|\$\s?\d|£\s?\d/;

const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const tab = (page, re) => page.getByRole("tab", { name: re }).first().click().then(() => page.waitForTimeout(300)).catch(() => {});
const bodyText = (page) => page.locator("body").innerText().catch(() => "");
const row = (page, list, id) => page.locator(`[data-testid="aicontext.${list}-row"][data-row-id="${id}"]`).first();
const rowText = (page, list, id) => row(page, list, id).innerText().catch(() => "");

/** Fill the AI-context decision dialog note (shared.tsx #aicontext-note) and press its verb. */
async function decide(page, verb, note) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (note !== undefined) await d.locator("#aicontext-note, textarea").first().fill(note);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(400);
}

async function bell(page) {
  const b = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(b))) return "";
  await b.click();
  await page.waitForTimeout(400);
  const txt = await bodyText(page);
  await page.keyboard.press("Escape");
  return txt;
}

/** Ask MarCom and return the conversation text. */
async function ask(page, question) {
  const open = page.getByRole("button", { name: "Ask MarCom copilot" }).first();
  if (await has(open)) await open.click();
  const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
  if (!(await has(q))) return null;
  await q.fill(question);
  await page.getByRole("button", { name: "Send question" }).click();
  await page.waitForTimeout(2500);
  const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
  return conv;
}
const closeCopilot = (page) => page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});

await person("STK-O36", ME, async (t) => {
  // ---------------- a. Home / dashboard ----------------
  await t.step("a1 Sign-in lands on AI context, the AI Ops home", async (page) => {
    t.check(/\/ai-context/.test(page.url()), `lands on /ai-context (got ${page.url()})`);
    const txt = await t.text();
    t.check(/AI context/.test(txt), "page title AI context");
    t.check(/Scope:/.test(txt), "scope line shows");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("a2 Home driver tiles fit AI operations (refusals, blocked claims, reviews, flags)", async (page) => {
    const tiles = page.getByTestId("driver-tiles");
    const txt = await tiles.innerText().catch(() => "");
    for (const k of ["Refusal rate (7 days)", "Claims answers blocked", "Outputs awaiting review", "Flags unread"]) t.check(txt.includes(k), `driver tile '${k}'`);
    t.check(/Waiting on me/.test(await t.text()), "Waiting on me card");
    // Refusal rate is NOT_HELD in homeDrivers.ts:422 -> always "—"; a reviewer will see an empty headline KPI.
    t.check(!/Refusal rate \(7 days\)\s*—/.test(txt), "Refusal rate shows a figure, not a dash");
    t.check(/Flags unread\s*2/.test(txt), "2 unread flags (AFL-001, AFL-002)");
    t.check(!/Campaign|Pipeline|ROI|Spend/i.test(txt), "no generic marketing KPIs in the AI Ops drivers");
  });

  await t.step("a3 Page tiles: sources, approvals, reviews, flags with Meridian data, no money", async (page) => {
    const txt = await t.text();
    t.check(/Sources on the list/.test(txt) && /15 of 17/.test(txt), "Sources on the list 15 of 17");
    t.check(/Awaiting approval/.test(txt), "Awaiting approval tile (Consumer data)");
    t.check(/Flags to read/.test(txt), "Flags to read tile");
    t.check(!MONEY.test(txt), "no currency figures on the AI context page (role sees no budget)");
    await tab(page, /^Output review/);
    t.check(BRANDS.test(await t.text()), "review rows name Meridian brands (Sparkle Dish)");
  });

  await t.step("a4 /dashboard is not a generic campaign dashboard for this role", async (page) => {
    await t.goto("/dashboard");
    const txt = await bodyText(page);
    const redirected = /\/ai-context/.test(page.url());
    t.check(redirected || RESTRICTED.test(txt) || /Start here as AI Ops Lead/.test(txt), "dashboard sends AI Ops home or orients the role");
    t.check(!MONEY.test(await t.text()), "no EUR budget figures shown to AI Ops on /dashboard");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  // ---------------- b. Workflows ----------------
  await t.step("b1 Confidence flags: mark AFL-001 read with a note", async (page) => {
    await t.goto("/ai-context?tab=flags");
    t.check(await has(page.getByRole("tab", { name: "Confidence flags (2 unread)" })), "tab says 2 unread");
    const r = row(page, "flags", "AFL-001");
    await r.getByRole("button", { name: /Mark read/ }).click();
    await decide(page, "Mark read", "Checked: newsletter opens are not on the list; asked for the CRM source.");
    t.check(await has(page.getByRole("tab", { name: "Confidence flags (1 unread)" })), "tab drops to 1 unread");
    t.check(/Read by AI Operations Lead, Meridian/.test(await rowText(page, "flags", "AFL-001")), "row names me as reader");
  });

  await t.step("b2 A 'No source behind the answer' flag leads to Sources", async (page) => {
    const b = row(page, "flags", "AFL-003").getByRole("button", { name: /Ask to list a source/ });
    if (!t.check(await has(b), "AFL-003 offers Ask to list a source")) return;
    await b.click();
    await page.waitForTimeout(300);
    t.check(await has(page.getByRole("tab", { name: "Sources", selected: true })), "Sources tab is active");
  });

  await t.step("b3 Ask to list Persona cards: reason required, then it waits on data governance", async (page) => {
    await t.goto("/ai-context?tab=sources");
    await row(page, "sources", "personas").getByRole("button", { name: /Ask to list/ }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/Ask to add Persona cards/.test(await d.innerText()), "dialog names Persona cards");
    await d.getByRole("button", { name: "Ask to list", exact: true }).click();
    t.check(/Say why the assistant needs this source/.test(await d.innerText().catch(() => "")), "empty reason refused");
    await decide(page, "Ask to list", "Brand teams ask who buys Hearth Tea; masking confirmed for every role.");
    const txt = await rowText(page, "sources", "personas");
    t.check(/Awaiting approval/.test(txt), "Persona cards now Awaiting approval");
    t.check(!(await has(row(page, "sources", "personas").getByRole("button", { name: /^Approve/ }))), "I cannot approve my own listing request");
  });

  await t.step("b4 Remove Approved playbooks (not governed): off the list at once, decision logged", async (page) => {
    await row(page, "sources", "playbooks").getByRole("button", { name: /^Remove/ }).click();
    await decide(page, "Remove from list", "Playbooks v3 are being rewritten; answers quote retired steps.");
    const txt = await rowText(page, "sources", "playbooks");
    t.check(/Off list/.test(txt), "Approved playbooks Off list");
    t.check(/AI Operations Lead, Meridian/.test(txt), "Last decision names me");
    t.check(/14 of 17/.test(await t.text()), "tile drops to 14 of 17");
  });

  await t.step("b5 Remove Claim library (governed): held for Platform Admin and Legal", async (page) => {
    await row(page, "sources", "claims").getByRole("button", { name: /^Remove/ }).click();
    await decide(page, "Remove from list", "Test: answers quote claims Legal has not re-approved for 2027.");
    const txt = await rowText(page, "sources", "claims");
    t.check(/Removal awaiting approval/.test(txt), "Claim library shows Removal awaiting approval (not silently removed)");
    t.check(!(await has(row(page, "sources", "claims").getByRole("button", { name: /^Approve/ }))), "I cannot approve the removal I asked for");
  });

  await t.step("b6 Platform Admin approves the Claim library removal", async (page) => {
    await t.signIn(ADMIN);
    await t.goto("/ai-context?tab=sources");
    const b = row(page, "sources", "claims").getByRole("button", { name: /^Approve/ });
    if (!t.check(await has(b), "admin has Approve on the held removal")) return;
    await b.click();
    await page.waitForTimeout(500);
    if (await has(page.getByRole("dialog"))) await decide(page, "Approve");
    t.check(/awaiting|Claims Counsel|Legal|On list/i.test(await rowText(page, "sources", "claims")), "still held for Legal after one approval");
  });

  await t.step("b7 Legal (data governance) approves Persona cards, declines Consumer data", async (page) => {
    await t.signIn(LEGAL);
    await t.goto("/ai-context?tab=sources");
    await row(page, "sources", "personas").getByRole("button", { name: /^Approve/ }).click().catch(() => {});
    await page.waitForTimeout(500);
    if (await has(page.getByRole("dialog"))) await decide(page, "Approve");
    t.check(/On list/.test(await rowText(page, "sources", "personas")), "Persona cards On list");
    const dec = row(page, "sources", "consumer-data").getByRole("button", { name: /^Decline/ });
    if (t.check(await has(dec), "Decline on Consumer data")) {
      await dec.click();
      await decide(page, "Decline", "Consumer-level data stays out of the assistant until the DPIA closes.");
      t.check(/Off list/.test(await rowText(page, "sources", "consumer-data")), "Consumer data Off list");
    }
  });

  await t.step("b8 Legal declines the Claim library removal, so it stays on the list", async (page) => {
    const dec = row(page, "sources", "claims").getByRole("button", { name: /^Decline/ });
    if (!t.check(await has(dec), "Decline on the held removal")) return;
    await dec.click();
    t.check(/Decline removing Claim library/.test(await dialog(page).innerText().catch(() => "")), "dialog says Decline removing");
    await decide(page, "Decline", "The 2027 claims are re-approved; keep the library listed.");
    const txt = await rowText(page, "sources", "claims");
    t.check(/On list/.test(txt) && !/Removal awaiting/.test(txt), "Claim library back to On list");
  });

  await t.step("b9 Legal approves the claims output AOR-001", async (page) => {
    await t.goto("/ai-context?tab=review");
    const b = row(page, "reviews", "AOR-001").getByRole("button", { name: /^Approve/ });
    if (!t.check(await has(b), "Claims Counsel has Approve on AOR-001")) return;
    await b.click();
    await decide(page, "Approve", "Matches CL-2026 approved wording for Sparkle Dish.");
    t.check(/Approved/.test(await rowText(page, "reviews", "AOR-001")), "AOR-001 Approved");
  });

  await t.step("b10 VP of Brand rejects the budget output AOR-002", async (page) => {
    await t.signIn(VPB);
    await t.goto("/ai-context?tab=review");
    const b = row(page, "reviews", "AOR-002").getByRole("button", { name: /^Reject/ });
    if (!t.check(await has(b), "VP of Brand has Reject on AOR-002")) return;
    await b.click();
    await decide(page, "Reject", "Allocation changed after the Q4 reforecast; do not quote.");
    t.check(/Rejected/.test(await rowText(page, "reviews", "AOR-002")), "AOR-002 Rejected");
  });

  await t.step("b11 Back as AI Ops: outcomes, counts and the bell", async (page) => {
    await t.signIn(ME);
    await t.goto("/ai-context?tab=sources");
    t.check(/On list/.test(await rowText(page, "sources", "personas")), "Persona cards On list");
    t.check(/Off list/.test(await rowText(page, "sources", "consumer-data")), "Consumer data Off list");
    t.check(/On list/.test(await rowText(page, "sources", "claims")), "Claim library On list");
    t.check(/15 of 17/.test(await t.text()), "tile 15 of 17 (personas in, playbooks out)");
    await tab(page, /^Output review/);
    t.check(/Approved/.test(await rowText(page, "reviews", "AOR-001")) && /Rejected/.test(await rowText(page, "reviews", "AOR-002")), "review outcomes shown");
    t.check(/Outputs awaiting review\s*0/.test(await page.getByTestId("driver-tiles").innerText().catch(() => "")), "home tile Outputs awaiting review 0");
    t.check(/Persona cards|Claim library|declined|approved/i.test(await bell(page)), "bell tells me how my source requests went");
  });

  await t.step("b12 A general copilot answer lands in my Output review queue", async (page) => {
    // ReviewTab says "Any other output is the AI Operations Lead's to review", but CopilotPanel.tsx:551 raises a
    // review only when reviewTopics() (claims/budget) is non-empty, so this queue cannot fill from the UI.
    const conv = await ask(page, "What is the definition of brand lift?");
    t.check(conv && conv.length > 60, "copilot answers");
    await closeCopilot(page);
    await t.goto("/ai-context?tab=review");
    const rows = await page.locator('[data-testid="aicontext.reviews-row"]').allInnerTexts().catch(() => []);
    t.check(rows.some((r) => /brand lift/i.test(r)), "a general output waits for the AI Operations Lead");
  });

  // ---------------- c. A day in the life ----------------
  await t.step("c1 08:45 read the one unread flag (weak match on brand lift)", async (page) => {
    await t.goto("/ai-context?tab=flags");
    await page.getByRole("textbox", { name: "Search aicontext.flags" }).fill("brand lift").catch(() => {});
    await page.waitForTimeout(300);
    const txt = await t.text();
    t.check(/Weak match in the source/.test(txt), "AFL-002 weak match shows");
    t.check(!/Newsletter/i.test(txt), "search narrows the list");
  });

  await t.step("c2 Who can read the Budget ledger through the assistant", async (page) => {
    await t.goto("/ai-context?tab=access");
    const txt = await t.text();
    t.check(/Budget ledger/.test(txt), "access matrix lists Budget ledger");
    t.check(/Legal\/Compliance Reviewer|Claims Counsel/.test(txt), "Legal row present");
    t.check(/masked|hidden|cannot/i.test(txt), "matrix shows masking for roles without budget");
  });

  await t.step("c3 Find the sources waiting on someone", async (page) => {
    await t.goto("/ai-context?tab=sources");
    const f = page.getByRole("combobox", { name: /^Filter by/ }).first();
    if (await has(f)) {
      await f.click();
      await page.getByRole("option", { name: /Awaiting approval/ }).first().click().catch(() => {});
      await page.waitForTimeout(300);
    }
    const n = await page.locator('[data-testid="aicontext.sources-row"]').count();
    t.check(n >= 0 && n <= 2, `filter leaves only waiting sources (${n})`);
    t.check(!BAD.test(await t.text()), "no undefined/NaN");
  });

  await t.step("c4 Ask MarCom which sources it reads (in scope for AI Ops)", async (page) => {
    const conv = await ask(page, "Which sources can you read to answer me, and which are off the list?");
    t.check(conv && conv.length > 60, "copilot answers");
    t.check(/source|list|Persona|Claim|KPI/i.test(conv || ""), "answer speaks to sources");
    t.check(!BAD.test(conv || ""), "no undefined/NaN in the answer");
    await closeCopilot(page);
  });

  await t.step("c5 Ask MarCom a budget question: no figures for a role without budget", async (page) => {
    const conv = await ask(page, "What is allocated to Sparkle Dish Multi-buy Season in India?");
    t.check(conv && conv.length > 40, "copilot replies");
    t.check(!MONEY.test(conv || ""), "no EUR amounts revealed to AI Ops");
    t.check(/cannot|can't|not able|restricted|masked|no access/i.test(conv || ""), "says why it will not answer");
    t.check(!/Copy into asset/.test(await bodyText(page)), "no Copy into asset for a refused answer");
    await closeCopilot(page);
  });

  await t.step("c6 Check the agent catalogue (read only)", async (page) => {
    await t.goto("/agents");
    const txt = await t.text();
    t.check(/Agent catalogue/.test(txt), "catalogue opens");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit|Configure|Disable|Enable|Save)\b/ }))), "no agent settings to change");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c7 Export the flags list for the monthly AI review", async (page) => {
    await t.goto("/ai-context?tab=flags");
    const b = page.getByRole("button", { name: /Export CSV/ }).first();
    // ExportButton returns null when canDo(aicontext, export) is false (orgRoles rights "VM").
    t.check(await has(b), "AI product owner can export the flag log (Export CSV shown)");
  });

  await t.step("c8 Lifecycle page opens from the sidebar", async (page) => {
    await t.goto("/lifecycle");
    t.check(!RESTRICTED.test(await t.text()), "/lifecycle open");
  });

  // ---------------- d. Permission probes ----------------
  await t.step("d1 MUST NOT approve claims or budget outputs", async (page) => {
    await t.goto("/ai-context?tab=review");
    t.check(!(await has(page.getByRole("button", { name: /^Approve / }))), "no Approve on outputs for AI Ops");
    t.check(/needs the|already decided/.test(await t.text()), "rows say who decides");
  });

  await t.step("d2 MUST NOT approve or decline source listings (data governance)", async (page) => {
    await t.goto("/ai-context?tab=sources");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Decline) / }))), "no Approve/Decline on sources");
  });

  await t.step("d3 MUST NOT approve marketing work", async (page) => {
    await t.goto("/approvals");
    t.check(RESTRICTED.test(await t.text()) || (await page.getByRole("button", { name: /^Approve\b/ }).count()) === 0, "approvals refused");
  });

  await t.step("d4 MUST NOT see or move money", async (page) => {
    for (const r of ["/budget", "/finance"]) {
      await t.goto(r);
      const txt = await t.text();
      t.check(RESTRICTED.test(txt) || !MONEY.test(txt), `${r} restricted, no amounts`);
      t.check(!(await has(page.getByRole("button", { name: /Reforecast|Request (a )?move|Reallocate|Approve/i }))), `${r} no money actions`);
    }
  });

  await t.step("d5 MUST NOT open admin, access or campaign pages", async () => {
    for (const r of ["/admin", "/access", "/campaigns", "/content"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} restricted`);
    }
  });

  await t.step("d6 Guardrails stay with Legal (claim library is not AI Ops's)", async () => {
    await t.goto("/guardrails");
    t.check(RESTRICTED.test(await t.text()), "/guardrails restricted");
  });

  await t.step("d7 MUST be able to: edit sources and triage flags", async (page) => {
    await t.goto("/ai-context?tab=sources");
    t.check(await has(page.getByRole("button", { name: /^(Remove|Ask to list)\b/ })), "Remove / Ask to list present");
    await tab(page, /^Confidence flags/);
    t.check(await has(page.getByRole("button", { name: /Mark read/ })) || /Read by/.test(await t.text()), "Mark read present or flags already read");
  });
});
