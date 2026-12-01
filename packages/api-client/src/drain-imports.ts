import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { drainImportSchema, type DrainSrid } from "@padvinder/contracts";
import {
  applyDrainImport,
  discardDrainImport,
  retryDrainImport,
  type DrainImport,
  type DrainImportRow,
  type DrainImportRowFilter,
} from "./generated";
import {
  getDrainImportOptions,
  getDrainImportQueryKey,
  listDrainImportMapOptions,
  listDrainImportRowsInfiniteOptions,
} from "./generated/@tanstack/react-query.gen";
import { refetchDrains } from "./drains";
import { apiErrorCode } from "./error-messages";
import { requestApi, throwApiError } from "./raw-request";

const notFoundIsFinal = (failureCount: number, error: unknown) =>
  apiErrorCode(error) !== "not_found" && failureCount < 3;

/**
 * Uploads a drain file. The generated call cannot send the file, so this posts the form with
 * `fetch`; `srid` goes before `file`, so the server knows the coordinate system when it reads the
 * file. A refusal throws the error body, with its `issues` (`apiErrorIssues`).
 */
export function useUploadDrainImport(
  options: { onUploaded?(drainImport: DrainImport): void } = {},
) {
  return useMutation({
    mutationFn: async ({
      organizationId,
      file,
      srid,
    }: {
      organizationId: string;
      file: File;
      srid?: DrainSrid;
    }): Promise<DrainImport> => {
      const form = new FormData();
      if (srid !== undefined) form.append("srid", String(srid));
      form.append("file", file);
      const response = await requestApi(`/api/organizations/${organizationId}/drain-imports`, {
        method: "POST",
        body: form,
      });
      if (!response.ok) await throwApiError(response);
      return drainImportSchema.parse(await response.json());
    },
    onSuccess: (drainImport) => options.onUploaded?.(drainImport),
  });
}

/** One import; asks again every 2 seconds while the overview is being prepared. */
export function useDrainImport(drainImportId: string | undefined) {
  return useQuery({
    ...getDrainImportOptions({ path: { drainImportId: drainImportId ?? "" } }),
    enabled: drainImportId !== undefined,
    refetchInterval: (query) => (query.state.data?.status === "preparing" ? 2000 : false),
    retry: notFoundIsFinal,
  });
}

/** The rows of the overview, one page at a time (the same shape as `useDrains`). */
export function useDrainImportRows(
  drainImportId: string,
  filter: DrainImportRowFilter,
  { enabled }: { enabled: boolean },
) {
  const query = useInfiniteQuery({
    ...listDrainImportRowsInfiniteOptions({ path: { drainImportId }, query: { filter } }),
    initialPageParam: { path: { drainImportId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: notFoundIsFinal,
    enabled,
  });
  const rows: DrainImportRow[] = query.data?.pages.flatMap((page) => page.rows) ?? [];
  return {
    rows,
    hasMore: query.hasNextPage,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    loadMoreFailed: query.isFetchNextPageError,
    isPending: query.isPending,
    error: query.data ? null : query.error,
    refetch: () => void query.refetch(),
  };
}

/** The changes of the overview as map points; keeps the old ones while a new filter loads. */
export function useDrainImportMap(
  drainImportId: string,
  filter: DrainImportRowFilter,
  { enabled }: { enabled: boolean },
) {
  return useQuery({
    ...listDrainImportMapOptions({ path: { drainImportId }, query: { filter } }),
    placeholderData: keepPreviousData,
    retry: notFoundIsFinal,
    enabled,
  });
}

/** Puts the import an endpoint answered with in the cache, so the page shows it at once. */
function useSetImport() {
  const queryClient = useQueryClient();
  return (drainImport: DrainImport) =>
    queryClient.setQueryData(
      getDrainImportQueryKey({ path: { drainImportId: drainImport.id } }),
      drainImport,
    );
}

/** Asks for the overview again after a failure. */
export function useRetryDrainImport() {
  const setImport = useSetImport();
  return useMutation({
    mutationFn: async (drainImportId: string) => {
      const { data } = await retryDrainImport({ path: { drainImportId }, throwOnError: true });
      return data;
    },
    onSuccess: setImport,
  });
}

/** Throws the overview away. */
export function useDiscardDrainImport(options: { onDiscarded?(drainImport: DrainImport): void }) {
  const setImport = useSetImport();
  return useMutation({
    mutationFn: async (drainImportId: string) => {
      const { data } = await discardDrainImport({ path: { drainImportId }, throwOnError: true });
      return data;
    },
    onSuccess: (drainImport) => {
      setImport(drainImport);
      options.onDiscarded?.(drainImport);
    },
  });
}

/** Applies the overview; the organization's drains are refetched. */
export function useApplyDrainImport(options: { onApplied?(drainImport: DrainImport): void }) {
  const queryClient = useQueryClient();
  const setImport = useSetImport();
  return useMutation({
    mutationFn: async (drainImportId: string) => {
      const { data } = await applyDrainImport({ path: { drainImportId }, throwOnError: true });
      return data;
    },
    onSuccess: (drainImport) => {
      setImport(drainImport);
      void refetchDrains(queryClient, drainImport.organizationId);
      options.onApplied?.(drainImport);
    },
  });
}
