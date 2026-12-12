import type { Contact } from "@/lib/bot-api/schemas";

/**
 * Client-safe: the public "Chat with the bot" links. These come from the bot's public
 * GET /contact and carry no secret, so they may reach the browser.
 */
export type ContactChannel = "whatsapp" | "telegram";
export type ContactLink = { channel: ContactChannel; url: string; handle: string };

const ALLOWED_HOSTS: Record<ContactChannel, string[]> = {
  whatsapp: ["wa.me", "api.whatsapp.com"],
  telegram: ["t.me", "telegram.me"],
};

function allowedUrl(channel: ContactChannel, raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return ALLOWED_HOSTS[channel].includes(url.hostname.toLowerCase()) ? raw : null;
  } catch {
    return null;
  }
}

/** Map the bot's /contact body to the buttons to show; a null channel is left out. */
export function toContactLinks(contact: Contact | null): ContactLink[] {
  if (!contact) return [];
  const links: ContactLink[] = [];
  const whatsappUrl = contact.whatsapp ? allowedUrl("whatsapp", contact.whatsapp.url) : null;
  if (contact.whatsapp && whatsappUrl) {
    links.push({ channel: "whatsapp", url: whatsappUrl, handle: `+${contact.whatsapp.number}` });
  }
  const telegramUrl = contact.telegram ? allowedUrl("telegram", contact.telegram.url) : null;
  if (contact.telegram && telegramUrl) {
    links.push({ channel: "telegram", url: telegramUrl, handle: `@${contact.telegram.username}` });
  }
  return links;
}
