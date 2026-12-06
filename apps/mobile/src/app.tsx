import { Outlet } from "react-router";
import { TabBar } from "./components/tab-bar";
import { UpdatePrompt } from "./components/update-prompt";
import {
  RunningRoundOfflineContext,
  useReopenRunningRound,
} from "./screens/round/use-reopen-running-round";

/**
 * The tabbed screens, inside `RootLayout`: the current screen above a fixed tab bar. A running
 * round opens its screen over them by itself.
 */
export function AppLayout() {
  const { offline } = useReopenRunningRound();
  return (
    <RunningRoundOfflineContext.Provider value={offline}>
      <UpdatePrompt />
      <main className="min-h-[calc(100dvh-var(--connection-bar-height,0px))] pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
      <TabBar />
    </RunningRoundOfflineContext.Provider>
  );
}
