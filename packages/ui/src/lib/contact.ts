import type { ContactResponse } from "@padvinder/contracts";

export type ContactSections = {
  workingGroups: { id: string; name: string; whatsappGroupUrl: string }[];
  organizations: {
    id: string;
    name: string;
    whatsappCommunityUrl: string | null;
    websiteUrl: string | null;
  }[];
};

/**
 * What the Contact screen shows: the groups with a link, in the answer's order across
 * organizations, and the organizations with at least one link. The Meer menu hides Contact when
 * both are empty.
 */
export function contactSections(contact: ContactResponse): ContactSections {
  return {
    workingGroups: contact.organizations.flatMap((organization) =>
      organization.workingGroups.flatMap(({ id, name, whatsappGroupUrl }) =>
        whatsappGroupUrl === null ? [] : [{ id, name, whatsappGroupUrl }],
      ),
    ),
    organizations: contact.organizations
      .filter(
        (organization) =>
          organization.websiteUrl !== null || organization.whatsappCommunityUrl !== null,
      )
      .map(({ id, name, whatsappCommunityUrl, websiteUrl }) => ({
        id,
        name,
        whatsappCommunityUrl,
        websiteUrl,
      })),
  };
}

/** Whether the Contact screen has anything to show. */
export function hasContactSections(contact: ContactResponse): boolean {
  const sections = contactSections(contact);
  return sections.workingGroups.length + sections.organizations.length > 0;
}
