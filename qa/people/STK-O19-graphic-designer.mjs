// STK-O19 Graphic Designer, Enterprise Marketing (org-chart role Graphic Designer; reports to the Creative Lead;
// seed gives Silk Hair BRD-005 only, oneBrand). Journey script for the owner's MacBook.
// Run: node qa/people/STK-O19-graphic-designer.mjs
// Plan: /mnt/project-files/marcomm/people/STK-O19/plan.md
// Sources read: orgRoles.ts (rights creative V, dam VCES, assets V, approvals V; limit "Submits for review";
// MODULE_FOLLOWS lifts assets to C+E because dam holds C and E), rbac.ts canSeeNav (structure roles default deny)
// and homeRouteOf (HOME_OF route /dam), homes.ts ('Graphic Designer' drivers: My assets in intake + ASSET_MAKER:
// Expiring in 60 days, Sent back with reason, Missing licences, Missing captions), homeDrivers.ts + useHomeInput.ts
// (asset rows are not held to the reader's brands), dam.ts (canUpload via DESIGNER_ROLES, canEditAsset = Intake only,
// canGenerateVariants incl. Graphic Designer, generatorMasters by brand only, canRequestRetirement, canShareAsset =
// DAM manager, damRoleNote, validateAssetDraft, packagingGtinProblem, submitAsset + brandApproverOf),
// AssetForm.tsx, IntakeTab.tsx, AssetDialog.tsx, VersionsPanel.tsx, VariantsTab.tsx, LibraryTab.tsx, PickerTab.tsx,
// ApprovalTab.tsx, AssetLibrary.tsx (Brand center, brandChecklistItems), ConceptsTab.tsx / CreativeHandoff.tsx (CRE-003).
// Seed cpg (dumped with vite-node): Silk Hair assets AST-010 film (approved, rights end 15 Dec 2026, talent release),
// AST-011 pack shot (approved, v2), AST-019 intake, Ready for approval, CLM-007; other brands' intake: AST-002, AST-004,
// AST-016, AST-017 (Sent back). Templates TPL-001 Corporate social set (enterprise). SKU GTINs are "PENDING".
// Scenario book S6 steps 29, 30, 33, 34, 36a-36d; home table (Graphic Designer: my uploads held in intake and why;
// my assets sent back); edge cases EC1, EC4, EC5.
// Not repeated here (STK-O17 covers it): linking a visual to a concept (b4-b6) and submitting AST-019 through the
// Creative Lead and VP of Brand signatures (b16-b20).
import { person } from "./_lib.mjs";

const ME = "Graphic Designer, Enterprise Marketing";
const CL = "Creative Lead, Enterprise Marketing";
const BM = "Brand Manager, Beauty & Personal Care"; // STK-G08, Silk Hair Brand Manager: approves no-claim assets and variants
const DAMM = "Content Lead, Enterprise Marketing"; // STK-002, the DAM manager for Silk Hair

const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|Infinity/;
const RESTRICTED = /This area is restricted/;
const OTHER_BRANDS = /sparkle-dish|glow-pure|hearth-tea|brightwash/i;

const PACK_FILE = "silk-hair-repair-shampoo-300ml-br-packshot.png";
const RETAIL_FILE = "silk-hair-repair-duo-ecommerce-hero-br.jpg";
const GTIN = "7891000300121"; // a valid GTIN-13 (check digit 1); Meridian's SKU-SH-BR-300 holds "PENDING"
const SEND_BACK = "Logo clear space too tight on the 1:1 crop: keep the cap height of the S on all sides";
const RETIRE_REASON = "Replaced by the new 300 ml Brazil pack shot; the old duo pack design is out of market";

const seen = (page, re, timeout = 4000) => page.getByText(re).first().waitFor({ timeout }).then(() => true).catch(() => false);
const has = async (loc) => (await loc.count()) > 0;
const dialog = (page) => page.getByRole("dialog").last();
const wait = (page, ms = 400) => page.waitForTimeout(ms);
const toastText = async (page) => (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" | ");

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

/** Tick the first checkbox matching `re` inside the fieldset named `group`. */
async function tick(scope, group, re) {
  const box = scope.getByRole("group", { name: group }).getByRole("checkbox", { name: re }).first();
  if (!(await has(box))) return false;
  if ((await box.getAttribute("data-state")) !== "checked") await box.click();
  return true;
}

async function openTab(page, re) {
  const tab = page.getByRole("tab", { name: re }).first();
  if (await has(tab)) { await tab.click(); await wait(page, 300); return true; }
  return false;
}

