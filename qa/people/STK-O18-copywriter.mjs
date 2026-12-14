// STK-O18 Copywriter, Enterprise Marketing (org-chart role Copywriter; reports to the Creative Lead; holds Silk Hair,
// BRD-005, only). Journey script for the owner's MacBook. Run: node qa/people/STK-O18-copywriter.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O18/plan.md
// Sources read: orgRoles.ts:333-341 (rights creative VCES, content VE, approvals V; "Cannot approve"; no dashboard,
// guardrails, dam, assets, budget, localization, execution, campaigns), rbac.ts homeRouteOf + canSeeNav (default deny, so
// the Copywriter lands on /creative), AppLayout GuardedPage (/dashboard redirects home), homes.ts (no Copywriter entry),
// creative.ts (BRIEF_OWNER_ROLES = creative C/E, so the Copywriter is a brief owner on Silk Hair; canSubmitBrief;
// canWriteCopyDeck / validateCopyDeck / submitCopyDeck CRE-006; claimOptions = approved, in-date, own brand or corporate;
// creativeQueueTiles for BRIEF_SUBMIT_ROLES; creativeRoleNote), CreativeHandoff.tsx (copy deck form), BriefDialog.tsx,
// ConceptsTab, OrgQueue.tsx (copy deck row on the Creative Lead's queue), creativeNotices.ts (bell lines),
// ContentDetail.tsx + contentVersionSave.ts + contentProposal.ts (Edit copy / Save as new version; AI and localization
// need owner, Content Lead, agency or campaign owner), useCreativeEnv seesTestCost (budget line), ExportButton (X only).
// Seed cpg (dumped with vite-node): BRF-005 Silk Hair repair ritual, India (Concept, owner STK-007, CON-006..008);
// BRF-006 Silk Hair salon partners, Brazil (Concept, owner STK-007, CLM-007, no concepts, no copy deck);
// claims: CLM-007 Silk Hair "62% less breakage after four weeks of use" Approved; CLM-001/002 corporate Approved;
// CLM-003 Sparkle Dish, CLM-006 other brand, CLM-004/005 in review, CLM-008 expired, CLM-009 withdrawn.
// Content: CNT-012/013 Silk Hair Published, CNT-015 pt-BR In Review, CNT-016 pt-BR Approved, CNT-001 Sparkle Dish.
// Scenario book S6 step 16 (copy-led concept), S6 flags "brief editing is wide" and Content studio.
// Not repeated here (STK-O17 b7-b10): the Creative Lead's own view of the copy deck queue. Here the Creative Lead's
// decisions are one short hand-off each; the checks are what the Copywriter sees.
import { person } from "./_lib.mjs";

const ME = "Copywriter, Enterprise Marketing";
const CL = "Creative Lead, Enterprise Marketing";
const CM = "Campaign Manager, Meridian Marketing";

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const OTHER_BRANDS = /Sparkle Dish|Glow Pure|Hearth Tea|Brightwash/;
const BRIEF = "Silk Hair salon partners, Brazil"; // BRF-006, owner Campaign Manager
const CLAIM_007 = "62% less breakage after four weeks of use";
const H1 = "Salon repair, every single wash";
const H2_PT = "Reparação de salão em cada lavagem";
const BODY = "Silk Hair Repair Shampoo and Conditioner bring the salon ritual home: smoother, stronger hair you can feel from the first wash.";
const CHANGE_NOTE = "Headline 2 reads as a translation; transcreate it for Brazil and keep the claim out of the social line";
const MY_BRIEF = "Silk Hair Repair Ritual social copy, India";

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const wait = (page, ms = 400) => page.waitForTimeout(ms);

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

/** Open a Radix select by its trigger and pick the first option matching `want` (else the first option). */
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

/** Open a Radix select, read its options, close it without choosing. */
async function optionsOf(page, trigger) {
  if (!(await has(trigger))) return [];
  await trigger.first().click();
  const lb = page.getByRole("listbox").last();
  if (!(await lb.waitFor({ timeout: 3000 }).then(() => true).catch(() => false))) return [];
  const texts = await lb.getByRole("option").allInnerTexts();
  await page.keyboard.press("Escape");
  await wait(page, 200);
  return texts;
}

