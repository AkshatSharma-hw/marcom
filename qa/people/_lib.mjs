// Shared helpers for per-person journey scripts (qa/people/<id>-<slug>.mjs).
// Each script: import { person } from "./_lib.mjs"; await person("STK-001", "Chief Marketing Officer, Meridian", async (t) => { ... });
// t.step(name, async (page) => {...}) runs one step: screenshot after it, pass/fail row, page errors captured.
// t.check(cond, what) records an expectation inside a step; a false check fails the step but the walk goes on.
// Results: qa/runs/people/<id>/steps.csv, shots/NN-<step>.png, done.json
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

export const BASE = (process.env.BASE || "http://127.0.0.1:4173/marcomm").replace(/\/$/, "");
const csv = (r) => r.map((s) => `"${String(s ?? "").replace(/"/g, '""').replace(/\s+/g, " ").slice(0, 500)}"`).join(",");

export async function signIn(page, name) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.locator(`[aria-label^="Sign in as ${name.replace(/"/g, '\\"')}"]`).first().click();
  await page.waitForLoadState("networkidle");
}

export async function person(id, loginName, body) {
  const dir = new URL(`../runs/people/${id}/`, import.meta.url);
  mkdirSync(new URL("shots/", dir), { recursive: true });
  const rows = [["n", "step", "result", "checks_failed", "errors", "url", "ms", "shot"]];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  let errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  let n = 0;
  const t = {
    page,
    signIn: (name = loginName) => signIn(page, name),
    async goto(route) { await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" }); await page.waitForTimeout(300); },
    text: () => page.locator("main").innerText({ timeout: 5000 }).catch(() => ""),
    async step(name, fn) {
      n++; errors = []; const failed = []; const t0 = Date.now(); let result = "pass";
      t.check = (cond, what) => { if (!cond) failed.push(what); return !!cond; };
      try { await fn(page); } catch (e) { result = "ERROR"; failed.push(e.message.split("\n")[0]); }
      if (result === "pass" && failed.length) result = "FAIL";
      const shot = `shots/${String(n).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}.png`;
      await page.screenshot({ path: new URL(shot, dir), fullPage: true }).catch(() => {});
      rows.push([n, name, result, failed.join(" | "), errors.join(" | ").slice(0, 400), page.url().replace(BASE, ""), Date.now() - t0, shot]);
      console.log(`${id} ${String(n).padStart(2)} ${result.padEnd(5)} ${name}${failed.length ? " :: " + failed.join(" | ") : ""}`);
    },
  };
  const t0 = Date.now();
  try { await t.signIn(); await body(t); } catch (e) { rows.push([n + 1, "script", "SCRIPT-ERROR", e.message.split("\n")[0], "", page.url(), 0, ""]); }
  await browser.close();
  writeFileSync(new URL("steps.csv", dir), rows.map(csv).join("\n"));
  const counts = {}; for (const r of rows.slice(1)) counts[r[2]] = (counts[r[2]] || 0) + 1;
  writeFileSync(new URL("done.json", dir), JSON.stringify({ id, loginName, finished: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), counts }, null, 1));
  console.log(`${id} done`, JSON.stringify(counts));
}
