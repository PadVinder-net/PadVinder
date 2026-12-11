import { useInfiniteQuery } from "@tanstack/react-query";
import type { TransectRoundListItem } from "./generated";
import { listTransectRoundsInfiniteOptions } from "./generated/@tanstack/react-query.gen";
import { retryCheckQuery } from "./drain-checks";

/**
 * A route's rounds, running ones included, newest first, one page at a time (the `useDrainChecks`
 * pattern), for coordinators and admins. `refetchRounds` refetches it.
 */
export function useTransectRounds(transectId: string) {
  const query = useInfiniteQuery({
    ...listTransectRoundsInfiniteOptions({ path: { transectId } }),
    initialPageParam: { path: { transectId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: retryCheckQuery,
  });
  const rounds: TransectRoundListItem[] = query.data?.pages.flatMap((page) => page.rounds) ?? [];
  return {
    rounds,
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
