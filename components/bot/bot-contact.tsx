import { ContactActions } from "@/components/bot/contact-actions";
import { getContact, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection } from "@/lib/access";
import { toContactLinks } from "@/lib/contact-links";

/**
 * Server half of "Chat with the bot". Fetches the bot's public /contact and passes only
 * the public links to the client. An unreachable bot, an older bot (404) or a bad body
 * renders nothing: this is a convenience, not a status signal. Mount it in <Suspense>.
 */
export async function BotContact({ botId, layout }: { botId: string; layout?: "inline" | "stacked" }) {
  const conn = await getAuthorizedConnection(botId);
  if (!conn) return null;
  const contact = await tryBot(() => getContact(conn));
  if (!contact.ok) return null;
  const links = toContactLinks(contact.data);
  if (links.length === 0) return null;
  return <ContactActions links={links} layout={layout} />;
}
