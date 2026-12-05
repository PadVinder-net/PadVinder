import { useAppMap, useMe, useRound, useRunningRound } from "@padvinder/api-client";
import { Button, NoticeBar, TonightCard, formatTime } from "@padvinder/ui";
import { Spinner } from "../components/spinner";
import { useLocation, useNavigate } from "react-router";
import { useFieldQueue } from "../lib/field-queue/field-queue-provider";
import { useSafetyGate } from "../safety/safety-gate";
import { roundView } from "./round/round-view";
import { ownRunningRound, useRunningRoundOffline } from "./round/use-reopen-running-round";
import { tonightRoutes } from "./tonight/tonight-routes";

function cameFromBevestig(state: unknown): boolean {
  const count = (state as { waitingChecks?: unknown } | null)?.waitingChecks;
  return typeof count === "number" && count > 0;
}

/** "Ga verder" bar: the person's running round, with how far it is once the round is loaded. */
function RunningRoundBar() {
  const navigate = useNavigate();
  const { items } = useFieldQueue();
  const running = ownRunningRound(useRunningRound().data?.round ?? null, items);
  const detail = useRound(running?.id).data;
  if (running === null) return null;
  const since = `sinds ${formatTime(running.startedAt)}`;
  const view = detail === undefined ? null : roundView(detail, items, new Date());
  return (
    <NoticeBar
      title={`Je loopt ${running.name}`}
      text={view === null ? since : `${since} · ${view.checkedCount} van ${view.total}`}
      action={{ label: "Ga verder", onClick: () => void navigate(`/round/${running.id}`) }}
    />
  );
}

export function TonightScreen() {
  const location = useLocation();
  const navigate = useNavigate();
  const roundOffline = useRunningRoundOffline();
  const { current: cleared, openTest } = useSafetyGate();
  const { waiting } = useFieldQueue();
  const me = useMe().data;
  const query = useAppMap();

  // Set by Bevestig when the round stopped with checks still in the queue and no connection;
  // the count itself follows the queue, which empties when the connection is back.
  const waitingChecks = cameFromBevestig(location.state)
    ? waiting.filter((item) => item.kind.startsWith("drainCheck.")).length
    : 0;
  const routes = query.data && me ? tonightRoutes(query.data, me) : null;
  const now = new Date();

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
      {cleared ? null : (
        <NoticeBar
          title="Doe eerst de veiligheidstoets"
          text="Daarna mag je putten controleren."
          action={{ label: "Start", onClick: () => openTest() }}
        />
      )}
      <RunningRoundBar />
      {routes !== null ? (
        routes.length === 0 ? (
          <p className="text-lg">Je werkgroepen hebben nog geen puttenroutes.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {routes.map((route) => (
              <li key={route.id}>
                <TonightCard
                  transect={route}
                  now={now}
                  onOpen={() => void navigate(`/map?transect=${route.id}`)}
                />
              </li>
            ))}
          </ul>
        )
      ) : query.isError ? (
        <div className="flex flex-col gap-4 text-lg">
          <p role="alert">De routes kunnen nu niet laden. Probeer het later opnieuw.</p>
          <Button size="lg" className="h-14 w-full text-lg" onClick={() => void query.refetch()}>
            Probeer opnieuw
          </Button>
        </div>
      ) : (
        <Spinner label="Laden" />
      )}
    </section>
  );
}
