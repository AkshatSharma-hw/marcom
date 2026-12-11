// MarComm deep walk: for every person on the login page, opens every page they
// may see and USES it, not just loads it:
//   - checks the data on the page (Meridian CPG rules: EUR, names not raw ids,
//     no B2B wording, no broken values, sane dates)
//   - clicks every tab
//   - clicks every action button (New, Create, Add, Request, Edit, Upload ...),
//     flags buttons that do nothing, and for each form that opens:
//       1. submits it empty and checks the form refuses it
//       2. fills every field with sample values and submits it
//       3. reloads and checks the new record is still there
// Every button is pressed, list rows once per label. Decision buttons (approve,
// reject, delete ...) are pressed last on each page, and the demo data is put
// back to its seed after each one, so the next check starts clean. Menus that a
// button opens have each item pressed too. Coverage: every button seen gets a
// row (pressed, dead, error, form result or NOT-TRIED), so pressed / seen per
// person and page is the coverage figure.
//
// Usage: node qa/deep-walk.mjs [baseUrl]    (default http://127.0.0.1:4173/marcomm)
// Env:   ONLY="CMO|Copywriter"   only these people (regex on the login label)
//        PAGES="/campaigns|/content"   only these pages (regex)
//        FULL=1   explore every person's pages in full; by default a page whose
//                 text and buttons are identical to one already explored for
//                 another person gets the data checks only (saves hours)
//        MAX_BUTTONS=200   buttons tried per page (distinct labels)
// Output: qa/results/deep-<timestamp>.csv (one row per finding or check) and a
//         per-person summary on stdout.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const BASE = (process.argv[2] || "http://127.0.0.1:4173/marcomm").replace(/\/$/, "");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY, "i") : null;
const PAGES = process.env.PAGES ? new RegExp(process.env.PAGES, "i") : null;
const FULL = process.env.FULL === "1";
const MAX_BUTTONS = Number(process.env.MAX_BUTTONS || 200);
const STAMP = `QA walk ${Date.now().toString(36)}`;

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const ROUTES = [...new Set([...app.matchAll(/path="(\/[a-z0-9/_-]*)"/g)].map((m) => m[1]))]
  .filter((r) => r !== "/login" && (!PAGES || PAGES.test(r)));

// Decision buttons change the demo story, so they go last and the data is reset after each.
const DECISION = /\b(delete|remove|reset|restore|simulate|clear|archive|revoke|reject|approve|decline|withdraw|cancel|pause|stop|declare|lift|publish|release|go live|launch|override|sign off|grant)\b/i;
// Buttons that end the session are pressed once, at the very end of each person's walk.
const SESSION = /\b(sign out|log ?out|switch (user|role|company|person))\b/i;

// Data checks for the Meridian (CPG) pack. Each returns a short detail or "".
const CHECKS = [
  ["BROKEN-VALUE", (t) => (t.match(/.{0,30}\b(undefined|NaN|null|Invalid Date|\[object Object\])\b.{0,30}/) || [""])[0]],
  ["CURRENCY", (t) => (t.match(/.{0,30}(US\$|\$\s?\d|\bUSD\b).{0,30}/) || [""])[0]], // EUR is the reporting currency
  ["B2B-WORDING", (t) => (t.match(/.{0,30}\b(pipeline created|win rate|MQLs?|SQLs?|ARR|MRR|SaaS|opportunit(y|ies) won|deal size|demo requests?)\b.{0,30}/i) || [""])[0]],
  ["RAW-ID", (t) => { const m = t.match(/\b(STK|CMP|APR|REQ|AST|CRQ|CLM|KPI|STR|GOL|BRF|PLR|EXP|CRI|COM|GOV|GRD|NTF|PLAN|AGY|SKU|PRD|RT)-[A-Z0-9-]{2,}\b/g); return m && m.length >= 5 ? `${m.length} ids, e.g. ${[...new Set(m)].slice(0, 4).join(" ")}` : ""; }],
  ["PLACEHOLDER", (t) => (t.match(/.{0,30}\b(lorem|ipsum|TODO|TBD|placeholder|foo|bar baz|test test)\b.{0,30}/i) || [""])[0]],
  ["DATE", (t) => { const ys = [...t.matchAll(/\b(19\d\d|20\d\d)\b/g)].map((m) => +m[1]).filter((y) => y < 2015 || y > 2030); return ys.length ? `years ${[...new Set(ys)].join(", ")}` : ""; }],
  ["OTHER-COMPANY", (t) => (t.match(/.{0,30}\b(Harbourline|Halvern|Acme|Contoso)\b.{0,30}/) || [""])[0]], // other packs leaking into Meridian
];

