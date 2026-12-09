import {
  deleteAccountMutationKey,
  logInWithCode,
  requestLoginCode,
  useAccessLiveUpdates,
  useAuthGate,
  useMe,
} from "@padvinder/api-client";
import { AuthGateView, useBrowserMonitoringUser, useLoginEmail } from "@padvinder/ui";
import { useMutationState } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { forgetRememberedViews } from "../screens/map/remembered-view";
import { forgetMapSelection } from "../screens/map/use-map-selection";
import { PasskeyConfirmationHost } from "./passkey-confirmation-host";
import { ApplicantShell } from "./applicant-shell";
import { FieldQueueProvider } from "../lib/field-queue/field-queue-provider";
import { SafetyGateProvider } from "../safety/safety-gate";
import { mailAppUrl, openMailApp } from "../hooks/open-mail-app";
import { useConnection } from "../hooks/use-connection";

/**
 * The retry screen without a connection. It cannot know of a round yet: that needs `me` first.
 */
export const OFFLINE_COLD_START_TEXT =
  "Je bent offline. Wat je hebt bewaard, blijft op je telefoon. PadVinder gaat verder als je weer verbinding hebt.";

/** Keeps `me` and the requests current for as long as someone is logged in. */
function AccessLiveUpdates() {
  useAccessLiveUpdates();
  return null;
}

/**
 * True from the moment the account was deleted until someone logs in again. The deletion is seen
 * in the mutation cache (`deleteAccountMutationKey`) and remembered here, because the cache drops
 * the finished mutation after a while. Logging out clears that cache and never counts.
 */
function useAccountDeleted(loggedIn: boolean): boolean {
  const deletions = useMutationState({
    filters: { mutationKey: deleteAccountMutationKey, status: "success" },
  }).length;
  const [seen, setSeen] = useState(deletions);
  const [deleted, setDeleted] = useState(false);
  if (deletions !== seen) {
    setSeen(deletions);
    if (deletions > seen) setDeleted(true);
  }
  if (deleted && loggedIn) setDeleted(false);
  return deleted;
}

/**
 * Shows the login screen, the name step, the applicant screens or the app, depending on who is
 * logged in.
 */
export function AuthGate({
  children,
  loginEmail,
}: {
  children: ReactNode;
  /** The address from the mail's link (`takeLoginEmail`). */
  loginEmail?: string;
}) {
  const gate = useAuthGate();
  const initialEmail = useLoginEmail(loginEmail, gate.state);
  const me = useMe();
  const accountDeleted = useAccountDeleted(Boolean(me.data));
  // Nobody logged in, whether by logging out, an ended session or a deleted account, also while
  // the app was closed: the next person on this phone does not get the last one's map view.
  const loggedOut = me.data === null;
  useEffect(() => {
    if (!loggedOut) return;
    forgetRememberedViews();
    forgetMapSelection();
  }, [loggedOut]);
  // A cold start without a connection ends on the retry screen. The query asks again by itself
  // when the app comes to the front; the browser's `online` must make it ask too, so a running
  // round reopens once the connection is back (design, "The round").
  const failed = gate.state === "failed";
  const { online } = useConnection();
  // `fetch` rejects with a TypeError when the request did not reach the server.
  const offline = !online || me.error instanceof TypeError;
  const { refetch } = me;
  useEffect(() => {
    if (!failed) return;
    const onOnline = () => void refetch();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [failed, refetch]);
  // Sentry's user: the account's ID while logged in, none after logging out.
  useBrowserMonitoringUser(me.data === undefined ? undefined : (me.data?.user.id ?? null));
  return (
    <>
      {me.data ? (
        <>
          <AccessLiveUpdates />
          <PasskeyConfirmationHost />
        </>
      ) : null}
      <AuthGateView
        state={gate.state}
        onRetry={gate.retry}
        failedText={offline ? OFFLINE_COLD_START_TEXT : undefined}
        login={{
          requestLoginCode,
          logInWithCode,
          onLoggedIn: gate.onLoggedIn,
          onOpenMail: mailAppUrl(navigator.userAgent) === null ? undefined : openMailApp,
          notice: accountDeleted ? "Je account is verwijderd." : undefined,
          initialEmail,
        }}
        saveName={gate.saveName}
        logOut={gate.logOut}
        applicant={me.data ? <ApplicantShell me={me.data} /> : null}
      >
        {me.data ? (
          <FieldQueueProvider
            key={me.data.user.id}
            accountId={me.data.user.id}
            dataRestore={me.data.dataRestore ?? null}
          >
            <SafetyGateProvider>{children}</SafetyGateProvider>
          </FieldQueueProvider>
        ) : (
          children
        )}
      </AuthGateView>
    </>
  );
}