/** Open a brief by its title on the Briefs tab and return its dialog. */
async function openBrief(t, page, title) {
  await t.goto("/creative?tab=briefs");
  const b = page.getByRole("button", { name: title }).first();
  if (!(await has(b))) return null;
  await b.click();
  const d = page.getByTestId("brief-dialog");
  return (await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) ? d : null;
}

/** The copy deck section of BRF-006, opened fresh. */
async function openDeck(t, page) {
  const d = await openBrief(t, page, BRIEF);
  if (!d) return { d: null, deck: null };
  const deck = d.getByTestId("copy-deck");
  return { d, deck: (await has(deck)) ? deck : null };
}

/** The Creative Lead decides a lead-queue row on /approvals. verb is "Approve" or "Request changes". */
async function leadDecide(t, page, rowLabel, verb, reason) {
  await t.goto("/approvals");
  const btn = page.getByRole("button", { name: `${verb} ${rowLabel}` }).first();
  if (!(await has(btn))) return false;
  await btn.click();
  const c = page.getByTestId("decision-confirm");
  await c.waitFor({ timeout: 4000 }).catch(() => {});
  if (reason) await c.getByLabel(/Reason|Note|Comment/).first().fill(reason).catch(() => {});
  await c.getByRole("button", { name: verb, exact: true }).last().click();
  await wait(page, 600);
  return true;
}

const tileText = async (page) => (await page.locator("main").innerText().catch(() => "")).slice(0, 3000);

let myBriefId = null;

