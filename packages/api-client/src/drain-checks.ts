import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  passSafetyTest,
  type GetRunningRoundResponse,
  type PassSafetyTestRequestInput,
  type SafetyClearance,
} from "./generated";
import {
  getAnimalSuggestionsOptions,
  getDrainCheckOptions,
  getRoundOptions,
  getRunningRoundOptions,
  getRunningRoundQueryKey,
} from "./generated/@tanstack/react-query.gen";
import { apiErrorCode } from "./error-messages";
import { refetchMe } from "./me-query";
import { isPasskeyRequired, waitsForPasskey } from "./passkey-confirmation";

/**
 * The retry of the round and check queries: the query client's default of three, but none for an
 * answer that retrying cannot change (not found, not allowed) or that only a passkey confirmation
 * solves. A query's own `retry` replaces the client's, so it must say this itself.
 */
export const retryCheckQuery = (failureCount: number, error: unknown) => {
  const code = apiErrorCode(error);
  return (
    code !== "not_found" && code !== "not_allowed" && !isPasskeyRequired(error) && failureCount < 3
  );
};

/** One of the person's rounds, with its route's drains and its checks; off without an ID. */
export function useRound(roundId: string | undefined) {
  return useQuery({
    ...getRoundOptions({ path: { roundId: roundId ?? "" } }),
    enabled: roundId !== undefined,
    retry: retryCheckQuery,
  });
}

/** The person's running round, or `{ round: null }`: for reopening the round screen. */
export function useRunningRound() {
  return useQuery({ ...getRunningRoundOptions(), retry: retryCheckQuery });
}

/**
 * Marks the cached running round as none when it is `roundId`, which the app found ended or
 * unknown: offline, the cached answer must not open that round again.
 */
export function forgetRunningRound(queryClient: QueryClient, roundId: string): void {
  queryClient.setQueryData<GetRunningRoundResponse>(getRunningRoundQueryKey(), (current) =>
    current?.round?.id === roundId ? { round: null } : current,
  );
}

/** One of the person's own drain checks, for the edit screen; off without an ID. */
export function useDrainCheck(checkId: string | undefined) {
  return useQuery({
    ...getDrainCheckOptions({ path: { checkId: checkId ?? "" } }),
    enabled: checkId !== undefined,
    retry: retryCheckQuery,
  });
}

/** The species and other animals used in the organization's checks, by how often; off without an organization. */
export function useAnimalSuggestions(organizationId: string | undefined) {
  return useQuery({
    ...getAnimalSuggestionsOptions({ path: { organizationId: organizationId ?? "" } }),
    enabled: organizationId !== undefined,
    retry: retryCheckQuery,
  });
}

/** As the field queue's send: a hung request must not leave "Ik ga akkoord" sending for good. */
export const PASS_SAFETY_TEST_TIMEOUT_MS = 20_000;

/**
 * Sends a passed safety test. Throws the API's error body, or a `TimeoutError` after
 * `PASS_SAFETY_TEST_TIMEOUT_MS`. On success me is refetched (it holds `safetyClearance`) and
 * `onPassed` runs. The callback is an option, never a `mutate` callback, so a resend runs it too.
 */
export function usePassSafetyTest({
  onPassed,
  onSent,
}: {
  onPassed?: (clearance: SafetyClearance) => void;
  /** After a 2xx, before `onPassed`: the request and the `Date` of the answer (`null` without one). */
  onSent?: (sent: { body: PassSafetyTestRequestInput; answeredAt: string | null }) => void;
} = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: PassSafetyTestRequestInput): Promise<SafetyClearance> => {
      const { data, response } = await passSafetyTest({
        body,
        throwOnError: true,
        signal: AbortSignal.timeout(PASS_SAFETY_TEST_TIMEOUT_MS),
      });
      const date = Date.parse(response.headers.get("date") ?? "");
      onSent?.({ body, answeredAt: Number.isNaN(date) ? null : new Date(date).toISOString() });
      return data;
    },
    onSuccess: (clearance) => {
      onPassed?.(clearance);
      return refetchMe(queryClient);
    },
  });
}

/**
 * Refetches the round details, the running round and the routes' lists of rounds. A query that `waitsForPasskey` is left
 * alone, so a live event does not open the confirmation again.
 */
export function refetchRounds(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string };
      return (
        key._id === "getRound" || key._id === "getRunningRound" || key._id === "listTransectRounds"
      );
    },
  });
}

/** Refetches one drain check, or every one when no ID is given. Leaves `waitsForPasskey` alone. */
export function refetchDrainCheck(queryClient: QueryClient, checkId?: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      if (waitsForPasskey(query)) return false;
      const key = query.queryKey[0] as { _id?: string; path?: { checkId?: string } };
      return (
        key._id === "getDrainCheck" && (checkId === undefined || key.path?.checkId === checkId)
      );
    },
  });
}
