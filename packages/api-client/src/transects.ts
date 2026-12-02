import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  createTransect,
  updateTransect,
  type CreateTransectRequestInput,
  type Transect,
  type TransectSummary,
  type UpdateTransectRequestInput,
} from "./generated";
import {
  getStreetNetworkOptions,
  getTransectOptions,
  getTransectQueryKey,
  listTransectMapOptions,
  listTransectsInfiniteOptions,
} from "./generated/@tanstack/react-query.gen";
import { refetchDrains } from "./drains";
import { apiErrorCode } from "./error-messages";
import { isPasskeyRequired, waitsForPasskey } from "./passkey-confirmation";

type TransectFilters = { search?: string; workingGroupId?: string };
type TransectMapFilters = TransectFilters & { status?: "all" | "active" };

/** Leaves out the filters that are empty, so the query key and the address stay short. */
function transectQuery<T extends Record<string, string | undefined>>(filters: T) {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) as Partial<T>;
}

/**
 * The retry of the transect and street queries: the query client's default of three, but none for
 * an answer that retrying cannot change (not found, not allowed) or that only a passkey
 * confirmation solves. A query's own `retry` replaces the client's, so it must say this itself.
 */
const retryTransectQuery = (failureCount: number, error: unknown) => {
  const code = apiErrorCode(error);
  return (
    code !== "not_found" && code !== "not_allowed" && !isPasskeyRequired(error) && failureCount < 3
  );
};

/**
 * An organization's transects by name, one page at a time (the `useDrains` pattern). The filters
 * are in the query key, so a changed search starts at the first page. `matchingCount` is the one
 * of the first page.
 */
export function useTransects(organizationId: string, filters: TransectFilters) {
  const query = useInfiniteQuery({
    ...listTransectsInfiniteOptions({ path: { organizationId }, query: transectQuery(filters) }),
    initialPageParam: { path: { organizationId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: retryTransectQuery,
  });
  const transects: TransectSummary[] = query.data?.pages.flatMap((page) => page.transects) ?? [];
  return {
    transects,
    matchingCount: query.data?.pages[0]?.matchingCount,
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

/** Every matching transect with its line; off without an organization; keeps the old ones while a new filter loads. */
export function useTransectMap(organizationId: string | undefined, filters: TransectMapFilters) {
  return useQuery({
    ...listTransectMapOptions({
      path: { organizationId: organizationId ?? "" },
      query: transectQuery(filters),
    }),
    enabled: organizationId !== undefined,
    placeholderData: keepPreviousData,
  });
}

/** One transect; off without an ID, and a 404 is final. */
export function useTransect(transectId: string | undefined) {
  return useQuery({
    ...getTransectOptions({ path: { transectId: transectId ?? "" } }),
    enabled: transectId !== undefined,
    retry: retryTransectQuery,
  });
}

/** The street segments around an organization's drains, for the route editor; a 403 or 404 is final. */
export function useStreetNetwork(organizationId: string | undefined) {
  return useQuery({
    ...getStreetNetworkOptions({ query: { organizationId: organizationId ?? "" } }),
    enabled: organizationId !== undefined,
    staleTime: 5 * 60_000,
    retry: retryTransectQuery,
  });
}

/**
 * Refetches the transect lists, maps and single transects, of one organization when given. A query
 * that `waitsForPasskey` is left alone, so a live event does not open the confirmation again.
 */
export function refetchTransects(queryClient: QueryClient, organizationId?: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string; path?: { organizationId?: string } };
      if (key._id === "listTransects" || key._id === "listTransectMap") {
        return organizationId === undefined || key.path?.organizationId === organizationId;
      }
      if (key._id === "getTransect") {
        const transect = query.state.data as Transect | undefined;
        return (
          organizationId === undefined ||
          transect === undefined ||
          transect.organizationId === organizationId
        );
      }
      return false;
    },
  });
}

/** Refetches the street network of one organization (all when none is given). */
export function refetchStreetNetwork(
  queryClient: QueryClient,
  organizationId?: string,
): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string; query?: { organizationId?: string } };
      return (
        key._id === "getStreetNetwork" &&
        (organizationId === undefined || key.query?.organizationId === organizationId)
      );
    },
  });
}

function useAfterSave(onDone?: (transect: Transect) => void) {
  const queryClient = useQueryClient();
  return (transect: Transect) => {
    queryClient.setQueryData(getTransectQueryKey({ path: { transectId: transect.id } }), transect);
    onDone?.(transect);
    // The drains page shows each drain's transects and the lines of the transects.
    return Promise.all([
      refetchTransects(queryClient, transect.organizationId),
      refetchDrains(queryClient, transect.organizationId),
    ]);
  };
}

/** Makes a transect. The callback is an option, never a `mutate` callback, so a resend after a passkey confirmation runs it too. */
export function useCreateTransect({
  onCreated,
}: { onCreated?: (transect: Transect) => void } = {}) {
  const afterSave = useAfterSave(onCreated);
  return useMutation({
    mutationFn: async (input: { organizationId: string; body: CreateTransectRequestInput }) => {
      const { data } = await createTransect({
        path: { organizationId: input.organizationId },
        body: input.body,
        throwOnError: true,
      });
      return data;
    },
    onSuccess: afterSave,
  });
}

/** Changes a transect with a partial patch; `body.updatedAt` is the one it was opened with. */
export function useUpdateTransect({ onSaved }: { onSaved?: (transect: Transect) => void } = {}) {
  const afterSave = useAfterSave(onSaved);
  return useMutation({
    mutationFn: async (input: { transectId: string; body: UpdateTransectRequestInput }) => {
      const { data } = await updateTransect({
        path: { transectId: input.transectId },
        body: input.body,
        throwOnError: true,
      });
      return data;
    },
    onSuccess: afterSave,
  });
}
