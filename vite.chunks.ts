/**
 * ENG-002. How the production build is cut into chunks (read by vite.config.ts).
 *
 * Before: one 2.27 MB-and-growing main chunk, because every pack's seed and the whole app
 * shell were imported statically. Now:
 * - each named pack (seed and company data set) is a dynamic import, so only the active
 *   one loads (`src/data/seed/packSource.ts`, awaited by `src/main.tsx`);
 * - pages stay `lazy(...)` in `src/App.tsx`;
 * - the shell, what `src/App.tsx` imports statically (the layout, notices, scope and help
 *   read the seed and enterprise data at start), is cut into parts below 500 kB here.
 */

import type { Rollup } from "vite";

export type ChunkMeta = Parameters<Rollup.GetManualChunk>[1];

export const VENDOR_CHUNKS: ReadonlyArray<readonly [RegExp, string]> = [
  [/node_modules\/(react|react-dom|react-router-dom|react-router|scheduler)\//, "vendor-react"],
  [/node_modules\/recharts\//, "vendor-charts"],
  [/node_modules\/@radix-ui\//, "vendor-radix"],
];

/**
 * Characters of transformed code per part of the shell. Parts minify to about 350 kB at
 * this size (most of the shell is seed data), well under the 500 kB chunk warning.
 */
export const SHELL_PART_BUDGET = 550_000;

/**
 * The chunk of every module that is not left to Rollup. Vendor chunks first, then three
 * groups, named so that nothing loads earlier than it did before:
 * - `boot`: what `src/main.tsx` needs before the app (the pack loader);
 * - `seed-shared`: modules both a pack and the shell import, which load with the pack;
 * - `shell-N`: the rest of the shell, cut along the import graph.
 * The cut takes modules leaves first (Tarjan's components come out in reverse topological
 * order) and never splits an import cycle, so a part imports only earlier parts: no chunk
 * cycle, and modules still run in the order they did in one chunk. Every group is closed
 * under static imports, so Rollup never pulls an unassigned module into the wrong one.
 */
export function planChunks(meta: ChunkMeta, budget = SHELL_PART_BUDGET): Map<string, string> {
  const plan = new Map<string, string>();
  const ids = [...meta.getModuleIds()];
  const depsOf = (id: string) => meta.getModuleInfo(id)?.importedIds ?? [];
  const closure = (roots: readonly string[]): Set<string> => {
    const seen = new Set(roots);
    for (const id of seen) for (const dep of depsOf(id)) seen.add(dep);
    return seen;
  };

  /* Each vendor chunk takes its packages and their own dependencies (first rule first), so
     no vendor module is left for Rollup to pull into an app chunk. */
  for (const [re, name] of VENDOR_CHUNKS) {
    for (const id of closure(ids.filter((id) => re.test(id)))) if (!plan.has(id)) plan.set(id, name);
  }

  const entry = ids.find((id) => /\/src\/main\.tsx$/.test(id));
  const shell = ids.find((id) => /\/src\/App\.tsx$/.test(id));
  if (!entry || !shell) return plan;
  const free = (id: string) => !plan.has(id) && !id.endsWith(".css");

  const boot = closure([entry]);
  const packRoots = [...boot]
    .flatMap((id) => meta.getModuleInfo(id)?.dynamicallyImportedIds ?? [])
    .filter((id) => id !== shell);
  const packs = closure(packRoots);
  const app = closure([shell]);

  for (const id of boot) if (id !== entry && free(id)) plan.set(id, "boot");
  for (const id of packs) if (app.has(id) && !boot.has(id) && free(id)) plan.set(id, "seed-shared");

  const inShell = (id: string) => id !== shell && app.has(id) && free(id);
  /* Tarjan's strongly connected components, emitted leaves first. */
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  const visit = (id: string) => {
    index.set(id, index.size);
    low.set(id, index.get(id)!);
    stack.push(id);
    onStack.add(id);
    for (const dep of depsOf(id)) {
      if (!inShell(dep)) continue;
      if (!index.has(dep)) {
        visit(dep);
        low.set(id, Math.min(low.get(id)!, low.get(dep)!));
      } else if (onStack.has(dep)) {
        low.set(id, Math.min(low.get(id)!, index.get(dep)!));
      }
    }
    if (low.get(id) === index.get(id)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== id);
      components.push(component);
    }
  };
  for (const id of app) if (inShell(id) && !index.has(id)) visit(id);

  let part = 1;
  let filled = 0;
  for (const component of components) {
    const size = component.reduce((sum, id) => sum + (meta.getModuleInfo(id)?.code?.length ?? 0), 0);
    if (filled > 0 && filled + size > budget) {
      part += 1;
      filled = 0;
    }
    filled += size;
    for (const id of component) plan.set(id, `shell-${part}`);
  }
  return plan;
}
