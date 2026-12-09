import type { RouteObject } from "react-router";
import { AppLayout } from "./app";
import { RouteCrash } from "./components/crash";
import { RootLayout } from "./components/root-layout";
import { Spinner } from "./components/spinner";
import { ContactScreen } from "./screens/more/contact-screen";
import { JoinAnotherScreen } from "./screens/more/join-another-screen";
import { MoreScreen } from "./screens/more-screen";
import { MapSpinner } from "./screens/map/map-spinner";
import { NotFoundScreen } from "./screens/not-found-screen";
import { MemberScreen } from "./screens/more/member-screen";
import { MembersScreen } from "./screens/more/members-screen";
import { MembershipRequestScreen } from "./screens/more/membership-request-screen";
import { MembershipRequestsScreen } from "./screens/more/membership-requests-screen";
import { PasskeysScreen } from "./screens/more/passkeys-screen";
import { ProfileScreen } from "./screens/more/profile-screen";
import { ReportProblemScreen } from "./screens/more/report-problem-screen";
import { SafetyTestScreen } from "./screens/more/safety-test-screen";
import { SystemScreen } from "./screens/more/system-screen";
import { CheckScreen } from "./screens/check/check-screen";
import { StandaloneCheckLayout } from "./screens/check/standalone-check-layout";
import { ResultsScreen } from "./screens/results-screen";
import { TonightScreen } from "./screens/tonight-screen";

/**
 * The app is served under /app/ and the installed PWA's scope is /app/: do not change this.
 * The trailing slash matters: with "/app", the link to "/" becomes "/app", which is outside the scope.
 */
export const appBasename = "/app/";

/** Throws while rendering: the crash for the end-to-end tests of the crash screen. */
function DevCrash(): never {
  throw new Error("A crash on purpose, for the end-to-end test of the crash screen");
}

/** Under the dev server only, the path that crashes outside the router (see `main.tsx`). */
const devCrashOutsideRouterPath = `${appBasename}dev/crash-outside-router`;

/**
 * Whether this address should crash outside the router, around the login gate: the crash before
 * login of the end-to-end tests. Never in a build.
 */
export function isDevCrashOutsideRouter(pathname: string, dev: boolean = import.meta.env.DEV) {
  return dev && pathname === devCrashOutsideRouterPath;
}

/**
 * The route table. A crash in a screen shows the crash screen in place of the whole app. With
 * `dev` (the dev server), `/app/dev/crash` crashes while rendering, for the end-to-end tests.
 */
export function buildRoutes({ dev }: { dev: boolean }): RouteObject[] {
  return [
    {
      element: <RootLayout />,
      errorElement: <RouteCrash />,
      children: [
        {
          element: <AppLayout />,
          children: [...(dev ? [{ path: "dev/crash", element: <DevCrash /> }] : []), ...screens],
        },
        // Full screen, outside the tabs: a check of one drain without a round.
        {
          element: <StandaloneCheckLayout />,
          children: [
            { path: "check/:drainId", element: <CheckScreen /> },
            { path: "checks/:checkId/edit", element: <CheckScreen /> },
          ],
        },
        // Full screen over everything, the tabs included: the round, its summary and its checks.
        // Lazy, so MapLibre loads only when a round opens.
        {
          path: "round/:roundId",
          hydrateFallbackElement: <Spinner label="Laden" className="p-8" />,
          lazy: () =>
            import("./screens/round/round-layout").then((m) => ({ Component: m.RoundLayout })),
          children: [
            {
              index: true,
              lazy: () =>
                import("./screens/round/round-screen").then((m) => ({ Component: m.RoundScreen })),
            },
            {
              path: "summary",
              lazy: () =>
                import("./screens/round/round-summary-screen").then((m) => ({
                  Component: m.RoundSummaryScreen,
                })),
            },
            { path: "check/:drainId", element: <CheckScreen /> },
            { path: "checks/:checkId/edit", element: <CheckScreen /> },
          ],
        },
      ],
    },
  ];
}

const screens: RouteObject[] = [
  { index: true, element: <TonightScreen /> },
  // Lazy, so MapLibre loads only when someone opens the map. A cold start on this tab shows the
  // layout with the spinner until the code arrives; without a fallback the router draws nothing.
  {
    path: "map",
    hydrateFallbackElement: <MapSpinner />,
    lazy: () => import("./screens/map/map-screen").then((m) => ({ Component: m.MapScreen })),
  },
  { path: "results", element: <ResultsScreen /> },
  {
    // English paths, also for the screens a user sees in the address bar.
    path: "more",
    children: [
      { index: true, element: <MoreScreen /> },
      { path: "profile", element: <ProfileScreen /> },
      { path: "profile/passkeys", element: <PasskeysScreen /> },
      { path: "profile/join", element: <JoinAnotherScreen /> },
      { path: "safety-test", element: <SafetyTestScreen /> },
      // The link in the coordinator's mail points to one request.
      { path: "membership-requests", element: <MembershipRequestsScreen /> },
      { path: "membership-requests/:requestId", element: <MembershipRequestScreen /> },
      { path: "members", element: <MembersScreen /> },
      { path: "members/:membershipId", element: <MemberScreen /> },
      { path: "contact", element: <ContactScreen /> },
      { path: "system", element: <SystemScreen /> },
      { path: "report-problem", element: <ReportProblemScreen /> },
    ],
  },
  // Inside the layout, so the tabs stay; the error element is for real crashes only.
  { path: "*", element: <NotFoundScreen /> },
];

export const routes = buildRoutes({ dev: import.meta.env.DEV });
