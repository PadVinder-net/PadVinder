import { z } from "zod";

export const MAX_LINK_LENGTH = 300;

function isHttpsLink(
  value: string,
  hostAllowed: (hostname: string) => boolean,
  needsPath: boolean,
): boolean {
  if (value.length > MAX_LINK_LENGTH || /\s/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    hostAllowed(url.hostname) &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    (!needsPath || url.pathname !== "/")
  );
}

const trimmed = z.string().trim();

/** An invite link of a WhatsApp group or community. The link is stored as typed (trimmed). */
export const whatsappInviteUrlSchema = trimmed.refine((value) =>
  isHttpsLink(value, (hostname) => hostname === "chat.whatsapp.com", true),
);

/** The website of an organization: an https link with a host name that has a dot. */
export const websiteUrlSchema = trimmed.refine((value) =>
  isHttpsLink(value, (hostname) => hostname.includes("."), false),
);

export const isWhatsappInviteUrl = (value: string): boolean =>
  whatsappInviteUrlSchema.safeParse(value).success;

export const isWebsiteUrl = (value: string): boolean => websiteUrlSchema.safeParse(value).success;

const contactWorkingGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The invite link of the group's WhatsApp group; `null` when there is none. */
  whatsappGroupUrl: z.string().nullable(),
});

const contactOrganizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  websiteUrl: z.string().nullable(),
  whatsappCommunityUrl: z.string().nullable(),
  /** Only the active working groups the user is a member of. */
  workingGroups: z.array(contactWorkingGroupSchema),
});

/** The links a logged-in user can follow to reach their organizations and working groups. No person. */
export const contactResponseSchema = z
  .object({ organizations: z.array(contactOrganizationSchema) })
  .meta({ id: "ContactResponse" });
export type ContactResponse = z.infer<typeof contactResponseSchema>;
