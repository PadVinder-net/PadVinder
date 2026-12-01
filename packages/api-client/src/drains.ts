import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query";
import type { Drain, DrainListFilter } from "./generated";
import {
  getDrainOptions,
  listDrainMapPointsOptions,
  listDrainsInfiniteOptions,
} from "./generated/@tanstack/react-query.gen";
import { apiErrorCode } from "./error-messages";
import { waitsForPasskey } from "./passkey-confirmation";
import { requestApi, throwApiError } from "./raw-request";

type DrainFilters = { search?: string; filter: DrainListFilter };

function drainQuery({ search, filter }: DrainFilters) {
  return { filter, ...(search ? { search } : {}) };
}

const notFoundIsFinal = (failureCount: number, error: unknown) =>
  apiErrorCode(error) !== "not_found" && failureCount < 3;

/**
 * An organization's drains in natural order of the municipal number, one page at a time (the
 * `useAuditLog` pattern). The filters are in the query key, so a changed search starts at the first
 * page. `matchingCount` and `organizationCount` are those of the first page.
 */
export function useDrains(organizationId: string, filters: DrainFilters) {
  const query = useInfiniteQuery({
    ...listDrainsInfiniteOptions({ path: { organizationId }, query: drainQuery(filters) }),
    initialPageParam: { path: { organizationId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: notFoundIsFinal,
  });
  const drains: Drain[] = query.data?.pages.flatMap((page) => page.drains) ?? [];
  const firstPage = query.data?.pages[0];
  return {
    drains,
    matchingCount: firstPage?.matchingCount,
    organizationCount: firstPage?.organizationCount,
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

/** Every drain of the organization that matches, as map points; keeps the old points while a new filter loads. */
export function useDrainMap(organizationId: string, filters: DrainFilters) {
  return useQuery({
    ...listDrainMapPointsOptions({ path: { organizationId }, query: drainQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

/** One drain; off without an ID, and a 404 is final. */
export function useDrain(drainId: string | undefined) {
  return useQuery({
    ...getDrainOptions({ path: { drainId: drainId ?? "" } }),
    enabled: drainId !== undefined,
    retry: notFoundIsFinal,
  });
}

/** The file name the server gave the download, else a plain one. */
function downloadFileName(response: Response): string {
  const header = response.headers.get("Content-Disposition") ?? "";
  return /filename="([^"]+)"/.exec(header)?.[1] ?? "putten.csv";
}

/**
 * Downloads the organization's drains as a CSV file. The generated call describes the answer as
 * JSON, so this uses `fetch`; a refusal throws the error body, like a generated call.
 */
export function useDownloadDrains(options: { onError?(error: unknown): void } = {}) {
  return useMutation({
    mutationFn: async (organizationId: string) => {
      const response = await requestApi(`/api/organizations/${organizationId}/drains/download`, {
        method: "GET",
      });
      if (!response.ok) await throwApiError(response);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = downloadFileName(response);
        document.body.append(link);
        link.click();
        link.remove();
      } finally {
        // Not at once: Safari can cancel a download whose object URL is gone.
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    },
    onError: (error) => options.onError?.(error),
  });
}

/**
 * Refetches the drain list, map and single drains, of one organization when given. A query that
 * `waitsForPasskey` is left alone, so a live event does not open the confirmation again.
 */
export function refetchDrains(queryClient: QueryClient, organizationId?: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string; path?: { organizationId?: string } };
      if (key._id === "listDrains" || key._id === "listDrainMapPoints") {
        return organizationId === undefined || key.path?.organizationId === organizationId;
      }
      if (key._id === "getDrain") {
        const drain = query.state.data as Drain | undefined;
        return (
          organizationId === undefined ||
          drain === undefined ||
          drain.organizationId === organizationId
        );
      }
      return false;
    },
  });
}