const csvCell = (s) => `"${String(s ?? "").replace(/"/g, '""').replace(/\s+/g, " ").slice(0, 400)}"`;
const rows = [["person", "page", "step", "result", "detail"]];
const seen = new Set(); // page fingerprints already explored
const dashboards = new Map(); // person -> { kpis, shape }
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

const browser = await chromium.launch();

async function loginLabels() {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  const labels = await page.$$eval('[aria-label^="Sign in as "]', (els) => els.map((e) => e.getAttribute("aria-label")));
  await ctx.close();
  return [...new Set(labels)];
}

const mainText = (page) => page.locator("main").innerText({ timeout: 5000 }).catch(() => "");
const openDialogs = (page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').count();
const toastText = (page) => page.locator("[data-sonner-toast], [role=status]").allInnerTexts().then((a) => a.join(" | ")).catch(() => "");

// Put the demo data back to its seed; the signed-in person stays.
async function resetData(page) {
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("marcomm-store")) localStorage.removeItem(k); }).catch(() => {});
}

async function closeOverlays(page) {
  for (let i = 0; i < 3 && (await openDialogs(page)); i++) {
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(200);
  }
}

// Fill every empty field in the open dialog with a plausible value.
async function fillDialog(page, dlg) {
  let filled = 0;
  const inputs = dlg.locator("input:visible:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]), textarea:visible:not([disabled])");
  for (let i = 0; i < (await inputs.count()); i++) {
    const el = inputs.nth(i);
    if ((await el.inputValue().catch(() => "x")) !== "") continue;
    const type = (await el.getAttribute("type")) || "text";
    const value = type === "number" ? "1000" : type === "date" ? "2026-11-15" : type === "email" ? "qa@example.com" : type === "url" ? "https://example.com" : STAMP;
    if (await el.fill(value).then(() => true, () => false)) filled++;
  }
  const combos = dlg.locator('[role="combobox"]:visible');
  for (let i = 0; i < (await combos.count()); i++) {
    const c = combos.nth(i);
    if (!(await c.click().then(() => true, () => false))) continue;
    const opt = page.locator('[role="option"]:visible').first();
    if (await opt.count()) { await opt.click().catch(() => {}); filled++; } else await page.keyboard.press("Escape");
  }
  const selects = dlg.locator("select:visible");
  for (let i = 0; i < (await selects.count()); i++) {
    const s = selects.nth(i);
    const vals = await s.locator("option").evaluateAll((o) => o.map((x) => x.value).filter(Boolean));
    if (vals.length) { await s.selectOption(vals[0]).catch(() => {}); filled++; }
  }
  return filled;
}

function submitButton(dlg) {
  return dlg.getByRole("button", { name: /^(save|create|add|submit|send|request|confirm|continue|next|done|propose|log|raise|upload|book|promote|apply)\b/i }).last();
}

async function tryForm(page, record, label) {
  const dlg = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last();
  const title = (await dlg.locator("h2, [role=heading]").first().innerText().catch(() => "")).trim() || label;
  const submit = submitButton(dlg);
  if (!(await submit.count())) { record(`form "${title}"`, "NO-SUBMIT", "dialog opened with no save/submit button"); return; }

  // 1. Empty submit must be refused (disabled, error shown, or dialog stays open).
  const disabledEmpty = await submit.isDisabled().catch(() => false);
  if (!disabledEmpty) {
    await submit.click().catch(() => {});
    await page.waitForTimeout(400);
    const stillOpen = await dlg.isVisible().catch(() => false);
    if (!stillOpen) {
      record(`form "${title}" empty`, "ACCEPTS-EMPTY", "form closed after submitting with nothing filled");
      return;
    }
  }
  // 2. Fill and submit.
  const filled = await fillDialog(page, dlg);
  const before = await toastText(page);
  if (await submit.isDisabled().catch(() => false)) { record(`form "${title}"`, "CANT-SUBMIT", `still disabled after filling ${filled} fields`); await closeOverlays(page); return; }
  await submit.click().catch(() => {});
  await page.waitForTimeout(700);
  // Multi-step forms: press "next/continue" up to 4 more times.
  for (let i = 0; i < 4 && (await dlg.isVisible().catch(() => false)); i++) {
    await fillDialog(page, dlg);
    const s = submitButton(dlg);
    if (!(await s.count()) || (await s.isDisabled().catch(() => true))) break;
    await s.click().catch(() => {});
    await page.waitForTimeout(600);
  }
  const closed = !(await dlg.isVisible().catch(() => false));
  const toast = (await toastText(page)).replace(before, "").trim();
  if (!closed) { record(`form "${title}" filled`, "STUCK", `form still open after filling ${filled} fields and submitting; ${(await dlg.innerText().catch(() => "")).slice(0, 160)}`); await closeOverlays(page); return; }
  record(`form "${title}" filled`, "submitted", toast.slice(0, 160));
  // 3. The record should survive a reload when its text was typed in.
  if (filled) {
    await page.reload({ waitUntil: "networkidle" });
    const kept = (await page.locator("body").innerText()).includes(STAMP);
    if (!kept) record(`form "${title}" reload`, "NOT-SAVED?", "typed name not on the page after reload (may live on another page)");
  }
}

