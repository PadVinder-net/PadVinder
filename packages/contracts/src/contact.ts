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
