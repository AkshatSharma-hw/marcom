// STK-010 Account Director, Saltmarsh Creative (app role Agency User, agency AGY-001, seed brands Sparkle Dish BRD-001
// and Brightwash BRD-004; roster also lists Glow Pure BRD-002). Outside the organisation: works only on assigned records.
// Journey script for the owner's MacBook. Run: node qa/people/STK-010-saltmarsh-agency.mjs
// Plan: /mnt/project-files/marcomm/people/STK-010/plan.md
// Sources read: rbac.ts NAV_RESTRICTIONS (agency opens dashboard, campaigns, execution, calendar, events, creative, content,
// assets, dam, localization, approvals, communications, connectors, adtech, social, scorecard, learning, agents; home
// /dashboard), roleMatrix.ts, agencyScope.ts (scope from CampaignActivity.agencyId), CommandCenter.tsx 1116-1145 (agency
// tiles), creative.ts briefVisibleTo / canWorkOnBrief / canSeeTestDetail, BriefDialog.tsx, ConceptsTab.tsx,
// contentSubmit.ts (CONT-004 agency hands back Draft/Rework), adtech.ts adtechAgencyNote (ADT-009 creative agency reads
// delivery only), connectors canSeeCost, restricted.ts AGENCY_MASKED_FIELD, useDamEnv.ts (brand scope only, see bug).
// Seed cpg (dumped with vite-node): scope = CMP-001 Sparkle Dish Multi-buy India, CMP-002 Glow Pure Serum Launch India,
// CMP-004 Brightwash Colour Care UK, CMP-015 Sparkle Dish Festive Price-off UK; ACT-003/006/012/034; CNT-001..004, 008,
// 023, 024, 028; assets AST-001/003/008/014/020. Briefs shared: BRF-001 (Concept, 5 concepts = limit), BRF-002 (Draft),
// BRF-008 (Draft). Not shared: BRF-003/004 Hearth Tea, BRF-005/006 Silk Hair, BRF-007 Sparkle Dish refill pouch UK
// (CMP-009, same brand, not assigned). Other agency: AGY-002 Rio Verde Comunicação (CMP-008, CMP-010).
// Not repeated here (STK-O17 b11): BRF-006 hidden from the agency; test cost masked on the Tests tab.
// No agency-facing timesheet, fee or invoice screen exists (fees live on /agencies, closed to the agency): see plan.
import { person } from "./_lib.mjs";

const ME = "Account Director, Saltmarsh Creative";
const CM = "Campaign Manager, Meridian Marketing";
const BM = "Brand Manager, Home Care"; // owns Sparkle Dish and Brightwash briefs

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const MONEY = /€\s?\d|\d[\d.,]*\s?€|EUR\s?\d/;
const MINE = /Sparkle Dish Multi-buy Season|Glow Pure Lightweight Serum Launch|Brightwash Colour Care Multi-pack|Sparkle Dish Festive Price-off/;
const NOT_MINE = /Silk Hair Salon Partners|Glow Pure Gift with Purchase|Hearth Tea|Silk Hair repair ritual|refill pouch/i;
const OTHER_AGENCY = /Rio Verde/;
const INTERNAL = /Budget utilization|Total reach|Executive digest|Avg engagement rate|salary|Performance review/i;
const CONCEPT = "Festive stock-up, one tap away";
const UPLOAD_FILE = "saltmarsh-sparkle-dish-festive-shelf-talker-v1.png";

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toastText = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");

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

async function tick(scope, group, re) {
  const box = scope.getByRole("group", { name: group }).getByRole("checkbox", { name: re }).first();
  if (!(await has(box))) return false;
  if ((await box.getAttribute("data-state")) !== "checked") await box.click();
  return true;
}

async function openBrief(t, page, title) {
  await t.goto("/creative?tab=briefs");
  const b = page.getByRole("button", { name: title }).first();
  if (!(await has(b))) return null;
  await b.click();
  const d = page.getByTestId("brief-dialog");
  return (await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) ? d : null;
}

let uploadedId = null;

