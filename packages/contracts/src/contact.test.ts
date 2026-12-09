import { expect, test } from "vitest";
import { isWebsiteUrl, isWhatsappInviteUrl, whatsappInviteUrlSchema } from "./contact";

test.each([
  "https://chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com/VoorbeeldNoord?mode=voorbeeld",
  "  https://chat.whatsapp.com/VoorbeeldNoord\n",
  "HTTPS://Chat.WhatsApp.com/VoorbeeldNoord",
])("accepts the WhatsApp link %j", (link) => expect(isWhatsappInviteUrl(link)).toBe(true));

test("keeps the code's capitals and trims", () =>
  expect(whatsappInviteUrlSchema.parse(" https://chat.whatsapp.com/VoorbeeldNoord ")).toBe(
    "https://chat.whatsapp.com/VoorbeeldNoord",
  ));

test.each([
  "http://chat.whatsapp.com/VoorbeeldNoord",
  "https://wa.me/31600000000",
  "https://voorbeeld.test/VoorbeeldNoord",
  "https://chat.whatsapp.com.voorbeeld.test/VoorbeeldNoord",
  "https://voorbeeld.test@chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com:8443/VoorbeeldNoord",
  "https://chat.whatsapp.com/",
  "https://chat.whatsapp.com",
  "Kom erbij: https://chat.whatsapp.com/VoorbeeldNoord",
  "https://chat.whatsapp.com/Voorbeeld Noord",
  `https://chat.whatsapp.com/${"a".repeat(301 - 26)}`, // 301 characters
  "",
])("refuses the WhatsApp link %j", (link) => expect(isWhatsappInviteUrl(link)).toBe(false));

test("accepts https websites and refuses others", () => {
  expect(isWebsiteUrl("https://paddentrek-voorbeeldstad.example")).toBe(true);
  expect(isWebsiteUrl("https://paddentrek-voorbeeldstad.example/over-ons?x=1")).toBe(true);
  for (const bad of [
    "http://paddentrek-voorbeeldstad.example",
    "https://localhost",
    "paddentrek.example",
    "https://paddentrek .example",
    `https://${"a".repeat(292)}.example`,
  ])
    expect(isWebsiteUrl(bad)).toBe(false);
});
