// STK-002 Content Lead, Enterprise Marketing (app role Content Manager; holds Sparkle Dish, Glow Pure, Brightwash,
// Silk Hair; NOT Hearth Tea). Journey script for the owner's MacBook. Run: node qa/people/STK-002-content-lead.mjs
// Plan: /mnt/project-files/marcomm/people/STK-002/plan.md
// Sources read: rbac.ts PACK_NAV_ONLY cpg "Content Manager" (dashboard, content, dxp, assets, dam, localization,
// approvals, social, personalization, creative, rulebook, calendar, communications; every other page is refused by
// GuardedPage, including /campaigns and /execution), roleMatrix.ts (content/dxp/assets/dam/localization edit,
// approvals approve), homes.ts (Content Manager drivers: Items in rework, Past SLA, Awaiting localization, Awaiting my
// decision), dxp.ts (Content Manager = content editor: Send for review and Publish, never Approve or Schedule; the
// Campaign Manager is the content strategist who approves), localization.ts (Content Manager = localization manager),
// execution.ts campaignTeam (Content Manager is not on a campaign team), ContentDetail.tsx (Raise for approval needs
// approvalgov), CommunicationDetail.tsx (owner submits a drafting send to the Corporate Communications Lead).
// Seed cpg: CNT-003 Rework (APR-010), CNT-004/017/025 Draft, CNT-013 Published, CNT-011 Hearth Tea owned by STK-002,
// APR-025 peer review of CNT-024 waiting on STK-002, COM-004 Drafting, AST-010 rights in 45 days, AST-012 expired,
// NTF-008/009/015. Scenario book S6 steps 45-51, 59-61, 63-67, E5, E12.
// Not repeated here: the Content Lead's peer-review APPROVE of CNT-024 into Claims review (STK-003 b2-b8).
import { person } from "./_lib.mjs";

const ME = "Content Lead, Enterprise Marketing";
const CM = "Campaign Manager, Meridian Marketing";
const CCL = "Corporate Communications Lead, Meridian";

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const MY_BRANDS = /Sparkle Dish|Glow Pure|Brightwash|Silk Hair/;
const TASK = "Serum launch email: Hindi subject lines and pre-header";
const ENTRY = "Silk Hair repair routine: winter care guide";
const UPLOAD = "silk-hair-winter-repair-hero.jpg";

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);

async function confirmWith(page, verb, reason) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (reason) await d.locator("#decision-confirm-reason, #decision-comment, textarea").first().fill(reason);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await wait(page, 500);
}

async function openTab(page, re) {
  const tab = page.getByRole("tab", { name: re }).first();
  if (await has(tab)) { await tab.click(); await wait(page, 300); return true; }
  return false;
}

async function bellText(page) {
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  if (!(await has(bell))) return "";
  await bell.click();
  await wait(page, 500);
  const txt = await page.locator("body").innerText();
  await page.keyboard.press("Escape");
  return txt;
}

/** Open a Radix select (by trigger) and pick the first option matching `want`; falls back to the first option. */
async function choose(page, trigger, want) {
  if (!(await has(trigger))) return { matched: false, texts: [] };
  await trigger.first().click();
  const lb = page.getByRole("listbox").last();
  if (!(await lb.waitFor({ timeout: 3000 }).then(() => true).catch(() => false))) return { matched: false, texts: [] };
  const opts = lb.getByRole("option");
  const texts = await opts.allInnerTexts();
  let i = want ? texts.findIndex((x) => want.test(x)) : 0;
  const matched = i >= 0;
  if (i < 0) i = 0;
  if (texts.length) await opts.nth(i).click(); else await page.keyboard.press("Escape");
  await wait(page, 250);
  return { matched, texts };
}

