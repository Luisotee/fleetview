import type { Contact } from "@/lib/bot-api/schemas";

/**
 * Client-safe: the public "Chat with the bot" links. These come from the bot's public
 * GET /contact and carry no secret, so they may reach the browser.
 */
export type ContactChannel = "whatsapp" | "telegram";
export type ContactLink = { channel: ContactChannel; url: string; handle: string };

/** Map the bot's /contact body to the buttons to show; a null channel is left out. */
export function toContactLinks(contact: Contact | null): ContactLink[] {
  if (!contact) return [];
  const links: ContactLink[] = [];
  if (contact.whatsapp) {
    links.push({ channel: "whatsapp", url: contact.whatsapp.url, handle: `+${contact.whatsapp.number}` });
  }
  if (contact.telegram) {
    links.push({ channel: "telegram", url: contact.telegram.url, handle: `@${contact.telegram.username}` });
  }
  return links;
}
