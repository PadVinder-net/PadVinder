import { useQuery, type QueryClient } from "@tanstack/react-query";
import { listDrainChecksOptions } from "./generated/@tanstack/react-query.gen";
import { retryCheckQuery } from "./drain-checks";
import { waitsForPasskey } from "./passkey-confirmation";

/** A drain's checks of this season, for coordinators and admins; off without an ID. */
export function useDrainChecks(drainId: string | undefined) {
  return useQuery({
    ...listDrainChecksOptions({ path: { drainId: drainId ?? "" } }),
    enabled: drainId !== undefined,
    retry: retryCheckQuery,
  });
}

/** Refetches one drain's checks, or every drain's when no ID is given. Leaves `waitsForPasskey` alone. */
export function refetchDrainChecks(queryClient: QueryClient, drainId?: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string; path?: { drainId?: string } };
      return (
        key._id === "listDrainChecks" && (drainId === undefined || key.path?.drainId === drainId)
      );
    },
  });
}
