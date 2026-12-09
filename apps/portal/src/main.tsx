import { createQueryClient } from "@padvinder/api-client";
import { reloadOnPreloadError, startBrowserMonitoring, takeLoginEmail } from "@padvinder/ui";
import * as Sentry from "@sentry/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  createRoutesFromChildren,
  matchRoutes,
  RouterProvider,
  useLocation,
  useNavigationType,
} from "react-router";
import { AuthGate } from "./auth/auth-gate";
import { RootCrashBoundary } from "./layout/crash";
import { StagingRibbon } from "./layout/staging-ribbon";
import { isDevCrashOutsideRouter, isDevMapPage, routes } from "./router";
import { appUrlForThisBrowser } from "./send-to-app";
import "./index.css";

/** Dev server only: the map page. In a build the condition is false and the page is not bundled. */
const DevMapPage = import.meta.env.DEV ? lazy(() => import("./dev/dev-map-page")) : null;

// A link meant for the other app goes there before anything renders, so before any login.
const forwardTo = appUrlForThisBrowser();
if (forwardTo) {
  window.location.replace(forwardTo);
} else {
  // Before monitoring and the router start, so neither sees the address in the fragment.
  const loginEmail = takeLoginEmail();
  // Off under the Vite dev server; in a build it sends through /api/sentry-tunnel only. The portal
  // has no version of its own: it is identified by its commit.
  const monitoring = startBrowserMonitoring({
    app: "portal",
    appVersion: __GIT_COMMIT__,
    release: __GIT_COMMIT__,
    router: { useLocation, useNavigationType, createRoutesFromChildren, matchRoutes },
  });
  reloadOnPreloadError();
  const queryClient = createQueryClient();
  const createRouter = monitoring
    ? Sentry.wrapCreateBrowserRouter(createBrowserRouter)
    : createBrowserRouter;
  const router = createRouter(routes);

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <StagingRibbon />
        {/* A crash in a page is the router's; this one catches the rest, such as the login. */}
        <RootCrashBoundary>
          {isDevCrashOutsideRouter(window.location.pathname) ? (
            <DevCrashOutsideRouter />
          ) : DevMapPage && isDevMapPage(window.location.pathname) ? (
            <Suspense fallback={null}>
              <DevMapPage />
            </Suspense>
          ) : (
            <AuthGate
              loginEmail={loginEmail}
              onLoggedOut={() => void router.navigate("/", { replace: true })}
            >
              <RouterProvider router={router} />
            </AuthGate>
          )}
        </RootCrashBoundary>
      </QueryClientProvider>
    </StrictMode>,
  );
}

/** Dev server only: a crash outside the router, as on the login screen, for the end-to-end test. */
function DevCrashOutsideRouter(): never {
  throw new Error("A crash on purpose, outside the router, for the end-to-end test");
}