async function walkPage(page, who, route, errors) {
  const record = (step, result, detail = "") => rows.push([who, route, step, result, detail]);
  const text = await mainText(page);
  if (/This area is restricted|Request access to/i.test(text)) { record("open", "restricted"); return "restricted"; }
  if (text.trim().length < 40) { record("open", "EMPTY", text.trim()); return "bad"; }
  if (/Something went wrong|Unexpected Application Error|Cannot read prop/i.test(text)) { record("open", "CRASH", text.slice(0, 200)); return "bad"; }

  for (const [name, fn] of CHECKS) { const d = fn(text); if (d) record("data", name, d); }
  if (route === "/dashboard") {
    // KPI tiles: the label next to each big number. Kept to compare dashboards across people.
    const kpis = await page.locator("main .text-3xl").evaluateAll((els) => els.map((e) => (e.closest("[class*=card], section, div")?.innerText || "").replace(/\s+/g, " ").replace(/[\d.,%€$£+-]+/g, "#").trim().slice(0, 80)));
    dashboards.set(who, { kpis, shape: hash(text.replace(/\d+/g, "#")) });
    record("dashboard", "kpis", `${kpis.length} tiles: ${kpis.slice(0, 10).join(" | ")}`);
  }

  const buttons = await page.locator("main button:visible").evaluateAll((bs) => bs.map((b) => ({ name: (b.getAttribute("aria-label") || b.innerText || "").trim().replace(/\s+/g, " "), disabled: b.disabled })));
  const tabs = await page.locator('main [role="tab"]:visible').allInnerTexts();
  const fp = hash(route + "|" + text.replace(/\d+/g, "#").slice(0, 4000) + "|" + buttons.map((b) => b.name).join(","));
  if (!FULL && seen.has(fp)) { record("explore", "same-as-earlier", fp); return "ok"; }
  seen.add(fp);

  // Tabs
  for (const tab of [...new Set(tabs.map((t) => t.trim()).filter(Boolean))]) {
    errors.length = 0;
    await page.locator('main [role="tab"]:visible', { hasText: tab }).first().click().catch(() => {});
    await page.waitForTimeout(350);
    const t = await mainText(page);
    if (/Something went wrong|Cannot read prop/i.test(t)) record(`tab "${tab}"`, "CRASH", t.slice(0, 160));
    else if (errors.length) record(`tab "${tab}"`, "ERRORS", errors.join(" | ").slice(0, 300));
    for (const [name, fn] of CHECKS) { const d = fn(t); if (d) record(`tab "${tab}" data`, name, d); }
  }

  // Action buttons
  const enabled = [...new Set(buttons.filter((b) => b.name && !b.disabled && !SESSION.test(b.name)).map((b) => b.name))];
  const ordered = [...enabled.filter((n) => !DECISION.test(n)), ...enabled.filter((n) => DECISION.test(n))];
  const names = ordered.slice(0, MAX_BUTTONS);
  for (const n of ordered.slice(MAX_BUTTONS)) record(`button "${n}"`, "NOT-TRIED", "over MAX_BUTTONS");
  const disabled = buttons.filter((b) => b.disabled && b.name).map((b) => b.name);
  if (disabled.length) record("buttons", "disabled", [...new Set(disabled)].slice(0, 12).join("; "));
  record("buttons", "seen", `${enabled.length} distinct, ${buttons.length} on page, ${tabs.length} tabs`);
  for (const label of names) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }).catch(() => {});
    errors.length = 0;
    const btn = page.locator("main button:visible").filter({ hasText: label }).first();
    const target = (await btn.count()) ? btn : page.locator(`main button[aria-label="${label.replace(/"/g, '\\"')}"]:visible`).first();
    if (!(await target.count())) continue;
    const beforeText = await mainText(page);
    const beforeUrl = page.url();
    const beforeToast = await toastText(page);
    const ok = await target.click({ timeout: 3000 }).then(() => true, () => false);
    if (!ok) { record(`button "${label}"`, "NOT-CLICKABLE"); continue; }
    await page.waitForTimeout(600);
    const dialogs = await openDialogs(page);
    const changed = page.url() !== beforeUrl || (await mainText(page)) !== beforeText || (await toastText(page)) !== beforeToast || dialogs > 0;
    const menu = await page.locator('[role="menu"]:visible, [role="listbox"]:visible').count();
    if (errors.length) record(`button "${label}"`, "ERRORS", errors.join(" | ").slice(0, 300));
    if (!changed && !menu) { record(`button "${label}"`, "DEAD-BUTTON", "nothing changed after clicking"); continue; }
    if (dialogs) await tryForm(page, record, label);
    else if (menu) {
      const items = (await page.locator('[role="menuitem"]:visible, [role="option"]:visible').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      record(`button "${label}"`, "ok", `opened a menu: ${items.slice(0, 8).join("; ")}`);
      for (const item of [...new Set(items)].slice(0, 15)) {
        if (SESSION.test(item)) continue;
        await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }).catch(() => {});
        errors.length = 0;
        if (!(await target.click({ timeout: 3000 }).then(() => true, () => false))) break;
        await page.waitForTimeout(300);
        await page.locator('[role="menuitem"]:visible, [role="option"]:visible').filter({ hasText: item }).first().click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(500);
        if (errors.length) record(`menu "${label} > ${item}"`, "ERRORS", errors.join(" | ").slice(0, 300));
        if (await openDialogs(page)) await tryForm(page, record, `${label} > ${item}`);
        else record(`menu "${label} > ${item}"`, "ok");
        await closeOverlays(page);
        if (DECISION.test(item)) await resetData(page);
      }
    } else record(`button "${label}"`, "ok", page.url() !== beforeUrl ? `went to ${page.url().replace(BASE, "")}` : "page changed");
    await closeOverlays(page);
    if (DECISION.test(label)) await resetData(page);
  }
  return "ok";
}

