import { meQueryOptions } from "@padvinder/api-client";
import { useQuery } from "@tanstack/react-query";
import { SAFETY_TEST, seasonOf, type MeResponse } from "@padvinder/contracts";
import { SafetyTestActionSheet, SafetyTestExplanation } from "@padvinder/ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SafetyTestFlow } from "./safety-test-flow";

/** Whether `me` may work with drains at `now`: a clearance of the current season. */
export function hasCurrentClearance(me: MeResponse, now: Date): boolean {
  return me.safetyClearance?.season === seasonOf(now);
}

export type SafetyGate = {
  /** Whether the logged-in person has a clearance for the current season. */
  current: boolean;
  /**
   * Runs `next` at once with a current clearance. Otherwise asks to take the test first; passing
   * it runs `next`, any other way out runs nothing.
   */
  requireClearance(next: () => void): void;
  /** Opens the test; passing it runs `next`. */
  openTest(next?: () => void): void;
  /** Opens the explanation of the test to read again, without the questions. */
  readExplanation(): void;
};

const SafetyGateContext = createContext<SafetyGate | null>(null);

export function useSafetyGate(): SafetyGate {
  const gate = useContext(SafetyGateContext);
  if (!gate) throw new Error("No SafetyGateProvider");
  return gate;
}

type Overlay = { kind: "test"; next?: () => void } | { kind: "explanation" };

/**
 * A history entry of its own while an overlay is open, so the back gesture closes the overlay
 * instead of leaving the screen behind it. The entry keeps the router's state (its index), so the
 * router sees the step back as a step to the same place.
 */
function useOverlayHistory(onBack: () => void) {
  const pushed = useRef(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  useEffect(() => {
    const listener = () => {
      if (!pushed.current) return;
      pushed.current = false;
      onBackRef.current();
    };
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
  const enter = useCallback(() => {
    if (pushed.current) return;
    // A state of its own: browsers fire popstate between equal states, jsdom does not.
    window.history.pushState({ ...window.history.state, overlay: true }, "");
    pushed.current = true;
  }, []);
  /** Removes the entry; `then` runs once it is gone, so a navigation in it is not undone. */
  const leave = useCallback((then?: () => void) => {
    if (!pushed.current) {
      then?.();
      return;
    }
    pushed.current = false;
    if (then) {
      const once = () => {
        window.removeEventListener("popstate", once);
        then();
      };
      window.addEventListener("popstate", once);
    }
    window.history.back();
  }, []);
  return useMemo(() => ({ enter, leave }), [enter, leave]);
}

/**
 * The safety test over the whole app: the action sheet of `requireClearance`, the test and the
 * explanation to read again, full screen. Mounted by `AuthGate` around the router while someone is
 * logged in; the app behind an open overlay is `inert`.
 */
export function SafetyGateProvider({ children }: { children: ReactNode }) {
  // `AuthGate` keeps me current; mounting here asks for nothing more.
  const me = useQuery({ ...meQueryOptions(), refetchOnMount: false });
  const current = me.data ? hasCurrentClearance(me.data, new Date()) : false;
  const currentRef = useRef(current);
  currentRef.current = current;
  const [sheet, setSheet] = useState<{ next: () => void } | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  // The sheet and the test after it share one history entry: back closes whichever is open.
  const history = useOverlayHistory(() => {
    setSheet(null);
    setOverlay(null);
  });

  const openTest = useCallback(
    (next?: () => void) => {
      history.enter();
      setOverlay({ kind: "test", next });
    },
    [history],
  );
  const gate = useMemo<SafetyGate>(
    () => ({
      current,
      requireClearance: (next) => {
        if (currentRef.current) {
          next();
          return;
        }
        history.enter();
        setSheet({ next });
      },
      openTest,
      readExplanation: () => {
        history.enter();
        setOverlay({ kind: "explanation" });
      },
    }),
    [current, history, openTest],
  );
  const close = () => {
    setOverlay(null);
    history.leave();
  };

  return (
    <SafetyGateContext.Provider value={gate}>
      <div inert={overlay !== null}>{children}</div>
      {sheet ? (
        <SafetyTestActionSheet
          onStart={() => {
            setSheet(null);
            openTest(sheet.next);
          }}
          onLater={() => {
            setSheet(null);
            history.leave();
          }}
        />
      ) : null}
      {overlay?.kind === "test" ? (
        <SafetyTestFlow
          onPassed={() => {
            setOverlay(null);
            history.leave(overlay.next);
          }}
          onClose={close}
        />
      ) : null}
      {overlay?.kind === "explanation" ? (
        <SafetyTestExplanation
          explanation={SAFETY_TEST.explanation}
          onNext={close}
          onClose={close}
        />
      ) : null}
    </SafetyGateContext.Provider>
  );
}