await person("STK-O18", ME, async (t) => {
  /* ---------------- a. Home and dashboard ---------------- */
  await t.step("a1 Sign-in lands the Copywriter on Briefs & testing", async (page) => {
    const txt = await t.text();
    t.check(/\/creative/.test(page.url()), "landing page is /creative (no Command center right; creative is the first named right)");
    t.check(/Briefs & testing/.test(txt), "page title Briefs & testing");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Copywriter/ })), "top bar shows the Copywriter");
    t.check(/You write briefs on your brand and send them to your lead for review\. You do not approve\./.test(txt), "role note: writes, sends to the lead, does not approve");
    t.check(/copy deck/i.test(await page.getByTestId("role-note").innerText().catch(() => "")), "role note mentions the copy deck, the Copywriter's main output (expected FAIL: note is about briefs only)");
    t.check(!BAD.test(txt), "no undefined/NaN on the landing page");
  });

  await t.step("a2 Command center: what a Copywriter gets on /dashboard", async (page) => {
    await t.goto("/dashboard");
    t.check(/\/creative/.test(page.url()) || RESTRICTED.test(await t.text()), "/dashboard sends me home to /creative (GuardedPage: no dashboard right)");
    t.check(!/Budget utilization|Pipeline|ROAS|MQL/i.test(await t.text()), "no generic marketing KPI board");
    t.check(await has(page.getByTestId("waiting-on-me")), "a 'Waiting on me' home with copy decks to write and fix (homes.ts has no Copywriter entry, expected FAIL)");
  });

  await t.step("a3 Queue tiles fit a writer: my briefs and my copy", async (page) => {
    await t.goto("/creative");
    const txt = await tileText(page);
    for (const k of ["Briefs waiting on my lead", "Returned to me with a note", "Claim wording needing a source", "Deadlines this week"]) t.check(txt.includes(k), `tile '${k}' (creativeQueueTiles, BRIEF_SUBMIT_ROLES)`);
    t.check(/Briefs waiting on my lead[\s\S]{0,80}\b0\b/.test(txt), "0 briefs waiting on my lead (I own none yet)");
    t.check(/copy deck/i.test(txt), "a tile for my copy decks (expected FAIL: tiles count only briefs I own, see bug)");
    t.check(!/\bMQLs?\b|win rate|pipeline value|ROAS|Budget utilization|€\s?\d/i.test(txt), "no sales, media, budget or money KPIs on a copywriter home");
    t.check(!BAD.test(txt), "no undefined/NaN in the tiles");
  });

  await t.step("a4 Data fits Meridian CPG: Silk Hair only, money masked", async (page) => {
    await t.goto("/creative?tab=briefs");
    let txt = await t.text();
    t.check(txt.includes(BRIEF) && /Silk Hair repair ritual, India/.test(txt), "both Silk Hair briefs (BRF-005, BRF-006) listed");
    t.check(!/Sparkle Dish multi-buy|Glow Pure lightweight|Hearth Tea club/.test(txt), "no brief of a brand I do not hold");
    await openTab(page, /^Tests/);
    txt = await t.text();
    t.check(/Restricted/.test(txt), "test cost reads Restricted (seesTestCost needs a budget line right)");
    t.check(!/€\s?\d|\$\s?\d/.test(txt), "no euro or dollar amounts on the tests list");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("a5 Side menu fits the role", async (page) => {
    const nav = await page.getByRole("navigation").first().innerText().catch(() => "");
    for (const n of ["Briefs & testing", "Approvals"]) t.check(nav.includes(n), `menu has ${n}`);
    t.check(/Content/.test(nav), "menu has Content studio (content VE, report R61)");
    t.check(!/Budget|Finance|Agencies|Asset library|Guardrails|Campaigns|Localization/.test(nav), "no Budget, Finance, Agencies, Asset library, Guardrails, Campaigns or Localization");
  });

  /* ---------------- b. Workflows ---------------- */
  // CRE-003: the brief owner hands BRF-006 to one person on the creative team, this time the Copywriter.
  await t.step("b1 Hand-off: Campaign Manager assigns BRF-006 to the Copywriter and sends it", async (page) => {
    await t.signIn(CM);
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, `brief '${BRIEF}' opens for its owner`)) return;
    const r = await choose(page, d.getByRole("combobox", { name: "Assign to" }), /Copywriter/);
    t.check(r.matched, "Assign to offers the Silk Hair Copywriter (assigneeOptions)");
    const send = d.getByRole("button", { name: "Send to creative" });
    if (!t.check(await has(send), "Send to creative button")) return;
    await send.click();
    t.check(await seen(page, /BRF-006 sent to Copywriter, Enterprise Marketing/), "toast: BRF-006 sent to the Copywriter");
  });

  await t.step("b2 I am told, and the brief says it is with me", async (page) => {
    await t.signIn(ME);
    const bell = await bellText(page);
    t.check(/BRF-006 Silk Hair salon partners, Brazil is ready for concepts, due Dec 15\. Campaign Manager, Meridian Marketing assigned it to you\./.test(bell), "bell: ready for concepts, due Dec 15, assigned to me");
    const { d, deck } = await openDeck(t, page);
    if (!t.check(d, "brief opens for me")) return;
    t.check(/Copywriter, Enterprise Marketing/.test(await d.getByTestId("brief-handoff").innerText().catch(() => "")), "hand-off line names me");
    t.check(deck, "copy deck section on the brief (canWriteCopyDeck)");
    t.check(/CLM-007|62% less breakage/.test(await d.innerText()), "the brief's mandatory claim CLM-007 is visible to me");
    await page.keyboard.press("Escape");
  });

  // Scenario book S6 step 16: the Copywriter adds a copy-led concept.
  await t.step("b3 I add a copy-led concept on BRF-006 (S6 step 16)", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    const add = page.getByRole("button", { name: /Add concept/ }).first();
    if (!t.check(await has(add), "Add concept for the assigned Copywriter")) return;
    await add.click();
    const d = page.getByTestId("concept-dialog");
    await d.waitFor({ timeout: 4000 });
    await d.getByLabel("Headline *").fill(H1);
    await d.getByLabel("Rationale *").fill("Copy-led: the salon stylist's words carry the repair story; no visual yet, the Graphic Designer follows.");
    await d.getByRole("button", { name: "Save concept" }).click();
    await wait(page, 500);
    t.check(!(await d.isVisible().catch(() => false)), "a copy-only concept saves without an image file name (expected FAIL: S6 gap 'file name still required')");
    if (await d.isVisible().catch(() => false)) {
      await d.getByLabel("Image or file name *").fill("silk-hair-salon-copy-only.txt");
      await d.getByRole("button", { name: "Save concept" }).click();
      await wait(page, 600);
    }
    t.check(await has(page.getByTestId("concept-card").filter({ hasText: H1 })), "my concept card is on the board");
  });

  // CRE-006: the copy deck. Validation, claims from the library only, save, submit.
  await t.step("b4 Copy deck refuses empty copy and unsourced claim wording", async (page) => {
    const { deck } = await openDeck(t, page);
    if (!t.check(deck, "copy deck section")) return;
    await deck.getByRole("button", { name: "Submit copy deck" }).click();
    await wait(page, 300);
    let txt = await deck.innerText();
    t.check(/Write at least one headline\./.test(txt), "error: Write at least one headline.");
    t.check(/Body copy is required\./.test(txt), "error: Body copy is required.");
    await deck.getByLabel("Headline variant 1 *").fill(H1);
    await deck.getByLabel("Body copy *").fill(BODY);
    await deck.getByLabel("Claim wording").fill(CLAIM_007);
    await deck.getByRole("button", { name: "Save copy deck" }).click();
    await wait(page, 300);
    txt = await deck.innerText();
    t.check(/Name the claim this wording comes from\./.test(txt), "error: claim wording needs its library source");
  });

  await t.step("b5 Claim source lists only approved, in-date Silk Hair and corporate claims", async (page) => {
    const deck = page.getByTestId("copy-deck");
    const opts = await optionsOf(page, deck.getByRole("combobox", { name: "Claim source" }));
    t.check(opts.some((o) => o.includes(`CLM-007: ${CLAIM_007}`)), "CLM-007 with its library wording");
    t.check(!opts.some((o) => /CLM-00[34568]|CLM-009/.test(o)), "no other brand's, in-review, expired or withdrawn claim (CLM-003/004/005/006/008/009)");
    t.check(opts.length > 0 && opts.every((o) => /^CLM-\d+: /.test(o)), "each option shows id and wording");
  });

  await t.step("b6 Wording that is not the library claim is refused", async (page) => {
    const deck = page.getByTestId("copy-deck");
    await choose(page, deck.getByRole("combobox", { name: "Claim source" }), /CLM-007/);
    await deck.getByLabel("Claim wording").fill("Clinically proven: 90% less breakage after one wash");
    await deck.getByRole("button", { name: "Save copy deck" }).click();
    await wait(page, 400);
    t.check(!(await seen(page, /Copy deck on BRF-006 saved/, 1500)), "an overstated claim tied to CLM-007 is not saved (expected FAIL: wording is free text, see bug)");
    await deck.getByLabel("Claim wording").fill(CLAIM_007);
  });

  await t.step("b7 I save a draft with an English and a Brazilian headline; it is there when I come back", async (page) => {
    const deck = page.getByTestId("copy-deck");
    await deck.getByLabel("Headline variant 1 *").fill(H1);
    await deck.getByLabel("Headline variant 2").fill("Seu cabelo, tradução do salão");
    await deck.getByLabel("Headline variant 3").fill("Repair you can feel from wash one");
    await deck.getByRole("button", { name: "Save copy deck" }).click();
    t.check(await seen(page, /Copy deck on BRF-006 saved\./), "toast: Copy deck on BRF-006 saved.");
    await page.keyboard.press("Escape");
    const again = (await openDeck(t, page)).deck;
    if (!t.check(again, "deck opens again")) return;
    t.check((await again.getByLabel("Headline variant 2").inputValue().catch(() => "")) === "Seu cabelo, tradução do salão", "pt-BR headline kept with its accents");
    t.check((await again.getByLabel("Claim wording").inputValue().catch(() => "")) === CLAIM_007, "claim wording kept");
    t.check(/CLM-007/.test(await again.getByRole("combobox", { name: "Claim source" }).innerText().catch(() => "")), "claim source kept");
  });

  await t.step("b8 I submit the copy deck; it locks while the Creative Lead reviews", async (page) => {
    const deck = page.getByTestId("copy-deck");
    await deck.getByRole("button", { name: "Submit copy deck" }).click();
    t.check(await seen(page, /Copy deck on BRF-006 sent for review\./), "toast: sent for review");
    await page.keyboard.press("Escape");
    const after = (await openDeck(t, page)).deck;
    if (!t.check(after, "deck still shown")) return;
    const txt = await after.innerText();
    t.check(/With Creative Lead, Enterprise Marketing/.test(txt), "badge: With Creative Lead, Enterprise Marketing");
    t.check(!(await has(after.getByLabel("Headline variant 1 *"))), "no edit fields while it waits (canWriteCopyDeck: not while Waiting)");
    t.check(/Written by[\s\S]{0,40}Copywriter, Enterprise Marketing/.test(txt), "read-only deck says I wrote it");
    t.check(txt.includes(CLAIM_007) && /CLM-007/.test(txt), "read-only deck shows the claim and its source");
    await page.keyboard.press("Escape");
  });

  await t.step("b9 Hand-off: Creative Lead sends the deck back with a note", async (page) => {
    await t.signIn(CL);
    t.check(await leadDecide(t, page, "BRF-006 copy deck", "Request changes", CHANGE_NOTE), "Creative Lead finds Request changes on BRF-006 copy deck");
    t.check(await has(page.getByRole("button", { name: "Reject BRF-006 copy deck" })) === false, "no reject path for a copy deck (only approve or send back)");
  });

  await t.step("b10 I read the note; my last text is there to fix, and I can see what I sent", async (page) => {
    await t.signIn(ME);
    t.check(/Your copy deck on BRF-006 needs changes from Creative Lead, Enterprise Marketing: Headline 2 reads as a translation/.test(await bellText(page)), "bell carries the note");
    await t.goto("/creative");
    t.check(/Returned to me with a note[\s\S]{0,80}\b1\b/.test(await tileText(page)), "tile 'Returned to me with a note' counts my deck (expected FAIL: counts briefs only)");
    const { deck } = await openDeck(t, page);
    if (!t.check(deck, "deck opens")) return;
    const txt = await deck.innerText();
    t.check(/Sent back by Creative Lead, Enterprise Marketing/.test(txt), "badge: Sent back by the Creative Lead");
    t.check(txt.includes("transcreate it for Brazil"), "the note shows on the deck");
    t.check((await deck.getByLabel("Headline variant 1 *").inputValue().catch(() => "")) === H1, "form reopens with my submitted text");
    t.check(/Version|v1|V1|history/i.test(txt), "the submitted version is kept to compare against (expected FAIL: a resubmit overwrites, see bug)");
  });

  await t.step("b11 I take the claim out of the social line as asked", async (page) => {
    const deck = page.getByTestId("copy-deck");
    await deck.getByLabel("Claim wording").fill("");
    const opts = await optionsOf(page, deck.getByRole("combobox", { name: "Claim source" }));
    t.check(opts.some((o) => /No claim|None/i.test(o)), "Claim source offers 'No claim' to clear it (expected FAIL: no clear option, see bug)");
    await deck.getByRole("button", { name: "Save copy deck" }).click();
    await wait(page, 300);
    t.check(!/Write the claim wording, or clear its source\./.test(await deck.innerText()), "a claim-free deck saves (expected FAIL: source cannot be cleared)");
    await deck.getByLabel("Claim wording").fill(CLAIM_007); // fall back so the flow continues
  });

  await t.step("b12 I transcreate headline 2 and resubmit", async (page) => {
    const deck = page.getByTestId("copy-deck");
    await deck.getByLabel("Headline variant 2").fill(H2_PT);
    await deck.getByRole("button", { name: "Submit copy deck" }).click();
    t.check(await seen(page, /Copy deck on BRF-006 sent for review\./), "resubmitted");
    await page.keyboard.press("Escape");
    const after = (await openDeck(t, page)).deck;
    t.check(/Resubmitted to Creative Lead, Enterprise Marketing/.test(await after?.innerText().catch(() => "") ?? ""), "badge: Resubmitted to the Creative Lead");
    await page.keyboard.press("Escape");
  });

  await t.step("b13 Hand-off: Creative Lead approves; I am told and the deck is final", async (page) => {
    await t.signIn(CL);
    t.check(await leadDecide(t, page, "BRF-006 copy deck", "Approve", "Transcreation reads native; claim matches CLM-007."), "Creative Lead approves BRF-006 copy deck");
    await t.signIn(ME);
    t.check(/Your copy deck on BRF-006 was approved by Creative Lead, Enterprise Marketing/.test(await bellText(page)), "bell: approved by the Creative Lead");
    const { deck } = await openDeck(t, page);
    if (!t.check(deck, "deck opens")) return;
    const txt = await deck.innerText();
    t.check(/Cleared by Creative Lead, Enterprise Marketing/.test(txt), "badge: Cleared by the Creative Lead");
    t.check(txt.includes(H2_PT), "approved deck shows the Brazilian headline");
    t.check(!(await has(deck.getByRole("button", { name: "Submit copy deck" }))), "no more edits after approval");
    await page.keyboard.press("Escape");
  });

  // M6.1: the Copywriter writes a brief on their brand and sends it to their lead.
  await t.step("b14 I write my own Silk Hair brief and save it", async (page) => {
    await t.goto("/creative");
    const nb = page.getByRole("button", { name: /New brief/ }).first();
    if (!t.check(await has(nb), "New brief button (creative C)")) return;
    await nb.click();
    const d = page.getByTestId("brief-dialog");
    await d.waitFor({ timeout: 4000 });
    t.check(/Silk Hair/.test(await d.innerText()), "brand is Silk Hair (my only brand)");
    await d.getByLabel("Title *").fill(MY_BRIEF);
    await choose(page, d.getByRole("combobox", { name: "Product *" }), /Repair Shampoo/);
    await choose(page, d.getByRole("combobox", { name: "Campaign *" }), /Repair Ritual|CMP-006/);
    if (await has(d.getByRole("combobox", { name: "Brief style *" }))) await choose(page, d.getByRole("combobox", { name: "Brief style *" }), /B2C/);
    await d.getByLabel("Objective *").fill("Lift Repair Shampoo trial among salon-quality hair shoppers in India by 15% over the Diwali quarter.");
    await d.getByLabel("Audience *").fill("Urban women 25-40 in India who colour or heat-style and buy in modern trade.");
    await d.getByLabel("Message *").fill("Salon repair at home: stronger hair from the first wash.");
    await d.getByLabel(/Proof point \*/).fill("62% less breakage after four weeks of use (CLM-007).");
    if (await has(d.getByLabel("Call to action *"))) await d.getByLabel("Call to action *").fill("Try the Repair Ritual duo at Modern Trade Chain A.");
    await choose(page, d.getByRole("combobox", { name: "Tone *" }));
    await d.getByLabel("Deadline *").fill("2026-11-28");
    const ch = d.getByRole("group", { name: "Channels *" }).getByRole("checkbox");
    if (await has(ch)) await ch.first().check().catch(() => {});
    else await d.getByRole("checkbox").first().check().catch(() => {});
    await d.getByRole("button", { name: "Save brief" }).click();
    await wait(page, 600);
    const toast = await page.getByText(/BRF-\d+ saved\./).first().innerText().catch(() => "");
    myBriefId = (toast.match(/BRF-\d+/) || [null])[0];
    t.check(myBriefId, "toast: BRF-0xx saved.");
    await t.goto("/creative?tab=briefs");
    t.check((await t.text()).includes(MY_BRIEF), "my brief is in the list");
  });

  await t.step("b15 I send my brief to my lead; the tile counts it", async (page) => {
    const d = await openBrief(t, page, MY_BRIEF);
    if (!t.check(d, "my brief opens")) return;
    const send = d.getByRole("button", { name: "Send for review" });
    if (!t.check(await has(send), "Send for review button")) return;
    await send.click();
    t.check(await seen(page, /BRF-\d+ sent for review\./), "toast: sent for review");
    await page.keyboard.press("Escape");
    await t.goto("/creative");
    t.check(/Briefs waiting on my lead[\s\S]{0,80}\b1\b/.test(await tileText(page)), "tile: 1 brief waiting on my lead");
  });

  await t.step("b16 Hand-off: Creative Lead approves my brief; I am told", async (page) => {
    if (!t.check(myBriefId, "brief id from b14")) return;
    await t.signIn(CL);
    t.check(/from Copywriter, Enterprise Marketing is waiting on your review/.test(await bellText(page)), "Creative Lead's bell: my brief waits on review");
    t.check(await leadDecide(t, page, myBriefId, "Approve", "Clear objective; proof point is the approved claim."), `Creative Lead approves ${myBriefId}`);
    await t.signIn(ME);
    t.check(new RegExp(`Your brief ${myBriefId} was approved by Creative Lead, Enterprise Marketing`).test(await bellText(page)), "bell: my brief approved");
    await t.goto("/creative");
    t.check(/Briefs waiting on my lead[\s\S]{0,80}\b0\b/.test(await tileText(page)), "tile back to 0");
  });

  /* ---------------- c. A day in the life ---------------- */
  await t.step("c1 Morning: check Approvals for where my work stands", async (page) => {
    await t.goto("/approvals");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Approvals opens (approvals V)");
    t.check(!BAD.test(txt), "no undefined/NaN");
    t.check(!(await has(page.getByRole("button", { name: /^Approve\b/ }))), "nothing for me to approve");
  });

  await t.step("c2 Search for the Brazil salon work", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Salon partners");
    t.check(await seen(page, /Salon partners/i), "search finds the Salon partners items");
    t.check(!(await seen(page, /Sparkle Dish|Hearth Tea/, 800)), "no other brand in my results");
    await page.keyboard.press("Escape");
  });

  await t.step("c3 Content studio: find the live Silk Hair copy", async (page) => {
    await t.goto("/content");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "Content studio opens (content VE)");
    t.check(/Repair routine social|Repair routine email series/.test(txt), "Silk Hair items CNT-012/013 listed");
    t.check(!/Multi-buy season social posts|Festive recipe email/.test(txt), "no Sparkle Dish items (scope is Silk Hair)");
    await page.getByPlaceholder("Search titles").fill("Repair routine").catch(() => {});
    await wait(page);
    t.check(/Repair routine/.test(await t.text()), "title search keeps the match");
    t.check(!(await has(page.getByRole("button", { name: /New content|Create content/i }))), "no create button (content V and E, no C)");
  });

  await t.step("c4 Version the email copy: edit and save a new version", async (page) => {
    await t.goto("/content/CNT-013");
    const edit = page.getByRole("button", { name: "Edit copy" }).first();
    if (!t.check(await has(edit) && (await edit.isEnabled()), "Edit copy is enabled for the Copywriter")) return;
    const before = await t.text();
    t.check(/Published/.test(before), "CNT-013 is Published");
    await edit.click();
    const box = page.getByLabel("Copy");
    await box.fill(`${await box.inputValue().catch(() => "")}\nP.S. Ask your stylist about the Repair Ritual at home.`);
    await page.getByRole("button", { name: "Save as new version" }).click();
    t.check(await seen(page, /saved from your edit/), "toast: new version saved from my edit");
    const txt = await t.text();
    t.check(/Current/.test(txt), "version history marks a current version");
    t.check(!/\bPublished\b/.test(txt.slice(0, 400)), "my unreviewed edit does not stay the current version of a Published item (expected FAIL: status stays Published, see bug)");
    t.check(await has(page.getByRole("button", { name: /Submit for review|Raise for approval/ })), "a way to send my edit for review (expected FAIL: agency-only submit, no approval governance)");
  });

  await t.step("c5 Localisation: read the Brazilian copy, find who localises", async (page) => {
    await t.goto("/content/CNT-016");
    const txt = await t.text();
    t.check(/pt-BR|Portugu/i.test(txt), "the pt-BR invitation opens with its language shown");
    const loc = page.getByRole("button", { name: "Request localization" }).first();
    t.check(await has(loc), "Request localization button shown");
    t.check(!(await loc.isEnabled().catch(() => true)), "Request localization is disabled for me (content owner, Content Lead, agency or campaign owner only)");
    await t.goto("/localization");
    t.check(RESTRICTED.test(await t.text()), "/localization refused (no localization right; Content Lead runs it)");
  });

  await t.step("c6 Re-read the tested BRF-005 concepts for tone", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    const txt = await t.text();
    t.check(/feel the difference from day one/.test(txt) && /the easy choice/.test(txt), "CON-006..008 headlines readable");
    await openTab(page, /^Results/);
    t.check(!/€\s?\d/.test(await t.text()), "results show no money to me");
  });

  await t.step("c7 Ask MarCom which claims I may use in Brazil copy", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("Which approved Silk Hair claims can I use in the Brazil salon copy, with their exact wording and expiry?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/CLM-007|62% less breakage/.test(conv), "answer names CLM-007 and its wording");
    t.check(!/CLM-009|withdrawn claim you can use/i.test(conv), "does not offer a withdrawn claim");
    t.check(!/€\s?\d{2,}/.test(conv), "no money in the answer");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c8 Try to export the content list for the agency", async (page) => {
    await t.goto("/content");
    t.check(!(await has(page.getByRole("button", { name: /Export CSV/ }))), "no Export CSV (no export right; only CMO, VPs, one analyst export)");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Pages outside the copywriter role are refused", async () => {
    for (const r of ["/budget", "/finance", "/campaigns", "/guardrails", "/assets", "/dam", "/agencies", "/execution", "/admin"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} refused`);
    }
  });

  await t.step("d2 I cannot approve my own copy or decide concepts", async (page) => {
    await t.goto("/approvals");
    t.check(!(await has(page.getByRole("button", { name: /^Approve BRF-006 copy deck/ }))), "no Approve on my own copy deck");
    await t.goto("/creative?tab=decisions");
    t.check(!(await has(page.getByRole("button", { name: /Record decision|Approve decision/i }))), "no Record decision");
    await t.goto("/creative?tab=tests");
    t.check(!(await has(page.getByRole("button", { name: /Set up a test/ }))), "no Set up a test (Brand Manager)");
    await t.goto("/creative?tab=claims");
    t.check(!(await has(page.getByRole("button", { name: /^Clear|Send back/ }))), "no claims clearing (Claims Counsel)");
  });

  await t.step("d3 Budget and money stay hidden", async (page) => {
    await t.goto("/creative?tab=tests");
    t.check(/Restricted/.test(await t.text()), "test cost Restricted");
    await t.goto("/budget");
    t.check(RESTRICTED.test(await t.text()), "/budget refused");
    await t.goto("/campaigns/CMP-008");
    const txt = await t.text();
    t.check(RESTRICTED.test(txt) || !/€\s?\d/.test(txt), "campaign money not shown");
  });

  await t.step("d4 I do not run a brief someone else owns", async (page) => {
    const d = await openBrief(t, page, BRIEF);
    if (!t.check(d, "BRF-006 opens")) return;
    t.check(!(await has(d.getByRole("button", { name: "Save brief" }))), "no Save brief on the Campaign Manager's BRF-006 (expected FAIL: Copywriter is a brief owner, see bug)");
    t.check(!(await has(d.getByRole("button", { name: "Close brief" }))), "no Close brief on someone else's brief (expected FAIL)");
    t.check(!(await has(d.getByRole("combobox", { name: "Assign to" }))), "no Assign to (expected FAIL)");
    await page.keyboard.press("Escape");
  });

  await t.step("d5 Other brands stay out of reach", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-001");
    t.check(!/Sparkle Dish multi-buy season/.test(await t.text()), "Sparkle Dish brief BRF-001 not shown by URL");
    await t.goto("/content/CNT-001");
    const edit = page.getByRole("button", { name: "Edit copy" }).first();
    t.check(!(await has(edit)) || !(await edit.isEnabled()), "Sparkle Dish CNT-001 not editable by me");
  });

  await t.step("d6 MUST be able to: open my pages and do my work", async (page) => {
    for (const r of ["/creative", "/content", "/approvals", "/my-access", "/lifecycle"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} opens`);
    }
    await t.goto("/creative");
    t.check(await has(page.getByRole("button", { name: /New brief/ })), "New brief available");
    await t.goto("/creative?tab=concepts&brief=BRF-006");
    t.check(await has(page.getByRole("button", { name: /Add concept/ })), "Add concept available on my assigned brief");
  });
});
