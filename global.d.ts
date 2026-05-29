import type messages from "./messages/en.json";
import type { Locale } from "@/lib/i18n-shared";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
