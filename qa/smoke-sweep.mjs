// MarComm smoke sweep: signs in as every person on the login page and opens
// every top-level page, one browser, fresh storage per person.
// Usage: node qa/smoke-sweep.mjs [baseUrl]   (default http://127.0.0.1:4173/marcomm)
// Output: qa/results/smoke-<timestamp>.csv and a short summary on stdout.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";

const BASE = (process.argv[2] || "http://127.0.0.1:4173/marcomm").replace(/\/$/, "");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY, "i") : null; // e.g. ONLY="CMO|Copywriter"

// Top-level pages from src/App.tsx, read at run time so the list follows the code.
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const ROUTES = [...new Set([...app.matchAll(/path="(\/[a-z0-9/_-]*)"/g)].map((m) => m[1]))]
  .filter((r) => r !== "/login");

const csvCell = (s) => `"${String(s ?? "").replace(/"/g, '""').replace(/\s+/g, " ").slice(0, 300)}"`;
const rows = [["person", "page", "result", "detail", "ms"]];

const browser = await chromium.launch();
async function people() {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  const labels = await page.$$eval('[aria-label^="Sign in as "]', (els) => els.map((e) => e.getAttribute("aria-label")));
  await ctx.close();
  return [...new Set(labels)];
}

const list = (await people()).filter((l) => !ONLY || ONLY.test(l));
console.log(`${list.length} people x ${ROUTES.length} pages at ${BASE}`);

for (const label of list) {
  const who = label.replace(/^Sign in as /, "");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  let errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.locator(`[aria-label="${label.replace(/"/g, '\\"')}"]`).first().click();
    await page.waitForLoadState("networkidle");
  } catch (e) {
    rows.push([who, "/login", "SIGN-IN FAILED", e.message, 0]);
    await ctx.close();
    continue;
  }
  for (const route of ROUTES) {
    errors = [];
    const t0 = Date.now();
    let result = "ok", detail = "";
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(300);
      const text = (await page.locator("main").innerText({ timeout: 5000 }).catch(() => "")) || "";
      if (/This area is restricted|Request access to/i.test(text)) result = "restricted";
      else if (text.trim().length < 40) { result = "EMPTY"; detail = text.trim(); }
      if (/Something went wrong|Unexpected Application Error|is not defined|Cannot read prop/i.test(text)) { result = "CRASH"; detail = text.slice(0, 200); }
      if (/undefined|NaN|\[object Object\]/.test(text) && result === "ok") { result = "CHECK"; detail = (text.match(/.{0,40}(undefined|NaN|\[object Object\]).{0,40}/) || [""])[0]; }
    } catch (e) {
      result = "TIMEOUT"; detail = e.message.split("\n")[0];
    }
    if (errors.length && result !== "CRASH") { result = result === "ok" || result === "restricted" ? `${result}+ERRORS` : result; detail = [detail, ...errors].filter(Boolean).join(" | "); }
    rows.push([who, route, result, detail, Date.now() - t0]);
  }
  await ctx.close();
  const mine = rows.filter((r) => r[0] === who);
  const bad = mine.filter((r) => !/^(ok|restricted)$/.test(r[2])).length;
  console.log(`${who}: ${mine.filter((r) => r[2] === "ok").length} open, ${mine.filter((r) => r[2] === "restricted").length} restricted, ${bad} to look at`);
}
await browser.close();

mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
const out = new URL(`./results/smoke-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`, import.meta.url);
writeFileSync(out, rows.map((r) => r.map(csvCell).join(",")).join("\n"));
const counts = {};
for (const r of rows.slice(1)) counts[r[2]] = (counts[r[2]] || 0) + 1;
console.log("Totals:", JSON.stringify(counts));
console.log("CSV:", out.pathname);