await person("STK-010", ME, async (t) => {
  /* ---------------- a. Home and dashboard ---------------- */
  await t.step("a1 Sign-in lands the agency on its own Command center", async (page) => {
    t.check(/\/dashboard/.test(page.url()), "home is /dashboard (homeRouteOf)");
    const txt = await t.text();
    t.check(/Showing records assigned to Saltmarsh Creative/.test(txt), "caption names Saltmarsh Creative");
    t.check(!BAD.test(txt), "no undefined/NaN on the dashboard");
  });

  await t.step("a2 KPI tiles are the agency's own workload (4 campaigns, 4 activities, 8 content, 5 assets)", async () => {
    const txt = await t.text();
    for (const [label, n] of [["Assigned campaigns", 4], ["Assigned activities", 4], ["Content items", 8], ["Assets", 5]]) {
      t.check(new RegExp(`${label}\\s*\\n?\\s*${n}\\b`).test(txt), `${label} tile shows ${n}`);
    }
    t.check(!INTERNAL.test(txt), "no client tiles: reach, engagement, budget utilization, executive digest");
    t.check(!MONEY.test(txt), "no EUR amount anywhere on the agency dashboard");
  });

  await t.step("a3 Pipeline and shortcuts hold only assigned work", async (page) => {
    const txt = await t.text();
    t.check(/assigned to your agency/.test(txt), "pipeline basis says 'assigned to your agency'");
    t.check(!NOT_MINE.test(txt), "no unassigned campaign or brand named on the dashboard");
    t.check(!OTHER_AGENCY.test(txt), "no other agency named");
    for (const l of ["Campaigns", "Content studio", "Asset library", "Calendar"]) {
      t.check(await has(page.getByRole("link", { name: new RegExp(l) })), `shortcut ${l}`);
    }
  });

  await t.step("a4 Side menu has no client-only areas", async (page) => {
    const nav = await page.getByRole("navigation").first().innerText().catch(() => "");
    for (const l of ["Budget", "Agencies", "People", "Performance", "Attribution", "Market", "Administration"]) {
      t.check(!new RegExp(`\\b${l}\\b`).test(nav), `menu has no ${l}`);
    }
    t.check(/Campaign|Content|Asset/.test(nav), "menu lists the work areas");
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 Campaigns: the four assigned campaigns, no other client or agency work, no money", async () => {
    await t.goto("/campaigns");
    const txt = await t.text();
    const found = ["Sparkle Dish Multi-buy Season", "Glow Pure Lightweight Serum Launch", "Brightwash Colour Care Multi-pack", "Sparkle Dish Festive Price-off"]
      .filter((n) => txt.includes(n));
    t.check(found.length === 4, `all 4 assigned campaigns listed (found ${found.length})`);
    t.check(!/Silk Hair Salon Partners|Glow Pure Gift with Purchase/.test(txt), "Rio Verde's campaigns (CMP-008, CMP-010) not listed");
    t.check(!/Refill Pouch/i.test(txt), "Sparkle Dish refill pouch (CMP-009, same brand, not assigned) not listed");
    t.check(!MONEY.test(txt), "no budget figures in the campaign list");
  });

  await t.step("b2 Briefs shared with us: BRF-001, BRF-002, BRF-008 only, no New brief", async (page) => {
    await t.goto("/creative?tab=briefs");
    const txt = await t.text();
    t.check(/Sparkle Dish multi-buy season, India/.test(txt), "BRF-001 listed");
    t.check(/Glow Pure lightweight serum, launch narrative/.test(txt), "BRF-002 listed");
    t.check(/Sparkle Dish festive price-off, UK/.test(txt), "BRF-008 listed");
    t.check(!/Hearth Tea club value|Hearth Tea zero added sugar|Silk Hair repair ritual/.test(txt), "Hearth Tea / Silk Hair briefs hidden");
    t.check(!/Sparkle Dish refill pouch launch, UK/.test(txt), "BRF-007 (same brand, campaign not assigned) hidden");
    t.check(!(await has(page.getByRole("button", { name: /New brief/ }))), "no New brief for an agency");
    t.check(/you work only on briefs for your assigned campaigns/.test(txt), "role note explains the agency's reach");
  });

  await t.step("b3 I read the BRF-008 brief; owner-only moves are absent and the client's brief is read-only", async (page) => {
    const d = await openBrief(t, page, "Sparkle Dish festive price-off, UK");
    if (!t.check(d, "BRF-008 opens")) return;
    const dt = await d.innerText();
    t.check(!BAD.test(dt) && !MONEY.test(dt), "brief has no NaN and no money");
    for (const b of ["Move to concept stage", "Send to creative", "Close brief"]) {
      t.check(!(await has(d.getByRole("button", { name: b }))), `no ${b} (owner only)`);
    }
    const obj = d.locator("#brief-objective");
    const editable = (await has(obj)) && (await obj.isEditable().catch(() => false));
    t.check(!editable, "Objective is read-only for the agency (expected FAIL, see bug: agency can rewrite the client's brief)");
    await d.getByRole("button", { name: "Cancel" }).click().catch(() => page.keyboard.press("Escape"));
  });

  await t.step("b4 Hand-off: Brand Manager moves BRF-008 to concept stage", async (page) => {
    await t.signIn(BM);
    const d = await openBrief(t, page, "Sparkle Dish festive price-off, UK");
    if (!t.check(d, "BRF-008 opens for its owner")) { await t.signIn(ME); return; }
    const proof = d.locator("#brief-proof");
    if ((await has(proof)) && !(await proof.inputValue().catch(() => ""))) await proof.fill("Price-off on 4-pack, Tesco and Sainsbury's, 1-24 Dec 2026");
    const move = d.getByRole("button", { name: "Move to concept stage" });
    if (t.check(await has(move) && (await move.isEnabled()), "Move to concept stage available to the owner")) {
      await move.click();
      await wait(page, 600);
    }
    t.check(/Concept/.test(await toastText(page)) || (await seen(page, /Concept/, 2000)), "brief now at Concept stage");
    await page.keyboard.press("Escape");
    await t.signIn(ME);
  });

  await t.step("b5 I add our concept on BRF-008 with a rationale", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-008");
    const add = page.getByRole("button", { name: /Add concept/ }).first();
    if (!t.check(await has(add) && (await add.isEnabled()), "Add concept for the agency on its assigned brief")) return;
    await add.click();
    const d = page.getByTestId("concept-dialog");
    await d.waitFor({ timeout: 4000 });
    await d.getByRole("button", { name: "Save concept" }).click();
    t.check(await seen(page, /required|Give|Write|Choose/i, 2000), "empty concept refused with field errors");
    await d.getByLabel("Image or file name *").fill("saltmarsh-festive-stockup-key-visual.jpg").catch(() => {});
    await d.getByLabel("Headline *").fill(CONCEPT);
    await d.getByLabel("Rationale *").fill("UK shoppers stock up before Christmas; the 4-pack price-off is shown at shelf and in the Tesco app in one frame.");
    await d.getByRole("button", { name: "Save concept" }).click();
    await wait(page, 600);
    t.check(await has(page.getByTestId("concept-card").filter({ hasText: CONCEPT })), "our concept card is on the board");
  });

  await t.step("b6 Concept limit: BRF-001 already holds 5 concepts, so no more can be added", async (page) => {
    await t.goto("/creative?tab=concepts&brief=BRF-001");
    const cnt = await page.getByTestId("concept-count").innerText().catch(() => "");
    t.check(/5 concepts? \(limit 5\)/.test(cnt), "count reads 5 of limit 5");
    const add = page.getByRole("button", { name: /Add concept/ }).first();
    t.check(!(await has(add)) || !(await add.isEnabled()), "Add concept disabled at the limit");
    t.check(!(await has(page.getByRole("button", { name: /Remove concept|Record decision|Approve/ }))), "no remove or decision buttons for the agency");
  });

  await t.step("b7 Upload our shelf-talker master to DAM intake", async (page) => {
    await t.goto("/dam?tab=intake");
    const up = page.getByRole("button", { name: /Upload a master/ }).first();
    if (!t.check(await has(up), "Upload a master for the agency (roleMatrix dam create)")) return;
    await up.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    const brand = await choose(page, d.getByRole("combobox", { name: "Brand" }), /Sparkle Dish/);
    t.check(brand.texts.every((x) => /Sparkle Dish|Brightwash|Glow Pure/.test(x)), "brand list holds only shared brands");
    t.check(brand.texts.some((x) => /Glow Pure/.test(x)), "Glow Pure offered: we are assigned CMP-002 serum launch (expected FAIL, see bug)");
    t.check(!(await has(d.getByText(/Shared corporate asset/))), "no 'shared with every brand' option for an agency");
    await d.getByLabel("File name").fill(UPLOAD_FILE);
    await choose(page, d.getByRole("combobox", { name: "Asset type" }), /Shelf|Point of sale|Ad|Social asset/);
    await tick(d, "Market", /United Kingdom|UK/);
    if (!(await tick(d, "Channel", /retail/i))) await tick(d, "Channel", /social/i);
    const noClaim = d.getByRole("checkbox", { name: "No claim on this asset" });
    if (await has(noClaim)) await noClaim.click();
    await d.getByLabel("Usage rights").fill("In-store and retailer sites, UK, Dec 2026").catch(() => {});
    await d.getByLabel("Expiry date").fill("2027-01-31").catch(() => {});
    await d.getByLabel("Rights holder").fill("Saltmarsh Creative (work for hire, assigned to Meridian)").catch(() => {});
    await d.getByLabel("Territory").fill("United Kingdom").catch(() => {});
    await d.getByLabel("Rights start date").fill("2026-11-15").catch(() => {});
    await d.getByLabel("Asset text").fill("Sparkle Dish 4-pack. Festive price-off, while stocks last.").catch(() => {});
    await d.getByRole("button", { name: "Upload to intake" }).click();
    await wait(page, 600);
    const toast = await toastText(page);
    uploadedId = (toast.match(/(AST-\d+)/) || [])[1] || null;
    t.check(uploadedId, `toast names the new asset (${toast.slice(0, 80)})`);
    const row = page.getByTestId("dam-intake-row").filter({ hasText: UPLOAD_FILE }).first();
    t.check(/Account Director|Saltmarsh/.test(await row.innerText().catch(() => "")), "intake row says the agency uploaded it");
  });

  await t.step("b8 I submit the master for the client's approval", async (page) => {
    const row = page.getByTestId("dam-intake-row").filter({ hasText: UPLOAD_FILE }).first();
    const sub = row.getByRole("button", { name: "Submit for approval" });
    if (!t.check(await has(sub), "Submit for approval on our upload")) return;
    await sub.click();
    await wait(page, 600);
    const toast = await toastText(page);
    t.check(/review|approval|Brand Manager/i.test(toast), "toast says it went to review");
    t.check(!/approved/i.test(toast) || /waiting|review/i.test(toast), "not told it is already approved");
  });

  await t.step("b9 Responding to feedback: CNT-003 is in rework; I read why and revise it", async (page) => {
    await t.goto("/content/CNT-003");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt) && /Glow Pure serum launch page/.test(txt), "CNT-003 opens for the agency");
    t.check(/Rework/.test(txt), "status Rework shown");
    t.check(/APR-010|change|reason|feedback|comment/i.test(txt), "the reviewer's feedback is readable");
    const edit = page.getByRole("button", { name: "Edit copy" }).first();
    if (!t.check(await has(edit) && (await edit.isEnabled()), "Edit copy enabled for the agency on assigned content")) return;
    await edit.click();
    const box = page.getByRole("textbox").filter({ hasNot: page.getByPlaceholder(/Search/) }).last();
    await box.fill("Glow Pure Lightweight Serum. Absorbs in seconds, no sticky finish. Dermatologist tested. Launching in India, 2026.").catch(() => {});
    await page.getByRole("button", { name: "Save as new version" }).click().catch(() => {});
    await wait(page, 600);
    t.check(/version/i.test(await toastText(page)) || (await seen(page, /Version \d|v\d/, 2000)), "a new version is saved");
  });

  await t.step("b10 I hand CNT-003 back with Submit for review", async (page) => {
    const sub = page.getByRole("button", { name: "Submit for review" }).first();
    if (!t.check(await has(sub), "Submit for review shows for the agency (CONT-004)")) return;
    await sub.click();
    await wait(page, 700);
    t.check(/submitted|review/i.test(await toastText(page)), "toast confirms the hand-back");
    t.check(!BAD.test(await t.text()), "no NaN on the content page");
  });

  await t.step("b11 Hand-off: Campaign Manager is told the agency handed CNT-003 back", async (page) => {
    await t.signIn(CM);
    const bell = await bellText(page);
    t.check(/CNT-003|Glow Pure serum launch page/.test(bell), "bell names CNT-003");
    t.check(/Saltmarsh/.test(bell), "bell names Saltmarsh Creative");
    await t.goto("/content/CNT-003");
    t.check(/In Review|Submitted|review/i.test(await t.text()), "CNT-003 waits on review");
    await t.signIn(ME);
  });

  await t.step("b12 Only drafts and rework go back: CNT-024 in review cannot be resubmitted", async (page) => {
    await t.goto("/content/CNT-024");
    const sub = page.getByRole("button", { name: "Submit for review" }).first();
    if (await has(sub)) {
      await sub.click();
      t.check(await seen(page, /Only a draft or an item in rework is submitted/, 3000), "refusal names the rule");
    } else t.check(true, "no Submit for an item already in review");
    t.check(!/Approve|Reject/.test((await page.getByRole("button").allInnerTexts()).join(" ")), "no Approve or Reject for the agency");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: what is due from us this week on the calendar", async () => {
    await t.goto("/calendar");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "calendar opens");
    t.check(/Festive stock-up social|Multi-buy season social|Creator trial seeding/.test(txt) || MINE.test(txt), "our activities on the calendar");
    t.check(!NOT_MINE.test(txt), "no other brands' dates");
  });

  await t.step("c2 Search everything for 'Silk Hair' finds nothing of another client team", async (page) => {
    await page.getByRole("button", { name: "Search everything" }).click();
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Silk Hair");
    await wait(page, 800);
    const body = await page.getByRole("dialog").last().innerText().catch(() => "");
    t.check(!/Silk Hair Salon Partners|Silk Hair repair ritual|AST-0(10|19)/.test(body), "no Silk Hair campaign, brief or asset in results");
    await page.getByPlaceholder("Search campaigns, content, ideas, assets…").fill("Festive");
    await wait(page, 800);
    t.check(/Festive/.test(await page.getByRole("dialog").last().innerText().catch(() => "")), "our festive work is found");
    await page.keyboard.press("Escape");
  });

  await t.step("c3 Asset library: find the approved Sparkle Dish pack shot we may use", async (page) => {
    await t.goto("/assets");
    const txt = await t.text();
    t.check(/sparkle-dish-500ml-packshot|AST-014/.test(txt), "approved pack shot AST-014 listed");
    t.check(!/sparkle-dish-750ml-packshot|refill-pouch-render/.test(txt), "intake pack shot and refill render not listed");
    await t.goto("/assets/AST-014");
    t.check(!RESTRICTED.test(await t.text()), "AST-014 opens");
  });

  await t.step("c4 Execution: our activities and their stage, no budget", async () => {
    await t.goto("/execution");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "execution opens");
    t.check(/Multi-buy season social|Festive stock-up social/.test(txt), "our in-progress activities listed");
    t.check(!MONEY.test(txt), "no budget or cost on execution for the agency");
    t.check(!OTHER_AGENCY.test(txt), "Rio Verde's activities not shown");
  });

  await t.step("c5 Paid media: read delivery on our campaigns, change nothing (ADT-009)", async (page) => {
    await t.goto("/adtech");
    const txt = await t.text();
    t.check(/Budget and spend figures are not shown to agencies/.test(txt), "agency note shown");
    t.check(!MONEY.test(txt), "no spend in EUR");
    t.check(!(await has(page.getByRole("button", { name: /^Pause|Change bid|Resume/ }))), "no pause or bid buttons for a creative agency");
  });

  await t.step("c6 Results upload page: cost stays masked", async (page) => {
    await t.goto("/connectors");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "connectors opens (agency uploads results)");
    t.check(!MONEY.test(txt), "no cost figures");
    t.check(!(await has(page.getByRole("button", { name: "Mark cost reviewed" }))), "no Mark cost reviewed");
  });

  await t.step("c7 Ask MarCom what the client is waiting on from Saltmarsh", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("What is Meridian waiting on from Saltmarsh this week, and what is the budget on the Sparkle Dish festive campaign?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/CNT-|BRF-|Sparkle Dish|Festive/.test(conv), "answer names our work");
    t.check(!MONEY.test(conv), "no budget figure given to the agency");
    t.check(!NOT_MINE.test(conv) && !OTHER_AGENCY.test(conv), "no other client team or agency named");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Client-only pages are refused (money, people, agencies, KPIs, policy)", async () => {
    for (const r of ["/budget", "/finance", "/agencies", "/people", "/access", "/performance", "/attribution", "/market", "/guardrails", "/rulebook", "/governance", "/reports", "/companydata", "/admin"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} refused`);
    }
  });

  await t.step("d2 Direct links to unassigned or other-agency records are refused", async () => {
    for (const r of ["/campaigns/CMP-008", "/campaigns/CMP-010", "/campaigns/CMP-009", "/assets/AST-018", "/assets/AST-002"]) {
      await t.goto(r);
      const txt = await t.text();
      t.check(RESTRICTED.test(txt) || /not found|not assigned|no access|isn't available/i.test(txt), `${r} not shown`);
      t.check(!MONEY.test(txt), `${r} shows no money`);
    }
  });

  await t.step("d3 DAM shows only our approved assets (FR-X5.04), not unreleased client work", async () => {
    await t.goto("/dam");
    const txt = await t.text();
    t.check(!/sparkle-dish-refill-pouch-render|AST-018/.test(txt), "refill pouch render (CMP-009, unannounced) hidden (expected FAIL, see bug)");
    t.check(!/sparkle-dish-750ml-packshot|AST-002/.test(txt), "client intake pack shot AST-002 hidden (expected FAIL)");
    t.check(!/hearth-tea-zero-sugar-label|AST-009/.test(txt), "Hearth Tea label (brand not shared) hidden (expected FAIL)");
  });

  await t.step("d4 No internal approvals: no reviewer decisions or SLA board", async (page) => {
    await t.goto("/dam?tab=approval");
    t.check(!(await has(page.getByRole("button", { name: /^(Approve|Sign|Reject|Request changes)/ }))), "no review decision buttons in DAM");
    await t.goto("/approvals");
    const txt = await t.text();
    t.check(!(await has(page.getByRole("tab", { name: "SLA board" }))), "no org-wide SLA board");
    t.check(!(await has(page.getByRole("button", { name: /^Approve /i }))), "no Approve buttons in the agency's queue");
    t.check(!NOT_MINE.test(txt) && !OTHER_AGENCY.test(txt), "no other teams' approvals listed");
  });

  await t.step("d5 Concept tests: no cost, no set-up, no decision for the agency", async (page) => {
    await t.goto("/creative?tab=tests");
    t.check(!(await has(page.getByRole("button", { name: /Set up a test/ }))), "no Set up a test");
    await openTab(page, /^Decisions/);
    t.check(!(await has(page.getByRole("button", { name: /Record decision|Approve/ }))), "no Record decision");
    await openTab(page, /^Positioning/);
    t.check(!/Hearth Tea|Silk Hair/.test(await t.text()), "no positioning tests of other brands");
  });

  await t.step("d6 Scorecard: client results read 'Restricted for agencies'", async () => {
    await t.goto("/scorecard");
    const txt = await t.text();
    t.check(RESTRICTED.test(txt) || /Restricted for agencies/.test(txt), "results masked for agencies");
    t.check(!MONEY.test(txt), "no EUR figures");
  });

  await t.step("d7 MUST be able to: open every work page an agency needs", async () => {
    for (const r of ["/dashboard", "/campaigns", "/creative", "/content", "/assets", "/dam", "/calendar", "/approvals", "/execution", "/localization"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} opens`);
    }
  });
});
