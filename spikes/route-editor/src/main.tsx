import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setWorkerUrl } from "maplibre-gl";
// MapLibre 6 is ESM only and finds its worker beside its own file, which Vite's dependency
// optimizer moves. So the worker's address is given.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { App } from "./app.tsx";

setWorkerUrl(workerUrl);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
