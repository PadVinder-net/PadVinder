import { Outlet } from "react-router";
import { TabBar } from "./components/tab-bar";
import { UpdatePrompt } from "./components/update-prompt";

/** The tabbed screens, inside `RootLayout`: the current screen above a fixed tab bar. */
export function AppLayout() {
  return (
    <>
      <UpdatePrompt />
      <main className="min-h-[calc(100dvh-var(--connection-bar-height,0px))] pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
      <TabBar />
    </>
  );
}
