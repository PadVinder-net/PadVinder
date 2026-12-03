import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { refetchAdministration } from "./administration";
import { refetchAppMap } from "./app-map";
import { refetchDrainChecks } from "./drain-check-lists";
import { refetchRounds } from "./drain-checks";
import { refetchDrains } from "./drains";
import { refetchMembershipRequests } from "./membership";
import { refetchMe } from "./me-query";
import { subscribeToServerEvents } from "./server-events";
import { refetchStreetNetwork, refetchTransects } from "./transects";

/**
 * Keeps me and the membership requests up to date from the event stream. Mount it once while
 * someone is logged in.
 *
 * - `access-changed` refetches me, so the waiting screen turns into the tabs without a reload. The
 *   server sends it only to the user it is about (not even to platform admins).
 * - `membership-requests-changed` refetches the requests of that working group.
 * - Both also refetch the administration lists (managed working groups, organizations, member
 *   counts), which the portal pages show.
 * - `drains-changed` refetches the drains, the transects and the street network of that organization.
 * - `transects-changed` refetches the transects and the drains of that organization (a drain's
 *   transects are part of it).
 * - `access-changed`, `drains-changed` and `transects-changed` refetch the app's map: a membership
 *   changes which routes are the person's.
 * - `rounds-changed` and `drain-checks-changed` refetch the app's map, the drains and transects of
 *   that organization (their check status), and the rounds (a round's detail holds its checks).
 *   `drain-checks-changed` also refetches that drain's checks.
 * - Every (re)open refetches all of them, because events sent while the connection was down are lost.
 * - When the server refuses the stream (a 401 after logging out elsewhere, a proxy's 502 during a
 *   deploy), me is refetched: if it is `null`, the gate shows the login screen and unmounts this
 *   hook, which closes the stream. Otherwise `subscribeToServerEvents` opens it again after a
 *   pause.
 *
 * `useHealthLiveUpdates` opens its own stream, so a platform admin on the system status screen has
 * two connections for as long as that screen is open.
 */
export function useAccessLiveUpdates(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const refetchCheckStatus = (organizationId: string) => {
      void refetchAppMap(queryClient);
      void refetchDrains(queryClient, organizationId);
      void refetchTransects(queryClient, organizationId);
      void refetchRounds(queryClient);
    };
    return subscribeToServerEvents({
      onOpen: () => {
        void refetchMe(queryClient);
        refetchMembershipRequests(queryClient);
        void refetchAdministration(queryClient);
        void refetchDrains(queryClient);
        void refetchTransects(queryClient);
        void refetchAppMap(queryClient);
        void refetchRounds(queryClient);
        void refetchDrainChecks(queryClient);
      },
      onClosed: () => void refetchMe(queryClient),
      events: {
        "access-changed": () => {
          void refetchMe(queryClient);
          void refetchAdministration(queryClient);
          void refetchAppMap(queryClient);
        },
        "membership-requests-changed": (event) => {
          refetchMembershipRequests(queryClient, event.workingGroupId);
          void refetchAdministration(queryClient);
        },
        "drains-changed": (event) => {
          void refetchDrains(queryClient, event.organizationId);
          void refetchTransects(queryClient, event.organizationId);
          void refetchStreetNetwork(queryClient, event.organizationId);
          void refetchAppMap(queryClient);
        },
        "transects-changed": (event) => {
          void refetchTransects(queryClient, event.organizationId);
          void refetchDrains(queryClient, event.organizationId);
          void refetchAppMap(queryClient);
        },
        "rounds-changed": (event) => refetchCheckStatus(event.organizationId),
        "drain-checks-changed": (event) => {
          refetchCheckStatus(event.organizationId);
          void refetchDrainChecks(queryClient, event.drainId);
        },
      },
    });
  }, [queryClient]);
}
