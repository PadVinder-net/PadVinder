import { Navigate, type RouteObject } from "react-router";
import { RouteCrash } from "./layout/crash";
import { PortalLayout } from "./layout/portal-layout";
import { RequireAdminRole } from "./layout/require-admin-role";
import { RequireManagesSomething } from "./layout/require-manages-something";
import { RequirePlatformAdmin } from "./layout/require-platform-admin";
import { AuditLogPage } from "./pages/audit-log-page";
import { DeleteAccountPage } from "./pages/delete-account-page";
import { DrainImportOverviewPage } from "./pages/drain-import-overview-page";
import { DrainImportPage } from "./pages/drain-import-page";
import { DrainPage } from "./pages/drain-page";
import { DrainsPage } from "./pages/drains-page";
import { HomePage } from "./pages/home-page";
import { MembershipRequestsPage } from "./pages/membership-requests-page";
import { NotFoundPage } from "./pages/not-found-page";
import { OrganizationPage } from "./pages/organization-page";
import { OrganizationsPage } from "./pages/organizations-page";
import { PasskeysPage } from "./pages/passkeys-page";
import { PlatformAdminsPage } from "./pages/platform-admins-page";
import { ProfilePage } from "./pages/profile-page";
import { TransectPage } from "./pages/transect-page";
import { TransectsPage } from "./pages/transects-page";
import { SpeciesPage } from "./pages/species-page";
import { SystemPage } from "./pages/system-page";
import { WorkingGroupPage } from "./pages/working-group-page";
import { WorkingGroupsPage } from "./pages/working-groups-page";

/** Throws while rendering: the crash for the end-to-end tests of the crash screen. */
function DevCrash(): never {
  throw new Error("A crash on purpose, for the end-to-end test of the crash screen");
}

/** Under the dev server only, the path that crashes outside the router (see `main.tsx`). */
const devCrashOutsideRouterPath = "/dev/crash-outside-router";

/**
 * Whether this address should crash outside the router, around the login gate: the crash before
 * login of the end-to-end tests. Never in a build.
 */
export function isDevCrashOutsideRouter(pathname: string, dev: boolean = import.meta.env.DEV) {
  return dev && pathname === devCrashOutsideRouterPath;
}

/** Under the dev server only, the path of the map page (see `main.tsx`). */
const devMapPath = "/dev/map";

/** Whether this address is the dev map page, outside the login. Never in a build. */
export function isDevMapPage(pathname: string, dev: boolean = import.meta.env.DEV) {
  return dev && pathname === devMapPath;
}

/**
 * The route table. A crash in a page shows the crash screen in place of the whole portal. With
 * `dev` (the dev server), `/dev/crash` crashes while rendering, for the end-to-end tests.
 */
export function buildRoutes({ dev }: { dev: boolean }): RouteObject[] {
  return [
    {
      element: <PortalLayout />,
      errorElement: <RouteCrash />,
      children: [...(dev ? [{ path: "dev/crash", element: <DevCrash /> }] : []), ...pages],
    },
  ];
}

const pages: RouteObject[] = [
  { index: true, element: <HomePage /> },
  { path: "working-groups", element: <WorkingGroupsPage /> },
  { path: "working-groups/:workingGroupId", element: <WorkingGroupPage /> },
  { path: "membership-requests", element: <MembershipRequestsPage /> },
  {
    path: "drains",
    element: (
      <RequireManagesSomething>
        <DrainsPage />
      </RequireManagesSomething>
    ),
  },
  {
    path: "drains/:drainId",
    element: (
      <RequireManagesSomething>
        <DrainPage />
      </RequireManagesSomething>
    ),
  },
  {
    path: "drains/import",
    element: (
      <RequireAdminRole>
        <DrainImportPage />
      </RequireAdminRole>
    ),
  },
  {
    path: "drains/imports/:drainImportId",
    element: (
      <RequireAdminRole>
        <DrainImportOverviewPage />
      </RequireAdminRole>
    ),
  },
  {
    path: "transects",
    element: (
      <RequireManagesSomething>
        <TransectsPage />
      </RequireManagesSomething>
    ),
  },
  {
    path: "transects/new",
    element: (
      <RequireManagesSomething>
        <TransectPage mode="new" />
      </RequireManagesSomething>
    ),
  },
  // A transect's own address, linked from the lists and maps, opens its first tab, Rondes.
  { path: "transects/:transectId", element: <Navigate to="rounds" replace /> },
  {
    path: "transects/:transectId/rounds",
    element: (
      <RequireManagesSomething>
        <TransectPage mode="view" tab="rounds" />
      </RequireManagesSomething>
    ),
  },
  {
    path: "transects/:transectId/drains",
    element: (
      <RequireManagesSomething>
        <TransectPage mode="view" tab="drains" />
      </RequireManagesSomething>
    ),
  },
  {
    path: "transects/:transectId/edit",
    element: (
      <RequireManagesSomething>
        <TransectPage mode="edit" />
      </RequireManagesSomething>
    ),
  },
  { path: "organizations", element: <OrganizationsPage /> },
  { path: "organizations/:organizationId", element: <OrganizationPage /> },
  {
    path: "species",
    element: (
      <RequirePlatformAdmin>
        <SpeciesPage />
      </RequirePlatformAdmin>
    ),
  },
  { path: "audit-log", element: <AuditLogPage /> },
  {
    path: "platform-admins",
    element: (
      <RequirePlatformAdmin>
        <PlatformAdminsPage />
      </RequirePlatformAdmin>
    ),
  },
  {
    path: "delete-account",
    element: (
      <RequirePlatformAdmin>
        <DeleteAccountPage />
      </RequirePlatformAdmin>
    ),
  },
  {
    path: "system",
    element: (
      <RequirePlatformAdmin>
        <SystemPage />
      </RequirePlatformAdmin>
    ),
  },
  { path: "profile", element: <ProfilePage /> },
  {
    path: "profile/passkeys",
    element: (
      <RequireAdminRole>
        <PasskeysPage />
      </RequireAdminRole>
    ),
  },
  { path: "*", element: <NotFoundPage /> },
];

export const routes = buildRoutes({ dev: import.meta.env.DEV });