await person("STK-002", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as the Content Lead with the content home", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/i.test(txt), "page title Command center");
    t.check(await has(page.getByTestId("waiting-on-me")), "'Waiting on me' card (homes.ts XC-008)");
    t.check(/Start here as Content Manager/.test(txt), "Start here card for the content role");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Content Lead/ })), "top bar shows Content Lead");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
  });

  await t.step("a2 Driver tiles are the content levers", async (page) => {
    const tiles = await page.getByTestId("driver-tiles").innerText().catch(() => "");
    for (const k of ["Items in rework", "Past SLA", "Awaiting localization", "Awaiting my decision"]) t.check(tiles.includes(k), `driver tile '${k}'`);
    t.check(/Items in rework[\s\S]{0,60}\b1\b/.test(tiles), "1 item in rework (CNT-003 Glow Pure serum launch page)");
    t.check(/Awaiting my decision[\s\S]{0,60}\b1\b/.test(tiles), "1 decision waiting (APR-025 peer review of CNT-024)");
    t.check(/rights|expir/i.test(tiles), "a rights-expiry tile (scenario book S6 home: rights expiring in 60 days with live use; AST-010 lapses in 45 days)");
    t.check(/translation|deliver/i.test(tiles + (await t.text())), "translation tasks or failed deliveries on the home (scenario book S6)");
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|pipeline value|ROAS/i.test(await t.text()), "no sales/performance KPIs on the content home");
  });

  await t.step("a3 Money and data fit a content lead in Meridian (EUR, own brands)", async (page) => {
    const txt = await t.text();
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts (EUR company)");
    t.check(/Meridian/.test(await page.locator("body").innerText()), "header says Meridian");
    t.check(MY_BRANDS.test(await page.locator("body").innerText()), "my brand names on the page");
    t.check(!/Budget utilization[\s\S]{0,40}€\s?\d/.test(txt), "no budget figures on the content home");
  });

  await t.step("a4 Start here leads to Content studio, Asset library, Approvals, Brand rulebook", async (page) => {
    for (const n of [/Content studio/, /Asset library/, /Approvals/, /Brand rulebook/])
      t.check(await has(page.getByRole("link", { name: n })), `Start here link ${n.source}`);
    t.check(await has(page.getByRole("link", { name: /Localization/ })), "a link to Localization (the role's own module)");
  });

  await t.step("a5 Bell holds the Content Lead's notices", async (page) => {
    const txt = await bellText(page);
    t.check(/Changes requested on the Glow Pure serum launch page/.test(txt), "NTF-008: changes requested on the serum launch page");
    t.check(/APR-010 is past its SLA/.test(txt), "NTF-009: APR-010 past SLA");
  });

  await t.step("a6 Side menu fits the role: content modules, no campaign or budget pages", async (page) => {
    const nav = await page.getByRole("navigation").first().innerText().catch(() => "");
    for (const n of ["Content studio", "Localization", "Calendar", "Approvals"]) t.check(nav.includes(n), `menu has ${n}`);
    t.check(!/Budget|Finance/.test(nav), "no Budget or Finance in the menu");
    t.check(!/Campaign execution/.test(nav), "no Campaign execution (PACK_NAV_ONLY): see b19 on how a content task reaches this role");
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 Content studio lists my drafts and rework, filtered and searched", async (page) => {
    await t.goto("/content");
    const txt = await t.text();
    for (const n of ["Glow Pure serum launch page", "Glow Pure serum launch email", "Refill pouch pre-launch email", "Scalp-care concept test invitation"])
      t.check(txt.includes(n), `content studio lists '${n}'`);
    await page.getByPlaceholder("Search titles").fill("serum");
    await wait(page);
    const s = await t.text();
    t.check(/serum launch page/.test(s) && !/Refill pouch/.test(s), "title search narrows to the serum items");
    await page.getByPlaceholder("Search titles").fill("");
    await page.getByRole("button", { name: /^Status/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Rework" }).click().catch(() => {});
    await page.keyboard.press("Escape");
    await wait(page);
    t.check(/Glow Pure serum launch page/.test(await t.text()), "Rework filter shows CNT-003");
    t.check(!BAD.test(await t.text()), "no undefined/NaN");
  });

  await t.step("b2 Rework: read the legal note on CNT-003 and save a new version", async (page) => {
    await t.goto("/content/CNT-003");
    const txt = await t.text();
    t.check(/Rework/.test(txt), "CNT-003 in Rework");
    t.check(/APR-010|price|Changes requested/i.test(txt), "the changes-requested reason is on the record (APR-010: price has to come off)");
    const edit = page.getByRole("button", { name: "Edit copy" });
    if (!t.check(await has(edit) && (await edit.isEnabled()), "Edit copy enabled for the owner")) return;
    await edit.click();
    await page.locator("#edit-copy").fill("Glow Pure Lightweight Serum: a weightless daily serum for humid days. Launching in India in 2027. Sign up to hear first.");
    await page.getByRole("button", { name: "Save as new version" }).click();
    t.check(await seen(page, /V3|V2\.1|new version|Saved/i), "a new version is saved and listed in Version history");
  });

  await t.step("b3 Rework: the owner can send the corrected page back for review (S6 47, 49b)", async (page) => {
    const raise = page.getByRole("link", { name: "Raise for approval" });
    const submit = page.getByRole("button", { name: "Submit for review" });
    t.check((await has(raise)) || (await has(submit)), "Raise for approval or Submit for review offered to the content owner (code: canRaiseApproval needs /approval-governance, which the Content Lead cannot open)");
  });

  await t.step("b4 Draft: run the brand & compliance check on CNT-004", async (page) => {
    await t.goto("/content/CNT-004");
    const run = page.getByRole("button", { name: /Run brand & compliance check/ });
    if (!t.check(await has(run) && (await run.isEnabled()), "Run brand & compliance check enabled")) return;
    await run.click();
    await wait(page, 1500);
    const txt = await t.text();
    t.check(/pass|warn|block|All checks passed|Findings/i.test(txt), "check results shown (pass / warn / block)");
    t.check(!BAD.test(txt), "no undefined/NaN in the findings");
  });

  await t.step("b5 Peer review: the request-changes path on CNT-024 (APR-025)", async (page) => {
    await t.goto("/approvals");
    t.check(await seen(page, /December price-off shelf talker/), "CNT-024 is in my queue");
    t.check(await has(page.getByRole("button", { name: /^Reject: December price-off shelf talker/ })), "Reject offered at peer review");
    const b = page.getByRole("button", { name: /^Request changes: December price-off shelf talker/ }).first();
    if (!t.check(await has(b), "Request changes on CNT-024")) return;
    await b.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/V1|Version under decision/.test(await d.innerText()), "dialog names the version under decision (CV-033)");
    await d.getByRole("button", { name: "Request changes", exact: true }).last().click();
    t.check(await d.isVisible(), "an empty comment keeps the dialog open");
    await confirmWith(page, "Request changes", "Headline runs to three lines on the 7 x 10 cm talker; cut to 'Sparkle Dish 500 ml: 10% off in December' and keep the dates.");
    t.check(await seen(page, /Requested changes on/), "toast: Requested changes on 'December price-off shelf talker'");
  });

  await t.step("b6 Hand-off: Campaign Manager sees the talker in Rework with my note", async (page) => {
    await t.signIn(CM);
    await t.goto("/content/CNT-024");
    const txt = await t.text();
    t.check(/Rework/.test(txt), "CNT-024 is in Rework for its owner");
    t.check(/7 x 10 cm|three lines/.test(txt) || /CNT-024|shelf talker/.test(await bellText(page)), "owner reads the Content Lead's note (page or bell)");
    await t.signIn(ME);
    await t.goto("/approvals");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: December price-off shelf talker/ }))), "back as Content Lead: CNT-024 has left my queue");
  });

  await t.step("b7 Localise in Content studio: Hindi version of the Silk Hair email (S6 46)", async (page) => {
    await t.goto("/content/CNT-013");
    const req = page.getByRole("button", { name: "Request localization" }).first();
    if (!t.check(await has(req), "Request localization offered")) return;
    await req.click();
    const loc = await choose(page, page.locator("#localize-locale"), /hi-IN/);
    t.check(loc.matched, `Hindi (hi-IN) offered (got ${loc.texts.slice(0, 5).join(", ")})`);
    t.check(loc.texts.some((x) => /pt-BR/.test(x)), "pt-BR offered for the Brazil rollout (S6 46 gap)");
    await choose(page, page.locator("#localize-region"), /India/);
    await page.getByRole("button", { name: "Create localization draft" }).click();
    t.check(await seen(page, /hi-IN/), "a hi-IN draft version appears");
  });

  await t.step("b8 Localization reviewer map: set Brazil reviewers (S6 50)", async (page) => {
    await t.goto("/localization?tab=reviewers");
    if (!(await has(page.getByRole("button", { name: /Set reviewers for Brazil/ })))) await openTab(page, /Reviewer map/);
    const set = page.getByRole("button", { name: /Set reviewers for Brazil/ }).first();
    if (!t.check(await has(set), "Set reviewers for Brazil")) return;
    await set.click();
    const r = await choose(page, page.locator("#loc-map-reviewer"), /Beauty & Personal Care/);
    t.check(r.texts.length > 0, `local reviewers offered (${r.texts.slice(0, 4).join(", ")})`);
    await choose(page, page.locator("#loc-map-legal"), /Claims Counsel/);
    await page.getByRole("button", { name: "Save reviewers" }).click();
    t.check(await seen(page, /Brazil can now be assigned/), "toast: Brazil can now be assigned");
  });

  await t.step("b9 Localization: raise a pt-BR translation request (S6 51)", async (page) => {
    await openTab(page, /^Requests/);
    const n = page.getByRole("button", { name: /New translation request/ }).first();
    if (!t.check(await has(n), "New translation request")) return;
    await n.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    const src = await choose(page, d.locator("#loc-entry"), /Silk Hair|Repair/);
    t.check(src.texts.length > 0, "source items offered");
    const brazil = d.getByRole("checkbox", { name: /Brazil/ }).first();
    if (await has(brazil)) await brazil.check().catch(() => {}); else await d.getByText(/Brazil/).first().click().catch(() => {});
    await choose(page, d.locator("#loc-glossary"), /Silk Hair/);
    await d.locator("#loc-due").fill("2026-11-20").catch(() => {});
    const v = await choose(page, d.locator("#loc-vendor"), /Saltmarsh/);
    t.check(!v.texts.some((x) => /Rio Verde/.test(x)), "a vendor with no contract (Rio Verde) is not offered (S6 E8)");
    await d.getByRole("button", { name: "Create request" }).click();
    t.check(await seen(page, /created with/), "toast: request created with one task per market");
  });

  await t.step("b10 Localization delivery and publish gate (S6 60-61, E12)", async (page) => {
    await openTab(page, /^Delivery/);
    const txt = await t.text();
    t.check(/delivered|Deliver|Delivery API|not been delivered/i.test(txt), "delivery log or state shown");
    const retry = page.getByRole("button", { name: "Retry delivery" }).first();
    const deliver = page.getByRole("button", { name: /^Deliver$/ }).first();
    if (await has(retry)) { await retry.click(); t.check(await seen(page, /Delivered|failed again/), "retry gives a result (S6 E12)"); }
    else if (await has(deliver) && (await deliver.isEnabled())) { await deliver.click(); t.check(await seen(page, /Delivered|failed/), "deliver gives a result"); }
    const pub = page.getByRole("button", { name: /^Publish$/ }).first();
    if (await has(pub)) { await pub.click(); t.check(await seen(page, /is live for|to clear before this can publish|refus/i), "publish goes live or names what blocks it"); }
  });

  await t.step("b11 Asset operations: upload a Silk Hair master to intake", async (page) => {
    await t.goto("/dam");
    const up = page.getByRole("button", { name: /Upload a master/ }).first();
    if (!t.check(await has(up), "Upload a master offered to the Content Lead (dam create)")) return;
    await up.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#dam-name").fill(UPLOAD).catch(() => {});
    const brand = d.getByRole("combobox", { name: /Brand/ }).first();
    const b = await choose(page, brand, /Silk Hair/);
    t.check(!b.texts.some((x) => /Hearth Tea/.test(x)), "Hearth Tea not offered (not my brand)");
    await d.locator("#dam-rights").fill("Owned photography; all channels").catch(() => {});
    await d.locator("#dam-rights-holder").fill("Meridian Consumer Group").catch(() => {});
    await d.locator("#dam-expiry").fill("2027-10-31").catch(() => {});
    const noClaim = d.locator("#dam-no-claim");
    if (await has(noClaim)) await noClaim.click().catch(() => {});
    await d.getByRole("button", { name: "Upload to intake" }).click();
    await wait(page, 600);
    const ok = await seen(page, new RegExp(UPLOAD.replace(/\./g, "\\.")));
    t.check(ok || (await d.isVisible()), "uploaded to intake, or the form names the missing fields");
  });

  await t.step("b12 Asset operations: submit my upload for approval", async (page) => {
    await openTab(page, /^Intake/);
    const row = page.getByText(UPLOAD).first();
    if (!t.check(await has(row), "my upload sits in Intake")) return;
    const sub = page.getByRole("button", { name: "Submit for approval" }).first();
    if (!t.check(await has(sub), "Submit for approval in Intake")) return;
    await sub.click();
    t.check(await seen(page, /fast tracked and approved|routed to full review/), "toast: fast tracked or routed to full review");
  });

  await t.step("b13 Rights: find AST-010 expiring and record the renewed expiry (S6 63, 67)", async (page) => {
    await t.goto("/dam?tab=library");
    await page.getByLabel("Search the library").fill("salon").catch(() => {});
    await wait(page);
    t.check(await seen(page, /silk-hair-salon-routine|AST-010/), "AST-010 found");
    const open = page.getByRole("button", { name: /^Open AST-010/ }).first();
    if (!t.check(await has(open), "Open AST-010")) return;
    await open.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/expir|Expiry/i.test(await d.innerText()), "dialog shows the rights expiry");
    await d.locator("#dam-expiry").fill("2027-12-31").catch(() => {});
    const save = d.getByRole("button", { name: "Save new version" });
    if (await has(save)) { await save.click(); t.check(await seen(page, /Saved as version|No change|reopened/), "save gives a result"); }
    await page.keyboard.press("Escape");
  });

  await t.step("b14 Retirement: AST-012 expired but still live (S6 E5)", async (page) => {
    await t.goto("/dam?tab=retirement");
    const txt = await t.text();
    t.check(/AST-012|glow-pure-model-portrait-brazil/.test(txt), "expired AST-012 listed for retirement");
    const r = page.getByRole("button", { name: /Retire AST-012|Request retirement of AST-012/ }).first();
    if (await has(r)) { await r.click(); if (await has(page.getByRole("dialog"))) await confirmWith(page, "Retire", "Model release ended on the expiry date; remove from the Brazil page."); t.check(await seen(page, /retired|waiting on|cannot be retired|requested/), "retire gives a result"); }
  });

  await t.step("b15 Publishing: create a web entry and send it for review", async (page) => {
    await t.goto("/dxp");
    const n = page.getByRole("button", { name: /New entry/ }).first();
    if (!t.check(await has(n), "New entry offered (dxp create)")) return;
    await n.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#dxp-new-title").fill(ENTRY);
    await choose(page, d.getByRole("combobox", { name: /Brand/ }), /Silk Hair/);
    await choose(page, d.getByRole("combobox", { name: /Content type/ }), /Article|Page|Guide/i);
    await d.getByRole("button", { name: "Create entry" }).click();
    t.check(await seen(page, new RegExp(ENTRY)), "entry created and open");
    const send = page.getByRole("button", { name: "Send for review" }).first();
    if (!t.check(await has(send), "Send for review offered to the editor")) return;
    if (await send.isDisabled()) { t.check(await seen(page, /before sending for review/), "a held send names the fields to fill"); return; }
    await send.click();
    if (await has(page.getByRole("dialog"))) await confirmWith(page, "Send for review", "Ready for the strategist.");
    t.check(await seen(page, /Moved to in review/i), "toast: Moved to in review");
  });

  await t.step("b16 Hand-off: Campaign Manager (content strategist) approves the entry", async (page) => {
    await t.signIn(CM);
    await t.goto("/dxp");
    const row = page.getByText(ENTRY).first();
    if (!t.check(await has(row), "the strategist sees my entry")) return;
    await row.click();
    await wait(page);
    const ap = page.getByRole("button", { name: /^Approve$/ }).first();
    if (!t.check(await has(ap), "Approve offered to the strategist")) return;
    await ap.click();
    if (await has(page.getByRole("dialog"))) await confirmWith(page, "Approve", "Approved for the winter push.");
    t.check(await seen(page, /Moved to approved/i), "toast: Moved to approved");
  });

  await t.step("b17 I publish the approved entry", async (page) => {
    await t.signIn(ME);
    await t.goto("/dxp");
    const row = page.getByText(ENTRY).first();
    if (!t.check(await has(row), "entry listed")) return;
    await row.click();
    await wait(page);
    t.check(!(await has(page.getByRole("button", { name: /^Schedule$/ }))), "no Schedule for the editor (strategist owns timing)");
    const pub = page.getByRole("button", { name: /^Publish$/ }).first();
    if (!t.check(await has(pub) && (await pub.isEnabled()), "Publish enabled on an approved entry")) return;
    await pub.click();
    if (await has(page.getByRole("dialog"))) await confirmWith(page, "Publish", null);
    t.check(await seen(page, /delivered to web and app|failed to deliver|blocked/i), "publish gives a delivery result");
  });

  await t.step("b18 Send: submit the Glow Pure pre-launch email COM-004 for review", async (page) => {
    await t.goto("/communications/COM-004");
    const sub = page.getByRole("button", { name: "Submit for review" }).first();
    if (!t.check(await has(sub), "Submit for review on my drafting send")) return;
    await sub.click();
    if (await has(page.getByRole("dialog"))) await confirmWith(page, "Submit for review", null);
    t.check(await seen(page, /submitted for review/), "toast: COM-004 submitted for review, names the reviewer");
  });

  await t.step("b19 Hand-off: Corporate Communications Lead requests changes on COM-004", async (page) => {
    await t.signIn(CCL);
    await t.goto("/approvals");
    const rc = page.getByRole("button", { name: /^Request changes: Glow Pure serum: be first to hear/ }).first();
    if (!t.check(await has(rc), "COM-004 reached the Corporate Communications Lead")) return;
    await rc.click();
    await confirmWith(page, "Request changes", "Add the unsubscribe line and the India-only availability note.");
    await t.signIn(ME);
    await t.goto("/communications/COM-004");
    t.check(/Rework/.test(await t.text()), "back as Content Lead: COM-004 in Rework");
    t.check(/COM-004|be first to hear/.test(await bellText(page)), "bell tells me about the changes");
  });

  await t.step("b20 Hand-off: a content task from the Campaign Manager reaches me", async (page) => {
    await t.signIn(CM);
    await t.goto("/execution?tab=board");
    await choose(page, page.getByRole("combobox", { name: "Campaign" }).first(), /Glow Pure Lightweight Serum/);
    const nt = page.getByRole("button", { name: /New task/ }).first();
    if (!t.check(await has(nt), "New task on the board")) return;
    await nt.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#exec-task-title").fill(TASK);
    const o = await choose(page, d.getByRole("combobox", { name: "Owner" }), /Content Lead/);
    t.check(o.matched, `Content Lead offered as task owner (offered: ${o.texts.slice(0, 5).join(", ")}; execution.ts CAMPAIGN_TEAM_ROLES has no Content Manager)`);
    await d.locator("#exec-task-start").fill("2026-11-02").catch(() => {});
    await d.locator("#exec-task-due").fill("2026-11-13").catch(() => {});
    await d.getByRole("button", { name: "Save task" }).click();
    await wait(page, 600);
    await t.signIn(ME);
    await t.goto("/dashboard");
    const bell = await bellText(page);
    t.check(bell.includes(TASK) || (await t.text()).includes(TASK), "the task shows in my bell or Waiting on me");
    await t.goto("/execution?tab=board");
    t.check(!RESTRICTED.test(await t.text()), "I can open the task board to work the task (today /execution is refused)");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: what is waiting on me", async (page) => {
    await t.goto("/dashboard");
    const w = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(w.length > 10, "Waiting on me has content");
    t.check(/serum launch page|APR-010|shelf talker|CNT-0/.test(w), "my rework or decision items listed");
  });

  await t.step("c2 Calendar: when my emails go out this month", async (page) => {
    await t.goto("/calendar");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Calendar opens");
    t.check(/Repair routine email|Winter repair email|recipe email|Serum launch email/.test(txt), "my email activities on the calendar (ACT-004/017/030)");
    await page.getByRole("tab", { name: /Month/ }).first().click().catch(() => {});
    t.check(!BAD.test(await t.text()), "no undefined/NaN on the calendar");
  });

  await t.step("c3 Search for the refill pouch email I owe", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Refill pouch");
    t.check(await seen(page, /Refill pouch pre-launch email/), "search finds CNT-017");
    await page.keyboard.press("Escape");
  });

  await t.step("c4 Check the rulebook before rewriting the serum copy", async (page) => {
    await t.goto("/rulebook");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Brand rulebook opens");
    t.check(/Glow Pure|dermatologist|claim/i.test(txt), "Glow Pure voice or claim rules visible");
    t.check(!(await has(page.getByRole("button", { name: /^(Edit rule|New rule|Publish rulebook)/ }))), "rulebook is read-only for the Content Lead");
  });

  await t.step("c5 Export the content list for the weekly status", async (page) => {
    await t.goto("/content");
    const ex = page.getByRole("button", { name: /Export/ }).first();
    if (!t.check(await has(ex), "Export on Content studio")) return;
    const dl = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await ex.click();
    t.check((await dl) !== null, "a CSV downloads");
  });

  await t.step("c6 Ask MarCom what is late in content and localisation", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("Which of my content items are in rework, and which translations are due this week?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/CNT-|rework|translation|locali/i.test(conv), "answer speaks about content or translations");
    t.check(!/€\s?\d/.test(conv), "no budget money in the answer");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c7 Social: Silk Hair posts going out", async () => {
    await t.goto("/social");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Social opens");
    t.check(MY_BRANDS.test(txt), "posts for my brands");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c8 Find the Zero added sugar email I own (CNT-011, Hearth Tea)", async (page) => {
    await t.goto("/content");
    await page.getByPlaceholder("Search titles").fill("Zero added sugar");
    await wait(page);
    t.check(/Zero added sugar email/.test(await t.text()), "my own CNT-011 is findable (seed: owner STK-002, brand Hearth Tea, which STK-002 does not hold)");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Campaign, money, claims and admin pages are refused", async () => {
    for (const r of ["/campaigns", "/execution", "/budget", "/finance", "/guardrails", "/approval-governance", "/admin", "/people", "/planning"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} restricted for the Content Lead`);
    }
  });

  await t.step("d2 Cannot approve or schedule a web entry (editor, not strategist)", async (page) => {
    await t.goto("/dxp");
    const inReview = page.getByText(/In review/).first();
    if (await has(inReview)) { await inReview.click().catch(() => {}); await wait(page); }
    t.check(!(await has(page.getByRole("button", { name: /^Approve$/ }))), "no Approve on a web entry");
    t.check(!(await has(page.getByRole("button", { name: /^Schedule$/ }))), "no Schedule on a web entry");
  });

  await t.step("d3 Cannot release assets or confirm a retirement", async (page) => {
    await t.goto("/dam?tab=approval");
    t.check(!(await has(page.getByRole("button", { name: /^Approve/ }))), "no Approve on asset approvals (dam approve: Brand Manager, Legal)");
    await t.goto("/dam?tab=retirement");
    t.check(!(await has(page.getByRole("button", { name: /^Confirm .*AST-/ }))), "no Confirm retirement (campaign owner's step)");
  });

  await t.step("d4 Cannot decide approvals assigned to someone else", async (page) => {
    await t.goto("/approvals");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: Salon partners social/ }))), "APR-024 (Brand Manager BPC) not decidable by me");
    await t.goto("/approvals/APR-010");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Reject)(:|$)/ }))), "no decision on legal's APR-010 for my own page");
  });

  await t.step("d5 Hearth Tea records stay outside my scope", async () => {
    await t.goto("/content/CNT-009");
    t.check(/not available|not found|restricted/i.test(await t.text()), "Hearth Tea product page CNT-009 not shown");
  });

  await t.step("d6 Creative decisions are read-only (CRE-010)", async (page) => {
    await t.goto("/creative");
    t.check(!RESTRICTED.test(await t.text()), "Briefs & testing opens");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve concept|Approve decision|Record decision)/ }))), "no concept decision buttons");
  });

  await t.step("d7 Pages the Content Lead must reach are open", async () => {
    for (const r of ["/content", "/dxp", "/assets", "/dam", "/localization", "/approvals", "/social", "/personalization", "/creative", "/rulebook", "/calendar", "/communications"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} open`);
    }
  });
});
