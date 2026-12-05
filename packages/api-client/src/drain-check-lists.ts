import { useInfiniteQuery, type QueryClient } from "@tanstack/react-query";
import type { DrainCheckListItem } from "./generated";
import { listDrainChecksInfiniteOptions } from "./generated/@tanstack/react-query.gen";
import { retryCheckQuery } from "./drain-checks";
import { waitsForPasskey } from "./passkey-confirmation";

/**
 * A drain's checks of one season, newest first, one page at a time (the `useDrains` pattern), for
 * coordinators and admins. The season is in the query key, so another season starts at its first
 * page.
 */
export function useDrainChecks(drainId: string, season: number) {
  const query = useInfiniteQuery({
    ...listDrainChecksInfiniteOptions({ path: { drainId }, query: { season } }),
    initialPageParam: { path: { drainId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: retryCheckQuery,
  });
  const checks: DrainCheckListItem[] = query.data?.pages.flatMap((page) => page.checks) ?? [];
  return {
    checks,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    loadMoreFailed: query.isFetchNextPageError,
    isPending: query.isPending,
    // Only a failed first load: a failed `loadMore` keeps its rows and sets `loadMoreFailed`.
    error: query.data ? null : query.error,
    refetch: () => void query.refetch(),
  };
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