/** Open an asset's sheet on /dam by its id (the page reads ?asset=). */
async function openAsset(t, page, id, tab = "library") {
  await t.goto(`/dam?tab=${tab}&asset=${id}`);
  const d = dialog(page);
  return (await d.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) ? d : null;
}

/** Fill the upload form. `ready` = all required metadata; otherwise usage rights are left out. */
async function fillUpload(page, d, { name, kind, ready }) {
  await d.getByLabel("File name").fill(name);
  await choose(page, d.getByRole("combobox", { name: "Asset type" }), kind);
  if (/Pack shot/.test(String(kind))) {
    await d.getByLabel("GTIN").fill(GTIN).catch(() => {});
    await d.getByLabel("Pack size", { exact: true }).fill("300").catch(() => {});
    await choose(page, d.getByRole("combobox", { name: "Pack size unit" }), /^ml$/);
  }
  await tick(d, "Market", /Brazil/);
  if (!(await tick(d, "Channel", /retail/i))) await tick(d, "Channel", /social/i);
  const noClaim = d.getByRole("checkbox", { name: "No claim on this asset" });
  if (await has(noClaim)) await noClaim.click();
  if (ready) await d.getByLabel("Usage rights").fill("Paid and owned digital and retailer sites, Brazil");
  await d.getByLabel("Expiry date").fill("2027-06-30");
  await d.getByLabel("Rights holder").fill("Meridian Consumer Group (studio shoot, buy-out)");
  await d.getByLabel("Territory").fill("Brazil");
  await d.getByLabel("Rights start date").fill("2026-11-01");
  await d.getByLabel("Asset text").fill("Silk Hair shampoo, 300 ml. Shampoo, then conditioner.");
}

let packId = null; // the pack shot uploaded in b3
let retailId = null; // the retailer image held in intake in b4

