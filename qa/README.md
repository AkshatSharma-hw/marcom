# QA tools

`smoke-sweep.mjs` signs in as every person on the login page and opens every top-level page, logging crashes, empty pages, console errors and blocked pages.

1. `npm ci --ignore-scripts`
2. `npx playwright install chromium`
3. `VITE_IS_MENU_VISIBLE=true VITE_DEMO_PACK=cpg npx vite build`
4. `npx vite preview --host 127.0.0.1 --port 4173` (leave running)
5. In a second terminal: `node qa/smoke-sweep.mjs` (or `ONLY="CMO" node qa/smoke-sweep.mjs` for one person)

Results go to `qa/results/` (git-ignored).
