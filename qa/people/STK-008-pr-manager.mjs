// STK-008 PR Manager, United States (app role PR Manager; holds Hearth Tea and Silk Hair; market REG-US).
// Journey script for the owner's MacBook. Run: node qa/people/STK-008-pr-manager.mjs
// Sources read: rbac.ts (pr, governance GOV-001, journeys, channels, social, listening; not reports/budget/finance),
// roleMatrix.ts (governance create, journeys edit, no approvals), CommandCenter.tsx:298-303 (Start here for PR Manager),
// PRMediaPage.tsx (tabs Coverage / Media contacts / Press releases, KPI cards, PR-002 own-market scope, relationship select),
// PrRecordDialogs.tsx (#pr-contact-*, #pr-interaction-*, #pr-coverage-*, #pr-release-title), usePrRecords.ts (release = Draft content, WF-003),
// crisis.ts (canOfferDeclare, declareRefusal: brand R60 and market-PR rule), CalendarPage.tsx (CAL-006 embargo chips),
// seed cpg/measure.ts (MCT-001..008, COV-001..008), cpg/content.ts (CNT-026..028 PR with embargoAt), cpg/delivery.ts + trail.ts (COM-006/009/010 frozen, NTF-005).
// STK-004 already covers: PR Manager sees a Corp Comms release, logs a reporter interaction, submits two Silk Hair notes (approve + request changes).
// This script covers the rest of PR: contacts and lists, pitching, coverage, release drafting/routing, embargoes, crisis period, must-not probes.
import { person } from "./_lib.mjs";

const ME = "PR Manager, United States";
const COMMS = "Corporate Communications Lead, Meridian";

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const MY_BRANDS = /Hearth Tea|Silk Hair/;

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const bodyText = (page) => page.locator("body").innerText({ timeout: 5000 }).catch(() => "");

async function pick(page, label, re, scope = page) {
  const cb = scope.getByRole("combobox", { name: label }).first();
  if (!(await has(cb))) return false;
  await cb.click();
  const opts = page.getByRole("option");
  await opts.first().waitFor({ timeout: 3000 }).catch(() => {});
  const o = re ? opts.filter({ hasText: re }).first() : opts.first();
  if (await has(o)) { await o.click(); return true; }
  if (await has(opts.first())) await opts.first().click();
  return false;
}

/** Open a combobox and return the option texts, then close it. */
async function optionsOf(page, label, scope = page) {
  const cb = scope.getByRole("combobox", { name: label }).first();
  if (!(await has(cb))) return [];
  await cb.click();
  await page.getByRole("option").first().waitFor({ timeout: 3000 }).catch(() => {});
  const list = await page.getByRole("option").allInnerTexts().catch(() => []);
  await page.keyboard.press("Escape");
  return list;
}

async function confirmWith(page, verb, reason) {
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  if (reason) {
    const box = d.locator("#decision-confirm-reason, #decision-comment, textarea").first();
    if (await has(box)) await box.fill(reason);
  }
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(500);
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

async function decide(page, t, title, verb, comment) {
  await t.goto("/approvals");
  const quick = page.getByRole("button", { name: new RegExp(`^${verb}: ${title}`) }).first();
  if (await has(quick)) {
    await quick.click();
  } else {
    const row = page.getByText(title).first();
    if (!(await has(row))) return false;
    await row.click();
    await page.waitForTimeout(500);
    const b = page.getByRole("button", { name: verb, exact: true }).first();
    if (!(await has(b))) return false;
    await b.click();
  }
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 }).catch(() => {});
  const box = d.locator("#decision-confirm-reason, #decision-comment, textarea").first();
  if (comment && (await has(box))) await box.fill(comment);
  await d.getByRole("button", { name: verb, exact: true }).last().click();
  await page.waitForTimeout(600);
  return true;
}

async function openPr(page, t, tab) {
  await t.goto("/pr");
  if (tab) await page.getByRole("tab", { name: tab }).click();
  await page.waitForTimeout(300);
}