const people = (await loginLabels()).filter((l) => !ONLY || ONLY.test(l));
console.log(`${people.length} people x ${ROUTES.length} pages at ${BASE}${FULL ? " (full)" : ""}`);

for (const label of people) {
  const who = label.replace(/^Sign in as /, "");
  const t0 = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.locator(`[aria-label="${label.replace(/"/g, '\\"')}"]`).first().click();
    await page.waitForLoadState("networkidle");
  } catch (e) {
    rows.push([who, "/login", "sign in", "SIGN-IN FAILED", e.message]);
    await ctx.close();
    continue;
  }
  for (const route of ROUTES) {
    errors.length = 0;
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(300);
      if (errors.length) rows.push([who, route, "open", "ERRORS", errors.join(" | ").slice(0, 300)]);
      await walkPage(page, who, route, errors);
    } catch (e) {
      rows.push([who, route, "open", "TIMEOUT", e.message.split("\n")[0]]);
    }
  }
  // Session buttons (sign out, switch person) once per person, at the end.
  for (const route of ["/dashboard"]) {
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }).catch(() => {});
    const sess = page.locator("button:visible, [role=menuitem]:visible").filter({ hasText: SESSION });
    if (await sess.count()) {
      const name = (await sess.first().innerText()).trim();
      await sess.first().click().catch(() => {});
      await page.waitForTimeout(600);
      rows.push([who, route, `button "${name}"`, /login/.test(page.url()) ? "ok" : "CHECK", `ended at ${page.url().replace(BASE, "")}`]);
    }
  }
  await ctx.close();
  const mine = rows.filter((r) => r[0] === who);
  const flagged = mine.filter((r) => /^[A-Z]/.test(r[3]) && r[3] !== "ERRORS" ? true : r[3] === "ERRORS");
  console.log(`${who}: ${mine.filter((r) => r[3] === "submitted").length} forms sent, ${flagged.length} flags, ${Math.round((Date.now() - t0) / 1000)}s`);
}
await browser.close();

// Each person's dashboard should be their own: flag people whose dashboard
// text or KPI set is identical to someone else's with a different role.
const byShape = new Map(), byKpis = new Map();
for (const [who, d] of dashboards) {
  byShape.set(d.shape, [...(byShape.get(d.shape) || []), who]);
  const k = d.kpis.join("|");
  if (k) byKpis.set(k, [...(byKpis.get(k) || []), who]);
}
for (const group of byShape.values()) if (group.length > 1) rows.push([group.join(" ; "), "/dashboard", "dashboard", "SAME-DASHBOARD", `${group.length} people see an identical dashboard`]);
for (const [k, group] of byKpis) if (group.length > 1) rows.push([group.join(" ; "), "/dashboard", "dashboard", "SAME-KPIS", `${group.length} people share the same KPI tiles: ${k.slice(0, 200)}`]);
for (const [who, d] of dashboards) if (!d.kpis.length) rows.push([who, "/dashboard", "dashboard", "NO-KPIS", "no KPI tiles found on the dashboard"]);

mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
const out = new URL(`./results/deep-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`, import.meta.url);
writeFileSync(out, rows.map((r) => r.map(csvCell).join(",")).join("\n"));
const counts = {};
for (const r of rows.slice(1)) counts[r[3]] = (counts[r[3]] || 0) + 1;
console.log("Totals:", JSON.stringify(counts));
console.log("CSV:", out.pathname);
