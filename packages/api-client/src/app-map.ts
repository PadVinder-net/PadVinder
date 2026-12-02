import { useQuery, type QueryClient } from "@tanstack/react-query";
import { getAppMapOptions } from "./generated/@tanstack/react-query.gen";
import { waitsForPasskey } from "./passkey-confirmation";

/** The app's map. It loads again every time the tab opens, because drains and routes change. */
export function useAppMap() {
  return useQuery({ ...getAppMapOptions(), refetchOnMount: "always" });
}

/** Refetches the app's map. A query that `waitsForPasskey` is left alone, as in `refetchDrains`. */
export function refetchAppMap(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      return (query.queryKey[0] as { _id?: string })._id === "getAppMap";
    },
  });
}