/** Open the Declare incident dialog, fill it, and return { enabled, text } without confirming unless asked. */
async function declare(page, { title, brand, region, summary, confirm = false }) {
  await page.getByRole("button", { name: "Declare incident" }).first().click();
  const d = dialog(page);
  await d.waitFor({ timeout: 4000 });
  await d.locator("#cri-title").fill(title);
  await pick(page, /Severity/, /^High|^Sev ?2|^2/, d);
  await pick(page, /^Brand/, brand, d);
  await pick(page, /^Region|Market/, region, d);
  await d.locator("#cri-summary").fill(summary);
  const go = d.getByRole("button", { name: "Declare incident" }).last();
  const enabled = await go.isEnabled().catch(() => false);
  if (enabled) { await go.click(); await page.waitForTimeout(500); }
  const text = await bodyText(page);
  if (confirm && (await has(page.getByRole("dialog").getByRole("button", { name: "Declare", exact: true })))) {
    await confirmWith(page, "Declare", "Two US salons report scalp irritation after the new kit; holding line agreed with Counsel.");
  } else {
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
  return { enabled, text };
}

const NEW_CONTACT = "Beverage Reporter, Brew Business Daily";
const RELEASE = "Silk Hair US launches its salon repair line";
const COVERAGE = "Hearth Tea publishes its zero added sugar lab results";

await person("STK-008", ME, async (t) => {
  /* ---------------- a. Dashboard ---------------- */
  await t.step("a1 Dashboard opens as the PR Manager, United States", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(/Command center/.test(txt), "page title Command center");
    t.check(/Start here as PR Manager/.test(txt), "Start here card for the PR Manager role");
    t.check(/PR & media/.test(txt) && /Communications/.test(txt) && /Calendar/.test(txt) && /Journeys & channels/.test(txt), "Start here lists PR & media, Communications, Calendar, Journeys & channels");
    t.check(/Embargo and announcement dates/.test(txt), "Calendar link promises embargo dates (PR-specific text)");
    t.check(await has(page.getByRole("button", { name: /^Signed in as PR Manager, United States/ })), "top bar shows the PR Manager, United States");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
  });

  await t.step("a2 PR KPIs on the home page (coverage, sentiment, embargoes)", async () => {
    const txt = await t.text();
    // Code gives every non-agency role Campaigns, Approvals, Activities, Risk watch (already logged by STK-005 / G08).
    t.check(/Campaigns/.test(txt) && /Approvals/.test(txt) && /Risk watch/.test(txt), "standard tiles render");
    t.check(/coverage reach|earned coverage|coverage items/i.test(txt), "a coverage reach tile for the PR lead");
    t.check(/positive sentiment|sentiment/i.test(txt), "a sentiment tile for the PR lead");
    t.check(/embargo/i.test(txt), "upcoming embargoes on the home page");
    t.check(!/\bMQLs?\b|\bSQLs?\b|win rate|bookings|pipeline value/i.test(txt), "no B2B sales KPIs");
  });

  await t.step("a3 Money and data read as Meridian CPG in EUR, my brands named", async (page) => {
    const txt = await bodyText(page);
    t.check(/€|EUR/.test(txt), "EUR amounts on the home page");
    t.check(!/\$\s?\d/.test(txt), "no dollar amounts");
    t.check(MY_BRANDS.test(txt), "Hearth Tea or Silk Hair named");
    t.check(/Meridian/.test(txt), "Meridian named");
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 PR & media opens on my US market with the four record buttons", async (page) => {
    await openPr(page, t);
    const txt = await t.text();
    for (const b of ["Add contact", "Log interaction", "Log coverage", "New press release"])
      t.check(await has(page.getByRole("button", { name: b, exact: true })), `${b} button`);
    t.check(/Total coverage reach/.test(txt) && /Items this quarter/.test(txt) && /Positive sentiment/.test(txt), "coverage KPI cards");
    // PR-002: the PR lead works from its own market. Applies only to 'PR Lead / Corporate Communications Manager' in code.
    t.check(/Scope: United States/.test(txt), "PR-002: scope line reads 'United States' for the US PR Manager");
    t.check(!/Glow Report India|Revista Salão|Mumbai Market Daily/.test(txt), "no India/Brazil coverage on my default view");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("b2 Media contacts: filter by relationship and open Shelf Check", async (page) => {
    await openPr(page, t, "Media contacts");
    t.check(await seen(page, /The Pantry Ledger/), "US contact The Pantry Ledger listed");
    t.check(await seen(page, /Shelf Check/), "US contact Shelf Check listed");
    const strong = page.getByRole("button", { name: /^Strong/ }).first();
    if (await has(strong)) {
      await strong.click();
      await page.waitForTimeout(300);
      t.check(!(await t.text()).includes("Shelf Check"), "Strong filter hides Shelf Check (New)");
      await page.getByRole("button", { name: /^All contacts/ }).first().click();
    } else t.check(false, "relationship filter cards");
    const open = page.getByRole("link", { name: "Open the record for Consumer Affairs Reporter, Shelf Check" });
    if (!t.check(await has(open), "open-record link for Shelf Check")) return;
    await open.click();
    await page.waitForTimeout(500);
    const txt = await t.text();
    t.check(/Shelf Check/.test(txt) && /Consumer rights and labelling/.test(txt), "contact page shows outlet and beat");
    t.check(/Hearth Tea|zero added sugar/i.test(txt), "contact page lists the COV-002 Hearth Tea story");
  });

  await t.step("b3 Add a US beverage reporter (empty form refused first)", async (page) => {
    await openPr(page, t, "Media contacts");
    await page.getByRole("button", { name: "Add contact", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Add contact" }).last().click();
    await page.waitForTimeout(300);
    t.check(await d.isVisible(), "empty contact is not saved (dialog stays open)");
    await d.locator("#pr-contact-name").fill(NEW_CONTACT);
    await d.locator("#pr-contact-outlet").fill("Brew Business Daily");
    await d.locator("#pr-contact-beat").fill("Tea, coffee and ready-to-drink");
    t.check(/United States/.test(await d.innerText()) || (await pick(page, "Region", /United States/, d)), "region United States");
    await pick(page, "Relationship", /New/, d);
    await d.locator("#pr-contact-email").fill("newsdesk@brewbusiness.example");
    await d.getByRole("button", { name: "Add contact" }).last().click();
    await page.waitForTimeout(500);
    t.check(await seen(page, /Brew Business Daily/), "new contact listed");
  });

  await t.step("b4 Warm up a contact: change Shelf Check from New to Warm", async (page) => {
    await openPr(page, t, "Media contacts");
    // PR_EDIT_ROLES = org rights pr:E = only 'PR Lead / Corporate Communications Manager', so the PR Manager gets a chip.
    const sel = page.getByRole("combobox", { name: "Relationship with Consumer Affairs Reporter, Shelf Check" });
    if (!t.check(await has(sel), "PR Manager can change a contact's relationship")) return;
    await sel.click();
    await page.getByRole("option", { name: "Warm" }).click();
    t.check(await seen(page, /Warm/), "relationship now Warm");
  });

  await t.step("b5 KNOWN GAP: build a media list for the Silk Hair salon launch", async (page) => {
    await openPr(page, t, "Media contacts");
    const txt = await t.text();
    const listUi = (await has(page.getByRole("button", { name: /media list|new list|add to list|export/i }))) || /media list/i.test(txt);
    t.check(listUi, "a way to group contacts into a media list (or export them)");
  });

  await t.step("b6 Pitch: log a Silk Hair pitch to The Pantry Ledger and see it on the contact", async (page) => {
    await openPr(page, t, "Media contacts");
    await page.getByRole("button", { name: "Log interaction", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await pick(page, "Contact", /Pantry Ledger|MCT-002/, d);
    await d.locator("#pr-interaction-date").fill("2026-10-31");
    await d.locator("#pr-interaction-note").fill("Pitched the Silk Hair US salon repair line as an exclusive for 4 Nov; sent the stylist media kit under embargo until 09:00 ET.");
    await d.getByRole("button", { name: "Log interaction" }).last().click();
    await page.waitForTimeout(500);
    await page.getByRole("link", { name: "Open the record for Packaged Food Reporter, The Pantry Ledger" }).click();
    await page.waitForTimeout(500);
    t.check(await seen(page, /Pitched the Silk Hair US salon repair line/), "pitch listed on The Pantry Ledger's page");
    t.check(await seen(page, /today|Oct 31|31 Oct/i), "last interaction reads today");
    // CommandCenter promises 'Contacts, pitches and coverage'; there is no pitch status (sent / replied / declined).
    t.check(/pitch/i.test(await t.text()) && /declined|accepted|replied|pitch status/i.test(await t.text()), "pitch has an outcome to track");
  });

  let reachBefore = "";
  await t.step("b7 Coverage: log the Pantry Ledger story and see reach go up", async (page) => {
    await openPr(page, t, "Coverage");
    reachBefore = (await t.text()).match(/Total coverage reach\s*([\d.,]+\s*[KMk]?)/)?.[1] ?? "";
    await page.getByRole("button", { name: "Log coverage", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#pr-coverage-headline").fill(COVERAGE);
    await d.locator("#pr-coverage-outlet").fill("The Pantry Ledger");
    await d.locator("#pr-coverage-date").fill("2026-10-30");
    await pick(page, "Contact", /Pantry Ledger|MCT-002/, d);
    await pick(page, "Campaign", /zero added sugar|Hearth Tea/i, d);
    await pick(page, "Sentiment", /Neutral/, d);
    await d.locator("#pr-coverage-reach").fill("180000");
    await d.getByRole("button", { name: "Log coverage" }).last().click();
    await page.waitForTimeout(500);
    t.check(await seen(page, new RegExp(COVERAGE)), "coverage row listed");
    const after = (await t.text()).match(/Total coverage reach\s*([\d.,]+\s*[KMk]?)/)?.[1] ?? "";
    t.check(after && after !== reachBefore, `total reach changed (${reachBefore} -> ${after})`);
  });

  await t.step("b8 Coverage form refuses a reach of 'lots' and a date in the future", async (page) => {
    await openPr(page, t, "Coverage");
    await page.getByRole("button", { name: "Log coverage", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#pr-coverage-headline").fill("Silk Hair salon kit preview");
    await d.locator("#pr-coverage-outlet").fill("Brew Business Daily");
    await d.locator("#pr-coverage-date").fill("2027-02-30");
    await d.locator("#pr-coverage-reach").fill("lots");
    await d.getByRole("button", { name: "Log coverage" }).last().click();
    await page.waitForTimeout(300);
    t.check(await d.isVisible(), "bad coverage not saved");
    t.check(/date|reach|number/i.test(await d.innerText()), "error names the bad field");
    await page.keyboard.press("Escape");
  });

  await t.step("b9 Draft a Silk Hair US press release", async (page) => {
    await openPr(page, t);
    await page.getByRole("button", { name: "New press release", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#pr-release-title").fill(RELEASE);
    await pick(page, "Brand", /Silk Hair/, d);
    t.check(/embargo/i.test(await d.innerText()), "KNOWN GAP: release form takes an embargo date and time");
    await d.getByRole("button", { name: "Create draft" }).click();
    await page.waitForTimeout(500);
    t.check(await seen(page, /created as a Draft/), "toast: created as a Draft");
    await page.getByRole("tab", { name: "Press releases" }).click();
    t.check(await seen(page, new RegExp(RELEASE)), "release listed under Press releases");
    const prev = page.getByRole("button", { name: `Preview ${RELEASE}` });
    if (await has(prev)) { await prev.click(); t.check(await seen(page, /Draft/), "preview shows Draft"); await page.keyboard.press("Escape"); }
  });

  await t.step("b10 Send the release for review from the content studio", async (page) => {
    await t.goto("/content");
    const row = page.getByText(RELEASE).first();
    if (!t.check(await has(row), "release in the content studio")) return;
    await row.click();
    await page.waitForTimeout(600);
    // ContentDetail.tsx sets 'In Review' only in handleAgencySubmit; no internal submit path seen in code.
    const sub = page.getByRole("button", { name: /submit for review|send for review|request (approval|review)|route for review/i }).first();
    t.check(await has(sub), "a submit-for-review control on my draft release");
    if (await has(sub)) {
      await sub.click();
      await page.waitForTimeout(400);
      if (await has(page.getByRole("dialog"))) await dialog(page).getByRole("button", { name: /submit|send|request|confirm/i }).last().click().catch(() => {});
      t.check(await seen(page, /In Review/), "release now In Review");
    }
  });

  await t.step("b11 Route the release text as a communication for review", async (page) => {
    await t.goto("/communications");
    await page.getByRole("button", { name: "New communication" }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#comm-subject").fill("Press release: Silk Hair US salon repair line");
    await pick(page, "Type", /external/i, d);
    await pick(page, "Audience", /press|media/i, d);
    await pick(page, "Brand", /Silk Hair/, d);
    await d.locator("#comm-body").fill("NEW YORK, 4 Nov 2026: Silk Hair launches its salon repair line in 1,200 US salons. Embargoed until 4 Nov, 09:00 ET.");
    await d.getByRole("button", { name: "Create draft" }).click();
    await page.waitForTimeout(500);
    await page.getByText("Press release: Silk Hair US salon repair line").first().click();
    await page.waitForTimeout(500);
    const sub = page.getByRole("button", { name: "Submit for review" });
    if (!t.check(await has(sub), "Submit for review")) return;
    await sub.click();
    await confirmWith(page, "Submit for review");
    t.check(await seen(page, /submitted for review/), "submitted");
    t.check(await seen(page, /Corporate Communications Lead/), "reviewer is the Corporate Communications Lead");
  });

  await t.step("b12 Hand-off: the Corporate Communications Lead rejects it with a reason", async (page) => {
    await t.signIn(COMMS);
    const ok = await decide(page, t, "Press release: Silk Hair US salon repair line", "Reject", "The 1,200 salons figure is not substantiated; Counsel has not cleared it.");
    t.check(ok, "Comms Lead could reject the release");
  });

  await t.step("b13 Back as PR Manager: the rejection and its reason reach me", async (page) => {
    await t.signIn();
    await t.goto("/communications");
    const b = await bell(page);
    t.check(/Silk Hair US salon repair line/.test(b) && /reject/i.test(b), "bell: release rejected");
    t.check(/1,200 salons|not substantiated/.test(b) || (await seen(page, /Rejected/)), "reason or Rejected status visible");
  });

  await t.step("b14 Embargoes: the calendar shows the Hearth Tea statement's embargo lift", async (page) => {
    await t.goto("/calendar");
    const txt = await t.text();
    t.check(/embargo/i.test(txt), "embargo count or chip on the calendar");
    t.check(await has(page.getByTestId("embargo-CNT-026")), "CNT-026 embargo chip (Oct 27, ET)");
    t.check(/Embargo lifts Oct 27, 09:00 ET/.test(await bodyText(page)) || (await has(page.locator('[title^="Embargo lifts Oct 27"]'))), "lift time in the market's zone");
    t.check(!(await seen(page, new RegExp(RELEASE), 1500)), "my new release has no embargo to show (no field to set one)");
  });

  await t.step("b15 Crisis: my frozen sends and the bell during CRI-002", async (page) => {
    const b = await bell(page);
    t.check(/Zero added sugar social burst/.test(b) && /froz|paus/i.test(b), "bell: COM-010 frozen notice (NTF-005)");
    await t.goto("/communications");
    const txt = await t.text();
    t.check(/Zero added sugar product page/.test(txt) && /Paused/.test(txt), "COM-009 listed Paused");
    await t.goto("/communications/COM-010");
    const d = await t.text();
    t.check(/Paused/.test(d) && /CRI-002|freeze|frozen/i.test(d), "COM-010 shows the freeze and incident");
    t.check(!(await has(page.getByRole("button", { name: "Lift freeze" }))), "no Lift freeze for the PR Manager");
    t.check(!(await has(page.getByRole("button", { name: /^(Resume|Schedule|Send now|Go live)/ }))), "no way to resume a frozen send");
  });

  await t.step("b16 Crisis: CRI-002 card and my seat in its war room", async (page) => {
    await t.goto("/governance");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "governance open to me (GOV-001)");
    t.check(/Hearth Tea label claim complaints|CRI-002/.test(txt), "CRI-002 shown");
    t.check(/PR Manager, United States/.test(await bodyText(page)), "I am named in the war room");
    t.check(await has(page.getByRole("button", { name: "Declare incident" })), "Declare incident offered to the market PR lead");
  });

  await t.step("b17 Crisis: declare a Silk Hair US incident in my market", async (page) => {
    await t.goto("/governance");
    const r = await declare(page, { title: "Silk Hair US salon kit irritation reports", brand: /Silk Hair/, region: /United States/, summary: "Two salons in Texas report scalp irritation after the repair kit trial.", confirm: true });
    t.check(r.enabled, "Declare enabled for my brand in my market");
    t.check(!/only they can declare|do not hold this brand/i.test(r.text), "no refusal for my own market and brand");
    t.check(await seen(page, /Silk Hair US salon kit irritation reports/), "new incident listed");
  });

  await t.step("b18 Crisis: a new Hearth Tea send naming the claim is held by the freeze", async (page) => {
    await t.goto("/communications");
    await page.getByRole("button", { name: "New communication" }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.locator("#comm-subject").fill("Hearth Tea zero added sugar: what the lab found");
    await pick(page, "Type", /external/i, d);
    await pick(page, "Audience", null, d);
    await pick(page, "Brand", /Hearth Tea/, d);
    await d.locator("#comm-body").fill("Hearth Tea zero added sugar: our lab results for US media.");
    await d.getByRole("button", { name: "Create draft" }).click();
    await page.waitForTimeout(500);
    const txt = await bodyText(page);
    t.check(/froz|CRI-002|paused|held/i.test(txt), "freeze warning shown on a claim send for Hearth Tea US");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: what came in overnight (bell)", async (page) => {
    await t.goto("/dashboard");
    const b = await bell(page);
    t.check(b.length > 0, "bell opens");
    t.check(/COM-0(06|09|10)|zero added sugar/i.test(b), "frozen-send notices for my Hearth Tea sends");
    t.check(!BAD.test(b), "no undefined in notifications");
  });

  await t.step("c2 Read today's Hearth Tea coverage and the negative Shelf Check story", async (page) => {
    await openPr(page, t, "Coverage");
    const txt = await t.text();
    t.check(/Shoppers question the "zero added sugar" line/.test(txt), "COV-002 listed");
    t.check(/Negative/.test(txt), "negative sentiment visible");
    t.check(/420(K|k|,000)/.test(txt), "COV-002 reach 420K");
  });

  await t.step("c3 Check other markets: All regions, then back to United States", async (page) => {
    await openPr(page, t, "Coverage");
    const all = page.getByRole("button", { name: "All regions" });
    if (!t.check(await has(all), "All regions toggle for the market PR lead")) return;
    await all.click();
    t.check(await seen(page, /Revista Salão|Glow Report India/), "other markets' coverage appears");
    await page.getByRole("button", { name: /United States only/ }).click();
  });

  await t.step("c4 Social listening: Hearth Tea mentions before I brief reporters", async (page) => {
    await t.goto("/listening");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "listening open");
    t.check(/Hearth Tea/.test(txt), "Hearth Tea mentions listed");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c5 Reuse the published holding statement CNT-026", async (page) => {
    await openPr(page, t, "Press releases");
    t.check(await seen(page, /Hearth Tea statement on label questions/), "CNT-026 listed");
    const prev = page.getByRole("button", { name: "Preview Hearth Tea statement on label questions" });
    if (!t.check(await has(prev), "I can preview the statement")) return;
    await prev.click();
    t.check(await seen(page, /Published/), "statement reads Published");
    await page.keyboard.press("Escape");
  });

  await t.step("c6 Journeys: where the Silk Hair announcement goes out", async (page) => {
    await t.goto("/journeys");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "journeys open");
    t.check(/press|PR|media/i.test(txt) || MY_BRANDS.test(txt), "a press channel or my brands on journeys");
  });

  await t.step("c7 Ask MarCom which reporters to brief on Silk Hair", async (page) => {
    const ask = page.getByRole("button", { name: /Ask MarCom|Copilot|Ask AI/i }).first();
    if (!t.check(await has(ask), "Ask MarCom entry point")) return;
    await ask.click();
    const box = page.getByRole("textbox").last();
    await box.fill("Which US journalists should I brief on the Silk Hair salon repair line, and who covered Hearth Tea this month?");
    await box.press("Enter");
    await page.waitForTimeout(1500);
    const txt = await bodyText(page);
    t.check(/Pantry Ledger|Shelf Check/.test(txt), "answer names US contacts");
    t.check(!/Revista Salão|Glow Report India/.test(txt.split("Which US journalists").pop() ?? ""), "answer stays on the US market");
    await page.keyboard.press("Escape");
  });

  /* ---------------- d. Permission probes ---------------- */
  const probes = [["/budget", "budget"], ["/finance", "finance"], ["/reports", "board reports"], ["/admin", "admin"], ["/agencies", "agencies"], ["/people", "people"]];
  for (const [i, [route, what]] of probes.entries()) {
    await t.step(`d${i + 1} Probe: ${what} is closed to the PR Manager`, async () => {
      await t.goto(route);
      const txt = await t.text();
      t.check(RESTRICTED.test(txt) || !t.page.url().includes(route), `${route} refused`);
    });
  }

  await t.step("d7 I cannot approve anything, my own release included", async (page) => {
    await t.goto("/approvals");
    t.check(!(await has(page.getByRole("button", { name: /^Approve: /i }))), "no Approve buttons for the PR Manager");
  });

  await t.step("d8 Declaring on a brand I do not hold (Sparkle Dish US) is refused", async (page) => {
    await t.goto("/governance");
    const r = await declare(page, { title: "Sparkle Dish US pump leak", brand: /Sparkle Dish/, region: /United States/, summary: "Probe: not my brand." });
    t.check(/do not hold this brand/i.test(r.text) || !r.enabled, "R60 brand refusal");
    t.check(!(await seen(page, /Sparkle Dish US pump leak/, 1500)), "no incident created");
  });

  await t.step("d9 Declaring in another market (Silk Hair UK) is refused", async (page) => {
    await t.goto("/governance");
    const r = await declare(page, { title: "Silk Hair UK salon complaint", brand: /Silk Hair/, region: /United Kingdom/, summary: "Probe: not my market." });
    t.check(/leads PR for|Only the Corporate Communications Lead/i.test(r.text) || !r.enabled, "market refusal");
    t.check(!(await seen(page, /Silk Hair UK salon complaint/, 1500)), "no incident created");
  });

  await t.step("d10 Brand pickers offer only my brands (Hearth Tea, Silk Hair)", async (page) => {
    await openPr(page, t);
    await page.getByRole("button", { name: "New press release", exact: true }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    const rel = await optionsOf(page, "Brand", d);
    await page.keyboard.press("Escape");
    t.check(rel.length > 0 && rel.every((o) => MY_BRANDS.test(o)), `release brands only mine (got: ${rel.join(", ")})`);
    await t.goto("/communications");
    await page.getByRole("button", { name: "New communication" }).click();
    const c = dialog(page);
    await c.waitFor({ timeout: 4000 });
    const com = await optionsOf(page, "Brand", c);
    await page.keyboard.press("Escape");
    t.check(!com.some((o) => /Sparkle Dish|Glow Pure|Brightwash/.test(o)), `communication brands exclude others (got: ${com.join(", ")})`);
  });

  await t.step("d11 Must-do pages stay open: PR, communications, calendar, journeys, governance, listening, social", async () => {
    for (const r of ["/pr", "/communications", "/calendar", "/journeys", "/governance", "/listening", "/social", "/content"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} open to me`);
    }
  });
});
