import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

import { planChunks, type ChunkMeta } from "./vite.chunks";

// https://vitejs.dev/config/
export default defineConfig(() => {
  /* ENG-002: worked out once per build, from the whole module graph (vite.chunks.ts). */
  let chunkPlan: Map<string, string> | undefined;
  return {
    base: "/marcomm/",
    server: {
      /* ENG-006: "::" where IPv6 is available; the e2e suite sets VITE_HOST=127.0.0.1. */
      host: process.env.VITE_HOST ?? "::",
      port: Number(process.env.PORT) || 8091,
      hmr: {
        overlay: false,
      },
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string, meta: ChunkMeta) {
            chunkPlan ??= planChunks(meta);
            return chunkPlan.get(id);
          },
        },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },
  };
});
