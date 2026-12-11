import { createRoot } from "react-dom/client";
import { activeDemoPackId } from "@/lib/demoPack";
import { loadPack } from "@/data/seed/packSource";
import "./index.css";

/* ENG-002: the active pack's seed is its own chunk. It is in memory before the app
   (which reads the seed synchronously) is imported, so only that one pack is fetched. */
void loadPack(activeDemoPackId())
  .then(() => import("./App.tsx"))
  .then(({ default: App }) => {
    createRoot(document.getElementById("root")!).render(<App />);
  });
