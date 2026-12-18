import { apiErrorCode, useTransectRounds } from "@padvinder/api-client";
import { apiErrorMessage, Button, showToast, TransectRoundsTable } from "@padvinder/ui";
import { useEffect, useRef } from "react";
import { LoadError } from "./load-error";

/** The Rondes tab of a transect's page: its rounds, newest first, a page at a time. */
export function TransectRounds({ transectId }: { transectId: string }) {
  const rounds = useTransectRounds(transectId);

  // One toast per failed "Toon meer rondes".
  const loadingMore = useRef(false);
  useEffect(() => {
    if (rounds.loadingMore) {
      loadingMore.current = true;
      return;
    }
    if (!loadingMore.current) return;
    loadingMore.current = false;
    if (rounds.loadMoreFailed) showToast(apiErrorMessage(null));
  }, [rounds.loadingMore, rounds.loadMoreFailed]);

  const code = apiErrorCode(rounds.error);
  if (rounds.error) {
    return code === "not_allowed" || code === "not_found" ? (
      <p role="alert" className="text-lg">
        {apiErrorMessage(code)}
      </p>
    ) : (
      <LoadError onRetry={rounds.refetch} />
    );
  }
  if (rounds.isPending) return <p className="text-lg">Rondes laden…</p>;
  return (
    <div className="flex flex-col items-start gap-4">
      <TransectRoundsTable rounds={rounds.rounds} />
      {rounds.hasMore ? (
        <Button size="lg" disabled={rounds.loadingMore} onClick={rounds.loadMore}>
          {rounds.loadingMore ? "Even geduld…" : "Toon meer rondes"}
        </Button>
      ) : null}
    </div>
  );
}
