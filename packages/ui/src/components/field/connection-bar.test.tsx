import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ConnectionBar, connectionBarText } from "./connection-bar";

const quiet = {
  online: true,
  maintenance: false,
  waitingCount: 0,
  waitingCheckCount: 0,
  refusedCheckCount: 0,
  refusedRoundCount: 0,
  replaying: false,
  replayCheckCount: 0,
};

test("shows nothing when online, with nothing waiting and nothing refused", () => {
  expect(connectionBarText(quiet)).toBeNull();
  const { container } = render(<ConnectionBar {...quiet} onOpenRefused={() => {}} />);
  expect(container).toBeEmptyDOMElement();
});

test("offline shows Offline with the checks still to send", () => {
  expect(connectionBarText({ ...quiet, online: false })).toEqual({
    kind: "offline",
    title: "Offline",
    subtitle: null,
  });
  expect(
    connectionBarText({ ...quiet, online: false, waitingCount: 1, waitingCheckCount: 1 }),
  ).toEqual({ kind: "offline", title: "Offline", subtitle: "1 controle nog te versturen" });
  expect(
    connectionBarText({ ...quiet, online: false, waitingCount: 3, waitingCheckCount: 3 })?.subtitle,
  ).toBe("3 controles nog te versturen");
});

test("online with items waiting shows Versturen…; round items alone get no subtitle", () => {
  expect(connectionBarText({ ...quiet, waitingCount: 2, waitingCheckCount: 2 })).toEqual({
    kind: "sending",
    title: "Versturen…",
    subtitle: "2 controles nog te versturen",
  });
  expect(connectionBarText({ ...quiet, waitingCount: 1 })).toEqual({
    kind: "sending",
    title: "Versturen…",
    subtitle: null,
  });
});

test("a replay shows the checks it sends again, online and offline", () => {
  expect(connectionBarText({ ...quiet, replaying: true, replayCheckCount: 3 })).toEqual({
    kind: "sending",
    title: "Versturen…",
    subtitle: "3 controles opnieuw versturen",
  });
  expect(connectionBarText({ ...quiet, replaying: true, replayCheckCount: 1 })?.subtitle).toBe(
    "1 controle opnieuw versturen",
  );
  expect(
    connectionBarText({ ...quiet, online: false, replaying: true, replayCheckCount: 3 }),
  ).toEqual({ kind: "offline", title: "Offline", subtitle: "3 controles opnieuw versturen" });
  expect(connectionBarText({ ...quiet, replaying: true })).toEqual({
    kind: "sending",
    title: "Versturen…",
    subtitle: null,
  });
});

test("the replay's subtitle wins over the checks still to send, a refusal over both", () => {
  const replaying = { ...quiet, replaying: true, replayCheckCount: 2 };
  expect(connectionBarText({ ...replaying, waitingCount: 1, waitingCheckCount: 1 })?.subtitle).toBe(
    "2 controles opnieuw versturen",
  );
  expect(connectionBarText({ ...replaying, refusedCheckCount: 1 })).toEqual({
    kind: "refused",
    title: "1 controle is niet bewaard",
    subtitle: null,
  });
});

test("refused items win over offline and sending", () => {
  const busy = { ...quiet, online: false, waitingCount: 2, waitingCheckCount: 2 };
  expect(connectionBarText({ ...busy, refusedCheckCount: 1 })?.title).toBe(
    "1 controle is niet bewaard",
  );
  expect(connectionBarText({ ...busy, refusedCheckCount: 2, refusedRoundCount: 1 })?.title).toBe(
    "2 controles zijn niet bewaard",
  );
  expect(connectionBarText({ ...busy, refusedRoundCount: 1 })).toEqual({
    kind: "refused",
    title: "Je ronde is niet bewaard",
    subtitle: null,
  });
});

test("the refused line is a button that opens the list", async () => {
  const onOpenRefused = vi.fn();
  render(<ConnectionBar {...quiet} refusedCheckCount={1} onOpenRefused={onOpenRefused} />);
  await userEvent.click(screen.getByRole("button", { name: "1 controle is niet bewaard" }));
  expect(onOpenRefused).toHaveBeenCalledOnce();
});

test("offline and sending show their title and subtitle, without a button", () => {
  render(
    <ConnectionBar
      {...quiet}
      online={false}
      waitingCount={1}
      waitingCheckCount={1}
      onOpenRefused={() => {}}
    />,
  );
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Offline");
  expect(status).toHaveTextContent("1 controle nog te versturen");
  expect(screen.queryByRole("button")).toBeNull();
});

test("maintenance shows Onderhoud with nothing waiting", () => {
  expect(connectionBarText({ ...quiet, maintenance: true })).toEqual({
    kind: "maintenance",
    title: "Onderhoud",
    subtitle: null,
  });
});

test("maintenance shows the waiting checks", () => {
  expect(
    connectionBarText({ ...quiet, maintenance: true, waitingCount: 2, waitingCheckCount: 2 }),
  ).toEqual({
    kind: "maintenance",
    title: "Onderhoud",
    subtitle: "2 controles nog te versturen",
  });
});

test("offline wins over maintenance", () => {
  expect(connectionBarText({ ...quiet, online: false, maintenance: true })?.kind).toBe("offline");
});

test("refused wins over maintenance", () => {
  expect(connectionBarText({ ...quiet, maintenance: true, refusedCheckCount: 1 })?.kind).toBe(
    "refused",
  );
});
