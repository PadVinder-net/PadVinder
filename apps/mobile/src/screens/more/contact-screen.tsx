import { useContact } from "@padvinder/api-client";
import { ContactLinks } from "@padvinder/ui";
import { LoadError, Loading, SubScreen } from "./sub-screen";

/** The WhatsApp links and websites of the user's working groups and organizations. */
export function ContactScreen() {
  const contact = useContact();
  return (
    <SubScreen back="/more">
      <h1 className="text-2xl font-bold">Contact</h1>
      {contact.data ? (
        <ContactLinks contact={contact.data} />
      ) : contact.error ? (
        <LoadError error={contact.error} onRetry={() => void contact.refetch()} />
      ) : (
        <Loading>Contact laden…</Loading>
      )}
    </SubScreen>
  );
}
