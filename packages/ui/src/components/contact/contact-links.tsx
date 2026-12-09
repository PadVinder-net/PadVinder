import type { ContactResponse } from "@padvinder/contracts";
import { contactSections } from "../../lib/contact";
import { Button } from "../ui/button";

/** A link that leaves the app: the phone decides whether WhatsApp or the browser opens it. */
function ExternalButton({ href, children }: { href: string; children: string }) {
  return (
    <Button asChild size="lg" className="h-14 w-full text-lg">
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    </Button>
  );
}

/** The WhatsApp links and websites of the user's working groups and organizations. */
export function ContactLinks({ contact }: { contact: ContactResponse }) {
  const { workingGroups, organizations } = contactSections(contact);
  if (workingGroups.length + organizations.length === 0)
    return <p className="text-lg">Er zijn nog geen links ingesteld.</p>;
  const anyWhatsapp =
    workingGroups.length > 0 ||
    organizations.some((organization) => organization.whatsappCommunityUrl !== null);
  return (
    <div className="flex flex-col gap-6 text-lg">
      {workingGroups.length > 0 || anyWhatsapp ? (
        <div className="flex flex-col gap-3">
          {workingGroups.length > 0 ? (
            <p>Een vraag of een probleem? Stel je vraag in de WhatsApp-groep van je werkgroep.</p>
          ) : null}
          {anyWhatsapp ? (
            <p>
              Meedoen in WhatsApp is vrijwillig. In een groep zien de andere leden je
              telefoonnummer.
            </p>
          ) : null}
        </div>
      ) : null}
      {workingGroups.map((group) => (
        <section key={group.id} className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">Werkgroep {group.name}</h2>
          <ExternalButton href={group.whatsappGroupUrl}>Open de WhatsApp-groep</ExternalButton>
        </section>
      ))}
      {organizations.map((organization) => (
        <section key={organization.id} className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">{organization.name}</h2>
          {organization.whatsappCommunityUrl !== null ? (
            <ExternalButton href={organization.whatsappCommunityUrl}>
              Open de WhatsApp-community
            </ExternalButton>
          ) : null}
          {organization.websiteUrl !== null ? (
            <ExternalButton href={organization.websiteUrl}>Naar de website</ExternalButton>
          ) : null}
        </section>
      ))}
    </div>
  );
}