await person("STK-O19", ME, async (t) => {
  /* ---------------- a. Home and dashboard ---------------- */
  await t.step("a1 Sign-in lands the designer on Asset operations", async (page) => {
    const txt = await t.text();
    t.check(/\/dam/.test(page.url()), "landing page is /dam (homes.ts route for Graphic Designer)");
    t.check(/Asset operations/.test(txt), "page title Asset operations");
    t.check(await has(page.getByRole("button", { name: /^Signed in as Graphic Designer/ })), "top bar shows Graphic Designer");
    t.check(/You upload masters, finish them in intake and submit them for review/.test(txt), "role note says what a designer does (damRoleNote)");
    t.check(/Silk Hair/.test(txt), "scope line names Silk Hair, my one brand");
    t.check(!BAD.test(txt), "no undefined/NaN on the landing page");
  });

  await t.step("a2 Command center: what a designer gets on /dashboard", async (page) => {
    await t.goto("/dashboard");
    const txt = await t.text();
    t.check(RESTRICTED.test(txt) || !/Command center/.test(txt), "no Command center right: /dashboard refused or sends me home");
    await t.goto("/dam");
    t.check(await has(page.getByTestId("waiting-on-me")), "a 'Waiting on me' card on my home");
    for (const k of ["assetsInIntake", "assetsExpiring60", "assetsSentBack", "assetsMissingLicence", "assetsMissingCaptions"]) {
      t.check(await has(page.locator(`[data-driver="${k}"]`)), `driver tile ${k}`);
    }
    t.check(!/Budget utilization|Pipeline|ROAS|MQL|win rate/i.test(await t.text()), "no money, media or sales KPIs on a designer home");
  });

  await t.step("a3 Driver numbers are my Silk Hair work, not every brand's", async (page) => {
    const tile = async (k) => (await page.locator(`[data-driver="${k}"]`).innerText().catch(() => ""));
    const intake = await tile("assetsInIntake");
    t.check(/My assets in intake/.test(intake), "tile label 'My assets in intake'");
    t.check(/(^|\n)\s*1\s*(\n|$)/.test(intake), `1 in intake (AST-019 is the only Silk Hair one; other brands hold AST-002/004/016): got '${intake.replace(/\s+/g, " ")}' (expected FAIL, see bug)`);
    t.check(/(^|\n)\s*0\s*(\n|$)/.test(await tile("assetsSentBack")), "0 sent back (AST-017 is Glow Pure, not mine) (expected FAIL)");
    t.check(/(^|\n)\s*0\s*(\n|$)/.test(await tile("assetsMissingLicence")), "0 missing licences on Silk Hair (AST-016 is Hearth Tea) (expected FAIL)");
    t.check(/AST-010|Dec 15/.test(await tile("assetsExpiring60")), "expiring in 60 days names AST-010, the salon film (15 Dec 2026)");
    t.check(/—/.test(await tile("assetsMissingCaptions")), "Missing captions shows no data (NOT_HELD) on an image designer's home");
  });

  await t.step("a4 Page tiles and data fit Meridian Silk Hair; no money shown", async (page) => {
    const txt = await t.text();
    for (const k of ["On offer to channels", "Held in intake", "Pending approval", "Waiting on campaign owners"]) t.check(txt.includes(k), `tile '${k}'`);
    await openTab(page, /^Library/);
    const lib = await t.text();
    t.check(/silk-hair-repair-duo-packshot|AST-011/.test(lib), "AST-011 Silk Hair pack shot in my library");
    t.check(!OTHER_BRANDS.test(lib.replace(/meridian-statement-letterhead/g, "")), "no other brand's file in my library (oneBrand scope)");
    t.check(!/[$€]\s?\d/.test(lib), "no money on the designer's asset pages");
    t.check(!BAD.test(lib), "no undefined/NaN");
  });

  await t.step("a5 Side menu fits the role", async (page) => {
    const nav = page.locator("nav, aside").first();
    t.check(await has(nav.locator('a[href$="/dam"]')), "Asset operations in the menu");
    t.check(await has(nav.locator('a[href$="/creative"]')), "Briefs & testing in the menu (creative V)");
    t.check(await has(nav.locator('a[href$="/approvals"]')), "Approvals in the menu");
    for (const r of ["/budget", "/campaigns", "/dashboard", "/finance", "/agencies"]) t.check(!(await has(nav.locator(`a[href$="${r}"]`))), `no ${r} in the menu`);
  });

  /* ---------------- b. Workflows ---------------- */
  await t.step("b1 Hand-off: Creative Lead asks me for a visual on a Silk Hair concept, due 25 Nov", async (page) => {
    await t.signIn(CL);
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    const req = page.getByRole("button", { name: /^Request a visual for CON-/ }).first();
    if (!t.check(await has(req), "Request a visual on a BRF-005 concept")) return;
    await req.click();
    const d = page.getByTestId("visual-request-dialog");
    await d.waitFor({ timeout: 4000 });
    t.check(/Graphic Designer, Enterprise Marketing/.test(await d.getByRole("combobox", { name: "Assign to *" }).innerText().catch(() => "")), "assignee is me");
    await d.getByLabel("Due date *").fill("2026-11-25");
    await d.getByRole("button", { name: "Request visual" }).click();
    await wait(page, 500);
  });

  await t.step("b2 I find the visuals I owe: bell, concept board, and a list or tile", async (page) => {
    await t.signIn(ME);
    t.check(/Visual needed on CON-\d+/.test(await bellText(page)), "bell: visual needed, from the Creative Lead");
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    t.check(/Visual needed: Graphic Designer, Enterprise Marketing, due Nov 25/.test(await t.text()), "concept shows my request with its due date");
    t.check(await has(page.getByRole("button", { name: /^Link the visual for CON-/ })), "Link the visual offered to me (the link itself is STK-O17 b5)");
    await t.goto("/creative");
    t.check(/Visuals? (due|requested|assigned)|Visual requests/i.test(await t.text()), "a list or tile of visuals assigned to me across briefs (expected FAIL, see bug)");
    await t.goto("/dam");
    t.check(/Visual/i.test(await page.getByTestId("waiting-on-me").innerText().catch(() => "")), "the request is on my Waiting on me (expected FAIL)");
  });

  await t.step("b3 Upload a Silk Hair pack shot master (S6 29): the form checks GTIN, expiry and claim", async (page) => {
    await t.goto("/dam?tab=intake");
    await page.getByRole("button", { name: /Upload a master/ }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    t.check(/Silk Hair/.test(await d.getByRole("combobox", { name: "Brand" }).innerText().catch(() => "")), "brand preset to Silk Hair");
    const brand = await choose(page, d.getByRole("combobox", { name: "Brand" }), /Silk Hair/);
    t.check(brand.texts.every((x) => /Silk Hair/.test(x)), "brand list holds Silk Hair only");
    await d.getByRole("button", { name: "Upload to intake" }).click();
    t.check(await seen(page, /Name the file/), "empty save: 'Name the file.'");
    t.check(await seen(page, /Choose the asset type/), "empty save: 'Choose the asset type.'");
    await fillUpload(page, d, { name: PACK_FILE, kind: /^Pack shot$/, ready: true });
    t.check(!(await has(d.getByText(/Shared corporate asset/))), "no 'shared with every brand' box for a designer (canShareAsset)");
    await d.getByLabel("GTIN").fill("PENDING");
    await d.getByRole("button", { name: "Upload to intake" }).click();
    t.check(await seen(page, /GTIN of 8, 12, 13 or 14 digits/), "GTIN 'PENDING' (what Meridian's SKU holds) is refused (see bug)");
    await d.getByLabel("GTIN").fill(GTIN);
    await d.getByLabel("Expiry date").fill("2026-10-01");
    await d.getByRole("button", { name: "Upload to intake" }).click();
    t.check(await seen(page, /Choose an expiry date from today onwards/), "a past expiry is refused (EC4)");
    await d.getByLabel("Expiry date").fill("2027-06-30");
    t.check(/All required metadata is here/.test(await d.getByTestId("missing-note").innerText().catch(() => "")), "live note: all metadata present");
    await d.getByRole("button", { name: "Upload to intake" }).click();
    t.check(await seen(page, /AST-\d+ is ready to submit for approval/), "toast: ready to submit");
    packId = ((await toastText(page)).match(/(AST-\d+) is ready/) || [])[1] || null;
    t.check(packId, "new asset id read from the toast");
    await wait(page, 500);
    const row = page.getByTestId("dam-intake-row").filter({ hasText: PACK_FILE }).first();
    t.check(await has(row), "the pack shot is in Intake");
    t.check(/Ready for approval/.test(await row.innerText().catch(() => "")), "status Ready for approval, Missing: Nothing");
  });

  await t.step("b4 Upload a retailer e-commerce image without rights: held in intake (S6 30)", async (page) => {
    await page.getByRole("button", { name: /Upload a master/ }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await fillUpload(page, d, { name: RETAIL_FILE, kind: /^Ad$|^Social asset$/, ready: false });
    t.check(/Will be held in intake\. Missing:.*usage rights/.test(await d.getByTestId("missing-note").innerText().catch(() => "")), "live note: held, missing usage rights");
    const chan = (await d.getByRole("group", { name: "Channel" }).innerText().catch(() => ""));
    t.check(/retail|e-?commerce/i.test(chan), "a retailer or e-commerce channel to choose (S6 30 gap: none)");
    await d.getByRole("button", { name: "Upload to intake" }).click();
    t.check(await seen(page, /held in intake\. Missing:.*usage rights/), "toast: held, missing usage rights");
    retailId = ((await toastText(page)).match(/(AST-\d+) held in intake/) || [])[1] || null;
    await wait(page, 400);
    const row = page.getByTestId("dam-intake-row").filter({ hasText: RETAIL_FILE }).first();
    t.check(/usage rights/.test(await row.innerText().catch(() => "")), "Missing column: usage rights");
    t.check(!(await has(row.getByRole("button", { name: "Submit for approval" }))), "no Submit while metadata is missing");
  });

  await t.step("b5 Versioning: finish the held image as version 2, see both versions", async (page) => {
    if (!t.check(retailId, "retail image id from b4")) return;
    const d = await openAsset(t, page, retailId, "intake");
    if (!t.check(d, "asset sheet opens")) return;
    await d.getByLabel("Usage rights").fill("Retailer product pages, Synthetic Supermarket E, Brazil");
    await d.getByRole("button", { name: "Save new version" }).click();
    t.check(await seen(page, /Saved as version 2/), "toast: Saved as version 2");
    await openTab(d, /^Versions/);
    t.check((await d.getByTestId("dam-version-row").count()) >= 2, "Versions lists v1 and v2");
    t.check(await has(d.getByRole("button", { name: /^Roll back to v1/ })), "Roll back to v1 offered while in intake");
    t.check(await seen(page, /version 2/), "sheet header says version 2");
    await page.keyboard.press("Escape");
  });

  await t.step("b6 Submit the no-claim pack shot: it waits on the Silk Hair Brand Manager", async (page) => {
    if (!t.check(packId, "pack shot id from b3")) return;
    await t.goto("/dam?tab=intake");
    const row = page.getByTestId("dam-intake-row").filter({ hasText: PACK_FILE }).first();
    const sub = row.getByRole("button", { name: "Submit for approval" });
    if (!t.check(await has(sub), "Submit for approval on my row (DAM-009)")) return;
    await sub.click();
    await wait(page, 600);
    const toast = await toastText(page);
    t.check(!/fast tracked and approved/.test(toast), `the toast does not say approved while it waits on the Brand Manager: '${toast}' (expected FAIL, see bug)`);
    const d = await openAsset(t, page, packId, "approval");
    if (!d) return;
    await openTab(d, /^Approval/);
    const st = await d.getByTestId("dam-review-state").innerText().catch(() => "");
    t.check(/In review/.test(st), "review state In review");
    t.check(/Brand Manager approves it alone/.test(st), "reason names the brand's Brand Manager (WF-004)");
    await page.keyboard.press("Escape");
    await t.goto("/dam?tab=approval");
    t.check(!(await has(page.getByRole("button", { name: `Decide ${packId}` }))), "I cannot decide my own submission (EC1)");
  });

  await t.step("b7 Hand-off: Brand Manager sends the pack shot back (36a)", async (page) => {
    await t.signIn(BM);
    t.check(/pack|AST-|waiting/i.test(await bellText(page)), "Brand Manager's bell: an asset waits on them");
    await t.goto("/dam?tab=approval");
    const dec = page.getByRole("button", { name: `Decide ${packId}` });
    if (!t.check(await has(dec), "Decide on my pack shot for the Brand Manager")) return;
    await dec.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByLabel("Note").fill(SEND_BACK);
    await d.getByRole("button", { name: "Send back" }).click();
    t.check(await seen(page, /sent back/i), "toast: sent back");
  });

  await t.step("b8 I read the note, fix the file as a new version and resubmit (36c-36d)", async (page) => {
    await t.signIn(ME);
    t.check(/clear space/i.test(await bellText(page)), "my bell carries the 'logo clear space' note");
    const tile = await page.locator('[data-driver="assetsSentBack"]').innerText().catch(() => "");
    t.check(/(^|\n)\s*[1-9]/.test(tile), "home 'Sent back with reason' counts it");
    const d = await openAsset(t, page, packId, "intake");
    if (!t.check(d, "sheet opens")) return;
    await openTab(d, /^Approval/);
    t.check(/Reviewer note: Logo clear space/.test(await d.getByTestId("dam-review-state").innerText().catch(() => "")), "reviewer note on the Approval tab");
    await openTab(d, /^Details/);
    await d.getByLabel("Tags").fill("pack shot, Brazil, 300 ml, clear space fixed");
    await d.getByLabel("File name").fill(PACK_FILE.replace(".png", "-v2.png"));
    await d.getByRole("button", { name: "Save new version" }).click();
    t.check(await seen(page, /Saved as version \d/), "toast: saved as a new version");
    await openTab(d, /^Approval/);
    const sub = d.getByRole("button", { name: "Submit for approval" });
    if (!t.check(await has(sub) && await sub.isEnabled(), "Submit for approval again")) return;
    await sub.click();
    await wait(page, 500);
    t.check(/In review/.test(await d.getByTestId("dam-review-state").innerText().catch(() => "")), "new review In review");
    await page.keyboard.press("Escape");
  });

  await t.step("b9 Hand-off: Brand Manager approves; I see it on offer to channels", async (page) => {
    await t.signIn(BM);
    await t.goto("/dam?tab=approval");
    const dec = page.getByRole("button", { name: `Decide ${packId}` });
    if (t.check(await has(dec), "resubmitted pack shot waits on the Brand Manager")) {
      await dec.click();
      const d = dialog(page);
      await d.getByLabel("Note").fill("Clear space fixed. Approved for Brazil retail.").catch(() => {});
      await d.getByRole("button", { name: "Approve" }).last().click();
      const c = page.getByTestId("decision-confirm");
      if (await c.isVisible().catch(() => false)) await c.getByRole("button", { name: "Approve", exact: true }).click();
      t.check(await seen(page, /approved/i), "toast: approved");
    }
    await t.signIn(ME);
    t.check(/approved|released/i.test(await bellText(page)), "my bell: the pack shot was approved");
    await t.goto("/dam?tab=picker");
    await choose(page, page.getByRole("combobox", { name: "Channel" }), /retail/i);
    t.check((await t.text()).includes(packId ?? "none"), "my pack shot is on offer in the channel picker for retail media");
  });

  await t.step("b10 Resize for channels: generate the social set from my pack shot", async (page) => {
    await t.goto("/dam?tab=variants");
    if (!t.check(await seen(page, /Generate variants from a master/), "the generator is offered to me (DAM-006)")) return;
    const m = await choose(page, page.getByRole("combobox", { name: "Master asset" }), new RegExp(`^${packId} `));
    t.check(m.texts.length > 0 && m.texts.every((x) => /silk-hair/i.test(x)), "masters are Silk Hair only");
    t.check(m.texts.every((x) => !/\.mp4|\.mov/i.test(x)), "no video master offered to an image designer (expected FAIL: AST-010, see bug)");
    t.check(m.matched, "my newly approved pack shot is a master");
    const tp = await choose(page, page.getByRole("combobox", { name: "Template" }), /Corporate social set/);
    t.check(tp.texts.every((x) => !/Glow Pure|Sparkle Dish/.test(x)), "no other brand's template");
    await page.getByLabel("Headline").fill("Salon shine at home, now in 300 ml for Brazil, with conditioner that finishes the routine every time");
    await page.getByLabel("Supporting line").fill("Shampoo, then conditioner.").catch(() => {});
    await page.getByLabel("Call to action").fill("Shop now").catch(() => {});
    t.check(await seen(page, /over by \d+/), "fit check warns a headline over its text area");
    await page.getByRole("button", { name: "Generate variants" }).click();
    t.check(await seen(page, /flagged for overflow/), "toast: flagged for overflow and held back");
  });

  await t.step("b11 Fix the overflowing text; the set goes to the template owner", async (page) => {
    const fix = page.getByRole("button", { name: /^Fix VAR-/ }).first();
    if (!t.check(await has(fix), "Fix text on a flagged variant")) return;
    await fix.click();
    const d = dialog(page);
    await d.waitFor({ timeout: 4000 });
    await d.getByLabel("Headline").fill("Salon shine at home");
    await d.getByRole("button", { name: /Save and list/ }).click();
    t.check(await seen(page, /listed for approval/), "toast: listed for approval");
    t.check(/Decided by the template owner: the Brand Manager/.test(await t.text()), "the page says the Brand Manager decides variants");
    t.check(!(await has(page.getByRole("button", { name: /^Approve VAR-/ }))), "I cannot approve variants myself");
  });

  await t.step("b12 Hand-off: Brand Manager approves a variant; I see it approved", async (page) => {
    await t.signIn(BM);
    await t.goto("/dam?tab=variants");
    const row = page.locator("tr").filter({ hasText: packId ?? "none" }).filter({ has: page.getByRole("button", { name: /^Approve VAR-/ }) }).first();
    if (t.check(await has(row), "Brand Manager sees my variants waiting")) {
      await row.getByRole("button", { name: /^Approve VAR-/ }).click();
      await wait(page, 500);
    }
    await t.signIn(ME);
    await t.goto("/dam?tab=variants");
    const mine = await page.locator("tr").filter({ hasText: packId ?? "none" }).allInnerTexts();
    t.check(mine.some((x) => /Approved/.test(x)), "one of my variants reads Approved");
    t.check(mine.some((x) => /1080 x 1080|1080 x 1920|1200 x 628/.test(x)), "variant sizes are the social set's (1080x1080, 1080x1920, 1200x628)");
  });

  await t.step("b13 Rights: ask the DAM manager to retire the old Silk Hair pack shot (DAM-007)", async (page) => {
    const d = await openAsset(t, page, "AST-011");
    if (!t.check(d, "AST-011 sheet opens")) return;
    t.check(!(await has(d.getByRole("button", { name: "Retire asset" }))), "no Retire asset for me (DAM manager only)");
    t.check(!(await has(d.getByRole("button", { name: "Save new version" }))), "an approved asset is read-only to me (canEditAsset: intake only)");
    const ask = d.getByRole("button", { name: "Request retirement of AST-011" });
    if (!t.check(await has(ask), "Request retirement offered on a seeded Silk Hair asset")) return;
    await ask.click();
    const c = page.getByTestId("decision-confirm");
    await c.waitFor({ timeout: 4000 }).catch(() => {});
    t.check(/Content Lead/.test(await c.innerText().catch(() => "")), "confirm names the Content Lead as DAM manager");
    await c.getByLabel(/Reason|Note/).first().fill(RETIRE_REASON).catch(() => {});
    await c.getByRole("button", { name: "Request retirement", exact: true }).click();
    t.check(await seen(page, /Retirement of AST-011 requested from/), "toast: requested from the DAM manager");
  });

  await t.step("b14 Hand-off: the Content Lead hears my retirement request", async (page) => {
    await t.signIn(DAMM);
    t.check(/Graphic Designer, Enterprise Marketing asks you to retire AST-011/.test(await bellText(page)), "DAM manager's bell: designer asks to retire AST-011, with reason");
    const d = await openAsset(t, page, "AST-011");
    if (d) {
      t.check(await has(d.getByRole("button", { name: "Retire asset" })), "the DAM manager can act on it");
      await page.keyboard.press("Escape");
    }
    await t.signIn(ME);
    const again = await openAsset(t, page, "AST-011");
    if (again) t.check(await has(again.getByTestId("dam-retirement-requested")), "I see 'Retirement requested', no second ask");
  });

  /* ---------------- c. A day in their life ---------------- */
  await t.step("c1 Morning: what came back to me and what is waiting", async (page) => {
    await t.goto("/dam");
    const w = await page.getByTestId("waiting-on-me").innerText().catch(() => "");
    t.check(w.length > 0 && !BAD.test(w), "Waiting on me reads cleanly");
    await openTab(page, /^Intake/);
    const txt = await t.text();
    t.check(/AST-019/.test(txt), "AST-019 (Silk Hair salon partner, Brazil) in my intake");
    t.check(!/AST-002|AST-016|AST-004/.test(txt), "no other brand's intake asset");
  });

  await t.step("c2 Brand rules before cropping: logo, clear space, colours with print values", async (page) => {
    await t.goto("/assets");
    if (!(await openTab(page, /Brand center/))) { t.check(false, "Brand center tab on the asset library"); return; }
    const txt = await t.text();
    t.check(/Script wordmark "Silk Hair"/.test(txt), "Silk Hair logo rule");
    t.check(/Silk Plum/.test(txt) && /Champagne/.test(txt), "Silk Hair palette names");
    t.check(/cap height of the "S"/.test(txt), "clear space rule shown (expected FAIL, see bug)");
    t.check(/30px|14mm/.test(txt), "minimum logo size shown (expected FAIL)");
    t.check(/PANTONE 7650 C|50 \/ 90 \/ 30 \/ 30/.test(txt), "Pantone/CMYK for print pack shots (expected FAIL)");
    await t.goto("/rulebook");
    t.check(!RESTRICTED.test(await t.text()), "/rulebook opens for the designer (expected FAIL, see bug)");
  });

  await t.step("c3 Rights watch: which Silk Hair assets expire within 90 days", async (page) => {
    await t.goto("/dam?tab=library");
    await choose(page, page.getByRole("combobox", { name: "Filter by expiry" }), /within 90 days/);
    await page.getByRole("button", { name: "List view" }).click().catch(() => {});
    const txt = await t.text();
    t.check(/AST-010|silk-hair-salon-routine/.test(txt), "AST-010 salon film listed (rights end 15 Dec 2026)");
    t.check(/talent release/.test(txt), "usage rights text shows the talent release");
    t.check(!/AST-011/.test(txt), "AST-011 (expires Jun 2027) not in the 90-day list");
  });

  await t.step("c4 Find a file: search, filter Brazil, save the filter", async (page) => {
    await t.goto("/dam?tab=library");
    await page.getByRole("textbox", { name: "Search the library" }).fill("packshot");
    await wait(page, 300);
    const hits = await t.text();
    t.check(/silk-hair-repair-duo-packshot/.test(hits), "search 'packshot' finds the Silk Hair duo pack shot");
    t.check(!OTHER_BRANDS.test(hits.replace(/meridian-statement-letterhead/g, "")), "search shows no other brand's pack shot");
    await page.getByRole("textbox", { name: "Search the library" }).fill("");
    await choose(page, page.getByRole("combobox", { name: "Filter by market" }), /Brazil/);
    const txt = await t.text();
    t.check(txt.includes(packId ?? "none"), "my Brazil pack shot listed under Brazil");
    await page.getByRole("button", { name: /Saved filters/ }).click();
    await page.getByRole("textbox", { name: "Filter set name" }).fill("Silk Hair Brazil").catch(() => {});
    await page.getByRole("button", { name: "Save", exact: true }).click().catch(() => {});
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Saved filters/ }).click();
    t.check(await seen(page, /Silk Hair Brazil/), "saved filter listed");
    await page.keyboard.press("Escape");
  });

  await t.step("c5 Channel picker: what social can use from Silk Hair today", async (page) => {
    await t.goto("/dam?tab=picker");
    await choose(page, page.getByRole("combobox", { name: "Channel" }), /social/i);
    const txt = await t.text();
    t.check(/AST-011|AST-010/.test(txt), "approved, in-date Silk Hair assets on offer to social");
    t.check(!BAD.test(txt), "no undefined/NaN");
  });

  await t.step("c6 Asset library: open the pack shot record and its rights", async (page) => {
    await t.goto("/assets/AST-011");
    const txt = await t.text();
    t.check(!RESTRICTED.test(txt), "asset detail opens");
    t.check(/silk-hair-repair-duo-packshot/.test(txt), "AST-011 record");
    t.check(/2027|Expir|rights/i.test(txt), "rights and expiry on the record");
  });

  await t.step("c7 Ask MarCom about the logo rule and my expiring assets", async (page) => {
    await page.getByRole("button", { name: "Ask MarCom copilot" }).first().click();
    const q = page.getByRole("textbox", { name: "Ask the MarCom copilot a question" });
    if (!t.check(await has(q), "copilot input")) return;
    await q.fill("What is the clear space and minimum size rule for the Silk Hair logo, and which Silk Hair assets have rights expiring before 31 December?");
    await page.getByRole("button", { name: "Send question" }).click();
    await wait(page, 2500);
    const conv = await page.getByLabel("Copilot conversation").innerText().catch(() => "");
    t.check(conv.length > 80, "copilot answers");
    t.check(/cap height|clear space/i.test(conv), "answer gives the clear space rule");
    t.check(/AST-010|salon/i.test(conv), "answer names the salon film expiring 15 Dec");
    t.check(!/€\s?\d{2,}|Budget/i.test(conv), "no money in a designer's answer");
    await page.getByRole("button", { name: "Close copilot" }).click().catch(() => {});
  });

  await t.step("c8 Read the Silk Hair briefs I may be asked to design for", async (page) => {
    await t.goto("/creative?tab=briefs");
    const txt = await t.text();
    t.check(/Silk Hair/.test(txt), "Silk Hair briefs listed");
    t.check(!/Sparkle Dish|Hearth Tea|Brightwash/.test(txt), "no other brand's brief");
    t.check(!BAD.test(txt), "no undefined/NaN on the briefs list");
  });

  /* ---------------- d. Permission probes ---------------- */
  await t.step("d1 Pages outside the designer role are refused", async () => {
    for (const r of ["/budget", "/campaigns", "/content", "/guardrails", "/execution", "/admin"]) {
      await t.goto(r);
      t.check(RESTRICTED.test(await t.text()), `${r} refused`);
    }
  });

  await t.step("d2 No decision on any asset review, mine or AST-019", async (page) => {
    await t.goto("/dam?tab=approval");
    t.check(!(await has(page.getByRole("button", { name: /^Decide AST-/ }))), "no Decide button at all (dam has no A for the designer)");
    t.check(await has(page.getByRole("button", { name: /^Open AST-/ })), "reviews listed for reading");
  });

  await t.step("d3 No asset decisions on the asset library either", async (page) => {
    await t.goto("/assets");
    t.check(!(await has(page.getByRole("button", { name: /Review for approval/ }))), "no 'Review for approval' (approver checklist)");
    t.check(!(await has(page.getByRole("button", { name: /^Approve$/ }))), "no Approve");
    t.check(!(await has(page.getByRole("button", { name: /^Archive/ }))), "no Archive (DAM manager or brand owner only)");
  });

  await t.step("d4 Templates and other brands' assets are not mine", async (page) => {
    await t.goto("/dam?tab=variants");
    t.check(!(await has(page.getByRole("button", { name: /New template/ }))), "no New template (creative operations)");
    t.check(!(await has(page.getByRole("button", { name: /^Edit TPL-/ }))), "no template editing");
    await t.goto("/dam?tab=library&asset=AST-002");
    t.check(!(await page.getByRole("dialog").isVisible().catch(() => false)), "a Sparkle Dish asset link opens nothing (SC-04)");
  });

  await t.step("d5 Briefs, concepts, decisions and tests are not the designer's", async (page) => {
    await t.goto("/creative?tab=briefs");
    t.check(!(await has(page.getByRole("button", { name: /New brief/ }))), "no New brief");
    await t.goto("/creative?tab=concepts&brief=BRF-005");
    t.check(!(await has(page.getByRole("button", { name: /Add concept/ }))), "no Add concept");
    t.check(!(await has(page.getByRole("button", { name: /^Request a visual/ }))), "I cannot request visuals of myself");
    await t.goto("/creative?tab=decisions");
    t.check(!(await has(page.getByRole("button", { name: /Record decision/ }))), "no Record decision");
    await t.goto("/creative?tab=tests");
    t.check(!(await has(page.getByRole("button", { name: /Set up a test/ }))), "no Set up a test");
  });

  await t.step("d6 MUST be able to: open my pages and use my tools", async (page) => {
    for (const r of ["/dam", "/assets", "/creative", "/approvals"]) {
      await t.goto(r);
      t.check(!RESTRICTED.test(await t.text()), `${r} opens`);
    }
    await t.goto("/dam?tab=intake");
    t.check(await has(page.getByRole("button", { name: /Upload a master/ })), "Upload a master offered");
    await t.goto("/dam?tab=variants");
    t.check(await has(page.getByRole("button", { name: "Generate variants" })), "Generate variants offered");
    await t.goto("/approvals");
    t.check(!BAD.test(await t.text()), "Approvals reads cleanly (view only)");
  });
});
