import { NoticeBar } from "@padvinder/ui";
import { useLocation } from "react-router";
import { useRunningRoundOffline } from "./round/use-reopen-running-round";

function waitingChecksOf(state: unknown): number {
  const count = (state as { waitingChecks?: unknown } | null)?.waitingChecks;
  return typeof count === "number" ? count : 0;
}

export function TonightScreen() {
  const location = useLocation();
  const roundOffline = useRunningRoundOffline();
  // Set by Bevestig when the round stopped with checks still in the queue and no connection.
  const waitingChecks = waitingChecksOf(location.state);
  return (
    <section className="flex flex-col gap-3 p-4">
      <h1 className="text-2xl font-bold">Vanavond</h1>
      {roundOffline ? (
        <NoticeBar
          title="Je bent offline."
          text="Je ronde gaat verder als je weer verbinding hebt."
        />
      ) : null}
      {waitingChecks > 0 ? (
        <NoticeBar
          title="Je bent offline."
          text={`${
            waitingChecks === 1
              ? "1 controle moet nog verzonden worden."
              : `${waitingChecks} controles moeten nog verzonden worden.`
          } Open PadVinder als je weer verbinding hebt.`}
        />
      ) : null}
      <p>Komt binnenkort.</p>
    </section>
  );
}
